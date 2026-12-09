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
  'toast.error.body': '不明なエラー',

  // Settings
  'settings.title': '設定',
  'settings.appearance': '外観',
  'settings.theme.system': 'Windows に合わせる',
  'settings.theme.light': 'ライト',
  'settings.theme.dark': 'ダーク',
  'settings.interfaceView': 'インターフェイス ビュー',
  'settings.interfaceView.help':
    '詳細は現在の完全なビューです。標準では短いホーム ページとサイドバーが表示されます。ビューを選択してから [設定を保存] で適用してください。',
  'settings.interfaceView.advanced': '詳細',
  'settings.interfaceView.standard': '標準',
  'settings.language': '言語',
  'settings.language.system': 'システムの既定値',
  'settings.language.english': '英語',
  'settings.language.german': 'ドイツ語',
  'settings.language.spanish': 'スペイン語',
  'settings.language.chineseSimplified': '中国語（簡体字）',
  'settings.language.french': 'フランス語',
  'settings.language.portuguese': 'ポルトガル語（ブラジル）',
  'settings.language.japanese': '日本語',
  'settings.language.help':
    '翻訳が利用可能になると、ここに他の言語が表示されます。翻訳されていない部分は英語で表示されます。',

  'settings.common.browse': '参照',
  'settings.common.when': '実行タイミング:',
  'settings.common.backupDirectory': 'バックアップ ディレクトリ:',
  'settings.common.selectFolder': 'フォルダーを選択...',
  'settings.common.testing': 'テスト中…',
  'settings.common.testConnection': '接続テスト',
  'settings.common.connectionFailed': '接続に失敗しました: {error}',
  'settings.common.connectionFailedBare': '接続に失敗しました',
  'settings.common.host': 'ホスト:',
  'settings.common.hostPlaceholder': 'backup.example.com',
  'settings.common.port': 'ポート:',
  'settings.common.username': 'ユーザー名:',
  'settings.common.password': 'パスワード:',
  'settings.common.remotePath': '既定のリモート パス:',
  'settings.common.remotePathPlaceholder': 'opbs',
  'settings.common.newestImage': '最新のイメージ',
  'settings.common.allImages': 'すべてのイメージ',
  'settings.common.unknown': '不明',
  'settings.common.notifyDrillFailure': '演習失敗時に通知する',
  'settings.common.imagePassphrase': 'イメージのパスフレーズ（イメージが暗号化されていない場合は空欄）:',

  'settings.backupDefaults.title': 'バックアップの既定値',
  'settings.backupDefaults.compression': '既定の圧縮レベル:',
  'settings.backupDefaults.compression.none': 'なし',
  'settings.backupDefaults.compression.fast': '高速',
  'settings.backupDefaults.compression.balanced': 'バランス',
  'settings.backupDefaults.compression.best': '最高',
  'settings.backupDefaults.compression.maximum': '最大',
  'settings.backupDefaults.jobPriority': 'ディスク ジョブの優先度:',
  'settings.backupDefaults.jobPriority.normal': '通常 — 既定の優先度',
  'settings.backupDefaults.jobPriority.belowNormal': '通常より下 — PC の応答性を保つ',
  'settings.backupDefaults.jobPriority.idle': 'アイドル — 空き CPU 時間のみ使用',
  'settings.backupDefaults.jobPriority.help':
    'ディスク バックアップ、復元、クローン、演習ジョブの実行中の CPU 優先度を下げます。他のアプリが忙しいと時間がかかることがありますが、書き込まれるデータや保存されるデータは変わりません。',
  'settings.backupDefaults.verify': '既定で検証を有効にする',
  'settings.backupDefaults.location': '既定のバックアップ場所:',

  'settings.logging.title': 'ログ',
  'settings.logging.level': 'ログ レベル:',
  'settings.logging.debug': 'デバッグ',
  'settings.logging.info': '情報',
  'settings.logging.warn': '警告',
  'settings.logging.error': 'エラー',

  'settings.retention.title': '保持',
  'settings.retention.autoCleanup': '古いバックアップの自動クリーンアップを有効にする',
  'settings.retention.keepDays': 'バックアップの保持期間（日）:',
  'settings.retention.keepFull': '保持する完全チェーン数:',
  'settings.retention.keepDeltas': 'チェーンごとに保持する末尾の差分:',

  'settings.compaction.title': 'チェーンの統合',
  'settings.compaction.afterBackup': 'バックアップ後に自動統合（差分、0 = 無効）:',
  'settings.compaction.help':
    'スケジュール バックアップでこの数以上の差分が残ったチェーンは、保持が実行される前に検証済みの単一イメージに統合されます。新しいイメージが作成された後に古いチェーンのメンバーが削除されます。0 で自動統合を無効にします。',

  'settings.elevation.title': 'バックアップの昇格',
  'settings.elevation.help':
    'バックアップには生のディスク アクセスと VSS が必要で、昇格が求められます。OPBS Helper タスクを一度登録すると、バックアップとスケジュール バックアップは UAC プロンプトなしで昇格実行されます。',
  'settings.elevation.registered': 'OPBS Helper タスクは登録済みです。バックアップは UAC プロンプトなしで実行されます。',
  'settings.elevation.notRegistered':
    '未登録 — バックアップのたびに UAC プロンプトが出ます。誰も居ないと午前 2 時のスケジュール バックアップは失敗します。',
  'settings.elevation.registering': '登録中...',
  'settings.elevation.register': 'Helper タスクを登録（1 回だけ UAC）',
  'settings.elevation.registrationFailed': '登録に失敗しました',

  'settings.verification.title': 'スケジュール検証',
  'settings.verification.help':
    'アプリの起動中にスケジュールでイメージを検証します（昇格は不要）。常時利用可能なヘッドレス検証やバックアップには、CLI から Windows タスク スケジューラのタスクを登録してください。',
  'settings.verification.enable': 'スケジュール検証を有効にする',
  'settings.verification.images': '確認するイメージ:',
  'settings.verification.notifyFailure': '検証失敗時に通知する',

  'settings.drill.title': 'スケジュール復元演習',
  'settings.drill.helpBefore':
    '定期的にディレクトリ内の最新の未暗号化バックアップを検証用ディスクに復元し、ディスクから読み戻してファイルシステムを検証します。これは「復元が機能する」ことをエンドツーエンドで証明します — 復元こそ、最悪のタイミングでしか分からない部分です。 ',
  'settings.drill.helpStrong': '破壊的:',
  'settings.drill.helpAfter':
    ' 対象ディスクは上書きされるので、失ってもよい検証用ディスクを用意してください。',
  'settings.drill.enable': 'スケジュール復元演習を有効にする',
  'settings.drill.directoryPlaceholder':
    '演習するイメージのあるフォルダーを選択...',
  'settings.drill.passphrasePlaceholder':
    '暗号化イメージの演習を許可する',
  'settings.drill.passphraseAria': 'スケジュール演習のイメージ パスフレーズ',
  'settings.drill.target': '対象（検証用）ディスク — 上書きされます:',
  'settings.drill.diskOption': 'ディスク {index} — {model}（{size}）',
  'settings.drill.verifyBeforeWrite': '書き込み前にチェーンを検証する',

  'settings.migrateDrill.title': 'スケジュール移行演習',
  'settings.migrateDrill.helpBefore': '定期的に、ディレクトリ内の最新バックアップ イメージに対して試行用の移行計画（',
  'settings.migrateDrill.helpMid':
    '  — 移行ウィザードが実行するものと同じ）を、下で指定したプロファイル向けに作成します。 ',
  'settings.migrateDrill.helpStrong': '読み取り専用:',
  'settings.migrateDrill.helpAfter':
    ' 何も書き込まれません — 演習は、まだ移行できるバックアップであるうちに、完全で拒否のない計画が得られることを証明するだけです。',
  'settings.migrateDrill.enable': 'スケジュール移行演習を有効にする',
  'settings.migrateDrill.profile': '計画に使用するプロファイル:',
  'settings.migrateDrill.profilePlaceholder':
    '例: rober（イメージ内 Users/ のユーザー）',
  'settings.migrateDrill.passphrasePlaceholder':
    '暗号化イメージに対して計画することを許可する',
  'settings.migrateDrill.passphraseAria':
    'スケジュール移行演習のイメージ パスフレーズ',
  'settings.migrateDrill.lastPassed': '前回の演習: 成功 — {at}',
  'settings.migrateDrill.lastFailed': '前回の演習: 失敗 — {at}',
  'settings.migrateDrill.none': '移行演習の記録はまだありません。',
  'settings.migrateDrill.plannedFiles': ' — {count} ファイルを計画',
  'settings.migrateDrill.error': ' — {error}',

  'settings.scrub.title': 'スケジュール データ検査',
  'settings.scrub.helpBefore':
    'ビット化けに対する自己修復: スケジュールで各イメージの各ブロックを読み戻し、破損ブロックを XOR パリティ ファイル（',
  'settings.scrub.helpAfter':
    '）から再構築します。パリティがある限り、ブロックは報告だけでなく修復されます。',
  'settings.scrub.enable': 'スケジュール データ検査を有効にする',
  'settings.scrub.folderPlaceholder':
    '検査するイメージのあるフォルダーを選択...',
  'settings.scrub.scope': '対象範囲:',
  'settings.scrub.scopeAll': 'すべてのイメージ',
  'settings.scrub.scopeNewest': '最新のイメージのみ',
  'settings.scrub.repair':
    '利用可能な場合はパリティで破損ブロックを修復する',
  'settings.scrub.notifyFailure':
    'データ検査が失敗を報告し続ける場合に通知する',

  'settings.imageProtection.title': 'イメージ保護',
  'settings.imageProtection.helpBefore':
    'OPBS リポジトリ（通常のバックアップ フォルダーではありません）のオプション監視です。迅速な読み取り専用のセンチネルが起動時と一定間隔で署名済みジャーナルとファイル メタデータを確認し、スケジュールされた完全',
  'settings.imageProtection.helpAfter':
    ' がイメージを読み取ってハッシュ化します。ここでは何も修復、ロック解除、整理、削除されません。',
  'settings.imageProtection.enable': 'イメージ保護を有効にする',
  'settings.imageProtection.repoDir': 'リポジトリ ディレクトリ:',
  'settings.imageProtection.repoPlaceholder':
    '監視する OPBS リポジトリを選択...',
  'settings.imageProtection.interval':
    'クイック チェックの間隔（分、5–1440）:',
  'settings.imageProtection.cron': '完全検証の cron:',
  'settings.imageProtection.cronPlaceholder': '0 3 * * *（毎日 03:00）',
  'settings.imageProtection.passphrase':
    'リポジトリのパスフレーズ（パスフレーズ キーのリポジトリのみ）:',
  'settings.imageProtection.passphraseAria':
    'イメージ保護リポジトリのパスフレーズ',
  'settings.imageProtection.notifyFailure':
    'チェック失敗時に通知する（通知設定を使用）',
  'settings.imageProtection.checking': '確認中…',
  'settings.imageProtection.checkNow': '今すぐ確認（クイック）',
  'settings.imageProtection.checkOk':
    '前回の確認: OK — {files} ファイルを確認、ジャーナル seq {seq}。',
  'settings.imageProtection.checkOkBaseline':
    '前回の確認: OK — {files} ファイルを確認、ジャーナル seq {seq}（ベースラインを更新しました）。',
  'settings.imageProtection.checkFailed':
    '前回の確認: 失敗 — {count} 件の問題。',
  'settings.imageProtection.problem': '[{kind}] {detail}',

  'settings.s3.title': 'クラウド（S3）',
  'settings.s3.helpBefore': 'バックアップ先 ',
  'settings.s3.helpMid':
    ' の資格情報です。バックアップ ウィザードの宛先 URI が書き込むバケットとプレフィックスを決定し、ここのプロファイルがアクセス キー、リージョン、エンドポイントを提供します。',
  'settings.s3.helpAfter': ' の環境変数が設定されている場合はそちらが優先されます。',
  'settings.s3.region': 'リージョン:',
  'settings.s3.regionPlaceholder': 'us-east-1',
  'settings.s3.endpoint': 'エンドポイント（省略可、カスタム/S3 互換）:',
  'settings.s3.endpointPlaceholder': 'https://minio.local',
  'settings.s3.bucket': '既定のバケット:',
  'settings.s3.bucketPlaceholder': 'my-backups',
  'settings.s3.prefix': '既定のプレフィックス:',
  'settings.s3.prefixPlaceholder': 'opbs/',
  'settings.s3.accessKey': 'アクセス キー ID:',
  'settings.s3.accessKeyAria': 'S3 アクセス キー ID',
  'settings.s3.secretKey': 'シークレット アクセス キー:',
  'settings.s3.secretKeyAria': 'S3 シークレット アクセス キー',
  'settings.s3.forcePathStyle':
    'パス形式のリクエストを強制する（MinIO とほとんどの S3 互換エンドポイント）',
  'settings.s3.objectLock': 'オブジェクト ロック（WORM）モード:',
  'settings.s3.objectLockOff': 'オフ',
  'settings.s3.objectLockGovernance':
    'GOVERNANCE（管理者はバイパス可能）',
  'settings.s3.objectLockCompliance':
    'COMPLIANCE（短縮不可）',
  'settings.s3.retention': 'ロック保持（日）:',
  'settings.s3.hintBefore': '設定すると、',
  'settings.s3.hintMid':
    ' の宛先へアップロードされるすべてのオブジェクト（イメージ、サイドカー、手動のチェーン アップロード）に S3 オブジェクト ロックの保持ヘッダーが付き、保持期間中は S3 上で削除・変更できなくなります — ',
  'settings.s3.hintStrong': '真の WORM',
  'settings.s3.hintAfter':
    '。ローカル管理者に対しても同様です。バケットでオブジェクト ロックが有効になっている必要があります（既定の保持の有無は問いません）。無効な場合、アップロードは S3 エラーで失敗します。',
  'settings.cloud.connectedKeys':
    '接続済み — 既定の場所に {count} 個のキーがあります。',
  'settings.cloud.connectedFiles':
    '接続済み — 既定の場所に {count} 個のファイルがあります。',

  'settings.sftp.title': 'クラウド（SFTP）',
  'settings.sftp.helpBefore': 'バックアップ先 ',
  'settings.sftp.helpMid':
    ' の資格情報です。バックアップ ウィザードの宛先 URI がホストとフォルダーを決定し、ここのプロファイルが資格情報と代替パスを提供します。',
  'settings.sftp.helpAfter':
    ' の環境変数が設定されている場合はそちらが優先されます。秘密キーは PEM ファイルのパスでもかまいません。',
  'settings.sftp.privateKey': '秘密キー（PEM ファイルのパス）:',
  'settings.sftp.privateKeyPlaceholder': 'C:\\\\keys\\\\backup_ed25519',
  'settings.sftp.passwordAria': 'SFTP パスワード',

  'settings.ftp.title': 'クラウド（FTP/FTPS）',
  'settings.ftp.helpBefore': 'バックアップ先 ',
  'settings.ftp.helpMid1':
    ' の資格情報です。バックアップ ウィザードの宛先 URI がホストとフォルダーを決定し、ここのプロファイルが資格情報、代替パス、TLS モードを提供します。',
  'settings.ftp.helpMid2':
    ' の環境変数が設定されている場合はそちらが優先されます。通常の FTP は資格情報とファイル名を平文で送信します — サーバーが旧式のプロトコルしかサポートしない場合を除き、',
  'settings.ftp.helpMid3': '（',
  'settings.ftp.helpAfter':
    '）を推奨します。イメージ自体は常に AES-256-GCM で暗号化されます。',
  'settings.ftp.security': '接続のセキュリティ:',
  'settings.ftp.helpStrong': '明示的 TLS',
  'settings.ftp.secureExplicit': '明示的 TLS（ftps://、推奨）',
  'settings.ftp.secureImplicit': '暗黙的 TLS（ポート 990）',
  'settings.ftp.securePlain': '通常の FTP（暗号化なし）',
  'settings.ftp.passwordAria': 'FTP パスワード',

  'settings.notifications.title': '通知',
  'settings.notifications.enable': '通知を有効にする',
  'settings.notifications.failure': '失敗時に通知する',
  'settings.notifications.success': '成功時に通知する',
  'settings.notifications.webhook': 'Webhook URL（省略可）:',
  'settings.notifications.webhookPlaceholder': 'https://example.com/hook',
  'settings.notifications.email.enable': 'メールで通知を送信する',
  'settings.notifications.email.help':
    'メールはデスクトップ通知と Webhook と同じ成功/失敗の選択を使用します。',
  'settings.notifications.email.host': 'SMTP サーバー:',
  'settings.notifications.email.port': 'SMTP ポート:',
  'settings.notifications.email.secure': '暗黙的 TLS を使用する（通常ポート 465）',
  'settings.notifications.email.secureHint':
    'STARTTLS の場合はオフのままにします（通常ポート 587）。プロバイダーが最初から TLS 接続を求める場合はオンにします。',
  'settings.notifications.email.username': 'SMTP ユーザー名（省略可）:',
  'settings.notifications.email.password': 'SMTP パスワード:',
  'settings.notifications.email.from': '差出人アドレス:',
  'settings.notifications.email.to': '宛先アドレス:',
  'settings.notifications.email.test': 'テスト メールを送信',
  'settings.notifications.email.testOk': 'テスト メールを送信しました。受信トレイを確認してください。',

  'settings.errorReporting.title': 'エラー レポート',
  'settings.errorReporting.help':
    '匿名のクラッシュおよびエラー レポートの送信に任意で協力できます。このコンピューターから何かが出る前に、スタック トレースからローカル ファイル パスが取り除かれます。',
  'settings.errorReporting.enable': '匿名のエラー レポートを送信する',
  'settings.errorReporting.endpoint': 'エラー レポートのエンドポイント URL:',
  'settings.errorReporting.endpointPlaceholder':
    'https://your-server.example.com/report',
  'settings.errorReporting.hint':
    'レポートはまとめて JSON として送信されます。空にするとエラーはローカルに記録されるだけです。',

  'settings.fileAssociations.title': 'ファイルの関連付け',
  'settings.fileAssociations.help':
    'OPBS を .opbs バックアップ イメージの Windows ハンドラーとして登録します。これにより右クリック メニュー（参照、マウント、復元、検証）とダブルクリックでのオープンが有効になります。変更はすぐに適用され、アップデート後も維持されます。',
  'settings.fileAssociations.enable': '.opbs イメージを OPBS に関連付ける',

  'settings.startup.title': 'スタートアップ',
  'settings.startup.adkPrompt': '起動時に Windows ADK のプロンプトを表示する',
  'settings.startup.adkHelp':
    'Windows ADK のプロンプトは回復メディア作成に必要な ADK のインストールを提案します。イメージのバックアップ、参照、復元だけを行う場合は、ここでプロンプトをオフにできます。',
  'settings.startup.checkUpdates': '起動時にアップデートを確認する',
  'settings.startup.checkUpdatesHelp':
    'オンの場合、OPBS は起動時に静かに新しいバージョンを確認し、バックグラウンドでダウンロードして終了時にインストールします。オフの場合、OPBS は決して自力で GitHub に接続しません — 起動時の確認も、ファイアウォールでブロックされた場合のエラー トーストもありません。手動の「アップデートを確認」ボタンは常に機能します。次回起動時に反映されます。',

  'settings.settingsBackup.title': '設定のバックアップ',
  'settings.settingsBackup.help':
    '設定とスケジュール バックアップを JSON ファイルにエクスポートするか、以前のエクスポートから復元します。',
  'settings.settingsBackup.export': '設定をエクスポート',
  'settings.settingsBackup.import': '設定をインポート',
  'settings.settingsBackup.exported': '{path} にエクスポートしました',
  'settings.settingsBackup.exportFailed': 'エクスポートに失敗しました',
  'settings.settingsBackup.imported': '設定をインポートしました。',
  'settings.settingsBackup.importFailed': 'インポートに失敗しました',

  'settings.save': '設定を保存'
};
