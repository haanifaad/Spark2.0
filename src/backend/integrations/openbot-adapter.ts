import { randomUUID } from "node:crypto";
import type {
  ExternalProtocolKind,
  OpenBotConnectInput,
  OpenBotRemoteAgent,
  OpenBotSendMessageResult,
} from "@spark/contracts/external-integrations";
import { isArrayOf, isDynamicRecord, isString } from "@spark/contracts/runtime-values";
import type { AdapterAuthSession, AdapterConnectResult, ExternalAgentProviderAdapter } from "./external-agent-adapter";

const REQUEST_TIMEOUT_MS = 10_000;
const RUN_TIMEOUT_MS = 60_000;

export type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export interface OpenBotAdapterOptions {
  fetchFn?: FetchLike;
}

interface ProbeEndpoint {
  path: string;
  protocol: ExternalProtocolKind;
}

// Prefer AG-UI discovery/endpoints first; fall back to authenticated OpenBot agent REST endpoints only if declared.
const CAPABILITY_PROBES: readonly ProbeEndpoint[] = [
  { path: "/ag-ui/info", protocol: "ag-ui" },
  { path: "/ag-ui/agents", protocol: "ag-ui" },
  { path: "/v1/ag-ui/agents", protocol: "ag-ui" },
  { path: "/v1/agents", protocol: "http-rest" },
];

export function normalizeServerUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  const parsed = new URL(trimmed);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("OpenBot server URL must use http:// or https://.");
  }
  return parsed.origin + parsed.pathname.replace(/\/+$/u, "");
}

function buildAuthHeaders(input: Pick<OpenBotConnectInput, "authKind" | "secret">): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: "application/json, text/event-stream",
  };
  const secret = input.secret?.trim();
  if (input.authKind === "bearer-token") {
    if (!secret) throw new Error("Bearer token is required.");
    headers.Authorization = `Bearer ${secret}`;
  } else if (input.authKind === "api-key") {
    if (!secret) throw new Error("API key is required.");
    headers["X-API-Key"] = secret;
  }
  return headers;
}

function parseRemoteAgent(raw: unknown, serverProtocol: ExternalProtocolKind): OpenBotRemoteAgent | null {
  if (!isDynamicRecord(raw)) return null;
  const remoteId = isString(raw.id) ? raw.id : isString(raw.agentId) ? raw.agentId : null;
  const name = isString(raw.name) ? raw.name : remoteId;
  if (!remoteId || !name) return null;

  const description = isString(raw.description) ? raw.description : undefined;
  const requestedCapabilities = isArrayOf(raw.capabilities, isString) ? raw.capabilities : [];
  const requestedPermissions = isArrayOf(raw.permissions, isString) ? raw.permissions : [];

  const declaredProtocol = raw.protocol;
  let protocol: ExternalProtocolKind = serverProtocol;
  let compatible = true;
  let incompatibilityReason: string | undefined;

  if (isString(declaredProtocol)) {
    if (declaredProtocol === "ag-ui" || declaredProtocol === "http-rest") {
      protocol = declaredProtocol;
    } else {
      protocol = "unsupported";
      compatible = false;
      incompatibilityReason = `Unsupported agent protocol "${declaredProtocol}".`;
    }
  }

  if (compatible && raw.compatible === false) {
    compatible = false;
    incompatibilityReason = isString(raw.incompatibilityReason)
      ? raw.incompatibilityReason
      : "Agent reported itself as incompatible with SPARK.";
  }

  return {
    remoteId,
    name,
    ...(description ? { description } : {}),
    protocol,
    compatible,
    ...(incompatibilityReason ? { incompatibilityReason } : {}),
    requestedCapabilities,
    requestedPermissions,
  };
}

function extractAgentList(payload: unknown): unknown[] {
  if (Array.isArray(payload)) return payload;
  if (isDynamicRecord(payload) && Array.isArray(payload.agents)) return payload.agents;
  if (isDynamicRecord(payload) && Array.isArray(payload.data)) return payload.data;
  return [];
}

function parseAgUiSseText(rawStream: string): { reply: string; runId?: string } {
  let reply = "";
  let runId: string | undefined;
  const lines = rawStream.split(/\r?\n/u);
  for (const line of lines) {
    if (!line.startsWith("data:")) continue;
    const data = line.slice(5).trim();
    if (!data || data === "[DONE]") continue;
    try {
      const event = JSON.parse(data) as Record<string, unknown>;
      if (isString(event.runId)) runId = event.runId;
      if (event.type === "RUN_ERROR") {
        const message = isString(event.message) ? event.message : "OpenBot AG-UI run failed.";
        throw new Error(message);
      }
      if (event.type === "TEXT_MESSAGE_CONTENT" && isString(event.delta)) {
        reply += event.delta;
      } else if (event.type === "TEXT_MESSAGE_CHUNK" && isString(event.delta)) {
        reply += event.delta;
      } else if (isString(event.text)) {
        reply += event.text;
      }
    } catch (error) {
      if (error instanceof SyntaxError) continue;
      throw error;
    }
  }
  return { reply, ...(runId ? { runId } : {}) };
}

export class OpenBotAdapter implements ExternalAgentProviderAdapter {
  readonly id = "openbot";
  readonly #fetch: FetchLike;

  constructor(options: OpenBotAdapterOptions = {}) {
    this.#fetch = options.fetchFn ?? fetch;
  }

