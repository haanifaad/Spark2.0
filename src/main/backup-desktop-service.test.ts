// @vitest-environment node

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const safeStorageMock = vi.hoisted(() => ({
  isAsyncEncryptionAvailable: vi.fn(async () => true),
  encryptStringAsync: vi.fn(async (plain: string) => Buffer.from(`v2:${plain}`, "utf8")),
  decryptStringAsync: vi.fn(async (buf: Buffer) => {
    const text = buf.toString("utf8");
    if (text.startsWith("legacy:")) {
      return { result: text.slice("legacy:".length), shouldReEncrypt: true };
    }
    if (text.startsWith("v2:")) {
      return { result: text.slice("v2:".length), shouldReEncrypt: false };
    }
    throw new Error("invalid ciphertext");
  }),
}));

vi.mock("electron", () => ({
  safeStorage: safeStorageMock,
}));

import { BackupDesktopService } from "./backup-desktop-service";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "spark-backup-safe-"));
  tempDirs.push(dir);
  return dir;
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("BackupDesktopService async safeStorage migration", () => {
  it("encrypts credentials using encryptStringAsync and reports encryptionReady asynchronously", async () => {
    const dir = makeTempDir();
    const db = new DatabaseSync(":memory:");
    const service = new BackupDesktopService({
      workspaceData: dir,
      getDb: () => db,
      liveDbPath: join(dir, "spark.db"),
      closeDatabase: () => db.close(),
      appVersion: "2.1.0",
    });

    const status = await service.configure({
      s3: {
        endpoint: "https://s3.example.test",
        region: "us-east-1",
        bucket: "qa-bucket",
        accessKeyId: "AKIA_TEST",
        secretAccessKey: "SECRET_TEST",
      },
    });
    expect(status.encryptionReady).toBe(true);
    expect(status.s3?.hasCredentials).toBe(true);
    expect(safeStorageMock.encryptStringAsync).toHaveBeenCalledTimes(1);
    const saved = readFileSync(join(dir, "backup-secrets.enc"), "utf8");
    expect(saved.startsWith("v2:")).toBe(true);
    db.close();
  });

  it("decrypts legacy ciphertext and transparently re-encrypts when shouldReEncrypt is true", async () => {
    const dir = makeTempDir();
    writeFileSync(
      join(dir, "backup-destination.json"),
      JSON.stringify({
        destinationKind: "local",
        s3: { endpoint: "https://s3.example.test", region: "auto", bucket: "b", prefix: "", forcePathStyle: false },
        webdav: null,
      }),
    );
    writeFileSync(
      join(dir, "backup-secrets.enc"),
      Buffer.from(`legacy:${JSON.stringify({ s3AccessKeyId: "OLD_KEY", s3SecretAccessKey: "OLD_SEC" })}`, "utf8"),
    );

    const db = new DatabaseSync(":memory:");
    const service = new BackupDesktopService({
      workspaceData: dir,
      getDb: () => db,
      liveDbPath: join(dir, "spark.db"),
      closeDatabase: () => db.close(),
      appVersion: "2.1.0",
    });

    const status = await service.getStatus();
    expect(status.s3?.hasCredentials).toBe(true);
    expect(safeStorageMock.decryptStringAsync).toHaveBeenCalled();
    expect(safeStorageMock.encryptStringAsync).toHaveBeenCalledTimes(1);
    const migrated = readFileSync(join(dir, "backup-secrets.enc"), "utf8");
    expect(migrated.startsWith("v2:")).toBe(true);
    db.close();
  });
});
