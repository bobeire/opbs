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
  'toast.error.body': 'Nieznany błąd'
};
