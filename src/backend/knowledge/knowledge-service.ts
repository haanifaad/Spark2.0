import { createHash, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type {
  AddKnowledgeDocumentInput,
  CreateKnowledgeCollectionInput,
  KnowledgeCollection,
  KnowledgeDocument,
  KnowledgeSearchHit,
  SearchKnowledgeInput,
} from "@spark/contracts/team-protocol/spark-features-v1";
import { databaseRow, databaseRows, optionalStringColumn, requiredNumberColumn, requiredStringColumn } from "../database/database-rows";
import { cachedStatement } from "../database/statement-cache";
import { withTransaction } from "../database/sqlite-transaction";

const CHUNK_SIZE_CHARS = 700;
const CHUNK_OVERLAP_CHARS = 120;

export function chunkKnowledgeText(text: string): string[] {
  const normalized = text.replace(/\r\n/g, "\n").trim();
  if (!normalized) return [];
  if (normalized.length <= CHUNK_SIZE_CHARS) return [normalized];

  const chunks: string[] = [];
  let offset = 0;
  while (offset < normalized.length) {
    let end = Math.min(normalized.length, offset + CHUNK_SIZE_CHARS);
    if (end < normalized.length) {
      const breakAt = normalized.lastIndexOf("\n", end);
      if (breakAt > offset + CHUNK_SIZE_CHARS * 0.5) {
        end = breakAt;
      }
    }
    const piece = normalized.slice(offset, end).trim();
    if (piece) chunks.push(piece);
    if (end >= normalized.length) break;
    offset = Math.max(offset + 1, end - CHUNK_OVERLAP_CHARS);
  }
  return chunks;
}

function sanitizeFtsQuery(query: string): string {
  const tokens = query
    .trim()
    .split(/\s+/)
    .map((token) => token.replace(/["'*():^]/g, ""))
    .filter((token) => token.length > 0);
  if (tokens.length === 0) return "";
  return tokens.map((token) => `"${token}"`).join(" OR ");
}

export class KnowledgeService {
  constructor(private readonly db: DatabaseSync) {}

  listCollections(): KnowledgeCollection[] {
    const rows = databaseRows(
      cachedStatement(
        this.db,
        `SELECT c.id, c.name, c.description, c.created_at, c.updated_at,
                (SELECT COUNT(*) FROM knowledge_documents d WHERE d.collection_id = c.id) AS doc_count,
                (SELECT COUNT(*) FROM knowledge_chunks ch WHERE ch.collection_id = c.id) AS chunk_count
         FROM knowledge_collections c
         ORDER BY c.updated_at DESC, c.name ASC`,
      ).all(),
    );
    return rows.map((row) => ({
      id: requiredStringColumn(row, "id"),
      name: requiredStringColumn(row, "name"),
      description: requiredStringColumn(row, "description"),
      documentCount: requiredNumberColumn(row, "doc_count"),
      chunkCount: requiredNumberColumn(row, "chunk_count"),
      createdAt: requiredStringColumn(row, "created_at"),
      updatedAt: requiredStringColumn(row, "updated_at"),
    }));
  }

  createCollection(input: CreateKnowledgeCollectionInput): KnowledgeCollection {
    const id = randomUUID();
    const now = new Date().toISOString();
    const description = input.description ?? "";
    cachedStatement(
      this.db,
      `INSERT INTO knowledge_collections (id, name, description, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?)`,
    ).run(id, input.name, description, now, now);
    return {
      id,
      name: input.name,
      description,
      documentCount: 0,
      chunkCount: 0,
      createdAt: now,
      updatedAt: now,
    };
  }

  deleteCollection(collectionId: string): void {
    withTransaction(this.db, () => {
      cachedStatement(this.db, "DELETE FROM knowledge_collections WHERE id = ?").run(collectionId);
      this.rebuildFts();
    });
  }

  listDocuments(collectionId: string): KnowledgeDocument[] {
    const rows = databaseRows(
      cachedStatement(
        this.db,
        `SELECT id, collection_id, title, source_path, byte_length, chunk_count, created_at
         FROM knowledge_documents
         WHERE collection_id = ?
         ORDER BY created_at DESC`,
      ).all(collectionId),
    );
    return rows.map((row) => ({
      id: requiredStringColumn(row, "id"),
      collectionId: requiredStringColumn(row, "collection_id"),
      title: requiredStringColumn(row, "title"),
      sourcePath: optionalStringColumn(row, "source_path"),
      byteLength: requiredNumberColumn(row, "byte_length"),
      chunkCount: requiredNumberColumn(row, "chunk_count"),
      createdAt: requiredStringColumn(row, "created_at"),
    }));
  }

  addDocument(input: AddKnowledgeDocumentInput): KnowledgeDocument {
    const collection = databaseRow(
      cachedStatement(this.db, "SELECT id FROM knowledge_collections WHERE id = ?").get(input.collectionId),
    );
    if (!collection) {
      throw new Error("Knowledge collection not found.");
    }
    const contentHash = createHash("sha256").update(input.content, "utf8").digest("hex");
    const chunks = chunkKnowledgeText(input.content);
    const id = randomUUID();
    const now = new Date().toISOString();
    const byteLength = Buffer.byteLength(input.content, "utf8");

    withTransaction(this.db, () => {
      cachedStatement(
        this.db,
        `INSERT INTO knowledge_documents
           (id, collection_id, title, source_path, content_hash, byte_length, chunk_count, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(id, input.collectionId, input.title, input.sourcePath ?? null, contentHash, byteLength, chunks.length, now);

      const insertChunk = cachedStatement(
        this.db,
        `INSERT INTO knowledge_chunks
           (collection_id, document_id, chunk_index, title, content, token_estimate)
         VALUES (?, ?, ?, ?, ?, ?)`,
      );
      for (let i = 0; i < chunks.length; i += 1) {
        const piece = chunks[i];
        if (!piece) continue;
        insertChunk.run(input.collectionId, id, i, input.title, piece, Math.ceil(piece.length / 4));
      }
      cachedStatement(this.db, "UPDATE knowledge_collections SET updated_at = ? WHERE id = ?").run(
        now,
        input.collectionId,
      );
      this.rebuildFts();
    });

    return {
      id,
      collectionId: input.collectionId,
      title: input.title,
      sourcePath: input.sourcePath ?? null,
      byteLength,
      chunkCount: chunks.length,
      createdAt: now,
    };
  }

  removeDocument(documentId: string): void {
    withTransaction(this.db, () => {
      cachedStatement(this.db, "DELETE FROM knowledge_documents WHERE id = ?").run(documentId);
      this.rebuildFts();
    });
  }

  attachCollectionToAgent(agentId: string, collectionId: string, attached: boolean): string[] {
    if (attached) {
      cachedStatement(
        this.db,
        `INSERT OR IGNORE INTO agent_knowledge_links (agent_id, collection_id, attached_at)
         VALUES (?, ?, ?)`,
      ).run(agentId, collectionId, new Date().toISOString());
    } else {
      cachedStatement(
        this.db,
        "DELETE FROM agent_knowledge_links WHERE agent_id = ? AND collection_id = ?",
      ).run(agentId, collectionId);
    }
    return this.listAgentCollections(agentId);
  }

  listAgentCollections(agentId: string): string[] {
    const rows = databaseRows(
      cachedStatement(
        this.db,
        "SELECT collection_id FROM agent_knowledge_links WHERE agent_id = ? ORDER BY attached_at ASC",
      ).all(agentId),
    );
    return rows.map((row) => requiredStringColumn(row, "collection_id"));
  }

  search(input: SearchKnowledgeInput): KnowledgeSearchHit[] {
    const limit = Math.max(1, Math.min(30, input.limit ?? 8));
    const ftsQuery = sanitizeFtsQuery(input.query);
    const scopeFilter = input.collectionId
      ? "ch.collection_id = ?"
      : input.agentId
        ? "ch.collection_id IN (SELECT collection_id FROM agent_knowledge_links WHERE agent_id = ?)"
        : "1 = 1";
    const scopeParam = input.collectionId ?? input.agentId ?? null;

    if (ftsQuery) {
      try {
        const sql = `
          SELECT ch.id AS chunk_id, ch.collection_id, c.name AS collection_name,
                 ch.document_id, ch.title AS document_title,
                 snippet(knowledge_chunks_fts, 1, '[', ']', '…', 24) AS hit_snippet,
                 bm25(knowledge_chunks_fts) AS rank_score
          FROM knowledge_chunks_fts
          JOIN knowledge_chunks ch ON ch.id = knowledge_chunks_fts.rowid
          JOIN knowledge_collections c ON c.id = ch.collection_id
          WHERE knowledge_chunks_fts MATCH ? AND ${scopeFilter}
          ORDER BY rank_score ASC
          LIMIT ?`;
        const rows = databaseRows(
          scopeParam !== null
            ? this.db.prepare(sql).all(ftsQuery, scopeParam, limit)
            : this.db.prepare(sql).all(ftsQuery, limit),
        );
        if (rows.length > 0) {
          return rows.map((row) => ({
            chunkId: requiredNumberColumn(row, "chunk_id"),
            collectionId: requiredStringColumn(row, "collection_id"),
            collectionName: requiredStringColumn(row, "collection_name"),
            documentId: requiredStringColumn(row, "document_id"),
            documentTitle: requiredStringColumn(row, "document_title"),
            snippet: requiredStringColumn(row, "hit_snippet"),
            score: Math.abs(typeof row.rank_score === "number" ? row.rank_score : 1),
          }));
        }
      } catch {
        // Fallback to substring search if FTS expression is unsupported.
      }
    }

    const pattern = `%${input.query.trim().slice(0, 120)}%`;
    const fallbackSql = `
      SELECT ch.id AS chunk_id, ch.collection_id, c.name AS collection_name,
             ch.document_id, ch.title AS document_title, substr(ch.content, 1, 280) AS hit_snippet
      FROM knowledge_chunks ch
      JOIN knowledge_collections c ON c.id = ch.collection_id
      WHERE (ch.content LIKE ? OR ch.title LIKE ?) AND ${scopeFilter}
      LIMIT ?`;
    const fallbackRows = databaseRows(
      scopeParam !== null
        ? this.db.prepare(fallbackSql).all(pattern, pattern, scopeParam, limit)
        : this.db.prepare(fallbackSql).all(pattern, pattern, limit),
    );
    return fallbackRows.map((row) => ({
      chunkId: requiredNumberColumn(row, "chunk_id"),
      collectionId: requiredStringColumn(row, "collection_id"),
      collectionName: requiredStringColumn(row, "collection_name"),
      documentId: requiredStringColumn(row, "document_id"),
      documentTitle: requiredStringColumn(row, "document_title"),
      snippet: requiredStringColumn(row, "hit_snippet"),
      score: 1,
    }));
  }

  private rebuildFts(): void {
    this.db.exec("INSERT INTO knowledge_chunks_fts(knowledge_chunks_fts) VALUES('rebuild')");
  }
}
