import type { OpenBotMigration } from "./migration";

export const migration: OpenBotMigration = {
  version: 91,
  name: "guardrails-router-audit",
  up: (db) =>
    db.exec(`
      CREATE TABLE IF NOT EXISTS agent_guardrails (
        agent_id TEXT PRIMARY KEY NOT NULL,
        profile TEXT NOT NULL DEFAULT 'workspace-safe'
          CHECK(profile IN ('read-only', 'workspace-safe', 'full-power')),
        max_commands_per_turn INTEGER CHECK(max_commands_per_turn IS NULL OR max_commands_per_turn > 0),
        allow_network INTEGER NOT NULL DEFAULT 1 CHECK(allow_network IN (0, 1)),
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS turn_action_audits (
        id TEXT PRIMARY KEY NOT NULL,
        agent_id TEXT NOT NULL,
        thread_id TEXT NOT NULL,
        turn_id TEXT NOT NULL,
        tool_name TEXT NOT NULL,
        category TEXT NOT NULL,
        target_summary TEXT NOT NULL,
        status TEXT NOT NULL,
        duration_ms INTEGER,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS turn_action_audits_turn
        ON turn_action_audits(agent_id, turn_id, created_at);

      CREATE TABLE IF NOT EXISTS model_routing_policies (
        id TEXT PRIMARY KEY NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0, 1)),
        fast_model TEXT,
        coding_model TEXT,
        reasoning_model TEXT,
        prefer_fallback_on_429 INTEGER NOT NULL DEFAULT 1 CHECK(prefer_fallback_on_429 IN (0, 1)),
        monthly_spend_alert_usd REAL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS routing_failover_events (
        id TEXT PRIMARY KEY NOT NULL,
        agent_id TEXT,
        from_provider TEXT NOT NULL,
        from_model TEXT NOT NULL,
        to_provider TEXT,
        to_model TEXT,
        reason TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS routing_failover_events_created
        ON routing_failover_events(created_at DESC);
    `),
};
