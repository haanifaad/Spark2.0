// @vitest-environment node

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { SWARM_TEAM_PRESETS } from "../channels/swarm-presets";
import { runCauseEffect } from "../effect-boundary";
import { classifyEmailBatch } from "../email/email-triage";
import { GuardrailStore } from "../guardrails/guardrail-store";
import { KnowledgeService } from "../knowledge/knowledge-service";
import { OpenBotDatabase } from "../openbot-database";
import { buildRecipeBundle, previewRecipeBundle } from "../recipes/recipe-bundle";
import { ModelRouterService } from "../router/model-router";

const dirs: string[] = [];
const dbs: OpenBotDatabase[] = [];

afterEach(() => {
  while (dbs.length) dbs.pop()?.close();
  while (dirs.length) rmSync(dirs.pop() ?? "", { recursive: true, force: true });
});

async function makeDb() {
  const dir = mkdtempSync(join(tmpdir(), "spark-features-"));
  dirs.push(dir);
  const database = new OpenBotDatabase(dir);
  dbs.push(database);
  await runCauseEffect(database.initialize());
  return database.connection;
}

describe("Wave 3 SPARK Features (Guardrails, Router, Knowledge FTS5, Recipes, Swarm, Email Triage)", () => {
  it("persists agent guardrail profiles and per-turn action audit trails with secret redaction", async () => {
    const db = await makeDb();
    const store = new GuardrailStore(db);

    expect(store.getProfile("agent-1").profile).toBe("workspace-safe");
    const updated = store.setProfile({ agentId: "agent-1", profile: "read-only", maxCommandsPerTurn: 3 });
    expect(updated.profile).toBe("read-only");
    expect(updated.allowNetwork).toBe(false);
    expect(store.isWriteActionAllowed("agent-1")).toBe(false);

    const fakeStripeKey = ["sk_live_", "secret12345678901234567890"].join("");
    store.recordAction({
      agentId: "agent-1",
      threadId: "thread-1",
      turnId: "turn-1",
      toolName: "openbot.search_knowledge",
      category: "knowledge",
      targetSummary: `query=${fakeStripeKey}`,
      status: "completed",
      durationMs: 14,
    });
    const audits = store.listTurnAudits("agent-1", "turn-1");
    expect(audits).toHaveLength(1);
    expect(audits[0]?.toolName).toBe("openbot.search_knowledge");
    expect(audits[0]?.targetSummary).not.toContain(fakeStripeKey);
  });

  it("classifies prompts across fast/coding/deep-reasoning tiers and tracks 429 failovers", async () => {
    const db = await makeDb();
    const router = new ModelRouterService(db);

    router.setPolicy({
      enabled: true,
      fastModel: "gemini-3.5-flash-lite",
      codingModel: "gpt-5.4",
      reasoningModel: "claude-opus-4-6",
      preferFallbackOn429: true,
      monthlySpendAlertUsd: 50,
    });

    expect(router.classifyPrompt("Summarize this changelog in 3 bullets").tier).toBe("fast");
    expect(router.classifyPrompt("Refactor the SQLite migration function in TypeScript").tier).toBe("coding");
    expect(router.classifyPrompt("Perform a full security audit and architecture trade-off review").tier).toBe("deep-reasoning");

    router.recordFailover({
      agentId: "agent-1",
      fromProvider: "openai",
      fromModel: "gpt-5.4",
      toProvider: "anthropic",
      toModel: "claude-sonnet-4-6",
      reason: "rate_limit",
    });
    expect(router.listFailovers()).toHaveLength(1);
  });

  it("chunks documents into SQLite FTS5 collections, attaches to agents, and searches relevant snippets", async () => {
    const db = await makeDb();
    const knowledge = new KnowledgeService(db);

    const col = knowledge.createCollection({ name: "Engineering Runbooks", description: "Deploy & auth specs" });
    const doc = knowledge.addDocument({
      collectionId: col.id,
      title: "OAuth PKCE Flow",
      content:
        "All public desktop and mobile clients use S256 PKCE challenges during loopback sign-in.\n\n" +
        "Refresh tokens are rotated on every grant exchange and bound to the installation key.",
    });
    expect(doc.chunkCount).toBeGreaterThanOrEqual(1);

    knowledge.attachCollectionToAgent("agent-rag", col.id, true);
    expect(knowledge.listAgentCollections("agent-rag")).toEqual([col.id]);

    const hits = knowledge.search({ agentId: "agent-rag", query: "PKCE loopback", limit: 5 });
    expect(hits.length).toBeGreaterThanOrEqual(1);
    expect(hits[0]?.documentTitle).toBe("OAuth PKCE Flow");

    const unattachedCol = knowledge.createCollection({ name: "Private Finance", description: "Secret" });
    knowledge.addDocument({
      collectionId: unattachedCol.id,
      title: "Payroll Secret",
      content: "Confidential PKCE loopback finance ledger entry.",
    });
    const crossTenant = knowledge.search({ agentId: "agent-rag", collectionId: unattachedCol.id, query: "Confidential", limit: 5 });
    expect(crossTenant).toEqual([]);

    knowledge.removeDocument(doc.id);
    expect(knowledge.listDocuments(col.id)).toEqual([]);
  });

  it("builds redacted .sparkrecipe bundles, previews them, exposes Swarm presets, and triages email", () => {
    const bundle = buildRecipeBundle(
      {
        getAgent: () => ({
          id: "a1",
          name: "Ops Lead",
          title: "SRE Helper",
          description: "Handles token sk_live_abc12345678901234567890 cleanly",
          notifications: true,
          provider: "codex",
          model: "gpt-5.4",
          reasoningEffort: "medium",
          threadId: "t1",
          workspacePath: "/tmp/ws",
          preview: "",
          updatedAt: null,
          avatarSeed: "ops",
          avatarHue: null,
          avatarUrl: null,
        }),
        getGuardrail: () => ({
          agentId: "a1",
          profile: "workspace-safe",
          maxCommandsPerTurn: 10,
          allowNetwork: true,
          updatedAt: "",
        }),
      },
      { agentId: "a1" },
    );
    expect(bundle.agent.description).not.toContain("sk_live_abc12345678901234567890");
    const preview = previewRecipeBundle(JSON.stringify(bundle));
    expect(preview.valid).toBe(true);
    expect(SWARM_TEAM_PRESETS.length).toBeGreaterThanOrEqual(3);

    const triaged = classifyEmailBatch([
      {
        id: "e1",
        subject: "URGENT: Invoice payment overdue on Acme account",
        fromName: "Jane Doe",
        fromEmail: "jane@acme.io",
        snippet: "Can you confirm payment status asap?",
      },
    ]);
    expect(triaged[0]?.label).toBe("urgent");
    expect(triaged[0]?.crmSuggestion?.company).toBe("Acme");
  });
});
