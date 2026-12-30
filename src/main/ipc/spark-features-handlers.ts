import { join } from "node:path";
import { app } from "electron";
import {
  DIAGNOSTICS_CAPABILITY,
  EMAIL_TRIAGE_CAPABILITY,
  GUARDRAILS_CAPABILITY,
  isAgentGuardrailConfig,
  isBurstJobList,
  isBurstJobView,
  isDecisionRouterConfigView,
  isDoctorReportView,
  isEmailTriageResultList,
  isEventAutomationList,
  isEventAutomationRunView,
  isEventAutomationView,
  isKnowledgeCollection,
  isKnowledgeCollectionList,
  isKnowledgeDocument,
  isKnowledgeDocumentList,
  isKnowledgeSearchHitList,
  isModelRouteDecision,
  isModelRoutingPolicy,
  isRecipeImportResult,
  isRecipePreviewResult,
  isRouteChannelAutoResultView,
  isRoutingFailoverList,
  isSavedRecipeList,
  isSentinelScanView,
  isSparkRecipeBundle,
  isStringList,
  isSwarmTeamPresetList,
  isTeamIncidentList,
  isTeamIncidentView,
  isTurnActionAuditList,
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
import type { Effect } from "effect";
import type { AgentService } from "../../backend/agent-service";
import { classifyEmailBatch } from "../../backend/email/email-triage";
import { SWARM_TEAM_PRESETS } from "../../backend/channels/swarm-presets";
import { runDoctorChecks } from "../../backend/doctor/doctor-runner";
import { runCauseEffect } from "../../backend/effect-boundary";
import { routeChannelSpeaker } from "../../backend/router/decision-router";
import { runSentinelScan } from "../../backend/sentinel/sentinel-scanner";
import type { ResponseDecoder } from "../remote-host-decoding";
import type { RemoteRequestInit } from "../remote-server-client";
import type { RemoteWorkflowError } from "../remote-service-effects";
import type { IpcGroupHandlers } from "./define-ipc-group";
import { scopedHandler, scopedQueryHandler } from "./scoped-handler";

type SparkCap =
  | typeof GUARDRAILS_CAPABILITY
  | typeof MODEL_ROUTER_CAPABILITY
  | typeof KNOWLEDGE_CAPABILITY
  | typeof RECIPES_CAPABILITY
  | typeof SWARM_BOARD_CAPABILITY
  | typeof EMAIL_TRIAGE_CAPABILITY
  | typeof DIAGNOSTICS_CAPABILITY
  | typeof OPENMAUS_RUNTIME_CAPABILITY;

interface SparkFeaturesRemoteServers {
  supportsCapability(serverId: string, capability: SparkCap): boolean;
  request<T>(
    serverId: string,
    path: string,
    decoder: ResponseDecoder<T>,
    init?: RemoteRequestInit,
  ): Effect.Effect<T, RemoteWorkflowError>;
}

function decoderOf<T>(guard: (v: unknown) => v is T, label: string): ResponseDecoder<T> {
  return (value) => {
    if (!guard(value)) throw new Error(`Invalid ${label} response from host.`);
    return value;
  };
}

const acceptEmpty: ResponseDecoder<void> = () => undefined;

export function sparkFeaturesIpcHandlers({
  service,
  remoteServers,
}: {
  service: Pick<
    AgentService,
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
  >;
  remoteServers: SparkFeaturesRemoteServers;
}): Pick<IpcGroupHandlers, "sparkFeatures"> {
  function remote<T>(
    serverId: string,
    cap: SparkCap,
    path: string,
    decoder: ResponseDecoder<T>,
    body: unknown,
  ): Promise<T> {
    if (!remoteServers.supportsCapability(serverId, cap)) {
      throw new Error(`Feature ${cap} is not supported by this host.`);
    }
    return runCauseEffect(remoteServers.request(serverId, path, decoder, { method: "POST", body }));
  }

  return {
    sparkFeatures: {
      getGuardrail: scopedHandler(parseAgentIdInput, {
        local: ({ agentId }) => service.guardrails.getProfile(agentId),
        remote: (input, serverId) =>
          remote(serverId, GUARDRAILS_CAPABILITY, SPARK_FEATURES_ROUTES.getGuardrail, decoderOf(isAgentGuardrailConfig, "guardrail"), input),
      }),
      setGuardrail: scopedHandler(parseSetAgentGuardrailInput, {
        local: (input) => service.guardrails.setProfile(input),
        remote: (input, serverId) =>
          remote(serverId, GUARDRAILS_CAPABILITY, SPARK_FEATURES_ROUTES.setGuardrail, decoderOf(isAgentGuardrailConfig, "guardrail"), input),
      }),
      listTurnAudits: scopedHandler(parseListTurnAuditsInput, {
        local: ({ agentId, turnId }) => service.guardrails.listTurnAudits(agentId, turnId),
        remote: (input, serverId) =>
          remote(serverId, GUARDRAILS_CAPABILITY, SPARK_FEATURES_ROUTES.listTurnAudits, decoderOf(isTurnActionAuditList, "turn audits"), input),
      }),
      getRouterPolicy: scopedQueryHandler({
        local: () => service.modelRouter.getPolicy(),
        remote: (serverId) =>
          remote(serverId, MODEL_ROUTER_CAPABILITY, SPARK_FEATURES_ROUTES.getRouterPolicy, decoderOf(isModelRoutingPolicy, "router policy"), {}),
      }),
      setRouterPolicy: scopedHandler(parseSetModelRoutingPolicyInput, {
        local: (input) => service.modelRouter.setPolicy(input),
        remote: (input, serverId) =>
          remote(serverId, MODEL_ROUTER_CAPABILITY, SPARK_FEATURES_ROUTES.setRouterPolicy, decoderOf(isModelRoutingPolicy, "router policy"), input),
      }),
      classifyPrompt: scopedHandler(parseClassifyPromptRouteInput, {
        local: (input) => service.modelRouter.classifyPrompt(input.prompt, input.fallbackModel ?? null),
        remote: (input, serverId) =>
          remote(serverId, MODEL_ROUTER_CAPABILITY, SPARK_FEATURES_ROUTES.classifyPrompt, decoderOf(isModelRouteDecision, "route decision"), input),
      }),
      listFailovers: scopedQueryHandler({
        local: () => service.modelRouter.listFailovers(),
        remote: (serverId) =>
          remote(serverId, MODEL_ROUTER_CAPABILITY, SPARK_FEATURES_ROUTES.listFailovers, decoderOf(isRoutingFailoverList, "failover events"), {}),
      }),
      listCollections: scopedQueryHandler({
        local: () => service.knowledge.listCollections(),
        remote: (serverId) =>
          remote(serverId, KNOWLEDGE_CAPABILITY, SPARK_FEATURES_ROUTES.listCollections, decoderOf(isKnowledgeCollectionList, "knowledge collections"), {}),
      }),
      createCollection: scopedHandler(parseCreateKnowledgeCollectionInput, {
        local: (input) => service.knowledge.createCollection(input),
        remote: (input, serverId) =>
          remote(serverId, KNOWLEDGE_CAPABILITY, SPARK_FEATURES_ROUTES.createCollection, decoderOf(isKnowledgeCollection, "knowledge collection"), input),
      }),
      deleteCollection: scopedHandler(parseCollectionIdInput, {
        local: ({ collectionId }) => service.knowledge.deleteCollection(collectionId),
        remote: (input, serverId) =>
          remote(serverId, KNOWLEDGE_CAPABILITY, SPARK_FEATURES_ROUTES.deleteCollection, acceptEmpty, input),
      }),
      listDocuments: scopedHandler(parseCollectionIdInput, {
        local: ({ collectionId }) => service.knowledge.listDocuments(collectionId),
        remote: (input, serverId) =>
          remote(serverId, KNOWLEDGE_CAPABILITY, SPARK_FEATURES_ROUTES.listDocuments, decoderOf(isKnowledgeDocumentList, "knowledge documents"), input),
      }),
      addDocument: scopedHandler(parseAddKnowledgeDocumentInput, {
        local: (input) => service.knowledge.addDocument(input),
        remote: (input, serverId) =>
          remote(serverId, KNOWLEDGE_CAPABILITY, SPARK_FEATURES_ROUTES.addDocument, decoderOf(isKnowledgeDocument, "knowledge document"), input),
      }),
      removeDocument: scopedHandler(parseDocumentIdInput, {
        local: ({ documentId }) => service.knowledge.removeDocument(documentId),
        remote: (input, serverId) =>
          remote(serverId, KNOWLEDGE_CAPABILITY, SPARK_FEATURES_ROUTES.removeDocument, acceptEmpty, input),
      }),
      attachCollection: scopedHandler(parseAttachKnowledgeCollectionInput, {
        local: (input) => service.knowledge.attachCollectionToAgent(input.agentId, input.collectionId, input.attached),
        remote: (input, serverId) =>
          remote(serverId, KNOWLEDGE_CAPABILITY, SPARK_FEATURES_ROUTES.attachCollection, decoderOf(isStringList, "attached collections"), input),
      }),
      listAgentCollections: scopedHandler(parseAgentIdInput, {
        local: ({ agentId }) => service.knowledge.listAgentCollections(agentId),
        remote: (input, serverId) =>
          remote(serverId, KNOWLEDGE_CAPABILITY, SPARK_FEATURES_ROUTES.listAgentCollections, decoderOf(isStringList, "attached collections"), input),
      }),
      searchKnowledge: scopedHandler(parseSearchKnowledgeInput, {
        local: (input) => service.knowledge.search(input),
        remote: (input, serverId) =>
          remote(serverId, KNOWLEDGE_CAPABILITY, SPARK_FEATURES_ROUTES.searchKnowledge, decoderOf(isKnowledgeSearchHitList, "knowledge search hits"), input),
      }),
      exportRecipe: scopedHandler(parseExportRecipeInput, {
        local: (input) => service.exportSparkRecipe(input),
        remote: (input, serverId) =>
          remote(serverId, RECIPES_CAPABILITY, SPARK_FEATURES_ROUTES.exportRecipe, decoderOf(isSparkRecipeBundle, "recipe bundle"), input),
      }),
      previewRecipe: scopedHandler(parseImportRecipeInput, {
        local: (input) => service.previewSparkRecipe(input.bundleJson),
        remote: (input, serverId) =>
          remote(serverId, RECIPES_CAPABILITY, SPARK_FEATURES_ROUTES.previewRecipe, decoderOf(isRecipePreviewResult, "recipe preview"), input),
      }),
      importRecipe: scopedHandler(parseImportRecipeInput, {
        local: (input) => service.importSparkRecipe(input),
        remote: (input, serverId) =>
          remote(serverId, RECIPES_CAPABILITY, SPARK_FEATURES_ROUTES.importRecipe, decoderOf(isRecipeImportResult, "recipe import"), input),
      }),
      listSwarmPresets: scopedQueryHandler({
        local: () => [...SWARM_TEAM_PRESETS],
        remote: (serverId) =>
          remote(serverId, SWARM_BOARD_CAPABILITY, SPARK_FEATURES_ROUTES.listSwarmPresets, decoderOf(isSwarmTeamPresetList, "swarm presets"), {}),
      }),
      triageEmail: scopedHandler(parseEmailTriageBatchInput, {
        local: (items) => classifyEmailBatch(items),
        remote: (items, serverId) =>
          remote(serverId, EMAIL_TRIAGE_CAPABILITY, SPARK_FEATURES_ROUTES.triageEmail, decoderOf(isEmailTriageResultList, "email triage"), items),
      }),
      runDoctor: scopedQueryHandler({
        local: () => runDoctorChecks({ dataDir: app.getPath("userData") }),
        remote: (serverId) =>
          remote(serverId, DIAGNOSTICS_CAPABILITY, SPARK_FEATURES_ROUTES.runDoctor, decoderOf(isDoctorReportView, "doctor report"), {}),
      }),
      runSentinel: scopedQueryHandler({
        local: () =>
          runSentinelScan({
            dataDir: app.getPath("userData"),
            outDir: join(app.getPath("appData"), "spark-sentinel"),
          }),
        remote: (serverId) =>
          remote(serverId, DIAGNOSTICS_CAPABILITY, SPARK_FEATURES_ROUTES.runSentinel, decoderOf(isSentinelScanView, "sentinel scan"), {}),
      }),
      listEventAutomations: scopedQueryHandler({
        local: () => service.eventAutomations.listDefinitions(),
        remote: (serverId) =>
          remote(serverId, OPENMAUS_RUNTIME_CAPABILITY, SPARK_FEATURES_ROUTES.listEventAutomations, decoderOf(isEventAutomationList, "event automations"), {}),
      }),
      saveEventAutomation: scopedHandler(parseSaveEventAutomationInput, {
        local: (input) => service.eventAutomations.saveDefinition(input),
        remote: (input, serverId) =>
          remote(serverId, OPENMAUS_RUNTIME_CAPABILITY, SPARK_FEATURES_ROUTES.saveEventAutomation, decoderOf(isEventAutomationView, "event automation"), input),
      }),
      dispatchEventAutomation: scopedHandler(parseDispatchEventAutomationInput, {
        local: (input) => {
          const def = service.eventAutomations.getPersisted(input.automationId);
          if (!def) throw new Error("Event automation not found.");
          return service.eventAutomations.dispatch(def, { id: input.eventId, type: input.type, ...(input.data ? { data: input.data } : {}) });
        },
        remote: (input, serverId) =>
          remote(serverId, OPENMAUS_RUNTIME_CAPABILITY, SPARK_FEATURES_ROUTES.dispatchEventAutomation, decoderOf(isEventAutomationRunView, "event run"), input),
      }),
      simulateEventAutomation: scopedHandler(parseDispatchEventAutomationInput, {
        local: (input) => {
          const def = service.eventAutomations.getPersisted(input.automationId);
          if (!def) throw new Error("Event automation not found.");
          return service.eventAutomations.simulate(def, { id: input.eventId, type: input.type, ...(input.data ? { data: input.data } : {}) });
        },
        remote: (input, serverId) =>
          remote(serverId, OPENMAUS_RUNTIME_CAPABILITY, SPARK_FEATURES_ROUTES.simulateEventAutomation, decoderOf(isEventAutomationRunView, "event simulation"), input),
      }),
      listTeamIncidents: scopedQueryHandler({
        local: () => service.teamIncidents.listAll(),
        remote: (serverId) =>
          remote(serverId, OPENMAUS_RUNTIME_CAPABILITY, SPARK_FEATURES_ROUTES.listTeamIncidents, decoderOf(isTeamIncidentList, "team incidents"), {}),
      }),
      retryTeamIncident: scopedHandler(parseIncidentIdInput, {
        local: (input) => service.teamIncidents.markRetried(input.incidentId),
        remote: (input, serverId) =>
          remote(serverId, OPENMAUS_RUNTIME_CAPABILITY, SPARK_FEATURES_ROUTES.retryTeamIncident, decoderOf(isTeamIncidentView, "team incident"), input),
      }),
      resolveTeamIncident: scopedHandler(parseIncidentIdInput, {
        local: (input) => service.teamIncidents.resolve(input.incidentId),
        remote: (input, serverId) =>
          remote(serverId, OPENMAUS_RUNTIME_CAPABILITY, SPARK_FEATURES_ROUTES.resolveTeamIncident, decoderOf(isTeamIncidentView, "team incident"), input),
      }),
      listBurstJobs: scopedQueryHandler({
        local: () => service.burstCoordinator.listJobs(),
        remote: (serverId) =>
          remote(serverId, OPENMAUS_RUNTIME_CAPABILITY, SPARK_FEATURES_ROUTES.listBurstJobs, decoderOf(isBurstJobList, "burst jobs"), {}),
      }),
      createBurstJob: scopedHandler(parseCreateBurstJobInput, {
        local: (input) => service.burstCoordinator.createJob(input),
        remote: (input, serverId) =>
          remote(serverId, OPENMAUS_RUNTIME_CAPABILITY, SPARK_FEATURES_ROUTES.createBurstJob, decoderOf(isBurstJobView, "burst job"), input),
      }),
      buildBurstMerge: scopedHandler(parseBurstJobIdInput, {
        local: (input) => service.burstCoordinator.buildMergePrompt(input.jobId),
        remote: (input, serverId) =>
          remote(
            serverId,
            OPENMAUS_RUNTIME_CAPABILITY,
            SPARK_FEATURES_ROUTES.buildBurstMerge,
            (v) =>
              typeof v === "object" && v !== null && "mergedPrompt" in v
                ? String((v as { mergedPrompt: unknown }).mergedPrompt ?? "")
                : String(v ?? ""),
            input,
          ),
      }),
      listSavedRecipes: scopedQueryHandler({
        local: () => service.savedRecipes.list(),
        remote: (serverId) =>
          remote(serverId, OPENMAUS_RUNTIME_CAPABILITY, SPARK_FEATURES_ROUTES.listSavedRecipes, decoderOf(isSavedRecipeList, "saved recipes"), {}),
      }),
      deleteSavedRecipe: scopedHandler(parseSavedRecipeIdInput, {
        local: (input) => {
          service.savedRecipes.remove(input.recipeId);
        },
        remote: (input, serverId) =>
          remote(serverId, OPENMAUS_RUNTIME_CAPABILITY, SPARK_FEATURES_ROUTES.deleteSavedRecipe, acceptEmpty, input),
      }),
      getDecisionRouterConfig: scopedQueryHandler({
        local: () => service.decisionRouter.getConfig(),
        remote: (serverId) =>
          remote(serverId, OPENMAUS_RUNTIME_CAPABILITY, SPARK_FEATURES_ROUTES.getDecisionRouterConfig, decoderOf(isDecisionRouterConfigView, "decision router"), {}),
      }),
      setDecisionRouterConfig: scopedHandler(parseSetDecisionRouterConfigInput, {
        local: (input) => service.decisionRouter.setConfig(input),
        remote: (input, serverId) =>
          remote(serverId, OPENMAUS_RUNTIME_CAPABILITY, SPARK_FEATURES_ROUTES.setDecisionRouterConfig, decoderOf(isDecisionRouterConfigView, "decision router"), input),
      }),
      routeChannelAuto: scopedHandler(parseRouteChannelAutoInput, {
        local: async (input) => {
          const decision: import("@spark/contracts/team-protocol/spark-features-v1").RouteChannelAutoResultView =
            await routeChannelSpeaker(service.decisionRouter.getConfig(), { ...input, recentLines: [] });
          return decision;
        },
        remote: (input, serverId) =>
          remote(serverId, OPENMAUS_RUNTIME_CAPABILITY, SPARK_FEATURES_ROUTES.routeChannelAuto, decoderOf(isRouteChannelAutoResultView, "channel auto route"), input),
      }),
    },
  };
}
