import type { JobPriority } from '../utils/process-priority';
import type { HardwareAdaptConfig, HardwareAdaptResult } from './hardware-adapt';
import type { SnapshotHooksSpec } from './snapshot-hooks';
import type { SnapshotAdapterSpec, SnapshotAdapterType } from './snapshot-adapters';
import type { BackupConsistency } from '../backup/consistency';
import type { DatabaseFootprintHit, DatabaseScanMode } from '../backup/database-footprints';

export type ReadSource = 'volume' | 'physical';

export type VssConsistency = 'application' | 'crash';
export type VssSnapshotOptionsArg =
  | VssConsistency
  | { applicationConsistent?: boolean };

export interface NativeImagingApi {
  createSnapshot(
    volumePath: string,
    consistency?: VssSnapshotOptionsArg
  ): { id: string; devicePath: string };
  /**
   * One snapshot set covering several volumes, so they share a single point
   * in time. Optional so older native builds and test doubles still work;
   * the caller falls back to per-volume snapshots and says so.
   */
  createSnapshotSet?(
    volumePaths: string[],
    consistency?: VssSnapshotOptionsArg
  ): Array<{ id: string; devicePath: string }>;
  deleteSnapshot(id: string): boolean;
  /** `lane` selects a distinct device handle for overlapping reads. */
  readBlocks(devicePath: string, offset: bigint, length: bigint, lane?: number): Buffer;
  writeBlocks(devicePath: string, offset: bigint, data: Buffer): number;
  readBlocksAsync?(devicePath: string, offset: bigint, length: bigint, lane?: number): Promise<Buffer>;
  writeBlocksAsync?(devicePath: string, offset: bigint, data: Buffer): Promise<number>;
  getPhysicalDrivePath(diskIndex: number): string;
  getVolumePath?(diskIndex: number, partitionOffset: number): string;
  queryUsnJournal?(volumePath: string, startUsn?: number): Array<{ usn: bigint; fileReference: bigint; reason: number; fileName: string }>;
  getUsnJournalInfo?(volumePath: string): { firstUsn: bigint; nextUsn: bigint; lowestValidUsn: bigint };
  crc32?(data: Uint8Array, seed?: number): number;
  closeAllHandles?(): void;
  /** Lock + dismount a mounted volume so raw writes are not racing the FS cache. */
  lockAndDismountVolume?(volumePath: string): boolean;
  /** Unlock/close volumes held by lockAndDismountVolume. */
  releaseLockedVolumes?(): void;
  /**
   * Why the last lockAndDismountVolume failed, or how it won (e.g. a forced
   * dismount because something held the volume). Empty when it just worked.
   */
  getLastLockNote?(): string;
  /** Ask Windows to re-read the partition table after a raw restore. */
  updateDiskProperties?(devicePath: string): boolean;
  /** Windows' current view of a disk's partitions (post-rescan layout). */
  getPartitions?(diskIndex: number): Array<{ partitionIndex: number; offset: number; size: number; type?: number }>;
  /**
   * Build a GPT or MBR partition table. Returns the regions (byte offset + data)
   * the elevated helper writes via writeBlocks before restoring partitions.
   */
  buildPartitionTable?(
    scheme: 'gpt' | 'mbr',
    lbaCount: bigint | number,
    entries: Array<{
      offset: number;
      size: number;
      typeGuid?: string;
      uniqueGuid?: string;
      name?: string;
      bootable?: boolean;
      mbrType?: number;
    }>,
    opts?: { diskGuid?: string; diskSignature?: number }
  ): { firstUsableLBA: number; lastUsableLBA: number; regions: Array<{ offset: number; data: Buffer }> };
}

export interface ImagingPartition {
  diskIndex: number;
  partitionIndex: number;
  size: number;
  offset: number;
  label: string;
  /** GPT unique partition GUID + disk GUID of the source disk (Windows). */
  gptPartitionGuid?: string;
  gptDiskGuid?: string;
  /** MBR disk signature of the source disk (Windows, MBR). */
  mbrDiskSignature?: number;
  readSource: ReadSource;
  volumeDevicePath?: string;
  /** Kernel/device path of the whole disk (Linux: /dev/sda; Windows: \\\\.\\PhysicalDriveN). */
  diskDevicePath?: string;
  /** Linux mountpoint when the partition was mounted during buildJob (read-only probes). */
  mountPoint?: string;
  /** Source drive letter when the partition has one (BitLocker key capture
   *  matches encrypted volumes to job partitions by letter). */
  driveLetter?: string;
  /**
   * Read this partition from its volume device without taking a VSS snapshot.
   * Used for unlocked BitLocker volumes on bootable recovery media, where raw
   * physical reads would capture ciphertext and VSS is unavailable. Such a
   * capture has no guaranteed point in time and is marked as inconsistent in
   * the image header.
   */
  skipSnapshot?: boolean;
}

