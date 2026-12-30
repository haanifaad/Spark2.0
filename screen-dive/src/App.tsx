import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCcw, ShieldAlert, X } from 'lucide-react';
import type { AppSnapshotState, CaptureResult, NavSection } from './types/screendive';
import { ContinuousVoiceController } from './services/continuousVoice';
import { Sidebar } from './components/Sidebar';
import { Titlebar } from './components/Titlebar';
import { AnnotationEditor } from './components/AnnotationEditor';
import { CommandPalette } from './components/CommandPalette';
import { ShortcutsModal } from './components/ShortcutsModal';
import type { SdTheme } from './components/ui';
import { HomeView } from './views/HomeView';
import { LiveView } from './views/LiveView';
import { AssistantView } from './views/AssistantView';
import { ControlView } from './views/ControlView';
import { WorkflowsView } from './views/WorkflowsView';
import { RecorderView } from './views/RecorderView';
import { InspectorView } from './views/InspectorView';
import { SessionsView } from './views/SessionsView';
import { ExtensionsView } from './views/ExtensionsView';
import { SettingsView } from './views/SettingsView';

type ToastTone = 'info' | 'success' | 'warn' | 'danger';
type ToastItem = {
  id: number;
  message: string;
  tone: ToastTone;
  sticky?: boolean;
};

const VALID_SECTIONS: NavSection[] = [
  'home',
  'live',
  'assistant',
  'control',
  'workflows',
  'recorder',
  'inspector',
  'sessions',
  'extensions',
  'settings',
];

function readStored<T>(key: string, fallback: T, validate?: (val: unknown) => val is T): T {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    const parsed = JSON.parse(raw) as unknown;
    if (!validate || validate(parsed)) return parsed as T;
  } catch {
    // ignore storage errors
  }
  return fallback;
}

function writeStored(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage errors
  }
}

