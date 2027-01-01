import type { DatabaseSync } from "node:sqlite";
import { databaseRow, requiredNumberColumn, requiredStringColumn } from "../database/database-rows";
import { cachedStatement } from "../database/statement-cache";

export type DecisionProviderKind = "workers-ai" | "jev" | "openrouter" | "custom-systemone" | "custom-openai";

export interface DecisionRouterConfig {
  enabled: boolean;
  provider: DecisionProviderKind;
  apiKey: string;
  accountId?: string;
  baseUrl?: string;
  model?: string;
  timeoutMs?: number;
  confidenceThreshold?: number;
}

export interface ChannelMemberCandidate {
  id: string;
  name: string;
  title?: string;
  description?: string;
}

export interface ChannelRoutingInput {
  channelName: string;
  messageText: string;
  recentLines: string[];
  candidates: ChannelMemberCandidate[];
  fallbackLeadId: string;
}

export type ChannelRoutingDecision =
  | { mode: "member"; agentId: string; confidence: number; provider: DecisionProviderKind; latencyMs: number }
  | { mode: "all"; confidence: number; provider: DecisionProviderKind; latencyMs: number }
  | { mode: "lead"; agentId: string; reason: string; latencyMs: number };

export function validateDecisionBaseUrl(rawUrl: string): string {
  const url = new URL(rawUrl);
  const isLoopback = url.hostname === "127.0.0.1" || url.hostname === "localhost" || url.hostname === "::1";
  if (url.protocol !== "https:" && !(url.protocol === "http:" && isLoopback)) {
    throw new Error("Decision endpoint URL must use HTTPS (or HTTP on loopback only).");
  }
  return url.toString().replace(/\/+$/, "");
}

function buildStateSummary(input: ChannelRoutingInput): string {
  const members = input.candidates
    .map((m) => `- ${m.id} (${m.name}${m.title ? `, ${m.title}` : ""}): ${m.description ?? ""}`.trim())
    .join("\n");
  const history = input.recentLines.slice(-6).join("\n");
  return `Channel: ${input.channelName}\nMembers:\n${members}\nRecent:\n${history}\nNew message: ${input.messageText}`;
}

export async function routeChannelSpeaker(
  config: DecisionRouterConfig,
  input: ChannelRoutingInput,
  fetchImpl: typeof fetch = fetch,
): Promise<ChannelRoutingDecision> {
  const started = Date.now();
  const threshold = config.confidenceThreshold ?? 0.6;
  if (!config.enabled || !config.apiKey.trim() || input.candidates.length === 0) {
    return { mode: "lead", agentId: input.fallbackLeadId, reason: "router-disabled", latencyMs: 0 };
  }

  const choiceIds = [...input.candidates.map((c) => c.id), "several_members"];
  const state = buildStateSummary(input);
  const timeoutMs = Math.max(250, Math.min(10_000, config.timeoutMs ?? 2_500));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    let probabilities: Record<string, number> = {};

    if (config.provider === "workers-ai") {
      if (!config.accountId?.trim()) {
        return { mode: "lead", agentId: input.fallbackLeadId, reason: "missing-account-id", latencyMs: 0 };
      }
      const model = config.model || "@cf/typesafe/clef-flash";
      const res = await fetchImpl(
        `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(config.accountId)}/ai/run/${model}`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({ state, questions: { responder: { type: "choice", choices: choiceIds } } }),
          signal: controller.signal,
        },
      );
      if (!res.ok) throw new Error(`Workers AI HTTP ${res.status}`);
      const json = (await res.json()) as { result?: { answers?: { responder?: Record<string, number> } } };
      probabilities = json.result?.answers?.responder ?? {};
    } else if (config.provider === "jev" || config.provider === "custom-systemone") {
      const base =
        config.provider === "jev" ? "https://api.typesafe.ai/v1" : validateDecisionBaseUrl(config.baseUrl ?? "");
      const res = await fetchImpl(`${base}/systemone`, {
        method: "POST",
        headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: config.model || "jev-1.13",
          state,
          questions: { responder: { type: "choice", choices: choiceIds } },
        }),
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`Decision HTTP ${res.status}`);
      const json = (await res.json()) as { answers?: { responder?: Record<string, number> } };
      probabilities = json.answers?.responder ?? {};
    } else {
      const base =
        config.provider === "openrouter"
          ? "https://openrouter.ai/api/v1"
          : validateDecisionBaseUrl(config.baseUrl ?? "");
      const res = await fetchImpl(`${base}/decisions`, {
        method: "POST",
        headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: config.model || "typesafe/jev-1.13",
          input: state,
          questions: [{ choice: { choices: choiceIds } }],
        }),
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`Decisions HTTP ${res.status}`);
      const json = (await res.json()) as { answers?: Array<Record<string, number>> };
      probabilities = json.answers?.[0] ?? {};
    }

    let bestId = "";
    let bestProb = 0;
    for (const candidate of choiceIds) {
      const p = Number(probabilities[candidate] ?? 0);
      if (p > bestProb) {
        bestProb = p;
        bestId = candidate;
      }
    }

    const latencyMs = Date.now() - started;
    if (bestProb < threshold || !bestId) {
      return { mode: "lead", agentId: input.fallbackLeadId, reason: "low-confidence", latencyMs };
    }
    if (bestId === "several_members") {
      return { mode: "all", confidence: bestProb, provider: config.provider, latencyMs };
    }
    return { mode: "member", agentId: bestId, confidence: bestProb, provider: config.provider, latencyMs };
  } catch (err) {
    return {
      mode: "lead",
      agentId: input.fallbackLeadId,
      reason: err instanceof Error ? err.message : "decision-error",
      latencyMs: Date.now() - started,
    };
  } finally {
    clearTimeout(timer);
  }
}

