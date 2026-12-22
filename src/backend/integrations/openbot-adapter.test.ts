// @vitest-environment node

import { describe, expect, it } from "vitest";
import { OpenBotAdapter, type FetchLike } from "./openbot-adapter";

describe("OpenBotAdapter", () => {
  it("prefers AG-UI when supported and parses SSE text events without exposing SPARK tools", async () => {
    const requests: Array<{ url: string; method: string; headers: HeadersInit | undefined; body?: string }> = [];
    const fetchFn: FetchLike = async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      requests.push({
        url,
        method: init?.method ?? "GET",
        headers: init?.headers,
        body: typeof init?.body === "string" ? init.body : undefined,
      });

      if (url.endsWith("/ag-ui/info")) {
        return new Response(JSON.stringify({ protocol: "ag-ui", version: "1.0" }), { status: 200 });
      }
      if (url.endsWith("/ag-ui/agents")) {
        return new Response(
          JSON.stringify({
            agents: [
              { id: "ob-1", name: "Planner", protocol: "ag-ui", capabilities: ["chat"] },
              { id: "ob-2", name: "LegacyBot", protocol: "legacy-rpc" },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/ag-ui/runs")) {
        const sse = [
          'data: {"type":"RUN_STARTED","runId":"run-1"}',
          'data: {"type":"TEXT_MESSAGE_CONTENT","delta":"Hello from "}',
          'data: {"type":"TEXT_MESSAGE_CONTENT","delta":"OpenBot!"}',
          'data: {"type":"RUN_FINISHED","runId":"run-1"}',
          "",
        ].join("\n");
        return new Response(sse, { status: 200, headers: { "content-type": "text/event-stream" } });
      }
      return new Response("Not Found", { status: 404 });
    };

    const adapter = new OpenBotAdapter({ fetchFn });
    const connected = await adapter.connect({
      serverUrl: "http://127.0.0.1:4100/",
      authKind: "bearer-token",
      secret: "secret-token",
      preferredProtocol: "ag-ui",
    });

    expect(connected.ok).toBe(true);
    if (!connected.ok) return;
    expect(connected.session.protocol).toBe("ag-ui");

    const agents = await adapter.listAgents(connected.session);
    expect(agents).toHaveLength(2);
    expect(agents[0]?.compatible).toBe(true);
    expect(agents[1]?.compatible).toBe(false);
    expect(agents[1]?.protocol).toBe("unsupported");

    const reply = await adapter.sendMessage(connected.session, "ob-1", { message: "Hi" });
    expect(reply).toEqual({ reply: "Hello from OpenBot!", protocol: "ag-ui", runId: "run-1" });

    const runReq = requests.find((req) => req.url.endsWith("/ag-ui/runs"));
    expect(runReq?.body).toBeDefined();
    expect(JSON.parse(runReq!.body!)).toMatchObject({ agentId: "ob-1", tools: [] });
  });

  it("reports auth-failed on 401/403 without falling back", async () => {
    const adapter = new OpenBotAdapter({
      fetchFn: async () => new Response("Unauthorized", { status: 401 }),
    });

    const result = await adapter.connect({
      serverUrl: "http://127.0.0.1:4100",
      authKind: "bearer-token",
      secret: "bad-token",
    });

    expect(result).toEqual({
      ok: false,
      status: "auth-failed",
      error: "Authentication rejected by OpenBot server (HTTP 401).",
    });
  });
});
