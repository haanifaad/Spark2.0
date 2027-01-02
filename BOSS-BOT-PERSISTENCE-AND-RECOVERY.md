# Boss Bot — Persistence and Recovery

## 1. Single SQLite Database Schema

Boss Bot persists strictly inside SPARK's existing SQLite database (no second database):

- `0096-boss-bot.ts`: `boss_bot_configs`, `boss_bot_members`, `boss_bot_runs`, `boss_bot_tasks`, `boss_bot_approvals`, `boss_bot_decision_traces`, `boss_bot_memory`, `boss_bot_health`, `boss_bot_comm_insights`, `boss_bot_cross_project_lessons`
- `0097-boss-bot-chat.ts`: `boss_bot_messages`
- **`0100-boss-bot-hardening.ts`** (idempotent `PRAGMA table_info` additive migration):
  - `boss_bot_approvals`: `execution_status`, `execution_error`, `executed_at`, `expires_at`, `target_fingerprint`, `consequences`, `resolved_by` + index `boss_bot_approvals_expiry`
  - `boss_bot_tasks`: `project_task_id`, `idempotency_key`, `execution_id` + indexes `boss_bot_tasks_project_task`, `boss_bot_tasks_idempotency`
  - `boss_bot_runs`: `provenance`

Existing approved rows are backfilled to `execution_status = 'executed'`; existing rejected rows are backfilled to `execution_status = 'rejected'`.

## 2. Startup / Restart Reconciliation (`reconcileInterruptedState`)

Called in `src/backend/agent-service.ts` immediately after `projectPlatform.reconcileInterruptedExecutions()` and `bossBot.backfillAllProjects()`:

1. Expires overdue `pending` approvals (`execution_status = 'expired'`, `execution_error = 'Approval expired before user action.'`).
2. Transitions any `boss_bot_tasks` left in `running` → `paused` with honest error `"Interrupted by SPARK restart — inspect workspace state before resuming."` and syncs linked `project_tasks` → `todo`.
3. Transitions any `boss_bot_runs` left in `running` → `paused` with `outcomeSummary = "Interrupted by SPARK restart — review tasks before resuming."`.
4. Transitions `boss_bot_configs.status` from `orchestrating`/`planning` → `paused`.
5. Records a `recovery.restart_reconcile` decision trace and `boss_bot.restart_reconciled` project event.

**Never** blindly resubmits interrupted delegated work or marks unfinished runs completed.

## 3. Idempotency & Cross-Store Consistency

- `boss_bot_tasks.project_task_id` links orchestrated tasks to `project_tasks.id` created during planning, keeping status and verification in sync across `transitionTask`, `cancelTask`, `verifyTask`, `pauseTeam`, `resumeTeam`, and `reconcileInterruptedState`.
- `boss_bot_tasks.idempotency_key` + `execution_id` link delegated tasks to `project_executions.id` (from `ProjectPlatformStore`), deduplicating retries at both Boss Bot and `AgentService.sendMessage` (`clientMessageId`) layers.
