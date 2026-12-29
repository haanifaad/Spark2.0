import { stat } from "node:fs/promises";
import type { DatabaseSync } from "node:sqlite";
import type {
  SnapshotFileEntry,
  SnapshotFileStatus,
  TurnDiffDetail,
  TurnSnapshotSummary,
  WorkspaceSnapshotMode,
} from "@spark/contracts/team-protocol/workspace-diff-v1";
import {
  checkedColumn,
  databaseRow,
  databaseRows,
  optionalStringColumn,
  requiredNumberColumn,
  requiredStringColumn,
} from "../database/database-rows";
import { withTransaction } from "../database/sqlite-transaction";
import { cachedStatement } from "../database/statement-cache";
import { SnapshotBlobStore } from "./blob-store";
import { captureGitPostDiff, captureGitPreState, detectGitWorktree, type GitPreState } from "./git-snapshot";
import { captureShadowPostDiff, captureShadowPreState, type ShadowPreState } from "./shadow-snapshot";

export const DEFAULT_SNAPSHOT_RETENTION_PER_AGENT = 50;

export interface StartTurnSnapshotInput {
  turnId: string;
  agentId: string;
  threadId: string;
  workspaceRoot: string;
}

export interface PendingTurnSnapshot {
  turnId: string;
  agentId: string;
  threadId: string;
  workspaceRoot: string;
  preState: GitPreState | ShadowPreState;
}

const MODES: readonly WorkspaceSnapshotMode[] = ["git", "shadow"];
const FILE_STATUSES: readonly SnapshotFileStatus[] = ["added", "modified", "deleted", "renamed"];

function decodeSummaryRow(row: ReturnType<typeof databaseRow>): TurnSnapshotSummary | null {
  if (!row) return null;
  return {
    turnId: requiredStringColumn(row, "turn_id"),
    agentId: requiredStringColumn(row, "agent_id"),
    threadId: requiredStringColumn(row, "thread_id"),
    workspaceRoot: requiredStringColumn(row, "workspace_root"),
    mode: checkedColumn(row, "mode", MODES),
    baseRef: optionalStringColumn(row, "base_ref"),
    filesChanged: requiredNumberColumn(row, "files_changed"),
    additions: requiredNumberColumn(row, "additions"),
    deletions: requiredNumberColumn(row, "deletions"),
    createdAt: requiredStringColumn(row, "created_at"),
  };
}

function decodeFileRow(row: ReturnType<typeof databaseRows>[number]): SnapshotFileEntry {
  return {
    relPath: requiredStringColumn(row, "rel_path"),
    status: checkedColumn(row, "status", FILE_STATUSES),
    previousPath: optionalStringColumn(row, "previous_path"),
    additions: requiredNumberColumn(row, "additions"),
    deletions: requiredNumberColumn(row, "deletions"),
    isBinary: requiredNumberColumn(row, "is_binary") !== 0,
    omitted: requiredNumberColumn(row, "omitted") !== 0,
    preHash: optionalStringColumn(row, "pre_hash"),
    postHash: optionalStringColumn(row, "post_hash"),
    diffText: optionalStringColumn(row, "diff_text"),
  };
}

export class WorkspaceSnapshotStore {
  readonly blobStore: SnapshotBlobStore;
  private readonly maxPerAgent: number;

  constructor(
    private readonly db: DatabaseSync,
    blobsDir: string,
    options?: { maxPerAgent?: number },
  ) {
    this.blobStore = new SnapshotBlobStore(blobsDir);
    this.maxPerAgent = options?.maxPerAgent ?? DEFAULT_SNAPSHOT_RETENTION_PER_AGENT;
  }

  async beginTurnSnapshot(input: StartTurnSnapshotInput): Promise<PendingTurnSnapshot> {
    const info = await stat(input.workspaceRoot);
    if (!info.isDirectory()) {
      throw new Error(`Workspace root is not a directory: ${input.workspaceRoot}`);
    }

    const worktree = await detectGitWorktree(input.workspaceRoot);
    const preState = worktree
      ? await captureGitPreState(input.workspaceRoot, worktree)
      : await captureShadowPreState(input.workspaceRoot, this.blobStore);

    return {
      turnId: input.turnId,
      agentId: input.agentId,
      threadId: input.threadId,
      workspaceRoot: input.workspaceRoot,
      preState,
    };
  }

