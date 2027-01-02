import { readdir, readFile, stat } from "node:fs/promises";
import { extname, join, relative } from "node:path";
import type { ProjectRootContextIndex } from "@spark/contracts/ipc-project-platform";
import type { ProjectSummary } from "@spark/contracts/ipc-projects";
import { runGit } from "../workspace-snapshots/git-exec";
import { isSecretSensitivePath } from "./project-policy-engine";
import type { ProjectPlatformStore } from "./project-platform-store";

const SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  ".next",
  "dist",
  "out",
  "build",
  "target",
  ".turbo",
  ".cache",
  ".spark-worktrees",
  "coverage",
  "__pycache__",
  ".venv",
  "venv",
]);

const INSTRUCTION_NAMES = new Set(["agents.md", "claude.md", ".cursorrules", "readme.md", "contributing.md"]);
const ENTRY_POINT_NAMES = new Set([
  "index.ts",
  "index.tsx",
  "index.js",
  "main.ts",
  "main.py",
  "app.ts",
  "app.tsx",
  "server.ts",
  "main.rs",
  "lib.rs",
  "main.go",
]);

const EXT_TO_LANG: Record<string, string> = {
  ".ts": "TypeScript",
  ".tsx": "TypeScript",
  ".js": "JavaScript",
  ".jsx": "JavaScript",
  ".py": "Python",
  ".rs": "Rust",
  ".go": "Go",
  ".cs": "C#",
  ".java": "Java",
  ".kt": "Kotlin",
  ".swift": "Swift",
  ".sql": "SQL",
};

async function exists(p: string): Promise<boolean> {
  return stat(p).then(
    () => true,
    () => false,
  );
}

/**
 * Progressive multi-root repository discovery engine.
 * Supports multiple independent Git repositories and non-Git folders in a single Project.
 */
export async function discoverProjectContext(
  project: ProjectSummary,
  platformStore: ProjectPlatformStore,
): Promise<ProjectRootContextIndex[]> {
  const results: ProjectRootContextIndex[] = [];

  for (const root of project.folders) {
    const now = new Date().toISOString();
    if (!root.found) {
      results.push(
        platformStore.upsertRootIndex({
          projectId: project.id,
          rootPath: root.path,
          rootName: root.name,
          isGitRepo: false,
          gitBranch: null,
          languages: [],
          frameworks: [],
          packageManagers: [],
          instructionFiles: [],
          entryPoints: [],
          fileCount: 0,
          status: "missing",
          indexedAt: now,
        }),
      );
      continue;
    }

    const langs = new Set<string>();
    const frameworks = new Set<string>();
    const pkgManagers = new Set<string>();
    const instructionFiles: string[] = [];
    const entryPoints: string[] = [];
    let fileCount = 0;

    let isGitRepo = false;
    let gitBranch: string | null = null;
    try {
      if (await exists(join(root.path, ".git"))) {
        isGitRepo = true;
        const br = await runGit(root.path, ["rev-parse", "--abbrev-ref", "HEAD"], { allowExitCodes: [0, 128] });
        if (br.code === 0) {
          gitBranch = br.stdout.toString("utf8").trim() || null;
        } else {
          const sym = await runGit(root.path, ["symbolic-ref", "--short", "HEAD"], { allowExitCodes: [0, 128] });
          if (sym.code === 0) gitBranch = sym.stdout.toString("utf8").trim() || null;
        }
      }
    } catch {
      // non-fatal
    }

    // Detect package managers & frameworks from manifests
    if (await exists(join(root.path, "bun.lock")) || (await exists(join(root.path, "bun.lockb")))) pkgManagers.add("bun");
    if (await exists(join(root.path, "pnpm-lock.yaml"))) pkgManagers.add("pnpm");
    if (await exists(join(root.path, "yarn.lock"))) pkgManagers.add("yarn");
    if (await exists(join(root.path, "package-lock.json"))) pkgManagers.add("npm");
    if (await exists(join(root.path, "Cargo.toml"))) {
      langs.add("Rust");
      pkgManagers.add("cargo");
    }
    if (await exists(join(root.path, "go.mod"))) {
      langs.add("Go");
      pkgManagers.add("go");
    }
    if (await exists(join(root.path, "pyproject.toml")) || (await exists(join(root.path, "requirements.txt")))) {
      langs.add("Python");
    }

    try {
      const pkgRaw = await readFile(join(root.path, "package.json"), "utf8");
      const pkg = JSON.parse(pkgRaw) as {
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
      };
      const deps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
      if (deps.electron) frameworks.add("Electron");
      if (deps.react) frameworks.add("React");
      if (deps["solid-js"]) frameworks.add("SolidJS");
      if (deps.next) frameworks.add("Next.js");
      if (deps.vite) frameworks.add("Vite");
      if (deps.vitest) frameworks.add("Vitest");
      if (deps.tailwindcss) frameworks.add("TailwindCSS");
      if (deps.typescript) langs.add("TypeScript");
    } catch {
      // non-node root or invalid package.json
    }

    // Bounded progressive walk (skip secrets, node_modules, build outputs)
    const queue: Array<{ dir: string; depth: number }> = [{ dir: root.path, depth: 0 }];
    while (queue.length > 0 && fileCount < 1_000) {
      const current = queue.shift();
      if (!current || current.depth > 4) continue;
      const dirents = await readdir(current.dir, { withFileTypes: true }).catch(() => []);
      for (const dirent of dirents) {
        if (fileCount >= 1_000) break;
        const fullPath = join(current.dir, dirent.name);
        const relPath = relative(root.path, fullPath).replaceAll("\\", "/");
        if (isSecretSensitivePath(relPath) || isSecretSensitivePath(dirent.name)) continue;

        if (dirent.isDirectory()) {
          if (SKIP_DIRS.has(dirent.name)) continue;
          queue.push({ dir: fullPath, depth: current.depth + 1 });
          continue;
        }
        if (!dirent.isFile()) continue;
        fileCount += 1;

        const lower = dirent.name.toLowerCase();
        if (INSTRUCTION_NAMES.has(lower) && current.depth <= 2 && instructionFiles.length < 20) {
          instructionFiles.push(relPath);
        }
        if (ENTRY_POINT_NAMES.has(lower) && current.depth <= 3 && entryPoints.length < 20) {
          entryPoints.push(relPath);
        }
        const lang = EXT_TO_LANG[extname(lower)];
        if (lang) langs.add(lang);
      }
    }

    results.push(
      platformStore.upsertRootIndex({
        projectId: project.id,
        rootPath: root.path,
        rootName: root.name,
        isGitRepo,
        gitBranch,
        languages: [...langs],
        frameworks: [...frameworks],
        packageManagers: [...pkgManagers],
        instructionFiles,
        entryPoints,
        fileCount,
        status: "available",
        indexedAt: now,
      }),
    );
  }

  return results;
}
