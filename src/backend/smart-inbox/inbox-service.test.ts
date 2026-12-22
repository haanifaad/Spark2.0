// @vitest-environment node

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AgentSummary } from "@spark/contracts/ipc";
import { afterEach, describe, expect, it } from "vitest";
import { runCauseEffect } from "../effect-boundary";
import { AssistanceStore, initialAssistance } from "../follow-ups/assistance-store";
import { FollowUpStore, initialState } from "../follow-ups/store";
import { OpenBotDatabase } from "../openbot-database";
import { SmartInboxService } from "./inbox-service";

const dirs: string[] = [];
const dbs: OpenBotDatabase[] = [];

afterEach(() => {
  while (dbs.length) dbs.pop()?.close();
  while (dirs.length) rmSync(dirs.pop() ?? "", { recursive: true, force: true });
});

async function setupInbox() {
  const dir = mkdtempSync(join(tmpdir(), "openbot-smart-inbox-"));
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
  database.replaceAgents("seed-agent", [agent], "agent.created");
  return { database, followUps: new FollowUpStore(database), assistance: new AssistanceStore(database) };
}

describe("SmartInboxService (Plan 025)", () => {
  it("aggregates follow-ups, offers, and routine results with strict per-member privacy", async () => {
    const { database, followUps, assistance } = await setupInbox();
    const now = Date.parse("2026-12-21T08:00:00.000Z");
    const nowIso = new Date(now).toISOString();
    const baseState = initialState("UTC");

    followUps.write(
      "member-a",
      {
        ...baseState,
        revision: 1,
        settings: { ...baseState.settings, enabled: true },
        items: [
          {
            item: {
              id: "fu-1",
              agentId: "agent-1",
              topic: "commitment",
              source: "chat",
              messageId: "m-1",
              title: "Submit report",
              reason: "Due soon",
              evidence: "Report is due in 1 hour",
              draft: null,
              dueAt: new Date(now + 3600_000).toISOString(),
              snoozedUntil: null,
              state: "open",
              pinned: false,
              updatedAt: new Date(now - 60_000).toISOString(),
              sourceAt: new Date(now - 60_000).toISOString(),
            },
            mail: null,
            notified: false,
            edited: false,
            verifyAt: null,
          },
        ],
      },
      null,
    );

    const assist = initialAssistance(now);
    assistance.write("member-a", {
      ...assist,
      settings: { ...assist.settings, agentId: "agent-1", selection: "codex:gpt-5.4" },
      offers: [
        {
          id: "off-1",
          kind: "conflict",
          topic: "commitment",
          version: 1,
          message: "Train arrives 30m after meeting",
          draft: "Can we move to 11:00?",
          expiresAt: new Date(now + 86_400_000).toISOString(),
          laterUntil: null,
          sources: [{ messageId: "m-2", at: nowIso, evidence: "Train 10:30", hash: "h1" }],
          plan: null,
          mail: null,
          notifiedAt: null,
          verifyAt: null,
          unavailable: false,
          answered: false,
        },
      ],
    });

    database.connection
      .prepare(
        `INSERT INTO projection_agent_routines
           (routine_id, agent_id, name, instruction, active, timezone, created_at, updated_at, last_event_sequence)
         VALUES ('routine-1', 'agent-1', 'Daily Digest', 'Summarize updates', 1, 'UTC', ?, ?, 1)`,
      )
      .run(nowIso, nowIso);
    database.connection
      .prepare(
        `INSERT INTO projection_routine_runs
           (run_id, routine_id, agent_id, trigger_id, run_kind, scheduled_for, routine_name, instruction,
            delivery_id, status, error, created_at, updated_at, last_event_sequence)
         VALUES ('run-1', 'routine-1', 'agent-1', NULL, 'scheduled', ?, 'Daily Digest', 'Summarize updates',
                 NULL, 'succeeded', NULL, ?, ?, 2)`,
      )
      .run(nowIso, nowIso, nowIso);
    database.connection
      .prepare(
        `INSERT INTO routine_result_deliveries
           (run_id, routine_id, agent_id, connection_id, platform, connection_name, place_id, place_name,
            text, status, reason, attempts, next_attempt_at, expires_at, created_at, updated_at, sent_at)
         VALUES ('run-1', 'routine-1', 'agent-1', 'conn-1', 'slack', 'Workspace', 'C123', '#ops',
                 'Summary ready', 'failed', 'timeout', 2, NULL, ?, ?, ?, NULL)`,
      )
      .run(new Date(now + 86_400_000).toISOString(), new Date(now - 30_000).toISOString(), new Date(now - 30_000).toISOString());

    const inboxA = new SmartInboxService(database, {
      canAccessAgent: (_m, agentId) => agentId === "agent-1",
    });
    const snapA = inboxA.list("member-a", {}, now);
    expect(snapA.items).toHaveLength(3);
    expect(snapA.unreadCount).toBe(3);
    expect(snapA.urgentCount).toBe(3);

    const snapB = inboxA.list("member-b", {}, now);
    expect(snapB.items.map((item) => item.sourceType)).toEqual(["routine-result"]);

    const restricted = new SmartInboxService(database, {
      canAccessAgent: () => false,
    });
    expect(restricted.list("member-a", {}, now).items).toEqual([]);
  });

  it("supports non-destructive dismiss, restore, and snooze wake-up", async () => {
    const { database, followUps } = await setupInbox();
    const now = Date.parse("2026-12-21T08:00:00.000Z");
    const baseState = initialState("UTC");
    followUps.write(
      "member-a",
      {
        ...baseState,
        revision: 1,
        settings: { ...baseState.settings, enabled: true },
        items: [
          {
            item: {
              id: "fu-1",
              agentId: "agent-1",
              topic: "waiting",
              source: "chat",
              messageId: "m-1",
              title: "Check approval",
              reason: "Waiting on Q-184",
              evidence: "Waiting on Q-184",
              draft: null,
              dueAt: null,
              snoozedUntil: null,
              state: "open",
              pinned: false,
              updatedAt: new Date(now).toISOString(),
              sourceAt: new Date(now).toISOString(),
            },
            mail: null,
            notified: false,
            edited: false,
            verifyAt: null,
          },
        ],
      },
      null,
    );

    const inbox = new SmartInboxService(database, { canAccessAgent: () => true });

    inbox.triage("member-a", "follow-up", "fu-1", "snooze", {
      now: new Date(now).toISOString(),
      snoozedUntil: new Date(now + 3600_000).toISOString(),
    });
    const snoozed = inbox.list("member-a", {}, now + 1000);
    expect(snoozed.items[0]?.priority).toBe("snoozed");
    expect(snoozed.unreadCount).toBe(0);

    const woken = inbox.list("member-a", {}, now + 3600_001);
    expect(woken.items[0]?.priority).toBe("review");

    inbox.triage("member-a", "follow-up", "fu-1", "dismiss", { now: new Date(now + 3600_001).toISOString() });
    expect(inbox.list("member-a", {}, now + 3600_002).items).toEqual([]);
    expect(followUps.read("member-a")?.items).toHaveLength(1);

    inbox.triage("member-a", "follow-up", "fu-1", "restore");
    expect(inbox.list("member-a", {}, now + 3600_003).items).toHaveLength(1);
  });
});
