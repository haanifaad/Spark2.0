import { BarChart } from "@spark/charts/bar-chart";
import { Gauge, type GaugeThreshold } from "@spark/charts/gauge";
import type { ChartReferenceLine, ChartRow } from "@spark/charts/types";
import {
  analyticsTokens,
  BUDGET_GLOBAL_SCOPE,
  type BudgetMetric,
  type BudgetPolicyInput,
  type BudgetScopeStatus,
  type BudgetSnapshot,
  defaultBudgetPolicy,
  type HostAnalytics,
} from "@spark/contracts/ipc";
import type { AppTextKey } from "@spark/i18n";
import { Badge, Button, Input, Switch } from "@spark/ui";
import { usageCompact, usageCost, usageNumber } from "@spark/ui/features/usage/usage-format";
import { useText } from "@spark/ui/text";
import { createEffect, createMemo, createSignal, For, Show } from "solid-js";

const METRIC_LABELS: Record<BudgetMetric, AppTextKey> = {
  dailyTokens: "usage.budget.metric.dailyTokens",
  monthlyTokens: "usage.budget.metric.monthlyTokens",
  dailyCostUsd: "usage.budget.metric.dailyCostUsd",
  monthlyCostUsd: "usage.budget.metric.monthlyCostUsd",
  proactiveDailyReviews: "usage.budget.metric.proactiveDailyReviews",
};

interface BudgetGuardrailsSectionProps {
  snapshot: BudgetSnapshot;
  scopeId: string;
  scopeName: string;
  analytics: HostAnalytics | null;
  saving: boolean;
  onSave: (input: BudgetPolicyInput) => void;
  onResume: (scopeId: string) => void;
}

