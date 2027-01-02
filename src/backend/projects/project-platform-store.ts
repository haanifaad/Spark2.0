import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  PROJECT_OBJECTIVE_TRANSITIONS,
  type AddSessionMemoryInput,
  type CreateProjectObjectiveInput,
  type CreateProjectSessionInput,
  type ProjectExecution,
  type ProjectExecutionStatus,
  type ProjectInstruction,
  type ProjectInstructionPriority,
  type ProjectObjective,
  type ProjectObjectiveStatus,
  type ProjectRootContextIndex,
  type ProjectSession,
  type ProjectSessionMemory,
  type ProjectSessionMemoryType,
  type ProjectSessionStatus,
  type SaveProjectInstructionInput,
  type UpdateProjectSessionInput,
  type UpdateSessionMemoryInput,
} from "@spark/contracts/ipc-project-platform";
import { databaseRow, databaseRows, optionalStringColumn, requiredStringColumn } from "../database/database-rows";
import { cachedStatement } from "../database/statement-cache";
import type { ProjectIntelligenceStore } from "./project-intelligence-store";

function parseJsonStringArray(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

export class ProjectPlatformStore {
  constructor(
    private readonly db: DatabaseSync,
    private readonly intel: ProjectIntelligenceStore,
  ) {}

  // ── Project & Root Instructions ───────────────────────────────────────────
  listInstructions(projectId: string): ProjectInstruction[] {
    const rows = databaseRows(
      cachedStatement(
        this.db,
        `SELECT * FROM project_instructions WHERE project_id = ? ORDER BY priority ASC, updated_at DESC`,
      ).all(projectId),
    );
    return rows.map((r) => ({
      id: requiredStringColumn(r, "id"),
      projectId: requiredStringColumn(r, "project_id"),
      rootPath: optionalStringColumn(r, "root_path"),
      title: requiredStringColumn(r, "title"),
      content: requiredStringColumn(r, "content"),
      priority: requiredStringColumn(r, "priority") as ProjectInstructionPriority,
      enabled: Number(r.enabled ?? 1) === 1,
      createdAt: requiredStringColumn(r, "created_at"),
      updatedAt: requiredStringColumn(r, "updated_at"),
    }));
  }

  saveInstruction(input: SaveProjectInstructionInput): ProjectInstruction {
    const now = new Date().toISOString();
    const id = input.id?.trim() || `inst-${randomUUID()}`;
    const priority: ProjectInstructionPriority = input.rootPath ? "root" : (input.priority ?? "project");
    const enabled = input.enabled === false ? 0 : 1;

    const existing = databaseRow(
      cachedStatement(this.db, `SELECT created_at FROM project_instructions WHERE id = ? AND project_id = ?`).get(
        id,
        input.projectId,
      ),
    );
    const createdAt = existing ? requiredStringColumn(existing, "created_at") : now;

    cachedStatement(
      this.db,
      `INSERT OR REPLACE INTO project_instructions
       (id, project_id, root_path, title, content, priority, enabled, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, input.projectId, input.rootPath ?? null, input.title, input.content, priority, enabled, createdAt, now);

    this.intel.appendEvent({
      projectId: input.projectId,
      kind: "project.instruction_saved",
      summary: `Saved ${priority} instruction "${input.title}".`,
    });

    return {
      id,
      projectId: input.projectId,
      rootPath: input.rootPath ?? null,
      title: input.title,
      content: input.content,
      priority,
      enabled: enabled === 1,
      createdAt,
      updatedAt: now,
    };
  }

  deleteInstruction(projectId: string, instructionId: string): void {
    cachedStatement(this.db, `DELETE FROM project_instructions WHERE project_id = ? AND id = ?`).run(
      projectId,
      instructionId,
    );
  }

  // ── Independent Project Sessions ──────────────────────────────────────────
  createSession(input: CreateProjectSessionInput): ProjectSession {
    const id = `sess-${randomUUID()}`;
    const now = new Date().toISOString();
    cachedStatement(
      this.db,
      `INSERT INTO project_sessions (id, project_id, name, status, objective_id, created_at, updated_at)
       VALUES (?, ?, ?, 'active', ?, ?, ?)`,
    ).run(id, input.projectId, input.name, input.objectiveId ?? null, now, now);
    this.intel.appendEvent({
      projectId: input.projectId,
      threadId: id,
      kind: "project.session.created",
      summary: `Created session "${input.name}".`,
    });
    return {
      id,
      projectId: input.projectId,
      name: input.name,
      status: "active",
      objectiveId: input.objectiveId ?? null,
      createdAt: now,
      updatedAt: now,
    };
  }

  listSessions(projectId: string): ProjectSession[] {
    const rows = databaseRows(
      cachedStatement(
        this.db,
        `SELECT * FROM project_sessions WHERE project_id = ? ORDER BY status ASC, updated_at DESC`,
      ).all(projectId),
    );
    return rows.map((r) => this.#hydrateSession(r));
  }

  getSession(projectId: string, sessionId: string): ProjectSession | null {
    const row = databaseRow(
      cachedStatement(this.db, `SELECT * FROM project_sessions WHERE project_id = ? AND id = ?`).get(
        projectId,
        sessionId,
      ),
    );
    return row ? this.#hydrateSession(row) : null;
  }

  updateSession(input: UpdateProjectSessionInput): ProjectSession {
    const existing = this.getSession(input.projectId, input.sessionId);
    if (!existing) throw new Error("Session not found.");
    const now = new Date().toISOString();
    const name = input.name ?? existing.name;
    const status = input.status ?? existing.status;
    cachedStatement(
      this.db,
      `UPDATE project_sessions SET name = ?, status = ?, updated_at = ? WHERE project_id = ? AND id = ?`,
    ).run(name, status, now, input.projectId, input.sessionId);
    if (status !== existing.status) {
      this.intel.appendEvent({
        projectId: input.projectId,
        threadId: input.sessionId,
        kind: status === "archived" ? "project.session.archived" : "project.session.restored",
        summary: `${status === "archived" ? "Archived" : "Restored"} session "${name}".`,
      });
    }
    return { ...existing, name, status, updatedAt: now };
  }

  #hydrateSession(r: Record<string, unknown>): ProjectSession {
    return {
      id: requiredStringColumn(r, "id"),
      projectId: requiredStringColumn(r, "project_id"),
      name: requiredStringColumn(r, "name"),
      status: requiredStringColumn(r, "status") as ProjectSessionStatus,
      objectiveId: optionalStringColumn(r, "objective_id"),
      createdAt: requiredStringColumn(r, "created_at"),
      updatedAt: requiredStringColumn(r, "updated_at"),
    };
  }

  // ── Isolated Per-Session Memory ───────────────────────────────────────────
  listSessionMemories(projectId: string, sessionId: string): ProjectSessionMemory[] {
    const rows = databaseRows(
      cachedStatement(
        this.db,
        `SELECT * FROM project_session_memories
         WHERE project_id = ? AND session_id = ?
         ORDER BY updated_at DESC`,
      ).all(projectId, sessionId),
    );
    return rows.map((r) => this.#hydrateMemory(r));
  }

  addSessionMemory(input: AddSessionMemoryInput): ProjectSessionMemory {
    const session = this.getSession(input.projectId, input.sessionId);
    if (!session) throw new Error("Session does not belong to this project.");
    const id = `smem-${randomUUID()}`;
    const now = new Date().toISOString();
    const confidence = input.confidence ?? 1;
    cachedStatement(
      this.db,
      `INSERT INTO project_session_memories
       (id, session_id, project_id, type, content, source_execution_id, confidence, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, input.sessionId, input.projectId, input.type, input.content, input.sourceExecutionId ?? null, confidence, now, now);
    cachedStatement(this.db, `UPDATE project_sessions SET updated_at = ? WHERE id = ?`).run(now, input.sessionId);
    return {
      id,
      sessionId: input.sessionId,
      projectId: input.projectId,
      type: input.type,
      content: input.content,
      sourceExecutionId: input.sourceExecutionId ?? null,
      confidence,
      createdAt: now,
      updatedAt: now,
    };
  }

  updateSessionMemory(input: UpdateSessionMemoryInput): ProjectSessionMemory {
    const row = databaseRow(
      cachedStatement(
        this.db,
        `SELECT * FROM project_session_memories WHERE project_id = ? AND session_id = ? AND id = ?`,
      ).get(input.projectId, input.sessionId, input.memoryId),
    );
    if (!row) throw new Error("Session memory not found.");
    const existing = this.#hydrateMemory(row);
    const now = new Date().toISOString();
    const confidence = input.confidence ?? existing.confidence;
    cachedStatement(
      this.db,
      `UPDATE project_session_memories SET content = ?, confidence = ?, updated_at = ?
       WHERE project_id = ? AND session_id = ? AND id = ?`,
    ).run(input.content, confidence, now, input.projectId, input.sessionId, input.memoryId);
    return { ...existing, content: input.content, confidence, updatedAt: now };
  }

  deleteSessionMemory(projectId: string, sessionId: string, memoryId: string): void {
    cachedStatement(
      this.db,
      `DELETE FROM project_session_memories WHERE project_id = ? AND session_id = ? AND id = ?`,
    ).run(projectId, sessionId, memoryId);
  }

  promoteMemoryToDecision(projectId: string, sessionId: string, memoryId: string, title: string) {
    const row = databaseRow(
      cachedStatement(
        this.db,
        `SELECT * FROM project_session_memories WHERE project_id = ? AND session_id = ? AND id = ?`,
      ).get(projectId, sessionId, memoryId),
    );
    if (!row) throw new Error("Session memory not found.");
    const mem = this.#hydrateMemory(row);
    return this.intel.addDecision({
      projectId,
      title,
      decision: mem.content,
      rationale: `Promoted from session ${sessionId} (${mem.type} memory).`,
      tags: ["promoted-from-session", mem.type],
    });
  }

  #hydrateMemory(r: Record<string, unknown>): ProjectSessionMemory {
    return {
      id: requiredStringColumn(r, "id"),
      sessionId: requiredStringColumn(r, "session_id"),
      projectId: requiredStringColumn(r, "project_id"),
      type: requiredStringColumn(r, "type") as ProjectSessionMemoryType,
      content: requiredStringColumn(r, "content"),
      sourceExecutionId: optionalStringColumn(r, "source_execution_id"),
      confidence: Number(r.confidence ?? 1),
      createdAt: requiredStringColumn(r, "created_at"),
      updatedAt: requiredStringColumn(r, "updated_at"),
    };
  }

  // ── Autonomous Objectives ─────────────────────────────────────────────────
  createObjective(input: CreateProjectObjectiveInput): ProjectObjective {
    const id = `obj-${randomUUID()}`;
    const now = new Date().toISOString();
    const criteria = input.acceptanceCriteria ?? [];
    cachedStatement(
      this.db,
      `INSERT INTO project_objectives
       (id, project_id, session_id, title, description, expected_outcome, acceptance_criteria_json, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?)`,
    ).run(
      id,
      input.projectId,
      input.sessionId ?? null,
      input.title,
      input.description ?? "",
      input.expectedOutcome ?? "",
      JSON.stringify(criteria),
      now,
      now,
    );
    this.intel.appendEvent({
      projectId: input.projectId,
      threadId: input.sessionId ?? null,
      kind: "project.objective.created",
      summary: `Created objective "${input.title}".`,
    });
    return {
      id,
      projectId: input.projectId,
      sessionId: input.sessionId ?? null,
      title: input.title,
      description: input.description ?? "",
      expectedOutcome: input.expectedOutcome ?? "",
      acceptanceCriteria: criteria,
      status: "draft",
      createdAt: now,
      updatedAt: now,
    };
  }

  listObjectives(projectId: string): ProjectObjective[] {
    const rows = databaseRows(
      cachedStatement(this.db, `SELECT * FROM project_objectives WHERE project_id = ? ORDER BY updated_at DESC`).all(
        projectId,
      ),
    );
    return rows.map((r) => this.#hydrateObjective(r));
  }

  getObjective(projectId: string, objectiveId: string): ProjectObjective | null {
    const row = databaseRow(
      cachedStatement(this.db, `SELECT * FROM project_objectives WHERE project_id = ? AND id = ?`).get(
        projectId,
        objectiveId,
      ),
    );
    return row ? this.#hydrateObjective(row) : null;
  }

  transitionObjective(projectId: string, objectiveId: string, nextStatus: ProjectObjectiveStatus): ProjectObjective {
    const existing = this.getObjective(projectId, objectiveId);
    if (!existing) throw new Error("Objective not found.");
    if (existing.status !== nextStatus && !PROJECT_OBJECTIVE_TRANSITIONS[existing.status].includes(nextStatus)) {
      throw new Error(`Invalid objective transition: ${existing.status} → ${nextStatus}.`);
    }
    const now = new Date().toISOString();
    cachedStatement(
      this.db,
      `UPDATE project_objectives SET status = ?, updated_at = ? WHERE project_id = ? AND id = ?`,
    ).run(nextStatus, now, projectId, objectiveId);
    this.intel.appendEvent({
      projectId,
      threadId: existing.sessionId,
      kind: `project.objective.${nextStatus}`,
      summary: `Objective "${existing.title}": ${existing.status} → ${nextStatus}.`,
    });
    return { ...existing, status: nextStatus, updatedAt: now };
  }

  #hydrateObjective(r: Record<string, unknown>): ProjectObjective {
    return {
      id: requiredStringColumn(r, "id"),
      projectId: requiredStringColumn(r, "project_id"),
      sessionId: optionalStringColumn(r, "session_id"),
      title: requiredStringColumn(r, "title"),
      description: requiredStringColumn(r, "description"),
      expectedOutcome: requiredStringColumn(r, "expected_outcome"),
      acceptanceCriteria: parseJsonStringArray(requiredStringColumn(r, "acceptance_criteria_json")),
      status: requiredStringColumn(r, "status") as ProjectObjectiveStatus,
      createdAt: requiredStringColumn(r, "created_at"),
      updatedAt: requiredStringColumn(r, "updated_at"),
    };
  }

  // ── Real Execution Records & Crash/Restart Reconciliation ─────────────────
  startExecution(input: {
    projectId: string;
    sessionId?: string | null;
    objectiveId?: string | null;
    taskId?: string | null;
    agentId?: string | null;
    cwd?: string | null;
    authorizedRoots: string[];
  }): ProjectExecution {
    const id = `exec-${randomUUID()}`;
    const now = new Date().toISOString();
    cachedStatement(
      this.db,
      `INSERT INTO project_executions
       (id, project_id, session_id, objective_id, task_id, agent_id, cwd, authorized_roots_json, status, started_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'running', ?)`,
    ).run(
      id,
      input.projectId,
      input.sessionId ?? null,
      input.objectiveId ?? null,
      input.taskId ?? null,
      input.agentId ?? null,
      input.cwd ?? null,
      JSON.stringify(input.authorizedRoots),
      now,
    );
    this.intel.appendEvent({
      projectId: input.projectId,
      threadId: input.sessionId ?? null,
      agentId: input.agentId ?? null,
      kind: "project.execution.started",
      summary: `Started execution ${id}${input.taskId ? ` for task ${input.taskId}` : ""}.`,
    });
    return {
      id,
      projectId: input.projectId,
      sessionId: input.sessionId ?? null,
      objectiveId: input.objectiveId ?? null,
      taskId: input.taskId ?? null,
      agentId: input.agentId ?? null,
      cwd: input.cwd ?? null,
      authorizedRoots: input.authorizedRoots,
      status: "running",
      resultSummary: null,
      error: null,
      changedFiles: [],
      startedAt: now,
      endedAt: null,
    };
  }

  finishExecution(input: {
    projectId: string;
    executionId: string;
    status: Exclude<ProjectExecutionStatus, "running">;
    resultSummary?: string | null;
    error?: string | null;
    changedFiles?: string[];
  }): void {
    const now = new Date().toISOString();
    cachedStatement(
      this.db,
      `UPDATE project_executions
       SET status = ?, result_summary = ?, error = ?, changed_files_json = ?, ended_at = ?
       WHERE project_id = ? AND id = ?`,
    ).run(
      input.status,
      input.resultSummary ?? null,
      input.error ?? null,
      JSON.stringify(input.changedFiles ?? []),
      now,
      input.projectId,
      input.executionId,
    );
    this.intel.appendEvent({
      projectId: input.projectId,
      kind: `project.execution.${input.status}`,
      summary:
        input.status === "completed"
          ? `Execution ${input.executionId} completed: ${input.resultSummary ?? "verified"}.`
          : `Execution ${input.executionId} ${input.status}: ${input.error ?? "interrupted"}.`,
    });
  }

  listExecutions(projectId: string, limit = 50): ProjectExecution[] {
    const rows = databaseRows(
      cachedStatement(
        this.db,
        `SELECT * FROM project_executions WHERE project_id = ? ORDER BY started_at DESC LIMIT ?`,
      ).all(projectId, Math.max(1, Math.min(200, limit))),
    );
    return rows.map((r) => ({
      id: requiredStringColumn(r, "id"),
      projectId: requiredStringColumn(r, "project_id"),
      sessionId: optionalStringColumn(r, "session_id"),
      objectiveId: optionalStringColumn(r, "objective_id"),
      taskId: optionalStringColumn(r, "task_id"),
      agentId: optionalStringColumn(r, "agent_id"),
      cwd: optionalStringColumn(r, "cwd"),
      authorizedRoots: parseJsonStringArray(requiredStringColumn(r, "authorized_roots_json")),
      status: requiredStringColumn(r, "status") as ProjectExecutionStatus,
      resultSummary: optionalStringColumn(r, "result_summary"),
      error: optionalStringColumn(r, "error"),
      changedFiles: parseJsonStringArray(requiredStringColumn(r, "changed_files_json")),
      startedAt: requiredStringColumn(r, "started_at"),
      endedAt: optionalStringColumn(r, "ended_at"),
    }));
  }

  /**
   * Reconciles stale 'running' executions left behind after a crash or app restart.
   * Marks them 'failed' honestly instead of pretending they are still executing.
   */
  reconcileInterruptedExecutions(): number {
    const staleRows = databaseRows(
      cachedStatement(this.db, `SELECT id, project_id FROM project_executions WHERE status = 'running'`).all(),
    );
    const now = new Date().toISOString();
    for (const row of staleRows) {
      const id = requiredStringColumn(row, "id");
      const projectId = requiredStringColumn(row, "project_id");
      cachedStatement(
        this.db,
        `UPDATE project_executions SET status = 'failed', error = ?, ended_at = ? WHERE id = ?`,
      ).run("Interrupted by SPARK restart — inspect workspace state before retrying.", now, id);
      this.intel.appendEvent({
        projectId,
        kind: "project.execution.failed",
        summary: `Reconciled interrupted execution ${id} after restart.`,
      });
    }
    return staleRows.length;
  }

  // ── Multi-Root Context Index ──────────────────────────────────────────────
  upsertRootIndex(entry: ProjectRootContextIndex): ProjectRootContextIndex {
    cachedStatement(
      this.db,
      `INSERT OR REPLACE INTO project_context_index
       (project_id, root_path, root_name, is_git_repo, git_branch, languages_json, frameworks_json,
        package_managers_json, instruction_files_json, entry_points_json, file_count, status, indexed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      entry.projectId,
      entry.rootPath,
      entry.rootName,
      entry.isGitRepo ? 1 : 0,
      entry.gitBranch,
      JSON.stringify(entry.languages),
      JSON.stringify(entry.frameworks),
      JSON.stringify(entry.packageManagers),
      JSON.stringify(entry.instructionFiles),
      JSON.stringify(entry.entryPoints),
      entry.fileCount,
      entry.status,
      entry.indexedAt,
    );
    return entry;
  }

  listRootIndexes(projectId: string): ProjectRootContextIndex[] {
    const rows = databaseRows(
      cachedStatement(
        this.db,
        `SELECT * FROM project_context_index WHERE project_id = ? ORDER BY root_name ASC`,
      ).all(projectId),
    );
    return rows.map((r) => ({
      projectId: requiredStringColumn(r, "project_id"),
      rootPath: requiredStringColumn(r, "root_path"),
      rootName: requiredStringColumn(r, "root_name"),
      isGitRepo: Number(r.is_git_repo ?? 0) === 1,
      gitBranch: optionalStringColumn(r, "git_branch"),
      languages: parseJsonStringArray(requiredStringColumn(r, "languages_json")),
      frameworks: parseJsonStringArray(requiredStringColumn(r, "frameworks_json")),
      packageManagers: parseJsonStringArray(requiredStringColumn(r, "package_managers_json")),
      instructionFiles: parseJsonStringArray(requiredStringColumn(r, "instruction_files_json")),
      entryPoints: parseJsonStringArray(requiredStringColumn(r, "entry_points_json")),
      fileCount: Number(r.file_count ?? 0),
      status: requiredStringColumn(r, "status") as ProjectRootContextIndex["status"],
      indexedAt: requiredStringColumn(r, "indexed_at"),
    }));
  }
}
