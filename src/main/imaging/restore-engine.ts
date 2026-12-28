import * as fs from 'fs';
import * as os from 'os';
import { DiskEnumerator } from '../utils/disk-enumerator';
import {
  readImageInfo,
  deriveImageKey,
  resolveImageChain,
  FLAG_INCREMENTAL,
  FLAG_INCONSISTENT_CAPTURE,
  COMPRESSION_NONE,
  normalizeSourceDiskIdentity,
  CIPHER_NONE
} from './image-format';
import { detectPartitionFilesystem, inferMbrTypes, inferTableTypeGuids } from './fs/file-browse';
import { parseBootSector, readVolumeFlags, dirtyVolumeWarning } from './fs/ntfs';
import { ntfsShrinkMinimum, type NtfsShrinkMinimum } from './fs/ntfs-shrink';
import { fat32ShrinkMinimum, type Fat32ShrinkMinimum } from './fs/fat32-shrink';
import { detectFatType } from './fs/fat32';
import { partitionReaderForChain } from './image-browse';
import {
  detectMacriumFormat,
  readMacriumImage,
  macriumRestoreRefusal,
  macriumPartitionSize,
  getMacriumKey,
  MacriumAesVariant
} from './mrimg';
import { RestoreJob, RestoreJobProgress, RestoreJobResult, RestoreTarget, JobEncryption } from './imaging-job';
import type { BackupConsistency } from '../backup/consistency';
import { readImageConsistency } from '../utils/backup-analytics';
import {
  normalizeOfflineRoot,
  validateDriverSources,
  validateOfflineWindowsRoot,
  type HardwareAdaptConfig
} from './hardware-adapt';
import { buildRestoreTablePlan, RestoreTableOptions, RestoreTablePlan } from './partition-table';
import { launchElevatedJob } from '../helper/launcher';
import { logger } from '../utils/logger';
import { VirtualDiskTarget, resolveVirtualDiskSize, virtualDiskHostProblem } from '../utils/virtual-disk';
import { JobPriority, normalizeJobPriority } from '../utils/process-priority';

export { resolveImageChain };

export interface RestoreJobConfig {
  imagePath: string;
  /** Target physical disk. Required unless `targetVirtualDisk` is set (the
   *  elevated helper fills it in with the attached virtual disk's index). */
  targetDiskIndex?: number;
  /**
   * Restore into a regular file (a disk image) instead of a disk. The file is
   * created or grown to fit every placement, and the helper writes into it
   * directly - no volume lock, no Win32 disk path. Useful on Linux and to
   * prepare an image without touching a disk.
   */
  targetFile?: string;
  /**
   * Restore into a .vhd/.vhdx file instead of a physical disk. When set, the
   * elevated helper creates the file if missing, attaches it, discovers the
   * resulting disk index and then runs the ordinary restore against it.
   */
  targetVirtualDisk?: VirtualDiskTarget;
  targetPartitions: number[];
  verifyBeforeWrite?: boolean;
  /** Destination-delta restore mode (`full` default, `delta-exact`, `delta-ntfs`). */
  restoreMode?: 'full' | 'delta-exact' | 'delta-ntfs';
  /** Optional passphrase required to read an encrypted image. */
  passphrase?: string;
  /**
   * Derived key for a password-protected Reflect X (`.mrimgx`) image, set by
   * the app when a job is forwarded to the elevated helper so the passphrase
   * itself never reaches the helper's job file. Preferred over `passphrase`.
   */
  macriumKey?: { key: string; aes: MacriumAesVariant };
  /** Include deltas to bring the restore up to date. Defaults to auto-resolving the chain. */
  applyDeltas?: boolean | string[];
  /** Worker threads for multithreaded restore decompression (0/unset = sync). */
  compressionThreads?: number;
  /** Dissimilar-hardware layout: override the on-disk offset (and optionally
   *  the size) for a partition. A larger size grows the filesystem on restore. */
  targetLayout?: Array<{ partitionIndex: number; offset: number; size?: number }>;
  /** Required when targetLayout moves a partition away from its captured
   *  on-disk offset: the restore writes a fresh GPT/MBR partition table and
   *  destroys whatever layout the target disk currently has.
   */
  acknowledgeLayout?: boolean;
  /**
   * Required when the target disk is the *same physical disk* the image came
   * from (matched by serial) and the custom layout moves a partition: the
   * restore then overwrites the source in place.
   */
  acknowledgeSameDisk?: boolean;
  /** Partition-table scheme for a dissimilar restore ('gpt' | 'mbr' | 'auto'). */
  tableScheme?: 'gpt' | 'mbr' | 'auto';
  /** Set to false to restore raw blocks without writing a partition table. */
  writePartitionTable?: boolean;
  /** Deterministic disk GUID for a GPT layout (defaults to a derived GUID). */
  tableDiskGuid?: string;
  /** Per-partition GPT type GUIDs keyed by image partition index. */
  tableTypeGuids?: Record<number, string>;
  /** Image partition index marked bootable for an MBR layout. */
  tableBootPartition?: number;
  /** Restore-drill: after writing, read back and validate the filesystems. */
  validateAfterWrite?: boolean;
  /** Post-restore CRC verify: read back every restored block and compare
   *  against the image's stored CRC. Catches silent disk write failures. */
  verifyAfterRestore?: boolean;
  /**
   * Zero target blocks absent from the image chain (used-blocks / delta gaps)
   * so free space cannot retain post-backup data. Defaults to true.
   */
  clearFreeSpace?: boolean;
  /**
   * Opt-in post-restore offline Windows hardware adaptation (ReDeploy-style):
   * inject the supplied driver folders/files into the restored Windows image
   * with DISM before the target boots on different hardware.
   */
  hardwareAdapt?: HardwareAdaptConfig;
  /**
   * One-click VM disk conversion: with `targetVirtualDisk`, the helper creates
   * a fresh sibling temporary disk, restores all partitions, detaches it, and
   * moves it to `targetVirtualDisk.path` only after a successful restore.
   * `overwrite` permits replacing an existing output only at that point.
   */
  vmDiskConvert?: { overwrite?: boolean };
  /** CPU priority for the elevated helper (default normal). */
  priority?: JobPriority;
}

