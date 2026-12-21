// @vitest-environment node

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BUDGET_GLOBAL_SCOPE } from "@spark/contracts/ipc";
import { Effect } from "effect";
import { afterEach, describe, expect, it } from "vitest";
import { OpenBotDatabase } from "./openbot-database";

const tempDirs: string[] = [];

async function createTestDatabase(): Promise<OpenBotDatabase> {
  const dir = mkdtempSync(join(tmpdir(), "openbot-budget-test-"));
  tempDirs.push(dir);
  const db = new OpenBotDatabase(dir);
  await Effect.runPromise(db.initialize());
  return db;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("budget guardrails", () => {
  it(
    "tracks per-agent and global daily/monthly spend, emits warnings, and auto-pauses when limits are hit",
    async () => {
      const db = await createTestDatabase();
      try {
    const now = new Date("2026-12-20T12:00:00.000Z");

    db.budgets.setPolicy(
      {
        scopeId: "agent-a",
        dailyTokenLimit: 1000,
        monthlyTokenLimit: 5000,
        dailyCostLimitUsd: 1.0,
        monthlyCostLimitUsd: 10.0,
        proactiveReviewDailyLimit: 2,
        warningThresholdPercent: 80,
        autoPause: true,
      },
      now,
      "UTC",
    );

    db.budgets.setPolicy(
      {
        scopeId: BUDGET_GLOBAL_SCOPE,
        dailyTokenLimit: 2500,
        monthlyTokenLimit: null,
        dailyCostLimitUsd: null,
        monthlyCostLimitUsd: null,
        proactiveReviewDailyLimit: 3,
        warningThresholdPercent: 80,
        autoPause: true,
      },
      now,
      "UTC",
    );

    db.usage.record({
      agentId: "agent-a",
      sessionId: "sess-1",
      turnId: "turn-1",
      provider: "codex",
      model: "gpt-6-sol",
      counterId: "c1",
      baseline: false,
      occurredAt: "2026-12-20T10:00:00.000Z",
      reportedCost: 0.85,
      tokens: { uncachedInput: 600, cachedInput: 0, cacheCreation: 0, output: 250 },
    });

    const warningStatus = db.budgets.evaluateScope("agent-a", now, "UTC");
    expect(warningStatus.paused).toBe(false);
    expect(warningStatus.spend.dailyTokens).toBe(850);
    expect(warningStatus.spend.dailyCostUsd).toBe(0.85);
    expect(warningStatus.warnings.some((w) => w.metric === "dailyTokens" && !w.exceeded)).toBe(true);
    expect(warningStatus.warnings.some((w) => w.metric === "dailyCostUsd" && !w.exceeded)).toBe(true);
    expect(db.budgets.canStartAgentWork("agent-a", now, "UTC").allowed).toBe(true);

    db.usage.record({
      agentId: "agent-a",
      sessionId: "sess-1",
      turnId: "turn-2",
      provider: "codex",
      model: "gpt-6-sol",
      counterId: "c2",
      baseline: false,
      occurredAt: "2026-12-20T11:00:00.000Z",
      reportedCost: 0.25,
      tokens: { uncachedInput: 100, cachedInput: 0, cacheCreation: 0, output: 100 },
    });

    const pausedStatus = db.budgets.evaluateScope("agent-a", now, "UTC");
    expect(pausedStatus.paused).toBe(true);
    expect(pausedStatus.policy.pauseReason).toBe("dailyTokens");
    expect(db.budgets.canStartAgentWork("agent-a", now, "UTC").allowed).toBe(false);
    expect(db.budgets.canRunProactiveReview("agent-a", now, "UTC")).toBe(false);

    const resumed = db.budgets.resumeScope("agent-a", now, "UTC");
    expect(resumed.paused).toBe(false);
    expect(db.budgets.canStartAgentWork("agent-a", now, "UTC").allowed).toBe(true);

    db.budgets.recordProactiveReview("agent-a", now, "UTC");
    db.budgets.recordProactiveReview("agent-a", now, "UTC");
    expect(db.budgets.canRunProactiveReview("agent-a", now, "UTC")).toBe(false);

    const nextDay = new Date("2026-12-21T01:00:00.000Z");
    expect(db.budgets.canRunProactiveReview("agent-a", nextDay, "UTC")).toBe(true);
      } finally {
        db.close();
      }
    },
    30_000,
  );
});
