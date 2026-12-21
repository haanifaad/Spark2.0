import type { OpenBotDesktopApi } from "@spark/contracts/ipc";

export interface TeamPort {
  servers: Pick<OpenBotDesktopApi["servers"], "onPresence" | "setTyping">;
}

export function teamPort(): TeamPort {
  return window.openbot;
}
