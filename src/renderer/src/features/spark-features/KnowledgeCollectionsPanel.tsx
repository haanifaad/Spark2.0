import { LOCAL_SERVER_ID } from "@spark/contracts/ipc";
import type {
  KnowledgeCollection,
  KnowledgeDocument,
  KnowledgeSearchHit,
} from "@spark/contracts/team-protocol/spark-features-v1";
import { Badge, Button, Input, NativeSelect, Textarea } from "@spark/ui";
import { createEffect, createSignal, For, Show } from "solid-js";
import { useAgents } from "../agents/agents-context";

export function KnowledgeCollectionsPanel(props: { serverId: string }) {
  const { agentList } = useAgents();
  const [collections, setCollections] = createSignal<KnowledgeCollection[]>([]);
  const [selectedId, setSelectedId] = createSignal<string | null>(null);
  const [documents, setDocuments] = createSignal<KnowledgeDocument[]>([]);
  const [searchQuery, setSearchQuery] = createSignal("");
  const [searchHits, setSearchHits] = createSignal<KnowledgeSearchHit[] | null>(null);
  const [newName, setNewName] = createSignal("");
  const [newDesc, setNewDesc] = createSignal("");
  const [docTitle, setDocTitle] = createSignal("");
  const [docContent, setDocContent] = createSignal("");
  const [selectedAgentId, setSelectedAgentId] = createSignal("");
  const [attachedIds, setAttachedIds] = createSignal<string[]>([]);
  const [status, setStatus] = createSignal<string | null>(null);

  const sid = () => props.serverId || LOCAL_SERVER_ID;

  async function reloadCollections(): Promise<void> {
    try {
      const list = await window.openbot.sparkFeatures.listCollections(sid());
      setCollections(list);
      if (!selectedId() && list[0]) setSelectedId(list[0].id);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : "Failed to load collections.");
    }
  }

  createEffect(
    () => props.serverId,
    () => {
      void reloadCollections();
    },
  );

  createEffect(
    () => selectedId(),
    (id) => {
      if (!id) {
        setDocuments([]);
        return;
      }
      void window.openbot.sparkFeatures.listDocuments({ collectionId: id }, sid()).then(setDocuments).catch(() => {});
    },
  );

  createEffect(
    () => selectedAgentId(),
    (agentId) => {
      if (!agentId) {
        setAttachedIds([]);
        return;
      }
      void window.openbot.sparkFeatures.listAgentCollections({ agentId }, sid()).then(setAttachedIds).catch(() => {});
    },
  );

  async function createCollection(): Promise<void> {
    const name = newName().trim();
    if (!name) return;
    setStatus(null);
    try {
      const created = await window.openbot.sparkFeatures.createCollection(
        { name, description: newDesc().trim() },
        sid(),
      );
      setNewName("");
      setNewDesc("");
      setSelectedId(created.id);
      await reloadCollections();
    } catch (err) {
      setStatus(err instanceof Error ? err.message : "Failed to create collection.");
    }
  }

  async function addDoc(): Promise<void> {
    const colId = selectedId();
    const title = docTitle().trim();
    const content = docContent();
    if (!colId || !title || !content.trim()) return;
    setStatus(null);
    try {
      await window.openbot.sparkFeatures.addDocument({ collectionId: colId, title, content }, sid());
      setDocTitle("");
      setDocContent("");
      setDocuments(await window.openbot.sparkFeatures.listDocuments({ collectionId: colId }, sid()));
      await reloadCollections();
    } catch (err) {
      setStatus(err instanceof Error ? err.message : "Failed to add document.");
    }
  }

  async function runSearch(): Promise<void> {
    const q = searchQuery().trim();
    if (!q) {
      setSearchHits(null);
      return;
    }
    setStatus(null);
    try {
      const hits = await window.openbot.sparkFeatures.searchKnowledge(
        { query: q, ...(selectedId() ? { collectionId: selectedId()! } : {}), limit: 10 },
        sid(),
      );
      setSearchHits(hits);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : "Failed to search knowledge.");
    }
  }

  async function toggleAttach(collectionId: string): Promise<void> {
    const agentId = selectedAgentId();
    if (!agentId) return;
    setStatus(null);
    try {
      const nextAttached = !attachedIds().includes(collectionId);
      const updated = await window.openbot.sparkFeatures.attachCollection(
        { agentId, collectionId, attached: nextAttached },
        sid(),
      );
      setAttachedIds(updated);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : "Failed to update collection attachment.");
    }
  }

  return (
    <div style={{ padding: "18px", display: "grid", gap: "14px", overflow: "auto", height: "100%" }}>
      <div style={{ display: "flex", "justify-content": "space-between", "align-items": "center", "flex-wrap": "wrap", gap: "8px" }}>
        <div>
          <h2 style={{ margin: 0, "font-size": "var(--spark-text-2xl)" }}>Local Knowledge Collections (SQLite FTS5 RAG)</h2>
          <p style={{ margin: "2px 0 0", "font-size": "var(--spark-text-xs)", opacity: 0.7 }}>
            Index local docs & notes; attached agents query them automatically via <code>openbot.search_knowledge</code>.
          </p>
        </div>
        <div style={{ display: "flex", gap: "6px", "align-items": "center" }}>
          <Input
            value={searchQuery()}
            onInput={(e) => setSearchQuery(e.currentTarget.value)}
            placeholder="Search knowledge…"
            style={{ width: "220px" }}
          />
          <Button type="button" size="sm" variant="default" onClick={() => void runSearch()}>
            Search
          </Button>
        </div>
      </div>

      <Show when={status()}>
        {(msg) => <div style={{ color: "var(--spark-danger-text)", "font-size": "var(--spark-text-xs)" }}>{msg()}</div>}
      </Show>

      <Show when={searchHits()}>
        {(hits) => (
          <div style={{ border: "1px solid var(--border, rgba(255,255,255,0.12))", "border-radius": "var(--spark-radius-md)", padding: "10px", display: "grid", gap: "6px" }}>
            <div style={{ display: "flex", "justify-content": "space-between" }}>
              <strong>Search hits ({hits().length})</strong>
              <Button type="button" size="xs" variant="ghost" onClick={() => setSearchHits(null)}>
                Close
              </Button>
            </div>
            <For each={hits()}>
              {(hit) => (
                <div style={{ "font-size": "var(--spark-text-xs)", padding: "6px", background: "var(--spark-bg-surface)", "border-radius": "var(--spark-radius-sm)" }}>
                  <div>
                    <Badge variant="outline">{hit.collectionName}</Badge> <strong>{hit.documentTitle}</strong>
                  </div>
                  <div style={{ opacity: 0.85, "margin-top": "2px" }}>{hit.snippet}</div>
                </div>
              )}
            </For>
          </div>
        )}
      </Show>

      <div style={{ display: "flex", "flex-wrap": "wrap", gap: "14px", "align-items": "flex-start", "min-width": 0 }}>
        <div style={{ flex: "1 1 240px", "max-width": "320px", "min-width": 0, border: "1px solid var(--border)", "border-radius": "var(--spark-radius-md)", padding: "10px", display: "grid", gap: "8px" }}>
          <strong>Collections</strong>
          <div style={{ display: "grid", gap: "4px" }}>
            <Input value={newName()} onInput={(e) => setNewName(e.currentTarget.value)} placeholder="New collection name" />
            <Input value={newDesc()} onInput={(e) => setNewDesc(e.currentTarget.value)} placeholder="Description (optional)" />
            <Button type="button" size="sm" onClick={() => void createCollection()}>
              Create Collection
            </Button>
          </div>
          <For each={collections()}>
            {(col) => (
              <div
                onClick={() => setSelectedId(col.id)}
                style={{
                  padding: "8px",
                  "border-radius": "var(--spark-radius-sm)",
                  cursor: "pointer",
                  border: selectedId() === col.id ? "1px solid #60a5fa" : "1px solid rgba(255,255,255,0.08)",
                  display: "grid",
                  gap: "4px",
                }}
              >
                <div style={{ display: "flex", "justify-content": "space-between", "align-items": "center" }}>
                  <span style={{ "font-weight": 600, "font-size": "var(--spark-text-sm)" }}>{col.name}</span>
                  <Badge variant="outline">{col.chunkCount} chunks</Badge>
                </div>
                <Show when={selectedAgentId()}>
                  <Button
                    type="button"
                    size="xs"
                    variant={attachedIds().includes(col.id) ? "default" : "outline"}
                    onClick={(e: MouseEvent) => {
                      e.stopPropagation();
                      void toggleAttach(col.id);
                    }}
                  >
                    {attachedIds().includes(col.id) ? "Attached to Agent" : "Attach to Agent"}
                  </Button>
                </Show>
              </div>
            )}
          </For>
          <NativeSelect
            aria-label="Select agent to attach collections"
            value={selectedAgentId()}
            onChange={(e) => setSelectedAgentId(e.currentTarget.value)}
            style={{ "font-size": "var(--spark-text-xs)", padding: "6px", "border-radius": "var(--spark-radius-sm)", background: "var(--popover, var(--background))", color: "var(--foreground, inherit)", border: "1px solid var(--border)", width: "100%" }}
          >
            <option value="">Attach collections to agent…</option>
            <For each={agentList()}>{(a) => <option value={a.id}>{a.name}</option>}</For>
          </NativeSelect>
        </div>

        <Show when={selectedId()} fallback={<div style={{ opacity: 0.7, flex: "3 1 300px", "min-width": 0 }}>Create or select a collection to add documents.</div>}>
          {(colId) => (
            <div style={{ flex: "3 1 300px", "min-width": 0, border: "1px solid var(--border)", "border-radius": "var(--spark-radius-md)", padding: "12px", display: "grid", gap: "10px" }}>
              <div style={{ display: "flex", "justify-content": "space-between", "align-items": "center", gap: "8px", "flex-wrap": "wrap" }}>
                <strong>Documents ({documents().length})</strong>
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  onClick={() =>
                    void window.openbot.sparkFeatures
                      .deleteCollection({ collectionId: colId() }, sid())
                      .then(() => {
                        setSelectedId(null);
                        setSearchHits(null);
                        void reloadCollections();
                      })
                      .catch((err) => setStatus(err instanceof Error ? err.message : "Failed to delete collection."))
                  }
                >
                  Delete Collection
                </Button>
              </div>
              <div style={{ display: "grid", gap: "6px" }}>
                <Input value={docTitle()} onInput={(e) => setDocTitle(e.currentTarget.value)} placeholder="Document title (e.g. API Auth Spec)" />
                <Textarea
                  value={docContent()}
                  onInput={(e) => setDocContent(e.currentTarget.value)}
                  placeholder="Paste markdown, runbook notes, or code snippets to chunk & index…"
                  rows={4}
                  style={{
                    width: "100%",
                    "border-radius": "var(--spark-radius-md)",
                    border: "1px solid rgba(255,255,255,0.14)",
                    background: "var(--spark-bg-canvas)",
                    color: "inherit",
                    padding: "8px",
                    "font-size": "var(--spark-text-xs)",
                  }}
                />
                <div>
                  <Button type="button" size="sm" onClick={() => void addDoc()}>
                    Add & Index Document
                  </Button>
                </div>
              </div>
              <For each={documents()}>
                {(doc) => (
                  <div style={{ display: "flex", "justify-content": "space-between", "align-items": "center", padding: "6px 8px", "border-radius": "var(--spark-radius-sm)", background: "var(--spark-bg-surface)" }}>
                    <div>
                      <span style={{ "font-weight": 500, "font-size": "var(--spark-text-sm)" }}>{doc.title}</span>{" "}
                      <span style={{ "font-size": "var(--spark-text-xs)", opacity: 0.65 }}>({doc.chunkCount} chunks · {doc.byteLength} B)</span>
                    </div>
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      onClick={() =>
                        void window.openbot.sparkFeatures
                          .removeDocument({ documentId: doc.id }, sid())
                          .then(() => window.openbot.sparkFeatures.listDocuments({ collectionId: colId() }, sid()))
                          .then(setDocuments)
                          .then(() => reloadCollections())
                          .catch((err) => setStatus(err instanceof Error ? err.message : "Failed to remove document."))
                      }
                    >
                      Remove
                    </Button>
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
