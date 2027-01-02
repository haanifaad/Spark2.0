import type {
  ScreenDiveActionSpeed,
  ScreenDiveConfirmMode,
  ScreenDiveProviderId,
  ScreenDiveSettings,
  ScreenDiveSettingsPatch,
  ScreenDiveVirtualInputMode,
  ScreenDiveVoiceMode,
} from "@spark/contracts/ipc";
import { Button, Input, ExternalLink, RefreshCw, RotateCcw, Textarea, ShieldCheck } from "@spark/ui";
import { createEffect, createSignal, For, onCleanup, onSettled, Show } from "solid-js";
import screenDiveLogo from "./screen-dive-logo.png";
import { screenDivePort } from "./screen-dive-port";
import {
  ensureScreenDiveSynced,
  openScreenDiveStudio,
  refreshScreenDiveState,
  resetScreenDiveSettings,
  screenDiveBusy,
  screenDiveLocalError,
  screenDiveState,
  updateScreenDiveSettings,
} from "./screen-dive-state";
import "./screen-dive.css";

const PROVIDERS: ReadonlyArray<{ id: ScreenDiveProviderId; label: string }> = [
  { id: "ollama", label: "Ollama (Local)" },
  { id: "openai", label: "OpenAI" },
  { id: "anthropic", label: "Anthropic" },
  { id: "gemini", label: "Google Gemini" },
  { id: "openrouter", label: "OpenRouter" },
  { id: "deepseek", label: "DeepSeek" },
  { id: "custom", label: "Custom OpenAI-Compatible" },
];

const ACTION_SPEEDS: ReadonlyArray<{ id: ScreenDiveActionSpeed; label: string }> = [
  { id: "slow", label: "Slow (Tutor)" },
  { id: "normal", label: "Normal" },
  { id: "fast", label: "Fast" },
  { id: "instant", label: "Instant" },
];

const VOICE_MODES: ReadonlyArray<{ id: ScreenDiveVoiceMode; label: string }> = [
  { id: "auto", label: "Auto" },
  { id: "cloud_audio", label: "Cloud Audio" },
  { id: "offline", label: "Offline" },
];

const CONFIRM_MODES: ReadonlyArray<{ id: ScreenDiveConfirmMode; label: string }> = [
  { id: "matters", label: "When it matters" },
  { id: "all", label: "Always" },
  { id: "never", label: "Never" },
];

const VIRTUAL_INPUT_MODES: ReadonlyArray<{ id: ScreenDiveVirtualInputMode; label: string }> = [
  { id: "ai_cursor_restore", label: "AI Cursor + Restore" },
  { id: "cursor_overlay", label: "Cursor Overlay" },
  { id: "background_messages", label: "Background Messages" },
];

