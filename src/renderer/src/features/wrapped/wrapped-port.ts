import type { OpenBotDesktopApi } from "@spark/contracts/ipc";

export interface WrappedPort {
  agent: Pick<OpenBotDesktopApi["agent"], "getServerRecap">;
}

export function wrappedPort(): WrappedPort {
  return window.openbot;
}
