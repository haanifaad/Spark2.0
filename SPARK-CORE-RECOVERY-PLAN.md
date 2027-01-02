# SPARK 2.0 — Core Feature Recovery Plan

**Date:** 2027-01-02  
**Companion Audit:** `SPARK-CORE-RECOVERY-AUDIT.md`

---

## Implementation Sequence

### Stage B — ScreenDive Runtime, Diagnostics & Vision Integrity
1. **Startup diagnostics & stderr capture** (`src/main/screen-dive-service.ts`):
   - Replace `stdio: ["ignore","ignore","ignore","ipc"]` with `["ignore","pipe","pipe","ipc"]`.
   - Maintain a secret-redacted ring buffer of recent child stdout/stderr lines.
   - Track `startupDurationMs`, `lastExitCode`, `lastExitSignal`, and surface real stderr details on startup failure or timeout.
   - Log structured lifecycle events (start, ready, exit, error, timeout) without leaking API keys.
2. **Eliminate silent no-vision offload trap** (`screen-dive/electron/main.ts`, `src/main/screen-dive-service.ts`):
   - Do **not** silently offload visual/screen-dependent tasks to a text-only Ollama model (`supportsVision: false`) when the active provider supports vision (`hybridLocalOffload` default → `false` for vision-capable configs, and guard `tryOllamaOffload` to never strip screenshots when a task needs vision or when `ollama` has no vision model).
   - When the active provider has `supportsVision: false`, explicitly warn in the assistant reply/log that screenshot vision is disabled for the selected model rather than silently pretending to see the screen.
   - Update `modelConfig.ts` fallback cascade to include `gemini-3.1-flash-lite` (verified live on the user's account).
   - Keep `prepare:screen-dive` / `vendor/screen-dive/dist-electron` synchronized with `screen-dive/` source!
3. **Verify**: Run `screen-dive` unit tests + live IPC bridge probe (startup, ready, engine ok, OCR, models, clean shutdown, no orphan process).

### Stage C — Boss Bot Real LLM Orchestration, Approval Executors & Remote Parity
1. **Reuse SPARK's existing AI provider infrastructure** (`src/backend/agent-service.ts`):
   - Add a small, clean public method `generateStructuredJson` on `AgentService` that reuses `#providers`, `#endpoints`, `#profileClients`, `generateTextWithoutTools`, `extractJsonObject`, and usage tracking.
   - Zero second provider registry, zero separate API key store.
   - Respect `config.limits.preferredModel` if available on a connected provider, otherwise fall back cleanly to the preferred/available provider model.
   - Return clear, structured failure diagnostics when no provider is configured/reachable (no fabricated AI replies!).
2. **Real LLM-driven Boss Bot orchestration** (`src/backend/projects/boss-bot-service.ts`, `boss-bot-executor.ts`, `boss-bot-intelligence.ts`):
   - Add an `LlmBridge` interface on `BossBotService` (wired from `project-handlers.ts` to `service.generateStructuredJson`).
   - In `sendMessage`:
     - Build rich real project context (attached folders, real agents, real channels, tasks, pending approvals, decisions, recent chat messages, X-Ray summary, latest verification run, Boss Bot preset).
     - When LLM bridge is connected, send a structured orchestration prompt requesting validated JSON (`reply`, `intent`, `actions[]`, `plan[]`).
     - Execute validated actions through existing real handlers & policy engine: `inspect_folders`, `create_bot`, `create_channel`, `delegate_agent`, `run_xray`, `run_verification`, `pause_team`, `resume_team`, `supervise`, `plan_objective`, `disable_bot`, `request_delete_file`, `request_merge_worktree`, `request_change_permissions`, `create_project_task`.
     - If an LLM provider is **not** available or errors out, execute unambiguous explicit direct actions only where safe (or report the exact provider error honestly — NEVER pretend the LLM reasoned).
   - In `planObjectiveAsync` (and keep `planObjective` compatible for sync callers/tests): use the LLM bridge to produce dynamic task DAGs grounded in real X-Ray/project context, with validated fallback + explicit provenance trace (`source=llm` vs `source=heuristic-fallback`).
   - In `analyzeMessagesAsync`: use LLM-assisted structured communication classification (`conflict`, `missing_info`, `repetition`, `decision_summary`, `blocked`, `completed`, `duplicate_work`) with heuristic fallback clearly tagged.
3. **Real Approval Executors** (`boss-bot-service.ts`, `project-worktree-manager.ts`):
   - Add `mergeProjectWorktree` to `src/backend/projects/project-worktree-manager.ts`:
     - Validates repo identity, registered worktree, branch, clean working tree check (preserves uncommitted user changes), attempts `git merge --no-ff`, aborts cleanly on conflict and reports conflict files!
   - Implement `resolveApproval` executors for:
     - `delete_project_file`: strict path resolution & boundary check inside attached project folders (blocks traversal, blocks deleting project root itself, checks existence, deletes via `fs.unlinkSync`/`fs.rmSync`, verifies removal, records audit trace & event).
     - `merge_worktree`: calls `mergeProjectWorktree` on the approved registered worktree path & records exact commit/conflict outcome.
     - `change_project_permissions`: validates target preset (`read-only` / `workspace-safe` / `inherit` / `full-power`) or explicit permission rule payload, updates `ProjectStore` / `ProjectIntelligenceStore`, verifies effective permissions, and records audit trace & event.
   - Never allow an approval payload to authorize a different action kind or path outside the project boundary.
4. **Remote-host support for Boss Bot**:
   - Extend `packages/contracts/src/team-protocol/projects-v1.ts` and `src/main/team-api/route-projects.ts` and `src/main/ipc/project-handlers.ts` to expose supported Boss Bot operations remotely with `requireAdmin(member)`, strict project scoping, and input validation.

### Stage D — Projects Remote API Parity & Intelligent Composer
1. **Remote API parity** (`packages/contracts/src/team-protocol/projects-v1.ts`, `src/main/team-api/route-projects.ts`, `src/main/ipc/project-handlers.ts`):
   - Add authenticated, role-gated remote routes for:
     - `update`, `updateTask`, `deleteTask`, `addDecision`
     - `listEvents`, `listRules`, `addRule`, `deleteRule`, `getTurboGrant`, `grantTemporaryTurbo`, `revokeTurbo`
     - `getXRay`, `runXRay`
     - `listWorktrees`, `createWorktree`, `diffWorktree`, `mergeWorktree`, `removeWorktree`
     - `detectVerificationCommands`, `runVerification`, `listVerificationRuns`
     - `listReviewComments`, `addReviewComment`, `updateReviewComment`
     - `getContextState`, `saveContextState`
   - Update `ProjectWorkspaceView.tsx` so remote hosts load and operate all supported tabs through `window.openbot.projects.*(..., props.serverId)` instead of wiping state!
   - Non-admin members receive redacted host paths and read-only access to permitted views; admin-only mutations and command execution enforce `requireAdmin(member)`.
2. **Real NL project composer** (`ProjectContextBar.tsx`, `project-handlers.ts`):
   - Keep fast direct intent parsing (`parseVoiceIntent`), and for natural-language requests that don't match simple intents, offer direct execution through `bossBot.sendMessage` inside the project (with clear status feedback and navigation to Boss Bot / affected tab) rather than silently dropping the prompt.
3. **Boss Bot ↔ Projects task sync**:
   - When Boss Bot creates/updates orchestrated tasks via LLM action `create_project_task` or plan approval, mirror real task records into `ProjectIntelligenceStore` so Projects reflects ongoing Boss Bot work consistently.

### Stage E — Integration & Automated Testing
- Add unit/integration tests for:
  - ScreenDive startup stderr/diagnostics ring buffer, clean error reporting, and no-vision guard.
  - Boss Bot LLM orchestration pipeline (with deterministic mock LLM bridge in unit tests verifying structured planning, policy gating, approval creation, execution, and provider-failure honesty).
  - Boss Bot approval executors: `delete_project_file` (success + path-traversal blocked + missing file), `merge_worktree` (clean merge + conflict abort preserving user state), `change_project_permissions` (preset + rule update + verification).
  - Projects remote API routes: admin vs member authorization, path redaction, events, rules, X-Ray, worktrees, verification, review comments, context state.
  - Run `typecheck:contracts`, `typecheck:node`, `typecheck:renderer`, and all targeted + related tests.

### Stage F — Production Verification & Documentation
- Rebuild `vendor/screen-dive` dist-electron via `scripts/prepare-screen-dive.ts` (if `screen-dive/` sources changed).
- Run live ScreenDive IPC bridge probe against updated build.
- Produce `SPARK-CORE-ARCHITECTURE.md`, `SPARK-CORE-TEST-REPORT.md`, and `SPARK-CORE-RECOVERY-CHANGELOG.md`.
- Run `spannercg.cmd sync` after edits (if available) or note status.
- Deliver honest final report with PASS / PARTIAL / FAIL / NOT TESTED statuses.
