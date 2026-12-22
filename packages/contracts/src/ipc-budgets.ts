import { isBoolean, isDynamicRecord, isString } from "./runtime-values";

export const BUDGET_GLOBAL_SCOPE = "global";

export const BUDGET_METRICS = [
  "dailyTokens",
  "monthlyTokens",
  "dailyCostUsd",
  "monthlyCostUsd",
  "proactiveDailyReviews",
] as const;
export type BudgetMetric = (typeof BUDGET_METRICS)[number];

export interface BudgetPolicy {
  scopeId: string;
  dailyTokenLimit: number | null;
  monthlyTokenLimit: number | null;
  dailyCostLimitUsd: number | null;
  monthlyCostLimitUsd: number | null;
  proactiveReviewDailyLimit: number | null;
  warningThresholdPercent: number;
  autoPause: boolean;
  pausedAt: string | null;
  pauseReason: BudgetMetric | null;
  pausedPeriodKey: string | null;
  updatedAt: string;
}

export interface BudgetPolicyInput {
  scopeId: string;
  dailyTokenLimit: number | null;
  monthlyTokenLimit: number | null;
  dailyCostLimitUsd: number | null;
  monthlyCostLimitUsd: number | null;
  proactiveReviewDailyLimit: number | null;
  warningThresholdPercent: number;
  autoPause: boolean;
}

export interface BudgetResumeInput {
  scopeId: string;
}

export interface BudgetSpendSummary {
  scopeId: string;
  dailyTokens: number;
  monthlyTokens: number;
  dailyCostUsd: number;
  monthlyCostUsd: number;
  dailyProactiveReviews: number;
  dayKey: string;
  monthKey: string;
}

export interface BudgetWarning {
  scopeId: string;
  metric: BudgetMetric;
  current: number;
  limit: number;
  percent: number;
  exceeded: boolean;
}

export interface BudgetScopeStatus {
  policy: BudgetPolicy;
  spend: BudgetSpendSummary;
  warnings: BudgetWarning[];
  paused: boolean;
}

export interface BudgetSnapshot {
  global: BudgetScopeStatus;
  agents: BudgetScopeStatus[];
  generatedAt: string;
}

export interface BudgetQueryInput {
  timeZone?: string | undefined;
}

function isPositiveIntOrNull(value: unknown): value is number | null {
  return value === null || (typeof value === "number" && Number.isSafeInteger(value) && value > 0);
}

function isNonNegativeIntOrNull(value: unknown): value is number | null {
  return value === null || (typeof value === "number" && Number.isSafeInteger(value) && value >= 0);
}

function isPositiveNumberOrNull(value: unknown): value is number | null {
  return value === null || (typeof value === "number" && Number.isFinite(value) && value > 0);
}

function isNonNegativeNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function isBudgetMetric(value: unknown): value is BudgetMetric {
  return typeof value === "string" && (BUDGET_METRICS as readonly string[]).includes(value);
}

export function defaultBudgetPolicy(scopeId: string, updatedAt = new Date().toISOString()): BudgetPolicy {
  return {
    scopeId,
    dailyTokenLimit: null,
    monthlyTokenLimit: null,
    dailyCostLimitUsd: null,
    monthlyCostLimitUsd: null,
    proactiveReviewDailyLimit: null,
    warningThresholdPercent: 80,
    autoPause: true,
    pausedAt: null,
    pauseReason: null,
    pausedPeriodKey: null,
    updatedAt,
  };
}

export function parseBudgetPolicyInput(value: unknown): BudgetPolicyInput {
  if (!isDynamicRecord(value)) throw new Error("Invalid budget policy input.");
  if (!isString(value.scopeId) || !value.scopeId.trim() || value.scopeId.length > 256)
    throw new Error("Invalid budget scope.");
  if (!isPositiveIntOrNull(value.dailyTokenLimit)) throw new Error("Invalid daily token limit.");
  if (!isPositiveIntOrNull(value.monthlyTokenLimit)) throw new Error("Invalid monthly token limit.");
  if (!isPositiveNumberOrNull(value.dailyCostLimitUsd)) throw new Error("Invalid daily cost limit.");
  if (!isPositiveNumberOrNull(value.monthlyCostLimitUsd)) throw new Error("Invalid monthly cost limit.");
  if (!isNonNegativeIntOrNull(value.proactiveReviewDailyLimit)) throw new Error("Invalid proactive review limit.");
  if (
    typeof value.warningThresholdPercent !== "number" ||
    !Number.isSafeInteger(value.warningThresholdPercent) ||
    value.warningThresholdPercent < 1 ||
    value.warningThresholdPercent > 99
  )
    throw new Error("Invalid warning threshold percent.");
  if (!isBoolean(value.autoPause)) throw new Error("Invalid auto-pause flag.");
  return {
    scopeId: value.scopeId,
    dailyTokenLimit: value.dailyTokenLimit,
    monthlyTokenLimit: value.monthlyTokenLimit,
    dailyCostLimitUsd: value.dailyCostLimitUsd,
    monthlyCostLimitUsd: value.monthlyCostLimitUsd,
    proactiveReviewDailyLimit: value.proactiveReviewDailyLimit,
    warningThresholdPercent: value.warningThresholdPercent,
    autoPause: value.autoPause,
  };
}

