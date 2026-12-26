import React, { useEffect } from 'react';
import { Keyboard, X } from 'lucide-react';

const SHORTCUTS: Array<{ keys: string; desc: string }> = [
  { keys: 'Ctrl + K', desc: 'Open Command Palette' },
  { keys: '?', desc: 'Open / close this shortcut cheat sheet' },
  { keys: 'Ctrl + Shift + M', desc: 'Mute / unmute continuous hands-free voice' },
  { keys: 'Ctrl + Alt + Shift + Esc', desc: 'Trigger immediate Emergency Stop' },
  { keys: 'Esc', desc: 'Close open dialog, menu, or annotation editor' },
  { keys: '↑ / ↓ / Enter', desc: 'Navigate and run items in Command Palette' },
];

export function ShortcutsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === '?') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/55 sd-overlay-blur flex items-center justify-center p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard shortcuts"
        className="sd-spring-pop-center w-full max-w-md rounded-2xl bg-[var(--sd-panel)] border border-[var(--sd-border-strong)] p-5"
      >
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--sd-text)]">
            <Keyboard className="w-4 h-4 text-[var(--sd-cyan-text)]" />
            Keyboard Shortcuts
          </div>
          <button
            type="button"
            aria-label="Close shortcuts dialog"
            onClick={onClose}
            className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--sd-text-muted)] hover:bg-[var(--sd-hover-wash)] hover:text-[var(--sd-text)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="divide-y divide-[var(--sd-border-subtle)]">
          {SHORTCUTS.map((s) => (
            <div key={s.keys} className="py-2.5 flex items-center justify-between gap-4 text-xs">
              <span className="text-[var(--sd-text-dim)]">{s.desc}</span>
              <kbd className="px-2 py-1 rounded-md bg-[var(--sd-inset)] border border-[var(--sd-border)] font-mono text-[10.5px] text-[var(--sd-text)] whitespace-nowrap">
                {s.keys}
              </kbd>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
