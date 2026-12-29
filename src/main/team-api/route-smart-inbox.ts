import {
  parseInboxTriageInput,
  parseSmartInboxFilter,
  SMART_INBOX_CAPABILITY,
  SMART_INBOX_ROUTES,
} from "@spark/contracts/team-protocol/smart-inbox-v1";
import type { SmartInboxService } from "../../backend/smart-inbox/inbox-service";
import { HttpError } from "./http-error";
import type { RouteOutcome, TeamApiRequestContext } from "./request-context";
import { readJson } from "./request-helpers";

export async function routeSmartInbox(
  context: TeamApiRequestContext,
  smartInbox: SmartInboxService | undefined,
): Promise<RouteOutcome> {
  const { method, url, member, capabilities, request, json } = context;
  if (
    method !== "POST" ||
    (url.pathname !== SMART_INBOX_ROUTES.list && url.pathname !== SMART_INBOX_ROUTES.triage)
  ) {
    return "unmatched";
  }
  if (!smartInbox || !capabilities.has(SMART_INBOX_CAPABILITY)) {
    throw new HttpError(400, "Smart Inbox is not available on this host.");
  }
  const body = await readJson(request);
  if (url.pathname === SMART_INBOX_ROUTES.list) {
    const filter = parseSmartInboxFilter(body);
    return json(200, smartInbox.list(member.id, filter));
  }
  const triage = parseInboxTriageInput(body);
  smartInbox.triage(member.id, triage.sourceType, triage.sourceId, triage.action, {
    snoozedUntil: triage.snoozedUntil ?? null,
  });
  return json(200, {});
}
