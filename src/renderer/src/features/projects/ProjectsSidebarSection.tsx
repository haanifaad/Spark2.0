import type { ProjectSummary } from "@spark/contracts/ipc-projects";
import { createSignal, For, Show } from "solid-js";

export interface ProjectsSidebarSectionProps {
  projects: ProjectSummary[];
  activeProjectId: string | null;
  onCreateProject: () => void;
  onSelectProject: (project: ProjectSummary) => void;
  onExitProject?: () => void;
  onCreateBotInProject?: (project: ProjectSummary) => void;
  onCreateChannelInProject?: (project: ProjectSummary) => void;
  onAddFolderToProject?: (project: ProjectSummary) => void;
  onRemoveProject?: (projectId: string) => void;
}

export function ProjectsSidebarSection(props: ProjectsSidebarSectionProps) {
  const [collapsed, setCollapsed] = createSignal(false);
  const [confirmArchiveId, setConfirmArchiveId] = createSignal<string | null>(null);

  return (
    <section class="sidebar-chat-group sidebar-section" aria-label="Projects">
      <div class="flex items-center justify-between px-2 py-1">
        <button
          type="button"
          onClick={() => setCollapsed((prev) => !prev)}
          class="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide opacity-70 transition-opacity hover:opacity-100"
        >
          <span class="inline-block text-[10px]">{collapsed() ? "▸" : "▾"}</span>
          <span>Projects</span>
          <Show when={props.projects.length > 0}>
            <span class="opacity-60">({props.projects.length})</span>
          </Show>
        </button>
        <div class="flex items-center gap-0.5">
          <Show when={props.activeProjectId && props.onExitProject}>
            <button
              type="button"
              title="Back to all chats"
              aria-label="Back to all chats"
              onClick={() => props.onExitProject?.()}
              class="rounded px-1.5 py-0.5 text-[10px] font-medium opacity-75 transition-colors hover:bg-white/10 hover:opacity-100"
            >
              All chats
            </button>
          </Show>
          <button
            type="button"
            title="Create New Project"
            aria-label="Create New Project"
            onClick={props.onCreateProject}
            class="flex h-5 w-5 items-center justify-center rounded opacity-70 transition-colors hover:bg-white/10 hover:opacity-100"
          >
            <svg
              viewBox="0 0 16 16"
              class="h-3.5 w-3.5"
              fill="none"
              stroke="currentColor"
              stroke-width="1.5"
              aria-hidden="true"
            >
              <path d="M2 4.5A1.5 1.5 0 0 1 3.5 3h2.8l1.2 1.4H12.5A1.5 1.5 0 0 1 14 5.9v5.6a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5v-7Z" />
              <path d="M8 6.8v3.4M6.3 8.5h3.4" stroke-linecap="round" />
            </svg>
          </button>
        </div>
      </div>

      <Show when={!collapsed()}>
        <div class="flex flex-col gap-0.5 px-1">
          <For
            each={props.projects}
            fallback={
              <button
                type="button"
                onClick={props.onCreateProject}
                class="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12px] opacity-65 transition-colors hover:bg-white/8 hover:opacity-100"
              >
                <span>+</span>
                <span>Create Project</span>
              </button>
            }
          >
            {(project) => {
              const isActive = () => props.activeProjectId === project.id;
              return (
                <div class="flex flex-col">
                  <div
                    class={[
                      "group flex items-center justify-between gap-1 rounded-md px-2 py-1.5 text-[12.5px] transition-colors",
                      isActive() ? "bg-white/12 font-medium" : "hover:bg-white/8",
                    ].join(" ")}
                  >
                    <button
                      type="button"
                      onClick={() => props.onSelectProject(project)}
                      title={project.primaryFolderPath ?? project.name}
                      class="flex min-w-0 flex-1 items-center gap-2 text-left"
                    >
                      <svg
                        viewBox="0 0 16 16"
                        class="h-3.5 w-3.5 shrink-0 opacity-75"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="1.5"
                        aria-hidden="true"
                      >
                        <path d="M2 4.5A1.5 1.5 0 0 1 3.5 3h2.8l1.2 1.4H12.5A1.5 1.5 0 0 1 14 5.9v5.6a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5v-7Z" />
                      </svg>
                      <span class="truncate">{project.name}</span>
                      <Show when={project.folders.length > 0}>
                        <span class="shrink-0 text-[10px] opacity-50">{project.folders.length}</span>
                      </Show>
                    </button>
                    <Show when={props.onRemoveProject}>
                      <Show
                        when={confirmArchiveId() === project.id}
                        fallback={
                          <button
                            type="button"
                            title="Archive project"
                            aria-label={`Archive ${project.name}`}
                            onClick={() => setConfirmArchiveId(project.id)}
                            class="flex h-4 w-4 shrink-0 items-center justify-center rounded opacity-0 transition-opacity hover:bg-white/15 hover:opacity-100 group-hover:opacity-70 group-focus-within:opacity-70 focus:opacity-100 focus-visible:opacity-100"
                          >
                            ×
                          </button>
                        }
                      >
                        <div class="flex shrink-0 items-center gap-0.5">
                          <button
                            type="button"
                            aria-label={`Confirm archive ${project.name}`}
                            onClick={() => {
                              setConfirmArchiveId(null);
                              props.onRemoveProject?.(project.id);
                            }}
                            class="rounded bg-amber-500/25 px-1 py-0.5 text-[9.5px] font-semibold text-amber-200 hover:bg-amber-500/40"
                          >
                            Archive
                          </button>
                          <button
                            type="button"
                            aria-label="Cancel archive"
                            onClick={() => setConfirmArchiveId(null)}
                            class="rounded px-1 py-0.5 text-[9.5px] text-[#9ca3af] hover:bg-white/10 hover:text-white"
                          >
                            No
                          </button>
                        </div>
                      </Show>
                    </Show>
                  </div>

                  {/* Quick-create actions inside active project: + Bot, + Channel, + Folder */}
                  <Show
                    when={
                      isActive() &&
                      (props.onCreateBotInProject || props.onCreateChannelInProject || props.onAddFolderToProject)
                    }
                  >
                    <div class="mt-0.5 flex items-center gap-1 px-2 pb-1">
                      <Show when={props.onCreateBotInProject}>
                        <button
                          type="button"
                          onClick={() => props.onCreateBotInProject?.(project)}
                          class="rounded bg-white/7 px-1.5 py-0.5 text-[10px] font-medium opacity-80 transition-colors hover:bg-purple-500/25 hover:opacity-100"
                        >
                          + Bot
                        </button>
                      </Show>
                      <Show when={props.onCreateChannelInProject}>
                        <button
                          type="button"
                          onClick={() => props.onCreateChannelInProject?.(project)}
                          class="rounded bg-white/7 px-1.5 py-0.5 text-[10px] font-medium opacity-80 transition-colors hover:bg-purple-500/25 hover:opacity-100"
                        >
                          + Channel
                        </button>
                      </Show>
                      <Show when={props.onAddFolderToProject}>
                        <button
                          type="button"
                          onClick={() => props.onAddFolderToProject?.(project)}
                          class="rounded bg-white/7 px-1.5 py-0.5 text-[10px] font-medium opacity-80 transition-colors hover:bg-purple-500/25 hover:opacity-100"
                        >
                          + Folder
                        </button>
                      </Show>
                    </div>
                  </Show>
                </div>
              );
            }}
          </For>
        </div>
      </Show>
    </section>
  );
}
