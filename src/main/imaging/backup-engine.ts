import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { DiskEnumerator } from '../utils/disk-enumerator';
import { requireDecryptedSecret } from '../utils/secret-store';
import {
  defaultImagePath,
  DEFAULT_BLOCK_SIZE,
  newImageCipher,
  metadataFromCipher,
  readImageInfo,
  scanPartialImage,
  getCompressionId,
  normalizeSourceDiskIdentity,
  CIPHER_NONE
} from './image-format';
import { ImagingJob, JobProgress, JobResult, ImagingPartition, JobEncryption, ResumeCheckpoint } from './imaging-job';
import { launchElevatedJob } from '../helper/launcher';
import { canUseVssSnapshot } from '../utils/disk-tools';
import { isBitlockerFsType } from '../utils/bitlocker-linux';
import { normalizeBackupLocation, isNonFilesystemLocation, detectFilesystemType, getMaxVolumeSizeForFs } from '../utils/location';
import { S3Store, resolveS3Config, buildObjectLock, S3Config } from '../utils/s3';
import { SftpStore, resolveSftpConfig, SftpConfig } from '../utils/sftp';
import { FtpStore, resolveFtpConfig, FtpConfig } from '../utils/ftp';
import { WebDavStore, resolveWebDavConfig, WebDavConfig } from '../utils/webdav';
import { OneDriveStore, resolveOneDriveConfig, type OneDriveProfileSettings, type OneDriveConfig } from '../utils/onedrive';
import { GDriveStore, resolveGDriveConfig, type GDriveProfileSettings, type GDriveConfig } from '../utils/gdrive';
import { logger } from '../utils/logger';
import { JobPriority, normalizeJobPriority } from '../utils/process-priority';
import { validateSnapshotHooks, type SnapshotHooksSpec } from './snapshot-hooks';
import { validateSnapshotAdapter, type SnapshotAdapterSpec } from './snapshot-adapters';
import { isDatabaseScanMode, type DatabaseScanMode } from '../backup/database-footprints';

export interface BackupJobConfig {
  sourceDiskIndex: number;
  sourcePartitions: number[];
  /** Source is a .vhd/.vhdx file instead of a physical disk. The elevated
   *  helper attaches the file (read-only), discovers the disk index and
   *  injects it into `sourceDiskIndex` before the job is built. When set and
   *  `sourcePartitions` is empty, every partition on the virtual disk is
   *  captured. */
  sourceVirtualDisk?: string;
  destinationPath: string;
  compressionLevel: number;
  verificationEnabled: boolean;
  blockSize?: number;
  /** Custom base name for the image file (without extension). When omitted a
   *  timestamped default (`opbs-diskN-<date>.opbs`) is used. */
  imageName?: string;
  /** Full path of a previous image to build an incremental delta against. */
  baseImagePath?: string;
  /** Optional passphrase; enables AES-256-GCM encryption of the image. */
  passphrase?: string;
  /** Compression algorithm (defaults to deflate when level > 0). */
  compressionType?: 'deflate' | 'zstd';
  /**
   * Capture partitions that cannot be snapshotted by reading them live, and
   * say so loudly. Never the default: without a shadow copy the image has no
   * single point in time and may be internally inconsistent. See
   * `ImagingJob.allowInconsistentCapture` for why this exists at all.
   */
  allowInconsistentCapture?: boolean;
  /**
   * Recovery-media mode for unlocked BitLocker volumes: read the volume device
   * (decrypted) instead of the raw physical disk, and do not attempt VSS.
   * Mounted volume devices cannot be snapshotted in WinPE; a raw read there
   * would capture ciphertext. This is opt-in and never the desktop default.
   */
  readUnlockedVolumeNoVss?: boolean;
  /** Worker threads for multithreaded compression (0/unset = synchronous). */
  compressionThreads?: number;
  /** Overlapping source-read lanes (1/unset = the original single read).
   *  Experimental opt-in: frames stay in source order, only read depth changes. */
  readLanes?: number;
  /** Use the USN journal to read only changed blocks for an incremental. */
  useUsnJournal?: boolean;
  /** Fraction (0..1) of a partition's blocks that USN may report as changed
   *  before that partition falls back to a full scan this run (undefined = no
   *  limit; `0` = only an empty changed set is accepted). */
  usnFullScanThreshold?: number;
  /** Only capture blocks containing allocated clusters (NTFS $Bitmap). Free
   *  space is skipped; non-NTFS partitions fall back to a full capture. */
  usedBlocksOnly?: boolean;
  /**
   * VSS snapshot consistency: 'application' (default) coordinates with writers;
   * 'crash' skips writer engagement for a faster crash-consistent snapshot.
   */
  vssConsistency?: 'application' | 'crash';
  /**
   * Local-only pre/post capture hooks for non-VSS-aware applications
   * (docs/app-aware-backup.md Phase A). Requires both `pre` and `post`.
   * Rejected by fleet policy validation; never supplied by the fleet server.
   */
  snapshotHooks?: SnapshotHooksSpec;
  /**
   * Local-only built-in capture adapter for non-VSS-aware databases
   * (docs/app-aware-backup.md Phase B): PostgreSQL, MySQL/MariaDB or SQLite.
   * Mutually exclusive with snapshotHooks; rejected by fleet policy validation.
   */
  snapshotAdapter?: SnapshotAdapterSpec;
  /** Database footprint detection mode: 'common' (default), 'image' (deep), 'off'. */
  databaseScan?: DatabaseScanMode;
  /** Maximum size in bytes for each volume file (0 = no splitting).
   *  Auto-detected from the destination filesystem (FAT32 → 3.9 GB). */
  maxVolumeSize?: number;
  /** Cloud S3 profile (region/keys/endpoint) for s3:// destinations. The
   *  destination URI still determines the bucket/prefix. */
  s3Profile?: Partial<S3Config>;
  /** Cloud SFTP profile (host/port/user/credentials) for sftp:// destinations. */
  sftpProfile?: Partial<SftpConfig>;
  /** Cloud FTP/FTPS profile (host/port/user/password/TLS mode) for ftp://
   *  destinations. The destination URI still determines the remote path. */
  ftpProfile?: Partial<FtpConfig>;
  /** Cloud WebDAV profile (host/port/user/password/TLS) for webdav:// or
   *  webdavs:// destinations. The destination URI still determines the path. */
  webdavProfile?: Partial<WebDavConfig>;
  oneDriveProfile?: Partial<OneDriveProfileSettings>;
  gDriveProfile?: Partial<GDriveProfileSettings>;
  /** When set, an interrupted backup to a local filesystem destination is
   *  continued from the partial image already present at the target path
   *  instead of starting fresh. Completed partitions are kept and the run
   *  resumes at the next partition boundary. */
  resume?: boolean;
  /** Immutable repository: the image is written into `<repoDir>/images` and
   *  journaled as immutable after the run (GUI wizard / config-driven runs;
   *  the `--repo` CLI flag is the equivalent). */
  repoDir?: string;
  /** Lock window in days for the journaled image (repository default when unset). */
  repoLockDays?: number;
  /** CPU priority for the elevated helper (default normal). */
  priority?: JobPriority;
}

