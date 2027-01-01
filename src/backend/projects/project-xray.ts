import { readdir, readFile, stat } from "node:fs/promises";
import { basename, join, relative, resolve } from "node:path";
import type { ProjectGraphEdge, ProjectGraphNode, ProjectXRayReport } from "@spark/contracts/ipc-projects";
import { isSecretSensitivePath } from "./project-policy-engine";

function isExcludedByProject(fullPath: string, exclusions: readonly string[]): boolean {
  if (exclusions.length === 0) return false;
  const resolved = resolve(fullPath);
  const norm = process.platform === "win32" ? resolved.toLowerCase() : resolved;
  return exclusions.some((ex) => {
    const exResolved = resolve(ex);
    const exNorm = process.platform === "win32" ? exResolved.toLowerCase() : exResolved;
    return norm === exNorm || norm.startsWith(`${exNorm}\\`) || norm.startsWith(`${exNorm}/`);
  });
}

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

const MAX_FILES_SCANNED = 800;
const ENTRY_POINT_NAMES = new Set([
  "index.ts",
  "index.tsx",
  "index.js",
  "main.ts",
  "main.py",
  "app.ts",
  "app.tsx",
  "server.ts",
  "mod.rs",
  "lib.rs",
  "main.rs",
  "main.go",
]);

export async function runProjectXRay(
  projectId: string,
  folders: readonly string[],
  exclusions: readonly string[] = [],
): Promise<ProjectXRayReport> {
  const nodes: ProjectGraphNode[] = [];
  const edges: ProjectGraphEdge[] = [];
  const entryPoints: string[] = [];
  const apiRoutes: string[] = [];
  const schemaFiles: string[] = [];
  const detectedScripts: Record<string, string> = {};
  let fileCount = 0;
  let directoryCount = 0;
  let blockedSecretFiles = 0;

  for (const [folderIndex, root] of folders.entries()) {
    const rootStats = await stat(root).catch(() => null);
    if (!rootStats?.isDirectory()) continue;

    const rootKey = `${folderIndex}:${basename(root)}`;
    const rootNodeId = `repo:${rootKey}`;
    nodes.push({
      nodeId: rootNodeId,
      kind: "repo",
      label: basename(root),
      path: root,
      metadataJson: "{}",
    });

    // Read package.json scripts if present
    try {
      const rawPkg = await readFile(join(root, "package.json"), "utf8");
      const pkg = JSON.parse(rawPkg) as { scripts?: Record<string, unknown> };
      if (pkg.scripts && typeof pkg.scripts === "object") {
        for (const [k, v] of Object.entries(pkg.scripts)) {
          if (typeof v === "string") {
            detectedScripts[k] = v;
          }
        }
      }
    } catch {
      // ignore non-node or unreadable package.json
    }

    const queue: Array<{ dir: string; depth: number }> = [{ dir: root, depth: 0 }];
    while (queue.length > 0 && fileCount < MAX_FILES_SCANNED) {
      const current = queue.shift();
      if (!current || current.depth > 5) continue;

      const entries = await readdir(current.dir, { withFileTypes: true }).catch(() => []);
      for (const entry of entries) {
        if (fileCount >= MAX_FILES_SCANNED) break;
        const fullPath = join(current.dir, entry.name);
        if (isExcludedByProject(fullPath, exclusions)) continue;
        const relPath = relative(root, fullPath).replaceAll("\\", "/");

        if (isSecretSensitivePath(relPath) || isSecretSensitivePath(entry.name)) {
          blockedSecretFiles += 1;
          continue;
        }

        if (entry.isDirectory()) {
          if (SKIP_DIRS.has(entry.name)) continue;
          directoryCount += 1;
          const dirNodeId = `dir:${rootKey}/${relPath}`;
          if (current.depth <= 2) {
            nodes.push({
              nodeId: dirNodeId,
              kind: "module",
              label: entry.name,
              path: fullPath,
              metadataJson: "{}",
            });
            edges.push({ sourceId: rootNodeId, targetId: dirNodeId, edgeKind: "contains" });
          }
          queue.push({ dir: fullPath, depth: current.depth + 1 });
          continue;
        }

        if (!entry.isFile()) continue;
        fileCount += 1;

        const lowerRel = relPath.toLowerCase();
        const isEntry = ENTRY_POINT_NAMES.has(entry.name.toLowerCase()) && current.depth <= 3;
        const isApi =
          /(^|\/)(api|routes|handlers|controllers|ipc)\//i.test(lowerRel) &&
          /\.(ts|tsx|js|py|go|rs)$/i.test(lowerRel);
        const isSchema =
          /(migration|schema|prisma|drizzle|\.sql$)/i.test(lowerRel) &&
          /\.(sql|ts|prisma|py)$/i.test(lowerRel);

        if (isEntry) {
          entryPoints.push(relPath);
          const id = `entry:${rootKey}/${relPath}`;
          nodes.push({ nodeId: id, kind: "entry", label: relPath, path: fullPath, metadataJson: "{}" });
          edges.push({ sourceId: rootNodeId, targetId: id, edgeKind: "entry" });
        }
        if (isApi && apiRoutes.length < 40) {
          apiRoutes.push(relPath);
          const id = `api:${rootKey}/${relPath}`;
          nodes.push({ nodeId: id, kind: "api", label: relPath, path: fullPath, metadataJson: "{}" });
          edges.push({ sourceId: rootNodeId, targetId: id, edgeKind: "exposes" });
        }
        if (isSchema && schemaFiles.length < 40) {
          schemaFiles.push(relPath);
          const id = `db:${rootKey}/${relPath}`;
          nodes.push({ nodeId: id, kind: "db_schema", label: relPath, path: fullPath, metadataJson: "{}" });
          edges.push({ sourceId: rootNodeId, targetId: id, edgeKind: "defines_schema" });
        }
      }
    }
  }

  return {
    projectId,
    scannedAt: new Date().toISOString(),
    fileCount,
    directoryCount,
    entryPoints: entryPoints.slice(0, 30),
    apiRoutes: apiRoutes.slice(0, 40),
    schemaFiles: schemaFiles.slice(0, 40),
    detectedScripts,
    blockedSecretFiles,
    nodeCount: nodes.length,
    edgeCount: edges.length,
    nodes: nodes.slice(0, 200),
    edges: edges.slice(0, 300),
  };
}
