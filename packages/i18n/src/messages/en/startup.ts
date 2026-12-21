import { defineMessages } from "../../message";

export const messages = defineMessages("startup", {
  "startup.failedTitle": "SPARK couldn’t start",
  "startup.failedBody":
    "{message}\n\nYour local data was not reset or overwritten. See the troubleshooting guide for recovery steps.",
  "startup.damagedDataBody":
    "The SPARK data on this computer is damaged, and SPARK cannot open it. Your local data was not reset or overwritten.\n\nDo not delete the SPARK data folder. Make a copy of it before you try again. If SPARK does not open after several tries, it shows a recovery window. There you can export the diagnostics and send the file with your report.",
  "startup.archiveChangedTitle": "SPARK files were changed",
  "startup.archiveChangedBody":
    "Another program changed the SPARK file app.asar. SPARK runs now, but it will not open after you quit it.\n\nTo repair SPARK, install it again. Your local data stays.",
  "startup.archiveChangedDownload": "Download SPARK",
  "startup.filesDamagedBody":
    "Some SPARK files are damaged or missing.\n\nTo repair SPARK, install it again. Your local data stays.",
  "startup.newerDataUpdatingTitle": "Updating SPARK",
  "startup.newerDataUpdatingBody":
    "A newer version of SPARK saved your data. SPARK installs the latest version and then opens again.\n\nYour local data was not reset or overwritten.",
  "startup.newerDataTitle": "Install the latest SPARK",
  "startup.newerDataBody":
    "A newer version of SPARK saved your data, and this version ({version}) cannot open it. Install the latest version to open your data.\n\nYour local data was not reset or overwritten.",
  "startup.newerDataDownload": "Download SPARK",
  "startup.newerDataGuide": "Open guide",
  "startup.newerDataQuit": "Quit",
  "startup.newerDataLoopTitle": "The latest SPARK did not open",
  "startup.newerDataLoopBody":
    "A newer version of SPARK saved your data, and this version ({version}) cannot open it. SPARK {loopVersion} stopped before it opened several times in a row, so it is not installed again.\n\nInstall a version newer than {loopVersion} when one is available. To get help, open the guide.\n\nYour local data was not reset or overwritten.",
  "startup.newerDataReleases": "Show releases",
  "startup.windowBlockedTitle": "SPARK couldn’t open its window",
  "startup.windowBlockedBody":
    "Security software on this computer probably stopped the SPARK window. Install the latest version of SPARK, then start it again. If SPARK still does not open, add SPARK.exe as a trusted application in your security software. Smart App Control in Windows Security has no setting for this.\n\nYour local data was not reset or overwritten.",
  "startup.windowBlockedUpdatingBody":
    "Security software on this computer probably stopped the SPARK window. SPARK installs the latest version and then opens again.\n\nYour local data was not reset or overwritten.",
  "startup.recoveryWindowTitle": "SPARK recovery",
  "startup.recoveryTitle": "SPARK did not open",
  "startup.recoveryBody": {
    one: "SPARK {version} stopped before it opened, {count} time in a row. Your local data was not reset or overwritten.",
    other:
      "SPARK {version} stopped before it opened, {count} times in a row. Your local data was not reset or overwritten.",
  },
  "startup.recoveryHint":
    "Try again, or install the last version that opened. To get help, export the diagnostics and send the file with your report.",
  "startup.recoveryHintLatest":
    "SPARK found no earlier version that can open your data. Try again, or install the latest version. To get help, export the diagnostics and send the file with your report.",
  "startup.recoveryHintDamagedData":
    "The SPARK data on this computer is damaged. Another version of SPARK cannot open it. Do not delete the data folder: open it and make a copy. Then export the diagnostics and send the file with your report.",
  "startup.recoveryRetry": "Try again",
  "startup.recoveryPreviousVersion": "Download previous version",
  "startup.recoveryLatestVersion": "Download latest version",
  "startup.recoveryExportDiagnostics": "Export diagnostics",
  "startup.recoveryOpenDataFolder": "Open data folder",
  "startup.recoveryQuit": "Quit",
  "startup.recoveryDiagnosticsSaved": "The diagnostics file is saved.",
  "startup.recoveryActionFailed": "SPARK could not do this action.",
  "startup.databaseCheckTitle": "Checking the database",
  "startup.databaseCheckBody":
    "SPARK checks your data before it opens. With a large database, this can take a few minutes.",
});
