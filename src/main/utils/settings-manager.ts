import fs from 'fs';
import path from 'path';
import { app } from 'electron';
import { SftpProfileSettings } from './sftp';
import { FtpProfileSettings } from './ftp';
import { WebDavProfileSettings } from './webdav';
import { OneDriveProfileSettings } from './onedrive';
import { GDriveProfileSettings } from './gdrive';
import { ErrorReportingConfig } from './error-reporter';
import { encryptSecret, decryptSecret, isSecretEncrypted } from './secret-store';
import { logger } from './logger';
import { isPortableBuild } from './portable-runtime';
import { JobPriority, normalizeJobPriority } from './process-priority';
import type { SnapshotHooksSpec } from '../imaging/snapshot-hooks';
import type { SnapshotAdapterSpec } from '../imaging/snapshot-adapters';
import type { DatabaseScanMode } from '../backup/database-footprints';

export interface AppSettings {
  defaultCompression: number;
  defaultVerification: boolean;
  backupLocation: string;
  logLevel: 'debug' | 'info' | 'warn' | 'error';
  autoCleanup: boolean;
  retentionDays: number;
  keepFull: number;
  keepDeltasPerFull: number;
  /**
   * Chain compaction after backups: once the just-backed-up chain holds at
   * least N deltas (chain members beyond the root), flatten it into a single
   * image after the backup and before retention (sources removed). 0 = off.
   */
  compactAfterDeltas: number;
  notifications: NotificationSettings;
  scheduledVerification: ScheduledVerification;
  /** Restore drills: periodically restore the newest image in a directory to a
   *  scratch disk and validate the filesystems so "restores work" is proven,
   *  not assumed. */
  scheduledDrill: ScheduledRestoreDrill;
  /** Migration drills: periodically build a `migrate plan` dry run against the
   *  newest image in a directory. Never writes anything. */
  scheduledMigrateDrill: ScheduledMigrateDrill;
  scheduledBackups: ScheduledBackup[];
  /** Reusable named backup configurations loaded into the backup wizard. */
  backupProfiles: BackupProfile[];
  /** Idle background scrub: proactively re-verify the newest images. */
  scrubWhileIdle: boolean;
  /** Scheduled self-healing scrub: read back + repair from `.opar` parity. */
  scheduledScrub: ScheduledScrub;
  /**
   * Opt-in image protection: a cheap sentinel audit (no content reads) plus a
   * scheduled full SHA-256 `repo verify`. Strictly read-only — never prunes,
   * unlocks, repairs or deletes anything.
   */
  imageProtection: ImageProtectionSettings;
  /** Anonymous crash/error reporting (opt-in). */
  errorReporting: ErrorReportingConfig;
  /** Register OPBS as the Windows handler/context menu for `.opbs` images. */
  fileAssociations: boolean;
  scrubIntervalHours: number;
  /** Cloud destination credentials (used for s3:// backup destinations). */
  cloud: CloudSettings;
  /** Last repository directory opened in the Repositories view. */
  lastRepoDir: string;
  /**
   * Off-box journal anchor target for the last repository (local dir,
   * s3://bucket/prefix or sftp://host/path). When set, successful repository
   * backups re-anchor automatically and Verify checks against it.
   */
  lastRepoAnchorTarget: string;
  /** Appearance: follow the OS (Windows) theme or force light/dark. */
  theme: 'system' | 'light' | 'dark';
  /** Main-window geometry restored at startup; null = default size/position. */
  windowState: WindowState | null;
  /** Suppress the startup "Windows ADK not found" prompt (the Media view
   *  still shows ADK status and offers the install there). */
  adkPromptDisabled: boolean;
  /** Run the silent update check when OPBS starts. Off = never contact
   *  GitHub on startup (no check, no background download, and no startup
   *  error toast when the network is blocked); the manual "Check for
   *  updates" button keeps working unchanged. */
  checkForUpdatesOnStartup: boolean;
  /** Renderer shell to show. Missing/unknown values backfill to the current
   *  Advanced experience so existing installs are unchanged. */
  interfaceMode: 'advanced' | 'standard';
  /** UI language. `'system'` follows the OS; English is the only shipped
   *  language today and is also the fallback for every other locale. */
  language: 'system' | 'en' | 'de' | 'es' | 'zh' | 'fr' | 'pt' | 'ja' | 'pl' | 'ga' | 'ru' | 'it';
  /** Opt-in CPU priority for disk backup/restore/clone/drill jobs. Applies to
   *  the elevated helper (and its worker threads); default is normal. */
  jobPriority: JobPriority;
}

