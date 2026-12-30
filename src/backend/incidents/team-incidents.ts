import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { redactText } from "@spark/logging";
import { databaseRow, databaseRows, requiredNumberColumn, requiredStringColumn } from "../database/database-rows";
import { cachedStatement } from "../database/statement-cache";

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

  constructor(private readonly db?: DatabaseSync) {}

  private rowToIncident(row: Record<string, unknown>): TeamIncidentRecord {
    const statusRaw = requiredStringColumn(row, "status");
    const status: IncidentStatus =
      statusRaw === "retried" || statusRaw === "escalated" || statusRaw === "muted" || statusRaw === "resolved"
        ? statusRaw
        : "open";
    return {
      id: requiredStringColumn(row, "id"),
      chiefAgentId: requiredStringColumn(row, "chief_agent_id"),
      agentId: requiredStringColumn(row, "agent_id"),
      threadId: requiredStringColumn(row, "thread_id"),
      reason: requiredStringColumn(row, "reason"),
      untrustedExcerpt: requiredStringColumn(row, "untrusted_excerpt"),
      status,
      retryCount: requiredNumberColumn(row, "retry_count"),
      createdAt: requiredNumberColumn(row, "created_at"),
      updatedAt: requiredNumberColumn(row, "updated_at"),
    };
  }

  report(input: ReportIncidentInput): TeamIncidentRecord | null {
    // User-initiated stops never trigger coordinator incidents.
    if (input.userStopped) return null;

    const now = input.now ?? Date.now();
    const recordId = randomUUID();
    const reason = redactText(input.reason).slice(0, 240);
    const untrustedExcerpt = redactText(input.rawExcerpt ?? "").slice(0, 1_200);

    if (this.db) {
      const hourAgo = now - ONE_HOUR_MS;
      const recentCountRow = databaseRow(
        cachedStatement(
          this.db,
          "SELECT COUNT(*) AS cnt FROM team_incidents WHERE thread_id = ? AND created_at >= ?",
        ).get(input.threadId, hourAgo),
      );
      const retryRow = databaseRow(
        cachedStatement(
          this.db,
          "SELECT COALESCE(MAX(retry_count), 0) AS max_retry FROM team_incidents WHERE thread_id = ?",
        ).get(input.threadId),
      );
      const recentCount = (recentCountRow ? requiredNumberColumn(recentCountRow, "cnt") : 0) + 1;
      const retries = retryRow ? requiredNumberColumn(retryRow, "max_retry") : 0;
      const status: IncidentStatus =
        recentCount > MAX_INCIDENTS_PER_HOUR ? "muted" : retries >= MAX_RETRIES_PER_THREAD ? "escalated" : "open";

      cachedStatement(
        this.db,
        `INSERT INTO team_incidents
           (id, chief_agent_id, agent_id, thread_id, reason, untrusted_excerpt, status, retry_count, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(recordId, input.chiefAgentId, input.agentId, input.threadId, reason, untrustedExcerpt, status, retries, now, now);

      return {
        id: recordId,
        chiefAgentId: input.chiefAgentId,
        agentId: input.agentId,
        threadId: input.threadId,
        reason,
        untrustedExcerpt,
        status,
        retryCount: retries,
        createdAt: now,
        updatedAt: now,
      };
    }

    const recent = (this.threadTimestamps.get(input.threadId) ?? []).filter((ts) => now - ts < ONE_HOUR_MS);
    recent.push(now);
    this.threadTimestamps.set(input.threadId, recent);

    const retries = this.threadRetries.get(input.threadId) ?? 0;
    const muted = recent.length > MAX_INCIDENTS_PER_HOUR;
    const status: IncidentStatus = muted ? "muted" : retries >= MAX_RETRIES_PER_THREAD ? "escalated" : "open";

    const record: TeamIncidentRecord = {
      id: recordId,
      chiefAgentId: input.chiefAgentId,
      agentId: input.agentId,
      threadId: input.threadId,
      reason,
      untrustedExcerpt,
      status,
      retryCount: retries,
      createdAt: now,
      updatedAt: now,
    };
    this.incidents.set(record.id, record);
    return record;
  }

  canRetryThread(threadId: string, now = Date.now()): { allowed: boolean; reason?: string } {
    if (this.db) {
      const retryRow = databaseRow(
        cachedStatement(
          this.db,
          "SELECT COALESCE(MAX(retry_count), 0) AS max_retry FROM team_incidents WHERE thread_id = ?",
        ).get(threadId),
      );
      const retries = retryRow ? requiredNumberColumn(retryRow, "max_retry") : 0;
      if (retries >= MAX_RETRIES_PER_THREAD) {
        return {
          allowed: false,
          reason: `Thread has already been retried ${retries} times; escalate to the user instead.`,
        };
      }
      const recentRow = databaseRow(
        cachedStatement(
          this.db,
          "SELECT COUNT(*) AS cnt FROM team_incidents WHERE thread_id = ? AND created_at >= ?",
        ).get(threadId, now - ONE_HOUR_MS),
      );
      const recent = recentRow ? requiredNumberColumn(recentRow, "cnt") : 0;
      if (recent > MAX_INCIDENTS_PER_HOUR) {
        return {
          allowed: false,
          reason: "Thread exceeded 5 incidents in an hour and is temporarily muted.",
        };
      }
      return { allowed: true };
    }

    const retries = this.threadRetries.get(threadId) ?? 0;
    if (retries >= MAX_RETRIES_PER_THREAD) {
      return {
        allowed: false,
        reason: `Thread has already been retried ${retries} times; escalate to the user instead.`,
      };
    }
    const timestamps = this.threadTimestamps.get(threadId) ?? [];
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
    const now = Date.now();
    if (this.db) {
      const row = databaseRow(
        cachedStatement(this.db, "SELECT * FROM team_incidents WHERE id = ?").get(incidentId),
      );
      if (!row) throw new Error("Incident not found.");
      const incident = this.rowToIncident(row);
      const check = this.canRetryThread(incident.threadId, now);
      if (!check.allowed) {
        cachedStatement(this.db, "UPDATE team_incidents SET status = 'escalated', updated_at = ? WHERE id = ?").run(
          now,
          incidentId,
        );
        throw new Error(check.reason);
      }
      const nextRetry = incident.retryCount + 1;
      cachedStatement(
        this.db,
        "UPDATE team_incidents SET status = 'retried', retry_count = ?, updated_at = ? WHERE id = ?",
      ).run(nextRetry, now, incidentId);
      return { ...incident, status: "retried", retryCount: nextRetry, updatedAt: now };
    }

    const incident = this.incidents.get(incidentId);
    if (!incident) throw new Error("Incident not found.");
    const check = this.canRetryThread(incident.threadId, now);
    if (!check.allowed) {
      incident.status = "escalated";
      incident.updatedAt = now;
      throw new Error(check.reason);
    }
    const nextRetry = (this.threadRetries.get(incident.threadId) ?? 0) + 1;
    this.threadRetries.set(incident.threadId, nextRetry);
    incident.retryCount = nextRetry;
    incident.status = "retried";
    incident.updatedAt = now;
    return incident;
  }

  resolve(incidentId: string): TeamIncidentRecord {
    const now = Date.now();
    if (this.db) {
      const row = databaseRow(
        cachedStatement(this.db, "SELECT * FROM team_incidents WHERE id = ?").get(incidentId),
      );
      if (!row) throw new Error("Incident not found.");
      cachedStatement(this.db, "UPDATE team_incidents SET status = 'resolved', updated_at = ? WHERE id = ?").run(
        now,
        incidentId,
      );
      return { ...this.rowToIncident(row), status: "resolved", updatedAt: now };
    }

    const incident = this.incidents.get(incidentId);
    if (!incident) throw new Error("Incident not found.");
    incident.status = "resolved";
    incident.updatedAt = now;
    return incident;
  }

  listForChief(chiefAgentId: string): TeamIncidentRecord[] {
    if (this.db) {
      const rows = databaseRows(
        cachedStatement(
          this.db,
          "SELECT * FROM team_incidents WHERE chief_agent_id = ? ORDER BY updated_at DESC LIMIT 100",
        ).all(chiefAgentId),
      );
      return rows.map((r) => this.rowToIncident(r));
    }

    return [...this.incidents.values()]
      .filter((item) => item.chiefAgentId === chiefAgentId)
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  listAll(limit = 50): TeamIncidentRecord[] {
    if (this.db) {
      const rows = databaseRows(
        cachedStatement(this.db, "SELECT * FROM team_incidents ORDER BY updated_at DESC LIMIT ?").all(limit),
      );
      return rows.map((r) => this.rowToIncident(r));
    }
    return [...this.incidents.values()].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, limit);
  }
}