export interface RestoreCoordinator {
  runRestore(config: RestoreJobConfig, onProgress: (p: RestoreJobProgress) => void): Promise<RestoreJobResult>;
  /** Build a restore job without writing anything: validates the image, the
   *  target disk size and the layout gates. Used for preflight/dry-run. */
  buildJob(config: RestoreJobConfig, opts?: BuildJobOptions): Promise<RestoreJob>;
  cancel(): Promise<void>;
}

export interface BuildJobOptions {
  /**
   * Build the plan even when the targets cover the volume Windows is running
   * from. Preflight passes this so it can *report* the condition instead of
   * returning a bare refusal — the app has a real answer for it ("restore
   * after reboot into recovery"), and a refusal that preempts the preflight
   * made that answer unreachable (field report 2026-11-01).
   *
   * Execution never passes it: the write path still refuses, because that
   * volume cannot be locked or written from inside the running system.
   */
  allowRunningSystemVolume?: boolean;
}

export interface ImageSummary {
  totalSize: number;
  partitions: Array<{
    index: number;
    size: number;
    fsType: string;
    offsetOnDisk: number;
    blockCount: number;
  }>;
  backupDate: string;
  compressionId: number;
  flags: number;
  blockSize: number;
  blocks: number;
  encrypted: boolean;
  /** Cipher label for the summary UI (e.g. "AES-256-CBC" for Reflect X). */
  encryptionAlgorithm?: string;
  /** The image is password-protected and needs a passphrase before restoring. */
  passphraseRequired?: boolean;
  incremental: boolean;
  baseImagePath?: string;
  /** Identity of the source disk, when the image recorded it. */
  sourceDisk?: { model: string; serial: string };
}

export function summarizeImage(imagePath: string, passphrase?: string): ImageSummary {
  if (detectMacriumFormat(imagePath)) {
    const info = readMacriumImage(imagePath, passphrase);
    // A password-protected image without (or before) its passphrase still has
    // a usable summary: geometry comes from the plaintext $JSON, so the
    // wizard can show the partitions and ask for the passphrase instead of
    // failing outright. Everything else is refused as before.
    const locked = info.encryption.enable && !info.unlocked;
    if (!locked) {
      const refusal = macriumRestoreRefusal(info);
      if (refusal) throw new Error(refusal);
    }
    const partitions = info.partitions.map((p, index) => ({
      index,
      size: macriumPartitionSize(p),
      fsType: locked ? p.fsType : detectPartitionFilesystem(imagePath, index, passphrase).fsType,
      offsetOnDisk: p.offsetOnDisk ?? 0,
      blockCount: p.blockCount
    }));
    return {
      totalSize: partitions.reduce((sum, p) => sum + p.size, 0),
      partitions,
      backupDate: info.backupTime
        ? new Date(info.backupTime * 1000).toISOString()
        : fs.statSync(imagePath).mtime.toISOString(),
      compressionId: 0,
      flags: 0,
      blockSize: info.partitions[0]?.blockSize ?? 0,
      blocks: info.partitions.reduce((sum, p) => sum + p.blockCount, 0),
      encrypted: info.encryption.enable,
      encryptionAlgorithm: info.encryption.enable
        ? info.encryption.aesType === 10
          ? 'AES-128-CBC'
          : info.encryption.aesType === 12
            ? 'AES-192-CBC'
            : 'AES-256-CBC'
        : undefined,
      passphraseRequired: locked,
      // `incremental` stays false because a Macrium chain member resolves to
      // a full logical volume on its own (the flag drives the .opbs chain UI).
      incremental: false
    };
  }
  const info = readImageInfo(imagePath);
  return {
    totalSize: info.header.totalBytes,
    partitions: info.partitions.map((p) => ({
      index: p.partitionIndex,
      size: p.size,
      fsType: detectPartitionFilesystem(imagePath, p.partitionIndex).fsType,
      offsetOnDisk: p.offsetOnDisk,
      blockCount: p.blockCount
    })),
    backupDate: new Date(info.header.timestamp).toISOString(),
    compressionId: info.header.compressionId,
    flags: info.header.flags,
    blockSize: info.header.blockSize,
    blocks: info.blocks.length,
    encrypted: info.header.cipherId !== 0,
    incremental: (info.header.flags & FLAG_INCREMENTAL) !== 0,
    baseImagePath: info.header.baseImagePath || undefined,
    sourceDisk:
      info.header.sourceDiskModel || info.header.sourceDiskSerial
        ? { model: info.header.sourceDiskModel, serial: info.header.sourceDiskSerial }
        : undefined
  };
}

type LaunchedRestoreJob = ReturnType<typeof launchElevatedJob<RestoreJob, RestoreJobProgress, RestoreJobResult>>;

/**
 * Normalized view of a restore source — an `.opbs` chain or a Macrium
 * container — so `buildJob` can place partitions, guard the same disk and
 * plan a fresh table without caring which container it is reading.
 */
interface RestoreSourceView {
  partitions: Array<{
    partitionIndex: number;
    size: number;
    offsetOnDisk: number;
    blockCount: number;
    gptPartitionGuid?: string;
    gptDiskGuid?: string;
    mbrDiskSignature?: number;
  }>;
  /** Source GPT disk GUID (when the image recorded partition identity). */
  gptDiskGuid?: string;
  /** Source MBR disk signature (when the image recorded one). */
  mbrDiskSignature?: number;
  sourceDiskModel: string;
  sourceDiskSerial: string;
  chain: string[];
  /** Decompression id used only to default the thread count (Macrium: none). */
  compressionId: number;
  isMacrium: boolean;
}

