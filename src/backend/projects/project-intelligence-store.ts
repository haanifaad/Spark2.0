import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type {
  AddProjectReviewCommentInput,
  AddProjectRuleInput,
  AppendProjectEventInput,
  CreateProjectDecisionInput,
  CreateProjectTaskInput,
  ProjectContextState,
  ProjectDecision,
  ProjectDecisionResult,
  ProjectDecisionStatus,
  ProjectEvent,
  ProjectGraphEdge,
  ProjectGraphNode,
  ProjectGuardrailPreset,
  ProjectPermissionRule,
  ProjectReviewComment,
  ProjectReviewCommentStatus,
  ProjectRuleEffect,
  ProjectRuleTargetKind,
  ProjectTask,
  ProjectTaskPriority,
  ProjectTaskStatus,
  ProjectTurboGrant,
  ProjectVerificationRun,
  ProjectVerificationStepResult,
  ProjectXRayReport,
  SaveProjectContextStateInput,
  SparkProjectBlueprint,
  UpdateProjectReviewCommentInput,
  UpdateProjectTaskInput,
} from "@spark/contracts/ipc-projects";
import { databaseRow, databaseRows, optionalStringColumn, requiredStringColumn } from "../database/database-rows";
import { cachedStatement } from "../database/statement-cache";
import { withTransaction } from "../database/sqlite-transaction";
import { detectDecisionConflicts } from "./project-policy-engine";
import type { ProjectStore } from "./project-store";

