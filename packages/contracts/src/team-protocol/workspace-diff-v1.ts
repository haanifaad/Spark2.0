import { INPUT_LIMITS } from "../input-limits";
import { isArrayOf, isBoolean, isDynamicRecord, isNumber, isOneOf, isString } from "../runtime-values";

export const WORKSPACE_DIFF_CAPABILITY = "workspace-diff-v1";

export const WORKSPACE_DIFF_ROUTES = {
  turnDiff: "/v1/workspace-diff/turn",
  threadDiffs: "/v1/workspace-diff/thread",
  revertFile: "/v1/workspace-diff/revert-file",
  revertTurn: "/v1/workspace-diff/revert-turn",
} as const;

export const SNAPSHOT_MODES = ["git", "shadow"] as const;
export type WorkspaceSnapshotMode = (typeof SNAPSHOT_MODES)[number];

export const SNAPSHOT_FILE_STATUSES = ["added", "modified", "deleted", "renamed"] as const;
export type SnapshotFileStatus = (typeof SNAPSHOT_FILE_STATUSES)[number];

export interface TurnSnapshotSummary {
  turnId: string;
  agentId: string;
  threadId: string;
  workspaceRoot: string;
  mode: WorkspaceSnapshotMode;
  baseRef: string | null;
  filesChanged: number;
  additions: number;
  deletions: number;
  createdAt: string;
}

export interface SnapshotFileEntry {
  relPath: string;
  status: SnapshotFileStatus;
  previousPath: string | null;
  additions: number;
  deletions: number;
  isBinary: boolean;
  omitted: boolean;
  preHash: string | null;
  postHash: string | null;
  diffText: string | null;
}

export interface TurnDiffDetail {
  summary: TurnSnapshotSummary;
  files: SnapshotFileEntry[];
}

export type RevertOutcome =
  | { status: "reverted"; filesReverted: number }
  | { status: "conflict"; conflictingPaths: string[] }
  | { status: "not-found" };

export interface GetTurnDiffInput {
  agentId: string;
  turnId: string;
}

export interface ListThreadDiffsInput {
  agentId: string;
  threadId: string;
  limit?: number;
}

export interface RevertTurnFileInput {
  agentId: string;
  turnId: string;
  relPath: string;
  force?: boolean;
}

export interface RevertTurnInput {
  agentId: string;
  turnId: string;
  force?: boolean;
}

function isStringOrNull(value: unknown): value is string | null {
  return value === null || isString(value);
}

export function isTurnSnapshotSummary(value: unknown): value is TurnSnapshotSummary {
  return (
    isDynamicRecord(value) &&
    isString(value.turnId) &&
    isString(value.agentId) &&
    isString(value.threadId) &&
    isString(value.workspaceRoot) &&
    isOneOf(SNAPSHOT_MODES, value.mode) &&
    isStringOrNull(value.baseRef) &&
    isNumber(value.filesChanged) &&
    isNumber(value.additions) &&
    isNumber(value.deletions) &&
    isString(value.createdAt)
  );
}

export function isTurnSnapshotSummaryList(value: unknown): value is TurnSnapshotSummary[] {
  return isArrayOf(value, isTurnSnapshotSummary);
}

export function isSnapshotFileEntry(value: unknown): value is SnapshotFileEntry {
  return (
    isDynamicRecord(value) &&
    isString(value.relPath) &&
    isOneOf(SNAPSHOT_FILE_STATUSES, value.status) &&
    isStringOrNull(value.previousPath) &&
    isNumber(value.additions) &&
    isNumber(value.deletions) &&
    isBoolean(value.isBinary) &&
    isBoolean(value.omitted) &&
    isStringOrNull(value.preHash) &&
    isStringOrNull(value.postHash) &&
    isStringOrNull(value.diffText)
  );
}

export function isTurnDiffDetail(value: unknown): value is TurnDiffDetail {
  return (
    isDynamicRecord(value) &&
    isTurnSnapshotSummary(value.summary) &&
    isArrayOf(value.files, isSnapshotFileEntry)
  );
}

export function isOptionalTurnDiffDetail(value: unknown): value is TurnDiffDetail | null {
  return value === null || isTurnDiffDetail(value);
}

export function isRevertOutcome(value: unknown): value is RevertOutcome {
  if (!isDynamicRecord(value) || !isString(value.status)) return false;
  if (value.status === "not-found") return true;
  if (value.status === "reverted") return isNumber(value.filesReverted);
  if (value.status === "conflict") return isArrayOf(value.conflictingPaths, isString);
  return false;
}

export function parseGetTurnDiffInput(value: unknown): GetTurnDiffInput {
  if (
    !isDynamicRecord(value) ||
    !isString(value.agentId) ||
    !value.agentId.trim() ||
    value.agentId.length > INPUT_LIMITS.identifier ||
    !isString(value.turnId) ||
    !value.turnId.trim() ||
    value.turnId.length > INPUT_LIMITS.identifier
  ) {
    throw new Error("Invalid turn diff request.");
  }
  return { agentId: value.agentId.trim(), turnId: value.turnId.trim() };
}

export function parseListThreadDiffsInput(value: unknown): ListThreadDiffsInput {
  if (
    !isDynamicRecord(value) ||
    !isString(value.agentId) ||
    !value.agentId.trim() ||
    value.agentId.length > INPUT_LIMITS.identifier ||
    !isString(value.threadId) ||
    !value.threadId.trim() ||
    value.threadId.length > INPUT_LIMITS.identifier
  ) {
    throw new Error("Invalid thread diffs request.");
  }
  const limit =
    value.limit !== undefined
      ? (() => {
          if (!isNumber(value.limit) || !Number.isFinite(value.limit) || value.limit < 1 || value.limit > 200) {
            throw new Error("Invalid thread diffs limit.");
          }
          return Math.floor(value.limit);
        })()
      : undefined;
  return {
    agentId: value.agentId.trim(),
    threadId: value.threadId.trim(),
    ...(limit !== undefined ? { limit } : {}),
  };
}

export function parseRevertTurnFileInput(value: unknown): RevertTurnFileInput {
  if (
    !isDynamicRecord(value) ||
    !isString(value.agentId) ||
    !value.agentId.trim() ||
    value.agentId.length > INPUT_LIMITS.identifier ||
    !isString(value.turnId) ||
    !value.turnId.trim() ||
    value.turnId.length > INPUT_LIMITS.identifier ||
    !isString(value.relPath) ||
    !value.relPath.trim() ||
    value.relPath.length > 2048
  ) {
    throw new Error("Invalid file revert request.");
  }
  if (value.force !== undefined && typeof value.force !== "boolean") {
    throw new Error("Invalid force flag.");
  }
  return {
    agentId: value.agentId.trim(),
    turnId: value.turnId.trim(),
    relPath: value.relPath.trim(),
    ...(value.force !== undefined ? { force: value.force } : {}),
  };
}

export function parseRevertTurnInput(value: unknown): RevertTurnInput {
  if (
    !isDynamicRecord(value) ||
    !isString(value.agentId) ||
    !value.agentId.trim() ||
    value.agentId.length > INPUT_LIMITS.identifier ||
    !isString(value.turnId) ||
    !value.turnId.trim() ||
    value.turnId.length > INPUT_LIMITS.identifier
  ) {
    throw new Error("Invalid turn revert request.");
  }
  if (value.force !== undefined && typeof value.force !== "boolean") {
    throw new Error("Invalid force flag.");
  }
  return {
    agentId: value.agentId.trim(),
    turnId: value.turnId.trim(),
    ...(value.force !== undefined ? { force: value.force } : {}),
  };
}
