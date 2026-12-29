import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { redactSecrets } from "@spark/logging";

export const GLOBAL_MEMORY_MAX_LINES = 200;
export const GLOBAL_MEMORY_MAX_BYTES = 24 * 1024;
export const THREAD_MEMORY_MAX_LINES = 100;
export const THREAD_MEMORY_MAX_BYTES = 12 * 1024;

export interface MemoryUndoRecord {
  id: string;
  targetPath: string;
  previousContent: string;
  createdAt: string;
}

export interface MemoryBudgetStatus {
  lines: number;
  bytes: number;
  maxLines: number;
  maxBytes: number;
  ratio: number;
  state: "ok" | "amber" | "red";
  truncatedLines: number;
}

function atomicWriteOwnerOnly(filePath: string, content: string): void {
  mkdirSync(dirname(filePath), { recursive: true, mode: 0o700 });
  const tmpPath = `${filePath}.${randomUUID()}.tmp`;
  writeFileSync(tmpPath, content, { encoding: "utf8", mode: 0o600 });
  renameSync(tmpPath, filePath);
}

export function measureMemoryBudget(content: string, maxLines: number, maxBytes: number): MemoryBudgetStatus {
  const lines = content ? content.split(/\r?\n/).length : 0;
  const bytes = Buffer.byteLength(content, "utf8");
  const ratio = Math.max(lines / maxLines, bytes / maxBytes);
  const state: MemoryBudgetStatus["state"] = ratio >= 1 ? "red" : ratio >= 0.8 ? "amber" : "ok";
  return {
    lines,
    bytes,
    maxLines,
    maxBytes,
    ratio,
    state,
    truncatedLines: Math.max(0, lines - maxLines),
  };
}

export function loadWithinBudget(content: string, maxLines: number, maxBytes: number): string {
  const lines = content.split(/\r?\n/);
  const kept: string[] = [];
  let usedBytes = 0;
  for (const line of lines) {
    if (kept.length >= maxLines) break;
    const lineBytes = Buffer.byteLength(line, "utf8") + (kept.length > 0 ? 1 : 0);
    if (usedBytes + lineBytes > maxBytes) break;
    kept.push(line);
    usedBytes += lineBytes;
  }
  return kept.join("\n");
}

export class ScopedThreadMemoryStore {
  private readonly undoPath: string;

  constructor(private readonly workspaceDir: string) {
    this.undoPath = join(resolve(workspaceDir), "memory", ".undo-journal.json");
  }

  private globalPath(): string {
    return join(resolve(this.workspaceDir), "MEMORY.md");
  }

  private archivePath(): string {
    return join(resolve(this.workspaceDir), "memory", "archive.md");
  }

  private threadPath(threadId: string): string {
    const safeId = threadId.replace(/[^a-zA-Z0-9_-]/g, "_");
    return join(resolve(this.workspaceDir), "memory", "threads", `${safeId}.md`);
  }

  private recordUndo(targetPath: string, previousContent: string): void {
    const existing = this.listUndoHistory();
    const next: MemoryUndoRecord[] = [
      { id: randomUUID(), targetPath, previousContent, createdAt: new Date().toISOString() },
      ...existing,
    ].slice(0, 50);
    atomicWriteOwnerOnly(this.undoPath, JSON.stringify(next, null, 2));
  }

  listUndoHistory(): MemoryUndoRecord[] {
    if (!existsSync(this.undoPath)) return [];
    try {
      const parsed = JSON.parse(readFileSync(this.undoPath, "utf8"));
      return Array.isArray(parsed) ? (parsed as MemoryUndoRecord[]) : [];
    } catch {
      return [];
    }
  }

  undoLast(undoId: string): boolean {
    const history = this.listUndoHistory();
    const match = history.find((item) => item.id === undoId);
    if (!match) return false;
    atomicWriteOwnerOnly(match.targetPath, match.previousContent);
    const remaining = history.filter((item) => item.id !== undoId);
    atomicWriteOwnerOnly(this.undoPath, JSON.stringify(remaining, null, 2));
    return true;
  }

  readThreadMemory(threadId: string): string {
    const file = this.threadPath(threadId);
    if (!existsSync(file)) return "";
    return loadWithinBudget(readFileSync(file, "utf8"), THREAD_MEMORY_MAX_LINES, THREAD_MEMORY_MAX_BYTES);
  }

  appendThreadEntry(threadId: string, rawEntry: string): { content: string; budget: MemoryBudgetStatus } {
    const file = this.threadPath(threadId);
    const prev = existsSync(file) ? readFileSync(file, "utf8") : "";
    this.recordUndo(file, prev);
    const safeEntry = redactSecrets(rawEntry).trim().slice(0, 1_000);
    const next = prev ? `${prev.trimEnd()}\n- ${safeEntry}\n` : `- ${safeEntry}\n`;
    atomicWriteOwnerOnly(file, next);
    return {
      content: loadWithinBudget(next, THREAD_MEMORY_MAX_LINES, THREAD_MEMORY_MAX_BYTES),
      budget: measureMemoryBudget(next, THREAD_MEMORY_MAX_LINES, THREAD_MEMORY_MAX_BYTES),
    };
  }

  appendGlobalEntryWithRollover(rawEntry: string, nowDate = new Date().toISOString().slice(0, 10)): {
    movedToArchive: number;
    budget: MemoryBudgetStatus;
  } {
    const file = this.globalPath();
    const archive = this.archivePath();
    const prev = existsSync(file) ? readFileSync(file, "utf8") : "";
    this.recordUndo(file, prev);

    const safeEntry = redactSecrets(rawEntry).trim().slice(0, 1_000);
    const lines = prev ? prev.split(/\r?\n/).filter((l) => l.length > 0) : [];
    lines.push(`- [${nowDate}] ${safeEntry}`);

    const archived: string[] = [];
    while (
      lines.length > 1 &&
      (lines.length > GLOBAL_MEMORY_MAX_LINES || Buffer.byteLength(lines.join("\n"), "utf8") > GLOBAL_MEMORY_MAX_BYTES)
    ) {
      const oldestIdx = lines.findIndex((line) => /^- \[\d{4}-\d{2}-\d{2}\]/.test(line));
      if (oldestIdx === -1) break;
      const [removed] = lines.splice(oldestIdx, 1);
      if (removed) archived.push(`${removed} · moved ${nowDate}`);
    }

    if (archived.length > 0) {
      const existingArchive = existsSync(archive) ? readFileSync(archive, "utf8").trimEnd() : "";
      const nextArchive = existingArchive ? `${existingArchive}\n${archived.join("\n")}\n` : `${archived.join("\n")}\n`;
      atomicWriteOwnerOnly(archive, nextArchive);
    }

    const nextGlobal = `${lines.join("\n")}\n`;
    atomicWriteOwnerOnly(file, nextGlobal);
    return {
      movedToArchive: archived.length,
      budget: measureMemoryBudget(nextGlobal, GLOBAL_MEMORY_MAX_LINES, GLOBAL_MEMORY_MAX_BYTES),
    };
  }
}
