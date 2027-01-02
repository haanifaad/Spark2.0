import type { BossBotStatus } from "@spark/contracts/ipc-boss-bot";
import { Show } from "solid-js";
import { BossBotAvatar } from "./BossBotAvatar";
import "./boss-bot.css";

export interface BossBotSidebarCardProps {
  projectName: string;
  status: BossBotStatus;
  pendingApprovals?: number;
  selected: boolean;
  onSelect: () => void;
}

function statusMeta(status: BossBotStatus): { label: string; color: string; showDot: boolean } {
  switch (status) {
    case "orchestrating":
    case "planning":
      return {
        label: status === "planning" ? "Planning" : "Running",
        color: "#7cc0ff",
        showDot: true,
      };
    case "paused":
      return { label: "Paused", color: "#ffc26e", showDot: true };
    case "waiting_approval":
      return { label: "Approval", color: "#ffc26e", showDot: true };
    case "failed":
      return { label: "Error", color: "#ff8c93", showDot: true };
    default:
      return { label: "", color: "#31cf76", showDot: false };
  }
}

/** Calm Codex-style sidebar row for a project's Boss Bot. */
export function BossBotSidebarCard(props: BossBotSidebarCardProps) {
  const meta = () => statusMeta(props.status);

  return (
    <button
      type="button"
      onClick={props.onSelect}
      data-selected={props.selected ? "true" : undefined}
      title={`Open Boss Bot for ${props.projectName}`}
      class="bb-sidebar-row"
    >
      <BossBotAvatar size={20} />
      <span class="bb-sidebar-row-label">Boss Bot</span>
      <Show when={meta().showDot}>
        <span
          class="bb-sidebar-row-dot"
          style={{ background: meta().color }}
          title={meta().label}
        />
      </Show>
      <Show when={(props.pendingApprovals ?? 0) > 0}>
        <span class="bb-sidebar-row-count">{props.pendingApprovals}</span>
      </Show>
    </button>
  );
}
