import { isWorkflowBuilderAgentId } from "@spark/contracts/ipc";
import {
  parseGetTurnDiffInput,
  parseListThreadDiffsInput,
  parseRevertTurnFileInput,
  parseRevertTurnInput,
  WORKSPACE_DIFF_CAPABILITY,
  WORKSPACE_DIFF_ROUTES,
} from "@spark/contracts/team-protocol/workspace-diff-v1";
import { sourceText } from "@spark/i18n/source";
import type { TeamApiAgents } from "./dependencies";
import { HttpError } from "./http-error";
import type { RouteOutcome, TeamApiRequestContext } from "./request-context";
import { readJson, requireAgentLevel } from "./request-helpers";

export async function routeWorkspaceDiff(
  context: TeamApiRequestContext,
  agents: Pick<
    TeamApiAgents,
    "listAgents" | "getTurnDiff" | "listThreadDiffs" | "revertWorkspaceFile" | "revertWorkspaceTurn"
  >,
  hiddenAgentIds: ReadonlySet<string>,
): Promise<RouteOutcome> {
  const { method, url, capabilities, request, json } = context;
  const isDiffRoute =
    url.pathname === WORKSPACE_DIFF_ROUTES.turnDiff ||
    url.pathname === WORKSPACE_DIFF_ROUTES.threadDiffs ||
    url.pathname === WORKSPACE_DIFF_ROUTES.revertFile ||
    url.pathname === WORKSPACE_DIFF_ROUTES.revertTurn;
  if (method !== "POST" || !isDiffRoute) return "unmatched";
  if (!capabilities.has(WORKSPACE_DIFF_CAPABILITY)) {
    throw new HttpError(400, "Workspace diff and rollback is not supported by this host.");
  }

  const body = await readJson(request);
  const ensureVisibleChatAgent = (agentId: string) => {
    if (
      hiddenAgentIds.has(agentId) ||
      isWorkflowBuilderAgentId(agentId) ||
      !agents.listAgents().some((agent) => agent.id === agentId)
    ) {
      throw new HttpError(404, sourceText("error.team.agentNotFound"));
    }
    requireAgentLevel(context, agentId, "chat");
  };

  if (url.pathname === WORKSPACE_DIFF_ROUTES.turnDiff) {
    const input = parseGetTurnDiffInput(body);
    ensureVisibleChatAgent(input.agentId);
    return json(200, agents.getTurnDiff(input.agentId, input.turnId));
  }
  if (url.pathname === WORKSPACE_DIFF_ROUTES.threadDiffs) {
    const input = parseListThreadDiffsInput(body);
    ensureVisibleChatAgent(input.agentId);
    return json(200, agents.listThreadDiffs(input.agentId, input.threadId, input.limit));
  }
  if (url.pathname === WORKSPACE_DIFF_ROUTES.revertFile) {
    const input = parseRevertTurnFileInput(body);
    ensureVisibleChatAgent(input.agentId);
    requireAgentLevel(context, input.agentId, "manage");
    return json(
      200,
      await agents.revertWorkspaceFile(input.agentId, input.turnId, input.relPath, input.force),
    );
  }
  const input = parseRevertTurnInput(body);
  ensureVisibleChatAgent(input.agentId);
  requireAgentLevel(context, input.agentId, "manage");
  return json(200, await agents.revertWorkspaceTurn(input.agentId, input.turnId, input.force));
}
