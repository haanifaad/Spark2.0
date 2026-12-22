import { lstat, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { SnapshotFileEntry } from "@spark/contracts/team-protocol/workspace-diff-v1";
import {
  isBinaryBytes,
  MAX_INLINE_DIFF_BYTES,
  MAX_SNAPSHOT_BLOB_BYTES,
  normalizeRelPath,
  sha256File,
  type SnapshotBlobStore,
} from "./blob-store";

export const MAX_SHADOW_FILES = 5_000;
export const MAX_SHADOW_TOTAL_BYTES = 200 * 1024 * 1024;
const MAX_LCS_LINES = 4_000;

const IGNORED_DIRS = new Set([".git", "node_modules", "dist", "out", ".openbot-build"]);

interface ShadowFileRecord {
  hash: string;
  size: number;
  isBinary: boolean;
  storedBlob: boolean;
}

export interface ShadowPreState {
  mode: "shadow";
  workspaceRoot: string;
  files: Map<string, ShadowFileRecord>;
  truncated: boolean;
}

export interface ShadowDiffResult {
  files: SnapshotFileEntry[];
  additions: number;
  deletions: number;
  truncated: boolean;
}

async function walkShadowFiles(
  workspaceRoot: string,
  blobStore: SnapshotBlobStore,
  storeSmallBlobs: boolean,
): Promise<{ files: Map<string, ShadowFileRecord>; truncated: boolean }> {
  const files = new Map<string, ShadowFileRecord>();
  let totalBytes = 0;
  let truncated = false;

  async function visit(currentDir: string, relPrefix: string): Promise<void> {
    if (truncated) return;
    const entries = await readdir(currentDir, { withFileTypes: true }).catch(() => []);
    entries.sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      if (truncated) return;
      if (IGNORED_DIRS.has(entry.name)) continue;
      if (entry.isSymbolicLink()) continue;

      const absPath = join(currentDir, entry.name);
      const relPath = normalizeRelPath(relPrefix ? `${relPrefix}/${entry.name}` : entry.name);
      const info = await lstat(absPath).catch(() => null);
      if (!info || info.isSymbolicLink()) continue;

      if (info.isDirectory()) {
        await visit(absPath, relPath);
        continue;
      }
      if (!info.isFile()) continue;

      if (files.size >= MAX_SHADOW_FILES || totalBytes + info.size > MAX_SHADOW_TOTAL_BYTES) {
        truncated = true;
        return;
      }

      totalBytes += info.size;
      if (storeSmallBlobs && info.size <= MAX_SNAPSHOT_BLOB_BYTES) {
        const stored = await blobStore.storeFile(absPath);
        files.set(relPath, stored);
      } else {
        const hash = await sha256File(absPath);
        const prefix = await readPrefixBinary(absPath);
        files.set(relPath, { hash, size: info.size, isBinary: prefix, storedBlob: false });
      }
    }
  }

  await visit(workspaceRoot, "");
  return { files, truncated };
}

async function readPrefixBinary(filePath: string): Promise<boolean> {
  const bytes = await readFile(filePath).catch(() => Buffer.alloc(0));
  return isBinaryBytes(bytes);
}

