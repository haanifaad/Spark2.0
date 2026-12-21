import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/computerUse";

export const messages = {
  "computerUse.permission.screenRecording.title": "Ekran Kaydı",
  "computerUse.permission.screenRecording.description": "SPARK'a uygulama pencerelerini görme imkânı verir.",
  "computerUse.permission.screenRecording.stillMissing":
    "Anahtar zaten açıksa SPARK'u − ile Ekran ve Sistem Ses Kaydı'ndan kaldırıp yeniden ekleyin. Ardından SPARK'u yeniden başlatın.",
  "computerUse.permission.screenRecording.pane": "Ekran ve Sistem Ses Kaydı",
  "computerUse.permission.accessibility.title": "Erişilebilirlik",
  "computerUse.permission.accessibility.description": "SPARK'a tıklama ve yazma imkânı verir.",
  "computerUse.permission.accessibility.stillMissing":
    "Anahtar zaten açıksa SPARK'u − ile Erişilebilirlik'ten kaldırıp yeniden ekleyin.",
  "computerUse.permission.accessibility.pane": "Erişilebilirlik",
  "computerUse.error.check": "SPARK, Bilgisayar Kullanımı'nı kontrol edemedi.",
  "computerUse.error.openSettings": "SPARK, Sistem Ayarları'nı açamadı.",
  "computerUse.error.startDriver": "Bilgisayar Kullanımı sürücüsü SPARK tarafından başlatılamadı.",
  "computerUse.checkAgain": "Yeniden kontrol et",
  "computerUse.checking": "Bilgisayar Kullanımı kontrol ediliyor",
  "computerUse.unavailable.title": "Bilgisayar Kullanımı henüz kullanılamıyor",
  "computerUse.permissions.title": "Sistem izinleri",
  "computerUse.permissions.description": "İzinleri macOS yönetir.",
  "computerUse.browserProfileAccess.title": "Oturum açılmış tarayıcı profillerini kullan",
  "computerUse.browserProfileAccess.description":
    "Bu bilgisayarı kullanma izni olan tüm ajanlar, uzaktan hata ayıklama yoluyla Chrome ve desteklenen diğer tarayıcılardaki hesaplarınıza erişebilir. Bu ayarı değiştirmek bilgisayar kullanımı özelliğini yeniden başlatır.",
  "computerUse.ready.title": "Bilgisayar Kullanımı kullanıma hazır",
  "computerUse.ready.description":
    "SPARK bu bilgisayardaki uygulamaları görebilir ve onlarla etkileşebilir. Bu sistem ek izin istemez.",
  "computerUse.limited.title": "Bilgisayar Kullanımı bu masaüstünde sınırlı",
  "computerUse.openSettingsFailed.title": "Sistem Ayarları açılamıyor",
  "computerUse.restartRequired.title": "Yeniden başlatma gerekli",
  "computerUse.restartRequired.description":
    "macOS hâlâ tıklamayı ve yazmayı engelliyor. Yeniden başlattıktan sonra yine olursa SPARK'u Erişilebilirlik'ten kaldırıp yeniden ekleyin.",
  "computerUse.restartRequired.action": "SPARK'u yeniden başlat",
  "computerUse.compact.title": "Bilgisayar Kullanımını etkinleştir",
  "computerUse.compact.description":
    "SPARK'un bu bilgisayardaki uygulamaları görmesine ve onlarla etkileşmesine izin verin.",
  "computerUse.granted": "İzin verildi",
  "computerUse.opening": "Açılıyor…",
  "computerUse.manage": "Yönet",
  "computerUse.grant": "Erişim ver",
  "computerUse.manageLabel": "{permission} iznini düzenle",
  "computerUse.grantLabel": "{permission} için izin ver",
  "computerUse.help.title": "{permission} iznini açın",
  "computerUse.help.enabled": "{permission} açık",
  "computerUse.help.enableApp": "{name} yanındaki anahtarı açın.",
  "computerUse.help.ifMissing": "Uygulama yoksa listeye sürükleyin.",
  "computerUse.help.select": "Alan seçmek için {shortcut} tuşlarına basın.",
  "computerUse.help.reopen": "macOS isterse {name} uygulamasını kapatıp yeniden açın.",
  "computerUse.help.dragLabel": "{name} uygulamasını Sistem Ayarları'na sürükleyin veya Finder'da göstermek için basın",
  "computerUse.help.showInFinder": "Finder'da göster",
  "computerUse.help.revealFailed": "Finder'da uygulama gösterilemedi.",
  "computerUse.help.dragFailed": "Uygulamayı sürükleme başarısız oldu.",
  "computerUse.highlight.working": "SPARK şu anda {title} üzerinde çalışıyor",
} as const satisfies PartialTranslation<typeof source>;
