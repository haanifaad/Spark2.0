import { isBoundedString, isIdentifier } from "./ipc-bounded-values";
import type { ProjectGuardrailPreset } from "./ipc-projects";
import { PROJECT_GUARDRAIL_PRESETS } from "./ipc-projects";
import { isBoolean, isDynamicRecord, isNumber, isOneOf, isString } from "./runtime-values";

// ─────────────────────────────────────────────────────────────────────────────
// Boss Bot — Project-Only Master Orchestrator Contracts
// ─────────────────────────────────────────────────────────────────────────────

export const BOSS_BOT_STATUSES = [
  "idle",
  "planning",
  "orchestrating",
  "paused",
  "waiting_approval",
  "completed",
  "failed",
] as const;
export type BossBotStatus = (typeof BOSS_BOT_STATUSES)[number];

export const BOSS_BOT_MANAGED_BOT_TYPES = [
  "coding",
  "research",
  "browser",
  "computer-use",
  "file-management",
  "general",
] as const;
export type BossBotManagedBotType = (typeof BOSS_BOT_MANAGED_BOT_TYPES)[number];

export const BOSS_BOT_TASK_STATES = [
  "queued",
  "assigned",
  "running",
  "review",
  "completed",
  "paused",
  "failed",
  "cancelled",
  "retrying",
] as const;
export type BossBotTaskState = (typeof BOSS_BOT_TASK_STATES)[number];

/** Explicit state machine transitions enforced at the persistence/service layer. */
export const BOSS_BOT_TASK_TRANSITIONS: Readonly<Record<BossBotTaskState, readonly BossBotTaskState[]>> = {
  queued: ["assigned", "paused", "cancelled", "failed"],
  assigned: ["running", "queued", "paused", "cancelled", "failed"],
  running: ["review", "paused", "failed", "cancelled"],
  review: ["completed", "retrying", "assigned", "failed", "paused", "cancelled"],
  paused: ["queued", "assigned", "running", "review", "cancelled"],
  retrying: ["assigned", "running", "failed", "paused", "cancelled"],
  failed: ["retrying", "queued", "assigned", "cancelled"],
  completed: [],
  cancelled: [],
};

export const BOSS_BOT_ACTION_KINDS = [
  "read_permitted_file",
  "assign_task",
  "create_bot",
  "disable_user_bot",
  "delete_project_file",
  "merge_worktree",
  "change_project_permissions",
  "access_secret_file",
] as const;
export type BossBotActionKind = (typeof BOSS_BOT_ACTION_KINDS)[number];

export const BOSS_BOT_SAFETY_DECISIONS = ["automatic", "configurable", "approval_required", "denied"] as const;
export type BossBotSafetyDecision = (typeof BOSS_BOT_SAFETY_DECISIONS)[number];

export interface BossBotSafetyRule {
  actionKind: BossBotActionKind;
  label: string;
  requirement: BossBotSafetyDecision;
  overridableByTurbo: boolean;
}

/** Non-overridable safety matrix — even Turbo cannot bypass approval_required or denied rows. */
export const BOSS_BOT_SAFETY_MATRIX: readonly BossBotSafetyRule[] = [
  {
    actionKind: "read_permitted_file",
    label: "Read permitted project files",
    requirement: "automatic",
    overridableByTurbo: true,
  },
  {
    actionKind: "assign_task",
    label: "Assign tasks",
    requirement: "automatic",
    overridableByTurbo: true,
  },
  {
    actionKind: "create_bot",
    label: "Create normal bots",
    requirement: "configurable",
    overridableByTurbo: true,
  },
  {
    actionKind: "disable_user_bot",
    label: "Disable user-created bot",
    requirement: "approval_required",
    overridableByTurbo: false,
  },
  {
    actionKind: "delete_project_file",
    label: "Delete project files",
    requirement: "approval_required",
    overridableByTurbo: false,
  },
  {
    actionKind: "merge_worktree",
    label: "Merge worktree into main workspace",
    requirement: "approval_required",
    overridableByTurbo: false,
  },
  {
    actionKind: "change_project_permissions",
    label: "Change project permissions",
    requirement: "approval_required",
    overridableByTurbo: false,
  },
  {
    actionKind: "access_secret_file",
    label: "Access blocked secret files",
    requirement: "denied",
    overridableByTurbo: false,
  },
];

export interface BossBotResourceLimits {
  maxConcurrentAgents: number;
  maxConcurrentTasks: number;
  maxSubagentsPerBot: number;
  taskTimeoutMinutes: number;
  stallDetectionMinutes: number;
  maxAutoRetries: number;
  maxParallelWorktrees: number;
  tokenBudgetPerRun: number;
  preferredModel: string | null;
}

export const DEFAULT_BOSS_BOT_RESOURCE_LIMITS: BossBotResourceLimits = {
  maxConcurrentAgents: 4,
  maxConcurrentTasks: 6,
  maxSubagentsPerBot: 2,
  taskTimeoutMinutes: 30,
  stallDetectionMinutes: 5,
  maxAutoRetries: 1,
  maxParallelWorktrees: 4,
  tokenBudgetPerRun: 500_000,
  preferredModel: null,
};

export interface BossBotConfig {
  projectId: string;
  name: string;
  badge: string;
  status: BossBotStatus;
  /** Separate permission preset inside the Project (distinct from Project's default preset). */
  permissionPreset: ProjectGuardrailPreset;
  autoCreateBots: boolean;
  allowCrossProjectLearning: boolean;
  managedBotTypes: BossBotManagedBotType[];
  limits: BossBotResourceLimits;
  createdAt: string;
  updatedAt: string;
}

