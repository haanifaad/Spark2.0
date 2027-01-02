import type {
  ProjectExecutionMode,
  ProjectGuardrailPreset,
  ProjectSummary,
  ProjectTurboGrant,
  VoiceProjectIntent,
} from "@spark/contracts/ipc-projects";
import { createEffect, createSignal, Show } from "solid-js";
import { LocalPermissionsPicker } from "./LocalPermissionsPicker";
import "./projects.css";

export interface ProjectContextBarProps {
  project: ProjectSummary;
  serverId?: string;
  dockInset?: boolean;
  turboGrant: ProjectTurboGrant | null;
  draft: string;
  onDraftChange: (value: string) => void;
  onChangeMode: (mode: ProjectExecutionMode) => void;
  onChangePreset: (preset: ProjectGuardrailPreset) => void;
  onGrantTemporaryTurbo: (minutes: number) => void;
  onRevokeTurbo: () => void;
  onSubmitIntent: (text: string, intent: VoiceProjectIntent) => void;
  onAskBossBot?: (text: string) => Promise<void> | void;
  onStartAgentChat: () => void;
}

function presetLabel(preset: ProjectGuardrailPreset): string {
  if (preset === "full-power") return "Turbo";
  if (preset === "inherit") return "Auto";
  if (preset === "read-only") return "Read-Only";
  return "Request Review";
}

export function ProjectContextBar(props: ProjectContextBarProps) {
  const [permMenuOpen, setPermMenuOpen] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  let menuContainerRef: HTMLDivElement | undefined;

  createEffect(
    () => permMenuOpen(),
    (open) => {
      if (!open) return;
      const handlePointerDown = (event: MouseEvent) => {
        if (menuContainerRef && event.target instanceof Node && !menuContainerRef.contains(event.target)) {
          setPermMenuOpen(false);
        }
      };
      const handleKeyDown = (event: KeyboardEvent) => {
        if (event.key === "Escape") setPermMenuOpen(false);
      };
      window.addEventListener("mousedown", handlePointerDown);
      window.addEventListener("keydown", handleKeyDown);
      return () => {
        window.removeEventListener("mousedown", handlePointerDown);
        window.removeEventListener("keydown", handleKeyDown);
      };
    },
  );

  const handleSubmit = async () => {
    const text = props.draft.trim();
    if (!text || busy()) return;
    setBusy(true);
    try {
      const intent = await window.openbot.projects.parseVoiceIntent({ text }).catch(() => null);
      if (intent && intent.action !== "unknown") {
        props.onSubmitIntent(text, intent);
      } else if (props.onAskBossBot) {
        await props.onAskBossBot(text);
      } else {
        props.onStartAgentChat();
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      ref={menuContainerRef}
      class="proj-context-bar"
      style={{ "padding-right": props.dockInset ? "76px" : "24px" }}
    >
      <div class="proj-inner relative">
        <Show when={permMenuOpen()}>
          <div
            class="absolute bottom-full right-0 z-40 mb-2 w-[340px]"
            style={{ "box-shadow": "0 20px 48px rgba(0,0,0,0.55)" }}
          >
            <LocalPermissionsPicker
              value={props.project.guardrailPreset}
              onChange={(preset) => {
                props.onChangePreset(preset);
                setPermMenuOpen(false);
              }}
              turboGrant={props.turboGrant}
              onGrantTemporaryTurbo={(mins) => {
                props.onGrantTemporaryTurbo(mins);
                setPermMenuOpen(false);
              }}
              onRevokeTurbo={() => {
                props.onRevokeTurbo();
                setPermMenuOpen(false);
              }}
              compact
            />
          </div>
        </Show>

        {/* Clean single pill composer matching mimic */}
        <div class="proj-composer">
          <input
            type="text"
            value={props.draft}
            onInput={(e) => props.onDraftChange(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void handleSubmit();
            }}
            placeholder={`Ask Boss Bot about ${props.project.name}…`}
            class="proj-composer-input"
          />
          <button
            type="button"
            disabled={busy() || !props.draft.trim()}
            onClick={() => void handleSubmit()}
            aria-label="Send to Boss Bot"
            title="Send to Boss Bot"
            class="proj-send-btn"
          >
            <Show when={!busy()} fallback={<span class="text-[11px] font-semibold">…</span>}>
              <svg
                viewBox="0 0 16 16"
                width="16"
                height="16"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                aria-hidden="true"
              >
                <path d="M8 12.5V3.5M4 7.5l4-4 4 4" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
            </Show>
          </button>
        </div>

        {/* Quiet inline context row under composer (Codex-style) */}
        <div
          class="mt-2 flex flex-wrap items-center gap-3 px-2 text-[12px]"
          style={{ color: "var(--spark-text-muted)" }}
        >
          <button
            type="button"
            onClick={() => props.onChangeMode(props.project.defaultMode === "local" ? "worktree" : "local")}
            class="cursor-pointer border-0 bg-transparent p-0 font-inherit text-[12px] transition-colors hover:text-white"
            style={{ color: "var(--spark-text-muted)" }}
            title="Toggle between Local Checkout and Worktree mode"
          >
            {props.project.defaultMode === "worktree" ? "Worktree" : "Local"} ▾
          </button>
          <span style={{ opacity: 0.35 }}>·</span>
          <button
            type="button"
            onClick={() => setPermMenuOpen((open) => !open)}
            class="cursor-pointer border-0 bg-transparent p-0 font-inherit text-[12px] transition-colors hover:text-white"
            style={{
              color: props.turboGrant?.active
                ? "var(--spark-warning-text)"
                : props.project.guardrailPreset === "full-power"
                  ? "var(--spark-danger-text)"
                  : "var(--spark-text-muted)",
            }}
          >
            {presetLabel(props.project.guardrailPreset)}
            <Show when={props.turboGrant?.active}>
              <span> ({Math.ceil((props.turboGrant?.remainingSeconds ?? 0) / 60)}m)</span>
            </Show>{" "}
            ▾
          </button>
        </div>
      </div>
    </div>
  );
}
