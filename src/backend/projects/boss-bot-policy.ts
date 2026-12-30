import {
  BOSS_BOT_SAFETY_MATRIX,
  BOSS_BOT_TASK_TRANSITIONS,
  type BossBotActionEvaluation,
  type BossBotActionKind,
  type BossBotConfig,
  type BossBotMember,
  type BossBotNegotiationResult,
  type BossBotResourceLimits,
  type BossBotTask,
  type BossBotTaskState,
} from "@spark/contracts/ipc-boss-bot";
import type { ProjectSummary } from "@spark/contracts/ipc-projects";
import { isSecretSensitivePath } from "./project-policy-engine";

export function canTransitionBossBotTask(from: BossBotTaskState, to: BossBotTaskState): boolean {
  if (from === to) return true;
  return BOSS_BOT_TASK_TRANSITIONS[from].includes(to);
}

export function assertBossBotTaskTransition(from: BossBotTaskState, to: BossBotTaskState): void {
  if (!canTransitionBossBotTask(from, to)) {
    throw new Error(`Invalid task state transition: ${from} → ${to}.`);
  }
}

/**
 * Evaluates a Boss Bot action against the non-overridable safety matrix FIRST,
 * then against Boss Bot's own separate permission preset inside the Project.
 * Even Turbo (`full-power`) cannot bypass `approval_required` or `denied` actions.
 */
export function evaluateBossBotAction(params: {
  config: BossBotConfig;
  actionKind: BossBotActionKind;
  targetPath?: string | null;
}): BossBotActionEvaluation {
  const { config, actionKind, targetPath } = params;
  const effectivePreset = config.permissionPreset;

  // Secret Firewall unconditionally denies sensitive paths regardless of action kind or Turbo.
  if (targetPath && isSecretSensitivePath(targetPath)) {
    return {
      actionKind: "access_secret_file",
      decision: "deny",
      requirement: "denied",
      overridableByTurbo: false,
      effectivePreset,
      reason: "Blocked by non-overridable Secret Firewall: sensitive file path cannot be accessed even in Turbo mode.",
    };
  }

  const rule = BOSS_BOT_SAFETY_MATRIX.find((entry) => entry.actionKind === actionKind);
  if (!rule) {
    return {
      actionKind,
      decision: "ask",
      requirement: "approval_required",
      overridableByTurbo: false,
      effectivePreset,
      reason: "Unknown Boss Bot action requires explicit user approval.",
    };
  }

  // Non-overridable denied
  if (rule.requirement === "denied") {
    return {
      actionKind,
      decision: "deny",
      requirement: "denied",
      overridableByTurbo: false,
      effectivePreset,
      reason: `${rule.label} is strictly denied by the non-overridable safety layer.`,
    };
  }

  // Non-overridable user approval (even in Turbo / full-power)
  if (rule.requirement === "approval_required") {
    return {
      actionKind,
      decision: "ask",
      requirement: "approval_required",
      overridableByTurbo: false,
      effectivePreset,
      reason: `${rule.label} always requires user approval (even when Boss Bot is in Turbo mode).`,
    };
  }

  // Configurable action (e.g. create normal bot)
  if (rule.requirement === "configurable") {
    if (effectivePreset === "read-only") {
      return {
        actionKind,
        decision: "deny",
        requirement: "configurable",
        overridableByTurbo: true,
        effectivePreset,
        reason: `Boss Bot Read-Only preset prevents "${rule.label}".`,
      };
    }
    if (config.autoCreateBots && (effectivePreset === "inherit" || effectivePreset === "full-power")) {
      return {
        actionKind,
        decision: "allow",
        requirement: "configurable",
        overridableByTurbo: true,
        effectivePreset,
        reason: `Allowed by Boss Bot configuration (autoCreateBots enabled, preset=${effectivePreset}).`,
      };
    }
    return {
      actionKind,
      decision: "ask",
      requirement: "configurable",
      overridableByTurbo: true,
      effectivePreset,
      reason: `${rule.label} requires user approval under current Boss Bot preset (${effectivePreset}) or policy.`,
    };
  }

  // Automatic actions respect read-only for writes; assign/read permitted are allowed
  return {
    actionKind,
    decision: "allow",
    requirement: "automatic",
    overridableByTurbo: true,
    effectivePreset,
    reason: `${rule.label} is permitted automatically within project scope.`,
  };
}

