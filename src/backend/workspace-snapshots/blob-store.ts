import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, readdir, readFile, realpath, rename, stat, unlink, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { isMissingFileError } from "../file-errors";
import { withoutSlashBeforeDrive } from "../workspace-paths";

const SHA256_PATTERN = /^[0-9a-f]{64}$/u;
const BINARY_SAMPLE_BYTES = 8192;

export const MAX_INLINE_DIFF_BYTES = 2 * 1024 * 1024;
export const MAX_SNAPSHOT_BLOB_BYTES = 25 * 1024 * 1024;

export function sha256Bytes(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

export async function sha256File(filePath: string): Promise<string> {
  return await new Promise<string>((resolveHash, rejectHash) => {
    const hash = createHash("sha256");
    const stream = createReadStream(filePath);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("error", rejectHash);
    stream.on("end", () => resolveHash(hash.digest("hex")));
  });
}

export function isBinaryBytes(bytes: Uint8Array): boolean {
  const limit = Math.min(bytes.length, BINARY_SAMPLE_BYTES);
  for (let i = 0; i < limit; i += 1) {
    if (bytes[i] === 0) return true;
  }
  return false;
}

export async function isBinaryFile(filePath: string): Promise<boolean> {
  const handle = await readFile(filePath);
  return isBinaryBytes(handle.subarray(0, BINARY_SAMPLE_BYTES));
}

export function normalizeRelPath(relPath: string): string {
  return relPath.replaceAll("\\", "/").replace(/^\.\//u, "");
}

function normalizePathForCompare(path: string): string {
  const cleaned = withoutSlashBeforeDrive(resolve(path));
  return process.platform === "win32" ? cleaned.toLowerCase() : cleaned;
}

function isContainedInNormalizedRoot(root: string, candidate: string): boolean {
  const rel = relative(root, candidate);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

async function resolveExistingAncestorRealpath(targetPath: string): Promise<{ ancestor: string; tail: string[] }> {
  const tail: string[] = [];
  let cursor = resolve(withoutSlashBeforeDrive(targetPath));
  while (true) {
    try {
      const resolved = await realpath(cursor);
      return { ancestor: resolved, tail };
    } catch (error) {
      if (!isMissingFileError(error)) throw error;
      const parent = dirname(cursor);
      if (parent === cursor) throw error;
      tail.unshift(cursor.slice(parent.length + (parent.endsWith(sep) ? 0 : 1)));
      cursor = parent;
    }
  }
}

export async function resolveContainedPath(workspaceRoot: string, rawRelPath: string): Promise<string> {
  if (!rawRelPath || rawRelPath.includes("\0")) {
    throw new Error(`Invalid snapshot relative path: ${JSON.stringify(rawRelPath)}`);
  }
  const normalized = normalizeRelPath(rawRelPath);
  if (
    isAbsolute(rawRelPath) ||
    isAbsolute(normalized) ||
    /^[A-Za-z]:/u.test(normalized) ||
    normalized.startsWith("/") ||
    normalized.startsWith("\\")
  ) {
    throw new Error(`Refusing non-relative path: ${rawRelPath}`);
  }
  const segments = normalized.split("/").filter((segment) => segment.length > 0 && segment !== ".");
  if (segments.length === 0 || segments.some((segment) => segment === "..")) {
    throw new Error(`Refusing path traversal: ${rawRelPath}`);
  }
  if (segments[0] === ".git") {
    throw new Error(`Refusing access inside .git directory: ${rawRelPath}`);
  }

  const rootResolved = await realpath(withoutSlashBeforeDrive(workspaceRoot));
  const candidate = resolve(rootResolved, ...segments);
  const { ancestor, tail } = await resolveExistingAncestorRealpath(candidate);
  const effectiveTarget = tail.length > 0 ? join(ancestor, ...tail) : ancestor;

  if (!isContainedInNormalizedRoot(normalizePathForCompare(rootResolved), normalizePathForCompare(effectiveTarget))) {
    throw new Error(`Refusing symlink or path escape outside workspace: ${rawRelPath}`);
  }
  return candidate;
}

export class SnapshotBlobStore {
  constructor(private readonly blobsDir: string) {}

  blobPath(hash: string): string {
    if (!SHA256_PATTERN.test(hash)) {
      throw new Error(`Invalid blob hash: ${hash}`);
    }
    return join(this.blobsDir, hash.slice(0, 2), hash);
  }

  async writeBytes(bytes: Uint8Array): Promise<string> {
    const hash = sha256Bytes(bytes);
    const target = this.blobPath(hash);
    try {
      await stat(target);
      return hash;
    } catch (error) {
      if (!isMissingFileError(error)) throw error;
    }
    const dir = dirname(target);
    await mkdir(dir, { recursive: true });
    const tempPath = join(dir, `${hash}.${process.pid}.${Date.now()}.tmp`);
    await writeFile(tempPath, bytes);
    try {
      await rename(tempPath, target);
    } catch (error) {
      await unlink(tempPath).catch(() => undefined);
      try {
        await stat(target);
      } catch {
        throw error;
      }
    }
    return hash;
  }

  async storeFile(filePath: string): Promise<{ hash: string; size: number; isBinary: boolean; storedBlob: boolean }> {
    const info = await stat(filePath);
    if (info.size > MAX_SNAPSHOT_BLOB_BYTES) {
      const hash = await sha256File(filePath);
      const isBinary = await isBinaryFilePrefix(filePath);
      return { hash, size: info.size, isBinary, storedBlob: false };
    }
    const bytes = await readFile(filePath);
    const hash = await this.writeBytes(bytes);
    return { hash, size: bytes.length, isBinary: isBinaryBytes(bytes), storedBlob: true };
  }

  async readBlob(hash: string): Promise<Buffer> {
    return await readFile(this.blobPath(hash));
  }

  async hasBlob(hash: string): Promise<boolean> {
    try {
      await stat(this.blobPath(hash));
      return true;
    } catch (error) {
      if (isMissingFileError(error)) return false;
      throw error;
    }
  }

  async pruneUnreferenced(referencedHashes: ReadonlySet<string>): Promise<number> {
    let removed = 0;
    let shards: string[];
    try {
      shards = await readdir(this.blobsDir);
    } catch (error) {
      if (isMissingFileError(error)) return 0;
      throw error;
    }
    for (const shard of shards) {
      const shardDir = join(this.blobsDir, shard);
      let entries: string[];
      try {
        entries = await readdir(shardDir);
      } catch {
        continue;
      }
      for (const entry of entries) {
        if (SHA256_PATTERN.test(entry) && referencedHashes.has(entry)) continue;
        await unlink(join(shardDir, entry)).catch(() => undefined);
        if (SHA256_PATTERN.test(entry)) removed += 1;
      }
    }
    return removed;
  }
}

async function isBinaryFilePrefix(filePath: string): Promise<boolean> {
  return await new Promise<boolean>((resolveBinary, rejectBinary) => {
    const stream = createReadStream(filePath, { start: 0, end: BINARY_SAMPLE_BYTES - 1 });
    let binary = false;
    stream.on("data", (chunk) => {
      if (!binary && isBinaryBytes(typeof chunk === "string" ? Buffer.from(chunk) : chunk)) {
        binary = true;
      }
    });
    stream.on("error", rejectBinary);
    stream.on("end", () => resolveBinary(binary));
  });
}
