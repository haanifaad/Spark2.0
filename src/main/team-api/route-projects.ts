import type { IncomingMessage } from "node:http";
import {
  parseAddBossBotMemoryInput,
  parseAnalyzeBossBotMessagesInput,
  parseAssignBossBotTaskInput,
  parseBossBotProjectInput,
  parseCancelBossBotTaskInput,
  parseCreateBossBotTaskInput,
  parseCreateRealProjectAgentInput,
  parseCreateRealProjectChannelInput,
  parseCreateSpecialistBotInput,
  parseDelegateToRealAgentInput,
  parseEnrollBossBotMemberInput,
  parseEvaluateBossBotActionInput,
  parseExportBossBotLessonInput,
  parseListBossBotLessonsInput,
  parsePlanBossBotObjectiveInput,
  parseResolveBossBotApprovalInput,
  parseSendBossBotMessageInput,
  parseSetBossBotMemberEnabledInput,
  parseTransitionBossBotTaskInput,
  parseUpdateBossBotConfigInput,
  parseVerifyBossBotTaskInput,
} from "@spark/contracts/ipc-boss-bot";
import {
  type ProjectSummary,
  parseAddProjectReviewCommentInput,
  parseAddProjectRuleInput,
  parseCreateProjectDecisionInput,
  parseCreateProjectInput,
  parseCreateProjectTaskInput,
  parseCreateProjectWorktreeInput,
  parseDeleteProjectRuleInput,
  parseDeleteProjectTaskInput,
  parseGrantTemporaryTurboInput,
  parseProjectIdInput,
  parseProjectWorktreeDiffInput,
  parseRemoveProjectWorktreeInput,
  parseRunProjectVerificationInput,
  parseSaveProjectContextStateInput,
  parseUpdateProjectInput,
  parseUpdateProjectReviewCommentInput,
  parseUpdateProjectTaskInput,
} from "@spark/contracts/ipc-projects";
import { isDynamicRecord } from "@spark/contracts/runtime-values";
import { PROJECTS_TEAM_CAPABILITY, PROJECTS_TEAM_ROUTES } from "@spark/contracts/team-protocol/projects-v1";
import { sourceText } from "@spark/i18n/source";
import type { BossBotService } from "../../backend/projects/boss-bot-service";
import { isCwdAllowedForProject, isRestrictedModeForCwd } from "../../backend/projects/boss-bot-verification";
import type { ProjectIntelligenceStore } from "../../backend/projects/project-intelligence-store";
import { evaluateProjectPolicy } from "../../backend/projects/project-policy-engine";
import type { ProjectStore } from "../../backend/projects/project-store";
import { detectVerificationCommands, runVerificationStep } from "../../backend/projects/project-verifier";
import {
  createProjectWorktree,
  getProjectWorktreeDiff,
  isRegisteredProjectWorktree,
  listProjectWorktrees,
  removeProjectWorktree,
} from "../../backend/projects/project-worktree-manager";
import { runProjectXRay } from "../../backend/projects/project-xray";
import { readBodyWithin } from "../http-body";
import { HttpError } from "./http-error";
import type { RouteOutcome, TeamApiRequestContext } from "./request-context";
import { JSON_LIMIT, requireAdmin } from "./request-helpers";

const PROJECT_ROUTE_VALUES = new Set<string>(Object.values(PROJECTS_TEAM_ROUTES));

