import { isDynamicRecord, isOneOf, isString } from "./runtime-values";

export const SCREEN_DIVE_PROVIDER_IDS = [
  "ollama",
  "openai",
  "anthropic",
  "gemini",
  "openrouter",
  "deepseek",
  "custom",
] as const;
export type ScreenDiveProviderId = (typeof SCREEN_DIVE_PROVIDER_IDS)[number];

export const SCREEN_DIVE_MODES = ["observe", "control", "automate"] as const;
export type ScreenDiveMode = (typeof SCREEN_DIVE_MODES)[number];

export const SCREEN_DIVE_ACTION_SPEEDS = ["slow", "normal", "fast", "instant"] as const;
export type ScreenDiveActionSpeed = (typeof SCREEN_DIVE_ACTION_SPEEDS)[number];

export const SCREEN_DIVE_VOICE_MODES = ["auto", "cloud_audio", "offline"] as const;
export type ScreenDiveVoiceMode = (typeof SCREEN_DIVE_VOICE_MODES)[number];

export const SCREEN_DIVE_CONFIRM_MODES = ["matters", "all", "never"] as const;
export type ScreenDiveConfirmMode = (typeof SCREEN_DIVE_CONFIRM_MODES)[number];

export const SCREEN_DIVE_VIRTUAL_INPUT_MODES = ["ai_cursor_restore", "cursor_overlay", "background_messages"] as const;
export type ScreenDiveVirtualInputMode = (typeof SCREEN_DIVE_VIRTUAL_INPUT_MODES)[number];

export const SCREEN_DIVE_VOICE_ENGINES = ["cloud-audio", "live-ws", "offline-sapi", "idle"] as const;
export type ScreenDiveVoiceEngine = (typeof SCREEN_DIVE_VOICE_ENGINES)[number];

export const SCREEN_DIVE_MESSAGE_ROLES = ["user", "assistant", "system", "redirect"] as const;
export type ScreenDiveMessageRole = (typeof SCREEN_DIVE_MESSAGE_ROLES)[number];

export interface ScreenDiveProviderConfig {
  model: string;
  baseUrl: string;
  hasApiKey: boolean;
  supportsVision: boolean;
  temperature: number;
}

export interface ScreenDiveActiveAiConfig extends ScreenDiveProviderConfig {
  provider: ScreenDiveProviderId;
}

export interface ScreenDivePermissions {
  sensitiveWindowProtection: boolean;
  passwordFieldProtection: boolean;
  privateSessionMode: boolean;
  localProcessingOnly: boolean;
  hybridLocalOffload: boolean;
  localFallbackModel: string;
  clipboardConsentRequired: boolean;
  requireActionConfirmation: boolean;
  confirmMode: ScreenDiveConfirmMode;
  virtualInputMode: ScreenDiveVirtualInputMode;
  actionSpeed: ScreenDiveActionSpeed;
  narrateActions: boolean;
  smoothCursor: boolean;
  showOverlayDuringSession: boolean;
  showHudPill: boolean;
  emergencyHotkey: string;
  hudHotkey: string;
  voiceMode: ScreenDiveVoiceMode;
  voiceSilenceMs: number;
  voiceHotkey: string;
  captureFps: number;
  sparkBridgeEnabled: false;
}

export interface ScreenDiveSettings {
  ai: ScreenDiveActiveAiConfig;
  providers: Record<ScreenDiveProviderId, ScreenDiveProviderConfig>;
  permissions: ScreenDivePermissions;
  customInstructions: string;
  accentColor: string;
  overlayBgColor: string;
  overlayTextColor: string;
  voiceAutoSpeak: boolean;
  defaultMonitorIndex: number;
}

export interface ScreenDiveProviderPatch {
  model?: string;
  baseUrl?: string;
  apiKey?: string;
  clearApiKey?: boolean;
  supportsVision?: boolean;
  temperature?: number;
}

export interface ScreenDiveSettingsPatch {
  ai?: ScreenDiveProviderPatch & { provider?: ScreenDiveProviderId };
  providers?: Partial<Record<ScreenDiveProviderId, ScreenDiveProviderPatch>>;
  permissions?: Partial<Omit<ScreenDivePermissions, "sparkBridgeEnabled">>;
  customInstructions?: string;
  accentColor?: string;
  overlayBgColor?: string;
  overlayTextColor?: string;
  voiceAutoSpeak?: boolean;
  defaultMonitorIndex?: number;
}

