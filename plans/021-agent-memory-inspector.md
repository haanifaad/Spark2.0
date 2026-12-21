# Plan 021: Interactive Agent Memory Inspector & Editor

> **State**: TODO
> **Priority**: P1 | **Size**: M | **Dependencies**: None

## Goal

Give users full visibility and control over what an agent remembers—browse, search, edit, pin, archive, export, and delete memories—plus explain *why* each memory was retrieved into the current turn.

## What exists today

| Capability | Where | Gap |
|---|---|---|
| Agent memory storage & archive | `src/backend/agent-memory-store.ts`, `src/backend/migrations/0085-agent-memory-archive.ts` | No dedicated per-agent inspector UI for individual entries. |
| Memory selection logic | `src/backend/agent-memory-selection.ts`, `src/backend/migrations/0032-agent-memory-selection.ts` | Retrieval reasons are not surfaced in the conversation UI. |
| Memory review & limits | `src/backend/agent/memory-review.ts`, `src/main/ipc/memory-handlers.ts`, `src/renderer/src/features/servers/ServerMemorySection.tsx` | Server-level toggles exist, but not rich per-memory CRUD/inspection. |
| Site-scoped memories | `src/backend/migrations/0060-agent-memory-site.ts` | Not browsable/filterable by site in UI. |
| Memory source ports | `src/renderer/src/features/conversation/memory-source-port.ts`, `src/renderer/src/features/web-client/web-memory-source.ts` | Can be extended for inspector actions. |

## Scope

### Included
- Dedicated **Memory** tab inside the agent workspace/settings panel.
- Search, sort, and filter by status (*Active*, *Pinned*, *Archived*), scope (*Global*, *Channel*, *Site*), and source (*User*, *Review*, *Tool*).
- Inline edit, create manual memory, pin/unpin (always include when within limit), archive/restore, and delete with confirmation.
- **Export / Import** memories as JSON or Markdown for portability and backup.
- **"Used in this turn" provenance drawer**: attach retrieval metadata (matched score/rule, pinned flag, token cost) to agent turns so users can click a subtle indicator on a message to see which memories shaped it.

### Non-goals
- Replacing the underlying SQLite memory tables or automatic memory review pipeline.
- Cross-agent shared memory pools (keep agent isolation intact).

## Design

1. **Contracts & IPC (`packages/contracts/`, `src/main/ipc/memory-handlers.ts`)**
   - Extend memory IPC/Team API routes with: `listAgentMemories(filter)`, `updateAgentMemory`, `pinAgentMemory`, `archiveAgentMemory`, `deleteAgentMemory`, `exportAgentMemories`.
   - Ensure thread/agent ownership checks mirror Plan 014.

2. **Retrieval Provenance (`src/backend/agent-memory-selection.ts`)**
   - Return structured selection reasons per memory (`pinned`, `site-match`, `keyword-match`, `recency`) alongside estimated token count.
   - Persist lightweight provenance references with the turn record (or attach in turn metadata without bloating hot queries).

3. **Inspector UI (`src/renderer/src/features/agents/` or `features/memory/`)**
   - Summary bar: active count, pinned count, token footprint vs configured limit (`ServerMemoryLimitSetting`).
   - Filterable list + detail/edit pane with dirty-state guard.
   - Bulk actions: archive selected, delete selected, export filtered set.

4. **Conversation Indicator (`src/renderer/src/features/conversation/`)**
   - Optional collapsible "Memories used (N)" pill on assistant turns opening the provenance list with direct link to edit/unpin the memory.

## Verification Plan

- Backend tests for CRUD, pinning cap enforcement, archive/restore, and ownership enforcement.
- Selection tests verifying returned provenance reasons match actual selection decisions.
- Renderer tests for search/filter, inline edit save/cancel, and export payload format.
