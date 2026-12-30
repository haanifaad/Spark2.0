import type { OpenBotMigration } from "./migration";

export const migration: OpenBotMigration = {
  version: 96,
  name: "boss-bot",
  up: (db) =>
    db.exec(`
      CREATE TABLE IF NOT EXISTS boss_bot_configs (
        project_id TEXT PRIMARY KEY NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        name TEXT NOT NULL DEFAULT 'Boss Bot',
        badge TEXT NOT NULL DEFAULT 'Master',
        status TEXT NOT NULL DEFAULT 'idle'
          CHECK(status IN ('idle', 'planning', 'orchestrating', 'paused', 'waiting_approval', 'completed', 'failed')),
        permission_preset TEXT NOT NULL DEFAULT 'workspace-safe'
          CHECK(permission_preset IN ('inherit', 'read-only', 'workspace-safe', 'full-power')),
        auto_create_bots INTEGER NOT NULL DEFAULT 1,
        allow_cross_project_learning INTEGER NOT NULL DEFAULT 0,
        managed_bot_types_json TEXT NOT NULL DEFAULT '["coding","research","browser","computer-use","file-management","general"]',
        limits_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS boss_bot_members (
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        agent_id TEXT NOT NULL,
        name TEXT NOT NULL,
        specialty TEXT NOT NULL,
        bot_type TEXT NOT NULL DEFAULT 'general'
          CHECK(bot_type IN ('coding', 'research', 'browser', 'computer-use', 'file-management', 'general')),
        created_by TEXT NOT NULL DEFAULT 'user'
          CHECK(created_by IN ('user', 'boss-bot')),
        enabled INTEGER NOT NULL DEFAULT 1,
        capabilities_json TEXT NOT NULL DEFAULT '[]',
        tools_json TEXT NOT NULL DEFAULT '[]',
        model_id TEXT,
        max_capacity INTEGER NOT NULL DEFAULT 2,
        active_task_count INTEGER NOT NULL DEFAULT 0,
        success_count INTEGER NOT NULL DEFAULT 0,
        failure_count INTEGER NOT NULL DEFAULT 0,
        last_active_at TEXT,
        created_at TEXT NOT NULL,
        PRIMARY KEY(project_id, agent_id)
      );
      CREATE INDEX IF NOT EXISTS boss_bot_members_project
        ON boss_bot_members(project_id, enabled, created_by);

      CREATE TABLE IF NOT EXISTS boss_bot_runs (
        id TEXT PRIMARY KEY NOT NULL,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        objective TEXT NOT NULL,
        plan_summary TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'planning'
          CHECK(status IN ('planning', 'running', 'paused', 'completed', 'failed', 'cancelled')),
        agents_involved_json TEXT NOT NULL DEFAULT '[]',
        decisions_made_json TEXT NOT NULL DEFAULT '[]',
        files_changed_json TEXT NOT NULL DEFAULT '[]',
        verification_results_json TEXT NOT NULL DEFAULT '[]',
        tokens_used INTEGER NOT NULL DEFAULT 0,
        outcome_summary TEXT,
        started_at TEXT NOT NULL,
        ended_at TEXT
      );
      CREATE INDEX IF NOT EXISTS boss_bot_runs_project
        ON boss_bot_runs(project_id, started_at DESC);

      CREATE TABLE IF NOT EXISTS boss_bot_tasks (
        id TEXT PRIMARY KEY NOT NULL,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        run_id TEXT REFERENCES boss_bot_runs(id) ON DELETE SET NULL,
        parent_task_id TEXT,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        acceptance_criteria_json TEXT NOT NULL DEFAULT '[]',
        required_bot_type TEXT NOT NULL DEFAULT 'coding'
          CHECK(required_bot_type IN ('coding', 'research', 'browser', 'computer-use', 'file-management', 'general')),
        required_capabilities_json TEXT NOT NULL DEFAULT '[]',
        required_tools_json TEXT NOT NULL DEFAULT '[]',
        depends_on_json TEXT NOT NULL DEFAULT '[]',
        parallel_group TEXT,
        state TEXT NOT NULL DEFAULT 'queued'
          CHECK(state IN ('queued', 'assigned', 'running', 'review', 'completed', 'paused', 'failed', 'cancelled', 'retrying')),
        assigned_bot_id TEXT,
        allow_subagents INTEGER NOT NULL DEFAULT 0,
        worktree_path TEXT,
        created_by TEXT NOT NULL DEFAULT 'boss-bot'
          CHECK(created_by IN ('boss-bot', 'user')),
        performed_by_boss INTEGER NOT NULL DEFAULT 0,
        retry_count INTEGER NOT NULL DEFAULT 0,
        tokens_used INTEGER NOT NULL DEFAULT 0,
        error TEXT,
        verification_run_id TEXT,
        verification_passed INTEGER,
        verification_summary TEXT,
        negotiation_json TEXT,
        recovery_json TEXT,
        last_heartbeat_at TEXT,
        timeout_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS boss_bot_tasks_project
        ON boss_bot_tasks(project_id, state, updated_at DESC);

      CREATE TABLE IF NOT EXISTS boss_bot_approvals (
        id TEXT PRIMARY KEY NOT NULL,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        run_id TEXT,
        action_kind TEXT NOT NULL,
        title TEXT NOT NULL,
        summary TEXT NOT NULL,
        target_ref TEXT,
        payload_json TEXT NOT NULL DEFAULT '{}',
        status TEXT NOT NULL DEFAULT 'pending'
          CHECK(status IN ('pending', 'approved', 'rejected')),
        rationale TEXT NOT NULL DEFAULT '',
        requested_at TEXT NOT NULL,
        resolved_at TEXT
      );
      CREATE INDEX IF NOT EXISTS boss_bot_approvals_project
        ON boss_bot_approvals(project_id, status, requested_at DESC);

      CREATE TABLE IF NOT EXISTS boss_bot_decision_traces (
        id TEXT PRIMARY KEY NOT NULL,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        run_id TEXT,
        kind TEXT NOT NULL,
        title TEXT NOT NULL,
        rationale TEXT NOT NULL,
        evidence_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS boss_bot_traces_project
        ON boss_bot_decision_traces(project_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS boss_bot_memory (
        id TEXT PRIMARY KEY NOT NULL,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        kind TEXT NOT NULL
          CHECK(kind IN ('objective', 'architecture', 'failure', 'capability', 'issue', 'history')),
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        source_ref TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS boss_bot_memory_project
        ON boss_bot_memory(project_id, kind, created_at DESC);

      CREATE TABLE IF NOT EXISTS boss_bot_health (
        project_id TEXT PRIMARY KEY NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        architecture_health INTEGER NOT NULL DEFAULT 100,
        build_health INTEGER NOT NULL DEFAULT 100,
        test_health INTEGER NOT NULL DEFAULT 100,
        security_findings INTEGER NOT NULL DEFAULT 0,
        tech_debt_count INTEGER NOT NULL DEFAULT 0,
        progress_percent INTEGER NOT NULL DEFAULT 0,
        overall_score INTEGER NOT NULL DEFAULT 100,
        status TEXT NOT NULL DEFAULT 'healthy'
          CHECK(status IN ('healthy', 'warning', 'critical')),
        summary TEXT NOT NULL DEFAULT '',
        assessed_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS boss_bot_comm_insights (
        id TEXT PRIMARY KEY NOT NULL,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        channel_id TEXT,
        kind TEXT NOT NULL
          CHECK(kind IN ('conflict', 'missing_info', 'repetition', 'decision_summary')),
        title TEXT NOT NULL,
        summary TEXT NOT NULL,
        involved_agents_json TEXT NOT NULL DEFAULT '[]',
        recommended_action TEXT NOT NULL DEFAULT '',
        resolved INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS boss_bot_comm_insights_project
        ON boss_bot_comm_insights(project_id, resolved, created_at DESC);

      CREATE TABLE IF NOT EXISTS boss_bot_cross_project_lessons (
        id TEXT PRIMARY KEY NOT NULL,
        source_category TEXT NOT NULL DEFAULT 'general'
          CHECK(source_category IN ('coding', 'research', 'browser', 'computer-use', 'file-management', 'general')),
        title TEXT NOT NULL,
        lesson TEXT NOT NULL,
        tags_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL
      );
    `),
};
