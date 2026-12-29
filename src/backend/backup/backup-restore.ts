import { copyFile, mkdir, mkdtemp, rename, rm, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { isMissingFileError } from "../file-errors";
import { assertQuickCheck, LATEST_SCHEMA_VERSION, migrateOpenBotDatabase, NewerDatabaseError } from "../openbot-database-schema";
import { resolveContainedPath, sha256File } from "../workspace-snapshots/blob-store";
import {
  BACKUP_MANIFEST_ARCHIVE_PATH,
  type BackupManifest,
} from "./backup-archive";
import { type BackupAuth, decryptBackupToFile } from "./backup-crypto";
import { BackupZipReader } from "./zip-reader";

export interface VerifiedBackupSummary {
  manifest: BackupManifest;
  upgradedFromSchemaVersion: number | null;
  targetSchemaVersion: number;
  counts: {
    threads: number;
    agentThreads: number;
    memories: number;
  };
}

export interface RestoreBackupOptions {
  backupPath: string;
  auth: BackupAuth;
  liveDbPath: string;
  extraTargetDirs?: ReadonlyMap<string, string>; // archivePrefix -> target localDir
  keepPreRestoreBackup?: boolean;
}

export interface RestoreBackupResult {
  summary: VerifiedBackupSummary;
  preRestoreBackupPath: string | null;
  restoredExtraFiles: number;
}

function validateManifestShape(parsed: unknown): BackupManifest {
  if (!parsed || typeof parsed !== "object") {
    throw new Error("Invalid backup manifest JSON.");
  }
  const m = parsed as Partial<BackupManifest>;
  if (
    m.formatVersion !== 1 ||
    typeof m.archiveId !== "string" ||
    typeof m.createdAt !== "string" ||
    typeof m.dbArchivePath !== "string" ||
    typeof m.dbSha256 !== "string" ||
    !Array.isArray(m.files)
  ) {
    throw new Error("Invalid backup manifest fields.");
  }
  return m as BackupManifest;
}

function readRowCount(db: DatabaseSync, tableName: string): number {
  const exists = db
    .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ? LIMIT 1")
    .get(tableName);
  if (!exists) return 0;
  const row = db.prepare(`SELECT COUNT(*) AS cnt FROM ${tableName}`).get() as { cnt?: number } | undefined;
  return typeof row?.cnt === "number" ? row.cnt : 0;
}

async function verifyAndStagePayload(
  backupPath: string,
  auth: BackupAuth,
  stagingDir: string,
): Promise<{
  summary: VerifiedBackupSummary;
  verifiedDbPath: string;
  zipReader: BackupZipReader;
}> {
  const zipPath = join(stagingDir, "decrypted.zip");
  await decryptBackupToFile(backupPath, zipPath, auth);

  const zipReader = await BackupZipReader.open(zipPath);
  try {
    const manifestBytes = await zipReader.readEntryBytes(BACKUP_MANIFEST_ARCHIVE_PATH, 4 * 1024 * 1024);
    const manifest = validateManifestShape(JSON.parse(manifestBytes.toString("utf8")));

    const stagedDbPath = join(stagingDir, "staged-openbot.db");
    await zipReader.extractEntryToFile(manifest.dbArchivePath, stagedDbPath);
    const actualDbSha = await sha256File(stagedDbPath);
    if (actualDbSha !== manifest.dbSha256) {
      throw new Error("Backup SQLite snapshot SHA-256 verification failed.");
    }

    // Verify all listed extra files inside the archive before mutating any live target
    for (const file of manifest.files) {
      const stagedExtraPath = join(stagingDir, "verify-extra.bin");
      await zipReader.extractEntryToFile(file.archivePath, stagedExtraPath);
      const actualSha = await sha256File(stagedExtraPath);
      await unlink(stagedExtraPath).catch(() => undefined);
      if (actualSha !== file.sha256) {
        throw new Error(`Backup asset SHA-256 mismatch for ${file.archivePath}.`);
      }
    }

    const tempDb = new DatabaseSync(stagedDbPath);
    let upgradedFrom: number | null = null;
    let counts = { threads: 0, agentThreads: 0, memories: 0 };
    let maxVersion = 0;

    try {
      const versionRow = tempDb
        .prepare("SELECT MAX(version) AS max_version FROM schema_migrations")
        .get() as { max_version?: number } | undefined;
      maxVersion = typeof versionRow?.max_version === "number" ? versionRow.max_version : 0;

      if (maxVersion > LATEST_SCHEMA_VERSION) {
        throw new NewerDatabaseError(maxVersion, LATEST_SCHEMA_VERSION);
      }
      if (maxVersion < LATEST_SCHEMA_VERSION) {
        upgradedFrom = maxVersion;
      }

      // Dry-run migrations + integrity check on staged temp DB before touching live DB
      migrateOpenBotDatabase(tempDb);
      assertQuickCheck(tempDb);

      counts = {
        threads: readRowCount(tempDb, "projection_threads"),
        agentThreads: readRowCount(tempDb, "projection_agent_threads"),
        memories: readRowCount(tempDb, "agent_memories"),
      };
    } finally {
      tempDb.close();
    }

    return {
      summary: {
        manifest,
        upgradedFromSchemaVersion: upgradedFrom,
        targetSchemaVersion: LATEST_SCHEMA_VERSION,
        counts,
      },
      verifiedDbPath: stagedDbPath,
      zipReader,
    };
  } catch (error) {
    await zipReader.close().catch(() => undefined);
    throw error;
  }
}

export async function inspectAndVerifyBackup(
  backupPath: string,
  auth: BackupAuth,
): Promise<VerifiedBackupSummary> {
  const stagingDir = await mkdtemp(join(tmpdir(), "spark-restore-check-"));
  try {
    const { summary, zipReader } = await verifyAndStagePayload(backupPath, auth, stagingDir);
    await zipReader.close().catch(() => undefined);
    return summary;
  } finally {
    await rm(stagingDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

export async function restoreBackupAtomically(options: RestoreBackupOptions): Promise<RestoreBackupResult> {
  const stagingDir = await mkdtemp(join(tmpdir(), "spark-restore-apply-"));
  let zipReader: BackupZipReader | null = null;

  try {
    const staged = await verifyAndStagePayload(options.backupPath, options.auth, stagingDir);
    zipReader = staged.zipReader;

    const liveDbDir = dirname(resolve(options.liveDbPath));
    await mkdir(liveDbDir, { recursive: true });

    let preRestoreBackupPath: string | null = null;
    if (options.keepPreRestoreBackup !== false) {
      const stamp = new Date().toISOString().replaceAll(":", "-");
      const candidateBak = `${options.liveDbPath}.pre-restore-${stamp}.bak`;
      try {
        await copyFile(options.liveDbPath, candidateBak);
        preRestoreBackupPath = candidateBak;
      } catch (error) {
        if (!isMissingFileError(error)) throw error;
      }
    }

    // Remove WAL/SHM sidecars if present before replacing primary DB file, then swap atomically on same volume
    await unlink(`${options.liveDbPath}-wal`).catch(() => undefined);
    await unlink(`${options.liveDbPath}-shm`).catch(() => undefined);

    const sameVolumeSwapTemp = join(liveDbDir, `.spark-db-swap-${process.pid}-${Date.now()}.tmp`);
    await copyFile(staged.verifiedDbPath, sameVolumeSwapTemp);
    try {
      await renameReplacingFile(sameVolumeSwapTemp, options.liveDbPath);
    } catch (error) {
      await unlink(sameVolumeSwapTemp).catch(() => undefined);
      throw error;
    }

    let restoredExtraFiles = 0;
    const extraDirs = options.extraTargetDirs;
    if (extraDirs && extraDirs.size > 0) {
      for (const file of staged.summary.manifest.files) {
        const slashIdx = file.archivePath.indexOf("/");
        if (slashIdx <= 0) continue;
        const prefix = file.archivePath.slice(0, slashIdx);
        const relInside = file.archivePath.slice(slashIdx + 1);
        const targetDir = extraDirs.get(prefix);
        if (!targetDir) continue;
        await mkdir(targetDir, { recursive: true });
        const safeTarget = await resolveContainedPath(targetDir, relInside);
        await zipReader.extractEntryToFile(file.archivePath, safeTarget);
        restoredExtraFiles += 1;
      }
    }

    await zipReader.close();
    zipReader = null;

    return {
      summary: staged.summary,
      preRestoreBackupPath,
      restoredExtraFiles,
    };
  } finally {
    if (zipReader) {
      await zipReader.close().catch(() => undefined);
    }
    await rm(stagingDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

async function renameReplacingFile(src: string, dest: string): Promise<void> {
  try {
    await rename(src, dest);
    return;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | undefined)?.code;
    if (process.platform !== "win32" || (code !== "EPERM" && code !== "EBUSY" && code !== "EACCES")) {
      throw error;
    }
  }

  // On Windows, replacing an existing file can briefly hit EPERM/EBUSY right after copyFile/close
  // or while Windows Defender scans a freshly closed SQLite database in %TEMP%.
  const displaced = `${dest}.spark-displaced-${process.pid}-${Date.now()}.tmp`;
  const maxAttempts = 12;
  let movedAside = false;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      if (!movedAside) {
        try {
          await rename(dest, displaced);
          movedAside = true;
        } catch (moveError) {
          if (isMissingFileError(moveError)) {
            movedAside = true;
          } else {
            throw moveError;
          }
        }
      }
      await rename(src, dest);
      if (movedAside) {
        await unlink(displaced).catch(() => undefined);
      }
      return;
    } catch (retryError) {
      const code = (retryError as NodeJS.ErrnoException | undefined)?.code;
      if (code !== "EPERM" && code !== "EBUSY" && code !== "EACCES") {
        if (movedAside) {
          await rename(displaced, dest).catch(() => undefined);
        }
        throw retryError;
      }
      if (attempt === maxAttempts - 1) {
        if (movedAside) {
          await rename(displaced, dest).catch(() => undefined);
        }
        // Last-resort Windows fallback when an external scanner or SQLite handle blocks DELETE/rename disposition.
        await copyFile(src, dest);
        await unlink(src).catch(() => undefined);
        return;
      }
      // Under Bun's node:sqlite polyfill on Windows, uncollected StatementSync wrappers can briefly keep the DB handle open after close().
      (globalThis as { Bun?: { gc?: (force?: boolean) => void } }).Bun?.gc?.(true);
      await new Promise((resolveDelay) => setTimeout(resolveDelay, Math.min(500, 50 * (attempt + 1))));
    }
  }
}
