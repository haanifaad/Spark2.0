import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/status/messaging";

export const messages = {
  "status.messaging.working": "Wird bearbeitet…",
  "status.messaging.queued": "Wartet, bis eine frühere Anfrage fertig ist. Die Antwort erscheint hier.",
  "status.messaging.busy": "Zu viele Anfragen warten. Versuche es später erneut.",
  "status.messaging.requestRefused":
    "Eine Nachricht von {name} hat den Agenten nicht erreicht, weil zu viele Anfragen warteten. Sende sie erneut, wenn der Agent frei ist.",
  "status.messaging.failed": "SPARK konnte diese Anfrage nicht abschließen. Der SPARK-Host hat die Details.",
  "status.messaging.stalled":
    "Der Agent zeigte lange keinen Fortschritt, deshalb hat SPARK diese Anfrage beendet. Sende die Nachricht erneut.",
  "status.messaging.noAnswer": "SPARK wurde ohne schriftliche Antwort fertig.",
  "status.messaging.noAgent": "Hier kann noch kein Agent antworten. Füge den Slack Orchestrator in SPARK hinzu.",
  "status.messaging.delegated": "Ein Teamkollege arbeitet daran. Die Antwort erscheint hier.",
  "status.messaging.delegatedBehindOtherWork":
    "Ein Teamkollege beginnt damit, sobald er seine aktuelle Arbeit beendet hat. Die Antwort erscheint hier.",
  "status.messaging.delegatedTo": "Teamkollege {agent} arbeitet daran. Die Antwort erscheint hier.",
  "status.messaging.delegatedToBusy":
    "Teamkollege {agent} beginnt damit, sobald die aktuelle Arbeit beendet ist. Die Antwort erscheint hier.",
  "status.messaging.stopped": "Gestoppt.",
  "status.messaging.stop": "Stoppen",
  "status.messaging.approvalTitle": "SPARK bittet um Genehmigung, um fortzufahren.",
  "status.messaging.approvalTitleTeammate": "Teamkollege {agent} bittet um Genehmigung, um fortzufahren.",
  "status.messaging.approvalCommand": "Einen Befehl ausführen",
  "status.messaging.approvalFileChange": "Dateien ändern",
  "status.messaging.approvalPermissions": "Weitere Berechtigungen erhalten",
  "status.messaging.approve": "Genehmigen",
  "status.messaging.deny": "Ablehnen",
  "status.messaging.approvedBy": "Von {user} genehmigt.",
  "status.messaging.deniedBy": "Von {user} abgelehnt.",
  "status.messaging.answeredOnHost": "Auf dem SPARK-Host beantwortet.",
  "status.messaging.requestInactive": "Diese Anfrage ist nicht mehr aktiv.",
  "status.messaging.onlyRequester": "Nur {user} kann dies tun. Der SPARK-Host kann ebenfalls antworten.",
  "status.messaging.hostOnly": "Nur der SPARK-Host kann diese Anfrage beantworten.",
  "status.messaging.filesSkipped": "Einige Dateien wurden nicht gesendet: {names}.",
  "status.messaging.orchestratorName": "Slack Orchestrator",
  "status.messaging.orchestratorTitle": "Antwortet in Slack und fragt das Team",
  "status.messaging.discordNoAgent":
    "Hier kann noch kein Agent antworten. Füge den Discord Orchestrator in SPARK hinzu.",
  "status.messaging.discordOrchestratorName": "Discord Orchestrator",
  "status.messaging.discordOrchestratorTitle": "Antwortet in Discord und fragt das Team",
  "status.messaging.integrationsSection": "Integrationen",
  "status.messaging.signInReceived": "SPARK hat die Slack-Installation empfangen. Du kannst diesen Tab schließen.",
  "status.messaging.signInUnknown":
    "SPARK hat diese Slack-Installation nicht gestartet. Starte sie erneut in SPARK.",
  "status.messaging.telegramNoAgent":
    "Hier kann noch kein Agent antworten. Öffne in SPARK Marktplatz > Apps > Telegram und klicke auf Agenten hinzufügen.",
  "status.messaging.telegramLinked":
    "SPARK ist mit diesem Chat verbunden. Erwähne {bot} oder antworte auf eine Nachricht von SPARK, um die Agenten zu fragen.",
  "status.messaging.telegramNotLinked":
    "SPARK ist nicht mit diesem Chat verbunden. Öffne zum Verbinden die SPARK-App, gehe zu Marketplace → Apps → Telegram und wähle „Zu Gruppe hinzufügen“ oder „Direkten Chat öffnen“.",
  "status.messaging.telegramLinkTaken":
    "Ein anderes SPARK-Konto ist mit diesem Chat verbunden. Um ihn mit deinem SPARK zu verbinden, trenne ihn zuerst im anderen Konto: Marketplace → Apps → Telegram → „Trennen“.",
  "status.messaging.telegramLinkLimit":
    "Dieser SPARK-Server hat die maximale Anzahl an Telegram-Chats. Um diesen Chat zu verbinden, trenne in SPARK einen anderen Chat: Marketplace → Apps → Telegram.",
  "status.messaging.telegramLinkExpired":
    "Dieser Link ist abgelaufen oder wurde schon verwendet. Gehe in SPARK zu Marketplace → Apps → Telegram und wähle erneut „Direkten Chat öffnen“ oder „Zu Gruppe hinzufügen“.",
  "status.messaging.telegramLinkFailed":
    "SPARK konnte diesen Chat nicht verbinden. Warte ein paar Minuten. Gehe dann in SPARK zu Marketplace → Apps → Telegram und wähle erneut „Zu Gruppe hinzufügen“ oder „Direkten Chat öffnen“.",
  "status.messaging.telegramLinkRefusedGroup":
    "SPARK konnte diese Gruppe nicht verbinden. Mögliche Ursachen: Der Link ist abgelaufen, der SPARK-Server hat die maximale Anzahl an Chats, oder ein anderes SPARK-Konto ist mit dieser Gruppe verbunden. Gehe in SPARK zu Marketplace → Apps → Telegram und wähle erneut „Zu Gruppe hinzufügen“.",
  "status.messaging.telegramOrchestratorName": "Telegram-Orchestrator",
  "status.messaging.telegramOrchestratorTitle": "Antwortet in Telegram und fragt das Team",
  "status.messaging.whatsappGroupFailed": "Ich konnte deine Anfrage nicht abschließen.",
  "status.messaging.whatsappNoAgent":
    "Hier kann noch kein Agent antworten. Füge den WhatsApp-Orchestrator in SPARK hinzu.",
  "status.messaging.whatsappApprovalMenu": "Antworte 1 zum Genehmigen oder 2 zum Ablehnen.",
  "status.messaging.whatsappStopMenu": "Antworte „stop“, um zu stoppen.",
  "status.messaging.whatsappPairingCode":
    "Diese Nummer antwortet nur Personen, die ihr Besitzer zugelassen hat. Gib dem Besitzer diesen Code: {code}",
  "status.messaging.whatsappPairingApproved": "Du kannst jetzt Anfragen an diese Nummer senden.",
  "status.messaging.whatsappOwnChat": "Nachricht an dich selbst",
  "status.messaging.whatsappWelcomeOwn":
    "👋 *SPARK ist verbunden*\n\nSchreib hier, um deine Agenten zu fragen. Der WhatsApp Orchestrator antwortet oder gibt die Arbeit an den passenden Agenten.\n\nSende *stop*, um eine Anfrage zu stoppen.",
  "status.messaging.whatsappWelcomeDedicated":
    "👋 *SPARK ist verbunden*\n\nDie Personen, die du in SPARK erlaubst, können dieser Nummer jetzt schreiben. Eine neue Person bekommt einen Code: Genehmige ihn in SPARK unter Anfragen.\n\nSende *stop*, um eine Anfrage zu stoppen.",
  "status.messaging.whatsappOtherSPARK":
    "Ein anderer SPARK ist mit dieser WhatsApp-Nummer verknüpft, darum bekommst du vielleicht zwei Antworten. Öffne dazu in WhatsApp auf deinem Handy „Verknüpfte Geräte“ und melde den SPARK ab, den du nicht nutzt.",
  "status.messaging.whatsappPaused":
    "SPARK antwortet hier 10 Minuten lang nicht: In kurzer Zeit kamen zu viele Nachrichten. Wenn ein anderer SPARK mit dieser Nummer verknüpft ist, öffne in WhatsApp auf deinem Handy „Verknüpfte Geräte“ und melde den SPARK ab, den du nicht nutzt.",
  "status.messaging.whatsappNotDelivered":
    "WhatsApp hat diese Antwort nicht angenommen, daher hat die Person sie nicht erhalten.",
  "status.messaging.whatsappPartlyDelivered":
    "WhatsApp hat diese Antwort nicht vollständig angenommen, daher hat die Person nur einen Teil erhalten.",
  "status.messaging.whatsappOrchestratorName": "WhatsApp-Orchestrator",
  "status.messaging.whatsappOrchestratorTitle": "Antwortet in WhatsApp und fragt das Team",
} as const satisfies PartialTranslation<typeof source>;
