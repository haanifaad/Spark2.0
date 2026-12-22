import type { OpenBotMigration } from "./migration";

export const migration: OpenBotMigration = {
  version: 88,
  name: "agent-memory-recall-provenance",
  up: (db) =>
    db.exec(`
      CREATE TABLE IF NOT EXISTS agent_memory_turn_recalls (
        turn_id TEXT NOT NULL,
        thread_id TEXT NOT NULL,
        agent_id TEXT NOT NULL,
        memory_id TEXT NOT NULL,
        reason TEXT NOT NULL CHECK(reason IN ('essential','site-match','search-match','recent')),
        bytes INTEGER NOT NULL CHECK(bytes >= 0),
        recorded_at TEXT NOT NULL,
        PRIMARY KEY (turn_id, memory_id)
      );
      CREATE INDEX IF NOT EXISTS agent_memory_recalls_thread ON agent_memory_turn_recalls(thread_id, turn_id);
    `),
};
