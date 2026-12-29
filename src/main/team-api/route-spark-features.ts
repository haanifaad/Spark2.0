import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  DIAGNOSTICS_CAPABILITY,
  EMAIL_TRIAGE_CAPABILITY,
  GUARDRAILS_CAPABILITY,
  KNOWLEDGE_CAPABILITY,
  MODEL_ROUTER_CAPABILITY,
  parseAddKnowledgeDocumentInput,
  parseAgentIdInput,
  parseAttachKnowledgeCollectionInput,
  parseClassifyPromptRouteInput,
  parseCollectionIdInput,
  parseCreateKnowledgeCollectionInput,
  parseDocumentIdInput,
  parseEmailTriageBatchInput,
  parseExportRecipeInput,
  parseImportRecipeInput,
  parseListTurnAuditsInput,
  parseSearchKnowledgeInput,
  parseSetAgentGuardrailInput,
  parseSetModelRoutingPolicyInput,
  RECIPES_CAPABILITY,
  SPARK_FEATURES_ROUTES,
  SWARM_BOARD_CAPABILITY,
} from "@spark/contracts/team-protocol/spark-features-v1";
import { SWARM_TEAM_PRESETS } from "../../backend/channels/swarm-presets";
import { runDoctorChecks } from "../../backend/doctor/doctor-runner";
import { classifyEmailBatch } from "../../backend/email/email-triage";
import { runSentinelScan } from "../../backend/sentinel/sentinel-scanner";
import type { TeamApiAgents } from "./dependencies";
import { HttpError } from "./http-error";
import type { RouteOutcome, TeamApiRequestContext } from "./request-context";
import { readJson, requireAgentLevel } from "./request-helpers";

const SPARK_ROUTE_VALUES = new Set<string>(Object.values(SPARK_FEATURES_ROUTES));

