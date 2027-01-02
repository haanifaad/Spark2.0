# SPARK 2.0 — Core Feature Recovery Audit

**Product:** SPARK 2.0 (`v2.1.1`)  
**Repository:** `C:\Users\Haani\Documents\Spark 2.0\Spark` (`main`)  
**Date:** 2027-01-02  
**Baseline:** `git status` clean · Bun `1.5.0` · Node `v26.15.1`

---

## 1. Baseline Verification Results

| Check | Result | Notes |
|---|---|---|
| `bun run typecheck:contracts` | PASS (exit 0) | Clean baseline |
| `bun run typecheck:node` | PASS (exit 0) | Clean baseline |
| `bun run typecheck:renderer` | PASS (exit 0) | Clean baseline |
| `vitest run src/backend/projects src/main/ipc/project-handlers-remote.test.ts src/main/team-api/route-projects.test.ts` | PASS (5 files, 29 tests, 12.94s) | All existing unit/route tests pass |
| `node --test tests/*.test.mjs` (`screen-dive/`) | PASS (22/22 tests, 983ms) | All existing ScreenDive tests pass |
| Live ScreenDive IPC bridge probe (`vendor/screen-dive/runtime/electron.exe`) | PASS (ready in 1,682ms) | Native engine `screendive-native.exe` v1.0.0 ready, OCR `en-GB` available, DPAPI key decrypted, Gemini returned 24 live models |

---

## 2. Existing Infrastructure Map (Reuse Targets)

SPARK already provides mature, unified infrastructure that MUST be reused:

- **AI Provider & Model Infrastructure (`AgentService`):**
  - `this.#providers` (`ProviderRuntime`): provider lifecycle, `ensureProvider(provider)`, `preferredProvider()`, `preferredModel()`, `createProfileClient(provider, accountId)`.
  - `this.#endpoints.available()`: live discovered `AgentModelOption[]` with capabilities.
  - `this.#profileClients`: bounded concurrency runner for tool-less side calls.
  - `generateTextWithoutTools` (`src/backend/agent/profile-generation.ts`): provider-agnostic, tool-less LLM text/structured-output execution.
  - `WarmGenerations` (`src/backend/agent/warm-generations.ts`): warm client reuse across side generations.
  - `extractJsonObject` (`src/backend/structured-output.ts`): safe JSON envelope extraction.
  - Existing reference implementation: `AgentService.#backgroundJson` (`src/backend/agent-service.ts:4271`) and `AgentService.#workflowModel` (`src/backend/agent-service.ts:4313`).
- **SQLite Persistence (existing migrations `0094`–`0097`):**
  - Projects: `project_folders`, `project_exclusions`, `project_permission_rules`, `project_threads` (+ `projects`).
  - Project Intelligence: `project_events`, `project_tasks`, `project_decisions`, `project_graph_nodes`, `project_graph_edges`, `project_verification_runs`, `project_turbo_grants`, `project_review_comments`, `project_context_state`.
  - Boss Bot: `boss_bot_configs`, `boss_bot_members`, `boss_bot_runs`, `boss_bot_tasks`, `boss_bot_approvals`, `boss_bot_decision_traces`, `boss_bot_memory`, `boss_bot_health`, `boss_bot_comm_insights`, `boss_bot_cross_project_lessons`, `boss_bot_messages`.
- **Team API / Remote Protocol:**
  - `packages/contracts/src/team-protocol/projects-v1.ts` (`PROJECTS_TEAM_CAPABILITY = "projects-v1"`).
  - `src/main/team-api/route-projects.ts` (authenticated, role-gated HTTP routes with host-path redaction for non-admins).
  - `src/main/ipc/project-handlers.ts` (`scopedHandler` / `scopedQueryHandler` for local vs remote dispatch).
- **Real Local Project Engines:**
  - `src/backend/projects/project-xray.ts`: real filesystem architecture scanner with Secret Firewall.
  - `src/backend/projects/project-worktree-manager.ts`: real `git worktree` create/list/diff/remove.
  - `src/backend/projects/project-verifier.ts`: real process execution (`powershell.exe` / `/bin/sh`) with timeout & process-tree kill.
