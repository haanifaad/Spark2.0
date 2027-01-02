import type {
  BossBotManagedBotType,
  BossBotRealAgentSummary,
  BossBotRealChannelSummary,
  BossBotTask,
} from "@spark/contracts/ipc-boss-bot";
import { BOSS_BOT_MANAGED_BOT_TYPES } from "@spark/contracts/ipc-boss-bot";
import {
  PROJECT_GUARDRAIL_PRESETS,
  PROJECT_RULE_EFFECTS,
  PROJECT_RULE_TARGETS,
  PROJECT_TASK_PRIORITIES,
  PROJECT_TASK_STATUSES,
  type ProjectGuardrailPreset,
  type ProjectRuleEffect,
  type ProjectRuleTargetKind,
  type ProjectSummary,
  type ProjectTaskPriority,
  type ProjectTaskStatus,
} from "@spark/contracts/ipc-projects";
import type { ProjectFilesystemService } from "./project-filesystem-service";
import type { ProjectIntelligenceStore } from "./project-intelligence-store";
import type { ProjectPlatformStore } from "./project-platform-store";
import { listProjectWorktrees } from "./project-worktree-manager";

export type BossBotToolKind = "read" | "write" | "control" | "approval_request";

export interface BossBotToolContext {
  project: ProjectSummary;
  realAgents: BossBotRealAgentSummary[];
  realChannels: BossBotRealChannelSummary[];
  intel: ProjectIntelligenceStore;
  platform: ProjectPlatformStore | null;
  fs: ProjectFilesystemService | null;
  listBossBotTasks: () => BossBotTask[];
  refreshHealthSummary: () => { overallScore: number; status: string; summary: string };
  pendingApprovalCount: () => number;
  effectivePreset: () => ProjectGuardrailPreset;
}

export interface BossBotToolResult {
  ok: boolean;
  summary: string;
  data: unknown;
}

export interface BossBotToolSpec {
  name: string;
  kind: BossBotToolKind;
  requiresApproval: boolean;
  description: string;
  schemaExample: string;
  validate: (raw: Record<string, unknown>) => Record<string, unknown> | null;
}

function cleanStr(v: unknown, maxLen: number): string | null {
  if (typeof v !== "string") return null;
  const trimmed = v.replace(/\0/g, "").trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLen);
}

function cleanStrArray(v: unknown, maxItems: number, maxLen: number): string[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const items = v
    .map((entry) => cleanStr(entry, maxLen))
    .filter((entry): entry is string => entry !== null)
    .slice(0, maxItems);
  return items.length > 0 ? items : undefined;
}

const VALID_PRIORITIES = new Set<string>(PROJECT_TASK_PRIORITIES);
const VALID_PROJECT_TASK_STATUSES = new Set<string>(PROJECT_TASK_STATUSES);

/**
 * Authoritative Boss Bot Tool Registry.
 * Every tool proposed by the LLM must pass `validate()` here before execution.
 * Unknown tool names or malformed arguments are strictly rejected.
 */
