# SPARK Projects — Security Model

**Updated:** 2027-01-02

## 1. Multi-Root Containment (`ProjectFilesystemService`)
- Every `listDirectory`, `readFile`, and `writeFile` validates:
  1. Project exists and target `rootPath` matches an attached `project_folders` entry (case-insensitive canonical comparison on Windows).
  2. Root is currently `found` (missing/disconnected roots fail cleanly).
  3. Resolved candidate path passes SPARK's `isPathInside(root.path, candidate)` (no naive string-prefix check!).
  4. Target is not inside any `project_exclusions`.
  5. Target passes `isSecretSensitivePath` (Secret Firewall blocks `.env`, keys, credentials, etc.).
  6. `realpath` confirms existing targets (and closest existing ancestor for new writes) stay inside `realpath(root.path)` — blocking symlink/junction/reparse-point escapes.
  7. Write operations require `root.accessMode === 'read-write'`.
- Every denial records a real persisted `project.access_denied` event in `project_events`.

## 2. Agent Root Inheritance (No Turbo Required)
- `AgentService` binds `setProjectFolderSource((agentId) => this.projects.effectiveFoldersForAgent(agentId))` into `workspace-sandbox.ts`.
- Read-write project roots are automatically included in `workspaceWritableRoots` for bound project agents without requiring Turbo mode.
- Read-only roots are exposed separately via `effectiveReadOnlyFoldersForAgent` and enforced read-only by `ProjectFilesystemService`.

## 3. Destructive Operations & Remote API
- File deletions (`safeDeleteProjectFile`), Git worktree merges (`mergeProjectWorktree`), permission changes (`applyProjectPermissionChange`), and disabling user-created bots remain non-overridably approval-gated inside `BossBotService`.
- Remote Team API routes (`route-projects.ts`) enforce `requireAdmin(member)` on mutations, rules, X-Ray scans, worktree operations, verification execution, and Boss Bot controls; non-admin members receive redacted host paths.
