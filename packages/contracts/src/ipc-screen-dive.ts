import { isDynamicRecord, isOneOf, isString } from "./runtime-values";

export const SCREEN_DIVE_PROTOCOL_VERSION = 1;

export const SCREEN_DIVE_STARTUP_STAGES = [
  "idle",
  "resolving_runtime",
  "validating_configuration",
  "spawning_child",
  "initializing_engine",
  "connecting_bridge",
  "validating_provider",
  "ready",
  "stopping",
  "failed",
] as const;
export type ScreenDiveStartupStage = (typeof SCREEN_DIVE_STARTUP_STAGES)[number];

export const SCREEN_DIVE_ERROR_CODES = [
  "STARTUP_ERROR",
  "ELECTRON_RUNTIME_ERROR",
  "NATIVE_ENGINE_ERROR",
  "IPC_ERROR",
  "CAPTURE_ERROR",
  "PROVIDER_ERROR",
  "VISION_UNAVAILABLE",
  "ACTION_EXECUTION_ERROR",
  "MONITOR_ERROR",
  "PROTOCOL_ERROR",
  "PROCESS_EXITED",
  "STARTUP_TIMEOUT",
] as const;
export type ScreenDiveErrorCode = (typeof SCREEN_DIVE_ERROR_CODES)[number];

export const SCREEN_DIVE_ASSISTANT_STATES = [
  "idle",
  "running",
  "pausing",
  "paused",
  "resuming",
  "stopped",
  "failed",
] as const;
export type ScreenDiveAssistantState = (typeof SCREEN_DIVE_ASSISTANT_STATES)[number];

export const SCREEN_DIVE_VISION_STATUSES = ["verified", "configured", "text_only", "unknown"] as const;
export type ScreenDiveVisionStatus = (typeof SCREEN_DIVE_VISION_STATUSES)[number];

export interface ScreenDiveErrorInfo {
  code: ScreenDiveErrorCode;
  message: string;
  stage: ScreenDiveStartupStage;
  recoverable: boolean;
  details?: string;
  timestamp: string;
}

export interface ScreenDiveBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ScreenDiveMonitorInfo {
  index: number;
  deviceName: string;
  primary: boolean;
  bounds: ScreenDiveBounds;
  workingArea: ScreenDiveBounds;
  logicalBounds: ScreenDiveBounds;
  dpiX: number;
  dpiY: number;
  dpiScale: number;
}

export interface ScreenDivePreviewInput {
  monitorIndex?: number;
  maxWidth?: number;
}

export interface ScreenDivePreviewFrame {
  ok: boolean;
  dataUrl: string;
  format: "jpeg" | "png";
  width: number;
  height: number;
  originalWidth: number;
  originalHeight: number;
  monitorIndex: number;
  dpiScale: number;
  byteSize: number;
  timestamp: string;
  stale?: boolean;
  redacted?: boolean;
  redactReason?: string;
  error?: string;
  errorCode?: ScreenDiveErrorCode;
}

export interface ScreenDiveProviderTestResult {
  ok: boolean;
  provider: ScreenDiveProviderId;
  model: string;
  supportsVision: boolean;
  visionStatus: ScreenDiveVisionStatus;
  latencyMs?: number;
  error?: string;
  errorCode?: ScreenDiveErrorCode;
}

export interface ScreenDiveDiagnostics {
  startupStage: ScreenDiveStartupStage;
  runtimeState: "stopped" | "starting" | "ready" | "stopping" | "failed";
  engineStatus: string;
  engineRunning: boolean;
  bridgeConnected: boolean;
  protocolVersion: number | null;
  instanceId: string | null;
  provider: ScreenDiveProviderId;
  model: string;
  supportsVision: boolean;
  providerHealth: ScreenDiveProviderTestResult | null;
  selectedMonitorIndex: number;
  monitorCount: number;
  lastError: ScreenDiveErrorInfo | null;
  startupDurationMs: number | null;
  lastExitCode: number | null;
  lastExitSignal: string | null;
  recentLogs: string[];
}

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
  startupStage?: ScreenDiveStartupStage;
  lastError?: ScreenDiveErrorInfo | null;
  protocolVersion?: number | null;
  instanceId?: string | null;
  providerReady?: boolean;
  assistantState?: ScreenDiveAssistantState;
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

export function isScreenDiveStartupStage(value: unknown): value is ScreenDiveStartupStage {
  return isOneOf(SCREEN_DIVE_STARTUP_STAGES, value);
}

export function isScreenDiveErrorCode(value: unknown): value is ScreenDiveErrorCode {
  return isOneOf(SCREEN_DIVE_ERROR_CODES, value);
}

export function isScreenDiveAssistantState(value: unknown): value is ScreenDiveAssistantState {
  return isOneOf(SCREEN_DIVE_ASSISTANT_STATES, value);
}

export function isScreenDiveErrorInfo(value: unknown): value is ScreenDiveErrorInfo {
  return (
    isDynamicRecord(value) &&
    isScreenDiveErrorCode(value.code) &&
    isString(value.message) &&
    isScreenDiveStartupStage(value.stage) &&
    typeof value.recoverable === "boolean" &&
    (value.details === undefined || isString(value.details)) &&
    isString(value.timestamp)
  );
}

