/**
 * English source catalog and the fallback for every other language.
 *
 * Keys are stable identifiers, not English sentences, so a translation can be
 * reworded without changing code. Interpolation uses `{name}` placeholders.
 *
 * Only user-facing UI text belongs here. Keep product names (OPBS), CLI flags,
 * file extensions, disk/partition terminology and error codes untranslated.
 */
export const en = {
  'app.tagline': 'Open Pickle Backup System',

  'nav.home': 'Home',
  'nav.dashboard': 'Dashboard',
  'nav.newBackup': 'New Backup',
  'nav.filesAndFolders': 'Files & Folders',
  'nav.fileBackups': 'File Backups',
  'nav.restore': 'Restore',
  'nav.migrate': 'Migrate',
  'nav.partitionCopy': 'Partition Copy',
  'nav.diskTools': 'Disk Tools',
  'nav.repositories': 'Repositories',
  'nav.schedules': 'Schedules',
  'nav.configBuilder': 'Config Builder',
  'nav.browseFiles': 'Browse Files',
  'nav.recoveryMedia': 'Recovery Media',
  'nav.volumeShadowCopy': 'Volume Shadow Copy',
  'nav.network': 'Network',
  'nav.logs': 'Logs',
  'nav.settings': 'Settings',
  'nav.running': 'Running',

  'settings.title': 'Settings',
  'settings.appearance': 'Appearance',
  'settings.theme.system': 'Match Windows',
  'settings.theme.light': 'Light',
  'settings.theme.dark': 'Dark',
  'settings.interfaceView': 'Interface view',
  'settings.interfaceView.help':
    'Advanced is the current full view. Standard shows a shorter home page and sidebar. Choose a view, then use Save Settings to apply it.',
  'settings.interfaceView.advanced': 'Advanced',
  'settings.interfaceView.standard': 'Standard',
  'settings.language': 'Language',
  'settings.language.system': 'System default',
  'settings.language.english': 'English',
  'settings.language.help':
    'Additional languages appear here when translations are available. Anything not translated falls back to English.',

  'dashboard.title': 'Dashboard',
  'dashboard.stats.systemDisks': 'System Disks',
  'dashboard.stats.totalStorage': 'Total Storage',
  'dashboard.stats.usedStorage': 'Used Storage',
  'dashboard.stats.backupCount': 'Backup Count',
  'dashboard.actions.partitionCopy': 'Partition Copy',
  'dashboard.actions.diskTools': 'Disk Tools',
  'dashboard.actions.note':
    'Drag partitions to copy them, or run disk health checks and MBR repair.',

  'dashboard.winfsp.title': 'WinFsp runtime not installed',
  'dashboard.winfsp.body': 'Needed to mount backup partitions as read-only drives.',
  'dashboard.winfsp.installing': 'Installing… (confirm the UAC prompt)',
  'dashboard.winfsp.installingShort': 'Installing…',
  'dashboard.winfsp.install': 'Install WinFsp now',
  'dashboard.helper.title': 'Backup automation not enabled',
  'dashboard.helper.body':
    'Register the helper task once so backups run without a UAC prompt. Scheduled backups at 2am will fail without this.',
  'dashboard.helper.registering': 'Registering…',
  'dashboard.helper.register': 'Register Helper Task',

  'dashboard.analytics.title': 'Backup Analytics',
  'dashboard.analytics.diskCaptured': 'Disk Captured',
  'dashboard.analytics.imageStorage': 'Image Storage',
  'dashboard.analytics.avgCompression': 'Avg Compression',
  'dashboard.analytics.destinations': 'Destinations',

  'dashboard.table.destination': 'Destination',
  'dashboard.table.images': 'Images',
  'dashboard.table.chains': 'Chains',
  'dashboard.table.compression': 'Compression',
  'dashboard.table.bestChainEfficiency': 'Best Chain Efficiency',
  'dashboard.table.lastScrub': 'Last scrub',
  'dashboard.table.status': 'Status',
  'dashboard.table.totalRepaired': 'Total repaired',
  'dashboard.table.corruptImages': 'Corrupt images',
  'dashboard.table.missingBases': 'Missing bases',
  'dashboard.table.chainStatus': 'Chain status',
  'dashboard.table.tamperCheck': 'Tamper check',
  'dashboard.table.driftVsManifest': 'Drift vs manifest',
  'dashboard.table.reliability': 'Reliability',
  'dashboard.table.freeSpace': 'Free space',
  'dashboard.table.coverage': 'Coverage (verified / parity / scrub)',
  'dashboard.table.lastDrill': 'Last drill',
  'dashboard.table.smart': 'SMART',
  'dashboard.table.writePerf': 'Write perf',
  'dashboard.table.disk': 'Disk',
  'dashboard.table.model': 'Model',
  'dashboard.table.size': 'Size',
  'dashboard.table.volumes': 'Volumes',
  'dashboard.table.health': 'Health',
  'dashboard.table.details': 'Details',
  'dashboard.table.history': 'History',
  'dashboard.table.latest': 'Latest',
  'dashboard.table.signal': 'Signal',
  'dashboard.table.newestImage': 'Newest image',
  'dashboard.table.prunePreview': 'Prune preview',
  'dashboard.table.name': 'Name',
  'dashboard.table.date': 'Date',
  'dashboard.table.type': 'Type',

  'dashboard.status.ok': 'ok',
  'dashboard.status.needsAttention': 'needs attention',
  'dashboard.status.never': 'never',
  'dashboard.status.neverScrubbed': 'never scrubbed',
  'dashboard.status.noManifest': 'no manifest',
  'dashboard.status.clean': 'clean',
  'dashboard.status.drifted': 'drifted',
  'dashboard.status.broken': 'broken',
  'dashboard.status.tested': 'tested',
  'dashboard.status.neverTested': 'never tested',
  'dashboard.status.healthy': 'healthy',
  'dashboard.status.atRisk': 'at-risk',
  'dashboard.status.offline': 'offline',
  'dashboard.status.failed': 'failed',
  'dashboard.status.notAvailable': 'n/a',
  'dashboard.status.noAnomalies': 'no anomalies',
  'dashboard.status.incremental': 'Incremental',
  'dashboard.status.full': 'Full',
  'dashboard.status.verified': 'verified',
  'dashboard.status.unverified': 'unverified',
  'dashboard.status.drillTested': 'drill-tested',

  'dashboard.scrub.title': 'Scrub Health',
  'dashboard.scrub.runNow': 'Run scrub now',
  'dashboard.scrub.starting': 'Starting…',
  'dashboard.integrity.title': 'Backup Integrity',
  'dashboard.integrity.compactChains': 'Compact chains',
  'dashboard.integrity.compacting': 'Compacting {percent}%…',
  'dashboard.integrity.note':
    'Chains with missing delta bases or manifest drift are not restorable / not trustworthy — investigate before relying on a restore.',
  'dashboard.integrity.deleted': '{count} deleted, ',
  'dashboard.integrity.modified': '{count} modified, ',
  'dashboard.integrity.unexpected': '{count} unexpected',

  'dashboard.storage.title': 'Storage Health',
  'dashboard.storage.noteBefore':
    'At-risk destinations flagged for review — see the CLI ',
  'dashboard.storage.noteAfter':
    ' for details, or run a scrub / drill on the flagged destination.',
  'dashboard.storage.coverageTitle':
    '{verified} verified, {parity} parity-protected, {scrubbed} scrubbed',
  'dashboard.storage.perfTitle': '{write} MiB/s write, {read} MiB/s read',
  'dashboard.storage.perfTitleAt': '{write} MiB/s write, {read} MiB/s read ({at})',
  'dashboard.storage.smartUnavailable':
    'SMART data unavailable (drive may not support it or requires elevation)',
  'dashboard.storage.free': '{free} free',
  'dashboard.storage.freeOf': '{free} free of {total}',
  'dashboard.storage.test': 'Test',
  'dashboard.storage.running': 'Running…',

  'dashboard.media.title': 'Media Health',
  'dashboard.media.note':
    'A storage drive reports SMART problems. Backups that write to it are refused until the drive is healthy — replace or service the media before relying on it.',
  'dashboard.media.wear': '{percent}% wear',
  'dashboard.media.badSectors': '{count} bad sectors',

  'dashboard.anomalies.title': 'Anomaly Detection',
  'dashboard.anomalies.noteBefore':
    'Deviations detected against the run history — see the CLI ',
  'dashboard.anomalies.noteAfter':
    ' for the full baseline details, and verify the source/disks/retention before continuing.',
  'dashboard.anomalies.runs': '{count} run(s)',
  'dashboard.anomalies.cadence': '~{days}d cadence',
  'dashboard.anomalies.tooFewRuns': 'too few runs',
  'dashboard.anomalies.noCadence': 'no cadence',

  'dashboard.destinations.title': 'Backup Destinations',
  'dashboard.destinations.ago': '{days}d ago',
  'dashboard.destinations.wouldPrune': '{count} would prune',
  'dashboard.destinations.inRetention': 'in retention',

  'dashboard.recent.title': 'Recent Backups',
  'dashboard.recent.scanFolder': 'Scan backup folder…',
  'dashboard.recent.selected': '{count} selected',
  'dashboard.recent.open': 'Open',
  'dashboard.recent.restore': 'Restore',
  'dashboard.recent.clone': 'Clone',
  'dashboard.recent.storeToCloud': 'Store to Cloud',
  'dashboard.recent.storeToExternal': 'Store to External Drive',
  'dashboard.recent.loading': 'Loading backups…',
  'dashboard.recent.emptyBefore': 'No backups found yet. Create your first backup, or',
  'dashboard.recent.emptyScanLink': 'scan a backup folder',
  'dashboard.recent.emptyAfter': 'to list existing images.',
  'dashboard.recent.drillPassed': 'Restore drill passed {when}',

  'dashboard.message.scrubStarted':
    'Scrub started in the background for {count} destination(s)',
  'dashboard.message.scrubFailed': 'Could not start scrub',
  'dashboard.message.compactNone': 'No delta chains to compact',
  'dashboard.message.compactResult': 'Compacted {compacted} of {total} chain(s). ',
  'dashboard.message.compactSkipped': '{count} skipped ({error}). ',
  'dashboard.message.compactKept':
    'Old chain members are kept — retention ages them out.',
  'dashboard.message.compactFailed': 'Could not compact chains',
  'dashboard.message.perfDone':
    'Write test for {directory} done: {write} MiB/s write, {read} MiB/s read.',
  'dashboard.message.perfFailed': 'Write test failed for {directory}: {error}',
  'dashboard.message.perfError': 'Could not run the write test for {directory}',
  'dashboard.message.winfspFailed': 'WinFsp installation failed.',
  'dashboard.message.uploading': 'Uploading to cloud…',
  'dashboard.message.uploaded': 'Uploaded {count} image(s) to cloud.',
  'dashboard.message.uploadFailed': 'Failed to upload {count} image(s).',
  'dashboard.message.copying': 'Copying to external drive…',
  'dashboard.message.copied': 'Copied {count} image file(s) to {dir}',
  'dashboard.error.unknown': 'unknown error'
} as const;

/** Every message key the app can ask for. */
export type MessageKey = keyof typeof en;

/** A complete catalog. English is the only complete one today. */
export type MessageCatalog = Record<MessageKey, string>;

/** A translation file may cover any subset of keys. */
export type PartialMessageCatalog = Partial<MessageCatalog>;
