import {
  BOSS_BOT_MANAGED_BOT_TYPES,
  type BossBotChatAttachment,
  type BossBotChatMessage,
  type BossBotDashboardSnapshot,
  type BossBotManagedBotType,
  type BossBotMemoryKind,
  type BossBotSupervisionReport,
} from "@spark/contracts/ipc-boss-bot";
import type { ProjectGuardrailPreset, ProjectSummary } from "@spark/contracts/ipc-projects";
import { Dialog } from "@spark/ui";
import { createEffect, createMemo, createSignal, For, onCleanup, Show } from "solid-js";
import { LocalPermissionsPicker } from "../projects/LocalPermissionsPicker";
import { BossBotAvatar } from "./BossBotAvatar";
import "./boss-bot.css";

type DrawerTab = "tasks" | "team" | "files" | "more";

export interface BossBotDashboardProps {
  project: ProjectSummary;
  serverId?: string;
  isRemoteHost?: boolean;
  dockInset?: boolean;
  onBackToProject: () => void;
  onProjectUpdated?: (project: ProjectSummary) => void;
  onOpenAgentChat?: (agentId: string) => void;
  onOpenChannel?: (channelId: string) => void;
  onOpenCreateAgent?: () => void;
  onOpenCreateChannel?: () => void;
  onStatusChange?: (status: BossBotDashboardSnapshot["config"]["status"], pendingApprovals: number) => void;
}

const STARTER_PROMPTS = [
  "What's in this folder?",
  "Show my bots",
  "Run X-Ray",
  "Project status",
];

function renderRichLine(line: string) {
  const parts = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return (
    <For each={parts}>
      {(part) => {
        if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
          return (
            <strong class="font-semibold" style={{ color: "var(--spark-text-primary)" }}>
              {part.slice(2, -2)}
            </strong>
          );
        }
        if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
          return (
            <code
              class="rounded px-1.5 py-0.5 font-mono text-[12.5px]"
              style={{ background: "var(--spark-bg-surface-raised)", color: "var(--spark-text-primary)" }}
            >
              {part.slice(1, -1)}
            </code>
          );
        }
        return <>{part}</>;
      }}
    </For>
  );
}

function FormattedMessage(props: { text: string }) {
  const lines = () => props.text.split("\n");
  return (
    <div class="space-y-1.5 text-[14px] leading-[1.6]" style={{ color: "var(--spark-text-secondary)" }}>
      <For each={lines()}>
        {(line) => {
          const trimmed = line.trim();
          if (!trimmed) return <div class="h-1" />;
          if (trimmed.startsWith("- ")) {
            return (
              <div class="flex items-start gap-2.5 pl-1">
                <span
                  class="mt-[9px] h-1.5 w-1.5 shrink-0 rounded-full"
                  style={{ background: "var(--spark-text-muted)" }}
                />
                <span class="min-w-0 flex-1">{renderRichLine(trimmed.slice(2))}</span>
              </div>
            );
          }
          if (trimmed.startsWith("> ")) {
            return (
              <div
                class="pl-3"
                style={{
                  "border-left": "2px solid var(--spark-border-strong)",
                  color: "var(--spark-text-primary)",
                }}
              >
                {renderRichLine(trimmed.slice(2))}
              </div>
            );
          }
          return <div>{renderRichLine(line)}</div>;
        }}
      </For>
    </div>
  );
}

