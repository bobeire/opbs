/**
 * German translation of the renderer UI.
 *
 * Layered over the English base catalog: every key missing here falls back to
 * English, so this file can grow area by area without ever blanking a label.
 * Keep `{name}` placeholders exactly as they are in `catalog.ts`.
 */
import type { PartialMessageCatalog } from './catalog';

export const de: PartialMessageCatalog = {
  // App shell
  'app.tagline': 'Open Pickle Backup System',
  'app.loadingPage': 'Wird geladen…',
  'app.footer.advancedView': 'Erweiterte Ansicht',
  'app.footer.checkForUpdates': 'Nach Updates suchen',
  'app.recovery.interrupted.title': 'Eine Wiederherstellung wurde unterbrochen',
  'app.recovery.interrupted.targetDisk': 'Datenträger {index}',
  'app.recovery.interrupted.targetFallback': 'ihr Ziel',
  'app.recovery.interrupted.body':
    'Eine Wiederherstellung von {image} auf {target} wurde begonnen, aber nicht abgeschlossen. Das Ziel kann teilweise beschrieben sein und Windows möglicherweise nicht starten. Es wurde jetzt nichts geändert – führen Sie die Wiederherstellung erneut über die Seite „Wiederherstellen“ aus, wenn Sie bereit sind.',
  'app.recovery.interrupted.started': 'Gestartet {time}',
  'app.recovery.earlier.titlePrefix': 'Früher: Wiederherstellung in der Wiederherstellungsumgebung ',
  'app.recovery.earlier.finished': 'abgeschlossen',
  'app.recovery.earlier.finishedOneWarning': 'mit 1 Warnung abgeschlossen',
  'app.recovery.earlier.finishedWarnings': 'mit {count} Warnungen abgeschlossen',
  'app.recovery.earlier.failedTitle': 'Früher: Wiederherstellung in der Wiederherstellungsumgebung fehlgeschlagen',
  'app.recovery.history.when': 'Diese Wiederherstellung lief {when} – vor dieser Sitzung. ',
  'app.recovery.history.generic':
    'Dies ist ein Bericht einer früheren Wiederherstellung, nicht von etwas, das Sie gerade ausgeführt haben. ',
  'app.recovery.logNote': ' Vollständiges Protokoll: {path}.',
  'app.recovery.earlier.reportedMessages':
    'Dies sind die Meldungen der Wiederherstellungsumgebung:',
  'app.recovery.earlier.completed': 'Sie wurde erfolgreich abgeschlossen.',
  'app.recovery.earlier.didNotComplete': 'Sie wurde nicht abgeschlossen',
  'app.recovery.earlier.exitCode': ' (Exit-Code {code})',
  'app.recovery.earlier.errorSuffix': ' {error}',
  'app.recovery.earlier.failureTail':
    ' Versuchen Sie die Wiederherstellung erneut oder führen Sie sie über das Wiederherstellungsmedium aus.',

  // Navigation
  'nav.home': 'Start',
  'nav.dashboard': 'Übersicht',
  'nav.newBackup': 'Neue Sicherung',
  'nav.filesAndFolders': 'Dateien & Ordner',
  'nav.fileBackups': 'Dateisicherungen',
  'nav.restore': 'Wiederherstellen',
  'nav.migrate': 'Migrieren',
  'nav.partitionCopy': 'Partition kopieren',
  'nav.diskTools': 'Datenträgerwerkzeuge',
  'nav.repositories': 'Repositories',
  'nav.schedules': 'Zeitpläne',
  'nav.configBuilder': 'Konfigurationsassistent',
  'nav.browseFiles': 'Dateien durchsuchen',
  'nav.recoveryMedia': 'Wiederherstellungsmedium',
  'nav.volumeShadowCopy': 'Schattenkopien',
  'nav.network': 'Netzwerk',
  'nav.logs': 'Protokolle',
  'nav.settings': 'Einstellungen',
  'nav.running': 'Läuft',

  // Home
  'home.title': 'Start',
  'home.intro': 'Beginnen Sie mit einer Sicherung, stellen Sie Dateien aus einem Image wieder her oder erstellen Sie ein Wiederherstellungsmedium. Alles andere ist weiterhin in der erweiterten Ansicht verfügbar.',
  'home.dateUnavailable': 'Datum nicht verfügbar',
  'home.destinations.none': 'Es sind noch keine Sicherungsziele aufgeführt',
  'home.destinations.reachable': '{reachable} von {total} Ziel(en) erreichbar',
  'home.card.backup.title': 'Jetzt sichern',
  'home.card.backup.body': 'Wählen Sie aus, was gesichert wird und wo das Image gespeichert wird.',
  'home.card.files.title': 'Dateien & Ordner sichern',
  'home.card.files.body': 'Behalten Sie datierte, verschlüsselte Versionen ausgewählter Dateien in einem Repository.',
  'home.card.restore.title': 'Dateien wiederherstellen',
  'home.card.restore.body': 'Wählen Sie ein Image und folgen Sie den Wiederherstellungsschritten.',
  'home.card.browse.title': 'Image durchsuchen',
  'home.card.browse.body': 'Sehen Sie in ein Image hinein oder stellen Sie es als Laufwerk bereit.',
  'home.card.media.title': 'Wiederherstellungsmedium',
  'home.card.media.body': 'Erstellen Sie ein Medium zur Wiederherstellung außerhalb von Windows.',
  'home.overview.title': 'Sicherungsübersicht',
  'home.overview.checking': 'Sicherungsliste wird geprüft…',
  'home.overview.unavailable': 'Die Sicherungsliste ist derzeit nicht verfügbar. Sie können trotzdem eine Sicherung oder Wiederherstellung starten.',
  'home.overview.latest': 'Neuestes aufgeführtes Image',
  'home.overview.destinations': 'Ziele',
  'home.overview.destinationsHint': 'Basierend auf der aktuellen Zielprüfung.',
  'home.overview.none.before': 'Es sind noch keine Sicherungen aufgeführt. Beginnen Sie mit ',
  'home.overview.none.after': ' oben.',
  'home.modeNote.before': 'Brauchen Sie Zeitpläne, Datenträgerwerkzeuge oder andere Steuerelemente? Verwenden Sie ',
  'home.modeNote.advanced': 'Erweiterte Ansicht',
  'home.modeNote.after': ' unten in der Seitenleiste.',

  // Logs
  'logs.title': 'Protokolle',
  'logs.refresh': 'Aktualisieren',
  'logs.back': 'Zurück',
  'logs.openFolder': 'Ordner öffnen',
  'logs.saveLog': 'Protokoll speichern',
  'logs.folder': 'Protokollordner:',
  'logs.saved': 'Protokoll gespeichert unter {path}',
  'logs.error.save': 'Protokoll konnte nicht gespeichert werden',
  'logs.error.folder': 'Protokollordner konnte nicht geöffnet werden',
  'logs.error.list': 'Protokolle konnten nicht aufgelistet werden',
  'logs.error.read': 'Protokoll konnte nicht gelesen werden',
  'logs.empty': 'Noch keine Protokolldateien',
  'logs.loading': 'Wird geladen…',
  'logs.selectFile': 'Wählen Sie eine Protokolldatei',

  // Windows ADK prompt
  'adkPrompt.title': 'Windows ADK nicht gefunden',
  'adkPrompt.body': 'OPBS verwendet das Windows ADK zum Erstellen von Wiederherstellungsmedien, und es ist auf diesem PC noch nicht installiert.',
  'adkPrompt.installing.body': 'Das ADK wird heruntergeladen und installiert (Bereitstellungstools + WinPE-Add-on). Bestätigen Sie die UAC-Abfrage und warten Sie – es werden etwa ein Gigabyte heruntergeladen, was mehrere Minuten dauern kann.',
  'adkPrompt.error.install': 'ADK-Installation fehlgeschlagen.',
  'adkPrompt.install': 'Jetzt installieren',
  'adkPrompt.dontShowAgain': 'Nicht mehr anzeigen',
  'adkPrompt.later': 'Später',
  'adkPrompt.installing': 'Wird installiert…',
  'adkPrompt.retry': 'Wiederholen',

  // Passphrase input
  'passphrase.aria': 'Passphrase',
  'passphrase.hide': 'Passphrase verbergen',
  'passphrase.show': 'Passphrase anzeigen',
  'passphrase.confirmPlaceholder': 'Zur Bestätigung erneut eingeben',
  'passphrase.confirmAria': 'Passphrase bestätigen',
  'passphrase.status.incomplete': 'Geben Sie die Passphrase zur Bestätigung erneut ein.',
  'passphrase.status.match': 'Die Passphrasen stimmen überein.',
  'passphrase.status.mismatch': 'Die Passphrasen stimmen nicht überein.',

  // Splash screen
  'splash.status': 'Laufwerke und Sicherungsdaten werden geladen…',

  // Toast host
  'toast.checking.title': 'Nach Updates wird gesucht…',
  'toast.checking.body': 'GitHub-Releases werden kontaktiert.',
  'toast.available.title': 'Update v{version} verfügbar',
  'toast.available.body': 'Wird im Hintergrund heruntergeladen – Sie können weiterarbeiten.',
  'toast.upToDate.title': 'Sie sind auf dem neuesten Stand',
  'toast.upToDate.body': 'OPBS v{version} ist die neueste Version.',
  'toast.downloaded.title': 'Update bereit zur Installation',
  'toast.downloaded.body': 'OPBS v{version} wurde heruntergeladen. Starten Sie neu, um es anzuwenden, oder klicken Sie hier, um jetzt zu installieren.',
  'toast.error.title': 'Updateprüfung fehlgeschlagen',
  'toast.error.body': 'Unbekannter Fehler'
};
