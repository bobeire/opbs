import { useState, useEffect, useCallback, lazy, Suspense } from 'react';
import Dashboard from './components/Dashboard';
import ToastHost from './components/ToastHost';
import AdkPrompt from './components/AdkPrompt';
import SplashScreen from './components/SplashScreen';
import { applyTheme } from './lib/theme';
import { normalizeInterfaceMode, type InterfaceMode } from './lib/interface-mode';
import { useI18n } from './lib/i18n/I18nProvider';

// Pages load on first visit so the startup bundle stays focused on the shell
// and dashboard. Each import is a separate renderer chunk.
const BackupWizard = lazy(() => import('./components/BackupWizard'));
const RestoreWizard = lazy(() => import('./components/RestoreWizard'));
const MigrateWizard = lazy(() => import('./components/MigrateWizard'));
const Settings = lazy(() => import('./components/Settings'));
const Schedules = lazy(() => import('./components/Schedules'));
const ConfigBuilder = lazy(() => import('./components/ConfigBuilder'));
const VssView = lazy(() => import('./components/VssView'));
const BrowseView = lazy(() => import('./components/BrowseView'));
const MediaView = lazy(() => import('./components/MediaView'));
const LogViewer = lazy(() => import('./components/LogViewer'));
const NetworkView = lazy(() => import('./components/NetworkView'));
const PartitionCopy = lazy(() => import('./components/PartitionCopy'));
const DiskTools = lazy(() => import('./components/DiskTools'));
const Repositories = lazy(() => import('./components/Repositories'));
const FileBackupView = lazy(() => import('./components/FileBackupView'));
const StandardHome = lazy(() => import('./components/StandardHome'));

type Page =
  | 'dashboard'
  | 'backup'
  | 'restore'
  | 'migrate'
  | 'copy'
  | 'disks'
  | 'repositories'
  | 'files'
  | 'browse'
  | 'media'
  | 'schedules'
  | 'builder'
  | 'network'
  | 'logs'
  | 'vss'
  | 'settings';

interface BackupIntent {
  destinationPath?: string;
  allDisks?: boolean;
}

interface BrowseIntent {
  imagePath: string;
  autoMount?: boolean;
}

/** Startup report of a staged recovery restore that ran at boot. */
interface RecoveryNotice {
  kind: 'success' | 'error';
  title: string;
  body: string;
  /** Warnings reported by the restore that ran in the recovery environment. */
  details?: string[];
}

/**
 * When a recovery restore actually ran, for a report shown at the next
 * launch. Returns null when the marker has no usable time (the batch
 * fallback writes a locale date string we cannot reliably parse) — the
 * caller then says it is an earlier restore without naming a time.
 */
function formatRecoveryWhen(finishedAt?: string): string | null {
  if (!finishedAt) return null;
  const parsed = new Date(finishedAt);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit'
  });
}

/** Payload of the 'backup-progress' IPC event (mirrors BackupProgress in main; feeds BackupWizard's activeProgress). */
interface BackupProgress {
  phase: string;
  percentComplete: number;
  bytesProcessed: number;
  totalBytes: number;
  speed: number;
  estimatedTimeRemaining: number;
  currentPartition: string;
  resuming?: boolean;
  verifyDone?: number;
  verifyTotal?: number;
  /** Set on the 'completed' event — the image just written. */
  imagePath?: string;
}