export interface BossBotMember {
  projectId: string;
  agentId: string;
  name: string;
  specialty: string;
  botType: BossBotManagedBotType;
  createdBy: "user" | "boss-bot";
  enabled: boolean;
  capabilities: string[];
  tools: string[];
  modelId: string | null;
  maxCapacity: number;
  activeTaskCount: number;
  successCount: number;
  failureCount: number;
  lastActiveAt: string | null;
  createdAt: string;
}

export interface BossBotNegotiationResult {
  accepted: boolean;
  score: number;
  hasTools: boolean;
  hasModelCapability: boolean;
  hasProjectAccess: boolean;
  hasCapacity: boolean;
  reasons: string[];
}

export const BOSS_BOT_RECOVERY_CAUSES = [
  "wrong_assignment",
  "task_too_large",
  "wrong_approach",
  "timeout",
  "tool_error",
  "unknown",
] as const;
export type BossBotRecoveryCause = (typeof BOSS_BOT_RECOVERY_CAUSES)[number];

export const BOSS_BOT_RECOVERY_ACTIONS = ["reassign", "split", "change_approach", "retry", "escalate"] as const;
export type BossBotRecoveryAction = (typeof BOSS_BOT_RECOVERY_ACTIONS)[number];

export interface BossBotRecoveryAnalysis {
  cause: BossBotRecoveryCause;
  recommendedAction: BossBotRecoveryAction;
  summary: string;
  evidence: string[];
  analyzedAt: string;
}