export interface BackupCoordinator {
  runBackup(config: BackupJobConfig, onProgress: (p: JobProgress) => void): Promise<JobResult>;
  cancel(): Promise<void>;
}

/** Elevated payload for backups whose source is a VHD/VHDX file: the helper
 *  attaches the file, discovers the disk index, builds and runs the ordinary
 *  backup job, then detaches. */
export interface BackupVhdJob {
  type: 'backup-vhd';
  config: BackupJobConfig;
}

type LaunchedBackupJob = ReturnType<typeof launchElevatedJob<ImagingJob | BackupVhdJob, JobProgress, JobResult>>;

/**
 * Sanitise a user-supplied image name: strip any directory components and
 * characters that are invalid in Windows filenames, and drop a trailing
 * `.opbs` extension (it is appended by the caller).
 */
function sanitizeImageName(name: string): string {
  const base = path.basename(name.trim());
  const withoutExt = base.replace(/\.opbs$/i, '');
  const cleaned = withoutExt
    // Strips C0 control characters (0x00–0x1f) along with Windows-reserved
    // filename characters — the control-char class is intentional here.
    // eslint-disable-next-line no-control-regex
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/, '');
  return cleaned || `opbs-${Date.now()}`;
}

export class ImagingEngine implements BackupCoordinator {
  private current: LaunchedBackupJob | null = null;

  constructor(
    private diskEnumerator: DiskEnumerator,
    private platform: NodeJS.Platform = process.platform
  ) {}

