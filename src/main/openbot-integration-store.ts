import { randomUUID } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { Effect } from "effect";
import {
  DEFAULT_SPARK_EXTERNAL_PERMISSIONS,
  isImportedOpenBotAgentRef,
  isOpenBotAuthKind,
  type ImportedOpenBotAgentRef,
  type OpenBotAuthKind,
  type OpenBotConnectInput,
  type OpenBotImportAgentsInput,
  type OpenBotIntegrationState,
  type OpenBotRemoteAgent,
  type OpenBotSendMessageInput,
  type OpenBotSendMessageResult,
  type OpenBotUpdateAgentPermissionsInput,
  type SparkExternalPermission,
} from "@spark/contracts/external-integrations";
import { isArrayOf, isDynamicRecord, isString } from "@spark/contracts/runtime-values";
import { registerSecretValue } from "@spark/logging";
import { writeJsonFileAtomically } from "../backend/atomic-json-file";
import type { AdapterAuthSession, ExternalAgentProviderAdapter } from "../backend/integrations/external-agent-adapter";
import { OpenBotAdapter } from "../backend/integrations/openbot-adapter";

export interface IntegrationSecretVault {
  isAvailable(): boolean | Promise<boolean>;
  encrypt(plainText: string): string | Promise<string>;
  decrypt(cipherText: string): string | Promise<string>;
}

interface PersistedIntegrationRecord {
  version: 1;
  serverUrl: string | null;
  authKind: OpenBotAuthKind;
  encryptedSecret: string | null;
  importedAgents: ImportedOpenBotAgentRef[];
}

export interface OpenBotIntegrationStoreOptions {
  userDataPath: string;
  adapter?: ExternalAgentProviderAdapter;
  vault?: IntegrationSecretVault;
}

const DEFAULT_PERSISTED: PersistedIntegrationRecord = {
  version: 1,
  serverUrl: null,
  authKind: "bearer-token",
  encryptedSecret: null,
  importedAgents: [],
};

function parsePersistedRecord(raw: unknown): PersistedIntegrationRecord {
  if (!isDynamicRecord(raw) || raw.version !== 1) return { ...DEFAULT_PERSISTED };
  const serverUrl = isString(raw.serverUrl) ? raw.serverUrl : null;
  const authKind = isOpenBotAuthKind(raw.authKind) ? raw.authKind : "bearer-token";
  const encryptedSecret = isString(raw.encryptedSecret) ? raw.encryptedSecret : null;
  const importedAgents = isArrayOf(raw.importedAgents, isImportedOpenBotAgentRef) ? raw.importedAgents : [];
  return {
    version: 1,
    serverUrl,
    authKind,
    encryptedSecret,
    importedAgents,
  };
}

export class OpenBotIntegrationStore {
  readonly #filePath: string;
  readonly #adapter: ExternalAgentProviderAdapter;
  readonly #vault: IntegrationSecretVault | null;

  #persisted: PersistedIntegrationRecord = { ...DEFAULT_PERSISTED };
  #loaded = false;
  #status: OpenBotIntegrationState["status"] = "disconnected";
  #session: AdapterAuthSession | null = null;
  #lastError: string | null = null;
  #lastConnectedAt: number | null = null;
  #lastRemoteAgents: OpenBotRemoteAgent[] = [];

  constructor(options: OpenBotIntegrationStoreOptions) {
    this.#filePath = join(options.userDataPath, "integrations", "openbot-v1.json");
    this.#adapter = options.adapter ?? new OpenBotAdapter();
    this.#vault = options.vault ?? null;
  }

