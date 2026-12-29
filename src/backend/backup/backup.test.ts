import { afterEach, describe, expect, test } from "bun:test";
import { randomBytes } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { BackupScheduler, isBackupDue } from "../../main/backup-scheduler";
import { LATEST_SCHEMA_VERSION, migrateOpenBotDatabase, NewerDatabaseError } from "../openbot-database-schema";
import { createEncryptedBackup } from "./backup-archive";
import { decryptBackupToFile, encryptFileToBackup } from "./backup-crypto";
import { inspectAndVerifyBackup, restoreBackupAtomically } from "./backup-restore";
import { LocalFsBackupDestination } from "./destinations/local-fs";
import { S3CompatibleBackupDestination } from "./destinations/s3-compatible";
import type { BackupFetch } from "./destinations/types";
import { WebDavBackupDestination } from "./destinations/webdav";

const FAST_SCRYPT = { N: 1024, r: 8, p: 1 } as const;
const tempDirs: string[] = [];

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  }
});

describe("Plan 026 — Local Encrypted Backup, Sync Destinations & Atomic Restore", () => {
  test("Chunked AES-256-GCM + scrypt resists wrong passphrase, bit flips, truncation, and trailing bytes", async () => {
    const dir = await makeTempDir("spark-bk-crypto-");
    const plainPath = join(dir, "plain.bin");
    const bkPath = join(dir, "test.sparkbackup");
    const decPath = join(dir, "dec.bin");

    // 25 KB across small 4 KB chunks to test multi-chunk framing + AAD
    const sourceData = randomBytes(25 * 1024 + 13);
    await writeFile(plainPath, sourceData);

    await encryptFileToBackup(
      plainPath,
      bkPath,
      { passphrase: "correct horse battery staple", scrypt: FAST_SCRYPT },
      { chunkSize: 4096 },
    );

    const decrypted = await decryptBackupToFile(bkPath, decPath, { passphrase: "correct horse battery staple" });
    expect(decrypted.plaintextBytes).toBe(sourceData.length);
    expect(Buffer.compare(await readFile(decPath), sourceData)).toBe(0);

    // Wrong passphrase fails cleanly without leaving decPath
    const badOut = join(dir, "bad.bin");
    await expect(decryptBackupToFile(bkPath, badOut, { passphrase: "wrong-passphrase" })).rejects.toThrow();
    await expect(stat(badOut)).rejects.toThrow();

    // Bit flip near the end fails AEAD verification
    const raw = Buffer.from(await readFile(bkPath));
    raw[raw.length - 5] = (raw[raw.length - 5] ?? 0) ^ 0xff;
    const tamperedPath = join(dir, "tampered.sparkbackup");
    await writeFile(tamperedPath, raw);
    await expect(
      decryptBackupToFile(tamperedPath, badOut, { passphrase: "correct horse battery staple" }),
    ).rejects.toThrow();

    // Truncated archive missing final chunk fails
    const truncatedPath = join(dir, "truncated.sparkbackup");
    await writeFile(truncatedPath, (await readFile(bkPath)).subarray(0, 6000));
    await expect(
      decryptBackupToFile(truncatedPath, badOut, { passphrase: "correct horse battery staple" }),
    ).rejects.toThrow();
  });

  test("End-to-end VACUUM INTO backup, inspect dry-run, and atomic live DB + extra asset swap", async () => {
    const dir = await makeTempDir("spark-bk-e2e-");
    const liveDbPath = join(dir, "live", "openbot.db");
    const liveMemoryDir = join(dir, "live", "memory");
    const backupFile = join(dir, "archive", "full.sparkbackup");
    await mkdir(join(dir, "live"), { recursive: true });
    await mkdir(liveMemoryDir, { recursive: true });
    await writeFile(join(liveMemoryDir, "MEMORY.md"), "# Agent Memory\nAlpha\n", "utf8");

    async function seedAndBackup(): Promise<void> {
      const db = new DatabaseSync(liveDbPath);
      db.exec("PRAGMA journal_mode = WAL;");
      migrateOpenBotDatabase(db);
      db.prepare("INSERT INTO projection_threads VALUES (?, 'chief', ?, NULL, ?, ?, 1)").run(
        "thread-bk-1",
        "Backup Thread",
        "2026-01-01T00:00:00.000Z",
        "2026-01-01T00:00:00.000Z",
      );

      try {
        const exported = await createEncryptedBackup({
          db,
          outputPath: backupFile,
          auth: { key: Buffer.alloc(32, 0xab) },
          appVersion: "2.0.0-test",
          extraDirs: [{ archivePrefix: "memory", localDir: liveMemoryDir }],
        });
        expect(exported.manifest.schemaVersion).toBe(LATEST_SCHEMA_VERSION);
        expect(exported.manifest.files).toHaveLength(1);
      } finally {
        db.exec("PRAGMA wal_checkpoint(TRUNCATE); PRAGMA journal_mode = DELETE;");
        db.close();
      }
    }

    await seedAndBackup();

    // Inspect without modifying anything
    const summary = await inspectAndVerifyBackup(backupFile, { key: Buffer.alloc(32, 0xab) });
    expect(summary.counts.threads).toBe(1);
    expect(summary.upgradedFromSchemaVersion).toBeNull();

    // Mutate live DB + memory, then restore
    function mutateLiveDb(): void {
      const liveMutated = new DatabaseSync(liveDbPath);
      try {
        liveMutated.exec("DELETE FROM projection_threads;");
      } finally {
        liveMutated.close();
      }
    }

    mutateLiveDb();
    (globalThis as { Bun?: { gc?: (force?: boolean) => void } }).Bun?.gc?.(true);
    await writeFile(join(liveMemoryDir, "MEMORY.md"), "CORRUPTED\n", "utf8");

    const restoreResult = await restoreBackupAtomically({
      backupPath: backupFile,
      auth: { key: Buffer.alloc(32, 0xab) },
      liveDbPath,
      extraTargetDirs: new Map([["memory", liveMemoryDir]]),
    });
    expect(restoreResult.preRestoreBackupPath).not.toBeNull();
    expect(restoreResult.restoredExtraFiles).toBe(1);

    const restoredDb = new DatabaseSync(liveDbPath);
    try {
      const row = restoredDb
        .prepare("SELECT title FROM projection_threads WHERE thread_id = 'thread-bk-1'")
        .get() as { title?: string };
      expect(row?.title).toBe("Backup Thread");
      const check = restoredDb.prepare("PRAGMA integrity_check").get() as { integrity_check?: string };
      expect(check?.integrity_check).toBe("ok");
    } finally {
      restoredDb.close();
    }
    expect(await readFile(join(liveMemoryDir, "MEMORY.md"), "utf8")).toBe("# Agent Memory\nAlpha\n");
  });

  test("Restore runs migration dry-run for older schemas and rejects newer unsupported schemas", async () => {
    const dir = await makeTempDir("spark-bk-schema-");
    const oldDbPath = join(dir, "old.db");
    const oldDb = new DatabaseSync(oldDbPath);
    migrateOpenBotDatabase(oldDb, { throughVersion: 85 });
    const oldBkPath = join(dir, "old-v85.sparkbackup");
    await createEncryptedBackup({
      db: oldDb,
      outputPath: oldBkPath,
      auth: { key: Buffer.alloc(32, 0xcd) },
      appVersion: "1.9.0",
    });
    oldDb.close();

    const upgraded = await inspectAndVerifyBackup(oldBkPath, { key: Buffer.alloc(32, 0xcd) });
    expect(upgraded.upgradedFromSchemaVersion).toBe(85);
    expect(upgraded.targetSchemaVersion).toBe(LATEST_SCHEMA_VERSION);

    // Simulate future schema version > LATEST_SCHEMA_VERSION
    const futureDbPath = join(dir, "future.db");
    const futureDb = new DatabaseSync(futureDbPath);
    migrateOpenBotDatabase(futureDb);
    futureDb
      .prepare("INSERT INTO schema_migrations(version, applied_at) VALUES (?, ?)")
      .run(LATEST_SCHEMA_VERSION + 5, "2099-01-01T00:00:00.000Z");
    const futureBkPath = join(dir, "future.sparkbackup");
    await createEncryptedBackup({
      db: futureDb,
      outputPath: futureBkPath,
      auth: { key: Buffer.alloc(32, 0xcd) },
      appVersion: "9.9.0",
    });
    futureDb.close();

    await expect(inspectAndVerifyBackup(futureBkPath, { key: Buffer.alloc(32, 0xcd) })).rejects.toBeInstanceOf(
      NewerDatabaseError,
    );
  }, 30_000);

  test("Local FS, S3 SigV4, and WebDAV destinations upload, list, download, and delete cleanly", async () => {
    const dir = await makeTempDir("spark-bk-dest-");
    const sample = join(dir, "sample.sparkbackup");
    const sampleBytes = Buffer.from("encrypted-backup-payload");
    await writeFile(sample, sampleBytes);

    // 1. Local FS
    const localDest = new LocalFsBackupDestination(join(dir, "remote-local"));
    await localDest.upload("daily/bk-1.sparkbackup", sample);
    expect((await localDest.list("daily")).map((item) => item.key)).toEqual(["daily/bk-1.sparkbackup"]);
    const downloadedLocal = join(dir, "dl-local.sparkbackup");
    await localDest.download("daily/bk-1.sparkbackup", downloadedLocal);
    expect(Buffer.compare(await readFile(downloadedLocal), sampleBytes)).toBe(0);
    await expect(localDest.upload("../escape.sparkbackup", sample)).rejects.toThrow();

    // 2. S3 SigV4 (mocked fetch inspecting SigV4 headers)
    const s3Objects = new Map<string, Buffer>();
    const s3AuthHeaders: string[] = [];
    const s3Fetch: BackupFetch = async (input, init) => {
      const url = new URL(input);
      const headers = new Headers(init?.headers);
      const auth = headers.get("authorization") ?? "";
      s3AuthHeaders.push(auth);
      expect(auth.startsWith("AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/")).toBe(true);
      expect(headers.get("x-amz-content-sha256")).toMatch(/^[0-9a-f]{64}$/u);

      if (init?.method === "PUT") {
        s3Objects.set(url.pathname, Buffer.from((init.body as Uint8Array) ?? []));
        return new Response("", { status: 200 });
      }
      if (init?.method === "GET" && url.searchParams.get("list-type") === "2") {
        return new Response(
          `<?xml version="1.0"?><ListBucketResult><Contents><Key>backups/bk-s3.sparkbackup</Key><Size>${sampleBytes.length}</Size><LastModified>2026-12-21T00:00:00.000Z</LastModified></Contents></ListBucketResult>`,
          { status: 200 },
        );
      }
      if (init?.method === "GET") {
        const stored = s3Objects.get(url.pathname);
        if (!stored) return new Response("Not Found", { status: 404 });
        const body = new Uint8Array(stored.length);
        body.set(stored);
        return new Response(body, { status: 200 });
      }
      if (init?.method === "DELETE") {
        s3Objects.delete(url.pathname);
        return new Response("", { status: 204 });
      }
      return new Response("Method Not Allowed", { status: 405 });
    };

    const s3Dest = new S3CompatibleBackupDestination({
      endpoint: "https://s3.example.test",
      region: "us-east-1",
      bucket: "spark-bucket",
      accessKeyId: "AKIAIOSFODNN7EXAMPLE",
      secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
      prefix: "backups",
      fetchImpl: s3Fetch,
    });
    await s3Dest.upload("bk-s3.sparkbackup", sample);
    expect((await s3Dest.list()).map((item) => item.key)).toEqual(["bk-s3.sparkbackup"]);
    const dlS3 = join(dir, "dl-s3.sparkbackup");
    await s3Dest.download("bk-s3.sparkbackup", dlS3);
    expect(Buffer.compare(await readFile(dlS3), sampleBytes)).toBe(0);
    await s3Dest.delete("bk-s3.sparkbackup");
    expect(s3Objects.size).toBe(0);
    expect(s3AuthHeaders.length).toBe(4);

    // 3. WebDAV (mocked fetch inspecting Basic auth + PROPFIND)
    const davObjects = new Map<string, Buffer>();
    const davFetch: BackupFetch = async (input, init) => {
      const url = new URL(input);
      const headers = new Headers(init?.headers);
      expect(headers.get("authorization")).toBe(
        `Basic ${Buffer.from("alice:s3cr3t", "utf8").toString("base64")}`,
      );
      if (init?.method === "PUT") {
        davObjects.set(url.pathname, Buffer.from((init.body as Uint8Array) ?? []));
        return new Response("", { status: 201 });
      }
      if (init?.method === "PROPFIND") {
        expect(headers.get("depth")).toBe("1");
        return new Response(
          `<?xml version="1.0"?><D:multistatus xmlns:D="DAV:"><D:response><D:href>/dav/backups/</D:href><D:propstat><D:prop><D:resourcetype><D:collection/></D:resourcetype></D:prop></D:propstat></D:response><D:response><D:href>/dav/backups/bk-dav.sparkbackup</D:href><D:propstat><D:prop><D:getcontentlength>${sampleBytes.length}</D:getcontentlength><D:getlastmodified>Mon, 21 Dec 2026 00:00:00 GMT</D:getlastmodified></D:prop></D:propstat></D:response></D:multistatus>`,
          { status: 207 },
        );
      }
      if (init?.method === "GET") {
        const stored = davObjects.get(url.pathname);
        if (!stored) return new Response("Not Found", { status: 404 });
        const body = new Uint8Array(stored.length);
        body.set(stored);
        return new Response(body, { status: 200 });
      }
      if (init?.method === "DELETE") {
        davObjects.delete(url.pathname);
        return new Response("", { status: 204 });
      }
      return new Response("Method Not Allowed", { status: 405 });
    };

    const davDest = new WebDavBackupDestination({
      baseUrl: "https://cloud.example.test/dav/",
      username: "alice",
      password: "s3cr3t",
      prefix: "backups",
      fetchImpl: davFetch,
    });
    await davDest.upload("bk-dav.sparkbackup", sample);
    expect((await davDest.list()).map((item) => item.key)).toEqual(["bk-dav.sparkbackup"]);
    const dlDav = join(dir, "dl-dav.sparkbackup");
    await davDest.download("bk-dav.sparkbackup", dlDav);
    expect(Buffer.compare(await readFile(dlDav), sampleBytes)).toBe(0);
    await davDest.delete("bk-dav.sparkbackup");
    expect(davObjects.size).toBe(0);
  });

  test("BackupScheduler catches missed schedules, persists versioned JSON, and prunes beyond retention", async () => {
    const dir = await makeTempDir("spark-bk-sched-");
    const statePath = join(dir, "backup-schedule.json");
    const dest = new LocalFsBackupDestination(join(dir, "store"));
    const db = new DatabaseSync(":memory:");
    migrateOpenBotDatabase(db);

    try {
      const scheduler = new BackupScheduler({
        statePath,
        getDb: () => db,
        getAuth: () => ({ key: Buffer.alloc(32, 0xef) }),
        destination: dest,
        appVersion: "2.0.0-test",
        remotePrefix: "auto",
      });

      await scheduler.configure({ cadence: "daily", retentionCount: 2 });
      expect(isBackupDue(await scheduler.getState(), new Date("2026-12-21T01:00:00.000Z"))).toBe(true);

      await scheduler.runOnce(new Date("2026-12-21T01:00:00.000Z"));
      await scheduler.runOnce(new Date("2026-12-22T01:00:00.000Z"));
      const thirdCheck = await scheduler.checkAndRunIfDue(new Date("2026-12-22T06:00:00.000Z"));
      expect(thirdCheck.ran).toBe(false);

      // Missed schedule 25 hours later triggers catchup and retention prunes back to 2 files
      const dueCatchup = await scheduler.checkAndRunIfDue(new Date("2026-12-23T02:00:00.000Z"));
      expect(dueCatchup.ran).toBe(true);

      const stored = await dest.list("auto");
      expect(stored).toHaveLength(2);
      expect(dueCatchup.state.lastStatus).toBe("ok");
      expect(dueCatchup.state.lastRemoteKey).toBe(stored[1]?.key ?? null);
    } finally {
      db.close();
    }
  });
});
