import {
  INBOX_PRIORITY_BUCKETS,
  type InboxItem,
  type InboxPriorityBucket,
  type InboxSnapshot,
  type InboxSourceType,
  type InboxTriageAction,
} from "@spark/contracts/team-protocol/smart-inbox-v1";
import { AssistanceStore } from "../follow-ups/assistance-store";
import { FollowUpStore } from "../follow-ups/store";
import type { OpenBotDatabase } from "../openbot-database";
import { RoutineResultStore } from "../routine-results/routine-result-store";
import { WorkflowRunStore } from "../workflows/workflow-run-store";
import { type InboxTriageRow, SmartInboxStore, triageKey } from "./inbox-store";

export interface SmartInboxAccess {
  canAccessAgent: (memberId: string, agentId: string) => boolean;
  canAccessWorkflow?: (memberId: string, workflowId: string) => boolean;
}

export interface SmartInboxFilter {
  agentId?: string;
  sourceType?: InboxSourceType;
  includeDismissed?: boolean;
  lookbackDays?: number;
}

const DEFAULT_LOOKBACK_DAYS = 7;

const BUCKET_ORDER: Record<InboxPriorityBucket, number> = Object.fromEntries(
  INBOX_PRIORITY_BUCKETS.map((bucket, index) => [bucket, index]),
) as Record<InboxPriorityBucket, number>;

export class SmartInboxService {
  readonly #triage: SmartInboxStore;
  readonly #followUps: FollowUpStore;
  readonly #assistance: AssistanceStore;
  readonly #routineResults: RoutineResultStore;
  readonly #workflowRuns: WorkflowRunStore;

  constructor(
    database: OpenBotDatabase,
    private readonly access: SmartInboxAccess,
  ) {
    this.#triage = new SmartInboxStore(database);
    this.#followUps = new FollowUpStore(database);
    this.#assistance = new AssistanceStore(database);
    this.#routineResults = new RoutineResultStore(database);
    this.#workflowRuns = new WorkflowRunStore({ database });
  }

  list(memberId: string, filter: SmartInboxFilter = {}, nowMs = Date.now()): InboxSnapshot {
    const nowIso = new Date(nowMs).toISOString();
    const lookbackMs = (filter.lookbackDays ?? DEFAULT_LOOKBACK_DAYS) * 86_400_000;
    const sinceIso = new Date(nowMs - lookbackMs).toISOString();
    const triageMap = this.#triage.listTriage(memberId);
    const items: InboxItem[] = [];

    const followUpState = this.#followUps.read(memberId);
    for (const { item } of followUpState?.items ?? []) {
      if (item.state !== "open" || !this.access.canAccessAgent(memberId, item.agentId)) continue;
      const triage = triageMap.get(triageKey("follow-up", item.id));
      const basePriority: InboxPriorityBucket = item.dueAt && Date.parse(item.dueAt) <= nowMs + 4 * 3_600_000
        ? "urgent"
        : "review";
      items.push(
        this.#withTriage(
          {
            id: triageKey("follow-up", item.id),
            sourceType: "follow-up",
            sourceId: item.id,
            agentId: item.agentId,
            workflowId: null,
            threadId: null,
            priority: basePriority,
            title: item.title,
            summary: item.evidence,
            draft: item.draft,
            createdAt: item.updatedAt,
          },
          triage,
          nowMs,
        ),
      );
    }