  async #ensureLoaded(): Promise<void> {
    if (this.#loaded) return;
    this.#loaded = true;
    try {
      const content = await readFile(this.#filePath, "utf8");
      this.#persisted = parsePersistedRecord(JSON.parse(content));
    } catch {
      this.#persisted = { ...DEFAULT_PERSISTED };
    }
  }

  async #save(): Promise<void> {
    await mkdir(dirname(this.#filePath), { recursive: true, mode: 0o700 });
    await Effect.runPromise(writeJsonFileAtomically(this.#filePath, this.#persisted, { createDirectory: true }));
  }

  async getState(): Promise<OpenBotIntegrationState> {
    await this.#ensureLoaded();
    return {
      status: this.#status,
      serverUrl: this.#session?.serverUrl ?? this.#persisted.serverUrl,
      authKind: this.#persisted.authKind,
      hasStoredSecret: Boolean(this.#persisted.encryptedSecret),
      protocol: this.#session?.protocol ?? null,
      autoConnect: false,
      allowToolExposure: false,
      lastError: this.#lastError,
      lastConnectedAt: this.#lastConnectedAt,
      importedAgents: [...this.#persisted.importedAgents],
    };
  }

  async connect(input: OpenBotConnectInput): Promise<OpenBotIntegrationState> {
    await this.#ensureLoaded();
    const secret = input.secret?.trim();
    if (secret) registerSecretValue(secret);

    let effectiveSecret = secret;
    if (
      !effectiveSecret &&
      input.authKind !== "none" &&
      this.#persisted.encryptedSecret &&
      (await this.#vault?.isAvailable())
    ) {
      try {
        effectiveSecret = await this.#vault!.decrypt(this.#persisted.encryptedSecret);
        if (effectiveSecret) registerSecretValue(effectiveSecret);
      } catch {
        effectiveSecret = undefined;
      }
    }

    this.#status = "connecting";
    this.#lastError = null;
    const result = await this.#adapter.connect({
      ...input,
      ...(effectiveSecret !== undefined ? { secret: effectiveSecret } : {}),
    });

    if (!result.ok) {
      this.#session = null;
      this.#status = result.status;
      this.#lastError = result.error;
      this.#lastRemoteAgents = [];
      return this.getState();
    }

    this.#session = result.session;
    this.#status = "connected";
    this.#lastError = null;
    this.#lastConnectedAt = result.session.connectedAt;
    this.#persisted = {
      ...this.#persisted,
      serverUrl: result.session.serverUrl,
      authKind: input.authKind,
      encryptedSecret:
        input.authKind === "none"
          ? null
          : effectiveSecret && (await this.#vault?.isAvailable())
            ? await this.#vault!.encrypt(effectiveSecret)
            : this.#persisted.encryptedSecret,
    };
    await this.#save();
    return this.getState();
  }

  async disconnect(): Promise<OpenBotIntegrationState> {
    await this.#ensureLoaded();
    if (this.#session) {
      await this.#adapter.disconnect(this.#session);
    }
    this.#session = null;
    this.#status = "disconnected";
    this.#lastError = null;
    this.#lastRemoteAgents = [];
    this.#persisted = {
      ...this.#persisted,
      encryptedSecret: null,
    };
    await this.#save();
    return this.getState();
  }

  async listRemoteAgents(): Promise<OpenBotRemoteAgent[]> {
    await this.#ensureLoaded();
    if (!this.#session || this.#status !== "connected") {
      throw new Error("Connect and authenticate to an OpenBot server before listing remote agents.");
    }
    const agents = await this.#adapter.listAgents(this.#session);
    this.#lastRemoteAgents = agents;
    return agents;
  }

  async importAgents(input: OpenBotImportAgentsInput): Promise<OpenBotIntegrationState> {
    await this.#ensureLoaded();
    if (!input.confirmed) {
      throw new Error("Explicit user confirmation is required before importing OpenBot agents.");
    }
    if (!this.#session || this.#status !== "connected") {
      throw new Error("Connect to an OpenBot server before importing agents.");
    }
    const selectedIds = new Set(input.agentIds);
    if (selectedIds.size === 0) {
      throw new Error("Select at least one compatible OpenBot agent to import.");
    }

    const available =
      this.#lastRemoteAgents.length > 0 ? this.#lastRemoteAgents : await this.listRemoteAgents();
    const permissions: SparkExternalPermission[] =
      input.permissions.length > 0 ? [...input.permissions] : [...DEFAULT_SPARK_EXTERNAL_PERMISSIONS];

    const updated = [...this.#persisted.importedAgents];
    for (const remote of available) {
      if (!selectedIds.has(remote.remoteId)) continue;
      if (!remote.compatible) {
        throw new Error(
          remote.incompatibilityReason ?? `OpenBot agent "${remote.name}" is incompatible with SPARK.`,
        );
      }

      const existingIndex = updated.findIndex(
        (entry) =>
          entry.sourceServerUrl === this.#session?.serverUrl && entry.remoteAgentId === remote.remoteId,
      );
      const record: ImportedOpenBotAgentRef = {
        localAgentId:
          existingIndex >= 0 ? updated[existingIndex]!.localAgentId : `openbot-${randomUUID()}`,
        sourceServerUrl: this.#session.serverUrl,
        remoteAgentId: remote.remoteId,
        name: remote.name,
        ...(remote.description ? { description: remote.description } : {}),
        origin: input.mode,
        protocol: remote.protocol,
        grantedPermissions: permissions,
        requestedCapabilities: [...remote.requestedCapabilities],
        importedAt: Date.now(),
        enabled: true,
      };
      if (existingIndex >= 0) updated[existingIndex] = record;
      else updated.push(record);
    }

    this.#persisted = {
      ...this.#persisted,
      importedAgents: updated,
    };
    await this.#save();
    return this.getState();
  }

  async removeImportedAgent(localAgentId: string): Promise<OpenBotIntegrationState> {
    await this.#ensureLoaded();
    this.#persisted = {
      ...this.#persisted,
      importedAgents: this.#persisted.importedAgents.filter((agent) => agent.localAgentId !== localAgentId),
    };
    await this.#save();
    return this.getState();
  }

  async updateAgentPermissions(input: OpenBotUpdateAgentPermissionsInput): Promise<OpenBotIntegrationState> {
    await this.#ensureLoaded();
    this.#persisted = {
      ...this.#persisted,
      importedAgents: this.#persisted.importedAgents.map((agent) =>
        agent.localAgentId === input.localAgentId
          ? {
              ...agent,
              ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
              ...(input.permissions !== undefined ? { grantedPermissions: [...input.permissions] } : {}),
            }
          : agent,
      ),
    };
    await this.#save();
    return this.getState();
  }

  async sendMessage(input: OpenBotSendMessageInput): Promise<OpenBotSendMessageResult> {
    await this.#ensureLoaded();
    const agent = this.#persisted.importedAgents.find((entry) => entry.localAgentId === input.localAgentId);
    if (!agent) {
      throw new Error("Imported OpenBot agent was not found.");
    }
    if (!agent.enabled) {
      throw new Error(`OpenBot agent "${agent.name}" is disabled in SPARK.`);
    }
    if (!agent.grantedPermissions.includes("chat")) {
      throw new Error(`OpenBot agent "${agent.name}" does not have "chat" permission in SPARK.`);
    }
    if (!this.#session || this.#status !== "connected" || this.#session.serverUrl !== agent.sourceServerUrl) {
      throw new Error("OpenBot server is disconnected. Connect in Settings → Integrations → OpenBot.");
    }
    return this.#adapter.sendMessage(this.#session, agent.remoteAgentId, {
      message: input.message,
      ...(input.threadId ? { threadId: input.threadId } : {}),
    });
  }
}
