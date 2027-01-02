# SPARK 2.0 — Core Architecture (Boss Bot, Projects & ScreenDive)

**Updated:** 2027-01-02

---

## 1. Shared Design Principles

1. **Zero duplicate AI provider infrastructure:** Boss Bot reuses `AgentService.chooseWorkflowModel` + `AgentService.generateWorkflowText` + `extractJsonObject` (`WarmGenerations`, `#providers`, `#endpoints`, `#profileClients`, and `usage` tracking).
2. **Strict user-only boundary for ScreenDive:** ScreenDive stays isolated behind `screenDiveIpcHandlers` (top-level main-frame check only) and anonymous Node IPC (`stdio: 'ipc'`, zero listening ports). Agents, MCP servers, and Boss Bot cannot invoke ScreenDive.
3. **Single SQLite source of truth:** All three features persist in SPARK's existing SQLite database (`migrations 0094–0097`). No secondary database was introduced.
4. **Backend-enforced safety:** Policy rules, Secret Firewall, non-overridable approvals, and Team API role gating (`requireAdmin`) are enforced server-side.

---

## 2. Boss Bot Architecture

```
BossBotDashboard / ProjectContextBar
        │  window.openbot.bossBot.* (scopedRequest with optional serverId)
        ▼
src/main/ipc/project-handlers.ts   ◄───►  src/main/team-api/route-projects.ts (admin-only remote API)
        │  wires runtimeBridge + llmBridge (AgentService.chooseWorkflowModel / generateWorkflowText)
        ▼
BossBotService (src/backend/projects/boss-bot-service.ts)
  ├── LLM Orchestration (boss-bot-llm.ts)
  │     ├── buildBossBotOrchestrationPrompt → AgentService.generateWorkflowText → parseBossBotLlmEnvelope
  │     ├── planObjectiveWithLlm → dynamic DAG → persists BossBotTask + syncs ProjectTask
  │     └── analyzeMessagesWithLlm → structured communication classification
  ├── Policy & Safety Matrix (boss-bot-policy.ts)
  │     └── Non-overridable gates: delete_project_file, merge_worktree, change_project_permissions, disable_user_bot, access_secret_file
  ├── Real Approval Executors (resolveApproval / resolveApprovalAndExecute)
  │     ├── create_bot / disable_user_bot
  │     ├── delete_project_file → safeDeleteProjectFile (boundary, symlink, secret, existence, post-delete verify)
  │     ├── merge_worktree → mergeProjectWorktree (registered check, clean-tree check, merge --no-ff, conflict abort)
  │     └── change_project_permissions → applyProjectPermissionChange (validated preset/rule + verify)
  ├── Live Agent/Channel Bridge (boss-bot-executor.ts)
  └── Persistence (boss-bot-store.ts + project-intelligence-store.ts)
```

- When an LLM provider is unavailable or errors during `sendMessage`, Boss Bot reports the real failure step and error text — never fabricating completion.
- When `planObjectiveWithLlm` or `analyzeMessagesWithLlm` falls back to deterministic heuristics (e.g. provider offline), provenance is recorded explicitly in decision traces (`source=llm:<provider>:<model>` vs `decomposition.llm_fallback` / `heuristic-fallback`).

---

## 3. Projects Architecture

```
ProjectWorkspaceView / ProjectContextBar
        │  window.openbot.projects.* (scopedRequest, passes props.serverId on every tab)
        ▼
src/main/ipc/project-handlers.ts
  ├── Local: ProjectStore + ProjectIntelligenceStore + X-Ray + Worktrees + Verifier
  └── Remote: PROJECTS_TEAM_ROUTES (50 routes, packages/contracts/src/team-protocol/projects-v1.ts)
              ──► src/main/team-api/route-projects.ts
                    ├── Non-admins: redacted host paths, read-only list/get/events/tasks/decisions/xray/reviews/verify-history/context
                    └── Admins: full parity (update, tasks CRUD, decisions, rules, turbo, X-Ray run, worktrees, verify run, review mutations, Boss Bot)
```

- `ProjectContextBar` executes fast local intents via `parseVoiceIntent`, and routes natural-language requests through Boss Bot's real LLM orchestration pipeline (`window.openbot.bossBot.sendMessage`).
- Boss Bot's `planObjectiveWithLlm` / `#persistPlannedDrafts` mirrors planned tasks into `ProjectIntelligenceStore` so Projects reflects ongoing Boss Bot work.

---

## 4. ScreenDive Architecture

```
ScreenDivePanel (renderer)
  └── explicit warning banner when !settings.ai.supportsVision
        │  user-only IPC (screen-dive-handlers.ts, fromMain top-level frame check)
        ▼
ScreenDiveService (src/main/screen-dive-service.ts)
  ├── spawns vendor/screen-dive/runtime/electron.exe with SCREENDIVE_PARENT_BRIDGE=1
  ├── stdio: ["ignore", "pipe", "pipe", "ipc"]  (zero ports; stdout/stderr captured in secret-redacted ring buffer)
  ├── structured lifecycle logging + getDiagnostics() (startupDurationMs, lastExitCode, lastExitSignal, recentLogs)
  └── default hybridLocalOffload: false
        │  Node anonymous IPC
        ▼
screen-dive/electron/main.ts (ParentBridge + EngineClient + AiService + SecurityManager + SessionStore)
  ├── EngineClient → screendive-native.exe (stdio JSON-lines, OCR, UIA, window mgmt, virtual input)
  ├── Vision Guard: never silently downgrades vision-enabled turns to text-only Ollama offload
  ├── Explicit no-vision warning logged & surfaced in stepFeedback when supportsVision === false
  └── modelConfig.ts fallback cascade includes verified live model gemini-3.1-flash-lite
```

- `vendor/screen-dive/` is rebuilt from canonical source `screen-dive/` via `bun run prepare:screen-dive`.
