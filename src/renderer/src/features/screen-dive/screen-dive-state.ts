import type {
  ScreenDiveDiagnostics,
  ScreenDiveMessage,
  ScreenDiveMode,
  ScreenDiveMonitorInfo,
  ScreenDivePreviewFrame,
  ScreenDiveProviderTestResult,
  ScreenDiveSettingsPatch,
  ScreenDiveState,
  ScreenDiveVoiceEvent,
} from "@spark/contracts/ipc";
import { createSignal } from "solid-js";
import { screenDivePort } from "./screen-dive-port";

const [screenDiveOpen, setScreenDiveOpen] = createSignal(false);
const [screenDiveState, setScreenDiveState] = createSignal<ScreenDiveState | null>(null);
const [screenDiveMessages, setScreenDiveMessages] = createSignal<ScreenDiveMessage[]>([]);
const [screenDiveBusy, setScreenDiveBusy] = createSignal(false);
const [screenDiveLocalError, setScreenDiveLocalError] = createSignal<string | null>(null);
const [screenDiveVoiceNotice, setScreenDiveVoiceNotice] = createSignal<string | null>(null);
const [screenDivePreview, setScreenDivePreview] = createSignal<ScreenDivePreviewFrame | null>(null);
const [screenDivePreviewLoading, setScreenDivePreviewLoading] = createSignal(false);
const [screenDivePreviewError, setScreenDivePreviewError] = createSignal<string | null>(null);
const [screenDiveMonitors, setScreenDiveMonitors] = createSignal<ScreenDiveMonitorInfo[]>([]);
const [screenDiveProviderTest, setScreenDiveProviderTest] = createSignal<ScreenDiveProviderTestResult | null>(null);
const [screenDiveTestingProvider, setScreenDiveTestingProvider] = createSignal(false);
const [screenDiveDiagnostics, setScreenDiveDiagnostics] = createSignal<ScreenDiveDiagnostics | null>(null);
const [screenDiveRestarting, setScreenDiveRestarting] = createSignal(false);

let initialized = false;
let unsubscribe: (() => void) | null = null;
let refreshGeneration = 0;
let previewGeneration = 0;
let lastInstanceId: string | null = null;

function upsertMessage(next: ScreenDiveMessage): void {
  setScreenDiveMessages((prev) => {
    const idx = prev.findIndex((m) => m.id === next.id);
    if (idx >= 0) {
      const copy = prev.slice();
      copy[idx] = next;
      return copy;
    }
    return [...prev, next].slice(-100);
  });
}

function handleVoiceEvent(event: ScreenDiveVoiceEvent): void {
  if (event.type === "error" && event.text) {
    setScreenDiveVoiceNotice(event.text);
  } else if (event.type === "status" && event.text) {
    setScreenDiveVoiceNotice(null);
  } else if (event.type === "heard" && event.text) {
    setScreenDiveVoiceNotice(`Heard: "${event.text}"`);
  }
}

function applyState(next: ScreenDiveState): void {
  const nextInstance = next.instanceId ?? null;
  if (lastInstanceId !== null && nextInstance !== lastInstanceId) {
    // Child instance changed (restart or respawn) — clear stale preview and provider test results.
    setScreenDivePreview(null);
    setScreenDivePreviewError(null);
    setScreenDiveProviderTest(null);
  }
  lastInstanceId = nextInstance;
  setScreenDiveState(next);
}

export function ensureScreenDiveSynced(): void {
  if (initialized) return;
  const api = screenDivePort()?.screenDive;
  if (!api) {
    setScreenDiveLocalError("Screen Dive bridge is unavailable in this build. Rebuild and restart SPARK.");
    return;
  }
  initialized = true;
  unsubscribe = api.onEvent((ev) => {
    if (ev.type === "state") {
      applyState(ev.state);
    } else if (ev.type === "message") {
      upsertMessage(ev.message);
    } else if (ev.type === "voice") {
      handleVoiceEvent(ev.event);
    } else if (ev.type === "emergency-stop") {
      setScreenDiveLocalError(`Emergency Stop triggered (${ev.source}).`);
    }
  });
  void refreshScreenDiveState();
}

export async function refreshScreenDiveState(): Promise<ScreenDiveState | null> {
  const gen = ++refreshGeneration;
  try {
    const api = screenDivePort()?.screenDive;
    if (!api) {
      setScreenDiveLocalError("Screen Dive bridge is unavailable in this build. Rebuild and restart SPARK.");
      return null;
    }
    const [state, history, diagnostics] = await Promise.all([
      api.getState(),
      api.getHistory(),
      api.getDiagnostics().catch(() => null),
    ]);
    if (gen !== refreshGeneration) return null;
    applyState(state);
    if (diagnostics) setScreenDiveDiagnostics(diagnostics);
    if (state.installed && !state.error) {
      setScreenDiveLocalError(null);
    }
    if (!screenDiveBusy()) {
      setScreenDiveMessages(history);
    }
    return state;
  } catch (err) {
    if (gen === refreshGeneration) {
      setScreenDiveLocalError(err instanceof Error ? err.message : "Could not connect to Screen Dive.");
    }
    return null;
  }
}

