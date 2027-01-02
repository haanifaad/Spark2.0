import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  BOSS_BOT_MANAGED_BOT_TYPES,
  type BossBotActionKind,
  type BossBotApproval,
  type BossBotApprovalExecutionStatus,
  type BossBotApprovalStatus,
  type BossBotChatAttachment,
  type BossBotChatMessage,
  type BossBotChatStep,
  type BossBotCommInsightKind,
  type BossBotCommunicationInsight,
  type BossBotConfig,
  type BossBotCrossProjectLesson,
  type BossBotDecisionTrace,
  type BossBotHealthReport,
  type BossBotHealthStatus,
  type BossBotManagedBotType,
  type BossBotMember,
  type BossBotMemoryEntry,
  type BossBotMemoryKind,
  type BossBotNegotiationResult,
  type BossBotRecoveryAnalysis,
  type BossBotResourceLimits,
  type BossBotRunRecord,
  type BossBotRunStatus,
  type BossBotStatus,
  type BossBotTask,
  type BossBotTaskState,
  DEFAULT_BOSS_BOT_RESOURCE_LIMITS,
  type UpdateBossBotConfigInput,
} from "@spark/contracts/ipc-boss-bot";
import type { ProjectGuardrailPreset } from "@spark/contracts/ipc-projects";
import { databaseRow, databaseRows, optionalStringColumn, requiredStringColumn } from "../database/database-rows";
import { cachedStatement } from "../database/statement-cache";
import { sanitizeLessonText } from "./boss-bot-intelligence";
import { assertBossBotTaskTransition } from "./boss-bot-policy";

