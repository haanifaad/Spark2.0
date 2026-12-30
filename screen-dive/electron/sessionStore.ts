import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import {
  AiProviderId,
  AppSettings,
  SavedScreenshot,
  SessionRecord,
  WorkflowDefinition,
} from '../src/types/screendive';
import { DEFAULT_PERMISSIONS } from './securityManager';
import {
  DEFAULT_BASE_URLS,
  DEFAULT_GEMINI_MODEL,
  DEFAULT_PROVIDER_MODELS,
  DEPRECATED_GEMINI_MODELS,
} from './modelConfig';
import { decryptSecret, encryptSecret, type SecretCodec } from './secretCodec';

export function createDefaultSettings(): AppSettings {
  return {
    ai: {
      provider: 'ollama',
      model: DEFAULT_PROVIDER_MODELS.ollama,
      baseUrl: DEFAULT_BASE_URLS.ollama,
      apiKey: '',
      supportsVision: false,
      temperature: 0.25,
    },
    providers: {
      ollama: { model: DEFAULT_PROVIDER_MODELS.ollama, baseUrl: DEFAULT_BASE_URLS.ollama, apiKey: '', supportsVision: false, temperature: 0.25 },
      openai: { model: DEFAULT_PROVIDER_MODELS.openai, baseUrl: DEFAULT_BASE_URLS.openai, apiKey: '', supportsVision: true, temperature: 0.25 },
      anthropic: { model: DEFAULT_PROVIDER_MODELS.anthropic, baseUrl: DEFAULT_BASE_URLS.anthropic, apiKey: '', supportsVision: true, temperature: 0.25 },
      gemini: { model: DEFAULT_PROVIDER_MODELS.gemini, baseUrl: DEFAULT_BASE_URLS.gemini, apiKey: '', supportsVision: true, temperature: 0.2 },
      openrouter: { model: DEFAULT_PROVIDER_MODELS.openrouter, baseUrl: DEFAULT_BASE_URLS.openrouter, apiKey: '', supportsVision: true, temperature: 0.25 },
      deepseek: { model: DEFAULT_PROVIDER_MODELS.deepseek, baseUrl: DEFAULT_BASE_URLS.deepseek, apiKey: '', supportsVision: false, temperature: 0.25 },
      custom: { model: DEFAULT_PROVIDER_MODELS.custom, baseUrl: DEFAULT_BASE_URLS.custom, apiKey: '', supportsVision: false, temperature: 0.25 },
    },
    permissions: { ...DEFAULT_PERMISSIONS },
    customInstructions: '',
    accentColor: '#2ce6f5',
    overlayBgColor: '#060f1d',
    overlayTextColor: '#eaf4ff',
    voiceAutoSpeak: false,
    defaultMonitorIndex: 0,
  };
}

export function createSeedWorkflows(): WorkflowDefinition[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'tpl-morning-workspace',
      name: 'Morning Workspace Arrange',
      description: 'Arranges open desktop windows into a clean Focus + Sidebar layout and highlights the active desktop.',
      category: 'Productivity',
      variables: { layout: 'focus_sidebar' },
      steps: [
        { id: 's1', type: 'arrange_windows', label: 'Arrange windows (Focus + Sidebar)', params: { layout: '{{layout}}' }, onError: 'abort', retries: 0 },
        { id: 's2', type: 'wait', label: 'Pause briefly', params: { ms: 400 }, onError: 'skip', retries: 0 },
        { id: 's3', type: 'screenshot', label: 'Capture workspace overview', params: { label: 'Workspace Ready' }, onError: 'skip', retries: 0 },
        { id: 's4', type: 'notify', label: 'Show completion overlay', params: { message: 'Workspace organized' }, onError: 'skip', retries: 0 },
      ],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'tpl-ocr-scan',
      name: 'Quick Screen Text Audit',
      description: 'Captures a snapshot, runs offline Windows OCR, and logs visible text for inspection.',
      category: 'Intelligence',
      variables: {},
      steps: [
        { id: 's1', type: 'screenshot', label: 'Capture active monitor', params: { label: 'OCR Audit Frame' }, onError: 'abort', retries: 0 },
        { id: 's2', type: 'ocr_extract', label: 'Run offline OCR scan', params: { saveToVar: 'lastOcr' }, onError: 'abort', retries: 1 },
        { id: 's3', type: 'notify', label: 'Announce OCR completion', params: { message: 'Offline OCR scan complete' }, onError: 'skip', retries: 0 },
      ],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'tpl-wait-error-dialog',
      name: 'Error Watch & Highlight',
      description: 'Checks if common error text appears on screen and flags a teaching callout when visible.',
      category: 'Developer',
      variables: { keyword: 'Error' },
      steps: [
        { id: 's1', type: 'if_text_visible', label: 'Check if "{{keyword}}" is visible', params: { text: '{{keyword}}' }, onError: 'skip', retries: 0 },
        { id: 's2', type: 'annotate', label: 'Show alert badge on screen', params: { x: 180, y: 120, label: 'Error detected on screen' }, onError: 'skip', retries: 0 },
        { id: 's3', type: 'screenshot', label: 'Capture evidence screenshot', params: { label: 'Error Snapshot' }, onError: 'skip', retries: 0 },
      ],
      createdAt: now,
      updatedAt: now,
    },
  ];
}

