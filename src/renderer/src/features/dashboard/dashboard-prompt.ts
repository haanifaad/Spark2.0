import type { DashboardCard } from "@spark/contracts/ipc";
import { currentText } from "@spark/ui/text";

export function dashboardUpdatePrompt(card: DashboardCard): string {
  return currentText().t("dashboard.askUpdate.prompt", { title: card.title, id: card.id });
}