/** Persisted main-window geometry; sanitized by utils/window-state.ts. */
export interface WindowState {
  x: number;
  y: number;
  width: number;
  height: number;
  maximized: boolean;
}

export interface CloudSettings {
  s3: S3ProfileSettings;
  sftp: SftpProfileSettings;
  ftp: FtpProfileSettings;
  webdav: WebDavProfileSettings;
  onedrive: OneDriveProfileSettings;
  gdrive: GDriveProfileSettings;
}

export interface S3ProfileSettings {
  /** S3-compatible provider preset (aws/backblaze/r2/wasabi/digitalocean/custom). */
  provider: string;
  region: string;
  endpoint: string;
  bucket: string;
  prefix: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle: boolean;
  /**
   * Object Lock retention mode applied to uploaded objects ('' = off).
   * Requires an Object-Lock-enabled bucket; GOVERNANCE can be bypassed by
   * accounts with s3:BypassGovernanceRetention, COMPLIANCE cannot.
   */
  objectLockMode: '' | 'GOVERNANCE' | 'COMPLIANCE';
  /** Retention window in days for uploaded objects (>= 1 when mode is set). */
  objectLockRetainDays: number;
}

export interface EmailNotificationSettings {
  enabled: boolean;
  smtpHost: string;
  smtpPort: number;
  /** Implicit TLS (usually port 465). When false, STARTTLS is used if offered. */
  secure: boolean;
  username: string;
  password: string;
  from: string;
  to: string;
}

export interface NotificationSettings {
  enabled: boolean;
  webhookUrl: string;
  notifyOnFailure: boolean;
  notifyOnSuccess: boolean;
  /** SMTP delivery of the same success/failure alerts. */
  email: EmailNotificationSettings;
}

export interface ScheduledVerification {
  enabled: boolean;
  cronExpression: string;
  scope: 'newest' | 'all';
  destinationPath: string;
  notifyOnFailure: boolean;
  /** Alert (webhook/toast) only after this many consecutive failures. */
  alertAfter?: number;
}

export interface ScheduledRestoreDrill {
  enabled: boolean;
  cronExpression: string;
  /** Directory scanned for the image to drill (the newest drillable one). */
  destinationPath: string;
  /** Scratch disk the image is restored onto (its data is destructively overwritten). */
  targetDiskIndex: number;
  notifyOnFailure: boolean;
  /** Verify every chain image before writing (default true). */
  verifyBeforeWrite?: boolean;
  /** Alert (webhook/toast) only after this many consecutive failures. */
  alertAfter?: number;
  /** Passphrase for encrypted images in the drill directory (encrypted at rest). */
  passphrase?: string;
}

export interface ScheduledMigrateDrill {
  enabled: boolean;
  cronExpression: string;
  /** Directory scanned for the image to drill (the newest one). */
  destinationPath: string;
  /** Profile name the dry-run plan is built for (the target machine's user). */
  profile: string;
  notifyOnFailure: boolean;
  /** Alert (webhook/toast) only after this many consecutive failures. */
  alertAfter?: number;
  /** Passphrase for encrypted images in the drill directory (encrypted at rest). */
  passphrase?: string;
}

export interface ScheduledScrub {
  enabled: boolean;
  cronExpression: string;
  destinationPath: string;
  scope: 'newest' | 'all';
  /** Rebuild corrupted blocks from `.opar` parity when available. */
  repair: boolean;
  notifyOnFailure: boolean;
  /** Alert (webhook/toast) only after this many consecutive failing scrubs. */
  alertAfter?: number;
}

