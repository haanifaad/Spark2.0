import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/status/messaging";

export const messages = {
  "status.messaging.working": "Mee bezig…",
  "status.messaging.queued": "Even wachten tot een eerder verzoek klaar is. Het antwoord komt hier.",
  "status.messaging.busy": "Er wachten te veel verzoeken. Probeer het later opnieuw.",
  "status.messaging.requestRefused":
    "Een bericht van {name} heeft de agent niet bereikt, omdat er te veel verzoeken wachtten. Stuur het opnieuw als de agent vrij is.",
  "status.messaging.failed": "SPARK kon dit verzoek niet afronden. De SPARK-host heeft de details.",
  "status.messaging.stalled":
    "De agent liet lange tijd geen voortgang zien, dus SPARK heeft dit verzoek beëindigd. Stuur het bericht opnieuw.",
  "status.messaging.noAnswer": "SPARK is klaar zonder geschreven antwoord.",
  "status.messaging.noAgent": "Er kan hier nog geen agent antwoorden. Voeg de Slack-orchestrator toe in SPARK.",
  "status.messaging.delegated": "Een teamgenoot is ermee bezig. Het antwoord komt hier.",
  "status.messaging.delegatedBehindOtherWork":
    "Een teamgenoot begint eraan zodra het huidige werk klaar is. Het antwoord komt hier.",
  "status.messaging.delegatedTo": "Teamgenoot {agent} is ermee bezig. Het antwoord komt hier.",
  "status.messaging.delegatedToBusy":
    "Teamgenoot {agent} begint eraan zodra het huidige werk klaar is. Het antwoord komt hier.",
  "status.messaging.stopped": "Gestopt.",
  "status.messaging.stop": "Stop",
  "status.messaging.approvalTitle": "SPARK vraagt om goedkeuring om door te gaan.",
  "status.messaging.approvalTitleTeammate": "Teamgenoot {agent} vraagt om goedkeuring om door te gaan.",
  "status.messaging.approvalCommand": "Een opdracht uitvoeren",
  "status.messaging.approvalFileChange": "Bestanden wijzigen",
  "status.messaging.approvalPermissions": "Meer machtigingen krijgen",
  "status.messaging.approve": "Goedkeuren",
  "status.messaging.deny": "Weigeren",
  "status.messaging.approvedBy": "Goedgekeurd door {user}.",
  "status.messaging.deniedBy": "Geweigerd door {user}.",
  "status.messaging.answeredOnHost": "Beantwoord op de SPARK-host.",
  "status.messaging.requestInactive": "Dit verzoek is niet meer actief.",
  "status.messaging.onlyRequester": "Alleen {user} kan dit doen. De SPARK-host kan ook antwoorden.",
  "status.messaging.hostOnly": "Alleen de SPARK-host kan dit verzoek beantwoorden.",
  "status.messaging.filesSkipped": "Sommige bestanden zijn niet verstuurd: {names}.",
  "status.messaging.orchestratorName": "Slack-orchestrator",
  "status.messaging.orchestratorTitle": "Antwoordt in Slack en vraagt het team",
  "status.messaging.discordNoAgent":
    "Er kan hier nog geen agent antwoorden. Voeg de Discord-orchestrator toe in SPARK.",
  "status.messaging.discordOrchestratorName": "Discord-orchestrator",
  "status.messaging.discordOrchestratorTitle": "Antwoordt in Discord en vraagt het team",
  "status.messaging.integrationsSection": "Integraties",
  "status.messaging.signInReceived": "SPARK heeft de Slack-installatie ontvangen. Je kunt dit tabblad sluiten.",
  "status.messaging.signInUnknown": "SPARK heeft deze Slack-installatie niet gestart. Start hem opnieuw in SPARK.",
  "status.messaging.telegramNoAgent":
    "Er kan hier nog geen agent antwoorden. Open in SPARK Marktplaats > Apps > Telegram en klik op Agent toevoegen.",
  "status.messaging.telegramLinked":
    "SPARK is verbonden met deze chat. Noem {bot} of reageer op een bericht van SPARK om de agents iets te vragen.",
  "status.messaging.telegramNotLinked":
    "SPARK is niet verbonden met deze chat. Open de SPARK-app, ga naar Marktplaats → Apps → Telegram en kies 'Toevoegen aan een groep' of 'Open een directe chat' om te verbinden.",
  "status.messaging.telegramLinkTaken":
    "Een ander SPARK-account is verbonden met deze chat. Om hem met jouw SPARK te verbinden, verbreek je eerst de verbinding in het andere account: Marktplaats → Apps → Telegram → 'Verbreken'.",
  "status.messaging.telegramLinkLimit":
    "Deze SPARK-server heeft het maximale aantal Telegram-chats. Om deze chat te verbinden, verbreek je in SPARK de verbinding met een andere chat: Marktplaats → Apps → Telegram.",
  "status.messaging.telegramLinkExpired":
    "Deze link is verlopen of al gebruikt. Ga in SPARK naar Marktplaats → Apps → Telegram en kies opnieuw 'Open een directe chat' of 'Toevoegen aan een groep'.",
  "status.messaging.telegramLinkFailed":
    "SPARK kon deze chat niet verbinden. Wacht een paar minuten. Ga dan in SPARK naar Marktplaats → Apps → Telegram en kies opnieuw 'Toevoegen aan een groep' of 'Open een directe chat'.",
  "status.messaging.telegramLinkRefusedGroup":
    "SPARK kon deze groep niet verbinden. Mogelijke oorzaken: de link is verlopen, de SPARK-server heeft het maximale aantal chats, of een ander SPARK-account is verbonden met deze groep. Ga in SPARK naar Marktplaats → Apps → Telegram en kies opnieuw 'Toevoegen aan een groep'.",
  "status.messaging.telegramOrchestratorName": "Telegram-orchestrator",
  "status.messaging.telegramOrchestratorTitle": "Antwoordt in Telegram en vraagt het team",
  "status.messaging.whatsappGroupFailed": "Ik kon je verzoek niet voltooien.",
  "status.messaging.whatsappNoAgent":
    "Er kan hier nog geen agent antwoorden. Voeg de WhatsApp-orchestrator toe in SPARK.",
  "status.messaging.whatsappApprovalMenu": "Antwoord 1 om goed te keuren of 2 om te weigeren.",
  "status.messaging.whatsappStopMenu": "Antwoord “stop” om te stoppen.",
  "status.messaging.whatsappPairingCode":
    "Dit nummer antwoordt alleen mensen die de eigenaar heeft toegestaan. Geef de eigenaar deze code: {code}",
  "status.messaging.whatsappPairingApproved": "Je kunt nu verzoeken naar dit nummer sturen.",
  "status.messaging.whatsappOwnChat": "Bericht aan jezelf",
  "status.messaging.whatsappWelcomeOwn":
    "👋 *SPARK is verbonden*\n\nSchrijf hier om je agents iets te vragen. De WhatsApp Orchestrator antwoordt, of geeft het werk aan de juiste agent.\n\nStuur *stop* om een verzoek te stoppen.",
  "status.messaging.whatsappWelcomeDedicated":
    "👋 *SPARK is verbonden*\n\nDe mensen die je in SPARK toestaat, kunnen nu naar dit nummer schrijven. Een nieuw persoon krijgt een code: keur die goed in SPARK onder Verzoeken.\n\nStuur *stop* om een verzoek te stoppen.",
  "status.messaging.whatsappOtherSPARK":
    "Er is nog een SPARK aan dit WhatsApp-nummer gekoppeld, dus je kunt twee antwoorden krijgen. Open om dit op te lossen Gekoppelde apparaten in WhatsApp op je telefoon en log uit bij de SPARK die je niet gebruikt.",
  "status.messaging.whatsappPaused":
    "SPARK antwoordt hier 10 minuten niet: er kwamen te veel berichten in korte tijd. Als er nog een SPARK aan dit nummer is gekoppeld, open dan Gekoppelde apparaten in WhatsApp op je telefoon en log uit bij de SPARK die je niet gebruikt.",
  "status.messaging.whatsappNotDelivered":
    "WhatsApp heeft dit antwoord niet geaccepteerd, dus de persoon heeft het niet ontvangen.",
  "status.messaging.whatsappPartlyDelivered":
    "WhatsApp heeft dit antwoord niet volledig geaccepteerd, dus de persoon heeft maar een deel ontvangen.",
  "status.messaging.whatsappOrchestratorName": "WhatsApp-orchestrator",
  "status.messaging.whatsappOrchestratorTitle": "Antwoordt in WhatsApp en vraagt het team",
} as const satisfies PartialTranslation<typeof source>;
