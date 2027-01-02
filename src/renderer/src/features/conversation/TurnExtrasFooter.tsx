import type { AgentMemoryTurnRecall, ServerSummary } from "@spark/contracts/ipc";
import { LOCAL_SERVER_ID } from "@spark/contracts/ipc";
import { AGENT_MEMORY_PROVENANCE_CAPABILITY } from "@spark/contracts/team-protocol/agent-memory-provenance-v1";
import { type TurnDiffDetail, WORKSPACE_DIFF_CAPABILITY } from "@spark/contracts/team-protocol/workspace-diff-v1";
import { GUARDRAILS_CAPABILITY, type TurnActionAuditEntry } from "@spark/contracts/team-protocol/spark-features-v1";
import { Badge, Button } from "@spark/ui";
import type { AgentMessage } from "@spark/ui/data";
import { createSignal, For, Show } from "solid-js";
import { serverSupportsCapability } from "../servers/server-capabilities";

export interface TurnExtrasFooterProps {
  agentId: string;
  threadId: string | undefined;
  message: AgentMessage;
  server: ServerSummary | undefined;
  isWebRuntime: boolean;
}

export function TurnExtrasFooter(props: TurnExtrasFooterProps) {
  const [recallsOpen, setRecallsOpen] = createSignal(false);
  const [recalls, setRecalls] = createSignal<AgentMemoryTurnRecall[] | null>(null);
  const [recallsLoading, setRecallsLoading] = createSignal(false);
  const [recallsError, setRecallsError] = createSignal<string | null>(null);

  const [diffOpen, setDiffOpen] = createSignal(false);
  const [diffDetail, setDiffDetail] = createSignal<TurnDiffDetail | null | undefined>(undefined);
  const [diffLoading, setDiffLoading] = createSignal(false);
  const [diffError, setDiffError] = createSignal<string | null>(null);
  const [reverting, setReverting] = createSignal<string | null>(null);
  const [conflictPaths, setConflictPaths] = createSignal<string[] | null>(null);
  const [conflictTarget, setConflictTarget] = createSignal<{ kind: "turn" } | { kind: "file"; relPath: string } | null>(null);
  const [revertStatus, setRevertStatus] = createSignal<string | null>(null);
  const [auditsOpen, setAuditsOpen] = createSignal(false);
  const [audits, setAudits] = createSignal<TurnActionAuditEntry[] | null>(null);
  const [auditsError, setAuditsError] = createSignal<string | null>(null);

  const turnId = () => props.message.turnId;
  const eligible = () =>
    props.message.author === "agent" &&
    !props.message.streaming &&
    props.message.kind === "text" &&
    props.message.itemType !== "commentary" &&
    Boolean(turnId()) &&
    Boolean(props.threadId);

  const provenanceAvailable = () => {
    if (props.isWebRuntime) return false;
    const server = props.server;
    if (!server || server.kind === "local" || server.id === LOCAL_SERVER_ID) return true;
    return serverSupportsCapability(server, AGENT_MEMORY_PROVENANCE_CAPABILITY);
  };

  const diffAvailable = () => {
    if (props.isWebRuntime) return false;
    const server = props.server;
    if (!server || server.kind === "local" || server.id === LOCAL_SERVER_ID) return true;
    return serverSupportsCapability(server, WORKSPACE_DIFF_CAPABILITY);
  };

  const auditAvailable = () => {
    if (props.isWebRuntime) return false;
    const server = props.server;
    if (!server || server.kind === "local" || server.id === LOCAL_SERVER_ID) return true;
    return serverSupportsCapability(server, GUARDRAILS_CAPABILITY);
  };

  async function toggleAudits(): Promise<void> {
    if (auditsOpen()) {
      setAuditsOpen(false);
      return;
    }
    setAuditsOpen(true);
    const turn = turnId();
    if (audits() !== null || !turn) return;
    setAuditsError(null);
    try {
      const serverId = props.server?.id ?? LOCAL_SERVER_ID;
      setAudits(await window.openbot.sparkFeatures.listTurnAudits({ agentId: props.agentId, turnId: turn }, serverId));
    } catch (error) {
      setAuditsError(error instanceof Error ? error.message : "Could not load action audit log.");
    }
  }

  async function toggleRecalls(): Promise<void> {
    if (recallsOpen()) {
      setRecallsOpen(false);
      return;
    }
    setRecallsOpen(true);
    if (recalls() !== null || recallsLoading()) return;
    const tid = props.threadId;
    const turn = turnId();
    if (!tid || !turn) return;
    setRecallsLoading(true);
    setRecallsError(null);
    try {
      const serverId = props.server?.id ?? LOCAL_SERVER_ID;
      const rows = await window.openbot.agent.listTurnRecalls(
        { agentId: props.agentId, threadId: tid, turnId: turn },
        serverId,
      );
      setRecalls(rows);
    } catch (error) {
      setRecallsError(error instanceof Error ? error.message : "Could not load memory provenance.");
    } finally {
      setRecallsLoading(false);
    }
  }

  async function loadDiff(forceRefresh = false): Promise<void> {
    const turn = turnId();
    if (!turn) return;
    if (!forceRefresh && (diffDetail() !== undefined || diffLoading())) return;
    setDiffLoading(true);
    setDiffError(null);
    try {
      const serverId = props.server?.id ?? LOCAL_SERVER_ID;
      const result = await window.openbot.workspaceDiff.getTurnDiff(
        { agentId: props.agentId, turnId: turn },
        serverId,
      );
      setDiffDetail(result);
    } catch (error) {
      setDiffError(error instanceof Error ? error.message : "Could not load workspace changes.");
    } finally {
      setDiffLoading(false);
    }
  }

  async function toggleDiff(): Promise<void> {
    if (diffOpen()) {
      setDiffOpen(false);
      return;
    }
    setDiffOpen(true);
    await loadDiff();
  }

  async function performRevertFile(relPath: string, force = false): Promise<void> {
    const turn = turnId();
    if (!turn) return;
    setReverting(relPath);
    setDiffError(null);
    setRevertStatus(null);
    setConflictPaths(null);
    setConflictTarget(null);
    try {
      const serverId = props.server?.id ?? LOCAL_SERVER_ID;
      const outcome = await window.openbot.workspaceDiff.revertFile(
        { agentId: props.agentId, turnId: turn, relPath, force },
        serverId,
      );
      if (outcome.status === "conflict") {
        setConflictPaths(outcome.conflictingPaths);
        setConflictTarget({ kind: "file", relPath });
      } else if (outcome.status === "reverted") {
        setRevertStatus(`Reverted ${relPath}.`);
      } else {
        setDiffError("Snapshot for this file is no longer available.");
      }
    } catch (error) {
      setDiffError(error instanceof Error ? error.message : "Failed to revert file.");
    } finally {
      setReverting(null);
    }
  }

  async function performRevertTurn(force = false): Promise<void> {
    const turn = turnId();
    if (!turn) return;
    setReverting("__turn__");
    setDiffError(null);
    setRevertStatus(null);
    setConflictPaths(null);
    setConflictTarget(null);
    try {
      const serverId = props.server?.id ?? LOCAL_SERVER_ID;
      const outcome = await window.openbot.workspaceDiff.revertTurn(
        { agentId: props.agentId, turnId: turn, force },
        serverId,
      );
      if (outcome.status === "conflict") {
        setConflictPaths(outcome.conflictingPaths);
        setConflictTarget({ kind: "turn" });
      } else if (outcome.status === "reverted") {
        setRevertStatus(`Reverted ${outcome.filesReverted} file(s) from this turn.`);
      } else {
        setDiffError("Snapshot for this turn is no longer available.");
      }
    } catch (error) {
      setDiffError(error instanceof Error ? error.message : "Failed to revert turn.");
    } finally {
      setReverting(null);
    }
  }

  return (
    <Show when={eligible() && (provenanceAvailable() || diffAvailable() || auditAvailable())}>
      <div
        class="turn-extras-footer"
        style={{
          display: "flex",
          "flex-direction": "column",
          gap: "6px",
          "margin-top": "4px",
          "margin-left": "40px",
          "font-size": "var(--spark-text-xs)",
        }}
      >
        <div style={{ display: "flex", gap: "6px", "align-items": "center", "flex-wrap": "wrap" }}>
          <Show when={provenanceAvailable()}>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              onClick={() => void toggleRecalls()}
              style={{ height: "22px", "font-size": "var(--spark-text-xs)", opacity: "0.75" }}
            >
              {recalls() ? `Memories used (${recalls()!.length})` : "Memories used"}
            </Button>
          </Show>
          <Show when={diffAvailable()}>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              onClick={() => void toggleDiff()}
              style={{ height: "22px", "font-size": "var(--spark-text-xs)", opacity: "0.75" }}
            >
              {diffDetail()?.summary
                ? `Files changed (${diffDetail()!.summary.filesChanged} · +${diffDetail()!.summary.additions} −${diffDetail()!.summary.deletions})`
                : "Workspace diff"}
            </Button>
          </Show>
          <Show when={auditAvailable()}>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              onClick={() => void toggleAudits()}
              style={{ height: "22px", "font-size": "var(--spark-text-xs)", opacity: "0.75" }}
            >
              {audits() ? `Actions audited (${audits()!.length})` : "Actions audited"}
            </Button>
          </Show>
        </div>

        <Show when={auditsOpen()}>
          <div
            style={{
              padding: "8px 10px",
              "border-radius": "var(--spark-radius-md)",
              border: "1px solid var(--border)",
              background: "var(--surface-2, rgba(255,255,255,0.03))",
              display: "grid",
              gap: "4px",
              "max-width": "min(560px, 100%)",
              "min-width": 0,
              "overflow-wrap": "anywhere",
            }}
          >
            <Show
              when={!auditsError()}
              fallback={<span role="alert" style={{ color: "var(--destructive, #f87171)" }}>{auditsError()}</span>}
            >
              <Show
                when={(audits()?.length ?? 0) > 0}
                fallback={<span>No tool or command actions were recorded in this turn.</span>}
              >
                <For each={audits() ?? []}>
                  {(entry) => (
                    <div style={{ display: "flex", gap: "6px", "align-items": "baseline", "flex-wrap": "wrap" }}>
                      <Badge variant="outline">{entry.category}</Badge>
                      <span style={{ "font-family": "monospace", "overflow-wrap": "anywhere" }}>{entry.targetSummary}</span>
                      <span style={{ opacity: 0.7 }}>{entry.status}</span>
                    </div>
                  )}
                </For>
              </Show>
            </Show>
          </div>
        </Show>

        <Show when={recallsOpen()}>
          <div
            style={{
              padding: "8px 10px",
              "border-radius": "var(--spark-radius-md)",
              border: "1px solid var(--border)",
              background: "var(--surface-2, rgba(255,255,255,0.03))",
              display: "grid",
              gap: "4px",
              "max-width": "min(520px, 100%)",
              "min-width": 0,
              "overflow-wrap": "anywhere",
            }}
          >
            <Show when={!recallsLoading()} fallback={<span>Loading recalled memories…</span>}>
              <Show when={!recallsError()} fallback={<span>{recallsError()}</span>}>
                <Show
                  when={(recalls()?.length ?? 0) > 0}
                  fallback={<span>No saved memories were injected in this turn.</span>}
                >
                  <For each={recalls() ?? []}>
                    {(item) => (
                      <div style={{ display: "flex", gap: "6px", "align-items": "baseline" }}>
                        <span
                          style={{
                            "font-family": "monospace",
                            "font-size": "var(--spark-text-xs)",
                            padding: "1px 5px",
                            "border-radius": "var(--spark-radius-xs)",
                            background: "var(--spark-bg-control-hover)",
                            "flex-shrink": 0,
                          }}
                        >
                          {item.reason} · {item.bytes}B
                        </span>
                        <span style={{ opacity: "0.9" }}>{item.text ?? "(deleted memory)"}</span>
                      </div>
                    )}
                  </For>
                </Show>
              </Show>
            </Show>
          </div>
        </Show>

        <Show when={diffOpen()}>
          <div
            style={{
              padding: "10px 12px",
              "border-radius": "var(--spark-radius-md)",
              border: "1px solid var(--border)",
              background: "var(--surface-2, rgba(255,255,255,0.03))",
              display: "grid",
              gap: "8px",
              "max-width": "min(680px, 100%)",
              "min-width": 0,
              "overflow-wrap": "anywhere",
            }}
          >
            <Show when={!diffLoading()} fallback={<span>Loading workspace diff…</span>}>
              <Show when={!diffError()} fallback={<span style={{ color: "var(--spark-danger-text)" }}>{diffError()}</span>}>
                <Show
                  when={diffDetail() && diffDetail()!.files.length > 0 ? diffDetail()! : null}
                  fallback={<span>No workspace file changes recorded in this turn.</span>}
                >
                  {(detail) => (
                    <>
                      <div style={{ display: "flex", "justify-content": "space-between", "align-items": "center", gap: "8px", "flex-wrap": "wrap" }}>
                        <div style={{ display: "flex", "align-items": "center", gap: "6px" }}>
                          <Badge variant="outline">{detail().summary.mode}</Badge>
                          <span>
                            {detail().summary.filesChanged} file(s) · +{detail().summary.additions} −{detail().summary.deletions}
                          </span>
                        </div>
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          disabled={reverting() !== null}
                          onClick={() => void performRevertTurn(false)}
                        >
                          {reverting() === "__turn__" ? "Reverting…" : "Revert entire turn"}
                        </Button>
                      </div>

                      <Show when={revertStatus()}>
                        {(status) => <div style={{ color: "var(--spark-success-text)" }}>{status()}</div>}
                      </Show>

                      <Show when={conflictPaths() && conflictTarget()}>
                        <div
                          style={{
                            padding: "8px 10px",
                            "border-radius": "var(--spark-radius-sm)",
                            background: "var(--spark-warning-soft)",
                            display: "flex",
                            "flex-direction": "column",
                            gap: "6px",
                          }}
                        >
                          <span>
                            Files were edited after this turn ({conflictPaths()!.join(", ")}). Overwrite anyway?
                          </span>
                          <div>
                            <Button
                              type="button"
                              size="xs"
                              variant="default"
                              disabled={reverting() !== null}
                              onClick={() => {
                                const target = conflictTarget();
                                if (!target) return;
                                if (target.kind === "turn") void performRevertTurn(true);
                                else void performRevertFile(target.relPath, true);
                              }}
                            >
                              Overwrite and revert
                            </Button>
                          </div>
                        </div>
                      </Show>

                      <For each={detail().files}>
                        {(file) => (
                          <div
                            style={{
                              border: "1px solid rgba(255,255,255,0.08)",
                              "border-radius": "var(--spark-radius-sm)",
                              padding: "6px 8px",
                              display: "grid",
                              gap: "4px",
                            }}
                          >
                            <div style={{ display: "flex", "justify-content": "space-between", "align-items": "center", gap: "8px" }}>
                              <div style={{ display: "flex", "align-items": "center", gap: "6px", "min-width": 0 }}>
                                <Badge variant="secondary">{file.status}</Badge>
                                <span style={{ "font-family": "monospace", overflow: "hidden", "text-overflow": "ellipsis" }}>
                                  {file.relPath}
                                </span>
                                <span style={{ opacity: 0.7 }}>
                                  +{file.additions} −{file.deletions}
                                </span>
                              </div>
                              <Button
                                type="button"
                                size="xs"
                                variant="ghost"
                                disabled={reverting() !== null}
                                onClick={() => void performRevertFile(file.relPath, false)}
                              >
                                {reverting() === file.relPath ? "Reverting…" : "Revert file"}
                              </Button>
                            </div>
                            <Show when={file.diffText}>
                              {(diff) => (
                                <pre
                                  style={{
                                    margin: 0,
                                    padding: "6px 8px",
                                    "border-radius": "var(--spark-radius-xs)",
                                    background: "var(--spark-bg-canvas)",
                                    "font-family": "monospace",
                                    "font-size": "var(--spark-text-xs)",
                                    overflow: "auto",
                                    "max-height": "220px",
                                    "white-space": "pre",
                                  }}
                                >
                                  {diff()}
                                </pre>
                              )}
                            </Show>
                          </div>
                        )}
                      </For>
                    </>
                  )}
                </Show>
              </Show>
            </Show>
          </div>
        </Show>
      </div>
    </Show>
  );
}
