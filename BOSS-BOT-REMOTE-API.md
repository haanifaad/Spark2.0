# Boss Bot — Remote API Coverage Matrix

**Contracts:** `packages/contracts/src/team-protocol/projects-v1.ts` (`PROJECTS_TEAM_ROUTES`, **60 total routes**, capability `projects-v1`)  
**IPC Bridge:** `src/main/ipc/project-handlers.ts`  
**Team API Router:** `src/main/team-api/route-projects.ts`

All **27** `bossBot.*` IPC handlers are now `scopedHandler` remote-aware routes, and all **27** corresponding Team API endpoints require `admin`/`owner` role (`ADMIN_ONLY_PROJECT_ROUTES` → non-admin members receive **HTTP 403**) and validate project existence (**HTTP 404** if missing).

| IPC Method | Route Path | Auth Gate | Notes |
|---|---|---|---|
| `getDashboard` | `/v1/projects/boss-bot/dashboard` | admin/owner | Full project-scoped snapshot |
| `updateConfig` | `/v1/projects/boss-bot/update-config` | admin/owner | Separate Boss Bot preset & limits |
| `evaluateAction` | `/v1/projects/boss-bot/evaluate-action` | admin/owner | **Newly remote-enabled** |
| `planObjective` | `/v1/projects/boss-bot/plan-objective` | admin/owner | Runs `planObjectiveWithLlm` with provenance |
| `superviseTick` | `/v1/projects/boss-bot/supervise` | admin/owner | Live stall/timeout/conflict check |
| `listBots` | `/v1/projects/boss-bot/bots/list` | admin/owner | **Newly remote-enabled** |
| `enrollBot` | `/v1/projects/boss-bot/bots/enroll` | admin/owner | **Newly remote-enabled** |
| `createSpecialistBot` | `/v1/projects/boss-bot/bots/create-specialist` | admin/owner | **Newly remote-enabled** |
| `setBotEnabled` | `/v1/projects/boss-bot/bots/set-enabled` | admin/owner | **Newly remote-enabled** |
| `createTask` | `/v1/projects/boss-bot/tasks/create` | admin/owner | **Newly remote-enabled** |
| `assignTask` | `/v1/projects/boss-bot/tasks/assign` | admin/owner | **Newly remote-enabled** |
| `transitionTask` | `/v1/projects/boss-bot/transition-task` | admin/owner | Syncs linked `project_task_id` |
| `cancelTask` | `/v1/projects/boss-bot/cancel-task` | admin/owner | Syncs linked `project_task_id` |
| `verifyTask` | `/v1/projects/boss-bot/verify-task` | admin/owner | Independent diff + command verification |
| `pauseTeam` | `/v1/projects/boss-bot/pause-team` | admin/owner | Executive pause |
| `resumeTeam` | `/v1/projects/boss-bot/resume-team` | admin/owner | Executive resume |
| `resolveApproval` | `/v1/projects/boss-bot/resolve-approval` | admin/owner | Project-scoped (404 cross-project), records `resolvedBy` from Team member |
| `analyzeMessages` | `/v1/projects/boss-bot/analyze-messages` | admin/owner | LLM-assisted with fallback trace |
| `refreshHealth` | `/v1/projects/boss-bot/refresh-health` | admin/owner | Recomputes 6 health signals |
| `addMemory` | `/v1/projects/boss-bot/memory/add` | admin/owner | **Newly remote-enabled** |
| `exportLesson` | `/v1/projects/boss-bot/lessons/export` | admin/owner | **Newly remote-enabled** (opt-in + redacted) |
| `listLessons` | `/v1/projects/boss-bot/lessons/list` | admin/owner | **Newly remote-enabled** (opt-in gated) |
| `sendMessage` | `/v1/projects/boss-bot/send-message` | admin/owner | Multi-step LLM orchestration loop |
| `clearChat` | `/v1/projects/boss-bot/clear-chat` | admin/owner | Clears project-scoped chat history |
| `createRealAgent` | `/v1/projects/boss-bot/create-real-agent` | admin/owner | Creates real SPARK agent on remote host |
| `createRealChannel` | `/v1/projects/boss-bot/create-real-channel` | admin/owner | Creates real channel on remote host |
| `delegateToAgent` | `/v1/projects/boss-bot/delegate-agent` | admin/owner | Forwards `idempotencyKey` & tracks execution |

## Renderer Remote Forwarding Fix

`BossBotDashboard.tsx` previously omitted `props.serverId` on `createRealAgent`, `createRealChannel`, `pauseTeam`, `resumeTeam`, `superviseTick`, `analyzeMessages`, `delegateToAgent`, `enrollBot`, `assignTask`, `transitionTask`, `verifyTask`, `cancelTask`, `addMemory`, and `exportLesson`. Every single call now forwards `props.serverId`.
