import { isBoundedString, isIdentifier } from "./ipc-bounded-values";
import { isBoolean, isDynamicRecord, isNumber, isOneOf, isString } from "./runtime-values";

// ─────────────────────────────────────────────────────────────────────────────
// SPARK Projects Platform — Multi-Root FS, Context, Sessions, Memory, Objectives
// ─────────────────────────────────────────────────────────────────────────────

export const PROJECT_INSTRUCTION_PRIORITIES = ["project", "root"] as const;
export type ProjectInstructionPriority = (typeof PROJECT_INSTRUCTION_PRIORITIES)[number];

export interface ProjectInstruction {
  id: string;
  projectId: string;
  rootPath: string | null;
  title: string;
  content: string;
  priority: ProjectInstructionPriority;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export const PROJECT_SESSION_STATUSES = ["active", "archived"] as const;
export type ProjectSessionStatus = (typeof PROJECT_SESSION_STATUSES)[number];

export interface ProjectSession {
  id: string;
  projectId: string;
  name: string;
  status: ProjectSessionStatus;
  objectiveId: string | null;
  createdAt: string;
  updatedAt: string;
}

export const PROJECT_SESSION_MEMORY_TYPES = ["fact", "decision", "constraint", "progress", "issue"] as const;
export type ProjectSessionMemoryType = (typeof PROJECT_SESSION_MEMORY_TYPES)[number];

export interface ProjectSessionMemory {
  id: string;
  sessionId: string;
  projectId: string;
  type: ProjectSessionMemoryType;
  content: string;
  sourceExecutionId: string | null;
  confidence: number;
  createdAt: string;
  updatedAt: string;
}

export const PROJECT_OBJECTIVE_STATUSES = [
  "draft",
  "research",
  "planned",
  "ready",
  "running",
  "blocked",
  "completed",
  "failed",
] as const;
export type ProjectObjectiveStatus = (typeof PROJECT_OBJECTIVE_STATUSES)[number];

export const PROJECT_OBJECTIVE_TRANSITIONS: Readonly<Record<ProjectObjectiveStatus, readonly ProjectObjectiveStatus[]>> = {
  draft: ["research", "planned", "ready", "blocked", "failed"],
  research: ["planned", "ready", "blocked", "failed"],
  planned: ["ready", "running", "blocked", "failed"],
  ready: ["running", "blocked", "failed"],
  running: ["completed", "blocked", "failed", "ready"],
  blocked: ["research", "planned", "ready", "running", "failed"],
  failed: ["research", "planned", "ready", "running"],
  completed: [],
};

export interface ProjectObjective {
  id: string;
  projectId: string;
  sessionId: string | null;
  title: string;
  description: string;
  expectedOutcome: string;
  acceptanceCriteria: string[];
  status: ProjectObjectiveStatus;
  createdAt: string;
  updatedAt: string;
}

export const PROJECT_EXECUTION_STATUSES = ["running", "completed", "failed", "cancelled"] as const;
export type ProjectExecutionStatus = (typeof PROJECT_EXECUTION_STATUSES)[number];

export interface ProjectExecution {
  id: string;
  projectId: string;
  sessionId: string | null;
  objectiveId: string | null;
  taskId: string | null;
  agentId: string | null;
  cwd: string | null;
  authorizedRoots: string[];
  status: ProjectExecutionStatus;
  resultSummary: string | null;
  error: string | null;
  changedFiles: string[];
  startedAt: string;
  endedAt: string | null;
}

export interface ProjectRootContextIndex {
  projectId: string;
  rootPath: string;
  rootName: string;
  isGitRepo: boolean;
  gitBranch: string | null;
  languages: string[];
  frameworks: string[];
  packageManagers: string[];
  instructionFiles: string[];
  entryPoints: string[];
  fileCount: number;
  status: "available" | "missing" | "error";
  indexedAt: string;
}

export interface ProjectFsEntry {
  name: string;
  relativePath: string;
  isDir: boolean;
  sizeBytes: number;
  modifiedAt: string | null;
}

export interface ProjectFsListResult {
  projectId: string;
  rootPath: string;
  rootName: string;
  relativePath: string;
  accessMode: "read-only" | "read-write";
  entries: ProjectFsEntry[];
  blockedSecrets: number;
}

export interface ProjectFsReadResult {
  projectId: string;
  rootPath: string;
  rootName: string;
  relativePath: string;
  content: string;
  sizeBytes: number;
  truncated: boolean;
  accessMode: "read-only" | "read-write";
}

export interface ProjectFsWriteResult {
  projectId: string;
  rootPath: string;
  relativePath: string;
  sizeBytes: number;
}

export interface ProjectFsSearchHit {
  rootPath: string;
  rootName: string;
  relativePath: string;
  line: number | null;
  preview: string;
  kind: "filename" | "content";
}

// ── Inputs ──────────────────────────────────────────────────────────────────

export interface ProjectFsListInput {
  projectId: string;
  rootPath: string;
  relativePath?: string;
}
export interface ProjectFsReadInput {
  projectId: string;
  rootPath: string;
  relativePath: string;
}
export interface ProjectFsWriteInput {
  projectId: string;
  rootPath: string;
  relativePath: string;
  content: string;
}
export interface ProjectFsSearchInput {
  projectId: string;
  query: string;
  limit?: number;
}
export interface SaveProjectInstructionInput {
  id?: string;
  projectId: string;
  rootPath?: string | null;
  title: string;
  content: string;
  priority?: ProjectInstructionPriority;
  enabled?: boolean;
}
export interface DeleteProjectInstructionInput {
  projectId: string;
  instructionId: string;
}
export interface CreateProjectSessionInput {
  projectId: string;
  name: string;
  objectiveId?: string | null;
}
export interface UpdateProjectSessionInput {
  projectId: string;
  sessionId: string;
  name?: string;
  status?: ProjectSessionStatus;
}
export interface ListSessionMemoriesInput {
  projectId: string;
  sessionId: string;
}
export interface AddSessionMemoryInput {
  projectId: string;
  sessionId: string;
  type: ProjectSessionMemoryType;
  content: string;
  sourceExecutionId?: string | null;
  confidence?: number;
}
export interface UpdateSessionMemoryInput {
  projectId: string;
  sessionId: string;
  memoryId: string;
  content: string;
  confidence?: number;
}
export interface DeleteSessionMemoryInput {
  projectId: string;
  sessionId: string;
  memoryId: string;
}
export interface PromoteSessionMemoryInput {
  projectId: string;
  sessionId: string;
  memoryId: string;
  title: string;
}
export interface CreateProjectObjectiveInput {
  projectId: string;
  sessionId?: string | null;
  title: string;
  description?: string;
  expectedOutcome?: string;
  acceptanceCriteria?: string[];
}
export interface TransitionProjectObjectiveInput {
  projectId: string;
  objectiveId: string;
  status: ProjectObjectiveStatus;
}

// ── Parsers ─────────────────────────────────────────────────────────────────

function reqId(value: unknown, field = "projectId"): string {
  if (!isIdentifier(value)) throw new Error(`Valid ${field} is required.`);
  return value;
}

export function parseProjectFsListInput(v: unknown): ProjectFsListInput {
  if (!isDynamicRecord(v)) throw new Error("Invalid directory list input.");
  return {
    projectId: reqId(v.projectId),
    rootPath: isString(v.rootPath) && v.rootPath.trim() ? v.rootPath.trim() : (() => { throw new Error("rootPath is required."); })(),
    relativePath: isString(v.relativePath) ? v.relativePath : "",
  };
}

export function parseProjectFsReadInput(v: unknown): ProjectFsReadInput {
  if (!isDynamicRecord(v) || !isString(v.rootPath) || !isString(v.relativePath)) {
    throw new Error("rootPath and relativePath are required.");
  }
  return { projectId: reqId(v.projectId), rootPath: v.rootPath.trim(), relativePath: v.relativePath };
}

export function parseProjectFsWriteInput(v: unknown): ProjectFsWriteInput {
  if (!isDynamicRecord(v) || !isString(v.rootPath) || !isString(v.relativePath) || !isString(v.content)) {
    throw new Error("rootPath, relativePath, and content are required.");
  }
  return {
    projectId: reqId(v.projectId),
    rootPath: v.rootPath.trim(),
    relativePath: v.relativePath,
    content: v.content,
  };
}

export function parseProjectFsSearchInput(v: unknown): ProjectFsSearchInput {
  if (!isDynamicRecord(v) || !isBoundedString(v.query, 200) || !v.query.trim()) {
    throw new Error("Search query is required.");
  }
  const limit = isNumber(v.limit) && Number.isFinite(v.limit) ? Math.max(1, Math.min(100, Math.round(v.limit))) : 40;
  return { projectId: reqId(v.projectId), query: v.query.trim(), limit };
}

export function parseSaveProjectInstructionInput(v: unknown): SaveProjectInstructionInput {
  if (!isDynamicRecord(v) || !isBoundedString(v.title, 160) || !v.title.trim() || !isBoundedString(v.content, 16_000)) {
    throw new Error("Instruction title and content are required.");
  }
  return {
    ...(isString(v.id) && v.id.trim() ? { id: v.id.trim() } : {}),
    projectId: reqId(v.projectId),
    rootPath: isString(v.rootPath) && v.rootPath.trim() ? v.rootPath.trim() : null,
    title: v.title.trim(),
    content: v.content,
    priority: isOneOf(PROJECT_INSTRUCTION_PRIORITIES, v.priority) ? v.priority : "project",
    enabled: isBoolean(v.enabled) ? v.enabled : true,
  };
}

export function parseDeleteProjectInstructionInput(v: unknown): DeleteProjectInstructionInput {
  if (!isDynamicRecord(v) || !isString(v.instructionId) || !v.instructionId.trim()) {
    throw new Error("instructionId is required.");
  }
  return { projectId: reqId(v.projectId), instructionId: v.instructionId.trim() };
}

export function parseCreateProjectSessionInput(v: unknown): CreateProjectSessionInput {
  if (!isDynamicRecord(v) || !isBoundedString(v.name, 140) || !v.name.trim()) {
    throw new Error("Session name is required.");
  }
  return {
    projectId: reqId(v.projectId),
    name: v.name.trim(),
    objectiveId: isString(v.objectiveId) && v.objectiveId.trim() ? v.objectiveId.trim() : null,
  };
}

export function parseUpdateProjectSessionInput(v: unknown): UpdateProjectSessionInput {
  if (!isDynamicRecord(v) || !isString(v.sessionId) || !v.sessionId.trim()) {
    throw new Error("sessionId is required.");
  }
  return {
    projectId: reqId(v.projectId),
    sessionId: v.sessionId.trim(),
    ...(isBoundedString(v.name, 140) && v.name.trim() ? { name: v.name.trim() } : {}),
    ...(isOneOf(PROJECT_SESSION_STATUSES, v.status) ? { status: v.status } : {}),
  };
}

export function parseListSessionMemoriesInput(v: unknown): ListSessionMemoriesInput {
  if (!isDynamicRecord(v) || !isString(v.sessionId) || !v.sessionId.trim()) {
    throw new Error("sessionId is required.");
  }
  return { projectId: reqId(v.projectId), sessionId: v.sessionId.trim() };
}

export function parseAddSessionMemoryInput(v: unknown): AddSessionMemoryInput {
  if (!isDynamicRecord(v) || !isString(v.sessionId) || !v.sessionId.trim() || !isBoundedString(v.content, 4000) || !v.content.trim()) {
    throw new Error("sessionId and memory content are required.");
  }
  return {
    projectId: reqId(v.projectId),
    sessionId: v.sessionId.trim(),
    type: isOneOf(PROJECT_SESSION_MEMORY_TYPES, v.type) ? v.type : "fact",
    content: v.content.trim(),
    sourceExecutionId: isString(v.sourceExecutionId) ? v.sourceExecutionId : null,
    confidence: isNumber(v.confidence) && Number.isFinite(v.confidence) ? Math.max(0, Math.min(1, v.confidence)) : 1,
  };
}

export function parseUpdateSessionMemoryInput(v: unknown): UpdateSessionMemoryInput {
  if (
    !isDynamicRecord(v) ||
    !isString(v.sessionId) ||
    !v.sessionId.trim() ||
    !isString(v.memoryId) ||
    !v.memoryId.trim() ||
    !isBoundedString(v.content, 4000) ||
    !v.content.trim()
  ) {
    throw new Error("sessionId, memoryId, and content are required.");
  }
  return {
    projectId: reqId(v.projectId),
    sessionId: v.sessionId.trim(),
    memoryId: v.memoryId.trim(),
    content: v.content.trim(),
    ...(isNumber(v.confidence) && Number.isFinite(v.confidence)
      ? { confidence: Math.max(0, Math.min(1, v.confidence)) }
      : {}),
  };
}

export function parseDeleteSessionMemoryInput(v: unknown): DeleteSessionMemoryInput {
  if (!isDynamicRecord(v) || !isString(v.sessionId) || !v.sessionId.trim() || !isString(v.memoryId) || !v.memoryId.trim()) {
    throw new Error("sessionId and memoryId are required.");
  }
  return { projectId: reqId(v.projectId), sessionId: v.sessionId.trim(), memoryId: v.memoryId.trim() };
}

export function parsePromoteSessionMemoryInput(v: unknown): PromoteSessionMemoryInput {
  if (
    !isDynamicRecord(v) ||
    !isString(v.sessionId) ||
    !v.sessionId.trim() ||
    !isString(v.memoryId) ||
    !v.memoryId.trim() ||
    !isBoundedString(v.title, 200) ||
    !v.title.trim()
  ) {
    throw new Error("sessionId, memoryId, and decision title are required.");
  }
  return {
    projectId: reqId(v.projectId),
    sessionId: v.sessionId.trim(),
    memoryId: v.memoryId.trim(),
    title: v.title.trim(),
  };
}

export function parseCreateProjectObjectiveInput(v: unknown): CreateProjectObjectiveInput {
  if (!isDynamicRecord(v) || !isBoundedString(v.title, 200) || !v.title.trim()) {
    throw new Error("Objective title is required.");
  }
  const acceptanceCriteria = Array.isArray(v.acceptanceCriteria)
    ? v.acceptanceCriteria.filter((c): c is string => isString(c) && c.trim().length > 0).slice(0, 12)
    : [];
  return {
    projectId: reqId(v.projectId),
    sessionId: isString(v.sessionId) && v.sessionId.trim() ? v.sessionId.trim() : null,
    title: v.title.trim(),
    description: isString(v.description) ? v.description.trim() : "",
    expectedOutcome: isString(v.expectedOutcome) ? v.expectedOutcome.trim() : "",
    acceptanceCriteria,
  };
}

export function parseTransitionProjectObjectiveInput(v: unknown): TransitionProjectObjectiveInput {
  if (!isDynamicRecord(v) || !isString(v.objectiveId) || !v.objectiveId.trim() || !isOneOf(PROJECT_OBJECTIVE_STATUSES, v.status)) {
    throw new Error("Valid objectiveId and status are required.");
  }
  return {
    projectId: reqId(v.projectId),
    objectiveId: v.objectiveId.trim(),
    status: v.status,
  };
}

// ── Decoders ────────────────────────────────────────────────────────────────

export function decodeProjectFsListResult(v: unknown): ProjectFsListResult {
  if (!isDynamicRecord(v) || !isString(v.projectId) || !isString(v.rootPath) || !Array.isArray(v.entries)) {
    throw new Error("Invalid project directory listing.");
  }
  return v as unknown as ProjectFsListResult;
}
export function decodeProjectFsReadResult(v: unknown): ProjectFsReadResult {
  if (!isDynamicRecord(v) || !isString(v.projectId) || !isString(v.content)) {
    throw new Error("Invalid project file read result.");
  }
  return v as unknown as ProjectFsReadResult;
}
export function decodeProjectFsWriteResult(v: unknown): ProjectFsWriteResult {
  if (!isDynamicRecord(v) || !isString(v.projectId) || !isString(v.relativePath)) {
    throw new Error("Invalid project file write result.");
  }
  return v as unknown as ProjectFsWriteResult;
}
export function decodeProjectFsSearchHitList(v: unknown): ProjectFsSearchHit[] {
  if (!Array.isArray(v)) throw new Error("Invalid project search results.");
  return v as ProjectFsSearchHit[];
}
export function decodeProjectRootContextIndexList(v: unknown): ProjectRootContextIndex[] {
  if (!Array.isArray(v)) throw new Error("Invalid project context indexes.");
  return v as ProjectRootContextIndex[];
}
export function decodeProjectInstruction(v: unknown): ProjectInstruction {
  if (!isDynamicRecord(v) || !isString(v.id) || !isString(v.projectId)) {
    throw new Error("Invalid project instruction.");
  }
  return v as unknown as ProjectInstruction;
}
export function decodeProjectInstructionList(v: unknown): ProjectInstruction[] {
  if (!Array.isArray(v)) throw new Error("Invalid project instructions.");
  return v as ProjectInstruction[];
}
export function decodeProjectSession(v: unknown): ProjectSession {
  if (!isDynamicRecord(v) || !isString(v.id) || !isString(v.projectId)) {
    throw new Error("Invalid project session.");
  }
  return v as unknown as ProjectSession;
}
export function decodeProjectSessionList(v: unknown): ProjectSession[] {
  if (!Array.isArray(v)) throw new Error("Invalid project sessions.");
  return v as ProjectSession[];
}
export function decodeProjectSessionMemory(v: unknown): ProjectSessionMemory {
  if (!isDynamicRecord(v) || !isString(v.id) || !isString(v.sessionId)) {
    throw new Error("Invalid session memory.");
  }
  return v as unknown as ProjectSessionMemory;
}
export function decodeProjectSessionMemoryList(v: unknown): ProjectSessionMemory[] {
  if (!Array.isArray(v)) throw new Error("Invalid session memories.");
  return v as ProjectSessionMemory[];
}
export function decodeProjectObjective(v: unknown): ProjectObjective {
  if (!isDynamicRecord(v) || !isString(v.id) || !isOneOf(PROJECT_OBJECTIVE_STATUSES, v.status)) {
    throw new Error("Invalid project objective.");
  }
  return v as unknown as ProjectObjective;
}
export function decodeProjectObjectiveList(v: unknown): ProjectObjective[] {
  if (!Array.isArray(v)) throw new Error("Invalid project objectives.");
  return v as ProjectObjective[];
}
export function decodeProjectExecutionList(v: unknown): ProjectExecution[] {
  if (!Array.isArray(v)) throw new Error("Invalid project executions.");
  return v as ProjectExecution[];
}
