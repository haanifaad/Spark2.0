# Screen Dive — Phase 0 Integration Audit

**Repository:** `C:\Users\Haani\Documents\Spark 2.0\Spark` (`main`)  
**Date:** 2027-01-02  
**SpannerCG status:** MCP server unavailable during this phase (`connection closed: EOF` / `exit status 1` after the earlier `spannercg.cmd sync` stack overflow). Investigation completed using direct repository-native inspection + live non-destructive runtime probes.

---

## 1. Verified Working Baseline (Live Evidence)

| Component | Probe / Check | Evidence |
|---|---|---|
| `vendor/screen-dive/engine/screendive-native.exe` | Live stdio JSON-lines probe | Ready in **1,643 ms**, `version: 1.0.0`, `ocrAvailable: true`, `ocrLanguage: en-GB`, exit `0`, empty stderr |
| Monitor enumeration (`get_monitors`) | Live native probe | `\\.\DISPLAY1`, primary `true`, `1920×1080`, `dpiScale: 1` |
| Screen capture (`capture_screen`) | Live native probe | Real JPEG returned (`640×360` scaled from `1920×1080`, `24,780` bytes, valid `data:image/jpeg;base64,...`) |
| Active window & cursor | Live native probe | Real active window (`brave`) and cursor (`673, 763`) returned |
| ParentBridge (`vendor/screen-dive/runtime/electron.exe`) | Live bridge probe (prior stage) | Ready in **1,172 ms**, DPAPI key decrypted, Gemini returned **24 live models** (incl. `gemini-3.1-flash-lite`), exit `0` |
| Packaging (`electron-builder.yml:148-158`) | Config read | `extraResources` copies `vendor/screen-dive` (`package.json`, `assets`, `dist`, `dist-electron`, `engine/screendive-native.exe`, `plugins`, `runtime`) into `resources/screen-dive` |
| Agent & CUA isolation | `git grep` across `src/backend/` & `src/main/` | Only wired in `application-services.ts`, `index.ts`, `host-service.ts`, and `ipc/screen-dive-handlers.ts` (top-level main-frame check); zero imports in `AgentService`, MCP, or `cua-driver` |
| Already fixed in prior recovery pass | Code verified | Stdout/stderr ring buffer with secret redaction in `screen-dive-service.ts`, `hybridLocalOffload` default → `false`, vision offload guard + no-vision warning in `main.ts` & `ScreenDivePanel.tsx`, `gemini-3.1-flash-lite` in `modelConfig.ts` |

---

## 2. Actual Root Causes & Remaining Gaps Found

