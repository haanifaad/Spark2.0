import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  BOSS_BOT_MANAGED_BOT_TYPES,
  BOSS_BOT_SAFETY_MATRIX,
  type AnalyzeBossBotMessagesInput,
  type AssignBossBotTaskInput,
  type BossBotActionEvaluation,
  type BossBotApproval,
  type BossBotChatAttachment,
  type BossBotChatStep,
  type BossBotCommunicationInsight,
  type BossBotConfig,
  type BossBotCrossProjectLesson,
  type BossBotDashboardSnapshot,
  type BossBotDecisionTrace,
  type BossBotHealthReport,
  type BossBotMember,
  type BossBotMemoryEntry,
  type BossBotRealAgentSummary,
  type BossBotRealChannelSummary,
  type BossBotSupervisionAlert,
  type BossBotSupervisionReport,
  type BossBotTask,
  type CancelBossBotTaskInput,
  type CreateBossBotTaskInput,
  type CreateRealProjectAgentInput,
  type CreateRealProjectChannelInput,
  type CreateSpecialistBotInput,
  type CreateSpecialistBotResult,
  type DelegateToRealAgentInput,
  type DelegateToRealAgentResult,
  type EnrollBossBotMemberInput,
  type EvaluateBossBotActionInput,
  type ExportBossBotLessonInput,
  type PlanBossBotObjectiveInput,
  type PlanBossBotObjectiveResult,
  type ResolveBossBotApprovalInput,
  type SendBossBotMessageInput,
  type SendBossBotMessageResult,
  type SetBossBotMemberEnabledInput,
  type SetBossBotMemberEnabledResult,
  type TransitionBossBotTaskInput,
  type UpdateBossBotConfigInput,
  type VerifyBossBotTaskInput,
  type VerifyBossBotTaskResult,
} from "@spark/contracts/ipc-boss-bot";
import {
  analyzeAgentCommunications,
  assessProjectHealth,
  decomposeObjective,
  diagnoseTaskFailure,
  findReusableSpecialistBot,
} from "./boss-bot-intelligence";
import { evaluateBossBotAction, negotiateTaskAssignment } from "./boss-bot-policy";
import {
  type BossBotRuntimeBridge,
  formatDirectoryScanReply,
  inferBotType,
  inspectProjectDirectories,
  parseCreateBotCommand,
  parseCreateChannelCommand,
  parseDelegateCommand,
  runProjectXRayAndFormat,
  runRealVerificationForChat,
} from "./boss-bot-executor";
import {
  type BossBotLlmAction,
  type BossBotLlmBridge,
  type BossBotLlmEnvelope,
  applyProjectPermissionChange,
  buildBossBotCommAnalysisPrompt,
  buildBossBotFollowUpPrompt,
  buildBossBotOrchestrationPrompt,
  buildBossBotPlanPrompt,
  computeDeleteTargetBinding,
  computeWorktreeMergeBinding,
  parseBossBotCommInsights,
  parseBossBotLlmEnvelope,
  parseBossBotPlanDrafts,
  safeDeleteProjectFile,
  sha256Hex,
} from "./boss-bot-llm";
import { BOSS_BOT_READ_TOOLS, executeReadTool } from "./boss-bot-tools";
import type { ProjectFilesystemService } from "./project-filesystem-service";
import type { ProjectPlatformStore } from "./project-platform-store";
import { withTransaction } from "../database/sqlite-transaction";
import { BossBotStore } from "./boss-bot-store";
import { type IndependentVerificationDeps, verifyTaskIndependently } from "./boss-bot-verification";
import type { ProjectIntelligenceStore } from "./project-intelligence-store";
import type { ProjectStore } from "./project-store";
import { mergeProjectWorktree } from "./project-worktree-manager";

const MAX_ORCHESTRATION_STEPS = 4;

export interface BossBotServiceOptions {
  db: DatabaseSync;
  projects: ProjectStore;
  intel: ProjectIntelligenceStore;
  platform?: ProjectPlatformStore;
  fs?: ProjectFilesystemService;
  verificationDeps?: Partial<IndependentVerificationDeps>;
  /** Explicit test-only opt-in for deterministic regex command handling when no LLM bridge is attached. */
  allowOfflineCommands?: boolean;
}

/**
 * Boss Bot Orchestrator Service — distinct from ordinary Spark bots.
 * Manages project-scoped orchestration, dynamic bot specialization, task
 * negotiation, live supervision, recovery intelligence, independent verification,
 * project health, memory, execution history, and executive human controls.
 */
export class BossBotService {
  readonly store: BossBotStore;
  private readonly db: DatabaseSync;
  private readonly projects: ProjectStore;
  private readonly intel: ProjectIntelligenceStore;
  private readonly platform: ProjectPlatformStore | null;
  private readonly fs: ProjectFilesystemService | null;
  private readonly verificationDeps: IndependentVerificationDeps;
  private readonly allowOfflineCommands: boolean;
  private runtimeBridge: BossBotRuntimeBridge | null = null;
  private llmBridge: BossBotLlmBridge | null = null;

  constructor(options: BossBotServiceOptions) {
    this.db = options.db;
    this.store = new BossBotStore(options.db);
    this.projects = options.projects;
    this.intel = options.intel;
    this.platform = options.platform ?? null;
    this.fs = options.fs ?? null;
    this.allowOfflineCommands = options.allowOfflineCommands === true;
    this.verificationDeps = {
      intel: options.intel,
      ...options.verificationDeps,
    };
  }

  backfillAllProjects(): number {
    return this.store.backfillAllProjects();
  }

  /**
   * Idempotently links pre-hardening `boss_bot_tasks` rows that were created
   * before `project_task_id` synchronization existed, so Project Overview and
   * Tasks show accurate real counts without duplicating existing tasks.
   */
  syncUnlinkedTasks(): number {
    return withTransaction(this.db, () => {
      let linked = 0;
      const projects = this.projects.list({ includeArchived: true });
      const statusMap: Record<BossBotTask["state"], "todo" | "in_progress" | "review" | "done" | "blocked"> = {
        queued: "todo",
        assigned: "todo",
        paused: "todo",
        running: "in_progress",
        retrying: "in_progress",
        review: "review",
        completed: "done",
        failed: "blocked",
        cancelled: "blocked",
      };
      for (const project of projects) {
        const unlinked = this.store.listTasks(project.id).filter((t) => !t.projectTaskId);
        if (unlinked.length === 0) continue;
        const existingByTitle = new Map(
          this.intel.listTasks(project.id).map((pt) => [pt.title.trim().toLowerCase(), pt]),
        );
        for (const task of unlinked) {
          const key = task.title.trim().toLowerCase();
          let projectTask = existingByTitle.get(key);
          if (!projectTask) {
            projectTask = this.intel.createTask({
              projectId: project.id,
              title: task.title,
              description: task.description,
              priority: task.dependsOn.length === 0 ? "high" : "medium",
              dependsOn: [],
              dueAt: null,
            });
            existingByTitle.set(key, projectTask);
          }
          const targetStatus = statusMap[task.state];
          if (projectTask.status !== targetStatus) {
            this.intel.updateTask({
              projectId: project.id,
              taskId: projectTask.id,
              status: targetStatus,
              ...(task.verificationPassed === true
                ? { verificationStatus: "passed" as const }
                : task.verificationPassed === false
                  ? { verificationStatus: "failed" as const }
                  : {}),
            });
          }
          this.store.linkTaskMetadata(project.id, task.id, { projectTaskId: projectTask.id });
          linked += 1;
        }
      }
      return linked;
    });
  }

  /**
   * Reconciles interrupted Boss Bot state after a crash or app restart.
   * Marks stale 'running' tasks/runs honestly as 'paused' without re-submitting work,
   * and expires overdue pending approvals.
   */
  reconcileInterruptedState(nowMs = Date.now()): {
    pausedTasks: number;
    pausedRuns: number;
    expiredApprovals: number;
  } {
    return withTransaction(this.db, () => {
      const expiredApprovals = this.store.expireStaleApprovals(nowMs);
      let pausedTasks = 0;
      let pausedRuns = 0;
      const projects = this.projects.list({ includeArchived: true });
      const nowIso = new Date(nowMs).toISOString();
      for (const project of projects) {
        const runningTasks = this.store.listTasks(project.id).filter((t) => t.state === "running");
        for (const task of runningTasks) {
          const updated = this.store.transitionTask({
            projectId: project.id,
            taskId: task.id,
            nextState: "paused",
            error: "Interrupted by SPARK restart — inspect workspace state before resuming.",
          });
          this.#syncLinkedProjectTask(project.id, updated);
          pausedTasks += 1;
        }
        const runningRuns = this.store.listRuns(project.id, 100).filter((r) => r.status === "running");
        for (const run of runningRuns) {
          this.store.updateRun(run.id, {
            status: "paused",
            outcomeSummary: "Interrupted by SPARK restart — review tasks before resuming.",
            endedAt: nowIso,
          });
          pausedRuns += 1;
        }
        if (runningTasks.length > 0 || runningRuns.length > 0) {
          const cfg = this.store.getConfig(project.id);
          if (cfg && (cfg.status === "orchestrating" || cfg.status === "planning")) {
            this.store.setStatus(project.id, "paused");
          }
          this.store.addTrace({
            projectId: project.id,
            kind: "recovery.restart_reconcile",
            title: `Reconciled ${runningTasks.length} task(s) and ${runningRuns.length} run(s) after restart`,
            rationale: "Marked interrupted work paused so nothing claims completion or double-submits after a restart.",
            evidence: [`pausedTasks=${runningTasks.length}`, `pausedRuns=${runningRuns.length}`],
          });
          this.intel.appendEvent({
            projectId: project.id,
            kind: "boss_bot.restart_reconciled",
            summary: `Reconciled ${runningTasks.length} interrupted task(s) and ${runningRuns.length} run(s) after restart.`,
          });
        }
      }
      return { pausedTasks, pausedRuns, expiredApprovals };
    });
  }