export function parseBudgetResumeInput(value: unknown): BudgetResumeInput {
  if (!isDynamicRecord(value) || !isString(value.scopeId) || !value.scopeId.trim() || value.scopeId.length > 256)
    throw new Error("Invalid budget resume input.");
  return { scopeId: value.scopeId };
}

export function parseBudgetQueryInput(value: unknown): BudgetQueryInput | undefined {
  if (value === undefined) return {};
  if (!isDynamicRecord(value)) throw new Error("Invalid budget query.");
  if (value.timeZone !== undefined && (!isString(value.timeZone) || !value.timeZone.trim()))
    throw new Error("Invalid budget timezone.");
  return { timeZone: value.timeZone };
}

function decodeBudgetPolicy(value: unknown): BudgetPolicy {
  if (!isDynamicRecord(value)) throw new Error("Invalid budget policy.");
  const input = parseBudgetPolicyInput(value);
  const pausedAt = value.pausedAt === null ? null : isString(value.pausedAt) ? value.pausedAt : null;
  const pauseReason = value.pauseReason === null ? null : isBudgetMetric(value.pauseReason) ? value.pauseReason : null;
  const pausedPeriodKey =
    value.pausedPeriodKey === null ? null : isString(value.pausedPeriodKey) ? value.pausedPeriodKey : null;
  const updatedAt = isString(value.updatedAt) ? value.updatedAt : new Date().toISOString();
  return { ...input, pausedAt, pauseReason, pausedPeriodKey, updatedAt };
}

function decodeBudgetSpendSummary(value: unknown): BudgetSpendSummary {
  if (!isDynamicRecord(value)) throw new Error("Invalid budget spend summary.");
  if (
    !isString(value.scopeId) ||
    !isNonNegativeNumber(value.dailyTokens) ||
    !isNonNegativeNumber(value.monthlyTokens) ||
    !isNonNegativeNumber(value.dailyCostUsd) ||
    !isNonNegativeNumber(value.monthlyCostUsd) ||
    !isNonNegativeNumber(value.dailyProactiveReviews) ||
    !isString(value.dayKey) ||
    !isString(value.monthKey)
  )
    throw new Error("Invalid budget spend summary.");
  return {
    scopeId: value.scopeId,
    dailyTokens: value.dailyTokens,
    monthlyTokens: value.monthlyTokens,
    dailyCostUsd: value.dailyCostUsd,
    monthlyCostUsd: value.monthlyCostUsd,
    dailyProactiveReviews: value.dailyProactiveReviews,
    dayKey: value.dayKey,
    monthKey: value.monthKey,
  };
}

function decodeBudgetWarning(value: unknown): BudgetWarning {
  if (!isDynamicRecord(value)) throw new Error("Invalid budget warning.");
  if (
    !isString(value.scopeId) ||
    !isBudgetMetric(value.metric) ||
    !isNonNegativeNumber(value.current) ||
    !isNonNegativeNumber(value.limit) ||
    !isNonNegativeNumber(value.percent) ||
    !isBoolean(value.exceeded)
  )
    throw new Error("Invalid budget warning.");
  return {
    scopeId: value.scopeId,
    metric: value.metric,
    current: value.current,
    limit: value.limit,
    percent: value.percent,
    exceeded: value.exceeded,
  };
}

export function decodeBudgetScopeStatus(value: unknown): BudgetScopeStatus {
  if (!isDynamicRecord(value) || !Array.isArray(value.warnings) || !isBoolean(value.paused))
    throw new Error("Invalid budget scope status.");
  return {
    policy: decodeBudgetPolicy(value.policy),
    spend: decodeBudgetSpendSummary(value.spend),
    warnings: value.warnings.map(decodeBudgetWarning),
    paused: value.paused,
  };
}

export function decodeBudgetSnapshot(value: unknown): BudgetSnapshot {
  if (!isDynamicRecord(value) || !Array.isArray(value.agents) || !isString(value.generatedAt))
    throw new Error("Invalid budget snapshot.");
  return {
    global: decodeBudgetScopeStatus(value.global),
    agents: value.agents.map(decodeBudgetScopeStatus),
    generatedAt: value.generatedAt,
  };
}

export function decodeOptionalBudgetSnapshot(value: unknown): BudgetSnapshot | null {
  return value === null ? null : decodeBudgetSnapshot(value);
}
