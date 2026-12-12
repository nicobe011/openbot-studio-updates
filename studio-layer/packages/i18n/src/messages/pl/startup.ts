import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/startup";

export const messages = {
  "startup.failedTitle": "Nie udało się uruchomić OpenBot Studio",
  "startup.failedBody":
    "{message}\n\nTwoje lokalne dane nie zostały zresetowane ani nadpisane. Kroki przywracania znajdziesz w przewodniku rozwiązywania problemów.",
  "startup.damagedDataBody":
    "Dane OpenBot Studio na tym komputerze są uszkodzone i OpenBot Studio nie może ich otworzyć. Twoje lokalne dane nie zostały zresetowane ani nadpisane.\n\nNie usuwaj folderu danych OpenBot Studio. Zrób jego kopię, zanim spróbujesz ponownie. Jeśli OpenBot Studio nie otworzy się po kilku próbach, pokaże okno odzyskiwania. Tam możesz wyeksportować diagnostykę i wysłać plik ze zgłoszeniem.",
  "startup.archiveChangedTitle": "Pliki OpenBot Studio zostały zmienione",
  "startup.archiveChangedBody":
    "Inny program zmienił plik app.asar OpenBot Studio. OpenBot Studio działa teraz, ale nie uruchomi się po zamknięciu.\n\nAby naprawić OpenBot Studio, zainstaluj go ponownie. Twoje lokalne dane zostaną zachowane.",
  "startup.archiveChangedDownload": "Pobierz OpenBot Studio",
  "startup.filesDamagedBody":
    "Niektóre pliki OpenBot Studio są uszkodzone lub ich brakuje.\n\nAby naprawić OpenBot Studio, zainstaluj go ponownie. Twoje lokalne dane zostaną zachowane.",
  "startup.newerDataUpdatingTitle": "Aktualizowanie OpenBot Studio",
  "startup.newerDataUpdatingBody":
    "Nowsza wersja OpenBot Studio zapisała Twoje dane. OpenBot Studio instaluje najnowszą wersję, a potem uruchomi się ponownie.\n\nTwoje lokalne dane nie zostały zresetowane ani nadpisane.",
  "startup.newerDataTitle": "Zainstaluj najnowszy OpenBot Studio",
  "startup.newerDataBody":
    "Nowsza wersja OpenBot Studio zapisała Twoje dane, a ta wersja ({version}) nie może ich otworzyć. Zainstaluj najnowszą wersję, aby otworzyć swoje dane.\n\nTwoje lokalne dane nie zostały zresetowane ani nadpisane.",
  "startup.newerDataDownload": "Pobierz OpenBot Studio",
  "startup.newerDataGuide": "Otwórz przewodnik",
  "startup.newerDataQuit": "Zakończ",
  "startup.newerDataLoopTitle": "Najnowszy OpenBot Studio się nie otworzył",
  "startup.newerDataLoopBody":
    "Nowsza wersja OpenBot Studio zapisała Twoje dane, a ta wersja ({version}) nie może ich otworzyć. OpenBot Studio {loopVersion} kilka razy z rzędu zatrzymał się przed otwarciem, więc nie zostanie zainstalowany ponownie.\n\nZainstaluj wersję nowszą niż {loopVersion}, gdy będzie dostępna. Aby uzyskać pomoc, otwórz przewodnik.\n\nTwoje lokalne dane nie zostały zresetowane ani nadpisane.",
  "startup.newerDataReleases": "Pokaż wydania",
  "startup.recoveryWindowTitle": "Odzyskiwanie OpenBot Studio",
  "startup.recoveryTitle": "OpenBot Studio się nie otworzył",
  "startup.recoveryBody": {
    one: "OpenBot Studio {version} zatrzymał się przed otwarciem {count} raz z rzędu. Twoje lokalne dane nie zostały zresetowane ani nadpisane.",
    few: "OpenBot Studio {version} zatrzymał się przed otwarciem {count} razy z rzędu. Twoje lokalne dane nie zostały zresetowane ani nadpisane.",
    many: "OpenBot Studio {version} zatrzymał się przed otwarciem {count} razy z rzędu. Twoje lokalne dane nie zostały zresetowane ani nadpisane.",
    other:
      "OpenBot Studio {version} zatrzymał się przed otwarciem {count} razy z rzędu. Twoje lokalne dane nie zostały zresetowane ani nadpisane.",
  },
  "startup.recoveryHint":
    "Spróbuj ponownie albo zainstaluj ostatnią wersję, która się otwierała. Aby uzyskać pomoc, wyeksportuj diagnostykę i wyślij plik ze zgłoszeniem.",
  "startup.recoveryHintLatest":
    "OpenBot Studio nie znalazł wcześniejszej wersji, która może otworzyć Twoje dane. Spróbuj ponownie albo zainstaluj najnowszą wersję. Aby uzyskać pomoc, wyeksportuj diagnostykę i wyślij plik ze zgłoszeniem.",
  "startup.recoveryHintDamagedData":
    "Dane OpenBot Studio na tym komputerze są uszkodzone. Inna wersja OpenBot Studio też ich nie otworzy. Nie usuwaj folderu danych: otwórz go i zrób kopię. Potem wyeksportuj diagnostykę i wyślij plik ze zgłoszeniem.",
  "startup.recoveryRetry": "Spróbuj ponownie",
  "startup.recoveryPreviousVersion": "Pobierz poprzednią wersję",
  "startup.recoveryLatestVersion": "Pobierz najnowszą wersję",
  "startup.recoveryExportDiagnostics": "Eksportuj diagnostykę",
  "startup.recoveryOpenDataFolder": "Otwórz folder danych",
  "startup.recoveryQuit": "Zakończ",
  "startup.recoveryDiagnosticsSaved": "Plik diagnostyki został zapisany.",
  "startup.recoveryActionFailed": "OpenBot Studio nie mógł wykonać tej czynności.",
  "startup.databaseCheckTitle": "Sprawdzanie bazy danych",
  "startup.databaseCheckBody":
    "OpenBot Studio sprawdza Twoje dane przed otwarciem. Przy dużej bazie danych może to potrwać kilka minut.",
} as const satisfies PartialTranslation<typeof source>;
