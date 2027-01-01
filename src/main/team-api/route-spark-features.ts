import { tmpdir } from "node:os";
import { join } from "node:path";
import type { IncomingMessage } from "node:http";
import { isDynamicRecord } from "@spark/contracts/runtime-values";
import {
  DIAGNOSTICS_CAPABILITY,
  EMAIL_TRIAGE_CAPABILITY,
  GUARDRAILS_CAPABILITY,
  KNOWLEDGE_CAPABILITY,
  MODEL_ROUTER_CAPABILITY,
  OPENMAUS_RUNTIME_CAPABILITY,
  parseAddKnowledgeDocumentInput,
  parseAgentIdInput,
  parseAttachKnowledgeCollectionInput,
  parseBurstJobIdInput,
  parseClassifyPromptRouteInput,
  parseCollectionIdInput,
  parseCreateBurstJobInput,
  parseCreateKnowledgeCollectionInput,
  parseDispatchEventAutomationInput,
  parseDocumentIdInput,
  parseEmailTriageBatchInput,
  parseExportRecipeInput,
  parseImportRecipeInput,
  parseIncidentIdInput,
  parseListTurnAuditsInput,
  parseRouteChannelAutoInput,
  parseSavedRecipeIdInput,
  parseSaveEventAutomationInput,
  parseSearchKnowledgeInput,
  parseSetAgentGuardrailInput,
  parseSetDecisionRouterConfigInput,
  parseSetModelRoutingPolicyInput,
  RECIPES_CAPABILITY,
  SPARK_FEATURES_ROUTES,
  SWARM_BOARD_CAPABILITY,
} from "@spark/contracts/team-protocol/spark-features-v1";
import { sourceText } from "@spark/i18n/source";
import { SWARM_TEAM_PRESETS } from "../../backend/channels/swarm-presets";
import { runDoctorChecks } from "../../backend/doctor/doctor-runner";
import { classifyEmailBatch } from "../../backend/email/email-triage";
import { redactDecisionRouterConfig, routeChannelSpeaker } from "../../backend/router/decision-router";
import { runSentinelScan } from "../../backend/sentinel/sentinel-scanner";
import type { TeamApiAgents } from "./dependencies";
import { readBodyWithin } from "../http-body";
import { HttpError } from "./http-error";
import type { RouteOutcome, TeamApiRequestContext } from "./request-context";
import { JSON_LIMIT, requireAdmin, requireAgentLevel } from "./request-helpers";

const SPARK_ROUTE_VALUES = new Set<string>(Object.values(SPARK_FEATURES_ROUTES));

const ADMIN_ONLY_SPARK_ROUTES = new Set<string>([
  SPARK_FEATURES_ROUTES.getRouterPolicy,
  SPARK_FEATURES_ROUTES.setRouterPolicy,
  SPARK_FEATURES_ROUTES.classifyPrompt,
  SPARK_FEATURES_ROUTES.listFailovers,
  SPARK_FEATURES_ROUTES.listCollections,
  SPARK_FEATURES_ROUTES.createCollection,
  SPARK_FEATURES_ROUTES.deleteCollection,
  SPARK_FEATURES_ROUTES.listDocuments,
  SPARK_FEATURES_ROUTES.addDocument,
  SPARK_FEATURES_ROUTES.removeDocument,
  SPARK_FEATURES_ROUTES.previewRecipe,
  SPARK_FEATURES_ROUTES.importRecipe,
  SPARK_FEATURES_ROUTES.runDoctor,
  SPARK_FEATURES_ROUTES.runSentinel,
  SPARK_FEATURES_ROUTES.listEventAutomations,
  SPARK_FEATURES_ROUTES.saveEventAutomation,
  SPARK_FEATURES_ROUTES.dispatchEventAutomation,
  SPARK_FEATURES_ROUTES.simulateEventAutomation,
  SPARK_FEATURES_ROUTES.listTeamIncidents,
  SPARK_FEATURES_ROUTES.retryTeamIncident,
  SPARK_FEATURES_ROUTES.resolveTeamIncident,
  SPARK_FEATURES_ROUTES.listBurstJobs,
  SPARK_FEATURES_ROUTES.createBurstJob,
  SPARK_FEATURES_ROUTES.buildBurstMerge,
  SPARK_FEATURES_ROUTES.listSavedRecipes,
  SPARK_FEATURES_ROUTES.deleteSavedRecipe,
  SPARK_FEATURES_ROUTES.getDecisionRouterConfig,
  SPARK_FEATURES_ROUTES.setDecisionRouterConfig,
  SPARK_FEATURES_ROUTES.routeChannelAuto,
]);