export interface BossBotTask {
  id: string;
  projectId: string;
  runId: string | null;
  parentTaskId: string | null;
  title: string;
  description: string;
  acceptanceCriteria: string[];
  requiredBotType: BossBotManagedBotType;
  requiredCapabilities: string[];
  requiredTools: string[];
  dependsOn: string[];
  parallelGroup: string | null;
  state: BossBotTaskState;
  assignedBotId: string | null;
  /** Optional: bots can complete tasks directly without launching subagents. */
  allowSubagents: boolean;
  worktreePath: string | null;
  projectTaskId?: string | null;
  idempotencyKey?: string | null;
  executionId?: string | null;
  createdBy: "boss-bot" | "user";
  performedByBoss: boolean;
  retryCount: number;
  tokensUsed: number;
  error: string | null;
  verificationRunId: string | null;
  verificationPassed: boolean | null;
  verificationSummary: string | null;
  negotiation: BossBotNegotiationResult | null;
  recovery: BossBotRecoveryAnalysis | null;
  lastHeartbeatAt: string | null;
  timeoutAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export const BOSS_BOT_APPROVAL_STATUSES = ["pending", "approved", "rejected"] as const;
export type BossBotApprovalStatus = (typeof BOSS_BOT_APPROVAL_STATUSES)[number];

export const BOSS_BOT_APPROVAL_EXECUTION_STATUSES = [
  "pending",
  "executed",
  "execution_failed",
  "expired",
  "rejected",
  "cancelled",
] as const;
export type BossBotApprovalExecutionStatus = (typeof BOSS_BOT_APPROVAL_EXECUTION_STATUSES)[number];

export interface BossBotApproval {
  id: string;
  projectId: string;
  runId: string | null;
  actionKind: BossBotActionKind;
  title: string;
  summary: string;
  targetRef: string | null;
  payloadJson: string;
  status: BossBotApprovalStatus;
  executionStatus?: BossBotApprovalExecutionStatus;
  executionError?: string | null;
  executedAt?: string | null;
  expiresAt?: string | null;
  targetFingerprint?: string | null;
  consequences?: string;
  resolvedBy?: string | null;
  rationale: string;
  requestedAt: string;
  resolvedAt: string | null;
}

export interface BossBotDecisionTrace {
  id: string;
  projectId: string;
  runId: string | null;
  kind: string;
  title: string;
  rationale: string;
  evidence: string[];
  createdAt: string;
}

export const BOSS_BOT_RUN_STATUSES = ["planning", "running", "paused", "completed", "failed", "cancelled"] as const;
export type BossBotRunStatus = (typeof BOSS_BOT_RUN_STATUSES)[number];

export interface BossBotRunRecord {
  id: string;
  projectId: string;
  objective: string;
  planSummary: string;
  status: BossBotRunStatus;
  agentsInvolved: string[];
  decisionsMade: string[];
  filesChanged: string[];
  verificationResults: string[];
  tokensUsed: number;
  outcomeSummary: string | null;
  provenance?: string | null;
  startedAt: string;
  endedAt: string | null;
}

export const BOSS_BOT_MEMORY_KINDS = [
  "objective",
  "architecture",
  "failure",
  "capability",
  "issue",
  "history",
] as const;
export type BossBotMemoryKind = (typeof BOSS_BOT_MEMORY_KINDS)[number];

export interface BossBotMemoryEntry {
  id: string;
  projectId: string;
  kind: BossBotMemoryKind;
  title: string;
  content: string;
  sourceRef: string | null;
  createdAt: string;
}

export const BOSS_BOT_HEALTH_STATUSES = ["healthy", "warning", "critical"] as const;
export type BossBotHealthStatus = (typeof BOSS_BOT_HEALTH_STATUSES)[number];

export interface BossBotHealthReport {
  projectId: string;
  architectureHealth: number;
  buildHealth: number;
  testHealth: number;
  securityFindings: number;
  techDebtCount: number;
  progressPercent: number;
  overallScore: number;
  status: BossBotHealthStatus;
  summary: string;
  assessedAt: string;
}

export const BOSS_BOT_COMM_INSIGHT_KINDS = [
  "conflict",
  "missing_info",
  "repetition",
  "decision_summary",
] as const;
export type BossBotCommInsightKind = (typeof BOSS_BOT_COMM_INSIGHT_KINDS)[number];

export interface BossBotCommunicationInsight {
  id: string;
  projectId: string;
  channelId: string | null;
  kind: BossBotCommInsightKind;
  title: string;
  summary: string;
  involvedAgents: string[];
  recommendedAction: string;
  resolved: boolean;
  createdAt: string;
}

export interface BossBotCrossProjectLesson {
  id: string;
  sourceCategory: BossBotManagedBotType;
  title: string;
  lesson: string;
  tags: string[];
  createdAt: string;
}

export interface BossBotActionEvaluation {
  actionKind: BossBotActionKind;
  decision: "allow" | "ask" | "deny";
  requirement: BossBotSafetyDecision;
  overridableByTurbo: boolean;
  effectivePreset: ProjectGuardrailPreset;
  reason: string;
}

export interface BossBotSupervisionAlert {
  kind: "stall" | "failure" | "conflict" | "duplicate" | "timeout";
  taskId: string | null;
  botId: string | null;
  summary: string;
  recommendedAction: string;
}

export interface BossBotSupervisionReport {
  checkedAt: string;
  activeBots: number;
  activeTasks: number;
  alerts: BossBotSupervisionAlert[];
  reassignedTaskIds: string[];
}

export interface BossBotChatStep {
  id: string;
  label: string;
  detail: string;
  status: "done" | "running" | "failed" | "blocked";
  durationMs?: number;
}

export interface BossBotChatAttachment {
  kind: "folder" | "file" | "agent" | "channel" | "task";
  label: string;
  ref: string;
}

export interface BossBotChatMessage {
  id: string;
  projectId: string;
  role: "user" | "boss" | "system";
  text: string;
  steps: BossBotChatStep[];
  attachments: BossBotChatAttachment[];
  approvalId: string | null;
  createdAt: string;
}

export interface BossBotRealAgentSummary {
  id: string;
  name: string;
  description: string;
  provider: string;
  model: string;
  avatarSeed: string;
  avatarHue: number | null;
  avatarColor: string | null;
}

export interface BossBotRealChannelSummary {
  id: string;
  name: string;
  title: string;
  memberCount: number;
  archived: boolean;
}

export interface SendBossBotMessageInput {
  projectId: string;
  text: string;
  allowSubagents?: boolean;
}

export const BOSS_BOT_DELIVERY_STATUSES = [
  "queued",
  "submitted",
  "accepted",
  "running",
  "completed",
  "failed",
  "cancelled",
  "unknown",
] as const;
export type BossBotDeliveryStatus = (typeof BOSS_BOT_DELIVERY_STATUSES)[number];

export interface SendBossBotMessageResult {
  userMessage: BossBotChatMessage;
  bossMessage: BossBotChatMessage;
  approvalCreated: BossBotApproval | null;
  createdAgent: BossBotRealAgentSummary | null;
  createdChannel: BossBotRealChannelSummary | null;
  delegatedAgentId: string | null;
  providerStatus?: "ok" | "unavailable" | "error" | "direct";
  provenance?: string | null;
}

export interface CreateRealProjectAgentInput {
  projectId: string;
  name: string;
  description: string;
  botType?: BossBotManagedBotType;
  specialty?: string;
  provider?: string;
  model?: string;
}

export interface CreateRealProjectChannelInput {
  projectId: string;
  name: string;
  title?: string;
  instructions?: string;
  memberAgentIds?: string[];
}

export interface DelegateToRealAgentInput {
  projectId: string;
  agentId: string;
  text: string;
  idempotencyKey?: string;
  taskId?: string;
  sessionId?: string;
}

export interface DelegateToRealAgentResult {
  agentId: string;
  agentName: string;
  accepted: boolean;
  message: string;
  executionId?: string | null;
  deliveryStatus?: BossBotDeliveryStatus;
  deduplicated?: boolean;
}

export interface BossBotDashboardSnapshot {
  config: BossBotConfig;
  bots: BossBotMember[];
  tasks: BossBotTask[];
  approvals: BossBotApproval[];
  runs: BossBotRunRecord[];
  health: BossBotHealthReport;
  memory: BossBotMemoryEntry[];
  traces: BossBotDecisionTrace[];
  insights: BossBotCommunicationInsight[];
  lessons: BossBotCrossProjectLesson[];
  messages: BossBotChatMessage[];
  realAgents: BossBotRealAgentSummary[];
  realChannels: BossBotRealChannelSummary[];
  safetyMatrix: readonly BossBotSafetyRule[];
}

// ── Inputs ──────────────────────────────────────────────────────────────────

export interface BossBotProjectInput {
  projectId: string;
}

export interface UpdateBossBotConfigInput {
  projectId: string;
  permissionPreset?: ProjectGuardrailPreset;
  autoCreateBots?: boolean;
  allowCrossProjectLearning?: boolean;
  managedBotTypes?: BossBotManagedBotType[];
  limits?: Partial<BossBotResourceLimits>;
}

export interface EvaluateBossBotActionInput {
  projectId: string;
  actionKind: BossBotActionKind;
  targetPath?: string | null;
}

export interface PlanBossBotObjectiveInput {
  projectId: string;
  objective: string;
  allowSubagents?: boolean;
  autoCreateMissingBots?: boolean;
}

export interface PlanBossBotObjectiveResult {
  run: BossBotRunRecord;
  tasks: BossBotTask[];
  createdBots: BossBotMember[];
  approvalsCreated: BossBotApproval[];
  traces: BossBotDecisionTrace[];
  provenance?: string;
  fallbackReason?: string | null;
}

export interface EnrollBossBotMemberInput {
  projectId: string;
  agentId: string;
  name: string;
  specialty: string;
  botType?: BossBotManagedBotType;
  createdBy?: "user" | "boss-bot";
  capabilities?: string[];
  tools?: string[];
  modelId?: string | null;
  maxCapacity?: number;
}

export interface CreateSpecialistBotInput {
  projectId: string;
  name: string;
  specialty: string;
  botType?: BossBotManagedBotType;
  capabilities?: string[];
  tools?: string[];
  modelId?: string | null;
  maxCapacity?: number;
  forceNew?: boolean;
}

export interface CreateSpecialistBotResult {
  bot: BossBotMember | null;
  reused: boolean;
  approvalRequired: BossBotApproval | null;
  reason: string;
}

export interface SetBossBotMemberEnabledInput {
  projectId: string;
  agentId: string;
  enabled: boolean;
  reason?: string;
}

export interface SetBossBotMemberEnabledResult {
  bot: BossBotMember | null;
  approvalRequired: BossBotApproval | null;
  reason: string;
}

export interface CreateBossBotTaskInput {
  projectId: string;
  runId?: string | null;
  parentTaskId?: string | null;
  title: string;
  description?: string;
  acceptanceCriteria?: string[];
  requiredBotType?: BossBotManagedBotType;
  requiredCapabilities?: string[];
  requiredTools?: string[];
  dependsOn?: string[];
  parallelGroup?: string | null;
  allowSubagents?: boolean;
  createdBy?: "boss-bot" | "user";
  performedByBoss?: boolean;
}

export interface AssignBossBotTaskInput {
  projectId: string;
  taskId: string;
  botId: string;
  allowSubagents?: boolean;
  override?: boolean;
  reason?: string;
}

export interface TransitionBossBotTaskInput {
  projectId: string;
  taskId: string;
  nextState: BossBotTaskState;
  error?: string | null;
  tokensUsed?: number;
  reason?: string;
}

export interface CancelBossBotTaskInput {
  projectId: string;
  taskId: string;
  reason?: string;
}

export interface VerifyBossBotTaskInput {
  projectId: string;
  taskId: string;
  commands?: string[];
  cwd?: string | null;
  userApproved?: boolean;
}

export interface VerifyBossBotTaskResult {
  task: BossBotTask;
  passed: boolean;
  summary: string;
  verificationRunId: string | null;
}

export interface ResolveBossBotApprovalInput {
  projectId: string;
  approvalId: string;
  decision: "approved" | "rejected";
  note?: string;
  resolvedBy?: string;
}

export interface AnalyzeBossBotMessagesInput {
  projectId: string;
  channelId?: string | null;
  messages: Array<{ sender: string; text: string }>;
}

export interface AddBossBotMemoryInput {
  projectId: string;
  kind: BossBotMemoryKind;
  title: string;
  content: string;
  sourceRef?: string | null;
}

export interface ExportBossBotLessonInput {
  projectId: string;
  sourceCategory: BossBotManagedBotType;
  title: string;
  lesson: string;
  tags?: string[];
}

export interface ListBossBotLessonsInput {
  projectId: string;
}

// ── Parsers (Main Process IPC Validation) ───────────────────────────────────

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(isString);
}

