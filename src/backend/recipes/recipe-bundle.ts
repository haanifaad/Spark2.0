import type {
  ExportRecipeInput,
  ImportRecipeInput,
  RecipeImportResult,
  RecipePreviewResult,
  SparkRecipeBundle,
} from "@spark/contracts/team-protocol/spark-features-v1";
import { isSparkRecipeBundle } from "@spark/contracts/team-protocol/spark-features-v1";
import { isString } from "@spark/contracts/runtime-values";
import { redactText } from "@spark/logging";
import type { AgentGuardrailConfig, GuardrailProfile } from "@spark/contracts/team-protocol/spark-features-v1";
import type { AgentSummary, McpServerConfig, WorkflowSummary } from "@spark/contracts/ipc";

export interface RecipeExportDeps {
  getAgent(agentId: string): AgentSummary | undefined;
  getInstructions?(agentId: string): string;
  getGuardrail(agentId: string): AgentGuardrailConfig;
  listSkills?(agentId: string): Array<{ name: string; description?: string }>;
  listMcpServers?(agentId: string): McpServerConfig[];
  listWorkflowsForAgent?(agentId: string): Array<{ summary: WorkflowSummary; graphJson: string }>;
}

export interface RecipeImportDeps {
  createAgent(input: {
    name: string;
    title: string;
    description: string;
    instructions: string;
    provider?: string;
    model?: string;
    guardrailProfile?: GuardrailProfile;
  }): Promise<{ agentId: string; agentName: string }>;
  createWorkflow?(title: string, graphJson: string): Promise<boolean>;
}

function redactEndpoint(url: string | undefined): string {
  if (!url) return "";
  try {
    const parsed = new URL(url);
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return redactText(url).slice(0, 200);
  }
}

export function buildRecipeBundle(deps: RecipeExportDeps, input: ExportRecipeInput): SparkRecipeBundle {
  const agent = deps.getAgent(input.agentId);
  if (!agent) {
    throw new Error("Agent not found for recipe export.");
  }
  const instructions = redactText(deps.getInstructions?.(agent.id) ?? "");
  const guardrail = deps.getGuardrail(agent.id);
  const skills = (deps.listSkills?.(agent.id) ?? []).map((s) => ({
    name: s.name,
    ...(s.description ? { description: redactText(s.description).slice(0, 200) } : {}),
  }));
  const mcpServers = (deps.listMcpServers?.(agent.id) ?? []).map((m) => ({
    name: m.name,
    transport: m.transport,
    endpointRedacted: m.transport === "http" ? redactEndpoint(m.url) : m.command,
  }));
  const workflows =
    input.includeWorkflows === false
      ? []
      : (deps.listWorkflowsForAgent?.(agent.id) ?? []).map((wf) => ({
          title: wf.summary.title,
          graphJson: redactText(wf.graphJson),
        }));

  return {
    schemaVersion: 1,
    name: agent.name,
    description: redactText(agent.description || agent.title || `${agent.name} SPARK recipe`),
    exportedAt: new Date().toISOString(),
    agent: {
      name: agent.name,
      title: agent.title ?? "",
      description: redactText(agent.description ?? ""),
      provider: agent.provider,
      model: agent.model,
      reasoningEffort: agent.reasoningEffort ?? "medium",
      instructions,
      access: agent.access ?? "workspace",
      guardrailProfile: guardrail.profile,
    },
    skills,
    workflows,
    mcpServers,
  };
}

export function previewRecipeBundle(bundleJson: string): RecipePreviewResult {
  try {
    const parsed = JSON.parse(bundleJson);
    if (!isSparkRecipeBundle(parsed)) {
      return {
        valid: false,
        name: "Invalid recipe",
        description: "",
        agentName: "",
        skillCount: 0,
        workflowCount: 0,
        mcpCount: 0,
        warnings: ["JSON does not match SparkRecipeBundle v1 schema."],
      };
    }
    const warnings: string[] = [];
    if (parsed.mcpServers.length > 0) {
      warnings.push("MCP credentials are intentionally excluded; configure auth after import.");
    }
    return {
      valid: true,
      name: parsed.name,
      description: parsed.description,
      agentName: parsed.agent.name,
      skillCount: parsed.skills.length,
      workflowCount: parsed.workflows.length,
      mcpCount: parsed.mcpServers.length,
      warnings,
    };
  } catch (err) {
    return {
      valid: false,
      name: "Unreadable recipe",
      description: "",
      agentName: "",
      skillCount: 0,
      workflowCount: 0,
      mcpCount: 0,
      warnings: [err instanceof Error ? err.message : "Invalid JSON"],
    };
  }
}

export async function importRecipeBundle(
  deps: RecipeImportDeps,
  input: ImportRecipeInput,
): Promise<RecipeImportResult> {
  const parsed = JSON.parse(input.bundleJson);
  if (!isSparkRecipeBundle(parsed)) {
    throw new Error("Invalid .sparkrecipe bundle schema.");
  }
  const desiredName = (input.nameOverride?.trim() || parsed.agent.name || "Imported Recipe").slice(0, 80);
  const created = await deps.createAgent({
    name: desiredName,
    title: isString(parsed.agent.title) ? parsed.agent.title : "",
    description: isString(parsed.agent.description) ? parsed.agent.description : parsed.description,
    instructions: isString(parsed.agent.instructions) ? parsed.agent.instructions : "",
    provider: parsed.agent.provider,
    model: parsed.agent.model,
    guardrailProfile: parsed.agent.guardrailProfile,
  });

  let workflowsCreated = 0;
  if (deps.createWorkflow) {
    for (const wf of parsed.workflows) {
      const ok = await deps.createWorkflow(`${wf.title} (${desiredName})`, wf.graphJson).catch(() => false);
      if (ok) workflowsCreated += 1;
    }
  }
  return {
    agentId: created.agentId,
    agentName: created.agentName,
    workflowsCreated,
  };
}