async function readFeatureJson(request: IncomingMessage) {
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
    | "eventAutomations"
    | "teamIncidents"
    | "burstCoordinator"
    | "savedRecipes"
    | "decisionRouter"
  >,
  hiddenAgentIds: ReadonlySet<string> = new Set(),
  newAgentHidden: () => boolean = () => false,
): Promise<RouteOutcome> {
  const { method, url, capabilities, member, request, json } = context;
  if (method !== "POST" || !SPARK_ROUTE_VALUES.has(url.pathname)) return "unmatched";
  if (ADMIN_ONLY_SPARK_ROUTES.has(url.pathname)) requireAdmin(member);
  const body = await readFeatureJson(request);
  const requireVisibleAgent = (agentId: string): void => {
    if (hiddenAgentIds.has(agentId)) throw new HttpError(404, sourceText("error.team.agentNotFound"));
  };

  if (url.pathname === SPARK_FEATURES_ROUTES.getGuardrail) {
    if (!capabilities.has(GUARDRAILS_CAPABILITY)) throw new HttpError(400, "Guardrails unsupported.");
    const input = parseAgentIdInput(body);
    requireVisibleAgent(input.agentId);
    requireAgentLevel(context, input.agentId, "chat");
    return json(200, agents.guardrails.getProfile(input.agentId));
  }
  if (url.pathname === SPARK_FEATURES_ROUTES.setGuardrail) {
    if (!capabilities.has(GUARDRAILS_CAPABILITY)) throw new HttpError(400, "Guardrails unsupported.");
    const input = parseSetAgentGuardrailInput(body);
    requireVisibleAgent(input.agentId);
    requireAgentLevel(context, input.agentId, "manage");
    return json(200, agents.guardrails.setProfile(input));
  }
  if (url.pathname === SPARK_FEATURES_ROUTES.listTurnAudits) {
    if (!capabilities.has(GUARDRAILS_CAPABILITY)) throw new HttpError(400, "Guardrails unsupported.");
    const input = parseListTurnAuditsInput(body);
    requireVisibleAgent(input.agentId);
    requireAgentLevel(context, input.agentId, "chat");
    return json(200, agents.guardrails.listTurnAudits(input.agentId, input.turnId));
  }
  if (url.pathname === SPARK_FEATURES_ROUTES.getRouterPolicy) {
    if (!capabilities.has(MODEL_ROUTER_CAPABILITY)) throw new HttpError(400, "Model router unsupported.");
    requireAdmin(member);
    return json(200, agents.modelRouter.getPolicy());
  }
  if (url.pathname === SPARK_FEATURES_ROUTES.setRouterPolicy) {
    if (!capabilities.has(MODEL_ROUTER_CAPABILITY)) throw new HttpError(400, "Model router unsupported.");
    requireAdmin(member);
    return json(200, agents.modelRouter.setPolicy(parseSetModelRoutingPolicyInput(body)));
  }
  if (url.pathname === SPARK_FEATURES_ROUTES.classifyPrompt) {
    if (!capabilities.has(MODEL_ROUTER_CAPABILITY)) throw new HttpError(400, "Model router unsupported.");
    requireAdmin(member);
    const input = parseClassifyPromptRouteInput(body);
    return json(200, agents.modelRouter.classifyPrompt(input.prompt, input.fallbackModel ?? null));
  }
  if (url.pathname === SPARK_FEATURES_ROUTES.listFailovers) {
    if (!capabilities.has(MODEL_ROUTER_CAPABILITY)) throw new HttpError(400, "Model router unsupported.");
    requireAdmin(member);
    return json(200, agents.modelRouter.listFailovers());
  }
  if (url.pathname === SPARK_FEATURES_ROUTES.listCollections) {
    if (!capabilities.has(KNOWLEDGE_CAPABILITY)) throw new HttpError(400, "Knowledge unsupported.");
    requireAdmin(member);
    return json(200, agents.knowledge.listCollections());
  }
  if (url.pathname === SPARK_FEATURES_ROUTES.createCollection) {
    if (!capabilities.has(KNOWLEDGE_CAPABILITY)) throw new HttpError(400, "Knowledge unsupported.");
    requireAdmin(member);
    return json(200, agents.knowledge.createCollection(parseCreateKnowledgeCollectionInput(body)));
  }
  if (url.pathname === SPARK_FEATURES_ROUTES.deleteCollection) {
    if (!capabilities.has(KNOWLEDGE_CAPABILITY)) throw new HttpError(400, "Knowledge unsupported.");
    requireAdmin(member);
    agents.knowledge.deleteCollection(parseCollectionIdInput(body).collectionId);
    return json(200, {});
  }
  if (url.pathname === SPARK_FEATURES_ROUTES.listDocuments) {
    if (!capabilities.has(KNOWLEDGE_CAPABILITY)) throw new HttpError(400, "Knowledge unsupported.");
    requireAdmin(member);
    return json(200, agents.knowledge.listDocuments(parseCollectionIdInput(body).collectionId));
  }
  if (url.pathname === SPARK_FEATURES_ROUTES.addDocument) {
    if (!capabilities.has(KNOWLEDGE_CAPABILITY)) throw new HttpError(400, "Knowledge unsupported.");
    requireAdmin(member);
    return json(200, agents.knowledge.addDocument(parseAddKnowledgeDocumentInput(body)));
  }
  if (url.pathname === SPARK_FEATURES_ROUTES.removeDocument) {
    if (!capabilities.has(KNOWLEDGE_CAPABILITY)) throw new HttpError(400, "Knowledge unsupported.");
    requireAdmin(member);
    agents.knowledge.removeDocument(parseDocumentIdInput(body).documentId);
    return json(200, {});
  }
  if (url.pathname === SPARK_FEATURES_ROUTES.attachCollection) {
    if (!capabilities.has(KNOWLEDGE_CAPABILITY)) throw new HttpError(400, "Knowledge unsupported.");
    const input = parseAttachKnowledgeCollectionInput(body);
    requireVisibleAgent(input.agentId);
    requireAgentLevel(context, input.agentId, "manage");
    return json(200, agents.knowledge.attachCollectionToAgent(input.agentId, input.collectionId, input.attached));
  }
  if (url.pathname === SPARK_FEATURES_ROUTES.listAgentCollections) {
    if (!capabilities.has(KNOWLEDGE_CAPABILITY)) throw new HttpError(400, "Knowledge unsupported.");
    const input = parseAgentIdInput(body);
    requireVisibleAgent(input.agentId);
    requireAgentLevel(context, input.agentId, "chat");
    return json(200, agents.knowledge.listAgentCollections(input.agentId));
  }
  if (url.pathname === SPARK_FEATURES_ROUTES.searchKnowledge) {
    if (!capabilities.has(KNOWLEDGE_CAPABILITY)) throw new HttpError(400, "Knowledge unsupported.");
    const input = parseSearchKnowledgeInput(body);
    if (input.agentId) {
      requireVisibleAgent(input.agentId);
      requireAgentLevel(context, input.agentId, "chat");
    } else {
      requireAdmin(member);
    }
    return json(200, agents.knowledge.search(input));
  }
  if (url.pathname === SPARK_FEATURES_ROUTES.exportRecipe) {
    if (!capabilities.has(RECIPES_CAPABILITY)) throw new HttpError(400, "Recipes unsupported.");
    const input = parseExportRecipeInput(body);
    requireVisibleAgent(input.agentId);
    requireAgentLevel(context, input.agentId, "chat");
    return json(200, agents.exportSparkRecipe(input));
  }
  if (url.pathname === SPARK_FEATURES_ROUTES.previewRecipe) {
    if (!capabilities.has(RECIPES_CAPABILITY)) throw new HttpError(400, "Recipes unsupported.");
    requireAdmin(member);
    return json(200, agents.previewSparkRecipe(parseImportRecipeInput(body).bundleJson));
  }
  if (url.pathname === SPARK_FEATURES_ROUTES.importRecipe) {
    if (!capabilities.has(RECIPES_CAPABILITY)) throw new HttpError(400, "Recipes unsupported.");
    requireAdmin(member);
    if (newAgentHidden()) throw new HttpError(400, sourceText("error.team.newAgentProviderLocalOnly"));
    return json(200, await agents.importSparkRecipe(parseImportRecipeInput(body)));
  }
  if (url.pathname === SPARK_FEATURES_ROUTES.listSwarmPresets) {
    if (!capabilities.has(SWARM_BOARD_CAPABILITY)) throw new HttpError(400, "Swarm presets unsupported.");
    return json(200, [...SWARM_TEAM_PRESETS]);
  }
  if (url.pathname === SPARK_FEATURES_ROUTES.runDoctor) {
    if (!capabilities.has(DIAGNOSTICS_CAPABILITY)) throw new HttpError(400, "Diagnostics unsupported.");
    requireAdmin(member);
    return json(200, runDoctorChecks({ dataDir: tmpdir() }));
  }
  if (url.pathname === SPARK_FEATURES_ROUTES.runSentinel) {
    if (!capabilities.has(DIAGNOSTICS_CAPABILITY)) throw new HttpError(400, "Diagnostics unsupported.");
    requireAdmin(member);
    return json(200, runSentinelScan({ dataDir: tmpdir(), outDir: join(tmpdir(), "spark-sentinel-remote") }));
  }
  if (url.pathname === SPARK_FEATURES_ROUTES.listEventAutomations) {
    if (!capabilities.has(OPENMAUS_RUNTIME_CAPABILITY)) throw new HttpError(400, "Runtime features unsupported.");
    requireAdmin(member);
    return json(200, agents.eventAutomations.listDefinitions());
  }
  if (url.pathname === SPARK_FEATURES_ROUTES.saveEventAutomation) {
    if (!capabilities.has(OPENMAUS_RUNTIME_CAPABILITY)) throw new HttpError(400, "Runtime features unsupported.");
    requireAdmin(member);
    const input = parseSaveEventAutomationInput(body);
    if (input.agentId) requireVisibleAgent(input.agentId);
    return json(200, agents.eventAutomations.saveDefinition(input));
  }
  if (url.pathname === SPARK_FEATURES_ROUTES.dispatchEventAutomation) {
    if (!capabilities.has(OPENMAUS_RUNTIME_CAPABILITY)) throw new HttpError(400, "Runtime features unsupported.");
    requireAdmin(member);
    const input = parseDispatchEventAutomationInput(body);
    const def = agents.eventAutomations.getPersisted(input.automationId);
    if (!def) throw new HttpError(404, "Event automation not found.");
    return json(200, agents.eventAutomations.dispatch(def, { id: input.eventId, type: input.type, ...(input.data ? { data: input.data } : {}) }));
  }
  if (url.pathname === SPARK_FEATURES_ROUTES.simulateEventAutomation) {
    if (!capabilities.has(OPENMAUS_RUNTIME_CAPABILITY)) throw new HttpError(400, "Runtime features unsupported.");
    requireAdmin(member);
    const input = parseDispatchEventAutomationInput(body);
    const def = agents.eventAutomations.getPersisted(input.automationId);
    if (!def) throw new HttpError(404, "Event automation not found.");
    return json(200, agents.eventAutomations.simulate(def, { id: input.eventId, type: input.type, ...(input.data ? { data: input.data } : {}) }));
  }
  if (url.pathname === SPARK_FEATURES_ROUTES.listTeamIncidents) {
    if (!capabilities.has(OPENMAUS_RUNTIME_CAPABILITY)) throw new HttpError(400, "Runtime features unsupported.");
    requireAdmin(member);
    return json(200, agents.teamIncidents.listAll());
  }
  if (url.pathname === SPARK_FEATURES_ROUTES.retryTeamIncident) {
    if (!capabilities.has(OPENMAUS_RUNTIME_CAPABILITY)) throw new HttpError(400, "Runtime features unsupported.");
    requireAdmin(member);
    return json(200, agents.teamIncidents.markRetried(parseIncidentIdInput(body).incidentId));
  }
  if (url.pathname === SPARK_FEATURES_ROUTES.resolveTeamIncident) {
    if (!capabilities.has(OPENMAUS_RUNTIME_CAPABILITY)) throw new HttpError(400, "Runtime features unsupported.");
    requireAdmin(member);
    return json(200, agents.teamIncidents.resolve(parseIncidentIdInput(body).incidentId));
  }
  if (url.pathname === SPARK_FEATURES_ROUTES.listBurstJobs) {
    if (!capabilities.has(OPENMAUS_RUNTIME_CAPABILITY)) throw new HttpError(400, "Runtime features unsupported.");
    requireAdmin(member);
    return json(200, agents.burstCoordinator.listJobs());
  }
  if (url.pathname === SPARK_FEATURES_ROUTES.createBurstJob) {
    if (!capabilities.has(OPENMAUS_RUNTIME_CAPABILITY)) throw new HttpError(400, "Runtime features unsupported.");
    requireAdmin(member);
    const input = parseCreateBurstJobInput(body);
    requireVisibleAgent(input.agentId);
    return json(200, agents.burstCoordinator.createJob(input));
  }
  if (url.pathname === SPARK_FEATURES_ROUTES.buildBurstMerge) {
    if (!capabilities.has(OPENMAUS_RUNTIME_CAPABILITY)) throw new HttpError(400, "Runtime features unsupported.");
    requireAdmin(member);
    return json(200, { mergedPrompt: agents.burstCoordinator.buildMergePrompt(parseBurstJobIdInput(body).jobId) });
  }
  if (url.pathname === SPARK_FEATURES_ROUTES.listSavedRecipes) {
    if (!capabilities.has(OPENMAUS_RUNTIME_CAPABILITY)) throw new HttpError(400, "Runtime features unsupported.");
    requireAdmin(member);
    return json(200, agents.savedRecipes.list());
  }
  if (url.pathname === SPARK_FEATURES_ROUTES.deleteSavedRecipe) {
    if (!capabilities.has(OPENMAUS_RUNTIME_CAPABILITY)) throw new HttpError(400, "Runtime features unsupported.");
    requireAdmin(member);
    agents.savedRecipes.remove(parseSavedRecipeIdInput(body).recipeId);
    return json(200, { ok: true });
  }
  if (url.pathname === SPARK_FEATURES_ROUTES.getDecisionRouterConfig) {
    if (!capabilities.has(OPENMAUS_RUNTIME_CAPABILITY)) throw new HttpError(400, "Runtime features unsupported.");
    requireAdmin(member);
    return json(200, redactDecisionRouterConfig(agents.decisionRouter.getConfig()));
  }
  if (url.pathname === SPARK_FEATURES_ROUTES.setDecisionRouterConfig) {
    if (!capabilities.has(OPENMAUS_RUNTIME_CAPABILITY)) throw new HttpError(400, "Runtime features unsupported.");
    requireAdmin(member);
    return json(200, redactDecisionRouterConfig(agents.decisionRouter.setConfig(parseSetDecisionRouterConfigInput(body))));
  }
  if (url.pathname === SPARK_FEATURES_ROUTES.routeChannelAuto) {
    if (!capabilities.has(OPENMAUS_RUNTIME_CAPABILITY)) throw new HttpError(400, "Runtime features unsupported.");
    requireAdmin(member);
    return json(200, await routeChannelSpeaker(agents.decisionRouter.getConfig(), { ...parseRouteChannelAutoInput(body), recentLines: [] }));
  }
  if (!capabilities.has(EMAIL_TRIAGE_CAPABILITY)) throw new HttpError(400, "Email triage unsupported.");
  return json(200, classifyEmailBatch(parseEmailTriageBatchInput(body)));
}