    const assistanceState = this.#assistance.read(memberId, nowMs);
    const primaryAgentId = assistanceState?.settings.agentId ?? null;
    if (primaryAgentId && this.access.canAccessAgent(memberId, primaryAgentId)) {
      for (const offer of assistanceState?.offers ?? []) {
        if (offer.unavailable || offer.answered || Date.parse(offer.expiresAt) <= nowMs) continue;
        const triage = triageMap.get(triageKey("assistance-offer", offer.id));
        const basePriority: InboxPriorityBucket = offer.kind === "conflict" ? "urgent" : "review";
        items.push(
          this.#withTriage(
            {
              id: triageKey("assistance-offer", offer.id),
              sourceType: "assistance-offer",
              sourceId: offer.id,
              agentId: primaryAgentId,
              workflowId: null,
              threadId: null,
              priority: basePriority,
              title: offer.message,
              summary: offer.sources[0]?.evidence ?? offer.message,
              draft: offer.draft || null,
              createdAt: offer.sources[0]?.at ?? nowIso,
            },
            triage,
            nowMs,
          ),
        );
      }
    }

    for (const row of this.#routineResults.recentDeliveries(sinceIso)) {
      if (!this.access.canAccessAgent(memberId, row.agentId)) continue;
      const triage = triageMap.get(triageKey("routine-result", row.delivery.runId));
      const failed = row.delivery.status === "failed" || row.delivery.status === "uncertain";
      items.push(
        this.#withTriage(
          {
            id: triageKey("routine-result", row.delivery.runId),
            sourceType: "routine-result",
            sourceId: row.delivery.runId,
            agentId: row.agentId,
            workflowId: null,
            threadId: null,
            priority: failed ? "urgent" : "updates",
            title: row.routineName,
            summary: row.text ?? row.delivery.reason ?? row.delivery.status,
            draft: null,
            createdAt: row.delivery.updatedAt,
          },
          triage,
          nowMs,
        ),
      );
    }

    for (const run of this.#workflowRuns.recentAttentionRuns(sinceIso)) {
      const canSee = this.access.canAccessWorkflow ? this.access.canAccessWorkflow(memberId, run.workflowId) : true;
      if (!canSee) continue;
      const triage = triageMap.get(triageKey("workflow-run", run.id));
      items.push(
        this.#withTriage(
          {
            id: triageKey("workflow-run", run.id),
            sourceType: "workflow-run",
            sourceId: run.id,
            agentId: null,
            workflowId: run.workflowId,
            threadId: null,
            priority: run.status === "failed" ? "urgent" : "review",
            title: `Workflow #${run.number}`,
            summary: run.error ?? run.status,
            draft: null,
            createdAt: run.endedAt ?? run.startedAt,
          },
          triage,
          nowMs,
        ),
      );
    }

    const filtered = items.filter((item) => {
      if (!filter.includeDismissed && item.dismissedAt !== null) return false;
      if (filter.agentId && item.agentId !== filter.agentId) return false;
      if (filter.sourceType && item.sourceType !== filter.sourceType) return false;
      return true;
    });

    filtered.sort(
      (left, right) =>
        BUCKET_ORDER[left.priority] - BUCKET_ORDER[right.priority] ||
        right.createdAt.localeCompare(left.createdAt) ||
        left.id.localeCompare(right.id),
    );

    const active = filtered.filter((item) => item.dismissedAt === null && item.priority !== "snoozed");
    return {
      items: filtered,
      unreadCount: active.filter((item) => item.readAt === null).length,
      urgentCount: active.filter((item) => item.priority === "urgent").length,
    };
  }

  triage(
    memberId: string,
    sourceType: InboxSourceType,
    sourceId: string,
    action: InboxTriageAction,
    options?: { now?: string; snoozedUntil?: string | null },
  ): void {
    this.#triage.applyTriage(memberId, sourceType, sourceId, action, options);
  }

  #withTriage(
    item: Omit<InboxItem, "readAt" | "dismissedAt" | "snoozedUntil">,
    triage: InboxTriageRow | undefined,
    nowMs: number,
  ): InboxItem {
    const activeSnooze =
      triage?.snoozedUntil && Date.parse(triage.snoozedUntil) > nowMs ? triage.snoozedUntil : null;
    return {
      ...item,
      priority: activeSnooze ? "snoozed" : item.priority,
      readAt: triage?.readAt ?? null,
      dismissedAt: triage?.dismissedAt ?? null,
      snoozedUntil: activeSnooze,
    };
  }
}
