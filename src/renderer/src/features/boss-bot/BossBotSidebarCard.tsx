import type { BossBotStatus } from "@spark/contracts/ipc-boss-bot";
import { BossBotAvatar } from "./BossBotAvatar";
import "./boss-bot.css";

export interface BossBotSidebarCardProps {
  projectName: string;
  status: BossBotStatus;
  pendingApprovals?: number;
  selected: boolean;
  onSelect: () => void;
}

function statusMeta(status: BossBotStatus): { label: string; colorClass: string; pulse: boolean } {
  switch (status) {
    case "orchestrating":
    case "planning":
      return {
        label: status === "planning" ? "Planning…" : "Orchestrating",
        colorClass: "text-purple-300",
        pulse: true,
      };
    case "paused":
      return { label: "Paused", colorClass: "text-amber-300", pulse: false };
    case "waiting_approval":
      return { label: "Approval Needed", colorClass: "text-amber-300", pulse: true };
    case "failed":
      return { label: "Needs Attention", colorClass: "text-rose-300", pulse: true };
    default:
      return { label: "Online", colorClass: "text-emerald-400", pulse: false };
  }
}

/** Pinned sidebar card for the Project-only singleton Boss Bot. */
export function BossBotSidebarCard(props: BossBotSidebarCardProps) {
  const meta = () => statusMeta(props.status);

  return (
    <div class="px-2 pt-1 pb-1.5">
      <button
        type="button"
        onClick={props.onSelect}
        data-selected={props.selected ? "true" : undefined}
        title={`Open Boss Bot for project "${props.projectName}"`}
        class="bb-sidebar-card group flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-400/70"
      >
        <div
          class="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-purple-200/75 to-transparent"
          aria-hidden="true"
        />
        <BossBotAvatar size={36} glow={props.selected} />
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-1.5">
            <span class="truncate text-[12.5px] font-semibold leading-tight text-white">Boss Bot</span>
            <span class="inline-flex shrink-0 items-center rounded-full bg-purple-400/25 px-1.5 py-[1px] text-[9px] font-semibold tracking-wide text-purple-100 ring-1 ring-purple-300/35">
              ★ Master
            </span>
          </div>
          <div class="mt-0.5 truncate text-[10px] tracking-tight text-purple-200/75">
            Manage • Plan • Orchestrate
          </div>
          <div class="mt-0.5 flex items-center gap-1.5 text-[10px] font-medium">
            <span
              class={[
                "inline-block h-1.5 w-1.5 rounded-full bg-current",
                meta().colorClass,
                meta().pulse ? "bb-pulse-dot" : "",
              ].join(" ")}
            />
            <span class="text-white/85">{meta().label}</span>
            {(props.pendingApprovals ?? 0) > 0 ? (
              <span class="ml-auto rounded-full bg-amber-400/25 px-1.5 py-[1px] text-[9px] font-semibold text-amber-200 ring-1 ring-amber-300/30">
                {props.pendingApprovals}
              </span>
            ) : null}
          </div>
        </div>
        <svg
          viewBox="0 0 16 16"
          class="h-3.5 w-3.5 shrink-0 text-purple-200/65 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-white"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          aria-hidden="true"
        >
          <path d="M6 3.5L10.5 8 6 12.5" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </button>
    </div>
  );
}
