import {
  type BackupPreviewResult,
  type BackupRestoreOutcome,
  type BackupRunResult,
  type BackupStatus,
  type BackupTestResult,
  isBackupPreviewResult,
  isBackupRestoreOutcome,
  isBackupRunResult,
  isBackupStatus,
  isBackupTestResult,
} from "@spark/contracts/ipc";

export function decodeBackupStatus(value: unknown): BackupStatus {
  if (!isBackupStatus(value)) throw new Error("Invalid backup status from main.");
  return value;
}

export function decodeBackupRunResult(value: unknown): BackupRunResult {
  if (!isBackupRunResult(value)) throw new Error("Invalid backup result from main.");
  return value;
}

export function decodeBackupArchivePath(value: unknown): string | null {
  if (value !== null && typeof value !== "string") throw new Error("Invalid backup path from main.");
  return value;
}

export function decodeBackupPreviewResult(value: unknown): BackupPreviewResult {
  if (!isBackupPreviewResult(value)) throw new Error("Invalid backup preview from main.");
  return value;
}

export function decodeBackupRestoreOutcome(value: unknown): BackupRestoreOutcome {
  if (!isBackupRestoreOutcome(value)) throw new Error("Invalid backup restore outcome from main.");
  return value;
}

export function decodeBackupTestResult(value: unknown): BackupTestResult {
  if (!isBackupTestResult(value)) throw new Error("Invalid backup test result from main.");
  return value;
}