function asBoundedString(value: unknown, max: number): string | null {
  return isBoundedString(value, max) ? value.trim() : null;
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  if (!isNumber(value) || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.round(value)));
}

export function parseBossBotProjectInput(value: unknown): BossBotProjectInput {
  if (!isDynamicRecord(value) || !isIdentifier(value.projectId)) {
    throw new Error("Invalid project id.");
  }
  return { projectId: value.projectId };
}

export function parseUpdateBossBotConfigInput(value: unknown): UpdateBossBotConfigInput {
  if (!isDynamicRecord(value) || !isIdentifier(value.projectId)) {
    throw new Error("Invalid Boss Bot config update.");
  }
  const out: UpdateBossBotConfigInput = { projectId: value.projectId };
  if (isOneOf(PROJECT_GUARDRAIL_PRESETS, value.permissionPreset)) {
    out.permissionPreset = value.permissionPreset;
  }
  if (isBoolean(value.autoCreateBots)) out.autoCreateBots = value.autoCreateBots;
  if (isBoolean(value.allowCrossProjectLearning)) {
    out.allowCrossProjectLearning = value.allowCrossProjectLearning;
  }
  if (Array.isArray(value.managedBotTypes)) {
    const valid = value.managedBotTypes.filter((item): item is BossBotManagedBotType =>
      isOneOf(BOSS_BOT_MANAGED_BOT_TYPES, item),
    );
    if (valid.length > 0) out.managedBotTypes = [...new Set(valid)];
  }
  if (isDynamicRecord(value.limits)) {
    const lim = value.limits;
    const patch: Partial<BossBotResourceLimits> = {};
    if (isNumber(lim.maxConcurrentAgents)) patch.maxConcurrentAgents = clampInt(lim.maxConcurrentAgents, 1, 32, 4);
    if (isNumber(lim.maxConcurrentTasks)) patch.maxConcurrentTasks = clampInt(lim.maxConcurrentTasks, 1, 64, 6);
    if (isNumber(lim.maxSubagentsPerBot)) patch.maxSubagentsPerBot = clampInt(lim.maxSubagentsPerBot, 0, 16, 2);
    if (isNumber(lim.taskTimeoutMinutes)) patch.taskTimeoutMinutes = clampInt(lim.taskTimeoutMinutes, 1, 240, 30);
    if (isNumber(lim.stallDetectionMinutes)) patch.stallDetectionMinutes = clampInt(lim.stallDetectionMinutes, 1, 120, 5);
    if (isNumber(lim.maxAutoRetries)) patch.maxAutoRetries = clampInt(lim.maxAutoRetries, 0, 10, 1);
    if (isNumber(lim.maxParallelWorktrees)) patch.maxParallelWorktrees = clampInt(lim.maxParallelWorktrees, 1, 16, 4);
    if (isNumber(lim.tokenBudgetPerRun)) patch.tokenBudgetPerRun = clampInt(lim.tokenBudgetPerRun, 1000, 10_000_000, 500_000);
    if (lim.preferredModel === null || isBoundedString(lim.preferredModel, 160)) {
      patch.preferredModel = lim.preferredModel === null ? null : lim.preferredModel.trim() || null;
    }
    out.limits = patch;
  }
  return out;
}

