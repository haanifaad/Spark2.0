import {
  isWorkflowStepKind,
  parseWorkflowCheck,
  WORKFLOW_GITHUB_EVENTS,
  type WorkflowAnswer,
  type WorkflowBranch,
  type WorkflowGraph,
  type WorkflowNode,
  workflowCheckPasses,
  workflowLoopEdges,
} from "@spark/contracts/ipc";
import { type DynamicRecord, isOneOf } from "@spark/contracts/runtime-values";
import type {
  MessagingDiscordMention,
  MessagingSlackMention,
  MessagingTelegramMention,
} from "../messaging/messaging-threads";
import type { ReceivedWebhookEvent } from "../routine-store";
import { discordTriggerMatches, workflowDiscordPayload } from "./discord-matching";
import { emailTriggerAccepts, type WorkflowEmailArrival, type WorkflowEmailMail, workflowEmailPayload } from "./email-matching";
import { githubEventFacts, githubTriggerMatches, workflowGitHubPayload } from "./github-matching";
import { slackTriggerMatches, workflowSlackPayload } from "./slack-matching";
import { telegramTriggerMatches, workflowTelegramPayload } from "./telegram-matching";
import { stepAnswer } from "./workflow-answers";
import type { StoredWorkflowStep } from "./workflow-run-store";
import { workflowScheduleOutput, workflowWebhookPayload } from "./workflow-triggers";
import { nextActions, runScope, stepRecord, unsupportedNode } from "./workflow-walk";

export interface DryRunMockNodeResult {
  output?: string;
  branch?: WorkflowBranch;
  error?: string;
}

export interface WorkflowDryRunOptions {
  triggerNodeId?: string | null;
  fromNodeId?: string | null;
  triggerOutput?: string;
  mockOutputs?: ReadonlyMap<string, DryRunMockNodeResult>;
  breakpoints?: ReadonlySet<string>;
  maxSteps?: number;
}

export interface DryRunTraceStep {
  nodeId: string;
  kind: WorkflowNode["kind"];
  status: "done" | "skipped" | "failed" | "paused";
  inputs: string[];
  output: string | null;
  branch: WorkflowBranch | null;
  error: string | null;
  durationMs: number;
}

export interface WorkflowDryRunResult {
  status: "done" | "paused" | "failed";
  pausedAtNodeId: string | null;
  steps: DryRunTraceStep[];
  sideEffectsExecuted: 0;
}

const DEFAULT_MAX_STEPS = 200;

function stubOutput(node: WorkflowNode, inputs: readonly string[]): { output: string; branch: WorkflowBranch | null; error?: string } {
  const joined = inputs.filter(Boolean).join("\n\n");
  switch (node.kind) {
    case "prompt":
      return {
        output: typeof node.fields.prompt === "string" && node.fields.prompt.trim() ? node.fields.prompt : joined,
        branch: null,
      };
    case "asset":
      return { output: `[dry-run asset: ${String(node.fields.fileId ?? "unset")}]`, branch: null };
    case "trigger":
      return { output: "[dry-run trigger payload]", branch: null };
    case "agent":
      return { output: `[dry-run agent:${String(node.fields.agentId ?? "unset")}]`, branch: null };
    case "llm":
      return { output: `[dry-run llm:${String(node.fields.model ?? "default")}]`, branch: null };
    case "image":
      return { output: `[dry-run media:${String(node.fields.kind ?? "image")}]`, branch: null };
    case "approval":
      return { output: joined || "[dry-run approved]", branch: "yes" };
    case "output":
      return { output: `[dry-run output:${String(node.fields.target ?? "notify")}]`, branch: null };
    case "condition":
      return { output: joined || "yes", branch: "yes" };
    default:
      return { output: joined, branch: null };
  }
}

