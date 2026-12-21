# Plan 020: Global Command Palette & Quick Agent Switcher (`Ctrl+K`)

> **State**: TODO
> **Priority**: P1 | **Size**: M | **Dependencies**: None

## Goal

Add a fast, keyboard-first command palette (`Ctrl+K` on Windows/Linux, `Cmd+K` on macOS) to jump between agents, threads, workflows, routines, settings, and recent files, and to trigger quick actions without leaving the keyboard.

## What exists today

| Capability | Where | Gap |
|---|---|---|
| Global & in-app hotkeys | `@tanstack/hotkeys` and `@tanstack/solid-hotkeys` in `package.json`; keyboard settings in `src/renderer/src/features/settings/` | No central command registry or palette modal. |
| Agents, threads, tasks | `src/renderer/src/features/agents/`, `agent-threads/`, `agent-tasks/` | Only navigable via sidebar clicks and tabs. |
| Workflows & routines | `src/renderer/src/features/workflows/`, `schedule/` | Separate navigation surfaces. |
| Files & settings | `src/renderer/src/features/files/`, `settings/` | No unified fuzzy search across them. |

## Scope

### Included
- Unified `Ctrl+K` / `Cmd+K` modal overlay accessible from anywhere in the desktop renderer (and optionally web client).
- Fuzzy search across grouped sections:
  - **Agents** (switch focus, create new)
  - **Threads & Channels** (recent and archived-toggleable)
  - **Workflows & Routines** (open, run now)
  - **Settings & Servers** (deep-link to exact settings tab/section)
  - **Recent Files** (open preview or reveal in workspace)
  - **Quick Actions** (e.g., *Branch current chat*, *Pause/resume all queues*, *Trigger proactivity check*, *Ask about the screen*, *New side thread*)
- Keyboard navigation (`↑`/`↓`, `Enter`, `Tab` to filter by category prefix such as `>`, `@`, `#`, `Esc` to close).
- Recent commands persistence (in-memory + lightweight local preference store) so frequent items rank first.
- Rebindable shortcut wired through existing `Settings > Keyboard` UI.

### Non-goals
- Natural-language LLM search inside the palette (keep latency < 20 ms local filtering).
- Mobile launcher (handled separately if needed).

## Design

1. **Command Registry (`src/renderer/src/features/command-palette/command-registry.ts`)**
   - Define a typed `PaletteItem` interface: `id`, `group`, `label`, `subtitle?`, `keywords[]`, `icon`, `shortcut?`, `run()`, `disabled?`, `scoreBoost?`.
   - Expose reactive source hooks for agents, threads, workflows, routines, settings sections, and recent files.
   - Keep `run()` thin: delegate to existing controllers/ports (no duplicated business logic).

2. **Fuzzy Matcher & Ranking (`src/renderer/src/features/command-palette/fuzzy-match.ts`)**
   - Lightweight deterministic substring + boundary/prefix scoring with match highlight ranges.
   - Boost exact prefix matches, active-agent threads, and recently invoked command IDs.

3. **Palette UI (`src/renderer/src/features/command-palette/CommandPalette.tsx`)**
   - Accessible dialog built on existing `packages/ui` primitives and design tokens.
   - Prefix chips (`>` actions, `@` agents, `#` channels/threads, `/` workflows).
   - Virtualized list (using `@tanstack/virtual-core`) if result count exceeds 50 items.
   - Respect i18n rules (`packages/i18n`, no hardcoded UI text where guarded by lint).

4. **Shortcut Wiring**
   - Register default `Mod+K` in the app-level hotkey handler.
   - Expose a user-rebindable entry in `Settings > Keyboard` alongside *Ask about the screen*.

## Verification Plan

- Unit tests for `fuzzy-match.ts` (prefix boost, boundary scoring, empty query recents, category prefixes).
- Component tests for keyboard navigation, `Esc` dismissal, action execution, and disabled state rendering.
- Verify no interference with embedded terminal or browser view input focus when palette is open.
- Check Biome/lint rules (`tools/ui-foundation/no-hardcoded-ui-text.grit`).