export function isScreenDiveBounds(value: unknown): value is ScreenDiveBounds {
  return (
    isDynamicRecord(value) &&
    typeof value.x === "number" &&
    Number.isFinite(value.x) &&
    typeof value.y === "number" &&
    Number.isFinite(value.y) &&
    typeof value.width === "number" &&
    Number.isFinite(value.width) &&
    typeof value.height === "number" &&
    Number.isFinite(value.height)
  );
}

export function isScreenDiveMonitorInfo(value: unknown): value is ScreenDiveMonitorInfo {
  return (
    isDynamicRecord(value) &&
    typeof value.index === "number" &&
    Number.isFinite(value.index) &&
    isString(value.deviceName) &&
    typeof value.primary === "boolean" &&
    isScreenDiveBounds(value.bounds) &&
    isScreenDiveBounds(value.workingArea) &&
    isScreenDiveBounds(value.logicalBounds) &&
    typeof value.dpiX === "number" &&
    Number.isFinite(value.dpiX) &&
    typeof value.dpiY === "number" &&
    Number.isFinite(value.dpiY) &&
    typeof value.dpiScale === "number" &&
    Number.isFinite(value.dpiScale)
  );
}

export function isScreenDivePreviewFrame(value: unknown): value is ScreenDivePreviewFrame {
  return (
    isDynamicRecord(value) &&
    typeof value.ok === "boolean" &&
    isString(value.dataUrl) &&
    isOneOf(["jpeg", "png"] as const, value.format) &&
    typeof value.width === "number" &&
    Number.isFinite(value.width) &&
    typeof value.height === "number" &&
    Number.isFinite(value.height) &&
    typeof value.originalWidth === "number" &&
    Number.isFinite(value.originalWidth) &&
    typeof value.originalHeight === "number" &&
    Number.isFinite(value.originalHeight) &&
    typeof value.monitorIndex === "number" &&
    Number.isFinite(value.monitorIndex) &&
    typeof value.dpiScale === "number" &&
    Number.isFinite(value.dpiScale) &&
    typeof value.byteSize === "number" &&
    Number.isFinite(value.byteSize) &&
    isString(value.timestamp) &&
    (value.stale === undefined || typeof value.stale === "boolean") &&
    (value.redacted === undefined || typeof value.redacted === "boolean") &&
    (value.redactReason === undefined || isString(value.redactReason)) &&
    (value.error === undefined || isString(value.error)) &&
    (value.errorCode === undefined || isScreenDiveErrorCode(value.errorCode))
  );
}

export function isScreenDiveProviderTestResult(value: unknown): value is ScreenDiveProviderTestResult {
  return (
    isDynamicRecord(value) &&
    typeof value.ok === "boolean" &&
    isScreenDiveProviderId(value.provider) &&
    isString(value.model) &&
    typeof value.supportsVision === "boolean" &&
    isOneOf(SCREEN_DIVE_VISION_STATUSES, value.visionStatus) &&
    (value.latencyMs === undefined || (typeof value.latencyMs === "number" && Number.isFinite(value.latencyMs))) &&
    (value.error === undefined || isString(value.error)) &&
    (value.errorCode === undefined || isScreenDiveErrorCode(value.errorCode))
  );
}

export function isScreenDiveDiagnostics(value: unknown): value is ScreenDiveDiagnostics {
  return (
    isDynamicRecord(value) &&
    isScreenDiveStartupStage(value.startupStage) &&
    isOneOf(["stopped", "starting", "ready", "stopping", "failed"] as const, value.runtimeState) &&
    isString(value.engineStatus) &&
    typeof value.engineRunning === "boolean" &&
    typeof value.bridgeConnected === "boolean" &&
    (value.protocolVersion === null ||
      (typeof value.protocolVersion === "number" && Number.isFinite(value.protocolVersion))) &&
    (value.instanceId === null || isString(value.instanceId)) &&
    isScreenDiveProviderId(value.provider) &&
    isString(value.model) &&
    typeof value.supportsVision === "boolean" &&
    (value.providerHealth === null || isScreenDiveProviderTestResult(value.providerHealth)) &&
    typeof value.selectedMonitorIndex === "number" &&
    Number.isFinite(value.selectedMonitorIndex) &&
    typeof value.monitorCount === "number" &&
    Number.isFinite(value.monitorCount) &&
    (value.lastError === null || isScreenDiveErrorInfo(value.lastError)) &&
    (value.startupDurationMs === null ||
      (typeof value.startupDurationMs === "number" && Number.isFinite(value.startupDurationMs))) &&
    (value.lastExitCode === null ||
      (typeof value.lastExitCode === "number" && Number.isFinite(value.lastExitCode))) &&
    (value.lastExitSignal === null || isString(value.lastExitSignal)) &&
    Array.isArray(value.recentLogs) &&
    value.recentLogs.every(isString)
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
    (value.startupStage === undefined || isScreenDiveStartupStage(value.startupStage)) &&
    (value.lastError === undefined || value.lastError === null || isScreenDiveErrorInfo(value.lastError)) &&
    (value.protocolVersion === undefined ||
      value.protocolVersion === null ||
      (typeof value.protocolVersion === "number" && Number.isFinite(value.protocolVersion))) &&
    (value.instanceId === undefined || value.instanceId === null || isString(value.instanceId)) &&
    (value.providerReady === undefined || typeof value.providerReady === "boolean") &&
    (value.assistantState === undefined || isScreenDiveAssistantState(value.assistantState)) &&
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
