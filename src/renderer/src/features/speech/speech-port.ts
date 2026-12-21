import type { OpenBotDesktopApi } from "@spark/contracts/ipc";

export interface SpeechPort {
  selectionSpeech: OpenBotDesktopApi["selectionSpeech"];
  voice: Pick<
    OpenBotDesktopApi["voice"],
    | "getSpeechSettings"
    | "getGeminiLiveStatus"
    | "setSpeechSettings"
    | "getSpeechModelStatus"
    | "getModelStatuses"
    | "downloadSpeechModel"
    | "onSpeechModelStatus"
    | "speak"
    | "warmSpeech"
    | "prepareAgent"
    | "keepRecording"
    | "getServer"
    | "onServerSettings"
  >;
  agent: Pick<OpenBotDesktopApi["agent"], "readConversationPage" | "discardDraftAttachment">;
}

export function speechPort(): SpeechPort {
  return window.openbot;
}