  async connect(input: OpenBotConnectInput): Promise<AdapterConnectResult> {
    let serverUrl: string;
    let headers: Record<string, string>;
    try {
      serverUrl = normalizeServerUrl(input.serverUrl);
      headers = buildAuthHeaders(input);
    } catch (error) {
      return {
        ok: false,
        status: "auth-failed",
        error: error instanceof Error ? error.message : "Invalid OpenBot connection configuration.",
      };
    }

    const probes =
      input.preferredProtocol === "ag-ui"
        ? CAPABILITY_PROBES.filter((probe) => probe.protocol === "ag-ui")
        : CAPABILITY_PROBES;

    let sawReachableIncompatible = false;

    for (const probe of probes) {
      try {
        const response = await this.#fetch(`${serverUrl}${probe.path}`, {
          method: "GET",
          headers,
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        if (response.status === 401 || response.status === 403) {
          return {
            ok: false,
            status: "auth-failed",
            error: `Authentication rejected by OpenBot server (HTTP ${response.status}).`,
          };
        }
        if (response.ok) {
          return {
            ok: true,
            session: {
              serverUrl,
              protocol: probe.protocol,
              headers,
              connectedAt: Date.now(),
            },
          };
        }
        if (response.status !== 404) {
          sawReachableIncompatible = true;
        }
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") {
          return { ok: false, status: "unreachable", error: "Timed out connecting to OpenBot server." };
        }
      }
    }

    return sawReachableIncompatible
      ? {
          ok: false,
          status: "incompatible",
          error: "OpenBot server responded, but does not expose a supported AG-UI or agent API.",
        }
      : {
          ok: false,
          status: "unreachable",
          error: `Could not reach OpenBot server at ${serverUrl}.`,
        };
  }

  async listAgents(session: AdapterAuthSession): Promise<OpenBotRemoteAgent[]> {
    const path = session.protocol === "ag-ui" ? "/ag-ui/agents" : "/v1/agents";
    const fallbackPath = session.protocol === "ag-ui" ? "/v1/ag-ui/agents" : null;

    let response = await this.#fetch(`${session.serverUrl}${path}`, {
      method: "GET",
      headers: session.headers,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    if (response.status === 404 && fallbackPath) {
      response = await this.#fetch(`${session.serverUrl}${fallbackPath}`, {
        method: "GET",
        headers: session.headers,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    }

    if (response.status === 401 || response.status === 403) {
      throw new Error("OpenBot authentication expired or was rejected.");
    }
    if (!response.ok) {
      throw new Error(`Failed to list OpenBot agents (HTTP ${response.status}).`);
    }

    const payload: unknown = await response.json();
    const rawAgents = extractAgentList(payload);
    return rawAgents
      .map((item) => parseRemoteAgent(item, session.protocol))
      .filter((agent): agent is OpenBotRemoteAgent => agent !== null);
  }

  async sendMessage(
    session: AdapterAuthSession,
    remoteAgentId: string,
    input: { message: string; threadId?: string | undefined },
    signal?: AbortSignal,
  ): Promise<OpenBotSendMessageResult> {
    const combinedSignal = signal
      ? AbortSignal.any([signal, AbortSignal.timeout(RUN_TIMEOUT_MS)])
      : AbortSignal.timeout(RUN_TIMEOUT_MS);

    if (session.protocol === "ag-ui") {
      const runId = randomUUID();
      const threadId = input.threadId ?? randomUUID();
      const response = await this.#fetch(`${session.serverUrl}/ag-ui/runs`, {
        method: "POST",
        headers: {
          ...session.headers,
          "Content-Type": "application/json",
          Accept: "text/event-stream, application/json",
        },
        body: JSON.stringify({
          threadId,
          runId,
          agentId: remoteAgentId,
          messages: [{ id: randomUUID(), role: "user", content: input.message }],
          // Never expose SPARK internal tools to external OpenBot servers.
          tools: [],
        }),
        signal: combinedSignal,
      });

      if (response.status === 401 || response.status === 403) {
        throw new Error("OpenBot authentication rejected.");
      }
      if (!response.ok) {
        throw new Error(`OpenBot AG-UI run failed (HTTP ${response.status}).`);
      }

      const contentType = response.headers.get("content-type") ?? "";
      if (contentType.includes("text/event-stream")) {
        const text = await response.text();
        const parsed = parseAgUiSseText(text);
        return { reply: parsed.reply, protocol: "ag-ui", runId: parsed.runId ?? runId };
      }

      const json = (await response.json()) as Record<string, unknown>;
      const reply = isString(json.reply) ? json.reply : isString(json.content) ? json.content : "";
      return { reply, protocol: "ag-ui", runId };
    }

    const response = await this.#fetch(`${session.serverUrl}/v1/agents/${encodeURIComponent(remoteAgentId)}/messages`, {
      method: "POST",
      headers: {
        ...session.headers,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        message: input.message,
        ...(input.threadId ? { threadId: input.threadId } : {}),
        tools: [],
      }),
      signal: combinedSignal,
    });

    if (response.status === 401 || response.status === 403) {
      throw new Error("OpenBot authentication rejected.");
    }
    if (!response.ok) {
      throw new Error(`OpenBot agent request failed (HTTP ${response.status}).`);
    }

    const json = (await response.json()) as Record<string, unknown>;
    const reply = isString(json.reply) ? json.reply : isString(json.content) ? json.content : "";
    return { reply, protocol: session.protocol };
  }

  async disconnect(_session: AdapterAuthSession): Promise<void> {
    // Stateless HTTP/SSE sessions require no remote teardown; caller clears in-memory session & headers.
  }
}
