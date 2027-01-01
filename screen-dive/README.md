# Screen Dive

**See. Control. Interact.**

An independent, local-first visual desktop interaction platform for Windows 11 with its own architecture, native Windows engine, permissions, live desktop overlay, floating redirection HUD, offline OCR, AI assistant, recorder, visual workflow builder, developer inspector, and plugin system.

> **Strict User-Only Boundary:** Screen Dive is stored canonically at `Spark/screen-dive/` and can run standalone or as a companion launched by SPARK 2.0's top-right button, `Settings > Providers > ScreenDive`, or SPARK mobile remote control (`screen-dive-v1`, restricted to authenticated human `owner`/`admin` members). SPARK bots, agents, MCP servers, routines, and automated workflows can **never** invoke Screen Dive or access its active sessions.

## Key Capabilities

- **5 Consolidated Areas (with contextual sub-tabs)**: **Workspace** (*Overview*, *Live View*, *AI Assistant*), **Automate** (*Workflows*, *Control*, *Recorder*), **Inspect** (*Inspector*, *Extensions*), **Sessions**, and **Settings** (with canonical provider & permission ownership in **SPARK Desktop → Settings → Providers → Screen Dive** when embedded; Studio remains editable standalone).
- **UI/UX, Themes & Ergonomics**: Collapsible icon-rail sidebar (auto-collapses on narrow windows), de-crowded Titlebar with a Quick Controls popover, `dark` / `light` / `high-contrast` themes with persisted preference, `Ctrl+K` Command Palette, `?` Shortcuts Cheat Sheet, Escape dismissal, real version from `package.json`, themed `SelectMenu` dropdowns, `tabular-nums` metrics, WCAG AA contrast, stacked dismissible toast queue (sticky danger alerts), `document.hidden`-aware preview polling with Pause/Resume toggle, dedicated dismissible HUD feedback strip (outside the input placeholder), auto-resizing HUD composer (`Enter` sends, `Shift+Enter` newline), and GPU-accelerated micro-mimic animations with full `prefers-reduced-motion` support.
- **3 Interface Modes**: `Observe` (read-only + teaching annotations), `Control` (authorized mouse/keyboard/window actions), and `Automate` (supervised visual workflows).
- **Skydive-Inspired Real-Time Interaction**: Interactive live desktop preview with click-to-highlight/click and change/dialog radar (`Watch` feed), **hands-free continuous real-time voice** (unmute once via Titlebar **`Unmute`**, Floating HUD mic, or **`Ctrl+Shift+M`** — zero Send/Finish buttons, live WebAudio VAD + pre-roll + `16 kHz` native audio streaming via Gemini / OpenAI with `System.Speech` offline fallback, mid-task live voice redirects, barge-in, and overlay equalizer pill), continuous **Gemini Live / OpenAI Realtime** multimodal streaming, instant local commands (<15 ms without LLM calls for scrolling, tabs, zooming, app opening, labels, 3×3 grids, arrows, pinned notes, saving/running routines), **semantic UIA/OCR actions** (`click_element`, `open_menu`, `type_into`, `open_or_focus_app`, `snap_window`, `cycle_apps`), **AI Cursor + Restore** virtual cursor + trail with configurable action speed (`Slow` / `Normal` / `Fast` / `Instant`) & **numbered UI control badges** (`show numbers` / `click <N>`), optional spoken action narration (`System.Speech`), seamless global Floating HUD (`Ctrl+Shift+D`) & mid-session Voice/Text switching (`Ctrl+M`), human-takeover auto-pause + double-`Esc` stop, transparent click-through overlay (`box`, `circle`, `ellipse`, `arrow`, `grid`, `path`, `card`, `step`, `narrator` card, `trail`) with **persistent spatial anchor pinning** and customizable background/text/accent styling, **persistent Custom Instructions**, **Save What We Just Did as a Routine** multi-app workflow capture, and instant Emergency Stop (`Ctrl+Alt+Shift+Esc`).
- **Offline Native Engine (`engine/screendive-native.exe`, Windows only)**: Per-Monitor V2 DPI, `BitBlt` capture, offline WinRT `Windows.Media.Ocr`, Windows UI Automation (`uia_actionable`, `uia_invoke`, `uia_click_by_name`, `uia_find_field`, `IsPassword` redaction), `SendInput` virtual input with `restoreCursor` & configurable easing speed, DWM window organizer, dialog detector (`detect_dialogs`), visual diff heatmaps, and Start Menu app discovery.
- **Model-Independent & Hybrid Local-Offload AI**: Defaults and Gemini fallback cascades live in `electron/modelConfig.ts` (override Gemini fallback order with comma-separated `SCREENDIVE_GEMINI_FALLBACK_MODELS`). Auto-detects local **Ollama** models (`qwen3:4b`, etc.), supports **Hybrid Local-Model Offload** (routes simple navigation/window/OCR steps locally & falls back to Ollama offline/on quota limits), plus OpenAI, Anthropic, Gemini, OpenRouter, DeepSeek, and custom OpenAI-compatible endpoints (including IPv6 `[::1]` loopback in `localProcessingOnly` mode).
- **Privacy & Security**: All `BrowserWindow` instances run with `contextIsolation: true`, `nodeIntegration: false`, and `sandbox: true` (`Uint8Array` preload transfers only). External URLs and AI/plugin/command `open_url` actions route through `electron/safeUrl.ts` (`http:`/`https:` only, no control chars). API keys are encrypted at rest via Electron `safeStorage` (`electron/secretCodec.ts`, `enc:safeStorage:v1:` prefix) with automatic legacy plaintext migration and full redaction across the private anonymous Node IPC bridge (`electron/parentBridge.ts`, zero TCP/HTTP/WS ports). PII/secret masking (`electron/privacyRedactor.ts`), declarative JSON plugin runner (`electron/pluginRunner.ts`, no `eval`/`node:vm`), user-controlled activation, active-session indicator, Emergency Stop button + global hotkey, app/monitor rules, PID-scoped sensitive-window & password-field protection, Private Session Mode, Local-Processing-Only Mode, consent-gated clipboard inspection, and local audit logs.

