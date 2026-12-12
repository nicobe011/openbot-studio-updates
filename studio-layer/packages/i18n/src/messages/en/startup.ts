import { defineMessages } from "../../message";

export const messages = defineMessages("startup", {
  "startup.failedTitle": "OpenBot Studio couldn’t start",
  "startup.failedBody":
    "{message}\n\nYour local data was not reset or overwritten. See the troubleshooting guide for recovery steps.",
  "startup.damagedDataBody":
    "The OpenBot Studio data on this computer is damaged, and OpenBot Studio cannot open it. Your local data was not reset or overwritten.\n\nDo not delete the OpenBot Studio data folder. Make a copy of it before you try again. If OpenBot Studio does not open after several tries, it shows a recovery window. There you can export the diagnostics and send the file with your report.",
  "startup.archiveChangedTitle": "OpenBot Studio files were changed",
  "startup.archiveChangedBody":
    "Another program changed the OpenBot Studio file app.asar. OpenBot Studio runs now, but it will not open after you quit it.\n\nTo repair OpenBot Studio, install it again. Your local data stays.",
  "startup.archiveChangedDownload": "Download OpenBot Studio",
  "startup.filesDamagedBody":
    "Some OpenBot Studio files are damaged or missing.\n\nTo repair OpenBot Studio, install it again. Your local data stays.",
  "startup.newerDataUpdatingTitle": "Updating OpenBot Studio",
  "startup.newerDataUpdatingBody":
    "A newer version of OpenBot Studio saved your data. OpenBot Studio installs the latest version and then opens again.\n\nYour local data was not reset or overwritten.",
  "startup.newerDataTitle": "Install the latest OpenBot Studio",
  "startup.newerDataBody":
    "A newer version of OpenBot Studio saved your data, and this version ({version}) cannot open it. Install the latest version to open your data.\n\nYour local data was not reset or overwritten.",
  "startup.newerDataDownload": "Download OpenBot Studio",
  "startup.newerDataGuide": "Open guide",
  "startup.newerDataQuit": "Quit",
  "startup.newerDataLoopTitle": "The latest OpenBot Studio did not open",
  "startup.newerDataLoopBody":
    "A newer version of OpenBot Studio saved your data, and this version ({version}) cannot open it. OpenBot Studio {loopVersion} stopped before it opened several times in a row, so it is not installed again.\n\nInstall a version newer than {loopVersion} when one is available. To get help, open the guide.\n\nYour local data was not reset or overwritten.",
  "startup.newerDataReleases": "Show releases",
  "startup.recoveryWindowTitle": "OpenBot Studio recovery",
  "startup.recoveryTitle": "OpenBot Studio did not open",
  "startup.recoveryBody": {
    one: "OpenBot Studio {version} stopped before it opened, {count} time in a row. Your local data was not reset or overwritten.",
    other:
      "OpenBot Studio {version} stopped before it opened, {count} times in a row. Your local data was not reset or overwritten.",
  },
  "startup.recoveryHint":
    "Try again, or install the last version that opened. To get help, export the diagnostics and send the file with your report.",
  "startup.recoveryHintLatest":
    "OpenBot Studio found no earlier version that can open your data. Try again, or install the latest version. To get help, export the diagnostics and send the file with your report.",
  "startup.recoveryHintDamagedData":
    "The OpenBot Studio data on this computer is damaged. Another version of OpenBot Studio cannot open it. Do not delete the data folder: open it and make a copy. Then export the diagnostics and send the file with your report.",
  "startup.recoveryRetry": "Try again",
  "startup.recoveryPreviousVersion": "Download previous version",
  "startup.recoveryLatestVersion": "Download latest version",
  "startup.recoveryExportDiagnostics": "Export diagnostics",
  "startup.recoveryOpenDataFolder": "Open data folder",
  "startup.recoveryQuit": "Quit",
  "startup.recoveryDiagnosticsSaved": "The diagnostics file is saved.",
  "startup.recoveryActionFailed": "OpenBot Studio could not do this action.",
  "startup.databaseCheckTitle": "Checking the database",
  "startup.databaseCheckBody":
    "OpenBot Studio checks your data before it opens. With a large database, this can take a few minutes.",
});
