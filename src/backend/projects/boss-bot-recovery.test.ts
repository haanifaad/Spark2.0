// @vitest-environment node

import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { migration as migration0094 } from "../migrations/0094-projects-core";
import { migration as migration0095 } from "../migrations/0095-project-intelligence";
import { migration as migration0096 } from "../migrations/0096-boss-bot";
import { migration as migration0097 } from "../migrations/0097-boss-bot-chat";
import { migration as migration0098 } from "../migrations/0098-project-platform";
import { migration as migration0100 } from "../migrations/0100-boss-bot-hardening";
import { applyProjectPermissionChange, safeDeleteProjectFile } from "./boss-bot-llm";
import { BossBotService } from "./boss-bot-service";
import { ProjectFilesystemService } from "./project-filesystem-service";
import { ProjectIntelligenceStore } from "./project-intelligence-store";
import { ProjectPlatformStore } from "./project-platform-store";
import { ProjectStore } from "./project-store";
import { createProjectWorktree, mergeProjectWorktree } from "./project-worktree-manager";

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function makeHarness() {
  const db = new DatabaseSync(":memory:");
  const now = new Date().toISOString();
  migration0094.up(db, now);
  migration0095.up(db, now);
  migration0096.up(db, now);
  migration0097.up(db, now);
  migration0098.up(db, now);
  migration0100.up(db, now);
  const projects = new ProjectStore(db);
  const intel = new ProjectIntelligenceStore(db, projects);
  const platform = new ProjectPlatformStore(db, intel);
  const fs = new ProjectFilesystemService(projects, intel);
  const bossBot = new BossBotService({ db, projects, intel, platform, fs });
  return { db, projects, intel, platform, fs, bossBot };
}

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

