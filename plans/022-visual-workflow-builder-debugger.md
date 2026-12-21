# Plan 022: Visual Workflow Builder & Dry-Run Debugger

> **State**: TODO
> **Priority**: P1 | **Size**: L | **Dependencies**: Plan 013 (DONE)

## Goal

Extend the existing typed workflow engine and builder shell into a full visual node-graph editor with trigger testing, step-by-step dry runs, live execution highlighting, and JSON/template import-export.

## What exists today

| Capability | Where | Gap |
|---|---|---|
| Typed portable workflow engine | `src/backend/workflows/` (`workflow-graph.ts`, `workflow-walk.ts`, `workflow-triggers.ts`, `workflow-run-store.ts`, `workflow-tools.ts`) | Backend engine is mature (Plan 013 DONE). |
| Builder UI & session state | `src/renderer/src/features/workflows/WorkflowBuilder.tsx`, `workflow-builder-session.ts`, `workflow-builder-changes.ts`, `workflow-agent-progress.ts` | Needs interactive dry-run debugger, trigger test harness, and polished template import/export. |
| Matching integrations | `github-matching.ts`, `slack-matching.ts`, `discord-matching.ts`, `telegram-matching.ts`, `email-matching.ts` | No UI to feed a sample event payload and see matching results. |

## Scope

### Included
- **Node-graph canvas improvements** on top of `WorkflowBuilder.tsx`:
  - Drag/connect typed ports with immediate schema validation feedback.
  - Inline error badges on disconnected inputs, cycles, or missing secrets/agents.
  - Undo/redo stack backed by `workflow-builder-changes.ts`.
- **Trigger Test Harness**:
  - Sample payload editor (GitHub PR, Slack/Discord/Telegram message, email, cron tick) using existing matching modules to preview whether the trigger fires and what variables are extracted.
- **Step-by-Step Dry-Run Debugger**:
  - Execute `workflow-walk.ts` in a non-mutating `dryRun` mode (mocked side-effect nodes, real expression/branch evaluation).
  - Step forward, run-to-breakpoint, inspect input/output JSON per node, and highlight the active/failed/skipped path on the graph.
- **Live Execution Highlighting**:
  - Subscribe to `workflow-run-store.ts` events to color nodes in real time during actual runs with duration and retry counters.
- **JSON & Template Import/Export**:
  - Export portable workflow JSON (stripping local secrets/agent bindings) and re-import with an interactive binding mapper.
  - Bundled starter templates (e.g., *Daily Digest*, *PR Triage*, *Email → Follow-up*).

### Non-goals
- Executing arbitrary third-party server-side code nodes.
- Replacing the Plan 013 typed workflow schema.

## Design

1. **Dry-Run Runtime (`src/backend/workflows/workflow-walk.ts`)**
   - Add an execution mode flag (`live` | `dry-run`) that emits step trace events (`nodeId`, `status`, `inputs`, `outputs`, `durationMs`, `error?`).
   - Route side-effect nodes (send message, GitHub write, media credit spend) through stub handlers in `dry-run` mode that return editable mock payloads.

2. **Trigger Preview Endpoint**
   - Expose an IPC/Team API action that evaluates a workflow's trigger config against a user-supplied sample payload via existing `*-matching.ts` helpers.

3. **Builder Canvas & Inspector (`src/renderer/src/features/workflows/`)**
   - Side inspector tabs: *Config*, *Test / Dry Run*, *Runs*.
   - Visual status ring per node (`idle`, `running`, `passed`, `skipped`, `failed`).
   - Export/import modal validating against the Plan 013 Zod schema and flagging unbound agent/connector references.

## Verification Plan

- Unit tests verifying `dry-run` never invokes side-effect tools or consumes media credits.
- Trigger preview tests across GitHub, Slack, Discord, Telegram, and email sample payloads.
- Schema round-trip tests for JSON export → import with missing agent binding remap.
- UI tests for node validation badges and step-by-step trace playback.
