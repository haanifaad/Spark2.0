import {
  type AgentEvent,
  type AgentNotificationLevelsSnapshot,
  agentNotificationLevelMap,
  type ChannelSummary,
  type ClientAgentSummary,
  type NotificationRules,
  type ServerNotificationLevel,
} from "@spark/contracts/ipc";
import {
  type AgentNotificationChannel,
  agentEventAgentId,
  agentEventRequestThread,
  agentNotificationLevel,
  notificationRequestKey,
  settledRequestKeys,
  teammateTurnCompleted,
} from "@spark/team-client/agent-notifications";
import { channelReplyNotifications } from "@spark/team-client/channel-notifications";
import {
  notificationAllowed,
  notificationKindForAgentEvent,
  notificationMutableKindSuppressedByQuietHours,
  notificationRulesAllow,
  notificationRulesAllowMutableKind,
  notificationSuppressedByQuietHours,
  notificationTargetForAgentEvent,
  quietHoursEndDelayMs,
} from "@spark/team-client/notification-rules";
import type { TextValue } from "@spark/ui/text";
import { createSignal, onCleanup, untrack } from "solid-js";
import { startActionSounds } from "../../action-sounds";
import { playCompletionSoundForAgentEvent, unlockCompletionSound } from "../../completion-sound";
import { createAgentEventSounds } from "../agents/agent-event-sounds";
import type { WebWorkspace } from "./web-client-context";
import { webHostNotice } from "./web-host-connections";
import type { createWebServerNotifications } from "./web-notification-preferences";
import {
  requestWebNotificationPermission,
  showWebAgentNotification,
  showWebChannelNotifications,
  showWebFollowUpNotification,
  showWebQuietHoursSummaryNotification,
  watchWebTabFocus,
  withdrawSettledWebAgentNotifications,
  withdrawWebAgentNotification,
} from "./web-notifications";

const RULES_CACHE_MS = 30_000;

