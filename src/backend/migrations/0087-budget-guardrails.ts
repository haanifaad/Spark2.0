import type { OpenBotMigration } from "./migration";

export const migration: OpenBotMigration = {
  version: 87,
  name: "budget-guardrails",
  up: (db) =>
    db.exec(`
      CREATE TABLE IF NOT EXISTS budget_policies (
        scope_id TEXT PRIMARY KEY NOT NULL,
        daily_token_limit INTEGER CHECK(daily_token_limit IS NULL OR daily_token_limit > 0),
        monthly_token_limit INTEGER CHECK(monthly_token_limit IS NULL OR monthly_token_limit > 0),
        daily_cost_limit_usd REAL CHECK(daily_cost_limit_usd IS NULL OR daily_cost_limit_usd > 0),
        monthly_cost_limit_usd REAL CHECK(monthly_cost_limit_usd IS NULL OR monthly_cost_limit_usd > 0),
        proactive_review_daily_limit INTEGER CHECK(proactive_review_daily_limit IS NULL OR proactive_review_daily_limit >= 0),
        warning_threshold_percent INTEGER NOT NULL DEFAULT 80 CHECK(warning_threshold_percent BETWEEN 1 AND 99),
        auto_pause INTEGER NOT NULL DEFAULT 1 CHECK(auto_pause IN (0, 1)),
        paused_at TEXT,
        pause_reason TEXT,
        paused_period_key TEXT,
        override_period_key TEXT,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS budget_proactive_reviews (
        day TEXT NOT NULL,
        agent_id TEXT NOT NULL,
        review_count INTEGER NOT NULL DEFAULT 0 CHECK(review_count >= 0),
        PRIMARY KEY(day, agent_id)
      );
      CREATE INDEX IF NOT EXISTS agent_usage_occurred_at ON agent_usage_records(occurred_at);
    `),
};
