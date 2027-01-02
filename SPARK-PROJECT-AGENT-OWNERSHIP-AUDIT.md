# SPARK Projects — Project Agent Ownership Audit (Phase 0)

> Date: 2027-01-02 · Repo: `C:\Users\Haani\Documents\Spark 2.0\Spark`

## Observed Problem

In the SPARK sidebar:
- `PROJECTS (1)` shows `Downloads  1` (where `1` is `project.folders.length`, not agent count).
- `Unassigned` shows `Dowloads` (purple square project-created bot), `Spark helper`, and `mimic`.

## Verified Live Database Evidence (`%APPDATA%\SPARK\spark.db`, read-only)

- `projects`: 1 row (`proj-573aa6d3-fdeb-4125-a17f-db3aeb7d4bcc`, `name: "Downloads"`, `primary_folder_path: "C:\\Users\\Haani\\Downloads"`).
- `project_folders`: 1 row (`C:\Users\Haani\Downloads`, `read-write`).
- `project_threads`: **0 rows**.
- `boss_bot_members`: 3 rows (`bot-176a01a0`, `bot-212a3d23`, `bot-4b66c474`) — Boss Bot specialist metadata, not `projection_agents`.
- `projection_agents`: 11 rows, including `agent-96419f98-f709-4524-93d9-9d608ab141c9` (`name: "Dowloads"`, `description: "General-purpose assistant"`), with zero rows in `project_threads` or `boss_bot_members`.

## Root Causes

1. **No persistent `project_agents` ownership table:** Migrations `0094-projects-core.ts` and `0098-project-platform.ts` only store `project_threads` (created lazily after a Boss Bot delegation sends a message), not direct agent-to-project ownership.
2. **Project context discarded on bot creation:** `WorkspaceSidebar.tsx:483` (`onCreateBotInProject`) and `WorkspaceShell.tsx:573/598` called `projectsCtx.selectProject(null); openAgentSetup();`, stripping `projectId` and `primaryFolderPath` before `agent-actions.tsx` called `createAgent`.
3. **Flat sidebar rendering:** `WorkspaceSidebar.tsx` passed the unfiltered `agentList()` directly into `<Sidebar />`, so every agent rendered under `Unassigned` regardless of project ownership. `ProjectsSidebarSection.tsx` rendered only folder rows without nested agents or expand/collapse state.
4. **Root authorization relied solely on `project_threads`:** `ProjectStore.effectiveFoldersForAgent` / `effectiveReadOnlyFoldersForAgent` / `effectiveAllFoldersForAgent` queried only `project_threads`, so newly created project agents didn't inherit project root access until a thread binding existed.

## Migration Safety Assessment

- Existing `Dowloads` agent has **no** foreign-key or metadata link to `Downloads` in `spark.db` (only a fuzzy display-name typo). Per strict ownership rules, migration `0099-project-agents.ts` MUST NOT auto-assign by name similarity.
- Migration `0099-project-agents.ts` creates `project_agents(agent_id PRIMARY KEY, project_id REFERENCES projects(id) ON DELETE CASCADE, working_directory, created_at, updated_at)` and idempotently backfills only reliably evidenced links from `project_threads` and real `boss_bot_members` rows present in `projection_agents`.
- Users can explicitly assign existing unassigned agents (like `Dowloads`) to a project via the UI with zero data loss or duplication.
- Deleting a project cascades only the `project_agents` membership row — never deleting agents or conversations.
