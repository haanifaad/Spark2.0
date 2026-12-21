import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/mobile/share";

export const messages = {
  "mobile.share.signInTitle": "התחברות לצורך שיתוף",
  "mobile.share.signInDescription":
    "יש לסרוק את קוד ה-QR ב-SPARK במחשב. לאחר מכן אפשר לבחור את הסוכן או הערוץ שיקבלו את מה ששיתפת.",
  "mobile.share.reading": "קורא את מה ששיתפת…",
  "mobile.share.readFailedTitle": "לא ניתן לקרוא את התוכן ששותף",
  "mobile.share.readFailed": "SPARK לא הצליח לקרוא את מה ששיתפת. יש לשתף שוב.",
  "mobile.share.content": "לשיתוף",
  "mobile.share.footer": "הצ'אט נפתח כשהתוכן הזה בשדה ההודעה. דבר לא נשלח עד שתשלח.",
  "mobile.share.sendFooter": "SPARK שולח את זה ואז פותח את הצ'אט.",
  "mobile.share.lastUsed": "בשימוש לאחרונה",
  "mobile.share.noAgents": "אין סוכנים או ערוצים",
  "mobile.share.chooseAgent": "בחירת צ'אט",
  "mobile.share.action": "שיתוף עם {name}",
  "mobile.share.extension.send": "שליחה",
  "mobile.share.extension.footer": "SPARK שולח את זה עכשיו. האפליקציה לא נפתחת.",
  "mobile.share.extension.message": "הוספת הודעה",
  "mobile.share.extension.sending": "שולח אל {name}…",
  "mobile.share.extension.sent": "נשלח אל {name}",
  "mobile.share.extension.failed": "SPARK לא הצליח לשלוח. יש לפתוח את האפליקציה ולשלוח משם.",
  "mobile.share.extension.unconfirmed": "השרת לא אישר את ההודעה. יש לבדוק בצ'אט לפני שליחה חוזרת.",
  "mobile.share.extension.openApp": "פתיחת SPARK",
} as const satisfies PartialTranslation<typeof source>;
