import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  BOSS_BOT_SAFETY_MATRIX,
  type AnalyzeBossBotMessagesInput,
  type AssignBossBotTaskInput,
  type BossBotActionEvaluation,
  type BossBotApproval,
  type BossBotCommunicationInsight,
  type BossBotConfig,
  type BossBotCrossProjectLesson,
  type BossBotDashboardSnapshot,
  type BossBotDecisionTrace,
  type BossBotHealthReport,
  type BossBotMember,
  type BossBotMemoryEntry,
  type BossBotSupervisionAlert,
  type BossBotSupervisionReport,
  type BossBotTask,
  type CancelBossBotTaskInput,
  type CreateBossBotTaskInput,
  type CreateSpecialistBotInput,
  type CreateSpecialistBotResult,
  type EnrollBossBotMemberInput,
  type EvaluateBossBotActionInput,
  type ExportBossBotLessonInput,
  type PlanBossBotObjectiveInput,
  type PlanBossBotObjectiveResult,
  type ResolveBossBotApprovalInput,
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
  private readonly projects: ProjectStore;
  private readonly intel: ProjectIntelligenceStore;
  private readonly verificationDeps: IndependentVerificationDeps;

  constructor(options: BossBotServiceOptions) {
    this.store = new BossBotStore(options.db);
    this.projects = options.projects;
    this.intel = options.intel;
    this.verificationDeps = {
      intel: options.intel,
      ...options.verificationDeps,
    };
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
      safetyMatrix: BOSS_BOT_SAFETY_MATRIX,
    };
  }

  updateConfig(input: UpdateBossBotConfigInput): BossBotConfig {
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

      // Match or dynamically create a specialist bot (reusing existing first)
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

      // Only assign immediately if there are no unmet dependencies and bot passes negotiation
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
      if (group.length > 1) {
        alerts.push({
          kind: "duplicate",
          taskId: group[0]!.id,
          botId: group[0]!.assignedBotId,
          summary: `Duplicate active work detected for "${group[0]!.title}" (${group.length} tasks).`,
          recommendedAction: "Merge or cancel duplicate tasks.",
        });
      }
    }

    // Detect parallel writing conflicts on the same worktree path
    const worktreeOwners = new Map<string, BossBotTask[]>();
    for (const task of activeTasks) {
      if (!task.worktreePath) continue;
      worktreeOwners.set(task.worktreePath, [...(worktreeOwners.get(task.worktreePath) ?? []), task]);
    }
    for (const [wt, group] of worktreeOwners.entries()) {
      if (group.length > 1) {
        alerts.push({
          kind: "conflict",
          taskId: group[0]!.id,
          botId: group[0]!.assignedBotId,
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
  }

  /** Human Executive Control: resumes paused team tasks & orchestration. */
  resumeTeam(projectId: string): BossBotConfig {
    this.ensureForProject(projectId);
    const paused = this.store.listTasks(projectId).filter((t) => t.state === "paused");
    for (const task of paused) {
      this.store.transitionTask({
        projectId,
        taskId: task.id,
        nextState: task.assignedBotId ? "assigned" : "queued",
      });
    }
    const cfg = this.store.setStatus(projectId, paused.length > 0 ? "orchestrating" : "idle");
    this.intel.appendEvent({
      projectId,
      kind: "boss_bot.team_resumed",
      summary: `Executive control resumed orchestration (${paused.length} task(s) resumed).`,
    });
    return cfg;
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
          this.store.upsertBot({
            projectId: input.projectId,
            agentId: `bot-${randomUUID().slice(0, 8)}`,
            name: payload.name,
            specialty: typeof payload.specialty === "string" ? payload.specialty : "Specialist",
            botType: (typeof payload.botType === "string" ? payload.botType : "coding") as BossBotMember["botType"],
            createdBy: "boss-bot",
            capabilities: Array.isArray(payload.capabilities) ? (payload.capabilities as string[]) : [],
            tools: Array.isArray(payload.tools) ? (payload.tools as string[]) : ["read", "edit"],
            modelId: config.limits.preferredModel,
            maxCapacity: typeof payload.maxCapacity === "number" ? payload.maxCapacity : 2,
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
}
