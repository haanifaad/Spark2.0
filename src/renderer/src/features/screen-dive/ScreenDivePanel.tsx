import type { ScreenDiveMode } from "@spark/contracts/ipc";
import {
  ArrowDown,
  ArrowLeftToLine,
  ArrowRightToLine,
  Button,
  ExternalLink,
  Eye,
  GripVertical,
  Image,
  Layers,
  Mic,
  MicOff,
  Minimize2,
  OctagonX,
  RefreshCw,
  RotateCcw,
  Send,
  Square,
  Trash2,
  X,
} from "@spark/ui";
import { MarkdownMessageText } from "@spark/ui/features/conversation/MarkdownMessageText";
import { createEffect, createSignal, For, onCleanup, Show } from "solid-js";
import {
  getFloatingSurfaceZIndex,
  getTopFloatingSurface,
  registerFloatingSurface,
} from "../window/floating-surfaces";
import screenDiveLogo from "./screen-dive-logo.png";
import {
  clearScreenDiveHistory,
  closeScreenDive,
  openScreenDiveStudio,
  refreshScreenDiveState,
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
  toggleScreenDive,
  triggerScreenDiveEmergencyStop,
} from "./screen-dive-state";

type DockMode = "float" | "left" | "right";
type PanelLayout = {
  dock: DockMode;
  collapsed: boolean;
  width: number;
  height: number;
  x: number | null;
  y: number | null;
};

const LAYOUT_STORAGE_KEY = "spark:screen-dive-panel-layout";
const DEFAULT_LAYOUT: PanelLayout = {
  dock: "float",
  collapsed: false,
  width: 410,
  height: 580,
  x: null,
  y: null,
};

const MODE_OPTIONS: ReadonlyArray<{ id: ScreenDiveMode; label: string; hint: string }> = [
  { id: "observe", label: "Observe", hint: "Read, OCR, and explain only — zero desktop actions" },
  { id: "control", label: "Control", hint: "Can click, type, and manage windows with safeguards" },
  { id: "automate", label: "Automate", hint: "Runs supervised multi-step desktop workflows" },
];

function loadPanelLayout(): PanelLayout {
  try {
    const raw = localStorage.getItem(LAYOUT_STORAGE_KEY);
    if (!raw) return DEFAULT_LAYOUT;
    const parsed = JSON.parse(raw) as Partial<PanelLayout>;
    return {
      dock: parsed.dock === "left" || parsed.dock === "right" ? parsed.dock : "float",
      collapsed: Boolean(parsed.collapsed),
      width: typeof parsed.width === "number" ? Math.min(720, Math.max(320, parsed.width)) : DEFAULT_LAYOUT.width,
      height: typeof parsed.height === "number" ? Math.min(900, Math.max(360, parsed.height)) : DEFAULT_LAYOUT.height,
      x: typeof parsed.x === "number" ? parsed.x : null,
      y: typeof parsed.y === "number" ? parsed.y : null,
    };
  } catch {
    return DEFAULT_LAYOUT;
  }
}

function savePanelLayout(layout: PanelLayout): void {
  try {
    localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(layout));
  } catch {
    // ignore storage quota errors
  }
}

