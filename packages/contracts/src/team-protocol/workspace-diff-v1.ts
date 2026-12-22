export const WORKSPACE_DIFF_CAPABILITY = "workspace-diff-v1";

export const WORKSPACE_DIFF_ROUTES = {
  turnDiff: "/v1/workspace-diff/turn",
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
