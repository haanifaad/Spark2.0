import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { DEFAULT_BOSS_BOT_RESOURCE_LIMITS } from "@spark/contracts/ipc-boss-bot";
import { afterEach, describe, expect, it } from "vitest";
import { migration as migration0094 } from "../migrations/0094-projects-core";
import { migration as migration0095 } from "../migrations/0095-project-intelligence";
import { migration as migration0096 } from "../migrations/0096-boss-bot";
import { migration as migration0097 } from "../migrations/0097-boss-bot-chat";
import { migration as migration0100 } from "../migrations/0100-boss-bot-hardening";
import { analyzeAgentCommunications, sanitizeLessonText } from "./boss-bot-intelligence";
import { negotiateTaskAssignment } from "./boss-bot-policy";
import { BossBotService } from "./boss-bot-service";
import { ProjectIntelligenceStore } from "./project-intelligence-store";
import { ProjectStore } from "./project-store";

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function makeHarness(options?: {
  verificationPass?: boolean;
  verificationCommands?: string[];
  allowOfflineCommands?: boolean;
}) {
  const db = new DatabaseSync(":memory:");
  const now = new Date().toISOString();
  migration0094.up(db, now);
  migration0095.up(db, now);
  migration0096.up(db, now);
  migration0097.up(db, now);
  migration0100.up(db, now);
  const projects = new ProjectStore(db);
  const intel = new ProjectIntelligenceStore(db, projects);
  const bossBot = new BossBotService({
    db,
    projects,
    intel,
    allowOfflineCommands: options?.allowOfflineCommands ?? false,
    verificationDeps: {
      detectCommands: async () => options?.verificationCommands ?? [],
      inspectDiff: async () => ({ statusLines: ["M src/auth.ts"], diffText: "1 file changed" }),
      runStep: async (_cwd, command) => ({
        command,
        exitCode: options?.verificationPass === false ? 1 : 0,
        passed: options?.verificationPass !== false,
        output: options?.verificationPass === false ? "test failed" : "ok",
        durationMs: 12,
      }),
    },
  });
  return { db, projects, intel, bossBot };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe("Boss Bot — provisioning, safety, permissions, and limits", () => {
  it("idempotently provisions exactly 1 Boss Bot per Project with conservative defaults", () => {
    const repo = makeTempDir("spark-bb-");
    const { db, projects, bossBot } = makeHarness();
    const project = projects.create({ name: "AuthApp", folders: [repo], guardrailPreset: "inherit" });

    const first = bossBot.ensureForProject(project.id);
    const second = bossBot.ensureForProject(project.id);
    const third = bossBot.getDashboard(project.id).config;

    expect(first.projectId).toBe(project.id);
    expect(second.createdAt).toBe(first.createdAt);
    expect(third.name).toBe("Boss Bot");
    expect(third.badge).toBe("Master");
    expect(third.limits).toEqual(DEFAULT_BOSS_BOT_RESOURCE_LIMITS);
    expect(third.limits.maxConcurrentAgents).toBe(4);
    expect(third.limits.maxConcurrentTasks).toBe(6);
    expect(third.limits.maxSubagentsPerBot).toBe(2);
    expect(third.limits.taskTimeoutMinutes).toBe(30);
    expect(third.limits.stallDetectionMinutes).toBe(5);
    expect(third.limits.maxAutoRetries).toBe(1);
    expect(third.limits.maxParallelWorktrees).toBe(4);

    const rowCount = db.prepare("SELECT COUNT(*) AS c FROM boss_bot_configs WHERE project_id = ?").get(project.id) as { c: number };
    expect(rowCount.c).toBe(1);

    // Separate permission preset never mutates the Project default preset
    bossBot.updateConfig({ projectId: project.id, permissionPreset: "full-power" });
    expect(bossBot.getDashboard(project.id).config.permissionPreset).toBe("full-power");
    expect(projects.get(project.id)?.guardrailPreset).toBe("inherit");
  });

  it("enforces the non-overridable safety matrix even when Boss Bot is in Turbo mode", () => {
    const repo = makeTempDir("spark-bb-safe-");
    const { projects, bossBot } = makeHarness();
    const project = projects.create({ name: "SafeApp", folders: [repo] });
    bossBot.updateConfig({ projectId: project.id, permissionPreset: "full-power" });

    expect(bossBot.evaluateAction({ projectId: project.id, actionKind: "read_permitted_file" }).decision).toBe("allow");
    expect(bossBot.evaluateAction({ projectId: project.id, actionKind: "assign_task" }).decision).toBe("allow");
    expect(bossBot.evaluateAction({ projectId: project.id, actionKind: "disable_user_bot" }).decision).toBe("ask");
    expect(bossBot.evaluateAction({ projectId: project.id, actionKind: "delete_project_file" }).decision).toBe("ask");
    expect(bossBot.evaluateAction({ projectId: project.id, actionKind: "merge_worktree" }).decision).toBe("ask");
    expect(bossBot.evaluateAction({ projectId: project.id, actionKind: "change_project_permissions" }).decision).toBe("ask");
    expect(bossBot.evaluateAction({ projectId: project.id, actionKind: "access_secret_file" }).decision).toBe("deny");
    expect(
      bossBot.evaluateAction({
        projectId: project.id,
        actionKind: "read_permitted_file",
        targetPath: "repo/.env.production",
      }).decision,
    ).toBe("deny");
  });

  it("requires approval to disable a user-created bot, and allows disabling a Boss-created bot", () => {
    const repo = makeTempDir("spark-bb-bots-");
    const { projects, bossBot } = makeHarness();
    const project = projects.create({ name: "BotTeam", folders: [repo] });
    bossBot.updateConfig({ projectId: project.id, permissionPreset: "full-power", autoCreateBots: true });

    const userBot = bossBot.enrollBot({
      projectId: project.id,
      agentId: "user-1",
      name: "My Custom Coder",
      specialty: "Backend API services",
      botType: "coding",
      createdBy: "user",
      capabilities: ["backend", "api"],
      tools: ["read", "edit", "command"],
    });

    const disableUser = bossBot.setBotEnabled({ projectId: project.id, agentId: userBot.agentId, enabled: false });
    expect(disableUser.approvalRequired).not.toBeNull();
    expect(bossBot.listBots(project.id).find((b) => b.agentId === "user-1")?.enabled).toBe(true);

    // Approve disabling user-created bot
    bossBot.resolveApproval({
      projectId: project.id,
      approvalId: disableUser.approvalRequired!.id,
      decision: "approved",
    });
    expect(bossBot.listBots(project.id).find((b) => b.agentId === "user-1")?.enabled).toBe(false);

    // Boss-created specialist bot can be disabled directly
    const spec = bossBot.createSpecialistBot({
      projectId: project.id,
      name: "Security Analyst",
      specialty: "Security audits and auth hardening",
      botType: "coding",
      capabilities: ["security", "auth"],
      tools: ["read", "search", "command"],
    });
    expect(spec.reused).toBe(false);
    expect(spec.bot).not.toBeNull();
    const disableBoss = bossBot.setBotEnabled({ projectId: project.id, agentId: spec.bot!.agentId, enabled: false });
    expect(disableBoss.approvalRequired).toBeNull();
    expect(disableBoss.bot?.enabled).toBe(false);
  });
});

describe("Boss Bot — decomposition, negotiation, state machine, verification, and intelligence", () => {
  it("decomposes objectives, reuses capable bots, enforces optional subagents, and logs execution history", () => {
    const repo = makeTempDir("spark-bb-plan-");
    const { projects, bossBot } = makeHarness();
    const project = projects.create({ name: "AuthPlatform", folders: [repo] });
    bossBot.updateConfig({ projectId: project.id, permissionPreset: "inherit", autoCreateBots: true });

    // Pre-enroll a capable Backend Developer so Boss Bot reuses it instead of duplicating
    bossBot.enrollBot({
      projectId: project.id,
      agentId: "existing-be",
      name: "Existing Backend Dev",
      specialty: "Backend services and APIs",
      botType: "coding",
      createdBy: "user",
      capabilities: ["backend", "api", "typescript", "services"],
      tools: ["read", "edit", "command"],
    });

    const plan = bossBot.planObjective({
      projectId: project.id,
      objective: "Build authentication backend with database schema, security audit, and tests",
      allowSubagents: false,
    });

    expect(plan.tasks.length).toBeGreaterThanOrEqual(4);
    expect(plan.tasks.every((t) => t.allowSubagents === false)).toBe(true);
    expect(plan.run.objective).toContain("authentication");
    expect(plan.traces.length).toBeGreaterThanOrEqual(1);
    const allBots = bossBot.listBots(project.id);
    expect(allBots.some((b) => b.name === "Existing Backend Dev")).toBe(true);
  });

  it("enforces explicit task state machine and blocks unverified completion of Boss work", async () => {
    const repo = makeTempDir("spark-bb-sm-");
    const { projects, bossBot } = makeHarness({ verificationCommands: [] });
    const project = projects.create({ name: "VerifyApp", folders: [repo] });

    const task = bossBot.createTask({
      projectId: project.id,
      title: "Refactor auth helper",
      performedByBoss: true,
      acceptanceCriteria: ["Tests pass"],
    });
    const bot = bossBot.enrollBot({
      projectId: project.id,
      agentId: "worker-1",
      name: "Worker",
      specialty: "Coding",
      botType: "coding",
      tools: ["read", "edit", "command"],
    });

    // Cannot jump straight from queued -> completed
    expect(() =>
      bossBot.transitionTask({ projectId: project.id, taskId: task.id, nextState: "completed" }),
    ).toThrow(/Invalid task state transition/);

    bossBot.assignTask({ projectId: project.id, taskId: task.id, botId: bot.agentId });
    bossBot.transitionTask({ projectId: project.id, taskId: task.id, nextState: "running" });

    // Cannot bypass review from running -> completed
    expect(() =>
      bossBot.transitionTask({ projectId: project.id, taskId: task.id, nextState: "completed" }),
    ).toThrow(/Invalid task state transition/);

    // Independent verification without commands or user sign-off MUST block completion
    const blocked = await bossBot.verifyTask({ projectId: project.id, taskId: task.id });
    expect(blocked.passed).toBe(false);
    expect(blocked.task.state).toBe("retrying");
    expect(blocked.summary).toContain("cannot mark its own unverified work");

    // Re-run with explicit user sign-off -> moves to completed
    bossBot.transitionTask({ projectId: project.id, taskId: task.id, nextState: "running" });
    const approved = await bossBot.verifyTask({
      projectId: project.id,
      taskId: task.id,
      userApproved: true,
    });
    expect(approved.passed).toBe(true);
    expect(approved.task.state).toBe("completed");
  });

  it("supports negotiation rejection, recovery diagnosis, supervision alerts, pause/resume, and communication intelligence", () => {
    const repo = makeTempDir("spark-bb-intel-");
    const { projects, bossBot } = makeHarness();
    const project = projects.create({ name: "IntelApp", folders: [repo] });

    const limitedBot = bossBot.enrollBot({
      projectId: project.id,
      agentId: "research-only",
      name: "Researcher",
      specialty: "Research docs",
      botType: "research",
      tools: ["read"],
      maxCapacity: 1,
    });
    const codeTask = bossBot.createTask({
      projectId: project.id,
      title: "Migrate SQL schema",
      requiredBotType: "coding",
      requiredTools: ["edit", "command"],
    });

    expect(() =>
      bossBot.assignTask({ projectId: project.id, taskId: codeTask.id, botId: limitedBot.agentId }),
    ).toThrow(/negotiation rejected/);

    // Override succeeds for executive human control
    bossBot.assignTask({ projectId: project.id, taskId: codeTask.id, botId: limitedBot.agentId, override: true });
    bossBot.transitionTask({ projectId: project.id, taskId: codeTask.id, nextState: "running" });

    // Pause / resume executive controls
    expect(bossBot.pauseTeam(project.id).status).toBe("paused");
    expect(bossBot.store.getTask(project.id, codeTask.id)?.state).toBe("paused");
    expect(bossBot.resumeTeam(project.id).status).toBe("orchestrating");

    // Recovery intelligence diagnoses failure instead of blind retry
    const failed = bossBot.transitionTask({
      projectId: project.id,
      taskId: codeTask.id,
      nextState: "failed",
      error: "Missing tool: edit permission denied",
    });
    expect(failed.recovery?.cause).toBe("wrong_assignment");
    expect(failed.recovery?.recommendedAction).toBe("reassign");

    // Supervision surfaces failure alert
    const sup = bossBot.superviseTick(project.id);
    expect(sup.alerts.some((a) => a.kind === "failure")).toBe(true);

    // Communication intelligence detects conflict & repetition
    const insights = analyzeAgentCommunications([
      { sender: "Builder", text: "Use JWT tokens for session authentication" },
      { sender: "Reviewer", text: "Never use JWT tokens for session authentication" },
      { sender: "Planner", text: "Need schema confirmation for users table?" },
    ]);
    expect(insights.some((i) => i.kind === "conflict")).toBe(true);
    expect(insights.some((i) => i.kind === "missing_info")).toBe(true);
  });

  it("keeps cross-project learning strictly opt-in and redacts paths and secrets", () => {
    const repo = makeTempDir("spark-bb-lesson-");
    const { projects, bossBot } = makeHarness();
    const project = projects.create({ name: "PrivateApp", folders: [repo] });

    // Opt-in disabled by default
    expect(() =>
      bossBot.exportCrossProjectLesson({
        projectId: project.id,
        sourceCategory: "coding",
        title: "Migration tip",
        lesson: "Use idempotent migrations",
      }),
    ).toThrow(/opt-in/);

    bossBot.updateConfig({ projectId: project.id, allowCrossProjectLearning: true });
    const exported = bossBot.exportCrossProjectLesson({
      projectId: project.id,
      sourceCategory: "coding",
      title: "Secret hygiene",
      lesson: "Never read C:\\Users\\Haani\\secret.env or API_KEY=supersecret123",
    });
    expect(exported.lesson).not.toContain("Haani");
    expect(exported.lesson).not.toContain("supersecret123");
    expect(sanitizeLessonText("Bearer abcdefgh.123456")).not.toContain("abcdefgh");
    expect(sanitizeLessonText("Bearer abcdefgh.123456")).toMatch(/\[redacted\]|<redacted>/);
    expect(bossBot.listCrossProjectLessons(project.id)).toHaveLength(1);
  });

  it("prevents double-resolving approvals and surfaces side-effect execution errors", () => {
    const repo = makeTempDir("spark-bb-apr-");
    const { projects, bossBot } = makeHarness();
    const project = projects.create({ name: "ApprovalApp", folders: [repo] });

    const approval = bossBot.store.createApproval({
      projectId: project.id,
      actionKind: "create_bot",
      title: "Create QA bot",
      summary: "Spawn specialist",
      payloadJson: JSON.stringify({ name: "QA Bot", specialty: "Testing", botType: "coding" }),
      rationale: "Need test coverage",
    });

    const first = bossBot.resolveApproval({ projectId: project.id, approvalId: approval.id, decision: "approved" });
    expect(first.status).toBe("approved");
    expect(bossBot.store.listBots(project.id).filter((b) => b.name === "QA Bot")).toHaveLength(1);

    expect(() =>
      bossBot.resolveApproval({ projectId: project.id, approvalId: approval.id, decision: "approved" }),
    ).toThrow(/already approved/i);
    expect(bossBot.store.listBots(project.id).filter((b) => b.name === "QA Bot")).toHaveLength(1);

    const badApproval = bossBot.store.createApproval({
      projectId: project.id,
      actionKind: "create_bot",
      title: "Broken payload bot",
      summary: "Should throw on invalid JSON",
      payloadJson: "{not-json",
      rationale: "Test error propagation",
    });
    expect(() =>
      bossBot.resolveApproval({ projectId: project.id, approvalId: badApproval.id, decision: "approved" }),
    ).toThrow(/executing "create_bot" failed/i);
    expect(bossBot.store.listTraces(project.id).some((t) => t.kind === "approval.execution_failed")).toBe(true);
  });

  it("rejects task negotiation when folders are missing even if accessMode is read-write", () => {
    const repo = makeTempDir("spark-bb-folder-");
    const { projects, bossBot } = makeHarness();
    const project = projects.create({ name: "FolderApp", folders: [repo] });
    const bot = bossBot.enrollBot({
      projectId: project.id,
      agentId: "coder-1",
      name: "Coder",
      specialty: "TypeScript",
      botType: "coding",
      tools: ["read", "edit"],
    });

    const missingProject = {
      ...project,
      folders: project.folders.map((f) => ({ ...f, found: false, accessMode: "read-write" as const })),
    };
    const res = negotiateTaskAssignment({
      task: { requiredBotType: "coding", requiredCapabilities: [], requiredTools: ["edit"] },
      bot,
      limits: { ...DEFAULT_BOSS_BOT_RESOURCE_LIMITS },
      project: missingProject,
      activeBotCount: 0,
    });
    expect(res.hasProjectAccess).toBe(false);
    expect(res.accepted).toBe(false);
  });

  it("answers folder questions with real disk scan, blocks secrets, never creates dummy tasks, and handles real bots/channels", async () => {
    const repo = makeTempDir("spark-bb-real-");
    writeFileSync(join(repo, "notes.txt"), "hello world");
    writeFileSync(join(repo, ".env"), "SECRET=supersecret");

    const { projects, bossBot } = makeHarness({ allowOfflineCommands: true });
    const delegatedCalls: Array<{ agentId: string; text: string }> = [];
    const realAgents = [
      {
        id: "agent-builder",
        name: "Builder",
        description: "Codes features",
        provider: "codex",
        model: "gpt-5",
        avatarSeed: "builder",
        avatarHue: null,
        avatarColor: null,
      },
    ];
    bossBot.setRuntimeBridge({
      listRealAgents: () => realAgents,
      createRealAgent: async (input) => {
        const created = {
          id: "agent-new",
          name: input.name,
          description: input.description,
          provider: "codex",
          model: "gpt-5",
          avatarSeed: "new",
          avatarHue: null,
          avatarColor: null,
        };
        realAgents.push(created);
        return created;
      },
      listRealChannels: () => [],
      createRealChannel: async (input) => ({
        id: "ch-1",
        name: input.name,
        title: input.title ?? input.name,
        memberCount: input.memberAgentIds?.length ?? 0,
        archived: false,
      }),
      delegateToRealAgent: async (input) => {
        delegatedCalls.push({ agentId: input.agentId, text: input.text });
        return { agentId: input.agentId, agentName: "Builder", accepted: true, message: "Delivered." };
      },
    });

    const project = projects.create({ name: "Downloads", folders: [repo] });
    bossBot.updateConfig({ projectId: project.id, permissionPreset: "full-power", autoCreateBots: true });

    const scanRes = await bossBot.sendMessage({ projectId: project.id, text: "Say what in this folder" });
    expect(scanRes.bossMessage.text).toContain("notes.txt");
    expect(scanRes.bossMessage.text).not.toContain("supersecret");
    expect(scanRes.bossMessage.text).toContain("secret file(s) hidden");
    expect(bossBot.getDashboard(project.id).tasks).toHaveLength(0);

    const botRes = await bossBot.sendMessage({ projectId: project.id, text: "Create a bot called Frontend Dev" });
    expect(botRes.createdAgent?.name).toBe("Frontend Dev");

    const chRes = await bossBot.sendMessage({ projectId: project.id, text: "Create channel #dev" });
    expect(chRes.createdChannel?.name).toBe("dev");

    const delRes = await bossBot.sendMessage({ projectId: project.id, text: "Ask Builder to summarize notes.txt" });
    expect(delRes.delegatedAgentId).toBe("agent-builder");
    expect(delegatedCalls).toHaveLength(1);

    const delFileRes = await bossBot.sendMessage({ projectId: project.id, text: "Delete file notes.txt" });
    expect(delFileRes.approvalCreated?.actionKind).toBe("delete_project_file");
    expect(delFileRes.approvalCreated?.status).toBe("pending");
  });

  it("backfills pre-existing projects, returns newest chat messages, redacts extra secret shapes, and handles errors safely", async () => {
    const repo = makeTempDir("spark-bb-reg-");
    const { projects, bossBot } = makeHarness({ allowOfflineCommands: true });
    const existingA = projects.create({ name: "LegacyA", folders: [repo] });
    const existingB = projects.create({ name: "LegacyB", folders: [] });

    expect(bossBot.store.getConfig(existingA.id)).toBeNull();
    expect(bossBot.store.getConfig(existingB.id)).toBeNull();
    expect(bossBot.backfillAllProjects()).toBe(2);
    expect(bossBot.backfillAllProjects()).toBe(0);
    expect(bossBot.store.getConfig(existingA.id)?.name).toBe("Boss Bot");
    expect(bossBot.store.getConfig(existingB.id)?.name).toBe("Boss Bot");

    for (let i = 1; i <= 125; i += 1) {
      bossBot.store.addMessage({ projectId: existingA.id, role: "user", text: `msg-${i}` });
    }
    const latest = bossBot.store.listMessages(existingA.id, 120);
    expect(latest).toHaveLength(120);
    expect(latest[0]?.text).toBe("msg-6");
    expect(latest[119]?.text).toBe("msg-125");

    expect(sanitizeLessonText("AKIAIOSFODNN7EXAMPLE postgres://user:pass123@db/app")).not.toContain("pass123");
    expect(sanitizeLessonText("AKIAIOSFODNN7EXAMPLE")).not.toContain("AKIAIOSFODNN7EXAMPLE");

    bossBot.updateConfig({ projectId: existingA.id, permissionPreset: "read-only" });
    const blockedCreate = await bossBot.sendMessage({ projectId: existingA.id, text: "Create channel #dev" });
    expect(blockedCreate.createdChannel).toBeNull();
    expect(blockedCreate.bossMessage.steps[0]?.status).toBe("blocked");

    bossBot.updateConfig({ projectId: existingA.id, permissionPreset: "full-power" });
    bossBot.setRuntimeBridge({
      listRealAgents: () => [
        {
          id: "a1",
          name: "Dev",
          description: "Coder",
          provider: "codex",
          model: "gpt-5",
          avatarSeed: "dev",
          avatarHue: null,
          avatarColor: null,
        },
      ],
      createRealAgent: async () => {
        throw new Error("Simulated provider outage");
      },
      listRealChannels: () => [],
      createRealChannel: async () => {
        throw new Error("Channel outage");
      },
      delegateToRealAgent: async () => ({ agentId: "a1", agentName: "Dev", accepted: false, message: "Agent busy" }),
    });
    const failRes = await bossBot.sendMessage({ projectId: existingA.id, text: "Create a bot called FailBot" });
    expect(failRes.bossMessage.steps[0]?.status).toBe("failed");
    expect(failRes.bossMessage.text).toContain("Simulated provider outage");

    const failedDelegate = await bossBot.sendMessage({ projectId: existingA.id, text: "Ask Dev to inspect repo" });
    expect(failedDelegate.delegatedAgentId).toBeNull();
    expect(failedDelegate.bossMessage.steps[0]?.status).toBe("failed");
  });

  it("blocks verification cwd outside project scope and keeps disabled bots queued on resumeTeam", async () => {
    const repo = makeTempDir("spark-bb-scope-");
    const outside = makeTempDir("spark-bb-outside-");
    const { projects, bossBot } = makeHarness();
    const project = projects.create({ name: "ScopedApp", folders: [repo] });

    const task = bossBot.createTask({ projectId: project.id, title: "Run scoped verify" });
    const bot = bossBot.enrollBot({
      projectId: project.id,
      agentId: "bot-d",
      name: "TempBot",
      specialty: "Coding",
      botType: "coding",
      createdBy: "boss-bot",
      tools: ["read", "edit", "command"],
    });
    bossBot.assignTask({ projectId: project.id, taskId: task.id, botId: bot.agentId });
    bossBot.pauseTeam(project.id);
    bossBot.setBotEnabled({ projectId: project.id, agentId: bot.agentId, enabled: false });
    bossBot.resumeTeam(project.id);
    expect(bossBot.store.getTask(project.id, task.id)?.state).toBe("queued");

    const escaped = await bossBot.verifyTask({
      projectId: project.id,
      taskId: task.id,
      cwd: outside,
      userApproved: true,
    });
    expect(escaped.passed).toBe(false);
    expect(escaped.summary).toContain("outside this project");
  });

  it("enforces restricted mode for external worktrees, honors custom deny rules in chat verification, and ignores blank disable commands", async () => {
    const repo = makeTempDir("spark-bb-wt-trust-");
    const externalWorktree = makeTempDir("spark-bb-wt-ext-");
    writeFileSync(join(repo, "package.json"), JSON.stringify({ name: "wt-app", scripts: { test: "echo should-not-run" } }));
    mkdirSync(join(repo, ".vscode"), { recursive: true });
    writeFileSync(join(repo, ".vscode", "tasks.json"), "{}");
    const { isRestrictedModeForCwd } = await import("./boss-bot-verification");
    const { runRealVerificationForChat } = await import("./boss-bot-executor");
    const { projects, intel, bossBot } = makeHarness({ allowOfflineCommands: true });
    const project = projects.create({ name: "TrustApp", folders: [repo], guardrailPreset: "full-power" });

    expect(await isRestrictedModeForCwd(project, externalWorktree)).toBe(true);
    const trusted = projects.trustFolder(project.id, repo);
    expect(await isRestrictedModeForCwd(trusted, externalWorktree)).toBe(false);

    intel.addRule({ projectId: project.id, effect: "deny", targetKind: "command", pattern: "*test*" });
    const blocked = await runRealVerificationForChat(trusted, "full-power", intel.listRules(project.id));
    expect(blocked.passed).toBe(false);
    expect(blocked.text).toContain("blocked by policy");

    bossBot.enrollBot({
      projectId: project.id,
      agentId: "keep-bot",
      name: "KeepBot",
      specialty: "Coding",
      botType: "coding",
      createdBy: "boss-bot",
    });
    const blankDisable = await bossBot.sendMessage({ projectId: project.id, text: "disable   " });
    expect(blankDisable.bossMessage.text).not.toContain("Disabled **KeepBot**");
    expect(bossBot.store.getBot(project.id, "keep-bot")?.enabled).toBe(true);
  });

  it("rejects non-finite contract inputs, unsafe baseBranch, and malformed blueprints", async () => {
    const { parseGrantTemporaryTurboInput, parseCreateProjectWorktreeInput, parseRunProjectVerificationInput, decodeSparkProjectBlueprint } =
      await import("@spark/contracts/ipc-projects");
    expect(() => parseGrantTemporaryTurboInput({ projectId: "proj-1", durationMinutes: Number.NaN })).toThrow();
    expect(() => parseGrantTemporaryTurboInput({ projectId: "proj-1", durationMinutes: Number.POSITIVE_INFINITY })).toThrow();
    expect(() => parseCreateProjectWorktreeInput({ projectId: "proj-1", name: "wt", baseBranch: "--upload-pack=bad" })).toThrow();
    expect(() => parseRunProjectVerificationInput({ projectId: "proj-1", commands: ["   "] })).toThrow();
    expect(() => decodeSparkProjectBlueprint({ format: "spark-project-blueprint-v1" })).toThrow();
  });
});
