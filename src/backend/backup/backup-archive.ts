import { randomUUID } from "node:crypto";
import { mkdtemp, open, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { TransferZipWriter } from "../../main/transfer-zip-writer";
import { databaseRow, optionalStringColumn } from "../database/database-rows";
import { sha256File } from "../workspace-snapshots/blob-store";
import { type BackupAuth, encryptFileToBackup } from "./backup-crypto";

export const BACKUP_DB_ARCHIVE_PATH = "db/openbot.db";
export const BACKUP_MANIFEST_ARCHIVE_PATH = "manifest.json";
export const DEFAULT_MAX_BACKUP_BYTES = 2 * 1024 * 1024 * 1024;

export interface BackupExtraDirSpec {
  archivePrefix: string;
  localDir: string;
}

export interface BackupManifestFile {
  archivePath: string;
  sha256: string;
  bytes: number;
}

export interface BackupManifest {
  formatVersion: 1;
  archiveId: string;
  createdAt: string;
  appVersion: string;
  schemaVersion: number;
  dbArchivePath: string;
  dbSha256: string;
  dbBytes: number;
  files: BackupManifestFile[];
}

export interface CreateBackupOptions {
  db: DatabaseSync;
  outputPath: string;
  auth: BackupAuth;
  appVersion: string;
  extraDirs?: readonly BackupExtraDirSpec[];
  maxArchiveBytes?: number;
}

export interface BackupExportResult {
  archiveId: string;
  outputPath: string;
  encryptedBytes: number;
  ciphertextSha256: string;
  manifest: BackupManifest;
}

function readSchemaVersion(db: DatabaseSync): number {
  const row = databaseRow(db.prepare("SELECT MAX(version) AS max_version FROM schema_migrations").get());
  const raw = row?.max_version;
  return typeof raw === "number" && Number.isInteger(raw) ? raw : 0;
}

async function collectExtraFiles(
  extraDirs: readonly BackupExtraDirSpec[],
): Promise<Array<{ archivePath: string; localPath: string; sha256: string; bytes: number }>> {
  const collected: Array<{ archivePath: string; localPath: string; sha256: string; bytes: number }> = [];

  async function walk(localDir: string, archivePrefix: string): Promise<void> {
    const entries = await readdir(localDir, { withFileTypes: true }).catch(() => []);
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const localPath = join(localDir, entry.name);
      const archivePath = `${archivePrefix.replace(/\/+$/u, "")}/${entry.name}`;
      if (entry.isDirectory()) {
        await walk(localPath, archivePath);
        continue;
      }
      if (!entry.isFile()) continue;
      const info = await stat(localPath);
      const sha256 = await sha256File(localPath);
      collected.push({ archivePath, localPath, sha256, bytes: info.size });
    }
  }

  for (const spec of extraDirs) {
    const prefix = spec.archivePrefix.replaceAll("\\", "/").replace(/^\/+|\/+$/gu, "");
    if (!prefix || prefix.includes("..")) {
      throw new Error(`Invalid backup extra directory archivePrefix: ${spec.archivePrefix}`);
    }
    await walk(spec.localDir, prefix);
  }
  return collected;
}

export async function createEncryptedBackup(options: CreateBackupOptions): Promise<BackupExportResult> {
  const archiveId = randomUUID();
  const createdAt = new Date().toISOString();
  const stagingDir = await mkdtemp(join(tmpdir(), "spark-backup-stage-"));
  const maxBytes = options.maxArchiveBytes ?? DEFAULT_MAX_BACKUP_BYTES;

  try {
    const dbSnapshotPath = join(stagingDir, "openbot.db");
    const escapedPath = dbSnapshotPath.replaceAll("'", "''");
    options.db.exec(`VACUUM INTO '${escapedPath}'`);

    const dbStat = await stat(dbSnapshotPath);
    const dbSha256 = await sha256File(dbSnapshotPath);
    const schemaVersion = readSchemaVersion(options.db);
    const extraFiles = await collectExtraFiles(options.extraDirs ?? []);

    const manifest: BackupManifest = {
      formatVersion: 1,
      archiveId,
      createdAt,
      appVersion: options.appVersion,
      schemaVersion,
      dbArchivePath: BACKUP_DB_ARCHIVE_PATH,
      dbSha256,
      dbBytes: dbStat.size,
      files: extraFiles.map((file) => ({
        archivePath: file.archivePath,
        sha256: file.sha256,
        bytes: file.bytes,
      })),
    };

    const zipPath = join(stagingDir, "payload.zip");
    const zipHandle = await open(zipPath, "w+");
    try {
      const writer = new TransferZipWriter(
        zipHandle,
        maxBytes,
        () => new Error(`Backup archive exceeded maximum size of ${maxBytes} bytes.`),
        new Date(createdAt),
      );
      await writer.add({
        name: BACKUP_MANIFEST_ARCHIVE_PATH,
        read: async () => Buffer.from(JSON.stringify(manifest, null, 2), "utf8"),
      });
      await writer.add({
        name: BACKUP_DB_ARCHIVE_PATH,
        path: dbSnapshotPath,
      });
      for (const file of extraFiles) {
        await writer.add({
          name: file.archivePath,
          path: file.localPath,
        });
      }
      await writer.finish();
    } finally {
      await zipHandle.close();
    }

    const encrypted = await encryptFileToBackup(zipPath, options.outputPath, options.auth);
    return {
      archiveId,
      outputPath: options.outputPath,
      encryptedBytes: encrypted.bytesWritten,
      ciphertextSha256: encrypted.ciphertextSha256,
      manifest,
    };
  } finally {
    await rm(stagingDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

export function readOptionalDbMetaValue(db: DatabaseSync, table: string, column: string): string | null {
  const row = databaseRow(db.prepare(`SELECT ${column} AS val FROM ${table} LIMIT 1`).get());
  return row ? optionalStringColumn(row, "val") : null;
}
