import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  CircleDot,
  Crosshair,
  Eye,
  FolderClock,
  Home,
  Keyboard,
  Mic,
  Monitor,
  MousePointerClick,
  Pause,
  Play,
  Puzzle,
  Search,
  Settings,
  Sparkles,
  SunMoon,
  Workflow,
  X,
} from 'lucide-react';
import type { AppSnapshotState, InteractionMode, NavSection } from '../types/screendive';
import type { SdTheme } from './ui';

type CommandItem = {
  id: string;
  group: string;
  label: string;
  hint?: string;
  icon: React.ComponentType<{ className?: string }>;
  run: () => void;
};

export function CommandPalette({
  open,
  onClose,
  state,
  onNavigate,
  onSetMode,
  onSetTheme,
  onToggleVoice,
  onTogglePreviewPaused,
  previewPaused,
  onOpenShortcuts,
  onQuickPrompt,
}: {
  open: boolean;
  onClose: () => void;
  state: AppSnapshotState | null;
  onNavigate: (s: NavSection) => void;
  onSetMode: (m: InteractionMode) => void;
  onSetTheme: (t: SdTheme) => void;
  onToggleVoice: () => void;
  onTogglePreviewPaused: () => void;
  previewPaused: boolean;
  onOpenShortcuts: () => void;
  onQuickPrompt: (prompt: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIndex(0);
    const id = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(id);
  }, [open]);

  const commands = useMemo<CommandItem[]>(() => {
    const items: CommandItem[] = [
      { id: 'nav-home', group: 'Navigate', label: 'Home', hint: 'Control Center', icon: Home, run: () => onNavigate('home') },
      { id: 'nav-live', group: 'Navigate', label: 'Live View', icon: Monitor, run: () => onNavigate('live') },
      { id: 'nav-assistant', group: 'Navigate', label: 'AI Assistant', icon: Bot, run: () => onNavigate('assistant') },
      { id: 'nav-control', group: 'Navigate', label: 'Control', icon: MousePointerClick, run: () => onNavigate('control') },
      { id: 'nav-workflows', group: 'Navigate', label: 'Workflows', icon: Workflow, run: () => onNavigate('workflows') },
      { id: 'nav-recorder', group: 'Navigate', label: 'Recorder', icon: CircleDot, run: () => onNavigate('recorder') },
      { id: 'nav-inspector', group: 'Navigate', label: 'Inspector', icon: Crosshair, run: () => onNavigate('inspector') },
      { id: 'nav-sessions', group: 'Navigate', label: 'Sessions', icon: FolderClock, run: () => onNavigate('sessions') },
      { id: 'nav-extensions', group: 'Navigate', label: 'Extensions', icon: Puzzle, run: () => onNavigate('extensions') },
      { id: 'nav-settings', group: 'Navigate', label: 'Settings', icon: Settings, run: () => onNavigate('settings') },
      { id: 'mode-observe', group: 'Mode', label: 'Switch to Observe mode', hint: 'Read only', icon: Eye, run: () => onSetMode('observe') },
      { id: 'mode-control', group: 'Mode', label: 'Switch to Control mode', hint: 'Clicks & keys', icon: MousePointerClick, run: () => onSetMode('control') },
      { id: 'mode-automate', group: 'Mode', label: 'Switch to Automate mode', hint: 'Workflows', icon: Workflow, run: () => onSetMode('automate') },
      {
        id: 'action-voice',
        group: 'Actions',
        label: state?.voiceActive ? 'Mute continuous voice' : 'Start continuous voice',
        hint: 'Ctrl+Shift+M',
        icon: Mic,
        run: onToggleVoice,
      },
      {
        id: 'action-preview',
        group: 'Actions',
        label: previewPaused ? 'Resume live preview' : 'Pause live preview',
        icon: previewPaused ? Play : Pause,
        run: onTogglePreviewPaused,
      },
      { id: 'action-shortcuts', group: 'Actions', label: 'Show keyboard shortcuts', hint: '?', icon: Keyboard, run: onOpenShortcuts },
      { id: 'theme-dark', group: 'Theme', label: 'Theme: Dark', icon: SunMoon, run: () => onSetTheme('dark') },
      { id: 'theme-light', group: 'Theme', label: 'Theme: Light', icon: SunMoon, run: () => onSetTheme('light') },
      { id: 'theme-hc', group: 'Theme', label: 'Theme: High Contrast', icon: SunMoon, run: () => onSetTheme('high-contrast') },
      { id: 'prompt-explain', group: 'Quick Prompts', label: 'Explain visible screen', icon: Sparkles, run: () => onQuickPrompt('Explain visible screen') },
      { id: 'prompt-numbers', group: 'Quick Prompts', label: 'Show element numbers', icon: Sparkles, run: () => onQuickPrompt('show numbers') },
    ];

    if (state?.monitors && state.monitors.length > 1) {
      for (const m of state.monitors) {
        items.push({
          id: `mon-${m.index}`,
          group: 'Display',
          label: `Switch to Monitor ${m.index + 1}`,
          hint: `${m.bounds.width}×${m.bounds.height}`,
          icon: Monitor,
          run: () => window.screenDive.setActiveMonitor(m.index),
        });
      }
    }
    return items;
  }, [state, previewPaused, onNavigate, onSetMode, onSetTheme, onToggleVoice, onTogglePreviewPaused, onOpenShortcuts, onQuickPrompt]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter(
      (c) =>
        c.label.toLowerCase().includes(q) ||
        c.group.toLowerCase().includes(q) ||
        (c.hint?.toLowerCase().includes(q) ?? false)
    );
  }, [commands, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!open) return null;

  const execute = (item: CommandItem | undefined) => {
    if (!item) return;
    onClose();
    item.run();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/55 sd-overlay-blur flex items-start justify-center pt-[14vh] px-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        className="sd-spring-pop-center w-full max-w-lg rounded-2xl bg-[var(--sd-panel)] border border-[var(--sd-border-strong)] overflow-hidden"
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            onClose();
          } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActiveIndex((i) => Math.min(filtered.length - 1, i + 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActiveIndex((i) => Math.max(0, i - 1));
          } else if (e.key === 'Enter') {
            e.preventDefault();
            execute(filtered[activeIndex]);
          }
        }}
      >
        <div className="flex items-center gap-2.5 px-3.5 py-2.5 border-b border-[var(--sd-border)]">
          <Search className="w-4 h-4 text-[var(--sd-text-muted)] shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to a view, switch mode, display, or action…"
            className="flex-1 bg-transparent text-sm text-[var(--sd-text)] placeholder-[var(--sd-text-muted)] focus:outline-none"
          />
          <kbd className="px-1.5 py-0.5 rounded bg-[var(--sd-inset)] border border-[var(--sd-border-subtle)] text-[10px] font-mono text-[var(--sd-text-muted)]">
            Esc
          </kbd>
          <button
            type="button"
            aria-label="Close command palette"
            onClick={onClose}
            className="w-6 h-6 rounded-md flex items-center justify-center text-[var(--sd-text-muted)] hover:bg-[var(--sd-hover-wash)] hover:text-[var(--sd-text)] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto p-1.5">
          {filtered.length === 0 ? (
            <div className="py-8 text-center text-xs text-[var(--sd-text-muted)]">
              No matching commands.
            </div>
          ) : (
            filtered.map((item, idx) => {
              const Icon = item.icon;
              const active = idx === activeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => execute(item)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-left text-xs transition cursor-pointer ${
                    active
                      ? 'bg-[var(--sd-cyan-soft)] text-[var(--sd-text)]'
                      : 'text-[var(--sd-text-dim)] hover:bg-[var(--sd-hover-wash)]'
                  }`}
                >
                  <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[var(--sd-cyan-text)]' : 'text-[var(--sd-text-muted)]'}`} />
                  <span className="flex-1 truncate font-medium">{item.label}</span>
                  <span className="text-[10px] text-[var(--sd-text-muted)]">{item.group}</span>
                  {item.hint && (
                    <kbd className="px-1.5 py-0.5 rounded bg-[var(--sd-inset)] border border-[var(--sd-border-subtle)] text-[10px] font-mono text-[var(--sd-text-muted)]">
                      {item.hint}
                    </kbd>
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