export class SessionStore {
  public readonly dataDir: string;
  public readonly sessionsDir: string;
  public readonly screenshotsDir: string;
  public readonly recordingsDir: string;
  public readonly settingsPath: string;
  public readonly workflowsPath: string;
  private readonly secretCodec?: SecretCodec;

  constructor(userDataDir: string, secretCodec?: SecretCodec) {
    this.dataDir = path.join(userDataDir, 'ScreenDiveData');
    this.sessionsDir = path.join(this.dataDir, 'sessions');
    this.screenshotsDir = path.join(this.dataDir, 'screenshots');
    this.recordingsDir = path.join(this.dataDir, 'recordings');
    this.settingsPath = path.join(this.dataDir, 'settings.json');
    this.workflowsPath = path.join(this.dataDir, 'workflows.json');
    this.secretCodec = secretCodec;

    for (const d of [this.dataDir, this.sessionsDir, this.screenshotsDir, this.recordingsDir]) {
      fs.mkdirSync(d, { recursive: true });
    }
  }

  public loadSettings(): AppSettings {
    const defaults = createDefaultSettings();
    try {
      if (fs.existsSync(this.settingsPath)) {
        const raw = JSON.parse(fs.readFileSync(this.settingsPath, 'utf8')) as Partial<AppSettings>;
        const mergedProviders = { ...defaults.providers } as Record<AiProviderId, AppSettings['providers']['ollama']>;
        let needsMigration = false;
        let decryptFailed = false;
        if (raw.providers) {
          (Object.keys(defaults.providers) as AiProviderId[]).forEach((k) => {
            if (raw.providers && raw.providers[k]) {
              const merged = { ...defaults.providers[k], ...raw.providers[k] };
              const dec = decryptSecret(merged.apiKey, this.secretCodec);
              merged.apiKey = dec.value;
              if (dec.needsMigration) needsMigration = true;
              if (dec.decryptFailed) decryptFailed = true;
              mergedProviders[k] = merged;
            }
          });
        }
        // Migrate deprecated Gemini 2.5 model IDs automatically
        if (mergedProviders.gemini && DEPRECATED_GEMINI_MODELS.has(mergedProviders.gemini.model)) {
          mergedProviders.gemini.model = DEFAULT_GEMINI_MODEL;
        }
        const loadedProvider = (raw.ai?.provider && mergedProviders[raw.ai.provider])
          ? raw.ai.provider
          : defaults.ai.provider;
        const rawAiKey = raw.ai?.apiKey;
        const loadedAi = {
          ...defaults.ai,
          ...mergedProviders[loadedProvider],
          ...(raw.ai || {}),
          provider: loadedProvider,
        };
        if (rawAiKey !== undefined) {
          const decAi = decryptSecret(rawAiKey, this.secretCodec);
          loadedAi.apiKey = decAi.value;
          if (decAi.needsMigration) needsMigration = true;
          if (decAi.decryptFailed) decryptFailed = true;
        }
        if (loadedAi.provider === 'gemini' && DEPRECATED_GEMINI_MODELS.has(loadedAi.model)) {
          loadedAi.model = DEFAULT_GEMINI_MODEL;
        }
        mergedProviders[loadedProvider] = {
          model: loadedAi.model,
          baseUrl: loadedAi.baseUrl,
          apiKey: loadedAi.apiKey,
          supportsVision: loadedAi.supportsVision,
          temperature: loadedAi.temperature,
        };
        const perms = {
          ...defaults.permissions,
          ...(raw.permissions || {}),
          sparkBridgeEnabled: false as const,
        };
        if (!raw.permissions?.confirmMode) {
          perms.confirmMode = raw.permissions?.requireActionConfirmation ? 'all' : 'matters';
        }
        const result: AppSettings = {
          ...defaults,
          ...raw,
          ai: loadedAi,
          providers: mergedProviders,
          permissions: perms,
        };
        // Automatically migrate legacy plaintext API keys to safeStorage on disk.
        if (needsMigration && !decryptFailed && this.secretCodec?.isAvailable()) {
          try {
            this.saveSettings(result);
          } catch {
            // non-fatal migration error
          }
        }
        return result;
      }
    } catch {
      // ignore corrupted settings and revert safely
    }
    return defaults;
  }

