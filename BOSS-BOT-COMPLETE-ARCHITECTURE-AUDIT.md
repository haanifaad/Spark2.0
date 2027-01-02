# Boss Bot — Complete Architecture Audit (Phase 0)

**Product:** SPARK 2.0 (Zohin-X)  
**Repository:** `C:\Users\Haani\Documents\Spark 2.0\Spark`  
**Audit Date:** 2027-01-02  
**Investigation Tools:** SpannerCG MCP (`spannercg_explore` — online and used for call-graph and blast-radius tracing of `BossBotService`, `BossBotLlmBridge`, `resolveApproval`, `chooseWorkflowModel`, and `generateWorkflowText`), paired with direct repository reads of all Boss Bot backend, migration, IPC, Team API, contract, preload, renderer, and test files. *(Note: `spannercg.cmd sync` was intentionally skipped due to known prior stack overflow.)*

---

## 1. Existing Architecture & Dependency Map

```text
Renderer: BossBotDashboard.tsx / BossBotSidebarCard.tsx
   │ (window.openbot.bossBot.*)
   ▼
Preload: src/preload/index.ts (bridgeGroup(IPC_ENDPOINTS.bossBot, ...))
   │ (IPC invoke + decoders from @spark/contracts/ipc-boss-bot)
   ▼
Main IPC: src/main/ipc/project-handlers.ts
   ├── Local:  BossBotService (src/backend/projects/boss-bot-service.ts)
   └── Remote: remoteRequest(...) → Team API src/main/team-api/route-projects.ts
                  │ (PROJECTS_TEAM_ROUTES in @spark/contracts/team-protocol/projects-v1)
                  ▼
               BossBotService (remote host)

BossBotService Dependencies:
   ├── LLM Bridge:     setLlmBridge() → AgentService.chooseWorkflowModel / generateWorkflowText
   ├── Runtime Bridge: setRuntimeBridge() → AgentService.listAgents / createAgent / sendMessage / channels
   ├── Policy:         src/backend/projects/boss-bot-policy.ts (non-overridable safety matrix + task negotiation)
   ├── Intelligence:   src/backend/projects/boss-bot-intelligence.ts (heuristics, failure diagnosis, health, lesson redaction)
   ├── Executors:      src/backend/projects/boss-bot-executor.ts (folder scan, X-Ray, chat verification, regex command parsers)
   ├── Verification:   src/backend/projects/boss-bot-verification.ts (independent diff + command verification)
   ├── LLM Helpers:    src/backend/projects/boss-bot-llm.ts (single-shot prompt builder, envelope parser, delete/perm executors)
   ├── Worktree Mgr:   src/backend/projects/project-worktree-manager.ts (mergeProjectWorktree)
   ├── Persistence:    src/backend/projects/boss-bot-store.ts
   │                      ├── 0096-boss-bot.ts (configs, members, runs, tasks, approvals, traces, memory, health, insights, lessons)
   │                      └── 0097-boss-bot-chat.ts (messages)
   └── Sibling Stores: ProjectStore, ProjectIntelligenceStore, ProjectPlatformStore, ProjectFilesystemService
```

---

## 2. Feature Implementation Matrix

