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
  'toast.error.body': 'Earráid anaithnid',

  // Settings
  'settings.title': 'Socruithe',
  'settings.appearance': 'Cuma',
  'settings.theme.system': 'Meaitseáil Windows',
  'settings.theme.light': 'Geal',
  'settings.theme.dark': 'Dorcha',
  'settings.interfaceView': 'Amharc an chomhéadain',
  'settings.interfaceView.help':
    'Is é “Chun cinn” an t-amharc iomlán reatha. Taispeánann “Caighdeánach” leathanach baile agus barra taobh níos giorra. Roghnaigh amharc, ansin úsáid Sábháil socruithe chun é a chur i bhfeidhm.',
  'settings.interfaceView.advanced': 'Chun cinn',
  'settings.interfaceView.standard': 'Caighdeánach',
  'settings.language': 'Teanga',
  'settings.language.system': 'Réamhshocrú an chórais',
  'settings.language.english': 'Béarla',
  'settings.language.german': 'Gearmáinis',
  'settings.language.spanish': 'Spáinnis',
  'settings.language.chineseSimplified': 'Sínis (simplithe)',
  'settings.language.french': 'Fraincis',
  'settings.language.portuguese': 'Portaingéilis (An Bhrasaíl)',
  'settings.language.japanese': 'Seapáinis',
  'settings.language.polish': 'Polainnis',
  'settings.language.irish': 'Gaeilge',
  'settings.language.help':
    'Taispeántar teangacha breise anseo nuair a bhíonn aistriúcháin ar fáil. Taispeántar aon rud nach bhfuil aistrithe i mBéarla.',

  'settings.common.browse': 'Brabhsáil',
  'settings.common.when': 'Cathain a ritheann:',
  'settings.common.backupDirectory': 'Eolaire cúltaca:',
  'settings.common.selectFolder': 'Roghnaigh fillteán...',
  'settings.common.testing': 'Á thástáil…',
  'settings.common.testConnection': 'Tástáil nasc',
  'settings.common.connectionFailed': 'Theip ar an nasc: {error}',
  'settings.common.connectionFailedBare': 'Theip ar an nasc',
  'settings.common.host': 'Óstach:',
  'settings.common.hostPlaceholder': 'backup.example.com',
  'settings.common.port': 'Port:',
  'settings.common.username': 'Ainm úsáideora:',
  'settings.common.password': 'Pasfhocal:',
  'settings.common.remotePath': 'Conair chianréimse réamhshocraithe:',
  'settings.common.remotePathPlaceholder': 'opbs',
  'settings.common.newestImage': 'An íomhá is nuaí',
  'settings.common.allImages': 'Gach íomhá',
  'settings.common.unknown': 'anaithnid',
  'settings.common.notifyDrillFailure': 'Cuir in iúl nuair a theipeann ar thriail',
  'settings.common.imagePassphrase': 'Frása faire na híomhá (fág folamh mura bhfuil na híomhánna criptithe):',

  'settings.backupDefaults.title': 'Réamhshocruithe cúltaca',
  'settings.backupDefaults.compression': 'Leibhéal comhbhrúite réamhshocraithe:',
  'settings.backupDefaults.compression.none': 'Ceann ar bith',
  'settings.backupDefaults.compression.fast': 'Tapa',
  'settings.backupDefaults.compression.balanced': 'Cothrom',
  'settings.backupDefaults.compression.best': 'Is fearr',
  'settings.backupDefaults.compression.maximum': 'Uasmhéid',
  'settings.backupDefaults.jobPriority': 'Tosaíocht tasc diosca:',
  'settings.backupDefaults.jobPriority.normal': 'Gnáth — tosaíocht réamhshocraithe',
  'settings.backupDefaults.jobPriority.belowNormal': 'Faoi bhun gnáth — coinníonn an ríomhaire freagrúil',
  'settings.backupDefaults.jobPriority.idle': 'Díomhaoin — úsáid am CPU spártha amháin',
  'settings.backupDefaults.jobPriority.help':
    'Íslíonn sé tosaíocht CPU na dtasc cúltaca, athchóirithe, clónála agus trialach diosca agus iad ag rith. Féadfaidh siad níos mó ama a thógáil nuair atá feidhmchláir eile gnóthach; ní athraíonn sé na sonraí a scríobhtar ná a shábháiltear.',
  'settings.backupDefaults.verify': 'Cumasaigh fíorú de réir réamhshocraithe',
  'settings.backupDefaults.location': 'Suíomh cúltaca réamhshocraithe:',

  'settings.logging.title': 'Logáil',
  'settings.logging.level': 'Leibhéal logála:',
  'settings.logging.debug': 'Dífhabhtú',
  'settings.logging.info': 'Eolas',
  'settings.logging.warn': 'Rabhadh',
  'settings.logging.error': 'Earráid',

  'settings.retention.title': 'Coinneáil',
  'settings.retention.autoCleanup': 'Cumasaigh glanadh uathoibríoch seanchúltacaí',
  'settings.retention.keepDays': 'Coinnigh cúltacaí ar feadh (laethanta):',
  'settings.retention.keepFull': 'Slabhraí iomlána le coinneáil:',
  'settings.retention.keepDeltas': 'Deiltí deiridh in aghaidh an tslabhra:',

  'settings.compaction.title': 'Dlúthú slabhraí',
  'settings.compaction.afterBackup': 'Dlúthaigh go huathoibríoch tar éis cúltaca (deiltí, 0 = as):',
  'settings.compaction.help':
    'Nuair a fhágann cúltaca sceidealta slabhra le líon áirithe deiltí ar a laghad, déantar é a leathadh ina aon íomhá fhíoraithe amháin sula ritheann coinneáil. Baintear na seanbhaill den slabhra tar éis an íomhá nua a bheith ina háit. Cuireann 0 dlúthú uathoibríoch ar ceal.',

  'settings.elevation.title': 'Ardú céime do chúltacaí',
  'settings.elevation.help':
    'Teastaíonn rochtain amh diosca agus VSS ó chúltacaí, rud a éilíonn ardú céime. Cláraigh tasc Helper OPBS uair amháin: ansin ritheann cúltacaí agus cúltacaí sceidealta le hardú céime gan leid UAC.',
  'settings.elevation.registered': 'Tá tasc Helper OPBS cláraithe. Ritheann cúltacaí gan leideanna UAC.',
  'settings.elevation.notRegistered':
    'Gan clárú — spreagann gach cúltaca leid UAC. Teipfidh ar chúltacaí sceidealta ag 2 r.n. mura bhfuil duine ar bith ag an ríomhaire.',
  'settings.elevation.registering': 'Ag clárú...',
  'settings.elevation.register': 'Cláraigh tasc Helper (UAC uair amháin)',
  'settings.elevation.registrationFailed': 'Theip ar an gclárú',

  'settings.verification.title': 'Fíorú sceidealta',
  'settings.verification.help':
    'Fíoraíonn sé íomhánna de réir sceideal agus an feidhmchlár ar oscailt (ní gá ardú céime). Le haghaidh fíorú nó cúltaca gan chomhéadan a bhíonn ar siúl i gcónaí, cláraigh tasc de chuid Sceidealóir Tascanna Windows ón CLI ina ionad.',
  'settings.verification.enable': 'Cumasaigh fíorú sceidealta',
  'settings.verification.images': 'Íomhánna le seiceáil:',
  'settings.verification.notifyFailure': 'Cuir in iúl má theipeann ar an bhfíorú',

  'settings.drill.title': 'Triail athchóirithe sceidealta',
  'settings.drill.helpBefore':
    'Athchóiríonn sé go tréimhsiúil an chúltaca neamhchriptithe is nuaí i bhfillteán ar dhiosca trialach, léann sé ar ais ón diosca é agus bailíochtaíonn sé na córais chomhad. Cruthaíonn sé sin gur féidir “athchóirithe a dhéanamh” ó cheann go ceann — is é an t-athchóiriú an chuid a fhaigheann tú amach ag an am is measa. ',
  'settings.drill.helpStrong': 'Scriosach:',
  'settings.drill.helpAfter':
    ' scríobhtar thar an diosca sprice, mar sin tiomnaigh diosca trialach ar féidir leat a chailleadh.',
  'settings.drill.enable': 'Cumasaigh trialacha athchóirithe sceidealta',
  'settings.drill.directoryPlaceholder':
    'Roghnaigh an fillteán leis an íomhá le triail...',
  'settings.drill.passphrasePlaceholder':
    'Ligeann trialacha d’íomhánna criptithe a athchóiriú',
  'settings.drill.passphraseAria': 'Frása faire íomhá do thrialacha sceidealta',
  'settings.drill.target': 'Diosca sprice (trialach) — scríobhfar thairis:',
  'settings.drill.diskOption': 'Diosca {index} — {model}（{size}）',
  'settings.drill.verifyBeforeWrite': 'Fíoraigh an slabhra sula scríobhtar',

  'settings.migrateDrill.title': 'Triail aistrithe sceidealta',
  'settings.migrateDrill.helpBefore':
    'Cruthaíonn sé go tréimhsiúil plean aistrithe trialach (',
  'settings.migrateDrill.helpMid':
    ' — an rud céanna a ritheann draoióir an aistrithe) i gcoinne na híomhá cúltaca is nuaí i bhfillteán, don phróifíl a ainmníonn tú thíos. ',
  'settings.migrateDrill.helpStrong': 'Inléite amháin:',
  'settings.migrateDrill.helpAfter':
    ' ní scríobhtar aon rud riamh — ní chruthaíonn an triail ach go dtugann an íomhá plean iomlán gan diúltú fós, fad is cúltaca é ar féidir aistriú uaidh.',
  'settings.migrateDrill.enable': 'Cumasaigh trialacha aistrithe sceidealta',
  'settings.migrateDrill.profile': 'Próifíl don phlean:',
  'settings.migrateDrill.profilePlaceholder':
    'm.sh. rober (úsáideoir faoi Users/ san íomhá)',
  'settings.migrateDrill.passphrasePlaceholder':
    'Ligeann sé pleanáil ar íomhánna criptithe',
  'settings.migrateDrill.passphraseAria':
    'Frása faire íomhá do thrialacha aistrithe sceidealta',
  'settings.migrateDrill.lastPassed': 'An triail dheireanach: RATHÚIL — {at}',
  'settings.migrateDrill.lastFailed': 'An triail dheireanach: TEIPTHE — {at}',
  'settings.migrateDrill.none': 'Níl aon triail aistrithe taifeadta fós.',
  'settings.migrateDrill.plannedFiles': ' — {count} comhad beartaithe',
  'settings.migrateDrill.error': ' — {error}',

  'settings.scrub.title': 'Seiceáil sonraí sceidealta',
  'settings.scrub.helpBefore':
    'Féinleigheas i gcoinne lobhadh giotán: léann sé gach bloc de gach íomhá ar ais de réir sceideal agus atógann sé bloc ar bith atá truaillithe ón gcomhad comhionannais XOR (',
  'settings.scrub.helpAfter':
    ') a scríobhtar go huathoibríoch tar éis gach cúltaca. Deisítear bloc — ní hamháin go dtuairiscítear é — aon uair a bhíonn comhionannas ann.',
  'settings.scrub.enable': 'Cumasaigh seiceáil sonraí sceidealta',
  'settings.scrub.folderPlaceholder':
    'Roghnaigh an fillteán le híomhánna le seiceáil...',
  'settings.scrub.scope': 'Raon:',
  'settings.scrub.scopeAll': 'Gach íomhá',
  'settings.scrub.scopeNewest': 'An íomhá is nuaí amháin',
  'settings.scrub.repair':
    'Deisigh bloic thruaillithe ó chomhionannas nuair a bhíonn sé ar fáil',
  'settings.scrub.notifyFailure':
    'Cuir in iúl nuair a thuairiscíonn an tseiceáil teipeanna fós',

  'settings.imageProtection.title': 'Cosaint íomhá',
  'settings.imageProtection.helpBefore':
    'Monatóireacht roghnach ar stór OPBS (ní gnáthfhillteán cúltaca). Seiceálann faireachán tapa inléite amháin an dialann shínithe agus meiteashonraí comhad ag am tosaithe agus go tréimhsiúil; déanann fíorú iomlán sceidealta ',
  'settings.imageProtection.helpAfter':
    ' na híomhánna a léamh agus a hais a ríomh. Ní dheisítear, ní dhíghlasáiltear, ní ghlantar ná ní scriostar aon rud anseo.',
  'settings.imageProtection.enable': 'Cumasaigh cosaint íomhá',
  'settings.imageProtection.repoDir': 'Eolaire an stóir:',
  'settings.imageProtection.repoPlaceholder':
    'Roghnaigh an stór OPBS le monatóireacht...',
  'settings.imageProtection.interval':
    'Eatramh na tapaidh seiceála (nóiméid, 5–1440):',
  'settings.imageProtection.cron': 'Cron an fhíoraithe iomláin:',
  'settings.imageProtection.cronPlaceholder': '0 3 * * * (gach lá ag 03:00)',
  'settings.imageProtection.passphrase':
    'Frása faire an stóir (do stórtha le heochair frása faire amháin):',
  'settings.imageProtection.passphraseAria':
    'Frása faire stór cosanta íomhá',
  'settings.imageProtection.notifyFailure':
    'Cuir in iúl dom má theipeann ar sheiceáil (úsáideann sé na socruithe fógraí)',
  'settings.imageProtection.checking': 'Ag seiceáil…',
  'settings.imageProtection.checkNow': 'Seiceáil anois (tapa)',
  'settings.imageProtection.checkOk':
    'An tseiceáil dheireanach: OK — {files} comhad seiceáilte, seicheamh dialainne {seq}.',
  'settings.imageProtection.checkOkBaseline':
    'An tseiceáil dheireanach: OK — {files} comhad seiceáilte, seicheamh dialainne {seq} (bunlíne athnuaite).',
  'settings.imageProtection.checkFailed':
    'An tseiceáil dheireanach: TEIPTHE — {count} fadhb.',
  'settings.imageProtection.problem': '[{kind}] {detail}',

  'settings.s3.title': 'Néal (S3)',
  'settings.s3.helpBefore': 'Dintiúirí le haghaidh cúltaca go spriocanna ',
  'settings.s3.helpMid':
    '. Socraíonn URI na sprice sa draoióir cúltaca fós cé acu buicéad agus réimír a scríobhtar; soláthraíonn an phróifíl anseo na heochracha rochtana, an réigiún agus an críochphointe. Tá tosaíocht ag aon athróg timpeallachta ',
  'settings.s3.helpAfter': ' nuair a shocraítear í.',
  'settings.s3.region': 'Réigiún:',
  'settings.s3.regionPlaceholder': 'us-east-1',
  'settings.s3.endpoint': 'Críochphointe (roghnach, saincheaptha/comhoiriúnach le S3):',
  'settings.s3.endpointPlaceholder': 'https://minio.local',
  'settings.s3.bucket': 'Buicéad réamhshocraithe:',
  'settings.s3.bucketPlaceholder': 'my-backups',
  'settings.s3.prefix': 'Réimír réamhshocraithe:',
  'settings.s3.prefixPlaceholder': 'opbs/',
  'settings.s3.accessKey': 'Aitheantas eochrach rochtana:',
  'settings.s3.accessKeyAria': 'Aitheantas eochrach rochtana S3',
  'settings.s3.secretKey': 'Eochair rochtana rúnda:',
  'settings.s3.secretKeyAria': 'Eochair rochtana rúnda S3',
  'settings.s3.forcePathStyle':
    'Cuir iallach ar iarratais i stíl conaire (MinIO agus formhór na gcríochphointe atá comhoiriúnach le S3)',
  'settings.s3.objectLock': 'Mód Object Lock (WORM):',
  'settings.s3.objectLockOff': 'As',
  'settings.s3.objectLockGovernance':
    'GOVERNANCE (is féidir le riarthóirí é a sheachaint)',
  'settings.s3.objectLockCompliance':
    'COMPLIANCE (ní féidir é a ghiorrú)',
  'settings.s3.retention': 'Coinneáil glasála (laethanta):',
  'settings.s3.hintBefore': 'Nuair a bhíonn sé socraithe, bíonn ceanntásca coinneála S3 Object Lock ar gach réad a uaslódáiltear chuig sprioc ',
  'settings.s3.hintMid':
    ' (íomhánna, comhaid thaobh, uaslódálacha slabhraí de láimh) agus ní féidir é a scriosadh ná a mhionathrú in S3 le linn na tréimhse coinneála — ',
  'settings.s3.hintStrong': 'fíor-WORM',
  'settings.s3.hintAfter':
    ', fiú i gcoinne riarthóra áitiúil. Caithfidh Object Lock a bheith cumasaithe ar an mbuicéad (le coinneáil réamhshocraithe nó gan í); mura bhfuil, teipeann ar an uaslódáil le hearráid S3.',
  'settings.cloud.connectedKeys':
    'Ceangailte — {count} eochair liostaithe san áit réamhshocraithe.',
  'settings.cloud.connectedFiles':
    'Ceangailte — {count} comhad liostaithe san áit réamhshocraithe.',

  'settings.sftp.title': 'Néal (SFTP)',
  'settings.sftp.helpBefore': 'Dintiúirí le haghaidh cúltaca go spriocanna ',
  'settings.sftp.helpMid':
    '. Socraíonn URI na sprice sa draoióir cúltaca fós an t-óstach agus an fillteán; soláthraíonn an phróifíl anseo dintiúirí agus conair chúltaca. Tá tosaíocht ag aon athróg timpeallachta ',
  'settings.sftp.helpAfter':
    ' nuair a shocraítear í. Is féidir leis an eochair phríobháideach a bheith ina conair chuig comhad PEM.',
  'settings.sftp.privateKey': 'Eochair phríobháideach (conair comhaid PEM):',
  'settings.sftp.privateKeyPlaceholder': 'C:\\\\keys\\\\backup_ed25519',
  'settings.sftp.passwordAria': 'Pasfhocal SFTP',

  'settings.ftp.title': 'Néal (FTP/FTPS)',
  'settings.ftp.helpBefore': 'Dintiúirí le haghaidh cúltaca go spriocanna ',
  'settings.ftp.helpMid1':
    '. Socraíonn URI na sprice sa draoióir cúltaca fós an t-óstach agus an fillteán; soláthraíonn an phróifíl anseo dintiúirí, conair chúltaca agus an mód TLS. ',
  'settings.ftp.helpMid2':
    ' tá tosaíocht aige thar athróga timpeallachta nuair a shocraítear é. Seolann FTP lom dintiúirí agus ainmneacha comhad i dtéacs soiléir — b’fhearr ',
  'settings.ftp.helpMid3': ' (',
  'settings.ftp.helpAfter':
    ') mura n-oibríonn an freastalaí le prótacail nua-aimseartha. Fanann na híomhánna féin criptithe le AES-256-GCM gan beannacht air sin.',
  'settings.ftp.security': 'Slándáil naisc:',
  'settings.ftp.helpStrong': 'TLS follasach',
  'settings.ftp.secureExplicit': 'TLS follasach (ftps://, molta)',
  'settings.ftp.secureImplicit': 'TLS intuigthe (port 990)',
  'settings.ftp.securePlain': 'FTP lom (gan chriptiú)',
  'settings.ftp.passwordAria': 'Pasfhocal FTP',

  'settings.notifications.title': 'Fógraí',
  'settings.notifications.enable': 'Cumasaigh fógraí',
  'settings.notifications.failure': 'Cuir in iúl ar theip',
  'settings.notifications.success': 'Cuir in iúl ar rath',
  'settings.notifications.webhook': 'URL webhook (roghnach):',
  'settings.notifications.webhookPlaceholder': 'https://example.com/hook',
  'settings.notifications.email.enable': 'Seol fógraí trí ríomhphost',
  'settings.notifications.email.help':
    'Úsáideann ríomhphost na roghanna céanna ratha/theipe agus fógraí deisce agus an webhook.',
  'settings.notifications.email.host': 'Freastalaí SMTP:',
  'settings.notifications.email.port': 'Port SMTP:',
  'settings.notifications.email.secure': 'Úsáid TLS intuigthe (de ghnáth port 465)',
  'settings.notifications.email.secureHint':
    'Fág as é do STARTTLS (de ghnáth port 587). Cuir ar siúl é má éilíonn do sholáthraí nasc TLS ón tús.',
  'settings.notifications.email.username': 'Ainm úsáideora SMTP (roghnach):',
  'settings.notifications.email.password': 'Pasfhocal SMTP:',
  'settings.notifications.email.from': 'Seoladh seoltóra:',
  'settings.notifications.email.to': 'Seoladh faighteora:',
  'settings.notifications.email.test': 'Seol ríomhphost tástála',
  'settings.notifications.email.testOk': 'Seoladh ríomhphost tástála. Seiceáil an bhosca isteach.',

  'settings.errorReporting.title': 'Tuairiscí earráide',
  'settings.errorReporting.help':
    'Glac páirt go deonach chun tuairiscí earráide agus tuairteanna gan ainm a sheoladh. Baintear conairí comhad áitiúla de rianta cruachta sula bhfágann aon rud an ríomhaire seo.',
  'settings.errorReporting.enable': 'Seol tuairiscí earráide gan ainm',
  'settings.errorReporting.endpoint': 'URL críochphointe tuairiscí earráide:',
  'settings.errorReporting.endpointPlaceholder':
    'https://your-server.example.com/report',
  'settings.errorReporting.hint':
    'Cuirtear na tuairiscí le chéile agus seoltar mar JSON iad. Fág folamh chun earráidí a logáil go háitiúil amháin.',

  'settings.fileAssociations.title': 'Comhcheangail chomhad',
  'settings.fileAssociations.help':
    'Cláraigh OPBS mar láimhseálaí Windows d’íomhánna cúltaca .opbs. Cumasaíonn sé sin an roghchlár deas-cliceála (brabhsáil, feistigh, athchóirigh, fíoraigh) chomh maith le hoscailt le cliceáil dhúbailte. Cuirtear na hathruithe i bhfeidhm láithreach agus maireann siad trí nuashonruithe.',
  'settings.fileAssociations.enable': 'Comhcheangail íomhánna .opbs le OPBS',

  'settings.startup.title': 'Tosú',
  'settings.startup.adkPrompt': 'Taispeáin leid Windows ADK ag am tosaithe',
  'settings.startup.adkHelp':
    'Tairgeann leid Windows ADK an ADK atá de dhíth chun meán aisghabhála a chruthú a shuiteáil. Mura ndéanann tú ach cúltacaí, brabhsáil agus athchóiriú íomhánna, is féidir leat an leid a mhúchadh anseo.',
  'settings.startup.checkUpdates': 'Seiceáil nuashonruithe ag am tosaithe',
  'settings.startup.checkUpdatesHelp':
    'Nuair atá sé ar siúl, seiceálann OPBS go ciúin le haghaidh leaganacha nua agus íoslódálann sé ceann sa chúlra chun é a shuiteáil nuair a scoirfidh tú. Nuair atá sé as, ní théann OPBS i dteagmháil le GitHub as a stuaim riamh — gan seiceáil ag am tosaithe agus gan tosta earráide má chuireann balla dóiteáin bac air. Oibríonn an cnaipe “Seiceáil nuashonruithe” de láimh i gcónaí. Téann sé i bhfeidhm ag an gcéad tosú eile.',

  'settings.settingsBackup.title': 'Cúltaca na socruithe',
  'settings.settingsBackup.help':
    'Easpórtáil do chuid socruithe agus cúltacaí sceidealta chuig comhad JSON, nó athchóirigh ó iar-easpórtáil iad.',
  'settings.settingsBackup.export': 'Easpórtáil socruithe',
  'settings.settingsBackup.import': 'Iompórtáil socruithe',
  'settings.settingsBackup.exported': 'Easpórtáilte chuig {path}',
  'settings.settingsBackup.exportFailed': 'Theip ar an easpórtáil',
  'settings.settingsBackup.imported': 'Socruithe iompórtáilte.',
  'settings.settingsBackup.importFailed': 'Theip ar an iompórtáil',

  'settings.save': 'Sábháil socruithe'
};
