import { mkdir, rename, stat, unlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { RevertOutcome, SnapshotFileEntry } from "@spark/contracts/team-protocol/workspace-diff-v1";
import { isMissingFileError } from "../file-errors";
import { normalizeRelPath, resolveContainedPath, sha256File, type SnapshotBlobStore } from "./blob-store";
import type { WorkspaceSnapshotStore } from "./snapshot-store";

export interface RevertFileRequest {
  turnId: string;
  relPath: string;
  force?: boolean;
}

export interface RevertTurnRequest {
  turnId: string;
  force?: boolean;
}

interface ValidatedRevertTarget {
  entry: SnapshotFileEntry;
  targetPath: string;
  previousPath: string | null;
}

function isFileLockError(error: unknown): boolean {
  if (!(error instanceof Error) || !("code" in error)) return false;
  const code = String((error as NodeJS.ErrnoException).code);
  return code === "EBUSY" || code === "EPERM" || code === "EACCES";
}

function formatRevertIoError(relPath: string, error: unknown): Error {
  if (isFileLockError(error)) {
    const code = (error as NodeJS.ErrnoException).code;
    return new Error(`Cannot revert "${relPath}" because the file is locked or read-only (${code}).`);
  }
  return error instanceof Error ? error : new Error(String(error));
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch (error) {
    if (isMissingFileError(error)) return false;
    throw error;
  }
}

async function hasConflict(target: ValidatedRevertTarget): Promise<boolean> {
  const { entry, targetPath, previousPath } = target;
  const exists = await fileExists(targetPath);

  if (entry.status === "deleted") {
    return exists;
  }

  if (entry.status === "renamed" && previousPath && (await fileExists(previousPath))) {
    return true;
  }

  if (!exists) {
    return entry.postHash !== null;
  }
  if (!entry.postHash) return true;

  const currentHash = await sha256File(targetPath);
  return currentHash !== entry.postHash;
}

async function writeBlobAtomically(targetPath: string, bytes: Buffer): Promise<void> {
  const dir = dirname(targetPath);
  await mkdir(dir, { recursive: true });
  const tempPath = join(dir, `.spark-revert-${process.pid}-${Date.now()}.tmp`);
  await writeFile(tempPath, bytes);
  try {
    await rename(tempPath, targetPath);
  } catch (error) {
    await unlink(tempPath).catch(() => undefined);
    throw error;
  }
}

async function validateTarget(workspaceRoot: string, entry: SnapshotFileEntry): Promise<ValidatedRevertTarget> {
  const targetPath = await resolveContainedPath(workspaceRoot, entry.relPath);
  const previousPath = entry.previousPath
    ? await resolveContainedPath(workspaceRoot, entry.previousPath)
    : null;
  return { entry, targetPath, previousPath };
}

async function applySingleRevert(blobStore: SnapshotBlobStore, target: ValidatedRevertTarget): Promise<void> {
  const { entry, targetPath, previousPath } = target;
  try {
    if (entry.status === "added") {
      try {
        await unlink(targetPath);
      } catch (error) {
        if (!isMissingFileError(error)) throw error;
      }
      return;
    }

    if (!entry.preHash) {
      throw new Error(`Missing pre-turn blob hash for "${entry.relPath}".`);
    }
    const preBytes = await blobStore.readBlob(entry.preHash);

    if (entry.status === "renamed") {
      if (!previousPath) {
        throw new Error(`Missing previousPath for renamed file "${entry.relPath}".`);
      }
      await writeBlobAtomically(previousPath, preBytes);
      try {
        await unlink(targetPath);
      } catch (error) {
        if (!isMissingFileError(error)) throw error;
      }
      return;
    }

    await writeBlobAtomically(targetPath, preBytes);
  } catch (error) {
    throw formatRevertIoError(entry.relPath, error);
  }
}

export async function revertSnapshotFile(
  store: WorkspaceSnapshotStore,
  request: RevertFileRequest,
): Promise<RevertOutcome> {
  const detail = store.getTurnDiff(request.turnId);
  if (!detail) return { status: "not-found" };

  const normalizedPath = normalizeRelPath(request.relPath);
  const entry = detail.files.find((file) => file.relPath === normalizedPath);
  if (!entry) return { status: "not-found" };

  const target = await validateTarget(detail.summary.workspaceRoot, entry);
  if (!request.force && (await hasConflict(target))) {
    return { status: "conflict", conflictingPaths: [entry.relPath] };
  }

  await applySingleRevert(store.blobStore, target);
  return { status: "reverted", filesReverted: 1 };
}

export async function revertSnapshotTurn(
  store: WorkspaceSnapshotStore,
  request: RevertTurnRequest,
): Promise<RevertOutcome> {
  const detail = store.getTurnDiff(request.turnId);
  if (!detail) return { status: "not-found" };

  const targets: ValidatedRevertTarget[] = [];
  for (const entry of detail.files) {
    targets.push(await validateTarget(detail.summary.workspaceRoot, entry));
  }

  if (!request.force) {
    const conflictingPaths: string[] = [];
    for (const target of targets) {
      if (await hasConflict(target)) {
        conflictingPaths.push(target.entry.relPath);
      }
    }
    if (conflictingPaths.length > 0) {
      return { status: "conflict", conflictingPaths };
    }
  }

  for (const target of targets) {
    await applySingleRevert(store.blobStore, target);
  }
  return { status: "reverted", filesReverted: targets.length };
}
