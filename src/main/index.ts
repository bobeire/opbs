import { app, BrowserWindow, ipcMain, dialog, shell, nativeImage, Menu, Notification, nativeTheme, screen } from 'electron';
import path from 'path';
import * as os from 'os';
import * as crypto from 'crypto';
import * as fs from 'fs';
import { DiskEnumerator } from './utils/disk-enumerator';
import { BackupManager } from './backup/manager';
import { RestoreManager } from './restore/manager';
import { BackupScheduler } from './backup/scheduler';
import { SettingsManager, normalizeInterfaceMode } from './utils/settings-manager';
import type { JobPriority } from './utils/process-priority';
import type { SnapshotHooksSpec } from './imaging/snapshot-hooks';
import type { SnapshotAdapterSpec } from './imaging/snapshot-adapters';
import type { DatabaseScanMode } from './backup/database-footprints';
import { logger } from './utils/logger';
import { initAutoUpdater, checkForUpdates, quitAndInstall, openUpdateReleasePage } from './utils/auto-updater';
import { discoverNetworkMachines, enumerateShares, testNetworkDestination } from './utils/network';
import { ImagingEngine } from './imaging/backup-engine';
import { RestoreEngine } from './imaging/restore-engine';
import { defaultVmDiskOutputPath, planVmDiskConversion } from './imaging/vm-disk';
import { materializeImageFromCloud, isCloudImageLocation } from './imaging/cloud-restore';
import { CloneEngine } from './imaging/clone-engine';
import { CloneManager } from './clone/manager';
import { dispatchHelperJob } from './helper/job-runner';
import { launchElevatedJob } from './helper/launcher';
import { loadNative } from './utils/native-loader';
import type { VssJob, VssJobResult } from './utils/vss';
import { winfspAvailable, winfspLoadNote } from './imaging/mount-manager';
import { applyRetention, planRetention, scanBackupDirectory, groupIntoChains } from './backup/retention';
import { checkDiskHealth } from './utils/disk-health';
import { toDiskIndex, toChkdskVolume } from './utils/input-guard';
import { runCli } from './cli';
import { runMigrateCli, cancelMigrateCli, isMigrateCliBusy, type MigrateCliSource } from './imaging/migrate/cli-runner';
import { openMigrateSource } from './imaging/migrate/source';
import { listProfileNames } from './imaging/migrate/inventory';
import { isElevatedSync } from './imaging/migrate/identity';
import { readMigrateDrillHistory } from './utils/migrate-drill-history';
import { readImageInfo, verifyImage, CIPHER_NONE, clearImageInfoCache } from './imaging/image-format';
import { openAnyBrowse as fsOpenBrowseAny, listDirectory, detectPartitionFilesystem, listLvmBrowsePartitions, BrowseSession, ExtractProblem } from './imaging/fs/file-browse';
import { runExtractionInWorker, RunningExtraction } from './imaging/fs/extract-runner';
import { detectMacriumFormat, readMacriumImage, macriumJobKey, closeImageFds, closeImageFdsExcept, cachedImageFdPaths, clearMacriumInfoCache } from './imaging/mrimg';
import { locateAdk, peArchForProcess } from './utils/adk';
import { createRecoveryMedia, resolveNodeExe, MediaCreateOptions } from './utils/winpe-media';
import {
  stageRecoveryRestore,
  cleanupRecovery,
  readRecoveryStatus,
  rebootToRecovery,
  type RecoveryStageConfig
} from './recovery/winre-recovery';
import { installAdkExe } from './utils/adk-install';
import { installNodeRuntime } from './utils/node-install';
import { installWinfsp } from './utils/winfsp-install';
import { S3Store, resolveS3Config, buildObjectLock } from './utils/s3';
import { SftpStore, resolveSftpConfig } from './utils/sftp';
import { FtpStore, resolveFtpConfig } from './utils/ftp';
import { WebDavStore, resolveWebDavConfig } from './utils/webdav';
import { OneDriveStore, resolveOneDriveConfig, signInOneDrive } from './utils/onedrive';
import { GDriveStore, resolveGDriveConfig, signInGDrive } from './utils/gdrive';
import { oneDriveProfileFrom, gDriveProfileFrom } from './utils/cloud-profiles';
import { collectDoctorReport } from './utils/doctor';
import { getRecentDestinations, addRecentDestination } from './utils/recent';
import { destinationHealth } from './utils/destination-health';
import { normalizeBackupLocation, isNonFilesystemLocation } from './utils/location';
import { initErrorReporter, setErrorReporting } from './utils/error-reporter';
import { resolveImageChain } from './imaging/restore-engine';
import { registerFileAssociations, unregisterFileAssociations, parseFileActionArgs, FileAction } from './utils/file-associations';
import { registerDriveMenu, unregisterDriveMenu, parseUnmountDriveArg } from './utils/drive-menu';
import { parseOpenPageArg, type OpenPage } from './utils/startup-nav';
import { sanitizeWindowState, WINDOW_MIN_WIDTH, WINDOW_MIN_HEIGHT } from './utils/window-state';
import { readDrillHistory } from './utils/drill-history';
import { sweepStaleJobDirs } from './utils/job-dir-sweep';
import { compactChain, type CompactProgress } from './imaging/compact-engine';
import { compactCloudChain } from './imaging/cloud-compact';
import {
  clipForNotification,
  failureMessageFromResult,
  formatNotificationBytes,
  notifyOperationResult
} from './utils/operation-notify';
import { sendTestEmail } from './utils/email-notify';
import type { CloneJobResult, JobResult, RestoreJobResult } from './imaging/imaging-job';
import type { FileBackupResult, FileRestoreResult } from './files/types';
import { BrowseSessionCache } from './imaging/fs/browse-session-cache';
import { setMainLanguage, t } from './i18n';

const HELPER_FLAG = '--opbs-helper';
/** Matches electron-builder's `build.appId` so Windows attributes toasts to
 *  the OPBS Start-menu shortcut instead of showing `electron.app.opbs`. */
const APP_USER_MODEL_ID = 'com.rhitcs.opbs';

let mainWindow: BrowserWindow | null = null;
let aboutWindow: BrowserWindow | null = null;

const diskEnumerator = new DiskEnumerator();
const imagingEngine = new ImagingEngine(diskEnumerator);
const backupManager = new BackupManager(imagingEngine);
const restoreManager = new RestoreManager(new RestoreEngine(diskEnumerator));
const cloneManager = new CloneManager(new CloneEngine(diskEnumerator));
const settingsManager = new SettingsManager();
const scheduler = new BackupScheduler(backupManager, settingsManager);

/** OS languages, most preferred first, for the "System default" setting. */
function currentSystemLanguages(): string[] {
  try {
    return app.getPreferredSystemLanguages?.() ?? [app.getLocale()];
  } catch {
    return [];
  }
}

// Set once the user confirms quitting with an operation in flight, so the
// confirmation is not shown twice during the resulting app.quit().
let forceQuit = false;
let quitPromptOpen = false;

function isOperationRunning(): boolean {
  return (
    backupManager.running ||
    restoreManager.running ||
    cloneManager.running ||
    isMigrateCliBusy()
  );
}

/**
 * Block a window close or app quit while a destructive job is in flight.
 * Returns true when the caller must cancel the event; the confirmation is
 * shared between the window X button and File > Quit so neither path can
 * silently kill a running backup/restore/clone/migrate.
 */
function guardQuit(event: Electron.Event): boolean {
  if (forceQuit || !isOperationRunning()) return false;
  event.preventDefault();
  if (quitPromptOpen) return true;
  quitPromptOpen = true;
  const options: Electron.MessageBoxOptions = {
    type: 'warning',
    buttons: [t('main.quit.keepOpen'), t('main.quit.quitAnyway')],
    defaultId: 0,
    cancelId: 0,
    title: t('main.quit.title'),
    message: t('main.quit.message'),
    detail: t('main.quit.detail')
  };
  const prompt = mainWindow
    ? dialog.showMessageBox(mainWindow, options)
    : dialog.showMessageBox(options);
  void prompt
    .then(({ response }) => {
      quitPromptOpen = false;
      if (response === 1) {
        forceQuit = true;
        app.quit();
      }
    })
    .catch(() => {
      quitPromptOpen = false;
    });
  return true;
}

// Read-only image mounts: job launcher per mount id (cancel = unmount), with
// the drive letter once the mount is live (for the Explorer drive menu).
const mountLaunchers = new Map<string, { cancel(): void; mountPoint: string }>();

/**
 * Unmount requested from Explorer's drive context menu. The verb is shared by
 * every drive, so verify that an OPBS mount actually owns this letter.
 */
function unmountDriveFromMenu(drive: string): boolean {
  const wanted = drive.toUpperCase();
  for (const [id, launcher] of mountLaunchers) {
    if ((launcher.mountPoint ?? '').toUpperCase().startsWith(wanted)) {
      logger.info(`Unmount requested from Explorer for ${drive} (${id})`);
      launcher.cancel();
      return true;
    }
  }
  logger.warn(`Unmount requested from Explorer for ${drive}, but no OPBS mount is on that drive`);
  if (mainWindow) {
    void dialog.showMessageBox(mainWindow, {
      type: 'warning',
      title: t('main.driveMenu.title'),
      message: t('main.driveMenu.notMounted', { drive })
    });
  }
  return false;
}

/** Drop a finished mount; the Explorer drive menu goes with the last one. */
function releaseMount(id: string): void {
  mountLaunchers.delete(id);
  if (mountLaunchers.size === 0) {
    unregisterDriveMenu();
  }
}

// Explorer file-handler action (context-menu verb on an image): delivered to
// the renderer once it has loaded, or run headless for verify.
let pendingFileAction: FileAction | null = null;

// `--open-page <page>` startup flag: pulled by the renderer once its
// listeners are mounted (a push at did-finish-load could race React's mount).
let pendingOpenPage: OpenPage | null = null;

function notify(title: string, body: string): void {
  try {
    new Notification({ title, body }).show();
  } catch {
    // Notifications are best-effort (e.g. headless CLI mode).
  }
}

interface OperationNoticeLabels<T> {
  successTitle: string;
  failureTitle: string;
  successBody: (result: T) => string;
  /** Used when an IPC handler returns `{ ok: false }` instead of throwing. */
  failureBody?: (result: T) => string;
}

function operationErrorMessage(error: unknown): string {
  return clipForNotification(error instanceof Error ? error.message : String(error));
}

function warningSuffix(warnings: readonly string[] | undefined): string {
  return warnings && warnings.length > 0
    ? t('main.notify.warningSuffix', { count: warnings.length })
    : '';
}

function sendOperationNotice(
  kind: 'success' | 'failure',
  title: string,
  body: string
): void {
  void notifyOperationResult(settingsManager.getSettings().notifications, kind, title, body);
}

/** Announce the terminal outcome of an interactive GUI operation. */
function announceOperationResult<T>(labels: OperationNoticeLabels<T>, result: T): void {
  const failure = failureMessageFromResult(result);
  if (failure !== undefined) {
    sendOperationNotice(
      'failure',
      labels.failureTitle,
      labels.failureBody?.(result) ?? clipForNotification(failure)
    );
    return;
  }
  sendOperationNotice('success', labels.successTitle, labels.successBody(result));
}

function announceOperationFailure(title: string, error: unknown): void {
  sendOperationNotice('failure', title, operationErrorMessage(error));
}

/** Wrap throwing IPC handlers without letting a toast failure change the result. */
async function runInteractiveOperation<T>(
  labels: OperationNoticeLabels<T>,
  run: () => Promise<T>
): Promise<T> {
  try {
    const result = await run();
    announceOperationResult(labels, result);
    return result;
  } catch (error) {
    announceOperationFailure(labels.failureTitle, error);
    throw error;
  }
}

async function runHeadlessVerify(imagePath: string): Promise<void> {
  try {
    const result = await verifyImage(imagePath, undefined);
    notify(
      t('main.notify.headlessVerify.title'),
      result.ok
        ? t('main.notify.headlessVerify.ok', { blocks: result.blocksVerified })
        : t('main.notify.headlessVerify.failedDetailed', {
            error: result.error ?? t('main.notify.headlessVerify.noFrameData')
          })
    );
  } catch (error) {
    notify(
      t('main.notify.headlessVerify.title'),
      t('main.notify.headlessVerify.failed', {
        error: error instanceof Error ? error.message : String(error)
      })
    );
  }
}

function deliverFileAction(action: FileAction): void {
  const imagePath = action.imagePath;
  if (action.verb === 'verify') {
    try {
      const info = readImageInfo(imagePath);
      if (info.header.cipherId !== CIPHER_NONE) {
        notify(
          t('main.notify.headlessVerify.title'),
          t('main.notify.headlessVerify.encrypted')
        );
        mainWindow?.webContents.send('open-image', { verb: 'browse', imagePath });
        return;
      }
    } catch (error) {
      notify(
        t('main.notify.headlessVerify.title'),
        t('main.notify.headlessVerify.unreadable', {
          error: error instanceof Error ? error.message : String(error)
        })
      );
    }
    void runHeadlessVerify(imagePath);
    return;
  }
  mainWindow?.webContents.send('open-image', { verb: action.verb, imagePath });
}

function queueFileAction(action: FileAction): void {
  if (mainWindow && !mainWindow.webContents.isLoading()) {
    deliverFileAction(action);
    return;
  }
  pendingFileAction = action;
}

function browseCacheKey(imagePath: string, partitionIndex: number, secret?: string, luksSecret?: string): string {
  return `${imagePath}#${partitionIndex}${secret ? '#' + secret : ''}${luksSecret ? '#luks#' + luksSecret : ''}`;
}

function imageFileSignature(imagePath: string): string {
  try {
    const st = fs.statSync(imagePath);
    return `${st.size}:${st.mtimeMs}`;
  } catch {
    return '';
  }
}

interface BrowseCacheEntry {
  session: BrowseSession;
  /** size:mtime of the image chain head when the session was opened. */
  signature: string;
}

// One parsed filesystem at a time: a full NTFS MFT is hundreds of MB and the
// Browse view only shows one partition. Keeping every partition opened in a
// visit alive let memory grow with navigation alone (issue #12,
// RADAR_PRE_LEAK_64). Least recently used entries are dropped automatically.
const browseSessions = new BrowseSessionCache<BrowseCacheEntry>(1);

/** Log process memory so a field report about growth has numbers to compare. */
function logMemory(context: string): void {
  const usage = process.memoryUsage();
  const mb = (bytes: number): string => (bytes / 1024 / 1024).toFixed(1);
  logger.info(`Memory ${context}: heap ${mb(usage.heapUsed)} MB, rss ${mb(usage.rss)} MB`);
}

/**
 * Release every image handle and parse cache held by the GUI process.
 *
 * Usually the Browse view's unmount calls browse-close, but closing the window
 * while an image is open never runs that renderer cleanup. On Windows an open
 * USB-drive file handle blocks "Safely Remove Hardware" (issue #17), so the
 * main process releases its own handles explicitly when the window closes /
 * the app quits (and before a new backup), rather than relying on the renderer
 * or process teardown.
 */
function releaseBrowseResources(context: string): void {
  const openImageFds = cachedImageFdPaths();
  browseSessions.clear();
  closeImageFds();
  clearMacriumInfoCache();
  clearImageInfoCache();
  if (openImageFds.length > 0) {
    logger.info(
      `Released ${openImageFds.length} cached image handle(s) (${context}): ` +
        openImageFds.map((p) => path.basename(p)).join(', ')
    );
  }
  logMemory(context);
}

