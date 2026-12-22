import type { InboxSourceType, InboxTriageAction } from "@spark/contracts/team-protocol/smart-inbox-v1";
import { databaseRows, optionalStringColumn, requiredStringColumn } from "../database/database-rows";
import { cachedStatement } from "../database/statement-cache";
import type { OpenBotDatabase } from "../openbot-database";

export interface InboxTriageRow {
  sourceType: InboxSourceType;
  sourceId: string;
  readAt: string | null;
  dismissedAt: string | null;
  snoozedUntil: string | null;
}

export function triageKey(sourceType: InboxSourceType, sourceId: string): string {
  return `${sourceType}:${sourceId}`;
}

export class SmartInboxStore {
  constructor(private readonly database: Pick<OpenBotDatabase, "connection">) {}

  listTriage(memberId: string): Map<string, InboxTriageRow> {
    const rows = databaseRows(
      cachedStatement(
        this.database.connection,
        `SELECT source_type, source_id, read_at, dismissed_at, snoozed_until
         FROM smart_inbox_triage
         WHERE member_id = ?`,
      ).all(memberId),
    );
    const map = new Map<string, InboxTriageRow>();
    for (const row of rows) {
      const sourceType = requiredStringColumn(row, "source_type") as InboxSourceType;
      const sourceId = requiredStringColumn(row, "source_id");
      map.set(triageKey(sourceType, sourceId), {
        sourceType,
        sourceId,
        readAt: optionalStringColumn(row, "read_at"),
        dismissedAt: optionalStringColumn(row, "dismissed_at"),
        snoozedUntil: optionalStringColumn(row, "snoozed_until"),
      });
    }
    return map;
  }

  applyTriage(
    memberId: string,
    sourceType: InboxSourceType,
    sourceId: string,
    action: InboxTriageAction,
    options: { now?: string; snoozedUntil?: string | null } = {},
  ): void {
    const now = options.now ?? new Date().toISOString();
    const db = this.database.connection;
    if (action === "restore") {
      cachedStatement(
        db,
        `UPDATE smart_inbox_triage
         SET dismissed_at = NULL, snoozed_until = NULL
         WHERE member_id = ? AND source_type = ? AND source_id = ?`,
      ).run(memberId, sourceType, sourceId);
      return;
    }

    const existing = this.listTriage(memberId).get(triageKey(sourceType, sourceId));
    let readAt = existing?.readAt ?? null;
    let dismissedAt = existing?.dismissedAt ?? null;
    let snoozedUntil = existing?.snoozedUntil ?? null;

    switch (action) {
      case "read":
        readAt = readAt ?? now;
        break;
      case "unread":
        readAt = null;
        break;
      case "snooze":
        readAt = readAt ?? now;
        snoozedUntil = options.snoozedUntil ?? new Date(Date.parse(now) + 3_600_000).toISOString();
        break;
      case "unsnooze":
        snoozedUntil = null;
        break;
      case "dismiss":
        readAt = readAt ?? now;
        dismissedAt = now;
        snoozedUntil = null;
        break;
    }

    cachedStatement(
      db,
      `INSERT INTO smart_inbox_triage (member_id, source_type, source_id, read_at, dismissed_at, snoozed_until)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(member_id, source_type, source_id) DO UPDATE SET
         read_at = excluded.read_at,
         dismissed_at = excluded.dismissed_at,
         snoozed_until = excluded.snoozed_until`,
    ).run(memberId, sourceType, sourceId, readAt, dismissedAt, snoozedUntil);
  }
}
