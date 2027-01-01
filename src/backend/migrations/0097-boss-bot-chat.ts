import type { OpenBotMigration } from "./migration";

export const migration: OpenBotMigration = {
  version: 97,
  name: "boss-bot-chat",
  up: (db) =>
    db.exec(`
      CREATE TABLE IF NOT EXISTS boss_bot_messages (
        id TEXT PRIMARY KEY NOT NULL,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        role TEXT NOT NULL CHECK(role IN ('user', 'boss', 'system')),
        text TEXT NOT NULL,
        steps_json TEXT NOT NULL DEFAULT '[]',
        attachments_json TEXT NOT NULL DEFAULT '[]',
        approval_id TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS boss_bot_messages_project_time
        ON boss_bot_messages(project_id, created_at ASC);
    `),
};
