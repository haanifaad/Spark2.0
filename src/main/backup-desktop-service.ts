import { randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type { BackupConfigureInput, BackupRunResult, BackupStatus } from "@spark/contracts/ipc";
import { safeStorage } from "electron";
import type { BackupAuth } from "../backend/backup/backup-crypto";
import { LocalFsBackupDestination } from "../backend/backup/destinations/local-fs";
import { BackupScheduler } from "./backup-scheduler";

const BACKUP_DIR_NAME = "backups";
const BACKUP_STATE_FILE = "backup-schedule.json";
const BACKUP_KEY_FILE = "backup-key.enc";
const REMOTE_PREFIX = "backups";

export interface BackupDesktopServiceOptions {
  workspaceData: string;
  getDb: () => DatabaseSync;
  appVersion: string;
}

export class BackupDesktopService {
  readonly destinationDir: string;
  private readonly keyPath: string;
  private readonly destination: LocalFsBackupDestination;
  private readonly scheduler: BackupScheduler;
  private cachedKey: Uint8Array | null = null;

  constructor(options: BackupDesktopServiceOptions) {
    this.destinationDir = join(options.workspaceData, BACKUP_DIR_NAME);
    this.keyPath = join(options.workspaceData, BACKUP_KEY_FILE);
    this.destination = new LocalFsBackupDestination(this.destinationDir);
    this.scheduler = new BackupScheduler({
      statePath: join(options.workspaceData, BACKUP_STATE_FILE),
      getDb: options.getDb,
      getAuth: () => this.resolveAuth(),
      destination: this.destination,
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

  isEncryptionReady(): boolean {
    try {
      return safeStorage.isEncryptionAvailable();
    } catch {
      return false;
    }
  }

  private resolveAuth(): BackupAuth {
    if (!this.cachedKey) {
      throw new Error("Backup encryption key is not initialized.");
    }
    return { key: this.cachedKey };
  }

  private async ensureKeyLoaded(): Promise<void> {
    if (this.cachedKey) return;
    if (!this.isEncryptionReady()) {
      throw new Error("OS secure storage is unavailable; cannot create encrypted backups.");
    }
    try {
      const encrypted = await readFile(this.keyPath);
      const decoded = safeStorage.decryptString(encrypted);
      const key = Buffer.from(decoded, "base64");
      if (key.length !== 32) {
        throw new Error("Stored backup encryption key has invalid length.");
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
    const encrypted = safeStorage.encryptString(generated.toString("base64"));
    await mkdir(join(this.destinationDir, ".."), { recursive: true });
    await writeFile(this.keyPath, encrypted, { mode: 0o600 });
    this.cachedKey = new Uint8Array(generated);
  }

  async getStatus(): Promise<BackupStatus> {
    const state = await this.scheduler.getState();
    const objects = (await this.destination.list(REMOTE_PREFIX)).filter((item) => item.key.endsWith(".sparkbackup"));
    objects.sort((a, b) => (b.lastModified ?? "").localeCompare(a.lastModified ?? "") || b.key.localeCompare(a.key));
    return {
      cadence: state.cadence,
      retentionCount: state.retentionCount,
      lastRunAt: state.lastRunAt,
      lastStatus: state.lastStatus,
      lastError: state.lastError,
      lastRemoteKey: state.lastRemoteKey,
      destinationDir: this.destinationDir,
      encryptionReady: this.isEncryptionReady(),
      archives: objects.map((item) => ({
        key: item.key,
        size: item.size,
        lastModified: item.lastModified ?? null,
      })),
    };
  }

  async configure(patch: BackupConfigureInput): Promise<BackupStatus> {
    await this.scheduler.configure(patch);
    return await this.getStatus();
  }

  async runNow(): Promise<BackupRunResult> {
    await this.ensureKeyLoaded();
    await mkdir(this.destinationDir, { recursive: true });
    const next = await this.scheduler.runOnce();
    const status = await this.getStatus();
    return {
      status,
      remoteKey: next.lastRemoteKey,
    };
  }

  async ensureDestinationDir(): Promise<string> {
    await mkdir(this.destinationDir, { recursive: true });
    return this.destinationDir;
  }
}
