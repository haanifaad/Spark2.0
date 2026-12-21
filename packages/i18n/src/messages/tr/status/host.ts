import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/status/host";

export const messages = {
  "status.host.registered": "Bu SPARK, WebRTC üzerinden erişim için kaydedildi.",
  "status.host.keyRotated": "Sunucu anahtarı değiştirildi. Eşlenmiş cihazlar eşli kalır.",
  "status.host.identityUpdated": "Sunucunun kimliği yenilendi.",
  "status.host.starting": "WebRTC ana makinesi açılıyor…",
  "status.host.ready": "Bu SPARK, WebRTC bağlantılarını kabul etmeye hazır.",
  "status.host.readyEmailSubject": "SPARK sunucunuz hazır",
  "status.host.readyEmailTitle": "Sunucunuz hazır",
  "status.host.readyEmailInstructions":
    "Bu e-posta adresiyle SPARK’a giriş yapın. Ardından sunucu listenizden {name} adlı sunucuyu seçin.",
  "status.host.readyEmailOpen": "SPARK’a git",
  "status.host.readyEmailHelp": "Yardıma mı ihtiyacınız var? Bu e-postayı yanıtlayın.",
  "status.host.readyEmailFooter": "Özel bir sunucu sipariş ettiğiniz için bu e-postayı aldınız.",
  "status.host.signalLost": "Diğer cihazlar şu anda bu SPARK'a ulaşamıyor. Yeniden bağlanıyor.",
  "status.host.stopping": "Bu SPARK özel yapılıyor…",
  "status.host.private": "Bu SPARK özel.",
  "status.host.removed": "Bu SPARK hesabınızdan kaldırıldı. Paylaşmak için yeniden yayımlayın.",
} as const satisfies PartialTranslation<typeof source>;
