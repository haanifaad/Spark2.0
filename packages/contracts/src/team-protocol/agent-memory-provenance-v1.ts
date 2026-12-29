import { INPUT_LIMITS } from "../input-limits";
import {
  type AgentMemoryExportFormat,
  type AgentMemoryTurnRecall,
  MEMORY_RECALL_REASONS,
} from "../ipc-agent-memories";
import { isArrayOf, isDynamicRecord, isNumber, isOneOf, isString } from "../runtime-values";

export const AGENT_MEMORY_PROVENANCE_CAPABILITY = "agent-memory-provenance-v1";

export const AGENT_MEMORY_PROVENANCE_ROUTES = {
  recalls: "/v1/agents/memory-recalls",
  exportMemories: "/v1/agents/memories-export",
  importMemories: "/v1/agents/memories-import",
} as const;

export const AGENT_MEMORY_EXPORT_FORMATS = ["json", "markdown"] as const satisfies readonly AgentMemoryExportFormat[];

export interface ListTurnMemoryRecallsInput {
  agentId: string;
  threadId: string;
  turnId: string;
}

export interface ExportAgentMemoriesInput {
  agentId: string;
  format: AgentMemoryExportFormat;
}

export interface ExportAgentMemoriesResult {
  format: AgentMemoryExportFormat;
  content: string;
  count: number;
}

export interface ImportAgentMemoriesInput {
  agentId: string;
  content: string;
}

export interface ImportAgentMemoriesResult {
  imported: number;
  skipped: number;
}

export function isAgentMemoryTurnRecall(value: unknown): value is AgentMemoryTurnRecall {
  return (
    isDynamicRecord(value) &&
    isString(value.turnId) &&
    isString(value.threadId) &&
    isString(value.agentId) &&
    isString(value.memoryId) &&
    isOneOf(MEMORY_RECALL_REASONS, value.reason) &&
    isNumber(value.bytes) &&
    isString(value.recordedAt) &&
    (value.text === null || isString(value.text))
  );
}

export function isAgentMemoryTurnRecallList(value: unknown): value is AgentMemoryTurnRecall[] {
  return isArrayOf(value, isAgentMemoryTurnRecall);
}

export function isExportAgentMemoriesResult(value: unknown): value is ExportAgentMemoriesResult {
  return (
    isDynamicRecord(value) &&
    isOneOf(AGENT_MEMORY_EXPORT_FORMATS, value.format) &&
    isString(value.content) &&
    isNumber(value.count)
  );
}

export function isImportAgentMemoriesResult(value: unknown): value is ImportAgentMemoriesResult {
  return isDynamicRecord(value) && isNumber(value.imported) && isNumber(value.skipped);
}

export function parseListTurnMemoryRecallsInput(value: unknown): ListTurnMemoryRecallsInput {
  if (
    !isDynamicRecord(value) ||
    !isString(value.agentId) ||
    !value.agentId.trim() ||
    value.agentId.length > INPUT_LIMITS.identifier ||
    !isString(value.threadId) ||
    !value.threadId.trim() ||
    value.threadId.length > INPUT_LIMITS.identifier ||
    !isString(value.turnId) ||
    !value.turnId.trim() ||
    value.turnId.length > INPUT_LIMITS.identifier
  ) {
    throw new Error("Invalid turn memory recalls request.");
  }
  return {
    agentId: value.agentId.trim(),
    threadId: value.threadId.trim(),
    turnId: value.turnId.trim(),
  };
}

export function parseExportAgentMemoriesInput(value: unknown): ExportAgentMemoriesInput {
  if (
    !isDynamicRecord(value) ||
    !isString(value.agentId) ||
    !value.agentId.trim() ||
    value.agentId.length > INPUT_LIMITS.identifier ||
    !isOneOf(AGENT_MEMORY_EXPORT_FORMATS, value.format)
  ) {
    throw new Error("Invalid memory export request.");
  }
  return { agentId: value.agentId.trim(), format: value.format };
}

export function parseImportAgentMemoriesInput(value: unknown): ImportAgentMemoriesInput {
  if (
    !isDynamicRecord(value) ||
    !isString(value.agentId) ||
    !value.agentId.trim() ||
    value.agentId.length > INPUT_LIMITS.identifier ||
    !isString(value.content) ||
    value.content.length === 0 ||
    value.content.length > 500_000
  ) {
    throw new Error("Invalid memory import payload.");
  }
  return { agentId: value.agentId.trim(), content: value.content };
}
