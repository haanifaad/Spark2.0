import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type {
  BackupConfigureInput,
  BackupCreateInput,
  BackupDestinationKind,
  BackupPreviewInput,
  BackupPreviewResult,
  BackupRestoreInput,
  BackupRestoreOutcome,
  BackupRunResult,
  BackupS3PublicConfig,
  BackupStatus,
  BackupTestResult,
  BackupWebDavPublicConfig,
} from "@spark/contracts/ipc";
import { safeStorage } from "electron";
import type { BackupAuth } from "../backend/backup/backup-crypto";
import { inspectAndVerifyBackup, restoreBackupAtomically } from "../backend/backup/backup-restore";
import { LocalFsBackupDestination } from "../backend/backup/destinations/local-fs";
import { S3CompatibleBackupDestination } from "../backend/backup/destinations/s3-compatible";
import type { BackupDestinationAdapter } from "../backend/backup/destinations/types";
import { WebDavBackupDestination } from "../backend/backup/destinations/webdav";
import { BackupScheduler } from "./backup-scheduler";

const BACKUP_DIR_NAME = "backups";
const BACKUP_STATE_FILE = "backup-schedule.json";
const BACKUP_KEY_FILE = "backup-key.enc";
const BACKUP_DEST_FILE = "backup-destination.json";
const BACKUP_SECRETS_FILE = "backup-secrets.enc";
const REMOTE_PREFIX = "backups";

interface StoredDestinationConfig {
  destinationKind: BackupDestinationKind;
  s3: {
    endpoint: string;
    region: string;
    bucket: string;
    prefix: string;
    forcePathStyle: boolean;
  } | null;
  webdav: {
    baseUrl: string;
    username: string;
    prefix: string;
  } | null;
}

interface StoredDestinationSecrets {
  s3AccessKeyId?: string;
  s3SecretAccessKey?: string;
  webdavPassword?: string;
}

export interface BackupDesktopServiceOptions {
  workspaceData: string;
  getDb: () => DatabaseSync;
  liveDbPath: string;
  closeDatabase: () => void;
  relaunch?: () => void;
  appVersion: string;
}

export class BackupDesktopService {
  readonly destinationDir: string;
  private readonly keyPath: string;
  private readonly destConfigPath: string;
  private readonly secretsPath: string;
  private readonly localDestination: LocalFsBackupDestination;
  private readonly scheduler: BackupScheduler;
  private cachedKey: Uint8Array | null = null;
  private destConfig: StoredDestinationConfig;

  constructor(private readonly options: BackupDesktopServiceOptions) {
    this.destinationDir = join(options.workspaceData, BACKUP_DIR_NAME);
    this.keyPath = join(options.workspaceData, BACKUP_KEY_FILE);
    this.destConfigPath = join(options.workspaceData, BACKUP_DEST_FILE);
    this.secretsPath = join(options.workspaceData, BACKUP_SECRETS_FILE);
    this.localDestination = new LocalFsBackupDestination(this.destinationDir);
    this.destConfig = this.loadDestConfigSync();
    this.scheduler = new BackupScheduler({
      statePath: join(options.workspaceData, BACKUP_STATE_FILE),
      getDb: options.getDb,
      getAuth: () => this.resolveAuth(),
      destination: this.localDestination,
      getDestination: () => this.activeDestination(),
      appVersion: options.appVersion,
      remotePrefix: REMOTE_PREFIX,
    });
  }

  start(): void {
    this.scheduler.start();
  }

  stop(): void {
    this.scheduler.stop();
  }

  async isAsyncEncryptionReady(): Promise<boolean> {
    try {
      return await safeStorage.isAsyncEncryptionAvailable();
    } catch {
      return false;
    }
  }

