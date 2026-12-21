import type { OpenBotDesktopApi } from "@spark/contracts/ipc";

export interface AgentDockPort {
  agentDock: OpenBotDesktopApi["agentDock"];
  agent: Pick<OpenBotDesktopApi["agent"], "respondToBrowserSecret" | "importAttachmentData" | "discardDraftAttachment">;
}

export function agentDockPort(): AgentDockPort {
  return window.openbot;
}
