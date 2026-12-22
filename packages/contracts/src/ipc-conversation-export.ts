import { isString } from "./runtime-values";

export const CONVERSATION_EXPORT_FORMATS = ["markdown", "html", "pdf", "clipboard"] as const;
export type ConversationExportFormat = (typeof CONVERSATION_EXPORT_FORMATS)[number];

export interface ConversationExportInput {
  format: ConversationExportFormat;
  title: string;
  markdown: string;
  html?: string;
}

export interface ConversationExportResult {
  saved: boolean;
  path?: string | null;
}

const MAX_TITLE_LENGTH = 512;
const MAX_MARKDOWN_LENGTH = 10_000_000;
const MAX_HTML_LENGTH = 15_000_000;

export function isConversationExportFormat(value: unknown): value is ConversationExportFormat {
  return typeof value === "string" && CONVERSATION_EXPORT_FORMATS.some((entry) => entry === value);
}

export function isConversationExportInput(value: unknown): value is ConversationExportInput {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const candidate = value as Record<string, unknown>;
  return (
    isConversationExportFormat(candidate.format) &&
    isString(candidate.title) &&
    candidate.title.length <= MAX_TITLE_LENGTH &&
    isString(candidate.markdown) &&
    candidate.markdown.length <= MAX_MARKDOWN_LENGTH &&
    (candidate.html === undefined || (isString(candidate.html) && candidate.html.length <= MAX_HTML_LENGTH))
  );
}

export function isConversationExportResult(value: unknown): value is ConversationExportResult {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.saved === "boolean" &&
    (candidate.path === undefined || candidate.path === null || isString(candidate.path))
  );
}