| Capability | Classification | Files | Root Cause / Gaps Found |
|---|---|---|---|
| Existing SPARK AI provider wiring | **REAL** | `project-handlers.ts:189–215`, `agent-service.ts:4342–4395` | Already reuses `chooseWorkflowModel` + `generateWorkflowText` + `extractJsonObject`. No duplicate registry exists. **Must preserve.** |
| Multi-step LLM tool-calling loop | **PARTIAL** | `boss-bot-service.ts:#sendMessageWithLlm`, `boss-bot-llm.ts` | Executes only **1** `generateJson` call; tool results (directory scans, X-Ray, verification, agent lists) are never fed back to the LLM for follow-up reasoning or grounded synthesis. |
| Formal Boss Bot Tool Registry | **MISSING** | `boss-bot-service.ts` (`switch (action.type)`) | No standalone validated registry. Missing read tools (`list_agents`, `list_channels`, `get_project_status`, `list_tasks`, `get_task_details`, `list_worktrees`, `get_latest_verification`, `get_xray_report`, `read_project_file`, `search_project_files`, `list_instructions`) and control tools (`update_project_task`, `reassign_task`, `cancel_task`, `stop_agent`). |
| Prompt-injection isolation | **MISSING** | `boss-bot-llm.ts` | Project descriptions, file names, task titles/errors, decisions, recent messages, and agent channel messages are interpolated directly into prompts with no `<UNTRUSTED_DATA>` delimiters or anti-override instructions. |
| Offline/missing-LLM honesty | **PARTIAL** | `boss-bot-service.ts:1277–1560` | When `llmBridge` IS set and fails, outage is reported honestly. When `llmBridge` is null, `sendMessage` silently falls back to a regex router + canned help response. Production must report provider unavailable honestly rather than pretending a regex router is AI reasoning. |
| Objective planning provenance | **PARTIAL** | `boss-bot-service.ts:375–425` | `planObjectiveWithLlm` uses LLM when healthy, but **silently falls back** to static `DOMAIN_BLUEPRINTS` (`decomposeObjective`) on error/empty output without surfacing provenance/fallback state in the run record or API return value. |
| Communication intelligence provenance | **PARTIAL** | `boss-bot-service.ts:1035–1075` | `analyzeMessagesWithLlm` uses LLM when healthy, but silently falls back to regex/keyword-overlap `analyzeAgentCommunications`. Needs explicit provenance & trace reporting. |
| `boss_bot_tasks` ↔ `project_tasks` sync | **BROKEN** | `boss-bot-service.ts:465–475` | `#persistPlannedDrafts` inserts a copy into `project_tasks` with `dependsOn: []` and **no foreign link** (`project_task_id`). Transitions, verification, and failures never propagate to `project_tasks`. |
| `safeDeleteProjectFile` security | **BROKEN** | `boss-bot-llm.ts:62–115` | (1) `if (!stats.isSymbolicLink() && !isInsideRoot(realTarget, realRoot))` **skips containment validation for symlinks**, allowing symlink escape deletion. (2) `rmSync(..., { recursive: stats.isDirectory() && !stats.isSymbolicLink() })` permits deleting entire directories under a single-file approval. (3) `resolveApproval` falls back to `resolved.targetRef` even when it is the project root or ambiguous chat text. |
| `create_bot` approval executor | **BROKEN** | `boss-bot-service.ts:899–920` | Approving a `create_bot` approval only inserts a virtual `bot-<uuid>` row into `boss_bot_members` instead of invoking `this.createRealAgent(...)` via `runtimeBridge` to create a real SPARK agent assigned to the project. |
| Approval binding, expiry & execution status | **MISSING** | `0096-boss-bot.ts`, `boss-bot-store.ts`, `boss-bot-service.ts:888–1034` | Approvals have no `expires_at`, no `target_fingerprint`, no `consequences`, no `resolved_by`, and no `execution_status`. If executing an approved action fails, the DB row stays stuck as `status = 'approved'` with no distinction between executed vs execution-failed. |
| `change_project_permissions` audit | **PARTIAL** | `boss-bot-llm.ts:122–170` | Applies preset/rule and verifies persistence, but does not record `previousPreset` vs `newPreset` or verify target state fingerprint before applying. |
| `merge_worktree` executor | **REAL (needs binding)** | `project-worktree-manager.ts:103–175` | Verifies registered worktree, refuses uncommitted changes in main/worktree, aborts cleanly on conflicts. Needs HEAD/branch fingerprint binding in approval flow so approved merge cannot silently merge different commits. |
| Delegation idempotency & execution tracking | **PARTIAL** | `project-handlers.ts:310–338`, `boss-bot-service.ts:1220–1245` | Uses fresh `bb-<uuid>` every call; no idempotency key, no `project_executions` row linking delegation to real execution lifecycle (`accepted`/`failed`/`unknown`). |
| Restart recovery / reconciliation | **MISSING** | `agent-service.ts:1046–1052`, `boss-bot-service.ts` | `projectPlatform.reconcileInterruptedExecutions()` exists, but `BossBotService` does NOT reconcile `boss_bot_tasks` stuck in `running`, `boss_bot_runs` stuck in `running`, or expired `pending` approvals after restart. |
| Remote-host IPC parity | **PARTIAL** | `project-handlers.ts:815–915`, `route-projects.ts`, `projects-v1.ts` | 17 of 27 `bossBot.*` handlers are `scopedHandler`; **10 handlers** (`evaluateAction`, `listBots`, `enrollBot`, `createSpecialistBot`, `setBotEnabled`, `createTask`, `assignTask`, `addMemory`, `exportLesson`, `listLessons`) use local-only `payloadHandler`. |
| Renderer remote-host `serverId` forwarding | **BROKEN** | `BossBotDashboard.tsx` | Multiple actions (`createRealAgent`, `createRealChannel`, `pauseTeam`, `resumeTeam`, `superviseTick`, `analyzeMessages`, `enrollBot`, `assignTask`, `delegateToAgent`, `transitionTask`, `verifyTask`, `cancelTask`, `addMemory`, `exportLesson`) omit `props.serverId`, hitting the local host even when viewing a remote server. |
| Renderer approval & provenance honesty | **PARTIAL** | `BossBotDashboard.tsx` | Inline approval cards do not show `consequences`, `expiresAt`, or `executionStatus` (`execution_failed` / `expired` / `executed`). Execution History runs do not display LLM vs fallback provenance. |

