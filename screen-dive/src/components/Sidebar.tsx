import React from 'react';
import {
  Bot,
  CircleDot,
  Contrast,
  Crosshair,
  FolderClock,
  Home,
  Keyboard,
  Layers,
  Monitor,
  Moon,
  MousePointerClick,
  PanelLeftClose,
  PanelLeftOpen,
  Puzzle,
  Search,
  Settings,
  ShieldCheck,
  Sun,
  Workflow,
} from 'lucide-react';
import type { NavSection } from '../types/screendive';
import type { SdTheme } from './ui';
import logoUrl from '../../assets/logo.png';

type NavItem = {
  id: NavSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
};

const NAV_GROUPS: Array<{ title: string; items: NavItem[] }> = [
  {
    title: 'Core',
    items: [
      { id: 'home', label: 'Home', icon: Home },
      { id: 'live', label: 'Live View', icon: Monitor },
      { id: 'assistant', label: 'AI Assistant', icon: Bot },
    ],
  },
  {
    title: 'Actions',
    items: [
      { id: 'control', label: 'Control', icon: MousePointerClick },
      { id: 'workflows', label: 'Workflows', icon: Workflow },
      { id: 'recorder', label: 'Recorder', icon: CircleDot },
    ],
  },
  {
    title: 'Tools',
    items: [
      { id: 'inspector', label: 'Inspector', icon: Crosshair },
      { id: 'sessions', label: 'Sessions', icon: FolderClock },
      { id: 'extensions', label: 'Extensions', icon: Puzzle },
    ],
  },
  {
    title: 'System',
    items: [{ id: 'settings', label: 'Settings', icon: Settings }],
  },
];

const THEME_OPTIONS: Array<{ id: SdTheme; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'dark', label: 'Dark', icon: Moon },
  { id: 'light', label: 'Light', icon: Sun },
  { id: 'high-contrast', label: 'HC', icon: Contrast },
];

