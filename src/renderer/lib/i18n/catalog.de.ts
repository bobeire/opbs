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
  'toast.error.body': 'Unbekannter Fehler',

  // Settings
  'settings.title': 'Einstellungen',
  'settings.appearance': 'Darstellung',
  'settings.theme.system': 'Wie Windows',
  'settings.theme.light': 'Hell',
  'settings.theme.dark': 'Dunkel',
  'settings.interfaceView': 'Oberflächenansicht',
  'settings.interfaceView.help':
    'Erweitert ist die aktuelle vollständige Ansicht. Standard zeigt eine kürzere Startseite und Seitenleiste. Wählen Sie eine Ansicht und klicken Sie dann auf Einstellungen speichern, um sie anzuwenden.',
  'settings.interfaceView.advanced': 'Erweitert',
  'settings.interfaceView.standard': 'Standard',
  'settings.language': 'Sprache',
  'settings.language.system': 'Systemstandard',
  'settings.language.english': 'Englisch',
  'settings.language.german': 'Deutsch',
  'settings.language.help':
    'Weitere Sprachen erscheinen hier, sobald Übersetzungen verfügbar sind. Nicht Übersetztes wird auf Englisch angezeigt.',

  'settings.common.browse': 'Durchsuchen',
  'settings.common.when': 'Wann ausführen:',
  'settings.common.backupDirectory': 'Sicherungsverzeichnis:',
  'settings.common.selectFolder': 'Ordner auswählen...',
  'settings.common.testing': 'Wird getestet…',
  'settings.common.testConnection': 'Verbindung testen',
  'settings.common.connectionFailed': 'Verbindung fehlgeschlagen: {error}',
  'settings.common.connectionFailedBare': 'Verbindung fehlgeschlagen',
  'settings.common.host': 'Host:',
  'settings.common.hostPlaceholder': 'backup.example.com',
  'settings.common.port': 'Port:',
  'settings.common.username': 'Benutzername:',
  'settings.common.password': 'Passwort:',
  'settings.common.remotePath': 'Standard-Remotepfad:',
  'settings.common.remotePathPlaceholder': 'opbs',
  'settings.common.newestImage': 'Neuestes Image',
  'settings.common.allImages': 'Alle Images',
  'settings.common.unknown': 'unbekannt',
  'settings.common.notifyDrillFailure': 'Bei fehlgeschlagenem Test benachrichtigen',
  'settings.common.imagePassphrase':
    'Image-Passphrase (leer lassen, wenn Images nicht verschlüsselt sind):',

  'settings.backupDefaults.title': 'Sicherungsstandards',
  'settings.backupDefaults.compression': 'Standard-Komprimierungsstufe:',
  'settings.backupDefaults.compression.none': 'Keine',
  'settings.backupDefaults.compression.fast': 'Schnell',
  'settings.backupDefaults.compression.balanced': 'Ausgewogen',
  'settings.backupDefaults.compression.best': 'Beste',
  'settings.backupDefaults.compression.maximum': 'Maximum',
  'settings.backupDefaults.jobPriority': 'Priorität von Datenträgeraufträgen:',
  'settings.backupDefaults.jobPriority.normal': 'Normal – Standardpriorität',
  'settings.backupDefaults.jobPriority.belowNormal':
    'Unter normal – PC bleibt reaktionsfähig',
  'settings.backupDefaults.jobPriority.idle': 'Leerlauf – nur freie CPU-Zeit nutzen',
  'settings.backupDefaults.jobPriority.help':
    'Senkt die CPU-Priorität von Datenträger-Sicherungs-, Wiederherstellungs-, Klon- und Testaufträgen während der Ausführung. Bei ausgelastetem System können sie dadurch länger dauern; die geschriebenen oder gesicherten Daten ändern sich nicht.',
  'settings.backupDefaults.verify': 'Überprüfung standardmäßig aktivieren',
  'settings.backupDefaults.location': 'Standard-Sicherungsort:',

  'settings.logging.title': 'Protokollierung',
  'settings.logging.level': 'Protokollstufe:',
  'settings.logging.debug': 'Debug',
  'settings.logging.info': 'Info',
  'settings.logging.warn': 'Warnung',
  'settings.logging.error': 'Fehler',

  'settings.retention.title': 'Aufbewahrung',
  'settings.retention.autoCleanup': 'Automatisches Aufräumen alter Sicherungen aktivieren',
  'settings.retention.keepDays': 'Sicherungen aufbewahren (Tage):',
  'settings.retention.keepFull': 'Vollständige Ketten aufbewahren:',
  'settings.retention.keepDeltas': 'Nachfolgende Deltas pro Kette:',

  'settings.compaction.title': 'Ketten zusammenführen',
  'settings.compaction.afterBackup':
    'Automatisch nach Sicherung zusammenführen (Deltas, 0 = aus):',
  'settings.compaction.help':
    'Wenn eine geplante Sicherung eine Kette mit mindestens so vielen Deltas hinterlässt, wird sie vor der Aufbewahrung zu einem einzelnen überprüften Image zusammengeführt. Die alten Kettenglieder werden entfernt, sobald das neue Image vorliegt. 0 deaktiviert das automatische Zusammenführen.',

  'settings.elevation.title': 'Sicherung mit Adminrechten',
  'settings.elevation.help':
    'Sicherungen benötigen Rohzugriff auf Datenträger und VSS, was Administratorrechte erfordert. Registrieren Sie die OPBS-Helper-Aufgabe einmal – danach laufen Sicherungen und geplante Sicherungen ohne UAC-Abfrage mit erhöhten Rechten.',
  'settings.elevation.registered':
    'Die OPBS-Helper-Aufgabe ist registriert. Sicherungen laufen ohne UAC-Abfragen.',
  'settings.elevation.notRegistered':
    'Nicht registriert – jede Sicherung löst eine UAC-Abfrage aus. Geplante Sicherungen um 2 Uhr schlagen fehl, wenn niemand am Rechner ist.',
  'settings.elevation.registering': 'Wird registriert...',
  'settings.elevation.register': 'Helper-Aufgabe registrieren (einmalige UAC)',
  'settings.elevation.registrationFailed': 'Registrierung fehlgeschlagen',

  'settings.verification.title': 'Geplante Überprüfung',
  'settings.verification.help':
    'Überprüft Images nach Zeitplan, während die App läuft (keine Adminrechte nötig). Für dauerhaft verfügbare Überprüfungen oder Sicherungen ohne Oberfläche registrieren Sie stattdessen eine Aufgabe im Windows-Aufgabenplaner über die CLI.',
  'settings.verification.enable': 'Geplante Überprüfung aktivieren',
  'settings.verification.images': 'Zu prüfende Images:',
  'settings.verification.notifyFailure': 'Bei fehlgeschlagener Überprüfung benachrichtigen',

  'settings.drill.title': 'Geplante Wiederherstellungstests',
  'settings.drill.helpBefore':
    'Stellt regelmäßig die neueste unverschlüsselte Sicherung eines Verzeichnisses auf einem Testdatenträger wieder her, liest sie von dort zurück und prüft die Dateisysteme. Das beweist durchgängig, dass „Wiederherstellungen funktionieren“ – die Wiederherstellung ist der Teil, über den man sonst erst im schlimmsten Moment etwas erfährt. ',
  'settings.drill.helpStrong': 'Destruktiv:',
  'settings.drill.helpAfter':
    ' Der Zieldatenträger wird überschrieben. Verwenden Sie daher einen Testdatenträger, dessen Datenverlust Sie verkraften können.',
  'settings.drill.enable': 'Geplante Wiederherstellungstests aktivieren',
  'settings.drill.directoryPlaceholder':
    'Ordner mit dem zu testenden Image auswählen...',
  'settings.drill.passphrasePlaceholder':
    'Ermöglicht Tests verschlüsselter Images',
  'settings.drill.passphraseAria': 'Image-Passphrase für geplante Tests',
  'settings.drill.target': 'Ziel- (Test-)Datenträger – wird überschrieben:',
  'settings.drill.diskOption': 'Datenträger {index} – {model} ({size})',
  'settings.drill.verifyBeforeWrite': 'Kette vor dem Schreiben überprüfen',

  'settings.migrateDrill.title': 'Geplante Migrationstests',
  'settings.migrateDrill.helpBefore':
    'Erstellt regelmäßig einen Testlauf-Migrationsplan (',
  'settings.migrateDrill.helpMid':
    ' – genau das, was der Migrationsassistent ausführt) für das neueste Sicherungsimage eines Verzeichnisses und das unten angegebene Profil. ',
  'settings.migrateDrill.helpStrong': 'Nur lesend:',
  'settings.migrateDrill.helpAfter':
    ' Es wird nie etwas geschrieben – der Test beweist nur, dass das Image noch einen vollständigen, ablehnungsfreien Plan ergibt, solange es noch eine Sicherung ist, von der migriert werden könnte.',
  'settings.migrateDrill.enable': 'Geplante Migrationstests aktivieren',
  'settings.migrateDrill.profile': 'Profil für die Planung:',
  'settings.migrateDrill.profilePlaceholder':
    'z. B. rober (ein Benutzer unter Users/ im Image)',
  'settings.migrateDrill.passphrasePlaceholder':
    'Ermöglicht Tests verschlüsselter Images',
  'settings.migrateDrill.passphraseAria':
    'Image-Passphrase für geplante Migrationstests',
  'settings.migrateDrill.lastPassed': 'Letzter Test: BESTANDEN – {at}',
  'settings.migrateDrill.lastFailed': 'Letzter Test: FEHLGESCHLAGEN – {at}',
  'settings.migrateDrill.none': 'Noch keine Migrationstests aufgezeichnet.',
  'settings.migrateDrill.plannedFiles': ' – {count} Datei(en) geplant',
  'settings.migrateDrill.error': ' – {error}',

  'settings.scrub.title': 'Geplante Datenprüfung',
  'settings.scrub.helpBefore':
    'Selbstheilung gegen Bit-Rot: liest jeden Block jedes Images nach Zeitplan erneut und baut beschädigte Blöcke aus der XOR-Paritätsdatei (',
  'settings.scrub.helpAfter':
    ') wieder auf, die nach jeder Sicherung automatisch geschrieben wird. Ein Block wird repariert – nicht nur gemeldet –, sofern Parität vorhanden ist.',
  'settings.scrub.enable': 'Geplante Datenprüfung aktivieren',
  'settings.scrub.folderPlaceholder':
    'Ordner mit zu prüfenden Images auswählen...',
  'settings.scrub.scope': 'Umfang:',
  'settings.scrub.scopeAll': 'Alle Images',
  'settings.scrub.scopeNewest': 'Nur neuestes Image',
  'settings.scrub.repair':
    'Beschädigte Blöcke aus der Parität reparieren, wenn vorhanden',
  'settings.scrub.notifyFailure':
    'Benachrichtigen, wenn die Datenprüfung weiterhin Fehler meldet',

  'settings.imageProtection.title': 'Imageschutz',
  'settings.imageProtection.helpBefore':
    'Optionales Monitoring für ein OPBS-Repository (kein gewöhnlicher Sicherungsordner). Eine schnelle, nur lesende Wächterprüfung kontrolliert beim Start und in Intervallen das signierte Journal und Dateimetadaten; eine geplante vollständige ',
  'settings.imageProtection.helpAfter':
    ' liest die Images und bildet Prüfsummen. Hier wird nichts repariert, entsperrt, bereinigt oder gelöscht.',
  'settings.imageProtection.enable': 'Imageschutz aktivieren',
  'settings.imageProtection.repoDir': 'Repository-Verzeichnis:',
  'settings.imageProtection.repoPlaceholder':
    'Zu überwachendes OPBS-Repository auswählen...',
  'settings.imageProtection.interval':
    'Intervall der Schnellprüfung (Minuten, 5–1440):',
  'settings.imageProtection.cron': 'Cron für vollständige Überprüfung:',
  'settings.imageProtection.cronPlaceholder': '0 3 * * * (täglich um 03:00)',
  'settings.imageProtection.passphrase':
    'Repository-Passphrase (nur für passphrasebasierte Repositories):',
  'settings.imageProtection.passphraseAria':
    'Repository-Passphrase für den Imageschutz',
  'settings.imageProtection.notifyFailure':
    'Benachrichtigen, wenn eine Prüfung fehlschlägt (nutzt die Benachrichtigungseinstellungen)',
  'settings.imageProtection.checking': 'Wird geprüft…',
  'settings.imageProtection.checkNow': 'Jetzt prüfen (schnell)',
  'settings.imageProtection.checkOk':
    'Letzte Prüfung OK – {files} Datei(en) geprüft, Journal-Seq. {seq}.',
  'settings.imageProtection.checkOkBaseline':
    'Letzte Prüfung OK – {files} Datei(en) geprüft, Journal-Seq. {seq} (Basislinie aktualisiert).',
  'settings.imageProtection.checkFailed':
    'Letzte Prüfung FEHLGESCHLAGEN – {count} Problem(e).',
  'settings.imageProtection.problem': '[{kind}] {detail}',

  'settings.s3.title': 'Cloud (S3)',
  'settings.s3.helpBefore': 'Zugangsdaten für Sicherungen nach ',
  'settings.s3.helpMid':
    '-Zielen. Die Ziel-URI im Sicherungsassistenten bestimmt weiterhin, welcher Bucket und Präfix beschrieben werden; das Profil hier liefert Zugriffsschlüssel, Region und Endpunkt. Alle ',
  'settings.s3.helpAfter':
    ' Umgebungsvariablen haben Vorrang, wenn sie gesetzt sind.',
  'settings.s3.region': 'Region:',
  'settings.s3.regionPlaceholder': 'us-east-1',
  'settings.s3.endpoint': 'Endpunkt (optional, benutzerdefiniert/S3-kompatibel):',
  'settings.s3.endpointPlaceholder': 'https://minio.local',
  'settings.s3.bucket': 'Standard-Bucket:',
  'settings.s3.bucketPlaceholder': 'my-backups',
  'settings.s3.prefix': 'Standard-Präfix:',
  'settings.s3.prefixPlaceholder': 'opbs/',
  'settings.s3.accessKey': 'Access-Key-ID:',
  'settings.s3.accessKeyAria': 'S3 Access-Key-ID',
  'settings.s3.secretKey': 'Geheimer Zugriffsschlüssel:',
  'settings.s3.secretKeyAria': 'S3 geheimer Zugriffsschlüssel',
  'settings.s3.forcePathStyle':
    'Pfadbasierte Anfragen erzwingen (MinIO und die meisten S3-kompatiblen Endpunkte)',
  'settings.s3.objectLock': 'Object-Lock-Modus (WORM):',
  'settings.s3.objectLockOff': 'Aus',
  'settings.s3.objectLockGovernance':
    'GOVERNANCE (von Administratoren umgehbar)',
  'settings.s3.objectLockCompliance':
    'COMPLIANCE (nicht verkürzbar)',
  'settings.s3.retention': 'Sperraufbewahrung (Tage):',
  'settings.s3.hintBefore': 'Wenn gesetzt, erhält jedes in ein ',
  'settings.s3.hintMid':
    '-Ziel hochgeladene Objekt (Images, Zusatzdateien, manuelle Ketten-Uploads) S3-Object-Lock-Aufbewahrungsheader und ist im S3 für den Aufbewahrungszeitraum nicht löschbar oder änderbar – ',
  'settings.s3.hintStrong': 'echtes WORM',
  'settings.s3.hintAfter':
    ', auch nicht durch einen lokalen Administrator. Der Bucket muss Object Lock aktiviert haben (mit oder ohne Standardaufbewahrung); andernfalls schlägt der Upload mit einem S3-Fehler fehl.',
  'settings.cloud.connectedKeys':
    'Verbunden – {count} Schlüssel am Standardspeicherort aufgeführt.',
  'settings.cloud.connectedFiles':
    'Verbunden – {count} Datei(en) am Standardspeicherort aufgeführt.',

  'settings.sftp.title': 'Cloud (SFTP)',
  'settings.sftp.helpBefore': 'Zugangsdaten für Sicherungen nach ',
  'settings.sftp.helpMid':
    '-Zielen. Die Ziel-URI im Sicherungsassistenten bestimmt weiterhin Host und Ordner; das Profil hier liefert Zugangsdaten und einen Ausweichpfad. Alle ',
  'settings.sftp.helpAfter':
    ' Umgebungsvariablen haben Vorrang, wenn sie gesetzt sind. Der private Schlüssel kann ein PEM-Dateipfad sein.',
  'settings.sftp.privateKey': 'Privater Schlüssel (PEM-Dateipfad):',
  'settings.sftp.privateKeyPlaceholder': 'C:\\\\keys\\\\backup_ed25519',
  'settings.sftp.passwordAria': 'SFTP-Passwort',

  'settings.ftp.title': 'Cloud (FTP/FTPS)',
  'settings.ftp.helpBefore': 'Zugangsdaten für Sicherungen nach ',
  'settings.ftp.helpMid1':
    '-Zielen. Die Ziel-URI im Sicherungsassistenten bestimmt weiterhin Host und Ordner; das Profil hier liefert Zugangsdaten, einen Ausweichpfad und den TLS-Modus. ',
  'settings.ftp.helpMid2':
    ' Umgebungsvariablen haben Vorrang, wenn sie gesetzt sind. Unverschlüsseltes FTP überträgt Zugangsdaten und Dateinamen im Klartext – bevorzugen Sie ',
  'settings.ftp.helpMid3': ' (',
  'settings.ftp.helpAfter':
    '), sofern der Server nicht ausschließlich Altprotokolle unterstützt. Die Images selbst bleiben unabhängig davon mit AES-256-GCM verschlüsselt.',
  'settings.ftp.security': 'Verbindungssicherheit:',
  'settings.ftp.helpStrong': 'Explizites TLS',
  'settings.ftp.secureExplicit': 'Explizites TLS (ftps://, empfohlen)',
  'settings.ftp.secureImplicit': 'Implizites TLS (Port 990)',
  'settings.ftp.securePlain': 'Einfaches FTP (unverschlüsselt)',
  'settings.ftp.passwordAria': 'FTP-Passwort',

  'settings.notifications.title': 'Benachrichtigungen',
  'settings.notifications.enable': 'Benachrichtigungen aktivieren',
  'settings.notifications.failure': 'Bei Fehler benachrichtigen',
  'settings.notifications.success': 'Bei Erfolg benachrichtigen',
  'settings.notifications.webhook': 'Webhook-URL (optional):',
  'settings.notifications.webhookPlaceholder': 'https://example.com/hook',
  'settings.notifications.email.enable': 'Benachrichtigungen per E-Mail senden',
  'settings.notifications.email.help':
    'E-Mail nutzt dieselben Erfolgs-/Fehleroptionen wie Desktop-Benachrichtigungen und der Webhook.',
  'settings.notifications.email.host': 'SMTP-Server:',
  'settings.notifications.email.port': 'SMTP-Port:',
  'settings.notifications.email.secure': 'Implizites TLS verwenden (üblicherweise Port 465)',
  'settings.notifications.email.secureHint':
    'Aus lassen für STARTTLS (üblicherweise Port 587). Einschalten, wenn der Anbieter von Anfang an eine TLS-Verbindung verlangt.',
  'settings.notifications.email.username': 'SMTP-Benutzername (optional):',
  'settings.notifications.email.password': 'SMTP-Passwort:',
  'settings.notifications.email.from': 'Absenderadresse:',
  'settings.notifications.email.to': 'Empfängeradresse:',
  'settings.notifications.email.test': 'Test-E-Mail senden',
  'settings.notifications.email.testOk': 'Test-E-Mail gesendet. Prüfen Sie den Posteingang.',

  'settings.errorReporting.title': 'Fehlerberichte',
  'settings.errorReporting.help':
    'Optional anonyme Absturz- und Fehlerberichte senden. Lokale Dateipfade werden aus Stack-Traces entfernt, bevor etwas diesen Rechner verlässt.',
  'settings.errorReporting.enable': 'Anonyme Fehlerberichte senden',
  'settings.errorReporting.endpoint': 'URL für Fehlerberichte:',
  'settings.errorReporting.endpointPlaceholder':
    'https://your-server.example.com/report',
  'settings.errorReporting.hint':
    'Berichte werden gesammelt und als JSON gesendet. Leer lassen, um Fehler nur lokal zu protokollieren.',

  'settings.fileAssociations.title': 'Dateizuordnungen',
  'settings.fileAssociations.help':
    'Registriert OPBS als Windows-Handler für .opbs-Sicherungsimages. Dadurch erscheint das Kontextmenü (durchsuchen, bereitstellen, wiederherstellen, überprüfen) und Doppelklick öffnet das Image. Änderungen gelten sofort und bleiben über Updates hinweg erhalten.',
  'settings.fileAssociations.enable': '.opbs-Images mit OPBS verknüpfen',

  'settings.startup.title': 'Start',
  'settings.startup.adkPrompt': 'Windows-ADK-Hinweis beim Start anzeigen',
  'settings.startup.adkHelp':
    'Der Windows-ADK-Hinweis bietet die Installation des ADK an, das zum Erstellen von Wiederherstellungsmedien nötig ist. Wenn Sie Images nur sichern, durchsuchen und wiederherstellen, können Sie den Hinweis hier abschalten.',
  'settings.startup.checkUpdates': 'Beim Start nach Updates suchen',
  'settings.startup.checkUpdatesHelp':
    'Wenn aktiviert, sucht OPBS beim Start still nach neuen Versionen und lädt eine im Hintergrund herunter, die beim Beenden installiert wird. Wenn deaktiviert, kontaktiert OPBS GitHub nie von selbst – keine Startprüfung und kein Fehler-Toast, falls eine Firewall es blockiert. Die Schaltfläche „Nach Updates suchen“ funktioniert immer. Wirkt beim nächsten Start.',

  'settings.settingsBackup.title': 'Einstellungen sichern',
  'settings.settingsBackup.help':
    'Exportieren Sie Ihre Einstellungen und geplanten Sicherungen in eine JSON-Datei oder stellen Sie sie aus einem früheren Export wieder her.',
  'settings.settingsBackup.export': 'Einstellungen exportieren',
  'settings.settingsBackup.import': 'Einstellungen importieren',
  'settings.settingsBackup.exported': 'Exportiert nach {path}',
  'settings.settingsBackup.exportFailed': 'Export fehlgeschlagen',
  'settings.settingsBackup.imported': 'Einstellungen importiert.',
  'settings.settingsBackup.importFailed': 'Import fehlgeschlagen',

  'settings.save': 'Einstellungen speichern',

  // Backup
  'backup.action.cancel': 'Abbrechen',
  'backup.action.next': 'Weiter',
  'backup.action.back': 'Zurück',
  'backup.action.delete': 'Löschen',
  'backup.action.retry': 'Wiederholen',
  'backup.action.clear': 'Leeren',
  'backup.action.done': 'Fertig',
  'backup.action.use': 'Verwenden',
  'backup.action.browse': 'Durchsuchen',
  'backup.action.startBackup': 'Sicherung starten',

  'backup.title': 'Neue Sicherung erstellen',
  'backup.step.source': 'Quelldatenträger auswählen',
  'backup.step.destination': 'Ziel auswählen',
  'backup.step.options': 'Sicherungsoptionen',
  'backup.summary.title': 'Sicherungsübersicht',

  'backup.phase.snapshotting': 'Momentaufnahme wird erstellt',
  'backup.phase.backingUp': 'Sicherung läuft',
  'backup.phase.verifying': 'Image wird überprüft',
  'backup.phase.finalizing': 'Wird abgeschlossen',
  'backup.phase.completed': 'Abgeschlossen',
  'backup.phase.error': 'Fehler',
  'backup.phase.preparing': 'Wird vorbereitet...',

  'backup.bitlocker.label': 'BitLocker:',
  'backup.bitlocker.checking': 'Status wird geprüft…',
  'backup.bitlocker.none': 'Keine BitLocker-Volumes gefunden.',
  'backup.bitlocker.checkedWithNotesOne': '1 Volume geprüft – siehe Hinweise unten.',
  'backup.bitlocker.checkedWithNotesMany': '{count} Volumes geprüft – siehe Hinweise unten.',
  'backup.bitlocker.checkedOkOne': '1 Volume geprüft – keine Probleme gefunden.',
  'backup.bitlocker.checkedOkMany': '{count} Volumes geprüft – keine Probleme gefunden.',
  'backup.bitlocker.needsElevation': 'Administratorrechte erforderlich, um den Status zu lesen.',
  'backup.bitlocker.checkElevated': 'Prüfen (eine UAC-Abfrage)',
  'backup.bitlocker.notChecked': 'Nicht geprüft',
  'backup.bitlocker.statusFailed': 'BitLocker-Statusprüfung fehlgeschlagen.',
  'backup.bitlocker.locked':
    '{letter}: ist BitLocker-gesperrt – entsperren Sie es (Datenträgerwerkzeuge), bevor Sie es sichern.',
  'backup.bitlocker.encrypted':
    '{letter}: ist verschlüsselt ({conversion}) – aktivieren Sie im Optionsschritt die Sicherungsverschlüsselung (Passphrase), damit Wiederherstellungsschlüssel mit der Sicherung gespeichert werden.',
  'backup.bitlocker.noRecoveryProtector':
    '{letter}: hat keinen Wiederherstellungskennwort-Schutz, daher kann OPBS keinen Wiederherstellungsschlüssel dafür speichern.',
  'backup.bitlocker.unlockedNotEncrypted':
    '{letter}: entsperrt und nicht verschlüsselt – keine Aktion nötig.',
  'backup.bitlocker.unlocked': '{letter}: entsperrt – keine Aktion nötig.',

  'backup.source.loading': 'Datenträger werden geladen...',
  'backup.source.allDisks':
    'Gesamtes System sichern (alle Datenträger, alle Partitionen) an ein Ziel',
  'backup.source.allDisksHint':
    'Zentrale Sicherung: Jeder Datenträger mit Partitionen ({count} verfügbar) wird nacheinander in das als Nächstes gewählte Ziel gesichert.',
  'backup.source.virtualDisk': 'Virtueller Datenträger:',
  'backup.source.change': 'Ändern…',
  'backup.source.useDiskInstead': 'Stattdessen einen Datenträger verwenden',
  'backup.source.pickVhd': 'Von einer VHD/VHDX-Datei sichern…',
  'backup.source.vhdHint':
    'Alle Partitionen des virtuellen Datenträgers werden erfasst – das Layout der Datei wird beim Start der Sicherung gelesen (schreibgeschützt eingebunden, danach getrennt).',
  'backup.source.vhdDialogTitle': 'Zu sichernden virtuellen Datenträger auswählen',
  'backup.source.vhdFilterVirtual': 'Virtuelle Datenträger',
  'backup.source.vhdFilterAll': 'Alle Dateien',
  'backup.source.loadProfile': 'Profil laden:',
  'backup.source.chooseProfile': 'Gespeicherte Konfiguration wählen…',
  'backup.source.imageEntireDisk': 'Diesen gesamten Datenträger sichern',
  'backup.source.size': 'Größe: {size}',
  'backup.source.partitions': 'Partitionen: {count}',
  'backup.source.partitionSelect': 'Zu sichernde Partitionen auswählen',
  'backup.source.partitionFallback': 'Partition {index}',

  'backup.profile.missingDisk':
    'Profil „{name}“ verweist auf Datenträger {index}, der auf diesem Rechner nicht vorhanden ist.',
  'backup.profile.applied': 'Profil „{name}“ angewendet.',
  'backup.profile.saved': 'Profil „{name}“ gespeichert.',
  'backup.profile.enterName': 'Geben Sie einen Profilnamen ein.',
  'backup.profile.physicalOnly':
    'Profile speichern physische Datenträgerquellen – wählen Sie einen Datenträger statt einer VHD/VHDX-Datei.',
  'backup.profile.singleDisk':
    'Gespeicherte Profile sichern einen einzelnen Datenträger (das führt der Planer aus). Wählen Sie genau einen Datenträger aus, um ein Profil zu speichern, oder führen Sie die Mehrfach-Sicherung direkt aus.',
  'backup.profile.selectSourceAndDest': 'Wählen Sie zuerst einen Quelldatenträger und ein Ziel.',
  'backup.profile.selectPartition': 'Wählen Sie mindestens eine zu sichernde Partition.',
  'backup.profile.passphraseMismatch':
    'Passphrasen stimmen nicht überein – zur Bestätigung erneut eingeben.',
  'backup.profile.saveFailed': 'Profil konnte nicht gespeichert werden.',
  'backup.profile.namePlaceholder': 'Profilname, z. B. Wochenarbeitsplatz',
  'backup.profile.saveButton': 'Als Profil speichern',
  'backup.profile.saveLabel': 'Als Profil speichern:',
  'backup.profile.reuseHint': 'Verwenden Sie diese Konfiguration später im ersten Schritt erneut.',

  'backup.destination.label': 'Ziel:',
  'backup.destination.placeholder':
    'Lokaler Ordner, s3://bucket/prefix oder sftp://user@host/path',
  'backup.destination.hideNetwork': 'Netzwerkfreigaben ausblenden',
  'backup.destination.browseNetwork': 'Netzwerk durchsuchen…',
  'backup.destination.protocolNoteBefore': 'Verwenden Sie ',
  'backup.destination.protocolNoteMid': ' oder ',
  'backup.destination.protocolNoteAfter':
    ', um das fertige Image mit den in den Einstellungen konfigurierten Cloud-Zugangsdaten hochzuladen.',
  'backup.destination.imageName': 'Imagename:',
  'backup.destination.imageNamePlaceholder': 'Leer lassen für opbs-diskN-<Datum>.opbs',
  'backup.destination.imageNoteBefore': 'Basisname für die Imagedatei. ',
  'backup.destination.imageNoteAfterExt':
    ' wird automatisch angehängt; mehrteilige Images fügen ',
  'backup.destination.imageNoteComma': ', ',
  'backup.destination.imageNoteAfterSuffixes': ', … Endungen hinzu.',
  'backup.destination.repoLabel': 'Unveränderliches Repository:',
  'backup.destination.repoSelectTitle': 'OPBS-Repository auswählen',
  'backup.destination.repoInvalid':
    'Kein OPBS-Repository – initialisieren Sie zuerst eines in der Repositories-Ansicht.',
  'backup.destination.s3Invalid': 'Geben Sie einen s3://bucket/prefix-Ort ein.',
  'backup.destination.useRepo': 'Repository verwenden…',
  'backup.destination.openS3': 'S3-Repository öffnen',
  'backup.destination.lockDays': 'Sperre (Tage):',
  'backup.destination.s3NoteBefore': 'Das Image wird nach ',
  'backup.destination.s3NoteAfter':
    ' in S3 hochgeladen und für {days} Tag(e) als unveränderlich journalisiert. Verfolgen Sie es in der Repositories-Ansicht.',
  'backup.destination.localNoteBefore': 'Das Image geht nach ',
  'backup.destination.localNoteAfter':
    ', wird schreibgeschützt und für {days} Tag(e) als unveränderlich journalisiert. Verfolgen Sie es in der Repositories-Ansicht.',
  'backup.destination.noRepoNoteBefore':
    'Speichern Sie Sicherungen in einem append-only, signierten Repository – Images werden schreibgeschützt und zeitlich gesperrt, und ',
  'backup.destination.noRepoNoteAfter': ' erkennt Änderungen oder Löschungen.',

  'backup.options.compressionLevel': 'Komprimierungsstufe:',
  'backup.options.compression0': 'Keine – am schnellsten, keine Komprimierung',
  'backup.options.compression1': 'Schnell – ~200 MB/s, leichte Komprimierung',
  'backup.options.compression3': 'Ausgewogen – ~100 MB/s, gutes Verhältnis (Standard)',
  'backup.options.compression6': 'Beste – ~40 MB/s, hohe Komprimierung',
  'backup.options.compression9': 'Maximum – ~15 MB/s, kleinste Größe',
  'backup.options.compressionHint':
    'Höhere Stufen erzeugen kleinere Images, dauern aber länger. Mit nativem zstd erreicht „Ausgewogen“ auf moderner Hardware meist 100+ MB/s.',
  'backup.options.compressionMethod': 'Komprimierungsverfahren:',
  'backup.options.methodZstd': 'Zstandard (zstd)',
  'backup.options.methodDeflate': 'Deflate (zlib)',
  'backup.options.methodHint':
    'Zstandard komprimiert schneller und meist kleiner; Deflate ist der klassische Rückfall.',
  'backup.options.compressionThreads': 'Komprimierungs-Threads:',
  'backup.options.threadsHint':
    '1+ verteilt die Komprimierung auf Worker-Threads (0 deaktiviert).',
  'backup.options.advanced': 'Erweiterte Optionen',
  'backup.options.readLanes': 'Überlappende Lese-Spuren (experimentell):',
  'backup.options.lane1': '1 – ein Lesevorgang zugleich (Standard)',
  'backup.options.lane2': '2 – zwei Lesevorgänge gleichzeitig',
  'backup.options.lane4': '4 – vier Lesevorgänge gleichzeitig',
  'backup.options.lane8': '8 – acht Lesevorgänge gleichzeitig',
  'backup.options.lanesHint':
    'Hält mehrere Lesevorgänge der Quelle offen, während Frames weiterhin in Reihenfolge geschrieben werden. Das ist optional: Es wurde außerhalb des Projekts noch nicht gemessen, und der I/O-Thread-Pool von Node kann nur vier Lesevorgänge gleichzeitig bedienen, daher warten Werte über 4 überwiegend in der Warteschlange.',
  'backup.options.vssConsistency': 'VSS-Momentaufnahmekonsistenz:',
  'backup.options.vssApplication':
    'Anwendungskonsistent (Standard, koordiniert mit Writern)',
  'backup.options.vssCrash': 'Absturzkonsistent (schneller, ohne Writer-Koordination)',
  'backup.options.vssHint':
    'Absturzkonsistente Momentaufnahmen überspringen die VSS-Writer-Metadaten/-Koordination und können schneller sein, sind aber für VSS-fähige Anwendungen (z. B. Datenbanken) nicht anwendungskonsistent. Verwenden Sie dies als erweiterte Option, wenn die Writer-Koordination langsam oder unnötig ist.',
  'backup.options.verify': 'Sicherung nach Abschluss überprüfen',
  'backup.options.usedData': 'Nur belegte Daten sichern (freien Speicher überspringen)',
  'backup.options.usedDataHint':
    'Liest die Belegungskarte des Dateisystems (NTFS, FAT32, exFAT), sodass freier Speicher vollständig übersprungen wird – ein überwiegend leeres 256-GB-Laufwerk wird als wenige GB statt als ganzer Datenträger gesichert.',
  'backup.options.liveFallback':
    'Ohne Momentaufnahme sichern, wenn Windows ein Volume nicht einfrieren kann',
  'backup.options.liveFallbackHint':
    'OPBS stoppt normalerweise, wenn Windows keine Schattenkopie erstellen kann, weil das Image keinen einheitlichen Zeitpunkt hätte und als Dateisystem wiederhergestellt werden könnte, das korrupt aussieht, obwohl jeder Block verifiziert. Aktivieren Sie dies nur für einen USB-Stick oder ein Volume, das ein gesundes VSS nicht snapshotieren will (z. B. ein Flash-Gerät, das 0x8004230c zurückgibt). Die betroffenen Volumes werden live erfasst, mit einer Warnung, die sie nennt; alles andere wird weiterhin normal eingefroren.',
  'backup.options.usn': 'USN-Journal (nur geänderte Blöcke für Inkrementelle lesen)',
  'backup.options.usnHint':
    'Fragt NTFS, welche Dateien sich seit der letzten Sicherung geändert haben, und liest nur deren Blöcke. Wenn das Journal nicht verfügbar oder unsicher ist, liest die Sicherung stillschweigend alles – daher immer sicher, nur schneller, wenn es funktioniert.',
  'backup.options.usnThreshold': 'USN-Vollsuche-Schwelle (%):',
  'backup.options.noLimit': 'Keine Begrenzung',
  'backup.options.usnThresholdHint':
    'Wenn das Journal mehr als diesen Anteil einer Partition als geändert meldet, werden alle Blöcke gelesen (0–100; leer = nie zurückfallen).',
  'backup.options.incremental': 'Inkrementelle Sicherung (nur geänderte Blöcke)',
  'backup.options.baseImage': 'Basis: {name}',
  'backup.options.noBaseImage':
    'Kein vorhandenes Image gefunden – dies läuft als vollständige Sicherung.',
  'backup.options.resume': 'Unterbrochene Sicherung fortsetzen, falls vorhanden',
  'backup.options.resumeHint':
    'Wenn eine frühere Sicherung an dieses Ziel unterbrochen wurde, werden ihre abgeschlossenen Partitionen behalten und der Lauf setzt dort fort, statt neu zu beginnen. Funktioniert nur bei lokalen Zielen.',
  'backup.options.passphrase': 'Verschlüsselungs-Passphrase:',
  'backup.options.passphrasePlaceholder': 'Leer lassen für keine Verschlüsselung',
  'backup.options.passphraseAria': 'Verschlüsselungs-Passphrase',
  'backup.options.passphraseConfirmAria': 'Verschlüsselungs-Passphrase bestätigen',
  'backup.options.passphraseHint':
    'AES-256-GCM pro Block. Die Passphrase ist zum Überprüfen oder Wiederherstellen dieser Sicherung erforderlich.',

  'backup.summary.virtualSource': 'Quelle: Virtuelle Datenträgerdatei',
  'backup.summary.file': 'Datei: {path}',
  'backup.summary.allPartitions': 'Partitionen: Alle (aufgelöst, wenn die Datei eingebunden wird)',
  'backup.summary.entireSystem': 'Quelle: Gesamtes System ({count} Datenträger)',
  'backup.summary.noneFound': 'keine gefunden',
  'backup.summary.selectedDisks': 'Quelle: {count} ausgewählte Datenträger (gesamte Datenträger)',
  'backup.summary.disks': 'Datenträger: {models}',
  'backup.summary.sourceDisk': 'Quelldatenträger: {model}',
  'backup.summary.partitions': 'Partitionen: {count}',
  'backup.summary.destination': 'Ziel: {path}',
  'backup.summary.compression': 'Komprimierung: Stufe {level} ({method}{threads})',
  'backup.summary.readLanes': 'Lese-Spuren: {value}',
  'backup.summary.lanesExperimental': '{count} überlappende Lesevorgänge (experimentell)',
  'backup.summary.lanesSequential': '1 (sequenziell)',
  'backup.summary.verification': 'Überprüfung: {value}',
  'backup.summary.usedData': 'Nur belegte Daten: {value}',
  'backup.summary.liveFallback': 'Live-Erfassung als Rückfall: {value}',
  'backup.summary.usn': 'USN-Journal: {value}',
  'backup.summary.incremental': 'Inkrementell: {value}',
  'backup.summary.resume': 'Fortsetzen: {value}',
  'backup.summary.encryption': 'Verschlüsselung: {value}',
  'backup.state.enabled': 'Aktiviert',
  'backup.state.disabled': 'Deaktiviert',
  'backup.state.enabledSkipFree': 'Aktiviert (überspringt freien Speicher)',
  'backup.state.disabledWholePartition': 'Deaktiviert (ganze Partition)',
  'backup.state.liveEnabled':
    'Aktiviert (Volumes, die VSS verweigert, werden ohne einheitlichen Zeitpunkt erfasst)',
  'backup.state.liveDisabled': 'Deaktiviert (stoppen, wenn ein Volume nicht eingefroren werden kann)',
  'backup.state.usnEnabledWithLimit': 'Aktiviert (Vollsuche über {percent}%)',
  'backup.state.usnEnabledNoLimit': 'Aktiviert (keine Rückfallgrenze)',
  'backup.state.usnDisabled': 'Deaktiviert (Inkrementelle lesen alles)',
  'backup.state.fullBackup': 'Vollständige Sicherung',
  'backup.state.resumeEnabled': 'Aktiviert (setzt unterbrochene Sicherungen fort)',
  'backup.state.aes': 'AES-256-GCM',
  'backup.state.none': 'Keine',
  'backup.state.enabledThreads': ', {count} Threads',

  'backup.advice.title': 'Schließen Sie zuerst geöffnete Anwendungen',
  'backup.advice.body':
    'Diese Sicherung wird von einem laufenden Windows erstellt und erfasst daher einen absturzkonsistenten Zustand – denselben, den ein Stromausfall hinterlässt, keinen sauberen Herunterfahren. Was eine Anwendung in diesem Moment schrieb (üblich ist ein Browserprofil), kann nach einer Wiederherstellung unbrauchbar sein, und Windows verwirft beim ersten Start möglicherweise, was kaputt aussieht. Dokumente und Anwendungen, die Sie geschlossen haben, sind in Ordnung.',

  'backup.failure.title': 'Sicherung fehlgeschlagen',
  'backup.failure.tryAgain': 'Erneut versuchen',
  'backup.failure.withoutSnapshot': 'Ohne Momentaufnahme sichern',
  'backup.failure.backToSource': 'Zurück zur Quelle',
  'backup.progress.completeTitle': 'Sicherung abgeschlossen',
  'backup.progress.inProgress': 'Sicherung läuft',
  'backup.progress.diskLabel': 'Datenträger {current} von {total}: {model}',
  'backup.progress.resuming':
    'Unterbrochene Sicherung wird fortgesetzt – zuvor abgeschlossene Partitionen bleiben erhalten.',
  'backup.progress.phase': 'Phase: {phase}',
  'backup.progress.percent': 'Fortschritt: {percent}%',
  'backup.progress.verifying': 'Image wird überprüft… {done} / {total} Blöcke',
  'backup.progress.currentPartition': 'Aktuelle Partition: {partition}',
  'backup.progress.eta': 'Verbleibend: {duration}',
  'backup.progress.readSpeed': 'Lesegeschwindigkeit: {speed}',
  'backup.progress.viewImage': 'Image anzeigen',
  'backup.progress.continue': 'Weiter',
  'backup.progress.cancel': 'Sicherung abbrechen',
  'backup.complete.title': 'Sicherung abgeschlossen',
  'backup.complete.success': 'Ihre Sicherung wurde erfolgreich erstellt!',

  'backup.repo.journaled': 'Journalisiert: {image} – unveränderlich bis {until}',
  'backup.repo.anchored': 'Journal außerhalb des Rechners verankert bis Seq. {seq}',
  'backup.error.failed': 'Sicherung fehlgeschlagen',

  'backup.network.scanning': 'Netzwerk wird durchsucht…',
  'backup.network.emptyBefore': 'Keine Rechner gefunden. Geben Sie stattdessen oben einen UNC-Pfad oder ',
  'backup.network.emptyAfter': ' ein.',
  'backup.network.noShares': 'Keine Freigaben.',
  'backup.network.discoveryFailed': 'Suche fehlgeschlagen',

  // Restore
  'restore.action.cancel': 'Abbrechen',
  'restore.action.next': 'Weiter',
  'restore.action.back': 'Zurück',
  'restore.action.done': 'Fertig',
  'restore.action.close': 'Schließen',
  'restore.action.browse': 'Durchsuchen',
  'restore.action.check': 'Prüfen',
  'restore.action.useOneMiB': '1 MiB verwenden',
  'restore.action.restartNow': 'Jetzt neu starten',
  'restore.action.restartLater': 'Später neu starten',
  'restore.action.cancelStaged': 'Vorgemerkte Wiederherstellung abbrechen',
  'restore.action.details': 'Details…',
  'restore.action.startRestore': 'Wiederherstellung starten',
  'restore.action.startClone': 'Klonen starten',
  'restore.action.chooseDifferentTarget': 'Anderes Ziel wählen',
  'restore.action.staging': 'Wird vorgemerkt…',
  'restore.action.restoreAfterReboot': 'Nach Neustart in die Wiederherstellungsumgebung wiederherstellen…',
  'restore.action.hideMediaSteps': 'Schritte zum Starten vom Medium ausblenden',
  'restore.action.bootFromMedia': 'Stattdessen vom Wiederherstellungsmedium starten',

  'restore.title.restore': 'Sicherung wiederherstellen',
  'restore.title.clone': 'Sicherung klonen',
  'restore.step.selectImage': 'Sicherungsimage auswählen',
  'restore.step.selectTargetDisk': 'Zieldatenträger auswählen',
  'restore.step.selectTargetVirtualDisk': 'Virtuellen Zieldatenträger auswählen',
  'restore.step.options': 'Wiederherstellungsoptionen',
  'restore.summary.restoreTitle': 'Wiederherstellungsübersicht',
  'restore.summary.cloneTitle': 'Klonübersicht',
  'restore.complete.restoreTitle': 'Wiederherstellung abgeschlossen',
  'restore.complete.cloneTitle': 'Klonen abgeschlossen',
  'restore.progress.restoreTitle': 'Wiederherstellung läuft',
  'restore.progress.cloneTitle': 'Klonen läuft',
  'restore.failure.title': 'Wiederherstellung fehlgeschlagen',

  'restore.phase.readingImage': 'Image wird gelesen',
  'restore.phase.writingTarget': 'Ziel wird beschrieben',
  'restore.phase.completed': 'Abgeschlossen',
  'restore.phase.failed': 'Fehlgeschlagen',
  'restore.phase.preparing': 'Wird vorbereitet',

  'restore.error.preflightFailed': 'Vorabprüfung fehlgeschlagen',
  'restore.error.downloadFailed': 'Download fehlgeschlagen',
  'restore.error.stagingFailed': 'Das Vormerken der Wiederherstellung ist fehlgeschlagen.',
  'restore.error.restartFailed': 'Der Neustartbefehl ist fehlgeschlagen.',
  'restore.error.cancelStagedFailed': 'Das Abbrechen der vorgemerkten Wiederherstellung ist fehlgeschlagen.',
  'restore.error.notCompleted': 'Die Wiederherstellung wurde nicht abgeschlossen.',
  'restore.error.planCannotRun': 'Dieser Plan kann nicht ausgeführt werden – siehe Meldung oben.',
  'restore.error.cannotRestore': 'Wiederherstellung nicht möglich: {error}',

  'restore.blocked.waiting': 'Warten, bis der Plan validiert ist…',
  'restore.blocked.chooseTarget': 'Wählen Sie zuerst ein Ziel.',
  'restore.blocked.enterPassphrase': 'Geben Sie im vorherigen Schritt die Image-Passphrase ein, um wiederherzustellen.',
  'restore.blocked.acknowledge': 'Setzen Sie oben das Häkchen zur Bestätigung, um fortzufahren.',
  'restore.blocked.generic': 'Diese Wiederherstellung kann noch nicht starten.',

  'restore.filter.allSupported': 'Alle unterstützten Sicherungsimages',
  'restore.filter.backupImages': 'Sicherungsimages',
  'restore.filter.macrium': 'Macrium-Reflect-Images',
  'restore.filter.allFiles': 'Alle Dateien',
  'restore.filter.virtualDisks': 'Virtuelle Datenträger',

  'restore.image.label': 'Sicherungsimage-Datei:',
  'restore.image.selectPlaceholder': 'Image-Datei auswählen...',
  'restore.image.cloudLabel': 'Aus der Cloud laden (s3://, sftp://, ftp://)',
  'restore.image.fetching': 'Wird geladen…',
  'restore.image.fetch': 'Laden',
  'restore.image.downloading':
    '{file} wird heruntergeladen ({fileIndex}/{fileCount}) – {percent}% ({done} von {total})',
  'restore.image.staged':
    '{stagedFrom} vorgemerkt – die temporäre Kopie wird nach Abschluss der Wiederherstellung entfernt.',
  'restore.image.infoTitle': 'Image-Informationen',
  'restore.image.totalSize': 'Gesamtgröße: {size}',
  'restore.image.partitions': 'Partitionen: {count}',
  'restore.image.backupDate': 'Sicherungsdatum: {date}',
  'restore.image.typeIncremental': 'Typ: Inkrementell {base}',
  'restore.image.baseSuffix': '(Basis: {name})',
  'restore.image.typeFull': 'Typ: Vollständig',
  'restore.image.encryption': 'Verschlüsselung: {value}',
  'restore.state.none': 'Keine',
  'restore.state.aes': 'AES-256-GCM',

  'restore.target.physicalDisk': 'Physischer Datenträger',
  'restore.target.virtualDisk': 'Virtueller Datenträger (VHD / VHDX)',
  'restore.target.warningVirtual':
    'Warnung: Die Wiederherstellung schreibt in die virtuelle Datenträgerdatei und überschreibt ihren Inhalt!',
  'restore.target.warningDisk':
    'Warnung: Die Wiederherstellung überschreibt die ausgewählten Partitionen auf dem Zieldatenträger mit dem Imageinhalt!',
  'restore.target.loading': 'Datenträger werden geladen...',
  'restore.target.size': 'Größe: {size}',
  'restore.target.partitions': 'Partitionen: {count}',
  'restore.target.vhdFileLabel': 'Virtuelle Datenträgerdatei (.vhd / .vhdx):',
  'restore.target.sizeLabel': 'Größe (GB):',
  'restore.target.typeLabel': 'Typ:',
  'restore.target.dynamic': 'Dynamisch (wächst beim Schreiben)',
  'restore.target.fixed': 'Fest (reserviert die volle Größe)',
  'restore.target.vhdHint':
    'Die Größe wird nur verwendet, wenn die Datei erstellt werden muss – die Kapazität einer vorhandenen Datei wird unverändert genutzt. Eine neue Datei erhält eine neue Partitionstabelle, damit die wiederhergestellten Volumes in Windows erscheinen.',
  'restore.target.partitionTitle': 'Wiederherzustellende Partitionen auswählen',
  'restore.target.partitionInfo': 'Partition {index} – {size} ({fsType})',
  'restore.target.partitionSizeTitle':
    'Zielgröße in GB. Leer lassen, um die erfasste Größe zu behalten; ein kleinerer Wert verkleinert das NTFS-Dateisystem.',
  'restore.target.unitGb': 'GB',
  'restore.target.minSize': '(min. {size})',

  'restore.placement.warningStrong':
    'Dieses Image zeichnet nicht auf, wo die ausgewählte Partition auf dem Quelldatenträger begann.',
  'restore.placement.warningBody':
    ' Für diese Wiederherstellung muss ein Ziel-Startoffset eingegeben werden. Diese Abfrage ist für diese Art von Image normal und bedeutet nicht, dass das Ziellaufwerk ungeeignet ist.',
  'restore.placement.offsetLabel': 'Zieloffset für Partition {index} (Bytes):',
  'restore.placement.offsetAria': 'Zieloffset für Partition {index} in Bytes',
  'restore.placement.hint':
    'Verwenden Sie den Offset, der zum Layout des Ziellaufwerks passt. „1 MiB verwenden“ trägt 1048576 Bytes ein, einen üblichen Offset für die erste Partition; wählen Sie ihn nur, wenn Sie dieses Layout möchten. Ein unbekannter Offset wird nie als 0 angenommen, und eine neue GPT-Tabelle kann keine Partition bei Byte 0 platzieren. Eine Änderung erfordert im nächsten Schritt die Bestätigung des destruktiven Layouts.',

  'restore.preflight.passwordProtected': 'Dieses Image ist passwortgeschützt.',
  'restore.preflight.imagePassphrase': 'Image-Passphrase',
  'restore.preflight.checkingPassphrase': 'Passphrase wird geprüft…',
  'restore.preflight.passphraseHint':
    'Drücken Sie die Eingabetaste oder „Prüfen“, um diese Passphrase zu verwenden. Der Schlüssel wird in der App abgeleitet; nur der abgeleitete Schlüssel wird an den erhöhten Helper übergeben.',
  'restore.preflight.checkingTarget': 'Zieldatenträger wird geprüft…',
  'restore.preflight.recoveryPassword': 'Wiederherstellungskennwort für {letter}: (48 Ziffern)',
  'restore.preflight.recoveryPasswordAria': 'BitLocker-Wiederherstellungskennwort für {letter}',
  'restore.preflight.unlocking': 'Wird entsperrt…',
  'restore.preflight.unlock': 'Entsperren',
  'restore.preflight.unlockNotice': 'Volume {letter}: entsperrt. Wiederherstellung wird erneut geprüft…',
  'restore.preflight.unlockHint':
    'Das Entsperren kostet unter Windows eine UAC-Bestätigung. Das Kennwort wird dem erhöhten Helper nur über seine Umgebung übergeben – niemals auf die Festplatte geschrieben.',
  'restore.preflight.required': 'Erforderlich',
  'restore.preflight.targetCapacity': 'Zielkapazität',
  'restore.preflight.target': 'Ziel',
  'restore.preflight.virtualDiskFallback': 'Virtueller Datenträger',
  'restore.preflight.diskFallback': 'Datenträger {index}',
  'restore.preflight.systemStrong': 'Dies ist der Datenträger, von dem Windows läuft.',
  'restore.preflight.systemBody':
    ' Eine Wiederherstellung kann nicht aus einer laufenden Windows-Sitzung heraus auf diesen Datenträger schreiben – das Systemvolume lässt sich nicht zum Schreiben entsperren, sie würde also fehlschlagen (und könnte den Datenträger teilweise beschrieben zurücklassen).',
  'restore.preflight.chooseHow': 'Wählen Sie, wie Sie fortfahren möchten:',
  'restore.preflight.mediaStep1Before': 'Erstellen Sie einen bootfähigen Wiederherstellungsstick unter ',
  'restore.preflight.mediaStep1Strong': 'Medium',
  'restore.preflight.mediaStep1After': '.',
  'restore.preflight.mediaStep2': 'Starten Sie diesen Rechner von diesem Stick.',
  'restore.preflight.mediaStep3':
    'Führen Sie die Wiederherstellung aus dem Assistenten aus, der dann startet – in Windows läuft nichts mehr, der Datenträger kann also beschrieben werden.',
  'restore.preflight.stagingNote': 'Die Wiederherstellung wird für den Neustart in die Wiederherstellungsumgebung vorgemerkt…',
  'restore.preflight.stagedBody':
    'Vorgemerkt. Beim nächsten Neustart startet der PC einmal in die OPBS-Wiederherstellungsumgebung und die Wiederherstellung läuft dort automatisch – innerhalb der ersten 10 Sekunden dieses Starts können Sie sie abbrechen. Das Ergebnis wird beim nächsten Start von OPBS gemeldet.',
  'restore.preflight.bitLockerSuspended':
    'Der BitLocker-Schutz ist für einen Start ausgesetzt, damit die Wiederherstellung das Volume beschreiben kann.',
  'restore.preflight.restarting': 'Wird neu gestartet…',
  'restore.preflight.stagedCollapsed':
    'Eine Wiederherstellung ist vorgemerkt – sie läuft beim nächsten Neustart automatisch.',
  'restore.preflight.partitionCount': 'Der Zieldatenträger hat bereits {count} Partition(en).',
  'restore.preflight.overwriteExisting': ' Die Wiederherstellung überschreibt die vorhandenen Daten an Ort und Stelle.',
  'restore.preflight.partialWrite':
    ' Diese Wiederherstellung schreibt nur die {count} ausgewählte(n) Partition(en) an ihre ursprünglichen Offsets zurück – die Partitionstabelle und nicht ausgewählte Partitionen bleiben unangetastet.',
  'restore.preflight.selectedWord': 'ausgewählt',
  'restore.preflight.writeTableScheme':
    'Diese Wiederherstellung schreibt eine neue {scheme}-Partitionstabelle und löscht das aktuelle Layout des Zieldatenträgers.',
  'restore.preflight.targetFileExists':
    'An diesem Pfad existiert bereits eine virtuelle Datenträgerdatei – die Wiederherstellung überschreibt ihren Inhalt.',
  'restore.preflight.sameDisk':
    'Der Zieldatenträger entspricht dem Datenträger, von dem das Image erfasst wurde. Die Wiederherstellung überschreibt die Quelle.',
  'restore.preflight.encryptedPassphrase':
    'Dieses Image ist verschlüsselt. Geben Sie die Passphrase ein, um es wiederherzustellen.',

  'restore.options.incremental': 'Inkrementelle Deltas bis zu diesem Image einbeziehen',
  'restore.options.clearFreeSpace': 'Freien Speicher nach der Wiederherstellung löschen',
  'restore.options.clearHint':
    'Überschreibt jeden Block, der nicht im Image ist, mit Nullen, damit nach der Sicherung erstellte Dateien nicht überleben (auch nicht mit Wiederherstellungswerkzeugen). Das beschreibt den gesamten freien Speicher des Ziels und kann bei langsamen Laufwerken Stunden dauern – deaktivieren Sie es für eine viel schnellere Wiederherstellung ohne Bereinigung.',
  'restore.options.passphraseLabel': 'Image-Passphrase:',
  'restore.options.passphraseChecked':
    'Im vorherigen Schritt geprüft und für diese Wiederherstellung verwendet. Gehen Sie zurück, um sie zu ändern.',
  'restore.options.passphraseMissing':
    'Es wurde noch keine Passphrase geprüft. Gehen Sie zurück und geben Sie sie vor dem Start ein.',
  'restore.ack.full': 'Ja, ich verstehe {detail}',
  'restore.ack.virtualDisk':
    'die virtuelle Datenträgerdatei wird überschrieben und vorhandene Daten darin gehen verloren.',
  'restore.ack.writeTable':
    'der Zieldatenträger wird dauerhaft überschrieben und vorhandene Daten gehen verloren.',
  'restore.ack.partitions':
    'die ausgewählten Partitionen werden mit dem Imageinhalt überschrieben.',
  'restore.summary.sourceImage': 'Quell-Image: {path}',
  'restore.summary.target': '{label}: {target} ({size})',
  'restore.summary.targetVirtualDisk': 'Virtueller Zieldatenträger',
  'restore.summary.targetDisk': 'Zieldatenträger',
  'restore.summary.partitions': 'Wiederherzustellende Partitionen: {count}',
  'restore.summary.requiredSpace': 'Benötigter Speicherplatz: {size}',
  'restore.summary.clearFreeSpace': 'Freien Speicher löschen: {value}',
  'restore.summary.clearYes': 'Ja (langsamer, gründlich)',
  'restore.summary.clearNo': 'Nein (schnell)',
  'restore.system.hintBefore':
    'Eine Wiederherstellung kann nicht aus Windows heraus auf diesen Datenträger laufen, daher bietet die Schaltfläche den möglichen Weg an: Die Wiederherstellung wird vorgemerkt und läuft nach einem Neustart in der Wiederherstellungsumgebung. Ihre obigen Optionen gelten mit. Um stattdessen das Wiederherstellungsmedium zu verwenden, gehen Sie',
  'restore.system.hintBackStrong': ' Zurück',
  'restore.system.hintAfter': ' und wählen Sie „Stattdessen vom Wiederherstellungsmedium starten“.',

  'restore.progress.phase': 'Phase: {phase}',
  'restore.progress.percent': 'Fortschritt: {percent}%',
  'restore.progress.current': 'Aktuell: {partition}',
  'restore.progress.bytes': '{done} von {total}',
  'restore.progress.speed': 'Geschwindigkeit: {speed}',
  'restore.progress.eta': 'Verbleibend: {duration}',
  'restore.progress.lockedNote':
    'Das Zielvolume ist gesperrt und während des Schreibens vorübergehend im Explorer ausgeblendet – es erscheint wieder, wenn die Wiederherstellung abgeschlossen ist. Das ist normal.',
  'restore.progress.cancel': 'Wiederherstellung abbrechen',

  'restore.complete.cloneSuccess':
    'Der Datenträger wurde erfolgreich aus dem Sicherungsimage geklont.',
  'restore.complete.systemSuccess': 'Ihr System wurde erfolgreich wiederhergestellt!',
  'restore.complete.restoreSuccess': 'Wiederherstellung erfolgreich abgeschlossen!',
  'restore.complete.restartRequired': 'Bitte starten Sie den Computer neu, um den Vorgang abzuschließen.',
  'restore.complete.noRestart':
    'Für dieses Laufwerk ist kein Neustart erforderlich. Die wiederhergestellten Volumes sind bereit – öffnen Sie sie im Datei-Explorer oder in der Datenträgerverwaltung.',
  'restore.complete.wrote': '{size}{targets}{duration} geschrieben.',
  'restore.complete.wroteTargets': ' auf {count} Partition(en)',
  'restore.complete.wroteDuration': ' in {seconds}s',
  'restore.complete.cleared':
    '{count} freie Speicherblöcke gelöscht, die nicht im Image waren – nach der Sicherung erstellte Dateien sind damit weg.',
  'restore.complete.cacheHint':
    'Wenn eine Datei im Explorer weiterhin erscheint, werfen Sie das Laufwerk aus und stecken Sie es wieder an (oder starten Sie neu), damit Windows seinen Cache verwirft.',
  'restore.complete.warnings': 'Warnungen',
  'restore.complete.drillFailures': 'Der Wiederherstellungstest meldete Fehler',

  // Dashboard
  'dashboard.title': 'Übersicht',
  'dashboard.stats.systemDisks': 'Systemdatenträger',
  'dashboard.stats.totalStorage': 'Gesamtspeicher',
  'dashboard.stats.usedStorage': 'Belegter Speicher',
  'dashboard.stats.backupCount': 'Anzahl Sicherungen',
  'dashboard.actions.partitionCopy': 'Partition kopieren',
  'dashboard.actions.diskTools': 'Datenträgerwerkzeuge',
  'dashboard.actions.note':
    'Ziehen Sie Partitionen, um sie zu kopieren, oder führen Sie Datenträgerprüfungen und MBR-Reparaturen aus.',

  'dashboard.winfsp.title': 'WinFsp-Laufzeit nicht installiert',
  'dashboard.winfsp.body': 'Wird benötigt, um Sicherungspartitionen als schreibgeschützte Laufwerke bereitzustellen.',
  'dashboard.winfsp.installing': 'Wird installiert… (bestätigen Sie die UAC-Abfrage)',
  'dashboard.winfsp.installingShort': 'Wird installiert…',
  'dashboard.winfsp.install': 'WinFsp jetzt installieren',
  'dashboard.helper.title': 'Sicherungsautomatisierung nicht aktiviert',
  'dashboard.helper.body':
    'Registrieren Sie die Helper-Aufgabe einmal, damit Sicherungen ohne UAC-Abfrage laufen. Geplante Sicherungen um 2 Uhr schlagen sonst fehl.',
  'dashboard.helper.registering': 'Wird registriert…',
  'dashboard.helper.register': 'Helper-Aufgabe registrieren',

  'dashboard.analytics.title': 'Sicherungsanalyse',
  'dashboard.analytics.diskCaptured': 'Gesicherter Datenträger',
  'dashboard.analytics.imageStorage': 'Image-Speicher',
  'dashboard.analytics.avgCompression': 'Durchschn. Komprimierung',
  'dashboard.analytics.destinations': 'Ziele',

  'dashboard.table.destination': 'Ziel',
  'dashboard.table.images': 'Images',
  'dashboard.table.chains': 'Ketten',
  'dashboard.table.compression': 'Komprimierung',
  'dashboard.table.bestChainEfficiency': 'Beste Ketteneffizienz',
  'dashboard.table.lastScrub': 'Letzte Datenprüfung',
  'dashboard.table.status': 'Status',
  'dashboard.table.totalRepaired': 'Insgesamt repariert',
  'dashboard.table.corruptImages': 'Beschädigte Images',
  'dashboard.table.missingBases': 'Fehlende Basen',
  'dashboard.table.chainStatus': 'Kettenstatus',
  'dashboard.table.tamperCheck': 'Manipulationsprüfung',
  'dashboard.table.driftVsManifest': 'Abweichung zum Manifest',
  'dashboard.table.reliability': 'Zuverlässigkeit',
  'dashboard.table.freeSpace': 'Freier Speicher',
  'dashboard.table.coverage': 'Abdeckung (überprüft / Parität / Datenprüfung)',
  'dashboard.table.lastDrill': 'Letzter Test',
  'dashboard.table.smart': 'SMART',
  'dashboard.table.writePerf': 'Schreibleistung',
  'dashboard.table.disk': 'Datenträger',
  'dashboard.table.model': 'Modell',
  'dashboard.table.size': 'Größe',
  'dashboard.table.volumes': 'Volumes',
  'dashboard.table.health': 'Zustand',
  'dashboard.table.details': 'Details',
  'dashboard.table.history': 'Verlauf',
  'dashboard.table.latest': 'Neueste',
  'dashboard.table.signal': 'Signal',
  'dashboard.table.newestImage': 'Neuestes Image',
  'dashboard.table.prunePreview': 'Vorschau der Bereinigung',
  'dashboard.table.name': 'Name',
  'dashboard.table.date': 'Datum',
  'dashboard.table.type': 'Typ',

  'dashboard.status.ok': 'OK',
  'dashboard.status.needsAttention': 'Aufmerksamkeit nötig',
  'dashboard.status.never': 'nie',
  'dashboard.status.neverScrubbed': 'nie geprüft',
  'dashboard.status.noManifest': 'kein Manifest',
  'dashboard.status.clean': 'sauber',
  'dashboard.status.drifted': 'abweichend',
  'dashboard.status.broken': 'defekt',
  'dashboard.status.tested': 'getestet',
  'dashboard.status.neverTested': 'nie getestet',
  'dashboard.status.healthy': 'gesund',
  'dashboard.status.atRisk': 'gefährdet',
  'dashboard.status.offline': 'offline',
  'dashboard.status.failed': 'fehlgeschlagen',
  'dashboard.status.notAvailable': 'k. A.',
  'dashboard.status.noAnomalies': 'keine Auffälligkeiten',
  'dashboard.status.incremental': 'Inkrementell',
  'dashboard.status.full': 'Vollständig',
  'dashboard.status.verified': 'überprüft',
  'dashboard.status.unverified': 'nicht überprüft',
  'dashboard.status.drillTested': 'testwiederhergestellt',

  'dashboard.scrub.title': 'Zustand der Datenprüfung',
  'dashboard.scrub.runNow': 'Datenprüfung jetzt ausführen',
  'dashboard.scrub.starting': 'Wird gestartet…',
  'dashboard.integrity.title': 'Sicherungsintegrität',
  'dashboard.integrity.compactChains': 'Ketten zusammenführen',
  'dashboard.integrity.compacting': 'Wird zusammengeführt: {percent}%…',
  'dashboard.integrity.note':
    'Ketten mit fehlenden Delta-Basen oder Manifest-Abweichungen sind nicht wiederherstellbar / nicht vertrauenswürdig – prüfen Sie sie, bevor Sie sich auf eine Wiederherstellung verlassen.',
  'dashboard.integrity.deleted': '{count} gelöscht, ',
  'dashboard.integrity.modified': '{count} geändert, ',
  'dashboard.integrity.unexpected': '{count} unerwartet',

  'dashboard.storage.title': 'Speicherzustand',
  'dashboard.storage.noteBefore':
    'Gefährdete Ziele sind zur Prüfung markiert – siehe CLI ',
  'dashboard.storage.noteAfter':
    ' für Details, oder führen Sie eine Datenprüfung / einen Test auf dem markierten Ziel aus.',
  'dashboard.storage.coverageTitle':
    '{verified} überprüft, {parity} paritätsgeschützt, {scrubbed} datengeprüft',
  'dashboard.storage.perfTitle': '{write} MiB/s Schreiben, {read} MiB/s Lesen',
  'dashboard.storage.perfTitleAt': '{write} MiB/s Schreiben, {read} MiB/s Lesen ({at})',
  'dashboard.storage.smartUnavailable':
    'SMART-Daten nicht verfügbar (Laufwerk unterstützt es evtl. nicht oder erfordert Adminrechte)',
  'dashboard.storage.free': '{free} frei',
  'dashboard.storage.freeOf': '{free} frei von {total}',
  'dashboard.storage.test': 'Testen',
  'dashboard.storage.running': 'Läuft…',

  'dashboard.media.title': 'Medienzustand',
  'dashboard.media.note':
    'Ein Speicherlaufwerk meldet SMART-Probleme. Sicherungen, die darauf schreiben, werden abgelehnt, bis das Laufwerk wieder gesund ist – tauschen Sie das Medium aus oder lassen Sie es warten, bevor Sie sich darauf verlassen.',
  'dashboard.media.wear': '{percent}% Abnutzung',
  'dashboard.media.badSectors': '{count} defekte Sektoren',

  'dashboard.anomalies.title': 'Auffälligkeitserkennung',
  'dashboard.anomalies.noteBefore':
    'Abweichungen gegenüber dem Laufverlauf erkannt – siehe CLI ',
  'dashboard.anomalies.noteAfter':
    ' für die vollständigen Basisdetails, und prüfen Sie Quelle/Datenträger/Aufbewahrung, bevor Sie fortfahren.',
  'dashboard.anomalies.runs': '{count} Lauf/Läufe',
  'dashboard.anomalies.cadence': '~{days} Takt',
  'dashboard.anomalies.tooFewRuns': 'zu wenige Läufe',
  'dashboard.anomalies.noCadence': 'kein Takt',

  'dashboard.destinations.title': 'Sicherungsziele',
  'dashboard.destinations.ago': 'vor {days} Tagen',
  'dashboard.destinations.wouldPrune': '{count} würden bereinigt',
  'dashboard.destinations.inRetention': 'innerhalb der Aufbewahrung',

  'dashboard.recent.title': 'Letzte Sicherungen',
  'dashboard.recent.scanFolder': 'Sicherungsordner durchsuchen…',
  'dashboard.recent.selected': '{count} ausgewählt',
  'dashboard.recent.open': 'Öffnen',
  'dashboard.recent.restore': 'Wiederherstellen',
  'dashboard.recent.clone': 'Klonen',
  'dashboard.recent.storeToCloud': 'In der Cloud speichern',
  'dashboard.recent.storeToExternal': 'Auf externem Laufwerk speichern',
  'dashboard.recent.loading': 'Sicherungen werden geladen…',
  'dashboard.recent.emptyBefore': 'Noch keine Sicherungen gefunden. Erstellen Sie Ihre erste Sicherung, oder',
  'dashboard.recent.emptyScanLink': 'durchsuchen Sie einen Sicherungsordner',
  'dashboard.recent.emptyAfter': 'um vorhandene Images aufzulisten.',
  'dashboard.recent.drillPassed': 'Wiederherstellungstest bestanden {when}',

  'dashboard.message.scrubStarted':
    'Datenprüfung im Hintergrund für {count} Ziel(e) gestartet',
  'dashboard.message.scrubFailed': 'Datenprüfung konnte nicht gestartet werden',
  'dashboard.message.compactNone': 'Keine Delta-Ketten zum Zusammenführen',
  'dashboard.message.compactResult': '{compacted} von {total} Kette(n) zusammengeführt. ',
  'dashboard.message.compactSkipped': '{count} übersprungen ({error}). ',
  'dashboard.message.compactKept':
    'Alte Kettenglieder bleiben erhalten – die Aufbewahrung entfernt sie mit der Zeit.',
  'dashboard.message.compactFailed': 'Ketten konnten nicht zusammengeführt werden',
  'dashboard.message.perfDone':
    'Schreibtest für {directory} abgeschlossen: {write} MiB/s Schreiben, {read} MiB/s Lesen.',
  'dashboard.message.perfFailed': 'Schreibtest für {directory} fehlgeschlagen: {error}',
  'dashboard.message.perfError': 'Schreibtest für {directory} konnte nicht ausgeführt werden',
  'dashboard.message.winfspFailed': 'WinFsp-Installation fehlgeschlagen.',
  'dashboard.message.uploading': 'Wird in die Cloud hochgeladen…',
  'dashboard.message.uploaded': '{count} Image(s) in die Cloud hochgeladen.',
  'dashboard.message.uploadFailed': '{count} Image(s) konnten nicht hochgeladen werden.',
  'dashboard.message.copying': 'Wird auf externes Laufwerk kopiert…',
  'dashboard.message.copied': '{count} Imagedatei(en) nach {dir} kopiert',
  'dashboard.error.unknown': 'unbekannter Fehler',

  // Config Builder
  'config.title': 'Konfigurationsassistent',
  'config.intro.before': 'Erstellen Sie Auftragskonfigurationsdateien für die CLI ohne Oberfläche (',
  'config.intro.after':
    '), Windows-Aufgaben und vorgemerkte WinPE-Wiederherstellungen. Die Vorschau aktualisiert sich beim Tippen – kopieren Sie sie oder speichern Sie sie als Datei.',
  'config.tab.backup': 'Sicherung',
  'config.tab.restore': 'Wiederherstellung',
  'config.tab.clone': 'Klonen',
  'config.tab.drill': 'Test',
  'config.tab.schedule': 'Zeitplan',

  'config.filter.json': 'JSON-Dateien',
  'config.filter.opbs': 'OPBS-Images',
  'config.filter.all': 'Alle Dateien',
  'config.filter.backupImages': 'Sicherungsimages',
  'config.filter.macrium': 'Macrium-Reflect-Images',
  'config.filter.virtualDisks': 'Virtuelle Datenträger',

  'config.common.loadingDisks': 'Datenträger werden geladen…',
  'config.common.selectDisk': 'Datenträger auswählen…',
  'config.common.diskOption': 'Datenträger {index} – {model} ({size})',
  'config.common.noPartitions': 'Auf Datenträger {index} wurden keine Partitionen gefunden.',
  'config.common.partition': 'Partition {index}',
  'config.common.partitionSystem': 'System',
  'config.common.partitionBoot': 'Start',
  'config.common.unknown': 'Unbekannt',
  'config.common.imagePartition': 'Partition {index} · {size} · {fs}',
  'config.common.selectAll': 'Alle auswählen',
  'config.common.clear': 'Leeren',
  'config.common.browse': 'Durchsuchen…',
  'config.common.sourceDisk': 'Quelldatenträger',
  'config.common.targetDisk': 'Zieldatenträger',
  'config.common.partitionsToImage': 'Zu sichernde Partitionen',
  'config.common.partitionsToRestore': 'Wiederherzustellende Partitionen',
  'config.common.partitionsToClone': 'Zu klonende Partitionen',
  'config.common.partitionsToDrill': 'Zu testende Partitionen',
  'config.common.partitionTable': 'Partitionstabelle',
  'config.common.defaultAuto': 'Standard (automatisch)',
  'config.common.imageFile': 'Imagedatei',
  'config.common.imagePlaceholder': 'D:\\OPBS\\opbs-disk0-….opbs',
  'config.common.destinationPlaceholder': 'D:\\OPBS',
  'config.common.verifyBeforeWrite': 'Image vor dem Schreiben überprüfen',
  'config.common.usedBlocksOnly': 'Nur belegte Blöcke (freien Speicher überspringen, NTFS)',
  'config.common.threads': 'Threads (0 = synchron)',
  'config.common.scratchTargetDisk': 'Test-Zieldatenträger',

  'config.backup.destination': 'Zielordner',
  'config.backup.chooseDestination': 'Sicherungsziel wählen',
  'config.backup.imageName': 'Imagename (optional)',
  'config.backup.imageNamePlaceholder': 'opbs-disk0 (bei Leer mit Zeitstempel)',
  'config.backup.compression': 'Komprimierung',
  'config.backup.compressionZstd': 'zstd (empfohlen)',
  'config.backup.compressionDeflate': 'deflate',
  'config.backup.level': 'Stufe (0–9)',
  'config.backup.verifyAfterWrite': 'Image nach dem Schreiben überprüfen',
  'config.backup.advanced': 'Erweiterte Optionen',
  'config.backup.readLanes': 'Lese-Spuren (experimentell)',
  'config.backup.vssConsistency': 'VSS-Momentaufnahmekonsistenz',
  'config.backup.vssApplication': 'Anwendungskonsistent (Standard)',
  'config.backup.vssCrash': 'Absturzkonsistent (schneller, ohne Writer)',
  'config.backup.usnJournal': 'USN-Journal (inkrementelle Verfolgung geänderter Blöcke)',
  'config.backup.usnThreshold': 'USN-Vollsuche-Schwelle (%)',
  'config.backup.usnNoLimit': 'Keine Begrenzung',
  'config.backup.resume': 'Unterbrochenes Image fortsetzen, falls vorhanden',
  'config.backup.baseImage': 'Inkrementelles Basis-Image (optional)',
  'config.backup.baseImagePlaceholder': 'D:\\OPBS\\previous-image.opbs',
  'config.backup.passphrase': 'Verschlüsselungs-Passphrase (optional)',
  'config.backup.passphrasePlaceholder': 'Leer = keine Verschlüsselung',
  'config.backup.passphraseAria': 'Verschlüsselungs-Passphrase',
  'config.backup.passphraseConfirmAria': 'Verschlüsselungs-Passphrase bestätigen',

  'config.restore.target': 'Ziel',
  'config.restore.physicalDisk': 'Physischer Datenträger',
  'config.restore.virtualDisk': 'Virtueller Datenträger (VHD / VHDX)',
  'config.restore.vhdFile': 'Virtuelle Datenträgerdatei',
  'config.restore.vhdPlaceholder': 'D:\\VMs\\restore-target.vhdx',
  'config.restore.sizeGb': 'Größe (GB)',
  'config.restore.type': 'Typ',
  'config.restore.dynamic': 'Dynamisch (wächst beim Schreiben)',
  'config.restore.fixed': 'Fest (reserviert die volle Größe)',
  'config.restore.sizeHint':
    'Die Größe wird nur verwendet, wenn die Datei erstellt werden muss – die Kapazität einer vorhandenen Datei wird unverändert genutzt.',
  'config.restore.noPartitionsInImage': 'In diesem Image wurden keine Partitionen gefunden.',
  'config.restore.couldNotRead': 'Dieses Image konnte nicht gelesen werden.',
  'config.restore.pickImage': 'Wählen Sie eine Imagedatei, um ihre Partitionen aufzulisten.',
  'config.restore.applyDeltas': 'Delta-Kette anwenden (neuesten Zustand wiederherstellen)',
  'config.restore.writeTable': 'Partitionstabelle schreiben (abwählen, um nur rohe Blöcke zu schreiben)',
  'config.restore.verifyAfter': 'Nach der Wiederherstellung überprüfen (jeden Block zurücklesen und CRCs vergleichen)',
  'config.restore.sameDisk': 'Wiederherstellung auf denselben Datenträger bestätigen (überschreibt den Datenträger, von dem das Image stammt)',
  'config.restore.passphrase': 'Image-Passphrase (falls verschlüsselt)',
  'config.restore.passphraseAria': 'Image-Passphrase',

  'config.clone.writeTable': 'Partitionstabelle schreiben (abwählen, um nur rohe Blöcke zu kopieren)',
  'config.clone.sameDisk': 'Klonen auf denselben Datenträger bestätigen (Ziel ist der Quelldatenträger)',

  'config.drill.applyDeltas': 'Delta-Kette anwenden',
  'config.drill.hint':
    'Der Test validiert nach dem Schreiben immer die Dateisysteme – er endet nur mit 0, wenn Wiederherstellung und Validierung beide erfolgreich sind.',

  'config.schedule.taskType': 'Aufgabentyp',
  'config.schedule.modeBackup': 'Sicherung (führt eine config.json erhöht aus)',
  'config.schedule.modeVerify': 'Images in einem Verzeichnis überprüfen',
  'config.schedule.modeDrill': 'Wiederherstellungstest auf einem Testdatenträger',
  'config.schedule.taskName': 'Aufgabenname',
  'config.schedule.taskNamePlaceholder': 'OPBS nachts',
  'config.schedule.configFile': 'Konfigurationsdatei',
  'config.schedule.configPlaceholder': 'D:\\configs\\job-backup.json',
  'config.schedule.imageDir': 'Image-Verzeichnis',
  'config.schedule.chooseDir': 'Image-Verzeichnis wählen',
  'config.schedule.scope': 'Umfang',
  'config.schedule.newest': 'Nur neuestes Image',
  'config.schedule.all': 'Alle Images',
  'config.schedule.trigger': 'Auslöser',
  'config.schedule.daily': 'Täglich zu einer Uhrzeit',
  'config.schedule.login': 'Bei Anmeldung',
  'config.schedule.time': 'Uhrzeit (HH:MM)',
  'config.schedule.runAs': 'Ausführen als',
  'config.schedule.runDefault': 'Standard (höchste Rechte)',
  'config.schedule.runSystem': 'SYSTEM-Konto (--as-system)',
  'config.schedule.runUser': 'Aktueller Benutzer, ohne Erhöhung (--run-as-user)',
  'config.schedule.hint':
    'Die Aufgabe führt die CLI ohne Oberfläche direkt aus – keine UAC-Abfrage zur Laufzeit. Führen Sie den untenstehenden Befehl in einer erhöhten Eingabeaufforderung aus, um sie zu registrieren',
  'config.schedule.hintBackup': ' – erstellen Sie zuerst die Konfigurationsdatei im Tab Sicherung.',
  'config.schedule.hintEnd': '.',

  'config.preview.command': 'Befehl',
  'config.preview.json': 'JSON-Vorschau',
  'config.missing.prefix': 'Noch erforderlich: ',
  'config.missing.separator': ', ',
  'config.missing.sourceDisk': 'Quelldatenträger',
  'config.missing.partitions': 'Partitionen',
  'config.missing.destination': 'Ziel',
  'config.missing.passphrase': 'erneute Passphrase-Eingabe passend zur Passphrase',
  'config.missing.imagePath': 'Image-Pfad',
  'config.missing.targetDisk': 'Zieldatenträger',
  'config.missing.virtualDiskFile': 'virtuelle Datenträgerdatei',
  'config.missing.taskName': 'Aufgabenname',
  'config.missing.configFile': 'Konfigurationsdatei',
  'config.missing.imageDirectory': 'Image-Verzeichnis',
  'config.missing.scratchDisk': 'Testdatenträger',
  'config.missing.runTime': 'Uhrzeit',

  'config.action.load': 'Laden…',
  'config.action.saveAs': 'Speichern unter…',
  'config.action.copyCommand': 'Befehl kopieren',
  'config.action.copyJson': 'JSON kopieren',

  'config.message.loaded': '{path} geladen',
  'config.message.loadFailed': 'Konfiguration konnte nicht geladen werden: {error}',
  'config.message.saved': '{path} gespeichert',
  'config.message.saveFailed': 'Konfiguration konnte nicht gespeichert werden: {error}',
  'config.message.copiedCommand': 'Befehl in die Zwischenablage kopiert',
  'config.message.copiedJson': 'JSON in die Zwischenablage kopiert',
  'config.message.copyFailed': 'Kopieren fehlgeschlagen: {error}',
  'config.message.passphraseMismatch': 'Passphrasen stimmen nicht überein – zur Bestätigung erneut eingeben.'
};
