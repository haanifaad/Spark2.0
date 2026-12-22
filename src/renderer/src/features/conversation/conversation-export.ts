import type { ConversationExportFormat, ConversationExportInput, ConversationExportResult } from "@spark/contracts/ipc";
import { redactSecrets } from "@spark/logging";
import type { AgentMessage } from "@spark/ui/data";
import type { ConversationChannelSource } from "./conversation-types";
import type { TurnStepLines } from "./turn-step-lines";

export interface ConversationExportLabels {
  you: string;
  agentFallback: string;
  toolStepsHeading: string;
  notesHeading: string;
  routineHeading: (name: string) => string;
}

export interface BuildConversationExportInput {
  title: string;
  messages: readonly AgentMessage[];
  turnStepLines?: TurnStepLines | undefined;
  channel?: ConversationChannelSource | undefined;
  agentName?: string | undefined;
  includeTools: boolean;
  includeNotes: boolean;
  labels: ConversationExportLabels;
}

interface ExportSection {
  speaker: string;
  time: string;
  body: string;
  kind: "message" | "routine" | "note";
  toolSteps: string[];
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function formatInlineHtml(text: string): string {
  let out = escapeHtml(text);
  out = out.replace(/`([^`\n]+)`/g, "<code>$1</code>");
  out = out.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_m, label: string, url: string) => {
    return `<a href="${escapeHtml(url)}" rel="noreferrer noopener" target="_blank">${label}</a>`;
  });
  return out;
}

function markdownToHtml(markdown: string): string {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const blocks: string[] = [];
  let inCode = false;
  let codeLines: string[] = [];
  let listItems: string[] = [];
  let paragraphLines: string[] = [];

  const flushParagraph = () => {
    if (paragraphLines.length === 0) return;
    blocks.push(`<p>${paragraphLines.map(formatInlineHtml).join("<br />")}</p>`);
    paragraphLines = [];
  };
  const flushList = () => {
    if (listItems.length === 0) return;
    blocks.push(`<ul>${listItems.map((item) => `<li>${formatInlineHtml(item)}</li>`).join("")}</ul>`);
    listItems = [];
  };

  for (const line of lines) {
    if (line.startsWith("```")) {
      flushParagraph();
      flushList();
      if (inCode) {
        blocks.push(`<pre><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
        codeLines = [];
        inCode = false;
      } else {
        inCode = true;
      }
      continue;
    }
    if (inCode) {
      codeLines.push(line);
      continue;
    }
    const trimmed = line.trim();
    if (!trimmed) {
      flushParagraph();
      flushList();
      continue;
    }
    const heading = /^(#{1,3})\s+(.+)$/.exec(trimmed);
    const headingMarks = heading?.[1];
    const headingTitle = heading?.[2];
    if (headingMarks && headingTitle) {
      flushParagraph();
      flushList();
      const level = headingMarks.length + 1;
      blocks.push(`<h${level}>${formatInlineHtml(headingTitle)}</h${level}>`);
      continue;
    }
    const bullet = /^[-*]\s+(.+)$/.exec(trimmed);
    const bulletText = bullet?.[1];
    if (bulletText !== undefined) {
      flushParagraph();
      listItems.push(bulletText);
      continue;
    }
    flushList();
    paragraphLines.push(line);
  }
  if (inCode && codeLines.length > 0) {
    blocks.push(`<pre><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
  }
  flushParagraph();
  flushList();
  return blocks.join("\n");
}

function collectSections(input: BuildConversationExportInput): ExportSection[] {
  const sections: ExportSection[] = [];
  const defaultAgent = input.agentName?.trim() || input.labels.agentFallback;
  const fallbackSpeaker = (message: AgentMessage) => {
    if (message.author === "you") {
      return message.senderMember?.name || input.labels.you;
    }
    if (input.channel) {
      const channelAuthor = input.channel.author(message);
      if ("name" in channelAuthor && channelAuthor.name) return channelAuthor.name;
    }
    return defaultAgent;
  };

  for (const message of input.messages) {
    const kind = message.kind ?? "text";
    if (kind === "action-marker" || kind === "exchange" || kind === "subagents") continue;
    if (kind === "thinking") {
      if (!input.includeNotes) continue;
      const body = redactSecrets(message.body).trim();
      if (!body) continue;
      sections.push({
        speaker: `${fallbackSpeaker(message)} (${input.labels.notesHeading})`,
        time: message.time,
        body,
        kind: "note",
        toolSteps: [],
      });
      continue;
    }
    if (kind === "memory-changes") {
      if (!input.includeTools) continue;
      const changes = (message.memoryChanges ?? [])
        .map((change) => redactSecrets(`${change.action}: ${change.text}`).trim())
        .filter(Boolean);
      if (changes.length === 0) continue;
      sections.push({
        speaker: fallbackSpeaker(message),
        time: message.time,
        body: "",
        kind: "message",
        toolSteps: changes,
      });
      continue;
    }
    if (message.itemType === "commentary" && !input.includeNotes) continue;
    const body = redactSecrets(message.body).trim();
    const rawSteps: string[] = [];
    if (input.includeTools) {
      for (const item of message.items ?? []) {
        const clean = redactSecrets(item).trim();
        if (clean) rawSteps.push(clean);
      }
      if (message.turnId && input.turnStepLines) {
        for (const line of input.turnStepLines[message.turnId] ?? []) {
          const clean = redactSecrets(line.error ? `${line.text}: ${line.error}` : line.text).trim();
          if (clean && !rawSteps.includes(clean)) rawSteps.push(clean);
        }
      }
    }
    if (!body && rawSteps.length === 0) continue;
    const isNote = message.itemType === "commentary";
    const speaker = message.routine
      ? input.labels.routineHeading(redactSecrets(message.routine.name))
      : isNote
        ? `${fallbackSpeaker(message)} (${input.labels.notesHeading})`
        : fallbackSpeaker(message);
    sections.push({
      speaker,
      time: message.time,
      body,
      kind: message.routine ? "routine" : isNote ? "note" : "message",
      toolSteps: rawSteps,
    });
  }
  return sections;
}

export function buildConversationExportPayload(input: BuildConversationExportInput): {
  title: string;
  markdown: string;
  html: string;
  hasContent: boolean;
} {
  const safeTitle = redactSecrets(input.title).trim() || input.labels.agentFallback;
  const sections = collectSections(input);
  const mdLines: string[] = [`# ${safeTitle}`, ""];
  for (const section of sections) {
    const timeSuffix = section.time ? ` · ${section.time}` : "";
    mdLines.push(`## ${section.speaker}${timeSuffix}`);
    mdLines.push("");
    if (section.body) {
      if (section.kind === "note") {
        mdLines.push(
          ...section.body.split("\n").map((line) => (line.trim() ? `> ${line}` : ">")),
        );
      } else {
        mdLines.push(section.body);
      }
      mdLines.push("");
    }
    if (section.toolSteps.length > 0) {
      mdLines.push(`**${input.labels.toolStepsHeading}**`);
      for (const step of section.toolSteps) mdLines.push(`- ${step}`);
      mdLines.push("");
    }
  }
  const markdown = mdLines.join("\n").trimEnd();
  const articleHtml = sections
    .map((section) => {
      const timeHtml = section.time ? `<span class="meta">${escapeHtml(section.time)}</span>` : "";
      const bodyHtml = section.body
        ? section.kind === "note"
          ? `<blockquote class="note">${markdownToHtml(section.body)}</blockquote>`
          : `<div class="body">${markdownToHtml(section.body)}</div>`
        : "";
      const toolsHtml =
        section.toolSteps.length > 0
          ? `<details class="tools" open><summary>${escapeHtml(input.labels.toolStepsHeading)}</summary><ul>${section.toolSteps.map((step) => `<li>${escapeHtml(step)}</li>`).join("")}</ul></details>`
          : "";
      return `<article class="entry entry-${section.kind}"><header><strong>${escapeHtml(section.speaker)}</strong>${timeHtml}</header>${bodyHtml}${toolsHtml}</article>`;
    })
    .join("\n");

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(safeTitle)}</title>
<style>
  :root { color-scheme: light dark; }
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; line-height: 1.6; max-width: 780px; margin: 40px auto; padding: 0 20px; color: #1a1c1e; background: #fff; }
  h1 { font-size: 1.6rem; margin: 0 0 1.5rem; border-bottom: 1px solid #e5e7eb; padding-bottom: 0.75rem; }
  .entry { margin-bottom: 1.5rem; padding: 1rem 1.25rem; border-radius: 10px; border: 1px solid #e5e7eb; background: #fafafa; }
  .entry header { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; margin-bottom: 0.5rem; }
  .meta { font-size: 0.8rem; color: #6b7280; }
  .body p { margin: 0 0 0.75rem; }
  .body p:last-child { margin-bottom: 0; }
  pre { overflow-x: auto; padding: 0.75rem; border-radius: 6px; background: #111827; color: #f9fafb; font-size: 0.85rem; }
  code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.9em; }
  blockquote.note { margin: 0.5rem 0 0; padding: 0.5rem 0.85rem; border-left: 3px solid #9ca3af; color: #4b5563; background: #f3f4f6; border-radius: 4px; }
  details.tools { margin-top: 0.75rem; font-size: 0.85rem; color: #4b5563; }
  details.tools summary { cursor: pointer; font-weight: 600; }
  @media print { body { margin: 0; max-width: none; } .entry { break-inside: avoid; } }
</style>
</head>
<body>
<main>
<h1>${escapeHtml(safeTitle)}</h1>
${articleHtml}
</main>
</body>
</html>`;

  return {
    title: safeTitle,
    markdown,
    html,
    hasContent: sections.length > 0,
  };
}

function downloadBlob(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

function printHtml(html: string): void {
  const frame = document.createElement("iframe");
  frame.style.position = "fixed";
  frame.style.width = "0";
  frame.style.height = "0";
  frame.style.border = "0";
  frame.srcdoc = html;
  frame.onload = () => {
    try {
      frame.contentWindow?.focus();
      frame.contentWindow?.print();
    } finally {
      setTimeout(() => frame.remove(), 1_000);
    }
  };
  document.body.appendChild(frame);
}

export async function deliverConversationExport(
  format: ConversationExportFormat,
  payload: Omit<ConversationExportInput, "format">,
  ipcExport?: ((input: ConversationExportInput) => Promise<ConversationExportResult>) | undefined,
): Promise<ConversationExportResult> {
  if (ipcExport) return ipcExport({ format, ...payload });
  const slug =
    payload.title
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 64) || "conversation";
  if (format === "clipboard") {
    await navigator.clipboard.writeText(payload.markdown);
    return { saved: true, path: null };
  }
  if (format === "markdown") {
    downloadBlob(`${slug}.md`, payload.markdown, "text/markdown;charset=utf-8");
    return { saved: true, path: `${slug}.md` };
  }
  if (format === "html") {
    downloadBlob(`${slug}.html`, payload.html ?? "", "text/html;charset=utf-8");
    return { saved: true, path: `${slug}.html` };
  }
  printHtml(payload.html ?? "");
  return { saved: true, path: null };
}