export function createWebNotificationRouting(options: {
  workspace: Pick<WebWorkspace, "state" | "onHostEvent" | "onHostNotice">;
  notifications: ReturnType<typeof createWebServerNotifications>;
  t: TextValue["t"];
  format: TextValue["format"];
  onOpen: (hostId: string, agentId: string, taskId?: string | null) => void;
  onOpenFollowUps: (hostId: string) => void;
  onFollowUpNotice: (hostId: string) => void;
  onOpenChannel: (hostId: string, channelId: string) => void;
  channelForThread: (hostId: string, threadId: string) => AgentNotificationChannel | null;
  readAgentLevels?: ((hostId: string) => Promise<AgentNotificationLevelsSnapshot>) | undefined;
  readRules?: ((hostId: string) => Promise<NotificationRules | null>) | undefined;
  hiddenAgentIds: (hostId: string) => ReadonlySet<string>;
}) {
  const { workspace, notifications } = options;
  const [agentLevels, setAgentLevels] = createSignal<
    Readonly<Record<string, ReadonlyMap<string, ServerNotificationLevel>>>
  >({});
  const NO_MUTED_AGENTS: ReadonlySet<string> = new Set();
  const applied = new Map<string, number>();

  function applyLevels(
    hostId: string,
    snapshot: AgentNotificationLevelsSnapshot,
  ): ReadonlyMap<string, ServerNotificationLevel> {
    const levels = agentNotificationLevelMap(snapshot);
    applied.set(hostId, (applied.get(hostId) ?? 0) + 1);
    setAgentLevels((current) => ({ ...current, [hostId]: levels }));
    notifications.setSyncedLevel(hostId, snapshot.server);
    return levels;
  }
  function mutedAgentIds(hostId: string | null | undefined): ReadonlySet<string> {
    const levels = hostId ? agentLevels()[hostId] : undefined;
    if (!levels) return NO_MUTED_AGENTS;
    return new Set([...levels].flatMap(([agentId, level]) => (level === "nothing" ? [agentId] : [])));
  }
  const waitingRequests = new Set<string>();
  const savedRules = new Map<string, NotificationRules>();
  const rulesApplied = new Map<string, number>();
  const rulesReadAt = new Map<string, number>();
  const quietDigests = new Map<string, { count: number; timer: ReturnType<typeof setTimeout> | null }>();

  function clearQuietDigest(hostId: string): void {
    const existing = quietDigests.get(hostId);
    if (!existing) return;
    if (existing.timer) clearTimeout(existing.timer);
    quietDigests.delete(hostId);
  }

  function flushQuietDigest(hostId: string): void {
    const existing = quietDigests.get(hostId);
    if (!existing) return;
    existing.timer = null;
    const now = Date.now();
    const rules = savedRules.get(hostId);
    const delayMs = rules ? quietHoursEndDelayMs(rules.defaults.quietHours, now) : null;
    if (delayMs !== null) {
      existing.timer = setTimeout(() => flushQuietDigest(hostId), Math.min(delayMs, 24 * 60 * 60 * 1_000));
      return;
    }
    const count = existing.count;
    quietDigests.delete(hostId);
    const { muted, level } = untrack(() => notifications.state(hostId));
    if (count <= 0 || muted || level === "nothing") return;
    showWebQuietHoursSummaryNotification({
      count,
      translate: options.t,
      onOpen: () => options.onOpenFollowUps(hostId),
    });
  }

  function recordQuietSuppression(hostId: string, rules: NotificationRules, now: number): void {
    const delayMs = quietHoursEndDelayMs(rules.defaults.quietHours, now);
    if (delayMs === null) return;
    const existing = quietDigests.get(hostId) ?? { count: 0, timer: null };
    existing.count += 1;
    if (!existing.timer) {
      existing.timer = setTimeout(() => flushQuietDigest(hostId), Math.min(delayMs, 24 * 60 * 60 * 1_000));
    }
    quietDigests.set(hostId, existing);
  }

  function applyRules(hostId: string, rules: NotificationRules | null): void {
    rulesApplied.set(hostId, (rulesApplied.get(hostId) ?? 0) + 1);
    if (rules?.saved) savedRules.set(hostId, rules);
    else {
      savedRules.delete(hostId);
      clearQuietDigest(hostId);
    }
  }
  async function rulesOf(hostId: string, fresh = false): Promise<NotificationRules | undefined> {
    const read = options.readRules;
    const readAt = rulesReadAt.get(hostId);
    if (read && (fresh || readAt === undefined || Date.now() - readAt > RULES_CACHE_MS)) {
      rulesReadAt.set(hostId, Date.now());
      const before = rulesApplied.get(hostId) ?? 0;
      try {
        const rules = await read(hostId);
        if ((rulesApplied.get(hostId) ?? 0) === before) applyRules(hostId, rules);
      } catch {
        rulesReadAt.delete(hostId);
      }
    }
    return savedRules.get(hostId);
  }
  function rulesDecision(
    hostId: string,
    rules: NotificationRules | undefined,
    event: AgentEvent,
    agentId: string | null,
    hidden: boolean,
  ): boolean | null {
    if (!rules) return null;
    const target = notificationTargetForAgentEvent(event, agentId);
    if (!target) return null;
    const threadId = agentEventRequestThread(event);
    const channelId = threadId === null ? null : (options.channelForThread(hostId, threadId)?.id ?? null);
    return notificationRulesAllow(rules, { ...target, channelId }, "computer", Date.now(), hidden);
  }

  async function levelsOf(hostId: string): Promise<ReadonlyMap<string, ServerNotificationLevel> | null> {
    const read = options.readAgentLevels;
    if (!read) return null;
    const before = applied.get(hostId) ?? 0;
    try {
      const snapshot = await read(hostId);
      if ((applied.get(hostId) ?? 0) !== before) return untrack(agentLevels)[hostId] ?? null;
      return applyLevels(hostId, snapshot);
    } catch {
      return untrack(agentLevels)[hostId] ?? null;
    }
  }
  function refreshLevels(hostId: string): void {
    void levelsOf(hostId);
    void rulesOf(hostId, true);
  }
  function notify(hostId: string, event: AgentEvent, agents: ClientAgentSummary[]): void {
    if (event.type === "agent-access-changed") return;
    if (event.type === "runtime-snapshot") {
      for (const key of settledRequestKeys(hostId, event.snapshot, waitingRequests)) waitingRequests.delete(key);
      withdrawSettledWebAgentNotifications(hostId, event.snapshot);
      return;
    }
    withdrawWebAgentNotification(hostId, event);
    const requestKey = notificationRequestKey(hostId, event);
    if (event.type === "agent-input-resolved" || event.type === "browser-takeover-resolved") {
      if (requestKey) waitingRequests.delete(requestKey);
      return;
    }
    if (teammateTurnCompleted(event)) return;
    const { muted, level } = untrack(() => notifications.state(hostId));
    if (muted) return;
    if (event.type === "follow-ups-changed") {
      if (event.alert)
        void rulesOf(hostId, true).then((rules) => {
          const current = untrack(() => notifications.state(hostId));
          if (current.muted) return;
          const now = Date.now();
          if (
            rules
              ? !notificationRulesAllow(
                  rules,
                  { kind: "workflow", agentId: null, channelId: null },
                  "computer",
                  now,
                )
              : current.level !== "all"
          ) {
            if (
              rules &&
              notificationSuppressedByQuietHours(rules, { kind: "workflow", agentId: null, channelId: null }, "computer", now)
            )
              recordQuietSuppression(hostId, rules, now);
            return;
          }
          if (document.hasFocus()) options.onFollowUpNotice(hostId);
          else showWebFollowUpNotification(hostId, options.t, options.onOpenFollowUps);
        });
      return;
    }
    if (event.type === "usage-limit-reached") {
      void rulesOf(hostId).then((rules) => {
        const current = untrack(() => notifications.state(hostId));
        if (current.muted) return;
        const now = Date.now();
        if (!rules) show(hostId, event, agents, current.level);
        else if (notificationRulesAllowMutableKind(rules, null, "computer", now)) show(hostId, event, agents, "all");
        else if (notificationMutableKindSuppressedByQuietHours(rules, null, "computer", now))
          recordQuietSuppression(hostId, rules, now);
      });
      return;
    }
    const agentId = agentEventAgentId(event);
    if (agentId === null) {
      const rules = savedRules.get(hostId);
      const allowed = rulesDecision(hostId, rules, event, null, false);
      if (allowed === null) show(hostId, event, agents, level);
      else if (allowed) show(hostId, event, agents, "all");
      else if (rules) {
        const kind = notificationKindForAgentEvent(event);
        if (kind && notificationSuppressedByQuietHours(rules, { kind, agentId: null, channelId: null }, "computer", Date.now()))
          recordQuietSuppression(hostId, rules, Date.now());
      }
      return;
    }
    if (requestKey) waitingRequests.add(requestKey);
    void Promise.all([levelsOf(hostId), rulesOf(hostId)]).then(([levels, rules]) => {
      if (requestKey && !waitingRequests.delete(requestKey)) return;
      const current = untrack(() => notifications.state(hostId));
      if (current.muted) return;
      const hidden = untrack(() => options.hiddenAgentIds(hostId)).has(agentId);
      const allowed = rulesDecision(hostId, rules, event, agentId, hidden);
      if (allowed === null) show(hostId, event, agents, agentNotificationLevel(current.level, levels, agentId, hidden));
      else if (allowed) show(hostId, event, agents, "all");
      else if (rules) {
        const target = notificationTargetForAgentEvent(event, agentId);
        const threadId = agentEventRequestThread(event);
        const channelId = threadId === null ? null : (options.channelForThread(hostId, threadId)?.id ?? null);
        if (
          target &&
          notificationSuppressedByQuietHours(rules, { ...target, channelId }, "computer", Date.now(), hidden)
        )
          recordQuietSuppression(hostId, rules, Date.now());
      }
    });
  }
  function show(hostId: string, event: AgentEvent, agents: ClientAgentSummary[], level: ServerNotificationLevel) {
    if (level === "nothing") return;
    if (event.type === "turn-completed" && level === "all") playCompletionSoundForAgentEvent(event, agents);
    const threadId = agentEventRequestThread(event);
    showWebAgentNotification({
      hostId,
      event,
      agents,
      level,
      translate: options.t,
      format: options.format,
      channel: threadId === null ? null : options.channelForThread(hostId, threadId),
      onOpen: (agentId, channelId) =>
        channelId
          ? options.onOpenChannel(hostId, channelId)
          : options.onOpen(hostId, agentId, event.type === "turn-completed" ? event.routineReport?.taskId : undefined),
    });
  }
  function notifyChannelReplies(hostId: string, previous: ChannelSummary[] | null, next: ChannelSummary[]): void {
    const { muted, level } = untrack(() => notifications.state(hostId));
    if (muted) return;
    const rules = savedRules.get(hostId);
    const now = Date.now();
    const replies = channelReplyNotifications(previous, next, {
      agents: untrack(() => workspace.state.agents),
      translate: options.t,
      level: rules ? "all" : level,
      agentLevels: rules ? null : (untrack(agentLevels)[hostId] ?? null),
      redact: null,
    }).filter((reply) => {
      if (!rules) return true;
      const target = { kind: "channel" as const, agentId: reply.agentId, channelId: reply.channelId };
      if (notificationAllowed(rules, target, "computer", now)) return true;
      if (notificationSuppressedByQuietHours(rules, target, "computer", now)) recordQuietSuppression(hostId, rules, now);
      return false;
    });
    showWebChannelNotifications({ hostId, replies, onOpen: (channelId) => options.onOpenChannel(hostId, channelId) });
  }
  function setMuted(hostId: string, muted: boolean, durationMs?: number) {
    if (!muted) requestWebNotificationPermission(true);
    notifications.setMuted(hostId, muted, durationMs);
  }
  function setNotificationLevel(hostId: string, level: ServerNotificationLevel) {
    if (level !== "nothing") requestWebNotificationPermission(true);
    notifications.setLevel(hostId, level);
  }
  window.addEventListener("pointerdown", unlockCompletionSound, true);
  window.addEventListener("keydown", unlockCompletionSound, true);
  onCleanup(() => {
    window.removeEventListener("pointerdown", unlockCompletionSound, true);
    window.removeEventListener("keydown", unlockCompletionSound, true);
    for (const hostId of [...quietDigests.keys()]) clearQuietDigest(hostId);
  });
  startActionSounds();
  const playAgentEventSound = createAgentEventSounds((agentId) => {
    const hostId = workspace.state.host?.hostId;
    if (!hostId) return false;
    const { muted, level } = untrack(() => notifications.state(hostId));
    const rules = savedRules.get(hostId);
    const allowed = rules
      ? notificationAllowed(rules, { kind: "reply", agentId, channelId: null }, "computer", Date.now())
      : agentNotificationLevel(level, untrack(agentLevels)[hostId] ?? null, agentId) !== "nothing";
    return (
      !muted &&
      allowed &&
      untrack(() => workspace.state.agents).some((agent) => agent.id === agentId && agent.notifications)
    );
  });
  onCleanup(watchWebTabFocus());
  onCleanup(workspace.onHostNotice(notify));
  onCleanup(
    workspace.onHostEvent((event) => {
      const hostId = workspace.state.host?.hostId;
      const notice = hostId ? webHostNotice(event) : null;
      if (hostId && notice) notify(hostId, notice, workspace.state.agents);
      playAgentEventSound(event);
    }),
  );
  return {
    setMuted,
    setNotificationLevel,
    notifyChannelReplies,
    refreshLevels,
    applyLevels,
    applyRules,
    mutedAgentIds,
  };
}
