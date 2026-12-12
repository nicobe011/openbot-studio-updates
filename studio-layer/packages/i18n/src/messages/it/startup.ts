import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/startup";

export const messages = {
  "startup.failedTitle": "Non è stato possibile avviare OpenBot Studio",
  "startup.failedBody":
    "{message}\n\nI tuoi dati locali non sono stati reimpostati né sovrascritti. Per i passaggi di ripristino, consulta la guida alla risoluzione dei problemi.",
  "startup.damagedDataBody":
    "I dati di OpenBot Studio su questo computer sono danneggiati e OpenBot Studio non riesce ad aprirli. I tuoi dati locali non sono stati reimpostati né sovrascritti.\n\nNon eliminare la cartella dati di OpenBot Studio. Fanne una copia prima di riprovare. Se OpenBot Studio non si apre dopo alcuni tentativi, mostra una finestra di ripristino. Lì puoi esportare la diagnostica e inviare il file con la tua segnalazione.",
  "startup.archiveChangedTitle": "I file di OpenBot Studio sono stati modificati",
  "startup.archiveChangedBody":
    "Un altro programma ha modificato il file app.asar di OpenBot Studio. OpenBot Studio ora funziona, ma non si aprirà più dopo la chiusura.\n\nPer ripararlo, installa di nuovo OpenBot Studio. I tuoi dati locali restano.",
  "startup.archiveChangedDownload": "Scarica OpenBot Studio",
  "startup.filesDamagedBody":
    "Alcuni file di OpenBot Studio sono danneggiati o mancanti.\n\nPer ripararlo, installa di nuovo OpenBot Studio. I tuoi dati locali restano.",
  "startup.newerDataUpdatingTitle": "Aggiornamento di OpenBot Studio",
  "startup.newerDataUpdatingBody":
    "Una versione più recente di OpenBot Studio ha salvato i tuoi dati. OpenBot Studio installa l’ultima versione e poi si riapre.\n\nI tuoi dati locali non sono stati reimpostati né sovrascritti.",
  "startup.newerDataTitle": "Installa l’ultima versione di OpenBot Studio",
  "startup.newerDataBody":
    "Una versione più recente di OpenBot Studio ha salvato i tuoi dati e questa versione ({version}) non può aprirli. Installa l’ultima versione per aprire i tuoi dati.\n\nI tuoi dati locali non sono stati reimpostati né sovrascritti.",
  "startup.newerDataDownload": "Scarica OpenBot Studio",
  "startup.newerDataGuide": "Apri guida",
  "startup.newerDataQuit": "Esci",
  "startup.newerDataLoopTitle": "L’ultima versione di OpenBot Studio non si è aperta",
  "startup.newerDataLoopBody":
    "Una versione più recente di OpenBot Studio ha salvato i tuoi dati e questa versione ({version}) non può aprirli. OpenBot Studio {loopVersion} si è fermato prima di aprirsi più volte di seguito, quindi non viene installato di nuovo.\n\nInstalla una versione più recente di {loopVersion} quando sarà disponibile. Per ricevere aiuto, apri la guida.\n\nI tuoi dati locali non sono stati reimpostati né sovrascritti.",
  "startup.newerDataReleases": "Mostra versioni",
  "startup.recoveryWindowTitle": "Ripristino di OpenBot Studio",
  "startup.recoveryTitle": "OpenBot Studio non si è aperto",
  "startup.recoveryBody": {
    one: "OpenBot Studio {version} si è chiuso prima di aprirsi, {count} volta di seguito. I tuoi dati locali non sono stati reimpostati né sovrascritti.",
    other:
      "OpenBot Studio {version} si è chiuso prima di aprirsi, {count} volte di seguito. I tuoi dati locali non sono stati reimpostati né sovrascritti.",
  },
  "startup.recoveryHint":
    "Riprova, oppure installa l’ultima versione che si è aperta. Per ricevere aiuto, esporta la diagnostica e invia il file con la tua segnalazione.",
  "startup.recoveryHintLatest":
    "OpenBot Studio non ha trovato una versione precedente che possa aprire i tuoi dati. Riprova, oppure installa l’ultima versione. Per ricevere aiuto, esporta la diagnostica e invia il file con la tua segnalazione.",
  "startup.recoveryHintDamagedData":
    "I dati di OpenBot Studio su questo computer sono danneggiati. Anche un’altra versione di OpenBot Studio non riesce ad aprirli. Non eliminare la cartella dati: aprila e fanne una copia. Poi esporta la diagnostica e invia il file con la tua segnalazione.",
  "startup.recoveryRetry": "Riprova",
  "startup.recoveryPreviousVersion": "Scarica versione precedente",
  "startup.recoveryLatestVersion": "Scarica ultima versione",
  "startup.recoveryExportDiagnostics": "Esporta diagnostica",
  "startup.recoveryOpenDataFolder": "Apri cartella dati",
  "startup.recoveryQuit": "Esci",
  "startup.recoveryDiagnosticsSaved": "Il file di diagnostica è stato salvato.",
  "startup.recoveryActionFailed": "OpenBot Studio non è riuscito a eseguire questa azione.",
  "startup.databaseCheckTitle": "Controllo del database",
  "startup.databaseCheckBody":
    "OpenBot Studio controlla i tuoi dati prima di aprirsi. Con un database grande, può richiedere alcuni minuti.",
} as const satisfies PartialTranslation<typeof source>;
