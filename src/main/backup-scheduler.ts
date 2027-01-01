import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { isNumber, isOneOf, isString } from "@spark/contracts/runtime-values";
import { Effect } from "effect";
import { writeFileAtomically } from "../backend/atomic-json-file";
import { type BackupExtraDirSpec, createEncryptedBackup } from "../backend/backup/backup-archive";
import type { BackupAuth } from "../backend/backup/backup-crypto";
import type { BackupDestinationAdapter } from "../backend/backup/destinations/types";
import { readVersionedJsonFile, type VersionedJsonFormat } from "../backend/versioned-json-store";

export type BackupScheduleCadence = "manual" | "hourly" | "daily" | "weekly";

const CADENCES: readonly BackupScheduleCadence[] = ["manual", "hourly", "daily", "weekly"];
const CADENCE_MS: Readonly<Record<Exclude<BackupScheduleCadence, "manual">, number>> = {
  hourly: 60 * 60 * 1000,
  daily: 24 * 60 * 60 * 1000,
  weekly: 7 * 24 * 60 * 60 * 1000,
};

export interface BackupScheduleState {
  version: 1;
  cadence: BackupScheduleCadence;
  retentionCount: number;
  lastRunAt: string | null;
  lastStatus: "idle" | "ok" | "error";
  lastError: string | null;
  lastRemoteKey: string | null;
}

const DEFAULT_STATE: BackupScheduleState = {
  version: 1,
  cadence: "manual",
  retentionCount: 7,
  lastRunAt: null,
  lastStatus: "idle",
  lastError: null,
  lastRemoteKey: null,
};

const BACKUP_SCHEDULE_FORMAT: VersionedJsonFormat<BackupScheduleState> = {
  current: 1,
  keepLastGood: true,
  releases: {
    1: (file) => ({
      version: 1,
      cadence: isOneOf(CADENCES, file.cadence) ? file.cadence : "manual",
      retentionCount:
        isNumber(file.retentionCount) && Number.isInteger(file.retentionCount) && file.retentionCount >= 1
          ? file.retentionCount
          : DEFAULT_STATE.retentionCount,
      lastRunAt: file.lastRunAt === null || isString(file.lastRunAt) ? file.lastRunAt : null,
      lastStatus:
        file.lastStatus === "ok" || file.lastStatus === "error" || file.lastStatus === "idle"
          ? file.lastStatus
          : "idle",
      lastError: file.lastError === null || isString(file.lastError) ? file.lastError : null,
      lastRemoteKey: file.lastRemoteKey === null || isString(file.lastRemoteKey) ? file.lastRemoteKey : null,
    }),
  },
};

export async function loadBackupScheduleState(
  statePath: string,
): Promise<{ state: BackupScheduleState; writePath: string }> {
  const loaded = await Effect.runPromise(readVersionedJsonFile(statePath, BACKUP_SCHEDULE_FORMAT));
  return {
    state: loaded.value ?? { ...DEFAULT_STATE },
    writePath: loaded.writePath,
  };
}

export async function saveBackupScheduleState(statePath: string, state: BackupScheduleState): Promise<void> {
  const loaded = await loadBackupScheduleState(statePath);
  await Effect.runPromise(writeFileAtomically(loaded.writePath, `${JSON.stringify(state, null, 2)}\n`));
}

export function isBackupDue(state: BackupScheduleState, now = new Date()): boolean {
  if (state.cadence === "manual") return false;
  if (!state.lastRunAt) return true;
  const lastMs = Date.parse(state.lastRunAt);
  if (!Number.isFinite(lastMs)) return true;
  return now.getTime() - lastMs >= CADENCE_MS[state.cadence];
}

export async function pruneBackupsBeyondRetention(
  destination: BackupDestinationAdapter,
  prefix: string,
  retentionCount: number,
): Promise<string[]> {
  if (retentionCount < 1) return [];
  const listed = (await destination.list(prefix)).filter((item) => item.key.endsWith(".sparkbackup"));
  listed.sort((a, b) => {
    const tA = a.lastModified ? Date.parse(a.lastModified) : 0;
    const tB = b.lastModified ? Date.parse(b.lastModified) : 0;
    if (Number.isFinite(tA) && Number.isFinite(tB) && tA !== tB) return tB - tA;
    return b.key.localeCompare(a.key);
  });

  const deleted: string[] = [];
  for (const stale of listed.slice(retentionCount)) {
    await destination.delete(stale.key);
    deleted.push(stale.key);
  }
  return deleted;
}

