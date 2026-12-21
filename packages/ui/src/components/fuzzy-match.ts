import { type MatchPart, normalizedSearchText } from "./global-search-text";

function isBoundary(text: string, index: number): boolean {
  if (index <= 0) return true;
  const previous = text[index - 1] ?? "";
  const current = text[index] ?? "";
  if (/[\s/:._-]/u.test(previous)) return true;
  return previous !== previous.toUpperCase() && current !== current.toLowerCase() && current === current.toUpperCase();
}

function tokenMatch(
  text: string,
  lowered: string,
  token: string,
): { score: number; indices: number[] } | null {
  if (!token) return { score: 0, indices: [] };
  const exactIndex = lowered.indexOf(token);
  if (exactIndex >= 0) {
    const boundary = isBoundary(text, exactIndex);
    const base = exactIndex === 0 ? 1000 : boundary ? 800 : 500;
    const indices = Array.from({ length: token.length }, (_, offset) => exactIndex + offset);
    return { score: base - Math.min(exactIndex, 100) - Math.min(text.length, 100) * 0.1, indices };
  }
  const indices: number[] = [];
  let cursor = 0;
  let score = 100;
  let run = 0;
  for (let i = 0; i < token.length; i++) {
    const ch = token[i] ?? "";
    const found = lowered.indexOf(ch, cursor);
    if (found < 0) return null;
    if (found === cursor && i > 0) {
      run += 1;
      score += 20 + run * 5;
    } else {
      run = 0;
      score -= Math.min(found - cursor, 20);
    }
    if (isBoundary(text, found)) score += 35;
    indices.push(found);
    cursor = found + 1;
  }
  return { score: score - Math.min(text.length, 100) * 0.1, indices };
}

export function fuzzyScore(text: string, query: string): number | null {
  const normalized = normalizedSearchText(query);
  if (!normalized) return 0;
  const lowered = text.toLocaleLowerCase();
  const tokens = normalized.split(" ");
  let total = 0;
  for (const token of tokens) {
    const matched = tokenMatch(text, lowered, token);
    if (!matched) return null;
    total += matched.score;
  }
  return total;
}

export function fuzzyMatchParts(text: string, query: string): MatchPart[] {
  const normalized = normalizedSearchText(query);
  const lowered = text.toLocaleLowerCase();
  if (!normalized || lowered.length !== text.length) return [{ text, match: false }];

  const exactIndex = lowered.indexOf(normalized);
  if (exactIndex >= 0) {
    const parts: MatchPart[] = [];
    if (exactIndex > 0) parts.push({ text: text.slice(0, exactIndex), match: false });
    parts.push({ text: text.slice(exactIndex, exactIndex + normalized.length), match: true });
    if (exactIndex + normalized.length < text.length) {
      parts.push({ text: text.slice(exactIndex + normalized.length), match: false });
    }
    return parts;
  }

  const matched = new Set<number>();
  for (const token of normalized.split(" ")) {
    const result = tokenMatch(text, lowered, token);
    if (!result) continue;
    for (const index of result.indices) matched.add(index);
  }
  if (matched.size === 0) return [{ text, match: false }];

  const parts: MatchPart[] = [];
  let start = 0;
  let currentMatch = matched.has(0);
  for (let i = 1; i <= text.length; i++) {
    const nextMatch = i < text.length ? matched.has(i) : !currentMatch;
    if (i === text.length || nextMatch !== currentMatch) {
      parts.push({ text: text.slice(start, i), match: currentMatch });
      start = i;
      currentMatch = nextMatch;
    }
  }
  return parts;
}