/**
 * Task Negotiation: validates whether a candidate bot has the required tools,
 * model capabilities, project access, enabled status, and execution capacity.
 */
export function negotiateTaskAssignment(params: {
  task: Pick<BossBotTask, "requiredBotType" | "requiredCapabilities" | "requiredTools">;
  bot: BossBotMember;
  limits: BossBotResourceLimits;
  project: ProjectSummary;
  activeBotCount: number;
}): BossBotNegotiationResult {
  const { task, bot, limits, project, activeBotCount } = params;
  const reasons: string[] = [];
  let score = 0;

  if (!bot.enabled) {
    return {
      accepted: false,
      score: 0,
      hasTools: false,
      hasModelCapability: false,
      hasProjectAccess: false,
      hasCapacity: false,
      reasons: [`Bot "${bot.name}" is currently disabled.`],
    };
  }

  // 1. Project access check
  const requiresWrite = task.requiredTools.some((t) =>
    ["edit", "write", "delete", "command", "exec", "shell"].includes(t.toLowerCase()),
  );
  const hasProjectAccess =
    bot.projectId === project.id &&
    (project.folders.length === 0 ||
      project.folders.some((f) => f.found && (!requiresWrite || f.accessMode === "read-write")));
  if (!hasProjectAccess) {
    reasons.push(
      requiresWrite
        ? "Project has no existing read-write folders or bot is not enrolled in this project."
        : "Project has no accessible folders or bot is not enrolled in this project.",
    );
  } else {
    score += 20;
  }

  // 2. Tools check
  const botTools = new Set(bot.tools.map((t) => t.toLowerCase()));
  const missingTools = task.requiredTools.filter((t) => !botTools.has(t.toLowerCase()));
  const hasTools = missingTools.length === 0;
  if (!hasTools) {
    reasons.push(`Missing required tool(s): ${missingTools.join(", ")}.`);
  } else {
    score += 25;
  }

  // 3. Model / bot-type / capability check
  const botCaps = new Set([
    bot.botType.toLowerCase(),
    ...bot.capabilities.map((c) => c.toLowerCase()),
    ...bot.specialty
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 3),
  ]);
  const missingCaps = task.requiredCapabilities.filter((c) => !botCaps.has(c.toLowerCase()));
  const typeMatch = bot.botType === task.requiredBotType || bot.botType === "general";
  const hasModelCapability = typeMatch && missingCaps.length === 0;
  if (!typeMatch) {
    reasons.push(`Bot type "${bot.botType}" does not match required "${task.requiredBotType}".`);
  } else {
    score += bot.botType === task.requiredBotType ? 25 : 15;
  }
  if (missingCaps.length > 0) {
    reasons.push(`Missing capability tag(s): ${missingCaps.join(", ")}.`);
  } else {
    score += 15;
  }

  // 4. Capacity check (per-bot + project concurrency limit)
  const effectiveCapacity = Math.max(1, bot.maxCapacity);
  const botHasSlot = bot.activeTaskCount < effectiveCapacity;
  const projectHasAgentSlot = bot.activeTaskCount > 0 || activeBotCount < limits.maxConcurrentAgents;
  const hasCapacity = botHasSlot && projectHasAgentSlot;
  if (!botHasSlot) {
    reasons.push(`Bot "${bot.name}" is at full capacity (${bot.activeTaskCount}/${effectiveCapacity}).`);
  } else if (!projectHasAgentSlot) {
    reasons.push(`Project reached max concurrent agents (${limits.maxConcurrentAgents}).`);
  } else {
    score += 15;
  }

  // Track-record tiebreaker (0..10)
  const totalRuns = bot.successCount + bot.failureCount;
  if (totalRuns > 0) {
    score += Math.round((bot.successCount / totalRuns) * 10);
  } else {
    score += 5;
  }

  const accepted = hasProjectAccess && hasTools && hasModelCapability && hasCapacity;
  if (accepted) {
    reasons.push(`Bot "${bot.name}" passed negotiation checks (score ${score}).`);
  }

  return {
    accepted,
    score,
    hasTools,
    hasModelCapability,
    hasProjectAccess,
    hasCapacity,
    reasons,
  };
}
