/**
 * Simplified Chinese translation of the Electron main-process UI.
 *
 * Layered over the English base catalog: a missing key falls back to English.
 * Keep `{name}` placeholders exactly as they are in `catalog.ts`.
 */
import type { MessageKey } from './catalog';

export const zh: Partial<Record<MessageKey, string>> = {
  'main.menu.file': '文件',
  'main.menu.newBackup': '新建备份',
  'main.menu.restore': '还原',
  'main.menu.browseFiles': '浏览文件',
  'main.menu.help': '帮助',
  'main.menu.about': '关于 OPBS',
  'main.menu.website': '网站',
  'main.menu.checkForUpdates': '检查更新',

  'main.quit.keepOpen': '保持 OPBS 打开',
  'main.quit.quitAnyway': '仍然退出',
  'main.quit.title': '操作正在进行',
  'main.quit.message': '仍有操作在运行。',
  'main.quit.detail': '现在关闭 OPBS 可能会中断该操作。请保持窗口打开直到完成，或仍然退出。',

  'main.about.windowTitle': '关于 OPBS',
  'main.about.version': '版本 {version}',
  'main.about.description':
    '支持 Macrium&nbsp;Reflect 兼容、计划备份、云存储和只读镜像浏览的磁盘映像与备份工具。',
  'main.about.copyright': '© {year} RHITCS',

  'main.dialog.exportSettings': '导出 OPBS 设置',
  'main.dialog.importSettings': '导入 OPBS 设置',
  'main.dialog.saveLog': '保存 OPBS 日志',

  'main.notify.warningSuffix': '，共 {count} 条警告',
  'main.notify.moreSuffix': '（另有 {count} 条）',
  'main.notify.unknownError': '未知错误',

  'main.notify.backup.titleSuccess': 'OPBS 备份完成',
  'main.notify.backup.titleFailure': 'OPBS 备份失败',
  'main.notify.backup.bodySuccess': '备份完成{warnings}，已写入 {bytes}。',

  'main.notify.restore.titleSuccess': 'OPBS 还原完成',
  'main.notify.restore.titleFailure': 'OPBS 还原失败',
  'main.notify.restore.bodySuccess': '还原完成{warnings}，{targets} 个目标，已写入 {bytes}。',

  'main.dialog.saveVmDisk': '保存虚拟机磁盘',
  'main.dialog.vmDiskFilter': '虚拟磁盘 (VHDX/VHD)',
  'main.notify.vmDisk.titleSuccess': 'OPBS 虚拟机磁盘已就绪',
  'main.notify.vmDisk.titleFailure': 'OPBS 虚拟机磁盘转换失败',
  'main.notify.vmDisk.bodySuccess': '虚拟机磁盘已就绪{warnings} - 已写入 {bytes} 至 {path}。',

  'main.notify.clone.titleSuccess': 'OPBS 克隆完成',
  'main.notify.clone.titleFailure': 'OPBS 克隆失败',
  'main.notify.clone.bodySuccess': '克隆完成{warnings}，{targets} 个目标，已复制 {bytes}。',

  'main.notify.fileBackup.titleSuccess': 'OPBS 文件备份完成',
  'main.notify.fileBackup.titleSuccessDryRun': 'OPBS 文件备份试运行完成',
  'main.notify.fileBackup.titleFailure': 'OPBS 文件备份失败',
  'main.notify.fileBackup.bodySuccess':
    '文件备份{dryRun}完成{warnings}，已读取 {bytes}，{files} 个文件。',
  'main.notify.fileBackup.dryRunSuffix': '（试运行）',
  'main.notify.fileBackup.failureFallback': '文件备份未完成',

  'main.notify.fileRestore.titleSuccess': 'OPBS 文件还原完成',
  'main.notify.fileRestore.titleFailure': 'OPBS 文件还原失败',
  'main.notify.fileRestore.bodySuccess':
    '文件还原完成{warnings}，已将 {count} 个文件还原到 {target}。',

  'main.notify.scheduled.titleSuccess': 'OPBS 已完成',
  'main.notify.scheduled.titleFailure': 'OPBS 失败',
  'main.notify.scheduled.bodySuccess': '{name} 已向 {dir} 写入 {mb} MB',
  'main.notify.scheduled.bodyFailure': '{name} 失败：{error}',
  'main.notify.scheduled.retryingTitle': 'OPBS 计划备份正在重试',
  'main.notify.scheduled.retryingBody':
    '{name} 失败，将在 {minutes} 分钟后重试（{attempt}/{max}）：{message}',

  'main.notify.verify.title': 'OPBS 校验失败',
  'main.notify.verify.body': '{dir} 中有 {count} 个镜像未通过校验，可能无法还原。',

  'main.notify.scrub.title': 'OPBS 数据检查失败',
  'main.notify.scrub.body':
    '{dir} 中有 {count} 个镜像在 {repaired} 次奇偶校验修复后仍未通过检查，可能无法还原。',

  'main.notify.migrateDrill.title': 'OPBS 迁移演练失败',
  'main.notify.migrateDrill.body': '{name} 的迁移计划演练失败：{error}',

  'main.notify.imageProtection.title': 'OPBS 镜像保护失败',
  'main.notify.imageVerify.title': 'OPBS 镜像校验失败',

  'main.notify.headlessVerify.title': 'OPBS 校验',
  'main.notify.headlessVerify.ok': '校验完成：{blocks} 个块正常。',
  'main.notify.headlessVerify.failedDetailed': '校验失败：{error}。',
  'main.notify.headlessVerify.failed': '校验失败：{error}',
  'main.notify.headlessVerify.noFrameData': '镜像中没有帧数据',
  'main.notify.headlessVerify.encrypted': '此镜像是加密的。请在 OPBS 中打开并使用口令校验。',
  'main.notify.headlessVerify.unreadable': '无法读取镜像：{error}',

  'main.notify.drill.fsValidationFailed': '文件系统验证失败',
  'main.notify.drill.restoreFailed': '还原失败',

  'main.shell.fileType': '{product} 磁盘镜像',
  'main.shell.openVerb': '用 OPBS 浏览',
  'main.shell.browseVerb': '用 OPBS 浏览文件',
  'main.shell.mountVerb': '用 OPBS 挂载',
  'main.shell.restoreVerb': '用 OPBS 还原',
  'main.shell.verifyVerb': '用 OPBS 校验',
  'main.shell.unmountDriveVerb': '卸载 OPBS 镜像驱动器',

  'main.driveMenu.title': 'OPBS',
  'main.driveMenu.notMounted': '驱动器 {drive} 上没有挂载 OPBS 镜像。'
};
