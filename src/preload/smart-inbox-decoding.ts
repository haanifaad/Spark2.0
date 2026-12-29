import {
  isInboxSnapshot,
  type InboxSnapshot,
} from "@spark/contracts/team-protocol/smart-inbox-v1";
import {
  isOptionalTurnDiffDetail,
  isRevertOutcome,
  isTurnSnapshotSummaryList,
  type RevertOutcome,
  type TurnDiffDetail,
  type TurnSnapshotSummary,
} from "@spark/contracts/team-protocol/workspace-diff-v1";

export function decodeInboxSnapshot(value: unknown): InboxSnapshot {
  if (!isInboxSnapshot(value)) throw new Error("Invalid Smart Inbox snapshot from main.");
  return value;
}

export function decodeOptionalTurnDiffDetail(value: unknown): TurnDiffDetail | null {
  if (!isOptionalTurnDiffDetail(value)) throw new Error("Invalid turn diff detail from main.");
  return value;
}

export function decodeTurnSnapshotSummaryList(value: unknown): TurnSnapshotSummary[] {
  if (!isTurnSnapshotSummaryList(value)) throw new Error("Invalid thread diff list from main.");
  return value;
}

export function decodeRevertOutcome(value: unknown): RevertOutcome {
  if (!isRevertOutcome(value)) throw new Error("Invalid workspace revert outcome from main.");
  return value;
}
