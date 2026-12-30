import type {
  ScreenDiveMessage,
  ScreenDiveMode,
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

let initialized = false;
let unsubscribe: (() => void) | null = null;
let refreshGeneration = 0;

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
      setScreenDiveState(ev.state);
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
    const [state, history] = await Promise.all([api.getState(), api.getHistory()]);
    if (gen !== refreshGeneration) return null;
    setScreenDiveState(state);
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

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

async function runAction(action: () => Promise<ScreenDiveState>): Promise<void> {
  setScreenDiveLocalError(null);
  setScreenDiveBusy(true);
  try {
    const state = await action();
    setScreenDiveState(state);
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
    setScreenDiveState(next);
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
}

export {
  screenDiveBusy,
  screenDiveLocalError,
  screenDiveMessages,
  screenDiveOpen,
  screenDiveState,
  screenDiveVoiceNotice,
};
