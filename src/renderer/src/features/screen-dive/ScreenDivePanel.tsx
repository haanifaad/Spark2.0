import type { ScreenDiveMode, ScreenDiveStartupStage } from "@spark/contracts/ipc";
import {
  Activity,
  ArrowDown,
  ArrowLeftToLine,
  ArrowRightToLine,
  Button,
  NativeSelect,
  Textarea,
  ExternalLink,
  Eye,
  GripVertical,
  Image,
  Layers,
  Mic,
  MicOff,
  Minimize2,
  Monitor,
  OctagonX,
  Pause,
  Play,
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
  captureScreenDivePreview,
  clearScreenDiveHistory,
  closeScreenDive,
  ensureScreenDiveStarted,
  openScreenDiveStudio,
  pauseScreenDiveAssistant,
  refreshScreenDiveDiagnostics,
  refreshScreenDiveMonitors,
  refreshScreenDiveState,
  resetScreenDiveEmergencyStop,
  restartScreenDive,
  resumeScreenDiveAssistant,
  screenDiveBusy,
  screenDiveDiagnostics,
  screenDiveLocalError,
  screenDiveMessages,
  screenDiveMonitors,
  screenDiveOpen,
  screenDivePreview,
  screenDivePreviewError,
  screenDivePreviewLoading,
  screenDiveProviderTest,
  screenDiveRestarting,
  screenDiveState,
  screenDiveTestingProvider,
  screenDiveVoiceNotice,
  selectScreenDiveMonitor,
  sendScreenDivePrompt,
  setScreenDiveHud,
  setScreenDiveMode,
  setScreenDiveOverlay,
  setScreenDiveVoice,
  stopScreenDiveAssistant,
  testScreenDiveProvider,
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
  const [showPreview, setShowPreview] = createSignal(false);
  const [autoPreview, setAutoPreview] = createSignal(false);
  const [showDiagnostics, setShowDiagnostics] = createSignal(false);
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

  // Load monitors and capture first live preview when preview drawer opens; bounded auto-refresh cadence.
  createEffect(
    () => ({
      open: screenDiveOpen(),
      preview: showPreview(),
      auto: autoPreview(),
      running: Boolean(screenDiveState()?.running),
    }),
    ({ open, preview, auto, running }) => {
      if (!open || !preview) return;
      if (running) {
        void refreshScreenDiveMonitors();
        void captureScreenDivePreview();
      }
      if (!auto || !running) return;
      const timer = window.setInterval(() => {
        if (document.visibilityState === "visible" && !screenDivePreviewLoading()) {
          void captureScreenDivePreview();
        }
      }, 2500);
      onCleanup(() => window.clearInterval(timer));
    },
  );

  // Refresh diagnostics when diagnostics drawer is opened.
  createEffect(
    () => ({ open: screenDiveOpen(), diag: showDiagnostics() }),
    ({ open, diag }) => {
      if (open && diag) {
        void refreshScreenDiveDiagnostics();
      }
    },
  );

  const stageLabel = (stage: ScreenDiveStartupStage | undefined): string => {
    switch (stage) {
      case "resolving_runtime":
        return "Resolving runtime…";
      case "validating_configuration":
        return "Validating config…";
      case "spawning_child":
        return "Spawning runtime…";
      case "initializing_engine":
        return "Initializing engine…";
      case "connecting_bridge":
        return "Connecting bridge…";
      case "validating_provider":
        return "Validating provider…";
      case "stopping":
        return "Stopping…";
      case "failed":
        return "Failed";
      case "ready":
        return "Ready";
      default:
        return "Standby";
    }
  };

  const statusTone = () => {
    const state = screenDiveState();
    if (!state) return "idle";
    if (state.emergencyStopped || state.startupStage === "failed") return "danger";
    if (state.running) return state.assistantPaused ? "warn" : "online";
    if (state.starting || screenDiveRestarting() || state.startupStage === "stopping") return "starting";
    if (state.standaloneConflict) return "warn";
    return "idle";
  };

  const statusLabel = () => {
    const state = screenDiveState();
    if (!state) return "Connecting…";
    if (!state.installed) return "Not found";
    if (state.emergencyStopped) return "EMERGENCY STOP";
    if (screenDiveRestarting()) return "Restarting…";
    if (state.startupStage === "stopping") return "Stopping…";
    if (state.starting) return stageLabel(state.startupStage);
    if (state.running) {
      if (state.assistantPaused) return "Paused";
      if (state.assistantRunning) return "Acting…";
      if (state.voiceActive) return state.voiceSpeaking ? "Hearing you…" : "Listening";
      return "Ready";
    }
    if (state.standaloneConflict) return "Standalone open";
    if (state.startupStage === "failed") return "Failed";
    return "Standby";
  };

  const providerBadge = () => {
    const test = screenDiveProviderTest();
    if (screenDiveTestingProvider()) return { tone: "idle", label: "Testing…" };
    if (test) {
      if (test.ok) {
        const ms = test.latencyMs !== undefined ? ` · ${test.latencyMs}ms` : "";
        return {
          tone: "ok",
          label: `${test.visionStatus === "verified" ? "Vision verified" : "Vision configured"}${ms}`,
        };
      }
      return {
        tone: test.errorCode === "VISION_UNAVAILABLE" ? "warn" : "error",
        label: test.errorCode === "VISION_UNAVAILABLE" ? "Text-only" : test.errorCode ?? "Provider error",
      };
    }
    const ai = screenDiveState()?.settings.ai;
    if (!ai) return { tone: "idle", label: "Unknown" };
    if (!ai.supportsVision) return { tone: "warn", label: "Text-only" };
    return { tone: "idle", label: "Untested" };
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
        <Button variant="ghost"
          ref={launcherRef}
          type="button"
          class={`screen-dive-floating-trigger${screenDiveOpen() ? " is-active" : ""}`}
          aria-label="Screen Dive"
          title="Screen Dive (User-only Computer Use)"
          aria-pressed={screenDiveOpen() ? "true" : "false"}
          onClick={() => toggleScreenDive()}
        >
          <img src={screenDiveLogo} alt="" width={22} height={22} aria-hidden="true" />
        </Button>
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
              <Button variant="ghost"
                type="button"
                class="screen-dive-collapsed-expand"
                onClick={() => updateLayout({ collapsed: false })}
                title="Expand Screen Dive"
              >
                <img src={screenDiveLogo} alt="" width={20} height={20} class="screen-dive-logo-sm" aria-hidden="true" />
                <span class={`screen-dive-status-dot is-${statusTone()}`} aria-hidden="true" />
                <span class="screen-dive-collapsed-label">Screen Dive · {statusLabel()}</span>
              </Button>
              <Button variant="ghost"
                type="button"
                class="screen-dive-collapsed-close"
                aria-label="Close Screen Dive"
                onClick={() => closeScreenDive()}
              >
                <X aria-hidden="true" />
              </Button>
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
                  title="Restart Screen Dive runtime"
                  aria-label="Restart Screen Dive runtime"
                  disabled={screenDiveRestarting() || !screenDiveState()?.installed}
                  onClick={() => void restartScreenDive()}
                >
                  <RefreshCw aria-hidden="true" />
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
                    <Button variant="ghost"
                      type="button"
                      class={`screen-dive-mode-btn is-${option.id}${screenDiveState()?.mode === option.id ? " is-active" : ""}`}
                      title={option.hint}
                      aria-pressed={screenDiveState()?.mode === option.id ? "true" : "false"}
                      onClick={() => requestModeChange(option.id)}
                    >
                      {option.label}
                    </Button>
                  )}
                </For>
              </div>

              <div class="screen-dive-quick-actions">
                <Show when={screenDiveState()?.assistantRunning}>
                  <Show
                    when={screenDiveState()?.assistantPaused}
                    fallback={
                      <Button variant="ghost"
                        type="button"
                        class="screen-dive-pill-btn is-amber"
                        title="Pause assistant at next safe step"
                        disabled={screenDiveBusy()}
                        onClick={() => void pauseScreenDiveAssistant()}
                      >
                        <Pause aria-hidden="true" />
                        <span>Pause</span>
                      </Button>
                    }
                  >
                    <Button variant="ghost"
                      type="button"
                      class="screen-dive-pill-btn is-mint"
                      title="Resume paused assistant task"
                      disabled={screenDiveBusy()}
                      onClick={() => void resumeScreenDiveAssistant()}
                    >
                      <Play aria-hidden="true" />
                      <span>Resume</span>
                    </Button>
                  </Show>
                </Show>
                <Button variant="ghost"
                  type="button"
                  class={`screen-dive-pill-btn${screenDiveState()?.overlayVisible ? " is-active" : ""}`}
                  title="Toggle desktop overlay"
                  aria-pressed={screenDiveState()?.overlayVisible ? "true" : "false"}
                  onClick={() => void setScreenDiveOverlay(!screenDiveState()?.overlayVisible)}
                >
                  <Eye aria-hidden="true" />
                  <span>Overlay</span>
                </Button>
                <Button variant="ghost"
                  type="button"
                  class={`screen-dive-pill-btn${screenDiveState()?.hudVisible ? " is-active" : ""}`}
                  title="Toggle floating HUD pill"
                  aria-pressed={screenDiveState()?.hudVisible ? "true" : "false"}
                  onClick={() => void setScreenDiveHud(!screenDiveState()?.hudVisible)}
                >
                  <Layers aria-hidden="true" />
                  <span>HUD</span>
                </Button>
                <Show
                  when={screenDiveState()?.emergencyStopped}
                  fallback={
                    <Button variant="ghost"
                      type="button"
                      class="screen-dive-pill-btn is-danger"
                      title="Emergency Stop (Ctrl+Alt+Shift+Esc)"
                      onClick={() => void triggerScreenDiveEmergencyStop()}
                    >
                      <OctagonX aria-hidden="true" />
                      <span>Stop</span>
                    </Button>
                  }
                >
                  <Button variant="ghost"
                    type="button"
                    class="screen-dive-pill-btn is-mint"
                    title="Reset Emergency Stop and resume Screen Dive"
                    onClick={() => void resetScreenDiveEmergencyStop()}
                  >
                    <RotateCcw aria-hidden="true" />
                    <span>Reset</span>
                  </Button>
                </Show>
              </div>
            </div>

            <div class="screen-dive-drawer-bar">
              <Button variant="ghost"
                type="button"
                class={`screen-dive-drawer-toggle${showPreview() ? " is-active" : ""}`}
                aria-expanded={showPreview() ? "true" : "false"}
                onClick={() => setShowPreview((v) => !v)}
              >
                <Monitor aria-hidden="true" />
                <span>Preview</span>
              </Button>
              <Button variant="ghost"
                type="button"
                class={`screen-dive-drawer-toggle${showDiagnostics() ? " is-active" : ""}`}
                aria-expanded={showDiagnostics() ? "true" : "false"}
                onClick={() => setShowDiagnostics((v) => !v)}
              >
                <Activity aria-hidden="true" />
                <span>Diagnostics</span>
              </Button>
              <Button variant="ghost"
                type="button"
                class="screen-dive-drawer-toggle"
                disabled={screenDiveTestingProvider()}
                title="Validate provider reachability, model availability, and vision capability (sends no screenshot)"
                onClick={() => void testScreenDiveProvider()}
              >
                <RefreshCw aria-hidden="true" />
                <span>{screenDiveTestingProvider() ? "Testing…" : "Test Connection"}</span>
              </Button>
              <span class={`screen-dive-health-pill is-${providerBadge().tone}`} title={screenDiveProviderTest()?.error ?? ""}>
                {providerBadge().label}
              </span>
            </div>

            <Show when={showPreview()}>
              <div class="screen-dive-preview-card">
                <div class="screen-dive-preview-controls">
                  <NativeSelect
                    class="screen-dive-monitor-select"
                    aria-label="Target monitor"
                    disabled={!screenDiveState()?.running || screenDiveState()?.assistantRunning}
                    value={String(screenDiveState()?.activeMonitorIndex ?? 0)}
                    onChange={(e) => {
                      const nextIdx = Number.parseInt(e.currentTarget.value, 10);
                      if (Number.isInteger(nextIdx)) void selectScreenDiveMonitor(nextIdx);
                    }}
                  >
                    <Show
                      when={screenDiveMonitors().length > 0}
                      fallback={<option value={String(screenDiveState()?.activeMonitorIndex ?? 0)}>Monitor #{screenDiveState()?.activeMonitorIndex ?? 0}</option>}
                    >
                      <For each={screenDiveMonitors()}>
                        {(mon) => (
                          <option value={String(mon.index)}>
                            #{mon.index} · {mon.deviceName} · {mon.bounds.width}×{mon.bounds.height}
                            {mon.primary ? " (Primary)" : ""} · {Math.round(mon.dpiScale * 100)}%
                          </option>
                        )}
                      </For>
                    </Show>
                  </NativeSelect>
                  <Button variant="ghost"
                    type="button"
                    class="screen-dive-drawer-toggle"
                    disabled={screenDivePreviewLoading() || !screenDiveState()?.running}
                    onClick={() => {
                      void refreshScreenDiveMonitors();
                      void captureScreenDivePreview();
                    }}
                  >
                    <RefreshCw aria-hidden="true" />
                    <span>{screenDivePreviewLoading() ? "Capturing…" : "Refresh"}</span>
                  </Button>
                  <Button variant="ghost"
                    type="button"
                    class={`screen-dive-drawer-toggle${autoPreview() ? " is-active" : ""}`}
                    aria-pressed={autoPreview() ? "true" : "false"}
                    disabled={!screenDiveState()?.running}
                    onClick={() => setAutoPreview((v) => !v)}
                  >
                    <span>Auto</span>
                  </Button>
                </div>
                <div class="screen-dive-preview-frame">
                  <Show
                    when={screenDivePreview()?.dataUrl}
                    fallback={
                      <div class="screen-dive-preview-placeholder">
                        <Show
                          when={screenDiveState()?.running}
                          fallback={
                            <>
                              <div>Runtime is not running. Start Screen Dive to view live screen capture.</div>
                              <Button variant="ghost"
                                type="button"
                                class="screen-dive-inline-cta"
                                style={{ "margin-top": "6px" }}
                                onClick={() => void ensureScreenDiveStarted()}
                              >
                                <Play aria-hidden="true" />
                                <span>Start Screen Dive</span>
                              </Button>
                            </>
                          }
                        >
                          {screenDivePreviewError() ?? (screenDivePreviewLoading() ? "Capturing live screen…" : "Click Refresh to capture your selected monitor.")}
                        </Show>
                      </div>
                    }
                  >
                    {(src) => (
                      <>
                        <img
                          src={src()}
                          alt={`Live preview of monitor ${screenDivePreview()?.monitorIndex ?? 0}`}
                          class={`screen-dive-preview-img${screenDivePreview()?.stale ? " is-stale" : ""}`}
                        />
                        <Show when={screenDivePreview()?.stale}>
                          <span class="screen-dive-preview-stale-badge">Stale frame</span>
                        </Show>
                      </>
                    )}
                  </Show>
                </div>
                <div class="screen-dive-preview-meta">
                  <span>
                    {screenDivePreview()
                      ? `${screenDivePreview()!.width}×${screenDivePreview()!.height} · ${Math.round(screenDivePreview()!.byteSize / 1024)} KB`
                      : "No frame captured"}
                  </span>
                  <span>
                    {screenDivePreviewError()
                      ? screenDivePreviewError()
                      : screenDivePreview()
                        ? new Date(screenDivePreview()!.timestamp).toLocaleTimeString()
                        : ""}
                  </span>
                </div>
              </div>
            </Show>

            <Show when={showDiagnostics()}>
              <div class="screen-dive-diagnostics-card">
                <div class="screen-dive-diag-grid">
                  <span>Stage</span>
                  <strong>{screenDiveDiagnostics()?.startupStage ?? screenDiveState()?.startupStage ?? "idle"}</strong>
                  <span>Runtime</span>
                  <strong>{screenDiveDiagnostics()?.runtimeState ?? (screenDiveState()?.running ? "ready" : "stopped")}</strong>
                  <span>Native engine</span>
                  <strong>{screenDiveDiagnostics()?.engineStatus ?? screenDiveState()?.engineStatus ?? "stopped"}</strong>
                  <span>Bridge</span>
                  <strong>{screenDiveDiagnostics()?.bridgeConnected ? "Connected" : "Disconnected"}</strong>
                  <span>Protocol</span>
                  <strong>{screenDiveDiagnostics()?.protocolVersion ?? "—"}</strong>
                  <span>Instance ID</span>
                  <strong>{screenDiveDiagnostics()?.instanceId ? `${screenDiveDiagnostics()!.instanceId!.slice(0, 12)}…` : "—"}</strong>
                  <span>Provider</span>
                  <strong>
                    {screenDiveDiagnostics()?.provider ?? screenDiveState()?.settings.ai.provider} ·{" "}
                    {screenDiveDiagnostics()?.model ?? screenDiveState()?.settings.ai.model}
                  </strong>
                  <span>Monitor</span>
                  <strong>
                    #{screenDiveDiagnostics()?.selectedMonitorIndex ?? screenDiveState()?.activeMonitorIndex ?? 0} ({screenDiveDiagnostics()?.monitorCount ?? screenDiveState()?.monitorCount ?? 0} total)
                  </strong>
                  <span>Last error</span>
                  <strong>{screenDiveDiagnostics()?.lastError?.code ?? "None"}</strong>
                  <Show when={screenDiveDiagnostics()?.startupDurationMs != null}>
                    <span>Startup time</span>
                    <strong>{screenDiveDiagnostics()?.startupDurationMs} ms</strong>
                  </Show>
                </div>
                <Show when={screenDiveProviderTest()?.error}>
                  {(pErr) => <div class="sd-note-error">{pErr()}</div>}
                </Show>
                <Show when={(screenDiveDiagnostics()?.recentLogs.length ?? 0) > 0}>
                  <div class="screen-dive-diag-logs">
                    {screenDiveDiagnostics()!.recentLogs.slice(-10).join("\n")}
                  </div>
                </Show>
              </div>
            </Show>

            <Show when={pendingMode()}>
              {(nextMode) => (
                <div class="screen-dive-banner screen-dive-guard-banner is-warn" role="alert" aria-label="Confirm mode escalation">
                  <span>
                    <strong>Arm {nextMode() === "control" ? "Control" : "Automate"} mode?</strong>{" "}
                    {nextMode() === "control"
                      ? "Screen Dive will be allowed to click, type, and manage desktop windows."
                      : "Screen Dive will be allowed to execute multi-step desktop workflows."}
                  </span>
                  <div class="screen-dive-guard-actions">
                    <Button variant="ghost"
                      type="button"
                      class="screen-dive-inline-cta"
                      onClick={() => setPendingMode(null)}
                    >
                      <span>Cancel</span>
                    </Button>
                    <Button variant="ghost"
                      type="button"
                      class="screen-dive-inline-cta is-confirm"
                      onClick={() => {
                        const target = nextMode();
                        setPendingMode(null);
                        void setScreenDiveMode(target);
                      }}
                    >
                      <span>Arm {nextMode() === "control" ? "Control" : "Automate"}</span>
                    </Button>
                  </div>
                </div>
              )}
            </Show>

            <Show when={confirmClear()}>
              <div class="screen-dive-banner screen-dive-guard-banner is-error" role="alert" aria-label="Confirm clear history">
                <span>
                  <strong>Clear history?</strong> This removes the current Screen Dive conversation.
                </span>
                <div class="screen-dive-guard-actions">
                  <Button variant="ghost"
                    type="button"
                    class="screen-dive-inline-cta"
                    onClick={() => setConfirmClear(false)}
                  >
                    <span>Cancel</span>
                  </Button>
                  <Button variant="ghost"
                    type="button"
                    class="screen-dive-inline-cta is-confirm"
                    onClick={() => {
                      setConfirmClear(false);
                      void clearScreenDiveHistory();
                    }}
                  >
                    <span>Clear</span>
                  </Button>
                </div>
              </div>
            </Show>

            <Show when={screenDiveState()?.emergencyStopped}>
              <div class="screen-dive-banner is-error screen-dive-stop-banner" role="alert">
                <div>
                  <strong>Emergency Stop active:</strong> actions, automation, and live voice control are paused. Reset resumes your selected mode.
                </div>
                <Button variant="ghost"
                  type="button"
                  class="screen-dive-inline-cta"
                  onClick={() => void resetScreenDiveEmergencyStop()}
                >
                  <RotateCcw aria-hidden="true" />
                  <span>Reset Stop</span>
                </Button>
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

            <Show when={screenDiveState()?.settings.ai && !screenDiveState()?.settings.ai.supportsVision}>
              <div class="screen-dive-banner is-warn" role="status">
                <span>
                  <strong>Text-only model active ({screenDiveState()?.settings.ai.provider}: {screenDiveState()?.settings.ai.model}):</strong>{" "}
                  Screenshots are disabled. Switch to a vision-capable model in Settings → Screen Dive for visual screen understanding.
                </span>
              </div>
            </Show>

            <Show when={activeError()}>
              {(err) => (
                <div class="screen-dive-banner is-error screen-dive-stop-banner" role="alert">
                  <span>{err()}</span>
                  <Button variant="ghost"
                    type="button"
                    class="screen-dive-inline-cta"
                    onClick={() => void refreshScreenDiveState()}
                  >
                    <RefreshCw aria-hidden="true" />
                    <span>Retry</span>
                  </Button>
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
                            <Button variant="ghost"
                              type="button"
                              class="screen-dive-studio-cta"
                              onClick={() => void openScreenDiveStudio()}
                            >
                              <ExternalLink aria-hidden="true" />
                              <span>Open Full Screen Dive Studio</span>
                            </Button>
                          </>
                        }
                      >
                        {(rec) => (
                          <>
                            <p class="screen-dive-empty-title">{rec().title}</p>
                            <p class="screen-dive-empty-desc">{rec().desc}</p>
                            <Button variant="ghost"
                              type="button"
                              class="screen-dive-studio-cta"
                              onClick={rec().onCta}
                            >
                              <RefreshCw aria-hidden="true" />
                              <span>{rec().ctaLabel}</span>
                            </Button>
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
                <Button variant="ghost" type="button" class="screen-dive-jump-latest" onClick={jumpToLatest}>
                  <ArrowDown aria-hidden="true" />
                  <span>Jump to latest</span>
                </Button>
              </Show>
            </div>

            <div class="screen-dive-composer-wrap">
              <div class="screen-dive-composer-status">
                <Button variant="ghost"
                  type="button"
                  class={`screen-dive-attach-chip${includeScreenshot() ? " is-active" : ""}`}
                  aria-pressed={includeScreenshot() ? "true" : "false"}
                  title="Toggle attaching a live screenshot with your prompt"
                  onClick={() => setIncludeScreenshot((prev) => !prev)}
                >
                  <Image aria-hidden="true" />
                  <span>{includeScreenshot() ? "Screenshot attached" : "Text only"}</span>
                </Button>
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
                <Textarea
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
