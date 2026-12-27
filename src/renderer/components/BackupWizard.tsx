import { isCloudDestination } from '../lib/cloud-destinations';
import { useState, useEffect, useRef } from 'react';
import { PassphraseInput } from './PassphraseInput';
import { confirmReady } from '../lib/passphrase';
import { backupFailureHint } from './backup-failure-hint';
import { AppAwareFields } from './AppAwareFields';
import {
  appAwareFieldsFromForm,
  appAwareFormFromConfig,
  defaultAppAwareForm,
  formatCaptureConsistency,
  type AppAwareForm,
  type AppAwarePayload,
  type BackupResultSummary
} from '../lib/app-aware';
import { useI18n } from '../lib/i18n/I18nProvider';
import type { MessageKey } from '../lib/i18n/catalog';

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

interface BitlockerVolume {
  letter: string;
  volumeType: string;
  locked: boolean;
  protectionOn: boolean;
  conversion: string;
  protectors: Array<{ type: string }>;
}

/** Recovery-password protectors are the only kind Phase 1 can store/unlock. */
function isRecoveryType(type: string): boolean {
  const normalized = type.toLowerCase().replace(/[\s_-]/g, '');
  return normalized === 'numericalpassword' || normalized === 'recoverypassword';
}

interface BackupConfig extends AppAwarePayload {
  sourceDiskIndex: number;
  sourcePartitions: number[];
  sourceVirtualDisk?: string;
  destinationPath: string;
  imageName?: string;
  compressionLevel: number;
  compressionType?: 'deflate' | 'zstd';
  compressionThreads?: number;
  /** Overlapping source-read lanes (1/unset = one read at a time). */
  readLanes?: number;
  verificationEnabled: boolean;
  usedBlocksOnly?: boolean;
  /** Capture live when Windows cannot freeze a volume (no point in time). */
  allowInconsistentCapture?: boolean;
  /** VSS snapshot consistency: 'application' (default) or crash-consistent fast path. */
  vssConsistency?: 'application' | 'crash';

  useUsnJournal?: boolean;
  usnFullScanThreshold?: number;
  baseImagePath?: string;
  passphrase?: string;
  resume?: boolean;
  repoDir?: string;
  repoLockDays?: number;
}

/** A saved backup profile (settings.backupProfiles entry / addBackupProfile
 *  result). Field shapes mirror the BackupProfile the settings manager stores;
 *  `resume` is round-tripped by the wizard on top of that. */
interface BackupProfile extends AppAwarePayload {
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
  /** Resume an interrupted backup of the same source/destination. */
  resume?: boolean;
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
}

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

interface BackupWizardProps {
  onComplete: () => void;
  initialDestination?: string;
  initialAllDisks?: boolean;
  activeProgress?: BackupProgress | null;
  backupRunning?: boolean;
  /** Open the just-created image in the file browser (BrowseView). */
  onViewImage?: (imagePath: string) => void;
}

type WizardStep = 'select_source' | 'select_destination' | 'options' | 'progress' | 'complete';

function formatDuration(seconds: number): string {
  if (seconds < 60) return `${Math.round(seconds)}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${Math.round(seconds % 60)}s`;
  const h = Math.floor(seconds / 3600);
  const m = Math.round((seconds % 3600) / 60);
  return `${h}h ${m}m`;
}

function formatSpeed(bytesPerSec: number): string {
  if (bytesPerSec >= 1073741824) return `${(bytesPerSec / 1073741824).toFixed(1)} GB/s`;
  if (bytesPerSec >= 1048576) return `${(bytesPerSec / 1048576).toFixed(1)} MB/s`;
  if (bytesPerSec >= 1024) return `${(bytesPerSec / 1024).toFixed(0)} KB/s`;
  return `${Math.round(bytesPerSec)} B/s`;
}

function phaseLabel(phase: string | undefined, t: (key: MessageKey) => string): string {
  switch (phase) {
    case 'snapshotting':
      return t('backup.phase.snapshotting');
    case 'backing_up':
      return t('backup.phase.backingUp');
    case 'verifying':
      return t('backup.phase.verifying');
    case 'finalizing':
      // The sub-line (currentPartition) carries the detail: "Writing image
      // index…" during the job tail, "Building parity recovery data…" after.
      return t('backup.phase.finalizing');
    case 'completed':
      return t('backup.phase.completed');
    case 'error':
      return t('backup.phase.error');
    default:
      return t('backup.phase.preparing');
  }
}

/** Parse a 0-100% USN threshold field into the 0..1 fraction (undefined = invalid/blank). */
function parseUsnPct(raw: string): number | undefined {
  const n = parseInt(raw, 10);
  return Number.isFinite(n) && n >= 0 && n <= 100 ? n / 100 : undefined;
}

