# SPARK Projects — Architecture

**Updated:** 2027-01-02

```
ProjectWorkspaceView (12 tabs: Overview, Explorer, Sessions, Objectives, Tasks,
                      Knowledge, X-Ray, Worktrees, Verify, Decisions, Replay, Permissions)
  ├── ProjectPlatformPanels.tsx (Explorer, Sessions + Isolated Memory, Objectives + Executions, Knowledge + Instructions)
  ├── ProjectContextBar.tsx (parseVoiceIntent + Boss Bot NL fallback)
  └── window.openbot.projects.* / window.openbot.bossBot.*
        │
        ▼
src/main/ipc/project-handlers.ts
  ├── Local & Remote (50 routes): ProjectStore, ProjectIntelligenceStore, BossBotService, X-Ray, Worktrees, Verifier
  └── Local Platform Services:
        ├── ProjectFilesystemService (multi-root list/read/write/search, isPathInside + realpath + Secret Firewall + audit)
        ├── discoverProjectContext (multi-root / multi-repo discovery → project_context_index)
        └── ProjectPlatformStore (instructions, sessions, isolated memories, objectives, executions + restart reconcile)
```

## Reuse of Existing SPARK Infrastructure
- **Single SQLite DB:** `0094-projects-core.ts`, `0095-project-intelligence.ts`, `0096-boss-bot.ts`, `0097-boss-bot-chat.ts`, `0098-project-platform.ts`.
- **Agent folder authorization:** `AgentService` already wires `setProjectFolderSource((agentId) => this.projects.effectiveFoldersForAgent(agentId))` into `workspace-sandbox.ts`, so project agents inherit authorized writable roots **without requiring Turbo mode**. `effectiveReadOnlyFoldersForAgent` and `effectiveAllFoldersForAgent` expose read-only roots distinctly.
- **Native LLM orchestration:** Boss Bot reuses `AgentService.chooseWorkflowModel` + `AgentService.generateWorkflowText`.
- **Security primitives:** `isPathInside`, `realpath`, and `isSecretSensitivePath`.
- **Git & Verification:** `project-worktree-manager.ts` (incl. `mergeProjectWorktree`) and `project-verifier.ts`.
