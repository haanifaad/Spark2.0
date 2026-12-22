import { speechTextFromMarkdown } from "@spark/contracts/speech-text";

export interface StreamingSentenceChunkerOptions {
  /** Minimum character count before flushing short sentences (helps avoid tiny 1-word bursts unless final). */
  minChunkChars?: number;
  /** Soft upper character cap for very long unbroken sentences. */
  maxChunkChars?: number;
}

const DEFAULT_MIN_CHUNK_CHARS = 12;
const DEFAULT_MAX_CHUNK_CHARS = 320;

const ABBREVIATION_PATTERN = /\b(?:Dr|Mr|Mrs|Ms|Prof|Sr|Jr|St|vs|etc|Fig|No|e\.g|i\.e)\.\s*$/iu;
const SENTENCE_TERMINATORS = new Set([".", "!", "?", "。", "！", "？"]);

export class StreamingSentenceChunker {
  private readonly minChunkChars: number;
  private readonly maxChunkChars: number;
  private pendingLine = "";
  private activeFence: "`" | "~" | null = null;
  private fenceLength = 0;
  private speechBuffer = "";

  constructor(options: StreamingSentenceChunkerOptions = {}) {
    this.minChunkChars = Math.max(1, options.minChunkChars ?? DEFAULT_MIN_CHUNK_CHARS);
    this.maxChunkChars = Math.max(60, options.maxChunkChars ?? DEFAULT_MAX_CHUNK_CHARS);
  }

