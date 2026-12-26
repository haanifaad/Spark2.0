import { BACKUP_CADENCES, type BackupCadence, type BackupStatus } from "@spark/contracts/ipc";
import {
  Button,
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
import { createSignal, Show } from "solid-js";

const CADENCE_OPTIONS: readonly BackupCadence[] = [...BACKUP_CADENCES];
const CADENCE_LABELS: Readonly<Record<BackupCadence, string>> = {
  manual: "Manual only",
  hourly: "Hourly",
  daily: "Daily",
  weekly: "Weekly",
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
  let loaded = false;

  async function refresh(): Promise<void> {
    try {
      const api = window.openbot?.backup;
      if (!api) {
        setLoadError("Encrypted backups are unavailable in this runtime.");
        return;
      }
      setStatus(await api.getStatus());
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

  async function runNow(): Promise<void> {
    if (busy()) return;
    setBusy(true);
    try {
      const result = await window.openbot.backup.runNow();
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

  const latestArchiveSummary = () => {
    const current = status();
    if (!current) return "Loading local backup status…";
    if (!current.encryptionReady) return "OS secure storage is unavailable on this device.";
    if (current.archives.length === 0) return "No encrypted backups created yet.";
    const latest = current.archives[0]!;
    const when = current.lastRunAt ? new Date(current.lastRunAt).toLocaleString() : latest.lastModified ? new Date(latest.lastModified).toLocaleString() : "unknown time";
    return `${current.archives.length} archive${current.archives.length === 1 ? "" : "s"} stored (latest ${formatBytes(latest.size)} · ${when}).`;
  };

  return (
    <SettingsSection title="Encrypted Backups">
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
            <ItemTitle>Local archives</ItemTitle>
            <ItemDescription>
              {loadError() ?? latestArchiveSummary()}
              <Show when={status()?.lastStatus === "error" && status()?.lastError}>
                {(err) => ` Last error: ${err()}`}
              </Show>
            </ItemDescription>
          </ItemContent>
          <ItemActions>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy()}
              onClick={() => void openFolder()}
            >
              Open folder
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={busy() || status()?.encryptionReady === false}
              onClick={() => void runNow()}
            >
              {busy() ? "Backing up…" : "Back up now"}
            </Button>
          </ItemActions>
        </Item>
      </ItemGroup>
    </SettingsSection>
  );
}
