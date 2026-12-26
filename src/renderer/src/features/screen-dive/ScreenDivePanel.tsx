import type { ScreenDiveMode } from "@spark/contracts/ipc";
import { Button, ExternalLink, Eye, Layers, Mic, MicOff, OctagonX, RotateCcw, Send, Square, Trash2, X } from "@spark/ui";
import { createEffect, createSignal, For, Show } from "solid-js";
import screenDiveLogo from "./screen-dive-logo.png";
import {
  clearScreenDiveHistory,
  closeScreenDive,
  openScreenDiveStudio,
  resetScreenDiveEmergencyStop,
  screenDiveBusy,
  screenDiveLocalError,
  screenDiveMessages,
  screenDiveOpen,
  screenDiveState,
  screenDiveVoiceNotice,
  sendScreenDivePrompt,
  setScreenDiveHud,
  setScreenDiveMode,
  setScreenDiveOverlay,
  setScreenDiveVoice,
  stopScreenDiveAssistant,
  triggerScreenDiveEmergencyStop,
  toggleScreenDive,
} from "./screen-dive-state";
import "./screen-dive.css";

const MODE_OPTIONS: ReadonlyArray<{ id: ScreenDiveMode; label: string }> = [
  { id: "observe", label: "Observe" },
  { id: "control", label: "Control" },
  { id: "automate", label: "Automate" },
];

