import { CrmView } from "@spark/ui/features/crm/CrmView";
import type { CrmAgent } from "@spark/ui/features/crm/crm-model";
import type { CrmPaymentReminderDraft } from "@spark/ui/features/crm/crm-reminder";
import type { CrmConnectorsRequest } from "@spark/ui/features/crm/crm-state";
import { createCrmController } from "./crm-controller";
import type { CrmHost } from "./crm-port";

export function CrmScreen(props: {
  serverId: string;
  host: CrmHost;
  agents: readonly CrmAgent[];
  connectors?: CrmConnectorsRequest | undefined;
  onOpenReminderInEmail?: ((draft: CrmPaymentReminderDraft) => Promise<boolean> | boolean) | undefined;
}) {
  const crm = createCrmController(props.host, props.serverId);
  return (
    <div class="crm-window-page">
      <CrmView
        data={crm.data}
        agents={props.agents}
        selected={crm.selected}
        drawer={crm.drawer}
        initialLayout={crm.initialLayout}
        onLayoutChange={crm.onLayoutChange}
        apply={crm.apply}
        sources={crm.sources}
        onLoadPaid={crm.onLoadPaid}
        onSelect={crm.onSelect}
        connectors={props.connectors}
        onOpenReminderInEmail={props.onOpenReminderInEmail}
      />
    </div>
  );
}
