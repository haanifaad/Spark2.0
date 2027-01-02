# SPARK Projects — Phase 0 Architecture Audit

**Repository:** `C:\Users\Haani\Documents\Spark 2.0\Spark` (`main`)  
**Date:** 2027-01-02

## Existing Architecture Inventory

| Area | Existing implementation | Functional status | Required action |
|---|---|---|---|
| Project creation | `ProjectStore.create` (`src/backend/projects/project-store.ts`), `CreateProjectDialog.tsx` | Working | Keep; already supports multi-folder picking via Electron native dialog |
| Folder selection | `pickFolders` (`src/main/ipc/project-handlers.ts`), `inspectProjectFolder` | Working | Keep |
| Multiple roots | `project_folders` table (`0094-projects-core.ts`), `effectiveFoldersForAgent` | Implemented but incomplete | Keep schema; add centralized `ProjectFilesystemService` for multi-root browse/read/write/search with symlink/reparse containment & audit events; expose read-only root awareness |
| Repository context | `project-xray.ts` (FS scan w/ Secret Firewall) | Working (single snapshot) | Keep; add `project-context-service.ts` + `project_context_index` for progressive multi-root / multi-repo discovery & instruction files |
| Sessions | `project_threads` (flat thread binding only) | Missing | Add `project_sessions` (`0098-project-platform.ts`) + independent lifecycle |
| Memory | `boss_bot_memory` (project-wide) & `project_decisions` | Incomplete | Add `project_session_memories` strictly isolated per `session_id` + promotion to shared decision |
| Agent execution | `setProjectFolderSource` (`agent-service.ts:1046` → `workspace-sandbox.ts`), `BossBotService` LLM bridge | Implemented, needs execution tracking | Keep `workspace-sandbox.ts` inheritance (no Turbo needed for authorized roots!); add `project_executions` + startup reconciliation |
| Tasks | `project_tasks` + `boss_bot_tasks` | Working (synced on LLM plan) | Keep; link with `project_objectives` |
| Git & Worktrees | `project-worktree-manager.ts` (list/create/diff/merge/remove) | Working | Keep; already handles clean merge, `.spark-worktrees` exclusion, conflict abort |
| Verification | `project-verifier.ts` (real spawn, timeout, process-tree kill) | Working | Keep |
| Remote projects | 50 routes in `PROJECTS_TEAM_ROUTES` / `route-projects.ts` | Working (unit/route tested) | Keep and preserve |

## Key Discovery: Agent Folder Authorization Already Hooked
- `src/backend/agent-service.ts:1046` wires `setProjectFolderSource((agentId) => this.projects.effectiveFoldersForAgent(agentId))`.
- `src/backend/agent/workspace-sandbox.ts` merges `effectiveAgentFolders` into `workspaceWritableRoots` using `isPathInside` + `fixedRealPaths`.
- **Gap found:** `effectiveFoldersForAgent` filters strictly to `access_mode = 'read-write'`, so `read-only` additional roots (e.g. a reference library) are not surfaced to project-level read/search operations. A centralized `ProjectFilesystemService` enforcing root-specific `read`/`write` checks closes this cleanly without weakening write containment!
- **Gap found:** No `project_sessions`, `project_session_memories`, `project_objectives`, `project_executions`, `project_instructions`, or `project_context_index` tables existed yet.
- **Gap found:** No multi-root file Explorer, Sessions/isolated-memory UI, Objectives/Executions tracker, or Knowledge/Instructions UI existed in `ProjectWorkspaceView.tsx`.

## Reusable Existing Services (No Duplication)
- `ProjectStore` & `ProjectIntelligenceStore`
- `workspace-sandbox.ts` & `path-containment.ts` (`isPathInside`)
- `project-policy-engine.ts` (`isSecretSensitivePath`, `evaluateProjectPolicy`)
- `project-folder-inspector.ts` (`inspectProjectFolder`)
- `project-xray.ts`, `project-worktree-manager.ts`, `project-verifier.ts`
- `BossBotService` + `AgentService.chooseWorkflowModel` / `generateWorkflowText`
