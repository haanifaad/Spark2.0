// @vitest-environment node

import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { migration as migration0094 } from "../migrations/0094-projects-core";
import { migration as migration0095 } from "../migrations/0095-project-intelligence";
import { migration as migration0098 } from "../migrations/0098-project-platform";
import { migration as migration0099 } from "../migrations/0099-project-agents";
import { discoverProjectContext } from "./project-context-service";
import { ProjectFilesystemService } from "./project-filesystem-service";
import { ProjectIntelligenceStore } from "./project-intelligence-store";
import { ProjectPlatformStore } from "./project-platform-store";
import { ProjectStore } from "./project-store";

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
  migration0098.up(db, now);
  migration0099.up(db, now);
  const projects = new ProjectStore(db);
  const intel = new ProjectIntelligenceStore(db, projects);
  const platform = new ProjectPlatformStore(db, intel);
  const fsService = new ProjectFilesystemService(projects, intel);
  return { db, projects, intel, platform, fsService };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe("SPARK Projects multi-root platform", () => {
  it("navigates, reads, writes, and searches across multiple authorized roots with attribution (Tests A, B, C)", async () => {
    const primary = makeTempDir("spark-proj-app-");
    const refLib = makeTempDir("spark-proj-ref-");
    mkdirSync(join(primary, "src"), { recursive: true });
    writeFileSync(join(primary, "src", "main.ts"), "export const appToken = 'alpha';\n");
    writeFileSync(join(primary, ".env"), "SECRET_KEY=topsecret\n");
    writeFileSync(join(refLib, "architecture.md"), "The appToken handshake lives in src/main.ts.\n");

    const { db, projects, fsService } = makeHarness();
    const project = projects.create({ name: "MultiRoot", folders: [primary, refLib], primaryFolderPath: primary });
    projects.setFolderAccessMode(project.id, refLib, "read-only");
    projects.bindThread({ projectId: project.id, threadId: "t1", agentId: "agent-1" });

    // Agent folder inheritance (no Turbo required!)
    expect(projects.effectiveFoldersForAgent("agent-1")).toEqual([primary]);
    expect(projects.effectiveReadOnlyFoldersForAgent("agent-1")).toEqual([refLib]);
    expect(projects.effectiveAllFoldersForAgent("agent-1")).toHaveLength(2);

    // Listing hides .env
    const listed = await fsService.listDirectory({ projectId: project.id, rootPath: primary });
    expect(listed.blockedSecrets).toBe(1);
    expect(listed.entries.some((e) => e.name === ".env")).toBe(false);

    // Reading & writing inside authorized roots
    const doc = await fsService.readFile({ projectId: project.id, rootPath: refLib, relativePath: "architecture.md" });
    expect(doc.content).toContain("appToken");
    expect(doc.accessMode).toBe("read-only");

    const written = await fsService.writeFile({
      projectId: project.id,
      rootPath: primary,
      relativePath: "src/helper.ts",
      content: "export const helper = true;\n",
    });
    expect(written.sizeBytes).toBeGreaterThan(0);

    // Cross-root search with exact root attribution
    const hits = await fsService.searchFiles({ projectId: project.id, query: "appToken" });
    expect(hits.length).toBeGreaterThanOrEqual(2);
    expect(new Set(hits.map((h) => h.rootPath)).size).toBe(2);
    db.close();
  });

  it("denies unauthorized roots, traversal, secret access, and read-only writes with audit events (Test D)", async () => {
    const primary = makeTempDir("spark-proj-sec-");
    const refLib = makeTempDir("spark-proj-ro-");
    const outside = makeTempDir("spark-proj-out-");
    writeFileSync(join(primary, ".env"), "SECRET=1");
    writeFileSync(join(outside, "nope.txt"), "private");

    const { db, projects, intel, fsService } = makeHarness();
    const project = projects.create({ name: "SecProj", folders: [primary, refLib], primaryFolderPath: primary });
    projects.setFolderAccessMode(project.id, refLib, "read-only");

    await expect(fsService.listDirectory({ projectId: project.id, rootPath: outside })).rejects.toThrow(/not an authorized root/i);
    await expect(fsService.readFile({ projectId: project.id, rootPath: primary, relativePath: "../outside/nope.txt" })).rejects.toThrow(/escapes/i);
    await expect(fsService.readFile({ projectId: project.id, rootPath: primary, relativePath: ".env" })).rejects.toThrow(/Secret Firewall/i);
    await expect(
      fsService.writeFile({ projectId: project.id, rootPath: refLib, relativePath: "x.txt", content: "bad" }),
    ).rejects.toThrow(/read-only/i);

    const denials = intel.listEvents(project.id).filter((e) => e.kind === "project.access_denied");
    expect(denials.length).toBe(4);
    db.close();
  });

  it("keeps session memories strictly isolated and promotes selected memory to Project Decisions (Test E)", () => {
    const primary = makeTempDir("spark-proj-sess-");
    const { db, projects, intel, platform } = makeHarness();
    const project = projects.create({ name: "SessProj", folders: [primary] });

    const sessA = platform.createSession({ projectId: project.id, name: "Session A" });
    const sessB = platform.createSession({ projectId: project.id, name: "Session B" });

    const memA = platform.addSessionMemory({
      projectId: project.id,
      sessionId: sessA.id,
      type: "fact",
      content: "Use WAL mode for SQLite.",
    });
    platform.addSessionMemory({
      projectId: project.id,
      sessionId: sessB.id,
      type: "constraint",
      content: "Do not touch billing module.",
    });

    const aList = platform.listSessionMemories(project.id, sessA.id);
    const bList = platform.listSessionMemories(project.id, sessB.id);
    expect(aList).toHaveLength(1);
    expect(aList[0]?.content).toContain("WAL");
    expect(bList).toHaveLength(1);
    expect(bList[0]?.content).toContain("billing");

    // Promote A's memory into shared Project Decisions
    platform.promoteMemoryToDecision(project.id, sessA.id, memA.id, "SQLite WAL Mode");
    expect(intel.listDecisions(project.id).some((d) => d.title === "SQLite WAL Mode")).toBe(true);

    // Archive & restore session
    const archived = platform.updateSession({ projectId: project.id, sessionId: sessA.id, status: "archived" });
    expect(archived.status).toBe("archived");
    const restored = platform.updateSession({ projectId: project.id, sessionId: sessA.id, status: "active" });
    expect(restored.status).toBe("active");
    db.close();
  });

  it("discovers multi-repo & non-Git roots and reconciles interrupted executions after restart (Tests F, H)", async () => {
    const gitRoot = makeTempDir("spark-proj-git-");
    const docsRoot = makeTempDir("spark-proj-docs-");
    execFileSync("git", ["init", "-b", "main"], { cwd: gitRoot, stdio: "ignore" });
    writeFileSync(
      join(gitRoot, "package.json"),
      JSON.stringify({ name: "demo", dependencies: { "solid-js": "1.0.0" }, devDependencies: { typescript: "5.0.0" } }),
    );
    writeFileSync(join(gitRoot, "AGENTS.md"), "# Agent Rules\n");
    writeFileSync(join(gitRoot, "index.ts"), "export {};\n");
    writeFileSync(join(docsRoot, "README.md"), "# Reference Docs\n");

    const { db, projects, platform } = makeHarness();
    const project = projects.create({ name: "DiscoveryProj", folders: [gitRoot, docsRoot], primaryFolderPath: gitRoot });

    const indexes = await discoverProjectContext(project, platform);
    expect(indexes).toHaveLength(2);
    const gitIdx = indexes.find((i) => i.rootPath === gitRoot);
    const docsIdx = indexes.find((i) => i.rootPath === docsRoot);
    expect(gitIdx?.isGitRepo).toBe(true);
    expect(gitIdx?.gitBranch).toBe("main");
    expect(gitIdx?.frameworks).toContain("SolidJS");
    expect(gitIdx?.instructionFiles).toContain("AGENTS.md");
    expect(docsIdx?.isGitRepo).toBe(false);
    expect(docsIdx?.instructionFiles).toContain("README.md");

    // Instructions persistence
    const inst = platform.saveInstruction({
      projectId: project.id,
      title: "Reuse existing services",
      content: "Never create duplicate DBs.",
    });
    expect(platform.listInstructions(project.id)[0]?.id).toBe(inst.id);

    // Objective state machine
    const obj = platform.createObjective({ projectId: project.id, title: "Add notifications" });
    expect(() => platform.transitionObjective(project.id, obj.id, "completed")).toThrow(/Invalid objective transition/i);
    expect(platform.transitionObjective(project.id, obj.id, "research").status).toBe("research");
    expect(platform.transitionObjective(project.id, obj.id, "planned").status).toBe("planned");

    // Execution crash/restart reconciliation
    const exec = platform.startExecution({
      projectId: project.id,
      objectiveId: obj.id,
      cwd: gitRoot,
      authorizedRoots: [gitRoot, docsRoot],
    });
    expect(exec.status).toBe("running");
    expect(platform.reconcileInterruptedExecutions()).toBe(1);
    const reconciled = platform.listExecutions(project.id).find((e) => e.id === exec.id);
    expect(reconciled?.status).toBe("failed");
    expect(reconciled?.error).toContain("restart");
    db.close();
  });
});