export function ScreenDivePanel(props: { showLauncher?: boolean | undefined } = {}) {
  const [input, setInput] = createSignal("");
  let feedRef: HTMLDivElement | undefined;

  createEffect(
    () => screenDiveMessages().length,
    () => {
      if (feedRef) {
        feedRef.scrollTop = feedRef.scrollHeight;
      }
    },
  );

  const statusTone = () => {
    const state = screenDiveState();
    if (!state) return "idle";
    if (state.emergencyStopped) return "danger";
    if (state.running) return "online";
    if (state.starting) return "starting";
    if (state.standaloneConflict) return "warn";
    return "idle";
  };

  const statusLabel = () => {
    const state = screenDiveState();
    if (!state) return "Connecting…";
    if (!state.installed) return "Not found";
    if (state.emergencyStopped) return "EMERGENCY STOP";
    if (state.starting) return "Starting…";
    if (state.running) {
      if (state.assistantRunning) return "Acting…";
      if (state.voiceActive) return state.voiceSpeaking ? "Hearing you…" : "Listening";
      return "Ready";
    }
    if (state.standaloneConflict) return "Standalone open";
    return "Standby";
  };

  const activeError = () => screenDiveLocalError() ?? screenDiveState()?.error ?? null;

  const handleSubmit = async (event: SubmitEvent) => {
    event.preventDefault();
    const prompt = input().trim();
    if (!prompt) return;
    setInput("");
    await sendScreenDivePrompt(prompt);
  };

  return (
    <>
      <Show when={props.showLauncher}>
        <button
          type="button"
          class={`screen-dive-floating-trigger${screenDiveOpen() ? " is-active" : ""}`}
          aria-label="Screen Dive"
          title="Screen Dive (User-only Computer Use)"
          aria-pressed={screenDiveOpen() ? "true" : "false"}
          onClick={() => toggleScreenDive()}
        >
          <img src={screenDiveLogo} alt="" width={22} height={22} aria-hidden="true" />
        </button>
      </Show>
      <Show when={screenDiveOpen()}>
      <aside class="screen-dive-panel" aria-label="Screen Dive">
        <header class="screen-dive-header">
          <div class="screen-dive-brand">
            <img src={screenDiveLogo} alt="" class="screen-dive-logo" width={26} height={26} aria-hidden="true" />
            <div class="screen-dive-title-group">
              <div class="screen-dive-title-row">
                <span class="screen-dive-title">Screen Dive</span>
                <span class="screen-dive-badge">User only</span>
              </div>
              <div class={`screen-dive-status is-${statusTone()}`}>
                <span class="screen-dive-status-dot" aria-hidden="true" />
                <span>{statusLabel()}</span>
                <Show when={screenDiveState()?.settings.ai}>
                  {(ai) => (
                    <span class="screen-dive-model-chip">
                      {ai().provider} · {ai().model}
                    </span>
                  )}
                </Show>
              </div>
            </div>
          </div>
          <div class="screen-dive-header-actions">
            <Button
              variant="ghost"
              size="icon-sm"
              type="button"
              class="screen-dive-icon-btn"
              title="Open full Screen Dive Studio"
              aria-label="Open full Screen Dive Studio"
              onClick={() => void openScreenDiveStudio()}
            >
              <ExternalLink aria-hidden="true" />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              type="button"
              class="screen-dive-icon-btn"
              aria-label="Close Screen Dive"
              onClick={() => closeScreenDive()}
            >
              <X aria-hidden="true" />
            </Button>
          </div>
        </header>

        <div class="screen-dive-toolbar">
          <div class="screen-dive-modes" role="group" aria-label="Screen Dive mode">
            <For each={MODE_OPTIONS}>
              {(option) => (
                <button
                  type="button"
                  class={`screen-dive-mode-btn is-${option.id}${screenDiveState()?.mode === option.id ? " is-active" : ""}`}
                  aria-pressed={screenDiveState()?.mode === option.id ? "true" : "false"}
                  onClick={() => void setScreenDiveMode(option.id)}
                >
                  {option.label}
                </button>
              )}
            </For>
          </div>

          <div class="screen-dive-quick-actions">
            <button
              type="button"
              class={`screen-dive-pill-btn${screenDiveState()?.overlayVisible ? " is-active" : ""}`}
              title="Toggle desktop overlay"
              aria-pressed={screenDiveState()?.overlayVisible ? "true" : "false"}
              onClick={() => void setScreenDiveOverlay(!screenDiveState()?.overlayVisible)}
            >
              <Eye aria-hidden="true" />
              <span>Overlay</span>
            </button>
            <button
              type="button"
              class={`screen-dive-pill-btn${screenDiveState()?.hudVisible ? " is-active" : ""}`}
              title="Toggle floating HUD pill"
              aria-pressed={screenDiveState()?.hudVisible ? "true" : "false"}
              onClick={() => void setScreenDiveHud(!screenDiveState()?.hudVisible)}
            >
              <Layers aria-hidden="true" />
              <span>HUD</span>
            </button>
            <Show
              when={screenDiveState()?.emergencyStopped}
              fallback={
                <button
                  type="button"
                  class="screen-dive-pill-btn is-danger"
                  title="Emergency Stop (Ctrl+Alt+Shift+Esc)"
                  onClick={() => void triggerScreenDiveEmergencyStop()}
                >
                  <OctagonX aria-hidden="true" />
                  <span>Stop</span>
                </button>
              }
            >
              <button
                type="button"
                class="screen-dive-pill-btn is-mint"
                title="Reset Emergency Stop"
                onClick={() => void resetScreenDiveEmergencyStop()}
              >
                <RotateCcw aria-hidden="true" />
                <span>Reset</span>
              </button>
            </Show>
          </div>
        </div>

        <Show when={screenDiveState()?.activeWindowTitle || screenDiveState()?.ocrAvailable}>
          <div class="screen-dive-context-bar">
            <span class="screen-dive-context-window">
              {screenDiveState()?.activeWindowProcess
                ? `${screenDiveState()?.activeWindowProcess} — ${screenDiveState()?.activeWindowTitle ?? ""}`
                : (screenDiveState()?.activeWindowTitle ?? "Desktop ready")}
            </span>
            <Show when={screenDiveState()?.ocrAvailable}>
              <span class="screen-dive-ocr-tag">OCR {screenDiveState()?.ocrLanguage || "ON"}</span>
            </Show>
          </div>
        </Show>

        <Show when={activeError()}>
          {(err) => (
            <div class="screen-dive-banner is-error" role="alert">
              <span>{err()}</span>
            </div>
          )}
        </Show>

        <Show when={screenDiveVoiceNotice()}>
          {(note) => (
            <div class="screen-dive-banner is-voice">
              <span>{note()}</span>
            </div>
          )}
        </Show>

        <div class="screen-dive-feed" ref={feedRef}>
          <Show
            when={screenDiveMessages().length > 0}
            fallback={
              <div class="screen-dive-empty">
                <img src={screenDiveLogo} alt="" width={36} height={36} class="screen-dive-empty-logo" aria-hidden="true" />
                <p class="screen-dive-empty-title">See. Control. Interact.</p>
                <p class="screen-dive-empty-desc">
                  Speak or type a desktop instruction. Agents and bots cannot access or invoke Screen Dive.
                </p>
                <button
                  type="button"
                  class="screen-dive-studio-cta"
                  onClick={() => void openScreenDiveStudio()}
                >
                  <ExternalLink aria-hidden="true" />
                  <span>Open Full Screen Dive Studio</span>
                </button>
              </div>
            }
          >
            <For each={screenDiveMessages()}>
              {(entry) => (
                <div class={`screen-dive-message is-${entry.role}`}>
                  <div class="screen-dive-bubble">
                    <div>{entry.text}</div>
                    <Show when={entry.provider || entry.model}>
                      <div class="screen-dive-meta">
                        {[entry.provider, entry.model].filter(Boolean).join(" · ")}
                      </div>
                    </Show>
                  </div>
                </div>
              )}
            </For>
          </Show>
        </div>

        <form class="screen-dive-composer" onSubmit={(e) => void handleSubmit(e)}>
          <Button
            variant="ghost"
            size="icon-sm"
            type="button"
            class={`screen-dive-mic${screenDiveState()?.voiceActive ? " is-listening" : ""}`}
            title={screenDiveState()?.voiceActive ? "Mute continuous voice" : "Start continuous hands-free voice"}
            aria-label={screenDiveState()?.voiceActive ? "Mute voice input" : "Start voice input"}
            aria-pressed={screenDiveState()?.voiceActive ? "true" : "false"}
            onClick={() => void setScreenDiveVoice(!screenDiveState()?.voiceActive)}
          >
            <Show when={screenDiveState()?.voiceActive} fallback={<Mic aria-hidden="true" />}>
              <MicOff aria-hidden="true" />
            </Show>
          </Button>
          <input
            type="text"
            class="screen-dive-input"
            placeholder={
              screenDiveState()?.voiceActive
                ? screenDiveState()?.voiceStatus || "Listening continuously…"
                : "Tell Screen Dive what to do on your screen…"
            }
            value={input()}
            onInput={(e) => setInput(e.currentTarget.value)}
          />
          <Show when={screenDiveMessages().length > 0}>
            <Button
              variant="ghost"
              size="icon-sm"
              type="button"
              class="screen-dive-icon-btn"
              title="Clear history"
              aria-label="Clear Screen Dive history"
              onClick={() => void clearScreenDiveHistory()}
            >
              <Trash2 aria-hidden="true" />
            </Button>
          </Show>
          <Show
            when={screenDiveState()?.assistantRunning}
            fallback={
              <Button
                variant="ghost"
                size="icon-sm"
                type="submit"
                class="screen-dive-send"
                aria-label="Send instruction"
                disabled={!input().trim() || screenDiveBusy()}
              >
                <Send aria-hidden="true" />
              </Button>
            }
          >
            <Button
              variant="ghost"
              size="icon-sm"
              type="button"
              class="screen-dive-send is-stop"
              title="Stop current task"
              aria-label="Stop current task"
              onClick={() => void stopScreenDiveAssistant()}
            >
              <Square aria-hidden="true" />
            </Button>
          </Show>
        </form>
      </aside>
      </Show>
    </>
  );
}
