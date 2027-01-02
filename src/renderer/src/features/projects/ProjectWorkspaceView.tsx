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
import {
  ProjectExplorerPanel,
  ProjectKnowledgePanel,
  ProjectObjectivesPanel,
  ProjectSessionsPanel,
} from "./ProjectPlatformPanels";
import "./projects.css";

type MainTab = "overview" | "files" | "work" | "memory" | "settings";
type FilesSub = "browse" | "xray";
type WorkSub = "tasks" | "objectives" | "verify";
type MemorySub = "sessions" | "decisions" | "knowledge" | "replay";
type SettingsSub = "permissions" | "worktrees" | "rules";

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

const MAIN_TABS: ReadonlyArray<{ id: MainTab; label: string }> = [
  { id: "overview", label: "Overview" },
  { id: "files", label: "Files" },
  { id: "work", label: "Work" },
  { id: "memory", label: "Memory" },
  { id: "settings", label: "Settings" },
];

export function ProjectWorkspaceView(props: ProjectWorkspaceViewProps) {
  const [tab, setTab] = createSignal<MainTab>("overview");
  const [filesSub, setFilesSub] = createSignal<FilesSub>("browse");
  const [workSub, setWorkSub] = createSignal<WorkSub>("tasks");
  const [memorySub, setMemorySub] = createSignal<MemorySub>("sessions");
  const [settingsSub, setSettingsSub] = createSignal<SettingsSub>("permissions");
  const [headerMenuOpen, setHeaderMenuOpen] = createSignal(false);
  const [confirmArchive, setConfirmArchive] = createSignal(false);
  const [statusMessage, setStatusMessage] = createSignal<string | null>(null);
  const [draft, setDraft] = createSignal("");
  let statusTimer: number | undefined;
  let loadSeq = 0;

  onCleanup(() => {
    if (statusTimer !== undefined) window.clearTimeout(statusTimer);
  });

  createEffect(
    () => headerMenuOpen(),
    (open) => {
      if (!open) return;
      const onPointerDown = (e: MouseEvent) => {
        const target = e.target as HTMLElement | null;
        if (target?.closest?.(".proj-menu-anchor")) return;
        setHeaderMenuOpen(false);
      };
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === "Escape") setHeaderMenuOpen(false);
      };
      window.addEventListener("mousedown", onPointerDown);
      window.addEventListener("keydown", onKeyDown);
      return () => {
        window.removeEventListener("mousedown", onPointerDown);
        window.removeEventListener("keydown", onKeyDown);
      };
    },
  );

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
  const openTasks = createMemo(() => tasks().filter((t) => t.status !== "done"));

  const flash = (msg: string) => {
    if (statusTimer !== undefined) window.clearTimeout(statusTimer);
    setStatusMessage(msg);
    statusTimer = window.setTimeout(() => {
      if (statusMessage() === msg) setStatusMessage(null);
      statusTimer = undefined;
    }, 3500);
  };

  function applyLegacyTab(raw: string) {
    switch (raw) {
      case "explorer":
      case "files":
        setTab("files");
        setFilesSub("browse");
        break;
      case "xray":
        setTab("files");
        setFilesSub("xray");
        break;
      case "tasks":
      case "work":
        setTab("work");
        setWorkSub("tasks");
        break;
      case "objectives":
        setTab("work");
        setWorkSub("objectives");
        break;
      case "verify":
        setTab("work");
        setWorkSub("verify");
        break;
      case "sessions":
      case "memory":
        setTab("memory");
        setMemorySub("sessions");
        break;
      case "decisions":
        setTab("memory");
        setMemorySub("decisions");
        break;
      case "knowledge":
        setTab("memory");
        setMemorySub("knowledge");
        break;
      case "replay":
        setTab("memory");
        setMemorySub("replay");
        break;
      case "worktrees":
        setTab("settings");
        setSettingsSub("worktrees");
        break;
      case "permissions":
      case "settings":
        setTab("settings");
        setSettingsSub("permissions");
        break;
      default:
        setTab("overview");
    }
  }

  async function loadAll(projectId: string) {
    const reqId = ++loadSeq;
    const api = window.openbot.projects;
    const sid = props.serverId;
    const [ctx, taskList, eventList, decList, ruleList, grant, report, wtList, cmds, runs, comments] =
      await Promise.all([
        api.getContextState({ projectId }, sid).catch(() => null),
        api.listTasks({ projectId }, sid).catch(() => []),
        api.listEvents({ projectId }, sid).catch(() => []),
        api.listDecisions({ projectId }, sid).catch(() => []),
        api.listRules({ projectId }, sid).catch(() => []),
        api.getTurboGrant({ projectId }, sid).catch(() => null),
        api.getXRay({ projectId }, sid).catch(() => null),
        api.listWorktrees({ projectId }, sid).catch(() => []),
        api.detectVerificationCommands({ projectId }, sid).catch(() => []),
        api.listVerificationRuns({ projectId }, sid).catch(() => []),
        api.listReviewComments({ projectId }, sid).catch(() => []),
      ]);
    if (reqId !== loadSeq || props.project.id !== projectId) return;
    if (ctx) {
      applyLegacyTab(ctx.activeTab);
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
      setHeaderMenuOpen(false);
      setConflictWarnings([]);
      setPolicyEval(null);
      setBlueprintJson("");
      void loadAll(projectId);
      const handleFocus = () => {
        if (props.project.id === projectId) void loadAll(projectId);
      };
      window.addEventListener("focus", handleFocus);
      return () => window.removeEventListener("focus", handleFocus);
    },
  );

  const switchTab = (next: MainTab, persistKey?: string) => {
    setTab(next);
    void window.openbot.projects
      .saveContextState({ projectId: props.project.id, activeTab: persistKey ?? next }, props.serverId)
      .catch(() => undefined);
  };

  const refreshEvents = async () => {
    const list = await window.openbot.projects
      .listEvents({ projectId: props.project.id }, props.serverId)
      .catch(() => []);
    setEvents(list);
    setReplayIndex(Math.max(0, list.length - 1));
  };

  const updateProject = async (patch: {
    defaultMode?: ProjectExecutionMode;
    guardrailPreset?: ProjectGuardrailPreset;
    lifecycleStage?: ProjectLifecycleStage;
  }) => {
    try {
      const updated = await window.openbot.projects.update({ projectId: props.project.id, ...patch }, props.serverId);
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
      const report = await window.openbot.projects.runXRay({ projectId: props.project.id }, props.serverId);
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
      const run = await window.openbot.projects.runVerification(
        { projectId: props.project.id, commands: cmds },
        props.serverId,
      );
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
      setTab("files");
      setFilesSub("xray");
      await handleRunXRay();
    } else if (intent.action === "run-verify") {
      setTab("work");
      setWorkSub("verify");
      await handleRunVerify();
    } else if (intent.action === "create-worktree") {
      setTab("settings");
      setSettingsSub("worktrees");
      flash("Enter a branch name to create an isolated Git worktree.");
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
      const grant = await window.openbot.projects.grantTemporaryTurbo(
        { projectId: props.project.id, durationMinutes: minutes },
        props.serverId,
      );
      setTurboGrant(grant);
      const updated = await window.openbot.projects.get({ projectId: props.project.id }, props.serverId);
      if (updated) props.onProjectUpdated(updated);
      await refreshEvents();
      flash(`Temporary Turbo enabled for ${minutes} min.`);
    } catch (err) {
      flash(err instanceof Error ? err.message : "Could not enable Temporary Turbo.");
    }
  };

  const handleRevokeTurbo = async () => {
    try {
      await window.openbot.projects.revokeTurbo({ projectId: props.project.id }, props.serverId);
      setTurboGrant(null);
      const updated = await window.openbot.projects.get({ projectId: props.project.id }, props.serverId);
      if (updated) props.onProjectUpdated(updated);
      await refreshEvents();
      flash("Reverted from Temporary Turbo.");
    } catch (err) {
      flash(err instanceof Error ? err.message : "Could not revoke Temporary Turbo.");
    }
  };

  const rightPad = () => (props.dockInset ? "76px" : "24px");

  return (
    <div class="proj-shell">
      {/* Calm Header */}
      <header class="proj-header" style={{ "padding-right": rightPad(), "border-bottom": "none", "padding-bottom": "8px" }}>
        <div class="min-w-0">
          <div class="flex items-center gap-2.5">
            <h1 class="proj-title">{props.project.name}</h1>
            <span
              class="inline-flex items-center gap-1.5 text-[12px] capitalize"
              style={{ color: "var(--spark-text-muted)" }}
            >
              <span
                class="h-1.5 w-1.5 rounded-full"
                style={{
                  background:
                    props.project.lifecycleStage === "active"
                      ? "var(--spark-success)"
                      : props.project.lifecycleStage === "paused"
                        ? "var(--spark-warning)"
                        : "var(--spark-text-dim)",
                }}
              />
              {props.project.lifecycleStage}
            </span>
            <Show when={props.project.folders.some((f) => !f.found)}>
              <span class="proj-badge proj-badge-danger">Missing folder</span>
            </Show>
          </div>
          <div class="proj-subtitle">
            {props.project.primaryFolderPath ?? "No folder attached yet"}
          </div>
        </div>

        <div class="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={props.onStartAgentChat}
            class="proj-btn proj-btn-sm rounded-full"
          >
            New chat
          </button>
          <Show when={props.onOpenBossBot}>
            <button
              type="button"
              onClick={() => props.onOpenBossBot?.()}
              class="proj-btn proj-btn-primary proj-btn-sm rounded-full px-3.5"
            >
              Ask Boss Bot
            </button>
          </Show>

          <div class="proj-menu-anchor">
            <button
              type="button"
              aria-label="Project options"
              onClick={() => setHeaderMenuOpen((o) => !o)}
              class="proj-btn proj-btn-ghost proj-btn-sm"
              style={{ width: "30px", height: "30px", padding: 0 }}
            >
              <svg viewBox="0 0 16 16" width="15" height="15" fill="currentColor" aria-hidden="true">
                <circle cx="3.5" cy="8" r="1.2" />
                <circle cx="8" cy="8" r="1.2" />
                <circle cx="12.5" cy="8" r="1.2" />
              </svg>
            </button>

            <Show when={headerMenuOpen()}>
              <div class="proj-menu">
                <button
                  type="button"
                  class="proj-menu-item"
                  onClick={() => {
                    setHeaderMenuOpen(false);
                    void loadAll(props.project.id);
                    flash("Refreshed.");
                  }}
                >
                  Refresh data
                </button>
                <button
                  type="button"
                  class="proj-menu-item"
                  disabled={xrayBusy()}
                  onClick={() => {
                    setHeaderMenuOpen(false);
                    setTab("files");
                    setFilesSub("xray");
                    void handleRunXRay();
                  }}
                >
                  {xrayBusy() ? "Scanning…" : "Run X-Ray scan"}
                </button>
                <button
                  type="button"
                  class="proj-menu-item"
                  onClick={() => {
                    setHeaderMenuOpen(false);
                    void handleAddFolder();
                  }}
                >
                  Add folder…
                </button>
                <div class="proj-menu-sep" />
                <div class="px-2.5 py-1 text-[11px] font-medium" style={{ color: "var(--spark-text-dim)" }}>
                  Stage
                </div>
                <For each={["planning", "active", "paused", "maintenance"] as const}>
                  {(stage) => (
                    <button
                      type="button"
                      class="proj-menu-item capitalize"
                      onClick={() => {
                        setHeaderMenuOpen(false);
                        void updateProject({ lifecycleStage: stage });
                      }}
                    >
                      <span>{stage}</span>
                      <Show when={props.project.lifecycleStage === stage}>
                        <span style={{ color: "var(--spark-text-primary)" }}>✓</span>
                      </Show>
                    </button>
                  )}
                </For>
                <Show when={props.onArchiveProject}>
                  <div class="proj-menu-sep" />
                  <Show
                    when={confirmArchive()}
                    fallback={
                      <button
                        type="button"
                        class="proj-menu-item proj-menu-danger"
                        onClick={() => setConfirmArchive(true)}
                      >
                        Archive project
                      </button>
                    }
                  >
                    <button
                      type="button"
                      class="proj-menu-item proj-menu-danger"
                      onClick={() => {
                        setConfirmArchive(false);
                        setHeaderMenuOpen(false);
                        props.onArchiveProject?.();
                      }}
                    >
                      Confirm archive
                    </button>
                  </Show>
                </Show>
                <div class="proj-menu-sep" />
                <button
                  type="button"
                  class="proj-menu-item"
                  onClick={() => {
                    setHeaderMenuOpen(false);
                    props.onClose();
                  }}
                >
                  Close workspace
                </button>
              </div>
            </Show>
          </div>
        </div>
      </header>

      {/* Clean 5-tab underline bar — zero overflow, zero clipping */}
      <nav class="proj-tab-underline" style={{ "padding-right": rightPad() }}>
        <For each={MAIN_TABS}>
          {(item) => (
            <button
              type="button"
              data-active={tab() === item.id ? "true" : "false"}
              onClick={() => switchTab(item.id)}
              class="proj-tab-u"
            >
              <span>{item.label}</span>
              <Show when={item.id === "work" && openTasks().length > 0}>
                <span class="text-[11.5px] tabular-nums" style={{ color: "var(--spark-text-dim)" }}>
                  {openTasks().length}
                </span>
              </Show>
            </button>
          )}
        </For>
        <Show when={statusMessage()}>
          <span
            class="ml-auto shrink-0 text-[12px]"
            style={{ color: "var(--spark-success-text)" }}
          >
            {statusMessage()}
          </span>
        </Show>
      </nav>

      {/* Main Content */}
      <div class="proj-body" style={{ "padding-right": rightPad() }}>
        <div class="proj-inner">
          {/* ═══════════ OVERVIEW ═══════════ */}
          <Show when={tab() === "overview"}>
            {/* Compact inline stat strip */}
            <div class="proj-stat-strip">
              <button
                type="button"
                onClick={() => {
                  setTab("files");
                  setFilesSub("browse");
                }}
                class="proj-stat-cell"
              >
                <div class="proj-kpi-label">Folders</div>
                <div class="proj-kpi-value" style={{ "font-size": "22px" }}>
                  {props.project.folders.length}
                </div>
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab("work");
                  setWorkSub("tasks");
                }}
                class="proj-stat-cell"
              >
                <div class="proj-kpi-label">Open tasks</div>
                <div class="proj-kpi-value" style={{ "font-size": "22px" }}>
                  {openTasks().length}
                </div>
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab("memory");
                  setMemorySub("decisions");
                }}
                class="proj-stat-cell"
              >
                <div class="proj-kpi-label">Decisions</div>
                <div class="proj-kpi-value" style={{ "font-size": "22px" }}>
                  {decisions().length}
                </div>
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab("memory");
                  setMemorySub("replay");
                }}
                class="proj-stat-cell"
              >
                <div class="proj-kpi-label">Events</div>
                <div class="proj-kpi-value" style={{ "font-size": "22px" }}>
                  {events().length}
                </div>
              </button>
            </div>

            {/* Folders grouped list */}
            <div class="mb-2.5 flex items-center justify-between">
              <h2 class="proj-section-title">Folders</h2>
              <button type="button" onClick={() => void handleAddFolder()} class="proj-btn proj-btn-ghost proj-btn-sm">
                + Add folder
              </button>
            </div>
            <div class="proj-group mb-7">
              <For
                each={props.project.folders}
                fallback={
                  <div class="proj-group-row">
                    <span class="text-[13px]" style={{ color: "var(--spark-text-muted)" }}>
                      No folders attached yet.
                    </span>
                  </div>
                }
              >
                {(folder) => (
                  <div class="proj-group-row">
                    <div class="min-w-0 flex-1">
                      <div class="flex flex-wrap items-center gap-2">
                        <span class="text-[14px] font-medium" style={{ color: "var(--spark-text-primary)" }}>
                          {folder.name}
                        </span>
                        <Show when={folder.isPrimary}>
                          <span class="proj-badge">Primary</span>
                        </Show>
                        <Show when={folder.accessMode === "read-only"}>
                          <span class="proj-badge">Read-only</span>
                        </Show>
                        <Show when={!folder.found}>
                          <span class="proj-badge proj-badge-danger">Missing</span>
                        </Show>
                        <Show when={folder.trusted}>
                          <span class="proj-badge proj-badge-success">Trusted</span>
                        </Show>
                      </div>
                      <div class="mt-0.5 truncate text-[12.5px]" style={{ color: "var(--spark-text-muted)" }}>
                        {folder.path}
                      </div>
                    </div>
                    <div class="flex flex-wrap items-center gap-1.5">
                      <Show when={!folder.found}>
                        <button
                          type="button"
                          onClick={() => void handleAddFolder()}
                          class="proj-btn proj-btn-sm"
                        >
                          Locate…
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
                          class="proj-btn proj-btn-ghost proj-btn-sm"
                        >
                          Make primary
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
                        class="proj-btn proj-btn-ghost proj-btn-sm"
                      >
                        {folder.accessMode === "read-write" ? "Read-only" : "Read-write"}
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
                          class="proj-btn proj-btn-sm"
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
                        class="proj-btn proj-btn-ghost proj-btn-sm"
                        style={{ color: "var(--spark-text-dim)" }}
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                )}
              </For>
            </div>

            {/* Clean 2-column snapshot: Open tasks + Recent activity */}
            <div class="grid gap-5 md:grid-cols-2">
              <div>
                <div class="mb-2.5 flex items-center justify-between">
                  <h2 class="proj-section-title">Open tasks</h2>
                  <button
                    type="button"
                    onClick={() => {
                      setTab("work");
                      setWorkSub("tasks");
                    }}
                    class="proj-btn proj-btn-ghost proj-btn-sm"
                  >
                    View all
                  </button>
                </div>
                <div class="proj-group">
                  <For
                    each={openTasks().slice(0, 4)}
                    fallback={
                      <div class="proj-group-row">
                        <span class="text-[13px]" style={{ color: "var(--spark-text-muted)" }}>
                          No open tasks. Ask Boss Bot to plan something.
                        </span>
                      </div>
                    }
                  >
                    {(task) => (
                      <div class="proj-group-row py-2.5">
                        <span
                          class="min-w-0 flex-1 truncate text-[13.5px]"
                          style={{ color: "var(--spark-text-primary)" }}
                        >
                          {task.title}
                        </span>
                        <span class="proj-badge capitalize">{task.status.replace("_", " ")}</span>
                      </div>
                    )}
                  </For>
                </div>
              </div>

              <div>
                <div class="mb-2.5 flex items-center justify-between">
                  <h2 class="proj-section-title">Recent activity</h2>
                  <button
                    type="button"
                    onClick={() => {
                      setTab("memory");
                      setMemorySub("replay");
                    }}
                    class="proj-btn proj-btn-ghost proj-btn-sm"
                  >
                    Timeline
                  </button>
                </div>
                <div class="proj-group">
                  <For
                    each={events().slice(0, 4)}
                    fallback={
                      <div class="proj-group-row">
                        <span class="text-[13px]" style={{ color: "var(--spark-text-muted)" }}>
                          No activity recorded yet.
                        </span>
                      </div>
                    }
                  >
                    {(evt) => (
                      <div class="proj-group-row py-2.5">
                        <span
                          class="min-w-0 flex-1 truncate text-[13px]"
                          style={{ color: "var(--spark-text-secondary)" }}
                        >
                          {evt.summary}
                        </span>
                        <span class="shrink-0 text-[11.5px] tabular-nums" style={{ color: "var(--spark-text-dim)" }}>
                          {new Date(evt.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                        </span>
                      </div>
                    )}
                  </For>
                </div>
              </div>
            </div>
          </Show>

          {/* ═══════════ FILES (Explorer + X-Ray) ═══════════ */}
          <Show when={tab() === "files"}>
            <div class="proj-seg">
              <button
                type="button"
                data-active={filesSub() === "browse" ? "true" : "false"}
                onClick={() => setFilesSub("browse")}
                class="proj-seg-btn"
              >
                Browse
              </button>
              <button
                type="button"
                data-active={filesSub() === "xray" ? "true" : "false"}
                onClick={() => setFilesSub("xray")}
                class="proj-seg-btn"
              >
                Architecture (X-Ray)
              </button>
            </div>

            <Show when={filesSub() === "browse"}>
              <ProjectExplorerPanel project={props.project} flash={flash} />
            </Show>

            <Show when={filesSub() === "xray"}>
              <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 class="proj-section-title">Project X-Ray</h2>
                  <p class="proj-section-desc">
                    Maps entry points, API files, and DB schemas (secrets excluded).
                  </p>
                </div>
                <button
                  type="button"
                  disabled={xrayBusy()}
                  onClick={() => void handleRunXRay()}
                  class="proj-btn proj-btn-primary proj-btn-sm rounded-full px-4"
                >
                  {xrayBusy() ? "Scanning…" : "Scan now"}
                </button>
              </div>
              <Show
                when={xray()}
                fallback={
                  <div class="proj-card text-[13px]" style={{ color: "var(--spark-text-muted)" }}>
                    Run X-Ray to inspect this project's structure.
                  </div>
                }
              >
                {(report) => (
                  <div class="flex flex-col gap-4">
                    <div class="proj-stat-strip" style={{ "margin-bottom": "4px" }}>
                      <div class="proj-stat-cell" style={{ cursor: "default" }}>
                        <div class="proj-kpi-label">Files</div>
                        <div class="proj-kpi-value" style={{ "font-size": "20px" }}>{report().fileCount}</div>
                      </div>
                      <div class="proj-stat-cell" style={{ cursor: "default" }}>
                        <div class="proj-kpi-label">API files</div>
                        <div class="proj-kpi-value" style={{ "font-size": "20px" }}>{report().apiRoutes.length}</div>
                      </div>
                      <div class="proj-stat-cell" style={{ cursor: "default" }}>
                        <div class="proj-kpi-label">Schema / DB</div>
                        <div class="proj-kpi-value" style={{ "font-size": "20px" }}>{report().schemaFiles.length}</div>
                      </div>
                      <div class="proj-stat-cell" style={{ cursor: "default" }}>
                        <div class="proj-kpi-label">Secrets blocked</div>
                        <div
                          class="proj-kpi-value"
                          style={{ "font-size": "20px", color: "var(--spark-success-text)" }}
                        >
                          {report().blockedSecretFiles}
                        </div>
                      </div>
                    </div>
                    <div class="grid gap-3 md:grid-cols-3">
                      <div class="proj-card">
                        <div class="mb-2 text-[13px] font-semibold">Entry points</div>
                        <For
                          each={report().entryPoints}
                          fallback={<div class="text-[12.5px]" style={{ color: "var(--spark-text-muted)" }}>None detected</div>}
                        >
                          {(item) => <div class="truncate py-0.5 text-[12.5px]" style={{ color: "var(--spark-text-secondary)" }}>{item}</div>}
                        </For>
                      </div>
                      <div class="proj-card">
                        <div class="mb-2 text-[13px] font-semibold">API / Handlers</div>
                        <For
                          each={report().apiRoutes}
                          fallback={<div class="text-[12.5px]" style={{ color: "var(--spark-text-muted)" }}>None detected</div>}
                        >
                          {(item) => <div class="truncate py-0.5 text-[12.5px]" style={{ color: "var(--spark-text-secondary)" }}>{item}</div>}
                        </For>
                      </div>
                      <div class="proj-card">
                        <div class="mb-2 text-[13px] font-semibold">DB schemas</div>
                        <For
                          each={report().schemaFiles}
                          fallback={<div class="text-[12.5px]" style={{ color: "var(--spark-text-muted)" }}>None detected</div>}
                        >
                          {(item) => <div class="truncate py-0.5 text-[12.5px]" style={{ color: "var(--spark-text-secondary)" }}>{item}</div>}
                        </For>
                      </div>
                    </div>
                  </div>
                )}
              </Show>
            </Show>
          </Show>

          {/* ═══════════ WORK (Tasks + Objectives + Verify) ═══════════ */}
          <Show when={tab() === "work"}>
            <div class="proj-seg">
              <button
                type="button"
                data-active={workSub() === "tasks" ? "true" : "false"}
                onClick={() => setWorkSub("tasks")}
                class="proj-seg-btn"
              >
                Tasks ({tasks().length})
              </button>
              <button
                type="button"
                data-active={workSub() === "objectives" ? "true" : "false"}
                onClick={() => setWorkSub("objectives")}
                class="proj-seg-btn"
              >
                Objectives
              </button>
              <button
                type="button"
                data-active={workSub() === "verify" ? "true" : "false"}
                onClick={() => setWorkSub("verify")}
                class="proj-seg-btn"
              >
                Verify
              </button>
            </div>

            <Show when={workSub() === "tasks"}>
              <div class="mb-4 flex flex-wrap gap-2">
                <input
                  type="text"
                  value={newTaskTitle()}
                  onInput={(e) => setNewTaskTitle(e.currentTarget.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && newTaskTitle().trim()) {
                      void (async () => {
                        try {
                          const task = await window.openbot.projects.createTask(
                            { projectId: props.project.id, title: newTaskTitle().trim(), priority: newTaskPriority() },
                            props.serverId,
                          );
                          setTasks((prev) => [task, ...prev]);
                          setNewTaskTitle("");
                          await refreshEvents();
                        } catch (err) {
                          flash(err instanceof Error ? err.message : "Could not create task.");
                        }
                      })();
                    }
                  }}
                  placeholder="Add a task…"
                  class="proj-input flex-1"
                />
                <select
                  value={newTaskPriority()}
                  onChange={(e) => setNewTaskPriority(e.currentTarget.value as ProjectTaskPriority)}
                  class="proj-select"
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
                        { projectId: props.project.id, title: newTaskTitle().trim(), priority: newTaskPriority() },
                        props.serverId,
                      );
                      setTasks((prev) => [task, ...prev]);
                      setNewTaskTitle("");
                      await refreshEvents();
                    } catch (err) {
                      flash(err instanceof Error ? err.message : "Could not create task.");
                    }
                  }}
                  class="proj-btn proj-btn-primary rounded-full px-4"
                >
                  Add
                </button>
              </div>
              <div class="proj-group">
                <For
                  each={tasks()}
                  fallback={
                    <div class="proj-group-row">
                      <span class="text-[13px]" style={{ color: "var(--spark-text-muted)" }}>
                        No tasks yet.
                      </span>
                    </div>
                  }
                >
                  {(task) => (
                    <div class="proj-group-row">
                      <div class="min-w-0 flex-1">
                        <div class="text-[14px] font-medium" style={{ color: "var(--spark-text-primary)" }}>
                          {task.title}
                        </div>
                        <div class="mt-0.5 text-[12px] capitalize" style={{ color: "var(--spark-text-muted)" }}>
                          {task.priority} priority
                        </div>
                      </div>
                      <div class="flex items-center gap-2">
                        <select
                          value={task.status}
                          onChange={async (e) => {
                            try {
                              const updated = await window.openbot.projects.updateTask(
                                {
                                  projectId: props.project.id,
                                  taskId: task.id,
                                  status: e.currentTarget.value as ProjectTaskStatus,
                                },
                                props.serverId,
                              );
                              setTasks((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
                              await refreshEvents();
                            } catch (err) {
                              flash(err instanceof Error ? err.message : "Could not update task.");
                            }
                          }}
                          class="proj-select text-[12.5px]"
                          style={{ padding: "5px 8px" }}
                        >
                          <option value="todo">Todo</option>
                          <option value="in_progress">In Progress</option>
                          <option value="review">Review</option>
                          <option value="done">Done</option>
                          <option value="blocked">Blocked</option>
                        </select>
                        <button
                          type="button"
                          aria-label="Delete task"
                          onClick={async () => {
                            try {
                              await window.openbot.projects.deleteTask(
                                { projectId: props.project.id, taskId: task.id },
                                props.serverId,
                              );
                              setTasks((prev) => prev.filter((t) => t.id !== task.id));
                            } catch (err) {
                              flash(err instanceof Error ? err.message : "Could not delete task.");
                            }
                          }}
                          class="proj-btn proj-btn-ghost proj-btn-sm"
                          style={{ color: "var(--spark-text-dim)" }}
                        >
                          ×
                        </button>
                      </div>
                    </div>
                  )}
                </For>
              </div>
            </Show>

            <Show when={workSub() === "objectives"}>
              <ProjectObjectivesPanel
                project={props.project}
                serverId={props.serverId}
                flash={flash}
                onTasksChanged={() => void loadAll(props.project.id)}
              />
            </Show>

            <Show when={workSub() === "verify"}>
              <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 class="proj-section-title">Verification</h2>
                  <p class="proj-section-desc">Run detected checks and capture pass/fail output.</p>
                </div>
                <button
                  type="button"
                  disabled={verifyBusy() || selectedVerifyCommands().length === 0}
                  onClick={() => void handleRunVerify()}
                  class="proj-btn proj-btn-primary proj-btn-sm rounded-full px-4"
                >
                  {verifyBusy() ? "Running…" : "Run checks"}
                </button>
              </div>
              <div class="mb-4 flex flex-wrap gap-2">
                <For
                  each={verifyCommands()}
                  fallback={
                    <span class="text-[13px]" style={{ color: "var(--spark-text-muted)" }}>
                      No verification scripts detected.
                    </span>
                  }
                >
                  {(cmd) => {
                    const active = () => selectedVerifyCommands().includes(cmd);
                    return (
                      <button
                        type="button"
                        data-active={active() ? "true" : "false"}
                        onClick={() =>
                          setSelectedVerifyCommands((prev) =>
                            prev.includes(cmd) ? prev.filter((c) => c !== cmd) : [...prev, cmd],
                          )
                        }
                        class="proj-pill"
                      >
                        {cmd}
                      </button>
                    );
                  }}
                </For>
              </div>
              <div class="flex flex-col gap-3">
                <For
                  each={verifyRuns()}
                  fallback={
                    <div class="proj-card text-[13px]" style={{ color: "var(--spark-text-muted)" }}>
                      No verification runs yet.
                    </div>
                  }
                >
                  {(run) => (
                    <div class="proj-card">
                      <div class="mb-2 flex items-center justify-between text-[13px]">
                        <span
                          class="font-semibold"
                          style={{
                            color: run.status === "passed" ? "var(--spark-success-text)" : "var(--spark-danger-text)",
                          }}
                        >
                          {run.status.toUpperCase()} · {run.durationMs}ms
                        </span>
                        <span class="text-[12px]" style={{ color: "var(--spark-text-muted)" }}>
                          {new Date(run.createdAt).toLocaleString()}
                        </span>
                      </div>
                      <For each={run.results}>
                        {(step) => (
                          <div class="proj-inset mt-2 font-mono text-[12px]">
                            <div
                              style={{ color: step.passed ? "var(--spark-success-text)" : "var(--spark-danger-text)" }}
                            >
                              {step.passed ? "PASS" : "FAIL"} — {step.command} ({step.durationMs}ms)
                            </div>
                            <Show when={step.output.trim()}>
                              <pre
                                class="mt-1.5 max-h-44 overflow-y-auto whitespace-pre-wrap"
                                style={{ color: "var(--spark-text-secondary)" }}
                              >
                                {step.output}
                              </pre>
                            </Show>
                          </div>
                        )}
                      </For>
                    </div>
                  )}
                </For>
              </div>
            </Show>
          </Show>

          {/* ═══════════ MEMORY (Sessions + Decisions + Knowledge + Replay) ═══════════ */}
          <Show when={tab() === "memory"}>
            <div class="proj-seg">
              <button
                type="button"
                data-active={memorySub() === "sessions" ? "true" : "false"}
                onClick={() => setMemorySub("sessions")}
                class="proj-seg-btn"
              >
                Sessions
              </button>
              <button
                type="button"
                data-active={memorySub() === "decisions" ? "true" : "false"}
                onClick={() => setMemorySub("decisions")}
                class="proj-seg-btn"
              >
                Decisions ({decisions().length})
              </button>
              <button
                type="button"
                data-active={memorySub() === "knowledge" ? "true" : "false"}
                onClick={() => setMemorySub("knowledge")}
                class="proj-seg-btn"
              >
                Instructions
              </button>
              <button
                type="button"
                data-active={memorySub() === "replay" ? "true" : "false"}
                onClick={() => setMemorySub("replay")}
                class="proj-seg-btn"
              >
                Timeline
              </button>
            </div>

            <Show when={memorySub() === "sessions"}>
              <ProjectSessionsPanel
                project={props.project}
                flash={flash}
                onDecisionAdded={() => void loadAll(props.project.id)}
              />
            </Show>

            <Show when={memorySub() === "decisions"}>
              <div class="proj-card mb-4">
                <div class="proj-section-title mb-3">Record a decision</div>
                <div class="flex flex-col gap-2.5">
                  <input
                    type="text"
                    value={newDecTitle()}
                    onInput={(e) => setNewDecTitle(e.currentTarget.value)}
                    placeholder="Title (e.g. Use SQLite WAL mode)"
                    class="proj-input w-full"
                  />
                  <input
                    type="text"
                    value={newDecText()}
                    onInput={(e) => setNewDecText(e.currentTarget.value)}
                    placeholder="What was decided?"
                    class="proj-input w-full"
                  />
                  <input
                    type="text"
                    value={newDecRationale()}
                    onInput={(e) => setNewDecRationale(e.currentTarget.value)}
                    placeholder="Why?"
                    class="proj-input w-full"
                  />
                  <div class="flex justify-end">
                    <button
                      type="button"
                      onClick={async () => {
                        if (!newDecTitle().trim() || !newDecText().trim()) return;
                        try {
                          const res = await window.openbot.projects.addDecision(
                            {
                              projectId: props.project.id,
                              title: newDecTitle().trim(),
                              decision: newDecText().trim(),
                              rationale: newDecRationale().trim(),
                            },
                            props.serverId,
                          );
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
                      class="proj-btn proj-btn-primary proj-btn-sm rounded-full px-4"
                    >
                      Save decision
                    </button>
                  </div>
                </div>
              </div>
              <Show when={conflictWarnings().length > 0}>
                <div class="proj-badge-warn mb-3 rounded-xl px-3.5 py-2.5 text-[13px]">
                  {conflictWarnings().join(" · ")}
                </div>
              </Show>
              <div class="proj-group">
                <For
                  each={decisions()}
                  fallback={
                    <div class="proj-group-row">
                      <span class="text-[13px]" style={{ color: "var(--spark-text-muted)" }}>
                        No decisions recorded yet.
                      </span>
                    </div>
                  }
                >
                  {(dec) => (
                    <div class="proj-group-row flex-col items-start gap-1">
                      <div class="text-[14px] font-semibold" style={{ color: "var(--spark-text-primary)" }}>
                        {dec.title}
                      </div>
                      <div class="text-[13.5px]" style={{ color: "var(--spark-text-secondary)" }}>
                        {dec.decision}
                      </div>
                      <Show when={dec.rationale}>
                        <div class="text-[12.5px]" style={{ color: "var(--spark-text-muted)" }}>
                          Why: {dec.rationale}
                        </div>
                      </Show>
                    </div>
                  )}
                </For>
              </div>
            </Show>

            <Show when={memorySub() === "knowledge"}>
              <ProjectKnowledgePanel project={props.project} flash={flash} />
            </Show>

            <Show when={memorySub() === "replay"}>
              <div class="proj-card mb-4">
                <div class="mb-2 flex items-center justify-between text-[13px]">
                  <span class="font-semibold">Replay scrubber</span>
                  <span class="tabular-nums" style={{ color: "var(--spark-text-muted)" }}>
                    {replayEvents().length === 0 ? 0 : replayIndex() + 1} / {replayEvents().length}
                  </span>
                </div>
                <Show when={replayEvents().length > 0}>
                  <input
                    type="range"
                    min={0}
                    max={Math.max(0, replayEvents().length - 1)}
                    value={String(replayIndex())}
                    onInput={(e) => setReplayIndex(Number(e.currentTarget.value))}
                    class="w-full"
                    style={{ "accent-color": "var(--spark-text-primary)" }}
                  />
                </Show>
                <Show when={activeReplayEvent()}>
                  {(evt) => (
                    <div class="proj-inset mt-3 text-[13px]">
                      <div class="text-[12px]" style={{ color: "var(--spark-text-muted)" }}>
                        {evt().kind} · {new Date(evt().createdAt).toLocaleString()}
                      </div>
                      <div class="mt-1" style={{ color: "var(--spark-text-primary)" }}>
                        {evt().summary}
                      </div>
                    </div>
                  )}
                </Show>
              </div>
              <div class="proj-group">
                <For
                  each={events()}
                  fallback={
                    <div class="proj-group-row">
                      <span class="text-[13px]" style={{ color: "var(--spark-text-muted)" }}>
                        No events logged yet.
                      </span>
                    </div>
                  }
                >
                  {(evt) => (
                    <div class="proj-group-row py-2.5 text-[13px]">
                      <span class="min-w-0 flex-1 truncate" style={{ color: "var(--spark-text-secondary)" }}>
                        {evt.summary}
                      </span>
                      <span class="shrink-0 text-[11.5px] tabular-nums" style={{ color: "var(--spark-text-dim)" }}>
                        {new Date(evt.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                      </span>
                    </div>
                  )}
                </For>
              </div>
            </Show>
          </Show>

          {/* ═══════════ SETTINGS (Permissions + Worktrees + Rules/Export) ═══════════ */}
          <Show when={tab() === "settings"}>
            <div class="proj-seg">
              <button
                type="button"
                data-active={settingsSub() === "permissions" ? "true" : "false"}
                onClick={() => setSettingsSub("permissions")}
                class="proj-seg-btn"
              >
                Permissions
              </button>
              <button
                type="button"
                data-active={settingsSub() === "worktrees" ? "true" : "false"}
                onClick={() => setSettingsSub("worktrees")}
                class="proj-seg-btn"
              >
                Worktrees
              </button>
              <button
                type="button"
                data-active={settingsSub() === "rules" ? "true" : "false"}
                onClick={() => setSettingsSub("rules")}
                class="proj-seg-btn"
              >
                Rules & Export
              </button>
            </div>

            <Show when={settingsSub() === "permissions"}>
              <div class="max-w-[540px]">
                <LocalPermissionsPicker
                  value={props.project.guardrailPreset}
                  onChange={(preset) => void updateProject({ guardrailPreset: preset })}
                  turboGrant={turboGrant()}
                  onGrantTemporaryTurbo={(mins) => void handleGrantTurbo(mins)}
                  onRevokeTurbo={() => void handleRevokeTurbo()}
                />
                <div class="proj-card mt-4">
                  <div class="proj-section-title mb-2.5">Policy tester</div>
                  <div class="flex gap-2">
                    <input
                      type="text"
                      value={policyTestInput()}
                      onInput={(e) => setPolicyTestInput(e.currentTarget.value)}
                      placeholder="Command or path (e.g. .env, git push --force)"
                      class="proj-input flex-1"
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
                      class="proj-btn proj-btn-sm"
                    >
                      Test
                    </button>
                  </div>
                  <Show when={policyEval()}>
                    {(res) => (
                      <div class="proj-inset mt-3 text-[13px]">
                        <div class="font-semibold uppercase" style={{ color: "var(--spark-text-primary)" }}>
                          {res().decision}
                          <Show when={res().risk}> · {res().risk}</Show>
                          <Show when={res().secretBlocked}> · SECRET FIREWALL</Show>
                        </div>
                        <div class="mt-0.5 text-[12.5px]" style={{ color: "var(--spark-text-muted)" }}>
                          {res().reason}
                        </div>
                      </div>
                    )}
                  </Show>
                </div>
              </div>
            </Show>

            <Show when={settingsSub() === "worktrees"}>
              <div class="mb-4 flex gap-2">
                <input
                  type="text"
                  value={newWorktreeName()}
                  onInput={(e) => setNewWorktreeName(e.currentTarget.value)}
                  placeholder="Branch name (e.g. feat-auth)…"
                  class="proj-input flex-1"
                />
                <button
                  type="button"
                  onClick={async () => {
                    if (!newWorktreeName().trim()) return;
                    try {
                      const entry = await window.openbot.projects.createWorktree(
                        { projectId: props.project.id, name: newWorktreeName().trim() },
                        props.serverId,
                      );
                      setWorktrees((prev) => [...prev, entry]);
                      setNewWorktreeName("");
                      await refreshEvents();
                      flash(`Created worktree ${entry.branch}`);
                    } catch (err) {
                      flash(err instanceof Error ? err.message : "Failed to create worktree.");
                    }
                  }}
                  class="proj-btn proj-btn-primary proj-btn-sm rounded-full px-4"
                >
                  Create
                </button>
              </div>
              <div class="proj-group mb-5">
                <For
                  each={worktrees()}
                  fallback={
                    <div class="proj-group-row">
                      <span class="text-[13px]" style={{ color: "var(--spark-text-muted)" }}>
                        No Git worktrees found.
                      </span>
                    </div>
                  }
                >
                  {(wt) => (
                    <div class="proj-group-row">
                      <div class="min-w-0 flex-1">
                        <div class="flex items-center gap-2">
                          <span class="text-[14px] font-medium">{wt.branch ?? wt.head}</span>
                          <Show when={wt.isMain}>
                            <span class="proj-badge">Main</span>
                          </Show>
                        </div>
                        <div class="mt-0.5 truncate text-[12px]" style={{ color: "var(--spark-text-muted)" }}>
                          {wt.path}
                        </div>
                      </div>
                      <div class="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              setWorktreeDiff(
                                await window.openbot.projects.diffWorktree(
                                  { projectId: props.project.id, worktreePath: wt.path },
                                  props.serverId,
                                ),
                              );
                            } catch (err) {
                              flash(err instanceof Error ? err.message : "Failed to load worktree diff.");
                            }
                          }}
                          class="proj-btn proj-btn-sm"
                        >
                          Diff
                        </button>
                        <Show when={!wt.isMain}>
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await window.openbot.projects.removeWorktree(
                                  { projectId: props.project.id, worktreePath: wt.path },
                                  props.serverId,
                                );
                                setWorktrees((prev) => prev.filter((item) => item.path !== wt.path));
                                await refreshEvents();
                              } catch (err) {
                                flash(err instanceof Error ? err.message : "Failed to remove worktree.");
                              }
                            }}
                            class="proj-btn proj-btn-ghost proj-btn-sm"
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
                  <div class="proj-inset mb-5 font-mono text-[12px]" style={{ color: "var(--spark-text-secondary)" }}>
                    <div class="mb-2 font-sans text-[13px] font-semibold" style={{ color: "var(--spark-text-primary)" }}>
                      Diff: {diff().worktreePath}
                    </div>
                    <pre class="whitespace-pre-wrap">{diff().statusLines.join("\n") || "Working tree clean."}</pre>
                    <Show when={diff().diffText}>
                      <pre class="mt-2 whitespace-pre-wrap opacity-85">{diff().diffText}</pre>
                    </Show>
                  </div>
                )}
              </Show>
              <div class="proj-card">
                <div class="proj-section-title mb-3">Review notes</div>
                <div class="mb-3 flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={commentFile()}
                    onInput={(e) => setCommentFile(e.currentTarget.value)}
                    placeholder="File path"
                    class="proj-input w-[200px]"
                  />
                  <input
                    type="text"
                    value={commentBody()}
                    onInput={(e) => setCommentBody(e.currentTarget.value)}
                    placeholder="Note…"
                    class="proj-input flex-1"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      if (!commentFile().trim() || !commentBody().trim()) return;
                      try {
                        const created = await window.openbot.projects.addReviewComment(
                          { projectId: props.project.id, filePath: commentFile().trim(), body: commentBody().trim() },
                          props.serverId,
                        );
                        setReviewComments((prev) => [created, ...prev]);
                        setCommentBody("");
                        await refreshEvents();
                      } catch (err) {
                        flash(err instanceof Error ? err.message : "Could not add review note.");
                      }
                    }}
                    class="proj-btn proj-btn-sm"
                  >
                    Add
                  </button>
                </div>
                <For each={reviewComments()}>
                  {(c) => (
                    <div
                      class="flex items-center justify-between gap-2 py-2 text-[13px]"
                      style={{ "border-top": "1px solid var(--spark-border)" }}
                    >
                      <div>
                        <span class="font-medium">{c.filePath}</span>{" "}
                        <span style={{ color: "var(--spark-text-secondary)" }}>{c.body}</span>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const updated = await window.openbot.projects.updateReviewComment(
                              {
                                projectId: props.project.id,
                                commentId: c.id,
                                status: c.status === "resolved" ? "open" : "resolved",
                              },
                              props.serverId,
                            );
                            setReviewComments((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
                          } catch (err) {
                            flash(err instanceof Error ? err.message : "Could not update review note.");
                          }
                        }}
                        class="proj-btn proj-btn-ghost proj-btn-sm"
                      >
                        {c.status}
                      </button>
                    </div>
                  )}
                </For>
              </div>
            </Show>

            <Show when={settingsSub() === "rules"}>
              <div class="proj-card mb-4">
                <div class="proj-section-title mb-1">Permission rules</div>
                <p class="proj-section-desc mb-3">Evaluated in order: Deny, then Ask, then Allow.</p>
                <div class="mb-3 flex flex-wrap gap-2">
                  <select
                    value={newRuleEffect()}
                    onChange={(e) => setNewRuleEffect(e.currentTarget.value as ProjectRuleEffect)}
                    class="proj-select"
                  >
                    <option value="deny">Deny</option>
                    <option value="ask">Ask</option>
                    <option value="allow">Allow</option>
                  </select>
                  <select
                    value={newRuleTarget()}
                    onChange={(e) => setNewRuleTarget(e.currentTarget.value as ProjectRuleTargetKind)}
                    class="proj-select"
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
                    class="proj-input flex-1"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      if (!newRulePattern().trim()) return;
                      try {
                        const created = await window.openbot.projects.addRule(
                          {
                            projectId: props.project.id,
                            effect: newRuleEffect(),
                            targetKind: newRuleTarget(),
                            pattern: newRulePattern().trim(),
                          },
                          props.serverId,
                        );
                        setRules((prev) => [created, ...prev]);
                        setNewRulePattern("");
                        await refreshEvents();
                      } catch (err) {
                        flash(err instanceof Error ? err.message : "Could not add rule.");
                      }
                    }}
                    class="proj-btn proj-btn-primary proj-btn-sm rounded-full px-4"
                  >
                    Add
                  </button>
                </div>
                <For
                  each={rules()}
                  fallback={
                    <p class="text-[12.5px]" style={{ color: "var(--spark-text-muted)" }}>
                      No custom rules yet.
                    </p>
                  }
                >
                  {(rule) => (
                    <div
                      class="flex items-center justify-between gap-2 py-2 text-[13px]"
                      style={{ "border-top": "1px solid var(--spark-border)" }}
                    >
                      <div>
                        <span class="proj-badge mr-2 uppercase">{rule.effect}</span>
                        <span class="mr-2" style={{ color: "var(--spark-text-muted)" }}>{rule.targetKind}</span>
                        <span class="font-mono">{rule.pattern}</span>
                      </div>
                      <button
                        type="button"
                        aria-label="Delete rule"
                        onClick={async () => {
                          try {
                            await window.openbot.projects.deleteRule(
                              { projectId: props.project.id, ruleId: rule.id },
                              props.serverId,
                            );
                            setRules((prev) => prev.filter((r) => r.id !== rule.id));
                          } catch (err) {
                            flash(err instanceof Error ? err.message : "Could not delete rule.");
                          }
                        }}
                        class="proj-btn proj-btn-ghost proj-btn-sm"
                      >
                        ×
                      </button>
                    </div>
                  )}
                </For>
              </div>

              <div class="proj-card">
                <div class="mb-2 flex items-center justify-between gap-2">
                  <div>
                    <div class="proj-section-title">Export blueprint</div>
                    <div class="proj-section-desc">Zero-secret `.sparkproject` JSON snapshot.</div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const bp: SparkProjectBlueprint = await window.openbot.projects.exportBlueprint({
                          projectId: props.project.id,
                        });
                        setBlueprintJson(JSON.stringify(bp, null, 2));
                        flash("Blueprint exported.");
                      } catch (err) {
                        flash(err instanceof Error ? err.message : "Failed to export blueprint.");
                      }
                    }}
                    class="proj-btn proj-btn-sm"
                  >
                    Export
                  </button>
                </div>
                <Show when={blueprintJson()}>
                  <textarea readonly value={blueprintJson()} rows={6} class="proj-textarea mt-2 font-mono text-[12px]" />
                </Show>
              </div>
            </Show>
          </Show>
        </div>
      </div>

      {/* Prompt bar shown on Overview for clear mental model */}
      <Show when={tab() === "overview"}>
        <ProjectContextBar
          project={props.project}
          serverId={props.serverId}
          dockInset={props.dockInset}
          turboGrant={turboGrant()}
          draft={draft()}
          onDraftChange={(val) => {
            setDraft(val);
            void window.openbot.projects
              .saveContextState({ projectId: props.project.id, lastPromptDraft: val }, props.serverId)
              .catch(() => undefined);
          }}
          onChangeMode={(mode) => void updateProject({ defaultMode: mode })}
          onChangePreset={(preset) => void updateProject({ guardrailPreset: preset })}
          onGrantTemporaryTurbo={(mins) => void handleGrantTurbo(mins)}
          onRevokeTurbo={() => void handleRevokeTurbo()}
          onSubmitIntent={(text, intent) => void handleVoiceIntent(text, intent)}
          onAskBossBot={async (text) => {
            try {
              const res = await window.openbot.bossBot.sendMessage(
                { projectId: props.project.id, text },
                props.serverId,
              );
              setDraft("");
              void window.openbot.projects
                .saveContextState({ projectId: props.project.id, lastPromptDraft: "" }, props.serverId)
                .catch(() => undefined);
              await loadAll(props.project.id);
              flash(res.bossMessage.text.replace(/\*\*/g, "").slice(0, 90));
              props.onOpenBossBot?.();
            } catch (err) {
              flash(err instanceof Error ? err.message : "Boss Bot could not handle this request.");
            }
          }}
          onStartAgentChat={props.onStartAgentChat}
        />
      </Show>
    </div>
  );
}