export function parseEvaluateBossBotActionInput(value: unknown): EvaluateBossBotActionInput {
  if (
    !isDynamicRecord(value) ||
    !isIdentifier(value.projectId) ||
    !isOneOf(BOSS_BOT_ACTION_KINDS, value.actionKind)
  ) {
    throw new Error("Invalid Boss Bot action evaluation input.");
  }
  return {
    projectId: value.projectId,
    actionKind: value.actionKind,
    targetPath: isString(value.targetPath) ? value.targetPath : null,
  };
}

export function parsePlanBossBotObjectiveInput(value: unknown): PlanBossBotObjectiveInput {
  if (!isDynamicRecord(value) || !isIdentifier(value.projectId)) {
    throw new Error("Invalid objective input.");
  }
  const objective = asBoundedString(value.objective, 4000);
  if (!objective) throw new Error("Objective is required.");
  return {
    projectId: value.projectId,
    objective,
    ...(isBoolean(value.allowSubagents) ? { allowSubagents: value.allowSubagents } : {}),
    ...(isBoolean(value.autoCreateMissingBots) ? { autoCreateMissingBots: value.autoCreateMissingBots } : {}),
  };
}

export function parseEnrollBossBotMemberInput(value: unknown): EnrollBossBotMemberInput {
  if (!isDynamicRecord(value) || !isIdentifier(value.projectId)) {
    throw new Error("Invalid project bot input.");
  }
  const agentId = asBoundedString(value.agentId, 160);
  const name = asBoundedString(value.name, 120);
  const specialty = asBoundedString(value.specialty, 200);
  if (!agentId || !name || !specialty) throw new Error("Bot id, name, and specialty are required.");
  return {
    projectId: value.projectId,
    agentId,
    name,
    specialty,
    botType: isOneOf(BOSS_BOT_MANAGED_BOT_TYPES, value.botType) ? value.botType : "general",
    createdBy: value.createdBy === "boss-bot" ? "boss-bot" : "user",
    capabilities: isStringArray(value.capabilities) ? value.capabilities.slice(0, 24) : [],
    tools: isStringArray(value.tools) ? value.tools.slice(0, 24) : [],
    modelId: isString(value.modelId) ? value.modelId : null,
    maxCapacity: clampInt(value.maxCapacity, 1, 16, 2),
  };
}

export function parseCreateSpecialistBotInput(value: unknown): CreateSpecialistBotInput {
  if (!isDynamicRecord(value) || !isIdentifier(value.projectId)) {
    throw new Error("Invalid specialist bot input.");
  }
  const name = asBoundedString(value.name, 120);
  const specialty = asBoundedString(value.specialty, 200);
  if (!name || !specialty) throw new Error("Bot name and specialty are required.");
  return {
    projectId: value.projectId,
    name,
    specialty,
    botType: isOneOf(BOSS_BOT_MANAGED_BOT_TYPES, value.botType) ? value.botType : "coding",
    capabilities: isStringArray(value.capabilities) ? value.capabilities.slice(0, 24) : [],
    tools: isStringArray(value.tools) ? value.tools.slice(0, 24) : [],
    modelId: isString(value.modelId) ? value.modelId : null,
    maxCapacity: clampInt(value.maxCapacity, 1, 16, 2),
    forceNew: value.forceNew === true,
  };
}

export function parseSetBossBotMemberEnabledInput(value: unknown): SetBossBotMemberEnabledInput {
  if (
    !isDynamicRecord(value) ||
    !isIdentifier(value.projectId) ||
    !isString(value.agentId) ||
    !value.agentId.trim() ||
    !isBoolean(value.enabled)
  ) {
    throw new Error("Invalid bot enable/disable input.");
  }
  return {
    projectId: value.projectId,
    agentId: value.agentId.trim(),
    enabled: value.enabled,
    ...(isString(value.reason) ? { reason: value.reason.trim().slice(0, 500) } : {}),
  };
}

export function parseCreateBossBotTaskInput(value: unknown): CreateBossBotTaskInput {
  if (!isDynamicRecord(value) || !isIdentifier(value.projectId)) {
    throw new Error("Invalid Boss Bot task input.");
  }
  const title = asBoundedString(value.title, 200);
  if (!title) throw new Error("Task title is required.");
  return {
    projectId: value.projectId,
    runId: isString(value.runId) ? value.runId : null,
    parentTaskId: isString(value.parentTaskId) ? value.parentTaskId : null,
    title,
    description: isString(value.description) ? value.description.slice(0, 4000) : "",
    acceptanceCriteria: isStringArray(value.acceptanceCriteria) ? value.acceptanceCriteria.slice(0, 20) : [],
    requiredBotType: isOneOf(BOSS_BOT_MANAGED_BOT_TYPES, value.requiredBotType) ? value.requiredBotType : "coding",
    requiredCapabilities: isStringArray(value.requiredCapabilities) ? value.requiredCapabilities.slice(0, 16) : [],
    requiredTools: isStringArray(value.requiredTools) ? value.requiredTools.slice(0, 16) : [],
    dependsOn: isStringArray(value.dependsOn) ? value.dependsOn.slice(0, 24) : [],
    parallelGroup: isString(value.parallelGroup) ? value.parallelGroup : null,
    allowSubagents: value.allowSubagents === true,
    createdBy: value.createdBy === "user" ? "user" : "boss-bot",
    performedByBoss: value.performedByBoss === true,
  };
}