/**
 * Derived-cipher metadata carried on a job so the helper never needs to see a
 * raw passphrase. `saltHex`/`keyHex` are the PBKDF2 salt and derived key.
 */
export interface JobEncryption {
  cipherId: number;
  saltHex: string;
  kdfIterations: number;
  keyHex: string;
}

export interface ResumeCheckpoint {
  imagePath: string;
  /** File offset where the next compressed frame should be written. */
  cursor: number;
  /** Number of partitions whose blocks are fully written. */
  completedPartitions: number;
  /** Source bytes written for the current (partially written) partition. */
  partitionBytes: number;
  /** Next source block index to read within the current partition. */
  sourceBlockIndex: number;
  /** Total compressed blocks written so far. */
  blocksWritten: number;
  /** Total source bytes read and written so far. */
  bytesWritten: number;
  /** Blocks skipped (USN/incremental/used-blocks filtering). */
  skippedBlocks: number;
}

export interface ImagingJob {
  type: 'backup';
  /** CPU priority applied by the helper before any work (absent = normal). */
  priority?: JobPriority;
  imagePath: string;
  blockSize: number;
  compressionLevel: number;
  verificationEnabled: boolean;
  partitions: ImagingPartition[];
  /**
   * Proceed even though one or more partitions cannot be captured from a
   * consistent point in time (no VSS snapshot available).
   *
   * A capture without a snapshot reads a live disk while Windows and every
   * running application keep writing to it. The resulting image is a smear
   * across time: the allocation bitmap and the file records can come from
   * different moments, and a restore of it produces a filesystem chkdsk
   * describes as corrupt. Every block can still pass its checksum.
   *
   * This is an explicit escape hatch for filesystems VSS cannot snapshot
   * (FAT32/exFAT) and for people who understand the consequence. It is never
   * the default: a backup that cannot obtain a snapshot stops and says so.
   * (Field report 2026-11-03: a machine with broken VSS produced silently
   * inconsistent images for days, and only chkdsk on a restore revealed it.)
   */
  allowInconsistentCapture?: boolean;
  /** For incremental backups: path to the base image this delta builds on. */
  baseImagePath?: string;
  encryption?: JobEncryption;
  /** Compression algorithm to use (defaults to deflate when level > 0). */
  compressionType?: 'deflate' | 'zstd';
  /** Worker threads for multithreaded compression (0/unset = synchronous). */
  compressionThreads?: number;
  /**
   * Overlapping source-read lanes (1/unset = the original single read).
   * Reads are issued ahead of the writer but frames are still written in source
   * order, so this changes throughput only. Experimental until measured by
   * someone other than the author, hence opt-in.
   */
  readLanes?: number;
  /** Use the USN journal to read only changed blocks for an incremental. */
  useUsnJournal?: boolean;
  /** Volume path whose USN journal to query (single-volume legacy). */
  usnVolume?: string;
  /** Last backup's journal USN (single-volume legacy). */
  usnLastUsn?: number;
  /** Per-partition USN state for multi-volume tracking. Each entry maps a
   *  partition index to its volume path and journal cursor. When present, this
   *  takes precedence over usnVolume/usnLastUsn. */
  perPartitionUsn?: Record<number, { volume: string; lastUsn: number }>;
  /** Fraction (0..1) of a partition's blocks that USN may report as changed
   *  before the run gives up on the journal for that partition and full-scans
   *  (undefined = no limit; `0` = only an empty changed set is accepted). */
  usnFullScanThreshold?: number;
  /** Only capture blocks containing allocated clusters (NTFS $Bitmap). Free
   *  space is skipped; non-NTFS partitions fall back to a full capture. */
  usedBlocksOnly?: boolean;
  /** Identity of the disk being imaged, persisted in the image header. */
  sourceDisk?: { model: string; serial: string };
  /** When set, the backup may be resumed from a partial image. Completed
   *  partitions are kept on failure so a later run continues from the same
   *  target path. */
  resume?: boolean;
  /** When set, resume the backup from this checkpoint instead of starting fresh. */
  resumeCheckpoint?: ResumeCheckpoint;
  /** Maximum size in bytes for each volume file (0/undefined = no splitting).
   *  Used for multi-volume images on FAT32 destinations. */
  maxVolumeSize?: number;
  /**
   * VSS snapshot consistency: 'application' coordinates with writers for an
   * application-consistent snapshot (default); 'crash' skips writer engagement
   * for a faster crash-consistent snapshot.
   */
  vssConsistency?: VssConsistency;
  /**
   * Local application quiesce hooks (Phase A, docs/app-aware-backup.md):
   * `pre` runs before the snapshot/live capture, `post` releases the app
   * after the snapshot freezes (Windows) or after the live read completes.
   * Local-only: fleet policy validation rejects configs containing this field.
   */
  snapshotHooks?: SnapshotHooksSpec;
  /**
   * Built-in local application quiesce adapter (Phase B): PostgreSQL,
   * MySQL/MariaDB or SQLite. Mutually exclusive with snapshotHooks.
   * Local-only: rejected by fleet policy validation.
   */
  snapshotAdapter?: SnapshotAdapterSpec;
  /**
   * Database footprint detection mode (Phase C2): 'common' (default) probes
   * common per-volume install/data paths; 'image' also walks the final
   * image's NTFS MFT (deeper, opt-in); 'off' disables detection.
   */
  databaseScan?: DatabaseScanMode;
  /**
   * Recovery-media mode: read unlocked volume devices in their decrypted form
   * without VSS. Every volume-backed partition in the job is marked
   * `skipSnapshot`; no USN tracking is used, and the image is labelled as
   * having no guaranteed point in time.
   */
  readUnlockedVolumeNoVss?: boolean;

}

