import { createHash, createHmac } from "node:crypto";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { type BackupDestinationAdapter, type BackupFetch, joinRemoteKey, normalizeRemoteKey, type RemoteBackupObject } from "./types";

export interface S3DestinationConfig {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
  prefix?: string;
  forcePathStyle?: boolean;
  fetchImpl?: BackupFetch;
}

function sha256Hex(bytes: Uint8Array | string): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function hmacSha256(key: Uint8Array | string, data: string): Buffer {
  return createHmac("sha256", key).update(data, "utf8").digest();
}

function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/gu, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);
}

function formatAmzDates(date: Date): { amzDate: string; dateStamp: string } {
  const iso = date.toISOString();
  const dateStamp = iso.slice(0, 10).replaceAll("-", "");
  const timeStamp = iso.slice(11, 19).replaceAll(":", "");
  return {
    amzDate: `${dateStamp}T${timeStamp}Z`,
    dateStamp,
  };
}

function signS3Request(params: {
  method: "GET" | "PUT" | "DELETE";
  url: URL;
  payloadHash: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
  now?: Date;
}): Record<string, string> {
  const { amzDate, dateStamp } = formatAmzDates(params.now ?? new Date());
  const headers: Record<string, string> = {
    host: params.url.host,
    "x-amz-content-sha256": params.payloadHash,
    "x-amz-date": amzDate,
  };
  if (params.sessionToken) {
    headers["x-amz-security-token"] = params.sessionToken;
  }

  const canonicalUri = params.url.pathname
    .split("/")
    .map((segment) => encodeRfc3986(decodeURIComponent(segment)))
    .join("/");

  const queryPairs = [...params.url.searchParams.entries()]
    .map(([k, v]) => [encodeRfc3986(k), encodeRfc3986(v)] as const)
    .sort(([aK, aV], [bK, bV]) => (aK === bK ? aV.localeCompare(bV) : aK.localeCompare(bK)));
  const canonicalQuery = queryPairs.map(([k, v]) => `${k}=${v}`).join("&");

  const sortedHeaderKeys = Object.keys(headers).sort();
  const canonicalHeaders = sortedHeaderKeys.map((k) => `${k}:${(headers[k] ?? "").trim()}\n`).join("");
  const signedHeaders = sortedHeaderKeys.join(";");

  const canonicalRequest = [
    params.method,
    canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    params.payloadHash,
  ].join("\n");

  const credentialScope = `${dateStamp}/${params.region}/s3/aws4_request`;
  const stringToSign = ["AWS4-HMAC-SHA256", amzDate, credentialScope, sha256Hex(canonicalRequest)].join("\n");

  const kDate = hmacSha256(`AWS4${params.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, params.region);
  const kService = hmacSha256(kRegion, "s3");
  const kSigning = hmacSha256(kService, "aws4_request");
  const signature = createHmac("sha256", kSigning).update(stringToSign, "utf8").digest("hex");

  headers.Authorization = `AWS4-HMAC-SHA256 Credential=${params.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
  return headers;
}

function decodeXmlEntities(text: string): string {
  return text
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", "\"")
    .replaceAll("&apos;", "'");
}

function parseListObjectsXml(xml: string): RemoteBackupObject[] {
  const results: RemoteBackupObject[] = [];
  const contentsRegex = /<Contents>([\s\S]*?)<\/Contents>/gu;
  for (const match of xml.matchAll(contentsRegex)) {
    const block = match[1] ?? "";
    const keyMatch = /<Key>([\s\S]*?)<\/Key>/u.exec(block);
    const sizeMatch = /<Size>(\d+)<\/Size>/u.exec(block);
    const modMatch = /<LastModified>([\s\S]*?)<\/LastModified>/u.exec(block);
    const rawKey = keyMatch?.[1];
    if (!rawKey) continue;
    const rawSize = sizeMatch?.[1];
    const rawMod = modMatch?.[1];
    results.push({
      key: decodeXmlEntities(rawKey.trim()),
      size: rawSize ? Number.parseInt(rawSize, 10) || 0 : 0,
      lastModified: rawMod ? decodeXmlEntities(rawMod.trim()) : null,
    });
  }
  return results;
}

export class S3CompatibleBackupDestination implements BackupDestinationAdapter {
  readonly kind = "s3" as const;
  private readonly fetchFn: BackupFetch;
  private readonly endpointUrl: URL;

  constructor(private readonly config: S3DestinationConfig) {
    this.endpointUrl = new URL(config.endpoint);
    this.fetchFn = config.fetchImpl ?? ((input, init) => fetch(input, init));
  }

  private buildObjectUrl(objectKey?: string): URL {
    const url = new URL(this.endpointUrl.toString());
    const basePath = url.pathname.replace(/\/+$/u, "");
    const encodedKey = objectKey
      ? objectKey
          .split("/")
          .map((segment) => encodeURIComponent(segment))
          .join("/")
      : "";

    if (this.config.forcePathStyle !== false) {
      url.pathname = encodedKey ? `${basePath}/${this.config.bucket}/${encodedKey}` : `${basePath}/${this.config.bucket}`;
    } else {
      url.hostname = `${this.config.bucket}.${url.hostname}`;
      url.pathname = encodedKey ? `${basePath}/${encodedKey}` : `${basePath}/`;
    }
    return url;
  }

  async upload(remoteKey: string, localFilePath: string): Promise<{ key: string; size: number }> {
    const fullKey = joinRemoteKey(this.config.prefix, remoteKey);
    const body = await readFile(localFilePath);
    const url = this.buildObjectUrl(fullKey);
    const headers = signS3Request({
      method: "PUT",
      url,
      payloadHash: sha256Hex(body),
      region: this.config.region,
      accessKeyId: this.config.accessKeyId,
      secretAccessKey: this.config.secretAccessKey,
      sessionToken: this.config.sessionToken,
    });
    headers["content-type"] = "application/octet-stream";

    const response = await this.fetchFn(url.toString(), {
      method: "PUT",
      headers,
      body,
    });
    if (!response.ok) {
      const msg = await response.text().catch(() => "");
      throw new Error(`S3 upload failed (${response.status}): ${msg}`);
    }
    return { key: normalizeRemoteKey(remoteKey), size: body.length };
  }

  async download(remoteKey: string, localFilePath: string): Promise<void> {
    const fullKey = joinRemoteKey(this.config.prefix, remoteKey);
    const url = this.buildObjectUrl(fullKey);
    const emptyHash = sha256Hex("");
    const headers = signS3Request({
      method: "GET",
      url,
      payloadHash: emptyHash,
      region: this.config.region,
      accessKeyId: this.config.accessKeyId,
      secretAccessKey: this.config.secretAccessKey,
      sessionToken: this.config.sessionToken,
    });

    const response = await this.fetchFn(url.toString(), { method: "GET", headers });
    if (!response.ok) {
      const msg = await response.text().catch(() => "");
      throw new Error(`S3 download failed (${response.status}): ${msg}`);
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
    const effectivePrefix = [cleanConfigured, cleanArg].filter(Boolean).join("/");

    const url = this.buildObjectUrl();
    url.searchParams.set("list-type", "2");
    if (effectivePrefix) {
      url.searchParams.set("prefix", effectivePrefix);
    }
    const headers = signS3Request({
      method: "GET",
      url,
      payloadHash: sha256Hex(""),
      region: this.config.region,
      accessKeyId: this.config.accessKeyId,
      secretAccessKey: this.config.secretAccessKey,
      sessionToken: this.config.sessionToken,
    });

    const response = await this.fetchFn(url.toString(), { method: "GET", headers });
    if (!response.ok) {
      const msg = await response.text().catch(() => "");
      throw new Error(`S3 list failed (${response.status}): ${msg}`);
    }
    const xml = await response.text();
    const stripPrefix = cleanConfigured ? `${cleanConfigured}/` : "";
    return parseListObjectsXml(xml).map((item) => ({
      ...item,
      key: stripPrefix && item.key.startsWith(stripPrefix) ? item.key.slice(stripPrefix.length) : item.key,
    }));
  }

  async delete(remoteKey: string): Promise<void> {
    const fullKey = joinRemoteKey(this.config.prefix, remoteKey);
    const url = this.buildObjectUrl(fullKey);
    const headers = signS3Request({
      method: "DELETE",
      url,
      payloadHash: sha256Hex(""),
      region: this.config.region,
      accessKeyId: this.config.accessKeyId,
      secretAccessKey: this.config.secretAccessKey,
      sessionToken: this.config.sessionToken,
    });

    const response = await this.fetchFn(url.toString(), { method: "DELETE", headers });
    if (!response.ok && response.status !== 204 && response.status !== 404) {
      const msg = await response.text().catch(() => "");
      throw new Error(`S3 delete failed (${response.status}): ${msg}`);
    }
  }
}
