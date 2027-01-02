import { LOCAL_SERVER_ID } from "@spark/contracts/ipc";
import {
  INBOX_PRIORITY_BUCKETS,
  type InboxItem,
  type InboxPriorityBucket,
  type InboxSnapshot,
  type InboxSourceType,
  type InboxTriageAction,
  type SmartInboxFilter,
} from "@spark/contracts/team-protocol/smart-inbox-v1";
import { Badge, Button, Input, NativeSelect } from "@spark/ui";
import { createEffect, createMemo, createSignal, For, onCleanup, onSettled, Show } from "solid-js";

export interface SmartInboxPort {
  list(filter?: SmartInboxFilter): Promise<InboxSnapshot>;
  triage(
    sourceType: InboxSourceType,
    sourceId: string,
    action: InboxTriageAction,
    snoozedUntil?: string | null,
  ): Promise<void>;
  subscribe?: (onChange: () => void) => () => void;
  openAgent?: (agentId: string, threadId?: string | null) => void;
}

export function desktopSmartInboxPort(
  serverId: string,
  openAgent?: (agentId: string, threadId?: string | null) => void,
): SmartInboxPort {
  return {
    list: (filter) => window.openbot.smartInbox.list(filter ?? {}, serverId),
    triage: (sourceType, sourceId, action, snoozedUntil) =>
      window.openbot.smartInbox.triage(
        { sourceType, sourceId, action, ...(snoozedUntil !== undefined ? { snoozedUntil } : {}) },
        serverId,
      ),
    subscribe: (onChange) =>
      window.openbot.agent.onScopedEvent(({ serverId: eventServerId, event }) => {
        if (eventServerId !== serverId) return;
        if (
          event.type === "follow-ups-changed" ||
          event.type === "routines-changed" ||
          event.type === "workflows-changed"
        ) {
          onChange();
        }
      }),
    openAgent,
  };
}