export interface ImageProtectionSettings {
  /** Opt-in: existing installs stay unprotected until the user enables it. */
  enabled: boolean;
  /** OPBS repository directory to audit (not a plain backup folder). */
  repoDir: string;
  /** Minutes between cheap sentinel audits (journal + file metadata only). */
  sentinelIntervalMinutes: number;
  /** Cron for the full `repo verify` (reads and hashes every image volume). */
  verifyCronExpression: string;
  /** Alert through the existing notification settings when a check fails. */
  notifyOnFailure: boolean;
  /** Only needed for passphrase-keyed repositories; keyfiles need no secret. */
  passphrase?: string;
}

export interface ScheduledBackup {
  id: string;
  name: string;
  cronExpression: string;
  sourceDiskIndex: number;
  sourcePartitions: number[];
  destinationPath: string;
  compressionLevel: number;
  compressionType?: 'deflate' | 'zstd';
  compressionThreads?: number;
  /** Overlapping source-read lanes (1/unset = one read at a time). */
  readLanes?: number;
  verificationEnabled: boolean;
  incremental: boolean;
  /** Read only NTFS-journal-changed blocks for incrementals (USN tracking). */
  useUsnJournal?: boolean;
  /** Fraction (0..1) of a partition that USN may report as changed before the
   *  run full-scans it instead (from a 0-100% UI/CLI value). */
  usnFullScanThreshold?: number;
  /** Only capture allocated clusters; skip free space (NTFS/FAT32/exFAT). */
  usedBlocksOnly?: boolean;
  /** Capture live when Windows cannot freeze a volume (no point in time). */
  allowInconsistentCapture?: boolean;
  /** VSS snapshot consistency: 'application' (default) or crash-consistent fast path. */
  vssConsistency?: 'application' | 'crash';
  passphrase?: string;
  enabled: boolean;
  lastRun?: string;
  nextRun?: string;
  /** Number of automatic retries after a failed run before alerting (default 2). */
  maxRetries?: number;
  /** Base delay between retries in minutes; doubles each attempt (default 5). */
  retryDelayMinutes?: number;
  /** Per-schedule retention toggle; overrides the global auto-cleanup setting. */
  retentionApplied?: boolean;
  /** Number of most recent full chains kept when this schedule prunes. */
  retentionKeepFull?: number;
  /** Max trailing deltas kept per retained chain for this schedule. */
  retentionKeepDeltasPerFull?: number;
  /** Never delete images newer than this many days for this schedule. */
  retentionDays?: number;
  /** Local-only app-aware capture fields (see docs/app-aware-backup.md). */
  snapshotHooks?: SnapshotHooksSpec;
  snapshotAdapter?: SnapshotAdapterSpec;
  databaseScan?: DatabaseScanMode;
  /** Whether this schedule has a registered Windows Task Scheduler entry
   *  for unattended execution (no UAC prompt). */
  unattended?: boolean;
}

export interface BackupProfile {
  id: string;
  name: string;
  sourceDiskIndex: number;
  sourcePartitions: number[];
  destinationPath: string;
  compressionLevel: number;
  compressionType?: 'deflate' | 'zstd';
  compressionThreads?: number;
  /** Overlapping source-read lanes (1/unset = one read at a time). */
  readLanes?: number;
  verificationEnabled: boolean;
  incremental: boolean;
  passphrase?: string;
  /** Only capture allocated clusters (NTFS/FAT32/exFAT); skip free space. */
  usedBlocksOnly?: boolean;
  /** Capture live when Windows cannot freeze a volume (no point in time). */
  allowInconsistentCapture?: boolean;
  /** VSS snapshot consistency: 'application' (default) or crash-consistent fast path. */
  vssConsistency?: 'application' | 'crash';
  /** Read only NTFS-journal-changed blocks for incrementals (USN tracking). */
  useUsnJournal?: boolean;
  /** Fraction (0..1) of a partition that USN may report as changed before the
   *  run full-scans it instead (from a 0-100% UI/CLI value). */
  usnFullScanThreshold?: number;
  /** Immutable repository destination (images journaled + write-protected). */
  repoDir?: string;
  repoLockDays?: number;
  /** Local-only app-aware capture fields (see docs/app-aware-backup.md). */
  snapshotHooks?: SnapshotHooksSpec;
  snapshotAdapter?: SnapshotAdapterSpec;
  databaseScan?: DatabaseScanMode;
}

/** Only the opt-in value is accepted; everything else means Advanced. */
export function normalizeInterfaceMode(value: unknown): AppSettings['interfaceMode'] {
  return value === 'standard' ? 'standard' : 'advanced';
}