export async function routeSparkFeatures(
  context: TeamApiRequestContext,
  agents: Pick<
    TeamApiAgents,
    | "guardrails"
    | "modelRouter"
    | "knowledge"
    | "exportSparkRecipe"
    | "previewSparkRecipe"
    | "importSparkRecipe"
  >,
): Promise<RouteOutcome> {
  const { method, url, capabilities, request, json } = context;
  if (method !== "POST" || !SPARK_ROUTE_VALUES.has(url.pathname)) return "unmatched";
  const body = await readJson(request);

  if (url.pathname === SPARK_FEATURES_ROUTES.getGuardrail) {
    if (!capabilities.has(GUARDRAILS_CAPABILITY)) throw new HttpError(400, "Guardrails unsupported.");
    const input = parseAgentIdInput(body);
    requireAgentLevel(context, input.agentId, "chat");
    return json(200, agents.guardrails.getProfile(input.agentId));
  }
  if (url.pathname === SPARK_FEATURES_ROUTES.setGuardrail) {
    if (!capabilities.has(GUARDRAILS_CAPABILITY)) throw new HttpError(400, "Guardrails unsupported.");
    const input = parseSetAgentGuardrailInput(body);
    requireAgentLevel(context, input.agentId, "manage");
    return json(200, agents.guardrails.setProfile(input));
  }
  if (url.pathname === SPARK_FEATURES_ROUTES.listTurnAudits) {
    if (!capabilities.has(GUARDRAILS_CAPABILITY)) throw new HttpError(400, "Guardrails unsupported.");
    const input = parseListTurnAuditsInput(body);
    requireAgentLevel(context, input.agentId, "chat");
    return json(200, agents.guardrails.listTurnAudits(input.agentId, input.turnId));
  }
  if (url.pathname === SPARK_FEATURES_ROUTES.getRouterPolicy) {
    if (!capabilities.has(MODEL_ROUTER_CAPABILITY)) throw new HttpError(400, "Model router unsupported.");
    return json(200, agents.modelRouter.getPolicy());
  }
  if (url.pathname === SPARK_FEATURES_ROUTES.setRouterPolicy) {
    if (!capabilities.has(MODEL_ROUTER_CAPABILITY)) throw new HttpError(400, "Model router unsupported.");
    return json(200, agents.modelRouter.setPolicy(parseSetModelRoutingPolicyInput(body)));
  }
  if (url.pathname === SPARK_FEATURES_ROUTES.classifyPrompt) {
    if (!capabilities.has(MODEL_ROUTER_CAPABILITY)) throw new HttpError(400, "Model router unsupported.");
    const input = parseClassifyPromptRouteInput(body);
    return json(200, agents.modelRouter.classifyPrompt(input.prompt, input.fallbackModel ?? null));
  }
  if (url.pathname === SPARK_FEATURES_ROUTES.listFailovers) {
    if (!capabilities.has(MODEL_ROUTER_CAPABILITY)) throw new HttpError(400, "Model router unsupported.");
    return json(200, agents.modelRouter.listFailovers());
  }
  if (url.pathname === SPARK_FEATURES_ROUTES.listCollections) {
    if (!capabilities.has(KNOWLEDGE_CAPABILITY)) throw new HttpError(400, "Knowledge unsupported.");
    return json(200, agents.knowledge.listCollections());
  }
  if (url.pathname === SPARK_FEATURES_ROUTES.createCollection) {
    if (!capabilities.has(KNOWLEDGE_CAPABILITY)) throw new HttpError(400, "Knowledge unsupported.");
    return json(200, agents.knowledge.createCollection(parseCreateKnowledgeCollectionInput(body)));
  }
  if (url.pathname === SPARK_FEATURES_ROUTES.deleteCollection) {
    if (!capabilities.has(KNOWLEDGE_CAPABILITY)) throw new HttpError(400, "Knowledge unsupported.");
    agents.knowledge.deleteCollection(parseCollectionIdInput(body).collectionId);
    return json(200, {});
  }
  if (url.pathname === SPARK_FEATURES_ROUTES.listDocuments) {
    if (!capabilities.has(KNOWLEDGE_CAPABILITY)) throw new HttpError(400, "Knowledge unsupported.");
    return json(200, agents.knowledge.listDocuments(parseCollectionIdInput(body).collectionId));
  }
  if (url.pathname === SPARK_FEATURES_ROUTES.addDocument) {
    if (!capabilities.has(KNOWLEDGE_CAPABILITY)) throw new HttpError(400, "Knowledge unsupported.");
    return json(200, agents.knowledge.addDocument(parseAddKnowledgeDocumentInput(body)));
  }
  if (url.pathname === SPARK_FEATURES_ROUTES.removeDocument) {
    if (!capabilities.has(KNOWLEDGE_CAPABILITY)) throw new HttpError(400, "Knowledge unsupported.");
    agents.knowledge.removeDocument(parseDocumentIdInput(body).documentId);
    return json(200, {});
  }
  if (url.pathname === SPARK_FEATURES_ROUTES.attachCollection) {
    if (!capabilities.has(KNOWLEDGE_CAPABILITY)) throw new HttpError(400, "Knowledge unsupported.");
    const input = parseAttachKnowledgeCollectionInput(body);
    requireAgentLevel(context, input.agentId, "manage");
    return json(200, agents.knowledge.attachCollectionToAgent(input.agentId, input.collectionId, input.attached));
  }
  if (url.pathname === SPARK_FEATURES_ROUTES.listAgentCollections) {
    if (!capabilities.has(KNOWLEDGE_CAPABILITY)) throw new HttpError(400, "Knowledge unsupported.");
    const input = parseAgentIdInput(body);
    requireAgentLevel(context, input.agentId, "chat");
    return json(200, agents.knowledge.listAgentCollections(input.agentId));
  }
  if (url.pathname === SPARK_FEATURES_ROUTES.searchKnowledge) {
    if (!capabilities.has(KNOWLEDGE_CAPABILITY)) throw new HttpError(400, "Knowledge unsupported.");
    const input = parseSearchKnowledgeInput(body);
    if (input.agentId) requireAgentLevel(context, input.agentId, "chat");
    return json(200, agents.knowledge.search(input));
  }
  if (url.pathname === SPARK_FEATURES_ROUTES.exportRecipe) {
    if (!capabilities.has(RECIPES_CAPABILITY)) throw new HttpError(400, "Recipes unsupported.");
    const input = parseExportRecipeInput(body);
    requireAgentLevel(context, input.agentId, "chat");
    return json(200, agents.exportSparkRecipe(input));
  }
  if (url.pathname === SPARK_FEATURES_ROUTES.previewRecipe) {
    if (!capabilities.has(RECIPES_CAPABILITY)) throw new HttpError(400, "Recipes unsupported.");
    return json(200, agents.previewSparkRecipe(parseImportRecipeInput(body).bundleJson));
  }
  if (url.pathname === SPARK_FEATURES_ROUTES.importRecipe) {
    if (!capabilities.has(RECIPES_CAPABILITY)) throw new HttpError(400, "Recipes unsupported.");
    return json(200, await agents.importSparkRecipe(parseImportRecipeInput(body)));
  }
  if (url.pathname === SPARK_FEATURES_ROUTES.listSwarmPresets) {
    if (!capabilities.has(SWARM_BOARD_CAPABILITY)) throw new HttpError(400, "Swarm presets unsupported.");
    return json(200, [...SWARM_TEAM_PRESETS]);
  }
  if (url.pathname === SPARK_FEATURES_ROUTES.runDoctor) {
    if (!capabilities.has(DIAGNOSTICS_CAPABILITY)) throw new HttpError(400, "Diagnostics unsupported.");
    return json(200, runDoctorChecks({ dataDir: tmpdir() }));
  }
  if (url.pathname === SPARK_FEATURES_ROUTES.runSentinel) {
    if (!capabilities.has(DIAGNOSTICS_CAPABILITY)) throw new HttpError(400, "Diagnostics unsupported.");
    return json(200, runSentinelScan({ dataDir: tmpdir(), outDir: join(tmpdir(), "spark-sentinel-remote") }));
  }
  if (!capabilities.has(EMAIL_TRIAGE_CAPABILITY)) throw new HttpError(400, "Email triage unsupported.");
  return json(200, classifyEmailBatch(parseEmailTriageBatchInput(body)));
}
