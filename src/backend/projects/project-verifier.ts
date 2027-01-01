import { spawn } from "node:child_process";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import type { ProjectVerificationStepResult } from "@spark/contracts/ipc-projects";

const MAX_OUTPUT_CHARS = 8000;
const STEP_TIMEOUT_MS = 120_000;

async function fileExists(p: string): Promise<boolean> {
  return stat(p).then(
    () => true,
    () => false,
  );
}

export async function detectVerificationCommands(cwd: string): Promise<string[]> {
  const cmds: string[] = [];
  if (await fileExists(join(cwd, "package.json"))) {
    try {
      const pkg = JSON.parse(await readFile(join(cwd, "package.json"), "utf8")) as {
        scripts?: Record<string, string>;
      };
      const hasBun = (await fileExists(join(cwd, "bun.lock"))) || (await fileExists(join(cwd, "bun.lockb")));
      const runner = hasBun ? "bun run" : "npm run";
      const scripts = pkg.scripts ?? {};
      for (const candidate of ["typecheck", "typecheck:node", "lint", "test", "build"]) {
        if (scripts[candidate]) cmds.push(`${runner} ${candidate}`);
      }
    } catch {
      // ignore invalid package.json
    }
  }
  if (await fileExists(join(cwd, "Cargo.toml"))) {
    cmds.push("cargo check", "cargo test");
  }
  if (await fileExists(join(cwd, "go.mod"))) {
    cmds.push("go vet ./...", "go test ./...");
  }
  if (await fileExists(join(cwd, "pyproject.toml"))) {
    cmds.push("pytest");
  }
  return [...new Set(cmds)];
}

function terminateProcessTree(child: ReturnType<typeof spawn>, isWin: boolean): void {
  const pid = child.pid;
  if (typeof pid !== "number") {
    try {
      child.kill();
    } catch {
      // ignore already exited child
    }
    return;
  }
  if (isWin) {
    try {
      const killer = spawn("taskkill", ["/pid", String(pid), "/T", "/F"], {
        windowsHide: true,
        stdio: "ignore",
      });
      killer.once("error", () => {
        try {
          child.kill();
        } catch {
          // ignore
        }
      });
      killer.unref();
    } catch {
      try {
        child.kill();
      } catch {
        // ignore
      }
    }
    return;
  }
  try {
    process.kill(-pid, "SIGTERM");
  } catch {
    try {
      child.kill("SIGTERM");
    } catch {
      // ignore
    }
  }
}

export async function runVerificationStep(
  cwd: string,
  command: string,
  options?: { timeoutMs?: number },
): Promise<ProjectVerificationStepResult> {
  const started = Date.now();
  const timeoutMs = options?.timeoutMs ?? STEP_TIMEOUT_MS;
  return await new Promise<ProjectVerificationStepResult>((resolveStep) => {
    let output = "";
    let finished = false;
    const isWin = process.platform === "win32";
    const child = spawn(
      isWin ? "powershell.exe" : "/bin/sh",
      isWin ? ["-NoProfile", "-Command", command] : ["-c", command],
      {
        cwd,
        windowsHide: true,
        detached: !isWin,
        stdio: ["ignore", "pipe", "pipe"],
      },
    );

    const timer = setTimeout(() => {
      if (finished) return;
      finished = true;
      terminateProcessTree(child, isWin);
      resolveStep({
        command,
        exitCode: 124,
        passed: false,
        output: `${output}\n[Timed out after ${timeoutMs / 1000}s]`.slice(-MAX_OUTPUT_CHARS),
        durationMs: Date.now() - started,
      });
    }, timeoutMs);

    const append = (chunk: Buffer) => {
      if (output.length < MAX_OUTPUT_CHARS * 2) {
        output += chunk.toString("utf8");
      }
    };
    child.stdout?.on("data", append);
    child.stderr?.on("data", append);

    child.once("error", (err) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      resolveStep({
        command,
        exitCode: 1,
        passed: false,
        output: String(err).slice(-MAX_OUTPUT_CHARS),
        durationMs: Date.now() - started,
      });
    });

    child.once("exit", (code) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      const exitCode = code ?? 1;
      resolveStep({
        command,
        exitCode,
        passed: exitCode === 0,
        output: output.slice(-MAX_OUTPUT_CHARS),
        durationMs: Date.now() - started,
      });
    });
  });
}
