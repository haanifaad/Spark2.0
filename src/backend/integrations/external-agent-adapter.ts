import type {
  ExternalProtocolKind,
  OpenBotConnectInput,
  OpenBotRemoteAgent,
  OpenBotSendMessageResult,
} from "@spark/contracts/external-integrations";

export interface AdapterAuthSession {
  serverUrl: string;
  protocol: ExternalProtocolKind;
  headers: Readonly<Record<string, string>>;
  connectedAt: number;
}

export type AdapterConnectResult =
  | {
      ok: true;
      session: AdapterAuthSession;
    }
  | {
      ok: false;
      status: "auth-failed" | "unreachable" | "incompatible";
      error: string;
    };

/**
 * Provider-adapter interface for optional external agent runtimes.
 * Implementations must never share SPARK internal tools or credentials implicitly.
 */
export interface ExternalAgentProviderAdapter {
  readonly id: string;
  connect(input: OpenBotConnectInput): Promise<AdapterConnectResult>;
  listAgents(session: AdapterAuthSession): Promise<OpenBotRemoteAgent[]>;
  sendMessage(
    session: AdapterAuthSession,
    remoteAgentId: string,
    input: { message: string; threadId?: string | undefined },
    signal?: AbortSignal,
  ): Promise<OpenBotSendMessageResult>;
  disconnect(session: AdapterAuthSession): Promise<void>;
}
