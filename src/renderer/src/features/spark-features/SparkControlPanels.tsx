import { LOCAL_SERVER_ID } from "@spark/contracts/ipc";
import {
  GUARDRAIL_PROFILES,
  type AgentGuardrailConfig,
  type DecisionRouterConfigView,
  type DecisionRouterProvider,
  type DoctorReportView,
  type EmailTriageResult,
  type EventAutomationView,
  type GuardrailProfile,
  type ModelRouteDecision,
  type ModelRoutingPolicy,
  type RecipePreviewResult,
  type RoutingFailoverEvent,
  type SavedRecipeView,
  type SentinelScanView,
  type SwarmTeamPreset,
  type TeamIncidentView,
} from "@spark/contracts/team-protocol/spark-features-v1";
import { Badge, Button, Input, Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemTitle, NativeSelect, SettingsSection, Textarea, toast } from "@spark/ui";
import { createEffect, createSignal, For, Show } from "solid-js";
import { useAgents } from "../agents/agents-context";

const NATIVE_SELECT_STYLE = {
  height: "30px",
  "border-radius": "var(--spark-radius-sm)",
  border: "1px solid var(--border)",
  background: "var(--popover, var(--background))",
  color: "var(--foreground, inherit)",
  padding: "0 8px",
  "font-size": "var(--spark-text-xs)",
  "max-width": "100%",
} as const;

const TEXTAREA_STYLE = {
  width: "100%",
  "min-width": 0,
  "border-radius": "var(--spark-radius-sm)",
  border: "1px solid var(--border)",
  background: "var(--background)",
  color: "var(--foreground, inherit)",
  padding: "8px",
  "font-family": "monospace",
  "font-size": "var(--spark-text-xs)",
  resize: "vertical",
} as const;

function errorText(err: unknown, fallback: string): string {
  return err instanceof Error && err.message.trim() ? err.message : fallback;
}

