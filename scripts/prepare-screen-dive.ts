import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  symlinkSync,
  unlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const REPO_ROOT = resolve(import.meta.dir, "..");
const SOURCE_ROOT = join(REPO_ROOT, "screen-dive");
const VENDOR_ROOT = join(REPO_ROOT, "vendor", "screen-dive");

const RUNTIME_ENTRIES = [
  "package.json",
  "assets",
  "dist",
  "dist-electron",
  "plugins",
] as const;

const NATIVE_ENGINE_REL = join("engine", "screendive-native.exe");
const ELECTRON_EXE_REL =
  process.platform === "win32"
    ? "electron.exe"
    : process.platform === "darwin"
      ? join("Electron.app", "Contents", "MacOS", "Electron")
      : "electron";

function resolveDepsRoot(): string | null {
  const candidates = [
    SOURCE_ROOT,
    process.env.SCREENDIVE_DEPS_ROOT ? resolve(process.env.SCREENDIVE_DEPS_ROOT) : null,
    resolve(REPO_ROOT, "..", "Screen dive"),
  ].filter((value): value is string => value !== null);

  for (const candidate of candidates) {
    if (
      existsSync(join(candidate, "node_modules", "vite", "bin", "vite.js")) &&
      existsSync(join(candidate, "node_modules", "typescript", "bin", "tsc"))
    ) {
      return candidate;
    }
  }
  return null;
}

function runNodeTool(cwd: string, scriptPath: string, args: string[]): void {
  const result = spawnSync(process.execPath, [scriptPath, ...args], {
    cwd,
    stdio: "inherit",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`Command failed (${result.status ?? "unknown"}): ${scriptPath} ${args.join(" ")}`);
  }
}

function runBuildIn(cwd: string, depsRoot: string): void {
  rmSync(join(cwd, "dist"), { recursive: true, force: true });
  rmSync(join(cwd, "dist-electron"), { recursive: true, force: true });

  const viteBin = join(depsRoot, "node_modules", "vite", "bin", "vite.js");
  const tscBin = join(depsRoot, "node_modules", "typescript", "bin", "tsc");

  runNodeTool(cwd, viteBin, ["build"]);
  runNodeTool(cwd, tscBin, ["-p", "tsconfig.electron.json"]);
}

function copyRuntimeArtifacts(builtRoot: string, destinationRoot: string, depsRoot: string): void {
  rmSync(destinationRoot, { recursive: true, force: true });
  mkdirSync(destinationRoot, { recursive: true });

  for (const entry of RUNTIME_ENTRIES) {
    const src = join(builtRoot, entry);
    if (!existsSync(src)) {
      if (entry === "plugins") continue;
      throw new Error(`Missing required Screen Dive runtime entry: ${src}`);
    }
    cpSync(src, join(destinationRoot, entry), { recursive: true });
  }

  const engineSrc = join(SOURCE_ROOT, NATIVE_ENGINE_REL);
  if (existsSync(engineSrc)) {
    mkdirSync(join(destinationRoot, "engine"), { recursive: true });
    cpSync(engineSrc, join(destinationRoot, NATIVE_ENGINE_REL));
  } else {
    console.warn(`Warning: ${engineSrc} not found; run 'npm run build:engine' on Windows if needed.`);
  }

  // Bundle Screen Dive's Electron runtime into vendor/screen-dive/runtime so packaged SPARK
  // builds (which set runAsNode: false and onlyLoadAppFromAsar: true) can launch Screen Dive.
  const electronDistSrc = join(depsRoot, "node_modules", "electron", "dist");
  const electronExeSrc = join(electronDistSrc, ELECTRON_EXE_REL);
  if (existsSync(electronExeSrc)) {
    cpSync(electronDistSrc, join(destinationRoot, "runtime"), { recursive: true });
    console.log(`Bundled Electron runtime from ${electronDistSrc} into ${join(destinationRoot, "runtime")}.`);
  } else {
    throw new Error(
      `Screen Dive Electron runtime not found at ${electronExeSrc}. Run 'npm ci --prefix screen-dive' (or extract the matching Electron zip into node_modules/electron/dist).`,
    );
  }

  // Ensure no stale top-level .js files slipped into dist-electron/.
  const distElectron = join(destinationRoot, "dist-electron");
  for (const entry of readdirSync(distElectron, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith(".js")) {
      rmSync(join(distElectron, entry.name), { force: true });
    }
  }
}

function main(): void {
  if (!existsSync(join(SOURCE_ROOT, "package.json"))) {
    throw new Error(`Canonical Screen Dive source not found at ${SOURCE_ROOT}.`);
  }

  const depsRoot = resolveDepsRoot();
  if (!depsRoot) {
    throw new Error(
      "Screen Dive build dependencies not found. Run 'npm ci --prefix screen-dive' or set SCREENDIVE_DEPS_ROOT.",
    );
  }

  const hasLocalDeps = depsRoot === SOURCE_ROOT;
  if (hasLocalDeps) {
    runBuildIn(SOURCE_ROOT, depsRoot);
    copyRuntimeArtifacts(SOURCE_ROOT, VENDOR_ROOT, depsRoot);
    console.log(`Generated ${VENDOR_ROOT} from canonical source ${SOURCE_ROOT}.`);
    return;
  }

  // Stage sources in a temp directory with a node_modules link when using external dev deps
  // so Spark/screen-dive stays completely clean without untracked node_modules links.
  const stageDir = mkdtempSync(join(tmpdir(), "spark-screen-dive-"));
  const linkPath = join(stageDir, "node_modules");
  let linkCreated = false;
  try {
    cpSync(SOURCE_ROOT, stageDir, {
      recursive: true,
      filter: (src) => !src.includes(`${join("screen-dive", "node_modules")}`),
    });
    symlinkSync(
      join(depsRoot, "node_modules"),
      linkPath,
      process.platform === "win32" ? "junction" : "dir",
    );
    linkCreated = true;

    runBuildIn(stageDir, depsRoot);
    copyRuntimeArtifacts(stageDir, VENDOR_ROOT, depsRoot);
    console.log(`Generated ${VENDOR_ROOT} from canonical source ${SOURCE_ROOT} (deps: ${depsRoot}).`);
  } finally {
    if (linkCreated && existsSync(linkPath)) {
      unlinkSync(linkPath);
    }
    rmSync(stageDir, { recursive: true, force: true });
  }
}

main();
