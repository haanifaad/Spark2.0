import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/startup";

export const messages = {
  "startup.failedTitle": "Nie udało się uruchomić SPARK",
  "startup.failedBody":
    "{message}\n\nTwoje lokalne dane nie zostały zresetowane ani nadpisane. Kroki przywracania znajdziesz w przewodniku rozwiązywania problemów.",
  "startup.damagedDataBody":
    "Dane SPARK na tym komputerze są uszkodzone i SPARK nie może ich otworzyć. Twoje lokalne dane nie zostały zresetowane ani nadpisane.\n\nNie usuwaj folderu danych SPARK. Zrób jego kopię, zanim spróbujesz ponownie. Jeśli SPARK nie otworzy się po kilku próbach, pokaże okno odzyskiwania. Tam możesz wyeksportować diagnostykę i wysłać plik ze zgłoszeniem.",
  "startup.archiveChangedTitle": "Pliki SPARK zostały zmienione",
  "startup.archiveChangedBody":
    "Inny program zmienił plik app.asar SPARK. SPARK działa teraz, ale nie uruchomi się po zamknięciu.\n\nAby naprawić SPARK, zainstaluj go ponownie. Twoje lokalne dane zostaną zachowane.",
  "startup.archiveChangedDownload": "Pobierz SPARK",
  "startup.filesDamagedBody":
    "Niektóre pliki SPARK są uszkodzone lub ich brakuje.\n\nAby naprawić SPARK, zainstaluj go ponownie. Twoje lokalne dane zostaną zachowane.",
  "startup.newerDataUpdatingTitle": "Aktualizowanie SPARK",
  "startup.newerDataUpdatingBody":
    "Nowsza wersja SPARK zapisała Twoje dane. SPARK instaluje najnowszą wersję, a potem uruchomi się ponownie.\n\nTwoje lokalne dane nie zostały zresetowane ani nadpisane.",
  "startup.newerDataTitle": "Zainstaluj najnowszy SPARK",
  "startup.newerDataBody":
    "Nowsza wersja SPARK zapisała Twoje dane, a ta wersja ({version}) nie może ich otworzyć. Zainstaluj najnowszą wersję, aby otworzyć swoje dane.\n\nTwoje lokalne dane nie zostały zresetowane ani nadpisane.",
  "startup.newerDataDownload": "Pobierz SPARK",
  "startup.newerDataGuide": "Otwórz przewodnik",
  "startup.newerDataQuit": "Zakończ",
  "startup.newerDataLoopTitle": "Najnowszy SPARK się nie otworzył",
  "startup.newerDataLoopBody":
    "Nowsza wersja SPARK zapisała Twoje dane, a ta wersja ({version}) nie może ich otworzyć. SPARK {loopVersion} kilka razy z rzędu zatrzymał się przed otwarciem, więc nie zostanie zainstalowany ponownie.\n\nZainstaluj wersję nowszą niż {loopVersion}, gdy będzie dostępna. Aby uzyskać pomoc, otwórz przewodnik.\n\nTwoje lokalne dane nie zostały zresetowane ani nadpisane.",
  "startup.newerDataReleases": "Pokaż wydania",
  "startup.windowBlockedTitle": "SPARK nie mógł otworzyć okna",
  "startup.windowBlockedBody":
    "Oprogramowanie zabezpieczające na tym komputerze prawdopodobnie zatrzymało okno SPARK. Zainstaluj najnowszą wersję SPARK, a następnie uruchom go ponownie. Jeśli SPARK nadal się nie otwiera, dodaj SPARK.exe jako zaufaną aplikację w oprogramowaniu zabezpieczającym. Inteligentna kontrola aplikacji w Zabezpieczeniach Windows nie ma takiego ustawienia.\n\nTwoje lokalne dane nie zostały zresetowane ani nadpisane.",
  "startup.windowBlockedUpdatingBody":
    "Oprogramowanie zabezpieczające na tym komputerze prawdopodobnie zatrzymało okno SPARK. SPARK instaluje najnowszą wersję, a potem uruchomi się ponownie.\n\nTwoje lokalne dane nie zostały zresetowane ani nadpisane.",
  "startup.recoveryWindowTitle": "Odzyskiwanie SPARK",
  "startup.recoveryTitle": "SPARK się nie otworzył",
  "startup.recoveryBody": {
    one: "SPARK {version} zatrzymał się przed otwarciem {count} raz z rzędu. Twoje lokalne dane nie zostały zresetowane ani nadpisane.",
    few: "SPARK {version} zatrzymał się przed otwarciem {count} razy z rzędu. Twoje lokalne dane nie zostały zresetowane ani nadpisane.",
    many: "SPARK {version} zatrzymał się przed otwarciem {count} razy z rzędu. Twoje lokalne dane nie zostały zresetowane ani nadpisane.",
    other:
      "SPARK {version} zatrzymał się przed otwarciem {count} razy z rzędu. Twoje lokalne dane nie zostały zresetowane ani nadpisane.",
  },
  "startup.recoveryHint":
    "Spróbuj ponownie albo zainstaluj ostatnią wersję, która się otwierała. Aby uzyskać pomoc, wyeksportuj diagnostykę i wyślij plik ze zgłoszeniem.",
  "startup.recoveryHintLatest":
    "SPARK nie znalazł wcześniejszej wersji, która może otworzyć Twoje dane. Spróbuj ponownie albo zainstaluj najnowszą wersję. Aby uzyskać pomoc, wyeksportuj diagnostykę i wyślij plik ze zgłoszeniem.",
  "startup.recoveryHintDamagedData":
    "Dane SPARK na tym komputerze są uszkodzone. Inna wersja SPARK też ich nie otworzy. Nie usuwaj folderu danych: otwórz go i zrób kopię. Potem wyeksportuj diagnostykę i wyślij plik ze zgłoszeniem.",
  "startup.recoveryRetry": "Spróbuj ponownie",
  "startup.recoveryPreviousVersion": "Pobierz poprzednią wersję",
  "startup.recoveryLatestVersion": "Pobierz najnowszą wersję",
  "startup.recoveryExportDiagnostics": "Eksportuj diagnostykę",
  "startup.recoveryOpenDataFolder": "Otwórz folder danych",
  "startup.recoveryQuit": "Zakończ",
  "startup.recoveryDiagnosticsSaved": "Plik diagnostyki został zapisany.",
  "startup.recoveryActionFailed": "SPARK nie mógł wykonać tej czynności.",
  "startup.databaseCheckTitle": "Sprawdzanie bazy danych",
  "startup.databaseCheckBody":
    "SPARK sprawdza Twoje dane przed otwarciem. Przy dużej bazie danych może to potrwać kilka minut.",
} as const satisfies PartialTranslation<typeof source>;
