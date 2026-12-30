import type { BossBotTask, VerifyBossBotTaskResult } from "@spark/contracts/ipc-boss-bot";
import type { ProjectSummary, ProjectVerificationStepResult } from "@spark/contracts/ipc-projects";
import type { ProjectIntelligenceStore } from "./project-intelligence-store";
import { detectVerificationCommands, runVerificationStep } from "./project-verifier";
import { getProjectWorktreeDiff } from "./project-worktree-manager";

export interface IndependentVerificationDeps {
  intel: ProjectIntelligenceStore;
  runStep?: (cwd: string, command: string) => Promise<ProjectVerificationStepResult>;
  detectCommands?: (cwd: string) => Promise<string[]>;
  inspectDiff?: (worktreePath: string) => Promise<{ statusLines: string[]; diffText: string }>;
}

export interface IndependentVerificationEvidence {
  passed: boolean;
  summary: string;
  verificationRunId: string | null;
  diffFileCount: number;
  checks: string[];
}

/**
 * Independent Verification Service:
 * Decoupled from Boss Bot's own LLM judgement. Evaluates objective evidence
 * (actual diffs, verification command exit codes, and acceptance criteria).
 * Hard rule: unverified work (especially Boss Bot's own work) can NEVER be marked completed.
 */
export async function verifyTaskIndependently(params: {
  project: ProjectSummary;
  task: BossBotTask;
  commands?: string[];
  cwd?: string | null;
  userApproved?: boolean;
  deps: IndependentVerificationDeps;
}): Promise<IndependentVerificationEvidence> {
  const { project, task, commands, cwd, userApproved, deps } = params;
  const runStep = deps.runStep ?? runVerificationStep;
  const detect = deps.detectCommands ?? detectVerificationCommands;
  const inspectDiff = deps.inspectDiff ?? getProjectWorktreeDiff;

  const targetCwd = cwd ?? task.worktreePath ?? project.primaryFolderPath;
  const checks: string[] = [];
  let diffFileCount = 0;

  // 1. Inspect real diff when a working directory is available
  if (targetCwd) {
    try {
      const diff = await inspectDiff(targetCwd);
      diffFileCount = diff.statusLines.length;
      checks.push(
        diffFileCount > 0
          ? `Inspected diff: ${diffFileCount} changed path(s).`
          : "Inspected diff: working tree clean (0 uncommitted paths).",
      );
    } catch {
      checks.push("Diff inspection unavailable for this folder (not a git repo or inaccessible).");
    }
  } else {
    checks.push("No working directory attached; diff inspection skipped.");
  }

  // 2. Run objective verification commands if provided or auto-detected
  let resolvedCommands = (commands ?? []).map((c) => c.trim()).filter(Boolean);
  if (resolvedCommands.length === 0 && targetCwd) {
    resolvedCommands = (await detect(targetCwd)).slice(0, 3);
  }

  let verificationRunId: string | null = null;
  let commandsPassed: boolean | null = null;

  if (resolvedCommands.length > 0 && targetCwd) {
    const started = Date.now();
    const results: ProjectVerificationStepResult[] = [];
    for (const cmd of resolvedCommands) {
      results.push(await runStep(targetCwd, cmd));
    }
    const saved = deps.intel.saveVerificationRun({
      projectId: project.id,
      cwd: targetCwd,
      commands: resolvedCommands,
      results,
      durationMs: Date.now() - started,
    });
    verificationRunId = saved.id;
    commandsPassed = saved.status === "passed";
    const passCount = results.filter((r) => r.passed).length;
    checks.push(`Verification commands: ${passCount}/${results.length} passed (${saved.status}).`);
  } else {
    checks.push("No automated verification commands detected or supplied.");
  }

  // 3. Acceptance criteria presence check
  if (task.acceptanceCriteria.length > 0) {
    checks.push(`Acceptance criteria tracked: ${task.acceptanceCriteria.length} item(s).`);
  }

  // 4. Hard guardrail:
  //    - If commands ran and failed -> ALWAYS fail (even user shouldn't silently skip without noticing)
  //    - If NO automated command ran -> FAIL unless user explicitly signed off (`userApproved === true`)
  //    - Boss Bot's own work (`performedByBoss`) requires passing commands OR explicit user approval.
  let passed = false;
  if (commandsPassed === false) {
    passed = false;
  } else if (commandsPassed === true) {
    passed = true;
  } else if (userApproved === true) {
    passed = true;
    checks.push("Explicit user sign-off provided in place of automated checks.");
  } else {
    passed = false;
    checks.push(
      task.performedByBoss
        ? "Blocked: Boss Bot cannot mark its own unverified work as successful without passing checks or user approval."
        : "Blocked: Independent verification requires passing verification command(s) or explicit user sign-off.",
    );
  }

  return {
    passed,
    summary: checks.join(" "),
    verificationRunId,
    diffFileCount,
    checks,
  };
}

export type { VerifyBossBotTaskResult };
