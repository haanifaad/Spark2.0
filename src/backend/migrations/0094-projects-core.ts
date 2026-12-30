import type { OpenBotMigration } from "./migration";

export const migration: OpenBotMigration = {
  version: 94,
  name: "projects-core",
  up: (db) =>
    db.exec(`
      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        location_type TEXT NOT NULL DEFAULT 'local'
          CHECK(location_type IN ('local', 'remote')),
        server_id TEXT,
        primary_folder_path TEXT,
        default_mode TEXT NOT NULL DEFAULT 'local'
          CHECK(default_mode IN ('local', 'worktree')),
        guardrail_preset TEXT NOT NULL DEFAULT 'inherit'
          CHECK(guardrail_preset IN ('inherit', 'read-only', 'workspace-safe', 'full-power')),
        lifecycle_stage TEXT NOT NULL DEFAULT 'active'
          CHECK(lifecycle_stage IN ('planning', 'active', 'paused', 'maintenance', 'archived')),
        browser_profile_id TEXT,
        knowledge_collection_id TEXT,
        budget_monthly_usd REAL,
        archived_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS project_folders (
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        path TEXT NOT NULL,
        access_mode TEXT NOT NULL DEFAULT 'read-write'
          CHECK(access_mode IN ('read-only', 'read-write')),
        sort_order INTEGER NOT NULL DEFAULT 0,
        trusted_at TEXT,
        added_at TEXT NOT NULL,
        PRIMARY KEY(project_id, path)
      );
      CREATE INDEX IF NOT EXISTS project_folders_project
        ON project_folders(project_id, sort_order, added_at);

      CREATE TABLE IF NOT EXISTS project_exclusions (
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        path TEXT NOT NULL,
        added_at TEXT NOT NULL,
        PRIMARY KEY(project_id, path)
      );

      CREATE TABLE IF NOT EXISTS project_permission_rules (
        id TEXT PRIMARY KEY NOT NULL,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        effect TEXT NOT NULL CHECK(effect IN ('deny', 'ask', 'allow')),
        target_kind TEXT NOT NULL CHECK(target_kind IN ('path', 'command', 'url', 'mcp')),
        pattern TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS project_permission_rules_project
        ON project_permission_rules(project_id, effect, target_kind);

      CREATE TABLE IF NOT EXISTS project_threads (
        thread_id TEXT PRIMARY KEY NOT NULL,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        agent_id TEXT,
        mode TEXT NOT NULL DEFAULT 'local' CHECK(mode IN ('local', 'worktree')),
        worktree_path TEXT,
        worktree_branch TEXT,
        base_branch TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS project_threads_project
        ON project_threads(project_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS project_threads_agent
        ON project_threads(agent_id, created_at DESC);
    `),
};
