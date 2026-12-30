import {
  BOSS_BOT_MANAGED_BOT_TYPES,
  type BossBotDashboardSnapshot,
  type BossBotManagedBotType,
  type BossBotMemoryKind,
  type BossBotSupervisionReport,
  type BossBotTaskState,
} from "@spark/contracts/ipc-boss-bot";
import type { ProjectGuardrailPreset, ProjectSummary } from "@spark/contracts/ipc-projects";
import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import { LocalPermissionsPicker } from "../projects/LocalPermissionsPicker";
import { BossBotAvatar } from "./BossBotAvatar";

type BossBotTab = "overview" | "bots" | "tasks" | "history" | "permissions";

export interface BossBotDashboardProps {
  project: ProjectSummary;
  onBackToProject: () => void;
  onStatusChange?: (status: BossBotDashboardSnapshot["config"]["status"], pendingApprovals: number) => void;
}

const STATE_STYLES: Record<BossBotTaskState, string> = {
  queued: "bg-slate-500/20 text-slate-200",
  assigned: "bg-blue-500/20 text-blue-200",
  running: "bg-purple-500/25 text-purple-100",
  review: "bg-amber-500/20 text-amber-200",
  completed: "bg-emerald-500/20 text-emerald-200",
  paused: "bg-yellow-500/20 text-yellow-200",
  retrying: "bg-orange-500/20 text-orange-200",
  failed: "bg-red-500/20 text-red-200",
  cancelled: "bg-zinc-600/30 text-zinc-300",
};

const SAFETY_BADGE: Record<string, string> = {
  automatic: "bg-emerald-500/15 text-emerald-200",
  configurable: "bg-blue-500/15 text-blue-200",
  approval_required: "bg-amber-500/20 text-amber-200",
  denied: "bg-red-500/20 text-red-200",
};