function opbsRestoreSource(config: RestoreJobConfig, chain: string[]): RestoreSourceView {
  const info = readImageInfo(config.imagePath);
  return {
    partitions: info.partitions.map((p) => ({
      partitionIndex: p.partitionIndex,
      size: p.size,
      offsetOnDisk: p.offsetOnDisk,
      blockCount: p.blockCount,
      gptPartitionGuid: p.gptPartitionGuid,
      gptDiskGuid: p.gptDiskGuid,
      mbrDiskSignature: p.mbrDiskSignature
    })),
    gptDiskGuid: info.partitions.find((p) => p.gptDiskGuid)?.gptDiskGuid,
    mbrDiskSignature: info.partitions.find((p) => p.mbrDiskSignature)?.mbrDiskSignature,
    sourceDiskModel: info.header.sourceDiskModel ?? '',
    sourceDiskSerial: info.header.sourceDiskSerial ?? '',
    chain,
    compressionId: info.header.compressionId,
    isMacrium: false
  };
}

function macriumRestoreSource(config: RestoreJobConfig): RestoreSourceView {
  // The derived key (elevated-helper path) wins over the passphrase.
  const info = readMacriumImage(config.imagePath, config.macriumKey ?? config.passphrase);
  const refusal = macriumRestoreRefusal(info);
  if (refusal) throw new Error(refusal);
  return {
    // Partition index is the position in `info.partitions` — the same key the
    // Macrium partition reader consumes.
    partitions: info.partitions.map((p, index) => ({
      partitionIndex: index,
      size: macriumPartitionSize(p),
      offsetOnDisk: p.offsetOnDisk ?? 0,
      blockCount: p.blockCount
    })),
    sourceDiskModel: '',
    sourceDiskSerial: '',
    chain: [config.imagePath],
    compressionId: COMPRESSION_NONE,
    isMacrium: true
  };
}

/**
 * Elevated payload for a restore into a .vhd/.vhdx file. The helper creates
 * the file when missing, attaches it, discovers the disk index, injects it
 * into the config and then runs the ordinary restore job.
 */
export interface RestoreVhdJob {
  type: 'restore-vhd';
  config: RestoreJobConfig;
}

/**
 * The config as it may be forwarded to the elevated helper inside a job file:
 * for a password-protected Macrium image the passphrase is swapped for the
 * derived key first, so the helper's job file never holds a passphrase.
 */
function forwardConfigToHelper(config: RestoreJobConfig): RestoreJobConfig {
  if (!config.passphrase || !detectMacriumFormat(config.imagePath)) return config;
  readMacriumImage(config.imagePath, config.passphrase);
  const material = getMacriumKey(config.imagePath);
  if (!material) return config;
  const forwarded: RestoreJobConfig = {
    ...config,
    macriumKey: { key: material.key.toString('hex'), aes: material.aes }
  };
  delete forwarded.passphrase;
  return forwarded;
}

/**
 * Phase C3: resolve the capture provenance of a restore config's newest
 * source image without opening the image chain's data. Used by the CLI drill
 * path for its `--json-out`/history record and as a fallback when a result
 * does not carry `sourceConsistency` (e.g. a cloud-staged temp copy).
 */
export function resolveRestoreSourceConsistency(
  config: Pick<RestoreJobConfig, 'imagePath' | 'applyDeltas'>
): BackupConsistency | undefined {
  try {
    if (detectMacriumFormat(config.imagePath) !== null) return undefined;
    let chain: string[];
    if (Array.isArray(config.applyDeltas)) {
      chain = [config.imagePath, ...config.applyDeltas];
    } else if (config.applyDeltas === false) {
      chain = [config.imagePath];
    } else {
      chain = resolveImageChain(config.imagePath);
    }
    return readImageConsistency(chain[chain.length - 1] ?? config.imagePath);
  } catch {
    return undefined;
  }
}

export class RestoreEngine implements RestoreCoordinator {
  private current: LaunchedRestoreJob | null = null;

  constructor(private diskEnumerator: DiskEnumerator) {}

  async buildJob(config: RestoreJobConfig, opts?: BuildJobOptions): Promise<RestoreJob> {
    if (!fs.existsSync(config.imagePath)) {
      throw new Error(`Image file does not exist: ${config.imagePath}`);
    }
    if (config.hardwareAdapt) {
      const adapt = config.hardwareAdapt;
      const driverCheck = validateDriverSources(Array.isArray(adapt.driverPaths) ? adapt.driverPaths : []);
      if (!driverCheck.ok) {
        throw new Error(`Hardware adaptation: ${driverCheck.error}`);
      }
      if (adapt.windowsRoot) {
        const rootCheck = validateOfflineWindowsRoot(adapt.windowsRoot);
        if (!rootCheck.ok) {
          throw new Error(`Hardware adaptation: ${rootCheck.error}`);
        }
      }
      if (adapt.timeoutMs !== undefined && (!Number.isFinite(adapt.timeoutMs) || adapt.timeoutMs <= 0)) {
        throw new Error('Hardware adaptation: timeoutMs must be a positive number.');
      }
      if (adapt.refreshBootFiles !== undefined && typeof adapt.refreshBootFiles !== 'boolean') {
        throw new Error('Hardware adaptation: refreshBootFiles must be a boolean.');
      }
      if (
        adapt.bootFirmware !== undefined &&
        adapt.bootFirmware !== 'uefi' &&
        adapt.bootFirmware !== 'bios'
      ) {
        throw new Error("Hardware adaptation: bootFirmware must be 'uefi' or 'bios'.");
      }
      if (adapt.bootPartitionRoot !== undefined) {
        const rawBootRoot =
          typeof adapt.bootPartitionRoot === 'string' ? adapt.bootPartitionRoot.trim() : '';
        const normalizedBootRoot = rawBootRoot ? normalizeOfflineRoot(rawBootRoot) : '';
        if (
          !normalizedBootRoot ||
          (!/^[A-Za-z]:\\$/.test(normalizedBootRoot) &&
            !/^\\\\\?\\Volume\{[^}]+\}\\?$/i.test(normalizedBootRoot))
        ) {
          throw new Error(
            'Hardware adaptation: bootPartitionRoot must be a drive root (e.g. S:\\) or a \\\\?\\Volume{...}\\ path.'
          );
        }
      }
    }

