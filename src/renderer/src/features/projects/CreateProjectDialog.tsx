import type {
  ProjectExecutionMode,
  ProjectFolderInspection,
  ProjectGuardrailPreset,
  ProjectSummary,
} from "@spark/contracts/ipc-projects";
import { Dialog } from "@spark/ui";
import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import { LocalPermissionsPicker } from "./LocalPermissionsPicker";
import "./projects.css";

export interface CreateProjectDialogProps {
  open: boolean;
  serverId?: string;
  remoteHost?: boolean;
  onClose: () => void;
  onCreated: (project: ProjectSummary) => void;
  onSkip?: () => void;
}

function comparablePath(target: string): string {
  return navigator.userAgent.toLowerCase().includes("windows") ? target.toLowerCase() : target;
}
function folderWithSlash(name: string): string {
  return name.endsWith("/") ? name : `${name}/`;
}

export function CreateProjectDialog(props: CreateProjectDialogProps) {
  const [step, setStep] = createSignal<"folders" | "configure">("folders");
  const [folders, setFolders] = createSignal<ProjectFolderInspection[]>([]);
  const [primaryPath, setPrimaryPath] = createSignal<string | null>(null);
  const [projectName, setProjectName] = createSignal("");
  const [defaultMode, setDefaultMode] = createSignal<ProjectExecutionMode>("local");
  const [guardrailPreset, setGuardrailPreset] = createSignal<ProjectGuardrailPreset>("workspace-safe");
  const [picking, setPicking] = createSignal(false);
  const [creating, setCreating] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);

  const hasGitRepo = createMemo(() => folders().some((folder) => folder.isGitRepo));
  const needsTrust = createMemo(() => folders().some((folder) => folder.needsTrust));
  const allStackMarkers = createMemo(() => {
    const unique = new Set<string>();
    for (const folder of folders()) {
      for (const marker of folder.stackMarkers) unique.add(marker);
    }
    return [...unique];
  });
  const allInstructions = createMemo(() => {
    const unique = new Set<string>();
    for (const folder of folders()) {
      for (const file of folder.instructionFiles) unique.add(file);
    }
    return [...unique];
  });

  function reset() {
    setStep(props.remoteHost ? "configure" : "folders");
    setFolders([]);
    setPrimaryPath(null);
    setProjectName("");
    setDefaultMode("local");
    setGuardrailPreset("workspace-safe");
    setError(null);
    setPicking(false);
    setCreating(false);
  }

  function handleClose() {
    reset();
    props.onClose();
  }

  createEffect(
    () => props.open,
    (open) => {
      if (!open) return;
      if (props.remoteHost) setStep("configure");
      const handleKeyDown = (event: KeyboardEvent) => {
        if (event.key === "Escape") handleClose();
      };
      window.addEventListener("keydown", handleKeyDown);
      return () => window.removeEventListener("keydown", handleKeyDown);
    },
  );

  function handleSkip() {
    reset();
    if (props.onSkip) props.onSkip();
    else props.onClose();
  }

  async function handleAddFolder() {
    if (picking()) return;
    setError(null);
    setPicking(true);
    try {
      const result = await window.openbot.projects.pickFolders();
      if (result.cancelled || result.inspections.length === 0) return;

      const current = folders();
      const existingKeys = new Set(current.map((item) => comparablePath(item.path)));
      const merged = [...current];
      for (const item of result.inspections) {
        const key = comparablePath(item.path);
        if (!existingKeys.has(key)) {
          merged.push(item);
          existingKeys.add(key);
        }
      }
      setFolders(merged);
      if (!primaryPath() && merged[0]) {
        setPrimaryPath(merged[0].path);
        if (!projectName().trim()) setProjectName(merged[0].name);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not open folder picker.");
    } finally {
      setPicking(false);
    }
  }

  function handleRemoveFolder(path: string) {
    const previousFirstName = folders()[0]?.name;
    const next = folders().filter((item) => item.path !== path);
    setFolders(next);
    if (primaryPath() === path) {
      const fallback = next[0] ?? null;
      setPrimaryPath(fallback?.path ?? null);
      if (fallback && (!projectName().trim() || projectName() === previousFirstName)) {
        setProjectName(fallback.name);
      }
    }
  }

  function handleNext() {
    const current = folders();
    if (current.length === 0) return;
    const primary = current.find((item) => item.path === primaryPath()) ?? current[0];
    if (primary && !projectName().trim()) {
      setProjectName(primary.name);
    }
    setStep("configure");
  }

  async function handleCreate() {
    const name = projectName().trim();
    if (!name || creating()) return;
    setError(null);
    setCreating(true);
    try {
      const created = await window.openbot.projects.create(
        {
          name,
          folders: props.remoteHost ? [] : folders().map((item) => item.path),
          primaryFolderPath: props.remoteHost ? null : (primaryPath() ?? folders()[0]?.path ?? null),
          defaultMode: !props.remoteHost && hasGitRepo() ? defaultMode() : "local",
          guardrailPreset: guardrailPreset(),
        },
        props.serverId,
      );
      reset();
      props.onCreated(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create project.");
      setCreating(false);
    }
  }

  return (
    <Dialog.Root
      open={props.open}
      onOpenChange={(open) => {
        if (!open) handleClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay class="fixed inset-0 z-[1000] bg-black/65 backdrop-blur-[2px]" />
        <Dialog.Content class="proj-modal fixed left-1/2 top-1/2 z-[1001] w-[calc(100%-2rem)] max-w-[460px] -translate-x-1/2 -translate-y-1/2 p-5">
          {/* Header */}
          <div class="mb-4 flex items-center justify-between">
            <Dialog.Title
              id="create-project-title"
              class="text-[18px] font-semibold tracking-tight"
              style={{ color: "var(--spark-text-primary)" }}
            >
              Create Project
            </Dialog.Title>
            <button
              type="button"
              aria-label="Close"
              onClick={handleClose}
              class="proj-btn proj-btn-ghost proj-btn-sm"
              style={{ width: "30px", height: "30px", padding: 0 }}
            >
              <svg
                viewBox="0 0 16 16"
                class="h-4 w-4"
                fill="none"
                stroke="currentColor"
                stroke-width="1.6"
                aria-hidden="true"
              >
                <path d="M4 4l8 8M12 4l-8 8" stroke-linecap="round" />
              </svg>
            </button>
          </div>

          <Show when={step() === "folders"}>
            {/* Location Row */}
            <div class="mb-4 flex items-center gap-3">
              <span class="text-[13px]" style={{ color: "var(--spark-text-muted)" }}>
                Location
              </span>
              <div class="proj-inset flex-1 rounded-full px-3.5 py-2 text-[13px] font-medium">
                This computer
              </div>
            </div>

            {/* Select Folder(s) */}
            <div class="mb-2 text-[13px] font-medium" style={{ color: "var(--spark-text-secondary)" }}>
              Select Folder(s)
            </div>

            <div class="mb-5 flex flex-col gap-2">
              <For each={folders()}>
                {(folder) => (
                  <div class="proj-inset flex items-center justify-between gap-2" title={folder.path}>
                    <div class="flex min-w-0 flex-1 items-center gap-2.5">
                      <svg
                        viewBox="0 0 20 20"
                        class="h-4 w-4 shrink-0"
                        style={{ color: "var(--spark-text-secondary)" }}
                        fill="none"
                        stroke="currentColor"
                        stroke-width="1.5"
                        aria-hidden="true"
                      >
                        <path
                          d="M2.5 5.5a1.5 1.5 0 0 1 1.5-1.5h3.6l1.7 1.8H16a1.5 1.5 0 0 1 1.5 1.5v7.2a1.5 1.5 0 0 1-1.5 1.5H4a1.5 1.5 0 0 1-1.5-1.5V5.5Z"
                          stroke-linejoin="round"
                        />
                      </svg>
                      <span
                        class="truncate text-[13.5px] font-medium"
                        style={{ color: "var(--spark-text-primary)" }}
                      >
                        {folderWithSlash(folder.name)}
                      </span>
                      <Show when={folder.isGitRepo && folder.gitBranch}>
                        <span class="proj-badge shrink-0">{folder.gitBranch}</span>
                      </Show>
                      <Show when={folders().length > 1 && folder.path === primaryPath()}>
                        <span class="proj-badge proj-badge-accent shrink-0">Primary</span>
                      </Show>
                    </div>
                    <button
                      type="button"
                      aria-label={`Remove ${folder.name}`}
                      onClick={() => handleRemoveFolder(folder.path)}
                      class="proj-btn proj-btn-ghost proj-btn-sm"
                      style={{ width: "26px", height: "26px", padding: 0 }}
                    >
                      <svg
                        viewBox="0 0 16 16"
                        class="h-3.5 w-3.5"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="1.6"
                        aria-hidden="true"
                      >
                        <path d="M4 4l8 8M12 4l-8 8" stroke-linecap="round" />
                      </svg>
                    </button>
                  </div>
                )}
              </For>

              <button
                type="button"
                disabled={picking()}
                onClick={() => void handleAddFolder()}
                class="proj-btn w-full py-2.5"
              >
                <span class="text-[16px] leading-none">+</span>
                <span>{picking() ? "Opening File Explorer…" : "Add Folder"}</span>
              </button>
            </div>

            <Show when={error()}>
              <p class="proj-badge-danger mb-3 rounded-lg px-3 py-2 text-[12.5px]">{error()}</p>
            </Show>

            <div class="flex items-center justify-end gap-2">
              <Show
                when={folders().length > 0}
                fallback={
                  <button type="button" onClick={handleSkip} class="proj-btn rounded-full px-4">
                    Skip
                  </button>
                }
              >
                <button type="button" onClick={handleNext} class="proj-btn proj-btn-primary rounded-full px-5">
                  Next
                </button>
              </Show>
            </div>
          </Show>

          <Show when={step() === "configure"}>
            <div class="mb-4 flex flex-col gap-3.5">
              <div>
                <label
                  for="project-name-input"
                  class="mb-1.5 block text-[12.5px] font-medium"
                  style={{ color: "var(--spark-text-muted)" }}
                >
                  Project Name
                </label>
                <input
                  id="project-name-input"
                  type="text"
                  value={projectName()}
                  onInput={(event) => setProjectName(event.currentTarget.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") void handleCreate();
                  }}
                  placeholder="My Project"
                  class="proj-input w-full"
                />
              </div>

              <Show when={allStackMarkers().length > 0 || allInstructions().length > 0}>
                <div class="flex flex-wrap gap-1.5">
                  <For each={allStackMarkers()}>
                    {(marker) => <span class="proj-badge">{marker}</span>}
                  </For>
                  <For each={allInstructions()}>
                    {(file) => <span class="proj-badge proj-badge-accent">{file}</span>}
                  </For>
                </div>
              </Show>

              <Show when={hasGitRepo()}>
                <div>
                  <div class="mb-1.5 text-[12.5px] font-medium" style={{ color: "var(--spark-text-muted)" }}>
                    Default Mode
                  </div>
                  <div class="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      data-active={defaultMode() === "local" ? "true" : "false"}
                      onClick={() => setDefaultMode("local")}
                      class="proj-mode-card"
                    >
                      <div class="text-[13px] font-semibold" style={{ color: "var(--spark-text-primary)" }}>
                        Local
                      </div>
                      <div class="mt-0.5 text-[11.5px]" style={{ color: "var(--spark-text-muted)" }}>
                        Edit directly in folder
                      </div>
                    </button>
                    <button
                      type="button"
                      data-active={defaultMode() === "worktree" ? "true" : "false"}
                      onClick={() => setDefaultMode("worktree")}
                      class="proj-mode-card"
                    >
                      <div class="text-[13px] font-semibold" style={{ color: "var(--spark-text-primary)" }}>
                        New Worktree
                      </div>
                      <div class="mt-0.5 text-[11.5px]" style={{ color: "var(--spark-text-muted)" }}>
                        Isolated Git branch
                      </div>
                    </button>
                  </div>
                </div>
              </Show>

              <LocalPermissionsPicker
                value={guardrailPreset()}
                onChange={setGuardrailPreset}
                globalDefault="full-power"
                compact
              />

              <Show when={needsTrust()}>
                <div class="proj-badge-warn rounded-lg px-3 py-2 text-[12px]">
                  Executable workspace configs detected. Folder starts in Restricted Mode until trusted.
                </div>
              </Show>
            </div>

            <Show when={error()}>
              <p class="proj-badge-danger mb-3 rounded-lg px-3 py-2 text-[12.5px]">{error()}</p>
            </Show>

            <div class="flex items-center justify-between">
              <Show when={!props.remoteHost} fallback={<div />}>
                <button
                  type="button"
                  onClick={() => setStep("folders")}
                  class="proj-btn rounded-full px-4"
                >
                  Back
                </button>
              </Show>
              <button
                type="button"
                disabled={!projectName().trim() || creating()}
                onClick={() => void handleCreate()}
                class="proj-btn proj-btn-primary rounded-full px-5"
              >
                {creating() ? "Creating…" : "Create"}
              </button>
            </div>
          </Show>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
