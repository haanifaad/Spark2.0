// @vitest-environment node

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { ExternalAgentProviderAdapter } from "../backend/integrations/external-agent-adapter";
import { OpenBotIntegrationStore } from "./openbot-integration-store";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "spark-openbot-int-"));
  tempDirs.push(dir);
  return dir;
}

function createMockAdapter(): ExternalAgentProviderAdapter {
  return {
    id: "openbot",
    async connect(input) {
      if (input.secret !== "valid-secret") {
        return { ok: false, status: "auth-failed", error: "Invalid credentials" };
      }
      return {
        ok: true,
        session: {
          serverUrl: input.serverUrl,
          protocol: "ag-ui",
          headers: { Authorization: "Bearer valid-secret" },
          connectedAt: 1_700_000_000_000,
        },
      };
    },
    async listAgents() {
      return [
        {
          remoteId: "agent-a",
          name: "Agent A",
          protocol: "ag-ui",
          compatible: true,
          requestedCapabilities: ["chat"],
          requestedPermissions: ["read-context"],
        },
        {
          remoteId: "agent-b",
          name: "Agent B",
          protocol: "ag-ui",
          compatible: true,
          requestedCapabilities: ["chat"],
          requestedPermissions: [],
        },
        {
          remoteId: "agent-bad",
          name: "Incompatible Agent",
          protocol: "unsupported",
          compatible: false,
          incompatibilityReason: "Legacy RPC not supported",
          requestedCapabilities: [],
          requestedPermissions: [],
        },
      ];
    },
    async sendMessage(_session, remoteAgentId, input) {
      return { reply: `${remoteAgentId}: ${input.message}`, protocol: "ag-ui" };
    },
    async disconnect() {},
  };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("OpenBotIntegrationStore", () => {
  it("starts disconnected by default and never auto-connects or imports agents", async () => {
    const store = new OpenBotIntegrationStore({
      userDataPath: makeTempDir(),
      adapter: createMockAdapter(),
    });

    const state = await store.getState();
    expect(state.status).toBe("disconnected");
    expect(state.autoConnect).toBe(false);
    expect(state.allowToolExposure).toBe(false);
    expect(state.importedAgents).toEqual([]);

    await expect(store.listRemoteAgents()).rejects.toThrow(/Connect and authenticate/i);
  });

  it("requires explicit authentication, confirmation, selective import, and enforces isolated permissions", async () => {
    const store = new OpenBotIntegrationStore({
      userDataPath: makeTempDir(),
      adapter: createMockAdapter(),
    });

    const failed = await store.connect({
      serverUrl: "http://127.0.0.1:4100",
      authKind: "bearer-token",
      secret: "wrong",
    });
    expect(failed.status).toBe("auth-failed");

    const connected = await store.connect({
      serverUrl: "http://127.0.0.1:4100",
      authKind: "bearer-token",
      secret: "valid-secret",
    });
    expect(connected.status).toBe("connected");
    expect(connected.protocol).toBe("ag-ui");

    const remote = await store.listRemoteAgents();
    expect(remote).toHaveLength(3);

    await expect(
      store.importAgents({
        agentIds: ["agent-a"],
        mode: "external-connected",
        confirmed: false,
        permissions: ["chat"],
      }),
    ).rejects.toThrow(/confirmation is required/i);

    await expect(
      store.importAgents({
        agentIds: ["agent-bad"],
        mode: "external-connected",
        confirmed: true,
        permissions: ["chat"],
      }),
    ).rejects.toThrow(/Legacy RPC not supported/i);

    const afterImport = await store.importAgents({
      agentIds: ["agent-a"],
      mode: "external-connected",
      confirmed: true,
      permissions: ["chat"],
    });
    expect(afterImport.importedAgents).toHaveLength(1);
    const localId = afterImport.importedAgents[0]!.localAgentId;
    expect(afterImport.importedAgents[0]!.origin).toBe("external-connected");

    const reply = await store.sendMessage({ localAgentId: localId, message: "hello" });
    expect(reply.reply).toBe("agent-a: hello");

    // Revoking chat permission blocks messaging for that agent.
    await store.updateAgentPermissions({ localAgentId: localId, permissions: ["stream-events"] });
    await expect(store.sendMessage({ localAgentId: localId, message: "hello" })).rejects.toThrow(
      /does not have "chat" permission/i,
    );

    // Disconnecting gracefully prevents remote calls without affecting store integrity.
    await store.updateAgentPermissions({ localAgentId: localId, permissions: ["chat"] });
    const disconnected = await store.disconnect();
    expect(disconnected.status).toBe("disconnected");
    await expect(store.sendMessage({ localAgentId: localId, message: "hello" })).rejects.toThrow(/disconnected/i);

    // Removing imported agent cleans it up completely.
    const removed = await store.removeImportedAgent(localId);
    expect(removed.importedAgents).toEqual([]);
  });

  it("supports async safeStorage vault encryption, decryption, and reconnect persistence", async () => {
    const dir = makeTempDir();
    const vault = {
      isAvailable: async () => true,
      encrypt: async (plain: string) => `v2:${Buffer.from(plain, "utf8").toString("base64")}`,
      decrypt: async (cipher: string) => {
        if (!cipher.startsWith("v2:")) throw new Error("unexpected cipher");
        return Buffer.from(cipher.slice(3), "base64").toString("utf8");
      },
    };
    const store1 = new OpenBotIntegrationStore({ userDataPath: dir, adapter: createMockAdapter(), vault });
    const connected1 = await store1.connect({
      serverUrl: "http://127.0.0.1:4100",
      authKind: "bearer-token",
      secret: "valid-secret",
    });
    expect(connected1.status).toBe("connected");
    expect(connected1.hasStoredSecret).toBe(true);

    // Reloaded store reconnects without re-supplying secret by decrypting asynchronously.
    const store2 = new OpenBotIntegrationStore({ userDataPath: dir, adapter: createMockAdapter(), vault });
    const connected2 = await store2.connect({
      serverUrl: "http://127.0.0.1:4100",
      authKind: "bearer-token",
    });
    expect(connected2.status).toBe("connected");
  });
});
