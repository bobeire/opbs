/**
 * Japanese translation of the renderer UI.
 *
 * Layered over the English base catalog: every key missing here falls back to
 * English, so this file can grow area by area without ever blanking a label.
 * Keep `{name}` placeholders exactly as they are in `catalog.ts`.
 */
import type { PartialMessageCatalog } from './catalog';

export const ja: PartialMessageCatalog = {
  // App shell
  'app.tagline': 'Open Pickle Backup System',
  'app.loadingPage': '読み込み中…',
  'app.footer.advancedView': '詳細ビュー',
  'app.footer.checkForUpdates': 'アップデートを確認',
  'app.recovery.interrupted.title': '復元が中断されました',
  'app.recovery.interrupted.targetDisk': 'ディスク {index}',
  'app.recovery.interrupted.targetFallback': 'そのターゲット',
  'app.recovery.interrupted.body':
    '{image} から {target} への復元が開始されましたが完了しませんでした。ターゲットが一部しか書き込まれておらず、Windows が起動しない可能性があります。現在は何も変更されていません — 準備ができたら「復元」ページから復元を再実行してください。',
  'app.recovery.interrupted.started': '{time} に開始',
  'app.recovery.earlier.titlePrefix': '以前: 回復環境の復元 ',
  'app.recovery.earlier.finished': '完了',
  'app.recovery.earlier.finishedOneWarning': '警告 1 件で完了',
  'app.recovery.earlier.finishedWarnings': '警告 {count} 件で完了',
  'app.recovery.earlier.failedTitle': '以前: 回復環境の復元に失敗しました',
  'app.recovery.history.when': 'この復元は {when} に実行されました — このセッションより前です。 ',
  'app.recovery.history.generic':
    'これは以前の復元のレポートであり、たった今実行したものではありません。 ',
  'app.recovery.logNote': ' 完全なログ: {path}。',
  'app.recovery.earlier.reportedMessages':
    '回復環境が報告したメッセージは次のとおりです:',
  'app.recovery.earlier.completed': '正常に完了しました。',
  'app.recovery.earlier.didNotComplete': '完了しませんでした',
  'app.recovery.earlier.exitCode': '（終了コード {code}）',
  'app.recovery.earlier.errorSuffix': ' {error}',
  'app.recovery.earlier.failureTail':
    ' 復元を再試行するか、回復メディアから実行してください。',

  // Navigation
  'nav.home': 'ホーム',
  'nav.dashboard': 'ダッシュボード',
  'nav.newBackup': '新規バックアップ',
  'nav.filesAndFolders': 'ファイルとフォルダー',
  'nav.fileBackups': 'ファイル バックアップ',
  'nav.restore': '復元',
  'nav.migrate': '移行',
  'nav.partitionCopy': 'パーティション コピー',
  'nav.diskTools': 'ディスク ツール',
  'nav.repositories': 'リポジトリ',
  'nav.schedules': 'スケジュール',
  'nav.configBuilder': '構成ビルダー',
  'nav.browseFiles': 'ファイルを参照',
  'nav.recoveryMedia': '回復メディア',
  'nav.volumeShadowCopy': 'シャドウ コピー',
  'nav.network': 'ネットワーク',
  'nav.logs': 'ログ',
  'nav.settings': '設定',
  'nav.running': '実行中',

  // Home
  'home.title': 'ホーム',
  'home.intro': 'バックアップから始めるか、イメージからファイルを復元するか、回復メディアを作成してください。その他は詳細ビューで引き続き利用できます。',
  'home.dateUnavailable': '日付は利用できません',
  'home.destinations.none': 'バックアップ先はまだ登録されていません',
  'home.destinations.reachable': '{total} 件中 {reachable} 件のバックアップ先に接続できます',
  'home.card.backup.title': '今すぐバックアップ',
  'home.card.backup.body': 'キャプチャする内容とイメージの保存先を選択します。',
  'home.card.files.title': 'ファイルとフォルダーをバックアップ',
  'home.card.files.body': '選択したファイルの日付付き暗号化バージョンをリポジトリに保持します。',
  'home.card.restore.title': 'ファイルを復元',
  'home.card.restore.body': 'イメージを選択して復元手順に従います。',
  'home.card.browse.title': 'イメージを参照',
  'home.card.browse.body': 'イメージの内容を表示するか、ドライブとしてマウントします。',
  'home.card.media.title': '回復メディア',
  'home.card.media.body': 'Windows の外で復元するためのメディアを作成します。',
  'home.overview.title': 'バックアップの概要',
  'home.overview.checking': 'バックアップ一覧を確認しています…',
  'home.overview.unavailable': 'バックアップ一覧は現在利用できません。バックアップや復元は引き続き開始できます。',
  'home.overview.latest': '最後に登録されたイメージ',
  'home.overview.destinations': 'バックアップ先',
  'home.overview.destinationsHint': '現在のバックアップ先チェックに基づきます。',
  'home.overview.none.before': 'バックアップはまだありません。まずは上の ',
  'home.overview.none.after': ' から始めてください。',
  'home.modeNote.before': 'スケジュールやディスク ツールなどのコントロールが必要ですか？サイドバー下部の ',
  'home.modeNote.advanced': '詳細ビュー',
  'home.modeNote.after': ' を使用してください。',

  // Logs
  'logs.title': 'ログ',
  'logs.refresh': '更新',
  'logs.back': '戻る',
  'logs.openFolder': 'フォルダーを開く',
  'logs.saveLog': 'ログを保存',
  'logs.folder': 'ログ フォルダー:',
  'logs.saved': 'ログを {path} に保存しました',
  'logs.error.save': 'ログの保存に失敗しました',
  'logs.error.folder': 'ログ フォルダーを開けませんでした',
  'logs.error.list': 'ログの一覧取得に失敗しました',
  'logs.error.read': 'ログの読み取りに失敗しました',
  'logs.empty': 'ログ ファイルはまだありません',
  'logs.loading': '読み込み中…',
  'logs.selectFile': 'ログ ファイルを選択してください',

  // Windows ADK prompt
  'adkPrompt.title': 'Windows ADK が見つかりません',
  'adkPrompt.body': 'OPBS は回復メディアの作成に Windows ADK を使用しますが、この PC にはまだインストールされていません。',
  'adkPrompt.installing.body': 'ADK（展開ツール + WinPE アドオン）をダウンロードしてインストールしています。UAC のプロンプトを確認して待ってください — 約 1 GB をダウンロードするため、数分かかることがあります。',
  'adkPrompt.error.install': 'ADK のインストールに失敗しました。',
  'adkPrompt.install': '今すぐインストール',
  'adkPrompt.dontShowAgain': '今後表示しない',
  'adkPrompt.later': '後で',
  'adkPrompt.installing': 'インストール中…',
  'adkPrompt.retry': '再試行',

  // Passphrase input
  'passphrase.aria': 'パスフレーズ',
  'passphrase.hide': 'パスフレーズを隠す',
  'passphrase.show': 'パスフレーズを表示',
  'passphrase.confirmPlaceholder': '確認のため再入力',
  'passphrase.confirmAria': 'パスフレーズを確認',
  'passphrase.status.incomplete': '確認のためパスフレーズを再入力してください。',
  'passphrase.status.match': 'パスフレーズが一致しています。',
  'passphrase.status.mismatch': 'パスフレーズが一致しません。',

  // Splash screen
  'splash.status': 'ディスクとバックアップ データを読み込んでいます…',

  // Toast host
  'toast.checking.title': 'アップデートを確認しています…',
  'toast.checking.body': 'GitHub のリリースに接続しています。',
  'toast.available.title': 'アップデート v{version} が利用可能です',
  'toast.available.body': 'バックグラウンドでダウンロード中です — 作業を続けられます。',
  'toast.upToDate.title': '最新の状態です',
  'toast.upToDate.body': 'OPBS v{version} が最新バージョンです。',
  'toast.downloaded.title': 'アップデートの準備ができました',
  'toast.downloaded.body': 'OPBS v{version} をダウンロードしました。再起動して適用するか、ここをクリックして今すぐインストールしてください。',
  'toast.error.title': 'アップデートの確認に失敗しました',
  'toast.error.body': '不明なエラー'
};
