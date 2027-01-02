import { INPUT_LIMITS } from "./input-limits";
import { isBoundedString, isIdentifier } from "./ipc-bounded-values";
import {
  type DynamicRecord,
  isBoolean,
  isDynamicRecord,
  isNumber,
  isOneOf,
  isString,
} from "./runtime-values";

export const PROJECT_FOLDER_LIMIT = 32;

export const PROJECT_LOCATION_TYPES = ["local", "remote"] as const;
export type ProjectLocationType = (typeof PROJECT_LOCATION_TYPES)[number];

export const PROJECT_MODES = ["local", "worktree"] as const;
export type ProjectExecutionMode = (typeof PROJECT_MODES)[number];

export const PROJECT_GUARDRAIL_PRESETS = ["inherit", "read-only", "workspace-safe", "full-power"] as const;
export type ProjectGuardrailPreset = (typeof PROJECT_GUARDRAIL_PRESETS)[number];

export const PROJECT_LIFECYCLE_STAGES = ["planning", "active", "paused", "maintenance", "archived"] as const;
export type ProjectLifecycleStage = (typeof PROJECT_LIFECYCLE_STAGES)[number];

export const PROJECT_FOLDER_ACCESS_MODES = ["read-only", "read-write"] as const;
export type ProjectFolderAccessMode = (typeof PROJECT_FOLDER_ACCESS_MODES)[number];

export const PROJECT_RULE_EFFECTS = ["deny", "ask", "allow"] as const;
export type ProjectRuleEffect = (typeof PROJECT_RULE_EFFECTS)[number];

export const PROJECT_RULE_TARGETS = ["path", "command", "url", "mcp"] as const;
export type ProjectRuleTargetKind = (typeof PROJECT_RULE_TARGETS)[number];

export interface ProjectFolderEntry {
  path: string;
  name: string;
  accessMode: ProjectFolderAccessMode;
  isPrimary: boolean;
  found: boolean;
  trusted: boolean;
  sortOrder: number;
  addedAt: string;
}

export interface ProjectFolderInspection {
  path: string;
  name: string;
  exists: boolean;
  isGitRepo: boolean;
  gitBranch: string | null;
  stackMarkers: string[];
  instructionFiles: string[];
  executableConfigs: string[];
  needsTrust: boolean;
}