/** Supported UI languages; anything else (missing/malformed) follows the OS. */
export function normalizeLanguage(value: unknown): AppSettings['language'] {
  return value === 'en' ||
    value === 'de' ||
    value === 'es' ||
    value === 'zh' ||
    value === 'fr' ||
    value === 'pt' ||
    value === 'ja' ||
    value === 'pl' ||
    value === 'ga' ||
    value === 'ru' ||
    value === 'it'
    ? value
    : 'system';
}

const DEFAULT_SETTINGS: AppSettings = {
  theme: 'dark',
  windowState: null,
  adkPromptDisabled: false,
  checkForUpdatesOnStartup: true,
  // First run starts in Standard. Files that already exist are normalized to
  // Advanced below, so upgrading installs keep the interface they know.
  interfaceMode: 'standard',
  language: 'system',
  jobPriority: 'normal',
  defaultCompression: 3,
  defaultVerification: true,
  backupLocation: '',
  lastRepoDir: '',
  lastRepoAnchorTarget: '',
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
  scheduledBackups: [],
  backupProfiles: [],
  errorReporting: {
    enabled: false,
    endpoint: ''
  },
  fileAssociations: true,
  scrubWhileIdle: false,
  scrubIntervalHours: 24,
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
  }
};

/**
 * Effective defaults for this run. Portable Windows copies default the startup
 * update check to off: they must not silently contact GitHub or (in older
 * builds) download and install the NSIS installer (issue #35). The manual
 * "Check for updates" action still works and only links to the release page.
 */
function defaultSettings(): AppSettings {
  return {
    ...DEFAULT_SETTINGS,
    checkForUpdatesOnStartup: DEFAULT_SETTINGS.checkForUpdatesOnStartup && !isPortableBuild()
  };
}

/**
 * Every secret-bearing field of the settings object. Secrets live as `enc:v1:`
 * blobs on disk and as plaintext in memory — this walks them in either
 * direction (encrypt before writing, decrypt after reading).
 */
function forEachSecret(settings: AppSettings, fn: (value: string) => string): void {
  for (const backup of settings.scheduledBackups) {
    if (backup.passphrase) backup.passphrase = fn(backup.passphrase);
  }
  if (settings.scheduledDrill.passphrase) {
    settings.scheduledDrill.passphrase = fn(settings.scheduledDrill.passphrase);
  }
  if (settings.scheduledMigrateDrill?.passphrase) {
    settings.scheduledMigrateDrill.passphrase = fn(settings.scheduledMigrateDrill.passphrase);
  }
  if (settings.imageProtection?.passphrase) {
    settings.imageProtection.passphrase = fn(settings.imageProtection.passphrase);
  }
  for (const profile of settings.backupProfiles) {
    if (profile.passphrase) profile.passphrase = fn(profile.passphrase);
  }
  const cloud = settings.cloud;
  if (cloud.s3.secretAccessKey) cloud.s3.secretAccessKey = fn(cloud.s3.secretAccessKey);
  if (cloud.sftp.password) cloud.sftp.password = fn(cloud.sftp.password);
  if (cloud.sftp.privateKey) cloud.sftp.privateKey = fn(cloud.sftp.privateKey);
  if (cloud.ftp.password) cloud.ftp.password = fn(cloud.ftp.password);
  if (cloud.webdav?.password) cloud.webdav.password = fn(cloud.webdav.password);
  if (cloud.onedrive?.refreshToken) cloud.onedrive.refreshToken = fn(cloud.onedrive.refreshToken);
  if (cloud.gdrive?.refreshToken) cloud.gdrive.refreshToken = fn(cloud.gdrive.refreshToken);
  if (cloud.gdrive?.clientSecret) cloud.gdrive.clientSecret = fn(cloud.gdrive.clientSecret);
  if (settings.notifications?.email?.password) {
    settings.notifications.email.password = fn(settings.notifications.email.password);
  }
}

export class SettingsManager {
  private settingsFile: string;
  private settings: AppSettings;
  private secretsHydrated = false;

