# Screen Dive — ParentBridge IPC Protocol (v1)

## Transport

- Anonymous Node IPC channel (`stdio: ['ignore', 'pipe', 'pipe', 'ipc']`).
- Activated only when `SCREENDIVE_PARENT_BRIDGE=1`.
- Zero TCP, HTTP, WebSocket, or named-pipe listeners.
- Protocol version constant: `PARENT_BRIDGE_PROTOCOL_VERSION = 1` (`SCREEN_DIVE_PROTOCOL_VERSION = 1`).
- Child spawn environment passes:
  - `SCREENDIVE_PARENT_BRIDGE=1`
  - `SCREENDIVE_INSTANCE_ID=<uuid>`
  - `SCREENDIVE_PROTOCOL_VERSION=1`

## Envelopes

### Request (Parent → Child)
```json
{
  "id": 1,
  "cmd": "capturePreview",
  "params": { "monitorIndex": 0, "maxWidth": 640 },
  "protocolVersion": 1,
  "instanceId": "<uuid>"
}
```

### Response (Child → Parent)
```json
{
  "protocolVersion": 1,
  "instanceId": "<uuid>",
  "id": 1,
  "ok": true,
  "data": { ... }
}
```
On failure:
```json
{
  "protocolVersion": 1,
  "instanceId": "<uuid>",
  "id": 1,
  "ok": false,
  "error": "Monitor #-1 does not exist (1 monitor(s) available).",
  "errorCode": "MONITOR_ERROR"
}
```

### Event (Child → Parent)
```json
{
  "protocolVersion": 1,
  "instanceId": "<uuid>",
  "event": "ready" | "state" | "assistant" | "voice" | "emergencyStop",
  "data": { ... }
}
```

The `ready` event includes `protocolVersion`, `instanceId`, `runtimeVersion`, `engineVersion`, `state`, and `history`.

## Validation & Stale-Instance Rejection

- `validateBridgeRequest` rejects non-objects, non-integer/negative `id`, empty/oversized `cmd`, non-object `params`, unserializable payloads, payloads > 16 MB, mismatched `protocolVersion`, and mismatched `instanceId` with `PROTOCOL_ERROR`.
- `ScreenDiveService` ignores messages from replaced `ChildProcess` handles (`this.proc !== proc`), rejects mismatched `protocolVersion` (`PROTOCOL_ERROR`), and drops messages with mismatched `instanceId`.

## Bridge Commands

| Command | Purpose | Error Codes |
|---|---|---|
| `getState` | Snapshot state + message history | `IPC_ERROR` |
| `showWindow` / `hideWindow` | Show or hide standalone Studio window | `IPC_ERROR` |
| `setMode` | Set `observe` / `control` / `automate` | `IPC_ERROR` |
| `setOverlayVisible` / `setHudVisible` / `setVoiceActive` | Toggle UI/voice states | `IPC_ERROR` |
| `emergencyStop` / `resetEmergencyStop` | Trigger or reset safety stop | `IPC_ERROR` |
| `assistantSend` / `assistantStop` | Run or stop assistant task | `IPC_ERROR` |
| `pauseAssistant` / `resumeAssistant` | Safe-boundary pause/resume | `ACTION_EXECUTION_ERROR` |
| `assistantClear` | Clear conversation history | `IPC_ERROR` |
| `getMonitors` | Enumerate physical monitors via native engine | `MONITOR_ERROR` |
| `selectMonitor` | Switch target monitor (blocked while running) | `MONITOR_ERROR` |
| `capturePreview` | Return validated JPEG/PNG screen frame | `CAPTURE_ERROR`, `MONITOR_ERROR` |
| `testProvider` | Screenshot-free provider + vision check | `PROVIDER_ERROR`, `VISION_UNAVAILABLE` |
| `updateSettings` / `resetSettings` | Persist redacted settings via `safeStorage` | `IPC_ERROR` |
| `listOllamaModels` / `listProviderModels` | Discover live models | `PROVIDER_ERROR` |
| `shutdown` / `parent_disconnected` | Graceful teardown | `IPC_ERROR` |

## Renderer IPC Surface

All endpoints in `packages/contracts/src/ipc-endpoints.ts` (`IPC_ENDPOINTS.screenDive`) are decoded in `src/preload/screen-dive-decoding.ts`, wired in `src/preload/index.ts`, and guarded by `fromMain` in `src/main/ipc/screen-dive-handlers.ts`. New endpoints added in recovery:
`restart`, `getDiagnostics`, `capturePreview`, `getMonitors`, `selectMonitor`, `testProvider`, `pauseAssistant`, `resumeAssistant`.
