export type BackupFetch = (input: string, init?: RequestInit) => Promise<Response>;

export interface RemoteBackupObject {
  key: string;
  size: number;
  lastModified: string | null;
}

export interface BackupDestinationAdapter {
  readonly kind: "local" | "s3" | "webdav";
  upload(remoteKey: string, localFilePath: string): Promise<{ key: string; size: number }>;
  download(remoteKey: string, localFilePath: string): Promise<void>;
  list(prefix?: string): Promise<RemoteBackupObject[]>;
  delete(remoteKey: string): Promise<void>;
}

export function normalizeRemoteKey(rawKey: string): string {
  const cleaned = rawKey.replaceAll("\\", "/").replace(/^\/+/u, "");
  if (!cleaned || cleaned.includes("\0")) {
    throw new Error(`Invalid backup object key: ${rawKey}`);
  }
  const segments = cleaned.split("/");
  if (segments.some((segment) => segment === "" || segment === "." || segment === "..")) {
    throw new Error(`Unsafe backup object key: ${rawKey}`);
  }
  return cleaned;
}

export function joinRemoteKey(prefix: string | undefined, key: string): string {
  const cleanKey = normalizeRemoteKey(key);
  if (!prefix) return cleanKey;
  const cleanPrefix = prefix.replaceAll("\\", "/").replace(/^\/+|\/+$/gu, "");
  return cleanPrefix ? `${cleanPrefix}/${cleanKey}` : cleanKey;
}
