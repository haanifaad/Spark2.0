// @vitest-environment node

import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { migrateOpenBotDatabase } from "../openbot-database-schema";
import { scheduleStatements } from "./assistance-events";
import { AssistanceStore, initialAssistance } from "./assistance-store";

const databases: DatabaseSync[] = [];
afterEach(() => {
  while (databases.length) databases.pop()?.close();
});

function createStore() {
  const db = new DatabaseSync(":memory:");
  databases.push(db);
  migrateOpenBotDatabase(db, { appliedAt: "2026-12-20T00:00:00.000Z" });
  return new AssistanceStore({ connection: db });
}

describe("proactive assistance regressions", () => {
  it("splits CRLF-separated schedule statements without leaving trailing carriage returns", () => {
    const text = "I agreed to meet Kai at 10:00 on Friday.\r\nMy train arrives in Berlin at 10:30 on Friday.";
    const parts = scheduleStatements(text);
    expect(parts).toEqual([
      "I agreed to meet Kai at 10:00 on Friday.",
      "My train arrives in Berlin at 10:30 on Friday.",
    ]);
  });

  it("reports limited=true on settle when only the member daily limit is configured", () => {
    const store = createStore();
    const now = Date.parse("2026-12-20T10:00:00.000Z");
    const memberId = "member-1";
    const providerKey = "openai:acct-1";
    const initial = initialAssistance(now);
    store.write(memberId, {
      ...initial,
      providerKey,
      settings: {
        ...initial.settings,
        agentId: "agent-1",
        selection: "openai:gpt-5-mini",
        dailyLimitCents: 500,
      },
    });
    const reservation = store.reserve(memberId, now, "openai:gpt-5-mini", "work-key-1", 10_000, false);
    expect(reservation).not.toBeNull();
    expect(typeof reservation).toBe("object");
    if (!reservation || typeof reservation === "string") return;

    const limited = store.settle(reservation, now + 1000, { tokens: 250, costUsd: 0.002 });
    expect(limited).toBe(true);

    const updated = store.read(memberId, now + 1000);
    expect(updated?.usage.unknown).toBe(0);
    expect(updated?.usage.reservedMicros).toBe(0);
    expect(updated?.usage.costMicros).toBe(2000);
    expect(updated?.usage.tokens).toBe(250);
  });
});
