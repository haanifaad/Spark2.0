import { OpenBotIntegrationSection } from "./OpenBotIntegrationSection";

export function SettingsIntegrationsTab(props: { selectMount?: HTMLElement | undefined }) {
  return <OpenBotIntegrationSection selectMount={props.selectMount} />;
}
