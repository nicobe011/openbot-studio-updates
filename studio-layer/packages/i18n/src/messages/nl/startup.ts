import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/startup";

export const messages = {
  "startup.failedTitle": "OpenBot Studio kan niet starten",
  "startup.failedBody":
    "{message}\n\nJe lokale gegevens zijn niet gereset of overschreven. Bekijk de handleiding voor probleemoplossing voor herstelstappen.",
  "startup.damagedDataBody":
    "De OpenBot Studio-gegevens op deze computer zijn beschadigd, en OpenBot Studio kan ze niet openen. Je lokale gegevens zijn niet teruggezet of overschreven.\n\nVerwijder de OpenBot Studio-gegevensmap niet. Maak er een kopie van voordat je het opnieuw probeert. Als OpenBot Studio na een paar pogingen niet opent, toont het een herstelvenster. Daar kun je de diagnose exporteren en het bestand meesturen met je melding.",
  "startup.archiveChangedTitle": "OpenBot Studio-bestanden zijn gewijzigd",
  "startup.archiveChangedBody":
    "Een ander programma heeft het OpenBot Studio-bestand app.asar gewijzigd. OpenBot Studio werkt nu, maar opent niet meer nadat je het afsluit.\n\nInstalleer OpenBot Studio opnieuw om het te herstellen. Je lokale gegevens blijven bewaard.",
  "startup.archiveChangedDownload": "OpenBot Studio downloaden",
  "startup.filesDamagedBody":
    "Sommige OpenBot Studio-bestanden zijn beschadigd of ontbreken.\n\nInstalleer OpenBot Studio opnieuw om het te herstellen. Je lokale gegevens blijven bewaard.",
  "startup.newerDataUpdatingTitle": "OpenBot Studio wordt bijgewerkt",
  "startup.newerDataUpdatingBody":
    "Een nieuwere versie van OpenBot Studio heeft je gegevens opgeslagen. OpenBot Studio installeert de nieuwste versie en opent daarna opnieuw.\n\nJe lokale gegevens zijn niet gereset of overschreven.",
  "startup.newerDataTitle": "Installeer de nieuwste OpenBot Studio",
  "startup.newerDataBody":
    "Een nieuwere versie van OpenBot Studio heeft je gegevens opgeslagen, en deze versie ({version}) kan ze niet openen. Installeer de nieuwste versie om je gegevens te openen.\n\nJe lokale gegevens zijn niet gereset of overschreven.",
  "startup.newerDataDownload": "OpenBot Studio downloaden",
  "startup.newerDataGuide": "Gids openen",
  "startup.newerDataQuit": "Stoppen",
  "startup.newerDataLoopTitle": "De nieuwste OpenBot Studio opende niet",
  "startup.newerDataLoopBody":
    "Een nieuwere versie van OpenBot Studio heeft je gegevens opgeslagen, en deze versie ({version}) kan ze niet openen. OpenBot Studio {loopVersion} stopte meerdere keren achter elkaar voordat het opende, dus het wordt niet opnieuw geïnstalleerd.\n\nInstalleer een versie nieuwer dan {loopVersion} zodra er een beschikbaar is. Open de gids voor hulp.\n\nJe lokale gegevens zijn niet gereset of overschreven.",
  "startup.newerDataReleases": "Versies tonen",
  "startup.recoveryWindowTitle": "OpenBot Studio-herstel",
  "startup.recoveryTitle": "OpenBot Studio is niet geopend",
  "startup.recoveryBody": {
    one: "OpenBot Studio {version} stopte voordat het openging, {count} keer achter elkaar. Je lokale gegevens zijn niet gewist of overschreven.",
    other:
      "OpenBot Studio {version} stopte voordat het openging, {count} keer achter elkaar. Je lokale gegevens zijn niet gewist of overschreven.",
  },
  "startup.recoveryHint":
    "Probeer het opnieuw, of installeer de laatste versie die wel opende. Exporteer voor hulp de diagnose en stuur het bestand mee met je melding.",
  "startup.recoveryHintLatest":
    "OpenBot Studio vond geen eerdere versie die je gegevens kan openen. Probeer het opnieuw, of installeer de nieuwste versie. Exporteer voor hulp de diagnose en stuur het bestand mee met je melding.",
  "startup.recoveryHintDamagedData":
    "De OpenBot Studio-gegevens op deze computer zijn beschadigd. Een andere versie van OpenBot Studio kan ze ook niet openen. Verwijder de gegevensmap niet: open hem en maak een kopie. Exporteer daarna de diagnose en stuur het bestand mee met je melding.",
  "startup.recoveryRetry": "Opnieuw",
  "startup.recoveryPreviousVersion": "Vorige versie downloaden",
  "startup.recoveryLatestVersion": "Nieuwste versie downloaden",
  "startup.recoveryExportDiagnostics": "Diagnose exporteren",
  "startup.recoveryOpenDataFolder": "Gegevensmap openen",
  "startup.recoveryQuit": "Stoppen",
  "startup.recoveryDiagnosticsSaved": "Het diagnosebestand is opgeslagen.",
  "startup.recoveryActionFailed": "OpenBot Studio kon deze actie niet uitvoeren.",
  "startup.databaseCheckTitle": "Database controleren",
  "startup.databaseCheckBody":
    "OpenBot Studio controleert je gegevens voordat het opent. Bij een grote database kan dit een paar minuten duren.",
} as const satisfies PartialTranslation<typeof source>;
