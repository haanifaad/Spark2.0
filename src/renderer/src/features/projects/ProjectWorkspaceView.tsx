import type {
  ProjectActionEvaluation,
  ProjectDecision,
  ProjectEvent,
  ProjectExecutionMode,
  ProjectGuardrailPreset,
  ProjectLifecycleStage,
  ProjectPermissionRule,
  ProjectReviewComment,
  ProjectRuleEffect,
  ProjectRuleTargetKind,
  ProjectSummary,
  ProjectTask,
  ProjectTaskPriority,
  ProjectTaskStatus,
  ProjectTurboGrant,
  ProjectVerificationRun,
  ProjectWorktreeDiff,
  ProjectWorktreeEntry,
  ProjectXRayReport,
  SparkProjectBlueprint,
  VoiceProjectIntent,
} from "@spark/contracts/ipc-projects";
import { createEffect, createMemo, createSignal, For, onCleanup, Show } from "solid-js";
import { LocalPermissionsPicker } from "./LocalPermissionsPicker";
import { ProjectContextBar } from "./ProjectContextBar";

type ProjectTab = "overview" | "tasks" | "xray" | "worktrees" | "verify" | "decisions" | "replay" | "permissions";

export interface ProjectWorkspaceViewProps {
  project: ProjectSummary;
  serverId?: string;
  isRemoteHost?: boolean;
  dockInset?: boolean;
  onProjectUpdated: (project: ProjectSummary) => void;
  onClose: () => void;
  onStartAgentChat: () => void;
  onOpenBossBot?: () => void;
  onArchiveProject?: () => void;
}

const TABS: ReadonlyArray<{ id: ProjectTab; label: string }> = [
  { id: "overview", label: "Overview" },
  { id: "tasks", label: "Tasks" },
  { id: "xray", label: "X-Ray" },
  { id: "worktrees", label: "Worktrees" },
  { id: "verify", label: "Verify" },
  { id: "decisions", label: "Decisions" },
  { id: "replay", label: "Replay" },
  { id: "permissions", label: "Permissions" },
];

