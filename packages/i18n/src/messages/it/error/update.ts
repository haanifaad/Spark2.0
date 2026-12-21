import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/error/update";

export const messages = {
  "error.update.unsupported": "Gli aggiornamenti funzionano solo nelle versioni desktop installate.",
  "error.update.notReady": "Un aggiornamento non è pronto per l'installazione.",
  "error.update.restartFailed": "SPARK non è riuscito a riavviarsi per installare l’aggiornamento.",
  "error.update.downloadStalled": "Il download dell’aggiornamento ha smesso di rispondere. Riprova.",
  "error.update.downloadStopped":
    "Il download dell'aggiornamento si è interrotto. Controlla la connessione a internet, poi riprova.",
  "error.update.installFailed": "Impossibile installare l’aggiornamento. Chiudi e riapri SPARK, poi riprova.",
  "error.update.notInstalled": "L'ultimo riavvio non ha installato l'aggiornamento. Riavvia per riprovare.",
  "error.update.notInstalledAgain":
    "L'aggiornamento non è stato installato di nuovo. Riavvia per aprire la pagina di download e installa SPARK da lì.",
  "error.update.needsAdministrator":
    "SPARK non è riuscito a installare l'aggiornamento da solo, perché macOS chiede una password di amministratore per sostituire SPARK. Fai clic su Riavvia su questo computer, poi inserisci la password.",
  "error.update.downloadFailed": "Impossibile scaricare l’aggiornamento. Riprova.",
  "error.update.signatureNotConfirmed":
    "SPARK non è riuscito a verificare l'aggiornamento. Riprova. Se l'errore continua, scarica SPARK da openbot.run/download.",
  "error.update.checkFailed": "La ricerca di aggiornamenti non è riuscita. Riprova.",
  "error.update.checkStalled": "La ricerca degli aggiornamenti ha smesso di rispondere. Riprova.",
  "error.update.checkOffline":
    "Il servizio di aggiornamento non è raggiungibile. Verifica la tua connessione a internet e riprova.",
  "error.update.checkUnavailable":
    "Il servizio di aggiornamento non ha dato risposta. SPARK ritenta in automatico fra pochi minuti.",
  "error.update.checkNoRelease":
    "Non è stato trovato alcun aggiornamento pubblicato per questa piattaforma. SPARK riprova da solo tra qualche minuto.",
  "error.update.managedByNix": "Nix installa gli aggiornamenti di questa copia di SPARK. Aggiornala con Nix.",
  "error.update.managedByHost":
    "Gli aggiornamenti su questo Mac sono installati dall'host. L'aggiornamento resta pronto finché non si esegue la manutenzione dell'host.",
  "error.update.siblingSession":
    "Un'altra sessione di SPARK è ancora in esecuzione da questa applicazione. Chiudi prima SPARK in ogni altro account utente di macOS, poi installa di nuovo l'aggiornamento.",
  "error.update.siblingSessionSameAccount":
    "Un altro processo di SPARK è ancora in esecuzione in questo account utente. Chiudilo, poi installa di nuovo l'aggiornamento.",
  "error.update.siblingCheckFailed":
    "Non è stato possibile verificare le altre sessioni di SPARK. Riprova prima di installare.",
  "error.update.readOnlyLocation":
    "SPARK non può installare aggiornamenti da questa posizione. Esci da SPARK. Nel Finder, trascina SPARK nella cartella Applicazioni (se è già lì, trascinalo fuori e poi di nuovo dentro). Quindi apri SPARK e installa di nuovo l’aggiornamento.",
  "error.update.appImageMissing":
    "SPARK non può installare l'aggiornamento perché il suo file AppImage è stato spostato, rinominato o sostituito. Chiudi SPARK, poi apri di nuovo il file AppImage.",
  "error.update.appImageReadOnly":
    "SPARK non può installare aggiornamenti nella cartella del suo file AppImage. Chiudi SPARK, sposta il file AppImage in una cartella della tua cartella home, poi aprilo e installa di nuovo l'aggiornamento.",
  "error.update.remoteDisabled":
    "Gli aggiornamenti richiesti dagli amministratori del server sono disattivati su questo computer.",
  "error.update.restartStarted": "SPARK si sta già riavviando per installare l’aggiornamento.",
  "error.update.alreadyRestarting": "SPARK è già in fase di riavvio.",
} as const satisfies PartialTranslation<typeof source>;
