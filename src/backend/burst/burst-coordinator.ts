import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { databaseRow, databaseRows, optionalStringColumn, requiredNumberColumn, requiredStringColumn } from "../database/database-rows";
import { withTransaction } from "../database/sqlite-transaction";
import { cachedStatement } from "../database/statement-cache";

export const BURST_PART_MAX_RESTARTS = 2;
export const BURST_MERGE_BUDGET_CHARS = 150_000;

export type BurstPartStatus = "queued" | "running" | "done" | "failed" | "stopped";

export interface BurstPart {
  id: string;
  title: string;
  prompt: string;
  status: BurstPartStatus;
  restarts: number;
  output: string;
  error?: string;
}

export interface BurstJob {
  id: string;
  agentId: string;
  parentThreadId: string;
  instructions: string;
  maxConcurrent: number;
  parts: BurstPart[];
  mergedOutput: string | null;
  createdAt: number;
  updatedAt: number;
}

export class BurstCoordinator {
  private readonly jobs = new Map<string, BurstJob>();

  constructor(private readonly db?: DatabaseSync) {}

  private rowToPart(row: Record<string, unknown>): BurstPart {
    const statusRaw = requiredStringColumn(row, "status");
    const status: BurstPartStatus =
      statusRaw === "running" || statusRaw === "done" || statusRaw === "failed" || statusRaw === "stopped"
        ? statusRaw
        : "queued";
    const error = optionalStringColumn(row, "error");
    return {
      id: requiredStringColumn(row, "id"),
      title: requiredStringColumn(row, "title"),
      prompt: requiredStringColumn(row, "prompt"),
      status,
      restarts: requiredNumberColumn(row, "restarts"),
      output: requiredStringColumn(row, "output"),
      ...(error ? { error } : {}),
    };
  }

  private hydrateJob(row: Record<string, unknown>): BurstJob {
    const id = requiredStringColumn(row, "id");
    const partRows = this.db
      ? databaseRows(cachedStatement(this.db, "SELECT * FROM burst_parts WHERE job_id = ?").all(id))
      : [];
    return {
      id,
      agentId: requiredStringColumn(row, "agent_id"),
      parentThreadId: requiredStringColumn(row, "parent_thread_id"),
      instructions: requiredStringColumn(row, "instructions"),
      maxConcurrent: requiredNumberColumn(row, "max_concurrent"),
      parts: partRows.map((p) => this.rowToPart(p)),
      mergedOutput: optionalStringColumn(row, "merged_output"),
      createdAt: requiredNumberColumn(row, "created_at"),
      updatedAt: requiredNumberColumn(row, "updated_at"),
    };
  }

  createJob(input: {
    agentId: string;
    parentThreadId: string;
    instructions: string;
    parts: Array<{ title: string; prompt: string }>;
    maxConcurrent?: number;
  }): BurstJob {
    const now = Date.now();
    const job: BurstJob = {
      id: randomUUID(),
      agentId: input.agentId,
      parentThreadId: input.parentThreadId,
      instructions: input.instructions.slice(0, 12_000),
      maxConcurrent: Math.max(1, Math.min(8, input.maxConcurrent ?? 3)),
      parts: input.parts.map((p) => ({
        id: randomUUID(),
        title: p.title.slice(0, 160),
        prompt: p.prompt.slice(0, 2_000),
        status: "queued",
        restarts: 0,
        output: "",
      })),
      mergedOutput: null,
      createdAt: now,
      updatedAt: now,
    };

    if (this.db) {
      withTransaction(this.db, () => {
        cachedStatement(
          this.db!,
          `INSERT INTO burst_jobs (id, agent_id, parent_thread_id, instructions, max_concurrent, merged_output, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, NULL, ?, ?)`,
        ).run(job.id, job.agentId, job.parentThreadId, job.instructions, job.maxConcurrent, job.createdAt, job.updatedAt);
        const insertPart = cachedStatement(
          this.db!,
          `INSERT INTO burst_parts (id, job_id, title, prompt, status, restarts, output, error)
           VALUES (?, ?, ?, ?, ?, 0, '', NULL)`,
        );
        for (const part of job.parts) {
          insertPart.run(part.id, job.id, part.title, part.prompt, part.status);
        }
      });
      return job;
    }

    this.jobs.set(job.id, job);
    return job;
  }

