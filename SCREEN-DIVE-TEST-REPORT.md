# Screen Dive — Test & Verification Report

> Run date: 2027-01-02 (Windows, PowerShell 5.1, Bun 1.5.0, Node v26.15.1).

## Summary Matrix

| Check | Status | Details |
|---|---|---|
| `bun run prepare:screen-dive` | PASS | Vite built in `9.90s`; `tsc -p tsconfig.electron.json` compiled cleanly; `vendor/screen-dive` synced |
| `screen-dive/tests/*.test.mjs` | PASS | **26/26** passed in `1361ms` (incl. `recoveryHardening.test.mjs`) |
| `src/main/screen-dive-service.test.ts` (Vitest) | PASS | **4/4** passed in `48ms` |
| Live `vendor/screen-dive/runtime/electron.exe` probe | PASS | Ready `6064ms`, `protocolVersion: 1`, `instanceIdMatch: true`, `stderrBytes: 0`, exit `0` |
| Live `getMonitors` | PASS | 1 monitor: `\\.\DISPLAY1`, `1920x1080`, `dpiScale: 1` |
| Live `capturePreview` | PASS | `ok: true`, JPEG `640x360`, `37,501` bytes, `jpegMagicOk: true` |
| Live `testProvider` (Gemini) | PASS | `ok: true`, `gemini-3.1-flash-lite`, `supportsVision: true`, `visionStatus: "configured"`, `991ms` (no screenshot sent) |
| Live `pauseAssistant` when idle | PASS | Rejected honestly with `ACTION_EXECUTION_ERROR` |
| Live `selectMonitor(-1)` | PASS | Rejected honestly with `MONITOR_ERROR` |
| SPARK TypeScript checks (`contracts`, `node`, `renderer`) | PASS | `contracts` exit `0`; `tsc --noEmit -p tsconfig.node.json` exit `0`; `tsc --noEmit -p tsconfig.web.json` exit `0` |
| `bun run build` (`electron-vite build`) | PASS | main `15.43s`, preload `397ms`, renderer `18.74s`, exit `0` |
| Synthetic desktop mouse/keyboard click test | NOT TESTED | Intentionally skipped to avoid disrupting active user desktop |
| Full installed NSIS/packaged `.exe` runtime launch | NOT TESTED | `vendor/screen-dive` and `electron-builder.yml` verified; installer launch not executed |
| SpannerCG MCP server | UNAVAILABLE | Returned `connection closed: calling "tools/call": EOF`; used repository-native tools |

## Automated Tests Added

### `screen-dive/tests/recoveryHardening.test.mjs`
1. `ParentBridge`: protocol v1 validation, `instanceId` mismatch rejection, `STARTUP_ERROR` before handler registration, structured error code forwarding, malformed message rejection, event envelope stamping.
2. `resolveValidatedCoords`: valid normalized `[0..1000]`, physical bounds, default center, negative desktop origin (`x: -1920`, `dpiScale: 1.25`), rejects `NaN`, `Infinity`, `-Infinity`, non-numeric strings, `null`, half-specified pairs, out-of-range normalized, out-of-bounds physical, missing monitor, invalid DPI.
3. `EngineClient`: secret redaction (`AIza...`, `sk-...`, `Bearer ...`), missing binary throws `NATIVE_ENGINE_ERROR`, idempotent repeated `stop()`.
4. `AiService.testProvider`: invalid URL, missing API key, local HTTP mock server verifying Ollama vision (`capabilities: ["vision"]` → `verified`), Ollama text-only (`VISION_UNAVAILABLE`), missing model, OpenAI-compatible `input_modalities` (`verified` vs `VISION_UNAVAILABLE`), HTTP 401, HTTP 429.

### `src/main/screen-dive-service.test.ts`
1. Startup stage tracking (`failed`), structured `ELECTRON_RUNTIME_ERROR`, `hybridLocalOffload: false`, `sparkBridgeEnabled: false`, full `ScreenDiveDiagnostics` shape.
2. Honest rejection of `capturePreview`, `pauseAssistant`, `resumeAssistant`, `selectMonitor(-1)`, `testProvider`, and `restart` when stopped/missing runtime.
3. `isValidImageDataUrl` JPEG/PNG binary magic-byte validation.
4. `isScreenDiveState` backwards compatibility with snapshots omitting optional recovery fields.

## Known Remaining Limitations

- **SpannerCG MCP** remains offline (`EOF`) during this session; earlier `spannercg.cmd sync` hit `Maximum call stack size exceeded`.
- **Packaged installer verification** (`electron-builder` NSIS output launch) was not run in this session.
- **Vision metadata verification on Gemini/Anthropic**: their `/models` listing endpoints do not publish per-model input modalities, so `testProvider` honestly reports `visionStatus: "configured"` rather than `"verified"`.
- **Multi-monitor live hardware test**: only 1 physical monitor (`\\.\DISPLAY1`) is attached to this machine; negative desktop origins and DPI scaling are covered by unit tests in `recoveryHardening.test.mjs`.

