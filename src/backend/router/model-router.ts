import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type {
  ModelRouteDecision,
  ModelRoutingPolicy,
  RoutingFailoverEvent,
  SetModelRoutingPolicyInput,
  TaskRoutingTier,
} from "@spark/contracts/team-protocol/spark-features-v1";
import { databaseRow, databaseRows, optionalStringColumn, requiredStringColumn } from "../database/database-rows";
import { cachedStatement } from "../database/statement-cache";

const POLICY_ROW_ID = "default";

const CODE_HINT =
  /\b(function|class|refactor|typescript|tsx|python|rust|sql|migration|stack trace|compile|test suite|unit test|diff|git|bug|endpoint|regex)\b/iu;
const DEEP_REASONING_HINT =
  /\b(architect|architecture|trade-off|tradeoff|design doc|root cause|security audit|threat model|prove|theorem|multi-step|strategy|compare)\b/iu;
const FAST_HINT =
  /\b(summarize|tldr|tl;dr|rename|format|translate|Draft a short|quick reply|typo|fix spelling|hello|hi)\b/iu;

export class ModelRouterService {
  constructor(private readonly db: DatabaseSync) {}

  getPolicy(): ModelRoutingPolicy {
    const row = databaseRow(
      cachedStatement(
        this.db,
        `SELECT enabled, fast_model, coding_model, reasoning_model, prefer_fallback_on_429, monthly_spend_alert_usd, updated_at
         FROM model_routing_policies WHERE id = ?`,
      ).get(POLICY_ROW_ID),
    );
    if (!row) {
      return {
        enabled: false,
        fastModel: null,
        codingModel: null,
        reasoningModel: null,
        preferFallbackOn429: true,
        monthlySpendAlertUsd: null,
        updatedAt: "",
      };
    }
    return {
      enabled: Number(row.enabled ?? 0) === 1,
      fastModel: optionalStringColumn(row, "fast_model"),
      codingModel: optionalStringColumn(row, "coding_model"),
      reasoningModel: optionalStringColumn(row, "reasoning_model"),
      preferFallbackOn429: Number(row.prefer_fallback_on_429 ?? 1) === 1,
      monthlySpendAlertUsd: typeof row.monthly_spend_alert_usd === "number" ? row.monthly_spend_alert_usd : null,
      updatedAt: requiredStringColumn(row, "updated_at"),
    };
  }

  setPolicy(input: SetModelRoutingPolicyInput): ModelRoutingPolicy {
    const prev = this.getPolicy();
    const updatedAt = new Date().toISOString();
    const next: ModelRoutingPolicy = {
      enabled: input.enabled,
      fastModel: input.fastModel !== undefined ? input.fastModel : prev.fastModel,
      codingModel: input.codingModel !== undefined ? input.codingModel : prev.codingModel,
      reasoningModel: input.reasoningModel !== undefined ? input.reasoningModel : prev.reasoningModel,
      preferFallbackOn429:
        input.preferFallbackOn429 !== undefined ? input.preferFallbackOn429 : prev.preferFallbackOn429,
      monthlySpendAlertUsd:
        input.monthlySpendAlertUsd !== undefined ? input.monthlySpendAlertUsd : prev.monthlySpendAlertUsd,
      updatedAt,
    };
    cachedStatement(
      this.db,
      `INSERT INTO model_routing_policies
         (id, enabled, fast_model, coding_model, reasoning_model, prefer_fallback_on_429, monthly_spend_alert_usd, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         enabled = excluded.enabled,
         fast_model = excluded.fast_model,
         coding_model = excluded.coding_model,
         reasoning_model = excluded.reasoning_model,
         prefer_fallback_on_429 = excluded.prefer_fallback_on_429,
         monthly_spend_alert_usd = excluded.monthly_spend_alert_usd,
         updated_at = excluded.updated_at`,
    ).run(
      POLICY_ROW_ID,
      next.enabled ? 1 : 0,
      next.fastModel,
      next.codingModel,
      next.reasoningModel,
      next.preferFallbackOn429 ? 1 : 0,
      next.monthlySpendAlertUsd,
      updatedAt,
    );
    return next;
  }

  classifyPrompt(prompt: string, fallbackModel: string | null = null): ModelRouteDecision {
    const policy = this.getPolicy();
    const trimmed = prompt.trim();
    let tier: TaskRoutingTier = "coding";
    let confidence = 0.72;
    let rationale = "Balanced implementation or multi-file coding task.";

    if (DEEP_REASONING_HINT.test(trimmed) || trimmed.length > 1400) {
      tier = "deep-reasoning";
      confidence = 0.85;
      rationale =
        trimmed.length > 1400
          ? "Long-context or architectural prompt routed to deep reasoning tier."
          : "Architecture, audit, or trade-off analysis detected.";
    } else if (CODE_HINT.test(trimmed) || trimmed.includes("```")) {
      tier = "coding";
      confidence = 0.88;
      rationale = "Code block or engineering task indicators detected.";
    } else if (FAST_HINT.test(trimmed) || trimmed.length < 160) {
      tier = "fast";
      confidence = 0.82;
      rationale = "Short summary/formatting or lightweight turn routed to fast tier.";
    }

    const tierModel =
      tier === "fast"
        ? policy.fastModel
        : tier === "coding"
          ? policy.codingModel
          : policy.reasoningModel;

    return {
      tier,
      selectedModel: tierModel ?? fallbackModel,
      rationale,
      confidence,
    };
  }

  recordFailover(input: {
    agentId: string | null;
    fromProvider: string;
    fromModel: string;
    toProvider: string | null;
    toModel: string | null;
    reason: string;
  }): RoutingFailoverEvent {
    const id = randomUUID();
    const createdAt = new Date().toISOString();
    cachedStatement(
      this.db,
      `INSERT INTO routing_failover_events
         (id, agent_id, from_provider, from_model, to_provider, to_model, reason, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      input.agentId,
      input.fromProvider,
      input.fromModel,
      input.toProvider,
      input.toModel,
      input.reason.slice(0, 120),
      createdAt,
    );
    return { id, ...input, createdAt };
  }

  listFailovers(limit = 30): RoutingFailoverEvent[] {
    const rows = databaseRows(
      cachedStatement(
        this.db,
        `SELECT id, agent_id, from_provider, from_model, to_provider, to_model, reason, created_at
         FROM routing_failover_events
         ORDER BY created_at DESC LIMIT ?`,
      ).all(Math.max(1, Math.min(100, limit))),
    );
    return rows.map((row) => ({
      id: requiredStringColumn(row, "id"),
      agentId: optionalStringColumn(row, "agent_id"),
      fromProvider: requiredStringColumn(row, "from_provider"),
      fromModel: requiredStringColumn(row, "from_model"),
      toProvider: optionalStringColumn(row, "to_provider"),
      toModel: optionalStringColumn(row, "to_model"),
      reason: requiredStringColumn(row, "reason"),
      createdAt: requiredStringColumn(row, "created_at"),
    }));
  }
}