  public saveSettings(settings: AppSettings): void {
    const encryptedProviders = { ...settings.providers } as Record<AiProviderId, AppSettings['providers']['ollama']>;
    for (const k of Object.keys(encryptedProviders) as AiProviderId[]) {
      const cfg = encryptedProviders[k];
      encryptedProviders[k] = {
        ...cfg,
        apiKey: encryptSecret(cfg.apiKey, this.secretCodec),
      };
    }
    const sanitized: AppSettings = {
      ...settings,
      ai: {
        ...settings.ai,
        apiKey: encryptSecret(settings.ai.apiKey, this.secretCodec),
      },
      providers: encryptedProviders,
      permissions: { ...settings.permissions, sparkBridgeEnabled: false },
    };
    const tmpPath = `${this.settingsPath}.${process.pid}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(sanitized, null, 2), 'utf8');
    fs.renameSync(tmpPath, this.settingsPath);
  }

  public listWorkflows(): WorkflowDefinition[] {
    try {
      if (fs.existsSync(this.workflowsPath)) {
        const arr = JSON.parse(fs.readFileSync(this.workflowsPath, 'utf8')) as WorkflowDefinition[];
        if (Array.isArray(arr)) return arr;
      }
    } catch {
      // fall back to seeds
    }
    const seeds = createSeedWorkflows();
    this.saveWorkflows(seeds);
    return seeds;
  }

  public saveWorkflows(list: WorkflowDefinition[]): void {
    fs.writeFileSync(this.workflowsPath, JSON.stringify(list, null, 2), 'utf8');
  }

  public saveSession(session: SessionRecord): void {
    if (session.privateSession) return; // Zero disk persistence in Private Session Mode
    const file = path.join(this.sessionsDir, `${path.basename(session.id)}.json`);
    const slim: SessionRecord = {
      ...session,
      screenshots: session.screenshots.map((s) => ({ ...s, dataUrl: undefined })),
    };
    fs.writeFileSync(file, JSON.stringify(slim, null, 2), 'utf8');
  }

  public listSessions(): SessionRecord[] {
    const out: SessionRecord[] = [];
    try {
      const files = fs.readdirSync(this.sessionsDir).filter((f) => f.endsWith('.json'));
      for (const f of files) {
        try {
          const parsed = JSON.parse(fs.readFileSync(path.join(this.sessionsDir, f), 'utf8')) as SessionRecord;
          out.push(parsed);
        } catch {
          // skip unreadable file
        }
      }
    } catch {
      // ignore
    }
    return out.sort((a, b) => (b.startedAt || '').localeCompare(a.startedAt || ''));
  }

  public getSession(id: string): SessionRecord | null {
    const file = path.join(this.sessionsDir, `${path.basename(id)}.json`);
    if (!fs.existsSync(file)) return null;
    try {
      const s = JSON.parse(fs.readFileSync(file, 'utf8')) as SessionRecord;
      // Rehydrate small screenshot dataUrls if present on disk
      const allowedRoot = path.resolve(this.screenshotsDir) + path.sep;
      const screenshots = Array.isArray(s.screenshots) ? s.screenshots : [];
      s.screenshots = screenshots.map((shot) => {
        if (shot.path && fs.existsSync(shot.path)) {
          const resolved = path.resolve(shot.path);
          if (!resolved.startsWith(allowedRoot)) {
            return { ...shot, path: '', dataUrl: undefined };
          }
          try {
            const buf = fs.readFileSync(resolved);
            const ext = path.extname(resolved).toLowerCase() === '.png' ? 'image/png' : 'image/jpeg';
            return { ...shot, dataUrl: `data:${ext};base64,${buf.toString('base64')}` };
          } catch {
            return shot;
          }
        }
        return shot;
      });
      s.events = Array.isArray(s.events) ? s.events : [];
      s.bookmarks = Array.isArray(s.bookmarks) ? s.bookmarks : [];
      s.tags = Array.isArray(s.tags) ? s.tags : [];
      return s;
    } catch {
      return null;
    }
  }

  public deleteSession(id: string): boolean {
    const file = path.join(this.sessionsDir, `${path.basename(id)}.json`);
    if (fs.existsSync(file)) {
      fs.unlinkSync(file);
      return true;
    }
    return false;
  }

  public saveScreenshotFile(
    label: string,
    dataUrl: string,
    width: number,
    height: number,
    monitorIndex: number,
    privateMode: boolean
  ): SavedScreenshot {
    const id = crypto.randomUUID();
    const safeLabel = label.replace(/[^a-z0-9-_]+/gi, '_').slice(0, 32) || 'capture';
    const isPng = dataUrl.startsWith('data:image/png');
    const ext = isPng ? 'png' : 'jpg';
    const filename = `${Date.now()}_${safeLabel}.${ext}`;
    const fullPath = path.join(this.screenshotsDir, filename);

    if (!privateMode) {
      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
      fs.writeFileSync(fullPath, Buffer.from(base64, 'base64'));
    }

    return {
      id,
      filename,
      path: privateMode ? '' : fullPath,
      dataUrl,
      timestamp: new Date().toISOString(),
      label,
      monitorIndex,
      width,
      height,
    };
  }

  public saveRecordingFile(
    buffer: Buffer,
    mimeType: string,
    privateMode = false
  ): { path: string; filename: string; byteSize: number } {
    const ext = mimeType.includes('mp4') ? 'mp4' : 'webm';
    const filename = `screendive_${Date.now()}.${ext}`;
    if (privateMode) {
      return { path: '', filename, byteSize: buffer.length };
    }
    const fullPath = path.join(this.recordingsDir, filename);
    fs.writeFileSync(fullPath, buffer);
    return { path: fullPath, filename, byteSize: buffer.length };
  }
}
