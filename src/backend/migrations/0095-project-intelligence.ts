import type { OpenBotMigration } from "./migration";

export const migration: OpenBotMigration = {
  version: 95,
  name: "project-intelligence",
  up: (db) =>
    db.exec(`
      CREATE TABLE IF NOT EXISTS project_events (
        id TEXT PRIMARY KEY NOT NULL,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        thread_id TEXT,
        agent_id TEXT,
        kind TEXT NOT NULL,
        summary TEXT NOT NULL,
        payload_json TEXT NOT NULL DEFAULT '{}',
        snapshot_ref TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS project_events_project_time
        ON project_events(project_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS project_tasks (
        id TEXT PRIMARY KEY NOT NULL,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'todo'
          CHECK(status IN ('todo', 'in_progress', 'review', 'done', 'blocked')),
        priority TEXT NOT NULL DEFAULT 'medium'
          CHECK(priority IN ('low', 'medium', 'high', 'urgent')),
        assigned_agent_id TEXT,
        thread_id TEXT,
        depends_on_json TEXT NOT NULL DEFAULT '[]',
        verification_status TEXT NOT NULL DEFAULT 'none'
          CHECK(verification_status IN ('none', 'pending', 'passed', 'failed')),
        due_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS project_tasks_project
        ON project_tasks(project_id, status, updated_at DESC);

      CREATE TABLE IF NOT EXISTS project_decisions (
        id TEXT PRIMARY KEY NOT NULL,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        decision TEXT NOT NULL,
        rationale TEXT NOT NULL DEFAULT '',
        alternatives_json TEXT NOT NULL DEFAULT '[]',
        tags_json TEXT NOT NULL DEFAULT '[]',
        status TEXT NOT NULL DEFAULT 'active'
          CHECK(status IN ('active', 'superseded', 'rejected')),
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS project_decisions_project
        ON project_decisions(project_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS project_graph_nodes (
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        node_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        label TEXT NOT NULL,
        path TEXT,
        metadata_json TEXT NOT NULL DEFAULT '{}',
        updated_at TEXT NOT NULL,
        PRIMARY KEY(project_id, node_id)
      );

      CREATE TABLE IF NOT EXISTS project_graph_edges (
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        source_id TEXT NOT NULL,
        target_id TEXT NOT NULL,
        edge_kind TEXT NOT NULL,
        PRIMARY KEY(project_id, source_id, target_id, edge_kind)
      );

      CREATE TABLE IF NOT EXISTS project_verification_runs (
        id TEXT PRIMARY KEY NOT NULL,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        cwd TEXT NOT NULL,
        commands_json TEXT NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('running', 'passed', 'failed')),
        results_json TEXT NOT NULL DEFAULT '[]',
        duration_ms INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS project_verification_runs_project
        ON project_verification_runs(project_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS project_turbo_grants (
        project_id TEXT PRIMARY KEY NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        revert_preset TEXT NOT NULL DEFAULT 'workspace-safe'
          CHECK(revert_preset IN ('inherit', 'read-only', 'workspace-safe', 'full-power')),
        granted_at TEXT NOT NULL,
        expires_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS project_review_comments (
        id TEXT PRIMARY KEY NOT NULL,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        file_path TEXT NOT NULL,
        line_number INTEGER,
        body TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'open'
          CHECK(status IN ('open', 'resolved', 'rejected')),
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS project_review_comments_project
        ON project_review_comments(project_id, status, created_at DESC);

      CREATE TABLE IF NOT EXISTS project_context_state (
        project_id TEXT PRIMARY KEY NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        active_tab TEXT NOT NULL DEFAULT 'overview',
        preview_url TEXT,
        active_worktree_path TEXT,
        last_prompt_draft TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL
      );
    `),
};
