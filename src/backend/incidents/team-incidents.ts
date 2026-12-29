import { randomUUID } from "node:crypto";
import { redactText } from "@spark/logging";

export type IncidentStatus = "open" | "retried" | "escalated" | "muted" | "resolved";

export interface TeamIncidentRecord {
  id: string;
  chiefAgentId: string;
  agentId: string;
  threadId: string;
  reason: string;
  untrustedExcerpt: string;
  status: IncidentStatus;
  retryCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface ReportIncidentInput {
  chiefAgentId: string;
  agentId: string;
  threadId: string;
  reason: string;
  rawExcerpt?: string;
  userStopped?: boolean;
  now?: number;
}

const MAX_RETRIES_PER_THREAD = 2;
const MAX_INCIDENTS_PER_HOUR = 5;
const ONE_HOUR_MS = 60 * 60 * 1000;

export class TeamIncidentCoordinator {
  private readonly incidents = new Map<string, TeamIncidentRecord>();
  private readonly threadTimestamps = new Map<string, number[]>();
  private readonly threadRetries = new Map<string, number>();

  report(input: ReportIncidentInput): TeamIncidentRecord | null {
    // User-initiated stops never trigger coordinator incidents.
    if (input.userStopped) return null;

    const now = input.now ?? Date.now();
    const recent = (this.threadTimestamps.get(input.threadId) ?? []).filter((ts) => now - ts < ONE_HOUR_MS);
    recent.push(now);
    this.threadTimestamps.set(input.threadId, recent);

    const retries = this.threadRetries.get(input.threadId) ?? 0;
    const muted = recent.length > MAX_INCIDENTS_PER_HOUR;
    const status: IncidentStatus = muted ? "muted" : retries >= MAX_RETRIES_PER_THREAD ? "escalated" : "open";

    const record: TeamIncidentRecord = {
      id: randomUUID(),
      chiefAgentId: input.chiefAgentId,
      agentId: input.agentId,
      threadId: input.threadId,
      reason: redactText(input.reason).slice(0, 240),
      untrustedExcerpt: redactText(input.rawExcerpt ?? "").slice(0, 1_200),
      status,
      retryCount: retries,
      createdAt: now,
      updatedAt: now,
    };
    this.incidents.set(record.id, record);
    return record;
  }

  canRetryThread(threadId: string): { allowed: boolean; reason?: string } {
    const retries = this.threadRetries.get(threadId) ?? 0;
    if (retries >= MAX_RETRIES_PER_THREAD) {
      return {
        allowed: false,
        reason: `Thread has already been retried ${retries} times; escalate to the user instead.`,
      };
    }
    const timestamps = this.threadTimestamps.get(threadId) ?? [];
    const now = Date.now();
    const recent = timestamps.filter((ts) => now - ts < ONE_HOUR_MS);
    if (recent.length > MAX_INCIDENTS_PER_HOUR) {
      return {
        allowed: false,
        reason: "Thread exceeded 5 incidents in an hour and is temporarily muted.",
      };
    }
    return { allowed: true };
  }

  markRetried(incidentId: string): TeamIncidentRecord {
    const incident = this.incidents.get(incidentId);
    if (!incident) throw new Error("Incident not found.");
    const check = this.canRetryThread(incident.threadId);
    if (!check.allowed) {
      incident.status = "escalated";
      incident.updatedAt = Date.now();
      throw new Error(check.reason);
    }
    const nextRetry = (this.threadRetries.get(incident.threadId) ?? 0) + 1;
    this.threadRetries.set(incident.threadId, nextRetry);
    incident.retryCount = nextRetry;
    incident.status = "retried";
    incident.updatedAt = Date.now();
    return incident;
  }

  resolve(incidentId: string): TeamIncidentRecord {
    const incident = this.incidents.get(incidentId);
    if (!incident) throw new Error("Incident not found.");
    incident.status = "resolved";
    incident.updatedAt = Date.now();
    return incident;
  }

  listForChief(chiefAgentId: string): TeamIncidentRecord[] {
    return [...this.incidents.values()]
      .filter((item) => item.chiefAgentId === chiefAgentId)
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }
}
