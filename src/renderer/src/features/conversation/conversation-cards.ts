import { lazy } from "solid-js";

export const ApprovalCard = lazy(() =>
  import("@spark/ui/features/conversation/ConversationPrompts").then((module) => ({ default: module.ApprovalCard })),
);
export const NearPaymentCard = lazy(() =>
  import("@spark/ui/features/vault/NearPaymentCard").then((module) => ({ default: module.NearPaymentCard })),
);
export const QuestionPromptBubble = lazy(() =>
  import("@spark/ui/components/QuestionPromptBubble").then((module) => ({ default: module.QuestionPromptBubble })),
);
export const UiBlockPrompt = lazy(() =>
  import("./UiBlockPrompt").then((module) => ({ default: module.UiBlockPrompt })),
);

export function preloadConversationCards() {
  void ApprovalCard.preload();
  void QuestionPromptBubble.preload();
  void UiBlockPrompt.preload();
}