export function ProjectWorkspaceView(props: ProjectWorkspaceViewProps) {
  const [tab, setTab] = createSignal<ProjectTab>("overview");
  const [statusMessage, setStatusMessage] = createSignal<string | null>(null);
  const [draft, setDraft] = createSignal("");
  const [confirmArchive, setConfirmArchive] = createSignal(false);
  let statusTimer: number | undefined;
  let loadSeq = 0;

  onCleanup(() => {
    if (statusTimer !== undefined) window.clearTimeout(statusTimer);
  });

  // Shared intelligence state
  const [tasks, setTasks] = createSignal<ProjectTask[]>([]);
  const [events, setEvents] = createSignal<ProjectEvent[]>([]);
  const [decisions, setDecisions] = createSignal<ProjectDecision[]>([]);
  const [conflictWarnings, setConflictWarnings] = createSignal<string[]>([]);
  const [rules, setRules] = createSignal<ProjectPermissionRule[]>([]);
  const [turboGrant, setTurboGrant] = createSignal<ProjectTurboGrant | null>(null);
  const [xray, setXray] = createSignal<ProjectXRayReport | null>(null);
  const [xrayBusy, setXrayBusy] = createSignal(false);
  const [worktrees, setWorktrees] = createSignal<ProjectWorktreeEntry[]>([]);
  const [worktreeDiff, setWorktreeDiff] = createSignal<ProjectWorktreeDiff | null>(null);
  const [verifyCommands, setVerifyCommands] = createSignal<string[]>([]);
  const [selectedVerifyCommands, setSelectedVerifyCommands] = createSignal<string[]>([]);
  const [verifyRuns, setVerifyRuns] = createSignal<ProjectVerificationRun[]>([]);
  const [verifyBusy, setVerifyBusy] = createSignal(false);
  const [reviewComments, setReviewComments] = createSignal<ProjectReviewComment[]>([]);

  // Form states
  const [newTaskTitle, setNewTaskTitle] = createSignal("");
  const [newTaskPriority, setNewTaskPriority] = createSignal<ProjectTaskPriority>("medium");
  const [newWorktreeName, setNewWorktreeName] = createSignal("");
  const [newDecTitle, setNewDecTitle] = createSignal("");
  const [newDecText, setNewDecText] = createSignal("");
  const [newDecRationale, setNewDecRationale] = createSignal("");
  const [newRuleEffect, setNewRuleEffect] = createSignal<ProjectRuleEffect>("ask");
  const [newRuleTarget, setNewRuleTarget] = createSignal<ProjectRuleTargetKind>("command");
  const [newRulePattern, setNewRulePattern] = createSignal("");
  const [policyTestInput, setPolicyTestInput] = createSignal("rm -rf ./dist");
  const [policyEval, setPolicyEval] = createSignal<ProjectActionEvaluation | null>(null);
  const [replayIndex, setReplayIndex] = createSignal(0);
  const [commentFile, setCommentFile] = createSignal("");
  const [commentBody, setCommentBody] = createSignal("");
  const [blueprintJson, setBlueprintJson] = createSignal("");

  const replayEvents = createMemo(() => [...events()].reverse());
  const activeReplayEvent = createMemo(() => replayEvents()[replayIndex()] ?? null);

  const flash = (msg: string) => {
    if (statusTimer !== undefined) window.clearTimeout(statusTimer);
    setStatusMessage(msg);
    statusTimer = window.setTimeout(() => {
      if (statusMessage() === msg) setStatusMessage(null);
      statusTimer = undefined;
    }, 3500);
  };

  async function loadAll(projectId: string) {
    const reqId = ++loadSeq;
    const api = window.openbot.projects;
    const sid = props.serverId;
    if (props.isRemoteHost) {
      const [taskList, decList] = await Promise.all([
        api.listTasks({ projectId }, sid).catch(() => []),
        api.listDecisions({ projectId }, sid).catch(() => []),
      ]);
      if (reqId !== loadSeq || props.project.id !== projectId) return;
      setTasks(taskList);
      setEvents([]);
      setReplayIndex(0);
      setDecisions(decList);
      setRules([]);
      setTurboGrant(null);
      setXray(null);
      setWorktrees([]);
      setWorktreeDiff(null);
      setVerifyCommands([]);
      setSelectedVerifyCommands([]);
      setVerifyRuns([]);
      setReviewComments([]);
      return;
    }
    const [ctx, taskList, eventList, decList, ruleList, grant, report, wtList, cmds, runs, comments] =
      await Promise.all([
        api.getContextState({ projectId }).catch(() => null),
        api.listTasks({ projectId }, sid).catch(() => []),
        api.listEvents({ projectId }).catch(() => []),
        api.listDecisions({ projectId }, sid).catch(() => []),
        api.listRules({ projectId }).catch(() => []),
        api.getTurboGrant({ projectId }).catch(() => null),
        api.getXRay({ projectId }).catch(() => null),
        api.listWorktrees({ projectId }).catch(() => []),
        api.detectVerificationCommands({ projectId }).catch(() => []),
        api.listVerificationRuns({ projectId }).catch(() => []),
        api.listReviewComments({ projectId }).catch(() => []),
      ]);
    if (reqId !== loadSeq || props.project.id !== projectId) return;
    if (ctx) {
      if (TABS.some((t) => t.id === ctx.activeTab)) setTab(ctx.activeTab as ProjectTab);
      setDraft(ctx.lastPromptDraft);
    }
    setTasks(taskList);
    setEvents(eventList);
    setReplayIndex(Math.max(0, eventList.length - 1));
    setDecisions(decList);
    setRules(ruleList);
    setTurboGrant(grant);
    setXray(report);
    setWorktrees(wtList);
    setWorktreeDiff(null);
    setVerifyCommands(cmds);
    setSelectedVerifyCommands(cmds);
    setVerifyRuns(runs);
    setReviewComments(comments);
  }

  createEffect(
    () => props.project.id,
    (projectId) => {
      setConfirmArchive(false);
      setConflictWarnings([]);
      setPolicyEval(null);
      setBlueprintJson("");
      void loadAll(projectId);
    },
  );

  const switchTab = (next: ProjectTab) => {
    setTab(next);
    void window.openbot.projects
      .saveContextState({ projectId: props.project.id, activeTab: next })
      .catch(() => undefined);
  };

  const refreshEvents = async () => {
    const list = await window.openbot.projects.listEvents({ projectId: props.project.id }).catch(() => []);
    setEvents(list);
    setReplayIndex(Math.max(0, list.length - 1));
  };

  const updateProject = async (patch: {
    defaultMode?: ProjectExecutionMode;
    guardrailPreset?: ProjectGuardrailPreset;
    lifecycleStage?: ProjectLifecycleStage;
  }) => {
    try {
      const updated = await window.openbot.projects.update({ projectId: props.project.id, ...patch });
      props.onProjectUpdated(updated);
      await refreshEvents();
    } catch (err) {
      flash(err instanceof Error ? err.message : "Could not update project.");
    }
  };

  const handleAddFolder = async () => {
    try {
      const picked = await window.openbot.projects.pickFolders();
      if (picked.cancelled || picked.inspections.length === 0) return;
      let latest = props.project;
      for (const item of picked.inspections) {
        latest = await window.openbot.projects.addFolder({ projectId: props.project.id, path: item.path });
      }
      props.onProjectUpdated(latest);
      await refreshEvents();
      flash(`Added ${picked.inspections.length} folder(s).`);
    } catch (err) {
      flash(err instanceof Error ? err.message : "Could not add folder.");
    }
  };

  const handleRunXRay = async () => {
    setXrayBusy(true);
    try {
      const report = await window.openbot.projects.runXRay({ projectId: props.project.id });
      setXray(report);
      await refreshEvents();
      flash(`X-Ray complete: ${report.fileCount} files scanned.`);
    } catch (err) {
      flash(err instanceof Error ? err.message : "X-Ray scan failed.");
    } finally {
      setXrayBusy(false);
    }
  };

  const handleRunVerify = async () => {
    const cmds = selectedVerifyCommands();
    if (cmds.length === 0) return;
    setVerifyBusy(true);
    try {
      const run = await window.openbot.projects.runVerification({ projectId: props.project.id, commands: cmds });
      setVerifyRuns((prev) => [run, ...prev]);
      await refreshEvents();
      flash(`Verification ${run.status.toUpperCase()}.`);
    } catch (err) {
      flash(err instanceof Error ? err.message : "Verification failed.");
    } finally {
      setVerifyBusy(false);
    }
  };

  const handleVoiceIntent = async (text: string, intent: VoiceProjectIntent) => {
    if (intent.action === "run-xray") {
      switchTab("xray");
      await handleRunXRay();
    } else if (intent.action === "run-verify") {
      switchTab("verify");
      await handleRunVerify();
    } else if (intent.action === "create-worktree") {
      switchTab("worktrees");
      flash("Enter a worktree name to create an isolated Git branch.");
    } else if (intent.action === "set-permission" && intent.preset) {
      await updateProject({ guardrailPreset: intent.preset });
      flash(`Permission switched to ${intent.preset}.`);
    } else {
      flash(intent.summary || text);
    }
    setDraft("");
  };

  const handleGrantTurbo = async (minutes: number) => {
    try {
      const grant = await window.openbot.projects.grantTemporaryTurbo({
        projectId: props.project.id,
        durationMinutes: minutes,
      });
      setTurboGrant(grant);
      const updated = await window.openbot.projects.get({ projectId: props.project.id });
      if (updated) props.onProjectUpdated(updated);
      await refreshEvents();
      flash(`Temporary Turbo enabled for ${minutes} min.`);
    } catch (err) {
      flash(err instanceof Error ? err.message : "Could not enable Temporary Turbo.");
    }
  };

  const handleRevokeTurbo = async () => {
    try {
      await window.openbot.projects.revokeTurbo({ projectId: props.project.id });
      setTurboGrant(null);
      const updated = await window.openbot.projects.get({ projectId: props.project.id });
      if (updated) props.onProjectUpdated(updated);
      await refreshEvents();
      flash("Reverted from Temporary Turbo.");
    } catch (err) {
      flash(err instanceof Error ? err.message : "Could not revoke Temporary Turbo.");
    }
  };

  return (
    <div class="flex h-full min-h-0 flex-1 flex-col bg-[#0f1116] text-[#f3f4f6]">
      {/* Header */}
      <div
        class="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-5 py-3"
        style={{ "padding-right": props.dockInset ? "76px" : "56px" }}
      >
        <div class="min-w-0">
          <div class="flex items-center gap-2.5">
            <h1 class="truncate text-[17px] font-semibold text-white">{props.project.name}</h1>
            <span class="rounded-full bg-[#2563eb]/20 px-2 py-0.5 text-[10.5px] font-medium capitalize text-[#93c5fd]">
              {props.project.lifecycleStage}
            </span>
            <Show when={props.project.folders.some((f) => !f.found)}>
              <span class="rounded-full bg-red-500/20 px-2 py-0.5 text-[10.5px] font-medium text-red-200">
                Missing folder
              </span>
            </Show>
          </div>
          <div class="truncate text-[11.5px] text-[#9ca3af]">
            {props.project.primaryFolderPath ?? "No folder attached yet"} · {props.project.folders.length} folder(s)
          </div>
        </div>
        <div class="flex items-center gap-2">
          <Show when={props.onOpenBossBot}>
            <button
              type="button"
              onClick={() => props.onOpenBossBot?.()}
              class="flex items-center gap-1.5 rounded-lg border border-purple-400/40 bg-purple-600/25 px-3 py-1.5 text-[12px] font-semibold text-purple-100 transition-colors hover:bg-purple-600/40"
            >
              <span>Boss Bot</span>
              <span class="text-[10px] text-purple-200">★ Master</span>
            </button>
          </Show>
          <button
            type="button"
            onClick={() => void handleRunXRay()}
            disabled={xrayBusy()}
            class="rounded-lg bg-white/8 px-3 py-1.5 text-[12px] font-medium text-white transition-colors hover:bg-white/14 disabled:opacity-50"
          >
            {xrayBusy() ? "Scanning…" : "Run X-Ray"}
          </button>
          <Show when={props.onArchiveProject}>
            <Show
              when={confirmArchive()}
              fallback={
                <button
                  type="button"
                  onClick={() => setConfirmArchive(true)}
                  class="rounded-lg bg-white/6 px-2.5 py-1.5 text-[12px] text-amber-200/85 hover:bg-amber-500/20"
                >
                  Archive
                </button>
              }
            >
              <div class="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setConfirmArchive(false);
                    props.onArchiveProject?.();
                  }}
                  class="rounded-lg bg-amber-500/30 px-2.5 py-1.5 text-[12px] font-medium text-amber-100 hover:bg-amber-500/45"
                >
                  Confirm Archive
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmArchive(false)}
                  class="rounded-lg bg-white/6 px-2 py-1.5 text-[12px] text-[#cbd5e1]"
                >
                  Cancel
                </button>
              </div>
            </Show>
          </Show>
          <button
            type="button"
            onClick={props.onClose}
            class="rounded-lg bg-white/6 px-2.5 py-1.5 text-[12px] text-[#cbd5e1] hover:bg-white/12 hover:text-white"
          >
            Close
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div class="flex items-center gap-1 overflow-x-auto border-b border-white/10 px-4 py-1.5">
        <For each={TABS}>
          {(item) => (
            <button
              type="button"
              onClick={() => switchTab(item.id)}
              class={[
                "shrink-0 rounded-lg px-3 py-1.5 text-[12.5px] font-medium transition-colors",
                tab() === item.id ? "bg-white/12 text-white" : "text-[#9ca3af] hover:bg-white/6 hover:text-white",
              ].join(" ")}
            >
              {item.label}
            </button>
          )}
        </For>
        <Show when={statusMessage()}>
          <span class="ml-auto shrink-0 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] text-emerald-200">
            {statusMessage()}
          </span>
        </Show>
      </div>

      {/* Main Content */}
      <div class="min-h-0 flex-1 overflow-y-auto p-5">
        {/* OVERVIEW / DASHBOARD */}
        <Show when={tab() === "overview"}>
          <div class="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div class="rounded-xl border border-white/10 bg-[#17191e] p-3.5">
              <div class="text-[11px] text-[#9ca3af]">Folders</div>
              <div class="mt-1 text-[22px] font-semibold text-white">{props.project.folders.length}</div>
            </div>
            <div class="rounded-xl border border-white/10 bg-[#17191e] p-3.5">
              <div class="text-[11px] text-[#9ca3af]">Open Tasks</div>
              <div class="mt-1 text-[22px] font-semibold text-white">
                {tasks().filter((t) => t.status !== "done").length}
              </div>
            </div>
            <div class="rounded-xl border border-white/10 bg-[#17191e] p-3.5">
              <div class="text-[11px] text-[#9ca3af]">Active Decisions</div>
              <div class="mt-1 text-[22px] font-semibold text-white">{decisions().length}</div>
            </div>
            <div class="rounded-xl border border-white/10 bg-[#17191e] p-3.5">
              <div class="text-[11px] text-[#9ca3af]">Events Logged</div>
              <div class="mt-1 text-[22px] font-semibold text-white">{events().length}</div>
            </div>
          </div>

          <div class="mb-4 flex items-center justify-between">
            <h2 class="text-[13.5px] font-semibold text-white">Workspace Folders</h2>
            <button
              type="button"
              onClick={() => void handleAddFolder()}
              class="rounded-lg bg-[#252830] px-3 py-1.5 text-[12px] font-medium text-white hover:bg-[#313540]"
            >
              + Add Folder
            </button>
          </div>
          <div class="mb-6 flex flex-col gap-2">
            <For each={props.project.folders}>
              {(folder) => (
                <div class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#17191e] px-3.5 py-2.5">
                  <div class="min-w-0 flex-1">
                    <div class="flex items-center gap-2">
                      <span class="truncate text-[13px] font-medium text-white">{folder.name}/</span>
                      <Show when={folder.isPrimary}>
                        <span class="rounded bg-[#2563eb]/20 px-1.5 py-0.5 text-[10px] text-[#60a5fa]">Primary</span>
                      </Show>
                      <span class="rounded bg-white/8 px-1.5 py-0.5 text-[10px] text-[#cbd5e1]">
                        {folder.accessMode}
                      </span>
                      <Show when={!folder.found}>
                        <span class="rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] text-red-200">Missing</span>
                      </Show>
                      <Show when={folder.trusted}>
                        <span class="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-200">
                          Trusted
                        </span>
                      </Show>
                    </div>
                    <div class="truncate text-[11px] text-[#9ca3af]">{folder.path}</div>
                  </div>
                  <div class="flex items-center gap-1.5 text-[11px]">
                    <Show when={!folder.found}>
                      <button
                        type="button"
                        onClick={() => void handleAddFolder()}
                        class="rounded bg-[#2563eb]/20 px-2 py-1 text-[#93c5fd] hover:bg-[#2563eb]/30"
                      >
                        Locate Folder…
                      </button>
                    </Show>
                    <Show when={!folder.isPrimary}>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            props.onProjectUpdated(
                              await window.openbot.projects.setPrimaryFolder({
                                projectId: props.project.id,
                                path: folder.path,
                              }),
                            );
                          } catch (err) {
                            flash(err instanceof Error ? err.message : "Could not set primary folder.");
                          }
                        }}
                        class="rounded bg-white/8 px-2 py-1 text-[#d1d5db] hover:bg-white/14"
                      >
                        Make Primary
                      </button>
                    </Show>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          props.onProjectUpdated(
                            await window.openbot.projects.setFolderAccessMode({
                              projectId: props.project.id,
                              path: folder.path,
                              accessMode: folder.accessMode === "read-write" ? "read-only" : "read-write",
                            }),
                          );
                        } catch (err) {
                          flash(err instanceof Error ? err.message : "Could not update folder mode.");
                        }
                      }}
                      class="rounded bg-white/8 px-2 py-1 text-[#d1d5db] hover:bg-white/14"
                    >
                      {folder.accessMode === "read-write" ? "Set Read-Only" : "Set Read-Write"}
                    </button>
                    <Show when={!folder.trusted}>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            props.onProjectUpdated(
                              await window.openbot.projects.trustFolder({
                                projectId: props.project.id,
                                path: folder.path,
                              }),
                            );
                            await refreshEvents();
                            flash("Folder trusted.");
                          } catch (err) {
                            flash(err instanceof Error ? err.message : "Could not trust folder.");
                          }
                        }}
                        class="rounded bg-amber-500/20 px-2 py-1 text-amber-200 hover:bg-amber-500/30"
                      >
                        Trust
                      </button>
                    </Show>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          props.onProjectUpdated(
                            await window.openbot.projects.removeFolder({
                              projectId: props.project.id,
                              path: folder.path,
                            }),
                          );
                          await refreshEvents();
                        } catch (err) {
                          flash(err instanceof Error ? err.message : "Could not remove folder.");
                        }
                      }}
                      class="rounded bg-white/8 px-2 py-1 text-red-300 hover:bg-red-500/20"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              )}
            </For>
          </div>

          <div class="flex flex-wrap items-center gap-2 text-[12px]">
            <span class="text-[#9ca3af]">Lifecycle stage:</span>
            <For each={["planning", "active", "paused", "maintenance"] as const}>
              {(stage) => (
                <button
                  type="button"
                  onClick={() => void updateProject({ lifecycleStage: stage })}
                  class={[
                    "rounded-full px-3 py-1 capitalize transition-colors",
                    props.project.lifecycleStage === stage
                      ? "bg-[#2563eb] text-white"
                      : "bg-white/8 text-[#cbd5e1] hover:bg-white/14",
                  ].join(" ")}
                >
                  {stage}
                </button>
              )}
            </For>
          </div>
        </Show>

        {/* TASKS */}
        <Show when={tab() === "tasks"}>
          <div class="mb-4 flex gap-2">
            <input
              type="text"
              value={newTaskTitle()}
              onInput={(e) => setNewTaskTitle(e.currentTarget.value)}
              placeholder="New project task..."
              class="min-w-0 flex-1 rounded-lg border border-white/10 bg-[#17191e] px-3 py-2 text-[13px] text-white outline-none focus:border-[#2563eb]"
            />
            <select
              value={newTaskPriority()}
              onChange={(e) => setNewTaskPriority(e.currentTarget.value as ProjectTaskPriority)}
              class="rounded-lg border border-white/10 bg-[#17191e] px-2.5 py-2 text-[12.5px] text-white"
            >
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
              <option value="urgent">Urgent</option>
            </select>
            <button
              type="button"
              onClick={async () => {
                if (!newTaskTitle().trim()) return;
                try {
                  const task = await window.openbot.projects.createTask(
                    {
                      projectId: props.project.id,
                      title: newTaskTitle().trim(),
                      priority: newTaskPriority(),
                    },
                    props.serverId,
                  );
                  setTasks((prev) => [task, ...prev]);
                  setNewTaskTitle("");
                  await refreshEvents();
                } catch (err) {
                  flash(err instanceof Error ? err.message : "Could not create task.");
                }
              }}
              class="rounded-lg bg-[#2563eb] px-4 py-2 text-[12.5px] font-medium text-white hover:bg-[#1d4ed8]"
            >
              Add Task
            </button>
          </div>
          <div class="flex flex-col gap-2">
            <For each={tasks()} fallback={<p class="text-[12.5px] text-[#9ca3af]">No tasks yet.</p>}>
              {(task) => (
                <div class="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#17191e] px-3.5 py-2.5">
                  <div class="min-w-0 flex-1">
                    <div class="text-[13px] font-medium text-white">{task.title}</div>
                    <div class="text-[11px] text-[#9ca3af]">Priority: {task.priority}</div>
                  </div>
                  <select
                    value={task.status}
                    onChange={async (e) => {
                      try {
                        const updated = await window.openbot.projects.updateTask({
                          projectId: props.project.id,
                          taskId: task.id,
                          status: e.currentTarget.value as ProjectTaskStatus,
                        });
                        setTasks((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
                        await refreshEvents();
                      } catch (err) {
                        flash(err instanceof Error ? err.message : "Could not update task.");
                      }
                    }}
                    class="rounded border border-white/10 bg-[#0d0f13] px-2 py-1 text-[11.5px] text-white"
                  >
                    <option value="todo">Todo</option>
                    <option value="in_progress">In Progress</option>
                    <option value="review">Review</option>
                    <option value="done">Done</option>
                    <option value="blocked">Blocked</option>
                  </select>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await window.openbot.projects.deleteTask({ projectId: props.project.id, taskId: task.id });
                        setTasks((prev) => prev.filter((t) => t.id !== task.id));
                      } catch (err) {
                        flash(err instanceof Error ? err.message : "Could not delete task.");
                      }
                    }}
                    class="rounded px-2 py-1 text-[12px] text-[#9ca3af] hover:bg-red-500/20 hover:text-red-200"
                  >
                    ×
                  </button>
                </div>
              )}
            </For>
          </div>
        </Show>

        {/* X-RAY */}
        <Show when={tab() === "xray"}>
          <div class="mb-4 flex items-center justify-between">
            <div>
              <h2 class="text-[14px] font-semibold text-white">Project X-Ray & Dependency Graph</h2>
              <p class="text-[12px] text-[#9ca3af]">Scans entry points, APIs, DB schemas, and scripts (secrets excluded).</p>
            </div>
            <button
              type="button"
              disabled={xrayBusy()}
              onClick={() => void handleRunXRay()}
              class="rounded-lg bg-[#2563eb] px-3.5 py-1.5 text-[12.5px] font-medium text-white hover:bg-[#1d4ed8] disabled:opacity-50"
            >
              {xrayBusy() ? "Scanning…" : "Scan Now"}
            </button>
          </div>
          <Show
            when={xray()}
            fallback={<p class="text-[12.5px] text-[#9ca3af]">Run X-Ray to map this project's architecture.</p>}
          >
            {(report) => (
              <div class="flex flex-col gap-4">
                <div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
                  <div class="rounded-xl border border-white/10 bg-[#17191e] p-3">
                    <div class="text-[11px] text-[#9ca3af]">Files</div>
                    <div class="text-[18px] font-semibold text-white">{report().fileCount}</div>
                  </div>
                  <div class="rounded-xl border border-white/10 bg-[#17191e] p-3">
                    <div class="text-[11px] text-[#9ca3af]">API Files</div>
                    <div class="text-[18px] font-semibold text-white">{report().apiRoutes.length}</div>
                  </div>
                  <div class="rounded-xl border border-white/10 bg-[#17191e] p-3">
                    <div class="text-[11px] text-[#9ca3af]">Schema / DB</div>
                    <div class="text-[18px] font-semibold text-white">{report().schemaFiles.length}</div>
                  </div>
                  <div class="rounded-xl border border-white/10 bg-[#17191e] p-3">
                    <div class="text-[11px] text-[#9ca3af]">Secrets Blocked</div>
                    <div class="text-[18px] font-semibold text-emerald-300">{report().blockedSecretFiles}</div>
                  </div>
                </div>
                <div class="grid gap-3 md:grid-cols-3">
                  <div class="rounded-xl border border-white/10 bg-[#17191e] p-3">
                    <div class="mb-2 text-[12px] font-semibold text-white">Entry Points</div>
                    <For each={report().entryPoints} fallback={<div class="text-[11px] text-[#9ca3af]">None detected</div>}>
                      {(item) => <div class="truncate py-0.5 text-[11.5px] text-[#d1d5db]">{item}</div>}
                    </For>
                  </div>
                  <div class="rounded-xl border border-white/10 bg-[#17191e] p-3">
                    <div class="mb-2 text-[12px] font-semibold text-white">API / Handlers</div>
                    <For each={report().apiRoutes} fallback={<div class="text-[11px] text-[#9ca3af]">None detected</div>}>
                      {(item) => <div class="truncate py-0.5 text-[11.5px] text-[#d1d5db]">{item}</div>}
                    </For>
                  </div>
                  <div class="rounded-xl border border-white/10 bg-[#17191e] p-3">
                    <div class="mb-2 text-[12px] font-semibold text-white">DB Schemas & Migrations</div>
                    <For each={report().schemaFiles} fallback={<div class="text-[11px] text-[#9ca3af]">None detected</div>}>
                      {(item) => <div class="truncate py-0.5 text-[11.5px] text-[#d1d5db]">{item}</div>}
                    </For>
                  </div>
                </div>
              </div>
            )}
          </Show>
        </Show>

        {/* WORKTREES */}
        <Show when={tab() === "worktrees"}>
          <div class="mb-4 flex gap-2">
            <input
              type="text"
              value={newWorktreeName()}
              onInput={(e) => setNewWorktreeName(e.currentTarget.value)}
              placeholder="Worktree branch name (e.g. feat-auth)..."
              class="min-w-0 flex-1 rounded-lg border border-white/10 bg-[#17191e] px-3 py-2 text-[13px] text-white outline-none focus:border-[#2563eb]"
            />
            <button
              type="button"
              onClick={async () => {
                if (!newWorktreeName().trim()) return;
                try {
                  const entry = await window.openbot.projects.createWorktree({
                    projectId: props.project.id,
                    name: newWorktreeName().trim(),
                  });
                  setWorktrees((prev) => [...prev, entry]);
                  setNewWorktreeName("");
                  await refreshEvents();
                  flash(`Created worktree ${entry.branch}`);
                } catch (err) {
                  flash(err instanceof Error ? err.message : "Failed to create worktree.");
                }
              }}
              class="rounded-lg bg-[#2563eb] px-4 py-2 text-[12.5px] font-medium text-white hover:bg-[#1d4ed8]"
            >
              Create Worktree
            </button>
          </div>
          <div class="flex flex-col gap-2">
            <For each={worktrees()} fallback={<p class="text-[12.5px] text-[#9ca3af]">No Git worktrees found.</p>}>
              {(wt) => (
                <div class="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#17191e] px-3.5 py-2.5">
                  <div class="min-w-0 flex-1">
                    <div class="flex items-center gap-2">
                      <span class="text-[13px] font-medium text-white">{wt.branch ?? wt.head}</span>
                      <Show when={wt.isMain}>
                        <span class="rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-[#cbd5e1]">Main</span>
                      </Show>
                    </div>
                    <div class="truncate text-[11px] text-[#9ca3af]">{wt.path}</div>
                  </div>
                  <div class="flex items-center gap-1.5 text-[11px]">
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          setWorktreeDiff(
                            await window.openbot.projects.diffWorktree({
                              projectId: props.project.id,
                              worktreePath: wt.path,
                            }),
                          );
                        } catch (err) {
                          flash(err instanceof Error ? err.message : "Failed to load worktree diff.");
                        }
                      }}
                      class="rounded bg-white/8 px-2.5 py-1 text-[#d1d5db] hover:bg-white/14"
                    >
                      Diff
                    </button>
                    <Show when={!wt.isMain}>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await window.openbot.projects.removeWorktree({
                              projectId: props.project.id,
                              worktreePath: wt.path,
                            });
                            setWorktrees((prev) => prev.filter((item) => item.path !== wt.path));
                            await refreshEvents();
                          } catch (err) {
                            flash(err instanceof Error ? err.message : "Failed to remove worktree.");
                          }
                        }}
                        class="rounded bg-red-500/15 px-2.5 py-1 text-red-200 hover:bg-red-500/25"
                      >
                        Remove
                      </button>
                    </Show>
                  </div>
                </div>
              )}
            </For>
          </div>
          <Show when={worktreeDiff()}>
            {(diff) => (
              <div class="mt-4 rounded-xl border border-white/10 bg-[#0d0f13] p-3 text-[11.5px] font-mono text-[#d1d5db]">
                <div class="mb-2 font-sans text-[12px] font-semibold text-white">Diff: {diff().worktreePath}</div>
                <pre class="whitespace-pre-wrap">{diff().statusLines.join("\n") || "Working tree clean."}</pre>
                <Show when={diff().diffText}>
                  <pre class="mt-2 whitespace-pre-wrap opacity-80">{diff().diffText}</pre>
                </Show>
              </div>
            )}
          </Show>
          <div class="mt-5 rounded-xl border border-white/10 bg-[#17191e] p-3.5">
            <div class="mb-2 text-[12.5px] font-semibold text-white">Inline Review Comments</div>
            <div class="mb-2 flex gap-2">
              <input
                type="text"
                value={commentFile()}
                onInput={(e) => setCommentFile(e.currentTarget.value)}
                placeholder="File path (e.g. src/app.ts)"
                class="w-[200px] rounded-lg border border-white/10 bg-[#0d0f13] px-2.5 py-1.5 text-[12px] text-white"
              />
              <input
                type="text"
                value={commentBody()}
                onInput={(e) => setCommentBody(e.currentTarget.value)}
                placeholder="Review note or requested revision..."
                class="min-w-0 flex-1 rounded-lg border border-white/10 bg-[#0d0f13] px-2.5 py-1.5 text-[12px] text-white"
              />
              <button
                type="button"
                onClick={async () => {
                  if (!commentFile().trim() || !commentBody().trim()) return;
                  try {
                    const created = await window.openbot.projects.addReviewComment({
                      projectId: props.project.id,
                      filePath: commentFile().trim(),
                      body: commentBody().trim(),
                    });
                    setReviewComments((prev) => [created, ...prev]);
                    setCommentBody("");
                    await refreshEvents();
                  } catch (err) {
                    flash(err instanceof Error ? err.message : "Could not add review note.");
                  }
                }}
                class="rounded-lg bg-white/10 px-3 py-1.5 text-[12px] text-white hover:bg-white/16"
              >
                Add Note
              </button>
            </div>
            <For each={reviewComments()}>
              {(c) => (
                <div class="flex items-center justify-between border-t border-white/6 py-1.5 text-[12px]">
                  <div>
                    <span class="font-medium text-[#93c5fd]">{c.filePath}</span>{" "}
                    <span class="text-[#d1d5db]">{c.body}</span>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const updated = await window.openbot.projects.updateReviewComment({
                          projectId: props.project.id,
                          commentId: c.id,
                          status: c.status === "resolved" ? "open" : "resolved",
                        });
                        setReviewComments((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
                      } catch (err) {
                        flash(err instanceof Error ? err.message : "Could not update review note.");
                      }
                    }}
                    class="text-[11px] text-[#9ca3af] hover:text-white"
                  >
                    {c.status}
                  </button>
                </div>
              )}
            </For>
          </div>
        </Show>

        {/* VERIFY */}
        <Show when={tab() === "verify"}>
          <div class="mb-3 flex items-center justify-between">
            <div>
              <h2 class="text-[14px] font-semibold text-white">Self-Verification Pipeline</h2>
              <p class="text-[12px] text-[#9ca3af]">Auto-detected checks run in the project directory with captured pass/fail proof.</p>
            </div>
            <button
              type="button"
              disabled={verifyBusy() || selectedVerifyCommands().length === 0}
              onClick={() => void handleRunVerify()}
              class="rounded-lg bg-[#2563eb] px-4 py-1.5 text-[12.5px] font-medium text-white hover:bg-[#1d4ed8] disabled:opacity-50"
            >
              {verifyBusy() ? "Running…" : "Run Verification"}
            </button>
          </div>
          <div class="mb-4 flex flex-wrap gap-2">
            <For each={verifyCommands()} fallback={<span class="text-[12px] text-[#9ca3af]">No scripts detected.</span>}>
              {(cmd) => {
                const active = () => selectedVerifyCommands().includes(cmd);
                return (
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedVerifyCommands((prev) =>
                        prev.includes(cmd) ? prev.filter((c) => c !== cmd) : [...prev, cmd],
                      )
                    }
                    class={[
                      "rounded-full border px-3 py-1 text-[12px]",
                      active()
                        ? "border-[#2563eb] bg-[#2563eb]/20 text-white"
                        : "border-white/10 bg-[#17191e] text-[#9ca3af]",
                    ].join(" ")}
                  >
                    {cmd}
                  </button>
                );
              }}
            </For>
          </div>
          <div class="flex flex-col gap-3">
            <For each={verifyRuns()} fallback={<p class="text-[12px] text-[#9ca3af]">No verification runs yet.</p>}>
              {(run) => (
                <div class="rounded-xl border border-white/10 bg-[#17191e] p-3.5">
                  <div class="mb-2 flex items-center justify-between text-[12.5px]">
                    <span class={run.status === "passed" ? "font-semibold text-emerald-300" : "font-semibold text-red-300"}>
                      {run.status.toUpperCase()} · {run.durationMs}ms
                    </span>
                    <span class="text-[11px] text-[#9ca3af]">{new Date(run.createdAt).toLocaleString()}</span>
                  </div>
                  <For each={run.results}>
                    {(step) => (
                      <div class="mt-2 rounded-lg bg-[#0d0f13] p-2.5 font-mono text-[11px]">
                        <div class={step.passed ? "text-emerald-300" : "text-red-300"}>
                          {step.passed ? "PASS" : "FAIL"} — {step.command} ({step.durationMs}ms)
                        </div>
                        <Show when={step.output.trim()}>
                          <pre class="mt-1 max-h-40 overflow-y-auto whitespace-pre-wrap text-[#cbd5e1]">{step.output}</pre>
                        </Show>
                      </div>
                    )}
                  </For>
                </div>
              )}
            </For>
          </div>
        </Show>

        {/* DECISIONS */}
        <Show when={tab() === "decisions"}>
          <div class="mb-4 rounded-xl border border-white/10 bg-[#17191e] p-3.5">
            <div class="mb-2 text-[12.5px] font-semibold text-white">Record Decision-Aware Memory</div>
            <div class="flex flex-col gap-2">
              <input
                type="text"
                value={newDecTitle()}
                onInput={(e) => setNewDecTitle(e.currentTarget.value)}
                placeholder="Decision title (e.g. Use SQLite WAL mode)"
                class="rounded-lg border border-white/10 bg-[#0d0f13] px-3 py-1.5 text-[12.5px] text-white"
              />
              <input
                type="text"
                value={newDecText()}
                onInput={(e) => setNewDecText(e.currentTarget.value)}
                placeholder="What was decided?"
                class="rounded-lg border border-white/10 bg-[#0d0f13] px-3 py-1.5 text-[12.5px] text-white"
              />
              <input
                type="text"
                value={newDecRationale()}
                onInput={(e) => setNewDecRationale(e.currentTarget.value)}
                placeholder="Why was it decided?"
                class="rounded-lg border border-white/10 bg-[#0d0f13] px-3 py-1.5 text-[12.5px] text-white"
              />
              <div class="flex justify-end">
                <button
                  type="button"
                  onClick={async () => {
                    if (!newDecTitle().trim() || !newDecText().trim()) return;
                    try {
                      const res = await window.openbot.projects.addDecision({
                        projectId: props.project.id,
                        title: newDecTitle().trim(),
                        decision: newDecText().trim(),
                        rationale: newDecRationale().trim(),
                      });
                      setDecisions((prev) => [res.decision, ...prev]);
                      setConflictWarnings(res.conflicts);
                      setNewDecTitle("");
                      setNewDecText("");
                      setNewDecRationale("");
                      await refreshEvents();
                    } catch (err) {
                      flash(err instanceof Error ? err.message : "Could not save decision.");
                    }
                  }}
                  class="rounded-lg bg-[#2563eb] px-3.5 py-1.5 text-[12px] font-medium text-white hover:bg-[#1d4ed8]"
                >
                  Save Decision
                </button>
              </div>
            </div>
          </div>
          <Show when={conflictWarnings().length > 0}>
            <div class="mb-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[12px] text-amber-200">
              {conflictWarnings().join(" · ")}
            </div>
          </Show>
          <div class="flex flex-col gap-2">
            <For each={decisions()} fallback={<p class="text-[12px] text-[#9ca3af]">No decisions recorded yet.</p>}>
              {(dec) => (
                <div class="rounded-xl border border-white/10 bg-[#17191e] p-3.5">
                  <div class="text-[13px] font-semibold text-white">{dec.title}</div>
                  <div class="mt-1 text-[12.5px] text-[#e5e7eb]">{dec.decision}</div>
                  <Show when={dec.rationale}>
                    <div class="mt-1 text-[11.5px] text-[#9ca3af]">Why: {dec.rationale}</div>
                  </Show>
                </div>
              )}
            </For>
          </div>
        </Show>

        {/* REPLAY & TIMELINE */}
        <Show when={tab() === "replay"}>
          <div class="mb-4 rounded-xl border border-white/10 bg-[#17191e] p-4">
            <div class="mb-2 flex items-center justify-between text-[12.5px]">
              <span class="font-semibold text-white">Project Replay Scrubber</span>
              <span class="text-[#9ca3af]">
                Step {replayEvents().length === 0 ? 0 : replayIndex() + 1} / {replayEvents().length}
              </span>
            </div>
            <Show when={replayEvents().length > 0}>
              <input
                type="range"
                min={0}
                max={Math.max(0, replayEvents().length - 1)}
                value={replayIndex()}
                onInput={(e) => setReplayIndex(Number(e.currentTarget.value))}
                class="w-full accent-[#2563eb]"
              />
            </Show>
            <Show when={activeReplayEvent()}>
              {(evt) => (
                <div class="mt-3 rounded-lg bg-[#0d0f13] p-3 text-[12.5px]">
                  <div class="font-mono text-[11px] text-[#93c5fd]">{evt().kind}</div>
                  <div class="mt-1 text-white">{evt().summary}</div>
                  <div class="mt-1 text-[11px] text-[#9ca3af]">{new Date(evt().createdAt).toLocaleString()}</div>
                </div>
              )}
            </Show>
          </div>
          <div class="flex flex-col gap-1.5">
            <For each={events()} fallback={<p class="text-[12px] text-[#9ca3af]">No activity events yet.</p>}>
              {(evt) => (
                <div class="flex items-center justify-between rounded-lg border border-white/6 bg-[#17191e] px-3 py-2 text-[12px]">
                  <div class="min-w-0 flex-1">
                    <span class="mr-2 font-mono text-[10.5px] text-[#93c5fd]">{evt.kind}</span>
                    <span class="text-[#e5e7eb]">{evt.summary}</span>
                  </div>
                  <span class="shrink-0 text-[10.5px] text-[#9ca3af]">
                    {new Date(evt.createdAt).toLocaleTimeString()}
                  </span>
                </div>
              )}
            </For>
          </div>
        </Show>

        {/* PERMISSIONS & BLUEPRINT */}
        <Show when={tab() === "permissions"}>
          <div class="grid gap-4 lg:grid-cols-2">
            <div>
              <LocalPermissionsPicker
                value={props.project.guardrailPreset}
                onChange={(preset) => void updateProject({ guardrailPreset: preset })}
                turboGrant={turboGrant()}
                onGrantTemporaryTurbo={(mins) => void handleGrantTurbo(mins)}
                onRevokeTurbo={() => void handleRevokeTurbo()}
              />
              <div class="mt-4 rounded-xl border border-white/10 bg-[#17191e] p-3.5">
                <div class="mb-2 text-[12.5px] font-semibold text-white">Auto Mode Risk & Policy Tester</div>
                <div class="flex gap-2">
                  <input
                    type="text"
                    value={policyTestInput()}
                    onInput={(e) => setPolicyTestInput(e.currentTarget.value)}
                    placeholder="Test a command or path (e.g. .env, git push --force)"
                    class="min-w-0 flex-1 rounded-lg border border-white/10 bg-[#0d0f13] px-2.5 py-1.5 text-[12px] text-white"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const isPath = /[\\/]|\.env|\.pem|\.key/i.test(policyTestInput());
                        setPolicyEval(
                          await window.openbot.projects.evaluateAction({
                            projectId: props.project.id,
                            targetKind: isPath ? "path" : "command",
                            target: policyTestInput(),
                          }),
                        );
                      } catch (err) {
                        flash(err instanceof Error ? err.message : "Policy evaluation failed.");
                      }
                    }}
                    class="rounded-lg bg-[#2563eb] px-3 py-1.5 text-[12px] font-medium text-white"
                  >
                    Test
                  </button>
                </div>
                <Show when={policyEval()}>
                  {(res) => (
                    <div class="mt-2.5 rounded-lg bg-[#0d0f13] p-2.5 text-[12px]">
                      <div class="font-semibold uppercase text-white">
                        Decision: {res().decision}
                        <Show when={res().risk}> ({res().risk})</Show>
                        <Show when={res().secretBlocked}> · SECRET FIREWALL</Show>
                      </div>
                      <div class="mt-0.5 text-[#9ca3af]">{res().reason}</div>
                    </div>
                  )}
                </Show>
              </div>
            </div>

            <div class="flex flex-col gap-4">
              <div class="rounded-xl border border-white/10 bg-[#17191e] p-3.5">
                <div class="mb-2 text-[12.5px] font-semibold text-white">
                  Permission Rules (Deny &gt; Ask &gt; Allow)
                </div>
                <div class="mb-2.5 flex gap-1.5">
                  <select
                    value={newRuleEffect()}
                    onChange={(e) => setNewRuleEffect(e.currentTarget.value as ProjectRuleEffect)}
                    class="rounded border border-white/10 bg-[#0d0f13] px-2 py-1 text-[12px] text-white"
                  >
                    <option value="deny">Deny</option>
                    <option value="ask">Ask</option>
                    <option value="allow">Allow</option>
                  </select>
                  <select
                    value={newRuleTarget()}
                    onChange={(e) => setNewRuleTarget(e.currentTarget.value as ProjectRuleTargetKind)}
                    class="rounded border border-white/10 bg-[#0d0f13] px-2 py-1 text-[12px] text-white"
                  >
                    <option value="command">Command</option>
                    <option value="path">Path</option>
                    <option value="url">URL</option>
                    <option value="mcp">MCP</option>
                  </select>
                  <input
                    type="text"
                    value={newRulePattern()}
                    onInput={(e) => setNewRulePattern(e.currentTarget.value)}
                    placeholder="Pattern (e.g. rm -rf)"
                    class="min-w-0 flex-1 rounded border border-white/10 bg-[#0d0f13] px-2 py-1 text-[12px] text-white"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      if (!newRulePattern().trim()) return;
                      try {
                        const created = await window.openbot.projects.addRule({
                          projectId: props.project.id,
                          effect: newRuleEffect(),
                          targetKind: newRuleTarget(),
                          pattern: newRulePattern().trim(),
                        });
                        setRules((prev) => [created, ...prev]);
                        setNewRulePattern("");
                        await refreshEvents();
                      } catch (err) {
                        flash(err instanceof Error ? err.message : "Could not add rule.");
                      }
                    }}
                    class="rounded bg-[#2563eb] px-3 py-1 text-[12px] font-medium text-white"
                  >
                    Add
                  </button>
                </div>
                <For each={rules()} fallback={<p class="text-[11.5px] text-[#9ca3af]">No custom rules yet.</p>}>
                  {(rule) => (
                    <div class="flex items-center justify-between border-t border-white/6 py-1.5 text-[12px]">
                      <div>
                        <span class="mr-2 rounded bg-white/10 px-1.5 py-0.5 text-[10px] uppercase">{rule.effect}</span>
                        <span class="mr-2 text-[#9ca3af]">{rule.targetKind}</span>
                        <span class="font-mono text-white">{rule.pattern}</span>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await window.openbot.projects.deleteRule({
                              projectId: props.project.id,
                              ruleId: rule.id,
                            });
                            setRules((prev) => prev.filter((r) => r.id !== rule.id));
                          } catch (err) {
                            flash(err instanceof Error ? err.message : "Could not delete rule.");
                          }
                        }}
                        class="text-[#9ca3af] hover:text-red-300"
                      >
                        ×
                      </button>
                    </div>
                  )}
                </For>
              </div>

              <div class="rounded-xl border border-white/10 bg-[#17191e] p-3.5">
                <div class="mb-2 flex items-center justify-between">
                  <span class="text-[12.5px] font-semibold text-white">Zero-Secret .sparkproject Blueprint</span>
                  <div class="flex gap-1.5">
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const bp: SparkProjectBlueprint = await window.openbot.projects.exportBlueprint({
                            projectId: props.project.id,
                          });
                          setBlueprintJson(JSON.stringify(bp, null, 2));
                          flash("Blueprint exported (zero secrets).");
                        } catch (err) {
                          flash(err instanceof Error ? err.message : "Failed to export blueprint.");
                        }
                      }}
                      class="rounded bg-white/10 px-2.5 py-1 text-[11px] text-white hover:bg-white/16"
                    >
                      Export
                    </button>
                  </div>
                </div>
                <Show when={blueprintJson()}>
                  <textarea
                    readonly
                    value={blueprintJson()}
                    rows={6}
                    class="w-full rounded-lg border border-white/10 bg-[#0d0f13] p-2 font-mono text-[10.5px] text-[#d1d5db]"
                  />
                </Show>
              </div>
            </div>
          </div>
        </Show>
      </div>

      {/* Live Bottom Context Bar */}
      <ProjectContextBar
        project={props.project}
        turboGrant={turboGrant()}
        draft={draft()}
        onDraftChange={(val) => {
          setDraft(val);
          void window.openbot.projects
            .saveContextState({ projectId: props.project.id, lastPromptDraft: val })
            .catch(() => undefined);
        }}
        onChangeMode={(mode) => void updateProject({ defaultMode: mode })}
        onChangePreset={(preset) => void updateProject({ guardrailPreset: preset })}
        onGrantTemporaryTurbo={(mins) => void handleGrantTurbo(mins)}
        onRevokeTurbo={() => void handleRevokeTurbo()}
        onSubmitIntent={(text, intent) => void handleVoiceIntent(text, intent)}
        onStartAgentChat={props.onStartAgentChat}
      />
    </div>
  );
}
