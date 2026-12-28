import { useState, useEffect, useRef, useCallback } from 'react';
import { PassphraseInput } from './PassphraseInput';
import { HardwareAdaptFields } from './HardwareAdaptFields';
import { restorePassphraseOption } from '../lib/restore-passphrase';
import {
  defaultHardwareAdaptForm,
  hardwareAdaptPayload,
  type HardwareAdaptForm
} from '../lib/hardware-adapt';
import {
  buildRestoreTargetLayout,
  friendlyRestorePlacementError,
  needsExplicitPlacement,
  parseByteOffset
} from '../lib/restore-placement';
import { useI18n } from '../lib/i18n/I18nProvider';
import type { MessageKey } from '../lib/i18n/catalog';
import DestinationPicker from './DestinationPicker';

/** VHD/VHDX target state shared by the target step, preflight and start. */
function virtualDiskFormatFromPath(p: string): 'vhd' | 'vhdx' {
  return /\.vhdx$/i.test(p) ? 'vhdx' : 'vhd';
}

interface RestoreWizardProps {
  onComplete: () => void;
  initialImagePath?: string;
  mode?: 'restore' | 'clone';
}

/** Payload of the 'cloud-download-progress' event. */
interface CloudDownloadProgress {
  file: string;
  fileIndex: number;
  fileCount: number;
  fileBytesDone: number;
  fileBytesTotal: number;
  bytesDone: number;
  bytesTotal: number;
}

/** Payload of the 'restore-progress' event (mapRestoreJobProgress in main). */
interface RestoreProgress {
  phase: 'preparing' | 'reading_image' | 'restoring' | 'completed' | 'error';
  percentComplete: number;
  bytesProcessed: number;
  totalBytes: number;
  speed: number;
  estimatedTimeRemaining: number;
  currentPartition: string;
}

/** Image summary returned by the get-image-info IPC (summarizeImage in main):
 *  the fields this wizard reads. */
interface ImageInfo {
  totalSize: number;
  partitions: Array<{
    index: number;
    size: number;
    fsType: string;
    offsetOnDisk: number;
  }>;
  backupDate: string;
  encrypted: boolean;
  encryptionAlgorithm?: string;
  incremental: boolean;
  baseImagePath?: string;
}

interface DiskInfo {
  index: number;
  model: string;
  size: number;
  partitions: Array<{
    diskIndex: number;
    partitionIndex: number;
    driveLetter: string | null;
    label: string;
    fsType: string;
    size: number;
    usedSpace: number;
    isSystem: boolean;
    isBoot: boolean;
  }>;
}

interface PreflightResult {
  ok: boolean;
  error?: string;
  requiredBytes?: number;
  targetDiskBytes?: number;
  targetDiskModel?: string;
  targetDiskPartitionCount?: number;
  targets?: Array<{ partitionIndex: number; offset: number; size: number }>;
  shrinkInfo?: Array<{
    partitionIndex: number;
    currentBytes: number;
    targetBytes: number;
    minTargetBytes: number;
    minTargetClusters: number;
    usedClusters: number;
    clusterSize: number;
  }>;
  writeTableScheme?: string | null;
  warnings?: string[];
  sameDisk?: boolean;
  encrypted?: boolean;
  passphraseRequired?: boolean;
  unlockRequired?: boolean;
  lockedLetter?: string;
  targetIsSystemDisk?: boolean;
  targetsIncludeSystemVolume?: boolean;
  targetFileExists?: boolean;
}

interface RestoreResultSummary {
  targetsRestored?: number;
  bytesWritten?: number;
  durationMs?: number;
  warnings?: string[];
  freeBlocksCleared?: number;
  drill?: { ok: boolean; failures?: string[] };
  sourceConsistency?: {
    mode: string;
    adapter?: string;
    livePartitions?: number;
  };
  hardwareAdapt?: {
    ok: boolean;
    error?: string;
    drivers?: Array<{ path: string; ok: boolean }>;
    warnings?: string[];
  };
}

function formatSourceConsistency(consistency: {
  mode: string;
  adapter?: string;
  livePartitions?: number;
}): string {
  const label =
    consistency.mode === 'snapshot-adapter'
      ? `snapshot-adapter:${consistency.adapter ?? 'unknown'}`
      : consistency.mode;
  return consistency.livePartitions && consistency.livePartitions > 0
    ? `${label} (${consistency.livePartitions} live)`
    : label;
}

type WizardStep = 'select_image' | 'select_target' | 'options' | 'progress' | 'complete' | 'error';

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
    case 'reading_image':
      return t('restore.phase.readingImage');
    case 'restoring':
      return t('restore.phase.writingTarget');
    case 'completed':
      return t('restore.phase.completed');
    case 'error':
      return t('restore.phase.failed');
    default:
      return t('restore.phase.preparing');
  }
}

