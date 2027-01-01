import { resolve } from "node:path";
import type { BossBotTask, VerifyBossBotTaskResult } from "@spark/contracts/ipc-boss-bot";
import type { ProjectSummary, ProjectVerificationStepResult } from "@spark/contracts/ipc-projects";
import { isPathInside } from "../path-containment";
import { inspectProjectFolder } from "./project-folder-inspector";
import type { ProjectIntelligenceStore } from "./project-intelligence-store";
import { evaluateProjectPolicy } from "./project-policy-engine";
import { detectVerificationCommands, runVerificationStep } from "./project-verifier";
import { getProjectWorktreeDiff, isRegisteredProjectWorktree } from "./project-worktree-manager";

export async function isCwdAllowedForProject(project: ProjectSummary, targetCwd: string): Promise<boolean> {
  const resolvedTarget = resolve(targetCwd);
  if (project.folders.some((folder) => isPathInside(resolve(folder.path), resolvedTarget))) {
    return true;
  }
  if (project.primaryFolderPath) {
    return isRegisteredProjectWorktree(project.primaryFolderPath, resolvedTarget);
  }
  return false;
}

export async function isRestrictedModeForCwd(project: ProjectSummary, targetCwd: string): Promise<boolean> {
  const resolvedTarget = resolve(targetCwd);
  const matchingFolders = project.folders.filter((folder) => isPathInside(resolve(folder.path), resolvedTarget));
  const candidates =
    matchingFolders.length > 0
      ? matchingFolders
      : project.primaryFolderPath
        ? project.folders.filter((folder) => folder.isPrimary)
        : [];
  const foldersToCheck =
    candidates.length > 0 ? candidates : project.folders.slice(0, 1);
  for (const folder of foldersToCheck) {
    if (folder.trusted) continue;
    const inspection = await inspectProjectFolder(folder.path);
    if (inspection.needsTrust) return true;
  }
  return false;
}

export interface IndependentVerificationDeps {
  intel: ProjectIntelligenceStore;
  runStep?: (cwd: string, command: string) => Promise<ProjectVerificationStepResult>;
  detectCommands?: (cwd: string) => Promise<string[]>;
  inspectDiff?: (worktreePath: string) => Promise<{ statusLines: string[]; diffText: string }>;
  checkCwdAllowed?: (project: ProjectSummary, targetCwd: string) => Promise<boolean>;
}

export interface IndependentVerificationEvidence {
  passed: boolean;
  summary: string;
  verificationRunId: string | null;
  diffFileCount: number;
  checks: string[];
}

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
  const checkAllowed = deps.checkCwdAllowed ?? isCwdAllowedForProject;

  const targetCwd = cwd ?? task.worktreePath ?? project.primaryFolderPath;
  const checks: string[] = [];
  let diffFileCount = 0;

  if (targetCwd && !(await checkAllowed(project, targetCwd))) {
    return {
      passed: false,
      summary: "Blocked: verification working directory is outside this project's attached folders and worktrees.",
      verificationRunId: null,
      diffFileCount: 0,
      checks: ["Blocked: cwd outside project scope."],
    };
  }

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

  let resolvedCommands = (commands ?? []).map((c) => c.trim()).filter(Boolean);
  if (resolvedCommands.length === 0 && targetCwd) {
    resolvedCommands = (await detect(targetCwd)).slice(0, 3);
  }

  let verificationRunId: string | null = null;
  let commandsPassed: boolean | null = null;

  if (resolvedCommands.length > 0 && targetCwd) {
    const usingRealShell = !deps.runStep;
    const effectivePreset = deps.intel.resolveEffectivePreset(project.id);
    if (usingRealShell) {
      const restrictedMode = await isRestrictedModeForCwd(project, targetCwd);
      const rules = deps.intel.listRules(project.id);
      for (const cmd of resolvedCommands) {
        const evalResult = evaluateProjectPolicy({
          targetKind: "command",
          target: cmd,
          effectivePreset,
          restrictedMode,
          rules,
        });
        if (evalResult.decision === "deny" || (evalResult.decision === "ask" && userApproved !== true)) {
          checks.push(`Blocked command "${cmd}": ${evalResult.reason}`);
          return {
            passed: false,
            summary: checks.join(" "),
            verificationRunId: null,
            diffFileCount,
            checks,
          };
        }
      }
    }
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

  if (task.acceptanceCriteria.length > 0) {
    checks.push(`Acceptance criteria tracked: ${task.acceptanceCriteria.length} item(s).`);
  }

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
