import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline";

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

const UNSAFE_BURGER_PATTERN =
  /\b(?:process|globalThis|require|__proto__|constructor|Reflect|getBuiltinModule|mainModule|binding|eval|Function)\b|\bimport\s*\(/;
const BURGER_WALL_TIMEOUT_MS = 10_000;

const BURGER_CHILD_RUNNER = `
import { createInterface } from "node:readline";
import { Script, compileFunction, createContext } from "node:vm";
const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
const lines = [];
let resolveLine = null;
rl.on("line", (line) => {
  if (resolveLine) { const r = resolveLine; resolveLine = null; r(line); }
  else lines.push(line);
});
function nextLine() {
  if (lines.length > 0) return Promise.resolve(lines.shift());
  return new Promise((resolve) => { resolveLine = resolve; });
}
const init = JSON.parse(await nextLine());
const rejectDynamicImport = () => {
  throw new Error("Dynamic import is disabled.");
};
async function hostRpc(msgJson, cb) {
  try {
    process.stdout.write(String(msgJson) + "\\n");
    const resp = JSON.parse(await nextLine());
    if (!resp.ok) {
      cb(String(resp.error || "Step failed"), null);
      return;
    }
    cb(null, resp.value === undefined ? null : JSON.stringify(resp.value));
  } catch (err) {
    cb(err?.message || String(err), null);
  }
}
const BOOTSTRAP_BODY = [
  '"use strict";',
  'const parsedArgs = JSON.parse(rawArgsJson);',
  'function sendRpc(payloadObj) {',
  '  const msgJson = JSON.stringify(payloadObj);',
  '  return new Promise((resolve, reject) => {',
  '    hostRpc(msgJson, (errText, valueJson) => {',
  '      if (errText !== null) {',
  '        reject(new Error(errText));',
  '        return;',
  '      }',
  '      resolve(valueJson === null ? undefined : JSON.parse(valueJson));',
  '    });',
  '  });',
  '}',
  'const step = {',
  '  app: (id, payload) => sendRpc({ op: "step", kind: "app", id, payload }),',
  '  shell: (id, payload) => sendRpc({ op: "step", kind: "shell", id, payload }),',
  '  browser: (id, payload) => sendRpc({ op: "step", kind: "browser", id, payload }),',
  '  file: (id, payload) => sendRpc({ op: "step", kind: "file", id, payload }),',
  '};',
  'const ask = {',
  '  ai: (id, req) => sendRpc({ op: "ask", kind: "ai", id, req }),',
  '  decide: (id, req) => sendRpc({ op: "ask", kind: "decide", id, req }),',
  '};',
  'return { args: parsedArgs, step, ask };',
].join("\\n");
try {
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  new AsyncFunction("args", "step", "ask", init.code);
  const context = createContext(Object.create(null), {
    codeGeneration: { strings: false, wasm: false },
  });
  const bootstrap = compileFunction(BOOTSTRAP_BODY, ["hostRpc", "rawArgsJson"], {
    parsingContext: context,
    importModuleDynamically: rejectDynamicImport,
  });
  const serializeDone = compileFunction(
    'return JSON.stringify({ op: "done", output: out });',
    ["out"],
    { parsingContext: context, importModuleDynamically: rejectDynamicImport },
  );
  const script = new Script(
    '(async function(args, step, ask) {\\n"use strict";\\n' + init.code + '\\n})',
    { importModuleDynamically: rejectDynamicImport },
  );
  const userFn = script.runInContext(context);
  const env = bootstrap(hostRpc, JSON.stringify(init.args ?? {}));
  const output = await userFn(env.args, env.step, env.ask);
  process.stdout.write(serializeDone(output) + "\\n");
} catch (err) {
  process.stdout.write(JSON.stringify({ op: "error", message: err?.message || String(err) }) + "\\n");
}
process.exit(0);
`;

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
    if (UNSAFE_BURGER_PATTERN.test(code)) {
      return {
        status: "failed",
        runId: randomUUID(),
        error: "Script Burger references disallowed runtime globals or prototype properties.",
      };
    }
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

    const child = spawn(process.execPath, ["--input-type=module", "-e", BURGER_CHILD_RUNNER], {
      env: { ELECTRON_RUN_AS_NODE: "1" },
      stdio: ["pipe", "pipe", "pipe"],
    });

    return new Promise<BurgerRunResult>((resolve) => {
      let settled = false;
      const finish = (res: BurgerRunResult) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (!child.killed) child.kill("SIGKILL");
        resolve(res);
      };

      const timer = setTimeout(() => {
        this.runs.delete(runState.runId);
        finish({ status: "failed", runId: runState.runId, error: "Script Burger execution timed out." });
      }, BURGER_WALL_TIMEOUT_MS);

      const rl = createInterface({ input: child.stdout, crlfDelay: Infinity });
      rl.on("line", async (line) => {
        if (settled) return;
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(line) as Record<string, unknown>;
        } catch {
          return;
        }
        if (msg.op === "done") {
          this.runs.delete(runState.runId);
          finish({ status: "completed", runId: runState.runId, output: msg.output, completedSteps: runState.memo.size });
          return;
        }
        if (msg.op === "error") {
          this.runs.delete(runState.runId);
          finish({ status: "failed", runId: runState.runId, error: String(msg.message ?? "Script Burger failed.") });
          return;
        }
        if (msg.op === "step") {
          const kind = msg.kind as "app" | "shell" | "browser" | "file";
          const id = String(msg.id ?? "");
          const key = nextKey(kind, id);
          try {
            const value = runState.memo.has(key)
              ? runState.memo.get(key)
              : await executors.runStep(kind, id, (msg.payload as Record<string, unknown>) ?? {});
            runState.memo.set(key, value);
            child.stdin.write(`${JSON.stringify({ ok: true, value })}\n`);
          } catch (err) {
            child.stdin.write(
              `${JSON.stringify({ ok: false, error: err instanceof Error ? err.message : "Step failed" })}\n`,
            );
          }
          return;
        }
        if (msg.op === "ask") {
          const kind = msg.kind === "decide" ? "decide" : "ai";
          const id = String(msg.id ?? "");
          const req = (msg.req as { label?: string; prompt: string; cases?: string[]; input?: unknown }) ?? { prompt: "" };
          const key = nextKey(`ask.${kind}`, id);
          if (runState.memo.has(key)) {
            const val = runState.memo.get(key);
            if (kind === "decide" && Array.isArray(req.cases) && !req.cases.includes(String(val))) {
              child.stdin.write(
                `${JSON.stringify({ ok: false, error: `Decide response must be one of: ${req.cases.join(", ")}` })}\n`,
              );
              return;
            }
            child.stdin.write(`${JSON.stringify({ ok: true, value: val })}\n`);
            return;
          }
          runState.pendingKey = key;
          finish({
            status: "paused",
            runId: runState.runId,
            ask: {
              kind,
              stepKey: key,
              label: req.label,
              prompt: req.prompt,
              ...(req.cases ? { cases: req.cases } : {}),
              input: req.input,
            },
            completedSteps: runState.memo.size,
          });
        }
      });

      child.on("exit", (code) => {
        if (!settled && code !== 0) {
          this.runs.delete(runState.runId);
          finish({ status: "failed", runId: runState.runId, error: `Script Burger process exited (${code}).` });
        }
      });

      child.stdin.write(`${JSON.stringify({ code: runState.code, args: runState.args })}\n`);
    });
  }
}
