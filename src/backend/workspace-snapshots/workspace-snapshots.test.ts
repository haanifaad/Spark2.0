import { afterEach, describe, expect, test } from "bun:test";
import { DatabaseSync } from "node:sqlite";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrateOpenBotDatabase } from "../openbot-database-schema";
import { resolveContainedPath, sha256Bytes } from "./blob-store";
import { resolveGitBinary, runGit } from "./git-exec";
import { revertSnapshotFile, revertSnapshotTurn } from "./rollback";
import { WorkspaceSnapshotStore } from "./snapshot-store";

const tempDirs: string[] = [];

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function makeDb(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  migrateOpenBotDatabase(db);
  return db;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  }
});

describe("Plan 023 — Workspace Snapshot & Rollback Engine", () => {
  test("Shadow mode captures added, modified, deleted, binary, and >2MB diffs and rolls back safely", async () => {
    const root = await makeTempDir("spark-shadow-ws-");
    const blobs = await makeTempDir("spark-shadow-blobs-");
    const workspace = join(root, "ws");
    await mkdir(workspace, { recursive: true });
    await mkdir(join(workspace, "node_modules", "pkg"), { recursive: true });

    await writeFile(join(workspace, "keep.txt"), "line1\nline2\nline3\n", "utf8");
    await writeFile(join(workspace, "remove.txt"), "goodbye\n", "utf8");
    await writeFile(join(workspace, "node_modules", "pkg", "ignored.js"), "ignored\n", "utf8");

    const db = makeDb();
    try {
      const store = new WorkspaceSnapshotStore(db, blobs);
      const pending = await store.beginTurnSnapshot({
        turnId: "turn-shadow-1",
        agentId: "agent-1",
        threadId: "thread-1",
        workspaceRoot: workspace,
      });
      expect(pending.preState.mode).toBe("shadow");

      // Edits during the turn
      await writeFile(join(workspace, "keep.txt"), "line1\nline2-edited\nline3\nline4\n", "utf8");
      await rm(join(workspace, "remove.txt"));
      await writeFile(join(workspace, "created.txt"), "hello world\n", "utf8");
      await writeFile(join(workspace, "binary.bin"), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01]));
      await writeFile(join(workspace, "huge.txt"), Buffer.alloc(2 * 1024 * 1024 + 32, 0x61));
      await writeFile(join(workspace, "node_modules", "pkg", "ignored2.js"), "still ignored\n", "utf8");

      const detail = await store.finishTurnSnapshot(pending);
      expect(detail.summary.mode).toBe("shadow");
      expect(detail.summary.filesChanged).toBe(5);
      expect(detail.files.some((file) => file.relPath.includes("node_modules"))).toBe(false);

      const keepEntry = detail.files.find((file) => file.relPath === "keep.txt");
      expect(keepEntry?.status).toBe("modified");
      expect(keepEntry?.additions).toBe(2);
      expect(keepEntry?.deletions).toBe(1);
      expect(keepEntry?.diffText).toContain("-line2");
      expect(keepEntry?.diffText).toContain("+line2-edited");

      const binEntry = detail.files.find((file) => file.relPath === "binary.bin");
      expect(binEntry?.isBinary).toBe(true);
      expect(binEntry?.omitted).toBe(true);
      expect(binEntry?.diffText).toBeNull();

      const hugeEntry = detail.files.find((file) => file.relPath === "huge.txt");
      expect(hugeEntry?.omitted).toBe(true);
      expect(hugeEntry?.diffText).toBeNull();

      // Simulate external user edit creating a conflict
      await writeFile(join(workspace, "keep.txt"), "user-edited-after-turn\n", "utf8");
      const conflictRes = await revertSnapshotTurn(store, { turnId: "turn-shadow-1" });
      expect(conflictRes).toEqual({ status: "conflict", conflictingPaths: ["keep.txt"] });
      // Other files must remain untouched when whole-turn revert detects conflict
      expect(await readFile(join(workspace, "created.txt"), "utf8")).toBe("hello world\n");

      // Revert single unmodified file
      const singleRes = await revertSnapshotFile(store, { turnId: "turn-shadow-1", relPath: "remove.txt" });
      expect(singleRes).toEqual({ status: "reverted", filesReverted: 1 });
      expect(await readFile(join(workspace, "remove.txt"), "utf8")).toBe("goodbye\n");

      // Force whole-turn revert
      const forcedRes = await revertSnapshotTurn(store, { turnId: "turn-shadow-1", force: true });
      expect(forcedRes).toEqual({ status: "reverted", filesReverted: 5 });
      expect(await readFile(join(workspace, "keep.txt"), "utf8")).toBe("line1\nline2\nline3\n");
      expect(await readFile(join(workspace, "remove.txt"), "utf8")).toBe("goodbye\n");
      await expect(readFile(join(workspace, "created.txt"), "utf8")).rejects.toThrow();
    } finally {
      db.close();
    }
  });

  test("Git mode captures turn-only delta without mutating .git/index and rolls back CRLF/non-ASCII files", async () => {
    if (!(await resolveGitBinary())) return;

    const root = await makeTempDir("spark-git-ws-");
    const blobs = await makeTempDir("spark-git-blobs-");
    const repo = join(root, "repo");
    await mkdir(repo, { recursive: true });

    await runGit(repo, ["init"]);
    await runGit(repo, ["config", "user.name", "Spark Test"]);
    await runGit(repo, ["config", "user.email", "spark@example.com"]);
    await runGit(repo, ["config", "core.autocrlf", "false"]);

    await writeFile(join(repo, "tracked.ts"), "export const a = 1;\r\n", "utf8");
    await writeFile(join(repo, "pre-dirty.txt"), "committed\n", "utf8");
    await writeFile(join(repo, ".gitignore"), "ignored.log\n", "utf8");
    await runGit(repo, ["add", "."]);
    await runGit(repo, ["commit", "-m", "initial"]);

    // Pre-existing dirty modification BEFORE turn starts (should NOT appear in turn diff!)
    await writeFile(join(repo, "pre-dirty.txt"), "dirty-before-turn\n", "utf8");
    const indexBefore = sha256Bytes(await readFile(join(repo, ".git", "index")));

    const db = makeDb();
    try {
      const store = new WorkspaceSnapshotStore(db, blobs);
      const pending = await store.beginTurnSnapshot({
        turnId: "turn-git-1",
        agentId: "agent-git",
        threadId: "thread-git",
        workspaceRoot: repo,
      });
      expect(pending.preState.mode).toBe("git");

      // Agent edits tracked.ts (preserving CRLF), adds non-ASCII file, and writes ignored.log
      await writeFile(join(repo, "tracked.ts"), "export const a = 2;\r\nexport const b = 3;\r\n", "utf8");
      await writeFile(join(repo, "café-notes.txt"), "espresso\n", "utf8");
      await writeFile(join(repo, "ignored.log"), "secret log\n", "utf8");

      const detail = await store.finishTurnSnapshot(pending);
      const indexAfter = sha256Bytes(await readFile(join(repo, ".git", "index")));
      expect(indexAfter).toBe(indexBefore);

      const relPaths = detail.files.map((file) => file.relPath);
      expect(relPaths).toEqual(["café-notes.txt", "tracked.ts"]);
      expect(relPaths).not.toContain("pre-dirty.txt");
      expect(relPaths).not.toContain("ignored.log");

      // Re-reading from DB works cleanly
      const loaded = store.getTurnDiff("turn-git-1");
      expect(loaded?.summary.filesChanged).toBe(2);

      // Revert tracked.ts without affecting pre-dirty.txt
      const reverted = await revertSnapshotTurn(store, { turnId: "turn-git-1" });
      expect(reverted).toEqual({ status: "reverted", filesReverted: 2 });
      expect(await readFile(join(repo, "tracked.ts"), "utf8")).toBe("export const a = 1;\r\n");
      expect(await readFile(join(repo, "pre-dirty.txt"), "utf8")).toBe("dirty-before-turn\n");
      await expect(readFile(join(repo, "café-notes.txt"), "utf8")).rejects.toThrow();
    } finally {
      db.close();
    }
  });

  test("Path containment rejects traversal, absolute paths, .git internals, and symlink escapes", async () => {
    const root = await makeTempDir("spark-sec-ws-");
    const workspace = join(root, "workspace");
    const outside = join(root, "outside");
    await mkdir(workspace, { recursive: true });
    await mkdir(outside, { recursive: true });
    await writeFile(join(outside, "secret.txt"), "top-secret", "utf8");

    await expect(resolveContainedPath(workspace, "../outside/secret.txt")).rejects.toThrow();
    await expect(resolveContainedPath(workspace, "sub/../../outside/secret.txt")).rejects.toThrow();
    await expect(resolveContainedPath(workspace, ".git/config")).rejects.toThrow();
    await expect(resolveContainedPath(workspace, "C:\\Windows\\System32\\drivers")).rejects.toThrow();
    await expect(resolveContainedPath(workspace, "/etc/passwd")).rejects.toThrow();
    await expect(resolveContainedPath(workspace, "bad\0name.txt")).rejects.toThrow();

    try {
      await symlink(outside, join(workspace, "escape-link"), process.platform === "win32" ? "junction" : "dir");
      await expect(resolveContainedPath(workspace, "escape-link/secret.txt")).rejects.toThrow();
    } catch {
      // Symlink creation can fail without elevated privilege on some Windows configs; junction covers it above.
    }

    const valid = await resolveContainedPath(workspace, "src/index.ts");
    expect(valid.endsWith(join("workspace", "src", "index.ts"))).toBe(true);
  });

  test("Retention prunes oldest agent snapshots and garbage-collects unreferenced blobs", async () => {
    const root = await makeTempDir("spark-ret-ws-");
    const blobs = await makeTempDir("spark-ret-blobs-");
    const workspace = join(root, "ws");
    await mkdir(workspace, { recursive: true });

    const db = makeDb();
    try {
      const store = new WorkspaceSnapshotStore(db, blobs, { maxPerAgent: 2 });
      for (let i = 1; i <= 4; i += 1) {
        const pending = await store.beginTurnSnapshot({
          turnId: `turn-${i}`,
          agentId: "agent-retention",
          threadId: "thread-retention",
          workspaceRoot: workspace,
        });
        await writeFile(join(workspace, "counter.txt"), `turn-content-${i}\n`, "utf8");
        await store.finishTurnSnapshot(pending);
      }

      const listed = store.listAgentSnapshots("agent-retention", 10);
      expect(listed.map((item) => item.turnId)).toEqual(["turn-4", "turn-3"]);
      expect(store.getTurnDiff("turn-1")).toBeNull();
      expect(store.getTurnDiff("turn-2")).toBeNull();

      // Referenced hashes belong only to turn-3 and turn-4
      const refs = store.referencedBlobHashes();
      expect(refs.size).toBeGreaterThanOrEqual(2);
      expect(refs.size).toBeLessThanOrEqual(3);
    } finally {
      db.close();
    }
  });
});
