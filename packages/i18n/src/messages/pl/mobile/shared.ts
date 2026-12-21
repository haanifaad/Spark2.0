import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/mobile/shared";

export const messages = {
  "mobile.shared.crop.choose": "Wybierz",
  "mobile.shared.crop.label": "Kadrowanie zdjęcia",
  "mobile.shared.crop.hint": "Przeciągnij, aby przesunąć zdjęcie. Zsuń lub rozsuń palce, aby zmienić skalę.",
  "mobile.shared.splash.loading": "Wczytywanie konta",
  "mobile.shared.photo.openFailed": "Nie udało się otworzyć tego zdjęcia. Spróbuj ponownie.",
  "mobile.shared.photo.tooLarge": "SPARK nie zdołał wystarczająco zmniejszyć tego zdjęcia. Wybierz prostsze zdjęcie.",
  "mobile.shared.save.changes": "Zapisz zmiany",
  "mobile.shared.permission.openSettings": "Otwórz Ustawienia",
  "mobile.shared.permission.notNow": "Nie teraz",
  "mobile.shared.permission.camera.title": "Dostęp do aparatu jest wyłączony",
  "mobile.shared.permission.camera.body": "Włącz aparat dla SPARK w Ustawieniach, aby skanować kody i robić zdjęcia.",
  "mobile.shared.permission.microphone.title": "Mikrofon jest wyłączony",
  "mobile.shared.permission.microphone.body": "Włącz mikrofon dla SPARK w Ustawieniach, aby dyktować i rozmawiać.",
  "mobile.shared.permission.photos.title": "Dostęp do zdjęć jest wyłączony",
  "mobile.shared.permission.photos.body":
    "Włącz dostęp do zdjęć dla SPARK w Ustawieniach, aby zapisywać i dołączać zdjęcia.",
  "mobile.shared.permission.notifications.title": "Powiadomienia są wyłączone",
  "mobile.shared.permission.notifications.body":
    "Włącz powiadomienia dla SPARK w Ustawieniach, aby dostawać odpowiedzi i prośby.",
  "mobile.shared.permission.location.title": "Dostęp do lokalizacji jest wyłączony",
  "mobile.shared.permission.location.body":
    "Włącz dostęp do lokalizacji dla SPARK w Ustawieniach, aby udostępnić swoją lokalizację.",
  "mobile.shared.unavailable.permissionTitle": "Niedostępne dla Twojej roli",
  "mobile.shared.unavailable.permissionBody": "Poproś właściciela lub administratora tego serwera.",
  "mobile.shared.unavailable.updateTitle": "Ten serwer wymaga aktualizacji",
  "mobile.shared.unavailable.updateBody": "Zaktualizuj SPARK na tym serwerze, aby używać tego na telefonie.",
  "mobile.shared.unavailable.offlineTitle": "Ten serwer jest offline",
  "mobile.shared.unavailable.offlineBody": "Pojawi się, gdy serwer się połączy.",
} as const satisfies PartialTranslation<typeof source>;
