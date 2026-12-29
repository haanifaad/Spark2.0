import { LOCAL_SERVER_ID } from "@spark/contracts/ipc";
import {
  GUARDRAIL_PROFILES,
  type AgentGuardrailConfig,
  type DoctorReportView,
  type EmailTriageResult,
  type GuardrailProfile,
  type ModelRouteDecision,
  type ModelRoutingPolicy,
  type RecipePreviewResult,
  type RoutingFailoverEvent,
  type SentinelScanView,
  type SwarmTeamPreset,
} from "@spark/contracts/team-protocol/spark-features-v1";
import { Badge, Button, Input } from "@spark/ui";
import { createEffect, createSignal, For, Show } from "solid-js";
import { useAgents } from "../agents/agents-context";

export function SparkAdvancedSettingsPanel(props: { serverId: string }) {
  const { agentList } = useAgents();
  const sid = () => props.serverId || LOCAL_SERVER_ID;

  // Guardrails state
  const [selectedAgentId, setSelectedAgentId] = createSignal("");
  const [guardrail, setGuardrail] = createSignal<AgentGuardrailConfig | null>(null);

  // Router state
  const [policy, setPolicy] = createSignal<ModelRoutingPolicy | null>(null);
  const [failovers, setFailovers] = createSignal<RoutingFailoverEvent[]>([]);
  const [testPrompt, setTestPrompt] = createSignal("");
  const [testDecision, setTestDecision] = createSignal<ModelRouteDecision | null>(null);

  // Recipe state
  const [recipeJson, setRecipeJson] = createSignal("");
  const [recipePreview, setRecipePreview] = createSignal<RecipePreviewResult | null>(null);
  const [recipeStatus, setRecipeStatus] = createSignal<string | null>(null);

  // Diagnostics state (Doctor + Sentinel)
  const [doctorReport, setDoctorReport] = createSignal<DoctorReportView | null>(null);
  const [sentinelScan, setSentinelScan] = createSignal<SentinelScanView | null>(null);

  createEffect(
    () => props.serverId,
    () => {
      void window.openbot.sparkFeatures.getRouterPolicy(sid()).then(setPolicy).catch(() => {});
      void window.openbot.sparkFeatures.listFailovers(sid()).then(setFailovers).catch(() => {});
      const first = agentList()[0]?.id;
      if (first && !selectedAgentId()) setSelectedAgentId(first);
    },
  );

  createEffect(
    () => selectedAgentId(),
    (id) => {
      if (!id) return;
      void window.openbot.sparkFeatures.getGuardrail({ agentId: id }, sid()).then(setGuardrail).catch(() => {});
    },
  );

  async function saveProfile(profile: GuardrailProfile): Promise<void> {
    const id = selectedAgentId();
    if (!id) return;
    setGuardrail(await window.openbot.sparkFeatures.setGuardrail({ agentId: id, profile }, sid()));
  }

  async function savePolicyPatch(patch: Partial<ModelRoutingPolicy>): Promise<void> {
    const current = policy();
    if (!current) return;
    const next = await window.openbot.sparkFeatures.setRouterPolicy(
      {
        enabled: patch.enabled ?? current.enabled,
        fastModel: patch.fastModel !== undefined ? patch.fastModel : current.fastModel,
        codingModel: patch.codingModel !== undefined ? patch.codingModel : current.codingModel,
        reasoningModel: patch.reasoningModel !== undefined ? patch.reasoningModel : current.reasoningModel,
        preferFallbackOn429: patch.preferFallbackOn429 ?? current.preferFallbackOn429,
        monthlySpendAlertUsd: patch.monthlySpendAlertUsd !== undefined ? patch.monthlySpendAlertUsd : current.monthlySpendAlertUsd,
      },
      sid(),
    );
    setPolicy(next);
  }

  async function runExportRecipe(): Promise<void> {
    const id = selectedAgentId();
    if (!id) return;
    const bundle = await window.openbot.sparkFeatures.exportRecipe({ agentId: id }, sid());
    setRecipeJson(JSON.stringify(bundle, null, 2));
    setRecipeStatus("Exported redacted .sparkrecipe JSON.");
  }

  async function runPreviewImport(): Promise<void> {
    if (!recipeJson().trim()) return;
    setRecipePreview(await window.openbot.sparkFeatures.previewRecipe({ bundleJson: recipeJson() }, sid()));
  }

  async function runImportRecipe(): Promise<void> {
    if (!recipeJson().trim()) return;
    const res = await window.openbot.sparkFeatures.importRecipe({ bundleJson: recipeJson() }, sid());
    setRecipeStatus(`Imported agent "${res.agentName}" (${res.agentId}).`);
    setRecipePreview(null);
  }

  return (
    <div style={{ display: "grid", gap: "14px", "margin-top": "18px", padding: "14px", border: "1px solid var(--border, rgba(255,255,255,0.1))", "border-radius": "12px" }}>
      <h2 style={{ margin: 0, "font-size": "16px" }}>SPARK Guardrails, Smart Model Router & .sparkrecipe Bundles</h2>

      <div style={{ display: "grid", gap: "8px" }}>
        <strong>Workspace Guardrail Profiles</strong>
        <div style={{ display: "flex", gap: "8px", "align-items": "center", "flex-wrap": "wrap" }}>
          <select
            value={selectedAgentId()}
            onChange={(e) => setSelectedAgentId(e.currentTarget.value)}
            style={{ "font-size": "12px", padding: "5px 8px", "border-radius": "6px", background: "transparent", color: "inherit", border: "1px solid rgba(255,255,255,0.14)" }}
          >
            <For each={agentList()}>{(agent) => <option value={agent.id}>{agent.name}</option>}</For>
          </select>
          <For each={GUARDRAIL_PROFILES}>
            {(profile) => (
              <Button
                type="button"
                size="xs"
                variant={guardrail()?.profile === profile ? "default" : "outline"}
                onClick={() => void saveProfile(profile)}
              >
                {profile}
              </Button>
            )}
          </For>
        </div>
      </div>

      <Show when={policy()}>
        {(p) => (
          <div style={{ display: "grid", gap: "8px", "border-top": "1px solid rgba(255,255,255,0.08)", "padding-top": "10px" }}>
            <div style={{ display: "flex", "justify-content": "space-between", "align-items": "center" }}>
              <strong>Smart Model & Cost Router + 429 Failover</strong>
              <Button type="button" size="xs" variant={p().enabled ? "default" : "outline"} onClick={() => void savePolicyPatch({ enabled: !p().enabled })}>
                {p().enabled ? "Router Enabled" : "Router Off"}
              </Button>
            </div>
            <div style={{ display: "flex", gap: "6px", "flex-wrap": "wrap" }}>
              <Input
                value={testPrompt()}
                onInput={(e) => setTestPrompt(e.currentTarget.value)}
                placeholder="Test prompt classification (e.g. Architecture audit vs Summarize)"
                style={{ flex: 1, "min-width": "220px" }}
              />
              <Button
                type="button"
                size="xs"
                variant="secondary"
                onClick={() => void window.openbot.sparkFeatures.classifyPrompt({ prompt: testPrompt() }, sid()).then(setTestDecision)}
              >
                Test Route
              </Button>
            </div>
            <Show when={testDecision()}>
              {(decision) => (
                <div style={{ "font-size": "12px", opacity: 0.9 }}>
                  Tier: <Badge variant="default">{decision().tier}</Badge> · {decision().rationale}
                </div>
              )}
            </Show>
            <Show when={failovers().length > 0}>
              <div style={{ "font-size": "11px", opacity: 0.75 }}>
                Recent 429/limit failover telemetry: {failovers().length} event(s)
              </div>
            </Show>
          </div>
        )}
      </Show>

      <div style={{ display: "grid", gap: "8px", "border-top": "1px solid rgba(255,255,255,0.08)", "padding-top": "10px" }}>
        <div style={{ display: "flex", "justify-content": "space-between", "align-items": "center", "flex-wrap": "wrap", gap: "6px" }}>
          <strong>.sparkrecipe Bundles (Share Agent Setup)</strong>
          <div style={{ display: "flex", gap: "6px" }}>
            <Button type="button" size="xs" variant="outline" onClick={() => void runExportRecipe()}>
              Export Selected Agent
            </Button>
            <Button type="button" size="xs" variant="outline" onClick={() => void runPreviewImport()}>
              Preview JSON
            </Button>
            <Button type="button" size="xs" variant="default" onClick={() => void runImportRecipe()}>
              Import Recipe
            </Button>
          </div>
        </div>
        <textarea
          value={recipeJson()}
          onInput={(e) => setRecipeJson(e.currentTarget.value)}
          placeholder="Paste .sparkrecipe JSON here or click Export Selected Agent…"
          rows={3}
          style={{ width: "100%", "border-radius": "6px", border: "1px solid rgba(255,255,255,0.14)", background: "rgba(0,0,0,0.2)", color: "inherit", padding: "6px", "font-family": "monospace", "font-size": "11px" }}
        />
        <Show when={recipePreview()}>
          {(preview) => (
            <div style={{ "font-size": "12px" }}>
              {preview().valid ? `Valid recipe "${preview().name}" · ${preview().mcpCount} MCP ref(s)` : preview().warnings.join(", ")}
            </div>
          )}
        </Show>
        <Show when={recipeStatus()}>{(s) => <div style={{ "font-size": "12px", color: "#86efac" }}>{s()}</div>}</Show>
      </div>

      <div style={{ display: "grid", gap: "8px", "border-top": "1px solid rgba(255,255,255,0.08)", "padding-top": "10px" }}>
        <div style={{ display: "flex", "justify-content": "space-between", "align-items": "center", "flex-wrap": "wrap", gap: "6px" }}>
          <strong>System Diagnostics (Doctor &amp; Sentinel)</strong>
          <div style={{ display: "flex", gap: "6px" }}>
            <Button type="button" size="xs" variant="outline" onClick={() => void window.openbot.sparkFeatures.runDoctor(sid()).then(setDoctorReport)}>
              Run Doctor
            </Button>
            <Button type="button" size="xs" variant="outline" onClick={() => void window.openbot.sparkFeatures.runSentinel(sid()).then(setSentinelScan)}>
              Scan Sentinel
            </Button>
          </div>
        </div>
        <Show when={doctorReport()}>
          {(report) => (
            <div style={{ display: "grid", gap: "4px", "font-size": "12px" }}>
              <div>
                Doctor status: <Badge variant={report().ok ? "default" : "secondary"}>{report().ok ? "Healthy" : "Attention needed"}</Badge>
              </div>
              <For each={report().checks}>
                {(chk) => (
                  <div style={{ opacity: 0.85 }}>
                    [{chk.status.toUpperCase()}] {chk.label}: {chk.detail}
                  </div>
                )}
              </For>
            </div>
          )}
        </Show>
        <Show when={sentinelScan()}>
          {(scan) => (
            <div style={{ display: "grid", gap: "4px", "font-size": "12px" }}>
              <div>
                Sentinel issues: {scan().totalIssues} total ({scan().newOccurrences} new) · Out: {scan().outDir}
              </div>
              <For each={scan().issues.slice(0, 5)}>
                {(issue) => (
                  <div style={{ opacity: 0.85 }}>
                    [{issue.severity}] {issue.kind} ({issue.count}x): {issue.title}
                  </div>
                )}
              </For>
            </div>
          )}
        </Show>
      </div>
    </div>
  );
}

