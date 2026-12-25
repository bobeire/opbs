/**
 * Polish translation of the Electron main-process UI.
 *
 * Layered over the English base catalog: a missing key falls back to English.
 * Keep `{name}` placeholders exactly as they are in `catalog.ts`.
 */
import type { MessageKey } from './catalog';

export const pl: Partial<Record<MessageKey, string>> = {
  'main.menu.file': 'Plik',
  'main.menu.newBackup': 'Nowa kopia zapasowa',
  'main.menu.restore': 'Przywróć',
  'main.menu.browseFiles': 'Przeglądaj pliki',
  'main.menu.help': 'Pomoc',
  'main.menu.about': 'O programie OPBS',
  'main.menu.website': 'Strona internetowa',
  'main.menu.checkForUpdates': 'Sprawdź aktualizacje',

  'main.quit.keepOpen': 'Zostaw OPBS otwarty',
  'main.quit.quitAnyway': 'Zamknij mimo to',
  'main.quit.title': 'Operacja w toku',
  'main.quit.message': 'Operacja jest wciąż w toku.',
  'main.quit.detail':
    'Zamknięcie OPBS teraz może ją przerwać. Zostaw okno otwarte do zakończenia lub zamknij mimo to.',

  'main.about.windowTitle': 'O programie OPBS',
  'main.about.version': 'Wersja {version}',
  'main.about.description':
    'Narzędzie do tworzenia obrazów dysków i kopii zapasowych z obsługą Macrium&nbsp;Reflect, zaplanowanymi kopiami, pamięcią w chmurze i przeglądaniem obrazów tylko do odczytu.',
  'main.about.copyright': '© {year} RHITCS',

  'main.dialog.exportSettings': 'Eksportuj ustawienia OPBS',
  'main.dialog.importSettings': 'Importuj ustawienia OPBS',
  'main.dialog.saveLog': 'Zapisz dziennik OPBS',

  'main.notify.warningSuffix': ' z {count} ostrzeżeniem/ostrzeżeniami',
  'main.notify.moreSuffix': ' (+{count} więcej)',
  'main.notify.unknownError': 'Nieznany błąd',

  'main.notify.backup.titleSuccess': 'Kopia zapasowa OPBS ukończona',
  'main.notify.backup.titleFailure': 'Kopia zapasowa OPBS nie powiodła się',
  'main.notify.backup.bodySuccess': 'Kopia zapasowa ukończona{warnings} — zapisano {bytes}.',

  'main.notify.restore.titleSuccess': 'Przywracanie OPBS ukończone',
  'main.notify.restore.titleFailure': 'Przywracanie OPBS nie powiodło się',
  'main.notify.restore.bodySuccess':
    'Przywracanie ukończone{warnings} — {targets} cel(e), zapisano {bytes}.',

  'main.dialog.saveVmDisk': 'Zapisz dysk VM',
  'main.dialog.vmDiskFilter': 'Dysk wirtualny (VHDX/VHD)',
  'main.notify.vmDisk.titleSuccess': 'Dysk VM OPBS jest gotowy',
  'main.notify.vmDisk.titleFailure': 'Konwersja dysku VM OPBS nie powiodła się',
  'main.notify.vmDisk.bodySuccess': 'Dysk VM gotowy{warnings} - zapisano {bytes} w {path}.',

  'main.notify.clone.titleSuccess': 'Klonowanie OPBS ukończone',
  'main.notify.clone.titleFailure': 'Klonowanie OPBS nie powiodło się',
  'main.notify.clone.bodySuccess': 'Klonowanie ukończone{warnings} — {targets} cel(e), skopiowano {bytes}.',

  'main.notify.fileBackup.titleSuccess': 'Kopia zapasowa plików OPBS ukończona',
  'main.notify.fileBackup.titleSuccessDryRun': 'Próbna kopia zapasowa plików OPBS ukończona',
  'main.notify.fileBackup.titleFailure': 'Kopia zapasowa plików OPBS nie powiodła się',
  'main.notify.fileBackup.bodySuccess':
    'Kopia zapasowa plików{dryRun} ukończona{warnings} — odczytano {bytes}, {files} plik(ów).',
  'main.notify.fileBackup.dryRunSuffix': ' (próbna)',
  'main.notify.fileBackup.failureFallback': 'Kopia zapasowa plików nie została ukończona',

  'main.notify.fileRestore.titleSuccess': 'Przywracanie plików OPBS ukończone',
  'main.notify.fileRestore.titleFailure': 'Przywracanie plików OPBS nie powiodło się',
  'main.notify.fileRestore.bodySuccess':
    'Przywracanie plików ukończone{warnings} — przywrócono {count} plik(ów) do {target}.',

  'main.notify.scheduled.titleSuccess': 'OPBS ukończony',
  'main.notify.scheduled.titleFailure': 'OPBS nie powiódł się',
  'main.notify.scheduled.bodySuccess': '{name} zakończył zapisywanie {mb} MB do {dir}',
  'main.notify.scheduled.bodyFailure': '{name} nie powiódł się: {error}',
  'main.notify.scheduled.retryingTitle': 'Ponowna próba zaplanowanej kopii OPBS',
  'main.notify.scheduled.retryingBody':
    '{name} nie powiódł się, ponowna próba ({attempt}/{max}) za {minutes} min: {message}',

  'main.notify.verify.title': 'WERYFIKACJA OPBS NIE POWIODŁA SIĘ',
  'main.notify.verify.body':
    '{count} obraz(ów) nie przeszło weryfikacji w {dir}. Przywracanie może być niemożliwe.',

  'main.notify.scrub.title': 'SPRAWDZANIE DANYCH OPBS NIE POWIODŁO SIĘ',
  'main.notify.scrub.body':
    '{count} obraz(ów) nadal nie przechodzi sprawdzania danych w {dir} po {repaired} naprawie/naprawach parzystości. Przywracanie może być niemożliwe.',

  'main.notify.migrateDrill.title': 'PRÓBNY TEST MIGRACJI OPBS NIE POWIÓDŁ SIĘ',
  'main.notify.migrateDrill.body': 'Próbny plan migracji dla {name} nie powiódł się: {error}',

  'main.notify.imageProtection.title': 'OCHRONA OBRAZÓW OPBS NIE POWIODŁA SIĘ',
  'main.notify.imageVerify.title': 'WERYFIKACJA OBRAZÓW OPBS NIE POWIODŁA SIĘ',

  'main.notify.headlessVerify.title': 'Weryfikacja OPBS',
  'main.notify.headlessVerify.ok': 'Zweryfikowano: {blocks} blok(ów) poprawnych.',
  'main.notify.headlessVerify.failedDetailed': 'Weryfikacja nie powiodła się: {error}.',
  'main.notify.headlessVerify.failed': 'Weryfikacja nie powiodła się: {error}',
  'main.notify.headlessVerify.noFrameData': 'brak danych ramek w obrazie',
  'main.notify.headlessVerify.encrypted':
    'Ten obraz jest zaszyfrowany. Otwórz go w OPBS, aby zweryfikować hasłem.',
  'main.notify.headlessVerify.unreadable': 'Nie można odczytać obrazu: {error}',

  'main.notify.drill.fsValidationFailed': 'walidacja systemu plików nie powiodła się',
  'main.notify.drill.restoreFailed': 'przywracanie nie powiodło się',

  'main.shell.fileType': '{product} Obraz dysku',
  'main.shell.openVerb': 'Przeglądaj w OPBS',
  'main.shell.browseVerb': 'Przeglądaj pliki w OPBS',
  'main.shell.mountVerb': 'Zamontuj w OPBS',
  'main.shell.restoreVerb': 'Przywróć w OPBS',
  'main.shell.verifyVerb': 'Zweryfikuj w OPBS',
  'main.shell.unmountDriveVerb': 'Odmontuj dysk obrazu OPBS',

  'main.driveMenu.title': 'OPBS',
  'main.driveMenu.notMounted': 'Na dysku {drive} nie zamontowano żadnego obrazu OPBS.'
};
