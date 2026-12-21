import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/status/host";

export const messages = {
  "status.host.registered": "Cet SPARK est enregistré pour l’accès WebRTC.",
  "status.host.keyRotated": "Clé du serveur changée. Les appareils associés restent associés.",
  "status.host.identityUpdated": "Identité du serveur mise à jour.",
  "status.host.starting": "Démarrage de l’hôte WebRTC…",
  "status.host.ready": "Cet SPARK est prêt pour les connexions WebRTC.",
  "status.host.readyEmailSubject": "Votre serveur SPARK est prêt",
  "status.host.readyEmailTitle": "Votre serveur est prêt",
  "status.host.readyEmailInstructions":
    "Connectez-vous à SPARK avec cette adresse e-mail. Sélectionnez ensuite {name} dans votre liste de serveurs.",
  "status.host.readyEmailOpen": "Accéder à SPARK",
  "status.host.readyEmailHelp": "Besoin d’aide ? Répondez à cet e-mail.",
  "status.host.readyEmailFooter": "Vous avez reçu cet e-mail car vous avez commandé un serveur personnalisé.",
  "status.host.signalLost": "Les autres appareils ne peuvent pas joindre cet SPARK pour le moment. Il se reconnecte.",
  "status.host.stopping": "Passage de cet SPARK en mode privé…",
  "status.host.private": "Cet SPARK est privé.",
  "status.host.removed": "Cet SPARK a été retiré de votre compte. Publiez-le à nouveau pour le partager.",
} as const satisfies PartialTranslation<typeof source>;
