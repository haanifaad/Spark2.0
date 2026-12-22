import type {
  OpenBotAuthKind,
  OpenBotConnectInput,
  OpenBotImportAgentsInput,
  OpenBotIntegrationState,
  OpenBotRemoteAgent,
  OpenBotUpdateAgentPermissionsInput,
} from "@spark/contracts/external-integrations";
import { createSignal } from "solid-js";

const DEFAULT_STATE: OpenBotIntegrationState = {
  status: "disconnected",
  serverUrl: null,
  authKind: "bearer-token",
  hasStoredSecret: false,
  protocol: null,
  autoConnect: false,
  allowToolExposure: false,
  lastError: null,
  lastConnectedAt: null,
  importedAgents: [],
};

function api() {
  return window.openbot?.openbotIntegration;
}

export function createOpenBotIntegrationStore() {
  const [state, setState] = createSignal<OpenBotIntegrationState>(DEFAULT_STATE);
  const [remoteAgents, setRemoteAgents] = createSignal<OpenBotRemoteAgent[]>([]);
  const [busy, setBusy] = createSignal(false);
  const [loadingAgents, setLoadingAgents] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);

  async function refresh(): Promise<void> {
    const client = api();
    if (!client) return;
    try {
      const next = await client.getState();
      setState(next);
      setError(next.lastError);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load OpenBot integration state.");
    }
  }

  async function connect(input: OpenBotConnectInput): Promise<boolean> {
    const client = api();
    if (!client) return false;
    setBusy(true);
    setError(null);
    try {
      const next = await client.connect(input);
      setState(next);
      setError(next.lastError);
      if (next.status === "connected") {
        await fetchRemoteAgents();
        return true;
      }
      setRemoteAgents([]);
      return false;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not connect to OpenBot server.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function disconnect(): Promise<void> {
    const client = api();
    if (!client) return;
    setBusy(true);
    setError(null);
    try {
      const next = await client.disconnect();
      setState(next);
      setRemoteAgents([]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not disconnect from OpenBot.");
    } finally {
      setBusy(false);
    }
  }

  async function fetchRemoteAgents(): Promise<void> {
    const client = api();
    if (!client) return;
    setLoadingAgents(true);
    setError(null);
    try {
      const agents = await client.listRemoteAgents();
      setRemoteAgents(agents);
    } catch (cause) {
      setRemoteAgents([]);
      setError(cause instanceof Error ? cause.message : "Could not list OpenBot agents.");
    } finally {
      setLoadingAgents(false);
    }
  }

  async function importAgents(input: OpenBotImportAgentsInput): Promise<boolean> {
    const client = api();
    if (!client) return false;
    setBusy(true);
    setError(null);
    try {
      const next = await client.importAgents(input);
      setState(next);
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not import selected OpenBot agents.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function removeImportedAgent(localAgentId: string): Promise<void> {
    const client = api();
    if (!client) return;
    setBusy(true);
    setError(null);
    try {
      const next = await client.removeImportedAgent(localAgentId);
      setState(next);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not remove imported agent.");
    } finally {
      setBusy(false);
    }
  }

  async function updateAgentPermissions(input: OpenBotUpdateAgentPermissionsInput): Promise<void> {
    const client = api();
    if (!client) return;
    setBusy(true);
    setError(null);
    try {
      const next = await client.updateAgentPermissions(input);
      setState(next);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update agent permissions.");
    } finally {
      setBusy(false);
    }
  }

  return {
    state,
    remoteAgents,
    busy,
    loadingAgents,
    error,
    refresh,
    connect,
    disconnect,
    fetchRemoteAgents,
    importAgents,
    removeImportedAgent,
    updateAgentPermissions,
  };
}

export type OpenBotIntegrationStoreController = ReturnType<typeof createOpenBotIntegrationStore>;
export type { OpenBotAuthKind };
