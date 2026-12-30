import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { DEFAULT_BOSS_BOT_RESOURCE_LIMITS } from "@spark/contracts/ipc-boss-bot";
import { afterEach, describe, expect, it } from "vitest";
import { migration as migration0094 } from "../migrations/0094-projects-core";
import { migration as migration0095 } from "../migrations/0095-project-intelligence";
import { migration as migration0096 } from "../migrations/0096-boss-bot";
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
}) {
  const db = new DatabaseSync(":memory:");
  const now = new Date().toISOString();
  migration0094.up(db, now);
  migration0095.up(db, now);
  migration0096.up(db, now);
  const projects = new ProjectStore(db);
  const intel = new ProjectIntelligenceStore(db, projects);
  const bossBot = new BossBotService({
    db,
    projects,
    intel,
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
    expect(sanitizeLessonText("Bearer abcdefgh.123456")).toContain("<redacted>");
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
});