export function ScreenDivePanel(props: { showLauncher?: boolean | undefined } = {}) {
  const [input, setInput] = createSignal("");
  const [layout, setLayout] = createSignal<PanelLayout>(loadPanelLayout());
  const [showJumpLatest, setShowJumpLatest] = createSignal(false);
  const [includeScreenshot, setIncludeScreenshot] = createSignal(true);
  const [confirmClear, setConfirmClear] = createSignal(false);
  const [pendingMode, setPendingMode] = createSignal<ScreenDiveMode | null>(null);
  let feedRef: HTMLDivElement | undefined;
  let textareaRef: HTMLTextAreaElement | undefined;
  let launcherRef: HTMLButtonElement | undefined;
  let wasNearBottom = true;

  const resizeTextarea = () => {
    if (!textareaRef) return;
    textareaRef.style.height = "auto";
    textareaRef.style.height = `${Math.min(112, Math.max(24, textareaRef.scrollHeight))}px`;
  };

  const requestModeChange = (next: ScreenDiveMode) => {
    const current = screenDiveState()?.mode ?? "observe";
    if (next === current) {
      setPendingMode(null);
      return;
    }
    // Require brief confirmation when escalating from Observe to Control or Automate.
    if (current === "observe" && (next === "control" || next === "automate")) {
      setPendingMode(next);
      return;
    }
    setPendingMode(null);
    void setScreenDiveMode(next);
  };

  const updateLayout = (patch: Partial<PanelLayout>) => {
    setLayout((prev) => {
      const next = { ...prev, ...patch };
      savePanelLayout(next);
      return next;
    });
  };

  // Register with Spark's floating surface manager for z-index + Escape priority.
  createEffect(
    () => screenDiveOpen(),
    (isOpen) => {
      if (!isOpen) return;
      const unregister = registerFloatingSurface("screen-dive", {
        close: () => closeScreenDive(),
        restoreFocusTo: launcherRef ?? null,
      });
      const onKeyDown = (event: KeyboardEvent) => {
        if (event.key !== "Escape") return;
        if (getTopFloatingSurface()?.id !== "screen-dive") return;
        event.preventDefault();
        closeScreenDive();
        if (launcherRef && document.contains(launcherRef)) {
          queueMicrotask(() => launcherRef?.focus());
        }
      };
      window.addEventListener("keydown", onKeyDown);
      onCleanup(() => {
        window.removeEventListener("keydown", onKeyDown);
        unregister();
      });
    },
  );

  // Smart auto-scroll: only scroll when user is near the bottom; otherwise show Jump to latest.
  createEffect(
    () => ({ open: screenDiveOpen(), len: screenDiveMessages().length }),
    ({ open, len }) => {
      if (!open || !feedRef || len === 0) {
        setShowJumpLatest(false);
        return;
      }
      queueMicrotask(() => {
        if (!feedRef) return;
        if (wasNearBottom) {
          feedRef.scrollTop = feedRef.scrollHeight;
          setShowJumpLatest(false);
        } else {
          setShowJumpLatest(true);
        }
      });
    },
  );

  const handleFeedScroll = () => {
    if (!feedRef) return;
    const distance = feedRef.scrollHeight - feedRef.scrollTop - feedRef.clientHeight;
    wasNearBottom = distance < 72;
    if (wasNearBottom) setShowJumpLatest(false);
  };

  const jumpToLatest = () => {
    if (!feedRef) return;
    wasNearBottom = true;
    feedRef.scrollTo({ top: feedRef.scrollHeight, behavior: "smooth" });
    setShowJumpLatest(false);
  };

  const startDrag = (event: PointerEvent) => {
    if (event.button !== 0 || layout().dock !== "float") return;
    const target = event.target as HTMLElement | null;
    if (target?.closest("button")) return;
    const panel = (event.currentTarget as HTMLElement).closest("aside");
    if (!panel) return;
    const rect = panel.getBoundingClientRect();
    const offsetX = event.clientX - rect.left;
    const offsetY = event.clientY - rect.top;
    event.preventDefault();

    const onMove = (moveEvent: PointerEvent) => {
      const nextX = Math.max(8, Math.min(window.innerWidth - rect.width - 8, moveEvent.clientX - offsetX));
      const nextY = Math.max(8, Math.min(window.innerHeight - 64, moveEvent.clientY - offsetY));
      updateLayout({ x: Math.round(nextX), y: Math.round(nextY) });
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const startResize = (event: PointerEvent) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const startX = event.clientX;
    const startY = event.clientY;
    const startW = layout().width;
    const startH = layout().height;
    const isLeftDock = layout().dock === "left";

    const onMove = (moveEvent: PointerEvent) => {
      const dx = moveEvent.clientX - startX;
      const dy = moveEvent.clientY - startY;
      const nextW = isLeftDock ? startW + dx : startW - dx;
      const nextH = startH + dy;
      updateLayout({
        width: Math.round(Math.min(720, Math.max(320, nextW))),
        height: Math.round(Math.min(window.innerHeight - 72, Math.max(360, nextH))),
      });
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const panelStyle = () => {
    const l = layout();
    const zIndex = getFloatingSurfaceZIndex("screen-dive");
    if (l.collapsed) {
      return { "z-index": String(zIndex) };
    }
    if (l.dock === "left") {
      return {
        "z-index": String(zIndex),
        top: "44px",
        bottom: "12px",
        left: "12px",
        right: "auto",
        width: `${l.width}px`,
        height: "auto",
      };
    }
    if (l.dock === "right") {
      return {
        "z-index": String(zIndex),
        top: "44px",
        bottom: "12px",
        right: "12px",
        left: "auto",
        width: `${l.width}px`,
        height: "auto",
      };
    }
    if (l.x !== null && l.y !== null) {
      const clampedX = Math.max(8, Math.min(window.innerWidth - l.width - 8, l.x));
      const clampedY = Math.max(8, Math.min(window.innerHeight - 80, l.y));
      return {
        "z-index": String(zIndex),
        left: `${clampedX}px`,
        top: `${clampedY}px`,
        right: "auto",
        width: `${l.width}px`,
        height: `${l.height}px`,
      };
    }
    return {
      "z-index": String(zIndex),
      width: `${l.width}px`,
      height: `${l.height}px`,
    };
  };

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
  const activeMode = () => screenDiveState()?.mode ?? "observe";

  const recoveryState = () => {
    const state = screenDiveState();
    if (!state) {
      return {
        title: "Connecting to Screen Dive…",
        desc: "If this takes more than a few seconds, retry the bridge connection or open Studio.",
        ctaLabel: "Retry connection",
        onCta: () => void refreshScreenDiveState(),
      };
    }
    if (!state.installed) {
      return {
        title: "Screen Dive runtime not found",
        desc: "Install or bundle the Screen Dive companion runtime, then retry connecting.",
        ctaLabel: "Retry check",
        onCta: () => void refreshScreenDiveState(),
      };
    }
    if (state.standaloneConflict) {
      return {
        title: "Standalone Screen Dive is open",
        desc: "Use the open Studio window or close it to control Screen Dive directly from this panel.",
        ctaLabel: "Open Studio",
        onCta: () => void openScreenDiveStudio(),
      };
    }
    return null;
  };

  const submitPrompt = async () => {
    const prompt = input().trim();
    if (!prompt || screenDiveBusy()) return;
    wasNearBottom = true;
    setInput("");
    queueMicrotask(resizeTextarea);
    const ok = await sendScreenDivePrompt(prompt, includeScreenshot());
    if (!ok && !input().trim()) {
      setInput(prompt);
      queueMicrotask(resizeTextarea);
    }
  };

  const handleSubmit = (event: SubmitEvent) => {
    event.preventDefault();
    void submitPrompt();
  };

  return (
    <>
      <Show when={props.showLauncher}>
        <button
          ref={launcherRef}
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
        <Show
          when={!layout().collapsed}
          fallback={
            <aside
              class="screen-dive-collapsed-pill"
              style={panelStyle()}
              aria-label="Screen Dive minimized"
            >
              <button
                type="button"
                class="screen-dive-collapsed-expand"
                onClick={() => updateLayout({ collapsed: false })}
                title="Expand Screen Dive"
              >
                <img src={screenDiveLogo} alt="" width={20} height={20} class="screen-dive-logo-sm" aria-hidden="true" />
                <span class={`screen-dive-status-dot is-${statusTone()}`} aria-hidden="true" />
                <span class="screen-dive-collapsed-label">Screen Dive · {statusLabel()}</span>
              </button>
              <button
                type="button"
                class="screen-dive-collapsed-close"
                aria-label="Close Screen Dive"
                onClick={() => closeScreenDive()}
              >
                <X aria-hidden="true" />
              </button>
            </aside>
          }
        >
          <aside
            class={`screen-dive-panel is-mode-${activeMode()} is-dock-${layout().dock}`}
            style={panelStyle()}
            aria-label="Screen Dive"
          >
            <header
              class={`screen-dive-header${layout().dock === "float" ? " is-draggable" : ""}`}
              onPointerDown={startDrag}
            >
              <div class="screen-dive-brand">
                <Show when={layout().dock === "float"}>
                  <GripVertical class="screen-dive-grip" aria-hidden="true" />
                </Show>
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
                  class={`screen-dive-icon-btn${layout().dock === "left" ? " is-active" : ""}`}
                  title={layout().dock === "left" ? "Undock to floating" : "Dock to left"}
                  aria-label="Dock panel left"
                  onClick={() => updateLayout({ dock: layout().dock === "left" ? "float" : "left" })}
                >
                  <ArrowLeftToLine aria-hidden="true" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  type="button"
                  class={`screen-dive-icon-btn${layout().dock === "right" ? " is-active" : ""}`}
                  title={layout().dock === "right" ? "Undock to floating" : "Dock to right"}
                  aria-label="Dock panel right"
                  onClick={() => updateLayout({ dock: layout().dock === "right" ? "float" : "right" })}
                >
                  <ArrowRightToLine aria-hidden="true" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  type="button"
                  class="screen-dive-icon-btn"
                  title="Minimize to pill"
                  aria-label="Minimize Screen Dive"
                  onClick={() => updateLayout({ collapsed: true })}
                >
                  <Minimize2 aria-hidden="true" />
                </Button>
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
                      title={option.hint}
                      aria-pressed={screenDiveState()?.mode === option.id ? "true" : "false"}
                      onClick={() => requestModeChange(option.id)}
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
                    title="Reset Emergency Stop and resume Screen Dive"
                    onClick={() => void resetScreenDiveEmergencyStop()}
                  >
                    <RotateCcw aria-hidden="true" />
                    <span>Reset</span>
                  </button>
                </Show>
              </div>
            </div>

            <Show when={pendingMode()}>
              {(nextMode) => (
                <div class="screen-dive-banner screen-dive-guard-banner is-warn" role="alertdialog" aria-label="Confirm mode escalation">
                  <span>
                    <strong>Arm {nextMode() === "control" ? "Control" : "Automate"} mode?</strong>{" "}
                    {nextMode() === "control"
                      ? "Screen Dive will be allowed to click, type, and manage desktop windows."
                      : "Screen Dive will be allowed to execute multi-step desktop workflows."}
                  </span>
                  <div class="screen-dive-guard-actions">
                    <button
                      type="button"
                      class="screen-dive-inline-cta"
                      onClick={() => setPendingMode(null)}
                    >
                      <span>Cancel</span>
                    </button>
                    <button
                      type="button"
                      class="screen-dive-inline-cta is-confirm"
                      onClick={() => {
                        const target = nextMode();
                        setPendingMode(null);
                        void setScreenDiveMode(target);
                      }}
                    >
                      <span>Arm {nextMode() === "control" ? "Control" : "Automate"}</span>
                    </button>
                  </div>
                </div>
              )}
            </Show>

            <Show when={confirmClear()}>
              <div class="screen-dive-banner screen-dive-guard-banner is-error" role="alertdialog" aria-label="Confirm clear history">
                <span>
                  <strong>Clear history?</strong> This removes the current Screen Dive conversation.
                </span>
                <div class="screen-dive-guard-actions">
                  <button
                    type="button"
                    class="screen-dive-inline-cta"
                    onClick={() => setConfirmClear(false)}
                  >
                    <span>Cancel</span>
                  </button>
                  <button
                    type="button"
                    class="screen-dive-inline-cta is-confirm"
                    onClick={() => {
                      setConfirmClear(false);
                      void clearScreenDiveHistory();
                    }}
                  >
                    <span>Clear</span>
                  </button>
                </div>
              </div>
            </Show>

            <Show when={screenDiveState()?.emergencyStopped}>
              <div class="screen-dive-banner is-error screen-dive-stop-banner" role="alert">
                <div>
                  <strong>Emergency Stop active:</strong> actions, automation, and live voice control are paused. Reset resumes your selected mode.
                </div>
                <button
                  type="button"
                  class="screen-dive-inline-cta"
                  onClick={() => void resetScreenDiveEmergencyStop()}
                >
                  <RotateCcw aria-hidden="true" />
                  <span>Reset Stop</span>
                </button>
              </div>
            </Show>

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
                <div class="screen-dive-banner is-error screen-dive-stop-banner" role="alert">
                  <span>{err()}</span>
                  <button
                    type="button"
                    class="screen-dive-inline-cta"
                    onClick={() => void refreshScreenDiveState()}
                  >
                    <RefreshCw aria-hidden="true" />
                    <span>Retry</span>
                  </button>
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

            <div class="screen-dive-feed-wrap">
              <div class="screen-dive-feed" ref={feedRef} onScroll={handleFeedScroll}>
                <Show
                  when={screenDiveMessages().length > 0}
                  fallback={
                    <div class="screen-dive-empty">
                      <img src={screenDiveLogo} alt="" width={36} height={36} class="screen-dive-empty-logo" aria-hidden="true" />
                      <Show
                        when={recoveryState()}
                        fallback={
                          <>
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
                          </>
                        }
                      >
                        {(rec) => (
                          <>
                            <p class="screen-dive-empty-title">{rec().title}</p>
                            <p class="screen-dive-empty-desc">{rec().desc}</p>
                            <button
                              type="button"
                              class="screen-dive-studio-cta"
                              onClick={rec().onCta}
                            >
                              <RefreshCw aria-hidden="true" />
                              <span>{rec().ctaLabel}</span>
                            </button>
                          </>
                        )}
                      </Show>
                    </div>
                  }
                >
                  <For each={screenDiveMessages()}>
                    {(entry) => (
                      <div class={`screen-dive-message is-${entry.role}`}>
                        <div class="screen-dive-bubble">
                          <Show
                            when={entry.role !== "user"}
                            fallback={<div>{entry.text}</div>}
                          >
                            <div class="screen-dive-markdown">
                              <MarkdownMessageText
                                body={entry.text}
                                agents={[]}
                                onSelectAgent={() => {}}
                                onOpenLink={(url) => {
                                  if (/^https?:\/\//i.test(url)) window.open(url, "_blank", "noopener,noreferrer");
                                }}
                              />
                            </div>
                          </Show>
                          <div class="screen-dive-meta-row">
                            <span class={`screen-dive-meta-badge is-mode-${entry.mode}`}>{entry.mode}</span>
                            <Show when={entry.role === "assistant" && screenDiveState()?.ocrAvailable}>
                              <span class="screen-dive-meta-badge is-ocr">OCR</span>
                            </Show>
                            <Show when={entry.provider || entry.model}>
                              <span class="screen-dive-meta">
                                {[entry.provider, entry.model].filter(Boolean).join(" · ")}
                              </span>
                            </Show>
                          </div>
                        </div>
                      </div>
                    )}
                  </For>
                </Show>
              </div>
              <Show when={showJumpLatest()}>
                <button type="button" class="screen-dive-jump-latest" onClick={jumpToLatest}>
                  <ArrowDown aria-hidden="true" />
                  <span>Jump to latest</span>
                </button>
              </Show>
            </div>

            <div class="screen-dive-composer-wrap">
              <div class="screen-dive-composer-status">
                <button
                  type="button"
                  class={`screen-dive-attach-chip${includeScreenshot() ? " is-active" : ""}`}
                  aria-pressed={includeScreenshot() ? "true" : "false"}
                  title="Toggle attaching a live screenshot with your prompt"
                  onClick={() => setIncludeScreenshot((prev) => !prev)}
                >
                  <Image aria-hidden="true" />
                  <span>{includeScreenshot() ? "Screenshot attached" : "Text only"}</span>
                </button>
                <Show when={!screenDiveState()?.emergencyStopped && activeMode() !== "observe"}>
                  <span class={`screen-dive-armed-chip is-mode-${activeMode()}`}>
                    {activeMode() === "control" ? "Control armed" : "Automate armed"}
                  </span>
                </Show>
              </div>
              <form class="screen-dive-composer" onSubmit={(e) => handleSubmit(e)}>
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
                <textarea
                  ref={textareaRef}
                  rows={1}
                  class="screen-dive-input screen-dive-textarea"
                  placeholder={
                    screenDiveState()?.voiceActive
                      ? screenDiveState()?.voiceStatus || "Listening continuously…"
                      : "Tell Screen Dive what to do… (Enter to send, Shift+Enter newline)"
                  }
                  value={input()}
                  onInput={(e) => {
                    setInput(e.currentTarget.value);
                    resizeTextarea();
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      void submitPrompt();
                    }
                  }}
                />
                <Show when={screenDiveMessages().length > 0}>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    type="button"
                    class="screen-dive-icon-btn"
                    title="Clear history"
                    aria-label="Clear Screen Dive history"
                    onClick={() => setConfirmClear(true)}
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
            </div>

            <div
              class={`screen-dive-resize-handle is-dock-${layout().dock}`}
              role="separator"
              aria-label="Resize Screen Dive panel"
              onPointerDown={startResize}
            />
          </aside>
        </Show>
      </Show>
    </>
  );
}
