/**
 * Italian translation of the renderer UI.
 *
 * Layered over the English base catalog: every key missing here falls back to
 * English, so this file can grow area by area without ever blanking a label.
 * Keep `{name}` placeholders exactly as they are in `catalog.ts`.
 */
import type { PartialMessageCatalog } from './catalog';

export const it: PartialMessageCatalog = {
  // App shell
  'app.tagline': 'Open Pickle Backup System',
  'app.loadingPage': 'Caricamento…',
  'app.footer.advancedView': 'Vista avanzata',
  'app.footer.checkForUpdates': 'Controlla aggiornamenti',
  'app.recovery.interrupted.title': 'Un ripristino è stato interrotto',
  'app.recovery.interrupted.targetDisk': 'disco {index}',
  'app.recovery.interrupted.targetFallback': 'la sua destinazione',
  'app.recovery.interrupted.body':
    'Un ripristino di {image} su {target} è iniziato ma non è terminato. La destinazione potrebbe essere parzialmente scritta e potrebbe non avviare Windows. Ora non è stato modificato nulla — riesegui il ripristino dalla pagina Ripristina quando sei pronto.',
  'app.recovery.interrupted.started': 'Avviato {time}',
  'app.recovery.earlier.titlePrefix': 'Precedente: ripristino dall’ambiente di ripristino ',
  'app.recovery.earlier.finished': 'completato',
  'app.recovery.earlier.finishedOneWarning': 'completato con 1 avviso',
  'app.recovery.earlier.finishedWarnings': 'completato con {count} avvisi',
  'app.recovery.earlier.failedTitle': 'Precedente: ripristino dall’ambiente di ripristino non riuscito',
  'app.recovery.history.when': 'Questo ripristino è stato eseguito {when} — prima di questa sessione. ',
  'app.recovery.history.generic':
    'Questo è il rapporto di un ripristino precedente, non di ciò che hai appena eseguito. ',
  'app.recovery.logNote': ' Log completo: {path}.',
  'app.recovery.earlier.reportedMessages':
    'Questi sono i messaggi riportati dall’ambiente di ripristino:',
  'app.recovery.earlier.completed': 'È stato completato con successo.',
  'app.recovery.earlier.didNotComplete': 'Non è stato completato',
  'app.recovery.earlier.exitCode': ' (codice di uscita {code})',
  'app.recovery.earlier.errorSuffix': ' {error}',
  'app.recovery.earlier.failureTail':
    ' Riprova il ripristino o eseguilo dal supporto di ripristino.',

  // Navigation
  'nav.home': 'Home',
  'nav.dashboard': 'Pannello',
  'nav.newBackup': 'Nuovo backup',
  'nav.filesAndFolders': 'File e cartelle',
  'nav.fileBackups': 'Backup dei file',
  'nav.restore': 'Ripristina',
  'nav.migrate': 'Migra',
  'nav.partitionCopy': 'Copia partizione',
  'nav.diskTools': 'Strumenti disco',
  'nav.repositories': 'Repository',
  'nav.schedules': 'Pianificazioni',
  'nav.configBuilder': 'Generatore di configurazione',
  'nav.browseFiles': 'Sfoglia file',
  'nav.recoveryMedia': 'Supporto di ripristino',
  'nav.volumeShadowCopy': 'Copie shadow',
  'nav.network': 'Rete',
  'nav.logs': 'Log',
  'nav.settings': 'Impostazioni',
  'nav.running': 'In esecuzione',

  // Home
  'home.title': 'Home',
  'home.intro': 'Inizia con un backup, ripristina file da un’immagine o crea un supporto di ripristino. Tutto il resto è ancora disponibile nella vista avanzata.',
  'home.dateUnavailable': 'data non disponibile',
  'home.destinations.none': 'Nessuna destinazione di backup elencata',
  'home.destinations.reachable': '{reachable} di {total} destinazioni raggiungibili',
  'home.card.backup.title': 'Esegui backup ora',
  'home.card.backup.body': 'Scegli cosa acquisire e dove archiviare l’immagine.',
  'home.card.files.title': 'Backup di file e cartelle',
  'home.card.files.body': 'Conserva versioni datate e cifrate dei file scelti in un repository.',
  'home.card.restore.title': 'Ripristina file',
  'home.card.restore.body': 'Scegli un’immagine e segui i passaggi di ripristino.',
  'home.card.browse.title': 'Sfoglia un’immagine',
  'home.card.browse.body': 'Esamina un’immagine o montala come unità.',
  'home.card.media.title': 'Supporto di ripristino',
  'home.card.media.body': 'Crea un supporto per ripristinare fuori da Windows.',
  'home.overview.title': 'Panoramica dei backup',
  'home.overview.checking': 'Controllo dell’elenco dei backup…',
  'home.overview.unavailable': 'L’elenco dei backup non è disponibile al momento. Puoi comunque avviare un backup o un ripristino.',
  'home.overview.latest': 'Ultima immagine elencata',
  'home.overview.destinations': 'Destinazioni',
  'home.overview.destinationsHint': 'In base al controllo attuale delle destinazioni.',
  'home.overview.none.before': 'Nessun backup elencato. Inizia con ',
  'home.overview.none.after': ' qui sopra.',
  'home.modeNote.before': 'Ti servono pianificazioni, strumenti disco o altri controlli? Usa ',
  'home.modeNote.advanced': 'Vista avanzata',
  'home.modeNote.after': ' in fondo alla barra laterale.',

  // Logs
  'logs.title': 'Log',
  'logs.refresh': 'Aggiorna',
  'logs.back': 'Indietro',
  'logs.openFolder': 'Apri cartella',
  'logs.saveLog': 'Salva log',
  'logs.folder': 'Cartella dei log:',
  'logs.saved': 'Log salvato in {path}',
  'logs.error.save': 'Salvataggio del log non riuscito',
  'logs.error.folder': 'Apertura della cartella dei log non riuscita',
  'logs.error.list': 'Elenco dei log non riuscito',
  'logs.error.read': 'Lettura del log non riuscita',
  'logs.empty': 'Nessun file di log',
  'logs.loading': 'Caricamento…',
  'logs.selectFile': 'Seleziona un file di log',

  // Windows ADK prompt
  'adkPrompt.title': 'Windows ADK non trovato',
  'adkPrompt.body': 'OPBS usa Windows ADK per creare supporti di ripristino, e non è ancora installato su questo PC.',
  'adkPrompt.installing.body': 'Download e installazione di ADK (Strumenti di distribuzione + componente aggiuntivo WinPE). Conferma la richiesta UAC e attendi — vengono scaricati circa un gigabyte e può richiedere diversi minuti.',
  'adkPrompt.error.install': 'Installazione di ADK non riuscita.',
  'adkPrompt.install': 'Installa ora',
  'adkPrompt.dontShowAgain': 'Non mostrare più',
  'adkPrompt.later': 'Più tardi',
  'adkPrompt.installing': 'Installazione…',
  'adkPrompt.retry': 'Riprova',

  // Passphrase input
  'passphrase.aria': 'Passphrase',
  'passphrase.hide': 'Nascondi passphrase',
  'passphrase.show': 'Mostra passphrase',
  'passphrase.confirmPlaceholder': 'Reinserisci per confermare',
  'passphrase.confirmAria': 'Conferma passphrase',
  'passphrase.status.incomplete': 'Reinserisci la passphrase per confermare.',
  'passphrase.status.match': 'Le passphrase corrispondono.',
  'passphrase.status.mismatch': 'Le passphrase non corrispondono.',

  // Splash screen
  'splash.status': 'Caricamento dei dischi e dei dati di backup…',

  // Toast host
  'toast.checking.title': 'Controllo aggiornamenti…',
  'toast.checking.body': 'Connessione alle release di GitHub.',
  'toast.available.title': 'Aggiornamento v{version} disponibile',
  'toast.available.body': 'Download in background — puoi continuare a lavorare.',
  'toast.upToDate.title': 'Sei aggiornato',
  'toast.upToDate.body': 'OPBS v{version} è l’ultima versione.',
  'toast.downloaded.title': 'Aggiornamento pronto per l’installazione',
  'toast.downloaded.body': 'OPBS v{version} è stato scaricato. Riavvia per applicarlo o clicca qui per installarlo subito.',
  'toast.error.title': 'Controllo aggiornamenti non riuscito',
  'toast.error.body': 'Errore sconosciuto',

  // Settings
  'settings.title': 'Impostazioni',
  'settings.appearance': 'Aspetto',
  'settings.theme.system': 'Come Windows',
  'settings.theme.light': 'Chiaro',
  'settings.theme.dark': 'Scuro',
  'settings.interfaceView': 'Vista dell’interfaccia',
  'settings.interfaceView.help':
    'Avanzata è la vista completa attuale. Standard mostra una pagina iniziale e una barra laterale più brevi. Scegli una vista, poi usa Salva impostazioni per applicarla.',
  'settings.interfaceView.advanced': 'Avanzata',
  'settings.interfaceView.standard': 'Standard',
  'settings.language': 'Lingua',
  'settings.language.system': 'Predefinita di sistema',
  'settings.language.english': 'Inglese',
  'settings.language.german': 'Tedesco',
  'settings.language.spanish': 'Spagnolo',
  'settings.language.chineseSimplified': 'Cinese (semplificato)',
  'settings.language.french': 'Francese',
  'settings.language.portuguese': 'Portoghese (Brasile)',
  'settings.language.japanese': 'Giapponese',
  'settings.language.polish': 'Polacco',
  'settings.language.irish': 'Irlandese',
  'settings.language.russian': 'Russo',
  'settings.language.italian': 'Italiano',
  'settings.language.help':
    'Le lingue aggiuntive compaiono qui quando sono disponibili traduzioni. Ciò che non è tradotto viene mostrato in inglese.',

  'settings.common.browse': 'Sfoglia',
  'settings.common.when': 'Quando eseguire:',
  'settings.common.backupDirectory': 'Cartella dei backup:',
  'settings.common.selectFolder': 'Seleziona una cartella...',
  'settings.common.testing': 'Test in corso…',
  'settings.common.testConnection': 'Testa connessione',
  'settings.common.connectionFailed': 'Connessione non riuscita: {error}',
  'settings.common.connectionFailedBare': 'Connessione non riuscita',
  'settings.common.host': 'Host:',
  'settings.common.hostPlaceholder': 'backup.example.com',
  'settings.common.port': 'Porta:',
  'settings.common.username': 'Nome utente:',
  'settings.common.password': 'Password:',
  'settings.common.remotePath': 'Percorso remoto predefinito:',
  'settings.common.remotePathPlaceholder': 'opbs',
  'settings.common.newestImage': 'Immagine più recente',
  'settings.common.allImages': 'Tutte le immagini',
  'settings.common.unknown': 'sconosciuto',
  'settings.common.notifyDrillFailure': 'Notifica quando una simulazione non riesce',
  'settings.common.imagePassphrase': 'Passphrase dell’immagine (lascia vuoto se le immagini non sono cifrate):',

  'settings.backupDefaults.title': 'Valori predefiniti dei backup',
  'settings.backupDefaults.compression': 'Livello di compressione predefinito:',
  'settings.backupDefaults.compression.none': 'Nessuna',
  'settings.backupDefaults.compression.fast': 'Veloce',
  'settings.backupDefaults.compression.balanced': 'Bilanciata',
  'settings.backupDefaults.compression.best': 'Migliore',
  'settings.backupDefaults.compression.maximum': 'Massima',
  'settings.backupDefaults.jobPriority': 'Priorità dei processi disco:',
  'settings.backupDefaults.jobPriority.normal': 'Normale — priorità predefinita',
  'settings.backupDefaults.jobPriority.belowNormal': 'Sotto la normale — mantiene il PC reattivo',
  'settings.backupDefaults.jobPriority.idle': 'Inattiva — usa solo la CPU libera',
  'settings.backupDefaults.jobPriority.help':
    'Riduce la priorità CPU dei processi di backup, ripristino, clonazione e test del disco durante l’esecuzione. Possono richiedere più tempo se altre applicazioni sono occupate; non cambia i dati scritti o salvati.',
  'settings.backupDefaults.verify': 'Abilita la verifica per impostazione predefinita',
  'settings.backupDefaults.location': 'Posizione di backup predefinita:',

  'settings.logging.title': 'Registrazione log',
  'settings.logging.level': 'Livello del log:',
  'settings.logging.debug': 'Debug',
  'settings.logging.info': 'Informazioni',
  'settings.logging.warn': 'Avviso',
  'settings.logging.error': 'Errore',

  'settings.retention.title': 'Conservazione',
  'settings.retention.autoCleanup': 'Abilita la pulizia automatica dei backup vecchi',
  'settings.retention.keepDays': 'Conserva i backup per (giorni):',
  'settings.retention.keepFull': 'Catene complete da conservare:',
  'settings.retention.keepDeltas': 'Delta finali per catena:',

  'settings.compaction.title': 'Compattazione delle catene',
  'settings.compaction.afterBackup': 'Compatta automaticamente dopo il backup (delta, 0 = disattivato):',
  'settings.compaction.help':
    'Quando un backup pianificato lascia una catena con almeno questo numero di delta, viene appiattita in un’unica immagine verificata prima dell’esecuzione della conservazione. I vecchi membri della catena vengono rimossi dopo che la nuova immagine è al suo posto. 0 disattiva la compattazione automatica.',

  'settings.elevation.title': 'Elevazione per i backup',
  'settings.elevation.help':
    'I backup richiedono accesso raw al disco e VSS, che richiedono l’elevazione. Registra una volta l’attività Helper di OPBS: dopo, i backup e i backup pianificati vengono eseguiti con elevazione, senza richiesta UAC.',
  'settings.elevation.registered': 'L’attività Helper di OPBS è registrata. I backup vengono eseguiti senza richieste UAC.',
  'settings.elevation.notRegistered':
    'Non registrata — ogni backup mostra una richiesta UAC. I backup pianificati alle 2 di notte falliranno se nessuno è al computer.',
  'settings.elevation.registering': 'Registrazione...',
  'settings.elevation.register': 'Registra attività Helper (UAC una sola volta)',
  'settings.elevation.registrationFailed': 'Registrazione non riuscita',

  'settings.verification.title': 'Verifica pianificata',
  'settings.verification.help':
    'Verifica le immagini secondo una pianificazione mentre l’applicazione è aperta (nessuna elevazione necessaria). Per verifiche o backup senza interfaccia sempre attivi, registra invece un’attività di Utilità di pianificazione di Windows dalla CLI.',
  'settings.verification.enable': 'Abilita la verifica pianificata',
  'settings.verification.images': 'Immagini da controllare:',
  'settings.verification.notifyFailure': 'Notifica in caso di verifica non riuscita',

  'settings.drill.title': 'Simulazioni di ripristino pianificate',
  'settings.drill.helpBefore':
    'Ripristina periodicamente il backup non cifrato più recente di una cartella su un disco di prova, lo rilegge dal disco e convalida i filesystem. Questo dimostra end-to-end che “i ripristini funzionano” — il ripristino è la parte che si scopre nel momento peggiore. ',
  'settings.drill.helpStrong': 'Distruttivo:',
  'settings.drill.helpAfter':
    ' il disco di destinazione viene sovrascritto, quindi dedica un disco di prova di cui puoi permetterti la perdita.',
  'settings.drill.enable': 'Abilita le simulazioni di ripristino pianificate',
  'settings.drill.directoryPlaceholder':
    'Seleziona la cartella con l’immagine da testare...',
  'settings.drill.passphrasePlaceholder':
    'Consente di testare immagini cifrate',
  'settings.drill.passphraseAria': 'Passphrase dell’immagine per le simulazioni pianificate',
  'settings.drill.target': 'Disco di destinazione (di prova) — verrà sovrascritto:',
  'settings.drill.diskOption': 'Disco {index} — {model}（{size}）',
  'settings.drill.verifyBeforeWrite': 'Verifica la catena prima di scrivere',

  'settings.migrateDrill.title': 'Simulazioni di migrazione pianificate',
  'settings.migrateDrill.helpBefore':
    'Costruisce periodicamente un piano di migrazione di prova (',
  'settings.migrateDrill.helpMid':
    ' — la stessa cosa che esegue la procedura guidata di migrazione) sull’immagine di backup più recente di una cartella, per il profilo indicato sotto. ',
  'settings.migrateDrill.helpStrong': 'Sola lettura:',
  'settings.migrateDrill.helpAfter':
    ' non viene mai scritto nulla — la simulazione dimostra solo che l’immagine produce ancora un piano completo e senza rifiuti, finché è un backup da cui potresti migrare.',
  'settings.migrateDrill.enable': 'Abilita le simulazioni di migrazione pianificate',
  'settings.migrateDrill.profile': 'Profilo per il piano:',
  'settings.migrateDrill.profilePlaceholder':
    'es. rober (un utente in Users/ nell’immagine)',
  'settings.migrateDrill.passphrasePlaceholder':
    'Consente di pianificare su immagini cifrate',
  'settings.migrateDrill.passphraseAria':
    'Passphrase dell’immagine per le simulazioni di migrazione',
  'settings.migrateDrill.lastPassed': 'Ultima simulazione: SUPERATA — {at}',
  'settings.migrateDrill.lastFailed': 'Ultima simulazione: NON SUPERATA — {at}',
  'settings.migrateDrill.none': 'Nessuna simulazione di migrazione registrata.',
  'settings.migrateDrill.plannedFiles': ' — {count} file pianificati',
  'settings.migrateDrill.error': ' — {error}',

  'settings.scrub.title': 'Controllo dati pianificato',
  'settings.scrub.helpBefore':
    'Autoriparazione contro il degrado dei bit: rilegge ogni blocco di ogni immagine secondo una pianificazione e ricostruisce i blocchi corrotti dal file di parità XOR (',
  'settings.scrub.helpAfter':
    ') scritto automaticamente dopo ogni backup. Un blocco viene riparato — non solo segnalato — quando esiste la parità.',
  'settings.scrub.enable': 'Abilita il controllo dati pianificato',
  'settings.scrub.folderPlaceholder':
    'Seleziona la cartella con le immagini da controllare...',
  'settings.scrub.scope': 'Ambito:',
  'settings.scrub.scopeAll': 'Tutte le immagini',
  'settings.scrub.scopeNewest': 'Solo l’immagine più recente',
  'settings.scrub.repair':
    'Ripara i blocchi corrotti dalla parità quando disponibile',
  'settings.scrub.notifyFailure':
    'Notifica quando il controllo segnala ancora errori',

  'settings.imageProtection.title': 'Protezione delle immagini',
  'settings.imageProtection.helpBefore':
    'Monitoraggio opzionale di un repository OPBS (non una semplice cartella di backup). Una sentinella rapida e in sola lettura controlla il journal firmato e i metadati dei file all’avvio e a intervalli; una verifica completa pianificata ',
  'settings.imageProtection.helpAfter':
    ' legge le immagini e calcola i loro hash. Qui non viene riparato, sbloccato, eliminato né cancellato nulla.',
  'settings.imageProtection.enable': 'Abilita la protezione delle immagini',
  'settings.imageProtection.repoDir': 'Cartella del repository:',
  'settings.imageProtection.repoPlaceholder':
    'Seleziona il repository OPBS da monitorare...',
  'settings.imageProtection.interval':
    'Intervallo del controllo rapido (minuti, 5–1440):',
  'settings.imageProtection.cron': 'Cron della verifica completa:',
  'settings.imageProtection.cronPlaceholder': '0 3 * * * (ogni giorno alle 03:00)',
  'settings.imageProtection.passphrase':
    'Passphrase del repository (solo per repository con chiave-passphrase):',
  'settings.imageProtection.passphraseAria':
    'Passphrase del repository di protezione delle immagini',
  'settings.imageProtection.notifyFailure':
    'Avvisami se un controllo non riesce (usa le impostazioni di notifica)',
  'settings.imageProtection.checking': 'Controllo…',
  'settings.imageProtection.checkNow': 'Controlla ora (rapido)',
  'settings.imageProtection.checkOk':
    'Ultimo controllo OK — {files} file controllati, sequenza journal {seq}.',
  'settings.imageProtection.checkOkBaseline':
    'Ultimo controllo OK — {files} file controllati, sequenza journal {seq} (linea di base aggiornata).',
  'settings.imageProtection.checkFailed':
    'Ultimo controllo NON RIUSCITO — {count} problemi.',
  'settings.imageProtection.problem': '[{kind}] {detail}',

  'settings.s3.title': 'Cloud (S3)',
  'settings.s3.helpBefore': 'Credenziali per eseguire backup verso destinazioni ',
  'settings.s3.helpMid':
    '. L’URI di destinazione nella procedura guidata di backup determina comunque il bucket e il prefisso scritti; il profilo qui fornisce le chiavi di accesso, la regione e l’endpoint. Qualsiasi variabile d’ambiente ',
  'settings.s3.helpAfter': ' ha la precedenza quando impostata.',
  'settings.s3.region': 'Regione:',
  'settings.s3.regionPlaceholder': 'us-east-1',
  'settings.s3.endpoint': 'Endpoint (opzionale, personalizzato/compatibile S3):',
  'settings.s3.endpointPlaceholder': 'https://minio.local',
  'settings.s3.bucket': 'Bucket predefinito:',
  'settings.s3.bucketPlaceholder': 'my-backups',
  'settings.s3.prefix': 'Prefisso predefinito:',
  'settings.s3.prefixPlaceholder': 'opbs/',
  'settings.s3.accessKey': 'ID chiave di accesso:',
  'settings.s3.accessKeyAria': 'ID chiave di accesso S3',
  'settings.s3.secretKey': 'Chiave di accesso segreta:',
  'settings.s3.secretKeyAria': 'Chiave di accesso segreta S3',
  'settings.s3.forcePathStyle':
    'Forza richieste in stile path (MinIO e la maggior parte degli endpoint compatibili S3)',
  'settings.s3.objectLock': 'Modalità Object Lock (WORM):',
  'settings.s3.objectLockOff': 'Disattivata',
  'settings.s3.objectLockGovernance':
    'GOVERNANCE (aggirabile dagli amministratori)',
  'settings.s3.objectLockCompliance':
    'COMPLIANCE (non può essere accorciata)',
  'settings.s3.retention': 'Durata del blocco (giorni):',
  'settings.s3.hintBefore': 'Se impostata, ogni oggetto caricato in una destinazione ',
  'settings.s3.hintMid':
    ' (immagini, file ausiliari, caricamenti manuali di catene) porta le intestazioni di conservazione S3 Object Lock e diventa non cancellabile e non modificabile in S3 per il periodo di conservazione — ',
  'settings.s3.hintStrong': 'vero WORM',
  'settings.s3.hintAfter':
    ', anche contro un amministratore locale. Il bucket deve avere Object Lock abilitato (con o senza conservazione predefinita); altrimenti il caricamento fallisce con un errore S3.',
  'settings.cloud.connectedKeys':
    'Connesso — {count} chiavi elencate nella posizione predefinita.',
  'settings.cloud.connectedFiles':
    'Connesso — {count} file elencati nella posizione predefinita.',

  'settings.sftp.title': 'Cloud (SFTP)',
  'settings.sftp.helpBefore': 'Credenziali per eseguire backup verso destinazioni ',
  'settings.sftp.helpMid':
    '. L’URI di destinazione nella procedura guidata di backup determina comunque host e cartella; il profilo qui fornisce credenziali e un percorso di riserva. Qualsiasi variabile d’ambiente ',
  'settings.sftp.helpAfter':
    ' ha la precedenza quando impostata. La chiave privata può essere un percorso a un file PEM.',
  'settings.sftp.privateKey': 'Chiave privata (percorso del file PEM):',
  'settings.sftp.privateKeyPlaceholder': 'C:\\\\keys\\\\backup_ed25519',
  'settings.sftp.passwordAria': 'Password SFTP',

  'settings.ftp.title': 'Cloud (FTP/FTPS)',
  'settings.ftp.helpBefore': 'Credenziali per eseguire backup verso destinazioni ',
  'settings.ftp.helpMid1':
    '. L’URI di destinazione nella procedura guidata di backup determina comunque host e cartella; il profilo qui fornisce credenziali, un percorso di riserva e la modalità TLS. ',
  'settings.ftp.helpMid2':
    ' ha la precedenza sulle variabili d’ambiente quando impostato. Il semplice FTP trasmette credenziali e nomi dei file in chiaro — preferisci ',
  'settings.ftp.helpMid3': ' (',
  'settings.ftp.helpAfter':
    ') a meno che il server supporti solo protocolli obsoleti. Le immagini stesse restano comunque cifrate con AES-256-GCM.',
  'settings.ftp.security': 'Sicurezza della connessione:',
  'settings.ftp.helpStrong': 'TLS esplicito',
  'settings.ftp.secureExplicit': 'TLS esplicito (ftps://, consigliato)',
  'settings.ftp.secureImplicit': 'TLS implicito (porta 990)',
  'settings.ftp.securePlain': 'FTP semplice (non cifrato)',
  'settings.ftp.passwordAria': 'Password FTP',

  'settings.notifications.title': 'Notifiche',
  'settings.notifications.enable': 'Abilita le notifiche',
  'settings.notifications.failure': 'Notifica in caso di errore',
  'settings.notifications.success': 'Notifica in caso di successo',
  'settings.notifications.webhook': 'URL del webhook (facoltativo):',
  'settings.notifications.webhookPlaceholder': 'https://example.com/hook',
  'settings.notifications.email.enable': 'Invia notifiche via e-mail',
  'settings.notifications.email.help':
    'L’e-mail usa le stesse opzioni successo/errore delle notifiche desktop e del webhook.',
  'settings.notifications.email.host': 'Server SMTP:',
  'settings.notifications.email.port': 'Porta SMTP:',
  'settings.notifications.email.secure': 'Usa TLS implicito (di solito porta 465)',
  'settings.notifications.email.secureHint':
    'Lascia disattivato per STARTTLS (di solito porta 587). Attivalo se il tuo provider richiede una connessione TLS fin dall’inizio.',
  'settings.notifications.email.username': 'Nome utente SMTP (facoltativo):',
  'settings.notifications.email.password': 'Password SMTP:',
  'settings.notifications.email.from': 'Indirizzo mittente:',
  'settings.notifications.email.to': 'Indirizzo destinatario:',
  'settings.notifications.email.test': 'Invia e-mail di prova',
  'settings.notifications.email.testOk': 'E-mail di prova inviata. Controlla la casella di posta.',

  'settings.errorReporting.title': 'Segnalazione errori',
  'settings.errorReporting.help':
    'Partecipa volontariamente all’invio di rapporti anonimi su arresti anomali ed errori. I percorsi dei file locali vengono rimossi dagli stack trace prima che qualsiasi cosa lasci questo computer.',
  'settings.errorReporting.enable': 'Invia rapporti di errore anonimi',
  'settings.errorReporting.endpoint': 'URL dell’endpoint di segnalazione errori:',
  'settings.errorReporting.endpointPlaceholder':
    'https://your-server.example.com/report',
  'settings.errorReporting.hint':
    'I rapporti vengono raggruppati e inviati come JSON. Lascia vuoto per registrare gli errori solo in locale.',

  'settings.fileAssociations.title': 'Associazioni file',
  'settings.fileAssociations.help':
    'Registra OPBS come gestore Windows per le immagini di backup .opbs. Questo abilita il menu contestuale (sfoglia, monta, ripristina, verifica) e l’apertura con doppio clic. Le modifiche si applicano subito e persistono tra gli aggiornamenti.',
  'settings.fileAssociations.enable': 'Associa le immagini .opbs a OPBS',

  'settings.startup.title': 'Avvio',
  'settings.startup.adkPrompt': 'Mostra l’avviso di Windows ADK all’avvio',
  'settings.startup.adkHelp':
    'L’avviso di Windows ADK propone di installare l’ADK necessario per creare supporti di ripristino. Se esegui solo backup, sfogli e ripristini immagini, puoi disattivare l’avviso qui.',
  'settings.startup.checkUpdates': 'Controlla gli aggiornamenti all’avvio',
  'settings.startup.checkUpdatesHelp':
    'Se attivo, OPBS controlla silenziosamente nuove versioni all’avvio e ne scarica una in background per installarla all’uscita. Se disattivo, OPBS non contatta mai GitHub da solo — nessun controllo all’avvio e nessun avviso di errore se un firewall lo blocca. Il pulsante “Controlla aggiornamenti” funziona sempre. Ha effetto al prossimo avvio.',

  'settings.settingsBackup.title': 'Backup delle impostazioni',
  'settings.settingsBackup.help':
    'Esporta impostazioni e backup pianificati in un file JSON, oppure ripristinali da un’esportazione precedente.',
  'settings.settingsBackup.export': 'Esporta impostazioni',
  'settings.settingsBackup.import': 'Importa impostazioni',
  'settings.settingsBackup.exported': 'Esportato in {path}',
  'settings.settingsBackup.exportFailed': 'Esportazione non riuscita',
  'settings.settingsBackup.imported': 'Impostazioni importate.',
  'settings.settingsBackup.importFailed': 'Importazione non riuscita',

  'settings.save': 'Salva impostazioni'
};
