import { isArrayOf, isBoolean, isDynamicRecord, isNumber, isOneOf, isString } from "./runtime-values";

export const AGENT_ORIGINS = ["native", "external-connected", "imported-definition"] as const;
export type AgentOrigin = (typeof AGENT_ORIGINS)[number];

export const EXTERNAL_PROTOCOL_KINDS = ["ag-ui", "http-rest", "unsupported"] as const;
export type ExternalProtocolKind = (typeof EXTERNAL_PROTOCOL_KINDS)[number];

export const OPENBOT_CONNECTION_STATUSES = [
  "disconnected",
  "connecting",
  "connected",
  "auth-failed",
  "unreachable",
  "incompatible",
] as const;
export type OpenBotConnectionStatus = (typeof OPENBOT_CONNECTION_STATUSES)[number];

export const OPENBOT_AUTH_KINDS = ["bearer-token", "api-key", "none"] as const;
export type OpenBotAuthKind = (typeof OPENBOT_AUTH_KINDS)[number];

export const SPARK_EXTERNAL_PERMISSIONS = ["chat", "read-attachments", "stream-events"] as const;
export type SparkExternalPermission = (typeof SPARK_EXTERNAL_PERMISSIONS)[number];

export const DEFAULT_SPARK_EXTERNAL_PERMISSIONS: readonly SparkExternalPermission[] = ["chat", "stream-events"];

export const OPENBOT_IMPORT_MODES = ["external-connected", "imported-definition"] as const;
export type OpenBotImportMode = (typeof OPENBOT_IMPORT_MODES)[number];

export interface OpenBotConnectInput {
  serverUrl: string;
  authKind: OpenBotAuthKind;
  secret?: string | undefined;
  preferredProtocol?: "ag-ui" | "auto" | undefined;
}

export interface OpenBotRemoteAgent {
  remoteId: string;
  name: string;
  description?: string | undefined;
  protocol: ExternalProtocolKind;
  compatible: boolean;
  incompatibilityReason?: string | undefined;
  requestedCapabilities: string[];
  requestedPermissions: string[];
}

export interface ImportedOpenBotAgentRef {
  localAgentId: string;
  sourceServerUrl: string;
  remoteAgentId: string;
  name: string;
  description?: string | undefined;
  origin: OpenBotImportMode;
  protocol: ExternalProtocolKind;
  grantedPermissions: SparkExternalPermission[];
  requestedCapabilities: string[];
  importedAt: number;
  enabled: boolean;
}

export interface OpenBotIntegrationState {
  status: OpenBotConnectionStatus;
  serverUrl: string | null;
  authKind: OpenBotAuthKind;
  hasStoredSecret: boolean;
  protocol: ExternalProtocolKind | null;
  autoConnect: false;
  allowToolExposure: false;
  lastError: string | null;
  lastConnectedAt: number | null;
  importedAgents: ImportedOpenBotAgentRef[];
}

export interface OpenBotImportAgentsInput {
  agentIds: string[];
  mode: OpenBotImportMode;
  confirmed: boolean;
  permissions: SparkExternalPermission[];
}

export interface OpenBotUpdateAgentPermissionsInput {
  localAgentId: string;
  enabled?: boolean | undefined;
  permissions?: SparkExternalPermission[] | undefined;
}

export interface OpenBotSendMessageInput {
  localAgentId: string;
  threadId?: string | undefined;
  message: string;
}

export interface OpenBotSendMessageResult {
  reply: string;
  protocol: ExternalProtocolKind;
  runId?: string | undefined;
}

export function isAgentOrigin(value: unknown): value is AgentOrigin {
  return isOneOf(AGENT_ORIGINS, value);
}

export function isExternalProtocolKind(value: unknown): value is ExternalProtocolKind {
  return isOneOf(EXTERNAL_PROTOCOL_KINDS, value);
}

export function isOpenBotConnectionStatus(value: unknown): value is OpenBotConnectionStatus {
  return isOneOf(OPENBOT_CONNECTION_STATUSES, value);
}

export function isOpenBotAuthKind(value: unknown): value is OpenBotAuthKind {
  return isOneOf(OPENBOT_AUTH_KINDS, value);
}

export function isSparkExternalPermission(value: unknown): value is SparkExternalPermission {
  return isOneOf(SPARK_EXTERNAL_PERMISSIONS, value);
}

