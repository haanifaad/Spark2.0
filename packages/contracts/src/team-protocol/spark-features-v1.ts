import { INPUT_LIMITS } from "../input-limits";
import { isArrayOf, isBoolean, isDynamicRecord, isNumber, isOneOf, isString } from "../runtime-values";

// ─── Capabilities ────────────────────────────────────────────────────────────

export const GUARDRAILS_CAPABILITY = "guardrails-audit-v1";
export const MODEL_ROUTER_CAPABILITY = "model-router-v1";
export const KNOWLEDGE_CAPABILITY = "knowledge-collections-v1";
export const RECIPES_CAPABILITY = "spark-recipes-v1";
export const SWARM_BOARD_CAPABILITY = "swarm-board-v1";
export const EMAIL_TRIAGE_CAPABILITY = "email-triage-v1";
export const DIAGNOSTICS_CAPABILITY = "diagnostics-v1";
export const OPENMAUS_RUNTIME_CAPABILITY = "openmaus-runtime-v1";

export const SPARK_FEATURES_ROUTES = {
  getGuardrail: "/v1/spark/guardrails/get",
  setGuardrail: "/v1/spark/guardrails/set",
  listTurnAudits: "/v1/spark/guardrails/audits",
  getRouterPolicy: "/v1/spark/router/get-policy",
  setRouterPolicy: "/v1/spark/router/set-policy",
  classifyPrompt: "/v1/spark/router/classify",
  listFailovers: "/v1/spark/router/failovers",
  listCollections: "/v1/spark/knowledge/collections",
  createCollection: "/v1/spark/knowledge/create-collection",
  deleteCollection: "/v1/spark/knowledge/delete-collection",
  addDocument: "/v1/spark/knowledge/add-document",
  removeDocument: "/v1/spark/knowledge/remove-document",
  listDocuments: "/v1/spark/knowledge/list-documents",
  attachCollection: "/v1/spark/knowledge/attach-agent",
  listAgentCollections: "/v1/spark/knowledge/agent-collections",
  searchKnowledge: "/v1/spark/knowledge/search",
  exportRecipe: "/v1/spark/recipes/export",
  previewRecipe: "/v1/spark/recipes/preview",
  importRecipe: "/v1/spark/recipes/import",
  listSwarmPresets: "/v1/spark/swarm/presets",
  triageEmail: "/v1/spark/email/triage",
  runDoctor: "/v1/spark/diagnostics/doctor",
  runSentinel: "/v1/spark/diagnostics/sentinel",
  listEventAutomations: "/v1/spark/events/list",
  saveEventAutomation: "/v1/spark/events/save",
  dispatchEventAutomation: "/v1/spark/events/dispatch",
  simulateEventAutomation: "/v1/spark/events/simulate",
  listTeamIncidents: "/v1/spark/incidents/list",
  retryTeamIncident: "/v1/spark/incidents/retry",
  resolveTeamIncident: "/v1/spark/incidents/resolve",
  listBurstJobs: "/v1/spark/burst/list",
  createBurstJob: "/v1/spark/burst/create",
  buildBurstMerge: "/v1/spark/burst/merge",
  listSavedRecipes: "/v1/spark/saved-recipes/list",
  deleteSavedRecipe: "/v1/spark/saved-recipes/delete",
  getDecisionRouterConfig: "/v1/spark/decision-router/get",
  setDecisionRouterConfig: "/v1/spark/decision-router/set",
  routeChannelAuto: "/v1/spark/decision-router/route",
} as const;

// ─── 1. Guardrails & Per-Turn Action Audit ──────────────────────────────────

export const GUARDRAIL_PROFILES = ["read-only", "workspace-safe", "full-power"] as const;
export type GuardrailProfile = (typeof GUARDRAIL_PROFILES)[number];

export interface AgentGuardrailConfig {
  agentId: string;
  profile: GuardrailProfile;
  maxCommandsPerTurn: number | null;
  allowNetwork: boolean;
  updatedAt: string;
}

export interface TurnActionAuditEntry {
  id: string;
  agentId: string;
  threadId: string;
  turnId: string;
  toolName: string;
  category: string;
  targetSummary: string;
  status: string;
  durationMs: number | null;
  createdAt: string;
}

export interface GetAgentGuardrailInput {
  agentId: string;
}

