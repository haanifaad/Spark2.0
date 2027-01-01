import { randomUUID } from "node:crypto";
import { statSync } from "node:fs";
import { resolve } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import {
  type BindProjectThreadInput,
  type CreateProjectInput,
  PROJECT_FOLDER_LIMIT,
  type ProjectExecutionMode,
  type ProjectFolderAccessMode,
  type ProjectFolderEntry,
  type ProjectGuardrailPreset,
  type ProjectLifecycleStage,
  type ProjectLocationType,
  type ProjectSummary,
  type UpdateProjectInput,
  projectFolderDisplayName,
} from "@spark/contracts/ipc-projects";
import { databaseRow, databaseRows, optionalStringColumn, requiredStringColumn } from "../database/database-rows";
import { cachedStatement } from "../database/statement-cache";
import { withTransaction } from "../database/sqlite-transaction";

function folderExistsSync(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

function normalizePathKey(rawPath: string): string {
  const resolved = resolve(rawPath);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

export class ProjectStore {
  constructor(private readonly db: DatabaseSync) {}

  list(options: { includeArchived?: boolean } = {}): ProjectSummary[] {
    const rows = options.includeArchived
      ? databaseRows(
          cachedStatement(
            this.db,
            `SELECT * FROM projects ORDER BY updated_at DESC, created_at DESC`,
          ).all(),
        )
      : databaseRows(
          cachedStatement(
            this.db,
            `SELECT * FROM projects WHERE archived_at IS NULL ORDER BY updated_at DESC, created_at DESC`,
          ).all(),
        );
    return rows.map((row) => this.#hydrate(row));
  }

  get(projectId: string): ProjectSummary | null {
    const row = databaseRow(
      cachedStatement(this.db, `SELECT * FROM projects WHERE id = ?`).get(projectId),
    );
    return row ? this.#hydrate(row) : null;
  }

  create(input: CreateProjectInput): ProjectSummary {
    const id = `proj-${randomUUID()}`;
    const now = new Date().toISOString();
    const dedupedFolders: string[] = [];
    const seen = new Set<string>();
    for (const raw of input.folders) {
      const normalized = resolve(raw);
      const key = normalizePathKey(normalized);
      if (seen.has(key)) continue;
      seen.add(key);
      dedupedFolders.push(normalized);
      if (dedupedFolders.length >= PROJECT_FOLDER_LIMIT) break;
    }

    const primaryFolderPath =
      input.primaryFolderPath &&
      dedupedFolders.some((f) => normalizePathKey(f) === normalizePathKey(input.primaryFolderPath ?? ""))
        ? resolve(input.primaryFolderPath)
        : (dedupedFolders[0] ?? null);

    return withTransaction(this.db, () => {
      cachedStatement(
        this.db,
        `INSERT INTO projects (
          id, name, description, location_type, server_id, primary_folder_path,
          default_mode, guardrail_preset, lifecycle_stage, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
      ).run(
        id,
        input.name.trim(),
        input.description?.trim() ?? "",
        input.serverId ? "remote" : "local",
        input.serverId ?? null,
        primaryFolderPath,
        input.defaultMode ?? "local",
        input.guardrailPreset ?? "inherit",
        now,
        now,
      );

      const insertFolder = cachedStatement(
        this.db,
        `INSERT OR IGNORE INTO project_folders (project_id, path, access_mode, sort_order, added_at)
         VALUES (?, ?, 'read-write', ?, ?)`,
      );
      dedupedFolders.forEach((folderPath, index) => {
        insertFolder.run(id, folderPath, index, now);
      });

      const created = this.get(id);
      if (!created) throw new Error("Failed to load created project.");
      return created;
    });
  }

  update(input: UpdateProjectInput): ProjectSummary {
    const existing = this.get(input.projectId);
    if (!existing) throw new Error("Project not found.");
    const now = new Date().toISOString();
    const archivedAt =
      input.lifecycleStage === "archived"
        ? (existing.archivedAt ?? now)
        : input.lifecycleStage !== undefined
          ? null
          : existing.archivedAt;

    cachedStatement(
      this.db,
      `UPDATE projects
       SET name = ?, description = ?, default_mode = ?, guardrail_preset = ?,
           lifecycle_stage = ?, budget_monthly_usd = ?, archived_at = ?, updated_at = ?
       WHERE id = ?`,
    ).run(
      input.name ?? existing.name,
      input.description ?? existing.description,
      input.defaultMode ?? existing.defaultMode,
      input.guardrailPreset ?? existing.guardrailPreset,
      input.lifecycleStage ?? existing.lifecycleStage,
      input.budgetMonthlyUsd === undefined ? existing.budgetMonthlyUsd : input.budgetMonthlyUsd,
      archivedAt,
      now,
      input.projectId,
    );

    const updated = this.get(input.projectId);
    if (!updated) throw new Error("Project not found after update.");
    return updated;
  }

  archive(projectId: string): ProjectSummary {
    return this.update({ projectId, lifecycleStage: "archived" });
  }

  delete(projectId: string): void {
    cachedStatement(this.db, `DELETE FROM projects WHERE id = ?`).run(projectId);
  }

  addFolder(projectId: string, rawPath: string): ProjectSummary {
    const existing = this.get(projectId);
    if (!existing) throw new Error("Project not found.");
    const folderPath = resolve(rawPath);
    const key = normalizePathKey(folderPath);
    if (!existing.folders.some((f) => normalizePathKey(f.path) === key)) {
      if (existing.folders.length >= PROJECT_FOLDER_LIMIT) {
        throw new Error(`Project folder limit (${PROJECT_FOLDER_LIMIT}) reached.`);
      }
      const now = new Date().toISOString();
      const maxSortRow = databaseRow(
        cachedStatement(
          this.db,
          `SELECT COALESCE(MAX(sort_order), -1) AS max_sort FROM project_folders WHERE project_id = ?`,
        ).get(projectId),
      );
      const nextSort = Number(maxSortRow?.max_sort ?? -1) + 1;
      cachedStatement(
        this.db,
        `INSERT OR IGNORE INTO project_folders (project_id, path, access_mode, sort_order, added_at)
         VALUES (?, ?, 'read-write', ?, ?)`,
      ).run(projectId, folderPath, nextSort, now);
      if (existing.primaryFolderPath === null) {
        cachedStatement(
          this.db,
          `UPDATE projects SET primary_folder_path = ?, updated_at = ? WHERE id = ?`,
        ).run(folderPath, now, projectId);
      } else {
        this.#touch(projectId, now);
      }
    }
    const updated = this.get(projectId);
    if (!updated) throw new Error("Project not found.");
    return updated;
  }

  removeFolder(projectId: string, rawPath: string): ProjectSummary {
    const existing = this.get(projectId);
    if (!existing) throw new Error("Project not found.");
    const folderPath = resolve(rawPath);
    const targetKey = normalizePathKey(folderPath);
    const match = existing.folders.find((f) => normalizePathKey(f.path) === targetKey);
    if (match) {
      cachedStatement(
        this.db,
        `DELETE FROM project_folders WHERE project_id = ? AND path = ?`,
      ).run(projectId, match.path);
      const now = new Date().toISOString();
      if (existing.primaryFolderPath && normalizePathKey(existing.primaryFolderPath) === targetKey) {
        const remaining = existing.folders.filter((f) => normalizePathKey(f.path) !== targetKey);
        cachedStatement(
          this.db,
          `UPDATE projects SET primary_folder_path = ?, updated_at = ? WHERE id = ?`,
        ).run(remaining[0]?.path ?? null, now, projectId);
      } else {
        this.#touch(projectId, now);
      }
    }
    const updated = this.get(projectId);
    if (!updated) throw new Error("Project not found.");
    return updated;
  }

  setPrimaryFolder(projectId: string, rawPath: string): ProjectSummary {
    const existing = this.get(projectId);
    if (!existing) throw new Error("Project not found.");
    const targetKey = normalizePathKey(rawPath);
    const match = existing.folders.find((f) => normalizePathKey(f.path) === targetKey);
    if (!match) throw new Error("Folder is not attached to this project.");
    const now = new Date().toISOString();
    cachedStatement(
      this.db,
      `UPDATE projects SET primary_folder_path = ?, updated_at = ? WHERE id = ?`,
    ).run(match.path, now, projectId);
    const updated = this.get(projectId);
    if (!updated) throw new Error("Project not found.");
    return updated;
  }

  setFolderAccessMode(projectId: string, rawPath: string, accessMode: ProjectFolderAccessMode): ProjectSummary {
    const existing = this.get(projectId);
    if (!existing) throw new Error("Project not found.");
    const targetKey = normalizePathKey(rawPath);
    const match = existing.folders.find((f) => normalizePathKey(f.path) === targetKey);
    if (!match) throw new Error("Folder is not attached to this project.");
    const now = new Date().toISOString();
    cachedStatement(
      this.db,
      `UPDATE project_folders SET access_mode = ? WHERE project_id = ? AND path = ?`,
    ).run(accessMode, projectId, match.path);
    this.#touch(projectId, now);
    const updated = this.get(projectId);
    if (!updated) throw new Error("Project not found.");
    return updated;
  }

  trustFolder(projectId: string, rawPath: string): ProjectSummary {
    const existing = this.get(projectId);
    if (!existing) throw new Error("Project not found.");
    const targetKey = normalizePathKey(rawPath);
    const match = existing.folders.find((f) => normalizePathKey(f.path) === targetKey);
    if (!match) throw new Error("Folder is not attached to this project.");
    const now = new Date().toISOString();
    cachedStatement(
      this.db,
      `UPDATE project_folders SET trusted_at = ? WHERE project_id = ? AND path = ?`,
    ).run(now, projectId, match.path);
    this.#touch(projectId, now);
    const updated = this.get(projectId);
    if (!updated) throw new Error("Project not found.");
    return updated;
  }

  addExclusion(projectId: string, rawPath: string): ProjectSummary {
    const existing = this.get(projectId);
    if (!existing) throw new Error("Project not found.");
    const resolvedPath = resolve(rawPath);
    const key = normalizePathKey(resolvedPath);
    if (!existing.exclusions.some((ex) => normalizePathKey(ex) === key)) {
      const now = new Date().toISOString();
      cachedStatement(
        this.db,
        `INSERT OR IGNORE INTO project_exclusions (project_id, path, added_at) VALUES (?, ?, ?)`,
      ).run(projectId, resolvedPath, now);
      this.#touch(projectId, now);
    }
    const updated = this.get(projectId);
    if (!updated) throw new Error("Project not found.");
    return updated;
  }

  removeExclusion(projectId: string, rawPath: string): ProjectSummary {
    const existing = this.get(projectId);
    if (!existing) throw new Error("Project not found.");
    const targetKey = normalizePathKey(rawPath);
    const match = existing.exclusions.find((ex) => normalizePathKey(ex) === targetKey);
    if (match) {
      cachedStatement(
        this.db,
        `DELETE FROM project_exclusions WHERE project_id = ? AND path = ?`,
      ).run(projectId, match);
      this.#touch(projectId, new Date().toISOString());
    }
    const updated = this.get(projectId);
    if (!updated) throw new Error("Project not found.");
    return updated;
  }

  bindThread(input: BindProjectThreadInput): void {
    const now = new Date().toISOString();
    cachedStatement(
      this.db,
      `INSERT OR REPLACE INTO project_threads (thread_id, project_id, agent_id, mode, created_at)
       VALUES (?, ?, ?, ?, ?)`,
    ).run(input.threadId, input.projectId, input.agentId ?? null, input.mode ?? "local", now);
    this.#touch(input.projectId, now);
  }

  effectiveFoldersForAgent(agentId: string): string[] {
    const rows = databaseRows(
      cachedStatement(
        this.db,
        `SELECT DISTINCT pf.path
         FROM project_threads pt
         JOIN projects p ON p.id = pt.project_id AND p.archived_at IS NULL
         JOIN project_folders pf ON pf.project_id = pt.project_id
         WHERE pt.agent_id = ? AND pf.access_mode = 'read-write'`,
      ).all(agentId),
    );
    return rows.map((row) => requiredStringColumn(row, "path")).filter((folderPath) => folderExistsSync(folderPath));
  }

  #touch(projectId: string, now: string): void {
    cachedStatement(this.db, `UPDATE projects SET updated_at = ? WHERE id = ?`).run(now, projectId);
  }

  #hydrate(row: Record<string, unknown>): ProjectSummary {
    const id = requiredStringColumn(row, "id");
    const primaryFolderPath = optionalStringColumn(row, "primary_folder_path");
    const folderRows = databaseRows(
      cachedStatement(
        this.db,
        `SELECT path, access_mode, sort_order, trusted_at, added_at
         FROM project_folders
         WHERE project_id = ?
         ORDER BY sort_order ASC, added_at ASC`,
      ).all(id),
    );
    const primaryKey = primaryFolderPath ? normalizePathKey(primaryFolderPath) : null;
    const folders: ProjectFolderEntry[] = folderRows.map((folderRow) => {
      const folderPath = requiredStringColumn(folderRow, "path");
      const accessRaw = requiredStringColumn(folderRow, "access_mode");
      const accessMode: ProjectFolderAccessMode = accessRaw === "read-only" ? "read-only" : "read-write";
      return {
        path: folderPath,
        name: projectFolderDisplayName(folderPath),
        accessMode,
        isPrimary: primaryKey !== null && normalizePathKey(folderPath) === primaryKey,
        found: folderExistsSync(folderPath),
        trusted: optionalStringColumn(folderRow, "trusted_at") !== null,
        sortOrder: Number(folderRow.sort_order ?? 0),
        addedAt: requiredStringColumn(folderRow, "added_at"),
      };
    });

    const exclusionRows = databaseRows(
      cachedStatement(
        this.db,
        `SELECT path FROM project_exclusions WHERE project_id = ? ORDER BY added_at ASC`,
      ).all(id),
    );
    const threadCountRow = databaseRow(
      cachedStatement(
        this.db,
        `SELECT COUNT(*) AS count FROM project_threads WHERE project_id = ?`,
      ).get(id),
    );

    const locationRaw = requiredStringColumn(row, "location_type");
    const locationType: ProjectLocationType = locationRaw === "remote" ? "remote" : "local";
    const modeRaw = requiredStringColumn(row, "default_mode");
    const defaultMode: ProjectExecutionMode = modeRaw === "worktree" ? "worktree" : "local";
    const presetRaw = requiredStringColumn(row, "guardrail_preset");
    const guardrailPreset: ProjectGuardrailPreset =
      presetRaw === "read-only" || presetRaw === "workspace-safe" || presetRaw === "full-power"
        ? presetRaw
        : "inherit";
    const stageRaw = requiredStringColumn(row, "lifecycle_stage");
    const lifecycleStage: ProjectLifecycleStage =
      stageRaw === "planning" ||
      stageRaw === "paused" ||
      stageRaw === "maintenance" ||
      stageRaw === "archived"
        ? stageRaw
        : "active";

    return {
      id,
      name: requiredStringColumn(row, "name"),
      description: requiredStringColumn(row, "description"),
      locationType,
      serverId: optionalStringColumn(row, "server_id"),
      primaryFolderPath,
      defaultMode,
      guardrailPreset,
      lifecycleStage,
      browserProfileId: optionalStringColumn(row, "browser_profile_id"),
      knowledgeCollectionId: optionalStringColumn(row, "knowledge_collection_id"),
      budgetMonthlyUsd: typeof row.budget_monthly_usd === "number" ? row.budget_monthly_usd : null,
      folders,
      exclusions: exclusionRows.map((ex) => requiredStringColumn(ex, "path")),
      threadCount: Number(threadCountRow?.count ?? 0),
      archivedAt: optionalStringColumn(row, "archived_at"),
      createdAt: requiredStringColumn(row, "created_at"),
      updatedAt: requiredStringColumn(row, "updated_at"),
    };
  }
}
