// @vitest-environment node

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AgentSummary, AttachmentSummary, ConversationMessage } from "@spark/contracts/ipc";
import { afterEach, describe, expect, it } from "vitest";
import { runCauseEffect } from "../effect-boundary";
import { OpenBotDatabase } from "../openbot-database";
import { AgentThreadStore, copyBranchMessages } from "./agent-thread-store";

const dirs: string[] = [];
const dbs: OpenBotDatabase[] = [];

afterEach(() => {
  while (dbs.length) dbs.pop()?.close();
  while (dirs.length) rmSync(dirs.pop() ?? "", { recursive: true, force: true });
});

async function createStore() {
  const dir = mkdtempSync(join(tmpdir(), "openbot-branch-test-"));
  dirs.push(dir);
  const database = new OpenBotDatabase(dir);
  dbs.push(database);
  await runCauseEffect(database.initialize());
  const mainThreadId = "main-thread-1";
  const agent: AgentSummary = {
    id: "agent-1",
    name: "Ada",
    title: "",
    description: "",
    notifications: true,
    provider: "codex",
    model: "gpt-5.4",
    reasoningEffort: "medium",
    threadId: mainThreadId,
    workspacePath: dir,
    preview: "",
    updatedAt: "2026-12-20T10:00:00.000Z",
    avatarSeed: "ada",
    avatarHue: null,
    avatarUrl: null,
  };
  database.replaceAgents("seed-agent", [agent], "agent.created");
  return { database, store: new AgentThreadStore(database), agent, mainThreadId };
}

describe("agent thread branching", () => {
  it("copyBranchMessages remaps message IDs, reply links, files and strips delivery/reactions", () => {
    const clonedFile: AttachmentSummary = {
      id: "att-copy",
      name: "chart.png",
      size: 120,
      kind: "image",
      mimeType: "image/png",
      previewKind: "image",
      previewUrl: null,
    };
    const original: ConversationMessage[] = [
      {
        id: "m1",
        author: "user",
        text: "Draw a chart",
        status: "completed",
        createdAt: "2026-12-20T10:00:00.000Z",
        turnId: "turn-1",
        delivery: { id: "del-1", position: 1, status: "queued" },
        reaction: "👍",
        reactions: [{ emoji: "👍", actor: { kind: "user" } }],
      },
      {
        id: "m2",
        author: "assistant",
        text: "Here it is",
        status: "completed",
        createdAt: "2026-12-20T10:00:05.000Z",
        turnId: "turn-1",
        replyToMessageId: "m1",
        attachments: [{ ...clonedFile, id: "att-orig" }],
      },
    ];
    const copied = copyBranchMessages(original, new Map([["att-orig", clonedFile]]));
    expect(copied).toHaveLength(2);
    expect(copied[0]?.id).not.toBe("m1");
    expect(copied[1]?.id).not.toBe("m2");
    expect(copied[0]?.delivery).toBeUndefined();
    expect(copied[0]?.reaction).toBeUndefined();
    expect(copied[0]?.reactions).toBeUndefined();
    expect(copied[1]?.replyToMessageId).toBe(copied[0]?.id);
    expect(copied[1]?.attachments?.[0]?.id).toBe("att-copy");
  });

  it("cuts through the chosen turn boundary and preserves branch idempotency", async () => {
    const { database, store, agent, mainThreadId } = await createStore();
    const messages: ConversationMessage[] = [
      {
        id: "u1",
        author: "user",
        text: "First question",
        status: "completed",
        createdAt: "2026-12-20T10:00:00.000Z",
        turnId: "t1",
      },
      {
        id: "a1",
        author: "assistant",
        text: "First answer",
        status: "completed",
        createdAt: "2026-12-20T10:00:01.000Z",
        turnId: "t1",
      },
      {
        id: "u2",
        author: "user",
        text: "Second question",
        status: "completed",
        createdAt: "2026-12-20T10:00:02.000Z",
        turnId: "t2",
      },
      {
        id: "a2",
        author: "assistant",
        text: "Second answer",
        status: "completed",
        createdAt: "2026-12-20T10:00:03.000Z",
        turnId: "t2",
      },
    ];
    database.persistConversationChanges({
      agentId: agent.id,
      threadId: mainThreadId,
      activeTurnId: null,
      changedMessages: messages,
      eventType: "test.seed",
    });

    expect(store.branchSource(mainThreadId, "u1")).toBeNull();
    const cut = store.branchSource(mainThreadId, "a1");
    expect(cut?.map((m) => m.id)).toEqual(["u1", "a1"]);

    const copied = copyBranchMessages(cut ?? [], new Map());
    const created = store.branch({
      agentId: agent.id,
      threadId: "branch-thread-1",
      title: "First question",
      sourceThreadId: mainThreadId,
      sourceMessageId: "a1",
      requestId: "req-1",
      messages: copied,
    });
    expect(created.branch).toEqual({
      sourceThreadId: mainThreadId,
      sourceMessageId: "a1",
      throughMessageId: copied[1]?.id ?? "",
    });
    expect(store.branchFor(agent.id, "req-1")?.threadId).toBe("branch-thread-1");
  });
});
