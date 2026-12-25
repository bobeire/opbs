/**
 * Russian translation of the Electron main-process UI.
 *
 * Layered over the English base catalog: a missing key falls back to English.
 * Keep `{name}` placeholders exactly as they are in `catalog.ts`.
 */
import type { MessageKey } from './catalog';

export const ru: Partial<Record<MessageKey, string>> = {
  'main.menu.file': 'Файл',
  'main.menu.newBackup': 'Новая резервная копия',
  'main.menu.restore': 'Восстановить',
  'main.menu.browseFiles': 'Просмотр файлов',
  'main.menu.help': 'Справка',
  'main.menu.about': 'О программе OPBS',
  'main.menu.website': 'Веб-сайт',
  'main.menu.checkForUpdates': 'Проверить обновления',

  'main.quit.keepOpen': 'Оставить OPBS открытым',
  'main.quit.quitAnyway': 'Всё равно выйти',
  'main.quit.title': 'Операция выполняется',
  'main.quit.message': 'Операция всё ещё выполняется.',
  'main.quit.detail':
    'Закрытие OPBS сейчас может её прервать. Оставьте окно открытым до завершения или всё равно выйдите.',

  'main.about.windowTitle': 'О программе OPBS',
  'main.about.version': 'Версия {version}',
  'main.about.description':
    'Инструмент создания образов дисков и резервного копирования с поддержкой Macrium&nbsp;Reflect, планируемых копий, облачного хранилища и просмотра образов только для чтения.',
  'main.about.copyright': '© {year} RHITCS',

  'main.dialog.exportSettings': 'Экспорт настроек OPBS',
  'main.dialog.importSettings': 'Импорт настроек OPBS',
  'main.dialog.saveLog': 'Сохранить журнал OPBS',

  'main.notify.warningSuffix': ' с {count} предупреждением(ями)',
  'main.notify.moreSuffix': ' (+ ещё {count})',
  'main.notify.unknownError': 'Неизвестная ошибка',

  'main.notify.backup.titleSuccess': 'Резервное копирование OPBS завершено',
  'main.notify.backup.titleFailure': 'Сбой резервного копирования OPBS',
  'main.notify.backup.bodySuccess': 'Копирование завершено{warnings} — записано {bytes}.',

  'main.notify.restore.titleSuccess': 'Восстановление OPBS завершено',
  'main.notify.restore.titleFailure': 'Сбой восстановления OPBS',
  'main.notify.restore.bodySuccess':
    'Восстановление завершено{warnings} — целей: {targets}, записано {bytes}.',

  'main.dialog.saveVmDisk': 'Сохранить диск ВМ',
  'main.dialog.vmDiskFilter': 'Виртуальный диск (VHDX/VHD)',
  'main.notify.vmDisk.titleSuccess': 'Диск ВМ OPBS готов',
  'main.notify.vmDisk.titleFailure': 'Ошибка преобразования диска ВМ OPBS',
  'main.notify.vmDisk.bodySuccess': 'Диск ВМ готов{warnings} — {bytes} записано в {path}.',

  'main.notify.clone.titleSuccess': 'Клонирование OPBS завершено',
  'main.notify.clone.titleFailure': 'Сбой клонирования OPBS',
  'main.notify.clone.bodySuccess': 'Клонирование завершено{warnings} — целей: {targets}, скопировано {bytes}.',

  'main.notify.fileBackup.titleSuccess': 'Копирование файлов OPBS завершено',
  'main.notify.fileBackup.titleSuccessDryRun': 'Пробное копирование файлов OPBS завершено',
  'main.notify.fileBackup.titleFailure': 'Сбой копирования файлов OPBS',
  'main.notify.fileBackup.bodySuccess':
    'Копирование файлов{dryRun} завершено{warnings} — прочитано {bytes}, файлов: {files}.',
  'main.notify.fileBackup.dryRunSuffix': ' (пробное)',
  'main.notify.fileBackup.failureFallback': 'Копирование файлов не завершено',

  'main.notify.fileRestore.titleSuccess': 'Восстановление файлов OPBS завершено',
  'main.notify.fileRestore.titleFailure': 'Сбой восстановления файлов OPBS',
  'main.notify.fileRestore.bodySuccess':
    'Восстановление файлов завершено{warnings} — восстановлено файлов: {count} в {target}.',

  'main.notify.scheduled.titleSuccess': 'OPBS завершён',
  'main.notify.scheduled.titleFailure': 'Сбой OPBS',
  'main.notify.scheduled.bodySuccess': '{name} завершил запись {mb} МБ в {dir}',
  'main.notify.scheduled.bodyFailure': 'Сбой {name}: {error}',
  'main.notify.scheduled.retryingTitle': 'Повторная попытка запланированной копии OPBS',
  'main.notify.scheduled.retryingBody':
    'Сбой {name}, повторная попытка ({attempt}/{max}) через {minutes} мин: {message}',

  'main.notify.verify.title': 'СБОЙ ПРОВЕРКИ OPBS',
  'main.notify.verify.body':
    'Не прошли проверку образов в {dir}: {count}. Восстановление может быть невозможно.',

  'main.notify.scrub.title': 'СБОЙ ПРОВЕРКИ ДАННЫХ OPBS',
  'main.notify.scrub.body':
    'После {repaired} исправлений паритета в {dir} по-прежнему не проходят проверку данные {count} образов. Восстановление может быть невозможно.',

  'main.notify.migrateDrill.title': 'СБОЙ ПРОБНОЙ МИГРАЦИИ OPBS',
  'main.notify.migrateDrill.body': 'Сбой пробного плана миграции для {name}: {error}',

  'main.notify.imageProtection.title': 'СБОЙ ЗАЩИТЫ ОБРАЗОВ OPBS',
  'main.notify.imageVerify.title': 'СБОЙ ПРОВЕРКИ ОБРАЗОВ OPBS',

  'main.notify.headlessVerify.title': 'Проверка OPBS',
  'main.notify.headlessVerify.ok': 'Проверено: блоков с успехом: {blocks}.',
  'main.notify.headlessVerify.failedDetailed': 'Проверка не удалась: {error}.',
  'main.notify.headlessVerify.failed': 'Проверка не удалась: {error}',
  'main.notify.headlessVerify.noFrameData': 'в образе нет данных кадров',
  'main.notify.headlessVerify.encrypted':
    'Этот образ зашифрован. Откройте его в OPBS, чтобы проверить с парольной фразой.',
  'main.notify.headlessVerify.unreadable': 'Не удалось прочитать образ: {error}',

  'main.notify.drill.fsValidationFailed': 'сбой проверки файловой системы',
  'main.notify.drill.restoreFailed': 'сбой восстановления',

  'main.shell.fileType': '{product} Образ диска',
  'main.shell.openVerb': 'Открыть в OPBS',
  'main.shell.browseVerb': 'Просмотреть файлы в OPBS',
  'main.shell.mountVerb': 'Смонтировать в OPBS',
  'main.shell.restoreVerb': 'Восстановить в OPBS',
  'main.shell.verifyVerb': 'Проверить в OPBS',
  'main.shell.unmountDriveVerb': 'Размонтировать диск образа OPBS',

  'main.driveMenu.title': 'OPBS',
  'main.driveMenu.notMounted': 'На диске {drive} не смонтирован образ OPBS.'
};
