import type { ProjectSummary } from "@spark/contracts/ipc-projects";
import type { AgentProfile } from "@spark/ui/data";
import { AgentAvatar } from "@spark/ui/features/agents/AgentAvatar";
import type { JSX } from "@solidjs/web";
import { For, Show, createEffect, createSignal } from "solid-js";
import "./projects.css";

export interface ProjectsSidebarSectionProps {
  projects: ProjectSummary[];
  activeProjectId: string | null;
  expandedProjectIds: ReadonlySet<string>;
  agentsByProjectId: ReadonlyMap<string, AgentProfile[]>;
  unassignedAgents: AgentProfile[];
  activeAgentId: string;
  unreadAgentIds: ReadonlySet<string>;
  onCreateProject: () => void;
  onToggleProject: (project: ProjectSummary) => void;
  onSelectProject: (project: ProjectSummary) => void;
  onSelectAgent: (agentId: string) => void;
  onExitProject?: () => void;
  onCreateBotInProject?: (project: ProjectSummary) => void;
  onCreateChannelInProject?: (project: ProjectSummary) => void;
  onAddFolderToProject?: (project: ProjectSummary) => void;
  onAssignAgentToProject?: (project: ProjectSummary, agentId: string) => void;
  onRemoveAgentFromProject?: (project: ProjectSummary, agentId: string) => void;
  onRemoveProject?: (projectId: string) => void;
  renderProjectBossBot?: (project: ProjectSummary) => JSX.Element;
}