export function Sidebar({
  active,
  onSelect,
  overlayVisible,
  onToggleOverlay,
  localOnly,
  theme,
  onSetTheme,
  collapsed,
  onToggleCollapsed,
  onOpenCommandPalette,
  onOpenShortcuts,
}: {
  active: NavSection;
  onSelect: (s: NavSection) => void;
  overlayVisible: boolean;
  onToggleOverlay: () => void;
  localOnly: boolean;
  theme: SdTheme;
  onSetTheme: (t: SdTheme) => void;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  onOpenCommandPalette: () => void;
  onOpenShortcuts: () => void;
}) {
  const version = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '1.0.0';

  return (
    <aside
      className={`${
        collapsed ? 'w-[64px] px-2' : 'w-[220px] px-3'
      } shrink-0 h-full bg-[var(--sd-chrome)] border-r border-[var(--sd-border)] flex flex-col py-3 select-none transition-[width] duration-150`}
    >
      {/* Brand header */}
      <div
        className={`flex items-center ${
          collapsed ? 'flex-col gap-2 pb-3' : 'justify-between gap-2 px-1.5 pb-3.5'
        } mb-2 border-b border-[var(--sd-border-subtle)]`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src={logoUrl}
            alt="Screen Dive"
            className="w-8 h-8 rounded-lg border border-[var(--sd-border-strong)] shrink-0"
          />
          {!collapsed && (
            <div className="min-w-0">
              <div className="text-[12.5px] font-bold tracking-[0.12em] text-[var(--sd-text)] leading-tight">
                SCREEN DIVE
              </div>
              <div className="text-[10.5px] text-[var(--sd-cyan-text)] tracking-wide mt-0.5 truncate">
                See. Control. Interact.
              </div>
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={onToggleCollapsed}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--sd-text-muted)] hover:bg-[var(--sd-hover-wash)] hover:text-[var(--sd-text)] transition cursor-pointer shrink-0"
        >
          {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
        </button>
      </div>

      {/* Quick Command Palette button */}
      <button
        type="button"
        onClick={onOpenCommandPalette}
        title="Command Palette (Ctrl+K)"
        aria-label="Open Command Palette"
        className={`mb-2.5 flex items-center ${
          collapsed ? 'justify-center px-0' : 'justify-between px-2.5'
        } h-8 rounded-lg bg-[var(--sd-inset)] border border-[var(--sd-border-subtle)] hover:border-[var(--sd-border-strong)] text-[var(--sd-text-muted)] hover:text-[var(--sd-text)] text-[11px] transition cursor-pointer`}
      >
        <span className="flex items-center gap-2">
          <Search className="w-3.5 h-3.5 shrink-0" />
          {!collapsed && <span>Search…</span>}
        </span>
        {!collapsed && (
          <kbd className="px-1 py-0.5 rounded bg-[var(--sd-panel)] border border-[var(--sd-border-subtle)] font-mono text-[9.5px]">
            Ctrl+K
          </kbd>
        )}
      </button>

      {/* Grouped Navigation Sections */}
      <nav aria-label="Primary navigation" className="flex-1 flex flex-col gap-3 overflow-y-auto pr-0.5">
        {NAV_GROUPS.map((group) => (
          <div key={group.title} className="flex flex-col gap-0.5">
            {!collapsed && (
              <div className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--sd-text-muted)]">
                {group.title}
              </div>
            )}
            {group.items.map((item) => {
              const Icon = item.icon;
              const isActive = active === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  title={collapsed ? item.label : undefined}
                  aria-label={item.label}
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => onSelect(item.id)}
                  className={`sd-tactile group flex items-center ${
                    collapsed ? 'justify-center px-0 py-2' : 'gap-2.5 px-2.5 py-1.5'
                  } rounded-lg text-[12.5px] font-medium cursor-pointer text-left ${
                    isActive
                      ? 'bg-[var(--sd-cyan-soft)] text-[var(--sd-text)] border border-[var(--sd-border-strong)]'
                      : 'text-[var(--sd-text-dim)] hover:text-[var(--sd-text)] hover:bg-[var(--sd-hover-wash)] border border-transparent'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 shrink-0 transition ${
                      isActive ? 'text-[var(--sd-cyan-text)]' : 'text-[var(--sd-text-muted)] group-hover:text-[var(--sd-text)]'
                    }`}
                  />
                  {!collapsed && <span className="truncate">{item.label}</span>}
                  {!collapsed && isActive && <span className="sd-nav-dot ml-auto w-1.5 h-1.5 rounded-full bg-[var(--sd-cyan)]" />}
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      {/* Bottom quick controls & status */}
      <div className="mt-3 pt-3 border-t border-[var(--sd-border-subtle)] space-y-2">
        <button
          type="button"
          onClick={onToggleOverlay}
          title={overlayVisible ? 'Disable desktop overlay' : 'Enable desktop overlay'}
          aria-label="Toggle desktop overlay"
          className={`w-full flex items-center ${
            collapsed ? 'justify-center px-0' : 'justify-between px-2.5'
          } py-1.5 rounded-lg text-[11px] font-medium border transition cursor-pointer ${
            overlayVisible
              ? 'bg-[var(--sd-cyan-soft)] border-[var(--sd-border-strong)] text-[var(--sd-cyan-text)]'
              : 'bg-[var(--sd-panel)] border-[var(--sd-border-subtle)] text-[var(--sd-text-dim)] hover:text-[var(--sd-text)]'
          }`}
        >
          <span className="flex items-center gap-2">
            <Layers className="w-3.5 h-3.5 shrink-0" />
            {!collapsed && 'Desktop Overlay'}
          </span>
          {!collapsed && <span className="text-[10px] font-bold uppercase sd-tabular">{overlayVisible ? 'ON' : 'OFF'}</span>}
        </button>

        {!collapsed && (
          <div
            role="group"
            aria-label="Theme mode"
            className="grid grid-cols-3 gap-0.5 p-0.5 rounded-lg bg-[var(--sd-inset)] border border-[var(--sd-border-subtle)]"
          >
            {THEME_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              const activeTheme = theme === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={activeTheme}
                  title={`Switch to ${opt.label === 'HC' ? 'High Contrast' : opt.label} theme`}
                  onClick={() => onSetTheme(opt.id)}
                  className={`flex items-center justify-center gap-1 py-1 rounded-md text-[10px] font-medium transition cursor-pointer ${
                    activeTheme
                      ? 'bg-[var(--sd-panel-hover)] text-[var(--sd-text)] border border-[var(--sd-border-strong)]'
                      : 'text-[var(--sd-text-muted)] hover:text-[var(--sd-text)] border border-transparent'
                  }`}
                >
                  <Icon className="w-3 h-3" />
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
        )}

        <div
          className={`px-2 py-1.5 rounded-lg bg-[var(--sd-panel)] border border-[var(--sd-border-subtle)] flex items-center ${
            collapsed ? 'justify-center' : 'justify-between'
          } text-[10.5px]`}
        >
          {!collapsed && (
            <span className="flex items-center gap-1.5 text-[var(--sd-text-dim)]">
              <ShieldCheck className="w-3.5 h-3.5 text-[var(--sd-mint)]" />
              {localOnly ? 'Local-Only' : 'Independent'}
            </span>
          )}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onOpenShortcuts}
              title="Keyboard shortcuts (?)"
              aria-label="Keyboard shortcuts"
              className="text-[var(--sd-text-muted)] hover:text-[var(--sd-text)] cursor-pointer"
            >
              <Keyboard className="w-3.5 h-3.5" />
            </button>
            {!collapsed && <span className="font-mono text-[var(--sd-text-muted)] sd-tabular">v{version}</span>}
          </div>
        </div>
      </div>
    </aside>
  );
}