export function App() {
  const [section, setSection] = useState<NavSection>(() =>
    readStored<NavSection>('sd-active-section', 'home', (v): v is NavSection =>
      typeof v === 'string' && VALID_SECTIONS.includes(v as NavSection)
    )
  );
  const [state, setState] = useState<AppSnapshotState | null>(null);
  const [pendingPrompt, setPendingPrompt] = useState('');
  const [annotateCap, setAnnotateCap] = useState<CaptureResult | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [previewPaused, setPreviewPaused] = useState<boolean>(() =>
    readStored('sd-preview-paused', false, (v): v is boolean => typeof v === 'boolean')
  );
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    const stored = readStored<boolean | null>('sd-sidebar-collapsed', null, (v): v is boolean | null =>
      v === null || typeof v === 'boolean'
    );
    if (stored !== null) return stored;
    return typeof window !== 'undefined' && window.innerWidth < 960;
  });
  const [theme, setTheme] = useState<SdTheme>(() => {
    try {
      const saved = localStorage.getItem('sd-theme');
      if (saved === 'light' || saved === 'high-contrast' || saved === 'dark') return saved;
    } catch {
      // ignore storage errors
    }
    return 'dark';
  });

  const voiceRef = useRef<ContinuousVoiceController | null>(null);
  const toastIdRef = useRef(0);
  const toastTimersRef = useRef<Map<number, number>>(new Map());
  const monitorRestoredRef = useRef(false);

  const dismissToast = useCallback((id: number) => {
    const timer = toastTimersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback(
    (message: string, tone: ToastTone = 'info', sticky = false) => {
      const id = ++toastIdRef.current;
      setToasts((prev) => [...prev.slice(-3), { id, message, tone, sticky }]);
      if (!sticky) {
        const timer = window.setTimeout(() => {
          toastTimersRef.current.delete(id);
          setToasts((prev) => prev.filter((t) => t.id !== id));
        }, tone === 'danger' ? 6000 : 3200);
        toastTimersRef.current.set(id, timer);
      }
    },
    []
  );

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem('sd-theme', theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  useEffect(() => {
    writeStored('sd-active-section', section);
  }, [section]);

  useEffect(() => {
    writeStored('sd-preview-paused', previewPaused);
  }, [previewPaused]);

  useEffect(() => {
    writeStored('sd-sidebar-collapsed', sidebarCollapsed);
  }, [sidebarCollapsed]);

  useEffect(() => {
    if (state?.activeMonitorIndex !== undefined) {
      if (!monitorRestoredRef.current) {
        monitorRestoredRef.current = true;
        const savedMonitor = readStored<number | null>('sd-active-monitor', null, (v): v is number | null =>
          v === null || typeof v === 'number'
        );
        if (
          savedMonitor !== null &&
          state.monitors &&
          savedMonitor >= 0 &&
          savedMonitor < state.monitors.length &&
          savedMonitor !== state.activeMonitorIndex
        ) {
          void window.screenDive.setActiveMonitor(savedMonitor);
        }
      } else {
        writeStored('sd-active-monitor', state.activeMonitorIndex);
      }
    }
  }, [state?.activeMonitorIndex, state?.monitors]);

  // Auto-collapse sidebar on narrow viewports
  useEffect(() => {
    const onResize = () => {
      if (window.innerWidth < 960) {
        setSidebarCollapsed(true);
      }
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Global keyboard shortcuts: Ctrl+K (palette), ? (cheat sheet)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inEditable =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShortcutsOpen(false);
        setPaletteOpen((prev) => !prev);
        return;
      }
      if (!inEditable && !e.ctrlKey && !e.metaKey && !e.altKey && e.key === '?') {
        e.preventDefault();
        setPaletteOpen(false);
        setShortcutsOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    const vc = new ContinuousVoiceController();
    voiceRef.current = vc;
    window.screenDive.getState().then(setState).catch(() => {});
    const offState = window.screenDive.onStateChange(setState);
    const offStop = window.screenDive.onEmergencyStop((src) => {
      notify(`EMERGENCY STOP triggered (${src}). Actions & voice paused.`, 'danger', true);
    });
    const offRedirect = window.screenDive.onRedirectNotice((txt) => {
      notify(`Live redirect queued: ${txt}`, 'info');
    });
    const offVoiceCtrl = window.screenDive.onVoiceControl((cmd) => {
      if (cmd.active && cmd.engine !== 'offline-sapi') {
        vc.updateConfig(cmd.engine, cmd.silenceMs);
        vc.start(cmd.engine, cmd.silenceMs).catch((err) => {
          const msg = err instanceof Error ? err.message : 'Microphone unavailable';
          notify(`Mic error: ${msg}`, 'warn');
          void window.screenDive.voiceSetActive(false);
        });
      } else {
        vc.stop();
      }
    });
    const offNav = window.screenDive.onNavigate(setSection);
    return () => {
      vc.stop();
      offState();
      offStop();
      offRedirect();
      offVoiceCtrl();
      offNav();
      for (const timer of toastTimersRef.current.values()) {
        window.clearTimeout(timer);
      }
      toastTimersRef.current.clear();
    };
  }, [notify]);

  const handleQuickPrompt = (prompt: string) => {
    setPendingPrompt(prompt);
    setSection('assistant');
  };

  const handleCaptureToEditor = async () => {
    const cap = await window.screenDive.captureScreen({
      monitorIndex: state?.activeMonitorIndex ?? 0,
      format: 'png',
    });
    if (cap.redacted) {
      notify(`Capture shielded: ${cap.redactReason}`, 'warn');
      return;
    }
    setAnnotateCap(cap);
  };

  const handleToggleSession = async () => {
    if (state?.sessionActive) {
      const ended = await window.screenDive.stopSession();
      if (ended) notify(`Session saved: ${ended.title}`, 'success');
    } else {
      const started = await window.screenDive.startSession();
      notify(`Session started: ${started.title}`, 'success');
    }
  };

  const saveAnnotated = async (dataUrl: string, label: string, width: number, height: number) => {
    const saved = await window.screenDive.saveScreenshot(
      label,
      dataUrl,
      width,
      height,
      state?.activeMonitorIndex ?? 0
    );
    setAnnotateCap(null);
    notify(`Saved annotated screenshot: ${saved.filename}`, 'success');
  };

  const modeBorderCls =
    state?.emergencyStopped
      ? 'ring-2 ring-inset ring-[var(--sd-danger)]'
      : state?.mode === 'control'
        ? 'ring-2 ring-inset ring-[var(--sd-amber)]/65'
        : state?.mode === 'automate'
          ? 'ring-2 ring-inset ring-[var(--sd-mint)]/65'
          : '';

  const toastToneCls: Record<ToastTone, string> = {
    info: 'border-[var(--sd-border-strong)] text-[var(--sd-text)]',
    success: 'border-[var(--sd-mint)]/55 text-[var(--sd-mint-text)]',
    warn: 'border-[var(--sd-amber)]/55 text-[var(--sd-amber-text)]',
    danger: 'border-[var(--sd-danger)]/70 text-[var(--sd-danger-text)]',
  };

  return (
    <div className={`h-screen w-screen flex sd-app-bg text-[var(--sd-text)] overflow-hidden ${modeBorderCls}`}>
      <Sidebar
        active={section}
        onSelect={setSection}
        overlayVisible={Boolean(state?.overlayVisible)}
        onToggleOverlay={() => void window.screenDive.setOverlayVisible(!state?.overlayVisible)}
        localOnly={Boolean(state?.settings.permissions.localProcessingOnly)}
        theme={theme}
        onSetTheme={setTheme}
        collapsed={sidebarCollapsed}
        onToggleCollapsed={() => setSidebarCollapsed((c) => !c)}
        onOpenCommandPalette={() => setPaletteOpen(true)}
        onOpenShortcuts={() => setShortcutsOpen(true)}
      />

      <div className="flex-1 min-w-0 flex flex-col h-full">
        <Titlebar
          state={state}
          theme={theme}
          onSetTheme={setTheme}
          onSetMode={(m) => void window.screenDive.setMode(m)}
          onEmergencyStop={() => void window.screenDive.triggerEmergencyStop('titlebar')}
          onResetStop={() => void window.screenDive.resetEmergencyStop()}
          onToggleHud={() => void window.screenDive.setHudVisible(!state?.hudVisible)}
          onToggleSession={() => void handleToggleSession()}
        />

        {state?.emergencyStopped && (
          <div
            role="alert"
            className="shrink-0 px-5 py-2.5 bg-[var(--sd-danger-soft)] border-b border-[var(--sd-danger)]/45 flex flex-wrap items-center justify-between gap-3 text-xs"
          >
            <div className="flex items-center gap-2 text-[var(--sd-danger-text)]">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>
                <strong>Emergency Stop Active:</strong> Mouse/keyboard control, active workflows, and live voice actions are paused. Clicking Reset Stop returns Screen Dive to <strong>{state.mode}</strong> mode.
              </span>
            </div>
            <button
              type="button"
              onClick={() => void window.screenDive.resetEmergencyStop()}
              className="h-7 px-3 rounded-lg bg-[var(--sd-mint)] text-[var(--sd-text-on-accent)] font-bold inline-flex items-center gap-1.5 cursor-pointer hover:opacity-90"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Stop
            </button>
          </div>
        )}

        <main className="sd-main-surface flex-1 min-h-0 overflow-y-auto p-5">
          {/* Contextual sub-navigation tabs for consolidated areas */}
          {(section === 'home' || section === 'live' || section === 'assistant') && (
            <div role="tablist" aria-label="Workspace views" className="mb-4 inline-flex items-center gap-1 p-1 rounded-xl bg-[var(--sd-inset)] border border-[var(--sd-border-subtle)]">
              {(
                [
                  { id: 'home', label: 'Overview' },
                  { id: 'live', label: 'Live View' },
                  { id: 'assistant', label: 'AI Assistant' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={section === tab.id}
                  onClick={() => setSection(tab.id)}
                  className={`sd-tactile px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition ${
                    section === tab.id
                      ? 'bg-[var(--sd-panel-hover)] text-[var(--sd-text)] border border-[var(--sd-border-strong)]'
                      : 'text-[var(--sd-text-muted)] hover:text-[var(--sd-text)] border border-transparent'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}
          {(section === 'workflows' || section === 'control' || section === 'recorder') && (
            <div role="tablist" aria-label="Automate views" className="mb-4 inline-flex items-center gap-1 p-1 rounded-xl bg-[var(--sd-inset)] border border-[var(--sd-border-subtle)]">
              {(
                [
                  { id: 'workflows', label: 'Workflows' },
                  { id: 'control', label: 'Control' },
                  { id: 'recorder', label: 'Recorder' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={section === tab.id}
                  onClick={() => setSection(tab.id)}
                  className={`sd-tactile px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition ${
                    section === tab.id
                      ? 'bg-[var(--sd-panel-hover)] text-[var(--sd-text)] border border-[var(--sd-border-strong)]'
                      : 'text-[var(--sd-text-muted)] hover:text-[var(--sd-text)] border border-transparent'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}
          {(section === 'inspector' || section === 'extensions') && (
            <div role="tablist" aria-label="Inspect views" className="mb-4 inline-flex items-center gap-1 p-1 rounded-xl bg-[var(--sd-inset)] border border-[var(--sd-border-subtle)]">
              {(
                [
                  { id: 'inspector', label: 'Inspector' },
                  { id: 'extensions', label: 'Extensions' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={section === tab.id}
                  onClick={() => setSection(tab.id)}
                  className={`sd-tactile px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition ${
                    section === tab.id
                      ? 'bg-[var(--sd-panel-hover)] text-[var(--sd-text)] border border-[var(--sd-border-strong)]'
                      : 'text-[var(--sd-text-muted)] hover:text-[var(--sd-text)] border border-transparent'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}
          {section === 'home' && (
            <HomeView
              state={state}
              onNavigate={setSection}
              onQuickPrompt={handleQuickPrompt}
              onCapture={() => void handleCaptureToEditor()}
              previewPaused={previewPaused}
              onTogglePreviewPaused={() => setPreviewPaused((p) => !p)}
            />
          )}
          {section === 'live' && <LiveView state={state} onAnnotateCapture={setAnnotateCap} />}
          {section === 'assistant' && (
            <AssistantView
              state={state}
              pendingPrompt={pendingPrompt}
              onClearPendingPrompt={() => setPendingPrompt('')}
              onNavigate={setSection}
            />
          )}
          {section === 'control' && <ControlView state={state} />}
          {section === 'workflows' && <WorkflowsView state={state} />}
          {section === 'recorder' && <RecorderView state={state} onAnnotateCapture={setAnnotateCap} />}
          {section === 'inspector' && <InspectorView state={state} />}
          {section === 'sessions' && <SessionsView />}
          {section === 'extensions' && <ExtensionsView />}
          {section === 'settings' && <SettingsView state={state} />}
        </main>
      </div>

      {annotateCap && (
        <AnnotationEditor
          imageUrl={annotateCap.dataUrl}
          onSave={(d, l, w, h) => void saveAnnotated(d, l, w, h)}
          onClose={() => setAnnotateCap(null)}
        />
      )}

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        state={state}
        onNavigate={setSection}
        onSetMode={(m) => void window.screenDive.setMode(m)}
        onSetTheme={setTheme}
        onToggleVoice={() => void window.screenDive.voiceSetActive(!state?.voiceActive)}
        onTogglePreviewPaused={() => setPreviewPaused((p) => !p)}
        previewPaused={previewPaused}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        onQuickPrompt={handleQuickPrompt}
      />

      <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />

      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="fixed bottom-5 right-5 z-50 flex flex-col gap-2 max-w-sm"
        >
          {toasts.map((t) => (
            <div
              key={t.id}
              role={t.tone === 'danger' ? 'alert' : 'status'}
              className={`sd-toast-slide flex items-start justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-[var(--sd-panel)] border text-xs font-medium sd-overlay-blur ${toastToneCls[t.tone]}`}
            >
              <span>{t.message}</span>
              <button
                type="button"
                aria-label="Dismiss notification"
                onClick={() => dismissToast(t.id)}
                className="text-[var(--sd-text-muted)] hover:text-[var(--sd-text)] cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