  private loadDestConfigSync(): StoredDestinationConfig {
    const empty: StoredDestinationConfig = { destinationKind: "local", s3: null, webdav: null };
    try {
      if (!existsSync(this.destConfigPath)) return empty;
      const parsed = JSON.parse(readFileSync(this.destConfigPath, "utf8")) as Partial<StoredDestinationConfig>;
      const kind: BackupDestinationKind =
        parsed.destinationKind === "s3" || parsed.destinationKind === "webdav" ? parsed.destinationKind : "local";
      return {
        destinationKind: kind,
        s3: parsed.s3
          ? {
              endpoint: String(parsed.s3.endpoint ?? ""),
              region: String(parsed.s3.region ?? "auto"),
              bucket: String(parsed.s3.bucket ?? ""),
              prefix: String(parsed.s3.prefix ?? ""),
              forcePathStyle: Boolean(parsed.s3.forcePathStyle),
            }
          : null,
        webdav: parsed.webdav
          ? {
              baseUrl: String(parsed.webdav.baseUrl ?? ""),
              username: String(parsed.webdav.username ?? ""),
              prefix: String(parsed.webdav.prefix ?? ""),
            }
          : null,
      };
    } catch {
      return empty;
    }
  }

  private async saveDestConfig(): Promise<void> {
    await mkdir(join(this.destConfigPath, ".."), { recursive: true });
    await writeFile(this.destConfigPath, `${JSON.stringify(this.destConfig, null, 2)}\n`, "utf8");
  }