  async buildJob(config: BackupJobConfig): Promise<ImagingJob> {
    // A stored passphrase that could not be decrypted comes back as its
    // `enc:v1:` blob. Using that as the passphrase encrypts the image with a
    // key nobody knows: the backup succeeds and can never be opened. Every
    // caller (in-app scheduler, saved profiles, CLI) passes through here
    // before a passphrase becomes an image key, so refuse here, first, before
    // anything is enumerated or written.
    if (config.passphrase) {
      requireDecryptedSecret(config.passphrase, 'backup passphrase');
    }
    if (config.snapshotHooks !== undefined && config.snapshotAdapter !== undefined) {
      throw new Error('Use either snapshotHooks or snapshotAdapter in a backup config, not both.');
    }
    if (config.snapshotHooks !== undefined) {
      // Fail before enumerating disks or opening any image: a malformed hook
      // must never turn into a capture with the app only half-quiesced.
      const hookValidation = validateSnapshotHooks(config.snapshotHooks);
      if (!hookValidation.ok) {
        throw new Error(`Invalid snapshotHooks: ${hookValidation.error}`);
      }
    }
    if (config.snapshotAdapter !== undefined) {
      const adapterValidation = validateSnapshotAdapter(config.snapshotAdapter);
      if (!adapterValidation.ok) {
        throw new Error(`Invalid snapshotAdapter: ${adapterValidation.error}`);
      }
    }
    if (config.databaseScan !== undefined && !isDatabaseScanMode(config.databaseScan)) {
      throw new Error('Invalid databaseScan: must be "off", "common" or "image"');
    }
    const isLinux = this.platform === 'linux';
    if (isLinux && !config.allowInconsistentCapture && !config.readUnlockedVolumeNoVss) {
      throw new Error(
        'Linux has no VSS snapshot provider: a disk backup reads the selected partitions live ' +
          '(crash-consistent, with no guaranteed point in time) and is marked inconsistent in the image header. ' +
          'Enable "Back up without a snapshot" in the wizard, or pass --allow-inconsistent (allowInconsistentCapture), ' +
          'to accept this and continue.'
      );
    }

    const diskIndex = config.sourceDiskIndex;

    const partitions = await this.diskEnumerator.getPartitions(diskIndex);
    // An empty selection on a VHD source means "every partition": the file's
    // layout is only known after the helper attaches it, so callers cannot
    // enumerate partition indexes up front.
    const selected =
      config.sourceVirtualDisk && config.sourcePartitions.length === 0
        ? partitions
        : partitions.filter((p) => config.sourcePartitions.includes(p.partitionIndex));

    if (selected.length === 0) {
      throw new Error(
        `No matching partitions on disk ${diskIndex}. Found ${partitions.length}, requested ${config.sourcePartitions.length}.`
      );
    }

    const items: ImagingPartition[] = [];
    const unlockedNoVss = !!config.readUnlockedVolumeNoVss;
    for (const part of selected) {
      const label = part.label ?? `Partition ${part.partitionIndex}`;

      if (isLinux) {
        const volumeDevicePath = await this.diskEnumerator.getVolumePath(diskIndex, part.offset);
        const diskDevicePath = this.diskEnumerator.getPhysicalDrivePath(diskIndex) || undefined;
        if (isBitlockerFsType(part.fsType)) {
          if (!volumeDevicePath || !volumeDevicePath.startsWith('/dev/mapper/opbs-blk-')) {
            throw new Error(
              `Partition ${part.partitionIndex} (${label}): this BitLocker volume is locked or not mapped. ` +
                `Refusing to capture encrypted sectors - unlock it first with ` +
                `\`sudo opbs bitlocker unlock ${part.devicePath ?? '<partition device>'}\` and try again, ` +
                `or leave this partition unselected.`
            );
          }
          items.push({
            diskIndex,
            partitionIndex: part.partitionIndex,
            size: part.size,
            offset: part.offset,
            label,
            readSource: 'volume',
            volumeDevicePath,
            diskDevicePath,
            ...(part.driveLetter ? { driveLetter: part.driveLetter } : {}),
            skipSnapshot: true,
            ...(part.guid && part.diskGuid ? { gptPartitionGuid: part.guid, gptDiskGuid: part.diskGuid } : {}),
            ...(part.mbrDiskSignature ? { mbrDiskSignature: part.mbrDiskSignature } : {})
          });
          continue;
        }
        if (!volumeDevicePath && !diskDevicePath) {
          throw new Error(
            `Partition ${part.partitionIndex} (${label}): no Linux device path could be resolved for this partition.`
          );
        }
        // Linux has no VSS. Normal Linux backups enter the consistency check
        // through a volume-backed read; the helper's non-Windows snapshot path
        // converts them to live physical reads, warns, and requires the
        // explicit inconsistent-capture flag. Recovery-mode no-VSS captures
        // stay on the raw physical path for non-BitLocker partitions.
        const readSource: ImagingPartition['readSource'] =
          volumeDevicePath && !unlockedNoVss ? 'volume' : 'physical';
        items.push({
          diskIndex,
          partitionIndex: part.partitionIndex,
          size: part.size,
          offset: part.offset,
          label,
          readSource,
          ...(readSource === 'volume' && volumeDevicePath ? { volumeDevicePath } : {}),
          diskDevicePath,
          ...(part.mountPoint ? { mountPoint: part.mountPoint } : {}),
          ...(part.driveLetter ? { driveLetter: part.driveLetter } : {}),
          ...(part.guid && part.diskGuid ? { gptPartitionGuid: part.guid, gptDiskGuid: part.diskGuid } : {}),
          ...(part.mbrDiskSignature ? { mbrDiskSignature: part.mbrDiskSignature } : {})
        });
        continue;
      }

      if (unlockedNoVss) {
        // WinPE has no PowerShell, so the normal enrichment never supplies a
        // drive letter. The native volume mapper does not need one: it resolves
        // the volume from the partition offset via disk extents. Resolve it for
        // every partition here, including letterless ones.
        const volumeDevicePath = await this.diskEnumerator.getVolumePath(diskIndex, part.offset);
        // NTFS here means a BitLocker-protected OS/data volume (MBR 0x07 / GPT
        // basic data); on Linux lsblk reports the partition's fstype as
        // "BitLocker" instead. If we cannot map the plaintext volume device, a
        // physical read would silently capture ciphertext instead of the
        // unlocked plaintext the user was promised, so stop before writing
        // anything.
        if (!volumeDevicePath && (part.type === 0x07 || isBitlockerFsType(part.fsType))) {
          throw new Error(
            `Partition ${part.partitionIndex} (${label}): no volume device could be resolved for the ` +
              `unlocked-volume backup. Reading the raw disk would capture encrypted sectors, not the ` +
              `decrypted volume, so the backup has been stopped before writing anything. Unlock the ` +
              `BitLocker volume with its recovery password (` +
              `\`opbs bitlocker unlock <device>\` on Linux; or check the disk/partition selection) and ` +
              `try again.`
          );
        }
        items.push({
          diskIndex,
          partitionIndex: part.partitionIndex,
          size: part.size,
          offset: part.offset,
          label,
          readSource: volumeDevicePath ? 'volume' : 'physical',
          volumeDevicePath: volumeDevicePath ?? undefined,
          diskDevicePath: this.diskEnumerator.getPhysicalDrivePath(diskIndex) || undefined,
          driveLetter: part.driveLetter || undefined,
          ...(part.guid && part.diskGuid ? { gptPartitionGuid: part.guid, gptDiskGuid: part.diskGuid } : {}),
          ...(part.mbrDiskSignature ? { mbrDiskSignature: part.mbrDiskSignature } : {}),
          // Only volume-backed partitions opt out of VSS. A non-NTFS partition
          // with no volume device (MSR, EFI, recovery) stays on the raw path.
          ...(volumeDevicePath ? { skipSnapshot: true } : {})
        });
        continue;
      }

      const ineligibleRawType = !part.driveLetter && !canUseVssSnapshot(part);
      const volumeDevicePath = ineligibleRawType
        ? null
        : await this.diskEnumerator.getVolumePath(diskIndex, part.offset);
      // A partition we cannot resolve a volume path for cannot be snapshotted,
      // and reading it live is a smear across time. That is not a fallback we
      // take quietly: either the caller accepts it explicitly, or we stop here
      // before writing anything (field report 2026-11-03).
      if (!ineligibleRawType && !volumeDevicePath && !config.allowInconsistentCapture) {
        throw new Error(
          `Partition ${part.partitionIndex}${part.label ? ` (${part.label})` : ''}: no volume path could be ` +
            `resolved, so no shadow copy can be taken and the partition would be read while Windows is still ` +
            `writing to it. The image could be internally inconsistent - it would restore as a filesystem that ` +
            `looks corrupt, even though every block verifies. The backup has been stopped before writing ` +
            `anything. Fix VSS (see the VSS diagnostics), or retry with --allow-inconsistent if you accept ` +
            `that risk for this partition.`
        );
      }
      items.push({
        diskIndex,
        partitionIndex: part.partitionIndex,
        size: part.size,
        offset: part.offset,
        label,
        readSource: volumeDevicePath ? 'volume' : 'physical',
        volumeDevicePath: volumeDevicePath ?? undefined,
        diskDevicePath: this.diskEnumerator.getPhysicalDrivePath(diskIndex) || undefined,
        driveLetter: part.driveLetter || undefined,
        ...(part.guid && part.diskGuid ? { gptPartitionGuid: part.guid, gptDiskGuid: part.diskGuid } : {}),
        ...(part.mbrDiskSignature ? { mbrDiskSignature: part.mbrDiskSignature } : {})
      });
    }

    // Record the source disk's identity so restores can guard against writing a
    // new partition table back onto the very disk the image came from.
    const disks = await this.diskEnumerator.getDisks();
    const sourceDisk = disks.find((d) => d.index === diskIndex);
    const sourceDiskIdentity =
      sourceDisk && (sourceDisk.model || sourceDisk.serial)
        ? { model: sourceDisk.model ?? '', serial: sourceDisk.serial ?? '' }
        : undefined;

    if (config.baseImagePath) {
      const baseInfo = readImageInfo(config.baseImagePath);
      if (baseInfo.header.partitionCount !== items.length) {
        throw new Error(
          `Base image partition count (${baseInfo.header.partitionCount}) does not match selection (${items.length})`
        );
      }
      // Partition counts match happily across different disks, so they are not
      // enough. An incremental built on another disk's image produces a chain
      // that mixes sources, and that restores as a corrupt volume — silently,
      // because every block of both images is intact. Refuse instead.
      // (Field report 2026-11-04.)
      // Both sides go through the header's fixed field first: it stores 27
      // characters, so comparing it with an untruncated value called every
      // long-model/serial disk "different" (issue #14).
      const baseSerial = normalizeSourceDiskIdentity(baseInfo.header.sourceDiskSerial);
      const baseModel = normalizeSourceDiskIdentity(baseInfo.header.sourceDiskModel);
      if (sourceDisk && (baseSerial || baseModel)) {
        const diskSerial = normalizeSourceDiskIdentity(sourceDisk.serial);
        const diskModel = normalizeSourceDiskIdentity(sourceDisk.model);
        const serialMismatch = !!baseSerial && !!diskSerial && baseSerial !== diskSerial;
        const modelMismatch = !!baseModel && !!diskModel && baseModel !== diskModel;
        if (serialMismatch || modelMismatch) {
          throw new Error(
            `Refusing to build an incremental on ${config.baseImagePath}: that image was made from a ` +
              `different disk (image: ${baseModel || '?'}/${baseSerial || '?'}; this run: ` +
              `${diskModel || '?'}/${diskSerial || '?'}). A chain that mixes two source ` +
              `disks restores as a corrupt volume even though every block verifies. Point the backup at ` +
              `a folder per source disk, or run a full backup instead. Nothing has been written.`
          );
        }
      }
    }

    const destinationDir = normalizeBackupLocation(config.destinationPath);
    // Non-filesystem destinations (S3/SFTP/FTP): write the image to a local temp
    // dir, then upload it after the job completes.
    let streamTempDir: string | undefined;
    if (isNonFilesystemLocation(config.destinationPath)) {
      if (
        config.destinationPath.startsWith('s3://') ||
        config.destinationPath.startsWith('sftp://') ||
        config.destinationPath.startsWith('ftp://') ||
        config.destinationPath.startsWith('webdav://') ||
        config.destinationPath.startsWith('webdavs://') ||
        config.destinationPath.startsWith('onedrive://') ||
        config.destinationPath.startsWith('gdrive://')
      ) {
        streamTempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-stream-'));
      } else {
        throw new Error(
          `Destination '${config.destinationPath}' is not a filesystem path; S3, SFTP, FTP, WebDAV, OneDrive and Google Drive are supported`
        );
      }
    }
    const destDir = streamTempDir ?? destinationDir;
    const destStats = fs.existsSync(destDir) ? fs.statSync(destDir) : null;
    if (!destStats || !destStats.isDirectory()) {
      throw new Error(`Destination is not an existing directory: ${destDir}`);
    }

    const encryption: JobEncryption | undefined = config.passphrase
      ? metadataFromCipher(newImageCipher(config.passphrase))
      : undefined;

    const compressionLevel = config.compressionLevel;
    // Default to multithreaded compression on the app path when compression is
    // enabled and the caller did not explicitly choose a thread count. The job
    // runner keeps a synchronous path for tests and callers that request 0/1.
    let compressionThreads = config.compressionThreads;
    if (compressionThreads === undefined && compressionLevel > 0) {
      compressionThreads = Math.max(1, Math.min(8, os.cpus().length - 1));
    }

    // USN-based changed-block tracking for incrementals. Every volume-backed
    // partition gets a per-partition cursor; the base image's `.usn` sidecar
    // overlays the recorded position(s) on top. Missing or unreadable sidecars
    // are NOT fatal: the seeds stay at `lastUsn: 0` (this run full-scans) and
    // the helper rewrites a fresh sidecar, repairing the chain.
    // A no-VSS volume read has no stable snapshot point to anchor a USN delta
    // against: the journal and the captured blocks come from different moments.
    // Ignore the request in this mode rather than writing a misleading sidecar.
    let useUsnJournal = config.useUsnJournal && !unlockedNoVss;
    let perPartitionUsn: Record<number, { volume: string; lastUsn: number }> | undefined;
    if (useUsnJournal) {
      const volParts = items.filter((p) => p.readSource === 'volume' && p.volumeDevicePath);
      if (volParts.length === 0) {
        useUsnJournal = false; // no volume path to query
      } else {
        perPartitionUsn = {};
        for (const vp of volParts) {
          perPartitionUsn[vp.partitionIndex] = { volume: vp.volumeDevicePath!, lastUsn: 0 };
        }
        if (config.baseImagePath) {
          try {
            const raw = fs.readFileSync(`${config.baseImagePath}.usn`, 'utf-8');
            const sidecar = JSON.parse(raw);
            if (sidecar.version === 2 && Array.isArray(sidecar.partitions)) {
              // Multi-volume format: { version: 2, partitions: [...] } — overlay
              // each cursor, but only when the volume identity still matches
              // (a repartitioned/renamed volume keeps its seed instead of
              // querying a foreign journal against this partition's MFT).
              for (const entry of sidecar.partitions) {
                const seeded = perPartitionUsn[entry.partitionIndex];
                if (seeded && seeded.volume === entry.volume) {
                  seeded.lastUsn = Number(entry.usn);
                }
              }
            } else if (sidecar.volume && sidecar.usn) {
              // Legacy single-volume format: attach the cursor ONLY to the
              // partition that actually is that volume; every other partition
              // keeps `lastUsn: 0` and full-scans this run.
              const match = volParts.find((vp) => vp.volumeDevicePath === sidecar.volume);
              if (match) {
                perPartitionUsn[match.partitionIndex].lastUsn = Number(sidecar.usn);
              }
            }
          } catch {
            // Missing/corrupt sidecar: keep the zero seeds (repairing run).
          }
        }
      }
    }

    // Resume support: if a partial image already exists at the target path and
    // its format settings match this job, resume from where the previous run
    // left off instead of starting fresh. Only block counts that are exactly
    // recoverable are reused (frames have self-describing headers); the block
    // index is rewritten at the end as usual.
    const imagePath = config.imageName
      ? path.join(destDir, `${sanitizeImageName(config.imageName)}.opbs`)
      : defaultImagePath(destDir, diskIndex);
    let resumeCheckpoint: ResumeCheckpoint | undefined;
    if (config.resume && fs.existsSync(imagePath)) {
      try {
        const scan = scanPartialImage(imagePath, items, config.blockSize ?? DEFAULT_BLOCK_SIZE);
        const compatible =
          !scan.complete &&
          scan.header.partitionCount === items.length &&
          scan.header.blockSize === (config.blockSize ?? DEFAULT_BLOCK_SIZE) &&
          scan.header.compressionId === getCompressionId(config.compressionLevel, config.compressionType) &&
          scan.header.cipherId === (encryption ? encryption.cipherId : CIPHER_NONE);

        if (compatible && scan.completedPartitions <= items.length && scan.blocks.length > 0) {
          const completed = scan.completedPartitions;
          const restartAtPartition = Math.min(completed, items.length);
          // Real (disk) partition indices that are fully written, so blocks kept
          // from the partial image are matched regardless of the selected subset
          // ordering in `items`.
          const keptIndexes = new Set<number>();
          for (let i = 0; i < restartAtPartition; i++) {
            keptIndexes.add(items[i].partitionIndex);
          }
          // Drop the partially-written frames of the interrupted partition so
          // that partition is restarted from a clean partition boundary.
          const keptBlocks = scan.blocks.filter((b) => keptIndexes.has(b.partitionIndex));
          const restartOffset =
            restartAtPartition < items.length
              ? (scan.partitionStartOffsets[restartAtPartition] ?? scan.cursor)
              : scan.cursor;

          resumeCheckpoint = {
            imagePath,
            cursor: restartOffset,
            completedPartitions: restartAtPartition,
            partitionBytes: 0,
            sourceBlockIndex: 0,
            blocksWritten: keptBlocks.length,
            bytesWritten: keptBlocks.reduce((s, b) => s + b.rawSize, 0),
            skippedBlocks: 0
          };
        }
      } catch {
        resumeCheckpoint = undefined; // not a resumable partial image
      }
    }

    // Multi-volume: auto-detect FAT32 and cap volume size at 3.9 GB, or use
    // the user's explicit maxVolumeSize if set.
    let maxVolumeSize = config.maxVolumeSize ?? 0;
    if (!maxVolumeSize && !isNonFilesystemLocation(config.destinationPath)) {
      const fsType = detectFilesystemType(destDir);
      logger.info(`Filesystem detection for ${destDir}: ${fsType ?? 'unknown'}`);
      maxVolumeSize = getMaxVolumeSizeForFs(fsType);
      if (maxVolumeSize > 0) {
        logger.info(`Destination filesystem is ${fsType}; splitting image into ${Math.ceil(maxVolumeSize / (1024 * 1024))} MB volumes`);
      }
    }

    return {
      type: 'backup',
      priority: normalizeJobPriority(config.priority),
      imagePath,
      blockSize: config.blockSize ?? DEFAULT_BLOCK_SIZE,
      compressionLevel,
      compressionType: config.compressionType,
      compressionThreads,
      ...(config.readLanes && config.readLanes > 1 ? { readLanes: config.readLanes } : {}),
      verificationEnabled: config.verificationEnabled,
      partitions: items,
      baseImagePath: config.baseImagePath,
      encryption,
      ...(config.resume ? { resume: true } : {}),
      ...(resumeCheckpoint ? { resumeCheckpoint } : {}),
      ...(config.usedBlocksOnly ? { usedBlocksOnly: true } : {}),
      ...(config.allowInconsistentCapture ? { allowInconsistentCapture: true } : {}),
      ...(unlockedNoVss ? { readUnlockedVolumeNoVss: true } : {}),
      ...(config.vssConsistency === 'crash' ? { vssConsistency: 'crash' as const } : {}),
      ...(config.snapshotHooks !== undefined ? { snapshotHooks: config.snapshotHooks } : {}),
      ...(config.snapshotAdapter !== undefined ? { snapshotAdapter: config.snapshotAdapter } : {}),
      ...(config.databaseScan !== undefined ? { databaseScan: config.databaseScan } : {}),
      ...(useUsnJournal && perPartitionUsn
        ? {
            useUsnJournal: true,
            perPartitionUsn,
            ...(config.usnFullScanThreshold !== undefined
              ? { usnFullScanThreshold: config.usnFullScanThreshold }
              : {})
          }
        : {}),
      sourceDisk: sourceDiskIdentity,
      ...(maxVolumeSize > 0 ? { maxVolumeSize } : {})
    };
  }

