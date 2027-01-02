import { MonitorInfo } from '../src/types/screendive';

export interface CoordError extends Error {
  code: 'ACTION_EXECUTION_ERROR' | 'MONITOR_ERROR';
}

function makeCoordError(code: 'ACTION_EXECUTION_ERROR' | 'MONITOR_ERROR', message: string): CoordError {
  const err = new Error(message) as CoordError;
  err.code = code;
  return err;
}

export interface CoordKeyNames {
  kx: string;
  ky: string;
  knx: string;
  kny: string;
}

function parseStrictFiniteNumber(raw: unknown, label: string): number {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) {
      throw makeCoordError('ACTION_EXECUTION_ERROR', `Invalid non-finite coordinate '${label}': ${String(raw)}`);
    }
    return raw;
  }
  if (typeof raw === 'string' && raw.trim() !== '') {
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) {
      throw makeCoordError('ACTION_EXECUTION_ERROR', `Invalid numeric coordinate '${label}': ${raw}`);
    }
    return parsed;
  }
  throw makeCoordError('ACTION_EXECUTION_ERROR', `Invalid coordinate '${label}': expected a finite number.`);
}

export function validateMonitorBounds(monitor: MonitorInfo | null | undefined): MonitorInfo['bounds'] {
  if (!monitor || !monitor.bounds) {
    throw makeCoordError('MONITOR_ERROR', 'Target monitor is unavailable.');
  }
  const { x, y, width, height } = monitor.bounds;
  if (
    typeof x !== 'number' || !Number.isFinite(x) ||
    typeof y !== 'number' || !Number.isFinite(y) ||
    typeof width !== 'number' || !Number.isFinite(width) || width <= 0 ||
    typeof height !== 'number' || !Number.isFinite(height) || height <= 0
  ) {
    throw makeCoordError('MONITOR_ERROR', 'Target monitor has invalid bounds.');
  }
  if (monitor.dpiScale !== undefined && (typeof monitor.dpiScale !== 'number' || !Number.isFinite(monitor.dpiScale) || monitor.dpiScale <= 0)) {
    throw makeCoordError('MONITOR_ERROR', `Target monitor has invalid DPI scale: ${String(monitor.dpiScale)}`);
  }
  return monitor.bounds;
}

/**
 * Strictly resolves action coordinates against an explicit MonitorInfo.
 * - Rejects NaN, Infinity, -Infinity, non-numeric values, and half-specified pairs.
 * - Rejects normalized values outside [0, 1000].
 * - Rejects physical coordinates outside the target monitor bounds (supports negative desktop origins).
 * - Never silently converts invalid values or forwards non-finite numbers to SetCursorPos.
 */
export function resolveValidatedCoords(
  params: Record<string, unknown>,
  monitor: MonitorInfo | null | undefined,
  keys: CoordKeyNames = { kx: 'x', ky: 'y', knx: 'xNorm', kny: 'yNorm' },
): { x: number; y: number } {
  const bounds = validateMonitorBounds(monitor);

  const hasNormX = params[keys.knx] !== undefined;
  const hasNormY = params[keys.kny] !== undefined;
  if (hasNormX !== hasNormY) {
    throw makeCoordError(
      'ACTION_EXECUTION_ERROR',
      `Both '${keys.knx}' and '${keys.kny}' must be provided together.`,
    );
  }
  if (hasNormX && hasNormY) {
    const nx = parseStrictFiniteNumber(params[keys.knx], keys.knx);
    const ny = parseStrictFiniteNumber(params[keys.kny], keys.kny);
    if (nx < 0 || nx > 1000 || ny < 0 || ny > 1000) {
      throw makeCoordError(
        'ACTION_EXECUTION_ERROR',
        `Normalized coordinates (${nx}, ${ny}) out of range [0, 1000].`,
      );
    }
    const maxPhysicalX = bounds.x + Math.max(0, bounds.width - 1);
    const maxPhysicalY = bounds.y + Math.max(0, bounds.height - 1);
    const x = Math.min(maxPhysicalX, Math.max(bounds.x, bounds.x + Math.round((nx / 1000) * (bounds.width - 1))));
    const y = Math.min(maxPhysicalY, Math.max(bounds.y, bounds.y + Math.round((ny / 1000) * (bounds.height - 1))));
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      throw makeCoordError('ACTION_EXECUTION_ERROR', 'Resolved coordinates are non-finite.');
    }
    return { x, y };
  }

  const hasPhysX = params[keys.kx] !== undefined;
  const hasPhysY = params[keys.ky] !== undefined;
  if (hasPhysX !== hasPhysY) {
    throw makeCoordError(
      'ACTION_EXECUTION_ERROR',
      `Both '${keys.kx}' and '${keys.ky}' must be provided together.`,
    );
  }
  if (hasPhysX && hasPhysY) {
    const x = Math.round(parseStrictFiniteNumber(params[keys.kx], keys.kx));
    const y = Math.round(parseStrictFiniteNumber(params[keys.ky], keys.ky));
    const maxX = bounds.x + bounds.width - 1;
    const maxY = bounds.y + bounds.height - 1;
    if (x < bounds.x || x > maxX || y < bounds.y || y > maxY) {
      throw makeCoordError(
        'ACTION_EXECUTION_ERROR',
        `Physical coordinates (${x}, ${y}) are outside monitor bounds [${bounds.x}..${maxX}, ${bounds.y}..${maxY}].`,
      );
    }
    return { x, y };
  }

  return {
    x: bounds.x + Math.round(bounds.width / 2),
    y: bounds.y + Math.round(bounds.height / 2),
  };
}
