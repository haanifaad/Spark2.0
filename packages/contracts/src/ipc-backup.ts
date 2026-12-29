import { isArrayOf, isDynamicRecord, isNumber, isOneOf, isString } from "./runtime-values";

export const BACKUP_CADENCES = ["manual", "hourly", "daily", "weekly"] as const;
export type BackupCadence = (typeof BACKUP_CADENCES)[number];

export const BACKUP_RUN_STATUSES = ["idle", "ok", "error"] as const;
export type BackupRunStatus = (typeof BACKUP_RUN_STATUSES)[number];

export const BACKUP_DESTINATIONS = ["local", "s3", "webdav"] as const;
export type BackupDestinationKind = (typeof BACKUP_DESTINATIONS)[number];

export interface BackupArchiveEntry {
  key: string;
  size: number;
  lastModified: string | null;
}

export interface BackupS3PublicConfig {
  endpoint: string;
  region: string;
  bucket: string;
  prefix: string;
  forcePathStyle: boolean;
  hasCredentials: boolean;
}

export interface BackupWebDavPublicConfig {
  baseUrl: string;
  username: string;
  prefix: string;
  hasPassword: boolean;
}

export interface BackupS3Input {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  prefix?: string;
  forcePathStyle?: boolean;
}

export interface BackupWebDavInput {
  baseUrl: string;
  username: string;
  password?: string;
  prefix?: string;
}

export interface BackupStatus {
  cadence: BackupCadence;
  retentionCount: number;
  lastRunAt: string | null;
  lastStatus: BackupRunStatus;
  lastError: string | null;
  lastRemoteKey: string | null;
  destinationDir: string;
  destinationKind: BackupDestinationKind;
  s3: BackupS3PublicConfig | null;
  webdav: BackupWebDavPublicConfig | null;
  encryptionReady: boolean;
  archives: BackupArchiveEntry[];
}

export interface BackupConfigureInput {
  cadence?: BackupCadence;
  retentionCount?: number;
  destinationKind?: BackupDestinationKind;
  s3?: BackupS3Input;
  webdav?: BackupWebDavInput;
}

export interface BackupCreateInput {
  passphrase?: string;
}

export interface BackupRunResult {
  status: BackupStatus;
  remoteKey: string | null;
}

export interface BackupPreviewInput {
  filePath?: string;
  remoteKey?: string;
  passphrase?: string;
}

export interface BackupPreviewResult {
  archiveId: string;
  createdAt: string;
  appVersion: string;
  schemaVersion: number;
  targetSchemaVersion: number;
  upgradedFromSchemaVersion: number | null;
  extraFilesCount: number;
  counts: {
    threads: number;
    agentThreads: number;
    memories: number;
  };
}

export interface BackupRestoreInput {
  filePath?: string;
  remoteKey?: string;
  passphrase?: string;
}

export interface BackupRestoreOutcome {
  status: "restored";
  preRestoreBackupPath: string | null;
  restoredExtraFiles: number;
  counts: {
    threads: number;
    agentThreads: number;
    memories: number;
  };
  requiresRestart: boolean;
}

