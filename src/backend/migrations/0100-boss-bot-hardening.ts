import type { DatabaseSync } from "node:sqlite";
import type { OpenBotMigration } from "./migration";

function tableExists(db: DatabaseSync, table: string): boolean {
  const row = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(table) as { name?: string } | undefined;
  return Boolean(row?.name);
}

function columnNames(db: DatabaseSync, table: string): Set<string> {
  const rows = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name?: string }>;
  return new Set(rows.map((r) => String(r.name ?? "")));
}

function addColumnIfMissing(db: DatabaseSync, table: string, column: string, definition: string): void {
  if (!tableExists(db, table)) return;
  const cols = columnNames(db, table);
  if (cols.has(column)) return;
  db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}

export const migration: OpenBotMigration = {
  version: 100,
  name: "boss-bot-hardening",
  up: (db) => {
    // ── Approvals: exact binding, expiry, execution outcome, actor & consequences ──
    addColumnIfMissing(db, "boss_bot_approvals", "execution_status", "TEXT NOT NULL DEFAULT 'pending'");
    addColumnIfMissing(db, "boss_bot_approvals", "execution_error", "TEXT");
    addColumnIfMissing(db, "boss_bot_approvals", "executed_at", "TEXT");
    addColumnIfMissing(db, "boss_bot_approvals", "expires_at", "TEXT");
    addColumnIfMissing(db, "boss_bot_approvals", "target_fingerprint", "TEXT");
    addColumnIfMissing(db, "boss_bot_approvals", "consequences", "TEXT NOT NULL DEFAULT ''");
    addColumnIfMissing(db, "boss_bot_approvals", "resolved_by", "TEXT");

    // ── Tasks: sync link to project_tasks + delegation idempotency/execution tracking ──
    addColumnIfMissing(db, "boss_bot_tasks", "project_task_id", "TEXT");
    addColumnIfMissing(db, "boss_bot_tasks", "idempotency_key", "TEXT");
    addColumnIfMissing(db, "boss_bot_tasks", "execution_id", "TEXT");

    // ── Runs: explicit provenance (llm:<provider>:<model> vs heuristic-fallback) ──
    addColumnIfMissing(db, "boss_bot_runs", "provenance", "TEXT");

    if (tableExists(db, "boss_bot_approvals")) {
      db.exec(`
        UPDATE boss_bot_approvals
        SET execution_status = 'rejected'
        WHERE status = 'rejected' AND execution_status = 'pending';
        UPDATE boss_bot_approvals
        SET execution_status = 'executed', executed_at = COALESCE(executed_at, resolved_at)
        WHERE status = 'approved' AND execution_status = 'pending';
        CREATE INDEX IF NOT EXISTS boss_bot_approvals_expiry
          ON boss_bot_approvals(project_id, status, expires_at);
      `);
    }

    if (tableExists(db, "boss_bot_tasks")) {
      db.exec(`
        CREATE INDEX IF NOT EXISTS boss_bot_tasks_project_task
          ON boss_bot_tasks(project_id, project_task_id);
        CREATE INDEX IF NOT EXISTS boss_bot_tasks_idempotency
          ON boss_bot_tasks(project_id, idempotency_key);
      `);
    }
  },
};
