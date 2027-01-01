import {
  BOSS_BOT_MANAGED_BOT_TYPES,
  type BossBotChatAttachment,
  type BossBotChatMessage,
  type BossBotDashboardSnapshot,
  type BossBotManagedBotType,
  type BossBotMemoryKind,
  type BossBotSupervisionReport,
  type BossBotTaskState,
} from "@spark/contracts/ipc-boss-bot";
import type { ProjectGuardrailPreset, ProjectSummary } from "@spark/contracts/ipc-projects";
import { createEffect, createMemo, createSignal, For, onCleanup, Show } from "solid-js";
import { LocalPermissionsPicker } from "../projects/LocalPermissionsPicker";
import { BossBotAvatar } from "./BossBotAvatar";
import "./boss-bot.css";

type BossBotMode = "chat" | "dashboard";
type BossBotTab = "overview" | "fleet" | "folders" | "tasks" | "history" | "permissions";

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

const STATE_STYLES: Record<BossBotTaskState, string> = {
  queued: "bg-slate-400/15 text-slate-200 ring-1 ring-slate-400/25",
  assigned: "bg-sky-400/15 text-sky-200 ring-1 ring-sky-400/25",
  running: "bg-purple-500/20 text-purple-100 ring-1 ring-purple-400/35",
  review: "bg-amber-400/15 text-amber-200 ring-1 ring-amber-400/30",
  completed: "bg-emerald-500/15 text-emerald-200 ring-1 ring-emerald-400/30",
  paused: "bg-yellow-500/15 text-yellow-200 ring-1 ring-yellow-400/25",
  retrying: "bg-orange-500/15 text-orange-200 ring-1 ring-orange-400/30",
  failed: "bg-rose-500/15 text-rose-200 ring-1 ring-rose-400/30",
  cancelled: "bg-zinc-500/20 text-zinc-300 ring-1 ring-zinc-500/25",
};

const SAFETY_BADGE: Record<string, string> = {
  automatic: "bg-emerald-500/15 text-emerald-200 ring-1 ring-emerald-400/25",
  configurable: "bg-sky-500/15 text-sky-200 ring-1 ring-sky-400/25",
  approval_required: "bg-amber-500/20 text-amber-200 ring-1 ring-amber-400/30",
  denied: "bg-rose-500/20 text-rose-200 ring-1 ring-rose-400/30",
};

const STARTER_PROMPTS = [
  "What's in this folder?",
  "Show my bots",
  "Run X-Ray",
  "Project status",
];

