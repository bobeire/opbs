/**
 * English source catalog for the Electron main process.
 *
 * The renderer catalog cannot be imported here: `tsconfig.main.json` pins
 * `rootDir` to `src/main`, and renderer strings are bundled into the Vite
 * chunks. This catalog therefore covers main-process UI only — native menus,
 * dialogs, notifications and Explorer verbs. Product names, CLI flags, log
 * lines and engine error text stay untranslated.
 *
 * Keys use the same `area.thing` shape and `{name}` placeholders as the
 * renderer catalog so translators see one consistent convention.
 */
export const en = {
  'main.menu.file': 'File',
  'main.menu.newBackup': 'New Backup',
  'main.menu.restore': 'Restore',
  'main.menu.browseFiles': 'Browse Files',
  'main.menu.help': 'Help',
  'main.menu.about': 'About OPBS',
  'main.menu.website': 'Website',
  'main.menu.checkForUpdates': 'Check for updates',

  'main.quit.keepOpen': 'Keep OPBS open',
  'main.quit.quitAnyway': 'Quit anyway',
  'main.quit.title': 'Operation in progress',
  'main.quit.message': 'An operation is still running.',
  'main.quit.detail':
    'Closing OPBS now may stop it. Keep the window open until it finishes, or quit anyway.',

  'main.about.windowTitle': 'About OPBS',
  'main.about.version': 'Version {version}',
  'main.about.description':
    'Disk imaging and backup tool with Macrium&nbsp;Reflect compatibility, scheduled backups, cloud storage support, and read-only image browsing.',
  'main.about.copyright': '© {year} RHITCS',

  'main.dialog.exportSettings': 'Export OPBS settings',
  'main.dialog.importSettings': 'Import OPBS settings',
  'main.dialog.saveLog': 'Save OPBS log',

  'main.notify.warningSuffix': ' with {count} warning(s)',
  'main.notify.moreSuffix': ' (+{count} more)',
  'main.notify.unknownError': 'Unknown error',

  'main.notify.backup.titleSuccess': 'OPBS backup completed',
  'main.notify.backup.titleFailure': 'OPBS backup failed',
  'main.notify.backup.bodySuccess': 'Backup completed{warnings} — {bytes} written.',

  'main.notify.restore.titleSuccess': 'OPBS restore completed',
  'main.notify.restore.titleFailure': 'OPBS restore failed',
  'main.notify.restore.bodySuccess':
    'Restore completed{warnings} — {targets} target(s), {bytes} written.',

  'main.dialog.saveVmDisk': 'Save VM disk',
  'main.dialog.vmDiskFilter': 'Virtual disk (VHDX/VHD)',
  'main.notify.vmDisk.titleSuccess': 'OPBS VM disk ready',
  'main.notify.vmDisk.titleFailure': 'OPBS VM disk conversion failed',
  'main.notify.vmDisk.bodySuccess': 'VM disk ready{warnings} - {bytes} written to {path}.',

  'main.notify.clone.titleSuccess': 'OPBS clone completed',
  'main.notify.clone.titleFailure': 'OPBS clone failed',
  'main.notify.clone.bodySuccess': 'Clone completed{warnings} — {targets} target(s), {bytes} copied.',

  'main.notify.fileBackup.titleSuccess': 'OPBS file backup completed',
  'main.notify.fileBackup.titleSuccessDryRun': 'OPBS file backup dry run completed',
  'main.notify.fileBackup.titleFailure': 'OPBS file backup failed',
  'main.notify.fileBackup.bodySuccess':
    'File backup{dryRun} completed{warnings} — {bytes} read, {files} file(s).',
  'main.notify.fileBackup.dryRunSuffix': ' dry run',
  'main.notify.fileBackup.failureFallback': 'File backup did not complete',

  'main.notify.fileRestore.titleSuccess': 'OPBS file restore completed',
  'main.notify.fileRestore.titleFailure': 'OPBS file restore failed',
  'main.notify.fileRestore.bodySuccess':
    'File restore completed{warnings} — {count} file(s) restored to {target}.',

  'main.notify.scheduled.titleSuccess': 'OPBS completed',
  'main.notify.scheduled.titleFailure': 'OPBS failed',
  'main.notify.scheduled.bodySuccess': '{name} finished writing {mb} MB to {dir}',
  'main.notify.scheduled.bodyFailure': '{name} failed: {error}',
  'main.notify.scheduled.retryingTitle': 'OPBS scheduled backup retrying',
  'main.notify.scheduled.retryingBody':
    '{name} failed and will be retried ({attempt}/{max}) in {minutes} min: {message}',

  'main.notify.verify.title': 'OPBS verification FAILED',
  'main.notify.verify.body':
    '{count} image(s) failed verification in {dir}. Restore may be impossible.',

  'main.notify.scrub.title': 'OPBS scrub FAILED',
  'main.notify.scrub.body':
    '{count} image(s) still failed scrub in {dir} after {repaired} parity repair(s). Restore may be impossible.',

  'main.notify.migrateDrill.title': 'OPBS migration drill FAILED',
  'main.notify.migrateDrill.body': 'Migration plan drill for {name} failed: {error}',

  'main.notify.imageProtection.title': 'OPBS image protection FAILED',
  'main.notify.imageVerify.title': 'OPBS image verification FAILED',

  'main.notify.headlessVerify.title': 'OPBS Verification',
  'main.notify.headlessVerify.ok': 'Verified: {blocks} block(s) checked OK.',
  'main.notify.headlessVerify.failedDetailed': 'Verification failed: {error}.',
  'main.notify.headlessVerify.failed': 'Verification failed: {error}',
  'main.notify.headlessVerify.noFrameData': 'no frame data in the image',
  'main.notify.headlessVerify.encrypted':
    'This image is encrypted. Open it in OPBS to verify with a passphrase.',
  'main.notify.headlessVerify.unreadable': 'Could not read the image: {error}',

  'main.notify.drill.fsValidationFailed': 'filesystem validation failed',
  'main.notify.drill.restoreFailed': 'restore failed',

  'main.shell.fileType': '{product} Disk Image',
  'main.shell.openVerb': 'Browse with OPBS',
  'main.shell.browseVerb': 'Browse files with OPBS',
  'main.shell.mountVerb': 'Mount with OPBS',
  'main.shell.restoreVerb': 'Restore with OPBS',
  'main.shell.verifyVerb': 'Verify with OPBS',
  'main.shell.unmountDriveVerb': 'Unmount OPBS image drive',

  'main.driveMenu.title': 'OPBS',
  'main.driveMenu.notMounted': 'No OPBS image is mounted on drive {drive}.'
} as const;

/** Every main-process message key. */
export type MessageKey = keyof typeof en;