  private async readSecretsAsync(): Promise<StoredDestinationSecrets> {
    if (!(await this.isAsyncEncryptionReady()) || !existsSync(this.secretsPath)) return {};
    try {
      const encrypted = await readFile(this.secretsPath);
      const { result, shouldReEncrypt } = await safeStorage.decryptStringAsync(encrypted);
      if (shouldReEncrypt) {
        const reEncrypted = await safeStorage.encryptStringAsync(result);
        await writeFile(this.secretsPath, reEncrypted, { mode: 0o600 }).catch(() => undefined);
      }
      const parsed = JSON.parse(result) as StoredDestinationSecrets;
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }

  private async saveSecrets(next: StoredDestinationSecrets): Promise<void> {
    if (!(await this.isAsyncEncryptionReady())) {
      throw new Error("OS secure storage is unavailable; cannot save destination credentials.");
    }
    const encrypted = await safeStorage.encryptStringAsync(JSON.stringify(next));
    await mkdir(join(this.secretsPath, ".."), { recursive: true });
    await writeFile(this.secretsPath, encrypted, { mode: 0o600 });
  }

  private async activeDestination(): Promise<BackupDestinationAdapter> {
    const secrets = await this.readSecretsAsync();
    if (this.destConfig.destinationKind === "s3" && this.destConfig.s3) {
      const cfg = this.destConfig.s3;
      if (!cfg.endpoint || !cfg.bucket || !secrets.s3AccessKeyId || !secrets.s3SecretAccessKey) {
        throw new Error("S3 backup destination is missing endpoint, bucket, or credentials.");
      }
      return new S3CompatibleBackupDestination({
        endpoint: cfg.endpoint,
        region: cfg.region || "auto",
        bucket: cfg.bucket,
        accessKeyId: secrets.s3AccessKeyId,
        secretAccessKey: secrets.s3SecretAccessKey,
        prefix: cfg.prefix || undefined,
        forcePathStyle: cfg.forcePathStyle,
      });
    }
    if (this.destConfig.destinationKind === "webdav" && this.destConfig.webdav) {
      const cfg = this.destConfig.webdav;
      if (!cfg.baseUrl || !cfg.username || !secrets.webdavPassword) {
        throw new Error("WebDAV backup destination is missing URL, username, or password.");
      }
      return new WebDavBackupDestination({
        baseUrl: cfg.baseUrl,
        username: cfg.username,
        password: secrets.webdavPassword,
        prefix: cfg.prefix || undefined,
      });
    }
    return this.localDestination;
  }

  private async resolveAuth(): Promise<BackupAuth> {
    await this.ensureKeyLoaded();
    if (!this.cachedKey) {
      throw new Error("Backup encryption key is not initialized.");
    }
    return { key: this.cachedKey };
  }

  private async ensureKeyLoaded(): Promise<void> {
    if (this.cachedKey) return;
    if (!(await this.isAsyncEncryptionReady())) {
      throw new Error("OS secure storage is unavailable; cannot create encrypted backups.");
    }
    try {
      const encrypted = await readFile(this.keyPath);
      const { result: decoded, shouldReEncrypt } = await safeStorage.decryptStringAsync(encrypted);
      const key = Buffer.from(decoded, "base64");
      if (key.length !== 32) {
        throw new Error("Stored backup encryption key has invalid length.");
      }
      if (shouldReEncrypt) {
        const reEncrypted = await safeStorage.encryptStringAsync(decoded);
        await writeFile(this.keyPath, reEncrypted, { mode: 0o600 }).catch(() => undefined);
      }
      this.cachedKey = new Uint8Array(key);
      return;
    } catch (error) {
      const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
      if (code !== "ENOENT") {
        throw error;
      }
    }
    const generated = randomBytes(32);
    const encrypted = await safeStorage.encryptStringAsync(generated.toString("base64"));
    await mkdir(join(this.destinationDir, ".."), { recursive: true });
    await writeFile(this.keyPath, encrypted, { mode: 0o600 });
    this.cachedKey = new Uint8Array(generated);
  }

  private async publicS3(): Promise<BackupS3PublicConfig | null> {
    if (!this.destConfig.s3) return null;
    const secrets = await this.readSecretsAsync();
    return {
      ...this.destConfig.s3,
      hasCredentials: Boolean(secrets.s3AccessKeyId && secrets.s3SecretAccessKey),
    };
  }

  private async publicWebDav(): Promise<BackupWebDavPublicConfig | null> {
    if (!this.destConfig.webdav) return null;
    const secrets = await this.readSecretsAsync();
    return {
      ...this.destConfig.webdav,
      hasPassword: Boolean(secrets.webdavPassword),
    };
  }

  async getStatus(): Promise<BackupStatus> {
    const state = await this.scheduler.getState();
    let objects: Array<{ key: string; size: number; lastModified: string | null }> = [];
    try {
      const dest = await this.activeDestination();
      const listed = (await dest.list(REMOTE_PREFIX)).filter((item) => item.key.endsWith(".sparkbackup"));
      listed.sort((a, b) => (b.lastModified ?? "").localeCompare(a.lastModified ?? "") || b.key.localeCompare(a.key));
      objects = listed.map((item) => ({
        key: item.key,
        size: item.size,
        lastModified: item.lastModified ?? null,
      }));
    } catch {
      objects = [];
    }
    return {
      cadence: state.cadence,
      retentionCount: state.retentionCount,
      lastRunAt: state.lastRunAt,
      lastStatus: state.lastStatus,
      lastError: state.lastError,
      lastRemoteKey: state.lastRemoteKey,
      destinationDir: this.destinationDir,
      destinationKind: this.destConfig.destinationKind,
      s3: await this.publicS3(),
      webdav: await this.publicWebDav(),
      encryptionReady: await this.isAsyncEncryptionReady(),
      archives: objects,
    };
  }

  async configure(patch: BackupConfigureInput): Promise<BackupStatus> {
    if (patch.s3) {
      this.destConfig.s3 = {
        endpoint: patch.s3.endpoint,
        region: patch.s3.region,
        bucket: patch.s3.bucket,
        prefix: patch.s3.prefix ?? "",
        forcePathStyle: Boolean(patch.s3.forcePathStyle),
      };
      if (patch.s3.accessKeyId || patch.s3.secretAccessKey) {
        const secrets = await this.readSecretsAsync();
        await this.saveSecrets({
          ...secrets,
          ...(patch.s3.accessKeyId ? { s3AccessKeyId: patch.s3.accessKeyId } : {}),
          ...(patch.s3.secretAccessKey ? { s3SecretAccessKey: patch.s3.secretAccessKey } : {}),
        });
      }
      await this.saveDestConfig();
    }
    if (patch.webdav) {
      this.destConfig.webdav = {
        baseUrl: patch.webdav.baseUrl,
        username: patch.webdav.username,
        prefix: patch.webdav.prefix ?? "",
      };
      if (patch.webdav.password) {
        const secrets = await this.readSecretsAsync();
        await this.saveSecrets({
          ...secrets,
          webdavPassword: patch.webdav.password,
        });
      }
      await this.saveDestConfig();
    }
    if (patch.destinationKind) {
      this.destConfig.destinationKind = patch.destinationKind;
      await this.saveDestConfig();
    }
    await this.scheduler.configure({
      ...(patch.cadence !== undefined ? { cadence: patch.cadence } : {}),
      ...(patch.retentionCount !== undefined ? { retentionCount: patch.retentionCount } : {}),
    });
    return await this.getStatus();
  }

  async testDestination(): Promise<BackupTestResult> {
    try {
      const dest = await this.activeDestination();
      await dest.list(REMOTE_PREFIX);
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  }

  async runNow(input?: BackupCreateInput): Promise<BackupRunResult> {
    const auth: BackupAuth = input?.passphrase ? { passphrase: input.passphrase } : await this.resolveAuth();
    if (this.destConfig.destinationKind === "local") {
      await mkdir(this.destinationDir, { recursive: true });
    }
    const next = await this.scheduler.runOnce(new Date(), auth);
    const status = await this.getStatus();
    return {
      status,
      remoteKey: next.lastRemoteKey,
    };
  }

  private async resolveTargetArchivePath(
    input: BackupPreviewInput | BackupRestoreInput,
    tempDir: string,
  ): Promise<string> {
    if (input.filePath) {
      return input.filePath;
    }
    if (input.remoteKey) {
      const dest = await this.activeDestination();
      const localPath = join(tempDir, "downloaded.sparkbackup");
      await dest.download(input.remoteKey, localPath);
      return localPath;
    }
    throw new Error("Expected a backup filePath or remoteKey.");
  }

  async previewArchive(input: BackupPreviewInput): Promise<BackupPreviewResult> {
    const tempDir = await mkdtemp(join(tmpdir(), "spark-backup-preview-"));
    try {
      const archivePath = await this.resolveTargetArchivePath(input, tempDir);
      const auth: BackupAuth = input.passphrase ? { passphrase: input.passphrase } : await this.resolveAuth();
      const summary = await inspectAndVerifyBackup(archivePath, auth);
      return {
        archiveId: summary.manifest.archiveId,
        createdAt: summary.manifest.createdAt,
        appVersion: summary.manifest.appVersion,
        schemaVersion: summary.manifest.schemaVersion,
        targetSchemaVersion: summary.targetSchemaVersion,
        upgradedFromSchemaVersion: summary.upgradedFromSchemaVersion,
        extraFilesCount: summary.manifest.files.length,
        counts: summary.counts,
      };
    } finally {
      await rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  async restoreArchive(input: BackupRestoreInput): Promise<BackupRestoreOutcome> {
    const tempDir = await mkdtemp(join(tmpdir(), "spark-backup-restore-"));
    try {
      const archivePath = await this.resolveTargetArchivePath(input, tempDir);
      const auth: BackupAuth = input.passphrase ? { passphrase: input.passphrase } : await this.resolveAuth();
      // Pre-flight verify before touching or closing the live database.
      await inspectAndVerifyBackup(archivePath, auth);

      this.scheduler.stop();
      this.options.closeDatabase();

      const restored = await restoreBackupAtomically({
        backupPath: archivePath,
        auth,
        liveDbPath: this.options.liveDbPath,
        keepPreRestoreBackup: true,
      });

      const requiresRestart = Boolean(this.options.relaunch);
      if (this.options.relaunch) {
        const triggerRelaunch = this.options.relaunch;
        setTimeout(() => {
          triggerRelaunch();
        }, 350);
      }

      return {
        status: "restored",
        preRestoreBackupPath: restored.preRestoreBackupPath,
        restoredExtraFiles: restored.restoredExtraFiles,
        counts: restored.summary.counts,
        requiresRestart,
      };
    } finally {
      await rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  async ensureDestinationDir(): Promise<string> {
    await mkdir(this.destinationDir, { recursive: true });
    return this.destinationDir;
  }
}