function renderRichLine(line: string) {
  // Simple safe inline renderer for **bold** and `code` (no innerHTML / XSS).
  const parts = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return (
    <For each={parts}>
      {(part) => {
        if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
          return <strong class="font-semibold text-white">{part.slice(2, -2)}</strong>;
        }
        if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
          return (
            <code class="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[11.5px] text-purple-100">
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
    <div class="space-y-1 text-[13px] leading-relaxed text-[#eae6f3]">
      <For each={lines()}>
        {(line) => {
          const trimmed = line.trim();
          if (!trimmed) return <div class="h-1" />;
          if (trimmed.startsWith("- ")) {
            return (
              <div class="flex items-start gap-2 pl-1">
                <span class="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-purple-300/75" />
                <span class="min-w-0 flex-1">{renderRichLine(trimmed.slice(2))}</span>
              </div>
            );
          }
          if (trimmed.startsWith("> ")) {
            return (
              <div class="border-l-2 border-purple-400/60 pl-2.5 text-purple-100/85">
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
  const [mode, setMode] = createSignal<BossBotMode>("chat");
  const [tab, setTab] = createSignal<BossBotTab>("overview");
  const [snap, setSnap] = createSignal<BossBotDashboardSnapshot | null>(null);
  const [sending, setSending] = createSignal(false);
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

  // Communication Intelligence input
  const [commText, setCommText] = createSignal("");

  // Memory & opt-in cross-project lesson inputs
  const [memKind, setMemKind] = createSignal<BossBotMemoryKind>("architecture");
  const [memTitle, setMemTitle] = createSignal("");
  const [memContent, setMemContent] = createSignal("");
  const [lessonTitle, setLessonTitle] = createSignal("");
  const [lessonBody, setLessonBody] = createSignal("");

  let threadRef: HTMLDivElement | undefined;
  let quickMenuRef: HTMLDivElement | undefined;
  let noticeTimer: number | undefined;
  let refreshSeq = 0;

  onCleanup(() => {
    if (noticeTimer !== undefined) window.clearTimeout(noticeTimer);
  });

  createEffect(
    () => quickMenuOpen(),
    (open) => {
      if (!open) return;
      const handlePointerDown = (event: MouseEvent) => {
        if (quickMenuRef && event.target instanceof Node && !quickMenuRef.contains(event.target)) {
          setQuickMenuOpen(false);
        }
      };
      const handleKeyDown = (event: KeyboardEvent) => {
        if (event.key === "Escape") setQuickMenuOpen(false);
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
      setSupervision(null);
      setConfirmClearChat(false);
      setQuickMenuOpen(false);
      setSnap(null);
      void refresh(projectId).then(() => scrollToBottom());
    },
  );

  const sendText = async (overrideText?: string) => {
    const text = (overrideText ?? draft()).trim();
    if (!text || sending()) return;
    if (!overrideText) setDraft("");
    setQuickMenuOpen(false);
    setSending(true);
    try {
      await window.openbot.bossBot.sendMessage(
        {
          projectId: props.project.id,
          text,
          allowSubagents: allowSubagents(),
        },
        props.serverId,
      );
      await refresh();
      scrollToBottom();
    } catch (err) {
      if (!overrideText && !draft().trim()) setDraft(text);
      flash(err instanceof Error ? err.message : "Failed to send message.");
    } finally {
      setSending(false);
    }
  };

  const handleAddFolder = async () => {
    setQuickMenuOpen(false);
    try {
      const picked = await window.openbot.projects.pickFolders();
      if (picked.cancelled || picked.inspections.length === 0) return;
      let latest = props.project;
      for (const item of picked.inspections) {
        latest = await window.openbot.projects.addFolder({ projectId: props.project.id, path: item.path });
      }
      props.onProjectUpdated?.(latest);
      await refresh();
      flash(`Added ${picked.inspections.length} folder(s) to ${props.project.name}.`);
    } catch (err) {
      flash(err instanceof Error ? err.message : "Could not add folder.");
    }
  };

  const handleCreateRealBot = async () => {
    const name = newBotName().trim();
    if (!name || creatingBot()) return;
    setCreatingBot(true);
    try {
      const created = await window.openbot.bossBot.createRealAgent({
        projectId: props.project.id,
        name,
        description: newBotDesc().trim() || `${name} specialist bot for ${props.project.name}.`,
        botType: newBotType(),
      });
      setNewBotName("");
      setNewBotDesc("");
      setShowCreateBotModal(false);
      await refresh();
      flash(`Created SPARK bot "${created.name}" — live in your sidebar!`);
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
      const created = await window.openbot.bossBot.createRealChannel({
        projectId: props.project.id,
        name,
        title: name,
        instructions: newChannelDesc().trim() || `Project channel for ${props.project.name}.`,
        memberAgentIds: selectedMemberIds(),
      });
      setNewChannelName("");
      setNewChannelDesc("");
      setSelectedMemberIds([]);
      setShowCreateChannelModal(false);
      await refresh();
      flash(`Created channel #${created.name}!`);
    } catch (err) {
      flash(err instanceof Error ? err.message : "Failed to create channel.");
    } finally {
      setCreatingChannel(false);
    }
  };

  const handleResolveApproval = async (approvalId: string, decision: "approved" | "rejected") => {
    try {
      await window.openbot.bossBot.resolveApproval(
        {
          projectId: props.project.id,
          approvalId,
          decision,
        },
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
    try {
      if (snap()?.config.status === "paused") {
        await window.openbot.bossBot.resumeTeam({ projectId: props.project.id });
        flash("Orchestration resumed.");
      } else {
        await window.openbot.bossBot.pauseTeam({ projectId: props.project.id });
        flash("Team paused.");
      }
      await refresh();
    } catch (err) {
      flash(err instanceof Error ? err.message : "Failed to update team state.");
    }
  };

  const handleSupervise = async () => {
    try {
      const report = await window.openbot.bossBot.superviseTick({ projectId: props.project.id });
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
      setMode("dashboard");
      setTab("tasks");
    } else if (att.kind === "folder") {
      setMode("dashboard");
      setTab("folders");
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
      const insights = await window.openbot.bossBot.analyzeMessages({ projectId: props.project.id, messages });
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
      flash(`Boss Bot preset updated to ${preset} (Project default unchanged).`);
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

  return (
    <div class="bb-shell">
      {/* Concept Purple Aurora Header Banner */}
      <header class={["bb-banner flex flex-wrap items-center justify-between gap-3 px-5 py-3.5", props.dockInset ? "bb-dock-inset" : ""].join(" ")}>
        <div class="relative z-10 flex min-w-0 items-center gap-3.5">
          <BossBotAvatar size={46} glow />
          <div class="min-w-0">
            <div class="flex flex-wrap items-center gap-2">
              <h1 class="text-[17px] font-bold tracking-tight text-white">Boss Bot</h1>
              <span class="rounded-full bg-purple-400/25 px-2 py-0.5 text-[10.5px] font-semibold text-purple-100 ring-1 ring-purple-300/40">
                ★ Master
              </span>
              <button
                type="button"
                onClick={props.onBackToProject}
                class="bb-btn rounded-full bg-white/10 px-2.5 py-0.5 text-[10.5px] font-medium text-white/85 hover:bg-white/18 hover:text-white"
                title="Open Project Workspace tabs"
              >
                {props.project.name}
              </button>
              <Show when={pendingApprovals().length > 0}>
                <span class="rounded-full bg-amber-400/25 px-2 py-0.5 text-[10px] font-semibold text-amber-200 ring-1 ring-amber-300/35">
                  {pendingApprovals().length} approval
                </span>
              </Show>
            </div>
            <p class="mt-0.5 truncate text-[12px] text-purple-100/75">
              Manage, plan and take control of your SPARK agents.
            </p>
          </div>
        </div>

        <div class="relative z-10 flex shrink-0 items-center gap-2">
          <Show when={mode() === "dashboard"}>
            <button
              type="button"
              onClick={() => void handlePauseToggle()}
              class={[
                "bb-btn rounded-full px-3 py-1.5 text-[12px] font-semibold",
                snap()?.config.status === "paused"
                  ? "bg-emerald-500/20 text-emerald-200 ring-1 ring-emerald-400/35 hover:bg-emerald-500/30"
                  : "bg-amber-500/18 text-amber-200 ring-1 ring-amber-400/30 hover:bg-amber-500/28",
              ].join(" ")}
            >
              {snap()?.config.status === "paused" ? "Resume Team" : "Pause Team"}
            </button>
          </Show>
          <button
            type="button"
            onClick={() => setMode((m) => (m === "chat" ? "dashboard" : "chat"))}
            class="bb-btn flex items-center gap-1.5 rounded-full border border-purple-200/35 bg-white/10 px-3.5 py-1.5 text-[12px] font-semibold text-white backdrop-blur-sm hover:border-purple-200/60 hover:bg-purple-500/30"
          >
            <Show
              when={mode() === "chat"}
              fallback={<span>← Back to Chat</span>}
            >
              <svg
                viewBox="0 0 16 16"
                class="h-3.5 w-3.5"
                fill="none"
                stroke="currentColor"
                stroke-width="1.6"
                aria-hidden="true"
              >
                <path d="M3 13V8M8 13V3M13 13V6" stroke-linecap="round" />
              </svg>
              <span>View Dashboard →</span>
            </Show>
          </button>
        </div>
      </header>

      {/* Toast Notice */}
      <Show when={notice()}>
        <div class="pointer-events-none fixed right-6 top-16 z-50 bb-pop-enter">
          <div class="rounded-xl border border-purple-400/35 bg-[#1b152c]/95 px-3.5 py-2 text-[12px] font-medium text-purple-50 shadow-2xl backdrop-blur">
            {notice()}
          </div>
        </div>
      </Show>

      {/* ═══════════════════ CHAT VIEW (DEFAULT, CONCEPT-FAITHFUL) ═══════════════════ */}
      <Show when={mode() === "chat"}>
        <div class={["bb-view-enter flex min-h-0 flex-1 flex-col", props.dockInset ? "bb-dock-inset" : ""].join(" ")}>
          <div ref={threadRef} class="bb-scroll min-h-0 flex-1 overflow-y-auto px-5 py-5">
            <div class="mx-auto flex w-full max-w-[820px] flex-col gap-4">
              {/* Empty Welcome State */}
              <Show when={(snap()?.messages.length ?? 0) === 0}>
                <div class="bb-msg-enter my-6 rounded-2xl border border-purple-500/20 bg-[#13101d]/85 p-6 text-center shadow-[0_12px_40px_rgba(0,0,0,0.35)]">
                  <div class="mx-auto mb-3 flex w-fit">
                    <BossBotAvatar size={56} glow />
                  </div>
                  <h2 class="text-[16px] font-semibold text-white">
                    Boss Bot is ready for <span class="text-purple-300">{props.project.name}</span>
                  </h2>
                  <p class="mx-auto mt-1.5 max-w-[460px] text-[12.5px] leading-relaxed text-[#a8a1bd]">
                    Inspect real project folders, create SPARK bots and channels, delegate tasks to your agents, run
                    X-Ray/verification, or enforce safety approvals. Normal bots in the sidebar always work standalone.
                  </p>
                  <div class="mt-5 flex flex-wrap items-center justify-center gap-2">
                    <For each={STARTER_PROMPTS}>
                      {(prompt) => (
                        <button
                          type="button"
                          onClick={() => void sendText(prompt)}
                          class="bb-chip rounded-full border border-purple-400/25 bg-purple-500/10 px-3.5 py-1.5 text-[12px] font-medium text-purple-100 hover:border-purple-300/50 hover:bg-purple-500/22"
                        >
                          {prompt}
                        </button>
                      )}
                    </For>
                  </div>
                  <div class="mt-4 flex flex-wrap items-center justify-center gap-2 border-t border-white/8 pt-4 text-[11.5px]">
                    <button
                      type="button"
                      onClick={() => setShowCreateBotModal(true)}
                      class="bb-btn rounded-lg bg-white/8 px-3 py-1.5 text-white hover:bg-white/14"
                    >
                      + Create Real Bot
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowCreateChannelModal(true)}
                      class="bb-btn rounded-lg bg-white/8 px-3 py-1.5 text-white hover:bg-white/14"
                    >
                      + Create Channel
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleAddFolder()}
                      class="bb-btn rounded-lg bg-white/8 px-3 py-1.5 text-white hover:bg-white/14"
                    >
                      + Add Folder
                    </button>
                  </div>
                </div>
              </Show>

              {/* Persisted Conversation Stream */}
              <For each={snap()?.messages ?? []}>
                {(msg) => {
                  const linkedApproval = () => (msg.approvalId ? approvalsById().get(msg.approvalId) : undefined);
                  const isOpen = () => Boolean(expandedSteps()[msg.id]);
                  return (
                    <Show
                      when={msg.role === "boss"}
                      fallback={
                        <div class="bb-msg-enter flex justify-end">
                          <div class="max-w-[78%] rounded-2xl rounded-tr-sm border border-purple-400/25 bg-purple-600/22 px-4 py-2.5 text-[13px] leading-relaxed text-white shadow-sm">
                            {msg.text}
                          </div>
                        </div>
                      }
                    >
                      <div class="bb-msg-enter flex flex-col gap-2">
                        {/* Step summary pill matching concept image */}
                        <Show when={msg.steps.length > 0}>
                          <div>
                            <button
                              type="button"
                              onClick={() => toggleSteps(msg.id)}
                              class="bb-btn inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11.5px] font-medium text-[#a39bb8] hover:bg-white/6 hover:text-white"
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
                              <div class="bb-pop-enter mt-1.5 space-y-1 rounded-xl border border-white/8 bg-[#120f1c] p-2.5">
                                <For each={msg.steps}>
                                  {(step) => (
                                    <div class="flex items-center justify-between gap-2 text-[11.5px]">
                                      <div class="flex min-w-0 items-center gap-2">
                                        <span
                                          class={[
                                            "h-1.5 w-1.5 shrink-0 rounded-full",
                                            step.status === "done"
                                              ? "bg-emerald-400"
                                              : step.status === "blocked"
                                                ? "bg-amber-400"
                                                : "bg-rose-400",
                                          ].join(" ")}
                                        />
                                        <span class="truncate font-medium text-white">{step.label}</span>
                                        <span class="truncate text-[#9c94b3]">{step.detail}</span>
                                      </div>
                                      <Show when={step.durationMs !== undefined}>
                                        <span class="shrink-0 font-mono text-[10.5px] text-[#8d84a6]">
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

                        {/* Boss Bot Reply Card */}
                        <div class="rounded-2xl rounded-tl-sm border border-white/10 bg-[#14111d] px-4 py-3.5 shadow-[0_6px_24px_rgba(0,0,0,0.28)]">
                          <FormattedMessage text={msg.text} />

                          {/* Clickable real entity chips */}
                          <Show when={msg.attachments.length > 0}>
                            <div class="mt-3 flex flex-wrap gap-1.5">
                              <For each={msg.attachments}>
                                {(att) => (
                                  <button
                                    type="button"
                                    onClick={() => handleAttachmentClick(att)}
                                    class="bb-chip inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.06] px-2.5 py-1 text-[11px] font-medium text-[#e9e4f5] hover:border-purple-400/45 hover:bg-purple-500/18"
                                    title={att.ref}
                                  >
                                    <span class="text-[10px] uppercase tracking-wider text-purple-300/85">
                                      {att.kind}
                                    </span>
                                    <span class="max-w-[180px] truncate">{att.label}</span>
                                  </button>
                                )}
                              </For>
                            </div>
                          </Show>
                        </div>

                        {/* Inline Approval Card matching concept image */}
                        <Show when={linkedApproval()}>
                          {(apr) => (
                            <div class="rounded-2xl border border-white/12 bg-[#16141f] p-4 shadow-lg">
                              <div class="flex flex-wrap items-start justify-between gap-3">
                                <div class="min-w-0">
                                  <div class="text-[13.5px] font-semibold text-white">{apr().title}</div>
                                  <div class="mt-1 rounded-xl border border-white/8 bg-[#0e0c15] px-3 py-2 text-[12px] text-[#d5cfe4]">
                                    {apr().summary}
                                  </div>
                                  <div class="mt-2 text-[11px] text-amber-200/85">{apr().rationale}</div>
                                </div>
                                <Show
                                  when={apr().status === "pending"}
                                  fallback={
                                    <span
                                      class={[
                                        "rounded-full px-2.5 py-1 text-[11px] font-semibold capitalize",
                                        apr().status === "approved"
                                          ? "bg-emerald-500/20 text-emerald-200"
                                          : "bg-rose-500/20 text-rose-200",
                                      ].join(" ")}
                                    >
                                      {apr().status}
                                    </span>
                                  }
                                >
                                  <div class="flex shrink-0 items-center gap-2">
                                    <button
                                      type="button"
                                      onClick={() => void handleResolveApproval(apr().id, "rejected")}
                                      class="bb-btn rounded-lg bg-white/8 px-3 py-1.5 text-[12px] font-medium text-[#d5cfe4] hover:bg-rose-500/20 hover:text-rose-200"
                                    >
                                      Reject
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => void handleResolveApproval(apr().id, "approved")}
                                      class="bb-btn rounded-lg bg-emerald-600 px-3.5 py-1.5 text-[12px] font-semibold text-white hover:bg-emerald-500"
                                    >
                                      Approve
                                    </button>
                                  </div>
                                </Show>
                              </div>
                            </div>
                          )}
                        </Show>
                      </div>
                    </Show>
                  );
                }}
              </For>

              {/* Thinking shimmer while executing */}
              <Show when={sending()}>
                <div class="bb-msg-enter flex items-center gap-2.5 rounded-2xl border border-purple-500/25 bg-[#14111d] px-4 py-3">
                  <span class="bb-shimmer h-2 w-24 rounded-full" />
                  <span class="text-[12px] text-purple-200/80">Working in {props.project.name}…</span>
                </div>
              </Show>
            </div>
          </div>

          {/* Concept-Faithful Bottom Composer */}
          <div class="relative border-t border-white/8 bg-[#0e0c14]/95 px-5 py-3 backdrop-blur-md">
            <div ref={quickMenuRef} class="relative mx-auto w-full max-w-[820px]">
              {/* '+' Quick Actions Menu */}
              <Show when={quickMenuOpen()}>
                <div class="bb-pop-enter absolute bottom-full left-0 z-30 mb-2 w-56 overflow-hidden rounded-xl border border-purple-400/25 bg-[#171324] p-1.5 shadow-2xl">
                  <button
                    type="button"
                    onClick={() => {
                      setQuickMenuOpen(false);
                      setShowCreateBotModal(true);
                    }}
                    class="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[12.5px] text-white hover:bg-purple-500/20"
                  >
                    <span class="text-purple-300">+</span> Create Real Bot
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setQuickMenuOpen(false);
                      setShowCreateChannelModal(true);
                    }}
                    class="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[12.5px] text-white hover:bg-purple-500/20"
                  >
                    <span class="text-purple-300">#</span> Create Real Channel
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleAddFolder()}
                    class="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[12.5px] text-white hover:bg-purple-500/20"
                  >
                    <span class="text-purple-300">📁</span> Add Project Folder
                  </button>
                  <div class="my-1 border-t border-white/8" />
                  <button
                    type="button"
                    onClick={() => void sendText("Run X-Ray")}
                    class="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[12.5px] text-purple-100 hover:bg-purple-500/20"
                  >
                    <span>◎</span> Run X-Ray Scan
                  </button>
                  <button
                    type="button"
                    onClick={() => void sendText("Run verification")}
                    class="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[12.5px] text-purple-100 hover:bg-purple-500/20"
                  >
                    <span>✓</span> Run Verification
                  </button>
                </div>
              </Show>

              <div class="flex items-center gap-2 rounded-2xl border border-white/12 bg-[#161321] px-2.5 py-2 shadow-[0_6px_28px_rgba(0,0,0,0.4)] transition-colors focus-within:border-purple-400/65">
                <button
                  type="button"
                  onClick={() => setQuickMenuOpen((o) => !o)}
                  title="Create bot, channel, folder, or run action"
                  class="bb-btn flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/[0.06] text-[17px] text-[#d8d0ec] hover:bg-purple-500/25 hover:text-white"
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
                  placeholder={`Message Boss Bot (${props.project.name})…`}
                  class="bb-composer-input max-h-32 min-w-0 flex-1 resize-none bg-transparent px-1.5 py-1 text-[13.5px] leading-snug text-white placeholder:text-[#867d9f] focus:outline-none"
                />
                <Show when={(snap()?.messages.length ?? 0) > 0}>
                  <Show
                    when={confirmClearChat()}
                    fallback={
                      <button
                        type="button"
                        title="Clear Boss Bot chat history"
                        onClick={() => setConfirmClearChat(true)}
                        class="bb-btn hidden rounded-lg px-2 py-1 text-[11px] text-[#8d84a6] hover:bg-white/6 hover:text-white sm:inline-flex"
                      >
                        Clear
                      </button>
                    }
                  >
                    <div class="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await window.openbot.bossBot.clearChat({ projectId: props.project.id }, props.serverId);
                            setConfirmClearChat(false);
                            await refresh();
                          } catch (err) {
                            flash(err instanceof Error ? err.message : "Failed to clear chat.");
                          }
                        }}
                        class="bb-btn rounded-lg bg-rose-500/25 px-2 py-1 text-[11px] font-medium text-rose-200 hover:bg-rose-500/40"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClearChat(false)}
                        class="bb-btn rounded-lg px-1.5 py-1 text-[11px] text-[#8d84a6] hover:text-white"
                      >
                        No
                      </button>
                    </div>
                  </Show>
                </Show>
                <button
                  type="button"
                  disabled={sending() || !draft().trim()}
                  onClick={() => void sendText()}
                  aria-label="Send message to Boss Bot"
                  class="bb-btn flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-purple-600 text-white shadow-[0_0_16px_rgba(168,85,247,0.45)] hover:bg-purple-500 disabled:bg-white/10 disabled:text-white/35 disabled:shadow-none"
                >
                  <svg
                    viewBox="0 0 16 16"
                    class="h-4 w-4"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    aria-hidden="true"
                  >
                    <path d="M8 12.5V3.5M4 7.5l4-4 4 4" stroke-linecap="round" stroke-linejoin="round" />
                  </svg>
                </button>
              </div>
            </div>
          </div>
        </div>
      </Show>

      {/* ═══════════════════ EXECUTIVE DASHBOARD VIEW ═══════════════════ */}
      <Show when={mode() === "dashboard"}>
        <div class={["bb-view-enter flex min-h-0 flex-1 flex-col", props.dockInset ? "bb-dock-inset" : ""].join(" ")}>
          <nav class="flex items-center gap-1 overflow-x-auto border-b border-white/8 bg-[#100d18] px-5 py-2">
            <For
              each={[
                { id: "overview" as const, label: "Overview" },
                {
                  id: "fleet" as const,
                  label: `Bots & Channels (${(snap()?.realAgents.length ?? 0) + (snap()?.realChannels.length ?? 0)})`,
                },
                { id: "folders" as const, label: `Folders (${props.project.folders.length})` },
                { id: "tasks" as const, label: `Tasks (${snap()?.tasks.length ?? 0})` },
                { id: "history" as const, label: "History & Memory" },
                { id: "permissions" as const, label: "Permissions & Limits" },
              ]}
            >
              {(item) => (
                <button
                  type="button"
                  onClick={() => setTab(item.id)}
                  class={[
                    "bb-btn shrink-0 rounded-lg px-3 py-1.5 text-[12px] font-medium",
                    tab() === item.id
                      ? "bg-purple-500/25 text-white ring-1 ring-purple-400/40"
                      : "text-[#9f97b4] hover:bg-white/6 hover:text-white",
                  ].join(" ")}
                >
                  {item.label}
                </button>
              )}
            </For>
          </nav>

          <div class="bb-scroll min-h-0 flex-1 overflow-y-auto p-5">
            <Show when={snap()}>
              {(data) => (
                <div class="bb-view-enter mx-auto max-w-[1040px]">
                  {/* OVERVIEW */}
                  <Show when={tab() === "overview"}>
                    <div class="mb-5 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setShowCreateBotModal(true)}
                        class="bb-btn rounded-xl bg-purple-600 px-3.5 py-2 text-[12.5px] font-semibold text-white hover:bg-purple-500"
                      >
                        + Create Real Bot
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowCreateChannelModal(true)}
                        class="bb-btn rounded-xl bg-white/10 px-3.5 py-2 text-[12.5px] font-medium text-white hover:bg-white/16"
                      >
                        + Create Channel
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleAddFolder()}
                        class="bb-btn rounded-xl bg-white/10 px-3.5 py-2 text-[12.5px] font-medium text-white hover:bg-white/16"
                      >
                        + Add Folder
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleSupervise()}
                        class="bb-btn rounded-xl bg-white/8 px-3.5 py-2 text-[12.5px] text-purple-100 hover:bg-white/14"
                      >
                        Run Supervision
                      </button>
                    </div>

                    <div class="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-6">
                      {[
                        { label: "SPARK Bots", value: String(data().realAgents.length) },
                        { label: "Channels", value: String(data().realChannels.length) },
                        { label: "Folders", value: String(props.project.folders.length) },
                        { label: "Health Score", value: `${data().health.overallScore}%` },
                        { label: "Pending Approvals", value: String(pendingApprovals().length) },
                        { label: "Tasks", value: String(data().tasks.length) },
                      ].map((card) => (
                        <div class="rounded-xl border border-white/10 bg-[#14111e] p-3.5">
                          <div class="text-[11px] text-[#9c94b3]">{card.label}</div>
                          <div class="mt-1 text-[22px] font-semibold text-white">{card.value}</div>
                        </div>
                      ))}
                    </div>

                    <Show when={supervision()}>
                      {(rep) => (
                        <div class="mb-5 rounded-xl border border-white/10 bg-[#14111e] p-4">
                          <div class="flex items-center justify-between">
                            <h3 class="text-[13px] font-semibold text-white">Live Supervision Report</h3>
                            <span class="text-[11px] text-[#9c94b3]">
                              {rep().activeBots} active bot(s) · {rep().activeTasks} active task(s)
                            </span>
                          </div>
                          <Show
                            when={rep().alerts.length > 0}
                            fallback={<p class="mt-2 text-[12px] text-emerald-300">Clean — no stalls, duplicates, or conflicts.</p>}
                          >
                            <div class="mt-2 space-y-1.5">
                              <For each={rep().alerts}>
                                {(al) => (
                                  <div class="rounded-lg bg-amber-500/12 px-3 py-2 text-[12px] text-amber-100">
                                    <span class="font-semibold uppercase">[{al.kind}]</span> {al.summary} →{" "}
                                    {al.recommendedAction}
                                  </div>
                                )}
                              </For>
                            </div>
                          </Show>
                        </div>
                      )}
                    </Show>

                    {/* Communication Intelligence */}
                    <div class="rounded-xl border border-white/10 bg-[#14111e] p-4">
                      <h2 class="text-[13.5px] font-semibold text-white">Agent Communication Intelligence</h2>
                      <p class="mt-0.5 text-[11.5px] text-[#9c94b3]">
                        Paste channel dialogue (<code>Sender: message</code>) to detect conflicts, missing info, or loops.
                      </p>
                      <textarea
                        rows={3}
                        value={commText()}
                        onInput={(e) => setCommText(e.currentTarget.value)}
                        placeholder={"Builder: Use REST endpoints\nReviewer: Never use REST endpoints"}
                        class="mt-2 w-full rounded-xl border border-white/10 bg-[#0d0b14] p-2.5 text-[12px] text-white focus:border-purple-400 focus:outline-none"
                      />
                      <div class="mt-2 flex justify-end">
                        <button
                          type="button"
                          onClick={() => void handleAnalyzeComm()}
                          class="bb-btn rounded-lg bg-white/10 px-3 py-1.5 text-[12px] font-medium text-white hover:bg-white/16"
                        >
                          Analyze Dialogue
                        </button>
                      </div>
                      <Show when={data().insights.length > 0}>
                        <div class="mt-3 space-y-2">
                          <For each={data().insights.slice(0, 6)}>
                            {(ins) => (
                              <div class="rounded-lg border border-white/8 bg-[#0e0c16] p-2.5 text-[12px]">
                                <span class="mr-2 rounded bg-purple-500/25 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-purple-100">
                                  {ins.kind}
                                </span>
                                <span class="font-medium text-white">{ins.title}</span>
                                <div class="mt-1 text-[#c9c2dc]">{ins.summary}</div>
                              </div>
                            )}
                          </For>
                        </div>
                      </Show>
                    </div>
                  </Show>

                  {/* BOTS & CHANNELS (100% REAL SPARK ENTITIES) */}
                  <Show when={tab() === "fleet"}>
                    <div class="mb-4 flex items-center justify-between">
                      <h2 class="text-[14px] font-semibold text-white">Real SPARK Bots ({data().realAgents.length})</h2>
                      <div class="flex gap-2">
                        <Show when={props.onOpenCreateAgent}>
                          <button
                            type="button"
                            onClick={() => props.onOpenCreateAgent?.()}
                            class="bb-btn rounded-lg bg-white/8 px-3 py-1.5 text-[12px] text-white hover:bg-white/14"
                          >
                            Full Setup Wizard
                          </button>
                        </Show>
                        <button
                          type="button"
                          onClick={() => setShowCreateBotModal(true)}
                          class="bb-btn rounded-lg bg-purple-600 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-purple-500"
                        >
                          + Create Real Bot
                        </button>
                      </div>
                    </div>

                    <div class="mb-6 grid grid-cols-1 gap-3 md:grid-cols-2">
                      <For
                        each={data().realAgents}
                        fallback={<p class="text-[12.5px] text-[#9c94b3]">No SPARK bots yet. Click + Create Real Bot to create one.</p>}
                      >
                        {(agent) => (
                          <div class="flex items-start justify-between gap-3 rounded-xl border border-white/10 bg-[#14111e] p-4 transition-colors hover:border-purple-400/35">
                            <div class="min-w-0">
                              <div class="flex flex-wrap items-center gap-2">
                                <span class="text-[13.5px] font-semibold text-white">{agent.name}</span>
                                <span class="rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-[#d6d0e6]">
                                  {agent.provider}
                                </span>
                              </div>
                              <div class="mt-1 truncate text-[11.5px] text-[#9c94b3]">{agent.model}</div>
                              <Show when={agent.description}>
                                <div class="mt-1 line-clamp-2 text-[12px] text-[#c9c2dc]">{agent.description}</div>
                              </Show>
                            </div>
                            <div class="flex shrink-0 flex-col gap-1.5">
                              <Show when={props.onOpenAgentChat}>
                                <button
                                  type="button"
                                  onClick={() => props.onOpenAgentChat?.(agent.id)}
                                  class="bb-btn rounded-lg bg-purple-500/20 px-2.5 py-1 text-[11.5px] font-medium text-purple-100 hover:bg-purple-500/35"
                                >
                                  Open Chat
                                </button>
                              </Show>
                            </div>
                          </div>
                        )}
                      </For>
                    </div>

                    <div class="mb-3 flex items-center justify-between">
                      <h2 class="text-[14px] font-semibold text-white">Real Channels ({data().realChannels.length})</h2>
                      <button
                        type="button"
                        onClick={() => setShowCreateChannelModal(true)}
                        class="bb-btn rounded-lg bg-white/10 px-3 py-1.5 text-[12px] font-medium text-white hover:bg-white/16"
                      >
                        + Create Real Channel
                      </button>
                    </div>
                    <div class="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                      <For
                        each={data().realChannels}
                        fallback={<p class="text-[12.5px] text-[#9c94b3]">No channels yet. Create one to coordinate multiple bots.</p>}
                      >
                        {(ch) => (
                          <div class="flex items-center justify-between rounded-xl border border-white/10 bg-[#14111e] px-4 py-3">
                            <div>
                              <div class="text-[13px] font-semibold text-white">#{ch.name}</div>
                              <div class="text-[11px] text-[#9c94b3]">
                                {ch.memberCount} member(s){ch.archived ? " · archived" : ""}
                              </div>
                            </div>
                            <Show when={props.onOpenChannel}>
                              <button
                                type="button"
                                onClick={() => props.onOpenChannel?.(ch.id)}
                                class="bb-btn rounded-lg bg-white/10 px-2.5 py-1 text-[11.5px] text-white hover:bg-white/16"
                              >
                                Open
                              </button>
                            </Show>
                          </div>
                        )}
                      </For>
                    </div>
                  </Show>

                  {/* FOLDERS */}
                  <Show when={tab() === "folders"}>
                    <div class="mb-4 flex items-center justify-between">
                      <h2 class="text-[14px] font-semibold text-white">Project Workspace Folders</h2>
                      <button
                        type="button"
                        onClick={() => void handleAddFolder()}
                        class="bb-btn rounded-lg bg-purple-600 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-purple-500"
                      >
                        + Add Folder
                      </button>
                    </div>
                    <div class="space-y-2.5">
                      <For
                        each={props.project.folders}
                        fallback={<p class="text-[12.5px] text-[#9c94b3]">No folders attached yet.</p>}
                      >
                        {(folder) => (
                          <div class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#14111e] p-3.5">
                            <div class="min-w-0 flex-1">
                              <div class="flex items-center gap-2">
                                <span class="font-semibold text-white">{folder.name}/</span>
                                <span class="rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-[#d6d0e6]">
                                  {folder.accessMode}
                                </span>
                                <Show when={folder.isPrimary}>
                                  <span class="rounded bg-purple-500/25 px-1.5 py-0.5 text-[10px] text-purple-100">
                                    Primary
                                  </span>
                                </Show>
                                <Show when={!folder.found}>
                                  <span class="rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] text-rose-200">
                                    Missing
                                  </span>
                                </Show>
                              </div>
                              <div class="mt-0.5 truncate text-[11.5px] text-[#9c94b3]">{folder.path}</div>
                            </div>
                            <div class="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setMode("chat");
                                  void sendText("What's in this folder?");
                                }}
                                class="bb-btn rounded-lg bg-purple-500/20 px-2.5 py-1 text-[11.5px] text-purple-100 hover:bg-purple-500/35"
                              >
                                Inspect Contents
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
                                class="bb-btn rounded-lg bg-white/8 px-2.5 py-1 text-[11.5px] text-white hover:bg-white/15"
                              >
                                {folder.accessMode === "read-write" ? "Make Read-Only" : "Make Read-Write"}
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
                                class="bb-btn rounded-lg bg-white/8 px-2.5 py-1 text-[11.5px] text-rose-200 hover:bg-rose-500/20"
                              >
                                Remove
                              </button>
                            </div>
                          </div>
                        )}
                      </For>
                    </div>
                  </Show>

                  {/* TASKS */}
                  <Show when={tab() === "tasks"}>
                    <div class="mb-3 flex items-center justify-between">
                      <div class="flex items-center gap-3">
                        <h2 class="text-[14px] font-semibold text-white">Orchestrated Tasks</h2>
                        <label class="flex items-center gap-1.5 text-[11.5px] text-[#a8a1bd]">
                          <input
                            type="checkbox"
                            checked={allowSubagents()}
                            onChange={(e) => setAllowSubagents(e.currentTarget.checked)}
                            class="accent-purple-500"
                          />
                          Optional subagents
                        </label>
                      </div>
                    </div>
                    <div class="space-y-2.5">
                      <For
                        each={data().tasks}
                        fallback={
                          <div class="rounded-xl border border-white/10 bg-[#14111e] p-6 text-center text-[12.5px] text-[#9c94b3]">
                            No tasks queued. Ask Boss Bot to <strong>"Plan …"</strong> only when you want a multi-step engineering breakdown.
                          </div>
                        }
                      >
                        {(task) => (
                          <div class="rounded-xl border border-white/10 bg-[#14111e] p-4">
                            <div class="flex flex-wrap items-start justify-between gap-3">
                              <div class="min-w-0 flex-1">
                                <div class="flex flex-wrap items-center gap-2">
                                  <span class={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${STATE_STYLES[task.state]}`}>
                                    {task.state}
                                  </span>
                                  <span class="text-[13.5px] font-semibold text-white">{task.title}</span>
                                  <span class="rounded bg-white/8 px-1.5 py-0.5 text-[10px] text-[#c9c2dc]">
                                    {task.allowSubagents ? "Subagents OK" : "Direct bot"}
                                  </span>
                                </div>
                                <div class="mt-1.5 text-[12px] text-[#c9c2dc]">{task.description}</div>
                                <div class="mt-2 flex flex-wrap gap-3 text-[11px] text-[#9c94b3]">
                                  <span>Type: {task.requiredBotType}</span>
                                  <span>Retries: {task.retryCount}</span>
                                  <Show when={task.dependsOn.length > 0}>
                                    <span>Depends on: {task.dependsOn.length}</span>
                                  </Show>
                                </div>
                              </div>

                              <div class="flex shrink-0 flex-wrap items-center gap-1.5">
                                <Show when={data().realAgents.length > 0 && task.state !== "completed" && task.state !== "cancelled"}>
                                  <select
                                    value={assignBotPick()[task.id] ?? data().realAgents[0]?.id ?? ""}
                                    onChange={(e) =>
                                      setAssignBotPick((prev) => ({ ...prev, [task.id]: e.currentTarget.value }))
                                    }
                                    class="rounded-lg border border-white/10 bg-[#0d0b14] px-2 py-1 text-[11px] text-white"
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
                                        const res = await window.openbot.bossBot.delegateToAgent({
                                          projectId: props.project.id,
                                          agentId: botId,
                                          text: `[Project: ${props.project.name}] Task: ${task.title}\n${task.description}`,
                                        });
                                        if (res.accepted && (task.state === "queued" || task.state === "paused" || task.state === "assigned")) {
                                          if (task.state === "queued" || task.state === "paused") {
                                            const enrolled = data().bots.some((b) => b.agentId === botId);
                                            if (!enrolled) {
                                              await window.openbot.bossBot.enrollBot({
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
                                              });
                                            }
                                            await window.openbot.bossBot.assignTask({
                                              projectId: props.project.id,
                                              taskId: task.id,
                                              botId,
                                              override: true,
                                              reason: `Dispatched from Boss Bot dashboard to ${agent.name}.`,
                                            });
                                          }
                                          await window.openbot.bossBot.transitionTask({
                                            projectId: props.project.id,
                                            taskId: task.id,
                                            nextState: "running",
                                          });
                                        }
                                        flash(res.message);
                                        await refresh();
                                      } catch (err) {
                                        flash(err instanceof Error ? err.message : "Failed to dispatch.");
                                        await refresh();
                                      }
                                    }}
                                    class="bb-btn rounded-lg bg-purple-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-purple-500"
                                  >
                                    Send to Bot
                                  </button>
                                </Show>
                                <Show when={task.state === "running" || task.state === "review"}>
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      try {
                                        const res = await window.openbot.bossBot.verifyTask({
                                          projectId: props.project.id,
                                          taskId: task.id,
                                        });
                                        flash(res.summary);
                                        await refresh();
                                      } catch (err) {
                                        flash(err instanceof Error ? err.message : "Verification failed.");
                                      }
                                    }}
                                    class="bb-btn rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-emerald-500"
                                  >
                                    Verify
                                  </button>
                                </Show>
                                <Show when={task.state !== "completed" && task.state !== "cancelled"}>
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      try {
                                        await window.openbot.bossBot.cancelTask({
                                          projectId: props.project.id,
                                          taskId: task.id,
                                        });
                                        await refresh();
                                      } catch (err) {
                                        flash(err instanceof Error ? err.message : "Failed to cancel task.");
                                      }
                                    }}
                                    class="bb-btn rounded-lg bg-white/8 px-2.5 py-1 text-[11px] text-rose-200 hover:bg-rose-500/20"
                                  >
                                    Cancel
                                  </button>
                                </Show>
                              </div>
                            </div>
                          </div>
                        )}
                      </For>
                    </div>
                  </Show>

                  {/* HISTORY & MEMORY */}
                  <Show when={tab() === "history"}>
                    <div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
                      <div class="rounded-xl border border-white/10 bg-[#14111e] p-4">
                        <h2 class="mb-2 text-[13.5px] font-semibold text-white">Execution History</h2>
                        <div class="space-y-2">
                          <For each={data().runs} fallback={<p class="text-[12px] text-[#9c94b3]">No orchestration runs yet.</p>}>
                            {(run) => (
                              <div class="rounded-lg bg-[#0d0b14] p-2.5 text-[12px]">
                                <div class="flex items-center justify-between gap-2">
                                  <span class="font-semibold text-white">{run.objective}</span>
                                  <span class="rounded bg-white/10 px-1.5 py-0.5 text-[10px] uppercase">{run.status}</span>
                                </div>
                                <div class="mt-1 text-[#c9c2dc]">{run.planSummary}</div>
                              </div>
                            )}
                          </For>
                        </div>
                      </div>

                      <div class="rounded-xl border border-white/10 bg-[#14111e] p-4">
                        <h2 class="mb-2 text-[13.5px] font-semibold text-white">Decision Inspector ("Why?")</h2>
                        <div class="bb-scroll max-h-72 space-y-2 overflow-y-auto">
                          <For each={data().traces}>
                            {(tr) => (
                              <div class="rounded-lg bg-[#0d0b14] p-2.5 text-[12px]">
                                <span class="mr-1.5 rounded bg-purple-500/20 px-1.5 py-0.5 text-[10px] text-purple-200">
                                  {tr.kind}
                                </span>
                                <span class="font-medium text-white">{tr.title}</span>
                                <div class="mt-1 text-[#c9c2dc]">{tr.rationale}</div>
                              </div>
                            )}
                          </For>
                        </div>
                      </div>

                      <div class="rounded-xl border border-white/10 bg-[#14111e] p-4">
                        <h2 class="mb-2 text-[13.5px] font-semibold text-white">Project Memory (Isolated)</h2>
                        <div class="mb-2 flex gap-1.5">
                          <select
                            value={memKind()}
                            onChange={(e) => setMemKind(e.currentTarget.value as BossBotMemoryKind)}
                            class="rounded-lg border border-white/10 bg-[#0d0b14] px-2 py-1 text-[11px] text-white"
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
                            class="flex-1 rounded-lg border border-white/10 bg-[#0d0b14] px-2 py-1 text-[11.5px] text-white"
                          />
                        </div>
                        <div class="mb-3 flex gap-1.5">
                          <input
                            type="text"
                            value={memContent()}
                            onInput={(e) => setMemContent(e.currentTarget.value)}
                            placeholder="Note"
                            class="flex-1 rounded-lg border border-white/10 bg-[#0d0b14] px-2 py-1 text-[11.5px] text-white"
                          />
                          <button
                            type="button"
                            onClick={async () => {
                              if (!memTitle().trim() || !memContent().trim()) return;
                              try {
                                await window.openbot.bossBot.addMemory({
                                  projectId: props.project.id,
                                  kind: memKind(),
                                  title: memTitle().trim(),
                                  content: memContent().trim(),
                                });
                                setMemTitle("");
                                setMemContent("");
                                await refresh();
                              } catch (err) {
                                flash(err instanceof Error ? err.message : "Failed to save memory note.");
                              }
                            }}
                            class="bb-btn rounded-lg bg-white/10 px-2.5 py-1 text-[11.5px] text-white"
                          >
                            Save
                          </button>
                        </div>
                        <div class="bb-scroll max-h-52 space-y-1.5 overflow-y-auto">
                          <For each={data().memory}>
                            {(m) => (
                              <div class="rounded bg-[#0d0b14] p-2 text-[11.5px]">
                                <span class="mr-1.5 rounded bg-white/10 px-1 text-[9.5px] uppercase">{m.kind}</span>
                                <span class="font-medium text-white">{m.title}:</span>{" "}
                                <span class="text-[#c9c2dc]">{m.content}</span>
                              </div>
                            )}
                          </For>
                        </div>
                      </div>

                      <div class="rounded-xl border border-white/10 bg-[#14111e] p-4">
                        <div class="mb-2 flex items-center justify-between">
                          <h2 class="text-[13.5px] font-semibold text-white">Cross-Project Learning (Opt-in)</h2>
                          <label class="flex items-center gap-1.5 text-[11.5px] text-[#c9c2dc]">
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
                              class="accent-purple-500"
                            />
                            Enabled
                          </label>
                        </div>
                        <Show when={data().config.allowCrossProjectLearning}>
                          <div class="mb-2 flex gap-1.5">
                            <input
                              type="text"
                              value={lessonTitle()}
                              onInput={(e) => setLessonTitle(e.currentTarget.value)}
                              placeholder="Title"
                              class="w-1/3 rounded-lg border border-white/10 bg-[#0d0b14] px-2 py-1 text-[11.5px] text-white"
                            />
                            <input
                              type="text"
                              value={lessonBody()}
                              onInput={(e) => setLessonBody(e.currentTarget.value)}
                              placeholder="Reusable lesson (secrets redacted)"
                              class="flex-1 rounded-lg border border-white/10 bg-[#0d0b14] px-2 py-1 text-[11.5px] text-white"
                            />
                            <button
                              type="button"
                              onClick={async () => {
                                if (!lessonTitle().trim() || !lessonBody().trim()) return;
                                try {
                                  await window.openbot.bossBot.exportLesson({
                                    projectId: props.project.id,
                                    sourceCategory: "coding",
                                    title: lessonTitle().trim(),
                                    lesson: lessonBody().trim(),
                                  });
                                  setLessonTitle("");
                                  setLessonBody("");
                                  await refresh();
                                } catch (err) {
                                  flash(err instanceof Error ? err.message : "Failed to export lesson.");
                                }
                              }}
                              class="bb-btn rounded-lg bg-purple-600 px-2.5 py-1 text-[11.5px] text-white"
                            >
                              Export
                            </button>
                          </div>
                          <For each={data().lessons}>
                            {(l) => (
                              <div class="mb-1 rounded bg-[#0d0b14] p-2 text-[11.5px]">
                                <span class="font-medium text-white">{l.title}:</span>{" "}
                                <span class="text-[#c9c2dc]">{l.lesson}</span>
                              </div>
                            )}
                          </For>
                        </Show>
                      </div>
                    </div>
                  </Show>

                  {/* PERMISSIONS & RESOURCE LIMITS */}
                  <Show when={tab() === "permissions"}>
                    <div class="grid grid-cols-1 gap-5 lg:grid-cols-2">
                      <div>
                        <h2 class="mb-1 text-[13.5px] font-semibold text-white">Boss Bot Separate Permission Preset</h2>
                        <p class="mb-3 text-[11.5px] text-[#9c94b3]">
                          Independent from Project default ({props.project.guardrailPreset}).
                        </p>
                        <LocalPermissionsPicker
                          value={data().config.permissionPreset}
                          onChange={(preset) => void handleUpdatePreset(preset)}
                        />
                        <div class="mt-4 rounded-xl border border-white/10 bg-[#14111e] p-4">
                          <h3 class="mb-2 text-[13px] font-semibold text-white">Resource Management Limits</h3>
                          <div class="grid grid-cols-2 gap-2.5 text-[12px]">
                            {(
                              [
                                ["maxConcurrentAgents", "Concurrent agents"],
                                ["maxConcurrentTasks", "Concurrent tasks"],
                                ["maxSubagentsPerBot", "Subagents per bot"],
                                ["taskTimeoutMinutes", "Task timeout (min)"],
                                ["stallDetectionMinutes", "Stall detection (min)"],
                                ["maxAutoRetries", "Automatic retries"],
                                ["maxParallelWorktrees", "Parallel worktrees"],
                              ] as const
                            ).map(([key, label]) => (
                              <label class="flex flex-col gap-1">
                                <span class="text-[11px] text-[#9c94b3]">{label}</span>
                                <input
                                  type="number"
                                  value={data().config.limits[key]}
                                  onChange={(e) => {
                                    const v = Number(e.currentTarget.value);
                                    if (Number.isFinite(v)) void handleLimitUpdate(key, v);
                                  }}
                                  class="rounded-lg border border-white/10 bg-[#0d0b14] px-2.5 py-1.5 text-white"
                                />
                              </label>
                            ))}
                          </div>
                        </div>
                      </div>

                      <div class="rounded-xl border border-white/10 bg-[#14111e] p-4">
                        <h2 class="mb-1 text-[13.5px] font-semibold text-white">Non-Overridable Safety Layer</h2>
                        <p class="mb-3 text-[11.5px] text-[#9c94b3]">
                          Even Turbo mode cannot bypass Approval Required or Denied rows.
                        </p>
                        <div class="space-y-2">
                          <For each={data().safetyMatrix}>
                            {(rule) => (
                              <div class="flex items-center justify-between rounded-lg bg-[#0d0b14] px-3 py-2 text-[12px]">
                                <span class="text-[#eae6f3]">{rule.label}</span>
                                <span
                                  class={`rounded-full px-2 py-0.5 text-[10px] font-semibold capitalize ${SAFETY_BADGE[rule.requirement] ?? "bg-white/10 text-white"}`}
                                >
                                  {rule.requirement.replace("_", " ")}
                                </span>
                              </div>
                            )}
                          </For>
                        </div>
                      </div>
                    </div>
                  </Show>
                </div>
              )}
            </Show>
          </div>
        </div>
      </Show>

      {/* ═══════════════════ CREATE REAL BOT MODAL ═══════════════════ */}
      <Show when={showCreateBotModal()}>
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="bb-create-bot-title"
          class="fixed inset-0 z-[1100] flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowCreateBotModal(false);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") setShowCreateBotModal(false);
          }}
        >
          <div class="bb-pop-enter w-full max-w-md rounded-2xl border border-purple-400/30 bg-[#161224] p-5 shadow-2xl">
            <h3 id="bb-create-bot-title" class="text-[15px] font-semibold text-white">Create Real SPARK Bot</h3>
            <p class="mt-0.5 text-[12px] text-[#9c94b3]">
              Creates a live agent in your sidebar linked to <strong>{props.project.name}</strong>.
            </p>
            <div class="mt-4 space-y-3">
              <label class="block space-y-1">
                <span class="text-[11px] text-[#b5adc9]">Bot name</span>
                <input
                  type="text"
                  value={newBotName()}
                  onInput={(e) => setNewBotName(e.currentTarget.value)}
                  placeholder="Bot name (e.g. Frontend Dev)"
                  class="w-full rounded-xl border border-white/12 bg-[#0d0b14] px-3 py-2 text-[13px] text-white focus:border-purple-400 focus:outline-none"
                />
              </label>
              <label class="block space-y-1">
                <span class="text-[11px] text-[#b5adc9]">Bot type</span>
                <select
                  value={newBotType()}
                  onChange={(e) => setNewBotType(e.currentTarget.value as BossBotManagedBotType)}
                  class="w-full rounded-xl border border-white/12 bg-[#0d0b14] px-3 py-2 text-[13px] text-white"
                >
                  <For each={BOSS_BOT_MANAGED_BOT_TYPES}>
                    {(t) => <option value={t}>{t}</option>}
                  </For>
                </select>
              </label>
              <label class="block space-y-1">
                <span class="text-[11px] text-[#b5adc9]">Specialty</span>
                <textarea
                  rows={3}
                  value={newBotDesc()}
                  onInput={(e) => setNewBotDesc(e.currentTarget.value)}
                  placeholder="What should this bot specialize in?"
                  class="w-full rounded-xl border border-white/12 bg-[#0d0b14] px-3 py-2 text-[13px] text-white focus:border-purple-400 focus:outline-none"
                />
              </label>
            </div>
            <div class="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreateBotModal(false)}
                class="bb-btn rounded-lg bg-white/8 px-3 py-1.5 text-[12px] text-[#d6d0e6] hover:bg-white/14"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={creatingBot() || !newBotName().trim()}
                onClick={() => void handleCreateRealBot()}
                class="bb-btn rounded-lg bg-purple-600 px-4 py-1.5 text-[12px] font-semibold text-white hover:bg-purple-500 disabled:opacity-50"
              >
                {creatingBot() ? "Creating…" : "Create Bot"}
              </button>
            </div>
          </div>
        </div>
      </Show>

      {/* ═══════════════════ CREATE REAL CHANNEL MODAL ═══════════════════ */}
      <Show when={showCreateChannelModal()}>
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="bb-create-channel-title"
          class="fixed inset-0 z-[1100] flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowCreateChannelModal(false);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") setShowCreateChannelModal(false);
          }}
        >
          <div class="bb-pop-enter w-full max-w-md rounded-2xl border border-purple-400/30 bg-[#161224] p-5 shadow-2xl">
            <h3 id="bb-create-channel-title" class="text-[15px] font-semibold text-white">Create Real Channel</h3>
            <p class="mt-0.5 text-[12px] text-[#9c94b3]">
              Creates a shared channel for multi-bot collaboration in <strong>{props.project.name}</strong>.
            </p>
            <div class="mt-4 space-y-3">
              <label class="block space-y-1">
                <span class="text-[11px] text-[#b5adc9]">Channel name</span>
                <input
                  type="text"
                  value={newChannelName()}
                  onInput={(e) => setNewChannelName(e.currentTarget.value)}
                  placeholder="Channel name (e.g. backend-team)"
                  class="w-full rounded-xl border border-white/12 bg-[#0d0b14] px-3 py-2 text-[13px] text-white focus:border-purple-400 focus:outline-none"
                />
              </label>
              <label class="block space-y-1">
                <span class="text-[11px] text-[#b5adc9]">Instructions</span>
                <textarea
                  rows={2}
                  value={newChannelDesc()}
                  onInput={(e) => setNewChannelDesc(e.currentTarget.value)}
                  placeholder="Channel instructions (optional)"
                  class="w-full rounded-xl border border-white/12 bg-[#0d0b14] px-3 py-2 text-[13px] text-white focus:border-purple-400 focus:outline-none"
                />
              </label>
              <Show when={(snap()?.realAgents.length ?? 0) > 0}>
                <div class="space-y-1">
                  <div class="text-[11.5px] font-medium text-[#b5adc9]">Members</div>
                  <div class="flex flex-wrap gap-1.5">
                    <For each={snap()?.realAgents ?? []}>
                      {(agent) => {
                        const checked = () => selectedMemberIds().includes(agent.id);
                        return (
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedMemberIds((prev) =>
                                prev.includes(agent.id) ? prev.filter((id) => id !== agent.id) : [...prev, agent.id],
                              )
                            }
                            class={[
                              "bb-chip rounded-full px-2.5 py-1 text-[11.5px]",
                              checked()
                                ? "bg-purple-500/35 text-white ring-1 ring-purple-300/50"
                                : "bg-white/8 text-[#c9c2dc] hover:bg-white/14",
                            ].join(" ")}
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
            <div class="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreateChannelModal(false)}
                class="bb-btn rounded-lg bg-white/8 px-3 py-1.5 text-[12px] text-[#d6d0e6] hover:bg-white/14"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={creatingChannel() || !newChannelName().trim()}
                onClick={() => void handleCreateRealChannel()}
                class="bb-btn rounded-lg bg-purple-600 px-4 py-1.5 text-[12px] font-semibold text-white hover:bg-purple-500 disabled:opacity-50"
              >
                {creatingChannel() ? "Creating…" : "Create Channel"}
              </button>
            </div>
          </div>
        </div>
      </Show>
    </div>
  );
}
