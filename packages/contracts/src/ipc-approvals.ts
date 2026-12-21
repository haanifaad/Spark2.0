import { INPUT_LIMITS } from "./input-limits";
import { isBoundedString, isIdentifier, isNullableBoundedString, isRequestId } from "./ipc-bounded-values";
import { type BrowserSecretRequest, isBrowserSecretRequest } from "./ipc-browser-secret";
import { isBoolean, isDynamicRecord, isOneOf } from "./runtime-values";

export type AgentApprovalKind = "command" | "file-change" | "permissions";

export const TOOL_PERMISSION_CATEGORIES = [
  "shell",
  "fileWriteOutsideWorkspace",
  "network",
  "browser",
] as const;
export type ToolPermissionCategory = (typeof TOOL_PERMISSION_CATEGORIES)[number];

export const TOOL_PERMISSION_TIERS = ["auto", "ask-once", "always-ask", "deny"] as const;
export type ToolPermissionTier = (typeof TOOL_PERMISSION_TIERS)[number];

export type ToolPermissionPolicy = Record<ToolPermissionCategory, ToolPermissionTier>;

export const DEFAULT_TOOL_PERMISSION_POLICY: ToolPermissionPolicy = {
  shell: "auto",
  fileWriteOutsideWorkspace: "auto",
  network: "auto",
  browser: "auto",
};

export function isToolPermissionCategory(value: unknown): value is ToolPermissionCategory {
  return isOneOf(TOOL_PERMISSION_CATEGORIES, value);
}

export function isToolPermissionTier(value: unknown): value is ToolPermissionTier {
  return isOneOf(TOOL_PERMISSION_TIERS, value);
}

export function isToolPermissionPolicy(value: unknown): value is ToolPermissionPolicy {
  if (!isDynamicRecord(value)) return false;
  return TOOL_PERMISSION_CATEGORIES.every((category) => isToolPermissionTier(value[category]));
}

export function isPartialToolPermissionPolicy(value: unknown): value is Partial<ToolPermissionPolicy> {
  if (!isDynamicRecord(value)) return false;
  const entries = Object.entries(value);
  return entries.every(([category, tier]) => isToolPermissionCategory(category) && isToolPermissionTier(tier));
}

export interface AgentApprovalPermissions {
  fileSystem: {
    read: string[];
    write: string[];
  };
  network: boolean;
}

function isAgentApprovalPermissions(value: unknown): value is AgentApprovalPermissions {
  return (
    isDynamicRecord(value) &&
    isDynamicRecord(value.fileSystem) &&
    isPathList(value.fileSystem.read) &&
    isPathList(value.fileSystem.write) &&
    isBoolean(value.network)
  );
}

function isPathList(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length <= INPUT_LIMITS.agents &&
    value.every((path) => isBoundedString(path, INPUT_LIMITS.path))
  );
}

export interface AgentApproval {
  requestId: string | number;
  agentId: string;
  threadId: string;
  turnId: string;
  kind: AgentApprovalKind;
  command: string | null;
  cwd: string | null;
  reason: string | null;
  grantRoot: string | null;
  permissions: AgentApprovalPermissions | null;
  toolCategory?: ToolPermissionCategory | null;
}

export function isAgentApproval(value: unknown): value is AgentApproval {
  if (!isDynamicRecord(value)) return false;
  return (
    isRequestId(value.requestId) &&
    isIdentifier(value.agentId) &&
    isIdentifier(value.threadId) &&
    isIdentifier(value.turnId) &&
    isOneOf(["command", "file-change", "permissions"] as const, value.kind) &&
    isNullableBoundedString(value.command, INPUT_LIMITS.messageText) &&
    isNullableBoundedString(value.cwd, INPUT_LIMITS.path) &&
    isNullableBoundedString(value.reason, INPUT_LIMITS.messageText) &&
    isNullableBoundedString(value.grantRoot, INPUT_LIMITS.path) &&
    (value.permissions === null || isAgentApprovalPermissions(value.permissions)) &&
    (value.toolCategory === undefined || value.toolCategory === null || isToolPermissionCategory(value.toolCategory))
  );
}

export interface ReadPendingApprovalInput {
  agentId: string;
  requestId: string | number;
}

export interface RespondToApprovalInput {
  requestId: string | number;
  decision: "accept" | "decline";
  scope?: "request";
}

