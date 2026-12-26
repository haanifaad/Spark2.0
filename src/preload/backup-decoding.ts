import {
  type BackupRunResult,
  type BackupStatus,
  isBackupRunResult,
  isBackupStatus,
} from "@spark/contracts/ipc";

export function decodeBackupStatus(value: unknown): BackupStatus {
  if (!isBackupStatus(value)) throw new Error("Invalid backup status from main.");
  return value;
}

export function decodeBackupRunResult(value: unknown): BackupRunResult {
  if (!isBackupRunResult(value)) throw new Error("Invalid backup result from main.");
  return value;
}
