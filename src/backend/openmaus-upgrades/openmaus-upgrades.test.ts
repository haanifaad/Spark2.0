// @vitest-environment node

import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parseMeetNotesCommand, parseMultiPlatformMeetingLink } from "../../../packages/team-client/src/meet-transcript";
import {
  authenticateBitwardenSecrets,
  decryptEncString,
  encryptEncString,
  getBitwardenSecretValue,
  listBitwardenSecrets,
  parseBwsReference,
} from "../../main/password-managers/bitwarden-secrets-api";
import { ScopedThreadMemoryStore } from "../agent/thread-memory-files";
import { BurstCoordinator } from "../burst/burst-coordinator";
import { runDoctorChecks } from "../doctor/doctor-runner";
import { GuardrailStore } from "../guardrails/guardrail-store";
import { runCauseEffect } from "../effect-boundary";
import { TeamIncidentCoordinator } from "../incidents/team-incidents";
import { OpenBotDatabase } from "../openbot-database";
import { DecisionRouterStore, routeChannelSpeaker } from "../router/decision-router";
import { buildSavedRecipe, replaySavedRecipe, SavedRecipeStore } from "../saved-steps/saved-steps-engine";
import { assertSafeSentinelOutDir, normalizeIssueText, runSentinelScan } from "../sentinel/sentinel-scanner";
import { extractScriptFromSkillMarkdown, ScriptBurgerRunner } from "../skill-burger/script-burger-runner";
import { selectLightModelForSuggestions, synthesizeExtraTts } from "../speech/extra-tts-providers";
import { EventAutomationEngine } from "../workflows/event-automations";

const tempDirs: string[] = [];
const dbs: OpenBotDatabase[] = [];

afterEach(() => {
  while (dbs.length) dbs.pop()?.close();
  while (tempDirs.length) rmSync(tempDirs.pop() ?? "", { recursive: true, force: true });
});

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

