import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { type BackupDestinationAdapter, type BackupFetch, joinRemoteKey, normalizeRemoteKey, type RemoteBackupObject } from "./types";

export interface WebDavDestinationConfig {
  baseUrl: string;
  username: string;
  password: string;
  prefix?: string;
  fetchImpl?: BackupFetch;
}

function encodeBasicAuth(username: string, password: string): string {
  return `Basic ${Buffer.from(`${username}:${password}`, "utf8").toString("base64")}`;
}

function parsePropfindXml(xml: string, collectionPathname: string): RemoteBackupObject[] {
  const results: RemoteBackupObject[] = [];
  const responseRegex = /<(?:[A-Za-z0-9_-]+:)?response\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z0-9_-]+:)?response>/giu;
  const cleanCollection = collectionPathname.replace(/\/+$/u, "");

  for (const match of xml.matchAll(responseRegex)) {
    const block = match[1] ?? "";
    const hrefMatch = /<(?:[A-Za-z0-9_-]+:)?href\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z0-9_-]+:)?href>/iu.exec(block);
    const matchedHref = hrefMatch?.[1];
    if (!matchedHref) continue;
    const rawHref = matchedHref.trim();
    const hrefPath = rawHref.startsWith("http") ? new URL(rawHref).pathname : rawHref;
    const normalizedHref = decodeURIComponent(hrefPath).replace(/\/+$/u, "");
    if (!normalizedHref || normalizedHref === cleanCollection) continue;
    if (/<(?:[A-Za-z0-9_-]+:)?collection\b/iu.test(block)) continue;

    const lenMatch = /<(?:[A-Za-z0-9_-]+:)?getcontentlength\b[^>]*>(\d+)<\/(?:[A-Za-z0-9_-]+:)?getcontentlength>/iu.exec(block);
    const modMatch = /<(?:[A-Za-z0-9_-]+:)?getlastmodified\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z0-9_-]+:)?getlastmodified>/iu.exec(block);
    const rawLen = lenMatch?.[1];
    const rawMod = modMatch?.[1];

    const relKey = normalizedHref.startsWith(`${cleanCollection}/`)
      ? normalizedHref.slice(cleanCollection.length + 1)
      : normalizedHref.replace(/^\/+/u, "");

    results.push({
      key: relKey,
      size: rawLen ? Number.parseInt(rawLen, 10) || 0 : 0,
      lastModified: rawMod ? rawMod.trim() : null,
    });
  }
  return results;
}

export class WebDavBackupDestination implements BackupDestinationAdapter {
  readonly kind = "webdav" as const;
  private readonly fetchFn: BackupFetch;
  private readonly authHeader: string;
  private readonly baseUrl: URL;

  constructor(private readonly config: WebDavDestinationConfig) {
    this.baseUrl = new URL(config.baseUrl.endsWith("/") ? config.baseUrl : `${config.baseUrl}/`);
    this.authHeader = encodeBasicAuth(config.username, config.password);
    this.fetchFn = config.fetchImpl ?? ((input, init) => fetch(input, init));
  }

  private buildUrl(relPath: string): URL {
    const cleanRel = relPath
      .split("/")
      .filter(Boolean)
      .map((segment) => encodeURIComponent(segment))
      .join("/");
    return new URL(cleanRel, this.baseUrl);
  }

  async upload(remoteKey: string, localFilePath: string): Promise<{ key: string; size: number }> {
    const fullKey = joinRemoteKey(this.config.prefix, remoteKey);
    const body = await readFile(localFilePath);
    const url = this.buildUrl(fullKey);
    const response = await this.fetchFn(url.toString(), {
      method: "PUT",
      headers: {
        authorization: this.authHeader,
        "content-type": "application/octet-stream",
      },
      body,
    });
    if (!response.ok) {
      const msg = await response.text().catch(() => "");
      throw new Error(`WebDAV upload failed (${response.status}): ${msg}`);
    }
    return { key: normalizeRemoteKey(remoteKey), size: body.length };
  }

  async download(remoteKey: string, localFilePath: string): Promise<void> {
    const fullKey = joinRemoteKey(this.config.prefix, remoteKey);
    const url = this.buildUrl(fullKey);
    const response = await this.fetchFn(url.toString(), {
      method: "GET",
      headers: { authorization: this.authHeader },
    });
    if (!response.ok) {
      const msg = await response.text().catch(() => "");
      throw new Error(`WebDAV download failed (${response.status}): ${msg}`);
    }
    const bytes = Buffer.from(await response.arrayBuffer());
    await mkdir(dirname(resolve(localFilePath)), { recursive: true });
    const tempPath = `${localFilePath}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(tempPath, bytes);
    try {
      await rename(tempPath, localFilePath);
    } catch (error) {
      await unlink(tempPath).catch(() => undefined);
      throw error;
    }
  }

  async list(prefix = ""): Promise<RemoteBackupObject[]> {
    const cleanConfigured = this.config.prefix ? this.config.prefix.replaceAll("\\", "/").replace(/^\/+|\/+$/gu, "") : "";
    const cleanArg = prefix.replaceAll("\\", "/").replace(/^\/+|\/+$/gu, "");
    const combined = [cleanConfigured, cleanArg].filter(Boolean).join("/");
    const url = combined ? this.buildUrl(`${combined}/`) : this.baseUrl;

    const response = await this.fetchFn(url.toString(), {
      method: "PROPFIND",
      headers: {
        authorization: this.authHeader,
        depth: "1",
        "content-type": "application/xml; charset=utf-8",
      },
      body: '<?xml version="1.0" encoding="utf-8"?><D:propfind xmlns:D="DAV:"><D:prop><D:getcontentlength/><D:getlastmodified/><D:resourcetype/></D:prop></D:propfind>',
    });
    if (!response.ok && response.status !== 207) {
      const msg = await response.text().catch(() => "");
      throw new Error(`WebDAV list failed (${response.status}): ${msg}`);
    }
    const xml = await response.text();
    return parsePropfindXml(xml, url.pathname);
  }

  async delete(remoteKey: string): Promise<void> {
    const fullKey = joinRemoteKey(this.config.prefix, remoteKey);
    const url = this.buildUrl(fullKey);
    const response = await this.fetchFn(url.toString(), {
      method: "DELETE",
      headers: { authorization: this.authHeader },
    });
    if (!response.ok && response.status !== 204 && response.status !== 404) {
      const msg = await response.text().catch(() => "");
      throw new Error(`WebDAV delete failed (${response.status}): ${msg}`);
    }
  }
}
