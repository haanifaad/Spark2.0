import type { CrmCustomer, CrmPayment } from "@spark/contracts/ipc";
import type { TextValue } from "@spark/ui/text";
import { formatDay, formatMoney } from "./crm-model";

export interface CrmPaymentReminderDraft {
  paymentId: string;
  customerName: string;
  to: string;
  subject: string;
  body: string;
}

export function buildPaymentReminderDraft(
  payment: CrmPayment,
  customer: CrmCustomer | undefined,
  text: Pick<TextValue, "t" | "format">,
): CrmPaymentReminderDraft {
  const { t, format } = text;
  const to = customer?.billingEmail.trim() || customer?.contactEmail.trim() || "";
  const customerName = customer?.name.trim() || "";
  const recipientName = customer?.contactName.trim() || customerName;
  const invoice = t("crm.payment.invoice", { number: payment.number });
  const amount = formatMoney(format, payment.amountMinor, payment.currency);
  const dueDate = formatDay(format, payment.dueOn);
  const subject = t("crm.reminder.subject", { invoice, amount });
  const body = recipientName
    ? t("crm.reminder.bodyNamed", { name: recipientName, invoice, label: payment.label, amount, dueDate })
    : t("crm.reminder.body", { invoice, label: payment.label, amount, dueDate });
  return { paymentId: payment.id, customerName, to, subject, body };
}
