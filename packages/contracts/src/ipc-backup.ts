import { isArrayOf, isDynamicRecord, isNumber, isOneOf, isString } from "./runtime-values";

export const BACKUP_CADENCES = ["manual", "hourly", "daily", "weekly"] as const;
export type BackupCadence = (typeof BACKUP_CADENCES)[number];

export const BACKUP_RUN_STATUSES = ["idle", "ok", "error"] as const;
export type BackupRunStatus = (typeof BACKUP_RUN_STATUSES)[number];

export interface BackupArchiveEntry {
  key: string;
  size: number;
  lastModified: string | null;
}

export interface BackupStatus {
  cadence: BackupCadence;
  retentionCount: number;
  lastRunAt: string | null;
  lastStatus: BackupRunStatus;
  lastError: string | null;
  lastRemoteKey: string | null;
  destinationDir: string;
  encryptionReady: boolean;
  archives: BackupArchiveEntry[];
}

export interface BackupConfigureInput {
  cadence?: BackupCadence;
  retentionCount?: number;
}

export interface BackupRunResult {
  status: BackupStatus;
  remoteKey: string | null;
}

function isBackupArchiveEntry(value: unknown): value is BackupArchiveEntry {
  return (
    isDynamicRecord(value) &&
    isString(value.key) &&
    isNumber(value.size) &&
    Number.isFinite(value.size) &&
    (value.lastModified === null || isString(value.lastModified))
  );
}

export function isBackupStatus(value: unknown): value is BackupStatus {
  return (
    isDynamicRecord(value) &&
    isOneOf(BACKUP_CADENCES, value.cadence) &&
    isNumber(value.retentionCount) &&
    Number.isInteger(value.retentionCount) &&
    value.retentionCount >= 1 &&
    (value.lastRunAt === null || isString(value.lastRunAt)) &&
    isOneOf(BACKUP_RUN_STATUSES, value.lastStatus) &&
    (value.lastError === null || isString(value.lastError)) &&
    (value.lastRemoteKey === null || isString(value.lastRemoteKey)) &&
    isString(value.destinationDir) &&
    typeof value.encryptionReady === "boolean" &&
    isArrayOf(value.archives, isBackupArchiveEntry)
  );
}

export function isBackupRunResult(value: unknown): value is BackupRunResult {
  return (
    isDynamicRecord(value) &&
    isBackupStatus(value.status) &&
    (value.remoteKey === null || isString(value.remoteKey))
  );
}

export function parseBackupConfigureInput(value: unknown): BackupConfigureInput {
  if (!isDynamicRecord(value)) throw new Error("Invalid backup configuration payload.");
  const patch: BackupConfigureInput = {};
  if (value.cadence !== undefined) {
    if (!isOneOf(BACKUP_CADENCES, value.cadence)) {
      throw new Error("Invalid backup cadence.");
    }
    patch.cadence = value.cadence;
  }
  if (value.retentionCount !== undefined) {
    if (
      !isNumber(value.retentionCount) ||
      !Number.isInteger(value.retentionCount) ||
      value.retentionCount < 1 ||
      value.retentionCount > 100
    ) {
      throw new Error("Retention count must be an integer between 1 and 100.");
    }
    patch.retentionCount = value.retentionCount;
  }
  return patch;
}