const ADMIN_ONLY_PROJECT_ROUTES = new Set<string>([
  PROJECTS_TEAM_ROUTES.create,
  PROJECTS_TEAM_ROUTES.update,
  PROJECTS_TEAM_ROUTES.archive,
  PROJECTS_TEAM_ROUTES.delete,
  PROJECTS_TEAM_ROUTES.createTask,
  PROJECTS_TEAM_ROUTES.updateTask,
  PROJECTS_TEAM_ROUTES.deleteTask,
  PROJECTS_TEAM_ROUTES.addDecision,
  PROJECTS_TEAM_ROUTES.listRules,
  PROJECTS_TEAM_ROUTES.addRule,
  PROJECTS_TEAM_ROUTES.deleteRule,
  PROJECTS_TEAM_ROUTES.getTurboGrant,
  PROJECTS_TEAM_ROUTES.grantTemporaryTurbo,
  PROJECTS_TEAM_ROUTES.revokeTurbo,
  PROJECTS_TEAM_ROUTES.runXRay,
  PROJECTS_TEAM_ROUTES.listWorktrees,
  PROJECTS_TEAM_ROUTES.createWorktree,
  PROJECTS_TEAM_ROUTES.diffWorktree,
  PROJECTS_TEAM_ROUTES.removeWorktree,
  PROJECTS_TEAM_ROUTES.detectVerificationCommands,
  PROJECTS_TEAM_ROUTES.runVerification,
  PROJECTS_TEAM_ROUTES.addReviewComment,
  PROJECTS_TEAM_ROUTES.updateReviewComment,
  PROJECTS_TEAM_ROUTES.saveContextState,
  PROJECTS_TEAM_ROUTES.getBossBotDashboard,
  PROJECTS_TEAM_ROUTES.sendBossBotMessage,
  PROJECTS_TEAM_ROUTES.resolveBossBotApproval,
  PROJECTS_TEAM_ROUTES.updateBossBotConfig,
  PROJECTS_TEAM_ROUTES.clearBossBotChat,
  PROJECTS_TEAM_ROUTES.planBossBotObjective,
  PROJECTS_TEAM_ROUTES.superviseBossBot,
  PROJECTS_TEAM_ROUTES.pauseBossBotTeam,
  PROJECTS_TEAM_ROUTES.resumeBossBotTeam,
  PROJECTS_TEAM_ROUTES.verifyBossBotTask,
  PROJECTS_TEAM_ROUTES.transitionBossBotTask,
  PROJECTS_TEAM_ROUTES.cancelBossBotTask,
  PROJECTS_TEAM_ROUTES.analyzeBossBotMessages,
  PROJECTS_TEAM_ROUTES.refreshBossBotHealth,
  PROJECTS_TEAM_ROUTES.createBossBotRealAgent,
  PROJECTS_TEAM_ROUTES.createBossBotRealChannel,
  PROJECTS_TEAM_ROUTES.delegateBossBotAgent,
  PROJECTS_TEAM_ROUTES.evaluateBossBotAction,
  PROJECTS_TEAM_ROUTES.listBossBotBots,
  PROJECTS_TEAM_ROUTES.enrollBossBotBot,
  PROJECTS_TEAM_ROUTES.createBossBotSpecialistBot,
  PROJECTS_TEAM_ROUTES.setBossBotBotEnabled,
  PROJECTS_TEAM_ROUTES.createBossBotTask,
  PROJECTS_TEAM_ROUTES.assignBossBotTask,
  PROJECTS_TEAM_ROUTES.addBossBotMemory,
  PROJECTS_TEAM_ROUTES.exportBossBotLesson,
  PROJECTS_TEAM_ROUTES.listBossBotLessons,
]);

export interface TeamApiProjectServices {
  projects?: ProjectStore | undefined;
  projectIntelligence?: ProjectIntelligenceStore | undefined;
  bossBot?: BossBotService | undefined;
}

function isServerAdmin(role: string): boolean {
  return role === "owner" || role === "admin";
}

function redactHostPaths(project: ProjectSummary): ProjectSummary {
  return {
    ...project,
    primaryFolderPath: null,
    exclusions: [],
    folders: project.folders.map((folder) => ({
      ...folder,
      path: folder.name,
    })),
  };
}

async function readProjectJson(request: IncomingMessage) {
  const raw = await readBodyWithin(request, JSON_LIMIT);
  if (raw === null) throw new HttpError(413, sourceText("error.team.requestTooLarge"));
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.toString("utf8"));
  } catch {
    throw new HttpError(400, "A valid JSON object is required.");
  }
  if (!isDynamicRecord(parsed)) {
    throw new HttpError(400, "A valid JSON object is required.");
  }
  return parsed;
}

