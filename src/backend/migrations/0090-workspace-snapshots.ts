import type { OpenBotMigration } from "./migration";

export const migration: OpenBotMigration = {
  version: 90,
  name: "workspace-snapshots",
  up: (db) =>
    db.exec(`
      CREATE TABLE IF NOT EXISTS workspace_turn_snapshots (
        turn_id TEXT PRIMARY KEY,
        agent_id TEXT NOT NULL,
        thread_id TEXT NOT NULL,
        workspace_root TEXT NOT NULL,
        mode TEXT NOT NULL CHECK(mode IN ('git', 'shadow')),
        base_ref TEXT,
        files_changed INTEGER NOT NULL DEFAULT 0 CHECK(files_changed >= 0),
        additions INTEGER NOT NULL DEFAULT 0 CHECK(additions >= 0),
        deletions INTEGER NOT NULL DEFAULT 0 CHECK(deletions >= 0),
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS workspace_snapshots_agent
        ON workspace_turn_snapshots(agent_id, created_at DESC, turn_id);

      CREATE TABLE IF NOT EXISTS workspace_snapshot_files (
        turn_id TEXT NOT NULL REFERENCES workspace_turn_snapshots(turn_id) ON DELETE CASCADE,
        rel_path TEXT NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('added', 'modified', 'deleted', 'renamed')),
        previous_path TEXT,
        additions INTEGER NOT NULL DEFAULT 0 CHECK(additions >= 0),
        deletions INTEGER NOT NULL DEFAULT 0 CHECK(deletions >= 0),
        is_binary INTEGER NOT NULL DEFAULT 0 CHECK(is_binary IN (0, 1)),
        omitted INTEGER NOT NULL DEFAULT 0 CHECK(omitted IN (0, 1)),
        pre_hash TEXT,
        post_hash TEXT,
        pre_blob_ref TEXT,
        post_blob_ref TEXT,
        diff_text TEXT,
        PRIMARY KEY (turn_id, rel_path)
      );
    `),
};