export interface SetAgentGuardrailInput {
  agentId: string;
  profile: GuardrailProfile;
  maxCommandsPerTurn?: number | null;
  allowNetwork?: boolean;
}

export interface ListTurnAuditsInput {
  agentId: string;
  turnId: string;
}

// ─── 2. Smart Model & Cost Router + 429 Failover ────────────────────────────

export const TASK_ROUTING_TIERS = ["fast", "coding", "deep-reasoning"] as const;
export type TaskRoutingTier = (typeof TASK_ROUTING_TIERS)[number];

export interface ModelRoutingPolicy {
  enabled: boolean;
  fastModel: string | null;
  codingModel: string | null;
  reasoningModel: string | null;
  preferFallbackOn429: boolean;
  monthlySpendAlertUsd: number | null;
  updatedAt: string;
}

export interface SetModelRoutingPolicyInput {
  enabled: boolean;
  fastModel?: string | null;
  codingModel?: string | null;
  reasoningModel?: string | null;
  preferFallbackOn429?: boolean;
  monthlySpendAlertUsd?: number | null;
}

export interface ClassifyPromptRouteInput {
  prompt: string;
  fallbackModel?: string | null;
}

export interface ModelRouteDecision {
  tier: TaskRoutingTier;
  selectedModel: string | null;
  rationale: string;
  confidence: number;
}

export interface RoutingFailoverEvent {
  id: string;
  agentId: string | null;
  fromProvider: string;
  fromModel: string;
  toProvider: string | null;
  toModel: string | null;
  reason: string;
  createdAt: string;
}

// ─── 3. Local Knowledge Collections (SQLite FTS RAG) ───────────────────────

