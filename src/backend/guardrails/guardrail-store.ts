import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type {
  AgentGuardrailConfig,
  GuardrailProfile,
  SetAgentGuardrailInput,
  TurnActionAuditEntry,
} from "@spark/contracts/team-protocol/spark-features-v1";
import { redactText } from "@spark/logging";
import { databaseRow, databaseRows, optionalStringColumn, requiredStringColumn } from "../database/database-rows";
import { cachedStatement } from "../database/statement-cache";

export class GuardrailStore {
  constructor(private readonly db: DatabaseSync) {}

  getProfile(agentId: string): AgentGuardrailConfig {
    const raw = databaseRow(
      cachedStatement(
        this.db,
        `SELECT agent_id, profile, max_commands_per_turn, allow_network, updated_at
         FROM agent_guardrails WHERE agent_id = ?`,
      ).get(agentId),
    );
    if (!raw) {
      return {
        agentId,
        profile: "workspace-safe",
        maxCommandsPerTurn: null,
        allowNetwork: true,
        updatedAt: "",
      };
    }
    const profileRaw = requiredStringColumn(raw, "profile");
    const profile: GuardrailProfile =
      profileRaw === "read-only" || profileRaw === "full-power" ? profileRaw : "workspace-safe";
    return {
      agentId: requiredStringColumn(raw, "agent_id"),
      profile,
      maxCommandsPerTurn:
        typeof raw.max_commands_per_turn === "number" ? raw.max_commands_per_turn : null,
      allowNetwork: Number(raw.allow_network ?? 1) === 1,
      updatedAt: requiredStringColumn(raw, "updated_at"),
    };
  }

  setProfile(input: SetAgentGuardrailInput): AgentGuardrailConfig {
    const existing = this.getProfile(input.agentId);
    const updatedAt = new Date().toISOString();
    const maxCommandsPerTurn =
      input.maxCommandsPerTurn !== undefined ? input.maxCommandsPerTurn : existing.maxCommandsPerTurn;
    const allowNetwork = input.allowNetwork !== undefined ? input.allowNetwork : input.profile !== "read-only";
    cachedStatement(
      this.db,
      `INSERT INTO agent_guardrails (agent_id, profile, max_commands_per_turn, allow_network, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(agent_id) DO UPDATE SET
         profile = excluded.profile,
         max_commands_per_turn = excluded.max_commands_per_turn,
         allow_network = excluded.allow_network,
         updated_at = excluded.updated_at`,
    ).run(input.agentId, input.profile, maxCommandsPerTurn, allowNetwork ? 1 : 0, updatedAt);
    return {
      agentId: input.agentId,
      profile: input.profile,
      maxCommandsPerTurn,
      allowNetwork,
      updatedAt,
    };
  }

  recordAction(entry: {
    agentId: string;
    threadId: string;
    turnId: string;
    toolName: string;
    category: string;
    targetSummary: string;
    status: string;
    durationMs?: number | null;
  }): TurnActionAuditEntry {
    const id = randomUUID();
    const createdAt = new Date().toISOString();
    const safeTarget = redactText(entry.targetSummary).slice(0, 400);
    cachedStatement(
      this.db,
      `INSERT INTO turn_action_audits
         (id, agent_id, thread_id, turn_id, tool_name, category, target_summary, status, duration_ms, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      entry.agentId,
      entry.threadId,
      entry.turnId,
      entry.toolName.slice(0, 120),
      entry.category.slice(0, 60),
      safeTarget,
      entry.status.slice(0, 40),
      entry.durationMs ?? null,
      createdAt,
    );
    return {
      id,
      agentId: entry.agentId,
      threadId: entry.threadId,
      turnId: entry.turnId,
      toolName: entry.toolName,
      category: entry.category,
      targetSummary: safeTarget,
      status: entry.status,
      durationMs: entry.durationMs ?? null,
      createdAt,
    };
  }

  listTurnAudits(agentId: string, turnId: string): TurnActionAuditEntry[] {
    const rows = databaseRows(
      cachedStatement(
        this.db,
        `SELECT id, agent_id, thread_id, turn_id, tool_name, category, target_summary, status, duration_ms, created_at
         FROM turn_action_audits
         WHERE agent_id = ? AND turn_id = ?
         ORDER BY created_at ASC`,
      ).all(agentId, turnId),
    );
    return rows.map((row) => ({
      id: requiredStringColumn(row, "id"),
      agentId: requiredStringColumn(row, "agent_id"),
      threadId: requiredStringColumn(row, "thread_id"),
      turnId: requiredStringColumn(row, "turn_id"),
      toolName: requiredStringColumn(row, "tool_name"),
      category: requiredStringColumn(row, "category"),
      targetSummary: requiredStringColumn(row, "target_summary"),
      status: requiredStringColumn(row, "status"),
      durationMs: typeof row.duration_ms === "number" ? row.duration_ms : null,
      createdAt: optionalStringColumn(row, "created_at") ?? "",
    }));
  }

  isWriteActionAllowed(agentId: string): boolean {
    return this.getProfile(agentId).profile !== "read-only";
  }
}