export interface BackupTestResult {
  ok: boolean;
  error?: string;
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

function isBackupS3PublicConfig(value: unknown): value is BackupS3PublicConfig {
  return (
    isDynamicRecord(value) &&
    isString(value.endpoint) &&
    isString(value.region) &&
    isString(value.bucket) &&
    isString(value.prefix) &&
    typeof value.forcePathStyle === "boolean" &&
    typeof value.hasCredentials === "boolean"
  );
}

function isBackupWebDavPublicConfig(value: unknown): value is BackupWebDavPublicConfig {
  return (
    isDynamicRecord(value) &&
    isString(value.baseUrl) &&
    isString(value.username) &&
    isString(value.prefix) &&
    typeof value.hasPassword === "boolean"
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
    isOneOf(BACKUP_DESTINATIONS, value.destinationKind) &&
    (value.s3 === null || isBackupS3PublicConfig(value.s3)) &&
    (value.webdav === null || isBackupWebDavPublicConfig(value.webdav)) &&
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

function isBackupCounts(value: unknown): value is BackupPreviewResult["counts"] {
  return (
    isDynamicRecord(value) &&
    isNumber(value.threads) &&
    isNumber(value.agentThreads) &&
    isNumber(value.memories)
  );
}

export function isBackupPreviewResult(value: unknown): value is BackupPreviewResult {
  return (
    isDynamicRecord(value) &&
    isString(value.archiveId) &&
    isString(value.createdAt) &&
    isString(value.appVersion) &&
    isNumber(value.schemaVersion) &&
    isNumber(value.targetSchemaVersion) &&
    (value.upgradedFromSchemaVersion === null || isNumber(value.upgradedFromSchemaVersion)) &&
    isNumber(value.extraFilesCount) &&
    isBackupCounts(value.counts)
  );
}

export function isBackupRestoreOutcome(value: unknown): value is BackupRestoreOutcome {
  return (
    isDynamicRecord(value) &&
    value.status === "restored" &&
    (value.preRestoreBackupPath === null || isString(value.preRestoreBackupPath)) &&
    isNumber(value.restoredExtraFiles) &&
    isBackupCounts(value.counts) &&
    typeof value.requiresRestart === "boolean"
  );
}

export function isBackupTestResult(value: unknown): value is BackupTestResult {
  return (
    isDynamicRecord(value) &&
    typeof value.ok === "boolean" &&
    (value.error === undefined || isString(value.error))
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
  if (value.destinationKind !== undefined) {
    if (!isOneOf(BACKUP_DESTINATIONS, value.destinationKind)) {
      throw new Error("Invalid backup destination.");
    }
    patch.destinationKind = value.destinationKind;
  }
  if (value.s3 !== undefined) {
    if (!isDynamicRecord(value.s3) || !isString(value.s3.endpoint) || !isString(value.s3.region) || !isString(value.s3.bucket)) {
      throw new Error("Invalid S3 destination configuration.");
    }
    patch.s3 = {
      endpoint: value.s3.endpoint.trim(),
      region: value.s3.region.trim() || "auto",
      bucket: value.s3.bucket.trim(),
      ...(isString(value.s3.accessKeyId) && value.s3.accessKeyId.trim() ? { accessKeyId: value.s3.accessKeyId.trim() } : {}),
      ...(isString(value.s3.secretAccessKey) && value.s3.secretAccessKey.trim()
        ? { secretAccessKey: value.s3.secretAccessKey.trim() }
        : {}),
      ...(isString(value.s3.prefix) ? { prefix: value.s3.prefix.trim() } : {}),
      ...(typeof value.s3.forcePathStyle === "boolean" ? { forcePathStyle: value.s3.forcePathStyle } : {}),
    };
  }
  if (value.webdav !== undefined) {
    if (!isDynamicRecord(value.webdav) || !isString(value.webdav.baseUrl) || !isString(value.webdav.username)) {
      throw new Error("Invalid WebDAV destination configuration.");
    }
    patch.webdav = {
      baseUrl: value.webdav.baseUrl.trim(),
      username: value.webdav.username.trim(),
      ...(isString(value.webdav.password) && value.webdav.password ? { password: value.webdav.password } : {}),
      ...(isString(value.webdav.prefix) ? { prefix: value.webdav.prefix.trim() } : {}),
    };
  }
  return patch;
}

export function parseBackupCreateInput(value: unknown): BackupCreateInput | undefined {
  if (value === undefined) return undefined;
  if (!isDynamicRecord(value)) throw new Error("Invalid backup run input.");
  if (value.passphrase !== undefined && !isString(value.passphrase)) {
    throw new Error("Passphrase must be a string.");
  }
  const passphrase = isString(value.passphrase) && value.passphrase.length > 0 ? value.passphrase : undefined;
  return passphrase ? { passphrase } : undefined;
}

function parseArchiveTargetInput(value: unknown): BackupPreviewInput {
  if (!isDynamicRecord(value)) throw new Error("Invalid backup archive request.");
  const filePath = isString(value.filePath) && value.filePath.trim() ? value.filePath.trim() : undefined;
  const remoteKey = isString(value.remoteKey) && value.remoteKey.trim() ? value.remoteKey.trim() : undefined;
  if (!filePath && !remoteKey) {
    throw new Error("Expected a backup filePath or remoteKey.");
  }
  if (value.passphrase !== undefined && !isString(value.passphrase)) {
    throw new Error("Passphrase must be a string.");
  }
  const passphrase = isString(value.passphrase) && value.passphrase.length > 0 ? value.passphrase : undefined;
  return {
    ...(filePath ? { filePath } : {}),
    ...(remoteKey ? { remoteKey } : {}),
    ...(passphrase ? { passphrase } : {}),
  };
}

export function parseBackupPreviewInput(value: unknown): BackupPreviewInput {
  return parseArchiveTargetInput(value);
}

export function parseBackupRestoreInput(value: unknown): BackupRestoreInput {
  return parseArchiveTargetInput(value);
}