/** Refuse a partition that has nothing in it, with a message the user can act on. */
function assertPartitionBrowsable(imagePath: string, partitionIndex: number): void {
  if (!detectMacriumFormat(imagePath)) {
    const info = readImageInfo(imagePath);
    const partition = info.partitions.find((p) => p.partitionIndex === partitionIndex);
    if (partition && partition.size === 0) {
      throw new Error(`Partition ${partitionIndex} is empty (0 bytes) and cannot be browsed.`);
    }
  }
}

function openBrowseSession(
  imagePath: string,
  partitionIndex: number,
  passphrase?: string,
  luksPassphrase?: string
): BrowseSession {
  assertPartitionBrowsable(imagePath, partitionIndex);
  const cacheKey = browseCacheKey(imagePath, partitionIndex, passphrase, luksPassphrase);
  const signature = imageFileSignature(imagePath);
  const cached = browseSessions.get(cacheKey);
  if (cached && cached.signature === signature) {
    return cached.session;
  }
  // One browse session is kept at a time; release the image handles of the
  // previous one too, or its drive cannot be ejected while this view is open.
  closeImageFdsExcept(imagePath);
  if (cached) {
    logger.info(
      `browse: image changed (${cached.signature} -> ${signature || 'missing'}), reopening ${imagePath}#${partitionIndex}`
    );
    browseSessions.delete(cacheKey);
  }
  const session = fsOpenBrowseAny(imagePath, partitionIndex, passphrase, luksPassphrase);
  browseSessions.set(cacheKey, { session, signature: imageFileSignature(imagePath) });
  logMemory(`browse open ${path.basename(imagePath)}#${partitionIndex}`);
  return session;
}

function s3ProfileFromSettings() {
  const s3 = settingsManager.getSettings().cloud?.s3;
  if (!s3) return undefined;
  return {
    region: s3.region,
    accessKeyId: s3.accessKeyId,
    secretAccessKey: s3.secretAccessKey,
    bucket: s3.bucket,
    prefix: s3.prefix,
    endpoint: s3.endpoint || undefined,
    forcePathStyle: s3.forcePathStyle,
    objectLockMode: s3.objectLockMode || undefined,
    objectLockRetainDays: s3.objectLockMode ? s3.objectLockRetainDays : undefined
  };
}

function sftpProfileFromSettings() {
  const sftp = settingsManager.getSettings().cloud?.sftp;
  if (!sftp) return undefined;
  return {
    host: sftp.host,
    port: sftp.port,
    username: sftp.username,
    password: sftp.password || undefined,
    privateKey: sftp.privateKey || undefined,
    remotePath: sftp.remotePath
  };
}

function ftpProfileFromSettings() {
  const ftp = settingsManager.getSettings().cloud?.ftp;
  if (!ftp) return undefined;
  return {
    host: ftp.host,
    port: ftp.port,
    username: ftp.username,
    password: ftp.password || undefined,
    remotePath: ftp.remotePath,
    secure: ftp.secure
  };
}

function webdavProfileFromSettings() {
  const webdav = settingsManager.getSettings().cloud?.webdav;
  if (!webdav) return undefined;
  return {
    scheme: webdav.secure ? ('webdavs' as const) : ('webdav' as const),
    host: webdav.host,
    port: webdav.port,
    username: webdav.username,
    password: webdav.password || undefined,
    remotePath: webdav.remotePath
  };
}

function oneDriveProfileFromSettings() {
  return oneDriveProfileFrom(settingsManager.getSettings());
}

function gDriveProfileFromSettings() {
  return gDriveProfileFrom(settingsManager.getSettings());
}

function runAsHelper(args: string[], pipeName?: string): void {
  const [jobPath, resultPath, progressPath, cancelPath] = args;

  app.disableHardwareAcceleration();

  app.whenReady().then(async () => {
    logger.info('Elevated helper mode started');

    // Connect to the parent's pipe server (if available).
    let pipeClient: import('./utils/pipe-ipc').PipeClient | null = null;
    if (pipeName) {
      try {
        const { PipeClient } = await import('./utils/pipe-ipc');
        pipeClient = new PipeClient(pipeName);
        await pipeClient.connect();
        pipeClient.send({ type: 'started' });
        logger.info(`Connected to parent pipe ${pipeName}`);
      } catch (pipeError) {
        logger.warn(`Could not connect to pipe ${pipeName}, using file-based IPC: ${pipeError}`);
        pipeClient = null;
      }
    }

    try {
      await dispatchHelperJob(jobPath, resultPath, progressPath, cancelPath, undefined, pipeClient ?? undefined);
      // Send result through pipe before exiting.
      if (pipeClient?.isConnected && fs.existsSync(resultPath)) {
        try {
          const result = JSON.parse(fs.readFileSync(resultPath, 'utf-8'));
          pipeClient.send({ type: 'result', ...result });
        } catch { /* best-effort */ }
      }
      try { loadNative<{ closeAllHandles(): void }>().closeAllHandles(); } catch { /* best-effort */ }
      pipeClient?.close();
      app.exit(0);
    } catch (error) {
      logger.error('Helper job failed', error);
      try { loadNative<{ closeAllHandles(): void }>().closeAllHandles(); } catch { /* best-effort */ }
      const errorResult = {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
        cancelled: false,
        warnings: []
      };
      // Send error through pipe.
      if (pipeClient?.isConnected) {
        try { pipeClient.send({ type: 'result', ...errorResult }); } catch { /* best-effort */ }
      }
      // Also write result.json as fallback.
      try {
        if (!fs.existsSync(resultPath)) {
          fs.writeFileSync(resultPath, JSON.stringify(errorResult));
        }
      } catch (writeError) {
        logger.error('Failed to write helper failure result', writeError);
      }
      pipeClient?.close();
      app.exit(1);
    }
  });
}

function createWindow(): void {
  // Restore the geometry of the previous session (sanitized against the
  // displays that exist right now — a state from a vanished monitor falls
  // back to the default size).
  const savedState = sanitizeWindowState(
    settingsManager.getSettings().windowState,
    screen.getAllDisplays().map((display) => display.workArea)
  );
  mainWindow = new BrowserWindow({
    ...(savedState
      ? { x: savedState.x, y: savedState.y, width: savedState.width, height: savedState.height }
      : { width: 1200, height: 800 }),
    minWidth: WINDOW_MIN_WIDTH,
    minHeight: WINDOW_MIN_HEIGHT,
    title: 'OPBS — Open Pickle Backup System',
    icon: path.join(__dirname, process.platform === 'win32' ? '../resources/icon.ico' : '../resources/icon.png'),
    show: false,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js')
    }
  });
  if (savedState?.maximized) mainWindow.maximize();

  // Persist geometry once per session, on close: getNormalBounds() reports
  // the restore bounds even while maximized, so both are captured correctly.
  mainWindow.on('close', (event) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const bounds = mainWindow.getNormalBounds();
    settingsManager.updateSettings({
      windowState: { ...bounds, maximized: mainWindow.isMaximized() }
    });
    guardQuit(event);
  });

  // Show the window only once the first frame (the startup splash) is painted,
  // so no blank window flashes before the UI is ready. Hard fallback so a
  // renderer that never paints can't leave an invisible window behind.
  const showMainWindow = () => {
    if (mainWindow && !mainWindow.isVisible()) mainWindow.show();
  };
  mainWindow.on('ready-to-show', showMainWindow);
  setTimeout(showMainWindow, 10000);

  if (process.env.NODE_ENV === 'development') {
    mainWindow.loadURL('http://localhost:5173');
    mainWindow.webContents.openDevTools();
  } else {
    mainWindow.loadFile(path.join(__dirname, 'renderer/index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.webContents.once('did-finish-load', () => {
    if (pendingFileAction) {
      deliverFileAction(pendingFileAction);
      pendingFileAction = null;
    }
  });
}

function showAboutDialog(): void {
  if (aboutWindow) { aboutWindow.focus(); return; }
  const iconPath = path.join(__dirname, '../resources/icon.png');
  const icon = nativeImage.createFromPath(iconPath);
  const version = app.getVersion();
  const html = `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><title>${t('main.about.windowTitle')}</title>
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body { font-family: -apple-system, 'Segoe UI', sans-serif; background: #1e1e2e; color: #cdd6f4;
         display: flex; flex-direction: column; align-items: center; justify-content: center;
         height: 100vh; user-select: none; overflow: hidden; }
  .icon { width: 72px; height: 72px; margin-bottom: 12px; }
  .title { font-size: 22px; font-weight: 700; color: #f5c2e7; }
  .subtitle { font-size: 13px; color: #a6adc8; margin-top: 2px; }
  .version { font-size: 12px; color: #6c7086; margin-top: 10px; }
  .desc { font-size: 13px; color: #bac2de; text-align: center; margin: 14px 32px 0;
          line-height: 1.5; }
  a { color: #89b4fa; text-decoration: none; }
  a:hover { text-decoration: underline; }
  .link { font-size: 12px; margin-top: 16px; }
  .copy { font-size: 10px; color: #585b70; margin-top: 12px; }
</style>
</head>
<body>
  <img class="icon" src="${iconPath.replace(/\\/g, '\\\\')}" />
  <div class="title">OPBS</div>
  <div class="subtitle">Open Pickle Backup System</div>
  <div class="version">${t('main.about.version', { version })}</div>
  <div class="desc">${t('main.about.description')}</div>
  <div class="link"><a href="https://opbs.rhitcs.com">opbs.rhitcs.com</a></div>
  <div class="copy">${t('main.about.copyright', { year: new Date().getFullYear() })}</div>
</body>
</html>`;
  aboutWindow = new BrowserWindow({
    width: 420,
    height: 340,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    title: t('main.about.windowTitle'),
    icon,
    parent: mainWindow ?? undefined,
    modal: true,
    show: false,
    webPreferences: { nodeIntegration: false, contextIsolation: true }
  });
  aboutWindow.setMenuBarVisibility(false);
  aboutWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
  aboutWindow.webContents.on('will-navigate', (e, url) => {
    e.preventDefault();
    shell.openExternal(url);
  });
  const tmpFile = path.join(app.getPath('temp'), 'opbs-about.html');
  fs.writeFileSync(tmpFile, html, 'utf-8');
  aboutWindow.loadFile(tmpFile);
  aboutWindow.on('ready-to-show', () => aboutWindow?.show());
  aboutWindow.on('closed', () => { aboutWindow = null; });
}

function buildAppMenu(): void {
  const isMac = process.platform === 'darwin';
  const template: Electron.MenuItemConstructorOptions[] = [
    ...(isMac ? [{ role: 'appMenu' as const }] : []),
    {
      label: t('main.menu.file'),
      submenu: [
        { label: t('main.menu.newBackup'), click: () => mainWindow?.webContents.send('nav', 'backup') },
        { label: t('main.menu.restore'), click: () => mainWindow?.webContents.send('nav', 'restore') },
        { label: t('main.menu.browseFiles'), click: () => mainWindow?.webContents.send('nav', 'browse') },
        { type: 'separator' },
        isMac ? { role: 'close' as const } : { role: 'quit' as const }
      ]
    },
    { role: 'editMenu' },
    { role: 'viewMenu' },
    { role: 'windowMenu' },
    {
      label: t('main.menu.help'),
      submenu: [
        { label: t('main.menu.about'), click: () => showAboutDialog() },
        {
          label: t('main.menu.website'),
          click: () => void shell.openExternal('https://opbs.rhitcs.com')
        },
        {
          label: t('main.menu.checkForUpdates'),
          click: () => void checkForUpdates()
        }
      ]
    }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

/** Keep Electron's native UI (menus, prefers-color-scheme) in sync with the
 *  Appearance setting: 'system' follows the Windows theme. */
function syncNativeTheme(theme: unknown): void {
  nativeTheme.themeSource = theme === 'light' || theme === 'dark' ? theme : 'system';
}

function main(): void {
  if (process.platform === 'win32') {
    app.setAppUserModelId(APP_USER_MODEL_ID);
  }
  // Headless CLI mode: run the requested command and exit without a window.
  const cliIndex = process.argv.indexOf('--cli');
  if (cliIndex !== -1) {
    // Drop standalone `--` tokens: Electron's protocol-handler argv check
    // stops scanning at `--`, so users (and schedules) may place it before
    // URI-bearing args (`--remote s3://…`). It reaches us as a real token.
    const cliArgs = process.argv.slice(cliIndex + 1).filter((arg) => arg !== '--');
    app.disableHardwareAcceleration();
    app.whenReady().then(async () => {
      const code = await runCli(cliArgs);
      app.exit(code);
    });
    return;
  }

  const helperIndex = process.argv.indexOf(HELPER_FLAG);
  if (helperIndex !== -1) {
    const jobPath = process.argv[helperIndex + 1] ?? '';
    let resultPath = process.argv[helperIndex + 2] ?? '';
    let progressPath = process.argv[helperIndex + 3] ?? '';
    let cancelPath = process.argv[helperIndex + 4] ?? '';
    const pipeFlagIndex = process.argv.indexOf('--pipe', helperIndex);
    let pipeName: string | undefined = pipeFlagIndex !== -1 ? process.argv[pipeFlagIndex + 1] : undefined;

    // Compact form (used by the scheduled task, whose /TR is capped at 261
    // chars): only the job path is passed. The remaining paths and the pipe
    // name live in a sibling io.json written by the launcher.
    if (jobPath && !resultPath) {
      try {
        const ioPath = path.join(path.dirname(jobPath), 'io.json');
        const io = JSON.parse(fs.readFileSync(ioPath, 'utf-8')) as {
          resultPath?: string;
          progressPath?: string;
          cancelPath?: string;
          pipeName?: string;
        };
        resultPath = io.resultPath ?? path.join(path.dirname(jobPath), 'result.json');
        progressPath = io.progressPath ?? path.join(path.dirname(jobPath), 'progress.json');
        cancelPath = io.cancelPath ?? path.join(path.dirname(jobPath), 'cancel');
        pipeName = pipeName ?? io.pipeName;
      } catch {
        const dir = path.dirname(jobPath);
        resultPath = path.join(dir, 'result.json');
        progressPath = path.join(dir, 'progress.json');
        cancelPath = path.join(dir, 'cancel');
      }
    }
    runAsHelper([jobPath, resultPath, progressPath, cancelPath], pipeName);
    return;
  }

  // Headless association management (installer showApp/repair or manual tests).
  if (process.argv.includes('--register-file-associations')) {
    app.whenReady().then(() => {
      const result = registerFileAssociations();
      console.log(result.ok ? 'OK: file associations registered' : `FAILED: ${result.failures.join('; ')}`);
      app.exit(result.ok ? 0 : 1);
    });
    return;
  }
  if (process.argv.includes('--unregister-file-associations')) {
    app.whenReady().then(() => {
      const result = unregisterFileAssociations();
      console.log(result.ok ? 'OK: file associations removed' : `FAILED: ${result.failures.join('; ')}`);
      app.exit(result.ok ? 0 : 1);
    });
    return;
  }

  const startupFileAction = parseFileActionArgs(process.argv);
  const startupOpenPage = parseOpenPageArg(process.argv);
  const startupUnmountDrive = parseUnmountDriveArg(process.argv);

  // One window per app instance; a second launch (e.g. another context-menu
  // click) focuses the existing window and hands it the file action.
  if (!app.requestSingleInstanceLock()) {
    app.quit();
    return;
  }
  app.on('second-instance', (_event, argv) => {
    const action = parseFileActionArgs(argv);
    const openPage = parseOpenPageArg(argv);
    const unmountDrive = parseUnmountDriveArg(argv);
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
    if (unmountDrive) {
      unmountDriveFromMenu(unmountDrive);
    } else if (action) {
      queueFileAction(action);
    } else if (openPage && mainWindow && !mainWindow.webContents.isLoading()) {
      // Renderer is already mounted here (second instance implies a running
      // app), so the nav event path is safe.
      mainWindow.webContents.send('nav', openPage);
    }
  });

  app.whenReady().then(() => {
    initErrorReporter(() => settingsManager.getSettings().errorReporting);
    syncNativeTheme(settingsManager.getSettings().theme);
    // Native UI (window title, menu, dialogs, notifications) follows the saved
    // language preference, not the renderer's later load.
    setMainLanguage(settingsManager.getSettings().language, currentSystemLanguages());
    // GUI-only path (helper/CLI branches returned above): clear out job
    // temp dirs orphaned by a crash before their key material can linger.
    try {
      sweepStaleJobDirs();
    } catch (error) {
      logger.warn(`Stale job dir sweep failed: ${error instanceof Error ? error.message : String(error)}`);
    }
    createWindow();
    // File associations register AFTER the window exists. They shell out to
    // `reg.exe` per entry, and even with a timeout that is work which has
    // nothing to do with getting the UI on screen — a stall here used to mean
    // the app looked dead. (Field report 2026-11-04.)
    if (process.platform === 'win32' && app.isPackaged && settingsManager.getSettings().fileAssociations) {
      const result = registerFileAssociations();
      if (!result.ok) {
        logger.warn(`File association registration failed: ${result.failures.join('; ')}`);
      }
    }
    // A drive menu verb left by a previous run is stale: this instance owns no
    // mounts yet, and re-registers it when one goes live.
    if (app.isPackaged) {
      unregisterDriveMenu();
    }
    buildAppMenu();
    setupIpcHandlers();
    setupBackupEvents();
    setupRestoreEvents();
    setupCloneEvents();
    scheduler.startAll();
    if (startupFileAction) {
      queueFileAction(startupFileAction);
    }
    if (startupUnmountDrive) {
      // A stale Explorer verb can survive a crash; say so instead of doing
      // nothing when no mount is known to this instance.
      unmountDriveFromMenu(startupUnmountDrive);
    }
    if (startupOpenPage) {
      pendingOpenPage = startupOpenPage;
    }
    if (mainWindow) {
      initAutoUpdater(mainWindow, settingsManager.getSettings().checkForUpdatesOnStartup);
    }

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
      }
    });
  });

  // Cover File > Quit (role: 'quit') and any other app.quit() caller. The
  // window close handler already prompts for the X button, so by the time
  // windows close and this fires, forceQuit is set and this is a no-op.
  app.on('before-quit', (event) => {
    guardQuit(event);
  });

  app.on('window-all-closed', () => {
    scheduler.stopAll();
    // The renderer's Browse-view unmount hook does not run when the window is
    // closed, so release cached image handles here as well.
    releaseBrowseResources('window closed');
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });

  app.on('will-quit', () => {
    releaseBrowseResources('app quit');
  });

  // Crash visibility: when a renderer or utility process dies, the log used to
  // stop with no trace, so a "the program crashed" report had nothing to act
  // on. Record reason and exit code for every unexpected process death.
  app.on('render-process-gone', (_event, webContents, details) => {
    if (details.reason === 'clean-exit') return;
    logger.error(
      `Renderer process gone: reason=${details.reason} exitCode=${details.exitCode} url=${webContents.getURL()}`
    );
  });

  app.on('child-process-gone', (_event, details) => {
    if (details.reason === 'clean-exit') return;
    logger.error(
      `Child process gone: type=${details.type} reason=${details.reason} exitCode=${details.exitCode}` +
        `${details.name ? ` name=${details.name}` : ''}` +
        `${details.serviceName ? ` service=${details.serviceName}` : ''}`
    );
  });

  // A hung window is the other half of a "crash": log it so the report shows
  // whether the UI or a helper was stuck.
  app.on('web-contents-created', (_event, contents) => {
    contents.on('unresponsive', () => logger.warn(`Web contents unresponsive: ${contents.getURL()}`));
    contents.on('responsive', () => logger.info(`Web contents responsive again: ${contents.getURL()}`));
  });
}

