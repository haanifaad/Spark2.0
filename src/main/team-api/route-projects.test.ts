// @vitest-environment node

import { mkdtempSync, rmSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Readable } from "node:stream";
import { PROJECTS_TEAM_CAPABILITY, PROJECTS_TEAM_ROUTES } from "@spark/contracts/team-protocol/projects-v1";
import { afterEach, describe, expect, it } from "vitest";
import { migration as migration0094 } from "../../backend/migrations/0094-projects-core";
import { migration as migration0095 } from "../../backend/migrations/0095-project-intelligence";
import { migration as migration0096 } from "../../backend/migrations/0096-boss-bot";
import { migration as migration0097 } from "../../backend/migrations/0097-boss-bot-chat";
import { migration as migration0100 } from "../../backend/migrations/0100-boss-bot-hardening";
import { BossBotService } from "../../backend/projects/boss-bot-service";
import { BossBotStore } from "../../backend/projects/boss-bot-store";
import { ProjectIntelligenceStore } from "../../backend/projects/project-intelligence-store";
import { ProjectStore } from "../../backend/projects/project-store";
import { HttpError } from "./http-error";
import type { TeamApiRequestContext } from "./request-context";
import { routeProjects } from "./route-projects";

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function makeServices() {
  const db = new DatabaseSync(":memory:");
  const now = new Date().toISOString();
  migration0094.up(db, now);
  migration0095.up(db, now);
  migration0096.up(db, now);
  migration0097.up(db, now);
  migration0100.up(db, now);
  const projects = new ProjectStore(db);
  const projectIntelligence = new ProjectIntelligenceStore(db, projects);
  const bossBot = new BossBotService({ db, projects, intel: projectIntelligence });
  return { db, projects, projectIntelligence, bossBot };
}

function createContext(
  pathname: string,
  body: unknown,
  role: "owner" | "admin" | "member" = "member",
  includeCapability = true,
): { context: TeamApiRequestContext; responseBody: () => { status: number; value: unknown } | null } {
  const payload = typeof body === "string" ? body : JSON.stringify(body);
  const req = Readable.from([payload]) as unknown as IncomingMessage;
  req.method = "POST";
  req.url = pathname;
  req.headers = {};
  let captured: { status: number; value: unknown } | null = null;
  const context: TeamApiRequestContext = {
    request: req,
    response: {} as ServerResponse,
    method: "POST",
    url: new URL(pathname, "http://127.0.0.1"),
    protocol: 10,
    capabilities: new Set(includeCapability ? [PROJECTS_TEAM_CAPABILITY] : []),
    member: {
      id: "member-1",
      name: "Test User",
      email: "tester@example.test",
      username: "tester",
      role,
      disabled: false,
      createdAt: "2026-01-01T00:00:00.000Z",
    },
    token: "tok",
    sessionId: "sess-1",
    sessionExpiresAt: "2027-01-01T00:00:00.000Z",
    fromChrome: false,
    sentMessage: () => {},
    agentLevel: () => "chat",
    json: (status, value) => {
      captured = { status, value };
      return "handled";
    },
    empty: (status) => {
      captured = { status, value: null };
      return "handled";
    },
  };
  return { context, responseBody: () => captured };
}

