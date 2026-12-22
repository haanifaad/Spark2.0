import { realpathSync } from "node:fs";
import { copyFile, mkdtemp, realpath, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import type { SnapshotFileEntry, SnapshotFileStatus } from "@spark/contracts/team-protocol/workspace-diff-v1";
import { isMissingFileError } from "../file-errors";
import { withoutSlashBeforeDrive } from "../workspace-paths";
import {
  isBinaryBytes,
  MAX_INLINE_DIFF_BYTES,
  normalizeRelPath,
  resolveContainedPath,
  type SnapshotBlobStore,
} from "./blob-store";
import { resolveGitBinary, runGit } from "./git-exec";

export interface GitWorktreeInfo {
  topLevel: string;
  gitDir: string;
}

export interface GitPreState {
  mode: "git";
  workspaceRoot: string;
  topLevel: string;
  gitDir: string;
  preTreeSha: string;
}

export interface GitDiffResult {
  files: CapturedSnapshotFile[];
  additions: number;
  deletions: number;
}

export interface CapturedSnapshotFile extends SnapshotFileEntry {
  preBlobPathPresent?: boolean;
}

function canonicalPathSync(path: string): string {
  try {
    return withoutSlashBeforeDrive(realpathSync.native(path));
  } catch {
    return withoutSlashBeforeDrive(resolve(path));
  }
}

function normalizeForCompare(path: string): string {
  const cleaned = withoutSlashBeforeDrive(resolve(path));
  return process.platform === "win32" ? cleaned.toLowerCase() : cleaned;
}

export async function detectGitWorktree(workspaceRoot: string): Promise<GitWorktreeInfo | null> {
  if (!(await resolveGitBinary())) return null;
  try {
    const result = await runGit(workspaceRoot, ["rev-parse", "--show-toplevel", "--git-dir"], {
      allowExitCodes: [0, 128],
    });
    if (result.code !== 0) return null;
    const lines = result.stdout
      .toString("utf8")
      .split(/\r?\n/u)
      .map((line) => line.trim())
      .filter(Boolean);
    const first = lines[0];
    const second = lines[1];
    if (!first || !second) return null;
    const canonicalWorkspace = withoutSlashBeforeDrive(await realpath(workspaceRoot).catch(() => resolve(workspaceRoot)));
    const topLevel = withoutSlashBeforeDrive(await realpath(first).catch(() => resolve(first)));
    const gitDir = resolve(topLevel, withoutSlashBeforeDrive(second));
    const rel = relative(normalizeForCompare(topLevel), normalizeForCompare(canonicalWorkspace));
    if (rel.startsWith("..")) return null;
    return { topLevel, gitDir };
  } catch {
    return null;
  }
}

async function withTempIndex<T>(
  worktree: GitWorktreeInfo,
  seedFromWorkingIndex: boolean,
  work: (tempIndexPath: string) => Promise<T>,
): Promise<T> {
  const tempDir = await mkdtemp(join(tmpdir(), "spark-git-index-"));
  const tempIndex = join(tempDir, "index");
  try {
    if (seedFromWorkingIndex) {
      const liveIndex = join(worktree.gitDir, "index");
      try {
        await copyFile(liveIndex, tempIndex);
      } catch (error) {
        if (!isMissingFileError(error)) throw error;
      }
    }
    return await work(tempIndex);
  } finally {
    await rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

async function snapshotWorktreeAsTree(worktree: GitWorktreeInfo): Promise<string> {
  return await withTempIndex(worktree, true, async (tempIndex) => {
    const env = { GIT_INDEX_FILE: tempIndex };
    await runGit(worktree.topLevel, ["add", "-A", "--", "."], { env });
    const treeResult = await runGit(worktree.topLevel, ["write-tree"], { env });
    const sha = treeResult.stdout.toString("utf8").trim();
    if (!/^[0-9a-f]{40,}$/u.test(sha)) {
      throw new Error(`Unexpected git write-tree output: ${sha}`);
    }
    return sha;
  });
}

export async function captureGitPreState(workspaceRoot: string, worktree: GitWorktreeInfo): Promise<GitPreState> {
  const preTreeSha = await snapshotWorktreeAsTree(worktree);
  return {
    mode: "git",
    workspaceRoot,
    topLevel: worktree.topLevel,
    gitDir: worktree.gitDir,
    preTreeSha,
  };
}

interface ParsedNumstat {
  additions: number;
  deletions: number;
  isBinary: boolean;
}

function parseNulTokens(buffer: Buffer): string[] {
  const raw = buffer.toString("utf8");
  const tokens = raw.split("\0");
  if (tokens.length > 0 && tokens[tokens.length - 1] === "") tokens.pop();
  return tokens;
}

function parseRawDiffTree(stdout: Buffer): Array<{ status: SnapshotFileStatus; relPath: string; previousPath: string | null }> {
  const tokens = parseNulTokens(stdout);
  const entries: Array<{ status: SnapshotFileStatus; relPath: string; previousPath: string | null }> = [];
  for (let i = 0; i < tokens.length; ) {
    const meta = tokens[i++];
    if (!meta || !meta.startsWith(":")) continue;
    const statusToken = meta.slice(meta.lastIndexOf(" ") + 1);
    const code = statusToken[0];
    if (code === "R" || code === "C") {
      const oldPath = tokens[i++] ?? "";
      const newPath = tokens[i++] ?? "";
      if (newPath) {
        entries.push({
          status: code === "R" ? "renamed" : "added",
          relPath: normalizeRelPath(newPath),
          previousPath: code === "R" ? normalizeRelPath(oldPath) : null,
        });
      }
      continue;
    }
    const path = tokens[i++] ?? "";
    if (!path) continue;
    const status: SnapshotFileStatus =
      code === "A" ? "added" : code === "D" ? "deleted" : "modified";
    entries.push({ status, relPath: normalizeRelPath(path), previousPath: null });
  }
  return entries;
}

function parseNumstatZ(stdout: Buffer): Map<string, ParsedNumstat> {
  const tokens = parseNulTokens(stdout);
  const map = new Map<string, ParsedNumstat>();
  for (let i = 0; i < tokens.length; ) {
    const head = tokens[i++];
    if (!head) continue;
    const parts = head.split("\t");
    if (parts.length < 3) continue;
    const addRaw = parts[0] ?? "0";
    const delRaw = parts[1] ?? "0";
    const pathRest = parts[2] ?? "";
    let targetPath = pathRest;
    if (pathRest === "") {
      // Rename/copy entry in -z --numstat: two NUL-terminated paths follow
      i += 1;
      targetPath = tokens[i++] ?? "";
    }
    const isBinary = addRaw === "-" || delRaw === "-";
    map.set(normalizeRelPath(targetPath), {
      additions: isBinary ? 0 : Number.parseInt(addRaw, 10) || 0,
      deletions: isBinary ? 0 : Number.parseInt(delRaw, 10) || 0,
      isBinary,
    });
  }
  return map;
}

function workspaceRelativeFromTopLevel(
  workspaceRoot: string,
  topLevel: string,
  repoRelPath: string,
): string | null {
  const canonicalWorkspace = canonicalPathSync(workspaceRoot);
  const canonicalTopLevel = canonicalPathSync(topLevel);
  const abs = resolve(canonicalTopLevel, repoRelPath);
  const rel = normalizeRelPath(relative(canonicalWorkspace, abs));
  if (!rel || rel.startsWith("..") || rel.startsWith("/")) return null;
  return rel;
}

async function readGitTreeBlob(topLevel: string, treeSha: string, repoRelPath: string): Promise<Buffer | null> {
  const result = await runGit(topLevel, ["cat-file", "blob", `${treeSha}:${repoRelPath}`], {
    allowExitCodes: [0, 128],
    maxStdoutBytes: 32 * 1024 * 1024,
  });
  if (result.code !== 0) return null;
  return result.stdout;
}

export async function captureGitPostDiff(preState: GitPreState, blobStore: SnapshotBlobStore): Promise<GitDiffResult> {
  const worktree: GitWorktreeInfo = { topLevel: preState.topLevel, gitDir: preState.gitDir };
  const postTreeSha = await snapshotWorktreeAsTree(worktree);
  if (postTreeSha === preState.preTreeSha) {
    return { files: [], additions: 0, deletions: 0 };
  }

  const rawResult = await runGit(worktree.topLevel, [
    "diff-tree",
    "-r",
    "-M",
    "-z",
    "--raw",
    preState.preTreeSha,
    postTreeSha,
  ]);
  const numstatResult = await runGit(worktree.topLevel, [
    "diff-tree",
    "-r",
    "-M",
    "-z",
    "--numstat",
    preState.preTreeSha,
    postTreeSha,
  ]);

  const rawEntries = parseRawDiffTree(rawResult.stdout);
  const numstatMap = parseNumstatZ(numstatResult.stdout);

  const files: CapturedSnapshotFile[] = [];
  let totalAdditions = 0;
  let totalDeletions = 0;

  for (const entry of rawEntries) {
    const workspaceRel = workspaceRelativeFromTopLevel(preState.workspaceRoot, worktree.topLevel, entry.relPath);
    if (!workspaceRel) continue;

    let previousWorkspaceRel: string | null = null;
    if (entry.previousPath) {
      previousWorkspaceRel = workspaceRelativeFromTopLevel(
        preState.workspaceRoot,
        worktree.topLevel,
        entry.previousPath,
      );
      if (!previousWorkspaceRel) continue;
    }

    const stats = numstatMap.get(entry.relPath) ?? { additions: 0, deletions: 0, isBinary: false };
    let preHash: string | null = null;
    let postHash: string | null = null;
    let isBinary = stats.isBinary;

    if (entry.status !== "added") {
      const oldRepoPath = entry.previousPath ?? entry.relPath;
      const preBytes = await readGitTreeBlob(worktree.topLevel, preState.preTreeSha, oldRepoPath);
      if (preBytes) {
        if (!isBinary && isBinaryBytes(preBytes)) isBinary = true;
        preHash = await blobStore.writeBytes(preBytes);
      }
    }

    if (entry.status !== "deleted") {
      try {
        const contained = await resolveContainedPath(preState.workspaceRoot, workspaceRel);
        const fileStat = await stat(contained);
        if (fileStat.isFile()) {
          const stored = await blobStore.storeFile(contained);
          postHash = stored.hash;
          if (!isBinary && stored.isBinary) isBinary = true;
        }
      } catch {
        postHash = null;
      }
    }

    let omitted = isBinary;
    let diffText: string | null = null;
    if (!isBinary) {
      const diffPaths = entry.previousPath ? [entry.previousPath, entry.relPath] : [entry.relPath];
      const diffRes = await runGit(
        worktree.topLevel,
        ["diff", "--no-color", "--unified=3", preState.preTreeSha, postTreeSha, "--", ...diffPaths],
        { allowExitCodes: [0, 1], maxStdoutBytes: MAX_INLINE_DIFF_BYTES + 1024 },
      ).catch(() => null);

      if (!diffRes || diffRes.stdout.length > MAX_INLINE_DIFF_BYTES) {
        omitted = true;
      } else {
        diffText = diffRes.stdout.toString("utf8");
      }
    }

    totalAdditions += stats.additions;
    totalDeletions += stats.deletions;
    files.push({
      relPath: workspaceRel,
      status: entry.status,
      previousPath: previousWorkspaceRel,
      additions: stats.additions,
      deletions: stats.deletions,
      isBinary,
      omitted,
      preHash,
      postHash,
      diffText,
    });
  }

  return { files, additions: totalAdditions, deletions: totalDeletions };
}