export function SwarmBoardBar(props: { serverId: string; memberCount: number; onApplyPresetHint?: (hint: string) => void }) {
  const [open, setOpen] = createSignal(false);
  const [presets, setPresets] = createSignal<SwarmTeamPreset[]>([]);

  async function load(): Promise<void> {
    if (presets().length > 0) return;
    setPresets(await window.openbot.sparkFeatures.listSwarmPresets(props.serverId || LOCAL_SERVER_ID).catch(() => []));
  }

  return (
    <div style={{ padding: "6px 12px", "border-bottom": "1px solid rgba(255,255,255,0.08)", display: "flex", "flex-direction": "column", gap: "6px" }}>
      <div style={{ display: "flex", "align-items": "center", "justify-content": "space-between", "font-size": "12px" }}>
        <span>Swarm Coordination · {props.memberCount} agent member(s)</span>
        <Button
          type="button"
          size="xs"
          variant="ghost"
          onClick={() => {
            setOpen((v) => !v);
            void load();
          }}
        >
          {open() ? "Hide Swarm Presets" : "Swarm Team Presets"}
        </Button>
      </div>
      <Show when={open()}>
        <div style={{ display: "flex", gap: "8px", "flex-wrap": "wrap" }}>
          <For each={presets()}>
            {(preset) => (
              <div style={{ border: "1px solid rgba(255,255,255,0.12)", "border-radius": "8px", padding: "8px", "max-width": "260px", display: "grid", gap: "4px" }}>
                <div style={{ "font-weight": 600, "font-size": "12px" }}>{preset.name}</div>
                <div style={{ "font-size": "11px", opacity: 0.75 }}>{preset.tagline}</div>
                <div style={{ display: "flex", gap: "4px", "flex-wrap": "wrap" }}>
                  <For each={preset.roles}>{(r) => <Badge variant="outline">{r.name}</Badge>}</For>
                </div>
              </div>
            )}
          </For>
        </div>
      </Show>
    </div>
  );
}