async function expectHttpStatus(promise: Promise<unknown>, status: number) {
  let caught: unknown = null;
  try {
    await promise;
  } catch (err) {
    caught = err;
  }
  expect(caught).toBeInstanceOf(HttpError);
  expect((caught as HttpError).status).toBe(status);
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe("routeProjects authorization and tenant isolation", () => {
  it("rejects non-admin members with 403 on all mutation and Boss Bot routes", async () => {
    const services = makeServices();
    const cases: Array<[string, Record<string, unknown>]> = [
      [PROJECTS_TEAM_ROUTES.create, { name: "P1", folders: [] }],
      [PROJECTS_TEAM_ROUTES.archive, { projectId: "p1" }],
      [PROJECTS_TEAM_ROUTES.delete, { projectId: "p1" }],
      [PROJECTS_TEAM_ROUTES.createTask, { projectId: "p1", title: "Task" }],
      [PROJECTS_TEAM_ROUTES.getBossBotDashboard, { projectId: "p1" }],
      [PROJECTS_TEAM_ROUTES.sendBossBotMessage, { projectId: "p1", text: "status" }],
      [PROJECTS_TEAM_ROUTES.resolveBossBotApproval, { projectId: "p1", approvalId: "a1", decision: "approve" }],
      [PROJECTS_TEAM_ROUTES.updateBossBotConfig, { projectId: "p1", permissionPreset: "full-power" }],
      [PROJECTS_TEAM_ROUTES.clearBossBotChat, { projectId: "p1" }],
    ];
    for (const [pathname, body] of cases) {
      const { context } = createContext(pathname, body, "member");
      await expectHttpStatus(routeProjects(context, services), 403);
    }
    services.db.close();
  });

  it("redacts host filesystem paths and hides archived projects from non-admin members", async () => {
    const services = makeServices();
    const secretHostDir = makeTempDir("spark-team-secret-path-");
    const active = services.projects.create({ name: "ActiveProj", folders: [secretHostDir] });
    services.projects.addExclusion(active.id, join(secretHostDir, "private"));
    const archived = services.projects.create({ name: "OldProj", folders: [secretHostDir] });
    services.projects.archive(archived.id);

    const memberList = createContext(PROJECTS_TEAM_ROUTES.list, { includeArchived: true }, "member");
    expect(await routeProjects(memberList.context, services)).toBe("handled");
    const listPayload = memberList.responseBody()!.value as Array<{
      id: string;
      primaryFolderPath: string | null;
      exclusions: string[];
      folders: Array<{ name: string; path: string }>;
    }>;
    expect(listPayload).toHaveLength(1);
    expect(listPayload[0]?.id).toBe(active.id);
    expect(listPayload[0]?.primaryFolderPath).toBeNull();
    expect(listPayload[0]?.exclusions).toEqual([]);
    expect(listPayload[0]?.folders[0]?.path).toBe(listPayload[0]?.folders[0]?.name);
    expect(JSON.stringify(listPayload)).not.toContain(secretHostDir);

    const archivedGet = createContext(PROJECTS_TEAM_ROUTES.get, { projectId: archived.id }, "member");
    await expectHttpStatus(routeProjects(archivedGet.context, services), 404);
    services.db.close();
  });

  it("supports admin create -> task -> Boss Bot dashboard -> cross-project approval isolation -> archive", async () => {
    const services = makeServices();
    const repo = makeTempDir("spark-team-admin-repo-");

    const createCall = createContext(
      PROJECTS_TEAM_ROUTES.create,
      { name: "TeamProjA", folders: [repo] },
      "owner",
    );
    expect(await routeProjects(createCall.context, services)).toBe("handled");
    const projA = createCall.responseBody()!.value as { id: string };
    const projB = services.projects.create({ name: "TeamProjB", folders: [repo] });
    services.bossBot.ensureForProject(projB.id);

    const approvalInB = new BossBotStore(services.db).createApproval({
      projectId: projB.id,
      actionKind: "delete_project_file",
      title: "Delete test file",
      summary: "unit test approval",
      targetRef: "foo.txt",
      rationale: "tenant isolation test",
    });

    const crossResolve = createContext(
      PROJECTS_TEAM_ROUTES.resolveBossBotApproval,
      { projectId: projA.id, approvalId: approvalInB.id, decision: "approved" },
      "admin",
    );
    await expectHttpStatus(routeProjects(crossResolve.context, services), 404);

    const taskCall = createContext(
      PROJECTS_TEAM_ROUTES.createTask,
      { projectId: projA.id, title: "Verify Team API" },
      "admin",
    );
    expect(await routeProjects(taskCall.context, services)).toBe("handled");

    const dashCall = createContext(
      PROJECTS_TEAM_ROUTES.getBossBotDashboard,
      { projectId: projA.id },
      "admin",
    );
    expect(await routeProjects(dashCall.context, services)).toBe("handled");
    const dash = dashCall.responseBody()!.value as { config: { name: string } };
    expect(dash.config.name).toBe("Boss Bot");

    const archiveCall = createContext(PROJECTS_TEAM_ROUTES.archive, { projectId: projA.id }, "admin");
    expect(await routeProjects(archiveCall.context, services)).toBe("handled");

    const badJson = createContext(PROJECTS_TEAM_ROUTES.list, "{not-json", "member");
    await expectHttpStatus(routeProjects(badJson.context, services), 400);

    const missingCap = createContext(PROJECTS_TEAM_ROUTES.list, {}, "member", false);
    await expectHttpStatus(routeProjects(missingCap.context, services), 400);
    services.db.close();
  });

  it("supports remote events, rules, X-Ray, review comments, context state, and Boss Bot controls with member gating", async () => {
    const services = makeServices();
    const repo = makeTempDir("spark-team-full-");
    const project = services.projects.create({ name: "RemoteFull", folders: [repo] });
    services.bossBot.ensureForProject(project.id);

    // Non-admin members are blocked from sensitive mutations/rules/X-Ray runs/Boss Bot controls
    for (const [route, payload] of [
      [PROJECTS_TEAM_ROUTES.listRules, { projectId: project.id }],
      [PROJECTS_TEAM_ROUTES.addRule, { projectId: project.id, effect: "deny", targetKind: "command", pattern: "rm" }],
      [PROJECTS_TEAM_ROUTES.runXRay, { projectId: project.id }],
      [PROJECTS_TEAM_ROUTES.pauseBossBotTeam, { projectId: project.id }],
      [PROJECTS_TEAM_ROUTES.resumeBossBotTeam, { projectId: project.id }],
      [PROJECTS_TEAM_ROUTES.superviseBossBot, { projectId: project.id }],
      [PROJECTS_TEAM_ROUTES.evaluateBossBotAction, { projectId: project.id, actionKind: "assign_task" }],
      [PROJECTS_TEAM_ROUTES.listBossBotBots, { projectId: project.id }],
      [PROJECTS_TEAM_ROUTES.addBossBotMemory, { projectId: project.id, kind: "architecture", title: "T", content: "C" }],
      [PROJECTS_TEAM_ROUTES.listBossBotLessons, { projectId: project.id }],
    ] as const) {
      const ctx = createContext(route, payload, "member");
      await expectHttpStatus(routeProjects(ctx.context, services), 403);
    }

    // Admin exercises full remote parity
    const addRule = createContext(
      PROJECTS_TEAM_ROUTES.addRule,
      { projectId: project.id, effect: "deny", targetKind: "command", pattern: "rm -rf" },
      "admin",
    );
    expect(await routeProjects(addRule.context, services)).toBe("handled");
    const rule = addRule.responseBody()!.value as { id: string; pattern: string };
    expect(rule.pattern).toBe("rm -rf");

    const listRules = createContext(PROJECTS_TEAM_ROUTES.listRules, { projectId: project.id }, "admin");
    expect(await routeProjects(listRules.context, services)).toBe("handled");
    expect(listRules.responseBody()!.value as unknown[]).toHaveLength(1);

    const runXRay = createContext(PROJECTS_TEAM_ROUTES.runXRay, { projectId: project.id }, "admin");
    expect(await routeProjects(runXRay.context, services)).toBe("handled");

    const addComment = createContext(
      PROJECTS_TEAM_ROUTES.addReviewComment,
      { projectId: project.id, filePath: "src/app.ts", body: "Check edge case" },
      "admin",
    );
    expect(await routeProjects(addComment.context, services)).toBe("handled");
    const comment = addComment.responseBody()!.value as { id: string };

    const updateComment = createContext(
      PROJECTS_TEAM_ROUTES.updateReviewComment,
      { projectId: project.id, commentId: comment.id, status: "resolved" },
      "admin",
    );
    expect(await routeProjects(updateComment.context, services)).toBe("handled");

    const saveCtx = createContext(
      PROJECTS_TEAM_ROUTES.saveContextState,
      { projectId: project.id, activeTab: "xray", lastPromptDraft: "run verify" },
      "admin",
    );
    expect(await routeProjects(saveCtx.context, services)).toBe("handled");

    const pause = createContext(PROJECTS_TEAM_ROUTES.pauseBossBotTeam, { projectId: project.id }, "admin");
    expect(await routeProjects(pause.context, services)).toBe("handled");
    expect((pause.responseBody()!.value as { status: string }).status).toBe("paused");

    const resume = createContext(PROJECTS_TEAM_ROUTES.resumeBossBotTeam, { projectId: project.id }, "admin");
    expect(await routeProjects(resume.context, services)).toBe("handled");

    const events = createContext(PROJECTS_TEAM_ROUTES.listEvents, { projectId: project.id }, "member");
    expect(await routeProjects(events.context, services)).toBe("handled");
    expect((events.responseBody()!.value as unknown[]).length).toBeGreaterThan(0);

    // Newly migrated remote Boss Bot routes work for admins
    const evalCall = createContext(
      PROJECTS_TEAM_ROUTES.evaluateBossBotAction,
      { projectId: project.id, actionKind: "assign_task" },
      "admin",
    );
    expect(await routeProjects(evalCall.context, services)).toBe("handled");
    expect((evalCall.responseBody()!.value as { decision: string }).decision).toBe("allow");

    const addMem = createContext(
      PROJECTS_TEAM_ROUTES.addBossBotMemory,
      { projectId: project.id, kind: "architecture", title: "API", content: "REST v1" },
      "admin",
    );
    expect(await routeProjects(addMem.context, services)).toBe("handled");

    // Remote approval resolution records authenticated Team member as resolvedBy
    const apr = services.bossBot.store.createApproval({
      projectId: project.id,
      actionKind: "change_project_permissions",
      title: "Switch preset",
      summary: "Switch to read-only",
      payloadJson: JSON.stringify({ previousPreset: "inherit", guardrailPreset: "read-only" }),
      rationale: "Audit test",
    });
    const resolveCall = createContext(
      PROJECTS_TEAM_ROUTES.resolveBossBotApproval,
      { projectId: project.id, approvalId: apr.id, decision: "approved" },
      "admin",
    );
    expect(await routeProjects(resolveCall.context, services)).toBe("handled");
    expect((resolveCall.responseBody()!.value as { resolvedBy?: string; executionStatus?: string }).resolvedBy).toBe("Test User");
    expect((resolveCall.responseBody()!.value as { executionStatus?: string }).executionStatus).toBe("executed");

    services.db.close();
  });
});
