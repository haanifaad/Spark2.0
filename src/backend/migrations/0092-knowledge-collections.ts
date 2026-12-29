import type { OpenBotMigration } from "./migration";

export const migration: OpenBotMigration = {
  version: 92,
  name: "knowledge-collections",
  up: (db) =>
    db.exec(`
      CREATE TABLE IF NOT EXISTS knowledge_collections (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS knowledge_documents (
        id TEXT PRIMARY KEY NOT NULL,
        collection_id TEXT NOT NULL REFERENCES knowledge_collections(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        source_path TEXT,
        content_hash TEXT NOT NULL,
        byte_length INTEGER NOT NULL CHECK(byte_length >= 0),
        chunk_count INTEGER NOT NULL CHECK(chunk_count >= 0),
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS knowledge_documents_collection
        ON knowledge_documents(collection_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS knowledge_chunks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        collection_id TEXT NOT NULL REFERENCES knowledge_collections(id) ON DELETE CASCADE,
        document_id TEXT NOT NULL REFERENCES knowledge_documents(id) ON DELETE CASCADE,
        chunk_index INTEGER NOT NULL CHECK(chunk_index >= 0),
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        token_estimate INTEGER NOT NULL CHECK(token_estimate >= 0)
      );
      CREATE INDEX IF NOT EXISTS knowledge_chunks_collection
        ON knowledge_chunks(collection_id, document_id, chunk_index);

      CREATE VIRTUAL TABLE IF NOT EXISTS knowledge_chunks_fts USING fts5(
        title,
        content,
        content='knowledge_chunks',
        content_rowid='id'
      );

      CREATE TABLE IF NOT EXISTS agent_knowledge_links (
        agent_id TEXT NOT NULL,
        collection_id TEXT NOT NULL REFERENCES knowledge_collections(id) ON DELETE CASCADE,
        attached_at TEXT NOT NULL,
        PRIMARY KEY(agent_id, collection_id)
      );
    `),
};
