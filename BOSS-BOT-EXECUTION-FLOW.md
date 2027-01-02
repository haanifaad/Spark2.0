# Boss Bot — Execution Flow

## 1. Conversational Orchestration Flow (`sendMessage`)

```text
User Message (BossBotDashboard.tsx)
   │ window.openbot.bossBot.sendMessage(input, serverId)
   ▼
Main IPC (project-handlers.ts) ── local or remoteRequest(PROJECTS_TEAM_ROUTES.sendBossBotMessage)
   ▼
BossBotService.sendMessage()
   ├── Persists user message in boss_bot_messages
   ├── No llmBridge && !allowOfflineCommands?
   │      └── YES → Honest provider-unavailable response (providerStatus="unavailable")
   └── llmBridge attached → #sendMessageWithLlm()
          ├── Gather live context (project, folders, agents, channels, tasks, approvals, X-Ray, verify, history)
          ├── Wrap untrusted fields in <UNTRUSTED_DATA>
          ├── Call AgentService.chooseWorkflowModel + generateWorkflowText
          ├── Parse & validate via parseBossBotLlmEnvelope() + BOSS_BOT_TOOL_MAP
          ├── Bounded loop (max 4 steps):
          │     ├── Execute validated read/write/control/approval_request tools
          │     ├── Halt immediately if approvalCreated !== null
          │     ├── Halt if json.done !== false (safe default: single execution pass)
          │     └── If done === false: feed <UNTRUSTED_DATA label="tool_results"> back to LLM
          └── Persist boss_bot_messages with real steps, attachments, approvalId & provenance
```

## 2. Delegation Execution Lifecycle (`delegateToAgent`)

1. Checks Boss Bot is not `read-only` and target bot is not disabled in the project.
2. Computes `idempotencyKey` (caller-provided or deterministic SHA-256 key when `taskId` is present).
3. Checks `boss_bot_tasks.idempotency_key`; if already linked to an `executionId`, returns `{ deduplicated: true, deliveryStatus: "accepted", executionId }` without double-dispatching.
4. Starts a real `project_executions` row (`status = "running"`) via `ProjectPlatformStore.startExecution(...)`.
5. Calls `runtimeBridge.delegateToRealAgent(...)` forwarding `idempotencyKey` as `AgentService.sendMessage`'s `clientMessageId`.
6. On transport throw or `accepted === false`: marks `project_executions` row `"failed"` immediately.
7. On `accepted === true`: links `executionId` & `idempotencyKey` onto the task and leaves execution `"running"` (never prematurely marking the task `"completed"`). Reports: **"Dispatched to <agent> (awaiting agent result)."**

## 3. Approval Resolution Flow (`resolveApprovalAndExecute`)

```text
User clicks Approve / Reject (with resolvedBy actor)
   │
   ▼
#assertApprovalNotExpired()
   ├── Already resolved → throws "Approval is already <status>."
   └── expiresAt < now  → marks execution_status="expired", records trace, throws
   │
   ▼
Atomically transitions status='pending' → 'approved' | 'rejected' (stores resolved_by, resolved_at)
   │
   ├── If rejected → execution_status='rejected', trace logged, returns
   └── If approved → executes bound real executor:
         ├── delete_project_file        → safeDeleteProjectFile(project, targetPath, targetFingerprint)
         ├── merge_worktree             → verify computeWorktreeMergeBinding() → mergeProjectWorktree()
         ├── change_project_permissions → applyProjectPermissionChange(..., targetFingerprint)
         ├── create_bot                 → runtimeBridge.createRealAgent() (real SPARK agent in project_agents!)
         └── disable_user_bot           → store.setBotEnabled(..., false)
         │
         ├── Success → execution_status='executed', executed_at=now, trace & event logged
         └── Failure → execution_status='execution_failed', execution_error=msg, trace & event logged, throws
```

## 4. `boss_bot_tasks` ↔ `project_tasks` Sync Mapping

| `boss_bot_tasks.state` | `project_tasks.status` | `verification_status` |
|---|---|---|
| `queued`, `assigned`, `paused` | `todo` | unchanged |
| `running`, `retrying` | `in_progress` | unchanged |
| `review` | `review` | unchanged |
| `completed` (requires `verificationPassed === true`) | `done` | `passed` |
| `failed` | `blocked` | `failed` |
| `cancelled` | `blocked` | unchanged |
