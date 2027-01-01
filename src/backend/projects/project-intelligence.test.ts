import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { migration as migration0094 } from "../migrations/0094-projects-core";
import { migration as migration0095 } from "../migrations/0095-project-intelligence";
import { ProjectIntelligenceStore } from "./project-intelligence-store";
import {
  classifyCommandRisk,
  detectDecisionConflicts,
  evaluateProjectPolicy,
  isSecretSensitivePath,
  parseVoiceProjectIntent,
} from "./project-policy-engine";
import { ProjectStore } from "./project-store";
import { runProjectXRay } from "./project-xray";

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function makeStores() {
  const db = new DatabaseSync(":memory:");
  const now = new Date().toISOString();
  migration0094.up(db, now);
  migration0095.up(db, now);
  const projects = new ProjectStore(db);
  const intel = new ProjectIntelligenceStore(db, projects);
  return { projects, intel };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe("Project Policy Engine & Secret Firewall", () => {
  it("blocks secret paths unconditionally and enforces Deny > Ask > Allow precedence", () => {
    expect(isSecretSensitivePath("C:\\repo\\.env.local")).toBe(true);
    expect(isSecretSensitivePath("/home/user/.ssh/id_rsa")).toBe(true);
    expect(isSecretSensitivePath("src/index.ts")).toBe(false);

    const secretEval = evaluateProjectPolicy({
      targetKind: "path",
      target: "project/.env",
      effectivePreset: "full-power",
      restrictedMode: false,
      rules: [],
    });
    expect(secretEval.decision).toBe("deny");
    expect(secretEval.secretBlocked).toBe(true);

    const rules = [
      { id: "r1", projectId: "p1", effect: "allow" as const, targetKind: "command" as const, pattern: "git", createdAt: "" },
      { id: "r2", projectId: "p1", effect: "deny" as const, targetKind: "command" as const, pattern: "git push --force", createdAt: "" },
    ];
    const denyWins = evaluateProjectPolicy({
      targetKind: "command",
      target: "git push --force origin main",
      effectivePreset: "full-power",
      restrictedMode: false,
      rules,
    });
    expect(denyWins.decision).toBe("deny");
    expect(denyWins.matchedRuleId).toBe("r2");

    const restricted = evaluateProjectPolicy({
      targetKind: "command",
      target: "ls",
      effectivePreset: "full-power",
      restrictedMode: true,
      rules: [],
    });
    expect(restricted.decision).toBe("ask");
    expect(classifyCommandRisk("rm -rf dist").risk).toBe("destructive");
  });

  it("detects decision conflicts and parses voice-to-project intents", () => {
    const conflicts = detectDecisionConflicts("Database engine", "Never use SQLite storage for events", [
      { title: "Database engine", decision: "Use SQLite storage for events", status: "active" },
    ]);
    expect(conflicts.length).toBeGreaterThan(0);

    const intent = parseVoiceProjectIntent("Open Downloads/my-app as a project in Request Review mode");
    expect(intent.action).toBe("open-project");
    expect(intent.preset).toBe("workspace-safe");
    expect(intent.folderHint).toBe("Downloads/my-app");
  });
});

describe("ProjectIntelligenceStore & Project X-Ray", () => {
  it("supports tasks, decisions, temporary turbo, review comments, context state, and zero-secret blueprints", async () => {
    const repo = makeTempDir("spark-xray-");
    mkdirSync(join(repo, "src", "api"), { recursive: true });
    writeFileSync(join(repo, "package.json"), JSON.stringify({ scripts: { test: "vitest", build: "vite build" } }));
    writeFileSync(join(repo, "src", "index.ts"), "export {};");
    writeFileSync(join(repo, "src", "api", "users.ts"), "export {};");
    writeFileSync(join(repo, ".env"), "SECRET=12345");

    const { projects, intel } = makeStores();
    const project = projects.create({ name: "MyApp", folders: [repo], guardrailPreset: "workspace-safe" });

    // Temporary Turbo grant & revoke
    const grant = intel.grantTemporaryTurbo(project.id, 15);
    expect(grant.active).toBe(true);
    expect(projects.get(project.id)?.guardrailPreset).toBe("full-power");
    intel.revokeTurbo(project.id);
    expect(projects.get(project.id)?.guardrailPreset).toBe("workspace-safe");

    // Tasks & Decisions
    const task = intel.createTask({ projectId: project.id, title: "Add auth", priority: "high" });
    expect(intel.updateTask({ projectId: project.id, taskId: task.id, status: "in_progress" }).status).toBe("in_progress");
    const dec = intel.addDecision({ projectId: project.id, title: "Use REST", decision: "Use REST API endpoints", rationale: "Simple" });
    expect(dec.decision.title).toBe("Use REST");

    // Review comments & resume context
    const comment = intel.addReviewComment({ projectId: project.id, filePath: "src/index.ts", lineNumber: 1, body: "Add export" });
    expect(intel.updateReviewComment({ projectId: project.id, commentId: comment.id, status: "resolved" }).status).toBe("resolved");
    const ctx = intel.saveContextState({ projectId: project.id, activeTab: "xray", lastPromptDraft: "explain" });
    expect(ctx.activeTab).toBe("xray");

    // X-Ray blocks .env secret file
    const report = await runProjectXRay(project.id, [repo]);
    expect(report.blockedSecretFiles).toBe(1);
    expect(report.apiRoutes).toContain("src/api/users.ts");
    expect(report.detectedScripts.test).toBe("vitest");
    intel.saveXRayReport(report);
    expect(intel.getLatestXRaySummary(project.id)?.apiRoutes).toContain("src/api/users.ts");

    // Zero-secret blueprint export/import
    intel.addRule({ projectId: project.id, effect: "deny", targetKind: "command", pattern: "rm -rf" });
    const bp = intel.exportBlueprint(project.id);
    expect(bp.format).toBe("spark-project-blueprint-v1");
    expect(bp.rules).toHaveLength(1);
    const cloned = intel.importBlueprint(bp, []);
    expect(intel.listRules(cloned.id)).toHaveLength(1);
    expect(intel.listDecisions(cloned.id)).toHaveLength(1);
    expect(intel.listTasks(cloned.id)).toHaveLength(1);
  });

  it("isolates review comments across projects, preserves X-Ray metadata, and respects exclusions", async () => {
    const repoA = makeTempDir("spark-xray-a-");
    const repoB = makeTempDir("spark-xray-b-");
    mkdirSync(join(repoA, "ignored"), { recursive: true });
    writeFileSync(join(repoA, "package.json"), JSON.stringify({ scripts: { lint: "biome check" } }));
    writeFileSync(join(repoA, "index.ts"), "export {};");
    writeFileSync(join(repoA, "ignored", "skip.ts"), "export {};");
    writeFileSync(join(repoA, ".env"), "SECRET=1");
    writeFileSync(join(repoB, "index.ts"), "export {};");

    const { projects, intel } = makeStores();
    const projA = projects.create({ name: "ProjA", folders: [repoA] });
    const projB = projects.create({ name: "ProjB", folders: [repoB] });

    const commentA = intel.addReviewComment({
      projectId: projA.id,
      filePath: "index.ts",
      body: "Secret review note",
    });
    expect(() =>
      intel.updateReviewComment({ projectId: projB.id, commentId: commentA.id, status: "resolved" }),
    ).toThrow(/not found/i);
    expect(intel.listReviewComments(projA.id)[0]?.status).toBe("open");

    const report = await runProjectXRay(projA.id, [repoA, repoB], [join(repoA, "ignored")]);
    expect(report.blockedSecretFiles).toBe(1);
    expect(report.fileCount).toBe(3);
    expect(report.detectedScripts.lint).toBe("biome check");
    intel.saveXRayReport(report);

    const loaded = intel.getLatestXRaySummary(projA.id);
    expect(loaded?.blockedSecretFiles).toBe(1);
    expect(loaded?.fileCount).toBe(3);
    expect(loaded?.detectedScripts.lint).toBe("biome check");
    expect(loaded?.nodes.filter((n) => n.kind === "repo")).toHaveLength(2);
  });

  it("handles pathological wildcard rules in linear time without regex DoS", () => {
    const start = Date.now();
    const result = evaluateProjectPolicy({
      targetKind: "command",
      target: `${"a".repeat(80)}!`,
      effectivePreset: "workspace-safe",
      restrictedMode: false,
      rules: [
        {
          id: "redos",
          projectId: "p1",
          effect: "deny",
          targetKind: "command",
          pattern: `${"a*".repeat(25)}b`,
          createdAt: "",
        },
      ],
    });
    expect(Date.now() - start).toBeLessThan(200);
    expect(result.matchedRuleId).toBeNull();
  });

  it("blocks inline interpreter bypasses and extended credential file patterns in policy engine", () => {
    for (const cmd of [
      'node -e "console.log(1)"',
      'python -c "import os"',
      "powershell -EncodedCommand ZQBjAGgAbwA=",
      "cmd /c dir",
      "bash -c 'ls'",
      "Remove-Item foo.txt",
    ]) {
      const res = evaluateProjectPolicy({
        targetKind: "command",
        target: cmd,
        effectivePreset: "read-only",
        restrictedMode: false,
        rules: [],
      });
      expect(res.decision, cmd).toBe("deny");
    }
    for (const secretPath of [".envrc", ".git-credentials", ".netrc", ".kube/config", "terraform.tfstate"]) {
      const res = evaluateProjectPolicy({
        targetKind: "path",
        target: secretPath,
        effectivePreset: "full-power",
        restrictedMode: false,
        rules: [],
      });
      expect(res.secretBlocked, secretPath).toBe(true);
      expect(res.decision, secretPath).toBe("deny");
    }
  });
});