export interface BackupSchedulerOptions {
  statePath: string;
  getDb: () => DatabaseSync;
  getAuth: () => BackupAuth | Promise<BackupAuth>;
  destination: BackupDestinationAdapter;
  getDestination?: () => BackupDestinationAdapter | Promise<BackupDestinationAdapter>;
  appVersion: string;
  extraDirs?: readonly BackupExtraDirSpec[];
  remotePrefix?: string;
}

export class BackupScheduler {
  private timer: ReturnType<typeof setInterval> | null = null;
  private inFlight: Promise<BackupScheduleState> | null = null;

  constructor(private readonly options: BackupSchedulerOptions) {}

  async getState(): Promise<BackupScheduleState> {
    return (await loadBackupScheduleState(this.options.statePath)).state;
  }

  async configure(patch: Partial<Pick<BackupScheduleState, "cadence" | "retentionCount">>): Promise<BackupScheduleState> {
    const current = await this.getState();
    const next: BackupScheduleState = {
      ...current,
      cadence: patch.cadence ?? current.cadence,
      retentionCount:
        patch.retentionCount !== undefined && patch.retentionCount >= 1
          ? Math.floor(patch.retentionCount)
          : current.retentionCount,
    };
    await saveBackupScheduleState(this.options.statePath, next);
    return next;
  }

  async runOnce(now = new Date(), authOverride?: BackupAuth): Promise<BackupScheduleState> {
    if (this.inFlight) return await this.inFlight;
    this.inFlight = this.executeRun(now, authOverride).finally(() => {
      this.inFlight = null;
    });
    return await this.inFlight;
  }

  async checkAndRunIfDue(now = new Date()): Promise<{ ran: boolean; state: BackupScheduleState }> {
    const current = await this.getState();
    if (!isBackupDue(current, now)) {
      return { ran: false, state: current };
    }
    const next = await this.runOnce(now);
    return { ran: true, state: next };
  }

  start(pollIntervalMs = 60_000): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.checkAndRunIfDue().catch(() => undefined);
    }, pollIntervalMs);
    this.timer.unref?.();
  }

  stop(): void {
    if (!this.timer) return;
    clearInterval(this.timer);
    this.timer = null;
  }

  private async executeRun(now: Date, authOverride?: BackupAuth): Promise<BackupScheduleState> {
    const current = await this.getState();
    const tempDir = await mkdtemp(join(tmpdir(), "spark-sched-backup-"));
    const stamp = now.toISOString().replaceAll(":", "-").replaceAll(".", "-");
    const prefix = (this.options.remotePrefix ?? "backups").replace(/^\/+|\/+$/gu, "");
    const remoteKey = prefix ? `${prefix}/spark-${stamp}.sparkbackup` : `spark-${stamp}.sparkbackup`;
    const localTempArchive = join(tempDir, "archive.sparkbackup");
    const activeDestination = (await this.options.getDestination?.()) ?? this.options.destination;

    try {
      const auth = authOverride ?? (await this.options.getAuth());
      await createEncryptedBackup({
        db: this.options.getDb(),
        outputPath: localTempArchive,
        auth,
        appVersion: this.options.appVersion,
        extraDirs: this.options.extraDirs,
      });

      await activeDestination.upload(remoteKey, localTempArchive);
      await pruneBackupsBeyondRetention(activeDestination, prefix, current.retentionCount);

      const okState: BackupScheduleState = {
        ...current,
        lastRunAt: now.toISOString(),
        lastStatus: "ok",
        lastError: null,
        lastRemoteKey: remoteKey,
      };
      await saveBackupScheduleState(this.options.statePath, okState);
      return okState;
    } catch (error) {
      const errState: BackupScheduleState = {
        ...current,
        lastRunAt: now.toISOString(),
        lastStatus: "error",
        lastError: error instanceof Error ? error.message : String(error),
      };
      await saveBackupScheduleState(this.options.statePath, errState);
      throw error;
    } finally {
      await rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
    }
  }
}