function App() {
  const { t, setLanguage } = useI18n();
  const [currentPage, setCurrentPage] = useState<Page>('dashboard');
  const [backupIntent, setBackupIntent] = useState<BackupIntent | null>(null);
  const [restoreIntent, setRestoreIntent] = useState<{ imagePath?: string; mode?: 'restore' | 'clone' } | null>(null);
  const [browseIntent, setBrowseIntent] = useState<BrowseIntent | null>(null);
  const [backupRunning, setBackupRunning] = useState(false);
  const [lastBackupProgress, setLastBackupProgress] = useState<BackupProgress | null>(null);
  const [recoveryNotice, setRecoveryNotice] = useState<RecoveryNotice | null>(null);
  const [interfaceMode, setInterfaceMode] = useState<InterfaceMode>('advanced');
  const [appVersion, setAppVersion] = useState<string>('');
  const [initialDataReady, setInitialDataReady] = useState(false);
  const [splashMinElapsed, setSplashMinElapsed] = useState(false);

  // Splash stays up briefly (avoids a flash) and never blocks forever even if
  // the dashboard's drive/backup queries hang.
  useEffect(() => {
    const minTimer = setTimeout(() => setSplashMinElapsed(true), 700);
    const hardCap = setTimeout(() => setInitialDataReady(true), 8000);
    return () => {
      clearTimeout(minTimer);
      clearTimeout(hardCap);
    };
  }, []);

  const handleDashboardLoaded = useCallback(() => setInitialDataReady(true), []);

  // Standard view's visible way back to the full tool set. No modal: the
  // switch applies immediately and only changes the shell; it does not touch
  // disks, schedules, or running jobs.
  const switchToAdvanced = useCallback(async () => {
    try {
      const saved = await window.electronAPI.updateSettings({ interfaceMode: 'advanced' });
      setInterfaceMode(normalizeInterfaceMode(saved?.interfaceMode));
    } catch {
      // Keep the current view if the setting could not be saved.
    }
  }, []);

  // Hidden until the dashboard's drive/backup data is loaded (and a minimum
  // display time has passed). A file-association open landing on another page
  // hides it immediately — that data isn't what it's waiting for.
  const splashVisible = currentPage === 'dashboard' && !(initialDataReady && splashMinElapsed);

  useEffect(() => {
    void window.electronAPI.getVersion().then((v) => setAppVersion(v));
    // Theme and interface mode: authoritative settings values over first paint.
    // Unknown/missing modes resolve to Advanced so existing installs look the
    // same as before this opt-in existed.
    void window.electronAPI.getSettings().then((s) => {
      applyTheme(s?.theme);
      setInterfaceMode(normalizeInterfaceMode(s?.interfaceMode));
      setLanguage(s?.language);
    });
    // `--open-page <page>` startup flag: pulled here (not pushed at
    // did-finish-load) so the nav can't race listener registration.
    void window.electronAPI.takeStartupNav().then((page) => {
      if (page) setCurrentPage(page);
    });
    // Update check happens in main at startup (initAutoUpdater); calling it
    // here too would make background checks indistinguishable from the
    // manual "Check for updates" button.
  }, [setLanguage]);

  // A staged recovery restore runs outside OPBS (reboot into WinRE); report
  // its result once when OPBS next starts. A restore that is staged but has
  // not run yet is deliberately not nagged about here — the Restore page owns
  // that flow.
  useEffect(() => {
    let alive = true;
    void window.electronAPI
      .recoveryStatus()
      .then((status) => {
        // An interrupted restore outranks an ordinary report: it can mean a
        // half-written disk, and it is the thing a person needs to know about
        // first.
        const interrupted = status?.interruptedRestore;
        if (alive && interrupted) {
          const target =
            typeof interrupted.targetDiskIndex === 'number'
              ? t('app.recovery.interrupted.targetDisk', { index: interrupted.targetDiskIndex })
              : t('app.recovery.interrupted.targetFallback');
          setRecoveryNotice({
            kind: 'error',
            title: t('app.recovery.interrupted.title'),
            body: t('app.recovery.interrupted.body', {
              image: interrupted.imagePath,
              target
            }),
            details: interrupted.startedAt
              ? [t('app.recovery.interrupted.started', { time: interrupted.startedAt })]
              : undefined
          });
          return;
        }
        const result = status?.pendingResult;
        if (!alive || !result) return;
        const warnings = result.warnings ?? [];
        const logNote = result.logPath
          ? t('app.recovery.logNote', { path: result.logPath })
          : '';
        // This reports something that already happened, often hours ago. The
        // toast never auto-hides, so without a time in it the user reads it as
        // belonging to whatever job they just ran (field report 2026-11-02:
        // "at the end of a successful backup, I get a message saying the
        // restore was successful"). Say when, and say it is not now.
        const when = formatRecoveryWhen(result.finishedAt);
        const history = when
          ? t('app.recovery.history.when', { when })
          : t('app.recovery.history.generic');
        setRecoveryNotice(
          result.ok
            ? {
                kind: 'success',
                title:
                  t('app.recovery.earlier.titlePrefix') +
                  (warnings.length === 0
                    ? t('app.recovery.earlier.finished')
                    : warnings.length === 1
                      ? t('app.recovery.earlier.finishedOneWarning')
                      : t('app.recovery.earlier.finishedWarnings', { count: warnings.length })),
                body:
                  history +
                  (warnings.length > 0
                    ? t('app.recovery.earlier.reportedMessages')
                    : t('app.recovery.earlier.completed')) +
                  logNote,
                details: warnings.length > 0 ? warnings : undefined
              }
            : {
                kind: 'error',
                title: t('app.recovery.earlier.failedTitle'),
                body:
                  history +
                  t('app.recovery.earlier.didNotComplete') +
                  (typeof result.exitCode === 'number'
                    ? t('app.recovery.earlier.exitCode', { code: result.exitCode })
                    : '') +
                  '.' +
                  (result.error ? t('app.recovery.earlier.errorSuffix', { error: result.error }) : '') +
                  t('app.recovery.earlier.failureTail') +
                  logNote,
                details: warnings.length > 0 ? warnings : undefined
              }
        );
      })
      .catch(() => {
        // A failed status check has nothing to report — stay silent.
      });
    return () => {
      alive = false;
    };
  }, [t]);

  // Track backup state globally so it persists across navigation
  useEffect(() => {
    void window.electronAPI.isBackupRunning().then((running) => setBackupRunning(running));
    const cleanup = window.electronAPI.onBackupProgress((p: BackupProgress) => {
      setBackupRunning(true);
      setLastBackupProgress(p);
      if (p.phase === 'completed' || p.phase === 'error') {
        setBackupRunning(false);
      }
    });
    return cleanup;
  }, []);

  useEffect(() => {
    const cleanup = window.electronAPI.onNav((page) => {
      if (page === 'browse' || page === 'backup' || page === 'restore' || page === 'schedules' || page === 'vss' || page === 'copy' || page === 'disks' || page === 'repositories' || page === 'files') {
        setCurrentPage(page);
      }
    });
    return cleanup;
  }, []);

  useEffect(() => {
    const cleanup = window.electronAPI.onOpenImage((payload) => {
      if (payload.verb === 'restore') {
        setRestoreIntent({ imagePath: payload.imagePath, mode: 'restore' });
        setCurrentPage('restore');
      } else {
        setBrowseIntent({ imagePath: payload.imagePath, autoMount: payload.verb === 'mount' });
        setCurrentPage('browse');
      }
    });
    return cleanup;
  }, []);

  const renderPage = () => {
    switch (currentPage) {
      case 'backup':
        return <BackupWizard onComplete={() => setCurrentPage('dashboard')} initialDestination={backupIntent?.destinationPath} initialAllDisks={backupIntent?.allDisks} activeProgress={lastBackupProgress} backupRunning={backupRunning} onViewImage={(imagePath) => { setBrowseIntent({ imagePath }); setCurrentPage('browse'); }} />;
      case 'restore':
        return (
          <RestoreWizard
            onComplete={() => setCurrentPage('dashboard')}
            initialImagePath={restoreIntent?.imagePath}
            mode={restoreIntent?.mode ?? 'restore'}
          />
        );
      case 'migrate':
        return <MigrateWizard onComplete={() => setCurrentPage('dashboard')} />;
      case 'copy':
        return <PartitionCopy onComplete={() => setCurrentPage('dashboard')} />;
      case 'disks':
        return <DiskTools onComplete={() => setCurrentPage('dashboard')} />;
      case 'repositories':
        return <Repositories />;
      case 'files':
        return <FileBackupView />;
      case 'browse':
        return <BrowseView key={browseIntent?.imagePath ?? 'empty'} onComplete={() => setCurrentPage('dashboard')} initialImagePath={browseIntent?.imagePath} autoMount={browseIntent?.autoMount} />;
      case 'media':
        return <MediaView onComplete={() => setCurrentPage('dashboard')} />;
      case 'network':
        return (
          <NetworkView
            onStartBackup={(destinationPath, allDisks) => {
              setBackupIntent({ destinationPath, allDisks });
              setCurrentPage('backup');
            }}
          />
        );
      case 'logs':
        return <LogViewer onClose={() => setCurrentPage('dashboard')} />;
      case 'schedules':
        return <Schedules />;
      case 'builder':
        return <ConfigBuilder />;
      case 'vss':
        return <VssView />;
      case 'settings':
        return <Settings onInterfaceModeSaved={setInterfaceMode} />;
      default:
        if (interfaceMode === 'standard') {
          return (
            <StandardHome
              onLoaded={handleDashboardLoaded}
              onNavigate={(page) => {
                if (page === 'restore') {
                  setRestoreIntent({ mode: 'restore' });
                } else if (page === 'browse') {
                  setBrowseIntent(null);
                } else if (page === 'backup') {
                  setBackupIntent(null);
                }
                setCurrentPage(page);
              }}
            />
          );
        }
        return (
          <Dashboard
            onLoaded={handleDashboardLoaded}
            onNavigate={(page, intent) => {
              if (page === 'restore' || page === 'clone') {
                setRestoreIntent({ imagePath: intent?.imagePath, mode: page });
                setCurrentPage('restore');
              } else if (page === 'browse' && intent?.imagePath) {
                setBrowseIntent({ imagePath: intent.imagePath });
                setCurrentPage('browse');
              } else {
                setCurrentPage(page);
              }
            }}
          />
        );
    }
  };

  return (
    <div className="app">
      <nav className="sidebar">
        <div className="sidebar-header">
          <h1>OPBS</h1>
          <p>{t('app.tagline')}</p>
        </div>
        
        {interfaceMode === 'standard' ? (
          <ul className="nav-menu standard-nav-menu">
            <li>
              <button
                className={`nav-item ${currentPage === 'dashboard' ? 'active' : ''}`}
                onClick={() => setCurrentPage('dashboard')}
              >
                <span className="nav-icon">🏠</span>
                {t('nav.home')}
              </button>
            </li>
            <li>
              <button
                className={`nav-item ${currentPage === 'backup' ? 'active' : ''}`}
                onClick={() => {
                  setBackupIntent(null);
                  setCurrentPage('backup');
                }}
              >
                <span className="nav-icon">💾</span>
                {t('nav.newBackup')}
                {backupRunning && <span className="nav-badge">{t('nav.running')}</span>}
              </button>
            </li>
            <li>
              <button
                className={`nav-item ${currentPage === 'files' ? 'active' : ''}`}
                onClick={() => setCurrentPage('files')}
              >
                <span className="nav-icon">📁</span>
                {t('nav.filesAndFolders')}
              </button>
            </li>
            <li>
              <button
                className={`nav-item ${currentPage === 'restore' ? 'active' : ''}`}
                onClick={() => {
                  setRestoreIntent({ mode: 'restore' });
                  setCurrentPage('restore');
                }}
              >
                <span className="nav-icon">♻️</span>
                {t('nav.restore')}
              </button>
            </li>
            <li>
              <button
                className={`nav-item ${currentPage === 'browse' ? 'active' : ''}`}
                onClick={() => {
                  setBrowseIntent(null);
                  setCurrentPage('browse');
                }}
              >
                <span className="nav-icon">🗂️</span>
                {t('nav.browseFiles')}
              </button>
            </li>
            <li>
              <button
                className={`nav-item ${currentPage === 'media' ? 'active' : ''}`}
                onClick={() => setCurrentPage('media')}
              >
                <span className="nav-icon">💿</span>
                {t('nav.recoveryMedia')}
              </button>
            </li>
            <li>
              <button
                className={`nav-item ${currentPage === 'settings' ? 'active' : ''}`}
                onClick={() => setCurrentPage('settings')}
              >
                <span className="nav-icon">⚙️</span>
                {t('nav.settings')}
              </button>
            </li>
          </ul>
        ) : (
            <ul className="nav-menu">
            <li>
              <button
                className={`nav-item ${currentPage === 'dashboard' ? 'active' : ''}`}
                onClick={() => setCurrentPage('dashboard')}
              >
                <span className="nav-icon">📊</span>
                {t('nav.dashboard')}
              </button>
            </li>
            <li>
            <button
              className={`nav-item ${currentPage === 'backup' ? 'active' : ''}`}
              onClick={() => setCurrentPage('backup')}
            >
              <span className="nav-icon">💾</span>
              {t('nav.newBackup')}
              {backupRunning && <span className="nav-badge">{t('nav.running')}</span>}
            </button>
            </li>
            <li>
            <button
              className={`nav-item ${currentPage === 'files' ? 'active' : ''}`}
              onClick={() => setCurrentPage('files')}
            >
              <span className="nav-icon">📁</span>
              {t('nav.fileBackups')}
            </button>
            </li>
            <li>
            <button
              className={`nav-item ${currentPage === 'restore' ? 'active' : ''}`}
              onClick={() => setCurrentPage('restore')}
            >
              <span className="nav-icon">♻️</span>
              {t('nav.restore')}
            </button>
            </li>
            <li>
            <button
              className={`nav-item ${currentPage === 'migrate' ? 'active' : ''}`}
              onClick={() => setCurrentPage('migrate')}
            >
              <span className="nav-icon">🚚</span>
              {t('nav.migrate')}
            </button>
            </li>
            <li>
            <button
              className={`nav-item ${currentPage === 'copy' ? 'active' : ''}`}
              onClick={() => setCurrentPage('copy')}
            >
              <span className="nav-icon">📤</span>
              {t('nav.partitionCopy')}
            </button>
            </li>
            <li>
            <button
              className={`nav-item ${currentPage === 'disks' ? 'active' : ''}`}
              onClick={() => setCurrentPage('disks')}
            >
              <span className="nav-icon">🔧</span>
              {t('nav.diskTools')}
            </button>
            </li>
            <li>
            <button
              className={`nav-item ${currentPage === 'repositories' ? 'active' : ''}`}
              onClick={() => setCurrentPage('repositories')}
            >
              <span className="nav-icon">🗄️</span>
              {t('nav.repositories')}
            </button>
            </li>
            <li>
            <button
              className={`nav-item ${currentPage === 'schedules' ? 'active' : ''}`}
              onClick={() => setCurrentPage('schedules')}
            >
              <span className="nav-icon">🕐</span>
              {t('nav.schedules')}
            </button>
            </li>
            <li>
            <button
              className={`nav-item ${currentPage === 'builder' ? 'active' : ''}`}
              onClick={() => setCurrentPage('builder')}
            >
              <span className="nav-icon">📝</span>
              {t('nav.configBuilder')}
            </button>
            </li>
            <li>
            <button
              className={`nav-item ${currentPage === 'browse' ? 'active' : ''}`}
              onClick={() => setCurrentPage('browse')}
            >
              <span className="nav-icon">🗂️</span>
              {t('nav.browseFiles')}
            </button>
            </li>
            <li>
            <button
              className={`nav-item ${currentPage === 'media' ? 'active' : ''}`}
              onClick={() => setCurrentPage('media')}
            >
              <span className="nav-icon">💿</span>
              {t('nav.recoveryMedia')}
            </button>
            </li>
            {window.electronAPI.platform === 'win32' && (
            <li>
            <button
              className={`nav-item ${currentPage === 'vss' ? 'active' : ''}`}
              onClick={() => setCurrentPage('vss')}
            >
              <span className="nav-icon">🧊</span>
              {t('nav.volumeShadowCopy')}
            </button>
            </li>
            )}
            <li>
            <button
              className={`nav-item ${currentPage === 'network' ? 'active' : ''}`}
              onClick={() => setCurrentPage('network')}
            >
              <span className="nav-icon">🌐</span>
              {t('nav.network')}
            </button>
            </li>
            <li>
            <button
              className={`nav-item ${currentPage === 'logs' ? 'active' : ''}`}
              onClick={() => setCurrentPage('logs')}
            >
              <span className="nav-icon">📜</span>
              {t('nav.logs')}
            </button>
            </li>
            <li>
            <button
              className={`nav-item ${currentPage === 'settings' ? 'active' : ''}`}
              onClick={() => setCurrentPage('settings')}
            >
              <span className="nav-icon">⚙️</span>
              {t('nav.settings')}
            </button>
            </li>
        </ul>
        )}

        <div className={`sidebar-footer ${interfaceMode === 'standard' ? 'standard-sidebar-footer' : ''}`}>
          {interfaceMode === 'standard' && (
            <button className="mode-switch-btn" onClick={() => void switchToAdvanced()}>
              {t('app.footer.advancedView')}
            </button>
          )}
          <button className="version-btn" onClick={() => window.electronAPI.showAbout()}>
            v{appVersion}
          </button>
          <button className="version-btn" onClick={() => void window.electronAPI.checkForUpdates()}>
            {t('app.footer.checkForUpdates')}
          </button>
        </div>
      </nav>
      
      <main className="main-content">
        <Suspense fallback={<div className="loading">{t('app.loadingPage')}</div>}>
          {renderPage()}
        </Suspense>
      </main>

      <ToastHost />
      {recoveryNotice && (
        // ToastHost is fed only from main's activity events, so the startup
        // recovery report reuses the same toast classes (offset below the
        // ToastHost stack) and stays until dismissed — a restore result is
        // too important to auto-hide.
        <div className="toast-host" style={{ top: 'auto', bottom: 16, maxWidth: recoveryNotice.details?.length ? 560 : undefined }}>
          <div
            className={`toast ${recoveryNotice.kind === 'success' ? 'toast-success' : 'toast-error'}`}
          >
            <div className="toast-title">{recoveryNotice.title}</div>
            <div className="toast-body">{recoveryNotice.body}</div>
            {recoveryNotice.details?.length ? (
              <ul className="toast-list">
                {recoveryNotice.details.map((detail, index) => (
                  <li key={index}>{detail}</li>
                ))}
              </ul>
            ) : null}
            <button className="toast-close" onClick={() => setRecoveryNotice(null)}>
              ×
            </button>
          </div>
        </div>
      )}
      <AdkPrompt />

      {splashVisible && <SplashScreen />}
    </div>
  );
}

export default App;