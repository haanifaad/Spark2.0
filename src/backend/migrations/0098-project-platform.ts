import type { OpenBotMigration } from "./migration";

export const migration: OpenBotMigration = {
  version: 98,
  name: "project-platform",
  up: (db) =>
    db.exec(`
      CREATE TABLE IF NOT EXISTS project_instructions (
        id TEXT PRIMARY KEY NOT NULL,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        root_path TEXT,
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        priority TEXT NOT NULL DEFAULT 'project'
          CHECK(priority IN ('project', 'root')),
        enabled INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS project_instructions_project
        ON project_instructions(project_id, priority, enabled);

      CREATE TABLE IF NOT EXISTS project_sessions (
        id TEXT PRIMARY KEY NOT NULL,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'active'
          CHECK(status IN ('active', 'archived')),
        objective_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS project_sessions_project
        ON project_sessions(project_id, status, updated_at DESC);

      CREATE TABLE IF NOT EXISTS project_session_memories (
        id TEXT PRIMARY KEY NOT NULL,
        session_id TEXT NOT NULL REFERENCES project_sessions(id) ON DELETE CASCADE,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        type TEXT NOT NULL
          CHECK(type IN ('fact', 'decision', 'constraint', 'progress', 'issue')),
        content TEXT NOT NULL,
        source_execution_id TEXT,
        confidence REAL NOT NULL DEFAULT 1.0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS project_session_memories_session
        ON project_session_memories(session_id, updated_at DESC);
      CREATE INDEX IF NOT EXISTS project_session_memories_project
        ON project_session_memories(project_id, type);

      CREATE TABLE IF NOT EXISTS project_objectives (
        id TEXT PRIMARY KEY NOT NULL,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        session_id TEXT REFERENCES project_sessions(id) ON DELETE SET NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        expected_outcome TEXT NOT NULL DEFAULT '',
        acceptance_criteria_json TEXT NOT NULL DEFAULT '[]',
        status TEXT NOT NULL DEFAULT 'draft'
          CHECK(status IN ('draft', 'research', 'planned', 'ready', 'running', 'blocked', 'completed', 'failed')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS project_objectives_project
        ON project_objectives(project_id, status, updated_at DESC);

      CREATE TABLE IF NOT EXISTS project_executions (
        id TEXT PRIMARY KEY NOT NULL,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        session_id TEXT REFERENCES project_sessions(id) ON DELETE SET NULL,
        objective_id TEXT REFERENCES project_objectives(id) ON DELETE SET NULL,
        task_id TEXT,
        agent_id TEXT,
        cwd TEXT,
        authorized_roots_json TEXT NOT NULL DEFAULT '[]',
        status TEXT NOT NULL DEFAULT 'running'
          CHECK(status IN ('running', 'completed', 'failed', 'cancelled')),
        result_summary TEXT,
        error TEXT,
        changed_files_json TEXT NOT NULL DEFAULT '[]',
        started_at TEXT NOT NULL,
        ended_at TEXT
      );
      CREATE INDEX IF NOT EXISTS project_executions_project
        ON project_executions(project_id, started_at DESC);
      CREATE INDEX IF NOT EXISTS project_executions_session
        ON project_executions(session_id, started_at DESC);
      CREATE INDEX IF NOT EXISTS project_executions_status
        ON project_executions(status);

      CREATE TABLE IF NOT EXISTS project_context_index (
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        root_path TEXT NOT NULL,
        root_name TEXT NOT NULL,
        is_git_repo INTEGER NOT NULL DEFAULT 0,
        git_branch TEXT,
        languages_json TEXT NOT NULL DEFAULT '[]',
        frameworks_json TEXT NOT NULL DEFAULT '[]',
        package_managers_json TEXT NOT NULL DEFAULT '[]',
        instruction_files_json TEXT NOT NULL DEFAULT '[]',
        entry_points_json TEXT NOT NULL DEFAULT '[]',
        file_count INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'available'
          CHECK(status IN ('available', 'missing', 'error')),
        indexed_at TEXT NOT NULL,
        PRIMARY KEY(project_id, root_path)
      );
    `),
};
