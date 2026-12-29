import { createCipheriv, createDecipheriv, createHmac, hkdfSync, timingSafeEqual } from "node:crypto";

export interface BitwardenSecretsConfig {
  serverUrl: string;
  accessToken: string;
}

export interface BitwardenSecretSummary {
  id: string;
  key: string;
  note?: string;
}

function resolveHosts(serverUrl: string): { identityUrl: string; apiUrl: string } {
  const url = new URL(serverUrl);
  if (url.protocol !== "https:") {
    throw new Error("Bitwarden Secrets Manager server URL must use HTTPS.");
  }
  const host = url.hostname.toLowerCase();
  if (host === "bitwarden.com" || host === "vault.bitwarden.com") {
    return { identityUrl: "https://identity.bitwarden.com", apiUrl: "https://api.bitwarden.com" };
  }
  if (host === "bitwarden.eu" || host === "vault.bitwarden.eu") {
    return { identityUrl: "https://identity.bitwarden.eu", apiUrl: "https://api.bitwarden.eu" };
  }
  const base = url.toString().replace(/\/+$/, "");
  return { identityUrl: `${base}/identity`, apiUrl: `${base}/api` };
}

export function parseBwsReference(ref: string): string | null {
  if (!ref.startsWith("bws://")) return null;
  const target = ref.slice("bws://".length).trim();
  return target || null;
}

export function deriveAccessTokenKey(seedBase64: string): Buffer {
  const seed = Buffer.from(seedBase64, "base64");
  const derived = hkdfSync("sha256", seed, "bitwarden-accesstoken", "sm-access-token", 64);
  return Buffer.from(derived);
}

/**
 * Encrypts a UTF-8 plaintext using Bitwarden Type-2 EncString (`2.<iv>|<ct>|<mac>`)
 * using a 64-byte composite key (32B AES-256-CBC encKey + 32B HMAC-SHA256 macKey).
 */
export function encryptEncString(plaintext: string, compositeKey64: Buffer, iv?: Buffer): string {
  if (compositeKey64.length !== 64) throw new Error("Composite key must be 64 bytes.");
  const encKey = compositeKey64.subarray(0, 32);
  const macKey = compositeKey64.subarray(32, 64);
  const nonce = iv ?? Buffer.alloc(16, 1);
  const cipher = createCipheriv("aes-256-cbc", encKey, nonce);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const mac = createHmac("sha256", macKey).update(Buffer.concat([nonce, ciphertext])).digest();
  return `2.${nonce.toString("base64")}|${ciphertext.toString("base64")}|${mac.toString("base64")}`;
}

/**
 * Decrypts a Bitwarden Type-2 EncString (`2.<iv>|<ct>|<mac>`) with constant-time MAC check.
 */
export function decryptEncString(encString: string, compositeKey64: Buffer): string {
  if (compositeKey64.length !== 64) throw new Error("Composite key must be 64 bytes.");
  if (!encString.startsWith("2.")) {
    throw new Error("Unsupported Bitwarden EncString type (expected type 2).");
  }
  const parts = encString.slice(2).split("|");
  if (parts.length !== 3) throw new Error("Malformed Bitwarden EncString.");
  const [ivB64, ctB64, macB64] = parts;
  if (!ivB64 || !ctB64 || !macB64) throw new Error("Incomplete Bitwarden EncString.");

  const iv = Buffer.from(ivB64, "base64");
  const ct = Buffer.from(ctB64, "base64");
  const mac = Buffer.from(macB64, "base64");
  const encKey = compositeKey64.subarray(0, 32);
  const macKey = compositeKey64.subarray(32, 64);

  const expectedMac = createHmac("sha256", macKey).update(Buffer.concat([iv, ct])).digest();
  if (mac.length !== expectedMac.length || !timingSafeEqual(mac, expectedMac)) {
    throw new Error("Bitwarden EncString MAC verification failed.");
  }
  const decipher = createDecipheriv("aes-256-cbc", encKey, iv);
  return Buffer.concat([decipher.update(ct), decipher.final()]).toString("utf8");
}

export async function authenticateBitwardenSecrets(
  config: BitwardenSecretsConfig,
  fetchImpl: typeof fetch = fetch,
): Promise<{ bearerToken: string; apiUrl: string; orgKey: Buffer }> {
  const tokenParts = config.accessToken.split(".");
  if (tokenParts.length < 3) {
    throw new Error("Invalid Bitwarden Secrets Manager access token format.");
  }
  const clientId = `${tokenParts[0]}.${tokenParts[1]}`;
  const clientSecret = tokenParts[2] ?? "";
  const seed = tokenParts[3] ?? "";
  const { identityUrl, apiUrl } = resolveHosts(config.serverUrl);

  const body = new URLSearchParams({
    grant_type: "client_credentials",
    scope: "api.secrets",
    client_id: clientId,
    client_secret: clientSecret,
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  try {
    const res = await fetchImpl(`${identityUrl}/connect/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
      redirect: "error",
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`Bitwarden identity auth failed (${res.status}).`);
    const json = (await res.json()) as { access_token?: string; encrypted_payload?: string };
    if (!json.access_token || !json.encrypted_payload) {
      throw new Error("Bitwarden token response missing access_token or encrypted_payload.");
    }
    const tokenKey = deriveAccessTokenKey(seed);
    const payload = JSON.parse(decryptEncString(json.encrypted_payload, tokenKey)) as {
      encryptionKey?: string;
    };
    if (!payload.encryptionKey) {
      throw new Error("Bitwarden payload missing organization encryptionKey.");
    }
    return {
      bearerToken: json.access_token,
      apiUrl,
      orgKey: Buffer.from(payload.encryptionKey, "base64"),
    };
  } finally {
    clearTimeout(timer);
  }
}
