import { readdir, stat } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import type {
  BossBotApproval,
  BossBotChatAttachment,
  BossBotChatStep,
  BossBotManagedBotType,
  BossBotRealAgentSummary,
  BossBotRealChannelSummary,
  CreateRealProjectAgentInput,
  CreateRealProjectChannelInput,
  DelegateToRealAgentInput,
  DelegateToRealAgentResult,
} from "@spark/contracts/ipc-boss-bot";
import type { ProjectPermissionRule, ProjectSummary } from "@spark/contracts/ipc-projects";
import { inspectProjectFolder } from "./project-folder-inspector";
import { evaluateProjectPolicy, isSecretSensitivePath } from "./project-policy-engine";
import { detectVerificationCommands, runVerificationStep } from "./project-verifier";
import { runProjectXRay } from "./project-xray";

export interface BossBotRuntimeBridge {
  listRealAgents: () => BossBotRealAgentSummary[];
  createRealAgent: (input: CreateRealProjectAgentInput) => Promise<BossBotRealAgentSummary>;
  listRealChannels: () => BossBotRealChannelSummary[];
  createRealChannel: (input: CreateRealProjectChannelInput) => Promise<BossBotRealChannelSummary>;
  delegateToRealAgent: (input: DelegateToRealAgentInput) => Promise<DelegateToRealAgentResult>;
  stopRealAgent?: (agentId: string, reason?: string) => Promise<{ stopped: boolean; message: string }>;
}

