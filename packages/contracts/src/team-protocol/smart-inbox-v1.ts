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
