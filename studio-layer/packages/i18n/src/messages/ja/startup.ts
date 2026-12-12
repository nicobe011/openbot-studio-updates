import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/startup";

export const messages = {
  "startup.failedTitle": "OpenBot Studio を起動できませんでした",
  "startup.failedBody":
    "{message}\n\nお使いのデータは初期化も上書きもされていません。復旧の手順はトラブルシューティングガイドをご覧ください。",
  "startup.damagedDataBody":
    "このコンピューターの OpenBot Studio のデータが破損しているため、OpenBot Studio はデータを開けません。お使いのデータは初期化も上書きもされていません。\n\nOpenBot Studio のデータフォルダーは削除しないでください。もう一度試す前に、フォルダーのコピーを作成してください。何度か試しても OpenBot Studio が開かない場合は、復旧ウィンドウが表示されます。そこで診断情報を書き出し、そのファイルをレポートと一緒に送ってください。",
  "startup.archiveChangedTitle": "OpenBot Studio のファイルが変更されました",
  "startup.archiveChangedBody":
    "別のプログラムが OpenBot Studio のファイル app.asar を変更しました。OpenBot Studio は今は動作していますが、終了すると次は起動しません。\n\n修復するには、OpenBot Studio をもう一度インストールしてください。ローカルのデータはそのまま残ります。",
  "startup.archiveChangedDownload": "OpenBot Studio をダウンロード",
  "startup.filesDamagedBody":
    "OpenBot Studio の一部のファイルが破損しているか、見つかりません。\n\n修復するには、OpenBot Studio をもう一度インストールしてください。ローカルのデータはそのまま残ります。",
  "startup.newerDataUpdatingTitle": "OpenBot Studio を更新しています",
  "startup.newerDataUpdatingBody":
    "新しいバージョンの OpenBot Studio がデータを保存しました。OpenBot Studio は最新バージョンをインストールしてから、もう一度開きます。\n\nローカルデータはリセットも上書きもされていません。",
  "startup.newerDataTitle": "最新の OpenBot Studio をインストールしてください",
  "startup.newerDataBody":
    "新しいバージョンの OpenBot Studio がデータを保存したため、このバージョン ({version}) では開けません。データを開くには最新バージョンをインストールしてください。\n\nローカルデータはリセットも上書きもされていません。",
  "startup.newerDataDownload": "OpenBot Studio をダウンロード",
  "startup.newerDataGuide": "ガイドを開く",
  "startup.newerDataQuit": "終了",
  "startup.newerDataLoopTitle": "最新の OpenBot Studio が開きませんでした",
  "startup.newerDataLoopBody":
    "新しいバージョンの OpenBot Studio がデータを保存したため、このバージョン ({version}) では開けません。OpenBot Studio {loopVersion} は開く前に何度も続けて停止したため、再インストールしません。\n\n{loopVersion} より新しいバージョンが公開されたら、それをインストールしてください。サポートが必要な場合は、ガイドを開いてください。\n\nローカルデータはリセットも上書きもされていません。",
  "startup.newerDataReleases": "リリースを表示",
  "startup.recoveryWindowTitle": "OpenBot Studio の復旧",
  "startup.recoveryTitle": "OpenBot Studio を開けませんでした",
  "startup.recoveryBody": {
    other:
      "OpenBot Studio {version} は開く前に {count} 回続けて停止しました。ローカルデータはリセットも上書きもされていません。",
  },
  "startup.recoveryHint":
    "もう一度試すか、最後に開けたバージョンをインストールしてください。サポートが必要な場合は、診断情報を書き出し、そのファイルをレポートと一緒に送ってください。",
  "startup.recoveryHintLatest":
    "データを開ける以前のバージョンが見つかりませんでした。もう一度試すか、最新バージョンをインストールしてください。サポートが必要な場合は、診断情報を書き出し、そのファイルをレポートと一緒に送ってください。",
  "startup.recoveryHintDamagedData":
    "このコンピューターの OpenBot Studio のデータが破損しています。別のバージョンの OpenBot Studio でも開けません。データフォルダーは削除せず、開いてコピーを作成してください。その後、診断情報を書き出し、そのファイルをレポートと一緒に送ってください。",
  "startup.recoveryRetry": "再試行",
  "startup.recoveryPreviousVersion": "前のバージョンをダウンロード",
  "startup.recoveryLatestVersion": "最新バージョンをダウンロード",
  "startup.recoveryExportDiagnostics": "診断情報を書き出す",
  "startup.recoveryOpenDataFolder": "データフォルダを開く",
  "startup.recoveryQuit": "終了",
  "startup.recoveryDiagnosticsSaved": "診断ファイルを保存しました。",
  "startup.recoveryActionFailed": "OpenBot Studio はこの操作を実行できませんでした。",
  "startup.databaseCheckTitle": "データベースを確認しています",
  "startup.databaseCheckBody":
    "OpenBot Studio は起動前にデータを確認しています。データベースが大きい場合、数分かかることがあります。",
} as const satisfies PartialTranslation<typeof source>;