  async runBackup(config: BackupJobConfig, onProgress: (p: JobProgress) => void): Promise<JobResult> {
    // A VHD source cannot be built here (the file is not attached yet): the
    // helper attaches it read-only, discovers the disk index and builds the
    // job itself — same pattern as restore-vhd targets.
    const payload: ImagingJob | BackupVhdJob = config.sourceVirtualDisk
      ? { type: 'backup-vhd', config }
      : await this.buildJob(config);

    logger.info(
      payload.type === 'backup'
        ? `Starting elevated backup to ${payload.imagePath}`
        : `Starting elevated backup from virtual disk ${config.sourceVirtualDisk}`,
      payload.type === 'backup'
        ? {
            partitions: payload.partitions.length,
            totalBytes: payload.partitions.reduce((s, p) => s + p.size, 0),
            usedBlocksOnly: !!payload.usedBlocksOnly
          }
        : { destination: config.destinationPath }
    );

    const launched = launchElevatedJob<ImagingJob | BackupVhdJob, JobProgress, JobResult>(payload, {
      cancelMessage: 'Backup cancelled by user'
    });
    this.current = launched;

    launched.onProgress(onProgress);

    try {
      const result = await launched.promise;
      if (result.ok && config.destinationPath.startsWith('s3://')) {
        await this.uploadImageToS3(config.destinationPath, result.imagePath, config.s3Profile);
      } else if (result.ok && config.destinationPath.startsWith('sftp://')) {
        await this.uploadImageToSftp(config.destinationPath, result.imagePath, config.sftpProfile);
      } else if (result.ok && config.destinationPath.startsWith('ftp://')) {
        await this.uploadImageToFtp(config.destinationPath, result.imagePath, config.ftpProfile);
      } else if (
        result.ok &&
        (config.destinationPath.startsWith('webdav://') || config.destinationPath.startsWith('webdavs://'))
      ) {
        await this.uploadImageToWebDav(config.destinationPath, result.imagePath, config.webdavProfile);
      } else if (result.ok && config.destinationPath.startsWith('onedrive://')) {
        await this.uploadImageToCloudStore(
          'OneDrive',
          resolveOneDriveConfig(config.oneDriveProfile, config.destinationPath),
          result.imagePath
        );
      } else if (result.ok && config.destinationPath.startsWith('gdrive://')) {
        await this.uploadImageToCloudStore(
          'Google Drive',
          resolveGDriveConfig(config.gDriveProfile, config.destinationPath),
          result.imagePath
        );
      }
      return result;
    } finally {
      if (this.current === launched) {
        this.current = null;
      }
    }
  }

