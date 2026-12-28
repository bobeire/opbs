import { useState, useEffect, useCallback, useRef } from 'react';
import { useI18n } from '../lib/i18n/I18nProvider';
import { PassphraseInput } from './PassphraseInput';
import ThreeTwoOneWizard from './ThreeTwoOneWizard';

interface RecentBackup {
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
}

interface DestinationHealthEntry {
  path: string;
  reachable: boolean;
  freeBytes: number;
  totalBytes: number;
  imageCount: number;
  chainCount: number;
  newestDate?: number;
  plannedPrune: number;
}

interface AnalyticsChainInfo {
  chainEfficiency: number;
}

interface AnalyticsDestination {
  directory: string;
  imageCount: number;
  chainCount: number;
  totalDiskBytes: number;
  totalImageBytes: number;
  avgCompressionRatio: number;
  chains?: AnalyticsChainInfo[];
}

interface BackupAnalytics {
  destinations: AnalyticsDestination[];
  totals: { totalDiskBytes: number; totalImageBytes: number; avgCompressionRatio: number };
}

interface ScrubStatusEntry {
  directory: string;
  lastOk: boolean | null;
  lastScrubAt: number;
  totalRepaired: number;
  corruptImages: number;
}

interface IntegrityChainSummary {
  chainCount: number;
  completeChains: number;
  brokenChains: number;
  missingBases: unknown[];
}

interface IntegrityTamperSummary {
  manifestPresent: boolean;
  ok: boolean;
  diff: {
    missing: Array<{ name: string }>;
    sizeChanged: Array<{ name: string }>;
    unexpected: Array<{ name: string }>;
  };
}

interface IntegrityEntry {
  directory: string;
  chain: IntegrityChainSummary;
  tamper: IntegrityTamperSummary;
}

interface StoragePerfResult {
  at?: number;
  seqWriteMBs?: number;
  seqReadMBs?: number;
  ok?: boolean;
  error?: string;
}

interface StorageHealthEntry {
  path: string;
  reachable: boolean;
  freeBytes: number;
  totalBytes: number;
  imageCount: number;
  chainCount: number;
  completeChains: number;
  verifiedImages: number;
  parityProtectedImages: number;
  imagesScrubbed: number;
  hasDrill: boolean;
  smart: { driveLetter?: string; available: boolean; warnings: string[] };
  perf?: StoragePerfResult | null;
  score: number;
  status: 'good' | 'degraded' | 'at-risk';
  warnings: string[];
}

interface MediaHealthData {
  healthStatus?: string;
  temperatureCelsius?: number;
  wear?: number;
  unreliableSectors?: number;
}

interface MediaHealthEntry {
  diskIndex: number;
  model: string;
  size: number;
  driveLetters: string[];
  health: { data?: MediaHealthData | null; warnings: string[] };
  unhealthy: boolean;
}

interface AnomalyFlag {
  kind: 'size' | 'ratio' | 'speed' | 'gap' | 'info';
  severity: 'critical' | 'warning' | 'info';
  message: string;
}

interface AnomalyBaseline {
  medianIntervalMs?: number;
}

interface AnomalyEntry {
  directory: string;
  historyCount: number;
  baseline: AnomalyBaseline;
  anomalies: AnomalyFlag[];
  ok: boolean;
}

interface PartitionUsage {
  usedSpace?: number;
}

interface DiskSpaceInfo {
  size: number;
  partitions: PartitionUsage[];
}

interface DashboardProps {
  onNavigate: (page: 'backup' | 'restore' | 'clone' | 'copy' | 'disks' | 'browse' | 'schedules', intent?: { imagePath?: string }) => void;
  /** Fires once the initial backup-list and drive queries have settled (drives the startup splash). */
  onLoaded?: () => void;
}

