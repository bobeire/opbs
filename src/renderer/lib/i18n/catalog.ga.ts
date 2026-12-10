/**
 * Irish (Gaeilge) translation of the renderer UI.
 *
 * Layered over the English base catalog: every key missing here falls back to
 * English, so this file can grow area by area without ever blanking a label.
 * Keep `{name}` placeholders exactly as they are in `catalog.ts`.
 *
 * This translation is a first pass and needs review by a fluent speaker.
 */
import type { PartialMessageCatalog } from './catalog';

export const ga: PartialMessageCatalog = {
  // App shell
  'app.tagline': 'Open Pickle Backup System',
  'app.loadingPage': 'Á lódáil…',
  'app.footer.advancedView': 'Amharc chun cinn',
  'app.footer.checkForUpdates': 'Seiceáil nuashonruithe',
  'app.recovery.interrupted.title': 'Cuireadh isteach ar athchóiriú',
  'app.recovery.interrupted.targetDisk': 'diosca {index}',
  'app.recovery.interrupted.targetFallback': 'an sprioc sin',
  'app.recovery.interrupted.body':
    'Tosaíodh athchóiriú {image} ar {target}, ach níor críochnaíodh é. B’fhéidir go bhfuil an sprioc sin scríofa go páirteach agus nach dtosóidh Windows. Níor athraíodh aon rud anois — rith an t-athchóiriú arís ón leathanach Athchóirigh nuair a bheidh tú réidh.',
  'app.recovery.interrupted.started': 'Tosaíodh {time}',
  'app.recovery.earlier.titlePrefix': 'Roimhe seo: athchóiriú ón timpeallacht aisghabhála ',
  'app.recovery.earlier.finished': 'críochnaithe',
  'app.recovery.earlier.finishedOneWarning': 'críochnaithe le 1 rabhadh',
  'app.recovery.earlier.finishedWarnings': 'críochnaithe le {count} rabhadh',
  'app.recovery.earlier.failedTitle': 'Roimhe seo: theip ar an athchóiriú ón timpeallacht aisghabhála',
  'app.recovery.history.when': 'Rinneadh an t-athchóiriú seo {when} — roimh an seisiún seo. ',
  'app.recovery.history.generic':
    'Tuairisc ó athchóiriú níos luaithe is ea é seo, ní ó rud a ritheadh anois díreach. ',
  'app.recovery.logNote': ' Loga iomlán: {path}.',
  'app.recovery.earlier.reportedMessages':
    'Seo iad na teachtaireachtaí a thuairiscigh an timpeallacht aisghabhála:',
  'app.recovery.earlier.completed': 'Críochnaíodh go rathúil é.',
  'app.recovery.earlier.didNotComplete': 'Níor críochnaíodh é',
  'app.recovery.earlier.exitCode': ' (cód scoir {code})',
  'app.recovery.earlier.errorSuffix': ' {error}',
  'app.recovery.earlier.failureTail':
    ' Bain triail eile as an athchóiriú, nó rith é ón meán aisghabhála.',

  // Navigation
  'nav.home': 'Baile',
  'nav.dashboard': 'Painéal',
  'nav.newBackup': 'Cúltaca nua',
  'nav.filesAndFolders': 'Comhaid agus fillteáin',
  'nav.fileBackups': 'Cúltacaí comhad',
  'nav.restore': 'Athchóirigh',
  'nav.migrate': 'Aistrigh',
  'nav.partitionCopy': 'Cóipeáil deighleoga',
  'nav.diskTools': 'Uirlisí diosca',
  'nav.repositories': 'Stórtha',
  'nav.schedules': 'Sceidil',
  'nav.configBuilder': 'Tógálaí cumraíochta',
  'nav.browseFiles': 'Brabhsáil comhaid',
  'nav.recoveryMedia': 'Meán aisghabhála',
  'nav.volumeShadowCopy': 'Cóipeanna scátha toirte',
  'nav.network': 'Líonra',
  'nav.logs': 'Logaí',
  'nav.settings': 'Socruithe',
  'nav.running': 'Á rith',

  // Home
  'home.title': 'Baile',
  'home.intro': 'Tosaigh le cúltaca, athchóirigh comhaid ó íomhá, nó cruthaigh meán aisghabhála. Tá gach rud eile ar fáil fós san amharc chun cinn.',
  'home.dateUnavailable': 'dáta gan fáil',
  'home.destinations.none': 'Níl aon sprioc cúltaca liostaithe fós',
  'home.destinations.reachable': '{reachable} as {total} sprioc inrochtana',
  'home.card.backup.title': 'Déan cúltaca anois',
  'home.card.backup.body': 'Roghnaigh cad a ghabhfar agus cá dtaisctear an íomhá.',
  'home.card.files.title': 'Cúltaca comhad agus fillteán',
  'home.card.files.body': 'Coinnigh leaganacha dátaithe agus criptithe de na comhaid roghnaithe i stór.',
  'home.card.restore.title': 'Athchóirigh comhaid',
  'home.card.restore.body': 'Roghnaigh íomhá agus lean céimeanna an athchóirithe.',
  'home.card.browse.title': 'Brabhsáil íomhá',
  'home.card.browse.body': 'Féach istigh in íomhá nó feistigh í mar thiomántán.',
  'home.card.media.title': 'Meán aisghabhála',
  'home.card.media.body': 'Cruthaigh meán chun athchóiriú lasmuigh de Windows.',
  'home.overview.title': 'Forléargas na gcúltacaí',
  'home.overview.checking': 'Ag seiceáil liosta na gcúltacaí…',
  'home.overview.unavailable': 'Níl liosta na gcúltacaí ar fáil anois. Is féidir leat cúltaca nó athchóiriú a thosú fós.',
  'home.overview.latest': 'An íomhá is déanaí liostaithe',
  'home.overview.destinations': 'Spriocanna',
  'home.overview.destinationsHint': 'Bunaithe ar sheiceáil reatha na spriocanna.',
  'home.overview.none.before': 'Níl aon chúltaca liostaithe fós. Tosaigh le ',
  'home.overview.none.after': ' thuas.',
  'home.modeNote.before': 'Teastaíonn sceidil, uirlisí diosca nó rialuithe eile uait? Úsáid ',
  'home.modeNote.advanced': 'Amharc chun cinn',
  'home.modeNote.after': ' ag bun an tslí-bharra.',

  // Logs
  'logs.title': 'Logaí',
  'logs.refresh': 'Athnuaigh',
  'logs.back': 'Ar ais',
  'logs.openFolder': 'Oscail fillteán',
  'logs.saveLog': 'Sábháil loga',
  'logs.folder': 'Fillteán logaí:',
  'logs.saved': 'Sábháladh an loga go {path}',
  'logs.error.save': 'Theip ar shábháil an loga',
  'logs.error.folder': 'Theip ar oscailt fhillteán na logaí',
  'logs.error.list': 'Theip ar liostáil na logaí',
  'logs.error.read': 'Theip ar léamh an loga',
  'logs.empty': 'Níl aon chomhad loga fós',
  'logs.loading': 'Á lódáil…',
  'logs.selectFile': 'Roghnaigh comhad loga',

  // Windows ADK prompt
  'adkPrompt.title': 'Níor aimsíodh Windows ADK',
  'adkPrompt.body': 'Úsáideann OPBS an Windows ADK chun meán aisghabhála a chruthú, agus níl sé suiteáilte ar an ríomhaire seo fós.',
  'adkPrompt.installing.body': 'Ag íoslódáil agus ag suiteáil an ADK (Uirlisí Imlonnaithe + breiseán WinPE). Deimhnigh leid an UAC agus fan — íoslódáiltear timpeall gigibheart agus féadfaidh sé roinnt nóiméad a thógáil.',
  'adkPrompt.error.install': 'Theip ar shuiteáil an ADK.',
  'adkPrompt.install': 'Suiteáil anois',
  'adkPrompt.dontShowAgain': 'Ná taispeáin arís',
  'adkPrompt.later': 'Níos déanaí',
  'adkPrompt.installing': 'Á shuiteáil…',
  'adkPrompt.retry': 'Atriail',

  // Passphrase input
  'passphrase.aria': 'Frása faire',
  'passphrase.hide': 'Folaigh frása faire',
  'passphrase.show': 'Taispeáin frása faire',
  'passphrase.confirmPlaceholder': 'Athiontráil le deimhniú',
  'passphrase.confirmAria': 'Deimhnigh frása faire',
  'passphrase.status.incomplete': 'Athiontráil an frása faire le deimhniú.',
  'passphrase.status.match': 'Meaitseálann na frásaí faire.',
  'passphrase.status.mismatch': 'Ní mheaitseálann na frásaí faire.',

  // Splash screen
  'splash.status': 'Ag lódáil dioscaí agus sonraí cúltaca…',

  // Toast host
  'toast.checking.title': 'Ag seiceáil nuashonruithe…',
  'toast.checking.body': 'Ag teagmháil le heisiúintí GitHub.',
  'toast.available.title': 'Nuashonrú v{version} ar fáil',
  'toast.available.body': 'Á íoslódáil sa chúlra — is féidir leat leanúint den obair.',
  'toast.upToDate.title': 'Tá tú cothrom le dáta',
  'toast.upToDate.body': 'Is é OPBS v{version} an leagan is déanaí.',
  'toast.downloaded.title': 'Nuashonrú réidh le suiteáil',
  'toast.downloaded.body': 'Íoslódáladh OPBS v{version}. Atosaigh chun é a chur i bhfeidhm, nó cliceáil anseo chun suiteáil anois.',
  'toast.error.title': 'Theip ar sheiceáil na nuashonruithe',
  'toast.error.body': 'Earráid anaithnid'
};