    const isMacrium = detectMacriumFormat(config.imagePath) !== null;
    let chain: string[];
    if (isMacrium) {
      if (Array.isArray(config.applyDeltas) && config.applyDeltas.length > 0) {
        throw new Error('Macrium restore takes a single image file; delta chains are not supported.');
      }
      chain = [config.imagePath];
    } else if (Array.isArray(config.applyDeltas)) {
      chain = [config.imagePath, ...config.applyDeltas];
    } else if (config.applyDeltas === false) {
      chain = [config.imagePath];
    } else {
      chain = resolveImageChain(config.imagePath);
    }

    const source = isMacrium ? macriumRestoreSource(config) : opbsRestoreSource(config, chain);
    // Phase C3: carry the newest source image's capture provenance (read from
    // the backup analytics beside the image) into the restore job/result.
    // Reporting only - a missing/invalid entry never affects the restore.
    const sourceConsistency = source.isMacrium
      ? undefined
      : readImageConsistency(chain[chain.length - 1] ?? config.imagePath);
    // Password-protected Reflect X image: hand the elevated helper the derived
    // key, never the passphrase. `macriumRestoreSource` already parsed with it,
    // so the key map holds the verified material (or the caller supplied the
    // derived key outright, e.g. a forwarded virtual-disk job).
    let macriumKey: RestoreJob['macriumKey'];
    if (source.isMacrium) {
      if (config.macriumKey) {
        macriumKey = config.macriumKey;
      } else if (config.passphrase) {
        const material = getMacriumKey(config.imagePath);
        if (material) macriumKey = { key: material.key.toString('hex'), aes: material.aes };
      }
    }
    const targets: RestoreTarget[] = [];
    const shrinkInfo: NonNullable<RestoreJob['shrinkInfo']> = [];

    const layoutByPartition = new Map<number, { offset: number; size?: number }>();
    if (config.targetLayout) {
      for (const item of config.targetLayout) {
        layoutByPartition.set(item.partitionIndex, { offset: item.offset, size: item.size });
      }
    }

    // Macrium containers do not always record where a partition lived on the
    // source disk (partial images, logical MBR partitions). Without a captured
    // offset — and no explicit override — the restore cannot place it.
    if (source.isMacrium) {
      for (const partitionIndex of config.targetPartitions) {
        if (layoutByPartition.has(partitionIndex)) continue;
        const part = source.partitions.find((p) => p.partitionIndex === partitionIndex);
        if (part && !(part.offsetOnDisk > 0)) {
          throw new Error(
            `Cannot determine the source on-disk offset of partition ${partitionIndex} in this Macrium image. ` +
              `Provide explicit placement (CLI: --layout ${partitionIndex}:<offsetBytes>).`
          );
        }
      }
    }

    for (const partitionIndex of config.targetPartitions) {
      const partition = source.partitions.find((p) => p.partitionIndex === partitionIndex);
      if (!partition) {
        throw new Error(`Image does not contain partition ${partitionIndex}`);
      }

      // Default target placement is the captured on-disk offset; a custom
      // targetLayout overrides it (dissimilar-hardware re-order/move).
      const layout = layoutByPartition.get(partitionIndex);
      const offset = layout?.offset ?? partition.offsetOnDisk;
      const size = layout?.size;
      if (size !== undefined && size < partition.size) {
        if (isMacrium) {
          throw new Error(
            `Cannot shrink partition ${partitionIndex} from ${partition.size} to ${size} bytes ` +
              `(shrink-on-restore is not supported for Macrium images)`
          );
        }
        // NTFS shrink-on-restore: refuse a target below the planner's minimum
        // before anything is written, and surface the feasibility numbers on
        // the job so `--preflight` can print them. The helper computes the
        // full relocation plan (and every other refusal) itself.
        let min: NtfsShrinkMinimum | Fat32ShrinkMinimum;
        try {
          const { reader } = partitionReaderForChain(chain, partitionIndex, config.passphrase);
          const bpb = reader.read(0, 512);
          min = detectFatType(bpb) === 'FAT32'
            ? fat32ShrinkMinimum(reader)
            : ntfsShrinkMinimum(reader);
        } catch (error) {
          throw new Error(
            `Cannot shrink partition ${partitionIndex} to ${size} bytes: ` +
              `${error instanceof Error ? error.message : error}`,
            { cause: error }
          );
        }
        if (size < min.minTargetClusters * min.clusterSize) {
          throw new Error(
            `Cannot shrink partition ${partitionIndex} from ${partition.size} to ${size} bytes: ` +
              `the minimum shrink target is ${min.minTargetClusters * min.clusterSize} bytes ` +
              `(${min.usedClusters} clusters in use + a 1 MiB margin, 1 MiB aligned)`
          );
        }
        shrinkInfo.push({
          partitionIndex,
          currentBytes: partition.size,
          targetBytes: size,
          minTargetBytes: min.minTargetClusters * min.clusterSize,
          minTargetClusters: min.minTargetClusters,
          usedClusters: min.usedClusters,
          clusterSize: min.clusterSize
        });
      }
      targets.push({
        partitionIndex,
        diskIndex: config.targetDiskIndex ?? -1,
        offset,
        size,
        ...(config.targetDiskIndex !== undefined && config.targetDiskIndex >= 0
          ? {
              diskDevicePath: (() => {
                try {
                  return this.diskEnumerator.getPhysicalDrivePath(config.targetDiskIndex!) || undefined;
                } catch {
                  // A partial enumerator (or no device path on this platform):
                  // the helper falls back to the native disk path.
                  return undefined;
                }
              })()
            }
          : {}),
        label: `Partition ${partitionIndex}`
      });
    }