function splitLines(text: string): string[] {
  if (text.length === 0) return [];
  const normalized = text.replace(/\r\n/gu, "\n");
  const lines = normalized.split("\n");
  if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

interface DiffLineOp {
  type: "context" | "del" | "add";
  line: string;
}

function buildLineOps(oldLines: readonly string[], newLines: readonly string[]): DiffLineOp[] {
  const m = oldLines.length;
  const n = newLines.length;
  const cols = n + 1;
  const dp = new Uint32Array((m + 1) * cols);

  for (let i = m - 1; i >= 0; i -= 1) {
    const rowOff = i * cols;
    const nextOff = (i + 1) * cols;
    for (let j = n - 1; j >= 0; j -= 1) {
      dp[rowOff + j] =
        oldLines[i] === newLines[j]
          ? 1 + (dp[nextOff + j + 1] ?? 0)
          : Math.max(dp[nextOff + j] ?? 0, dp[rowOff + j + 1] ?? 0);
    }
  }

  const ops: DiffLineOp[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    const oldLine = oldLines[i] ?? "";
    const newLine = newLines[j] ?? "";
    if (oldLine === newLine) {
      ops.push({ type: "context", line: oldLine });
      i += 1;
      j += 1;
    } else if ((dp[(i + 1) * cols + j] ?? 0) >= (dp[i * cols + j + 1] ?? 0)) {
      ops.push({ type: "del", line: oldLine });
      i += 1;
    } else {
      ops.push({ type: "add", line: newLine });
      j += 1;
    }
  }
  while (i < m) {
    ops.push({ type: "del", line: oldLines[i++] ?? "" });
  }
  while (j < n) {
    ops.push({ type: "add", line: newLines[j++] ?? "" });
  }
  return ops;
}

function formatUnifiedDiff(
  relPath: string,
  oldLines: readonly string[],
  newLines: readonly string[],
  isNew: boolean,
  isDeleted: boolean,
): { diffText: string; additions: number; deletions: number } {
  const ops = buildLineOps(oldLines, newLines);
  let additions = 0;
  let deletions = 0;
  for (const op of ops) {
    if (op.type === "add") additions += 1;
    else if (op.type === "del") deletions += 1;
  }

  const headerOld = isNew ? "--- /dev/null" : `--- a/${relPath}`;
  const headerNew = isDeleted ? "+++ /dev/null" : `+++ b/${relPath}`;
  const body = ops.map((op) => (op.type === "add" ? `+${op.line}` : op.type === "del" ? `-${op.line}` : ` ${op.line}`));
  const hunk = `@@ -${oldLines.length > 0 ? 1 : 0},${oldLines.length} +${newLines.length > 0 ? 1 : 0},${newLines.length} @@`;
  return {
    diffText: [headerOld, headerNew, hunk, ...body].join("\n"),
    additions,
    deletions,
  };
}

export async function captureShadowPreState(
  workspaceRoot: string,
  blobStore: SnapshotBlobStore,
): Promise<ShadowPreState> {
  const walked = await walkShadowFiles(workspaceRoot, blobStore, true);
  return {
    mode: "shadow",
    workspaceRoot,
    files: walked.files,
    truncated: walked.truncated,
  };
}

export async function captureShadowPostDiff(
  preState: ShadowPreState,
  blobStore: SnapshotBlobStore,
): Promise<ShadowDiffResult> {
  const postWalked = await walkShadowFiles(preState.workspaceRoot, blobStore, false);
  const allPaths = new Set<string>([...preState.files.keys(), ...postWalked.files.keys()]);
  const sortedPaths = [...allPaths].sort((a, b) => a.localeCompare(b));

  const files: SnapshotFileEntry[] = [];
  let totalAdditions = 0;
  let totalDeletions = 0;

  for (const relPath of sortedPaths) {
    const pre = preState.files.get(relPath);
    const post = postWalked.files.get(relPath);

    if (pre && post && pre.hash === post.hash) continue;

    let postHash: string | null = post?.hash ?? null;
    let isBinary = Boolean(pre?.isBinary || post?.isBinary);
    let postBytes: Buffer | null = null;
    if (post) {
      const absPath = join(preState.workspaceRoot, relPath);
      const stored = await blobStore.storeFile(absPath);
      postHash = stored.hash;
      isBinary = isBinary || stored.isBinary;
      if (!isBinary && stored.size <= MAX_INLINE_DIFF_BYTES && stored.storedBlob) {
        postBytes = await blobStore.readBlob(stored.hash);
      }
    }

    const preHash = pre?.hash ?? null;
    let preBytes: Buffer | null = null;
    if (pre && pre.storedBlob && !isBinary && pre.size <= MAX_INLINE_DIFF_BYTES) {
      preBytes = await blobStore.readBlob(pre.hash).catch(() => null);
    }

    let additions = 0;
    let deletions = 0;
    let omitted = isBinary || (pre?.size ?? 0) > MAX_INLINE_DIFF_BYTES || (post?.size ?? 0) > MAX_INLINE_DIFF_BYTES;
    let diffText: string | null = null;

    if (!omitted) {
      const oldLines = preBytes ? splitLines(preBytes.toString("utf8")) : [];
      const newLines = postBytes ? splitLines(postBytes.toString("utf8")) : [];
      if (oldLines.length + newLines.length > MAX_LCS_LINES) {
        omitted = true;
      } else {
        const formatted = formatUnifiedDiff(relPath, oldLines, newLines, !pre, !post);
        if (Buffer.byteLength(formatted.diffText, "utf8") > MAX_INLINE_DIFF_BYTES) {
          omitted = true;
        } else {
          diffText = formatted.diffText;
          additions = formatted.additions;
          deletions = formatted.deletions;
        }
      }
    }

    totalAdditions += additions;
    totalDeletions += deletions;
    files.push({
      relPath,
      status: !pre ? "added" : !post ? "deleted" : "modified",
      previousPath: null,
      additions,
      deletions,
      isBinary,
      omitted,
      preHash,
      postHash,
      diffText,
    });
  }

  return {
    files,
    additions: totalAdditions,
    deletions: totalDeletions,
    truncated: preState.truncated || postWalked.truncated,
  };
}
