import { agentProviderDescriptor } from "@spark/contracts/ipc";
import { ProviderCodeLoginDialog } from "@spark/ui/components/ProviderCodeLoginDialog";
import { ProviderRegionDialog } from "@spark/ui/components/ProviderRegionDialog";
import { ProviderUseAppDialog } from "@spark/ui/components/ProviderUseAppDialog";
import { useText } from "@spark/ui/text";
import { Show } from "solid-js";
import type { ProviderCodeLoginOpener, ProviderConnectionApi } from "./provider-connection-api";

export function ProviderSignInDialogs(props: {
  api: ProviderConnectionApi | undefined;
  opener?: ProviderCodeLoginOpener | undefined;
}) {
  const { t } = useText();
  const shown = (opener: ProviderCodeLoginOpener | null) => props.opener === undefined || opener === props.opener;
  const provider = () => {
    const api = props.api;
    return api && shown(api.opener()) ? api.provider() : null;
  };
  const useApp = () => {
    const handOff = props.api?.openAppDownload ? props.api.useApp() : null;
    return handOff && shown(handOff.opener) ? handOff.provider : null;
  };
  const regionChoice = () => {
    const choice = props.api?.regionChoice() ?? null;
    return choice && shown(choice.opener) ? choice : null;
  };
  return (
    <>
      <Show when={regionChoice()}>
        {(choice) => (
          <ProviderRegionDialog
            open={true}
            providerName={agentProviderDescriptor(choice().provider).displayName}
            globalSite={choice().globalSite}
            mainlandChinaSite={choice().mainlandChinaSite}
            onChoose={(region) => props.api?.chooseRegion(region)}
            onClose={() => props.api?.chooseRegion(null)}
          />
        )}
      </Show>
      <Show when={props.api && provider() ? props.api : undefined}>
        {(api) => (
          <ProviderCodeLoginDialog
            open={true}
            providerName={agentProviderDescriptor(provider() ?? "codex").displayName}
            state={api().state()}
            onOpenVerificationUrl={api().openVerificationUrl}
            onCancel={api().cancel}
            setupStep={provider() === "codex" ? t("provider.codeLogin.chatgptDeviceSetting") : undefined}
            onSubmitCode={api().submit}
            onOpenRelayPage={api().openRelayPage}
            onPasteRelayAddress={api().pasteRelayAddress}
          />
        )}
      </Show>
      <Show when={useApp()}>
        {(useApp) => (
          <ProviderUseAppDialog
            open={true}
            providerName={agentProviderDescriptor(useApp()).displayName}
            onDownload={() => props.api?.openAppDownload?.()}
            onClose={() => props.api?.closeUseApp()}
          />
        )}
      </Show>
    </>
  );
}