    // Sanity check: the target disk must be large enough for every placement.
    // A virtual-disk target before the helper attaches it has no disk entry —
    // size checks use the backing file's (or the configured) virtual capacity.
    const vhd = config.targetVirtualDisk;
    const targetFile = config.targetFile;
    const disks = await this.diskEnumerator.getDisks();
    let targetDisk: (typeof disks)[number] | undefined;
    let fileTargetSize: number | undefined;
    if (targetFile) {
      // Restore into a regular file (a disk image), not a disk. Size it for
      // every placement first, so a too-small file fails before any write.
      const required = targets.reduce((max, target) => {
        const partition = source.partitions.find((p) => p.partitionIndex === target.partitionIndex)!;
        return Math.max(max, target.offset + (target.size ?? partition.size));
      }, 0);
      const aligned = Math.ceil(required / 1048576) * 1048576;
      const existed = fs.existsSync(targetFile);
      const fd = fs.openSync(targetFile, existed ? 'r+' : 'w+');
      try {
        if (fs.fstatSync(fd).size < aligned) fs.ftruncateSync(fd, aligned);
        fileTargetSize = fs.fstatSync(fd).size;
      } finally {
        fs.closeSync(fd);
      }
      for (const target of targets) target.diskDevicePath = targetFile;
    } else if (config.targetDiskIndex != null) {
      targetDisk = disks.find((d) => d.index === config.targetDiskIndex);
      if (!targetDisk) {
        throw new Error(`Target disk ${config.targetDiskIndex} not found`);
      }
      // On Linux the targets above were built before the lsblk snapshot
      // existed, so getPhysicalDrivePath() returned '' and left
      // diskDevicePath unset. Fill it from the enumerated disk: the restore
      // guard and the raw-I/O writer both need the kernel device path.
      if (!targets.some((t) => t.diskDevicePath)) {
        let devicePath = targetDisk.devicePath;
        if (!devicePath) {
          try {
            devicePath = this.diskEnumerator.getPhysicalDrivePath?.(config.targetDiskIndex) || '';
          } catch {
            devicePath = '';
          }
        }
        if (devicePath) {
          for (const target of targets) target.diskDevicePath = devicePath;
        }
      }
    } else if (!vhd) {
      throw new Error('No target disk selected');
    }

    // Refuse to restore over the volume the running Windows lives on. From
    // inside the OS it can never be locked or written — Windows holds it open
    // and it is the system volume — so the retry that "fails to lock" is a
    // dead end by construction. The fix is to boot the recovery media, and
    // saying so here beats a generic "volume in use" from the write path.
    const systemDrive = (process.env.SystemDrive || 'C:').replace(':', '').toUpperCase();
    const overRunningSystem = targetDisk?.partitions?.some(
      (p) =>
        (p.isSystem === true ||
          p.isBoot === true ||
          (p.driveLetter ?? '').replace(':', '').toUpperCase() === systemDrive) &&
        targets.some((t) => t.offset === p.offset)
    );
    if (overRunningSystem && !opts?.allowRunningSystemVolume) {
      throw new Error(
        `Refusing to restore onto ${systemDrive}: — the volume Windows is running from. ` +
          `Windows holds that volume open, so it cannot be overwritten from inside the running ` +
          `system (this is why it "cannot be locked"). Three ways to do it: in the app, choose ` +
          `"Restore after reboot into recovery" (it stages the restore and restarts into the ` +
          `OPBS recovery environment); from a terminal, stage it with ` +
          `"opbs recovery stage <config.json>" then "opbs recovery reboot"; or boot the OPBS ` +
          `recovery media and run the restore from there.`
      );
    }
    const targetDiskSize = targetFile
      ? fileTargetSize!
      : targetDisk
        ? targetDisk.size
        : resolveVirtualDiskSize(vhd!);
    const targetLabel = targetFile
      ? `file ${targetFile}`
      : targetDisk
        ? `target disk ${config.targetDiskIndex}`
        : `virtual disk ${vhd!.path}`;
    if (vhd) {
      const hostProblem = virtualDiskHostProblem(vhd, targetDiskSize);
      if (hostProblem) {
        throw new Error(hostProblem);
      }
    }
    for (const target of targets) {
      const partition = source.partitions.find((p) => p.partitionIndex === target.partitionIndex)!;
      const size = target.size ?? partition.size;
      if (BigInt(target.offset) + BigInt(size) > BigInt(targetDiskSize)) {
        throw new Error(
          `Partition ${target.partitionIndex} (${size} bytes at offset ${target.offset}) does not fit on ${targetLabel} (${targetDiskSize} bytes)`
        );
      }
    }

    // Dissimilar-hardware safety gate: laying a new partition table and moving
    // partitions away from their captured offsets (or resizing them) destroys
    // the target disk's existing layout, so it must be explicitly acknowledged.
    const deviatesFromCaptured = config.targetLayout
      ? targets.some((t) => {
          const captured = source.partitions.find((p) => p.partitionIndex === t.partitionIndex)!;
          return t.offset !== captured.offsetOnDisk || (t.size !== undefined && t.size !== captured.size);
        })
      : false;

