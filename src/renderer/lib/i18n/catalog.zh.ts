/**
 * Simplified Chinese translation of the renderer UI.
 *
 * Layered over the English base catalog: every key missing here falls back to
 * English, so this file can grow area by area without ever blanking a label.
 * Keep `{name}` placeholders exactly as they are in `catalog.ts`.
 */
import type { PartialMessageCatalog } from './catalog';

export const zh: PartialMessageCatalog = {
  // App shell
  'app.tagline': 'Open Pickle Backup System',
  'app.loadingPage': '加载中…',
  'app.footer.advancedView': '高级视图',
  'app.footer.checkForUpdates': '检查更新',
  'app.recovery.interrupted.title': '一次还原被中断',
  'app.recovery.interrupted.targetDisk': '磁盘 {index}',
  'app.recovery.interrupted.targetFallback': '其目标',
  'app.recovery.interrupted.body':
    '对 {image} 到 {target} 的还原已开始但未完成。该目标可能只写入了一部分，可能无法启动 Windows。目前没有做任何更改——准备好后请从“还原”页面重新执行还原。',
  'app.recovery.interrupted.started': '开始于 {time}',
  'app.recovery.earlier.titlePrefix': '先前：恢复环境还原 ',
  'app.recovery.earlier.finished': '已完成',
  'app.recovery.earlier.finishedOneWarning': '完成，有 1 条警告',
  'app.recovery.earlier.finishedWarnings': '完成，有 {count} 条警告',
  'app.recovery.earlier.failedTitle': '先前：恢复环境还原失败',
  'app.recovery.history.when': '这次还原运行于 {when}——在本次会话之前。 ',
  'app.recovery.history.generic': '这是先前某次还原的报告，不是您刚刚运行的操作。 ',
  'app.recovery.logNote': ' 完整日志：{path}。',
  'app.recovery.earlier.reportedMessages': '以下是恢复环境报告的消息：',
  'app.recovery.earlier.completed': '已成功完成。',
  'app.recovery.earlier.didNotComplete': '未完成',
  'app.recovery.earlier.exitCode': '（退出代码 {code}）',
  'app.recovery.earlier.errorSuffix': ' {error}',
  'app.recovery.earlier.failureTail': ' 请重试还原，或从恢复介质运行。',

  // Navigation
  'nav.home': '主页',
  'nav.dashboard': '仪表板',
  'nav.newBackup': '新建备份',
  'nav.filesAndFolders': '文件和文件夹',
  'nav.fileBackups': '文件备份',
  'nav.restore': '还原',
  'nav.migrate': '迁移',
  'nav.partitionCopy': '分区复制',
  'nav.diskTools': '磁盘工具',
  'nav.repositories': '存储库',
  'nav.schedules': '计划任务',
  'nav.configBuilder': '配置生成器',
  'nav.browseFiles': '浏览文件',
  'nav.recoveryMedia': '恢复介质',
  'nav.volumeShadowCopy': '卷影副本',
  'nav.network': '网络',
  'nav.logs': '日志',
  'nav.settings': '设置',
  'nav.running': '运行中',

  // Home
  'home.title': '主页',
  'home.intro': '从备份开始，从镜像还原文件，或制作恢复介质。其他功能仍可在高级视图中使用。',
  'home.dateUnavailable': '日期不可用',
  'home.destinations.none': '尚未列出备份目标',
  'home.destinations.reachable': '{reachable}/{total} 个目标可达',
  'home.card.backup.title': '立即备份',
  'home.card.backup.body': '选择要捕获的内容以及镜像的保存位置。',
  'home.card.files.title': '备份文件和文件夹',
  'home.card.files.body': '在存储库中保留所选文件的带日期加密版本。',
  'home.card.restore.title': '还原文件',
  'home.card.restore.body': '选择一个镜像并按还原步骤操作。',
  'home.card.browse.title': '浏览镜像',
  'home.card.browse.body': '查看镜像内容，或将其作为驱动器挂载。',
  'home.card.media.title': '恢复介质',
  'home.card.media.body': '制作在 Windows 之外还原用的介质。',
  'home.overview.title': '备份概览',
  'home.overview.checking': '正在检查备份列表…',
  'home.overview.unavailable': '备份列表当前不可用。您仍然可以开始备份或还原。',
  'home.overview.latest': '最近列出的镜像',
  'home.overview.destinations': '目标',
  'home.overview.destinationsHint': '基于当前的目标检查。',
  'home.overview.none.before': '尚未列出备份。请先使用上方的 ',
  'home.overview.none.after': '。',
  'home.modeNote.before': '需要计划任务、磁盘工具或其他控件？请使用侧边栏底部的 ',
  'home.modeNote.advanced': '高级视图',
  'home.modeNote.after': '。',

  // Logs
  'logs.title': '日志',
  'logs.refresh': '刷新',
  'logs.back': '返回',
  'logs.openFolder': '打开文件夹',
  'logs.saveLog': '保存日志',
  'logs.folder': '日志文件夹：',
  'logs.saved': '日志已保存到 {path}',
  'logs.error.save': '保存日志失败',
  'logs.error.folder': '打开日志文件夹失败',
  'logs.error.list': '列出日志失败',
  'logs.error.read': '读取日志失败',
  'logs.empty': '尚无日志文件',
  'logs.loading': '加载中…',
  'logs.selectFile': '选择一个日志文件',

  // Windows ADK prompt
  'adkPrompt.title': '未找到 Windows ADK',
  'adkPrompt.body': 'OPBS 使用 Windows ADK 制作恢复介质，但此电脑尚未安装。',
  'adkPrompt.installing.body': '正在下载并安装 ADK（部署工具 + WinPE 附加组件）。请确认 UAC 提示并等待——大约要下载 1 GB，可能需要几分钟。',
  'adkPrompt.error.install': 'ADK 安装失败。',
  'adkPrompt.install': '立即安装',
  'adkPrompt.dontShowAgain': '不再显示',
  'adkPrompt.later': '稍后',
  'adkPrompt.installing': '正在安装…',
  'adkPrompt.retry': '重试',

  // Passphrase input
  'passphrase.aria': '口令',
  'passphrase.hide': '隐藏口令',
  'passphrase.show': '显示口令',
  'passphrase.confirmPlaceholder': '再次输入以确认',
  'passphrase.confirmAria': '确认口令',
  'passphrase.status.incomplete': '请再次输入口令以确认。',
  'passphrase.status.match': '两次口令一致。',
  'passphrase.status.mismatch': '两次口令不一致。',

  // Splash screen
  'splash.status': '正在加载磁盘和备份数据…',

  // Toast host
  'toast.checking.title': '正在检查更新…',
  'toast.checking.body': '正在连接 GitHub releases。',
  'toast.available.title': '有可用更新 v{version}',
  'toast.available.body': '正在后台下载——您可以继续使用。',
  'toast.upToDate.title': '已是最新版本',
  'toast.upToDate.body': 'OPBS v{version} 是最新版本。',
  'toast.downloaded.title': '更新已可安装',
  'toast.downloaded.body': 'OPBS v{version} 已下载。重启以应用，或点击此处立即安装。',
  'toast.error.title': '检查更新失败',
  'toast.error.body': '未知错误'
};
