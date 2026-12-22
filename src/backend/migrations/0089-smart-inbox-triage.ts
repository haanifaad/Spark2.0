import type { OpenBotMigration } from "./migration";

export const migration: OpenBotMigration = {
  version: 89,
  name: "smart-inbox-triage",
  up: (db) =>
    db.exec(`
      CREATE TABLE IF NOT EXISTS smart_inbox_triage (
        member_id TEXT NOT NULL,
        source_type TEXT NOT NULL CHECK(source_type IN ('follow-up','assistance-offer','routine-result','workflow-run','agent-task')),
        source_id TEXT NOT NULL,
        read_at TEXT,
        dismissed_at TEXT,
        snoozed_until TEXT,
        PRIMARY KEY (member_id, source_type, source_id)
      );
      CREATE INDEX IF NOT EXISTS smart_inbox_snooze
        ON smart_inbox_triage(member_id, snoozed_until)
        WHERE snoozed_until IS NOT NULL;
    `),
};
