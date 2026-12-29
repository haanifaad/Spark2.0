import { join } from "node:path";
import { app } from "electron";
import {
  DIAGNOSTICS_CAPABILITY,
  EMAIL_TRIAGE_CAPABILITY,
  GUARDRAILS_CAPABILITY,
  isAgentGuardrailConfig,
  isDoctorReportView,
  isEmailTriageResultList,
  isKnowledgeCollection,
  isKnowledgeCollectionList,
  isKnowledgeDocument,
  isKnowledgeDocumentList,
  isKnowledgeSearchHitList,
  isModelRouteDecision,
  isModelRoutingPolicy,
  isRecipeImportResult,
  isRecipePreviewResult,
  isRoutingFailoverList,
  isSentinelScanView,
  isSparkRecipeBundle,
  isStringList,
  isSwarmTeamPresetList,
  isTurnActionAuditList,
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
import type { Effect } from "effect";
import type { AgentService } from "../../backend/agent-service";
import { classifyEmailBatch } from "../../backend/email/email-triage";
import { SWARM_TEAM_PRESETS } from "../../backend/channels/swarm-presets";
import { runDoctorChecks } from "../../backend/doctor/doctor-runner";
import { runCauseEffect } from "../../backend/effect-boundary";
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
  | typeof DIAGNOSTICS_CAPABILITY;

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
    },
  };
}