export const BOSS_BOT_TOOL_SPECS: readonly BossBotToolSpec[] = [
  // ── Read / Query Tools (safe, feed structured outputs back to the LLM) ─────
  {
    name: "inspect_folders",
    kind: "read",
    requiresApproval: false,
    description: "Scan the contents of attached project folders (secrets hidden).",
    schemaExample: '{"type":"inspect_folders"}',
    validate: () => ({}),
  },
  {
    name: "list_agents",
    kind: "read",
    requiresApproval: false,
    description: "List all available SPARK agents with provider, model, and role.",
    schemaExample: '{"type":"list_agents"}',
    validate: () => ({}),
  },
  {
    name: "list_channels",
    kind: "read",
    requiresApproval: false,
    description: "List all channels and member counts.",
    schemaExample: '{"type":"list_channels"}',
    validate: () => ({}),
  },
  {
    name: "get_project_status",
    kind: "read",
    requiresApproval: false,
    description: "Return live project health, tasks summary, approvals, preset, and latest X-Ray/verification status.",
    schemaExample: '{"type":"get_project_status"}',
    validate: () => ({}),
  },
  {
    name: "list_tasks",
    kind: "read",
    requiresApproval: false,
    description: "List orchestrated Boss Bot tasks and synced project tasks.",
    schemaExample: '{"type":"list_tasks"}',
    validate: () => ({}),
  },
  {
    name: "get_task_details",
    kind: "read",
    requiresApproval: false,
    description: "Inspect full details, criteria, dependencies, error, and recovery diagnosis of one task.",
    schemaExample: '{"type":"get_task_details","taskId":"..."}',
    validate: (raw) => {
      const taskId = cleanStr(raw.taskId, 160);
      return taskId ? { taskId } : null;
    },
  },
  {
    name: "list_worktrees",
    kind: "read",
    requiresApproval: false,
    description: "List Git worktrees attached to the project's primary repository.",
    schemaExample: '{"type":"list_worktrees"}',
    validate: () => ({}),
  },
  {
    name: "get_latest_verification",
    kind: "read",
    requiresApproval: false,
    description: "Return recent verification runs and pass/fail command outputs.",
    schemaExample: '{"type":"get_latest_verification"}',
    validate: () => ({}),
  },
  {
    name: "get_xray_report",
    kind: "read",
    requiresApproval: false,
    description: "Return the latest persisted X-Ray architecture summary.",
    schemaExample: '{"type":"get_xray_report"}',
    validate: () => ({}),
  },
  {
    name: "read_project_file",
    kind: "read",
    requiresApproval: false,
    description: "Read a file inside an authorized project root (Secret Firewall enforced).",
    schemaExample: '{"type":"read_project_file","relativePath":"src/index.ts","rootPath":"optional"}',
    validate: (raw) => {
      const relativePath = cleanStr(raw.relativePath, 400);
      if (!relativePath) return null;
      const rootPath = cleanStr(raw.rootPath, 500);
      return { relativePath, ...(rootPath ? { rootPath } : {}) };
    },
  },
  {
    name: "search_project_files",
    kind: "read",
    requiresApproval: false,
    description: "Search filenames and text content across authorized project roots.",
    schemaExample: '{"type":"search_project_files","query":"auth"}',
    validate: (raw) => {
      const query = cleanStr(raw.query, 160);
      if (!query) return null;
      return { query };
    },
  },
  {
    name: "list_instructions",
    kind: "read",
    requiresApproval: false,
    description: "List project-level and root-level instructions configured for this project.",
    schemaExample: '{"type":"list_instructions"}',
    validate: () => ({}),
  },
  {
    name: "supervise",
    kind: "read",
    requiresApproval: false,
    description: "Check active tasks for stalls, timeouts, failures, duplicate work, or worktree conflicts.",
    schemaExample: '{"type":"supervise"}',
    validate: () => ({}),
  },

  // ── Execution & Team Control Tools ─────────────────────────────────────────
  {
    name: "create_bot",
    kind: "write",
    requiresApproval: false,
    description: "Create a real SPARK agent assigned to this project (honors autoCreateBots & preset).",
    schemaExample: '{"type":"create_bot","name":"...","description":"...","botType":"coding|research|browser|computer-use|file-management|general"}',
    validate: (raw) => {
      const name = cleanStr(raw.name, 60);
      if (!name) return null;
      const bt: BossBotManagedBotType =
        BOSS_BOT_MANAGED_BOT_TYPES.find((t) => t === raw.botType) ?? "coding";
      return {
        name,
        description: cleanStr(raw.description, 240) ?? `${name} specialist agent`,
        botType: bt,
      };
    },
  },
  {
    name: "create_channel",
    kind: "write",
    requiresApproval: false,
    description: "Create a real SPARK channel for multi-agent coordination.",
    schemaExample: '{"type":"create_channel","name":"...","instructions":"...","memberAgentIds":["optional"]}',
    validate: (raw) => {
      const rawName = cleanStr(raw.name, 48);
      if (!rawName) return null;
      const name = rawName.replace(/^#/, "").trim();
      if (!name) return null;
      const instructions = cleanStr(raw.instructions, 600);
      const memberAgentIds = cleanStrArray(raw.memberAgentIds, 24, 160);
      return {
        name,
        ...(instructions ? { instructions } : {}),
        ...(memberAgentIds ? { memberAgentIds } : {}),
      };
    },
  },
  {
    name: "delegate_agent",
    kind: "control",
    requiresApproval: false,
    description: "Dispatch a real task message to an existing SPARK agent (tracks execution record).",
    schemaExample: '{"type":"delegate_agent","agentNameOrId":"...","taskText":"...","taskId":"optional"}',
    validate: (raw) => {
      const agentNameOrId = cleanStr(raw.agentNameOrId, 160);
      const taskText = cleanStr(raw.taskText, 3000);
      if (!agentNameOrId || !taskText) return null;
      const taskId = cleanStr(raw.taskId, 160);
      return { agentNameOrId, taskText, ...(taskId ? { taskId } : {}) };
    },
  },
  {
    name: "run_xray",
    kind: "read",
    requiresApproval: false,
    description: "Run an X-Ray architecture scan across all found project folders.",
    schemaExample: '{"type":"run_xray"}',
    validate: () => ({}),
  },
  {
    name: "run_verification",
    kind: "control",
    requiresApproval: false,
    description: "Execute detected project verification commands (respects Restricted Mode & policy rules).",
    schemaExample: '{"type":"run_verification"}',
    validate: () => ({}),
  },
  {
    name: "pause_team",
    kind: "control",
    requiresApproval: false,
    description: "Pause all active orchestrated tasks in the project.",
    schemaExample: '{"type":"pause_team"}',
    validate: () => ({}),
  },
  {
    name: "resume_team",
    kind: "control",
    requiresApproval: false,
    description: "Resume paused orchestrated tasks in the project.",
    schemaExample: '{"type":"resume_team"}',
    validate: () => ({}),
  },
  {
    name: "plan_objective",
    kind: "write",
    requiresApproval: false,
    description: "Decompose an objective into a dependency-aware plan synced to Project tasks.",
    schemaExample: '{"type":"plan_objective","objective":"..."}',
    validate: (raw) => {
      const objective = cleanStr(raw.objective, 400);
      return objective ? { objective } : null;
    },
  },
  {
    name: "create_project_task",
    kind: "write",
    requiresApproval: false,
    description: "Create a single task in the Project task tracker.",
    schemaExample: '{"type":"create_project_task","title":"...","description":"...","priority":"low|medium|high|urgent"}',
    validate: (raw) => {
      const title = cleanStr(raw.title, 200);
      if (!title) return null;
      const priority: ProjectTaskPriority =
        typeof raw.priority === "string" && VALID_PRIORITIES.has(raw.priority)
          ? (raw.priority as ProjectTaskPriority)
          : "medium";
      const description = cleanStr(raw.description, 1000);
      return { title, priority, ...(description ? { description } : {}) };
    },
  },
  {
    name: "update_project_task",
    kind: "write",
    requiresApproval: false,
    description: "Update the status or priority of an existing Project task.",
    schemaExample: '{"type":"update_project_task","taskId":"...","status":"todo|in_progress|review|done|blocked"}',
    validate: (raw) => {
      const taskId = cleanStr(raw.taskId, 160);
      if (!taskId) return null;
      const status =
        typeof raw.status === "string" && VALID_PROJECT_TASK_STATUSES.has(raw.status)
          ? (raw.status as ProjectTaskStatus)
          : undefined;
      const priority =
        typeof raw.priority === "string" && VALID_PRIORITIES.has(raw.priority)
          ? (raw.priority as ProjectTaskPriority)
          : undefined;
      if (!status && !priority) return null;
      return { taskId, ...(status ? { status } : {}), ...(priority ? { priority } : {}) };
    },
  },
  {
    name: "reassign_task",
    kind: "control",
    requiresApproval: false,
    description: "Reassign an orchestrated task to another enrolled or available SPARK bot.",
    schemaExample: '{"type":"reassign_task","taskId":"...","agentNameOrId":"...","reason":"..."}',
    validate: (raw) => {
      const taskId = cleanStr(raw.taskId, 160);
      const agentNameOrId = cleanStr(raw.agentNameOrId, 160);
      if (!taskId || !agentNameOrId) return null;
      const reason = cleanStr(raw.reason, 400);
      return { taskId, agentNameOrId, ...(reason ? { reason } : {}) };
    },
  },
  {
    name: "cancel_task",
    kind: "control",
    requiresApproval: false,
    description: "Cancel an orchestrated Boss Bot task by ID.",
    schemaExample: '{"type":"cancel_task","taskId":"...","reason":"..."}',
    validate: (raw) => {
      const taskId = cleanStr(raw.taskId, 160);
      if (!taskId) return null;
      const reason = cleanStr(raw.reason, 400);
      return { taskId, ...(reason ? { reason } : {}) };
    },
  },
  {
    name: "disable_bot",
    kind: "control",
    requiresApproval: true,
    description: "Disable a bot (user-created bots always require explicit user approval).",
    schemaExample: '{"type":"disable_bot","agentNameOrId":"...","reason":"..."}',
    validate: (raw) => {
      const agentNameOrId = cleanStr(raw.agentNameOrId, 160);
      if (!agentNameOrId) return null;
      const reason = cleanStr(raw.reason, 400);
      return { agentNameOrId, ...(reason ? { reason } : {}) };
    },
  },
  {
    name: "stop_agent",
    kind: "control",
    requiresApproval: false,
    description: "Request interruption/stop of an active agent run if supported by the runtime.",
    schemaExample: '{"type":"stop_agent","agentNameOrId":"...","reason":"..."}',
    validate: (raw) => {
      const agentNameOrId = cleanStr(raw.agentNameOrId, 160);
      if (!agentNameOrId) return null;
      const reason = cleanStr(raw.reason, 400);
      return { agentNameOrId, ...(reason ? { reason } : {}) };
    },
  },

  // ── Non-Overridable Approval Request Tools ─────────────────────────────────
  {
    name: "request_delete_file",
    kind: "approval_request",
    requiresApproval: true,
    description: "Request user approval to delete a single specific project file (never deletes directly).",
    schemaExample: '{"type":"request_delete_file","targetPath":"relative-or-absolute-path","reason":"..."}',
    validate: (raw) => {
      const targetPath = cleanStr(raw.targetPath, 500);
      if (!targetPath) return null;
      return { targetPath, reason: cleanStr(raw.reason, 400) ?? `Delete ${targetPath}` };
    },
  },
  {
    name: "request_merge_worktree",
    kind: "approval_request",
    requiresApproval: true,
    description: "Request user approval to merge a Git worktree into main (never merges directly).",
    schemaExample: '{"type":"request_merge_worktree","worktreePath":"absolute-worktree-path","reason":"..."}',
    validate: (raw) => {
      const worktreePath = cleanStr(raw.worktreePath, 500);
      if (!worktreePath) return null;
      return { worktreePath, reason: cleanStr(raw.reason, 400) ?? `Merge worktree ${worktreePath}` };
    },
  },
  {
    name: "request_change_permissions",
    kind: "approval_request",
    requiresApproval: true,
    description: "Request user approval to change project guardrail preset or add a policy rule.",
    schemaExample:
      '{"type":"request_change_permissions","guardrailPreset":"inherit|read-only|workspace-safe|full-power","rule":{"effect":"deny|ask|allow","targetKind":"path|command|url|mcp","pattern":"..."},"reason":"..."}',
    validate: (raw) => {
      const guardrailPreset = PROJECT_GUARDRAIL_PRESETS.find((p) => p === raw.guardrailPreset) as
        | ProjectGuardrailPreset
        | undefined;
      let rule: { effect: ProjectRuleEffect; targetKind: ProjectRuleTargetKind; pattern: string } | undefined;
      if (raw.rule && typeof raw.rule === "object" && !Array.isArray(raw.rule)) {
        const r = raw.rule as Record<string, unknown>;
        const effect = PROJECT_RULE_EFFECTS.find((e) => e === r.effect) as ProjectRuleEffect | undefined;
        const targetKind = PROJECT_RULE_TARGETS.find((t) => t === r.targetKind) as ProjectRuleTargetKind | undefined;
        const pattern = cleanStr(r.pattern, 300);
        if (effect && targetKind && pattern) rule = { effect, targetKind, pattern };
      }
      if (!guardrailPreset && !rule) return null;
      return {
        ...(guardrailPreset ? { guardrailPreset } : {}),
        ...(rule ? { rule } : {}),
        reason: cleanStr(raw.reason, 400) ?? "Update project permissions",
      };
    },
  },
];

export const BOSS_BOT_TOOL_MAP: ReadonlyMap<string, BossBotToolSpec> = new Map(
  BOSS_BOT_TOOL_SPECS.map((spec) => [spec.name, spec]),
);

export const BOSS_BOT_READ_TOOLS: ReadonlySet<string> = new Set(
  BOSS_BOT_TOOL_SPECS.filter((spec) => spec.kind === "read").map((spec) => spec.name),
);

/** Executes pure read/query tools via SPARK's existing stores & centralized filesystem service. */
export async function executeReadTool(
  toolName: string,
  args: Record<string, unknown>,
  ctx: BossBotToolContext,
): Promise<BossBotToolResult> {
  switch (toolName) {
    case "list_agents":
      return {
        ok: true,
        summary: `${ctx.realAgents.length} SPARK agent(s)`,
        data: ctx.realAgents.map((a) => ({
          id: a.id,
          name: a.name,
          provider: a.provider,
          model: a.model,
          description: a.description.slice(0, 140),
        })),
      };
    case "list_channels":
      return {
        ok: true,
        summary: `${ctx.realChannels.length} channel(s)`,
        data: ctx.realChannels.map((c) => ({
          id: c.id,
          name: c.name,
          title: c.title,
          memberCount: c.memberCount,
          archived: c.archived,
        })),
      };
    case "get_project_status": {
      const health = ctx.refreshHealthSummary();
      const tasks = ctx.listBossBotTasks();
      const xray = ctx.intel.getLatestXRaySummary(ctx.project.id);
      const latestVerify = ctx.intel.listVerificationRuns(ctx.project.id)[0] ?? null;
      return {
        ok: true,
        summary: `Health ${health.overallScore}/100 (${health.status}), ${tasks.length} orchestrated task(s)`,
        data: {
          project: {
            id: ctx.project.id,
            name: ctx.project.name,
            folders: ctx.project.folders.map((f) => ({ name: f.name, found: f.found, accessMode: f.accessMode })),
            guardrailPreset: ctx.project.guardrailPreset,
          },
          bossBotPreset: ctx.effectivePreset(),
          health,
          agents: ctx.realAgents.length,
          channels: ctx.realChannels.length,
          pendingApprovals: ctx.pendingApprovalCount(),
          tasksByState: tasks.reduce<Record<string, number>>((acc, t) => {
            acc[t.state] = (acc[t.state] ?? 0) + 1;
            return acc;
          }, {}),
          xray: xray
            ? { fileCount: xray.fileCount, apiRoutes: xray.apiRoutes.length, schemaFiles: xray.schemaFiles.length }
            : null,
          latestVerification: latestVerify
            ? { status: latestVerify.status, commands: latestVerify.commands, createdAt: latestVerify.createdAt }
            : null,
        },
      };
    }
    case "list_tasks": {
      const bossTasks = ctx.listBossBotTasks().slice(0, 30);
      const projTasks = ctx.intel.listTasks(ctx.project.id).slice(0, 30);
      return {
        ok: true,
        summary: `${bossTasks.length} orchestrated, ${projTasks.length} project task(s)`,
        data: {
          orchestratedTasks: bossTasks.map((t) => ({
            id: t.id,
            projectTaskId: t.projectTaskId ?? null,
            title: t.title,
            state: t.state,
            assignedBotId: t.assignedBotId,
            dependsOn: t.dependsOn,
            error: t.error,
            verificationPassed: t.verificationPassed,
          })),
          projectTasks: projTasks.map((t) => ({
            id: t.id,
            title: t.title,
            status: t.status,
            priority: t.priority,
            verificationStatus: t.verificationStatus,
          })),
        },
      };
    }
    case "get_task_details": {
      const taskId = String(args.taskId ?? "");
      const bossTask = ctx.listBossBotTasks().find((t) => t.id === taskId);
      if (bossTask) {
        return { ok: true, summary: `Task "${bossTask.title}" (${bossTask.state})`, data: bossTask };
      }
      const projTask = ctx.intel.listTasks(ctx.project.id).find((t) => t.id === taskId);
      if (projTask) {
        return { ok: true, summary: `Project task "${projTask.title}" (${projTask.status})`, data: projTask };
      }
      return { ok: false, summary: `Task "${taskId}" not found`, data: null };
    }
    case "list_worktrees": {
      if (!ctx.project.primaryFolderPath) {
        return { ok: true, summary: "No primary folder attached", data: [] };
      }
      const wts = await listProjectWorktrees(ctx.project.primaryFolderPath);
      return { ok: true, summary: `${wts.length} Git worktree(s)`, data: wts };
    }
    case "get_latest_verification": {
      const runs = ctx.intel.listVerificationRuns(ctx.project.id).slice(0, 5);
      return {
        ok: true,
        summary: runs.length > 0 ? `Latest verification: ${runs[0]!.status}` : "No verification runs yet",
        data: runs.map((r) => ({
          id: r.id,
          status: r.status,
          commands: r.commands,
          durationMs: r.durationMs,
          createdAt: r.createdAt,
          results: r.results.map((s) => ({
            command: s.command,
            passed: s.passed,
            exitCode: s.exitCode,
            outputTail: s.output.slice(-600),
          })),
        })),
      };
    }
    case "get_xray_report": {
      const xray = ctx.intel.getLatestXRaySummary(ctx.project.id);
      return {
        ok: true,
        summary: xray ? `${xray.fileCount} files scanned` : "No X-Ray report yet",
        data: xray
          ? {
              scannedAt: xray.scannedAt,
              fileCount: xray.fileCount,
              directoryCount: xray.directoryCount,
              apiRoutes: xray.apiRoutes.slice(0, 25),
              schemaFiles: xray.schemaFiles.slice(0, 25),
              entryPoints: xray.entryPoints.slice(0, 20),
              blockedSecretFiles: xray.blockedSecretFiles,
            }
          : null,
      };
    }
    case "read_project_file": {
      if (!ctx.fs) {
        return { ok: false, summary: "ProjectFilesystemService unavailable", data: null };
      }
      const rootPath = typeof args.rootPath === "string" && args.rootPath ? args.rootPath : ctx.project.primaryFolderPath;
      if (!rootPath) {
        return { ok: false, summary: "No project root available to read file", data: null };
      }
      const read = await ctx.fs.readFile({
        projectId: ctx.project.id,
        rootPath,
        relativePath: String(args.relativePath ?? ""),
      });
      return {
        ok: true,
        summary: `Read ${read.relativePath} (${read.sizeBytes} bytes${read.truncated ? ", truncated" : ""})`,
        data: {
          rootName: read.rootName,
          relativePath: read.relativePath,
          sizeBytes: read.sizeBytes,
          truncated: read.truncated,
          content: read.content.slice(0, 12_000),
        },
      };
    }
    case "search_project_files": {
      if (!ctx.fs) {
        return { ok: false, summary: "ProjectFilesystemService unavailable", data: null };
      }
      const hits = await ctx.fs.searchFiles({
        projectId: ctx.project.id,
        query: String(args.query ?? ""),
        limit: 25,
      });
      return {
        ok: true,
        summary: `${hits.length} match(es) for "${String(args.query ?? "")}"`,
        data: hits,
      };
    }
    case "list_instructions": {
      if (!ctx.platform) {
        return { ok: false, summary: "ProjectPlatformStore unavailable", data: [] };
      }
      const instructions = ctx.platform.listInstructions(ctx.project.id);
      return {
        ok: true,
        summary: `${instructions.length} instruction(s)`,
        data: instructions.map((i) => ({
          id: i.id,
          title: i.title,
          priority: i.priority,
          enabled: i.enabled,
          rootPath: i.rootPath,
          content: i.content.slice(0, 400),
        })),
      };
    }
    default:
      return { ok: false, summary: `Unknown read tool: ${toolName}`, data: null };
  }
}