  constructor() {
    const configDir = app.getPath('userData');
    if (!fs.existsSync(configDir)) {
      fs.mkdirSync(configDir, { recursive: true });
    }

    this.settingsFile = path.join(configDir, 'settings.json');
    this.settings = this.load();
  }

  private load(): AppSettings {
    // No settings file means a genuinely fresh install. The fallbacks below
    // are for files that already existed, which must keep the Advanced view.
    if (!fs.existsSync(this.settingsFile)) {
      return { ...defaultSettings() };
    }

    try {
      const data = fs.readFileSync(this.settingsFile, 'utf-8');
      const parsed = JSON.parse(data);
      return {
        ...defaultSettings(),
        ...parsed,
        cloud: {
          ...DEFAULT_SETTINGS.cloud,
          ...(parsed?.cloud || {}),
          s3: { ...DEFAULT_SETTINGS.cloud.s3, ...(parsed?.cloud?.s3 || {}) },
          sftp: { ...DEFAULT_SETTINGS.cloud.sftp, ...(parsed?.cloud?.sftp || {}) },
          ftp: { ...DEFAULT_SETTINGS.cloud.ftp, ...(parsed?.cloud?.ftp || {}) },
          webdav: { ...DEFAULT_SETTINGS.cloud.webdav, ...(parsed?.cloud?.webdav || {}) },
          onedrive: { ...DEFAULT_SETTINGS.cloud.onedrive, ...(parsed?.cloud?.onedrive || {}) },
          gdrive: { ...DEFAULT_SETTINGS.cloud.gdrive, ...(parsed?.cloud?.gdrive || {}) }
        },
        imageProtection: { ...DEFAULT_SETTINGS.imageProtection, ...(parsed?.imageProtection || {}) },
        notifications: {
          ...DEFAULT_SETTINGS.notifications,
          ...(parsed?.notifications || {}),
          email: {
            ...DEFAULT_SETTINGS.notifications.email,
            ...(parsed?.notifications?.email || {})
          }
        },
        // Old files have no mode; malformed values must not produce an
        // unusable shell. Both cases deliberately land on Advanced.
        interfaceMode: normalizeInterfaceMode(parsed?.interfaceMode),
        language: normalizeLanguage(parsed?.language),
        jobPriority: normalizeJobPriority(parsed?.jobPriority)
      };
    } catch (error) {
      // Do NOT fall through to a silent default here. The next save() would
      // overwrite the damaged file and the settings — schedules, cloud
      // credentials, every stored passphrase — would be gone with no warning
      // and no way back. Keep the evidence and say so. (Field report
      // 2026-11-04: a crash during save can produce exactly this file.)
      let preserved: string | null;
      try {
        const stamp = new Date().toISOString().replace(/[:.]/g, '-');
        preserved = `${this.settingsFile}.corrupt-${stamp}`;
        fs.renameSync(this.settingsFile, preserved);
      } catch {
        preserved = null;
      }
      const message =
        `Settings could not be read and were NOT overwritten. Your schedules and stored credentials ` +
        `are not loaded, but they are not lost either.` +
        (preserved ? ` The damaged file was kept as ${preserved}.` : '') +
        ` Fix or delete that file, then restart. (${error instanceof Error ? error.message : error})`;
      logger.error(message);
      console.error(message);

      // A damaged file almost certainly belongs to an existing install. Do not
      // surprise that user with a different shell while their settings are
      // preserved for repair.
      return { ...defaultSettings(), interfaceMode: 'advanced' };
    }
  }

  /**
   * Decrypt secret fields in memory. Runs lazily because this module is
   * constructed at load time while `safeStorage` only works after the app is
   * ready — the first post-ready read hydrates, then the flag short-circuits.
   * A file written before 0.6.79 still holds plaintext secrets: hydrating
   * detects them and rewrites the file once (encrypted).
   */
  private hydrateSecrets(): void {
    if (this.secretsHydrated || !app.isReady?.()) return;
    let hadPlaintext = false;
    forEachSecret(this.settings, (value) => {
      if (!isSecretEncrypted(value)) hadPlaintext = true;
      return decryptSecret(value);
    });
    this.secretsHydrated = true;
    if (hadPlaintext) this.save();
  }

