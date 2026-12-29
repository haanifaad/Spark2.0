import { randomUUID } from "node:crypto";
import vm from "node:vm";

export interface BurgerAskRequest {
  kind: "ai" | "decide";
  stepKey: string;
  label?: string;
  prompt: string;
  cases?: string[];
  input?: unknown;
}

export type BurgerRunResult =
  | { status: "completed"; runId: string; output: unknown; completedSteps: number }
  | { status: "paused"; runId: string; ask: BurgerAskRequest; completedSteps: number }
  | { status: "failed"; runId: string; error: string };

interface BurgerRunState {
  runId: string;
  code: string;
  args: Record<string, unknown>;
  memo: Map<string, unknown>;
  pendingKey: string | null;
}

class PauseForJudgmentError extends Error {
  constructor(readonly ask: BurgerAskRequest) {
    super(`PAUSE:${ask.stepKey}`);
  }
}

export function extractScriptFromSkillMarkdown(markdown: string): string | null {
  const match = /```(?:js|javascript)\s*\n([\s\S]*?)```/i.exec(markdown);
  return match?.[1]?.trim() || null;
}

export class ScriptBurgerRunner {
  private readonly runs = new Map<string, BurgerRunState>();

  async start(
    code: string,
    args: Record<string, unknown>,
    executors: {
      runStep: (kind: "app" | "shell" | "browser" | "file", id: string, payload: Record<string, unknown>) => Promise<unknown>;
    },
  ): Promise<BurgerRunResult> {
    const runState: BurgerRunState = {
      runId: randomUUID(),
      code,
      args: structuredClone(args),
      memo: new Map(),
      pendingKey: null,
    };
    this.runs.set(runState.runId, runState);
    return this.drive(runState, executors);
  }

  async resume(
    runId: string,
    response: unknown,
    executors: {
      runStep: (kind: "app" | "shell" | "browser" | "file", id: string, payload: Record<string, unknown>) => Promise<unknown>;
    },
  ): Promise<BurgerRunResult> {
    const runState = this.runs.get(runId);
    if (!runState) return { status: "failed", runId, error: "Script Burger run not found." };
    if (runState.pendingKey) {
      runState.memo.set(runState.pendingKey, response);
      runState.pendingKey = null;
    }
    return this.drive(runState, executors);
  }

  private async drive(
    runState: BurgerRunState,
    executors: {
      runStep: (kind: "app" | "shell" | "browser" | "file", id: string, payload: Record<string, unknown>) => Promise<unknown>;
    },
  ): Promise<BurgerRunResult> {
    const callCounter = new Map<string, number>();
    const nextKey = (prefix: string, id: string) => {
      const idx = callCounter.get(`${prefix}:${id}`) ?? 0;
      callCounter.set(`${prefix}:${id}`, idx + 1);
      return `${prefix}:${id}#${idx}`;
    };

    const memoStep = async (
      kind: "app" | "shell" | "browser" | "file",
      id: string,
      payload: Record<string, unknown>,
    ) => {
      const key = nextKey(kind, id);
      if (runState.memo.has(key)) return runState.memo.get(key);
      const val = await executors.runStep(kind, id, payload);
      runState.memo.set(key, val);
      return val;
    };

    const step = {
      app: (id: string, payload: Record<string, unknown>) => memoStep("app", id, payload),
      shell: (id: string, payload: Record<string, unknown>) => memoStep("shell", id, payload),
      browser: (id: string, payload: Record<string, unknown>) => memoStep("browser", id, payload),
      file: (id: string, payload: Record<string, unknown>) => memoStep("file", id, payload),
    };

    const ask = {
      ai: async (id: string, req: { label?: string; prompt: string; input?: unknown }) => {
        const key = nextKey("ask.ai", id);
        if (runState.memo.has(key)) return runState.memo.get(key);
        throw new PauseForJudgmentError({
          kind: "ai",
          stepKey: key,
          label: req.label,
          prompt: req.prompt,
          input: req.input,
        });
      },
      decide: async (id: string, req: { label?: string; prompt: string; cases: string[]; input?: unknown }) => {
        const key = nextKey("ask.decide", id);
        if (runState.memo.has(key)) {
          const val = String(runState.memo.get(key));
          if (!req.cases.includes(val)) {
            throw new Error(`Decide response "${val}" must be one of: ${req.cases.join(", ")}`);
          }
          return val;
        }
        throw new PauseForJudgmentError({
          kind: "decide",
          stepKey: key,
          label: req.label,
          prompt: req.prompt,
          cases: req.cases,
          input: req.input,
        });
      },
    };

    try {
      const sandbox = vm.createContext({
        args: structuredClone(runState.args),
        step,
        ask,
        JSON,
        Math,
        Date,
        Array,
        Object,
        Map,
        Set,
        RegExp,
        Promise,
      });
      const wrapped = `(async function() {\n${runState.code}\n})()`;
      const output = await vm.runInContext(wrapped, sandbox, { timeout: 5_000 });
      this.runs.delete(runState.runId);
      return {
        status: "completed",
        runId: runState.runId,
        output,
        completedSteps: runState.memo.size,
      };
    } catch (err) {
      if (err instanceof PauseForJudgmentError) {
        runState.pendingKey = err.ask.stepKey;
        return {
          status: "paused",
          runId: runState.runId,
          ask: err.ask,
          completedSteps: runState.memo.size,
        };
      }
      this.runs.delete(runState.runId);
      return {
        status: "failed",
        runId: runState.runId,
        error: err instanceof Error ? err.message : "Script Burger failed.",
      };
    }
  }
}
