import type {
  ProjectExecutionMode,
  ProjectGuardrailPreset,
  ProjectSummary,
  ProjectTurboGrant,
  VoiceProjectIntent,
} from "@spark/contracts/ipc-projects";
import { createEffect, createSignal, Show } from "solid-js";
import { LocalPermissionsPicker } from "./LocalPermissionsPicker";

export interface ProjectContextBarProps {
  project: ProjectSummary;
  turboGrant: ProjectTurboGrant | null;
  draft: string;
  onDraftChange: (value: string) => void;
  onChangeMode: (mode: ProjectExecutionMode) => void;
  onChangePreset: (preset: ProjectGuardrailPreset) => void;
  onGrantTemporaryTurbo: (minutes: number) => void;
  onRevokeTurbo: () => void;
  onSubmitIntent: (text: string, intent: VoiceProjectIntent) => void;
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
    if (!text) return;
    const intent = await window.openbot.projects.parseVoiceIntent({ text }).catch(() => null);
    if (intent && intent.action !== "unknown") {
      props.onSubmitIntent(text, intent);
    } else {
      props.onStartAgentChat();
    }
  };

  return (
    <div ref={menuContainerRef} class="relative border-t border-white/10 bg-[#0d0f13]/95 px-4 pb-3 pt-2 backdrop-blur">
      {/* Floating Local Permissions popover */}
      <Show when={permMenuOpen()}>
        <div class="absolute bottom-full right-4 z-40 mb-2 w-[360px] shadow-2xl">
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

      {/* Context pills row matching Antigravity bottom bar */}
      <div class="mb-2 flex flex-wrap items-center gap-2 text-[12px] text-[#cbd5e1]">
        <span class="inline-flex items-center gap-1.5 rounded-full bg-white/6 px-2.5 py-1">
          <span>This computer</span>
        </span>
        <span
          class="inline-flex items-center gap-1.5 rounded-full bg-white/6 px-2.5 py-1 font-medium text-white"
          title={props.project.primaryFolderPath ?? props.project.name}
        >
          <span>{props.project.name}</span>
        </span>
        <button
          type="button"
          onClick={() => props.onChangeMode(props.project.defaultMode === "local" ? "worktree" : "local")}
          class="inline-flex items-center gap-1.5 rounded-full bg-white/6 px-2.5 py-1 transition-colors hover:bg-white/12"
          title="Click to toggle between Local Checkout and New Worktree mode"
        >
          <span>{props.project.defaultMode === "worktree" ? "Worktree" : "Local Checkout"}</span>
          <span class="opacity-60">▾</span>
        </button>

        <div class="flex-1" />

        <button
          type="button"
          onClick={() => setPermMenuOpen((open) => !open)}
          class={[
            "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-medium transition-colors",
            props.turboGrant?.active
              ? "bg-amber-500/20 text-amber-200"
              : props.project.guardrailPreset === "full-power"
                ? "bg-red-500/15 text-red-200"
                : "bg-white/8 text-white hover:bg-white/14",
          ].join(" ")}
        >
          <span>{presetLabel(props.project.guardrailPreset)}</span>
          <Show when={props.turboGrant?.active}>
            <span class="text-[10.5px] opacity-90">
              ({Math.ceil((props.turboGrant?.remainingSeconds ?? 0) / 60)}m)
            </span>
          </Show>
          <span class="opacity-60">▾</span>
        </button>
      </div>

      {/* Composer / Voice-to-Project input */}
      <div class="flex items-center gap-2 rounded-xl border border-white/10 bg-[#17191e] px-3 py-2 focus-within:border-[#2563eb]">
        <input
          type="text"
          value={props.draft}
          onInput={(e) => props.onDraftChange(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void handleSubmit();
          }}
          placeholder="Ask anything about this project, or try: 'run x-ray', 'verify', 'create worktree', 'switch to request review'..."
          class="min-w-0 flex-1 bg-transparent text-[13px] text-white outline-none placeholder:text-[#6b7280]"
        />
        <button
          type="button"
          onClick={() => void handleSubmit()}
          class="rounded-lg bg-[#2563eb] px-3 py-1.5 text-[12px] font-medium text-white transition-colors hover:bg-[#1d4ed8]"
        >
          Run
        </button>
        <button
          type="button"
          onClick={props.onStartAgentChat}
          class="rounded-lg bg-white/10 px-3 py-1.5 text-[12px] font-medium text-[#e5e7eb] transition-colors hover:bg-white/16"
        >
          New Chat
        </button>
      </div>
    </div>
  );
}