export const REDACTED_DECISION_API_KEY = "********";

export function redactDecisionRouterConfig(config: DecisionRouterConfig): DecisionRouterConfig {
  return {
    ...config,
    apiKey: config.apiKey ? REDACTED_DECISION_API_KEY : "",
  };
}

export class DecisionRouterStore {
  constructor(private readonly db: DatabaseSync) {}

  getConfig(): DecisionRouterConfig {
    const row = databaseRow(
      cachedStatement(
        this.db,
        `SELECT enabled, provider, api_key, account_id, base_url, model, confidence_threshold
         FROM decision_router_config WHERE id = 1`,
      ).get(),
    );
    if (!row) {
      return {
        enabled: false,
        provider: "jev",
        apiKey: "",
        accountId: "",
        baseUrl: "",
        model: "",
        confidenceThreshold: 0.6,
      };
    }
    const providerRaw = requiredStringColumn(row, "provider");
    const provider: DecisionProviderKind =
      providerRaw === "workers-ai" ||
      providerRaw === "openrouter" ||
      providerRaw === "custom-systemone" ||
      providerRaw === "custom-openai"
        ? providerRaw
        : "jev";
    return {
      enabled: requiredNumberColumn(row, "enabled") === 1,
      provider,
      apiKey: requiredStringColumn(row, "api_key"),
      accountId: requiredStringColumn(row, "account_id"),
      baseUrl: requiredStringColumn(row, "base_url"),
      model: requiredStringColumn(row, "model"),
      confidenceThreshold: requiredNumberColumn(row, "confidence_threshold"),
    };
  }

  setConfig(input: DecisionRouterConfig): DecisionRouterConfig {
    if (input.baseUrl?.trim()) {
      validateDecisionBaseUrl(input.baseUrl.trim());
    }
    const trimmedKey = input.apiKey.trim();
    const apiKey = trimmedKey === REDACTED_DECISION_API_KEY ? this.getConfig().apiKey : trimmedKey;
    const threshold = Math.max(0.1, Math.min(0.99, input.confidenceThreshold ?? 0.6));
    cachedStatement(
      this.db,
      `INSERT INTO decision_router_config
         (id, enabled, provider, api_key, account_id, base_url, model, confidence_threshold, updated_at)
       VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         enabled = excluded.enabled,
         provider = excluded.provider,
         api_key = excluded.api_key,
         account_id = excluded.account_id,
         base_url = excluded.base_url,
         model = excluded.model,
         confidence_threshold = excluded.confidence_threshold,
         updated_at = excluded.updated_at`,
    ).run(
      input.enabled ? 1 : 0,
      input.provider,
      apiKey,
      (input.accountId ?? "").trim(),
      (input.baseUrl ?? "").trim(),
      (input.model ?? "").trim(),
      threshold,
      new Date().toISOString(),
    );
    return this.getConfig();
  }
}
