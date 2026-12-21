import type { AgentApproval, ToolPermissionCategory } from "@spark/contracts/ipc";
import { Button } from "@spark/ui";
import { createSignal, Show } from "solid-js";

const CATEGORY_LABELS: Record<ToolPermissionCategory, string> = {
  shell: "Shell command",
  fileWriteOutsideWorkspace: "File write outside workspace",
  network: "Network call",
  browser: "Browser action",
};

export function approvalCategoryLabel(category: ToolPermissionCategory | null | undefined): string | null {
  return category ? CATEGORY_LABELS[category] : null;
}

export function approvalToastId(agentId: string, requestId: string | number): string {
  return `approval-toast:${agentId}:${String(requestId)}`;
}

export interface ApprovalToastProps {
  approval: AgentApproval;
  agentName?: string | undefined;
  onApprove: () => Promise<boolean>;
  onDeny: () => Promise<boolean>;
}

export function ApprovalToast(props: ApprovalToastProps) {
  const [submitting, setSubmitting] = createSignal(false);
  const categoryLabel = () => approvalCategoryLabel(props.approval.toolCategory);
  const detail = () =>
    props.approval.command ?? props.approval.grantRoot ?? props.approval.reason ?? "Action requires approval";

  const answer = async (decision: "accept" | "decline") => {
    if (submitting()) return;
    setSubmitting(true);
    try {
      const ok = await (decision === "accept" ? props.onApprove() : props.onDeny());
      if (!ok) setSubmitting(false);
    } catch {
      setSubmitting(false);
    }
  };

  return (
    <div class="approval-toast" role="alertdialog" aria-label="Action approval required">
      <div class="approval-toast-header">
        <span class="approval-toast-title">{props.agentName ?? "Agent"}</span>
        <Show when={categoryLabel()}>
          {(label) => <span class="approval-toast-badge">{label()}</span>}
        </Show>
      </div>
      <div class="approval-toast-detail" title={detail()}>
        {detail()}
      </div>
      <div class="approval-toast-actions">
        <Button type="button" variant="secondary" size="sm" disabled={submitting()} onClick={() => void answer("decline")}>
          Deny
        </Button>
        <Button type="button" variant="default" size="sm" disabled={submitting()} onClick={() => void answer("accept")}>
          Approve
        </Button>
      </div>
    </div>
  );
}
