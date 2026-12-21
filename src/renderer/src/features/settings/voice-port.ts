import type { OpenBotDesktopApi } from "@spark/contracts/ipc";

export interface VoicePort {
  voice: OpenBotDesktopApi["voice"];
}

export function voicePort(): VoicePort {
  return window.openbot;
}
