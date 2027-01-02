import type { OpenBotMigration } from "./migration";

/**
 * Establishes durable project-to-agent ownership (`project_agents`).
 * - Each agent has at most one owning project (`agent_id PRIMARY KEY`).
 * - Deleting a project cascades only the membership row; agents and conversations stay intact.
 * - Idempotently backfills ONLY reliably evidenced links from `project_threads` and
 *   `boss_bot_members` whose `agent_id` exists in `projection_agents` (never guesses by name).
 */
export const migration: OpenBotMigration = {
  version: 99,
  name: "project-agents",
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS project_agents (
        agent_id TEXT PRIMARY KEY NOT NULL,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        working_directory TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS project_agents_project
        ON project_agents(project_id, created_at ASC);
    `);

    const hasProjectionAgents = db
      .prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'projection_agents'`)
      .get();
    if (!hasProjectionAgents) return;

    db.exec(`
      INSERT OR IGNORE INTO project_agents (agent_id, project_id, working_directory, created_at, updated_at)
      SELECT
        pt.agent_id,
        pt.project_id,
        p.primary_folder_path,
        pt.created_at,
        pt.created_at
      FROM project_threads pt
      JOIN projects p ON p.id = pt.project_id
      WHERE pt.agent_id IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM projection_agents pa WHERE pa.agent_id = pt.agent_id
        )
      ORDER BY pt.created_at DESC;
    `);

    const hasBossBotMembers = db
      .prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'boss_bot_members'`)
      .get();
    if (hasBossBotMembers) {
      db.exec(`
        INSERT OR IGNORE INTO project_agents (agent_id, project_id, working_directory, created_at, updated_at)
        SELECT
          bm.agent_id,
          bm.project_id,
          p.primary_folder_path,
          bm.created_at,
          bm.created_at
        FROM boss_bot_members bm
        JOIN projects p ON p.id = bm.project_id
        WHERE EXISTS (
          SELECT 1 FROM projection_agents pa WHERE pa.agent_id = bm.agent_id
        )
        ORDER BY bm.created_at DESC;
      `);
    }
  },
};
