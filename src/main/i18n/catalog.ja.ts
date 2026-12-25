/**
 * Japanese translation of the Electron main-process UI.
 *
 * Layered over the English base catalog: a missing key falls back to English.
 * Keep `{name}` placeholders exactly as they are in `catalog.ts`.
 */
import type { MessageKey } from './catalog';

export const ja: Partial<Record<MessageKey, string>> = {
  'main.menu.file': 'ファイル',
  'main.menu.newBackup': '新規バックアップ',
  'main.menu.restore': '復元',
  'main.menu.browseFiles': 'ファイルを参照',
  'main.menu.help': 'ヘルプ',
  'main.menu.about': 'OPBS について',
  'main.menu.website': 'ウェブサイト',
  'main.menu.checkForUpdates': 'アップデートを確認',

  'main.quit.keepOpen': 'OPBS を開いたままにする',
  'main.quit.quitAnyway': 'そのまま終了',
  'main.quit.title': '操作を実行中',
  'main.quit.message': 'まだ操作が実行中です。',
  'main.quit.detail':
    'ここで OPBS を閉じると操作が中断される可能性があります。完了するまでウィンドウを開いたままにするか、そのまま終了してください。',

  'main.about.windowTitle': 'OPBS について',
  'main.about.version': 'バージョン {version}',
  'main.about.description':
    'Macrium&nbsp;Reflect 互換、スケジュール バックアップ、クラウド ストレージ、読み取り専用のイメージ参照を備えたディスク イメージングおよびバックアップ ツール。',
  'main.about.copyright': '© {year} RHITCS',

  'main.dialog.exportSettings': 'OPBS の設定をエクスポート',
  'main.dialog.importSettings': 'OPBS の設定をインポート',
  'main.dialog.saveLog': 'OPBS のログを保存',

  'main.notify.warningSuffix': '（警告 {count} 件）',
  'main.notify.moreSuffix': '（ほか {count} 件）',
  'main.notify.unknownError': '不明なエラー',

  'main.notify.backup.titleSuccess': 'OPBS バックアップが完了しました',
  'main.notify.backup.titleFailure': 'OPBS バックアップに失敗しました',
  'main.notify.backup.bodySuccess': 'バックアップ完了{warnings} — {bytes} を書き込みました。',

  'main.notify.restore.titleSuccess': 'OPBS 復元が完了しました',
  'main.notify.restore.titleFailure': 'OPBS 復元に失敗しました',
  'main.notify.restore.bodySuccess':
    '復元完了{warnings} — {targets} 件のターゲット、{bytes} を書き込みました。',

  'main.dialog.saveVmDisk': 'VM ディスクを保存',
  'main.dialog.vmDiskFilter': '仮想ディスク (VHDX/VHD)',
  'main.notify.vmDisk.titleSuccess': 'OPBS VM ディスクの準備完了',
  'main.notify.vmDisk.titleFailure': 'OPBS VM ディスクへの変換に失敗しました',
  'main.notify.vmDisk.bodySuccess': 'VM ディスクの準備完了{warnings} - {bytes} を {path} に書き込みました。',

  'main.notify.clone.titleSuccess': 'OPBS クローンが完了しました',
  'main.notify.clone.titleFailure': 'OPBS クローンに失敗しました',
  'main.notify.clone.bodySuccess': 'クローン完了{warnings} — {targets} 件のターゲット、{bytes} をコピーしました。',

  'main.notify.fileBackup.titleSuccess': 'OPBS ファイル バックアップが完了しました',
  'main.notify.fileBackup.titleSuccessDryRun': 'OPBS ファイル バックアップの試行が完了しました',
  'main.notify.fileBackup.titleFailure': 'OPBS ファイル バックアップに失敗しました',
  'main.notify.fileBackup.bodySuccess':
    'ファイル バックアップ{dryRun}完了{warnings} — {bytes} を読み取り、{files} ファイル。',
  'main.notify.fileBackup.dryRunSuffix': '（試行）',
  'main.notify.fileBackup.failureFallback': 'ファイル バックアップが完了しませんでした',

  'main.notify.fileRestore.titleSuccess': 'OPBS ファイル復元が完了しました',
  'main.notify.fileRestore.titleFailure': 'OPBS ファイル復元に失敗しました',
  'main.notify.fileRestore.bodySuccess':
    'ファイル復元完了{warnings} — {count} ファイルを {target} に復元しました。',

  'main.notify.scheduled.titleSuccess': 'OPBS が完了しました',
  'main.notify.scheduled.titleFailure': 'OPBS に失敗しました',
  'main.notify.scheduled.bodySuccess': '{name} が {dir} に {mb} MB を書き込みました',
  'main.notify.scheduled.bodyFailure': '{name} に失敗しました: {error}',
  'main.notify.scheduled.retryingTitle': 'OPBS のスケジュール バックアップを再試行します',
  'main.notify.scheduled.retryingBody':
    '{name} に失敗しました。{minutes} 分後に再試行します（{attempt}/{max}）: {message}',

  'main.notify.verify.title': 'OPBS 検証に失敗しました',
  'main.notify.verify.body': '{dir} の {count} 件のイメージが検証に失敗しました。復元できない可能性があります。',

  'main.notify.scrub.title': 'OPBS データ検査に失敗しました',
  'main.notify.scrub.body':
    '{dir} の {count} 件のイメージが {repaired} 件のパリティ修復後も検査に失敗しました。復元できない可能性があります。',

  'main.notify.migrateDrill.title': 'OPBS 移行演習に失敗しました',
  'main.notify.migrateDrill.body': '{name} の移行計画演習に失敗しました: {error}',

  'main.notify.imageProtection.title': 'OPBS イメージ保護に失敗しました',
  'main.notify.imageVerify.title': 'OPBS イメージ検証に失敗しました',

  'main.notify.headlessVerify.title': 'OPBS 検証',
  'main.notify.headlessVerify.ok': '検証済み: {blocks} ブロックが正常です。',
  'main.notify.headlessVerify.failedDetailed': '検証に失敗しました: {error}。',
  'main.notify.headlessVerify.failed': '検証に失敗しました: {error}',
  'main.notify.headlessVerify.noFrameData': 'イメージにフレーム データがありません',
  'main.notify.headlessVerify.encrypted':
    'このイメージは暗号化されています。OPBS で開き、パスフレーズで検証してください。',
  'main.notify.headlessVerify.unreadable': 'イメージを読み取れませんでした: {error}',

  'main.notify.drill.fsValidationFailed': 'ファイルシステムの検証に失敗しました',
  'main.notify.drill.restoreFailed': '復元に失敗しました',

  'main.shell.fileType': '{product} ディスク イメージ',
  'main.shell.openVerb': 'OPBS で参照',
  'main.shell.browseVerb': 'OPBS でファイルを参照',
  'main.shell.mountVerb': 'OPBS でマウント',
  'main.shell.restoreVerb': 'OPBS で復元',
  'main.shell.verifyVerb': 'OPBS で検証',
  'main.shell.unmountDriveVerb': 'OPBS イメージ ドライブをアンマウント',

  'main.driveMenu.title': 'OPBS',
  'main.driveMenu.notMounted': 'ドライブ {drive} にマウントされた OPBS イメージはありません。'
};
