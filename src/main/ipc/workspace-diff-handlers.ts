import {
  isOptionalTurnDiffDetail,
  isRevertOutcome,
  isTurnSnapshotSummaryList,
  parseGetTurnDiffInput,
  parseListThreadDiffsInput,
  parseRevertTurnFileInput,
  parseRevertTurnInput,
  type RevertOutcome,
  type TurnDiffDetail,
  type TurnSnapshotSummary,
  WORKSPACE_DIFF_CAPABILITY,
  WORKSPACE_DIFF_ROUTES,
} from "@spark/contracts/team-protocol/workspace-diff-v1";
import type { Effect } from "effect";
import type { AgentService } from "../../backend/agent-service";
import { runCauseEffect } from "../../backend/effect-boundary";
import type { ResponseDecoder } from "../remote-host-decoding";
import type { RemoteRequestInit } from "../remote-server-client";
import type { RemoteWorkflowError } from "../remote-service-effects";
import type { IpcGroupHandlers } from "./define-ipc-group";
import { scopedHandler } from "./scoped-handler";

interface WorkspaceDiffRemoteServers {
  supportsCapability(serverId: string, capability: typeof WORKSPACE_DIFF_CAPABILITY): boolean;
  request<T>(
    serverId: string,
    path: string,
    decoder: ResponseDecoder<T>,
    init?: RemoteRequestInit,
  ): Effect.Effect<T, RemoteWorkflowError>;
}

const decodeTurnDiffDetail: ResponseDecoder<TurnDiffDetail | null> = (value) => {
  if (!isOptionalTurnDiffDetail(value)) throw new Error("Invalid workspace turn diff from host.");
  return value;
};

const decodeThreadDiffSummaries: ResponseDecoder<TurnSnapshotSummary[]> = (value) => {
  if (!isTurnSnapshotSummaryList(value)) throw new Error("Invalid thread diff list from host.");
  return value;
};

const decodeRevertOutcome: ResponseDecoder<RevertOutcome> = (value) => {
  if (!isRevertOutcome(value)) throw new Error("Invalid workspace revert outcome from host.");
  return value;
};

export function workspaceDiffIpcHandlers({
  service,
  remoteServers,
}: {
  service: Pick<AgentService, "getTurnDiff" | "listThreadDiffs" | "revertWorkspaceFile" | "revertWorkspaceTurn">;
  remoteServers: WorkspaceDiffRemoteServers;
}): Pick<IpcGroupHandlers, "workspaceDiff"> {
  const ensureSupported = (serverId: string) => {
    if (!remoteServers.supportsCapability(serverId, WORKSPACE_DIFF_CAPABILITY)) {
      throw new Error("Workspace diff and rollback is not supported by this host.");
    }
  };
  return {
    workspaceDiff: {
      getTurnDiff: scopedHandler(parseGetTurnDiffInput, {
        local: (input) => service.getTurnDiff(input.agentId, input.turnId),
        remote: (input, serverId) => {
          ensureSupported(serverId);
          return runCauseEffect(
            remoteServers.request(serverId, WORKSPACE_DIFF_ROUTES.turnDiff, decodeTurnDiffDetail, {
              method: "POST",
              body: input,
            }),
          );
        },
      }),
      listThreadDiffs: scopedHandler(parseListThreadDiffsInput, {
        local: (input) => service.listThreadDiffs(input.agentId, input.threadId, input.limit),
        remote: (input, serverId) => {
          ensureSupported(serverId);
          return runCauseEffect(
            remoteServers.request(serverId, WORKSPACE_DIFF_ROUTES.threadDiffs, decodeThreadDiffSummaries, {
              method: "POST",
              body: input,
            }),
          );
        },
      }),
      revertFile: scopedHandler(parseRevertTurnFileInput, {
        local: (input) => service.revertWorkspaceFile(input.agentId, input.turnId, input.relPath, input.force),
        remote: (input, serverId) => {
          ensureSupported(serverId);
          return runCauseEffect(
            remoteServers.request(serverId, WORKSPACE_DIFF_ROUTES.revertFile, decodeRevertOutcome, {
              method: "POST",
              body: input,
            }),
          );
        },
      }),
      revertTurn: scopedHandler(parseRevertTurnInput, {
        local: (input) => service.revertWorkspaceTurn(input.agentId, input.turnId, input.force),
        remote: (input, serverId) => {
          ensureSupported(serverId);
          return runCauseEffect(
            remoteServers.request(serverId, WORKSPACE_DIFF_ROUTES.revertTurn, decodeRevertOutcome, {
              method: "POST",
              body: input,
            }),
          );
        },
      }),
    },
  };
}