export interface ApprovalAutomationPreference {
  defaultAutoApprove: boolean;
  autoApproveOverrides: Record<string, boolean>;
  toolPermissionOverrides?: Record<string, Partial<ToolPermissionPolicy>>;
}

export const DEFAULT_APPROVAL_AUTOMATION_PREFERENCE: ApprovalAutomationPreference = {
  defaultAutoApprove: true,
  autoApproveOverrides: {},
};

export function isApprovalAutomationPreference(value: unknown): value is ApprovalAutomationPreference {
  if (!isDynamicRecord(value) || !isBoolean(value.defaultAutoApprove)) return false;
  if (!isDynamicRecord(value.autoApproveOverrides)) return false;
  const entries = Object.entries(value.autoApproveOverrides);
  if (entries.length > INPUT_LIMITS.hostAgents || !entries.every(([id, enabled]) => isIdentifier(id) && isBoolean(enabled)))
    return false;
  if (value.toolPermissionOverrides !== undefined) {
    if (!isDynamicRecord(value.toolPermissionOverrides)) return false;
    const toolEntries = Object.entries(value.toolPermissionOverrides);
    if (
      toolEntries.length > INPUT_LIMITS.hostAgents ||
      !toolEntries.every(([id, policy]) => isIdentifier(id) && isPartialToolPermissionPolicy(policy))
    )
      return false;
  }
  return true;
}

export function agentAutoApprovalEnabled(preference: ApprovalAutomationPreference, agentId: string): boolean {
  if (!Object.hasOwn(preference.autoApproveOverrides, agentId)) return preference.defaultAutoApprove;
  return preference.autoApproveOverrides[agentId] === true;
}

export function agentToolPermissionTier(
  preference: ApprovalAutomationPreference,
  agentId: string,
  category: ToolPermissionCategory,
): ToolPermissionTier {
  const override = preference.toolPermissionOverrides?.[agentId]?.[category];
  if (override !== undefined) return override;
  return agentAutoApprovalEnabled(preference, agentId) ? "auto" : "always-ask";
}

export function agentToolPermissionPolicy(
  preference: ApprovalAutomationPreference,
  agentId: string,
): ToolPermissionPolicy {
  return {
    shell: agentToolPermissionTier(preference, agentId, "shell"),
    fileWriteOutsideWorkspace: agentToolPermissionTier(preference, agentId, "fileWriteOutsideWorkspace"),
    network: agentToolPermissionTier(preference, agentId, "network"),
    browser: agentToolPermissionTier(preference, agentId, "browser"),
  };
}

export function hasRestrictedToolPermissions(policy: ToolPermissionPolicy): boolean {
  return TOOL_PERMISSION_CATEGORIES.some((category) => policy[category] !== "auto");
}

export const BROWSER_TAKEOVER_REASONS = ["sign-in-blocked"] as const;
export type BrowserTakeoverReason = (typeof BROWSER_TAKEOVER_REASONS)[number];

export const BROWSER_VAULT_SKIP_REASONS = [
  "agent-script",
  "field-kind",
  "login-choice",
  "no-secret",
  "vault-unreadable",
] as const;
export type BrowserVaultSkipReason = (typeof BROWSER_VAULT_SKIP_REASONS)[number];

export interface BrowserTakeoverRequest {
  requestId: string | number;
  agentId: string;
  threadId: string;
  turnId: string;
  tabId: string;
  secret?: BrowserSecretRequest;
  reason?: BrowserTakeoverReason;
  vaultSkip?: BrowserVaultSkipReason;
}

export function isBrowserTakeoverRequest(value: unknown): value is BrowserTakeoverRequest {
  return (
    isDynamicRecord(value) &&
    isRequestId(value.requestId) &&
    isIdentifier(value.agentId) &&
    isIdentifier(value.threadId) &&
    isIdentifier(value.turnId) &&
    isIdentifier(value.tabId) &&
    (value.secret === undefined || isBrowserSecretRequest(value.secret)) &&
    (value.reason === undefined || isOneOf(BROWSER_TAKEOVER_REASONS, value.reason)) &&
    (value.vaultSkip === undefined || isOneOf(BROWSER_VAULT_SKIP_REASONS, value.vaultSkip))
  );
}

export interface RespondToBrowserTakeoverInput {
  requestId: string | number;
  decision: "complete" | "cancel";
}
