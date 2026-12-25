/**
 * Italian translation of the Electron main-process UI.
 *
 * Layered over the English base catalog: a missing key falls back to English.
 * Keep `{name}` placeholders exactly as they are in `catalog.ts`.
 */
import type { MessageKey } from './catalog';

export const it: Partial<Record<MessageKey, string>> = {
  'main.menu.file': 'File',
  'main.menu.newBackup': 'Nuovo backup',
  'main.menu.restore': 'Ripristina',
  'main.menu.browseFiles': 'Sfoglia file',
  'main.menu.help': 'Guida',
  'main.menu.about': 'Informazioni su OPBS',
  'main.menu.website': 'Sito web',
  'main.menu.checkForUpdates': 'Controlla aggiornamenti',

  'main.quit.keepOpen': 'Mantieni OPBS aperto',
  'main.quit.quitAnyway': 'Esci comunque',
  'main.quit.title': 'Operazione in corso',
  'main.quit.message': 'Un’operazione è ancora in corso.',
  'main.quit.detail':
    'Chiudere OPBS ora potrebbe interromperla. Mantieni la finestra aperta fino al termine oppure esci comunque.',

  'main.about.windowTitle': 'Informazioni su OPBS',
  'main.about.version': 'Versione {version}',
  'main.about.description':
    'Strumento di imaging del disco e backup compatibile con Macrium&nbsp;Reflect, backup pianificati, archivio cloud e navigazione delle immagini in sola lettura.',
  'main.about.copyright': '© {year} RHITCS',

  'main.dialog.exportSettings': 'Esporta impostazioni OPBS',
  'main.dialog.importSettings': 'Importa impostazioni OPBS',
  'main.dialog.saveLog': 'Salva log OPBS',

  'main.notify.warningSuffix': ' con {count} avviso/i',
  'main.notify.moreSuffix': ' (+ altri {count})',
  'main.notify.unknownError': 'Errore sconosciuto',

  'main.notify.backup.titleSuccess': 'Backup OPBS completato',
  'main.notify.backup.titleFailure': 'Backup OPBS non riuscito',
  'main.notify.backup.bodySuccess': 'Backup completato{warnings} — {bytes} scritti.',

  'main.notify.restore.titleSuccess': 'Ripristino OPBS completato',
  'main.notify.restore.titleFailure': 'Ripristino OPBS non riuscito',
  'main.notify.restore.bodySuccess':
    'Ripristino completato{warnings} — {targets} destinazione/i, {bytes} scritti.',

  'main.dialog.saveVmDisk': 'Salva disco VM',
  'main.dialog.vmDiskFilter': 'Disco virtuale (VHDX/VHD)',
  'main.notify.vmDisk.titleSuccess': 'Disco VM OPBS pronto',
  'main.notify.vmDisk.titleFailure': 'Conversione del disco VM OPBS non riuscita',
  'main.notify.vmDisk.bodySuccess': 'Disco VM pronto{warnings} - {bytes} scritti in {path}.',

  'main.notify.clone.titleSuccess': 'Clonazione OPBS completata',
  'main.notify.clone.titleFailure': 'Clonazione OPBS non riuscita',
  'main.notify.clone.bodySuccess': 'Clonazione completata{warnings} — {targets} destinazione/i, {bytes} copiati.',

  'main.notify.fileBackup.titleSuccess': 'Backup file OPBS completato',
  'main.notify.fileBackup.titleSuccessDryRun': 'Simulazione backup file OPBS completata',
  'main.notify.fileBackup.titleFailure': 'Backup file OPBS non riuscito',
  'main.notify.fileBackup.bodySuccess':
    'Backup file{dryRun} completato{warnings} — {bytes} letti, {files} file.',
  'main.notify.fileBackup.dryRunSuffix': ' (simulazione)',
  'main.notify.fileBackup.failureFallback': 'Il backup file non è stato completato',

  'main.notify.fileRestore.titleSuccess': 'Ripristino file OPBS completato',
  'main.notify.fileRestore.titleFailure': 'Ripristino file OPBS non riuscito',
  'main.notify.fileRestore.bodySuccess':
    'Ripristino file completato{warnings} — {count} file ripristinati in {target}.',

  'main.notify.scheduled.titleSuccess': 'OPBS completato',
  'main.notify.scheduled.titleFailure': 'OPBS non riuscito',
  'main.notify.scheduled.bodySuccess': '{name} ha terminato di scrivere {mb} MB in {dir}',
  'main.notify.scheduled.bodyFailure': '{name} non riuscito: {error}',
  'main.notify.scheduled.retryingTitle': 'Nuovo tentativo del backup pianificato OPBS',
  'main.notify.scheduled.retryingBody':
    '{name} non riuscito, nuovo tentativo ({attempt}/{max}) tra {minutes} min: {message}',

  'main.notify.verify.title': 'VERIFICA OPBS NON RIUSCITA',
  'main.notify.verify.body':
    '{count} immagine/i non hanno superato la verifica in {dir}. Il ripristino potrebbe essere impossibile.',

  'main.notify.scrub.title': 'CONTROLLO DATI OPBS NON RIUSCITO',
  'main.notify.scrub.body':
    '{count} immagine/i continuano a non superare il controllo dati in {dir} dopo {repaired} riparazione/i di parità. Il ripristino potrebbe essere impossibile.',

  'main.notify.migrateDrill.title': 'SIMULAZIONE MIGRAZIONE OPBS NON RIUSCITA',
  'main.notify.migrateDrill.body': 'La simulazione del piano di migrazione per {name} non è riuscita: {error}',

  'main.notify.imageProtection.title': 'PROTEZIONE IMMAGINI OPBS NON RIUSCITA',
  'main.notify.imageVerify.title': 'VERIFICA IMMAGINI OPBS NON RIUSCITA',

  'main.notify.headlessVerify.title': 'Verifica OPBS',
  'main.notify.headlessVerify.ok': 'Verificato: {blocks} blocco/hi controllati correttamente.',
  'main.notify.headlessVerify.failedDetailed': 'Verifica non riuscita: {error}.',
  'main.notify.headlessVerify.failed': 'Verifica non riuscita: {error}',
  'main.notify.headlessVerify.noFrameData': 'nessun dato di frame nell’immagine',
  'main.notify.headlessVerify.encrypted':
    'Questa immagine è cifrata. Aprila in OPBS per verificarla con una passphrase.',
  'main.notify.headlessVerify.unreadable': 'Impossibile leggere l’immagine: {error}',

  'main.notify.drill.fsValidationFailed': 'convalida del filesystem non riuscita',
  'main.notify.drill.restoreFailed': 'ripristino non riuscito',

  'main.shell.fileType': '{product} Immagine disco',
  'main.shell.openVerb': 'Sfoglia con OPBS',
  'main.shell.browseVerb': 'Sfoglia i file con OPBS',
  'main.shell.mountVerb': 'Monta con OPBS',
  'main.shell.restoreVerb': 'Ripristina con OPBS',
  'main.shell.verifyVerb': 'Verifica con OPBS',
  'main.shell.unmountDriveVerb': 'Smonta l’unità immagine OPBS',

  'main.driveMenu.title': 'OPBS',
  'main.driveMenu.notMounted': 'Nessuna immagine OPBS montata sull’unità {drive}.'
};