export function BossBotDashboard(props: BossBotDashboardProps) {
  const [tab, setTab] = createSignal<BossBotTab>("overview");
  const [snap, setSnap] = createSignal<BossBotDashboardSnapshot | null>(null);
  const [busy, setBusy] = createSignal(false);
  const [notice, setNotice] = createSignal<string | null>(null);
  const [supervision, setSupervision] = createSignal<BossBotSupervisionReport | null>(null);

  // Planner inputs
  const [objective, setObjective] = createSignal("");
  const [allowSubagents, setAllowSubagents] = createSignal(false);

  // Bot creation / enrollment inputs
  const [newBotName, setNewBotName] = createSignal("");
  const [newBotSpecialty, setNewBotSpecialty] = createSignal("");
  const [newBotType, setNewBotType] = createSignal<BossBotManagedBotType>("coding");
  const [newBotCaps, setNewBotCaps] = createSignal("");
  const [enrollSource, setEnrollSource] = createSignal<"user" | "boss-bot">("user");

  // Communication Intelligence input
  const [commText, setCommText] = createSignal("");

  // Memory & opt-in cross-project lesson inputs
  const [memKind, setMemKind] = createSignal<BossBotMemoryKind>("architecture");
  const [memTitle, setMemTitle] = createSignal("");
  const [memContent, setMemContent] = createSignal("");
  const [lessonTitle, setLessonTitle] = createSignal("");
  const [lessonBody, setLessonBody] = createSignal("");

  const pendingApprovals = createMemo(
    () => snap()?.approvals.filter((a) => a.status === "pending") ?? [],
  );

  const flash = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => {
      if (notice() === msg) setNotice(null);
    }, 4500);
  };

  async function refresh(projectId = props.project.id) {
    const api = window.openbot?.bossBot;
    if (!api) return;
    try {
      const next = await api.getDashboard({ projectId });
      setSnap(next);
      props.onStatusChange?.(
        next.config.status,
        next.approvals.filter((a) => a.status === "pending").length,
      );
    } catch (err) {
      flash(err instanceof Error ? err.message : "Failed to load Boss Bot state.");
    }
  }

  createEffect(
    () => props.project.id,
    (projectId) => {
      void refresh(projectId);
    },
  );

  const handlePlan = async () => {
    const text = objective().trim();
    if (!text) return;
    setBusy(true);
    try {
      const res = await window.openbot.bossBot.planObjective({
        projectId: props.project.id,
        objective: text,
        allowSubagents: allowSubagents(),
      });
      setObjective("");
      await refresh();
      flash(
        `Planned ${res.tasks.length} task(s), created ${res.createdBots.length} bot(s), ${res.approvalsCreated.length} approval(s) queued.`,
      );
      setTab("tasks");
    } catch (err) {
      flash(err instanceof Error ? err.message : "Planning failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleSupervise = async () => {
    try {
      const report = await window.openbot.bossBot.superviseTick({ projectId: props.project.id });
      setSupervision(report);
      flash(`Supervision checked ${report.activeTasks} active task(s): ${report.alerts.length} alert(s).`);
    } catch (err) {
      flash(err instanceof Error ? err.message : "Supervision check failed.");
    }
  };

  const handlePauseToggle = async () => {
    try {
      const status = snap()?.config.status;
      if (status === "paused") {
        await window.openbot.bossBot.resumeTeam({ projectId: props.project.id });
        flash("Orchestration resumed.");
      } else {
        await window.openbot.bossBot.pauseTeam({ projectId: props.project.id });
        flash("Team paused by executive control.");
      }
      await refresh();
    } catch (err) {
      flash(err instanceof Error ? err.message : "Failed to toggle orchestration state.");
    }
  };

  const handleResolveApproval = async (approvalId: string, decision: "approved" | "rejected") => {
    try {
      await window.openbot.bossBot.resolveApproval({
        projectId: props.project.id,
        approvalId,
        decision,
      });
      await refresh();
      flash(`Approval ${decision}.`);
    } catch (err) {
      await refresh();
      flash(err instanceof Error ? err.message : "Failed to resolve approval.");
    }
  };

  const handleAddBot = async () => {
    const name = newBotName().trim();
    const specialty = newBotSpecialty().trim();
    if (!name || !specialty) return;
    const caps = newBotCaps()
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    try {
      if (enrollSource() === "boss-bot") {
        const res = await window.openbot.bossBot.createSpecialistBot({
          projectId: props.project.id,
          name,
          specialty,
          botType: newBotType(),
          capabilities: caps,
          tools: ["read", "edit", "command"],
        });
        flash(res.reason);
      } else {
        await window.openbot.bossBot.enrollBot({
          projectId: props.project.id,
          agentId: `user-bot-${Date.now().toString(36)}`,
          name,
          specialty,
          botType: newBotType(),
          createdBy: "user",
          capabilities: caps,
          tools: ["read", "edit", "command"],
        });
        flash(`Enrolled user-created bot "${name}".`);
      }
      setNewBotName("");
      setNewBotSpecialty("");
      setNewBotCaps("");
      await refresh();
    } catch (err) {
      flash(err instanceof Error ? err.message : "Failed to add bot.");
    }
  };

  const handleToggleBot = async (agentId: string, enabled: boolean) => {
    try {
      const res = await window.openbot.bossBot.setBotEnabled({
        projectId: props.project.id,
        agentId,
        enabled,
      });
      flash(res.reason);
      await refresh();
    } catch (err) {
      flash(err instanceof Error ? err.message : "Failed to update bot status.");
    }
  };

  const handleAnalyzeComm = async () => {
    const lines = commText()
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;
    const messages = lines.map((line, i) => {
      const idx = line.indexOf(":");
      if (idx > 0 && idx < 40) return { sender: line.slice(0, idx).trim(), text: line.slice(idx + 1).trim() };
      return { sender: `Bot-${(i % 2) + 1}`, text: line };
    });
    try {
      const insights = await window.openbot.bossBot.analyzeMessages({
        projectId: props.project.id,
        messages,
      });
      setCommText("");
      await refresh();
      flash(`Detected ${insights.length} communication insight(s).`);
    } catch (err) {
      flash(err instanceof Error ? err.message : "Communication analysis failed.");
    }
  };

  const handleUpdatePreset = async (preset: ProjectGuardrailPreset) => {
    try {
      await window.openbot.bossBot.updateConfig({
        projectId: props.project.id,
        permissionPreset: preset,
      });
      await refresh();
      flash(`Boss Bot permission preset updated to ${preset} (Project default unchanged).`);
    } catch (err) {
      flash(err instanceof Error ? err.message : "Failed to update permission preset.");
    }
  };

  const handleLimitUpdate = async (key: keyof BossBotDashboardSnapshot["config"]["limits"], value: number) => {
    try {
      await window.openbot.bossBot.updateConfig({
        projectId: props.project.id,
        limits: { [key]: value },
      });
      await refresh();
    } catch (err) {
      flash(err instanceof Error ? err.message : "Failed to update resource limit.");
    }
  };

  return (
    <div class="flex h-full min-h-0 flex-1 flex-col bg-[#0c0a12] text-[#f3f4f6]">
      {/* Concept Purple-Gradient Boss Bot Header Banner */}
      <div class="relative flex flex-wrap items-center justify-between gap-4 overflow-hidden border-b border-purple-500/35 bg-gradient-to-r from-[#241046] via-[#1c0f38] to-[#0f0b1d] px-5 py-3.5">
        <div
          class="pointer-events-none absolute -right-12 -top-12 h-40 w-80 rounded-full bg-purple-500/30 blur-3xl"
          aria-hidden="true"
        />
        <div class="relative flex min-w-0 items-center gap-3.5">
          <BossBotAvatar size={46} glow />
          <div class="min-w-0">
            <div class="flex items-center gap-2">
              <h1 class="text-[17px] font-bold tracking-tight text-white">Boss Bot</h1>
              <span class="rounded-full bg-purple-500/30 px-2 py-0.5 text-[10.5px] font-semibold text-purple-100 ring-1 ring-purple-300/40">
                ★ Master
              </span>
              <span class="rounded-full bg-white/10 px-2 py-0.5 text-[10.5px] text-white/80">
                Project: {props.project.name}
              </span>
            </div>
            <p class="mt-0.5 truncate text-[12px] text-purple-200/80">
              Rule-based planner &amp; safety control plane for your SPARK agents.
            </p>
          </div>
        </div>
        <div class="relative flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handlePauseToggle()}
            class={[
              "rounded-lg px-3 py-1.5 text-[12px] font-semibold transition-colors",
              snap()?.config.status === "paused"
                ? "bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30"
                : "bg-amber-500/20 text-amber-200 hover:bg-amber-500/30",
            ].join(" ")}
          >
            {snap()?.config.status === "paused" ? "Resume Team" : "Pause Team"}
          </button>
          <button
            type="button"
            onClick={() => void handleSupervise()}
            class="rounded-lg bg-white/10 px-3 py-1.5 text-[12px] font-medium text-white hover:bg-white/16"
          >
            Supervise
          </button>
          <button
            type="button"
            onClick={props.onBackToProject}
            class="rounded-lg border border-purple-300/40 bg-purple-500/20 px-3 py-1.5 text-[12px] font-semibold text-purple-100 hover:bg-purple-500/30"
          >
            View Project →
          </button>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div class="flex items-center gap-1 overflow-x-auto border-b border-white/10 bg-[#100d18] px-4 py-1.5">
        <For
          each={[
            { id: "overview" as const, label: "Overview & Plan" },
            { id: "bots" as const, label: `Bot Fleet (${snap()?.bots.length ?? 0})` },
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
                "shrink-0 rounded-lg px-3 py-1.5 text-[12px] font-medium transition-colors",
                tab() === item.id
                  ? "bg-purple-500/25 text-white ring-1 ring-purple-400/40"
                  : "text-[#9ca3af] hover:bg-white/6 hover:text-white",
              ].join(" ")}
            >
              {item.label}
            </button>
          )}
        </For>
        <Show when={pendingApprovals().length > 0}>
          <span class="ml-2 rounded-full bg-amber-500/25 px-2 py-0.5 text-[10.5px] font-semibold text-amber-200">
            {pendingApprovals().length} pending approval
          </span>
        </Show>
        <Show when={notice()}>
          <span class="ml-auto shrink-0 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] text-emerald-200">
            {notice()}
          </span>
        </Show>
      </div>

      {/* Body */}
      <div class="min-h-0 flex-1 overflow-y-auto p-5">
        <Show when={snap()}>
          {(data) => (
            <>
              {/* OVERVIEW & PLAN */}
              <Show when={tab() === "overview"}>
                {/* Objective Decomposition Box */}
                <div class="mb-5 rounded-xl border border-purple-500/35 bg-[#151122] p-4">
                  <div class="mb-2 flex items-center justify-between">
                    <h2 class="text-[13.5px] font-semibold text-white">Give Boss Bot a High-Level Objective</h2>
                    <label class="flex items-center gap-1.5 text-[11.5px] text-purple-200/80">
                      <input
                        type="checkbox"
                        checked={allowSubagents()}
                        onChange={(e) => setAllowSubagents(e.currentTarget.checked)}
                        class="accent-purple-500"
                      />
                      Allow bots to launch subagents (optional)
                    </label>
                  </div>
                  <div class="flex gap-2">
                    <input
                      type="text"
                      value={objective()}
                      onInput={(e) => setObjective(e.currentTarget.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") void handlePlan();
                      }}
                      placeholder="e.g. Build authentication for my application with tests and security audit"
                      class="flex-1 rounded-lg border border-white/12 bg-[#0d0b14] px-3 py-2 text-[13px] text-white placeholder:text-white/35 focus:border-purple-400 focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={busy() || !objective().trim()}
                      onClick={() => void handlePlan()}
                      class="rounded-lg bg-purple-600 px-4 py-2 text-[12.5px] font-semibold text-white hover:bg-purple-500 disabled:opacity-50"
                    >
                      {busy() ? "Planning…" : "Decompose & Plan"}
                    </button>
                  </div>
                  <p class="mt-2 text-[11px] text-[#9ca3af]">
                    Optional: You can always use normal bots directly in the sidebar without Boss Bot.
                  </p>
                </div>

                {/* Inline Approval Cards (concept-style confirmation) */}
                <Show when={pendingApprovals().length > 0}>
                  <div class="mb-5 space-y-2.5">
                    <h3 class="text-[12.5px] font-semibold text-amber-200">Pending Executive Approvals</h3>
                    <For each={pendingApprovals()}>
                      {(apr) => (
                        <div class="rounded-xl border border-amber-400/35 bg-[#1b1714] p-4">
                          <div class="flex flex-wrap items-start justify-between gap-2">
                            <div>
                              <div class="text-[13.5px] font-semibold text-white">{apr.title}</div>
                              <div class="mt-1 text-[12px] text-[#d1d5db]">{apr.summary}</div>
                              <div class="mt-1.5 text-[11px] text-amber-200/80">Why: {apr.rationale}</div>
                            </div>
                            <div class="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => void handleResolveApproval(apr.id, "rejected")}
                                class="rounded-lg bg-white/8 px-3 py-1.5 text-[12px] text-[#d1d5db] hover:bg-red-500/20 hover:text-red-200"
                              >
                                Reject
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleResolveApproval(apr.id, "approved")}
                                class="rounded-lg bg-emerald-600 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-emerald-500"
                              >
                                Approve
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </For>
                  </div>
                </Show>

                {/* Live Supervision Alerts */}
                <Show when={supervision()}>
                  {(rep) => (
                    <div class="mb-5 rounded-xl border border-white/10 bg-[#151122] p-4">
                      <div class="flex items-center justify-between">
                        <h3 class="text-[13px] font-semibold text-white">Live Supervision Report</h3>
                        <span class="text-[11px] text-[#9ca3af]">
                          {rep().activeBots} active bot(s) · {rep().activeTasks} active task(s)
                        </span>
                      </div>
                      <Show
                        when={rep().alerts.length > 0}
                        fallback={<p class="mt-2 text-[12px] text-emerald-300">No stalls, duplicates, or conflicts detected.</p>}
                      >
                        <div class="mt-2 space-y-1.5">
                          <For each={rep().alerts}>
                            {(al) => (
                              <div class="rounded-lg bg-amber-500/10 px-3 py-2 text-[12px] text-amber-100">
                                <span class="font-semibold uppercase">[{al.kind}]</span> {al.summary}{" "}
                                <span class="text-white/60">→ {al.recommendedAction}</span>
                              </div>
                            )}
                          </For>
                        </div>
                      </Show>
                    </div>
                  )}
                </Show>

                {/* Project Health Intelligence */}
                <div class="mb-5">
                  <div class="mb-2 flex items-center justify-between">
                    <h2 class="text-[13.5px] font-semibold text-white">Project Health Intelligence</h2>
                    <button
                      type="button"
                      onClick={async () => {
                        await window.openbot.bossBot.refreshHealth({ projectId: props.project.id });
                        await refresh();
                      }}
                      class="text-[11.5px] text-purple-300 hover:text-purple-200"
                    >
                      Refresh Assessment
                    </button>
                  </div>
                  <div class="grid grid-cols-2 gap-3 lg:grid-cols-6">
                    {[
                      { label: "Overall", value: `${data().health.overallScore}%` },
                      { label: "Architecture", value: `${data().health.architectureHealth}%` },
                      { label: "Build", value: `${data().health.buildHealth}%` },
                      { label: "Tests", value: `${data().health.testHealth}%` },
                      { label: "Security Flags", value: String(data().health.securityFindings) },
                      { label: "Progress", value: `${data().health.progressPercent}%` },
                    ].map((card) => (
                      <div class="rounded-xl border border-white/10 bg-[#151122] p-3">
                        <div class="text-[10.5px] text-[#9ca3af]">{card.label}</div>
                        <div class="mt-1 text-[20px] font-semibold text-white">{card.value}</div>
                      </div>
                    ))}
                  </div>
                  <p class="mt-2 text-[11.5px] text-[#9ca3af]">{data().health.summary}</p>
                </div>

                {/* Agent Communication Intelligence */}
                <div class="rounded-xl border border-white/10 bg-[#151122] p-4">
                  <h2 class="text-[13.5px] font-semibold text-white">Agent Communication Intelligence</h2>
                  <p class="mt-0.5 text-[11.5px] text-[#9ca3af]">
                    Paste channel dialogue (<code>Sender: message</code>) to detect conflicts, missing info, or loops.
                  </p>
                  <div class="mt-2 flex flex-col gap-2">
                    <textarea
                      rows={3}
                      value={commText()}
                      onInput={(e) => setCommText(e.currentTarget.value)}
                      placeholder={"Builder: Use JWT tokens for session authentication\nReviewer: Never use JWT tokens for session authentication"}
                      class="w-full rounded-lg border border-white/10 bg-[#0d0b14] p-2.5 text-[12px] text-white focus:border-purple-400 focus:outline-none"
                    />
                    <div class="flex justify-end">
                      <button
                        type="button"
                        onClick={() => void handleAnalyzeComm()}
                        class="rounded-lg bg-white/10 px-3 py-1.5 text-[12px] font-medium text-white hover:bg-white/16"
                      >
                        Analyze Dialogue
                      </button>
                    </div>
                  </div>
                  <Show when={data().insights.length > 0}>
                    <div class="mt-3 space-y-2">
                      <For each={data().insights.slice(0, 6)}>
                        {(ins) => (
                          <div class="rounded-lg border border-white/8 bg-[#0f0c18] p-2.5 text-[12px]">
                            <div class="flex items-center gap-2">
                              <span class="rounded bg-purple-500/25 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-purple-100">
                                {ins.kind}
                              </span>
                              <span class="font-medium text-white">{ins.title}</span>
                            </div>
                            <div class="mt-1 text-[#cbd5e1]">{ins.summary}</div>
                            <div class="mt-1 text-[11px] text-purple-200/80">Action: {ins.recommendedAction}</div>
                          </div>
                        )}
                      </For>
                    </div>
                  </Show>
                </div>
              </Show>

              {/* BOT FLEET */}
              <Show when={tab() === "bots"}>
                <div class="mb-4 rounded-xl border border-white/10 bg-[#151122] p-4">
                  <h2 class="mb-2 text-[13.5px] font-semibold text-white">Enroll User Bot or Create Specialist Bot</h2>
                  <div class="grid grid-cols-1 gap-2 md:grid-cols-5">
                    <input
                      type="text"
                      value={newBotName()}
                      onInput={(e) => setNewBotName(e.currentTarget.value)}
                      placeholder="Bot name (e.g. Security Analyst)"
                      class="rounded-lg border border-white/10 bg-[#0d0b14] px-2.5 py-1.5 text-[12px] text-white"
                    />
                    <input
                      type="text"
                      value={newBotSpecialty()}
                      onInput={(e) => setNewBotSpecialty(e.currentTarget.value)}
                      placeholder="Specialty"
                      class="rounded-lg border border-white/10 bg-[#0d0b14] px-2.5 py-1.5 text-[12px] text-white"
                    />
                    <select
                      value={newBotType()}
                      onChange={(e) => setNewBotType(e.currentTarget.value as BossBotManagedBotType)}
                      class="rounded-lg border border-white/10 bg-[#0d0b14] px-2 py-1.5 text-[12px] text-white"
                    >
                      <For each={BOSS_BOT_MANAGED_BOT_TYPES}>
                        {(bt) => <option value={bt}>{bt}</option>}
                      </For>
                    </select>
                    <input
                      type="text"
                      value={newBotCaps()}
                      onInput={(e) => setNewBotCaps(e.currentTarget.value)}
                      placeholder="Capabilities (comma-sep)"
                      class="rounded-lg border border-white/10 bg-[#0d0b14] px-2.5 py-1.5 text-[12px] text-white"
                    />
                    <div class="flex gap-1.5">
                      <select
                        value={enrollSource()}
                        onChange={(e) => setEnrollSource(e.currentTarget.value as "user" | "boss-bot")}
                        class="rounded-lg border border-white/10 bg-[#0d0b14] px-1.5 py-1.5 text-[11px] text-white"
                      >
                        <option value="user">User Bot</option>
                        <option value="boss-bot">Boss Specialist</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => void handleAddBot()}
                        class="rounded-lg bg-purple-600 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-purple-500"
                      >
                        Add
                      </button>
                    </div>
                  </div>
                </div>

                <div class="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                  <For
                    each={data().bots}
                    fallback={<p class="text-[12.5px] text-[#9ca3af]">No project bots enrolled yet. Add one or run Plan Objective.</p>}
                  >
                    {(bot) => (
                      <div class="flex items-start justify-between gap-3 rounded-xl border border-white/10 bg-[#151122] p-3.5">
                        <div class="min-w-0">
                          <div class="flex flex-wrap items-center gap-1.5">
                            <span class="text-[13.5px] font-semibold text-white">{bot.name}</span>
                            <span class="rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-[#d1d5db]">
                              {bot.botType}
                            </span>
                            <span
                              class={[
                                "rounded px-1.5 py-0.5 text-[10px] font-medium",
                                bot.createdBy === "boss-bot"
                                  ? "bg-purple-500/25 text-purple-100"
                                  : "bg-blue-500/20 text-blue-200",
                              ].join(" ")}
                            >
                              {bot.createdBy === "boss-bot" ? "Boss-created" : "User-created"}
                            </span>
                            <Show when={!bot.enabled}>
                              <span class="rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] text-red-200">
                                Disabled
                              </span>
                            </Show>
                          </div>
                          <div class="mt-1 text-[12px] text-[#cbd5e1]">{bot.specialty}</div>
                          <div class="mt-1 text-[11px] text-[#9ca3af]">
                            Active: {bot.activeTaskCount}/{bot.maxCapacity} · OK: {bot.successCount} · Fail: {bot.failureCount}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleToggleBot(bot.agentId, !bot.enabled)}
                          class="shrink-0 rounded-lg bg-white/8 px-2.5 py-1 text-[11.5px] text-white hover:bg-white/15"
                        >
                          {bot.enabled ? "Disable" : "Enable"}
                        </button>
                      </div>
                    )}
                  </For>
                </div>
              </Show>

              {/* TASKS (Explicit State Machine) */}
              <Show when={tab() === "tasks"}>
                <div class="space-y-2.5">
                  <For
                    each={data().tasks}
                    fallback={<p class="text-[12.5px] text-[#9ca3af]">No orchestrated tasks yet. Decompose an objective in Overview.</p>}
                  >
                    {(task) => (
                      <div class="rounded-xl border border-white/10 bg-[#151122] p-3.5">
                        <div class="flex flex-wrap items-center justify-between gap-2">
                          <div class="flex flex-wrap items-center gap-2">
                            <span class={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold uppercase ${STATE_STYLES[task.state]}`}>
                              {task.state}
                            </span>
                            <span class="text-[13.5px] font-semibold text-white">{task.title}</span>
                            <span class="rounded bg-white/8 px-1.5 py-0.5 text-[10px] text-[#cbd5e1]">
                              {task.allowSubagents ? "Subagents OK" : "Direct bot"}
                            </span>
                            <Show when={task.performedByBoss}>
                              <span class="rounded bg-purple-500/25 px-1.5 py-0.5 text-[10px] text-purple-100">
                                Boss work
                              </span>
                            </Show>
                          </div>
                          <div class="flex flex-wrap items-center gap-1.5">
                            <Show when={task.state === "assigned"}>
                              <button
                                type="button"
                                onClick={async () => {
                                  await window.openbot.bossBot.transitionTask({
                                    projectId: props.project.id,
                                    taskId: task.id,
                                    nextState: "running",
                                  });
                                  await refresh();
                                }}
                                class="rounded bg-purple-600 px-2 py-1 text-[11px] text-white"
                              >
                                Start
                              </button>
                            </Show>
                            <Show when={task.state === "running" || task.state === "review"}>
                              <button
                                type="button"
                                onClick={async () => {
                                  const res = await window.openbot.bossBot.verifyTask({
                                    projectId: props.project.id,
                                    taskId: task.id,
                                  });
                                  flash(res.summary);
                                  await refresh();
                                }}
                                class="rounded bg-emerald-600/80 px-2 py-1 text-[11px] font-medium text-white hover:bg-emerald-500"
                              >
                                Independent Verify
                              </button>
                            </Show>
                            <Show when={task.state !== "completed" && task.state !== "cancelled"}>
                              <button
                                type="button"
                                onClick={async () => {
                                  await window.openbot.bossBot.cancelTask({
                                    projectId: props.project.id,
                                    taskId: task.id,
                                  });
                                  await refresh();
                                }}
                                class="rounded bg-white/8 px-2 py-1 text-[11px] text-red-200 hover:bg-red-500/20"
                              >
                                Cancel
                              </button>
                            </Show>
                          </div>
                        </div>
                        <div class="mt-1.5 text-[12px] text-[#cbd5e1]">{task.description}</div>
                        <div class="mt-1.5 flex flex-wrap gap-3 text-[11px] text-[#9ca3af]">
                          <span>Bot type: {task.requiredBotType}</span>
                          <span>Assigned: {task.assignedBotId ?? "Unassigned"}</span>
                          <span>Retries: {task.retryCount}</span>
                          <Show when={task.dependsOn.length > 0}>
                            <span>Depends on: {task.dependsOn.length} task(s)</span>
                          </Show>
                        </div>
                        <Show when={task.verificationSummary}>
                          <div class="mt-2 rounded-lg bg-white/5 px-2.5 py-1.5 text-[11px] text-[#d1d5db]">
                            Verification: {task.verificationSummary}
                          </div>
                        </Show>
                        <Show when={task.recovery}>
                          {(rec) => (
                            <div class="mt-2 rounded-lg bg-orange-500/10 px-2.5 py-1.5 text-[11px] text-orange-200">
                              Recovery ({rec().cause} → {rec().recommendedAction}): {rec().summary}
                            </div>
                          )}
                        </Show>
                      </div>
                    )}
                  </For>
                </div>
              </Show>

              {/* HISTORY & MEMORY */}
              <Show when={tab() === "history"}>
                <div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  <div class="rounded-xl border border-white/10 bg-[#151122] p-4">
                    <h2 class="mb-2 text-[13.5px] font-semibold text-white">Execution History</h2>
                    <div class="space-y-2">
                      <For each={data().runs} fallback={<p class="text-[12px] text-[#9ca3af]">No orchestration runs yet.</p>}>
                        {(run) => (
                          <div class="rounded-lg bg-[#0d0b14] p-2.5 text-[12px]">
                            <div class="flex items-center justify-between gap-2">
                              <span class="font-semibold text-white">{run.objective}</span>
                              <span class="rounded bg-white/10 px-1.5 py-0.5 text-[10px] uppercase">{run.status}</span>
                            </div>
                            <div class="mt-1 text-[#cbd5e1]">{run.planSummary}</div>
                            <div class="mt-1 text-[10.5px] text-[#9ca3af]">
                              Agents: {run.agentsInvolved.join(", ") || "Pending"} · Tokens: {run.tokensUsed}
                            </div>
                          </div>
                        )}
                      </For>
                    </div>
                  </div>

                  <div class="rounded-xl border border-white/10 bg-[#151122] p-4">
                    <h2 class="mb-2 text-[13.5px] font-semibold text-white">Decision Inspector ("Why?")</h2>
                    <div class="max-h-80 space-y-2 overflow-y-auto">
                      <For each={data().traces}>
                        {(tr) => (
                          <div class="rounded-lg bg-[#0d0b14] p-2.5 text-[12px]">
                            <div class="flex items-center gap-1.5">
                              <span class="rounded bg-purple-500/20 px-1.5 py-0.5 text-[10px] text-purple-200">{tr.kind}</span>
                              <span class="font-medium text-white">{tr.title}</span>
                            </div>
                            <div class="mt-1 text-[#cbd5e1]">{tr.rationale}</div>
                            <Show when={tr.evidence.length > 0}>
                              <div class="mt-1 text-[10.5px] text-[#9ca3af]">{tr.evidence.join(" · ")}</div>
                            </Show>
                          </div>
                        )}
                      </For>
                    </div>
                  </div>

                  <div class="rounded-xl border border-white/10 bg-[#151122] p-4">
                    <h2 class="mb-2 text-[13.5px] font-semibold text-white">Project Memory (Isolated)</h2>
                    <div class="mb-2 flex gap-1.5">
                      <select
                        value={memKind()}
                        onChange={(e) => setMemKind(e.currentTarget.value as BossBotMemoryKind)}
                        class="rounded bg-[#0d0b14] px-2 py-1 text-[11px] text-white border border-white/10"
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
                        class="flex-1 rounded border border-white/10 bg-[#0d0b14] px-2 py-1 text-[11.5px] text-white"
                      />
                    </div>
                    <div class="mb-3 flex gap-1.5">
                      <input
                        type="text"
                        value={memContent()}
                        onInput={(e) => setMemContent(e.currentTarget.value)}
                        placeholder="Project knowledge note"
                        class="flex-1 rounded border border-white/10 bg-[#0d0b14] px-2 py-1 text-[11.5px] text-white"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          if (!memTitle().trim() || !memContent().trim()) return;
                          await window.openbot.bossBot.addMemory({
                            projectId: props.project.id,
                            kind: memKind(),
                            title: memTitle().trim(),
                            content: memContent().trim(),
                          });
                          setMemTitle("");
                          setMemContent("");
                          await refresh();
                        }}
                        class="rounded bg-white/10 px-2.5 py-1 text-[11.5px] text-white"
                      >
                        Save
                      </button>
                    </div>
                    <div class="max-h-56 space-y-1.5 overflow-y-auto">
                      <For each={data().memory}>
                        {(m) => (
                          <div class="rounded bg-[#0d0b14] p-2 text-[11.5px]">
                            <span class="mr-1.5 rounded bg-white/10 px-1 text-[9.5px] uppercase">{m.kind}</span>
                            <span class="font-medium text-white">{m.title}:</span>{" "}
                            <span class="text-[#cbd5e1]">{m.content}</span>
                          </div>
                        )}
                      </For>
                    </div>
                  </div>

                  <div class="rounded-xl border border-white/10 bg-[#151122] p-4">
                    <div class="mb-2 flex items-center justify-between">
                      <h2 class="text-[13.5px] font-semibold text-white">Cross-Project Learning (Opt-in)</h2>
                      <label class="flex items-center gap-1.5 text-[11.5px] text-[#cbd5e1]">
                        <input
                          type="checkbox"
                          checked={data().config.allowCrossProjectLearning}
                          onChange={async (e) => {
                            await window.openbot.bossBot.updateConfig({
                              projectId: props.project.id,
                              allowCrossProjectLearning: e.currentTarget.checked,
                            });
                            await refresh();
                          }}
                          class="accent-purple-500"
                        />
                        Enabled
                      </label>
                    </div>
                    <p class="mb-2 text-[11px] text-[#9ca3af]">
                      Strictly separate from private Project Memory. File paths & secrets are automatically redacted.
                    </p>
                    <Show when={data().config.allowCrossProjectLearning}>
                      <div class="mb-2 flex gap-1.5">
                        <input
                          type="text"
                          value={lessonTitle()}
                          onInput={(e) => setLessonTitle(e.currentTarget.value)}
                          placeholder="Lesson title"
                          class="w-1/3 rounded border border-white/10 bg-[#0d0b14] px-2 py-1 text-[11.5px] text-white"
                        />
                        <input
                          type="text"
                          value={lessonBody()}
                          onInput={(e) => setLessonBody(e.currentTarget.value)}
                          placeholder="Reusable lesson (sanitized)"
                          class="flex-1 rounded border border-white/10 bg-[#0d0b14] px-2 py-1 text-[11.5px] text-white"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            if (!lessonTitle().trim() || !lessonBody().trim()) return;
                            await window.openbot.bossBot.exportLesson({
                              projectId: props.project.id,
                              sourceCategory: "coding",
                              title: lessonTitle().trim(),
                              lesson: lessonBody().trim(),
                            });
                            setLessonTitle("");
                            setLessonBody("");
                            await refresh();
                          }}
                          class="rounded bg-purple-600 px-2.5 py-1 text-[11.5px] text-white"
                        >
                          Export
                        </button>
                      </div>
                      <For each={data().lessons}>
                        {(l) => (
                          <div class="mb-1 rounded bg-[#0d0b14] p-2 text-[11.5px]">
                            <span class="font-medium text-white">{l.title}:</span>{" "}
                            <span class="text-[#cbd5e1]">{l.lesson}</span>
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
                    <p class="mb-3 text-[11.5px] text-[#9ca3af]">
                      Independent from the Project's default bot permissions ({props.project.guardrailPreset}).
                    </p>
                    <LocalPermissionsPicker
                      value={data().config.permissionPreset}
                      onChange={(preset) => void handleUpdatePreset(preset)}
                    />

                    <div class="mt-4 rounded-xl border border-white/10 bg-[#151122] p-4">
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
                            <span class="text-[11px] text-[#9ca3af]">{label}</span>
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

                  <div class="rounded-xl border border-white/10 bg-[#151122] p-4">
                    <h2 class="mb-1 text-[13.5px] font-semibold text-white">Non-Overridable Safety Layer</h2>
                    <p class="mb-3 text-[11.5px] text-[#9ca3af]">
                      Even Turbo mode cannot bypass Approval Required or Denied rows.
                    </p>
                    <div class="space-y-2">
                      <For each={data().safetyMatrix}>
                        {(rule) => (
                          <div class="flex items-center justify-between rounded-lg bg-[#0d0b14] px-3 py-2 text-[12px]">
                            <span class="text-[#e5e7eb]">{rule.label}</span>
                            <span
                              class={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold capitalize ${SAFETY_BADGE[rule.requirement] ?? "bg-white/10 text-white"}`}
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
            </>
          )}
        </Show>
      </div>
    </div>
  );
}