export function runWorkflowDryRun(graph: WorkflowGraph, options: WorkflowDryRunOptions = {}): WorkflowDryRunResult {
  const nodesById = new Map(graph.nodes.map((node) => [node.id, node]));
  const startTrigger =
    options.triggerNodeId ??
    (options.fromNodeId ? null : (graph.nodes.find((node) => node.kind === "trigger")?.id ?? null));
  const scope = runScope(graph, { triggerNodeId: startTrigger, fromNodeId: options.fromNodeId ?? null }, new Set());
  const latest = new Map<string, StoredWorkflowStep>();
  const trace: DryRunTraceStep[] = [];
  const maxSteps = Math.max(1, options.maxSteps ?? DEFAULT_MAX_STEPS);
  let sequence = 0;

  while (trace.length < maxSteps) {
    const actions = nextActions(graph, scope.nodes, latest);
    if (actions.length === 0) {
      return { status: "done", pausedAtNodeId: null, steps: trace, sideEffectsExecuted: 0 };
    }
    for (const action of actions) {
      if (trace.length >= maxSteps) {
        return { status: "done", pausedAtNodeId: null, steps: trace, sideEffectsExecuted: 0 };
      }
      const node = nodesById.get(action.nodeId);
      if (!node) continue;
      if (options.breakpoints?.has(node.id) && !latest.has(node.id)) {
        trace.push({
          nodeId: node.id,
          kind: node.kind,
          status: "paused",
          inputs: action.action === "run" ? action.inputs : [],
          output: null,
          branch: null,
          error: null,
          durationMs: 0,
        });
        return { status: "paused", pausedAtNodeId: node.id, steps: trace, sideEffectsExecuted: 0 };
      }

      const started = performance.now();
      sequence += 1;
      const nowIso = new Date().toISOString();
      const record = stepRecord(graph, node, latest);

      if (action.action === "skip") {
        const skippedStep: StoredWorkflowStep = {
          id: `dry-${sequence}`,
          workflowId: "dry-run",
          runId: "dry-run",
          nodeId: node.id,
          agentId: typeof node.fields.agentId === "string" ? node.fields.agentId : null,
          attempt: 1,
          status: "skipped",
          output: null,
          branch: null,
          error: null,
          startedAt: nowIso,
          endedAt: nowIso,
          kind: node.kind,
          input: "",
          settings: record.settings,
          sources: record.sources,
          deliveryId: null,
          turnId: null,
          createdAt: nowIso,
          sequence,
        };
        latest.set(node.id, skippedStep);
        trace.push({
          nodeId: node.id,
          kind: node.kind,
          status: "skipped",
          inputs: [],
          output: null,
          branch: null,
          error: null,
          durationMs: Math.round((performance.now() - started) * 1000) / 1000,
        });
        continue;
      }

      const mock = options.mockOutputs?.get(node.id);
      let output: string | null = null;
      let branch: WorkflowBranch | null = null;
      let error: string | null = mock?.error ?? null;

      if (!error) {
        if (node.kind === "trigger" && options.triggerOutput !== undefined && node.id === startTrigger) {
          output = options.triggerOutput;
        } else if (mock) {
          output = mock.output ?? stubOutput(node, action.inputs).output;
          branch = mock.branch ?? null;
        } else if (node.kind === "condition") {
          const checkText = typeof node.fields.check === "string" ? node.fields.check : "";
          const check = checkText ? parseWorkflowCheck(checkText) : null;
          if (check) {
            const answer = stepAnswer(graph, node.id, latest);
            const passes = workflowCheckPasses(check, answer);
            branch = passes ? "yes" : "no";
            output = branch;
          } else {
            const stub = stubOutput(node, action.inputs);
            output = stub.output;
            branch = stub.branch;
          }
        } else {
          const stub = stubOutput(node, action.inputs);
          output = stub.output;
          branch = stub.branch;
        }
      }

      const status = error ? "failed" : "done";
      const stored: StoredWorkflowStep = {
        id: `dry-${sequence}`,
        workflowId: "dry-run",
        runId: "dry-run",
        nodeId: node.id,
        agentId: typeof node.fields.agentId === "string" ? node.fields.agentId : null,
        attempt: 1,
        status,
        output,
        branch,
        error,
        startedAt: nowIso,
        endedAt: nowIso,
        kind: node.kind,
        input: action.inputs.join("\n\n"),
        settings: record.settings,
        sources: record.sources,
        deliveryId: null,
        turnId: null,
        createdAt: nowIso,
        sequence,
      };
      latest.set(node.id, stored);
      trace.push({
        nodeId: node.id,
        kind: node.kind,
        status,
        inputs: action.inputs,
        output,
        branch,
        error,
        durationMs: Math.round((performance.now() - started) * 1000) / 1000,
      });
      if (status === "failed") {
        return { status: "failed", pausedAtNodeId: null, steps: trace, sideEffectsExecuted: 0 };
      }
    }
  }

  return { status: "done", pausedAtNodeId: null, steps: trace, sideEffectsExecuted: 0 };
}

export type TriggerPreviewSample =
  | { kind: "slack"; mention: MessagingSlackMention }
  | { kind: "discord"; mention: MessagingDiscordMention }
  | { kind: "telegram"; mention: MessagingTelegramMention }
  | { kind: "email"; arrival: WorkflowEmailArrival; mail: WorkflowEmailMail }
  | { kind: "github"; eventName: string; body: DynamicRecord; botLogin?: string | null; deliveryId?: string; receivedAt?: string }
  | { kind: "schedule"; runAt: string; timeZone: string }
  | { kind: "webhook"; event: ReceivedWebhookEvent };

