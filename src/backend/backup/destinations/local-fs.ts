import { copyFile, mkdir, readdir, rename, stat, unlink } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { isMissingFileError } from "../../file-errors";
import { resolveContainedPath } from "../../workspace-snapshots/blob-store";
import { type BackupDestinationAdapter, normalizeRemoteKey, type RemoteBackupObject } from "./types";

export class LocalFsBackupDestination implements BackupDestinationAdapter {
  readonly kind = "local" as const;
  private readonly rootDir: string;

  constructor(rootDir: string) {
    this.rootDir = resolve(rootDir);
  }

  async upload(remoteKey: string, localFilePath: string): Promise<{ key: string; size: number }> {
    const normalized = normalizeRemoteKey(remoteKey);
    await mkdir(this.rootDir, { recursive: true });
    const targetPath = await resolveContainedPath(this.rootDir, normalized);
    await mkdir(dirname(targetPath), { recursive: true });

    const tempPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
    await copyFile(localFilePath, tempPath);
    try {
      await rename(tempPath, targetPath);
    } catch (error) {
      await unlink(tempPath).catch(() => undefined);
      throw error;
    }

    const info = await stat(targetPath);
    return { key: normalized, size: info.size };
  }

  async download(remoteKey: string, localFilePath: string): Promise<void> {
    const normalized = normalizeRemoteKey(remoteKey);
    const sourcePath = await resolveContainedPath(this.rootDir, normalized);
    await mkdir(dirname(resolve(localFilePath)), { recursive: true });
    const tempPath = `${localFilePath}.${process.pid}.${Date.now()}.tmp`;
    await copyFile(sourcePath, tempPath);
    try {
      await rename(tempPath, localFilePath);
    } catch (error) {
      await unlink(tempPath).catch(() => undefined);
      throw error;
    }
  }

  async list(prefix = ""): Promise<RemoteBackupObject[]> {
    const cleanPrefix = prefix.replaceAll("\\", "/").replace(/^\/+|\/+$/gu, "");
    const results: RemoteBackupObject[] = [];

    async function walk(dir: string, relBase: string): Promise<void> {
      const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
      for (const entry of entries) {
        if (entry.isSymbolicLink() || entry.name.endsWith(".tmp")) continue;
        const abs = join(dir, entry.name);
        const rel = relBase ? `${relBase}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
          await walk(abs, rel);
          continue;
        }
        if (!entry.isFile()) continue;
        if (cleanPrefix && !rel.startsWith(cleanPrefix)) continue;
        const info = await stat(abs);
        results.push({
          key: rel,
          size: info.size,
          lastModified: info.mtime.toISOString(),
        });
      }
    }

    await walk(this.rootDir, "");
    results.sort((a, b) => a.key.localeCompare(b.key));
    return results;
  }

  async delete(remoteKey: string): Promise<void> {
    const normalized = normalizeRemoteKey(remoteKey);
    const targetPath = await resolveContainedPath(this.rootDir, normalized);
    try {
      await unlink(targetPath);
    } catch (error) {
      if (!isMissingFileError(error)) throw error;
    }
  }
}
