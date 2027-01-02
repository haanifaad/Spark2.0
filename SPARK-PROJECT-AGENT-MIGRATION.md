# SPARK Projects — Project Agent Migration (`0099-project-agents`)

## Schema

```sql
CREATE TABLE IF NOT EXISTS project_agents (
  agent_id TEXT PRIMARY KEY NOT NULL,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  working_directory TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS project_agents_project
  ON project_agents(project_id, created_at ASC);
```

## Idempotent Backfill Rules

1. Backfills `project_threads` rows where `agent_id IS NOT NULL`, the `project_id` exists in `projects`, and the `agent_id` exists in `projection_agents` (most recent thread wins via `ORDER BY pt.created_at DESC` + `INSERT OR IGNORE`).
2. Backfills `boss_bot_members` rows (when the table exists) where the `agent_id` exists in `projection_agents` (skips virtual `bot-*` metadata rows).
3. **Never guesses by name:** Unlinked bots whose display name resembles a project name (e.g., `Dowloads` vs `Downloads` in the inspected live `spark.db`) are intentionally left in `Unassigned` until explicitly assigned by the user via the new `+ Assign` action inside the expanded project folder.

## Lifecycle Safety

- **Archive project:** `project_agents` row stays intact; `listAllAgentMemberships()` and `effectiveFoldersForAgent()` exclude archived projects; restoring brings everything back.
- **Delete project:** `ON DELETE CASCADE` removes only the membership row in `project_agents`; agents and conversations remain intact and return to `Unassigned`.
- **Remove agent from project:** Deletes only the `project_agents` row; preserves agent identity and history.
- **Rename project / agent:** Uses stable IDs (`project_id`, `agent_id`), so renames never break ownership.
