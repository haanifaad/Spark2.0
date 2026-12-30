import type { BossBotStatus } from "@spark/contracts/ipc-boss-bot";
import { BossBotAvatar } from "./BossBotAvatar";

export interface BossBotSidebarCardProps {
  projectName: string;
  status: BossBotStatus;
  pendingApprovals?: number;
  selected: boolean;
  onSelect: () => void;
}

function statusMeta(status: BossBotStatus): { label: string; dotClass: string } {
  switch (status) {
    case "orchestrating":
    case "planning":
      return { label: status === "planning" ? "Planning" : "Orchestrating", dotClass: "bg-purple-400" };
    case "paused":
      return { label: "Paused", dotClass: "bg-amber-400" };
    case "waiting_approval":
      return { label: "Needs Approval", dotClass: "bg-amber-300" };
    case "failed":
      return { label: "Attention", dotClass: "bg-red-400" };
    default:
      return { label: "Online", dotClass: "bg-emerald-400" };
  }
}

/** Pinned sidebar card for the Project-only singleton Boss Bot. */
export function BossBotSidebarCard(props: BossBotSidebarCardProps) {
  const meta = () => statusMeta(props.status);

  return (
    <div class="px-1.5 pt-1.5 pb-1">
      <button
        type="button"
        onClick={props.onSelect}
        title={`Open Boss Bot for project "${props.projectName}"`}
        class={[
          "group relative flex w-full items-center gap-2.5 overflow-hidden rounded-xl border px-2.5 py-2 text-left transition-all",
          props.selected
            ? "border-purple-400/80 bg-gradient-to-r from-purple-950/95 via-[#1c1033] to-[#130d24] shadow-[0_0_20px_rgba(168,85,247,0.38)]"
            : "border-purple-500/45 bg-gradient-to-r from-purple-950/75 via-[#18102b] to-[#120d1f] shadow-[0_0_12px_rgba(139,92,246,0.2)] hover:border-purple-400/75",
        ].join(" ")}
      >
        <div
          class="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-purple-300/70 to-transparent"
          aria-hidden="true"
        />
        <BossBotAvatar size={38} glow={props.selected} />
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-1.5">
            <span class="truncate text-[13px] font-semibold text-white">Boss Bot</span>
            <span class="inline-flex shrink-0 items-center rounded-full bg-purple-500/30 px-1.5 py-0.5 text-[9.5px] font-semibold text-purple-100 ring-1 ring-purple-300/40">
              ★ Master
            </span>
          </div>
          <div class="mt-0.5 truncate text-[10.5px] text-purple-200/80">
            Manage • Plan • Orchestrate
          </div>
          <div class="mt-0.5 flex items-center gap-1.5 text-[10.5px] font-medium text-emerald-300">
            <span class={`inline-block h-1.5 w-1.5 rounded-full ${meta().dotClass}`} />
            <span class="text-white/85">{meta().label}</span>
            {(props.pendingApprovals ?? 0) > 0 ? (
              <span class="ml-auto rounded-full bg-amber-500/25 px-1.5 text-[9.5px] font-semibold text-amber-200">
                {props.pendingApprovals}
              </span>
            ) : null}
          </div>
        </div>
        <span class="shrink-0 text-[13px] text-purple-200/70 transition-transform group-hover:translate-x-0.5">
          ›
        </span>
      </button>
    </div>
  );
}
