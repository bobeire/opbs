/**
 * Irish (Gaeilge) translation of the Electron main-process UI.
 *
 * Layered over the English base catalog: a missing key falls back to English.
 * Keep `{name}` placeholders exactly as they are in `catalog.ts`.
 *
 * This translation is a first pass and needs review by a fluent speaker.
 */
import type { MessageKey } from './catalog';

export const ga: Partial<Record<MessageKey, string>> = {
  'main.menu.file': 'Comhad',
  'main.menu.newBackup': 'Cúltaca nua',
  'main.menu.restore': 'Athchóirigh',
  'main.menu.browseFiles': 'Brabhsáil comhaid',
  'main.menu.help': 'Cabhair',
  'main.menu.about': 'Maidir le OPBS',
  'main.menu.website': 'Suíomh gréasáin',
  'main.menu.checkForUpdates': 'Seiceáil nuashonruithe',

  'main.quit.keepOpen': 'Coinnigh OPBS oscailte',
  'main.quit.quitAnyway': 'Scoir mar sin féin',
  'main.quit.title': 'Oibríocht ar siúl',
  'main.quit.message': 'Tá oibríocht fós ar siúl.',
  'main.quit.detail':
    'Dá ndúnfaí OPBS anois, d’fhéadfadh an oibríocht stopadh. Coinnigh an fhuinneog oscailte go dtí go mbeidh sí críochnaithe, nó scoir mar sin féin.',

  'main.about.windowTitle': 'Maidir le OPBS',
  'main.about.version': 'Leagan {version}',
  'main.about.description':
    'Uirlis íomháú diosca agus cúltaca atá comhoiriúnach le Macrium&nbsp;Reflect, le cúltacaí sceidealta, stóráil néil agus brabhsáil íomhánna inléite amháin.',
  'main.about.copyright': '© {year} RHITCS',

  'main.dialog.exportSettings': 'Easpórtáil socruithe OPBS',
  'main.dialog.importSettings': 'Iompórtáil socruithe OPBS',
  'main.dialog.saveLog': 'Sábháil loga OPBS',

  'main.notify.warningSuffix': ' le {count} rabhadh',
  'main.notify.moreSuffix': ' (+{count} eile)',
  'main.notify.unknownError': 'Earráid anaithnid',

  'main.notify.backup.titleSuccess': 'Cúltaca OPBS críochnaithe',
  'main.notify.backup.titleFailure': 'Theip ar chúltaca OPBS',
  'main.notify.backup.bodySuccess': 'Cúltaca críochnaithe{warnings} — scríobhadh {bytes}.',

  'main.notify.restore.titleSuccess': 'Athchóiriú OPBS críochnaithe',
  'main.notify.restore.titleFailure': 'Theip ar athchóiriú OPBS',
  'main.notify.restore.bodySuccess':
    'Athchóiriú críochnaithe{warnings} — {targets} sprioc, scríobhadh {bytes}.',

  'main.dialog.saveVmDisk': 'Sábháil diosca VM',
  'main.dialog.vmDiskFilter': 'Diosca fíorúil (VHDX/VHD)',
  'main.notify.vmDisk.titleSuccess': 'Diosca VM OPBS réidh',
  'main.notify.vmDisk.titleFailure': 'Theip ar thiontú diosca VM OPBS',
  'main.notify.vmDisk.bodySuccess': 'Diosca VM réidh{warnings} - scríobhadh {bytes} chuig {path}.',

  'main.notify.clone.titleSuccess': 'Clónáil OPBS críochnaithe',
  'main.notify.clone.titleFailure': 'Theip ar chlónáil OPBS',
  'main.notify.clone.bodySuccess': 'Clónáil críochnaithe{warnings} — {targets} sprioc, cóipeáladh {bytes}.',

  'main.notify.fileBackup.titleSuccess': 'Cúltaca comhad OPBS críochnaithe',
  'main.notify.fileBackup.titleSuccessDryRun': 'Críochnaíodh triail chúltaca comhad OPBS',
  'main.notify.fileBackup.titleFailure': 'Theip ar chúltaca comhad OPBS',
  'main.notify.fileBackup.bodySuccess':
    'Cúltaca comhad{dryRun} críochnaithe{warnings} — léadh {bytes}, {files} comhad.',
  'main.notify.fileBackup.dryRunSuffix': ' (triail)',
  'main.notify.fileBackup.failureFallback': 'Níor críochnaíodh an cúltaca comhad',

  'main.notify.fileRestore.titleSuccess': 'Athchóiriú comhad OPBS críochnaithe',
  'main.notify.fileRestore.titleFailure': 'Theip ar athchóiriú comhad OPBS',
  'main.notify.fileRestore.bodySuccess':
    'Athchóiriú comhad críochnaithe{warnings} — athchóiríodh {count} comhad go {target}.',

  'main.notify.scheduled.titleSuccess': 'OPBS críochnaithe',
  'main.notify.scheduled.titleFailure': 'Theip ar OPBS',
  'main.notify.scheduled.bodySuccess': 'Chríochnaigh {name} ag scríobh {mb} MB go {dir}',
  'main.notify.scheduled.bodyFailure': 'Theip ar {name}: {error}',
  'main.notify.scheduled.retryingTitle': 'Ag atriail an chúltaca sceidealta OPBS',
  'main.notify.scheduled.retryingBody':
    'Theip ar {name} agus atriailfear é ({attempt}/{max}) i gceann {minutes} nóim: {message}',

  'main.notify.verify.title': 'THEIP AR FHÍORÚ OPBS',
  'main.notify.verify.body':
    'Theip ar fhíorú {count} íomhá i {dir}. B’fhéidir nach féidir athchóiriú.',

  'main.notify.scrub.title': 'THEIP AR SHEICEÁIL SONRAÍ OPBS',
  'main.notify.scrub.body':
    'Theip ar sheiceáil sonraí {count} íomhá i {dir} fós tar éis {repaired} deisiú comhionannais. B’fhéidir nach féidir athchóiriú.',

  'main.notify.migrateDrill.title': 'THEIP AR THRIAL MIGREÁLA OPBS',
  'main.notify.migrateDrill.body': 'Theip ar an triail phlean migreála do {name}: {error}',

  'main.notify.imageProtection.title': 'THEIP AR CHOSAINT ÍOMHÁ',
  'main.notify.imageVerify.title': 'THEIP AR FHÍORÚ ÍOMHÁ',

  'main.notify.headlessVerify.title': 'Fíorú OPBS',
  'main.notify.headlessVerify.ok': 'Fíoraithe: {blocks} bloc seiceáilte go maith.',
  'main.notify.headlessVerify.failedDetailed': 'Theip ar an bhfíorú: {error}.',
  'main.notify.headlessVerify.failed': 'Theip ar an bhfíorú: {error}',
  'main.notify.headlessVerify.noFrameData': 'níl aon sonraí fráma san íomhá',
  'main.notify.headlessVerify.encrypted':
    'Tá an íomhá seo criptithe. Oscail í in OPBS chun í a fhíorú le frása faire.',
  'main.notify.headlessVerify.unreadable': 'Níorbh fhéidir an íomhá a léamh: {error}',

  'main.notify.drill.fsValidationFailed': 'theip ar bhailíochtú an chórais chomhad',
  'main.notify.drill.restoreFailed': 'theip ar an athchóiriú',

  'main.shell.fileType': '{product} Íomhá Diosca',
  'main.shell.openVerb': 'Brabhsáil le OPBS',
  'main.shell.browseVerb': 'Brabhsáil comhaid le OPBS',
  'main.shell.mountVerb': 'Feistigh le OPBS',
  'main.shell.restoreVerb': 'Athchóirigh le OPBS',
  'main.shell.verifyVerb': 'Fíoraigh le OPBS',
  'main.shell.unmountDriveVerb': 'Dífheistigh tiomántán íomhá OPBS',

  'main.driveMenu.title': 'OPBS',
  'main.driveMenu.notMounted': 'Níl aon íomhá OPBS feistithe ar thiomántán {drive}.'
};
