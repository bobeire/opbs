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
  'toast.error.body': 'Неизвестная ошибка',

  // Settings
  'settings.title': 'Настройки',
  'settings.appearance': 'Внешний вид',
  'settings.theme.system': 'Как в Windows',
  'settings.theme.light': 'Светлая',
  'settings.theme.dark': 'Тёмная',
  'settings.interfaceView': 'Вид интерфейса',
  'settings.interfaceView.help':
    '«Расширенный» — текущий полный вид. «Стандартный» показывает сокращённую главную страницу и боковую панель. Выберите вид и нажмите «Сохранить настройки», чтобы применить.',
  'settings.interfaceView.advanced': 'Расширенный',
  'settings.interfaceView.standard': 'Стандартный',
  'settings.language': 'Язык',
  'settings.language.system': 'Системный по умолчанию',
  'settings.language.english': 'Английский',
  'settings.language.german': 'Немецкий',
  'settings.language.spanish': 'Испанский',
  'settings.language.chineseSimplified': 'Китайский (упрощённый)',
  'settings.language.french': 'Французский',
  'settings.language.portuguese': 'Португальский (Бразилия)',
  'settings.language.japanese': 'Японский',
  'settings.language.polish': 'Польский',
  'settings.language.irish': 'Ирландский',
  'settings.language.russian': 'Русский',
  'settings.language.help':
    'Дополнительные языки появляются здесь по мере появления переводов. Непереведённые строки отображаются на английском.',

  'settings.common.browse': 'Обзор',
  'settings.common.when': 'Когда запускать:',
  'settings.common.backupDirectory': 'Каталог копий:',
  'settings.common.selectFolder': 'Выберите папку...',
  'settings.common.testing': 'Проверка…',
  'settings.common.testConnection': 'Проверить соединение',
  'settings.common.connectionFailed': 'Не удалось подключиться: {error}',
  'settings.common.connectionFailedBare': 'Не удалось подключиться',
  'settings.common.host': 'Хост:',
  'settings.common.hostPlaceholder': 'backup.example.com',
  'settings.common.port': 'Порт:',
  'settings.common.username': 'Имя пользователя:',
  'settings.common.password': 'Пароль:',
  'settings.common.remotePath': 'Удалённый путь по умолчанию:',
  'settings.common.remotePathPlaceholder': 'opbs',
  'settings.common.newestImage': 'Последний образ',
  'settings.common.allImages': 'Все образы',
  'settings.common.unknown': 'неизвестно',
  'settings.common.notifyDrillFailure': 'Уведомлять о сбое пробного теста',
  'settings.common.imagePassphrase': 'Парольная фраза образа (оставьте пустой, если образы не зашифрованы):',

  'settings.backupDefaults.title': 'Параметры копирования по умолчанию',
  'settings.backupDefaults.compression': 'Уровень сжатия по умолчанию:',
  'settings.backupDefaults.compression.none': 'Нет',
  'settings.backupDefaults.compression.fast': 'Быстро',
  'settings.backupDefaults.compression.balanced': 'Сбалансированно',
  'settings.backupDefaults.compression.best': 'Лучшее',
  'settings.backupDefaults.compression.maximum': 'Максимум',
  'settings.backupDefaults.jobPriority': 'Приоритет дисковых задач:',
  'settings.backupDefaults.jobPriority.normal': 'Обычный — приоритет по умолчанию',
  'settings.backupDefaults.jobPriority.belowNormal': 'Ниже обычного — сохраняет отзывчивость ПК',
  'settings.backupDefaults.jobPriority.idle': 'Простой — использовать только свободное время ЦП',
  'settings.backupDefaults.jobPriority.help':
    'Снижает приоритет ЦП задач копирования, восстановления, клонирования и пробных тестов на время их выполнения. При занятой системе они могут выполняться дольше; записываемые и сохраняемые данные не меняются.',
  'settings.backupDefaults.verify': 'Включать проверку по умолчанию',
  'settings.backupDefaults.location': 'Расположение копий по умолчанию:',

  'settings.logging.title': 'Журналирование',
  'settings.logging.level': 'Уровень журнала:',
  'settings.logging.debug': 'Отладка',
  'settings.logging.info': 'Информация',
  'settings.logging.warn': 'Предупреждение',
  'settings.logging.error': 'Ошибка',

  'settings.retention.title': 'Хранение',
  'settings.retention.autoCleanup': 'Включить автоматическую очистку старых копий',
  'settings.retention.keepDays': 'Хранить копии (дней):',
  'settings.retention.keepFull': 'Сколько полных цепочек хранить:',
  'settings.retention.keepDeltas': 'Хвостовых разностей на цепочку:',

  'settings.compaction.title': 'Объединение цепочек',
  'settings.compaction.afterBackup': 'Автообъединение после копирования (разностей, 0 = выкл.):',
  'settings.compaction.help':
    'Когда запланированное копирование оставляет цепочку с не меньшим числом разностей, она сплющивается в один проверенный образ перед применением хранения. Старые элементы цепочки удаляются после размещения нового образа. 0 отключает автообъединение.',

  'settings.elevation.title': 'Повышение прав для копирования',
  'settings.elevation.help':
    'Копированию нужен прямой доступ к диску и VSS, что требует повышения прав. Зарегистрируйте задачу OPBS Helper один раз: после этого копии и запланированные копии выполняются с повышенными правами без запроса UAC.',
  'settings.elevation.registered': 'Задача OPBS Helper зарегистрирована. Копии выполняются без запросов UAC.',
  'settings.elevation.notRegistered':
    'Не зарегистрирована — каждая копия вызывает запрос UAC. Запланированные копии в 2 часа ночи завершатся ошибкой, если у компьютера никого нет.',
  'settings.elevation.registering': 'Регистрация...',
  'settings.elevation.register': 'Зарегистрировать задачу Helper (однократный UAC)',
  'settings.elevation.registrationFailed': 'Регистрация не удалась',

  'settings.verification.title': 'Запланированная проверка',
  'settings.verification.help':
    'Проверяет образы по расписанию, пока приложение открыто (права администратора не нужны). Для постоянно доступной проверки или копирования без интерфейса зарегистрируйте задачу Планировщика заданий Windows через CLI.',
  'settings.verification.enable': 'Включить запланированную проверку',
  'settings.verification.images': 'Образы для проверки:',
  'settings.verification.notifyFailure': 'Уведомлять о сбое проверки',

  'settings.drill.title': 'Запланированные пробные восстановления',
  'settings.drill.helpBefore':
    'Периодически восстанавливает самую новую незашифрованную копию из каталога на тестовый диск, читает её обратно с диска и проверяет файловые системы. Это доказывает сквозным образом, что «восстановление работает» — именно восстановление обычно выясняется в самый неподходящий момент. ',
  'settings.drill.helpStrong': 'Деструктивно:',
  'settings.drill.helpAfter':
    ' целевой диск будет перезаписан, поэтому выделите тестовый диск, данными которого можете пожертвовать.',
  'settings.drill.enable': 'Включить запланированные пробные восстановления',
  'settings.drill.directoryPlaceholder':
    'Выберите папку с образом для теста...',
  'settings.drill.passphrasePlaceholder':
    'Позволяет тестировать зашифрованные образы',
  'settings.drill.passphraseAria': 'Парольная фраза образа для запланированных тестов',
  'settings.drill.target': 'Целевой (тестовый) диск — будет перезаписан:',
  'settings.drill.diskOption': 'Диск {index} — {model}（{size}）',
  'settings.drill.verifyBeforeWrite': 'Проверить цепочку перед записью',

  'settings.migrateDrill.title': 'Запланированные пробные миграции',
  'settings.migrateDrill.helpBefore':
    'Периодически строит пробный план миграции (',
  'settings.migrateDrill.helpMid':
    ' — то же, что выполняет мастер миграции) по самому новому образу копии в каталоге для указанного ниже профиля. ',
  'settings.migrateDrill.helpStrong': 'Только чтение:',
  'settings.migrateDrill.helpAfter':
    ' ничего никогда не записывается — тест лишь доказывает, что образ по-прежнему даёт полный план без отказов, пока это копия, из которой можно мигрировать.',
  'settings.migrateDrill.enable': 'Включить запланированные пробные миграции',
  'settings.migrateDrill.profile': 'Профиль для планирования:',
  'settings.migrateDrill.profilePlaceholder':
    'например, rober (пользователь в Users/ внутри образа)',
  'settings.migrateDrill.passphrasePlaceholder':
    'Позволяет планировать по зашифрованным образам',
  'settings.migrateDrill.passphraseAria':
    'Парольная фраза образа для запланированных миграций',
  'settings.migrateDrill.lastPassed': 'Последний тест: УСПЕШНО — {at}',
  'settings.migrateDrill.lastFailed': 'Последний тест: НЕУДАЧНО — {at}',
  'settings.migrateDrill.none': 'Пробных миграций пока нет.',
  'settings.migrateDrill.plannedFiles': ' — запланировано файлов: {count}',
  'settings.migrateDrill.error': ' — {error}',

  'settings.scrub.title': 'Запланированная проверка данных',
  'settings.scrub.helpBefore':
    'Самовосстановление от битовой деградации: по расписанию читает каждый блок каждого образа и восстанавливает повреждённые блоки из файла чётности XOR (',
  'settings.scrub.helpAfter':
    '), создаваемого автоматически после каждой копии. Блок исправляется — а не только сообщается — когда есть чётность.',
  'settings.scrub.enable': 'Включить запланированную проверку данных',
  'settings.scrub.folderPlaceholder':
    'Выберите папку с образами для проверки...',
  'settings.scrub.scope': 'Область:',
  'settings.scrub.scopeAll': 'Все образы',
  'settings.scrub.scopeNewest': 'Только самый новый образ',
  'settings.scrub.repair':
    'Исправлять повреждённые блоки из чётности, если доступна',
  'settings.scrub.notifyFailure':
    'Уведомлять, если проверка данных продолжает сообщать об ошибках',

  'settings.imageProtection.title': 'Защита образов',
  'settings.imageProtection.helpBefore':
    'Необязательный мониторинг репозитория OPBS (не обычной папки копий). Быстрый сторож только для чтения проверяет подписанный журнал и метаданные файлов при запуске и через интервалы; запланированная полная',
  'settings.imageProtection.helpAfter':
    ' прочитывает образы и вычисляет их хеши. Здесь ничего не исправляется, не разблокируется, не обрезается и не удаляется.',
  'settings.imageProtection.enable': 'Включить защиту образов',
  'settings.imageProtection.repoDir': 'Каталог репозитория:',
  'settings.imageProtection.repoPlaceholder':
    'Выберите репозиторий OPBS для мониторинга...',
  'settings.imageProtection.interval':
    'Интервал быстрой проверки (минуты, 5–1440):',
  'settings.imageProtection.cron': 'Cron полной проверки:',
  'settings.imageProtection.cronPlaceholder': '0 3 * * * (ежедневно в 03:00)',
  'settings.imageProtection.passphrase':
    'Пароль репозитория (только для репозиториев с ключом-паролем):',
  'settings.imageProtection.passphraseAria':
    'Пароль репозитория защиты образов',
  'settings.imageProtection.notifyFailure':
    'Уведомлять меня при сбое проверки (использует настройки уведомлений)',
  'settings.imageProtection.checking': 'Проверка…',
  'settings.imageProtection.checkNow': 'Проверить сейчас (быстро)',
  'settings.imageProtection.checkOk':
    'Последняя проверка: OK — проверено файлов: {files}, seq журнала {seq}.',
  'settings.imageProtection.checkOkBaseline':
    'Последняя проверка: OK — проверено файлов: {files}, seq журнала {seq} (базовая линия обновлена).',
  'settings.imageProtection.checkFailed':
    'Последняя проверка: СБОЙ — проблем: {count}.',
  'settings.imageProtection.problem': '[{kind}] {detail}',

  'settings.s3.title': 'Облако (S3)',
  'settings.s3.helpBefore': 'Учётные данные для копирования в назначения ',
  'settings.s3.helpMid':
    '. URI назначения в мастере копирования по-прежнему определяет, в какой бакет и с каким префиксом выполняется запись; профиль здесь задаёт ключи доступа, регион и конечную точку. Любые переменные среды ',
  'settings.s3.helpAfter': ' имеют приоритет, если заданы.',
  'settings.s3.region': 'Регион:',
  'settings.s3.regionPlaceholder': 'us-east-1',
  'settings.s3.endpoint': 'Конечная точка (необязательно, собственная/совместимая с S3):',
  'settings.s3.endpointPlaceholder': 'https://minio.local',
  'settings.s3.bucket': 'Бакет по умолчанию:',
  'settings.s3.bucketPlaceholder': 'my-backups',
  'settings.s3.prefix': 'Префикс по умолчанию:',
  'settings.s3.prefixPlaceholder': 'opbs/',
  'settings.s3.accessKey': 'Идентификатор ключа доступа:',
  'settings.s3.accessKeyAria': 'Идентификатор ключа доступа S3',
  'settings.s3.secretKey': 'Секретный ключ доступа:',
  'settings.s3.secretKeyAria': 'Секретный ключ доступа S3',
  'settings.s3.forcePathStyle':
    'Принудительно использовать запросы в стиле пути (MinIO и большинство конечных точек, совместимых с S3)',
  'settings.s3.objectLock': 'Режим Object Lock (WORM):',
  'settings.s3.objectLockOff': 'Выкл.',
  'settings.s3.objectLockGovernance':
    'GOVERNANCE (администраторы могут обойти)',
  'settings.s3.objectLockCompliance':
    'COMPLIANCE (нельзя сократить)',
  'settings.s3.retention': 'Срок блокировки (дней):',
  'settings.s3.hintBefore': 'Если задано, каждый объект, загруженный в назначение ',
  'settings.s3.hintMid':
    ' (образы, сопутствующие файлы, ручные загрузки цепочек), получает заголовки хранения S3 Object Lock и становится неудаляемым и неизменяемым в S3 на срок хранения — ',
  'settings.s3.hintStrong': 'настоящий WORM',
  'settings.s3.hintAfter':
    ', даже для локального администратора. В бакете должен быть включён Object Lock (с хранением по умолчанию или без); иначе загрузка завершится ошибкой S3.',
  'settings.cloud.connectedKeys':
    'Подключено — в расположении по умолчанию найдено ключей: {count}.',
  'settings.cloud.connectedFiles':
    'Подключено — в расположении по умолчанию найдено файлов: {count}.',

  'settings.sftp.title': 'Облако (SFTP)',
  'settings.sftp.helpBefore': 'Учётные данные для копирования в назначения ',
  'settings.sftp.helpMid':
    '. URI назначения в мастере копирования по-прежнему определяет хост и папку; профиль здесь задаёт учётные данные и резервный путь. Любые переменные среды ',
  'settings.sftp.helpAfter':
    ' имеют приоритет, если заданы. Закрытый ключ может быть путём к файлу PEM.',
  'settings.sftp.privateKey': 'Закрытый ключ (путь к файлу PEM):',
  'settings.sftp.privateKeyPlaceholder': 'C:\\\\keys\\\\backup_ed25519',
  'settings.sftp.passwordAria': 'Пароль SFTP',

  'settings.ftp.title': 'Облако (FTP/FTPS)',
  'settings.ftp.helpBefore': 'Учётные данные для копирования в назначения ',
  'settings.ftp.helpMid1':
    '. URI назначения в мастере копирования по-прежнему определяет хост и папку; профиль здесь задаёт учётные данные, резервный путь и режим TLS. ',
  'settings.ftp.helpMid2':
    ' имеет приоритет перед переменными среды, если задан. Обычный FTP передаёт учётные данные и имена файлов открытым текстом — предпочитайте ',
  'settings.ftp.helpMid3': ' (',
  'settings.ftp.helpAfter':
    '), если сервер не поддерживает только устаревшие протоколы. Сами образы в любом случае остаются зашифрованными AES-256-GCM.',
  'settings.ftp.security': 'Безопасность соединения:',
  'settings.ftp.helpStrong': 'Явный TLS',
  'settings.ftp.secureExplicit': 'Явный TLS (ftps://, рекомендуется)',
  'settings.ftp.secureImplicit': 'Неявный TLS (порт 990)',
  'settings.ftp.securePlain': 'Обычный FTP (без шифрования)',
  'settings.ftp.passwordAria': 'Пароль FTP',

  'settings.notifications.title': 'Уведомления',
  'settings.notifications.enable': 'Включить уведомления',
  'settings.notifications.failure': 'Уведомлять при сбое',
  'settings.notifications.success': 'Уведомлять при успехе',
  'settings.notifications.webhook': 'URL вебхука (необязательно):',
  'settings.notifications.webhookPlaceholder': 'https://example.com/hook',
  'settings.notifications.email.enable': 'Отправлять уведомления по электронной почте',
  'settings.notifications.email.help':
    'Электронная почта использует те же параметры успеха/сбоя, что и уведомления рабочего стола и вебхук.',
  'settings.notifications.email.host': 'SMTP-сервер:',
  'settings.notifications.email.port': 'Порт SMTP:',
  'settings.notifications.email.secure': 'Использовать неявный TLS (обычно порт 465)',
  'settings.notifications.email.secureHint':
    'Оставьте выключенным для STARTTLS (обычно порт 587). Включите, если провайдер требует TLS-соединение с самого начала.',
  'settings.notifications.email.username': 'Имя пользователя SMTP (необязательно):',
  'settings.notifications.email.password': 'Пароль SMTP:',
  'settings.notifications.email.from': 'Адрес отправителя:',
  'settings.notifications.email.to': 'Адрес получателя:',
  'settings.notifications.email.test': 'Отправить тестовое письмо',
  'settings.notifications.email.testOk': 'Тестовое письмо отправлено. Проверьте входящие.',

  'settings.errorReporting.title': 'Отчёты об ошибках',
  'settings.errorReporting.help':
    'Добровольно отправляйте анонимные отчёты о сбоях и ошибках. Локальные пути к файлам удаляются из трассировок стека до того, как что-либо покинет этот компьютер.',
  'settings.errorReporting.enable': 'Отправлять анонимные отчёты об ошибках',
  'settings.errorReporting.endpoint': 'URL конечной точки отчётов об ошибках:',
  'settings.errorReporting.endpointPlaceholder':
    'https://your-server.example.com/report',
  'settings.errorReporting.hint':
    'Отчёты группируются и отправляются в формате JSON. Оставьте пустым, чтобы сохранять ошибки только локально.',

  'settings.fileAssociations.title': 'Связи файлов',
  'settings.fileAssociations.help':
    'Регистрирует OPBS как обработчик образов копий .opbs в Windows. Это включает контекстное меню (просмотр, монтирование, восстановление, проверка) и открытие двойным щелчком. Изменения применяются сразу и сохраняются между обновлениями.',
  'settings.fileAssociations.enable': 'Связать образы .opbs с OPBS',

  'settings.startup.title': 'Запуск',
  'settings.startup.adkPrompt': 'Показывать запрос Windows ADK при запуске',
  'settings.startup.adkHelp':
    'Запрос Windows ADK предлагает установить ADK, необходимый для создания носителей восстановления. Если вы только копируете, просматриваете и восстанавливаете образы, запрос можно отключить здесь.',
  'settings.startup.checkUpdates': 'Проверять обновления при запуске',
  'settings.startup.checkUpdatesHelp':
    'Если включено, OPBS при запуске тихо проверяет новые версии и загружает одну в фоне, чтобы установить её при выходе. Если выключено, OPBS никогда сам не обращается к GitHub — нет проверки при запуске и нет уведомления об ошибке, если брандмауэр блокирует. Кнопка «Проверить обновления» работает всегда. Применяется при следующем запуске.',

  'settings.settingsBackup.title': 'Копия настроек',
  'settings.settingsBackup.help':
    'Экспортируйте настройки и запланированные копии в файл JSON или восстановите их из предыдущего экспорта.',
  'settings.settingsBackup.export': 'Экспортировать настройки',
  'settings.settingsBackup.import': 'Импортировать настройки',
  'settings.settingsBackup.exported': 'Экспортировано в {path}',
  'settings.settingsBackup.exportFailed': 'Экспорт не удался',
  'settings.settingsBackup.imported': 'Настройки импортированы.',
  'settings.settingsBackup.importFailed': 'Импорт не удался',

  'settings.save': 'Сохранить настройки'
};
