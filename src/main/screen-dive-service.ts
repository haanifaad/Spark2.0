import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  isScreenDiveMode,
  SCREEN_DIVE_ACTION_SPEEDS,
  SCREEN_DIVE_CONFIRM_MODES,
  SCREEN_DIVE_MESSAGE_ROLES,
  SCREEN_DIVE_PROVIDER_IDS,
  SCREEN_DIVE_VIRTUAL_INPUT_MODES,
  SCREEN_DIVE_VOICE_ENGINES,
  SCREEN_DIVE_VOICE_MODES,
  type ScreenDiveEvent,
  type ScreenDiveListModelsInput,
  type ScreenDiveMessage,
  type ScreenDiveMode,
  type ScreenDiveModelsResult,
  type ScreenDiveOllamaStatus,
  type ScreenDivePermissions,
  type ScreenDiveProviderConfig,
  type ScreenDiveProviderId,
  type ScreenDiveProviderPatch,
  type ScreenDiveSendInput,
  type ScreenDiveSettings,
  type ScreenDiveSettingsPatch,
  type ScreenDiveState,
  type ScreenDiveVoiceEngine,
  type ScreenDiveVoiceEvent,
} from "@spark/contracts/ipc";
import { createOpenBotLogger } from "@spark/logging";

const logger = createOpenBotLogger("screen-dive");
const ENCRYPTED_SECRET_PREFIX = "enc:safeStorage:v1:";

function isEncryptedSecret(value: string): boolean {
  return value.startsWith(ENCRYPTED_SECRET_PREFIX);
}

function isSupportedPlatform(): boolean {
  return process.platform === "win32";
}

interface RawProviderConfig {
  model: string;
  baseUrl: string;
  apiKey: string;
  hasApiKey: boolean;
  supportsVision: boolean;
  temperature: number;
}

interface RawPermissions extends Record<string, unknown> {
  allowedMonitors: number[];
  blockedApps: string[];
  allowedApps: string[];
  sensitiveWindowProtection: boolean;
  sensitiveKeywords: string[];
  passwordFieldProtection: boolean;
  privateSessionMode: boolean;
  localProcessingOnly: boolean;
  hybridLocalOffload: boolean;
  localFallbackModel: string;
  clipboardConsentRequired: boolean;
  requireActionConfirmation: boolean;
  confirmMode: ScreenDivePermissions["confirmMode"];
  virtualInputMode: ScreenDivePermissions["virtualInputMode"];
  actionSpeed: ScreenDivePermissions["actionSpeed"];
  narrateActions: boolean;
  smoothCursor: boolean;
  showOverlayDuringSession: boolean;
  showHudPill: boolean;
  emergencyHotkey: string;
  hudHotkey: string;
  voiceMode: ScreenDivePermissions["voiceMode"];
  voiceSilenceMs: number;
  voiceHotkey: string;
  captureFps: number;
  sparkBridgeEnabled: false;
}

interface RawSettings extends Record<string, unknown> {
  ai: RawProviderConfig & { provider: ScreenDiveProviderId };
  providers: Record<ScreenDiveProviderId, RawProviderConfig>;
  permissions: RawPermissions;
  customInstructions: string;
  accentColor: string;
  overlayBgColor: string;
  overlayTextColor: string;
  voiceAutoSpeak: boolean;
  defaultMonitorIndex: number;
}

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

export interface ScreenDiveServiceOptions {
  appDataPath: string;
  appPath: string;
  resourcesPath: string;
  isPackaged: boolean;
  onEvent: (event: ScreenDiveEvent) => void;
}