export function parseAssignBossBotTaskInput(value: unknown): AssignBossBotTaskInput {
  if (
    !isDynamicRecord(value) ||
    !isIdentifier(value.projectId) ||
    !isString(value.taskId) ||
    !value.taskId ||
    !isString(value.botId) ||
    !value.botId
  ) {
    throw new Error("Invalid task assignment input.");
  }
  return {
    projectId: value.projectId,
    taskId: value.taskId,
    botId: value.botId,
    ...(isBoolean(value.allowSubagents) ? { allowSubagents: value.allowSubagents } : {}),
    override: value.override === true,
    ...(isString(value.reason) ? { reason: value.reason.trim().slice(0, 500) } : {}),
  };
}

export function parseTransitionBossBotTaskInput(value: unknown): TransitionBossBotTaskInput {
  if (
    !isDynamicRecord(value) ||
    !isIdentifier(value.projectId) ||
    !isString(value.taskId) ||
    !value.taskId ||
    !isOneOf(BOSS_BOT_TASK_STATES, value.nextState)
  ) {
    throw new Error("Invalid task state transition input.");
  }
  return {
    projectId: value.projectId,
    taskId: value.taskId,
    nextState: value.nextState,
    ...(value.error === null || isString(value.error) ? { error: value.error } : {}),
    ...(isNumber(value.tokensUsed) && Number.isFinite(value.tokensUsed)
      ? { tokensUsed: Math.max(0, Math.round(value.tokensUsed)) }
      : {}),
    ...(isString(value.reason) ? { reason: value.reason.trim().slice(0, 500) } : {}),
  };
}

export function parseCancelBossBotTaskInput(value: unknown): CancelBossBotTaskInput {
  if (!isDynamicRecord(value) || !isIdentifier(value.projectId) || !isString(value.taskId) || !value.taskId) {
    throw new Error("Invalid task cancel input.");
  }
  return {
    projectId: value.projectId,
    taskId: value.taskId,
    ...(isString(value.reason) ? { reason: value.reason.trim().slice(0, 500) } : {}),
  };
}

export function parseVerifyBossBotTaskInput(value: unknown): VerifyBossBotTaskInput {
  if (!isDynamicRecord(value) || !isIdentifier(value.projectId) || !isString(value.taskId) || !value.taskId) {
    throw new Error("Invalid task verification input.");
  }
  return {
    projectId: value.projectId,
    taskId: value.taskId,
    ...(isStringArray(value.commands) ? { commands: value.commands.slice(0, 12) } : {}),
    ...(value.cwd === null || isString(value.cwd) ? { cwd: value.cwd } : {}),
    userApproved: value.userApproved === true,
  };
}

export function parseResolveBossBotApprovalInput(value: unknown): ResolveBossBotApprovalInput {
  if (
    !isDynamicRecord(value) ||
    !isIdentifier(value.projectId) ||
    !isString(value.approvalId) ||
    !value.approvalId ||
    (value.decision !== "approved" && value.decision !== "rejected")
  ) {
    throw new Error("Invalid approval resolution input.");
  }
  return {
    projectId: value.projectId,
    approvalId: value.approvalId,
    decision: value.decision,
    ...(isString(value.note) ? { note: value.note.trim().slice(0, 500) } : {}),
    ...(isString(value.resolvedBy) ? { resolvedBy: value.resolvedBy.trim().slice(0, 120) } : {}),
  };
}

export function parseAnalyzeBossBotMessagesInput(value: unknown): AnalyzeBossBotMessagesInput {
  if (!isDynamicRecord(value) || !isIdentifier(value.projectId) || !Array.isArray(value.messages)) {
    throw new Error("Invalid communication analysis input.");
  }
  const messages = value.messages
    .filter((item): item is { sender: string; text: string } => isDynamicRecord(item) && isString(item.sender) && isString(item.text))
    .slice(0, 100)
    .map((m) => ({ sender: m.sender.trim().slice(0, 120), text: m.text.trim().slice(0, 2000) }))
    .filter((m) => m.sender && m.text);
  return {
    projectId: value.projectId,
    channelId: isString(value.channelId) ? value.channelId : null,
    messages,
  };
}

export function parseAddBossBotMemoryInput(value: unknown): AddBossBotMemoryInput {
  if (!isDynamicRecord(value) || !isIdentifier(value.projectId) || !isOneOf(BOSS_BOT_MEMORY_KINDS, value.kind)) {
    throw new Error("Invalid memory entry input.");
  }
  const title = asBoundedString(value.title, 200);
  const content = asBoundedString(value.content, 4000);
  if (!title || !content) throw new Error("Memory title and content are required.");
  return {
    projectId: value.projectId,
    kind: value.kind,
    title,
    content,
    sourceRef: isString(value.sourceRef) ? value.sourceRef : null,
  };
}