function BackupWizard({ onComplete, initialDestination, initialAllDisks, activeProgress, backupRunning, onViewImage }: BackupWizardProps) {
  const { t } = useI18n();
  const isLinux = window.electronAPI.platform === 'linux';
  const pathSep = window.electronAPI.platform === 'win32' ? '\\' : '/';
  const [currentStep, setCurrentStep] = useState<WizardStep>(
    backupRunning && activeProgress ? 'progress' : 'select_source'
  );
  const [disks, setDisks] = useState<DiskInfo[]>([]);
  // Multi-select of whole disks to image. Exactly one entry reuses the
  // partition-level flow; two or more fan out (one whole-disk image each).
  const [selectedDiskIndexes, setSelectedDiskIndexes] = useState<number[]>([]);
  const [selectedPartitions, setSelectedPartitions] = useState<number[]>([]);
  // A partition pick belongs to one disk. Remember which one so switching to
  // multi-disk mode (which images whole disks) can restore it on the way back.
  const partitionPickRef = useRef<{ diskIndex: number; partitions: number[] } | null>(null);
  const setPartitionPick = (diskIndex: number, partitions: number[]) => {
    partitionPickRef.current = { diskIndex, partitions };
    setSelectedPartitions(partitions);
  };
  // Derived: the single selected disk (partition panel only appears for one).
  const selectedDisk =
    selectedDiskIndexes.length === 1
      ? disks.find((d) => d.index === selectedDiskIndexes[0]) ?? null
      : null;
  const [sourceVhdPath, setSourceVhdPath] = useState<string | null>(null);
  const [allDisks, setAllDisks] = useState(initialAllDisks ?? false);
  const [destinationPath, setDestinationPath] = useState(initialDestination ?? '');
  const [imageName, setImageName] = useState('');
  const [compressionLevel, setCompressionLevel] = useState(3);
  const [compressionType, setCompressionType] = useState<'deflate' | 'zstd'>('zstd');
  const [compressionThreads, setCompressionThreads] = useState(() =>
    Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 1))
  );
  // Opt-in until a build with it has been measured outside this project.
  const [readLanes, setReadLanes] = useState(1);
  const [verificationEnabled, setVerificationEnabled] = useState(true);
  const [usedBlocksOnly, setUsedBlocksOnly] = useState(true);
  const [allowInconsistentCapture, setAllowInconsistentCapture] = useState(false);
  const [vssConsistency, setVssConsistency] = useState<'application' | 'crash'>('application');
  const [appAware, setAppAware] = useState<AppAwareForm>(() => defaultAppAwareForm());
  const [resultSummaries, setResultSummaries] = useState<BackupResultSummary[]>([]);

  const [snapshotFailure, setSnapshotFailure] = useState<'busy' | 'unsupported' | null>(null);
  const [useUsnJournal, setUseUsnJournal] = useState(true);
  const [usnThresholdPct, setUsnThresholdPct] = useState('');
  const [incrementalEnabled, setIncrementalEnabled] = useState(false);
  const [resumeEnabled, setResumeEnabled] = useState(false);
  const [passphrase, setPassphrase] = useState('');
  const [passphraseConfirm, setPassphraseConfirm] = useState('');
  const [baseImagePath, setBaseImagePath] = useState<string | undefined>(undefined);
  const [baseImageName, setBaseImageName] = useState<string | undefined>(undefined);
  const [progress, setProgress] = useState<BackupProgress | null>(activeProgress ?? null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  /** True once the job emitted progress, i.e. it really began writing. */
  const [backupRan, setBackupRan] = useState(false);
  const backupStartedRef = useRef(false);
  const [diskLabel, setDiskLabel] = useState<string | null>(null);
  const [networkOpen, setNetworkOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [profiles, setProfiles] = useState<BackupProfile[]>([]);
  const [selectedProfileId, setSelectedProfileId] = useState<string>('');
  const [profileName, setProfileName] = useState('');
  const [profileMsg, setProfileMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [blVolumes, setBlVolumes] = useState<BitlockerVolume[] | null>(null);
  const [blChecking, setBlChecking] = useState(false);
  const [blNeedsElevation, setBlNeedsElevation] = useState(false);
  const [blError, setBlError] = useState<string | null>(null);
  const [repoDir, setRepoDir] = useState('');
  const [s3RepoUri, setS3RepoUri] = useState('');
  const [repoLockDays, setRepoLockDays] = useState(30);
  const [repoError, setRepoError] = useState<string | null>(null);
  const [prevDestination, setPrevDestination] = useState('');
  const [repoNote, setRepoNote] = useState<string | null>(null);
  const [repoWarn, setRepoWarn] = useState<string | null>(null);

  useEffect(() => {
    loadDisks();
    // BitLocker status/actions in the wizard are the Windows drive-letter
    // flows; Linux handles unlocked /dev/mapper/opbs-blk-* volumes in the
    // backup engine and refuses locked ones with a cryptsetup unlock hint.
    if (!isLinux) void checkBitlocker('silent');
    window.electronAPI
      .getSettings()
      .then((s: {
        backupProfiles?: BackupProfile[];
        backupLocation?: string;
        defaultCompression?: number;
        defaultVerification?: boolean;
      }) => {
        setProfiles(s?.backupProfiles ?? []);
        // Backup Defaults apply to a new wizard. An explicit destination from
        // the Network view still wins over the saved default.
        if (!initialDestination && s?.backupLocation) {
          setDestinationPath(s.backupLocation);
          void resolveNewestBase(s.backupLocation);
        }
        if (typeof s?.defaultCompression === 'number') {
          setCompressionLevel(s.defaultCompression);
        }
        if (typeof s?.defaultVerification === 'boolean') {
          setVerificationEnabled(s.defaultVerification);
        }
      })
      .catch(() => setProfiles([]));
    const cleanup = window.electronAPI.onBackupProgress((p) => {
      // The first progress event proves the job started. The error screen uses
      // this so a failure after capture is not described as "did not start".
      backupStartedRef.current = true;
      setProgress(p);
    });
    return cleanup;
    // Mount-only: re-running would re-register progress listeners and re-probe
    // BitLocker when the catalog changes. `checkBitlocker` only uses `t` for a
    // fallback message.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!initialDestination) return;
    if (destinationPath.trim()) {
      void resolveNewestBase(destinationPath.trim());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadDisks = async () => {
    try {
      const diskList = await window.electronAPI.getDisks();
      setDisks(diskList);
    } catch (error) {
      console.error('Failed to load disks:', error);
    } finally {
      setIsLoading(false);
    }
  };

  /**
   * Silent on mount (cached or non-elevated probe — no UAC). 'elevate' costs
   * one administrator prompt; 'refresh' bypasses the session cache.
   */
  const checkBitlocker = async (mode: 'silent' | 'elevate' | 'refresh') => {
    setBlChecking(true);
    setBlError(null);
    try {
      const opts =
        mode === 'elevate' ? { elevate: true, refresh: true } : mode === 'refresh' ? { refresh: true } : {};
      const res = await window.electronAPI.bitlockerStatus(opts);
      if (res.ok) {
        setBlVolumes(res.volumes);
        setBlNeedsElevation(false);
      } else {
        setBlVolumes(null);
        setBlNeedsElevation(res.needsElevation === true);
        setBlError(res.error ?? t('backup.bitlocker.statusFailed'));
      }
    } catch (error) {
      setBlNeedsElevation(false);
      setBlError(error instanceof Error ? error.message : String(error));
    } finally {
      setBlChecking(false);
    }
  };

  const blWarnings: string[] = [];
  const blOkNotes: string[] = [];
  if (blVolumes) {
    for (const v of blVolumes) {
      if (v.locked) {
        blWarnings.push(t('backup.bitlocker.locked', { letter: v.letter }));
        continue;
      }
      const encrypted = !!v.conversion && v.conversion !== 'FullyDecrypted';
      if (encrypted) {
        blWarnings.push(
          t('backup.bitlocker.encrypted', { letter: v.letter, conversion: v.conversion })
        );
        if (!v.protectors.some((p) => isRecoveryType(p.type))) {
          blWarnings.push(
            t('backup.bitlocker.noRecoveryProtector', { letter: v.letter })
          );
        }
      } else {
        // No warning for this volume — say what was checked instead of
        // pointing at notes that don't exist.
        blOkNotes.push(
          v.conversion === 'FullyDecrypted'
            ? t('backup.bitlocker.unlockedNotEncrypted', { letter: v.letter })
            : t('backup.bitlocker.unlocked', { letter: v.letter })
        );
      }
    }
  }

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

  const handleSelectDestination = async () => {
    const path = await window.electronAPI.selectDirectory();
    if (path) {
      setDestinationPath(path);
      resolveNewestBase(path);
    }
  };

  const handleDestinationChange = (value: string) => {
    setDestinationPath(value);
    if (isCloudDestination(value)) {
      setBaseImagePath(undefined);
      setBaseImageName(undefined);
    } else if (value.trim()) {
      resolveNewestBase(value.trim());
    }
  };

  const handleSelectRepository = async () => {
    setRepoError(null);
    const picked = await window.electronAPI.selectDirectory({ title: t('backup.destination.repoSelectTitle') });
    if (!picked) return;
    try {
      const res = await window.electronAPI.repoOpen(picked);
      if (!res.ok) {
        setRepoError(res.error ?? t('backup.destination.repoInvalid'));
        return;
      }
      const imagesPath = `${picked.replace(/[\\/]+$/, '')}${pathSep}images`;
      setPrevDestination(destinationPath);
      setRepoDir(picked);
      setRepoLockDays(res.header?.defaultLockDays ?? 30);
      setDestinationPath(imagesPath);
      resolveNewestBase(imagesPath);
    } catch (error) {
      setRepoError(error instanceof Error ? error.message : String(error));
    }
  };

  const clearRepository = () => {
    setRepoDir('');
    setRepoError(null);
    if (prevDestination) {
      setDestinationPath(prevDestination);
      resolveNewestBase(prevDestination);
    }
    setPrevDestination('');
  };

  const openS3Repository = async () => {
    setRepoError(null);
    const uri = s3RepoUri.trim();
    if (!/^s3:\/\//i.test(uri)) {
      setRepoError(t('backup.destination.s3Invalid'));
      return;
    }
    try {
      const res = await window.electronAPI.repoOpen(uri);
      if (!res.ok) {
        setRepoError(res.error ?? t('backup.destination.repoInvalid'));
        return;
      }
      setPrevDestination(destinationPath);
      setRepoDir(uri);
      setRepoLockDays(res.header?.defaultLockDays ?? 30);
      // The repository IS the destination; start-backup stages the image in
      // the local cache and uploads it to the bucket.
      setDestinationPath(uri);
      setS3RepoUri('');
      setBaseImagePath(undefined);
      setBaseImageName(undefined);
    } catch (error) {
      setRepoError(error instanceof Error ? error.message : String(error));
    }
  };

  const resolveNewestBase = async (dir: string) => {
    try {
      const result = await window.electronAPI.listImages(dir);
      const newest = result?.entries?.[0];
      setBaseImagePath(newest?.path);
      setBaseImageName(newest?.name);
    } catch (error) {
      console.error('Failed to resolve base image:', error);
      setBaseImagePath(undefined);
      setBaseImageName(undefined);
    }
  };

  const eligibleDisks = disks.filter((d) => d.partitions.length > 0);

  // Toggle a whole disk in/out of the multi-select. Partitions only apply to
  // a single selected disk, but the pick is remembered so adding a second disk
  // does not throw away the user's choices. Checking any disk turns off the
  // "all disks" and VHD modes.
  const toggleDiskSelection = (index: number) => {
    setAllDisks(false);
    setSourceVhdPath(null);
    const next = selectedDiskIndexes.includes(index)
      ? selectedDiskIndexes.filter((i) => i !== index)
      : [...selectedDiskIndexes, index];
    setSelectedDiskIndexes(next);
    if (next.length === 1) {
      const pick = partitionPickRef.current;
      setSelectedPartitions(pick?.diskIndex === next[0] ? pick.partitions : []);
    } else {
      setSelectedPartitions([]);
    }
  };

  const applyProfile = (profile: BackupProfile) => {
    setSourceVhdPath(null);
    const disk = disks.find((d) => d.index === profile.sourceDiskIndex);
    if (!disk) {
      setProfileMsg({ kind: 'err', text: t('backup.profile.missingDisk', { name: profile.name, index: profile.sourceDiskIndex }) });
      return;
    }
    setAllDisks(false);
    setSelectedDiskIndexes([disk.index]);
    setPartitionPick(disk.index, profile.sourcePartitions ?? []);
    if (profile.destinationPath) {
      setDestinationPath(profile.destinationPath);
      void resolveNewestBase(profile.destinationPath);
    }
    if (profile.repoDir) {
      setRepoDir(profile.repoDir);
      setRepoLockDays(profile.repoLockDays ?? 30);
      setRepoError(null);
    } else {
      setRepoDir('');
      setRepoError(null);
    }
    setCompressionLevel(profile.compressionLevel ?? 3);
    setCompressionType(profile.compressionType ?? 'zstd');
    setCompressionThreads(
      profile.compressionThreads || Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 1))
    );
    setReadLanes(profile.readLanes ?? 1);
    setVerificationEnabled(profile.verificationEnabled ?? true);
    setUsedBlocksOnly(profile.usedBlocksOnly ?? true);
    setAllowInconsistentCapture(profile.allowInconsistentCapture ?? false);
    setVssConsistency(profile.vssConsistency ?? 'application');
    setAppAware(appAwareFormFromConfig(profile));

    setUseUsnJournal(profile.useUsnJournal ?? true);
    setUsnThresholdPct(
      profile.usnFullScanThreshold !== undefined
        ? String(Math.round(profile.usnFullScanThreshold * 100))
        : ''
    );
    setIncrementalEnabled(profile.incremental ?? false);
    setResumeEnabled(profile.resume ?? false);
    setPassphrase(profile.passphrase ?? '');
    setPassphraseConfirm(profile.passphrase ?? '');
    setProfileMsg({ kind: 'ok', text: t('backup.profile.applied', { name: profile.name }) });
  };

  const deleteProfile = async (id: string) => {
    await window.electronAPI.deleteBackupProfile(id);
    setProfiles((prev) => prev.filter((p) => p.id !== id));
    setSelectedProfileId('');
  };

  const pickSourceVhd = async () => {
    const picked = await window.electronAPI.selectFile({
      title: t('backup.source.vhdDialogTitle'),
      filters: [
        { name: t('backup.source.vhdFilterVirtual'), extensions: ['vhdx', 'vhd'] },
        { name: t('backup.source.vhdFilterAll'), extensions: ['*'] }
      ]
    });
    if (picked) {
      setSourceVhdPath(picked);
      setSelectedDiskIndexes([]);
      setPartitionPick(-1, []);
      setAllDisks(false);
    }
  };

  const saveAsProfile = async () => {
    setProfileMsg(null);
    if (!profileName.trim()) {
      setProfileMsg({ kind: 'err', text: t('backup.profile.enterName') });
      return;
    }
    if (sourceVhdPath) {
      setProfileMsg({ kind: 'err', text: t('backup.profile.physicalOnly') });
      return;
    }
    if (selectedDiskIndexes.length > 1) {
      setProfileMsg({ kind: 'err', text: t('backup.profile.singleDisk') });
      return;
    }
    if (!selectedDisk || !destinationPath.trim()) {
      setProfileMsg({ kind: 'err', text: t('backup.profile.selectSourceAndDest') });
      return;
    }
    if (selectedPartitions.length === 0) {
      setProfileMsg({ kind: 'err', text: t('backup.profile.selectPartition') });
      return;
    }
    if (!confirmReady(passphrase, passphraseConfirm)) {
      setProfileMsg({ kind: 'err', text: t('backup.profile.passphraseMismatch') });
      return;
    }
    const payload: Omit<BackupProfile, 'id'> = {
      name: profileName.trim(),
      sourceDiskIndex: selectedDisk.index,
      sourcePartitions: selectedPartitions,
      destinationPath,
      compressionLevel,
      compressionType,
      compressionThreads,
      ...(readLanes > 1 ? { readLanes } : {}),
      verificationEnabled,
      usedBlocksOnly,
      allowInconsistentCapture,
      ...(vssConsistency === 'crash' ? { vssConsistency } : {}),

      useUsnJournal,
      incremental: incrementalEnabled,
      ...(useUsnJournal && parseUsnPct(usnThresholdPct) !== undefined
        ? { usnFullScanThreshold: parseUsnPct(usnThresholdPct) }
        : {}),
      ...(resumeEnabled ? { resume: true } : {}),
      ...(passphrase.trim() ? { passphrase: passphrase.trim() } : {}),
      ...(repoDir ? { repoDir, repoLockDays } : {}),
      ...appAwareFieldsFromForm(appAware)
    };
    const created = await window.electronAPI.addBackupProfile(payload);
    if (created) {
      setProfiles((prev) => [...prev, created]);
      setProfileName('');
      setSelectedProfileId(created.id);
      setProfileMsg({ kind: 'ok', text: t('backup.profile.saved', { name: created.name }) });
    } else {
      setProfileMsg({ kind: 'err', text: t('backup.profile.saveFailed') });
    }
  };

  const handleStartBackup = async (overrides?: { allowInconsistentCapture?: boolean }) => {
    if (!confirmReady(passphrase, passphraseConfirm)) {
      setErrorMsg(t('backup.profile.passphraseMismatch'));
      return;
    }
    setCurrentStep('progress');
    setErrorMsg(null);
    setSnapshotFailure(null);
    setBackupRan(false);
    backupStartedRef.current = false;
    setProgress(null);
    setRepoNote(null);
    setRepoWarn(null);
    setResultSummaries([]);

    // The retry button passes this explicitly because React state updates are
    // asynchronous: reading allowInconsistentCapture right after setState
    // would still see the old value.
    const captureLive = overrides?.allowInconsistentCapture ?? allowInconsistentCapture;
    if (captureLive) setAllowInconsistentCapture(true);

    const common: Omit<BackupConfig, 'sourceDiskIndex' | 'sourcePartitions'> = {
      destinationPath,
      ...(imageName.trim() ? { imageName: imageName.trim() } : {}),
      compressionLevel,
      compressionType,
      compressionThreads,
      ...(readLanes > 1 ? { readLanes } : {}),
      verificationEnabled,
      usedBlocksOnly,
      ...(captureLive ? { allowInconsistentCapture: true } : {}),
      ...(vssConsistency === 'crash' ? { vssConsistency } : {}),

      useUsnJournal: !isLinux && useUsnJournal,
      ...(!isLinux && useUsnJournal && parseUsnPct(usnThresholdPct) !== undefined
        ? { usnFullScanThreshold: parseUsnPct(usnThresholdPct) }
        : {}),
      ...(passphrase.trim() ? { passphrase: passphrase.trim() } : {}),
      ...(resumeEnabled ? { resume: true } : {}),
      ...(repoDir ? { repoDir, repoLockDays } : {}),
      ...appAwareFieldsFromForm(appAware)
    };

    const trackResult = (result: Awaited<ReturnType<typeof window.electronAPI.startBackup>>) => {
      if (!result) return;
      setResultSummaries((prev) => [
        ...prev,
        {
          imagePath: result.imagePath,
          consistency: result.consistency,
          warnings: result.warnings ?? []
        }
      ]);
      const parts: string[] = [];
      if (result?.repoRecord) {
        parts.push(
          t('backup.repo.journaled', {
            image: result.repoRecord.image,
            until: new Date(result.repoRecord.lockUntil).toLocaleString()
          })
        );
      }
      if (result?.repoAnchor) {
        parts.push(t('backup.repo.anchored', { seq: result.repoAnchor.seq }));
      }
      if (parts.length > 0) setRepoNote(parts.join(' · '));
      const journalWarn = (result?.warnings ?? []).find(
        (w) => w.toLowerCase().includes('journaled') || w.toLowerCase().includes('anchored')
      );
      if (journalWarn) setRepoWarn(journalWarn);
    };

    try {
      if (sourceVhdPath) {
        setDiskLabel(null);
        const config: BackupConfig = {
          ...common,
          sourceVirtualDisk: sourceVhdPath,
          sourceDiskIndex: -1,
          sourcePartitions: [],
          ...(incrementalEnabled && baseImagePath ? { baseImagePath } : {})
        };
        trackResult(await window.electronAPI.startBackup(config));
      } else if (allDisks || selectedDiskIndexes.length > 1) {
        // Fan out: one whole-disk image per disk. "All disks" images every
        // eligible disk; multi-select images exactly the chosen ones.
        const disksToImage = allDisks
          ? eligibleDisks
          : eligibleDisks.filter((d) => selectedDiskIndexes.includes(d.index));
        for (let i = 0; i < disksToImage.length; i++) {
          const disk = disksToImage[i];
          setDiskLabel(t('backup.progress.diskLabel', {
            current: i + 1,
            total: disksToImage.length,
            model: disk.model
          }));
          const config: BackupConfig = {
            ...common,
            ...(imageName.trim() ? { imageName: `${imageName.trim()}-disk${disk.index}` } : {}),
            sourceDiskIndex: disk.index,
            sourcePartitions: disk.partitions.map((p) => p.partitionIndex),
            ...(incrementalEnabled && baseImagePath ? { baseImagePath } : {})
          };
          trackResult(await window.electronAPI.startBackup(config));
        }
      } else {
        setDiskLabel(null);
        const config: BackupConfig = {
          ...common,
          sourceDiskIndex: selectedDisk!.index,
          sourcePartitions: selectedPartitions,
          ...(incrementalEnabled && baseImagePath ? { baseImagePath } : {})
        };
        trackResult(await window.electronAPI.startBackup(config));
      }
      setCurrentStep('complete');
    } catch (error) {
      console.error('Backup failed:', error);
      const msg = error instanceof Error ? error.message : String(error ?? t('backup.error.failed'));
      // Offer a way forward only for the failure that has one. A shadow copy
      // that cannot be taken is permanent per volume (a USB stick that does
      // not support VSS), and OPBS can still image it live if the user says
      // so. A busy machine is a wait, and retrying is the safer first move.
      const busy = /still in progress|0x80042316|0x80042313|0x80042314|too busy/i.test(msg);
      const snapshot =
        /shadow copy|snapshot|VSS operation|snapshotted|volume path could not be resolved/i.test(msg);
      setSnapshotFailure(snapshot ? (busy ? 'busy' : 'unsupported') : null);
      setBackupRan(backupStartedRef.current);
      setErrorMsg(msg);
    }
  };

  const renderStep = () => {
    switch (currentStep) {
      case 'select_source':
        return (
          <div className="wizard-step">
            <h2>{t('backup.step.source')}</h2>

            {/* Only surfaced when it can matter: something to unlock or store
                keys for, the check needs elevation, or it failed. On a plain
                unencrypted machine it is pure noise (field report: "Why do I
                need the BitLocker stuff in a backup?" - you don't). */}
            {(blChecking || blNeedsElevation || blError || blWarnings.length > 0) && (
              <div className="setting-item bitlocker-status-row">
                <span>{t('backup.bitlocker.label')}</span>
                {blChecking ? (
                  <span className="field-hint">{t('backup.bitlocker.checking')}</span>
                ) : blVolumes ? (
                  <span className="field-hint">
                    {blVolumes.length === 0
                      ? t('backup.bitlocker.none')
                      : blWarnings.length > 0
                        ? blVolumes.length === 1
                          ? t('backup.bitlocker.checkedWithNotesOne')
                          : t('backup.bitlocker.checkedWithNotesMany', { count: blVolumes.length })
                        : blVolumes.length === 1
                          ? t('backup.bitlocker.checkedOkOne')
                          : t('backup.bitlocker.checkedOkMany', { count: blVolumes.length })}
                  </span>
                ) : blNeedsElevation ? (
                <>
                  <span className="field-hint">{t('backup.bitlocker.needsElevation')}</span>
                  <button
                    className="btn-secondary btn-small"
                    onClick={() => void checkBitlocker('elevate')}
                  >
                    {t('backup.bitlocker.checkElevated')}
                  </button>
                </>
              ) : blError ? (
                <>
                  <span className="field-hint">{blError}</span>
                  <button
                    className="btn-secondary btn-small"
                    onClick={() => void checkBitlocker('refresh')}
                  >
                    {t('backup.action.retry')}
                  </button>
                </>
              ) : (
                <span className="field-hint">{t('backup.bitlocker.notChecked')}</span>
              )}
              </div>
            )}
            {blWarnings.map((w, i) => (
              <div key={i} className="warning-box">
                <p>{w}</p>
              </div>
            ))}
            {/* Context for the volumes that are fine, shown alongside the
                ones that are not - never on its own. */}
            {blWarnings.length > 0 &&
              blOkNotes.map((n, i) => (
                <div key={i} className="bl-ok-note">
                  <p>{n}</p>
                </div>
              ))}

            {isLoading ? (
              <div className="loading">{t('backup.source.loading')}</div>
            ) : (
              <>
                <label className="checkbox-label all-disks-option">
                  <input
                    type="checkbox"
                    checked={allDisks}
                    disabled={!!sourceVhdPath}
                    onChange={(e) => {
                      setAllDisks(e.target.checked);
                      if (e.target.checked) {
                        setSelectedDiskIndexes([]);
                        setPartitionPick(-1, []);
                      }
                    }}
                  />
                  {t('backup.source.allDisks')}
                </label>

                <p className="field-hint">
                  {t('backup.source.allDisksHint', { count: eligibleDisks.length })}
                </p>
              </>
            )}

            {!isLinux && (
              <div className="setting-item vhd-source-row">
                <span>{t('backup.source.virtualDisk')}</span>
                {sourceVhdPath ? (
                  <>
                    <span className="field-hint vhd-source-path" title={sourceVhdPath}>
                      {sourceVhdPath}
                    </span>
                    <button className="btn-secondary btn-small" onClick={() => void pickSourceVhd()}>
                      {t('backup.source.change')}
                    </button>
                    <button className="btn-secondary btn-small" onClick={() => setSourceVhdPath(null)}>
                      {t('backup.source.useDiskInstead')}
                    </button>
                  </>
                ) : (
                  <button className="btn-secondary btn-small" onClick={() => void pickSourceVhd()}>
                    {t('backup.source.pickVhd')}
                  </button>
                )}
              </div>
            )}
            {!isLinux && sourceVhdPath && (
              <p className="field-hint">
                {t('backup.source.vhdHint')}
              </p>
            )}

            {!allDisks && (
              <>
                <div className="profile-row">
                  <label>{t('backup.source.loadProfile')}</label>
                  <select
                    value={selectedProfileId}
                    onChange={(e) => {
                      const id = e.target.value;
                      setSelectedProfileId(id);
                      const profile = profiles.find((p) => p.id === id);
                      if (profile) applyProfile(profile);
                    }}
                  >
                    <option value="">{t('backup.source.chooseProfile')}</option>
                    {profiles.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                  {selectedProfileId && (
                    <button className="btn-danger btn-small" onClick={() => void deleteProfile(selectedProfileId)}>
                      {t('backup.action.delete')}
                    </button>
                  )}
                </div>
                {profileMsg && (
                  profileMsg.kind === 'ok' ? (
                    <div className="success-message">
                      <p>{profileMsg.text}</p>
                    </div>
                  ) : (
                    <div className="error-message">
                      <p>{profileMsg.text}</p>
                    </div>
                  )
                )}
              </>
            )}

            {!allDisks && !sourceVhdPath && (
              <div className="disk-list">
                {disks.map((disk) => {
                  const checked = selectedDiskIndexes.includes(disk.index);
                  return (
                    <div
                      key={disk.index}
                      className={`disk-card ${checked ? 'selected' : ''}`}
                    >
                      <label className="checkbox-label disk-select-toggle">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleDiskSelection(disk.index)}
                        />
                        <h3>{disk.model}</h3>
                      </label>
                      <p>{t('backup.source.size', { size: formatSize(disk.size) })}</p>
                      <p>{t('backup.source.partitions', { count: disk.partitions.length })}</p>
                      <button
                        className="btn-primary btn-small disk-image-all"
                        onClick={(e) => {
                          e.stopPropagation();
                          setAllDisks(false);
                          setSourceVhdPath(null);
                          setSelectedDiskIndexes([disk.index]);
                          setPartitionPick(disk.index, disk.partitions.map((p) => p.partitionIndex));
                          setCurrentStep('select_destination');
                        }}
                      >
                        {t('backup.source.imageEntireDisk')}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

{selectedDisk && !sourceVhdPath && (
              <div className="partition-selection">
                <h3>{t('backup.source.partitionSelect')}</h3>
                <div className="partition-list">
                  {selectedDisk.partitions.map((partition) => (
                    <label key={partition.partitionIndex} className="partition-item">
                      <input
                        type="checkbox"
                        checked={selectedPartitions.includes(partition.partitionIndex)}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setPartitionPick(selectedDisk.index, [...selectedPartitions, partition.partitionIndex]);
                          } else {
                            setPartitionPick(
                              selectedDisk.index,
                              selectedPartitions.filter((p) => p !== partition.partitionIndex)
                            );
                          }
                        }}
                      />
                      <span className="partition-info">
                        {partition.driveLetter
                          ? `${partition.driveLetter}:`
                          : t('backup.source.partitionFallback', { index: partition.partitionIndex })}
                        {' - '}
                        {partition.label}
                        {' ('}
                        {formatSize(partition.size)}
                        {')'}
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            <div className="wizard-actions">
              <button className="btn-secondary" onClick={onComplete}>{t('backup.action.cancel')}</button>
              <button
                className="btn-primary"
                disabled={
                  !allDisks &&
                  !sourceVhdPath &&
                  (selectedDiskIndexes.length === 0 ||
                    (selectedDiskIndexes.length === 1 && selectedPartitions.length === 0))
                }
                onClick={() => setCurrentStep('select_destination')}
              >
                {t('backup.action.next')}
              </button>
            </div>
          </div>
        );
        
      case 'select_destination':
        return (
          <div className="wizard-step">
            <h2>{t('backup.step.destination')}</h2>
            
            <div className="destination-selector">
              <div className="current-path">
                <label>{t('backup.destination.label')}</label>
                <div className="path-input">
                  <input
                    type="text"
                    value={destinationPath}
                    onChange={(e) => handleDestinationChange(e.target.value)}
                    readOnly={!!repoDir}
                    placeholder={t('backup.destination.placeholder')}
                  />
                  <button onClick={handleSelectDestination} disabled={!!repoDir}>
                    {t('backup.action.browse')}
                  </button>
                </div>
                {!isLinux && (
                  <div className="net-browse-row">
                    <button
                      className="btn-secondary btn-small"
                      onClick={() => setNetworkOpen((v) => !v)}
                    >
                      {networkOpen
                        ? t('backup.destination.hideNetwork')
                        : t('backup.destination.browseNetwork')}
                    </button>
                  </div>
                )}
                {!isLinux && networkOpen && (
                  <NetworkPicker
                    onPick={(unc) => {
                      const dest = unc.endsWith('\\') ? `${unc}opbs` : `${unc}\\opbs`;
                      setDestinationPath(dest);
                      void resolveNewestBase(dest);
                    }}
                  />
                )}
                <p className="field-hint">
                  {t('backup.destination.protocolNoteBefore')}
                  <code>s3://bucket/prefix</code>
                  {t('backup.destination.protocolNoteMid')}
                  <code>sftp://[user[:pass]@]host[:port]/path</code>
                  {t('backup.destination.protocolNoteMid')}
                  <code>webdavs://user@host/path</code>
                  {t('backup.destination.protocolNoteAfter')}
                </p>
              </div>

              <div className="current-path">
                <label>{t('backup.destination.imageName')}</label>
                <div className="path-input">
                  <input
                    type="text"
                    value={imageName}
                    onChange={(e) => setImageName(e.target.value)}
                    placeholder={t('backup.destination.imageNamePlaceholder')}
                  />
                </div>
                <p className="field-hint">
                  {t('backup.destination.imageNoteBefore')}
                  <code>.opbs</code>
                  {t('backup.destination.imageNoteAfterExt')}
                  <code>.001</code>
                  {t('backup.destination.imageNoteComma')}
                  <code>.002</code>
                  {t('backup.destination.imageNoteAfterSuffixes')}
                </p>
              </div>

              <div className="current-path">
                <label>{t('backup.destination.repoLabel')}</label>
                {repoDir ? (
                  <div className="path-input">
                    <input type="text" readOnly value={repoDir} />
                    <button onClick={clearRepository}>{t('backup.action.clear')}</button>
                  </div>
                ) : (
                  <div className="net-browse-row">
                    <button className="btn-secondary" onClick={() => void handleSelectRepository()}>
                      {t('backup.destination.useRepo')}
                    </button>
                    <input
                      type="text"
                      placeholder="s3://bucket/prefix"
                      value={s3RepoUri}
                      onChange={(e) => setS3RepoUri(e.target.value)}
                      style={{ flex: 1, minWidth: 180 }}
                    />
                    <button
                      className="btn-secondary"
                      disabled={!s3RepoUri.trim()}
                      onClick={() => void openS3Repository()}
                    >
                      {t('backup.destination.openS3')}
                    </button>
                  </div>
                )}
                {repoError && <p className="error-message">{repoError}</p>}
                {repoDir ? (
                  <>
                    <div className="setting-item" style={{ marginTop: 6 }}>
                      <label>{t('backup.destination.lockDays')}</label>
                      <input
                        type="number"
                        min={0}
                        value={repoLockDays}
                        onChange={(e) => setRepoLockDays(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
                        style={{ width: 90 }}
                      />
                    </div>
                    <p className="field-hint">
                      {/^s3:\/\//i.test(repoDir) ? (
                        <>
                          {t('backup.destination.s3NoteBefore')}
                          <code>{repoDir}/images</code>
                          {t('backup.destination.s3NoteAfter', { days: repoLockDays })}
                        </>
                      ) : (
                        <>
                          {t('backup.destination.localNoteBefore')}
                          <code>{repoDir}{pathSep}images</code>
                          {t('backup.destination.localNoteAfter', { days: repoLockDays })}
                        </>
                      )}
                    </p>
                  </>
                ) : (
                  <p className="field-hint">
                    {t('backup.destination.noRepoNoteBefore')}
                    <code>repo verify</code>
                    {t('backup.destination.noRepoNoteAfter')}
                  </p>
                )}
              </div>
            </div>
            
            <div className="wizard-actions">
              <button className="btn-secondary" onClick={() => setCurrentStep('select_source')}>
                {t('backup.action.back')}
              </button>
              <button
                className="btn-primary"
                disabled={!destinationPath}
                onClick={() => setCurrentStep('options')}
              >
                {t('backup.action.next')}
              </button>
            </div>
          </div>
        );
        
      case 'options':
        return (
          <div className="wizard-step">
            <h2>{t('backup.step.options')}</h2>
            
            <div className="options-form">
              <div className="option-group">
                <label>{t('backup.options.compressionLevel')}</label>
                <select
                  value={compressionLevel}
                  onChange={(e) => setCompressionLevel(parseInt(e.target.value))}
                >
                  <option value={0}>{t('backup.options.compression0')}</option>
                  <option value={1}>{t('backup.options.compression1')}</option>
                  <option value={3}>{t('backup.options.compression3')}</option>
                  <option value={6}>{t('backup.options.compression6')}</option>
                  <option value={9}>{t('backup.options.compression9')}</option>
                </select>
                <p className="field-hint">
                  {t('backup.options.compressionHint')}
                </p>
              </div>

              <div className="option-group">
                <label>{t('backup.options.compressionMethod')}</label>
                <select
                  value={compressionType}
                  onChange={(e) => setCompressionType(e.target.value as 'deflate' | 'zstd')}
                >
                  <option value="zstd">{t('backup.options.methodZstd')}</option>
                  <option value="deflate">{t('backup.options.methodDeflate')}</option>
                </select>
                <p className="field-hint">
                  {t('backup.options.methodHint')}
                </p>
              </div>

              <div className="option-group">
                <label>{t('backup.options.compressionThreads')}</label>
                <input
                  type="number"
                  min={0}
                  max={32}
                  value={compressionThreads}
                  onChange={(e) => setCompressionThreads(Math.max(0, parseInt(e.target.value) || 0))}
                />
                <p className="field-hint">{t('backup.options.threadsHint')}</p>
              </div>

              <details className="advanced-options">
                <summary>{t('backup.options.advanced')}</summary>
                <div className="option-group">
                  <label>{t('backup.options.readLanes')}</label>
                  <select
                    value={readLanes}
                    onChange={(e) => setReadLanes(parseInt(e.target.value))}
                  >
                    <option value={1}>{t('backup.options.lane1')}</option>
                    <option value={2}>{t('backup.options.lane2')}</option>
                    <option value={4}>{t('backup.options.lane4')}</option>
                    <option value={8}>{t('backup.options.lane8')}</option>
                  </select>
                  <p className="field-hint">
                    {t('backup.options.lanesHint')}
                  </p>
                </div>

                {!isLinux && (
                  <div className="option-group">
                    <label>{t('backup.options.vssConsistency')}</label>
                    <select
                      value={vssConsistency}
                      onChange={(e) => setVssConsistency(e.target.value as 'application' | 'crash')}
                    >
                      <option value="application">{t('backup.options.vssApplication')}</option>
                      <option value="crash">{t('backup.options.vssCrash')}</option>
                    </select>
                    <p className="field-hint">
                      {t('backup.options.vssHint')}
                    </p>

                  </div>
                )}

                <AppAwareFields value={appAware} onChange={setAppAware} />
              </details>
              
              <div className="option-group">
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={verificationEnabled}
                    onChange={(e) => setVerificationEnabled(e.target.checked)}
                  />
                  {t('backup.options.verify')}
                </label>
              </div>

              <div className="option-group">
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={usedBlocksOnly}
                    onChange={(e) => setUsedBlocksOnly(e.target.checked)}
                  />
                  {t('backup.options.usedData')}
                </label>
                <p className="field-hint">
                  {t('backup.options.usedDataHint')}
                </p>
              </div>

              {isLinux && (
                <div className="advice-box">
                  <strong>{t('backup.linux.warningTitle')}</strong>
                  {t('backup.linux.warningBody')}
                </div>
              )}

              <div className="option-group">
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={allowInconsistentCapture}
                    onChange={(e) => setAllowInconsistentCapture(e.target.checked)}
                  />
                  {isLinux ? t('backup.linux.liveOption') : t('backup.options.liveFallback')}
                </label>
                <p className="field-hint">
                  {isLinux ? t('backup.linux.liveHint') : t('backup.options.liveFallbackHint')}
                </p>
              </div>

              {!isLinux && (
                <>
                  <div className="option-group">
                    <label className="checkbox-label">
                      <input
                        type="checkbox"
                        checked={useUsnJournal}
                        onChange={(e) => setUseUsnJournal(e.target.checked)}
                      />
                      {t('backup.options.usn')}
                    </label>
                    <p className="field-hint">
                      {t('backup.options.usnHint')}
                    </p>
                  </div>

                  {useUsnJournal && (
                    <div className="option-group">
                      <label>{t('backup.options.usnThreshold')}</label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        placeholder={t('backup.options.noLimit')}
                        value={usnThresholdPct}
                        onChange={(e) => setUsnThresholdPct(e.target.value)}
                      />
                      <p className="field-hint">
                        {t('backup.options.usnThresholdHint')}
                      </p>
                    </div>
                  )}
                </>
              )}

              <div className="option-group">
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={incrementalEnabled}
                    onChange={(e) => setIncrementalEnabled(e.target.checked)}
                  />
                  {t('backup.options.incremental')}
                </label>
                {incrementalEnabled && (
                  <p className="field-hint">
                    {baseImageName
                      ? t('backup.options.baseImage', { name: baseImageName })
                      : t('backup.options.noBaseImage')}
                  </p>
                )}
              </div>

              <div className="option-group">
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={resumeEnabled}
                    onChange={(e) => setResumeEnabled(e.target.checked)}
                  />
                  {t('backup.options.resume')}
                </label>
                <p className="field-hint">
                  {t('backup.options.resumeHint')}
                </p>
              </div>

              <div className="option-group">
                <label>{t('backup.options.passphrase')}</label>
                <PassphraseInput
                  mode="create"
                  value={passphrase}
                  onChange={setPassphrase}
                  confirmValue={passphraseConfirm}
                  onConfirmChange={setPassphraseConfirm}
                  placeholder={t('backup.options.passphrasePlaceholder')}
                  ariaLabel={t('backup.options.passphraseAria')}
                  confirmAriaLabel={t('backup.options.passphraseConfirmAria')}
                />
                <p className="field-hint">
                  {t('backup.options.passphraseHint')}
                </p>
              </div>

              <div className="option-group">
                <label>{t('backup.profile.saveLabel')}</label>
                <div className="profile-save-row">
                  <input
                    type="text"
                    value={profileName}
                    onChange={(e) => setProfileName(e.target.value)}
                    placeholder={t('backup.profile.namePlaceholder')}
                  />
                  <button className="btn-secondary btn-small" onClick={() => void saveAsProfile()}>
                    {t('backup.profile.saveButton')}
                  </button>
                </div>
                <p className="field-hint">{t('backup.profile.reuseHint')}</p>
              </div>
            </div>
            
            <div className="summary">
              <h3>{t('backup.summary.title')}</h3>
              <ul>
                {sourceVhdPath ? (
                  <>
                    <li>{t('backup.summary.virtualSource')}</li>
                    <li>{t('backup.summary.file', { path: sourceVhdPath })}</li>
                    <li>{t('backup.summary.allPartitions')}</li>
                  </>
                ) : allDisks ? (
                  <>
                    <li>{t('backup.summary.entireSystem', { count: eligibleDisks.length })}</li>
                    <li>
                      {t('backup.summary.disks', {
                        models: eligibleDisks.map((d) => d.model).join(' | ') || t('backup.summary.noneFound')
                      })}
                    </li>
                  </>
                ) : selectedDiskIndexes.length > 1 ? (
                  <>
                    <li>
                      {t('backup.summary.selectedDisks', { count: selectedDiskIndexes.length })}
                    </li>
                    <li>
                      {t('backup.summary.disks', {
                        models: eligibleDisks
                          .filter((d) => selectedDiskIndexes.includes(d.index))
                          .map((d) => d.model)
                          .join(' | ') || t('backup.summary.noneFound')
                      })}
                    </li>
                  </>
                ) : (
                  <>
                    <li>{t('backup.summary.sourceDisk', { model: selectedDisk?.model ?? '' })}</li>
                    <li>{t('backup.summary.partitions', { count: selectedPartitions.length })}</li>
                  </>
                )}
                <li>{t('backup.summary.destination', { path: destinationPath })}</li>
                <li>
                  {t('backup.summary.compression', {
                    level: compressionLevel,
                    method: compressionType,
                    threads:
                      compressionThreads > 1
                        ? t('backup.state.enabledThreads', { count: compressionThreads })
                        : ''
                  })}
                </li>
                <li>
                  {t('backup.summary.readLanes', {
                    value:
                      readLanes > 1
                        ? t('backup.summary.lanesExperimental', { count: readLanes })
                        : t('backup.summary.lanesSequential')
                  })}
                </li>
                <li>
                  {t('backup.summary.verification', {
                    value: verificationEnabled ? t('backup.state.enabled') : t('backup.state.disabled')
                  })}
                </li>
                <li>
                  {t('backup.summary.usedData', {
                    value: usedBlocksOnly
                      ? t('backup.state.enabledSkipFree')
                      : t('backup.state.disabledWholePartition')
                  })}
                </li>
                <li>
                  {t('backup.summary.liveFallback', {
                    value: allowInconsistentCapture
                      ? t('backup.state.liveEnabled')
                      : t('backup.state.liveDisabled')
                  })}
                </li>
                {!isLinux && (
                  <li>
                    {t('backup.summary.usn', {
                      value: useUsnJournal
                        ? parseUsnPct(usnThresholdPct) !== undefined
                          ? t('backup.state.usnEnabledWithLimit', {
                              percent: Math.round(parseUsnPct(usnThresholdPct)! * 100)
                            })
                          : t('backup.state.usnEnabledNoLimit')
                        : t('backup.state.usnDisabled')
                    })}
                  </li>
                )}
                <li>
                  {t('backup.summary.incremental', {
                    value: incrementalEnabled && baseImagePath
                      ? t('backup.state.enabled')
                      : t('backup.state.fullBackup')
                  })}
                </li>
                <li>
                  {t('backup.summary.resume', {
                    value: resumeEnabled ? t('backup.state.resumeEnabled') : t('backup.state.disabled')
                  })}
                </li>
                <li>
                  {t('backup.summary.encryption', {
                    value: passphrase.trim() ? t('backup.state.aes') : t('backup.state.none')
                  })}
                </li>
              </ul>
            </div>

            {/* The one thing a user can still change before clicking Start.
                A live capture is crash-consistent, and the restore's first-boot
                repair can discard application data that was mid-write — a
                tester lost a browser profile that way (2026-11-02). Telling
                them at restore time is telling them after the choice. */}
            <div className="advice-box">
              <strong>{t('backup.advice.title')}</strong>
              {t('backup.advice.body')}
            </div>

            <div className="wizard-actions">
              <button className="btn-secondary" onClick={() => setCurrentStep('select_destination')}>
                {t('backup.action.back')}
              </button>
              <button className="btn-primary" onClick={() => handleStartBackup()}>
                {t('backup.action.startBackup')}
              </button>
            </div>
          </div>
        );
        
      case 'progress':
        if (errorMsg) {
          return (
            <div className="wizard-step">
              <h2>{t('backup.failure.title')}</h2>
              <div className="error-message">
                <p>{errorMsg}</p>
              </div>
              <p className="field-hint">
                {backupFailureHint(
                  snapshotFailure === 'unsupported'
                    ? 'snapshot-unsupported'
                    : snapshotFailure === 'busy'
                      ? 'snapshot-busy'
                      : backupRan
                        ? 'ran'
                        : 'not-started'
                )}
              </p>
              <div className="wizard-actions">
                {snapshotFailure === 'busy' && (
                  <button className="btn-primary" onClick={() => handleStartBackup()}>
                    {t('backup.failure.tryAgain')}
                  </button>
                )}
                {snapshotFailure === 'unsupported' && (
                  <button
                    className="btn-primary"
                    onClick={() => handleStartBackup({ allowInconsistentCapture: true })}
                  >
                    {t('backup.failure.withoutSnapshot')}
                  </button>
                )}
                {snapshotFailure === 'busy' && (
                  <button
                    className="btn-secondary"
                    onClick={() => handleStartBackup({ allowInconsistentCapture: true })}
                  >
                    {t('backup.failure.withoutSnapshot')}
                  </button>
                )}
                <button
                  className="btn-secondary"
                  onClick={() => {
                    setErrorMsg(null);
                    setSnapshotFailure(null);
                    setCurrentStep('select_source');
                  }}
                >
                  {t('backup.failure.backToSource')}
                </button>
              </div>
            </div>
          );
        }
        return (
          <div className="wizard-step">
            <h2>
              {progress?.phase === 'completed'
                ? t('backup.progress.completeTitle')
                : progress?.phase === 'error'
                  ? t('backup.failure.title')
                  : t('backup.progress.inProgress')}
            </h2>
            
            <div className="progress-container">
              {diskLabel && <p className="progress-disk-label">{diskLabel}</p>}
              {progress?.resuming && (
                <p className="progress-resume-note">
                  {t('backup.progress.resuming')}
                </p>
              )}
              <div className="progress-bar">
                <div
                  className="progress-fill"
                  style={{ width: `${progress?.percentComplete || 0}%` }}
                />
              </div>
              
              <div className="progress-info">
                <p>{t('backup.progress.phase', { phase: phaseLabel(progress?.phase, t) })}</p>
                <p>
                  {t('backup.progress.percent', {
                    percent: Math.round((progress?.percentComplete || 0) * 10) / 10
                  })}
                </p>
                {progress?.phase === 'verifying' && progress?.verifyTotal ? (
                  <p>
                    {t('backup.progress.verifying', {
                      done: progress.verifyDone?.toLocaleString() ?? '',
                      total: progress.verifyTotal.toLocaleString()
                    })}
                  </p>
                ) : (
                  progress?.currentPartition && (
                    <p>{t('backup.progress.currentPartition', { partition: progress.currentPartition })}</p>
                  )
                )}
                {progress?.estimatedTimeRemaining !== undefined &&
                  progress.estimatedTimeRemaining > 0 &&
                  progress.estimatedTimeRemaining < Infinity && (
                    <p>
                      {t('backup.progress.eta', {
                        duration: formatDuration(progress.estimatedTimeRemaining)
                      })}
                    </p>
                  )}
                {progress?.speed !== undefined && progress.speed > 0 && (
                  <p>{t('backup.progress.readSpeed', { speed: formatSpeed(progress.speed) })}</p>
                )}
              </div>
            </div>
            
            <div className="wizard-actions">
              {progress?.phase === 'completed' ? (
                progress.imagePath && onViewImage ? (
                  <button className="btn-primary" onClick={() => onViewImage(progress.imagePath!)}>
                    {t('backup.progress.viewImage')}
                  </button>
                ) : (
                  <button className="btn-primary" onClick={() => setCurrentStep('complete')}>
                    {t('backup.progress.continue')}
                  </button>
                )
              ) : (
                <button className="btn-danger" onClick={() => window.electronAPI.cancelBackup()}>
                  {t('backup.progress.cancel')}
                </button>
              )}
            </div>
          </div>
        );
        
      case 'complete':
        return (
          <div className="wizard-step">
            <h2>{t('backup.complete.title')}</h2>
            
            <div className="success-message">
              <p>{t('backup.complete.success')}</p>
              {repoNote && <p>✓ {repoNote}</p>}
            </div>
            {repoWarn && <div className="error-message">{repoWarn}</div>}
            {resultSummaries.length > 0 && (
              <div className="backup-result-panel">
                <h3>{t('backup.result.title')}</h3>
                {resultSummaries.map((summary, i) => (
                  <div key={i}>
                    {summary.consistency && (
                      <p>
                        {t('backup.result.consistency', {
                          consistency: formatCaptureConsistency(summary.consistency)
                        })}
                      </p>
                    )}
                    {summary.warnings.length > 0 && (
                      <div className="warning-box">
                        <h4>{t('backup.result.warnings')}</h4>
                        <ul>
                          {summary.warnings.map((warning, j) => (
                            <li key={j}>{warning}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            <div className="wizard-actions">
              {progress?.imagePath && onViewImage && (
                <button
                  className="btn-secondary"
                  onClick={() => onViewImage(progress.imagePath!)}
                >
                  {t('backup.progress.viewImage')}
                </button>
              )}
              <button className="btn-primary" onClick={onComplete}>
                {t('backup.action.done')}
              </button>
            </div>
          </div>
        );
    }
  };

  return (
    <div className="backup-wizard">
      <div className="wizard-header">
        <h1>{t('backup.title')}</h1>
        <div className="step-indicator">
          <span className={`step ${currentStep === 'select_source' ? 'active' : ''}`}>1</span>
          <span className="step-line" />
          <span className={`step ${currentStep === 'select_destination' ? 'active' : ''}`}>2</span>
          <span className="step-line" />
          <span className={`step ${currentStep === 'options' ? 'active' : ''}`}>3</span>
        </div>
      </div>
      
      {renderStep()}
    </div>
  );
}

interface NetworkShare {
  unc: string;
  name: string;
  kind: 'share' | 'admin';
  reachable: boolean;
  writable: boolean;
  remark?: string;
}

interface NetworkPickerProps {
  onPick: (unc: string) => void;
}

function NetworkPicker({ onPick }: NetworkPickerProps) {
  const { t } = useI18n();
  const [machines, setMachines] = useState<{ name: string; addresses: string[] }[]>([]);
  const [loading, setLoading] = useState(true);
  const [openHost, setOpenHost] = useState<string | null>(null);
  const [sharesByHost, setSharesByHost] = useState<Map<string, NetworkShare[]>>(new Map());
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    window.electronAPI
      .networkDiscover()
      .then((res) => {
        if (alive) setMachines(res.machines ?? []);
      })
      .catch((e: unknown) => {
        if (alive) setError(e instanceof Error ? e.message : t('backup.network.discoveryFailed'));
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
    // Discovery is mount-only: a catalog change must not re-scan the network.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggleHost = async (host: string) => {
    if (openHost === host) {
      setOpenHost(null);
      return;
    }
    setOpenHost(host);
    if (sharesByHost.has(host)) return;
    try {
      const res = await window.electronAPI.networkShares(host);
      setSharesByHost((m) => {
        const next = new Map(m);
        next.set(host, res.shares ?? []);
        return next;
      });
    } catch {
      // ignore
    }
  };

  return (
    <div className="network-picker">
      {loading && <div className="table-empty">{t('backup.network.scanning')}</div>}
      {error && (
        <div className="error-message">
          <p>{error}</p>
        </div>
      )}
      {!loading && machines.length === 0 && (
        <div className="table-empty">
          {t('backup.network.emptyBefore')}
          <code>smb://host/share</code>
          {t('backup.network.emptyAfter')}
        </div>
      )}
      {machines.map((m) => (
        <div key={m.name} className="net-machine">
          <button className="net-machine-head" onClick={() => void toggleHost(m.name)}>
            <span className="net-machine-name">{m.name}</span>
            <span className="net-caret">{openHost === m.name ? '▾' : '▸'}</span>
          </button>
          {openHost === m.name && (
            <div className="net-shares">
              {(sharesByHost.get(m.name) ?? []).map((s) => (
                <div key={s.unc} className="net-share">
                  <code className="net-share-unc">{s.unc}</code>
                  <button
                    className="btn-secondary btn-small"
                    onClick={() => onPick(s.unc)}
                    disabled={!s.reachable && !s.writable}
                  >
                    {t('backup.action.use')}
                  </button>
                </div>
              ))}
              {!(sharesByHost.get(m.name) ?? []).length && (
                <div className="table-empty">{t('backup.network.noShares')}</div>
              )}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

export default BackupWizard;
