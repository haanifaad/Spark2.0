import {
  type AgentApproval,
  type ApprovalAutomationPreference,
  DEFAULT_TOOL_PERMISSION_POLICY,
  type ToolPermissionCategory,
  type ToolPermissionPolicy,
  type ToolPermissionTier,
} from "@spark/contracts/ipc";
import { Effect } from "effect";

export interface ApprovalAutomationPolicy {
  autoApproves(agentId: string): boolean;
  toolTier?(agentId: string, category: ToolPermissionCategory): ToolPermissionTier;
  toolPolicy?(agentId: string): ToolPermissionPolicy;
  set(input: {
    agentId: string;
    autoApprove?: boolean;
    toolPermissions?: Partial<ToolPermissionPolicy>;
  }): Effect.Effect<ApprovalAutomationPreference, { readonly cause: unknown }>;
}

export function approvalToolTier(
  policy: ApprovalAutomationPolicy,
  agentId: string,
  category: ToolPermissionCategory,
): ToolPermissionTier {
  if (policy.toolTier) return policy.toolTier(agentId, category);
  return policy.autoApproves(agentId) ? "auto" : "always-ask";
}

export function approvalToolPolicy(policy: ApprovalAutomationPolicy, agentId: string): ToolPermissionPolicy {
  if (policy.toolPolicy) return policy.toolPolicy(agentId);
  return defaultToolPolicyForAutoApprove(policy.autoApproves(agentId));
}

export const NO_APPROVAL_AUTOMATION: ApprovalAutomationPolicy = {
  autoApproves: () => false,
  toolTier: () => "always-ask",
  toolPolicy: () => ({
    shell: "always-ask",
    fileWriteOutsideWorkspace: "always-ask",
    network: "always-ask",
    browser: "always-ask",
  }),
  set: () => Effect.succeed({ defaultAutoApprove: false, autoApproveOverrides: {} }),
};

export function shouldAutoApprove(policy: ApprovalAutomationPolicy, approval: Pick<AgentApproval, "agentId">): boolean {
  return policy.autoApproves(approval.agentId);
}

export function defaultToolPolicyForAutoApprove(autoApprove: boolean): ToolPermissionPolicy {
  if (autoApprove) return { ...DEFAULT_TOOL_PERMISSION_POLICY };
  return {
    shell: "always-ask",
    fileWriteOutsideWorkspace: "always-ask",
    network: "always-ask",
    browser: "always-ask",
  };
}
