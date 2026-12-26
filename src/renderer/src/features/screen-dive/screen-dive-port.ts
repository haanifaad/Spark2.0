import type { OpenBotDesktopApi } from "@spark/contracts/ipc";

export interface ScreenDivePort {
  screenDive: OpenBotDesktopApi["screenDive"];
}

export function screenDivePort(): ScreenDivePort {
  return window.openbot;
}
