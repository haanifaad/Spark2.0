import { mkdir, readdir, readFile, realpath, stat, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import type {
  ProjectFsEntry,
  ProjectFsListResult,
  ProjectFsReadResult,
  ProjectFsSearchHit,
  ProjectFsWriteResult,
} from "@spark/contracts/ipc-project-platform";
import type { ProjectFolderEntry, ProjectSummary } from "@spark/contracts/ipc-projects";
import { isPathInside } from "../path-containment";
import type { ProjectIntelligenceStore } from "./project-intelligence-store";
import { isSecretSensitivePath } from "./project-policy-engine";
import type { ProjectStore } from "./project-store";

const MAX_READ_BYTES = 256_000;
const MAX_SEARCH_FILES = 1_200;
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

function normalizeKey(target: string): string {
  const normalized = resolve(target);
  return process.platform === "win32" ? normalized.toLowerCase() : normalized;
}

/**
 * Centralized multi-root Project filesystem service.
 * Enforces canonical path containment (via SPARK's isPathInside + realpath),
 * root-level read/write permissions, exclusions, Secret Firewall, and audit events.
 * Does NOT require Turbo mode for authorized project roots.
 */
export class ProjectFilesystemService {
  constructor(
    private readonly projects: ProjectStore,
    private readonly intel: ProjectIntelligenceStore,
  ) {}

  #requireProject(projectId: string): ProjectSummary {
    const project = this.projects.get(projectId);
    if (!project) throw new Error("Project not found.");
    return project;
  }

  #deny(projectId: string, operation: string, target: string, reason: string): never {
    this.intel.appendEvent({
      projectId,
      kind: "project.access_denied",
      summary: `Denied ${operation} on "${target}": ${reason}`,
    });
    throw new Error(reason);
  }

  #resolveRoot(project: ProjectSummary, rawRootPath: string, operation: string): ProjectFolderEntry {
    const key = normalizeKey(rawRootPath);
    const match = project.folders.find((f) => normalizeKey(f.path) === key);
    if (!match) {
      this.#deny(project.id, operation, rawRootPath, "Folder is not an authorized root of this project.");
    }
    if (!match.found) {
      this.#deny(project.id, operation, rawRootPath, `Project root "${match.name}" is currently missing or unavailable.`);
    }
    return match;
  }

  async #resolveContainedPath(
    project: ProjectSummary,
    root: ProjectFolderEntry,
    rawRelativePath: string,
    operation: "list" | "read" | "write",
    mustExist: boolean,
  ): Promise<string> {
    const rel = rawRelativePath.replaceAll("\\", "/").replace(/^\/+/, "");
    const candidate = resolve(root.path, rel);

    if (!isPathInside(root.path, candidate)) {
      this.#deny(project.id, operation, rawRelativePath, "Path escapes authorized project root.");
    }
    if (project.exclusions.some((ex) => isPathInside(ex, candidate))) {
      this.#deny(project.id, operation, rel || root.name, "Path is inside a project exclusion.");
    }
    if (rel && (isSecretSensitivePath(rel) || isSecretSensitivePath(candidate))) {
      this.#deny(project.id, operation, rel, "Blocked by Secret Firewall: secret-sensitive path cannot be accessed.");
    }

    const realRoot = await realpath(root.path);
    if (mustExist) {
      const realTarget = await realpath(candidate);
      if (!isPathInside(realRoot, realTarget)) {
        this.#deny(project.id, operation, rel || root.name, "Resolved symlink/junction escapes authorized project root.");
      }
      return realTarget;
    }

    // For writes to new files, verify the closest existing ancestor is inside realRoot.
    let probe = dirname(candidate);
    while (true) {
      try {
        const realAncestor = await realpath(probe);
        if (!isPathInside(realRoot, realAncestor)) {
          this.#deny(project.id, operation, rel, "Target directory resolves outside authorized project root.");
        }
        break;
      } catch {
        const parent = dirname(probe);
        if (parent === probe) break;
        probe = parent;
      }
    }
    return candidate;
  }

  async listDirectory(input: {
    projectId: string;
    rootPath: string;
    relativePath?: string;
  }): Promise<ProjectFsListResult> {
    const project = this.#requireProject(input.projectId);
    const root = this.#resolveRoot(project, input.rootPath, "list");
    const rel = (input.relativePath ?? "").replaceAll("\\", "/").replace(/^\/+/, "");
    const targetDir = await this.#resolveContainedPath(project, root, rel, "list", true);

    const dirents = await readdir(targetDir, { withFileTypes: true });
    const entries: ProjectFsEntry[] = [];
    let blockedSecrets = 0;

    for (const dirent of dirents) {
      const fullPath = join(targetDir, dirent.name);
      const entryRel = relative(root.path, fullPath).replaceAll("\\", "/");
      if (project.exclusions.some((ex) => isPathInside(ex, fullPath))) continue;
      if (isSecretSensitivePath(entryRel) || isSecretSensitivePath(dirent.name)) {
        blockedSecrets += 1;
        continue;
      }
      const isDir = dirent.isDirectory();
      let sizeBytes = 0;
      let modifiedAt: string | null = null;
      try {
        const st = await stat(fullPath);
        sizeBytes = isDir ? 0 : st.size;
        modifiedAt = st.mtime.toISOString();
      } catch {
        // ignore unreadable metadata
      }
      entries.push({ name: dirent.name, relativePath: entryRel, isDir, sizeBytes, modifiedAt });
    }

    entries.sort((a, b) => (a.isDir !== b.isDir ? (a.isDir ? -1 : 1) : a.name.localeCompare(b.name)));
    return {
      projectId: project.id,
      rootPath: root.path,
      rootName: root.name,
      relativePath: rel,
      accessMode: root.accessMode,
      entries,
      blockedSecrets,
    };
  }

  async readFile(input: {
    projectId: string;
    rootPath: string;
    relativePath: string;
  }): Promise<ProjectFsReadResult> {
    const project = this.#requireProject(input.projectId);
    const root = this.#resolveRoot(project, input.rootPath, "read");
    const rel = input.relativePath.replaceAll("\\", "/").replace(/^\/+/, "");
    const targetFile = await this.#resolveContainedPath(project, root, rel, "read", true);
    const st = await stat(targetFile);
    if (st.isDirectory()) {
      throw new Error(`"${rel}" is a directory, not a file.`);
    }
    const buf = await readFile(targetFile);
    const truncated = buf.byteLength > MAX_READ_BYTES;
    const content = (truncated ? buf.subarray(0, MAX_READ_BYTES) : buf).toString("utf8");
    return {
      projectId: project.id,
      rootPath: root.path,
      rootName: root.name,
      relativePath: rel,
      content,
      sizeBytes: st.size,
      truncated,
      accessMode: root.accessMode,
    };
  }

  async writeFile(input: {
    projectId: string;
    rootPath: string;
    relativePath: string;
    content: string;
  }): Promise<ProjectFsWriteResult> {
    const project = this.#requireProject(input.projectId);
    const root = this.#resolveRoot(project, input.rootPath, "write");
    if (root.accessMode !== "read-write") {
      this.#deny(project.id, "write", input.relativePath, `Project root "${root.name}" is read-only.`);
    }
    const rel = input.relativePath.replaceAll("\\", "/").replace(/^\/+/, "");
    if (!rel) throw new Error("A relative file path is required.");
    const targetFile = await this.#resolveContainedPath(project, root, rel, "write", false);
    await mkdir(dirname(targetFile), { recursive: true });
    await writeFile(targetFile, input.content, "utf8");
    const sizeBytes = Buffer.byteLength(input.content, "utf8");
    this.intel.appendEvent({
      projectId: project.id,
      kind: "project.file_written",
      summary: `Wrote ${rel} in root "${root.name}" (${sizeBytes} bytes).`,
    });
    return { projectId: project.id, rootPath: root.path, relativePath: rel, sizeBytes };
  }

  async searchFiles(input: {
    projectId: string;
    query: string;
    limit?: number;
  }): Promise<ProjectFsSearchHit[]> {
    const project = this.#requireProject(input.projectId);
    const needle = input.query.trim().toLowerCase();
    if (!needle) return [];
    const maxHits = Math.max(1, Math.min(100, input.limit ?? 40));
    const hits: ProjectFsSearchHit[] = [];
    let scanned = 0;

    for (const root of project.folders) {
      if (!root.found || hits.length >= maxHits) continue;
      const queue: Array<{ dir: string; depth: number }> = [{ dir: root.path, depth: 0 }];
      while (queue.length > 0 && scanned < MAX_SEARCH_FILES && hits.length < maxHits) {
        const current = queue.shift();
        if (!current || current.depth > 6) continue;
        const dirents = await readdir(current.dir, { withFileTypes: true }).catch(() => []);
        for (const dirent of dirents) {
          if (scanned >= MAX_SEARCH_FILES || hits.length >= maxHits) break;
          const fullPath = join(current.dir, dirent.name);
          const relPath = relative(root.path, fullPath).replaceAll("\\", "/");
          if (project.exclusions.some((ex) => isPathInside(ex, fullPath))) continue;
          if (isSecretSensitivePath(relPath) || isSecretSensitivePath(dirent.name)) continue;

          if (dirent.isDirectory()) {
            if (SKIP_DIRS.has(dirent.name)) continue;
            queue.push({ dir: fullPath, depth: current.depth + 1 });
            continue;
          }
          if (!dirent.isFile()) continue;
          scanned += 1;

          if (relPath.toLowerCase().includes(needle)) {
            hits.push({
              rootPath: root.path,
              rootName: root.name,
              relativePath: relPath,
              line: null,
              preview: relPath,
              kind: "filename",
            });
            continue;
          }

          // Search small text files only
          const st = await stat(fullPath).catch(() => null);
          if (!st || st.size > 128_000) continue;
          const content = await readFile(fullPath, "utf8").catch(() => "");
          if (!content || content.includes("\0")) continue;
          const idx = content.toLowerCase().indexOf(needle);
          if (idx >= 0) {
            const lineNum = content.slice(0, idx).split("\n").length;
            const lineText = content.split("\n")[lineNum - 1] ?? "";
            hits.push({
              rootPath: root.path,
              rootName: root.name,
              relativePath: relPath,
              line: lineNum,
              preview: lineText.trim().slice(0, 180),
              kind: "content",
            });
          }
        }
      }
    }

    return hits;
  }
}