export interface ScreenDiveMessage {
  id: string;
  role: ScreenDiveMessageRole;
  text: string;
  timestamp: string;
  mode: ScreenDiveMode;
  provider?: string;
  model?: string;
}

export interface ScreenDiveVoiceEvent {
  type: "level" | "heard" | "status" | "ignored" | "error";
  text?: string;
  level?: number;
  speaking?: boolean;
  engine?: string;
}

export interface ScreenDiveState {
  installed: boolean;
  running: boolean;
  starting: boolean;
  standaloneConflict: boolean;
  windowVisible: boolean;
  error: string | null;
  mode: ScreenDiveMode;
  sessionActive: boolean;
  emergencyStopped: boolean;
  assistantRunning: boolean;
  assistantPaused: boolean;
  overlayVisible: boolean;
  hudVisible: boolean;
  voiceActive: boolean;
  voiceSpeaking: boolean;
  voiceLevel: number;
  voiceOsMuted: boolean;
  voiceEngine: ScreenDiveVoiceEngine;
  voiceStatus: string;
  voiceLastHeard: string;
  activeMonitorIndex: number;
  engineRunning: boolean;
  engineStatus: string;
  ocrAvailable: boolean;
  ocrLanguage: string;
  monitorCount: number;
  activeWindowTitle: string | null;
  activeWindowProcess: string | null;
  settings: ScreenDiveSettings;
}

export interface ScreenDiveOllamaStatus {
  available: boolean;
  models: string[];
  error?: string;
}

export interface ScreenDiveModelsResult {
  ok: boolean;
  models: string[];
  error?: string;
}

export interface ScreenDiveSendInput {
  prompt: string;
  includeScreenshot?: boolean;
}

export interface ScreenDiveListModelsInput {
  provider: ScreenDiveProviderId;
  baseUrl?: string;
  apiKey?: string;
}

export type ScreenDiveEvent =
  | { type: "state"; state: ScreenDiveState }
  | { type: "message"; message: ScreenDiveMessage }
  | { type: "voice"; event: ScreenDiveVoiceEvent }
  | { type: "emergency-stop"; source: string };

export function isScreenDiveProviderId(value: unknown): value is ScreenDiveProviderId {
  return isOneOf(SCREEN_DIVE_PROVIDER_IDS, value);
}

export function isScreenDiveMode(value: unknown): value is ScreenDiveMode {
  return isOneOf(SCREEN_DIVE_MODES, value);
}

export function isScreenDiveProviderConfig(value: unknown): value is ScreenDiveProviderConfig {
  return (
    isDynamicRecord(value) &&
    isString(value.model) &&
    isString(value.baseUrl) &&
    typeof value.hasApiKey === "boolean" &&
    typeof value.supportsVision === "boolean" &&
    typeof value.temperature === "number" &&
    Number.isFinite(value.temperature)
  );
}

export function isScreenDivePermissions(value: unknown): value is ScreenDivePermissions {
  return (
    isDynamicRecord(value) &&
    typeof value.sensitiveWindowProtection === "boolean" &&
    typeof value.passwordFieldProtection === "boolean" &&
    typeof value.privateSessionMode === "boolean" &&
    typeof value.localProcessingOnly === "boolean" &&
    typeof value.hybridLocalOffload === "boolean" &&
    isString(value.localFallbackModel) &&
    typeof value.clipboardConsentRequired === "boolean" &&
    typeof value.requireActionConfirmation === "boolean" &&
    isOneOf(SCREEN_DIVE_CONFIRM_MODES, value.confirmMode) &&
    isOneOf(SCREEN_DIVE_VIRTUAL_INPUT_MODES, value.virtualInputMode) &&
    isOneOf(SCREEN_DIVE_ACTION_SPEEDS, value.actionSpeed) &&
    typeof value.narrateActions === "boolean" &&
    typeof value.smoothCursor === "boolean" &&
    typeof value.showOverlayDuringSession === "boolean" &&
    typeof value.showHudPill === "boolean" &&
    isString(value.emergencyHotkey) &&
    isString(value.hudHotkey) &&
    isOneOf(SCREEN_DIVE_VOICE_MODES, value.voiceMode) &&
    typeof value.voiceSilenceMs === "number" &&
    Number.isFinite(value.voiceSilenceMs) &&
    isString(value.voiceHotkey) &&
    typeof value.captureFps === "number" &&
    Number.isFinite(value.captureFps) &&
    value.sparkBridgeEnabled === false
  );
}

