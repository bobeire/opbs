import { useState, useEffect } from 'react';
import { applyTheme } from '../lib/theme';
import { normalizeInterfaceMode, type InterfaceMode } from '../lib/interface-mode';
import { normalizeLanguage, type AppLanguage } from '../lib/i18n/language';
import { useI18n } from '../lib/i18n/I18nProvider';
import type { MessageKey } from '../lib/i18n/catalog';
import { destinationProvidersFromSettings } from '../lib/destination-picker';
import { PassphraseInput } from './PassphraseInput';
import { SchedulePicker } from './SchedulePicker';
import {
  applyS3ProviderPreset,
  normalizeS3Provider,
  type S3ProviderId
} from '../lib/cloud-providers';

interface EmailNotificationSettings {
  enabled: boolean;
  smtpHost: string;
  smtpPort: number;
  secure: boolean;
  username: string;
  password: string;
  from: string;
  to: string;
}

interface NotificationSettings {
  enabled: boolean;
  webhookUrl: string;
  notifyOnFailure: boolean;
  notifyOnSuccess: boolean;
  email: EmailNotificationSettings;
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
  provider: string;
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

interface WebdavProfile {
  host: string;
  port: number;
  username: string;
  password: string;
  remotePath: string;
  secure: boolean;
}

interface OneDriveProfile {
  clientId: string;
  tenant: string;
  remotePath: string;
  refreshToken: string;
  account: string;
}

interface GDriveProfile {
  clientId: string;
  clientSecret: string;
  remotePath: string;
  refreshToken: string;
  account: string;
}

interface CloudSettings {
  s3: S3Profile;
  sftp: SftpProfile;
  ftp: FtpProfile;
  webdav: WebdavProfile;
  onedrive: OneDriveProfile;
  gdrive: GDriveProfile;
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
    webdav?: Partial<WebdavProfile>;
    onedrive?: Partial<OneDriveProfile>;
    gdrive?: Partial<GDriveProfile>;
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
    notifyOnSuccess: true,
    email: {
      enabled: false,
      smtpHost: '',
      smtpPort: 587,
      secure: false,
      username: '',
      password: '',
      from: '',
      to: ''
    }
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
      provider: 'aws',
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
    },
    webdav: {
      host: '',
      port: 443,
      username: '',
      password: '',
      remotePath: '',
      secure: true
    },
    onedrive: {
      clientId: '',
      tenant: 'common',
      remotePath: 'OPBS',
      refreshToken: '',
      account: ''
    },
    gdrive: {
      clientId: '',
      clientSecret: '',
      remotePath: 'OPBS',
      refreshToken: '',
      account: ''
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
  const [settingsTab, setSettingsTab] = useState<'general' | 'cloud' | 'protection' | 'notifications' | 'advanced'>('general');
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [hasChanges, setHasChanges] = useState(false);
  const [s3Checking, setS3Checking] = useState(false);
  const [s3Result, setS3Result] = useState<{ ok: boolean; count?: number; error?: string } | null>(null);
  const [sftpChecking, setSftpChecking] = useState(false);
  const [sftpResult, setSftpResult] = useState<{ ok: boolean; count?: number; error?: string } | null>(null);
  const [ftpChecking, setFtpChecking] = useState(false);
  const [ftpResult, setFtpResult] = useState<{ ok: boolean; count?: number; error?: string } | null>(null);
  const [webdavChecking, setWebdavChecking] = useState(false);
  const [webdavResult, setWebdavResult] = useState<{ ok: boolean; count?: number; error?: string } | null>(null);
  const [oneDriveChecking, setOneDriveChecking] = useState(false);
  const [oneDriveResult, setOneDriveResult] = useState<{ ok: boolean; error?: string } | null>(null);
  const [gDriveChecking, setGDriveChecking] = useState(false);
  const [gDriveResult, setGDriveResult] = useState<{ ok: boolean; error?: string } | null>(null);
  const [emailTesting, setEmailTesting] = useState(false);
  const [emailTestResult, setEmailTestResult] = useState<{ ok: boolean; error?: string } | null>(null);
  const [exportResult, setExportResult] = useState<{ ok: boolean; message?: string } | null>(null);
  const [importResult, setImportResult] = useState<{ ok: boolean; message?: string } | null>(null);
  const [disks, setDisks] = useState<DiskInfo[]>([]);
  const [helperTaskRegistered, setHelperTaskRegistered] = useState(false);
  const [helperTaskLoading, setHelperTaskLoading] = useState(false);
  const [helperTaskError, setHelperTaskError] = useState<string | null>(null);
  const [migrateDrillLast, setMigrateDrillLast] = useState<MigrateDrillRecord | null>(null);
  const [imageCheckRunning, setImageCheckRunning] = useState(false);
  const [imageCheckResult, setImageCheckResult] = useState<ImageProtectionCheckResult | null>(null);
  const [doctorReport, setDoctorReport] = useState<{
    version: string;
    checks: Array<{ id: string; label: string; status: 'ok' | 'warn' | 'fail'; detail: string }>;
  } | null>(null);
  const [doctorRunning, setDoctorRunning] = useState(false);
  const [doctorCopied, setDoctorCopied] = useState(false);

  const handleRunDoctor = async () => {
    setDoctorRunning(true);
    try {
      setDoctorReport(await window.electronAPI.runDoctor());
    } finally {
      setDoctorRunning(false);
    }
  };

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
      setHelperTaskError(
        e instanceof Error ? e.message : t('settings.elevation.registrationFailed')
      );
    } finally {
      setHelperTaskLoading(false);
    }
  };

  const mergeSettings = (loaded: LoadedSettings | null | undefined): Settings => ({
    ...DEFAULT_SETTINGS,
    ...loaded,
    notifications: {
      ...DEFAULT_SETTINGS.notifications,
      ...(loaded?.notifications || {}),
      email: { ...DEFAULT_SETTINGS.notifications.email, ...(loaded?.notifications?.email || {}) }
    },
    scheduledVerification: { ...DEFAULT_SETTINGS.scheduledVerification, ...(loaded?.scheduledVerification || {}) },
    scheduledDrill: { ...DEFAULT_SETTINGS.scheduledDrill, ...(loaded?.scheduledDrill || {}) },
    scheduledMigrateDrill: { ...DEFAULT_SETTINGS.scheduledMigrateDrill, ...(loaded?.scheduledMigrateDrill || {}) },
    scheduledScrub: { ...DEFAULT_SETTINGS.scheduledScrub, ...(loaded?.scheduledScrub || {}) },
    imageProtection: { ...DEFAULT_SETTINGS.imageProtection, ...(loaded?.imageProtection || {}) },
    cloud: {
      s3: { ...DEFAULT_SETTINGS.cloud.s3, ...(loaded?.cloud?.s3 || {}) },
      sftp: { ...DEFAULT_SETTINGS.cloud.sftp, ...(loaded?.cloud?.sftp || {}) },
      ftp: { ...DEFAULT_SETTINGS.cloud.ftp, ...(loaded?.cloud?.ftp || {}) },
      webdav: { ...DEFAULT_SETTINGS.cloud.webdav, ...(loaded?.cloud?.webdav || {}) },
      onedrive: { ...DEFAULT_SETTINGS.cloud.onedrive, ...(loaded?.cloud?.onedrive || {}) },
      gdrive: { ...DEFAULT_SETTINGS.cloud.gdrive, ...(loaded?.cloud?.gdrive || {}) }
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

  const handleS3ProviderChange = (provider: S3ProviderId) => {
    setSettings({
      ...settings,
      cloud: {
        ...settings.cloud,
        s3: {
          ...applyS3ProviderPreset(settings.cloud.s3, provider),
          provider
        }
      }
    });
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

  const handleWebdavChange = (key: keyof WebdavProfile, value: WebdavProfile[keyof WebdavProfile]) => {
    setSettings({ ...settings, cloud: { ...settings.cloud, webdav: { ...settings.cloud.webdav, [key]: value } } });
    setHasChanges(true);
  };

  const handleOneDriveChange = (key: keyof OneDriveProfile, value: OneDriveProfile[keyof OneDriveProfile]) => {
    setSettings({ ...settings, cloud: { ...settings.cloud, onedrive: { ...settings.cloud.onedrive, [key]: value } } });
    setHasChanges(true);
  };

  const handleGDriveChange = (key: keyof GDriveProfile, value: GDriveProfile[keyof GDriveProfile]) => {
    setSettings({ ...settings, cloud: { ...settings.cloud, gdrive: { ...settings.cloud.gdrive, [key]: value } } });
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
      setS3Result({
        ok: false,
        error: e instanceof Error ? e.message : t('settings.common.connectionFailedBare')
      });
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
      setSftpResult({
        ok: false,
        error: e instanceof Error ? e.message : t('settings.common.connectionFailedBare')
      });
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
      setFtpResult({
        ok: false,
        error: e instanceof Error ? e.message : t('settings.common.connectionFailedBare')
      });
    } finally {
      setFtpChecking(false);
    }
  };

  const handleTestWebdav = async () => {
    setWebdavChecking(true);
    setWebdavResult(null);
    try {
      const saved = await window.electronAPI.updateSettings(settings);
      setSettings(mergeSettings(saved));
      const result = await window.electronAPI.verifyWebdav();
      setWebdavResult(result.ok ? { ok: true, count: result.count ?? 0 } : { ok: false, error: result.error });
    } catch (e: unknown) {
      setWebdavResult({
        ok: false,
        error: e instanceof Error ? e.message : t('settings.common.connectionFailedBare')
      });
    } finally {
      setWebdavChecking(false);
    }
  };

  const refreshSettingsFromMain = async () => {
    const saved = await window.electronAPI.getSettings();
    setSettings(mergeSettings(saved));
    setHasChanges(false);
  };

  const handleSignInOneDrive = async () => {
    setOneDriveChecking(true);
    setOneDriveResult(null);
    try {
      const result = await window.electronAPI.signinOneDrive({
        clientId: settings.cloud.onedrive.clientId,
        tenant: settings.cloud.onedrive.tenant,
        remotePath: settings.cloud.onedrive.remotePath
      });
      if (result?.ok) {
        await refreshSettingsFromMain();
        setOneDriveResult({ ok: true });
      } else {
        setOneDriveResult({ ok: false, error: result?.error });
      }
    } catch (e: unknown) {
      setOneDriveResult({ ok: false, error: e instanceof Error ? e.message : t('settings.common.connectionFailedBare') });
    } finally {
      setOneDriveChecking(false);
    }
  };

  const handleSignOutOneDrive = async () => {
    await window.electronAPI.signoutOneDrive();
    await refreshSettingsFromMain();
    setOneDriveResult(null);
  };

  const handleVerifyOneDrive = async () => {
    setOneDriveChecking(true);
    setOneDriveResult(null);
    try {
      const saved = await window.electronAPI.updateSettings(settings);
      setSettings(mergeSettings(saved));
      const result = await window.electronAPI.verifyOneDrive();
      setOneDriveResult(result?.ok ? { ok: true } : { ok: false, error: result?.error });
    } catch (e: unknown) {
      setOneDriveResult({ ok: false, error: e instanceof Error ? e.message : t('settings.common.connectionFailedBare') });
    } finally {
      setOneDriveChecking(false);
    }
  };

  const handleSignInGDrive = async () => {
    setGDriveChecking(true);
    setGDriveResult(null);
    try {
      const result = await window.electronAPI.signinGDrive({
        clientId: settings.cloud.gdrive.clientId,
        clientSecret: settings.cloud.gdrive.clientSecret,
        remotePath: settings.cloud.gdrive.remotePath
      });
      if (result?.ok) {
        await refreshSettingsFromMain();
        setGDriveResult({ ok: true });
      } else {
        setGDriveResult({ ok: false, error: result?.error });
      }
    } catch (e: unknown) {
      setGDriveResult({ ok: false, error: e instanceof Error ? e.message : t('settings.common.connectionFailedBare') });
    } finally {
      setGDriveChecking(false);
    }
  };

  const handleSignOutGDrive = async () => {
    await window.electronAPI.signoutGDrive();
    await refreshSettingsFromMain();
    setGDriveResult(null);
  };

  const handleVerifyGDrive = async () => {
    setGDriveChecking(true);
    setGDriveResult(null);
    try {
      const saved = await window.electronAPI.updateSettings(settings);
      setSettings(mergeSettings(saved));
      const result = await window.electronAPI.verifyGDrive();
      setGDriveResult(result?.ok ? { ok: true } : { ok: false, error: result?.error });
    } catch (e: unknown) {
      setGDriveResult({ ok: false, error: e instanceof Error ? e.message : t('settings.common.connectionFailedBare') });
    } finally {
      setGDriveChecking(false);
    }
  };

  const handleTestEmail = async () => {
    setEmailTesting(true);
    setEmailTestResult(null);
    try {
      // Test the values on screen, saved or not: a typo should be findable
      // before the settings are committed.
      const result = await window.electronAPI.testEmail(settings.notifications.email);
      setEmailTestResult(result.ok ? { ok: true } : { ok: false, error: result.error });
    } catch (e: unknown) {
      setEmailTestResult({
        ok: false,
        error: e instanceof Error ? e.message : t('settings.common.connectionFailedBare')
      });
    } finally {
      setEmailTesting(false);
    }
  };

  const handleExport = async () => {
    setExportResult(null);
    const res = await window.electronAPI.exportSettings();
    if (res.ok) {
      setExportResult({
        ok: true,
        message: t('settings.settingsBackup.exported', { path: String(res.path) })
      });
    } else if (!res.canceled) {
      setExportResult({
        ok: false,
        message: res.error ?? t('settings.settingsBackup.exportFailed')
      });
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
      setImportResult({ ok: true, message: t('settings.settingsBackup.imported') });
    } else if (!res.canceled) {
      setImportResult({
        ok: false,
        message: res.error ?? t('settings.settingsBackup.importFailed')
      });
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
    <div className="settings" data-settings-tab={settingsTab}>
      <h1>{t('settings.title')}</h1>

      <nav className="settings-tabs" role="tablist" aria-label={t('settings.title')}>
        {(['general', 'cloud', 'protection', 'notifications', 'advanced'] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            role="tab"
            aria-selected={settingsTab === tab}
            className={`settings-tab${settingsTab === tab ? ' active' : ''}`}
            onClick={() => setSettingsTab(tab)}
          >
            {t(`settings.tabs.${tab}` as MessageKey)}
          </button>
        ))}
      </nav>

      <div className="settings-section settings-tab-general">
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
            <option value="de">{t('settings.language.german')}</option>
            <option value="es">{t('settings.language.spanish')}</option>
            <option value="zh">{t('settings.language.chineseSimplified')}</option>
            <option value="fr">{t('settings.language.french')}</option>
            <option value="pt">{t('settings.language.portuguese')}</option>
            <option value="ja">{t('settings.language.japanese')}</option>
            <option value="pl">{t('settings.language.polish')}</option>
            <option value="ga">{t('settings.language.irish')}</option>
            <option value="ru">{t('settings.language.russian')}</option>
            <option value="it">{t('settings.language.italian')}</option>
          </select>
          <div className="setting-help">{t('settings.language.help')}</div>
        </div>
      </div>

      <div className="settings-section settings-tab-general">
        <h2>{t('settings.backupDefaults.title')}</h2>
        
        <div className="setting-item">
          <label>{t('settings.backupDefaults.compression')}</label>
          <select
            value={settings.defaultCompression}
            onChange={(e) => handleChange('defaultCompression', parseInt(e.target.value))}
          >
            <option value={0}>{t('settings.backupDefaults.compression.none')}</option>
            <option value={1}>{t('settings.backupDefaults.compression.fast')}</option>
            <option value={3}>{t('settings.backupDefaults.compression.balanced')}</option>
            <option value={6}>{t('settings.backupDefaults.compression.best')}</option>
            <option value={9}>{t('settings.backupDefaults.compression.maximum')}</option>
          </select>
        </div>
        
        <div className="setting-item">
          <label>{t('settings.backupDefaults.jobPriority')}</label>
          <select
            value={settings.jobPriority}
            onChange={(e) => handleChange('jobPriority', e.target.value as Settings['jobPriority'])}
          >
            <option value="normal">{t('settings.backupDefaults.jobPriority.normal')}</option>
            <option value="below-normal">{t('settings.backupDefaults.jobPriority.belowNormal')}</option>
            <option value="idle">{t('settings.backupDefaults.jobPriority.idle')}</option>
          </select>
          <div className="setting-help">
            {t('settings.backupDefaults.jobPriority.help')}
          </div>
        </div>

        <div className="setting-item">
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={settings.defaultVerification}
              onChange={(e) => handleChange('defaultVerification', e.target.checked)}
            />
            {t('settings.backupDefaults.verify')}
          </label>
        </div>
        
        <div className="setting-item">
          <label>{t('settings.backupDefaults.location')}</label>
          <div className="path-input">
            <input
              type="text"
              value={settings.backupLocation}
              readOnly
              placeholder={t('settings.common.selectFolder')}
            />
            <button onClick={handleSelectBackupLocation}>{t('settings.common.browse')}</button>
          </div>
        </div>
      </div>
      
      <div className="settings-section settings-tab-advanced">
        <h2>{t('settings.logging.title')}</h2>
        
        <div className="setting-item">
          <label>{t('settings.logging.level')}</label>
          <select
            value={settings.logLevel}
            onChange={(e) => handleChange('logLevel', e.target.value as Settings['logLevel'])}
          >
            <option value="debug">{t('settings.logging.debug')}</option>
            <option value="info">{t('settings.logging.info')}</option>
            <option value="warn">{t('settings.logging.warn')}</option>
            <option value="error">{t('settings.logging.error')}</option>
          </select>
        </div>
      </div>
      
      <div className="settings-section settings-tab-protection">
        <h2>{t('settings.retention.title')}</h2>
        
        <div className="setting-item">
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={settings.autoCleanup}
              onChange={(e) => handleChange('autoCleanup', e.target.checked)}
            />
            {t('settings.retention.autoCleanup')}
          </label>
        </div>
        
        {settings.autoCleanup && (
          <>
            <div className="setting-item">
              <label>{t('settings.retention.keepDays')}</label>
              <input
                type="number"
                value={settings.retentionDays}
                onChange={(e) => handleChange('retentionDays', parseInt(e.target.value) || 30)}
                min="1"
                max="365"
              />
            </div>
            <div className="setting-item">
              <label>{t('settings.retention.keepFull')}</label>
              <input
                type="number"
                value={settings.keepFull}
                onChange={(e) => handleChange('keepFull', parseInt(e.target.value) || 3)}
                min="0"
                max="50"
              />
            </div>
            <div className="setting-item">
              <label>{t('settings.retention.keepDeltas')}</label>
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

      <div className="settings-section settings-tab-protection">
        <h2>{t('settings.compaction.title')}</h2>
        <div className="setting-item">
          <label>{t('settings.compaction.afterBackup')}</label>
          <input
            type="number"
            value={settings.compactAfterDeltas}
            onChange={(e) => handleChange('compactAfterDeltas', Math.max(0, parseInt(e.target.value) || 0))}
            min="0"
            max="50"
          />
        </div>
        <p className="field-hint">
          {t('settings.compaction.help')}
        </p>
      </div>
      
      {window.electronAPI.platform === 'win32' && (
      <div className="settings-section settings-tab-general">
        <h2>{t('settings.elevation.title')}</h2>
        <p className="field-hint">
          {t('settings.elevation.help')}
        </p>

        <div className="setting-item">
          {helperTaskRegistered ? (
            <p className="success-message" style={{ margin: 0, padding: '8px 12px' }}>
              {t('settings.elevation.registered')}
            </p>
          ) : (
            <>
              <p className="field-hint" style={{ marginBottom: 8 }}>
                {t('settings.elevation.notRegistered')}
              </p>
              <button
                className="btn-primary"
                onClick={registerHelperTask}
                disabled={helperTaskLoading}
              >
                {helperTaskLoading
                  ? t('settings.elevation.registering')
                  : t('settings.elevation.register')}
              </button>
              {helperTaskError && <p className="error-message" style={{ marginTop: 8 }}>{helperTaskError}</p>}
            </>
          )}
        </div>
      </div>
      )}
      
      <div className="settings-section settings-tab-protection">
        <h2>{t('settings.verification.title')}</h2>
        <p className="field-hint">
          {t('settings.verification.help')}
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
            {t('settings.verification.enable')}
          </label>
        </div>

        {settings.scheduledVerification.enabled && (
          <>
            <div className="setting-item">
              <label>{t('settings.common.when')}</label>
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
              <label>{t('settings.verification.images')}</label>
              <select
                value={settings.scheduledVerification.scope}
                onChange={(e) =>
                  handleChange('scheduledVerification', {
                    ...settings.scheduledVerification,
                    scope: e.target.value as 'newest' | 'all'
                  })
                }
              >
                <option value="newest">{t('settings.common.newestImage')}</option>
                <option value="all">{t('settings.common.allImages')}</option>
              </select>
            </div>
            <div className="setting-item">
              <label>{t('settings.common.backupDirectory')}</label>
              <div className="path-input">
                <input
                  type="text"
                  value={settings.scheduledVerification.destinationPath}
                  readOnly
                  placeholder={t('settings.common.selectFolder')}
                />
                <button onClick={handleSelectVerificationDir}>{t('settings.common.browse')}</button>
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
                {t('settings.verification.notifyFailure')}
              </label>
            </div>
          </>
        )}
      </div>

      <div className="settings-section settings-tab-protection">
        <h2>{t('settings.drill.title')}</h2>
        <p className="field-hint">
          {t('settings.drill.helpBefore')}
          <strong>{t('settings.drill.helpStrong')}</strong>
          {t('settings.drill.helpAfter')}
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
            {t('settings.drill.enable')}
          </label>
        </div>

        {settings.scheduledDrill.enabled && (
          <>
            <div className="setting-item">
              <label>{t('settings.common.when')}</label>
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
              <label>{t('settings.common.backupDirectory')}</label>
              <div className="path-input">
                <input
                  type="text"
                  value={settings.scheduledDrill.destinationPath}
                  readOnly
                  placeholder={t('settings.drill.directoryPlaceholder')}
                />
                <button onClick={handleSelectDrillDir}>{t('settings.common.browse')}</button>
              </div>
            </div>
            <div className="setting-item">
              <label>{t('settings.common.imagePassphrase')}</label>
              <PassphraseInput
                value={settings.scheduledDrill.passphrase ?? ''}
                onChange={(v) =>
                  handleChange('scheduledDrill', {
                    ...settings.scheduledDrill,
                    passphrase: v
                  })
                }
                placeholder={t('settings.drill.passphrasePlaceholder')}
                ariaLabel={t('settings.drill.passphraseAria')}
              />
            </div>
            <div className="setting-item">
              <label>{t('settings.drill.target')}</label>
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
                    {t('settings.drill.diskOption', {
                      index: disk.index,
                      model: disk.model || t('settings.common.unknown'),
                      size: formatSize(disk.size)
                    })}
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
                {t('settings.drill.verifyBeforeWrite')}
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
                {t('settings.common.notifyDrillFailure')}
              </label>
            </div>
          </>
        )}
      </div>

      <div className="settings-section settings-tab-protection">
        <h2>{t('settings.migrateDrill.title')}</h2>
        <p className="field-hint">
          {t('settings.migrateDrill.helpBefore')}
          <code>migrate plan</code>
          {t('settings.migrateDrill.helpMid')}
          <strong>{t('settings.migrateDrill.helpStrong')}</strong>
          {t('settings.migrateDrill.helpAfter')}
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
            {t('settings.migrateDrill.enable')}
          </label>
        </div>

        {settings.scheduledMigrateDrill.enabled && (
          <>
            <div className="setting-item">
              <label>{t('settings.common.when')}</label>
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
              <label>{t('settings.common.backupDirectory')}</label>
              <div className="path-input">
                <input
                  type="text"
                  value={settings.scheduledMigrateDrill.destinationPath}
                  readOnly
                  placeholder={t('settings.drill.directoryPlaceholder')}
                />
                <button onClick={handleSelectMigrateDrillDir}>{t('settings.common.browse')}</button>
              </div>
            </div>
            <div className="setting-item">
              <label>{t('settings.migrateDrill.profile')}</label>
              <input
                type="text"
                value={settings.scheduledMigrateDrill.profile}
                onChange={(e) =>
                  handleChange('scheduledMigrateDrill', {
                    ...settings.scheduledMigrateDrill,
                    profile: e.target.value
                  })
                }
                placeholder={t('settings.migrateDrill.profilePlaceholder')}
              />
            </div>
            <div className="setting-item">
              <label>{t('settings.common.imagePassphrase')}</label>
              <PassphraseInput
                value={settings.scheduledMigrateDrill.passphrase ?? ''}
                onChange={(v) =>
                  handleChange('scheduledMigrateDrill', {
                    ...settings.scheduledMigrateDrill,
                    passphrase: v
                  })
                }
                placeholder={t('settings.migrateDrill.passphrasePlaceholder')}
                ariaLabel={t('settings.migrateDrill.passphraseAria')}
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
                {t('settings.common.notifyDrillFailure')}
              </label>
            </div>
            {settings.scheduledMigrateDrill.destinationPath && (
              <p className="field-hint">
                {migrateDrillLast
                  ? t(
                      migrateDrillLast.ok
                        ? 'settings.migrateDrill.lastPassed'
                        : 'settings.migrateDrill.lastFailed',
                      { at: new Date(migrateDrillLast.at).toLocaleString() }
                    )
                  : t('settings.migrateDrill.none')}
                {migrateDrillLast && migrateDrillLast.ok && typeof migrateDrillLast.plannedFiles === 'number' && (
                  <>{t('settings.migrateDrill.plannedFiles', { count: migrateDrillLast.plannedFiles })}</>
                )}
                {migrateDrillLast && !migrateDrillLast.ok && migrateDrillLast.error
                  ? t('settings.migrateDrill.error', { error: migrateDrillLast.error })
                  : ''}
              </p>
            )}
          </>
        )}
      </div>

      <div className="settings-section settings-tab-protection">
        <h2>{t('settings.scrub.title')}</h2>
        <p className="field-hint">
          {t('settings.scrub.helpBefore')}
          <code>.opar</code>
          {t('settings.scrub.helpAfter')}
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
            {t('settings.scrub.enable')}
          </label>
        </div>

        {settings.scheduledScrub.enabled && (
          <>
            <div className="setting-item">
              <label>{t('settings.common.when')}</label>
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
              <label>{t('settings.common.backupDirectory')}</label>
              <div className="path-input">
                <input
                  type="text"
                  value={settings.scheduledScrub.destinationPath}
                  readOnly
                  placeholder={t('settings.scrub.folderPlaceholder')}
                />
                <button onClick={handleSelectScrubDir}>{t('settings.common.browse')}</button>
              </div>
            </div>
            <div className="setting-item">
              <label>{t('settings.scrub.scope')}</label>
              <select
                value={settings.scheduledScrub.scope}
                onChange={(e) =>
                  handleChange('scheduledScrub', {
                    ...settings.scheduledScrub,
                    scope: e.target.value as 'newest' | 'all'
                  })
                }
              >
                <option value="all">{t('settings.scrub.scopeAll')}</option>
                <option value="newest">{t('settings.scrub.scopeNewest')}</option>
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
                {t('settings.scrub.repair')}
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
                {t('settings.scrub.notifyFailure')}
              </label>
            </div>
          </>
        )}
      </div>

      <div className="settings-section settings-tab-protection">
        <h2>{t('settings.imageProtection.title')}</h2>
        <p className="field-hint">
          {t('settings.imageProtection.helpBefore')}
          <code>repo verify</code>
          {t('settings.imageProtection.helpAfter')}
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
            {t('settings.imageProtection.enable')}
          </label>
        </div>

        {settings.imageProtection.enabled && (
          <>
            <div className="setting-item">
              <label>{t('settings.imageProtection.repoDir')}</label>
              <div className="path-input">
                <input
                  type="text"
                  value={settings.imageProtection.repoDir}
                  readOnly
                  placeholder={t('settings.imageProtection.repoPlaceholder')}
                />
                <button onClick={handleSelectRepoDir}>{t('settings.common.browse')}</button>
              </div>
            </div>
            <div className="setting-item">
              <label>{t('settings.imageProtection.interval')}</label>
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
              <label>{t('settings.imageProtection.cron')}</label>
              <input
                type="text"
                value={settings.imageProtection.verifyCronExpression}
                onChange={(e) =>
                  handleChange('imageProtection', {
                    ...settings.imageProtection,
                    verifyCronExpression: e.target.value
                  })
                }
                placeholder={t('settings.imageProtection.cronPlaceholder')}
              />
            </div>
            <div className="setting-item">
              <label>{t('settings.imageProtection.passphrase')}</label>
              <PassphraseInput
                value={settings.imageProtection.passphrase ?? ''}
                onChange={(value) =>
                  handleChange('imageProtection', { ...settings.imageProtection, passphrase: value })
                }
                ariaLabel={t('settings.imageProtection.passphraseAria')}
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
                {t('settings.imageProtection.notifyFailure')}
              </label>
            </div>
            <div className="setting-item">
              <button
                className="btn-secondary"
                onClick={() => void handleImageProtectionCheck()}
                disabled={imageCheckRunning || !settings.imageProtection.repoDir}
              >
                {imageCheckRunning
                  ? t('settings.imageProtection.checking')
                  : t('settings.imageProtection.checkNow')}
              </button>
            </div>
            {imageCheckResult && (
              <div className={imageCheckResult.ok ? 'success-message' : 'error-message'}>
                <p>
                  {imageCheckResult.ok
                    ? t(
                        imageCheckResult.baselineUpdated
                          ? 'settings.imageProtection.checkOkBaseline'
                          : 'settings.imageProtection.checkOk',
                        {
                          files: imageCheckResult.filesChecked,
                          seq: imageCheckResult.journalSeq
                        }
                      )
                    : t('settings.imageProtection.checkFailed', {
                        count: imageCheckResult.problems.length
                      })}
                </p>
                {!imageCheckResult.ok &&
                  imageCheckResult.problems.slice(0, 5).map((problem, index) => (
                    <p key={index}>
                      {t('settings.imageProtection.problem', {
                        kind: problem.kind,
                        detail: problem.detail
                      })}
                    </p>
                  ))}
              </div>
            )}
          </>
        )}
      </div>

      <div className="settings-section settings-tab-cloud">
        <h2>{t('settings.cloudStatus.title')}</h2>
        <p className="field-hint">{t('settings.cloudStatus.help')}</p>
        <div className="cloud-status-grid">
          {destinationProvidersFromSettings(settings as never)
            .filter((provider) => provider.id !== 'local')
            .map((provider) => (
              <div key={provider.id} className={`cloud-status-item ${provider.configured ? 'ok' : 'missing'}`}>
                <strong>{t(provider.labelKey as MessageKey)}</strong>
                <span>
                  {provider.configured
                    ? t('settings.cloudStatus.configured')
                    : t('settings.cloudStatus.notConfigured')}
                </span>
                {provider.configured && provider.detail && <small>{provider.detail}</small>}
              </div>
            ))}
        </div>
      </div>

      <div className="settings-section settings-tab-cloud">
        <h2>{t('settings.s3.title')}</h2>
        <p className="field-hint">
          {t('settings.s3.helpBefore')}
          <code>s3://bucket/prefix</code>
          {t('settings.s3.helpMid')}
          <code>AWS_ACCESS_KEY_ID</code>/<code>AWS_SECRET_ACCESS_KEY</code>
          {t('settings.s3.helpAfter')}
        </p>

        <div className="setting-item">
          <label>{t('settings.s3.provider')}</label>
          <select
            value={normalizeS3Provider(settings.cloud.s3.provider)}
            onChange={(e) => handleS3ProviderChange(e.target.value as S3ProviderId)}
          >
            <option value="aws">{t('settings.s3.providerAws')}</option>
            <option value="backblaze">{t('settings.s3.providerBackblaze')}</option>
            <option value="r2">{t('settings.s3.providerR2')}</option>
            <option value="wasabi">{t('settings.s3.providerWasabi')}</option>
            <option value="digitalocean">{t('settings.s3.providerDigitalOcean')}</option>
            <option value="custom">{t('settings.s3.providerCustom')}</option>
          </select>
          <p className="field-hint">{t('settings.s3.providerHint')}</p>
        </div>
        <div className="setting-item">
          <label>{t('settings.s3.region')}</label>
          <input
            type="text"
            value={settings.cloud.s3.region}
            onChange={(e) => handleS3Change('region', e.target.value)}
            placeholder={t('settings.s3.regionPlaceholder')}
          />
        </div>
        <div className="setting-item">
          <label>{t('settings.s3.endpoint')}</label>
          <input
            type="text"
            value={settings.cloud.s3.endpoint}
            onChange={(e) => handleS3Change('endpoint', e.target.value)}
            placeholder={t('settings.s3.endpointPlaceholder')}
          />
        </div>
        <div className="setting-item">
          <label>{t('settings.s3.bucket')}</label>
          <input
            type="text"
            value={settings.cloud.s3.bucket}
            onChange={(e) => handleS3Change('bucket', e.target.value)}
            placeholder={t('settings.s3.bucketPlaceholder')}
          />
        </div>
        <div className="setting-item">
          <label>{t('settings.s3.prefix')}</label>
          <input
            type="text"
            value={settings.cloud.s3.prefix}
            onChange={(e) => handleS3Change('prefix', e.target.value)}
            placeholder={t('settings.s3.prefixPlaceholder')}
          />
        </div>
        <div className="setting-item">
          <label>{t('settings.s3.accessKey')}</label>
          <PassphraseInput
            value={settings.cloud.s3.accessKeyId}
            onChange={(v) => handleS3Change('accessKeyId', v)}
            ariaLabel={t('settings.s3.accessKeyAria')}
          />
        </div>
        <div className="setting-item">
          <label>{t('settings.s3.secretKey')}</label>
          <PassphraseInput
            value={settings.cloud.s3.secretAccessKey}
            onChange={(v) => handleS3Change('secretAccessKey', v)}
            ariaLabel={t('settings.s3.secretKeyAria')}
          />
        </div>
        <div className="setting-item">
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={settings.cloud.s3.forcePathStyle}
              onChange={(e) => handleS3Change('forcePathStyle', e.target.checked)}
            />
            {t('settings.s3.forcePathStyle')}
          </label>
        </div>

        <div className="setting-item">
          <label>{t('settings.s3.objectLock')}</label>
          <select
            value={settings.cloud.s3.objectLockMode}
            onChange={(e) => handleS3Change('objectLockMode', e.target.value)}
          >
            <option value="">{t('settings.s3.objectLockOff')}</option>
            <option value="GOVERNANCE">{t('settings.s3.objectLockGovernance')}</option>
            <option value="COMPLIANCE">{t('settings.s3.objectLockCompliance')}</option>
          </select>
        </div>
        {settings.cloud.s3.objectLockMode && (
          <div className="setting-item">
            <label>{t('settings.s3.retention')}</label>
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
          {t('settings.s3.hintBefore')}
          <code>s3://</code>
          {t('settings.s3.hintMid')}
          <strong>{t('settings.s3.hintStrong')}</strong>
          {t('settings.s3.hintAfter')}
        </p>

        {s3Result && (
          s3Result.ok ? (
            <div className="success-message">
              <p>{t('settings.cloud.connectedKeys', { count: s3Result.count ?? 0 })}</p>
            </div>
          ) : (
            <div className="error-message">
              <p>{t('settings.common.connectionFailed', { error: s3Result.error ?? '' })}</p>
            </div>
          )
        )}

        <div className="setting-item">
          <button className="btn-secondary" onClick={() => void handleTestS3()} disabled={s3Checking}>
            {s3Checking
              ? t('settings.common.testing')
              : t('settings.common.testConnection')}
          </button>
        </div>
      </div>

      <div className="settings-section settings-tab-cloud">
        <h2>{t('settings.sftp.title')}</h2>
        <p className="field-hint">
          {t('settings.sftp.helpBefore')}
          <code>sftp://user@host/path</code>
          {t('settings.sftp.helpMid')}
          <code>SFTP_USER</code>/<code>SFTP_PASSWORD</code>/<code>SFTP_PRIVATE_KEY</code>
          {t('settings.sftp.helpAfter')}
        </p>

        <div className="setting-item">
          <label>{t('settings.common.host')}</label>
          <input
            type="text"
            value={settings.cloud.sftp.host}
            onChange={(e) => handleSftpChange('host', e.target.value)}
            placeholder={t('settings.common.hostPlaceholder')}
          />
        </div>
        <div className="setting-item">
          <label>{t('settings.common.port')}</label>
          <input
            type="number"
            value={settings.cloud.sftp.port}
            onChange={(e) => handleSftpChange('port', parseInt(e.target.value) || 22)}
          />
        </div>
        <div className="setting-item">
          <label>{t('settings.common.username')}</label>
          <input
            type="text"
            value={settings.cloud.sftp.username}
            onChange={(e) => handleSftpChange('username', e.target.value)}
            autoComplete="off"
          />
        </div>
        <div className="setting-item">
          <label>{t('settings.common.password')}</label>
          <PassphraseInput
            value={settings.cloud.sftp.password}
            onChange={(v) => handleSftpChange('password', v)}
            ariaLabel={t('settings.sftp.passwordAria')}
          />
        </div>
        <div className="setting-item">
          <label>{t('settings.sftp.privateKey')}</label>
          <input
            type="text"
            value={settings.cloud.sftp.privateKey}
            onChange={(e) => handleSftpChange('privateKey', e.target.value)}
            placeholder={t('settings.sftp.privateKeyPlaceholder')}
          />
        </div>
        <div className="setting-item">
          <label>{t('settings.common.remotePath')}</label>
          <input
            type="text"
            value={settings.cloud.sftp.remotePath}
            onChange={(e) => handleSftpChange('remotePath', e.target.value)}
            placeholder={t('settings.common.remotePathPlaceholder')}
          />
        </div>

        {sftpResult && (
          sftpResult.ok ? (
            <div className="success-message">
              <p>{t('settings.cloud.connectedFiles', { count: sftpResult.count ?? 0 })}</p>
            </div>
          ) : (
            <div className="error-message">
              <p>{t('settings.common.connectionFailed', { error: sftpResult.error ?? '' })}</p>
            </div>
          )
        )}

        <div className="setting-item">
          <button className="btn-secondary" onClick={() => void handleTestSftp()} disabled={sftpChecking}>
            {sftpChecking
              ? t('settings.common.testing')
              : t('settings.common.testConnection')}
          </button>
        </div>
      </div>

      <div className="settings-section settings-tab-cloud">
        <h2>{t('settings.ftp.title')}</h2>
        <p className="field-hint">
          {t('settings.ftp.helpBefore')}
          <code>ftp://user@host/path</code>
          {t('settings.ftp.helpMid1')}
          <code>FTP_USER</code>/<code>FTP_PASSWORD</code>
          {t('settings.ftp.helpMid2')}
          <strong>{t('settings.ftp.helpStrong')}</strong>
          {t('settings.ftp.helpMid3')}
          <code>ftps://</code>
          {t('settings.ftp.helpAfter')}
        </p>

        <div className="setting-item">
          <label>{t('settings.common.host')}</label>
          <input
            type="text"
            value={settings.cloud.ftp.host}
            onChange={(e) => handleFtpChange('host', e.target.value)}
            placeholder={t('settings.common.hostPlaceholder')}
          />
        </div>
        <div className="setting-item">
          <label>{t('settings.common.port')}</label>
          <input
            type="number"
            value={settings.cloud.ftp.port}
            onChange={(e) => handleFtpChange('port', parseInt(e.target.value) || 21)}
          />
        </div>
        <div className="setting-item">
          <label>{t('settings.common.username')}</label>
          <input
            type="text"
            value={settings.cloud.ftp.username}
            onChange={(e) => handleFtpChange('username', e.target.value)}
            autoComplete="off"
          />
        </div>
        <div className="setting-item">
          <label>{t('settings.common.password')}</label>
          <PassphraseInput
            value={settings.cloud.ftp.password}
            onChange={(v) => handleFtpChange('password', v)}
            ariaLabel={t('settings.ftp.passwordAria')}
          />
        </div>
        <div className="setting-item">
          <label>{t('settings.common.remotePath')}</label>
          <input
            type="text"
            value={settings.cloud.ftp.remotePath}
            onChange={(e) => handleFtpChange('remotePath', e.target.value)}
            placeholder={t('settings.common.remotePathPlaceholder')}
          />
        </div>
        <div className="setting-item">
          <label>{t('settings.ftp.security')}</label>
          <select
            value={settings.cloud.ftp.secure}
            onChange={(e) => handleFtpChange('secure', e.target.value)}
          >
            <option value="explicit">{t('settings.ftp.secureExplicit')}</option>
            <option value="implicit">{t('settings.ftp.secureImplicit')}</option>
            <option value="plain">{t('settings.ftp.securePlain')}</option>
          </select>
        </div>

        {ftpResult && (
          ftpResult.ok ? (
            <div className="success-message">
              <p>{t('settings.cloud.connectedFiles', { count: ftpResult.count ?? 0 })}</p>
            </div>
          ) : (
            <div className="error-message">
              <p>{t('settings.common.connectionFailed', { error: ftpResult.error ?? '' })}</p>
            </div>
          )
        )}

        <div className="setting-item">
          <button className="btn-secondary" onClick={() => void handleTestFtp()} disabled={ftpChecking}>
            {ftpChecking
              ? t('settings.common.testing')
              : t('settings.common.testConnection')}
          </button>
        </div>
      </div>
      
      <div className="settings-section settings-tab-cloud">
        <h2>{t('settings.webdav.title')}</h2>
        <p className="field-hint">
          {t('settings.webdav.helpBefore')}
          <code>webdavs://user@host/path</code>
          {t('settings.webdav.helpMid')}
          <code>WEBDAV_USER</code>/<code>WEBDAV_PASSWORD</code>
          {t('settings.webdav.helpAfter')}
        </p>

        <div className="setting-item">
          <label>{t('settings.common.host')}</label>
          <input
            type="text"
            value={settings.cloud.webdav.host}
            onChange={(e) => handleWebdavChange('host', e.target.value)}
            placeholder={t('settings.common.hostPlaceholder')}
          />
        </div>
        <div className="setting-item">
          <label>{t('settings.common.port')}</label>
          <input
            type="number"
            value={settings.cloud.webdav.port}
            onChange={(e) => handleWebdavChange('port', parseInt(e.target.value) || 443)}
          />
        </div>
        <div className="setting-item">
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={settings.cloud.webdav.secure}
              onChange={(e) => {
                const secure = e.target.checked;
                handleWebdavChange('secure', secure);
                if (settings.cloud.webdav.port === 443 || settings.cloud.webdav.port === 80) {
                  handleWebdavChange('port', secure ? 443 : 80);
                }
              }}
            />
            {t('settings.webdav.secure')}
          </label>
        </div>
        <div className="setting-item">
          <label>{t('settings.common.username')}</label>
          <input
            type="text"
            value={settings.cloud.webdav.username}
            onChange={(e) => handleWebdavChange('username', e.target.value)}
            autoComplete="off"
          />
        </div>
        <div className="setting-item">
          <label>{t('settings.common.password')}</label>
          <PassphraseInput
            value={settings.cloud.webdav.password}
            onChange={(v) => handleWebdavChange('password', v)}
            ariaLabel={t('settings.webdav.passwordAria')}
          />
        </div>
        <div className="setting-item">
          <label>{t('settings.common.remotePath')}</label>
          <input
            type="text"
            value={settings.cloud.webdav.remotePath}
            onChange={(e) => handleWebdavChange('remotePath', e.target.value)}
            placeholder={t('settings.webdav.remotePathPlaceholder')}
          />
        </div>

        {webdavResult && (
          webdavResult.ok ? (
            <div className="success-message">
              <p>{t('settings.cloud.connectedFiles', { count: webdavResult.count ?? 0 })}</p>
            </div>
          ) : (
            <div className="error-message">
              <p>{t('settings.common.connectionFailed', { error: webdavResult.error ?? '' })}</p>
            </div>
          )
        )}

        <div className="setting-item">
          <button className="btn-secondary" onClick={() => void handleTestWebdav()} disabled={webdavChecking}>
            {webdavChecking
              ? t('settings.common.testing')
              : t('settings.common.testConnection')}
          </button>
        </div>
      </div>

      <div className="settings-section settings-tab-cloud">
        <h2>{t('settings.onedrive.title')}</h2>
        <p className="field-hint">{t('settings.onedrive.help')}</p>
        <div className="setting-item">
          <label>{t('settings.onedrive.clientId')}</label>
          <input
            type="text"
            value={settings.cloud.onedrive.clientId}
            onChange={(e) => handleOneDriveChange('clientId', e.target.value)}
            placeholder="00000000-0000-0000-0000-000000000000"
          />
        </div>
        <div className="setting-item">
          <label>{t('settings.onedrive.tenant')}</label>
          <input
            type="text"
            value={settings.cloud.onedrive.tenant}
            onChange={(e) => handleOneDriveChange('tenant', e.target.value)}
            placeholder="common"
          />
        </div>
        <div className="setting-item">
          <label>{t('settings.common.remotePath')}</label>
          <input
            type="text"
            value={settings.cloud.onedrive.remotePath}
            onChange={(e) => handleOneDriveChange('remotePath', e.target.value)}
            placeholder="OPBS"
          />
        </div>
        <p className="field-hint">
          {settings.cloud.onedrive.refreshToken
            ? t('settings.cloud.account', { account: settings.cloud.onedrive.account || 'OneDrive' })
            : t('settings.cloud.notSignedIn')}
          {' '}
          {t('settings.cloud.openBrowser')}
        </p>
        {oneDriveResult && (
          oneDriveResult.ok ? (
            <div className="success-message">{t('settings.cloud.connectedOk')}</div>
          ) : (
            <div className="error-message">{t('settings.common.connectionFailed', { error: oneDriveResult.error ?? '' })}</div>
          )
        )}
        <div className="setting-item">
          <button className="btn-primary" onClick={() => void handleSignInOneDrive()} disabled={oneDriveChecking}>
            {t('settings.onedrive.signIn')}
          </button>{' '}
          {settings.cloud.onedrive.refreshToken && (
            <button className="btn-secondary" onClick={() => void handleSignOutOneDrive()} disabled={oneDriveChecking}>
              {t('settings.onedrive.signOut')}
            </button>
          )}{' '}
          <button className="btn-secondary" onClick={() => void handleVerifyOneDrive()} disabled={oneDriveChecking}>
            {t('settings.common.testConnection')}
          </button>
        </div>
      </div>

      <div className="settings-section settings-tab-cloud">
        <h2>{t('settings.gdrive.title')}</h2>
        <p className="field-hint">{t('settings.gdrive.help')}</p>
        <div className="setting-item">
          <label>{t('settings.gdrive.clientId')}</label>
          <input
            type="text"
            value={settings.cloud.gdrive.clientId}
            onChange={(e) => handleGDriveChange('clientId', e.target.value)}
            placeholder="...apps.googleusercontent.com"
          />
        </div>
        <div className="setting-item">
          <label>{t('settings.gdrive.clientSecret')}</label>
          <PassphraseInput
            value={settings.cloud.gdrive.clientSecret}
            onChange={(v) => handleGDriveChange('clientSecret', v)}
            ariaLabel={t('settings.gdrive.clientSecret')}
          />
        </div>
        <div className="setting-item">
          <label>{t('settings.common.remotePath')}</label>
          <input
            type="text"
            value={settings.cloud.gdrive.remotePath}
            onChange={(e) => handleGDriveChange('remotePath', e.target.value)}
            placeholder="OPBS"
          />
        </div>
        <p className="field-hint">
          {settings.cloud.gdrive.refreshToken
            ? t('settings.cloud.account', { account: settings.cloud.gdrive.account || 'Google Drive' })
            : t('settings.cloud.notSignedIn')}
          {' '}
          {t('settings.cloud.openBrowser')}
        </p>
        {gDriveResult && (
          gDriveResult.ok ? (
            <div className="success-message">{t('settings.cloud.connectedOk')}</div>
          ) : (
            <div className="error-message">{t('settings.common.connectionFailed', { error: gDriveResult.error ?? '' })}</div>
          )
        )}
        <div className="setting-item">
          <button className="btn-primary" onClick={() => void handleSignInGDrive()} disabled={gDriveChecking}>
            {t('settings.gdrive.signIn')}
          </button>{' '}
          {settings.cloud.gdrive.refreshToken && (
            <button className="btn-secondary" onClick={() => void handleSignOutGDrive()} disabled={gDriveChecking}>
              {t('settings.gdrive.signOut')}
            </button>
          )}{' '}
          <button className="btn-secondary" onClick={() => void handleVerifyGDrive()} disabled={gDriveChecking}>
            {t('settings.common.testConnection')}
          </button>
        </div>
      </div>

      <div className="settings-section settings-tab-notifications">
        <h2>{t('settings.notifications.title')}</h2>
        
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
            {t('settings.notifications.enable')}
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
                {t('settings.notifications.failure')}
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
                {t('settings.notifications.success')}
              </label>
            </div>
            <div className="setting-item">
              <label>{t('settings.notifications.webhook')}</label>
              <input
                type="text"
                value={settings.notifications.webhookUrl}
                onChange={(e) =>
                  handleChange('notifications', {
                    ...settings.notifications,
                    webhookUrl: e.target.value
                  })
                }
                placeholder={t('settings.notifications.webhookPlaceholder')}
              />
            </div>

            <div className="setting-item">
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={settings.notifications.email.enabled}
                  onChange={(e) =>
                    handleChange('notifications', {
                      ...settings.notifications,
                      email: { ...settings.notifications.email, enabled: e.target.checked }
                    })
                  }
                />
                {t('settings.notifications.email.enable')}
              </label>
              <p className="field-hint">{t('settings.notifications.email.help')}</p>
            </div>

            {settings.notifications.email.enabled && (
              <>
                <div className="setting-item">
                  <label>{t('settings.notifications.email.host')}</label>
                  <input
                    type="text"
                    value={settings.notifications.email.smtpHost}
                    onChange={(e) =>
                      handleChange('notifications', {
                        ...settings.notifications,
                        email: { ...settings.notifications.email, smtpHost: e.target.value }
                      })
                    }
                    placeholder="smtp.example.com"
                  />
                </div>
                <div className="setting-item">
                  <label>{t('settings.notifications.email.port')}</label>
                  <input
                    type="number"
                    min={1}
                    max={65535}
                    value={settings.notifications.email.smtpPort}
                    onChange={(e) =>
                      handleChange('notifications', {
                        ...settings.notifications,
                        email: {
                          ...settings.notifications.email,
                          smtpPort: Number(e.target.value) || 0
                        }
                      })
                    }
                  />
                  <label className="checkbox-label">
                    <input
                      type="checkbox"
                      checked={settings.notifications.email.secure}
                      onChange={(e) =>
                        handleChange('notifications', {
                          ...settings.notifications,
                          email: { ...settings.notifications.email, secure: e.target.checked }
                        })
                      }
                    />
                    {t('settings.notifications.email.secure')}
                  </label>
                  <p className="field-hint">{t('settings.notifications.email.secureHint')}</p>
                </div>
                <div className="setting-item">
                  <label>{t('settings.notifications.email.username')}</label>
                  <input
                    type="text"
                    value={settings.notifications.email.username}
                    onChange={(e) =>
                      handleChange('notifications', {
                        ...settings.notifications,
                        email: { ...settings.notifications.email, username: e.target.value }
                      })
                    }
                    autoComplete="off"
                  />
                </div>
                <div className="setting-item">
                  <label>{t('settings.notifications.email.password')}</label>
                  <input
                    type="password"
                    value={settings.notifications.email.password}
                    onChange={(e) =>
                      handleChange('notifications', {
                        ...settings.notifications,
                        email: { ...settings.notifications.email, password: e.target.value }
                      })
                    }
                    autoComplete="new-password"
                  />
                </div>
                <div className="setting-item">
                  <label>{t('settings.notifications.email.from')}</label>
                  <input
                    type="text"
                    value={settings.notifications.email.from}
                    onChange={(e) =>
                      handleChange('notifications', {
                        ...settings.notifications,
                        email: { ...settings.notifications.email, from: e.target.value }
                      })
                    }
                    placeholder="opbs@example.com"
                  />
                </div>
                <div className="setting-item">
                  <label>{t('settings.notifications.email.to')}</label>
                  <input
                    type="text"
                    value={settings.notifications.email.to}
                    onChange={(e) =>
                      handleChange('notifications', {
                        ...settings.notifications,
                        email: { ...settings.notifications.email, to: e.target.value }
                      })
                    }
                    placeholder="you@example.com"
                  />
                </div>
                <div className="setting-item">
                  <button
                    className="btn-secondary"
                    onClick={() => void handleTestEmail()}
                    disabled={emailTesting}
                  >
                    {emailTesting
                      ? t('settings.common.testing')
                      : t('settings.notifications.email.test')}
                  </button>
                  {emailTestResult &&
                    (emailTestResult.ok ? (
                      <div className="success-message">
                        <p>{t('settings.notifications.email.testOk')}</p>
                      </div>
                    ) : (
                      <div className="error-message">
                        <p>
                          {t('settings.common.connectionFailed', {
                            error: emailTestResult.error ?? ''
                          })}
                        </p>
                      </div>
                    ))}
                </div>
              </>
            )}
</>
      )}
      </div>
      
      <div className="settings-section settings-tab-advanced">
        <h2>{t('settings.errorReporting.title')}</h2>
        <p className="field-hint">
          {t('settings.errorReporting.help')}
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
            {t('settings.errorReporting.enable')}
          </label>
        </div>
        <div className="setting-item">
          <label>{t('settings.errorReporting.endpoint')}</label>
          <input
            type="text"
            value={settings.errorReporting.endpoint}
            onChange={(e) =>
              handleChange('errorReporting', {
                ...settings.errorReporting,
                endpoint: e.target.value
              })
            }
            placeholder={t('settings.errorReporting.endpointPlaceholder')}
          />
          <p className="field-hint">
            {t('settings.errorReporting.hint')}
          </p>
        </div>
      </div>

      <div className="settings-section settings-tab-general">
        <h2>{t('settings.fileAssociations.title')}</h2>
        <p className="field-hint">
          {t('settings.fileAssociations.help')}
        </p>
        <div className="setting-item">
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={settings.fileAssociations}
              onChange={(e) => handleChange('fileAssociations', e.target.checked)}
            />
            {t('settings.fileAssociations.enable')}
          </label>
        </div>
      </div>

      <div className="settings-section settings-tab-general">
        <h2>{t('settings.startup.title')}</h2>
        <div className="setting-item">
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={!settings.adkPromptDisabled}
              onChange={(e) => handleChange('adkPromptDisabled', !e.target.checked)}
            />
            {t('settings.startup.adkPrompt')}
          </label>
          <p className="field-hint">
            {t('settings.startup.adkHelp')}
          </p>
        </div>
        <div className="setting-item">
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={settings.checkForUpdatesOnStartup}
              onChange={(e) => handleChange('checkForUpdatesOnStartup', e.target.checked)}
            />
            {t('settings.startup.checkUpdates')}
          </label>
          <p className="field-hint">
            {t('settings.startup.checkUpdatesHelp')}
          </p>
        </div>
      </div>

      <div className="settings-section settings-tab-advanced">
        <h2>{t('settings.doctor.title')}</h2>
        <p className="field-hint">{t('settings.doctor.help')}</p>
        <div className="setting-item">
          <button className="btn-secondary" onClick={() => void handleRunDoctor()} disabled={doctorRunning}>
            {doctorRunning ? t('settings.doctor.running') : t('settings.doctor.run')}
          </button>
          <button
            className="btn-secondary"
            style={{ marginLeft: 10 }}
            onClick={() => void window.electronAPI.openLogFolder()}
          >
            {t('settings.doctor.openLogs')}
          </button>
          {doctorReport && (
            <span style={{ marginLeft: 10 }}>
              <button
                className="btn-secondary"
                onClick={() => {
                  void navigator.clipboard?.writeText(JSON.stringify(doctorReport, null, 2));
                  setDoctorCopied(true);
                  setTimeout(() => setDoctorCopied(false), 2500);
                }}
              >
                {doctorCopied ? t('settings.doctor.copied') : t('settings.doctor.copy')}
              </button>
              <button
                className="btn-secondary"
                style={{ marginLeft: 8 }}
                onClick={() => void window.electronAPI.saveDoctorReport(doctorReport)}
              >
                {t('settings.doctor.save')}
              </button>
            </span>
          )}
        </div>
        {doctorReport && (
          <div className="doctor-report">
            {doctorReport.checks.map((check) => (
              <div key={check.id} className={`doctor-check ${check.status}`}>
                <span className="doctor-status">
                  {check.status === 'ok'
                    ? t('settings.doctor.ok')
                    : check.status === 'warn'
                      ? t('settings.doctor.warn')
                      : t('settings.doctor.fail')}
                </span>
                <strong>{check.label}</strong>
                <span>
                  {check.detail}
                  {check.id === 'cloudProfiles' && (
                    <button
                      type="button"
                      className="btn-secondary btn-small"
                      style={{ marginLeft: 10 }}
                      onClick={() => setSettingsTab('cloud')}
                    >
                      {t('settings.doctor.openCloud')}
                    </button>
                  )}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="settings-section settings-tab-advanced">
        <h2>{t('settings.settingsBackup.title')}</h2>
        <p className="field-hint">
          {t('settings.settingsBackup.help')}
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
            {t('settings.settingsBackup.export')}
          </button>
          <span style={{ marginLeft: 12 }}>
            <button className="btn-secondary" onClick={() => void handleImport()}>
              {t('settings.settingsBackup.import')}
            </button>
          </span>
        </div>
      </div>

      <div className="settings-actions">
        {hasChanges && <span className="settings-unsaved">{t('settings.unsaved')}</span>}
        <button
          className="btn-primary"
          disabled={!hasChanges}
          onClick={handleSave}
        >
          {t('settings.save')}
        </button>
      </div>
    </div>
  );
}

export default Settings;
