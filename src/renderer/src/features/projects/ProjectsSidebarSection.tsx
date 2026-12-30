import type { ProjectSummary } from "@spark/contracts/ipc-projects";
import { createSignal, For, Show } from "solid-js";

export interface ProjectsSidebarSectionProps {
  projects: ProjectSummary[];
  activeProjectId: string | null;
  onCreateProject: () => void;
  onSelectProject: (project: ProjectSummary) => void;
  onRemoveProject?: (projectId: string) => void;
}

export function ProjectsSidebarSection(props: ProjectsSidebarSectionProps) {
  const [collapsed, setCollapsed] = createSignal(false);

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
        <button
          type="button"
          title="Create New Project"
          aria-label="Create New Project"
          onClick={props.onCreateProject}
          class="flex h-5 w-5 items-center justify-center rounded opacity-70 transition-colors hover:bg-white/10 hover:opacity-100"
        >
          <svg viewBox="0 0 16 16" class="h-3.5 w-3.5" fill="none" stroke="currentColor" stroke-width="1.5">
            <path d="M2 4.5A1.5 1.5 0 0 1 3.5 3h2.8l1.2 1.4H12.5A1.5 1.5 0 0 1 14 5.9v5.6a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5v-7Z" />
            <path d="M8 6.8v3.4M6.3 8.5h3.4" stroke-linecap="round" />
          </svg>
        </button>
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
            {(project) => (
              <div
                class={[
                  "group flex items-center justify-between gap-1 rounded-md px-2 py-1.5 text-[12.5px] transition-colors",
                  props.activeProjectId === project.id ? "bg-white/12 font-medium" : "hover:bg-white/8",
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
                  >
                    <path d="M2 4.5A1.5 1.5 0 0 1 3.5 3h2.8l1.2 1.4H12.5A1.5 1.5 0 0 1 14 5.9v5.6a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5v-7Z" />
                  </svg>
                  <span class="truncate">{project.name}</span>
                  <Show when={project.folders.length > 0}>
                    <span class="shrink-0 text-[10px] opacity-50">{project.folders.length}</span>
                  </Show>
                </button>
                <Show when={props.onRemoveProject}>
                  <button
                    type="button"
                    title="Archive project"
                    aria-label={`Archive ${project.name}`}
                    onClick={() => props.onRemoveProject?.(project.id)}
                    class="hidden h-4 w-4 shrink-0 items-center justify-center rounded opacity-60 hover:bg-white/15 hover:opacity-100 group-hover:flex"
                  >
                    ×
                  </button>
                </Show>
              </div>
            )}
          </For>
        </div>
      </Show>
    </section>
  );
}
