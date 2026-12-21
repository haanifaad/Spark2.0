import type { OpenBotDesktopApi } from "@spark/contracts/ipc";

export interface UsagePort {
  agent: Pick<
    OpenBotDesktopApi["agent"],
    "getHostAnalytics" | "getBudgets" | "setBudgetPolicy" | "resumeBudget" | "listAgents" | "onScopedEvent"
  >;
  servers: Pick<OpenBotDesktopApi["servers"], "onEvent">;
}

export function usagePort(): UsagePort {
  return window.openbot;
}
