import { INPUT_LIMITS } from "../input-limits";
import { isArrayOf, isDynamicRecord, isNumber, isOneOf, isString } from "../runtime-values";

export const SMART_INBOX_CAPABILITY = "smart-inbox-v1";

export const SMART_INBOX_ROUTES = {
  list: "/v1/smart-inbox/list",
  triage: "/v1/smart-inbox/triage",
} as const;

export const INBOX_SOURCE_TYPES = [
  "follow-up",
  "assistance-offer",
  "routine-result",
  "workflow-run",
  "agent-task",
] as const;
export type InboxSourceType = (typeof INBOX_SOURCE_TYPES)[number];

export const INBOX_PRIORITY_BUCKETS = ["urgent", "review", "updates", "snoozed"] as const;
export type InboxPriorityBucket = (typeof INBOX_PRIORITY_BUCKETS)[number];

export const INBOX_TRIAGE_ACTIONS = ["read", "unread", "snooze", "unsnooze", "dismiss", "restore"] as const;
export type InboxTriageAction = (typeof INBOX_TRIAGE_ACTIONS)[number];

export interface InboxItem {
  id: string;
  sourceType: InboxSourceType;
  sourceId: string;
  agentId: string | null;
  workflowId: string | null;
  threadId: string | null;
  priority: InboxPriorityBucket;
  title: string;
  summary: string;
  draft: string | null;
  readAt: string | null;
  dismissedAt: string | null;
  snoozedUntil: string | null;
  createdAt: string;
}

export interface InboxSnapshot {
  items: InboxItem[];
  unreadCount: number;
  urgentCount: number;
}

export interface SmartInboxFilter {
  agentId?: string;
  sourceType?: InboxSourceType;
  includeDismissed?: boolean;
  lookbackDays?: number;
}

export interface InboxTriageInput {
  sourceType: InboxSourceType;
  sourceId: string;
  action: InboxTriageAction;
  snoozedUntil?: string | null;
}

function isStringOrNull(value: unknown): value is string | null {
  return value === null || isString(value);
}

export function isInboxItem(value: unknown): value is InboxItem {
  return (
    isDynamicRecord(value) &&
    isString(value.id) &&
    isOneOf(INBOX_SOURCE_TYPES, value.sourceType) &&
    isString(value.sourceId) &&
    isStringOrNull(value.agentId) &&
    isStringOrNull(value.workflowId) &&
    isStringOrNull(value.threadId) &&
    isOneOf(INBOX_PRIORITY_BUCKETS, value.priority) &&
    isString(value.title) &&
    isString(value.summary) &&
    isStringOrNull(value.draft) &&
    isStringOrNull(value.readAt) &&
    isStringOrNull(value.dismissedAt) &&
    isStringOrNull(value.snoozedUntil) &&
    isString(value.createdAt)
  );
}

export function isInboxSnapshot(value: unknown): value is InboxSnapshot {
  return (
    isDynamicRecord(value) &&
    isArrayOf(value.items, isInboxItem) &&
    isNumber(value.unreadCount) &&
    isNumber(value.urgentCount)
  );
}

export function parseSmartInboxFilter(value: unknown): SmartInboxFilter {
  if (value === undefined || value === null) return {};
  if (!isDynamicRecord(value)) throw new Error("Invalid Smart Inbox filter.");
  const filter: SmartInboxFilter = {};
  if (value.agentId !== undefined && value.agentId !== null) {
    if (!isString(value.agentId) || !value.agentId.trim() || value.agentId.length > INPUT_LIMITS.identifier) {
      throw new Error("Invalid Smart Inbox agentId filter.");
    }
    filter.agentId = value.agentId.trim();
  }
  if (value.sourceType !== undefined && value.sourceType !== null) {
    if (!isOneOf(INBOX_SOURCE_TYPES, value.sourceType)) throw new Error("Invalid Smart Inbox sourceType filter.");
    filter.sourceType = value.sourceType;
  }
  if (value.includeDismissed !== undefined) {
    if (typeof value.includeDismissed !== "boolean") throw new Error("Invalid Smart Inbox includeDismissed filter.");
    filter.includeDismissed = value.includeDismissed;
  }
  if (value.lookbackDays !== undefined && value.lookbackDays !== null) {
    if (!isNumber(value.lookbackDays) || !Number.isFinite(value.lookbackDays) || value.lookbackDays < 1 || value.lookbackDays > 365) {
      throw new Error("Invalid Smart Inbox lookbackDays filter.");
    }
    filter.lookbackDays = Math.floor(value.lookbackDays);
  }
  return filter;
}

export function parseInboxTriageInput(value: unknown): InboxTriageInput {
  if (
    !isDynamicRecord(value) ||
    !isOneOf(INBOX_SOURCE_TYPES, value.sourceType) ||
    !isString(value.sourceId) ||
    !value.sourceId.trim() ||
    value.sourceId.length > INPUT_LIMITS.identifier ||
    !isOneOf(INBOX_TRIAGE_ACTIONS, value.action)
  ) {
    throw new Error("Invalid Smart Inbox triage request.");
  }
  if (
    value.snoozedUntil !== undefined &&
    value.snoozedUntil !== null &&
    (!isString(value.snoozedUntil) || value.snoozedUntil.length > 64)
  ) {
    throw new Error("Invalid Smart Inbox snoozedUntil timestamp.");
  }
  return {
    sourceType: value.sourceType,
    sourceId: value.sourceId.trim(),
    action: value.action,
    ...(value.snoozedUntil !== undefined ? { snoozedUntil: value.snoozedUntil } : {}),
  };
}