    // Source-disk identity guard: restoring to the *same physical disk* the
    // image came from (matched by serial) with a deviating layout overwrites
    // the source layout in place and cannot be undone, so it needs its own
    // explicit acknowledgement beyond the generic layout one.
    // The header stores only 27 characters of each identity, so both sides are
    // normalized before comparing; otherwise a long serial never matches and
    // the guard silently does not fire (issue #14).
    const sourceModel = source.sourceDiskModel;
    const sourceSerial = source.sourceDiskSerial;
    const targetModel = targetDisk?.model ?? '';
    const targetSerial = targetDisk?.serial ?? '';
    const warnings: string[] = [];

    const sameDisk =
      deviatesFromCaptured &&
      sourceSerial !== '' &&
      normalizeSourceDiskIdentity(targetSerial) === normalizeSourceDiskIdentity(sourceSerial);
    if (sameDisk) {
      if (config.acknowledgeSameDisk !== true) {
        throw new Error(
          `Target disk ${config.targetDiskIndex} (${targetModel || 'unknown model'}, serial ${targetSerial}) is the same disk the image was taken from (serial ${sourceSerial}). ` +
            'A dissimilar restore overwrites the source layout in place and cannot be undone. ' +
            'Set acknowledgeSameDisk:true (CLI: --acknowledge-same-disk) to proceed.'
        );
      }
      warnings.push(`Target disk serial ${targetSerial} matches the source image's disk; restoring onto the imaged disk.`);
    } else if (
      deviatesFromCaptured &&
      sourceModel !== '' &&
      normalizeSourceDiskIdentity(targetModel) === normalizeSourceDiskIdentity(sourceModel) &&
      normalizeSourceDiskIdentity(targetSerial) !== normalizeSourceDiskIdentity(sourceSerial)
    ) {
      warnings.push(
        `Target disk model (${targetModel}) matches the source disk model of the image (${sourceModel}). ` +
          'If this is the same physical drive, restoring will overwrite the source; verify the target disk if unsure.'
      );
    }

    // A blank target (no partition table at all) must get a fresh table or
    // the restored volumes are invisible in Explorer — same rule as a blank
    // virtual disk. Probe through the native call directly so enumeration
    // errors (thrown) are treated as "not blank" and we never overwrite a
    // table that could not be inspected. Skipped when a deviating custom
    // layout or a virtual disk target already decides the table.
    let blankTarget = false;
    if (
      config.writePartitionTable !== false &&
      vhd == null &&
      config.targetDiskIndex != null &&
      !(config.targetLayout != null && deviatesFromCaptured)
    ) {
      try {
        blankTarget = this.diskEnumerator.isDiskBlank(config.targetDiskIndex);
      } catch {
        blankTarget = false;
      }
    }

    // Table-type inference: probe the image contents for EFI System
    // Partitions (FAT32 with the spec-required \EFI directory) so a freshly
    // laid table is bootable in a VM — GPT type GUID 0xEF as ESP, MBR type
    // byte 0xEF, plus fs-based MBR type bytes. Explicit config values win.
    const willWriteTable =
      config.writePartitionTable !== false &&
      ((config.targetLayout != null && deviatesFromCaptured) || vhd != null || blankTarget);
    const inferredTypeGuids = willWriteTable
      ? inferTableTypeGuids(config.imagePath, targets.map((t) => t.partitionIndex), config.passphrase)
      : {};
    const tableTypeGuids = { ...inferredTypeGuids, ...config.tableTypeGuids };
    const mbrTypes = willWriteTable
      ? inferMbrTypes(config.imagePath, targets.map((t) => t.partitionIndex), config.passphrase)
      : {};
    for (const idx of Object.keys(inferredTypeGuids)) {
      mbrTypes[Number(idx)] = 0xef;
    }
    const espDetected = Object.keys(inferredTypeGuids).length > 0;

    // Build a fresh partition-table plan for the restored placements. In
    // auto mode prefer GPT for blank virtual disks and images that contain
    // an ESP — a UEFI-sourced restore must not silently become MBR. Fall
    // back to plain auto (MBR when representable) only when GPT cannot fit.
    const buildFreshTablePlan = (): RestoreTablePlan => {
      const placements = targets.map((t) => {
        const partition = source.partitions.find((p) => p.partitionIndex === t.partitionIndex)!;
        return { partitionIndex: t.partitionIndex, offset: t.offset, size: t.size ?? partition.size };
      });
      const requested = config.tableScheme || 'auto';
      const uniqueGuids: Record<number, string> = {};
      for (const p of source.partitions) {
        if (p.gptPartitionGuid) {
          uniqueGuids[p.partitionIndex] = p.gptPartitionGuid;
        }
      }
      const tableOptions: RestoreTableOptions = {
        scheme: requested,
        diskGuid: config.tableDiskGuid ?? source.gptDiskGuid,
        diskSignature: source.mbrDiskSignature,
        typeGuids: tableTypeGuids,
        uniqueGuids,
        mbrTypes,
        bootPartition: config.tableBootPartition
      };
      if (requested !== 'auto') {
        return buildRestoreTablePlan(placements, targetDiskSize, tableOptions);
      }
      if (vhd != null || espDetected) {
        try {
          return buildRestoreTablePlan(placements, targetDiskSize, { ...tableOptions, scheme: 'gpt' });
        } catch {
          // GPT unrepresentable — plain auto below picks a fitting scheme.
        }
      }
      return buildRestoreTablePlan(placements, targetDiskSize, tableOptions);
    };

