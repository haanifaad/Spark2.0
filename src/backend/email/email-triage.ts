import type {
  EmailCrmSuggestion,
  EmailTriageItemInput,
  EmailTriageLabel,
  EmailTriageResult,
} from "@spark/contracts/team-protocol/spark-features-v1";

const URGENT_RE = /\b(urgent|asap|outage|down|incident|failed payment|overdue|security|breach|action required)\b/iu;
const RECEIPT_RE = /\b(invoice|receipt|payment received|order #|transaction|billing statement|charged)\b/iu;
const NEWSLETTER_RE = /\b(unsubscribe|newsletter|weekly digest|view in browser|manage preferences)\b/iu;
const REPLY_RE = /(\?|can you|could you|please confirm|let me know|thoughts\?|schedule|meeting|follow up|renew)/iu;
const FREE_DOMAINS = new Set(["gmail.com", "yahoo.com", "hotmail.com", "outlook.com", "icloud.com", "proton.me"]);

function inferCompany(fromEmail: string): string | null {
  const domain = fromEmail.split("@")[1]?.toLowerCase().trim() ?? "";
  if (!domain || FREE_DOMAINS.has(domain)) return null;
  const host = domain.split(".")[0];
  if (!host) return null;
  return host.charAt(0).toUpperCase() + host.slice(1);
}

export function classifyEmailBatch(items: readonly EmailTriageItemInput[]): EmailTriageResult[] {
  return items.map((item) => {
    const combined = `${item.subject}\n${item.snippet}`;
    let label: EmailTriageLabel = "fyi";
    let priorityScore = 30;
    let suggestedReply: string | null = null;
    let crmSuggestion: EmailCrmSuggestion | null = null;

    if (URGENT_RE.test(combined)) {
      label = "urgent";
      priorityScore = 95;
      suggestedReply = `Hi ${item.fromName || "there"},\n\nThank you for flagging this. I am reviewing "${item.subject}" right now and will share an update shortly.\n`;
    } else if (RECEIPT_RE.test(combined)) {
      label = "receipt";
      priorityScore = 20;
    } else if (NEWSLETTER_RE.test(combined)) {
      label = "newsletter";
      priorityScore = 10;
    } else if (REPLY_RE.test(combined)) {
      label = "reply-needed";
      priorityScore = 75;
      suggestedReply = `Hi ${item.fromName || "there"},\n\nThanks for reaching out regarding "${item.subject}". Here is a quick follow-up:\n`;
    }

    const company = inferCompany(item.fromEmail);
    if ((label === "urgent" || label === "reply-needed") && item.fromEmail.includes("@")) {
      crmSuggestion = {
        name: item.fromName || item.fromEmail.split("@")[0] || item.fromEmail,
        email: item.fromEmail,
        company,
        note: `Triage (${label}): ${item.subject}`,
      };
    }

    return {
      id: item.id,
      label,
      priorityScore,
      summary: item.snippet.slice(0, 180) || item.subject,
      suggestedReply,
      crmSuggestion,
    };
  });
}
