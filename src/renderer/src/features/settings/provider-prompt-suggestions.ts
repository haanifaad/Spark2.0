import type { OpenBotDesktopApi } from "@spark/contracts/ipc";
import type { ProviderSwitchSetting } from "@spark/ui/features/settings/ProviderSettingsPage";
import { useText } from "@spark/ui/text";
import { createHostSetting } from "./host-setting-state";

export type HostPromptSuggestionsCalls = Pick<
  OpenBotDesktopApi["hostAdmin"],
  "getPromptSuggestions" | "setPromptSuggestions"
>;

export interface HostPromptSuggestionsOptions {
  calls?: HostPromptSuggestionsCalls;
}

export interface ProviderPromptSuggestionsSource extends HostPromptSuggestionsOptions {
  serverId: string;
}

export function createProviderPromptSuggestions(
  source: () => ProviderPromptSuggestionsSource | undefined,
  status: () => unknown,
): () => ProviderSwitchSetting | undefined {
  const { t } = useText();
  const calls = (): HostPromptSuggestionsCalls => source()?.calls ?? window.openbot.hostAdmin;
  const setting = createHostSetting<boolean, boolean>({
    serverId: () => source()?.serverId,
    status,
    read: async (serverId) => (await calls().getPromptSuggestions(serverId)).enabled,
    save: async (enabled, serverId) => (await calls().setPromptSuggestions(enabled, serverId)).enabled,
    loadFailed: () => t("provider.settings.promptSuggestionsLoadFailed"),
  });
  const suggestions: ProviderSwitchSetting = {
    get value() {
      return setting.state.value;
    },
    get pending() {
      return setting.state.pending;
    },
    get error() {
      return setting.state.error;
    },
    onChange: (next) => void setting.choose(next),
  };
  return () => (source() ? suggestions : undefined);
}