function parseJsonArray(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

export class ProjectIntelligenceStore {
  constructor(
    private readonly db: DatabaseSync,
    private readonly projects: ProjectStore,
  ) {}

  // ── Permission Rules (Deny > Ask > Allow) ──────────────────────────────────
  listRules(projectId: string): ProjectPermissionRule[] {
    const rows = databaseRows(
      cachedStatement(
        this.db,
        `SELECT id, project_id, effect, target_kind, pattern, created_at
         FROM project_permission_rules
         WHERE project_id = ?
         ORDER BY CASE effect WHEN 'deny' THEN 1 WHEN 'ask' THEN 2 ELSE 3 END, created_at DESC`,
      ).all(projectId),
    );
    return rows.map((row) => ({
      id: requiredStringColumn(row, "id"),
      projectId: requiredStringColumn(row, "project_id"),
      effect: requiredStringColumn(row, "effect") as ProjectRuleEffect,
      targetKind: requiredStringColumn(row, "target_kind") as ProjectRuleTargetKind,
      pattern: requiredStringColumn(row, "pattern"),
      createdAt: requiredStringColumn(row, "created_at"),
    }));
  }

  addRule(input: AddProjectRuleInput): ProjectPermissionRule {
    const id = `rule-${randomUUID()}`;
    const now = new Date().toISOString();
    cachedStatement(
      this.db,
      `INSERT INTO project_permission_rules (id, project_id, effect, target_kind, pattern, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(id, input.projectId, input.effect, input.targetKind, input.pattern, now);
    this.appendEvent({
      projectId: input.projectId,
      kind: "permission.rule_added",
      summary: `Added ${input.effect.toUpperCase()} rule for ${input.targetKind}: ${input.pattern}`,
    });
    return {
      id,
      projectId: input.projectId,
      effect: input.effect,
      targetKind: input.targetKind,
      pattern: input.pattern,
      createdAt: now,
    };
  }

  deleteRule(projectId: string, ruleId: string): void {
    cachedStatement(
      this.db,
      `DELETE FROM project_permission_rules WHERE project_id = ? AND id = ?`,
    ).run(projectId, ruleId);
    this.appendEvent({
      projectId,
      kind: "permission.rule_removed",
      summary: `Removed permission rule ${ruleId}`,
    });
  }

  // ── Temporary Turbo Safety Timer ──────────────────────────────────────────
  getTurboGrant(projectId: string): ProjectTurboGrant | null {
    const row = databaseRow(
      cachedStatement(
        this.db,
        `SELECT project_id, revert_preset, granted_at, expires_at
         FROM project_turbo_grants WHERE project_id = ?`,
      ).get(projectId),
    );
    if (!row) return null;
    const expiresAt = requiredStringColumn(row, "expires_at");
    const remainingMs = Date.parse(expiresAt) - Date.now();
    if (remainingMs <= 0) {
      const revertPreset = requiredStringColumn(row, "revert_preset") as ProjectGuardrailPreset;
      this.revokeTurbo(projectId, true, revertPreset);
      return null;
    }
    return {
      projectId,
      revertPreset: requiredStringColumn(row, "revert_preset") as ProjectGuardrailPreset,
      grantedAt: requiredStringColumn(row, "granted_at"),
      expiresAt,
      active: true,
      remainingSeconds: Math.ceil(remainingMs / 1000),
    };
  }

  grantTemporaryTurbo(projectId: string, durationMinutes: number): ProjectTurboGrant {
    const project = this.projects.get(projectId);
    if (!project) throw new Error("Project not found.");
    const existing = this.getTurboGrant(projectId);
    const revertPreset: ProjectGuardrailPreset =
      existing?.revertPreset ?? (project.guardrailPreset === "full-power" ? "workspace-safe" : project.guardrailPreset);
    const nowMs = Date.now();
    const grantedAt = new Date(nowMs).toISOString();
    const expiresAt = new Date(nowMs + durationMinutes * 60_000).toISOString();
    return withTransaction(this.db, () => {
      cachedStatement(
        this.db,
        `INSERT OR REPLACE INTO project_turbo_grants (project_id, revert_preset, granted_at, expires_at)
         VALUES (?, ?, ?, ?)`,
      ).run(projectId, revertPreset, grantedAt, expiresAt);
      this.projects.update({ projectId, guardrailPreset: "full-power" });
      this.appendEvent({
        projectId,
        kind: "permission.turbo_granted",
        summary: `Temporary Turbo enabled for ${durationMinutes} min (reverts to ${revertPreset}).`,
      });
      return {
        projectId,
        revertPreset,
        grantedAt,
        expiresAt,
        active: true,
        remainingSeconds: durationMinutes * 60,
      };
    });
  }

  revokeTurbo(projectId: string, expired = false, overrideRevert?: ProjectGuardrailPreset): void {
    withTransaction(this.db, () => {
      const row = databaseRow(
        cachedStatement(this.db, `SELECT revert_preset FROM project_turbo_grants WHERE project_id = ?`).get(projectId),
      );
      const revertPreset =
        overrideRevert ??
        (row ? (requiredStringColumn(row, "revert_preset") as ProjectGuardrailPreset) : "workspace-safe");
      cachedStatement(this.db, `DELETE FROM project_turbo_grants WHERE project_id = ?`).run(projectId);
      const existing = this.projects.get(projectId);
      if (existing && existing.guardrailPreset === "full-power") {
        this.projects.update({ projectId, guardrailPreset: revertPreset });
      }
      this.appendEvent({
        projectId,
        kind: expired ? "permission.turbo_expired" : "permission.turbo_revoked",
        summary: expired
          ? `Temporary Turbo expired; reverted to ${revertPreset}.`
          : `Temporary Turbo cancelled; reverted to ${revertPreset}.`,
      });
    });
  }

  resolveEffectivePreset(projectId: string): ProjectGuardrailPreset {
    const project = this.projects.get(projectId);
    if (!project) return "workspace-safe";
    // Side-effect checks and auto-reverts expired Temporary Turbo grants
    this.getTurboGrant(projectId);
    return this.projects.get(projectId)?.guardrailPreset ?? "workspace-safe";
  }

  // ── Unified Activity Timeline & Replay Events ─────────────────────────────
  listEvents(projectId: string, limit = 100): ProjectEvent[] {
    const rows = databaseRows(
      cachedStatement(
        this.db,
        `SELECT id, project_id, thread_id, agent_id, kind, summary, payload_json, snapshot_ref, created_at
         FROM project_events WHERE project_id = ? ORDER BY created_at DESC LIMIT ?`,
      ).all(projectId, Math.max(1, Math.min(limit, 500))),
    );
    return rows.map((row) => ({
      id: requiredStringColumn(row, "id"),
      projectId: requiredStringColumn(row, "project_id"),
      threadId: optionalStringColumn(row, "thread_id"),
      agentId: optionalStringColumn(row, "agent_id"),
      kind: requiredStringColumn(row, "kind"),
      summary: requiredStringColumn(row, "summary"),
      payloadJson: requiredStringColumn(row, "payload_json"),
      snapshotRef: optionalStringColumn(row, "snapshot_ref"),
      createdAt: requiredStringColumn(row, "created_at"),
    }));
  }

  appendEvent(input: AppendProjectEventInput): ProjectEvent {
    const id = `evt-${randomUUID()}`;
    const now = new Date().toISOString();
    const payloadJson = input.payloadJson ?? "{}";
    cachedStatement(
      this.db,
      `INSERT INTO project_events (id, project_id, thread_id, agent_id, kind, summary, payload_json, snapshot_ref, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, input.projectId, input.threadId ?? null, input.agentId ?? null, input.kind, input.summary, payloadJson, input.snapshotRef ?? null, now);
    return {
      id,
      projectId: input.projectId,
      threadId: input.threadId ?? null,
      agentId: input.agentId ?? null,
      kind: input.kind,
      summary: input.summary,
      payloadJson,
      snapshotRef: input.snapshotRef ?? null,
      createdAt: now,
    };
  }

  // ── Project Task Manager ──────────────────────────────────────────────────
  listTasks(projectId: string): ProjectTask[] {
    const rows = databaseRows(
      cachedStatement(
        this.db,
        `SELECT * FROM project_tasks WHERE project_id = ? ORDER BY created_at DESC`,
      ).all(projectId),
    );
    return rows.map((row) => this.#hydrateTask(row));
  }

  createTask(input: CreateProjectTaskInput): ProjectTask {
    const id = `task-${randomUUID()}`;
    const now = new Date().toISOString();
    cachedStatement(
      this.db,
      `INSERT INTO project_tasks (
        id, project_id, title, description, status, priority, depends_on_json, due_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, 'todo', ?, ?, ?, ?, ?)`,
    ).run(
      id,
      input.projectId,
      input.title,
      input.description ?? "",
      input.priority ?? "medium",
      JSON.stringify(input.dependsOn ?? []),
      input.dueAt ?? null,
      now,
      now,
    );
    this.appendEvent({
      projectId: input.projectId,
      kind: "task.created",
      summary: `Created task: ${input.title}`,
    });
    const row = databaseRow(cachedStatement(this.db, `SELECT * FROM project_tasks WHERE id = ?`).get(id));
    if (!row) throw new Error("Failed to load task.");
    return this.#hydrateTask(row);
  }

  updateTask(input: UpdateProjectTaskInput): ProjectTask {
    const row = databaseRow(
      cachedStatement(this.db, `SELECT * FROM project_tasks WHERE project_id = ? AND id = ?`).get(
        input.projectId,
        input.taskId,
      ),
    );
    if (!row) throw new Error("Task not found.");
    const existing = this.#hydrateTask(row);
    const now = new Date().toISOString();
    cachedStatement(
      this.db,
      `UPDATE project_tasks
       SET title = ?, description = ?, status = ?, priority = ?, verification_status = ?, updated_at = ?
       WHERE project_id = ? AND id = ?`,
    ).run(
      input.title ?? existing.title,
      input.description ?? existing.description,
      input.status ?? existing.status,
      input.priority ?? existing.priority,
      input.verificationStatus ?? existing.verificationStatus,
      now,
      input.projectId,
      input.taskId,
    );
    if (input.status && input.status !== existing.status) {
      this.appendEvent({
        projectId: input.projectId,
        kind: "task.status_changed",
        summary: `Task "${existing.title}" moved to ${input.status}.`,
      });
    }
    const updated = databaseRow(cachedStatement(this.db, `SELECT * FROM project_tasks WHERE id = ?`).get(input.taskId));
    if (!updated) throw new Error("Task not found.");
    return this.#hydrateTask(updated);
  }

  deleteTask(projectId: string, taskId: string): void {
    cachedStatement(this.db, `DELETE FROM project_tasks WHERE project_id = ? AND id = ?`).run(projectId, taskId);
  }

  // ── Decision-Aware Memory ─────────────────────────────────────────────────
  listDecisions(projectId: string): ProjectDecision[] {
    const rows = databaseRows(
      cachedStatement(
        this.db,
        `SELECT * FROM project_decisions WHERE project_id = ? ORDER BY created_at DESC`,
      ).all(projectId),
    );
    return rows.map((row) => ({
      id: requiredStringColumn(row, "id"),
      projectId: requiredStringColumn(row, "project_id"),
      title: requiredStringColumn(row, "title"),
      decision: requiredStringColumn(row, "decision"),
      rationale: requiredStringColumn(row, "rationale"),
      alternatives: parseJsonArray(requiredStringColumn(row, "alternatives_json")),
      tags: parseJsonArray(requiredStringColumn(row, "tags_json")),
      status: requiredStringColumn(row, "status") as ProjectDecisionStatus,
      createdAt: requiredStringColumn(row, "created_at"),
    }));
  }

  addDecision(input: CreateProjectDecisionInput): ProjectDecisionResult {
    const existing = this.listDecisions(input.projectId);
    const conflicts = detectDecisionConflicts(input.title, input.decision, existing);
    const id = `dec-${randomUUID()}`;
    const now = new Date().toISOString();
    cachedStatement(
      this.db,
      `INSERT INTO project_decisions (id, project_id, title, decision, rationale, alternatives_json, tags_json, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?)`,
    ).run(
      id,
      input.projectId,
      input.title,
      input.decision,
      input.rationale ?? "",
      JSON.stringify(input.alternatives ?? []),
      JSON.stringify(input.tags ?? []),
      now,
    );
    this.appendEvent({
      projectId: input.projectId,
      kind: "decision.recorded",
      summary: `Recorded decision: ${input.title}${conflicts.length > 0 ? ` (${conflicts.length} conflict warning)` : ""}`,
    });
    return {
      decision: {
        id,
        projectId: input.projectId,
        title: input.title,
        decision: input.decision,
        rationale: input.rationale ?? "",
        alternatives: input.alternatives ?? [],
        tags: input.tags ?? [],
        status: "active",
        createdAt: now,
      },
      conflicts,
    };
  }

  // ── Project X-Ray Graph Persistence ───────────────────────────────────────
  saveXRayReport(report: ProjectXRayReport): void {
    const now = report.scannedAt;
    const summaryMeta = JSON.stringify({
      fileCount: report.fileCount,
      directoryCount: report.directoryCount,
      blockedSecretFiles: report.blockedSecretFiles,
      detectedScripts: report.detectedScripts,
      nodeCount: report.nodeCount,
      edgeCount: report.edgeCount,
    });
    withTransaction(this.db, () => {
      cachedStatement(this.db, `DELETE FROM project_graph_nodes WHERE project_id = ?`).run(report.projectId);
      cachedStatement(this.db, `DELETE FROM project_graph_edges WHERE project_id = ?`).run(report.projectId);
      const insertNode = cachedStatement(
        this.db,
        `INSERT OR REPLACE INTO project_graph_nodes (project_id, node_id, kind, label, path, metadata_json, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      );
      let attachedSummary = false;
      for (const node of report.nodes) {
        const meta = !attachedSummary && node.kind === "repo" ? summaryMeta : node.metadataJson;
        if (!attachedSummary && node.kind === "repo") attachedSummary = true;
        insertNode.run(report.projectId, node.nodeId, node.kind, node.label, node.path, meta, now);
      }
      if (!attachedSummary) {
        insertNode.run(report.projectId, `xray:meta:${report.projectId}`, "xray_meta", "summary", null, summaryMeta, now);
      }
      const insertEdge = cachedStatement(
        this.db,
        `INSERT OR IGNORE INTO project_graph_edges (project_id, source_id, target_id, edge_kind)
         VALUES (?, ?, ?, ?)`,
      );
      for (const edge of report.edges) {
        insertEdge.run(report.projectId, edge.sourceId, edge.targetId, edge.edgeKind);
      }
      this.appendEvent({
        projectId: report.projectId,
        kind: "xray.completed",
        summary: `X-Ray scanned ${report.fileCount} files, ${report.apiRoutes.length} APIs, ${report.schemaFiles.length} schemas (${report.blockedSecretFiles} secret files blocked).`,
      });
    });
  }

  getLatestXRaySummary(projectId: string): ProjectXRayReport | null {
    const nodes = databaseRows(
      cachedStatement(
        this.db,
        `SELECT node_id, kind, label, path, metadata_json, updated_at
         FROM project_graph_nodes WHERE project_id = ?`,
      ).all(projectId),
    );
    const firstNode = nodes[0];
    if (!firstNode) return null;
    const edges = databaseRows(
      cachedStatement(
        this.db,
        `SELECT source_id, target_id, edge_kind FROM project_graph_edges WHERE project_id = ?`,
      ).all(projectId),
    );
    const allParsedNodes: ProjectGraphNode[] = nodes.map((r) => ({
      nodeId: requiredStringColumn(r, "node_id"),
      kind: requiredStringColumn(r, "kind"),
      label: requiredStringColumn(r, "label"),
      path: optionalStringColumn(r, "path"),
      metadataJson: requiredStringColumn(r, "metadata_json"),
    }));
    const metaNode = allParsedNodes.find(
      (n) => (n.kind === "repo" && n.metadataJson !== "{}") || n.kind === "xray_meta",
    );
    let fileCount = allParsedNodes.filter((n) => n.kind !== "repo" && n.kind !== "module" && n.kind !== "xray_meta").length;
    let directoryCount = allParsedNodes.filter((n) => n.kind === "module").length;
    let blockedSecretFiles = 0;
    let detectedScripts: Record<string, string> = {};
    if (metaNode) {
      try {
        const parsed = JSON.parse(metaNode.metadataJson) as {
          fileCount?: unknown;
          directoryCount?: unknown;
          blockedSecretFiles?: unknown;
          detectedScripts?: unknown;
        };
        if (typeof parsed.fileCount === "number" && Number.isFinite(parsed.fileCount)) fileCount = parsed.fileCount;
        if (typeof parsed.directoryCount === "number" && Number.isFinite(parsed.directoryCount)) {
          directoryCount = parsed.directoryCount;
        }
        if (typeof parsed.blockedSecretFiles === "number" && Number.isFinite(parsed.blockedSecretFiles)) {
          blockedSecretFiles = parsed.blockedSecretFiles;
        }
        if (parsed.detectedScripts && typeof parsed.detectedScripts === "object" && !Array.isArray(parsed.detectedScripts)) {
          const cleanScripts: Record<string, string> = {};
          for (const [k, v] of Object.entries(parsed.detectedScripts)) {
            if (typeof v === "string") cleanScripts[k] = v;
          }
          detectedScripts = cleanScripts;
        }
      } catch {
        detectedScripts = {};
      }
    }
    const parsedNodes = allParsedNodes.filter((n) => n.kind !== "xray_meta");
    const parsedEdges: ProjectGraphEdge[] = edges.map((r) => ({
      sourceId: requiredStringColumn(r, "source_id"),
      targetId: requiredStringColumn(r, "target_id"),
      edgeKind: requiredStringColumn(r, "edge_kind"),
    }));
    return {
      projectId,
      scannedAt: requiredStringColumn(firstNode, "updated_at"),
      fileCount,
      directoryCount,
      entryPoints: parsedNodes.filter((n) => n.kind === "entry").map((n) => n.label),
      apiRoutes: parsedNodes.filter((n) => n.kind === "api").map((n) => n.label),
      schemaFiles: parsedNodes.filter((n) => n.kind === "db_schema").map((n) => n.label),
      detectedScripts,
      blockedSecretFiles,
      nodeCount: parsedNodes.length,
      edgeCount: parsedEdges.length,
      nodes: parsedNodes,
      edges: parsedEdges,
    };
  }

  // ── Verification Runs ─────────────────────────────────────────────────────
  saveVerificationRun(params: {
    projectId: string;
    cwd: string;
    commands: string[];
    results: ProjectVerificationStepResult[];
    durationMs: number;
  }): ProjectVerificationRun {
    const id = `verify-${randomUUID()}`;
    const now = new Date().toISOString();
    const status = params.results.every((step) => step.passed) ? "passed" : "failed";
    cachedStatement(
      this.db,
      `INSERT INTO project_verification_runs (id, project_id, cwd, commands_json, status, results_json, duration_ms, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      params.projectId,
      params.cwd,
      JSON.stringify(params.commands),
      status,
      JSON.stringify(params.results),
      params.durationMs,
      now,
    );
    this.appendEvent({
      projectId: params.projectId,
      kind: `verification.${status}`,
      summary: `Verification ${status.toUpperCase()} (${params.results.filter((r) => r.passed).length}/${params.results.length} commands passed).`,
    });
    return {
      id,
      projectId: params.projectId,
      cwd: params.cwd,
      commands: params.commands,
      status,
      results: params.results,
      durationMs: params.durationMs,
      createdAt: now,
    };
  }

  listVerificationRuns(projectId: string): ProjectVerificationRun[] {
    const rows = databaseRows(
      cachedStatement(
        this.db,
        `SELECT * FROM project_verification_runs WHERE project_id = ? ORDER BY created_at DESC LIMIT 20`,
      ).all(projectId),
    );
    return rows.map((row) => ({
      id: requiredStringColumn(row, "id"),
      projectId: requiredStringColumn(row, "project_id"),
      cwd: requiredStringColumn(row, "cwd"),
      commands: parseJsonArray(requiredStringColumn(row, "commands_json")),
      status: requiredStringColumn(row, "status") as "running" | "passed" | "failed",
      results: (() => {
        try {
          return JSON.parse(requiredStringColumn(row, "results_json")) as ProjectVerificationStepResult[];
        } catch {
          return [];
        }
      })(),
      durationMs: Number(row.duration_ms ?? 0),
      createdAt: requiredStringColumn(row, "created_at"),
    }));
  }

  // ── Interactive Review Comments ───────────────────────────────────────────
  listReviewComments(projectId: string): ProjectReviewComment[] {
    const rows = databaseRows(
      cachedStatement(
        this.db,
        `SELECT * FROM project_review_comments WHERE project_id = ? ORDER BY created_at DESC`,
      ).all(projectId),
    );
    return rows.map((row) => ({
      id: requiredStringColumn(row, "id"),
      projectId: requiredStringColumn(row, "project_id"),
      filePath: requiredStringColumn(row, "file_path"),
      lineNumber: typeof row.line_number === "number" ? row.line_number : null,
      body: requiredStringColumn(row, "body"),
      status: requiredStringColumn(row, "status") as ProjectReviewCommentStatus,
      createdAt: requiredStringColumn(row, "created_at"),
    }));
  }

  addReviewComment(input: AddProjectReviewCommentInput): ProjectReviewComment {
    const id = `cmt-${randomUUID()}`;
    const now = new Date().toISOString();
    cachedStatement(
      this.db,
      `INSERT INTO project_review_comments (id, project_id, file_path, line_number, body, status, created_at)
       VALUES (?, ?, ?, ?, ?, 'open', ?)`,
    ).run(id, input.projectId, input.filePath, input.lineNumber ?? null, input.body, now);
    this.appendEvent({
      projectId: input.projectId,
      kind: "review.comment_added",
      summary: `Review comment on ${input.filePath}${input.lineNumber ? `:${input.lineNumber}` : ""}`,
    });
    return {
      id,
      projectId: input.projectId,
      filePath: input.filePath,
      lineNumber: input.lineNumber ?? null,
      body: input.body,
      status: "open",
      createdAt: now,
    };
  }

  updateReviewComment(input: UpdateProjectReviewCommentInput): ProjectReviewComment {
    cachedStatement(
      this.db,
      `UPDATE project_review_comments SET status = ? WHERE project_id = ? AND id = ?`,
    ).run(input.status, input.projectId, input.commentId);
    const row = databaseRow(
      cachedStatement(
        this.db,
        `SELECT * FROM project_review_comments WHERE project_id = ? AND id = ?`,
      ).get(input.projectId, input.commentId),
    );
    if (!row) throw new Error("Review comment not found.");
    return {
      id: requiredStringColumn(row, "id"),
      projectId: requiredStringColumn(row, "project_id"),
      filePath: requiredStringColumn(row, "file_path"),
      lineNumber: typeof row.line_number === "number" ? row.line_number : null,
      body: requiredStringColumn(row, "body"),
      status: requiredStringColumn(row, "status") as ProjectReviewCommentStatus,
      createdAt: requiredStringColumn(row, "created_at"),
    };
  }

  // ── Resume Exact Context ──────────────────────────────────────────────────
  getContextState(projectId: string): ProjectContextState {
    const row = databaseRow(
      cachedStatement(this.db, `SELECT * FROM project_context_state WHERE project_id = ?`).get(projectId),
    );
    if (!row) {
      return {
        projectId,
        activeTab: "overview",
        previewUrl: null,
        activeWorktreePath: null,
        lastPromptDraft: "",
        updatedAt: "",
      };
    }
    return {
      projectId,
      activeTab: requiredStringColumn(row, "active_tab"),
      previewUrl: optionalStringColumn(row, "preview_url"),
      activeWorktreePath: optionalStringColumn(row, "active_worktree_path"),
      lastPromptDraft: requiredStringColumn(row, "last_prompt_draft"),
      updatedAt: requiredStringColumn(row, "updated_at"),
    };
  }

  saveContextState(input: SaveProjectContextStateInput): ProjectContextState {
    const existing = this.getContextState(input.projectId);
    const now = new Date().toISOString();
    const next: ProjectContextState = {
      projectId: input.projectId,
      activeTab: input.activeTab ?? existing.activeTab,
      previewUrl: input.previewUrl === undefined ? existing.previewUrl : input.previewUrl,
      activeWorktreePath:
        input.activeWorktreePath === undefined ? existing.activeWorktreePath : input.activeWorktreePath,
      lastPromptDraft: input.lastPromptDraft ?? existing.lastPromptDraft,
      updatedAt: now,
    };
    cachedStatement(
      this.db,
      `INSERT OR REPLACE INTO project_context_state (project_id, active_tab, preview_url, active_worktree_path, last_prompt_draft, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(next.projectId, next.activeTab, next.previewUrl, next.activeWorktreePath, next.lastPromptDraft, now);
    return next;
  }

  // ── Zero-Secret .sparkproject Blueprint Export / Import ───────────────────
  exportBlueprint(projectId: string): SparkProjectBlueprint {
    const project = this.projects.get(projectId);
    if (!project) throw new Error("Project not found.");
    const rules = this.listRules(projectId).map((r) => ({
      effect: r.effect,
      targetKind: r.targetKind,
      pattern: r.pattern,
    }));
    const decisions = this.listDecisions(projectId)
      .filter((d) => d.status === "active")
      .map((d) => ({ title: d.title, decision: d.decision, rationale: d.rationale, tags: d.tags }));
    const tasks = this.listTasks(projectId)
      .filter((t) => t.status !== "done")
      .map((t) => ({ title: t.title, description: t.description, priority: t.priority }));
    return {
      format: "spark-project-blueprint-v1",
      exportedAt: new Date().toISOString(),
      name: project.name,
      description: project.description,
      defaultMode: project.defaultMode,
      guardrailPreset: project.guardrailPreset,
      rules,
      decisions,
      tasks,
    };
  }

  importBlueprint(blueprint: SparkProjectBlueprint, folders: string[] = []) {
    return withTransaction(this.db, () => {
      const created = this.projects.create({
        name: blueprint.name,
        description: blueprint.description,
        folders,
        defaultMode: blueprint.defaultMode,
        guardrailPreset: blueprint.guardrailPreset,
      });
      for (const rule of blueprint.rules) {
        this.addRule({ projectId: created.id, ...rule });
      }
      for (const dec of blueprint.decisions) {
        this.addDecision({ projectId: created.id, ...dec });
      }
      for (const task of blueprint.tasks) {
        this.createTask({ projectId: created.id, ...task });
      }
      this.appendEvent({
        projectId: created.id,
        kind: "blueprint.imported",
        summary: `Imported .sparkproject blueprint (${blueprint.rules.length} rules, ${blueprint.decisions.length} decisions, ${blueprint.tasks.length} tasks).`,
      });
      return created;
    });
  }

  #hydrateTask(row: Record<string, unknown>): ProjectTask {
    return {
      id: requiredStringColumn(row, "id"),
      projectId: requiredStringColumn(row, "project_id"),
      title: requiredStringColumn(row, "title"),
      description: requiredStringColumn(row, "description"),
      status: requiredStringColumn(row, "status") as ProjectTaskStatus,
      priority: requiredStringColumn(row, "priority") as ProjectTaskPriority,
      assignedAgentId: optionalStringColumn(row, "assigned_agent_id"),
      threadId: optionalStringColumn(row, "thread_id"),
      dependsOn: parseJsonArray(requiredStringColumn(row, "depends_on_json")),
      verificationStatus: requiredStringColumn(row, "verification_status") as
        | "none"
        | "pending"
        | "passed"
        | "failed",
      dueAt: optionalStringColumn(row, "due_at"),
      createdAt: requiredStringColumn(row, "created_at"),
      updatedAt: requiredStringColumn(row, "updated_at"),
    };
  }
}
