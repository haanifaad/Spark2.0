import type {
  ProjectExecution,
  ProjectFsEntry,
  ProjectFsReadResult,
  ProjectFsSearchHit,
  ProjectInstruction,
  ProjectObjective,
  ProjectObjectiveStatus,
  ProjectRootContextIndex,
  ProjectSession,
  ProjectSessionMemory,
  ProjectSessionMemoryType,
} from "@spark/contracts/ipc-project-platform";
import type { ProjectSummary } from "@spark/contracts/ipc-projects";
import { createEffect, createSignal, For, Show } from "solid-js";
import "./projects.css";

export function ProjectExplorerPanel(props: { project: ProjectSummary; flash: (msg: string) => void }) {
  const [selectedRoot, setSelectedRoot] = createSignal<string>("");
  const [relPath, setRelPath] = createSignal<string>("");
  const [entries, setEntries] = createSignal<ProjectFsEntry[]>([]);
  const [blockedSecrets, setBlockedSecrets] = createSignal(0);
  const [preview, setPreview] = createSignal<ProjectFsReadResult | null>(null);
  const [searchQuery, setSearchQuery] = createSignal("");
  const [searchHits, setSearchHits] = createSignal<ProjectFsSearchHit[]>([]);
  const [busy, setBusy] = createSignal(false);

  const loadDir = async (rootPath: string, relativePath: string) => {
    if (!rootPath) return;
    setBusy(true);
    try {
      const res = await window.openbot.projects.listDirectory({
        projectId: props.project.id,
        rootPath,
        relativePath,
      });
      setSelectedRoot(rootPath);
      setRelPath(res.relativePath);
      setEntries(res.entries);
      setBlockedSecrets(res.blockedSecrets);
    } catch (err) {
      props.flash(err instanceof Error ? err.message : "Could not list folder.");
    } finally {
      setBusy(false);
    }
  };

  createEffect(
    () => props.project.id,
    () => {
      const first = props.project.folders.find((f) => f.found) ?? props.project.folders[0];
      setPreview(null);
      setSearchHits([]);
      if (first?.found) void loadDir(first.path, "");
      else {
        setSelectedRoot(first?.path ?? "");
        setEntries([]);
      }
    },
  );

  const openEntry = async (entry: ProjectFsEntry) => {
    if (entry.isDir) {
      await loadDir(selectedRoot(), entry.relativePath);
      return;
    }
    try {
      const doc = await window.openbot.projects.readFile({
        projectId: props.project.id,
        rootPath: selectedRoot(),
        relativePath: entry.relativePath,
      });
      setPreview(doc);
    } catch (err) {
      props.flash(err instanceof Error ? err.message : "Could not read file.");
    }
  };

  const runSearch = async () => {
    const q = searchQuery().trim();
    if (!q) {
      setSearchHits([]);
      return;
    }
    setBusy(true);
    try {
      setSearchHits(await window.openbot.projects.searchFiles({ projectId: props.project.id, query: q, limit: 40 }));
    } catch (err) {
      props.flash(err instanceof Error ? err.message : "Search failed.");
    } finally {
      setBusy(false);
    }
  };

  const goUp = () => {
    const parts = relPath().split("/").filter(Boolean);
    parts.pop();
    void loadDir(selectedRoot(), parts.join("/"));
  };

  return (
    <div class="flex flex-col gap-4">
      <div class="flex flex-wrap items-center gap-2">
        <For
          each={props.project.folders}
          fallback={
            <span class="text-[13px]" style={{ color: "var(--spark-text-muted)" }}>
              No project roots attached.
            </span>
          }
        >
          {(root) => (
            <button
              type="button"
              data-active={selectedRoot() === root.path ? "true" : "false"}
              onClick={() => void loadDir(root.path, "")}
              class="proj-root-btn"
            >
              <span>{root.name}/</span>
              <Show when={root.isPrimary}>
                <span class="proj-badge proj-badge-accent">Primary</span>
              </Show>
              <span class="text-[11.5px]" style={{ color: "var(--spark-text-muted)" }}>
                {root.accessMode === "read-only" ? "RO" : "RW"}
              </span>
              <Show when={!root.found}>
                <span class="proj-badge proj-badge-danger">Missing</span>
              </Show>
            </button>
          )}
        </For>
      </div>

      <div class="flex gap-2">
        <input
          type="text"
          value={searchQuery()}
          onInput={(e) => setSearchQuery(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void runSearch();
          }}
          placeholder="Search files & text across all authorized project roots..."
          class="proj-input flex-1"
        />
        <button
          type="button"
          disabled={busy()}
          onClick={() => void runSearch()}
          class="proj-btn proj-btn-accent"
        >
          Search
        </button>
      </div>

      <Show when={searchHits().length > 0}>
        <div class="proj-card-compact">
          <div
            class="mb-2 flex items-center justify-between text-[12.5px]"
            style={{ color: "var(--spark-text-muted)" }}
          >
            <span>Cross-root matches ({searchHits().length})</span>
            <button
              type="button"
              onClick={() => setSearchHits([])}
              class="proj-btn proj-btn-ghost proj-btn-sm"
            >
              Clear
            </button>
          </div>
          <div class="flex max-h-52 flex-col gap-1 overflow-y-auto">
            <For each={searchHits()}>
              {(hit) => (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      setPreview(
                        await window.openbot.projects.readFile({
                          projectId: props.project.id,
                          rootPath: hit.rootPath,
                          relativePath: hit.relativePath,
                        }),
                      );
                    } catch (err) {
                      props.flash(err instanceof Error ? err.message : "Could not open file.");
                    }
                  }}
                  class="proj-list-item justify-start"
                >
                  <span class="proj-badge proj-badge-accent shrink-0">{hit.rootName}</span>
                  <span class="truncate font-mono text-[12.5px]" style={{ color: "var(--spark-text-primary)" }}>
                    {hit.relativePath}
                  </span>
                  <Show when={hit.line !== null}>
                    <span class="shrink-0 text-[11.5px]" style={{ color: "var(--spark-text-muted)" }}>
                      :{hit.line}
                    </span>
                  </Show>
                  <span class="truncate text-[12px]" style={{ color: "var(--spark-text-muted)" }}>
                    {hit.kind === "content" ? hit.preview : ""}
                  </span>
                </button>
              )}
            </For>
          </div>
        </div>
      </Show>

      <div class="grid gap-4 lg:grid-cols-2">
        <div class="proj-card-compact">
          <div class="mb-2.5 flex items-center justify-between gap-2 text-[13px]">
            <div class="flex min-w-0 items-center gap-2">
              <Show when={relPath()}>
                <button type="button" onClick={goUp} class="proj-btn proj-btn-sm">
                  ↑
                </button>
              </Show>
              <span class="truncate font-mono text-[12.5px]" style={{ color: "var(--spark-text-secondary)" }}>
                /{relPath()}
              </span>
            </div>
            <Show when={blockedSecrets() > 0}>
              <span class="proj-badge proj-badge-success shrink-0">{blockedSecrets()} secret(s) hidden</span>
            </Show>
          </div>
          <div class="flex max-h-[420px] flex-col gap-0.5 overflow-y-auto">
            <For
              each={entries()}
              fallback={
                <p class="py-3 text-[13px]" style={{ color: "var(--spark-text-muted)" }}>
                  Directory empty or unavailable.
                </p>
              }
            >
              {(entry) => (
                <button
                  type="button"
                  onClick={() => void openEntry(entry)}
                  class="proj-list-item"
                >
                  <span class="truncate" style={{ color: "var(--spark-text-primary)" }}>
                    {entry.isDir ? `▸ ${entry.name}/` : entry.name}
                  </span>
                  <Show when={!entry.isDir}>
                    <span class="shrink-0 text-[11.5px]" style={{ color: "var(--spark-text-muted)" }}>
                      {entry.sizeBytes} B
                    </span>
                  </Show>
                </button>
              )}
            </For>
          </div>
        </div>

        <div class="proj-inset p-3.5">
          <Show
            when={preview()}
            fallback={
              <p class="py-3 text-[13px]" style={{ color: "var(--spark-text-muted)" }}>
                Select a file from any project root to inspect it.
              </p>
            }
          >
            {(doc) => (
              <div class="flex flex-col gap-2.5">
                <div class="flex items-center justify-between gap-2 text-[12px]">
                  <span class="truncate font-mono font-medium" style={{ color: "var(--spark-accent-text)" }}>
                    {doc().rootName}/{doc().relativePath}
                  </span>
                  <span class="shrink-0" style={{ color: "var(--spark-text-muted)" }}>
                    {doc().accessMode} · {doc().sizeBytes} B{doc().truncated ? " (truncated)" : ""}
                  </span>
                </div>
                <pre
                  class="max-h-[400px] overflow-auto whitespace-pre-wrap font-mono text-[12.5px] leading-relaxed"
                  style={{ color: "var(--spark-text-secondary)" }}
                >
                  {doc().content}
                </pre>
              </div>
            )}
          </Show>
        </div>
      </div>
    </div>
  );
}