export async function routeProjects(
  context: TeamApiRequestContext,
  services: TeamApiProjectServices,
): Promise<RouteOutcome> {
  const { method, url, capabilities, member, request, json } = context;
  if (method !== "POST" || !PROJECT_ROUTE_VALUES.has(url.pathname)) return "unmatched";
  if (!capabilities.has(PROJECTS_TEAM_CAPABILITY)) {
    throw new HttpError(400, "Projects are not supported by this host protocol.");
  }
  if (!services.projects || !services.projectIntelligence || !services.bossBot) {
    throw new HttpError(400, "Projects are not available on this host.");
  }
  if (ADMIN_ONLY_PROJECT_ROUTES.has(url.pathname)) {
    requireAdmin(member);
  }

  const body = await readProjectJson(request);
  const admin = isServerAdmin(member.role);

  const requireProject = (projectId: string): ProjectSummary => {
    const project = services.projects!.get(projectId);
    if (!project) throw new HttpError(404, "Project not found.");
    if (!admin && project.lifecycleStage === "archived") {
      throw new HttpError(404, "Project not found.");
    }
    return project;
  };

  // ── Projects Core ──────────────────────────────────────────────────────────
  switch (url.pathname) {
    case PROJECTS_TEAM_ROUTES.list: {
      const includeArchived = admin && body.includeArchived === true;
      const list = services.projects.list({ includeArchived });
      return json(200, admin ? list : list.map(redactHostPaths));
    }
    case PROJECTS_TEAM_ROUTES.get: {
      const input = parseProjectIdInput(body);
      const project = requireProject(input.projectId);
      return json(200, admin ? project : redactHostPaths(project));
    }
    case PROJECTS_TEAM_ROUTES.create: {
      const created = services.projects.create(parseCreateProjectInput(body));
      services.bossBot.ensureForProject(created.id);
      return json(200, created);
    }
    case PROJECTS_TEAM_ROUTES.update: {
      const input = parseUpdateProjectInput(body);
      requireProject(input.projectId);
      const updated = services.projects.update(input);
      services.projectIntelligence.appendEvent({
        projectId: updated.id,
        kind: "project.updated",
        summary: `Updated project settings remotely (${updated.guardrailPreset}, ${updated.defaultMode}, ${updated.lifecycleStage}).`,
      });
      return json(200, updated);
    }
    case PROJECTS_TEAM_ROUTES.archive: {
      const input = parseProjectIdInput(body);
      requireProject(input.projectId);
      return json(200, services.projects.archive(input.projectId));
    }
    case PROJECTS_TEAM_ROUTES.delete: {
      const input = parseProjectIdInput(body);
      requireProject(input.projectId);
      services.projects.delete(input.projectId);
      return json(200, {});
    }

    // ── Events, Tasks & Decisions ────────────────────────────────────────────
    case PROJECTS_TEAM_ROUTES.listEvents: {
      const input = parseProjectIdInput(body);
      requireProject(input.projectId);
      return json(200, services.projectIntelligence.listEvents(input.projectId));
    }
    case PROJECTS_TEAM_ROUTES.listTasks: {
      const input = parseProjectIdInput(body);
      requireProject(input.projectId);
      return json(200, services.projectIntelligence.listTasks(input.projectId));
    }
    case PROJECTS_TEAM_ROUTES.createTask: {
      const input = parseCreateProjectTaskInput(body);
      requireProject(input.projectId);
      return json(200, services.projectIntelligence.createTask(input));
    }
    case PROJECTS_TEAM_ROUTES.updateTask: {
      const input = parseUpdateProjectTaskInput(body);
      requireProject(input.projectId);
      return json(200, services.projectIntelligence.updateTask(input));
    }
    case PROJECTS_TEAM_ROUTES.deleteTask: {
      const input = parseDeleteProjectTaskInput(body);
      requireProject(input.projectId);
      services.projectIntelligence.deleteTask(input.projectId, input.taskId);
      return json(200, {});
    }
    case PROJECTS_TEAM_ROUTES.listDecisions: {
      const input = parseProjectIdInput(body);
      requireProject(input.projectId);
      return json(200, services.projectIntelligence.listDecisions(input.projectId));
    }
    case PROJECTS_TEAM_ROUTES.addDecision: {
      const input = parseCreateProjectDecisionInput(body);
      requireProject(input.projectId);
      return json(200, services.projectIntelligence.addDecision(input));
    }

    // ── Rules & Temporary Turbo ──────────────────────────────────────────────
    case PROJECTS_TEAM_ROUTES.listRules: {
      const input = parseProjectIdInput(body);
      requireProject(input.projectId);
      return json(200, services.projectIntelligence.listRules(input.projectId));
    }
    case PROJECTS_TEAM_ROUTES.addRule: {
      const input = parseAddProjectRuleInput(body);
      requireProject(input.projectId);
      return json(200, services.projectIntelligence.addRule(input));
    }
    case PROJECTS_TEAM_ROUTES.deleteRule: {
      const input = parseDeleteProjectRuleInput(body);
      requireProject(input.projectId);
      services.projectIntelligence.deleteRule(input.projectId, input.ruleId);
      return json(200, {});
    }
    case PROJECTS_TEAM_ROUTES.getTurboGrant: {
      const input = parseProjectIdInput(body);
      requireProject(input.projectId);
      return json(200, services.projectIntelligence.getTurboGrant(input.projectId));
    }
    case PROJECTS_TEAM_ROUTES.grantTemporaryTurbo: {
      const input = parseGrantTemporaryTurboInput(body);
      requireProject(input.projectId);
      return json(200, services.projectIntelligence.grantTemporaryTurbo(input.projectId, input.durationMinutes));
    }
    case PROJECTS_TEAM_ROUTES.revokeTurbo: {
      const input = parseProjectIdInput(body);
      requireProject(input.projectId);
      services.projectIntelligence.revokeTurbo(input.projectId, false);
      return json(200, {});
    }

    // ── X-Ray ────────────────────────────────────────────────────────────────
    case PROJECTS_TEAM_ROUTES.getXRay: {
      const input = parseProjectIdInput(body);
      requireProject(input.projectId);
      return json(200, services.projectIntelligence.getLatestXRaySummary(input.projectId));
    }
    case PROJECTS_TEAM_ROUTES.runXRay: {
      const input = parseProjectIdInput(body);
      const project = requireProject(input.projectId);
      const report = await runProjectXRay(
        input.projectId,
        project.folders.filter((f) => f.found).map((f) => f.path),
        project.exclusions,
      );
      services.projectIntelligence.saveXRayReport(report);
      return json(200, report);
    }

    // ── Worktrees ────────────────────────────────────────────────────────────
    case PROJECTS_TEAM_ROUTES.listWorktrees: {
      const input = parseProjectIdInput(body);
      const project = requireProject(input.projectId);
      if (!project.primaryFolderPath) return json(200, []);
      return json(200, await listProjectWorktrees(project.primaryFolderPath));
    }
    case PROJECTS_TEAM_ROUTES.createWorktree: {
      const input = parseCreateProjectWorktreeInput(body);
      const project = requireProject(input.projectId);
      if (!project.primaryFolderPath) throw new HttpError(400, "Project has no primary folder.");
      const entry = await createProjectWorktree(project.primaryFolderPath, input.name, input.baseBranch);
      services.projectIntelligence.appendEvent({
        projectId: input.projectId,
        kind: "worktree.created",
        summary: `Created Git worktree "${entry.branch ?? input.name}" remotely.`,
      });
      return json(200, entry);
    }
    case PROJECTS_TEAM_ROUTES.diffWorktree: {
      const input = parseProjectWorktreeDiffInput(body);
      const project = requireProject(input.projectId);
      if (!project.primaryFolderPath) throw new HttpError(400, "Project has no primary folder.");
      const allowed = await isRegisteredProjectWorktree(project.primaryFolderPath, input.worktreePath);
      if (!allowed) throw new HttpError(403, "Worktree path does not belong to this project.");
      return json(200, await getProjectWorktreeDiff(input.worktreePath));
    }
    case PROJECTS_TEAM_ROUTES.removeWorktree: {
      const input = parseRemoveProjectWorktreeInput(body);
      const project = requireProject(input.projectId);
      if (!project.primaryFolderPath) throw new HttpError(400, "Project has no primary folder.");
      await removeProjectWorktree(project.primaryFolderPath, input.worktreePath, input.force);
      services.projectIntelligence.appendEvent({
        projectId: input.projectId,
        kind: "worktree.removed",
        summary: `Removed Git worktree remotely.`,
      });
      return json(200, {});
    }

    // ── Verification ─────────────────────────────────────────────────────────
    case PROJECTS_TEAM_ROUTES.detectVerificationCommands: {
      const input = parseProjectIdInput(body);
      const project = requireProject(input.projectId);
      if (!project.primaryFolderPath) return json(200, []);
      return json(200, await detectVerificationCommands(project.primaryFolderPath));
    }
    case PROJECTS_TEAM_ROUTES.runVerification: {
      const input = parseRunProjectVerificationInput(body);
      const project = requireProject(input.projectId);
      const targetCwd = input.cwd ?? project.primaryFolderPath;
      if (!targetCwd) throw new HttpError(400, "No working folder configured.");
      if (!(await isCwdAllowedForProject(project, targetCwd))) {
        throw new HttpError(403, "Verification folder is outside this project's attached folders and worktrees.");
      }
      const effectivePreset = services.projectIntelligence.resolveEffectivePreset(input.projectId);
      const restrictedMode = await isRestrictedModeForCwd(project, targetCwd);
      const rules = services.projectIntelligence.listRules(input.projectId);
      for (const cmd of input.commands) {
        const decision = evaluateProjectPolicy({
          targetKind: "command",
          target: cmd,
          effectivePreset,
          restrictedMode,
          rules,
        });
        if (decision.decision === "deny" || restrictedMode) {
          throw new HttpError(403, `Verification command blocked: ${decision.reason}`);
        }
      }
      const started = Date.now();
      const results = [];
      for (const cmd of input.commands) {
        results.push(await runVerificationStep(targetCwd, cmd));
      }
      return json(
        200,
        services.projectIntelligence.saveVerificationRun({
          projectId: input.projectId,
          cwd: targetCwd,
          commands: input.commands,
          results,
          durationMs: Date.now() - started,
        }),
      );
    }
    case PROJECTS_TEAM_ROUTES.listVerificationRuns: {
      const input = parseProjectIdInput(body);
      requireProject(input.projectId);
      return json(200, services.projectIntelligence.listVerificationRuns(input.projectId));
    }

    // ── Review Comments & Context ────────────────────────────────────────────
    case PROJECTS_TEAM_ROUTES.listReviewComments: {
      const input = parseProjectIdInput(body);
      requireProject(input.projectId);
      return json(200, services.projectIntelligence.listReviewComments(input.projectId));
    }
    case PROJECTS_TEAM_ROUTES.addReviewComment: {
      const input = parseAddProjectReviewCommentInput(body);
      requireProject(input.projectId);
      return json(200, services.projectIntelligence.addReviewComment(input));
    }
    case PROJECTS_TEAM_ROUTES.updateReviewComment: {
      const input = parseUpdateProjectReviewCommentInput(body);
      requireProject(input.projectId);
      return json(200, services.projectIntelligence.updateReviewComment(input));
    }
    case PROJECTS_TEAM_ROUTES.getContextState: {
      const input = parseProjectIdInput(body);
      requireProject(input.projectId);
      return json(200, services.projectIntelligence.getContextState(input.projectId));
    }
    case PROJECTS_TEAM_ROUTES.saveContextState: {
      const input = parseSaveProjectContextStateInput(body);
      requireProject(input.projectId);
      return json(200, services.projectIntelligence.saveContextState(input));
    }

    // ── Boss Bot ─────────────────────────────────────────────────────────────
    case PROJECTS_TEAM_ROUTES.getBossBotDashboard: {
      const input = parseBossBotProjectInput(body);
      requireProject(input.projectId);
      return json(200, services.bossBot.getDashboard(input.projectId));
    }
    case PROJECTS_TEAM_ROUTES.sendBossBotMessage: {
      const input = parseSendBossBotMessageInput(body);
      requireProject(input.projectId);
      return json(200, await services.bossBot.sendMessage(input));
    }
    case PROJECTS_TEAM_ROUTES.resolveBossBotApproval: {
      const input = parseResolveBossBotApprovalInput(body);
      requireProject(input.projectId);
      const dashboard = services.bossBot.getDashboard(input.projectId);
      if (!dashboard.approvals.some((approval) => approval.id === input.approvalId)) {
        throw new HttpError(404, "Approval not found for this project.");
      }
      const actor = member.name || member.email || member.id;
      return json(200, await services.bossBot.resolveApprovalAndExecute({ ...input, resolvedBy: actor }));
    }
    case PROJECTS_TEAM_ROUTES.updateBossBotConfig: {
      const input = parseUpdateBossBotConfigInput(body);
      requireProject(input.projectId);
      return json(200, services.bossBot.updateConfig(input));
    }
    case PROJECTS_TEAM_ROUTES.clearBossBotChat: {
      const input = parseBossBotProjectInput(body);
      requireProject(input.projectId);
      services.bossBot.clearChat(input.projectId);
      return json(200, {});
    }
    case PROJECTS_TEAM_ROUTES.planBossBotObjective: {
      const input = parsePlanBossBotObjectiveInput(body);
      requireProject(input.projectId);
      return json(200, await services.bossBot.planObjectiveWithLlm(input));
    }
    case PROJECTS_TEAM_ROUTES.superviseBossBot: {
      const input = parseBossBotProjectInput(body);
      requireProject(input.projectId);
      return json(200, services.bossBot.superviseTick(input.projectId));
    }
    case PROJECTS_TEAM_ROUTES.pauseBossBotTeam: {
      const input = parseBossBotProjectInput(body);
      requireProject(input.projectId);
      return json(200, services.bossBot.pauseTeam(input.projectId));
    }
    case PROJECTS_TEAM_ROUTES.resumeBossBotTeam: {
      const input = parseBossBotProjectInput(body);
      requireProject(input.projectId);
      return json(200, services.bossBot.resumeTeam(input.projectId));
    }
    case PROJECTS_TEAM_ROUTES.verifyBossBotTask: {
      const input = parseVerifyBossBotTaskInput(body);
      requireProject(input.projectId);
      return json(200, await services.bossBot.verifyTask(input));
    }
    case PROJECTS_TEAM_ROUTES.transitionBossBotTask: {
      const input = parseTransitionBossBotTaskInput(body);
      requireProject(input.projectId);
      return json(200, services.bossBot.transitionTask(input));
    }
    case PROJECTS_TEAM_ROUTES.cancelBossBotTask: {
      const input = parseCancelBossBotTaskInput(body);
      requireProject(input.projectId);
      return json(200, services.bossBot.cancelTask(input));
    }
    case PROJECTS_TEAM_ROUTES.analyzeBossBotMessages: {
      const input = parseAnalyzeBossBotMessagesInput(body);
      requireProject(input.projectId);
      return json(200, await services.bossBot.analyzeMessagesWithLlm(input));
    }
    case PROJECTS_TEAM_ROUTES.refreshBossBotHealth: {
      const input = parseBossBotProjectInput(body);
      requireProject(input.projectId);
      return json(200, services.bossBot.refreshHealth(input.projectId));
    }
    case PROJECTS_TEAM_ROUTES.createBossBotRealAgent: {
      const input = parseCreateRealProjectAgentInput(body);
      requireProject(input.projectId);
      return json(200, await services.bossBot.createRealAgent(input));
    }
    case PROJECTS_TEAM_ROUTES.createBossBotRealChannel: {
      const input = parseCreateRealProjectChannelInput(body);
      requireProject(input.projectId);
      return json(200, await services.bossBot.createRealChannel(input));
    }
    case PROJECTS_TEAM_ROUTES.delegateBossBotAgent: {
      const input = parseDelegateToRealAgentInput(body);
      requireProject(input.projectId);
      return json(200, await services.bossBot.delegateToAgent(input));
    }
    case PROJECTS_TEAM_ROUTES.evaluateBossBotAction: {
      const input = parseEvaluateBossBotActionInput(body);
      requireProject(input.projectId);
      return json(200, services.bossBot.evaluateAction(input));
    }
    case PROJECTS_TEAM_ROUTES.listBossBotBots: {
      const input = parseBossBotProjectInput(body);
      requireProject(input.projectId);
      return json(200, services.bossBot.listBots(input.projectId));
    }
    case PROJECTS_TEAM_ROUTES.enrollBossBotBot: {
      const input = parseEnrollBossBotMemberInput(body);
      requireProject(input.projectId);
      return json(200, services.bossBot.enrollBot(input));
    }
    case PROJECTS_TEAM_ROUTES.createBossBotSpecialistBot: {
      const input = parseCreateSpecialistBotInput(body);
      requireProject(input.projectId);
      return json(200, services.bossBot.createSpecialistBot(input));
    }
    case PROJECTS_TEAM_ROUTES.setBossBotBotEnabled: {
      const input = parseSetBossBotMemberEnabledInput(body);
      requireProject(input.projectId);
      return json(200, services.bossBot.setBotEnabled(input));
    }
    case PROJECTS_TEAM_ROUTES.createBossBotTask: {
      const input = parseCreateBossBotTaskInput(body);
      requireProject(input.projectId);
      return json(200, services.bossBot.createTask(input));
    }
    case PROJECTS_TEAM_ROUTES.assignBossBotTask: {
      const input = parseAssignBossBotTaskInput(body);
      requireProject(input.projectId);
      return json(200, services.bossBot.assignTask(input));
    }
    case PROJECTS_TEAM_ROUTES.addBossBotMemory: {
      const input = parseAddBossBotMemoryInput(body);
      requireProject(input.projectId);
      return json(200, services.bossBot.addMemory(input));
    }
    case PROJECTS_TEAM_ROUTES.exportBossBotLesson: {
      const input = parseExportBossBotLessonInput(body);
      requireProject(input.projectId);
      return json(200, services.bossBot.exportCrossProjectLesson(input));
    }
    case PROJECTS_TEAM_ROUTES.listBossBotLessons: {
      const input = parseListBossBotLessonsInput(body);
      requireProject(input.projectId);
      return json(200, services.bossBot.listCrossProjectLessons(input.projectId));
    }
    default:
      return "unmatched";
  }
}
