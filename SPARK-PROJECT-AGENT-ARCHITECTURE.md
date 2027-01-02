# SPARK Projects — Project Agent Architecture

## Ownership Model

```text
projects (1) ──── (N) project_folders  (1 primary + N additional)
   │
   └──── (N) project_agents            (agent_id PK → single owning project)
               │
               ├── working_directory   (validated inside authorized project roots)
               └── immediate root access via ProjectStore.effectiveFoldersForAgent()
```

- Every project-created agent (via sidebar `+ Bot`, Project Workspace `+ New Agent`, Boss Bot `onOpenCreateAgent`, or Boss Bot `createRealAgent`) persists an explicit `project_agents` row referencing its owning `project_id`.
- `agent_id` is the `PRIMARY KEY`, guaranteeing an agent belongs to at most one owning project and cannot appear simultaneously under two projects or under both a project and `Unassigned`.
- `ProjectStore.effectiveFoldersForAgent`, `effectiveReadOnlyFoldersForAgent`, and `effectiveAllFoldersForAgent` query the `UNION` of `project_agents` and `project_threads`, so project agents immediately inherit access to all authorized project roots without requiring Turbo mode or sending a Boss Bot message first.

## Sidebar Hierarchy (Codex-Style Collapsible Folders)

```text
PROJECTS (N)
  ▾ Downloads  1                (click row to expand/collapse; persisted in localStorage)
      [Boss Bot card]           (shown inside expanded active project)
      [Agent row]               (avatar, name, preview, unread dot, remove-from-project ×)
      + Bot  + Assign  + Channel  + Folder
  ▸ Other Project  0

Unassigned
  [Spark helper]                (ordinary independent bots only)
  [mimic]
```

- `WorkspaceSidebar.tsx` derives `unassignedAgents` strictly by excluding `projectsCtx.assignedAgentIds()` from the rendered `<Sidebar agents={...} />` list.
- Full `agentList()` remains intact for `activeAgent`, unread counts, back/forward history, and keyboard shortcuts.
- Expanding/collapsing a project persists in `localStorage` (`spark:expanded-project-ids`).
- `+ Assign` lets users explicitly move any existing unassigned agent into a project (one click, zero duplication, zero name guessing).
- Removing an agent (`×`) deletes only the `project_agents` row and returns the agent to `Unassigned` with all conversation history preserved.

## Creation Flow

1. `openAgentSetup({ projectId })` stores `pendingAgentProjectId` in `ProjectsContext` (instead of discarding it).
2. `agent-actions.tsx` `createAgent()` creates the agent via existing SPARK infrastructure.
3. If `pendingAgentProjectId` is set, it calls `window.openbot.projects.assignAgent({ projectId, agentId })`, updates `agentMemberships`, expands the owning project, and clears `pendingAgentProjectId`.
4. If ownership persistence fails, an explicit error toast is shown rather than faking membership.
