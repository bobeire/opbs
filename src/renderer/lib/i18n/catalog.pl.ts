/**
 * Polish translation of the renderer UI.
 *
 * Layered over the English base catalog: every key missing here falls back to
 * English, so this file can grow area by area without ever blanking a label.
 * Keep `{name}` placeholders exactly as they are in `catalog.ts`.
 */
import type { PartialMessageCatalog } from './catalog';

export const pl: PartialMessageCatalog = {
  // App shell
  'app.tagline': 'Open Pickle Backup System',
  'app.loadingPage': 'Ładowanie…',
  'app.footer.advancedView': 'Widok zaawansowany',
  'app.footer.checkForUpdates': 'Sprawdź aktualizacje',
  'app.recovery.interrupted.title': 'Przywracanie zostało przerwane',
  'app.recovery.interrupted.targetDisk': 'dysk {index}',
  'app.recovery.interrupted.targetFallback': 'jego cel',
  'app.recovery.interrupted.body':
    'Przywracanie {image} na {target} rozpoczęło się, ale nie zakończyło. Cel może być częściowo zapisany i może nie uruchomić Windows. Nic nie zostało teraz zmienione — uruchom przywracanie ponownie na stronie Przywróć, gdy będziesz gotowy.',
  'app.recovery.interrupted.started': 'Rozpoczęto {time}',
  'app.recovery.earlier.titlePrefix': 'Wcześniej: przywracanie ze środowiska odzyskiwania ',
  'app.recovery.earlier.finished': 'zakończone',
  'app.recovery.earlier.finishedOneWarning': 'zakończone z 1 ostrzeżeniem',
  'app.recovery.earlier.finishedWarnings': 'zakończone z {count} ostrzeżeniami',
  'app.recovery.earlier.failedTitle': 'Wcześniej: przywracanie ze środowiska odzyskiwania nie powiodło się',
  'app.recovery.history.when': 'To przywracanie zostało uruchomione {when} — przed tą sesją. ',
  'app.recovery.history.generic':
    'To raport z wcześniejszego przywracania, a nie z tego, co właśnie uruchomiono. ',
  'app.recovery.logNote': ' Pełny dziennik: {path}.',
  'app.recovery.earlier.reportedMessages': 'To komunikaty zgłoszone przez środowisko odzyskiwania:',
  'app.recovery.earlier.completed': 'Zakończyło się pomyślnie.',
  'app.recovery.earlier.didNotComplete': 'Nie zakończyło się',
  'app.recovery.earlier.exitCode': ' (kod wyjścia {code})',
  'app.recovery.earlier.errorSuffix': ' {error}',
  'app.recovery.earlier.failureTail':
    ' Spróbuj przywrócić ponownie lub uruchom to z nośnika odzyskiwania.',

  // Navigation
  'nav.home': 'Strona główna',
  'nav.dashboard': 'Pulpit',
  'nav.newBackup': 'Nowa kopia zapasowa',
  'nav.filesAndFolders': 'Pliki i foldery',
  'nav.fileBackups': 'Kopie plików',
  'nav.restore': 'Przywróć',
  'nav.migrate': 'Migruj',
  'nav.partitionCopy': 'Kopiowanie partycji',
  'nav.diskTools': 'Narzędzia dyskowe',
  'nav.repositories': 'Repozytoria',
  'nav.schedules': 'Harmonogramy',
  'nav.configBuilder': 'Kreator konfiguracji',
  'nav.browseFiles': 'Przeglądaj pliki',
  'nav.recoveryMedia': 'Nośnik odzyskiwania',
  'nav.volumeShadowCopy': 'Kopie w tle woluminu',
  'nav.network': 'Sieć',
  'nav.logs': 'Dzienniki',
  'nav.settings': 'Ustawienia',
  'nav.running': 'W toku',

  // Home
  'home.title': 'Strona główna',
  'home.intro': 'Zacznij od kopii zapasowej, przywróć pliki z obrazu lub utwórz nośnik odzyskiwania. Wszystko inne pozostaje dostępne w widoku zaawansowanym.',
  'home.dateUnavailable': 'data niedostępna',
  'home.destinations.none': 'Nie wymieniono jeszcze żadnych miejsc docelowych kopii',
  'home.destinations.reachable': '{reachable} z {total} celów osiągalnych',
  'home.card.backup.title': 'Utwórz kopię teraz',
  'home.card.backup.body': 'Wybierz, co przechwycić i gdzie zapisać obraz.',
  'home.card.files.title': 'Kopia plików i folderów',
  'home.card.files.body': 'Zachowaj datowane, zaszyfrowane wersje wybranych plików w repozytorium.',
  'home.card.restore.title': 'Przywróć pliki',
  'home.card.restore.body': 'Wybierz obraz i postępuj zgodnie z krokami przywracania.',
  'home.card.browse.title': 'Przeglądaj obraz',
  'home.card.browse.body': 'Zajrzyj do obrazu lub zamontuj go jako dysk.',
  'home.card.media.title': 'Nośnik odzyskiwania',
  'home.card.media.body': 'Utwórz nośnik do przywracania poza Windows.',
  'home.overview.title': 'Przegląd kopii zapasowych',
  'home.overview.checking': 'Sprawdzanie listy kopii…',
  'home.overview.unavailable': 'Lista kopii zapasowych jest teraz niedostępna. Nadal możesz rozpocząć kopię lub przywracanie.',
  'home.overview.latest': 'Ostatnio wymieniony obraz',
  'home.overview.destinations': 'Miejsca docelowe',
  'home.overview.destinationsHint': 'Na podstawie bieżącego sprawdzania miejsc docelowych.',
  'home.overview.none.before': 'Nie wymieniono jeszcze żadnych kopii. Zacznij od ',
  'home.overview.none.after': ' powyżej.',
  'home.modeNote.before': 'Potrzebujesz harmonogramów, narzędzi dyskowych lub innych elementów sterujących? Użyj ',
  'home.modeNote.advanced': 'Widok zaawansowany',
  'home.modeNote.after': ' na dole paska bocznego.',

  // Logs
  'logs.title': 'Dzienniki',
  'logs.refresh': 'Odśwież',
  'logs.back': 'Wstecz',
  'logs.openFolder': 'Otwórz folder',
  'logs.saveLog': 'Zapisz dziennik',
  'logs.folder': 'Folder dzienników:',
  'logs.saved': 'Dziennik zapisano w {path}',
  'logs.error.save': 'Nie udało się zapisać dziennika',
  'logs.error.folder': 'Nie udało się otworzyć folderu dzienników',
  'logs.error.list': 'Nie udało się wyświetlić dzienników',
  'logs.error.read': 'Nie udało się odczytać dziennika',
  'logs.empty': 'Brak plików dziennika',
  'logs.loading': 'Ładowanie…',
  'logs.selectFile': 'Wybierz plik dziennika',

  // Windows ADK prompt
  'adkPrompt.title': 'Nie znaleziono Windows ADK',
  'adkPrompt.body': 'OPBS używa Windows ADK do tworzenia nośników odzyskiwania, a nie jest on jeszcze zainstalowany na tym komputerze.',
  'adkPrompt.installing.body': 'Pobieranie i instalacja ADK (narzędzia wdrażania + dodatek WinPE). Potwierdź monit UAC i poczekaj — pobierany jest około 1 GB, co może potrwać kilka minut.',
  'adkPrompt.error.install': 'Instalacja ADK nie powiodła się.',
  'adkPrompt.install': 'Zainstaluj teraz',
  'adkPrompt.dontShowAgain': 'Nie pokazuj ponownie',
  'adkPrompt.later': 'Później',
  'adkPrompt.installing': 'Instalowanie…',
  'adkPrompt.retry': 'Ponów',

  // Passphrase input
  'passphrase.aria': 'Hasło',
  'passphrase.hide': 'Ukryj hasło',
  'passphrase.show': 'Pokaż hasło',
  'passphrase.confirmPlaceholder': 'Wpisz ponownie, aby potwierdzić',
  'passphrase.confirmAria': 'Potwierdź hasło',
  'passphrase.status.incomplete': 'Wpisz ponownie hasło, aby potwierdzić.',
  'passphrase.status.match': 'Hasła są zgodne.',
  'passphrase.status.mismatch': 'Hasła nie są zgodne.',

  // Splash screen
  'splash.status': 'Ładowanie dysków i danych kopii…',

  // Toast host
  'toast.checking.title': 'Sprawdzanie aktualizacji…',
  'toast.checking.body': 'Łączenie z wydaniami GitHub.',
  'toast.available.title': 'Dostępna aktualizacja v{version}',
  'toast.available.body': 'Pobieranie w tle — możesz kontynuować pracę.',
  'toast.upToDate.title': 'Wszystko jest aktualne',
  'toast.upToDate.body': 'OPBS v{version} to najnowsza wersja.',
  'toast.downloaded.title': 'Aktualizacja gotowa do instalacji',
  'toast.downloaded.body': 'Pobrano OPBS v{version}. Uruchom ponownie, aby zastosować, lub kliknij tutaj, aby zainstalować teraz.',
  'toast.error.title': 'Sprawdzanie aktualizacji nie powiodło się',
  'toast.error.body': 'Nieznany błąd',

  // Settings
  'settings.title': 'Ustawienia',
  'settings.appearance': 'Wygląd',
  'settings.theme.system': 'Dopasuj do Windows',
  'settings.theme.light': 'Jasny',
  'settings.theme.dark': 'Ciemny',
  'settings.interfaceView': 'Widok interfejsu',
  'settings.interfaceView.help':
    'Zaawansowany to bieżący pełny widok. Standardowy pokazuje krótszą stronę główną i pasek boczny. Wybierz widok, a następnie użyj polecenia Zapisz ustawienia, aby go zastosować.',
  'settings.interfaceView.advanced': 'Zaawansowany',
  'settings.interfaceView.standard': 'Standardowy',
  'settings.language': 'Język',
  'settings.language.system': 'Domyślny systemowy',
  'settings.language.english': 'Angielski',
  'settings.language.german': 'Niemiecki',
  'settings.language.spanish': 'Hiszpański',
  'settings.language.chineseSimplified': 'Chiński (uproszczony)',
  'settings.language.french': 'Francuski',
  'settings.language.portuguese': 'Portugalski (Brazylia)',
  'settings.language.japanese': 'Japoński',
  'settings.language.polish': 'Polski',
  'settings.language.help':
    'Dodatkowe języki pojawiają się tutaj, gdy dostępne są tłumaczenia. Wszystko, co nie zostało przetłumaczone, jest wyświetlane po angielsku.',

  'settings.common.browse': 'Przeglądaj',
  'settings.common.when': 'Kiedy uruchomić:',
  'settings.common.backupDirectory': 'Katalog kopii:',
  'settings.common.selectFolder': 'Wybierz folder...',
  'settings.common.testing': 'Testowanie…',
  'settings.common.testConnection': 'Testuj połączenie',
  'settings.common.connectionFailed': 'Połączenie nie powiodło się: {error}',
  'settings.common.connectionFailedBare': 'Połączenie nie powiodło się',
  'settings.common.host': 'Host:',
  'settings.common.hostPlaceholder': 'backup.example.com',
  'settings.common.port': 'Port:',
  'settings.common.username': 'Nazwa użytkownika:',
  'settings.common.password': 'Hasło:',
  'settings.common.remotePath': 'Domyślna ścieżka zdalna:',
  'settings.common.remotePathPlaceholder': 'opbs',
  'settings.common.newestImage': 'Najnowszy obraz',
  'settings.common.allImages': 'Wszystkie obrazy',
  'settings.common.unknown': 'nieznany',
  'settings.common.notifyDrillFailure': 'Powiadamiaj, gdy próbny test się nie powiedzie',
  'settings.common.imagePassphrase': 'Hasło obrazu (pozostaw puste, jeśli obrazy nie są zaszyfrowane):',

  'settings.backupDefaults.title': 'Domyślne ustawienia kopii',
  'settings.backupDefaults.compression': 'Domyślny poziom kompresji:',
  'settings.backupDefaults.compression.none': 'Brak',
  'settings.backupDefaults.compression.fast': 'Szybka',
  'settings.backupDefaults.compression.balanced': 'Zrównoważona',
  'settings.backupDefaults.compression.best': 'Najlepsza',
  'settings.backupDefaults.compression.maximum': 'Maksymalna',
  'settings.backupDefaults.jobPriority': 'Priorytet zadań dyskowych:',
  'settings.backupDefaults.jobPriority.normal': 'Normalny — domyślny priorytet',
  'settings.backupDefaults.jobPriority.belowNormal': 'Poniżej normalnego — zachowuje responsywność komputera',
  'settings.backupDefaults.jobPriority.idle': 'Bezczynność — używaj tylko wolnego CPU',
  'settings.backupDefaults.jobPriority.help':
    'Obniża priorytet CPU zadań kopiowania, przywracania, klonowania i testów dyskowych na czas ich wykonywania. Przy zajętym systemie mogą trwać dłużej; nie zmienia zapisywanych danych.',
  'settings.backupDefaults.verify': 'Domyślnie włączaj weryfikację',
  'settings.backupDefaults.location': 'Domyślna lokalizacja kopii:',

  'settings.logging.title': 'Rejestrowanie',
  'settings.logging.level': 'Poziom dziennika:',
  'settings.logging.debug': 'Debugowanie',
  'settings.logging.info': 'Informacje',
  'settings.logging.warn': 'Ostrzeżenie',
  'settings.logging.error': 'Błąd',

  'settings.retention.title': 'Przechowywanie',
  'settings.retention.autoCleanup': 'Włącz automatyczne czyszczenie starych kopii',
  'settings.retention.keepDays': 'Przechowuj kopie przez (dni):',
  'settings.retention.keepFull': 'Liczba pełnych łańcuchów do zachowania:',
  'settings.retention.keepDeltas': 'Końcowe delty na łańcuch:',

  'settings.compaction.title': 'Łączenie łańcuchów',
  'settings.compaction.afterBackup': 'Automatyczne łączenie po kopii (delty, 0 = wyłączone):',
  'settings.compaction.help':
    'Gdy zaplanowana kopia pozostawi łańcuch z co najmniej tyloma deltami, jest on spłaszczany do jednego zweryfikowanego obrazu przed uruchomieniem przechowywania. Stare elementy łańcucha są usuwane po umieszczeniu nowego obrazu. 0 wyłącza automatyczne łączenie.',

  'settings.elevation.title': 'Podniesienie uprawnień dla kopii',
  'settings.elevation.help':
    'Kopie wymagają surowego dostępu do dysku i VSS, co wymaga podniesienia uprawnień. Zarejestruj raz zadanie OPBS Helper, a kopie i kopie zaplanowane będą działać z podniesionymi uprawnieniami bez monitu UAC.',
  'settings.elevation.registered': 'Zadanie OPBS Helper jest zarejestrowane. Kopie działają bez monitów UAC.',
  'settings.elevation.notRegistered':
    'Niezarejestrowane — każda kopia wywoła monit UAC. Zaplanowane kopie o 2:00 w nocy zakończą się niepowodzeniem, jeśli nikogo nie ma przy komputerze.',
  'settings.elevation.registering': 'Rejestrowanie...',
  'settings.elevation.register': 'Zarejestruj zadanie Helper (jednorazowy UAC)',
  'settings.elevation.registrationFailed': 'Rejestracja nie powiodła się',

  'settings.verification.title': 'Zaplanowana weryfikacja',
  'settings.verification.help':
    'Weryfikuje obrazy według harmonogramu, gdy aplikacja jest otwarta (bez potrzeby podnoszenia uprawnień). W przypadku stale działającej weryfikacji lub kopii bez interfejsu zarejestruj zadanie Planisty zadań Windows z poziomu CLI.',
  'settings.verification.enable': 'Włącz zaplanowaną weryfikację',
  'settings.verification.images': 'Obrazy do sprawdzenia:',
  'settings.verification.notifyFailure': 'Powiadamiaj o niepowodzeniu weryfikacji',

  'settings.drill.title': 'Zaplanowane próbne testy przywracania',
  'settings.drill.helpBefore':
    'Okresowo przywraca najnowszą niezaszyfrowaną kopię z katalogu na dysk testowy, odczytuje ją z powrotem i weryfikuje systemy plików. To dowodzi kompleksowo, że „przywracanie działa” — przywracanie to część, o której dowiadujesz się w najgorszym momencie. ',
  'settings.drill.helpStrong': 'Operacja destrukcyjna:',
  'settings.drill.helpAfter':
    ' dysk docelowy zostanie nadpisany, więc przeznacz na to dysk testowy, którego dane możesz utracić.',
  'settings.drill.enable': 'Włącz zaplanowane próbne testy przywracania',
  'settings.drill.directoryPlaceholder':
    'Wybierz folder z obrazem do testu...',
  'settings.drill.passphrasePlaceholder':
    'Pozwala testować zaszyfrowane obrazy',
  'settings.drill.passphraseAria': 'Hasło obrazu dla zaplanowanych testów',
  'settings.drill.target': 'Dysk docelowy (testowy) — zostanie nadpisany:',
  'settings.drill.diskOption': 'Dysk {index} — {model} ({size})',
  'settings.drill.verifyBeforeWrite': 'Zweryfikuj łańcuch przed zapisem',

  'settings.migrateDrill.title': 'Zaplanowane próbne testy migracji',
  'settings.migrateDrill.helpBefore': 'Okresowo buduje plan migracji próbnej (',
  'settings.migrateDrill.helpMid':
    ' — to samo, co uruchamia kreator migracji) dla najnowszego obrazu kopii w katalogu, dla podanego poniżej profilu. ',
  'settings.migrateDrill.helpStrong': 'Tylko odczyt:',
  'settings.migrateDrill.helpAfter':
    ' nic nigdy nie jest zapisywane — test jedynie dowodzi, że obraz nadal daje kompletny plan bez odmów, dopóki jest kopią, z której można migrować.',
  'settings.migrateDrill.enable': 'Włącz zaplanowane próbne testy migracji',
  'settings.migrateDrill.profile': 'Profil do planowania:',
  'settings.migrateDrill.profilePlaceholder':
    'np. rober (użytkownik w Users/ w obrazie)',
  'settings.migrateDrill.passphrasePlaceholder':
    'Pozwala planować na zaszyfrowanych obrazach',
  'settings.migrateDrill.passphraseAria':
    'Hasło obrazu dla zaplanowanych testów migracji',
  'settings.migrateDrill.lastPassed': 'Ostatni test: ZALICZONY — {at}',
  'settings.migrateDrill.lastFailed': 'Ostatni test: NIEZALICZONY — {at}',
  'settings.migrateDrill.none': 'Brak zapisanych testów migracji.',
  'settings.migrateDrill.plannedFiles': ' — zaplanowano {count} plik(ów)',
  'settings.migrateDrill.error': ' — {error}',

  'settings.scrub.title': 'Zaplanowane sprawdzanie danych',
  'settings.scrub.helpBefore':
    'Samonaprawa przed degradacją bitów: okresowo odczytuje każdy blok każdego obrazu i odbudowuje uszkodzone bloki z pliku parzystości XOR (',
  'settings.scrub.helpAfter':
    ') zapisywanego automatycznie po każdej kopii. Blok jest naprawiany — nie tylko zgłaszany — gdy tylko istnieje parzystość.',
  'settings.scrub.enable': 'Włącz zaplanowane sprawdzanie danych',
  'settings.scrub.folderPlaceholder':
    'Wybierz folder z obrazami do sprawdzenia...',
  'settings.scrub.scope': 'Zakres:',
  'settings.scrub.scopeAll': 'Wszystkie obrazy',
  'settings.scrub.scopeNewest': 'Tylko najnowszy obraz',
  'settings.scrub.repair':
    'Napraw uszkodzone bloki z parzystości, jeśli dostępna',
  'settings.scrub.notifyFailure':
    'Powiadamiaj, gdy sprawdzanie nadal zgłasza błędy',

  'settings.imageProtection.title': 'Ochrona obrazów',
  'settings.imageProtection.helpBefore':
    'Opcjonalne monitorowanie repozytorium OPBS (nie zwykłego folderu kopii). Szybki, tylko do odczytu strażnik sprawdza podpisany dziennik i metadane plików przy starcie i w interwałach; zaplanowana pełna',
  'settings.imageProtection.helpAfter':
    ' odczytuje obrazy i oblicza ich skróty. Nic tutaj nie naprawia, nie odblokowuje, nie przycina ani nie usuwa.',
  'settings.imageProtection.enable': 'Włącz ochronę obrazów',
  'settings.imageProtection.repoDir': 'Katalog repozytorium:',
  'settings.imageProtection.repoPlaceholder':
    'Wybierz repozytorium OPBS do monitorowania...',
  'settings.imageProtection.interval':
    'Interwał szybkiego sprawdzania (minuty, 5–1440):',
  'settings.imageProtection.cron': 'Cron pełnej weryfikacji:',
  'settings.imageProtection.cronPlaceholder': '0 3 * * * (codziennie o 03:00)',
  'settings.imageProtection.passphrase':
    'Hasło repozytorium (tylko dla repozytoriów z hasłem klucza):',
  'settings.imageProtection.passphraseAria':
    'Hasło repozytorium ochrony obrazów',
  'settings.imageProtection.notifyFailure':
    'Powiadom mnie, jeśli sprawdzanie się nie powiedzie (używa ustawień powiadomień)',
  'settings.imageProtection.checking': 'Sprawdzanie…',
  'settings.imageProtection.checkNow': 'Sprawdź teraz (szybko)',
  'settings.imageProtection.checkOk':
    'Ostatnie sprawdzenie OK — sprawdzono {files} plik(ów), sekwencja dziennika {seq}.',
  'settings.imageProtection.checkOkBaseline':
    'Ostatnie sprawdzenie OK — sprawdzono {files} plik(ów), sekwencja dziennika {seq} (odświeżono punkt odniesienia).',
  'settings.imageProtection.checkFailed':
    'Ostatnie sprawdzenie NIE POWIODŁO SIĘ — {count} problem(ów).',
  'settings.imageProtection.problem': '[{kind}] {detail}',

  'settings.s3.title': 'Chmura (S3)',
  'settings.s3.helpBefore': 'Dane logowania do kopii w miejscach docelowych ',
  'settings.s3.helpMid':
    '. Docelowy URI w kreatorze kopii nadal określa zapisywany zasobnik i prefiks; profil tutaj dostarcza klucze dostępu, region i punkt końcowy. Wszelkie zmienne środowiskowe ',
  'settings.s3.helpAfter': ' mają pierwszeństwo, gdy są ustawione.',
  'settings.s3.region': 'Region:',
  'settings.s3.regionPlaceholder': 'us-east-1',
  'settings.s3.endpoint': 'Punkt końcowy (opcjonalnie, własny/zgodny z S3):',
  'settings.s3.endpointPlaceholder': 'https://minio.local',
  'settings.s3.bucket': 'Domyślny zasobnik:',
  'settings.s3.bucketPlaceholder': 'my-backups',
  'settings.s3.prefix': 'Domyślny prefiks:',
  'settings.s3.prefixPlaceholder': 'opbs/',
  'settings.s3.accessKey': 'Identyfikator klucza dostępu:',
  'settings.s3.accessKeyAria': 'Identyfikator klucza dostępu S3',
  'settings.s3.secretKey': 'Tajny klucz dostępu:',
  'settings.s3.secretKeyAria': 'Tajny klucz dostępu S3',
  'settings.s3.forcePathStyle':
    'Wymuszaj żądania w stylu ścieżki (MinIO i większość punktów końcowych zgodnych z S3)',
  'settings.s3.objectLock': 'Tryb Object Lock (WORM):',
  'settings.s3.objectLockOff': 'Wyłączony',
  'settings.s3.objectLockGovernance':
    'GOVERNANCE (administratorzy mogą ominąć)',
  'settings.s3.objectLockCompliance':
    'COMPLIANCE (nie można skrócić)',
  'settings.s3.retention': 'Okres blokady (dni):',
  'settings.s3.hintBefore': 'Po ustawieniu każdy obiekt przesłany do miejsca docelowego ',
  'settings.s3.hintMid':
    ' (obrazy, pliki towarzyszące, ręczne przesyłanie łańcuchów) ma nagłówki retencji S3 Object Lock i staje się nieusuwalny i niezmienialny w S3 na czas retencji — ',
  'settings.s3.hintStrong': 'prawdziwy WORM',
  'settings.s3.hintAfter':
    ', nawet wobec lokalnego administratora. Zasobnik musi mieć włączony Object Lock (z domyślną retencją lub bez); w przeciwnym razie przesyłanie kończy się błędem S3.',
  'settings.cloud.connectedKeys':
    'Połączono — {count} klucz(y) na domyślnej lokalizacji.',
  'settings.cloud.connectedFiles':
    'Połączono — {count} plik(ów) w domyślnej lokalizacji.',

  'settings.sftp.title': 'Chmura (SFTP)',
  'settings.sftp.helpBefore': 'Dane logowania do kopii w miejscach docelowych ',
  'settings.sftp.helpMid':
    '. Docelowy URI w kreatorze kopii nadal określa hosta i folder; profil tutaj dostarcza dane logowania i ścieżkę zapasową. Wszelkie zmienne środowiskowe ',
  'settings.sftp.helpAfter':
    ' mają pierwszeństwo, gdy są ustawione. Klucz prywatny może być ścieżką do pliku PEM.',
  'settings.sftp.privateKey': 'Klucz prywatny (ścieżka pliku PEM):',
  'settings.sftp.privateKeyPlaceholder': 'C:\\\\keys\\\\backup_ed25519',
  'settings.sftp.passwordAria': 'Hasło SFTP',

  'settings.ftp.title': 'Chmura (FTP/FTPS)',
  'settings.ftp.helpBefore': 'Dane logowania do kopii w miejscach docelowych ',
  'settings.ftp.helpMid1':
    '. Docelowy URI w kreatorze kopii nadal określa hosta i folder; profil tutaj dostarcza dane logowania, ścieżkę zapasową i tryb TLS. ',
  'settings.ftp.helpMid2':
    ' ma pierwszeństwo przed zmiennymi środowiskowymi, gdy jest ustawione. Zwykły FTP przesyła dane logowania i nazwy plików jawnym tekstem — preferuj ',
  'settings.ftp.helpMid3': ' (',
  'settings.ftp.helpAfter':
    '), chyba że serwer obsługuje tylko stare protokoły. Same obrazy pozostają zaszyfrowane AES-256-GCM niezależnie od tego.',
  'settings.ftp.security': 'Bezpieczeństwo połączenia:',
  'settings.ftp.helpStrong': 'Jawny TLS',
  'settings.ftp.secureExplicit': 'Jawny TLS (ftps://, zalecane)',
  'settings.ftp.secureImplicit': 'Niejawne TLS (port 990)',
  'settings.ftp.securePlain': 'Zwykły FTP (bez szyfrowania)',
  'settings.ftp.passwordAria': 'Hasło FTP',

  'settings.notifications.title': 'Powiadomienia',
  'settings.notifications.enable': 'Włącz powiadomienia',
  'settings.notifications.failure': 'Powiadamiaj o niepowodzeniu',
  'settings.notifications.success': 'Powiadamiaj o sukcesie',
  'settings.notifications.webhook': 'Adres URL webhooka (opcjonalnie):',
  'settings.notifications.webhookPlaceholder': 'https://example.com/hook',
  'settings.notifications.email.enable': 'Wysyłaj powiadomienia e-mailem',
  'settings.notifications.email.help':
    'E-mail używa tych samych opcji sukcesu/niepowodzenia co powiadomienia pulpitu i webhook.',
  'settings.notifications.email.host': 'Serwer SMTP:',
  'settings.notifications.email.port': 'Port SMTP:',
  'settings.notifications.email.secure': 'Używaj niejawnego TLS (zwykle port 465)',
  'settings.notifications.email.secureHint':
    'Pozostaw wyłączone dla STARTTLS (zwykle port 587). Włącz, jeśli dostawca wymaga połączenia TLS od początku.',
  'settings.notifications.email.username': 'Nazwa użytkownika SMTP (opcjonalnie):',
  'settings.notifications.email.password': 'Hasło SMTP:',
  'settings.notifications.email.from': 'Adres nadawcy:',
  'settings.notifications.email.to': 'Adres odbiorcy:',
  'settings.notifications.email.test': 'Wyślij testowy e-mail',
  'settings.notifications.email.testOk': 'Wysłano testowy e-mail. Sprawdź skrzynkę odbiorczą.',

  'settings.errorReporting.title': 'Raporty błędów',
  'settings.errorReporting.help':
    'Wyraź zgodę na wysyłanie anonimowych raportów o awariach i błędach. Ze śladów stosu usuwane są lokalne ścieżki plików, zanim cokolwiek opuści ten komputer.',
  'settings.errorReporting.enable': 'Wysyłaj anonimowe raporty błędów',
  'settings.errorReporting.endpoint': 'Adres URL punktu końcowego raportów błędów:',
  'settings.errorReporting.endpointPlaceholder':
    'https://your-server.example.com/report',
  'settings.errorReporting.hint':
    'Raporty są grupowane i wysyłane jako JSON. Pozostaw puste, aby rejestrować błędy tylko lokalnie.',

  'settings.fileAssociations.title': 'Skojarzenia plików',
  'settings.fileAssociations.help':
    'Zarejestruj OPBS jako program obsługi obrazów kopii .opbs w Windows. Umożliwia to menu kontekstowe (przeglądaj, zamontuj, przywróć, zweryfikuj) oraz otwieranie dwukrotnym kliknięciem. Zmiany działają natychmiast i przetrwają aktualizacje.',
  'settings.fileAssociations.enable': 'Skojarz obrazy .opbs z OPBS',

  'settings.startup.title': 'Uruchamianie',
  'settings.startup.adkPrompt': 'Pokazuj monit Windows ADK przy starcie',
  'settings.startup.adkHelp':
    'Monit Windows ADK proponuje instalację ADK potrzebnego do tworzenia nośników odzyskiwania. Jeśli tylko tworzysz kopie, przeglądasz i przywracasz obrazy, możesz tutaj wyłączyć monit.',
  'settings.startup.checkUpdates': 'Sprawdzaj aktualizacje przy starcie',
  'settings.startup.checkUpdatesHelp':
    'Po włączeniu OPBS po cichu sprawdza nowe wersje przy starcie i pobiera je w tle, aby zainstalować przy zamykaniu. Po wyłączeniu OPBS nigdy sam nie łączy się z GitHubem — bez sprawdzania przy starcie i bez powiadomienia o błędzie, jeśli zapora je zablokuje. Przycisk „Sprawdź aktualizacje” zawsze działa. Zmiana zadziała przy następnym uruchomieniu.',

  'settings.settingsBackup.title': 'Kopia ustawień',
  'settings.settingsBackup.help':
    'Wyeksportuj ustawienia i zaplanowane kopie do pliku JSON lub przywróć je z wcześniejszego eksportu.',
  'settings.settingsBackup.export': 'Eksportuj ustawienia',
  'settings.settingsBackup.import': 'Importuj ustawienia',
  'settings.settingsBackup.exported': 'Wyeksportowano do {path}',
  'settings.settingsBackup.exportFailed': 'Eksport nie powiódł się',
  'settings.settingsBackup.imported': 'Ustawienia zaimportowane.',
  'settings.settingsBackup.importFailed': 'Import nie powiódł się',

  'settings.save': 'Zapisz ustawienia'
};
