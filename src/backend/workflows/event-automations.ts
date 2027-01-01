import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { databaseRow, databaseRows, optionalStringColumn, requiredNumberColumn, requiredStringColumn } from "../database/database-rows";
import { withTransaction } from "../database/sqlite-transaction";
import { cachedStatement } from "../database/statement-cache";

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
  agentId?: string;
  name: string;
  code: string;
  enabled: boolean;
  definitionHash?: string;
}

export interface PersistedEventAutomation extends EventAutomationDefinition {
  state: Record<string, unknown> | null;
  checkpoint: AutomationCheckpoint | null;
  updatedAt: string;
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

const EVENT_WORKER_SCRIPT = `
import { readFileSync } from "node:fs";
import { compileFunction, createContext } from "node:vm";

const input = JSON.parse(readFileSync(0, "utf8"));
const context = createContext(Object.create(null), {
  codeGeneration: { strings: false, wasm: false },
  microtaskMode: "afterEvaluate",
});
const rejectDynamicImport = () => {
  throw new Error("Dynamic import is disabled.");
};
const parseInput = compileFunction("return JSON.parse(raw);", ["raw"], {
  parsingContext: context,
  importModuleDynamically: rejectDynamicImport,
});
const serializeResult = compileFunction(
  "return JSON.stringify({ ok: true, value: res ?? null });",
  ["res"],
  {
    parsingContext: context,
    importModuleDynamically: rejectDynamicImport,
  },
);
const fn = compileFunction('\\"use strict\\";\\n' + input.code, ["event", "state", "now"], {
  parsingContext: context,
  importModuleDynamically: rejectDynamicImport,
});
const parsed = parseInput(
  JSON.stringify({
    event: input.event ?? null,
    state: input.state ?? null,
    now: input.now ?? 0,
  }),
);
const result = fn(parsed.event, parsed.state, parsed.now);
process.stdout.write(serializeResult(result));
`;

const UNSAFE_SCRIPT_PATTERN =
  /\b(?:process|globalThis|require|__proto__|constructor|Reflect|getBuiltinModule|mainModule|binding|eval|Function)\b|\bimport\s*\(/;

export function hashDefinitionCode(code: string): string {
  return createHash("sha256").update(code).digest("hex").slice(0, 16);
}

export class EventAutomationEngine {
  private readonly states = new Map<string, Record<string, unknown> | null>();
  private readonly checkpoints = new Map<string, AutomationCheckpoint | null>();
  private readonly receipts = new Map<string, ReceiptRecord[]>();
  private readonly hashes = new Map<string, string>();

  constructor(private readonly db?: DatabaseSync) {}

  saveDefinition(def: EventAutomationDefinition): PersistedEventAutomation {
    const nowIso = new Date().toISOString();
    const defHash = def.definitionHash ?? hashDefinitionCode(def.code);
    if (this.db) {
      const existing = this.getPersisted(def.id);
      const resetState = existing && existing.definitionHash !== defHash;
      const state = resetState ? null : (existing?.state ?? null);
      const checkpoint = resetState ? null : (existing?.checkpoint ?? null);
      cachedStatement(
        this.db,
        `INSERT INTO event_automations
           (id, agent_id, name, code, definition_hash, enabled, state_json, checkpoint_json, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           agent_id = excluded.agent_id,
           name = excluded.name,
           code = excluded.code,
           definition_hash = excluded.definition_hash,
           enabled = excluded.enabled,
           state_json = excluded.state_json,
           checkpoint_json = excluded.checkpoint_json,
           updated_at = excluded.updated_at`,
      ).run(
        def.id,
        def.agentId ?? "",
        def.name,
        def.code,
        defHash,
        def.enabled ? 1 : 0,
        state ? JSON.stringify(state) : null,
        checkpoint ? JSON.stringify(checkpoint) : null,
        nowIso,
      );
      return { ...def, definitionHash: defHash, state, checkpoint, updatedAt: nowIso };
    }
    this.syncDefinitionHash({ ...def, definitionHash: defHash });
    return {
      ...def,
      definitionHash: defHash,
      state: this.getState(def.id),
      checkpoint: this.getCheckpoint(def.id),
      updatedAt: nowIso,
    };
  }

  listDefinitions(): PersistedEventAutomation[] {
    if (!this.db) return [];
    const rows = databaseRows(
      cachedStatement(
        this.db,
        `SELECT id, agent_id, name, code, definition_hash, enabled, state_json, checkpoint_json, updated_at
         FROM event_automations ORDER BY updated_at DESC`,
      ).all(),
    );
    return rows.map((row) => ({
      id: requiredStringColumn(row, "id"),
      agentId: optionalStringColumn(row, "agent_id") ?? "",
      name: requiredStringColumn(row, "name"),
      code: requiredStringColumn(row, "code"),
      definitionHash: requiredStringColumn(row, "definition_hash"),
      enabled: requiredNumberColumn(row, "enabled") === 1,
      state: this.parseJsonObject(optionalStringColumn(row, "state_json")),
      checkpoint: this.parseCheckpoint(optionalStringColumn(row, "checkpoint_json")),
      updatedAt: requiredStringColumn(row, "updated_at"),
    }));
  }

  getPersisted(id: string): PersistedEventAutomation | null {
    if (!this.db) return null;
    const row = databaseRow(
      cachedStatement(
        this.db,
        `SELECT id, agent_id, name, code, definition_hash, enabled, state_json, checkpoint_json, updated_at
         FROM event_automations WHERE id = ?`,
      ).get(id),
    );
    if (!row) return null;
    return {
      id: requiredStringColumn(row, "id"),
      agentId: optionalStringColumn(row, "agent_id") ?? "",
      name: requiredStringColumn(row, "name"),
      code: requiredStringColumn(row, "code"),
      definitionHash: requiredStringColumn(row, "definition_hash"),
      enabled: requiredNumberColumn(row, "enabled") === 1,
      state: this.parseJsonObject(optionalStringColumn(row, "state_json")),
      checkpoint: this.parseCheckpoint(optionalStringColumn(row, "checkpoint_json")),
      updatedAt: requiredStringColumn(row, "updated_at"),
    };
  }

  private parseJsonObject(raw: string | null): Record<string, unknown> | null {
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null;
    } catch {
      return null;
    }
  }

  private parseCheckpoint(raw: string | null): AutomationCheckpoint | null {
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as Partial<AutomationCheckpoint>;
      if (parsed && Array.isArray(parsed.types)) {
        return {
          types: parsed.types.filter((t): t is string => typeof t === "string"),
          ...(typeof parsed.key === "string" ? { key: parsed.key } : {}),
          ...(typeof parsed.at === "number" ? { at: parsed.at } : {}),
        };
      }
      return null;
    } catch {
      return null;
    }
  }

