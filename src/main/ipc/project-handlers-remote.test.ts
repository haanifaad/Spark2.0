// @vitest-environment node

import { mkdtempSync, rmSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Readable } from "node:stream";
import { PROJECTS_TEAM_CAPABILITY, PROJECTS_TEAM_ROUTES } from "@spark/contracts/team-protocol/projects-v1";
import { Effect } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";
import { migration as migration0094 } from "../../backend/migrations/0094-projects-core";
import { migration as migration0095 } from "../../backend/migrations/0095-project-intelligence";
import { migration as migration0096 } from "../../backend/migrations/0096-boss-bot";
import { migration as migration0097 } from "../../backend/migrations/0097-boss-bot-chat";
import { migration as migration0100 } from "../../backend/migrations/0100-boss-bot-hardening";
import { BossBotService } from "../../backend/projects/boss-bot-service";
import { ProjectIntelligenceStore } from "../../backend/projects/project-intelligence-store";
import { ProjectStore } from "../../backend/projects/project-store";
import { routeProjects } from "../team-api/route-projects";
import type { TeamApiRequestContext } from "../team-api/request-context";
import { type ProjectsRemoteServers, projectIpcHandlers } from "./project-handlers";

const { invokedHandlers, fakeHandle } = vi.hoisted(() => {
  const map = new Map<string, (_event: unknown, arg: unknown) => Promise<unknown>>();
  return {
    invokedHandlers: map,
    fakeHandle: (channel: string, fn: (_event: unknown, arg: unknown) => Promise<unknown>) => {
      map.set(channel, fn);
    },
  };
});

vi.mock("electron", () => ({
  app: { isPackaged: false, getPath: () => "" },
  ipcMain: {
    handle: fakeHandle,
    removeHandler: vi.fn(),
  },
}));

vi.mock("../trusted-ipc", async () => {
  return {
    handleTrusted: (
      channel: string,
      decodeOrFn: ((v: unknown) => unknown) | (() => unknown),
      maybeImpl?: (payload: unknown) => unknown,
    ) => {
      invokedHandlers.set(channel, async (_event, arg) => {
        if (maybeImpl) {
          const decoded = (decodeOrFn as (v: unknown) => unknown)(arg);
          return await maybeImpl(decoded);
        }
        return await (decodeOrFn as () => unknown)();
      });
    },
    handleTrustedWithEvent: vi.fn(),
  };
});

const tempDirs: string[] = [];
function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function makeStack() {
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

function invokeRouteThroughTeamApi(
  pathname: string,
  body: unknown,
  services: ReturnType<typeof makeStack>,
  role: "owner" | "admin" | "member" = "owner",
): Promise<unknown> {
  return (async () => {
    const req = Readable.from([JSON.stringify(body ?? {})]) as unknown as IncomingMessage;
    req.method = "POST";
    req.url = pathname;
    req.headers = {};
    let responseValue: unknown;
    const context: TeamApiRequestContext = {
      request: req,
      response: {} as ServerResponse,
      method: "POST",
      url: new URL(pathname, "http://127.0.0.1"),
      protocol: 10,
      capabilities: new Set([PROJECTS_TEAM_CAPABILITY]),
      member: {
        id: "m1",
        name: "Owner",
        email: "owner@example.test",
        username: "owner",
        role,
        disabled: false,
        createdAt: "2026-01-01T00:00:00.000Z",
      },
      token: "t",
      sessionId: "s",
      sessionExpiresAt: "2027-01-01T00:00:00.000Z",
      fromChrome: false,
      sentMessage: () => {},
      agentLevel: () => "chat",
      json: (_status, value) => {
        responseValue = value;
        return "handled";
      },
      empty: () => {
        responseValue = undefined;
        return "handled";
      },
    };
    await routeProjects(context, services);
    return responseValue;
  })();
}

afterEach(() => {
  invokedHandlers.clear();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe("projectIpcHandlers remote Teams parity (BUG-013)", () => {
  it("isolates local vs remote server scopes and round-trips through Team API routeProjects", async () => {
    const local = makeStack();
    const remote = makeStack();
    const localRepo = makeTempDir("spark-local-proj-");
    const remoteRepo = makeTempDir("spark-remote-proj-");

    local.projects.create({ name: "Local Only", folders: [localRepo] });
    const remoteCreated = remote.projects.create({ name: "Remote Alpha", folders: [remoteRepo] });
    remote.bossBot.ensureForProject(remoteCreated.id);

    const remoteServers: ProjectsRemoteServers = {
      supportsCapability: (serverId, cap) => serverId === "srv-remote-v1" && cap === PROJECTS_TEAM_CAPABILITY,
      request: (_serverId, path, decoder, init) =>
        Effect.tryPromise({
          try: async () => decoder(await invokeRouteThroughTeamApi(path, init?.body, remote, "member")),
          catch: (err) => err as never,
        }),
    };

    const fakeService = {
      projects: local.projects,
      projectIntelligence: local.projectIntelligence,
      bossBot: local.bossBot,
      listAgents: () => [],
      createAgent: vi.fn() as never,
      sendMessage: vi.fn() as never,
      channels: { store: { list: () => [] }, command: vi.fn() } as never,
    };

    const handlers = projectIpcHandlers({
      service: fakeService,
      remoteServers,
      getMainWindow: () => null,
    });
    handlers.projects.list("projects:list");
    handlers.projects.createTask("projects:create-task");
    handlers.bossBot.getDashboard("boss-bot:get-dashboard");

    // 1. Local scope sees only local project
    const localList = (await invokedHandlers.get("projects:list")!(null, {
      serverId: "local",
      payload: null,
    })) as Array<{ name: string }>;
    expect(localList.map((p) => p.name)).toEqual(["Local Only"]);

    // 2. Remote host with projects-v1 capability sees redacted remote project (never local projects)
    const remoteList = (await invokedHandlers.get("projects:list")!(null, {
      serverId: "srv-remote-v1",
      payload: null,
    })) as Array<{ name: string; primaryFolderPath: string | null }>;
    expect(remoteList).toHaveLength(1);
    expect(remoteList[0]?.name).toBe("Remote Alpha");
    expect(remoteList[0]?.primaryFolderPath).toBeNull();

    // 3. Legacy remote host without projects-v1 capability rejects cleanly
    await expect(
      invokedHandlers.get("projects:list")!(null, {
        serverId: "srv-legacy",
        payload: null,
      }),
    ).rejects.toThrow(/Projects are not supported/i);

    // 4. Member role trying admin-only createTask / getBossBotDashboard over remote IPC gets rejected
    await expect(
      invokedHandlers.get("projects:create-task")!(null, {
        serverId: "srv-remote-v1",
        payload: { projectId: remoteCreated.id, title: "Injected task" },
      }),
    ).rejects.toThrow();

    expect(Object.values(PROJECTS_TEAM_ROUTES).length).toBe(60);
    local.db.close();
    remote.db.close();
  });
});
