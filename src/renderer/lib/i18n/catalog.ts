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
  'dashboard.error.unknown': 'unknown error',

  'backup.action.cancel': 'Cancel',
  'backup.action.next': 'Next',
  'backup.action.back': 'Back',
  'backup.action.delete': 'Delete',
  'backup.action.retry': 'Retry',
  'backup.action.clear': 'Clear',
  'backup.action.done': 'Done',
  'backup.action.use': 'Use',
  'backup.action.browse': 'Browse',
  'backup.action.startBackup': 'Start Backup',

  'backup.title': 'Create New Backup',
  'backup.step.source': 'Select Source Disk',
  'backup.step.destination': 'Select Destination',
  'backup.step.options': 'Backup Options',
  'backup.summary.title': 'Backup Summary',

  'backup.phase.snapshotting': 'Creating snapshot',
  'backup.phase.backingUp': 'Backing up',
  'backup.phase.verifying': 'Verifying image',
  'backup.phase.finalizing': 'Finalizing',
  'backup.phase.completed': 'Completed',
  'backup.phase.error': 'Error',
  'backup.phase.preparing': 'Preparing...',

  'backup.bitlocker.label': 'BitLocker:',
  'backup.bitlocker.checking': 'Checking status…',
  'backup.bitlocker.none': 'No BitLocker volumes found.',
  'backup.bitlocker.checkedWithNotesOne': '1 volume checked — see notes below.',
  'backup.bitlocker.checkedWithNotesMany': '{count} volumes checked — see notes below.',
  'backup.bitlocker.checkedOkOne': '1 volume checked — no issues found.',
  'backup.bitlocker.checkedOkMany': '{count} volumes checked — no issues found.',
  'backup.bitlocker.needsElevation': 'Administrator rights required to read status.',
  'backup.bitlocker.checkElevated': 'Check (one UAC prompt)',
  'backup.bitlocker.notChecked': 'Not checked',
  'backup.bitlocker.statusFailed': 'BitLocker status check failed.',
  'backup.bitlocker.locked':
    '{letter}: is BitLocker-locked — unlock it (Disk Tools) before imaging it.',
  'backup.bitlocker.encrypted':
    '{letter}: is encrypted ({conversion}) — turn on backup encryption (passphrase) on the options step so recovery keys are stored with the backup.',
  'backup.bitlocker.noRecoveryProtector':
    '{letter}: has no recovery-password protector, so OPBS cannot store a recovery key for it.',
  'backup.bitlocker.unlockedNotEncrypted':
    '{letter}: unlocked and not encrypted — no action needed.',
  'backup.bitlocker.unlocked': '{letter}: unlocked — no action needed.',

  'backup.source.loading': 'Loading disks...',
  'backup.source.allDisks':
    'Back up entire system (all disks, all partitions) to one destination',
  'backup.source.allDisksHint':
    'Central backup: every disk with partitions ({count} available) is imaged sequentially to the destination you choose next.',
  'backup.source.virtualDisk': 'Virtual disk:',
  'backup.source.change': 'Change…',
  'backup.source.useDiskInstead': 'Use a disk instead',
  'backup.source.pickVhd': 'Back up from a VHD/VHDX file…',
  'backup.source.vhdHint':
    "All partitions on the virtual disk are captured — the file's layout is read when the backup starts (attached write-protected, then detached).",
  'backup.source.vhdDialogTitle': 'Select a virtual disk to back up',
  'backup.source.vhdFilterVirtual': 'Virtual Disks',
  'backup.source.vhdFilterAll': 'All Files',
  'backup.source.loadProfile': 'Load profile:',
  'backup.source.chooseProfile': 'Choose a saved configuration…',
  'backup.source.imageEntireDisk': 'Image this entire disk',
  'backup.source.size': 'Size: {size}',
  'backup.source.partitions': 'Partitions: {count}',
  'backup.source.partitionSelect': 'Select Partitions to Backup',
  'backup.source.partitionFallback': 'Partition {index}',

  'backup.profile.missingDisk':
    'Profile "{name}" references disk {index}, which is not present on this machine.',
  'backup.profile.applied': 'Profile "{name}" applied.',
  'backup.profile.saved': 'Profile "{name}" saved.',
  'backup.profile.enterName': 'Enter a profile name.',
  'backup.profile.physicalOnly':
    'Profiles store physical disk sources — select a disk instead of a VHD/VHDX file.',
  'backup.profile.singleDisk':
    'Saved profiles back up a single disk (that is what the scheduler runs). Deselect down to one disk to save a profile, or run the multi-disk backup directly.',
  'backup.profile.selectSourceAndDest': 'Select a source disk and destination first.',
  'backup.profile.selectPartition': 'Select at least one partition to back up.',
  'backup.profile.passphraseMismatch': 'Passphrases do not match — re-enter to confirm.',
  'backup.profile.saveFailed': 'Could not save the profile.',
  'backup.profile.namePlaceholder': 'Profile name, e.g. Weekly workstation',
  'backup.profile.saveButton': 'Save as profile',
  'backup.profile.saveLabel': 'Save as profile:',
  'backup.profile.reuseHint': 'Reuse this configuration later from the first step.',

  'backup.destination.label': 'Destination:',
  'backup.destination.placeholder':
    'Local folder, s3://bucket/prefix or sftp://user@host/path',
  'backup.destination.hideNetwork': 'Hide network shares',
  'backup.destination.browseNetwork': 'Browse network…',
  'backup.destination.protocolNoteBefore': 'Use ',
  'backup.destination.protocolNoteMid': ' or ',
  'backup.destination.protocolNoteAfter':
    ' to upload the finished image with the cloud credentials configured in Settings.',
  'backup.destination.imageName': 'Image name:',
  'backup.destination.imageNamePlaceholder': 'Leave blank for opbs-diskN-<date>.opbs',
  'backup.destination.imageNoteBefore': 'Base name for the image file. ',
  'backup.destination.imageNoteAfterExt':
    ' is appended automatically; multi-volume images add ',
  'backup.destination.imageNoteComma': ', ',
  'backup.destination.imageNoteAfterSuffixes': ', … suffixes.',
  'backup.destination.repoLabel': 'Immutable repository:',
  'backup.destination.repoSelectTitle': 'Select an OPBS repository',
  'backup.destination.repoInvalid':
    'Not an OPBS repository — initialize one in the Repositories view first.',
  'backup.destination.s3Invalid': 'Enter an s3://bucket/prefix location.',
  'backup.destination.useRepo': 'Use a repository…',
  'backup.destination.openS3': 'Open S3 repo',
  'backup.destination.lockDays': 'Lock (days):',
  'backup.destination.s3NoteBefore': 'The image is uploaded to ',
  'backup.destination.s3NoteAfter':
    ' in S3 and journaled as immutable for {days} day(s). Track it in the Repositories view.',
  'backup.destination.localNoteBefore': 'The image goes to ',
  'backup.destination.localNoteAfter':
    ', is write-protected, and is journaled as immutable for {days} day(s). Track it in the Repositories view.',
  'backup.destination.noRepoNoteBefore':
    'Store backups in an append-only, signed repository — images are write-protected and time-locked, and ',
  'backup.destination.noRepoNoteAfter': ' detects edits or deletions.',

  'backup.options.compressionLevel': 'Compression Level:',
  'backup.options.compression0': 'None — fastest, no compression',
  'backup.options.compression1': 'Fast — ~200 MB/s, light compression',
  'backup.options.compression3': 'Balanced — ~100 MB/s, good ratio (default)',
  'backup.options.compression6': 'Best — ~40 MB/s, high compression',
  'backup.options.compression9': 'Maximum — ~15 MB/s, smallest size',
  'backup.options.compressionHint':
    'Higher levels produce smaller images but take longer. With native zstd, "Balanced" typically sustains 100+ MB/s on modern hardware.',
  'backup.options.compressionMethod': 'Compression Method:',
  'backup.options.methodZstd': 'Zstandard (zstd)',
  'backup.options.methodDeflate': 'Deflate (zlib)',
  'backup.options.methodHint':
    'Zstandard compresses faster and typically smaller; deflate is the classic fallback.',
  'backup.options.compressionThreads': 'Compression Threads:',
  'backup.options.threadsHint':
    '1+ parallelizes compression across worker threads (0 disables).',
  'backup.options.advanced': 'Advanced options',
  'backup.options.readLanes': 'Overlapping read lanes (experimental):',
  'backup.options.lane1': '1 - one read at a time (default)',
  'backup.options.lane2': '2 - two reads in flight',
  'backup.options.lane4': '4 - four reads in flight',
  'backup.options.lane8': '8 - eight reads in flight',
  'backup.options.lanesHint':
    "Keeps several source reads in flight while frames are still written in order. This is opt-in: it has not yet been measured outside the project, and Node's I/O thread pool can only service four reads at once, so values above 4 mostly queue.",
  'backup.options.vssConsistency': 'VSS snapshot consistency:',
  'backup.options.vssApplication':
    'Application-consistent (default, coordinates with writers)',
  'backup.options.vssCrash': 'Crash-consistent (faster, skips writer coordination)',
  'backup.options.vssHint':
    'Crash-consistent snapshots skip VSS writer metadata/coordination and can be faster, but are not application-consistent for VSS-aware apps (for example databases). Use this as an advanced option when writer coordination is slow or unnecessary.',
  'backup.options.verify': 'Verify backup after completion',
  'backup.options.usedData': 'Only back up used data (skip free space)',
  'backup.options.usedDataHint':
    'Reads the filesystem allocation map (NTFS, FAT32, exFAT) so free space is skipped entirely — a mostly-empty 256 GB drive backs up as a few GB instead of the whole disk.',
  'backup.options.liveFallback':
    'Back up without a snapshot when Windows cannot freeze a volume',
  'backup.options.liveFallbackHint':
    'OPBS normally stops when Windows cannot take a shadow copy, because the image would have no single point in time and could restore as a filesystem that looks corrupt even though every block verifies. Turn this on only for a USB stick or volume that a healthy VSS refuses to snapshot (for example a flash device that returns 0x8004230c). The affected volumes are captured live, with a warning naming them; everything else is still frozen normally.',
  'backup.options.usn': 'USN journal (read only changed blocks for incrementals)',
  'backup.options.usnHint':
    'Asks NTFS which files changed since the last backup and reads only their blocks. When the journal is unavailable or uncertain the backup silently reads everything, so this is always safe — just faster when it works.',
  'backup.options.usnThreshold': 'USN full-scan threshold (%):',
  'backup.options.noLimit': 'No limit',
  'backup.options.usnThresholdHint':
    'When the journal flags more than this share of a partition as changed, read every block instead (0-100; blank = never fall back).',
  'backup.options.incremental': 'Incremental backup (only changed blocks)',
  'backup.options.baseImage': 'Base: {name}',
  'backup.options.noBaseImage':
    'No existing image found - this will run as a full backup.',
  'backup.options.resume': 'Resume an interrupted backup if one exists',
  'backup.options.resumeHint':
    'If a previous backup to this destination was interrupted, its completed partitions are kept and the run continues from where it stopped instead of starting over. Only works for local destinations.',
  'backup.options.passphrase': 'Encryption Passphrase:',
  'backup.options.passphrasePlaceholder': 'Leave empty for no encryption',
  'backup.options.passphraseAria': 'Encryption passphrase',
  'backup.options.passphraseConfirmAria': 'Confirm encryption passphrase',
  'backup.options.passphraseHint':
    'AES-256-GCM per-block. The passphrase is required to verify or restore this backup.',

  'backup.summary.virtualSource': 'Source: Virtual disk file',
  'backup.summary.file': 'File: {path}',
  'backup.summary.allPartitions': 'Partitions: All (resolved when the file is attached)',
  'backup.summary.entireSystem': 'Source: Entire system ({count} disks)',
  'backup.summary.noneFound': 'none found',
  'backup.summary.selectedDisks': 'Source: {count} selected disks (entire disks)',
  'backup.summary.disks': 'Disks: {models}',
  'backup.summary.sourceDisk': 'Source Disk: {model}',
  'backup.summary.partitions': 'Partitions: {count}',
  'backup.summary.destination': 'Destination: {path}',
  'backup.summary.compression': 'Compression: Level {level} ({method}{threads})',
  'backup.summary.readLanes': 'Read lanes: {value}',
  'backup.summary.lanesExperimental': '{count} overlapping reads (experimental)',
  'backup.summary.lanesSequential': '1 (sequential)',
  'backup.summary.verification': 'Verification: {value}',
  'backup.summary.usedData': 'Used data only: {value}',
  'backup.summary.liveFallback': 'Live capture fallback: {value}',
  'backup.summary.usn': 'USN journal: {value}',
  'backup.summary.incremental': 'Incremental: {value}',
  'backup.summary.resume': 'Resume: {value}',
  'backup.summary.encryption': 'Encryption: {value}',
  'backup.state.enabled': 'Enabled',
  'backup.state.disabled': 'Disabled',
  'backup.state.enabledSkipFree': 'Enabled (skips free space)',
  'backup.state.disabledWholePartition': 'Disabled (whole partition)',
  'backup.state.liveEnabled':
    'Enabled (volumes VSS refuses are captured without a point in time)',
  'backup.state.liveDisabled': 'Disabled (stop if a volume cannot be frozen)',
  'backup.state.usnEnabledWithLimit': 'Enabled (full scan above {percent}%)',
  'backup.state.usnEnabledNoLimit': 'Enabled (no fallback limit)',
  'backup.state.usnDisabled': 'Disabled (incrementals read everything)',
  'backup.state.fullBackup': 'Full backup',
  'backup.state.resumeEnabled': 'Enabled (continues interrupted backups)',
  'backup.state.aes': 'AES-256-GCM',
  'backup.state.none': 'None',
  'backup.state.enabledThreads': ', {count} threads',

  'backup.advice.title': 'Close open applications first',
  'backup.advice.body':
    'This backup is taken from a live Windows, so it captures a crash-consistent state — the same one a power cut leaves behind, not a clean shutdown. Anything an application was writing at that moment (a browser profile is the usual case) can come back unusable after a restore, and Windows may discard what looks broken on first boot. Documents and applications you have closed are fine.',

  'backup.failure.title': 'Backup Failed',
  'backup.failure.tryAgain': 'Try again',
  'backup.failure.withoutSnapshot': 'Back up without a snapshot',
  'backup.failure.backToSource': 'Back to source',
  'backup.progress.completeTitle': 'Backup Complete',
  'backup.progress.inProgress': 'Backup in Progress',
  'backup.progress.diskLabel': 'Disk {current} of {total}: {model}',
  'backup.progress.resuming':
    'Resuming from an interrupted backup — previously completed partitions are being kept.',
  'backup.progress.phase': 'Phase: {phase}',
  'backup.progress.percent': 'Progress: {percent}%',
  'backup.progress.verifying': 'Verifying image… {done} / {total} blocks',
  'backup.progress.currentPartition': 'Current Partition: {partition}',
  'backup.progress.eta': 'ETA: {duration}',
  'backup.progress.readSpeed': 'Read speed: {speed}',
  'backup.progress.viewImage': 'View image',
  'backup.progress.continue': 'Continue',
  'backup.progress.cancel': 'Cancel Backup',
  'backup.complete.title': 'Backup Complete',
  'backup.complete.success': 'Your backup has been created successfully!',

  'backup.repo.journaled': 'Journaled: {image} — immutable until {until}',
  'backup.repo.anchored': 'journal anchored off-box through seq {seq}',
  'backup.error.failed': 'Backup failed',

  'backup.network.scanning': 'Scanning the network…',
  'backup.network.emptyBefore': 'No machines found. Enter a UNC path or ',
  'backup.network.emptyAfter': ' above instead.',
  'backup.network.noShares': 'No shares.',
  'backup.network.discoveryFailed': 'Discovery failed'
} as const;

/** Every message key the app can ask for. */
export type MessageKey = keyof typeof en;

/** A complete catalog. English is the only complete one today. */
export type MessageCatalog = Record<MessageKey, string>;

/** A translation file may cover any subset of keys. */
export type PartialMessageCatalog = Partial<MessageCatalog>;
