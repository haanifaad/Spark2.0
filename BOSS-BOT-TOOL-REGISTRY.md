# Boss Bot — Tool Registry

**Source of Truth:** `src/backend/projects/boss-bot-tools.ts` (`BOSS_BOT_TOOL_SPECS`, `BOSS_BOT_TOOL_MAP`, `BOSS_BOT_READ_TOOLS`, `executeReadTool`)

Every action emitted by the LLM is checked against `BOSS_BOT_TOOL_MAP` and strictly validated by its `validate()` function before execution. Unregistered tool names, missing required arguments, oversized strings, null bytes, and invalid enums are dropped before execution.

## Read / Query Tools (`kind: "read"`, safe for multi-step follow-up)

| Tool | Backing Service | Description |
|---|---|---|
| `inspect_folders` | `inspectProjectDirectories` | Live folder scan respecting exclusions & Secret Firewall |
| `list_agents` | `BossBotRuntimeBridge.listRealAgents` | Lists live SPARK agents (id, name, provider, model, description) |
| `list_channels` | `BossBotRuntimeBridge.listRealChannels` | Lists real channels and member counts |
| `get_project_status` | `refreshHealth` + stores | Live health score, tasks by state, approvals, preset, X-Ray & verification |
| `list_tasks` | `BossBotStore` + `ProjectIntelligenceStore` | Orchestrated Boss Bot tasks (with `projectTaskId`) and project tasks |
| `get_task_details` | `BossBotStore` / `ProjectIntelligenceStore` | Full task details, acceptance criteria, error, and recovery diagnosis |
| `list_worktrees` | `listProjectWorktrees` | Lists real Git worktrees registered to the primary repo |
| `get_latest_verification` | `ProjectIntelligenceStore.listVerificationRuns` | Latest verification runs and command output tails |
| `get_xray_report` | `ProjectIntelligenceStore.getLatestXRaySummary` | Latest X-Ray summary (counts, routes, schemas, entry points) |
| `read_project_file` | `ProjectFilesystemService.readFile` | Reads file inside authorized root (canonical path + realpath + Secret Firewall) |
| `search_project_files` | `ProjectFilesystemService.searchFiles` | Searches filenames and text across authorized roots |
| `list_instructions` | `ProjectPlatformStore.listInstructions` | Lists project-level and root-level instructions |
| `supervise` | `BossBotService.superviseTick` | Detects stalls, timeouts, failures, duplicate tasks, and worktree conflicts |

## Write & Control Tools

| Tool | Kind | Safety / Enforcement |
|---|---|---|
| `create_bot` | `write` | Honors `read-only` deny and `autoCreateBots` policy; creates real SPARK agent via `runtimeBridge` |
| `create_channel` | `write` | Blocked in `read-only`; creates real channel via `runtimeBridge` |
| `delegate_agent` | `control` | Blocked in `read-only` & disabled bots; tracks `project_executions` & `idempotencyKey`; reports *dispatched (awaiting result)* |
| `run_xray` | `read` | Real X-Ray scan persisted via `intel.saveXRayReport` |
| `run_verification` | `control` | Real command verification honoring Restricted Mode & policy rules |
| `pause_team` | `control` | Pauses active orchestrated tasks & syncs linked `project_tasks` |
| `resume_team` | `control` | Resumes paused tasks (disabled bots stay queued) & syncs `project_tasks` |
| `plan_objective` | `write` | Calls `planObjectiveWithLlm`; persists provenance & links `project_task_id` |
| `create_project_task` | `write` | Inserts real task in `project_tasks` |
| `update_project_task` | `write` | Updates status/priority of existing `project_tasks` row |
| `reassign_task` | `control` | Enrolls agent if needed and assigns orchestrated task |
| `cancel_task` | `control` | Transitions orchestrated task to `cancelled` & syncs `project_tasks` |
| `disable_bot` | `control` | User-created bots ALWAYS require approval (even in Turbo) |
| `stop_agent` | `control` | Calls `runtimeBridge.stopRealAgent` if supported; honestly reports unsupported otherwise |

## Non-Overridable Approval Request Tools (`kind: "approval_request"`, `requiresApproval: true`)

| Tool | Binding Captured at Request Time | Executor on Approval |
|---|---|---|
| `request_delete_file` | Canonical path, `lstat`/realpath check, symlink & directory rejection, SHA-256 content+metadata fingerprint, consequences, 30m expiry | `safeDeleteProjectFile` (re-verifies fingerprint & removes single file) |
| `request_merge_worktree` | Branch, repo HEAD SHA, worktree HEAD SHA, SHA-256 fingerprint, consequences, 30m expiry | `mergeProjectWorktree` (re-verifies HEADs, clean trees, aborts cleanly on conflicts) |
| `request_change_permissions` | `previousPreset`, requested preset/rule, SHA-256 fingerprint, consequences, 30m expiry | `applyProjectPermissionChange` (verifies preset unchanged, records `prev → new`, verifies DB persistence) |