  async finishTurnSnapshot(pending: PendingTurnSnapshot): Promise<TurnDiffDetail> {
    const diff =
      pending.preState.mode === "git"
        ? await captureGitPostDiff(pending.preState, this.blobStore)
        : await captureShadowPostDiff(pending.preState, this.blobStore);

    const createdAt = new Date().toISOString();
    const baseRef = pending.preState.mode === "git" ? pending.preState.preTreeSha : null;
    const summary: TurnSnapshotSummary = {
      turnId: pending.turnId,
      agentId: pending.agentId,
      threadId: pending.threadId,
      workspaceRoot: pending.workspaceRoot,
      mode: pending.preState.mode,
      baseRef,
      filesChanged: diff.files.length,
      additions: diff.additions,
      deletions: diff.deletions,
      createdAt,
    };

    const pruned = withTransaction(this.db, () => {
      cachedStatement(this.db, "DELETE FROM workspace_turn_snapshots WHERE turn_id = ?").run(summary.turnId);
      cachedStatement(
        this.db,
        `INSERT INTO workspace_turn_snapshots (
           turn_id, agent_id, thread_id, workspace_root, mode, base_ref,
           files_changed, additions, deletions, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        summary.turnId,
        summary.agentId,
        summary.threadId,
        summary.workspaceRoot,
        summary.mode,
        summary.baseRef,
        summary.filesChanged,
        summary.additions,
        summary.deletions,
        summary.createdAt,
      );

      const insertFile = cachedStatement(
        this.db,
        `INSERT INTO workspace_snapshot_files (
           turn_id, rel_path, status, previous_path, additions, deletions,
           is_binary, omitted, pre_hash, post_hash, diff_text
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const file of diff.files) {
        insertFile.run(
          summary.turnId,
          file.relPath,
          file.status,
          file.previousPath,
          file.additions,
          file.deletions,
          file.isBinary ? 1 : 0,
          file.omitted ? 1 : 0,
          file.preHash,
          file.postHash,
          file.diffText,
        );
      }

      return this.pruneAgentSnapshotsInTx(summary.agentId);
    });

    if (pruned > 0) {
      await this.gcUnreferencedBlobs();
    }

    return { summary, files: diff.files };
  }

  getTurnDiff(turnId: string): TurnDiffDetail | null {
    const rawSummary = cachedStatement(
      this.db,
      `SELECT turn_id, agent_id, thread_id, workspace_root, mode, base_ref,
              files_changed, additions, deletions, created_at
       FROM workspace_turn_snapshots
       WHERE turn_id = ?`,
    ).get(turnId);
    const summary = decodeSummaryRow(databaseRow(rawSummary));
    if (!summary) return null;

    const rawFiles = cachedStatement(
      this.db,
      `SELECT rel_path, status, previous_path, additions, deletions,
              is_binary, omitted, pre_hash, post_hash, diff_text
       FROM workspace_snapshot_files
       WHERE turn_id = ?
       ORDER BY rel_path ASC`,
    ).all(turnId);
    return {
      summary,
      files: databaseRows(rawFiles).map(decodeFileRow),
    };
  }

  listAgentSnapshots(agentId: string, limit = this.maxPerAgent): TurnSnapshotSummary[] {
    const rows = databaseRows(
      cachedStatement(
        this.db,
        `SELECT turn_id, agent_id, thread_id, workspace_root, mode, base_ref,
                files_changed, additions, deletions, created_at
         FROM workspace_turn_snapshots
         WHERE agent_id = ?
         ORDER BY created_at DESC, rowid DESC
         LIMIT ?`,
      ).all(agentId, Math.max(1, limit)),
    );
    return rows.map((row) => {
      const parsed = decodeSummaryRow(row);
      if (!parsed) throw new Error("Failed to decode workspace snapshot summary.");
      return parsed;
    });
  }

  listThreadSnapshots(agentId: string, threadId: string, limit = this.maxPerAgent): TurnSnapshotSummary[] {
    const rows = databaseRows(
      cachedStatement(
        this.db,
        `SELECT turn_id, agent_id, thread_id, workspace_root, mode, base_ref,
                files_changed, additions, deletions, created_at
         FROM workspace_turn_snapshots
         WHERE agent_id = ? AND thread_id = ?
         ORDER BY created_at DESC, rowid DESC
         LIMIT ?`,
      ).all(agentId, threadId, Math.max(1, limit)),
    );
    return rows.map((row) => {
      const parsed = decodeSummaryRow(row);
      if (!parsed) throw new Error("Failed to decode workspace snapshot summary.");
      return parsed;
    });
  }

  referencedBlobHashes(): Set<string> {
    const rows = databaseRows(
      cachedStatement(
        this.db,
        `SELECT pre_hash AS hash FROM workspace_snapshot_files WHERE pre_hash IS NOT NULL
         UNION
         SELECT post_hash AS hash FROM workspace_snapshot_files WHERE post_hash IS NOT NULL`,
      ).all(),
    );
    const hashes = new Set<string>();
    for (const row of rows) {
      hashes.add(requiredStringColumn(row, "hash"));
    }
    return hashes;
  }

  async gcUnreferencedBlobs(): Promise<number> {
    return await this.blobStore.pruneUnreferenced(this.referencedBlobHashes());
  }

  private pruneAgentSnapshotsInTx(agentId: string): number {
    if (this.maxPerAgent <= 0) return 0;
    const staleRows = databaseRows(
      cachedStatement(
        this.db,
        `SELECT turn_id
         FROM workspace_turn_snapshots
         WHERE agent_id = ?
         ORDER BY created_at DESC, rowid DESC
         LIMIT -1 OFFSET ?`,
      ).all(agentId, this.maxPerAgent),
    );
    if (staleRows.length === 0) return 0;

    const del = cachedStatement(this.db, "DELETE FROM workspace_turn_snapshots WHERE turn_id = ?");
    for (const row of staleRows) {
      del.run(requiredStringColumn(row, "turn_id"));
    }
    return staleRows.length;
  }
}