export function EmailTriageToolbar(props: { serverId: string }) {
  const [open, setOpen] = createSignal(false);
  const [subject, setSubject] = createSignal("");
  const [fromEmail, setFromEmail] = createSignal("");
  const [snippet, setSnippet] = createSignal("");
  const [results, setResults] = createSignal<EmailTriageResult[]>([]);

  async function runTriage(): Promise<void> {
    if (!subject().trim() && !snippet().trim()) return;
    const res = await window.openbot.sparkFeatures.triageEmail(
      [{ id: "quick-1", subject: subject(), fromName: fromEmail().split("@")[0] ?? "", fromEmail: fromEmail(), snippet: snippet() }],
      props.serverId || LOCAL_SERVER_ID,
    );
    setResults(res);
  }

  return (
    <div style={{ padding: "6px 12px", "border-bottom": "1px solid rgba(255,255,255,0.08)", "font-size": "12px" }}>
      <div style={{ display: "flex", "justify-content": "space-between", "align-items": "center" }}>
        <span>Email AI Triage & CRM Contact Extraction</span>
        <Button type="button" size="xs" variant="ghost" onClick={() => setOpen((v) => !v)}>
          {open() ? "Close Triage" : "AI Triage"}
        </Button>
      </div>
      <Show when={open()}>
        <div style={{ display: "grid", gap: "6px", "margin-top": "6px" }}>
          <div style={{ display: "flex", gap: "6px", "flex-wrap": "wrap" }}>
            <Input value={fromEmail()} onInput={(e) => setFromEmail(e.currentTarget.value)} placeholder="Sender email" style={{ width: "180px" }} />
            <Input value={subject()} onInput={(e) => setSubject(e.currentTarget.value)} placeholder="Subject" style={{ flex: 1 }} />
            <Input value={snippet()} onInput={(e) => setSnippet(e.currentTarget.value)} placeholder="Message snippet…" style={{ flex: 1 }} />
            <Button type="button" size="xs" onClick={() => void runTriage()}>
              Classify & Extract
            </Button>
          </div>
          <For each={results()}>
            {(res) => (
              <div style={{ padding: "6px 8px", "border-radius": "6px", background: "rgba(255,255,255,0.04)", display: "grid", gap: "4px" }}>
                <div>
                  <Badge variant="default">{res.label}</Badge> · Priority {res.priorityScore}/100
                </div>
                <Show when={res.crmSuggestion}>
                  {(crm) => <div>CRM Candidate: {crm().name} ({crm().email}){crm().company ? ` · ${crm().company}` : ""}</div>}
                </Show>
                <Show when={res.suggestedReply}>
                  {(reply) => <div style={{ opacity: 0.85, "white-space": "pre-wrap" }}>{reply()}</div>}
                </Show>
              </div>
            )}
          </For>
        </div>
      </Show>
    </div>
  );
}
