import type { PluginManifest } from '../src/types/screendive';

export interface DeclarativePluginStep {
  type: 'notify' | 'wait' | 'hotkey' | 'type' | 'open_url' | 'annotate' | 'instant_command';
  params?: Record<string, unknown>;
}

export interface DeclarativeActionSpec {
  id: string;
  label: string;
  description: string;
  steps?: DeclarativePluginStep[];
}

const ALLOWED_STEP_TYPES = new Set<DeclarativePluginStep['type']>([
  'notify',
  'wait',
  'hotkey',
  'type',
  'open_url',
  'annotate',
  'instant_command',
]);

export interface PluginActionRuntimeHost {
  runInstant: (command: string) => Promise<{ matched: boolean; handled?: boolean; reply?: string }>;
  executeAction: (type: string, params: Record<string, unknown>, label: string) => Promise<{ ok: boolean; error?: string }>;
  notify: (message: string) => void;
  openExternal: (url: string) => Promise<void>;
}

export function validatePluginSteps(steps: unknown): DeclarativePluginStep[] {
  if (!Array.isArray(steps)) return [];
  const valid: DeclarativePluginStep[] = [];
  for (const raw of steps.slice(0, 20)) {
    if (!raw || typeof raw !== 'object') {
      throw new Error('Invalid plugin step entry.');
    }
    const type = (raw as { type?: unknown }).type;
    if (typeof type !== 'string' || !ALLOWED_STEP_TYPES.has(type as DeclarativePluginStep['type'])) {
      throw new Error(`Disallowed plugin step type: ${String(type)}`);
    }
    const params = (raw as { params?: unknown }).params;
    valid.push({
      type: type as DeclarativePluginStep['type'],
      params: params && typeof params === 'object' ? (params as Record<string, unknown>) : {},
    });
  }
  return valid;
}

export async function runDeclarativePluginAction(
  manifest: PluginManifest & { actionDefs?: DeclarativeActionSpec[] },
  actionId: string,
  host: PluginActionRuntimeHost,
): Promise<{ ok: boolean; output: string }> {
  const actionDef = manifest.actionDefs?.find((a) => a.id === actionId);
  if (!actionDef) {
    return {
      ok: false,
      output: `No declarative action steps found for "${actionId}" in ${manifest.name}.`,
    };
  }

  const steps = validatePluginSteps(actionDef.steps ?? []);
  if (steps.length === 0) {
    host.notify(`${manifest.name}: ${actionDef.label}`);
    return { ok: true, output: `Executed "${actionDef.label}" (notification).` };
  }

  const outputs: string[] = [];
  for (const step of steps) {
    const p = step.params ?? {};
    if (step.type === 'notify') {
      const msg = String(p.message ?? actionDef.label).slice(0, 240);
      host.notify(msg);
      outputs.push(`notify: ${msg}`);
    } else if (step.type === 'wait') {
      const ms = Math.max(50, Math.min(10000, Number(p.ms ?? 300)));
      await new Promise((r) => setTimeout(r, ms));
      outputs.push(`wait: ${ms}ms`);
    } else if (step.type === 'open_url') {
      const url = String(p.url ?? '');
      if (!/^https?:\/\//i.test(url)) {
        throw new Error(`Blocked unsafe URL scheme in plugin: ${url}`);
      }
      await host.openExternal(url);
      outputs.push(`open_url: ${url}`);
    } else if (step.type === 'instant_command') {
      const cmd = String(p.command ?? '').slice(0, 300);
      const res = await host.runInstant(cmd);
      outputs.push(res.reply || `instant: ${cmd}`);
    } else {
      const res = await host.executeAction(step.type, p, `${manifest.name}: ${actionDef.label}`);
      if (!res.ok) {
        return { ok: false, output: res.error || `Plugin step "${step.type}" failed.` };
      }
      outputs.push(`${step.type}: ok`);
    }
  }
  return { ok: true, output: outputs.join(' · ') };
}
