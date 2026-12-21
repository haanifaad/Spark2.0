import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/status/messaging";

export const messages = {
  "status.messaging.working": "En cours…",
  "status.messaging.queued": "En attente de la fin d’une demande précédente. La réponse arrivera ici.",
  "status.messaging.busy": "Trop de demandes sont en attente. Réessayez plus tard.",
  "status.messaging.requestRefused":
    "Un message de {name} n’a pas atteint l’agent, car trop de demandes étaient en attente. Renvoyez-le quand l’agent sera libre.",
  "status.messaging.failed": "SPARK n’a pas pu terminer cette demande. L’hôte SPARK dispose des détails.",
  "status.messaging.stalled":
    "L’agent n’a montré aucun progrès pendant longtemps, donc SPARK a arrêté cette demande. Envoyez le message à nouveau.",
  "status.messaging.noAnswer": "SPARK a terminé sans réponse écrite.",
  "status.messaging.noAgent": "Aucun agent ne peut encore répondre ici. Ajoutez l’Orchestrateur Slack dans SPARK.",
  "status.messaging.delegated": "Un coéquipier s’en occupe. La réponse arrivera ici.",
  "status.messaging.delegatedBehindOtherWork":
    "Un coéquipier s’en occupera dès qu’il aura fini sa tâche en cours. La réponse arrivera ici.",
  "status.messaging.delegatedTo": "Le coéquipier {agent} s’en occupe. La réponse arrivera ici.",
  "status.messaging.delegatedToBusy":
    "Le coéquipier {agent} s’en occupera dès la fin de sa tâche en cours. La réponse arrivera ici.",
  "status.messaging.stopped": "Arrêté.",
  "status.messaging.stop": "Arrêter",
  "status.messaging.approvalTitle": "SPARK demande une approbation pour continuer.",
  "status.messaging.approvalTitleTeammate": "Le coéquipier {agent} demande une approbation pour continuer.",
  "status.messaging.approvalCommand": "Exécuter une commande",
  "status.messaging.approvalFileChange": "Modifier des fichiers",
  "status.messaging.approvalPermissions": "Obtenir plus d’autorisations",
  "status.messaging.approve": "Approuver",
  "status.messaging.deny": "Refuser",
  "status.messaging.approvedBy": "Approuvé par {user}.",
  "status.messaging.deniedBy": "Refusé par {user}.",
  "status.messaging.answeredOnHost": "Réponse donnée sur l’hôte SPARK.",
  "status.messaging.requestInactive": "Cette demande n’est plus active.",
  "status.messaging.onlyRequester": "Seul {user} peut faire cela. L’hôte SPARK peut aussi répondre.",
  "status.messaging.hostOnly": "Seul l’hôte SPARK peut répondre à cette demande.",
  "status.messaging.filesSkipped": "Certains fichiers n’ont pas été envoyés : {names}.",
  "status.messaging.orchestratorName": "Orchestrateur Slack",
  "status.messaging.orchestratorTitle": "Répond dans Slack et consulte l’équipe",
  "status.messaging.discordNoAgent":
    "Aucun agent ne peut encore répondre ici. Ajoutez l’Orchestrateur Discord dans SPARK.",
  "status.messaging.discordOrchestratorName": "Orchestrateur Discord",
  "status.messaging.discordOrchestratorTitle": "Répond dans Discord et consulte l’équipe",
  "status.messaging.integrationsSection": "Intégrations",
  "status.messaging.signInReceived": "SPARK a reçu l’installation Slack. Vous pouvez fermer cet onglet.",
  "status.messaging.signInUnknown": "SPARK n’a pas lancé cette installation Slack. Relancez-la dans SPARK.",
  "status.messaging.telegramNoAgent":
    "Aucun agent ne peut encore répondre ici. Dans SPARK, ouvrez Marketplace > Apps > Telegram et cliquez sur Ajouter un agent.",
  "status.messaging.telegramLinked":
    "SPARK est connecté à cette discussion. Mentionnez {bot} ou répondez à un message d’SPARK pour solliciter les agents.",
  "status.messaging.telegramNotLinked":
    "SPARK n’est pas connecté à cette discussion. Pour le connecter, ouvrez l’app SPARK, allez dans Marketplace → Apps → Telegram et sélectionnez « Ajouter à un groupe » ou « Discuter en privé ».",
  "status.messaging.telegramLinkTaken":
    "Un autre compte SPARK est connecté à cette discussion. Pour la connecter à votre SPARK, déconnectez-la d’abord dans l’autre compte : Marketplace → Apps → Telegram → « Déconnecter ».",
  "status.messaging.telegramLinkLimit":
    "Ce serveur SPARK a atteint le nombre maximal de discussions Telegram. Pour connecter cette discussion, déconnectez-en une autre dans SPARK : Marketplace → Apps → Telegram.",
  "status.messaging.telegramLinkExpired":
    "Ce lien a expiré ou a déjà été utilisé. Dans SPARK, allez dans Marketplace → Apps → Telegram et sélectionnez à nouveau « Discuter en privé » ou « Ajouter à un groupe ».",
  "status.messaging.telegramLinkFailed":
    "SPARK n’a pas pu connecter cette discussion. Attendez quelques minutes. Ensuite, dans SPARK, allez dans Marketplace → Apps → Telegram et sélectionnez à nouveau « Ajouter à un groupe » ou « Discuter en privé ».",
  "status.messaging.telegramLinkRefusedGroup":
    "SPARK n’a pas pu connecter ce groupe. Causes possibles : le lien a expiré, le serveur SPARK a atteint le nombre maximal de discussions, ou un autre compte SPARK est connecté à ce groupe. Dans SPARK, allez dans Marketplace → Apps → Telegram et sélectionnez à nouveau « Ajouter à un groupe ».",
  "status.messaging.telegramOrchestratorName": "Orchestrateur Telegram",
  "status.messaging.telegramOrchestratorTitle": "Répond dans Telegram et consulte l’équipe",
  "status.messaging.whatsappGroupFailed": "Je n’ai pas pu traiter votre demande.",
  "status.messaging.whatsappNoAgent":
    "Aucun agent ne peut encore répondre ici. Ajoutez l’Orchestrateur WhatsApp dans SPARK.",
  "status.messaging.whatsappApprovalMenu": "Répondez 1 pour approuver ou 2 pour refuser.",
  "status.messaging.whatsappStopMenu": "Répondez « stop » pour arrêter.",
  "status.messaging.whatsappPairingCode":
    "Ce numéro répond uniquement aux personnes autorisées par son propriétaire. Donnez ce code au propriétaire : {code}",
  "status.messaging.whatsappPairingApproved": "Vous pouvez maintenant envoyer des demandes à ce numéro.",
  "status.messaging.whatsappOwnChat": "Message à vous-même",
  "status.messaging.whatsappWelcomeOwn":
    "👋 *SPARK est connecté*\n\nÉcrivez ici pour poser vos questions à vos agents. Le WhatsApp Orchestrator répond, ou confie le travail au bon agent.\n\nEnvoyez *stop* pour arrêter une demande.",
  "status.messaging.whatsappWelcomeDedicated":
    "👋 *SPARK est connecté*\n\nLes personnes que vous autorisez dans SPARK peuvent maintenant écrire à ce numéro. Une nouvelle personne reçoit un code : approuvez-le dans SPARK, sous Demandes.\n\nEnvoyez *stop* pour arrêter une demande.",
  "status.messaging.whatsappOtherSPARK":
    "Un autre SPARK est associé à ce numéro WhatsApp, vous pouvez donc recevoir deux réponses. Pour corriger cela, ouvrez Appareils connectés dans WhatsApp sur votre téléphone et déconnectez l’SPARK que vous n’utilisez pas.",
  "status.messaging.whatsappPaused":
    "SPARK ne répond plus ici pendant 10 minutes : trop de messages sont arrivés en peu de temps. Si un autre SPARK est associé à ce numéro, ouvrez Appareils connectés dans WhatsApp sur votre téléphone et déconnectez l’SPARK que vous n’utilisez pas.",
  "status.messaging.whatsappNotDelivered": "WhatsApp n’a pas accepté cette réponse, la personne ne l’a donc pas reçue.",
  "status.messaging.whatsappPartlyDelivered":
    "WhatsApp n’a pas accepté toute cette réponse, la personne n’en a donc reçu qu’une partie.",
  "status.messaging.whatsappOrchestratorName": "Orchestrateur WhatsApp",
  "status.messaging.whatsappOrchestratorTitle": "Répond dans WhatsApp et consulte l’équipe",
} as const satisfies PartialTranslation<typeof source>;