  #syncLinkedProjectTask(projectId: string, task: BossBotTask): void {
    if (!task.projectTaskId) return;
    const statusMap: Record<BossBotTask["state"], "todo" | "in_progress" | "review" | "done" | "blocked"> = {
      queued: "todo",
      assigned: "todo",
      paused: "todo",
      running: "in_progress",
      retrying: "in_progress",
      review: "review",
      completed: "done",
      failed: "blocked",
      cancelled: "blocked",
    };
    const verificationStatus =
      task.verificationPassed === true ? "passed" : task.verificationPassed === false ? "failed" : undefined;
    try {
      this.intel.updateTask({
        projectId,
        taskId: task.projectTaskId,
        status: statusMap[task.state],
        ...(verificationStatus ? { verificationStatus } : {}),
      });
    } catch {
      // Linked project task may have been manually deleted in Projects tab.
    }
  }

  /** Attaches the live AgentService/ChannelService bridge for real bots, channels, and delegation. */
  setRuntimeBridge(bridge: BossBotRuntimeBridge): void {
    this.runtimeBridge = bridge;
  }

  /** Attaches SPARK's existing AI provider infrastructure for LLM-driven orchestration. */
  setLlmBridge(bridge: BossBotLlmBridge): void {
    this.llmBridge = bridge;
  }

  /** Idempotently provisions 1 Boss Bot per Project. */
  ensureForProject(projectId: string): BossBotConfig {
    const project = this.projects.get(projectId);
    if (!project) throw new Error("Project not found.");
    const existed = this.store.getConfig(projectId) !== null;
    const config = this.store.ensureForProject(projectId);
    if (!existed) {
      this.intel.appendEvent({
        projectId,
        kind: "boss_bot.provisioned",
        summary: `Pre-created singleton Boss Bot (Master) for project "${project.name}".`,
      });
      this.store.addTrace({
        projectId,
        kind: "provision",
        title: "Boss Bot initialized",
        rationale: "Every SPARK project automatically receives 1 singleton Boss Bot with its own separate permission preset.",
        evidence: [`preset=${config.permissionPreset}`, `maxConcurrentAgents=${config.limits.maxConcurrentAgents}`],
      });
    }
    return config;
  }

  getDashboard(projectId: string): BossBotDashboardSnapshot {
    const config = this.ensureForProject(projectId);
    const health = this.store.getHealth(projectId) ?? this.refreshHealth(projectId);
    const realAgents = this.runtimeBridge ? this.runtimeBridge.listRealAgents() : [];
    const realChannels = this.runtimeBridge ? this.runtimeBridge.listRealChannels() : [];
    return {
      config,
      bots: this.store.listBots(projectId),
      tasks: this.store.listTasks(projectId),
      approvals: this.store.listApprovals(projectId),
      runs: this.store.listRuns(projectId),
      health,
      memory: this.store.listMemory(projectId),
      traces: this.store.listTraces(projectId),
      insights: this.store.listInsights(projectId),
      lessons: config.allowCrossProjectLearning ? this.store.listCrossProjectLessons() : [],
      messages: this.store.listMessages(projectId),
      realAgents,
      realChannels,
      safetyMatrix: BOSS_BOT_SAFETY_MATRIX,
    };
  }

  updateConfig(input: UpdateBossBotConfigInput): BossBotConfig {
    this.ensureForProject(input.projectId);
    const updated = this.store.updateConfig(input);
    this.intel.appendEvent({
      projectId: input.projectId,
      kind: "boss_bot.config_updated",
      summary: `Updated Boss Bot config (preset=${updated.permissionPreset}, autoCreateBots=${updated.autoCreateBots}, crossProjectLearning=${updated.allowCrossProjectLearning}).`,
    });
    return updated;
  }

  evaluateAction(input: EvaluateBossBotActionInput): BossBotActionEvaluation {
    const config = this.ensureForProject(input.projectId);
    return evaluateBossBotAction({
      config,
      actionKind: input.actionKind,
      targetPath: input.targetPath,
    });
  }

  listBots(projectId: string): BossBotMember[] {
    this.ensureForProject(projectId);
    return this.store.listBots(projectId);
  }

  enrollBot(input: EnrollBossBotMemberInput): BossBotMember {
    this.ensureForProject(input.projectId);
    const bot = this.store.upsertBot({
      projectId: input.projectId,
      agentId: input.agentId,
      name: input.name,
      specialty: input.specialty,
      botType: input.botType ?? "general",
      createdBy: input.createdBy ?? "user",
      capabilities: input.capabilities ?? [],
      tools: input.tools ?? [],
      modelId: input.modelId ?? null,
      maxCapacity: input.maxCapacity ?? 2,
    });
    this.store.addMemory({
      projectId: input.projectId,
      kind: "capability",
      title: `Enrolled bot: ${bot.name}`,
      content: `${bot.botType} (${bot.createdBy}) — ${bot.specialty}. Tools: ${bot.tools.join(", ") || "default"}.`,
      sourceRef: bot.agentId,
    });
    this.intel.appendEvent({
      projectId: input.projectId,
      agentId: bot.agentId,
      kind: "boss_bot.bot_enrolled",
      summary: `Enrolled ${bot.createdBy} bot "${bot.name}" (${bot.botType}).`,
    });
    return bot;
  }

  /**
   * Dynamic Agent Specialization: reuses an existing capable bot first unless
   * `forceNew` is set. Honors the Boss Bot safety rule for `create_bot`.
   */
  createSpecialistBot(input: CreateSpecialistBotInput): CreateSpecialistBotResult {
    const config = this.ensureForProject(input.projectId);
    const existingBots = this.store.listBots(input.projectId);
    const botType = input.botType ?? "coding";
    const capabilities = input.capabilities ?? [];

    if (!input.forceNew) {
      const reusable = findReusableSpecialistBot(existingBots, botType, capabilities, input.specialty);
      if (reusable) {
        this.store.addTrace({
          projectId: input.projectId,
          kind: "specialization.reuse",
          title: `Reused existing bot "${reusable.name}"`,
          rationale: `Avoided creating duplicate "${input.name}" because "${reusable.name}" already covers the required specialty.`,
          evidence: [`botType=${reusable.botType}`, `capabilities=${reusable.capabilities.join(",")}`],
        });
        return {
          bot: reusable,
          reused: true,
          approvalRequired: null,
          reason: `Reused existing capable bot "${reusable.name}".`,
        };
      }
    }

    const evaluation = evaluateBossBotAction({ config, actionKind: "create_bot" });
    if (evaluation.decision === "deny") {
      return { bot: null, reused: false, approvalRequired: null, reason: evaluation.reason };
    }
    if (evaluation.decision === "ask") {
      const approval = this.store.createApproval({
        projectId: input.projectId,
        actionKind: "create_bot",
        title: `Create specialist bot "${input.name}"?`,
        summary: `Boss Bot wants to create a ${botType} bot (${input.specialty}).`,
        targetRef: input.name,
        payloadJson: JSON.stringify(input),
        rationale: evaluation.reason,
      });
      return { bot: null, reused: false, approvalRequired: approval, reason: evaluation.reason };
    }

    const agentId = `bot-${randomUUID().slice(0, 8)}`;
    const created = this.store.upsertBot({
      projectId: input.projectId,
      agentId,
      name: input.name,
      specialty: input.specialty,
      botType,
      createdBy: "boss-bot",
      capabilities,
      tools: input.tools ?? ["read", "edit", "command"],
      modelId: input.modelId ?? config.limits.preferredModel,
      maxCapacity: input.maxCapacity ?? 2,
    });
    this.store.addTrace({
      projectId: input.projectId,
      kind: "specialization.create",
      title: `Created specialist bot "${created.name}"`,
      rationale: `No existing enabled bot covered "${input.specialty}" (${botType}).`,
      evidence: [`agentId=${created.agentId}`, `capabilities=${created.capabilities.join(",")}`],
    });
    this.store.addMemory({
      projectId: input.projectId,
      kind: "capability",
      title: `Boss-created bot: ${created.name}`,
      content: `${created.botType} — ${created.specialty}.`,
      sourceRef: created.agentId,
    });
    this.intel.appendEvent({
      projectId: input.projectId,
      agentId: created.agentId,
      kind: "boss_bot.bot_created",
      summary: `Boss Bot created specialist "${created.name}" (${created.botType}).`,
    });
    return { bot: created, reused: false, approvalRequired: null, reason: `Created specialist bot "${created.name}".` };
  }

  /**
   * Enables or disables a bot. Disabling a *user-created* bot always requires
   * explicit user approval (non-overridable safety matrix, even in Turbo).
   */
  setBotEnabled(input: SetBossBotMemberEnabledInput): SetBossBotMemberEnabledResult {
    const config = this.ensureForProject(input.projectId);
    const bot = this.store.getBot(input.projectId, input.agentId);
    if (!bot) throw new Error("Bot not found in project.");

    if (!input.enabled && bot.createdBy === "user") {
      const evaluation = evaluateBossBotAction({ config, actionKind: "disable_user_bot" });
      const approval = this.store.createApproval({
        projectId: input.projectId,
        actionKind: "disable_user_bot",
        title: `Disable user-created bot "${bot.name}"?`,
        summary: input.reason ?? `Boss Bot requested to disable "${bot.name}".`,
        targetRef: bot.agentId,
        payloadJson: JSON.stringify({ agentId: bot.agentId, enabled: false }),
        rationale: evaluation.reason,
      });
      return { bot: null, approvalRequired: approval, reason: evaluation.reason };
    }

    const updated = this.store.setBotEnabled(input.projectId, input.agentId, input.enabled);
    this.store.addTrace({
      projectId: input.projectId,
      kind: input.enabled ? "bot.enabled" : "bot.disabled",
      title: `${input.enabled ? "Enabled" : "Disabled"} bot "${updated.name}"`,
      rationale: input.reason ?? `Status toggled by Boss Bot control.`,
      evidence: [`createdBy=${updated.createdBy}`, `agentId=${updated.agentId}`],
    });
    this.intel.appendEvent({
      projectId: input.projectId,
      agentId: updated.agentId,
      kind: input.enabled ? "boss_bot.bot_enabled" : "boss_bot.bot_disabled",
      summary: `${input.enabled ? "Enabled" : "Disabled"} bot "${updated.name}".`,
    });
    return { bot: updated, approvalRequired: null, reason: `Bot "${updated.name}" ${input.enabled ? "enabled" : "disabled"}.` };
  }

  /**
   * Intelligent Task Decomposition + Dynamic Specialization + Task Negotiation:
   * Analyses project X-Ray, decisions, and memory; builds a dependency DAG;
   * reuses or creates specialist bots; and creates an Execution History run.
   */
  planObjective(input: PlanBossBotObjectiveInput): PlanBossBotObjectiveResult {
    const project = this.projects.get(input.projectId);
    if (!project) throw new Error("Project not found.");
    const config = this.ensureForProject(input.projectId);
    const xray = this.intel.getLatestXRaySummary(input.projectId);
    const decisions = this.intel.listDecisions(input.projectId);
    const allowSubagents = input.allowSubagents === true;
    const autoCreate = input.autoCreateMissingBots ?? config.autoCreateBots;

    const drafts = decomposeObjective({ objective: input.objective, xray, decisions, allowSubagents });
    return this.#persistPlannedDrafts(input, project, config, xray, allowSubagents, autoCreate, drafts, "heuristic-fallback");
  }

  /**
   * LLM-driven objective planning using SPARK's configured AI provider infrastructure.
   * Always surfaces explicit provenance and fallbackReason if the provider fails or
   * returns invalid JSON — never pretends a static template is LLM reasoning.
   */
  async planObjectiveWithLlm(input: PlanBossBotObjectiveInput): Promise<PlanBossBotObjectiveResult> {
    const project = this.projects.get(input.projectId);
    if (!project) throw new Error("Project not found.");
    const config = this.ensureForProject(input.projectId);
    const xray = this.intel.getLatestXRaySummary(input.projectId);
    const decisions = this.intel.listDecisions(input.projectId);
    const allowSubagents = input.allowSubagents === true;
    const autoCreate = input.autoCreateMissingBots ?? config.autoCreateBots;
    let fallbackReason: string | null = null;

    if (this.llmBridge) {
      try {
        const prompt = buildBossBotPlanPrompt({
          objective: input.objective,
          xray,
          decisions,
          availableAgents: this.runtimeBridge ? this.runtimeBridge.listRealAgents() : [],
          allowSubagents,
        });
        const res = await this.llmBridge.generateJson({
          prompt,
          preferredModel: config.limits.preferredModel,
        });
        const llmDrafts = parseBossBotPlanDrafts(res.json, allowSubagents);
        if (llmDrafts.length > 0) {
          const provenance = `llm:${res.provider}:${res.model}`;
          const built = this.#persistPlannedDrafts(
            input,
            project,
            config,
            xray,
            allowSubagents,
            autoCreate,
            llmDrafts,
            provenance,
          );
          return { ...built, provenance, fallbackReason: null };
        }
        fallbackReason = `Provider ${res.provider}:${res.model} returned no valid tasks.`;
      } catch (err) {
        fallbackReason = err instanceof Error ? err.message : String(err);
      }
      this.store.addTrace({
        projectId: input.projectId,
        kind: "decomposition.llm_fallback",
        title: "LLM planning unavailable; used deterministic fallback template",
        rationale: fallbackReason,
        evidence: [`objective=${input.objective.slice(0, 80)}`, `provenance=heuristic-fallback`],
      });
    } else {
      fallbackReason = "No AI provider bridge configured.";
    }

    const drafts = decomposeObjective({ objective: input.objective, xray, decisions, allowSubagents });
    const built = this.#persistPlannedDrafts(
      input,
      project,
      config,
      xray,
      allowSubagents,
      autoCreate,
      drafts,
      "heuristic-fallback",
    );
    return { ...built, provenance: "heuristic-fallback", fallbackReason };
  }

  #persistPlannedDrafts(
    input: PlanBossBotObjectiveInput,
    project: NonNullable<ReturnType<ProjectStore["get"]>>,
    config: BossBotConfig,
    xray: ReturnType<ProjectIntelligenceStore["getLatestXRaySummary"]>,
    allowSubagents: boolean,
    autoCreate: boolean,
    drafts: ReturnType<typeof decomposeObjective>,
    source: string,
  ): PlanBossBotObjectiveResult {
    return withTransaction(this.db, () => {
      const run = this.store.createRun({
        projectId: input.projectId,
        objective: input.objective,
        planSummary: `Decomposed into ${drafts.length} task(s) across ${new Set(drafts.map((d) => d.specialistName)).size} specialist role(s) [${source}].`,
        status: "running",
        provenance: source,
      });

      this.store.setStatus(input.projectId, "orchestrating");
      this.store.addMemory({
        projectId: input.projectId,
        kind: "objective",
        title: input.objective.slice(0, 120),
        content: input.objective,
        sourceRef: run.id,
      });

      const createdTasks: BossBotTask[] = [];
      const createdBots: BossBotMember[] = [];
      const approvalsCreated: BossBotApproval[] = [];
      const traces: BossBotDecisionTrace[] = [];
      const involvedAgents = new Set<string>();

      for (const draft of drafts) {
        const dependsOn = draft.dependsOnIndex
          .map((idx) => createdTasks[idx]?.id)
          .filter((id): id is string => Boolean(id));

        // Sync planned tasks into ProjectIntelligenceStore AND link via projectTaskId.
        const projectTask = this.intel.createTask({
          projectId: input.projectId,
          title: draft.title,
          description: draft.description,
          priority: dependsOn.length === 0 ? "high" : "medium",
          dependsOn: draft.dependsOnIndex
            .map((idx) => createdTasks[idx]?.projectTaskId)
            .filter((id): id is string => Boolean(id)),
          dueAt: null,
        });

        let task = this.store.createTask({
          projectId: input.projectId,
          runId: run.id,
          title: draft.title,
          description: draft.description,
          acceptanceCriteria: draft.acceptanceCriteria,
          requiredBotType: draft.requiredBotType,
          requiredCapabilities: draft.requiredCapabilities,
          requiredTools: draft.requiredTools,
          dependsOn,
          parallelGroup: draft.parallelGroup,
          allowSubagents: draft.suggestSubagents,
          projectTaskId: projectTask.id,
          createdBy: "boss-bot",
        });

        const currentBots = this.store.listBots(input.projectId);
        let candidate = findReusableSpecialistBot(
          currentBots,
          draft.requiredBotType,
          draft.requiredCapabilities,
          draft.specialistSpecialty,
        );

        if (!candidate && autoCreate) {
          const specRes = this.createSpecialistBot({
            projectId: input.projectId,
            name: draft.specialistName,
            specialty: draft.specialistSpecialty,
            botType: draft.requiredBotType,
            capabilities: draft.requiredCapabilities,
            tools: draft.requiredTools,
          });
          if (specRes.bot && !specRes.reused) createdBots.push(specRes.bot);
          if (specRes.approvalRequired) approvalsCreated.push(specRes.approvalRequired);
          candidate = specRes.bot;
        }

        if (candidate && dependsOn.length === 0) {
          const activeBotCount = this.store.listBots(input.projectId).filter((b) => b.activeTaskCount > 0).length;
          const negotiation = negotiateTaskAssignment({
            task,
            bot: candidate,
            limits: config.limits,
            project,
            activeBotCount,
          });
          if (negotiation.accepted) {
            task = this.store.assignTask({
              projectId: input.projectId,
              taskId: task.id,
              botId: candidate.agentId,
              negotiation,
              allowSubagents: draft.suggestSubagents,
              timeoutMinutes: config.limits.taskTimeoutMinutes,
            });
            involvedAgents.add(candidate.name);
          }
        }

        createdTasks.push(task);
      }

      const planTrace = this.store.addTrace({
        projectId: input.projectId,
        runId: run.id,
        kind: "decomposition",
        title: `Planned "${input.objective.slice(0, 72)}"`,
        rationale: `Created ${createdTasks.length} dependency-aware tasks (${source}); subagents optional (allowSubagents=${allowSubagents}).`,
        evidence: [
          `source=${source}`,
          `tasks=${createdTasks.length}`,
          `newBots=${createdBots.length}`,
          `pendingApprovals=${approvalsCreated.length}`,
          ...(xray ? [`xrayFiles=${xray.fileCount}`] : []),
        ],
      });
      traces.push(planTrace);

      this.store.updateRun(run.id, {
        agentsInvolved: [...involvedAgents],
        decisionsMade: [planTrace.title],
      });
      this.intel.appendEvent({
        projectId: input.projectId,
        kind: "boss_bot.objective_planned",
        summary: `Boss Bot decomposed objective into ${createdTasks.length} task(s) (${createdBots.length} new specialist bot(s), ${source}).`,
      });
      this.refreshHealth(input.projectId);

      const updatedRun = this.store.listRuns(input.projectId, 10).find((r) => r.id === run.id) ?? run;
      return { run: updatedRun, tasks: createdTasks, createdBots, approvalsCreated, traces };
    });
  }

  createTask(input: CreateBossBotTaskInput): BossBotTask {
    this.ensureForProject(input.projectId);
    const task = this.store.createTask(input);
    this.intel.appendEvent({
      projectId: input.projectId,
      kind: "boss_bot.task_created",
      summary: `Created task "${task.title}" (${task.state}).`,
    });
    return task;
  }

  assignTask(input: AssignBossBotTaskInput): BossBotTask {
    const project = this.projects.get(input.projectId);
    if (!project) throw new Error("Project not found.");
    const config = this.ensureForProject(input.projectId);
    const task = this.store.getTask(input.projectId, input.taskId);
    if (!task) throw new Error("Task not found.");
    const bot = this.store.getBot(input.projectId, input.botId);
    if (!bot) throw new Error("Target bot is not enrolled in this project.");

    const activeBotCount = this.store.listBots(input.projectId).filter((b) => b.activeTaskCount > 0).length;
    const negotiation = negotiateTaskAssignment({
      task,
      bot,
      limits: config.limits,
      project,
      activeBotCount,
    });

    if (!negotiation.accepted && !input.override) {
      throw new Error(`Task negotiation rejected "${bot.name}": ${negotiation.reasons.join(" ")}`);
    }

    const updated = this.store.assignTask({
      projectId: input.projectId,
      taskId: input.taskId,
      botId: input.botId,
      negotiation: input.override
        ? { ...negotiation, accepted: true, reasons: [...negotiation.reasons, "User override applied."] }
        : negotiation,
      allowSubagents: input.allowSubagents,
      timeoutMinutes: config.limits.taskTimeoutMinutes,
    });
    this.store.addTrace({
      projectId: input.projectId,
      runId: updated.runId,
      kind: input.override ? "assignment.override" : "assignment",
      title: `Assigned "${updated.title}" → ${bot.name}`,
      rationale: input.reason ?? negotiation.reasons.join(" "),
      evidence: [`score=${negotiation.score}`, `allowSubagents=${updated.allowSubagents}`],
    });
    return updated;
  }

  transitionTask(input: TransitionBossBotTaskInput): BossBotTask {
    const config = this.ensureForProject(input.projectId);
    const current = this.store.getTask(input.projectId, input.taskId);
    if (!current) throw new Error("Task not found.");

    let recovery = current.recovery;
    if (input.nextState === "failed") {
      const assignedBot = current.assignedBotId ? this.store.getBot(input.projectId, current.assignedBotId) : null;
      recovery = diagnoseTaskFailure({
        task: current,
        error: input.error ?? "Task failed without explicit error message.",
        maxAutoRetries: config.limits.maxAutoRetries,
        assignedBot,
      });
      this.store.addMemory({
        projectId: input.projectId,
        kind: "failure",
        title: `Task failed: ${current.title}`,
        content: `${recovery.cause}: ${recovery.summary} (${input.error ?? "no details"})`,
        sourceRef: current.id,
      });
      this.store.addTrace({
        projectId: input.projectId,
        runId: current.runId,
        kind: "recovery.diagnosis",
        title: `Failure diagnosed (${recovery.cause} → ${recovery.recommendedAction})`,
        rationale: recovery.summary,
        evidence: recovery.evidence,
      });
    }

    const updated = this.store.transitionTask({
      projectId: input.projectId,
      taskId: input.taskId,
      nextState: input.nextState,
      error: input.error,
      tokensUsed: input.tokensUsed,
      recovery,
      incrementRetry: input.nextState === "retrying",
    });

    this.#syncLinkedProjectTask(input.projectId, updated);
    this.intel.appendEvent({
      projectId: input.projectId,
      kind: "boss_bot.task_transition",
      summary: `Task "${updated.title}": ${current.state} → ${updated.state}.`,
    });
    this.refreshHealth(input.projectId);
    return updated;
  }

  cancelTask(input: CancelBossBotTaskInput): BossBotTask {
    return this.transitionTask({
      projectId: input.projectId,
      taskId: input.taskId,
      nextState: "cancelled",
      error: input.reason ?? "Cancelled by user executive control.",
    });
  }

  /**
   * Independent Quality Control: verifies evidence (diffs, test/build/lint runs,
   * acceptance criteria) independently of Boss Bot's own judgement.
   */
  async verifyTask(input: VerifyBossBotTaskInput): Promise<VerifyBossBotTaskResult> {
    const project = this.projects.get(input.projectId);
    if (!project) throw new Error("Project not found.");
    this.ensureForProject(input.projectId);
    let task = this.store.getTask(input.projectId, input.taskId);
    if (!task) throw new Error("Task not found.");

    if (task.state === "running") {
      task = this.store.transitionTask({
        projectId: input.projectId,
        taskId: task.id,
        nextState: "review",
      });
    }

    const evidence = await verifyTaskIndependently({
      project,
      task,
      commands: input.commands,
      cwd: input.cwd,
      userApproved: input.userApproved,
      deps: this.verificationDeps,
    });

    const nextState = evidence.passed ? "completed" : "retrying";
    const canMove = task.state === "review";
    const updated = this.store.transitionTask({
      projectId: input.projectId,
      taskId: task.id,
      nextState: canMove ? nextState : task.state,
      verificationRunId: evidence.verificationRunId,
      verificationPassed: evidence.passed,
      verificationSummary: evidence.summary,
      incrementRetry: canMove && !evidence.passed,
    });

    this.#syncLinkedProjectTask(input.projectId, updated);
    this.store.addTrace({
      projectId: input.projectId,
      runId: task.runId,
      kind: "verification",
      title: `Independent verification ${evidence.passed ? "PASSED" : "BLOCKED"}: ${task.title}`,
      rationale: evidence.summary,
      evidence: evidence.checks,
    });
    if (task.runId) {
      const run = this.store.listRuns(input.projectId, 20).find((r) => r.id === task.runId);
      if (run) {
        this.store.updateRun(run.id, {
          verificationResults: [...run.verificationResults, `${task.title}: ${evidence.passed ? "passed" : "failed"}`],
        });
      }
    }
    this.refreshHealth(input.projectId);

    return {
      task: updated,
      passed: evidence.passed,
      summary: evidence.summary,
      verificationRunId: evidence.verificationRunId,
    };
  }

  /** Live Team Supervision: checks stalls, timeouts, failures, and parallel conflicts. */
  superviseTick(projectId: string, nowMs = Date.now()): BossBotSupervisionReport {
    const config = this.ensureForProject(projectId);
    const tasks = this.store.listTasks(projectId);
    const bots = this.store.listBots(projectId);
    const alerts: BossBotSupervisionAlert[] = [];
    const reassignedTaskIds: string[] = [];

    const activeTasks = tasks.filter((t) => t.state === "running" || t.state === "assigned");
    const activeBots = bots.filter((b) => b.enabled && b.activeTaskCount > 0).length;

    const stallMs = config.limits.stallDetectionMinutes * 60_000;

    // Detect stalled / timed-out tasks
    for (const task of activeTasks) {
      const hb = task.lastHeartbeatAt ? Date.parse(task.lastHeartbeatAt) : Number.NaN;
      const to = task.timeoutAt ? Date.parse(task.timeoutAt) : Number.NaN;
      if (Number.isFinite(to) && nowMs > to) {
        alerts.push({
          kind: "timeout",
          taskId: task.id,
          botId: task.assignedBotId,
          summary: `Task "${task.title}" exceeded its ${config.limits.taskTimeoutMinutes}m timeout.`,
          recommendedAction: "Pause, inspect failure reason, and split or reassign.",
        });
      } else if (Number.isFinite(hb) && nowMs - hb > stallMs) {
        alerts.push({
          kind: "stall",
          taskId: task.id,
          botId: task.assignedBotId,
          summary: `Task "${task.title}" has had no heartbeat for over ${config.limits.stallDetectionMinutes}m.`,
          recommendedAction: "Check bot status or reassign to another enabled bot.",
        });
      }
    }

    // Detect duplicate task titles among active tasks
    const titleCounts = new Map<string, BossBotTask[]>();
    for (const task of activeTasks) {
      const key = task.title.trim().toLowerCase();
      titleCounts.set(key, [...(titleCounts.get(key) ?? []), task]);
    }
    for (const group of titleCounts.values()) {
      const first = group[0];
      if (group.length > 1 && first) {
        alerts.push({
          kind: "duplicate",
          taskId: first.id,
          botId: first.assignedBotId,
          summary: `Duplicate active work detected for "${first.title}" (${group.length} tasks).`,
          recommendedAction: "Merge or cancel duplicate tasks.",
        });
      }
    }

    const worktreeOwners = new Map<string, BossBotTask[]>();
    for (const task of activeTasks) {
      if (!task.worktreePath) continue;
      worktreeOwners.set(task.worktreePath, [...(worktreeOwners.get(task.worktreePath) ?? []), task]);
    }
    for (const [wt, group] of worktreeOwners.entries()) {
      const first = group[0];
      if (group.length > 1 && first) {
        alerts.push({
          kind: "conflict",
          taskId: first.id,
          botId: first.assignedBotId,
          summary: `Multiple active tasks share worktree "${wt}".`,
          recommendedAction: "Isolate each writer into its own Git worktree.",
        });
      }
    }

    // Flag failed tasks needing recovery
    for (const task of tasks.filter((t) => t.state === "failed")) {
      alerts.push({
        kind: "failure",
        taskId: task.id,
        botId: task.assignedBotId,
        summary: `Failed task "${task.title}" — ${task.recovery?.summary ?? task.error ?? "Needs investigation."}`,
        recommendedAction: task.recovery?.recommendedAction ?? "escalate",
      });
    }

    return {
      checkedAt: new Date(nowMs).toISOString(),
      activeBots,
      activeTasks: activeTasks.length,
      alerts,
      reassignedTaskIds,
    };
  }

  /** Human Executive Control: pauses the entire team immediately. */
  pauseTeam(projectId: string): BossBotConfig {
    this.ensureForProject(projectId);
    return withTransaction(this.db, () => {
      const active = this.store
        .listTasks(projectId)
        .filter((t) => t.state === "running" || t.state === "assigned" || t.state === "queued");
      for (const task of active) {
        const paused = this.store.transitionTask({ projectId, taskId: task.id, nextState: "paused" });
        this.#syncLinkedProjectTask(projectId, paused);
      }
      const cfg = this.store.setStatus(projectId, "paused");
      this.intel.appendEvent({
        projectId,
        kind: "boss_bot.team_paused",
        summary: `Executive control paused team (${active.length} task(s) paused).`,
      });
      return cfg;
    });
  }

  resumeTeam(projectId: string): BossBotConfig {
    this.ensureForProject(projectId);
    return withTransaction(this.db, () => {
      const paused = this.store.listTasks(projectId).filter((t) => t.state === "paused");
      const botsById = new Map(this.store.listBots(projectId).map((bot) => [bot.agentId, bot]));
      for (const task of paused) {
        const assignedBot = task.assignedBotId ? botsById.get(task.assignedBotId) : undefined;
        const canResumeAssigned = Boolean(task.assignedBotId && assignedBot && assignedBot.enabled);
        const resumed = this.store.transitionTask({
          projectId,
          taskId: task.id,
          nextState: canResumeAssigned ? "assigned" : "queued",
        });
        this.#syncLinkedProjectTask(projectId, resumed);
      }
      const cfg = this.store.setStatus(projectId, paused.length > 0 ? "orchestrating" : "idle");
      this.intel.appendEvent({
        projectId,
        kind: "boss_bot.team_resumed",
        summary: `Executive control resumed orchestration (${paused.length} task(s) resumed).`,
      });
      return cfg;
    });
  }

  #assertApprovalNotExpired(projectId: string, approvalId: string): BossBotApproval {
    const pending = this.store.getApproval(projectId, approvalId);
    if (!pending) throw new Error("Approval not found.");
    if (pending.status !== "pending") {
      throw new Error(`Approval is already ${pending.status}.`);
    }
    if (pending.expiresAt && Date.parse(pending.expiresAt) < Date.now()) {
      this.store.markApprovalExecution(projectId, approvalId, {
        executionStatus: "expired",
        executionError: "Approval expired before user action.",
      });
      this.store.addTrace({
        projectId,
        runId: pending.runId,
        kind: "approval.expired",
        title: `Approval expired: ${pending.title}`,
        rationale: `Expired at ${pending.expiresAt}; refusing to execute stale request.`,
        evidence: [`actionKind=${pending.actionKind}`, `approvalId=${pending.id}`],
      });
      throw new Error(`Approval "${pending.title}" expired before execution. Request a fresh approval.`);
    }
    return pending;
  }

  resolveApproval(input: ResolveBossBotApprovalInput): BossBotApproval {
    if (input.decision === "approved") {
      this.#assertApprovalNotExpired(input.projectId, input.approvalId);
    }
    const resolved = this.store.resolveApproval(
      input.projectId,
      input.approvalId,
      input.decision,
      input.resolvedBy ?? "local-user",
    );
    let executionError: string | null = null;
    let executionNote: string | null = null;

    // Execute approved deferred side-effect if applicable
    if (input.decision === "approved") {
      try {
        const payload = JSON.parse(resolved.payloadJson) as Record<string, unknown>;
        if (resolved.actionKind === "disable_user_bot" && typeof payload.agentId === "string") {
          this.store.setBotEnabled(input.projectId, payload.agentId, false);
          executionNote = `Disabled user-created bot ${payload.agentId}.`;
        } else if (resolved.actionKind === "create_bot" && typeof payload.name === "string") {
          if (this.runtimeBridge) {
            throw new Error("Real SPARK agent creation requires async execution; call resolveApprovalAndExecute().");
          }
          const config = this.ensureForProject(input.projectId);
          const validBotType = BOSS_BOT_MANAGED_BOT_TYPES.find((t) => t === payload.botType) ?? "coding";
          const capabilities = Array.isArray(payload.capabilities)
            ? payload.capabilities.filter((v): v is string => typeof v === "string").slice(0, 24)
            : [];
          const tools = Array.isArray(payload.tools)
            ? payload.tools.filter((v): v is string => typeof v === "string").slice(0, 24)
            : ["read", "edit"];
          const maxCapacity =
            typeof payload.maxCapacity === "number" && Number.isFinite(payload.maxCapacity)
              ? Math.max(1, Math.min(16, Math.round(payload.maxCapacity)))
              : 2;
          const created = this.store.upsertBot({
            projectId: input.projectId,
            agentId: `bot-${randomUUID().slice(0, 8)}`,
            name: payload.name.trim().slice(0, 120),
            specialty: typeof payload.specialty === "string" ? payload.specialty.trim().slice(0, 200) : "Specialist",
            botType: validBotType,
            createdBy: "boss-bot",
            capabilities,
            tools,
            modelId: config.limits.preferredModel,
            maxCapacity,
          });
          executionNote = `Enrolled roster bot "${created.name}" (${created.agentId}; no live runtime bridge attached).`;
        } else if (resolved.actionKind === "delete_project_file") {
          const project = this.projects.get(input.projectId);
          if (!project) throw new Error("Project not found.");
          const targetPath = typeof payload.targetPath === "string" ? payload.targetPath.trim() : "";
          if (!targetPath) {
            throw new Error("Approved file deletion is missing an explicit targetPath.");
          }
          const delRes = safeDeleteProjectFile(project, targetPath, resolved.targetFingerprint ?? null);
          executionNote = delRes.summary;
        } else if (resolved.actionKind === "change_project_permissions") {
          const permRes = applyProjectPermissionChange(
            this.projects,
            this.intel,
            input.projectId,
            payload,
            resolved.targetFingerprint ?? null,
          );
          executionNote = permRes.summary;
        } else if (resolved.actionKind === "merge_worktree") {
          throw new Error("Worktree merge requires async execution; call resolveApprovalAndExecute().");
        } else {
          throw new Error(`No executor registered for approved action "${resolved.actionKind}".`);
        }
      } catch (err) {
        executionError = err instanceof Error ? err.message : String(err);
      }
    }

    if (executionError) {
      this.store.markApprovalExecution(input.projectId, resolved.id, {
        executionStatus: "execution_failed",
        executionError,
      });
      this.store.addTrace({
        projectId: input.projectId,
        runId: resolved.runId,
        kind: "approval.execution_failed",
        title: `Approval action failed: ${resolved.title}`,
        rationale: executionError,
        evidence: [`actionKind=${resolved.actionKind}`, `resolvedBy=${resolved.resolvedBy ?? "local-user"}`],
      });
      this.intel.appendEvent({
        projectId: input.projectId,
        kind: "boss_bot.approval_execution_failed",
        summary: `Approved "${resolved.title}" but side effect failed: ${executionError}`,
      });
      throw new Error(`Approval recorded, but executing "${resolved.actionKind}" failed: ${executionError}`);
    }

    if (input.decision === "approved") {
      this.store.markApprovalExecution(input.projectId, resolved.id, {
        executionStatus: "executed",
        executionError: null,
      });
    }

    const updated = this.store.getApproval(input.projectId, resolved.id) ?? resolved;
    this.store.addTrace({
      projectId: input.projectId,
      runId: updated.runId,
      kind: `approval.${input.decision}`,
      title: `Approval ${input.decision}: ${updated.title}`,
      rationale: executionNote ?? input.note ?? updated.rationale,
      evidence: [
        `actionKind=${updated.actionKind}`,
        `executionStatus=${updated.executionStatus ?? "pending"}`,
        `resolvedBy=${updated.resolvedBy ?? "local-user"}`,
      ],
    });
    this.intel.appendEvent({
      projectId: input.projectId,
      kind: `boss_bot.approval_${input.decision}`,
      summary: executionNote ?? `User ${input.decision} "${updated.title}".`,
    });
    return updated;
  }

  /**
   * Async approval resolver supporting ALL real executors including Git worktree merge
   * and real SPARK agent creation via runtimeBridge. Used by IPC and Team API endpoints.
   */
  async resolveApprovalAndExecute(input: ResolveBossBotApprovalInput): Promise<BossBotApproval> {
    if (input.decision !== "approved") {
      return this.resolveApproval(input);
    }
    const pending = this.#assertApprovalNotExpired(input.projectId, input.approvalId);
    const needsAsync =
      pending.actionKind === "merge_worktree" ||
      (pending.actionKind === "create_bot" && this.runtimeBridge !== null);
    if (!needsAsync) {
      return this.resolveApproval(input);
    }

    const resolved = this.store.resolveApproval(
      input.projectId,
      input.approvalId,
      input.decision,
      input.resolvedBy ?? "local-user",
    );
    let executionError: string | null = null;
    let executionNote: string | null = null;

    try {
      const payload = JSON.parse(resolved.payloadJson) as Record<string, unknown>;
      if (resolved.actionKind === "merge_worktree") {
        const project = this.projects.get(input.projectId);
        if (!project?.primaryFolderPath) throw new Error("Project has no primary Git folder.");
        const worktreePath = typeof payload.worktreePath === "string" ? payload.worktreePath.trim() : "";
        if (!worktreePath) throw new Error("Approved worktree merge has no explicit worktreePath specified.");
        if (resolved.targetFingerprint) {
          const currentBinding = await computeWorktreeMergeBinding(project.primaryFolderPath, worktreePath);
          if (currentBinding.fingerprint !== resolved.targetFingerprint) {
            throw new Error(
              "Worktree or main branch HEAD changed after approval was requested. Request a fresh approval.",
            );
          }
        }
        const mergeRes = await mergeProjectWorktree(project.primaryFolderPath, worktreePath);
        if (!mergeRes.merged) {
          executionError = mergeRes.summary;
        } else {
          executionNote = mergeRes.summary;
        }
      } else if (resolved.actionKind === "create_bot") {
        const name = typeof payload.name === "string" ? payload.name.trim().slice(0, 80) : "";
        if (!name) throw new Error("Approved create_bot payload is missing bot name.");
        const validBotType = BOSS_BOT_MANAGED_BOT_TYPES.find((t) => t === payload.botType) ?? "coding";
        const description =
          typeof payload.description === "string" && payload.description.trim()
            ? payload.description.trim().slice(0, 600)
            : typeof payload.specialty === "string" && payload.specialty.trim()
              ? payload.specialty.trim().slice(0, 600)
              : `${name} specialist ${validBotType} agent.`;
        const created = await this.createRealAgent({
          projectId: input.projectId,
          name,
          description,
          botType: validBotType,
          specialty: typeof payload.specialty === "string" ? payload.specialty.trim().slice(0, 200) : description,
        });
        executionNote = `Created real SPARK bot "${created.name}" (${created.id}, ${created.provider}).`;
      }
    } catch (err) {
      executionError = err instanceof Error ? err.message : String(err);
    }

    if (executionError) {
      this.store.markApprovalExecution(input.projectId, resolved.id, {
        executionStatus: "execution_failed",
        executionError,
      });
      this.store.addTrace({
        projectId: input.projectId,
        runId: resolved.runId,
        kind: "approval.execution_failed",
        title: `Approval action failed: ${resolved.title}`,
        rationale: executionError,
        evidence: [`actionKind=${resolved.actionKind}`, `resolvedBy=${resolved.resolvedBy ?? "local-user"}`],
      });
      this.intel.appendEvent({
        projectId: input.projectId,
        kind: "boss_bot.approval_execution_failed",
        summary: `Approved "${resolved.title}" but execution failed: ${executionError}`,
      });
      throw new Error(`Approval recorded, but executing "${resolved.actionKind}" failed: ${executionError}`);
    }

    this.store.markApprovalExecution(input.projectId, resolved.id, {
      executionStatus: "executed",
      executionError: null,
    });
    const updated = this.store.getApproval(input.projectId, resolved.id) ?? resolved;
    this.store.addTrace({
      projectId: input.projectId,
      runId: updated.runId,
      kind: `approval.${input.decision}`,
      title: `Approval ${input.decision}: ${updated.title}`,
      rationale: executionNote ?? input.note ?? updated.rationale,
      evidence: [
        `actionKind=${updated.actionKind}`,
        `executionStatus=${updated.executionStatus ?? "executed"}`,
        `resolvedBy=${updated.resolvedBy ?? "local-user"}`,
      ],
    });
    this.intel.appendEvent({
      projectId: input.projectId,
      kind: `boss_bot.approval_${input.decision}`,
      summary: executionNote ?? `User ${input.decision} "${updated.title}".`,
    });
    return updated;
  }

  analyzeMessages(input: AnalyzeBossBotMessagesInput): BossBotCommunicationInsight[] {
    this.ensureForProject(input.projectId);
    const detected = analyzeAgentCommunications(input.messages);
    return detected.map((item) =>
      this.store.addInsight({
        projectId: input.projectId,
        channelId: input.channelId,
        ...item,
      }),
    );
  }

  /** LLM-assisted communication intelligence with explicit fallback provenance. */
  async analyzeMessagesWithLlm(input: AnalyzeBossBotMessagesInput): Promise<BossBotCommunicationInsight[]> {
    const config = this.ensureForProject(input.projectId);
    if (this.llmBridge && input.messages.length > 0) {
      try {
        const res = await this.llmBridge.generateJson({
          prompt: buildBossBotCommAnalysisPrompt(input.messages),
          preferredModel: config.limits.preferredModel,
        });
        const insights = parseBossBotCommInsights(res.json);
        this.store.addTrace({
          projectId: input.projectId,
          kind: "comm_analysis.llm",
          title: `Analyzed ${input.messages.length} message(s) via ${res.provider}:${res.model}`,
          rationale: `Detected ${insights.length} insight(s).`,
          evidence: [`provider=${res.provider}`, `model=${res.model}`],
        });
        return insights.map((item) =>
          this.store.addInsight({
            projectId: input.projectId,
            channelId: input.channelId,
            ...item,
          }),
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        this.store.addTrace({
          projectId: input.projectId,
          kind: "comm_analysis.llm_fallback",
          title: "LLM communication analysis unavailable; used heuristic fallback",
          rationale: msg,
          evidence: [`messageCount=${input.messages.length}`],
        });
      }
    }
    return this.analyzeMessages(input);
  }

  refreshHealth(projectId: string): BossBotHealthReport {
    const project = this.projects.get(projectId);
    if (!project) throw new Error("Project not found.");
    this.ensureForProject(projectId);
    const report = assessProjectHealth({
      project,
      xray: this.intel.getLatestXRaySummary(projectId),
      tasks: this.store.listTasks(projectId),
      verifyRuns: this.intel.listVerificationRuns(projectId),
      reviewComments: this.intel.listReviewComments(projectId),
    });
    return this.store.saveHealth(report);
  }

  addMemory(params: {
    projectId: string;
    kind: BossBotMemoryEntry["kind"];
    title: string;
    content: string;
    sourceRef?: string | null;
  }): BossBotMemoryEntry {
    this.ensureForProject(params.projectId);
    return this.store.addMemory(params);
  }

  exportCrossProjectLesson(input: ExportBossBotLessonInput): BossBotCrossProjectLesson {
    const config = this.ensureForProject(input.projectId);
    if (!config.allowCrossProjectLearning) {
      throw new Error(
        "Cross-project learning is opt-in and currently disabled for this project. Enable it in Boss Bot settings first.",
      );
    }
    const lesson = this.store.addCrossProjectLesson({
      sourceCategory: input.sourceCategory,
      title: input.title,
      lesson: input.lesson,
      tags: input.tags ?? [],
    });
    this.intel.appendEvent({
      projectId: input.projectId,
      kind: "boss_bot.lesson_exported",
      summary: `Exported sanitized cross-project lesson: ${lesson.title}`,
    });
    return lesson;
  }

  listCrossProjectLessons(projectId: string): BossBotCrossProjectLesson[] {
    const config = this.ensureForProject(projectId);
    if (!config.allowCrossProjectLearning) return [];
    return this.store.listCrossProjectLessons();
  }

  // ── Real Spark Bot / Channel / Folder Actions & Persistent Chat ───────────

  clearChat(projectId: string): void {
    this.ensureForProject(projectId);
    this.store.clearMessages(projectId);
  }

  async createRealAgent(input: CreateRealProjectAgentInput): Promise<BossBotRealAgentSummary> {
    const config = this.ensureForProject(input.projectId);
    if (config.permissionPreset === "read-only") {
      throw new Error("Cannot create a SPARK agent while Boss Bot is in read-only mode.");
    }
    if (!this.runtimeBridge) {
      throw new Error("Real SPARK agent creation is unavailable in this runtime context.");
    }
    const created = await this.runtimeBridge.createRealAgent(input);
    const botType = input.botType ?? inferBotType(`${input.name} ${input.description}`);
    this.store.upsertBot({
      projectId: input.projectId,
      agentId: created.id,
      name: created.name,
      specialty: input.specialty || input.description || `${botType} specialist`,
      botType,
      createdBy: "boss-bot",
      capabilities: [botType],
      tools: ["read", "edit", "command"],
      modelId: created.model || null,
      maxCapacity: 2,
    });
    this.store.addTrace({
      projectId: input.projectId,
      kind: "bot.created_real",
      title: `Created SPARK bot "${created.name}"`,
      rationale: input.description,
      evidence: [`agentId=${created.id}`, `provider=${created.provider}`],
    });
    this.intel.appendEvent({
      projectId: input.projectId,
      agentId: created.id,
      kind: "boss_bot.real_agent_created",
      summary: `Created real SPARK bot "${created.name}" (${created.provider}).`,
    });
    return created;
  }

  async createRealChannel(input: CreateRealProjectChannelInput): Promise<BossBotRealChannelSummary> {
    const config = this.ensureForProject(input.projectId);
    if (config.permissionPreset === "read-only") {
      throw new Error("Cannot create a channel while Boss Bot is in read-only mode.");
    }
    if (!this.runtimeBridge) {
      throw new Error("Real SPARK channel creation is unavailable in this runtime context.");
    }
    const created = await this.runtimeBridge.createRealChannel(input);
    this.store.addTrace({
      projectId: input.projectId,
      kind: "channel.created_real",
      title: `Created channel #${created.name}`,
      rationale: input.instructions || `Created channel for project orchestration.`,
      evidence: [`channelId=${created.id}`, `members=${created.memberCount}`],
    });
    this.intel.appendEvent({
      projectId: input.projectId,
      kind: "boss_bot.real_channel_created",
      summary: `Created real channel #${created.name} (${created.memberCount} member(s)).`,
    });
    return created;
  }

  async delegateToAgent(input: DelegateToRealAgentInput): Promise<DelegateToRealAgentResult> {
    const config = this.ensureForProject(input.projectId);
    if (config.permissionPreset === "read-only") {
      throw new Error("Cannot delegate tasks while Boss Bot is in read-only mode.");
    }
    const existingMember = this.store.getBot(input.projectId, input.agentId);
    if (existingMember && !existingMember.enabled) {
      throw new Error(`Bot "${existingMember.name}" is disabled in this project. Re-enable it before delegating.`);
    }
    if (!this.runtimeBridge) {
      throw new Error("Real agent delegation is unavailable in this runtime context.");
    }

    const idemKey =
      input.idempotencyKey?.trim() ||
      (input.taskId ? `del:${input.taskId}:${input.agentId}:${sha256Hex(input.text).slice(0, 12)}` : undefined);

    if (idemKey) {
      const existingTask = this.store.findTaskByIdempotencyKey(input.projectId, idemKey);
      if (existingTask && existingTask.executionId) {
        const agentName = existingMember?.name ?? this.runtimeBridge.listRealAgents().find((a) => a.id === input.agentId)?.name ?? input.agentId;
        return {
          agentId: input.agentId,
          agentName,
          accepted: true,
          message: `Already dispatched to ${agentName} (deduplicated idempotency key).`,
          executionId: existingTask.executionId,
          deliveryStatus: "accepted",
          deduplicated: true,
        };
      }
    }

    const project = this.projects.get(input.projectId);
    const execution = this.platform
      ? this.platform.startExecution({
          projectId: input.projectId,
          sessionId: input.sessionId ?? null,
          taskId: input.taskId ?? null,
          agentId: input.agentId,
          cwd: project?.primaryFolderPath ?? null,
          authorizedRoots: project ? project.folders.filter((f) => f.found).map((f) => f.path) : [],
        })
      : null;

    let res: DelegateToRealAgentResult;
    try {
      res = await this.runtimeBridge.delegateToRealAgent({
        ...input,
        ...(idemKey ? { idempotencyKey: idemKey } : {}),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (execution && this.platform) {
        this.platform.finishExecution({
          projectId: input.projectId,
          executionId: execution.id,
          status: "failed",
          error: msg,
        });
      }
      throw err;
    }

    if (execution && this.platform && !res.accepted) {
      this.platform.finishExecution({
        projectId: input.projectId,
        executionId: execution.id,
        status: "failed",
        error: res.message,
      });
    }

    if (input.taskId) {
      this.store.linkTaskMetadata(input.projectId, input.taskId, {
        ...(idemKey ? { idempotencyKey: idemKey } : {}),
        ...(execution ? { executionId: execution.id } : {}),
      });
    }

    const deliveryStatus = res.deliveryStatus ?? (res.accepted ? "accepted" : "failed");
    this.store.addTrace({
      projectId: input.projectId,
      kind: "delegation.real",
      title: res.accepted ? `Dispatched task to ${res.agentName} (awaiting result)` : `Dispatch failed for ${res.agentName}`,
      rationale: input.text.slice(0, 240),
      evidence: [
        `agentId=${res.agentId}`,
        `accepted=${res.accepted}`,
        `deliveryStatus=${deliveryStatus}`,
        ...(execution ? [`executionId=${execution.id}`] : []),
        ...(idemKey ? [`idempotencyKey=${idemKey}`] : []),
      ],
    });
    this.intel.appendEvent({
      projectId: input.projectId,
      agentId: res.agentId,
      kind: "boss_bot.delegated_to_agent",
      summary: res.accepted
        ? `Dispatched project task to real bot "${res.agentName}" (awaiting agent result).`
        : `Failed to dispatch task to "${res.agentName}": ${res.message}`,
    });
    return {
      ...res,
      executionId: execution?.id ?? res.executionId ?? null,
      deliveryStatus,
      deduplicated: false,
    };
  }

  /**
   * Real conversational Boss Bot message handler: executes actual disk scans,
   * real X-Ray/verification runs, real bot/channel creation, real delegation,
   * and real safety-gated approvals — NEVER creates bogus dummy tasks for
   * simple questions like "Say what in this folder".
   */
  async sendMessage(input: SendBossBotMessageInput): Promise<SendBossBotMessageResult> {
    const project = this.projects.get(input.projectId);
    if (!project) throw new Error("Project not found.");
    const config = this.ensureForProject(input.projectId);

    const userMessage = this.store.addMessage({
      projectId: input.projectId,
      role: "user",
      text: input.text,
    });

    const text = input.text.trim();
    const lower = text.toLowerCase();
    const steps: BossBotChatStep[] = [];
    let attachments: BossBotChatAttachment[] = [];
    let replyText = "";
    let approvalCreated: BossBotApproval | null = null;
    let createdAgent: BossBotRealAgentSummary | null = null;
    let createdChannel: BossBotRealChannelSummary | null = null;
    let delegatedAgentId: string | null = null;

    const realAgents = this.runtimeBridge ? this.runtimeBridge.listRealAgents() : [];
    const realChannels = this.runtimeBridge ? this.runtimeBridge.listRealChannels() : [];

    // Real LLM-driven orchestration pipeline (uses SPARK's existing provider infrastructure)
    if (this.llmBridge) {
      return this.#sendMessageWithLlm({
        input,
        project,
        config,
        userMessage,
        text,
        realAgents,
        realChannels,
      });
    }

    // Honest provider-unavailable response when no LLM bridge is attached in production.
    if (!this.allowOfflineCommands) {
      steps.push({
        id: "step-provider-missing",
        label: "AI provider not configured",
        detail: "Boss Bot requires an active SPARK AI provider to reason about natural-language requests.",
        status: "failed",
      });
      const bossMessage = this.store.addMessage({
        projectId: input.projectId,
        role: "boss",
        text: "Boss Bot cannot process natural-language requests right now because no SPARK AI provider is configured or attached. Configure a provider in Settings and retry. Direct actions remain available in **View Dashboard**.",
        steps,
        attachments: [],
        approvalId: null,
      });
      return {
        userMessage,
        bossMessage,
        approvalCreated: null,
        createdAgent: null,
        createdChannel: null,
        delegatedAgentId: null,
        providerStatus: "unavailable",
        provenance: "provider-unavailable",
      };
    }

    // Explicit test-only direct command mode (never enabled in production).
    // 1. Folder / directory inspection (REAL filesystem read)
    const asksFolderContents =
      /\b(what('s|\s+is|\s+are)?\s+(in|inside)\s+(this|the|my)?\s*(folder|dir|directory|project|workspace)|list\s+(files|folders|contents|items)|show\s+(files|folders|contents|directory)|say\s+what\s+in\s+(this|the)\s+folder|^(ls|dir)$)\b/i.test(
        text,
      );

    // 2. Explicit real bot/channel creation
    const createBotCmd = parseCreateBotCommand(text);
    const createChannelCmd = parseCreateChannelCommand(text);
    const delegateCmd = parseDelegateCommand(text, realAgents);

    // 3. Protected action requests (always create inline Approval Card)
    const asksDelete =
      !/^(?:how|what|why|can\s+i|should\s+i)\b/i.test(text) &&
      (/\b(delete|remove|erase)\s+(?:the\s+|this\s+|my\s+|all\s+|every\s+)?(file|folder|files|folders|everything|all|\.env\S*|"[^"]+"|'[^']+'|\S+\.\w+)\b/i.test(
        text,
      ) ||
        /\brm\s+-rf\b|\bdel\s+\/[sfq]/i.test(text));
    const disableMatch = text.match(/^disable\s+(?:bot\s+|agent\s+)?(.+)$/i);

    try {
      if (asksFolderContents) {
        const t0 = Date.now();
        const scans = await inspectProjectDirectories(project);
        const formatted = formatDirectoryScanReply(scans);
        const totalItems = scans.reduce((sum, s) => sum + s.totalEntries, 0);
        const totalBlocked = scans.reduce((sum, s) => sum + s.blockedSecrets, 0);
        steps.push({
          id: "step-scan",
          label: `Inspected ${project.folders.length} project folder(s)`,
          detail: `${totalItems} item(s) found${totalBlocked > 0 ? `, ${totalBlocked} secret file(s) hidden` : ""}`,
          status: "done",
          durationMs: Math.max(1, Date.now() - t0),
        });
        replyText = formatted.text;
        attachments = formatted.attachments;
      } else if (createBotCmd) {
        const evalRes = evaluateBossBotAction({ config, actionKind: "create_bot" });
        if (evalRes.decision === "deny") {
          steps.push({ id: "step-policy", label: "Safety check blocked", detail: evalRes.reason, status: "blocked" });
          replyText = evalRes.reason;
        } else if (evalRes.decision === "ask") {
          approvalCreated = this.store.createApproval({
            projectId: input.projectId,
            actionKind: "create_bot",
            title: `Create SPARK bot "${createBotCmd.name}"?`,
            summary: createBotCmd.description,
            targetRef: createBotCmd.name,
            payloadJson: JSON.stringify(createBotCmd),
            rationale: evalRes.reason,
          });
          steps.push({
            id: "step-approval",
            label: "Approval required",
            detail: `Preset "${config.permissionPreset}" requires confirmation before creating a new bot.`,
            status: "blocked",
          });
          replyText = `I'm ready to create **${createBotCmd.name}** (${createBotCmd.botType}), awaiting your approval below.`;
        } else if (this.runtimeBridge) {
          const t0 = Date.now();
          createdAgent = await this.createRealAgent({
            projectId: input.projectId,
            name: createBotCmd.name,
            description: createBotCmd.description,
            botType: createBotCmd.botType,
          });
          steps.push({
            id: "step-create-bot",
            label: `Created SPARK bot "${createdAgent.name}"`,
            detail: `${createdAgent.provider} · ${createdAgent.model}`,
            status: "done",
            durationMs: Math.max(1, Date.now() - t0),
          });
          attachments = [{ kind: "agent", label: createdAgent.name, ref: createdAgent.id }];
          replyText = `Created real SPARK bot **${createdAgent.name}** (${createdAgent.provider}). It's now live in your sidebar — click the chip below to chat directly or ask me to delegate work to it.`;
        } else {
          replyText = "Real agent creation bridge is not connected in this context.";
        }
      } else if (createChannelCmd) {
        if (config.permissionPreset === "read-only") {
          steps.push({
            id: "step-policy",
            label: "Safety check blocked",
            detail: "Read-only preset prevents creating channels.",
            status: "blocked",
          });
          replyText = "Cannot create a channel while Boss Bot is in **read-only** mode.";
        } else if (this.runtimeBridge) {
          const t0 = Date.now();
          createdChannel = await this.createRealChannel({
            projectId: input.projectId,
            name: createChannelCmd.name,
            title: createChannelCmd.name,
            instructions: `Project "${project.name}" channel created via Boss Bot.`,
            memberAgentIds: realAgents.slice(0, 3).map((a) => a.id),
          });
          steps.push({
            id: "step-create-ch",
            label: `Created channel #${createdChannel.name}`,
            detail: `${createdChannel.memberCount} member(s) added`,
            status: "done",
            durationMs: Math.max(1, Date.now() - t0),
          });
          attachments = [{ kind: "channel", label: `#${createdChannel.name}`, ref: createdChannel.id }];
          replyText = `Created channel **#${createdChannel.name}** with ${createdChannel.memberCount} agent(s). You can open it directly from the sidebar or View Dashboard → Bots & Channels.`;
        } else {
          replyText = "Channel service bridge is not connected in this context.";
        }
      } else if (delegateCmd && this.runtimeBridge) {
        const t0 = Date.now();
        const delegated = await this.delegateToAgent({
          projectId: input.projectId,
          agentId: delegateCmd.agent.id,
          text: `[Project: ${project.name}${project.primaryFolderPath ? ` · ${project.primaryFolderPath}` : ""}]\n\n${delegateCmd.taskText}`,
        });
        delegatedAgentId = delegated.accepted ? delegated.agentId : null;
        steps.push({
          id: "step-delegate",
          label: delegated.accepted ? `Dispatched to ${delegated.agentName}` : `Delivery failed for ${delegated.agentName}`,
          detail: delegated.message,
          status: delegated.accepted ? "done" : "failed",
          durationMs: Math.max(1, Date.now() - t0),
        });
        attachments = [{ kind: "agent", label: delegated.agentName, ref: delegated.agentId }];
        replyText = delegated.accepted
          ? `Sent your task to **${delegated.agentName}**:\n> ${delegateCmd.taskText}\n\nClick **${delegated.agentName}** below to open its live conversation.`
          : `Could not deliver your task to **${delegated.agentName}**: ${delegated.message}`;
      } else if (asksDelete) {
        const evalRes = evaluateBossBotAction({ config, actionKind: "delete_project_file" });
        approvalCreated = this.store.createApproval({
          projectId: input.projectId,
          actionKind: "delete_project_file",
          title: "Confirm file deletion request",
          summary: text,
          targetRef: project.primaryFolderPath,
          payloadJson: JSON.stringify({ request: text }),
          rationale: evalRes.reason,
        });
        steps.push({
          id: "step-safety",
          label: "Non-overridable safety gate",
          detail: "File deletion always requires explicit user approval, even in Turbo mode.",
          status: "blocked",
        });
        replyText = "I stopped before deleting anything. Deleting project files always requires your explicit approval (even in Turbo mode). Review the request below:";
      } else if (disableMatch) {
        const targetName = (disableMatch[1] ?? "").trim().toLowerCase();
        if (!targetName) {
          replyText = "Tell me which bot you want to disable, or ask **\"show my bots\"**.";
        } else {
        const matchedMember = this.store
          .listBots(input.projectId)
          .find((b) => b.name.toLowerCase() === targetName || b.name.toLowerCase().includes(targetName));
        const matchedReal = realAgents.find(
          (a) => a.name.toLowerCase() === targetName || a.name.toLowerCase().includes(targetName),
        );
        const targetId = matchedMember?.agentId ?? matchedReal?.id;
        const targetLabel = matchedMember?.name ?? matchedReal?.name ?? (disableMatch[1] ?? "").trim();
        if (!targetId) {
          replyText = `I couldn't find a bot matching "${targetLabel}". Ask **"show my bots"** to see active agents.`;
        } else {
          if (!matchedMember && matchedReal) {
            this.store.upsertBot({
              projectId: input.projectId,
              agentId: matchedReal.id,
              name: matchedReal.name,
              specialty: matchedReal.description || "SPARK agent",
              botType: inferBotType(matchedReal.description),
              createdBy: "user",
              capabilities: [],
              tools: ["read", "edit", "command"],
              modelId: matchedReal.model || null,
              maxCapacity: 2,
            });
          }
          const res = this.setBotEnabled({
            projectId: input.projectId,
            agentId: targetId,
            enabled: false,
            reason: `Requested via Boss Bot chat: "${text}"`,
          });
          approvalCreated = res.approvalRequired;
          steps.push({
            id: "step-disable",
            label: approvalCreated ? "Approval required" : `Disabled ${targetLabel}`,
            detail: res.reason,
            status: approvalCreated ? "blocked" : "done",
          });
          replyText = approvalCreated
            ? `Disabling user-created bot **${targetLabel}** requires your approval (even in Turbo mode).`
            : `Disabled **${targetLabel}**. You can re-enable it anytime in **View Dashboard → Bots & Channels**.`;
        }
        }
      } else if (/\b(x-?ray|scan\s+codebase|map\s+project|architecture\s+map)\b/i.test(lower)) {
        const t0 = Date.now();
        const xrayRes = await runProjectXRayAndFormat(project);
        this.intel.saveXRayReport(xrayRes.report);
        this.refreshHealth(input.projectId);
        steps.push({
          id: "step-xray",
          label: `Scanned ${xrayRes.report.fileCount} files`,
          detail: `${xrayRes.report.blockedSecretFiles} secret file(s) blocked`,
          status: "done",
          durationMs: Math.max(1, Date.now() - t0),
        });
        replyText = xrayRes.text;
      } else if (/\b(run\s+verif|verify\s+project|run\s+tests?|typecheck)\b/i.test(lower)) {
        const t0 = Date.now();
        const ver = await runRealVerificationForChat(project, config.permissionPreset, this.intel.listRules(input.projectId));
        if (ver.cwd && ver.commands.length > 0) {
          this.intel.saveVerificationRun({
            projectId: input.projectId,
            cwd: ver.cwd,
            commands: ver.commands,
            results: ver.results,
            durationMs: ver.durationMs,
          });
          this.refreshHealth(input.projectId);
        }
        steps.push({
          id: "step-verify",
          label: ver.commands.length > 0 ? `Ran ${ver.commands.length} verification check(s)` : "Checked verification scripts",
          detail: ver.passed ? "All passed" : "Check details",
          status: ver.passed ? "done" : "failed",
          durationMs: Math.max(1, Date.now() - t0),
        });
        replyText = ver.text;
      } else if (/\b(pause\s+team|pause\s+all|stop\s+team)\b/i.test(lower)) {
        this.pauseTeam(input.projectId);
        steps.push({ id: "step-pause", label: "Team paused", detail: "Executive pause activated", status: "done" });
        replyText = "Team orchestration is **paused**. Say **resume** or press **Resume Team** in the dashboard when ready.";
      } else if (/\b(resume\s+team|resume\s+all|^resume$)\b/i.test(lower)) {
        this.resumeTeam(input.projectId);
        steps.push({ id: "step-resume", label: "Team resumed", detail: "Orchestration active", status: "done" });
        replyText = "Orchestration has **resumed**.";
      } else if (/\b(supervise|check\s+stalls?|check\s+conflicts?)\b/i.test(lower)) {
        const rep = this.superviseTick(input.projectId);
        steps.push({
          id: "step-supervise",
          label: `Checked ${rep.activeTasks} active task(s)`,
          detail: `${rep.alerts.length} alert(s)`,
          status: "done",
        });
        replyText =
          rep.alerts.length === 0
            ? `Supervision check clean — **${rep.activeBots}** active bot(s), **${rep.activeTasks}** active task(s), **0 alerts**.`
            : `Found **${rep.alerts.length} alert(s)**:\n${rep.alerts.map((a) => `- **[${a.kind}]** ${a.summary} → ${a.recommendedAction}`).join("\n")}`;
      } else if (/\b(list|show|my)\s+(bots?|agents?|team)\b/i.test(lower)) {
        steps.push({
          id: "step-agents",
          label: `Loaded ${realAgents.length} SPARK agent(s)`,
          detail: `${realChannels.length} channel(s)`,
          status: "done",
        });
        const firstReal = realAgents[0];
        if (!firstReal) {
          replyText = "You don't have any SPARK bots yet. Say **\"Create a bot called Builder\"** or use **+ New Bot** to create one.";
        } else {
          replyText = [
            `**Your SPARK Agents (${realAgents.length}):**`,
            ...realAgents.map((a) => `- **${a.name}** — ${a.provider} · \`${a.model}\`${a.description ? ` — ${a.description.slice(0, 80)}` : ""}`),
            `\nTry: **"Ask ${firstReal.name} to inspect ${project.name}"**`,
          ].join("\n");
          attachments = realAgents.slice(0, 6).map((a) => ({ kind: "agent" as const, label: a.name, ref: a.id }));
        }
      } else if (/\b(list|show|my)\s+channels?\b/i.test(lower)) {
        steps.push({ id: "step-ch", label: `Loaded ${realChannels.length} channel(s)`, detail: "Live channel store", status: "done" });
        replyText =
          realChannels.length === 0
            ? "No channels yet. Say **\"Create channel dev\"** or use **+ New Channel** in the dashboard."
            : `**Channels (${realChannels.length}):**\n${realChannels.map((c) => `- **#${c.name}** (${c.memberCount} members${c.archived ? ", archived" : ""})`).join("\n")}`;
        attachments = realChannels.slice(0, 6).map((c) => ({ kind: "channel" as const, label: `#${c.name}`, ref: c.id }));
      } else if (/\b(status|health|overview|summary)\b/i.test(lower)) {
        const health = this.refreshHealth(input.projectId);
        const tasks = this.store.listTasks(input.projectId);
        const pending = this.store.listApprovals(input.projectId).filter((a) => a.status === "pending").length;
        steps.push({ id: "step-status", label: "Compiled live project snapshot", detail: `Health ${health.overallScore}/100`, status: "done" });
        replyText = [
          `**${project.name} — Live Status**`,
          `- **Folders:** ${project.folders.length} (${project.folders.map((f) => `${f.name}/`).join(", ") || "none"})`,
          `- **SPARK Bots:** ${realAgents.length} · **Channels:** ${realChannels.length}`,
          `- **Orchestrated Tasks:** ${tasks.length} (${tasks.filter((t) => t.state === "completed").length} completed, ${tasks.filter((t) => t.state === "running").length} running)`,
          `- **Pending Approvals:** ${pending}`,
          `- **Boss Bot Preset:** \`${config.permissionPreset}\` (Project default: \`${project.guardrailPreset}\`)`,
          `- **Health Score:** ${health.overallScore}/100 (${health.status})`,
        ].join("\n");
      } else if (
        !/\b(mental\s+model|understanding)\b/i.test(text) &&
        /^(?:plan|decompose|break\s+down)\s+\S+/i.test(text)
      ) {
        const t0 = Date.now();
        const planned = this.planObjective({
          projectId: input.projectId,
          objective: text,
          allowSubagents: input.allowSubagents === true,
        });
        steps.push({
          id: "step-plan",
          label: `Created ${planned.tasks.length} dependency-aware task(s)`,
          detail: `${planned.createdBots.length} specialist(s) added`,
          status: "done",
          durationMs: Math.max(1, Date.now() - t0),
        });
        attachments = planned.tasks.slice(0, 6).map((t) => ({ kind: "task" as const, label: t.title, ref: t.id }));
        replyText = [
          `Created an execution plan for **"${text}"** (${planned.tasks.length} tasks):`,
          ...planned.tasks.map((t, i) => `${i + 1}. **${t.title}** _(${t.state} · ${t.requiredBotType})_`),
          `\nOpen **View Dashboard → Tasks** to inspect, assign to real bots, verify, or cancel.`,
        ].join("\n");
      } else {
        const folderNames = project.folders.map((f) => `${f.name}/`).join(", ") || "no folders attached";
        steps.push({
          id: "step-context",
          label: "Checked live project context",
          detail: `${project.folders.length} folder(s), ${realAgents.length} bot(s), ${realChannels.length} channel(s)`,
          status: "done",
        });
        const firstBot = realAgents[0]?.name ?? "Builder";
        replyText = [
          `I'm managing **${project.name}** (${folderNames}) with **${realAgents.length}** real SPARK bot(s) and **${realChannels.length}** channel(s).`,
          "",
          "Try one of these real actions:",
          `- **"What's in this folder?"** — live disk inspection (secrets hidden)`,
          `- **"Show my bots"** / **"Show channels"** — live workspace roster`,
          `- **"Create a bot called Frontend Dev"** — creates a real SPARK bot`,
          `- **"Create channel #dev"** — creates a real channel`,
          `- **"Ask ${firstBot} to ${text.slice(0, 60)}"** — delegates to a real LLM agent`,
          `- **"Run X-Ray"** / **"Run verification"** / **"Status"**`,
        ].join("\n");
        attachments = realAgents.slice(0, 4).map((a) => ({ kind: "agent" as const, label: a.name, ref: a.id }));
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      steps.push({ id: "step-error", label: "Action failed", detail: message, status: "failed" });
      replyText = `I couldn't complete that action: **${message}**`;
    }

    const bossMessage = this.store.addMessage({
      projectId: input.projectId,
      role: "boss",
      text: replyText,
      steps,
      attachments,
      approvalId: approvalCreated?.id ?? null,
    });

    return {
      userMessage,
      bossMessage,
      approvalCreated,
      createdAgent,
      createdChannel,
      delegatedAgentId,
    };
  }

  async #sendMessageWithLlm(params: {
    input: SendBossBotMessageInput;
    project: NonNullable<ReturnType<ProjectStore["get"]>>;
    config: BossBotConfig;
    userMessage: ReturnType<BossBotStore["addMessage"]>;
    text: string;
    realAgents: BossBotRealAgentSummary[];
    realChannels: BossBotRealChannelSummary[];
  }): Promise<SendBossBotMessageResult> {
    const { input, project, config, userMessage, text, realAgents, realChannels } = params;
    const steps: BossBotChatStep[] = [];
    let attachments: BossBotChatAttachment[] = [];
    const replyParts: string[] = [];
    let approvalCreated: BossBotApproval | null = null;
    let createdAgent: BossBotRealAgentSummary | null = null;
    let createdChannel: BossBotRealChannelSummary | null = null;
    let delegatedAgentId: string | null = null;

    const llmStarted = Date.now();
    let llmProvider = "unknown";
    let llmModel = "unknown";
    let envelope: BossBotLlmEnvelope;

    try {
      const prompt = buildBossBotOrchestrationPrompt({
        project,
        config,
        realAgents,
        realChannels,
        orchestratedTasks: this.store.listTasks(input.projectId),
        projectTasks: this.intel.listTasks(input.projectId),
        approvals: this.store.listApprovals(input.projectId),
        decisions: this.intel.listDecisions(input.projectId),
        xray: this.intel.getLatestXRaySummary(input.projectId),
        latestVerify: this.intel.listVerificationRuns(input.projectId)[0] ?? null,
        recentMessages: this.store.listMessages(input.projectId).slice(0, -1),
        userText: text,
      });

      const res = await this.llmBridge!.generateJson({
        prompt,
        preferredModel: config.limits.preferredModel,
      });
      llmProvider = res.provider;
      llmModel = res.model;
      envelope = parseBossBotLlmEnvelope(res.json);
      steps.push({
        id: "step-llm",
        label: `Reasoned via ${llmProvider}`,
        detail: `${llmModel} · ${envelope.actions.length} action(s) planned`,
        status: "done",
        durationMs: Math.max(1, Date.now() - llmStarted),
      });
      if (envelope.reply) replyParts.push(envelope.reply);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      steps.push({
        id: "step-llm-error",
        label: "AI provider unavailable",
        detail: message,
        status: "failed",
        durationMs: Math.max(1, Date.now() - llmStarted),
      });
      const bossMessage = this.store.addMessage({
        projectId: input.projectId,
        role: "boss",
        text: `I could not complete reasoning because SPARK's AI provider failed: **${message}**. Configure or reconnect a provider in Settings, or retry once available.`,
        steps,
        attachments,
        approvalId: null,
      });
      return {
        userMessage,
        bossMessage,
        approvalCreated: null,
        createdAgent: null,
        createdChannel: null,
        delegatedAgentId: null,
        providerStatus: "error",
        provenance: "provider-error",
      };
    }

    const matchRealAgent = (nameOrId: string): BossBotRealAgentSummary | undefined => {
      const needle = nameOrId.trim().toLowerCase();
      return (
        realAgents.find((a) => a.id === nameOrId) ??
        realAgents.find((a) => a.name.toLowerCase() === needle) ??
        realAgents.find((a) => a.name.toLowerCase().includes(needle))
      );
    };

    const toolHistory: Array<{
      step: number;
      tool: string;
      args: unknown;
      ok: boolean;
      summary: string;
      data: unknown;
    }> = [];
    const seenReadKeys = new Set<string>();
    const toolCtx = {
      project,
      realAgents,
      realChannels,
      intel: this.intel,
      platform: this.platform,
      fs: this.fs,
      listBossBotTasks: () => this.store.listTasks(input.projectId),
      refreshHealthSummary: () => {
        const h = this.refreshHealth(input.projectId);
        return { overallScore: h.overallScore, status: h.status, summary: h.summary };
      },
      pendingApprovalCount: () => this.store.listApprovals(input.projectId).filter((a) => a.status === "pending").length,
      effectivePreset: () => config.permissionPreset,
    };

    const executeAction = async (
      action: BossBotLlmAction,
      iteration: number,
      index: number,
    ): Promise<{ ok: boolean; summary: string; data: unknown }> => {
      const t0 = Date.now();
      const stepId = `step-${iteration}-act-${index}`;

      // Handle generic read/query tools via Boss Bot Tool Registry (deduplicated)
      if (BOSS_BOT_READ_TOOLS.has(action.type) && action.type !== "inspect_folders" && action.type !== "run_xray" && action.type !== "supervise") {
        const dedupKey = `${action.type}:${JSON.stringify(action)}`;
        if (seenReadKeys.has(dedupKey)) {
          return { ok: true, summary: "Already queried in this turn", data: null };
        }
        seenReadKeys.add(dedupKey);
        const res = await executeReadTool(action.type, action as unknown as Record<string, unknown>, toolCtx);
        steps.push({
          id: stepId,
          label: `${action.type}`,
          detail: res.summary,
          status: res.ok ? "done" : "failed",
          durationMs: Math.max(1, Date.now() - t0),
        });
        return res;
      }

      switch (action.type) {
        case "inspect_folders": {
          const scans = await inspectProjectDirectories(project);
          const formatted = formatDirectoryScanReply(scans);
          const totalItems = scans.reduce((sum, s) => sum + s.totalEntries, 0);
          const totalBlocked = scans.reduce((sum, s) => sum + s.blockedSecrets, 0);
          steps.push({
            id: stepId,
            label: `Inspected ${project.folders.length} project folder(s)`,
            detail: `${totalItems} item(s) found${totalBlocked > 0 ? `, ${totalBlocked} secret file(s) hidden` : ""}`,
            status: "done",
            durationMs: Math.max(1, Date.now() - t0),
          });
          if (envelope.done) replyParts.push(formatted.text);
          attachments = [...attachments, ...formatted.attachments].slice(0, 12);
          return {
            ok: true,
            summary: `${totalItems} item(s) across ${scans.length} folder(s)`,
            data: scans.map((s) => ({
              folderName: s.folderName,
              exists: s.exists,
              dirCount: s.dirCount,
              fileCount: s.fileCount,
              blockedSecrets: s.blockedSecrets,
              entries: s.entries.slice(0, 20).map((e) => ({ name: e.name, isDir: e.isDir, sizeBytes: e.sizeBytes })),
            })),
          };
        }
        case "create_bot": {
          const evalRes = evaluateBossBotAction({ config, actionKind: "create_bot" });
          if (evalRes.decision === "deny") {
            steps.push({ id: stepId, label: "Safety check blocked", detail: evalRes.reason, status: "blocked" });
            replyParts.push(evalRes.reason);
            return { ok: false, summary: evalRes.reason, data: null };
          } else if (evalRes.decision === "ask") {
            approvalCreated = this.store.createApproval({
              projectId: input.projectId,
              actionKind: "create_bot",
              title: `Create SPARK bot "${action.name}"?`,
              summary: action.description,
              targetRef: action.name,
              payloadJson: JSON.stringify(action),
              consequences: `Creates a real SPARK agent "${action.name}" (${action.botType}) assigned to "${project.name}".`,
              targetFingerprint: sha256Hex(JSON.stringify({ kind: "create_bot", name: action.name, botType: action.botType, description: action.description })),
              rationale: evalRes.reason,
            });
            steps.push({ id: stepId, label: "Approval required", detail: evalRes.reason, status: "blocked" });
            replyParts.push(`Awaiting your approval to create **${action.name}** (${action.botType}).`);
            return { ok: false, summary: "Awaiting user approval", data: { approvalId: approvalCreated.id } };
          } else if (this.runtimeBridge) {
            createdAgent = await this.createRealAgent({
              projectId: input.projectId,
              name: action.name,
              description: action.description,
              botType: action.botType,
            });
            realAgents.push(createdAgent);
            steps.push({
              id: stepId,
              label: `Created SPARK bot "${createdAgent.name}"`,
              detail: `${createdAgent.provider} · ${createdAgent.model}`,
              status: "done",
              durationMs: Math.max(1, Date.now() - t0),
            });
            attachments.push({ kind: "agent", label: createdAgent.name, ref: createdAgent.id });
            replyParts.push(`Created real SPARK bot **${createdAgent.name}** (${createdAgent.provider}).`);
            return { ok: true, summary: `Created ${createdAgent.name}`, data: createdAgent };
          } else {
            steps.push({ id: stepId, label: "Bot bridge unavailable", detail: "Runtime bridge not connected", status: "failed" });
            return { ok: false, summary: "Runtime bridge not connected", data: null };
          }
        }
        case "create_channel": {
          if (config.permissionPreset === "read-only") {
            steps.push({ id: stepId, label: "Blocked by read-only mode", detail: "Cannot create channels", status: "blocked" });
            replyParts.push("Cannot create a channel while Boss Bot is in **read-only** mode.");
            return { ok: false, summary: "Blocked by read-only mode", data: null };
          } else if (this.runtimeBridge) {
            createdChannel = await this.createRealChannel({
              projectId: input.projectId,
              name: action.name,
              title: action.name,
              instructions: action.instructions ?? `Project "${project.name}" channel created via Boss Bot.`,
              memberAgentIds: action.memberAgentIds ?? realAgents.slice(0, 3).map((a) => a.id),
            });
            steps.push({
              id: stepId,
              label: `Created channel #${createdChannel.name}`,
              detail: `${createdChannel.memberCount} member(s)`,
              status: "done",
              durationMs: Math.max(1, Date.now() - t0),
            });
            attachments.push({ kind: "channel", label: `#${createdChannel.name}`, ref: createdChannel.id });
            replyParts.push(`Created channel **#${createdChannel.name}** with ${createdChannel.memberCount} member(s).`);
            return { ok: true, summary: `Created #${createdChannel.name}`, data: createdChannel };
          } else {
            steps.push({ id: stepId, label: "Channel bridge unavailable", detail: "Runtime bridge not connected", status: "failed" });
            return { ok: false, summary: "Channel bridge unavailable", data: null };
          }
        }
        case "delegate_agent": {
          const target = matchRealAgent(action.agentNameOrId);
          if (!target) {
            steps.push({
              id: stepId,
              label: `Agent not found: ${action.agentNameOrId}`,
              detail: `${realAgents.length} agent(s) available`,
              status: "failed",
            });
            replyParts.push(`Could not find an agent matching **${action.agentNameOrId}**.`);
            return { ok: false, summary: `Agent not found: ${action.agentNameOrId}`, data: null };
          } else if (this.runtimeBridge) {
            const delegated = await this.delegateToAgent({
              projectId: input.projectId,
              agentId: target.id,
              ...(action.taskId ? { taskId: action.taskId } : {}),
              text: `[Project: ${project.name}${project.primaryFolderPath ? ` · ${project.primaryFolderPath}` : ""}]\n\n${action.taskText}`,
            });
            delegatedAgentId = delegated.accepted ? delegated.agentId : delegatedAgentId;
            steps.push({
              id: stepId,
              label: delegated.accepted
                ? `Dispatched to ${delegated.agentName} (awaiting result)`
                : `Delivery failed: ${delegated.agentName}`,
              detail: delegated.message,
              status: delegated.accepted ? "done" : "failed",
              durationMs: Math.max(1, Date.now() - t0),
            });
            attachments.push({ kind: "agent", label: delegated.agentName, ref: delegated.agentId });
            replyParts.push(
              delegated.accepted
                ? `Dispatched to **${delegated.agentName}** (awaiting agent result): ${action.taskText}`
                : `Failed to deliver to **${delegated.agentName}**: ${delegated.message}`,
            );
            return { ok: delegated.accepted, summary: delegated.message, data: delegated };
          }
          return { ok: false, summary: "Runtime bridge not connected", data: null };
        }
        case "run_xray": {
          const xrayRes = await runProjectXRayAndFormat(project);
          this.intel.saveXRayReport(xrayRes.report);
          this.refreshHealth(input.projectId);
          steps.push({
            id: stepId,
            label: `Scanned ${xrayRes.report.fileCount} files`,
            detail: `${xrayRes.report.blockedSecretFiles} secret file(s) blocked`,
            status: "done",
            durationMs: Math.max(1, Date.now() - t0),
          });
          if (envelope.done) replyParts.push(xrayRes.text);
          return {
            ok: true,
            summary: `${xrayRes.report.fileCount} files scanned`,
            data: {
              fileCount: xrayRes.report.fileCount,
              directoryCount: xrayRes.report.directoryCount,
              apiRoutes: xrayRes.report.apiRoutes.length,
              schemaFiles: xrayRes.report.schemaFiles.length,
              blockedSecretFiles: xrayRes.report.blockedSecretFiles,
            },
          };
        }
        case "run_verification": {
          const ver = await runRealVerificationForChat(project, config.permissionPreset, this.intel.listRules(input.projectId));
          if (ver.cwd && ver.commands.length > 0) {
            this.intel.saveVerificationRun({
              projectId: input.projectId,
              cwd: ver.cwd,
              commands: ver.commands,
              results: ver.results,
              durationMs: ver.durationMs,
            });
            this.refreshHealth(input.projectId);
          }
          steps.push({
            id: stepId,
            label: ver.commands.length > 0 ? `Ran ${ver.commands.length} verification check(s)` : "Checked verification scripts",
            detail: ver.passed ? "All passed" : "Check details",
            status: ver.passed ? "done" : "failed",
            durationMs: Math.max(1, Date.now() - t0),
          });
          if (envelope.done) replyParts.push(ver.text);
          return {
            ok: ver.passed,
            summary: ver.passed ? "Verification passed" : "Verification failed or blocked",
            data: {
              passed: ver.passed,
              commands: ver.commands,
              results: ver.results.map((r) => ({ command: r.command, passed: r.passed, exitCode: r.exitCode, outputTail: r.output.slice(-500) })),
            },
          };
        }
        case "pause_team": {
          this.pauseTeam(input.projectId);
          steps.push({ id: stepId, label: "Team paused", detail: "Executive pause activated", status: "done" });
          replyParts.push("Team orchestration is now **paused**.");
          return { ok: true, summary: "Team paused", data: null };
        }
        case "resume_team": {
          this.resumeTeam(input.projectId);
          steps.push({ id: stepId, label: "Team resumed", detail: "Orchestration active", status: "done" });
          replyParts.push("Team orchestration has **resumed**.");
          return { ok: true, summary: "Team resumed", data: null };
        }
        case "supervise": {
          const rep = this.superviseTick(input.projectId);
          steps.push({
            id: stepId,
            label: `Supervised ${rep.activeTasks} active task(s)`,
            detail: `${rep.alerts.length} alert(s)`,
            status: "done",
          });
          if (envelope.done) {
            replyParts.push(
              rep.alerts.length === 0
                ? `Supervision clean — ${rep.activeBots} active bot(s), ${rep.activeTasks} active task(s), 0 alerts.`
                : `**${rep.alerts.length} supervision alert(s):**\n${rep.alerts.map((a) => `- **[${a.kind}]** ${a.summary}`).join("\n")}`,
            );
          }
          return { ok: true, summary: `${rep.alerts.length} alert(s)`, data: rep };
        }
        case "plan_objective": {
          const planned = await this.planObjectiveWithLlm({
            projectId: input.projectId,
            objective: action.objective,
            allowSubagents: input.allowSubagents === true,
          });
          const fallbackNote =
            planned.provenance === "heuristic-fallback"
              ? ` _(deterministic fallback used: ${planned.fallbackReason ?? "provider unavailable"})_`
              : "";
          steps.push({
            id: stepId,
            label: `Planned ${planned.tasks.length} task(s) [${planned.provenance ?? "unknown"}]`,
            detail: `${planned.createdBots.length} specialist(s) added`,
            status: planned.provenance === "heuristic-fallback" ? "blocked" : "done",
            durationMs: Math.max(1, Date.now() - t0),
          });
          attachments.push(...planned.tasks.slice(0, 6).map((t) => ({ kind: "task" as const, label: t.title, ref: t.id })));
          replyParts.push(
            `Created plan (**${planned.tasks.length}** tasks, synced to Projects)${fallbackNote}:\n${planned.tasks.map((t, i) => `${i + 1}. **${t.title}** _(${t.state} · ${t.requiredBotType})_`).join("\n")}`,
          );
          return { ok: true, summary: `Planned ${planned.tasks.length} task(s)`, data: { runId: planned.run.id, provenance: planned.provenance, taskCount: planned.tasks.length } };
        }
        case "create_project_task": {
          const created = this.intel.createTask({
            projectId: input.projectId,
            title: action.title,
            description: action.description ?? "",
            priority: action.priority ?? "medium",
            dependsOn: [],
            dueAt: null,
          });
          steps.push({
            id: stepId,
            label: `Created project task`,
            detail: created.title,
            status: "done",
          });
          attachments.push({ kind: "task", label: created.title, ref: created.id });
          return { ok: true, summary: `Created task "${created.title}"`, data: created };
        }
        case "update_project_task": {
          const updated = this.intel.updateTask({
            projectId: input.projectId,
            taskId: action.taskId,
            ...(action.status ? { status: action.status } : {}),
            ...(action.priority ? { priority: action.priority } : {}),
          });
          steps.push({
            id: stepId,
            label: `Updated project task`,
            detail: `${updated.title} → ${updated.status}`,
            status: "done",
          });
          return { ok: true, summary: `Updated "${updated.title}" to ${updated.status}`, data: updated };
        }
        case "reassign_task": {
          const agent = matchRealAgent(action.agentNameOrId);
          const enrolled =
            this.store.getBot(input.projectId, action.agentNameOrId) ??
            this.store.listBots(input.projectId).find((b) => b.name.toLowerCase().includes(action.agentNameOrId.toLowerCase()));
          const targetId = enrolled?.agentId ?? agent?.id;
          if (!targetId) {
            steps.push({ id: stepId, label: `Reassign failed`, detail: `Bot "${action.agentNameOrId}" not found`, status: "failed" });
            return { ok: false, summary: `Bot "${action.agentNameOrId}" not found`, data: null };
          }
          if (!enrolled && agent) {
            this.store.upsertBot({
              projectId: input.projectId,
              agentId: agent.id,
              name: agent.name,
              specialty: agent.description || "SPARK agent",
              botType: inferBotType(agent.description),
              createdBy: "user",
              capabilities: [],
              tools: ["read", "edit", "command"],
              modelId: agent.model || null,
              maxCapacity: 2,
            });
          }
          const assigned = this.assignTask({
            projectId: input.projectId,
            taskId: action.taskId,
            botId: targetId,
            override: true,
            reason: action.reason ?? `Reassigned via Boss Bot`,
          });
          steps.push({ id: stepId, label: `Reassigned task`, detail: `${assigned.title} → ${agent?.name ?? enrolled?.name ?? targetId}`, status: "done" });
          return { ok: true, summary: `Reassigned "${assigned.title}"`, data: assigned };
        }
        case "cancel_task": {
          const cancelled = this.cancelTask({ projectId: input.projectId, taskId: action.taskId, reason: action.reason });
          steps.push({ id: stepId, label: `Cancelled task`, detail: cancelled.title, status: "done" });
          return { ok: true, summary: `Cancelled "${cancelled.title}"`, data: cancelled };
        }
        case "disable_bot": {
          const matchedMember = this.store
            .listBots(input.projectId)
            .find((b) => b.agentId === action.agentNameOrId || b.name.toLowerCase().includes(action.agentNameOrId.toLowerCase()));
          const matchedReal = matchRealAgent(action.agentNameOrId);
          const targetId = matchedMember?.agentId ?? matchedReal?.id;
          const targetLabel = matchedMember?.name ?? matchedReal?.name ?? action.agentNameOrId;
          if (!targetId) {
            steps.push({ id: stepId, label: `Bot not found: ${targetLabel}`, detail: "No matching agent", status: "failed" });
            return { ok: false, summary: `Bot not found: ${targetLabel}`, data: null };
          }
          if (!matchedMember && matchedReal) {
            this.store.upsertBot({
              projectId: input.projectId,
              agentId: matchedReal.id,
              name: matchedReal.name,
              specialty: matchedReal.description || "SPARK agent",
              botType: inferBotType(matchedReal.description),
              createdBy: "user",
              capabilities: [],
              tools: ["read", "edit", "command"],
              modelId: matchedReal.model || null,
              maxCapacity: 2,
            });
          }
          const res = this.setBotEnabled({
            projectId: input.projectId,
            agentId: targetId,
            enabled: false,
            reason: action.reason ?? `Requested via Boss Bot chat`,
          });
          approvalCreated = res.approvalRequired ?? approvalCreated;
          steps.push({
            id: stepId,
            label: res.approvalRequired ? "Approval required" : `Disabled ${targetLabel}`,
            detail: res.reason,
            status: res.approvalRequired ? "blocked" : "done",
          });
          return { ok: !res.approvalRequired, summary: res.reason, data: { approvalId: res.approvalRequired?.id ?? null } };
        }
        case "stop_agent": {
          const target = matchRealAgent(action.agentNameOrId);
          if (!target) {
            steps.push({ id: stepId, label: `Agent not found`, detail: action.agentNameOrId, status: "failed" });
            return { ok: false, summary: `Agent not found: ${action.agentNameOrId}`, data: null };
          }
          if (!this.runtimeBridge?.stopRealAgent) {
            steps.push({ id: stepId, label: `Stop unsupported`, detail: "Runtime bridge does not expose stopRealAgent", status: "blocked" });
            return { ok: false, summary: "Stopping live agents is not supported in this runtime bridge.", data: null };
          }
          const stopRes = await this.runtimeBridge.stopRealAgent(target.id, action.reason);
          steps.push({ id: stepId, label: stopRes.stopped ? `Stopped ${target.name}` : `Stop not applied`, detail: stopRes.message, status: stopRes.stopped ? "done" : "failed" });
          return { ok: stopRes.stopped, summary: stopRes.message, data: stopRes };
        }
        case "request_delete_file": {
          const evalRes = evaluateBossBotAction({
            config,
            actionKind: "delete_project_file",
            targetPath: action.targetPath,
          });
          if (evalRes.decision === "deny") {
            steps.push({ id: stepId, label: "Blocked by Secret Firewall", detail: evalRes.reason, status: "blocked" });
            replyParts.push(evalRes.reason);
            return { ok: false, summary: evalRes.reason, data: null };
          }
          const binding = computeDeleteTargetBinding(project, action.targetPath);
          approvalCreated = this.store.createApproval({
            projectId: input.projectId,
            actionKind: "delete_project_file",
            title: `Delete "${action.targetPath}"?`,
            summary: action.reason,
            targetRef: binding.resolvedPath,
            payloadJson: JSON.stringify({ targetPath: binding.resolvedPath }),
            targetFingerprint: binding.fingerprint,
            consequences: binding.consequences,
            rationale: evalRes.reason,
          });
          steps.push({ id: stepId, label: "Approval required (delete file)", detail: binding.resolvedPath, status: "blocked" });
          return { ok: false, summary: "Approval created (delete file)", data: { approvalId: approvalCreated.id, target: binding.resolvedPath } };
        }
        case "request_merge_worktree": {
          if (!project.primaryFolderPath) {
            steps.push({ id: stepId, label: "Merge blocked", detail: "Project has no primary Git folder", status: "failed" });
            return { ok: false, summary: "Project has no primary Git folder.", data: null };
          }
          const evalRes = evaluateBossBotAction({ config, actionKind: "merge_worktree" });
          const binding = await computeWorktreeMergeBinding(project.primaryFolderPath, action.worktreePath);
          approvalCreated = this.store.createApproval({
            projectId: input.projectId,
            actionKind: "merge_worktree",
            title: `Merge worktree "${binding.branch}"?`,
            summary: action.reason,
            targetRef: action.worktreePath,
            payloadJson: JSON.stringify({ worktreePath: action.worktreePath, branch: binding.branch }),
            targetFingerprint: binding.fingerprint,
            consequences: binding.consequences,
            rationale: evalRes.reason,
          });
          steps.push({ id: stepId, label: "Approval required (merge worktree)", detail: action.worktreePath, status: "blocked" });
          return { ok: false, summary: "Approval created (merge worktree)", data: { approvalId: approvalCreated.id, branch: binding.branch } };
        }
        case "request_change_permissions": {
          const evalRes = evaluateBossBotAction({ config, actionKind: "change_project_permissions" });
          const previousPreset = project.guardrailPreset;
          const fingerprint = sha256Hex(
            JSON.stringify({
              kind: "change_project_permissions",
              projectId: input.projectId,
              previousPreset,
              guardrailPreset: action.guardrailPreset ?? null,
              rule: action.rule ?? null,
            }),
          );
          const consequences = [
            action.guardrailPreset ? `Changes project guardrail preset from "${previousPreset}" to "${action.guardrailPreset}".` : null,
            action.rule ? `Adds ${action.rule.effect.toUpperCase()} rule for ${action.rule.targetKind}:"${action.rule.pattern}".` : null,
          ]
            .filter(Boolean)
            .join(" ");
          approvalCreated = this.store.createApproval({
            projectId: input.projectId,
            actionKind: "change_project_permissions",
            title: "Change project permissions?",
            summary: action.reason,
            targetRef: action.guardrailPreset ?? action.rule?.pattern ?? input.projectId,
            payloadJson: JSON.stringify({
              previousPreset,
              ...(action.guardrailPreset ? { guardrailPreset: action.guardrailPreset } : {}),
              ...(action.rule ? { rule: action.rule } : {}),
            }),
            targetFingerprint: fingerprint,
            consequences,
            rationale: evalRes.reason,
          });
          steps.push({ id: stepId, label: "Approval required (permissions)", detail: consequences || action.reason, status: "blocked" });
          return { ok: false, summary: "Approval created (change permissions)", data: { approvalId: approvalCreated.id } };
        }
        default:
          return { ok: false, summary: `Unhandled tool: ${action.type}`, data: null };
      }
    };

    // Bounded multi-step tool-calling loop: executes validated tools and feeds real outputs back to the LLM.
    for (let iteration = 1; iteration <= MAX_ORCHESTRATION_STEPS; iteration += 1) {
      let ranAnyThisStep = false;
      for (const [idx, action] of envelope.actions.entries()) {
        try {
          const res = await executeAction(action, iteration, idx);
          toolHistory.push({
            step: iteration,
            tool: action.type,
            args: action,
            ok: res.ok,
            summary: res.summary,
            data: res.data,
          });
          ranAnyThisStep = true;
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          steps.push({
            id: `step-${iteration}-act-err-${idx}`,
            label: `Action failed: ${action.type}`,
            detail: message,
            status: "failed",
          });
          replyParts.push(`Action \`${action.type}\` failed: **${message}**`);
          toolHistory.push({
            step: iteration,
            tool: action.type,
            args: action,
            ok: false,
            summary: message,
            data: null,
          });
          ranAnyThisStep = true;
        }
      }

      if (envelope.done || approvalCreated !== null || !ranAnyThisStep || iteration >= MAX_ORCHESTRATION_STEPS) {
        break;
      }

      // Ask LLM to synthesize grounded follow-up or run next dependent tool
      const followStarted = Date.now();
      try {
        const followPrompt = buildBossBotFollowUpPrompt({
          userText: text,
          projectName: project.name,
          iteration,
          maxIterations: MAX_ORCHESTRATION_STEPS,
          toolHistory,
        });
        const nextRes = await this.llmBridge!.generateJson({
          prompt: followPrompt,
          preferredModel: config.limits.preferredModel,
        });
        llmProvider = nextRes.provider;
        llmModel = nextRes.model;
        envelope = parseBossBotLlmEnvelope(nextRes.json);
        steps.push({
          id: `step-llm-${iteration + 1}`,
          label: `Synthesized via ${llmProvider} (step ${iteration + 1})`,
          detail: `${llmModel} · ${envelope.actions.length} follow-up action(s)`,
          status: "done",
          durationMs: Math.max(1, Date.now() - followStarted),
        });
        if (envelope.reply) {
          replyParts.length = 0;
          replyParts.push(envelope.reply);
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        steps.push({
          id: `step-llm-err-${iteration + 1}`,
          label: "Follow-up LLM step failed",
          detail: message,
          status: "failed",
          durationMs: Math.max(1, Date.now() - followStarted),
        });
        replyParts.push(`Follow-up reasoning failed: **${message}**`);
        break;
      }
    }

    const finalText =
      replyParts.filter(Boolean).join("\n\n").trim() ||
      (toolHistory.length > 0
        ? toolHistory.map((h) => `- **${h.tool}**: ${h.summary}`).join("\n")
        : "Understood.");
    const createdApproval = approvalCreated as BossBotApproval | null;
    const bossMessage = this.store.addMessage({
      projectId: input.projectId,
      role: "boss",
      text: finalText,
      steps,
      attachments,
      approvalId: createdApproval?.id ?? null,
    });

    return {
      userMessage,
      bossMessage,
      approvalCreated: createdApproval,
      createdAgent,
      createdChannel,
      delegatedAgentId,
      providerStatus: "ok",
      provenance: `llm:${llmProvider}:${llmModel}`,
    };
  }
}