export interface DirectoryScanSummary {
  folderPath: string;
  folderName: string;
  exists: boolean;
  totalEntries: number;
  dirCount: number;
  fileCount: number;
  blockedSecrets: number;
  totalBytes: number;
  entries: Array<{
    name: string;
    isDir: boolean;
    sizeBytes: number;
    ext: string;
    fullPath: string;
  }>;
  topExtensions: Array<[string, number]>;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function isExcludedPath(fullPath: string, exclusions: readonly string[]): boolean {
  const resolved = resolve(fullPath);
  const norm = process.platform === "win32" ? resolved.toLowerCase() : resolved;
  return exclusions.some((ex) => {
    const exResolved = resolve(ex);
    const exNorm = process.platform === "win32" ? exResolved.toLowerCase() : exResolved;
    return norm === exNorm || norm.startsWith(`${exNorm}\\`) || norm.startsWith(`${exNorm}/`);
  });
}

/** Reads the REAL contents of every folder attached to the Project, respecting exclusions & Secret Firewall. */
export async function inspectProjectDirectories(
  project: ProjectSummary,
  maxEntriesPerFolder = 40,
): Promise<DirectoryScanSummary[]> {
  const results: DirectoryScanSummary[] = [];

  for (const folder of project.folders) {
    const summary: DirectoryScanSummary = {
      folderPath: folder.path,
      folderName: folder.name,
      exists: false,
      totalEntries: 0,
      dirCount: 0,
      fileCount: 0,
      blockedSecrets: 0,
      totalBytes: 0,
      entries: [],
      topExtensions: [],
    };

    try {
      const dirents = await readdir(folder.path, { withFileTypes: true });
      summary.exists = true;
      const extCounts = new Map<string, number>();
      const collected: DirectoryScanSummary["entries"] = [];

      for (const dirent of dirents) {
        const fullPath = join(folder.path, dirent.name);
        if (isExcludedPath(fullPath, project.exclusions)) continue;
        if (isSecretSensitivePath(fullPath) || isSecretSensitivePath(dirent.name)) {
          summary.blockedSecrets += 1;
          continue;
        }
        const isDir = dirent.isDirectory();
        let sizeBytes = 0;
        if (!isDir) {
          try {
            const st = await stat(fullPath);
            sizeBytes = st.size;
            summary.totalBytes += st.size;
          } catch {
            // unreadable entry
          }
          const ext = extname(dirent.name).toLowerCase() || "(no ext)";
          extCounts.set(ext, (extCounts.get(ext) ?? 0) + 1);
          summary.fileCount += 1;
        } else {
          summary.dirCount += 1;
        }
        summary.totalEntries += 1;
        collected.push({
          name: dirent.name,
          isDir,
          sizeBytes,
          ext: isDir ? "" : extname(dirent.name).toLowerCase(),
          fullPath,
        });
      }

      collected.sort((a, b) => {
        if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
      summary.entries = collected.slice(0, maxEntriesPerFolder);
      summary.topExtensions = [...extCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
    } catch {
      summary.exists = false;
    }

    results.push(summary);
  }

  return results;
}

export function formatDirectoryScanReply(scans: readonly DirectoryScanSummary[]): {
  text: string;
  attachments: BossBotChatAttachment[];
} {
  if (scans.length === 0) {
    return {
      text: "No folders are attached to this project yet. Use **+ Add Folder** to attach a local directory so I can inspect it.",
      attachments: [],
    };
  }

  const lines: string[] = [];
  const attachments: BossBotChatAttachment[] = [];

  for (const scan of scans) {
    if (!scan.exists) {
      lines.push(`**${scan.folderName}/** — folder not found or inaccessible at \`${scan.folderPath}\`.`);
      continue;
    }
    const secretNote = scan.blockedSecrets > 0 ? ` · ${scan.blockedSecrets} secret file(s) hidden by Secret Firewall` : "";
    lines.push(
      `**${scan.folderName}/** (${scan.totalEntries} items: ${scan.dirCount} folder${scan.dirCount === 1 ? "" : "s"}, ${scan.fileCount} file${scan.fileCount === 1 ? "" : "s"}, ${formatBytes(scan.totalBytes)}${secretNote})`,
    );
    attachments.push({ kind: "folder", label: `${scan.folderName}/`, ref: scan.folderPath });

    if (scan.entries.length === 0) {
      lines.push("  _(empty folder)_");
    } else {
      for (const entry of scan.entries.slice(0, 25)) {
        if (entry.isDir) {
          lines.push(`- \`${entry.name}/\` *(folder)*`);
        } else {
          lines.push(`- \`${entry.name}\` · ${formatBytes(entry.sizeBytes)}`);
          if (attachments.length < 10) {
            attachments.push({ kind: "file", label: entry.name, ref: entry.fullPath });
          }
        }
      }
      if (scan.totalEntries > 25) {
        lines.push(`- …and **${scan.totalEntries - 25} more** items.`);
      }
    }
    if (scan.topExtensions.length > 0) {
      const extText = scan.topExtensions.map(([ext, count]) => `${ext} (${count})`).join(", ");
      lines.push(`\nTop file types: ${extText}`);
    }
    lines.push("");
  }

  return { text: lines.join("\n").trim(), attachments };
}

export function inferBotType(text: string): BossBotManagedBotType {
  const lower = text.toLowerCase();
  if (/\b(browser|web|scrape|playwright|chrome)\b/.test(lower)) return "browser";
  if (/\b(research|search|docs|analyst|study)\b/.test(lower)) return "research";
  if (/\b(desktop|computer|gui|screen|click)\b/.test(lower)) return "computer-use";
  if (/\b(file|folder|cleanup|organize|download)\b/.test(lower)) return "file-management";
  if (/\b(code|build|frontend|backend|api|sql|db|test|security|dev)\b/.test(lower)) return "coding";
  return "general";
}

export function parseCreateBotCommand(text: string): { name: string; description: string; botType: BossBotManagedBotType } | null {
  const match = text.match(/^(?:create|make|add|spawn)\s+(?:a\s+|an\s+|new\s+)?(?:specialist\s+)?(?:bot|agent)\s*(?:called|named|:)?\s+["']?([^"'\n]{2,50})["']?(?:\s+(?:for|to|that)\s+(.+))?$/i);
  if (!match) return null;
  const rawName = (match[1] ?? "").trim().replace(/[.?!]+$/, "");
  if (!rawName || /^(in|for|this|my)$/i.test(rawName)) return null;
  const purpose = (match[2] ?? "").trim();
  const botType = inferBotType(`${rawName} ${purpose}`);
  return {
    name: rawName,
    description: purpose || `${rawName} — specialist ${botType} agent created via Boss Bot.`,
    botType,
  };
}

export function parseCreateChannelCommand(text: string): { name: string } | null {
  const match = text.match(/^(?:create|make|add|new)\s+(?:a\s+)?channel\s+(?:called|named|:)?\s*#?([a-zA-Z0-9][a-zA-Z0-9-_ ]{0,40})$/i);
  if (!match) return null;
  const name = (match[1] ?? "").trim();
  return name ? { name } : null;
}

export function parseDelegateCommand(
  text: string,
  agents: readonly BossBotRealAgentSummary[],
): { agent: BossBotRealAgentSummary; taskText: string } | null {
  const match = text.match(/^(?:ask|tell|delegate\s+to|send\s+to|message)\s+@?([^\s:,-]+(?:\s+[^\s:,-]+)?)\s+(?:to\s+|:\s*)(.+)$/i);
  if (!match) return null;
  const rawTarget = (match[1] ?? "").trim().toLowerCase();
  const taskText = (match[2] ?? "").trim();
  if (!rawTarget || !taskText) return null;
  const exact = agents.find((a) => a.name.toLowerCase() === rawTarget);
  if (exact) return { agent: exact, taskText };
  const prefix = agents.find((a) => a.name.toLowerCase().startsWith(rawTarget));
  if (prefix) return { agent: prefix, taskText };
  const wordMatch = agents.find((a) => a.name.toLowerCase().split(/\s+/).includes(rawTarget));
  if (wordMatch) return { agent: wordMatch, taskText };
  return null;
}

export interface BossBotRealActionResult {
  replyText: string;
  steps: BossBotChatStep[];
  attachments: BossBotChatAttachment[];
  approvalCreated: BossBotApproval | null;
  createdAgent: BossBotRealAgentSummary | null;
  createdChannel: BossBotRealChannelSummary | null;
  delegatedAgentId: string | null;
}

export async function runProjectXRayAndFormat(project: ProjectSummary): Promise<{
  text: string;
  report: Awaited<ReturnType<typeof runProjectXRay>>;
}> {
  const dirs = project.folders.filter((f) => f.found).map((f) => f.path);
  const report = await runProjectXRay(project.id, dirs, project.exclusions);
  const text = [
    `**X-Ray complete** for **${project.name}**:`,
    `- **${report.fileCount}** files scanned across **${report.directoryCount}** directories`,
    `- **${report.apiRoutes.length}** API routes · **${report.schemaFiles.length}** schema files · **${report.entryPoints.length}** entry points`,
    `- **${report.blockedSecretFiles}** secret file(s) blocked by Secret Firewall`,
  ].join("\n");
  return { text, report };
}

export async function runRealVerificationForChat(
  project: ProjectSummary,
  effectivePreset: ProjectSummary["guardrailPreset"] = project.guardrailPreset,
  rules: readonly ProjectPermissionRule[] = [],
): Promise<{
  text: string;
  passed: boolean;
  commands: string[];
  results: Awaited<ReturnType<typeof runVerificationStep>>[];
  durationMs: number;
  cwd: string | null;
}> {
  const cwd = project.primaryFolderPath;
  if (!cwd) {
    return {
      text: "No primary folder is attached to this project, so verification cannot run yet.",
      passed: false,
      commands: [],
      results: [],
      durationMs: 0,
      cwd: null,
    };
  }
  if (effectivePreset === "read-only") {
    return {
      text: "Verification commands are blocked while Boss Bot is in **read-only** mode.",
      passed: false,
      commands: [],
      results: [],
      durationMs: 0,
      cwd,
    };
  }
  const primaryFolder = project.folders.find((f) => f.isPrimary) ?? project.folders[0];
  const inspection = await inspectProjectFolder(cwd);
  if (inspection.needsTrust && !primaryFolder?.trusted) {
    return {
      text: `Verification blocked by Restricted Mode: \`${cwd}\` contains executable configs (${inspection.executableConfigs.join(", ")}). Trust the folder in Project Settings first.`,
      passed: false,
      commands: [],
      results: [],
      durationMs: 0,
      cwd,
    };
  }
  const commands = (await detectVerificationCommands(cwd)).slice(0, 4);
  if (commands.length === 0) {
    return {
      text: `No automated verification scripts (package.json/Cargo/Go/Pytest) were detected in \`${cwd}\`.`,
      passed: false,
      commands: [],
      results: [],
      durationMs: 0,
      cwd,
    };
  }
  for (const cmd of commands) {
    const decision = evaluateProjectPolicy({
      targetKind: "command",
      target: cmd,
      effectivePreset,
      restrictedMode: false,
      rules,
    });
    if (decision.decision === "deny") {
      return {
        text: `Verification command \`${cmd}\` was blocked by policy: ${decision.reason}`,
        passed: false,
        commands: [],
        results: [],
        durationMs: 0,
        cwd,
      };
    }
  }
  const started = Date.now();
  const results = [];
  for (const cmd of commands) {
    results.push(await runVerificationStep(cwd, cmd));
  }
  const passed = results.every((r) => r.passed);
  const lines = [
    `**Verification ${passed ? "PASSED" : "FAILED"}** (${results.filter((r) => r.passed).length}/${results.length} commands):`,
    ...results.map((r) => `- \`${r.command}\` → ${r.passed ? "passed" : `exit ${r.exitCode}`} (${Math.round(r.durationMs)}ms)`),
  ];
  return { text: lines.join("\n"), passed, commands, results, durationMs: Date.now() - started, cwd };
}
