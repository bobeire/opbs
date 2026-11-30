import { useState, useEffect } from 'react';
import { applyTheme } from '../lib/theme';
import { normalizeInterfaceMode, type InterfaceMode } from '../lib/interface-mode';
import { normalizeLanguage, type AppLanguage } from '../lib/i18n/language';
import { useI18n } from '../lib/i18n/I18nProvider';
import { PassphraseInput } from './PassphraseInput';
import { SchedulePicker } from './SchedulePicker';

interface NotificationSettings {
  enabled: boolean;
  webhookUrl: string;
  notifyOnFailure: boolean;
  notifyOnSuccess: boolean;
}

interface ScheduledVerification {
  enabled: boolean;
  cronExpression: string;
  scope: 'newest' | 'all';
  destinationPath: string;
  notifyOnFailure: boolean;
  alertAfter?: number;
}

interface ScheduledRestoreDrill {
  enabled: boolean;
  cronExpression: string;
  destinationPath: string;
  targetDiskIndex: number;
  notifyOnFailure: boolean;
  verifyBeforeWrite?: boolean;
  alertAfter?: number;
  passphrase?: string;
}

interface ScheduledMigrateDrill {
  enabled: boolean;
  cronExpression: string;
  destinationPath: string;
  profile: string;
  notifyOnFailure: boolean;
  alertAfter?: number;
  passphrase?: string;
}

interface ScheduledScrub {
  enabled: boolean;
  cronExpression: string;
  destinationPath: string;
  scope: 'newest' | 'all';
  repair: boolean;
  notifyOnFailure: boolean;
  alertAfter?: number;
}

interface ImageProtectionSettings {
  enabled: boolean;
  repoDir: string;
  sentinelIntervalMinutes: number;
  verifyCronExpression: string;
  notifyOnFailure: boolean;
  passphrase?: string;
}

interface ImageProtectionCheckResult {
  ok: boolean;
  problems: Array<{ kind: string; detail: string }>;
  journalSeq: number;
  filesChecked: number;
  checkedAt: string;
  baselineUpdated: boolean;
}

interface S3Profile {
  region: string;
  endpoint: string;
  bucket: string;
  prefix: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle: boolean;
  objectLockMode: '' | 'GOVERNANCE' | 'COMPLIANCE';
  objectLockRetainDays: number;
}

interface SftpProfile {
  host: string;
  port: number;
  username: string;
  password: string;
  privateKey: string;
  remotePath: string;
}

interface FtpProfile {
  host: string;
  port: number;
  username: string;
  password: string;
  remotePath: string;
  secure: 'plain' | 'explicit' | 'implicit';
}

interface CloudSettings {
  s3: S3Profile;
  sftp: SftpProfile;
  ftp: FtpProfile;
}

interface DiskInfo {
  index: number;
  model: string;
  size: number;
  partitions: PartitionInfo[];
}

interface PartitionInfo {
  diskIndex: number;
  partitionIndex: number;
  driveLetter: string | null;
  label: string;
  fsType: string;
  size: number;
  usedSpace: number;
  isSystem: boolean;
  isBoot: boolean;
}

interface Settings {
  defaultCompression: number;
  defaultVerification: boolean;
  backupLocation: string;
  logLevel: 'debug' | 'info' | 'warn' | 'error';
  autoCleanup: boolean;
  retentionDays: number;
  keepFull: number;
  keepDeltasPerFull: number;
  compactAfterDeltas: number;
  notifications: NotificationSettings;
  scheduledVerification: ScheduledVerification;
  scheduledDrill: ScheduledRestoreDrill;
  scheduledMigrateDrill: ScheduledMigrateDrill;
  scheduledScrub: ScheduledScrub;
  imageProtection: ImageProtectionSettings;
  cloud: CloudSettings;
  errorReporting: { enabled: boolean; endpoint: string };
  fileAssociations: boolean;
  theme: 'system' | 'light' | 'dark';
  adkPromptDisabled: boolean;
  checkForUpdatesOnStartup: boolean;
  interfaceMode: InterfaceMode;
  language: AppLanguage;
  jobPriority: 'normal' | 'below-normal' | 'idle';
}

interface SettingsProps {
  onInterfaceModeSaved?: (mode: InterfaceMode) => void;
}

/** Settings read back from the IPC layer: any field or section member may be
 *  missing (older settings files predate sections/fields), which is why
 *  mergeSettings layers each section over its defaults. */
type LoadedSettings = Omit<
  Partial<Settings>,
  | 'notifications'
  | 'scheduledVerification'
  | 'scheduledDrill'
  | 'scheduledMigrateDrill'
  | 'scheduledScrub'
  | 'imageProtection'
  | 'cloud'
  | 'errorReporting'
> & {
  notifications?: Partial<NotificationSettings>;
  scheduledVerification?: Partial<ScheduledVerification>;
  scheduledDrill?: Partial<ScheduledRestoreDrill>;
  scheduledMigrateDrill?: Partial<ScheduledMigrateDrill>;
  scheduledScrub?: Partial<ScheduledScrub>;
  imageProtection?: Partial<ImageProtectionSettings>;
  cloud?: {
    s3?: Partial<S3Profile>;
    sftp?: Partial<SftpProfile>;
    ftp?: Partial<FtpProfile>;
  };
  errorReporting?: Partial<Settings['errorReporting']>;
};

const DEFAULT_SETTINGS: Settings = {
  theme: 'dark',
  defaultCompression: 3,
  defaultVerification: true,
  backupLocation: '',
  logLevel: 'info',
  autoCleanup: false,
  retentionDays: 30,
  keepFull: 3,
  keepDeltasPerFull: 3,
  compactAfterDeltas: 0,
  notifications: {
    enabled: true,
    webhookUrl: '',
    notifyOnFailure: true,
    notifyOnSuccess: true
  },
  scheduledVerification: {
    enabled: false,
    cronExpression: '0 2 * * *',
    scope: 'newest',
    destinationPath: '',
    notifyOnFailure: true,
    alertAfter: 2
  },
  scheduledDrill: {
    enabled: false,
    cronExpression: '0 3 * * 0',
    destinationPath: '',
    targetDiskIndex: 0,
    notifyOnFailure: true,
    verifyBeforeWrite: true,
    alertAfter: 2
  },
  scheduledMigrateDrill: {
    enabled: false,
    cronExpression: '0 5 * * 0',
    destinationPath: '',
    profile: '',
    notifyOnFailure: true,
    alertAfter: 2
  },
  scheduledScrub: {
    enabled: false,
    cronExpression: '0 4 * * 1',
    destinationPath: '',
    scope: 'all',
    repair: true,
    notifyOnFailure: true,
    alertAfter: 2
  },
  imageProtection: {
    enabled: false,
    repoDir: '',
    sentinelIntervalMinutes: 60,
    verifyCronExpression: '0 3 * * *',
    notifyOnFailure: true
  },
  cloud: {
    s3: {
      region: 'us-east-1',
      endpoint: '',
      bucket: '',
      prefix: '',
      accessKeyId: '',
      secretAccessKey: '',
      forcePathStyle: false,
      objectLockMode: '',
      objectLockRetainDays: 30
    },
    sftp: {
      host: '',
      port: 22,
      username: '',
      password: '',
      privateKey: '',
      remotePath: ''
    },
    ftp: {
      host: '',
      port: 21,
      username: '',
      password: '',
      remotePath: '',
      secure: 'explicit'
    }
  },
  errorReporting: {
    enabled: false,
    endpoint: ''
  },
  fileAssociations: true,
  adkPromptDisabled: false,
  checkForUpdatesOnStartup: true,
  interfaceMode: 'advanced',
  language: 'system',
  jobPriority: 'normal'
};

