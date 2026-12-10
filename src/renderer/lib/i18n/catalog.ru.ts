/**
 * Russian translation of the renderer UI.
 *
 * Layered over the English base catalog: every key missing here falls back to
 * English, so this file can grow area by area without ever blanking a label.
 * Keep `{name}` placeholders exactly as they are in `catalog.ts`.
 */
import type { PartialMessageCatalog } from './catalog';

export const ru: PartialMessageCatalog = {
  // App shell
  'app.tagline': 'Open Pickle Backup System',
  'app.loadingPage': 'Загрузка…',
  'app.footer.advancedView': 'Расширенный вид',
  'app.footer.checkForUpdates': 'Проверить обновления',
  'app.recovery.interrupted.title': 'Восстановление было прервано',
  'app.recovery.interrupted.targetDisk': 'диск {index}',
  'app.recovery.interrupted.targetFallback': 'его цель',
  'app.recovery.interrupted.body':
    'Восстановление {image} на {target} началось, но не завершилось. Цель может быть частично записана и может не загрузить Windows. Сейчас ничего не изменено — повторно запустите восстановление со страницы «Восстановить», когда будете готовы.',
  'app.recovery.interrupted.started': 'Начато {time}',
  'app.recovery.earlier.titlePrefix': 'Ранее: восстановление из среды восстановления ',
  'app.recovery.earlier.finished': 'завершено',
  'app.recovery.earlier.finishedOneWarning': 'завершено с 1 предупреждением',
  'app.recovery.earlier.finishedWarnings': 'завершено с {count} предупреждениями',
  'app.recovery.earlier.failedTitle': 'Ранее: восстановление из среды восстановления не удалось',
  'app.recovery.history.when': 'Это восстановление выполнялось {when} — до этой сессии. ',
  'app.recovery.history.generic':
    'Это отчёт о более раннем восстановлении, а не о том, что запущено только что. ',
  'app.recovery.logNote': ' Полный журнал: {path}.',
  'app.recovery.earlier.reportedMessages':
    'Вот сообщения, которые передала среда восстановления:',
  'app.recovery.earlier.completed': 'Оно завершилось успешно.',
  'app.recovery.earlier.didNotComplete': 'Оно не завершилось',
  'app.recovery.earlier.exitCode': ' (код завершения {code})',
  'app.recovery.earlier.errorSuffix': ' {error}',
  'app.recovery.earlier.failureTail':
    ' Повторите восстановление или запустите его с носителя восстановления.',

  // Navigation
  'nav.home': 'Главная',
  'nav.dashboard': 'Панель',
  'nav.newBackup': 'Новая копия',
  'nav.filesAndFolders': 'Файлы и папки',
  'nav.fileBackups': 'Копии файлов',
  'nav.restore': 'Восстановить',
  'nav.migrate': 'Миграция',
  'nav.partitionCopy': 'Копирование раздела',
  'nav.diskTools': 'Инструменты диска',
  'nav.repositories': 'Репозитории',
  'nav.schedules': 'Расписания',
  'nav.configBuilder': 'Конструктор конфигураций',
  'nav.browseFiles': 'Просмотр файлов',
  'nav.recoveryMedia': 'Носитель восстановления',
  'nav.volumeShadowCopy': 'Теневые копии',
  'nav.network': 'Сеть',
  'nav.logs': 'Журналы',
  'nav.settings': 'Настройки',
  'nav.running': 'Выполняется',

  // Home
  'home.title': 'Главная',
  'home.intro': 'Начните с резервной копии, восстановите файлы из образа или создайте носитель восстановления. Всё остальное доступно в расширенном виде.',
  'home.dateUnavailable': 'дата недоступна',
  'home.destinations.none': 'Назначения резервных копий пока не перечислены',
  'home.destinations.reachable': 'Доступно {reachable} из {total} назначений',
  'home.card.backup.title': 'Создать копию сейчас',
  'home.card.backup.body': 'Выберите, что захватить, и где сохранить образ.',
  'home.card.files.title': 'Копия файлов и папок',
  'home.card.files.body': 'Храните датированные зашифрованные версии выбранных файлов в репозитории.',
  'home.card.restore.title': 'Восстановить файлы',
  'home.card.restore.body': 'Выберите образ и следуйте шагам восстановления.',
  'home.card.browse.title': 'Просмотреть образ',
  'home.card.browse.body': 'Загляните в образ или смонтируйте его как диск.',
  'home.card.media.title': 'Носитель восстановления',
  'home.card.media.body': 'Создайте носитель для восстановления вне Windows.',
  'home.overview.title': 'Обзор резервных копий',
  'home.overview.checking': 'Проверка списка копий…',
  'home.overview.unavailable': 'Список копий сейчас недоступен. Вы всё ещё можете начать копирование или восстановление.',
  'home.overview.latest': 'Последний образ в списке',
  'home.overview.destinations': 'Назначения',
  'home.overview.destinationsHint': 'На основе текущей проверки назначений.',
  'home.overview.none.before': 'Копии пока не перечислены. Начните с ',
  'home.overview.none.after': ' выше.',
  'home.modeNote.before': 'Нужны расписания, инструменты диска или другие элементы управления? Используйте ',
  'home.modeNote.advanced': 'Расширенный вид',
  'home.modeNote.after': ' внизу боковой панели.',

  // Logs
  'logs.title': 'Журналы',
  'logs.refresh': 'Обновить',
  'logs.back': 'Назад',
  'logs.openFolder': 'Открыть папку',
  'logs.saveLog': 'Сохранить журнал',
  'logs.folder': 'Папка журналов:',
  'logs.saved': 'Журнал сохранён в {path}',
  'logs.error.save': 'Не удалось сохранить журнал',
  'logs.error.folder': 'Не удалось открыть папку журналов',
  'logs.error.list': 'Не удалось получить список журналов',
  'logs.error.read': 'Не удалось прочитать журнал',
  'logs.empty': 'Файлов журнала пока нет',
  'logs.loading': 'Загрузка…',
  'logs.selectFile': 'Выберите файл журнала',

  // Windows ADK prompt
  'adkPrompt.title': 'Windows ADK не найден',
  'adkPrompt.body': 'OPBS использует Windows ADK для создания носителей восстановления, а он ещё не установлен на этом компьютере.',
  'adkPrompt.installing.body': 'Загрузка и установка ADK (средства развёртывания + надстройка WinPE). Подтвердите запрос UAC и подождите — загружается около гигабайта, это может занять несколько минут.',
  'adkPrompt.error.install': 'Установка ADK не удалась.',
  'adkPrompt.install': 'Установить сейчас',
  'adkPrompt.dontShowAgain': 'Больше не показывать',
  'adkPrompt.later': 'Позже',
  'adkPrompt.installing': 'Установка…',
  'adkPrompt.retry': 'Повторить',

  // Passphrase input
  'passphrase.aria': 'Парольная фраза',
  'passphrase.hide': 'Скрыть парольную фразу',
  'passphrase.show': 'Показать парольную фразу',
  'passphrase.confirmPlaceholder': 'Введите ещё раз для подтверждения',
  'passphrase.confirmAria': 'Подтвердите парольную фразу',
  'passphrase.status.incomplete': 'Введите парольную фразу ещё раз для подтверждения.',
  'passphrase.status.match': 'Парольные фразы совпадают.',
  'passphrase.status.mismatch': 'Парольные фразы не совпадают.',

  // Splash screen
  'splash.status': 'Загрузка дисков и данных копий…',

  // Toast host
  'toast.checking.title': 'Проверка обновлений…',
  'toast.checking.body': 'Соединение с релизами GitHub.',
  'toast.available.title': 'Доступно обновление v{version}',
  'toast.available.body': 'Загрузка в фоне — можно продолжать работу.',
  'toast.upToDate.title': 'У вас последняя версия',
  'toast.upToDate.body': 'OPBS v{version} — последняя версия.',
  'toast.downloaded.title': 'Обновление готово к установке',
  'toast.downloaded.body': 'OPBS v{version} загружен. Перезапустите для применения или нажмите здесь, чтобы установить сейчас.',
  'toast.error.title': 'Не удалось проверить обновления',
  'toast.error.body': 'Неизвестная ошибка'
};
