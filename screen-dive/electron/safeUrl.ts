const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f]/;
const EXPLICIT_SCHEME_RE = /^([a-z][a-z0-9+.-]*):/i;

function assertNoControlChars(value: string): void {
  if (CONTROL_CHARS_RE.test(value)) {
    throw new Error('Blocked URL containing control characters.');
  }
}

/**
 * Strictly validates an explicit http:// or https:// URL before calling shell.openExternal.
 * Rejects file:, javascript:, data:, custom OS URI handlers, and control characters.
 */
export function validateExternalHttpUrl(rawUrl: string): string {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) {
    throw new Error('Blocked empty URL.');
  }
  assertNoControlChars(trimmed);

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid URL: ${trimmed.slice(0, 120)}`);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Blocked unsupported URL scheme: ${parsed.protocol}`);
  }
  if (!parsed.hostname) {
    throw new Error('Blocked URL without a hostname.');
  }
  return parsed.toString();
}

/**
 * Normalizes an AI/command URL (allowing bare hostnames like "youtube.com" -> "https://youtube.com")
 * while explicitly rejecting any non-http(s) scheme such as file:, javascript:, or ms-settings:.
 */
export function normalizeActionHttpUrl(rawUrl: string): string {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) {
    throw new Error('URL cannot be empty.');
  }
  assertNoControlChars(trimmed);

  const schemeMatch = trimmed.match(EXPLICIT_SCHEME_RE);
  if (schemeMatch) {
    const scheme = schemeMatch[1].toLowerCase();
    if (scheme !== 'http' && scheme !== 'https') {
      throw new Error(`Blocked unsupported URL scheme: ${scheme}:`);
    }
    return validateExternalHttpUrl(trimmed);
  }
  return validateExternalHttpUrl(`https://${trimmed}`);
}

/**
 * Validates that rawUrl is strictly http(s) and invokes the provided external opener.
 */
export async function safeOpenExternal(
  rawUrl: string,
  opener: (validatedUrl: string) => Promise<void>,
): Promise<void> {
  const safeUrl = validateExternalHttpUrl(rawUrl);
  await opener(safeUrl);
}
