import { autoUpdater } from 'electron-updater';
import { app, BrowserWindow, shell } from 'electron';
import { logger } from './logger';
import { isPortableBuild } from './portable-runtime';
import { clearPortableUpdaterCache, releasePageUrl } from './portable';

const GITHUB_OWNER = 'bobeire';
const GITHUB_REPO = 'opbs';

let updaterWindow: BrowserWindow | null = null;
let checking = false;
// True only while an explicit check (button/menu) is in flight, so the UI can
// distinguish user-initiated feedback ("You're up to date") from silent
// startup checks.
let manualRequested = false;

function send(status: string, payload?: unknown): void {
  updaterWindow?.webContents.send('update-status', { status, ...(payload ?? {}) });
}

function enabled(): boolean {
  // app.getName() returns the package.json `name` ("opbs"), not the
  // electron-builder productName, so compare case-insensitively.
  // Works in dev too (packaged builds and dev both need to be able
  // to check for updates - only the auto-install is deferred).
  return app.getName().toLowerCase() === 'opbs';
}

export function initAutoUpdater(window: BrowserWindow, startupCheck: boolean): void {
  updaterWindow = window;

  if (!enabled()) {
    logger.info('Auto-update disabled (dev mode)');
    return;
  }

  // Portable ZIP/SFX copies share the installed build's files and update
  // config, but must never download and run the NSIS installer (issue #35).
  // They only check for a newer version and link to its release page; any
  // cached installer from an older build is removed so it cannot run either.
  const portable = isPortableBuild();
  if (portable) {
    const cleared = clearPortableUpdaterCache();
    logger.info(
      'Portable build detected - updates only link to the releases page' +
        (cleared ? ' (removed cached Windows update files)' : '')
    );
  }

  autoUpdater.setFeedURL({
    provider: 'github',
    owner: GITHUB_OWNER,
    repo: GITHUB_REPO
  });
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = !portable;

  autoUpdater.on('checking-for-update', () => {
    logger.info('Checking for updates.');
    send('checking', { manual: manualRequested });
  });
  autoUpdater.on('update-available', (info) => {
    logger.info('Update available', info.version);
    if (isPortableBuild()) {
      send('portable-available', { version: info.version, url: releasePageUrl(info.version) });
      return;
    }
    send('available', { version: info.version });
    // Auto-download the update.
    void autoUpdater.downloadUpdate().catch((err) => {
      logger.error('Update download failed', err);
    });
  });
  autoUpdater.on('update-not-available', (info) => {
    logger.info('No update available', info?.version);
    send('not-available', { version: info?.version, manual: manualRequested });
  });
  autoUpdater.on('update-downloaded', (info) => {
    if (isPortableBuild()) {
      logger.warn('Ignoring a downloaded Windows update in a portable build');
      return;
    }
    logger.info('Update downloaded', info.version);
    send('downloaded', { version: info.version });
  });
  autoUpdater.on('error', (err) => {
    logger.error('Auto-update error', err);
    // In dev the check always fails (no app-update.yml) - keep that silent so
    // the toast isn't on every launch; packaged builds surface it.
    if (app.isPackaged) {
      send('error', { message: err instanceof Error ? err.message : String(err) });
    }
  });

  if (startupCheck) {
    void autoUpdater.checkForUpdates().catch((err) => {
      logger.warn('Initial update check failed', err);
    });
  } else {
    // Settings <-> Startup: never contact GitHub on our own. Listeners above
    // stay armed so the manual "Check for updates" button is unaffected.
    logger.info('Startup update check disabled in Settings - manual checks only');
  }
}

export async function checkForUpdates(): Promise<boolean> {
  if (checking) return false;
  if (!enabled()) return false;
  checking = true;
  manualRequested = true;
  try {
    // electron-updater emits checking/available/not-available/error before the
    // awaited promise settles, so events raised during this call still see the
    // manual flag.
    await autoUpdater.checkForUpdates();
    return true;
  } catch (err) {
    logger.error('Manual update check failed', err);
    return false;
  } finally {
    checking = false;
    manualRequested = false;
  }
}

/** Install a downloaded update. Refused for portable copies. */
export function quitAndInstall(): boolean {
  if (isPortableBuild()) {
    logger.warn('Refusing to install an update in a portable build');
    return false;
  }
  autoUpdater.quitAndInstall();
  return true;
}

/** Open the GitHub release page for a version (or the latest releases page). */
export async function openUpdateReleasePage(version?: string): Promise<boolean> {
  const url = releasePageUrl(version);
  try {
    await shell.openExternal(url);
    logger.info(`Opened update release page: ${url}`);
    return true;
  } catch (err) {
    logger.error('Failed to open update release page', err);
    return false;
  }
}