## Deep Bug-Hunt & Repair Pass (2027-01-02)

### SpannerCG Usage
- `spannercg_explore` MCP returned live call graphs, caller blast radius, and source slices for `ScreenDiveService`, `ParentBridge`, `EngineClient`, `runAiTaskLoop`, `applySettingsPatch`, `safeCapture`, and `ScreenDivePanel`.
- Note: `Spark/src/main/screen-dive-service.ts` was flagged changed on disk since the last index sync, so it was read directly from disk.

### Confirmed Bugs Fixed
1. **Privacy redaction fail-open (`screen-dive/electron/main.ts`):** When `maskBitmapRegions` threw during screenshot redaction, the `catch` fallback transmitted the unredacted `capRes.dataUrl`. Changed to fail closed (`shotDataUrl = undefined` + audit block).
2. **Protocol/instance verification bypass (`parentBridge.ts`, `screen-dive-service.ts`):** Omitting `protocolVersion` or `instanceId` previously bypassed checks. Both sides now strictly require `protocolVersion === 1` and matching `instanceId`.
3. **Startup/stop deadlock (`engineClient.ts`, `screen-dive-service.ts`):** Calling `stop()` while `start()`/`ensureRunning()` was in flight removed `'exit'` listeners or cleared `this.proc`, hanging the startup promise. Added `cancelInFlightStart` callbacks so startup promises always settle cleanly.
4. **Windows orphan native process risk (`screen-dive-service.ts`):** Added `forceKillProcessTree()` (`taskkill /PID <pid> /T /F` on `win32`) for last-resort timeout/forced shutdown escalation so `screendive-native.exe` cannot remain orphaned.
5. **Coordinate crash & false post-action failure (`screen-dive/electron/main.ts`):** Moved `annotate` inside `try/catch`, guarded post-execution `recordEvent`/`recordRoutineStep` coord resolution so completed actions cannot be misreported as failed, and updated `semanticSnapWindow` to use `getSelectedMonitorOrThrow()`.
6. **`assistantState` drift (`screen-dive/electron/main.ts`):** Preserved `'stopped'` and set `'failed'` properly in `runAiTaskLoop`'s `finally`; synced `'paused'` on `user_takeover`; set `'stopped'` in `ai:stop`; reset to `'idle'` in `resetEmergencyStop()` when idle.
7. **Unbounded `assistantHistory` memory growth (`screen-dive/electron/main.ts`):** Added `pushAssistantHistory()` capping history at 200 messages and stripping `screenshotPreview` data URLs beyond the latest 10 entries.
8. **Stale `providerReady`/`providerHealth` (`screen-dive-service.ts`):** Cleared `lastProviderTest` when `updateSettings()` modifies `ai`/`providers` or on `resetSettings()`, and validated `defaultMonitorIndex >= 0`.
9. **`capturePreview` null coercion & error codes (`screen-dive/electron/main.ts`):** Rejected non-integer/`null` `monitorIndex` explicitly with `MONITOR_ERROR` and wrapped `safeCapture` errors in `CAPTURE_ERROR`.
10. **Settings validation (`screen-dive/electron/main.ts`):** Clamped `captureFps` (`[0.5, 30]`), `voiceSilenceMs` (`[150, 5000]`), validated `defaultMonitorIndex` and `customInstructions` in `applySettingsPatch`.
11. **`EngineClient.getStatus()` accuracy (`engineClient.ts`):** Checked `exitCode === null && signalCode === null` in addition to `!killed`.
12. **Secret redaction in API error strings (`aiService.ts`):** Redacted `AIza...`, `sk-...`, `Bearer ...`, and `?key=...` inside `formatApiError()` and `testProvider()` catch paths.

### Regression Verification
- `bun run prepare:screen-dive`: **PASS** (`1.74s`)
- `screen-dive/tests/*.test.mjs`: **PASS** (`26/26`, `1004ms`)
- `src/main/screen-dive-service.test.ts`: **PASS** (`5/5`, `26ms`)
- Live `probe-bughunt-v2.cjs`: **PASS** (`ready` `1342ms`, `missingProtocolVersionRejected: true`, `missingInstanceIdRejected: true`, `nullMonitorIndexRejected: true` / `MONITOR_ERROR`, `capturePreview` JPEG magic ok `29311` bytes, `testProvider` Gemini `840ms`, exit `0`, `stderrBytes: 0`)
- `tsc --noEmit -p tsconfig.node.json`: **PASS** (`NODE_EXIT=0`)