export function ProjectSessionsPanel(props: { project: ProjectSummary; flash: (msg: string) => void; onDecisionAdded?: () => void }) {
  const [sessions, setSessions] = createSignal<ProjectSession[]>([]);
  const [selectedId, setSelectedId] = createSignal<string | null>(null);
  const [memories, setMemories] = createSignal<ProjectSessionMemory[]>([]);
  const [newName, setNewName] = createSignal("");
  const [newMemType, setNewMemType] = createSignal<ProjectSessionMemoryType>("fact");
  const [newMemContent, setNewMemContent] = createSignal("");

  const loadSessions = async (projectId: string) => {
    const list = await window.openbot.projects.listSessions({ projectId }).catch(() => []);
    setSessions(list);
    const keep = list.find((s) => s.id === selectedId()) ?? list[0] ?? null;
    setSelectedId(keep?.id ?? null);
    if (keep) {
      setMemories(await window.openbot.projects.listSessionMemories({ projectId, sessionId: keep.id }).catch(() => []));
    } else {
      setMemories([]);
    }
  };

  createEffect(
    () => props.project.id,
    (projectId) => {
      void loadSessions(projectId);
    },
  );

  const selectSession = async (sessionId: string) => {
    setSelectedId(sessionId);
    setMemories(
      await window.openbot.projects.listSessionMemories({ projectId: props.project.id, sessionId }).catch(() => []),
    );
  };

  return (
    <div class="grid gap-4 lg:grid-cols-3">
      <div class="proj-card">
        <div class="proj-section-title mb-3">Independent Sessions</div>
        <div class="mb-3 flex gap-2">
          <input
            type="text"
            value={newName()}
            onInput={(e) => setNewName(e.currentTarget.value)}
            placeholder="New session name..."
            class="proj-input flex-1"
          />
          <button
            type="button"
            onClick={async () => {
              if (!newName().trim()) return;
              try {
                const created = await window.openbot.projects.createSession({
                  projectId: props.project.id,
                  name: newName().trim(),
                });
                setNewName("");
                await loadSessions(props.project.id);
                await selectSession(created.id);
              } catch (err) {
                props.flash(err instanceof Error ? err.message : "Could not create session.");
              }
            }}
            class="proj-btn proj-btn-accent proj-btn-sm"
          >
            Create
          </button>
        </div>
        <div class="flex flex-col gap-2">
          <For
            each={sessions()}
            fallback={
              <p class="text-[13px]" style={{ color: "var(--spark-text-muted)" }}>
                No sessions yet.
              </p>
            }
          >
            {(sess) => (
              <div
                class="flex items-center justify-between gap-2 rounded-xl px-2.5 py-2"
                style={{
                  border:
                    selectedId() === sess.id
                      ? "1px solid var(--spark-accent)"
                      : "1px solid var(--spark-border)",
                  background:
                    selectedId() === sess.id ? "var(--spark-accent-soft)" : "var(--spark-bg-canvas)",
                }}
              >
                <button
                  type="button"
                  onClick={() => void selectSession(sess.id)}
                  class="min-w-0 flex-1 cursor-pointer truncate border-0 bg-transparent p-0 text-left"
                >
                  <div class="truncate text-[13px] font-medium" style={{ color: "var(--spark-text-primary)" }}>
                    {sess.name}
                  </div>
                  <div class="text-[11.5px] capitalize" style={{ color: "var(--spark-text-muted)" }}>
                    {sess.status}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await window.openbot.projects.updateSession({
                        projectId: props.project.id,
                        sessionId: sess.id,
                        status: sess.status === "active" ? "archived" : "active",
                      });
                      await loadSessions(props.project.id);
                    } catch (err) {
                      props.flash(err instanceof Error ? err.message : "Could not update session.");
                    }
                  }}
                  class="proj-btn proj-btn-sm"
                >
                  {sess.status === "active" ? "Archive" : "Restore"}
                </button>
              </div>
            )}
          </For>
        </div>
      </div>

      <div class="proj-card lg:col-span-2">
        <div class="proj-section-title">Isolated Session Memory</div>
        <p class="proj-section-desc mb-3">
          Memories here stay private to the selected session unless promoted into shared Project Decisions.
        </p>
        <Show
          when={selectedId()}
          fallback={
            <p class="text-[13px]" style={{ color: "var(--spark-text-muted)" }}>
              Create or select a session.
            </p>
          }
        >
          {(sid) => (
            <>
              <div class="mb-3 flex flex-wrap gap-2">
                <select
                  value={newMemType()}
                  onChange={(e) => setNewMemType(e.currentTarget.value as ProjectSessionMemoryType)}
                  class="proj-select"
                >
                  <option value="fact">Fact</option>
                  <option value="decision">Decision</option>
                  <option value="constraint">Constraint</option>
                  <option value="progress">Progress</option>
                  <option value="issue">Issue</option>
                </select>
                <input
                  type="text"
                  value={newMemContent()}
                  onInput={(e) => setNewMemContent(e.currentTarget.value)}
                  placeholder="Record a fact, constraint, or discovery for this session..."
                  class="proj-input flex-1"
                />
                <button
                  type="button"
                  onClick={async () => {
                    if (!newMemContent().trim()) return;
                    try {
                      const created = await window.openbot.projects.addSessionMemory({
                        projectId: props.project.id,
                        sessionId: sid(),
                        type: newMemType(),
                        content: newMemContent().trim(),
                      });
                      setMemories((prev) => [created, ...prev]);
                      setNewMemContent("");
                    } catch (err) {
                      props.flash(err instanceof Error ? err.message : "Could not save memory.");
                    }
                  }}
                  class="proj-btn proj-btn-accent"
                >
                  Save
                </button>
              </div>
              <div class="flex flex-col gap-2">
                <For
                  each={memories()}
                  fallback={
                    <p class="text-[13px]" style={{ color: "var(--spark-text-muted)" }}>
                      No private memories in this session yet.
                    </p>
                  }
                >
                  {(mem) => (
                    <div class="proj-inset flex items-start justify-between gap-2.5 text-[13px]">
                      <div class="min-w-0 flex-1">
                        <span class="proj-badge proj-badge-accent mr-2 uppercase">{mem.type}</span>
                        <span style={{ color: "var(--spark-text-secondary)" }}>{mem.content}</span>
                      </div>
                      <div class="flex shrink-0 gap-1.5">
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await window.openbot.projects.promoteSessionMemory({
                                projectId: props.project.id,
                                sessionId: sid(),
                                memoryId: mem.id,
                                title: mem.content.slice(0, 72),
                              });
                              props.flash("Promoted to shared Project Decisions.");
                              props.onDecisionAdded?.();
                            } catch (err) {
                              props.flash(err instanceof Error ? err.message : "Could not promote memory.");
                            }
                          }}
                          class="proj-btn proj-btn-sm"
                        >
                          Promote
                        </button>
                        <button
                          type="button"
                          aria-label="Delete memory"
                          onClick={async () => {
                            try {
                              await window.openbot.projects.deleteSessionMemory({
                                projectId: props.project.id,
                                sessionId: sid(),
                                memoryId: mem.id,
                              });
                              setMemories((prev) => prev.filter((m) => m.id !== mem.id));
                            } catch (err) {
                              props.flash(err instanceof Error ? err.message : "Could not delete memory.");
                            }
                          }}
                          class="proj-btn proj-btn-danger proj-btn-sm"
                        >
                          ×
                        </button>
                      </div>
                    </div>
                  )}
                </For>
              </div>
            </>
          )}
        </Show>
      </div>
    </div>
  );
}