export function ProjectsSidebarSection(props: ProjectsSidebarSectionProps) {
  const [collapsed, setCollapsed] = createSignal(false);
  const [menuProjectId, setMenuProjectId] = createSignal<string | null>(null);
  const [confirmArchiveId, setConfirmArchiveId] = createSignal<string | null>(null);
  const [assigningProjectId, setAssigningProjectId] = createSignal<string | null>(null);

  createEffect(
    () => menuProjectId(),
    (openId) => {
      if (!openId) return;
      const onPointerDown = (e: MouseEvent) => {
        const target = e.target as HTMLElement | null;
        if (target?.closest?.(".psb-menu-anchor")) return;
        setMenuProjectId(null);
      };
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === "Escape") setMenuProjectId(null);
      };
      window.addEventListener("mousedown", onPointerDown);
      window.addEventListener("keydown", onKeyDown);
      return () => {
        window.removeEventListener("mousedown", onPointerDown);
        window.removeEventListener("keydown", onKeyDown);
      };
    },
  );

  return (
    <section class="sidebar-chat-group sidebar-section psb-section" aria-label="Projects">
      <div class="psb-header">
        <button
          type="button"
          onClick={() => setCollapsed((prev) => !prev)}
          class="psb-header-toggle"
        >
          <svg
            viewBox="0 0 16 16"
            class="psb-chevron"
            data-collapsed={collapsed() ? "true" : "false"}
            fill="none"
            stroke="currentColor"
            stroke-width="1.6"
            aria-hidden="true"
          >
            <path d="M4.5 6.2 8 9.8l3.5-3.6" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
          <span>Projects</span>
          <Show when={props.projects.length > 0}>
            <span class="psb-count">{props.projects.length}</span>
          </Show>
        </button>

        <div class="psb-header-actions">
          <Show when={props.activeProjectId && props.onExitProject}>
            <button
              type="button"
              title="Show all chats"
              onClick={() => props.onExitProject?.()}
              class="psb-text-action"
            >
              All
            </button>
          </Show>
          <button
            type="button"
            title="New project"
            aria-label="New project"
            onClick={props.onCreateProject}
            class="psb-icon-btn"
          >
            <svg
              viewBox="0 0 16 16"
              width="14"
              height="14"
              fill="none"
              stroke="currentColor"
              stroke-width="1.6"
              aria-hidden="true"
            >
              <path d="M8 3.2v9.6M3.2 8h9.6" stroke-linecap="round" />
            </svg>
          </button>
        </div>
      </div>

      <Show when={!collapsed()}>
        <div class="psb-list">
          <For
            each={props.projects}
            fallback={
              <button type="button" onClick={props.onCreateProject} class="psb-empty-btn">
                + New project
              </button>
            }
          >
            {(project) => {
              const isActive = () => props.activeProjectId === project.id;
              const isExpanded = () => props.expandedProjectIds.has(project.id);
              const projectAgents = () => props.agentsByProjectId.get(project.id) ?? [];
              const menuOpen = () => menuProjectId() === project.id;

              return (
                <div class="psb-project">
                  <div
                    class="psb-folder-row"
                    data-active={isActive() ? "true" : "false"}
                  >
                    <button
                      type="button"
                      aria-expanded={isExpanded() ? "true" : "false"}
                      onClick={() => props.onToggleProject(project)}
                      title={`${project.primaryFolderPath ?? project.name} · ${project.folders.length} folder(s)`}
                      class="psb-folder-btn"
                    >
                      <svg
                        viewBox="0 0 16 16"
                        class="psb-folder-icon"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="1.45"
                        aria-hidden="true"
                      >
                        <Show
                          when={isExpanded()}
                          fallback={
                            <path
                              d="M2 4.5A1.5 1.5 0 0 1 3.5 3h2.8l1.2 1.4H12.5A1.5 1.5 0 0 1 14 5.9v5.6a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5v-7Z"
                              stroke-linejoin="round"
                            />
                          }
                        >
                          <path
                            d="M2 5a1.5 1.5 0 0 1 1.5-1.5h2.6l1.2 1.3H12a1.5 1.5 0 0 1 1.5 1.5v.7H3.6a1.2 1.2 0 0 0-1.1.8L2 9.5V5Z"
                            stroke-linejoin="round"
                          />
                          <path
                            d="M2.6 12.6 3.7 8a1 1 0 0 1 1-.75h8.6a1 1 0 0 1 .97 1.25l-.88 3.6a1 1 0 0 1-.97.75H3.57a1 1 0 0 1-.97-.25Z"
                            stroke-linejoin="round"
                          />
                        </Show>
                      </svg>
                      <span class="psb-folder-name">{project.name}</span>
                    </button>

                    <div class="psb-row-actions psb-menu-anchor">
                      <Show when={confirmArchiveId() === project.id}>
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmArchiveId(null);
                            props.onRemoveProject?.(project.id);
                          }}
                          class="psb-archive-confirm"
                        >
                          Archive
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmArchiveId(null)}
                          class="psb-text-action"
                        >
                          No
                        </button>
                      </Show>

                      <Show when={confirmArchiveId() !== project.id}>
                        <button
                          type="button"
                          title={`Open ${project.name} workspace`}
                          aria-label={`Open ${project.name} workspace`}
                          onClick={() => props.onSelectProject(project)}
                          class="psb-icon-btn psb-hover-show"
                        >
                          <svg
                            viewBox="0 0 16 16"
                            width="13"
                            height="13"
                            fill="none"
                            stroke="currentColor"
                            stroke-width="1.5"
                            aria-hidden="true"
                          >
                            <path d="M5 11 11 5M6.5 5H11v4.5" stroke-linecap="round" stroke-linejoin="round" />
                          </svg>
                        </button>
                        <button
                          type="button"
                          title={`Project actions for ${project.name}`}
                          aria-label={`Project actions for ${project.name}`}
                          onClick={() => setMenuProjectId((prev) => (prev === project.id ? null : project.id))}
                          class="psb-icon-btn psb-hover-show"
                          data-open={menuOpen() ? "true" : "false"}
                        >
                          <svg
                            viewBox="0 0 16 16"
                            width="14"
                            height="14"
                            fill="currentColor"
                            aria-hidden="true"
                          >
                            <circle cx="3.5" cy="8" r="1.15" />
                            <circle cx="8" cy="8" r="1.15" />
                            <circle cx="12.5" cy="8" r="1.15" />
                          </svg>
                        </button>
                      </Show>

                      <Show when={menuOpen()}>
                        <div class="psb-popover">
                          <button
                            type="button"
                            onClick={() => {
                              setMenuProjectId(null);
                              props.onSelectProject(project);
                            }}
                            class="psb-popover-item"
                          >
                            Open workspace
                          </button>
                          <Show when={props.onCreateBotInProject}>
                            <button
                              type="button"
                              onClick={() => {
                                setMenuProjectId(null);
                                props.onCreateBotInProject?.(project);
                              }}
                              class="psb-popover-item"
                            >
                              New agent in project
                            </button>
                          </Show>
                          <Show when={props.onAssignAgentToProject && props.unassignedAgents.length > 0}>
                            <button
                              type="button"
                              onClick={() => {
                                setMenuProjectId(null);
                                if (!isExpanded()) props.onToggleProject(project);
                                setAssigningProjectId(project.id);
                              }}
                              class="psb-popover-item"
                            >
                              Assign existing agent…
                            </button>
                          </Show>
                          <Show when={props.onCreateChannelInProject}>
                            <button
                              type="button"
                              onClick={() => {
                                setMenuProjectId(null);
                                props.onCreateChannelInProject?.(project);
                              }}
                              class="psb-popover-item"
                            >
                              New channel
                            </button>
                          </Show>
                          <Show when={props.onAddFolderToProject}>
                            <button
                              type="button"
                              onClick={() => {
                                setMenuProjectId(null);
                                props.onAddFolderToProject?.(project);
                              }}
                              class="psb-popover-item"
                            >
                              Add folder…
                            </button>
                          </Show>
                          <Show when={props.onRemoveProject}>
                            <div class="psb-popover-sep" />
                            <button
                              type="button"
                              onClick={() => {
                                setMenuProjectId(null);
                                setConfirmArchiveId(project.id);
                              }}
                              class="psb-popover-item psb-popover-danger"
                            >
                              Archive project
                            </button>
                          </Show>
                        </div>
                      </Show>
                    </div>
                  </div>

                  {/* Clean Codex-style indented children */}
                  <Show when={isExpanded()}>
                    <div class="psb-children">
                      <Show when={props.renderProjectBossBot}>
                        {props.renderProjectBossBot?.(project)}
                      </Show>

                      <For
                        each={projectAgents()}
                        fallback={
                          <div class="psb-no-agents">No agents yet</div>
                        }
                      >
                        {(agent) => {
                          const agentActive = () => props.activeAgentId === agent.id;
                          const unread = () => props.unreadAgentIds.has(agent.id);
                          return (
                            <div class="psb-agent-row" data-active={agentActive() ? "true" : "false"}>
                              <button
                                type="button"
                                onClick={() => props.onSelectAgent(agent.id)}
                                title={agent.name}
                                class="psb-agent-btn"
                              >
                                <span class="psb-agent-avatar">
                                  <AgentAvatar agent={agent} motion="idle" mood="idle" />
                                </span>
                                <span class="psb-agent-name">{agent.name}</span>
                                <Show when={unread()}>
                                  <span class="psb-unread-dot" aria-label="Unread messages" />
                                </Show>
                              </button>
                              <Show when={props.onRemoveAgentFromProject}>
                                <button
                                  type="button"
                                  title={`Remove ${agent.name} from ${project.name}`}
                                  aria-label={`Remove ${agent.name} from ${project.name}`}
                                  onClick={() => props.onRemoveAgentFromProject?.(project, agent.id)}
                                  class="psb-icon-btn psb-agent-remove"
                                >
                                  ×
                                </button>
                              </Show>
                            </div>
                          );
                        }}
                      </For>

                      <Show when={assigningProjectId() === project.id && props.unassignedAgents.length > 0}>
                        <div class="psb-assign-box">
                          <div class="psb-assign-head">
                            <span>Assign to {project.name}</span>
                            <button
                              type="button"
                              onClick={() => setAssigningProjectId(null)}
                              class="psb-text-action"
                            >
                              Done
                            </button>
                          </div>
                          <For each={props.unassignedAgents}>
                            {(candidate) => (
                              <button
                                type="button"
                                onClick={() => {
                                  setAssigningProjectId(null);
                                  props.onAssignAgentToProject?.(project, candidate.id);
                                }}
                                class="psb-popover-item"
                              >
                                <span class="h-4 w-4 shrink-0 overflow-hidden rounded">
                                  <AgentAvatar agent={candidate} motion="idle" mood="idle" />
                                </span>
                                <span class="truncate">{candidate.name}</span>
                              </button>
                            )}
                          </For>
                        </div>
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