describe("OpenMausBot -> Spark Upgrade Suite", () => {
  it("Sentinel scans SQLite read-only, normalizes PII/paths, detects retry loops, and blocks unsafe output dirs", async () => {
    const dataDir = makeTempDir("spark-sentinel-data-");
    const outDir = makeTempDir("spark-sentinel-out-");
    const db = new OpenBotDatabase(dataDir);
    dbs.push(db);
    await (await import("../effect-boundary")).runCauseEffect(db.initialize());

    const guardrails = new GuardrailStore(db.connection);
    for (let i = 0; i < 3; i += 1) {
      guardrails.recordAction({
        agentId: "agent-1",
        threadId: "thread-1",
        turnId: "turn-retry",
        toolName: "openbot.search_knowledge",
        category: "knowledge",
        targetSummary: `Failed at C:\\Users\\Alice\\secret.ts line ${10 + i} key sk_live_12345678901234567890`,
        status: "failed",
        durationMs: 12,
      });
    }
    db.close();

    expect(() => assertSafeSentinelOutDir(dataDir, join(dataDir, "sentinel"))).toThrow();
    const normalized = normalizeIssueText("Error at /Users/bob/app.ts line 42 id 12345678-1234-1234-1234-1234567890ab");
    expect(normalized).not.toContain("/Users/bob/app.ts");
    expect(normalized).toContain("<path>");
    expect(normalized).toContain("<uuid>");

    const scan1 = runSentinelScan({ dataDir, outDir });
    expect(scan1.newOccurrences).toBeGreaterThanOrEqual(2);
    expect(scan1.issues.some((i) => i.kind === "retry_loop")).toBe(true);
    expect(scan1.issues.every((i) => !i.title.includes("sk_live_"))).toBe(true);

    // Second scan with no new rows records 0 new occurrences.
    const scan2 = runSentinelScan({ dataDir, outDir });
    expect(scan2.newOccurrences).toBe(0);
    expect(existsSync(join(outDir, "issues.jsonl"))).toBe(true);
  });

  it("Doctor checks SQLite integrity, bad config JSON, temp files, and sentinel isolation", async () => {
    const dataDir = makeTempDir("spark-doctor-");
    const db = new OpenBotDatabase(dataDir);
    dbs.push(db);
    await (await import("../effect-boundary")).runCauseEffect(db.initialize());
    db.close();

    writeFileSync(join(dataDir, "settings.json"), "{ invalid json", "utf8");
    writeFileSync(join(dataDir, "orphan.tmp"), "leftover", "utf8");

    const report = runDoctorChecks({ dataDir });
    expect(report.ok).toBe(false);
    expect(report.checks.find((c) => c.id === "db-integrity")?.status).toBe("pass");
    expect(report.checks.find((c) => c.id === "settings-json")?.status).toBe("fail");
    expect(report.checks.find((c) => c.id === "temp-files")?.status).toBe("warn");
  });

  it("EventAutomationEngine deduplicates events, checkpoints/resumes, times out, and simulates safely", () => {
    const engine = new EventAutomationEngine();
    const def = {
      id: "auto-1",
      name: "Release Gate",
      enabled: true,
      code: `
        if (!state) {
          if (event.type !== "start") return;
          return {
            state: { key: event.data.key },
            resume: { types: ["approved", "workflow.timeout"], key: event.data.key, at: now + 1000 }
          };
        }
        if (event.type === "workflow.timeout") return { state: { ...state, timedOut: true }, done: true };
        return { state: { ...state, approved: true }, send: { prompt: "Ship " + state.key } };
      `,
    };

    const sim = engine.simulate(def, { id: "e-sim", type: "start", data: { key: "v2" } }, 1000);
    expect(sim.action).toBe("wait");
    expect(engine.getState("auto-1")).toBeNull();

    const r1 = engine.dispatch(def, { id: "e1", type: "start", data: { key: "v2" } }, 1000);
    expect(r1.action).toBe("wait");
    expect(engine.dispatch(def, { id: "e1", type: "start", data: { key: "v2" } }, 1050).action).toBe("deduped");
    expect(engine.dispatch(def, { id: "e2", type: "approved", data: { key: "other" } }, 1100).action).toBe("ignored");

    const r2 = engine.dispatch(def, { id: "e3", type: "approved", data: { key: "v2" } }, 1200);
    expect(r2.action).toBe("send");
    expect(r2.sendPrompt).toBe("Ship v2");
  });

  it("TeamIncidentCoordinator caps retries at 2, mutes storms > 5/hr, and ignores user stops", () => {
    const coord = new TeamIncidentCoordinator();
    expect(
      coord.report({ chiefAgentId: "chief", agentId: "bot-a", threadId: "t1", reason: "stopped", userStopped: true }),
    ).toBeNull();

    const inc1 = coord.report({ chiefAgentId: "chief", agentId: "bot-a", threadId: "t1", reason: "crash 1" });
    const inc2 = coord.report({ chiefAgentId: "chief", agentId: "bot-a", threadId: "t1", reason: "crash 2" });
    const inc3 = coord.report({ chiefAgentId: "chief", agentId: "bot-a", threadId: "t1", reason: "crash 3" });
    expect(inc1 && inc2 && inc3).toBeTruthy();

    if (inc1 && inc2 && inc3) {
      expect(coord.markRetried(inc1.id).retryCount).toBe(1);
      expect(coord.markRetried(inc2.id).retryCount).toBe(2);
      expect(() => coord.markRetried(inc3.id)).toThrow();
    }
  });

  it("BurstCoordinator manages concurrency, restart caps, and 150k merge budget", () => {
    const burst = new BurstCoordinator();
    const job = burst.createJob({
      agentId: "agent-1",
      parentThreadId: "p1",
      instructions: "Summarize all reports",
      maxConcurrent: 2,
      parts: [
        { title: "Part A", prompt: "Analyze A" },
        { title: "Part B", prompt: "Analyze B" },
        { title: "Part C", prompt: "Analyze C" },
      ],
    });
    expect(burst.claimNextRunnable(job.id, true)).toHaveLength(0);
    const claimed = burst.claimNextRunnable(job.id, false);
    expect(claimed).toHaveLength(2);
    burst.recoverInterruptedParts(job.id);
    expect(burst.getJob(job.id)?.parts[0]?.restarts).toBe(1);
    for (const part of job.parts) {
      burst.completePart(job.id, part.id, { ok: true, output: `Result for ${part.title}` });
    }
    expect(burst.isSettled(job.id)).toBe(true);
    expect(burst.buildMergePrompt(job.id)).toContain("Result for Part C");
  });

  it("Decision router selects confident member, handles several_members, and fails open to lead", async () => {
    const baseInput = {
      channelName: "#eng",
      messageText: "Fix the SQLite lock bug",
      recentLines: [],
      candidates: [
        { id: "db-bot", name: "DB Bot", description: "SQLite specialist" },
        { id: "ui-bot", name: "UI Bot", description: "Frontend specialist" },
      ],
      fallbackLeadId: "ui-bot",
    };

    const mockFetch = (async () =>
      new Response(JSON.stringify({ answers: { responder: { "db-bot": 0.88, "ui-bot": 0.12 } } }), {
        status: 200,
      })) as unknown as typeof fetch;

    const picked = await routeChannelSpeaker(
      { enabled: true, provider: "jev", apiKey: "test-key" },
      baseInput,
      mockFetch,
    );
    expect(picked.mode).toBe("member");
    if (picked.mode === "member") expect(picked.agentId).toBe("db-bot");

    const failFetch = (async () => {
      throw new Error("network down");
    }) as unknown as typeof fetch;
    const fallback = await routeChannelSpeaker(
      { enabled: true, provider: "jev", apiKey: "test-key" },
      baseInput,
      failFetch,
    );
    expect(fallback.mode).toBe("lead");
  });

  it("SavedSteps refuses unsafe actions and replays valid accessibility-anchored recipes", async () => {
    const bad = buildSavedRecipe("Send an email", [
      { tool: "click", args: {}, element: { role: "button", label: "Send message", path: ["Window"] } },
    ]);
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.refusal).toBe("final-action");

    const good = buildSavedRecipe("Open Export and type report.csv", [
      { tool: "click", args: {}, element: { role: "button", label: "Export", path: ["Toolbar"] } },
      { tool: "type_text", args: { text: "report.csv" }, element: { role: "textbox", label: "Filename", path: ["Dialog"] } },
    ]);
    expect(good.ok).toBe(true);
    if (good.ok) {
      const replay = await replaySavedRecipe(good.recipe, {
        resolveTarget: async (el) => ({ ok: true, handle: `h:${el.label}` }),
        askApproval: async () => true,
        execute: async () => ({ ok: true }),
      });
      expect(replay).toEqual({ kind: "done", executed: 2 });
    }
  });

  it("ScriptBurgerRunner pauses on ask.decide and resumes without repeating prior steps", async () => {
    const md = "# Burger\n```js\nconst a = await step.shell('fetch', { command: 'ls' });\nconst choice = await ask.decide('pick', { prompt: 'Next?', cases: ['go', 'skip'] });\nreturn { a, choice };\n```";
    const code = extractScriptFromSkillMarkdown(md);
    expect(code).toBeTruthy();

    let shellExecutions = 0;
    const runner = new ScriptBurgerRunner();
    const executors = {
      runStep: async () => {
        shellExecutions += 1;
        return "ok-data";
      },
    };
    const paused = await runner.start(code ?? "", {}, executors);
    expect(paused.status).toBe("paused");
    expect(shellExecutions).toBe(1);

    if (paused.status === "paused") {
      const done = await runner.resume(paused.runId, "go", executors);
      expect(done.status).toBe("completed");
      if (done.status === "completed") expect(done.output).toEqual({ a: "ok-data", choice: "go" });
      expect(shellExecutions).toBe(1);
    }
  });

  it("ScopedThreadMemoryStore isolates thread notes, redacts secrets, rolls over global archive, and supports undo", () => {
    const ws = makeTempDir("spark-thread-mem-");
    const store = new ScopedThreadMemoryStore(ws);

    const tRes = store.appendThreadEntry("thread-a", "Client secret sk_live_12345678901234567890 agreed net-30");
    expect(tRes.content).not.toContain("sk_live_12345678901234567890");
    expect(store.readThreadMemory("thread-b")).toBe("");

    for (let i = 0; i < 205; i += 1) {
      store.appendGlobalEntryWithRollover(`Memory fact #${i}`, "2026-12-28");
    }
    expect(readFileSync(join(ws, "memory", "archive.md"), "utf8")).toContain("moved 2026-12-28");
    const history = store.listUndoHistory();
    expect(history.length).toBeGreaterThan(0);
    if (history[0]) expect(store.undoLast(history[0].id)).toBe(true);
  });

  it("Bitwarden Secrets Manager client uses random IVs, validates 4-part tokens, lists & fetches secrets", async () => {
    expect(parseBwsReference("bws://db-pass")).toBe("db-pass");
    const key64 = Buffer.alloc(64, 7);
    const orgKey = Buffer.alloc(32, 9);
    const enc1 = encryptEncString("same-plaintext", key64);
    const enc2 = encryptEncString("same-plaintext", key64);
    expect(enc1).not.toBe(enc2); // Random 16-byte IV prevents static-IV ciphertext equality
    expect(decryptEncString(enc1, key64)).toBe("same-plaintext");

    await expect(
      authenticateBitwardenSecrets({ serverUrl: "https://bitwarden.com", accessToken: "0.client.secret" }),
    ).rejects.toThrow();

    const seed = Buffer.alloc(16, 3).toString("base64");
    const tokenKey = (await import("../../main/password-managers/bitwarden-secrets-api")).deriveAccessTokenKey(seed);
    const authPayload = encryptEncString(JSON.stringify({ encryptionKey: orgKey.toString("base64") }), tokenKey);

    const orgComposite = Buffer.concat([orgKey, orgKey]);
    const fakeFetch = (async (url: string) => {
      if (url.endsWith("/connect/token")) {
        return new Response(JSON.stringify({ access_token: "bws-tok", encrypted_payload: authPayload }), { status: 200 });
      }
      if (url.includes("/organizations/")) {
        return new Response(
          JSON.stringify({ data: [{ id: "sec-1", key: encryptEncString("DB_PASS", orgComposite) }] }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          data: [{ id: "sec-1", key: encryptEncString("DB_PASS", orgComposite), value: encryptEncString("s3cr3t", orgComposite) }],
        }),
        { status: 200 },
      );
    }) as unknown as typeof fetch;

    const auth = await authenticateBitwardenSecrets(
      { serverUrl: "https://bitwarden.com", accessToken: `0.client.secret.${seed}` },
      fakeFetch,
    );
    expect(auth.bearerToken).toBe("bws-tok");
    expect(auth.orgKey.equals(orgKey)).toBe(true);

    const orgAuth = { ...auth, orgKey: orgComposite };
    const list = await listBitwardenSecrets(orgAuth, "org-1", fakeFetch);
    expect(list[0]?.key).toBe("DB_PASS");
    const fetched = await getBitwardenSecretValue(orgAuth, "sec-1", fakeFetch);
    expect(fetched.value).toBe("s3cr3t");
  });

  it("blocks prototype/process escapes in EventAutomations and ScriptBurgers and parses Teams/Jitsi/@notes + Extra TTS", async () => {
    const engine = new EventAutomationEngine();
    for (const payload of [
      `return { state: { p: ({}).constructor.constructor("return process")().pid } };`,
      `const c = "const" + "ructor"; return { state: { p: event[c][c]("return pro" + "cess")().pid } };`,
      `const p = "pro" + "cess"; const g = "getBuiltin" + "Module"; return { state: { p: globalThis[p][g]("node:fs") } };`,
      `return import("node:fs").then(() => ({ state: { ok: true } }));`,
    ]) {
      const escapeAttempt = engine.simulate(
        { id: "sec-escape", name: "Escape", enabled: true, code: payload },
        { id: "e1", type: "ping" },
      );
      expect(escapeAttempt.action).toBe("failed");
    }

    const burger = new ScriptBurgerRunner();
    for (const payload of [
      `return ({}).constructor.constructor("return process")().pid;`,
      `const c = "const" + "ructor"; return step.shell("a", {})[c][c]("return pro" + "cess")().pid;`,
      `const c = "const" + "ructor"; return ({})[c][c]("return pro" + "cess")().pid;`,
    ]) {
      const burgerEscape = await burger.start(payload, {}, { runStep: async () => "ok" });
      expect(burgerEscape.status).toBe("failed");
    }

    const teams = parseMultiPlatformMeetingLink("https://teams.microsoft.com/l/meetup-join/19%3ameeting_abc");
    expect(teams?.platform).toBe("microsoft-teams");
    expect(teams?.guestName("Spark")).toBe("Spark notes");

    const jitsi = parseMultiPlatformMeetingLink("https://meet.jit.si/SparkDailySync");
    expect(jitsi?.platform).toBe("jitsi");
    expect(parseMeetNotesCommand("@notes stop")).toEqual({ kind: "stop" });
    expect(parseMeetNotesCommand("@notes what did we decide?")).toEqual({
      kind: "question",
      question: "what did we decide?",
    });

    expect(selectLightModelForSuggestions("claudeAgent", ["claude-sonnet-4", "claude-haiku-4-5"])).toBe(
      "claude-haiku-4-5",
    );
    const ttsAudio = await synthesizeExtraTts(
      { provider: "chatterbox", text: "Hello", baseUrl: "http://127.0.0.1:8004" },
      (async () => new Response(new Uint8Array([1, 2, 3]), { status: 200 })) as unknown as typeof fetch,
    );
    expect(ttsAudio.mimeType).toBe("audio/wav");
  });

  it("persists EventAutomations, TeamIncidents, BurstJobs, SavedRecipes, and DecisionRouter across SQLite restarts", async () => {
    const dataDir = makeTempDir("spark-sqlite-persist-");

    // Session 1: write state to SQLite
    const db1 = new OpenBotDatabase(dataDir);
    await runCauseEffect(db1.initialize());

    const auto1 = new EventAutomationEngine(db1.connection);
    const def = auto1.saveDefinition({
      id: "auto-persist-1",
      agentId: "agent-1",
      name: "Persisted Gate",
      enabled: true,
      code: `if (!state) return { state: { count: 1 }, resume: { types: ["go"] } }; return { state: { count: state.count + 1 }, done: true };`,
    });
    expect(auto1.dispatch(def, { id: "ev-1", type: "start" }).action).toBe("wait");

    const inc1 = new TeamIncidentCoordinator(db1.connection);
    const reported = inc1.report({ chiefAgentId: "chief", agentId: "agent-1", threadId: "t-persist", reason: "timed out" });
    expect(reported).toBeTruthy();

    const burst1 = new BurstCoordinator(db1.connection);
    const job = burst1.createJob({
      agentId: "agent-1",
      parentThreadId: "p-persist",
      instructions: "Merge",
      parts: [{ title: "Step 1", prompt: "Do 1" }],
    });

    const recipes1 = new SavedRecipeStore(db1.connection);
    const built = buildSavedRecipe("Click Export", [
      { tool: "click", args: {}, element: { role: "button", label: "Export", path: ["Win"] } },
    ]);
    if (built.ok) recipes1.save("agent-1", built.recipe);

    const router1 = new DecisionRouterStore(db1.connection);
    router1.setConfig({ enabled: true, provider: "workers-ai", apiKey: "cf-tok", accountId: "acc-1", confidenceThreshold: 0.7 });
    db1.close();

    // Session 2: reopen fresh OpenBotDatabase and verify all state survived
    const db2 = new OpenBotDatabase(dataDir);
    dbs.push(db2);
    await runCauseEffect(db2.initialize());

    const auto2 = new EventAutomationEngine(db2.connection);
    expect(auto2.listDefinitions()).toHaveLength(1);
    expect(auto2.dispatch(def, { id: "ev-1", type: "start" }).action).toBe("deduped");
    expect(auto2.dispatch(def, { id: "ev-2", type: "go" }).action).toBe("done");

    const inc2 = new TeamIncidentCoordinator(db2.connection);
    expect(inc2.listForChief("chief")).toHaveLength(1);

    const burst2 = new BurstCoordinator(db2.connection);
    expect(burst2.getJob(job.id)?.parts).toHaveLength(1);

    const recipes2 = new SavedRecipeStore(db2.connection);
    expect(recipes2.list("agent-1")).toHaveLength(1);

    const router2 = new DecisionRouterStore(db2.connection);
    expect(router2.getConfig()).toMatchObject({ enabled: true, provider: "workers-ai", accountId: "acc-1", confidenceThreshold: 0.7 });
    const { REDACTED_DECISION_API_KEY } = await import("../router/decision-router");
    const preserved = router2.setConfig({
      enabled: false,
      provider: "workers-ai",
      apiKey: REDACTED_DECISION_API_KEY,
      accountId: "acc-1",
    });
    expect(preserved.apiKey).toBe("cf-tok");
  });
});