  pushDelta(delta: string): string[] {
    if (!delta) return [];
    const emitted: string[] = [];
    this.pendingLine += delta.replace(/\r\n/gu, "\n");

    let newlineIndex = this.pendingLine.indexOf("\n");
    while (newlineIndex >= 0) {
      const line = this.pendingLine.slice(0, newlineIndex);
      this.pendingLine = this.pendingLine.slice(newlineIndex + 1);
      this.consumeCompletedLine(line, emitted);
      newlineIndex = this.pendingLine.indexOf("\n");
    }

    // Outside fenced code blocks and tables, check if active pendingLine contains completed sentences mid-delta
    if (
      !this.activeFence &&
      this.pendingLine.trim().length > 0 &&
      !/^\s*\|/u.test(this.pendingLine) &&
      !/^\s*(?:`{1,3}|~{1,3})/u.test(this.pendingLine)
    ) {
      let splitAt = this.findSafeInlineBoundary(this.pendingLine);
      while (splitAt > 0) {
        const prefix = this.pendingLine.slice(0, splitAt);
        const remainder = this.pendingLine.slice(splitAt).trimStart();
        const clean = speechTextFromMarkdown(prefix);
        if (clean) {
          this.appendSpeechText(clean, emitted, true);
        }
        this.pendingLine = remainder;
        splitAt = this.findSafeInlineBoundary(this.pendingLine);
      }

      const trimmedEnd = this.pendingLine.trimEnd();
      if (trimmedEnd && this.endsCompleteSentence(trimmedEnd) && !this.hasOpenInlineCode(trimmedEnd)) {
        const clean = speechTextFromMarkdown(trimmedEnd);
        if (clean) {
          this.appendSpeechText(clean, emitted, true);
        }
        this.pendingLine = "";
      }
    }

    return emitted;
  }

  flush(): string[] {
    const emitted: string[] = [];
    if (this.pendingLine.length > 0) {
      this.consumeCompletedLine(this.pendingLine, emitted);
      this.pendingLine = "";
    }
    if (this.speechBuffer.trim().length > 0) {
      const finalClean = speechTextFromMarkdown(this.speechBuffer);
      if (finalClean) emitted.push(finalClean);
      this.speechBuffer = "";
    }
    this.activeFence = null;
    this.fenceLength = 0;
    return emitted;
  }

  reset(): void {
    this.pendingLine = "";
    this.speechBuffer = "";
    this.activeFence = null;
    this.fenceLength = 0;
  }

  private consumeCompletedLine(rawLine: string, emitted: string[]): void {
    const fenceMatch = /^\s*(`{3,}|~{3,})(.*)$/u.exec(rawLine);
    if (fenceMatch) {
      const marker = fenceMatch[1] ?? "";
      const markerChar = marker[0] as "`" | "~";
      if (!this.activeFence) {
        this.activeFence = markerChar;
        this.fenceLength = marker.length;
        return;
      }
      if (this.activeFence === markerChar && marker.length >= this.fenceLength && !(fenceMatch[2] ?? "").trim()) {
        this.activeFence = null;
        this.fenceLength = 0;
      }
      return;
    }

    if (this.activeFence) return;

    // Handle an opening code fence appended after prose on the same line (e.g. "Try this ```ts")
    const midLineFence = /(`{3,}|~{3,})[^`~]*$/u.exec(rawLine);
    if (midLineFence && midLineFence.index !== undefined) {
      const marker = midLineFence[1] ?? "";
      const beforeFence = rawLine.slice(0, midLineFence.index);
      const afterMarker = rawLine.slice(midLineFence.index + marker.length);
      if (!afterMarker.includes(marker)) {
        const cleanedBefore = speechTextFromMarkdown(beforeFence.trimEnd());
        if (cleanedBefore) {
          this.appendSpeechText(cleanedBefore, emitted, true);
        }
        this.activeFence = marker[0] as "`" | "~";
        this.fenceLength = marker.length;
        return;
      }
    }

    const trimmed = rawLine.trim();
    if (!trimmed) {
      if (this.speechBuffer.trim().length > 0) {
        const clean = speechTextFromMarkdown(this.speechBuffer);
        if (clean) emitted.push(clean);
        this.speechBuffer = "";
      }
      return;
    }

    if (/^\s*\|/u.test(rawLine)) return;

    const isHeading = /^\s*#{1,6}\s+/u.test(rawLine);
    const cleaned = speechTextFromMarkdown(rawLine);
    if (!cleaned) return;
    this.appendSpeechText(cleaned, emitted, isHeading);
  }

  private appendSpeechText(cleaned: string, emitted: string[], forceBoundaryOnSentence: boolean): void {
    this.speechBuffer = this.speechBuffer ? `${this.speechBuffer} ${cleaned}` : cleaned;
    this.extractBoundaries(emitted, forceBoundaryOnSentence);
  }

  private endsCompleteSentence(candidate: string): boolean {
    if (candidate.length === 0) return false;
    const lastChar = candidate[candidate.length - 1] ?? "";
    if (!SENTENCE_TERMINATORS.has(lastChar)) return false;
    if (lastChar === ".") {
      // Ellipsis inside partial phrase, decimal number like 3.14, or URL/domain ending before whitespace
      if (candidate.endsWith("...")) return false;
      if (/\d\.$/u.test(candidate)) return false;
      if (ABBREVIATION_PATTERN.test(candidate)) return false;
    }
    return true;
  }

  private extractBoundaries(emitted: string[], flushIfTerminal: boolean): void {
    let cursor = 0;
    let scanFrom = 0;
    while (scanFrom < this.speechBuffer.length) {
      const splitIndex = this.findNextBoundary(this.speechBuffer, scanFrom);
      if (splitIndex < 0) break;
      const chunk = this.speechBuffer.slice(cursor, splitIndex).trim();
      if (chunk.length >= this.minChunkChars) {
        emitted.push(chunk);
        cursor = splitIndex;
        while (cursor < this.speechBuffer.length && this.speechBuffer[cursor] === " ") {
          cursor += 1;
        }
        scanFrom = cursor;
      } else {
        scanFrom = splitIndex;
      }
    }

    this.speechBuffer = this.speechBuffer.slice(cursor);

    if (flushIfTerminal && this.speechBuffer.trim().length >= this.minChunkChars && this.endsCompleteSentence(this.speechBuffer.trimEnd())) {
      emitted.push(this.speechBuffer.trim());
      this.speechBuffer = "";
      return;
    }

    while (this.speechBuffer.length > this.maxChunkChars) {
      const breakAt = this.findFallbackCut(this.speechBuffer, this.maxChunkChars);
      emitted.push(this.speechBuffer.slice(0, breakAt).trim());
      this.speechBuffer = this.speechBuffer.slice(breakAt).trimStart();
    }
  }

  private findNextBoundary(text: string, start: number): number {
    for (let i = start; i < text.length; i += 1) {
      const ch = text[i] ?? "";
      if (!SENTENCE_TERMINATORS.has(ch)) continue;

      if (ch === "。" || ch === "！" || ch === "？") {
        return i + 1;
      }

      const next = text[i + 1];
      const nextIsBoundary = next === undefined || next === " " || next === '"' || next === "'" || next === ")";
      if (!nextIsBoundary) continue;

      const slice = text.slice(start, i + 1);
      if (ch === ".") {
        if (slice.endsWith("..")) continue;
        const prev = i > 0 ? text[i - 1] : "";
        if (/\d/u.test(prev ?? "") && next !== undefined && /\d/u.test(next)) continue;
        if (ABBREVIATION_PATTERN.test(slice)) continue;
        // Guard single-letter initial like "U.S."
        if (i >= 1 && /[A-Z]/u.test(text[i - 1] ?? "") && (i === 1 || text[i - 2] === " " || text[i - 2] === ".")) {
          continue;
        }
      }

      // Advance past closing quotes/parens if present
      let end = i + 1;
      while (end < text.length && (text[end] === '"' || text[end] === "'" || text[end] === ")")) {
        end += 1;
      }
      if (end < text.length && text[end] !== " ") continue;
      return end;
    }
    return -1;
  }

  private hasOpenInlineCode(text: string): boolean {
    let ticks = 0;
    for (let i = 0; i < text.length; i += 1) {
      if (text[i] === "`") ticks += 1;
    }
    return ticks % 2 === 1;
  }

  private findSafeInlineBoundary(line: string): number {
    let cursor = 0;
    while (cursor < line.length) {
      const candidate = this.findNextBoundary(line, cursor);
      if (candidate < 0) return -1;
      const prefix = line.slice(0, candidate);
      if (!this.hasOpenInlineCode(prefix) && !/https?:\/\/\S*$/u.test(prefix)) {
        return candidate;
      }
      cursor = candidate;
    }
    return -1;
  }

  private findFallbackCut(text: string, limit: number): number {
    const spaceIdx = text.lastIndexOf(" ", limit);
    if (spaceIdx > Math.floor(limit / 2)) return spaceIdx;
    return limit;
  }
}