  getState(automationId: string): Record<string, unknown> | null {
    if (this.db) return this.getPersisted(automationId)?.state ?? null;
    return this.states.get(automationId) ?? null;
  }

  getCheckpoint(automationId: string): AutomationCheckpoint | null {
    if (this.db) return this.getPersisted(automationId)?.checkpoint ?? null;
    return this.checkpoints.get(automationId) ?? null;
  }

  private syncDefinitionHash(def: EventAutomationDefinition): void {
    const nextHash = def.definitionHash ?? hashDefinitionCode(def.code);
    if (this.db) {
      const existing = this.getPersisted(def.id);
      if (!existing || existing.definitionHash !== nextHash) {
        this.saveDefinition({ ...def, definitionHash: nextHash });
      }
      return;
    }
    const prev = this.hashes.get(def.id);
    if (prev && prev !== nextHash) {
      this.states.delete(def.id);
      this.checkpoints.delete(def.id);
    }
    this.hashes.set(def.id, nextHash);
  }

  private pruneAndCheckDuplicate(automationId: string, eventId: string, now: number): boolean {
    if (this.db) {
      const cutoff = now - RECEIPT_TTL_MS;
      cachedStatement(
        this.db,
        "DELETE FROM event_automation_receipts WHERE automation_id = ? AND received_at < ?",
      ).run(automationId, cutoff);
      const exists = databaseRow(
        cachedStatement(
          this.db,
          "SELECT 1 AS ok FROM event_automation_receipts WHERE automation_id = ? AND event_id = ?",
        ).get(automationId, eventId),
      );
      if (exists) return true;
      cachedStatement(
        this.db,
        "INSERT INTO event_automation_receipts (automation_id, event_id, received_at) VALUES (?, ?, ?)",
      ).run(automationId, eventId, now);
      return false;
    }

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
  ):
    | {
        ok: true;
        value: {
          state?: Record<string, unknown> | null;
          resume?: AutomationCheckpoint;
          send?: { prompt?: string };
          done?: boolean;
        } | null;
      }
    | { ok: false; error: string } {
    if (UNSAFE_SCRIPT_PATTERN.test(code)) {
      return { ok: false, error: "Event script references disallowed runtime globals or prototype properties." };
    }
    try {
      const child = spawnSync(
        process.execPath,
        ["--input-type=module", "-e", EVENT_WORKER_SCRIPT],
        {
          input: JSON.stringify({ code, event, state, now }),
          env: { ELECTRON_RUN_AS_NODE: "1" },
          encoding: "utf8",
          timeout: SCRIPT_TIMEOUT_MS,
          maxBuffer: 256 * 1024,
        },
      );
      if (child.error) {
        return { ok: false, error: child.error.message };
      }
      if (child.status !== 0) {
        return { ok: false, error: (child.stderr || "Event script exited non-zero.").trim().slice(0, 400) };
      }
      const parsed = JSON.parse(child.stdout || "null") as {
        ok?: boolean;
        value?: unknown;
      } | null;
      const result = parsed?.value ?? null;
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
    const checkpoint = this.getCheckpoint(def.id);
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
      if (this.db) {
        withTransaction(this.db, () => {
          cachedStatement(
            this.db!,
            `UPDATE event_automations
             SET state_json = ?, checkpoint_json = ?, updated_at = ?
             WHERE id = ?`,
          ).run(
            nextState ? JSON.stringify(nextState) : null,
            nextCheckpoint ? JSON.stringify(nextCheckpoint) : null,
            new Date(now).toISOString(),
            def.id,
          );
        });
      } else {
        this.states.set(def.id, nextState);
        this.checkpoints.set(def.id, nextCheckpoint);
      }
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
