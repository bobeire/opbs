/**
 * German translation of the Electron main-process UI.
 *
 * Layered over the English base catalog: a missing key falls back to English.
 * Keep `{name}` placeholders exactly as they are in `catalog.ts`.
 */
import type { MessageKey } from './catalog';

export const de: Partial<Record<MessageKey, string>> = {
  'main.menu.file': 'Datei',
  'main.menu.newBackup': 'Neue Sicherung',
  'main.menu.restore': 'Wiederherstellen',
  'main.menu.browseFiles': 'Dateien durchsuchen',
  'main.menu.help': 'Hilfe',
  'main.menu.about': 'Über OPBS',
  'main.menu.website': 'Website',
  'main.menu.checkForUpdates': 'Nach Updates suchen',

  'main.quit.keepOpen': 'OPBS geöffnet lassen',
  'main.quit.quitAnyway': 'Trotzdem beenden',
  'main.quit.title': 'Vorgang läuft',
  'main.quit.message': 'Ein Vorgang läuft noch.',
  'main.quit.detail':
    'Wenn OPBS jetzt geschlossen wird, kann der Vorgang abbrechen. Lassen Sie das Fenster offen, bis er fertig ist, oder beenden Sie trotzdem.',

  'main.about.windowTitle': 'Über OPBS',
  'main.about.version': 'Version {version}',
  'main.about.description':
    'Datenträger-Imaging- und Sicherungswerkzeug mit Macrium&nbsp;Reflect-Kompatibilität, geplanten Sicherungen, Cloud-Speicher und schreibgeschützter Image-Erkundung.',
  'main.about.copyright': '© {year} RHITCS',

  'main.dialog.exportSettings': 'OPBS-Einstellungen exportieren',
  'main.dialog.importSettings': 'OPBS-Einstellungen importieren',
  'main.dialog.saveLog': 'OPBS-Protokoll speichern',

  'main.notify.warningSuffix': ' mit {count} Warnung(en)',
  'main.notify.moreSuffix': ' (+{count} weitere)',
  'main.notify.unknownError': 'Unbekannter Fehler',

  'main.notify.backup.titleSuccess': 'OPBS-Sicherung abgeschlossen',
  'main.notify.backup.titleFailure': 'OPBS-Sicherung fehlgeschlagen',
  'main.notify.backup.bodySuccess': 'Sicherung abgeschlossen{warnings} — {bytes} geschrieben.',

  'main.notify.restore.titleSuccess': 'OPBS-Wiederherstellung abgeschlossen',
  'main.notify.restore.titleFailure': 'OPBS-Wiederherstellung fehlgeschlagen',
  'main.notify.restore.bodySuccess':
    'Wiederherstellung abgeschlossen{warnings} — {targets} Ziel(e), {bytes} geschrieben.',

  'main.dialog.saveVmDisk': 'VM-Datenträger speichern',
  'main.dialog.vmDiskFilter': 'Virtueller Datenträger (VHDX/VHD)',
  'main.notify.vmDisk.titleSuccess': 'OPBS-VM-Datenträger bereit',
  'main.notify.vmDisk.titleFailure': 'OPBS-Umwandlung in VM-Datenträger fehlgeschlagen',
  'main.notify.vmDisk.bodySuccess': 'VM-Datenträger bereit{warnings} - {bytes} nach {path} geschrieben.',

  'main.notify.clone.titleSuccess': 'OPBS-Klon abgeschlossen',
  'main.notify.clone.titleFailure': 'OPBS-Klon fehlgeschlagen',
  'main.notify.clone.bodySuccess': 'Klon abgeschlossen{warnings} — {targets} Ziel(e), {bytes} kopiert.',

  'main.notify.fileBackup.titleSuccess': 'OPBS-Dateisicherung abgeschlossen',
  'main.notify.fileBackup.titleSuccessDryRun': 'OPBS-Dateisicherung (Testlauf) abgeschlossen',
  'main.notify.fileBackup.titleFailure': 'OPBS-Dateisicherung fehlgeschlagen',
  'main.notify.fileBackup.bodySuccess':
    'Dateisicherung{dryRun} abgeschlossen{warnings} — {bytes} gelesen, {files} Datei(en).',
  'main.notify.fileBackup.dryRunSuffix': ' (Testlauf)',
  'main.notify.fileBackup.failureFallback': 'Dateisicherung nicht abgeschlossen',

  'main.notify.fileRestore.titleSuccess': 'OPBS-Dateiwiederherstellung abgeschlossen',
  'main.notify.fileRestore.titleFailure': 'OPBS-Dateiwiederherstellung fehlgeschlagen',
  'main.notify.fileRestore.bodySuccess':
    'Dateiwiederherstellung abgeschlossen{warnings} — {count} Datei(en) nach {target} wiederhergestellt.',

  'main.notify.scheduled.titleSuccess': 'OPBS abgeschlossen',
  'main.notify.scheduled.titleFailure': 'OPBS fehlgeschlagen',
  'main.notify.scheduled.bodySuccess': '{name} hat {mb} MB nach {dir} geschrieben',
  'main.notify.scheduled.bodyFailure': '{name} fehlgeschlagen: {error}',
  'main.notify.scheduled.retryingTitle': 'OPBS: geplante Sicherung wird wiederholt',
  'main.notify.scheduled.retryingBody':
    '{name} ist fehlgeschlagen und wird in {minutes} min erneut versucht ({attempt}/{max}): {message}',

  'main.notify.verify.title': 'OPBS-Überprüfung FEHLGESCHLAGEN',
  'main.notify.verify.body':
    '{count} Image(s) in {dir} haben die Überprüfung nicht bestanden. Eine Wiederherstellung ist möglicherweise nicht möglich.',

  'main.notify.scrub.title': 'OPBS-Datenprüfung FEHLGESCHLAGEN',
  'main.notify.scrub.body':
    '{count} Image(s) in {dir} haben die Datenprüfung auch nach {repaired} Paritätsreparatur(en) nicht bestanden. Eine Wiederherstellung ist möglicherweise nicht möglich.',

  'main.notify.migrateDrill.title': 'OPBS-Migrationstest FEHLGESCHLAGEN',
  'main.notify.migrateDrill.body': 'Migrationstest für {name} fehlgeschlagen: {error}',

  'main.notify.imageProtection.title': 'OPBS-Imageschutz FEHLGESCHLAGEN',
  'main.notify.imageVerify.title': 'OPBS-Imageüberprüfung FEHLGESCHLAGEN',

  'main.notify.headlessVerify.title': 'OPBS-Überprüfung',
  'main.notify.headlessVerify.ok': 'Überprüft: {blocks} Block/Blöcke erfolgreich geprüft.',
  'main.notify.headlessVerify.failedDetailed': 'Überprüfung fehlgeschlagen: {error}.',
  'main.notify.headlessVerify.failed': 'Überprüfung fehlgeschlagen: {error}',
  'main.notify.headlessVerify.noFrameData': 'keine Rahmendaten im Image',
  'main.notify.headlessVerify.encrypted':
    'Dieses Image ist verschlüsselt. Öffnen Sie es in OPBS, um es mit einer Passphrase zu überprüfen.',
  'main.notify.headlessVerify.unreadable': 'Image konnte nicht gelesen werden: {error}',

  'main.notify.drill.fsValidationFailed': 'Dateisystemprüfung fehlgeschlagen',
  'main.notify.drill.restoreFailed': 'Wiederherstellung fehlgeschlagen',

  'main.shell.fileType': '{product} Datenträger-Image',
  'main.shell.openVerb': 'Mit OPBS durchsuchen',
  'main.shell.browseVerb': 'Dateien mit OPBS durchsuchen',
  'main.shell.mountVerb': 'Mit OPBS bereitstellen',
  'main.shell.restoreVerb': 'Mit OPBS wiederherstellen',
  'main.shell.verifyVerb': 'Mit OPBS überprüfen',
  'main.shell.unmountDriveVerb': 'OPBS-Image-Laufwerk trennen',

  'main.driveMenu.title': 'OPBS',
  'main.driveMenu.notMounted': 'Auf Laufwerk {drive} ist kein OPBS-Image bereitgestellt.'
};