- **ScreenDive Native Runtime & IPC Bridge:**
  - `src/main/screen-dive-service.ts` spawns `vendor/screen-dive/runtime/electron.exe` with `SCREENDIVE_PARENT_BRIDGE=1` over Node anonymous IPC (`stdio: 'ipc'`, zero TCP/HTTP/WS ports).
  - `screen-dive/electron/parentBridge.ts` + `screen-dive/electron/main.ts` (`ParentBridge` + `EngineClient` + `AiService` + `SecurityManager` + `SessionStore`).
  - Both `screen-dive/dist-electron/electron/main.js` and `vendor/screen-dive/dist-electron/electron/main.js` match (149,562 bytes, built `31-12-2026`).
  - `screendive-native.exe` matches in both locations (71,168 bytes).
  - User-only IPC guard in `src/main/ipc/screen-dive-handlers.ts` (`fromMain` top-level frame check; never exposed to agents/MCP).

---

## 3. Feature Implementation Matrix

### 3.1 Boss Bot

| Capability | Status | Files | Root Cause / Gap | Risk |
|---|---|---|---|---|
| Singleton provisioning & dashboard snapshot | REAL | `boss-bot-service.ts`, `boss-bot-store.ts`, `0096-boss-bot.ts` | Works and persists in SQLite | Low |
| Live agent/channel/delegation bridge | REAL | `src/main/ipc/project-handlers.ts:136` | `bossBot.setRuntimeBridge(...)` is wired | Low |
| Natural-language chat reasoning | MOCK | `src/backend/projects/boss-bot-service.ts:1038-1417` | Pure regex/keyword routing; canned fallback reply; zero LLM calls | High |
| Dynamic objective planning | MOCK | `src/backend/projects/boss-bot-intelligence.ts:31-234` | Static `DOMAIN_BLUEPRINTS` regex array; zero LLM planning | High |
| Communication analysis | MOCK | `src/backend/projects/boss-bot-intelligence.ts:265-360` | Word-overlap + negation regex heuristics; zero LLM classification | Medium |
| Approval: `create_bot`, `disable_user_bot` | REAL | `boss-bot-service.ts:793-824` | Executes inside `resolveApproval` | Low |
| Approval: `delete_project_file` | MISSING | `boss-bot-service.ts:825-831` | Literally records `"automatic executor not wired yet"` | High |
| Approval: `merge_worktree` | MISSING | `boss-bot-service.ts:825-831` | Literally records `"automatic executor not wired yet"` | High |
| Approval: `change_project_permissions` | MISSING | `boss-bot-service.ts:825-831` | Literally records `"automatic executor not wired yet"` | High |
| Remote Boss Bot API coverage | PARTIAL | `project-handlers.ts:506-563`, `route-projects.ts` | Only 5 of 25 endpoints are remote-scoped; ~20 are local-only | High |
| Task execution & verified completion | PARTIAL | `boss-bot-service.ts`, `boss-bot-verification.ts` | Delegates to agents but doesn't capture real reply/status tracking cleanly | Medium |
| Memory, traces, health & lessons persistence | REAL | `boss-bot-store.ts`, `0096-boss-bot.ts`, `0097-boss-bot-chat.ts` | SQLite-backed | Low |

### 3.2 Projects