export interface RestoreTarget {
  partitionIndex: number;
  diskIndex: number;
  offset: number;
  /**
   * On-disk size of the restored partition. When larger than the captured
   * partition size the helper grows the partition's filesystem after writing
   * the partition data (NTFS grow-on-restore).
   */
  size?: number;
  /** Disk device path (Linux: /dev/sda), resolved by the restore engine. */
  diskDevicePath?: string;
  label: string;
}

export interface RestoreJob {
  type: 'restore';
  /** CPU priority applied by the helper before any work (absent = normal). */
  priority?: JobPriority;
  imagePath: string;
  verifyBeforeWrite: boolean;
  /**
   * Destination-delta restore: `full` (default) writes every image block;
   * `delta-exact` skips blocks already identical on the target (byte-exact
   * result); `delta-ntfs` also skips clusters free in both filesystems.
   */
  restoreMode?: 'full' | 'delta-exact' | 'delta-ntfs';
  targets: RestoreTarget[];
  /** For chained restoration: delta images to apply after the base image. */
  applyDeltas?: string[];
  encryption?: JobEncryption;
  /**
   * Per-source key material: every backup mints its own salt, so each chain
   * member decrypts with a different key. The helper must never apply one
   * source's key to another member. Preferred over `encryption`, which keeps
   * the root's key as the single-source fallback.
   */
  sourceEncryption?: Array<JobEncryption & { imagePath: string }>;
  /**
   * Phase C3: capture provenance of the newest source image in the restore
   * chain, read from its backup analytics. Reporting only (no restore
   * behavior change); absent for Macrium images or when no provenance is on
   * disk (older backups, cloud-staged copies).
   */
  sourceConsistency?: BackupConsistency;
  /**
   * Macrium Reflect X key material for a password-protected image: the
   * PBKDF2-derived key (hex) plus Macrium's AES variant code (10/12/14). The
   * elevated helper receives this instead of the passphrase, and the key never
   * reaches the renderer.
   */
  macriumKey?: { key: string; aes: number };
  /** Worker threads for multithreaded restore decompression (0/unset = sync). */
  compressionThreads?: number;
  /**
   * Partition-table plan for a dissimilar-hardware restore. The elevated
   * helper builds the table via the native addon and writes it to the target
   * disk before restoring any partition contents.
   */
  writeTable?: {
    scheme: 'gpt' | 'mbr';
    diskSize: number;
    diskGuid?: string;
    diskSignature?: number;
    entries: Array<{
      offset: number;
      size: number;
      typeGuid?: string;
      uniqueGuid?: string;
      name?: string;
      bootable?: boolean;
      mbrType?: number;
    }>;
  };
  /** Read back the written filesystem after every target and validate the
   *  boot sector / MFT. The CLI `drill` subcommand sets this flag. */
  validateAfterWrite?: boolean;
  /** Read back every restored block from the target disk and compare its CRC
   *  against the image's stored CRC. Catches silent disk write failures. */
  verifyAfterRestore?: boolean;
  /**
   * Zero every block in the target range that the image chain does not contain
   * (used-blocks / incremental gaps). Default true so free space left by a
   * post-backup file cannot survive a restore. Set false to skip gap wipe
   * (faster; leaves spare space untouched like older releases).
   */
  clearFreeSpace?: boolean;
  /**
   * Opt-in post-restore offline Windows hardware adaptation (ReDeploy-style):
   * inject driver folders with DISM into the restored Windows installation
   * before the target is booted on different hardware.
   */
  hardwareAdapt?: HardwareAdaptConfig;
  /**
   * Build-time warnings/hints (e.g. the target disk looks identical to the
   * source) that the helper appends to the restore result's warnings.
   */
  warnings?: string[];
  /**
   * Shrink-on-restore feasibility (NTFS), present when a target is smaller
   * than its captured partition. The helper computes the full relocation
   * plan itself; this carries the preflight minimum so `--preflight` can
   * print it and buildJob can refuse a target below the minimum before any
   * disk is touched.
   */
  shrinkInfo?: Array<{
    partitionIndex: number;
    /** Captured (current) partition size in bytes. */
    currentBytes: number;
    /** Requested (shrunk) partition size in bytes. */
    targetBytes: number;
    /** Smallest size the NTFS shrink planner can safely target. */
    minTargetBytes: number;
    minTargetClusters: number;
    usedClusters: number;
    clusterSize: number;
  }>;
}

