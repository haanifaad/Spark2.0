import React, { useEffect, useRef, useState } from 'react';
import {
  Bot,
  Eye,
  Maximize2,
  MicOff,
  Minus,
  MousePointerClick,
  PictureInPicture2,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
  Square,
  Workflow,
  X,
} from 'lucide-react';
import type { AppSnapshotState, InteractionMode } from '../types/screendive';
import { Pill, type SdTheme } from './ui';

export function Titlebar({
  state,
  theme,
  onSetTheme,
  onSetMode,
  onEmergencyStop,
  onResetStop,
  onToggleHud,
  onToggleSession,
}: {
  state: AppSnapshotState | null;
  theme: SdTheme;
  onSetTheme: (t: SdTheme) => void;
  onSetMode: (m: InteractionMode) => void;
  onEmergencyStop: () => void;
  onResetStop: () => void;
  onToggleHud: () => void;
  onToggleSession: () => void;
}) {
  const mode = state?.mode ?? 'observe';
  const stopped = state?.emergencyStopped ?? false;
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  const modes: Array<{ id: InteractionMode; label: string; hint: string; icon: React.ComponentType<{ className?: string }>; activeCls: string }> = [
    { id: 'observe', label: 'Observe', hint: 'Read, OCR, and explain only — zero actions', icon: Eye, activeCls: 'bg-[var(--sd-cyan-soft)] text-[var(--sd-cyan-text)] border-[var(--sd-border-strong)]' },
    { id: 'control', label: 'Control', hint: 'Authorized clicks, typing, and window control', icon: MousePointerClick, activeCls: 'bg-[var(--sd-amber-soft)] text-[var(--sd-amber-text)] border-[var(--sd-amber)]/45' },
    { id: 'automate', label: 'Automate', hint: 'Supervised multi-step desktop workflows', icon: Workflow, activeCls: 'bg-[var(--sd-mint-soft)] text-[var(--sd-mint-text)] border-[var(--sd-mint)]/45' },
  ];

  const hasSecondaryAlert = Boolean(state?.assistantRunning || state?.activeWindow?.sensitive);

  return (
    <header className="sd-drag h-12 shrink-0 px-3.5 border-b border-[var(--sd-border)] bg-[var(--sd-titlebar)] flex items-center justify-between gap-2.5 select-none">
      {/* Left: concise session status */}
      <div className="sd-no-drag flex items-center gap-2 min-w-0">
        <button
          type="button"
          onClick={onToggleSession}
          title={state?.sessionActive ? 'Stop active session' : 'Start independent session'}
          className={`flex items-center gap-2 h-7 px-2.5 rounded-full text-[11px] font-medium border transition cursor-pointer whitespace-nowrap ${
            state?.sessionActive
              ? 'bg-[var(--sd-mint-soft)] border-[var(--sd-mint)]/40 text-[var(--sd-mint-text)]'
              : 'bg-[var(--sd-panel)] border-[var(--sd-border-subtle)] text-[var(--sd-text-dim)] hover:border-[var(--sd-border-strong)] hover:text-[var(--sd-text)]'
          }`}
        >
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              state?.sessionActive ? 'bg-[var(--sd-mint)] text-[var(--sd-mint)] sd-radar-dot' : 'bg-[var(--sd-cyan)]'
            }`}
          />
          {state?.sessionActive ? 'Live' : 'Ready'}
        </button>

        {state?.assistantRunning && (
          <span className="hidden md:inline-flex">
            <Pill tone="cyan" dot>
              <Bot className="w-3 h-3" />
              Working
            </Pill>
          </span>
        )}

        {state?.activeWindow?.sensitive && (
          <span className="hidden lg:inline-flex">
            <Pill tone="amber" dot>
              <ShieldAlert className="w-3 h-3" />
              Shielded
            </Pill>
          </span>
        )}
      </div>

      {/* Center: Observe / Control / Automate mode switcher */}
      <div className="sd-no-drag flex items-center gap-1 p-0.5 rounded-full bg-[var(--sd-inset)] border border-[var(--sd-border-subtle)] shrink-0">
        {modes.map((m) => {
          const Icon = m.icon;
          const active = mode === m.id;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => onSetMode(m.id)}
              title={m.hint}
              aria-pressed={active}
              className={`flex items-center gap-1.5 h-6 px-2.5 rounded-full text-[11px] font-semibold border transition cursor-pointer whitespace-nowrap ${
                active ? m.activeCls : 'border-transparent text-[var(--sd-text-muted)] hover:text-[var(--sd-text)]'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">{m.label}</span>
            </button>
          );
        })}
      </div>

      {/* Right: Voice, Controls Popover (HUD + Status + Theme), Emergency Stop, Window controls */}
      <div className="sd-no-drag flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={() => void window.screenDive.voiceSetActive(!state?.voiceActive)}
          title={state?.voiceActive ? 'Mute continuous voice (Ctrl+Shift+M)' : 'Unmute continuous hands-free voice (Ctrl+Shift+M)'}
          aria-pressed={Boolean(state?.voiceActive)}
          className={`h-7 px-2.5 rounded-lg flex items-center gap-1.5 text-[11px] font-medium border transition cursor-pointer whitespace-nowrap ${
            state?.voiceActive
              ? state?.voiceSpeaking
                ? 'bg-[var(--sd-mint-soft)] border-[var(--sd-mint)]/60 text-[var(--sd-mint-text)]'
                : 'bg-[var(--sd-cyan-soft)] border-[var(--sd-border-strong)] text-[var(--sd-cyan-text)]'
              : 'bg-[var(--sd-panel)] border-[var(--sd-border-subtle)] text-[var(--sd-text-dim)] hover:text-[var(--sd-text)]'
          }`}
        >
          {state?.voiceActive ? (
            <span className="sd-eq-bars" aria-hidden="true">
              <span />
              <span />
              <span />
            </span>
          ) : (
            <MicOff className="w-3.5 h-3.5" />
          )}
          <span className="hidden md:inline">
            {state?.voiceActive ? (state?.voiceSpeaking ? 'Hearing' : 'Voice') : 'Mute'}
          </span>
        </button>

        {/* Secondary controls popover keeps the titlebar uncluttered */}
        <div ref={menuRef} className="relative">
          <button
            type="button"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-label="Quick controls"
            title="HUD, status & theme controls"
            onClick={() => setMenuOpen((prev) => !prev)}
            className={`relative h-7 px-2 rounded-lg flex items-center gap-1.5 text-[11px] border transition cursor-pointer ${
              menuOpen || state?.hudVisible
                ? 'bg-[var(--sd-cyan-soft)] border-[var(--sd-border-strong)] text-[var(--sd-cyan-text)]'
                : 'bg-[var(--sd-panel)] border-[var(--sd-border-subtle)] text-[var(--sd-text-dim)] hover:text-[var(--sd-text)]'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            {hasSecondaryAlert && (
              <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-[var(--sd-amber)] md:hidden" />
            )}
          </button>

          {menuOpen && (
            <div
              role="menu"
              className="sd-spring-pop absolute right-0 mt-1.5 w-56 z-50 rounded-xl bg-[var(--sd-panel)] border border-[var(--sd-border-strong)] p-2 space-y-2 sd-overlay-blur"
            >
              <div className="px-2 pt-0.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--sd-text-muted)]">
                Quick Controls
              </div>

              <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={Boolean(state?.hudVisible)}
                onClick={() => onToggleHud()}
                className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[11.5px] border transition cursor-pointer ${
                  state?.hudVisible
                    ? 'bg-[var(--sd-cyan-soft)] border-[var(--sd-border-strong)] text-[var(--sd-cyan-text)]'
                    : 'bg-transparent border-transparent text-[var(--sd-text-dim)] hover:bg-[var(--sd-hover-wash)] hover:text-[var(--sd-text)]'
                }`}
              >
                <span className="flex items-center gap-2">
                  <PictureInPicture2 className="w-3.5 h-3.5" />
                  Floating HUD Pill
                </span>
                <span className="text-[10px] font-bold uppercase sd-tabular">{state?.hudVisible ? 'ON' : 'OFF'}</span>
              </button>

              {hasSecondaryAlert && (
                <div className="flex flex-wrap gap-1.5 px-1.5 pt-1 border-t border-[var(--sd-border-subtle)]">
                  {state?.assistantRunning && (
                    <Pill tone="cyan" dot>
                      AI Working
                    </Pill>
                  )}
                  {state?.activeWindow?.sensitive && (
                    <Pill tone="amber" dot>
                      Sensitive Window Shielded
                    </Pill>
                  )}
                </div>
              )}

              <div className="pt-1.5 border-t border-[var(--sd-border-subtle)]">
                <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--sd-text-muted)]">
                  Appearance
                </div>
                <div className="grid grid-cols-3 gap-1">
                  {(['dark', 'light', 'high-contrast'] as SdTheme[]).map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => onSetTheme(opt)}
                      className={`py-1 px-1.5 rounded-md text-[10.5px] font-medium border transition cursor-pointer ${
                        theme === opt
                          ? 'bg-[var(--sd-cyan-soft)] border-[var(--sd-border-strong)] text-[var(--sd-cyan-text)]'
                          : 'border-transparent text-[var(--sd-text-muted)] hover:bg-[var(--sd-hover-wash)] hover:text-[var(--sd-text)]'
                      }`}
                    >
                      {opt === 'high-contrast' ? 'HC' : opt === 'light' ? 'Light' : 'Dark'}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {stopped ? (
          <button
            type="button"
            onClick={onResetStop}
            className="h-7 px-2.5 rounded-lg bg-[var(--sd-mint)] hover:opacity-90 text-[var(--sd-text-on-accent)] text-[11px] font-bold flex items-center gap-1.5 cursor-pointer transition whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </button>
        ) : (
          <button
            type="button"
            onClick={onEmergencyStop}
            title="Immediate Emergency Stop (Ctrl+Alt+Shift+Esc)"
            className="h-7 px-2.5 rounded-lg bg-[var(--sd-danger)] hover:opacity-90 text-white text-[11px] font-bold flex items-center gap-1.5 cursor-pointer transition whitespace-nowrap"
          >
            <Square className="w-3 h-3 fill-current" />
            STOP
          </button>
        )}

        <div className="w-px h-4 bg-[var(--sd-border-subtle)] mx-0.5" />

        <button
          type="button"
          aria-label="Minimize window"
          title="Minimize"
          onClick={() => window.screenDive.winMinimize()}
          className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--sd-text-muted)] hover:bg-[var(--sd-hover-wash)] hover:text-[var(--sd-text)] transition cursor-pointer"
        >
          <Minus className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          aria-label="Maximize window"
          title="Maximize"
          onClick={() => window.screenDive.winMaximize()}
          className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--sd-text-muted)] hover:bg-[var(--sd-hover-wash)] hover:text-[var(--sd-text)] transition cursor-pointer"
        >
          <Maximize2 className="w-3 h-3" />
        </button>
        <button
          type="button"
          aria-label="Close window"
          title="Close"
          onClick={() => window.screenDive.winClose()}
          className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--sd-text-muted)] hover:bg-[var(--sd-danger)] hover:text-white transition cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </header>
  );
}
