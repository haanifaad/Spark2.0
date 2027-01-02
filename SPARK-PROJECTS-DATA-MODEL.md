# SPARK Projects — Data Model

**Updated:** 2027-01-02 · SQLite migration `0098-project-platform.ts` (registered in `src/backend/migrations/registry.ts`).

## Existing Tables (`0094–0097`, preserved)
- `projects`, `project_folders`, `project_exclusions`, `project_permission_rules`, `project_threads`
- `project_events`, `project_tasks`, `project_decisions`, `project_graph_nodes`, `project_graph_edges`, `project_verification_runs`, `project_turbo_grants`, `project_review_comments`, `project_context_state`
- `boss_bot_configs`, `boss_bot_members`, `boss_bot_runs`, `boss_bot_tasks`, `boss_bot_approvals`, `boss_bot_decision_traces`, `boss_bot_memory`, `boss_bot_health`, `boss_bot_comm_insights`, `boss_bot_cross_project_lessons`, `boss_bot_messages`

## New Tables (`0098-project-platform.ts`)
- `project_instructions`: `id`, `project_id`, `root_path`, `title`, `content`, `priority ('project'|'root')`, `enabled`, `created_at`, `updated_at`
- `project_sessions`: `id`, `project_id`, `name`, `status ('active'|'archived')`, `objective_id`, `created_at`, `updated_at`
- `project_session_memories`: `id`, `session_id` (FK CASCADE), `project_id`, `type ('fact'|'decision'|'constraint'|'progress'|'issue')`, `content`, `source_execution_id`, `confidence`, `created_at`, `updated_at`
- `project_objectives`: `id`, `project_id`, `session_id`, `title`, `description`, `expected_outcome`, `acceptance_criteria_json`, `status ('draft'|'research'|'planned'|'ready'|'running'|'blocked'|'completed'|'failed')`, `created_at`, `updated_at`
- `project_executions`: `id`, `project_id`, `session_id`, `objective_id`, `task_id`, `agent_id`, `cwd`, `authorized_roots_json`, `status ('running'|'completed'|'failed'|'cancelled')`, `result_summary`, `error`, `changed_files_json`, `started_at`, `ended_at`
- `project_context_index`: PK `(project_id, root_path)`, `root_name`, `is_git_repo`, `git_branch`, `languages_json`, `frameworks_json`, `package_managers_json`, `instruction_files_json`, `entry_points_json`, `file_count`, `status ('available'|'missing'|'error')`, `indexed_at`

## Key Invariants
- Session memories are strictly scoped by `(project_id, session_id)` — no cross-session leakage.
- Promotion from session memory to shared project knowledge explicitly creates a `project_decisions` row via `promoteMemoryToDecision`.
- Objective state transitions are validated against `PROJECT_OBJECTIVE_TRANSITIONS`.
- On startup, `ProjectPlatformStore.reconcileInterruptedExecutions()` transitions stale `running` executions to `failed` with an honest restart notice.