export interface KnowledgeCollection {
  id: string;
  name: string;
  description: string;
  documentCount: number;
  chunkCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface KnowledgeDocument {
  id: string;
  collectionId: string;
  title: string;
  sourcePath: string | null;
  byteLength: number;
  chunkCount: number;
  createdAt: string;
}

export interface KnowledgeSearchHit {
  chunkId: number;
  collectionId: string;
  collectionName: string;
  documentId: string;
  documentTitle: string;
  snippet: string;
  score: number;
}

export interface CreateKnowledgeCollectionInput {
  name: string;
  description?: string;
}

export interface AddKnowledgeDocumentInput {
  collectionId: string;
  title: string;
  content: string;
  sourcePath?: string | null;
}

export interface AttachKnowledgeCollectionInput {
  agentId: string;
  collectionId: string;
  attached: boolean;
}

export interface SearchKnowledgeInput {
  query: string;
  agentId?: string;
  collectionId?: string;
  limit?: number;
}

// ─── 4. .sparkrecipe Bundles ────────────────────────────────────────────────

export interface SparkRecipeSkillRef {
  name: string;
  description?: string;
}

export interface SparkRecipeWorkflowDef {
  title: string;
  graphJson: string;
}

export interface SparkRecipeMcpRef {
  name: string;
  transport: string;
  endpointRedacted: string;
}

export interface SparkRecipeBundle {
  schemaVersion: 1;
  name: string;
  description: string;
  exportedAt: string;
  agent: {
    name: string;
    title: string;
    description: string;
    provider: string;
    model: string;
    reasoningEffort: string;
    instructions: string;
    access: string;
    guardrailProfile: GuardrailProfile;
  };
  skills: SparkRecipeSkillRef[];
  workflows: SparkRecipeWorkflowDef[];
  mcpServers: SparkRecipeMcpRef[];
}

export interface ExportRecipeInput {
  agentId: string;
  includeWorkflows?: boolean;
}

export interface ImportRecipeInput {
  bundleJson: string;
  nameOverride?: string;
}

export interface RecipePreviewResult {
  valid: boolean;
  name: string;
  description: string;
  agentName: string;
  skillCount: number;
  workflowCount: number;
  mcpCount: number;
  warnings: string[];
}

export interface RecipeImportResult {
  agentId: string;
  agentName: string;
  workflowsCreated: number;
}

// ─── 5. Swarm Team Presets ──────────────────────────────────────────────────

export interface SwarmPresetRole {
  name: string;
  role: string;
  instructions: string;
  modelTier: TaskRoutingTier;
}

export interface SwarmTeamPreset {
  id: string;
  name: string;
  tagline: string;
  parallelLimit: number;
  roles: SwarmPresetRole[];
}

// ─── 6. Email AI Triage & CRM Extraction ────────────────────────────────────

export const EMAIL_TRIAGE_LABELS = ["urgent", "reply-needed", "newsletter", "receipt", "fyi"] as const;
export type EmailTriageLabel = (typeof EMAIL_TRIAGE_LABELS)[number];

export interface EmailCrmSuggestion {
  name: string;
  email: string;
  company: string | null;
  note: string;
}

export interface EmailTriageItemInput {
  id: string;
  subject: string;
  fromName: string;
  fromEmail: string;
  snippet: string;
}

export interface EmailTriageResult {
  id: string;
  label: EmailTriageLabel;
  priorityScore: number;
  summary: string;
  suggestedReply: string | null;
  crmSuggestion: EmailCrmSuggestion | null;
}

// ─── Type Guards & Input Parsers ────────────────────────────────────────────

function isStringOrNull(value: unknown): value is string | null {
  return value === null || isString(value);
}

export function isAgentGuardrailConfig(value: unknown): value is AgentGuardrailConfig {
  return (
    isDynamicRecord(value) &&
    isString(value.agentId) &&
    isOneOf(GUARDRAIL_PROFILES, value.profile) &&
    (value.maxCommandsPerTurn === null || isNumber(value.maxCommandsPerTurn)) &&
    isBoolean(value.allowNetwork) &&
    isString(value.updatedAt)
  );
}

export function isTurnActionAuditEntry(value: unknown): value is TurnActionAuditEntry {
  return (
    isDynamicRecord(value) &&
    isString(value.id) &&
    isString(value.agentId) &&
    isString(value.threadId) &&
    isString(value.turnId) &&
    isString(value.toolName) &&
    isString(value.category) &&
    isString(value.targetSummary) &&
    isString(value.status) &&
    (value.durationMs === null || isNumber(value.durationMs)) &&
    isString(value.createdAt)
  );
}

export function isTurnActionAuditList(value: unknown): value is TurnActionAuditEntry[] {
  return isArrayOf(value, isTurnActionAuditEntry);
}

export function isModelRoutingPolicy(value: unknown): value is ModelRoutingPolicy {
  return (
    isDynamicRecord(value) &&
    isBoolean(value.enabled) &&
    isStringOrNull(value.fastModel) &&
    isStringOrNull(value.codingModel) &&
    isStringOrNull(value.reasoningModel) &&
    isBoolean(value.preferFallbackOn429) &&
    (value.monthlySpendAlertUsd === null || isNumber(value.monthlySpendAlertUsd)) &&
    isString(value.updatedAt)
  );
}

export function isModelRouteDecision(value: unknown): value is ModelRouteDecision {
  return (
    isDynamicRecord(value) &&
    isOneOf(TASK_ROUTING_TIERS, value.tier) &&
    isStringOrNull(value.selectedModel) &&
    isString(value.rationale) &&
    isNumber(value.confidence)
  );
}

export function isRoutingFailoverEvent(value: unknown): value is RoutingFailoverEvent {
  return (
    isDynamicRecord(value) &&
    isString(value.id) &&
    isStringOrNull(value.agentId) &&
    isString(value.fromProvider) &&
    isString(value.fromModel) &&
    isStringOrNull(value.toProvider) &&
    isStringOrNull(value.toModel) &&
    isString(value.reason) &&
    isString(value.createdAt)
  );
}

export function isRoutingFailoverList(value: unknown): value is RoutingFailoverEvent[] {
  return isArrayOf(value, isRoutingFailoverEvent);
}

export function isKnowledgeCollection(value: unknown): value is KnowledgeCollection {
  return (
    isDynamicRecord(value) &&
    isString(value.id) &&
    isString(value.name) &&
    isString(value.description) &&
    isNumber(value.documentCount) &&
    isNumber(value.chunkCount) &&
    isString(value.createdAt) &&
    isString(value.updatedAt)
  );
}

export function isKnowledgeCollectionList(value: unknown): value is KnowledgeCollection[] {
  return isArrayOf(value, isKnowledgeCollection);
}

export function isKnowledgeDocument(value: unknown): value is KnowledgeDocument {
  return (
    isDynamicRecord(value) &&
    isString(value.id) &&
    isString(value.collectionId) &&
    isString(value.title) &&
    isStringOrNull(value.sourcePath) &&
    isNumber(value.byteLength) &&
    isNumber(value.chunkCount) &&
    isString(value.createdAt)
  );
}

export function isKnowledgeDocumentList(value: unknown): value is KnowledgeDocument[] {
  return isArrayOf(value, isKnowledgeDocument);
}

export function isKnowledgeSearchHit(value: unknown): value is KnowledgeSearchHit {
  return (
    isDynamicRecord(value) &&
    isNumber(value.chunkId) &&
    isString(value.collectionId) &&
    isString(value.collectionName) &&
    isString(value.documentId) &&
    isString(value.documentTitle) &&
    isString(value.snippet) &&
    isNumber(value.score)
  );
}

export function isKnowledgeSearchHitList(value: unknown): value is KnowledgeSearchHit[] {
  return isArrayOf(value, isKnowledgeSearchHit);
}

export function isStringList(value: unknown): value is string[] {
  return isArrayOf(value, isString);
}

export function isSparkRecipeBundle(value: unknown): value is SparkRecipeBundle {
  return (
    isDynamicRecord(value) &&
    value.schemaVersion === 1 &&
    isString(value.name) &&
    isString(value.description) &&
    isString(value.exportedAt) &&
    isDynamicRecord(value.agent) &&
    isString(value.agent.name) &&
    Array.isArray(value.skills) &&
    Array.isArray(value.workflows) &&
    Array.isArray(value.mcpServers)
  );
}

export function isRecipePreviewResult(value: unknown): value is RecipePreviewResult {
  return (
    isDynamicRecord(value) &&
    isBoolean(value.valid) &&
    isString(value.name) &&
    isString(value.description) &&
    isString(value.agentName) &&
    isNumber(value.skillCount) &&
    isNumber(value.workflowCount) &&
    isNumber(value.mcpCount) &&
    isArrayOf(value.warnings, isString)
  );
}

export function isRecipeImportResult(value: unknown): value is RecipeImportResult {
  return (
    isDynamicRecord(value) &&
    isString(value.agentId) &&
    isString(value.agentName) &&
    isNumber(value.workflowsCreated)
  );
}

export function isSwarmTeamPreset(value: unknown): value is SwarmTeamPreset {
  return (
    isDynamicRecord(value) &&
    isString(value.id) &&
    isString(value.name) &&
    isString(value.tagline) &&
    isNumber(value.parallelLimit) &&
    Array.isArray(value.roles)
  );
}

export function isSwarmTeamPresetList(value: unknown): value is SwarmTeamPreset[] {
  return isArrayOf(value, isSwarmTeamPreset);
}

export function isEmailTriageResult(value: unknown): value is EmailTriageResult {
  return (
    isDynamicRecord(value) &&
    isString(value.id) &&
    isOneOf(EMAIL_TRIAGE_LABELS, value.label) &&
    isNumber(value.priorityScore) &&
    isString(value.summary) &&
    isStringOrNull(value.suggestedReply)
  );
}

export function isEmailTriageResultList(value: unknown): value is EmailTriageResult[] {
  return isArrayOf(value, isEmailTriageResult);
}

export function parseAgentIdInput(value: unknown): { agentId: string } {
  if (!isDynamicRecord(value) || !isString(value.agentId) || !value.agentId.trim() || value.agentId.length > INPUT_LIMITS.identifier) {
    throw new Error("Invalid agentId.");
  }
  return { agentId: value.agentId.trim() };
}

export function parseSetAgentGuardrailInput(value: unknown): SetAgentGuardrailInput {
  if (
    !isDynamicRecord(value) ||
    !isString(value.agentId) ||
    !value.agentId.trim() ||
    value.agentId.length > INPUT_LIMITS.identifier ||
    !isOneOf(GUARDRAIL_PROFILES, value.profile)
  ) {
    throw new Error("Invalid guardrail configuration.");
  }
  return {
    agentId: value.agentId.trim(),
    profile: value.profile,
    ...(value.maxCommandsPerTurn !== undefined ? { maxCommandsPerTurn: value.maxCommandsPerTurn === null ? null : Math.max(1, Math.min(500, Math.floor(Number(value.maxCommandsPerTurn)))) } : {}),
    ...(typeof value.allowNetwork === "boolean" ? { allowNetwork: value.allowNetwork } : {}),
  };
}

export function parseListTurnAuditsInput(value: unknown): ListTurnAuditsInput {
  if (
    !isDynamicRecord(value) ||
    !isString(value.agentId) ||
    !value.agentId.trim() ||
    !isString(value.turnId) ||
    !value.turnId.trim()
  ) {
    throw new Error("Invalid turn audit query.");
  }
  return { agentId: value.agentId.trim(), turnId: value.turnId.trim() };
}

export function parseSetModelRoutingPolicyInput(value: unknown): SetModelRoutingPolicyInput {
  if (!isDynamicRecord(value) || typeof value.enabled !== "boolean") {
    throw new Error("Invalid model routing policy.");
  }
  return {
    enabled: value.enabled,
    ...(value.fastModel !== undefined ? { fastModel: isString(value.fastModel) && value.fastModel.trim() ? value.fastModel.trim() : null } : {}),
    ...(value.codingModel !== undefined ? { codingModel: isString(value.codingModel) && value.codingModel.trim() ? value.codingModel.trim() : null } : {}),
    ...(value.reasoningModel !== undefined ? { reasoningModel: isString(value.reasoningModel) && value.reasoningModel.trim() ? value.reasoningModel.trim() : null } : {}),
    ...(typeof value.preferFallbackOn429 === "boolean" ? { preferFallbackOn429: value.preferFallbackOn429 } : {}),
    ...(value.monthlySpendAlertUsd !== undefined ? { monthlySpendAlertUsd: value.monthlySpendAlertUsd === null ? null : Math.max(1, Number(value.monthlySpendAlertUsd)) } : {}),
  };
}

export function parseClassifyPromptRouteInput(value: unknown): ClassifyPromptRouteInput {
  if (!isDynamicRecord(value) || !isString(value.prompt)) {
    throw new Error("Invalid routing prompt.");
  }
  return {
    prompt: value.prompt.slice(0, 8_000),
    ...(isString(value.fallbackModel) ? { fallbackModel: value.fallbackModel } : {}),
  };
}

export function parseCreateKnowledgeCollectionInput(value: unknown): CreateKnowledgeCollectionInput {
  if (!isDynamicRecord(value) || !isString(value.name) || !value.name.trim() || value.name.length > 120) {
    throw new Error("Invalid knowledge collection name.");
  }
  return {
    name: value.name.trim(),
    ...(isString(value.description) ? { description: value.description.trim().slice(0, 500) } : {}),
  };
}

export function parseCollectionIdInput(value: unknown): { collectionId: string } {
  if (!isDynamicRecord(value) || !isString(value.collectionId) || !value.collectionId.trim()) {
    throw new Error("Invalid collectionId.");
  }
  return { collectionId: value.collectionId.trim() };
}

export function parseDocumentIdInput(value: unknown): { documentId: string } {
  if (!isDynamicRecord(value) || !isString(value.documentId) || !value.documentId.trim()) {
    throw new Error("Invalid documentId.");
  }
  return { documentId: value.documentId.trim() };
}

export function parseAddKnowledgeDocumentInput(value: unknown): AddKnowledgeDocumentInput {
  if (
    !isDynamicRecord(value) ||
    !isString(value.collectionId) ||
    !value.collectionId.trim() ||
    !isString(value.title) ||
    !value.title.trim() ||
    !isString(value.content) ||
    !value.content.trim() ||
    value.content.length > 2_000_000
  ) {
    throw new Error("Invalid knowledge document payload.");
  }
  return {
    collectionId: value.collectionId.trim(),
    title: value.title.trim().slice(0, 200),
    content: value.content,
    ...(value.sourcePath !== undefined ? { sourcePath: isString(value.sourcePath) ? value.sourcePath.slice(0, 512) : null } : {}),
  };
}

export function parseAttachKnowledgeCollectionInput(value: unknown): AttachKnowledgeCollectionInput {
  if (
    !isDynamicRecord(value) ||
    !isString(value.agentId) ||
    !value.agentId.trim() ||
    !isString(value.collectionId) ||
    !value.collectionId.trim() ||
    typeof value.attached !== "boolean"
  ) {
    throw new Error("Invalid knowledge collection link.");
  }
  return {
    agentId: value.agentId.trim(),
    collectionId: value.collectionId.trim(),
    attached: value.attached,
  };
}

export function parseSearchKnowledgeInput(value: unknown): SearchKnowledgeInput {
  if (!isDynamicRecord(value) || !isString(value.query) || !value.query.trim()) {
    throw new Error("Invalid knowledge search query.");
  }
  return {
    query: value.query.trim().slice(0, 500),
    ...(isString(value.agentId) && value.agentId.trim() ? { agentId: value.agentId.trim() } : {}),
    ...(isString(value.collectionId) && value.collectionId.trim() ? { collectionId: value.collectionId.trim() } : {}),
    ...(isNumber(value.limit) ? { limit: Math.max(1, Math.min(30, Math.floor(value.limit))) } : {}),
  };
}

export function parseExportRecipeInput(value: unknown): ExportRecipeInput {
  if (!isDynamicRecord(value) || !isString(value.agentId) || !value.agentId.trim()) {
    throw new Error("Invalid recipe export request.");
  }
  return {
    agentId: value.agentId.trim(),
    ...(typeof value.includeWorkflows === "boolean" ? { includeWorkflows: value.includeWorkflows } : {}),
  };
}

export function parseImportRecipeInput(value: unknown): ImportRecipeInput {
  if (!isDynamicRecord(value) || !isString(value.bundleJson) || !value.bundleJson.trim() || value.bundleJson.length > 2_000_000) {
    throw new Error("Invalid recipe bundle JSON.");
  }
  return {
    bundleJson: value.bundleJson,
    ...(isString(value.nameOverride) && value.nameOverride.trim() ? { nameOverride: value.nameOverride.trim().slice(0, 80) } : {}),
  };
}

export function parseEmailTriageBatchInput(value: unknown): EmailTriageItemInput[] {
  if (!Array.isArray(value)) throw new Error("Invalid email triage batch.");
  return value.slice(0, 50).map((item) => {
    if (!isDynamicRecord(item) || !isString(item.id)) {
      throw new Error("Invalid email triage item.");
    }
    return {
      id: item.id,
      subject: isString(item.subject) ? item.subject : "",
      fromName: isString(item.fromName) ? item.fromName : "",
      fromEmail: isString(item.fromEmail) ? item.fromEmail : "",
      snippet: isString(item.snippet) ? item.snippet : "",
    };
  });
}

// ─── 7. Doctor & Sentinel Diagnostics ───────────────────────────────────────

export interface DoctorCheckView {
  id: string;
  label: string;
  status: "pass" | "warn" | "fail";
  detail: string;
}

export interface DoctorReportView {
  ok: boolean;
  checkedAt: string;
  dataDir: string;
  checks: DoctorCheckView[];
}

export interface SentinelIssueView {
  sig: string;
  kind: string;
  title: string;
  origin: string;
  severity: string;
  count: number;
  lastAt: number;
}

export interface SentinelScanView {
  scannedAt: number;
  outDir: string;
  newOccurrences: number;
  totalIssues: number;
  issues: SentinelIssueView[];
}

export function isDoctorReportView(value: unknown): value is DoctorReportView {
  return (
    isDynamicRecord(value) &&
    isBoolean(value.ok) &&
    isString(value.checkedAt) &&
    isString(value.dataDir) &&
    isArrayOf(
      value.checks,
      (item): item is DoctorCheckView =>
        isDynamicRecord(item) &&
        isString(item.id) &&
        isString(item.label) &&
        (item.status === "pass" || item.status === "warn" || item.status === "fail") &&
        isString(item.detail),
    )
  );
}

export function isSentinelScanView(value: unknown): value is SentinelScanView {
  return (
    isDynamicRecord(value) &&
    isNumber(value.scannedAt) &&
    isString(value.outDir) &&
    isNumber(value.newOccurrences) &&
    isNumber(value.totalIssues) &&
    isArrayOf(
      value.issues,
      (item): item is SentinelIssueView =>
        isDynamicRecord(item) &&
        isString(item.sig) &&
        isString(item.kind) &&
        isString(item.title) &&
        isString(item.origin) &&
        isString(item.severity) &&
        isNumber(item.count) &&
        isNumber(item.lastAt),
    )
  );
}

// ─── 8. Event Automations, Team Incidents, Burst, Saved Recipes, Decision Router ──

export interface EventAutomationView {
  id: string;
  agentId?: string;
  name: string;
  code: string;
  enabled: boolean;
  updatedAt: string;
}

export interface SaveEventAutomationInput {
  id: string;
  agentId?: string;
  name: string;
  code: string;
  enabled: boolean;
}

export interface DispatchEventAutomationInput {
  automationId: string;
  eventId: string;
  type: string;
  data?: Record<string, unknown>;
}

export interface EventAutomationRunView {
  action: string;
  runId: string;
  sendPrompt?: string;
  error?: string;
}

export interface TeamIncidentView {
  id: string;
  chiefAgentId: string;
  agentId: string;
  threadId: string;
  reason: string;
  status: string;
  retryCount: number;
  updatedAt: number;
}

export interface IncidentIdInput {
  incidentId: string;
}

export interface BurstPartView {
  id: string;
  title: string;
  status: string;
  restarts: number;
}

export interface BurstJobView {
  id: string;
  agentId: string;
  parentThreadId: string;
  instructions: string;
  maxConcurrent: number;
  parts: BurstPartView[];
  mergedOutput: string | null;
  updatedAt: number;
}

export interface CreateBurstJobInput {
  agentId: string;
  parentThreadId: string;
  instructions: string;
  maxConcurrent?: number;
  parts: Array<{ title: string; prompt: string }>;
}

export interface BurstJobIdInput {
  jobId: string;
}

export interface SavedRecipeView {
  id: string;
  agentId: string;
  request: string;
  createdAt: number;
}

export interface SavedRecipeIdInput {
  recipeId: string;
}

export type DecisionRouterProvider = "workers-ai" | "jev" | "openrouter" | "custom-systemone" | "custom-openai";

export interface DecisionRouterConfigView {
  enabled: boolean;
  provider: DecisionRouterProvider;
  apiKey: string;
  accountId?: string;
  baseUrl?: string;
  model?: string;
  confidenceThreshold?: number;
}

export interface RouteChannelAutoInput {
  channelName: string;
  messageText: string;
  fallbackLeadId: string;
  candidates: Array<{ id: string; name: string; title?: string; description?: string }>;
}

export interface RouteChannelAutoResultView {
  mode: "member" | "all" | "lead";
  agentId?: string;
  reason?: string;
  confidence?: number;
  latencyMs: number;
}

export function isEventAutomationList(value: unknown): value is EventAutomationView[] {
  return isArrayOf(
    value,
    (item): item is EventAutomationView =>
      isDynamicRecord(item) && isString(item.id) && isString(item.name) && isString(item.code) && isBoolean(item.enabled),
  );
}

export function isEventAutomationView(value: unknown): value is EventAutomationView {
  return isDynamicRecord(value) && isString(value.id) && isString(value.name) && isString(value.code) && isBoolean(value.enabled);
}

export function isEventAutomationRunView(value: unknown): value is EventAutomationRunView {
  return isDynamicRecord(value) && isString(value.action) && isString(value.runId);
}

export function isTeamIncidentList(value: unknown): value is TeamIncidentView[] {
  return isArrayOf(
    value,
    (item): item is TeamIncidentView =>
      isDynamicRecord(item) && isString(item.id) && isString(item.agentId) && isString(item.threadId) && isString(item.status),
  );
}

export function isTeamIncidentView(value: unknown): value is TeamIncidentView {
  return isDynamicRecord(value) && isString(value.id) && isString(value.agentId) && isString(value.threadId) && isString(value.status);
}

export function isBurstJobList(value: unknown): value is BurstJobView[] {
  return isArrayOf(
    value,
    (item): item is BurstJobView =>
      isDynamicRecord(item) && isString(item.id) && isString(item.agentId) && Array.isArray(item.parts),
  );
}

export function isBurstJobView(value: unknown): value is BurstJobView {
  return isDynamicRecord(value) && isString(value.id) && isString(value.agentId) && Array.isArray(value.parts);
}

export function isSavedRecipeList(value: unknown): value is SavedRecipeView[] {
  return isArrayOf(
    value,
    (item): item is SavedRecipeView =>
      isDynamicRecord(item) && isString(item.id) && isString(item.agentId) && isString(item.request),
  );
}

export function isDecisionRouterConfigView(value: unknown): value is DecisionRouterConfigView {
  return isDynamicRecord(value) && isBoolean(value.enabled) && isString(value.provider) && isString(value.apiKey);
}

export function isRouteChannelAutoResultView(value: unknown): value is RouteChannelAutoResultView {
  return isDynamicRecord(value) && (value.mode === "member" || value.mode === "all" || value.mode === "lead") && isNumber(value.latencyMs);
}

export function parseSaveEventAutomationInput(value: unknown): SaveEventAutomationInput {
  if (!isDynamicRecord(value) || !isString(value.id) || !isString(value.name) || !isString(value.code)) {
    throw new Error("Invalid event automation definition.");
  }
  return {
    id: value.id.trim(),
    ...(isString(value.agentId) ? { agentId: value.agentId.trim() } : {}),
    name: value.name.trim().slice(0, 120),
    code: value.code,
    enabled: value.enabled !== false,
  };
}

export function parseDispatchEventAutomationInput(value: unknown): DispatchEventAutomationInput {
  if (!isDynamicRecord(value) || !isString(value.automationId) || !isString(value.eventId) || !isString(value.type)) {
    throw new Error("Invalid event dispatch payload.");
  }
  return {
    automationId: value.automationId.trim(),
    eventId: value.eventId.trim(),
    type: value.type.trim(),
    ...(isDynamicRecord(value.data) ? { data: value.data } : {}),
  };
}

export function parseIncidentIdInput(value: unknown): IncidentIdInput {
  if (!isDynamicRecord(value) || !isString(value.incidentId) || !value.incidentId.trim()) {
    throw new Error("Invalid incident id.");
  }
  return { incidentId: value.incidentId.trim() };
}

export function parseCreateBurstJobInput(value: unknown): CreateBurstJobInput {
  if (!isDynamicRecord(value) || !isString(value.agentId) || !isString(value.parentThreadId) || !Array.isArray(value.parts)) {
    throw new Error("Invalid burst job payload.");
  }
  return {
    agentId: value.agentId.trim(),
    parentThreadId: value.parentThreadId.trim(),
    instructions: isString(value.instructions) ? value.instructions : "",
    ...(isNumber(value.maxConcurrent) ? { maxConcurrent: value.maxConcurrent } : {}),
    parts: value.parts
      .filter((p): p is { title: string; prompt: string } => isDynamicRecord(p) && isString(p.title) && isString(p.prompt))
      .slice(0, 24),
  };
}

export function parseBurstJobIdInput(value: unknown): BurstJobIdInput {
  if (!isDynamicRecord(value) || !isString(value.jobId) || !value.jobId.trim()) {
    throw new Error("Invalid burst job id.");
  }
  return { jobId: value.jobId.trim() };
}

export function parseSavedRecipeIdInput(value: unknown): SavedRecipeIdInput {
  if (!isDynamicRecord(value) || !isString(value.recipeId) || !value.recipeId.trim()) {
    throw new Error("Invalid saved recipe id.");
  }
  return { recipeId: value.recipeId.trim() };
}

export function parseSetDecisionRouterConfigInput(value: unknown): DecisionRouterConfigView {
  if (!isDynamicRecord(value) || !isString(value.provider)) {
    throw new Error("Invalid decision router config.");
  }
  const provider: DecisionRouterProvider =
    value.provider === "workers-ai" ||
    value.provider === "openrouter" ||
    value.provider === "custom-systemone" ||
    value.provider === "custom-openai"
      ? value.provider
      : "jev";
  return {
    enabled: value.enabled === true,
    provider,
    apiKey: isString(value.apiKey) ? value.apiKey : "",
    ...(isString(value.accountId) ? { accountId: value.accountId } : {}),
    ...(isString(value.baseUrl) ? { baseUrl: value.baseUrl } : {}),
    ...(isString(value.model) ? { model: value.model } : {}),
    ...(isNumber(value.confidenceThreshold) ? { confidenceThreshold: value.confidenceThreshold } : {}),
  };
}

export function parseRouteChannelAutoInput(value: unknown): RouteChannelAutoInput {
  if (!isDynamicRecord(value) || !isString(value.messageText) || !isString(value.fallbackLeadId) || !Array.isArray(value.candidates)) {
    throw new Error("Invalid channel auto-routing request.");
  }
  return {
    channelName: isString(value.channelName) ? value.channelName : "#channel",
    messageText: value.messageText,
    fallbackLeadId: value.fallbackLeadId,
    candidates: value.candidates
      .filter((c): c is { id: string; name: string; title?: string; description?: string } => isDynamicRecord(c) && isString(c.id) && isString(c.name))
      .map((c) => ({
        id: c.id,
        name: c.name,
        ...(isString(c.title) ? { title: c.title } : {}),
        ...(isString(c.description) ? { description: c.description } : {}),
      })),
  };
}