export type JobPhase = 'snapshotting' | 'reading' | 'writing-index' | 'verifying' | 'completed';
export type RestoreJobPhase = 'reading-image' | 'verifying' | 'writing' | 'completed';

export interface JobProgress {
  phase: JobPhase;
  percent: number;
  /** Planned capture work completed: blocks read from the source. Skipped
   *  free space and unchanged blocks that were never read do not count, so
   *  `percent` and `speed` describe actual work rather than partition size. */
  bytesDone: number;
  /** Planned capture bytes for the run (allocated/changed blocks only when
   *  those filters are active), not the sum of partition sizes. */
  totalBytes: number;
  speed: number;
  currentPartition: string;
  createdAt: number;
  /** True while a backup is continuing a previously interrupted image. */
  resuming?: boolean;
  /** Post-write verification progress (frames verified / total). */
  verifyDone?: number;
  verifyTotal?: number;
}

export interface JobResult {
  ok: boolean;
  error?: string;
  cancelled?: boolean;
  imagePath: string;
  totalBytes: number;
  bytesWritten: number;
  durationMs: number;
  blocksWritten: number;
  snapshotsCreated: number;
  verifiedBlocks: number;
  skippedBlocks?: number;
  incremental?: boolean;
  resumed?: boolean;
  /** The helper already wrote the `.opar` parity sidecar during capture. */
  parityBuilt?: boolean;
  /**
   * Set when the helper tried to build parity during capture but stopped:
   * 'size-limit' when the sidecar cannot fit the destination's per-file limit
   * (FAT32 4 GB), 'error' for any other helper-side parity failure. Absent
   * for resumed images, where the helper does not attempt parity and the
   * parent rebuilds it.
   */
  paritySkipped?: 'size-limit' | 'error';
  /** Outcome of local `snapshotHooks` when configured for this backup. */
  snapshotHooks?: {
    pre: 'completed' | 'failed' | 'skipped';
    post: 'completed' | 'failed' | 'skipped';
  };
  /** Outcome of the local built-in `snapshotAdapter` when configured. */
  snapshotAdapter?: {
    type: SnapshotAdapterType;
    pre: 'completed' | 'failed' | 'skipped';
    post: 'completed' | 'failed' | 'skipped';
  };
  /** How this backup's source capture was coordinated (Phase C1 provenance). */
  consistency?: BackupConsistency;
  /** Database files seen without a hook/adapter (Phase C2 warnings). */
  databaseFootprints?: DatabaseFootprintHit[];
  warnings: string[];
  /** Set when the image was journaled into an immutable repository. */
  repoRecord?: { image: string; lockUntil: string };
  /** Set when the repository journal was re-anchored off-box after the run. */
  repoAnchor?: { target: string; seq: number; anchoredAt: string };
}

