import type { AppThemePalette } from "@spark/contracts/app-appearance";

function clear(color: string, percent: number): string {
  return `color-mix(in srgb, ${color} ${percent}%, transparent)`;
}

function mix(color: string, other: string, percent: number): string {
  return `color-mix(in srgb, ${color}, ${other} ${percent}%)`;
}

function paletteTokens({ scheme, colors }: AppThemePalette): Record<string, string> {
  const raised = scheme === "light" ? mix(colors.canvas, "#ffffff", 70) : colors.surface;
  const tabsBar = scheme === "light" ? mix(colors.canvas, colors.surface, 30) : colors.surface;
  return {
    "--spark-bg-canvas": colors.canvas,
    "--spark-bg-canvas-clear": clear(colors.canvas, 0),
    "--spark-bg-frame": colors.frame,
    "--spark-bg-sidebar": colors.sidebar,
    "--spark-bg-native-sidebar": colors.sidebar,
    "--spark-bg-sheet": raised,
    "--spark-bg-sheet-inset": colors.frame,
    "--spark-bg-grouped": raised,
    "--spark-bg-surface": raised,
    "--spark-bg-surface-raised": mix(raised, colors.text, 3),
    "--spark-bg-control": raised,
    "--spark-bg-control-hover": mix(raised, colors.text, 4),
    "--spark-bg-control-active": mix(raised, colors.text, 8),
    "--spark-tabs-bar-bg": tabsBar,
    "--spark-tabs-pill-bg": scheme === "light" ? raised : mix(colors.surface, colors.text, 8),
    "--spark-marketplace-detail-bg": colors.frame,
    "--spark-bg-overlay": clear(colors.canvas, 92),
    "--spark-bg-glass": clear(raised, 76),
    "--spark-scroll-edge-overlay": clear(colors.canvas, 72),

    "--spark-border": clear(colors.border, 35),
    "--spark-border-strong": clear(colors.border, 50),
    "--spark-border-grouped": colors.border,
    "--spark-dialog-ring": clear(colors.border, 70),
    "--spark-image-outline": clear(colors.border, 60),
    "--spark-hover": clear(colors.text, 5),

    "--spark-text-primary": colors.text,
    "--spark-text-secondary": mix(colors.text, colors.textMuted, 25),
    "--spark-text-muted": colors.textMuted,
    "--spark-text-dim": mix(colors.textMuted, colors.canvas, 30),
    "--spark-text-placeholder": colors.textMuted,
    "--spark-text-readable": colors.textMuted,
    "--spark-text-grouped-secondary": colors.textMuted,
    "--spark-settings-text-muted": colors.textMuted,

    "--spark-surface-light": colors.text,
    "--spark-text-on-light": colors.canvas,
    "--spark-text-muted-on-light": clear(colors.canvas, 64),
    "--spark-text-dim-on-light": clear(colors.canvas, 40),
    "--spark-border-on-light": clear(colors.canvas, 16),

    "--spark-accent": colors.accent,
    "--spark-accent-hover": mix(colors.accent, colors.text, 15),
    "--spark-accent-text": colors.accent,
    "--spark-accent-soft": clear(colors.accent, 16),
    "--spark-accent-strong": clear(colors.accent, 34),
    "--spark-text-on-accent": colors.accentForeground,

    "--spark-success": colors.success,
    "--spark-success-text": colors.success,
    "--spark-success-soft": clear(colors.success, 14),
    "--spark-success-wash": clear(colors.success, 6),
    "--spark-warning": colors.warning,
    "--spark-warning-text": colors.warning,
    "--spark-warning-soft": clear(colors.warning, 14),
    "--spark-danger": colors.danger,
    "--spark-danger-hover": mix(colors.danger, colors.text, 15),
    "--spark-danger-text": colors.danger,
    "--spark-danger-soft": clear(colors.danger, 14),
    "--spark-danger-soft-hover": clear(colors.danger, 22),
    "--spark-danger-focus": clear(colors.danger, 36),
    "--spark-danger-border": clear(colors.danger, 45),
  };
}

let applied: string[] = [];

export function applyThemePalette(palette: AppThemePalette | null): void {
  const style = document.documentElement.style;
  for (const name of applied) style.removeProperty(name);
  applied = [];
  if (palette === null) return;
  for (const [name, value] of Object.entries(paletteTokens(palette))) {
    style.setProperty(name, value);
    applied.push(name);
  }
}
