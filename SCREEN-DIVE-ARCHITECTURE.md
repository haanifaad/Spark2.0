# Screen Dive — Architecture

> Updated after Screen Dive Integration Recovery (Phases 1–7).
> Scope: Screen Dive companion runtime inside SPARK 2.0 (`C:\Users\Haani\Documents\Spark 2.0\Spark`).

## Process & Isolation Architecture

```text
SPARK Renderer (SolidJS)
  └─ ScreenDivePanel.tsx + screen-dive-state.ts + screen-dive-port.ts
       │  (contextBridge: window.openbot.screenDive)
       ▼
SPARK Preload
  └─ src/preload/index.ts + src/preload/screen-dive-decoding.ts
       │  (typed IPC decoders + allowlisted endpoints)
       ▼
SPARK Main Process
  ├─ src/main/ipc/screen-dive-handlers.ts   (main-frame top-level sender guard ONLY)
  └─ src/main/screen-dive-service.ts        (process lifecycle, startup state machine, diagnostics)
       │  (Node anonymous IPC: stdio ['ignore','pipe','pipe','ipc'], zero TCP/HTTP/WS ports)
       ▼
Spawned Electron Child (vendor/screen-dive/runtime/electron.exe)
  ├─ screen-dive/electron/parentBridge.ts   (protocol v1, instanceId, strict validation)
  ├─ screen-dive/electron/main.ts           (session, monitor mgmt, preview, pause/resume)
  ├─ screen-dive/electron/coords.ts         (finite + bounds + negative-origin coordinate guard)
  ├─ screen-dive/electron/aiService.ts      (provider calls + screenshot-free testProvider)
  ├─ screen-dive/electron/engineClient.ts   (bounded redacted stderr, idempotent awaited stop)
  └─ vendor/screen-dive/engine/screendive-native.exe  (stdio JSON-lines native Windows engine)
```

## Security & Isolation Boundaries

1. **User-only access:** Every handler in `src/main/ipc/screen-dive-handlers.ts` checks `event.senderFrame === event.sender.mainFrame` and membership in `mainRendererIds()`.
2. **Zero agent/MCP exposure:** `ScreenDiveService` is not imported by `AgentService`, MCP registries, routines, Boss Bot, or Projects. `sparkBridgeEnabled` is forced `false`.
3. **Zero listening sockets:** Parent↔child uses Node anonymous IPC (`SCREENDIVE_PARENT_BRIDGE=1`). Child↔native engine uses private stdin/stdout JSON lines.
4. **Separate from `cua-driver`:** Traditional SPARK CUA remains completely separate and unmodified.
5. **Secret protection:** API keys are encrypted on disk via Electron `safeStorage` (DPAPI on Windows) and redacted from child logs (`AIza...`, `sk-...`, `Bearer ...`, `?key=...`).

## Source vs. Generated Output

| Path | Role |
|---|---|
| `screen-dive/` | Canonical source (Electron main, helpers, renderer, tests) |
| `vendor/screen-dive/` | Generated bundle built by `bun run prepare:screen-dive` (`scripts/prepare-screen-dive.ts`) |
| `electron-builder.yml` | Copies `vendor/screen-dive` into `resources/screen-dive` via `win.extraResources` |

## Shared Contracts

`packages/contracts/src/ipc-screen-dive.ts` defines:
- `SCREEN_DIVE_PROTOCOL_VERSION = 1`
- `ScreenDiveStartupStage`, `ScreenDiveErrorCode`, `ScreenDiveErrorInfo`, `ScreenDiveAssistantState`
- `ScreenDiveMonitorInfo`, `ScreenDivePreviewFrame`, `ScreenDiveProviderTestResult`, `ScreenDiveDiagnostics`
- Backwards-compatible optional recovery fields on `ScreenDiveState` (`startupStage`, `lastError`, `protocolVersion`, `instanceId`, `providerReady`, `assistantState`).

## Preserved Recovery Baseline

- Secret-redacted stdout/stderr ring buffer (max 40 lines) in `src/main/screen-dive-service.ts`.
- `hybridLocalOffload` default set to `false` in both `screen-dive-service.ts` and `securityManager.ts`.
- `needsVisionForTurn` offload guard in `screen-dive/electron/main.ts` preventing silent downgrade to text-only Ollama.
- Inline no-vision warning banner in `ScreenDivePanel.tsx`.
- `gemini-3.1-flash-lite` in `DEFAULT_GEMINI_FALLBACK_CASCADE` (`screen-dive/electron/modelConfig.ts`).