    let writeTable: RestoreJob['writeTable'] = undefined;
    if (config.targetLayout && deviatesFromCaptured) {
      if (config.acknowledgeLayout !== true) {
        throw new Error(
          'The custom layout moves a partition away from its captured on-disk offset. ' +
            'This writes a fresh partition table and will erase the target disk\u2019s current layout. ' +
            'Set acknowledgeLayout:true (CLI: --confirm-layout) to proceed.'
        );
      }
      if (config.writePartitionTable !== false) {
        const plan = buildFreshTablePlan();
        writeTable = {
          scheme: plan.scheme,
          diskSize: plan.diskSize,
          entries: plan.entries,
          diskGuid: plan.diskGuid,
          ...(plan.diskSignature !== undefined ? { diskSignature: plan.diskSignature } : {})
        };
      }
    } else if ((vhd != null || targetFile != null || blankTarget) && config.writePartitionTable !== false) {
      // A blank target starts without a partition table: without one the
      // restored volumes would be invisible in Explorer. Always lay it down
      // (nothing to destroy, so no acknowledgement gate is needed).
      const plan = buildFreshTablePlan();
      writeTable = {
        scheme: plan.scheme,
        diskSize: plan.diskSize,
        entries: plan.entries,
        diskGuid: plan.diskGuid,
        ...(plan.diskSignature !== undefined ? { diskSignature: plan.diskSignature } : {})
      };
      if (targetFile != null) {
        warnings.push(
          `A fresh ${plan.scheme.toUpperCase()} partition table will be written into ${targetFile}.`
        );
      } else if (vhd != null) {
        warnings.push(
          `A fresh ${plan.scheme.toUpperCase()} partition table will be written — the virtual disk is a blank target.`
        );
        if (config.targetDiskIndex == null) {
          warnings.push('Disk identity and same-disk checks run again after the virtual disk is attached.');
        }
      } else {
        warnings.push(
          `Target disk ${config.targetDiskIndex} has no partition table — a fresh ${plan.scheme.toUpperCase()} partition table will be written.`
        );
      }
    }
    // A fresh table replaces the disk's identity. Windows UEFI BCD entries
    // address the OS partition by the source GPT disk + partition GUID, and
    // BIOS BCD by the MBR disk signature - old images (v2) and Macrium
    // containers do not carry those, so the new table gets fresh identities.
    if (writeTable && !source.gptDiskGuid && source.mbrDiskSignature === undefined) {
      warnings.push(
        'This image does not record the source disk/partition boot identity (GPT GUIDs or MBR disk ' +
          'signature). The fresh partition table uses new identities, so a restored Windows install ' +
          'may not boot until its boot files are refreshed (for example with bcdboot).'
      );
    }

    // A kept partition table is right for a partial restore (the disk's other
    // partitions must survive), but if it does not describe the restored
    // placements the restored volume is invisible - Windows showed the target
    // as a RAW drive (field report 2026-12-23) even though every block had
    // verified. Warn before writing, not after.
    if (targetDisk && !writeTable && config.writePartitionTable !== false) {
      const existing = targetDisk.partitions ?? [];
      const unmatched = targets.filter((t) => !existing.some((p) => p.offset === t.offset));
      if (existing.length > 0 && unmatched.length > 0) {
        warnings.push(
          `The target disk's existing partition table does not describe the restored partition(s) ` +
            `(${unmatched.map((t) => `${t.label} at offset ${t.offset}`).join(', ')}). The table is kept ` +
            `as it is, so the restored data may not be visible - Windows can show it as a RAW drive. ` +
            `Restore to a blank disk, or pass an explicit layout (--layout ... --confirm-layout) to ` +
            `write a fresh partition table.`
        );
      }
    }

    // NTFS's dirty flag travels with the image. A capture of a mounted volume
    // always has it set, so the restored volume is one Windows considers dirty
    // and the first boot schedules a repair — the user is told to "Restart to
    // repair drive errors" and reads it as the restore having broken their
    // disk (field report 2026-11-02). Say it up front, where the decision is
    // made. Only .opbs chains: the Macrium readers do not expose the raw
    // partition bytes cheaply, and the post-restore check covers them.
    if (!isMacrium) {
      const dirtyTargets: string[] = [];
      for (const t of targets) {
        try {
          const { reader } = partitionReaderForChain(chain, t.partitionIndex, config.passphrase);
          const flags = readVolumeFlags(reader, parseBootSector(reader));
          if (flags?.dirty) dirtyTargets.push(t.label);
        } catch {
          /* not NTFS, or unreadable here — the post-restore check covers it */
        }
      }
      if (dirtyTargets.length > 0) {
        warnings.push(dirtyVolumeWarning(dirtyTargets.join(', ')));
      }
    }

    // The image says it may not be consistent. Say so before anyone restores
    // it: the person doing the restore is usually not the person who made the
    // backup, and the job result that carried the warning is long gone.
    //
    // Tolerant by design: a header we cannot read is "no verdict", never a
    // failure of the plan. A check that can break the thing it is checking is
    // worse than no check.
    try {
      if ((readImageInfo(chain[0]).header.flags & FLAG_INCONSISTENT_CAPTURE) !== 0) {
        warnings.push(
          'This image was captured from live volumes (including unlocked-volume reads without VSS), ' +
            'so it has no guaranteed single point in time. It may restore as a filesystem that looks ' +
            'corrupt even though every block verifies. If you have a newer backup, prefer it.'
        );
      }
    } catch {
      /* unreadable header: no verdict */
    }

    if (warnings.length > 0) {
      logger.warn(warnings.join(' '));
    }