export async function refreshScreenDiveDiagnostics(): Promise<ScreenDiveDiagnostics | null> {
  try {
    const api = screenDivePort()?.screenDive;
    if (!api) return null;
    const diag = await api.getDiagnostics();
    setScreenDiveDiagnostics(diag);
    return diag;
  } catch {
    return null;
  }
}

export async function refreshScreenDiveMonitors(): Promise<ScreenDiveMonitorInfo[]> {
  try {
    const api = screenDivePort()?.screenDive;
    if (!api) return [];
    const list = await api.getMonitors();
    setScreenDiveMonitors(list);
    return list;
  } catch (err) {
    setScreenDiveLocalError(err instanceof Error ? err.message : "Could not enumerate monitors.");
    return [];
  }
}

export async function selectScreenDiveMonitor(monitorIndex: number): Promise<void> {
  setScreenDiveLocalError(null);
  try {
    const api = screenDivePort()?.screenDive;
    if (!api) return;
    const next = await api.selectMonitor(monitorIndex);
    applyState(next);
    setScreenDivePreview(null);
    setScreenDivePreviewError(null);
    void captureScreenDivePreview(monitorIndex);
  } catch (err) {
    setScreenDiveLocalError(err instanceof Error ? err.message : "Could not switch monitor.");
  }
}

export async function captureScreenDivePreview(monitorIndex?: number): Promise<ScreenDivePreviewFrame | null> {
  const api = screenDivePort()?.screenDive;
  if (!api) return null;
  const gen = ++previewGeneration;
  setScreenDivePreviewLoading(true);
  try {
    const frame = await api.capturePreview({
      ...(monitorIndex !== undefined ? { monitorIndex } : {}),
      maxWidth: 720,
    });
    if (gen !== previewGeneration) return null;
    if (frame.ok && frame.dataUrl) {
      setScreenDivePreview(frame);
      setScreenDivePreviewError(null);
    } else {
      setScreenDivePreviewError(frame.error ?? "Screen capture unavailable.");
      // Mark last frame stale explicitly so it is never presented as live.
      setScreenDivePreview((prev) => (prev && prev.dataUrl ? { ...prev, stale: true } : null));
    }
    return frame;
  } catch (err) {
    if (gen === previewGeneration) {
      setScreenDivePreviewError(err instanceof Error ? err.message : "Preview capture failed.");
      setScreenDivePreview((prev) => (prev && prev.dataUrl ? { ...prev, stale: true } : null));
    }
    return null;
  } finally {
    if (gen === previewGeneration) {
      setScreenDivePreviewLoading(false);
    }
  }
}