function parseOptionalInt(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

function parseOptionalNonNegInt(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

function parseOptionalUsd(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function formatInput(value: number | null): string {
  return value === null ? "" : String(value);
}

export function BudgetGuardrailsSection(props: BudgetGuardrailsSectionProps) {
  const text = useText();
  const { t } = text;

  const activeStatus = createMemo<BudgetScopeStatus>(() => {
    if (props.scopeId === BUDGET_GLOBAL_SCOPE) return props.snapshot.global;
    return (
      props.snapshot.agents.find((entry) => entry.policy.scopeId === props.scopeId) ?? {
        policy: defaultBudgetPolicy(props.scopeId),
        spend: {
          scopeId: props.scopeId,
          dailyTokens: 0,
          monthlyTokens: 0,
          dailyCostUsd: 0,
          monthlyCostUsd: 0,
          dailyProactiveReviews: 0,
          dayKey: props.snapshot.global.spend.dayKey,
          monthKey: props.snapshot.global.spend.monthKey,
        },
        warnings: [],
        paused: false,
      }
    );
  });

  const [dailyTokens, setDailyTokens] = createSignal("");
  const [monthlyTokens, setMonthlyTokens] = createSignal("");
  const [dailyCost, setDailyCost] = createSignal("");
  const [monthlyCost, setMonthlyCost] = createSignal("");
  const [proactiveReviews, setProactiveReviews] = createSignal("");
  const [warningPercent, setWarningPercent] = createSignal("80");
  const [autoPause, setAutoPause] = createSignal(true);
  const [editing, setEditing] = createSignal(false);

  createEffect(
    () => [props.scopeId, activeStatus().policy.updatedAt] as const,
    () => {
      const policy = activeStatus().policy;
      setDailyTokens(formatInput(policy.dailyTokenLimit));
      setMonthlyTokens(formatInput(policy.monthlyTokenLimit));
      setDailyCost(formatInput(policy.dailyCostLimitUsd));
      setMonthlyCost(formatInput(policy.monthlyCostLimitUsd));
      setProactiveReviews(formatInput(policy.proactiveReviewDailyLimit));
      setWarningPercent(String(policy.warningThresholdPercent));
      setAutoPause(policy.autoPause);
    },
  );

  const gauges = createMemo(() => {
    const status = activeStatus();
    const { policy, spend } = status;
    const threshold = policy.warningThresholdPercent / 100;
    const items: Array<{
      key: BudgetMetric;
      title: string;
      value: number;
      max: number;
      thresholds: GaugeThreshold[];
      formatValue: (v: number) => string;
    }> = [];

    const addGauge = (
      key: BudgetMetric,
      value: number,
      limit: number | null,
      formatValue: (v: number) => string,
    ) => {
      if (limit === null || limit <= 0) return;
      items.push({
        key,
        title: t(METRIC_LABELS[key]),
        value,
        max: limit,
        thresholds: [
          { value: limit * threshold, tone: "warning", label: t("usage.budget.warningAt", { percent: policy.warningThresholdPercent }) },
          { value: limit, tone: "danger", label: t("usage.budget.limitLabel") },
        ],
        formatValue,
      });
    };

    addGauge("dailyCostUsd", spend.dailyCostUsd, policy.dailyCostLimitUsd, (v) => usageCost(v, text));
    addGauge("monthlyCostUsd", spend.monthlyCostUsd, policy.monthlyCostLimitUsd, (v) => usageCost(v, text));
    addGauge("dailyTokens", spend.dailyTokens, policy.dailyTokenLimit, (v) => usageCompact(v, text));
    addGauge("monthlyTokens", spend.monthlyTokens, policy.monthlyTokenLimit, (v) => usageCompact(v, text));
    addGauge("proactiveDailyReviews", spend.dailyProactiveReviews, policy.proactiveReviewDailyLimit, (v) =>
      usageNumber(v, text),
    );
    return items;
  });

  const dailyCostChartData = createMemo<{
    rows: ChartRow[];
    referenceLines: ChartReferenceLine[];
  }>(() => {
    const analytics = props.analytics;
    const limit = activeStatus().policy.dailyCostLimitUsd;
    const warning = activeStatus().policy.warningThresholdPercent;
    if (!analytics || analytics.daily.length === 0) return { rows: [], referenceLines: [] };
    const rows: ChartRow[] = analytics.daily.slice(-14).map((day) => ({
      date: day.date.slice(5),
      cost: day.estimatedCostUsd ?? 0,
      tokens: analyticsTokens(day),
    }));
    const referenceLines: ChartReferenceLine[] = [];
    if (limit !== null && limit > 0) {
      referenceLines.push({ axis: "value", at: limit, label: t("usage.budget.limitLabel") });
      referenceLines.push({
        axis: "value",
        at: limit * (warning / 100),
        label: t("usage.budget.warningAt", { percent: warning }),
      });
    }
    return { rows, referenceLines };
  });

  const pausedNotice = createMemo(() => {
    const current = activeStatus();
    if (current.paused) return current;
    if (props.scopeId !== BUDGET_GLOBAL_SCOPE && props.snapshot.global.paused) return props.snapshot.global;
    return null;
  });

  const activeWarnings = createMemo(() => {
    const list = [...activeStatus().warnings];
    if (props.scopeId !== BUDGET_GLOBAL_SCOPE) {
      for (const warning of props.snapshot.global.warnings) list.push(warning);
    }
    return list;
  });

  function submitBudget(event: SubmitEvent) {
    event.preventDefault();
    const thresholdRaw = Number(warningPercent().trim());
    const warningThresholdPercent =
      Number.isSafeInteger(thresholdRaw) && thresholdRaw >= 1 && thresholdRaw <= 99 ? thresholdRaw : 80;
    props.onSave({
      scopeId: props.scopeId,
      dailyTokenLimit: parseOptionalInt(dailyTokens()),
      monthlyTokenLimit: parseOptionalInt(monthlyTokens()),
      dailyCostLimitUsd: parseOptionalUsd(dailyCost()),
      monthlyCostLimitUsd: parseOptionalUsd(monthlyCost()),
      proactiveReviewDailyLimit: parseOptionalNonNegInt(proactiveReviews()),
      warningThresholdPercent,
      autoPause: autoPause(),
    });
    setEditing(false);
  }

  return (
    <section class="budget-guardrails" aria-label={t("usage.budget.title")}>
      <div class="agent-usage-section-header">
        <div class="budget-guardrails-heading">
          <h3>
            {t("usage.budget.title")} · {props.scopeName}
          </h3>
          <Show when={activeStatus().paused}>
            <Badge variant="destructive-light">{t("usage.budget.pausedBadge")}</Badge>
          </Show>
          <Show when={!activeStatus().paused && activeWarnings().length > 0}>
            <Badge variant="warning-light">{t("usage.budget.warningBadge")}</Badge>
          </Show>
        </div>
        <div class="budget-guardrails-actions">
          <Show when={pausedNotice()}>
            {(paused) => (
              <Button
                variant="secondary"
                size="sm"
                disabled={props.saving}
                onClick={() => props.onResume(paused().policy.scopeId)}
              >
                {t("usage.budget.resume")}
              </Button>
            )}
          </Show>
          <Button variant="outline" size="sm" onClick={() => setEditing((open) => !open)}>
            {editing() ? t("common.cancel") : t("usage.budget.configure")}
          </Button>
        </div>
      </div>

      <Show when={pausedNotice()}>
        {(paused) => {
          const reason = () => paused().policy.pauseReason;
          const label = () => {
            const current = reason();
            return current ? t(METRIC_LABELS[current]) : "";
          };
          return (
            <div class="budget-guardrails-banner is-danger" role="alert">
              <span>
                {t("usage.budget.pausedMessage", {
                  metric: label(),
                })}
              </span>
            </div>
          );
        }}
      </Show>

      <Show when={!pausedNotice() && activeWarnings().length > 0}>
        <div class="budget-guardrails-banner is-warning" role="status">
          <For each={activeWarnings()}>
            {(warning) => (
              <span>
                {t("usage.budget.warningMessage", {
                  metric: t(METRIC_LABELS[warning.metric]),
                  percent: String(warning.percent),
                })}
              </span>
            )}
          </For>
        </div>
      </Show>

      <dl class="budget-guardrails-summary">
        <div>
          <dt>{t("usage.budget.metric.dailyCostUsd")}</dt>
          <dd>{usageCost(activeStatus().spend.dailyCostUsd, text)}</dd>
        </div>
        <div>
          <dt>{t("usage.budget.metric.monthlyCostUsd")}</dt>
          <dd>{usageCost(activeStatus().spend.monthlyCostUsd, text)}</dd>
        </div>
        <div>
          <dt>{t("usage.budget.metric.dailyTokens")}</dt>
          <dd>{usageCompact(activeStatus().spend.dailyTokens, text)}</dd>
        </div>
        <div>
          <dt>{t("usage.budget.metric.monthlyTokens")}</dt>
          <dd>{usageCompact(activeStatus().spend.monthlyTokens, text)}</dd>
        </div>
        <div>
          <dt>{t("usage.budget.metric.proactiveDailyReviews")}</dt>
          <dd>{usageNumber(activeStatus().spend.dailyProactiveReviews, text)}</dd>
        </div>
      </dl>

      <Show when={gauges().length > 0}>
        <div class="budget-guardrails-gauges">
          <For each={gauges()}>
            {(gauge) => (
              <div class="budget-guardrails-gauge-card">
                <Gauge
                  value={gauge.value}
                  min={0}
                  max={gauge.max}
                  title={gauge.title}
                  thresholds={gauge.thresholds}
                  thresholdDisplay="both"
                  height={180}
                  formatValue={gauge.formatValue}
                />
              </div>
            )}
          </For>
        </div>
      </Show>

      <Show when={dailyCostChartData().rows.length > 0 && activeStatus().policy.dailyCostLimitUsd !== null}>
        <div class="budget-guardrails-chart">
          <BarChart
            data={dailyCostChartData().rows}
            x="date"
            series={[{ key: "cost", label: t("usage.budget.metric.dailyCostUsd") }]}
            title={t("usage.budget.chartTitle")}
            height={220}
            referenceLines={dailyCostChartData().referenceLines}
            formatValue={(v) => usageCost(v, text)}
          />
        </div>
      </Show>

      <Show when={editing()}>
        <form class="budget-guardrails-form" onSubmit={submitBudget}>
          <div class="budget-guardrails-fields">
            <label class="budget-guardrails-field">
              <span>{t("usage.budget.field.dailyCost")}</span>
              <Input
                type="number"
                min="0.01"
                step="0.01"
                placeholder={t("usage.budget.unlimited")}
                value={dailyCost()}
                onInput={(e) => setDailyCost(e.currentTarget.value)}
              />
            </label>
            <label class="budget-guardrails-field">
              <span>{t("usage.budget.field.monthlyCost")}</span>
              <Input
                type="number"
                min="0.01"
                step="0.01"
                placeholder={t("usage.budget.unlimited")}
                value={monthlyCost()}
                onInput={(e) => setMonthlyCost(e.currentTarget.value)}
              />
            </label>
            <label class="budget-guardrails-field">
              <span>{t("usage.budget.field.dailyTokens")}</span>
              <Input
                type="number"
                min="1"
                step="1000"
                placeholder={t("usage.budget.unlimited")}
                value={dailyTokens()}
                onInput={(e) => setDailyTokens(e.currentTarget.value)}
              />
            </label>
            <label class="budget-guardrails-field">
              <span>{t("usage.budget.field.monthlyTokens")}</span>
              <Input
                type="number"
                min="1"
                step="10000"
                placeholder={t("usage.budget.unlimited")}
                value={monthlyTokens()}
                onInput={(e) => setMonthlyTokens(e.currentTarget.value)}
              />
            </label>
            <label class="budget-guardrails-field">
              <span>{t("usage.budget.field.proactiveReviews")}</span>
              <Input
                type="number"
                min="0"
                step="1"
                placeholder={t("usage.budget.unlimited")}
                value={proactiveReviews()}
                onInput={(e) => setProactiveReviews(e.currentTarget.value)}
              />
            </label>
            <label class="budget-guardrails-field">
              <span>{t("usage.budget.field.warningPercent")}</span>
              <Input
                type="number"
                min="1"
                max="99"
                step="1"
                value={warningPercent()}
                onInput={(e) => setWarningPercent(e.currentTarget.value)}
              />
            </label>
          </div>
          <div class="budget-guardrails-form-footer">
            <label class="budget-guardrails-toggle">
              <Switch checked={autoPause()} onChange={setAutoPause} />
              <span>{t("usage.budget.field.autoPause")}</span>
            </label>
            <Button type="submit" size="sm" disabled={props.saving}>
              {t("common.save")}
            </Button>
          </div>
        </form>
      </Show>
    </section>
  );
}