export function ProjectObjectivesPanel(props: {
  project: ProjectSummary;
  serverId?: string;
  flash: (msg: string) => void;
  onTasksChanged?: () => void;
}) {
  const [objectives, setObjectives] = createSignal<ProjectObjective[]>([]);
  const [executions, setExecutions] = createSignal<ProjectExecution[]>([]);
  const [title, setTitle] = createSignal("");
  const [description, setDescription] = createSignal("");
  const [planningId, setPlanningId] = createSignal<string | null>(null);

  const load = async (projectId: string) => {
    const [objs, execs] = await Promise.all([
      window.openbot.projects.listObjectives({ projectId }).catch(() => []),
      window.openbot.projects.listExecutions({ projectId }).catch(() => []),
    ]);
    setObjectives(objs);
    setExecutions(execs);
  };

  createEffect(
    () => props.project.id,
    (projectId) => {
      void load(projectId);
    },
  );

  const transition = async (objectiveId: string, status: ProjectObjectiveStatus) => {
    try {
      const updated = await window.openbot.projects.transitionObjective({
        projectId: props.project.id,
        objectiveId,
        status,
      });
      setObjectives((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
    } catch (err) {
      props.flash(err instanceof Error ? err.message : "Invalid state transition.");
    }
  };

  return (
    <div class="flex flex-col gap-5">
      <div class="proj-card">
        <div class="proj-section-title mb-3">Autonomous Objectives</div>
        <div class="flex flex-col gap-2.5">
          <input
            type="text"
            value={title()}
            onInput={(e) => setTitle(e.currentTarget.value)}
            placeholder="Objective title (e.g. Add notification quiet hours across desktop & web)"
            class="proj-input w-full"
          />
          <div class="flex gap-2">
            <input
              type="text"
              value={description()}
              onInput={(e) => setDescription(e.currentTarget.value)}
              placeholder="Expected outcome or constraints (optional)"
              class="proj-input flex-1"
            />
            <button
              type="button"
              onClick={async () => {
                if (!title().trim()) return;
                try {
                  const created = await window.openbot.projects.createObjective({
                    projectId: props.project.id,
                    title: title().trim(),
                    description: description().trim(),
                  });
                  setObjectives((prev) => [created, ...prev]);
                  setTitle("");
                  setDescription("");
                } catch (err) {
                  props.flash(err instanceof Error ? err.message : "Could not create objective.");
                }
              }}
              class="proj-btn proj-btn-accent"
            >
              Create Objective
            </button>
          </div>
        </div>
      </div>

      <div class="flex flex-col gap-2.5">
        <For
          each={objectives()}
          fallback={
            <p class="text-[13px]" style={{ color: "var(--spark-text-muted)" }}>
              No objectives yet.
            </p>
          }
        >
          {(obj) => (
            <div class="proj-card-compact flex flex-wrap items-center justify-between gap-3">
              <div class="min-w-0 flex-1">
                <div class="flex flex-wrap items-center gap-2">
                  <span class="truncate text-[14px] font-semibold" style={{ color: "var(--spark-text-primary)" }}>
                    {obj.title}
                  </span>
                  <span class="proj-badge proj-badge-accent uppercase">{obj.status}</span>
                </div>
                <Show when={obj.description}>
                  <div class="mt-1 text-[13px]" style={{ color: "var(--spark-text-muted)" }}>
                    {obj.description}
                  </div>
                </Show>
              </div>
              <button
                type="button"
                disabled={planningId() === obj.id}
                onClick={async () => {
                  setPlanningId(obj.id);
                  try {
                    await transition(obj.id, "research");
                    const planned = await window.openbot.bossBot.planObjective(
                      {
                        projectId: props.project.id,
                        objective: `${obj.title}${obj.description ? ` — ${obj.description}` : ""}`,
                      },
                      props.serverId,
                    );
                    await transition(obj.id, "planned");
                    props.flash(`Planned ${planned.tasks.length} task(s) via Boss Bot.`);
                    props.onTasksChanged?.();
                  } catch (err) {
                    props.flash(err instanceof Error ? err.message : "Planning failed.");
                  } finally {
                    setPlanningId(null);
                  }
                }}
                class="proj-btn proj-btn-purple proj-btn-sm"
              >
                {planningId() === obj.id ? "Planning…" : "Plan with Boss Bot"}
              </button>
            </div>
          )}
        </For>
      </div>

      <div class="proj-card">
        <div class="proj-section-title mb-2">Execution Records ({executions().length})</div>
        <For
          each={executions()}
          fallback={
            <p class="text-[13px]" style={{ color: "var(--spark-text-muted)" }}>
              No executions recorded yet.
            </p>
          }
        >
          {(ex) => (
            <div class="py-2.5 text-[13px]" style={{ "border-top": "1px solid var(--spark-border)" }}>
              <div class="flex items-center justify-between gap-2">
                <span class="font-mono text-[12px]" style={{ color: "var(--spark-accent-text)" }}>
                  {ex.id}
                </span>
                <span class="proj-badge uppercase">{ex.status}</span>
              </div>
              <Show when={ex.error}>
                <div class="mt-1 text-[12.5px]" style={{ color: "var(--spark-danger-text)" }}>
                  {ex.error}
                </div>
              </Show>
              <Show when={ex.resultSummary}>
                <div class="mt-1 text-[12.5px]" style={{ color: "var(--spark-success-text)" }}>
                  {ex.resultSummary}
                </div>
              </Show>
            </div>
          )}
        </For>
      </div>
    </div>
  );
}

export function ProjectKnowledgePanel(props: { project: ProjectSummary; flash: (msg: string) => void }) {
  const [indexes, setIndexes] = createSignal<ProjectRootContextIndex[]>([]);
  const [instructions, setInstructions] = createSignal<ProjectInstruction[]>([]);
  const [busy, setBusy] = createSignal(false);
  const [title, setTitle] = createSignal("");
  const [content, setContent] = createSignal("");
  const [rootPath, setRootPath] = createSignal("");

  const load = async (projectId: string) => {
    const [idx, inst] = await Promise.all([
      window.openbot.projects.listRootIndexes({ projectId }).catch(() => []),
      window.openbot.projects.listInstructions({ projectId }).catch(() => []),
    ]);
    setIndexes(idx);
    setInstructions(inst);
  };

  createEffect(
    () => props.project.id,
    (projectId) => {
      void load(projectId);
    },
  );

  return (
    <div class="flex flex-col gap-5">
      <div class="proj-card">
        <div class="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div class="proj-section-title">Multi-Root Repository Discovery</div>
            <div class="proj-section-desc">
              Detects languages, frameworks, Git repos, entry points, and instruction files per root.
            </div>
          </div>
          <button
            type="button"
            disabled={busy()}
            onClick={async () => {
              setBusy(true);
              try {
                const next = await window.openbot.projects.discoverContext({ projectId: props.project.id });
                setIndexes(next);
                props.flash(`Indexed ${next.length} root(s).`);
              } catch (err) {
                props.flash(err instanceof Error ? err.message : "Context discovery failed.");
              } finally {
                setBusy(false);
              }
            }}
            class="proj-btn proj-btn-accent"
          >
            {busy() ? "Discovering…" : "Discover All Roots"}
          </button>
        </div>
        <div class="grid gap-3 md:grid-cols-2">
          <For
            each={indexes()}
            fallback={
              <p class="text-[13px]" style={{ color: "var(--spark-text-muted)" }}>
                Run discovery to index your project roots.
              </p>
            }
          >
            {(idx) => (
              <div class="proj-inset text-[13px]">
                <div class="flex items-center justify-between gap-2">
                  <span class="font-semibold" style={{ color: "var(--spark-text-primary)" }}>
                    {idx.rootName}/
                  </span>
                  <span class="proj-badge proj-badge-accent">
                    {idx.isGitRepo ? `git:${idx.gitBranch ?? "repo"}` : "non-git"} · {idx.status}
                  </span>
                </div>
                <div class="mt-1.5 text-[12px]" style={{ color: "var(--spark-text-muted)" }}>
                  {idx.fileCount} files · {idx.languages.join(", ") || "no languages detected"}
                </div>
                <Show when={idx.frameworks.length > 0}>
                  <div class="mt-1 text-[12.5px]" style={{ color: "var(--spark-text-secondary)" }}>
                    Frameworks: {idx.frameworks.join(", ")}
                  </div>
                </Show>
                <Show when={idx.instructionFiles.length > 0}>
                  <div class="mt-1 text-[12.5px]" style={{ color: "var(--spark-success-text)" }}>
                    Instructions: {idx.instructionFiles.join(", ")}
                  </div>
                </Show>
              </div>
            )}
          </For>
        </div>
      </div>

      <div class="proj-card">
        <div class="proj-section-title mb-3">Explicit Project & Root Instructions</div>
        <div class="mb-3 flex flex-col gap-2">
          <div class="flex flex-wrap gap-2">
            <input
              type="text"
              value={title()}
              onInput={(e) => setTitle(e.currentTarget.value)}
              placeholder="Instruction title (e.g. Reuse existing SQLite migrations)"
              class="proj-input flex-1"
            />
            <select
              value={rootPath()}
              onChange={(e) => setRootPath(e.currentTarget.value)}
              class="proj-select"
            >
              <option value="">All roots (project-level)</option>
              <For each={props.project.folders}>
                {(f) => <option value={f.path}>{f.name}/</option>}
              </For>
            </select>
          </div>
          <div class="flex gap-2">
            <input
              type="text"
              value={content()}
              onInput={(e) => setContent(e.currentTarget.value)}
              placeholder="Rule content followed by project agents..."
              class="proj-input flex-1"
            />
            <button
              type="button"
              onClick={async () => {
                if (!title().trim() || !content().trim()) return;
                try {
                  const saved = await window.openbot.projects.saveInstruction({
                    projectId: props.project.id,
                    rootPath: rootPath() || null,
                    title: title().trim(),
                    content: content().trim(),
                  });
                  setInstructions((prev) => [saved, ...prev]);
                  setTitle("");
                  setContent("");
                } catch (err) {
                  props.flash(err instanceof Error ? err.message : "Could not save instruction.");
                }
              }}
              class="proj-btn proj-btn-accent"
            >
              Save
            </button>
          </div>
        </div>
        <For
          each={instructions()}
          fallback={
            <p class="text-[13px]" style={{ color: "var(--spark-text-muted)" }}>
              No explicit instructions saved yet.
            </p>
          }
        >
          {(inst) => (
            <div
              class="flex items-start justify-between gap-3 py-2.5 text-[13px]"
              style={{ "border-top": "1px solid var(--spark-border)" }}
            >
              <div class="min-w-0 flex-1">
                <div class="font-medium" style={{ color: "var(--spark-text-primary)" }}>
                  {inst.title}{" "}
                  <span class="proj-badge proj-badge-accent ml-1.5 uppercase">{inst.priority}</span>
                </div>
                <div class="mt-0.5" style={{ color: "var(--spark-text-secondary)" }}>
                  {inst.content}
                </div>
              </div>
              <button
                type="button"
                aria-label="Delete instruction"
                onClick={async () => {
                  try {
                    await window.openbot.projects.deleteInstruction({
                      projectId: props.project.id,
                      instructionId: inst.id,
                    });
                    setInstructions((prev) => prev.filter((i) => i.id !== inst.id));
                  } catch (err) {
                    props.flash(err instanceof Error ? err.message : "Could not delete instruction.");
                  }
                }}
                class="proj-btn proj-btn-danger proj-btn-sm"
              >
                ×
              </button>
            </div>
          )}
        </For>
      </div>
    </div>
  );
}
