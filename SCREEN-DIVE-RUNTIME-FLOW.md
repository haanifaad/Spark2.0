# Screen Dive — Runtime Flow

## Startup State Machine

`ScreenDiveService` tracks explicit `startupStage` transitions instead of relying only on booleans:

```text
idle
  └─ resolving_runtime          (locating electron.exe + dist-electron/electron/main.js)
       └─ validating_configuration
            └─ spawning_child   (generates unique instanceId, spawns with SCREENDIVE_PROTOCOL_VERSION=1)
                 └─ initializing_engine  (child starts screendive-native.exe, enumerates monitors)
                      └─ connecting_bridge  (child emits protocolVersion + instanceId + ready)
                           └─ ready
```

Failure transitions set `startupStage = "failed"` and populate `lastError` with:
`{ code, message, stage, recoverable, details?, timestamp }`.

Error codes (`SCREEN_DIVE_ERROR_CODES`):
- `STARTUP_ERROR`
- `ELECTRON_RUNTIME_ERROR`
- `NATIVE_ENGINE_ERROR`
- `IPC_ERROR`
- `CAPTURE_ERROR`
- `PROVIDER_ERROR`
- `VISION_UNAVAILABLE`
- `ACTION_EXECUTION_ERROR`
- `MONITOR_ERROR`
- `PROTOCOL_ERROR`
- `PROCESS_EXITED`
- `STARTUP_TIMEOUT`

Runtime readiness (`running === true && startupStage === "ready"`) is tracked **separately** from provider readiness (`providerReady === Boolean(lastProviderTest?.ok)`).

## Shutdown & Restart Lifecycle

### `EngineClient.stop()`
1. Reuses an in-flight `stopPromise` if already stopping (idempotent).
2. Sends `{ id: 0, cmd: "shutdown", params: {} }` over stdin.
3. Awaits process `exit` up to `stopTimeoutMs` (default 1,500 ms).
4. Sends `SIGTERM`, awaits up to 1,000 ms, then sends `SIGKILL` if still alive.
5. Removes listeners, clears references, rejects pending requests, sets status to `stopped`.

### `ScreenDiveService.stop()` and `restart()`
1. `stop()` sends `shutdown` via `ParentBridge` (2 s timeout), awaits child `exit` (1.5 s graceful → `SIGTERM` → 1 s → `SIGKILL`), clears pending requests, resets stage to `idle`.
2. `restart()` shares a single `restartPromise` to prevent overlapping restarts, awaits full `stop()`, clears stale `instanceId`, `protocolVersion`, `lastProviderTest`, and error state, then calls `ensureRunning(true)`.

## Pause / Resume Execution Boundaries

- `assistantState` tracks `idle | running | pausing | paused | resuming | stopped | failed`.
- `pauseAssistant` requires `assistantRunning === true` (throws `ACTION_EXECUTION_ERROR` when idle).
- The task loop in `screen-dive/electron/main.ts` checks `assistantPaused` before each turn and before each proposed action, never interrupting an in-flight native input event unsafely.
- `resumeAssistant` rejects when idle (`ACTION_EXECUTION_ERROR`) or while Emergency Stop is active, and is idempotent if already running.

## Monitor & Preview Lifecycle

- `getMonitors` returns live `MonitorInfo[]` from `screendive-native.exe`.
- `selectMonitor` rejects non-integer / negative / out-of-range indices (`MONITOR_ERROR`) and blocks switching while `assistantRunning === true`.
- If the active monitor disappears while an action is running, `selectedMonitorMissing` is set instead of silently switching targets.
- `capturePreview` returns a real JPEG/PNG data URL validated against binary magic bytes (`FF D8 FF` for JPEG, `89 50 4E 47` for PNG). If a refresh fails after a previous frame was shown, `ScreenDivePanel` explicitly marks the prior image **Stale frame**.
