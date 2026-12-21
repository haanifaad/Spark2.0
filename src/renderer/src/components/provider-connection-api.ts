import type { AgentProviderId } from "@spark/contracts/ipc";
import type { ProviderCodeLoginState } from "@spark/ui/components/ProviderCodeLoginDialog";
import type { ProviderConnection } from "@spark/ui/components/ProviderPicker";
import type { ProviderRegion } from "@spark/ui/components/ProviderRegionDialog";

export type ProviderCodeLoginOpener = "composer" | "transfer";

export interface ProviderUseApp {
  provider: AgentProviderId;
  opener: ProviderCodeLoginOpener | null;
}

export interface ProviderRegionChoice {
  provider: AgentProviderId;
  opener: ProviderCodeLoginOpener | null;
  globalSite: string;
  mainlandChinaSite: string;
}

export interface ProviderConnectionApi extends ProviderConnection {
  provider: () => AgentProviderId | null;
  state: () => ProviderCodeLoginState;
  opener: () => ProviderCodeLoginOpener | null;
  connect: (provider: AgentProviderId, opener?: ProviderCodeLoginOpener) => Promise<void>;
  alternative: (provider: AgentProviderId, opener?: ProviderCodeLoginOpener) => void;
  useApp: () => ProviderUseApp | null;
  closeUseApp: () => void;
  regionChoice: () => ProviderRegionChoice | null;
  chooseRegion: (region: ProviderRegion | null) => void;
  openAppDownload?: (() => void) | undefined;
  submit: (code: string) => void;
  cancel: () => void;
  openVerificationUrl: (url: string) => void;
  openRelayPage: () => Promise<void>;
  pasteRelayAddress: (address: string) => Promise<void>;
}