export function SmartInboxPage(props: { serverId: string; port?: SmartInboxPort }) {
  const port = () => props.port ?? desktopSmartInboxPort(props.serverId);

  const [snapshot, setSnapshot] = createSignal<InboxSnapshot | null>(null);
  const [loading, setLoading] = createSignal(true);
  const [error, setError] = createSignal<string | null>(null);
  const [bucket, setBucket] = createSignal<"all" | InboxPriorityBucket>("all");
  const [sourceFilter, setSourceFilter] = createSignal<"all" | InboxSourceType>("all");
  const [includeDismissed, setIncludeDismissed] = createSignal(false);
  const [query, setQuery] = createSignal("");
  const [selectedId, setSelectedId] = createSignal<string | null>(null);
  const [busyKey, setBusyKey] = createSignal<string | null>(null);

  async function refresh(): Promise<void> {
    setError(null);
    try {
      const filter = sourceFilter();
      const next = await port().list({
        ...(filter !== "all" ? { sourceType: filter } : {}),
        includeDismissed: includeDismissed(),
      });
      setSnapshot(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load Smart Inbox.");
    } finally {
      setLoading(false);
    }
  }

  createEffect(
    () => [props.serverId, sourceFilter(), includeDismissed()] as const,
    () => {
      setLoading(true);
      void refresh();
    },
  );

  createEffect(
    () => port().subscribe,
    (sub) => {
      if (!sub) return;
      return sub(() => {
        void refresh();
      });
    },
  );

  const filteredItems = createMemo(() => {
    const items = snapshot()?.items ?? [];
    const activeBucket = bucket();
    const q = query().trim().toLowerCase();
    return items.filter((item) => {
      if (activeBucket !== "all" && item.priority !== activeBucket) return false;
      if (q) {
        const hay = `${item.title} ${item.summary} ${item.draft ?? ""} ${item.sourceType}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  });

  const countsByBucket = createMemo(() => {
    const counts: Record<"all" | InboxPriorityBucket, number> = {
      all: 0,
      urgent: 0,
      review: 0,
      updates: 0,
      snoozed: 0,
    };
    for (const item of snapshot()?.items ?? []) {
      counts.all += 1;
      counts[item.priority] += 1;
    }
    return counts;
  });

  const selectedItem = createMemo(() => {
    const list = filteredItems();
    return list.find((item) => item.id === selectedId()) ?? list[0] ?? null;
  });

  async function runTriage(item: InboxItem, action: InboxTriageAction, snoozedUntil?: string | null): Promise<void> {
    setBusyKey(item.id);
    setError(null);
    try {
      await port().triage(item.sourceType, item.sourceId, action, snoozedUntil);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update inbox item.");
    } finally {
      setBusyKey(null);
    }
  }

  onSettled(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;
      const items = filteredItems();
      if (items.length === 0) return;
      const currentIdx = Math.max(
        0,
        items.findIndex((item) => item.id === (selectedItem()?.id ?? null)),
      );
      if (event.key === "j" || event.key === "J") {
        event.preventDefault();
        const next = items[Math.min(items.length - 1, currentIdx + 1)];
        if (next) setSelectedId(next.id);
      } else if (event.key === "k" || event.key === "K") {
        event.preventDefault();
        const prev = items[Math.max(0, currentIdx - 1)];
        if (prev) setSelectedId(prev.id);
      } else if (event.key === "e" || event.key === "E") {
        const cur = selectedItem();
        if (cur) {
          event.preventDefault();
          void runTriage(cur, cur.dismissedAt ? "restore" : "dismiss");
        }
      } else if (event.key === "h" || event.key === "H") {
        const cur = selectedItem();
        if (cur) {
          event.preventDefault();
          if (cur.snoozedUntil) void runTriage(cur, "unsnooze");
          else void runTriage(cur, "snooze", new Date(Date.now() + 3_600_000).toISOString());
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    onCleanup(() => window.removeEventListener("keydown", onKeyDown));
  });

  function bucketVariant(priority: InboxPriorityBucket): "default" | "secondary" | "outline" {
    if (priority === "urgent") return "default";
    if (priority === "review") return "secondary";
    return "outline";
  }

  return (
    <div style={{ display: "flex", "flex-direction": "column", height: "100%", padding: "20px", gap: "16px", overflow: "auto" }}>
      <div style={{ display: "flex", "justify-content": "space-between", "align-items": "center", "flex-wrap": "wrap", gap: "12px" }}>
        <div>
          <h1 style={{ margin: 0, "font-size": "var(--spark-text-2xl)", "font-weight": 600 }}>Smart Inbox</h1>
          <p style={{ margin: "4px 0 0", opacity: 0.7, "font-size": "var(--spark-text-sm)" }}>
            Unified triage across follow-ups, proactive offers, routine deliveries, and blocked runs ·{" "}
            {snapshot()?.unreadCount ?? 0} unread · {snapshot()?.urgentCount ?? 0} urgent · Shortcuts: J/K move, E dismiss, H snooze
          </p>
        </div>
        <div style={{ display: "flex", gap: "8px", "align-items": "center" }}>
          <Button type="button" size="sm" variant="outline" onClick={() => setIncludeDismissed((v) => !v)}>
            {includeDismissed() ? "Hide dismissed" : "Show dismissed"}
          </Button>
          <Button type="button" size="sm" variant="secondary" onClick={() => void refresh()}>
            Refresh
          </Button>
        </div>
      </div>

      <div style={{ display: "flex", gap: "8px", "flex-wrap": "wrap", "align-items": "center" }}>
        <For each={["all", ...INBOX_PRIORITY_BUCKETS] as const}>
          {(tab) => (
            <Button
              type="button"
              size="sm"
              variant={bucket() === tab ? "default" : "outline"}
              onClick={() => setBucket(tab)}
            >
              {tab === "all" ? "All" : tab.charAt(0).toUpperCase() + tab.slice(1)} ({countsByBucket()[tab]})
            </Button>
          )}
        </For>
        <Input
          value={query()}
          onInput={(e) => setQuery(e.currentTarget.value)}
          placeholder="Filter inbox…"
          style={{ "max-width": "240px", "margin-left": "auto" }}
        />
        <NativeSelect
          aria-label="Filter inbox by source"
          value={sourceFilter()}
          onChange={(e) => {
            const v = e.currentTarget.value;
            if (
              v === "all" ||
              v === "follow-up" ||
              v === "assistance-offer" ||
              v === "routine-result" ||
              v === "workflow-run" ||
              v === "agent-task"
            ) {
              setSourceFilter(v);
            }
          }}
          style={{
            height: "32px",
            "border-radius": "var(--spark-radius-md)",
            border: "1px solid var(--border)",
            background: "var(--popover, var(--background))",
            color: "var(--foreground, inherit)",
            padding: "0 8px",
            "font-size": "var(--spark-text-xs)",
          }}
        >
          <option value="all">All sources</option>
          <option value="follow-up">Follow-ups</option>
          <option value="assistance-offer">Proactive offers</option>
          <option value="routine-result">Routine results</option>
          <option value="workflow-run">Workflow runs</option>
          <option value="agent-task">Agent tasks</option>
        </NativeSelect>
      </div>

      <Show when={error()}>
        {(msg) => (
          <div style={{ padding: "10px 12px", "border-radius": "var(--spark-radius-md)", background: "var(--spark-danger-soft)", color: "var(--spark-danger-text)" }}>
            {msg()}
          </div>
        )}
      </Show>

      <Show when={!loading()} fallback={<div style={{ opacity: 0.7, padding: "24px 0" }}>Loading Smart Inbox…</div>}>
        <Show
          when={filteredItems().length > 0}
          fallback={
            <div
              style={{
                padding: "32px",
                "border-radius": "var(--spark-radius-lg)",
                border: "1px dashed var(--border, rgba(255,255,255,0.14))",
                "text-align": "center",
                opacity: 0.75,
              }}
            >
              Inbox zero — no items match the current bucket.
            </div>
          }
        >
          <div style={{ display: "grid", gap: "8px" }}>
            <For each={filteredItems()}>
              {(item) => {
                const isSelected = () => selectedItem()?.id === item.id;
                const isBusy = () => busyKey() === item.id;
                return (
                  <div
                    onClick={() => setSelectedId(item.id)}
                    style={{
                      padding: "12px 14px",
                      "border-radius": "var(--spark-radius-md)",
                      border: isSelected()
                        ? "1px solid var(--accent, #60a5fa)"
                        : "1px solid var(--border, rgba(255,255,255,0.1))",
                      background: item.readAt
                        ? "var(--surface-1, rgba(255,255,255,0.02))"
                        : "var(--surface-2, rgba(255,255,255,0.05))",
                      display: "grid",
                      gap: "6px",
                      cursor: "pointer",
                      opacity: item.dismissedAt ? 0.65 : 1,
                    }}
                  >
                    <div style={{ display: "flex", "justify-content": "space-between", "align-items": "center", gap: "8px", "flex-wrap": "wrap" }}>
                      <div style={{ display: "flex", "align-items": "center", gap: "8px", "min-width": 0 }}>
                        <Badge variant={bucketVariant(item.priority)}>{item.priority}</Badge>
                        <Badge variant="outline">{item.sourceType}</Badge>
                        <span style={{ "font-weight": item.readAt ? 500 : 700, "font-size": "var(--spark-text-md)" }}>{item.title}</span>
                      </div>
                      <span style={{ "font-size": "var(--spark-text-xs)", opacity: 0.6 }}>{new Date(item.createdAt).toLocaleString()}</span>
                    </div>
                    <Show when={item.summary}>
                      <div style={{ "font-size": "var(--spark-text-sm)", opacity: 0.85 }}>{item.summary}</div>
                    </Show>
                    <Show when={item.draft}>
                      {(draft) => (
                        <div
                          style={{
                            "font-size": "var(--spark-text-xs)",
                            padding: "8px 10px",
                            "border-radius": "var(--spark-radius-sm)",
                            background: "var(--spark-bg-surface)",
                            "font-style": "italic",
                          }}
                        >
                          Draft: {draft()}
                        </div>
                      )}
                    </Show>
                    <div style={{ display: "flex", gap: "6px", "flex-wrap": "wrap", "margin-top": "4px" }}>
                      <Show when={item.agentId && port().openAgent}>
                        <Button
                          type="button"
                          size="xs"
                          variant="default"
                          onClick={(e: MouseEvent) => {
                            e.stopPropagation();
                            if (item.agentId) port().openAgent?.(item.agentId, item.threadId);
                          }}
                        >
                          Open Agent
                        </Button>
                      </Show>
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        disabled={isBusy()}
                        onClick={(e: MouseEvent) => {
                          e.stopPropagation();
                          void runTriage(item, item.readAt ? "unread" : "read");
                        }}
                      >
                        {item.readAt ? "Mark unread" : "Mark read"}
                      </Button>
                      <Show
                        when={item.snoozedUntil}
                        fallback={
                          <>
                            <Button
                              type="button"
                              size="xs"
                              variant="outline"
                              disabled={isBusy()}
                              onClick={(e: MouseEvent) => {
                                e.stopPropagation();
                                void runTriage(item, "snooze", new Date(Date.now() + 3_600_000).toISOString());
                              }}
                            >
                              Snooze 1h
                            </Button>
                            <Button
                              type="button"
                              size="xs"
                              variant="outline"
                              disabled={isBusy()}
                              onClick={(e: MouseEvent) => {
                                e.stopPropagation();
                                void runTriage(item, "snooze", new Date(Date.now() + 86_400_000).toISOString());
                              }}
                            >
                              Snooze 1d
                            </Button>
                          </>
                        }
                      >
                        <Button
                          type="button"
                          size="xs"
                          variant="secondary"
                          disabled={isBusy()}
                          onClick={(e: MouseEvent) => {
                            e.stopPropagation();
                            void runTriage(item, "unsnooze");
                          }}
                        >
                          Unsnooze
                        </Button>
                      </Show>
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        disabled={isBusy()}
                        onClick={(e: MouseEvent) => {
                          e.stopPropagation();
                          void runTriage(item, item.dismissedAt ? "restore" : "dismiss");
                        }}
                      >
                        {item.dismissedAt ? "Restore" : "Dismiss"}
                      </Button>
                    </div>
                  </div>
                );
              }}
            </For>
          </div>
        </Show>
      </Show>
    </div>
  );
}

export function DefaultSmartInboxPage(props: {
  serverId?: string;
  openAgent?: (agentId: string, threadId?: string | null) => void;
}) {
  return <SmartInboxPage serverId={props.serverId ?? LOCAL_SERVER_ID} port={desktopSmartInboxPort(props.serverId ?? LOCAL_SERVER_ID, props.openAgent)} />;
}
