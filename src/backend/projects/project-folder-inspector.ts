import { readFile, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { type ProjectFolderInspection, projectFolderDisplayName } from "@spark/contracts/ipc-projects";

const STACK_MARKERS: ReadonlyArray<readonly [string, string]> = [
  ["package.json", "Node / JS"],
  ["bun.lock", "Bun"],
  ["bun.lockb", "Bun"],
  ["pnpm-workspace.yaml", "pnpm Monorepo"],
  ["tsconfig.json", "TypeScript"],
  ["Cargo.toml", "Rust"],
  ["pyproject.toml", "Python"],
  ["requirements.txt", "Python"],
  ["go.mod", "Go"],
  ["pom.xml", "Java"],
  ["build.gradle", "Gradle"],
  ["docker-compose.yml", "Docker"],
  ["compose.yaml", "Docker"],
];

const INSTRUCTION_FILES = ["AGENTS.md", "CLAUDE.md", ".cursorrules", ".github/copilot-instructions.md"] as const;

const EXECUTABLE_CONFIGS = [
  ".vscode/tasks.json",
  ".vscode/settings.json",
  ".husky/pre-commit",
  ".spark/hooks.json",
  ".claude/settings.json",
] as const;

const PACKAGE_LIFECYCLE_SCRIPTS = ["preinstall", "install", "postinstall", "prepare"] as const;

async function detectPackageLifecycleScripts(folderPath: string): Promise<string[]> {
  const pkgPath = join(folderPath, "package.json");
  try {
    const raw = await readFile(pkgPath, "utf8");
    const parsed = JSON.parse(raw) as { scripts?: Record<string, unknown> };
    const scripts = parsed.scripts;
    if (!scripts || typeof scripts !== "object") return [];
    const hits: string[] = [];
    for (const name of PACKAGE_LIFECYCLE_SCRIPTS) {
      const value = scripts[name];
      if (typeof value === "string" && value.trim().length > 0) {
        hits.push(`package.json (scripts.${name})`);
      }
    }
    return hits;
  } catch {
    return [];
  }
}

async function pathExists(candidate: string): Promise<boolean> {
  return stat(candidate).then(
    () => true,
    () => false,
  );
}

async function readGitBranch(folderPath: string): Promise<{ isGitRepo: boolean; gitBranch: string | null }> {
  const gitEntry = join(folderPath, ".git");
  const stats = await stat(gitEntry).catch(() => null);
  if (!stats) return { isGitRepo: false, gitBranch: null };
  try {
    let headPath = join(gitEntry, "HEAD");
    if (stats.isFile()) {
      const pointer = await readFile(gitEntry, "utf8");
      const match = pointer.match(/^gitdir:\s*(.+)$/m);
      if (match?.[1]) {
        headPath = resolve(folderPath, match[1].trim(), "HEAD");
      }
    }
    const head = (await readFile(headPath, "utf8")).trim();
    const refMatch = head.match(/^ref:\s*refs\/heads\/(.+)$/);
    return { isGitRepo: true, gitBranch: refMatch?.[1] ?? head.slice(0, 8) };
  } catch {
    return { isGitRepo: true, gitBranch: null };
  }
}

export async function inspectProjectFolder(rawPath: string): Promise<ProjectFolderInspection> {
  const folderPath = resolve(rawPath);
  const name = projectFolderDisplayName(folderPath);
  const rootStats = await stat(folderPath).catch(() => null);
  if (!rootStats?.isDirectory()) {
    return {
      path: folderPath,
      name,
      exists: false,
      isGitRepo: false,
      gitBranch: null,
      stackMarkers: [],
      instructionFiles: [],
      executableConfigs: [],
      needsTrust: false,
    };
  }

  const [{ isGitRepo, gitBranch }, stackHits, instructionHits, execHits, pkgLifecycleHits] = await Promise.all([
    readGitBranch(folderPath),
    Promise.all(
      STACK_MARKERS.map(async ([file, label]) => ((await pathExists(join(folderPath, file))) ? label : null)),
    ),
    Promise.all(
      INSTRUCTION_FILES.map(async (file) => ((await pathExists(join(folderPath, file))) ? file : null)),
    ),
    Promise.all(
      EXECUTABLE_CONFIGS.map(async (file) => ((await pathExists(join(folderPath, file))) ? file : null)),
    ),
    detectPackageLifecycleScripts(folderPath),
  ]);

  const stackMarkers = [...new Set(stackHits.filter((item): item is string => item !== null))];
  const instructionFiles = instructionHits.filter((item) => item !== null);
  const executableConfigs = [...execHits.filter((item) => item !== null), ...pkgLifecycleHits];

  return {
    path: folderPath,
    name,
    exists: true,
    isGitRepo,
    gitBranch,
    stackMarkers,
    instructionFiles,
    executableConfigs,
    needsTrust: executableConfigs.length > 0,
  };
}