  /** Upload a locally-written image to S3 and remove the temp directory. */
  private async uploadImageToS3(
    uri: string,
    imagePath: string,
    profile?: Partial<S3Config>
  ): Promise<void> {
    const config = resolveS3Config(profile, uri);
    if (!config.accessKeyId || !config.secretAccessKey) {
      throw new Error('S3 access keys are required to upload to S3 (set the cloud profile in Settings or AWS_ACCESS_KEY_ID/AWS_SECRET_ACCESS_KEY)');
    }
    const objectLock = buildObjectLock(config);
    const store = new S3Store(config);
    const key = path.basename(imagePath);
    logger.info(`Uploading ${imagePath} to s3://${config.bucket}/${config.prefix ? config.prefix + '/' : ''}${key}${objectLock ? ` (Object Lock ${objectLock.mode} until ${objectLock.retainUntil})` : ''}`);
    // putFile streams (multipart for big images) instead of buffering the
    // whole image in memory, and carries the Object Lock retention headers.
    await store.putFile(imagePath, key, { objectLock });
    await this.uploadBitlockerSidecar(imagePath, (localPath, remoteKey) =>
      store.put(remoteKey, fs.readFileSync(localPath), objectLock)
    );
    try {
      fs.rmSync(path.dirname(imagePath), { recursive: true, force: true });
    } catch {
      /* best-effort temp cleanup */
    }
  }

