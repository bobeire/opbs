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
  'toast.error.body': 'Errore sconosciuto'
};
