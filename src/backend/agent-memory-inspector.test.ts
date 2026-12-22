// @vitest-environment node

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AgentSummary } from "@spark/contracts/ipc";
import { afterEach, describe, expect, it } from "vitest";
import { AgentMemoryStore, formatMemoriesExport } from "./agent-memory-store";
import { runCauseEffect } from "./effect-boundary";
import { OpenBotDatabase } from "./openbot-database";

const dirs: string[] = [];
const dbs: OpenBotDatabase[] = [];

afterEach(() => {
  while (dbs.length) dbs.pop()?.close();
  while (dirs.length) rmSync(dirs.pop() ?? "", { recursive: true, force: true });
});

async function createMemoryStore() {
  const dir = mkdtempSync(join(tmpdir(), "openbot-memory-inspector-"));
  dirs.push(dir);
  const database = new OpenBotDatabase(dir);
  dbs.push(database);
  await runCauseEffect(database.initialize());
  const agent: AgentSummary = {
    id: "agent-1",
    name: "Ada",
    title: "",
    description: "",
    notifications: true,
    provider: "codex",
    model: "gpt-5.4",
    reasoningEffort: "medium",
    threadId: "thread-1",
    workspacePath: dir,
    preview: "",
    updatedAt: "2026-12-20T10:00:00.000Z",
    avatarSeed: "ada",
    avatarHue: null,
    avatarUrl: null,
  };
  const other: AgentSummary = {
    ...agent,
    id: "agent-2",
    name: "Grace",
    threadId: "thread-2",
    avatarSeed: "grace",
  };
  database.replaceAgents("seed-agents", [agent, other], "agent.created");
  return { database, store: new AgentMemoryStore(database) };
}

describe("agent memory inspector (Plan 021)", () => {
  it("supports optional manual site editing and exposes lastUsedAt after markUsed", async () => {
    const { store } = await createMemoryStore();
    const created = store.createManual("agent-1", "Prefer dark mode on GitHub", "https://www.GitHub.com/org");
    expect(created.site).toBe("github.com");

    store.markUsed("agent-1", [created.id]);
    const refreshed = store.get("agent-1", created.id);
    expect(typeof refreshed?.lastUsedAt).toBe("string");

    const updated = store.updateManual("agent-1", created.id, "Prefer dark mode everywhere", null);
    expect(updated.site).toBeUndefined();
    expect(updated.text).toBe("Prefer dark mode everywhere");
  });

  it("records turn recall provenance, enforces thread ownership, and preserves rows after deletion", async () => {
    const { store } = await createMemoryStore();
    const memory = store.createManual("agent-1", "User lives in Berlin");
    store.recordTurnRecalls("agent-1", "thread-1", "turn-1", [
      { memoryId: memory.id, reason: "essential", bytes: 20 },
    ]);

    const recalls = store.listTurnRecalls("agent-1", "thread-1", "turn-1");
    expect(recalls).toHaveLength(1);
    expect(recalls[0]?.reason).toBe("essential");
    expect(recalls[0]?.text).toBe("User lives in Berlin");

    // Cross-agent thread read must return empty (Plan 014 rule)
    expect(store.listTurnRecalls("agent-2", "thread-1", "turn-1")).toEqual([]);

    // Deleted memory keeps historical recall row with null text
    store.delete("agent-1", memory.id);
    const afterDelete = store.listTurnRecalls("agent-1", "thread-1", "turn-1");
    expect(afterDelete).toHaveLength(1);
    expect(afterDelete[0]?.text).toBeNull();
  });

  it("formats JSON and Markdown exports", async () => {
    const { store } = await createMemoryStore();
    const memory = store.createManual("agent-1", "Ship on Fridays", "linear.app");
    const json = formatMemoriesExport([memory], "json");
    expect(JSON.parse(json)).toHaveLength(1);
    const markdown = formatMemoriesExport([memory], "markdown");
    expect(markdown).toContain("Ship on Fridays");
    expect(markdown).toContain("linear.app");
  });
});
