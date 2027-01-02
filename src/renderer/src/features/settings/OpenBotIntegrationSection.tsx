import {
  DEFAULT_SPARK_EXTERNAL_PERMISSIONS,
  type OpenBotAuthKind,
  type OpenBotImportMode,
  SPARK_EXTERNAL_PERMISSIONS,
  type SparkExternalPermission,
} from "@spark/contracts/external-integrations";
import {
  Button,
  Input,
  ConfirmDialog,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SettingsSection,
  SwitchField,
} from "@spark/ui";
import { createEffect, createSignal, For, Show } from "solid-js";
import { useI18n } from "../../i18n-context";
import { createOpenBotIntegrationStore } from "./openbot-integration-store";

const AUTH_OPTIONS: readonly OpenBotAuthKind[] = ["bearer-token", "api-key", "none"];
const IMPORT_MODE_OPTIONS: readonly OpenBotImportMode[] = ["external-connected", "imported-definition"];

function statusLabel(status: string): string {
  switch (status) {
    case "connected":
      return "Connected";
    case "connecting":
      return "Connecting…";
    case "auth-failed":
      return "Authentication failed";
    case "unreachable":
      return "Server unreachable";
    case "incompatible":
      return "Incompatible server";
    default:
      return "Disconnected";
  }
}

function originLabel(origin: OpenBotImportMode): string {
  return origin === "external-connected" ? "Connected External (OpenBot)" : "Imported Definition (OpenBot)";
}

