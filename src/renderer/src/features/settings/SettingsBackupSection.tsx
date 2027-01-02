import {
  BACKUP_CADENCES,
  BACKUP_DESTINATIONS,
  type BackupArchiveEntry,
  type BackupCadence,
  type BackupDestinationKind,
  type BackupPreviewResult,
  type BackupStatus,
} from "@spark/contracts/ipc";
import {
  Button,
  Input,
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
  toast,
} from "@spark/ui";
import { useText } from "@spark/ui/text";
import { createSignal, For, Show } from "solid-js";

const CADENCE_OPTIONS: readonly BackupCadence[] = [...BACKUP_CADENCES];
const CADENCE_LABELS: Readonly<Record<BackupCadence, string>> = {
  manual: "Manual only",
  hourly: "Hourly",
  daily: "Daily",
  weekly: "Weekly",
};

const DESTINATION_OPTIONS: readonly BackupDestinationKind[] = [...BACKUP_DESTINATIONS];
const DESTINATION_LABELS: Readonly<Record<BackupDestinationKind, string>> = {
  local: "Local folder",
  s3: "S3 / Cloudflare R2",
  webdav: "WebDAV (Nextcloud / NAS)",
};

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function SettingsBackupSection(props: { selectMount: HTMLElement | undefined }) {
  const { errorMessage } = useText();
  const [status, setStatus] = createSignal<BackupStatus | null>(null);
  const [busy, setBusy] = createSignal(false);
  const [loadError, setLoadError] = createSignal<string | null>(null);
  const [backupPassphrase, setBackupPassphrase] = createSignal("");

  // Remote destination form state
  const [s3Endpoint, setS3Endpoint] = createSignal("");
  const [s3Region, setS3Region] = createSignal("auto");
  const [s3Bucket, setS3Bucket] = createSignal("");
  const [s3Prefix, setS3Prefix] = createSignal("");
  const [s3AccessKeyId, setS3AccessKeyId] = createSignal("");
  const [s3SecretAccessKey, setS3SecretAccessKey] = createSignal("");
  const [webdavUrl, setWebdavUrl] = createSignal("");
  const [webdavUser, setWebdavUser] = createSignal("");
  const [webdavPassword, setWebdavPassword] = createSignal("");
  const [webdavPrefix, setWebdavPrefix] = createSignal("");

  // Restore preview state
  const [restoreTarget, setRestoreTarget] = createSignal<{ filePath?: string; remoteKey?: string; label: string } | null>(null);
  const [restorePassphrase, setRestorePassphrase] = createSignal("");
  const [preview, setPreview] = createSignal<BackupPreviewResult | null>(null);
  const [previewError, setPreviewError] = createSignal<string | null>(null);

  let loaded = false;

  function hydrateRemoteFields(next: BackupStatus): void {
    if (next.s3) {
      setS3Endpoint(next.s3.endpoint);
      setS3Region(next.s3.region);
      setS3Bucket(next.s3.bucket);
      setS3Prefix(next.s3.prefix);
    }
    if (next.webdav) {
      setWebdavUrl(next.webdav.baseUrl);
      setWebdavUser(next.webdav.username);
      setWebdavPrefix(next.webdav.prefix);
    }
  }

  async function refresh(): Promise<void> {
    try {
      const api = window.openbot?.backup;
      if (!api) {
        setLoadError("Encrypted backups are unavailable in this runtime.");
        return;
      }
      const next = await api.getStatus();
      setStatus(next);
      hydrateRemoteFields(next);
      setLoadError(null);
    } catch (error) {
      setLoadError(errorMessage(error, "Could not load backup status."));
    }
  }

  if (!loaded) {
    loaded = true;
    queueMicrotask(() => void refresh());
  }

  async function updateCadence(cadence: BackupCadence): Promise<void> {
    if (busy()) return;
    setBusy(true);
    try {
      setStatus(await window.openbot.backup.configure({ cadence }));
    } catch (error) {
      toast.error(errorMessage(error, "Could not update backup schedule."), { error });
    } finally {
      setBusy(false);
    }
  }

  async function updateDestinationKind(destinationKind: BackupDestinationKind): Promise<void> {
    if (busy()) return;
    setBusy(true);
    try {
      const next = await window.openbot.backup.configure({ destinationKind });
      setStatus(next);
    } catch (error) {
      toast.error(errorMessage(error, "Could not switch backup destination."), { error });
    } finally {
      setBusy(false);
    }
  }

  async function saveRemoteConfig(): Promise<void> {
    const current = status();
    if (!current || busy()) return;
    setBusy(true);
    try {
      if (current.destinationKind === "s3") {
        const next = await window.openbot.backup.configure({
          destinationKind: "s3",
          s3: {
            endpoint: s3Endpoint().trim(),
            region: s3Region().trim() || "auto",
            bucket: s3Bucket().trim(),
            prefix: s3Prefix().trim(),
            ...(s3AccessKeyId().trim() ? { accessKeyId: s3AccessKeyId().trim() } : {}),
            ...(s3SecretAccessKey().trim() ? { secretAccessKey: s3SecretAccessKey().trim() } : {}),
          },
        });
        setStatus(next);
        setS3AccessKeyId("");
        setS3SecretAccessKey("");
      } else if (current.destinationKind === "webdav") {
        const next = await window.openbot.backup.configure({
          destinationKind: "webdav",
          webdav: {
            baseUrl: webdavUrl().trim(),
            username: webdavUser().trim(),
            prefix: webdavPrefix().trim(),
            ...(webdavPassword() ? { password: webdavPassword() } : {}),
          },
        });
        setStatus(next);
        setWebdavPassword("");
      }
      toast.success("Backup destination saved.");
    } catch (error) {
      toast.error(errorMessage(error, "Could not save destination settings."), { error });
    } finally {
      setBusy(false);
    }
  }

  async function testDestination(): Promise<void> {
    if (busy()) return;
    setBusy(true);
    try {
      const res = await window.openbot.backup.testDestination();
      if (res.ok) toast.success("Backup destination reachable.");
      else toast.error(res.error ?? "Backup destination check failed.");
    } catch (error) {
      toast.error(errorMessage(error, "Could not test backup destination."), { error });
    } finally {
      setBusy(false);
    }
  }

  async function runNow(): Promise<void> {
    if (busy()) return;
    setBusy(true);
    try {
      const passphrase = backupPassphrase().trim();
      const result = await window.openbot.backup.runNow(passphrase ? { passphrase } : undefined);
      setStatus(result.status);
      toast.success("Encrypted backup saved.");
    } catch (error) {
      toast.error(errorMessage(error, "Encrypted backup failed."), { error });
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function openFolder(): Promise<void> {
    try {
      await window.openbot.backup.openFolder();
    } catch (error) {
      toast.error(errorMessage(error, "Could not open backup folder."), { error });
    }
  }

  async function inspectTarget(target: { filePath?: string; remoteKey?: string; label: string }): Promise<void> {
    setRestoreTarget(target);
    setPreview(null);
    setPreviewError(null);
    setBusy(true);
    try {
      const passphrase = restorePassphrase().trim();
      const res = await window.openbot.backup.previewArchive({
        ...(target.filePath ? { filePath: target.filePath } : {}),
        ...(target.remoteKey ? { remoteKey: target.remoteKey } : {}),
        ...(passphrase ? { passphrase } : {}),
      });
      setPreview(res);
    } catch (error) {
      setPreviewError(errorMessage(error, "Could not verify backup archive. If it uses a passphrase, enter it below."));
    } finally {
      setBusy(false);
    }
  }

  async function chooseFileToRestore(): Promise<void> {
    try {
      const path = await window.openbot.backup.chooseArchive();
      if (!path) return;
      await inspectTarget({ filePath: path, label: path.split(/[\\/]/).pop() ?? path });
    } catch (error) {
      toast.error(errorMessage(error, "Could not select backup file."), { error });
    }
  }

  async function confirmRestore(): Promise<void> {
    const target = restoreTarget();
    if (!target || busy()) return;
    setBusy(true);
    try {
      const passphrase = restorePassphrase().trim();
      const outcome = await window.openbot.backup.restoreArchive({
        ...(target.filePath ? { filePath: target.filePath } : {}),
        ...(target.remoteKey ? { remoteKey: target.remoteKey } : {}),
        ...(passphrase ? { passphrase } : {}),
      });
      toast.success(
        outcome.requiresRestart
          ? "Backup restored. Restarting SPARK…"
          : `Restored ${outcome.counts.threads} threads and ${outcome.counts.memories} memories.`,
      );
      setRestoreTarget(null);
      setPreview(null);
    } catch (error) {
      toast.error(errorMessage(error, "Restore failed."), { error });
    } finally {
      setBusy(false);
    }
  }

  const latestArchiveSummary = () => {
    const current = status();
    if (!current) return "Loading local backup status…";
    if (!current.encryptionReady && current.destinationKind === "local") {
      return "OS secure storage is unavailable on this device (use a portable passphrase below).";
    }
    if (current.archives.length === 0) return "No encrypted backups found at active destination.";
    const latest = current.archives[0]!;
    const when = current.lastRunAt
      ? new Date(current.lastRunAt).toLocaleString()
      : latest.lastModified
        ? new Date(latest.lastModified).toLocaleString()
        : "unknown time";
    return `${current.archives.length} archive${current.archives.length === 1 ? "" : "s"} stored (latest ${formatBytes(latest.size)} · ${when}).`;
  };

  return (
    <SettingsSection title="Encrypted Backups & Restore">
      <ItemGroup class="settings-modal-card">
        <Item class="settings-modal-row">
          <ItemContent>
            <ItemTitle>Backup schedule</ItemTitle>
            <ItemDescription>
              Automatically creates AES-256-GCM encrypted `.sparkbackup` snapshots using OS secure storage.
            </ItemDescription>
          </ItemContent>
          <ItemActions>
            <Select<BackupCadence>
              class="settings-modal-select"
              options={[...CADENCE_OPTIONS]}
              value={status()?.cadence ?? "manual"}
              disabled={busy() || !status()}
              onChange={(value) => value && void updateCadence(value)}
              placement="bottom-end"
              itemComponent={(selectProps) => (
                <SelectItem item={selectProps.item}>{CADENCE_LABELS[selectProps.item.rawValue]}</SelectItem>
              )}
            >
              <SelectTrigger size="sm" aria-label="Backup schedule">
                <SelectValue<BackupCadence>>
                  {(state) => {
                    const value = state.selectedOption();
                    return value ? CADENCE_LABELS[value] : "Manual only";
                  }}
                </SelectValue>
              </SelectTrigger>
              <SelectContent mount={props.selectMount} />
            </Select>
          </ItemActions>
        </Item>

        <Item class="settings-modal-row">
          <ItemContent>
            <ItemTitle>Destination</ItemTitle>
            <ItemDescription>
              Store encrypted `.sparkbackup` snapshots locally, in S3 / Cloudflare R2, or on WebDAV.
            </ItemDescription>
          </ItemContent>
          <ItemActions>
            <Select<BackupDestinationKind>
              class="settings-modal-select"
              options={[...DESTINATION_OPTIONS]}
              value={status()?.destinationKind ?? "local"}
              disabled={busy() || !status()}
              onChange={(value) => value && void updateDestinationKind(value)}
              placement="bottom-end"
              itemComponent={(selectProps) => (
                <SelectItem item={selectProps.item}>{DESTINATION_LABELS[selectProps.item.rawValue]}</SelectItem>
              )}
            >
              <SelectTrigger size="sm" aria-label="Backup destination">
                <SelectValue<BackupDestinationKind>>
                  {(state) => {
                    const value = state.selectedOption();
                    return value ? DESTINATION_LABELS[value] : "Local folder";
                  }}
                </SelectValue>
              </SelectTrigger>
              <SelectContent mount={props.selectMount} />
            </Select>
          </ItemActions>
        </Item>

        <Show when={status()?.destinationKind === "s3"}>
          <Item class="settings-modal-row">
            <ItemContent>
              <ItemTitle>S3 / R2 Settings</ItemTitle>
              <ItemDescription>
                {status()?.s3?.hasCredentials ? "Credentials saved in OS keychain." : "Enter endpoint, bucket, and keys."}
              </ItemDescription>
              <div style={{ display: "grid", gap: "8px", "margin-top": "8px", "grid-template-columns": "1fr 1fr" }}>
                <Input size="sm" placeholder="Endpoint (https://...)" value={s3Endpoint()} onValueChange={setS3Endpoint} />
                <Input size="sm" placeholder="Region (auto)" value={s3Region()} onValueChange={setS3Region} />
                <Input size="sm" placeholder="Bucket name" value={s3Bucket()} onValueChange={setS3Bucket} />
                <Input size="sm" placeholder="Prefix (optional)" value={s3Prefix()} onValueChange={setS3Prefix} />
                <Input size="sm" placeholder="Access Key ID" value={s3AccessKeyId()} onValueChange={setS3AccessKeyId} />
                <Input
                  size="sm"
                  type="password"
                  placeholder={status()?.s3?.hasCredentials ? "Secret Key (saved)" : "Secret Access Key"}
                  value={s3SecretAccessKey()}
                  onValueChange={setS3SecretAccessKey}
                />
              </div>
            </ItemContent>
            <ItemActions>
              <Button type="button" size="sm" variant="outline" disabled={busy()} onClick={() => void testDestination()}>
                Test
              </Button>
              <Button type="button" size="sm" disabled={busy()} onClick={() => void saveRemoteConfig()}>
                Save
              </Button>
            </ItemActions>
          </Item>
        </Show>

        <Show when={status()?.destinationKind === "webdav"}>
          <Item class="settings-modal-row">
            <ItemContent>
              <ItemTitle>WebDAV Settings</ItemTitle>
              <ItemDescription>
                {status()?.webdav?.hasPassword ? "Password saved in OS keychain." : "Enter WebDAV folder URL and login."}
              </ItemDescription>
              <div style={{ display: "grid", gap: "8px", "margin-top": "8px", "grid-template-columns": "1fr 1fr" }}>
                <Input size="sm" placeholder="Base URL (https://...)" value={webdavUrl()} onValueChange={setWebdavUrl} />
                <Input size="sm" placeholder="Username" value={webdavUser()} onValueChange={setWebdavUser} />
                <Input
                  size="sm"
                  type="password"
                  placeholder={status()?.webdav?.hasPassword ? "Password (saved)" : "Password"}
                  value={webdavPassword()}
                  onValueChange={setWebdavPassword}
                />
                <Input size="sm" placeholder="Prefix (optional)" value={webdavPrefix()} onValueChange={setWebdavPrefix} />
              </div>
            </ItemContent>
            <ItemActions>
              <Button type="button" size="sm" variant="outline" disabled={busy()} onClick={() => void testDestination()}>
                Test
              </Button>
              <Button type="button" size="sm" disabled={busy()} onClick={() => void saveRemoteConfig()}>
                Save
              </Button>
            </ItemActions>
          </Item>
        </Show>

        <Item class="settings-modal-row">
          <ItemContent>
            <ItemTitle>Portable passphrase (optional)</ItemTitle>
            <ItemDescription>
              Leave blank to use this device&apos;s OS keychain key, or enter a passphrase to restore on another computer.
            </ItemDescription>
            <div style={{ "margin-top": "6px", "max-width": "280px" }}>
              <Input
                size="sm"
                type="password"
                placeholder="Optional backup passphrase"
                value={backupPassphrase()}
                onValueChange={setBackupPassphrase}
              />
            </div>
          </ItemContent>
          <ItemActions>
            <Button type="button" size="sm" variant="outline" disabled={busy()} onClick={() => void openFolder()}>
              Open folder
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={busy() || (!backupPassphrase().trim() && status()?.encryptionReady === false)}
              onClick={() => void runNow()}
            >
              {busy() ? "Working…" : "Back up now"}
            </Button>
          </ItemActions>
        </Item>

        <Item class="settings-modal-row">
          <ItemContent>
            <ItemTitle>Archives &amp; Restore</ItemTitle>
            <ItemDescription>
              {loadError() ?? latestArchiveSummary()}
              <Show when={status()?.lastStatus === "error" && status()?.lastError}>
                {(err) => ` Last error: ${err()}`}
              </Show>
            </ItemDescription>
            <Show when={(status()?.archives.length ?? 0) > 0}>
              <div style={{ display: "grid", gap: "6px", "margin-top": "8px" }}>
                <For each={(status()?.archives ?? []).slice(0, 5)}>
                  {(archive: BackupArchiveEntry) => (
                    <div
                      style={{
                        display: "flex",
                        "align-items": "center",
                        "justify-content": "space-between",
                        gap: "8px",
                        "font-size": "var(--spark-text-xs)",
                      }}
                    >
                      <span>
                        {archive.key.split("/").pop()} · {formatBytes(archive.size)}
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busy()}
                        onClick={() =>
                          void inspectTarget({ remoteKey: archive.key, label: archive.key.split("/").pop() ?? archive.key })
                        }
                      >
                        Verify / Restore
                      </Button>
                    </div>
                  )}
                </For>
              </div>
            </Show>
          </ItemContent>
          <ItemActions>
            <Button type="button" size="sm" variant="outline" disabled={busy()} onClick={() => void chooseFileToRestore()}>
              Restore from file…
            </Button>
          </ItemActions>
        </Item>

        <Show when={restoreTarget()}>
          {(target) => (
            <Item class="settings-modal-row">
              <ItemContent>
                <ItemTitle>Restore preview: {target().label}</ItemTitle>
                <ItemDescription>
                  <Show when={preview()} fallback={previewError() ?? "Verifying archive integrity…"}>
                    {(info) =>
                      `App ${info().appVersion} · Schema v${info().schemaVersion} → v${info().targetSchemaVersion} · ${info().counts.threads} chats · ${info().counts.agentThreads} threads · ${info().counts.memories} memories`
                    }
                  </Show>
                </ItemDescription>
                <div style={{ display: "flex", gap: "8px", "margin-top": "8px", "align-items": "center" }}>
                  <Input
                    size="sm"
                    type="password"
                    placeholder="Passphrase (if portable backup)"
                    value={restorePassphrase()}
                    onValueChange={setRestorePassphrase}
                  />
                  <Button type="button" size="sm" variant="outline" disabled={busy()} onClick={() => void inspectTarget(target())}>
                    Re-verify
                  </Button>
                </div>
              </ItemContent>
              <ItemActions>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy()}
                  onClick={() => {
                    setRestoreTarget(null);
                    setPreview(null);
                    setPreviewError(null);
                  }}
                >
                  Cancel
                </Button>
                <Button type="button" size="sm" disabled={busy() || !preview()} onClick={() => void confirmRestore()}>
                  Restore &amp; Restart
                </Button>
              </ItemActions>
            </Item>
          )}
        </Show>
      </ItemGroup>
    </SettingsSection>
  );
}
