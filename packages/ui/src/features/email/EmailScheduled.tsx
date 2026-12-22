import type { EmailScheduledMessage } from "@spark/contracts/ipc";
import { Button, Clock3, Send, Trash2 } from "@spark/ui";
import { useText } from "@spark/ui/text";
import { For, Show } from "solid-js";
import { designKey } from "./EmailTemplateMenu";
import { snippetOf } from "./email-model";
import type { EmailViewState } from "./email-state";

export function ScheduledList(props: { view: EmailViewState }) {
  const { t, format } = useText();
  const items = () => props.view.scheduledMessages();
  const selectedId = () => props.view.selectedScheduled()?.id ?? null;

  return (
    <div class="email-rows" role="listbox" aria-label={t("email.place.scheduled")}>
      <Show
        when={items().length > 0}
        fallback={
          <div class="email-empty-list">
            <Clock3 aria-hidden="true" />
            <p>{t("email.scheduled.empty")}</p>
          </div>
        }
      >
        <For each={items()} keyed={(item) => item.id}>
          {(item) => {
            const m = item();
            const current = () => m.id === selectedId();
            const target = () => (m.to[0] ? m.to.join(", ") : m.from);
            const when = () =>
              format.date(new Date(m.sendAt), {
                month: "short",
                day: "numeric",
                hour: "numeric",
                minute: "2-digit",
              });
            return (
              <div class="email-row-wrap">
                <div
                  role="option"
                  tabindex={0}
                  aria-selected={current() ? "true" : "false"}
                  class="email-row"
                  data-selected={current() ? "" : undefined}
                  onClick={() => props.view.selectScheduled(m.id)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      props.view.selectScheduled(m.id);
                    }
                  }}
                >
                  <div class="email-row-line">
                    <span class="email-row-from">{target()}</span>
                    <div class="email-row-when">
                      <Show when={m.error}>
                        <span class="email-scheduled-failed">{t("email.scheduled.failedBadge")}</span>
                      </Show>
                      <span class="email-row-time">{when()}</span>
                    </div>
                  </div>
                  <div class="email-row-line">
                    <span class="email-row-subject">{m.subject || t("email.scheduled.noSubject")}</span>
                  </div>
                  <div class="email-row-line">
                    <span class="email-row-preview">{snippetOf(m.text)}</span>
                  </div>
                </div>
              </div>
            );
          }}
        </For>
      </Show>
    </div>
  );
}

export function ScheduledPane(props: { view: EmailViewState; item: EmailScheduledMessage }) {
  const { t, format } = useText();
  const formattedTime = () =>
    format.date(new Date(props.item.sendAt), {
      weekday: "short",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });

  return (
    <div class="email-reading">
      <div class="email-reading-scroll">
        <header class="email-scheduled-head">
          <div class="email-scheduled-meta">
            <h3 class="email-scheduled-subject">{props.item.subject || t("email.scheduled.noSubject")}</h3>
            <p class="email-scheduled-time">
              <Clock3 aria-hidden="true" />
              <span>{t("email.scheduled.sendFor", { when: formattedTime() })}</span>
            </p>
            <Show when={props.item.error}>
              {(error) => (
                <p class="email-composer-error" role="alert">
                  {error()}
                </p>
              )}
            </Show>
            <dl class="email-scheduled-people">
              <div>{t("email.scheduled.to", { addresses: props.item.to.join(", ") })}</div>
              <Show when={props.item.cc.length > 0}>
                <div>{t("email.scheduled.cc", { addresses: props.item.cc.join(", ") })}</div>
              </Show>
              <Show when={(props.item.bcc?.length ?? 0) > 0}>
                <div>{t("email.scheduled.bcc", { addresses: (props.item.bcc ?? []).join(", ") })}</div>
              </Show>
            </dl>
          </div>
          <div class="email-scheduled-actions">
            <Button
              size="sm"
              type="button"
              onClick={() => void props.view.model.sendScheduledNow(props.item.id)}
            >
              <Send aria-hidden="true" />
              {t("email.scheduled.sendNow")}
            </Button>
            <Button
              size="sm"
              variant="outline"
              type="button"
              onClick={async () => {
                const draft = props.item;
                await props.view.model.cancelScheduled(draft.id);
                props.view.openDraft({
                  accountId: draft.accountId,
                  from: draft.from,
                  to: [...draft.to],
                  cc: [...draft.cc],
                  bcc: [...(draft.bcc ?? [])],
                  subject: draft.subject,
                  text: draft.text,
                  template: draft.template ? { key: designKey(draft.template.design), style: draft.template } : null,
                  attachments: [],
                });
              }}
            >
              {t("email.scheduled.editDraft")}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              type="button"
              onClick={() => void props.view.model.cancelScheduled(props.item.id)}
            >
              <Trash2 aria-hidden="true" />
              {t("email.scheduled.cancel")}
            </Button>
          </div>
        </header>
        <div class="email-scheduled-body">{props.item.text}</div>
      </div>
    </div>
  );
}
