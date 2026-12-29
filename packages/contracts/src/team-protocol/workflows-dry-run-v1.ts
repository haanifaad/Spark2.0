import {
  WORKFLOW_BRANCHES,
  WORKFLOW_NODE_KINDS,
  type WorkflowBranch,
  type WorkflowNodeKind,
} from "../ipc-workflows";
import { isArrayOf, isDynamicRecord, isNumber, isOneOf, isString } from "../runtime-values";

export const WORKFLOWS_DRY_RUN_CAPABILITY = "workflows-dry-run-v1";

export const WORKFLOWS_DRY_RUN_ROUTES = {
  dryRun: "/v1/workflows/dry-run",
  testTrigger: "/v1/workflows/test-trigger",
} as const;

export const WORKFLOW_DRY_RUN_TRIGGER_KINDS = [
  "schedule",
  "webhook",
  "github",
  "slack",
  "discord",
  "telegram",
  "email",
] as const;
export type WorkflowDryRunTriggerKind = (typeof WORKFLOW_DRY_RUN_TRIGGER_KINDS)[number];

export interface WorkflowDryRunMockInput {
  output?: string;
  branch?: WorkflowBranch;
  error?: string;
}

export interface WorkflowDryRunInput {
  workflowId: string;
  fromNodeId?: string | null;
  triggerNodeId?: string | null;
  triggerOutput?: string;
  breakpoints?: string[];
  mockOutputs?: Record<string, WorkflowDryRunMockInput>;
  maxSteps?: number;
}

export interface WorkflowDryRunStepTrace {
  nodeId: string;
  kind: WorkflowNodeKind;
  status: "done" | "skipped" | "failed" | "paused";
  inputs: string[];
  output: string | null;
  branch: WorkflowBranch | null;
  error: string | null;
  durationMs: number;
}

export interface WorkflowDryRunDiagnostic {
  nodeId: string;
  code: "unsupported" | "disconnected" | "missing-agent";
}

export interface WorkflowDryRunResult {
  status: "done" | "paused" | "failed";
  pausedAtNodeId: string | null;
  steps: WorkflowDryRunStepTrace[];
  diagnostics: WorkflowDryRunDiagnostic[];
  sideEffectsExecuted: 0;
}

export interface WorkflowTestTriggerInput {
  workflowId: string;
  triggerNodeId: string;
  kind: WorkflowDryRunTriggerKind;
  payloadJson: string;
}

export interface WorkflowTestTriggerResult {
  matched: boolean;
  previewOutput: string | null;
  extractedFieldCount: number;
  extractedFields: Record<string, unknown>;
}

const DRY_RUN_STEP_STATUSES = ["done", "skipped", "failed", "paused"] as const;
const DRY_RUN_STATUSES = ["done", "paused", "failed"] as const;
const DIAGNOSTIC_CODES = ["unsupported", "disconnected", "missing-agent"] as const;

function isMockInput(value: unknown): value is WorkflowDryRunMockInput {
  return (
    isDynamicRecord(value) &&
    (value.output === undefined || isString(value.output)) &&
    (value.branch === undefined || isOneOf(WORKFLOW_BRANCHES, value.branch)) &&
    (value.error === undefined || isString(value.error))
  );
}

export function isWorkflowDryRunInput(value: unknown): value is WorkflowDryRunInput {
  if (!isDynamicRecord(value) || !isString(value.workflowId) || !value.workflowId.trim()) return false;
  if (value.fromNodeId !== undefined && value.fromNodeId !== null && !isString(value.fromNodeId)) return false;
  if (value.triggerNodeId !== undefined && value.triggerNodeId !== null && !isString(value.triggerNodeId)) return false;
  if (value.triggerOutput !== undefined && !isString(value.triggerOutput)) return false;
  if (value.breakpoints !== undefined && !isArrayOf(value.breakpoints, isString)) return false;
  if (value.maxSteps !== undefined && (!isNumber(value.maxSteps) || value.maxSteps < 1 || value.maxSteps > 500)) {
    return false;
  }
  if (value.mockOutputs !== undefined) {
    if (!isDynamicRecord(value.mockOutputs)) return false;
    for (const entry of Object.values(value.mockOutputs)) {
      if (!isMockInput(entry)) return false;
    }
  }
  return true;
}

export function isWorkflowTestTriggerInput(value: unknown): value is WorkflowTestTriggerInput {
  return (
    isDynamicRecord(value) &&
    isString(value.workflowId) &&
    value.workflowId.trim().length > 0 &&
    isString(value.triggerNodeId) &&
    value.triggerNodeId.trim().length > 0 &&
    isOneOf(WORKFLOW_DRY_RUN_TRIGGER_KINDS, value.kind) &&
    isString(value.payloadJson) &&
    value.payloadJson.length <= 250_000
  );
}

function isStepTrace(value: unknown): value is WorkflowDryRunStepTrace {
  return (
    isDynamicRecord(value) &&
    isString(value.nodeId) &&
    isOneOf(WORKFLOW_NODE_KINDS, value.kind) &&
    isOneOf(DRY_RUN_STEP_STATUSES, value.status) &&
    isArrayOf(value.inputs, isString) &&
    (value.output === null || isString(value.output)) &&
    (value.branch === null || isOneOf(WORKFLOW_BRANCHES, value.branch)) &&
    (value.error === null || isString(value.error)) &&
    isNumber(value.durationMs)
  );
}

function isDiagnostic(value: unknown): value is WorkflowDryRunDiagnostic {
  return isDynamicRecord(value) && isString(value.nodeId) && isOneOf(DIAGNOSTIC_CODES, value.code);
}

export function isWorkflowDryRunResult(value: unknown): value is WorkflowDryRunResult {
  return (
    isDynamicRecord(value) &&
    isOneOf(DRY_RUN_STATUSES, value.status) &&
    (value.pausedAtNodeId === null || isString(value.pausedAtNodeId)) &&
    isArrayOf(value.steps, isStepTrace) &&
    isArrayOf(value.diagnostics, isDiagnostic) &&
    value.sideEffectsExecuted === 0
  );
}

export function isWorkflowTestTriggerResult(value: unknown): value is WorkflowTestTriggerResult {
  return (
    isDynamicRecord(value) &&
    typeof value.matched === "boolean" &&
    (value.previewOutput === null || isString(value.previewOutput)) &&
    isNumber(value.extractedFieldCount) &&
    isDynamicRecord(value.extractedFields)
  );
}
