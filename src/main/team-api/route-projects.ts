import type { IncomingMessage } from "node:http";
import {
  parseBossBotProjectInput,
  parseResolveBossBotApprovalInput,
  parseSendBossBotMessageInput,
  parseUpdateBossBotConfigInput,
} from "@spark/contracts/ipc-boss-bot";
import {
  type ProjectSummary,
  parseCreateProjectInput,
  parseCreateProjectTaskInput,
  parseProjectIdInput,
} from "@spark/contracts/ipc-projects";
import { isDynamicRecord } from "@spark/contracts/runtime-values";
import { PROJECTS_TEAM_CAPABILITY, PROJECTS_TEAM_ROUTES } from "@spark/contracts/team-protocol/projects-v1";
import { sourceText } from "@spark/i18n/source";
import type { BossBotService } from "../../backend/projects/boss-bot-service";
import type { ProjectIntelligenceStore } from "../../backend/projects/project-intelligence-store";
import type { ProjectStore } from "../../backend/projects/project-store";
import { readBodyWithin } from "../http-body";
import { HttpError } from "./http-error";
import type { RouteOutcome, TeamApiRequestContext } from "./request-context";
import { JSON_LIMIT, requireAdmin } from "./request-helpers";

const PROJECT_ROUTE_VALUES = new Set<string>(Object.values(PROJECTS_TEAM_ROUTES));

const ADMIN_ONLY_PROJECT_ROUTES = new Set<string>([
  PROJECTS_TEAM_ROUTES.create,
  PROJECTS_TEAM_ROUTES.archive,
  PROJECTS_TEAM_ROUTES.delete,
  PROJECTS_TEAM_ROUTES.createTask,
  PROJECTS_TEAM_ROUTES.getBossBotDashboard,
  PROJECTS_TEAM_ROUTES.sendBossBotMessage,
  PROJECTS_TEAM_ROUTES.resolveBossBotApproval,
  PROJECTS_TEAM_ROUTES.updateBossBotConfig,
  PROJECTS_TEAM_ROUTES.clearBossBotChat,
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

  if (url.pathname === PROJECTS_TEAM_ROUTES.list) {
    const includeArchived = admin && body.includeArchived === true;
    const list = services.projects.list({ includeArchived });
    return json(200, admin ? list : list.map(redactHostPaths));
  }
  if (url.pathname === PROJECTS_TEAM_ROUTES.get) {
    const input = parseProjectIdInput(body);
    const project = requireProject(input.projectId);
    return json(200, admin ? project : redactHostPaths(project));
  }
  if (url.pathname === PROJECTS_TEAM_ROUTES.create) {
    const created = services.projects.create(parseCreateProjectInput(body));
    services.bossBot.ensureForProject(created.id);
    return json(200, created);
  }
  if (url.pathname === PROJECTS_TEAM_ROUTES.archive) {
    const input = parseProjectIdInput(body);
    requireProject(input.projectId);
    return json(200, services.projects.archive(input.projectId));
  }
  if (url.pathname === PROJECTS_TEAM_ROUTES.delete) {
    const input = parseProjectIdInput(body);
    requireProject(input.projectId);
    services.projects.delete(input.projectId);
    return json(200, {});
  }
  if (url.pathname === PROJECTS_TEAM_ROUTES.listTasks) {
    const input = parseProjectIdInput(body);
    requireProject(input.projectId);
    return json(200, services.projectIntelligence.listTasks(input.projectId));
  }
  if (url.pathname === PROJECTS_TEAM_ROUTES.createTask) {
    const input = parseCreateProjectTaskInput(body);
    requireProject(input.projectId);
    return json(200, services.projectIntelligence.createTask(input));
  }
  if (url.pathname === PROJECTS_TEAM_ROUTES.listDecisions) {
    const input = parseProjectIdInput(body);
    requireProject(input.projectId);
    return json(200, services.projectIntelligence.listDecisions(input.projectId));
  }
  if (url.pathname === PROJECTS_TEAM_ROUTES.getBossBotDashboard) {
    const input = parseBossBotProjectInput(body);
    requireProject(input.projectId);
    return json(200, services.bossBot.getDashboard(input.projectId));
  }
  if (url.pathname === PROJECTS_TEAM_ROUTES.sendBossBotMessage) {
    const input = parseSendBossBotMessageInput(body);
    requireProject(input.projectId);
    return json(200, await services.bossBot.sendMessage(input));
  }
  if (url.pathname === PROJECTS_TEAM_ROUTES.resolveBossBotApproval) {
    const input = parseResolveBossBotApprovalInput(body);
    requireProject(input.projectId);
    const dashboard = services.bossBot.getDashboard(input.projectId);
    if (!dashboard.approvals.some((approval) => approval.id === input.approvalId)) {
      throw new HttpError(404, "Approval not found for this project.");
    }
    return json(200, services.bossBot.resolveApproval(input));
  }
  if (url.pathname === PROJECTS_TEAM_ROUTES.updateBossBotConfig) {
    const input = parseUpdateBossBotConfigInput(body);
    requireProject(input.projectId);
    return json(200, services.bossBot.updateConfig(input));
  }
  const input = parseBossBotProjectInput(body);
  requireProject(input.projectId);
  services.bossBot.clearChat(input.projectId);
  return json(200, {});
}