| Capability | Status | Files | Root Cause / Gap | Risk |
|---|---|---|---|---|
| Local CRUD, folders, trust, exclusions | REAL | `project-store.ts`, `project-folder-inspector.ts` | SQLite-backed with transactions | Low |
| Local X-Ray architecture scan | REAL | `project-xray.ts` | Real FS walk with Secret Firewall | Low |
| Local Git worktree list/create/diff/remove | REAL | `project-worktree-manager.ts` | Real `git worktree` commands | Low |
| Git worktree merge | MISSING | `project-worktree-manager.ts` | No merge helper with conflict safety | High |
| Local verification pipeline | REAL | `project-verifier.ts` | Real process spawn, exit code, timeout, output capture | Low |
| Remote project tabs (`events`, `rules`, `turboGrant`, `xray`, `worktrees`, `verify`, `reviewComments`, `update`, `updateTask`, `deleteTask`, `addDecision`, `contextState`) | MISSING | `projects-v1.ts`, `route-projects.ts`, `project-handlers.ts`, `ProjectWorkspaceView.tsx:115-135` | Remote API omits these routes; UI clears them all when `isRemoteHost` is true | High |
| Project composer natural-language interaction | PARTIAL | `ProjectContextBar.tsx:53-61` | Only matches hardcoded `parseVoiceIntent` keywords; bounces everything else to `onStartAgentChat()` | High |
| Boss Bot ↔ Projects sync | PARTIAL | `boss-bot-service.ts`, `project-intelligence-store.ts` | Shares `intel` events/health, but Boss Bot tasks & Project tasks are disconnected | Medium |

### 3.3 ScreenDive

| Capability | Status | Files | Root Cause / Gap | Risk |
|---|---|---|---|---|
| Native engine binary & Electron runtime | REAL | `vendor/screen-dive/`, `screen-dive/engine/` | Verified live: starts in 1.68s, OCR `en-GB` ready | Low |
| Anonymous IPC ParentBridge | REAL | `parentBridge.ts`, `screen-dive-service.ts` | Zero ports, verified live with `listProviderModels` | Low |
| Startup diagnostics & stderr capture | BROKEN | `src/main/screen-dive-service.ts:695` | `stdio: ["ignore","ignore","ignore","ipc"]` discards child stdout/stderr completely | High |
| Vision routing vs `hybridLocalOffload` | BROKEN | `screen-dive/electron/main.ts:2297-2310`, `screen-dive-service.ts:207` | Default `hybridLocalOffload: true` silently routes simple tasks to text-only `ollama:qwen3:4b` with `screenshotDataUrl: undefined` | High |
| No-vision validation & clear user feedback | BROKEN | `screen-dive/electron/main.ts:2199` | Silently omits screenshot when `supportsVision === false`; defaults to non-vision `ollama/qwen3:4b` | High |
| Real user-initiated model/API config | REAL | `%APPDATA%\screen-dive\ScreenDiveData\settings.json` | DPAPI-encrypted Gemini key works (`gemini-3.1-flash-lite`, `supportsVision: true`, 24 models listed) | Low |
| Model metadata & fallback resilience | PARTIAL | `screen-dive/electron/modelConfig.ts` | Missing `gemini-3.1-flash-lite` in default cascade; `DEFAULT_PROVIDER_MODELS.ollama` is text-only `qwen3:4b` | Medium |
| Session cleanup & standalone conflict | REAL | `screen-dive-service.ts:748-789` | Handles single-instance exit code 0 cleanly; needs richer startup diagnostics & stderr capture | Medium |
| Strict isolation from agents/MCP | REAL | `src/main/ipc/screen-dive-handlers.ts` | Top-level main-frame check; never imported by `AgentService` or MCP | Low |

---

## 4. SpannerCG Contribution Summary

Used `spannercg_explore` across the repository to map:
1. Boss Bot UI ↔ IPC ↔ `BossBotService` ↔ `BossBotStore` ↔ `BossBotExecutor` call graph.
2. Projects `ProjectWorkspaceView` ↔ `project-handlers.ts` ↔ `route-projects.ts` ↔ `projects-v1.ts` ↔ `ProjectIntelligenceStore` ↔ `ProjectStore`.
3. ScreenDive `screen-dive-service.ts` ↔ `screen-dive-handlers.ts` ↔ `parentBridge.ts` ↔ `screen-dive/electron/main.ts` ↔ `EngineClient` ↔ `AiService`.
4. Existing SPARK LLM side-generation infrastructure (`AgentService`, `generateTextWithoutTools`, `WarmGenerations`, `#backgroundJson`, `#workflowModel`).

Every finding above was independently verified by reading the live files and running live probes/tests.