function Settings({ onInterfaceModeSaved }: SettingsProps) {
  const { t, setLanguage } = useI18n();
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [hasChanges, setHasChanges] = useState(false);
  const [s3Checking, setS3Checking] = useState(false);
  const [s3Result, setS3Result] = useState<{ ok: boolean; count?: number; error?: string } | null>(null);
  const [sftpChecking, setSftpChecking] = useState(false);
  const [sftpResult, setSftpResult] = useState<{ ok: boolean; count?: number; error?: string } | null>(null);
  const [ftpChecking, setFtpChecking] = useState(false);
  const [ftpResult, setFtpResult] = useState<{ ok: boolean; count?: number; error?: string } | null>(null);
  const [exportResult, setExportResult] = useState<{ ok: boolean; message?: string } | null>(null);
  const [importResult, setImportResult] = useState<{ ok: boolean; message?: string } | null>(null);
  const [disks, setDisks] = useState<DiskInfo[]>([]);
  const [helperTaskRegistered, setHelperTaskRegistered] = useState(false);
  const [helperTaskLoading, setHelperTaskLoading] = useState(false);
  const [helperTaskError, setHelperTaskError] = useState<string | null>(null);
  const [migrateDrillLast, setMigrateDrillLast] = useState<MigrateDrillRecord | null>(null);
  const [imageCheckRunning, setImageCheckRunning] = useState(false);
  const [imageCheckResult, setImageCheckResult] = useState<ImageProtectionCheckResult | null>(null);

  const handleImageProtectionCheck = async () => {
    setImageCheckRunning(true);
    setImageCheckResult(null);
    try {
      setImageCheckResult(await window.electronAPI.checkImageProtection());
    } catch (error) {
      setImageCheckResult({
        ok: false,
        problems: [{ kind: 'error', detail: error instanceof Error ? error.message : String(error) }],
        journalSeq: 0,
        filesChecked: 0,
        checkedAt: new Date().toISOString(),
        baselineUpdated: false
      });
    } finally {
      setImageCheckRunning(false);
    }
  };

  useEffect(() => {
    let alive = true;
    window.electronAPI.getSettings().then((loaded) => {
      if (alive) setSettings(mergeSettings(loaded));
    });
    window.electronAPI.getDisks().then((diskList) => {
      if (alive) setDisks(diskList ?? []);
    });
    window.electronAPI.isHelperTaskRegistered().then((registered) => {
      if (alive) setHelperTaskRegistered(registered);
    });
    return () => {
      alive = false;
    };
  }, []);

  // Last migration-drill result for the configured directory (history lives
  // next to the images: opbs-migrate-drill-history.json). Deferred so no
  // state is set synchronously inside the effect body.
  useEffect(() => {
    const dir = settings.scheduledMigrateDrill?.destinationPath;
    let alive = true;
    const timer = setTimeout(() => {
      if (!dir) {
        setMigrateDrillLast(null);
        return;
      }
      window.electronAPI
        .migrateDrillStatus(dir)
        .then((res) => {
          if (alive) setMigrateDrillLast(res?.last ?? null);
        })
        .catch(() => {
          /* history simply not present yet */
        });
    }, 0);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [settings.scheduledMigrateDrill?.destinationPath]);

  const registerHelperTask = async () => {
    setHelperTaskLoading(true);
    setHelperTaskError(null);
    try {
      await window.electronAPI.registerHelperTask();
      setHelperTaskRegistered(true);
    } catch (e: unknown) {
      setHelperTaskError(e instanceof Error ? e.message : 'Registration failed');
    } finally {
      setHelperTaskLoading(false);
    }
  };

  const mergeSettings = (loaded: LoadedSettings | null | undefined): Settings => ({
    ...DEFAULT_SETTINGS,
    ...loaded,
    notifications: { ...DEFAULT_SETTINGS.notifications, ...(loaded?.notifications || {}) },
    scheduledVerification: { ...DEFAULT_SETTINGS.scheduledVerification, ...(loaded?.scheduledVerification || {}) },
    scheduledDrill: { ...DEFAULT_SETTINGS.scheduledDrill, ...(loaded?.scheduledDrill || {}) },
    scheduledMigrateDrill: { ...DEFAULT_SETTINGS.scheduledMigrateDrill, ...(loaded?.scheduledMigrateDrill || {}) },
    scheduledScrub: { ...DEFAULT_SETTINGS.scheduledScrub, ...(loaded?.scheduledScrub || {}) },
    imageProtection: { ...DEFAULT_SETTINGS.imageProtection, ...(loaded?.imageProtection || {}) },
    cloud: {
      s3: { ...DEFAULT_SETTINGS.cloud.s3, ...(loaded?.cloud?.s3 || {}) },
      sftp: { ...DEFAULT_SETTINGS.cloud.sftp, ...(loaded?.cloud?.sftp || {}) },
      ftp: { ...DEFAULT_SETTINGS.cloud.ftp, ...(loaded?.cloud?.ftp || {}) }
    },
    errorReporting: { ...DEFAULT_SETTINGS.errorReporting, ...(loaded?.errorReporting || {}) },
    interfaceMode: normalizeInterfaceMode(loaded?.interfaceMode),
    language: normalizeLanguage(loaded?.language)
  });

  const handleSave = async () => {
    const saved = await window.electronAPI.updateSettings(settings);
    const merged = mergeSettings(saved);
    setSettings(merged);
    applyTheme(saved?.theme ?? settings.theme);
    onInterfaceModeSaved?.(merged.interfaceMode);
    setLanguage(merged.language);
    setHasChanges(false);
  };

  const handleSelectVerificationDir = async () => {
    const dir = await window.electronAPI.selectDirectory();
    if (dir) {
      handleChange('scheduledVerification', { ...settings.scheduledVerification, destinationPath: dir });
    }
  };

  const handleSelectDrillDir = async () => {
    const dir = await window.electronAPI.selectDirectory();
    if (dir) {
      handleChange('scheduledDrill', { ...settings.scheduledDrill, destinationPath: dir });
    }
  };

  const handleSelectMigrateDrillDir = async () => {
    const dir = await window.electronAPI.selectDirectory();
    if (dir) {
      handleChange('scheduledMigrateDrill', { ...settings.scheduledMigrateDrill, destinationPath: dir });
    }
  };

  const handleSelectScrubDir = async () => {
    const dir = await window.electronAPI.selectDirectory();
    if (dir) {
      handleChange('scheduledScrub', { ...settings.scheduledScrub, destinationPath: dir });
    }
  };

  const handleSelectRepoDir = async () => {
    const dir = await window.electronAPI.selectDirectory();
    if (dir) {
      handleChange('imageProtection', { ...settings.imageProtection, repoDir: dir });
    }
  };

  const handleSelectBackupLocation = async () => {
    const path = await window.electronAPI.selectDirectory();
    if (path) {
      setSettings({ ...settings, backupLocation: path });
      setHasChanges(true);
    }
  };

  const handleChange = <K extends keyof Settings>(key: K, value: Settings[K]) => {
    setSettings({ ...settings, [key]: value });
    setHasChanges(true);
  };

  const handleS3Change = (key: keyof S3Profile, value: S3Profile[keyof S3Profile]) => {
    setSettings({ ...settings, cloud: { ...settings.cloud, s3: { ...settings.cloud.s3, [key]: value } } });
    setHasChanges(true);
  };

  const handleSftpChange = (key: keyof SftpProfile, value: SftpProfile[keyof SftpProfile]) => {
    setSettings({ ...settings, cloud: { ...settings.cloud, sftp: { ...settings.cloud.sftp, [key]: value } } });
    setHasChanges(true);
  };

  const handleFtpChange = (key: keyof FtpProfile, value: FtpProfile[keyof FtpProfile]) => {
    setSettings({ ...settings, cloud: { ...settings.cloud, ftp: { ...settings.cloud.ftp, [key]: value } } });
    setHasChanges(true);
  };

  const handleTestS3 = async () => {
    setS3Checking(true);
    setS3Result(null);
    try {
      const saved = await window.electronAPI.updateSettings(settings);
      setSettings(mergeSettings(saved));
      const result = await window.electronAPI.verifyS3();
      setS3Result(result.ok ? { ok: true, count: result.keys?.length ?? 0 } : { ok: false, error: result.error });
    } catch (e: unknown) {
      setS3Result({ ok: false, error: e instanceof Error ? e.message : 'Connection failed' });
    } finally {
      setS3Checking(false);
    }
  };

  const handleTestSftp = async () => {
    setSftpChecking(true);
    setSftpResult(null);
    try {
      const saved = await window.electronAPI.updateSettings(settings);
      setSettings(mergeSettings(saved));
      const result = await window.electronAPI.verifySftp();
      setSftpResult(result.ok ? { ok: true, count: result.count ?? 0 } : { ok: false, error: result.error });
    } catch (e: unknown) {
      setSftpResult({ ok: false, error: e instanceof Error ? e.message : 'Connection failed' });
    } finally {
      setSftpChecking(false);
    }
  };

  const handleTestFtp = async () => {
    setFtpChecking(true);
    setFtpResult(null);
    try {
      const saved = await window.electronAPI.updateSettings(settings);
      setSettings(mergeSettings(saved));
      const result = await window.electronAPI.verifyFtp();
      setFtpResult(result.ok ? { ok: true, count: result.count ?? 0 } : { ok: false, error: result.error });
    } catch (e: unknown) {
      setFtpResult({ ok: false, error: e instanceof Error ? e.message : 'Connection failed' });
    } finally {
      setFtpChecking(false);
    }
  };

  const handleExport = async () => {
    setExportResult(null);
    const res = await window.electronAPI.exportSettings();
    if (res.ok) {
      setExportResult({ ok: true, message: `Exported to ${res.path}` });
    } else if (!res.canceled) {
      setExportResult({ ok: false, message: res.error ?? 'Export failed' });
    }
  };

  const handleImport = async () => {
    setImportResult(null);
    const res = await window.electronAPI.importSettings();
    if (res.ok) {
      const merged = mergeSettings(res.settings);
      setSettings(merged);
      onInterfaceModeSaved?.(merged.interfaceMode);
      setHasChanges(false);
      setImportResult({ ok: true, message: 'Settings imported.' });
    } else if (!res.canceled) {
      setImportResult({ ok: false, message: res.error ?? 'Import failed' });
    }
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


  return (
    <div className="settings">
      <h1>{t('settings.title')}</h1>

      <div className="settings-section">
        <h2>{t('settings.appearance')}</h2>
        <div className="target-kind-toggle">
          {(['system', 'light', 'dark'] as const).map((mode) => (
            <label key={mode} className={`target-kind-option ${settings.theme === mode ? 'selected' : ''}`}>
              <input
                type="radio"
                name="theme"
                checked={settings.theme === mode}
                onChange={() => handleChange('theme', mode)}
              />
              {mode === 'system'
                ? t('settings.theme.system')
                : mode === 'light'
                  ? t('settings.theme.light')
                  : t('settings.theme.dark')}
            </label>
          ))}
        </div>

        <h3 className="settings-subheading">{t('settings.interfaceView')}</h3>
        <p className="field-hint">{t('settings.interfaceView.help')}</p>
        <div
          className="target-kind-toggle"
          role="radiogroup"
          aria-label={t('settings.interfaceView')}
        >
          {(['advanced', 'standard'] as const).map((mode) => (
            <label
              key={mode}
              className={`target-kind-option ${settings.interfaceMode === mode ? 'selected' : ''}`}
            >
              <input
                type="radio"
                name="interfaceMode"
                checked={settings.interfaceMode === mode}
                onChange={() => handleChange('interfaceMode', mode)}
              />
              {mode === 'advanced'
                ? t('settings.interfaceView.advanced')
                : t('settings.interfaceView.standard')}
            </label>
          ))}
        </div>

        <h3 className="settings-subheading">{t('settings.language')}</h3>
        <div className="setting-item">
          <label htmlFor="language-select">{t('settings.language')}:</label>
          <select
            id="language-select"
            value={settings.language}
            onChange={(e) => handleChange('language', e.target.value as AppLanguage)}
          >
            <option value="system">{t('settings.language.system')}</option>
            <option value="en">{t('settings.language.english')}</option>
          </select>
          <div className="setting-help">{t('settings.language.help')}</div>
        </div>
      </div>

      <div className="settings-section">
        <h2>Backup Defaults</h2>
        
        <div className="setting-item">
          <label>Default Compression Level:</label>
          <select
            value={settings.defaultCompression}
            onChange={(e) => handleChange('defaultCompression', parseInt(e.target.value))}
          >
            <option value={0}>None</option>
            <option value={1}>Fast</option>
            <option value={3}>Balanced</option>
            <option value={6}>Best</option>
            <option value={9}>Maximum</option>
          </select>
        </div>
        
        <div className="setting-item">
          <label>Disk Job Priority:</label>
          <select
            value={settings.jobPriority}
            onChange={(e) => handleChange('jobPriority', e.target.value as Settings['jobPriority'])}
          >
            <option value="normal">Normal — default priority</option>
            <option value="below-normal">Below normal — keep the PC responsive</option>
            <option value="idle">Idle — use only spare CPU</option>
          </select>
          <div className="setting-help">
            Lowers the CPU priority of disk backup, restore, clone and drill jobs while they run. It can make
            them take longer when other apps are busy; it does not change the data written or saved.
          </div>
        </div>

        <div className="setting-item">
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={settings.defaultVerification}
              onChange={(e) => handleChange('defaultVerification', e.target.checked)}
            />
            Enable verification by default
          </label>
        </div>
        
        <div className="setting-item">
          <label>Default Backup Location:</label>
          <div className="path-input">
            <input
              type="text"
              value={settings.backupLocation}
              readOnly
              placeholder="Select a folder..."
            />
            <button onClick={handleSelectBackupLocation}>Browse</button>
          </div>
        </div>
      </div>
      
      <div className="settings-section">
        <h2>Logging</h2>
        
        <div className="setting-item">
          <label>Log Level:</label>
          <select
            value={settings.logLevel}
            onChange={(e) => handleChange('logLevel', e.target.value as Settings['logLevel'])}
          >
            <option value="debug">Debug</option>
            <option value="info">Info</option>
            <option value="warn">Warning</option>
            <option value="error">Error</option>
          </select>
        </div>
      </div>
      
      <div className="settings-section">
        <h2>Retention</h2>
        
        <div className="setting-item">
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={settings.autoCleanup}
              onChange={(e) => handleChange('autoCleanup', e.target.checked)}
            />
            Enable automatic cleanup of old backups
          </label>
        </div>
        
        {settings.autoCleanup && (
          <>
            <div className="setting-item">
              <label>Keep backups for (days):</label>
              <input
                type="number"
                value={settings.retentionDays}
                onChange={(e) => handleChange('retentionDays', parseInt(e.target.value) || 30)}
                min="1"
                max="365"
              />
            </div>
            <div className="setting-item">
              <label>Full chains to keep:</label>
              <input
                type="number"
                value={settings.keepFull}
                onChange={(e) => handleChange('keepFull', parseInt(e.target.value) || 3)}
                min="0"
                max="50"
              />
            </div>
            <div className="setting-item">
              <label>Trailing deltas per chain:</label>
              <input
                type="number"
                value={settings.keepDeltasPerFull}
                onChange={(e) => handleChange('keepDeltasPerFull', parseInt(e.target.value) || 3)}
                min="0"
                max="100"
              />
            </div>
          </>
        )}
      </div>

      <div className="settings-section">
        <h2>Chain Compaction</h2>
        <div className="setting-item">
          <label>Auto-compact after backup (deltas, 0 = off):</label>
          <input
            type="number"
            value={settings.compactAfterDeltas}
            onChange={(e) => handleChange('compactAfterDeltas', Math.max(0, parseInt(e.target.value) || 0))}
            min="0"
            max="50"
          />
        </div>
        <p className="field-hint">
          When a scheduled backup leaves a chain with at least this many deltas, flatten it into a
          single verified image before retention runs. The old chain members are removed after the
          new image is in place. 0 disables automatic compaction.
        </p>
      </div>
      
      <div className="settings-section">
        <h2>Backup Elevation</h2>
        <p className="field-hint">
          Backups need raw disk access and VSS, which require elevation. Register
          the OPBS Helper task once — backups and scheduled backups then run
          elevated without a UAC prompt.
        </p>

        <div className="setting-item">
          {helperTaskRegistered ? (
            <p className="success-message" style={{ margin: 0, padding: '8px 12px' }}>
              OPBS Helper task is registered. Backups run without UAC prompts.
            </p>
          ) : (
            <>
              <p className="field-hint" style={{ marginBottom: 8 }}>
                Not registered — every backup triggers a UAC prompt. Scheduled
                backups at 2am will fail if nobody is at the machine.
              </p>
              <button
                className="btn-primary"
                onClick={registerHelperTask}
                disabled={helperTaskLoading}
              >
                {helperTaskLoading ? 'Registering...' : 'Register Helper Task (one-time UAC)'}
              </button>
              {helperTaskError && <p className="error-message" style={{ marginTop: 8 }}>{helperTaskError}</p>}
            </>
          )}
        </div>
      </div>
      
      <div className="settings-section">
        <h2>Scheduled Verification</h2>
        <p className="field-hint">
          Verifies images on a schedule while the app is running (no elevation needed).
          For always-on headless verification or backups, register a Windows Task
          Scheduler task from the CLI instead.
        </p>

        <div className="setting-item">
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={settings.scheduledVerification.enabled}
              onChange={(e) =>
                handleChange('scheduledVerification', {
                  ...settings.scheduledVerification,
                  enabled: e.target.checked
                })
              }
            />
            Enable scheduled verification
          </label>
        </div>

        {settings.scheduledVerification.enabled && (
          <>
            <div className="setting-item">
              <label>When to run:</label>
              <SchedulePicker
                value={settings.scheduledVerification.cronExpression}
                onChange={(cronExpression) =>
                  handleChange('scheduledVerification', {
                    ...settings.scheduledVerification,
                    cronExpression
                  })
                }
              />
            </div>
            <div className="setting-item">
              <label>Images to check:</label>
              <select
                value={settings.scheduledVerification.scope}
                onChange={(e) =>
                  handleChange('scheduledVerification', {
                    ...settings.scheduledVerification,
                    scope: e.target.value as 'newest' | 'all'
                  })
                }
              >
                <option value="newest">Newest image</option>
                <option value="all">All images</option>
              </select>
            </div>
            <div className="setting-item">
              <label>Backup directory:</label>
              <div className="path-input">
                <input
                  type="text"
                  value={settings.scheduledVerification.destinationPath}
                  readOnly
                  placeholder="Select a folder..."
                />
                <button onClick={handleSelectVerificationDir}>Browse</button>
              </div>
            </div>
            <div className="setting-item">
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={settings.scheduledVerification.notifyOnFailure}
                  onChange={(e) =>
                    handleChange('scheduledVerification', {
                      ...settings.scheduledVerification,
                      notifyOnFailure: e.target.checked
                    })
                  }
                />
                Notify on verification failure
              </label>
            </div>
          </>
        )}
      </div>

      <div className="settings-section">
        <h2>Scheduled Restore Drills</h2>
        <p className="field-hint">
          Periodically restores the newest unencrypted backup in a directory onto a
          scratch disk, reads it back from the disk, and validates the filesystems.
          This proves "restores work" end to end — restoring is the part you only
          find out about at the worst moment. <strong>Destructive:</strong> the
          target disk is overwritten, so dedicate a scratch disk you can afford to lose.
        </p>

        <div className="setting-item">
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={settings.scheduledDrill.enabled}
              onChange={(e) =>
                handleChange('scheduledDrill', {
                  ...settings.scheduledDrill,
                  enabled: e.target.checked
                })
              }
            />
            Enable scheduled restore drills
          </label>
        </div>

        {settings.scheduledDrill.enabled && (
          <>
            <div className="setting-item">
              <label>When to run:</label>
              <SchedulePicker
                value={settings.scheduledDrill.cronExpression}
                onChange={(cronExpression) =>
                  handleChange('scheduledDrill', {
                    ...settings.scheduledDrill,
                    cronExpression
                  })
                }
              />
            </div>
            <div className="setting-item">
              <label>Backup directory:</label>
              <div className="path-input">
                <input
                  type="text"
                  value={settings.scheduledDrill.destinationPath}
                  readOnly
                  placeholder="Select the folder with the image to drill..."
                />
                <button onClick={handleSelectDrillDir}>Browse</button>
              </div>
            </div>
            <div className="setting-item">
              <label>Image passphrase (leave empty if images are not encrypted):</label>
              <PassphraseInput
                value={settings.scheduledDrill.passphrase ?? ''}
                onChange={(v) =>
                  handleChange('scheduledDrill', {
                    ...settings.scheduledDrill,
                    passphrase: v
                  })
                }
                placeholder="Lets drills restore encrypted images"
                ariaLabel="Scheduled drill image passphrase"
              />
            </div>
            <div className="setting-item">
              <label>Target (scratch) disk — will be overwritten:</label>
              <select
                value={settings.scheduledDrill.targetDiskIndex}
                onChange={(e) =>
                  handleChange('scheduledDrill', {
                    ...settings.scheduledDrill,
                    targetDiskIndex: Number(e.target.value)
                  })
                }
              >
                {disks.map((disk) => (
                  <option key={disk.index} value={disk.index}>
                    Disk {disk.index} — {disk.model || 'unknown'} ({formatSize(disk.size)})
                  </option>
                ))}
              </select>
            </div>
            <div className="setting-item">
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={settings.scheduledDrill.verifyBeforeWrite !== false}
                  onChange={(e) =>
                    handleChange('scheduledDrill', {
                      ...settings.scheduledDrill,
                      verifyBeforeWrite: e.target.checked
                    })
                  }
                />
                Verify the chain before writing
              </label>
            </div>
            <div className="setting-item">
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={settings.scheduledDrill.notifyOnFailure}
                  onChange={(e) =>
                    handleChange('scheduledDrill', {
                      ...settings.scheduledDrill,
                      notifyOnFailure: e.target.checked
                    })
                  }
                />
                Notify when a drill fails
              </label>
            </div>
          </>
        )}
      </div>

      <div className="settings-section">
        <h2>Scheduled Migration Drills</h2>
        <p className="field-hint">
          Periodically builds a dry-run migration plan (<code>migrate plan</code> — the
          same thing the Migrate wizard runs) against the newest backup image in a
          directory, for the profile you name below. <strong>Read-only:</strong> nothing
          is ever written — the drill only proves the image still yields a complete,
          refusal-free plan while it is still a backup you could migrate from.
        </p>

        <div className="setting-item">
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={settings.scheduledMigrateDrill.enabled}
              onChange={(e) =>
                handleChange('scheduledMigrateDrill', {
                  ...settings.scheduledMigrateDrill,
                  enabled: e.target.checked
                })
              }
            />
            Enable scheduled migration drills
          </label>
        </div>

        {settings.scheduledMigrateDrill.enabled && (
          <>
            <div className="setting-item">
              <label>When to run:</label>
              <SchedulePicker
                value={settings.scheduledMigrateDrill.cronExpression}
                onChange={(cronExpression) =>
                  handleChange('scheduledMigrateDrill', {
                    ...settings.scheduledMigrateDrill,
                    cronExpression
                  })
                }
              />
            </div>
            <div className="setting-item">
              <label>Backup directory:</label>
              <div className="path-input">
                <input
                  type="text"
                  value={settings.scheduledMigrateDrill.destinationPath}
                  readOnly
                  placeholder="Select the folder with the image to drill..."
                />
                <button onClick={handleSelectMigrateDrillDir}>Browse</button>
              </div>
            </div>
            <div className="setting-item">
              <label>Profile to plan for:</label>
              <input
                type="text"
                value={settings.scheduledMigrateDrill.profile}
                onChange={(e) =>
                  handleChange('scheduledMigrateDrill', {
                    ...settings.scheduledMigrateDrill,
                    profile: e.target.value
                  })
                }
                placeholder="e.g. rober (a user under Users/ in the image)"
              />
            </div>
            <div className="setting-item">
              <label>Image passphrase (leave empty if images are not encrypted):</label>
              <PassphraseInput
                value={settings.scheduledMigrateDrill.passphrase ?? ''}
                onChange={(v) =>
                  handleChange('scheduledMigrateDrill', {
                    ...settings.scheduledMigrateDrill,
                    passphrase: v
                  })
                }
                placeholder="Lets drills plan against encrypted images"
                ariaLabel="Scheduled migrate drill image passphrase"
              />
            </div>
            <div className="setting-item">
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={settings.scheduledMigrateDrill.notifyOnFailure}
                  onChange={(e) =>
                    handleChange('scheduledMigrateDrill', {
                      ...settings.scheduledMigrateDrill,
                      notifyOnFailure: e.target.checked
                    })
                  }
                />
                Notify when a drill fails
              </label>
            </div>
            {settings.scheduledMigrateDrill.destinationPath && (
              <p className="field-hint">
                {migrateDrillLast
                  ? `Last drill: ${migrateDrillLast.ok ? 'PASSED' : 'FAILED'} — ${new Date(migrateDrillLast.at).toLocaleString()}`
                  : 'No migration drills recorded yet.'}
                {migrateDrillLast && migrateDrillLast.ok && typeof migrateDrillLast.plannedFiles === 'number' && (
                  <> — {migrateDrillLast.plannedFiles} file(s) planned</>
                )}
                {migrateDrillLast && !migrateDrillLast.ok && migrateDrillLast.error ? ` — ${migrateDrillLast.error}` : ''}
              </p>
            )}
          </>
        )}
      </div>

      <div className="settings-section">
        <h2>Scheduled Scrub</h2>
        <p className="field-hint">
          Self-healing against bit-rot: read back every block of every image on
          a schedule and rebuild any corrupted block from the XOR parity
          sidecar (<code>.opar</code>) written automatically after each backup.
          A block is repaired — not just reported — whenever parity exists.
        </p>

        <div className="setting-item">
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={settings.scheduledScrub.enabled}
              onChange={(e) =>
                handleChange('scheduledScrub', {
                  ...settings.scheduledScrub,
                  enabled: e.target.checked
                })
              }
            />
            Enable scheduled scrub
          </label>
        </div>

        {settings.scheduledScrub.enabled && (
          <>
            <div className="setting-item">
              <label>When to run:</label>
              <SchedulePicker
                value={settings.scheduledScrub.cronExpression}
                onChange={(cronExpression) =>
                  handleChange('scheduledScrub', {
                    ...settings.scheduledScrub,
                    cronExpression
                  })
                }
              />
            </div>
            <div className="setting-item">
              <label>Backup directory:</label>
              <div className="path-input">
                <input
                  type="text"
                  value={settings.scheduledScrub.destinationPath}
                  readOnly
                  placeholder="Select the folder with images to scrub..."
                />
                <button onClick={handleSelectScrubDir}>Browse</button>
              </div>
            </div>
            <div className="setting-item">
              <label>Scope:</label>
              <select
                value={settings.scheduledScrub.scope}
                onChange={(e) =>
                  handleChange('scheduledScrub', {
                    ...settings.scheduledScrub,
                    scope: e.target.value as 'newest' | 'all'
                  })
                }
              >
                <option value="all">All images</option>
                <option value="newest">Newest image only</option>
              </select>
            </div>
            <div className="setting-item">
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={settings.scheduledScrub.repair}
                  onChange={(e) =>
                    handleChange('scheduledScrub', {
                      ...settings.scheduledScrub,
                      repair: e.target.checked
                    })
                  }
                />
                Repair corrupted blocks from parity when available
              </label>
            </div>
            <div className="setting-item">
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={settings.scheduledScrub.notifyOnFailure}
                  onChange={(e) =>
                    handleChange('scheduledScrub', {
                      ...settings.scheduledScrub,
                      notifyOnFailure: e.target.checked
                    })
                  }
                />
                Notify when a scrub still reports failures
              </label>
            </div>
          </>
        )}
      </div>

      <div className="settings-section">
        <h2>Image protection</h2>
        <p className="field-hint">
          Opt-in monitoring for an OPBS repository (not a plain backup folder). A quick,
          read-only sentinel checks the signed journal and file metadata on startup and
          on an interval; a scheduled full <code>repo verify</code> reads and hashes the
          images. Nothing here repairs, unlocks, prunes or deletes anything.
        </p>

        <div className="setting-item">
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={settings.imageProtection.enabled}
              onChange={(e) =>
                handleChange('imageProtection', {
                  ...settings.imageProtection,
                  enabled: e.target.checked
                })
              }
            />
            Enable image protection
          </label>
        </div>

        {settings.imageProtection.enabled && (
          <>
            <div className="setting-item">
              <label>Repository directory:</label>
              <div className="path-input">
                <input
                  type="text"
                  value={settings.imageProtection.repoDir}
                  readOnly
                  placeholder="Select the OPBS repository to monitor..."
                />
                <button onClick={handleSelectRepoDir}>Browse</button>
              </div>
            </div>
            <div className="setting-item">
              <label>Quick check interval (minutes, 5–1440):</label>
              <input
                type="number"
                min={5}
                max={1440}
                value={settings.imageProtection.sentinelIntervalMinutes}
                onChange={(e) =>
                  handleChange('imageProtection', {
                    ...settings.imageProtection,
                    sentinelIntervalMinutes: Number(e.target.value)
                  })
                }
              />
            </div>
            <div className="setting-item">
              <label>Full verification cron:</label>
              <input
                type="text"
                value={settings.imageProtection.verifyCronExpression}
                onChange={(e) =>
                  handleChange('imageProtection', {
                    ...settings.imageProtection,
                    verifyCronExpression: e.target.value
                  })
                }
                placeholder="0 3 * * * (daily at 03:00)"
              />
            </div>
            <div className="setting-item">
              <label>Repository passphrase (only for passphrase-keyed repos):</label>
              <PassphraseInput
                value={settings.imageProtection.passphrase ?? ''}
                onChange={(value) =>
                  handleChange('imageProtection', { ...settings.imageProtection, passphrase: value })
                }
                ariaLabel="Image protection repository passphrase"
              />
            </div>
            <div className="setting-item">
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={settings.imageProtection.notifyOnFailure}
                  onChange={(e) =>
                    handleChange('imageProtection', {
                      ...settings.imageProtection,
                      notifyOnFailure: e.target.checked
                    })
                  }
                />
                Notify me if a check fails (uses the Notification settings)
              </label>
            </div>
            <div className="setting-item">
              <button
                className="btn-secondary"
                onClick={() => void handleImageProtectionCheck()}
                disabled={imageCheckRunning || !settings.imageProtection.repoDir}
              >
                {imageCheckRunning ? 'Checking…' : 'Check now (quick)'}
              </button>
            </div>
            {imageCheckResult && (
              <div className={imageCheckResult.ok ? 'success-message' : 'error-message'}>
                <p>
                  {imageCheckResult.ok
                    ? `Last check OK — ${imageCheckResult.filesChecked} file(s) checked, journal seq ${imageCheckResult.journalSeq}${imageCheckResult.baselineUpdated ? ' (baseline refreshed)' : ''}.`
                    : `Last check FAILED — ${imageCheckResult.problems.length} problem(s).`}
                </p>
                {!imageCheckResult.ok &&
                  imageCheckResult.problems.slice(0, 5).map((problem, index) => (
                    <p key={index}>[{problem.kind}] {problem.detail}</p>
                  ))}
              </div>
            )}
          </>
        )}
      </div>

      <div className="settings-section">
        <h2>Cloud (S3)</h2>
        <p className="field-hint">
          Credentials for backing up to <code>s3://bucket/prefix</code> destinations.
          The destination URI in the backup wizard still determines which bucket and
          prefix are written; the profile here supplies the access keys, region and
          endpoint. Any <code>AWS_ACCESS_KEY_ID</code>/<code>AWS_SECRET_ACCESS_KEY</code>
          environment variables take precedence when set.
        </p>

        <div className="setting-item">
          <label>Region:</label>
          <input
            type="text"
            value={settings.cloud.s3.region}
            onChange={(e) => handleS3Change('region', e.target.value)}
            placeholder="us-east-1"
          />
        </div>
        <div className="setting-item">
          <label>Endpoint (optional, custom/S3-compatible):</label>
          <input
            type="text"
            value={settings.cloud.s3.endpoint}
            onChange={(e) => handleS3Change('endpoint', e.target.value)}
            placeholder="https://minio.local"
          />
        </div>
        <div className="setting-item">
          <label>Default bucket:</label>
          <input
            type="text"
            value={settings.cloud.s3.bucket}
            onChange={(e) => handleS3Change('bucket', e.target.value)}
            placeholder="my-backups"
          />
        </div>
        <div className="setting-item">
          <label>Default prefix:</label>
          <input
            type="text"
            value={settings.cloud.s3.prefix}
            onChange={(e) => handleS3Change('prefix', e.target.value)}
            placeholder="opbs/"
          />
        </div>
        <div className="setting-item">
          <label>Access Key ID:</label>
          <PassphraseInput
            value={settings.cloud.s3.accessKeyId}
            onChange={(v) => handleS3Change('accessKeyId', v)}
            ariaLabel="S3 access key ID"
          />
        </div>
        <div className="setting-item">
          <label>Secret Access Key:</label>
          <PassphraseInput
            value={settings.cloud.s3.secretAccessKey}
            onChange={(v) => handleS3Change('secretAccessKey', v)}
            ariaLabel="S3 secret access key"
          />
        </div>
        <div className="setting-item">
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={settings.cloud.s3.forcePathStyle}
              onChange={(e) => handleS3Change('forcePathStyle', e.target.checked)}
            />
            Force path-style requests (MinIO and most S3-compatible endpoints)
          </label>
        </div>

        <div className="setting-item">
          <label>Object Lock (WORM) mode:</label>
          <select
            value={settings.cloud.s3.objectLockMode}
            onChange={(e) => handleS3Change('objectLockMode', e.target.value)}
          >
            <option value="">Off</option>
            <option value="GOVERNANCE">GOVERNANCE (bypassable by admins)</option>
            <option value="COMPLIANCE">COMPLIANCE (cannot be shortened)</option>
          </select>
        </div>
        {settings.cloud.s3.objectLockMode && (
          <div className="setting-item">
            <label>Lock retention (days):</label>
            <input
              type="number"
              min={1}
              value={settings.cloud.s3.objectLockRetainDays}
              onChange={(e) =>
                handleS3Change(
                  'objectLockRetainDays',
                  Math.max(1, Math.floor(Number(e.target.value) || 1))
                )
              }
              style={{ width: 100 }}
            />
          </div>
        )}
        <p className="field-hint">
          When set, every object uploaded to an <code>s3://</code> destination (images, sidecars, manual chain
          uploads) carries S3 Object Lock retention headers and becomes undeletable/unmodifiable in S3 for the
          retention window — <strong>true WORM</strong>, even against a local admin. The bucket must have Object
          Lock enabled (with or without a default retention); otherwise the upload fails with an S3 error.
        </p>

        {s3Result && (
          s3Result.ok ? (
            <div className="success-message">
              <p>Connected — {s3Result.count} key(s) listed in the default location.</p>
            </div>
          ) : (
            <div className="error-message">
              <p>Connection failed: {s3Result.error}</p>
            </div>
          )
        )}

        <div className="setting-item">
          <button className="btn-secondary" onClick={() => void handleTestS3()} disabled={s3Checking}>
            {s3Checking ? 'Testing…' : 'Test Connection'}
          </button>
        </div>
      </div>

      <div className="settings-section">
        <h2>Cloud (SFTP)</h2>
        <p className="field-hint">
          Credentials for backing up to <code>sftp://user@host/path</code> destinations.
          The destination URI in the backup wizard still determines the host and
          folder; the profile here supplies credentials and a fallback path. Any
          <code>SFTP_USER</code>/<code>SFTP_PASSWORD</code>/<code>SFTP_PRIVATE_KEY</code>
          environment variables take precedence when set. Private key may be a PEM
          file path.
        </p>

        <div className="setting-item">
          <label>Host:</label>
          <input
            type="text"
            value={settings.cloud.sftp.host}
            onChange={(e) => handleSftpChange('host', e.target.value)}
            placeholder="backup.example.com"
          />
        </div>
        <div className="setting-item">
          <label>Port:</label>
          <input
            type="number"
            value={settings.cloud.sftp.port}
            onChange={(e) => handleSftpChange('port', parseInt(e.target.value) || 22)}
          />
        </div>
        <div className="setting-item">
          <label>Username:</label>
          <input
            type="text"
            value={settings.cloud.sftp.username}
            onChange={(e) => handleSftpChange('username', e.target.value)}
            autoComplete="off"
          />
        </div>
        <div className="setting-item">
          <label>Password:</label>
          <PassphraseInput
            value={settings.cloud.sftp.password}
            onChange={(v) => handleSftpChange('password', v)}
            ariaLabel="SFTP password"
          />
        </div>
        <div className="setting-item">
          <label>Private key (PEM file path):</label>
          <input
            type="text"
            value={settings.cloud.sftp.privateKey}
            onChange={(e) => handleSftpChange('privateKey', e.target.value)}
            placeholder="C:\\keys\\backup_ed25519"
          />
        </div>
        <div className="setting-item">
          <label>Default remote path:</label>
          <input
            type="text"
            value={settings.cloud.sftp.remotePath}
            onChange={(e) => handleSftpChange('remotePath', e.target.value)}
            placeholder="opbs"
          />
        </div>

        {sftpResult && (
          sftpResult.ok ? (
            <div className="success-message">
              <p>Connected — {sftpResult.count} file(s) listed in the default location.</p>
            </div>
          ) : (
            <div className="error-message">
              <p>Connection failed: {sftpResult.error}</p>
            </div>
          )
        )}

        <div className="setting-item">
          <button className="btn-secondary" onClick={() => void handleTestSftp()} disabled={sftpChecking}>
            {sftpChecking ? 'Testing…' : 'Test Connection'}
          </button>
        </div>
      </div>

      <div className="settings-section">
        <h2>Cloud (FTP/FTPS)</h2>
        <p className="field-hint">
          Credentials for backing up to <code>ftp://user@host/path</code> destinations.
          The destination URI in the backup wizard still determines the host and folder;
          the profile here supplies credentials, a fallback path and the TLS mode.
          <code>FTP_USER</code>/<code>FTP_PASSWORD</code> environment variables take
          precedence when set. Plain FTP passes credentials and file names in cleartext —
          prefer <strong>Explicit TLS</strong> (<code>ftps://</code>) unless the server is
          legacy-only. Images themselves stay AES-256-GCM encrypted regardless.
        </p>

        <div className="setting-item">
          <label>Host:</label>
          <input
            type="text"
            value={settings.cloud.ftp.host}
            onChange={(e) => handleFtpChange('host', e.target.value)}
            placeholder="backup.example.com"
          />
        </div>
        <div className="setting-item">
          <label>Port:</label>
          <input
            type="number"
            value={settings.cloud.ftp.port}
            onChange={(e) => handleFtpChange('port', parseInt(e.target.value) || 21)}
          />
        </div>
        <div className="setting-item">
          <label>Username:</label>
          <input
            type="text"
            value={settings.cloud.ftp.username}
            onChange={(e) => handleFtpChange('username', e.target.value)}
            autoComplete="off"
          />
        </div>
        <div className="setting-item">
          <label>Password:</label>
          <PassphraseInput
            value={settings.cloud.ftp.password}
            onChange={(v) => handleFtpChange('password', v)}
            ariaLabel="FTP password"
          />
        </div>
        <div className="setting-item">
          <label>Default remote path:</label>
          <input
            type="text"
            value={settings.cloud.ftp.remotePath}
            onChange={(e) => handleFtpChange('remotePath', e.target.value)}
            placeholder="opbs"
          />
        </div>
        <div className="setting-item">
          <label>Connection security:</label>
          <select
            value={settings.cloud.ftp.secure}
            onChange={(e) => handleFtpChange('secure', e.target.value)}
          >
            <option value="explicit">Explicit TLS (ftps://, recommended)</option>
            <option value="implicit">Implicit TLS (port 990)</option>
            <option value="plain">Plain FTP (unencrypted)</option>
          </select>
        </div>

        {ftpResult && (
          ftpResult.ok ? (
            <div className="success-message">
              <p>Connected — {ftpResult.count} file(s) listed in the default location.</p>
            </div>
          ) : (
            <div className="error-message">
              <p>Connection failed: {ftpResult.error}</p>
            </div>
          )
        )}

        <div className="setting-item">
          <button className="btn-secondary" onClick={() => void handleTestFtp()} disabled={ftpChecking}>
            {ftpChecking ? 'Testing…' : 'Test Connection'}
          </button>
        </div>
      </div>
      
      <div className="settings-section">
        <h2>Notifications</h2>
        
        <div className="setting-item">
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={settings.notifications.enabled}
              onChange={(e) =>
                handleChange('notifications', {
                  ...settings.notifications,
                  enabled: e.target.checked
                })
              }
            />
            Enable notifications
          </label>
        </div>
        
        {settings.notifications.enabled && (
          <>
            <div className="setting-item">
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={settings.notifications.notifyOnFailure}
                  onChange={(e) =>
                    handleChange('notifications', {
                      ...settings.notifications,
                      notifyOnFailure: e.target.checked
                    })
                  }
                />
                Notify on failure
              </label>
            </div>
            <div className="setting-item">
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={settings.notifications.notifyOnSuccess}
                  onChange={(e) =>
                    handleChange('notifications', {
                      ...settings.notifications,
                      notifyOnSuccess: e.target.checked
                    })
                  }
                />
                Notify on success
              </label>
            </div>
            <div className="setting-item">
              <label>Webhook URL (optional):</label>
              <input
                type="text"
                value={settings.notifications.webhookUrl}
                onChange={(e) =>
                  handleChange('notifications', {
                    ...settings.notifications,
                    webhookUrl: e.target.value
                  })
                }
                placeholder="https://example.com/hook"
              />
            </div>
</>
      )}
      </div>
      
      <div className="settings-section">
        <h2>Error Reporting</h2>
        <p className="field-hint">
          Opt in to send anonymous crash and error reports. Stack traces are stripped of
          local file paths before anything leaves this machine.
        </p>
        <div className="setting-item">
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={settings.errorReporting.enabled}
              onChange={(e) =>
                handleChange('errorReporting', {
                  ...settings.errorReporting,
                  enabled: e.target.checked
                })
              }
            />
            Send anonymous error reports
          </label>
        </div>
        <div className="setting-item">
          <label>Error reporting endpoint URL:</label>
          <input
            type="text"
            value={settings.errorReporting.endpoint}
            onChange={(e) =>
              handleChange('errorReporting', {
                ...settings.errorReporting,
                endpoint: e.target.value
              })
            }
            placeholder="https://your-server.example.com/report"
          />
          <p className="field-hint">
            Reports are batched and posted as JSON. Leave empty to only log errors locally.
          </p>
        </div>
      </div>

      <div className="settings-section">
        <h2>File Associations</h2>
        <p className="field-hint">
          Register OPBS as the Windows handler for .opbs backup images. This enables
          the right-click menu (browse, mount, restore, verify) plus double-click to
          open. Changes apply immediately and persist across updates.
        </p>
        <div className="setting-item">
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={settings.fileAssociations}
              onChange={(e) => handleChange('fileAssociations', e.target.checked)}
            />
            Associate .opbs images with OPBS
          </label>
        </div>
      </div>

      <div className="settings-section">
        <h2>Startup</h2>
        <div className="setting-item">
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={!settings.adkPromptDisabled}
              onChange={(e) => handleChange('adkPromptDisabled', !e.target.checked)}
            />
            Show the Windows ADK prompt at startup
          </label>
          <p className="field-hint">
            The Windows ADK prompt offers to install the ADK needed to build
            recovery media. If you only back up, browse and restore images, you
            can switch the prompt off here.
          </p>
        </div>
        <div className="setting-item">
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={settings.checkForUpdatesOnStartup}
              onChange={(e) => handleChange('checkForUpdatesOnStartup', e.target.checked)}
            />
            Check for updates at startup
          </label>
          <p className="field-hint">
            When on, OPBS silently checks for new versions when it starts and
            downloads one in the background to install when you quit. When off,
            OPBS never contacts GitHub on its own — no startup check and no
            error toast if a firewall blocks it. The manual "Check for updates"
            button always works. Takes effect on the next launch.
          </p>
        </div>
      </div>

      <div className="settings-section">
        <h2>Settings Backup</h2>
        <p className="field-hint">
          Export your settings and scheduled backups to a JSON file, or restore
          them from a previous export.
        </p>

        {exportResult && (
          exportResult.ok
            ? (
              <div className="success-message">
                <p>{exportResult.message}</p>
              </div>
            ) : (
              <div className="error-message">
                <p>{exportResult.message}</p>
              </div>
            )
        )}
        {importResult && (
          importResult.ok
            ? (
              <div className="success-message">
                <p>{importResult.message}</p>
              </div>
            ) : (
              <div className="error-message">
                <p>{importResult.message}</p>
              </div>
            )
        )}

        <div className="setting-item">
          <button className="btn-secondary" onClick={() => void handleExport()}>
            Export settings
          </button>
          <span style={{ marginLeft: 12 }}>
            <button className="btn-secondary" onClick={() => void handleImport()}>
              Import settings
            </button>
          </span>
        </div>
      </div>

      <div className="settings-actions">
        <button
          className="btn-primary"
          disabled={!hasChanges}
          onClick={handleSave}
        >
          Save Settings
        </button>
      </div>
    </div>
  );
}

export default Settings;
