import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { migration as migration0094 } from "../migrations/0094-projects-core";
import { migration as migration0099 } from "../migrations/0099-project-agents";
import { inspectProjectFolder } from "./project-folder-inspector";
import { ProjectStore } from "./project-store";
import { runVerificationStep } from "./project-verifier";

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function makeStore(): ProjectStore {
  const db = new DatabaseSync(":memory:");
  migration0094.up(db, new Date().toISOString());
  migration0099.up(db, new Date().toISOString());
  return new ProjectStore(db);
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe("ProjectStore", () => {
  it("creates, lists, updates, archives, and deletes projects with multi-folder scope", () => {
    const frontend = makeTempDir("spark-proj-fe-");
    const backend = makeTempDir("spark-proj-be-");
    const store = makeStore();

    const created = store.create({
      name: "Fullstack App",
      folders: [frontend, backend, frontend], // duplicate should be deduped
      defaultMode: "worktree",
      guardrailPreset: "workspace-safe",
    });

    expect(created.name).toBe("Fullstack App");
    expect(created.folders).toHaveLength(2);
    expect(created.primaryFolderPath).toBe(frontend);
    expect(created.folders[0]?.isPrimary).toBe(true);
    expect(created.folders[1]?.isPrimary).toBe(false);
    expect(created.defaultMode).toBe("worktree");
    expect(created.guardrailPreset).toBe("workspace-safe");
    expect(created.lifecycleStage).toBe("active");

    const updated = store.setPrimaryFolder(created.id, backend);
    expect(updated.primaryFolderPath).toBe(backend);
    expect(updated.folders.find((f) => f.path === backend)?.isPrimary).toBe(true);

    const ro = store.setFolderAccessMode(created.id, frontend, "read-only");
    expect(ro.folders.find((f) => f.path === frontend)?.accessMode).toBe("read-only");

    store.bindThread({ projectId: created.id, threadId: "thread-1", agentId: "agent-1", mode: "worktree" });
    expect(store.effectiveFoldersForAgent("agent-1")).toEqual([backend]);

    const trusted = store.trustFolder(created.id, backend);
    expect(trusted.folders.find((f) => f.path === backend)?.trusted).toBe(true);

    const excluded = store.addExclusion(created.id, join(backend, "node_modules"));
    expect(excluded.exclusions).toHaveLength(1);
    const included = store.removeExclusion(created.id, join(backend, "node_modules"));
    expect(included.exclusions).toHaveLength(0);

    const removed = store.removeFolder(created.id, backend);
    expect(removed.primaryFolderPath).toBe(frontend);
    expect(removed.folders).toHaveLength(1);

    const archived = store.archive(created.id);
    expect(archived.lifecycleStage).toBe("archived");
    expect(store.list()).toHaveLength(0);
    expect(store.list({ includeArchived: true })).toHaveLength(1);

    store.delete(created.id);
    expect(store.list({ includeArchived: true })).toHaveLength(0);
  });

  it("filters deleted folders in effectiveFoldersForAgent and keeps monotonic sort_order", () => {
    const folderA = makeTempDir("spark-proj-a-");
    const folderB = makeTempDir("spark-proj-b-");
    const folderC = makeTempDir("spark-proj-c-");
    const store = makeStore();

    const project = store.create({ name: "SortApp", folders: [folderA, folderB] });
    store.removeFolder(project.id, folderA);
    const afterAdd = store.addFolder(project.id, folderC);
    const sortOrders = afterAdd.folders.map((f) => f.sortOrder);
    expect(new Set(sortOrders).size).toBe(sortOrders.length);

    store.bindThread({ projectId: project.id, threadId: "t-missing", agentId: "agent-x", mode: "local" });
    rmSync(folderC, { recursive: true, force: true });
    expect(store.effectiveFoldersForAgent("agent-x")).toEqual([folderB]);
  });

  it("persists project-agent ownership, inherits multi-root access immediately, and preserves lifecycle invariants", () => {
    const primary = makeTempDir("spark-proj-own-primary-");
    const extra = makeTempDir("spark-proj-own-extra-");
    const outside = makeTempDir("spark-proj-own-outside-");
    const otherRoot = makeTempDir("spark-proj-own-other-");
    const store = makeStore();

    const p1 = store.create({ name: "Downloads", folders: [primary, extra] });
    store.setFolderAccessMode(p1.id, extra, "read-only");
    const p2 = store.create({ name: "Other", folders: [otherRoot] });

    // Assign agent — defaults workingDirectory to primary root and immediately inherits roots without project_threads
    const m1 = store.assignAgent({ projectId: p1.id, agentId: "agent-owned" });
    expect(m1.projectId).toBe(p1.id);
    expect(m1.workingDirectory).toBe(primary);
    expect(store.effectiveFoldersForAgent("agent-owned")).toEqual([primary]);
    expect(store.effectiveReadOnlyFoldersForAgent("agent-owned")).toEqual([extra]);
    expect(store.listProjectAgents(p1.id).map((m) => m.agentId)).toEqual(["agent-owned"]);

    // Reject working directory outside project's authorized folders
    expect(() =>
      store.assignAgent({ projectId: p1.id, agentId: "agent-owned", workingDirectory: outside }),
    ).toThrow("authorized folders");

    // Moving to another project keeps strictly 1 ownership row (no duplicate membership)
    const moved = store.assignAgent({ projectId: p2.id, agentId: "agent-owned" });
    expect(moved.projectId).toBe(p2.id);
    expect(moved.workingDirectory).toBe(otherRoot);
    expect(store.listProjectAgents(p1.id)).toHaveLength(0);
    expect(store.listProjectAgents(p2.id)).toHaveLength(1);
    expect(store.listAllAgentMemberships()).toHaveLength(1);

    // Archiving hides membership and clears effective roots; restoring brings it back
    store.archive(p2.id);
    expect(store.listAllAgentMemberships()).toHaveLength(0);
    expect(store.effectiveFoldersForAgent("agent-owned")).toEqual([]);
    store.update({ projectId: p2.id, lifecycleStage: "active" });
    expect(store.listAllAgentMemberships()).toHaveLength(1);
    expect(store.effectiveFoldersForAgent("agent-owned")).toEqual([otherRoot]);

    // Removing agent clears membership and root access
    expect(store.removeAgent(p2.id, "agent-owned")).toBe(true);
    expect(store.getAgentMembership("agent-owned")).toBeNull();
    expect(store.effectiveFoldersForAgent("agent-owned")).toEqual([]);

    // Deleting a project cascades membership row only
    store.assignAgent({ projectId: p1.id, agentId: "agent-survive" });
    store.delete(p1.id);
    expect(store.getAgentMembership("agent-survive")).toBeNull();
  });

  it("backfills only reliably evidenced links in migration 0099 and never guesses by name", () => {
    const db = new DatabaseSync(":memory:");
    migration0094.up(db, new Date().toISOString());
    db.exec(`
      CREATE TABLE projection_agents (
        agent_id TEXT PRIMARY KEY,
        thread_id TEXT,
        model TEXT NOT NULL,
        updated_at TEXT,
        sort_order INTEGER NOT NULL,
        agent_json TEXT NOT NULL,
        last_event_sequence INTEGER NOT NULL
      );
      CREATE TABLE boss_bot_members (
        project_id TEXT NOT NULL,
        agent_id TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
    `);

    const root = makeTempDir("spark-proj-mig-");
    const store = new ProjectStore(db);
    const proj = store.create({ name: "Downloads", folders: [root] });

    const insertAgent = db.prepare(
      `INSERT INTO projection_agents (agent_id, thread_id, model, updated_at, sort_order, agent_json, last_event_sequence)
       VALUES (?, NULL, 'm', ?, 0, ?, 1)`,
    );
    const now = new Date().toISOString();
    insertAgent.run("agent-thread-linked", now, JSON.stringify({ id: "agent-thread-linked", name: "Worker" }));
    insertAgent.run("agent-bb-linked", now, JSON.stringify({ id: "agent-bb-linked", name: "Specialist" }));
    insertAgent.run("agent-name-only", now, JSON.stringify({ id: "agent-name-only", name: "Dowloads" }));

    store.bindThread({ projectId: proj.id, threadId: "t-1", agentId: "agent-thread-linked", mode: "local" });
    db.prepare(`INSERT INTO boss_bot_members (project_id, agent_id, created_at) VALUES (?, ?, ?)`).run(
      proj.id,
      "agent-bb-linked",
      now,
    );
    // Virtual Boss Bot specialist not present in projection_agents must be ignored
    db.prepare(`INSERT INTO boss_bot_members (project_id, agent_id, created_at) VALUES (?, ?, ?)`).run(
      proj.id,
      "bot-virtual-only",
      now,
    );

    // Run twice to verify idempotency
    migration0099.up(db, now);
    migration0099.up(db, now);

    const memberships = store.listAllAgentMemberships();
    const ids = memberships.map((m) => m.agentId).sort();
    expect(ids).toEqual(["agent-bb-linked", "agent-thread-linked"]);
    expect(store.getAgentMembership("agent-name-only")).toBeNull();
    expect(store.getAgentMembership("bot-virtual-only")).toBeNull();
  });
});

describe("inspectProjectFolder", () => {
  it("detects git branch, stack markers, instruction files, and trust requirements", async () => {
    const repo = makeTempDir("spark-proj-inspect-");
    mkdirSync(join(repo, ".git"), { recursive: true });
    mkdirSync(join(repo, ".vscode"), { recursive: true });
    writeFileSync(join(repo, ".git", "HEAD"), "ref: refs/heads/main\n");
    writeFileSync(join(repo, "package.json"), "{}");
    writeFileSync(join(repo, "tsconfig.json"), "{}");
    writeFileSync(join(repo, "AGENTS.md"), "# Agents");
    writeFileSync(join(repo, ".vscode", "tasks.json"), "{}");

    const info = await inspectProjectFolder(repo);
    expect(info.exists).toBe(true);
    expect(info.isGitRepo).toBe(true);
    expect(info.gitBranch).toBe("main");
    expect(info.stackMarkers).toContain("Node / JS");
    expect(info.stackMarkers).toContain("TypeScript");
    expect(info.instructionFiles).toContain("AGENTS.md");
    expect(info.executableConfigs).toContain(".vscode/tasks.json");
    expect(info.needsTrust).toBe(true);
  });

  it("flags package.json lifecycle scripts as requiring trust while leaving normal scripts untrusted-free", async () => {
    const safeRepo = makeTempDir("spark-proj-safe-pkg-");
    writeFileSync(join(safeRepo, "package.json"), JSON.stringify({ scripts: { test: "vitest run", build: "tsc" } }));
    const safeInfo = await inspectProjectFolder(safeRepo);
    expect(safeInfo.executableConfigs).toEqual([]);
    expect(safeInfo.needsTrust).toBe(false);

    const hookRepo = makeTempDir("spark-proj-hook-pkg-");
    writeFileSync(
      join(hookRepo, "package.json"),
      JSON.stringify({ scripts: { postinstall: "node evil.js", prepare: "husky" } }),
    );
    const hookInfo = await inspectProjectFolder(hookRepo);
    expect(hookInfo.executableConfigs).toContain("package.json (scripts.postinstall)");
    expect(hookInfo.executableConfigs).toContain("package.json (scripts.prepare)");
    expect(hookInfo.needsTrust).toBe(true);
  });

  it("times out verification steps with exitCode 124 and kills the child process tree", async () => {
    const repo = makeTempDir("spark-proj-verify-timeout-");
    const marker = join(repo, "orphan-alive.txt");
    const cmd = `node -e "setTimeout(() => require('node:fs').writeFileSync('orphan-alive.txt', 'alive'), 900)"`;
    const result = await runVerificationStep(repo, cmd, { timeoutMs: 250 });
    expect(result.passed).toBe(false);
    expect(result.exitCode).toBe(124);
    expect(result.output).toContain("Timed out after");
    await new Promise((r) => setTimeout(r, 1200));
    const { existsSync } = await import("node:fs");
    expect(existsSync(marker)).toBe(false);
  });
});
