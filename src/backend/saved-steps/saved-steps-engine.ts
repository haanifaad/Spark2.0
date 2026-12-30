import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { databaseRows, requiredNumberColumn, requiredStringColumn } from "../database/database-rows";
import { cachedStatement } from "../database/statement-cache";

export type SavedActionTool =
  | "click"
  | "double_click"
  | "right_click"
  | "type_text"
  | "set_value"
  | "press_key"
  | "scroll"
  | "launch_app"
  | "bring_to_front"
  | "hotkey";

export type RecipeRefusalReason =
  | "no-steps"
  | "too-many-steps"
  | "moment-words"
  | "pixel-or-drag"
  | "typed-text-not-in-request"
  | "final-action"
  | "secret-field"
  | "unlabelled-element";

export interface ElementAnchor {
  role: string;
  label: string;
  path: string[];
}

export interface RecordedComputerCall {
  tool: string;
  args: Record<string, unknown>;
  element?: ElementAnchor;
}

export interface SavedStep {
  tool: SavedActionTool;
  args: Record<string, unknown>;
  element?: ElementAnchor;
}

export interface SavedRecipe {
  id: string;
  request: string;
  steps: SavedStep[];
  createdAt: number;
}

const ACTION_TOOLS = new Set<string>([
  "click",
  "double_click",
  "right_click",
  "type_text",
  "set_value",
  "press_key",
  "scroll",
  "launch_app",
  "bring_to_front",
  "hotkey",
]);
const PIXEL_TOOLS = new Set(["drag", "move_cursor", "zoom"]);
const FINAL_ACTION_WORDS = /\b(send|submit|purchase|buy|pay|delete|remove|confirm order|transfer)\b/i;
const SECRET_FIELD_WORDS = /\b(password|passcode|pin|secret|token|cvv|ssn|api key)\b/i;
const MOMENT_WORDS = /\b(this once|just now|right now|today only)\b/i;
const MAX_STEPS = 40;

export function buildSavedRecipe(
  requestText: string,
  calls: readonly RecordedComputerCall[],
): { ok: true; recipe: SavedRecipe } | { ok: false; refusal: RecipeRefusalReason } {
  if (MOMENT_WORDS.test(requestText)) {
    return { ok: false, refusal: "moment-words" };
  }
  if (calls.length === 0) {
    return { ok: false, refusal: "no-steps" };
  }
  if (calls.length > MAX_STEPS) {
    return { ok: false, refusal: "too-many-steps" };
  }

  const normalizedReq = requestText.toLowerCase();
  const steps: SavedStep[] = [];

  for (const call of calls) {
    if (PIXEL_TOOLS.has(call.tool)) {
      return { ok: false, refusal: "pixel-or-drag" };
    }
    if (!ACTION_TOOLS.has(call.tool)) continue;

    if (call.element) {
      if (!call.element.label.trim()) {
        return { ok: false, refusal: "unlabelled-element" };
      }
      if (SECRET_FIELD_WORDS.test(call.element.label) || SECRET_FIELD_WORDS.test(call.element.role)) {
        return { ok: false, refusal: "secret-field" };
      }
      if (FINAL_ACTION_WORDS.test(call.element.label)) {
        return { ok: false, refusal: "final-action" };
      }
    } else if (call.tool === "click" || call.tool === "double_click" || call.tool === "type_text") {
      return { ok: false, refusal: "unlabelled-element" };
    }

    if ((call.tool === "type_text" || call.tool === "set_value") && typeof call.args.text === "string") {
      const typed = call.args.text.trim().toLowerCase();
      if (typed && !normalizedReq.includes(typed)) {
        return { ok: false, refusal: "typed-text-not-in-request" };
      }
    }

    steps.push({
      tool: call.tool as SavedActionTool,
      args: structuredClone(call.args),
      ...(call.element ? { element: structuredClone(call.element) } : {}),
    });
  }

  if (steps.length === 0) {
    return { ok: false, refusal: "no-steps" };
  }
  return {
    ok: true,
    recipe: {
      id: randomUUID(),
      request: requestText.trim(),
      steps,
      createdAt: Date.now(),
    },
  };
}

export type SavedReplayOutcome =
  | { kind: "done"; executed: number }
  | { kind: "declined"; stepIndex: number; tool: SavedActionTool }
  | { kind: "failed"; stepIndex: number; error: string }
  | { kind: "aborted" };

export async function replaySavedRecipe(
  recipe: SavedRecipe,
  deps: {
    resolveTarget(anchor: ElementAnchor): Promise<{ ok: true; handle: string } | { ok: false; error: string }>;
    askApproval(step: SavedStep, index: number): Promise<boolean>;
    execute(step: SavedStep, targetHandle?: string): Promise<{ ok: boolean; error?: string }>;
    signal?: AbortSignal;
  },
): Promise<SavedReplayOutcome> {
  let executed = 0;
  for (let i = 0; i < recipe.steps.length; i += 1) {
    if (deps.signal?.aborted) return { kind: "aborted" };
    const step = recipe.steps[i];
    if (!step) continue;

    let handle: string | undefined;
    if (step.element) {
      const resolved = await deps.resolveTarget(step.element);
      if (!resolved.ok) return { kind: "failed", stepIndex: i, error: resolved.error };
      handle = resolved.handle;
    }

    const approved = await deps.askApproval(step, i);
    if (deps.signal?.aborted) return { kind: "aborted" };
    if (!approved) return { kind: "declined", stepIndex: i, tool: step.tool };

    const res = await deps.execute(step, handle);
    if (!res.ok) return { kind: "failed", stepIndex: i, error: res.error ?? "Execution failed." };
    executed += 1;
  }
  return { kind: "done", executed };
}

export interface PersistedSavedRecipe extends SavedRecipe {
  agentId: string;
}

export class SavedRecipeStore {
  constructor(private readonly db: DatabaseSync) {}

  save(agentId: string, recipe: SavedRecipe): PersistedSavedRecipe {
    cachedStatement(
      this.db,
      `INSERT INTO saved_recipes (id, agent_id, request_text, steps_json, created_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         agent_id = excluded.agent_id,
         request_text = excluded.request_text,
         steps_json = excluded.steps_json`,
    ).run(recipe.id, agentId, recipe.request, JSON.stringify(recipe.steps), recipe.createdAt);
    return { ...recipe, agentId };
  }

  list(agentId?: string): PersistedSavedRecipe[] {
    const rows = databaseRows(
      agentId
        ? cachedStatement(
            this.db,
            "SELECT id, agent_id, request_text, steps_json, created_at FROM saved_recipes WHERE agent_id = ? ORDER BY created_at DESC LIMIT 100",
          ).all(agentId)
        : cachedStatement(
            this.db,
            "SELECT id, agent_id, request_text, steps_json, created_at FROM saved_recipes ORDER BY created_at DESC LIMIT 100",
          ).all(),
    );
    return rows.map((row) => ({
      id: requiredStringColumn(row, "id"),
      agentId: requiredStringColumn(row, "agent_id"),
      request: requiredStringColumn(row, "request_text"),
      steps: JSON.parse(requiredStringColumn(row, "steps_json")) as SavedStep[],
      createdAt: requiredNumberColumn(row, "created_at"),
    }));
  }

  remove(id: string): void {
    cachedStatement(this.db, "DELETE FROM saved_recipes WHERE id = ?").run(id);
  }
}
