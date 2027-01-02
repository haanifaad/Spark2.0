# Screen Dive — Provider Configuration & Vision Validation

## Storage & Encryption

- Shared config file: `%APPDATA%\screen-dive\ScreenDiveData\settings.json`.
- API keys are encrypted via Electron `safeStorage` (Windows DPAPI) with prefix `enc:safeStorage:v1:`.
- Raw API keys are never returned to SPARK's renderer; `redactSettingsForBridge()` exposes only `hasApiKey: boolean`.
- `hybridLocalOffload` defaults to `false` so visual tasks are not silently downgraded to text-only local models (e.g., `ollama:qwen3:4b`).

## Supported Providers

`ollama`, `openai`, `anthropic`, `gemini`, `openrouter`, `deepseek`, `custom`.

## `testProvider` Health & Vision Validation

`AiService.testProvider(cfg, { timeoutMs })` executes a **screenshot-free** check:

1. Validates `baseUrl` parses as `http:` or `https:` (else `PROVIDER_ERROR`).
2. Requires non-empty `model` (else `PROVIDER_ERROR`).
3. Requires non-empty `apiKey` for cloud providers (else `PROVIDER_ERROR`).
4. Queries the provider's model listing endpoint with timeout and records `latencyMs`.
   - HTTP 401/403 → actionable authentication error (`PROVIDER_ERROR`).
   - HTTP 429 → rate-limit error (`PROVIDER_ERROR`).
   - Timeout / network failure → clear error (`PROVIDER_ERROR`).
5. Confirms the selected model exists in the returned model list.
6. Reports vision capability honestly via `visionStatus`:
   - **`verified`**: Provider explicitly returned vision capability (Ollama `/api/show` `capabilities` containing `"vision"` or vision family, or OpenAI-compatible `architecture.input_modalities` containing `"image"` / modality containing `"image"`).
   - **`configured`**: Endpoint, credentials, and model succeeded, `supportsVision` is enabled, and the provider's metadata endpoint does not publish explicit input modalities (e.g., Gemini `/v1beta/models` or Anthropic `/v1/models`).
   - **`text_only`**: `supportsVision` is false, or the provider explicitly reported non-vision modalities/capabilities. Returns `ok: false`, `errorCode: "VISION_UNAVAILABLE"`.
   - **`unknown`**: Could not reach provider or verify model.

## Live Machine Observation (2027-01-02)

- Configured provider: `gemini`, model: `gemini-3.1-flash-lite`, `supportsVision: true`, DPAPI-encrypted key present.
- Live `testProvider` result via `vendor/screen-dive/runtime/electron.exe`: `ok: true`, `visionStatus: "configured"`, `latencyMs: 991`, `error: null`.
- Note: Existing on-disk `settings.json` may still have `hybridLocalOffload: true` from an earlier version, while the code default is `false` and `needsVisionForTurn` prevents silent downgrade to text-only Ollama during vision turns.