function initGitRepo(dir: string): void {
  git(dir, "init", "-b", "main");
  git(dir, "config", "user.email", "test@spark.local");
  git(dir, "config", "user.name", "Spark Test");
  writeFileSync(join(dir, "app.txt"), "hello world\n");
  git(dir, "add", ".");
  git(dir, "commit", "-m", "initial");
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe("Boss Bot real approval executors", () => {
  it("safely deletes files inside project root and blocks traversal, root deletion, secrets, and missing files", () => {
    const repo = makeTempDir("spark-bb-del-");
    const outside = makeTempDir("spark-bb-out-");
    const targetFile = join(repo, "temp.txt");
    const outsideFile = join(outside, "keep.txt");
    const secretFile = join(repo, ".env");
    writeFileSync(targetFile, "bye");
    writeFileSync(outsideFile, "do not delete");
    writeFileSync(secretFile, "API_KEY=secret");

    const { db, projects } = makeHarness();
    const project = projects.create({ name: "DelProj", folders: [repo] });

    expect(() => safeDeleteProjectFile(project, "../" + "x")).toThrow(/outside attached project folders/i);
    expect(() => safeDeleteProjectFile(project, outsideFile)).toThrow(/outside attached project folders/i);
    expect(() => safeDeleteProjectFile(project, repo)).toThrow(/outside attached project folders/i);
    expect(() => safeDeleteProjectFile(project, ".env")).toThrow(/Secret Firewall/i);
    expect(() => safeDeleteProjectFile(project, "does-not-exist.txt")).toThrow(/does not exist/i);
    expect(existsSync(outsideFile)).toBe(true);
    expect(existsSync(secretFile)).toBe(true);

    const res = safeDeleteProjectFile(project, "temp.txt");
    expect(res.deletedPath).toBe(targetFile);
    expect(existsSync(targetFile)).toBe(false);
    db.close();
  });

  it("applies approved permission changes and verifies persisted state", () => {
    const repo = makeTempDir("spark-bb-perm-");
    const { db, projects, intel, bossBot } = makeHarness();
    const project = projects.create({ name: "PermProj", folders: [repo], guardrailPreset: "workspace-safe" });

    const res = applyProjectPermissionChange(projects, intel, project.id, {
      guardrailPreset: "read-only",
      rule: { effect: "deny", targetKind: "command", pattern: "rm -rf" },
    });
    expect(res.summary).toContain("read-only");
    expect(projects.get(project.id)?.guardrailPreset).toBe("read-only");
    expect(intel.listRules(project.id).some((r) => r.pattern === "rm -rf" && r.effect === "deny")).toBe(true);

    expect(() => applyProjectPermissionChange(projects, intel, project.id, { guardrailPreset: "bogus" })).toThrow();

    // Also verify through BossBotService.resolveApproval
    const approval = bossBot.store.createApproval({
      projectId: project.id,
      actionKind: "change_project_permissions",
      title: "Switch to workspace-safe",
      summary: "Restore workspace-safe",
      targetRef: "workspace-safe",
      payloadJson: JSON.stringify({ guardrailPreset: "workspace-safe" }),
      rationale: "User approved change",
    });
    bossBot.resolveApproval({ projectId: project.id, approvalId: approval.id, decision: "approved" });
    expect(projects.get(project.id)?.guardrailPreset).toBe("workspace-safe");
    db.close();
  });

  it("merges clean Git worktrees and safely aborts conflicting merges preserving user state", async () => {
    const repo = makeTempDir("spark-bb-wt-merge-");
    initGitRepo(repo);

    // 1. Clean merge via BossBotService.resolveApprovalAndExecute
    const cleanWt = await createProjectWorktree(repo, "feat-clean");
    writeFileSync(join(cleanWt.path, "feature.txt"), "new feature\n");
    git(cleanWt.path, "add", ".");
    git(cleanWt.path, "commit", "-m", "add feature");

    const { db, projects, bossBot } = makeHarness();
    const project = projects.create({ name: "GitProj", folders: [repo] });
    const approval = bossBot.store.createApproval({
      projectId: project.id,
      actionKind: "merge_worktree",
      title: "Merge feat-clean",
      summary: "Merge worktree",
      targetRef: cleanWt.path,
      payloadJson: JSON.stringify({ worktreePath: cleanWt.path }),
      rationale: "Ready to merge",
    });
    await bossBot.resolveApprovalAndExecute({
      projectId: project.id,
      approvalId: approval.id,
      decision: "approved",
    });
    expect(existsSync(join(repo, "feature.txt"))).toBe(true);

    // 2. Conflicting merge must abort cleanly and report conflict files
    const conflictWt = await createProjectWorktree(repo, "feat-conflict");
    writeFileSync(join(conflictWt.path, "app.txt"), "branch version\n");
    git(conflictWt.path, "add", ".");
    git(conflictWt.path, "commit", "-m", "branch edit");

    writeFileSync(join(repo, "app.txt"), "main version\n");
    git(repo, "add", ".");
    git(repo, "commit", "-m", "main edit");

    const conflictRes = await mergeProjectWorktree(repo, conflictWt.path);
    expect(conflictRes.merged).toBe(false);
    expect(conflictRes.conflictFiles).toContain("app.txt");
    expect(git(repo, "status", "--porcelain", "--", ".", ":(exclude).spark-worktrees")).toBe("");
    db.close();
  });
});

describe("Boss Bot real LLM orchestration pipeline", () => {
  it("reasons via LLM bridge, creates dynamic plan synced to Projects, delegates, and reports provider outages honestly", async () => {
    const repo = makeTempDir("spark-bb-llm-");
    writeFileSync(join(repo, "index.ts"), "export const ok = true;\n");

    const { db, projects, intel, bossBot } = makeHarness();
    const project = projects.create({ name: "WebApp", folders: [repo], guardrailPreset: "full-power" });
    bossBot.updateConfig({ projectId: project.id, permissionPreset: "full-power" });

    const delegated: Array<{ agentId: string; text: string }> = [];
    bossBot.setRuntimeBridge({
      listRealAgents: () => [
        {
          id: "agent-fe",
          name: "Frontend Dev",
          description: "React/Solid UI specialist",
          provider: "codex",
          model: "gpt-5",
          avatarSeed: "fe",
          avatarHue: null,
          avatarColor: null,
        },
      ],
      createRealAgent: async (input) => ({
        id: "agent-new",
        name: input.name,
        description: input.description,
        provider: "codex",
        model: "gpt-5",
        avatarSeed: "new",
        avatarHue: null,
        avatarColor: null,
      }),
      listRealChannels: () => [],
      createRealChannel: async (input) => ({
        id: "chan-1",
        name: input.name,
        title: input.name,
        memberCount: 1,
        archived: false,
      }),
      delegateToRealAgent: async (input) => {
        delegated.push({ agentId: input.agentId, text: input.text });
        return { agentId: input.agentId, agentName: "Frontend Dev", accepted: true, message: "Delivered" };
      },
    });

    bossBot.setLlmBridge({
      generateJson: async ({ prompt }) => {
        if (prompt.includes("technical planning engine")) {
          return {
            provider: "gemini",
            model: "gemini-3.1-flash-lite",
            json: {
              tasks: [
                {
                  title: "Build landing page",
                  description: "Create hero and features section",
                  acceptanceCriteria: ["Renders cleanly"],
                  requiredBotType: "coding",
                  requiredCapabilities: ["frontend"],
                  requiredTools: ["read", "edit"],
                  dependsOnIndex: [],
                  parallelGroup: null,
                  specialistName: "Frontend Dev",
                  specialistSpecialty: "UI engineering",
                  suggestSubagents: false,
                },
                {
                  title: "Verify build",
                  description: "Run typecheck and tests",
                  acceptanceCriteria: ["All green"],
                  requiredBotType: "coding",
                  requiredCapabilities: ["testing"],
                  requiredTools: ["read", "command"],
                  dependsOnIndex: [0],
                  parallelGroup: null,
                  specialistName: "QA Engineer",
                  specialistSpecialty: "Testing",
                  suggestSubagents: false,
                },
              ],
            },
          };
        }
        if (prompt.includes("multi-agent channel messages")) {
          return {
            provider: "gemini",
            model: "gemini-3.1-flash-lite",
            json: {
              insights: [
                {
                  kind: "conflict",
                  title: "API style mismatch",
                  summary: "Frontend expects REST while backend prefers GraphQL.",
                  involvedAgents: ["Frontend Dev", "Backend Dev"],
                  recommendedAction: "Record API decision",
                },
              ],
            },
          };
        }
        return {
          provider: "gemini",
          model: "gemini-3.1-flash-lite",
          json: {
            reply: "I'll plan the website and assign UI work to Frontend Dev.",
            actions: [
              { type: "plan_objective", objective: "Build a small marketing website" },
              { type: "delegate_agent", agentNameOrId: "Frontend Dev", taskText: "Start building the landing page UI" },
              { type: "request_delete_file", targetPath: "index.ts", reason: "Clean up placeholder file" },
            ],
          },
        };
      },
    });

    const msgRes = await bossBot.sendMessage({
      projectId: project.id,
      text: "Create a plan to build a small website, have Frontend Dev start the UI, and ask before removing index.ts",
    });

    expect(msgRes.bossMessage.steps[0]?.label).toContain("Reasoned via gemini");
    expect(delegated).toHaveLength(1);
    expect(delegated[0]?.agentId).toBe("agent-fe");
    expect(msgRes.approvalCreated?.actionKind).toBe("delete_project_file");
    expect(msgRes.approvalCreated?.status).toBe("pending");
    // Dynamic LLM plan created 2 orchestrated tasks AND synced them to Projects
    expect(bossBot.store.listTasks(project.id)).toHaveLength(2);
    expect(intel.listTasks(project.id)).toHaveLength(2);
    expect(bossBot.store.listTraces(project.id).some((t) => t.evidence.some((e) => e.includes("source=llm:gemini")))).toBe(true);

    // LLM-assisted communication intelligence
    const insights = await bossBot.analyzeMessagesWithLlm({
      projectId: project.id,
      channelId: "chan-1",
      messages: [
        { sender: "Frontend Dev", text: "I'll call /api/users REST endpoint." },
        { sender: "Backend Dev", text: "We should expose GraphQL instead." },
      ],
    });
    expect(insights).toHaveLength(1);
    expect(insights[0]?.kind).toBe("conflict");

    // Provider outage MUST NOT fabricate success
    bossBot.setLlmBridge({
      generateJson: async () => {
        throw new Error("Provider quota exhausted");
      },
    });
    const outageRes = await bossBot.sendMessage({ projectId: project.id, text: "Check project progress" });
    expect(outageRes.bossMessage.steps[0]?.status).toBe("failed");
    expect(outageRes.bossMessage.text).toContain("Provider quota exhausted");
    db.close();
  });
});
