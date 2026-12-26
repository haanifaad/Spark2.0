import { parseBackupConfigureInput } from "@spark/contracts/ipc";
import type { IpcMainInvokeEvent } from "electron";
import type { BackupDesktopService } from "../backup-desktop-service";
import { authorizedHandler, type IpcGroupHandlers } from "./define-ipc-group";

export interface BackupIpcDependencies {
  backup: BackupDesktopService;
  mainRendererIds: () => ReadonlySet<number>;
  openPath: (path: string) => Promise<string>;
}

function decodeVoid(value: unknown): undefined {
  if (value !== undefined) throw new Error("Expected no payload.");
  return undefined;
}

/**
 * Strictly main-window-only encrypted backup IPC handlers (Plan 026).
 */
export function backupIpcHandlers({
  backup,
  mainRendererIds,
  openPath,
}: BackupIpcDependencies): Pick<IpcGroupHandlers, "backup"> {
  const fromMain = (event: IpcMainInvokeEvent) => {
    if (!event.senderFrame || event.senderFrame !== event.sender.mainFrame || !mainRendererIds().has(event.sender.id)) {
      throw new Error("Expected the main window.");
    }
  };

  return {
    backup: {
      getStatus: authorizedHandler(fromMain, decodeVoid, () => backup.getStatus()),
      configure: authorizedHandler(fromMain, parseBackupConfigureInput, (_event, patch) => backup.configure(patch)),
      runNow: authorizedHandler(fromMain, decodeVoid, () => backup.runNow()),
      openFolder: authorizedHandler(fromMain, decodeVoid, async () => {
        const dir = await backup.ensureDestinationDir();
        const error = await openPath(dir);
        if (error) throw new Error(error);
      }),
    },
  };
}
