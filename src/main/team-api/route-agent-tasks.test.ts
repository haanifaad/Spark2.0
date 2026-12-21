// @vitest-environment node

import type { AgentTask } from "@spark/contracts/ipc";
import { AGENT_THREAD_BRANCHES_CAPABILITY } from "@spark/contracts/team-protocol/agent-thread-branches-v1";
import { describe, expect, it } from "vitest";
import { agentTaskWire } from "./route-agent-tasks";

const baseTask: AgentTask = {
  id: "task-1",
  agentId: "agent-1",
  threadId: "thread-1",
  origin: "user",
  title: "Branch task",
  state: "idle",
  outcome: null,
  hold: null,
  activeTurnId: null,
  progress: null,
  error: null,
  queuedMessages: [],
  createdAt: "2026-12-20T10:00:00.000Z",
  updatedAt: "2026-12-20T10:00:00.000Z",
  closedAt: null,
  branch: {
    sourceTaskId: null,
    sourceTitle: null,
    sourceMessageId: "msg-2",
    throughMessageId: "msg-2",
  },
  naming: true,
  liveMeeting: true,
  routineId: "routine-1",
};

describe("agentTaskWire", () => {
  it("strips branch and capability-gated fields from agent-tasks-v1 wire tasks", () => {
    const bare = agentTaskWire(baseTask, new Set());
    expect("branch" in bare).toBe(false);
    expect("naming" in bare).toBe(false);
    expect("liveMeeting" in bare).toBe(false);
    expect("routineId" in bare).toBe(false);

    const withBranches = agentTaskWire(baseTask, new Set([AGENT_THREAD_BRANCHES_CAPABILITY]));
    expect("branch" in withBranches).toBe(false);
  });
});
