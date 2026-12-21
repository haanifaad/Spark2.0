import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/messaging";

export const messages = {
  "messaging.help.invalid_token":
    "Slack artık bu çalışma alanında SPARK'u kabul etmiyor. Kaldırılmış olabilir. Çalışma alanını yeniden bağlayın.",
  "messaging.help.secret_storage_unavailable":
    "SPARK bu bilgisayardaki kayıtlı token'ları okuyamıyor. Çalışma alanının bağlantısını kesin, sonra yeniden bağlayın.",
  "messaging.help.relay_unavailable":
    "SPARK bu bilgisayarda Slack olaylarını alamıyor. Oturum açın, Sunucu ayarlarında bu bilgisayara bir ad verin ve SPARK'u açık tutun.",
  "messaging.help.not_linked": "Bu çalışma alanı bu sunucuya bağlı değil. Bağlamak için Yeniden bağlan'ı seçin.",
  "messaging.discordHelp.invalid_token":
    "Discord artık bu Discord sunucusunda SPARK'u kabul etmiyor. Kaldırılmış olabilir. Discord sunucusunu tekrar bağlayın.",
  "messaging.discordHelp.secret_storage_unavailable":
    "SPARK bu bilgisayardaki kayıtlı belirteçleri okuyamıyor. Discord sunucusu bağlantısını kesin, ardından tekrar bağlayın.",
  "messaging.discordHelp.relay_unavailable":
    "SPARK bu bilgisayarda Discord etkinliklerini alamıyor. Oturum açın, Sunucu ayarlarından bu bilgisayara bir ad verin ve SPARK'u açık tutun.",
  "messaging.discordHelp.not_linked":
    "Bu Discord sunucusu bu SPARK sunucusuna bağlı değil. Bağlamak için Yeniden bağlan'ı seçin.",
} as const satisfies PartialTranslation<typeof source>;
