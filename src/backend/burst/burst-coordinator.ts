import { randomUUID } from "node:crypto";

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
    this.jobs.set(job.id, job);
    return job;
  }

  claimNextRunnable(jobId: string, userTurnActive = false): BurstPart[] {
    if (userTurnActive) return [];
    const job = this.jobs.get(jobId);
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
    if (claimed.length > 0) job.updatedAt = Date.now();
    return claimed;
  }

  completePart(jobId: string, partId: string, outcome: { ok: boolean; output?: string; error?: string }): BurstJob {
    const job = this.jobs.get(jobId);
    if (!job) throw new Error("Burst job not found.");
    const part = job.parts.find((p) => p.id === partId);
    if (!part) throw new Error("Burst part not found.");
    part.status = outcome.ok ? "done" : "failed";
    if (outcome.output !== undefined) part.output = outcome.output.slice(0, 20_000);
    if (outcome.error !== undefined) part.error = outcome.error.slice(0, 500);
    job.updatedAt = Date.now();
    return job;
  }

  recoverInterruptedParts(jobId: string): BurstJob {
    const job = this.jobs.get(jobId);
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
    return job;
  }

  isSettled(jobId: string): boolean {
    const job = this.jobs.get(jobId);
    if (!job) return false;
    return job.parts.every((p) => p.status === "done" || p.status === "failed" || p.status === "stopped");
  }

  buildMergePrompt(jobId: string): string {
    const job = this.jobs.get(jobId);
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
    return sections.filter(Boolean).join("\n");
  }

  getJob(jobId: string): BurstJob | null {
    return this.jobs.get(jobId) ?? null;
  }
}
