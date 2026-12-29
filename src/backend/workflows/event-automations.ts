import { createHash, randomUUID } from "node:crypto";
import vm from "node:vm";

export interface AutomationEvent {
  id: string;
  type: string;
  data?: Record<string, unknown>;
  receivedAt?: number;
}

export interface AutomationCheckpoint {
  types: string[];
  key?: string;
  at?: number;
}

export interface EventAutomationDefinition {
  id: string;
  name: string;
  code: string;
  enabled: boolean;
  definitionHash?: string;
}

export interface EventScriptResult {
  action: "wait" | "ignored" | "quiet" | "done" | "send" | "failed" | "deduped";
  state: Record<string, unknown> | null;
  checkpoint: AutomationCheckpoint | null;
  sendPrompt?: string;
  error?: string;
  runId: string;
}

interface ReceiptRecord {
  id: string;
  at: number;
}

const MAX_STATE_BYTES = 64 * 1024;
const MAX_RECEIPTS = 2_000;
const RECEIPT_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const SCRIPT_TIMEOUT_MS = 2_000;

export function hashDefinitionCode(code: string): string {
  return createHash("sha256").update(code).digest("hex").slice(0, 16);
}

export class EventAutomationEngine {
  private readonly states = new Map<string, Record<string, unknown> | null>();
  private readonly checkpoints = new Map<string, AutomationCheckpoint | null>();
  private readonly receipts = new Map<string, ReceiptRecord[]>();
  private readonly hashes = new Map<string, string>();

  getState(automationId: string): Record<string, unknown> | null {
    return this.states.get(automationId) ?? null;
  }

  getCheckpoint(automationId: string): AutomationCheckpoint | null {
    return this.checkpoints.get(automationId) ?? null;
  }

  private syncDefinitionHash(def: EventAutomationDefinition): void {
    const nextHash = def.definitionHash ?? hashDefinitionCode(def.code);
    const prev = this.hashes.get(def.id);
    if (prev && prev !== nextHash) {
      this.states.delete(def.id);
      this.checkpoints.delete(def.id);
    }
    this.hashes.set(def.id, nextHash);
  }

  private pruneAndCheckDuplicate(automationId: string, eventId: string, now: number): boolean {
    const list = (this.receipts.get(automationId) ?? []).filter((r) => now - r.at < RECEIPT_TTL_MS);
    if (list.some((r) => r.id === eventId)) {
      this.receipts.set(automationId, list);
      return true;
    }
    list.push({ id: eventId, at: now });
    this.receipts.set(automationId, list.slice(-MAX_RECEIPTS));
    return false;
  }

  private executeScript(
    code: string,
    event: AutomationEvent,
    state: Record<string, unknown> | null,
    now: number,
  ): {
    ok: true;
    value: {
      state?: Record<string, unknown> | null;
      resume?: AutomationCheckpoint;
      send?: { prompt?: string };
      done?: boolean;
    } | null;
  } | { ok: false; error: string } {
    try {
      const sandbox = vm.createContext({
        event: structuredClone(event),
        state: state ? structuredClone(state) : null,
        now,
        JSON,
        Math,
        Date,
        Array,
        Object,
        Map,
        Set,
        RegExp,
      });
      const wrapped = `(function() { "use strict";\n${code}\n})()`;
      const result = vm.runInContext(wrapped, sandbox, { timeout: SCRIPT_TIMEOUT_MS });
      if (result === undefined || result === null) {
        return { ok: true, value: null };
      }
      if (typeof result !== "object") {
        return { ok: false, error: "Event script must return an object or undefined." };
      }
      const out = result as {
        state?: Record<string, unknown> | null;
        resume?: AutomationCheckpoint;
        send?: { prompt?: string };
        done?: boolean;
      };
      if (out.state !== undefined && out.state !== null) {
        const bytes = Buffer.byteLength(JSON.stringify(out.state), "utf8");
        if (bytes > MAX_STATE_BYTES) {
          return { ok: false, error: `Automation state exceeds ${MAX_STATE_BYTES} byte limit.` };
        }
      }
      if (out.resume && (out.send || out.done)) {
        return { ok: false, error: "resume cannot be combined with send or done in the same return." };
      }
      return { ok: true, value: out };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : "Event script execution failed." };
    }
  }

  private matchesCheckpoint(checkpoint: AutomationCheckpoint, event: AutomationEvent, now: number): boolean {
    if (checkpoint.at !== undefined && now >= checkpoint.at) {
      return event.type === "workflow.timeout";
    }
    if (!checkpoint.types.slice(0, 16).includes(event.type)) return false;
    if (checkpoint.key !== undefined && event.data?.key !== checkpoint.key) return false;
    return true;
  }

  simulate(def: EventAutomationDefinition, event: AutomationEvent, now = Date.now()): EventScriptResult {
    return this.evaluate(def, event, now, true);
  }

  dispatch(def: EventAutomationDefinition, event: AutomationEvent, now = Date.now()): EventScriptResult {
    return this.evaluate(def, event, now, false);
  }

  checkTimeouts(def: EventAutomationDefinition, now = Date.now()): EventScriptResult | null {
    const checkpoint = this.checkpoints.get(def.id);
    if (!checkpoint || checkpoint.at === undefined || now < checkpoint.at) return null;
    return this.dispatch(
      def,
      { id: `timeout:${def.id}:${checkpoint.at}`, type: "workflow.timeout", receivedAt: now },
      now,
    );
  }

  private evaluate(
    def: EventAutomationDefinition,
    event: AutomationEvent,
    now: number,
    dryRun: boolean,
  ): EventScriptResult {
    const runId = randomUUID();
    if (!def.enabled) {
      return { action: "ignored", state: this.getState(def.id), checkpoint: this.getCheckpoint(def.id), runId };
    }
    if (!dryRun) {
      this.syncDefinitionHash(def);
      if (this.pruneAndCheckDuplicate(def.id, event.id, now)) {
        return { action: "deduped", state: this.getState(def.id), checkpoint: this.getCheckpoint(def.id), runId };
      }
    }

    const currentState = this.getState(def.id);
    const activeCheckpoint = this.getCheckpoint(def.id);
    if (activeCheckpoint && !this.matchesCheckpoint(activeCheckpoint, event, now)) {
      return { action: "ignored", state: currentState, checkpoint: activeCheckpoint, runId };
    }

    const exec = this.executeScript(def.code, event, currentState, now);
    if (!exec.ok) {
      return { action: "failed", state: currentState, checkpoint: activeCheckpoint, error: exec.error, runId };
    }

    const val = exec.value;
    const nextState = val && "state" in val ? (val.state ?? null) : currentState;
    const nextCheckpoint = val?.resume ?? null;
    const sendPrompt = typeof val?.send?.prompt === "string" ? val.send.prompt : undefined;

    if (!dryRun) {
      this.states.set(def.id, nextState);
      this.checkpoints.set(def.id, nextCheckpoint);
    }

    const action: EventScriptResult["action"] = sendPrompt
      ? "send"
      : val?.done
        ? "done"
        : nextCheckpoint
          ? "wait"
          : "quiet";

    return {
      action,
      state: nextState,
      checkpoint: nextCheckpoint,
      ...(sendPrompt ? { sendPrompt } : {}),
      runId,
    };
  }
}
