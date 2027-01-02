# SPARK 2.0 — Core Recovery Changelog

**Date:** 2027-01-02

---

## Summary of Changes

### Boss Bot
- **Created `src/backend/projects/boss-bot-llm.ts`**:
  - Defined `BossBotLlmBridge` interface reusing SPARK's existing provider infrastructure.
  - Implemented `safeDeleteProjectFile` executor with strict project-folder boundary checks, traversal/root rejection, Secret Firewall, symlink `realpath` check, existence check, and post-delete verification.
  - Implemented `applyProjectPermissionChange` executor with contract enum validation and post-update verification.
  - Implemented structured LLM prompt builders and strict JSON envelope parsers for orchestration (`sendMessage`), dynamic task DAG planning (`planObjectiveWithLlm`), and communication analysis (`analyzeMessagesWithLlm`).
- **Modified `src/backend/projects/boss-bot-service.ts`**:
  - Added `setLlmBridge(...)`.
  - Replaced regex-only `sendMessage` with a real LLM-driven orchestration pipeline when `llmBridge` is attached; reports provider failures honestly without fabricating completion.
  - Added `planObjectiveWithLlm` and `analyzeMessagesWithLlm` with explicit provenance traces (`source=llm:...` vs `heuristic-fallback`).
  - Synced planned Boss Bot tasks into `ProjectIntelligenceStore` so Projects shows the same ongoing work.
  - Wired real executors for `delete_project_file`, `change_project_permissions`, and `merge_worktree` (via async `resolveApprovalAndExecute`).
- **Modified `src/main/ipc/project-handlers.ts`**:
  - Wired `bossBot.setLlmBridge(...)` directly to existing `AgentService.chooseWorkflowModel` + `AgentService.generateWorkflowText` + `extractJsonObject` (zero duplicate provider registries).
  - Switched `resolveApproval`, `planObjective`, and `analyzeMessages` to their real executor / LLM-backed methods.
  - Converted supported Projects & Boss Bot IPC handlers to `scopedHandler`.

### Projects
- **Modified `src/backend/projects/project-worktree-manager.ts`**:
  - Added `mergeProjectWorktree` with registered-worktree validation, detached-HEAD refusal, uncommitted-changes check (excluding managed `.spark-worktrees/`), `git merge --no-ff`, clean `git merge --abort` on conflicts, and conflict-file reporting.
- **Modified `packages/contracts/src/team-protocol/projects-v1.ts` & `packages/contracts/src/ipc-endpoints.ts`**:
  - Expanded `PROJECTS_TEAM_ROUTES` from 13 to 50 routes covering Projects (events, tasks CRUD, decisions, rules, turbo, X-Ray, worktrees, verification, review comments, context state) and Boss Bot controls.
  - Promoted corresponding endpoints to `scopedRequest` for remote `serverId` routing.
- **Modified `src/main/team-api/route-projects.ts`**:
  - Implemented all new remote routes with strict `requireAdmin(member)` gating on mutations, rules, X-Ray scans, worktrees, verification execution, and Boss Bot controls, plus host-path redaction for non-admin members.
- **Modified `src/renderer/src/features/projects/ProjectWorkspaceView.tsx`**:
  - Removed the `if (props.isRemoteHost)` state-wiping block; passed `props.serverId` to every Projects API call across all tabs.
  - Connected non-keyword prompts in `ProjectContextBar` to `window.openbot.bossBot.sendMessage`.
- **Modified `src/renderer/src/features/projects/ProjectContextBar.tsx`**:
  - Added `onAskBossBot` and busy state so natural-language prompts execute via Boss Bot instead of silently bouncing to a blank chat.

### ScreenDive
- **Modified `src/main/screen-dive-service.ts`**:
  - Changed child spawn `stdio` from `["ignore","ignore","ignore","ipc"]` to `["ignore","pipe","pipe","ipc"]`.
  - Added secret-redacted stdout/stderr ring buffer (`redactChildLogLine`), `startupDurationMs`, `lastExitCode`, `lastExitSignal`, structured lifecycle logging, and `getDiagnostics()`.
  - Included sanitized child stderr tail in timeout and premature-exit error messages.
  - Changed default `hybridLocalOffload` from `true` to `false`.
- **Modified `screen-dive/electron/main.ts`, `screen-dive/electron/securityManager.ts`, `screen-dive/electron/modelConfig.ts`**:
  - Guarded `tryOllamaOffload` so vision-enabled turns are never silently downgraded to blind text-only Ollama (`qwen3:4b`).
  - Added explicit warning log, audit entry, and `stepFeedback` when `supportsVision === false` during screenshot requests.
  - Changed default `hybridLocalOffload` to `false` in `SecurityManager`.
  - Added verified live model `gemini-3.1-flash-lite` to `DEFAULT_GEMINI_FALLBACK_CASCADE`.
  - Rebuilt and vendored `vendor/screen-dive/` via `bun run prepare:screen-dive`.
- **Modified `src/renderer/src/features/screen-dive/ScreenDivePanel.tsx`**:
  - Added an inline warning banner (using existing `.screen-dive-banner.is-warn` style) when a text-only model (`!supportsVision`) is active.

### Tests Added / Updated
- Created `src/backend/projects/boss-bot-recovery.test.ts` (4 tests).
- Created `src/main/screen-dive-service.test.ts` (1 test).
- Updated `src/main/team-api/route-projects.test.ts` (+1 full remote parity & auth gating test).
- Updated `src/main/ipc/project-handlers-remote.test.ts` (route count 13 → 50).