    // Per-source key material: every chain member was written with its own
    // header salt, so the helper must hold one derivation per source — a
    // single key cannot decrypt a chain. The legacy `encryption` field keeps
    // the ROOT's key as the single-source fallback.
    let sourceEncryption: Array<JobEncryption & { imagePath: string }> | undefined;
    let encryption: JobEncryption | undefined;
    if (config.passphrase && !source.isMacrium) {
      const entries: Array<JobEncryption & { imagePath: string }> = [];
      for (const member of chain) {
        const memberInfo = readImageInfo(member);
        if (memberInfo.header.cipherId === CIPHER_NONE) continue;
        entries.push({
          imagePath: member,
          cipherId: memberInfo.header.cipherId,
          saltHex: memberInfo.header.salt.toString('hex'),
          kdfIterations: memberInfo.header.kdfIterations,
          keyHex: deriveImageKey(config.passphrase, memberInfo.header.salt, memberInfo.header.kdfIterations).toString('hex')
        });
      }
      if (entries.length > 0) {
        sourceEncryption = entries;
        const rootEntry = entries.find((e) => e.imagePath === (chain[0] ?? config.imagePath));
        if (rootEntry) {
          encryption = {
            cipherId: rootEntry.cipherId,
            saltHex: rootEntry.saltHex,
            kdfIterations: rootEntry.kdfIterations,
            keyHex: rootEntry.keyHex
          };
        }
      }
    }

    // Default to a few worker threads for decompression when the image is
    // compressed; 0/synchronous preserves the simplest path. Macrium readers
    // decompress synchronously per block, so the default stays 0 there.
    const compressionThreads =
      config.compressionThreads ?? (source.compressionId !== COMPRESSION_NONE
        ? Math.max(1, Math.min(4, os.cpus().length - 1))
        : 0);

    logger.info(`Restore chain resolved: ${chain.join(' -> ')}`);

    return {
      type: 'restore',
      priority: normalizeJobPriority(config.priority),
      // The primary source is always the chain ROOT: resolveImageChain is
      // root-first and job-runner applies sources in order (later deltas
      // overwrite). Picking a delta as imagePath must not demote it to the
      // primary source and drop the root from the job entirely.
      imagePath: chain[0] ?? config.imagePath,
      // `.opbs` images carry per-block CRCs for a pre-write pass; Macrium
      // containers are MD5-verified per block by the reader instead.
      verifyBeforeWrite: source.isMacrium ? false : config.verifyBeforeWrite !== false,
      restoreMode: (() => {
        const mode = config.restoreMode ?? 'full';
        if (mode === 'delta-ntfs') {
          throw new Error('delta-ntfs restore mode is not implemented yet; use delta-exact or full');
        }
        if (mode !== 'full' && source.isMacrium) {
          throw new Error('delta restore is only supported for OPBS images, not Macrium containers');
        }
        return mode;
      })(),
      targets,
      applyDeltas: chain.slice(1),
      encryption,
      sourceEncryption,
      ...(sourceConsistency ? { sourceConsistency } : {}),
      macriumKey,
      compressionThreads,
      writeTable,
      validateAfterWrite: config.validateAfterWrite !== false,
      verifyAfterRestore: config.verifyAfterRestore,
      clearFreeSpace: config.clearFreeSpace !== false,
      ...(config.hardwareAdapt ? { hardwareAdapt: config.hardwareAdapt } : {}),
      shrinkInfo: shrinkInfo.length > 0 ? shrinkInfo : undefined,
      warnings: warnings.length > 0 ? warnings : undefined
    };
  }

  async runRestore(config: RestoreJobConfig, onProgress: (p: RestoreJobProgress) => void): Promise<RestoreJobResult> {
    // Virtual-disk targets are prepared inside the elevated helper (create /
    // attach / discover), so the job file carries the raw config instead of a
    // pre-built restore job. A Macrium passphrase is swapped for the derived
    // key first: the helper's job file must hold no passphrase.
    const payload: RestoreJob | RestoreVhdJob = config.targetVirtualDisk
      ? { type: 'restore-vhd', config: forwardConfigToHelper(config) }
      : await this.buildJob(config);

    logger.info(`Starting elevated restore from ${config.imagePath}`, {
      targets: payload.type === 'restore' ? payload.targets.length : undefined,
      virtualDisk: config.targetVirtualDisk?.path
    });

    const launched = launchElevatedJob<RestoreJob | RestoreVhdJob, RestoreJobProgress, RestoreJobResult>(payload, {
      cancelMessage: 'Restore cancelled by user'
    });
    this.current = launched;

    launched.onProgress(onProgress);

    try {
      return await launched.promise;
    } finally {
      if (this.current === launched) {
        this.current = null;
      }
    }
  }

  async cancel(): Promise<void> {
    if (this.current) {
      this.current.cancel();
    }
  }
}

export function mapRestoreJobProgress(jobProgress: RestoreJobProgress): {
  phase: 'preparing' | 'reading_image' | 'restoring' | 'completed' | 'error';
  percentComplete: number;
  bytesProcessed: number;
  totalBytes: number;
  speed: number;
  estimatedTimeRemaining: number;
  currentPartition: string;
} {
  let phase: 'preparing' | 'reading_image' | 'restoring' | 'completed' | 'error';
  switch (jobProgress.phase) {
    case 'reading-image':
    case 'verifying':
      phase = 'reading_image';
      break;
    case 'writing':
      phase = 'restoring';
      break;
    case 'completed':
      phase = 'completed';
      break;
    default:
      phase = 'preparing';
  }

  const speed = jobProgress.speed || 0;
  const estimatedTimeRemaining =
    speed > 0 && jobProgress.totalBytes > 0
      ? (jobProgress.totalBytes - jobProgress.bytesDone) / speed
      : 0;

  return {
    phase,
    percentComplete: jobProgress.percent,
    bytesProcessed: jobProgress.bytesDone,
    totalBytes: jobProgress.totalBytes,
    speed,
    estimatedTimeRemaining,
    currentPartition: jobProgress.currentPartition
  };
}