export function OpenBotIntegrationSection(props: { selectMount?: HTMLElement | undefined }) {
  const i18n = useI18n();
  const store = createOpenBotIntegrationStore();

  const [serverUrl, setServerUrl] = createSignal("http://127.0.0.1:4100");
  const [authKind, setAuthKind] = createSignal<OpenBotAuthKind>("bearer-token");
  const [secret, setSecret] = createSignal("");
  const [selectedIds, setSelectedIds] = createSignal<string[]>([]);
  const [importMode, setImportMode] = createSignal<OpenBotImportMode>("external-connected");
  const [grantedPermissions, setGrantedPermissions] = createSignal<SparkExternalPermission[]>([
    ...DEFAULT_SPARK_EXTERNAL_PERMISSIONS,
  ]);
  const [confirmOpen, setConfirmOpen] = createSignal(false);

  queueMicrotask(() => {
    void store.refresh();
  });

  createEffect(
    () => store.state(),
    (next) => {
      if (next.serverUrl) setServerUrl(next.serverUrl);
      setAuthKind(next.authKind);
    },
  );

  const isConnected = () => store.state().status === "connected";

  const toggleAgentSelection = (remoteId: string) => {
    setSelectedIds((prev) => (prev.includes(remoteId) ? prev.filter((id) => id !== remoteId) : [...prev, remoteId]));
  };

  const togglePermission = (permission: SparkExternalPermission) => {
    setGrantedPermissions((prev) =>
      prev.includes(permission) ? prev.filter((item) => item !== permission) : [...prev, permission],
    );
  };

  const selectedAgents = () => {
    const ids = new Set(selectedIds());
    return store.remoteAgents().filter((agent) => ids.has(agent.remoteId) && agent.compatible);
  };

  const handleConnect = async () => {
    const ok = await store.connect({
      serverUrl: serverUrl(),
      authKind: authKind(),
      ...(authKind() !== "none" && secret().trim() ? { secret: secret().trim() } : {}),
      preferredProtocol: "ag-ui",
    });
    if (ok) {
      setSecret("");
      setSelectedIds([]);
    }
  };

  const handleConfirmImport = async () => {
    const ids = selectedAgents().map((agent) => agent.remoteId);
    if (ids.length === 0) return;
    const ok = await store.importAgents({
      agentIds: ids,
      mode: importMode(),
      confirmed: true,
      permissions: grantedPermissions(),
    });
    if (ok) {
      setConfirmOpen(false);
      setSelectedIds([]);
    }
  };

  return (
    <>
      <SettingsSection
        title={i18n.t("settings.integrations.openbot.title")}
        description={i18n.t("settings.integrations.openbot.description")}
      >
        <ItemGroup class="settings-modal-card">
          <Item class="settings-modal-row">
            <ItemContent>
              <ItemTitle>{i18n.t("settings.integrations.openbot.statusTitle")}</ItemTitle>
              <ItemDescription>
                {statusLabel(store.state().status)}
                <Show when={store.state().protocol}>{(protocol) => ` · Protocol: ${protocol().toUpperCase()}`}</Show>
                {" · Never auto-connects or shares SPARK tools"}
              </ItemDescription>
            </ItemContent>
            <ItemActions>
              <Show
                when={isConnected()}
                fallback={
                  <Button variant="default" size="sm" disabled={store.busy()} onClick={() => void handleConnect()}>
                    {i18n.t("settings.integrations.openbot.connect")}
                  </Button>
                }
              >
                <Button variant="secondary" size="sm" disabled={store.busy()} onClick={() => void store.disconnect()}>
                  {i18n.t("settings.disconnect.action")}
                </Button>
              </Show>
            </ItemActions>
          </Item>

          <Item class="settings-modal-row">
            <ItemContent>
              <ItemTitle>{i18n.t("settings.integrations.openbot.serverUrl")}</ItemTitle>
              <ItemDescription>
                <Input
                  type="url"
                  class="settings-text-input"
                  value={serverUrl()}
                  disabled={isConnected() || store.busy()}
                  placeholder="http://127.0.0.1:4100"
                  onInput={(event) => setServerUrl(event.currentTarget.value)}
                />
              </ItemDescription>
            </ItemContent>
          </Item>

          <Item class="settings-modal-row">
            <ItemContent>
              <ItemTitle>{i18n.t("settings.integrations.openbot.authMethod")}</ItemTitle>
              <ItemDescription>Credentials are stored isolated from OpenBot and never shared automatically.</ItemDescription>
            </ItemContent>
            <ItemActions>
              <Select
                value={authKind()}
                options={[...AUTH_OPTIONS]}
                disabled={isConnected() || store.busy()}
                onChange={(value) => {
                  if (value) setAuthKind(value);
                }}
                itemComponent={(itemProps) => <SelectItem item={itemProps.item}>{itemProps.item.rawValue}</SelectItem>}
              >
                <SelectTrigger class="w-40">
                  <SelectValue<OpenBotAuthKind>>{(selected) => selected.selectedOption()}</SelectValue>
                </SelectTrigger>
                <SelectContent mount={props.selectMount} />
              </Select>
            </ItemActions>
          </Item>

          <Show when={authKind() !== "none" && !isConnected()}>
            <Item class="settings-modal-row">
              <ItemContent>
                <ItemTitle>{i18n.t("settings.integrations.openbot.secret")}</ItemTitle>
                <ItemDescription>
                  <Input
                    type="password"
                    class="settings-text-input"
                    value={secret()}
                    disabled={store.busy()}
                    placeholder={store.state().hasStoredSecret ? "Stored (enter to replace)" : "Enter token or API key"}
                    onInput={(event) => setSecret(event.currentTarget.value)}
                  />
                </ItemDescription>
              </ItemContent>
            </Item>
          </Show>

          <Show when={store.error()}>
            {(err) => (
              <Item class="settings-modal-row">
                <ItemContent>
                  <ItemDescription class="text-destructive">{err()}</ItemDescription>
                </ItemContent>
              </Item>
            )}
          </Show>
        </ItemGroup>
      </SettingsSection>

      <Show when={isConnected()}>
        <SettingsSection
          title={i18n.t("settings.integrations.openbot.availableAgents")}
          description="Inspect capabilities and select compatible agents to import into SPARK."
        >
          <ItemGroup class="settings-modal-card">
            <Item class="settings-modal-row">
              <ItemContent>
                <ItemTitle>Import Mode & Least-Privilege Permissions</ItemTitle>
                <ItemDescription>
                  Internal SPARK tools (filesystem, shell, vault, MCP) remain isolated and are never exposed.
                </ItemDescription>
              </ItemContent>
              <ItemActions>
                <Select
                  value={importMode()}
                  options={[...IMPORT_MODE_OPTIONS]}
                  onChange={(value) => {
                    if (value) setImportMode(value);
                  }}
                  itemComponent={(itemProps) => (
                    <SelectItem item={itemProps.item}>{originLabel(itemProps.item.rawValue)}</SelectItem>
                  )}
                >
                  <SelectTrigger class="w-56">
                    <SelectValue<OpenBotImportMode>>{(selected) => originLabel(selected.selectedOption())}</SelectValue>
                  </SelectTrigger>
                  <SelectContent mount={props.selectMount} />
                </Select>
              </ItemActions>
            </Item>

            <Item class="settings-modal-row">
              <ItemContent>
                <ItemTitle>Allowed SPARK Permissions</ItemTitle>
                <ItemDescription>
                  <For each={SPARK_EXTERNAL_PERMISSIONS}>
                    {(perm) => (
                      <label class="mr-3 inline-flex items-center gap-1.5 text-xs">
                        <Input
                          type="checkbox"
                          checked={grantedPermissions().includes(perm)}
                          onChange={() => togglePermission(perm)}
                        />
                        {perm}
                      </label>
                    )}
                  </For>
                </ItemDescription>
              </ItemContent>
              <ItemActions>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={store.loadingAgents()}
                  onClick={() => void store.fetchRemoteAgents()}
                >
                  Refresh
                </Button>
              </ItemActions>
            </Item>

            <Show
              when={store.remoteAgents().length > 0}
              fallback={
                <Item class="settings-modal-row">
                  <ItemContent>
                    <ItemDescription>
                      {store.loadingAgents() ? "Loading remote OpenBot agents…" : "No remote agents found on server."}
                    </ItemDescription>
                  </ItemContent>
                </Item>
              }
            >
              <For each={store.remoteAgents()}>
                {(agent) => (
                  <Item class="settings-modal-row">
                    <ItemContent>
                      <ItemTitle>
                        <label class="inline-flex items-center gap-2">
                          <Input
                            type="checkbox"
                            disabled={!agent.compatible}
                            checked={selectedIds().includes(agent.remoteId)}
                            onChange={() => toggleAgentSelection(agent.remoteId)}
                          />
                          <span>{agent.name}</span>
                          <span class="text-xs opacity-70">[{agent.protocol.toUpperCase()}]</span>
                        </label>
                      </ItemTitle>
                      <ItemDescription>
                        {agent.description ?? "No description"}
                        <Show when={!agent.compatible}>
                          {` · Incompatible: ${agent.incompatibilityReason ?? "Unsupported protocol"}`}
                        </Show>
                        <Show when={agent.requestedCapabilities.length > 0}>
                          {` · Capabilities: ${agent.requestedCapabilities.join(", ")}`}
                        </Show>
                        <Show when={agent.requestedPermissions.length > 0}>
                          {` · Requests: ${agent.requestedPermissions.join(", ")}`}
                        </Show>
                      </ItemDescription>
                    </ItemContent>
                  </Item>
                )}
              </For>
            </Show>

            <Show when={selectedAgents().length > 0}>
              <Item class="settings-modal-row">
                <ItemContent>
                  <ItemDescription>{`${selectedAgents().length} compatible agent(s) selected`}</ItemDescription>
                </ItemContent>
                <ItemActions>
                  <Button variant="default" size="sm" disabled={store.busy()} onClick={() => setConfirmOpen(true)}>
                    {i18n.t("settings.integrations.openbot.importSelected")}
                  </Button>
                </ItemActions>
              </Item>
            </Show>
          </ItemGroup>
        </SettingsSection>
      </Show>

      <SettingsSection
        title={i18n.t("settings.integrations.openbot.importedAgents")}
        description="External and imported OpenBot agents remain isolated from native SPARK agents."
      >
        <ItemGroup class="settings-modal-card">
          <Show
            when={store.state().importedAgents.length > 0}
            fallback={
              <Item class="settings-modal-row">
                <ItemContent>
                  <ItemDescription>No OpenBot agents imported.</ItemDescription>
                </ItemContent>
              </Item>
            }
          >
            <For each={store.state().importedAgents}>
              {(agent) => (
                <Item class="settings-modal-row">
                  <ItemContent>
                    <ItemTitle>
                      {agent.name} <span class="text-xs opacity-70">({originLabel(agent.origin)})</span>
                    </ItemTitle>
                    <ItemDescription>
                      {`Server: ${agent.sourceServerUrl} · Permissions: ${agent.grantedPermissions.join(", ") || "none"}`}
                    </ItemDescription>
                  </ItemContent>
                  <ItemActions>
                    <SwitchField
                      label={agent.enabled ? "Enabled" : "Disabled"}
                      checked={agent.enabled}
                      disabled={store.busy()}
                      onChange={(enabled) =>
                        void store.updateAgentPermissions({ localAgentId: agent.localAgentId, enabled })
                      }
                    />
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={store.busy()}
                      onClick={() => void store.removeImportedAgent(agent.localAgentId)}
                    >
                      Remove
                    </Button>
                  </ItemActions>
                </Item>
              )}
            </For>
          </Show>
        </ItemGroup>
      </SettingsSection>

      <ConfirmDialog
        open={confirmOpen()}
        title="Confirm OpenBot Agent Import"
        description={`Import ${selectedAgents().length} agent(s) as ${originLabel(importMode())} with permissions: ${grantedPermissions().join(", ") || "none"}? SPARK internal tools and credentials will remain isolated.`}
        confirmLabel="Confirm Import"
        cancelLabel="Cancel"
        onConfirm={() => void handleConfirmImport()}
        onCancel={() => setConfirmOpen(false)}
      />
    </>
  );
}