## Development, Testing & Packaging

```powershell
# Rebuild native Windows engine (uses built-in csc.exe)
npm.cmd run build:engine

# Build renderer + clean Electron main process (wipes dist-electron/)
npm.cmd run build:renderer
npm.cmd run build:electron

# Typecheck & run unit tests (node:test, 22 tests)
npm.cmd run typecheck
npm.cmd test

# Run hermetic verification suite (temp store + mocked fetch; pass --live for %APPDATA%/Gemini API)
node scripts/verify-all.js

# Launch standalone Screen Dive
npm.cmd start
```

From the parent `Spark/` repository, build and bundle the runtime artifact (including `vendor/screen-dive/runtime/` for packaged Windows builds) with:

```powershell
bun run prepare:screen-dive
```

Or double-click `ScreenDive.vbs` to launch standalone without a console window.

## Project Structure

- `assets/` — Official Screen Dive logo (`logo.png`, `logo.ico`, `tray.png`)
- `engine/` — `ScreenDiveNative.cs`, `build-engine.ps1`, compiled `screendive-native.exe`
- `electron/` — Main process (`main.ts`), private parent bridge (`parentBridge.ts`), stdio engine client (`engineClient.ts`), security manager (`securityManager.ts`), URL validator (`safeUrl.ts`), secret encryption codec (`secretCodec.ts`), shared model config (`modelConfig.ts`), privacy redactor (`privacyRedactor.ts`), declarative plugin runner (`pluginRunner.ts`), AI orchestrator (`aiService.ts`), live voice/stream service (`liveStreamService.ts`), instant command matcher (`instantCommands.ts`), workflow engine (`workflowEngine.ts`), session store (`sessionStore.ts`), plugin manager (`pluginManager.ts`), preload bridge (`preload.ts`)
- `src/` — React + TypeScript Control Center, transparent overlay (`overlay.tsx`), floating HUD (`hud.tsx`), Command Palette, Shortcuts modal, and all views grouped into 5 areas
- `tests/` — Unit tests (`securityManager.test.mjs`, `securityHardening.test.mjs`, `instantCommands.test.mjs`, `workflowEngine.test.mjs`, `sparkFeatures.test.mjs`)
- `scripts/` — Hermetic verification harness (`verify-all.js`, supports `--live`) and input verification script
- `plugins/` — Bundled local extensions & Extension SDK manifests
- `docs/` — Architecture & Extension SDK guides