export interface TriggerPreviewResult {
  matched: boolean;
  previewOutput: string | null;
  extractedFields: WorkflowAnswer;
}

export function previewWorkflowTrigger(
  graph: WorkflowGraph,
  triggerNodeId: string,
  sample: TriggerPreviewSample,
): TriggerPreviewResult {
  const node = graph.nodes.find((candidate) => candidate.id === triggerNodeId);
  if (!node || node.kind !== "trigger") {
    return { matched: false, previewOutput: null, extractedFields: {} };
  }

  let matched = false;
  let previewOutput: string | null = null;

  switch (sample.kind) {
    case "slack":
      matched = slackTriggerMatches(node, sample.mention);
      if (matched) previewOutput = workflowSlackPayload(node.id, sample.mention);
      break;
    case "discord":
      matched = discordTriggerMatches(node, sample.mention);
      if (matched) previewOutput = workflowDiscordPayload(node.id, sample.mention);
      break;
    case "telegram":
      matched = telegramTriggerMatches(node, sample.mention);
      if (matched) previewOutput = workflowTelegramPayload(node.id, sample.mention);
      break;
    case "email":
      matched = emailTriggerAccepts(node, graph, sample.arrival);
      if (matched) previewOutput = workflowEmailPayload(node.id, sample.arrival, sample.mail);
      break;
    case "github": {
      const facts = githubEventFacts(sample.eventName, sample.body, sample.botLogin ?? null);
      matched = facts !== null && githubTriggerMatches(node, facts);
      if (matched && facts && isOneOf(WORKFLOW_GITHUB_EVENTS, node.fields.event)) {
        previewOutput = workflowGitHubPayload(
          node.id,
          sample.deliveryId ?? "preview-delivery",
          node.fields.event,
          facts,
          sample.receivedAt ?? new Date().toISOString(),
        );
      }
      break;
    }
    case "schedule":
      matched = node.fields.trigger === "schedule";
      if (matched) previewOutput = workflowScheduleOutput(sample.runAt, sample.timeZone);
      break;
    case "webhook":
      matched = node.fields.trigger === "webhook";
      if (matched) previewOutput = workflowWebhookPayload(node.id, sample.event);
      break;
  }

  if (!matched || previewOutput === null) {
    return { matched: false, previewOutput: null, extractedFields: {} };
  }

  const fakeTriggerStep: StoredWorkflowStep = {
    id: "preview-trigger",
    workflowId: "preview",
    runId: "preview",
    nodeId: node.id,
    agentId: null,
    attempt: 1,
    status: "done",
    output: previewOutput,
    branch: null,
    error: null,
    startedAt: new Date().toISOString(),
    endedAt: new Date().toISOString(),
    kind: "trigger",
    input: "",
    settings: null,
    sources: null,
    deliveryId: null,
    turnId: null,
    createdAt: new Date().toISOString(),
    sequence: 1,
  };
  const stepGraph: WorkflowGraph = {
    ...graph,
    nodes: [...graph.nodes, { id: "__preview_sink__", kind: "llm", at: { x: 0, y: 0 }, fields: {} }],
    edges: [...graph.edges, { id: "__preview_edge__", from: node.id, to: "__preview_sink__", type: "text" }],
  };
  const extractedFields = stepAnswer(stepGraph, "__preview_sink__", new Map([[node.id, fakeTriggerStep]]));
  return { matched: true, previewOutput, extractedFields };
}

export interface WorkflowNodeDiagnostic {
  nodeId: string;
  code: "unsupported" | "disconnected" | "missing-agent";
}

export function validateWorkflowGraph(graph: WorkflowGraph): WorkflowNodeDiagnostic[] {
  const diagnostics: WorkflowNodeDiagnostic[] = [];
  const loops = workflowLoopEdges(graph.nodes, graph.edges);
  const incomingCount = new Map<string, number>();
  for (const edge of graph.edges) {
    if (loops.has(edge.id)) continue;
    incomingCount.set(edge.to, (incomingCount.get(edge.to) ?? 0) + 1);
  }

  for (const node of graph.nodes) {
    if (!isWorkflowStepKind(node.kind)) continue;
    if (unsupportedNode(node)) diagnostics.push({ nodeId: node.id, code: "unsupported" });
    if (node.kind === "agent" && (typeof node.fields.agentId !== "string" || !node.fields.agentId.trim())) {
      diagnostics.push({ nodeId: node.id, code: "missing-agent" });
    }
    const standaloneSource = node.kind === "trigger" || node.kind === "prompt" || node.kind === "asset";
    if (!standaloneSource && (incomingCount.get(node.id) ?? 0) === 0) {
      diagnostics.push({ nodeId: node.id, code: "disconnected" });
    }
  }
  return diagnostics;
}