  claimNextRunnable(jobId: string, userTurnActive = false): BurstPart[] {
    if (userTurnActive) return [];
    const job = this.getJob(jobId);
    if (!job) return [];
    const runningCount = job.parts.filter((p) => p.status === "running").length;
    const slots = Math.max(0, job.maxConcurrent - runningCount);
    if (slots === 0) return [];
    const claimed: BurstPart[] = [];
    for (const part of job.parts) {
      if (part.status !== "queued") continue;
      part.status = "running";
      claimed.push(part);
      if (claimed.length >= slots) break;
    }
    if (claimed.length > 0) {
      const now = Date.now();
      job.updatedAt = now;
      if (this.db) {
        withTransaction(this.db, () => {
          for (const part of claimed) {
            cachedStatement(this.db!, "UPDATE burst_parts SET status = 'running' WHERE id = ?").run(part.id);
          }
          cachedStatement(this.db!, "UPDATE burst_jobs SET updated_at = ? WHERE id = ?").run(now, jobId);
        });
      }
    }
    return claimed;
  }

  completePart(jobId: string, partId: string, outcome: { ok: boolean; output?: string; error?: string }): BurstJob {
    const job = this.getJob(jobId);
    if (!job) throw new Error("Burst job not found.");
    const part = job.parts.find((p) => p.id === partId);
    if (!part) throw new Error("Burst part not found.");
    part.status = outcome.ok ? "done" : "failed";
    if (outcome.output !== undefined) part.output = outcome.output.slice(0, 20_000);
    if (outcome.error !== undefined) part.error = outcome.error.slice(0, 500);
    job.updatedAt = Date.now();

    if (this.db) {
      withTransaction(this.db, () => {
        cachedStatement(
          this.db!,
          "UPDATE burst_parts SET status = ?, output = ?, error = ? WHERE id = ?",
        ).run(part.status, part.output, part.error ?? null, part.id);
        cachedStatement(this.db!, "UPDATE burst_jobs SET updated_at = ? WHERE id = ?").run(job.updatedAt, jobId);
      });
    }
    return job;
  }

  recoverInterruptedParts(jobId: string): BurstJob {
    const job = this.getJob(jobId);
    if (!job) throw new Error("Burst job not found.");
    for (const part of job.parts) {
      if (part.status !== "running") continue;
      if (part.restarts >= BURST_PART_MAX_RESTARTS) {
        part.status = "stopped";
        part.error = `Stopped after ${part.restarts + 1} restarts.`;
      } else {
        part.restarts += 1;
        part.status = "queued";
      }
    }
    job.updatedAt = Date.now();

    if (this.db) {
      withTransaction(this.db, () => {
        for (const part of job.parts) {
          cachedStatement(
            this.db!,
            "UPDATE burst_parts SET status = ?, restarts = ?, error = ? WHERE id = ?",
          ).run(part.status, part.restarts, part.error ?? null, part.id);
        }
        cachedStatement(this.db!, "UPDATE burst_jobs SET updated_at = ? WHERE id = ?").run(job.updatedAt, jobId);
      });
    }
    return job;
  }

  isSettled(jobId: string): boolean {
    const job = this.getJob(jobId);
    if (!job) return false;
    return job.parts.every((p) => p.status === "done" || p.status === "failed" || p.status === "stopped");
  }

  buildMergePrompt(jobId: string): string {
    const job = this.getJob(jobId);
    if (!job) throw new Error("Burst job not found.");
    const sections: string[] = [job.instructions ? `Instructions:\n${job.instructions}` : ""];
    let used = sections[0]?.length ?? 0;
    for (const part of job.parts) {
      const block = `\n## ${part.title} [${part.status}]\n${part.output || part.error || "(empty)"}`;
      if (used + block.length > BURST_MERGE_BUDGET_CHARS) {
        const remaining = Math.max(0, BURST_MERGE_BUDGET_CHARS - used);
        if (remaining > 40) sections.push(`${block.slice(0, remaining)}\n...(truncated)`);
        break;
      }
      sections.push(block);
      used += block.length;
    }
    const merged = sections.filter(Boolean).join("\n");
    if (this.db) {
      cachedStatement(this.db, "UPDATE burst_jobs SET merged_output = ?, updated_at = ? WHERE id = ?").run(
        merged,
        Date.now(),
        jobId,
      );
    } else {
      job.mergedOutput = merged;
    }
    return merged;
  }

  getJob(jobId: string): BurstJob | null {
    if (this.db) {
      const row = databaseRow(cachedStatement(this.db, "SELECT * FROM burst_jobs WHERE id = ?").get(jobId));
      return row ? this.hydrateJob(row) : null;
    }
    return this.jobs.get(jobId) ?? null;
  }

  listJobs(limit = 50): BurstJob[] {
    if (this.db) {
      const rows = databaseRows(
        cachedStatement(this.db, "SELECT * FROM burst_jobs ORDER BY updated_at DESC LIMIT ?").all(limit),
      );
      return rows.map((r) => this.hydrateJob(r));
    }
    return [...this.jobs.values()].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, limit);
  }
}