main();

function setupBackupEvents(): void {
  backupManager.on('progress', (progress) => {
    mainWindow?.webContents.send('backup-progress', progress);
  });
}

function setupRestoreEvents(): void {
  restoreManager.on('progress', (progress) => {
    mainWindow?.webContents.send('restore-progress', progress);
  });
}

function setupCloneEvents(): void {
  cloneManager.on('progress', (progress) => {
    mainWindow?.webContents.send('clone-progress', progress);
  });
}

/** Schedule payload accepted by the 'register-unattended-backup-task' handler;
 *  mirrors the schedule shape registerUnattendedBackupTask consumes. */
interface UnattendedBackupSchedule {
  cronExpression: string;
  sourceDiskIndex: number;
  sourcePartitions: number[];
  destinationPath: string;
  compressionLevel: number;
  compressionType?: string;
  compressionThreads?: number;
  readLanes?: number;
  verificationEnabled: boolean;
  allowInconsistentCapture?: boolean;
  incremental: boolean;
  usedBlocksOnly?: boolean;
  useUsnJournal?: boolean;
  usnFullScanThreshold?: number;
  vssConsistency?: 'application' | 'crash';
  passphrase?: string;
  /** Local-only app-aware capture fields. */
  snapshotHooks?: SnapshotHooksSpec;
  snapshotAdapter?: SnapshotAdapterSpec;
  databaseScan?: DatabaseScanMode;
  /** CPU priority written into the unattended job config (default normal). */
  priority?: JobPriority;
}

/** Progress payload emitted by the elevated mount helper (only the fields the
 *  mount-image handler reads). */
interface MountJobProgress {
  state?: string;
  mountPoint?: string;
}

/** Result payload of the elevated mount helper job. */
interface MountJobResult {
  ok?: boolean;
  error?: string;
}

