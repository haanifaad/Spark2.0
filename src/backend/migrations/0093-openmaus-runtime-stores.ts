import type { OpenBotMigration } from "./migration";

export const migration: OpenBotMigration = {
  version: 93,
  name: "openmaus-runtime-stores",
  up: (db) =>
    db.exec(`
      CREATE TABLE IF NOT EXISTS event_automations (
        id TEXT PRIMARY KEY NOT NULL,
        agent_id TEXT NOT NULL DEFAULT '',
        name TEXT NOT NULL,
        code TEXT NOT NULL,
        definition_hash TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 1,
        state_json TEXT,
        checkpoint_json TEXT,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS event_automation_receipts (
        automation_id TEXT NOT NULL REFERENCES event_automations(id) ON DELETE CASCADE,
        event_id TEXT NOT NULL,
        received_at INTEGER NOT NULL,
        PRIMARY KEY(automation_id, event_id)
      );
      CREATE INDEX IF NOT EXISTS event_automation_receipts_at
        ON event_automation_receipts(automation_id, received_at DESC);

      CREATE TABLE IF NOT EXISTS team_incidents (
        id TEXT PRIMARY KEY NOT NULL,
        chief_agent_id TEXT NOT NULL,
        agent_id TEXT NOT NULL,
        thread_id TEXT NOT NULL,
        reason TEXT NOT NULL,
        untrusted_excerpt TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL,
        retry_count INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS team_incidents_chief
        ON team_incidents(chief_agent_id, updated_at DESC);
      CREATE INDEX IF NOT EXISTS team_incidents_thread
        ON team_incidents(thread_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS burst_jobs (
        id TEXT PRIMARY KEY NOT NULL,
        agent_id TEXT NOT NULL,
        parent_thread_id TEXT NOT NULL,
        instructions TEXT NOT NULL DEFAULT '',
        max_concurrent INTEGER NOT NULL DEFAULT 3,
        merged_output TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS burst_parts (
        id TEXT PRIMARY KEY NOT NULL,
        job_id TEXT NOT NULL REFERENCES burst_jobs(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        prompt TEXT NOT NULL,
        status TEXT NOT NULL,
        restarts INTEGER NOT NULL DEFAULT 0,
        output TEXT NOT NULL DEFAULT '',
        error TEXT
      );
      CREATE INDEX IF NOT EXISTS burst_parts_job
        ON burst_parts(job_id, status);

      CREATE TABLE IF NOT EXISTS saved_recipes (
        id TEXT PRIMARY KEY NOT NULL,
        agent_id TEXT NOT NULL DEFAULT '',
        request_text TEXT NOT NULL,
        steps_json TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS saved_recipes_agent
        ON saved_recipes(agent_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS decision_router_config (
        id INTEGER PRIMARY KEY CHECK(id = 1),
        enabled INTEGER NOT NULL DEFAULT 0,
        provider TEXT NOT NULL DEFAULT 'jev',
        api_key TEXT NOT NULL DEFAULT '',
        account_id TEXT NOT NULL DEFAULT '',
        base_url TEXT NOT NULL DEFAULT '',
        model TEXT NOT NULL DEFAULT '',
        confidence_threshold REAL NOT NULL DEFAULT 0.6,
        updated_at TEXT NOT NULL
      );
    `),
};
