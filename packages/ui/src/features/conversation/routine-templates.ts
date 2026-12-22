import type { AppTextKey } from "@spark/i18n";
import { ROUTINE_EVERY_DAY, ROUTINE_WORKDAYS, type RoutineScheduleDraft } from "./routine-schedule-draft";

export interface RoutineTemplate {
  id: string;
  nameKey: AppTextKey;
  summaryKey: AppTextKey;
  instructionKey: AppTextKey;
  schedule: RoutineScheduleDraft;
}

export const ROUTINE_TEMPLATES: readonly RoutineTemplate[] = [
  {
    id: "morning-briefing",
    nameKey: "routine.templates.morningBriefing.name",
    summaryKey: "routine.templates.morningBriefing.summary",
    instructionKey: "routine.templates.morningBriefing.instruction",
    schedule: { kind: "daily", days: ROUTINE_EVERY_DAY, time: "08:00" },
  },
  {
    id: "inbox-tidy",
    nameKey: "routine.templates.inboxTidy.name",
    summaryKey: "routine.templates.inboxTidy.summary",
    instructionKey: "routine.templates.inboxTidy.instruction",
    schedule: { kind: "daily", days: ROUTINE_WORKDAYS, time: "09:00" },
  },
  {
    id: "end-of-day-wrap",
    nameKey: "routine.templates.endOfDayWrap.name",
    summaryKey: "routine.templates.endOfDayWrap.summary",
    instructionKey: "routine.templates.endOfDayWrap.instruction",
    schedule: { kind: "daily", days: ROUTINE_WORKDAYS, time: "17:30" },
  },
  {
    id: "weekly-review",
    nameKey: "routine.templates.weeklyReview.name",
    summaryKey: "routine.templates.weeklyReview.summary",
    instructionKey: "routine.templates.weeklyReview.instruction",
    schedule: { kind: "weekly", weekday: 1, time: "09:00" },
  },
];