  /**
   * Upload `<image>.bitlocker.json` next to the image when the helper wrote
   * one (encrypted backups). Runs after the image itself is safe: a sidecar
   * failure is logged loudly but never fails the completed backup.
   */
  private async uploadBitlockerSidecar(
    imagePath: string,
    put: (localPath: string, remoteKey: string) => Promise<void>
  ): Promise<void> {
    const sidecarPath = `${imagePath}.bitlocker.json`;
    if (!fs.existsSync(sidecarPath)) return;
    try {
      await put(sidecarPath, `${path.basename(imagePath)}.bitlocker.json`);
      logger.info(`Uploaded BitLocker key sidecar for ${path.basename(imagePath)}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logger.error(`BitLocker key sidecar upload failed for ${path.basename(imagePath)}: ${message}`);
    }
  }

  /** Upload a locally-written image to SFTP and remove the temp directory. */
  private async uploadImageToSftp(
    uri: string,
    imagePath: string,
    profile?: Partial<SftpConfig>
  ): Promise<void> {
    const config = resolveSftpConfig(profile, uri);
    if (!config.host) {
      throw new Error('SFTP destination requires a host (set the cloud profile in Settings or use sftp://user@host/path)');
    }
    if (!config.username) {
      throw new Error('SFTP destination requires a username (set the cloud profile in Settings or use sftp://user@host/path)');
    }
    if (!config.password && !config.privateKey) {
      throw new Error('SFTP credentials are required (set the cloud profile in Settings or SFTP_PASSWORD/SFTP_PRIVATE_KEY)');
    }
    const store = new SftpStore({ config });
    const key = path.basename(imagePath);
    logger.info(`Uploading ${imagePath} to sftp://${config.host}${config.remotePath ? '/' + config.remotePath : ''}/${key}`);
    await store.uploadFile(imagePath, key);
    await this.uploadBitlockerSidecar(imagePath, (localPath, remoteKey) => store.uploadFile(localPath, remoteKey));
    try {
      fs.rmSync(path.dirname(imagePath), { recursive: true, force: true });
    } catch {
      /* best-effort temp cleanup */
    }
  }

  /** Upload a locally-written image to FTP/FTPS and remove the temp directory. */
  private async uploadImageToFtp(
    uri: string,
    imagePath: string,
    profile?: Partial<FtpConfig>
  ): Promise<void> {
    const config = resolveFtpConfig(profile, uri);
    if (!config.host) {
      throw new Error('FTP destination requires a host (set the cloud profile in Settings or use ftp://user@host/path)');
    }
    if (!config.username) {
      throw new Error('FTP destination requires a username (set the cloud profile in Settings or use ftp://user@host/path)');
    }
    if (!config.password) {
      throw new Error('FTP credentials are required (set the cloud profile in Settings or FTP_PASSWORD)');
    }
    const store = new FtpStore({ config });
    const key = path.basename(imagePath);
    logger.info(`Uploading ${imagePath} to ftp://${config.host}${config.remotePath ? '/' + config.remotePath : ''}/${key} (${config.secure})`);
    await store.uploadFile(imagePath, key);
    await this.uploadBitlockerSidecar(imagePath, (localPath, remoteKey) => store.uploadFile(localPath, remoteKey));
    try {
      fs.rmSync(path.dirname(imagePath), { recursive: true, force: true });
    } catch {
      /* best-effort temp cleanup */
    }
  }

  /** Upload a locally-written image to WebDAV and remove the temp directory. */
  private async uploadImageToWebDav(
    uri: string,
    imagePath: string,
    profile?: Partial<WebDavConfig>
  ): Promise<void> {
    const config = resolveWebDavConfig(profile, uri);
    if (!config.host) {
      throw new Error(
        'WebDAV destination requires a host (set the cloud profile in Settings or use webdavs://user@host/path)'
      );
    }
    if (!config.username || !config.password) {
      throw new Error('WebDAV credentials are required (set the cloud profile in Settings or WEBDAV_USER/WEBDAV_PASSWORD)');
    }
    const store = new WebDavStore({ config });
    const key = path.basename(imagePath);
    logger.info(
      `Uploading ${imagePath} to ${config.scheme}://${config.host}${config.remotePath ? '/' + config.remotePath : ''}/${key}`
    );
    await store.uploadFile(imagePath, key);
    await this.uploadBitlockerSidecar(imagePath, (localPath, remoteKey) => store.uploadFile(localPath, remoteKey));
    try {
      fs.rmSync(path.dirname(imagePath), { recursive: true, force: true });
    } catch {
      /* best-effort temp cleanup */
    }
  }

  /** Upload a locally-written image to OneDrive or Google Drive and clean up. */
  private async uploadImageToCloudStore(
    provider: string,
    config: OneDriveConfig | GDriveConfig,
    imagePath: string
  ): Promise<void> {
    if ('tenant' in config) {
      if (!config.clientId || !config.refreshToken) {
        throw new Error('OneDrive is not signed in (configure the client ID and Sign in, or set OPBS_ONEDRIVE_CLIENT_ID / OPBS_ONEDRIVE_REFRESH_TOKEN)');
      }
    } else if (!config.clientId || !config.clientSecret || !config.refreshToken) {
      throw new Error('Google Drive is not signed in (configure the client ID/secret and Sign in, or set OPBS_GDRIVE_CLIENT_ID / OPBS_GDRIVE_CLIENT_SECRET / OPBS_GDRIVE_REFRESH_TOKEN)');
    }
    const store = 'tenant' in config ? new OneDriveStore({ config }) : new GDriveStore({ config });
    const key = path.basename(imagePath);
    logger.info(`Uploading ${imagePath} to ${provider} (${config.remotePath ? config.remotePath + '/' : ''}${key})`);
    await store.uploadFile(imagePath, key);
    await this.uploadBitlockerSidecar(imagePath, (localPath, remoteKey) => store.uploadFile(localPath, remoteKey));
    try {
      fs.rmSync(path.dirname(imagePath), { recursive: true, force: true });
    } catch {
      /* best-effort temp cleanup */
    }
  }

  async cancel(): Promise<void> {
    if (this.current) {
      this.current.cancel();
    }
  }
}

export function mapJobProgress(jobProgress: JobProgress): {
  phase: 'preparing' | 'snapshotting' | 'backing_up' | 'verifying' | 'finalizing' | 'completed' | 'error';
  percentComplete: number;
  bytesProcessed: number;
  totalBytes: number;
  speed: number;
  estimatedTimeRemaining: number;
  currentPartition: string;
  resuming?: boolean;
  verifyDone?: number;
  verifyTotal?: number;
} {
  let phase: 'preparing' | 'snapshotting' | 'backing_up' | 'verifying' | 'finalizing' | 'completed' | 'error';
  switch (jobProgress.phase) {
    case 'snapshotting':
      phase = 'snapshotting';
      break;
    case 'reading':
      phase = 'backing_up';
      break;
    case 'writing-index':
      // Imaging bytes are done; the tail (block index, header patch) must not
      // masquerade as "Backing up" at a pinned 99%.
      phase = 'finalizing';
      break;
    case 'verifying':
      phase = 'verifying';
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
    currentPartition: jobProgress.currentPartition,
    ...(jobProgress.resuming ? { resuming: true } : {}),
    ...(jobProgress.verifyTotal ? { verifyDone: jobProgress.verifyDone ?? 0, verifyTotal: jobProgress.verifyTotal } : {})
  };
}