function RestoreWizard({ onComplete, initialImagePath, mode = 'restore' }: RestoreWizardProps) {
  const { t } = useI18n();
  const isClone = mode === 'clone';
  const [currentStep, setCurrentStep] = useState<WizardStep>('select_image');
  const [imagePath, setImagePath] = useState(initialImagePath ?? '');
  const [imageInfo, setImageInfo] = useState<ImageInfo | null>(null);
  const [disks, setDisks] = useState<DiskInfo[]>([]);
  const [disksLoading, setDisksLoading] = useState(true);
  const [targetDiskIndex, setTargetDiskIndex] = useState<number | null>(null);
  const [targetKind, setTargetKind] = useState<'disk' | 'vhd' | 'file'>('disk');
  const [vhdPath, setVhdPath] = useState('');
  const [targetFilePath, setTargetFilePath] = useState('');
  const [vhdSizeGb, setVhdSizeGb] = useState(16);
  const [vhdType, setVhdType] = useState<'dynamic' | 'fixed'>('dynamic');
  const vhdSizeEdited = useRef(false);
  const [targetPartitions, setTargetPartitions] = useState<number[]>([]);
  // Per-partition target size in GB (string so an empty field means "keep the
  // captured size"). A smaller value shrinks the NTFS filesystem on restore.
  const [partitionSizesGb, setPartitionSizesGb] = useState<Record<number, string>>({});
  // Byte offset for images that do not record where the partition lived on the
  // source disk. Empty is deliberate: never silently treat "unknown" as 0.
  const [placementOffsets, setPlacementOffsets] = useState<Record<number, string>>({});
  const [applyDeltas, setApplyDeltas] = useState(true);
  const [clearFreeSpace, setClearFreeSpace] = useState(true);
  const [restoreMode, setRestoreMode] = useState<'full' | 'delta-exact' | 'delta-ntfs'>('full');
  const [adaptForm, setAdaptForm] = useState<HardwareAdaptForm>(() => defaultHardwareAdaptForm());
  const [passphrase, setPassphrase] = useState('');
  // Debounced value actually sent to the image reader/preflight. Typing must
  // not derive a 262k-iteration key or swap out the input on every character.
  const [appliedPassphrase, setAppliedPassphrase] = useState('');
  const [preflight, setPreflight] = useState<PreflightResult | null>(null);
  const [preflightLoading, setPreflightLoading] = useState(false);
  const [acknowledge, setAcknowledge] = useState(false);
  // The "this is the disk Windows runs from" block is a choice; the
  // boot-from-media option expands its steps on demand.
  const [showMediaSteps, setShowMediaSteps] = useState(false);
  // BitLocker unlock box (shown when preflight reports the image's volume is
  // locked). Bumping the nonce re-runs the preflight after a successful unlock.
  const [unlockPassword, setUnlockPassword] = useState('');
  const [unlockBusy, setUnlockBusy] = useState(false);
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [unlockNotice, setUnlockNotice] = useState<string | null>(null);
  const [preflightNonce, setPreflightNonce] = useState(0);
  const [progress, setProgress] = useState<RestoreProgress | null>(null);
  const [restoreResult, setRestoreResult] = useState<RestoreResultSummary | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  // Cloud fetch: the URI downloads into an opbs-restore-* temp dir and the
  // staged local path feeds the normal flow. A ref (not state) holds the
  // staged path so the unmount cleanup always sees the current value.
  const [cloudUri, setCloudUri] = useState('');
  const [cloudFetching, setCloudFetching] = useState(false);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [cloudProgress, setCloudProgress] = useState<CloudDownloadProgress | null>(null);
  const [stagedFrom, setStagedFrom] = useState<string | null>(null);
  const stagedRef = useRef<string | null>(null);

  // Restore after reboot into recovery: when the target is the live system
  // disk the in-Windows restore stays hard-blocked, but the same restore can
  // be staged to run automatically after a one-shot reboot into WinRE. The
  // one-shot boot entry fires on the NEXT restart (any restart) with a
  // 10-second cancel window at boot.
  const [recoveryPhase, setRecoveryPhase] = useState<'idle' | 'staging' | 'staged' | 'restarting'>('idle');
  const [recoveryProgress, setRecoveryProgress] = useState<string | null>(null);
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  const [recoveryBitLocker, setRecoveryBitLocker] = useState(false);
  const [recoveryPanelOpen, setRecoveryPanelOpen] = useState(true);

  const releaseStaged = () => {
    const staged = stagedRef.current;
    if (staged) {
      stagedRef.current = null;
      setStagedFrom(null);
      void window.electronAPI.releaseStagedImage(staged).catch(() => {});
    }
  };

  useEffect(() => {
    const cleanup = window.electronAPI.onRestoreProgress((p: RestoreProgress) => {
      setProgress(p);
    });
    return cleanup;
  }, []);

  useEffect(() => {
    const cleanup = window.electronAPI.onCloudDownloadProgress((p) => setCloudProgress(p));
    return cleanup;
  }, []);

  // Live staging steps streamed from the elevated staging script (same shape
  // as the media build's onMediaProgress lines). The message is replaced, not
  // appended — setState in the effect body would be a cascading-render hazard.
  useEffect(() => {
    if (recoveryPhase !== 'staging') return;
    const off = window.electronAPI.onRecoveryProgress?.((p) => setRecoveryProgress(p?.message ?? ''));
    return () => off?.();
  }, [recoveryPhase]);

  // Leaving the wizard drops any staged temp copy (restore completion and
  // image replacement release earlier; this is the safety net).
  useEffect(() => {
    return () => {
      const staged = stagedRef.current;
      if (staged) void window.electronAPI.releaseStagedImage(staged).catch(() => {});
    };
  }, []);

  useEffect(() => {
    let alive = true;
    window.electronAPI
      .getDisks()
      .then((list) => {
        if (alive) setDisks(list ?? []);
      })
      .catch(() => {
        if (alive) setDisks([]);
      })
      .finally(() => {
        if (alive) setDisksLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  // A new image (including one opened from a file association) starts with a
  // clean passphrase; never apply the previous image's secret to it.
  useEffect(() => {
    if (!initialImagePath) return;
    let alive = true;
    void Promise.resolve().then(() => {
      if (alive) {
        setPassphrase('');
        setAppliedPassphrase('');
        setPartitionSizesGb({});
        setPlacementOffsets({});
        setAdaptForm(defaultHardwareAdaptForm());
      }
    });
    return () => {
      alive = false;
    };
  }, [initialImagePath]);

  // Only a settled passphrase is sent to the image reader/preflight. This is
  // deliberately debounced: the Reflect 8 key derivation is 262,144 PBKDF2
  // iterations, and re-running it per character both stalls typing and makes
  // the controlled input appear to reset. Enter applies it immediately.
  useEffect(() => {
    let alive = true;
    if (!imagePath) {
      void Promise.resolve().then(() => {
        if (alive) setAppliedPassphrase('');
      });
      return () => {
        alive = false;
      };
    }
    const trimmed = passphrase.trim();
    const timer = setTimeout(() => {
      if (alive) setAppliedPassphrase((current) => (current === trimmed ? current : trimmed));
    }, 500);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [imagePath, passphrase]);

  // A new image invalidates the previous summary (the path-changing handlers
  // clear it explicitly). A wrong passphrase must NOT blank it — that would
  // lose the partition list while the user corrects the field — so the fetch
  // below keeps the last good summary on failure.
  useEffect(() => {
    if (!imagePath) return;
    window.electronAPI
      .getImageInfo(imagePath, appliedPassphrase || undefined)
      .then((info: ImageInfo) => {
        setImageInfo(info);
        // Offer a virtual disk big enough for the whole image until the user
        // types their own size.
        if (!vhdSizeEdited.current && Array.isArray(info?.partitions)) {
          let end = 0;
          for (const p of info.partitions) {
            end = Math.max(end, (p.offsetOnDisk ?? 0) + p.size);
          }
          const bytes = Math.ceil((end + 1048576) / 1048576) * 1048576;
          setVhdSizeGb(Math.max(1, Math.ceil(bytes / 1073741824)));
        }
      })
      .catch(() => {
        /* keep the last good summary — a wrong passphrase must not blank it */
      });
  }, [imagePath, appliedPassphrase]);

  // Per-partition size and explicit-offset fields become a targetLayout
  // override. Normal restores emit no override at all; only an explicitly
  // supplied offset can move an image that recorded no source placement.
  const buildTargetLayout = useCallback(
    () =>
      buildRestoreTargetLayout({
        partitions: imageInfo?.partitions ?? [],
        targetPartitions,
        partitionSizesGb,
        placementOffsets
      }),
    [imageInfo, targetPartitions, partitionSizesGb, placementOffsets]
  );

  const placementNeeded = needsExplicitPlacement(imageInfo?.partitions ?? [], targetPartitions);

  // Dry-run the restore whenever the target selection changes so the user sees
  // the data-loss warning and passphrase requirement BEFORE anything starts.
  useEffect(() => {
    let alive = true;
    const run = () => {
      const ready =
        targetKind === 'disk'
          ? targetDiskIndex !== null
          : targetKind === 'vhd'
            ? vhdPath.trim() !== ''
            : targetFilePath.trim() !== '';
      if (imagePath && ready && targetPartitions.length > 0) {
        setPreflightLoading(true);
        setAcknowledge(false);
        setUnlockNotice(null);
        setUnlockError(null);
        const targetLayout = buildTargetLayout();
        window.electronAPI
          .restorePreflight({
            imagePath,
            targetPartitions,
            applyDeltas,
            // The dry run must unlock the image with the same settled
            // passphrase as the real restore, or Continue stays stuck.
            ...restorePassphraseOption(appliedPassphrase),
            // A customized size or explicit offset moves the partition table,
            // so the layout must be acknowledged — the wizard surfaces that
            // as the destructive ack. Preflight is a dry run, but the same-disk
            // flag is required to let it report (rather than refuse) that case.
            ...(targetLayout
              ? { targetLayout, acknowledgeLayout: true, acknowledgeSameDisk: true }
              : {}),
            ...(targetKind === 'vhd'
              ? {
                  targetVirtualDisk: {
                    path: vhdPath.trim(),
                    virtualSize: Math.round(vhdSizeGb * 1024 ** 3),
                    format: virtualDiskFormatFromPath(vhdPath.trim()),
                    type: vhdType
                  }
                }
              : targetKind === 'file'
                ? { targetFile: targetFilePath.trim() }
                : { targetDiskIndex })
          })
          .then((res) => {
            if (alive) setPreflight(res);
          })
          .catch((e: unknown) => {
            if (alive) setPreflight({ ok: false, error: e instanceof Error ? e.message : t('restore.error.preflightFailed') });
          })
          .finally(() => {
            if (alive) setPreflightLoading(false);
          });
      } else {
        setPreflight(null);
      }
    };
    Promise.resolve().then(() => {
      if (alive) run();
    });
    return () => {
      alive = false;
    };
    // Preflight depends on the wizard inputs, not the message catalog; including
    // `t` would re-probe the target whenever translations change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    imagePath,
    targetDiskIndex,
    targetPartitions,
    buildTargetLayout,
    applyDeltas,
    preflightNonce,
    targetKind,
    vhdPath,
    vhdSizeGb,
    vhdType,
    appliedPassphrase
  ]);

  // Unlock the image's BitLocker-locked volume with a recovery password, then
  // re-run the preflight inside the same step (one UAC prompt on Windows).
  const handleUnlockVolume = async () => {
    const letter = preflight?.lockedLetter;
    if (!letter || !unlockPassword.trim()) return;
    setUnlockBusy(true);
    setUnlockError(null);
    try {
      const result = await window.electronAPI.bitlockerUnlock(letter, unlockPassword.trim());
      if (result.ok) {
        setUnlockPassword('');
        setUnlockNotice(t('restore.preflight.unlockNotice', { letter }));
        setPreflightNonce((n) => n + 1);
      } else {
        setUnlockError(result.error);
      }
    } catch (e) {
      setUnlockError(e instanceof Error ? e.message : String(e));
    } finally {
      setUnlockBusy(false);
    }
  };

  const handleFetchCloud = async () => {
    const uri = cloudUri.trim();
    if (!uri || cloudFetching) return;
    setCloudFetching(true);
    setCloudError(null);
    setCloudProgress(null);
    releaseStaged();
    try {
      const result = await window.electronAPI.fetchCloudImage(uri);
      if (result?.ok && result.imagePath) {
        stagedRef.current = result.imagePath;
        setStagedFrom(uri);
        setImageInfo(null);
        setPassphrase('');
        setAppliedPassphrase('');
        setPartitionSizesGb({});
        setPlacementOffsets({});
        setAdaptForm(defaultHardwareAdaptForm());
        setImagePath(result.imagePath);
        setCloudProgress(null);
      } else {
        setCloudError(result?.error ?? t('restore.error.downloadFailed'));
      }
    } catch (error) {
      setCloudError(error instanceof Error ? error.message : String(error));
    } finally {
      setCloudFetching(false);
    }
  };

  const handleSelectImage = async () => {
    const path = await window.electronAPI.selectFile({
      filters: [
        { name: t('restore.filter.allSupported'), extensions: ['opbs', 'mrimgx', 'mrimg'] },
        { name: t('restore.filter.backupImages'), extensions: ['opbs'] },
        { name: t('restore.filter.macrium'), extensions: ['mrimgx', 'mrimg'] },
        { name: t('restore.filter.allFiles'), extensions: ['*'] }
      ]
    });
    
    if (path) {
      releaseStaged();
      setImageInfo(null);
      setPassphrase('');
      setAppliedPassphrase('');
      setPartitionSizesGb({});
      setPlacementOffsets({});
      setAdaptForm(defaultHardwareAdaptForm());
      setImagePath(path);
    }
  };

  const handleSelectVhd = async () => {
    const p = await window.electronAPI.selectSaveFile({
      name: vhdPath || 'restore-target.vhdx',
      filters: [{ name: t('restore.filter.virtualDisks'), extensions: ['vhdx', 'vhd'] }]
    });
    if (p) setVhdPath(p);
  };

  const handleSelectTargetFile = async () => {
    const p = await window.electronAPI.selectSaveFile({
      name: targetFilePath || 'restore-target.img',
      filters: [{ name: t('restore.filter.allFiles'), extensions: ['img', 'raw', 'dd'] }]
    });
    if (p) setTargetFilePath(p);
  };

  const targetReady =
    targetKind === 'disk'
      ? targetDiskIndex !== null
      : targetKind === 'vhd'
        ? vhdPath.trim() !== ''
        : targetFilePath.trim() !== '';

  // Hardware adaptation (ReDeploy) is offered only when restoring onto a
  // Windows target from Windows: the desktop wizard cannot service the running
  // Windows installation, but offline system restores (other disk, VHD, or
  // after-reboot staging) can inject drivers. Linux never shows this section.
  const windowsTarget =
    !isClone &&
    window.electronAPI.platform === 'win32' &&
    !!imageInfo &&
    targetPartitions.some((index) =>
      imageInfo.partitions.some((p) => p.index === index && /ntfs/i.test(p.fsType ?? ''))
    );

  // Enter (or the Check button) skips the debounce for users who have already
  // finished typing and want the preflight to run now.
  const applyPassphraseNow = () => setAppliedPassphrase(passphrase.trim());

  const handleStartRestore = async () => {
    setCurrentStep('progress');
    setRestoreResult(null);
    setRestoreError(null);

    try {
      const targetLayout = buildTargetLayout();
      const hardwareAdapt = windowsTarget ? hardwareAdaptPayload(adaptForm) : undefined;
      const result = (await window.electronAPI.startRestore({
        imagePath,
        targetPartitions,
        verifyBeforeWrite: true,
        applyDeltas,
        restoreMode,
        clearFreeSpace,
        ...(targetLayout
          ? { targetLayout, acknowledgeLayout: true, acknowledgeSameDisk: true }
          : {}),
        ...(hardwareAdapt ? { hardwareAdapt } : {}),
        ...(targetKind === 'vhd'
          ? {
              targetVirtualDisk: {
                path: vhdPath.trim(),
                virtualSize: Math.round(vhdSizeGb * 1024 ** 3),
                format: virtualDiskFormatFromPath(vhdPath.trim()),
                type: vhdType
              }
            }
          : targetKind === 'file'
            ? { targetFile: targetFilePath.trim() }
            : { targetDiskIndex: targetDiskIndex! }),
        ...restorePassphraseOption(appliedPassphrase)
      })) as RestoreResultSummary | undefined;
      if (stagedRef.current) {
        // Restore finished — the staged temp copy has served its purpose.
        releaseStaged();
        setImagePath('');
        setImageInfo(null);
      }
      setRestoreResult(result ?? null);
      setCurrentStep('complete');
    } catch (error) {
      console.error('Restore failed:', error);
      setRestoreError(error instanceof Error ? error.message : String(error));
      setCurrentStep('error');
    }
  };

  // Stage the restore to run after a one-shot reboot into the recovery
  // environment — the escape hatch for the live-system-disk hard block. The
  // payload mirrors handleStartRestore's start config (only the core fields
  // the bridge accepts), including explicit placement, and always acknowledges
  // the same-disk overwrite.
  const handleStageForRecovery = async () => {
    if (targetDiskIndex === null || recoveryPhase !== 'idle') return;
    setRecoveryPhase('staging');
    setRecoveryError(null);
    setRecoveryProgress(null);
    setRecoveryBitLocker(false);
    setRecoveryPanelOpen(true);
    try {
      const targetLayout = buildTargetLayout();
      const hardwareAdapt = windowsTarget ? hardwareAdaptPayload(adaptForm) : undefined;
      const result = await window.electronAPI.recoveryStage({
        imagePath,
        targetDiskIndex,
        targetPartitions,
        verifyBeforeWrite: true,
        clearFreeSpace,
        restoreMode,
        ...restorePassphraseOption(appliedPassphrase),
        ...(targetLayout ? { targetLayout, acknowledgeLayout: true } : {}),
        ...(hardwareAdapt ? { hardwareAdapt } : {}),
        acknowledgeSameDisk: true
      });
      if (result.ok) {
        setRecoveryBitLocker(!!result.bitLockerSuspended);
        setRecoveryPhase('staged');
      } else {
        setRecoveryError(result.error ?? t('restore.error.stagingFailed'));
        setRecoveryPhase('idle');
      }
    } catch (error) {
      setRecoveryError(error instanceof Error ? error.message : String(error));
      setRecoveryPhase('idle');
    }
  };

  const handleRecoveryReboot = async () => {
    setRecoveryPhase('restarting');
    try {
      const result = await window.electronAPI.recoveryReboot();
      if (!result.ok) {
        setRecoveryError(result.error ?? t('restore.error.restartFailed'));
        setRecoveryPhase('staged');
      }
    } catch (error) {
      setRecoveryError(error instanceof Error ? error.message : String(error));
      setRecoveryPhase('staged');
    }
  };

  // Cancel the staged restore (removes the one-shot boot entry). Only returns
  // to the normal panel when the cleanup actually succeeded — a failed cancel
  // must not pretend the staged restore is gone.
  const handleCancelStagedRestore = async () => {
    try {
      const result = await window.electronAPI.recoveryCleanup();
      if (!result.ok) {
        setRecoveryError(result.error ?? t('restore.error.cancelStagedFailed'));
        return;
      }
    } catch (error) {
      setRecoveryError(error instanceof Error ? error.message : String(error));
      return;
    }
    setRecoveryPhase('idle');
    setRecoveryProgress(null);
    setRecoveryError(null);
    setRecoveryPanelOpen(true);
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

  const destructiveAckNeeded =
    !!preflight && preflight.ok &&
    (!!preflight.writeTableScheme || !!preflight.sameDisk ||
      !!preflight.targetFileExists ||
      (preflight.targetDiskPartitionCount ?? 0) > 0);

  // Hard stop: restoring into the live system/boot/SystemDrive volume is
  // impossible from inside the OS. Those volumes must be dismounted before we
  // raw-write them, and the ones Windows is running from can't be (AUTOCHK/
  // Explorer hold them) — the write fails with ERROR_ACCESS_DENIED, often
  // after partially touching the disk. Matched per-target (by offset), so
  // restoring a data partition that shares the system disk stays allowed.
  // Direct the user to bootable recovery media instead.
  const systemDiskBlocked = targetKind === 'disk' && !!preflight?.targetsIncludeSystemVolume;

  const canStart =
    !!preflight &&
    preflight.ok &&
    targetReady &&
    !systemDiskBlocked &&
    !(imageInfo?.encrypted && !appliedPassphrase.trim()) &&
    (!destructiveAckNeeded || acknowledge);

  // The engine keeps exact error text for the CLI; the wizard shows guidance
  // that points at the placement controls instead of leaking CLI syntax.
  const friendlyPreflightError = friendlyRestorePlacementError(preflight?.error);

  // Why the button is unavailable, in words. A disabled button with no
  // explanation is a dead end — it looks like the app is broken.
  const startBlockedReason = !preflight
    ? t('restore.blocked.waiting')
    : !preflight.ok
      ? (friendlyPreflightError ??
        preflight.error ??
        t('restore.error.planCannotRun'))
      : !targetReady
        ? t('restore.blocked.chooseTarget')
        : imageInfo?.encrypted && !appliedPassphrase.trim()
          ? t('restore.blocked.enterPassphrase')
          : destructiveAckNeeded && !acknowledge
            ? t('restore.blocked.acknowledge')
            : t('restore.blocked.generic');

  const renderStep = () => {
    switch (currentStep) {
      case 'select_image':
        return (
          <div className="wizard-step">
            <h2>{t('restore.step.selectImage')}</h2>
            
            <div className="image-selector">
              <div className="current-path">
                <label>{t('restore.image.label')}</label>
                <div className="path-input">
                  <input
                    type="text"
                    value={imagePath}
                    readOnly
                    placeholder={t('restore.image.selectPlaceholder')}
                  />
                  <button onClick={handleSelectImage}>{t('restore.action.browse')}</button>
                </div>
              </div>

              <div className="current-path">
                <label>{t('restore.image.cloudLabel')}</label>
                <DestinationPicker
                  value={cloudUri}
                  onChange={setCloudUri}
                  allowLocal={false}
                  disabled={cloudFetching}
                  placeholder="s3://bucket/prefix/image.opbs"
                  rightSlot={
                    <button onClick={handleFetchCloud} disabled={cloudFetching || !cloudUri.trim()}>
                      {cloudFetching ? t('restore.image.fetching') : t('restore.image.fetch')}
                    </button>
                  }
                />
              </div>
              {cloudError && <p className="warning-text">{cloudError}</p>}
              {cloudFetching && cloudProgress && (
                <p>
                  {t('restore.image.downloading', {
                    file: cloudProgress.file,
                    fileIndex: cloudProgress.fileIndex,
                    fileCount: cloudProgress.fileCount,
                    percent:
                      cloudProgress.bytesTotal > 0
                        ? Math.round((cloudProgress.bytesDone / cloudProgress.bytesTotal) * 100)
                        : 0,
                    done: formatSize(cloudProgress.bytesDone),
                    total: formatSize(cloudProgress.bytesTotal)
                  })}
                </p>
              )}
              {stagedFrom && !cloudFetching && (
                <p>{t('restore.image.staged', { stagedFrom })}</p>
              )}
              
              {imageInfo && (
                <div className="image-info">
                  <h3>{t('restore.image.infoTitle')}</h3>
                  <ul>
                    <li>{t('restore.image.totalSize', { size: formatSize(imageInfo.totalSize) })}</li>
                    <li>{t('restore.image.partitions', { count: imageInfo.partitions.length })}</li>
                    <li>
                      {t('restore.image.backupDate', {
                        date: new Date(imageInfo.backupDate).toLocaleDateString()
                      })}
                    </li>
                    <li>
                      {imageInfo.incremental
                        ? t('restore.image.typeIncremental', {
                            base: imageInfo.baseImagePath
                              ? t('restore.image.baseSuffix', {
                                  name: imageInfo.baseImagePath.split(/[\\/]/).pop() ?? ''
                                })
                              : ''
                          })
                        : t('restore.image.typeFull')}
                    </li>
                    <li>
                      {t('restore.image.encryption', {
                        value: imageInfo.encrypted
                          ? imageInfo.encryptionAlgorithm ?? t('restore.state.aes')
                          : t('restore.state.none')
                      })}
                    </li>
                  </ul>
                </div>
              )}
            </div>
            
            <div className="wizard-actions">
              <button className="btn-secondary" onClick={onComplete}>{t('restore.action.cancel')}</button>
              <button
                className="btn-primary"
                disabled={!imagePath || !imageInfo}
                onClick={() => setCurrentStep('select_target')}
              >
                {t('restore.action.next')}
              </button>
            </div>
          </div>
        );
        
      case 'select_target':
        return (
          <div className="wizard-step">
            <h2>
              {targetKind === 'vhd'
                ? t('restore.step.selectTargetVirtualDisk')
                : t('restore.step.selectTargetDisk')}
            </h2>

            <div className="target-disk-selector">
              {!isClone && (
                <div className="target-kind-toggle">
                  <label className={`target-kind-option ${targetKind === 'disk' ? 'selected' : ''}`}>
                    <input
                      type="radio"
                      name="target-kind"
                      checked={targetKind === 'disk'}
                      onChange={() => setTargetKind('disk')}
                    />
                    {t('restore.target.physicalDisk')}
                  </label>
                  <label className={`target-kind-option ${targetKind === 'vhd' ? 'selected' : ''}`}>
                    <input
                      type="radio"
                      name="target-kind"
                      checked={targetKind === 'vhd'}
                      onChange={() => setTargetKind('vhd')}
                    />
                    {t('restore.target.virtualDisk')}
                  </label>
                  <label className={`target-kind-option ${targetKind === 'file' ? 'selected' : ''}`}>
                    <input
                      type="radio"
                      name="target-kind"
                      checked={targetKind === 'file'}
                      onChange={() => setTargetKind('file')}
                    />
                    {t('restore.target.imageFile')}
                  </label>
                </div>
              )}
              <p className="warning-text">
                {targetKind === 'vhd'
                  ? t('restore.target.warningVirtual')
                  : t('restore.target.warningDisk')}
              </p>

              {targetKind === 'disk' &&
                (disksLoading ? (
                  <div className="loading">{t('restore.target.loading')}</div>
                ) : (
                  <div className="disk-list">
                    {disks.map((disk) => (
                      <div
                        key={disk.index}
                        className={`disk-card ${targetDiskIndex === disk.index ? 'selected' : ''}`}
                        onClick={() => {
                          setTargetDiskIndex(disk.index);
                          setTargetPartitions([]);
                          setAcknowledge(false);
                        }}
                      >
                        <h3>{disk.model}</h3>
                        <p>{t('restore.target.size', { size: formatSize(disk.size) })}</p>
                        <p>{t('restore.target.partitions', { count: disk.partitions.length })}</p>
                      </div>
                    ))}
                  </div>
                ))}

              {targetKind === 'vhd' && (
                <div className="vhd-target">
                  <div className="current-path">
                    <label>{t('restore.target.vhdFileLabel')}</label>
                    <div className="path-input">
                      <input
                        type="text"
                        value={vhdPath}
                        placeholder="D:\VMs\restore-target.vhdx"
                        onChange={(e) => setVhdPath(e.target.value)}
                      />
                      <button onClick={() => void handleSelectVhd()}>{t('restore.action.browse')}</button>
                    </div>
                  </div>
                  <div className="vhd-options">
                    <div className="option-group">
                      <label>{t('restore.target.sizeLabel')}</label>
                      <input
                        type="number"
                        min={1}
                        value={vhdSizeGb}
                        onChange={(e) => {
                          vhdSizeEdited.current = true;
                          setVhdSizeGb(Math.max(1, Number(e.target.value) || 1));
                        }}
                      />
                    </div>
                    <div className="option-group">
                      <label>{t('restore.target.typeLabel')}</label>
                      <select
                        value={vhdType}
                        onChange={(e) => setVhdType(e.target.value as 'dynamic' | 'fixed')}
                      >
                        <option value="dynamic">{t('restore.target.dynamic')}</option>
                        <option value="fixed">{t('restore.target.fixed')}</option>
                      </select>
                    </div>
                  </div>
                  <p className="field-hint">
                    {t('restore.target.vhdHint')}
                  </p>
                </div>
              )}

              {targetKind === 'file' && (
                <div className="vhd-target">
                  <div className="current-path">
                    <label>{t('restore.target.imageFile')}</label>
                    <div className="path-input">
                      <input
                        type="text"
                        value={targetFilePath}
                        placeholder="D:\Restored\disk.img"
                        onChange={(e) => setTargetFilePath(e.target.value)}
                      />
                      <button onClick={() => void handleSelectTargetFile()}>
                        {t('restore.action.browse')}
                      </button>
                    </div>
                  </div>
                  <p className="field-hint">{t('restore.target.fileHint')}</p>
                </div>
              )}

              {targetReady && (
                <div className="partition-selection">
                  <h3>{t('restore.target.partitionTitle')}</h3>
                  <div className="partition-list">
                    {imageInfo?.partitions.map((partition) => {
                      const selected = targetPartitions.includes(partition.index);
                      const shrink = preflight?.shrinkInfo?.find(
                        (s) => s.partitionIndex === partition.index
                      );
                      return (
                        <div key={partition.index} className="partition-item">
                          <label className="partition-select">
                            <input
                              type="checkbox"
                              checked={selected}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setTargetPartitions([...targetPartitions, partition.index]);
                                } else {
                                  setTargetPartitions(
                                    targetPartitions.filter((p) => p !== partition.index)
                                  );
                                  // Drop the overrides with the selection.
                                  setPartitionSizesGb((prev) => {
                                    const next = { ...prev };
                                    delete next[partition.index];
                                    return next;
                                  });
                                  setPlacementOffsets((prev) => {
                                    const next = { ...prev };
                                    delete next[partition.index];
                                    return next;
                                  });
                                }
                              }}
                            />
                            <span className="partition-info">
                              {t('restore.target.partitionInfo', {
                                index: partition.index,
                                size: formatSize(partition.size),
                                fsType: partition.fsType
                              })}
                            </span>
                          </label>
                          {selected && partition.fsType === 'NTFS' && (
                            <span className="partition-size">
                              <input
                                type="number"
                                min={0}
                                step="any"
                                placeholder={formatSize(partition.size)}
                                title={t('restore.target.partitionSizeTitle')}
                                value={partitionSizesGb[partition.index] ?? ''}
                                onChange={(e) =>
                                  setPartitionSizesGb((prev) => ({
                                    ...prev,
                                    [partition.index]: e.target.value
                                  }))
                                }
                              />
                              <span className="field-hint">{t('restore.target.unitGb')}</span>
                              {shrink && (
                                <span className="field-hint">
                                  {t('restore.target.minSize', {
                                    size: formatSize(shrink.minTargetBytes)
                                  })}
                                </span>
                              )}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {targetReady && placementNeeded && (
                <div className="warning-box">
                  <p>
                    <strong>{t('restore.placement.warningStrong')}</strong>
                    {t('restore.placement.warningBody')}
                  </p>
                  {imageInfo?.partitions
                    .filter(
                      (p) => targetPartitions.includes(p.index) && !(Number(p.offsetOnDisk) > 0)
                    )
                    .map((p) => {
                      const parsed = parseByteOffset(placementOffsets[p.index]);
                      return (
                        <div className="bitlocker-unlock-row" key={p.index}>
                          <label>
                            {t('restore.placement.offsetLabel', { index: p.index })}
                          </label>
                          <input
                            type="text"
                            inputMode="numeric"
                            value={placementOffsets[p.index] ?? ''}
                            placeholder="1048576"
                            aria-label={t('restore.placement.offsetAria', { index: p.index })}
                            onChange={(e) =>
                              setPlacementOffsets((prev) => ({
                                ...prev,
                                [p.index]: e.target.value
                              }))
                            }
                          />
                          <button
                            className="btn-secondary"
                            onClick={() =>
                              setPlacementOffsets((prev) => ({ ...prev, [p.index]: '1048576' }))
                            }
                          >
                            {t('restore.action.useOneMiB')}
                          </button>
                          {parsed !== undefined && (
                            <span className="field-hint">= {formatSize(parsed)}</span>
                          )}
                        </div>
                      );
                    })}
                  <p className="field-hint">
                    {t('restore.placement.hint')}
                  </p>
                </div>
              )}

              {targetReady && targetPartitions.length > 0 && (
                <div className="preflight-panel">
                  {preflight && !preflight.ok && preflight.passphraseRequired ? (
                    <div className="bitlocker-unlock-box">
                      <div className="error-message">
                        <p>
                          {friendlyPreflightError ??
                            preflight.error ??
                            t('restore.preflight.passwordProtected')}
                        </p>
                      </div>
                      <div className="bitlocker-unlock-row">
                        <PassphraseInput
                          compact
                          style={{ flex: 1, minWidth: 240 }}
                          value={passphrase}
                          onChange={setPassphrase}
                          onEnter={applyPassphraseNow}
                          placeholder={t('restore.preflight.imagePassphrase')}
                          ariaLabel={t('restore.preflight.imagePassphrase')}
                        />
                        <button
                          className="btn-primary"
                          onClick={applyPassphraseNow}
                          disabled={preflightLoading || !passphrase.trim()}
                        >
                          {t('restore.action.check')}
                        </button>
                      </div>
                      <p className="field-hint">
                        {preflightLoading
                          ? t('restore.preflight.checkingPassphrase')
                          : t('restore.preflight.passphraseHint')}
                      </p>
                    </div>
                  ) : preflightLoading ? (
                    <p className="field-hint">{t('restore.preflight.checkingTarget')}</p>
                  ) : preflight && !preflight.ok && preflight.unlockRequired ? (
                    <div className="bitlocker-unlock-box">
                      <div className="error-message">
                        <p>{friendlyPreflightError ?? preflight.error}</p>
                      </div>
                      {unlockNotice && (
                        <div className="warning-box">
                          <p>{unlockNotice}</p>
                        </div>
                      )}
                      <div className="bitlocker-unlock-row">
                        <PassphraseInput
                          compact
                          style={{ flex: 1, minWidth: 240 }}
                          value={unlockPassword}
                          onChange={setUnlockPassword}
                          placeholder={t('restore.preflight.recoveryPassword', {
                            letter: preflight.lockedLetter ?? ''
                          })}
                          ariaLabel={t('restore.preflight.recoveryPasswordAria', {
                            letter: preflight.lockedLetter ?? ''
                          })}
                          disabled={unlockBusy}
                          onEnter={() => void handleUnlockVolume()}
                        />
                        <button
                          className="btn-primary"
                          onClick={() => void handleUnlockVolume()}
                          disabled={unlockBusy || !unlockPassword.trim()}
                        >
                          {unlockBusy
                            ? t('restore.preflight.unlocking')
                            : t('restore.preflight.unlock')}
                        </button>
                      </div>
                      {unlockError && (
                        <div className="error-message">
                          <p>{unlockError}</p>
                        </div>
                      )}
                      <p className="field-hint">
                        {t('restore.preflight.unlockHint')}
                      </p>
                    </div>
                  ) : preflight && !preflight.ok ? (
                    <div className="error-message">
                      <p>
                        {friendlyPreflightError ??
                          t('restore.error.cannotRestore', { error: String(preflight.error) })}
                      </p>
                    </div>
                  ) : preflight?.ok ? (
                    <>
                      <div className="preflight-grid">
                        <div>
                          <span>{t('restore.preflight.required')}</span>
                          <strong>{formatSize(preflight.requiredBytes ?? 0)}</strong>
                        </div>
                        <div>
                          <span>{t('restore.preflight.targetCapacity')}</span>
                          <strong>{formatSize(preflight.targetDiskBytes ?? 0)}</strong>
                        </div>
                        <div>
                          <span>{t('restore.preflight.target')}</span>
                          <strong>
                            {targetKind === 'vhd'
                              ? preflight.targetDiskModel ?? t('restore.preflight.virtualDiskFallback')
                              : preflight.targetDiskModel ??
                                t('restore.preflight.diskFallback', { index: String(targetDiskIndex) })}
                          </strong>
                        </div>
                      </div>
                      {systemDiskBlocked && (
                        <>
                          <div className="error-message">
                            <p>
                              <strong>{t('restore.preflight.systemStrong')}</strong>
                              {t('restore.preflight.systemBody')}
                            </p>
                            <p>
                              <strong>{t('restore.preflight.chooseHow')}</strong>
                            </p>
                            <div className="wizard-actions">
                              <button
                                className="btn-primary"
                                onClick={() => void handleStageForRecovery()}
                                disabled={recoveryPhase !== 'idle'}
                              >
                                {recoveryPhase === 'staging'
                                  ? t('restore.action.staging')
                                  : t('restore.action.restoreAfterReboot')}
                              </button>
                              <button
                                className="btn-secondary"
                                onClick={() => setShowMediaSteps((v) => !v)}
                              >
                                {showMediaSteps
                                  ? t('restore.action.hideMediaSteps')
                                  : t('restore.action.bootFromMedia')}
                              </button>
                            </div>
                            {showMediaSteps && (
                              <ol className="field-hint" style={{ margin: '8px 0 0 18px' }}>
                                <li>
                                  {t('restore.preflight.mediaStep1Before')}
                                  <strong>{t('restore.preflight.mediaStep1Strong')}</strong>
                                  {t('restore.preflight.mediaStep1After')}
                                </li>
                                <li>{t('restore.preflight.mediaStep2')}</li>
                                <li>{t('restore.preflight.mediaStep3')}</li>
                              </ol>
                            )}
                            <div className="wizard-actions">
                              <button
                                className="btn-secondary"
                                onClick={() => setCurrentStep('select_target')}
                              >
                                {t('restore.action.chooseDifferentTarget')}
                              </button>
                            </div>
                          </div>
                          {recoveryPhase === 'staging' && (
                            <>
                              <p className="field-hint">
                                {t('restore.preflight.stagingNote')}
                              </p>
                              {recoveryProgress && <p>{recoveryProgress}</p>}
                            </>
                          )}
                          {(recoveryPhase === 'staged' || recoveryPhase === 'restarting') &&
                            recoveryPanelOpen && (
                              <div className="warning-box">
                                <p>{t('restore.preflight.stagedBody')}</p>
                                {recoveryBitLocker && (
                                  <p>{t('restore.preflight.bitLockerSuspended')}</p>
                                )}
                                {recoveryPhase === 'restarting' && (
                                  <p>{t('restore.preflight.restarting')}</p>
                                )}
                                <div className="wizard-actions">
                                  <button
                                    className="btn-danger"
                                    onClick={() => void handleRecoveryReboot()}
                                    disabled={recoveryPhase === 'restarting'}
                                  >
                                    {t('restore.action.restartNow')}
                                  </button>
                                  <button
                                    className="btn-secondary"
                                    onClick={() => setRecoveryPanelOpen(false)}
                                    disabled={recoveryPhase === 'restarting'}
                                  >
                                    {t('restore.action.restartLater')}
                                  </button>
                                  <button
                                    className="btn-secondary"
                                    onClick={() => void handleCancelStagedRestore()}
                                    disabled={recoveryPhase === 'restarting'}
                                  >
                                    {t('restore.action.cancelStaged')}
                                  </button>
                                </div>
                              </div>
                            )}
                          {recoveryPhase === 'staged' && !recoveryPanelOpen && (
                            <div className="warning-box">
                              <p>{t('restore.preflight.stagedCollapsed')}</p>
                              <div className="wizard-actions">
                                <button
                                  className="btn-secondary"
                                  onClick={() => setRecoveryPanelOpen(true)}
                                >
                                  {t('restore.action.details')}
                                </button>
                                <button
                                  className="btn-secondary"
                                  onClick={() => void handleCancelStagedRestore()}
                                >
                                  {t('restore.action.cancelStaged')}
                                </button>
                              </div>
                            </div>
                          )}
                          {recoveryError && (
                            <div className="error-message">
                              <p>{recoveryError}</p>
                            </div>
                          )}
                        </>
                      )}
                      {(preflight.targetDiskPartitionCount ?? 0) > 0 && !systemDiskBlocked && (
                        <div className="error-message">
                          <p>
                            {t('restore.preflight.partitionCount', {
                              count: preflight.targetDiskPartitionCount ?? 0
                            })}
                            {preflight.writeTableScheme
                              ? t('restore.preflight.overwriteExisting')
                              : t('restore.preflight.partialWrite', {
                                  count:
                                    preflight.targets?.length ??
                                    t('restore.preflight.selectedWord')
                                })}
                          </p>
                        </div>
                      )}
                      {preflight.writeTableScheme && (
                        <div className="error-message">
                          <p>
                            {t('restore.preflight.writeTableScheme', {
                              scheme: preflight.writeTableScheme.toUpperCase()
                            })}
                          </p>
                        </div>
                      )}
                      {preflight.targetFileExists && (
                        <div className="error-message">
                          <p>{t('restore.preflight.targetFileExists')}</p>
                        </div>
                      )}
                      {preflight.sameDisk && (
                        <div className="error-message">
                          <p>{t('restore.preflight.sameDisk')}</p>
                        </div>
                      )}
                      {preflight.passphraseRequired && (
                        <div className="error-message">
                          <p>{t('restore.preflight.encryptedPassphrase')}</p>
                        </div>
                      )}
                      {(preflight.warnings ?? []).map((w, i) => (
                        w.includes('matches the source disk') || w.includes('virtual disk') ? (
                          <div key={i} className="warning-box">
                            <p>{w}</p>
                          </div>
                        ) : null
                      ))}
                    </>
                  ) : null}
                </div>
              )}
            </div>
            
            <div className="wizard-actions">
              <button className="btn-secondary" onClick={() => setCurrentStep('select_image')}>
                {t('restore.action.back')}
              </button>
              <button
                className="btn-primary"
                disabled={!targetReady || targetPartitions.length === 0 || (!!preflight && !preflight.ok) || preflightLoading}
                onClick={() => setCurrentStep('options')}
              >
                {t('restore.action.next')}
              </button>
            </div>
          </div>
        );
        
      case 'options':
        return (
          <div className="wizard-step">
            <h2>{t('restore.step.options')}</h2>
            
            <div className="options-form">
              {imageInfo?.incremental && (
                <div className="option-group">
                  <label className="checkbox-label">
                    <input
                      type="checkbox"
                      checked={applyDeltas}
                      onChange={(e) => setApplyDeltas(e.target.checked)}
                    />
                    {t('restore.options.incremental')}
                  </label>
                </div>
              )}

              <div className="option-group">
                <label>{t('config.restore.mode')}</label>
                <select
                  value={restoreMode}
                  onChange={(e) => setRestoreMode(e.target.value as 'full' | 'delta-exact' | 'delta-ntfs')}
                >
                  <option value="full">{t('config.restore.mode.full')}</option>
                  <option value="delta-exact">{t('config.restore.mode.exact')}</option>
                  <option value="delta-ntfs">{t('config.restore.mode.ntfs')}</option>
                </select>
                <p className="option-note">{t('restore.options.deltaHint')}</p>
              </div>

              <div className="option-group">
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={clearFreeSpace}
                    onChange={(e) => setClearFreeSpace(e.target.checked)}
                  />
                  {t('restore.options.clearFreeSpace')}
                </label>
                <p className="option-note">
                  {t('restore.options.clearHint')}
                </p>
              </div>

              {imageInfo?.encrypted && (
                <div className="option-group">
                  <label>{t('restore.options.passphraseLabel')}</label>
                  <p className="option-note">
                    {appliedPassphrase
                      ? t('restore.options.passphraseChecked')
                      : t('restore.options.passphraseMissing')}
                  </p>
                </div>
              )}

              {windowsTarget && (
                <div className="option-group hardware-adapt-group">
                  <HardwareAdaptFields value={adaptForm} onChange={setAdaptForm} />
                </div>
              )}
            </div>
            
            {destructiveAckNeeded && (
              <div className="acknowledge-box">
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={acknowledge}
                    onChange={(e) => setAcknowledge(e.target.checked)}
                  />
                  {t('restore.ack.full', {
                    detail: targetKind === 'vhd'
                      ? t('restore.ack.virtualDisk')
                      : preflight?.writeTableScheme
                        ? t('restore.ack.writeTable')
                        : t('restore.ack.partitions')
                  })}
                </label>
              </div>
            )}

            <div className="summary">
              <h3>{isClone ? t('restore.summary.cloneTitle') : t('restore.summary.restoreTitle')}</h3>
              <ul>
                <li>{t('restore.summary.sourceImage', { path: imagePath })}</li>
                <li>
                  {t('restore.summary.target', {
                    label:
                      targetKind === 'vhd'
                        ? t('restore.summary.targetVirtualDisk')
                        : targetKind === 'file'
                          ? t('restore.target.imageFile')
                          : t('restore.summary.targetDisk'),
                    target:
                      targetKind === 'vhd'
                        ? vhdPath
                        : targetKind === 'file'
                          ? targetFilePath
                          : preflight?.targetDiskModel ??
                            t('restore.preflight.diskFallback', { index: String(targetDiskIndex) }),
                    size: formatSize(preflight?.targetDiskBytes ?? 0)
                  })}
                </li>
                <li>{t('restore.summary.partitions', { count: targetPartitions.length })}</li>
                <li>
                  {t('restore.summary.requiredSpace', {
                    size: formatSize(preflight?.requiredBytes ?? 0)
                  })}
                </li>
                <li>
                  {t('restore.summary.clearFreeSpace', {
                    value: clearFreeSpace
                      ? t('restore.summary.clearYes')
                      : t('restore.summary.clearNo')
                  })}
                </li>
              </ul>
            </div>
            
            <div className="wizard-actions">
              <button className="btn-secondary" onClick={() => setCurrentStep('select_target')}>
                {t('restore.action.back')}
              </button>
              {systemDiskBlocked ? (
                // The one action that cannot work must not be the one on the
                // button. This is the disk Windows is running from, so a
                // restore from inside Windows is impossible — but the options
                // chosen above still apply, and are carried into the recovery
                // run. (Field report 2026-11-03: "clicking Start Restore does
                // nothing" — it was a disabled button on a screen the wizard
                // let him reach.)
                <button
                  className="btn-primary"
                  onClick={() => {
                    void handleStageForRecovery();
                    // The staging progress and the restart button live on the
                    // previous step's panel; show them rather than sitting here.
                    setCurrentStep('select_target');
                  }}
                  disabled={recoveryPhase !== 'idle'}
                >
                  {recoveryPhase === 'staging'
                    ? t('restore.action.staging')
                    : t('restore.action.restoreAfterReboot')}
                </button>
              ) : (
                <button className="btn-danger" onClick={handleStartRestore} disabled={!canStart}>
                  {isClone ? t('restore.action.startClone') : t('restore.action.startRestore')}
                </button>
              )}
            </div>

            {systemDiskBlocked ? (
              <p className="option-hint" style={{ marginTop: 10 }}>
                {t('restore.system.hintBefore')}
                <strong>{t('restore.system.hintBackStrong')}</strong>
                {t('restore.system.hintAfter')}
              </p>
            ) : (
              !canStart && (
                <p className="option-hint" style={{ marginTop: 10 }}>
                  {startBlockedReason}
                </p>
              )
            )}
          </div>
        );
        
      case 'progress':
        return (
          <div className="wizard-step">
            <h2>
              {isClone ? t('restore.progress.cloneTitle') : t('restore.progress.restoreTitle')}
            </h2>
            
            <div className="progress-container">
              <div className="progress-bar">
                <div
                  className="progress-fill"
                  style={{ width: `${progress?.percentComplete || 0}%` }}
                />
              </div>
              
              <div className="progress-info">
                <p>{t('restore.progress.phase', { phase: phaseLabel(progress?.phase, t) })}</p>
                <p>
                  {t('restore.progress.percent', {
                    percent: Math.round((progress?.percentComplete || 0) * 10) / 10
                  })}
                </p>
                {progress?.currentPartition && (
                  <p>{t('restore.progress.current', { partition: progress.currentPartition })}</p>
                )}
                {(progress?.bytesProcessed ?? 0) > 0 && (progress?.totalBytes ?? 0) > 0 && (
                  <p>
                    {t('restore.progress.bytes', {
                      done: formatSize(progress?.bytesProcessed ?? 0),
                      total: formatSize(progress?.totalBytes ?? 0)
                    })}
                  </p>
                )}
                {(progress?.speed ?? 0) > 0 && (
                  <p>{t('restore.progress.speed', { speed: formatSpeed(progress?.speed ?? 0) })}</p>
                )}
                {(progress?.estimatedTimeRemaining ?? 0) > 0 && (progress?.estimatedTimeRemaining ?? Infinity) < Infinity && (
                  <p>
                    {t('restore.progress.eta', {
                      duration: formatDuration(progress?.estimatedTimeRemaining ?? 0)
                    })}
                  </p>
                )}
                {(progress?.phase === 'restoring' || progress?.phase === 'reading_image') && (
                  <p className="progress-resume-note">
                    {t('restore.progress.lockedNote')}
                  </p>
                )}
              </div>
            </div>
            
            <div className="wizard-actions">
              <button className="btn-danger" onClick={() => window.electronAPI.cancelRestore()}>
                {t('restore.progress.cancel')}
              </button>
            </div>
          </div>
        );
        
      case 'complete': {
        const needsReboot = !!preflight?.targetIsSystemDisk;
        const warnings = restoreResult?.warnings ?? [];
        const drillFailures = restoreResult?.drill?.ok === false ? (restoreResult.drill.failures ?? []) : [];
        return (
          <div className="wizard-step">
            <h2>
              {isClone ? t('restore.complete.cloneTitle') : t('restore.complete.restoreTitle')}
            </h2>

            <div className="success-message">
              <p>
                {isClone
                  ? t('restore.complete.cloneSuccess')
                  : needsReboot
                    ? t('restore.complete.systemSuccess')
                    : t('restore.complete.restoreSuccess')}
              </p>
              {needsReboot ? (
                <p>{t('restore.complete.restartRequired')}</p>
              ) : (
                <p>{t('restore.complete.noRestart')}</p>
              )}
              {typeof restoreResult?.bytesWritten === 'number' && restoreResult.bytesWritten > 0 && (
                <p>
                  {t('restore.complete.wrote', {
                    size: formatSize(restoreResult.bytesWritten),
                    targets:
                      typeof restoreResult.targetsRestored === 'number'
                        ? t('restore.complete.wroteTargets', {
                            count: restoreResult.targetsRestored
                          })
                        : '',
                    duration:
                      typeof restoreResult.durationMs === 'number'
                        ? t('restore.complete.wroteDuration', {
                            seconds: Math.max(1, Math.round(restoreResult.durationMs / 1000))
                          })
                        : ''
                  })}
                </p>
              )}
              {typeof restoreResult?.freeBlocksCleared === 'number' && restoreResult.freeBlocksCleared > 0 && (
                <p>
                  {t('restore.complete.cleared', { count: restoreResult.freeBlocksCleared })}
                </p>
              )}
              {restoreResult?.sourceConsistency && (
                <p>
                  {t('restore.complete.sourceConsistency', {
                    consistency: formatSourceConsistency(restoreResult.sourceConsistency)
                  })}
                </p>
              )}
              {restoreResult?.hardwareAdapt && (
                restoreResult.hardwareAdapt.ok ? (
                  <p className="success-message">
                    {t('adapt.resultOk', {
                      count: restoreResult.hardwareAdapt.drivers?.length ?? 0
                    })}
                  </p>
                ) : (
                  <div className="error-message">
                    <p>
                      {t('adapt.resultFailed', {
                        error: restoreResult.hardwareAdapt.error ?? ''
                      })}
                    </p>
                  </div>
                )
              )}
              {!needsReboot && (
                <p className="warning-text">
                  {t('restore.complete.cacheHint')}
                </p>
              )}
            </div>

            {warnings.length > 0 && (
              <div className="warning-box">
                <h3>{t('restore.complete.warnings')}</h3>
                <ul>
                  {warnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              </div>
            )}

            {drillFailures.length > 0 && (
              <div className="error-message">
                <h3>{t('restore.complete.drillFailures')}</h3>
                <ul>
                  {drillFailures.map((f, i) => (
                    <li key={i}>{f}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="wizard-actions">
              <button className="btn-primary" onClick={onComplete}>
                {t('restore.action.done')}
              </button>
            </div>
          </div>
        );
      }

      case 'error':
        return (
          <div className="wizard-step">
            <h2>{t('restore.failure.title')}</h2>
            <div className="error-message">
              <p>{restoreError ?? t('restore.error.notCompleted')}</p>
            </div>
            <div className="wizard-actions">
              <button className="btn-secondary" onClick={() => setCurrentStep('select_target')}>
                {t('restore.action.back')}
              </button>
              <button className="btn-primary" onClick={onComplete}>
                {t('restore.action.close')}
              </button>
            </div>
          </div>
        );
    }
  };

  return (
    <div className="restore-wizard">
      <div className="wizard-header">
        <h1>{isClone ? t('restore.title.clone') : t('restore.title.restore')}</h1>
        <div className="step-indicator">
          <span className={`step ${currentStep === 'select_image' ? 'active' : ''}`}>1</span>
          <span className="step-line" />
          <span className={`step ${currentStep === 'select_target' ? 'active' : ''}`}>2</span>
          <span className="step-line" />
          <span className={`step ${currentStep === 'options' ? 'active' : ''}`}>3</span>
        </div>
      </div>
      
      {renderStep()}
    </div>
  );
}

export default RestoreWizard;