export function isScreenDiveSettings(value: unknown): value is ScreenDiveSettings {
  if (!isDynamicRecord(value)) return false;
  if (!isDynamicRecord(value.ai) || !isScreenDiveProviderId(value.ai.provider) || !isScreenDiveProviderConfig(value.ai)) {
    return false;
  }
  if (!isDynamicRecord(value.providers)) return false;
  for (const id of SCREEN_DIVE_PROVIDER_IDS) {
    if (!isScreenDiveProviderConfig(value.providers[id])) return false;
  }
  return (
    isScreenDivePermissions(value.permissions) &&
    isString(value.customInstructions) &&
    isString(value.accentColor) &&
    isString(value.overlayBgColor) &&
    isString(value.overlayTextColor) &&
    typeof value.voiceAutoSpeak === "boolean" &&
    typeof value.defaultMonitorIndex === "number" &&
    Number.isFinite(value.defaultMonitorIndex)
  );
}

export function isScreenDiveMessage(value: unknown): value is ScreenDiveMessage {
  return (
    isDynamicRecord(value) &&
    isString(value.id) &&
    isOneOf(SCREEN_DIVE_MESSAGE_ROLES, value.role) &&
    isString(value.text) &&
    isString(value.timestamp) &&
    isScreenDiveMode(value.mode) &&
    (value.provider === undefined || isString(value.provider)) &&
    (value.model === undefined || isString(value.model))
  );
}

export function isScreenDiveVoiceEvent(value: unknown): value is ScreenDiveVoiceEvent {
  return (
    isDynamicRecord(value) &&
    isOneOf(["level", "heard", "status", "ignored", "error"] as const, value.type) &&
    (value.text === undefined || isString(value.text)) &&
    (value.level === undefined || (typeof value.level === "number" && Number.isFinite(value.level))) &&
    (value.speaking === undefined || typeof value.speaking === "boolean") &&
    (value.engine === undefined || isString(value.engine))
  );
}

export function isScreenDiveState(value: unknown): value is ScreenDiveState {
  return (
    isDynamicRecord(value) &&
    typeof value.installed === "boolean" &&
    typeof value.running === "boolean" &&
    typeof value.starting === "boolean" &&
    typeof value.standaloneConflict === "boolean" &&
    typeof value.windowVisible === "boolean" &&
    (value.error === null || isString(value.error)) &&
    isScreenDiveMode(value.mode) &&
    typeof value.sessionActive === "boolean" &&
    typeof value.emergencyStopped === "boolean" &&
    typeof value.assistantRunning === "boolean" &&
    typeof value.assistantPaused === "boolean" &&
    typeof value.overlayVisible === "boolean" &&
    typeof value.hudVisible === "boolean" &&
    typeof value.voiceActive === "boolean" &&
    typeof value.voiceSpeaking === "boolean" &&
    typeof value.voiceLevel === "number" &&
    Number.isFinite(value.voiceLevel) &&
    typeof value.voiceOsMuted === "boolean" &&
    isOneOf(SCREEN_DIVE_VOICE_ENGINES, value.voiceEngine) &&
    isString(value.voiceStatus) &&
    isString(value.voiceLastHeard) &&
    typeof value.activeMonitorIndex === "number" &&
    Number.isFinite(value.activeMonitorIndex) &&
    typeof value.engineRunning === "boolean" &&
    isString(value.engineStatus) &&
    typeof value.ocrAvailable === "boolean" &&
    isString(value.ocrLanguage) &&
    typeof value.monitorCount === "number" &&
    Number.isFinite(value.monitorCount) &&
    (value.activeWindowTitle === null || isString(value.activeWindowTitle)) &&
    (value.activeWindowProcess === null || isString(value.activeWindowProcess)) &&
    isScreenDiveSettings(value.settings)
  );
}

