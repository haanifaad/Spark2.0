import { foreignProvider, isKnownAgentProvider } from "@spark/contracts/agent-providers";
import {
  type AgentModelId,
  type AgentProviderRef,
  type AgentReasoningEffort,
  agentNextProviderAccountId,
  DEFAULT_PROVIDER_ACCOUNT_ID,
  providerDisplayName,
  workspaceAccessEnforced,
} from "@spark/contracts/ipc";
import { reasoningLabel } from "@spark/ui/components/ProviderModelPicker";
import { findModelOption, providerAccountName } from "@spark/ui/components/provider-accounts";
import { ConversationHeader as SharedConversationHeader } from "@spark/ui/features/conversation/ConversationHeader";
import { ConversationExportDialog } from "@spark/ui/features/conversation/ConversationExportDialog";
import { ThreadHeader } from "@spark/ui/features/conversation/threads/ThreadHeader";
import { DRAFT_THREAD_ID, MAIN_THREAD_ID } from "@spark/ui/features/conversation/threads/thread-types";
import { createSignal, Show } from "solid-js";
import { actionToast } from "../../action-toast";
import { toAgentMessages } from "../../app-message-projection";
import { buildConversationExportPayload, deliverConversationExport } from "./conversation-export";
import screenDiveLogo from "../screen-dive/screen-dive-logo.png";
import { screenDiveOpen, toggleScreenDive } from "../screen-dive/screen-dive-state";
import { conversationRuntime } from "./conversation-runtime";
import { useConversationViewScope } from "./conversation-scope";

const loadAgentSettingsPanel = () => import("./AgentSettingsPanel");

interface BadgeRuntime {
  provider: AgentProviderRef;
  model: AgentModelId;
  reasoningEffort: AgentReasoningEffort;
  providerAccountId?: string | undefined;
}

import { useText } from "@spark/ui/text";