export function isOpenBotImportMode(value: unknown): value is OpenBotImportMode {
  return isOneOf(OPENBOT_IMPORT_MODES, value);
}

export function isOpenBotConnectInput(value: unknown): value is OpenBotConnectInput {
  if (!isDynamicRecord(value)) return false;
  if (!isString(value.serverUrl) || !isOpenBotAuthKind(value.authKind)) return false;
  if (value.secret !== undefined && !isString(value.secret)) return false;
  if (value.preferredProtocol !== undefined && value.preferredProtocol !== "ag-ui" && value.preferredProtocol !== "auto")
    return false;
  return true;
}

export function isOpenBotRemoteAgent(value: unknown): value is OpenBotRemoteAgent {
  if (!isDynamicRecord(value)) return false;
  if (!isString(value.remoteId) || !isString(value.name)) return false;
  if (value.description !== undefined && !isString(value.description)) return false;
  if (!isExternalProtocolKind(value.protocol) || !isBoolean(value.compatible)) return false;
  if (value.incompatibilityReason !== undefined && !isString(value.incompatibilityReason)) return false;
  return isArrayOf(value.requestedCapabilities, isString) && isArrayOf(value.requestedPermissions, isString);
}

export function isImportedOpenBotAgentRef(value: unknown): value is ImportedOpenBotAgentRef {
  if (!isDynamicRecord(value)) return false;
  if (!isString(value.localAgentId) || !isString(value.sourceServerUrl) || !isString(value.remoteAgentId))
    return false;
  if (!isString(value.name)) return false;
  if (value.description !== undefined && !isString(value.description)) return false;
  if (!isOpenBotImportMode(value.origin) || !isExternalProtocolKind(value.protocol)) return false;
  if (!isArrayOf(value.grantedPermissions, isSparkExternalPermission)) return false;
  if (!isArrayOf(value.requestedCapabilities, isString)) return false;
  return isNumber(value.importedAt) && isBoolean(value.enabled);
}

export function isOpenBotIntegrationState(value: unknown): value is OpenBotIntegrationState {
  if (!isDynamicRecord(value)) return false;
  if (!isOpenBotConnectionStatus(value.status)) return false;
  if (value.serverUrl !== null && !isString(value.serverUrl)) return false;
  if (!isOpenBotAuthKind(value.authKind) || !isBoolean(value.hasStoredSecret)) return false;
  if (value.protocol !== null && !isExternalProtocolKind(value.protocol)) return false;
  if (value.autoConnect !== false || value.allowToolExposure !== false) return false;
  if (value.lastError !== null && !isString(value.lastError)) return false;
  if (value.lastConnectedAt !== null && !isNumber(value.lastConnectedAt)) return false;
  return isArrayOf(value.importedAgents, isImportedOpenBotAgentRef);
}

export function isOpenBotImportAgentsInput(value: unknown): value is OpenBotImportAgentsInput {
  if (!isDynamicRecord(value)) return false;
  return (
    isArrayOf(value.agentIds, isString) &&
    isOpenBotImportMode(value.mode) &&
    isBoolean(value.confirmed) &&
    isArrayOf(value.permissions, isSparkExternalPermission)
  );
}

export function isOpenBotUpdateAgentPermissionsInput(value: unknown): value is OpenBotUpdateAgentPermissionsInput {
  if (!isDynamicRecord(value)) return false;
  if (!isString(value.localAgentId)) return false;
  if (value.enabled !== undefined && !isBoolean(value.enabled)) return false;
  if (value.permissions !== undefined && !isArrayOf(value.permissions, isSparkExternalPermission)) return false;
  return true;
}

export function isOpenBotSendMessageInput(value: unknown): value is OpenBotSendMessageInput {
  if (!isDynamicRecord(value)) return false;
  if (!isString(value.localAgentId) || !isString(value.message)) return false;
  return value.threadId === undefined || isString(value.threadId);
}

export function isOpenBotSendMessageResult(value: unknown): value is OpenBotSendMessageResult {
  if (!isDynamicRecord(value)) return false;
  if (!isString(value.reply) || !isExternalProtocolKind(value.protocol)) return false;
  return value.runId === undefined || isString(value.runId);
}
