import type { DatabaseSync } from "node:sqlite";
import {
  analyticsDate,
  BUDGET_GLOBAL_SCOPE,
  type BudgetMetric,
  type BudgetPolicy,
  type BudgetPolicyInput,
  type BudgetScopeStatus,
  type BudgetSnapshot,
  type BudgetSpendSummary,
  type BudgetWarning,
  decodeUsageTokens,
  defaultBudgetPolicy,
} from "@spark/contracts/ipc";
import type { DatabaseCore } from "./database-core";
import { databaseRow, databaseRows, optionalNumberColumn, optionalStringColumn, requiredNumberColumn, requiredStringColumn } from "./database-rows";
import { withTransaction } from "./sqlite-transaction";

function periodBoundsIso(dayKey: string): { startIso: string; endIso: string; monthKey: string } {
  const monthKey = dayKey.slice(0, 7);
  const [yearStr, monthStr] = monthKey.split("-");
  const year = Number(yearStr);
  const month = Number(monthStr);
  const start = new Date(Date.UTC(year, month - 1, 1) - 86_400_000);
  const end = new Date(Date.UTC(year, month, 1) + 2 * 86_400_000);
  return { startIso: start.toISOString(), endIso: end.toISOString(), monthKey };
}

function periodKeyForMetric(metric: BudgetMetric, dayKey: string, monthKey: string): string {
  return metric === "monthlyTokens" || metric === "monthlyCostUsd" ? monthKey : dayKey;
}

function parseOverrides(raw: string | null): { day?: string; month?: string } {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === "object" && parsed !== null) {
      const record = parsed as Record<string, unknown>;
      return {
        ...(typeof record.day === "string" ? { day: record.day } : {}),
        ...(typeof record.month === "string" ? { month: record.month } : {}),
      };
    }
  } catch {
    return {};
  }
  return {};
}

function isOverridden(overrideRaw: string | null, metric: BudgetMetric, dayKey: string, monthKey: string): boolean {
  const overrides = parseOverrides(overrideRaw);
  const key = periodKeyForMetric(metric, dayKey, monthKey);
  return metric === "monthlyTokens" || metric === "monthlyCostUsd" ? overrides.month === key : overrides.day === key;
}

function rowToPolicy(row: Record<string, unknown>): BudgetPolicy {
  return {
    scopeId: requiredStringColumn(row, "scope_id"),
    dailyTokenLimit: optionalNumberColumn(row, "daily_token_limit"),
    monthlyTokenLimit: optionalNumberColumn(row, "monthly_token_limit"),
    dailyCostLimitUsd: optionalNumberColumn(row, "daily_cost_limit_usd"),
    monthlyCostLimitUsd: optionalNumberColumn(row, "monthly_cost_limit_usd"),
    proactiveReviewDailyLimit: optionalNumberColumn(row, "proactive_review_daily_limit"),
    warningThresholdPercent: requiredNumberColumn(row, "warning_threshold_percent"),
    autoPause: requiredNumberColumn(row, "auto_pause") === 1,
    pausedAt: optionalStringColumn(row, "paused_at"),
    pauseReason: optionalStringColumn(row, "pause_reason") as BudgetMetric | null,
    pausedPeriodKey: optionalStringColumn(row, "paused_period_key"),
    updatedAt: requiredStringColumn(row, "updated_at"),
  };
}

export class BudgetGuardrailsStore {
  readonly #core: DatabaseCore;

  constructor(core: DatabaseCore) {
    this.#core = core;
  }

