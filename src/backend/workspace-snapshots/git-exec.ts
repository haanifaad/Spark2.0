import { spawn } from "node:child_process";
import { Effect } from "effect";
import { windowsRegistryPathFolders, windowsWhere } from "../cli";
import { limitProcessOutputDrain, releaseProcessOutput, stopUnspawned } from "../process-launch";
import { withoutSlashBeforeDrive } from "../workspace-paths";

export interface GitExecOptions {
  env?: NodeJS.ProcessEnv;
  allowExitCodes?: readonly number[];
  maxStdoutBytes?: number;
}

export interface GitExecResult {
  code: number;
  stdout: Buffer;
  stderr: string;
}

const DEFAULT_MAX_STDOUT_BYTES = 16 * 1024 * 1024;
let cachedGitBinaryPromise: Promise<string | null> | null = null;

async function findGitBinary(): Promise<string | null> {
  if (process.platform === "win32") {
    const rawPathOut = await windowsWhere("git", process.env.PATH ?? null).catch(() => "");
    const fromPath = rawPathOut.split(/\r?\n/u).map((line) => line.trim()).find(Boolean);
    if (fromPath) return fromPath;
    const regFolders = await Effect.runPromise(windowsRegistryPathFolders()).catch(() => [] as string[]);
    if (regFolders.length > 0) {
      const rawRegOut = await windowsWhere("git", regFolders.join(";")).catch(() => "");
      const fromRegistry = rawRegOut.split(/\r?\n/u).map((line) => line.trim()).find(Boolean);
      if (fromRegistry) return fromRegistry;
    }
    return null;
  }

  return await new Promise<string | null>((resolveGit) => {
    const child = spawn("git", ["--version"], { shell: false, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    limitProcessOutputDrain(child);
    child.once("error", () => {
      releaseProcessOutput(child);
      resolveGit(null);
    });
    child.once("exit", (code) => {
      releaseProcessOutput(child);
      resolveGit(code === 0 ? "git" : null);
    });
  });
}

export function resolveGitBinary(): Promise<string | null> {
  if (!cachedGitBinaryPromise) {
    cachedGitBinaryPromise = findGitBinary();
  }
  return cachedGitBinaryPromise;
}

export async function runGit(cwd: string, args: readonly string[], options: GitExecOptions = {}): Promise<GitExecResult> {
  const gitBinary = await resolveGitBinary();
  if (!gitBinary) {
    throw new Error("Git executable is not available.");
  }

  const normalizedCwd = withoutSlashBeforeDrive(cwd);
  const fullArgs = [
    "--no-optional-locks",
    "-c",
    "core.quotepath=false",
    "-c",
    "core.longpaths=true",
    ...args,
  ];
  const maxStdoutBytes = options.maxStdoutBytes ?? DEFAULT_MAX_STDOUT_BYTES;
  const allowExitCodes = options.allowExitCodes ?? [0];

  return await new Promise<GitExecResult>((resolveRun, rejectRun) => {
    const child = spawn(gitBinary, fullArgs, {
      cwd: normalizedCwd,
      env: options.env ? { ...process.env, ...options.env } : process.env,
      shell: false,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });

    limitProcessOutputDrain(child);
    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let stdoutLength = 0;
    let settled = false;

    const fail = (error: Error): void => {
      if (settled) return;
      settled = true;
      stopUnspawned(child);
      releaseProcessOutput(child);
      rejectRun(error);
    };

    child.stdout?.on("data", (chunk: Buffer) => {
      stdoutLength += chunk.length;
      if (stdoutLength > maxStdoutBytes) {
        fail(new Error(`Git command output exceeded ${maxStdoutBytes} bytes.`));
        return;
      }
      stdoutChunks.push(chunk);
    });

    child.stderr?.on("data", (chunk: Buffer) => {
      if (stderrChunks.reduce((sum, item) => sum + item.length, 0) < 64 * 1024) {
        stderrChunks.push(chunk);
      }
    });

    child.once("error", (error) => {
      fail(error instanceof Error ? error : new Error(String(error)));
    });

    child.once("exit", (code) => {
      if (settled) return;
      settled = true;
      releaseProcessOutput(child);
      const exitCode = code ?? 1;
      const stderr = Buffer.concat(stderrChunks).toString("utf8").trim();
      if (!allowExitCodes.includes(exitCode)) {
        rejectRun(new Error(`git ${args[0] ?? ""} failed (${exitCode}): ${stderr || "unknown error"}`));
        return;
      }
      resolveRun({
        code: exitCode,
        stdout: Buffer.concat(stdoutChunks),
        stderr,
      });
    });
  });
}