export interface ProjectSummary {
  id: string;
  name: string;
  description: string;
  locationType: ProjectLocationType;
  serverId: string | null;
  primaryFolderPath: string | null;
  defaultMode: ProjectExecutionMode;
  guardrailPreset: ProjectGuardrailPreset;
  lifecycleStage: ProjectLifecycleStage;
  browserProfileId: string | null;
  knowledgeCollectionId: string | null;
  budgetMonthlyUsd: number | null;
  folders: ProjectFolderEntry[];
  exclusions: string[];
  threadCount: number;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateProjectInput {
  name: string;
  description?: string;
  folders: string[];
  primaryFolderPath?: string | null;
  defaultMode?: ProjectExecutionMode;
  guardrailPreset?: ProjectGuardrailPreset;
  serverId?: string | null;
}

export interface UpdateProjectInput {
  projectId: string;
  name?: string;
  description?: string;
  defaultMode?: ProjectExecutionMode;
  guardrailPreset?: ProjectGuardrailPreset;
  lifecycleStage?: ProjectLifecycleStage;
  budgetMonthlyUsd?: number | null;
}

export interface ProjectFolderMutationInput {
  projectId: string;
  path: string;
}

export interface SetProjectFolderAccessInput {
  projectId: string;
  path: string;
  accessMode: ProjectFolderAccessMode;
}

export interface BindProjectThreadInput {
  projectId: string;
  threadId: string;
  agentId?: string | null;
  mode?: ProjectExecutionMode;
}

export interface ProjectAgentMembership {
  agentId: string;
  projectId: string;
  workingDirectory: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AssignProjectAgentInput {
  projectId: string;
  agentId: string;
  workingDirectory?: string | null;
}

export interface RemoveProjectAgentInput {
  projectId: string;
  agentId: string;
}

export interface PickProjectFoldersResult {
  cancelled: boolean;
  inspections: ProjectFolderInspection[];
}

export interface ProjectIdInput {
  projectId: string;
}

export interface InspectProjectFolderInput {
  path: string;
}

function isFolderAccessMode(value: unknown): value is ProjectFolderAccessMode {
  return isOneOf(PROJECT_FOLDER_ACCESS_MODES, value);
}

function isProjectFolderEntry(value: unknown): value is ProjectFolderEntry {
  return (
    isDynamicRecord(value) &&
    isBoundedString(value.path, INPUT_LIMITS.path) &&
    isString(value.name) &&
    isFolderAccessMode(value.accessMode) &&
    isBoolean(value.isPrimary) &&
    isBoolean(value.found) &&
    isBoolean(value.trusted) &&
    isNumber(value.sortOrder) &&
    isString(value.addedAt)
  );
}

export function isProjectFolderInspection(value: unknown): value is ProjectFolderInspection {
  return (
    isDynamicRecord(value) &&
    isBoundedString(value.path, INPUT_LIMITS.path) &&
    isString(value.name) &&
    isBoolean(value.exists) &&
    isBoolean(value.isGitRepo) &&
    (value.gitBranch === null || isString(value.gitBranch)) &&
    Array.isArray(value.stackMarkers) &&
    value.stackMarkers.every(isString) &&
    Array.isArray(value.instructionFiles) &&
    value.instructionFiles.every(isString) &&
    Array.isArray(value.executableConfigs) &&
    value.executableConfigs.every(isString) &&
    isBoolean(value.needsTrust)
  );
}

export function isProjectSummary(value: unknown): value is ProjectSummary {
  return (
    isDynamicRecord(value) &&
    isIdentifier(value.id) &&
    isString(value.name) &&
    isString(value.description) &&
    isOneOf(PROJECT_LOCATION_TYPES, value.locationType) &&
    (value.serverId === null || isString(value.serverId)) &&
    (value.primaryFolderPath === null || isBoundedString(value.primaryFolderPath, INPUT_LIMITS.path)) &&
    isOneOf(PROJECT_MODES, value.defaultMode) &&
    isOneOf(PROJECT_GUARDRAIL_PRESETS, value.guardrailPreset) &&
    isOneOf(PROJECT_LIFECYCLE_STAGES, value.lifecycleStage) &&
    (value.browserProfileId === null || isString(value.browserProfileId)) &&
    (value.knowledgeCollectionId === null || isString(value.knowledgeCollectionId)) &&
    (value.budgetMonthlyUsd === null || (isNumber(value.budgetMonthlyUsd) && Number.isFinite(value.budgetMonthlyUsd))) &&
    Array.isArray(value.folders) &&
    value.folders.length <= PROJECT_FOLDER_LIMIT &&
    value.folders.every(isProjectFolderEntry) &&
    Array.isArray(value.exclusions) &&
    value.exclusions.every(isString) &&
    isNumber(value.threadCount) &&
    Number.isFinite(value.threadCount) &&
    (value.archivedAt === null || isString(value.archivedAt)) &&
    isString(value.createdAt) &&
    isString(value.updatedAt)
  );
}

export function isPickProjectFoldersResult(value: unknown): value is PickProjectFoldersResult {
  return (
    isDynamicRecord(value) &&
    isBoolean(value.cancelled) &&
    Array.isArray(value.inspections) &&
    value.inspections.every(isProjectFolderInspection)
  );
}

export function decodeProjectSummary(value: unknown): ProjectSummary {
  if (!isProjectSummary(value)) throw new Error("Invalid project summary.");
  return value;
}

export function decodeOptionalProjectSummary(value: unknown): ProjectSummary | null {
  if (value === null) return null;
  return decodeProjectSummary(value);
}

export function decodeProjectSummaryList(value: unknown): ProjectSummary[] {
  if (!Array.isArray(value) || !value.every(isProjectSummary)) throw new Error("Invalid project list.");
  return value;
}

export function decodeProjectFolderInspection(value: unknown): ProjectFolderInspection {
  if (!isProjectFolderInspection(value)) throw new Error("Invalid project folder inspection.");
  return value;
}

export function decodePickProjectFoldersResult(value: unknown): PickProjectFoldersResult {
  if (!isPickProjectFoldersResult(value)) throw new Error("Invalid folder picker result.");
  return value;
}

export function parseProjectIdInput(value: unknown): ProjectIdInput {
  if (!isDynamicRecord(value) || !isIdentifier(value.projectId)) throw new Error("Invalid project id.");
  return { projectId: value.projectId };
}

export function parseInspectProjectFolderInput(value: unknown): InspectProjectFolderInput {
  if (!isDynamicRecord(value) || !isBoundedString(value.path, INPUT_LIMITS.path) || value.path.length === 0) {
    throw new Error("Invalid folder path.");
  }
  return { path: value.path };
}

export function parseCreateProjectInput(value: unknown): CreateProjectInput {
  if (!isDynamicRecord(value)) throw new Error("Invalid create project input.");
  if (!isBoundedString(value.name, 120) || value.name.trim().length === 0) {
    throw new Error("Project name is required.");
  }
  if (
    !Array.isArray(value.folders) ||
    value.folders.length > PROJECT_FOLDER_LIMIT ||
    !value.folders.every((folder) => isBoundedString(folder, INPUT_LIMITS.path) && folder.length > 0)
  ) {
    throw new Error("Invalid project folders.");
  }
  const description = value.description === undefined ? undefined : isBoundedString(value.description, 500) ? value.description : undefined;
  const primaryFolderPath =
    value.primaryFolderPath === undefined || value.primaryFolderPath === null
      ? value.primaryFolderPath
      : isBoundedString(value.primaryFolderPath, INPUT_LIMITS.path)
        ? value.primaryFolderPath
        : null;
  const defaultMode = isOneOf(PROJECT_MODES, value.defaultMode) ? value.defaultMode : "local";
  const guardrailPreset = isOneOf(PROJECT_GUARDRAIL_PRESETS, value.guardrailPreset)
    ? value.guardrailPreset
    : "inherit";
  const serverId =
    value.serverId === undefined || value.serverId === null
      ? null
      : isBoundedString(value.serverId, 160)
        ? value.serverId
        : null;
  return {
    name: value.name.trim(),
    ...(description === undefined ? {} : { description }),
    folders: value.folders,
    ...(primaryFolderPath === undefined ? {} : { primaryFolderPath }),
    defaultMode,
    guardrailPreset,
    serverId,
  };
}

export function parseUpdateProjectInput(value: unknown): UpdateProjectInput {
  if (!isDynamicRecord(value) || !isIdentifier(value.projectId)) throw new Error("Invalid project update input.");
  const result: UpdateProjectInput = { projectId: value.projectId };
  if (value.name !== undefined) {
    if (!isBoundedString(value.name, 120) || value.name.trim().length === 0) {
      throw new Error("Project name is required.");
    }
    result.name = value.name.trim();
  }
  if (value.description !== undefined && isBoundedString(value.description, 500)) {
    result.description = value.description;
  }
  if (value.defaultMode !== undefined && isOneOf(PROJECT_MODES, value.defaultMode)) {
    result.defaultMode = value.defaultMode;
  }
  if (value.guardrailPreset !== undefined && isOneOf(PROJECT_GUARDRAIL_PRESETS, value.guardrailPreset)) {
    result.guardrailPreset = value.guardrailPreset;
  }
  if (value.lifecycleStage !== undefined && isOneOf(PROJECT_LIFECYCLE_STAGES, value.lifecycleStage)) {
    result.lifecycleStage = value.lifecycleStage;
  }
  if (value.budgetMonthlyUsd === null || (typeof value.budgetMonthlyUsd === "number" && Number.isFinite(value.budgetMonthlyUsd) && value.budgetMonthlyUsd >= 0)) {
    result.budgetMonthlyUsd = value.budgetMonthlyUsd;
  }
  return result;
}

export function parseProjectFolderMutationInput(value: unknown): ProjectFolderMutationInput {
  if (
    !isDynamicRecord(value) ||
    !isIdentifier(value.projectId) ||
    !isBoundedString(value.path, INPUT_LIMITS.path) ||
    value.path.length === 0
  ) {
    throw new Error("Invalid project folder input.");
  }
  return { projectId: value.projectId, path: value.path };
}

export function parseSetProjectFolderAccessInput(value: unknown): SetProjectFolderAccessInput {
  const base = parseProjectFolderMutationInput(value);
  const accessMode = (value as DynamicRecord).accessMode;
  if (!isFolderAccessMode(accessMode)) throw new Error("Invalid folder access mode.");
  return { ...base, accessMode };
}

export function parseBindProjectThreadInput(value: unknown): BindProjectThreadInput {
  if (
    !isDynamicRecord(value) ||
    !isIdentifier(value.projectId) ||
    !isBoundedString(value.threadId, 200) ||
    value.threadId.length === 0
  ) {
    throw new Error("Invalid project thread binding.");
  }
  const agentId =
    value.agentId === undefined || value.agentId === null
      ? null
      : isBoundedString(value.agentId, 200)
        ? value.agentId
        : null;
  const mode = isOneOf(PROJECT_MODES, value.mode) ? value.mode : "local";
  return { projectId: value.projectId, threadId: value.threadId, agentId, mode };
}

export function projectFolderDisplayName(path: string): string {
  const parts = path.split(/[\\/]+/).filter(Boolean);
  return parts.at(-1) ?? path;
}

// ─────────────────────────────────────────────────────────────────────────────
// Phase 2+ Intelligence, Permissions, Worktrees, X-Ray, Verification & Replay
// ─────────────────────────────────────────────────────────────────────────────

export const PROJECT_TASK_STATUSES = ["todo", "in_progress", "review", "done", "blocked"] as const;
export type ProjectTaskStatus = (typeof PROJECT_TASK_STATUSES)[number];

export const PROJECT_TASK_PRIORITIES = ["low", "medium", "high", "urgent"] as const;
export type ProjectTaskPriority = (typeof PROJECT_TASK_PRIORITIES)[number];

export const PROJECT_DECISION_STATUSES = ["active", "superseded", "rejected"] as const;
export type ProjectDecisionStatus = (typeof PROJECT_DECISION_STATUSES)[number];

export const PROJECT_COMMAND_RISKS = ["read-only", "file-write", "install", "network", "destructive"] as const;
export type ProjectCommandRisk = (typeof PROJECT_COMMAND_RISKS)[number];

export const PROJECT_REVIEW_COMMENT_STATUSES = ["open", "resolved", "rejected"] as const;
export type ProjectReviewCommentStatus = (typeof PROJECT_REVIEW_COMMENT_STATUSES)[number];

export interface ProjectPermissionRule {
  id: string;
  projectId: string;
  effect: ProjectRuleEffect;
  targetKind: ProjectRuleTargetKind;
  pattern: string;
  createdAt: string;
}

export interface AddProjectRuleInput {
  projectId: string;
  effect: ProjectRuleEffect;
  targetKind: ProjectRuleTargetKind;
  pattern: string;
}

export interface DeleteProjectRuleInput {
  projectId: string;
  ruleId: string;
}

export interface ProjectTurboGrant {
  projectId: string;
  revertPreset: ProjectGuardrailPreset;
  grantedAt: string;
  expiresAt: string;
  active: boolean;
  remainingSeconds: number;
}

export interface GrantTemporaryTurboInput {
  projectId: string;
  durationMinutes: number;
}

export interface EvaluateProjectActionInput {
  projectId: string;
  targetKind: ProjectRuleTargetKind;
  target: string;
}

export interface ProjectActionEvaluation {
  decision: ProjectRuleEffect;
  risk: ProjectCommandRisk | null;
  reason: string;
  matchedRuleId: string | null;
  secretBlocked: boolean;
  effectivePreset: ProjectGuardrailPreset;
  restrictedMode: boolean;
}

export interface ProjectEvent {
  id: string;
  projectId: string;
  threadId: string | null;
  agentId: string | null;
  kind: string;
  summary: string;
  payloadJson: string;
  snapshotRef: string | null;
  createdAt: string;
}

export interface AppendProjectEventInput {
  projectId: string;
  kind: string;
  summary: string;
  threadId?: string | null;
  agentId?: string | null;
  payloadJson?: string;
  snapshotRef?: string | null;
}

export interface ProjectTask {
  id: string;
  projectId: string;
  title: string;
  description: string;
  status: ProjectTaskStatus;
  priority: ProjectTaskPriority;
  assignedAgentId: string | null;
  threadId: string | null;
  dependsOn: string[];
  verificationStatus: "none" | "pending" | "passed" | "failed";
  dueAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateProjectTaskInput {
  projectId: string;
  title: string;
  description?: string;
  priority?: ProjectTaskPriority;
  dependsOn?: string[];
  dueAt?: string | null;
}

export interface UpdateProjectTaskInput {
  projectId: string;
  taskId: string;
  status?: ProjectTaskStatus;
  priority?: ProjectTaskPriority;
  title?: string;
  description?: string;
  verificationStatus?: "none" | "pending" | "passed" | "failed";
}

export interface DeleteProjectTaskInput {
  projectId: string;
  taskId: string;
}

export interface ProjectDecision {
  id: string;
  projectId: string;
  title: string;
  decision: string;
  rationale: string;
  alternatives: string[];
  tags: string[];
  status: ProjectDecisionStatus;
  createdAt: string;
}

export interface CreateProjectDecisionInput {
  projectId: string;
  title: string;
  decision: string;
  rationale?: string;
  alternatives?: string[];
  tags?: string[];
}

export interface ProjectDecisionResult {
  decision: ProjectDecision;
  conflicts: string[];
}

export interface ProjectGraphNode {
  nodeId: string;
  kind: string;
  label: string;
  path: string | null;
  metadataJson: string;
}

export interface ProjectGraphEdge {
  sourceId: string;
  targetId: string;
  edgeKind: string;
}

export interface ProjectXRayReport {
  projectId: string;
  scannedAt: string;
  fileCount: number;
  directoryCount: number;
  entryPoints: string[];
  apiRoutes: string[];
  schemaFiles: string[];
  detectedScripts: Record<string, string>;
  blockedSecretFiles: number;
  nodeCount: number;
  edgeCount: number;
  nodes: ProjectGraphNode[];
  edges: ProjectGraphEdge[];
}

export interface ProjectWorktreeEntry {
  path: string;
  head: string;
  branch: string | null;
  isMain: boolean;
}

export interface CreateProjectWorktreeInput {
  projectId: string;
  name: string;
  baseBranch?: string | null;
}

export interface RemoveProjectWorktreeInput {
  projectId: string;
  worktreePath: string;
  force?: boolean;
}

export interface ProjectWorktreeDiffInput {
  projectId: string;
  worktreePath: string;
}

export interface ProjectWorktreeDiff {
  worktreePath: string;
  statusLines: string[];
  diffText: string;
}

export interface ProjectVerificationStepResult {
  command: string;
  exitCode: number;
  passed: boolean;
  output: string;
  durationMs: number;
}

export interface ProjectVerificationRun {
  id: string;
  projectId: string;
  cwd: string;
  commands: string[];
  status: "running" | "passed" | "failed";
  results: ProjectVerificationStepResult[];
  durationMs: number;
  createdAt: string;
}

export interface RunProjectVerificationInput {
  projectId: string;
  commands: string[];
  cwd?: string | null;
}

export interface ProjectReviewComment {
  id: string;
  projectId: string;
  filePath: string;
  lineNumber: number | null;
  body: string;
  status: ProjectReviewCommentStatus;
  createdAt: string;
}

export interface AddProjectReviewCommentInput {
  projectId: string;
  filePath: string;
  lineNumber?: number | null;
  body: string;
}

export interface UpdateProjectReviewCommentInput {
  projectId: string;
  commentId: string;
  status: ProjectReviewCommentStatus;
}

export interface ProjectContextState {
  projectId: string;
  activeTab: string;
  previewUrl: string | null;
  activeWorktreePath: string | null;
  lastPromptDraft: string;
  updatedAt: string;
}

export interface SaveProjectContextStateInput {
  projectId: string;
  activeTab?: string;
  previewUrl?: string | null;
  activeWorktreePath?: string | null;
  lastPromptDraft?: string;
}

export interface SparkProjectBlueprint {
  format: "spark-project-blueprint-v1";
  exportedAt: string;
  name: string;
  description: string;
  defaultMode: ProjectExecutionMode;
  guardrailPreset: ProjectGuardrailPreset;
  rules: Array<{ effect: ProjectRuleEffect; targetKind: ProjectRuleTargetKind; pattern: string }>;
  decisions: Array<{ title: string; decision: string; rationale: string; tags: string[] }>;
  tasks: Array<{ title: string; description: string; priority: ProjectTaskPriority }>;
}

export interface ImportProjectBlueprintInput {
  blueprint: SparkProjectBlueprint;
  folders?: string[];
}

export interface VoiceProjectIntent {
  action: "open-project" | "set-permission" | "run-xray" | "run-verify" | "create-worktree" | "unknown";
  folderHint: string | null;
  preset: ProjectGuardrailPreset | null;
  nameHint: string | null;
  summary: string;
}

export interface ParseVoiceProjectIntentInput {
  text: string;
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(isString);
}

export function isProjectPermissionRule(value: unknown): value is ProjectPermissionRule {
  return (
    isDynamicRecord(value) &&
    isIdentifier(value.id) &&
    isIdentifier(value.projectId) &&
    isOneOf(PROJECT_RULE_EFFECTS, value.effect) &&
    isOneOf(PROJECT_RULE_TARGETS, value.targetKind) &&
    isString(value.pattern) &&
    isString(value.createdAt)
  );
}

export function isProjectTurboGrant(value: unknown): value is ProjectTurboGrant {
  return (
    isDynamicRecord(value) &&
    isIdentifier(value.projectId) &&
    isOneOf(PROJECT_GUARDRAIL_PRESETS, value.revertPreset) &&
    isString(value.grantedAt) &&
    isString(value.expiresAt) &&
    isBoolean(value.active) &&
    isNumber(value.remainingSeconds)
  );
}

export function isProjectActionEvaluation(value: unknown): value is ProjectActionEvaluation {
  return (
    isDynamicRecord(value) &&
    isOneOf(PROJECT_RULE_EFFECTS, value.decision) &&
    (value.risk === null || isOneOf(PROJECT_COMMAND_RISKS, value.risk)) &&
    isString(value.reason) &&
    (value.matchedRuleId === null || isString(value.matchedRuleId)) &&
    isBoolean(value.secretBlocked) &&
    isOneOf(PROJECT_GUARDRAIL_PRESETS, value.effectivePreset) &&
    isBoolean(value.restrictedMode)
  );
}

export function isProjectEvent(value: unknown): value is ProjectEvent {
  return (
    isDynamicRecord(value) &&
    isString(value.id) &&
    isString(value.projectId) &&
    (value.threadId === null || isString(value.threadId)) &&
    (value.agentId === null || isString(value.agentId)) &&
    isString(value.kind) &&
    isString(value.summary) &&
    isString(value.payloadJson) &&
    (value.snapshotRef === null || isString(value.snapshotRef)) &&
    isString(value.createdAt)
  );
}

export function isProjectTask(value: unknown): value is ProjectTask {
  return (
    isDynamicRecord(value) &&
    isString(value.id) &&
    isString(value.projectId) &&
    isString(value.title) &&
    isString(value.description) &&
    isOneOf(PROJECT_TASK_STATUSES, value.status) &&
    isOneOf(PROJECT_TASK_PRIORITIES, value.priority) &&
    (value.assignedAgentId === null || isString(value.assignedAgentId)) &&
    (value.threadId === null || isString(value.threadId)) &&
    isStringArray(value.dependsOn) &&
    isString(value.verificationStatus) &&
    (value.dueAt === null || isString(value.dueAt)) &&
    isString(value.createdAt) &&
    isString(value.updatedAt)
  );
}

export function isProjectDecision(value: unknown): value is ProjectDecision {
  return (
    isDynamicRecord(value) &&
    isString(value.id) &&
    isString(value.projectId) &&
    isString(value.title) &&
    isString(value.decision) &&
    isString(value.rationale) &&
    isStringArray(value.alternatives) &&
    isStringArray(value.tags) &&
    isOneOf(PROJECT_DECISION_STATUSES, value.status) &&
    isString(value.createdAt)
  );
}

export function decodeProjectPermissionRule(v: unknown): ProjectPermissionRule {
  if (!isProjectPermissionRule(v)) throw new Error("Invalid project rule.");
  return v;
}
export function decodeProjectPermissionRuleList(v: unknown): ProjectPermissionRule[] {
  if (!Array.isArray(v) || !v.every(isProjectPermissionRule)) throw new Error("Invalid project rules.");
  return v;
}
export function decodeOptionalProjectTurboGrant(v: unknown): ProjectTurboGrant | null {
  if (v === null) return null;
  if (!isProjectTurboGrant(v)) throw new Error("Invalid turbo grant.");
  return v;
}
export function decodeProjectTurboGrant(v: unknown): ProjectTurboGrant {
  if (!isProjectTurboGrant(v)) throw new Error("Invalid turbo grant.");
  return v;
}
export function decodeProjectActionEvaluation(v: unknown): ProjectActionEvaluation {
  if (!isProjectActionEvaluation(v)) throw new Error("Invalid evaluation.");
  return v;
}
export function decodeProjectEvent(v: unknown): ProjectEvent {
  if (!isProjectEvent(v)) throw new Error("Invalid project event.");
  return v;
}
export function decodeProjectEventList(v: unknown): ProjectEvent[] {
  if (!Array.isArray(v) || !v.every(isProjectEvent)) throw new Error("Invalid project events.");
  return v;
}
export function decodeProjectTask(v: unknown): ProjectTask {
  if (!isProjectTask(v)) throw new Error("Invalid project task.");
  return v;
}
export function decodeProjectTaskList(v: unknown): ProjectTask[] {
  if (!Array.isArray(v) || !v.every(isProjectTask)) throw new Error("Invalid project tasks.");
  return v;
}
export function decodeProjectDecisionList(v: unknown): ProjectDecision[] {
  if (!Array.isArray(v) || !v.every(isProjectDecision)) throw new Error("Invalid project decisions.");
  return v;
}
export function decodeProjectDecisionResult(v: unknown): ProjectDecisionResult {
  if (!isDynamicRecord(v) || !isProjectDecision(v.decision) || !isStringArray(v.conflicts)) {
    throw new Error("Invalid decision result.");
  }
  return v as unknown as ProjectDecisionResult;
}
export function decodeProjectXRayReport(v: unknown): ProjectXRayReport {
  if (!isDynamicRecord(v) || !isString(v.projectId) || !isNumber(v.fileCount)) {
    throw new Error("Invalid X-Ray report.");
  }
  return v as unknown as ProjectXRayReport;
}
export function decodeOptionalProjectXRayReport(v: unknown): ProjectXRayReport | null {
  if (v === null) return null;
  return decodeProjectXRayReport(v);
}
export function decodeProjectWorktreeList(v: unknown): ProjectWorktreeEntry[] {
  if (!Array.isArray(v)) throw new Error("Invalid worktree list.");
  return v as ProjectWorktreeEntry[];
}
export function decodeProjectWorktreeEntry(v: unknown): ProjectWorktreeEntry {
  if (!isDynamicRecord(v) || !isString(v.path)) throw new Error("Invalid worktree entry.");
  return v as unknown as ProjectWorktreeEntry;
}
export function decodeProjectWorktreeDiff(v: unknown): ProjectWorktreeDiff {
  if (!isDynamicRecord(v) || !isString(v.worktreePath)) throw new Error("Invalid worktree diff.");
  return v as unknown as ProjectWorktreeDiff;
}
export function decodeProjectVerificationRun(v: unknown): ProjectVerificationRun {
  if (!isDynamicRecord(v) || !isString(v.id)) throw new Error("Invalid verification run.");
  return v as unknown as ProjectVerificationRun;
}
export function decodeProjectVerificationRunList(v: unknown): ProjectVerificationRun[] {
  if (!Array.isArray(v)) throw new Error("Invalid verification runs.");
  return v as ProjectVerificationRun[];
}
export function decodeStringListResult(v: unknown): string[] {
  if (!isStringArray(v)) throw new Error("Invalid string list.");
  return v;
}
export function decodeProjectReviewComment(v: unknown): ProjectReviewComment {
  if (!isDynamicRecord(v) || !isString(v.id)) throw new Error("Invalid review comment.");
  return v as unknown as ProjectReviewComment;
}
export function decodeProjectReviewCommentList(v: unknown): ProjectReviewComment[] {
  if (!Array.isArray(v)) throw new Error("Invalid review comments.");
  return v as ProjectReviewComment[];
}
export function decodeProjectContextState(v: unknown): ProjectContextState {
  if (!isDynamicRecord(v) || !isString(v.projectId)) throw new Error("Invalid context state.");
  return v as unknown as ProjectContextState;
}
export function decodeSparkProjectBlueprint(v: unknown): SparkProjectBlueprint {
  if (
    !isDynamicRecord(v) ||
    v.format !== "spark-project-blueprint-v1" ||
    !isBoundedString(v.name, 120) ||
    v.name.trim().length === 0 ||
    !isString(v.description) ||
    !isOneOf(PROJECT_MODES, v.defaultMode) ||
    !isOneOf(PROJECT_GUARDRAIL_PRESETS, v.guardrailPreset) ||
    !Array.isArray(v.rules) ||
    !v.rules.every(
      (rule) =>
        isDynamicRecord(rule) &&
        isOneOf(PROJECT_RULE_EFFECTS, rule.effect) &&
        isOneOf(PROJECT_RULE_TARGETS, rule.targetKind) &&
        isBoundedString(rule.pattern, 300) &&
        rule.pattern.trim().length > 0,
    ) ||
    !Array.isArray(v.decisions) ||
    !v.decisions.every(
      (dec) =>
        isDynamicRecord(dec) &&
        isBoundedString(dec.title, 200) &&
        dec.title.trim().length > 0 &&
        isBoundedString(dec.decision, 2000) &&
        dec.decision.trim().length > 0 &&
        isString(dec.rationale) &&
        isStringArray(dec.tags),
    ) ||
    !Array.isArray(v.tasks) ||
    !v.tasks.every(
      (task) =>
        isDynamicRecord(task) &&
        isBoundedString(task.title, 200) &&
        task.title.trim().length > 0 &&
        isString(task.description) &&
        isOneOf(PROJECT_TASK_PRIORITIES, task.priority),
    )
  ) {
    throw new Error("Invalid project blueprint.");
  }
  return v as unknown as SparkProjectBlueprint;
}
export function decodeVoiceProjectIntent(v: unknown): VoiceProjectIntent {
  if (!isDynamicRecord(v) || !isString(v.action) || !isString(v.summary)) {
    throw new Error("Invalid voice project intent.");
  }
  return v as unknown as VoiceProjectIntent;
}

export function parseAddProjectRuleInput(value: unknown): AddProjectRuleInput {
  if (
    !isDynamicRecord(value) ||
    !isIdentifier(value.projectId) ||
    !isOneOf(PROJECT_RULE_EFFECTS, value.effect) ||
    !isOneOf(PROJECT_RULE_TARGETS, value.targetKind) ||
    !isBoundedString(value.pattern, 300) ||
    value.pattern.trim().length === 0
  ) {
    throw new Error("Invalid permission rule input.");
  }
  return {
    projectId: value.projectId,
    effect: value.effect,
    targetKind: value.targetKind,
    pattern: value.pattern.trim(),
  };
}

export function parseDeleteProjectRuleInput(value: unknown): DeleteProjectRuleInput {
  if (!isDynamicRecord(value) || !isIdentifier(value.projectId) || !isString(value.ruleId) || !value.ruleId) {
    throw new Error("Invalid rule delete input.");
  }
  return { projectId: value.projectId, ruleId: value.ruleId };
}

export function parseGrantTemporaryTurboInput(value: unknown): GrantTemporaryTurboInput {
  if (
    !isDynamicRecord(value) ||
    !isIdentifier(value.projectId) ||
    !isNumber(value.durationMinutes) ||
    !Number.isFinite(value.durationMinutes) ||
    value.durationMinutes <= 0 ||
    value.durationMinutes > 480
  ) {
    throw new Error("Duration must be between 1 and 480 minutes.");
  }
  return { projectId: value.projectId, durationMinutes: Math.round(value.durationMinutes) };
}

export function parseEvaluateProjectActionInput(value: unknown): EvaluateProjectActionInput {
  if (
    !isDynamicRecord(value) ||
    !isIdentifier(value.projectId) ||
    !isOneOf(PROJECT_RULE_TARGETS, value.targetKind) ||
    !isBoundedString(value.target, 1000) ||
    value.target.trim().length === 0
  ) {
    throw new Error("Invalid action evaluation input.");
  }
  return { projectId: value.projectId, targetKind: value.targetKind, target: value.target.trim() };
}

export function parseAppendProjectEventInput(value: unknown): AppendProjectEventInput {
  if (
    !isDynamicRecord(value) ||
    !isIdentifier(value.projectId) ||
    !isBoundedString(value.kind, 80) ||
    !isBoundedString(value.summary, 400)
  ) {
    throw new Error("Invalid project event input.");
  }
  return {
    projectId: value.projectId,
    kind: value.kind,
    summary: value.summary,
    threadId: isString(value.threadId) ? value.threadId : null,
    agentId: isString(value.agentId) ? value.agentId : null,
    payloadJson: isString(value.payloadJson) ? value.payloadJson : "{}",
    snapshotRef: isString(value.snapshotRef) ? value.snapshotRef : null,
  };
}

export function parseCreateProjectTaskInput(value: unknown): CreateProjectTaskInput {
  if (
    !isDynamicRecord(value) ||
    !isIdentifier(value.projectId) ||
    !isBoundedString(value.title, 200) ||
    value.title.trim().length === 0
  ) {
    throw new Error("Task title is required.");
  }
  return {
    projectId: value.projectId,
    title: value.title.trim(),
    description: isString(value.description) ? value.description : "",
    priority: isOneOf(PROJECT_TASK_PRIORITIES, value.priority) ? value.priority : "medium",
    dependsOn: isStringArray(value.dependsOn) ? value.dependsOn : [],
    dueAt: isString(value.dueAt) ? value.dueAt : null,
  };
}

export function parseUpdateProjectTaskInput(value: unknown): UpdateProjectTaskInput {
  if (!isDynamicRecord(value) || !isIdentifier(value.projectId) || !isString(value.taskId) || !value.taskId) {
    throw new Error("Invalid task update input.");
  }
  const out: UpdateProjectTaskInput = { projectId: value.projectId, taskId: value.taskId };
  if (isOneOf(PROJECT_TASK_STATUSES, value.status)) out.status = value.status;
  if (isOneOf(PROJECT_TASK_PRIORITIES, value.priority)) out.priority = value.priority;
  if (isBoundedString(value.title, 200) && value.title.trim().length > 0) out.title = value.title.trim();
  if (isString(value.description)) out.description = value.description;
  if (value.verificationStatus === "none" || value.verificationStatus === "pending" || value.verificationStatus === "passed" || value.verificationStatus === "failed") {
    out.verificationStatus = value.verificationStatus;
  }
  return out;
}

export function parseDeleteProjectTaskInput(value: unknown): DeleteProjectTaskInput {
  if (!isDynamicRecord(value) || !isIdentifier(value.projectId) || !isString(value.taskId) || !value.taskId) {
    throw new Error("Invalid task delete input.");
  }
  return { projectId: value.projectId, taskId: value.taskId };
}

export function parseCreateProjectDecisionInput(value: unknown): CreateProjectDecisionInput {
  if (
    !isDynamicRecord(value) ||
    !isIdentifier(value.projectId) ||
    !isBoundedString(value.title, 200) ||
    !value.title.trim() ||
    !isBoundedString(value.decision, 2000) ||
    !value.decision.trim()
  ) {
    throw new Error("Decision title and text are required.");
  }
  return {
    projectId: value.projectId,
    title: value.title.trim(),
    decision: value.decision.trim(),
    rationale: isString(value.rationale) ? value.rationale.trim() : "",
    alternatives: isStringArray(value.alternatives) ? value.alternatives : [],
    tags: isStringArray(value.tags) ? value.tags : [],
  };
}

export function parseCreateProjectWorktreeInput(value: unknown): CreateProjectWorktreeInput {
  if (
    !isDynamicRecord(value) ||
    !isIdentifier(value.projectId) ||
    !isBoundedString(value.name, 80) ||
    !value.name.trim()
  ) {
    throw new Error("Worktree name is required.");
  }
  const rawBase = isString(value.baseBranch) ? value.baseBranch.trim() : "";
  if (rawBase && (rawBase.startsWith("-") || !/^[A-Za-z0-9._/@-]+$/.test(rawBase))) {
    throw new Error("Invalid base branch name.");
  }
  return {
    projectId: value.projectId,
    name: value.name.trim(),
    baseBranch: rawBase || null,
  };
}

export function parseRemoveProjectWorktreeInput(value: unknown): RemoveProjectWorktreeInput {
  if (
    !isDynamicRecord(value) ||
    !isIdentifier(value.projectId) ||
    !isBoundedString(value.worktreePath, INPUT_LIMITS.path) ||
    !value.worktreePath
  ) {
    throw new Error("Invalid worktree path.");
  }
  return { projectId: value.projectId, worktreePath: value.worktreePath, force: value.force === true };
}

export function parseProjectWorktreeDiffInput(value: unknown): ProjectWorktreeDiffInput {
  if (
    !isDynamicRecord(value) ||
    !isIdentifier(value.projectId) ||
    !isBoundedString(value.worktreePath, INPUT_LIMITS.path) ||
    !value.worktreePath
  ) {
    throw new Error("Invalid worktree diff input.");
  }
  return { projectId: value.projectId, worktreePath: value.worktreePath };
}

export function parseRunProjectVerificationInput(value: unknown): RunProjectVerificationInput {
  if (
    !isDynamicRecord(value) ||
    !isIdentifier(value.projectId) ||
    !isStringArray(value.commands) ||
    value.commands.length === 0 ||
    value.commands.length > 12
  ) {
    throw new Error("Select 1 to 12 verification commands.");
  }
  const commands = value.commands.map((c) => c.trim()).filter(Boolean);
  if (commands.length === 0) {
    throw new Error("Select 1 to 12 verification commands.");
  }
  return {
    projectId: value.projectId,
    commands,
    cwd: isString(value.cwd) ? value.cwd : null,
  };
}

export function parseAddProjectReviewCommentInput(value: unknown): AddProjectReviewCommentInput {
  if (
    !isDynamicRecord(value) ||
    !isIdentifier(value.projectId) ||
    !isBoundedString(value.filePath, INPUT_LIMITS.path) ||
    !value.filePath.trim() ||
    !isBoundedString(value.body, 2000) ||
    !value.body.trim()
  ) {
    throw new Error("File path and comment are required.");
  }
  return {
    projectId: value.projectId,
    filePath: value.filePath.trim(),
    lineNumber: typeof value.lineNumber === "number" && Number.isFinite(value.lineNumber) ? Math.round(value.lineNumber) : null,
    body: value.body.trim(),
  };
}

export function parseUpdateProjectReviewCommentInput(value: unknown): UpdateProjectReviewCommentInput {
  if (
    !isDynamicRecord(value) ||
    !isIdentifier(value.projectId) ||
    !isString(value.commentId) ||
    !value.commentId ||
    !isOneOf(PROJECT_REVIEW_COMMENT_STATUSES, value.status)
  ) {
    throw new Error("Invalid review comment update.");
  }
  return { projectId: value.projectId, commentId: value.commentId, status: value.status };
}

export function parseSaveProjectContextStateInput(value: unknown): SaveProjectContextStateInput {
  if (!isDynamicRecord(value) || !isIdentifier(value.projectId)) throw new Error("Invalid context state input.");
  const out: SaveProjectContextStateInput = { projectId: value.projectId };
  if (isBoundedString(value.activeTab, 40)) out.activeTab = value.activeTab;
  if (value.previewUrl === null || isBoundedString(value.previewUrl, 500)) out.previewUrl = value.previewUrl;
  if (value.activeWorktreePath === null || isBoundedString(value.activeWorktreePath, INPUT_LIMITS.path)) {
    out.activeWorktreePath = value.activeWorktreePath;
  }
  if (isBoundedString(value.lastPromptDraft, 4000)) out.lastPromptDraft = value.lastPromptDraft;
  return out;
}

export function parseImportProjectBlueprintInput(value: unknown): ImportProjectBlueprintInput {
  if (!isDynamicRecord(value) || !isDynamicRecord(value.blueprint)) {
    throw new Error("Invalid blueprint import input.");
  }
  const bp = decodeSparkProjectBlueprint(value.blueprint);
  const folders = isStringArray(value.folders) ? value.folders : [];
  return { blueprint: bp, folders };
}

export function parseVoiceProjectIntentInput(value: unknown): ParseVoiceProjectIntentInput {
  if (!isDynamicRecord(value) || !isBoundedString(value.text, 1000)) {
    throw new Error("Invalid voice command input.");
  }
  return { text: value.text.trim() };
}

export function isProjectAgentMembership(value: unknown): value is ProjectAgentMembership {
  return (
    isDynamicRecord(value) &&
    isIdentifier(value.agentId) &&
    isIdentifier(value.projectId) &&
    (value.workingDirectory === null || isBoundedString(value.workingDirectory, INPUT_LIMITS.path)) &&
    isString(value.createdAt) &&
    isString(value.updatedAt)
  );
}

export function decodeProjectAgentMembership(value: unknown): ProjectAgentMembership {
  if (!isProjectAgentMembership(value)) {
    throw new Error("Invalid project agent membership response.");
  }
  return value;
}

export function decodeProjectAgentMembershipList(value: unknown): ProjectAgentMembership[] {
  if (!Array.isArray(value) || !value.every(isProjectAgentMembership)) {
    throw new Error("Invalid project agent membership list response.");
  }
  return value;
}

export function parseAssignProjectAgentInput(value: unknown): AssignProjectAgentInput {
  if (!isDynamicRecord(value) || !isIdentifier(value.projectId) || !isIdentifier(value.agentId)) {
    throw new Error("Project ID and agent ID are required.");
  }
  if (
    value.workingDirectory !== undefined &&
    value.workingDirectory !== null &&
    !isBoundedString(value.workingDirectory, INPUT_LIMITS.path)
  ) {
    throw new Error("Invalid working directory.");
  }
  return {
    projectId: value.projectId,
    agentId: value.agentId,
    workingDirectory:
      typeof value.workingDirectory === "string" && value.workingDirectory.trim()
        ? value.workingDirectory.trim()
        : null,
  };
}

export function parseRemoveProjectAgentInput(value: unknown): RemoveProjectAgentInput {
  if (!isDynamicRecord(value) || !isIdentifier(value.projectId) || !isIdentifier(value.agentId)) {
    throw new Error("Project ID and agent ID are required.");
  }
  return {
    projectId: value.projectId,
    agentId: value.agentId,
  };
}