  get #db(): DatabaseSync {
    return this.#core.connection;
  }

  getPolicy(scopeId: string): BudgetPolicy {
    const row = databaseRow(this.#db.prepare("SELECT * FROM budget_policies WHERE scope_id = ?").get(scopeId));
    return row ? rowToPolicy(row) : defaultBudgetPolicy(scopeId);
  }

  listPolicies(): BudgetPolicy[] {
    return databaseRows(this.#db.prepare("SELECT * FROM budget_policies ORDER BY scope_id").all()).map(rowToPolicy);
  }

  setPolicy(input: BudgetPolicyInput, now = new Date(), timeZone = "UTC"): BudgetScopeStatus {
    const nowIso = now.toISOString();
    withTransaction(this.#db, () => {
      this.#db
        .prepare(
          `INSERT INTO budget_policies (
            scope_id, daily_token_limit, monthly_token_limit, daily_cost_limit_usd, monthly_cost_limit_usd,
            proactive_review_daily_limit, warning_threshold_percent, auto_pause,
            paused_at, pause_reason, paused_period_key, override_period_key, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, NULL, ?)
          ON CONFLICT(scope_id) DO UPDATE SET
            daily_token_limit = excluded.daily_token_limit,
            monthly_token_limit = excluded.monthly_token_limit,
            daily_cost_limit_usd = excluded.daily_cost_limit_usd,
            monthly_cost_limit_usd = excluded.monthly_cost_limit_usd,
            proactive_review_daily_limit = excluded.proactive_review_daily_limit,
            warning_threshold_percent = excluded.warning_threshold_percent,
            auto_pause = excluded.auto_pause,
            paused_at = CASE WHEN excluded.auto_pause = 0 THEN NULL ELSE budget_policies.paused_at END,
            pause_reason = CASE WHEN excluded.auto_pause = 0 THEN NULL ELSE budget_policies.pause_reason END,
            paused_period_key = CASE WHEN excluded.auto_pause = 0 THEN NULL ELSE budget_policies.paused_period_key END,
            override_period_key = NULL,
            updated_at = excluded.updated_at`,
        )
        .run(
          input.scopeId,
          input.dailyTokenLimit,
          input.monthlyTokenLimit,
          input.dailyCostLimitUsd,
          input.monthlyCostLimitUsd,
          input.proactiveReviewDailyLimit,
          input.warningThresholdPercent,
          input.autoPause ? 1 : 0,
          nowIso,
        );
    });
    return this.evaluateScope(input.scopeId, now, timeZone);
  }

  resumeScope(scopeId: string, now = new Date(), timeZone = "UTC"): BudgetScopeStatus {
    const dayKey = analyticsDate(now, timeZone);
    const monthKey = dayKey.slice(0, 7);
    const nowIso = now.toISOString();
    const overrideJson = JSON.stringify({ day: dayKey, month: monthKey });
    withTransaction(this.#db, () => {
      const existing = databaseRow(this.#db.prepare("SELECT scope_id FROM budget_policies WHERE scope_id = ?").get(scopeId));
      if (existing) {
        this.#db
          .prepare(
            "UPDATE budget_policies SET paused_at = NULL, pause_reason = NULL, paused_period_key = NULL, override_period_key = ?, updated_at = ? WHERE scope_id = ?",
          )
          .run(overrideJson, nowIso, scopeId);
      }
    });
    return this.evaluateScope(scopeId, now, timeZone);
  }

  readSpend(scopeId: string, now = new Date(), timeZone = "UTC"): BudgetSpendSummary {
    const dayKey = analyticsDate(now, timeZone);
    const { startIso, endIso, monthKey } = periodBoundsIso(dayKey);
    const rows = databaseRows(
      scopeId === BUDGET_GLOBAL_SCOPE
        ? this.#db
            .prepare("SELECT occurred_at, tokens_json, estimated_cost_usd FROM agent_usage_records WHERE occurred_at >= ? AND occurred_at < ?")
            .all(startIso, endIso)
        : this.#db
            .prepare("SELECT occurred_at, tokens_json, estimated_cost_usd FROM agent_usage_records WHERE agent_id = ? AND occurred_at >= ? AND occurred_at < ?")
            .all(scopeId, startIso, endIso),
    );
    let dailyTokens = 0;
    let monthlyTokens = 0;
    let dailyCostUsd = 0;
    let monthlyCostUsd = 0;
    for (const row of rows) {
      const occurred = requiredStringColumn(row, "occurred_at");
      const date = analyticsDate(new Date(occurred), timeZone);
      if (date.slice(0, 7) !== monthKey) continue;
      const tokens = decodeUsageTokens(JSON.parse(requiredStringColumn(row, "tokens_json")));
      const count = (tokens.uncachedInput ?? 0) + (tokens.cacheCreation ?? 0) + (tokens.output ?? 0);
      const cost = optionalNumberColumn(row, "estimated_cost_usd") ?? 0;
      monthlyTokens += count;
      monthlyCostUsd += cost;
      if (date === dayKey) {
        dailyTokens += count;
        dailyCostUsd += cost;
      }
    }
    const reviewRow = databaseRow(
      scopeId === BUDGET_GLOBAL_SCOPE
        ? this.#db.prepare("SELECT COALESCE(SUM(review_count), 0) AS total FROM budget_proactive_reviews WHERE day = ?").get(dayKey)
        : this.#db
            .prepare("SELECT COALESCE(review_count, 0) AS total FROM budget_proactive_reviews WHERE day = ? AND agent_id = ?")
            .get(dayKey, scopeId),
    );
    const dailyProactiveReviews = reviewRow ? requiredNumberColumn(reviewRow, "total") : 0;
    return {
      scopeId,
      dailyTokens,
      monthlyTokens,
      dailyCostUsd: Math.round(dailyCostUsd * 1_000_000) / 1_000_000,
      monthlyCostUsd: Math.round(monthlyCostUsd * 1_000_000) / 1_000_000,
      dailyProactiveReviews,
      dayKey,
      monthKey,
    };
  }

  recordProactiveReview(agentId: string, now = new Date(), timeZone = "UTC"): void {
    const dayKey = analyticsDate(now, timeZone);
    this.#db
      .prepare(
        "INSERT INTO budget_proactive_reviews (day, agent_id, review_count) VALUES (?, ?, 1) ON CONFLICT(day, agent_id) DO UPDATE SET review_count = review_count + 1",
      )
      .run(dayKey, agentId);
  }

  evaluateScope(scopeId: string, now = new Date(), timeZone = "UTC"): BudgetScopeStatus {
    const rawRow = databaseRow(this.#db.prepare("SELECT * FROM budget_policies WHERE scope_id = ?").get(scopeId));
    let policy = rawRow ? rowToPolicy(rawRow) : defaultBudgetPolicy(scopeId);
    const overrideRaw = rawRow ? optionalStringColumn(rawRow, "override_period_key") : null;
    const spend = this.readSpend(scopeId, now, timeZone);
    const checks: Array<{ metric: BudgetMetric; current: number; limit: number | null }> = [
      { metric: "dailyTokens", current: spend.dailyTokens, limit: policy.dailyTokenLimit },
      { metric: "monthlyTokens", current: spend.monthlyTokens, limit: policy.monthlyTokenLimit },
      { metric: "dailyCostUsd", current: spend.dailyCostUsd, limit: policy.dailyCostLimitUsd },
      { metric: "monthlyCostUsd", current: spend.monthlyCostUsd, limit: policy.monthlyCostLimitUsd },
      { metric: "proactiveDailyReviews", current: spend.dailyProactiveReviews, limit: policy.proactiveReviewDailyLimit },
    ];
    const warnings: BudgetWarning[] = [];
    let firstExceeded: { metric: BudgetMetric; periodKey: string } | null = null;
    for (const check of checks) {
      if (check.limit === null) continue;
      const exceeded = check.limit === 0 ? check.current >= 0 : check.current >= check.limit;
      const percent = check.limit === 0 ? 100 : Math.round((check.current / check.limit) * 1000) / 10;
      if (exceeded || percent >= policy.warningThresholdPercent) {
        warnings.push({
          scopeId,
          metric: check.metric,
          current: check.current,
          limit: check.limit,
          percent,
          exceeded,
        });
      }
      if (exceeded && !firstExceeded && !isOverridden(overrideRaw, check.metric, spend.dayKey, spend.monthKey)) {
        firstExceeded = {
          metric: check.metric,
          periodKey: periodKeyForMetric(check.metric, spend.dayKey, spend.monthKey),
        };
      }
    }
    const stalePause =
      policy.pausedAt !== null &&
      policy.pausedPeriodKey !== null &&
      policy.pausedPeriodKey !== spend.dayKey &&
      policy.pausedPeriodKey !== spend.monthKey;
    const nowIso = now.toISOString();
    if (rawRow) {
      if (policy.autoPause && firstExceeded) {
        if (!policy.pausedAt || policy.pauseReason !== firstExceeded.metric || policy.pausedPeriodKey !== firstExceeded.periodKey) {
          this.#db
            .prepare("UPDATE budget_policies SET paused_at = ?, pause_reason = ?, paused_period_key = ?, updated_at = ? WHERE scope_id = ?")
            .run(policy.pausedAt ?? nowIso, firstExceeded.metric, firstExceeded.periodKey, nowIso, scopeId);
          policy = {
            ...policy,
            pausedAt: policy.pausedAt ?? nowIso,
            pauseReason: firstExceeded.metric,
            pausedPeriodKey: firstExceeded.periodKey,
            updatedAt: nowIso,
          };
        }
      } else if (stalePause || (policy.pausedAt && (!policy.autoPause || !firstExceeded))) {
        this.#db
          .prepare("UPDATE budget_policies SET paused_at = NULL, pause_reason = NULL, paused_period_key = NULL, updated_at = ? WHERE scope_id = ?")
          .run(nowIso, scopeId);
        policy = { ...policy, pausedAt: null, pauseReason: null, pausedPeriodKey: null, updatedAt: nowIso };
      }
    }
    const paused = policy.autoPause && policy.pausedAt !== null;
    return { policy, spend, warnings, paused };
  }

  canStartAgentWork(agentId: string, now = new Date(), timeZone = "UTC"): { allowed: boolean; scopeId: string | null; reason: BudgetMetric | null } {
    const globalStatus = this.evaluateScope(BUDGET_GLOBAL_SCOPE, now, timeZone);
    if (globalStatus.paused) return { allowed: false, scopeId: BUDGET_GLOBAL_SCOPE, reason: globalStatus.policy.pauseReason };
    const agentStatus = this.evaluateScope(agentId, now, timeZone);
    if (agentStatus.paused) return { allowed: false, scopeId: agentId, reason: agentStatus.policy.pauseReason };
    return { allowed: true, scopeId: null, reason: null };
  }

  canRunProactiveReview(agentId: string, now = new Date(), timeZone = "UTC"): boolean {
    const work = this.canStartAgentWork(agentId, now, timeZone);
    if (!work.allowed) return false;
    const globalStatus = this.evaluateScope(BUDGET_GLOBAL_SCOPE, now, timeZone);
    if (
      globalStatus.policy.proactiveReviewDailyLimit !== null &&
      globalStatus.spend.dailyProactiveReviews >= globalStatus.policy.proactiveReviewDailyLimit
    )
      return false;
    const agentStatus = this.evaluateScope(agentId, now, timeZone);
    if (
      agentStatus.policy.proactiveReviewDailyLimit !== null &&
      agentStatus.spend.dailyProactiveReviews >= agentStatus.policy.proactiveReviewDailyLimit
    )
      return false;
    return true;
  }

  snapshot(agentIds: readonly string[], now = new Date(), timeZone = "UTC"): BudgetSnapshot {
    const configured = new Set(this.listPolicies().map((policy) => policy.scopeId));
    configured.delete(BUDGET_GLOBAL_SCOPE);
    for (const id of agentIds) configured.add(id);
    return {
      global: this.evaluateScope(BUDGET_GLOBAL_SCOPE, now, timeZone),
      agents: [...configured].map((id) => this.evaluateScope(id, now, timeZone)),
      generatedAt: now.toISOString(),
    };
  }
}