function setupIpcHandlers(): void {
  // About dialog
  ipcMain.handle('show-about', async () => {
    showAboutDialog();
  });

  // Disk information
  ipcMain.handle('get-disks', async () => {
    return diskEnumerator.getDisks();
  });

  ipcMain.handle('get-partitions', async (_, diskIndex: number) => {
    return diskEnumerator.getPartitions(toDiskIndex(diskIndex));
  });

  // Backup operations
  ipcMain.handle('start-backup', async (_, rawConfig) =>
    runInteractiveOperation<JobResult>(
      {
        successTitle: t('main.notify.backup.titleSuccess'),
        failureTitle: t('main.notify.backup.titleFailure'),
        successBody: (result) =>
          t('main.notify.backup.bodySuccess', {
            warnings: warningSuffix(result.warnings),
            bytes: formatNotificationBytes(result.bytesWritten)
          })
      },
      async () => {
    let config = { ...rawConfig, priority: settingsManager.getSettings().jobPriority };
    const repoTarget: string | undefined =
      typeof config?.repoDir === 'string' && config.repoDir ? config.repoDir : undefined;
    let repoSession: import('./imaging/repo-s3').RepoSession | undefined;
    if (repoTarget) {
      const { isRepository } = await import('./imaging/repository');
      const { openRepoSession } = await import('./imaging/repo-s3');
      try {
        // S3-hosted repositories hydrate header + journal into the local
        // cache; the job stages volumes there and they upload to the bucket.
        repoSession = await openRepoSession(repoTarget, { s3Profile: s3ProfileFromSettings() ?? undefined });
      } catch (error) {
        throw new Error(`Not an OPBS repository: ${error instanceof Error ? error.message : String(error)}`, {
          cause: error
        });
      }
      if (!isRepository(repoSession.dir)) {
        throw new Error(`Not an OPBS repository — run 'repo init ${repoTarget}' first.`);
      }
      // A *different* cloud destination alongside a repository is a
      // misconfiguration (the repository wins); the wizard may legitimately
      // set destinationPath equal to an s3:// repository target.
      const dest = typeof config?.destinationPath === 'string' ? config.destinationPath : '';
      if (/^(s3|sftp|ftps?|webdavs?|onedrive|gdrive):\/\//i.test(dest) && dest !== repoTarget) {
        throw new Error(
          `Cannot combine a repository with a cloud destination — the repository already stores its images (${repoTarget}).`
        );
      }
      // Single source of truth: the image always lands in <repo>/images.
      config = { ...config, destinationPath: path.join(repoSession.dir, 'images') };
    }
    const merged =
      config?.destinationPath?.startsWith('s3://')
        ? { ...config, s3Profile: s3ProfileFromSettings() }
        : config?.destinationPath?.startsWith('sftp://')
          ? { ...config, sftpProfile: sftpProfileFromSettings() }
          : config?.destinationPath?.startsWith('ftp://')
            ? { ...config, ftpProfile: ftpProfileFromSettings() }
            : config?.destinationPath?.startsWith('webdav://') || config?.destinationPath?.startsWith('webdavs://')
              ? { ...config, webdavProfile: webdavProfileFromSettings() }
              : config?.destinationPath?.startsWith('onedrive://')
                ? { ...config, oneDriveProfile: oneDriveProfileFromSettings() }
                : config?.destinationPath?.startsWith('gdrive://')
                  ? { ...config, gDriveProfile: gDriveProfileFromSettings() }
                  : config;
    // A new backup rewrites an image path that may already have a browse
    // session / image-info cache pointing at the old content.
    releaseBrowseResources('backup start');
    const result = await backupManager.startBackup(merged);
    if (repoSession && result.ok) {
      let journaled = false;
      let flushed = false;
      try {
        const { finalizeBackupRepo } = await import('./cli/repo');
        const lockDays = typeof config.repoLockDays === 'number' ? config.repoLockDays : undefined;
        result.repoRecord = await finalizeBackupRepo(repoSession.dir, config, result, {
          lockDays,
          quiet: true,
          s3Profile: s3ProfileFromSettings() ?? undefined
        });
        journaled = true;
      } catch (error) {
        // The image exists but is not journaled — verify would flag it as an
        // orphan, so surface the failure loudly without discarding the result.
        const message = error instanceof Error ? error.message : String(error);
        result.warnings.push(`Image written but NOT journaled in the repository: ${message}`);
      }
      try {
        await repoSession.flush();
        flushed = true;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        result.warnings.push(`Repository journal NOT flushed to S3: ${message}`);
      }
      if (journaled && flushed) {
        await repoSession.cleanup();
      }
      // Re-anchor the journal off-box when a target is configured, so a
      // subsequent local rollback shows up in Verify. Skipped when the flush
      // failed — the anchor must snapshot what the bucket actually holds.
      const anchorTarget = settingsManager.getSettings().lastRepoAnchorTarget?.trim();
      if (anchorTarget && flushed) {
        try {
          const { writeRepositoryAnchor } = await import('./imaging/repo-anchor');
          const anchor = await writeRepositoryAnchor(repoSession.dir, anchorTarget, {
            s3Profile: s3ProfileFromSettings() ?? undefined,
            sftpProfile: sftpProfileFromSettings() ?? undefined
          });
          result.repoAnchor = { target: anchor.target, seq: anchor.seq, anchoredAt: anchor.anchoredAt };
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          result.warnings.push(`Journal NOT anchored off-box: ${message}`);
        }
      } else if (anchorTarget && !flushed) {
        result.warnings.push('Journal NOT anchored off-box: the S3 flush failed.');
      }
    }
        return result;
      }
    )
  );

  ipcMain.handle('cancel-backup', async () => {
    return backupManager.cancelBackup();
  });

  ipcMain.handle('is-backup-running', async () => {
    return backupManager.running;
  });

  ipcMain.handle('is-helper-task-registered', async () => {
    // The helper task is a Windows elevation shortcut. Elsewhere jobs run
    // in-process, so there is nothing to register.
    if (process.platform !== 'win32') return true;
    const { isHelperTaskRegistered, isRunAsAdmin } = await import('./utils/task-scheduler');
    const exe = process.execPath;
    return (await isHelperTaskRegistered()) || isRunAsAdmin(exe);
  });

  ipcMain.handle('register-helper-task', async () => {
    if (process.platform !== 'win32') return true;
    const { ensureHelperTaskRegistered, ensureRunAsAdmin } = await import('./utils/task-scheduler');
    const exe = process.execPath;
    const appPath = app.isPackaged ? undefined : app.getAppPath();
    // Try schtasks first (task scheduler approach).
    try {
      await ensureHelperTaskRegistered(exe, appPath);
      return true;
    } catch (taskErr) {
      logger.warn('schtasks registration failed, falling back to RunAsAdmin registry:', taskErr);
    }
    // Fallback: set RunAsAdmin in the registry compatibility layer.
    await ensureRunAsAdmin(exe);
    return true;
  });

  ipcMain.handle('register-unattended-backup-task', async (_, scheduleId: string, schedule: UnattendedBackupSchedule) => {
    const { registerUnattendedBackupTask } = await import('./utils/task-scheduler');
    await registerUnattendedBackupTask(scheduleId, {
      ...schedule,
      priority: settingsManager.getSettings().jobPriority
    });
    // Mark the schedule as unattended in settings.
    settingsManager.updateScheduledBackup(scheduleId, { unattended: true });
    return true;
  });

  ipcMain.handle('unregister-unattended-backup-task', async (_, scheduleId: string) => {
    const { unregisterUnattendedBackupTask } = await import('./utils/task-scheduler');
    await unregisterUnattendedBackupTask(scheduleId);
    settingsManager.updateScheduledBackup(scheduleId, { unattended: false });
    return true;
  });

  ipcMain.handle('list-unattended-backup-tasks', async () => {
    const { listUnattendedBackupTasks } = await import('./utils/task-scheduler');
    return listUnattendedBackupTasks();
  });

  ipcMain.handle('get-task-status', async (_, taskName: string) => {
    const { getTaskStatus } = await import('./utils/task-scheduler');
    return getTaskStatus(taskName);
  });

  // Restore operations
  ipcMain.handle('start-restore', async (_, config) =>
    runInteractiveOperation<RestoreJobResult>(
      {
        successTitle: t('main.notify.restore.titleSuccess'),
        failureTitle: t('main.notify.restore.titleFailure'),
        successBody: (result) =>
          t('main.notify.restore.bodySuccess', {
            warnings: warningSuffix(result.warnings),
            targets: result.targetsRestored,
            bytes: formatNotificationBytes(result.bytesWritten)
          })
      },
      () => restoreManager.startRestore({ ...config, priority: settingsManager.getSettings().jobPriority })
    )
  );

  ipcMain.handle('cancel-restore', async () => {
    return restoreManager.cancelRestore();
  });

  ipcMain.handle('get-image-info', async (_, imagePath: string, passphrase?: string) => {
    return restoreManager.getImageSummary(imagePath, passphrase);
  });

  ipcMain.handle('restore-preflight', async (_, config) => {
    return restoreManager.preflight(config);
  });

  // One-click VM disk conversion: ask for the output file, restore every
  // partition into an auto-sized VHDX/VHD, and notify when the final file is
  // in place. Uses the restore coordinator so progress and cancel behave the
  // same as a restore.
  ipcMain.handle('convert-vm-disk', async (_, payload) => {
    const imagePath = String(payload?.imagePath ?? '').trim();
    if (process.platform !== 'win32') {
      throw new Error(
        'VM disk conversion is only available on Windows: VHD/VHDX creation uses the Windows Virtual Disk API.'
      );
    }
    function failWith(message: string): never {
      sendOperationNotice(
        'failure',
        t('main.notify.vmDisk.titleFailure'),
        clipForNotification(message)
      );
      throw new Error(message);
    }
    if (!imagePath || !fs.existsSync(imagePath)) {
      failWith(`Image file does not exist: ${imagePath || '(empty path)'}`);
    }
    const passphrase =
      typeof payload?.passphrase === 'string' && payload.passphrase
        ? payload.passphrase
        : undefined;
    const type = payload?.type === 'fixed' ? 'fixed' : 'dynamic';
    let virtualSize: number | undefined;
    if (payload?.sizeGb !== undefined && payload?.sizeGb !== null && payload?.sizeGb !== '') {
      const gb = Number(payload.sizeGb);
      if (!Number.isFinite(gb) || gb <= 0) {
        failWith('Virtual disk size must be a positive number of GB');
      }
      virtualSize = Math.round(gb * 1024 ** 3);
    }

    const save = await dialog.showSaveDialog(mainWindow!, {
      title: t('main.dialog.saveVmDisk'),
      defaultPath: defaultVmDiskOutputPath(imagePath),
      filters: [{ name: t('main.dialog.vmDiskFilter'), extensions: ['vhdx', 'vhd'] }],
      properties: ['createDirectory', 'showOverwriteConfirmation']
    });
    if (save.canceled || !save.filePath) return { ok: false, cancelled: true };

    let plan: ReturnType<typeof planVmDiskConversion>;
    try {
      plan = planVmDiskConversion(imagePath, save.filePath, {
        type,
        // The save dialog already asked before overwriting the chosen file.
        overwrite: true,
        ...(passphrase ? { passphrase } : {}),
        ...(virtualSize !== undefined ? { virtualSize } : {})
      });
    } catch (error) {
      failWith(error instanceof Error ? error.message : String(error));
    }

    try {
      const result = await restoreManager.startRestore({
        ...plan.config,
        priority: settingsManager.getSettings().jobPriority
      });
      const output = {
        ...result,
        vmDisk: result.vmDisk ?? {
          outputPath: plan.outputPath,
          format: plan.format,
          virtualSize: plan.virtualSize,
          type: plan.type
        }
      };
      sendOperationNotice(
        'success',
        t('main.notify.vmDisk.titleSuccess'),
        t('main.notify.vmDisk.bodySuccess', {
          warnings: warningSuffix(result.warnings),
          bytes: formatNotificationBytes(result.bytesWritten),
          path: plan.outputPath
        })
      );
      return output;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (/cancelled/i.test(message)) return { ok: false, cancelled: true };
      sendOperationNotice(
        'failure',
        t('main.notify.vmDisk.titleFailure'),
        clipForNotification(message)
      );
      throw error;
    }
  });

  // Cloud restore: stage an s3://, sftp:// or ftp:// image (plus its delta
  // chain) into an opbs-restore-* temp dir, then hand the local path to the
  // normal flow. Downloads run unelevated here, before any helper job.
  ipcMain.handle('fetch-cloud-image', async (_, uri: string) => {
    const clean = String(uri ?? '').trim();
    if (!clean || !isCloudImageLocation(clean)) {
      return {
        ok: false,
        error: 'Enter a cloud image URI (s3://, sftp://, ftp://, webdav://, webdavs://, onedrive:// or gdrive://).'
      };
    }
    try {
      const staged = await materializeImageFromCloud(clean, {
        storeOptions: {
          s3Profile: s3ProfileFromSettings(),
          sftpProfile: sftpProfileFromSettings(),
          ftpProfile: ftpProfileFromSettings(),
          webdavProfile: webdavProfileFromSettings(),
          oneDriveProfile: oneDriveProfileFromSettings(),
          gDriveProfile: gDriveProfileFromSettings()
        },
        onProgress: (progress) => mainWindow?.webContents.send('cloud-download-progress', progress)
      });
      return { ok: true, imagePath: staged.imagePath };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });

  // Remove a staged cloud image (wizard unmount, replacement, or restore
  // completion). Guarded so only our own opbs-restore-* dirs can be deleted.
  ipcMain.handle('release-staged-image', async (_, imagePath: string) => {
    const target = String(imagePath ?? '');
    const dir = target ? path.dirname(target) : '';
    if (dir && path.basename(dir).startsWith('opbs-restore-')) {
      try {
        fs.rmSync(dir, { recursive: true, force: true });
      } catch {
        /* best-effort */
      }
    }
    return { ok: true };
  });

  // Partition copy (disk-to-disk clone)
  ipcMain.handle('start-clone', async (_, config) =>
    runInteractiveOperation<CloneJobResult>(
      {
        successTitle: t('main.notify.clone.titleSuccess'),
        failureTitle: t('main.notify.clone.titleFailure'),
        successBody: (result) =>
          t('main.notify.clone.bodySuccess', {
            warnings: warningSuffix(result.warnings),
            targets: result.targetsRestored,
            bytes: formatNotificationBytes(result.bytesWritten)
          })
      },
      () => cloneManager.startClone({ ...config, priority: settingsManager.getSettings().jobPriority })
    )
  );

  ipcMain.handle('cancel-clone', async () => {
    return cloneManager.cancelClone();
  });

  ipcMain.handle('clone-preflight', async (_, config) => {
    return cloneManager.preflight(config);
  });

  // User-state migration (wizard): plan/run through the same CLI surface the
  // docs describe, in a child process (executePlan is synchronous — it must
  // never block this loop), parsed from --json-out rather than stdout.
  interface MigrateSourcePayload {
    live?: boolean;
    liveRoot?: string;
    imagePath?: string;
    partitionIndex?: number;
    passphrase?: string;
  }
  interface MigratePayload {
    source?: MigrateSourcePayload;
    profile?: string;
    target?: string;
    folders?: string[];
    appsDbPath?: string;
    planHash?: string;
    execute?: boolean;
    registry?: boolean;
    noOwner?: boolean;
    merge?: boolean;
    resume?: boolean;
    noVerify?: boolean;
  }
  const toCliSource = (s: MigrateSourcePayload | undefined): MigrateCliSource => {
    if (s?.live) return { live: true, ...(s.liveRoot ? { liveRoot: s.liveRoot } : {}) };
    return {
      imagePath: String(s?.imagePath ?? ''),
      partitionIndex: Number.isInteger(s?.partitionIndex) ? Number(s?.partitionIndex) : 0,
      ...(s?.passphrase ? { passphrase: s.passphrase } : {})
    };
  };
  const cliRequestFrom = (payload: MigratePayload | undefined, action: 'plan' | 'run') => {
    const source = toCliSource(payload?.source);
    return {
      action,
      source,
      profile: String(payload?.profile ?? '').trim(),
      ...(payload?.target ? { target: payload.target } : {}),
      ...(payload?.folders && payload.folders.length > 0 ? { folders: payload.folders } : {}),
      ...(payload?.appsDbPath ? { appsDbPath: payload.appsDbPath } : {}),
      ...(payload?.planHash ? { planHash: payload.planHash } : {}),
      ...(payload?.execute ? { execute: true } : {}),
      ...(payload?.registry ? { registry: true } : {}),
      ...(payload?.noOwner ? { noOwner: true } : {}),
      ...(payload?.merge ? { merge: true } : {}),
      ...(payload?.resume ? { resume: true } : {}),
      ...(payload?.noVerify ? { noVerify: true } : {})
    };
  };
  const migratePayloadError = (payload: MigratePayload | undefined, requireTarget: boolean): string | undefined => {
    if (!String(payload?.profile ?? '').trim()) return 'Select a user profile first.';
    const source = toCliSource(payload?.source);
    if (!source.live && !source.imagePath) return 'Choose a source (live system or backup image).';
    if (requireTarget && !payload?.target) return 'Choose a target profile directory first.';
    if (payload?.execute && !payload?.planHash) return 'Plan hash missing — build the plan first.';
    return undefined;
  };

  ipcMain.handle('migrate-plan', async (_, payload: MigratePayload) => {
    const invalid = migratePayloadError(payload, false);
    if (invalid) return { ok: false, elevated: isElevatedSync(), error: invalid };
    const jsonOutPath = path.join(os.tmpdir(), `opbs-migrate-plan-${Date.now()}-${process.pid}.json`);
    try {
      const result = await runMigrateCli(cliRequestFrom(payload, 'plan'), {
        jsonOutPath,
        onStderrLine: (line) => mainWindow?.webContents.send('migrate-progress', { kind: 'log', line })
      });
      let plan: unknown = null;
      try {
        plan = JSON.parse(fs.readFileSync(jsonOutPath, 'utf-8'));
      } catch {
        plan = null;
      }
      if (!plan || typeof plan !== 'object') {
        return {
          ok: false,
          elevated: isElevatedSync(),
          cancelled: result.cancelled,
          exitCode: result.exitCode,
          error: result.cancelled
            ? 'Planning was cancelled.'
            : result.stderr.trim() || `migrate plan failed (exit ${result.exitCode ?? 'signal'}).`
        };
      }
      const refusals = Array.isArray((plan as { refusals?: unknown[] }).refusals)
        ? (plan as { refusals: unknown[] }).refusals.length
        : 0;
      return { ok: true, plan, refusals, elevated: isElevatedSync(), cancelled: result.cancelled, exitCode: result.exitCode };
    } catch (error) {
      return { ok: false, elevated: isElevatedSync(), error: error instanceof Error ? error.message : String(error) };
    } finally {
      fs.rmSync(jsonOutPath, { force: true });
    }
  });

  ipcMain.handle('migrate-run', async (_, payload: MigratePayload) => {
    const invalid = migratePayloadError(payload, true);
    if (invalid) return { ok: false, error: invalid };
    const target = String(payload?.target ?? '');
    const jsonOutPath = path.join(os.tmpdir(), `opbs-migrate-run-${Date.now()}-${process.pid}.json`);
    const journalPath = path.join(target, '.opbs-migrate', 'journal.jsonl');
    // The CLI's journal is the only live progress signal while executePlan
    // runs (it is synchronous inside the child) — poll it for the wizard.
    const tickJournal = (): void => {
      try {
        const raw = fs.readFileSync(journalPath, 'utf-8');
        let copied = 0;
        let bytes = 0;
        for (const line of raw.split('\n')) {
          if (!line) continue;
          try {
            const entry = JSON.parse(line) as { b?: number };
            copied += 1;
            if (typeof entry.b === 'number') bytes += entry.b;
          } catch {
            /* partial line mid-append */
          }
        }
        mainWindow?.webContents.send('migrate-progress', { kind: 'journal', copied, bytes });
      } catch {
        /* journal not started yet */
      }
    };
    tickJournal();
    const journalTimer = setInterval(tickJournal, 750);
    try {
      const result = await runMigrateCli(cliRequestFrom(payload, 'run'), {
        jsonOutPath,
        onStderrLine: (line) => mainWindow?.webContents.send('migrate-progress', { kind: 'log', line })
      });
      let parsed: unknown = null;
      try {
        parsed = JSON.parse(fs.readFileSync(jsonOutPath, 'utf-8'));
      } catch {
        parsed = null;
      }
      if (!parsed || typeof parsed !== 'object') {
        return {
          ok: false,
          kind: 'none',
          cancelled: result.cancelled,
          exitCode: result.exitCode,
          stderr: result.stderr,
          error: result.cancelled
            ? 'Migration cancelled.'
            : result.stderr.trim() || `migrate run failed (exit ${result.exitCode ?? 'signal'}).`
        };
      }
      const kind = (parsed as { summary?: unknown }).summary ? 'report' : 'plan';
      const ok = !result.cancelled && result.exitCode === 0;
      return {
        ok,
        kind,
        result: parsed,
        exitCode: result.exitCode,
        cancelled: result.cancelled,
        stderr: result.stderr,
        ...(ok ? {} : { error: result.stderr.trim() || undefined })
      };
    } catch (error) {
      return { ok: false, kind: 'none', error: error instanceof Error ? error.message : String(error) };
    } finally {
      clearInterval(journalTimer);
      fs.rmSync(jsonOutPath, { force: true });
    }
  });

  ipcMain.handle('migrate-cancel', async () => {
    return { cancelled: cancelMigrateCli() };
  });

  // Cheap profile-name listing (Users/ only — no store walk), in-process: the
  // wizard needs it before the expensive plan child is ever spawned.
  ipcMain.handle('migrate-profiles', async (_, source: MigrateSourcePayload) => {
    try {
      const src = openMigrateSource(toCliSource(source));
      try {
        return { ok: true, profiles: listProfileNames(src) };
      } finally {
        try {
          src.close();
        } catch {
          /* best-effort */
        }
      }
    } catch (error) {
      return { ok: false, profiles: [] as string[], error: error instanceof Error ? error.message : String(error) };
    }
  });

  ipcMain.handle('migrate-drill-status', async (_, dir: string) => {
    const clean = String(dir ?? '');
    if (!clean) return { ok: false, last: null, error: 'No directory configured' };
    const records = Object.values(readMigrateDrillHistory(clean)).sort((a, b) => b.at - a.at);
    return { ok: true, last: records[0] ?? null };
  });

  // Settings
  ipcMain.handle('get-settings', async () => {
    return settingsManager.getSettings();
  });

  ipcMain.handle('update-settings', async (_, updates) => {
    const previousPriority = settingsManager.getSettings().jobPriority;
    const result = settingsManager.updateSettings(updates);
    syncNativeTheme(result.theme);
    if (updates.language !== undefined) {
      // Menu labels are baked into the native menu, so they need a rebuild.
      setMainLanguage(result.language, currentSystemLanguages());
      buildAppMenu();
    }
    if (result.logLevel) {
      logger.setLevel(result.logLevel);
    }
    if (result.errorReporting) {
      setErrorReporting(result.errorReporting);
    }
    if (process.platform === 'win32' && typeof updates.fileAssociations === 'boolean') {
      const outcome = updates.fileAssociations
        ? registerFileAssociations()
        : unregisterFileAssociations();
      if (!outcome.ok) {
        logger.warn(`Failed to apply file associations setting: ${outcome.failures.join('; ')}`);
      }
    }
    scheduler.resyncFromSettings();
    if (result.jobPriority !== previousPriority) {
      // Unattended runs read their priority from a job-config file, so changing
      // the setting only takes effect for them once each config is rewritten.
      const { registerUnattendedBackupTask } = await import('./utils/task-scheduler');
      for (const backup of result.scheduledBackups.filter((b) => b.unattended)) {
        try {
          await registerUnattendedBackupTask(backup.id, {
            ...backup,
            priority: result.jobPriority
          });
        } catch (error) {
          logger.warn(
            `Could not re-register unattended backup "${backup.name}" after the priority change: ` +
              `${error instanceof Error ? error.message : String(error)}`
          );
        }
      }
    }
    return result;
  });

  // Scheduled backups
  ipcMain.handle('add-scheduled-backup', async (_, config) => {
    const normalized = {
      ...config,
      destinationPath: normalizeBackupLocation(config?.destinationPath ?? '')
    };
    const result = settingsManager.addScheduledBackup(normalized);
    if (result.enabled) {
      scheduler.scheduleBackup(result);
    }
    return result;
  });

  ipcMain.handle('update-scheduled-backup', async (_, id, updates) => {
    const normalized =
      updates && updates.destinationPath != null
        ? { ...updates, destinationPath: normalizeBackupLocation(String(updates.destinationPath)) }
        : updates;
    const result = settingsManager.updateScheduledBackup(id, normalized);
    if (result) {
      scheduler.resyncFromSettings();
    }
    return result;
  });

  ipcMain.handle('delete-scheduled-backup', async (_, id) => {
    scheduler.cancelBackup(id);
    return settingsManager.deleteScheduledBackup(id);
  });

  ipcMain.handle('validate-cron', async (_, expression: string) => {
    return scheduler.validate(typeof expression === 'string' ? expression : '');
  });

  // Read-only image protection audit for the Settings "Check now" button.
  ipcMain.handle('check-image-protection', async () => {
    return scheduler.checkImageProtection();
  });

  // Backup profiles
  ipcMain.handle('add-backup-profile', async (_, config) => {
    return settingsManager.addBackupProfile(config);
  });

  ipcMain.handle('update-backup-profile', async (_, id, updates) => {
    return settingsManager.updateBackupProfile(id, updates);
  });

  ipcMain.handle('delete-backup-profile', async (_, id) => {
    return settingsManager.deleteBackupProfile(id);
  });

  // File dialogs
  ipcMain.handle('select-directory', async (_, options) => {
    const result = await dialog.showOpenDialog(mainWindow!, {
      title: options?.title,
      defaultPath: options?.defaultPath,
      properties: ['openDirectory', 'createDirectory']
    });
    return result.canceled ? undefined : result.filePaths[0];
  });

  ipcMain.handle('path-is-directory', async (_, targetPath: string) => {
    try {
      return fs.statSync(targetPath).isDirectory();
    } catch {
      return false;
    }
  });

  // `--open-page` startup navigation: the renderer pulls this once after its
  // listeners are mounted and the flag is consumed.
  ipcMain.handle('take-startup-nav', () => {
    const page = pendingOpenPage;
    pendingOpenPage = null;
    return page;
  });

  ipcMain.handle('select-file', async (_, options) => {
    const result = await dialog.showOpenDialog(mainWindow!, {
      properties: ['openFile'],
      filters: options?.filters || []
    });
    return result.filePaths[0];
  });

  // Logging
  ipcMain.handle('get-logs', async () => {
    const logDir = logger.getLogDir();
    if (!fs.existsSync(logDir)) return [];
    const now = Date.now();
    return fs
      .readdirSync(logDir)
      .filter((f) => f.endsWith('.log'))
      .map((f) => {
        const p = path.join(logDir, f);
        const stat = fs.statSync(p);
        return { name: f, path: p, size: stat.size, modified: stat.mtimeMs, ageDays: (now - stat.mtimeMs) / 86400000 };
      })
      .sort((a, b) => b.modified - a.modified);
  });

  ipcMain.handle('read-log-file', async (_, filePath: string) => {
    const logDir = logger.getLogDir();
    const resolved = path.resolve(filePath);
    if (!resolved.startsWith(logDir + path.sep) && resolved !== path.join(logDir, path.basename(filePath))) {
      return { ok: false, error: 'Invalid log file path' };
    }
    try {
      const content = fs.readFileSync(resolved, 'utf-8');
      const lines = content.split(/\r?\n/).filter((l) => l.trim().length > 0);
      return { ok: true, content: lines.slice(-2000).join('\n') };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  // Where the log files live, so the Logs page can show the path instead of
  // making people guess (field request on issue #13).
  ipcMain.handle('get-log-dir', () => logger.getLogDir());

  ipcMain.handle('open-log-folder', async () => {
    const logDir = logger.getLogDir();
    try {
      fs.mkdirSync(logDir, { recursive: true });
      const error = await shell.openPath(logDir);
      return error ? { ok: false, error } : { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  // Copy the whole log, not just the 2000 lines the viewer renders: the count
  // above is a display limit and a bug report may need the head of the file.
  ipcMain.handle('save-log-file', async (_, filePath: string) => {
    const logDir = logger.getLogDir();
    const resolved = path.resolve(filePath);
    const relative = path.relative(logDir, resolved);
    if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
      return { ok: false, error: 'Invalid log file path' };
    }
    try {
      if (!fs.existsSync(resolved)) return { ok: false, error: 'Log file not found' };
      const result = await dialog.showSaveDialog(mainWindow!, {
        title: t('main.dialog.saveLog'),
        defaultPath: path.basename(resolved),
        filters: [{ name: 'Log', extensions: ['log'] }]
      });
      if (result.canceled || !result.filePath) return { ok: false, canceled: true };
      fs.copyFileSync(resolved, result.filePath);
      return { ok: true, path: result.filePath };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  // Settings export/import
  ipcMain.handle('test-email', async (_, email) => {
    return sendTestEmail(email);
  });

  ipcMain.handle('export-settings', async () => {
    const result = await dialog.showSaveDialog(mainWindow!, {
      title: t('main.dialog.exportSettings'),
      defaultPath: `opbs-settings-${new Date().toISOString().split('T')[0]}.json`,
      filters: [{ name: 'JSON', extensions: ['json'] }]
    });
    if (result.canceled || !result.filePath) return { ok: false, canceled: true };
    try {
      fs.writeFileSync(result.filePath, JSON.stringify(settingsManager.getSettings(), null, 2), 'utf-8');
      return { ok: true, path: result.filePath };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle('import-settings', async () => {
    const result = await dialog.showOpenDialog(mainWindow!, {
      title: t('main.dialog.importSettings'),
      properties: ['openFile'],
      filters: [{ name: 'JSON', extensions: ['json'] }]
    });
    if (result.canceled || !result.filePaths[0]) return { ok: false, canceled: true };
    const importPath = result.filePaths[0];
    try {
      const data = fs.readFileSync(importPath, 'utf-8');
      const parsed = JSON.parse(data);
      if (typeof parsed !== 'object' || parsed === null) {
        return { ok: false, error: 'Invalid settings file format' };
      }
      // Older exports have no interfaceMode. Treat that as Advanced rather
      // than inheriting a new install's Standard default during import.
      const merged = settingsManager.updateSettings({
        ...parsed,
        interfaceMode: normalizeInterfaceMode(parsed.interfaceMode)
      });
      logger.setLevel(merged.logLevel);
      setMainLanguage(merged.language, currentSystemLanguages());
      buildAppMenu();
      scheduler.resyncFromSettings();
      return { ok: true, settings: merged };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  // Auto-update
  ipcMain.handle('check-for-updates', async () => {
    return { ok: await checkForUpdates() };
  });

  ipcMain.handle('install-update', async () => {
    return { ok: quitAndInstall() };
  });

  ipcMain.handle('open-update-page', async (_, version?: unknown) => {
    return { ok: await openUpdateReleasePage(typeof version === 'string' ? version : undefined) };
  });

  ipcMain.handle('get-version', async () => {
    return app.getVersion();
  });

  // Network destination discovery
  ipcMain.handle('network-discover', async () => {
    const machines = await discoverNetworkMachines();
    return { machines };
  });

  ipcMain.handle('network-shares', async (_, host: string) => {
    const shares = await enumerateShares(String(host ?? ''));
    return { shares };
  });

  ipcMain.handle('network-test', async (_, uncPath: string, create?: boolean) => {
    return testNetworkDestination(String(uncPath ?? ''), create !== false);
  });

  // Retention / GFS
  ipcMain.handle('plan-retention', async (_, directory: string, options) => {
    return planRetention(directory, options);
  });

  ipcMain.handle('apply-retention', async (_, directory: string, options) => {
    return applyRetention(directory, options);
  });

  ipcMain.handle('list-images', async (_, directory: string) => {
    const entries = scanBackupDirectory(directory);
    return { entries, chains: groupIntoChains(entries) };
  });

  // Recent backups across known destinations
  ipcMain.handle('list-recent-backups', async () => {
    const out: Array<{
      id: string;
      name: string;
      path: string;
      destPath: string;
      size: number;
      date: number;
      incremental: boolean;
      encrypted: boolean;
      verified: boolean;
      drillTestedAt?: number;
      chain: string[];
    }> = [];
    for (const dir of getRecentDestinations()) {
      let entries;
      try {
        entries = scanBackupDirectory(dir);
      } catch {
        continue; // destination offline (e.g. network share) - skip
      }
      const drillHistory = readDrillHistory(dir);
      const chains = groupIntoChains(entries);
      for (const e of entries) {
        const chain = chains
          .find((c) => c.items.some((i) => i.path === e.path))
          ?.items.map((i) => i.path);
        const lastDrill = drillHistory[path.resolve(e.path)];
        out.push({
          id: e.path,
          name: e.name,
          path: e.path,
          destPath: dir,
          size: e.size,
          date: e.timestamp,
          incremental: e.incremental,
          encrypted: e.encrypted,
          verified: e.verified,
          drillTestedAt: lastDrill?.ok ? lastDrill.at : undefined,
          chain: Array.isArray(chain) && chain.length ? chain : [e.path]
        });
      }
    }
    out.sort((a, b) => b.date - a.date);
    return { entries: out, destinations: getRecentDestinations() };
  });

  // Aggregated backup analytics across all known destinations
  ipcMain.handle('get-backup-analytics', async () => {
    const { computeAnalytics } = await import('./utils/backup-analytics');
    const destinations = getRecentDestinations();
    const perDestination = [];
    for (const dir of destinations) {
      try {
        const summary = computeAnalytics(dir);
        perDestination.push(summary);
      } catch {
        // destination offline — skip
      }
    }
    let totalDiskBytes = 0;
    let totalImageBytes = 0;
    for (const dest of perDestination) {
      totalDiskBytes += dest.totalDiskBytes;
      totalImageBytes += dest.totalImageBytes;
    }
    return {
      destinations: perDestination,
      totals: {
        totalDiskBytes,
        totalImageBytes,
        avgCompressionRatio: totalImageBytes > 0 ? totalDiskBytes / totalImageBytes : 1
      }
    };
  });

  // Self-healing: kick off a scrub (read back + parity repair) in the background.
  ipcMain.handle('start-scrub', async (_, directory: string, scope?: string) => {
    if (!directory) {
      return { started: false, error: 'No directory given' };
    }
    void scheduler.runScrub(directory, (scope === 'newest' ? 'newest' : 'all'), {
      label: 'Manual scrub',
      notifyOnFailure: true,
      alertAfter: 2
    });
    return { started: true };
  });

  // Latest scrub history per known destination.
  ipcMain.handle('get-scrub-status', async () => {
    const { readScrubHistory } = await import('./imaging/scrub');
    const destinations = getRecentDestinations();
    const out = [];
    for (const dir of destinations) {
      try {
        const history = readScrubHistory(dir);
        const latest = history[0] ?? null;
        out.push({
          directory: dir,
          latest,
          lastOk: latest ? latest.ok : null,
          lastScrubAt: latest ? latest.at : 0,
          totalRepaired: history.reduce((sum, h) => sum + (h.repaired ?? 0), 0),
          corruptImages: history.filter((h) => !h.ok).length
        });
      } catch {
        // destination offline — skip
      }
    }
    return out;
  });

  // Chain compaction: flatten a full+delta chain into a single verified image.
  let compactCancelRequested = false;
  ipcMain.handle(
    'compact-chain',
    async (
      event,
      imagePath: string,
      options?: {
        removeSource?: boolean;
        dryRun?: boolean;
        passphrase?: string;
        repoKey?: { passphrase?: string; keyfile?: string };
      }
    ) => {
      if (!imagePath) {
        throw new Error('No image given');
      }
      compactCancelRequested = false;
      const compactOpts = {
        imagePath,
        passphrase: options?.passphrase,
        removeSource: options?.removeSource,
        dryRun: options?.dryRun,
        repoKey: options?.repoKey,
        s3Profile: s3ProfileFromSettings() ?? undefined,
        cloudStoreOptions: {
          s3Profile: s3ProfileFromSettings() ?? undefined,
          sftpProfile: sftpProfileFromSettings() ?? undefined,
          ftpProfile: ftpProfileFromSettings() ?? undefined,
          webdavProfile: webdavProfileFromSettings() ?? undefined,
          oneDriveProfile: oneDriveProfileFromSettings() ?? undefined,
          gDriveProfile: gDriveProfileFromSettings() ?? undefined
        },
        shouldCancel: () => compactCancelRequested,
        onProgress: (progress: CompactProgress) => {
          try {
            event.sender.send('compact-progress', progress);
          } catch {
            // renderer navigated away
          }
        }
      };
      return isCloudImageLocation(imagePath)
        ? compactCloudChain(compactOpts)
        : compactChain(compactOpts);
    }
  );
  ipcMain.handle('cancel-compact', async () => {
    compactCancelRequested = true;
    return { ok: true };
  });

  // Ransomware/tamper resistance: chain integrity (missing delta bases) and
  // manifest-vs-disk drift across every known local destination.
  ipcMain.handle('get-backup-integrity', async () => {
    const { buildChainHealthReport } = await import('./backup/chain-health');
    const { detectTamper } = await import('./utils/tamper');
    const destinations = getRecentDestinations();
    const out = [];
    for (const dir of destinations) {
      if (isNonFilesystemLocation(dir)) {
        continue; // chain integrity is scanned locally
      }
      try {
        out.push({
          directory: dir,
          chain: buildChainHealthReport(dir),
          tamper: detectTamper(dir)
        });
      } catch {
        // destination offline — skip
      }
    }
    return out;
  });

ipcMain.handle('add-recent-destination', async (_, directory: string) => {
    return { destinations: addRecentDestination(directory) };
  });

  // Storage health dashboard across all known local destinations.
  ipcMain.handle('get-storage-health', async () => {
    const { buildStorageHealthReport } = await import('./utils/storage-health');
    const settings = settingsManager.getSettings();
    const destinations = getRecentDestinations();
    const results = [];
    for (const dir of destinations) {
      if (isNonFilesystemLocation(dir)) {
        continue; // no local disk to measure
      }
      try {
        results.push(
          await buildStorageHealthReport(dir, {
            keepFull: settings.keepFull,
            keepDeltasPerFull: settings.keepDeltasPerFull,
            retentionDays: settings.retentionDays,
            autoCleanup: settings.autoCleanup
          })
        );
      } catch {
        // destination offline — skip
      }
    }
    return results;
  });

  ipcMain.handle('destination-health', async (_, destinations: string[]) => {
    const settings = settingsManager.getSettings();
    const list = Array.isArray(destinations) ? destinations : [];
    const results = [];
    for (const dir of list) {
      results.push(
        await destinationHealth(dir, {
          keepFull: settings.keepFull,
          keepDeltasPerFull: settings.keepDeltasPerFull,
          retentionDays: settings.retentionDays,
          autoCleanup: settings.autoCleanup
        })
      );
    }
    return results;
  });

  ipcMain.handle('open-path', async (_, filePath: string) => {
    const target = String(filePath ?? '');
    try {
      shell.showItemInFolder(target);
      return { ok: true };
    } catch {
      try {
        const dir = path.dirname(target);
        await shell.openPath(dir);
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    }
  });

  ipcMain.handle('copy-image', async (_, imagePath: string, destDir: string) => {
    const src = String(imagePath ?? '');
    const dest = String(destDir ?? '');
    if (!src || !fs.existsSync(src)) return { ok: false, error: 'Image not found' };
    if (!dest || !fs.existsSync(dest)) return { ok: false, error: 'Destination does not exist' };
    try {
      const chain = resolveImageChain(src);
      fs.mkdirSync(dest, { recursive: true });
      const copied: string[] = [];
      let copiedBytes = 0;
      for (const item of chain) {
        if (!fs.existsSync(item)) continue;
        const target = path.join(dest, path.basename(item));
        fs.copyFileSync(item, target);
        copied.push(target);
        copiedBytes += fs.statSync(item).size;
      }
      return { ok: true, copied, bytes: copiedBytes, destPath: dest };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle('upload-to-cloud', async (_, imagePath: string) => {
    const src = String(imagePath ?? '');
    if (!src || !fs.existsSync(src)) return { ok: false, error: 'Image not found' };
    try {
      const chain = resolveImageChain(src);
      const profileS3 = s3ProfileFromSettings();
      const profileSftp = sftpProfileFromSettings();
      const profileFtp = ftpProfileFromSettings();
      const profileWebdav = webdavProfileFromSettings();
      const profileOneDrive = settingsManager.getSettings().cloud?.onedrive;
      const profileGDrive = settingsManager.getSettings().cloud?.gdrive;
      const useS3 = !!(profileS3?.accessKeyId && profileS3.bucket);
      const useSftp = !!(profileSftp?.host && profileSftp.username);
      const useFtp = !!(profileFtp?.host && profileFtp.username);
      const useWebdav = !!(profileWebdav?.host && profileWebdav.username && profileWebdav.password);
      const useOneDrive = !!(profileOneDrive?.clientId && profileOneDrive.refreshToken);
      const useGDrive = !!(profileGDrive?.clientId && profileGDrive.clientSecret && profileGDrive.refreshToken);
      if (!useS3 && !useSftp && !useFtp && !useWebdav && !useOneDrive && !useGDrive) {
        return {
          ok: false,
          error: 'No cloud profile configured. Set S3, SFTP, FTP, WebDAV, OneDrive or Google Drive credentials in Settings.'
        };
      }
      const uploaded: string[] = [];
      if (useS3) {
        const uri = `s3://${profileS3.bucket}${profileS3.prefix ? '/' + profileS3.prefix : ''}`;
        const config = resolveS3Config(profileS3, uri);
        const objectLock = buildObjectLock(config);
        const store = new S3Store(config);
        for (const item of chain) {
          if (!fs.existsSync(item)) continue;
          await store.putFile(item, path.basename(item), { objectLock });
          uploaded.push(`${config.prefix}/${path.basename(item)}`.replace(/^\/+/, ''));
        }
      }
      if (useSftp) {
        const store = new SftpStore({ config: resolveSftpConfig(profileSftp, `sftp://${profileSftp.host}`) });
        for (const item of chain) {
          if (!fs.existsSync(item)) continue;
          await store.put(path.basename(item), fs.readFileSync(item));
          uploaded.push(path.basename(item));
        }
      }
      if (useFtp) {
        const store = new FtpStore({ config: resolveFtpConfig(profileFtp, `ftp://${profileFtp.host}`) });
        for (const item of chain) {
          if (!fs.existsSync(item)) continue;
          const key = path.basename(item);
          // put() streams from an in-memory buffer for consistency with S3/SFTP
          // paths; images are large, so hand the path to uploadFile instead.
          await store.uploadFile(item, key);
          uploaded.push(key);
        }
      }
      if (useWebdav) {
        const scheme = profileWebdav!.scheme ?? 'webdavs';
        const store = new WebDavStore({
          config: resolveWebDavConfig(profileWebdav, `${scheme}://${profileWebdav!.host}`)
        });
        for (const item of chain) {
          if (!fs.existsSync(item)) continue;
          const key = path.basename(item);
          await store.uploadFile(item, key);
          uploaded.push(key);
        }
      }
      if (useOneDrive) {
        const store = new OneDriveStore({
          config: resolveOneDriveConfig(profileOneDrive, 'onedrive://')
        });
        for (const item of chain) {
          if (!fs.existsSync(item)) continue;
          const key = path.basename(item);
          await store.uploadFile(item, key);
          uploaded.push(key);
        }
      }
      if (useGDrive) {
        const store = new GDriveStore({ config: resolveGDriveConfig(profileGDrive, 'gdrive://') });
        for (const item of chain) {
          if (!fs.existsSync(item)) continue;
          const key = path.basename(item);
          await store.uploadFile(item, key);
          uploaded.push(key);
        }
      }
      return { ok: true, uploaded };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  // Disk health
  ipcMain.handle('check-disk-health', async (_, diskIndex: number) => {
    return checkDiskHealth(toDiskIndex(diskIndex));
  });

  // SMART health inventory across every physical disk (not just destinations).
  ipcMain.handle('get-media-health', async () => {
    const { inventoryMediaHealth } = await import('./utils/media-health');
    return inventoryMediaHealth();
  });

  // Disk tools
  ipcMain.handle('get-mbr-info', async (_, diskIndex: number) => {
    const { getMbrInfo } = await import('./utils/disk-tools');
    return getMbrInfo(toDiskIndex(diskIndex));
  });

  ipcMain.handle('get-mbr-raw', async (_, diskIndex: number) => {
    const { getMbrRaw } = await import('./utils/disk-tools');
    return getMbrRaw(toDiskIndex(diskIndex));
  });

  ipcMain.handle('bootrec-fix-mbr', async () => {
    const { bootRecFixMbr } = await import('./utils/disk-tools');
    return bootRecFixMbr();
  });

  ipcMain.handle('bootrec-rebuild-bcd', async () => {
    const { bootRecRebuildBcd } = await import('./utils/disk-tools');
    return bootRecRebuildBcd();
  });

  ipcMain.handle('chkdsk-scan', async (_, volume: string) => {
    const { chkdskScan } = await import('./utils/disk-tools');
    return chkdskScan(toChkdskVolume(volume));
  });

  ipcMain.handle('chkdsk-fix', async (_, volume: string) => {
    const { chkdskFix } = await import('./utils/disk-tools');
    return chkdskFix(toChkdskVolume(volume));
  });

  ipcMain.handle('chkdsk-bad-sectors', async (_, volume: string) => {
    const { chkdskBadSectors } = await import('./utils/disk-tools');
    return chkdskBadSectors(toChkdskVolume(volume));
  });

  ipcMain.handle('get-trim-status', async () => {
    const { getTrimStatus } = await import('./utils/disk-tools');
    return getTrimStatus();
  });

  ipcMain.handle('retrim-volume', async (_, volume: string) => {
    const { retrimVolume } = await import('./utils/disk-tools');
    return retrimVolume(toChkdskVolume(volume));
  });

  ipcMain.handle('get-smart-all-disks', async () => {
    const { getSmartAllDisks } = await import('./utils/disk-tools');
    return getSmartAllDisks();
  });

  // Anomaly detection across all known local destinations.
  ipcMain.handle('get-backup-anomalies', async () => {
    const { detectAnomalies } = await import('./backup/anomaly-detect');
    const destinations = getRecentDestinations();
    const results = [];
    for (const dir of destinations) {
      if (isNonFilesystemLocation(dir)) {
        continue;
      }
      try {
        results.push(detectAnomalies(dir));
      } catch {
        // no analytics history — skip
      }
    }
    return results;
  });

  // Non-destructive disk write/read performance test for a destination.
  ipcMain.handle('run-disk-perf', async (_, directory: string) => {
    const { runDiskPerfTest } = await import('./utils/disk-perf');
    return runDiskPerfTest(String(directory ?? ''));
  });

  // VSS (Volume Shadow Copy) maintenance.
  // The deep checks (writers/providers, snapshot smoke test, repair,
  // start/stop) need elevation and relaunch this app through the UAC prompt,
  // dispatching to the elevated helper's `vss` job handler.
  ipcMain.handle('get-vss-status', async () => {
    const { queryVssServiceState } = await import('./utils/vss');
    return queryVssServiceState();
  });
  ipcMain.handle('get-vss-volumes', async () => {
    const { enumerateVolumes } = await import('./utils/vss');
    return enumerateVolumes();
  });
  ipcMain.handle('inspect-vss', async () => {
    return launchElevatedJob<VssJob, unknown, VssJobResult>({ type: 'vss', operation: 'writers' }).promise;
  });
  ipcMain.handle('vss-smoke-test', async (_, volume: string) => {
    const { normalizeVolumeRoot } = await import('./utils/vss');
    return launchElevatedJob<VssJob, unknown, VssJobResult>({
      type: 'vss',
      operation: 'smoke-test',
      volume: normalizeVolumeRoot(String(volume ?? ''))
    }).promise;
  });
  ipcMain.handle('vss-repair', async () => {
    return launchElevatedJob<VssJob, unknown, VssJobResult>({ type: 'vss', operation: 'repair' }).promise;
  });
  ipcMain.handle('vss-service-control', async (_, action: string) => {
    const operation = action === 'stop' ? 'stop' : 'start';
    return launchElevatedJob<VssJob, unknown, VssJobResult>({ type: 'vss', operation }).promise;
  });

  // File browsing over a backup image
  type BrowsePartitionInfo = {
    partitionIndex: number;
    diskIndex?: number;
    size: number;
    offsetOnDisk: number;
    blockCount: number;
    fsType?: string;
    browsable?: boolean;
    reason?: string;
    label?: string;
    /** LUKS version wrapping this partition/logical volume (locked or unlocked). */
    luks?: 1 | 2;
  };
  ipcMain.handle('browse-partitions', async (_, imagePath: string, passphrase?: string, luksPassphrase?: string) => {
    const format = detectMacriumFormat(imagePath);
    let encrypted: boolean;
    let imageFormat: string;
    let partitions: BrowsePartitionInfo[];
    if (format) {
      const info = readMacriumImage(imagePath, passphrase);
      encrypted = info.encryption.enable;
      imageFormat = format === 'mrimgx' ? 'mrimgx' : 'mrimg';
      partitions = info.partitions.map((p, i) => {
        const { fsType, browsable, reason, luks } = detectPartitionFilesystem(imagePath, i, passphrase, luksPassphrase);
        return {
          partitionIndex: i,
          diskIndex: p.diskIndex,
          size: p.blockCount * p.blockSize,
          offsetOnDisk: p.dataStart,
          blockCount: p.blockCount,
          fsType,
          browsable,
          ...(luks ? { luks } : {}),
          ...(reason ? { reason } : {})
        };
      });
    } else {
      const info = readImageInfo(imagePath);
      encrypted = info.header.cipherId !== CIPHER_NONE;
      imageFormat = 'opbs';
      partitions = info.partitions
        .filter((p) => p.size > 0)
        .map((p) => {
          const { fsType, browsable, reason, luks } = detectPartitionFilesystem(
            imagePath,
            p.partitionIndex,
            passphrase,
            luksPassphrase
          );
          return {
            partitionIndex: p.partitionIndex,
            size: p.size,
            offsetOnDisk: p.offsetOnDisk,
            blockCount: p.blockCount,
            fsType,
            browsable,
            ...(luks ? { luks } : {}),
            ...(reason ? { reason } : {})
          };
        });
    }
    // LVM2 physical volumes list their visible logical volumes as additional
    // synthetic partitions so an ext4/XFS/etc. LV inside a PV can be browsed.
    // A LUKS-unlocked PV shows up as LVM2 PV here too (LVM on LUKS).
    const lvmPartitions: BrowsePartitionInfo[] = [];
    for (const p of partitions) {
      if (p.fsType !== 'LVM2 PV') continue;
      try {
        lvmPartitions.push(...listLvmBrowsePartitions(imagePath, p.partitionIndex, passphrase, luksPassphrase));
      } catch (error) {
        logger.warn(
          `browse-partitions: LVM scan failed for partition ${p.partitionIndex}: ` +
            `${error instanceof Error ? error.message : String(error)}`
        );
      }
    }
    if (lvmPartitions.length > 0) partitions.push(...lvmPartitions);
    return { encrypted, imageFormat, partitions };
  });

  ipcMain.handle(
    'browse-list',
    async (_, imagePath: string, partitionIndex: number, relPath: string, passphrase?: string, luksPassphrase?: string) => {
    try {
      const session = openBrowseSession(imagePath, partitionIndex, passphrase, luksPassphrase);
      return listDirectory(session, relPath ?? '');
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      logger.error(`browse-list failed: ${imagePath}#${partitionIndex} path="${relPath}": ${msg}`, error);
      if (msg.includes('Not an NTFS') || msg.includes('Not a FAT32') || msg.includes('Not an exFAT')) {
        throw new Error(
          'This partition uses an unsupported filesystem. NTFS, FAT32, exFAT, ext2/3/4 and XFS partitions can be browsed.',
          { cause: error }
        );
      }
      if (msg.includes('chain too long') || msg.includes('chain cycle') || msg.includes('chain spans')) {
        throw new Error(
          'This folder could not be read: the directory allocation chain on this volume is corrupt or unusually long. See the Logs page for details.',
          { cause: error }
        );
      }
      throw error;
    }
  });

  // One extraction at a time: it is a long, disk-heavy job and the window shows a single progress strip.
  let activeExtraction: RunningExtraction | null = null;
  const sendExtractProgress = (progress: { files: number; bytes: number; current: string }): void => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('browse-extract-progress', progress);
    }
  };

  ipcMain.handle(
    'browse-extract',
    async (
      _,
      imagePath: string,
      partitionIndex: number,
      relPath: string,
      outPath: string,
      passphrase?: string,
      luksPassphrase?: string
    ) => {
    if (activeExtraction) {
      throw new Error('Another extraction is already running. Wait for it to finish, or cancel it first.');
    }
    try {
      assertPartitionBrowsable(imagePath, partitionIndex);
      // Extraction reads and writes synchronously, so on this thread a large folder or file froze the
      // whole window until it finished. It runs on a worker, which opens its own session; this thread
      // only relays progress. Problems are collected there, so one unreadable file does not end the
      // extraction of the rest and the user is told exactly which files were skipped or renamed.
      const running = runExtractionInWorker(
        { imagePath, partitionIndex, passphrase, luksPassphrase, relPath, outPath },
        sendExtractProgress,
        () => sendExtractProgress({ files: 0, bytes: 0, current: relPath })
      );
      activeExtraction = running;
      const outcome = await running.promise;
      const problems: ExtractProblem[] = outcome.problems;
      for (const problem of problems) {
        logger.warn(`browse-extract ${problem.kind}: ${problem.path}: ${problem.reason}`);
      }
      if (outcome.cancelled) {
        logger.info(`browse-extract cancelled after ${outcome.files} file(s): ${imagePath}#${partitionIndex} "${relPath}"`);
      }
      return { ok: !outcome.cancelled, cancelled: outcome.cancelled, partial: outcome.partial, files: outcome.files, bytes: outcome.bytes, outPath, problems };
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      logger.error(
        `browse-extract failed: ${imagePath}#${partitionIndex} path="${relPath}" -> "${outPath}": ${msg}`,
        error
      );
      throw error;
    } finally {
      activeExtraction = null;
    }
  });

  ipcMain.handle('browse-extract-cancel', async () => {
    activeExtraction?.cancel();
    return { ok: true, running: activeExtraction !== null };
  });

  ipcMain.handle('browse-close', async () => {
    releaseBrowseResources('browse close');
  });

  // Read-only WinFsp mounts of image partitions (elevated helper)
  ipcMain.handle('winfsp-status', async () => {
    const available = winfspAvailable();
    return { available, note: available ? '' : winfspLoadNote() };
  });

  ipcMain.handle('mount-image', async (_, config) => {
    if (process.platform !== 'win32') {
      // FUSE needs no elevation, so there is no helper to launch: mount in
      // this process and remember how to unmount it.
      try {
        const { mountImage } = await import('./imaging/mount-manager');
        const handle = mountImage({
          imagePath: config.imagePath,
          partitionIndex: config.partitionIndex,
          label: config.label,
          passphrase: config.passphrase,
          luksPassphrase: config.luksPassphrase,
          mountPoint: config.mountPoint
        });
        const id = `mount-${crypto.randomUUID()}`;
        mountLaunchers.set(id, {
          cancel: () => {
            mountLaunchers.delete(id);
            handle.unmount();
          },
          mountPoint: handle.mountPoint
        });
        if (mainWindow) {
          mainWindow.webContents.send('mount-status', {
            id,
            state: 'mounted',
            mountPoint: handle.mountPoint
          });
        }
        return { ok: true, id, mountPoint: handle.mountPoint };
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
      }
    }
    if (!winfspAvailable()) {
      const note = winfspLoadNote();
      const detail = note && note !== 'not attempted' ? ` (${note})` : '';
      const error = `WinFsp is not installed. Install the WinFsp runtime (https://winfsp.dev) and try again.${detail}`;
      logger.warn(`mount-image rejected: ${error}`);
      return { ok: false, error };
    }
    const id = `mount-${crypto.randomUUID()}`;
    // A password-protected Reflect X image is opened with its derived key: the
    // job file is written to disk for the helper and must not hold the
    // passphrase (a wrong passphrase fails here, before the UAC prompt).
    const macriumKey = macriumJobKey(config.imagePath, config.passphrase);
    const job = {
      type: 'mount',
      imagePath: config.imagePath,
      partitionIndex: config.partitionIndex,
      driveLetter: config.driveLetter,
      label: config.label,
      ...(macriumKey ? { macriumKey } : { passphrase: config.passphrase }),
      ...(config.luksPassphrase ? { luksPassphrase: config.luksPassphrase } : {})
    };
    logger.info(`mount-image: launching helper for ${job.imagePath}#${job.partitionIndex} (${id})`);
    const launcher = launchElevatedJob<typeof job, MountJobProgress, MountJobResult>(job);
    mountLaunchers.set(id, { cancel: launcher.cancel, mountPoint: '' });

    // Resolve only once the mount is live (or has failed). Returning early
    // raced the progress event: the renderer set mountIdRef after the invoke
    // settled, so a fast mount-status could be dropped and leave "Mounting…".
    return await new Promise<{ ok: boolean; id: string; mountPoint?: string; error?: string }>((resolve) => {
      let settled = false;
      // Progress reports the live mount; the helper stays up until unmount. If
      // its pipe later drops, that is not a mount failure.
      let mounted = false;
      const finish = (value: { ok: boolean; id: string; mountPoint?: string; error?: string }): void => {
        if (settled) return;
        settled = true;
        resolve(value);
      };
      const timeout = setTimeout(() => {
        logger.warn(`mount-image timed out waiting for mount status (${id})`);
        launcher.cancel();
        finish({ ok: false, id, error: 'Mount timed out before the helper reported a status.' });
      }, 10 * 60 * 1000);

      launcher.onProgress((p) => {
        if (mainWindow) {
          // Mount UUID must win: the helper progress payload includes a native
          // numeric handle id that would otherwise clobber it on spread.
          const payload = { ...p, id };
          logger.info(`mount-status → renderer: state=${String(p?.state)} id=${id} mountPoint=${String((p as { mountPoint?: string })?.mountPoint ?? '')}`);
          mainWindow.webContents.send('mount-status', payload);
        } else {
          logger.warn(`mount-status dropped (no window): state=${String(p?.state)} id=${id}`);
        }
        if (p && (p as { state?: string }).state === 'mounted') {
          mounted = true;
          clearTimeout(timeout);
          const mountPoint = String((p as { mountPoint?: string }).mountPoint ?? '');
          const entry = mountLaunchers.get(id);
          if (entry) entry.mountPoint = mountPoint;
          // The Explorer drive menu exists only while something is mounted;
          // in dev the command would point at electron.exe, so skip it.
          if (app.isPackaged) {
            const result = registerDriveMenu();
            if (!result.ok) {
              logger.warn(`Drive context menu registration failed: ${result.failures.join('; ')}`);
            }
          }
          finish({ ok: true, id, mountPoint });
        }
      });

      launcher.promise
        .then((result) => {
          releaseMount(id);
          clearTimeout(timeout);
          const ok = result?.ok !== false;
          if (!ok) {
            logger.warn(`mount-image failed: ${result?.error ?? 'unknown error'} (${id})`);
          }
          if (mainWindow) {
            mainWindow.webContents.send('mount-status', {
              id,
              state: 'unmounted',
              ok,
              error: ok ? undefined : result?.error
            });
          }
          finish({
            ok,
            id,
            error: ok ? undefined : (result as { error?: string } | null)?.error ?? 'Mount failed'
          });
        })
        .catch((error: unknown) => {
          releaseMount(id);
          clearTimeout(timeout);
          const message = error instanceof Error ? error.message : String(error);
          if (mounted) {
            // The mount was already reported live. A later pipe drop means the
            // helper went away (normally on unmount), not that mounting failed.
            logger.warn(`mount helper exited after mount was live (${id}): ${message}`);
            if (mainWindow) {
              mainWindow.webContents.send('mount-status', { id, state: 'unmounted', ok: true });
            }
            return;
          }
          logger.warn(`mount-image failed: ${message} (${id})`);
          if (mainWindow) {
            mainWindow.webContents.send('mount-status', {
              id,
              state: 'unmounted',
              ok: false,
              error: message
            });
          }
          finish({ ok: false, id, error: message });
        });
    });
  });

  ipcMain.handle('unmount-image', async (_, id: string) => {
    const launcher = mountLaunchers.get(id);
    if (!launcher) return { ok: false, error: `No such mount: ${id}` };
    launcher.cancel();
    return { ok: true };
  });

  // Select a file to save (browse extraction target)
  ipcMain.handle('select-save-file', async (_, options) => {
    const result = await dialog.showSaveDialog(mainWindow!, {
      defaultPath: typeof options?.name === 'string' && options.name ? options.name : undefined,
      properties: ['createDirectory', 'showOverwriteConfirmation'],
      filters: options?.filters || []
    });
    return result.canceled ? undefined : result.filePath;
  });

  // Config builder: persist/refresh job config JSON files chosen via dialog
  ipcMain.handle('save-text-file', async (_, filePath: string, content: string) => {
    if (typeof filePath !== 'string' || typeof content !== 'string') {
      throw new Error('save-text-file requires a file path and content');
    }
    fs.writeFileSync(filePath, content, 'utf-8');
    return { ok: true, path: filePath };
  });

  ipcMain.handle('load-text-file', async (_, filePath: string) => {
    if (typeof filePath !== 'string') {
      throw new Error('load-text-file requires a file path');
    }
    return fs.readFileSync(filePath, 'utf-8');
  });

  // WinPE recovery media
  ipcMain.handle('media-check', async () => {
    const arch = peArchForProcess();
    const adk = locateAdk(arch);
    const node = resolveNodeExe();
    return {
      ok: !!adk,
      supported: process.platform === 'win32',
      arch,
      adkRoot: adk?.root ?? null,
      copype: adk?.copype ?? null,
      makeWinPEMedia: adk?.makeWinPEMedia ?? null,
      dism: adk?.dism ?? null,
      oscdimg: adk?.oscdimg ?? null,
      winpeBitlocker: !!adk?.winpeSecureStartupCab,
      node,
      ready: !!adk && !!adk.dism && !!node
    };
  });

  ipcMain.handle('media-create', async (event, options: MediaCreateOptions) => {
    return createRecoveryMedia({
      ...options,
      onProgress: (message: string) => {
        try {
          event.sender.send('media-progress', { message });
        } catch {
          /* renderer navigated away */
        }
      }
    });
  });

  // Drives offered by the USB target picker (label/size/bus, system drives excluded)
  ipcMain.handle('media-drives', async () => {
    const { listMediaDrives } = await import('./utils/media-drives');
    return await listMediaDrives();
  });

  // Restore after reboot into WinRE: stage/cancel a one-shot recovery restore
  ipcMain.handle('recovery-stage', async (event, config: RecoveryStageConfig) => {
    return stageRecoveryRestore(config, {
      onProgress: (message: string) => {
        try {
          event.sender.send('recovery-progress', { message });
        } catch {
          /* renderer navigated away */
        }
      }
    });
  });

  ipcMain.handle('recovery-cleanup', async () => {
    return cleanupRecovery();
  });

  ipcMain.handle('recovery-status', async () => {
    return readRecoveryStatus();
  });

  ipcMain.handle('recovery-reboot', async () => {
    return rebootToRecovery();
  });

  // BitLocker volume status. elevate:true costs one UAC prompt; the renderer
  // only asks for it from an explicit "Check" action, never automatically.
  ipcMain.handle('bitlocker-status', async (_, options?: { elevate?: boolean; refresh?: boolean }) => {
    if (process.platform === 'linux') {
      const { listLinuxBitlockerVolumes } = await import('./utils/bitlocker-linux');
      const result = await listLinuxBitlockerVolumes();
      return {
        ok: result.ok,
        source: 'linux-bitlk',
        volumes: result.volumes.map((v) => ({
          letter: v.device,
          volumeType: 'BitLocker',
          locked: v.locked,
          protectionOn: true,
          conversion: v.locked ? 'FullyEncrypted' : 'FullyDecrypted',
          protectors: v.protectors.map((p) => ({ type: p.type }))
        })),
        ...(result.error ? { error: result.error } : {})
      };
    }
    const { listBitlockerStatus } = await import('./utils/bitlocker');
    return listBitlockerStatus(options ?? {});
  });

  // Unlock a locked volume with a recovery password. Costs one UAC prompt on
  // Windows (the password travels in the elevated child's environment, never
  // in the script or on a command line); WinPE runs manage-bde directly.
  ipcMain.handle('bitlocker-unlock', async (_, options: { letter: string; recoveryPassword: string }) => {
    const { unlockVolume } = await import('./utils/bitlocker-unlock');
    if (!options || typeof options.letter !== 'string' || typeof options.recoveryPassword !== 'string') {
      return { ok: false, letter: '', source: 'windows', error: 'Missing letter or recovery password.' };
    }
    return unlockVolume(options.letter, options.recoveryPassword);
  });

  // Decrypt a sidecar's recovery keys for the viewer. The passphrase is
  // handled in memory only — never logged, never stored.
  ipcMain.handle('bitlocker-keys-read', async (_, options: { imagePath: string; passphrase: string }) => {
    const { readRecoveryKeys } = await import('./utils/bitlocker-capture');
    if (!options || typeof options.imagePath !== 'string' || typeof options.passphrase !== 'string') {
      return { ok: false, error: 'Missing image path or passphrase.' };
    }
    return readRecoveryKeys(options.imagePath, options.passphrase);
  });

  // Silent Windows ADK install (bootstraps downloaded, installed via one UAC prompt)
  ipcMain.handle('adk-install', async (_, options?: { adkSetup?: string; adkWinPe?: string; installPath?: string }) => {
    return installAdkExe(options ?? {});
  });

  // Silent per-user Node.js runtime install (portable zip, no UAC, no admin)
  ipcMain.handle('node-install', async () => {
    return installNodeRuntime();
  });

  // Silent WinFsp runtime install, then re-check availability
  ipcMain.handle('winfsp-install', async () => {
    const result = await installWinfsp();
    let available: boolean;
    try {
      available = winfspAvailable();
    } catch {
      available = false;
    }
    return { ...result, available };
  });

  // Cloud S3 connection check using the saved cloud profile
  ipcMain.handle('verify-s3', async () => {
    const profile = s3ProfileFromSettings();
    const uri = `s3://${profile?.bucket ?? ''}${profile?.prefix ? '/' + profile.prefix : ''}`;
    try {
      if (!profile?.accessKeyId || !profile.secretAccessKey) {
        throw new Error('S3 access keys are not configured');
      }
      if (!profile.bucket) {
        throw new Error('S3 bucket is not configured');
      }
      const config = resolveS3Config(profile, uri);
      const store = new S3Store(config);
      const keys = await store.listWithMeta(config.prefix);
      return { ok: true, keys };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : 'Connection failed' };
    }
  });

  // Cloud SFTP connection check using the saved cloud profile
  ipcMain.handle('verify-sftp', async () => {
    const profile = sftpProfileFromSettings();
    try {
      if (!profile?.host) {
        throw new Error('SFTP host is not configured');
      }
      if (!profile.username) {
        throw new Error('SFTP username is not configured');
      }
      if (!profile.password && !profile.privateKey) {
        throw new Error('SFTP password or private key is not configured');
      }
      const uri = `sftp://${profile.host}${profile.remotePath ? '/' + profile.remotePath : ''}`;
      const config = resolveSftpConfig(profile, uri);
      const store = new SftpStore({ config });
      const keys = await store.list();
      return { ok: true, count: keys.length };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : 'Connection failed' };
    }
  });

  // Cloud FTP/FTPS connection check using the saved cloud profile
  ipcMain.handle('verify-ftp', async () => {
    const profile = ftpProfileFromSettings();
    try {
      if (!profile?.host) {
        throw new Error('FTP host is not configured');
      }
      if (!profile.username) {
        throw new Error('FTP username is not configured');
      }
      if (!profile.password) {
        throw new Error('FTP password is not configured');
      }
      const uri = `ftp://${profile.host}${profile.remotePath ? '/' + profile.remotePath : ''}`;
      const config = resolveFtpConfig(profile, uri);
      const store = new FtpStore({ config });
      const keys = await store.list();
      return { ok: true, count: keys.length, secure: config.secure };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : 'Connection failed' };
    }
  });

  // Cloud OneDrive / Google Drive OAuth sign-in (user-supplied client IDs)
  ipcMain.handle('signin-onedrive', async (_, opts: { clientId?: string; tenant?: string; remotePath?: string } = {}) => {
    try {
      const clientId = String(opts.clientId ?? '').trim();
      const tenant = String(opts.tenant ?? '').trim() || 'common';
      const remotePath = String(opts.remotePath ?? '').trim();
      const result = await signInOneDrive({ clientId, tenant, openUrl: (url) => shell.openExternal(url) });
      const s = settingsManager.getSettings();
      settingsManager.updateSettings({
        cloud: {
          ...s.cloud,
          onedrive: {
            ...s.cloud.onedrive,
            clientId,
            tenant,
            remotePath: remotePath || s.cloud.onedrive.remotePath,
            refreshToken: result.refreshToken,
            account: result.account
          }
        }
      });
      return { ok: true, account: result.account };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : 'OneDrive sign-in failed' };
    }
  });
  ipcMain.handle('signout-onedrive', async () => {
    const s = settingsManager.getSettings();
    settingsManager.updateSettings({
      cloud: { ...s.cloud, onedrive: { ...s.cloud.onedrive, refreshToken: '', account: '' } }
    });
    return { ok: true };
  });
  ipcMain.handle('verify-onedrive', async () => {
    try {
      const config = resolveOneDriveConfig(oneDriveProfileFromSettings(), 'onedrive://');
      if (!config.clientId || !config.refreshToken) throw new Error('OneDrive is not signed in');
      const keys = await new OneDriveStore({ config }).list();
      return { ok: true, count: keys.length };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : 'Connection failed' };
    }
  });
  ipcMain.handle('signin-gdrive', async (_, opts: { clientId?: string; clientSecret?: string; remotePath?: string } = {}) => {
    try {
      const clientId = String(opts.clientId ?? '').trim();
      const clientSecret = String(opts.clientSecret ?? '').trim();
      const remotePath = String(opts.remotePath ?? '').trim();
      const result = await signInGDrive({ clientId, clientSecret, openUrl: (url) => shell.openExternal(url) });
      const s = settingsManager.getSettings();
      settingsManager.updateSettings({
        cloud: {
          ...s.cloud,
          gdrive: {
            ...s.cloud.gdrive,
            clientId,
            clientSecret,
            remotePath: remotePath || s.cloud.gdrive.remotePath,
            refreshToken: result.refreshToken,
            account: result.account
          }
        }
      });
      return { ok: true, account: result.account };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : 'Google Drive sign-in failed' };
    }
  });
  ipcMain.handle('signout-gdrive', async () => {
    const s = settingsManager.getSettings();
    settingsManager.updateSettings({
      cloud: { ...s.cloud, gdrive: { ...s.cloud.gdrive, refreshToken: '', account: '' } }
    });
    return { ok: true };
  });
  ipcMain.handle('verify-gdrive', async () => {
    try {
      const config = resolveGDriveConfig(gDriveProfileFromSettings(), 'gdrive://');
      if (!config.clientId || !config.clientSecret || !config.refreshToken) throw new Error('Google Drive is not signed in');
      const keys = await new GDriveStore({ config }).list();
      return { ok: true, count: keys.length };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : 'Connection failed' };
    }
  });

  ipcMain.handle('run-doctor', async () => {
    return collectDoctorReport(settingsManager.getSettings());
  });
  ipcMain.handle('save-doctor-report', async (_, report: unknown) => {
    try {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const saveOptions: Electron.SaveDialogOptions = {
        defaultPath: path.join(os.homedir(), `opbs-doctor-${stamp}.json`),
        filters: [{ name: 'JSON', extensions: ['json'] }]
      };
      const picked = mainWindow
        ? await dialog.showSaveDialog(mainWindow, saveOptions)
        : await dialog.showSaveDialog(saveOptions);
      if (picked.canceled || !picked.filePath) return { ok: false, canceled: true };
      fs.writeFileSync(picked.filePath, JSON.stringify(report ?? {}, null, 2), 'utf8');
      return { ok: true, path: picked.filePath };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });

  // Cloud WebDAV connection check using the saved cloud profile
  ipcMain.handle('verify-webdav', async () => {
    const profile = webdavProfileFromSettings();
    try {
      if (!profile?.host) throw new Error('WebDAV host is not configured');
      if (!profile.username || !profile.password) {
        throw new Error('WebDAV username and password are not configured');
      }
      const scheme = profile.scheme ?? 'webdavs';
      const uri = `${scheme}://${profile.host}${profile.remotePath ? '/' + profile.remotePath : ''}`;
      const config = resolveWebDavConfig(profile, uri);
      const store = new WebDavStore({ config });
      const keys = await store.list();
      return { ok: true, count: keys.length };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : 'Connection failed' };
    }
  });

  // Immutable repositories (Repositories view)
  ipcMain.handle('repo-open', async (_event, dir: string) => {
    try {
      const { isRepository, repoOverview } = await import('./imaging/repository');
      const { openRepoSession } = await import('./imaging/repo-s3');
      const session = await openRepoSession(dir, { s3Profile: s3ProfileFromSettings() ?? undefined });
      if (!isRepository(session.dir)) {
        return { ok: false, notRepo: true, error: `Not an OPBS repository: ${dir}` };
      }
      let imageIndex: import('./imaging/repository').RepoImageIndex | undefined;
      if (session.isS3 && session.store) {
        const { listRemoteVolumes } = await import('./imaging/repo-remote');
        const sizes = await listRemoteVolumes(session.store);
        imageIndex = { names: new Set(sizes.keys()), sizes };
      }
      return { ok: true, target: dir, s3Repo: session.isS3, ...repoOverview(session.dir, { imageIndex }) };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (/Not an OPBS repository/.test(message)) {
        return { ok: false, notRepo: true, error: message };
      }
      return { ok: false, error: message };
    }
  });

  ipcMain.handle(
    'repo-init',
    async (
      _event,
      options: { dir: string; lockDays?: number; passphrase?: string; remote?: { uri: string; lockMode?: 'GOVERNANCE' | 'COMPLIANCE' } }
    ) => {
      try {
        const { initRepository } = await import('./imaging/repository');
        const result = await initRepository(options.dir, {
          lockDays: options.lockDays,
          ...(options.passphrase ? { passphrase: options.passphrase } : {}),
          ...(options.remote ? { remote: options.remote } : {}),
          s3Profile: s3ProfileFromSettings() ?? undefined
        });
        return { ok: true, header: result.header, keyfile: result.keyfilePath ?? null };
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
      }
    }
  );

  ipcMain.handle('repo-verify', async (event, options: { dir: string; fast?: boolean; passphrase?: string; anchorTarget?: string }) => {
    try {
      const onProgress = (message: string) => {
        try {
          event.sender.send('repo-progress', { message });
        } catch {
          // Renderer navigated away mid-verify.
        }
      };
      const keyOpts = { ...(options.passphrase ? { passphrase: options.passphrase } : {}) };
      const s3Profile = s3ProfileFromSettings() ?? undefined;
      const { openRepoSession } = await import('./imaging/repo-s3');
      const session = await openRepoSession(options.dir, { s3Profile });
      const remoteOnly = session.isS3;
      if (options.anchorTarget) {
        const { verifyWithAnchor } = await import('./imaging/repo-anchor');
        return await verifyWithAnchor(session.dir, {
          fast: options.fast,
          ...keyOpts,
          onProgress,
          anchorTarget: options.anchorTarget,
          remoteOnly,
          s3Profile,
          sftpProfile: sftpProfileFromSettings() ?? undefined
        });
      }
      const { verifyRepository } = await import('./imaging/repository');
      return await verifyRepository(session.dir, { fast: options.fast, ...keyOpts, onProgress, remoteOnly, s3Profile });
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
        problems: [],
        states: [],
        signaturesVerified: false
      };
    }
  });

  ipcMain.handle(
    'repo-audit',
    async (_, options: { dir: string; passphrase?: string; anchorTarget?: string }) => {
      try {
        const { buildRepoAudit, renderRepoAudit } = await import('./imaging/repo-audit');
        const { openRepoSession } = await import('./imaging/repo-s3');
        const session = await openRepoSession(options.dir, {
          s3Profile: s3ProfileFromSettings() ?? undefined
        });
        const report = await buildRepoAudit(session.dir, {
          ...(options.passphrase ? { passphrase: options.passphrase } : {}),
          ...(options.anchorTarget
            ? {
                anchorTarget: options.anchorTarget,
                s3Profile: s3ProfileFromSettings() ?? undefined,
                sftpProfile: sftpProfileFromSettings() ?? undefined
              }
            : {})
        });
        return { ok: true, report, text: renderRepoAudit(report) };
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
      }
    }
  );

  ipcMain.handle('repo-anchor', async (_event, options: { dir: string; target: string }) => {
    try {
      const { writeRepositoryAnchor } = await import('./imaging/repo-anchor');
      const { openRepoSession } = await import('./imaging/repo-s3');
      const session = await openRepoSession(options.dir, { s3Profile: s3ProfileFromSettings() ?? undefined });
      const result = await writeRepositoryAnchor(session.dir, options.target, {
        s3Profile: s3ProfileFromSettings() ?? undefined,
        sftpProfile: sftpProfileFromSettings() ?? undefined
      });
      return { ok: true, ...result };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });

  ipcMain.handle('repo-prune', async (_event, options: { dir: string; dryRun?: boolean; passphrase?: string }) => {
    let session: import('./imaging/repo-s3').RepoSession | undefined;
    try {
      const { pruneRepository } = await import('./imaging/repository');
      const { openRepoSession } = await import('./imaging/repo-s3');
      session = await openRepoSession(options.dir, { s3Profile: s3ProfileFromSettings() ?? undefined });
      const result = await pruneRepository(session.dir, {
        dryRun: options.dryRun,
        ...(options.passphrase ? { passphrase: options.passphrase } : {}),
        s3Profile: s3ProfileFromSettings() ?? undefined,
        remoteOnly: session.isS3
      });
      return { ok: true, ...result };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    } finally {
      // Prune appends per image — flush partial progress even on failure.
      if (session) {
        try {
          await session.flush();
        } catch {
          // Surface on the next open/verify; the local cache still holds it.
        }
      }
    }
  });

  ipcMain.handle('repo-unlock', async (_event, options: { dir: string; target: string; passphrase?: string }) => {
    let session: import('./imaging/repo-s3').RepoSession | undefined;
    try {
      const { unlockRepository } = await import('./imaging/repository');
      const { openRepoSession } = await import('./imaging/repo-s3');
      session = await openRepoSession(options.dir, { s3Profile: s3ProfileFromSettings() ?? undefined });
      const unlocked = await unlockRepository(session.dir, options.target, {
        ...(options.passphrase ? { passphrase: options.passphrase } : {}),
        remoteOnly: session.isS3
      });
      return { ok: true, unlocked };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    } finally {
      if (session) {
        try {
          await session.flush();
        } catch {
          // Best-effort — a failed flush surfaces on the next operation.
        }
      }
    }
  });

  // Versioned file/folder backups. The GUI uses the same in-process engine as
  // `--cli files`, so both paths write identical artifacts. Failures come back
  // as result objects; an IPC rejection would read as an unknown error in the
  // page and lose the engine's own wording.
  const fileKeyOptions = (options: { passphrase?: string; keyfile?: string }) => ({
    ...(options.passphrase ? { passphrase: options.passphrase } : {}),
    ...(options.keyfile ? { keyfile: options.keyfile } : {})
  });
  const fileError = (error: unknown) => ({
    ok: false,
    error: error instanceof Error ? error.message : String(error)
  });

  ipcMain.handle(
    'files-backup',
    async (
      event,
      options: {
        config: unknown;
        passphrase?: string;
        keyfile?: string;
        dryRun?: boolean;
        mirrorTarget?: string;
        applyMirror?: boolean;
        allowDeletes?: boolean;
        confirmDeletes?: boolean;
        deletions?: 'off' | 'quarantine';
        stagingPath?: string;
        quarantinePath?: string;
      }
    ) => {
      const dryRun = options.dryRun === true;
      const labels: OperationNoticeLabels<FileBackupResult> = {
        successTitle: t(
          dryRun
            ? 'main.notify.fileBackup.titleSuccessDryRun'
            : 'main.notify.fileBackup.titleSuccess'
        ),
        failureTitle: t('main.notify.fileBackup.titleFailure'),
        successBody: (result) =>
          t('main.notify.fileBackup.bodySuccess', {
            dryRun: dryRun ? t('main.notify.fileBackup.dryRunSuffix') : '',
            warnings: warningSuffix(result.warnings),
            bytes: formatNotificationBytes(result.bytesRead),
            files: result.filesRead
          }),
        failureBody: (result) =>
          clipForNotification(
            result.mirror?.problems.join('; ') ||
              failureMessageFromResult(result) ||
              t('main.notify.fileBackup.failureFallback')
          )
      };
      try {
        const { runFileBackup } = await import('./files/backup');
        const result = await runFileBackup(options.config, {
          ...fileKeyOptions(options),
          dryRun,
          ...(options.mirrorTarget ? { mirrorTarget: options.mirrorTarget } : {}),
          applyMirror: options.applyMirror === true,
          allowDeletes: options.allowDeletes === true,
          confirmDeletes: options.confirmDeletes === true,
          deletions: options.deletions,
          ...(options.stagingPath ? { stagingPath: options.stagingPath } : {}),
          ...(options.quarantinePath ? { quarantinePath: options.quarantinePath } : {}),
          onProgress: (progress) => {
            try {
              event.sender.send('files-backup-progress', progress);
            } catch {
              // Renderer navigated away mid-run.
            }
          }
        });
        announceOperationResult(labels, result);
        return result;
      } catch (error) {
        announceOperationFailure(labels.failureTitle, error);
        return fileError(error);
      }
    }
  );

  ipcMain.handle('files-list', async (_event, options: { repo: string }) => {
    try {
      const { listFileSnapshots } = await import('./files/prune');
      return { ok: true, snapshots: listFileSnapshots(options.repo) };
    } catch (error) {
      return { ...fileError(error), snapshots: [] };
    }
  });

  ipcMain.handle(
    'files-verify',
    async (
      _event,
      options: { repo: string; id?: string; fast?: boolean; passphrase?: string; keyfile?: string }
    ) => {
      try {
        const { verifyFileSnapshots } = await import('./files/verify');
        return await verifyFileSnapshots(options.repo, {
          ...fileKeyOptions(options),
          ...(options.id ? { id: options.id } : {}),
          fast: options.fast === true
        });
      } catch (error) {
        return { ...fileError(error), problems: [], snapshots: [], signaturesVerified: false };
      }
    }
  );

  ipcMain.handle(
    'files-restore',
    async (
      _event,
      options: {
        repo: string;
        id: string;
        target: string;
        include?: string[];
        overwrite?: 'skip' | 'replace' | 'rename';
        passphrase?: string;
        keyfile?: string;
      }
    ) => {
      const labels: OperationNoticeLabels<FileRestoreResult> = {
        successTitle: t('main.notify.fileRestore.titleSuccess'),
        failureTitle: t('main.notify.fileRestore.titleFailure'),
        successBody: (result) =>
          t('main.notify.fileRestore.bodySuccess', {
            warnings: warningSuffix(result.warnings),
            count: result.restored.length,
            target: path.basename(result.target)
          })
      };
      try {
        const { restoreFileSnapshot } = await import('./files/restore');
        const result = restoreFileSnapshot({
          ...fileKeyOptions(options),
          repoDir: options.repo,
          id: options.id,
          target: options.target,
          include: options.include ?? [],
          overwrite: options.overwrite ?? 'skip'
        });
        announceOperationResult(labels, result);
        return result;
      } catch (error) {
        announceOperationFailure(labels.failureTitle, error);
        return fileError(error);
      }
    }
  );

  ipcMain.handle(
    'files-prune',
    async (
      _event,
      options: {
        repo: string;
        keep?: number;
        apply?: boolean;
        passphrase?: string;
        keyfile?: string;
      }
    ) => {
      try {
        const { pruneFileSnapshots } = await import('./files/prune');
        return await pruneFileSnapshots(options.repo, {
          ...fileKeyOptions(options),
          keep: options.keep ?? 3,
          apply: options.apply === true
        });
      } catch (error) {
        return fileError(error);
      }
    }
  );

  ipcMain.handle(
    'files-mirror',
    async (
      _event,
      options: {
        repo: string;
        id: string;
        target: string;
        apply?: boolean;
        allowDeletes?: boolean;
        confirmDeletes?: boolean;
        deletions?: 'off' | 'quarantine';
        stagingPath?: string;
        quarantinePath?: string;
        passphrase?: string;
        keyfile?: string;
      }
    ) => {
      try {
        const { loadHeader, resolveRepoKey } = await import('./imaging/repository');
        const { deriveFileKeys } = await import('./files/crypto');
        const { loadSnapshotManifest } = await import('./files/verify');
        const { runFileMirror } = await import('./files/mirror');
        const keys = fileKeyOptions(options);
        const repoKey = resolveRepoKey(loadHeader(options.repo), keys);
        const { manifest } = loadSnapshotManifest(options.repo, options.id, deriveFileKeys(repoKey).enc);
        return await runFileMirror({
          repoDir: options.repo,
          manifest,
          target: options.target,
          apply: options.apply === true,
          allowDeletes: options.allowDeletes === true,
          confirmDeletes: options.confirmDeletes === true,
          deletions: options.deletions ?? 'off',
          ...(options.stagingPath ? { stagingPath: options.stagingPath } : {}),
          ...(options.quarantinePath ? { quarantinePath: options.quarantinePath } : {}),
          repoKey
        });
      } catch (error) {
        const failure = fileError(error);
        return { ...failure, problems: [failure.error] };
      }
    }
  );
}
