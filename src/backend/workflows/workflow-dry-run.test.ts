// @vitest-environment node

import type { WorkflowGraph } from "@spark/contracts/ipc";
import { describe, expect, it } from "vitest";
import { previewWorkflowTrigger, runWorkflowDryRun, validateWorkflowGraph } from "./workflow-dry-run";

describe("workflow dry-run & trigger preview (Plan 022)", () => {
  it("evaluates condition branches, skips untaken paths, and pauses at breakpoints with zero side effects", () => {
    const graph: WorkflowGraph = {
      nodes: [
        {
          id: "trig",
          kind: "trigger",
          at: { x: 0, y: 0 },
          fields: { trigger: "schedule" },
          schedule: { kind: "daily", time: "09:00" },
        },
        {
          id: "cond",
          kind: "condition",
          at: { x: 200, y: 0 },
          fields: { check: 'weekday is "Monday"' },
        },
        {
          id: "yes-out",
          kind: "output",
          at: { x: 400, y: -80 },
          fields: { target: "slack", connectionId: "c1", placeId: "p1" },
        },
        {
          id: "no-out",
          kind: "output",
          at: { x: 400, y: 80 },
          fields: { target: "email", accountId: "e1", to: "team@example.com", subject: "Skip" },
        },
      ],
      edges: [
        { id: "e1", from: "trig", to: "cond", type: "text" },
        { id: "e2", from: "cond", to: "yes-out", type: "text", branch: "yes" },
        { id: "e3", from: "cond", to: "no-out", type: "text", branch: "no" },
      ],
      strokes: [],
    };

    const monday = runWorkflowDryRun(graph, {
      triggerNodeId: "trig",
      triggerOutput: "Run time: 2026-12-21T09:00:00.000Z\nLocal time of this run: Monday, 2026-12-21 09:00 in UTC",
    });
    expect(monday.sideEffectsExecuted).toBe(0);
    expect(monday.status).toBe("done");
    expect(monday.steps.find((step) => step.nodeId === "cond")?.branch).toBe("yes");
    expect(monday.steps.find((step) => step.nodeId === "yes-out")?.status).toBe("done");
    expect(monday.steps.find((step) => step.nodeId === "no-out")?.status).toBe("skipped");

    const paused = runWorkflowDryRun(graph, {
      triggerNodeId: "trig",
      breakpoints: new Set(["cond"]),
    });
    expect(paused.status).toBe("paused");
    expect(paused.pausedAtNodeId).toBe("cond");
  });

  it("previews Slack and Schedule triggers and extracts variables", () => {
    const graph: WorkflowGraph = {
      nodes: [
        {
          id: "slack-trig",
          kind: "trigger",
          at: { x: 0, y: 0 },
          fields: {
            trigger: "slack",
            connectionId: "conn-1",
            event: "mention",
            placeId: "C99",
          },
        },
        {
          id: "sched-trig",
          kind: "trigger",
          at: { x: 0, y: 120 },
          fields: { trigger: "schedule" },
        },
      ],
      edges: [],
      strokes: [],
    };

    const mismatch = previewWorkflowTrigger(graph, "slack-trig", {
      kind: "slack",
      mention: {
        connectionId: "conn-1",
        workspaceName: "Acme",
        channelId: "C00",
        channelName: "#general",
        messageId: "m1",
        threadId: "t1",
        authorId: "U1",
        authorName: "Alice",
        text: "Hello",
        files: [],
        receivedAt: "2026-12-21T09:00:00.000Z",
      },
    });
    expect(mismatch.matched).toBe(false);

    const scheduleMatch = previewWorkflowTrigger(graph, "sched-trig", {
      kind: "schedule",
      runAt: "2026-12-21T09:00:00.000Z",
      timeZone: "UTC",
    });
    expect(scheduleMatch.matched).toBe(true);
    expect(scheduleMatch.extractedFields.weekday).toBe("Monday");
  });

  it("allows intentional loop back-edges while flagging disconnected or unsupported nodes", () => {
    const graph: WorkflowGraph = {
      nodes: [
        { id: "trig", kind: "trigger", at: { x: 0, y: 0 }, fields: { trigger: "manual" } },
        { id: "agent", kind: "agent", at: { x: 150, y: 0 }, fields: {} },
        { id: "orphan", kind: "output", at: { x: 300, y: 100 }, fields: { target: "file" } },
      ],
      edges: [
        { id: "f1", from: "trig", to: "agent", type: "text" },
        { id: "loop", from: "agent", to: "trig", type: "text" },
      ],
      strokes: [],
    };

    const diagnostics = validateWorkflowGraph(graph);
    expect(diagnostics).toEqual([
      { nodeId: "agent", code: "missing-agent" },
      { nodeId: "orphan", code: "unsupported" },
      { nodeId: "orphan", code: "disconnected" },
    ]);
  });
});
