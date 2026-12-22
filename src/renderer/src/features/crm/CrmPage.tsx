import { CRM_CAPABILITY } from "@spark/contracts/team-protocol/crm-v1";
import type { CrmPaymentReminderDraft } from "@spark/ui/features/crm/crm-reminder";
import { Show } from "solid-js";
import { useAgents } from "../agents/agents-context";
import { serverHasEmail } from "../email/email-access";
import { requestEmailCompose } from "../email/email-link-requests";
import { desktopEmailHost } from "../email/email-port";
import { serverCanAdminister } from "../servers/server-capabilities";
import { useServers } from "../servers/servers-context";
import { useUsage } from "../usage/usage-context";
import { CrmScreen } from "./CrmScreen";
import { desktopCrmHost } from "./crm-port";

export function CrmPage(props: { serverId: string }) {
  const { servers } = useServers();
  const { agentList } = useAgents();
  const usage = useUsage();
  const server = () => servers().find((entry) => entry.id === props.serverId);
  const allowed = () => usage.crmEnabled() === true && serverCanAdminister(server(), CRM_CAPABILITY);
  const emailAvailable = () => usage.emailEnabled() === true && serverHasEmail(server());
  const openReminderInEmail = async (draft: CrmPaymentReminderDraft): Promise<boolean> => {
    if (!emailAvailable()) return false;
    try {
      const overview = await desktopEmailHost(props.serverId).overview();
      if (overview.accounts.length === 0) return false;
      requestEmailCompose({
        serverId: props.serverId,
        to: draft.to ? [draft.to] : [],
        subject: draft.subject,
        text: draft.body,
      });
      usage.openEmail(props.serverId, null);
      return true;
    } catch {
      return false;
    }
  };
  return (
    <Show when={allowed() ? props.serverId : null} keyed>
      {(serverId) => (
        <CrmScreen
          serverId={serverId}
          host={desktopCrmHost(serverId)}
          agents={agentList()}
          connectors={{
            requested: () => usage.crmConnectorsRequest() === serverId,
            taken: usage.takeCrmConnectorsRequest,
          }}
          onOpenReminderInEmail={emailAvailable() ? openReminderInEmail : undefined}
        />
      )}
    </Show>
  );
}
