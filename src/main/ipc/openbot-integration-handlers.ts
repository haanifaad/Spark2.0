import {
  isOpenBotConnectInput,
  isOpenBotImportAgentsInput,
  isOpenBotSendMessageInput,
  isOpenBotUpdateAgentPermissionsInput,
} from "@spark/contracts/external-integrations";
import { isString } from "@spark/contracts/runtime-values";
import type { OpenBotIntegrationStore } from "../openbot-integration-store";
import { type IpcGroupHandlers, handler, payloadHandler } from "./define-ipc-group";

export interface OpenBotIntegrationIpcDependencies {
  openbotIntegration: OpenBotIntegrationStore;
}

function parseNonEmptyString(value: unknown): string {
  if (!isString(value) || !value.trim()) {
    throw new Error("Expected a non-empty string.");
  }
  return value;
}

export function openbotIntegrationIpcHandlers({
  openbotIntegration,
}: OpenBotIntegrationIpcDependencies): Pick<IpcGroupHandlers, "openbotIntegration"> {
  return {
    openbotIntegration: {
      getState: handler(() => openbotIntegration.getState()),
      connect: payloadHandler(
        (value) => {
          if (!isOpenBotConnectInput(value)) throw new Error("Invalid OpenBot connection input.");
          return value;
        },
        (input) => openbotIntegration.connect(input),
      ),
      disconnect: handler(() => openbotIntegration.disconnect()),
      listRemoteAgents: handler(() => openbotIntegration.listRemoteAgents()),
      importAgents: payloadHandler(
        (value) => {
          if (!isOpenBotImportAgentsInput(value)) throw new Error("Invalid OpenBot agent import input.");
          return value;
        },
        (input) => openbotIntegration.importAgents(input),
      ),
      removeImportedAgent: payloadHandler(parseNonEmptyString, (localAgentId) =>
        openbotIntegration.removeImportedAgent(localAgentId),
      ),
      updateAgentPermissions: payloadHandler(
        (value) => {
          if (!isOpenBotUpdateAgentPermissionsInput(value))
            throw new Error("Invalid OpenBot agent permission update.");
          return value;
        },
        (input) => openbotIntegration.updateAgentPermissions(input),
      ),
      sendMessage: payloadHandler(
        (value) => {
          if (!isOpenBotSendMessageInput(value)) throw new Error("Invalid OpenBot message input.");
          return value;
        },
        (input) => openbotIntegration.sendMessage(input),
      ),
    },
  };
}