| # | Severity | Component | File & Line | Root Cause | Fix |
|---|---|---|---|---|---|
| 1 | HIGH | **IPC Bridge Protocol** | `screen-dive/electron/parentBridge.ts:14-81`, `src/main/screen-dive-service.ts` | No protocol version handshake, no child generation/session ID to reject stale events after restart, and no structured error codes | Add `PROTOCOL_VERSION = 1` + `instanceId` on `ready` handshake & messages, validate message shape, and reject stale events from superseded child processes |
| 2 | HIGH | **Coordinate Validation (`NaN` bug)** | `screen-dive/electron/main.ts:961-975` | `resolvePairCoords` passes `NaN`/`Infinity` directly to `SetCursorPos` when `xNorm`/`yNorm` or `x`/`y` are non-finite (`Math.max(0, Math.min(1000, NaN)) === NaN`) | Reject non-finite values and clamp physical coordinates strictly to the selected monitor bounds |
| 3 | HIGH | **Native Engine Shutdown & Startup Diagnostics** | `screen-dive/electron/engineClient.ts:234-253` & `start():56-168` | `stop()` clears `this.proc` without awaiting exit or guaranteeing cleanup; `start()` does not buffer `stderr` into premature-exit/timeout errors | Capture secret-free stderr ring buffer in `EngineClient`, include tail in startup failure errors, and make `stop()` await exit with bounded kill timeout |
| 4 | HIGH | **Missing Bridge/IPC Surface for Real Controls** | `src/main/screen-dive-service.ts`, `src/main/ipc/screen-dive-handlers.ts`, `screen-dive/electron/main.ts:3280` | ParentBridge & IPC do not expose: `capturePreview`, `listMonitors`, `selectMonitor`, `pauseAssistant`, `resumeAssistant`, `restart`, `getDiagnostics`, or `testProvider` — so `ScreenDivePanel` cannot display live screen frames, switch monitors, pause/resume a running task, restart cleanly, or show diagnostics | Add typed ParentBridge commands + IPC handlers + preload decoders + `ScreenDivePanel` live preview, monitor selector, pause/resume, restart, diagnostics & Test Connection |
| 5 | MEDIUM | **No Explicit Startup Stage Tracking** | `src/main/screen-dive-service.ts` | State only has boolean `starting`/`running` — cannot distinguish `resolving_runtime` → `spawning_child` → `initializing_engine` → `connecting_bridge` → `ready` → `failed` | Add `startupStage` + structured error code (`STARTUP_ERROR`, `ELECTRON_RUNTIME_ERROR`, `NATIVE_ENGINE_ERROR`, `IPC_ERROR`, `CAPTURE_ERROR`, `PROVIDER_ERROR`, `VISION_UNAVAILABLE`, `ACTION_EXECUTION_ERROR`) to `ScreenDiveState` & diagnostics |
| 6 | MEDIUM | **Provider Health / Connection Check** | `screen-dive/electron/aiService.ts` | `listProviderModels` exists, but no explicit `testProvider` capability/vision health check endpoint validates credentials + endpoint + `supportsVision` cleanly before starting visual tasks | Add `testProvider` command returning `{ ok, provider, model, supportsVision, latencyMs, error?, errorCode? }` |
| 7 | MEDIUM | **Packaged Runtime Verification** | `electron-builder.yml:148-158` | `extraResources` is configured properly, but we have not yet built/run the packaged Windows app to verify `resources/screen-dive` startup and IPC live | Verify via `prepare:screen-dive`, `electron-vite build`, and documented packaging check (run installer/unpacked build if available) |
| 8 | LOW | **Single-instance conflict UX** | `src/main/screen-dive-service.ts:748-789` | Handled (exit `0` sets `standaloneConflict = true`), but no `restart` / retry control in diagnostics | Wire clean `restart()` through `ScreenDiveService` and UI |

---

## 3. Phased Implementation Plan (Awaiting Approval)

- **Phase 1 — Startup Stage Tracking, Structured Errors & EngineClient Hardening:** Add `EngineClient` stderr buffering + awaiting `stop()`; add `startupStage` + structured `errorCode` + `restart()` to `ScreenDiveService`.
- **Phase 2 — ParentBridge Protocol Hardening:** Add `protocolVersion: 1`, `instanceId`, strict validation, and stale-child event rejection.
- **Phase 3 — Live Screen Capture & Multi-Monitor Controls:** Expose `capturePreview` + `getMonitors` + `selectMonitor` through ParentBridge → `ScreenDiveService` → IPC → preload.
- **Phase 4 — Provider Health Check & Vision Validation:** Expose `testProvider` (credentials + endpoint + model + vision warning/status) without ever silently downgrading vision to text-only models.
- **Phase 5 — Coordinate Safety & Pause/Resume Controls:** Fix `NaN`/bounds validation in `resolvePairCoords`; expose `pauseAssistant` & `resumeAssistant` through ParentBridge → IPC.
- **Phase 6 — UI Integration (`ScreenDivePanel.tsx` & `screen-dive-state.ts`):** Add real screen preview frame, monitor switcher, pause/resume, restart, Test Connection, and collapsible diagnostics showing startup stage/logs/error code (preserving SPARK's visual style).
- **Phase 7 — Automated Tests, Rebuild & Docs:** Add targeted tests for `ParentBridge` validation/stale events, `resolvePairCoords` bounds/NaN safety, `EngineClient` stderr/shutdown, `ScreenDiveService` stages/error codes; rebuild `vendor/screen-dive` via `prepare:screen-dive`; run typechecks + `electron-vite build`; run live bridge & capture probes; generate remaining required docs (`SCREEN-DIVE-ARCHITECTURE.md`, `SCREEN-DIVE-RUNTIME-FLOW.md`, `SCREEN-DIVE-PROVIDER-CONFIGURATION.md`, `SCREEN-DIVE-IPC-PROTOCOL.md`, `SCREEN-DIVE-TEST-REPORT.md`).

> **Note:** No source files were edited in Phase 0. Confirm when you'd like me to proceed with Phases 1–7!
