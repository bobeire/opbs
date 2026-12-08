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

  'settings.save': 'Einstellungen speichern'
};
