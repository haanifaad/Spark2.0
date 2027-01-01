// @vitest-environment node

import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import {
  DIAGNOSTICS_CAPABILITY,
  KNOWLEDGE_CAPABILITY,
  MODEL_ROUTER_CAPABILITY,
  OPENMAUS_RUNTIME_CAPABILITY,
  RECIPES_CAPABILITY,
  SPARK_FEATURES_ROUTES,
} from "@spark/contracts/team-protocol/spark-features-v1";
import { describe, expect, it } from "vitest";
import { HttpError } from "./http-error";
import type { TeamApiRequestContext } from "./request-context";
import { routeSparkFeatures } from "./route-spark-features";

function createContext(
  pathname: string,
  body: Record<string, unknown>,
  role: "owner" | "admin" | "member" = "member",
  agentLevel: TeamApiRequestContext["agentLevel"] = () => "chat",
): { context: TeamApiRequestContext; responseBody: () => { status: number; value: unknown } | null } {
  const req = Readable.from([JSON.stringify(body)]) as unknown as IncomingMessage;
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
    capabilities: new Set([
      OPENMAUS_RUNTIME_CAPABILITY,
      KNOWLEDGE_CAPABILITY,
      MODEL_ROUTER_CAPABILITY,
      RECIPES_CAPABILITY,
      DIAGNOSTICS_CAPABILITY,
    ]),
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
    agentLevel,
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

function fakeAgents() {
  return {
    guardrails: {
      getProfile: (agentId: string) => ({
        agentId,
        profile: "workspace-safe" as const,
        maxCommandsPerTurn: null,
        allowNetwork: true,
        updatedAt: "",
      }),
      setProfile: () => ({
        agentId: "a1",
        profile: "workspace-safe" as const,
        maxCommandsPerTurn: null,
        allowNetwork: true,
        updatedAt: "",
      }),
      listTurnAudits: () => [],
    },
    modelRouter: {
      getPolicy: () => ({ enabled: false, fastModel: "", codingModel: "", deepModel: "" }),
      setPolicy: () => ({ enabled: true, fastModel: "", codingModel: "", deepModel: "" }),
      classifyPrompt: () => ({ tier: "fast" as const, rationale: "ok", targetModel: null }),
      listFailovers: () => [],
    },
    knowledge: {
      listCollections: () => [],
      createCollection: () => ({
        id: "c1",
        name: "Test",
        description: "",
        documentCount: 0,
        chunkCount: 0,
        createdAt: "",
        updatedAt: "",
      }),
      deleteCollection: () => {},
      listDocuments: () => [],
      addDocument: () => ({
        id: "d1",
        collectionId: "c1",
        title: "Doc",
        sourcePath: null,
        byteLength: 4,
        chunkCount: 1,
        createdAt: "",
      }),
      removeDocument: () => {},
      attachCollectionToAgent: () => [],
      listAgentCollections: () => [],
      search: () => [],
    },
    exportSparkRecipe: () => ({
      format: "sparkrecipe-v1" as const,
      exportedAt: "",
      agent: {
        name: "Agent",
        title: "",
        description: "",
        provider: "codex",
        model: "gpt-5.4",
        reasoningEffort: "medium",
        guardrailProfile: "workspace-safe" as const,
      },
      workflows: [],
    }),
    previewSparkRecipe: () => ({ valid: true, workflowCount: 0, errors: [] }),
    importSparkRecipe: async () => ({ agentId: "new-1", agentName: "Imported", workflowsCreated: 0 }),
    eventAutomations: {
      listDefinitions: () => [],
      saveDefinition: () => ({
        id: "a1",
        name: "Auto",
        code: "return;",
        enabled: true,
        state: null,
        checkpoint: null,
        updatedAt: "",
      }),
      getPersisted: () => ({
        id: "a1",
        name: "Auto",
        code: "return;",
        enabled: true,
        state: null,
        checkpoint: null,
        updatedAt: "",
      }),
      dispatch: () => ({ action: "quiet" as const, state: null, checkpoint: null, runId: "r1" }),
      simulate: () => ({ action: "quiet" as const, state: null, checkpoint: null, runId: "r2" }),
    },
    teamIncidents: {
      listAll: () => [],
      markRetried: () => ({
        id: "i1",
        chiefAgentId: "chief",
        agentId: "a1",
        threadId: "t1",
        reason: "err",
        status: "retrying" as const,
        retryCount: 1,
        createdAt: "",
        updatedAt: "",
      }),
      resolve: () => ({
        id: "i1",
        chiefAgentId: "chief",
        agentId: "a1",
        threadId: "t1",
        reason: "err",
        status: "resolved" as const,
        retryCount: 0,
        createdAt: "",
        updatedAt: "",
      }),
    },
    burstCoordinator: {
      listJobs: () => [],
      createJob: () => ({
        id: "b1",
        agentId: "a1",
        parentThreadId: "t1",
        instructions: "",
        maxConcurrent: 2,
        parts: [],
        createdAt: "",
      }),
      buildMergePrompt: () => "",
    },
    savedRecipes: {
      list: () => [],
      remove: () => {},
    },
    decisionRouter: {
      getConfig: () => ({ enabled: true, provider: "jev" as const, apiKey: "real-secret-key" }),
      setConfig: (input: { enabled: boolean; provider: "jev"; apiKey: string }) => input,
    },
  } as unknown as Parameters<typeof routeSparkFeatures>[1];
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

describe("routeSparkFeatures authorization", () => {
  it("rejects non-admin members with 403 on admin and code-execution routes", async () => {
    const agents = fakeAgents();
    const cases: Array<[string, Record<string, unknown>]> = [
      [SPARK_FEATURES_ROUTES.saveEventAutomation, { id: "a1", name: "Auto", code: "return;" }],
      [SPARK_FEATURES_ROUTES.dispatchEventAutomation, { automationId: "a1", eventId: "e1", type: "ping" }],
      [SPARK_FEATURES_ROUTES.simulateEventAutomation, { automationId: "a1", eventId: "e1", type: "ping" }],
      [SPARK_FEATURES_ROUTES.getDecisionRouterConfig, {}],
      [SPARK_FEATURES_ROUTES.setDecisionRouterConfig, { enabled: true, provider: "jev", apiKey: "k" }],
      [
        SPARK_FEATURES_ROUTES.routeChannelAuto,
        { channelName: "#general", messageText: "hi", fallbackLeadId: "a1", candidates: [] },
      ],
      [SPARK_FEATURES_ROUTES.importRecipe, { bundleJson: "{}" }],
      [SPARK_FEATURES_ROUTES.createCollection, { name: "Docs" }],
      [SPARK_FEATURES_ROUTES.searchKnowledge, { query: "secret" }],
      [SPARK_FEATURES_ROUTES.setRouterPolicy, { enabled: true, fastModel: "a", codingModel: "b", deepModel: "c" }],
      [SPARK_FEATURES_ROUTES.retryTeamIncident, { incidentId: "i1" }],
      [SPARK_FEATURES_ROUTES.createBurstJob, { agentId: "a1", parentThreadId: "t1", instructions: "", parts: [] }],
      [SPARK_FEATURES_ROUTES.deleteSavedRecipe, { recipeId: "r1" }],
      [SPARK_FEATURES_ROUTES.runDoctor, {}],
      [SPARK_FEATURES_ROUTES.runSentinel, {}],
    ];

    for (const [pathname, body] of cases) {
      const { context } = createContext(pathname, body, "member");
      await expectHttpStatus(routeSparkFeatures(context, agents), 403);
    }
  });

  it("redacts stored DecisionRouter apiKey for admin reads and blocks hidden agents and disallowed imports", async () => {
    const agents = fakeAgents();

    const adminRead = createContext(SPARK_FEATURES_ROUTES.getDecisionRouterConfig, {}, "owner");
    expect(await routeSparkFeatures(adminRead.context, agents)).toBe("handled");
    expect(adminRead.responseBody()).toEqual({
      status: 200,
      value: { enabled: true, provider: "jev", apiKey: "********" },
    });

    const hiddenSearch = createContext(
      SPARK_FEATURES_ROUTES.searchKnowledge,
      { agentId: "hidden-agent", query: "hi" },
      "member",
    );
    await expectHttpStatus(routeSparkFeatures(hiddenSearch.context, agents, new Set(["hidden-agent"])), 404);

    const hiddenImport = createContext(SPARK_FEATURES_ROUTES.importRecipe, { bundleJson: "{}" }, "owner");
    await expectHttpStatus(
      routeSparkFeatures(hiddenImport.context, agents, new Set(), () => true),
      400,
    );
  });
});
