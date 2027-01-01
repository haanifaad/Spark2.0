import type {
  ProjectExecutionMode,
  ProjectFolderInspection,
  ProjectGuardrailPreset,
  ProjectSummary,
} from "@spark/contracts/ipc-projects";
import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import { LocalPermissionsPicker } from "./LocalPermissionsPicker";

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
    <Show when={props.open}>
      <div
        class="fixed inset-0 z-[1000] flex items-center justify-center bg-black/60 p-4 backdrop-blur-[2px]"
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-project-title"
        onClick={(event) => {
          if (event.target === event.currentTarget) handleClose();
        }}
      >
        <div
          class="w-full max-w-[460px] rounded-2xl border border-white/10 bg-[#17191e] p-5 text-[#f3f4f6] shadow-2xl"
          style={{ "font-family": "inherit" }}
        >
          {/* Header */}
          <div class="mb-4 flex items-center justify-between">
            <h2 id="create-project-title" class="text-[17px] font-semibold tracking-tight text-white">
              Create Project
            </h2>
            <button
              type="button"
              aria-label="Close"
              onClick={handleClose}
              class="flex h-7 w-7 items-center justify-center rounded-md text-[#9ca3af] transition-colors hover:bg-white/10 hover:text-white"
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
              <span class="text-[13px] text-[#9ca3af]">Location</span>
              <div class="flex flex-1 items-center rounded-full bg-black px-3.5 py-2 text-[13px] font-medium text-white">
                This computer
              </div>
            </div>

            {/* Select Folder(s) */}
            <div class="mb-2 text-[13px] text-[#d1d5db]">Select Folder(s)</div>

            <div class="mb-5 flex flex-col gap-2">
              <For each={folders()}>
                {(folder) => (
                  <div
                    class="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-[#0d0f13] px-3 py-2"
                    title={folder.path}
                  >
                    <div class="flex min-w-0 flex-1 items-center gap-2.5">
                      <svg
                        viewBox="0 0 20 20"
                        class="h-4 w-4 shrink-0 text-[#cbd5e1]"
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
                      <span class="truncate text-[13.5px] font-medium text-white">
                        {folderWithSlash(folder.name)}
                      </span>
                      <Show when={folder.isGitRepo && folder.gitBranch}>
                        <span class="shrink-0 rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-[#cbd5e1]">
                          {folder.gitBranch}
                        </span>
                      </Show>
                      <Show when={folders().length > 1 && folder.path === primaryPath()}>
                        <span class="shrink-0 rounded bg-[#2563eb]/20 px-1.5 py-0.5 text-[10px] font-medium text-[#60a5fa]">
                          Primary
                        </span>
                      </Show>
                    </div>
                    <button
                      type="button"
                      aria-label={`Remove ${folder.name}`}
                      onClick={() => handleRemoveFolder(folder.path)}
                      class="flex h-6 w-6 shrink-0 items-center justify-center rounded text-[#9ca3af] transition-colors hover:bg-white/10 hover:text-white"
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
                class="flex w-full items-center justify-center gap-2 rounded-lg border border-white/10 bg-[#252830] px-4 py-2.5 text-[13.5px] font-medium text-white transition-colors hover:bg-[#2f333d] disabled:opacity-60"
              >
                <span class="text-[16px] leading-none text-[#cbd5e1]">+</span>
                <span>{picking() ? "Opening File Explorer…" : "Add Folder"}</span>
              </button>
            </div>

            <Show when={error()}>
              <p class="mb-3 rounded-lg bg-red-500/15 px-3 py-2 text-[12px] text-red-300">{error()}</p>
            </Show>

            {/* Footer: Skip (empty) or blue Next (folder selected) */}
            <div class="flex items-center justify-end">
              <Show
                when={folders().length > 0}
                fallback={
                  <button
                    type="button"
                    onClick={handleSkip}
                    class="rounded-full bg-[#2a2d35] px-4 py-1.5 text-[13.5px] font-medium text-[#e5e7eb] transition-colors hover:bg-[#353944]"
                  >
                    Skip
                  </button>
                }
              >
                <button
                  type="button"
                  onClick={handleNext}
                  class="rounded-full bg-[#2563eb] px-5 py-1.5 text-[13.5px] font-medium text-white transition-colors hover:bg-[#1d4ed8]"
                >
                  Next
                </button>
              </Show>
            </div>
          </Show>

          <Show when={step() === "configure"}>
            <div class="mb-4 flex flex-col gap-3">
              <div>
                <label for="project-name-input" class="mb-1.5 block text-[12.5px] text-[#9ca3af]">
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
                  class="w-full rounded-lg border border-white/10 bg-[#0d0f13] px-3 py-2 text-[13.5px] text-white outline-none focus:border-[#2563eb]"
                />
              </div>

              <Show when={allStackMarkers().length > 0 || allInstructions().length > 0}>
                <div class="flex flex-wrap gap-1.5">
                  <For each={allStackMarkers()}>
                    {(marker) => (
                      <span class="rounded-md bg-white/8 px-2 py-0.5 text-[11px] text-[#d1d5db]">{marker}</span>
                    )}
                  </For>
                  <For each={allInstructions()}>
                    {(file) => (
                      <span class="rounded-md bg-[#2563eb]/15 px-2 py-0.5 text-[11px] text-[#93c5fd]">{file}</span>
                    )}
                  </For>
                </div>
              </Show>

              <Show when={hasGitRepo()}>
                <div>
                  <div class="mb-1.5 text-[12.5px] text-[#9ca3af]">Default Mode</div>
                  <div class="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setDefaultMode("local")}
                      class={[
                        "rounded-lg border px-3 py-2 text-left text-[12.5px] transition-colors",
                        defaultMode() === "local"
                          ? "border-[#2563eb] bg-[#2563eb]/15 text-white"
                          : "border-white/10 bg-[#0d0f13] text-[#9ca3af] hover:text-white",
                      ].join(" ")}
                    >
                      <div class="font-medium text-white">Local</div>
                      <div class="text-[11px] opacity-80">Edit directly in folder</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDefaultMode("worktree")}
                      class={[
                        "rounded-lg border px-3 py-2 text-left text-[12.5px] transition-colors",
                        defaultMode() === "worktree"
                          ? "border-[#2563eb] bg-[#2563eb]/15 text-white"
                          : "border-white/10 bg-[#0d0f13] text-[#9ca3af] hover:text-white",
                      ].join(" ")}
                    >
                      <div class="font-medium text-white">New Worktree</div>
                      <div class="text-[11px] opacity-80">Isolated Git branch</div>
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
                <div class="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11.5px] text-amber-200">
                  Executable workspace configs detected. Folder starts in Restricted Mode until trusted.
                </div>
              </Show>
            </div>

            <Show when={error()}>
              <p class="mb-3 rounded-lg bg-red-500/15 px-3 py-2 text-[12px] text-red-300">{error()}</p>
            </Show>

            <div class="flex items-center justify-between">
              <Show when={!props.remoteHost} fallback={<div />}>
                <button
                  type="button"
                  onClick={() => setStep("folders")}
                  class="rounded-full bg-[#2a2d35] px-4 py-1.5 text-[13px] font-medium text-[#e5e7eb] transition-colors hover:bg-[#353944]"
                >
                  Back
                </button>
              </Show>
              <button
                type="button"
                disabled={!projectName().trim() || creating()}
                onClick={() => void handleCreate()}
                class="rounded-full bg-[#2563eb] px-5 py-1.5 text-[13.5px] font-medium text-white transition-colors hover:bg-[#1d4ed8] disabled:opacity-50"
              >
                {creating() ? "Creating…" : "Create"}
              </button>
            </div>
          </Show>
        </div>
      </div>
    </Show>
  );
}