function Dashboard({ onNavigate, onLoaded }: DashboardProps) {
  const { t } = useI18n();
  const [backups, setBackups] = useState<RecentBackup[]>([]);
  const [show321, setShow321] = useState(false);
  const [detailsCollapsed, setDetailsCollapsed] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [systemInfo, setSystemInfo] = useState({ disks: 0, totalSpace: 0, usedSpace: 0 });
  const [destinations, setDestinations] = useState<string[]>([]);
  const [health, setHealth] = useState<DestinationHealthEntry[]>([]);
  const [analytics, setAnalytics] = useState<BackupAnalytics | null>(null);
  const [scrubStatus, setScrubStatus] = useState<ScrubStatusEntry[]>([]);
  const [integrity, setIntegrity] = useState<IntegrityEntry[]>([]);
  const [storageHealth, setStorageHealth] = useState<StorageHealthEntry[]>([]);
  const [mediaHealth, setMediaHealth] = useState<MediaHealthEntry[]>([]);
  const [anomalies, setAnomalies] = useState<AnomalyEntry[]>([]);
  const [perfRunning, setPerfRunning] = useState<string | null>(null);
  const [compactPct, setCompactPct] = useState(0);
  const [winfspMissing, setWinfspMissing] = useState(false);
  const [winfspPhase, setWinfspPhase] = useState<'idle' | 'installing' | 'error'>('idle');
  const [winfspError, setWinfspError] = useState('');
  const [helperTaskRegistered, setHelperTaskRegistered] = useState(true); // assume registered until checked
  const [helperTaskLoading, setHelperTaskLoading] = useState(false);
  const [now, setNow] = useState(0);
  // One-click VM disk conversion (Dashboard selected backup).
  const [vmPrompt, setVmPrompt] = useState<RecentBackup | null>(null);
  const [vmPassphrase, setVmPassphrase] = useState('');
  const [vmConverting, setVmConverting] = useState(false);
  const [vmProgress, setVmProgress] = useState<{
    phase: string;
    percent: number;
    bytesDone: number;
    speed: number;
  } | null>(null);

  useEffect(() => {
    const cleanup = window.electronAPI.onRestoreProgress((p: {
      phase?: string;
      percentComplete?: number;
      bytesProcessed?: number;
      speed?: number;
    }) => {
      setVmProgress({
        phase: p?.phase ?? 'restoring',
        percent: Number(p?.percentComplete ?? 0),
        bytesDone: Number(p?.bytesProcessed ?? 0),
        speed: Number(p?.speed ?? 0)
      });
    });
    return cleanup;
  }, []);

  const initial = useRef({ load: false, disks: false });
  const notifiedInitial = useRef(false);
  const notifyInitialLoaded = useCallback(() => {
    if (notifiedInitial.current || !initial.current.load || !initial.current.disks) return;
    notifiedInitial.current = true;
    onLoaded?.();
  }, [onLoaded]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await window.electronAPI.listRecentBackups();
      setBackups(res.entries ?? []);
      const dirs = res.destinations ?? [];
      setDestinations(dirs);
      if (dirs.length > 0) {
        const healthRes = await window.electronAPI.destinationHealth(dirs);
        // The electronAPI type marks freeBytes/totalBytes optional (missing for
        // cloud destinations); the table below only reads them for reachable
        // local paths where the producer always fills both in.
        setHealth(Array.isArray(healthRes) ? (healthRes as DestinationHealthEntry[]) : []);
      } else {
        setHealth([]);
      }
      const analyticsRes = await window.electronAPI.getBackupAnalytics();
      if (analyticsRes && Array.isArray(analyticsRes.destinations)) {
        setAnalytics(analyticsRes);
      }
      const scrubRes = await window.electronAPI.getScrubStatus();
      setScrubStatus(Array.isArray(scrubRes) ? scrubRes : []);
      const integrityRes = await window.electronAPI.getBackupIntegrity();
      setIntegrity(Array.isArray(integrityRes) ? integrityRes : []);
      const storageRes = await window.electronAPI.getStorageHealth();
      // See the note on destinationHealth: freeBytes/totalBytes are only
      // absent when the volume is unreachable, which the row already handles.
      setStorageHealth(Array.isArray(storageRes) ? (storageRes as StorageHealthEntry[]) : []);
      const mediaRes = await window.electronAPI.getMediaHealth();
      setMediaHealth(Array.isArray(mediaRes) ? mediaRes : []);
      const anomalyRes = await window.electronAPI.getBackupAnomalies();
      setAnomalies(Array.isArray(anomalyRes) ? anomalyRes : []);
    } catch {
      setBackups([]);
      setHealth([]);
    } finally {
      setLoading(false);
      initial.current.load = true;
      notifyInitialLoaded();
    }
  }, [notifyInitialLoaded]);

  const runScrub = useCallback(async () => {
    setBusy('scrub');
    try {
      const dirs = destinations.length > 0 ? destinations : (await window.electronAPI.listRecentBackups()).destinations ?? [];
      for (const dir of dirs) {
        await window.electronAPI.startScrub(dir, 'all');
      }
      setMessage({
        kind: 'ok',
        text: t('dashboard.message.scrubStarted', { count: dirs.length })
      });
    } catch {
      setMessage({ kind: 'err', text: t('dashboard.message.scrubFailed') });
    } finally {
      setBusy(null);
    }
  }, [destinations, t]);

  const runCompact = useCallback(async () => {
    setBusy('compact');
    setCompactPct(0);
    const stop = window.electronAPI.onCompactProgress((p) => setCompactPct(p.percent));
    try {
      const { entries } = await window.electronAPI.listRecentBackups();
      // One target per chain — any member names the whole chain.
      const seen = new Set<string>();
      const targets: string[] = [];
      for (const e of entries) {
        const root = e.chain?.[0] ?? e.path;
        if ((e.chain?.length ?? 1) > 1 && !seen.has(root)) {
          seen.add(root);
          targets.push(e.path);
        }
      }
      if (targets.length === 0) {
        setMessage({ kind: 'ok', text: t('dashboard.message.compactNone') });
        return;
      }
      let compacted = 0;
      const refused: string[] = [];
      for (const imagePath of targets) {
        const res = await window.electronAPI.compactChain(imagePath, { removeSource: false });
        if (res.ok) compacted++;
        else refused.push(res.error ?? t('dashboard.error.unknown'));
      }
      setMessage({
        kind: compacted > 0 ? 'ok' : 'err',
        text:
          t('dashboard.message.compactResult', { compacted, total: targets.length }) +
          (refused.length
            ? t('dashboard.message.compactSkipped', { count: refused.length, error: refused[0] })
            : '') +
          t('dashboard.message.compactKept')
      });
      await load();
    } catch {
      setMessage({ kind: 'err', text: t('dashboard.message.compactFailed') });
    } finally {
      stop();
      setBusy(null);
    }
  }, [load, t]);

  const runPerf = useCallback(async (directory: string) => {
    setPerfRunning(directory);
    try {
      const result = await window.electronAPI.runDiskPerf(directory);
      if (result?.ok) {
        setMessage({
          kind: 'ok',
          text: t('dashboard.message.perfDone', {
            directory,
            write: result.seqWriteMBs.toFixed(1),
            read: result.seqReadMBs.toFixed(1)
          })
        });
      } else {
        setMessage({
          kind: 'err',
          text: t('dashboard.message.perfFailed', {
            directory,
            error: result?.error ?? t('dashboard.error.unknown')
          })
        });
      }
      await load();
    } catch {
      setMessage({ kind: 'err', text: t('dashboard.message.perfError', { directory }) });
    } finally {
      setPerfRunning(null);
    }
  }, [load, t]);

  useEffect(() => {
    let cancelled = false;
    const tick = () => {
      if (cancelled) return;
      setNow(Date.now());
    };
    Promise.resolve().then(tick);
    const interval = setInterval(tick, 60000);
    Promise.resolve().then(() => {
      if (cancelled) return;
      load().catch(() => {
        if (!cancelled) setBackups([]);
      });
    });
    window.electronAPI
      .getDisks()
      .then((diskList) => {
        if (cancelled) return;
        const disks: DiskSpaceInfo[] = diskList ?? [];
        const total = disks.reduce((sum: number, d: DiskSpaceInfo) => sum + (d.size || 0), 0);
        const used = disks.reduce((sum: number, d: DiskSpaceInfo) => {
          const parts: PartitionUsage[] | undefined = d.partitions;
          return sum + (parts?.reduce((s: number, p: PartitionUsage) => s + (p.usedSpace || 0), 0) ?? 0);
        }, 0);
        setSystemInfo({ disks: disks.length, totalSpace: total, usedSpace: used });
      })
      .catch(() => {
        // ignore
      })
      .finally(() => {
        initial.current.disks = true;
        notifyInitialLoaded();
      });
    window.electronAPI
      .winfspStatus()
      .then((status) => {
        if (!cancelled) setWinfspMissing(status?.available === false);
      })
      .catch(() => {
        // ignore
      });
    window.electronAPI
      .isHelperTaskRegistered()
      .then((registered) => {
        if (!cancelled) setHelperTaskRegistered(registered);
      })
      .catch(() => {
        // ignore — assume registered on error
      });
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [load, notifyInitialLoaded]);

  const installWinfsp = useCallback(async () => {
    setWinfspPhase('installing');
    setWinfspError('');
    try {
      const result = await window.electronAPI.winfspInstall();
      if (result && result.available) {
        setWinfspMissing(false);
        setWinfspPhase('idle');
      } else {
        setWinfspError(result?.error ?? t('dashboard.message.winfspFailed'));
        setWinfspPhase('error');
      }
    } catch (e: unknown) {
      setWinfspError(e instanceof Error ? e.message : t('dashboard.message.winfspFailed'));
      setWinfspPhase('error');
    }
  }, [t]);

  const toggleSelected = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectedItems = backups.filter((b) => selected.has(b.id));

  const scanFolder = async () => {
    const dir = await window.electronAPI.selectDirectory();
    if (!dir) return;
    await window.electronAPI.addRecentDestination(dir);
    await load();
  };

  const runOpen = () => {
    onNavigate('browse', { imagePath: selectedItems[0].path });
  };

  const runCloudStore = async () => {
    setBusy(t('dashboard.message.uploading'));
    const results = [];
    for (const item of selectedItems) {
      const res = await window.electronAPI.uploadToCloud(item.path);
      results.push({ name: item.name, ok: res.ok, error: res.error });
    }
    setBusy(null);
    const failed = results.filter((r) => !r.ok);
    if (failed.length === 0) {
      setMessage({
        kind: 'ok',
        text: t('dashboard.message.uploaded', { count: results.length })
      });
    } else {
      setMessage({
        kind: 'err',
        text: failed[0].error ?? t('dashboard.message.uploadFailed', { count: failed.length })
      });
    }
  };

  const runExternalCopy = async () => {
    const dir = await window.electronAPI.selectDirectory();
    if (!dir) return;
    setBusy(t('dashboard.message.copying'));
    let copiedCount = 0;
    for (const item of selectedItems) {
      const res = await window.electronAPI.copyImage(item.path, dir);
      if (res.ok) copiedCount += (res.copied ?? []).length;
    }
    setBusy(null);
    setMessage({
      kind: 'ok',
      text: t('dashboard.message.copied', { count: copiedCount, dir })
    });
  };

  const startVmDiskConversion = async (backup: RecentBackup, passphrase?: string): Promise<void> => {
    setVmPrompt(null);
    setVmPassphrase('');
    setVmConverting(true);
    setVmProgress({ phase: 'preparing', percent: 0, bytesDone: 0, speed: 0 });
    setMessage(null);
    try {
      const response = await window.electronAPI.convertVmDisk({
        imagePath: backup.path,
        ...(passphrase ? { passphrase } : {})
      });
      if (response?.ok) {
        setMessage({
          kind: 'ok',
          text: t('dashboard.vmDisk.done', { path: response.vmDisk?.outputPath ?? '' })
        });
      } else if (!response?.cancelled) {
        setMessage({ kind: 'err', text: response?.error ?? t('dashboard.vmDisk.failed') });
      }
    } catch (error: unknown) {
      const text = error instanceof Error ? error.message : String(error);
      if (!/cancelled/i.test(text)) setMessage({ kind: 'err', text });
    } finally {
      setVmConverting(false);
      setVmProgress(null);
    }
  };

  const requestVmDiskConversion = () => {
    const backup = selectedItems[0];
    if (!backup || vmConverting) return;
    if (backup.encrypted) {
      setVmPassphrase('');
      setVmPrompt(backup);
      return;
    }
    void startVmDiskConversion(backup);
  };

  const formatSize = (bytes: number): string => {
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let size = bytes;
    let unitIndex = 0;
    while (size >= 1024 && unitIndex < units.length - 1) {
      size /= 1024;
      unitIndex++;
    }
    return `${size.toFixed(2)} ${units[unitIndex]}`;
  };

  const formatDate = (ts: number): string => {
    return new Date(ts).toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  };

  const newestBackup = [...backups].sort((a, b) => (b.date ?? 0) - (a.date ?? 0))[0];
  const reachableDestinations = health.filter((h) => h.reachable).length;
  const drillTested = storageHealth.filter((s) => s.hasDrill).length;
  const activeWarnings =
    storageHealth.reduce((count, entry) => count + entry.warnings.length, 0) +
    anomalies.filter((entry) => !entry.ok).length;

  const ageDays = (ts: number): number => {
    return now > 0 ? Math.max(0, Math.floor((now - ts) / 86400000)) : 0;
  };

  return (
    <div className={`dashboard${detailsCollapsed ? ' details-collapsed' : ''}`}>
      <div className="dashboard-title-row">
        <h1>{t('dashboard.title')}</h1>
        <button
          type="button"
          className="btn-secondary btn-small"
          onClick={() => setDetailsCollapsed((v) => !v)}
          aria-expanded={!detailsCollapsed}
        >
          {detailsCollapsed ? t('dashboard.details.show') : t('dashboard.details.hide')}
        </button>
      </div>

      <div className="dashboard-health" aria-label={t('dashboard.health.title')}>
        <div className="dashboard-health-card">
          <span>{t('dashboard.health.lastBackup')}</span>
          <strong>
            {newestBackup
              ? newestBackup.name || newestBackup.path
              : t('dashboard.health.never')}
          </strong>
          {newestBackup && <small>{new Date(newestBackup.date).toLocaleString()}</small>}
        </div>
        <div className="dashboard-health-card">
          <span>{t('dashboard.health.destinations')}</span>
          <strong>
            {reachableDestinations}/{destinations.length}
          </strong>
          <small>{t('dashboard.health.destinationsHint')}</small>
        </div>
        <div className="dashboard-health-card">
          <span>{t('dashboard.health.drills')}</span>
          <strong>
            {drillTested}/{storageHealth.length}
          </strong>
          <small>{t('dashboard.health.drillsHint')}</small>
        </div>
        <div className={`dashboard-health-card${activeWarnings > 0 ? ' warn' : ''}`}>
          <span>{t('dashboard.health.warnings')}</span>
          <strong>{activeWarnings}</strong>
          <small>{t('dashboard.health.warningsHint')}</small>
        </div>
      </div>

      <div className="stats-grid">
        <div className="stat-card">
          <h3>{t('dashboard.stats.systemDisks')}</h3>
          <p className="stat-value">{systemInfo.disks}</p>
        </div>
        <div className="stat-card">
          <h3>{t('dashboard.stats.totalStorage')}</h3>
          <p className="stat-value">{formatSize(systemInfo.totalSpace)}</p>
        </div>
        <div className="stat-card">
          <h3>{t('dashboard.stats.usedStorage')}</h3>
          <p className="stat-value">{formatSize(systemInfo.usedSpace)}</p>
        </div>
        <div className="stat-card">
          <h3>{t('dashboard.stats.backupCount')}</h3>
          <p className="stat-value">{backups.length}</p>
        </div>
      </div>

      <div className="dashboard-actions">
        <button className="standard-action-card dashboard-action-card" onClick={() => onNavigate('copy')}>
          <span className="standard-action-icon" aria-hidden="true">📤</span>
          <span className="standard-action-copy">
            <strong>{t('dashboard.actions.partitionCopy')}</strong>
            <small>{t('dashboard.actions.partitionCopyDesc')}</small>
          </span>
        </button>
        <button className="standard-action-card dashboard-action-card" onClick={() => onNavigate('disks')}>
          <span className="standard-action-icon" aria-hidden="true">🔧</span>
          <span className="standard-action-copy">
            <strong>{t('dashboard.actions.diskTools')}</strong>
            <small>{t('dashboard.actions.diskToolsDesc')}</small>
          </span>
        </button>
        <button className="standard-action-card dashboard-action-card" onClick={() => setShow321(true)}>
          <span className="standard-action-icon" aria-hidden="true">321</span>
          <span className="standard-action-copy">
            <strong>{t('wizard321.open')}</strong>
            <small>{t('dashboard.actions.wizardDesc')}</small>
          </span>
        </button>
      </div>

      {show321 && (
        <ThreeTwoOneWizard
          onClose={() => setShow321(false)}
          onOpenSchedules={() => onNavigate('schedules')}
        />
      )}

      {winfspMissing && (
        <div className="dashboard-banner">
          <div className="dashboard-banner-text">
            <strong>{t('dashboard.winfsp.title')}</strong>
            <span>{t('dashboard.winfsp.body')}</span>
          </div>
          {winfspPhase === 'installing' && (
            <span className="busy-spinner">{t('dashboard.winfsp.installing')}</span>
          )}
          {winfspPhase === 'error' && <span className="banner-error">{winfspError}</span>}
          <button
            className="btn-secondary"
            disabled={winfspPhase === 'installing'}
            onClick={() => void installWinfsp()}
          >
            {winfspPhase === 'installing'
              ? t('dashboard.winfsp.installingShort')
              : t('dashboard.winfsp.install')}
          </button>
        </div>
      )}

      {window.electronAPI.platform === 'win32' && !helperTaskRegistered && (
        <div className="dashboard-banner">
          <div className="dashboard-banner-text">
            <strong>{t('dashboard.helper.title')}</strong>
            <span>{t('dashboard.helper.body')}</span>
          </div>
          <button
            className="btn-primary"
            disabled={helperTaskLoading}
            onClick={async () => {
              setHelperTaskLoading(true);
              try {
                await window.electronAPI.registerHelperTask();
                setHelperTaskRegistered(true);
              } catch {
                // User cancelled UAC or registration failed — try again next time
              } finally {
                setHelperTaskLoading(false);
              }
            }}
          >
            {helperTaskLoading
              ? t('dashboard.helper.registering')
              : t('dashboard.helper.register')}
          </button>
        </div>
      )}

      {analytics && analytics.totals.totalDiskBytes > 0 && (
        <div className="recent-backups">
          <div className="recent-backups-head">
            <h2>{t('dashboard.analytics.title')}</h2>
          </div>
          <div className="stats-grid" style={{ marginBottom: '12px' }}>
            <div className="stat-card">
              <h3>{t('dashboard.analytics.diskCaptured')}</h3>
              <p className="stat-value">{formatSize(analytics.totals.totalDiskBytes)}</p>
            </div>
            <div className="stat-card">
              <h3>{t('dashboard.analytics.imageStorage')}</h3>
              <p className="stat-value">{formatSize(analytics.totals.totalImageBytes)}</p>
            </div>
            <div className="stat-card">
              <h3>{t('dashboard.analytics.avgCompression')}</h3>
              <p className="stat-value">{analytics.totals.avgCompressionRatio.toFixed(1)}x</p>
            </div>
            <div className="stat-card">
              <h3>{t('dashboard.analytics.destinations')}</h3>
              <p className="stat-value">{analytics.destinations.length}</p>
            </div>
          </div>
          <table className="backup-table">
            <thead>
              <tr>
                <th>{t('dashboard.table.destination')}</th>
                <th>{t('dashboard.table.images')}</th>
                <th>{t('dashboard.table.chains')}</th>
                <th>{t('dashboard.analytics.diskCaptured')}</th>
                <th>{t('dashboard.analytics.imageStorage')}</th>
                <th>{t('dashboard.table.compression')}</th>
                <th>{t('dashboard.table.bestChainEfficiency')}</th>
              </tr>
            </thead>
            <tbody>
              {analytics.destinations.map((dest) => {
                const chains: Array<{ chainEfficiency: number }> = dest.chains ?? [];
                const bestChain = chains.reduce<{ chainEfficiency: number } | null>(
                  (best, c) => (best === null || c.chainEfficiency > best.chainEfficiency ? c : best),
                  null
                );
                return (
                  <tr key={dest.directory}>
                    <td className="col-dest" title={dest.directory}>
                      {dest.directory}
                    </td>
                    <td>{dest.imageCount}</td>
                    <td>{dest.chainCount}</td>
                    <td>{formatSize(dest.totalDiskBytes)}</td>
                    <td>{formatSize(dest.totalImageBytes)}</td>
                    <td>{dest.avgCompressionRatio ? `${dest.avgCompressionRatio.toFixed(1)}x` : '—'}</td>
                    <td>{bestChain ? `${(bestChain.chainEfficiency * 100).toFixed(0)}%` : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {scrubStatus.length > 0 && (
        <div className="recent-backups">
          <div className="recent-backups-head">
            <h2>{t('dashboard.scrub.title')}</h2>
            <button className="btn btn-secondary" disabled={busy === 'scrub'} onClick={() => void runScrub()}>
              {busy === 'scrub' ? t('dashboard.scrub.starting') : t('dashboard.scrub.runNow')}
            </button>
          </div>
          <table className="backup-table">
            <thead>
              <tr>
                <th>{t('dashboard.table.destination')}</th>
                <th>{t('dashboard.table.lastScrub')}</th>
                <th>{t('dashboard.table.status')}</th>
                <th>{t('dashboard.table.totalRepaired')}</th>
                <th>{t('dashboard.table.corruptImages')}</th>
              </tr>
            </thead>
            <tbody>
              {scrubStatus.map((s) => (
                <tr key={s.directory}>
                  <td className="col-dest" title={s.directory}>
                    {s.directory}
                  </td>
                  <td>{s.lastScrubAt ? formatDate(s.lastScrubAt) : t('dashboard.status.never')}</td>
                  <td>
                    {s.lastScrubAt === 0 ? (
                      <span className="drill-not-tested">{t('dashboard.status.neverScrubbed')}</span>
                    ) : s.lastOk ? (
                      <span className="badge badge-ok">{t('dashboard.status.ok')}</span>
                    ) : (
                      <span className="badge badge-err">{t('dashboard.status.needsAttention')}</span>
                    )}
                  </td>
                  <td>{s.totalRepaired}</td>
                  <td>{s.corruptImages}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {integrity.length > 0 && (
        <div className="recent-backups">
          <div className="recent-backups-head">
            <h2>{t('dashboard.integrity.title')}</h2>
            <button
              className="btn btn-secondary"
              disabled={busy === 'compact'}
              onClick={() => void runCompact()}
            >
              {busy === 'compact'
                ? t('dashboard.integrity.compacting', { percent: compactPct })
                : t('dashboard.integrity.compactChains')}
            </button>
          </div>
          <table className="backup-table">
            <thead>
              <tr>
                <th>{t('dashboard.table.destination')}</th>
                <th>{t('dashboard.table.chains')}</th>
                <th>{t('dashboard.table.missingBases')}</th>
                <th>{t('dashboard.table.chainStatus')}</th>
                <th>{t('dashboard.table.tamperCheck')}</th>
                <th>{t('dashboard.table.driftVsManifest')}</th>
              </tr>
            </thead>
            <tbody>
              {integrity.map((entry) => {
                const chain = entry.chain ?? {};
                const tamper = entry.tamper ?? {};
                const drift =
                  (tamper.diff?.missing?.length ?? 0) +
                  (tamper.diff?.sizeChanged?.length ?? 0) +
                  (tamper.diff?.unexpected?.length ?? 0);
                return (
                  <tr key={entry.directory}>
                    <td className="col-dest" title={entry.directory}>
                      {entry.directory}
                    </td>
                    <td>
                      {chain.completeChains}/{chain.chainCount}
                    </td>
                    <td>{chain.missingBases?.length ?? 0}</td>
                    <td>
                      {chain.brokenChains > 0 ? (
                        <span className="badge badge-err">{t('dashboard.status.broken')}</span>
                      ) : (
                        <span className="badge badge-ok">{t('dashboard.status.ok')}</span>
                      )}
                    </td>
                    <td>
                      {!tamper.manifestPresent ? (
                        <span className="drill-not-tested">{t('dashboard.status.noManifest')}</span>
                      ) : tamper.ok ? (
                        <span className="badge badge-ok">{t('dashboard.status.clean')}</span>
                      ) : (
                        <span className="badge badge-err">{t('dashboard.status.drifted')}</span>
                      )}
                    </td>
                    <td>
                      {tamper.diff?.missing?.length > 0 && (
                        <span title={(tamper.diff.missing ?? []).map((m: { name: string }) => m.name).join(', ')}>
                          {t('dashboard.integrity.deleted', { count: tamper.diff.missing.length })}
                        </span>
                      )}
                      {tamper.diff?.sizeChanged?.length > 0 && (
                        <span title={(tamper.diff.sizeChanged ?? []).map((m: { name: string }) => m.name).join(', ')}>
                          {t('dashboard.integrity.modified', { count: tamper.diff.sizeChanged.length })}
                        </span>
                      )}
                      {tamper.diff?.unexpected?.length > 0 && (
                        <span title={(tamper.diff.unexpected ?? []).map((m: { name: string }) => m.name).join(', ')}>
                          {t('dashboard.integrity.unexpected', { count: tamper.diff.unexpected.length })}
                        </span>
                      )}
                      {drift === 0 && (tamper.ok || !tamper.manifestPresent) ? '—' : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {integrity.some((e) => (e.chain?.brokenChains ?? 0) > 0 || !(e.tamper?.ok ?? true)) && (
            <p className="drill-not-tested" style={{ marginTop: '8px' }}>
              {t('dashboard.integrity.note')}
            </p>
          )}
        </div>
      )}

      {storageHealth.length > 0 && (
        <div className="recent-backups">
          <div className="recent-backups-head">
            <h2>{t('dashboard.storage.title')}</h2>
          </div>
          <table className="backup-table">
            <thead>
              <tr>
                <th>{t('dashboard.table.destination')}</th>
                <th>{t('dashboard.table.reliability')}</th>
                <th>{t('dashboard.table.freeSpace')}</th>
                <th>{t('dashboard.table.coverage')}</th>
                <th>{t('dashboard.table.chains')}</th>
                <th>{t('dashboard.table.lastDrill')}</th>
                <th>{t('dashboard.table.smart')}</th>
                <th>{t('dashboard.table.writePerf')}</th>
              </tr>
            </thead>
            <tbody>
              {storageHealth.map((entry) => {
                const freePct =
                  entry.totalBytes > 0 ? Math.round((entry.freeBytes / entry.totalBytes) * 100) : null;
                const statusClass =
                  entry.status === 'good' ? 'badge-ok' : entry.status === 'degraded' ? 'badge-warn' : 'badge-err';
                return (
                  <tr key={entry.path}>
                    <td className="col-dest" title={entry.path}>
                      {entry.path}
                    </td>
                    <td>
                      <span className={`badge ${statusClass}`} title={entry.warnings.join('\n')}>
                        {entry.score}/100 {entry.status}
                      </span>
                    </td>
                    <td>
                      {freePct != null
                        ? `${freePct}%`
                        : entry.reachable
                          ? '—'
                          : t('dashboard.status.offline')}
                    </td>
                    <td
                      title={t('dashboard.storage.coverageTitle', {
                        verified: entry.verifiedImages,
                        parity: entry.parityProtectedImages,
                        scrubbed: entry.imagesScrubbed
                      })}
                    >
                      {entry.imageCount > 0
                        ? `${entry.verifiedImages}/${entry.imageCount} · ${entry.parityProtectedImages}/${entry.imageCount} · ${entry.imagesScrubbed}`
                        : '—'}
                    </td>
                    <td>
                      {entry.completeChains}/{entry.chainCount}
                    </td>
                    <td>
                      {entry.hasDrill ? (
                        <span className="badge badge-ok">{t('dashboard.status.tested')}</span>
                      ) : entry.imageCount > 0 ? (
                        <span className="drill-not-tested">{t('dashboard.status.neverTested')}</span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td>
                      {entry.smart?.available ? (
                        entry.smart.warnings.length === 0 ? (
                          <span className="badge badge-ok">{t('dashboard.status.healthy')}</span>
                        ) : (
                          <span className="badge badge-err" title={entry.smart.warnings.join('\n')}>
                            {t('dashboard.status.atRisk')}
                          </span>
                        )
                      ) : entry.smart?.driveLetter ? (
                        <span className="drill-not-tested">
                          {t('dashboard.status.notAvailable')} ({entry.smart.driveLetter}:)
                        </span>
                      ) : (
                        <span className="drill-not-tested">{t('dashboard.status.notAvailable')}</span>
                      )}
                    </td>
                    <td>
                      {entry.perf?.ok && typeof entry.perf.seqWriteMBs === 'number' ? (
                        <span
                          className={`badge ${
                            entry.perf.seqWriteMBs >= 100
                              ? 'badge-ok'
                              : entry.perf.seqWriteMBs >= 40
                                ? 'badge-warn'
                                : 'badge-err'
                          }`}
                          title={
                            entry.perf.at
                              ? t('dashboard.storage.perfTitleAt', {
                                  write: entry.perf.seqWriteMBs.toFixed(1),
                                  read: entry.perf.seqReadMBs?.toFixed(1) ?? '?',
                                  at: new Date(entry.perf.at).toLocaleString()
                                })
                              : t('dashboard.storage.perfTitle', {
                                  write: entry.perf.seqWriteMBs.toFixed(1),
                                  read: entry.perf.seqReadMBs?.toFixed(1) ?? '?'
                                })
                          }
                        >
                          {entry.perf.seqWriteMBs.toFixed(0)} MiB/s
                        </span>
                      ) : entry.perf?.error ? (
                        <span className="drill-not-tested" title={entry.perf.error}>
                          {t('dashboard.status.failed')}
                        </span>
                      ) : (
                        <span className="drill-not-tested">{t('dashboard.status.neverTested')}</span>
                      )}{' '}
                      <button
                        className="btn-secondary btn-small"
                        disabled={perfRunning != null}
                        onClick={() => void runPerf(entry.path)}
                      >
                        {perfRunning === entry.path
                          ? t('dashboard.storage.running')
                          : t('dashboard.storage.test')}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {storageHealth.some((e) => e.status === 'at-risk') && (
            <p className="drill-not-tested" style={{ marginTop: '8px' }}>
              {t('dashboard.storage.noteBefore')}
              <code>storage-health --dir</code>
              {t('dashboard.storage.noteAfter')}
            </p>
          )}
        </div>
      )}

      {mediaHealth.length > 0 && (
        <div className="recent-backups">
          <div className="recent-backups-head">
            <h2>{t('dashboard.media.title')}</h2>
          </div>
          <table className="backup-table">
            <thead>
              <tr>
                <th>{t('dashboard.table.disk')}</th>
                <th>{t('dashboard.table.model')}</th>
                <th>{t('dashboard.table.size')}</th>
                <th>{t('dashboard.table.volumes')}</th>
                <th>{t('dashboard.table.health')}</th>
                <th>{t('dashboard.table.details')}</th>
              </tr>
            </thead>
            <tbody>
              {mediaHealth.map((entry) => {
                const data = entry.health?.data ?? null;
                const warnings = entry.health?.warnings ?? [];
                return (
                  <tr key={entry.diskIndex}>
                    <td>{entry.diskIndex}</td>
                    <td>{entry.model}</td>
                    <td>{entry.size > 0 ? `${(entry.size / 1e9).toFixed(0)} GB` : '—'}</td>
                    <td>{entry.driveLetters?.length > 0 ? `${entry.driveLetters.join(', ')}:` : '—'}</td>
                    <td>
                      {data ? (
                        entry.unhealthy ? (
                          <span className="badge badge-err" title={warnings.join('\n')}>
                            {t('dashboard.status.atRisk')}
                          </span>
                        ) : (
                          <span className="badge badge-ok">{t('dashboard.status.healthy')}</span>
                        )
                      ) : (
                        <span className="drill-not-tested" title={t('dashboard.storage.smartUnavailable')}>
                          {t('dashboard.status.notAvailable')}
                        </span>
                      )}
                    </td>
                    <td>
                      {data
                        ? [
                            data.healthStatus && data.healthStatus !== 'Healthy'
                              ? data.healthStatus
                              : null,
                            data.temperatureCelsius != null ? `${data.temperatureCelsius.toFixed(0)}°C` : null,
                            data.wear != null
                              ? t('dashboard.media.wear', { percent: data.wear.toFixed(0) })
                              : null,
                            data.unreliableSectors != null && data.unreliableSectors > 0
                              ? t('dashboard.media.badSectors', { count: data.unreliableSectors })
                              : null
                          ]
                            .filter(Boolean)
                            .join(' · ')
                        : warnings.join(' · ')}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {mediaHealth.some((e) => e.unhealthy) && (
            <p className="drill-not-tested" style={{ marginTop: '8px' }}>
              {t('dashboard.media.note')}
            </p>
          )}
        </div>
      )}

      {anomalies.length > 0 && (
        <div className="recent-backups">
          <div className="recent-backups-head">
            <h2>{t('dashboard.anomalies.title')}</h2>
          </div>
          <table className="backup-table">
            <thead>
              <tr>
                <th>{t('dashboard.table.destination')}</th>
                <th>{t('dashboard.table.history')}</th>
                <th>{t('dashboard.table.latest')}</th>
                <th>{t('dashboard.table.signal')}</th>
              </tr>
            </thead>
            <tbody>
              {anomalies.map((entry) => {
                const flags = (entry.anomalies ?? []).filter((a) => a.severity !== 'info');
                const notes = (entry.anomalies ?? []).filter((a) => a.severity === 'info');
                const b = entry.baseline ?? {};
                return (
                  <tr key={entry.directory}>
                    <td className="col-dest" title={entry.directory}>
                      {entry.directory}
                    </td>
                    <td>{t('dashboard.anomalies.runs', { count: entry.historyCount })}</td>
                    <td>
                      {b.medianIntervalMs != null
                        ? entry.historyCount >= 3
                          ? t('dashboard.anomalies.cadence', {
                              days: Math.max(
                                1,
                                Math.round(b.medianIntervalMs / (24 * 3600 * 1000))
                              )
                            })
                          : t('dashboard.anomalies.tooFewRuns')
                        : t('dashboard.anomalies.noCadence')}
                    </td>
                    <td>
                      {flags.length === 0 ? (
                        <span className="badge badge-ok">{t('dashboard.status.noAnomalies')}</span>
                      ) : (
                        <span className="badge badge-err" title={flags.map((f) => f.message).join('\n')}>
                          {flags.map((f) => f.kind).join(', ')}
                        </span>
                      )}
                      {notes.length > 0 && (
                        <span className="drill-not-tested" title={notes.map((n) => n.message).join('\n')}>
                          {" ·"} {notes[0].message}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {anomalies.some((e) => !e.ok) && (
            <p className="drill-not-tested" style={{ marginTop: '8px' }}>
              {t('dashboard.anomalies.noteBefore')}
              <code>anomalies check --dir</code>
              {t('dashboard.anomalies.noteAfter')}
            </p>
          )}
        </div>
      )}

      {destinations.length > 0 && (
        <div className="recent-backups">
          <div className="recent-backups-head">
            <h2>{t('dashboard.destinations.title')}</h2>
          </div>
          <table className="backup-table">
            <thead>
              <tr>
                <th>{t('dashboard.table.destination')}</th>
                <th>{t('dashboard.table.freeSpace')}</th>
                <th>{t('dashboard.table.images')}</th>
                <th>{t('dashboard.table.chains')}</th>
                <th>{t('dashboard.table.newestImage')}</th>
                <th>{t('dashboard.table.prunePreview')}</th>
              </tr>
            </thead>
            <tbody>
              {destinations.map((dir) => {
                const h = health.find((x) => x && x.path === dir);
                return (
                  <tr key={dir}>
                    <td className="col-dest" title={dir}>
                      {dir}
                    </td>
                    <td>
                      {h && h.reachable && h.totalBytes ? (
                        <div
                          className="health-free-wrap"
                          title={t('dashboard.storage.freeOf', {
                            free: formatSize(h.freeBytes),
                            total: formatSize(h.totalBytes)
                          })}
                        >
                          <div
                            className="health-free-bar"
                            style={{ width: `${Math.max(2, Math.min(100, (h.freeBytes / h.totalBytes) * 100))}%` }}
                          />
                          <span>
                            {t('dashboard.storage.free', { free: formatSize(h.freeBytes) })}
                          </span>
                        </div>
                      ) : (
                        <span className="status-badge in_progress">
                          {h && !h.reachable ? t('dashboard.status.offline') : '…'}
                        </span>
                      )}
                    </td>
                    <td>{h ? h.imageCount : '…'}</td>
                    <td>{h ? h.chainCount : '…'}</td>
                    <td>
                      {h && h.newestDate ? (
                        <span className={`status-badge ${ageDays(h.newestDate) > 7 ? 'in_progress' : 'completed'}`}>
                          {t('dashboard.destinations.ago', { days: ageDays(h.newestDate) })}
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td>
                      {h && h.plannedPrune > 0
                        ? t('dashboard.destinations.wouldPrune', { count: h.plannedPrune })
                        : t('dashboard.destinations.inRetention')}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <div className="recent-backups">
        <div className="recent-backups-head">
          <h2>{t('dashboard.recent.title')}</h2>
          <div className="log-viewer-actions">
            <button className="btn-secondary btn-small" onClick={() => void scanFolder()}>
              {t('dashboard.recent.scanFolder')}
            </button>
          </div>
        </div>

        {message && (
          <div className={`${message.kind === 'ok' ? 'success-message' : 'error-message'} dashboard-message`}>
            <p>{message.text}</p>
          </div>
        )}

        {selectedItems.length > 0 && (
          <div className="selection-actions">
            <span className="selection-count">
              {t('dashboard.recent.selected', { count: selectedItems.length })}
            </span>
            <button className="btn-secondary btn-small" onClick={() => void runOpen()}>
              {t('dashboard.recent.open')}
            </button>
            <button
              className="btn-secondary btn-small"
              onClick={() => onNavigate('restore', { imagePath: selectedItems[0].path })}
            >
              {t('dashboard.recent.restore')}
            </button>
            <button
              className="btn-secondary btn-small"
              onClick={() => onNavigate('clone', { imagePath: selectedItems[0].path })}
            >
              {t('dashboard.recent.clone')}
            </button>
            {window.electronAPI.platform === 'win32' && (
              <button
                className="btn-secondary btn-small"
                disabled={vmConverting}
                title={t('dashboard.vmDisk.hint')}
                onClick={requestVmDiskConversion}
              >
                {t('dashboard.recent.vmDisk')}
              </button>
            )}
            <button className="btn-secondary btn-small" onClick={() => void runCloudStore()}>
              {t('dashboard.recent.storeToCloud')}
            </button>
            <button className="btn-secondary btn-small" onClick={() => void runExternalCopy()}>
              {t('dashboard.recent.storeToExternal')}
            </button>
            {vmConverting && (
              <span className="vm-disk-progress" role="status">
                {t('dashboard.vmDisk.progress', {
                  percent: Math.round(vmProgress?.percent ?? 0)
                })}
                <button
                  className="btn-secondary btn-small"
                  onClick={() => void window.electronAPI.cancelRestore()}
                >
                  {t('restore.action.cancel')}
                </button>
              </span>
            )}
            {busy && <span className="busy-spinner">{busy}</span>}
          </div>
        )}

        {loading ? (
          <div className="empty-state">
            <p>{t('dashboard.recent.loading')}</p>
          </div>
        ) : backups.length === 0 ? (
          <div className="empty-state">
            <p>
              {t('dashboard.recent.emptyBefore')}{' '}
              <button className="btn-secondary btn-small" onClick={() => void scanFolder()}>
                {t('dashboard.recent.emptyScanLink')}
              </button>{' '}
              {t('dashboard.recent.emptyAfter')}
            </p>
          </div>
        ) : (
          <table className="backup-table">
            <thead>
              <tr>
                <th className="col-check" />
                <th>{t('dashboard.table.name')}</th>
                <th>{t('dashboard.table.date')}</th>
                <th>{t('dashboard.table.size')}</th>
                <th>{t('dashboard.table.type')}</th>
                <th>{t('dashboard.table.status')}</th>
                <th>{t('dashboard.table.destination')}</th>
              </tr>
            </thead>
            <tbody>
              {backups.map((backup) => (
                <tr
                  key={backup.id}
                  className={`backup-row ${selected.has(backup.id) ? 'selected' : ''}`}
                  onClick={() => toggleSelected(backup.id)}
                >
                  <td className="col-check">
                    <input
                      type="checkbox"
                      checked={selected.has(backup.id)}
                      readOnly
                    />
                  </td>
                  <td>{backup.name}</td>
                  <td>{formatDate(backup.date)}</td>
                  <td>{formatSize(backup.size)}</td>
                  <td>
                    {backup.incremental
                      ? t('dashboard.status.incremental')
                      : t('dashboard.status.full')}
                  </td>
                  <td>
                    <span className={`status-badge ${backup.verified ? 'completed' : 'in_progress'}`}>
                      {backup.verified
                        ? t('dashboard.status.verified')
                        : t('dashboard.status.unverified')}
                    </span>
                    {backup.drillTestedAt ? (
                      <span
                        className="status-badge completed"
                        style={{ marginLeft: '4px' }}
                        title={t('dashboard.recent.drillPassed', {
                          when: new Date(backup.drillTestedAt).toLocaleString()
                        })}
                      >
                        {t('dashboard.status.drillTested')}
                      </span>
                    ) : null}
                  </td>
                  <td className="col-dest" title={backup.destPath}>
                    {backup.destPath}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {vmPrompt && (
        <div
          className="modal-overlay"
          role="dialog"
          aria-modal="true"
          aria-label={t('dashboard.recent.vmDisk')}
        >
          <div className="modal-card">
            <h2>{t('dashboard.recent.vmDisk')}</h2>
            <p className="modal-note">{t('dashboard.vmDisk.promptBody')}</p>
            <div className="setting-item">
              <label>{t('dashboard.vmDisk.passphrase')}</label>
              <PassphraseInput
                value={vmPassphrase}
                onChange={setVmPassphrase}
                placeholder={t('dashboard.vmDisk.passphrase')}
                onEnter={() => {
                  if (vmPassphrase.trim()) {
                    void startVmDiskConversion(vmPrompt, vmPassphrase.trim());
                  }
                }}
              />
            </div>
            <div className="modal-actions">
              <button
                className="btn-secondary"
                onClick={() => {
                  setVmPrompt(null);
                  setVmPassphrase('');
                }}
              >
                {t('restore.action.cancel')}
              </button>
              <button
                className="btn-primary"
                disabled={!vmPassphrase.trim()}
                onClick={() => void startVmDiskConversion(vmPrompt, vmPassphrase.trim())}
              >
                {t('dashboard.recent.vmDisk')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default Dashboard;