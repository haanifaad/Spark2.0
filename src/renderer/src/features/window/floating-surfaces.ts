import { createSignal } from "solid-js";

export type FloatingSurfaceId = "agent-dock" | "dynamic-island" | "screen-ask" | "screen-dive";

export type FloatingSurfaceEntry = {
  id: FloatingSurfaceId;
  /** Higher priority surfaces stack above lower priority ones and handle Escape first. */
  priority: number;
  close?: () => void;
  restoreFocusTo?: HTMLElement | null;
};

const SURFACE_PRIORITY: Record<FloatingSurfaceId, number> = {
  "dynamic-island": 10,
  "agent-dock": 20,
  "screen-ask": 30,
  "screen-dive": 40,
};

const BASE_Z_INDEX = 88;
const [openSurfaces, setOpenSurfaces] = createSignal<FloatingSurfaceEntry[]>([]);

export function registerFloatingSurface(
  id: FloatingSurfaceId,
  options: { close?: () => void; restoreFocusTo?: HTMLElement | null } = {},
): () => void {
  const entry: FloatingSurfaceEntry = {
    id,
    priority: SURFACE_PRIORITY[id],
    close: options.close,
    restoreFocusTo: options.restoreFocusTo ?? null,
  };
  setOpenSurfaces((prev) => {
    const filtered = prev.filter((item) => item.id !== id);
    return [...filtered, entry].sort((a, b) => a.priority - b.priority);
  });
  return () => {
    setOpenSurfaces((prev) => prev.filter((item) => item.id !== id));
  };
}

export function getFloatingSurfaceZIndex(id: FloatingSurfaceId): number {
  const list = openSurfaces();
  const idx = list.findIndex((item) => item.id === id);
  if (idx >= 0) return BASE_Z_INDEX + idx * 5;
  return BASE_Z_INDEX + Math.floor(SURFACE_PRIORITY[id] / 2);
}

export function getTopFloatingSurface(): FloatingSurfaceEntry | null {
  const list = openSurfaces();
  return list[list.length - 1] ?? null;
}

export function dismissTopFloatingSurface(): boolean {
  const top = getTopFloatingSurface();
  if (!top?.close) return false;
  const target = top.restoreFocusTo;
  top.close();
  if (target && document.contains(target)) {
    queueMicrotask(() => target.focus());
  }
  return true;
}

export { openSurfaces };
