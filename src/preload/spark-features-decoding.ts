import {
  type AgentGuardrailConfig,
  type BurstJobView,
  type DecisionRouterConfigView,
  type DoctorReportView,
  type EmailTriageResult,
  type EventAutomationRunView,
  type EventAutomationView,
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
  type KnowledgeCollection,
  type KnowledgeDocument,
  type KnowledgeSearchHit,
  type ModelRouteDecision,
  type ModelRoutingPolicy,
  type RecipeImportResult,
  type RecipePreviewResult,
  type RouteChannelAutoResultView,
  type RoutingFailoverEvent,
  type SavedRecipeView,
  type SentinelScanView,
  type SparkRecipeBundle,
  type SwarmTeamPreset,
  type TeamIncidentView,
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
export const decodeEventAutomationList = expect<EventAutomationView[]>(isEventAutomationList, "event automations");
export const decodeEventAutomationView = expect<EventAutomationView>(isEventAutomationView, "event automation");
export const decodeEventAutomationRunView = expect<EventAutomationRunView>(isEventAutomationRunView, "event run");
export const decodeTeamIncidentList = expect<TeamIncidentView[]>(isTeamIncidentList, "team incidents");
export const decodeTeamIncidentView = expect<TeamIncidentView>(isTeamIncidentView, "team incident");
export const decodeBurstJobList = expect<BurstJobView[]>(isBurstJobList, "burst jobs");
export const decodeBurstJobView = expect<BurstJobView>(isBurstJobView, "burst job");
export const decodeStringResponse = (value: unknown): string => String(value ?? "");
export const decodeSavedRecipeList = expect<SavedRecipeView[]>(isSavedRecipeList, "saved recipes");
export const decodeDecisionRouterConfigView = expect<DecisionRouterConfigView>(isDecisionRouterConfigView, "decision router");
export const decodeRouteChannelAutoResultView = expect<RouteChannelAutoResultView>(isRouteChannelAutoResultView, "channel auto route");