function parseStringArray(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export class BossBotStore {
  constructor(private readonly db: DatabaseSync) {}

  /**
   * Idempotent provisioning: enforces strictly 1 Boss Bot per Project at the
   * SQLite persistence layer (`project_id PRIMARY KEY` + `INSERT OR IGNORE`).
   */
  backfillAllProjects(): number {
    const now = new Date().toISOString();
    const result = cachedStatement(
      this.db,
      `INSERT OR IGNORE INTO boss_bot_configs (
        project_id, name, badge, status, permission_preset,
        auto_create_bots, allow_cross_project_learning,
        managed_bot_types_json, limits_json, created_at, updated_at
      )
      SELECT id, 'Boss Bot', 'Master', 'idle', 'workspace-safe', 1, 0, ?, ?, ?, ?
      FROM projects`,
    ).run(
      JSON.stringify([...BOSS_BOT_MANAGED_BOT_TYPES]),
      JSON.stringify(DEFAULT_BOSS_BOT_RESOURCE_LIMITS),
      now,
      now,
    );
    return Number(result.changes ?? 0);
  }

  ensureForProject(projectId: string): BossBotConfig {
    const now = new Date().toISOString();
    cachedStatement(
      this.db,
      `INSERT OR IGNORE INTO boss_bot_configs (
        project_id, name, badge, status, permission_preset,
        auto_create_bots, allow_cross_project_learning,
        managed_bot_types_json, limits_json, created_at, updated_at
      ) VALUES (?, 'Boss Bot', 'Master', 'idle', 'workspace-safe', 1, 0, ?, ?, ?, ?)`,
    ).run(
      projectId,
      JSON.stringify([...BOSS_BOT_MANAGED_BOT_TYPES]),
      JSON.stringify(DEFAULT_BOSS_BOT_RESOURCE_LIMITS),
      now,
      now,
    );
    const config = this.getConfig(projectId);
    if (!config) throw new Error(`Failed to provision Boss Bot for project ${projectId}.`);
    return config;
  }

  getConfig(projectId: string): BossBotConfig | null {
    const row = databaseRow(
      cachedStatement(this.db, `SELECT * FROM boss_bot_configs WHERE project_id = ?`).get(projectId),
    );
    if (!row) return null;
    const rawLimits = parseJson<Partial<BossBotResourceLimits>>(requiredStringColumn(row, "limits_json"), {});
    const rawTypes = parseStringArray(requiredStringColumn(row, "managed_bot_types_json")) as BossBotManagedBotType[];
    return {
      projectId: requiredStringColumn(row, "project_id"),
      name: requiredStringColumn(row, "name"),
      badge: requiredStringColumn(row, "badge"),
      status: requiredStringColumn(row, "status") as BossBotStatus,
      permissionPreset: requiredStringColumn(row, "permission_preset") as ProjectGuardrailPreset,
      autoCreateBots: Number(row.auto_create_bots) === 1,
      allowCrossProjectLearning: Number(row.allow_cross_project_learning) === 1,
      managedBotTypes: rawTypes.length > 0 ? rawTypes : [...BOSS_BOT_MANAGED_BOT_TYPES],
      limits: { ...DEFAULT_BOSS_BOT_RESOURCE_LIMITS, ...rawLimits },
      createdAt: requiredStringColumn(row, "created_at"),
      updatedAt: requiredStringColumn(row, "updated_at"),
    };
  }

  updateConfig(input: UpdateBossBotConfigInput): BossBotConfig {
    const existing = this.ensureForProject(input.projectId);
    const nextLimits: BossBotResourceLimits = { ...existing.limits, ...(input.limits ?? {}) };
    const now = new Date().toISOString();
    cachedStatement(
      this.db,
      `UPDATE boss_bot_configs
       SET permission_preset = ?, auto_create_bots = ?, allow_cross_project_learning = ?,
           managed_bot_types_json = ?, limits_json = ?, updated_at = ?
       WHERE project_id = ?`,
    ).run(
      input.permissionPreset ?? existing.permissionPreset,
      (input.autoCreateBots ?? existing.autoCreateBots) ? 1 : 0,
      (input.allowCrossProjectLearning ?? existing.allowCrossProjectLearning) ? 1 : 0,
      JSON.stringify(input.managedBotTypes ?? existing.managedBotTypes),
      JSON.stringify(nextLimits),
      now,
      input.projectId,
    );
    return this.ensureForProject(input.projectId);
  }

  setStatus(projectId: string, status: BossBotStatus): BossBotConfig {
    this.ensureForProject(projectId);
    cachedStatement(
      this.db,
      `UPDATE boss_bot_configs SET status = ?, updated_at = ? WHERE project_id = ?`,
    ).run(status, new Date().toISOString(), projectId);
    return this.ensureForProject(projectId);
  }

  // ── Project Bot Roster (User-created & Boss-created normal bots) ───────────
  listBots(projectId: string): BossBotMember[] {
    const rows = databaseRows(
      cachedStatement(
        this.db,
        `SELECT * FROM boss_bot_members WHERE project_id = ? ORDER BY enabled DESC, created_at ASC`,
      ).all(projectId),
    );
    return rows.map((r) => this.#hydrateMember(r));
  }

  getBot(projectId: string, agentId: string): BossBotMember | null {
    const row = databaseRow(
      cachedStatement(
        this.db,
        `SELECT * FROM boss_bot_members WHERE project_id = ? AND agent_id = ?`,
      ).get(projectId, agentId),
    );
    return row ? this.#hydrateMember(row) : null;
  }

  upsertBot(params: {
    projectId: string;
    agentId: string;
    name: string;
    specialty: string;
    botType: BossBotManagedBotType;
    createdBy: "user" | "boss-bot";
    enabled?: boolean;
    capabilities: string[];
    tools: string[];
    modelId: string | null;
    maxCapacity: number;
  }): BossBotMember {
    const now = new Date().toISOString();
    cachedStatement(
      this.db,
      `INSERT INTO boss_bot_members (
        project_id, agent_id, name, specialty, bot_type, created_by, enabled,
        capabilities_json, tools_json, model_id, max_capacity, active_task_count,
        success_count, failure_count, last_active_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, ?, ?)
      ON CONFLICT(project_id, agent_id) DO UPDATE SET
        name = excluded.name,
        specialty = excluded.specialty,
        bot_type = excluded.bot_type,
        capabilities_json = excluded.capabilities_json,
        tools_json = excluded.tools_json,
        model_id = excluded.model_id,
        max_capacity = excluded.max_capacity`,
    ).run(
      params.projectId,
      params.agentId,
      params.name,
      params.specialty,
      params.botType,
      params.createdBy,
      params.enabled === false ? 0 : 1,
      JSON.stringify(params.capabilities),
      JSON.stringify(params.tools),
      params.modelId,
      params.maxCapacity,
      now,
      now,
    );
    const bot = this.getBot(params.projectId, params.agentId);
    if (!bot) throw new Error("Failed to load enrolled bot.");
    return bot;
  }

  setBotEnabled(projectId: string, agentId: string, enabled: boolean): BossBotMember {
    cachedStatement(
      this.db,
      `UPDATE boss_bot_members SET enabled = ?, last_active_at = ? WHERE project_id = ? AND agent_id = ?`,
    ).run(enabled ? 1 : 0, new Date().toISOString(), projectId, agentId);
    const bot = this.getBot(projectId, agentId);
    if (!bot) throw new Error("Bot not found in project.");
    return bot;
  }

  adjustBotCounters(
    projectId: string,
    agentId: string,
    delta: { success?: number; failure?: number },
  ): void {
    this.#syncBotActiveCounts(projectId);
    cachedStatement(
      this.db,
      `UPDATE boss_bot_members
       SET success_count = MAX(0, success_count + ?),
           failure_count = MAX(0, failure_count + ?),
           last_active_at = ?
       WHERE project_id = ? AND agent_id = ?`,
    ).run(delta.success ?? 0, delta.failure ?? 0, new Date().toISOString(), projectId, agentId);
  }

  #syncBotActiveCounts(projectId: string): void {
    cachedStatement(
      this.db,
      `UPDATE boss_bot_members
       SET active_task_count = (
         SELECT COUNT(*) FROM boss_bot_tasks t
         WHERE t.project_id = boss_bot_members.project_id
           AND t.assigned_bot_id = boss_bot_members.agent_id
           AND t.state IN ('assigned', 'running', 'review', 'retrying')
       )
       WHERE project_id = ?`,
    ).run(projectId);
  }

  // ── Execution Runs (History) ───────────────────────────────────────────────
  listRuns(projectId: string, limit = 30): BossBotRunRecord[] {
    const rows = databaseRows(
      cachedStatement(
        this.db,
        `SELECT * FROM boss_bot_runs WHERE project_id = ? ORDER BY started_at DESC LIMIT ?`,
      ).all(projectId, limit),
    );
    return rows.map((r) => this.#hydrateRun(r));
  }

  createRun(params: {
    projectId: string;
    objective: string;
    planSummary: string;
    status?: BossBotRunStatus;
    provenance?: string | null;
  }): BossBotRunRecord {
    const id = `run-${randomUUID()}`;
    const now = new Date().toISOString();
    cachedStatement(
      this.db,
      `INSERT INTO boss_bot_runs (
        id, project_id, objective, plan_summary, status,
        agents_involved_json, decisions_made_json, files_changed_json,
        verification_results_json, tokens_used, outcome_summary, provenance, started_at, ended_at
      ) VALUES (?, ?, ?, ?, ?, '[]', '[]', '[]', '[]', 0, NULL, ?, ?, NULL)`,
    ).run(id, params.projectId, params.objective, params.planSummary, params.status ?? "running", params.provenance ?? null, now);
    const row = databaseRow(cachedStatement(this.db, `SELECT * FROM boss_bot_runs WHERE id = ?`).get(id));
    if (!row) throw new Error("Failed to create Boss Bot run.");
    return this.#hydrateRun(row);
  }

  updateRun(
    runId: string,
    patch: {
      status?: BossBotRunStatus;
      planSummary?: string;
      agentsInvolved?: string[];
      decisionsMade?: string[];
      filesChanged?: string[];
      verificationResults?: string[];
      tokensUsed?: number;
      outcomeSummary?: string | null;
      provenance?: string | null;
      endedAt?: string | null;
    },
  ): void {
    const row = databaseRow(cachedStatement(this.db, `SELECT * FROM boss_bot_runs WHERE id = ?`).get(runId));
    if (!row) return;
    const cur = this.#hydrateRun(row);
    cachedStatement(
      this.db,
      `UPDATE boss_bot_runs
       SET status = ?, plan_summary = ?, agents_involved_json = ?, decisions_made_json = ?,
           files_changed_json = ?, verification_results_json = ?, tokens_used = ?,
           outcome_summary = ?, provenance = ?, ended_at = ?
       WHERE id = ?`,
    ).run(
      patch.status ?? cur.status,
      patch.planSummary ?? cur.planSummary,
      JSON.stringify(patch.agentsInvolved ?? cur.agentsInvolved),
      JSON.stringify(patch.decisionsMade ?? cur.decisionsMade),
      JSON.stringify(patch.filesChanged ?? cur.filesChanged),
      JSON.stringify(patch.verificationResults ?? cur.verificationResults),
      patch.tokensUsed ?? cur.tokensUsed,
      patch.outcomeSummary === undefined ? cur.outcomeSummary : patch.outcomeSummary,
      patch.provenance === undefined ? (cur.provenance ?? null) : patch.provenance,
      patch.endedAt === undefined ? cur.endedAt : patch.endedAt,
      runId,
    );
  }

  // ── Tasks (Explicit State Machine) ─────────────────────────────────────────
  listTasks(projectId: string): BossBotTask[] {
    const rows = databaseRows(
      cachedStatement(
        this.db,
        `SELECT * FROM boss_bot_tasks WHERE project_id = ? ORDER BY created_at DESC`,
      ).all(projectId),
    );
    return rows.map((r) => this.#hydrateTask(r));
  }

  getTask(projectId: string, taskId: string): BossBotTask | null {
    const row = databaseRow(
      cachedStatement(
        this.db,
        `SELECT * FROM boss_bot_tasks WHERE project_id = ? AND id = ?`,
      ).get(projectId, taskId),
    );
    return row ? this.#hydrateTask(row) : null;
  }

  createTask(params: {
    projectId: string;
    runId?: string | null;
    parentTaskId?: string | null;
    title: string;
    description?: string;
    acceptanceCriteria?: string[];
    requiredBotType?: BossBotManagedBotType;
    requiredCapabilities?: string[];
    requiredTools?: string[];
    dependsOn?: string[];
    parallelGroup?: string | null;
    allowSubagents?: boolean;
    projectTaskId?: string | null;
    idempotencyKey?: string | null;
    executionId?: string | null;
    createdBy?: "boss-bot" | "user";
    performedByBoss?: boolean;
  }): BossBotTask {
    const id = `bbtask-${randomUUID()}`;
    const now = new Date().toISOString();
    cachedStatement(
      this.db,
      `INSERT INTO boss_bot_tasks (
        id, project_id, run_id, parent_task_id, title, description,
        acceptance_criteria_json, required_bot_type, required_capabilities_json,
        required_tools_json, depends_on_json, parallel_group, state,
        assigned_bot_id, allow_subagents, worktree_path, project_task_id, idempotency_key, execution_id,
        created_by, performed_by_boss, retry_count, tokens_used, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', NULL, ?, NULL, ?, ?, ?, ?, ?, 0, 0, ?, ?)`,
    ).run(
      id,
      params.projectId,
      params.runId ?? null,
      params.parentTaskId ?? null,
      params.title,
      params.description ?? "",
      JSON.stringify(params.acceptanceCriteria ?? []),
      params.requiredBotType ?? "coding",
      JSON.stringify(params.requiredCapabilities ?? []),
      JSON.stringify(params.requiredTools ?? []),
      JSON.stringify(params.dependsOn ?? []),
      params.parallelGroup ?? null,
      params.allowSubagents ? 1 : 0,
      params.projectTaskId ?? null,
      params.idempotencyKey ?? null,
      params.executionId ?? null,
      params.createdBy ?? "boss-bot",
      params.performedByBoss ? 1 : 0,
      now,
      now,
    );
    const created = this.getTask(params.projectId, id);
    if (!created) throw new Error("Failed to load created Boss Bot task.");
    return created;
  }

  linkTaskMetadata(
    projectId: string,
    taskId: string,
    patch: { projectTaskId?: string | null; idempotencyKey?: string | null; executionId?: string | null },
  ): BossBotTask | null {
    const task = this.getTask(projectId, taskId);
    if (!task) return null;
    cachedStatement(
      this.db,
      `UPDATE boss_bot_tasks
       SET project_task_id = ?, idempotency_key = ?, execution_id = ?, updated_at = ?
       WHERE project_id = ? AND id = ?`,
    ).run(
      patch.projectTaskId === undefined ? (task.projectTaskId ?? null) : patch.projectTaskId,
      patch.idempotencyKey === undefined ? (task.idempotencyKey ?? null) : patch.idempotencyKey,
      patch.executionId === undefined ? (task.executionId ?? null) : patch.executionId,
      new Date().toISOString(),
      projectId,
      taskId,
    );
    return this.getTask(projectId, taskId);
  }

  findTaskByIdempotencyKey(projectId: string, idempotencyKey: string): BossBotTask | null {
    const row = databaseRow(
      cachedStatement(
        this.db,
        `SELECT * FROM boss_bot_tasks WHERE project_id = ? AND idempotency_key = ? LIMIT 1`,
      ).get(projectId, idempotencyKey),
    );
    return row ? this.#hydrateTask(row) : null;
  }

  assignTask(params: {
    projectId: string;
    taskId: string;
    botId: string;
    negotiation: BossBotNegotiationResult;
    allowSubagents?: boolean;
    worktreePath?: string | null;
    timeoutMinutes: number;
  }): BossBotTask {
    const task = this.getTask(params.projectId, params.taskId);
    if (!task) throw new Error("Task not found.");
    assertBossBotTaskTransition(task.state, "assigned");
    const nowMs = Date.now();
    const now = new Date(nowMs).toISOString();
    const timeoutAt = new Date(nowMs + params.timeoutMinutes * 60_000).toISOString();
    cachedStatement(
      this.db,
      `UPDATE boss_bot_tasks
       SET state = 'assigned', assigned_bot_id = ?, negotiation_json = ?,
           allow_subagents = ?, worktree_path = ?, last_heartbeat_at = ?,
           timeout_at = ?, updated_at = ?
       WHERE project_id = ? AND id = ?`,
    ).run(
      params.botId,
      JSON.stringify(params.negotiation),
      (params.allowSubagents ?? task.allowSubagents) ? 1 : 0,
      params.worktreePath === undefined ? task.worktreePath : params.worktreePath,
      now,
      timeoutAt,
      now,
      params.projectId,
      params.taskId,
    );
    this.#syncBotActiveCounts(params.projectId);
    const updated = this.getTask(params.projectId, params.taskId);
    if (!updated) throw new Error("Task disappeared after update.");
    return updated;
  }

  transitionTask(params: {
    projectId: string;
    taskId: string;
    nextState: BossBotTaskState;
    error?: string | null;
    tokensUsed?: number;
    recovery?: BossBotRecoveryAnalysis | null;
    verificationRunId?: string | null;
    verificationPassed?: boolean | null;
    verificationSummary?: string | null;
    incrementRetry?: boolean;
  }): BossBotTask {
    const task = this.getTask(params.projectId, params.taskId);
    if (!task) throw new Error("Task not found.");
    assertBossBotTaskTransition(task.state, params.nextState);
    if (params.nextState === "completed") {
      const passed = params.verificationPassed ?? task.verificationPassed;
      if (passed !== true) {
        throw new Error(
          "Independent verification required: cannot mark task completed without passing verification evidence.",
        );
      }
    }
    const now = new Date().toISOString();
    cachedStatement(
      this.db,
      `UPDATE boss_bot_tasks
       SET state = ?,
           error = ?,
           tokens_used = ?,
           recovery_json = ?,
           verification_run_id = ?,
           verification_passed = ?,
           verification_summary = ?,
           retry_count = retry_count + ?,
           last_heartbeat_at = ?,
           updated_at = ?
       WHERE project_id = ? AND id = ?`,
    ).run(
      params.nextState,
      params.error === undefined ? task.error : params.error,
      params.tokensUsed ?? task.tokensUsed,
      params.recovery === undefined
        ? task.recovery
          ? JSON.stringify(task.recovery)
          : null
        : params.recovery
          ? JSON.stringify(params.recovery)
          : null,
      params.verificationRunId === undefined ? task.verificationRunId : params.verificationRunId,
      params.verificationPassed === undefined
        ? task.verificationPassed === null
          ? null
          : task.verificationPassed
            ? 1
            : 0
        : params.verificationPassed === null
          ? null
          : params.verificationPassed
            ? 1
            : 0,
      params.verificationSummary === undefined ? task.verificationSummary : params.verificationSummary,
      params.incrementRetry ? 1 : 0,
      now,
      now,
      params.projectId,
      params.taskId,
    );
    this.#syncBotActiveCounts(params.projectId);
    if (task.assignedBotId) {
      if (params.nextState === "completed") this.adjustBotCounters(params.projectId, task.assignedBotId, { success: 1 });
      else if (params.nextState === "failed") this.adjustBotCounters(params.projectId, task.assignedBotId, { failure: 1 });
    }
    const updated = this.getTask(params.projectId, params.taskId);
    if (!updated) throw new Error("Task disappeared after transition.");
    return updated;
  }

  // ── Approvals ──────────────────────────────────────────────────────────────
  listApprovals(projectId: string): BossBotApproval[] {
    const rows = databaseRows(
      cachedStatement(
        this.db,
        `SELECT * FROM boss_bot_approvals WHERE project_id = ? ORDER BY
         CASE status WHEN 'pending' THEN 1 ELSE 2 END, requested_at DESC`,
      ).all(projectId),
    );
    return rows.map((r) => this.#hydrateApproval(r));
  }

  getApproval(projectId: string, approvalId: string): BossBotApproval | null {
    const row = databaseRow(
      cachedStatement(
        this.db,
        `SELECT * FROM boss_bot_approvals WHERE project_id = ? AND id = ?`,
      ).get(projectId, approvalId),
    );
    return row ? this.#hydrateApproval(row) : null;
  }

  createApproval(params: {
    projectId: string;
    runId?: string | null;
    actionKind: BossBotActionKind;
    title: string;
    summary: string;
    targetRef?: string | null;
    payloadJson?: string;
    rationale: string;
    expiresAt?: string | null;
    targetFingerprint?: string | null;
    consequences?: string;
  }): BossBotApproval {
    const id = `bbapr-${randomUUID()}`;
    const nowMs = Date.now();
    const now = new Date(nowMs).toISOString();
    const expiresAt = params.expiresAt === undefined ? new Date(nowMs + 30 * 60_000).toISOString() : params.expiresAt;
    cachedStatement(
      this.db,
      `INSERT INTO boss_bot_approvals (
        id, project_id, run_id, action_kind, title, summary, target_ref,
        payload_json, status, execution_status, execution_error, executed_at,
        expires_at, target_fingerprint, consequences, resolved_by,
        rationale, requested_at, resolved_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', 'pending', NULL, NULL, ?, ?, ?, NULL, ?, ?, NULL)`,
    ).run(
      id,
      params.projectId,
      params.runId ?? null,
      params.actionKind,
      params.title,
      params.summary,
      params.targetRef ?? null,
      params.payloadJson ?? "{}",
      expiresAt,
      params.targetFingerprint ?? null,
      params.consequences ?? "",
      params.rationale,
      now,
    );
    this.setStatus(params.projectId, "waiting_approval");
    const row = databaseRow(cachedStatement(this.db, `SELECT * FROM boss_bot_approvals WHERE id = ?`).get(id));
    if (!row) throw new Error("Failed to create approval.");
    return this.#hydrateApproval(row);
  }

  resolveApproval(
    projectId: string,
    approvalId: string,
    decision: "approved" | "rejected",
    resolvedBy?: string | null,
  ): BossBotApproval {
    const now = new Date().toISOString();
    const execStatus: BossBotApprovalExecutionStatus = decision === "rejected" ? "rejected" : "pending";
    const updateResult = cachedStatement(
      this.db,
      `UPDATE boss_bot_approvals
       SET status = ?, execution_status = ?, resolved_by = ?, resolved_at = ?
       WHERE project_id = ? AND id = ? AND status = 'pending'`,
    ).run(decision, execStatus, resolvedBy ?? null, now, projectId, approvalId);
    const row = databaseRow(
      cachedStatement(this.db, `SELECT * FROM boss_bot_approvals WHERE project_id = ? AND id = ?`).get(
        projectId,
        approvalId,
      ),
    );
    if (!row) throw new Error("Approval not found.");
    if (Number(updateResult.changes ?? 0) === 0) {
      throw new Error(`Approval is already ${requiredStringColumn(row, "status")}.`);
    }
    const pending = this.listApprovals(projectId).some((a) => a.status === "pending");
    if (!pending) {
      const cfg = this.ensureForProject(projectId);
      if (cfg.status === "waiting_approval") this.setStatus(projectId, "idle");
    }
    return this.#hydrateApproval(row);
  }

  markApprovalExecution(
    projectId: string,
    approvalId: string,
    outcome: { executionStatus: BossBotApprovalExecutionStatus; executionError?: string | null },
  ): BossBotApproval | null {
    const now = new Date().toISOString();
    cachedStatement(
      this.db,
      `UPDATE boss_bot_approvals
       SET execution_status = ?, execution_error = ?, executed_at = CASE WHEN ? IN ('executed','execution_failed','expired','cancelled') THEN ? ELSE executed_at END
       WHERE project_id = ? AND id = ?`,
    ).run(outcome.executionStatus, outcome.executionError ?? null, outcome.executionStatus, now, projectId, approvalId);
    return this.getApproval(projectId, approvalId);
  }

  expireStaleApprovals(nowMs = Date.now()): number {
    const nowIso = new Date(nowMs).toISOString();
    const res = cachedStatement(
      this.db,
      `UPDATE boss_bot_approvals
       SET execution_status = 'expired', execution_error = 'Approval expired before user action.'
       WHERE status = 'pending' AND execution_status = 'pending' AND expires_at IS NOT NULL AND expires_at < ?`,
    ).run(nowIso);
    return Number(res.changes ?? 0);
  }

  // ── Decision Traces ("Why?") ───────────────────────────────────────────────
  listTraces(projectId: string, limit = 60): BossBotDecisionTrace[] {
    const rows = databaseRows(
      cachedStatement(
        this.db,
        `SELECT * FROM boss_bot_decision_traces WHERE project_id = ? ORDER BY created_at DESC LIMIT ?`,
      ).all(projectId, limit),
    );
    return rows.map((r) => ({
      id: requiredStringColumn(r, "id"),
      projectId: requiredStringColumn(r, "project_id"),
      runId: optionalStringColumn(r, "run_id"),
      kind: requiredStringColumn(r, "kind"),
      title: requiredStringColumn(r, "title"),
      rationale: requiredStringColumn(r, "rationale"),
      evidence: parseStringArray(requiredStringColumn(r, "evidence_json")),
      createdAt: requiredStringColumn(r, "created_at"),
    }));
  }

  addTrace(params: {
    projectId: string;
    runId?: string | null;
    kind: string;
    title: string;
    rationale: string;
    evidence?: string[];
  }): BossBotDecisionTrace {
    const id = `trace-${randomUUID()}`;
    const now = new Date().toISOString();
    const evidence = params.evidence ?? [];
    cachedStatement(
      this.db,
      `INSERT INTO boss_bot_decision_traces (id, project_id, run_id, kind, title, rationale, evidence_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, params.projectId, params.runId ?? null, params.kind, params.title, params.rationale, JSON.stringify(evidence), now);
    return {
      id,
      projectId: params.projectId,
      runId: params.runId ?? null,
      kind: params.kind,
      title: params.title,
      rationale: params.rationale,
      evidence,
      createdAt: now,
    };
  }

  // ── Project Memory (Strictly Project-Scoped) ───────────────────────────────
  listMemory(projectId: string, limit = 80): BossBotMemoryEntry[] {
    const rows = databaseRows(
      cachedStatement(
        this.db,
        `SELECT * FROM boss_bot_memory WHERE project_id = ? ORDER BY created_at DESC LIMIT ?`,
      ).all(projectId, limit),
    );
    return rows.map((r) => ({
      id: requiredStringColumn(r, "id"),
      projectId: requiredStringColumn(r, "project_id"),
      kind: requiredStringColumn(r, "kind") as BossBotMemoryKind,
      title: requiredStringColumn(r, "title"),
      content: requiredStringColumn(r, "content"),
      sourceRef: optionalStringColumn(r, "source_ref"),
      createdAt: requiredStringColumn(r, "created_at"),
    }));
  }

  addMemory(params: {
    projectId: string;
    kind: BossBotMemoryKind;
    title: string;
    content: string;
    sourceRef?: string | null;
  }): BossBotMemoryEntry {
    const id = `mem-${randomUUID()}`;
    const now = new Date().toISOString();
    cachedStatement(
      this.db,
      `INSERT INTO boss_bot_memory (id, project_id, kind, title, content, source_ref, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, params.projectId, params.kind, params.title, params.content, params.sourceRef ?? null, now);
    return {
      id,
      projectId: params.projectId,
      kind: params.kind,
      title: params.title,
      content: params.content,
      sourceRef: params.sourceRef ?? null,
      createdAt: now,
    };
  }

  // ── Project Health ─────────────────────────────────────────────────────────
  saveHealth(report: BossBotHealthReport): BossBotHealthReport {
    cachedStatement(
      this.db,
      `INSERT OR REPLACE INTO boss_bot_health (
        project_id, architecture_health, build_health, test_health,
        security_findings, tech_debt_count, progress_percent,
        overall_score, status, summary, assessed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      report.projectId,
      report.architectureHealth,
      report.buildHealth,
      report.testHealth,
      report.securityFindings,
      report.techDebtCount,
      report.progressPercent,
      report.overallScore,
      report.status,
      report.summary,
      report.assessedAt,
    );
    return report;
  }

  getHealth(projectId: string): BossBotHealthReport | null {
    const row = databaseRow(
      cachedStatement(this.db, `SELECT * FROM boss_bot_health WHERE project_id = ?`).get(projectId),
    );
    if (!row) return null;
    return {
      projectId: requiredStringColumn(row, "project_id"),
      architectureHealth: Number(row.architecture_health),
      buildHealth: Number(row.build_health),
      testHealth: Number(row.test_health),
      securityFindings: Number(row.security_findings),
      techDebtCount: Number(row.tech_debt_count),
      progressPercent: Number(row.progress_percent),
      overallScore: Number(row.overall_score),
      status: requiredStringColumn(row, "status") as BossBotHealthStatus,
      summary: requiredStringColumn(row, "summary"),
      assessedAt: requiredStringColumn(row, "assessed_at"),
    };
  }

  // ── Agent Communication Intelligence ───────────────────────────────────────
  listInsights(projectId: string, limit = 40): BossBotCommunicationInsight[] {
    const rows = databaseRows(
      cachedStatement(
        this.db,
        `SELECT * FROM boss_bot_comm_insights WHERE project_id = ? ORDER BY created_at DESC LIMIT ?`,
      ).all(projectId, limit),
    );
    return rows.map((r) => ({
      id: requiredStringColumn(r, "id"),
      projectId: requiredStringColumn(r, "project_id"),
      channelId: optionalStringColumn(r, "channel_id"),
      kind: requiredStringColumn(r, "kind") as BossBotCommInsightKind,
      title: requiredStringColumn(r, "title"),
      summary: requiredStringColumn(r, "summary"),
      involvedAgents: parseStringArray(requiredStringColumn(r, "involved_agents_json")),
      recommendedAction: requiredStringColumn(r, "recommended_action"),
      resolved: Number(r.resolved) === 1,
      createdAt: requiredStringColumn(r, "created_at"),
    }));
  }

  addInsight(params: {
    projectId: string;
    channelId?: string | null;
    kind: BossBotCommInsightKind;
    title: string;
    summary: string;
    involvedAgents: string[];
    recommendedAction: string;
  }): BossBotCommunicationInsight {
    const id = `ins-${randomUUID()}`;
    const now = new Date().toISOString();
    cachedStatement(
      this.db,
      `INSERT INTO boss_bot_comm_insights (
        id, project_id, channel_id, kind, title, summary,
        involved_agents_json, recommended_action, resolved, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
    ).run(
      id,
      params.projectId,
      params.channelId ?? null,
      params.kind,
      params.title,
      params.summary,
      JSON.stringify(params.involvedAgents),
      params.recommendedAction,
      now,
    );
    return {
      id,
      projectId: params.projectId,
      channelId: params.channelId ?? null,
      kind: params.kind,
      title: params.title,
      summary: params.summary,
      involvedAgents: params.involvedAgents,
      recommendedAction: params.recommendedAction,
      resolved: false,
      createdAt: now,
    };
  }

  // ── Opt-In Cross-Project Learning (Sanitized, Isolated) ────────────────────
  addCrossProjectLesson(params: {
    sourceCategory: BossBotManagedBotType;
    title: string;
    lesson: string;
    tags: string[];
  }): BossBotCrossProjectLesson {
    const id = `lesson-${randomUUID()}`;
    const now = new Date().toISOString();
    const safeTitle = sanitizeLessonText(params.title).slice(0, 200);
    const safeLesson = sanitizeLessonText(params.lesson).slice(0, 2000);
    cachedStatement(
      this.db,
      `INSERT INTO boss_bot_cross_project_lessons (id, source_category, title, lesson, tags_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(id, params.sourceCategory, safeTitle, safeLesson, JSON.stringify(params.tags), now);
    return { id, sourceCategory: params.sourceCategory, title: safeTitle, lesson: safeLesson, tags: params.tags, createdAt: now };
  }

  listCrossProjectLessons(limit = 50): BossBotCrossProjectLesson[] {
    const rows = databaseRows(
      cachedStatement(
        this.db,
        `SELECT * FROM boss_bot_cross_project_lessons ORDER BY created_at DESC LIMIT ?`,
      ).all(limit),
    );
    return rows.map((r) => ({
      id: requiredStringColumn(r, "id"),
      sourceCategory: requiredStringColumn(r, "source_category") as BossBotManagedBotType,
      title: requiredStringColumn(r, "title"),
      lesson: requiredStringColumn(r, "lesson"),
      tags: parseStringArray(requiredStringColumn(r, "tags_json")),
      createdAt: requiredStringColumn(r, "created_at"),
    }));
  }

  // ── Persistent Boss Bot Chat Messages ──────────────────────────────────────
  listMessages(projectId: string, limit = 120): BossBotChatMessage[] {
    const safeLimit = Math.max(1, Math.min(limit, 500));
    const rows = databaseRows(
      cachedStatement(
        this.db,
        `SELECT id, project_id, role, text, steps_json, attachments_json, approval_id, created_at
         FROM (
           SELECT rowid AS _rid, id, project_id, role, text, steps_json, attachments_json, approval_id, created_at
           FROM boss_bot_messages
           WHERE project_id = ?
           ORDER BY created_at DESC, rowid DESC
           LIMIT ?
         )
         ORDER BY created_at ASC, _rid ASC`,
      ).all(projectId, safeLimit),
    );
    return rows.map((row) => ({
      id: requiredStringColumn(row, "id"),
      projectId: requiredStringColumn(row, "project_id"),
      role: requiredStringColumn(row, "role") as BossBotChatMessage["role"],
      text: requiredStringColumn(row, "text"),
      steps: parseJson<BossBotChatStep[]>(requiredStringColumn(row, "steps_json"), []),
      attachments: parseJson<BossBotChatAttachment[]>(requiredStringColumn(row, "attachments_json"), []),
      approvalId: optionalStringColumn(row, "approval_id"),
      createdAt: requiredStringColumn(row, "created_at"),
    }));
  }

  addMessage(params: {
    projectId: string;
    role: BossBotChatMessage["role"];
    text: string;
    steps?: BossBotChatStep[];
    attachments?: BossBotChatAttachment[];
    approvalId?: string | null;
  }): BossBotChatMessage {
    const id = `bbmsg-${randomUUID()}`;
    const now = new Date().toISOString();
    const steps = params.steps ?? [];
    const attachments = params.attachments ?? [];
    cachedStatement(
      this.db,
      `INSERT INTO boss_bot_messages (id, project_id, role, text, steps_json, attachments_json, approval_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      params.projectId,
      params.role,
      params.text,
      JSON.stringify(steps),
      JSON.stringify(attachments),
      params.approvalId ?? null,
      now,
    );
    return {
      id,
      projectId: params.projectId,
      role: params.role,
      text: params.text,
      steps,
      attachments,
      approvalId: params.approvalId ?? null,
      createdAt: now,
    };
  }

  clearMessages(projectId: string): void {
    cachedStatement(this.db, `DELETE FROM boss_bot_messages WHERE project_id = ?`).run(projectId);
  }

  // ── Hydrators ──────────────────────────────────────────────────────────────
  #hydrateMember(row: Record<string, unknown>): BossBotMember {
    return {
      projectId: requiredStringColumn(row, "project_id"),
      agentId: requiredStringColumn(row, "agent_id"),
      name: requiredStringColumn(row, "name"),
      specialty: requiredStringColumn(row, "specialty"),
      botType: requiredStringColumn(row, "bot_type") as BossBotManagedBotType,
      createdBy: requiredStringColumn(row, "created_by") as "user" | "boss-bot",
      enabled: Number(row.enabled) === 1,
      capabilities: parseStringArray(requiredStringColumn(row, "capabilities_json")),
      tools: parseStringArray(requiredStringColumn(row, "tools_json")),
      modelId: optionalStringColumn(row, "model_id"),
      maxCapacity: Number(row.max_capacity ?? 2),
      activeTaskCount: Number(row.active_task_count ?? 0),
      successCount: Number(row.success_count ?? 0),
      failureCount: Number(row.failure_count ?? 0),
      lastActiveAt: optionalStringColumn(row, "last_active_at"),
      createdAt: requiredStringColumn(row, "created_at"),
    };
  }

  #hydrateRun(row: Record<string, unknown>): BossBotRunRecord {
    return {
      id: requiredStringColumn(row, "id"),
      projectId: requiredStringColumn(row, "project_id"),
      objective: requiredStringColumn(row, "objective"),
      planSummary: requiredStringColumn(row, "plan_summary"),
      status: requiredStringColumn(row, "status") as BossBotRunStatus,
      agentsInvolved: parseStringArray(requiredStringColumn(row, "agents_involved_json")),
      decisionsMade: parseStringArray(requiredStringColumn(row, "decisions_made_json")),
      filesChanged: parseStringArray(requiredStringColumn(row, "files_changed_json")),
      verificationResults: parseStringArray(requiredStringColumn(row, "verification_results_json")),
      tokensUsed: Number(row.tokens_used ?? 0),
      outcomeSummary: optionalStringColumn(row, "outcome_summary"),
      provenance: optionalStringColumn(row, "provenance"),
      startedAt: requiredStringColumn(row, "started_at"),
      endedAt: optionalStringColumn(row, "ended_at"),
    };
  }

  #hydrateTask(row: Record<string, unknown>): BossBotTask {
    const vp = row.verification_passed;
    return {
      id: requiredStringColumn(row, "id"),
      projectId: requiredStringColumn(row, "project_id"),
      runId: optionalStringColumn(row, "run_id"),
      parentTaskId: optionalStringColumn(row, "parent_task_id"),
      title: requiredStringColumn(row, "title"),
      description: requiredStringColumn(row, "description"),
      acceptanceCriteria: parseStringArray(requiredStringColumn(row, "acceptance_criteria_json")),
      requiredBotType: requiredStringColumn(row, "required_bot_type") as BossBotManagedBotType,
      requiredCapabilities: parseStringArray(requiredStringColumn(row, "required_capabilities_json")),
      requiredTools: parseStringArray(requiredStringColumn(row, "required_tools_json")),
      dependsOn: parseStringArray(requiredStringColumn(row, "depends_on_json")),
      parallelGroup: optionalStringColumn(row, "parallel_group"),
      state: requiredStringColumn(row, "state") as BossBotTaskState,
      assignedBotId: optionalStringColumn(row, "assigned_bot_id"),
      allowSubagents: Number(row.allow_subagents) === 1,
      worktreePath: optionalStringColumn(row, "worktree_path"),
      projectTaskId: optionalStringColumn(row, "project_task_id"),
      idempotencyKey: optionalStringColumn(row, "idempotency_key"),
      executionId: optionalStringColumn(row, "execution_id"),
      createdBy: requiredStringColumn(row, "created_by") as "boss-bot" | "user",
      performedByBoss: Number(row.performed_by_boss) === 1,
      retryCount: Number(row.retry_count ?? 0),
      tokensUsed: Number(row.tokens_used ?? 0),
      error: optionalStringColumn(row, "error"),
      verificationRunId: optionalStringColumn(row, "verification_run_id"),
      verificationPassed: vp === null || vp === undefined ? null : Number(vp) === 1,
      verificationSummary: optionalStringColumn(row, "verification_summary"),
      negotiation: parseJson<BossBotNegotiationResult | null>(optionalStringColumn(row, "negotiation_json"), null),
      recovery: parseJson<BossBotRecoveryAnalysis | null>(optionalStringColumn(row, "recovery_json"), null),
      lastHeartbeatAt: optionalStringColumn(row, "last_heartbeat_at"),
      timeoutAt: optionalStringColumn(row, "timeout_at"),
      createdAt: requiredStringColumn(row, "created_at"),
      updatedAt: requiredStringColumn(row, "updated_at"),
    };
  }

  #hydrateApproval(row: Record<string, unknown>): BossBotApproval {
    const status = requiredStringColumn(row, "status") as BossBotApprovalStatus;
    const rawExec = optionalStringColumn(row, "execution_status");
    const executionStatus = (rawExec ??
      (status === "approved" ? "executed" : status === "rejected" ? "rejected" : "pending")) as BossBotApprovalExecutionStatus;
    return {
      id: requiredStringColumn(row, "id"),
      projectId: requiredStringColumn(row, "project_id"),
      runId: optionalStringColumn(row, "run_id"),
      actionKind: requiredStringColumn(row, "action_kind") as BossBotActionKind,
      title: requiredStringColumn(row, "title"),
      summary: requiredStringColumn(row, "summary"),
      targetRef: optionalStringColumn(row, "target_ref"),
      payloadJson: requiredStringColumn(row, "payload_json"),
      status,
      executionStatus,
      executionError: optionalStringColumn(row, "execution_error"),
      executedAt: optionalStringColumn(row, "executed_at"),
      expiresAt: optionalStringColumn(row, "expires_at"),
      targetFingerprint: optionalStringColumn(row, "target_fingerprint"),
      consequences: optionalStringColumn(row, "consequences") ?? "",
      resolvedBy: optionalStringColumn(row, "resolved_by"),
      rationale: requiredStringColumn(row, "rationale"),
      requestedAt: requiredStringColumn(row, "requested_at"),
      resolvedAt: optionalStringColumn(row, "resolved_at"),
    };
  }
}
