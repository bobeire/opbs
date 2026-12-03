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
  'app.loadingPage': 'Loading…',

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

  'settings.common.browse': 'Browse',
  'settings.common.when': 'When to run:',
  'settings.common.backupDirectory': 'Backup directory:',
  'settings.common.selectFolder': 'Select a folder...',
  'settings.common.testing': 'Testing…',
  'settings.common.testConnection': 'Test Connection',
  'settings.common.connectionFailed': 'Connection failed: {error}',
  'settings.common.connectionFailedBare': 'Connection failed',
  'settings.common.host': 'Host:',
  'settings.common.hostPlaceholder': 'backup.example.com',
  'settings.common.port': 'Port:',
  'settings.common.username': 'Username:',
  'settings.common.password': 'Password:',
  'settings.common.remotePath': 'Default remote path:',
  'settings.common.remotePathPlaceholder': 'opbs',
  'settings.common.newestImage': 'Newest image',
  'settings.common.allImages': 'All images',
  'settings.common.unknown': 'unknown',
  'settings.common.notifyDrillFailure': 'Notify when a drill fails',
  'settings.common.imagePassphrase':
    'Image passphrase (leave empty if images are not encrypted):',

  'settings.backupDefaults.title': 'Backup Defaults',
  'settings.backupDefaults.compression': 'Default Compression Level:',
  'settings.backupDefaults.compression.none': 'None',
  'settings.backupDefaults.compression.fast': 'Fast',
  'settings.backupDefaults.compression.balanced': 'Balanced',
  'settings.backupDefaults.compression.best': 'Best',
  'settings.backupDefaults.compression.maximum': 'Maximum',
  'settings.backupDefaults.jobPriority': 'Disk Job Priority:',
  'settings.backupDefaults.jobPriority.normal': 'Normal — default priority',
  'settings.backupDefaults.jobPriority.belowNormal':
    'Below normal — keep the PC responsive',
  'settings.backupDefaults.jobPriority.idle': 'Idle — use only spare CPU',
  'settings.backupDefaults.jobPriority.help':
    'Lowers the CPU priority of disk backup, restore, clone and drill jobs while they run. It can make them take longer when other apps are busy; it does not change the data written or saved.',
  'settings.backupDefaults.verify': 'Enable verification by default',
  'settings.backupDefaults.location': 'Default Backup Location:',

  'settings.logging.title': 'Logging',
  'settings.logging.level': 'Log Level:',
  'settings.logging.debug': 'Debug',
  'settings.logging.info': 'Info',
  'settings.logging.warn': 'Warning',
  'settings.logging.error': 'Error',

  'settings.retention.title': 'Retention',
  'settings.retention.autoCleanup': 'Enable automatic cleanup of old backups',
  'settings.retention.keepDays': 'Keep backups for (days):',
  'settings.retention.keepFull': 'Full chains to keep:',
  'settings.retention.keepDeltas': 'Trailing deltas per chain:',

  'settings.compaction.title': 'Chain Compaction',
  'settings.compaction.afterBackup':
    'Auto-compact after backup (deltas, 0 = off):',
  'settings.compaction.help':
    'When a scheduled backup leaves a chain with at least this many deltas, flatten it into a single verified image before retention runs. The old chain members are removed after the new image is in place. 0 disables automatic compaction.',

  'settings.elevation.title': 'Backup Elevation',
  'settings.elevation.help':
    'Backups need raw disk access and VSS, which require elevation. Register the OPBS Helper task once — backups and scheduled backups then run elevated without a UAC prompt.',
  'settings.elevation.registered':
    'OPBS Helper task is registered. Backups run without UAC prompts.',
  'settings.elevation.notRegistered':
    'Not registered — every backup triggers a UAC prompt. Scheduled backups at 2am will fail if nobody is at the machine.',
  'settings.elevation.registering': 'Registering...',
  'settings.elevation.register': 'Register Helper Task (one-time UAC)',
  'settings.elevation.registrationFailed': 'Registration failed',

  'settings.verification.title': 'Scheduled Verification',
  'settings.verification.help':
    'Verifies images on a schedule while the app is running (no elevation needed). For always-on headless verification or backups, register a Windows Task Scheduler task from the CLI instead.',
  'settings.verification.enable': 'Enable scheduled verification',
  'settings.verification.images': 'Images to check:',
  'settings.verification.notifyFailure': 'Notify on verification failure',

  'settings.drill.title': 'Scheduled Restore Drills',
  'settings.drill.helpBefore':
    'Periodically restores the newest unencrypted backup in a directory onto a scratch disk, reads it back from the disk, and validates the filesystems. This proves "restores work" end to end — restoring is the part you only find out about at the worst moment. ',
  'settings.drill.helpStrong': 'Destructive:',
  'settings.drill.helpAfter':
    ' the target disk is overwritten, so dedicate a scratch disk you can afford to lose.',
  'settings.drill.enable': 'Enable scheduled restore drills',
  'settings.drill.directoryPlaceholder':
    'Select the folder with the image to drill...',
  'settings.drill.passphrasePlaceholder':
    'Lets drills restore encrypted images',
  'settings.drill.passphraseAria': 'Scheduled drill image passphrase',
  'settings.drill.target': 'Target (scratch) disk — will be overwritten:',
  'settings.drill.diskOption': 'Disk {index} — {model} ({size})',
  'settings.drill.verifyBeforeWrite': 'Verify the chain before writing',

  'settings.migrateDrill.title': 'Scheduled Migration Drills',
  'settings.migrateDrill.helpBefore':
    'Periodically builds a dry-run migration plan (',
  'settings.migrateDrill.helpMid':
    ' — the same thing the Migrate wizard runs) against the newest backup image in a directory, for the profile you name below. ',
  'settings.migrateDrill.helpStrong': 'Read-only:',
  'settings.migrateDrill.helpAfter':
    ' nothing is ever written — the drill only proves the image still yields a complete, refusal-free plan while it is still a backup you could migrate from.',
  'settings.migrateDrill.enable': 'Enable scheduled migration drills',
  'settings.migrateDrill.profile': 'Profile to plan for:',
  'settings.migrateDrill.profilePlaceholder':
    'e.g. rober (a user under Users/ in the image)',
  'settings.migrateDrill.passphrasePlaceholder':
    'Lets drills plan against encrypted images',
  'settings.migrateDrill.passphraseAria':
    'Scheduled migrate drill image passphrase',
  'settings.migrateDrill.lastPassed': 'Last drill: PASSED — {at}',
  'settings.migrateDrill.lastFailed': 'Last drill: FAILED — {at}',
  'settings.migrateDrill.none': 'No migration drills recorded yet.',
  'settings.migrateDrill.plannedFiles': ' — {count} file(s) planned',
  'settings.migrateDrill.error': ' — {error}',

  'settings.scrub.title': 'Scheduled Scrub',
  'settings.scrub.helpBefore':
    'Self-healing against bit-rot: read back every block of every image on a schedule and rebuild any corrupted block from the XOR parity sidecar (',
  'settings.scrub.helpAfter':
    ') written automatically after each backup. A block is repaired — not just reported — whenever parity exists.',
  'settings.scrub.enable': 'Enable scheduled scrub',
  'settings.scrub.folderPlaceholder':
    'Select the folder with images to scrub...',
  'settings.scrub.scope': 'Scope:',
  'settings.scrub.scopeAll': 'All images',
  'settings.scrub.scopeNewest': 'Newest image only',
  'settings.scrub.repair':
    'Repair corrupted blocks from parity when available',
  'settings.scrub.notifyFailure':
    'Notify when a scrub still reports failures',

  'settings.imageProtection.title': 'Image protection',
  'settings.imageProtection.helpBefore':
    'Opt-in monitoring for an OPBS repository (not a plain backup folder). A quick, read-only sentinel checks the signed journal and file metadata on startup and on an interval; a scheduled full ',
  'settings.imageProtection.helpAfter':
    ' reads and hashes the images. Nothing here repairs, unlocks, prunes or deletes anything.',
  'settings.imageProtection.enable': 'Enable image protection',
  'settings.imageProtection.repoDir': 'Repository directory:',
  'settings.imageProtection.repoPlaceholder':
    'Select the OPBS repository to monitor...',
  'settings.imageProtection.interval':
    'Quick check interval (minutes, 5–1440):',
  'settings.imageProtection.cron': 'Full verification cron:',
  'settings.imageProtection.cronPlaceholder': '0 3 * * * (daily at 03:00)',
  'settings.imageProtection.passphrase':
    'Repository passphrase (only for passphrase-keyed repos):',
  'settings.imageProtection.passphraseAria':
    'Image protection repository passphrase',
  'settings.imageProtection.notifyFailure':
    'Notify me if a check fails (uses the Notification settings)',
  'settings.imageProtection.checking': 'Checking…',
  'settings.imageProtection.checkNow': 'Check now (quick)',
  'settings.imageProtection.checkOk':
    'Last check OK — {files} file(s) checked, journal seq {seq}.',
  'settings.imageProtection.checkOkBaseline':
    'Last check OK — {files} file(s) checked, journal seq {seq} (baseline refreshed).',
  'settings.imageProtection.checkFailed':
    'Last check FAILED — {count} problem(s).',
  'settings.imageProtection.problem': '[{kind}] {detail}',

  'settings.s3.title': 'Cloud (S3)',
  'settings.s3.helpBefore': 'Credentials for backing up to ',
  'settings.s3.helpMid':
    ' destinations. The destination URI in the backup wizard still determines which bucket and prefix are written; the profile here supplies the access keys, region and endpoint. Any ',
  'settings.s3.helpAfter':
    ' environment variables take precedence when set.',
  'settings.s3.region': 'Region:',
  'settings.s3.regionPlaceholder': 'us-east-1',
  'settings.s3.endpoint': 'Endpoint (optional, custom/S3-compatible):',
  'settings.s3.endpointPlaceholder': 'https://minio.local',
  'settings.s3.bucket': 'Default bucket:',
  'settings.s3.bucketPlaceholder': 'my-backups',
  'settings.s3.prefix': 'Default prefix:',
  'settings.s3.prefixPlaceholder': 'opbs/',
  'settings.s3.accessKey': 'Access Key ID:',
  'settings.s3.accessKeyAria': 'S3 access key ID',
  'settings.s3.secretKey': 'Secret Access Key:',
  'settings.s3.secretKeyAria': 'S3 secret access key',
  'settings.s3.forcePathStyle':
    'Force path-style requests (MinIO and most S3-compatible endpoints)',
  'settings.s3.objectLock': 'Object Lock (WORM) mode:',
  'settings.s3.objectLockOff': 'Off',
  'settings.s3.objectLockGovernance':
    'GOVERNANCE (bypassable by admins)',
  'settings.s3.objectLockCompliance':
    'COMPLIANCE (cannot be shortened)',
  'settings.s3.retention': 'Lock retention (days):',
  'settings.s3.hintBefore': 'When set, every object uploaded to an ',
  'settings.s3.hintMid':
    ' destination (images, sidecars, manual chain uploads) carries S3 Object Lock retention headers and becomes undeletable/unmodifiable in S3 for the retention window — ',
  'settings.s3.hintStrong': 'true WORM',
  'settings.s3.hintAfter':
    ', even against a local admin. The bucket must have Object Lock enabled (with or without a default retention); otherwise the upload fails with an S3 error.',
  'settings.cloud.connectedKeys':
    'Connected — {count} key(s) listed in the default location.',
  'settings.cloud.connectedFiles':
    'Connected — {count} file(s) listed in the default location.',

  'settings.sftp.title': 'Cloud (SFTP)',
  'settings.sftp.helpBefore': 'Credentials for backing up to ',
  'settings.sftp.helpMid':
    ' destinations. The destination URI in the backup wizard still determines the host and folder; the profile here supplies credentials and a fallback path. Any ',
  'settings.sftp.helpAfter':
    ' environment variables take precedence when set. Private key may be a PEM file path.',
  'settings.sftp.privateKey': 'Private key (PEM file path):',
  'settings.sftp.privateKeyPlaceholder': 'C:\\\\keys\\\\backup_ed25519',
  'settings.sftp.passwordAria': 'SFTP password',

  'settings.ftp.title': 'Cloud (FTP/FTPS)',
  'settings.ftp.helpBefore': 'Credentials for backing up to ',
  'settings.ftp.helpMid1':
    ' destinations. The destination URI in the backup wizard still determines the host and folder; the profile here supplies credentials, a fallback path and the TLS mode. ',
  'settings.ftp.helpMid2':
    ' environment variables take precedence when set. Plain FTP passes credentials and file names in cleartext — prefer ',
  'settings.ftp.helpMid3': ' (',
  'settings.ftp.helpAfter':
    ') unless the server is legacy-only. Images themselves stay AES-256-GCM encrypted regardless.',
  'settings.ftp.security': 'Connection security:',
  'settings.ftp.helpStrong': 'Explicit TLS',
  'settings.ftp.secureExplicit': 'Explicit TLS (ftps://, recommended)',
  'settings.ftp.secureImplicit': 'Implicit TLS (port 990)',
  'settings.ftp.securePlain': 'Plain FTP (unencrypted)',
  'settings.ftp.passwordAria': 'FTP password',

  'settings.notifications.title': 'Notifications',
  'settings.notifications.enable': 'Enable notifications',
  'settings.notifications.failure': 'Notify on failure',
  'settings.notifications.success': 'Notify on success',
  'settings.notifications.webhook': 'Webhook URL (optional):',
  'settings.notifications.webhookPlaceholder': 'https://example.com/hook',

  'settings.errorReporting.title': 'Error Reporting',
  'settings.errorReporting.help':
    'Opt in to send anonymous crash and error reports. Stack traces are stripped of local file paths before anything leaves this machine.',
  'settings.errorReporting.enable': 'Send anonymous error reports',
  'settings.errorReporting.endpoint': 'Error reporting endpoint URL:',
  'settings.errorReporting.endpointPlaceholder':
    'https://your-server.example.com/report',
  'settings.errorReporting.hint':
    'Reports are batched and posted as JSON. Leave empty to only log errors locally.',

  'settings.fileAssociations.title': 'File Associations',
  'settings.fileAssociations.help':
    'Register OPBS as the Windows handler for .opbs backup images. This enables the right-click menu (browse, mount, restore, verify) plus double-click to open. Changes apply immediately and persist across updates.',
  'settings.fileAssociations.enable': 'Associate .opbs images with OPBS',

  'settings.startup.title': 'Startup',
  'settings.startup.adkPrompt': 'Show the Windows ADK prompt at startup',
  'settings.startup.adkHelp':
    'The Windows ADK prompt offers to install the ADK needed to build recovery media. If you only back up, browse and restore images, you can switch the prompt off here.',
  'settings.startup.checkUpdates': 'Check for updates at startup',
  'settings.startup.checkUpdatesHelp':
    'When on, OPBS silently checks for new versions when it starts and downloads one in the background to install when you quit. When off, OPBS never contacts GitHub on its own — no startup check and no error toast if a firewall blocks it. The manual "Check for updates" button always works. Takes effect on the next launch.',

  'settings.settingsBackup.title': 'Settings Backup',
  'settings.settingsBackup.help':
    'Export your settings and scheduled backups to a JSON file, or restore them from a previous export.',
  'settings.settingsBackup.export': 'Export settings',
  'settings.settingsBackup.import': 'Import settings',
  'settings.settingsBackup.exported': 'Exported to {path}',
  'settings.settingsBackup.exportFailed': 'Export failed',
  'settings.settingsBackup.imported': 'Settings imported.',
  'settings.settingsBackup.importFailed': 'Import failed',

  'settings.save': 'Save Settings',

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
  'backup.network.discoveryFailed': 'Discovery failed',

  'restore.action.cancel': 'Cancel',
  'restore.action.next': 'Next',
  'restore.action.back': 'Back',
  'restore.action.done': 'Done',
  'restore.action.close': 'Close',
  'restore.action.browse': 'Browse',
  'restore.action.check': 'Check',
  'restore.action.useOneMiB': 'Use 1 MiB',
  'restore.action.restartNow': 'Restart now',
  'restore.action.restartLater': 'Restart later',
  'restore.action.cancelStaged': 'Cancel staged restore',
  'restore.action.details': 'Details…',
  'restore.action.startRestore': 'Start Restore',
  'restore.action.startClone': 'Start Clone',
  'restore.action.chooseDifferentTarget': 'Choose a different target',
  'restore.action.staging': 'Staging…',
  'restore.action.restoreAfterReboot': 'Restore after reboot into recovery…',
  'restore.action.hideMediaSteps': 'Hide the boot-from-media steps',
  'restore.action.bootFromMedia': 'Boot from recovery media instead',

  'restore.title.restore': 'Restore Backup',
  'restore.title.clone': 'Clone Backup',
  'restore.step.selectImage': 'Select Backup Image',
  'restore.step.selectTargetDisk': 'Select Target Disk',
  'restore.step.selectTargetVirtualDisk': 'Select Target Virtual Disk',
  'restore.step.options': 'Restore Options',
  'restore.summary.restoreTitle': 'Restore Summary',
  'restore.summary.cloneTitle': 'Clone Summary',
  'restore.complete.restoreTitle': 'Restore Complete',
  'restore.complete.cloneTitle': 'Clone Complete',
  'restore.progress.restoreTitle': 'Restore in Progress',
  'restore.progress.cloneTitle': 'Clone in Progress',
  'restore.failure.title': 'Restore Failed',

  'restore.phase.readingImage': 'Reading image',
  'restore.phase.writingTarget': 'Writing to target',
  'restore.phase.completed': 'Completed',
  'restore.phase.failed': 'Failed',
  'restore.phase.preparing': 'Preparing',

  'restore.error.preflightFailed': 'Preflight failed',
  'restore.error.downloadFailed': 'Download failed',
  'restore.error.stagingFailed': 'Staging the restore failed.',
  'restore.error.restartFailed': 'The restart command failed.',
  'restore.error.cancelStagedFailed': 'Cancelling the staged restore failed.',
  'restore.error.notCompleted': 'The restore did not complete.',
  'restore.error.planCannotRun': 'This plan cannot run — see the message above.',
  'restore.error.cannotRestore': 'Cannot restore: {error}',

  'restore.blocked.waiting': 'Waiting for the plan to be validated…',
  'restore.blocked.chooseTarget': 'Choose a target first.',
  'restore.blocked.enterPassphrase': 'Enter the image passphrase on the previous step to restore.',
  'restore.blocked.acknowledge': 'Tick the acknowledgement above to continue.',
  'restore.blocked.generic': 'This restore cannot start yet.',

  'restore.filter.allSupported': 'All supported backup images',
  'restore.filter.backupImages': 'Backup Images',
  'restore.filter.macrium': 'Macrium Reflect Images',
  'restore.filter.allFiles': 'All Files',
  'restore.filter.virtualDisks': 'Virtual disks',

  'restore.image.label': 'Backup Image File:',
  'restore.image.selectPlaceholder': 'Select an image file...',
  'restore.image.cloudLabel': 'Fetch from cloud (s3://, sftp://, ftp://)',
  'restore.image.fetching': 'Fetching…',
  'restore.image.fetch': 'Fetch',
  'restore.image.downloading':
    'Downloading {file} ({fileIndex}/{fileCount}) — {percent}% ({done} of {total})',
  'restore.image.staged':
    'Staged {stagedFrom} — the temporary copy is removed after the restore finishes.',
  'restore.image.infoTitle': 'Image Information',
  'restore.image.totalSize': 'Total Size: {size}',
  'restore.image.partitions': 'Partitions: {count}',
  'restore.image.backupDate': 'Backup Date: {date}',
  'restore.image.typeIncremental': 'Type: Incremental {base}',
  'restore.image.baseSuffix': '(base: {name})',
  'restore.image.typeFull': 'Type: Full',
  'restore.image.encryption': 'Encryption: {value}',
  'restore.state.none': 'None',
  'restore.state.aes': 'AES-256-GCM',

  'restore.target.physicalDisk': 'Physical disk',
  'restore.target.virtualDisk': 'Virtual disk (VHD / VHDX)',
  'restore.target.warningVirtual':
    'Warning: The restore writes into the virtual disk file, overwriting its contents!',
  'restore.target.warningDisk':
    'Warning: Restoring overwrites the selected partitions on the target disk with the image contents!',
  'restore.target.loading': 'Loading disks...',
  'restore.target.size': 'Size: {size}',
  'restore.target.partitions': 'Partitions: {count}',
  'restore.target.vhdFileLabel': 'Virtual Disk File (.vhd / .vhdx):',
  'restore.target.sizeLabel': 'Size (GB):',
  'restore.target.typeLabel': 'Type:',
  'restore.target.dynamic': 'Dynamic (grows as data is written)',
  'restore.target.fixed': 'Fixed (pre-allocates the full size)',
  'restore.target.vhdHint':
    "The size is only used when the file has to be created — an existing file's capacity is used as-is. A fresh file gets a new partition table so the restored volumes show up in Windows.",
  'restore.target.partitionTitle': 'Select Partitions to Restore',
  'restore.target.partitionInfo': 'Partition {index} - {size} ({fsType})',
  'restore.target.partitionSizeTitle':
    'Target size in GB. Leave empty to keep the captured size; a smaller value shrinks the NTFS filesystem.',
  'restore.target.unitGb': 'GB',
  'restore.target.minSize': '(min {size})',

  'restore.placement.warningStrong':
    'This image does not record where the selected partition started on the source disk.',
  'restore.placement.warningBody':
    ' Entering a target start offset is required for this restore. This prompt is normal for this kind of image and does not mean the target drive is unsuitable.',
  'restore.placement.offsetLabel': 'Partition {index} target offset (bytes):',
  'restore.placement.offsetAria': 'Target offset for partition {index} in bytes',
  'restore.placement.hint':
    'Use the offset that matches the target drive\'s layout. "Use 1 MiB" fills in 1048576 bytes, a common first-partition offset; choose it only if that is the layout you want. An unknown offset is never assumed to be 0, and a fresh GPT table cannot place a partition at byte 0. Changing it requires the destructive-layout acknowledgement on the next step.',

  'restore.preflight.passwordProtected': 'This image is password-protected.',
  'restore.preflight.imagePassphrase': 'Image passphrase',
  'restore.preflight.checkingPassphrase': 'Checking passphrase…',
  'restore.preflight.passphraseHint':
    'Press Enter or Check to use this passphrase. The key is derived in the app; only the derived key is passed to the elevated helper.',
  'restore.preflight.checkingTarget': 'Checking target disk…',
  'restore.preflight.recoveryPassword': 'Recovery password for {letter}: (48 digits)',
  'restore.preflight.recoveryPasswordAria': 'BitLocker recovery password for {letter}',
  'restore.preflight.unlocking': 'Unlocking…',
  'restore.preflight.unlock': 'Unlock',
  'restore.preflight.unlockNotice': 'Volume {letter}: unlocked. Re-checking the restore…',
  'restore.preflight.unlockHint':
    'Unlocking costs one UAC confirmation on Windows. The password is passed to the elevated helper in its environment only — never written to disk.',
  'restore.preflight.required': 'Required',
  'restore.preflight.targetCapacity': 'Target capacity',
  'restore.preflight.target': 'Target',
  'restore.preflight.virtualDiskFallback': 'Virtual disk',
  'restore.preflight.diskFallback': 'Disk {index}',
  'restore.preflight.systemStrong': 'This is the disk Windows is running from.',
  'restore.preflight.systemBody':
    ' A restore cannot run from inside a live Windows session — the system volume cannot be unlocked for writing, so it would fail (and could leave the disk partially written).',
  'restore.preflight.chooseHow': 'Choose how to continue:',
  'restore.preflight.mediaStep1Before': 'Build a bootable recovery stick under ',
  'restore.preflight.mediaStep1Strong': 'Media',
  'restore.preflight.mediaStep1After': '.',
  'restore.preflight.mediaStep2': 'Boot this machine from that stick.',
  'restore.preflight.mediaStep3':
    'Run the restore from the wizard it starts — nothing in Windows is running then, so the disk can be written.',
  'restore.preflight.stagingNote': 'Staging the restore for the reboot into recovery…',
  'restore.preflight.stagedBody':
    'Staged. On the next restart the PC boots once into the OPBS recovery environment and the restore runs there automatically — you can cancel it within the first 10 seconds of that boot. The result is reported the next time OPBS starts.',
  'restore.preflight.bitLockerSuspended':
    'BitLocker protection is suspended for one boot so the restore can write the volume.',
  'restore.preflight.restarting': 'Restarting…',
  'restore.preflight.stagedCollapsed':
    'A restore is staged — it will run automatically on the next restart.',
  'restore.preflight.partitionCount': 'Target disk already has {count} partition(s).',
  'restore.preflight.overwriteExisting': ' Restoring overwrites the existing data in place.',
  'restore.preflight.partialWrite':
    ' This restore writes only the {count} selected partition(s) back to their original offsets — the partition table and any partitions you did not select are left untouched.',
  'restore.preflight.selectedWord': 'selected',
  'restore.preflight.writeTableScheme':
    "This restore writes a fresh {scheme} partition table, erasing the target disk's current layout.",
  'restore.preflight.targetFileExists':
    'A virtual disk file already exists at this path — restoring overwrites its contents.',
  'restore.preflight.sameDisk':
    'Target disk matches the disk the image was captured from. Restoring overwrites the source.',
  'restore.preflight.encryptedPassphrase':
    'This image is encrypted. Enter the passphrase to restore it.',

  'restore.options.incremental': 'Include incremental deltas up to this image',
  'restore.options.clearFreeSpace': 'Clear free space after restore',
  'restore.options.clearHint':
    "Zeroes every block not in the image so files created after the backup cannot survive (even with recovery tools). This writes the target's whole free space and can take hours on slow drives — uncheck for a much faster restore that skips the cleaning.",
  'restore.options.passphraseLabel': 'Image Passphrase:',
  'restore.options.passphraseChecked':
    'Checked on the previous step and used for this restore. Go Back to change it.',
  'restore.options.passphraseMissing':
    'No passphrase has been checked yet. Go Back and enter it before starting.',
  'restore.ack.full': 'Yes, I understand {detail}',
  'restore.ack.virtualDisk':
    'the virtual disk file will be overwritten and existing data in it will be lost.',
  'restore.ack.writeTable':
    'the target disk will be permanently overwritten and existing data will be lost.',
  'restore.ack.partitions':
    'the selected partitions will be overwritten with the image contents.',
  'restore.summary.sourceImage': 'Source Image: {path}',
  'restore.summary.target': '{label}: {target} ({size})',
  'restore.summary.targetVirtualDisk': 'Target Virtual Disk',
  'restore.summary.targetDisk': 'Target Disk',
  'restore.summary.partitions': 'Partitions to Restore: {count}',
  'restore.summary.requiredSpace': 'Required Space: {size}',
  'restore.summary.clearFreeSpace': 'Clear free space: {value}',
  'restore.summary.clearYes': 'Yes (slower, thorough)',
  'restore.summary.clearNo': 'No (fast)',
  'restore.system.hintBefore':
    'A restore cannot run from inside Windows onto this disk, so that button offers the way that can: the restore is staged and runs in the recovery environment after one restart. Your options above go with it. To use the recovery media instead, go',
  'restore.system.hintBackStrong': ' Back',
  'restore.system.hintAfter': ' and choose “Boot from recovery media instead”.',

  'restore.progress.phase': 'Phase: {phase}',
  'restore.progress.percent': 'Progress: {percent}%',
  'restore.progress.current': 'Current: {partition}',
  'restore.progress.bytes': '{done} of {total}',
  'restore.progress.speed': 'Speed: {speed}',
  'restore.progress.eta': 'ETA: {duration}',
  'restore.progress.lockedNote':
    'The target volume is locked and temporarily hidden from Explorer while the write runs — it reappears when the restore finishes. This is normal.',
  'restore.progress.cancel': 'Cancel Restore',

  'restore.complete.cloneSuccess':
    'The disk has been cloned successfully from the backup image.',
  'restore.complete.systemSuccess': 'Your system has been restored successfully!',
  'restore.complete.restoreSuccess': 'Restore completed successfully!',
  'restore.complete.restartRequired': 'Please restart your computer to complete the process.',
  'restore.complete.noRestart':
    'No restart is required for this drive. The restored volumes are ready — open them in File Explorer or Disk Management.',
  'restore.complete.wrote': 'Wrote {size}{targets}{duration}.',
  'restore.complete.wroteTargets': ' to {count} partition(s)',
  'restore.complete.wroteDuration': ' in {seconds}s',
  'restore.complete.cleared':
    'Cleared {count} free-space block(s) that were not in the image, so files created after the backup are gone.',
  'restore.complete.cacheHint':
    'If a file still appears in Explorer, eject the drive and plug it back in (or reboot) so Windows drops its cache.',
  'restore.complete.warnings': 'Warnings',
  'restore.complete.drillFailures': 'Restore drill reported failures',

  // Config Builder
  'config.title': 'Config Builder',
  'config.intro.before': 'Build job configuration files for the headless CLI (',
  'config.intro.after':
    '), Windows scheduled tasks and staged WinPE restores. The preview updates as you type — copy it or save it as a file.',
  'config.tab.backup': 'Backup',
  'config.tab.restore': 'Restore',
  'config.tab.clone': 'Clone',
  'config.tab.drill': 'Drill',
  'config.tab.schedule': 'Schedule',

  'config.filter.json': 'JSON files',
  'config.filter.opbs': 'OPBS images',
  'config.filter.all': 'All files',
  'config.filter.backupImages': 'Backup images',
  'config.filter.macrium': 'Macrium Reflect images',
  'config.filter.virtualDisks': 'Virtual disks',

  'config.common.loadingDisks': 'Loading disks…',
  'config.common.selectDisk': 'Select a disk…',
  'config.common.diskOption': 'Disk {index} — {model} ({size})',
  'config.common.noPartitions': 'No partitions found on Disk {index}.',
  'config.common.partition': 'Partition {index}',
  'config.common.partitionSystem': 'system',
  'config.common.partitionBoot': 'boot',
  'config.common.unknown': 'Unknown',
  'config.common.imagePartition': 'Partition {index} · {size} · {fs}',
  'config.common.selectAll': 'Select all',
  'config.common.clear': 'Clear',
  'config.common.browse': 'Browse…',
  'config.common.sourceDisk': 'Source disk',
  'config.common.targetDisk': 'Target disk',
  'config.common.partitionsToImage': 'Partitions to image',
  'config.common.partitionsToRestore': 'Partitions to restore',
  'config.common.partitionsToClone': 'Partitions to clone',
  'config.common.partitionsToDrill': 'Partitions to drill',
  'config.common.partitionTable': 'Partition table',
  'config.common.defaultAuto': 'Default (auto)',
  'config.common.imageFile': 'Image file',
  'config.common.imagePlaceholder': 'D:\\OPBS\\opbs-disk0-….opbs',
  'config.common.destinationPlaceholder': 'D:\\OPBS',
  'config.common.verifyBeforeWrite': 'Verify the image before writing',
  'config.common.usedBlocksOnly': 'Used blocks only (skip free space, NTFS)',
  'config.common.threads': 'Threads (0 = sync)',
  'config.common.scratchTargetDisk': 'Scratch target disk',

  'config.backup.destination': 'Destination folder',
  'config.backup.chooseDestination': 'Choose backup destination',
  'config.backup.imageName': 'Image name (optional)',
  'config.backup.imageNamePlaceholder': 'opbs-disk0 (timestamped when empty)',
  'config.backup.compression': 'Compression',
  'config.backup.compressionZstd': 'zstd (recommended)',
  'config.backup.compressionDeflate': 'deflate',
  'config.backup.level': 'Level (0–9)',
  'config.backup.advanced': 'Advanced options',
  'config.backup.readLanes': 'Read lanes (experimental)',
  'config.backup.vssConsistency': 'VSS snapshot consistency',
  'config.backup.vssApplication': 'Application-consistent (default)',
  'config.backup.vssCrash': 'Crash-consistent (faster, skips writers)',
  'config.backup.usnJournal': 'USN journal (incremental changed-block tracking)',
  'config.backup.usnThreshold': 'USN full-scan threshold (%)',
  'config.backup.usnNoLimit': 'No limit',
  'config.backup.resume': 'Resume an interrupted image if present',
  'config.backup.baseImage': 'Incremental base image (optional)',
  'config.backup.baseImagePlaceholder': 'D:\\OPBS\\previous-image.opbs',
  'config.backup.passphrase': 'Encryption passphrase (optional)',
  'config.backup.passphrasePlaceholder': 'Empty = no encryption',
  'config.backup.passphraseAria': 'Encryption passphrase',
  'config.backup.passphraseConfirmAria': 'Confirm encryption passphrase',

  'config.restore.target': 'Target',
  'config.restore.physicalDisk': 'Physical disk',
  'config.restore.virtualDisk': 'Virtual disk (VHD / VHDX)',
  'config.restore.vhdFile': 'Virtual disk file',
  'config.restore.vhdPlaceholder': 'D:\\VMs\\restore-target.vhdx',
  'config.restore.sizeGb': 'Size (GB)',
  'config.restore.type': 'Type',
  'config.restore.dynamic': 'Dynamic (grows as data is written)',
  'config.restore.fixed': 'Fixed (pre-allocates the full size)',
  'config.restore.sizeHint':
    'The size is only used when the file has to be created — an existing file\'s capacity is used as-is.',
  'config.restore.noPartitionsInImage': 'No partitions found in this image.',
  'config.restore.couldNotRead': 'Could not read that image.',
  'config.restore.pickImage': 'Pick an image file to list its partitions.',
  'config.restore.applyDeltas': 'Apply delta chain (restore the newest state)',
  'config.restore.writeTable': 'Write the partition table (uncheck to write raw blocks only)',
  'config.restore.verifyAfter': 'Verify after restore (read back every block and compare CRCs)',
  'config.restore.sameDisk': 'Acknowledge same-disk restore (overwrites the disk the image came from)',
  'config.restore.passphrase': 'Image passphrase (if encrypted)',
  'config.restore.passphraseAria': 'Image passphrase',

  'config.clone.writeTable': 'Write the partition table (uncheck to copy raw blocks only)',
  'config.clone.sameDisk': 'Acknowledge same-disk clone (target is the source disk)',

  'config.drill.applyDeltas': 'Apply delta chain',
  'config.drill.hint':
    'The drill always validates the filesystems after writing — it exits 0 only when the restore and the validation both pass.',

  'config.schedule.taskType': 'Task type',
  'config.schedule.modeBackup': 'Backup (runs a config.json elevated)',
  'config.schedule.modeVerify': 'Verify images in a directory',
  'config.schedule.modeDrill': 'Restore drill on a scratch disk',
  'config.schedule.taskName': 'Task name',
  'config.schedule.taskNamePlaceholder': 'OPBS nightly',
  'config.schedule.configFile': 'Config file',
  'config.schedule.configPlaceholder': 'D:\\configs\\job-backup.json',
  'config.schedule.imageDir': 'Image directory',
  'config.schedule.chooseDir': 'Choose image directory',
  'config.schedule.scope': 'Scope',
  'config.schedule.newest': 'Newest image only',
  'config.schedule.all': 'All images',
  'config.schedule.trigger': 'Trigger',
  'config.schedule.daily': 'Daily at a time',
  'config.schedule.login': 'At login',
  'config.schedule.time': 'Time (HH:MM)',
  'config.schedule.runAs': 'Run as',
  'config.schedule.runDefault': 'Default (highest privileges)',
  'config.schedule.runSystem': 'SYSTEM account (--as-system)',
  'config.schedule.runUser': 'Current user, no elevation (--run-as-user)',
  'config.schedule.hint':
    'The task runs the headless CLI directly — no UAC prompt at run time. Run the command below in an elevated prompt to register it',
  'config.schedule.hintBackup': '— build the config file first in the Backup tab.',
  'config.schedule.hintEnd': '.',

  'config.preview.command': 'Command',
  'config.preview.json': 'JSON preview',
  'config.missing.prefix': 'Still needed: ',
  'config.missing.separator': ', ',
  'config.missing.sourceDisk': 'source disk',
  'config.missing.partitions': 'partitions',
  'config.missing.destination': 'destination',
  'config.missing.passphrase': 'passphrase re-entry matching the passphrase',
  'config.missing.imagePath': 'image path',
  'config.missing.targetDisk': 'target disk',
  'config.missing.virtualDiskFile': 'virtual disk file',
  'config.missing.taskName': 'task name',
  'config.missing.configFile': 'config file',
  'config.missing.imageDirectory': 'image directory',
  'config.missing.scratchDisk': 'scratch disk',
  'config.missing.runTime': 'run time',

  'config.action.load': 'Load…',
  'config.action.saveAs': 'Save as…',
  'config.action.copyCommand': 'Copy command',
  'config.action.copyJson': 'Copy JSON',

  'config.message.loaded': 'Loaded {path}',
  'config.message.loadFailed': 'Could not load config: {error}',
  'config.message.saved': 'Saved {path}',
  'config.message.saveFailed': 'Could not save config: {error}',
  'config.message.copiedCommand': 'Command copied to clipboard',
  'config.message.copiedJson': 'JSON copied to clipboard',
  'config.message.copyFailed': 'Could not copy: {error}',
  'config.message.passphraseMismatch': 'Passphrases do not match — re-enter to confirm.'
} as const;

/** Every message key the app can ask for. */
export type MessageKey = keyof typeof en;

/** A complete catalog. English is the only complete one today. */
export type MessageCatalog = Record<MessageKey, string>;

/** A translation file may cover any subset of keys. */
export type PartialMessageCatalog = Partial<MessageCatalog>;
