import {
  isInboxSnapshot,
  parseInboxTriageInput,
  parseSmartInboxFilter,
  SMART_INBOX_CAPABILITY,
  SMART_INBOX_ROUTES,
} from "@spark/contracts/team-protocol/smart-inbox-v1";
import type { Effect } from "effect";
import { runCauseEffect } from "../../backend/effect-boundary";
import type { SmartInboxService } from "../../backend/smart-inbox/inbox-service";
import type { HostService } from "../host-service";
import type { ResponseDecoder } from "../remote-host-decoding";
import type { RemoteRequestInit } from "../remote-server-client";
import type { RemoteWorkflowError } from "../remote-service-effects";
import type { IpcGroupHandlers } from "./define-ipc-group";
import { scopedHandler } from "./scoped-handler";

interface SmartInboxRemoteServers {
  supportsCapability(serverId: string, capability: typeof SMART_INBOX_CAPABILITY): boolean;
  request<T>(
    serverId: string,
    path: string,
    decoder: ResponseDecoder<T>,
    init?: RemoteRequestInit,
  ): Effect.Effect<T, RemoteWorkflowError>;
}

const decodeInboxSnapshot: ResponseDecoder<ReturnType<SmartInboxService["list"]>> = (value) => {
  if (!isInboxSnapshot(value)) throw new Error("Invalid Smart Inbox snapshot from host.");
  return value;
};

const acceptEmpty: ResponseDecoder<void> = () => undefined;

export function smartInboxIpcHandlers({
  smartInbox,
  host,
  remoteServers,
}: {
  smartInbox: SmartInboxService;
  host: Pick<HostService, "channelActor">;
  remoteServers: SmartInboxRemoteServers;
}): Pick<IpcGroupHandlers, "smartInbox"> {
  return {
    smartInbox: {
      list: scopedHandler(parseSmartInboxFilter, {
        local: (filter) => smartInbox.list(host.channelActor().id, filter),
        remote: (filter, serverId) => {
          if (!remoteServers.supportsCapability(serverId, SMART_INBOX_CAPABILITY)) {
            throw new Error("Smart Inbox is not supported by this host.");
          }
          return runCauseEffect(
            remoteServers.request(serverId, SMART_INBOX_ROUTES.list, decodeInboxSnapshot, {
              method: "POST",
              body: filter,
            }),
          );
        },
      }),
      triage: scopedHandler(parseInboxTriageInput, {
        local: (input) => {
          smartInbox.triage(host.channelActor().id, input.sourceType, input.sourceId, input.action, {
            snoozedUntil: input.snoozedUntil ?? null,
          });
        },
        remote: (input, serverId) => {
          if (!remoteServers.supportsCapability(serverId, SMART_INBOX_CAPABILITY)) {
            throw new Error("Smart Inbox is not supported by this host.");
          }
          return runCauseEffect(
            remoteServers.request(serverId, SMART_INBOX_ROUTES.triage, acceptEmpty, {
              method: "POST",
              body: input,
            }),
          );
        },
      }),
    },
  };
}
