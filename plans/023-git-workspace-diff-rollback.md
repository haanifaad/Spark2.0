# Plan 023: Git-Aware Workspace Diff & One-Click Rollback

> **State**: TODO
> **Priority**: P1 | **Size**: L | **Dependencies**: None

## Goal

Give users a lightweight safety net alongside `danger-full-access`: automatically snapshot workspace file changes per agent turn, display a unified/side-by-side diff viewer, and support one-click file or turn rollback.

## What exists today

| Capability | Where | Gap |
|---|---|---|
| Full-access agent execution | Documented in `README.md` (`danger-full-access`, `approvalPolicy: never`) | No built-in snapshot/revert safety net after an agent turn edits files. |
| GitHub connector & workflows | `src/main/github-connector-service.ts`, `src/backend/workflows/workflow-github-api.ts` | Handles remote GitHub API, not local working-tree diff/rollback per turn. |
| Files feature | `src/renderer/src/features/files/` | Shows files, not turn-scoped diffs or revert controls. |

## Scope

### Included
- **Per-turn change tracking**:
  - When a workspace is a Git repository, record base `HEAD` + working-tree patch/untracked snapshot before a turn starts, and compute the delta when the turn ends.
  - For non-Git workspaces, optionally maintain a lightweight shadow snapshot (configurable max size/file count, ignoring `node_modules`, `.git`, build outputs).
- **Turn Diff Summary Card**:
  - Compact badge on any turn that modified files (e.g., `3 files changed · +42 −11`).
  - Clicking opens a **Diff Viewer** drawer with toggleable **Unified** and **Side-by-Side** modes and syntax highlighting (`@speed-highlight/core` is already in `package.json`).
- **One-Click Selective Rollback**:
  - Revert a single file, or revert the entire turn back to its pre-turn state.
  - Guard against clobbering subsequent manual edits: detect conflicts (hash mismatch) and prompt before force-reverting.
- **Safety Limits**:
  - Skip binary/oversized files (e.g., > 2 MB) from inline diff text; still list them in changed files.
  - Automatic retention pruning (e.g., keep last 50 turn snapshots per agent).

### Non-goals
- Full Git client (staging, rebasing, branch management, commit history UI).
- Replacing user backups or version control.

## Design

1. **Snapshot Service (`src/backend/workspace-snapshots/`)**
   - `git-snapshot.ts`: uses safe argv-based `git status --porcelain`, `git diff`, and untracked file hashing (never shell string interpolation).
   - `shadow-snapshot.ts`: fallback content-addressed snapshot store for non-Git folders, bounded by configurable size limit.
   - `rollback.ts`: verifies current file SHA-256 against post-turn snapshot before restoring pre-turn content; removes newly created files if unchanged since the turn.

2. **Persistence**
   - Lightweight SQLite table (or sidecar manifest keyed by `agentId`, `threadId`, `turnId`) storing file path, status (`added`/`modified`/`deleted`), stats (`+`/`−`), and snapshot blob references.

3. **Diff Viewer UI (`src/renderer/src/features/files/` or `features/workspace-diff/`)**
   - Split file list + diff pane with unified/side-by-side toggle, word-wrap toggle, and jump-to-next-change.
   - Inline **Revert file** and header **Revert turn** actions with confirmation dialog when manual edits are detected.

## Verification Plan

- Unit tests for Git delta capture (added, modified, deleted, renamed, untracked files).
- Unit tests for rollback conflict detection when a user edits a file after the agent turn.
- Security tests confirming paths cannot escape the agent workspace root (symlink/path-traversal protection).
- Performance test verifying zero noticeable turn delay on large repos (respect `.gitignore` and ignore rules).