export async function testScreenDiveProvider(): Promise<ScreenDiveProviderTestResult | null> {
  const api = screenDivePort()?.screenDive;
  if (!api || screenDiveTestingProvider()) return null;
  setScreenDiveTestingProvider(true);
  setScreenDiveLocalError(null);
  try {
    const result = await api.testProvider();
    setScreenDiveProviderTest(result);
    void refreshScreenDiveDiagnostics();
    return result;
  } catch (err) {
    setScreenDiveLocalError(err instanceof Error ? err.message : "Provider connection test failed.");
    return null;
  } finally {
    setScreenDiveTestingProvider(false);
  }
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

async function runAction(action: () => Promise<ScreenDiveState>): Promise<void> {
  setScreenDiveLocalError(null);
  setScreenDiveBusy(true);
  try {
    const state = await action();
    applyState(state);
  } catch (err) {
    setScreenDiveLocalError(errorMessage(err));
  } finally {
    setScreenDiveBusy(false);
  }
}

export function openScreenDive(): void {
  ensureScreenDiveSynced();
  setScreenDiveOpen(true);
  void refreshScreenDiveState();
}

export function closeScreenDive(): void {
  setScreenDiveOpen(false);
}

export function toggleScreenDive(): void {
  if (screenDiveOpen()) {
    closeScreenDive();
  } else {
    openScreenDive();
  }
}

export async function ensureScreenDiveStarted(): Promise<void> {
  ensureScreenDiveSynced();
  await runAction(() => screenDivePort().screenDive.ensureStarted());
  void refreshScreenDiveMonitors();
  void refreshScreenDiveDiagnostics();
}

export async function restartScreenDive(): Promise<void> {
  ensureScreenDiveSynced();
  if (screenDiveRestarting()) return;
  setScreenDiveRestarting(true);
  setScreenDiveLocalError(null);
  setScreenDivePreview(null);
  setScreenDivePreviewError(null);
  setScreenDiveProviderTest(null);
  try {
    const state = await screenDivePort().screenDive.restart();
    applyState(state);
    void refreshScreenDiveMonitors();
    void refreshScreenDiveDiagnostics();
  } catch (err) {
    setScreenDiveLocalError(errorMessage(err));
    void refreshScreenDiveDiagnostics();
  } finally {
    setScreenDiveRestarting(false);
  }
}

export async function openScreenDiveStudio(): Promise<void> {
  ensureScreenDiveSynced();
  await runAction(() => screenDivePort().screenDive.openStudio());
}

export async function setScreenDiveMode(mode: ScreenDiveMode): Promise<void> {
  await runAction(() => screenDivePort().screenDive.setMode(mode));
}

export async function setScreenDiveOverlay(visible: boolean): Promise<void> {
  await runAction(() => screenDivePort().screenDive.setOverlayVisible(visible));
}

export async function setScreenDiveHud(visible: boolean): Promise<void> {
  await runAction(() => screenDivePort().screenDive.setHudVisible(visible));
}

export async function setScreenDiveVoice(active: boolean): Promise<void> {
  await runAction(() => screenDivePort().screenDive.setVoiceActive(active));
}

export async function triggerScreenDiveEmergencyStop(): Promise<void> {
  await runAction(() => screenDivePort().screenDive.emergencyStop());
}

export async function resetScreenDiveEmergencyStop(): Promise<void> {
  await runAction(() => screenDivePort().screenDive.resetEmergencyStop());
}

export async function pauseScreenDiveAssistant(): Promise<void> {
  await runAction(() => screenDivePort().screenDive.pauseAssistant());
}

export async function resumeScreenDiveAssistant(): Promise<void> {
  await runAction(() => screenDivePort().screenDive.resumeAssistant());
}

export async function stopScreenDiveAssistant(): Promise<void> {
  await runAction(() => screenDivePort().screenDive.stopAssistant());
}

export async function sendScreenDivePrompt(prompt: string, includeScreenshot = true): Promise<boolean> {
  const trimmed = prompt.trim();
  if (!trimmed || screenDiveBusy()) return false;
  setScreenDiveLocalError(null);
  setScreenDiveBusy(true);
  const optimisticId = `local-${crypto.randomUUID()}`;
  const mode = screenDiveState()?.mode ?? "observe";
  const optimisticMsg: ScreenDiveMessage = {
    id: optimisticId,
    role: "user",
    text: trimmed,
    timestamp: new Date().toISOString(),
    mode,
  };
  upsertMessage(optimisticMsg);
  try {
    const api = screenDivePort()?.screenDive;
    if (!api) throw new Error("Screen Dive bridge is unavailable.");
    const reply = await api.sendPrompt({ prompt: trimmed, includeScreenshot });
    upsertMessage(reply);
    const next = await api.getState();
    applyState(next);
    return true;
  } catch (err) {
    setScreenDiveMessages((prev) => prev.filter((m) => m.id !== optimisticId));
    setScreenDiveLocalError(errorMessage(err));
    return false;
  } finally {
    setScreenDiveBusy(false);
  }
}

export async function clearScreenDiveHistory(): Promise<void> {
  setScreenDiveLocalError(null);
  try {
    await screenDivePort().screenDive.clearHistory();
    setScreenDiveMessages([]);
  } catch (err) {
    setScreenDiveLocalError(errorMessage(err));
  }
}

export async function updateScreenDiveSettings(patch: ScreenDiveSettingsPatch): Promise<boolean> {
  ensureScreenDiveSynced();
  setScreenDiveLocalError(null);
  setScreenDiveBusy(true);
  try {
    await screenDivePort().screenDive.updateSettings(patch);
    setScreenDiveProviderTest(null);
    await refreshScreenDiveState();
    return true;
  } catch (err) {
    setScreenDiveLocalError(errorMessage(err));
    return false;
  } finally {
    setScreenDiveBusy(false);
  }
}

export async function resetScreenDiveSettings(): Promise<boolean> {
  ensureScreenDiveSynced();
  setScreenDiveLocalError(null);
  setScreenDiveBusy(true);
  try {
    await screenDivePort().screenDive.resetSettings();
    setScreenDiveProviderTest(null);
    await refreshScreenDiveState();
    return true;
  } catch (err) {
    setScreenDiveLocalError(errorMessage(err));
    return false;
  } finally {
    setScreenDiveBusy(false);
  }
}

export function disposeScreenDiveSync(): void {
  unsubscribe?.();
  unsubscribe = null;
  initialized = false;
  lastInstanceId = null;
}

export {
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
};