---

## 3. Existing Working Infrastructure (Preserved)

- **AI Provider Infrastructure:** `AgentService.chooseWorkflowModel` & `AgentService.generateWorkflowText` (single source of truth for providers, credentials, API keys, usage limits, and redaction).
- **Native Agent Runtime:** `AgentService.listAgents`, `createAgent`, `sendMessage`, `channels`, and `ProjectStore.assignAgent` (`0099-project-agents.ts`).
- **Centralized Multi-Root Filesystem:** `ProjectFilesystemService` (`listDirectory`, `readFile`, `writeFile`, `searchFiles`) with canonical containment, `realpath`, exclusions, and Secret Firewall.
- **Safety Matrix & Negotiation:** `BOSS_BOT_SAFETY_MATRIX` and `negotiateTaskAssignment` in `boss-bot-policy.ts`.
- **Independent Verification:** `verifyTaskIndependently` in `boss-bot-verification.ts` (real diff + command execution + Restricted Mode + policy rules).
- **Worktree Management:** `project-worktree-manager.ts` (registered check, clean-tree guard, `--no-ff`, conflict abort).
- **X-Ray & Project Intelligence:** `runProjectXRay` and `ProjectIntelligenceStore`.
- **Project Platform Store:** `ProjectPlatformStore` (`project_instructions`, `project_sessions`, `project_objectives`, `project_executions`).
- **SQLite Persistence:** `0096-boss-bot.ts`, `0097-boss-bot-chat.ts` (single database, zero duplication).

---

## 4. Risk Assessment & Recovery Sequence

| Priority | Area | Risk | Fix |
|---|---|---|---|
| **P0** | Symlink/directory deletion bug & un-bound approvals | High (data loss / escape) | Migration `0100-boss-bot-hardening.ts`; fix `safeDeleteProjectFile` (`lstat` + realpath containment on symlinks + `fileOnly`); SHA-256 target fingerprints, TTL expiry, `execution_status`, `resolved_by`, `consequences`. |
| **P0** | `create_bot` approval creates virtual bot instead of real SPARK agent | High (fake/partial completion) | Route approved `create_bot` through `this.createRealAgent(...)` via `runtimeBridge` (and fail honestly if bridge unavailable in real mode). |
| **P1** | Single-shot LLM call & missing tool registry | High (cannot inspect then act/synthesize) | Extract `boss-bot-tools.ts` with strict schema validation and reuse `ProjectFilesystemService`/`ProjectPlatformStore`; upgrade `#sendMessageWithLlm` to a bounded 4-step tool loop with `<UNTRUSTED_DATA>` prompt-injection fencing and honest no-provider errors. |
| **P1** | Unsynced tasks, silent fallbacks, no idempotency, no restart reconciliation | Medium-High (drift / duplicate work / misleading state) | Link `project_task_id` & sync states; persist `provenance` & surface `fallbackReason`; track `execution_id` + `idempotency_key`; implement `reconcileInterruptedState()` wired into `AgentService`. |
| **P2** | 10 local-only Boss Bot IPC handlers & missing `props.serverId` in UI | Medium (broken remote Teams UX) | Add 10 admin-gated Team API routes in `projects-v1.ts` + `route-projects.ts`; convert handlers to `scopedHandler`; pass `props.serverId` across `BossBotDashboard.tsx` and render approval `executionStatus`/expiry/consequences + run provenance. |
| **P3** | Test coverage & docs | High (verification gate) | Expand unit/integration/security tests (`boss-bot.test.ts`, `boss-bot-recovery.test.ts`, `boss-bot-security.test.ts`, `route-projects.test.ts`, `project-handlers-remote.test.ts`), run typechecks + build, and author the remaining 7 architecture/test docs. |

---

## 5. Verification Strategy

- Automated Vitest suites covering: multi-step tool loop, unknown natural-language requests, missing-provider honest errors, prompt-injection fencing, tool schema rejection, approval expiry/replay/tamper/failed-execution status, symlink-escape & directory-deletion rejection, real `create_bot` approval execution, `boss_bot_tasks` ↔ `project_tasks` sync, delegation idempotency + `project_executions` tracking, restart reconciliation, permission prev/new audit, and full 60-route remote Teams API parity with member 403 gating.
- Sequential TypeScript checks: `typecheck:contracts`, `tsconfig.node.json`, `tsconfig.web.json`, followed by `bun run build`.
- Honest reporting using `PASS` / `PARTIAL` / `FAIL` / `NOT TESTED` / `BLOCKED` (live LLM provider calls inside unit tests are mocked via `BossBotLlmBridge` and clearly distinguished from live end-to-end provider verification).
