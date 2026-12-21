import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/error/update";

export const messages = {
  "error.update.unsupported": "Güncellemeler, kurulu masaüstü sürümlerinde kullanılabilir.",
  "error.update.notReady": "Kurulmaya hazır bir güncelleme yok.",
  "error.update.restartFailed": "SPARK, güncellemeyi kurmak için yeniden başlatılamadı.",
  "error.update.downloadStalled": "Güncelleme indirmesi yanıt vermeyi bıraktı. Tekrar deneyin.",
  "error.update.downloadStopped":
    "Güncelleme indirmesi durdu. İnternet bağlantısını kontrol edin, ardından yeniden deneyin.",
  "error.update.installFailed": "Güncelleme kurulamadı. SPARK'tan çıkıp yeniden açın, sonra tekrar deneyin.",
  "error.update.notInstalled": "Son yeniden başlatma güncellemeyi yüklemedi. Tekrar denemek için yeniden başlatın.",
  "error.update.notInstalledAgain":
    "Güncelleme yine yüklenmedi. İndirme sayfasını açmak için yeniden başlatın ve SPARK'u oradan yükleyin.",
  "error.update.needsAdministrator":
    "macOS, SPARK'u değiştirmek için yönetici parolası istediğinden SPARK güncellemeyi kendisi yükleyemedi. Bu bilgisayarda Yeniden başlat'a tıklayın, ardından parolayı girin.",
  "error.update.downloadFailed": "Güncelleme indirilemedi. Yeniden deneyin.",
  "error.update.signatureNotConfirmed":
    "SPARK güncellemeyi doğrulayamadı. Tekrar deneyin. Bu hata sürerse SPARK'u openbot.run/download adresinden indirin.",
  "error.update.checkFailed": "Güncellemeler denetlenemedi. Tekrar deneyin.",
  "error.update.checkStalled": "Güncelleme denetimi yanıt vermeyi durdurdu. Tekrar deneyin.",
  "error.update.checkOffline": "Güncelleme hizmetine ulaşılamadı. İnternet bağlantınızı kontrol edip tekrar deneyin.",
  "error.update.checkUnavailable":
    "Güncelleme hizmeti yanıt vermedi. SPARK birkaç dakika içinde kendiliğinden yeniden dener.",
  "error.update.checkNoRelease":
    "Bu platform için yayımlanmış bir güncelleme bulunamadı. SPARK birkaç dakika içinde kendiliğinden yeniden dener.",
  "error.update.managedByNix": "Bu SPARK kopyasının güncellemelerini Nix yükler. Nix ile güncelleyin.",
  "error.update.managedByHost":
    "Bu Mac'teki güncellemeleri ana makine kurar. Güncelleme, ana makinenin bakımı çalışana kadar hazır bekler.",
  "error.update.siblingSession":
    "Bu uygulamadan başka bir SPARK oturumu hâlâ çalışıyor. Önce diğer tüm macOS kullanıcı hesaplarında SPARK'u durdurun, sonra güncellemeyi yeniden kurun.",
  "error.update.siblingSessionSameAccount":
    "Bu kullanıcı hesabında başka bir SPARK işlemi hâlâ çalışıyor. Bu işlemi kapatın, ardından güncellemeyi tekrar yükleyin.",
  "error.update.siblingCheckFailed": "Diğer SPARK oturumları doğrulanamadı. Kurmadan önce tekrar deneyin.",
  "error.update.readOnlyLocation":
    "SPARK bu konumdan güncelleme yükleyemez. SPARK'tan çıkın. Finder'da SPARK'u Uygulamalar klasörüne sürükleyin (zaten oradaysa dışarı sürükleyip geri koyun). Ardından SPARK'u açın ve güncellemeyi yeniden yükleyin.",
  "error.update.appImageMissing":
    "AppImage dosyası taşındığı, yeniden adlandırıldığı veya değiştirildiği için SPARK güncellemeyi yükleyemiyor. SPARK'tan çıkın, sonra AppImage dosyasını yeniden açın.",
  "error.update.appImageReadOnly":
    "SPARK, AppImage dosyasının bulunduğu klasöre güncelleme yükleyemiyor. SPARK'tan çıkın, AppImage dosyasını ana klasörünüzdeki bir klasöre taşıyın, sonra dosyayı açıp güncellemeyi yeniden yükleyin.",
  "error.update.remoteDisabled": "Bu bilgisayarda sunucu yöneticilerinin gönderdiği güncellemeler kapatılmış.",
  "error.update.restartStarted": "SPARK, güncellemeyi kurmak için zaten yeniden başlıyor.",
  "error.update.alreadyRestarting": "SPARK zaten yeniden başlıyor.",
} as const satisfies PartialTranslation<typeof source>;