export function SparkAdvancedSettingsPanel(props: { serverId: string }) {
  const { agentList } = useAgents();
  const sid = () => props.serverId || LOCAL_SERVER_ID;

  // Guardrails state
  const [selectedAgentId, setSelectedAgentId] = createSignal("");
  const [guardrail, setGuardrail] = createSignal<AgentGuardrailConfig | null>(null);
  const [guardrailBusy, setGuardrailBusy] = createSignal(false);

  // Router state
  const [policy, setPolicy] = createSignal<ModelRoutingPolicy | null>(null);
  const [failovers, setFailovers] = createSignal<RoutingFailoverEvent[]>([]);
  const [testPrompt, setTestPrompt] = createSignal("");
  const [testDecision, setTestDecision] = createSignal<ModelRouteDecision | null>(null);
  const [routerBusy, setRouterBusy] = createSignal(false);

  // Recipe state
  const [recipeJson, setRecipeJson] = createSignal("");
  const [recipePreview, setRecipePreview] = createSignal<RecipePreviewResult | null>(null);
  const [recipeStatus, setRecipeStatus] = createSignal<string | null>(null);
  const [recipeError, setRecipeError] = createSignal<string | null>(null);
  const [recipeBusy, setRecipeBusy] = createSignal(false);

  // Diagnostics state (Doctor + Sentinel)
  const [doctorReport, setDoctorReport] = createSignal<DoctorReportView | null>(null);
  const [sentinelScan, setSentinelScan] = createSignal<SentinelScanView | null>(null);
  const [diagBusy, setDiagBusy] = createSignal(false);
  const [diagError, setDiagError] = createSignal<string | null>(null);

  // Runtime automation & resilience state
  const [decisionConfig, setDecisionConfig] = createSignal<DecisionRouterConfigView | null>(null);
  const [decisionBusy, setDecisionBusy] = createSignal(false);
  const [decisionError, setDecisionError] = createSignal<string | null>(null);
  const [incidents, setIncidents] = createSignal<TeamIncidentView[]>([]);
  const [incidentsBusy, setIncidentsBusy] = createSignal(false);
  const [incidentsError, setIncidentsError] = createSignal<string | null>(null);
  const [eventAutomations, setEventAutomations] = createSignal<EventAutomationView[]>([]);
  const [savedRecipes, setSavedRecipes] = createSignal<SavedRecipeView[]>([]);

  async function refreshRuntimeState(serverId: string): Promise<void> {
    try {
      const [cfg, inc, autos, recs] = await Promise.all([
        window.openbot.sparkFeatures.getDecisionRouterConfig(serverId),
        window.openbot.sparkFeatures.listTeamIncidents(serverId),
        window.openbot.sparkFeatures.listEventAutomations(serverId),
        window.openbot.sparkFeatures.listSavedRecipes(serverId),
      ]);
      setDecisionConfig(cfg);
      setIncidents(inc);
      setEventAutomations(autos);
      setSavedRecipes(recs);
    } catch (err) {
      setIncidentsError(errorText(err, "Could not load SPARK runtime controls."));
    }
  }

  createEffect(sid, (serverId) => {
    void refreshRuntimeState(serverId);
    void window.openbot.sparkFeatures.getRouterPolicy(serverId).then(setPolicy).catch((err) => {
      toast.error(errorText(err, "Could not load model routing policy."));
    });
    void window.openbot.sparkFeatures.listFailovers(serverId).then(setFailovers).catch(() => {
      setFailovers([]);
    });
    const first = agentList()[0]?.id;
    if (first && !selectedAgentId()) setSelectedAgentId(first);
  });

  createEffect(
    () => selectedAgentId(),
    (id) => {
      if (!id) return;
      void window.openbot.sparkFeatures.getGuardrail({ agentId: id }, sid()).then(setGuardrail).catch((err) => {
        toast.error(errorText(err, "Could not load agent guardrail profile."));
      });
    },
  );

  async function saveProfile(profile: GuardrailProfile): Promise<void> {
    const id = selectedAgentId();
    if (!id || guardrailBusy()) return;
    setGuardrailBusy(true);
    try {
      setGuardrail(await window.openbot.sparkFeatures.setGuardrail({ agentId: id, profile }, sid()));
      toast.success(`Guardrail set to ${profile}.`);
    } catch (err) {
      toast.error(errorText(err, "Could not update guardrail profile."));
    } finally {
      setGuardrailBusy(false);
    }
  }

  async function savePolicyPatch(patch: Partial<ModelRoutingPolicy>): Promise<void> {
    const current = policy();
    if (!current || routerBusy()) return;
    setRouterBusy(true);
    try {
      const next = await window.openbot.sparkFeatures.setRouterPolicy(
        {
          enabled: patch.enabled ?? current.enabled,
          fastModel: patch.fastModel !== undefined ? patch.fastModel : current.fastModel,
          codingModel: patch.codingModel !== undefined ? patch.codingModel : current.codingModel,
          reasoningModel: patch.reasoningModel !== undefined ? patch.reasoningModel : current.reasoningModel,
          preferFallbackOn429: patch.preferFallbackOn429 ?? current.preferFallbackOn429,
          monthlySpendAlertUsd:
            patch.monthlySpendAlertUsd !== undefined ? patch.monthlySpendAlertUsd : current.monthlySpendAlertUsd,
        },
        sid(),
      );
      setPolicy(next);
    } catch (err) {
      toast.error(errorText(err, "Could not save model routing policy."));
    } finally {
      setRouterBusy(false);
    }
  }

  async function classifyTestPrompt(): Promise<void> {
    if (!testPrompt().trim() || routerBusy()) return;
    setRouterBusy(true);
    try {
      setTestDecision(await window.openbot.sparkFeatures.classifyPrompt({ prompt: testPrompt() }, sid()));
    } catch (err) {
      toast.error(errorText(err, "Could not classify prompt."));
    } finally {
      setRouterBusy(false);
    }
  }

  async function runExportRecipe(): Promise<void> {
    const id = selectedAgentId();
    if (!id || recipeBusy()) return;
    setRecipeBusy(true);
    setRecipeError(null);
    setRecipeStatus(null);
    try {
      const bundle = await window.openbot.sparkFeatures.exportRecipe({ agentId: id }, sid());
      setRecipeJson(JSON.stringify(bundle, null, 2));
      setRecipeStatus("Exported redacted .sparkrecipe JSON.");
    } catch (err) {
      setRecipeError(errorText(err, "Could not export .sparkrecipe bundle."));
    } finally {
      setRecipeBusy(false);
    }
  }

  async function runPreviewImport(): Promise<void> {
    if (!recipeJson().trim() || recipeBusy()) return;
    setRecipeBusy(true);
    setRecipeError(null);
    setRecipeStatus(null);
    try {
      setRecipePreview(await window.openbot.sparkFeatures.previewRecipe({ bundleJson: recipeJson() }, sid()));
    } catch (err) {
      setRecipeError(errorText(err, "Could not preview .sparkrecipe JSON."));
    } finally {
      setRecipeBusy(false);
    }
  }

  async function runImportRecipe(): Promise<void> {
    if (!recipeJson().trim() || recipeBusy()) return;
    setRecipeBusy(true);
    setRecipeError(null);
    setRecipeStatus(null);
    try {
      const res = await window.openbot.sparkFeatures.importRecipe({ bundleJson: recipeJson() }, sid());
      setRecipeStatus(`Imported agent "${res.agentName}" (${res.agentId}).`);
      setRecipePreview(null);
      toast.success(`Imported "${res.agentName}".`);
    } catch (err) {
      setRecipeError(errorText(err, "Could not import .sparkrecipe bundle."));
    } finally {
      setRecipeBusy(false);
    }
  }

  async function runDoctor(): Promise<void> {
    setDiagBusy(true);
    setDiagError(null);
    try {
      setDoctorReport(await window.openbot.sparkFeatures.runDoctor(sid()));
    } catch (err) {
      setDiagError(errorText(err, "Failed to run Doctor checks."));
    } finally {
      setDiagBusy(false);
    }
  }

  async function runSentinel(): Promise<void> {
    setDiagBusy(true);
    setDiagError(null);
    try {
      setSentinelScan(await window.openbot.sparkFeatures.runSentinel(sid()));
    } catch (err) {
      setDiagError(errorText(err, "Failed to scan Sentinel."));
    } finally {
      setDiagBusy(false);
    }
  }

  async function saveDecisionConfig(patch: Partial<DecisionRouterConfigView>): Promise<void> {
    const cur = decisionConfig();
    if (!cur || decisionBusy()) return;
    setDecisionBusy(true);
    setDecisionError(null);
    try {
      const next = await window.openbot.sparkFeatures.setDecisionRouterConfig({ ...cur, ...patch }, sid());
      setDecisionConfig(next);
      toast.success("Decision router updated.");
    } catch (err) {
      setDecisionError(errorText(err, "Could not save decision router configuration."));
    } finally {
      setDecisionBusy(false);
    }
  }

  async function refreshIncidents(): Promise<void> {
    setIncidentsBusy(true);
    setIncidentsError(null);
    try {
      setIncidents(await window.openbot.sparkFeatures.listTeamIncidents(sid()));
    } catch (err) {
      setIncidentsError(errorText(err, "Could not load team incidents."));
    } finally {
      setIncidentsBusy(false);
    }
  }

  async function handleRetryIncident(incidentId: string): Promise<void> {
    setIncidentsBusy(true);
    setIncidentsError(null);
    try {
      await window.openbot.sparkFeatures.retryTeamIncident({ incidentId }, sid());
      await refreshIncidents();
      toast.success("Incident marked for retry.");
    } catch (err) {
      setIncidentsError(errorText(err, "Could not retry incident."));
    } finally {
      setIncidentsBusy(false);
    }
  }

  async function handleResolveIncident(incidentId: string): Promise<void> {
    setIncidentsBusy(true);
    setIncidentsError(null);
    try {
      await window.openbot.sparkFeatures.resolveTeamIncident({ incidentId }, sid());
      await refreshIncidents();
    } catch (err) {
      setIncidentsError(errorText(err, "Could not resolve incident."));
    } finally {
      setIncidentsBusy(false);
    }
  }

  async function handleDeleteSavedRecipe(recipeId: string): Promise<void> {
    try {
      await window.openbot.sparkFeatures.deleteSavedRecipe({ recipeId }, sid());
      setSavedRecipes(await window.openbot.sparkFeatures.listSavedRecipes(sid()));
    } catch (err) {
      toast.error(errorText(err, "Could not delete saved recipe."));
    }
  }

  async function handleSimulateAutomation(auto: EventAutomationView): Promise<void> {
    try {
      const res = await window.openbot.sparkFeatures.simulateEventAutomation(
        { automationId: auto.id, eventId: `sim-${Date.now()}`, type: "test.ping" },
        sid(),
      );
      toast.success(`Simulation "${auto.name}": ${res.action}${res.error ? ` (${res.error})` : ""}`);
    } catch (err) {
      toast.error(errorText(err, "Could not simulate event automation."));
    }
  }

  return (
    <div style={{ display: "grid", gap: "18px", "min-width": 0, width: "100%" }}>
      <SettingsSection title="SPARK Guardrails & Smart Router">
        <ItemGroup class="settings-modal-card">
          <Item class="settings-modal-row">
            <ItemContent>
              <ItemTitle>Workspace Guardrail Profiles</ItemTitle>
              <ItemDescription>
                Restrict tool execution scope per agent. Audits are recorded in each turn footer.
              </ItemDescription>
            </ItemContent>
            <ItemActions>
              <div style={{ display: "flex", gap: "6px", "align-items": "center", "flex-wrap": "wrap", "justify-content": "flex-end" }}>
                <NativeSelect
                  aria-label="Select agent for guardrail profile"
                  value={selectedAgentId()}
                  onChange={(e) => setSelectedAgentId(e.currentTarget.value)}
                  style={NATIVE_SELECT_STYLE}
                >
                  <For each={agentList()}>{(agent) => <option value={agent.id}>{agent.name}</option>}</For>
                </NativeSelect>
                <For each={GUARDRAIL_PROFILES}>
                  {(profile) => (
                    <Button
                      type="button"
                      size="xs"
                      disabled={guardrailBusy() || !selectedAgentId()}
                      variant={guardrail()?.profile === profile ? "default" : "outline"}
                      onClick={() => void saveProfile(profile)}
                    >
                      {profile}
                    </Button>
                  )}
                </For>
              </div>
            </ItemActions>
          </Item>

          <Show when={policy()}>
            {(p) => (
              <Item class="settings-modal-row">
                <ItemContent>
                  <ItemTitle>Smart Model & Cost Router + 429 Failover</ItemTitle>
                  <ItemDescription>
                    Classifies prompts into fast, coding, or deep-reasoning tiers and logs quota/429 failovers
                    {failovers().length > 0 ? ` (${failovers().length} recent event(s)).` : "."}
                  </ItemDescription>
                  <div style={{ display: "flex", gap: "6px", "flex-wrap": "wrap", "margin-top": "8px" }}>
                    <Input
                      value={testPrompt()}
                      onInput={(e) => setTestPrompt(e.currentTarget.value)}
                      placeholder="Test prompt (e.g. Architecture audit vs Summarize)"
                      style={{ flex: 1, "min-width": "180px" }}
                    />
                    <Button
                      type="button"
                      size="xs"
                      variant="secondary"
                      disabled={routerBusy() || !testPrompt().trim()}
                      onClick={() => void classifyTestPrompt()}
                    >
                      Test Route
                    </Button>
                  </div>
                  <Show when={testDecision()}>
                    {(decision) => (
                      <div style={{ "font-size": "var(--spark-text-xs)", opacity: 0.9, "margin-top": "6px" }}>
                        Tier: <Badge variant="default">{decision().tier}</Badge> · {decision().rationale}
                      </div>
                    )}
                  </Show>
                </ItemContent>
                <ItemActions>
                  <Button
                    type="button"
                    size="xs"
                    disabled={routerBusy()}
                    variant={p().enabled ? "default" : "outline"}
                    onClick={() => void savePolicyPatch({ enabled: !p().enabled })}
                  >
                    {p().enabled ? "Enabled" : "Disabled"}
                  </Button>
                </ItemActions>
              </Item>
            )}
          </Show>

          <Show when={decisionConfig()}>
            {(cfg) => (
              <Item class="settings-modal-row">
                <ItemContent>
                  <ItemTitle>Fast Decision Router (Channel Auto-Routing)</ItemTitle>
                  <ItemDescription>
                    Pick which agent answers unmentioned channel messages via Workers AI, Jev, OpenRouter, or a custom endpoint.
                  </ItemDescription>
                  <div style={{ display: "grid", "grid-template-columns": "repeat(auto-fit, minmax(160px, 1fr))", gap: "8px", "margin-top": "8px" }}>
                    <NativeSelect
                      aria-label="Decision router provider"
                      value={cfg().provider}
                      onChange={(e) => {
                        const v = e.currentTarget.value;
                        const provider: DecisionRouterProvider =
                          v === "workers-ai" || v === "openrouter" || v === "custom-systemone" || v === "custom-openai"
                            ? v
                            : "jev";
                        void saveDecisionConfig({ provider });
                      }}
                      style={NATIVE_SELECT_STYLE}
                    >
                      <option value="jev">TypeSafe Jev</option>
                      <option value="workers-ai">Cloudflare Workers AI (Clef)</option>
                      <option value="openrouter">OpenRouter Decisions</option>
                      <option value="custom-systemone">Custom System One</option>
                      <option value="custom-openai">Custom OpenAI Decisions</option>
                    </NativeSelect>
                    <Input
                      value={cfg().model ?? ""}
                      onBlur={(e) => void saveDecisionConfig({ model: e.currentTarget.value })}
                      placeholder="Model (e.g. jev-1.13)"
                    />
                    <Input
                      type="password"
                      value={cfg().apiKey}
                      onBlur={(e) => void saveDecisionConfig({ apiKey: e.currentTarget.value })}
                      placeholder="API key"
                    />
                    <Show when={cfg().provider === "workers-ai"}>
                      <Input
                        value={cfg().accountId ?? ""}
                        onBlur={(e) => void saveDecisionConfig({ accountId: e.currentTarget.value })}
                        placeholder="Cloudflare Account ID"
                      />
                    </Show>
                    <Show when={cfg().provider === "custom-systemone" || cfg().provider === "custom-openai"}>
                      <Input
                        value={cfg().baseUrl ?? ""}
                        onBlur={(e) => void saveDecisionConfig({ baseUrl: e.currentTarget.value })}
                        placeholder="Base URL (HTTPS or loopback)"
                      />
                    </Show>
                  </div>
                  <Show when={decisionError()}>
                    {(err) => (
                      <div role="alert" style={{ "font-size": "var(--spark-text-xs)", color: "var(--destructive, #f87171)", "margin-top": "6px" }}>
                        {err()}
                      </div>
                    )}
                  </Show>
                </ItemContent>
                <ItemActions>
                  <Button
                    type="button"
                    size="xs"
                    disabled={decisionBusy()}
                    variant={cfg().enabled ? "default" : "outline"}
                    onClick={() => void saveDecisionConfig({ enabled: !cfg().enabled })}
                  >
                    {cfg().enabled ? "Enabled" : "Disabled"}
                  </Button>
                </ItemActions>
              </Item>
            )}
          </Show>
        </ItemGroup>
      </SettingsSection>

      <SettingsSection title=".sparkrecipe Bundles & Diagnostics">
        <ItemGroup class="settings-modal-card">
          <Item class="settings-modal-row">
            <ItemContent>
              <ItemTitle>.sparkrecipe Bundles (Share Agent Setup)</ItemTitle>
              <ItemDescription>
                Export or import redacted agent blueprints without credentials or conversation history.
              </ItemDescription>
              <div style={{ "margin-top": "8px", display: "grid", gap: "6px" }}>
                <Textarea
                  value={recipeJson()}
                  onInput={(e) => setRecipeJson(e.currentTarget.value)}
                  placeholder="Paste .sparkrecipe JSON here or click Export Selected Agent…"
                  rows={3}
                  style={TEXTAREA_STYLE}
                />
                <div style={{ display: "flex", gap: "6px", "flex-wrap": "wrap" }}>
                  <Button type="button" size="xs" variant="outline" disabled={recipeBusy() || !selectedAgentId()} onClick={() => void runExportRecipe()}>
                    Export Selected Agent
                  </Button>
                  <Button type="button" size="xs" variant="outline" disabled={recipeBusy() || !recipeJson().trim()} onClick={() => void runPreviewImport()}>
                    Preview JSON
                  </Button>
                  <Button type="button" size="xs" variant="default" disabled={recipeBusy() || !recipeJson().trim()} onClick={() => void runImportRecipe()}>
                    Import Recipe
                  </Button>
                </div>
                <Show when={recipePreview()}>
                  {(preview) => (
                    <div style={{ "font-size": "var(--spark-text-xs)", "overflow-wrap": "anywhere" }}>
                      {preview().valid
                        ? `Valid recipe "${preview().name}" · ${preview().mcpCount} MCP ref(s)`
                        : preview().warnings.join(", ")}
                    </div>
                  )}
                </Show>
                <Show when={recipeError()}>
                  {(e) => (
                    <div role="alert" style={{ "font-size": "var(--spark-text-xs)", color: "var(--destructive, #f87171)" }}>
                      {e()}
                    </div>
                  )}
                </Show>
                <Show when={recipeStatus()}>
                  {(s) => <div style={{ "font-size": "var(--spark-text-xs)", color: "var(--spark-success-text)" }}>{s()}</div>}
                </Show>
              </div>
            </ItemContent>
          </Item>

          <Item class="settings-modal-row">
            <ItemContent>
              <ItemTitle>System Diagnostics (Doctor & Sentinel)</ItemTitle>
              <ItemDescription>
                Run read-only SQLite integrity checks and scan scrubbed failure signatures outside the data directory.
              </ItemDescription>
              <Show when={diagError()}>
                {(err) => (
                  <div role="alert" style={{ "font-size": "var(--spark-text-xs)", color: "var(--destructive, #f87171)", "margin-top": "6px" }}>
                    {err()}
                  </div>
                )}
              </Show>
              <Show when={doctorReport()}>
                {(report) => (
                  <div style={{ display: "grid", gap: "4px", "font-size": "var(--spark-text-xs)", "margin-top": "8px", "overflow-wrap": "anywhere" }}>
                    <div>
                      Doctor status:{" "}
                      <Badge variant={report().ok ? "default" : "secondary"}>
                        {report().ok ? "Healthy" : "Attention needed"}
                      </Badge>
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
                  <div style={{ display: "grid", gap: "4px", "font-size": "var(--spark-text-xs)", "margin-top": "8px", "overflow-wrap": "anywhere" }}>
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
            </ItemContent>
            <ItemActions>
              <div style={{ display: "flex", gap: "6px", "flex-wrap": "wrap" }}>
                <Button type="button" size="xs" variant="outline" disabled={diagBusy()} onClick={() => void runDoctor()}>
                  {diagBusy() ? "Running…" : "Run Doctor"}
                </Button>
                <Button type="button" size="xs" variant="outline" disabled={diagBusy()} onClick={() => void runSentinel()}>
                  {diagBusy() ? "Scanning…" : "Scan Sentinel"}
                </Button>
              </div>
            </ItemActions>
          </Item>
        </ItemGroup>
      </SettingsSection>

      <SettingsSection title="Team Incidents & Runtime Automation">
        <ItemGroup class="settings-modal-card">
          <Item class="settings-modal-row">
            <ItemContent>
              <ItemTitle>Team Incidents ({incidents().length})</ItemTitle>
              <ItemDescription>
                Failed or stalled agent turns capped at 2 automatic retries and storm-muted above 5/hour.
              </ItemDescription>
              <Show when={incidentsError()}>
                {(err) => (
                  <div role="alert" style={{ "font-size": "var(--spark-text-xs)", color: "var(--destructive, #f87171)", "margin-top": "6px" }}>
                    {err()}
                  </div>
                )}
              </Show>
              <Show when={incidents().length > 0}>
                <div style={{ display: "grid", gap: "6px", "margin-top": "8px" }}>
                  <For each={incidents().slice(0, 6)}>
                    {(inc) => (
                      <div style={{ display: "flex", "justify-content": "space-between", "align-items": "center", gap: "8px", "font-size": "var(--spark-text-xs)", "flex-wrap": "wrap" }}>
                        <span style={{ "min-width": 0, "overflow-wrap": "anywhere" }}>
                          <Badge variant="outline">{inc.status}</Badge> {inc.agentId}: {inc.reason}
                        </span>
                        <div style={{ display: "flex", gap: "4px" }}>
                          <Button type="button" size="xs" variant="outline" disabled={incidentsBusy()} onClick={() => void handleRetryIncident(inc.id)}>
                            Retry
                          </Button>
                          <Button type="button" size="xs" variant="outline" disabled={incidentsBusy()} onClick={() => void handleResolveIncident(inc.id)}>
                            Resolve
                          </Button>
                        </div>
                      </div>
                    )}
                  </For>
                </div>
              </Show>
            </ItemContent>
            <ItemActions>
              <Button type="button" size="xs" variant="outline" disabled={incidentsBusy()} onClick={() => void refreshIncidents()}>
                Refresh
              </Button>
            </ItemActions>
          </Item>

          <Item class="settings-modal-row">
            <ItemContent>
              <ItemTitle>Event Automations ({eventAutomations().length})</ItemTitle>
              <ItemDescription>
                SQLite-persisted isolated child-process scripts with 7-day receipt deduplication and checkpoint resume.
              </ItemDescription>
              <Show when={eventAutomations().length > 0}>
                <div style={{ display: "grid", gap: "4px", "margin-top": "6px" }}>
                  <For each={eventAutomations().slice(0, 6)}>
                    {(auto) => (
                      <div style={{ display: "flex", "justify-content": "space-between", "align-items": "center", gap: "8px", "font-size": "var(--spark-text-xs)" }}>
                        <span style={{ "overflow-wrap": "anywhere" }}>
                          {auto.name} <Badge variant="outline">{auto.enabled ? "on" : "off"}</Badge>
                        </span>
                        <Button type="button" size="xs" variant="outline" onClick={() => void handleSimulateAutomation(auto)}>
                          Simulate
                        </Button>
                      </div>
                    )}
                  </For>
                </div>
              </Show>
            </ItemContent>
          </Item>

          <Item class="settings-modal-row">
            <ItemContent>
              <ItemTitle>Saved Desktop Recipes ({savedRecipes().length})</ItemTitle>
              <ItemDescription>
                Accessibility-anchored UI action recipes validated against safety refusals.
              </ItemDescription>
              <Show when={savedRecipes().length > 0}>
                <div style={{ display: "grid", gap: "4px", "margin-top": "6px" }}>
                  <For each={savedRecipes().slice(0, 6)}>
                    {(rec) => (
                      <div style={{ display: "flex", "justify-content": "space-between", "align-items": "center", gap: "8px", "font-size": "var(--spark-text-xs)" }}>
                        <span style={{ "overflow-wrap": "anywhere" }}>{rec.request}</span>
                        <Button type="button" size="xs" variant="ghost" onClick={() => void handleDeleteSavedRecipe(rec.id)}>
                          Delete
                        </Button>
                      </div>
                    )}
                  </For>
                </div>
              </Show>
            </ItemContent>
          </Item>
        </ItemGroup>
      </SettingsSection>
    </div>
  );
}

export function SwarmBoardBar(props: { serverId: string; memberCount: number; onApplyPresetHint?: (hint: string) => void }) {
  const [open, setOpen] = createSignal(false);
  const [presets, setPresets] = createSignal<SwarmTeamPreset[]>([]);
  const [loadError, setLoadError] = createSignal<string | null>(null);

  async function load(): Promise<void> {
    if (presets().length > 0) return;
    setLoadError(null);
    try {
      setPresets(await window.openbot.sparkFeatures.listSwarmPresets(props.serverId || LOCAL_SERVER_ID));
    } catch (err) {
      setLoadError(errorText(err, "Could not load swarm presets."));
    }
  }

  return (
    <div
      style={{
        padding: "6px 12px",
        "border-bottom": "1px solid var(--border)",
        display: "flex",
        "flex-direction": "column",
        gap: "6px",
        "min-width": 0,
        "flex-shrink": 0,
      }}
    >
      <div style={{ display: "flex", "align-items": "center", "justify-content": "space-between", "font-size": "var(--spark-text-xs)", gap: "8px", "flex-wrap": "wrap" }}>
        <span>Swarm Coordination · {props.memberCount} agent member(s)</span>
        <Button
          type="button"
          size="xs"
          variant="ghost"
          onClick={() => {
            const next = !open();
            setOpen(next);
            if (next) void load();
          }}
        >
          {open() ? "Hide Swarm Presets" : "Swarm Team Presets"}
        </Button>
      </div>
      <Show when={open()}>
        <Show when={loadError()}>
          {(err) => (
            <div role="alert" style={{ "font-size": "var(--spark-text-xs)", color: "var(--destructive, #f87171)" }}>
              {err()}
            </div>
          )}
        </Show>
        <div style={{ display: "flex", gap: "8px", "flex-wrap": "wrap" }}>
          <For each={presets()}>
            {(preset) => (
              <div
                style={{
                  border: "1px solid var(--border)",
                  "border-radius": "var(--spark-radius-md)",
                  padding: "8px",
                  "max-width": "260px",
                  "min-width": 0,
                  display: "grid",
                  gap: "4px",
                }}
              >
                <div style={{ "font-weight": 600, "font-size": "var(--spark-text-xs)" }}>{preset.name}</div>
                <div style={{ "font-size": "var(--spark-text-xs)", opacity: 0.75 }}>{preset.tagline}</div>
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
  const [triageBusy, setTriageBusy] = createSignal(false);
  const [triageError, setTriageError] = createSignal<string | null>(null);

  async function runTriage(): Promise<void> {
    if ((!subject().trim() && !snippet().trim()) || triageBusy()) return;
    setTriageBusy(true);
    setTriageError(null);
    try {
      const res = await window.openbot.sparkFeatures.triageEmail(
        [
          {
            id: "quick-1",
            subject: subject(),
            fromName: fromEmail().split("@")[0] ?? "",
            fromEmail: fromEmail(),
            snippet: snippet(),
          },
        ],
        props.serverId || LOCAL_SERVER_ID,
      );
      setResults(res);
    } catch (err) {
      setTriageError(errorText(err, "Email triage failed."));
    } finally {
      setTriageBusy(false);
    }
  }

  return (
    <div style={{ padding: "6px 12px", "border-bottom": "1px solid var(--border)", "font-size": "var(--spark-text-xs)", "flex-shrink": 0, "min-width": 0 }}>
      <div style={{ display: "flex", "justify-content": "space-between", "align-items": "center", gap: "8px", "flex-wrap": "wrap" }}>
        <span>Email AI Triage & CRM Contact Extraction</span>
        <Button type="button" size="xs" variant="ghost" onClick={() => setOpen((v) => !v)}>
          {open() ? "Close Triage" : "AI Triage"}
        </Button>
      </div>
      <Show when={open()}>
        <div style={{ display: "grid", gap: "6px", "margin-top": "6px" }}>
          <div style={{ display: "flex", gap: "6px", "flex-wrap": "wrap" }}>
            <Input
              value={fromEmail()}
              onInput={(e) => setFromEmail(e.currentTarget.value)}
              placeholder="Sender email"
              style={{ width: "180px", "max-width": "100%" }}
            />
            <Input
              value={subject()}
              onInput={(e) => setSubject(e.currentTarget.value)}
              placeholder="Subject"
              style={{ flex: "1 1 160px", "min-width": 0 }}
            />
            <Input
              value={snippet()}
              onInput={(e) => setSnippet(e.currentTarget.value)}
              placeholder="Message snippet…"
              style={{ flex: "1 1 160px", "min-width": 0 }}
            />
            <Button type="button" size="xs" disabled={triageBusy() || (!subject().trim() && !snippet().trim())} onClick={() => void runTriage()}>
              {triageBusy() ? "Classifying…" : "Classify & Extract"}
            </Button>
          </div>
          <Show when={triageError()}>
            {(err) => (
              <div role="alert" style={{ "font-size": "var(--spark-text-xs)", color: "var(--destructive, #f87171)" }}>
                {err()}
              </div>
            )}
          </Show>
          <For each={results()}>
            {(res) => (
              <div
                style={{
                  padding: "6px 8px",
                  "border-radius": "var(--spark-radius-sm)",
                  border: "1px solid var(--border)",
                  display: "grid",
                  gap: "4px",
                  "overflow-wrap": "anywhere",
                }}
              >
                <div>
                  <Badge variant="default">{res.label}</Badge> · Priority {res.priorityScore}/100
                </div>
                <Show when={res.crmSuggestion}>
                  {(crm) => (
                    <div>
                      CRM Candidate: {crm().name} ({crm().email})
                      {crm().company ? ` · ${crm().company}` : ""}
                    </div>
                  )}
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