export function ScreenDiveProvidersSettings() {
  const [draft, setDraft] = createSignal<ScreenDiveSettings | null>(null);
  const [keyEdits, setKeyEdits] = createSignal<Partial<Record<ScreenDiveProviderId, string>>>({});
  const [clearedKeys, setClearedKeys] = createSignal<Partial<Record<ScreenDiveProviderId, boolean>>>({});
  const [ollamaInfo, setOllamaInfo] = createSignal<{ available: boolean; models: string[]; error?: string } | null>(
    null,
  );
  const [providerModels, setProviderModels] = createSignal<string[]>([]);
  const [loadingModels, setLoadingModels] = createSignal(false);
  const [modelFetchError, setModelFetchError] = createSignal<string | null>(null);
  const [savedNotice, setSavedNotice] = createSignal<string | null>(null);
  let noticeTimer: number | undefined;
  let disposed = false;

  const showNotice = (msg: string) => {
    if (noticeTimer !== undefined) window.clearTimeout(noticeTimer);
    setSavedNotice(msg);
    noticeTimer = window.setTimeout(() => {
      noticeTimer = undefined;
      if (!disposed) setSavedNotice(null);
    }, 2500);
  };

  onCleanup(() => {
    disposed = true;
    if (noticeTimer !== undefined) window.clearTimeout(noticeTimer);
  });

  const safeColor = (value: string, fallback: string) => (/^#[0-9a-fA-F]{6}$/.test(value) ? value : fallback);

  const loadOllama = async (baseUrl?: string) => {
    try {
      const api = screenDivePort()?.screenDive;
      if (!api) {
        setOllamaInfo({ available: false, models: [], error: "Bridge unavailable" });
        return;
      }
      const info = await api.listOllamaModels(baseUrl);
      setOllamaInfo(info);
    } catch {
      setOllamaInfo({ available: false, models: [], error: "Unavailable" });
    }
  };

  onSettled(() => {
    ensureScreenDiveSynced();
    void refreshScreenDiveState().then((st) => {
      if (disposed || !st) return;
      if (!draft()) setDraft(structuredClone(st.settings));
      void loadOllama(st.settings.providers.ollama.baseUrl);
    });
  });

  createEffect(
    () => screenDiveState(),
    (latest) => {
      if (latest && !draft()) {
        setDraft(structuredClone(latest.settings));
      }
    },
  );

  const activeProvider = () => draft()?.ai.provider ?? "ollama";

  const selectProvider = (id: ScreenDiveProviderId) => {
    const current = draft();
    if (!current) return;
    const cfg = current.providers[id];
    setProviderModels([]);
    setModelFetchError(null);
    setDraft({
      ...current,
      ai: { provider: id, ...cfg },
    });
  };

  const updateCurrentAi = (patch: Partial<ScreenDiveSettings["ai"]>) => {
    const current = draft();
    if (!current) return;
    const nextAi = { ...current.ai, ...patch };
    const { provider, ...rest } = nextAi;
    setDraft({
      ...current,
      ai: nextAi,
      providers: {
        ...current.providers,
        [provider]: rest,
      },
    });
  };

  const updatePerm = <K extends keyof ScreenDiveSettings["permissions"]>(
    key: K,
    value: ScreenDiveSettings["permissions"][K],
  ) => {
    const current = draft();
    if (!current) return;
    setDraft({
      ...current,
      permissions: { ...current.permissions, [key]: value },
    });
  };

  const fetchLiveModels = async () => {
    const current = draft();
    if (!current) return;
    setLoadingModels(true);
    setModelFetchError(null);
    try {
      const api = screenDivePort()?.screenDive;
      if (!api) {
        setModelFetchError("Screen Dive bridge is unavailable.");
        return;
      }
      const id = current.ai.provider;
      const typedKey = keyEdits()[id]?.trim();
      const res = await api.listProviderModels({
        provider: id,
        baseUrl: current.ai.baseUrl,
        ...(typedKey ? { apiKey: typedKey } : {}),
      });
      if (disposed || activeProvider() !== id) return;
      if (res.ok) setProviderModels(res.models);
      else setModelFetchError(res.error || "Could not fetch models.");
    } catch (err) {
      if (!disposed) setModelFetchError(err instanceof Error ? err.message : "Could not fetch models.");
    } finally {
      if (!disposed) setLoadingModels(false);
    }
  };

  const handleSave = async () => {
    const current = draft();
    if (!current) return;
    setSavedNotice(null);
    const edits = keyEdits();
    const clears = clearedKeys();
    const providerPatches: NonNullable<ScreenDiveSettingsPatch["providers"]> = {};
    for (const p of PROVIDERS) {
      const cfg = current.providers[p.id];
      providerPatches[p.id] = {
        model: cfg.model,
        baseUrl: cfg.baseUrl,
        supportsVision: cfg.supportsVision,
        temperature: cfg.temperature,
        ...(edits[p.id]?.trim() ? { apiKey: edits[p.id]?.trim() } : {}),
        ...(clears[p.id] ? { clearApiKey: true } : {}),
      };
    }
    const activeId = current.ai.provider;
    const { sparkBridgeEnabled: _locked, ...mutablePerms } = current.permissions;
    const ok = await updateScreenDiveSettings({
      ai: {
        provider: activeId,
        model: current.ai.model,
        baseUrl: current.ai.baseUrl,
        supportsVision: current.ai.supportsVision,
        temperature: current.ai.temperature,
        ...(edits[activeId]?.trim() ? { apiKey: edits[activeId]?.trim() } : {}),
        ...(clears[activeId] ? { clearApiKey: true } : {}),
      },
      providers: providerPatches,
      permissions: mutablePerms,
      customInstructions: current.customInstructions,
      accentColor: current.accentColor,
      overlayBgColor: current.overlayBgColor,
      overlayTextColor: current.overlayTextColor,
      voiceAutoSpeak: current.voiceAutoSpeak,
      defaultMonitorIndex: current.defaultMonitorIndex,
    });
    if (ok) {
      setKeyEdits({});
      setClearedKeys({});
      const latest = screenDiveState();
      if (latest) setDraft(structuredClone(latest.settings));
      showNotice("Synced with Screen Dive settings.");
    }
  };

  const handleReset = async () => {
    const ok = await resetScreenDiveSettings();
    if (ok) {
      setKeyEdits({});
      setClearedKeys({});
      setProviderModels([]);
      setModelFetchError(null);
      const latest = screenDiveState();
      if (latest) setDraft(structuredClone(latest.settings));
      showNotice("Reset Screen Dive settings to defaults.");
    }
  };

  const modelChips = () => {
    const fetched = providerModels();
    if (fetched.length > 0) return fetched;
    if (activeProvider() === "ollama") return ollamaInfo()?.models ?? [];
    return [];
  };

  const hasSavedKey = () => {
    const id = activeProvider();
    if (clearedKeys()[id]) return false;
    return Boolean(draft()?.providers[id].hasApiKey);
  };

  return (
    <Show
      when={draft()}
      fallback={<div class="sd-note-muted">Loading Screen Dive settings…</div>}
    >
      {(settings) => (
        <div class="sd-settings-root">
          <div class="sd-settings-banner">
            <div class="sd-settings-banner-left">
              <img src={screenDiveLogo} alt="" width={34} height={34} class="screen-dive-logo" aria-hidden="true" />
              <div>
                <div class="sd-settings-banner-title">
                  <span>ScreenDive Studio</span>
                  <span class="screen-dive-badge">User only</span>
                </div>
                <div class="sd-settings-banner-sub">
                  {screenDiveState()?.running
                    ? `Live · Engine ${screenDiveState()?.engineRunning ? "online" : "stopped"}${screenDiveState()?.ocrAvailable ? ` · OCR ${screenDiveState()?.ocrLanguage || "on"}` : ""}`
                    : screenDiveState()?.standaloneConflict
                      ? "Standalone Screen Dive is open — settings still sync via shared settings.json."
                      : screenDiveState()?.installed
                        ? "Synced with local ScreenDiveData/settings.json (launches on demand)."
                        : "Screen Dive runtime not found on this machine."}
                </div>
              </div>
            </div>
            <div class="sd-settings-banner-actions">
              <Show when={savedNotice()}>{(note) => <span class="sd-note-ok">{note()}</span>}</Show>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={screenDiveBusy()}
                onClick={() => void openScreenDiveStudio()}
              >
                <ExternalLink aria-hidden="true" />
                Open Studio
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={screenDiveBusy()}
                onClick={() => void handleReset()}
              >
                <RotateCcw aria-hidden="true" />
                Reset
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={screenDiveBusy()}
                onClick={() => void handleSave()}
              >
                Save Settings
              </Button>
            </div>
          </div>

          <Show when={screenDiveLocalError() ?? screenDiveState()?.error}>
            {(err) => (
              <div class="sd-note-error" role="alert">
                {err()}
              </div>
            )}
          </Show>

          <section class="sd-settings-card">
            <div class="sd-settings-card-header">
              <div class="sd-settings-card-title">AI &amp; Vision Provider</div>
              <div class="sd-settings-banner-actions">
                <span class={ollamaInfo()?.available ? "sd-note-ok" : "sd-note-muted"}>
                  {ollamaInfo()?.available
                    ? `Ollama online (${ollamaInfo()?.models.length ?? 0} models)`
                    : "Ollama offline"}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Refresh Ollama models"
                  onClick={() => void loadOllama(settings().providers.ollama.baseUrl)}
                >
                  <RefreshCw aria-hidden="true" />
                </Button>
              </div>
            </div>

            <div class="sd-chip-row">
              <For each={PROVIDERS}>
                {(p) => (
                  <Button variant="ghost"
                    type="button"
                    class={`sd-provider-chip${activeProvider() === p.id ? " is-active" : ""}`}
                    onClick={() => selectProvider(p.id)}
                  >
                    {p.label}
                  </Button>
                )}
              </For>
            </div>

            <div class="sd-field-grid">
              <div class="sd-field">
                <span class="sd-field-label-row">
                  <label for="sd-model-id">Model ID</label>
                  <Button variant="ghost"
                    type="button"
                    class="sd-link-btn"
                    disabled={loadingModels()}
                    onClick={() => void fetchLiveModels()}
                  >
                    <RefreshCw aria-hidden="true" />
                    <span>{loadingModels() ? "Fetching…" : "Fetch live models"}</span>
                  </Button>
                </span>
                <Input
                  id="sd-model-id"
                  class="sd-input is-mono"
                  value={settings().ai.model}
                  onInput={(e) => updateCurrentAi({ model: e.currentTarget.value })}
                />
                <Show when={modelFetchError()}>{(err) => <span class="sd-note-error">{err()}</span>}</Show>
                <Show when={modelChips().length > 0}>
                  <div class="sd-model-chips">
                    <For each={modelChips().slice(0, 20)}>
                      {(m) => (
                        <Button variant="ghost"
                          type="button"
                          class={`sd-model-chip${settings().ai.model === m ? " is-active" : ""}`}
                          onClick={() => updateCurrentAi({ model: m })}
                        >
                          {m}
                        </Button>
                      )}
                    </For>
                  </div>
                </Show>
              </div>

              <div class="sd-field">
                <span class="sd-field-label-row">
                  <label for="sd-base-url">Base URL</label>
                </span>
                <Input
                  id="sd-base-url"
                  class="sd-input is-mono"
                  value={settings().ai.baseUrl}
                  onInput={(e) => updateCurrentAi({ baseUrl: e.currentTarget.value })}
                />
              </div>

              <Show when={activeProvider() !== "ollama"}>
                <div class="sd-field is-full">
                  <span class="sd-field-label-row">
                    <label for="sd-api-key">API Key (stored locally in Screen Dive data only)</label>
                    <Show when={hasSavedKey()}>
                      <Button variant="ghost"
                        type="button"
                        class="sd-link-btn"
                        onClick={() => {
                          const id = activeProvider();
                          setClearedKeys((prev) => ({ ...prev, [id]: true }));
                          setKeyEdits((prev) => ({ ...prev, [id]: "" }));
                        }}
                      >
                        Clear saved key
                      </Button>
                    </Show>
                  </span>
                  <Input
                    id="sd-api-key"
                    type="password"
                    class="sd-input is-mono"
                    value={keyEdits()[activeProvider()] ?? ""}
                    placeholder={
                      hasSavedKey() ? "Saved key in use — leave blank to keep" : "Paste provider API key…"
                    }
                    onInput={(e) => {
                      const id = activeProvider();
                      const val = e.currentTarget.value;
                      setClearedKeys((prev) => ({ ...prev, [id]: false }));
                      setKeyEdits((prev) => ({ ...prev, [id]: val }));
                    }}
                  />
                </div>
              </Show>
            </div>

            <div class="sd-toggle-row">
              <div>
                <div class="sd-toggle-title">Send Screenshots (Vision Model)</div>
                <div class="sd-toggle-desc">
                  Disable for text-only models (offline OCR and UI Automation context are still sent).
                </div>
              </div>
              <Input
                type="checkbox"
                checked={settings().ai.supportsVision}
                onChange={(e) => updateCurrentAi({ supportsVision: e.currentTarget.checked })}
              />
            </div>
          </section>

          <section class="sd-settings-card">
            <div class="sd-settings-card-title">Behavior, Voice &amp; Overlay Styling</div>

            <div class="sd-toggle-row">
              <div>
                <div class="sd-toggle-title">Action &amp; Cursor Speed</div>
                <div class="sd-toggle-desc">Adjust pacing for guided tutoring or faster execution.</div>
              </div>
              <div class="sd-chip-row">
                <For each={ACTION_SPEEDS}>
                  {(s) => (
                    <Button variant="ghost"
                      type="button"
                      class={`sd-provider-chip${settings().permissions.actionSpeed === s.id ? " is-active" : ""}`}
                      onClick={() => updatePerm("actionSpeed", s.id)}
                    >
                      {s.label}
                    </Button>
                  )}
                </For>
              </div>
            </div>

            <div class="sd-toggle-row">
              <div>
                <div class="sd-toggle-title">Voice Engine Mode</div>
                <div class="sd-toggle-desc">Continuous hands-free voice backend.</div>
              </div>
              <div class="sd-chip-row">
                <For each={VOICE_MODES}>
                  {(v) => (
                    <Button variant="ghost"
                      type="button"
                      class={`sd-provider-chip${settings().permissions.voiceMode === v.id ? " is-active" : ""}`}
                      onClick={() => updatePerm("voiceMode", v.id)}
                    >
                      {v.label}
                    </Button>
                  )}
                </For>
              </div>
            </div>

            <div class="sd-toggle-row">
              <div>
                <div class="sd-toggle-title">Virtual Input Strategy</div>
                <div class="sd-toggle-desc">How Screen Dive performs authorized clicks and typing.</div>
              </div>
              <div class="sd-chip-row">
                <For each={VIRTUAL_INPUT_MODES}>
                  {(v) => (
                    <Button variant="ghost"
                      type="button"
                      class={`sd-provider-chip${settings().permissions.virtualInputMode === v.id ? " is-active" : ""}`}
                      onClick={() => updatePerm("virtualInputMode", v.id)}
                    >
                      {v.label}
                    </Button>
                  )}
                </For>
              </div>
            </div>

            <div class="sd-toggle-row">
              <div>
                <div class="sd-toggle-title">Show Desktop Overlay During Session</div>
                <div class="sd-toggle-desc">Displays bounding boxes, arrows, AI cursor trail, and voice pill.</div>
              </div>
              <Input
                type="checkbox"
                checked={settings().permissions.showOverlayDuringSession}
                onChange={(e) => updatePerm("showOverlayDuringSession", e.currentTarget.checked)}
              />
            </div>

            <div class="sd-toggle-row">
              <div>
                <div class="sd-toggle-title">Show Floating HUD Pill</div>
                <div class="sd-toggle-desc">Always-on-top compact bar for live redirects and Emergency Stop.</div>
              </div>
              <Input
                type="checkbox"
                checked={settings().permissions.showHudPill}
                onChange={(e) => updatePerm("showHudPill", e.currentTarget.checked)}
              />
            </div>

            <div class="sd-toggle-row">
              <div>
                <div class="sd-toggle-title">Auto-Speak Replies</div>
                <div class="sd-toggle-desc">Read Screen Dive responses aloud using offline Windows speech.</div>
              </div>
              <Input
                type="checkbox"
                checked={settings().voiceAutoSpeak}
                onChange={(e) => setDraft({ ...settings(), voiceAutoSpeak: e.currentTarget.checked })}
              />
            </div>

            <label class="sd-field">
              <span class="sd-field-label-row">
                <span>Custom Instructions</span>
              </span>
              <Textarea
                class="sd-textarea"
                placeholder="Persistent preferences for Screen Dive (always followed on every task)…"
                value={settings().customInstructions}
                onInput={(e) => setDraft({ ...settings(), customInstructions: e.currentTarget.value })}
              />
            </label>

            <div class="sd-color-row">
              <label class="sd-color-item">
                <Input
                  type="color"
                  class="sd-color-picker"
                  value={safeColor(settings().accentColor, "#2ce6f5")}
                  onInput={(e) => setDraft({ ...settings(), accentColor: e.currentTarget.value })}
                />
                <span>Accent</span>
              </label>
              <label class="sd-color-item">
                <Input
                  type="color"
                  class="sd-color-picker"
                  value={safeColor(settings().overlayBgColor, "#060f1d")}
                  onInput={(e) => setDraft({ ...settings(), overlayBgColor: e.currentTarget.value })}
                />
                <span>Overlay BG</span>
              </label>
              <label class="sd-color-item">
                <Input
                  type="color"
                  class="sd-color-picker"
                  value={safeColor(settings().overlayTextColor, "#eaf4ff")}
                  onInput={(e) => setDraft({ ...settings(), overlayTextColor: e.currentTarget.value })}
                />
                <span>Overlay Text</span>
              </label>
            </div>
          </section>

          <section class="sd-settings-card">
            <div class="sd-settings-card-title">Privacy, Safety &amp; Hotkeys</div>

            <div class="sd-toggle-row">
              <div>
                <div class="sd-toggle-title">Action Confirmation Mode</div>
                <div class="sd-toggle-desc">When Screen Dive pauses to ask before executing actions.</div>
              </div>
              <div class="sd-chip-row">
                <For each={CONFIRM_MODES}>
                  {(c) => (
                    <Button variant="ghost"
                      type="button"
                      class={`sd-provider-chip${settings().permissions.confirmMode === c.id ? " is-active" : ""}`}
                      onClick={() => updatePerm("confirmMode", c.id)}
                    >
                      {c.label}
                    </Button>
                  )}
                </For>
              </div>
            </div>

            <div class="sd-toggle-row">
              <div>
                <div class="sd-toggle-title">Local-Processing-Only Mode</div>
                <div class="sd-toggle-desc">Keep all screenshots, OCR, and AI calls strictly on this computer.</div>
              </div>
              <Input
                type="checkbox"
                checked={settings().permissions.localProcessingOnly}
                onChange={(e) => updatePerm("localProcessingOnly", e.currentTarget.checked)}
              />
            </div>

            <div class="sd-toggle-row">
              <div>
                <div class="sd-toggle-title">Hybrid Local-Model Offload</div>
                <div class="sd-toggle-desc">Route simple navigation steps locally or fall back to Ollama offline.</div>
              </div>
              <Input
                type="checkbox"
                checked={settings().permissions.hybridLocalOffload}
                onChange={(e) => updatePerm("hybridLocalOffload", e.currentTarget.checked)}
              />
            </div>

            <div class="sd-toggle-row">
              <div>
                <div class="sd-toggle-title">Private Session Mode</div>
                <div class="sd-toggle-desc">Disables local session/screenshot history persistence.</div>
              </div>
              <Input
                type="checkbox"
                checked={settings().permissions.privateSessionMode}
                onChange={(e) => updatePerm("privateSessionMode", e.currentTarget.checked)}
              />
            </div>

            <div class="sd-toggle-row">
              <div>
                <div class="sd-toggle-title">Sensitive Window &amp; Password Field Shield</div>
                <div class="sd-toggle-desc">Redacts password inputs and sensitive windows before capture or OCR.</div>
              </div>
              <Input
                type="checkbox"
                checked={settings().permissions.sensitiveWindowProtection && settings().permissions.passwordFieldProtection}
                onChange={(e) => {
                  const checked = e.currentTarget.checked;
                  setDraft({
                    ...settings(),
                    permissions: {
                      ...settings().permissions,
                      sensitiveWindowProtection: checked,
                      passwordFieldProtection: checked,
                    },
                  });
                }}
              />
            </div>

            <div class="sd-toggle-row">
              <div>
                <div class="sd-toggle-title">Require Consent Before Clipboard Read</div>
                <div class="sd-toggle-desc">Prevents clipboard inspection without explicit user approval.</div>
              </div>
              <Input
                type="checkbox"
                checked={settings().permissions.clipboardConsentRequired}
                onChange={(e) => updatePerm("clipboardConsentRequired", e.currentTarget.checked)}
              />
            </div>

            <div class="sd-field-grid">
              <label class="sd-field">
                <span class="sd-field-label-row">
                  <span>Emergency Stop Hotkey</span>
                </span>
                <Input
                  class="sd-input is-mono"
                  value={settings().permissions.emergencyHotkey}
                  onInput={(e) => updatePerm("emergencyHotkey", e.currentTarget.value)}
                />
              </label>
              <label class="sd-field">
                <span class="sd-field-label-row">
                  <span>Floating HUD Hotkey</span>
                </span>
                <Input
                  class="sd-input is-mono"
                  value={settings().permissions.hudHotkey}
                  onInput={(e) => updatePerm("hudHotkey", e.currentTarget.value)}
                />
              </label>
              <label class="sd-field is-full">
                <span class="sd-field-label-row">
                  <span>Continuous Voice Mute / Unmute Hotkey</span>
                </span>
                <Input
                  class="sd-input is-mono"
                  value={settings().permissions.voiceHotkey}
                  onInput={(e) => updatePerm("voiceHotkey", e.currentTarget.value)}
                />
              </label>
            </div>
          </section>

          <div class="sd-boundary-note">
            <ShieldCheck
              aria-hidden="true"
              style={{ width: "14px", height: "14px", display: "inline", "vertical-align": "-2px", "margin-right": "6px", color: "var(--spark-file-teal)" }}
            />
            Screen Dive is strictly user-only and runs over a private anonymous parent-child IPC channel with zero network listeners.
            SPARK bots, agents, MCP servers, scheduled routines, and joined servers cannot access these settings or
            invoke Screen Dive. Traditional Computer Use (cua-driver) remains separate under Agents.
          </div>
        </div>
      )}
    </Show>
  );
}