export function parseExportBossBotLessonInput(value: unknown): ExportBossBotLessonInput {
  if (!isDynamicRecord(value) || !isIdentifier(value.projectId)) {
    throw new Error("Invalid cross-project lesson input.");
  }
  const title = asBoundedString(value.title, 200);
  const lesson = asBoundedString(value.lesson, 2000);
  if (!title || !lesson) throw new Error("Lesson title and text are required.");
  return {
    projectId: value.projectId,
    sourceCategory: isOneOf(BOSS_BOT_MANAGED_BOT_TYPES, value.sourceCategory) ? value.sourceCategory : "general",
    title,
    lesson,
    tags: isStringArray(value.tags) ? value.tags.slice(0, 16) : [],
  };
}

export function parseListBossBotLessonsInput(value: unknown): ListBossBotLessonsInput {
  return parseBossBotProjectInput(value);
}

// ── Decoders (Preload IPC Bridge Validation) ────────────────────────────────

export function decodeBossBotConfig(v: unknown): BossBotConfig {
  if (!isDynamicRecord(v) || !isIdentifier(v.projectId) || !isString(v.name)) {
    throw new Error("Invalid Boss Bot config.");
  }
  return v as unknown as BossBotConfig;
}

export function decodeBossBotActionEvaluation(v: unknown): BossBotActionEvaluation {
  if (!isDynamicRecord(v) || !isOneOf(BOSS_BOT_ACTION_KINDS, v.actionKind)) {
    throw new Error("Invalid Boss Bot action evaluation.");
  }
  return v as unknown as BossBotActionEvaluation;
}

export function decodeBossBotDashboardSnapshot(v: unknown): BossBotDashboardSnapshot {
  if (
    !isDynamicRecord(v) ||
    !isDynamicRecord(v.config) ||
    !Array.isArray(v.bots) ||
    !Array.isArray(v.tasks) ||
    !Array.isArray(v.approvals) ||
    !Array.isArray(v.runs) ||
    !Array.isArray(v.messages) ||
    !Array.isArray(v.realAgents) ||
    !Array.isArray(v.realChannels) ||
    !isDynamicRecord(v.health)
  ) {
    throw new Error("Invalid Boss Bot dashboard snapshot.");
  }
  return v as unknown as BossBotDashboardSnapshot;
}

export function decodePlanBossBotObjectiveResult(v: unknown): PlanBossBotObjectiveResult {
  if (!isDynamicRecord(v) || !isDynamicRecord(v.run) || !Array.isArray(v.tasks)) {
    throw new Error("Invalid Boss Bot plan result.");
  }
  return v as unknown as PlanBossBotObjectiveResult;
}

export function decodeBossBotSupervisionReport(v: unknown): BossBotSupervisionReport {
  if (!isDynamicRecord(v) || !isString(v.checkedAt) || !Array.isArray(v.alerts)) {
    throw new Error("Invalid Boss Bot supervision report.");
  }
  return v as unknown as BossBotSupervisionReport;
}

export function decodeBossBotMemberList(v: unknown): BossBotMember[] {
  if (!Array.isArray(v)) throw new Error("Invalid Boss Bot member list.");
  return v as BossBotMember[];
}

export function decodeBossBotMember(v: unknown): BossBotMember {
  if (!isDynamicRecord(v) || !isString(v.agentId) || !isString(v.projectId)) {
    throw new Error("Invalid Boss Bot member.");
  }
  return v as unknown as BossBotMember;
}

export function decodeCreateSpecialistBotResult(v: unknown): CreateSpecialistBotResult {
  if (!isDynamicRecord(v) || !isBoolean(v.reused) || !isString(v.reason)) {
    throw new Error("Invalid create specialist bot result.");
  }
  return v as unknown as CreateSpecialistBotResult;
}

export function decodeSetBossBotMemberEnabledResult(v: unknown): SetBossBotMemberEnabledResult {
  if (!isDynamicRecord(v) || !isString(v.reason)) {
    throw new Error("Invalid set bot enabled result.");
  }
  return v as unknown as SetBossBotMemberEnabledResult;
}

export function decodeBossBotTask(v: unknown): BossBotTask {
  if (!isDynamicRecord(v) || !isString(v.id) || !isOneOf(BOSS_BOT_TASK_STATES, v.state)) {
    throw new Error("Invalid Boss Bot task.");
  }
  return v as unknown as BossBotTask;
}

export function decodeVerifyBossBotTaskResult(v: unknown): VerifyBossBotTaskResult {
  if (!isDynamicRecord(v) || !isBoolean(v.passed) || !isString(v.summary)) {
    throw new Error("Invalid Boss Bot verification result.");
  }
  return v as unknown as VerifyBossBotTaskResult;
}

export function decodeBossBotApproval(v: unknown): BossBotApproval {
  if (!isDynamicRecord(v) || !isString(v.id) || !isOneOf(BOSS_BOT_APPROVAL_STATUSES, v.status)) {
    throw new Error("Invalid Boss Bot approval.");
  }
  return v as unknown as BossBotApproval;
}

export function decodeBossBotCommunicationInsightList(v: unknown): BossBotCommunicationInsight[] {
  if (!Array.isArray(v)) throw new Error("Invalid communication insights.");
  return v as BossBotCommunicationInsight[];
}

export function decodeBossBotHealthReport(v: unknown): BossBotHealthReport {
  if (!isDynamicRecord(v) || !isString(v.projectId) || !isNumber(v.overallScore)) {
    throw new Error("Invalid Boss Bot health report.");
  }
  return v as unknown as BossBotHealthReport;
}

export function decodeBossBotMemoryEntry(v: unknown): BossBotMemoryEntry {
  if (!isDynamicRecord(v) || !isString(v.id) || !isOneOf(BOSS_BOT_MEMORY_KINDS, v.kind)) {
    throw new Error("Invalid Boss Bot memory entry.");
  }
  return v as unknown as BossBotMemoryEntry;
}

