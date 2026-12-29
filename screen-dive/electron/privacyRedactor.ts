import type { Bounds, OcrResult } from '../src/types/screendive';

export interface PrivacyZone {
  id: string;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

const SECRET_PATTERNS: Array<{ name: string; re: RegExp; replacement: string }> = [
  { name: 'openai-key', re: /\bsk-[A-Za-z0-9_-]{16,}\b/g, replacement: '[REDACTED:KEY]' },
  { name: 'github-token', re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g, replacement: '[REDACTED:GITHUB]' },
  { name: 'google-key', re: /\bAIza[0-9A-Za-z_-]{20,}\b/g, replacement: '[REDACTED:API_KEY]' },
  { name: 'aws-key', re: /\bAKIA[0-9A-Z]{16}\b/g, replacement: '[REDACTED:AWS_KEY]' },
  { name: 'bearer', re: /\bBearer\s+[A-Za-z0-9._~+/=-]{16,}/gi, replacement: 'Bearer [REDACTED:TOKEN]' },
  { name: 'jwt', re: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{8,}\b/g, replacement: '[REDACTED:JWT]' },
  { name: 'ssn', re: /\b\d{3}-\d{2}-\d{4}\b/g, replacement: '[REDACTED:SSN]' },
  { name: 'card', re: /\b(?:\d[ -]*?){13,16}\b/g, replacement: '[REDACTED:CARD]' },
  { name: 'password-kv', re: /\b(password|passwd|secret|token|api_key)\s*[:=]\s*[^\s,;]{4,}/gi, replacement: '$1=[REDACTED]' },
];

export function scrubSensitiveText(input: string): { text: string; hitCount: number } {
  let out = input;
  let hits = 0;
  for (const { re, replacement } of SECRET_PATTERNS) {
    re.lastIndex = 0;
    out = out.replace(re, () => {
      hits += 1;
      return replacement;
    });
  }
  return { text: out, hitCount: hits };
}

export function findSensitiveOcrRegions(ocr: OcrResult | null | undefined, zones: readonly PrivacyZone[] = []): Bounds[] {
  const regions: Bounds[] = zones.map((z) => ({ x: z.x, y: z.y, width: z.width, height: z.height }));
  if (!ocr?.lines) return regions;

  for (const line of ocr.lines) {
    const scrubbed = scrubSensitiveText(line.text);
    if (scrubbed.hitCount > 0 && line.bounds && line.bounds.width > 0 && line.bounds.height > 0) {
      regions.push({
        x: Math.max(0, line.bounds.x - 4),
        y: Math.max(0, line.bounds.y - 2),
        width: line.bounds.width + 8,
        height: line.bounds.height + 4,
      });
    }
  }
  return regions;
}

export function redactOcrResult(ocr: OcrResult | null, zones: readonly PrivacyZone[] = []): {
  ocr: OcrResult | null;
  redactionCount: number;
  matchedRegions: Bounds[];
} {
  if (!ocr) return { ocr: null, redactionCount: 0, matchedRegions: [] };
  let totalHits = 0;
  const full = scrubSensitiveText(ocr.fullText || '');
  totalHits += full.hitCount;
  const lines = (ocr.lines || []).map((line) => {
    const cleanLine = scrubSensitiveText(line.text);
    totalHits += cleanLine.hitCount;
    return {
      ...line,
      text: cleanLine.text,
      words: (line.words || []).map((w) => ({
        ...w,
        text: scrubSensitiveText(w.text).text,
      })),
    };
  });
  const matchedRegions = findSensitiveOcrRegions(ocr, zones);
  return {
    ocr: {
      ...ocr,
      fullText: full.text,
      lines,
      redacted: totalHits > 0 || matchedRegions.length > 0,
    },
    redactionCount: totalHits + zones.length,
    matchedRegions,
  };
}

/**
 * Masks rectangular BGRA regions directly inside an Electron NativeImage bitmap buffer.
 */
export function maskBitmapRegions(
  bgra: Uint8Array,
  imgWidth: number,
  imgHeight: number,
  regions: readonly Bounds[],
  captureOrigin: { x: number; y: number } = { x: 0, y: 0 },
): number {
  if (imgWidth <= 0 || imgHeight <= 0 || regions.length === 0) return 0;
  let maskedCount = 0;
  for (const r of regions) {
    const x0 = Math.max(0, Math.floor(r.x - captureOrigin.x));
    const y0 = Math.max(0, Math.floor(r.y - captureOrigin.y));
    const x1 = Math.min(imgWidth, Math.ceil(r.x - captureOrigin.x + r.width));
    const y1 = Math.min(imgHeight, Math.ceil(r.y - captureOrigin.y + r.height));
    if (x1 <= x0 || y1 <= y0) continue;
    maskedCount += 1;
    for (let y = y0; y < y1; y += 1) {
      for (let x = x0; x < x1; x += 1) {
        const idx = (y * imgWidth + x) * 4;
        // Solid obsidian mask (#121822) in BGRA byte order
        bgra[idx] = 0x22;
        bgra[idx + 1] = 0x18;
        bgra[idx + 2] = 0x12;
        bgra[idx + 3] = 0xff;
      }
    }
  }
  return maskedCount;
}