function isProviderPatch(value: unknown): value is ScreenDiveProviderPatch {
  return (
    isDynamicRecord(value) &&
    (value.model === undefined || isString(value.model)) &&
    (value.baseUrl === undefined || isString(value.baseUrl)) &&
    (value.apiKey === undefined || isString(value.apiKey)) &&
    (value.clearApiKey === undefined || typeof value.clearApiKey === "boolean") &&
    (value.supportsVision === undefined || typeof value.supportsVision === "boolean") &&
    (value.temperature === undefined || (typeof value.temperature === "number" && Number.isFinite(value.temperature)))
  );
}

export function isScreenDiveSettingsPatch(value: unknown): value is ScreenDiveSettingsPatch {
  if (!isDynamicRecord(value)) return false;
  if (value.ai !== undefined) {
    if (!isProviderPatch(value.ai)) return false;
    const provider = (value.ai as Record<string, unknown>).provider;
    if (provider !== undefined && !isScreenDiveProviderId(provider)) return false;
  }
  if (value.providers !== undefined) {
    if (!isDynamicRecord(value.providers)) return false;
    for (const [key, patch] of Object.entries(value.providers)) {
      if (!isScreenDiveProviderId(key)) return false;
      if (patch !== undefined && !isProviderPatch(patch)) return false;
    }
  }
  if (value.permissions !== undefined) {
    if (!isDynamicRecord(value.permissions)) return false;
    const p = value.permissions;
    if (
      (p.sensitiveWindowProtection !== undefined && typeof p.sensitiveWindowProtection !== "boolean") ||
      (p.passwordFieldProtection !== undefined && typeof p.passwordFieldProtection !== "boolean") ||
      (p.privateSessionMode !== undefined && typeof p.privateSessionMode !== "boolean") ||
      (p.localProcessingOnly !== undefined && typeof p.localProcessingOnly !== "boolean") ||
      (p.hybridLocalOffload !== undefined && typeof p.hybridLocalOffload !== "boolean") ||
      (p.localFallbackModel !== undefined && !isString(p.localFallbackModel)) ||
      (p.clipboardConsentRequired !== undefined && typeof p.clipboardConsentRequired !== "boolean") ||
      (p.requireActionConfirmation !== undefined && typeof p.requireActionConfirmation !== "boolean") ||
      (p.confirmMode !== undefined && !isOneOf(SCREEN_DIVE_CONFIRM_MODES, p.confirmMode)) ||
      (p.virtualInputMode !== undefined && !isOneOf(SCREEN_DIVE_VIRTUAL_INPUT_MODES, p.virtualInputMode)) ||
      (p.actionSpeed !== undefined && !isOneOf(SCREEN_DIVE_ACTION_SPEEDS, p.actionSpeed)) ||
      (p.narrateActions !== undefined && typeof p.narrateActions !== "boolean") ||
      (p.smoothCursor !== undefined && typeof p.smoothCursor !== "boolean") ||
      (p.showOverlayDuringSession !== undefined && typeof p.showOverlayDuringSession !== "boolean") ||
      (p.showHudPill !== undefined && typeof p.showHudPill !== "boolean") ||
      (p.emergencyHotkey !== undefined && !isString(p.emergencyHotkey)) ||
      (p.hudHotkey !== undefined && !isString(p.hudHotkey)) ||
      (p.voiceMode !== undefined && !isOneOf(SCREEN_DIVE_VOICE_MODES, p.voiceMode)) ||
      (p.voiceSilenceMs !== undefined && (typeof p.voiceSilenceMs !== "number" || !Number.isFinite(p.voiceSilenceMs))) ||
      (p.voiceHotkey !== undefined && !isString(p.voiceHotkey)) ||
      (p.captureFps !== undefined && (typeof p.captureFps !== "number" || !Number.isFinite(p.captureFps)))
    ) {
      return false;
    }
  }
  return (
    (value.customInstructions === undefined || isString(value.customInstructions)) &&
    (value.accentColor === undefined || isString(value.accentColor)) &&
    (value.overlayBgColor === undefined || isString(value.overlayBgColor)) &&
    (value.overlayTextColor === undefined || isString(value.overlayTextColor)) &&
    (value.voiceAutoSpeak === undefined || typeof value.voiceAutoSpeak === "boolean") &&
    (value.defaultMonitorIndex === undefined ||
      (typeof value.defaultMonitorIndex === "number" && Number.isFinite(value.defaultMonitorIndex)))
  );
}
