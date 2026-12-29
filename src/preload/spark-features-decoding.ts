import {
  type AgentGuardrailConfig,
  type DoctorReportView,
  type EmailTriageResult,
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
  type KnowledgeCollection,
  type KnowledgeDocument,
  type KnowledgeSearchHit,
  type ModelRouteDecision,
  type ModelRoutingPolicy,
  type RecipeImportResult,
  type RecipePreviewResult,
  type RoutingFailoverEvent,
  type SentinelScanView,
  type SparkRecipeBundle,
  type SwarmTeamPreset,
  type TurnActionAuditEntry,
} from "@spark/contracts/team-protocol/spark-features-v1";

function expect<T>(guard: (v: unknown) => v is T, label: string): (value: unknown) => T {
  return (value) => {
    if (!guard(value)) throw new Error(`Invalid ${label} from main.`);
    return value;
  };
}

export const decodeAgentGuardrailConfig = expect<AgentGuardrailConfig>(isAgentGuardrailConfig, "guardrail");
export const decodeTurnActionAuditList = expect<TurnActionAuditEntry[]>(isTurnActionAuditList, "turn audits");
export const decodeModelRoutingPolicy = expect<ModelRoutingPolicy>(isModelRoutingPolicy, "router policy");
export const decodeModelRouteDecision = expect<ModelRouteDecision>(isModelRouteDecision, "route decision");
export const decodeRoutingFailoverList = expect<RoutingFailoverEvent[]>(isRoutingFailoverList, "failover events");
export const decodeKnowledgeCollectionList = expect<KnowledgeCollection[]>(isKnowledgeCollectionList, "collections");
export const decodeKnowledgeCollection = expect<KnowledgeCollection>(isKnowledgeCollection, "collection");
export const decodeKnowledgeDocumentList = expect<KnowledgeDocument[]>(isKnowledgeDocumentList, "documents");
export const decodeKnowledgeDocument = expect<KnowledgeDocument>(isKnowledgeDocument, "document");
export const decodeKnowledgeSearchHitList = expect<KnowledgeSearchHit[]>(isKnowledgeSearchHitList, "search hits");
export const decodeStringList = expect<string[]>(isStringList, "string list");
export const decodeSparkRecipeBundle = expect<SparkRecipeBundle>(isSparkRecipeBundle, "recipe bundle");
export const decodeRecipePreviewResult = expect<RecipePreviewResult>(isRecipePreviewResult, "recipe preview");
export const decodeRecipeImportResult = expect<RecipeImportResult>(isRecipeImportResult, "recipe import");
export const decodeSwarmTeamPresetList = expect<SwarmTeamPreset[]>(isSwarmTeamPresetList, "swarm presets");
export const decodeEmailTriageResultList = expect<EmailTriageResult[]>(isEmailTriageResultList, "email triage");
export const decodeDoctorReportView = expect<DoctorReportView>(isDoctorReportView, "doctor report");
export const decodeSentinelScanView = expect<SentinelScanView>(isSentinelScanView, "sentinel scan");