export function BossBotDashboard(props: BossBotDashboardProps) {
  const [drawerOpen, setDrawerOpen] = createSignal(false);
  const [drawerTab, setDrawerTab] = createSignal<DrawerTab>("tasks");
  const [headerMenuOpen, setHeaderMenuOpen] = createSignal(false);
  const [snap, setSnap] = createSignal<BossBotDashboardSnapshot | null>(null);
  const [sending, setSending] = createSignal(false);
  const [pendingPrompt, setPendingPrompt] = createSignal<string | null>(null);
  const [sendingElapsedSec, setSendingElapsedSec] = createSignal(0);
  const [lastError, setLastError] = createSignal<string | null>(null);
  const [notice, setNotice] = createSignal<string | null>(null);
  const [supervision, setSupervision] = createSignal<BossBotSupervisionReport | null>(null);
  const [draft, setDraft] = createSignal("");
  const [allowSubagents, setAllowSubagents] = createSignal(false);
  const [quickMenuOpen, setQuickMenuOpen] = createSignal(false);
  const [expandedSteps, setExpandedSteps] = createSignal<Record<string, boolean>>({});
  const [showCreateBotModal, setShowCreateBotModal] = createSignal(false);
  const [showCreateChannelModal, setShowCreateChannelModal] = createSignal(false);
  const [confirmClearChat, setConfirmClearChat] = createSignal(false);

  // Create real SPARK bot inputs
  const [newBotName, setNewBotName] = createSignal("");
  const [newBotDesc, setNewBotDesc] = createSignal("");
  const [newBotType, setNewBotType] = createSignal<BossBotManagedBotType>("coding");
  const [creatingBot, setCreatingBot] = createSignal(false);

  // Create real channel inputs
  const [newChannelName, setNewChannelName] = createSignal("");
  const [newChannelDesc, setNewChannelDesc] = createSignal("");
  const [selectedMemberIds, setSelectedMemberIds] = createSignal<string[]>([]);
  const [creatingChannel, setCreatingChannel] = createSignal(false);

  // Delegate picker
  const [assignBotPick, setAssignBotPick] = createSignal<Record<string, string>>({});

  // Advanced tools inside More tab
  const [commText, setCommText] = createSignal("");
  const [memKind, setMemKind] = createSignal<BossBotMemoryKind>("architecture");
  const [memTitle, setMemTitle] = createSignal("");
  const [memContent, setMemContent] = createSignal("");
  const [lessonTitle, setLessonTitle] = createSignal("");
  const [lessonBody, setLessonBody] = createSignal("");

  let threadRef: HTMLDivElement | undefined;
  let noticeTimer: number | undefined;
  let elapsedTimer: number | undefined;
  let refreshSeq = 0;

  onCleanup(() => {
    if (noticeTimer !== undefined) window.clearTimeout(noticeTimer);
    if (elapsedTimer !== undefined) window.clearInterval(elapsedTimer);
  });

  createEffect(
    () => quickMenuOpen() || headerMenuOpen(),
    (open) => {
      if (!open) return;
      const handlePointerDown = (event: MouseEvent) => {
        const target = event.target as HTMLElement | null;
        if (target?.closest?.(".bb-menu-anchor")) return;
        setQuickMenuOpen(false);
        setHeaderMenuOpen(false);
      };
      const handleKeyDown = (event: KeyboardEvent) => {
        if (event.key === "Escape") {
          setQuickMenuOpen(false);
          setHeaderMenuOpen(false);
        }
      };
      window.addEventListener("mousedown", handlePointerDown);
      window.addEventListener("keydown", handleKeyDown);
      return () => {
        window.removeEventListener("mousedown", handlePointerDown);
        window.removeEventListener("keydown", handleKeyDown);
      };
    },
  );

  createEffect(
    () => showCreateBotModal() || showCreateChannelModal(),
    (open) => {
      if (!open) return;
      const handleKeyDown = (event: KeyboardEvent) => {
        if (event.key !== "Escape") return;
        setShowCreateBotModal(false);
        setShowCreateChannelModal(false);
      };
      window.addEventListener("keydown", handleKeyDown);
      return () => window.removeEventListener("keydown", handleKeyDown);
    },
  );

  const pendingApprovals = createMemo(
    () => snap()?.approvals.filter((a) => a.status === "pending") ?? [],
  );
  const approvalsById = createMemo(() => {
    const map = new Map<string, BossBotDashboardSnapshot["approvals"][number]>();
    for (const a of snap()?.approvals ?? []) map.set(a.id, a);
    return map;
  });
  const activeTaskCount = createMemo(
    () => (snap()?.tasks ?? []).filter((t) => t.state !== "completed" && t.state !== "cancelled").length,
  );

  const statusDot = () => {
    const s = snap()?.config.status;
    if (s === "orchestrating" || s === "planning") return { color: "#7cc0ff", label: s };
    if (s === "paused" || s === "waiting_approval") return { color: "#ffc26e", label: s.replace("_", " ") };
    if (s === "failed") return { color: "#ff8c93", label: "attention needed" };
    return null;
  };

  const flash = (msg: string) => {
    if (noticeTimer !== undefined) window.clearTimeout(noticeTimer);
    setNotice(msg);
    noticeTimer = window.setTimeout(() => {
      if (notice() === msg) setNotice(null);
      noticeTimer = undefined;
    }, 4200);
  };

  const scrollToBottom = () => {
    requestAnimationFrame(() => {
      if (threadRef) threadRef.scrollTop = threadRef.scrollHeight;
    });
  };

  async function refresh(projectId = props.project.id) {
    const api = window.openbot?.bossBot;
    if (!api) return;
    const reqId = ++refreshSeq;
    try {
      const next = await api.getDashboard({ projectId }, props.serverId);
      if (reqId !== refreshSeq || props.project.id !== projectId) return;
      setSnap(next);
      props.onStatusChange?.(
        next.config.status,
        next.approvals.filter((a) => a.status === "pending").length,
      );
    } catch (err) {
      if (reqId !== refreshSeq || props.project.id !== projectId) return;
      flash(err instanceof Error ? err.message : "Failed to load Boss Bot.");
    }
  }

  createEffect(
    () => props.project.id,
    (projectId) => {
      if (elapsedTimer !== undefined) {
        window.clearInterval(elapsedTimer);
        elapsedTimer = undefined;
      }
      setSupervision(null);
      setConfirmClearChat(false);
      setQuickMenuOpen(false);
      setHeaderMenuOpen(false);
      setPendingPrompt(null);
      setLastError(null);
      setSending(false);
      setSendingElapsedSec(0);
      setSnap(null);
      void refresh(projectId).then(() => scrollToBottom());
    },
  );

  const sendText = async (overrideText?: string) => {
    const text = (overrideText ?? draft()).trim();
    if (!text || sending()) return;
    const api = window.openbot?.bossBot;
    if (!api) {
      setLastError("Boss Bot IPC bridge is unavailable. Restart SPARK and try again.");
      return;
    }
    if (!overrideText) setDraft("");
    setQuickMenuOpen(false);
    setLastError(null);
    setPendingPrompt(text);
    setSendingElapsedSec(0);
    setSending(true);
    if (elapsedTimer !== undefined) window.clearInterval(elapsedTimer);
    const startedAt = Date.now();
    elapsedTimer = window.setInterval(() => {
      setSendingElapsedSec(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    scrollToBottom();
    try {
      const result = await api.sendMessage(
        { projectId: props.project.id, text, allowSubagents: allowSubagents() },
        props.serverId,
      );
      setSnap((prev) => {
        if (!prev) return prev;
        const existingIds = new Set(prev.messages.map((m) => m.id));
        const nextMessages = [...prev.messages];
        if (!existingIds.has(result.userMessage.id)) nextMessages.push(result.userMessage);
        if (!existingIds.has(result.bossMessage.id)) nextMessages.push(result.bossMessage);
        const nextApprovals =
          result.approvalCreated && !prev.approvals.some((a) => a.id === result.approvalCreated!.id)
            ? [result.approvalCreated, ...prev.approvals]
            : prev.approvals;
        return { ...prev, messages: nextMessages, approvals: nextApprovals };
      });
      setPendingPrompt(null);
      scrollToBottom();
      await refresh();
      scrollToBottom();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to send message.";
      setPendingPrompt(null);
      if (!overrideText && !draft().trim()) setDraft(text);
      setLastError(msg);
      flash(msg);
    } finally {
      if (elapsedTimer !== undefined) {
        window.clearInterval(elapsedTimer);
        elapsedTimer = undefined;
      }
      setSending(false);
      setSendingElapsedSec(0);
    }
  };

  const handleAddFolder = async () => {
    setQuickMenuOpen(false);
    setHeaderMenuOpen(false);
    try {
      const picked = await window.openbot.projects.pickFolders();
      if (picked.cancelled || picked.inspections.length === 0) return;
      let latest = props.project;
      for (const item of picked.inspections) {
        latest = await window.openbot.projects.addFolder({ projectId: props.project.id, path: item.path });
      }
      props.onProjectUpdated?.(latest);
      await refresh();
      flash(`Added ${picked.inspections.length} folder(s).`);
    } catch (err) {
      flash(err instanceof Error ? err.message : "Could not add folder.");
    }
  };

  const handleCreateRealBot = async () => {
    const name = newBotName().trim();
    if (!name || creatingBot()) return;
    setCreatingBot(true);
    try {
      const created = await window.openbot.bossBot.createRealAgent(
        {
          projectId: props.project.id,
          name,
          description: newBotDesc().trim() || `${name} specialist bot for ${props.project.name}.`,
          botType: newBotType(),
        },
        props.serverId,
      );
      setNewBotName("");
      setNewBotDesc("");
      setShowCreateBotModal(false);
      await refresh();
      flash(`Created bot "${created.name}".`);
    } catch (err) {
      flash(err instanceof Error ? err.message : "Failed to create bot.");
    } finally {
      setCreatingBot(false);
    }
  };

  const handleCreateRealChannel = async () => {
    const name = newChannelName().trim().replace(/^#/, "");
    if (!name || creatingChannel()) return;
    setCreatingChannel(true);
    try {
      const created = await window.openbot.bossBot.createRealChannel(
        {
          projectId: props.project.id,
          name,
          title: name,
          instructions: newChannelDesc().trim() || `Project channel for ${props.project.name}.`,
          memberAgentIds: selectedMemberIds(),
        },
        props.serverId,
      );
      setNewChannelName("");
      setNewChannelDesc("");
      setSelectedMemberIds([]);
      setShowCreateChannelModal(false);
      await refresh();
      flash(`Created #${created.name}.`);
    } catch (err) {
      flash(err instanceof Error ? err.message : "Failed to create channel.");
    } finally {
      setCreatingChannel(false);
    }
  };

  const handleResolveApproval = async (approvalId: string, decision: "approved" | "rejected") => {
    try {
      await window.openbot.bossBot.resolveApproval(
        { projectId: props.project.id, approvalId, decision },
        props.serverId,
      );
      await refresh();
      flash(`Approval ${decision}.`);
    } catch (err) {
      await refresh();
      flash(err instanceof Error ? err.message : "Could not resolve approval.");
    }
  };

  const handlePauseToggle = async () => {
    setHeaderMenuOpen(false);
    try {
      if (snap()?.config.status === "paused") {
        await window.openbot.bossBot.resumeTeam({ projectId: props.project.id }, props.serverId);
        flash("Orchestration resumed.");
      } else {
        await window.openbot.bossBot.pauseTeam({ projectId: props.project.id }, props.serverId);
        flash("Team paused.");
      }
      await refresh();
    } catch (err) {
      flash(err instanceof Error ? err.message : "Failed to update team state.");
    }
  };

  const handleSupervise = async () => {
    try {
      const report = await window.openbot.bossBot.superviseTick({ projectId: props.project.id }, props.serverId);
      setSupervision(report);
      flash(`Checked ${report.activeTasks} active task(s): ${report.alerts.length} alert(s).`);
    } catch (err) {
      flash(err instanceof Error ? err.message : "Supervision check failed.");
    }
  };

  const handleAttachmentClick = (att: BossBotChatAttachment) => {
    if (att.kind === "agent" && props.onOpenAgentChat) {
      props.onOpenAgentChat(att.ref);
    } else if (att.kind === "channel" && props.onOpenChannel) {
      props.onOpenChannel(att.ref);
    } else if (att.kind === "task") {
      setDrawerOpen(true);
      setDrawerTab("tasks");
    } else if (att.kind === "folder") {
      setDrawerOpen(true);
      setDrawerTab("files");
    }
  };

  const toggleSteps = (msgId: string) => {
    setExpandedSteps((prev) => ({ ...prev, [msgId]: !prev[msgId] }));
  };

  const handleAnalyzeComm = async () => {
    const lines = commText()
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;
    try {
      const messages = lines.map((line, i) => {
        const idx = line.indexOf(":");
        if (idx > 0 && idx < 40) return { sender: line.slice(0, idx).trim(), text: line.slice(idx + 1).trim() };
        return { sender: `Bot-${(i % 2) + 1}`, text: line };
      });
      const insights = await window.openbot.bossBot.analyzeMessages(
        { projectId: props.project.id, messages },
        props.serverId,
      );
      setCommText("");
      await refresh();
      flash(`Detected ${insights.length} insight(s).`);
    } catch (err) {
      flash(err instanceof Error ? err.message : "Analysis failed.");
    }
  };

  const handleUpdatePreset = async (preset: ProjectGuardrailPreset) => {
    try {
      await window.openbot.bossBot.updateConfig(
        { projectId: props.project.id, permissionPreset: preset },
        props.serverId,
      );
      await refresh();
      flash(`Boss Bot permission set to ${preset}.`);
    } catch (err) {
      flash(err instanceof Error ? err.message : "Failed to update preset.");
    }
  };

  const handleLimitUpdate = async (key: keyof BossBotDashboardSnapshot["config"]["limits"], value: number) => {
    try {
      await window.openbot.bossBot.updateConfig(
        { projectId: props.project.id, limits: { [key]: value } },
        props.serverId,
      );
      await refresh();
    } catch (err) {
      flash(err instanceof Error ? err.message : "Failed to update limit.");
    }
  };

  const totalStepMs = (msg: BossBotChatMessage) =>
    msg.steps.reduce((acc, s) => acc + (s.durationMs ?? 0), 0);

  const rightPad = () => (props.dockInset ? "76px" : "20px");

  return (
    <div class="bb-shell">
      {/* Calm native SPARK top bar */}
      <header class="bb-header" style={{ "padding-right": rightPad() }}>
        <div class="flex min-w-0 items-center gap-2.5">
          <BossBotAvatar size={26} />
          <span class="text-[14.5px] font-semibold" style={{ color: "var(--spark-text-primary)" }}>
            Boss Bot
          </span>
          <button
            type="button"
            onClick={props.onBackToProject}
            class="bb-header-proj"
            title="Open project workspace"
          >
            {props.project.name}
          </button>
          <Show when={statusDot()}>
            {(dot) => (
              <span
                class="inline-flex items-center gap-1.5 text-[12px] capitalize"
                style={{ color: "var(--spark-text-muted)" }}
              >
                <span class="h-1.5 w-1.5 rounded-full" style={{ background: dot().color }} />
                {dot().label}
              </span>
            )}
          </Show>
        </div>

        <div class="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => setDrawerOpen((o) => !o)}
            class="bb-btn bb-btn-sm bb-btn-pill"
            style={{
              background: drawerOpen() ? "var(--spark-bg-control-active)" : undefined,
              color: drawerOpen() ? "var(--spark-text-primary)" : undefined,
            }}
          >
            <span>Tasks &amp; Bots</span>
            <Show when={pendingApprovals().length > 0}>
              <span class="bb-badge bb-badge-warn" style={{ padding: "0 6px", "font-size": "10.5px" }}>
                {pendingApprovals().length}
              </span>
            </Show>
            <Show when={pendingApprovals().length === 0 && activeTaskCount() > 0}>
              <span class="text-[11.5px] tabular-nums" style={{ color: "var(--spark-text-dim)" }}>
                {activeTaskCount()}
              </span>
            </Show>
          </button>

          <div class="bb-menu-anchor">
            <button
              type="button"
              aria-label="Boss Bot options"
              onClick={() => setHeaderMenuOpen((o) => !o)}
              class="bb-btn bb-btn-ghost bb-btn-sm"
              style={{ width: "30px", height: "30px", padding: 0 }}
            >
              <svg viewBox="0 0 16 16" width="15" height="15" fill="currentColor" aria-hidden="true">
                <circle cx="3.5" cy="8" r="1.2" />
                <circle cx="8" cy="8" r="1.2" />
                <circle cx="12.5" cy="8" r="1.2" />
              </svg>
            </button>
            <Show when={headerMenuOpen()}>
              <div class="bb-menu">
                <button
                  type="button"
                  class="bb-menu-item"
                  onClick={() => {
                    setHeaderMenuOpen(false);
                    setShowCreateBotModal(true);
                  }}
                >
                  New bot
                </button>
                <button
                  type="button"
                  class="bb-menu-item"
                  onClick={() => {
                    setHeaderMenuOpen(false);
                    setShowCreateChannelModal(true);
                  }}
                >
                  New channel
                </button>
                <button
                  type="button"
                  class="bb-menu-item"
                  onClick={() => void handleAddFolder()}
                >
                  Add folder…
                </button>
                <div class="bb-menu-sep" />
                <button
                  type="button"
                  class="bb-menu-item"
                  onClick={() => void handlePauseToggle()}
                >
                  {snap()?.config.status === "paused" ? "Resume team" : "Pause team"}
                </button>
                <button
                  type="button"
                  class="bb-menu-item"
                  onClick={() => {
                    setHeaderMenuOpen(false);
                    props.onBackToProject();
                  }}
                >
                  Open project workspace
                </button>
                <Show when={(snap()?.messages.length ?? 0) > 0}>
                  <div class="bb-menu-sep" />
                  <Show
                    when={confirmClearChat()}
                    fallback={
                      <button
                        type="button"
                        class="bb-menu-item bb-menu-danger"
                        onClick={() => setConfirmClearChat(true)}
                      >
                        Clear chat
                      </button>
                    }
                  >
                    <button
                      type="button"
                      class="bb-menu-item bb-menu-danger"
                      onClick={async () => {
                        try {
                          await window.openbot.bossBot.clearChat({ projectId: props.project.id }, props.serverId);
                          setConfirmClearChat(false);
                          setHeaderMenuOpen(false);
                          await refresh();
                        } catch (err) {
                          flash(err instanceof Error ? err.message : "Failed to clear chat.");
                        }
                      }}
                    >
                      Confirm clear chat
                    </button>
                  </Show>
                </Show>
              </div>
            </Show>
          </div>
        </div>
      </header>

      {/* Subtle Toast */}
      <Show when={notice()}>
        <div class="pointer-events-none fixed right-6 top-16 z-50">
          <div
            class="rounded-xl px-3.5 py-2 text-[12.5px] font-medium shadow-xl"
            style={{
              background: "var(--spark-bg-surface-raised)",
              border: "1px solid var(--spark-border-strong)",
              color: "var(--spark-text-primary)",
            }}
          >
            {notice()}
          </div>
        </div>
      </Show>

      {/* Split Workspace: Chat always primary + optional slide-over panel */}
      <div class="bb-main">
        {/* CHAT COLUMN */}
        <div class="bb-chat-col">
          <div
            ref={threadRef}
            class="bb-scroll min-h-0 flex-1 overflow-y-auto px-6 py-6"
            style={{ "padding-right": !drawerOpen() && props.dockInset ? "76px" : "24px" }}
          >
            <div class="mx-auto flex w-full max-w-[760px] flex-col gap-5">
              {/* Calm welcome state matching native SPARK */}
              <Show when={(snap()?.messages.length ?? 0) === 0 && !pendingPrompt()}>
                <div class="flex flex-col items-center justify-center py-14 text-center">
                  <BossBotAvatar size={44} />
                  <h2
                    class="mt-3.5 text-[18px] font-semibold"
                    style={{ color: "var(--spark-text-primary)" }}
                  >
                    Boss Bot
                  </h2>
                  <p class="mt-1 text-[13.5px]" style={{ color: "var(--spark-text-muted)" }}>
                    Coordinate agents, tasks, and files in {props.project.name}.
                  </p>
                  <div class="mt-6 flex flex-wrap items-center justify-center gap-2">
                    <For each={STARTER_PROMPTS}>
                      {(prompt) => (
                        <button type="button" onClick={() => void sendText(prompt)} class="bb-chip">
                          {prompt}
                        </button>
                      )}
                    </For>
                  </div>
                </div>
              </Show>

              {/* Conversation stream */}
              <For each={snap()?.messages ?? []}>
                {(msg) => {
                  const linkedApproval = () => (msg.approvalId ? approvalsById().get(msg.approvalId) : undefined);
                  const isOpen = () => Boolean(expandedSteps()[msg.id]);
                  return (
                    <Show
                      when={msg.role === "boss"}
                      fallback={
                        <div class="bb-msg-enter flex justify-end">
                          <div class="bb-user-bubble">{msg.text}</div>
                        </div>
                      }
                    >
                      <div class="bb-msg-enter flex flex-col gap-2">
                        <Show when={msg.steps.length > 0}>
                          <div>
                            <button
                              type="button"
                              onClick={() => toggleSteps(msg.id)}
                              class="bb-btn bb-btn-ghost bb-btn-sm bb-btn-pill"
                              style={{ padding: "2px 8px", "font-size": "12.5px" }}
                            >
                              <span>
                                {msg.steps.length} step{msg.steps.length === 1 ? "" : "s"}
                                {totalStepMs(msg) > 0 ? ` · ${totalStepMs(msg)}ms` : ""}
                              </span>
                              <span
                                class="inline-block transition-transform duration-150"
                                style={{ transform: isOpen() ? "rotate(90deg)" : "rotate(0deg)" }}
                              >
                                ›
                              </span>
                            </button>
                            <Show when={isOpen()}>
                              <div class="bb-inset mt-1.5 space-y-1.5 p-3">
                                <For each={msg.steps}>
                                  {(step) => (
                                    <div class="flex items-center justify-between gap-2 text-[12.5px]">
                                      <div class="flex min-w-0 items-center gap-2">
                                        <span
                                          class="h-1.5 w-1.5 shrink-0 rounded-full"
                                          style={{
                                            background:
                                              step.status === "done"
                                                ? "var(--spark-success)"
                                                : step.status === "blocked"
                                                  ? "var(--spark-warning)"
                                                  : "var(--spark-danger)",
                                          }}
                                        />
                                        <span class="truncate font-medium" style={{ color: "var(--spark-text-primary)" }}>
                                          {step.label}
                                        </span>
                                        <span class="truncate" style={{ color: "var(--spark-text-muted)" }}>
                                          {step.detail}
                                        </span>
                                      </div>
                                      <Show when={step.durationMs !== undefined}>
                                        <span class="shrink-0 font-mono text-[11.5px]" style={{ color: "var(--spark-text-dim)" }}>
                                          {step.durationMs}ms
                                        </span>
                                      </Show>
                                    </div>
                                  )}
                                </For>
                              </div>
                            </Show>
                          </div>
                        </Show>

                        <div class="bb-reply-card">
                          <FormattedMessage text={msg.text} />

                          <Show when={msg.attachments.length > 0}>
                            <div class="mt-3.5 flex flex-wrap gap-1.5">
                              <For each={msg.attachments}>
                                {(att) => (
                                  <button
                                    type="button"
                                    onClick={() => handleAttachmentClick(att)}
                                    class="bb-chip"
                                    style={{ padding: "4px 10px", "font-size": "12px" }}
                                    title={att.ref}
                                  >
                                    <span class="capitalize" style={{ color: "var(--spark-text-muted)" }}>
                                      {att.kind}
                                    </span>
                                    <span class="max-w-[200px] truncate">{att.label}</span>
                                  </button>
                                )}
                              </For>
                            </div>
                          </Show>
                        </div>

                        <Show when={linkedApproval()}>
                          {(apr) => {
                            const execState = () =>
                              apr().executionStatus ?? (apr().status === "approved" ? "executed" : apr().status);
                            const isExpired = () =>
                              execState() === "expired" ||
                              (apr().status === "pending" &&
                                Boolean(apr().expiresAt && Date.parse(apr().expiresAt!) < Date.now()));
                            return (
                              <div class="bb-card">
                                <div class="flex flex-wrap items-start justify-between gap-3">
                                  <div class="min-w-0 flex-1">
                                    <div class="text-[14px] font-semibold">{apr().title}</div>
                                    <div class="bb-inset mt-2 text-[13px]" style={{ color: "var(--spark-text-secondary)" }}>
                                      {apr().summary}
                                    </div>
                                    <Show when={apr().targetRef}>
                                      <div class="mt-2 font-mono text-[12px]" style={{ color: "var(--spark-text-muted)" }}>
                                        Target: {apr().targetRef}
                                      </div>
                                    </Show>
                                    <Show when={apr().consequences}>
                                      <div class="mt-1 text-[12.5px]" style={{ color: "var(--spark-warning-text)" }}>
                                        Impact: {apr().consequences}
                                      </div>
                                    </Show>
                                    <div class="mt-1 text-[12px]" style={{ color: "var(--spark-text-muted)" }}>
                                      {apr().rationale}
                                      <Show when={apr().expiresAt && apr().status === "pending"}>
                                        <span> · Expires {new Date(apr().expiresAt!).toLocaleTimeString()}</span>
                                      </Show>
                                    </div>
                                    <Show when={apr().executionError}>
                                      <div class="bb-badge-danger mt-2 rounded-lg px-3 py-2 text-[12.5px]">
                                        Execution failed: {apr().executionError}
                                      </div>
                                    </Show>
                                  </div>
                                  <Show
                                    when={apr().status === "pending" && !isExpired()}
                                    fallback={
                                      <span
                                        class={[
                                          "bb-badge capitalize",
                                          execState() === "executed"
                                            ? "bb-badge-success"
                                            : execState() === "execution_failed" || execState() === "expired"
                                              ? "bb-badge-warn"
                                              : "bb-badge-danger",
                                        ].join(" ")}
                                      >
                                        {execState() === "execution_failed"
                                          ? "approved · failed"
                                          : isExpired()
                                            ? "expired"
                                            : execState() === "executed"
                                              ? "executed"
                                              : apr().status}
                                      </span>
                                    }
                                  >
                                    <div class="flex shrink-0 items-center gap-2">
                                      <button
                                        type="button"
                                        onClick={() => void handleResolveApproval(apr().id, "rejected")}
                                        class="bb-btn bb-btn-danger bb-btn-sm bb-btn-pill"
                                      >
                                        Reject
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => void handleResolveApproval(apr().id, "approved")}
                                        class="bb-btn bb-btn-success bb-btn-sm bb-btn-pill"
                                      >
                                        Approve
                                      </button>
                                    </div>
                                  </Show>
                                </div>
                              </div>
                            );
                          }}
                        </Show>
                      </div>
                    </Show>
                  );
                }}
              </For>

              <Show when={pendingPrompt()}>
                {(text) => (
                  <div class="bb-msg-enter flex justify-end">
                    <div class="bb-user-bubble opacity-85">{text()}</div>
                  </div>
                )}
              </Show>
              <Show when={sending()}>
                <div class="bb-msg-enter bb-reply-card flex items-center gap-3">
                  <span class="bb-shimmer h-2 w-20 rounded-full" />
                  <span class="text-[13px]" style={{ color: "var(--spark-text-muted)" }}>
                    Thinking…
                    {sendingElapsedSec() >= 3 ? ` (${sendingElapsedSec()}s)` : ""}
                  </span>
                </div>
              </Show>
            </div>
          </div>

          {/* Native SPARK Pill Composer */}
          <div
            class="bb-composer-wrap"
            style={{ "padding-right": !drawerOpen() && props.dockInset ? "76px" : "20px" }}
          >
            <div class="mx-auto w-full max-w-[760px]">
              <Show when={lastError()}>
                {(errText) => (
                  <div class="bb-badge-danger mb-2.5 flex items-start justify-between gap-2 rounded-xl px-3.5 py-2 text-[13px]">
                    <span class="min-w-0 flex-1 break-words">{errText()}</span>
                    <button
                      type="button"
                      onClick={() => setLastError(null)}
                      class="bb-btn bb-btn-danger bb-btn-sm"
                    >
                      Dismiss
                    </button>
                  </div>
                )}
              </Show>

              <div class="bb-composer bb-menu-anchor">
                <Show when={quickMenuOpen()}>
                  <div class="bb-menu bb-menu-up">
                    <button
                      type="button"
                      class="bb-menu-item"
                      onClick={() => {
                        setQuickMenuOpen(false);
                        setShowCreateBotModal(true);
                      }}
                    >
                      New bot
                    </button>
                    <button
                      type="button"
                      class="bb-menu-item"
                      onClick={() => {
                        setQuickMenuOpen(false);
                        setShowCreateChannelModal(true);
                      }}
                    >
                      New channel
                    </button>
                    <button type="button" class="bb-menu-item" onClick={() => void handleAddFolder()}>
                      Add folder…
                    </button>
                    <div class="bb-menu-sep" />
                    <button type="button" class="bb-menu-item" onClick={() => void sendText("Run X-Ray")}>
                      Run X-Ray scan
                    </button>
                    <button type="button" class="bb-menu-item" onClick={() => void sendText("Run verification")}>
                      Run verification
                    </button>
                  </div>
                </Show>

                <button
                  type="button"
                  onClick={() => setQuickMenuOpen((o) => !o)}
                  title="Quick actions"
                  aria-label="Quick actions"
                  class="bb-composer-plus"
                >
                  +
                </button>
                <textarea
                  rows={1}
                  value={draft()}
                  onInput={(e) => setDraft(e.currentTarget.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      void sendText();
                    }
                  }}
                  placeholder={`Message Boss Bot`}
                  class="bb-composer-input"
                />
                <button
                  type="button"
                  disabled={sending() || !draft().trim()}
                  onClick={() => void sendText()}
                  aria-label="Send message to Boss Bot"
                  class="bb-send-btn"
                >
                  <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                    <path d="M8 12.5V3.5M4 7.5l4-4 4 4" stroke-linecap="round" stroke-linejoin="round" />
                  </svg>
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* SLIDE-OVER PANEL (Chat stays visible on the left!) */}
        <Show when={drawerOpen()}>
          <aside class="bb-drawer" style={{ "padding-right": props.dockInset ? "60px" : undefined }}>
            <nav class="bb-drawer-tabs">
              <For
                each={[
                  { id: "tasks" as const, label: "Tasks" },
                  { id: "team" as const, label: "Team" },
                  { id: "files" as const, label: "Files" },
                  { id: "more" as const, label: "More" },
                ]}
              >
                {(item) => (
                  <button
                    type="button"
                    data-active={drawerTab() === item.id ? "true" : "false"}
                    onClick={() => setDrawerTab(item.id)}
                    class="bb-drawer-tab"
                  >
                    {item.label}
                  </button>
                )}
              </For>
              <button
                type="button"
                aria-label="Close panel"
                onClick={() => setDrawerOpen(false)}
                class="bb-btn bb-btn-ghost bb-btn-sm ml-auto"
                style={{ width: "26px", height: "26px", padding: 0 }}
              >
                ×
              </button>
            </nav>

            <div class="bb-drawer-body bb-scroll">
              <Show when={snap()}>
                {(data) => (
                  <>
                    {/* TASKS */}
                    <Show when={drawerTab() === "tasks"}>
                      <div class="mb-3 flex items-center justify-between gap-2">
                        <label class="flex items-center gap-1.5 text-[12px]" style={{ color: "var(--spark-text-muted)" }}>
                          <input
                            type="checkbox"
                            checked={allowSubagents()}
                            onChange={(e) => setAllowSubagents(e.currentTarget.checked)}
                            style={{ "accent-color": "var(--spark-text-primary)" }}
                          />
                          Allow subagents
                        </label>
                        <button type="button" onClick={() => void handleSupervise()} class="bb-btn bb-btn-sm">
                          Check stalls
                        </button>
                      </div>

                      <Show when={supervision()}>
                        {(rep) => (
                          <div class="bb-card mb-3 p-3 text-[12.5px]">
                            <div class="font-medium">
                              {rep().activeBots} active · {rep().alerts.length} alert(s)
                            </div>
                            <For each={rep().alerts}>
                              {(al) => (
                                <div class="mt-1.5" style={{ color: "var(--spark-warning-text)" }}>
                                  {al.summary}
                                </div>
                              )}
                            </For>
                          </div>
                        )}
                      </Show>

                      <div class="space-y-2.5">
                        <For
                          each={data().tasks}
                          fallback={
                            <div class="bb-card text-[12.5px]" style={{ color: "var(--spark-text-muted)" }}>
                              No tasks yet. Ask Boss Bot to plan something in chat.
                            </div>
                          }
                        >
                          {(task) => (
                            <div class="bb-card space-y-2 p-3">
                              <div class="flex items-start justify-between gap-2">
                                <span class="text-[13px] font-medium leading-snug">{task.title}</span>
                                <span class="bb-badge shrink-0 capitalize">{task.state}</span>
                              </div>
                              <div class="text-[12px] leading-relaxed" style={{ color: "var(--spark-text-muted)" }}>
                                {task.description}
                              </div>
                              <div class="flex flex-wrap items-center gap-1.5 pt-1">
                                <Show
                                  when={
                                    data().realAgents.length > 0 &&
                                    task.state !== "completed" &&
                                    task.state !== "cancelled"
                                  }
                                >
                                  <select
                                    value={assignBotPick()[task.id] ?? data().realAgents[0]?.id ?? ""}
                                    onChange={(e) =>
                                      setAssignBotPick((prev) => ({ ...prev, [task.id]: e.currentTarget.value }))
                                    }
                                    class="bb-select flex-1 text-[12px]"
                                    style={{ padding: "4px 6px" }}
                                  >
                                    <For each={data().realAgents}>
                                      {(a) => <option value={a.id}>{a.name}</option>}
                                    </For>
                                  </select>
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      const botId = assignBotPick()[task.id] ?? data().realAgents[0]?.id;
                                      const agent = data().realAgents.find((a) => a.id === botId);
                                      if (!botId || !agent) return;
                                      try {
                                        const res = await window.openbot.bossBot.delegateToAgent(
                                          {
                                            projectId: props.project.id,
                                            agentId: botId,
                                            taskId: task.id,
                                            text: `[Project: ${props.project.name}] Task: ${task.title}\n${task.description}`,
                                          },
                                          props.serverId,
                                        );
                                        if (
                                          res.accepted &&
                                          (task.state === "queued" || task.state === "paused" || task.state === "assigned")
                                        ) {
                                          if (task.state === "queued" || task.state === "paused") {
                                            const enrolled = data().bots.some((b) => b.agentId === botId);
                                            if (!enrolled) {
                                              await window.openbot.bossBot.enrollBot(
                                                {
                                                  projectId: props.project.id,
                                                  agentId: agent.id,
                                                  name: agent.name,
                                                  specialty: agent.description || "SPARK agent",
                                                  botType: task.requiredBotType,
                                                  createdBy: "user",
                                                  capabilities: task.requiredCapabilities,
                                                  tools: ["read", "edit", "command"],
                                                  modelId: agent.model || null,
                                                  maxCapacity: 4,
                                                },
                                                props.serverId,
                                              );
                                            }
                                            await window.openbot.bossBot.assignTask(
                                              {
                                                projectId: props.project.id,
                                                taskId: task.id,
                                                botId,
                                                override: true,
                                                reason: `Dispatched to ${agent.name}.`,
                                              },
                                              props.serverId,
                                            );
                                          }
                                          await window.openbot.bossBot.transitionTask(
                                            { projectId: props.project.id, taskId: task.id, nextState: "running" },
                                            props.serverId,
                                          );
                                        }
                                        flash(res.accepted ? `Dispatched to ${agent.name}.` : res.message);
                                        await refresh();
                                      } catch (err) {
                                        flash(err instanceof Error ? err.message : "Failed to dispatch.");
                                        await refresh();
                                      }
                                    }}
                                    class="bb-btn bb-btn-primary bb-btn-sm"
                                  >
                                    Dispatch
                                  </button>
                                </Show>
                                <Show when={task.state === "running" || task.state === "review"}>
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      try {
                                        const res = await window.openbot.bossBot.verifyTask(
                                          { projectId: props.project.id, taskId: task.id },
                                          props.serverId,
                                        );
                                        flash(res.summary);
                                        await refresh();
                                      } catch (err) {
                                        flash(err instanceof Error ? err.message : "Verification failed.");
                                      }
                                    }}
                                    class="bb-btn bb-btn-success bb-btn-sm"
                                  >
                                    Verify
                                  </button>
                                </Show>
                                <Show when={task.state !== "completed" && task.state !== "cancelled"}>
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      try {
                                        await window.openbot.bossBot.cancelTask(
                                          { projectId: props.project.id, taskId: task.id },
                                          props.serverId,
                                        );
                                        await refresh();
                                      } catch (err) {
                                        flash(err instanceof Error ? err.message : "Failed to cancel task.");
                                      }
                                    }}
                                    class="bb-btn bb-btn-ghost bb-btn-sm"
                                  >
                                    Cancel
                                  </button>
                                </Show>
                              </div>
                            </div>
                          )}
                        </For>
                      </div>
                    </Show>

                    {/* TEAM */}
                    <Show when={drawerTab() === "team"}>
                      <div class="mb-2 flex items-center justify-between">
                        <span class="text-[12px] font-medium" style={{ color: "var(--spark-text-muted)" }}>
                          Bots ({data().realAgents.length})
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowCreateBotModal(true)}
                          class="bb-btn bb-btn-ghost bb-btn-sm"
                        >
                          + New
                        </button>
                      </div>
                      <div class="bb-group mb-4">
                        <For
                          each={data().realAgents}
                          fallback={
                            <div class="bb-group-row text-[12.5px]" style={{ color: "var(--spark-text-muted)" }}>
                              No bots yet.
                            </div>
                          }
                        >
                          {(agent) => (
                            <div class="bb-group-row flex items-center justify-between gap-2">
                              <div class="min-w-0">
                                <div class="truncate text-[13px] font-medium">{agent.name}</div>
                                <div class="truncate text-[11.5px]" style={{ color: "var(--spark-text-muted)" }}>
                                  {agent.model}
                                </div>
                              </div>
                              <Show when={props.onOpenAgentChat}>
                                <button
                                  type="button"
                                  onClick={() => props.onOpenAgentChat?.(agent.id)}
                                  class="bb-btn bb-btn-sm"
                                >
                                  Open
                                </button>
                              </Show>
                            </div>
                          )}
                        </For>
                      </div>

                      <div class="mb-2 flex items-center justify-between">
                        <span class="text-[12px] font-medium" style={{ color: "var(--spark-text-muted)" }}>
                          Channels ({data().realChannels.length})
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowCreateChannelModal(true)}
                          class="bb-btn bb-btn-ghost bb-btn-sm"
                        >
                          + New
                        </button>
                      </div>
                      <div class="bb-group">
                        <For
                          each={data().realChannels}
                          fallback={
                            <div class="bb-group-row text-[12.5px]" style={{ color: "var(--spark-text-muted)" }}>
                              No channels yet.
                            </div>
                          }
                        >
                          {(ch) => (
                            <div class="bb-group-row flex items-center justify-between gap-2">
                              <div class="min-w-0">
                                <div class="truncate text-[13px] font-medium">#{ch.name}</div>
                                <div class="text-[11.5px]" style={{ color: "var(--spark-text-muted)" }}>
                                  {ch.memberCount} member(s)
                                </div>
                              </div>
                              <Show when={props.onOpenChannel}>
                                <button
                                  type="button"
                                  onClick={() => props.onOpenChannel?.(ch.id)}
                                  class="bb-btn bb-btn-sm"
                                >
                                  Open
                                </button>
                              </Show>
                            </div>
                          )}
                        </For>
                      </div>
                    </Show>

                    {/* FILES */}
                    <Show when={drawerTab() === "files"}>
                      <div class="mb-2 flex items-center justify-between">
                        <span class="text-[12px] font-medium" style={{ color: "var(--spark-text-muted)" }}>
                          Folders ({props.project.folders.length})
                        </span>
                        <button type="button" onClick={() => void handleAddFolder()} class="bb-btn bb-btn-ghost bb-btn-sm">
                          + Add
                        </button>
                      </div>
                      <div class="bb-group">
                        <For
                          each={props.project.folders}
                          fallback={
                            <div class="bb-group-row text-[12.5px]" style={{ color: "var(--spark-text-muted)" }}>
                              No folders attached.
                            </div>
                          }
                        >
                          {(folder) => (
                            <div class="bb-group-row space-y-2">
                              <div class="min-w-0">
                                <div class="flex items-center gap-1.5">
                                  <span class="truncate text-[13px] font-medium">{folder.name}</span>
                                  <Show when={folder.isPrimary}>
                                    <span class="bb-badge">Primary</span>
                                  </Show>
                                </div>
                                <div class="truncate text-[11.5px]" style={{ color: "var(--spark-text-muted)" }}>
                                  {folder.path}
                                </div>
                              </div>
                              <div class="flex flex-wrap gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => void sendText("What's in this folder?")}
                                  class="bb-btn bb-btn-sm"
                                >
                                  Inspect
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    try {
                                      const nextMode = folder.accessMode === "read-write" ? "read-only" : "read-write";
                                      const updated = await window.openbot.projects.setFolderAccessMode({
                                        projectId: props.project.id,
                                        path: folder.path,
                                        accessMode: nextMode,
                                      });
                                      props.onProjectUpdated?.(updated);
                                    } catch (err) {
                                      flash(err instanceof Error ? err.message : "Could not update folder mode.");
                                    }
                                  }}
                                  class="bb-btn bb-btn-ghost bb-btn-sm"
                                >
                                  {folder.accessMode === "read-write" ? "Read-only" : "Read-write"}
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    try {
                                      const updated = await window.openbot.projects.removeFolder({
                                        projectId: props.project.id,
                                        path: folder.path,
                                      });
                                      props.onProjectUpdated?.(updated);
                                    } catch (err) {
                                      flash(err instanceof Error ? err.message : "Could not remove folder.");
                                    }
                                  }}
                                  class="bb-btn bb-btn-ghost bb-btn-sm"
                                >
                                  Remove
                                </button>
                              </div>
                            </div>
                          )}
                        </For>
                      </div>
                    </Show>

                    {/* MORE (Permissions, History, Memory, Comm Check, Safety) */}
                    <Show when={drawerTab() === "more"}>
                      <div class="space-y-4">
                        <div>
                          <div class="mb-2 text-[12px] font-medium" style={{ color: "var(--spark-text-muted)" }}>
                            Boss Bot Permissions
                          </div>
                          <LocalPermissionsPicker
                            value={data().config.permissionPreset}
                            onChange={(preset) => void handleUpdatePreset(preset)}
                            compact
                          />
                        </div>

                        <div class="bb-card space-y-2.5 p-3">
                          <div class="text-[12.5px] font-semibold">Limits</div>
                          <div class="grid grid-cols-2 gap-2 text-[12px]">
                            {(
                              [
                                ["maxConcurrentAgents", "Agents"],
                                ["maxConcurrentTasks", "Tasks"],
                                ["maxSubagentsPerBot", "Subagents"],
                                ["taskTimeoutMinutes", "Timeout (m)"],
                                ["stallDetectionMinutes", "Stall (m)"],
                                ["maxAutoRetries", "Retries"],
                                ["maxParallelWorktrees", "Worktrees"],
                              ] as const
                            ).map(([key, label]) => (
                              <label class="flex flex-col gap-1">
                                <span style={{ color: "var(--spark-text-muted)" }}>{label}</span>
                                <input
                                  type="number"
                                  value={String(data().config.limits[key])}
                                  onChange={(e) => {
                                    const v = Number(e.currentTarget.value);
                                    if (Number.isFinite(v)) void handleLimitUpdate(key, v);
                                  }}
                                  class="bb-input"
                                  style={{ padding: "4px 8px", "font-size": "12px" }}
                                />
                              </label>
                            ))}
                          </div>
                        </div>

                        <div class="bb-card space-y-2 p-3">
                          <div class="text-[12.5px] font-semibold">Execution history</div>
                          <For each={data().runs.slice(0, 6)} fallback={<div class="text-[12px]" style={{ color: "var(--spark-text-muted)" }}>No runs yet.</div>}>
                            {(run) => (
                              <div class="bb-inset text-[12px]">
                                <div class="flex items-center justify-between gap-2">
                                  <span class="truncate font-medium">{run.objective}</span>
                                  <span class="bb-badge capitalize">{run.status}</span>
                                </div>
                                <Show when={run.provenance}>
                                  <div class="mt-1 text-[11px]" style={{ color: "var(--spark-text-muted)" }}>
                                    {run.provenance}
                                  </div>
                                </Show>
                              </div>
                            )}
                          </For>
                        </div>

                        <div class="bb-card space-y-2 p-3">
                          <div class="text-[12.5px] font-semibold">Dialogue conflict check</div>
                          <textarea
                            rows={2}
                            value={commText()}
                            onInput={(e) => setCommText(e.currentTarget.value)}
                            placeholder="Sender: message"
                            class="bb-textarea text-[12px]"
                          />
                          <button type="button" onClick={() => void handleAnalyzeComm()} class="bb-btn bb-btn-sm">
                            Analyze
                          </button>
                          <For each={data().insights.slice(0, 4)}>
                            {(ins) => (
                              <div class="bb-inset text-[12px]">
                                <div class="font-medium">{ins.title}</div>
                                <div style={{ color: "var(--spark-text-muted)" }}>{ins.summary}</div>
                              </div>
                            )}
                          </For>
                        </div>

                        <div class="bb-card space-y-2 p-3">
                          <div class="text-[12.5px] font-semibold">Project memory</div>
                          <div class="flex gap-1.5">
                            <select
                              value={memKind()}
                              onChange={(e) => setMemKind(e.currentTarget.value as BossBotMemoryKind)}
                              class="bb-select text-[11.5px]"
                              style={{ padding: "4px 6px" }}
                            >
                              <option value="objective">objective</option>
                              <option value="architecture">architecture</option>
                              <option value="failure">failure</option>
                              <option value="capability">capability</option>
                              <option value="issue">issue</option>
                              <option value="history">history</option>
                            </select>
                            <input
                              type="text"
                              value={memTitle()}
                              onInput={(e) => setMemTitle(e.currentTarget.value)}
                              placeholder="Title"
                              class="bb-input flex-1 text-[12px]"
                              style={{ padding: "4px 8px" }}
                            />
                          </div>
                          <div class="flex gap-1.5">
                            <input
                              type="text"
                              value={memContent()}
                              onInput={(e) => setMemContent(e.currentTarget.value)}
                              placeholder="Note"
                              class="bb-input flex-1 text-[12px]"
                              style={{ padding: "4px 8px" }}
                            />
                            <button
                              type="button"
                              onClick={async () => {
                                if (!memTitle().trim() || !memContent().trim()) return;
                                try {
                                  await window.openbot.bossBot.addMemory(
                                    {
                                      projectId: props.project.id,
                                      kind: memKind(),
                                      title: memTitle().trim(),
                                      content: memContent().trim(),
                                    },
                                    props.serverId,
                                  );
                                  setMemTitle("");
                                  setMemContent("");
                                  await refresh();
                                } catch (err) {
                                  flash(err instanceof Error ? err.message : "Failed to save memory note.");
                                }
                              }}
                              class="bb-btn bb-btn-sm"
                            >
                              Save
                            </button>
                          </div>
                          <For each={data().memory.slice(0, 6)}>
                            {(m) => (
                              <div class="bb-inset text-[12px]">
                                <span class="font-medium">{m.title}:</span>{" "}
                                <span style={{ color: "var(--spark-text-muted)" }}>{m.content}</span>
                              </div>
                            )}
                          </For>
                        </div>

                        <div class="bb-card space-y-2 p-3">
                          <div class="flex items-center justify-between">
                            <span class="text-[12.5px] font-semibold">Cross-project lessons</span>
                            <input
                              type="checkbox"
                              checked={data().config.allowCrossProjectLearning}
                              onChange={async (e) => {
                                try {
                                  await window.openbot.bossBot.updateConfig(
                                    {
                                      projectId: props.project.id,
                                      allowCrossProjectLearning: e.currentTarget.checked,
                                    },
                                    props.serverId,
                                  );
                                  await refresh();
                                } catch (err) {
                                  flash(err instanceof Error ? err.message : "Failed to update setting.");
                                }
                              }}
                              style={{ "accent-color": "var(--spark-text-primary)" }}
                            />
                          </div>
                          <Show when={data().config.allowCrossProjectLearning}>
                            <input
                              type="text"
                              value={lessonTitle()}
                              onInput={(e) => setLessonTitle(e.currentTarget.value)}
                              placeholder="Title"
                              class="bb-input w-full text-[12px]"
                              style={{ padding: "4px 8px" }}
                            />
                            <div class="flex gap-1.5">
                              <input
                                type="text"
                                value={lessonBody()}
                                onInput={(e) => setLessonBody(e.currentTarget.value)}
                                placeholder="Lesson"
                                class="bb-input flex-1 text-[12px]"
                                style={{ padding: "4px 8px" }}
                              />
                              <button
                                type="button"
                                onClick={async () => {
                                  if (!lessonTitle().trim() || !lessonBody().trim()) return;
                                  try {
                                    await window.openbot.bossBot.exportLesson(
                                      {
                                        projectId: props.project.id,
                                        sourceCategory: "coding",
                                        title: lessonTitle().trim(),
                                        lesson: lessonBody().trim(),
                                      },
                                      props.serverId,
                                    );
                                    setLessonTitle("");
                                    setLessonBody("");
                                    await refresh();
                                  } catch (err) {
                                    flash(err instanceof Error ? err.message : "Failed to export lesson.");
                                  }
                                }}
                                class="bb-btn bb-btn-sm"
                              >
                                Export
                              </button>
                            </div>
                          </Show>
                        </div>

                        <div class="bb-card space-y-1.5 p-3">
                          <div class="text-[12.5px] font-semibold">Safety policy</div>
                          <For each={data().safetyMatrix}>
                            {(rule) => (
                              <div class="flex items-center justify-between gap-2 py-0.5 text-[12px]">
                                <span style={{ color: "var(--spark-text-secondary)" }}>{rule.label}</span>
                                <span class="bb-badge capitalize">{rule.requirement.replace("_", " ")}</span>
                              </div>
                            )}
                          </For>
                        </div>
                      </div>
                    </Show>
                  </>
                )}
              </Show>
            </div>
          </aside>
        </Show>
      </div>

      {/* CREATE REAL BOT MODAL */}
      <Dialog.Root open={showCreateBotModal()} onOpenChange={setShowCreateBotModal}>
        <Dialog.Portal>
          <Dialog.Overlay class="fixed inset-0 z-[1100] bg-black/65 backdrop-blur-sm" />
          <Dialog.Content class="bb-modal fixed left-1/2 top-1/2 z-[1101] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 p-5">
            <Dialog.Title id="bb-create-bot-title" class="text-[16px] font-semibold">
              New bot in {props.project.name}
            </Dialog.Title>
            <div class="mt-4 space-y-3">
              <label class="block space-y-1.5">
                <span class="text-[12.5px]" style={{ color: "var(--spark-text-muted)" }}>Name</span>
                <input
                  type="text"
                  value={newBotName()}
                  onInput={(e) => setNewBotName(e.currentTarget.value)}
                  placeholder="e.g. Frontend Dev"
                  class="bb-input w-full"
                />
              </label>
              <label class="block space-y-1.5">
                <span class="text-[12.5px]" style={{ color: "var(--spark-text-muted)" }}>Type</span>
                <select
                  value={newBotType()}
                  onChange={(e) => setNewBotType(e.currentTarget.value as BossBotManagedBotType)}
                  class="bb-select w-full"
                >
                  <For each={BOSS_BOT_MANAGED_BOT_TYPES}>
                    {(t) => <option value={t}>{t}</option>}
                  </For>
                </select>
              </label>
              <label class="block space-y-1.5">
                <span class="text-[12.5px]" style={{ color: "var(--spark-text-muted)" }}>Role</span>
                <textarea
                  rows={3}
                  value={newBotDesc()}
                  onInput={(e) => setNewBotDesc(e.currentTarget.value)}
                  placeholder="What should this bot handle?"
                  class="bb-textarea"
                />
              </label>
            </div>
            <div class="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setShowCreateBotModal(false)} class="bb-btn bb-btn-pill">
                Cancel
              </button>
              <button
                type="button"
                disabled={creatingBot() || !newBotName().trim()}
                onClick={() => void handleCreateRealBot()}
                class="bb-btn bb-btn-primary bb-btn-pill"
              >
                {creatingBot() ? "Creating…" : "Create"}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* CREATE REAL CHANNEL MODAL */}
      <Dialog.Root open={showCreateChannelModal()} onOpenChange={setShowCreateChannelModal}>
        <Dialog.Portal>
          <Dialog.Overlay class="fixed inset-0 z-[1100] bg-black/65 backdrop-blur-sm" />
          <Dialog.Content class="bb-modal fixed left-1/2 top-1/2 z-[1101] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 p-5">
            <Dialog.Title id="bb-create-channel-title" class="text-[16px] font-semibold">
              New channel in {props.project.name}
            </Dialog.Title>
            <div class="mt-4 space-y-3">
              <label class="block space-y-1.5">
                <span class="text-[12.5px]" style={{ color: "var(--spark-text-muted)" }}>Name</span>
                <input
                  type="text"
                  value={newChannelName()}
                  onInput={(e) => setNewChannelName(e.currentTarget.value)}
                  placeholder="e.g. backend-team"
                  class="bb-input w-full"
                />
              </label>
              <label class="block space-y-1.5">
                <span class="text-[12.5px]" style={{ color: "var(--spark-text-muted)" }}>Instructions</span>
                <textarea
                  rows={2}
                  value={newChannelDesc()}
                  onInput={(e) => setNewChannelDesc(e.currentTarget.value)}
                  placeholder="Optional"
                  class="bb-textarea"
                />
              </label>
              <Show when={(snap()?.realAgents.length ?? 0) > 0}>
                <div class="space-y-1.5">
                  <div class="text-[12.5px]" style={{ color: "var(--spark-text-muted)" }}>Members</div>
                  <div class="flex flex-wrap gap-1.5">
                    <For each={snap()?.realAgents ?? []}>
                      {(agent) => {
                        const checked = () => selectedMemberIds().includes(agent.id);
                        return (
                          <button
                            type="button"
                            data-active={checked() ? "true" : "false"}
                            onClick={() =>
                              setSelectedMemberIds((prev) =>
                                prev.includes(agent.id) ? prev.filter((id) => id !== agent.id) : [...prev, agent.id],
                              )
                            }
                            class="bb-chip"
                            style={{ padding: "4px 10px", "font-size": "12px" }}
                          >
                            {checked() ? "✓ " : "+ "}
                            {agent.name}
                          </button>
                        );
                      }}
                    </For>
                  </div>
                </div>
              </Show>
            </div>
            <div class="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setShowCreateChannelModal(false)} class="bb-btn bb-btn-pill">
                Cancel
              </button>
              <button
                type="button"
                disabled={creatingChannel() || !newChannelName().trim()}
                onClick={() => void handleCreateRealChannel()}
                class="bb-btn bb-btn-primary bb-btn-pill"
              >
                {creatingChannel() ? "Creating…" : "Create"}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
