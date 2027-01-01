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
import { withTransaction } from "../database/sqlite-transaction";
import { BossBotStore } from "./boss-bot-store";
import { type IndependentVerificationDeps, verifyTaskIndependently } from "./boss-bot-verification";
import type { ProjectIntelligenceStore } from "./project-intelligence-store";
import type { ProjectStore } from "./project-store";

export interface BossBotServiceOptions {
  db: DatabaseSync;
  projects: ProjectStore;
  intel: ProjectIntelligenceStore;
  verificationDeps?: Partial<IndependentVerificationDeps>;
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
  private readonly verificationDeps: IndependentVerificationDeps;
  private runtimeBridge: BossBotRuntimeBridge | null = null;

  constructor(options: BossBotServiceOptions) {
    this.db = options.db;
    this.store = new BossBotStore(options.db);
    this.projects = options.projects;
    this.intel = options.intel;
    this.verificationDeps = {
      intel: options.intel,
      ...options.verificationDeps,
    };
  }

  backfillAllProjects(): number {
    return this.store.backfillAllProjects();
  }

  /** Attaches the live AgentService/ChannelService bridge for real bots, channels, and delegation. */
  setRuntimeBridge(bridge: BossBotRuntimeBridge): void {
    this.runtimeBridge = bridge;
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
    return withTransaction(this.db, () => {
      const run = this.store.createRun({
        projectId: input.projectId,
        objective: input.objective,
        planSummary: `Decomposed into ${drafts.length} task(s) across ${new Set(drafts.map((d) => d.specialistName)).size} specialist role(s).`,
        status: "running",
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
        rationale: `Created ${createdTasks.length} dependency-aware tasks; subagents optional (allowSubagents=${allowSubagents}).`,
        evidence: [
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
        summary: `Boss Bot decomposed objective into ${createdTasks.length} task(s) (${createdBots.length} new specialist bot(s)).`,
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
        this.store.transitionTask({ projectId, taskId: task.id, nextState: "paused" });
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
        this.store.transitionTask({
          projectId,
          taskId: task.id,
          nextState: canResumeAssigned ? "assigned" : "queued",
        });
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

  resolveApproval(input: ResolveBossBotApprovalInput): BossBotApproval {
    const resolved = this.store.resolveApproval(input.projectId, input.approvalId, input.decision);
    let executionError: string | null = null;
    let executionNote: string | null = null;

    // Execute approved deferred side-effect if applicable
    if (input.decision === "approved") {
      try {
        const payload = JSON.parse(resolved.payloadJson) as Record<string, unknown>;
        if (resolved.actionKind === "disable_user_bot" && typeof payload.agentId === "string") {
          this.store.setBotEnabled(input.projectId, payload.agentId, false);
        } else if (resolved.actionKind === "create_bot" && typeof payload.name === "string") {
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
          this.store.upsertBot({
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
        } else if (
          resolved.actionKind === "delete_project_file" ||
          resolved.actionKind === "merge_worktree" ||
          resolved.actionKind === "change_project_permissions"
        ) {
          executionNote = `Approved "${resolved.actionKind}"; automatic executor not wired yet—apply manually if needed.`;
        }
      } catch (err) {
        executionError = err instanceof Error ? err.message : String(err);
      }
    }

    if (executionError) {
      this.store.addTrace({
        projectId: input.projectId,
        runId: resolved.runId,
        kind: "approval.execution_failed",
        title: `Approval action failed: ${resolved.title}`,
        rationale: executionError,
        evidence: [`actionKind=${resolved.actionKind}`],
      });
      this.intel.appendEvent({
        projectId: input.projectId,
        kind: "boss_bot.approval_execution_failed",
        summary: `Approved "${resolved.title}" but side effect failed: ${executionError}`,
      });
      throw new Error(`Approval recorded, but executing "${resolved.actionKind}" failed: ${executionError}`);
    }

    this.store.addTrace({
      projectId: input.projectId,
      runId: resolved.runId,
      kind: `approval.${input.decision}`,
      title: `Approval ${input.decision}: ${resolved.title}`,
      rationale: executionNote ?? input.note ?? resolved.rationale,
      evidence: [`actionKind=${resolved.actionKind}`],
    });
    this.intel.appendEvent({
      projectId: input.projectId,
      kind: `boss_bot.approval_${input.decision}`,
      summary: executionNote ?? `User ${input.decision} "${resolved.title}".`,
    });
    return resolved;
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
    const res = await this.runtimeBridge.delegateToRealAgent(input);
    this.store.addTrace({
      projectId: input.projectId,
      kind: "delegation.real",
      title: `Delegated task to ${res.agentName}`,
      rationale: input.text.slice(0, 240),
      evidence: [`agentId=${res.agentId}`, `accepted=${res.accepted}`],
    });
    this.intel.appendEvent({
      projectId: input.projectId,
      agentId: res.agentId,
      kind: "boss_bot.delegated_to_agent",
      summary: `Sent project task to real bot "${res.agentName}".`,
    });
    return res;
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
}