export function ConversationHeader() {
  const { t } = useText();
  const {
    agentActivity,
    channel,
    fastMode,
    ultrafast,
    fastModeChange,
    props,
    runningTurnRuntime,
    selectAndConfirmModel,
    selectAndConfirmReasoning,
    setActiveRightPanel,
    settingsModel,
    settingsProvider,
    settingsReasoning,
    sideThreadOpen,
    messagePins,
    replyJump,
    moveThreadToPanel,
    startNewThread,
  } = useConversationViewScope();
  const runningThreads = () => props.threads?.running ?? 0;
  const openMainChat = () => {
    const header = props.threads?.header;
    return header && sideThreadOpen() ? () => header.onOpen(MAIN_THREAD_ID) : undefined;
  };
  const titleSelected = () => (props.threads ? !sideThreadOpen() : undefined);
  const viewTaskId = () => (sideThreadOpen() ? (props.threads?.open?.id ?? DRAFT_THREAD_ID) : undefined);
  let pinOpens = 0;
  async function openPin(key: string): Promise<void> {
    const pin = messagePins.pin(key);
    if (!pin) return;
    const open = ++pinOpens;
    const opened =
      pin.taskId === null && !sideThreadOpen()
        ? await replyJump.jumpTo(pin.messageId)
        : ((await props.threads?.onOpenMessage(pin.taskId, pin.messageId)) ?? false);
    if (opened || open !== pinOpens) return;
    actionToast.error(t("chat.pins.missing"));
    messagePins.load();
  }
  const pinnedMessages = () => {
    if (!messagePins.available()) return undefined;
    return {
      pins: messagePins.items(viewTaskId()),
      agents: props.agents,
      onOpenChange: (open: boolean) => {
        if (open) messagePins.load();
      },
      onJump: (key: string) => void openPin(key),
      onUnpin: (key: string) => {
        const pin = messagePins.pin(key);
        if (pin) messagePins.set(pin.taskId ?? undefined, pin.messageId, false);
      },
    };
  };
  const working = () => agentActivity() === "Working";
  const providerName = (provider: AgentProviderRef) =>
    isKnownAgentProvider(provider) ? providerDisplayName(provider) : String(provider);
  const accountId = (runtime: BadgeRuntime) => runtime.providerAccountId ?? DEFAULT_PROVIDER_ACCOUNT_ID;
  const accountName = (runtime: BadgeRuntime) =>
    providerAccountName(
      t,
      props.agentStatus?.providers?.find((status) => status.id === runtime.provider)?.accounts ?? [],
      accountId(runtime),
    );
  const runtimeLabel = (runtime: BadgeRuntime, other: BadgeRuntime) => {
    const parts = [
      findModelOption(props.modelOptions, props.agentStatus?.providers, runtime.provider, runtime.model)?.name ??
        runtime.model,
    ];
    if (runtime.provider !== other.provider) parts.unshift(providerName(runtime.provider));
    else if (accountId(runtime) !== accountId(other)) parts.unshift(accountName(runtime));
    if (runtime.reasoningEffort !== other.reasoningEffort) parts.push(reasoningLabel(runtime.reasoningEffort, t));
    return parts.join(" · ");
  };
  const pendingModel = () => {
    const agent = props.agent;
    if (!agent || !(working() || runningThreads() > 0)) return undefined;
    const running: BadgeRuntime = (working() ? runningTurnRuntime() : null) ?? agent;
    const next: BadgeRuntime = agent.pendingRuntime ?? {
      provider: settingsProvider(),
      model: settingsModel(),
      reasoningEffort: settingsReasoning(),
      providerAccountId: agent.providerAccountId,
    };
    if (
      running.provider === next.provider &&
      running.model === next.model &&
      running.reasoningEffort === next.reasoningEffort &&
      accountId(running) === accountId(next)
    )
      return undefined;
    return { running: runtimeLabel(running, next), next: runtimeLabel(next, running) };
  };
  const [exportOpen, setExportOpen] = createSignal(false);
  const [exportBusy, setExportBusy] = createSignal(false);
  const exportTitle = () => {
    const openThread = sideThreadOpen() ? props.threads?.open : null;
    if (openThread?.title?.trim()) return openThread.title.trim();
    if (channel) return channel.name();
    return props.agent?.name ?? t("chat.export.agentFallback");
  };
  const exportMessages = () => {
    if (sideThreadOpen() && props.threads?.conversation) {
      return toAgentMessages(
        props.threads.conversation.messages.filter((message) => message.questionPrompt?.resolution !== null),
        props.agent?.id,
      );
    }
    return props.messages;
  };
  const exportHasContent = () => exportMessages().length > 0;
  return (
    <>
      <SharedConversationHeader
        agent={props.agent}
        screenDive={{
          active: screenDiveOpen(),
          icon: (
            <img
              src={screenDiveLogo}
              alt=""
              width={20}
              height={20}
              style={{ width: "20px", height: "20px", "border-radius": "var(--spark-radius-xs)", display: "block" }}
              aria-hidden="true"
            />
          ),
          onOpen: toggleScreenDive,
        }}
        title={channel ? <channel.HeaderTitle onOpenSettings={() => setActiveRightPanel("settings")} /> : undefined}
        onSettingsIntent={() => void loadAgentSettingsPanel()}
        onOpenSettings={() => setActiveRightPanel("settings")}
        onOpenChat={openMainChat()}
        titleSelected={titleSelected()}
        pendingModel={pendingModel()}
        modelPicker={{
          provider: settingsProvider(),
          foreignProvider: props.agent ? foreignProvider(props.agent.provider) : undefined,
          value: settingsModel(),
          reasoningEffort: settingsReasoning(),
          modelOptions: props.modelOptions,
          agentStatus: props.agentStatus,
          runtimeStatuses: props.providerRuntimeStatuses,
          customProviders: props.customProviders,
          customAgents: props.customAgents,
          onDownloadProvider: props.onDownloadProvider,
          onCancelProviderDownload: props.onCancelProviderDownload,
          onConnectProvider: props.onConnectProvider,
          canConnectProvider: props.canConnectProvider,
          onManageProviders: props.onManageProviders,
          disabledReason: t("conversation.header.modelsUnavailable"),
          accountChoice: true,
          providerAccountId: props.agent ? agentNextProviderAccountId(props.agent) : undefined,
          workspaceOnly: props.agent ? workspaceAccessEnforced(props.agent) : false,
          accountUsage: props.accountUsage,
          onChange: (model, provider, accountId, effort) =>
            void selectAndConfirmModel(model, provider, accountId, effort),
          onReasoningEffortChange: (effort) => void selectAndConfirmReasoning(effort),
          fastMode: fastMode(),
          ultrafast: ultrafast(),
          onFastModeChange: fastModeChange(),
        }}
        remoteControl={
          props.remoteDesktopEnabled !== false && props.server?.kind === "remote"
            ? {
                enabled: Boolean(props.remoteDesktopSessionActive || props.server.state === "online"),
                active: Boolean(props.remoteDesktopSessionActive),
                visible: Boolean(props.remoteDesktopVisible),
                onOpen: (trigger) => {
                  if (props.server) void props.onOpenRemoteDesktop(props.server.id, trigger);
                },
              }
            : undefined
        }
        threads={
          <Show when={props.threads}>
            {(threads) => <ThreadHeader {...threads().header} onNew={startNewThread} onMoveToSide={moveThreadToPanel} />}
          </Show>
        }
        pinnedMessages={pinnedMessages()}
        exportControl={{
          disabled: !exportHasContent(),
          onOpen: () => setExportOpen(true),
        }}
      />
      <ConversationExportDialog
        open={exportOpen()}
        title={exportTitle()}
        hasContent={exportHasContent()}
        busy={exportBusy()}
        onClose={() => setExportOpen(false)}
        onExport={async (format, options) => {
          setExportBusy(true);
          try {
            const payload = buildConversationExportPayload({
              title: exportTitle(),
              messages: exportMessages(),
              turnStepLines: props.turnStepLines,
              channel,
              agentName: props.agent?.name,
              includeTools: options.includeTools,
              includeNotes: options.includeNotes,
              labels: {
                you: t("chat.export.you"),
                agentFallback: t("chat.export.agentFallback"),
                toolStepsHeading: t("chat.export.toolStepsHeading"),
                notesHeading: t("chat.export.notesHeading"),
                routineHeading: (name) => t("chat.export.routineHeading", { name }),
              },
            });
            if (!payload.hasContent) {
              actionToast.warning(t("chat.export.empty"));
              return;
            }
            const ipcExport = conversationRuntime(props).exportConversation;
            const result = await deliverConversationExport(format, payload, ipcExport);
            if (result.saved) {
              actionToast.success(t(format === "clipboard" ? "chat.export.copied" : "chat.export.saved"));
              setExportOpen(false);
            }
          } catch {
            actionToast.error(t("chat.export.failed"));
          } finally {
            setExportBusy(false);
          }
        }}
      />
    </>
  );
}
