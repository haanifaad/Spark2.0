# Plan 025: Unified Smart Inbox for Proactive Alerts & Routine Results

> **State**: TODO
> **Priority**: P1 | **Size**: M | **Dependencies**: Plan 019 (IN PROGRESS)

## Goal

Consolidate proactive follow-ups, routine outputs, workflow alerts, and failed tasks into one fast, triageable **Smart Inbox** with snooze, approve-draft, dismiss, and "reply as agent" actions.

## What exists today

| Capability | Where | Gap |
|---|---|---|
| Proactive follow-ups | `src/backend/follow-ups/` (`service.ts`, `store.ts`, `assistance.ts`, `reply-watch.ts`), `src/renderer/src/features/follow-ups/` | Lives separately from routine results and failed tasks. |
| Routine results | `src/backend/routine-results/` (`routine-result-store.ts`, `routine-results.ts`), `src/renderer/src/features/schedule/` | Separate surface; no unified triage queue. |
| Workflow run failures / prompts | `src/backend/workflows/workflow-run-store.ts` | Users have to visit each workflow to spot failures. |
| Agent tasks | `src/backend/agent-tasks/agent-tasks.ts`, `src/renderer/src/features/tasks/` | Needs unified cross-source prioritization. |

## Scope

### Included
- Single **Inbox** view accessible from the sidebar (with unread count badge) and Command Palette (`Plan 020`).
- Unified feed aggregating:
  - **Proactive follow-ups & draft suggestions** (from `follow-ups/store.ts`)
  - **Routine outputs** (from `routine-results/routine-result-store.ts`)
  - **Failed or blocked workflow runs / tasks**
- **Priority & Grouping**:
  - Group by *Urgent*, *Needs Review*, *Routine Updates*, and *Completed / Snoozed*.
  - Filter by agent, server, source type, and status.
- **One-Click Triage Actions**:
  - **Approve / Send draft** (opens confirmation or sends via linked channel/thread).
  - **Reply as agent** (jump straight into the source thread with quoted context prefilled).
  - **Snooze** (1 hour, tomorrow morning, next week, or custom time).
  - **Dismiss / Archive** and **Undo** toast.
- Keyboard triage shortcuts (`J`/`K` move, `E` dismiss, `H` snooze, `Enter` open).

### Non-goals
- Replacing full email/Slack/Discord clients (items link back to source integrations).
- Duplicating message storage (inbox references existing source records).

## Design

1. **Inbox Read Model / Projection (`src/backend/smart-inbox/`)**
   - Aggregate queries over `follow-ups`, `routine-results`, and failed workflow/task rows into a normalized `InboxItem` shape (`id`, `sourceType`, `sourceId`, `agentId`, `priority`, `title`, `summary`, `draft?`, `state`, `snoozedUntil?`, `createdAt`).
   - Store only lightweight inbox triage state (`read_at`, `dismissed_at`, `snoozed_until`) in a dedicated table keyed by `(source_type, source_id)` so source stores remain the single source of truth.

2. **Triage Service & IPC**
   - Actions: `listInboxItems(filter)`, `markInboxRead`, `snoozeInboxItem`, `dismissInboxItem`, `approveInboxDraft`, `retryFailedRun`.
   - Enforce server/member scoping consistent with existing Proactivity privacy rules (private alerts stay visible only to their owner).

3. **Inbox UI (`src/renderer/src/features/inbox/`)**
   - Split list + preview pane built with existing `packages/ui` components.
   - Inline draft preview with edit-before-send support.
   - Real-time updates via existing event stream subscriptions.

## Verification Plan

- Backend tests for aggregation, priority ordering, snooze wake-up, and per-user privacy filtering.
- Tests verifying dismissing an inbox item does not delete the underlying follow-up/routine record.
- Renderer tests for filter switching, keyboard triage (`J`/`K`/`E`/`H`), and Undo behavior.
