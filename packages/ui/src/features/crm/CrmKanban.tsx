import { Badge, Button, NativeSelect } from "@spark/ui";
import { useText } from "@spark/ui/text";
import { createMemo, createSignal, For, Show } from "solid-js";
import { payState } from "./crm-model";
import type { CrmViewModel } from "./crm-state";

const STAGE_SELECT_STYLE = {
  height: "26px",
  "font-size": "var(--spark-text-xs)",
  "border-radius": "var(--spark-radius-sm)",
  border: "1px solid var(--border)",
  background: "var(--popover, var(--background))",
  color: "var(--foreground, inherit)",
  padding: "0 6px",
  "max-width": "100%",
} as const;

export function CrmKanban(props: { crm: CrmViewModel }) {
  const { t } = useText();
  const [boardError, setBoardError] = createSignal<string | null>(null);
  const statuses = () => props.crm.statuses();

  const latePaymentsByCustomer = createMemo(() => {
    const map = new Map<string, (typeof props.crm.data extends () => infer D ? D extends { open: readonly (infer P)[] } ? P : never : never)[]>();
    const today = props.crm.today();
    for (const payment of props.crm.data().open) {
      if (payState(payment, today) === "late") {
        const list = map.get(payment.customerId) ?? [];
        list.push(payment);
        map.set(payment.customerId, list);
      }
    }
    return map;
  });

  const filteredCustomers = createMemo(() => {
    const q = props.crm.view.query.trim().toLowerCase();
    return props.crm.customers().filter((customer) => {
      if (!q) return true;
      return `${customer.name} ${customer.contactEmail ?? ""} ${customer.domain ?? ""} ${customer.notes ?? ""}`.toLowerCase().includes(q);
    });
  });

  const ungroupedCustomers = createMemo(() => {
    const known = new Set(statuses().map((s) => s.id));
    return filteredCustomers().filter((c) => !c.statusId || !known.has(c.statusId));
  });

  async function moveCustomer(customerId: string, statusId: string): Promise<void> {
    const customer = props.crm.customer(customerId);
    if (!customer || customer.statusId === statusId) return;
    setBoardError(null);
    try {
      await props.crm.updateCustomer(customer, { statusId });
    } catch (err) {
      setBoardError(err instanceof Error ? err.message : "Could not update customer stage.");
    }
  }

  return (
    <div style={{ padding: "16px", overflow: "auto", height: "100%", "min-width": 0 }}>
      <Show when={boardError()}>
        {(err) => (
          <div role="alert" style={{ "margin-bottom": "10px", "font-size": "var(--spark-text-xs)", color: "var(--destructive, #f87171)" }}>
            {err()}
          </div>
        )}
      </Show>
      <div
        style={{
          display: "grid",
          "grid-template-columns": "repeat(auto-fit, minmax(250px, 1fr))",
          gap: "12px",
          "align-items": "start",
        }}
      >
        <For each={statuses()}>
          {(status) => {
            const items = createMemo(() => filteredCustomers().filter((c) => c.statusId === status.id));
            return (
              <div
                style={{
                  border: "1px solid var(--border, rgba(255,255,255,0.1))",
                  "border-radius": "var(--spark-radius-md)",
                  background: "var(--surface-1, rgba(255,255,255,0.02))",
                  padding: "10px",
                  display: "grid",
                  gap: "8px",
                }}
              >
                <div style={{ display: "flex", "justify-content": "space-between", "align-items": "center" }}>
                  <span style={{ "font-weight": 600, "font-size": "var(--spark-text-sm)" }}>
                    {props.crm.statusText(status.id) || status.label}
                  </span>
                  <Badge variant="outline">{items().length}</Badge>
                </div>

                <For each={items()}>
                  {(customer) => {
                    const lateList = () => latePaymentsByCustomer().get(customer.id) ?? [];
                    return (
                      <div
                        style={{
                          padding: "10px",
                          "border-radius": "var(--spark-radius-md)",
                          border: "1px solid var(--border, rgba(255,255,255,0.08))",
                          background: "var(--surface-2, rgba(255,255,255,0.04))",
                          display: "grid",
                          gap: "6px",
                        }}
                      >
                        <div style={{ display: "flex", "justify-content": "space-between", "align-items": "center", gap: "6px" }}>
                          <span style={{ "font-weight": 600, "font-size": "var(--spark-text-sm)" }}>{customer.name}</span>
                          <Show when={lateList().length > 0}>
                            <Badge variant="default">{lateList().length} late</Badge>
                          </Show>
                        </div>
                        <Show when={customer.contactEmail}>
                          {(email) => <span style={{ "font-size": "var(--spark-text-xs)", opacity: 0.7 }}>{email()}</span>}
                        </Show>
                        <div style={{ display: "flex", gap: "4px", "flex-wrap": "wrap", "align-items": "center" }}>
                          <NativeSelect
                            aria-label={`Stage for ${customer.name}`}
                            value={customer.statusId ?? ""}
                            onChange={(e) => {
                              const next = e.currentTarget.value;
                              if (next) void moveCustomer(customer.id, next);
                            }}
                            style={STAGE_SELECT_STYLE}
                          >
                            <For each={statuses()}>
                              {(option) => <option value={option.id}>{option.label}</option>}
                            </For>
                          </NativeSelect>
                          <Show when={lateList()[0]}>
                            {(latePayment) => (
                              <Button
                                type="button"
                                size="xs"
                                variant="secondary"
                                onClick={() => void props.crm.draftReminder(latePayment())}
                              >
                                {t("crm.tab.payments")} follow-up
                              </Button>
                            )}
                          </Show>
                        </div>
                      </div>
                    );
                  }}
                </For>
              </div>
            );
          }}
        </For>

        <Show when={ungroupedCustomers().length > 0}>
          <div
            style={{
              border: "1px solid var(--border, rgba(255,255,255,0.1))",
              "border-radius": "var(--spark-radius-md)",
              padding: "10px",
              display: "grid",
              gap: "8px",
            }}
          >
            <div style={{ display: "flex", "justify-content": "space-between", "align-items": "center" }}>
              <span style={{ "font-weight": 600, "font-size": "var(--spark-text-sm)" }}>Unassigned</span>
              <Badge variant="outline">{ungroupedCustomers().length}</Badge>
            </div>
            <For each={ungroupedCustomers()}>
              {(customer) => (
                <div style={{ padding: "8px", "border-radius": "var(--spark-radius-sm)", border: "1px solid var(--border, rgba(255,255,255,0.08))" }}>
                  <div style={{ "font-weight": 600, "font-size": "var(--spark-text-sm)" }}>{customer.name}</div>
                  <NativeSelect
                    aria-label={`Assign stage for ${customer.name}`}
                    value=""
                    onChange={(e) => {
                      if (e.currentTarget.value) void moveCustomer(customer.id, e.currentTarget.value);
                    }}
                    style={{ ...STAGE_SELECT_STYLE, "margin-top": "6px" }}
                  >
                    <option value="">Assign stage…</option>
                    <For each={statuses()}>{(s) => <option value={s.id}>{s.label}</option>}</For>
                  </NativeSelect>
                </div>
              )}
            </For>
          </div>
        </Show>
      </div>
    </div>
  );
}
