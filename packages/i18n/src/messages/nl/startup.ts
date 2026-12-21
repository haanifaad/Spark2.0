import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/startup";

export const messages = {
  "startup.failedTitle": "SPARK kan niet starten",
  "startup.failedBody":
    "{message}\n\nJe lokale gegevens zijn niet gereset of overschreven. Bekijk de handleiding voor probleemoplossing voor herstelstappen.",
  "startup.damagedDataBody":
    "De SPARK-gegevens op deze computer zijn beschadigd, en SPARK kan ze niet openen. Je lokale gegevens zijn niet teruggezet of overschreven.\n\nVerwijder de SPARK-gegevensmap niet. Maak er een kopie van voordat je het opnieuw probeert. Als SPARK na een paar pogingen niet opent, toont het een herstelvenster. Daar kun je de diagnose exporteren en het bestand meesturen met je melding.",
  "startup.archiveChangedTitle": "SPARK-bestanden zijn gewijzigd",
  "startup.archiveChangedBody":
    "Een ander programma heeft het SPARK-bestand app.asar gewijzigd. SPARK werkt nu, maar opent niet meer nadat je het afsluit.\n\nInstalleer SPARK opnieuw om het te herstellen. Je lokale gegevens blijven bewaard.",
  "startup.archiveChangedDownload": "SPARK downloaden",
  "startup.filesDamagedBody":
    "Sommige SPARK-bestanden zijn beschadigd of ontbreken.\n\nInstalleer SPARK opnieuw om het te herstellen. Je lokale gegevens blijven bewaard.",
  "startup.newerDataUpdatingTitle": "SPARK wordt bijgewerkt",
  "startup.newerDataUpdatingBody":
    "Een nieuwere versie van SPARK heeft je gegevens opgeslagen. SPARK installeert de nieuwste versie en opent daarna opnieuw.\n\nJe lokale gegevens zijn niet gereset of overschreven.",
  "startup.newerDataTitle": "Installeer de nieuwste SPARK",
  "startup.newerDataBody":
    "Een nieuwere versie van SPARK heeft je gegevens opgeslagen, en deze versie ({version}) kan ze niet openen. Installeer de nieuwste versie om je gegevens te openen.\n\nJe lokale gegevens zijn niet gereset of overschreven.",
  "startup.newerDataDownload": "SPARK downloaden",
  "startup.newerDataGuide": "Gids openen",
  "startup.newerDataQuit": "Stoppen",
  "startup.newerDataLoopTitle": "De nieuwste SPARK opende niet",
  "startup.newerDataLoopBody":
    "Een nieuwere versie van SPARK heeft je gegevens opgeslagen, en deze versie ({version}) kan ze niet openen. SPARK {loopVersion} stopte meerdere keren achter elkaar voordat het opende, dus het wordt niet opnieuw geïnstalleerd.\n\nInstalleer een versie nieuwer dan {loopVersion} zodra er een beschikbaar is. Open de gids voor hulp.\n\nJe lokale gegevens zijn niet gereset of overschreven.",
  "startup.newerDataReleases": "Versies tonen",
  "startup.windowBlockedTitle": "SPARK kon zijn venster niet openen",
  "startup.windowBlockedBody":
    "Beveiligingssoftware op deze computer heeft het SPARK-venster waarschijnlijk gestopt. Installeer de nieuwste versie van SPARK en start het daarna opnieuw. Opent SPARK dan nog steeds niet, voeg SPARK.exe dan in je beveiligingssoftware toe als vertrouwde toepassing. Slim app-beheer in Windows-beveiliging heeft hier geen instelling voor.\n\nJe lokale gegevens zijn niet gereset of overschreven.",
  "startup.windowBlockedUpdatingBody":
    "Beveiligingssoftware op deze computer heeft het SPARK-venster waarschijnlijk gestopt. SPARK installeert de nieuwste versie en opent daarna opnieuw.\n\nJe lokale gegevens zijn niet gereset of overschreven.",
  "startup.recoveryWindowTitle": "SPARK-herstel",
  "startup.recoveryTitle": "SPARK is niet geopend",
  "startup.recoveryBody": {
    one: "SPARK {version} stopte voordat het openging, {count} keer achter elkaar. Je lokale gegevens zijn niet gewist of overschreven.",
    other:
      "SPARK {version} stopte voordat het openging, {count} keer achter elkaar. Je lokale gegevens zijn niet gewist of overschreven.",
  },
  "startup.recoveryHint":
    "Probeer het opnieuw, of installeer de laatste versie die wel opende. Exporteer voor hulp de diagnose en stuur het bestand mee met je melding.",
  "startup.recoveryHintLatest":
    "SPARK vond geen eerdere versie die je gegevens kan openen. Probeer het opnieuw, of installeer de nieuwste versie. Exporteer voor hulp de diagnose en stuur het bestand mee met je melding.",
  "startup.recoveryHintDamagedData":
    "De SPARK-gegevens op deze computer zijn beschadigd. Een andere versie van SPARK kan ze ook niet openen. Verwijder de gegevensmap niet: open hem en maak een kopie. Exporteer daarna de diagnose en stuur het bestand mee met je melding.",
  "startup.recoveryRetry": "Opnieuw",
  "startup.recoveryPreviousVersion": "Vorige versie downloaden",
  "startup.recoveryLatestVersion": "Nieuwste versie downloaden",
  "startup.recoveryExportDiagnostics": "Diagnose exporteren",
  "startup.recoveryOpenDataFolder": "Gegevensmap openen",
  "startup.recoveryQuit": "Stoppen",
  "startup.recoveryDiagnosticsSaved": "Het diagnosebestand is opgeslagen.",
  "startup.recoveryActionFailed": "SPARK kon deze actie niet uitvoeren.",
  "startup.databaseCheckTitle": "Database controleren",
  "startup.databaseCheckBody":
    "SPARK controleert je gegevens voordat het opent. Bij een grote database kan dit een paar minuten duren.",
} as const satisfies PartialTranslation<typeof source>;