  save(): void {
    this.hydrateSecrets();
    try {
      // In-memory settings stay plaintext for every consumer (scheduler,
      // wizard, IPC); only the serialized copy carries `enc:v1:` blobs.
      const forDisk = JSON.parse(JSON.stringify(this.settings)) as AppSettings;
      forEachSecret(forDisk, encryptSecret);
      // Write-then-rename, not a plain write: a crash mid-write used to leave
      // a truncated file, which the next load treated as corrupt and the one
      // after that overwrote with defaults. Atomic replacement means the file
      // is either the old settings or the new ones, never half of either.
      // (Field report 2026-11-04; the pattern is the one fleet/policy.ts uses.)
      const tmp = `${this.settingsFile}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(forDisk, null, 2), 'utf-8');
      fs.renameSync(tmp, this.settingsFile);
    } catch (error) {
      logger.error(`Failed to save settings: ${error instanceof Error ? error.message : error}`);
      console.error('Failed to save settings:', error);
    }
  }

  getSettings(): AppSettings {
    this.hydrateSecrets();
    return { ...this.settings };
  }

  updateSettings(updates: Partial<AppSettings>): AppSettings {
    // IPC callers can send arbitrary JSON, so normalize even a partial update
    // before it reaches the renderer shell.
    this.settings = {
      ...this.settings,
      ...updates,
      imageProtection: {
        ...this.settings.imageProtection,
        ...(updates.imageProtection || {})
      },
      notifications: {
        ...this.settings.notifications,
        ...(updates.notifications || {}),
        email: {
          ...this.settings.notifications.email,
          ...(updates.notifications?.email || {})
        }
      },
      interfaceMode:
        updates.interfaceMode === undefined
          ? this.settings.interfaceMode
          : normalizeInterfaceMode(updates.interfaceMode),
      language:
        updates.language === undefined
          ? this.settings.language
          : normalizeLanguage(updates.language),
      jobPriority:
        updates.jobPriority === undefined
          ? this.settings.jobPriority
          : normalizeJobPriority(updates.jobPriority)
    };
    this.save();
    return this.getSettings();
  }

  addScheduledBackup(config: Omit<ScheduledBackup, 'id' | 'enabled' | 'lastRun' | 'nextRun'>): ScheduledBackup {
    const newBackup: ScheduledBackup = {
      ...config,
      id: Date.now().toString(),
      enabled: true,
      lastRun: undefined,
      nextRun: undefined
    };
    
    this.settings.scheduledBackups.push(newBackup);
    this.save();
    return newBackup;
  }

  updateScheduledBackup(id: string, updates: Partial<ScheduledBackup>): ScheduledBackup | null {
    const index = this.settings.scheduledBackups.findIndex(b => b.id === id);
    if (index === -1) {
      return null;
    }
    
    this.settings.scheduledBackups[index] = {
      ...this.settings.scheduledBackups[index],
      ...updates,
      id
    };
    this.save();
    return this.settings.scheduledBackups[index];
  }

  deleteScheduledBackup(id: string): boolean {
    const index = this.settings.scheduledBackups.findIndex(b => b.id === id);
    if (index === -1) {
      return false;
    }
    
    this.settings.scheduledBackups.splice(index, 1);
    this.save();
    return true;
  }

  addBackupProfile(config: Omit<BackupProfile, 'id'>): BackupProfile | null {
    if (!config.name?.trim()) {
      return null;
    }
    const profile: BackupProfile = {
      ...config,
      name: config.name.trim(),
      id: Date.now().toString()
    };
    this.settings.backupProfiles.push(profile);
    this.save();
    return profile;
  }

  updateBackupProfile(id: string, updates: Partial<BackupProfile>): BackupProfile | null {
    const index = this.settings.backupProfiles.findIndex((p) => p.id === id);
    if (index === -1) {
      return null;
    }
    this.settings.backupProfiles[index] = {
      ...this.settings.backupProfiles[index],
      ...updates,
      id
    };
    this.save();
    return this.settings.backupProfiles[index];
  }

  deleteBackupProfile(id: string): boolean {
    const index = this.settings.backupProfiles.findIndex((p) => p.id === id);
    if (index === -1) {
      return false;
    }
    this.settings.backupProfiles.splice(index, 1);
    this.save();
    return true;
  }
}