function defaultRawSettings(): RawSettings {
  return {
    ai: {
      provider: "ollama",
      model: "qwen3:4b",
      baseUrl: "http://localhost:11434",
      apiKey: "",
      hasApiKey: false,
      supportsVision: false,
      temperature: 0.25,
    },
    providers: {
      ollama: {
        model: "qwen3:4b",
        baseUrl: "http://localhost:11434",
        apiKey: "",
        hasApiKey: false,
        supportsVision: false,
        temperature: 0.25,
      },
      openai: {
        model: "gpt-4o-mini",
        baseUrl: "https://api.openai.com/v1",
        apiKey: "",
        hasApiKey: false,
        supportsVision: true,
        temperature: 0.25,
      },
      anthropic: {
        model: "claude-3-7-sonnet-latest",
        baseUrl: "https://api.anthropic.com/v1",
        apiKey: "",
        hasApiKey: false,
        supportsVision: true,
        temperature: 0.25,
      },
      gemini: {
        model: "gemini-3.5-flash-lite",
        baseUrl: "https://generativelanguage.googleapis.com/v1beta",
        apiKey: "",
        hasApiKey: false,
        supportsVision: true,
        temperature: 0.2,
      },
      openrouter: {
        model: "openai/gpt-4o-mini",
        baseUrl: "https://openrouter.ai/api/v1",
        apiKey: "",
        hasApiKey: false,
        supportsVision: true,
        temperature: 0.25,
      },
      deepseek: {
        model: "deepseek-chat",
        baseUrl: "https://api.deepseek.com/v1",
        apiKey: "",
        hasApiKey: false,
        supportsVision: false,
        temperature: 0.25,
      },
      custom: {
        model: "local-model",
        baseUrl: "http://localhost:1234/v1",
        apiKey: "",
        hasApiKey: false,
        supportsVision: false,
        temperature: 0.25,
      },
    },
    permissions: {
      allowedMonitors: [],
      blockedApps: ["keepass", "1password", "bitwarden", "lastpass", "credentialmanager"],
      allowedApps: [],
      sensitiveWindowProtection: true,
      sensitiveKeywords: [
        "keepass",
        "1password",
        "bitwarden",
        "lastpass",
        "dashlane",
        "proton pass",
        "authy",
        "windows security",
        "credential manager",
        "private browsing",
        "incognito",
        "inprivate",
        "bank",
        "paypal",
        "stripe dashboard",
        "checkout",
        "sign in",
        "login",
        "password",
        "ssh key",
        "seed phrase",
        "recovery phrase",
        "wallet",
      ],
      passwordFieldProtection: true,
      privateSessionMode: false,
      localProcessingOnly: false,
      hybridLocalOffload: true,
      localFallbackModel: "qwen3:4b",
      clipboardConsentRequired: true,
      requireActionConfirmation: false,
      confirmMode: "matters",
      virtualInputMode: "ai_cursor_restore",
      actionSpeed: "normal",
      narrateActions: false,
      smoothCursor: true,
      showOverlayDuringSession: true,
      showHudPill: true,
      emergencyHotkey: "CommandOrControl+Alt+Shift+Escape",
      hudHotkey: "CommandOrControl+Shift+D",
      voiceMode: "auto",
      voiceSilenceMs: 600,
      voiceHotkey: "CommandOrControl+Shift+M",
      captureFps: 8,
      sparkBridgeEnabled: false,
    },
    customInstructions: "",
    accentColor: "#2ce6f5",
    overlayBgColor: "#060f1d",
    overlayTextColor: "#eaf4ff",
    voiceAutoSpeak: false,
    defaultMonitorIndex: 0,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asOneOf<T extends string>(allowed: readonly T[], value: unknown, fallback: T): T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

function mergeProvider(base: RawProviderConfig, raw: unknown): RawProviderConfig {
  if (!isRecord(raw)) return { ...base };
  const apiKey = typeof raw.apiKey === "string" ? raw.apiKey : base.apiKey;
  const hasApiKey =
    typeof raw.hasApiKey === "boolean"
      ? raw.hasApiKey
      : typeof raw.apiKey === "string"
        ? raw.apiKey.trim().length > 0
        : base.hasApiKey;
  return {
    model: typeof raw.model === "string" ? raw.model : base.model,
    baseUrl: typeof raw.baseUrl === "string" ? raw.baseUrl : base.baseUrl,
    apiKey,
    hasApiKey,
    supportsVision: typeof raw.supportsVision === "boolean" ? raw.supportsVision : base.supportsVision,
    temperature: typeof raw.temperature === "number" && Number.isFinite(raw.temperature) ? raw.temperature : base.temperature,
  };
}

function applyProviderPatch(current: RawProviderConfig, patch: ScreenDiveProviderPatch): RawProviderConfig {
  let apiKey = current.apiKey;
  let hasApiKey = current.hasApiKey;
  if (patch.clearApiKey) {
    apiKey = "";
    hasApiKey = false;
  } else if (typeof patch.apiKey === "string" && patch.apiKey.trim().length > 0) {
    apiKey = patch.apiKey.trim();
    hasApiKey = true;
  }
  return {
    model: patch.model ?? current.model,
    baseUrl: patch.baseUrl ?? current.baseUrl,
    apiKey,
    hasApiKey,
    supportsVision: patch.supportsVision ?? current.supportsVision,
    temperature: patch.temperature ?? current.temperature,
  };
}

function mergeRawSettings(raw: unknown): RawSettings {
  const defaults = defaultRawSettings();
  if (!isRecord(raw)) return defaults;
  const providers = { ...defaults.providers };
  if (isRecord(raw.providers)) {
    for (const id of SCREEN_DIVE_PROVIDER_IDS) {
      providers[id] = mergeProvider(defaults.providers[id], raw.providers[id]);
    }
  }
  const rawAi = isRecord(raw.ai) ? raw.ai : {};
  const provider = asOneOf(SCREEN_DIVE_PROVIDER_IDS, rawAi.provider, defaults.ai.provider);
  const ai = {
    provider,
    ...mergeProvider(providers[provider], rawAi),
  };
  const rawPerms = isRecord(raw.permissions) ? raw.permissions : {};
  const permissions: RawPermissions = {
    ...defaults.permissions,
    ...rawPerms,
    confirmMode: asOneOf(SCREEN_DIVE_CONFIRM_MODES, rawPerms.confirmMode, defaults.permissions.confirmMode),
    virtualInputMode: asOneOf(
      SCREEN_DIVE_VIRTUAL_INPUT_MODES,
      rawPerms.virtualInputMode,
      defaults.permissions.virtualInputMode,
    ),
    actionSpeed: asOneOf(SCREEN_DIVE_ACTION_SPEEDS, rawPerms.actionSpeed, defaults.permissions.actionSpeed),
    voiceMode: asOneOf(SCREEN_DIVE_VOICE_MODES, rawPerms.voiceMode, defaults.permissions.voiceMode),
    sparkBridgeEnabled: false,
  };
  return {
    ...raw,
    ai,
    providers,
    permissions,
    customInstructions: typeof raw.customInstructions === "string" ? raw.customInstructions : "",
    accentColor: typeof raw.accentColor === "string" ? raw.accentColor : defaults.accentColor,
    overlayBgColor: typeof raw.overlayBgColor === "string" ? raw.overlayBgColor : defaults.overlayBgColor,
    overlayTextColor: typeof raw.overlayTextColor === "string" ? raw.overlayTextColor : defaults.overlayTextColor,
    voiceAutoSpeak: typeof raw.voiceAutoSpeak === "boolean" ? raw.voiceAutoSpeak : defaults.voiceAutoSpeak,
    defaultMonitorIndex:
      typeof raw.defaultMonitorIndex === "number" && Number.isFinite(raw.defaultMonitorIndex)
        ? raw.defaultMonitorIndex
        : defaults.defaultMonitorIndex,
  };
}

function sanitizeProvider(cfg: RawProviderConfig): ScreenDiveProviderConfig {
  return {
    model: cfg.model,
    baseUrl: cfg.baseUrl,
    hasApiKey: cfg.hasApiKey || cfg.apiKey.trim().length > 0,
    supportsVision: cfg.supportsVision,
    temperature: cfg.temperature,
  };
}

function sanitizeSettings(raw: RawSettings): ScreenDiveSettings {
  const providers = {} as Record<ScreenDiveProviderId, ScreenDiveProviderConfig>;
  for (const id of SCREEN_DIVE_PROVIDER_IDS) {
    providers[id] = sanitizeProvider(raw.providers[id]);
  }
  const p = raw.permissions;
  return {
    ai: {
      provider: raw.ai.provider,
      ...sanitizeProvider(raw.ai),
    },
    providers,
    permissions: {
      sensitiveWindowProtection: Boolean(p.sensitiveWindowProtection),
      passwordFieldProtection: Boolean(p.passwordFieldProtection),
      privateSessionMode: Boolean(p.privateSessionMode),
      localProcessingOnly: Boolean(p.localProcessingOnly),
      hybridLocalOffload: Boolean(p.hybridLocalOffload),
      localFallbackModel: typeof p.localFallbackModel === "string" ? p.localFallbackModel : "qwen3:4b",
      clipboardConsentRequired: Boolean(p.clipboardConsentRequired),
      requireActionConfirmation: Boolean(p.requireActionConfirmation),
      confirmMode: asOneOf(SCREEN_DIVE_CONFIRM_MODES, p.confirmMode, "matters"),
      virtualInputMode: asOneOf(SCREEN_DIVE_VIRTUAL_INPUT_MODES, p.virtualInputMode, "ai_cursor_restore"),
      actionSpeed: asOneOf(SCREEN_DIVE_ACTION_SPEEDS, p.actionSpeed, "normal"),
      narrateActions: Boolean(p.narrateActions),
      smoothCursor: Boolean(p.smoothCursor),
      showOverlayDuringSession: Boolean(p.showOverlayDuringSession),
      showHudPill: Boolean(p.showHudPill),
      emergencyHotkey:
        typeof p.emergencyHotkey === "string" ? p.emergencyHotkey : "CommandOrControl+Alt+Shift+Escape",
      hudHotkey: typeof p.hudHotkey === "string" ? p.hudHotkey : "CommandOrControl+Shift+D",
      voiceMode: asOneOf(SCREEN_DIVE_VOICE_MODES, p.voiceMode, "auto"),
      voiceSilenceMs: typeof p.voiceSilenceMs === "number" && Number.isFinite(p.voiceSilenceMs) ? p.voiceSilenceMs : 750,
      voiceHotkey: typeof p.voiceHotkey === "string" ? p.voiceHotkey : "CommandOrControl+Shift+M",
      captureFps: typeof p.captureFps === "number" && Number.isFinite(p.captureFps) ? p.captureFps : 1,
      sparkBridgeEnabled: false,
    },
    customInstructions: raw.customInstructions,
    accentColor: raw.accentColor,
    overlayBgColor: raw.overlayBgColor,
    overlayTextColor: raw.overlayTextColor,
    voiceAutoSpeak: raw.voiceAutoSpeak,
    defaultMonitorIndex: raw.defaultMonitorIndex,
  };
}

function normalizeMessage(raw: unknown): ScreenDiveMessage | null {
  if (!isRecord(raw) || typeof raw.id !== "string" || typeof raw.text !== "string") return null;
  const role = asOneOf(SCREEN_DIVE_MESSAGE_ROLES, raw.role, "assistant");
  const mode = isScreenDiveMode(raw.mode) ? raw.mode : "observe";
  return {
    id: raw.id,
    role,
    text: raw.text,
    timestamp: typeof raw.timestamp === "string" ? raw.timestamp : new Date().toISOString(),
    mode,
    ...(typeof raw.provider === "string" ? { provider: raw.provider } : {}),
    ...(typeof raw.model === "string" ? { model: raw.model } : {}),
  };
}

function resolveScreenDiveRoot(options: ScreenDiveServiceOptions): string {
  if (!options.isPackaged && process.env.SPARK_SCREEN_DIVE_PATH) {
    return resolve(process.env.SPARK_SCREEN_DIVE_PATH);
  }
  if (options.isPackaged) {
    return join(options.resourcesPath, "screen-dive");
  }
  const vendored = join(options.appPath, "vendor", "screen-dive");
  if (existsSync(join(vendored, "dist-electron", "electron", "main.js"))) {
    return vendored;
  }
  return resolve(options.appPath, "..", "Screen dive");
}

function resolveElectronExecutable(rootPath: string, appPath: string): string | null {
  const bundledRel =
    process.platform === "win32"
      ? ["runtime", "electron.exe"]
      : process.platform === "darwin"
        ? ["runtime", "Electron.app", "Contents", "MacOS", "Electron"]
        : ["runtime", "electron"];
  const nmRel =
    process.platform === "win32"
      ? ["node_modules", "electron", "dist", "electron.exe"]
      : process.platform === "darwin"
        ? ["node_modules", "electron", "dist", "Electron.app", "Contents", "MacOS", "Electron"]
        : ["node_modules", "electron", "dist", "electron"];
  const candidates = [
    join(rootPath, ...bundledRel),
    join(rootPath, ...nmRel),
    join(appPath, "screen-dive", ...nmRel),
    join(appPath, ...nmRel),
    resolve(appPath, "..", "Screen dive", ...nmRel),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

function isMissingRuntimeError(message: string | null): boolean {
  return (
    message !== null &&
    (message.startsWith("Screen Dive runtime not found") ||
      message.startsWith("Screen Dive Electron runtime not found") ||
      message.startsWith("Screen Dive's native engine currently requires Windows"))
  );
}

/**
 * Strictly user-only Screen Dive runtime bridge.
 *
 * - Never imported by AgentService, MCP registries, routines, or workflows.
 *   Team API exposes remote control only to authenticated human owner/admin members via /v1/screen-dive/*.
 * - Communicates with the Screen Dive child process solely over Node anonymous IPC
 *   with zero TCP/HTTP/WebSocket listeners.
 * - Shares %APPDATA%/screen-dive/ScreenDiveData/settings.json with standalone Screen Dive.
 * - Never returns raw API keys to the renderer.
 */
export class ScreenDiveService {
  private readonly rootPath: string;
  private readonly appPath: string;
  private readonly settingsPath: string;
  private readonly onEvent: (event: ScreenDiveEvent) => void;
  private proc: ChildProcess | null = null;
  private startTimer: ReturnType<typeof setTimeout> | null = null;
  private stopping = false;
  private pending = new Map<number, PendingRequest>();
  private nextId = 1;
  private startPromise: Promise<void> | null = null;
  private starting = false;
  private ready = false;
  private standaloneConflict = false;
  private error: string | null = null;
  private lastSettingsMtime = 0;
  private rawSettings: RawSettings;
  private history: ScreenDiveMessage[] = [];
  private snapshot: ScreenDiveState;

  constructor(options: ScreenDiveServiceOptions) {
    this.rootPath = resolveScreenDiveRoot(options);
    this.appPath = options.appPath;
    this.settingsPath = join(options.appDataPath, "screen-dive", "ScreenDiveData", "settings.json");
    this.onEvent = options.onEvent;
    this.rawSettings = this.readSettingsFromDisk();
    this.snapshot = this.createBaseState();
  }

  private isInstalled(): boolean {
    if (!isSupportedPlatform()) return false;
    return (
      existsSync(join(this.rootPath, "dist-electron", "electron", "main.js")) &&
      resolveElectronExecutable(this.rootPath, this.appPath) !== null
    );
  }

  private missingRuntimeMessage(): string {
    if (!isSupportedPlatform()) {
      return `Screen Dive's native engine currently requires Windows (detected ${process.platform}).`;
    }
    if (!existsSync(join(this.rootPath, "dist-electron", "electron", "main.js"))) {
      return `Screen Dive runtime not found at ${this.rootPath}.`;
    }
    const exeName = process.platform === "win32" ? "electron.exe" : "electron";
    return `Screen Dive Electron runtime not found under ${this.rootPath} (expected runtime/${exeName}).`;
  }

  private createBaseState(): ScreenDiveState {
    const installed = this.isInstalled();
    return {
      installed,
      running: false,
      starting: false,
      standaloneConflict: false,
      windowVisible: false,
      error: installed ? null : this.missingRuntimeMessage(),
      mode: "observe",
      sessionActive: false,
      emergencyStopped: false,
      assistantRunning: false,
      assistantPaused: false,
      overlayVisible: false,
      hudVisible: false,
      voiceActive: false,
      voiceSpeaking: false,
      voiceLevel: 0,
      voiceOsMuted: false,
      voiceEngine: "idle",
      voiceStatus: "Muted",
      voiceLastHeard: "",
      activeMonitorIndex: this.rawSettings.defaultMonitorIndex,
      engineRunning: false,
      engineStatus: "stopped",
      ocrAvailable: false,
      ocrLanguage: "",
      monitorCount: 0,
      activeWindowTitle: null,
      activeWindowProcess: null,
      settings: sanitizeSettings(this.rawSettings),
    };
  }

  private readSettingsFromDisk(): RawSettings {
    try {
      if (existsSync(this.settingsPath)) {
        const stat = statSync(this.settingsPath);
        this.lastSettingsMtime = stat.mtimeMs;
        const parsed: unknown = JSON.parse(readFileSync(this.settingsPath, "utf8"));
        return mergeRawSettings(parsed);
      }
    } catch {
      logger.warn("Could not read Screen Dive settings.json; using defaults.");
    }
    return defaultRawSettings();
  }

  private syncSettingsFromDiskIfChanged(): void {
    if (this.ready) return;
    try {
      if (!existsSync(this.settingsPath)) return;
      const mtime = statSync(this.settingsPath).mtimeMs;
      if (mtime !== this.lastSettingsMtime) {
        this.rawSettings = this.readSettingsFromDisk();
        this.snapshot = { ...this.snapshot, settings: sanitizeSettings(this.rawSettings) };
      }
    } catch {
      // ignore transient stat errors
    }
  }

  private writeSettingsToDisk(next: RawSettings): void {
    try {
      mkdirSync(join(this.settingsPath, ".."), { recursive: true });
      const tmpPath = `${this.settingsPath}.${process.pid}.tmp`;
      writeFileSync(tmpPath, `${JSON.stringify(next, null, 2)}\n`, "utf8");
      renameSync(tmpPath, this.settingsPath);
      this.lastSettingsMtime = statSync(this.settingsPath).mtimeMs;
    } catch (err) {
      logger.warn("Failed to write Screen Dive settings.json.", {
        message: err instanceof Error ? err.message : String(err),
      });
      throw new Error("Could not save Screen Dive settings to disk.");
    }
  }

  private applyRemoteSnapshot(raw: unknown): void {
    if (!isRecord(raw)) return;
    if (raw.settings !== undefined) {
      this.rawSettings = mergeRawSettings(raw.settings);
    }
    const engine = isRecord(raw.engine) ? raw.engine : {};
    const activeWindow = isRecord(raw.activeWindow) ? raw.activeWindow : null;
    const monitors = Array.isArray(raw.monitors) ? raw.monitors : [];
    const voiceEngine: ScreenDiveVoiceEngine = asOneOf(SCREEN_DIVE_VOICE_ENGINES, raw.voiceEngine, "idle");
    const mode: ScreenDiveMode = isScreenDiveMode(raw.mode) ? raw.mode : "observe";
    this.snapshot = {
      installed: this.isInstalled(),
      running: this.proc !== null && this.ready,
      starting: this.starting,
      standaloneConflict: this.standaloneConflict,
      windowVisible: Boolean(raw.windowVisible),
      error: this.error,
      mode,
      sessionActive: Boolean(raw.sessionActive),
      emergencyStopped: Boolean(raw.emergencyStopped),
      assistantRunning: Boolean(raw.assistantRunning),
      assistantPaused: Boolean(raw.assistantPaused),
      overlayVisible: Boolean(raw.overlayVisible),
      hudVisible: Boolean(raw.hudVisible),
      voiceActive: Boolean(raw.voiceActive),
      voiceSpeaking: Boolean(raw.voiceSpeaking),
      voiceLevel: typeof raw.voiceLevel === "number" && Number.isFinite(raw.voiceLevel) ? raw.voiceLevel : 0,
      voiceOsMuted: Boolean(raw.voiceOsMuted),
      voiceEngine,
      voiceStatus: typeof raw.voiceStatus === "string" ? raw.voiceStatus : "Muted",
      voiceLastHeard: typeof raw.voiceLastHeard === "string" ? raw.voiceLastHeard : "",
      activeMonitorIndex:
        typeof raw.activeMonitorIndex === "number" && Number.isFinite(raw.activeMonitorIndex)
          ? raw.activeMonitorIndex
          : 0,
      engineRunning: Boolean(engine.running),
      engineStatus: typeof engine.status === "string" ? engine.status : "stopped",
      ocrAvailable: Boolean(engine.ocrAvailable),
      ocrLanguage: typeof engine.ocrLanguage === "string" ? engine.ocrLanguage : "",
      monitorCount: monitors.length,
      activeWindowTitle: activeWindow && typeof activeWindow.title === "string" ? activeWindow.title : null,
      activeWindowProcess:
        activeWindow && typeof activeWindow.processName === "string" ? activeWindow.processName : null,
      settings: sanitizeSettings(this.rawSettings),
    };
  }

  private emitState(): void {
    this.snapshot = {
      ...this.snapshot,
      installed: this.isInstalled(),
      running: this.proc !== null && this.ready,
      starting: this.starting,
      standaloneConflict: this.standaloneConflict,
      error: this.error,
      settings: sanitizeSettings(this.rawSettings),
    };
    this.onEvent({ type: "state", state: this.snapshot });
  }

  public getState(): ScreenDiveState {
    this.syncSettingsFromDiskIfChanged();
    const installed = this.isInstalled();
    if (installed && isMissingRuntimeError(this.error)) {
      this.error = null;
    } else if (!installed && !this.error) {
      this.error = this.missingRuntimeMessage();
    }
    return {
      ...this.snapshot,
      installed,
      running: this.proc !== null && this.ready,
      starting: this.starting,
      standaloneConflict: this.standaloneConflict,
      error: this.error,
      settings: sanitizeSettings(this.rawSettings),
    };
  }

  public getHistory(): ScreenDiveMessage[] {
    return this.history.slice(-100);
  }

  private async ensureRunning(startHidden: boolean): Promise<void> {
    if (this.proc && this.ready) return;
    if (this.startPromise) return this.startPromise;
    const electronExe = resolveElectronExecutable(this.rootPath, this.appPath);
    if (!electronExe || !existsSync(join(this.rootPath, "dist-electron", "electron", "main.js"))) {
      this.error = this.missingRuntimeMessage();
      this.emitState();
      throw new Error(this.error);
    }

    this.starting = true;
    this.stopping = false;
    this.standaloneConflict = false;
    this.error = null;
    this.emitState();

    this.startPromise = new Promise<void>((resolveStart, rejectStart) => {
      const args = [this.rootPath];
      if (startHidden) args.push("--start-hidden");

      const proc = spawn(electronExe, args, {
        cwd: this.rootPath,
        env: {
          ...process.env,
          SCREENDIVE_PARENT_BRIDGE: "1",
        },
        stdio: ["ignore", "ignore", "ignore", "ipc"],
        windowsHide: startHidden,
      });
      this.proc = proc;
      let settled = false;
      const startTimer = setTimeout(() => {
        if (!settled && this.proc === proc) {
          settled = true;
          this.startTimer = null;
          this.proc = null;
          this.ready = false;
          this.starting = false;
          this.startPromise = null;
          try {
            proc.kill();
          } catch {
            // ignore
          }
          this.error = "Screen Dive timed out while starting.";
          this.emitState();
          rejectStart(new Error(this.error));
        }
      }, 20_000);
      this.startTimer = startTimer;

      proc.on("message", (payload: unknown) => {
        if (this.proc !== proc) return;
        if (!isRecord(payload)) return;
        if (typeof payload.event === "string") {
          this.handleChildEvent(payload.event, payload.data, () => {
            if (!settled) {
              settled = true;
              clearTimeout(startTimer);
              this.startTimer = null;
              this.ready = true;
              this.starting = false;
              this.startPromise = null;
              this.emitState();
              resolveStart();
            }
          });
          return;
        }
        if (typeof payload.id === "number") {
          const entry = this.pending.get(payload.id);
          if (!entry) return;
          this.pending.delete(payload.id);
          clearTimeout(entry.timer);
          if (payload.ok) entry.resolve(payload.data);
          else entry.reject(new Error(typeof payload.error === "string" ? payload.error : "Screen Dive request failed."));
        }
      });

      proc.on("exit", (code) => {
        if (this.proc !== proc) return;
        const wasReady = this.ready;
        const wasStopping = this.stopping;
        this.proc = null;
        this.ready = false;
        this.starting = false;
        this.stopping = false;
        this.startPromise = null;
        clearTimeout(startTimer);
        this.startTimer = null;
        for (const [, entry] of this.pending) {
          clearTimeout(entry.timer);
          entry.reject(new Error("Screen Dive closed."));
        }
        this.pending.clear();
        if (!settled) {
          settled = true;
          if (wasStopping) {
            resolveStart();
            return;
          }
          if (!wasReady && code === 0) {
            this.standaloneConflict = true;
            this.error =
              "Screen Dive is already running standalone. Close it to enable live control in SPARK (settings still sync).";
          } else {
            this.error = `Screen Dive exited before becoming ready (code ${code ?? "unknown"}).`;
          }
          this.emitState();
          rejectStart(new Error(this.error));
          return;
        }
        this.snapshot = {
          ...this.snapshot,
          running: false,
          windowVisible: false,
          voiceActive: false,
          voiceSpeaking: false,
          engineRunning: false,
        };
        this.emitState();
      });

      proc.on("error", (err) => {
        if (this.proc !== proc) return;
        if (!settled) {
          settled = true;
          clearTimeout(startTimer);
          this.startTimer = null;
          this.proc = null;
          this.ready = false;
          this.starting = false;
          this.startPromise = null;
          this.error = err.message;
          this.emitState();
          rejectStart(err);
        }
      });
    });

    return this.startPromise;
  }

  private handleChildEvent(event: string, data: unknown, onReady: () => void): void {
    if (event === "ready") {
      if (isRecord(data)) {
        if (Array.isArray(data.history)) {
          this.history = data.history.map(normalizeMessage).filter((m): m is ScreenDiveMessage => m !== null);
        }
        this.applyRemoteSnapshot(data.state);
      }
      onReady();
      return;
    }
    if (event === "state") {
      this.applyRemoteSnapshot(data);
      this.emitState();
      return;
    }
    if (event === "assistant") {
      const msg = normalizeMessage(data);
      if (msg) {
        if (!this.history.some((m) => m.id === msg.id)) {
          this.history = [...this.history, msg].slice(-100);
        }
        this.onEvent({ type: "message", message: msg });
      }
      return;
    }
    if (event === "voice" && isRecord(data)) {
      const evType = asOneOf(["level", "heard", "status", "ignored", "error"] as const, data.type, "status");
      const ev: ScreenDiveVoiceEvent = {
        type: evType,
        ...(typeof data.text === "string" ? { text: data.text } : {}),
        ...(typeof data.level === "number" && Number.isFinite(data.level) ? { level: data.level } : {}),
        ...(typeof data.speaking === "boolean" ? { speaking: data.speaking } : {}),
        ...(typeof data.engine === "string" ? { engine: data.engine } : {}),
      };
      this.onEvent({ type: "voice", event: ev });
      return;
    }
    if (event === "emergencyStop") {
      this.onEvent({ type: "emergency-stop", source: typeof data === "string" ? data : "screen_dive" });
    }
  }

  private async callBridge<T>(cmd: string, params: Record<string, unknown> = {}, timeoutMs = 120_000): Promise<T> {
    const proc = this.proc;
    if (!proc || !this.ready || !proc.connected) {
      throw new Error("Screen Dive is not running.");
    }
    const id = this.nextId++;
    return new Promise<T>((resolveCall, rejectCall) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        rejectCall(new Error(`Screen Dive command '${cmd}' timed out.`));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: resolveCall as (value: unknown) => void,
        reject: rejectCall,
        timer,
      });
      proc.send({ id, cmd, params }, (err) => {
        if (err) {
          this.pending.delete(id);
          clearTimeout(timer);
          rejectCall(err);
        }
      });
    });
  }

  public async ensureStarted(): Promise<ScreenDiveState> {
    await this.ensureRunning(true);
    return this.getState();
  }

  public async openStudio(): Promise<ScreenDiveState> {
    await this.ensureRunning(false);
    await this.callBridge("showWindow", {}, 10_000);
    return this.getState();
  }

  public async setMode(mode: ScreenDiveMode): Promise<ScreenDiveState> {
    await this.ensureRunning(true);
    await this.callBridge("setMode", { mode }, 10_000);
    return this.getState();
  }

  public async setOverlayVisible(visible: boolean): Promise<ScreenDiveState> {
    await this.ensureRunning(true);
    await this.callBridge("setOverlayVisible", { visible }, 10_000);
    return this.getState();
  }

  public async setHudVisible(visible: boolean): Promise<ScreenDiveState> {
    await this.ensureRunning(true);
    await this.callBridge("setHudVisible", { visible }, 10_000);
    return this.getState();
  }

  public async setVoiceActive(active: boolean): Promise<ScreenDiveState> {
    await this.ensureRunning(true);
    await this.callBridge("setVoiceActive", { active }, 15_000);
    return this.getState();
  }

  public async emergencyStop(): Promise<ScreenDiveState> {
    if (this.proc && this.ready) {
      await this.callBridge("emergencyStop", { source: "spark_ui" }, 10_000);
    }
    return this.getState();
  }

  public async resetEmergencyStop(): Promise<ScreenDiveState> {
    await this.ensureRunning(true);
    await this.callBridge("resetEmergencyStop", {}, 10_000);
    return this.getState();
  }

  public async sendPrompt(input: ScreenDiveSendInput): Promise<ScreenDiveMessage> {
    await this.ensureRunning(true);
    const raw = await this.callBridge<unknown>(
      "assistantSend",
      {
        prompt: input.prompt,
        includeScreenshot: input.includeScreenshot !== false,
      },
      180_000,
    );
    const msg = normalizeMessage(raw);
    if (!msg) throw new Error("Invalid assistant response from Screen Dive.");
    if (!this.history.some((m) => m.id === msg.id)) {
      this.history = [...this.history, msg].slice(-100);
    }
    return msg;
  }

  public async stopAssistant(): Promise<ScreenDiveState> {
    if (this.proc && this.ready) {
      await this.callBridge("assistantStop", {}, 10_000);
    }
    return this.getState();
  }

  public async clearHistory(): Promise<void> {
    this.history = [];
    if (this.proc && this.ready) {
      await this.callBridge("assistantClear", {}, 10_000);
    }
  }

  public async updateSettings(patch: ScreenDiveSettingsPatch): Promise<ScreenDiveSettings> {
    this.syncSettingsFromDiskIfChanged();
    const hasNewSecret =
      Boolean(patch.ai?.apiKey?.trim()) ||
      Object.values(patch.providers ?? {}).some((providerPatch) => Boolean(providerPatch?.apiKey?.trim()));

    // Route new API keys through Screen Dive's own safeStorage so Spark never writes plaintext keys to disk.
    if (hasNewSecret && !(this.proc && this.ready)) {
      if (!this.isInstalled()) {
        throw new Error(this.missingRuntimeMessage());
      }
      await this.ensureRunning(true);
    }

    if (this.proc && this.ready) {
      const updated = await this.callBridge<unknown>("updateSettings", { partial: patch }, 10_000);
      this.rawSettings = mergeRawSettings(updated);
      this.emitState();
      return sanitizeSettings(this.rawSettings);
    }

    const nextProviders = { ...this.rawSettings.providers };
    if (patch.providers) {
      for (const id of SCREEN_DIVE_PROVIDER_IDS) {
        const providerPatch = patch.providers[id];
        if (providerPatch) {
          nextProviders[id] = applyProviderPatch(nextProviders[id], providerPatch);
        }
      }
    }
    const nextProviderId = patch.ai?.provider ?? this.rawSettings.ai.provider;
    const baseActive = nextProviders[nextProviderId];
    const nextActive = patch.ai ? applyProviderPatch(baseActive, patch.ai) : { ...baseActive };
    nextProviders[nextProviderId] = { ...nextActive };

    const nextPermissions: RawPermissions = {
      ...this.rawSettings.permissions,
      ...(patch.permissions ?? {}),
      sparkBridgeEnabled: false,
    };

    const merged: RawSettings = {
      ...this.rawSettings,
      ai: { provider: nextProviderId, ...nextActive },
      providers: nextProviders,
      permissions: nextPermissions,
      customInstructions: patch.customInstructions ?? this.rawSettings.customInstructions,
      accentColor: patch.accentColor ?? this.rawSettings.accentColor,
      overlayBgColor: patch.overlayBgColor ?? this.rawSettings.overlayBgColor,
      overlayTextColor: patch.overlayTextColor ?? this.rawSettings.overlayTextColor,
      voiceAutoSpeak: patch.voiceAutoSpeak ?? this.rawSettings.voiceAutoSpeak,
      defaultMonitorIndex: patch.defaultMonitorIndex ?? this.rawSettings.defaultMonitorIndex,
    };

    const diskPayload = {
      ...merged,
      ai: {
        provider: merged.ai.provider,
        model: merged.ai.model,
        baseUrl: merged.ai.baseUrl,
        apiKey: merged.ai.apiKey,
        supportsVision: merged.ai.supportsVision,
        temperature: merged.ai.temperature,
      },
      providers: Object.fromEntries(
        SCREEN_DIVE_PROVIDER_IDS.map((id) => {
          const cfg = merged.providers[id];
          return [
            id,
            {
              model: cfg.model,
              baseUrl: cfg.baseUrl,
              apiKey: cfg.apiKey,
              supportsVision: cfg.supportsVision,
              temperature: cfg.temperature,
            },
          ];
        }),
      ),
    };
    this.writeSettingsToDisk(diskPayload as RawSettings);
    this.rawSettings = merged;
    this.emitState();
    return sanitizeSettings(this.rawSettings);
  }

  public async resetSettings(): Promise<ScreenDiveSettings> {
    if (this.proc && this.ready) {
      const updated = await this.callBridge<unknown>("resetSettings", {}, 10_000);
      this.rawSettings = mergeRawSettings(updated);
    } else {
      this.rawSettings = defaultRawSettings();
      this.writeSettingsToDisk(this.rawSettings);
    }
    this.emitState();
    return sanitizeSettings(this.rawSettings);
  }

  public async listOllamaModels(baseUrl?: string): Promise<ScreenDiveOllamaStatus> {
    const resolvedBase = (baseUrl && baseUrl.trim()) || this.rawSettings.providers.ollama.baseUrl;
    if (this.proc && this.ready) {
      const res = await this.callBridge<unknown>("listOllamaModels", { baseUrl: resolvedBase }, 10_000);
      if (isRecord(res)) {
        return {
          available: Boolean(res.available),
          models: Array.isArray(res.models) ? res.models.filter((m): m is string => typeof m === "string") : [],
          ...(typeof res.error === "string" ? { error: res.error } : {}),
        };
      }
    }
    try {
      const url = `${resolvedBase.replace(/\/+$/, "")}/api/tags`;
      const response = await fetch(url, { signal: AbortSignal.timeout(4_000) });
      if (!response.ok) return { available: false, models: [], error: `HTTP ${response.status}` };
      const json: unknown = await response.json();
      const models =
        isRecord(json) && Array.isArray(json.models)
          ? json.models
              .map((item) => (isRecord(item) && typeof item.name === "string" ? item.name : null))
              .filter((name): name is string => name !== null)
          : [];
      return { available: true, models };
    } catch (err) {
      return { available: false, models: [], error: err instanceof Error ? err.message : "Ollama unreachable" };
    }
  }

  public async listProviderModels(input: ScreenDiveListModelsInput): Promise<ScreenDiveModelsResult> {
    const savedCfg = this.rawSettings.providers[input.provider];
    const requestedBase = input.baseUrl?.trim() || "";
    const baseUrl = requestedBase || savedCfg.baseUrl;
    const norm = (u: string) => u.trim().replace(/\/+$/, "").toLowerCase();
    const sameSavedEndpoint = !requestedBase || norm(requestedBase) === norm(savedCfg.baseUrl);
    const typedKey = input.apiKey?.trim() || "";
    const savedKeyIsOpaque =
      !typedKey &&
      sameSavedEndpoint &&
      (isEncryptedSecret(savedCfg.apiKey) || (savedCfg.hasApiKey && !savedCfg.apiKey.trim()));
    if (savedKeyIsOpaque && !(this.proc && this.ready) && this.isInstalled() && input.provider !== "ollama") {
      await this.ensureRunning(true);
    }
    const apiKey = typedKey || (sameSavedEndpoint && !isEncryptedSecret(savedCfg.apiKey) ? savedCfg.apiKey : "");
    if (this.proc && this.ready) {
      const res = await this.callBridge<unknown>(
        "listProviderModels",
        { provider: input.provider, baseUrl, apiKey },
        15_000,
      );
      if (isRecord(res)) {
        return {
          ok: Boolean(res.ok),
          models: Array.isArray(res.models) ? res.models.filter((m): m is string => typeof m === "string") : [],
          ...(typeof res.error === "string" ? { error: res.error } : {}),
        };
      }
    }
    if (savedKeyIsOpaque && input.provider !== "ollama") {
      return {
        ok: false,
        models: [],
        error: "Start Screen Dive or enter the API key to fetch models.",
      };
    }
    if (input.provider === "ollama") {
      const ol = await this.listOllamaModels(baseUrl);
      return { ok: ol.available, models: ol.models, ...(ol.error ? { error: ol.error } : {}) };
    }
    try {
      const cleanBase = baseUrl.replace(/\/+$/, "");
      if (input.provider === "gemini") {
        if (!apiKey) return { ok: false, models: [], error: "Gemini API key required." };
        const res = await fetch(`${cleanBase}/models?key=${encodeURIComponent(apiKey)}`, {
          signal: AbortSignal.timeout(8_000),
        });
        if (!res.ok) return { ok: false, models: [], error: `HTTP ${res.status}` };
        const json: unknown = await res.json();
        const models =
          isRecord(json) && Array.isArray(json.models)
            ? json.models
                .map((m) => (isRecord(m) && typeof m.name === "string" ? m.name.replace(/^models\//, "") : null))
                .filter((m): m is string => m !== null)
            : [];
        return { ok: true, models };
      }
      if (input.provider === "anthropic") {
        if (!apiKey) return { ok: false, models: [], error: "Anthropic API key required." };
        const res = await fetch(`${cleanBase}/models`, {
          headers: { "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
          signal: AbortSignal.timeout(8_000),
        });
        if (!res.ok) return { ok: false, models: [], error: `HTTP ${res.status}` };
        const json: unknown = await res.json();
        const models =
          isRecord(json) && Array.isArray(json.data)
            ? json.data
                .map((m) => (isRecord(m) && typeof m.id === "string" ? m.id : null))
                .filter((m): m is string => m !== null)
            : [];
        return { ok: true, models };
      }
      const headers: Record<string, string> = {};
      if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
      const res = await fetch(`${cleanBase}/models`, { headers, signal: AbortSignal.timeout(8_000) });
      if (!res.ok) return { ok: false, models: [], error: `HTTP ${res.status}` };
      const json: unknown = await res.json();
      const models =
        isRecord(json) && Array.isArray(json.data)
          ? json.data
              .map((m) => (isRecord(m) && typeof m.id === "string" ? m.id : null))
              .filter((m): m is string => m !== null)
          : [];
      return { ok: true, models };
    } catch (err) {
      return { ok: false, models: [], error: err instanceof Error ? err.message : "Could not fetch models" };
    }
  }

  public async stop(): Promise<void> {
    if (this.startTimer) {
      clearTimeout(this.startTimer);
      this.startTimer = null;
    }
    if (!this.proc) return;
    this.stopping = true;
    const proc = this.proc;
    try {
      if (this.ready) {
        await this.callBridge("shutdown", {}, 2_000);
      }
    } catch {
      // fall through to kill
    }
    for (const [, entry] of this.pending) {
      clearTimeout(entry.timer);
      entry.reject(new Error("Screen Dive closed."));
    }
    this.pending.clear();
    this.proc = null;
    this.ready = false;
    this.starting = false;
    this.stopping = false;
    this.startPromise = null;
    const killTimer = setTimeout(() => {
      try {
        if (!proc.killed) proc.kill();
      } catch {
        // ignore
      }
    }, 300);
    killTimer.unref();
  }
}
