import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { ProjectWorktreeDiff, ProjectWorktreeEntry } from "@spark/contracts/ipc-projects";
import { runGit } from "../workspace-snapshots/git-exec";

function slugifyName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48) || "task";
}

export async function listProjectWorktrees(repoPath: string): Promise<ProjectWorktreeEntry[]> {
  const result = await runGit(repoPath, ["worktree", "list", "--porcelain"], { allowExitCodes: [0, 128] });
  if (result.code !== 0) return [];
  const text = result.stdout.toString("utf8");
  const blocks = text.split(/\r?\n\r?\n/u).filter((b) => b.trim().length > 0);
  const entries: ProjectWorktreeEntry[] = [];
  for (const [index, block] of blocks.entries()) {
    let wtPath = "";
    let head = "";
    let branch: string | null = null;
    for (const line of block.split(/\r?\n/u)) {
      if (line.startsWith("worktree ")) wtPath = line.slice("worktree ".length).trim();
      else if (line.startsWith("HEAD ")) head = line.slice("HEAD ".length).trim().slice(0, 8);
      else if (line.startsWith("branch ")) {
        branch = line.slice("branch ".length).trim().replace(/^refs\/heads\//, "");
      }
    }
    if (wtPath) {
      entries.push({ path: resolve(wtPath), head, branch, isMain: index === 0 });
    }
  }
  return entries;
}

function normalizeComparablePath(target: string): string {
  const resolved = resolve(target);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

export async function isRegisteredProjectWorktree(repoPath: string, worktreePath: string): Promise<boolean> {
  const targetKey = normalizeComparablePath(worktreePath);
  const worktrees = await listProjectWorktrees(repoPath);
  return worktrees.some((entry) => normalizeComparablePath(entry.path) === targetKey);
}

function assertValidBaseBranch(baseBranch: string): string {
  const trimmed = baseBranch.trim();
  if (trimmed.startsWith("-") || !/^[A-Za-z0-9._/@-]+$/.test(trimmed)) {
    throw new Error("Invalid base branch name.");
  }
  return trimmed;
}

export async function createProjectWorktree(
  repoPath: string,
  name: string,
  baseBranch?: string | null,
): Promise<ProjectWorktreeEntry> {
  const slug = slugifyName(name);
  const rootDir = join(resolve(repoPath), ".spark-worktrees");
  await mkdir(rootDir, { recursive: true });
  const targetPath = join(rootDir, slug);
  const branchName = `spark/${slug}`;
  const args = ["worktree", "add", "-b", branchName, targetPath];
  if (baseBranch?.trim()) args.push(assertValidBaseBranch(baseBranch));
  await runGit(repoPath, args);
  const headRes = await runGit(targetPath, ["rev-parse", "--short", "HEAD"], { allowExitCodes: [0, 128] });
  return {
    path: targetPath,
    head: headRes.code === 0 ? headRes.stdout.toString("utf8").trim() : "",
    branch: branchName,
    isMain: false,
  };
}

export async function getProjectWorktreeDiff(worktreePath: string): Promise<ProjectWorktreeDiff> {
  const statusRes = await runGit(worktreePath, ["status", "--short"], { allowExitCodes: [0, 128] });
  const diffRes = await runGit(worktreePath, ["diff", "--stat"], { allowExitCodes: [0, 128] });
  const statusLines =
    statusRes.code === 0
      ? statusRes.stdout
          .toString("utf8")
          .split(/\r?\n/u)
          .map((l) => l.trimEnd())
          .filter(Boolean)
      : [];
  const diffText = diffRes.code === 0 ? diffRes.stdout.toString("utf8").slice(0, 16_000) : "";
  return { worktreePath, statusLines, diffText };
}

export interface ProjectWorktreeMergeResult {
  merged: boolean;
  branch: string;
  commit: string | null;
  conflictFiles: string[];
  summary: string;
}

export async function mergeProjectWorktree(
  repoPath: string,
  worktreePath: string,
): Promise<ProjectWorktreeMergeResult> {
  const resolvedRepo = resolve(repoPath);
  const resolvedTarget = resolve(worktreePath);
  const registered = await isRegisteredProjectWorktree(resolvedRepo, resolvedTarget);
  if (!registered || normalizeComparablePath(resolvedTarget) === normalizeComparablePath(resolvedRepo)) {
    throw new Error("Worktree path does not belong to this project or is the main checkout.");
  }

  const branchRes = await runGit(resolvedTarget, ["rev-parse", "--abbrev-ref", "HEAD"], {
    allowExitCodes: [0, 128],
  });
  const branch = branchRes.code === 0 ? branchRes.stdout.toString("utf8").trim() : "";
  if (!branch || branch === "HEAD") {
    throw new Error("Cannot merge a detached HEAD worktree.");
  }

  // Refuse to overwrite uncommitted user changes in either checkout.
  // Exclude SPARK's own managed .spark-worktrees/ folder inside the repo root.
  const mainStatus = await runGit(resolvedRepo, ["status", "--porcelain", "--", ".", ":(exclude).spark-worktrees"], {
    allowExitCodes: [0, 128],
  });
  if (mainStatus.code === 0 && mainStatus.stdout.toString("utf8").trim().length > 0) {
    throw new Error("Main project checkout has uncommitted changes. Commit or stash them before merging a worktree.");
  }
  const wtStatus = await runGit(resolvedTarget, ["status", "--porcelain"], { allowExitCodes: [0, 128] });
  if (wtStatus.code === 0 && wtStatus.stdout.toString("utf8").trim().length > 0) {
    throw new Error(`Worktree branch "${branch}" has uncommitted changes. Commit them before merging.`);
  }

  const mergeRes = await runGit(resolvedRepo, ["merge", "--no-ff", "--no-edit", "--", branch], {
    allowExitCodes: [0, 1, 128],
  });
  if (mergeRes.code !== 0) {
    const conflictsRes = await runGit(resolvedRepo, ["diff", "--name-only", "--diff-filter=U"], {
      allowExitCodes: [0, 128],
    });
    const conflictFiles =
      conflictsRes.code === 0
        ? conflictsRes.stdout
            .toString("utf8")
            .split(/\r?\n/u)
            .map((line) => line.trim())
            .filter(Boolean)
        : [];
    await runGit(resolvedRepo, ["merge", "--abort"], { allowExitCodes: [0, 128] });
    const detail = conflictFiles.length > 0
      ? `Conflicts in: ${conflictFiles.join(", ")}.`
      : (String(mergeRes.stderr).trim() || String(mergeRes.stdout).trim() || "Merge failed.");
    return {
      merged: false,
      branch,
      commit: null,
      conflictFiles,
      summary: `Aborted merge of "${branch}" to preserve existing changes. ${detail}`,
    };
  }

  const headRes = await runGit(resolvedRepo, ["rev-parse", "--short", "HEAD"], { allowExitCodes: [0, 128] });
  const commit = headRes.code === 0 ? headRes.stdout.toString("utf8").trim() : null;
  return {
    merged: true,
    branch,
    commit,
    conflictFiles: [],
    summary: `Merged "${branch}" into main checkout${commit ? ` (${commit})` : ""}.`,
  };
}

export async function removeProjectWorktree(repoPath: string, worktreePath: string, force = false): Promise<void> {
  const resolvedTarget = resolve(worktreePath);
  const registered = await isRegisteredProjectWorktree(repoPath, resolvedTarget);
  if (!registered || normalizeComparablePath(resolvedTarget) === normalizeComparablePath(repoPath)) {
    throw new Error("Worktree path does not belong to this project.");
  }
  const args = ["worktree", "remove", ...(force ? ["--force"] : []), "--", resolvedTarget];
  await runGit(repoPath, args);
}