export function decodeBossBotCrossProjectLesson(v: unknown): BossBotCrossProjectLesson {
  if (!isDynamicRecord(v) || !isString(v.id) || !isString(v.title)) {
    throw new Error("Invalid Boss Bot lesson.");
  }
  return v as unknown as BossBotCrossProjectLesson;
}

export function decodeBossBotCrossProjectLessonList(v: unknown): BossBotCrossProjectLesson[] {
  if (!Array.isArray(v)) throw new Error("Invalid Boss Bot lessons.");
  return v as BossBotCrossProjectLesson[];
}

export function parseSendBossBotMessageInput(value: unknown): SendBossBotMessageInput {
  if (!isDynamicRecord(value) || !isIdentifier(value.projectId)) {
    throw new Error("Invalid Boss Bot message input.");
  }
  const text = asBoundedString(value.text, 4000);
  if (!text) throw new Error("Message cannot be empty.");
  return {
    projectId: value.projectId,
    text,
    ...(isBoolean(value.allowSubagents) ? { allowSubagents: value.allowSubagents } : {}),
  };
}

export function parseCreateRealProjectAgentInput(value: unknown): CreateRealProjectAgentInput {
  if (!isDynamicRecord(value) || !isIdentifier(value.projectId)) {
    throw new Error("Invalid project bot creation input.");
  }
  const name = asBoundedString(value.name, 80);
  if (!name) throw new Error("Bot name is required.");
  const description = asBoundedString(value.description, 600) ?? `Specialist bot for this project.`;
  return {
    projectId: value.projectId,
    name,
    description,
    ...(isOneOf(BOSS_BOT_MANAGED_BOT_TYPES, value.botType) ? { botType: value.botType } : {}),
    ...(isString(value.specialty) ? { specialty: value.specialty.trim().slice(0, 200) } : {}),
    ...(isString(value.provider) ? { provider: value.provider.trim().slice(0, 120) } : {}),
    ...(isString(value.model) ? { model: value.model.trim().slice(0, 160) } : {}),
  };
}

export function parseCreateRealProjectChannelInput(value: unknown): CreateRealProjectChannelInput {
  if (!isDynamicRecord(value) || !isIdentifier(value.projectId)) {
    throw new Error("Invalid project channel creation input.");
  }
  const rawName = asBoundedString(value.name, 60);
  if (!rawName) throw new Error("Channel name is required.");
  const name = rawName.replace(/^#/, "").trim();
  if (!name) throw new Error("Channel name is required.");
  return {
    projectId: value.projectId,
    name,
    ...(isString(value.title) ? { title: value.title.trim().slice(0, 120) } : {}),
    ...(isString(value.instructions) ? { instructions: value.instructions.trim().slice(0, 2000) } : {}),
    ...(isStringArray(value.memberAgentIds) ? { memberAgentIds: value.memberAgentIds.slice(0, 24) } : {}),
  };
}

export function parseDelegateToRealAgentInput(value: unknown): DelegateToRealAgentInput {
  if (
    !isDynamicRecord(value) ||
    !isIdentifier(value.projectId) ||
    !isString(value.agentId) ||
    !value.agentId.trim()
  ) {
    throw new Error("Invalid delegation input.");
  }
  const text = asBoundedString(value.text, 4000);
  if (!text) throw new Error("Message text is required.");
  return {
    projectId: value.projectId,
    agentId: value.agentId.trim(),
    text,
    ...(isString(value.idempotencyKey) && value.idempotencyKey.trim()
      ? { idempotencyKey: value.idempotencyKey.trim().slice(0, 160) }
      : {}),
    ...(isString(value.taskId) && value.taskId.trim() ? { taskId: value.taskId.trim().slice(0, 160) } : {}),
    ...(isString(value.sessionId) && value.sessionId.trim() ? { sessionId: value.sessionId.trim().slice(0, 160) } : {}),
  };
}

export function decodeSendBossBotMessageResult(v: unknown): SendBossBotMessageResult {
  if (
    !isDynamicRecord(v) ||
    !isDynamicRecord(v.userMessage) ||
    !isString(v.userMessage.id) ||
    !isString(v.userMessage.text) ||
    !isDynamicRecord(v.bossMessage) ||
    !isString(v.bossMessage.id) ||
    !isString(v.bossMessage.text) ||
    !Array.isArray(v.bossMessage.steps) ||
    !Array.isArray(v.bossMessage.attachments)
  ) {
    throw new Error("Invalid Boss Bot message result.");
  }
  return v as unknown as SendBossBotMessageResult;
}

export function decodeBossBotRealAgentSummary(v: unknown): BossBotRealAgentSummary {
  if (!isDynamicRecord(v) || !isString(v.id) || !isString(v.name)) {
    throw new Error("Invalid project agent summary.");
  }
  return v as unknown as BossBotRealAgentSummary;
}

export function decodeBossBotRealChannelSummary(v: unknown): BossBotRealChannelSummary {
  if (!isDynamicRecord(v) || !isString(v.id) || !isString(v.name)) {
    throw new Error("Invalid project channel summary.");
  }
  return v as unknown as BossBotRealChannelSummary;
}

export function decodeDelegateToRealAgentResult(v: unknown): DelegateToRealAgentResult {
  if (!isDynamicRecord(v) || !isString(v.agentId) || !isBoolean(v.accepted)) {
    throw new Error("Invalid delegation result.");
  }
  return v as unknown as DelegateToRealAgentResult;
}
