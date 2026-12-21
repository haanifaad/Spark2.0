import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/status/messaging";

export const messages = {
  "status.messaging.working": "対応しています…",
  "status.messaging.queued": "待機中: 前のリクエストの完了を待っています。回答はここに届きます。",
  "status.messaging.busy": "待機中のリクエストが多すぎます。しばらくしてからもう一度お試しください。",
  "status.messaging.requestRefused":
    "{name} からのメッセージはエージェントに届きませんでした。待機中のリクエストが多すぎたためです。エージェントが空いたらもう一度送ってください。",
  "status.messaging.failed": "SPARK はこのリクエストを完了できませんでした。詳細は SPARK のホストにあります。",
  "status.messaging.stalled":
    "エージェントが長い間進まなかったため、SPARK はこのリクエストを終了しました。もう一度メッセージを送ってください。",
  "status.messaging.noAnswer": "SPARK はテキストの回答を返さずに終了しました。",
  "status.messaging.noAgent":
    "ここで回答できるエージェントはまだいません。SPARK で Slack Orchestrator を追加してください。",
  "status.messaging.delegated": "チームメイトが対応しています。回答はここに届きます。",
  "status.messaging.delegatedBehindOtherWork": "チームメイトが今の作業を終えたら対応します。回答はここに届きます。",
  "status.messaging.delegatedTo": "チームメイトの {agent} が対応しています。回答はここに届きます。",
  "status.messaging.delegatedToBusy": "チームメイトの {agent} が今の作業を終えたら対応します。回答はここに届きます。",
  "status.messaging.stopped": "停止しました。",
  "status.messaging.stop": "停止",
  "status.messaging.approvalTitle": "SPARK が続行の承認を求めています。",
  "status.messaging.approvalTitleTeammate": "チームメイトの {agent} が続行の承認を求めています。",
  "status.messaging.approvalCommand": "コマンドを実行",
  "status.messaging.approvalFileChange": "ファイルを変更",
  "status.messaging.approvalPermissions": "追加の権限を取得",
  "status.messaging.approve": "承認",
  "status.messaging.deny": "拒否",
  "status.messaging.approvedBy": "{user} が承認しました。",
  "status.messaging.deniedBy": "{user} が拒否しました。",
  "status.messaging.answeredOnHost": "SPARK のホストで回答されました。",
  "status.messaging.requestInactive": "このリクエストはもう有効ではありません。",
  "status.messaging.onlyRequester": "これを行えるのは {user} だけです。SPARK のホストでも回答できます。",
  "status.messaging.hostOnly": "このリクエストに回答できるのは SPARK のホストだけです。",
  "status.messaging.filesSkipped": "一部のファイルは送信されませんでした: {names}。",
  "status.messaging.orchestratorName": "Slack Orchestrator",
  "status.messaging.orchestratorTitle": "Slack で回答し、チームに依頼します",
  "status.messaging.discordNoAgent":
    "ここで回答できるエージェントはまだいません。SPARK で Discord Orchestrator を追加してください。",
  "status.messaging.discordOrchestratorName": "Discord Orchestrator",
  "status.messaging.discordOrchestratorTitle": "Discord で回答し、チームに依頼します",
  "status.messaging.integrationsSection": "連携",
  "status.messaging.signInReceived": "SPARK は Slack のインストールを受け取りました。このタブは閉じてかまいません。",
  "status.messaging.signInUnknown":
    "この Slack のインストールは SPARK が開始したものではありません。SPARK でもう一度開始してください。",
  "status.messaging.telegramNoAgent":
    "ここで回答できるエージェントはまだいません。SPARK で マーケットプレイス > アプリ > Telegram を開き、エージェントを追加 をクリックしてください。",
  "status.messaging.telegramLinked":
    "SPARK はこのチャットに接続されています。エージェントに依頼するには、{bot} をメンションするか、SPARK のメッセージに返信してください。",
  "status.messaging.telegramNotLinked":
    "SPARK はこのチャットに接続されていません。接続するには、SPARK アプリを開き、マーケットプレイス → アプリ → Telegram で「グループに追加」または「ダイレクトチャットを開く」を選択してください。",
  "status.messaging.telegramLinkTaken":
    "別の SPARK アカウントがこのチャットに接続されています。あなたの SPARK に接続するには、まず別のアカウントで切断してください: マーケットプレイス → アプリ → Telegram →「切断」。",
  "status.messaging.telegramLinkLimit":
    "この SPARK サーバーの Telegram チャット数は上限に達しています。このチャットを接続するには、SPARK で別のチャットを切断してください: マーケットプレイス → アプリ → Telegram。",
  "status.messaging.telegramLinkExpired":
    "このリンクは期限切れか、すでに使用されています。SPARK でマーケットプレイス → アプリ → Telegram を開き、もう一度「ダイレクトチャットを開く」または「グループに追加」を選択してください。",
  "status.messaging.telegramLinkFailed":
    "SPARK はこのチャットを接続できませんでした。数分待ってから、SPARK でマーケットプレイス → アプリ → Telegram を開き、もう一度「グループに追加」または「ダイレクトチャットを開く」を選択してください。",
  "status.messaging.telegramLinkRefusedGroup":
    "SPARK はこのグループを接続できませんでした。考えられる原因: リンクの期限切れ、SPARK サーバーのチャット数が上限に達している、または別の SPARK アカウントがこのグループに接続されている。SPARK でマーケットプレイス → アプリ → Telegram を開き、もう一度「グループに追加」を選択してください。",
  "status.messaging.telegramOrchestratorName": "Telegram Orchestrator",
  "status.messaging.telegramOrchestratorTitle": "Telegram で回答し、チームに依頼します",
  "status.messaging.whatsappGroupFailed": "リクエストを完了できませんでした。",
  "status.messaging.whatsappNoAgent":
    "ここで回答できるエージェントはまだいません。SPARK で WhatsApp Orchestrator を追加してください。",
  "status.messaging.whatsappApprovalMenu": "承認する場合は 1、拒否する場合は 2 と返信してください。",
  "status.messaging.whatsappStopMenu": "停止するには「stop」と返信してください。",
  "status.messaging.whatsappPairingCode":
    "この番号は、所有者が許可した人にだけ回答します。所有者にこのコードを伝えてください: {code}",
  "status.messaging.whatsappPairingApproved": "この番号にリクエストを送れるようになりました。",
  "status.messaging.whatsappOwnChat": "自分にメッセージ",
  "status.messaging.whatsappWelcomeOwn":
    "👋 *SPARK が接続しました*\n\nここに書いてエージェントに依頼できます。WhatsApp Orchestrator が答えるか、適切なエージェントに仕事を渡します。\n\n依頼を止めるには *stop* と送ってください。",
  "status.messaging.whatsappWelcomeDedicated":
    "👋 *SPARK が接続しました*\n\nSPARK で許可した人がこの番号に書けるようになりました。新しい人にはコードが届きます。SPARK の「リクエスト」で承認してください。\n\n依頼を止めるには *stop* と送ってください。",
  "status.messaging.whatsappOtherSPARK":
    "この WhatsApp 番号には別の SPARK もリンクされているため、回答が 2 件届くことがあります。直すには、スマートフォンの WhatsApp で「リンク済みデバイス」を開き、使っていない SPARK をログアウトしてください。",
  "status.messaging.whatsappPaused":
    "短時間にメッセージが多すぎたため、SPARK はここで 10 分間応答を止めています。この番号に別の SPARK もリンクされている場合は、スマートフォンの WhatsApp で「リンク済みデバイス」を開き、使っていない SPARK をログアウトしてください。",
  "status.messaging.whatsappNotDelivered": "WhatsApp がこの回答を受け付けなかったため、相手には届いていません。",
  "status.messaging.whatsappPartlyDelivered":
    "WhatsApp がこの回答の一部を受け付けなかったため、相手には一部しか届いていません。",
  "status.messaging.whatsappOrchestratorName": "WhatsApp Orchestrator",
  "status.messaging.whatsappOrchestratorTitle": "WhatsApp で回答し、チームに依頼します",
} as const satisfies PartialTranslation<typeof source>;