export interface RestoreJobProgress {
  phase: RestoreJobPhase;
  percent: number;
  bytesDone: number;
  totalBytes: number;
  speed: number;
  currentPartition: string;
  createdAt: number;
}

export interface RestoreJobResult {
  ok: boolean;
  error?: string;
  cancelled?: boolean;
  imagePath: string;
  totalBytes: number;
  bytesWritten: number;
  durationMs: number;
  blocksWritten: number;
  targetsRestored: number;
  verifiedBeforeWrite: boolean;
  warnings: string[];
  /** Free-space blocks zeroed because they were absent from the image chain. */
  freeBlocksCleared?: number;
  /** Per-partition filesystem checks populated when validateAfterWrite is set. */
  fsValidation?: Array<{
    partitionIndex: number;
    label: string;
    ok: boolean;
    skipped?: boolean;
    checks: Record<string, boolean | string | number>;
    error?: string;
    note?: string;
  }>;
  /** Aggregate restore-drill outcome. */
  drill?: { ok: boolean; failures: string[] };
  /**
   * Phase C3: capture provenance of the restored source backup, carried from
   * the restore job/analytics for restore/drill reporting. Absent when
   * unknown (older backups, Macrium, cloud-staged copies).
   */
  sourceConsistency?: BackupConsistency;
  /**
   * Post-restore hardware adaptation outcome when `RestoreJob.hardwareAdapt`
   * was requested. The restore result can be `ok:true` while adaptation fails;
   * callers must treat `hardwareAdapt.ok === false` as a failed request.
   */
  hardwareAdapt?: HardwareAdaptResult;
  /**
   * Converted VM disk metadata when RestoreJobConfig.vmDiskConvert was used.
   * Present on a successful conversion (the output file was moved into place).
   */
  vmDisk?: {
    outputPath: string;
    format: 'vhd' | 'vhdx';
    virtualSize: number;
    type: 'dynamic' | 'fixed';
  };
}

/** A disk-to-disk clone: read selected live partitions and write them straight
 *  onto another local disk (optionally laying a fresh partition table). */
export interface CloneJob {
  type: 'clone';
  /** CPU priority applied by the helper before any work (absent = normal). */
  priority?: JobPriority;
  sourceDiskIndex: number;
  /** Source partitions to clone. */
  partitions: ImagingPartition[];
  /** Where each selected partition lands on the target disk. */
  targets: RestoreTarget[];
  /** Capture block granularity (bytes). */
  blockSize: number;
  /** Skip free-space blocks (NTFS $Bitmap); non-NTFS falls back to full copy. */
  usedBlocksOnly?: boolean;
  /** Fresh partition-table plan for the target disk (optional). */
  writeTable?: RestoreJob['writeTable'];
  /** Build-time warnings/hints (target looks like the source, etc.). */
  warnings?: string[];
}

export type CloneJobPhase = 'snapshotting' | 'reading' | 'writing' | 'completed';

export interface CloneJobProgress {
  phase: CloneJobPhase;
  percent: number;
  bytesDone: number;
  totalBytes: number;
  speed: number;
  currentPartition: string;
  createdAt: number;
}

export interface CloneJobResult {
  ok: boolean;
  error?: string;
  cancelled?: boolean;
  sourceDiskIndex: number;
  targetDiskIndex: number;
  totalBytes: number;
  bytesWritten: number;
  durationMs: number;
  blocksWritten: number;
  targetsRestored: number;
  usedBlocksSkipped?: number;
  warnings: string[];
}

export function emptyProgress(): JobProgress {
  return {
    phase: 'snapshotting',
    percent: 0,
    bytesDone: 0,
    totalBytes: 0,
    speed: 0,
    currentPartition: '',
    createdAt: Date.now()
  };
}