import * as fs from 'fs';
import * as path from 'path';
import { createHash } from 'crypto';
import { logger } from '../utils/logger';
import { detectFilesystemType, getMaxFileSizeForFs } from '../utils/location';
import { collectAndWriteSidecar } from '../utils/bitlocker-capture';
import { loadNative } from '../utils/native-loader';
import type { PipeClient } from '../utils/pipe-ipc';
import { readAndConsumeJob } from './job-file';
import { applyProcessPriority } from '../utils/process-priority';
import {
  ImageHeader,
  PartitionEntryMeta,
  BlockRecord,
  encodeHeader,
  encodePartitionEntry,
  encodeBlockIndexEntry,
  encodeBlockFrameParts,
  verifyImage,
  readImageInfo,
  readBlockDataFromImage,
  readFrameFromImage,
  IMAGE_VERSION,
  DEFAULT_BLOCK_SIZE,
  getCompressionId,
  compressionTypeOf,
  compressBlock,
  COMPRESSION_NONE,
  FLAG_HAS_BLOCK_INDEX,
  FLAG_INCONSISTENT_CAPTURE,
  FLAG_VERIFIED,
  FLAG_INCREMENTAL,
  FLAG_RESUMED,
  FLAG_MULTI_VOLUME,
  HEADER_SIZE,
  clearImageInfoCache,
  PARTITION_TABLE_ENTRY_SIZE,
  BLOCK_INDEX_ENTRY_SIZE,
  crc32,
  scanPartialImage,
  ImageCipher,
  CIPHER_NONE,
  cipherFromMetadata,
  resolveVolumePath,
  resolveImageChain,
  baseImageHeaderValue
} from '../imaging/image-format';
import { CompressionPool, type CompressedBlock } from '../imaging/compression-pool';
import { ParityWriter } from '../imaging/parity';
import { checkLinuxRestoreTarget, releaseOwnMediaMounts } from '../imaging/linux-restore-guard';
import { validateRestoredFilesystem, FsValidation } from '../imaging/drill-validation';
import { computeChangedBlockIndices } from '../imaging/usn-tracking';
import { planNtfsGrow, MAX_METADATA_BYTES } from '../imaging/fs/ntfs-resize';
import { planXfsGrow } from '../imaging/fs/xfs-grow';
import { dirtyVolumeWarning } from '../imaging/fs/ntfs';
import {
  validateSnapshotHooks,
  runSnapshotHook,
  type SnapshotHooks
} from '../imaging/snapshot-hooks';
import {
  validateSnapshotAdapter,
  createSnapshotAdapterSession,
  snapshotAdapterDescription,
  type SnapshotAdapterConfig,
  type SnapshotAdapterSession,
  type SnapshotAdapterSessionFactory
} from '../imaging/snapshot-adapters';
import type { BackupConsistency } from '../backup/consistency';
import {
  databaseFootprintWarnings,
  isDatabaseScanMode,
  commonDatabaseProbeDirs,
  linuxProbeDirsForMount,
  scanDirectoryForDatabases,
  scanImageForDatabases,
  MAX_DATABASE_FOOTPRINTS,
  type DatabaseFootprintHit
} from '../backup/database-footprints';
import {
  readAllocationMap,
  allocationChanged,
  captureChangedMessage,
  type AllocationMap
} from '../imaging/capture-consistency';
import { writeRestoreMarker, clearRestoreMarker } from '../utils/restore-marker';
import { snapshotFailureMessage, adviseVssFailure, isTransientVssFailure, isVolumeNotSnapshotable, volumeNotSnapshotableMessage, noneSnapshotableMessage } from '../utils/vss-health';
import { planNtfsShrink, NtfsShrinkPlan } from '../imaging/fs/ntfs-shrink';
import { planFat32Shrink, Fat32ShrinkPlan } from '../imaging/fs/fat32-shrink';
import { planExtShrink, ExtShrinkPlan } from '../imaging/fs/ext-shrink';
import { planExtGrow } from '../imaging/fs/ext-grow';
import { isExtVolume } from '../imaging/fs/ext';
import { detectFatType } from '../imaging/fs/fat32';
import { readUsedBlockIndexes } from '../imaging/fs/used-blocks';
import { BlockPrefetcher, MAX_READ_LANES } from './read-prefetcher';
import {
  CaptureTiming,
  formatCaptureMainLoop,
  formatCaptureSettings,
  formatCaptureWriter
} from './capture-timing';
import { verifyImageAsync, verifyWorkerAvailable } from '../imaging/verify-runner';
import { mountImage, winfspAvailable, type MountConfig } from '../imaging/mount-manager';
import { PartitionReader, ChainPartitionReader } from '../imaging/image-browse';
import {
  compareDeltaBlock,
  isBlockFreeInBothNtfs,
  parseRestoreDeltaMode,
  shouldWriteBlock,
  type NtfsBitmapView
} from '../imaging/delta-restore';
import { parseBootSector, readNtfsBitmap } from '../imaging/fs/ntfs';
import {
  detectMacriumFormat,
  readMacriumImage,
  macriumRestoreRefusal,
  macriumPartitionSize,
  openMacriumPartitionReader,
  closeImageFds,
  MacriumImageInfo,
  MacriumPartitionInfo,
  MacriumAesVariant
} from '../imaging/mrimg';
import { adaptRestoredWindows, type HardwareAdaptResult } from '../imaging/hardware-adapt';
import {
  ImagingJob,
  ImagingPartition,
  JobProgress,
  JobResult,
  RestoreJob,
  RestoreJobProgress,
  RestoreJobResult,
  RestoreTarget,
  CloneJob,
  CloneJobPhase,
  CloneJobProgress,
  CloneJobResult,
  NativeImagingApi
} from '../imaging/imaging-job';

type AnyShrinkPlan = NtfsShrinkPlan | Fat32ShrinkPlan | ExtShrinkPlan;

function isExtShrinkPlan(plan: AnyShrinkPlan): plan is ExtShrinkPlan {
  return 'filesystem' in plan && plan.filesystem === 'ext';
}

interface SnapshotHandle {
  id: string;
  devicePath: string;
}

const SECTOR_SIZE = 512;

/**
 * How long to wait for another shadow copy to finish before giving up.
 * Total wait is 29 s across five attempts; a snapshot set normally releases
 * in well under a second, so this covers a transient collision without
 * making a genuinely stuck machine look like a hang.
 */
const SNAPSHOT_ATTEMPTS = 5;
const SNAPSHOT_RETRY_DELAYS_MS = [2_000, 4_000, 8_000, 15_000];

/**
 * Write a job result to both the result.json file (crash recovery) and the
 * named pipe (real-time). The pipe message includes the result payload so
 * the parent can settle immediately without reading the file.
 */
function emitResult(resultPath: string, result: Record<string, unknown> | JobResult | RestoreJobResult | CloneJobResult, pipeClient?: PipeClient): void {
  fs.writeFileSync(resultPath, JSON.stringify(result));
  pipeClient?.send({ type: 'result', ...result });
}

/**
 * Pack a set of block indexes into a bit-per-block map. A `Set<number>` for a
 * nearly-full 1 TiB archive holds ~1M boxed entries; the bitset holds 128 KiB.
 * That matters here because every partition's plan stays alive for the whole
 * capture loop instead of being rebuilt just before its partition.
 */
function blockBitset(indexes: Set<number>, totalBlocks: number): Uint8Array {
  const bits = new Uint8Array(Math.ceil(totalBlocks / 8));
  for (const index of indexes) {
    if (index >= 0 && index < totalBlocks) {
      bits[index >>> 3] |= 1 << (index & 7);
    }
  }
  return bits;
}

function hasBlock(bits: Uint8Array, index: number): boolean {
  return (bits[index >>> 3] & (1 << (index & 7))) !== 0;
}

/**
 * What the capture loop will read from one partition. Resolved up front so
 * `progress.totalBytes` can be a real figure before the first byte is written:
 * with used-blocks capture the job reads 110 GB from an 822 GB volume, and a
 * bar measured in partition geometry reaches 25% while three quarters of the
 * actual work is still ahead.
 */
interface PartitionPlan {
  device: string;
  baseOffset: bigint;
  /** Blocks whose clusters are allocated; null = capture every block. */
  usedBits: Uint8Array | null;
  /** Blocks the USN journal says changed; null = no narrowing. */
  changedBits: Uint8Array | null;
  /** Source bytes this partition will read, including a partial final block. */
  plannedBytes: number;
}

/**
 * Backs up a disk to a .opbs image. Runs in the elevated helper process.
 *
 * `nativeApi` is optional and injectable for testing.
 */
/** Placeholder raw input when only precomputed sizes/CRCs are needed. */
const EMPTY_RAW = Buffer.alloc(0);

export async function runBackupJob(
  jobPath: string,
  resultPath: string,
  progressPath: string,
  cancelPath: string,
  nativeApi?: NativeImagingApi,
  pipeClient?: import('../utils/pipe-ipc').PipeClient,
  platform: NodeJS.Platform = process.platform,
  adapterSessionFactory: SnapshotAdapterSessionFactory = createSnapshotAdapterSession
): Promise<void> {
  const start = Date.now();
  let job: ImagingJob;
  let native: NativeImagingApi;
  let hooks: SnapshotHooks | null = null;
  let adapterConfig: SnapshotAdapterConfig | null = null;
  try {
    job = readAndConsumeJob<ImagingJob>(jobPath);
    if (job.snapshotHooks !== undefined && job.snapshotAdapter !== undefined) {
      throw new Error('Use either snapshotHooks or snapshotAdapter in a backup job, not both.');
    }
    if (job.snapshotHooks !== undefined) {
      // Validate before any image file or snapshot work: a malformed hook must
      // not produce a capture with the app only half-quiesced.
      const hookValidation = validateSnapshotHooks(job.snapshotHooks);
      if (!hookValidation.ok) {
        throw new Error(`Invalid snapshotHooks: ${hookValidation.error}`);
      }
      hooks = hookValidation.hooks;
    }
    if (job.snapshotAdapter !== undefined) {
      const adapterValidation = validateSnapshotAdapter(job.snapshotAdapter);
      if (!adapterValidation.ok) {
        throw new Error(`Invalid snapshotAdapter: ${adapterValidation.error}`);
      }
      adapterConfig = adapterValidation.adapter;
    }
    if (job.databaseScan !== undefined && !isDatabaseScanMode(job.databaseScan)) {
      throw new Error('Invalid databaseScan: must be "off", "common" or "image"');
    }
    // A negative partition index cannot be written to the image: the block
    // index stores it in an unsigned field and only throws after the entire
    // capture has finished. Reject it before any I/O so a job built from a
    // stale disk listing (the v1.3.0 "Partition -1" bug) fails in seconds
    // with an actionable message instead of after hours of work.
    const invalid = job.partitions.find(
      (partition) => !Number.isInteger(partition.partitionIndex) || partition.partitionIndex < 0
    );
    if (invalid) {
      throw new Error(
        `Invalid partition index ${invalid.partitionIndex} for ${invalid.label}: ` +
          `backup partition indexes must be zero or greater. This job was created from a ` +
          `stale disk listing; reopen the backup wizard, re-select the partitions, and start again.`
      );
    }
    native = nativeApi ?? loadNative<NativeImagingApi>();
  } catch (error) {
    // Everything before the main body's own try/catch (below) used to be
    // unguarded: loading the native addon or the job file could throw and the
    // exception would escape runAsHelper, which exits without ever writing
    // job result.json. The parent then polls fruitlessly for 45 s and reports
    // a misleading "Elevation was not confirmed. The job did not start."
    // Write a real, specific failure result immediately instead.
    const message = errorMessage(error);
    logger.error(`Backup job failed during setup: ${message}`, { error });
    try {
      const errorResult = { ok: false, error: message, cancelled: false, warnings: [] };
      emitResult(resultPath, errorResult, pipeClient);
    } catch {
      /* best-effort: parent still gets the timeout as a last resort */
    }
    return;
  }

  // Opt-in CPU priority: worker threads inherit the process priority, so this
  // covers compression, checksums, hashing and encryption in one place.
  applyProcessPriority(job.priority);

  const warnings: string[] = [];
  const blockSize = job.blockSize > 0 ? job.blockSize : DEFAULT_BLOCK_SIZE;
  const compressionId = getCompressionId(job.compressionLevel, job.compressionType);
  const cipher: ImageCipher | null = job.encryption ? cipherFromMetadata(job.encryption) : null;
  const totalBytes = job.partitions.reduce((sum, p) => sum + p.size, 0);

  // Multithreaded compression pool. Only used when compression is enabled and
  // the job asks for more than one thread; otherwise the synchronous path runs.
  const usePool =
    compressionId !== COMPRESSION_NONE &&
    typeof job.compressionThreads === 'number' &&
    job.compressionThreads > 1;
  const pool = usePool
    ? new CompressionPool(job.compressionThreads!, job.compressionLevel, compressionTypeOf(compressionId))
    : null;

  let bytesWritten = 0;
  let blocksWritten = 0;
  let snapshotsCreated = 0;
  let verifiedBlocks = 0;
  let skippedBlocks = 0;
  // Set when the image is internally inconsistent: the evidence (the image and
  // its report) has to survive the failure, because the error tells the user
  // to inspect it and deleting it would leave that advice pointing at nothing.
  let keepForInspection = false;

  // For incrementals: map (partitionIndex, blockIndex) -> raw CRC so unchanged
  // blocks can be skipped. Delta-on-delta: union the CRCs of the *whole*
  // ancestor chain (full image + every intermediate delta), not just the
  // immediate parent, so a delta never rewrites a block a grandparent already
  // holds.
  const baseCrcs = new Map<string, number>();
  if (job.baseImagePath) {
    let chain: string[];
    try {
      chain = resolveImageChain(job.baseImagePath);
    } catch (error) {
      throw new Error(`Cannot resolve base chain for incremental backup: ${errorMessage(error)}`, { cause: error });
    }
    for (const image of chain) {
      const info = readImageInfo(image);
      for (const block of info.blocks) {
        baseCrcs.set(`${block.partitionIndex}:${block.blockIndex}`, block.rawCrc32);
      }
    }
  }

  const progress: JobProgress = {
    phase: 'snapshotting',
    percent: 0,
    bytesDone: 0,
    totalBytes,
    speed: 0,
    currentPartition: job.partitions[0]?.label ?? '',
    createdAt: Date.now(),
    resuming: false
  };

  let lastProgressWrite = Date.now();

  const writeProgress = (phase: JobProgress['phase']): void => {
    let percent = progress.totalBytes > 0 ? Math.min(99, (progress.bytesDone / progress.totalBytes) * 100) : 0;
    if (phase === 'writing-index') {
      percent = Math.max(percent, 99);
      progress.currentPartition = 'Writing image index…';
    }
    if (phase === 'verifying') {
      // Verification re-reads the whole image; show 99→100 so the bar keeps moving.
      percent =
        progress.verifyTotal && progress.verifyTotal > 0
          ? 99 + Math.min(1, (progress.verifyDone ?? 0) / progress.verifyTotal)
          : 99.5;
      progress.currentPartition = 'Verifying image…';
    }
    if (phase === 'completed') percent = 100;
    progress.phase = phase;
    progress.percent = percent;
    progress.createdAt = Date.now();
    lastProgressWrite = Date.now();
    // Send through pipe (primary) — real-time, no polling.
    pipeClient?.send({ type: 'progress', ...progress });
    // Also write to file (fallback for file-based IPC).
    try {
      fs.writeFileSync(progressPath, JSON.stringify(progress));
    } catch {
      /* progress reporting is best-effort */
    }
  };

  const isCancelled = (): boolean => fs.existsSync(cancelPath);

  // --- Local capture guards (docs/app-aware-backup.md) ----------------------
  // Phase A: one-shot snapshotHooks (pre/post commands).
  // Phase B: built-in snapshotAdapter (PostgreSQL / MySQL / SQLite session).
  // They are mutually exclusive, validated in setup, and share the same
  // engage/release lifecycle around the capture point. Outcomes are recorded
  // on the job result so callers can tell app-aware capture apart.
  const guardKind: 'hooks' | 'adapter' | null = hooks
    ? 'hooks'
    : adapterConfig
      ? 'adapter'
      : null;
  let guardEngaged = false;
  let guardReleaseAttempted = false;
  let guardPreOutcome: 'completed' | 'failed' | 'skipped' = 'skipped';
  let guardPostOutcome: 'completed' | 'failed' | 'skipped' = 'skipped';
  let adapterSession: SnapshotAdapterSession | null = null;

  const guardOutcomes = (): Pick<JobResult, 'snapshotHooks' | 'snapshotAdapter'> => {
    if (guardKind === 'hooks') {
      return { snapshotHooks: { pre: guardPreOutcome, post: guardPostOutcome } };
    }
    if (guardKind === 'adapter' && adapterConfig) {
      return {
        snapshotAdapter: {
          type: adapterConfig.type,
          pre: guardPreOutcome,
          post: guardPostOutcome
        }
      };
    }
    return {};
  };

  const engageCaptureGuard = async (): Promise<void> => {
    if (guardKind === 'hooks' && hooks) {
      progress.currentPartition = 'Running pre-snapshot hook';
      writeProgress('snapshotting');
      logger.info(
        `snapshotHooks: running pre hook "${hooks.pre.command}" ` +
          `(${hooks.pre.args.length} arg(s), timeout ${hooks.pre.timeoutMs} ms)`
      );
      try {
        await runSnapshotHook(hooks.pre, { phase: 'pre', imagePath: job.imagePath });
        guardPreOutcome = 'completed';
        guardEngaged = true;
        logger.info('snapshotHooks: pre hook completed');
      } catch (error) {
        guardPreOutcome = 'failed';
        throw new Error(
          `Pre-snapshot hook failed: ${errorMessage(error)}. The backup was stopped before taking a snapshot.`,
          { cause: error }
        );
      }
      return;
    }
    if (guardKind === 'adapter' && adapterConfig) {
      progress.currentPartition = 'Starting application snapshot adapter';
      writeProgress('snapshotting');
      logger.info(
        `snapshotAdapter: starting ${adapterConfig.type} adapter ` +
          `(${snapshotAdapterDescription(adapterConfig)}, timeout ${adapterConfig.timeoutMs} ms)`
      );
      try {
        adapterSession = adapterSessionFactory(adapterConfig);
        await adapterSession.start();
        guardPreOutcome = 'completed';
        guardEngaged = true;
        logger.info(`snapshotAdapter: ${adapterConfig.type} adapter started`);
      } catch (error) {
        adapterSession = null;
        guardPreOutcome = 'failed';
        throw new Error(
          `Application snapshot adapter failed to start: ${errorMessage(error)}. ` +
            `The backup was stopped before taking a snapshot.`,
          { cause: error }
        );
      }
    }
  };

  const releaseCaptureGuard = async (waitPhase: 'snapshotting' | 'reading'): Promise<void> => {
    if (!guardKind || !guardEngaged || guardReleaseAttempted) return;
    guardEngaged = false;
    guardReleaseAttempted = true;
    progress.currentPartition =
      guardKind === 'adapter' ? 'Releasing application snapshot adapter' : 'Running post-snapshot hook';
    writeProgress(waitPhase);
    if (guardKind === 'hooks' && hooks) {
      logger.info(
        `snapshotHooks: running post hook "${hooks.post.command}" ` +
          `(${hooks.post.args.length} arg(s), timeout ${hooks.post.timeoutMs} ms)`
      );
      try {
        await runSnapshotHook(hooks.post, { phase: 'post', imagePath: job.imagePath });
        guardPostOutcome = 'completed';
        logger.info('snapshotHooks: post hook completed');
      } catch (error) {
        guardPostOutcome = 'failed';
        const detail =
          `Post-snapshot hook failed: ${errorMessage(error)}. ` +
          `The application may still be quiesced - check it before another backup.`;
        if (hooks.onPostFailure === 'warn') {
          logger.error(`${detail} Continuing because snapshotHooks.onPostFailure is "warn".`);
          warnings.push(`${detail} (Backup continued because snapshotHooks.onPostFailure is "warn".)`);
          return;
        }
        throw new Error(detail, { cause: error });
      }
      return;
    }
    if (guardKind === 'adapter' && adapterConfig) {
      const session = adapterSession;
      adapterSession = null;
      logger.info(`snapshotAdapter: releasing ${adapterConfig.type} adapter`);
      try {
        if (session) await session.release();
        guardPostOutcome = 'completed';
        logger.info(`snapshotAdapter: ${adapterConfig.type} adapter released`);
      } catch (error) {
        guardPostOutcome = 'failed';
        const detail =
          `Application snapshot adapter release failed: ${errorMessage(error)}. ` +
          `The application may still be quiesced - check it before another backup.`;
        if (adapterConfig.onReleaseFailure === 'warn') {
          logger.error(`${detail} Continuing because snapshotAdapter.onReleaseFailure is "warn".`);
          warnings.push(`${detail} (Backup continued because snapshotAdapter.onReleaseFailure is "warn".)`);
          return;
        }
        throw new Error(detail, { cause: error });
      }
    }
  };

  // Error-path release: never mask the original backup error, but always try
  // to release the app if the guard was engaged. A release failure here is a
  // warning on an already-failing job.
  const releaseCaptureGuardAfterFailure = async (): Promise<void> => {
    if (!guardKind || !guardEngaged) return;
    guardEngaged = false;
    guardReleaseAttempted = true;
    if (guardKind === 'hooks' && hooks) {
      logger.warn(
        `snapshotHooks: backup failed after the pre hook; running post hook "${hooks.post.command}" ` +
          'to release the application'
      );
      try {
        await runSnapshotHook(hooks.post, { phase: 'post', imagePath: job.imagePath });
        guardPostOutcome = 'completed';
        logger.info('snapshotHooks: post hook completed after the backup failure');
      } catch (error) {
        guardPostOutcome = 'failed';
        const detail =
          `Post-snapshot hook failed while releasing the application after a backup error: ${errorMessage(error)}. ` +
          `The application may still be quiesced - check it.`;
        logger.error(detail);
        warnings.push(detail);
      }
      return;
    }
    if (guardKind === 'adapter' && adapterConfig) {
      const session = adapterSession;
      adapterSession = null;
      logger.warn(
        `snapshotAdapter: backup failed after the adapter started; releasing ${adapterConfig.type} ` +
          'to release the application'
      );
      try {
        if (session) await session.release();
        guardPostOutcome = 'completed';
        logger.info(
          `snapshotAdapter: ${adapterConfig.type} adapter released after the backup failure`
        );
      } catch (error) {
        guardPostOutcome = 'failed';
        const detail =
          `Application snapshot adapter release failed while releasing the application after a backup error: ` +
          `${errorMessage(error)}. The application may still be quiesced - check it.`;
        logger.error(detail);
        warnings.push(detail);
      }
    }
  };

  const snapshotCache = new Map<string, SnapshotHandle>();

  // Phase C1 provenance: classify how this capture was coordinated. Reporting
  // only - it does not affect status, warnings, or policy enforcement.
  const computeBackupConsistency = (): BackupConsistency => {
    let snapshottedPartitions = 0;
    for (const p of job.partitions) {
      if (p.readSource === 'volume' && p.volumeDevicePath && snapshotCache.has(p.volumeDevicePath)) {
        snapshottedPartitions++;
      }
    }
    const livePartitions = job.partitions.length - snapshottedPartitions;
    if (guardKind === 'adapter' && adapterConfig && guardPreOutcome === 'completed') {
      return {
        mode: 'snapshot-adapter',
        adapter: adapterConfig.type,
        snapshottedPartitions,
        livePartitions
      };
    }
    if (guardKind === 'hooks' && guardPreOutcome === 'completed') {
      return { mode: 'local-hooks', snapshottedPartitions, livePartitions };
    }
    if (snapshottedPartitions > 0 && livePartitions === 0) {
      return {
        mode: job.vssConsistency === 'crash' ? 'vss-crash' : 'vss-writers',
        snapshottedPartitions,
        livePartitions
      };
    }
    if (snapshottedPartitions > 0 && livePartitions > 0) {
      return { mode: 'mixed', snapshottedPartitions, livePartitions };
    }
    return { mode: 'live-crash', snapshottedPartitions: 0, livePartitions };
  };

  // Phase C2: database footprint detection. Skipped when a hook/adapter guard
  // was engaged (the app was already quiesced) or databaseScan is 'off'.
  const captureGuardHandledDatabases = (): boolean =>
    (guardKind === 'hooks' || guardKind === 'adapter') && guardPreOutcome === 'completed';

  const partitionSourceLabel = (p: ImagingPartition): string => {
    if (p.driveLetter) return `${p.driveLetter}:`;
    if (p.mountPoint) return p.mountPoint;
    return p.label || `partition ${p.partitionIndex}`;
  };

  const databaseScanRoots = (): Array<{
    root: string;
    source: string;
    probeDirs: string[];
  }> => {
    const roots: Array<{ root: string; source: string; probeDirs: string[] }> = [];
    const seen = new Set<string>();
    const windowsProbeDirs = commonDatabaseProbeDirs('win32');
    for (const p of job.partitions) {
      let root = '';
      let probeDirs: string[];
      if (platform === 'win32') {
        const snap = p.volumeDevicePath ? snapshotCache.get(p.volumeDevicePath) : undefined;
        if (snap?.devicePath) root = snap.devicePath;
        else if (p.driveLetter) root = `${p.driveLetter}:\\`;
        probeDirs = windowsProbeDirs;
      } else {
        if (!p.mountPoint) continue;
        root = p.mountPoint;
        // Linux probes are absolute paths on a running system: map them to
        // paths inside this partition's mountpoint (/home, /var, /, ...).
        probeDirs = linuxProbeDirsForMount(root);
      }
      if (!root) continue;
      const key = platform === 'win32' ? root.toLowerCase() : root;
      if (seen.has(key)) continue;
      seen.add(key);
      roots.push({ root, source: partitionSourceLabel(p), probeDirs });
    }
    return roots;
  };

  const detectDatabaseFootprints = (): {
    footprints: DatabaseFootprintHit[];
    warnings: string[];
  } => {
    const mode = job.databaseScan ?? 'common';
    if (mode === 'off' || captureGuardHandledDatabases()) {
      return { footprints: [], warnings: [] };
    }
    const footprints: DatabaseFootprintHit[] = [];
    const notes: string[] = [];
    const seen = new Set<string>();
    const addFootprint = (hit: DatabaseFootprintHit): void => {
      if (footprints.length >= MAX_DATABASE_FOOTPRINTS) return;
      const key = `${hit.kind}\0${hit.source}\0${hit.evidence}`;
      if (seen.has(key)) return;
      seen.add(key);
      footprints.push(hit);
    };
    for (const { root, source, probeDirs } of databaseScanRoots()) {
      if (footprints.length >= MAX_DATABASE_FOOTPRINTS) break;
      try {
        const scan = scanDirectoryForDatabases(root, { probeDirs });
        if (scan.truncated) {
          logger.info(
            `Database footprint probe hit its search budget on ${source}; results may be partial.`
          );
        }
        for (const found of scan.footprints) addFootprint({ ...found, source });
      } catch (error) {
        logger.warn(`Database footprint probe failed for ${source}: ${errorMessage(error)}`);
      }
    }
    if (mode === 'image' && footprints.length < MAX_DATABASE_FOOTPRINTS) {
      try {
        const scan = scanImageForDatabases(job.imagePath, { encryptionKey: cipher?.key });
        if (scan.note) notes.push(`Database image scan skipped: ${scan.note}.`);
        if (scan.truncated) {
          notes.push(
            'Database image scan stopped at its footprint cap; additional locations may not have been checked.'
          );
        }
        const labels = new Map(
          job.partitions.map((p) => [p.partitionIndex, partitionSourceLabel(p)])
        );
        for (const found of scan.footprints) {
          addFootprint({
            kind: found.kind,
            evidence: found.evidence,
            source: labels.get(found.partitionIndex) ?? `partition ${found.partitionIndex}`
          });
        }
      } catch (error) {
        notes.push(`Database image scan failed: ${errorMessage(error)}.`);
      }
    }
    const warnings = [...databaseFootprintWarnings(footprints), ...notes];
    if (footprints.length > 0) {
      logger.warn(
        `Database footprints detected without a quiesce guard: ${footprints.length} finding(s)`
      );
    }
    return { footprints, warnings };
  };

  const createSnapshots = async (job2: ImagingJob): Promise<void> => {
    // Collect the volumes first, then snapshot them as ONE set. Per-volume
    // sets meant a multi-partition backup captured each partition at a
    // different moment — the image then has no single point in time, which is
    // a real inconsistency for data spanning volumes and a lie about the
    // image for everything else. (Field report 2026-11-04.)
    const volumes = new Map<string, string>();
    for (const p of job2.partitions) {
      // Unlocked-volume recovery captures deliberately have no snapshot. They
      // must never be added to a VSS set (WinPE has no writers/provider for
      // this), and a snapshot failure elsewhere must not rewrite them.
      if (p.readSource === 'volume' && p.volumeDevicePath && !p.skipSnapshot && !volumes.has(p.volumeDevicePath)) {
        volumes.set(p.volumeDevicePath, p.label);
      }
    }
    if (platform !== 'win32') {
      // No VSS outside Windows. Capture live only when that has been accepted
      // explicitly - the image then has no single point in time and the header
      // says so. Unlocked BitLocker volume reads (`skipSnapshot`) already name
      // their own volume device and must never be redirected to raw physical
      // reads (that would capture ciphertext).
      const livePartitions = job2.partitions.filter((p) => !p.skipSnapshot);
      if (livePartitions.length === 0) return;
      if (!job2.allowInconsistentCapture) {
        throw new Error(
          'Snapshots are not available on this platform. Enable live capture ' +
            '(allow inconsistent capture) to back up without a point in time, or run on Windows.'
        );
      }
      for (const p of livePartitions) {
        if (p.readSource === 'volume' && p.volumeDevicePath) {
          p.readSource = 'physical';
          p.volumeDevicePath = undefined;
        }
      }
      warnings.push(
        'No snapshot provider on this platform: partitions were captured live, without a single point in time.'
      );
      logger.warn('No snapshot provider on this platform - capturing live (image is marked inconsistent).');
      return;
    }
    if (volumes.size === 0) return;

    const snapshotStartedAt = performance.now();
    const vssConsistency = job2.vssConsistency ?? 'application';
    const applicationConsistent = vssConsistency !== 'crash';
    const snapshotOptions = { applicationConsistent };
    const consistencyLabel = applicationConsistent ? 'application-consistent' : 'crash-consistent';

    progress.currentPartition = 'snapshotting';
    writeProgress('snapshotting');

    const paths = [...volumes.keys()];
    let snapshots: Array<{ id: string; devicePath: string }> | null = null;
    let lastError: unknown = null;
    let notSnapshotable = false;
    const notSnapshotableLabels: string[] = [];

    // A shadow copy is read-only from the user's side, so a second attempt is
    // free when it works. Retrying the transient codes (snapshot already in
    // progress, the two freeze timeouts) turns a lot of "the backup failed"
    // into "it worked on the second try". Anything else is a decision rather
    // than a wait and is not retried.
    //
    // The 2026-11-05 field report showed two seconds is not enough to call a
    // machine broken: a set left by the *previous* attempt was still in
    // progress 66 seconds later. Wait about half a minute in total, and make
    // the wait visible instead of sitting silently on "snapshotting".
    let attemptsMade = 0;
    let waitedMs = 0;
    for (let attempt = 0; attempt < SNAPSHOT_ATTEMPTS && !snapshots; attempt++) {
      if (attempt > 0) {
        const delayMs =
          SNAPSHOT_RETRY_DELAYS_MS[attempt - 1] ??
          SNAPSHOT_RETRY_DELAYS_MS[SNAPSHOT_RETRY_DELAYS_MS.length - 1];
        waitedMs += delayMs;
        progress.currentPartition = 'Waiting for another snapshot to finish…';
        writeProgress('snapshotting');
        logger.info(
          `Another shadow copy is in progress; waiting ${delayMs}ms before attempt ` +
            `${attempt + 1} of ${SNAPSHOT_ATTEMPTS}`
        );
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        progress.currentPartition = 'snapshotting';
      }
      attemptsMade = attempt + 1;
      try {
        if (typeof native.createSnapshotSet === 'function') {
          const t0 = performance.now();
          snapshots = native.createSnapshotSet(paths, snapshotOptions);
          logger.info(
            `VSS snapshot set (${consistencyLabel}) ` +
              `in ${Math.round(performance.now() - t0)}ms for ${paths.length} volume(s)`
          );
        } else {
          // Older native build, or a test double. Per-volume snapshots do NOT
          // share one point in time, so say so rather than implying they do.
          snapshots = paths.map((p) => native.createSnapshot(p, snapshotOptions));
          if (paths.length > 1) {
            warnings.push(
              `${paths.length} volumes were snapshotted separately rather than as one set, so this ` +
                `backup has no single point in time across them. Rebuilding the native helper ` +
                `restores consistent multi-volume captures.`
            );
          }
        }
      } catch (error) {
        lastError = error;
        // A volume that cannot be snapshotted at all (FAT32, exFAT) makes the
        // whole set fail. Refusing the entire backup because one small boot
        // partition exists is the wrong answer - snapshot what can be, and be
        // explicit about what could not. (Field report 2026-11-04: a
        // dual-partition USB's FAT32 boot volume killed the whole backup, and
        // the message told the user their VSS was broken.)
        if (isVolumeNotSnapshotable(errorMessage(error))) {
          notSnapshotable = true;
          snapshots = [];
          let frozen = 0;
          for (const volumePath of paths) {
            try {
              const snap = native.createSnapshot(volumePath, snapshotOptions);
              snapshots.push(snap);
              if (snap.devicePath) frozen++;
            } catch (volumeError) {
              const label = volumes.get(volumePath) ?? volumePath;
              notSnapshotableLabels.push(label);
              warnings.push(volumeNotSnapshotableMessage(label, errorMessage(volumeError)));
              snapshots.push({ id: '', devicePath: '' }); // placeholder: keep the order
            }
          }
          if (frozen === 0) {
            snapshots = null; // nothing could be frozen at all
            // Permanent: a filesystem type does not change between retries.
            break;
          }
        } else if (!isTransientVssFailure(errorMessage(error))) {
          break;
        }
      }
    }

    if (snapshots) {
      // A probe read, ADVISORY ONLY. Treating a probe failure as fatal would
      // discard good snapshots: a shadow copy device can report "the device
      // is not ready" for a moment after creation even though the capture
      // reads from it fine. Observed directly on 2026-11-04 - createSnapshotSet
      // succeeded and the very next 512-byte read returned error 21. A
      // genuinely unusable snapshot is caught by the capture itself, which
      // aborts on a read failure instead of writing a truncated image.
      // Gated behind OPBS_VSS_PROBE=1 to avoid extra I/O in normal runs.
      if (process.env.OPBS_VSS_PROBE === '1') {
        for (const snap of snapshots) {
          if (!snap.devicePath) continue; // not frozen (FAT32/exFAT) - nothing to probe
          try {
            const probe = native.readBlocks(snap.devicePath, 0n, 512n);
            if (!probe || probe.length === 0) {
              logger.warn(`Snapshot ${snap.id} returned no data on probe; continuing anyway`);
            }
          } catch (error) {
            logger.warn(
              `Probe read on snapshot ${snap.id} failed (${errorMessage(error)}); continuing - ` +
                `the capture itself aborts if the snapshot is genuinely unusable`
            );
          }
        }
      }
      // Entries with an empty devicePath could not be frozen (a FAT32 or exFAT
      // volume, typically). Those partitions fall back to a live capture with
      // the warning above already recorded; everything else is frozen.
      let frozen = 0;
      snapshots.forEach((snap, i) => {
        if (!snap.devicePath) return;
        snapshotCache.set(paths[i], snap);
        frozen++;
        // Self-evidencing: the log must show, per volume, that a snapshot
        // was actually taken. Its absence is the answer to "was this backup
        // consistent?" (field report 2026-11-03).
        const label = volumes.get(paths[i]) ?? paths[i];
        logger.info(`${label}: VSS snapshot ${snap.id} -> ${snap.devicePath}`);
      });
      snapshotsCreated += frozen;
      logger.info(
        `Timing: createSnapshots ${((performance.now() - snapshotStartedAt) / 1000).toFixed(1)}s ` +
          `(consistency=${consistencyLabel}, volumes=${paths.length}, snapshots=${frozen}, attempts=${attemptsMade})`
      );
      return;
    }

    const detail = errorMessage(lastError);
    if (!job2.allowInconsistentCapture) {
      // Never say "VSS is broken" when the truth is "these volumes cannot be
      // snapshotted": one is a machine fault, the other is a filesystem type.
      if (notSnapshotable && notSnapshotableLabels.length === paths.length) {
        throw new Error(noneSnapshotableMessage(notSnapshotableLabels, detail), {
          cause: lastError,
        });
      }
      // The refusal distinguishes "VSS is broken on this machine" from
      // "this volume cannot be snapshotted" and from "another snapshot is
      // running" - they need different fixes, and conflating them is part of
      // why the 2026-11-03 report took three days to understand.
      const label = [...volumes.values()].join(', ');
      throw new Error(snapshotFailureMessage(label, detail, attemptsMade, waitedMs), {
        cause: lastError,
      });
    }
    for (const p of job2.partitions) {
      // A no-VSS unlocked-volume capture stays on its volume device even when
      // another partition's snapshot failed. Falling back to the raw disk here
      // would silently turn decrypted plaintext back into BitLocker ciphertext.
      if (p.skipSnapshot) continue;
      if (volumes.has(p.volumeDevicePath ?? '')) {
        warnings.push(
          `${p.label}: no VSS snapshot (${detail}); capturing WITHOUT a consistent point in time. ` +
            `This image may be internally inconsistent and may restore as a filesystem that looks ` +
            `corrupt. ${adviseVssFailure(detail)}`
        );
        p.readSource = 'physical';
        p.volumeDevicePath = undefined;
      }
    }
    logger.info(
      `Timing: createSnapshots ${((performance.now() - snapshotStartedAt) / 1000).toFixed(1)}s ` +
        `(consistency=${consistencyLabel}, volumes=${paths.length}, snapshots=0, attempts=${attemptsMade}, fallback=physical)`
    );
  };

  const deleteSnapshots = (): void => {
    for (const snap of snapshotCache.values()) {
      try {
        native.deleteSnapshot(snap.id);
      } catch {
        warnings.push(`Failed to delete snapshot ${snap.id}`);
      }
    }
    snapshotCache.clear();
  };

  const resumeCheckpoint = job.resumeCheckpoint;
  let isResume = !!resumeCheckpoint;

  // Multi-volume support: if maxVolumeSize > 0, split the image into multiple
  // files at the volume boundary. Each volume has its own header and partition
  // table; block offsets are volume-relative and the block index includes the
  // volume index. `isMultiVolume` may start false (single-file) and flip true
  // mid-run when the destination returns ENOSPC (file-size or disk limit).
  const maxVolumeSize = job.maxVolumeSize ?? 0;
  let isMultiVolume = maxVolumeSize > 0;
  let currentVolume = 0;
  let currentFd = -1;
  const volumePaths: string[] = [];

  function volumePath(vol: number): string {
    if (vol === 0) return job.imagePath;
    return `${job.imagePath}.${String(vol).padStart(3, '0')}`;
  }

  function openVolume(vol: number): number {
    const p = volumePath(vol);
    volumePaths[vol] = p;
    return fs.openSync(p, isResume && vol === 0 ? 'r+' : 'w+');
  }

  const fd = isMultiVolume ? openVolume(0) : fs.openSync(job.imagePath, isResume ? 'r+' : 'w+');
  volumePaths[0] = job.imagePath;
  currentFd = fd;
  // Set by the capture loop so the failure path can stop the async writer
  // before the file descriptor is closed.
  let stopWriter: (() => void) | undefined;
  // Writes the parity sidecar from the frames as they are stored, so the
  // parent does not have to re-read the whole image afterwards.
  let parityWriter: ParityWriter | null = null;
  let paritySkipped: 'size-limit' | 'error' | undefined;

  try {
    // Resume support: when a partial image exists at the destination, keep the
    // frames already written for completed partitions, skip those partitions in
    // the capture loop and continue appending from the resume cursor.
    let blocks: BlockRecord[] = [];
    const partitionEntries: PartitionEntryMeta[] = [];
    let cursor = 0;

    const header: ImageHeader = {
      version: IMAGE_VERSION,
      timestamp: Date.now(),
      totalBytes,
      blockSize,
      compressionId,
      partitionCount: job.partitions.length,
      flags:
        FLAG_HAS_BLOCK_INDEX |
        (job.baseImagePath ? FLAG_INCREMENTAL : 0) |
        (isMultiVolume ? FLAG_MULTI_VOLUME : 0) |
        // Live capture was permitted, so consistency cannot be proved. This
        // is deliberately conservative: it also marks an image where every
        // partition did get a snapshot, because a false "this may be
        // inconsistent" is much cheaper than a missing one. The person who
        // restores this image is usually not the person who made it.
        // Unlocked-volume recovery reads have no point in time by design. Mark
        // the image so a restore years from now still says so, even when the
        // run itself reported success.
        (job.allowInconsistentCapture || job.readUnlockedVolumeNoVss ||
         job.partitions.some((p) => p.skipSnapshot)
          ? FLAG_INCONSISTENT_CAPTURE
          : 0),
      blockIndexOffset: 0,
      cipherId: cipher ? cipher.cipherId : CIPHER_NONE,
      kdfIterations: cipher ? cipher.kdfIterations : 0,
      salt: cipher ? cipher.salt : Buffer.alloc(0),
      baseImagePath: baseImageHeaderValue(job.imagePath, job.baseImagePath ?? ''),
      sourceDiskModel: job.sourceDisk?.model ?? '',
      sourceDiskSerial: job.sourceDisk?.serial ?? '',
      maxVolumeSize: isMultiVolume ? maxVolumeSize : undefined
    };

    if (isResume && resumeCheckpoint) {
      // Validate the partial file and recover the frames we keep.
      const scan = scanPartialImage(job.imagePath, job.partitions, blockSize);
      if (!scan.complete) {
        const keepFrom = Math.min(resumeCheckpoint.completedPartitions, job.partitions.length);
        // Real (disk) partition indices that are fully written; the scanned
        // frames carry the real index so they are matched regardless of the
        // selected-subset ordering in `job.partitions`.
        const keptIndexes = new Set<number>();
        for (let i = 0; i < keepFrom; i++) {
          keptIndexes.add(job.partitions[i].partitionIndex);
        }
        blocks = scan.blocks.filter((b) => keptIndexes.has(b.partitionIndex));
        for (let i = 0; i < keepFrom; i++) {
          const part = job.partitions[i];
          partitionEntries.push({
            partitionIndex: part.partitionIndex,
            size: part.size,
            offsetOnDisk: part.offset,
            firstBlockFileOffset: scan.partitionStartOffsets[i] ?? 0,
            blockCount: blocks.filter((b) => b.partitionIndex === part.partitionIndex).length,
            ...(part.gptDiskGuid && part.gptPartitionGuid
              ? { gptDiskGuid: part.gptDiskGuid, gptPartitionGuid: part.gptPartitionGuid }
              : {}),
            ...(part.mbrDiskSignature ? { mbrDiskSignature: part.mbrDiskSignature } : {})
          });
        }
        cursor = resumeCheckpoint.cursor;
        bytesWritten = resumeCheckpoint.bytesWritten;
        blocksWritten = resumeCheckpoint.blocksWritten;
        skippedBlocks = resumeCheckpoint.skippedBlocks;
        progress.bytesDone = resumeCheckpoint.bytesWritten;
      } else {
        // The file turned out to be a complete image; fall back to a fresh run.
        isResume = false;
        job.resumeCheckpoint = undefined;
      }
    }

    progress.resuming = isResume;

    if (!isResume) {
      const placeholderHeader = encodeHeader(header);
      fs.writeSync(fd, placeholderHeader, 0, HEADER_SIZE, 0);

      // Reserve space for the partition table.
      const tableSize = job.partitions.length * PARTITION_TABLE_ENTRY_SIZE;
      const zeroTable = Buffer.alloc(tableSize);
      fs.writeSync(fd, zeroTable, 0, tableSize, HEADER_SIZE);
    }

    const dataOffset = HEADER_SIZE + job.partitions.length * PARTITION_TABLE_ENTRY_SIZE;
    if (!isResume) {
      cursor = dataOffset;
    }

    // Build the parity sidecar from the frames as they are stored: the parent
    // used to re-read the whole image afterwards (5.8 min on a 195 GB backup).
    // A resumed run keeps frames from the earlier one, so it cannot be built
    // incrementally there - the parent rebuilds it in that case. FAT32 splits
    // the image into volumes and caps a file at 4 GB: the sidecar is still
    // built, but stops with a notice before it would cross that limit.
    if (!isResume) {
      try {
        // The sidecar is a separate file, so only its own destination's
        // per-file limit matters (FAT32 4 GB); a small maxVolumeSize chosen
        // for splitting NTFS images must not cap it.
        parityWriter = new ParityWriter(job.imagePath, blockSize, {
          maxBytes: getMaxFileSizeForFs(detectFilesystemType(job.imagePath)) || undefined
        });
      } catch (error) {
        const detail = errorMessage(error);
        logger.warn(`Could not start the parity sidecar: ${detail}`);
        warnings.push(`Parity recovery data was not built: ${detail}. The backup itself is complete.`);
        paritySkipped = 'error';
        parityWriter = null;
      }
    }
    logger.info(
      formatCaptureSettings({
        compression: compressionTypeOf(compressionId),
        level: job.compressionLevel,
        threads: pool ? pool.threads : 1,
        readLanes: Math.max(1, Math.min(MAX_READ_LANES, Math.floor(job.readLanes ?? 1))),
        blockSize,
        parity: parityWriter !== null
      })
    );

    // Multi-volume: open the next volume when the current one exceeds maxVolumeSize.
    function openNextVolume(): void {
      if (currentFd >= 0) fs.closeSync(currentFd);
      currentVolume++;
      currentFd = openVolume(currentVolume);
      // Write header + partition table at the start of each new volume.
      const placeholderHeader = encodeHeader({ ...header, maxVolumeSize });
      fs.writeSync(currentFd, placeholderHeader, 0, HEADER_SIZE, 0);
      const tableSize = job.partitions.length * PARTITION_TABLE_ENTRY_SIZE;
      fs.writeSync(currentFd, Buffer.alloc(tableSize), 0, tableSize, HEADER_SIZE);
      cursor = dataOffset;
    }

    // No-VSS unlocked-volume captures move while we read them. A USN cursor
    // from such a run would not describe the blocks in the image, so neither
    // query nor record one for those partitions — even if an older job file
    // still carries a stale `useUsnJournal`/`perPartitionUsn` request.
    const noVssPartitions = new Set(job.partitions.filter((p) => p.skipSnapshot).map((p) => p.partitionIndex));
    const noVssVolumes = new Set(
      job.partitions.filter((p) => p.skipSnapshot && p.volumeDevicePath).map((p) => p.volumeDevicePath!)
    );

    // Capture each tracked volume's USN cursor BEFORE the snapshot freezes.
    // The image reflects the snapshot moment: a cursor queried after capture +
    // verify would exclude changes that are neither in this image nor in the
    // next delta (stale blocks in the chain until those files change again).
    let usnCursors: Map<string, string> | undefined;
    if (job.useUsnJournal && native.getUsnJournalInfo) {
      usnCursors = new Map();
      const trackedEntries = job.perPartitionUsn
        ? Object.entries(job.perPartitionUsn).filter(
            ([pi, entry]) => !noVssPartitions.has(Number(pi)) && !noVssVolumes.has(entry.volume)
          )
        : [];
      const volumes = job.perPartitionUsn
        ? [...new Set(trackedEntries.map(([, entry]) => entry.volume))]
        : job.usnVolume && !noVssVolumes.has(job.usnVolume)
          ? [job.usnVolume]
          : [];
      for (const volume of volumes) {
        try {
          usnCursors.set(volume, native.getUsnJournalInfo(volume).nextUsn.toString());
        } catch {
          // Cursor unreadable here — no sidecar entry for this volume (its
          // next incremental simply full-scans).
        }
      }
    }

    // Local capture guard (Phase A snapshotHooks or Phase B snapshotAdapter):
    // freezes/drains non-VSS-aware apps just before the snapshot provider
    // freezes the volume(s) or a live capture starts.
    await engageCaptureGuard();

    try {
      await createSnapshots(job);
    } catch (error) {
      deleteSnapshots();
      throw new Error(`Failed to create VSS snapshot: ${errorMessage(error)}`, { cause: error });
    }

    if (snapshotCache.size > 0) {
      // A shadow copy is frozen now: release the application before the long
      // capture reads the shadow copies (not after the whole backup).
      await releaseCaptureGuard('snapshotting');
    }

    const unlockedNoVss = job.partitions.filter((p) => p.skipSnapshot);
    if (unlockedNoVss.length > 0) {
      warnings.push(
        `${unlockedNoVss.map((p) => p.label).join(', ')}: captured from unlocked volume devices ` +
          `without VSS. The decrypted volume was read live, so this image has no guaranteed single ` +
          `point in time and may be internally inconsistent. Prefer a VSS-based backup when one is available.`
      );
    }

    // Consistency probes: read each partition's allocation map before the
    // capture and again after. A shadow copy freezes the volume, so the two
    // are identical by construction; a live read moves under us and the map
    // proves it. This is the check that would have caught the images from the
    // 2026-11-03 field report — every block verified, and the filesystem they
    // formed was corrupt because the bitmap and the file records came from
    // different moments.
    const consistencyProbes = new Map<
      number,
      { device: string; baseOffset: bigint; size: number; label: string; before: AllocationMap | null }
    >();
    for (const p of job.partitions) {
      const snap = p.volumeDevicePath ? snapshotCache.get(p.volumeDevicePath) : undefined;
      // Only worth probing when we are reading a live volume. A shadow copy is
      // frozen: its map cannot change, so the check would cost I/O to prove
      // nothing. The live read is exactly where the risk is.
      // A no-VSS unlocked-volume capture is expected to move under us; the
      // warning above already says so. A probe here would either fail outright
      // or give a false all-clear for a different moment.
      if (snap || p.skipSnapshot) continue;
      const device =
        p.readSource === 'volume' && p.volumeDevicePath
          ? p.volumeDevicePath
          : p.diskDevicePath || native.getPhysicalDrivePath(p.diskIndex);
      const baseOffset = p.readSource === 'volume' ? 0n : BigInt(p.offset);
      const reader = {
        size: p.size,
        read: (o: number, l: number) => Buffer.from(native.readBlocks(device, baseOffset + BigInt(o), BigInt(l)))
      };
      let before: AllocationMap | null = null;
      try {
        before = readAllocationMap(reader);
      } catch {
        before = null;
      }
      consistencyProbes.set(p.partitionIndex, { device, baseOffset, size: p.size, label: p.label, before });
    }

    // BitLocker recovery-key custody (encrypted backups only). Runs now while
    // every source volume is unlocked and the image key is in memory; failures
    // are warnings, never fatal. Plaintext backups skip this silently — the
    // wizard advises enabling encryption before the run.
    if (job.encryption?.keyHex) {
      collectAndWriteSidecar(
        {
          imagePath: job.imagePath,
          encryptionKeyHex: job.encryption.keyHex,
          partitions: job.partitions.map((p) => ({
            label: p.label,
            offset: p.offset,
            size: p.size,
            driveLetter: p.driveLetter
          }))
        },
        warnings
      );
    }

    // Capture planning pre-pass. Progress is measured in the bytes this run
    // will actually read, not partition geometry: a used-blocks backup of
    // 110 GB inside an 822 GB volume must report 110 GB as its total, or the
    // bar reaches 25% before a quarter of the reading is done and the MB/s
    // figure counts skipped free space as throughput. Resolving the plan up
    // front also means `progress.totalBytes` is correct before the first byte,
    // and the loop below makes one bitset test per block instead of rebuilding
    // allocation-map/USN state mid-run.
    const completedPartitions =
      isResume && resumeCheckpoint
        ? Math.min(resumeCheckpoint.completedPartitions, job.partitions.length)
        : 0;
    const plans: Array<PartitionPlan | null> = new Array(job.partitions.length).fill(null);
    // Partitions kept from an interrupted run were already read and will not be
    // read again, so their checkpointed bytes are both done and part of the
    // total: resuming continues the bar instead of restarting it.
    const resumedBytes =
      completedPartitions > 0 && resumeCheckpoint ? resumeCheckpoint.bytesWritten : 0;
    let plannedTotalBytes = resumedBytes;

    for (let pi = completedPartitions; pi < job.partitions.length; pi++) {
      const part = job.partitions[pi];

      let device: string;
      let baseOffset: bigint;
      if (part.readSource === 'volume' && part.volumeDevicePath) {
        const snap = snapshotCache.get(part.volumeDevicePath);
        device = snap ? snap.devicePath : part.volumeDevicePath;
        baseOffset = 0n;
      } else {
        device = part.diskDevicePath || native.getPhysicalDrivePath(part.diskIndex);
        baseOffset = BigInt(part.offset);
      }

      // USN-based changed-block tracking: when enabled and we have a volume + a
      // prior journal USN, only read the blocks touched by changed files. If the
      // journal cannot be used, `changedBlocks` is null and the full scan runs.
      let changedBlocks: Set<number> | null = null;
      // Incremental-only: a full backup must read every block regardless of
      // what the journal says. And only the partition's OWN volume cursor may
      // be queried against its MFT — a cursor from another volume (legacy
      // single-volume sidecar, repartition) maps file references to the wrong
      // MFT and silently skips genuinely changed blocks.
      if (
        job.useUsnJournal &&
        job.baseImagePath &&
        part.readSource === 'volume' &&
        part.volumeDevicePath &&
        !part.skipSnapshot
      ) {
        const usnEntry = job.perPartitionUsn?.[part.partitionIndex];
        const volumePath = usnEntry?.volume ?? job.usnVolume;
        const lastUsn = usnEntry?.lastUsn ?? job.usnLastUsn;
        const ownVolume = usnEntry ? usnEntry.volume === part.volumeDevicePath : volumePath === part.volumeDevicePath;
        if (volumePath && lastUsn !== undefined && ownVolume) {
          changedBlocks = computeChangedBlockIndices({
            native,
            volumePath,
            device,
            baseOffset,
            partitionSize: part.size,
            blockSize,
            lastUsn
          });
          // Tunable give-up: when the journal flags most of the partition as
          // changed, the MFT walk bought nothing — full scan instead. `0`
          // disables USN except for a perfectly clean volume; unset/`1`
          // never gives up.
          if (changedBlocks && job.usnFullScanThreshold !== undefined) {
            const totalBlocks = Math.ceil(part.size / blockSize);
            if (changedBlocks.size > job.usnFullScanThreshold * totalBlocks) {
              logger.info(
                `${part.label}: USN reported ${changedBlocks.size}/${totalBlocks} changed blocks ` +
                  `(threshold ${job.usnFullScanThreshold}) — full scan`
              );
              changedBlocks = null;
            }
          }
        }
      }

      // Used-blocks-only capture: drop blocks that hold no allocated cluster per
      // the NTFS $Bitmap. Read via the same snapshot/device the block reads use
      // so the bit map and the captured bytes are consistent.
      let usedBlocks: Set<number> | null = null;
      if (job.usedBlocksOnly) {
        const readerFor = (dev: string, off: bigint) => ({
          size: part.size,
          read: (offset: number, length: number) =>
            Buffer.from(native.readBlocks(dev, off + BigInt(offset), BigInt(length)))
        });
        logger.info(`${part.label}: used-blocks scan starting (readSource=${part.readSource}, device=${device}, baseOffset=${baseOffset}, size=${part.size})`);
        usedBlocks = readUsedBlockIndexes(readerFor(device, baseOffset), part.size, blockSize);
        // If the snapshot device didn't yield a readable allocation map, retry
        // against the physical drive. Some filesystems (exFAT/FAT32) have no
        // VSS snapshot, and the snapshot device can read back as zeroes.
        // Never fall back to the raw physical disk for a no-VSS unlocked
        // BitLocker volume: it would capture ciphertext. If the allocation map
        // cannot be read there, capture the whole volume instead.
        if (!usedBlocks && part.readSource === 'volume' && !part.skipSnapshot) {
          try {
            const phys = part.diskDevicePath || native.getPhysicalDrivePath(part.diskIndex);
            logger.info(`${part.label}: retrying used-blocks scan on physical device ${phys}`);
            usedBlocks = readUsedBlockIndexes(readerFor(phys, BigInt(part.offset)), part.size, blockSize);
          } catch (e) {
            logger.warn(`${part.label}: physical used-blocks retry failed: ${e instanceof Error ? e.message : e}`);
          }
        }
        if (!usedBlocks) {
          logger.warn(`${part.label}: used-blocks scan could not resolve the allocation map; capturing the full partition`);
          warnings.push(
            `${part.label}: used-blocks scan could not read the filesystem allocation map; capturing the full partition`
          );
        } else {
          const totalBlocks = Math.ceil(part.size / blockSize);
          logger.info(`${part.label}: used-blocks scan found ${usedBlocks.size} of ${totalBlocks} blocks allocated`);
        }
      }

      const totalBlocks = Math.ceil(part.size / blockSize);
      const usedBits = usedBlocks ? blockBitset(usedBlocks, totalBlocks) : null;
      const changedBits = changedBlocks ? blockBitset(changedBlocks, totalBlocks) : null;

      // Bytes this partition will read: candidate blocks (allocated and, for a
      // delta, changed) with the final block counted at its real length. Bytes
      // read only to discover they match the base image still count as work.
      let plannedBytes = 0;
      for (let b = 0; b < totalBlocks; b++) {
        if (usedBits && !hasBlock(usedBits, b)) continue;
        if (changedBits && !hasBlock(changedBits, b)) continue;
        plannedBytes += Math.min(blockSize, part.size - b * blockSize);
      }

      plans[pi] = { device, baseOffset, usedBits, changedBits, plannedBytes };
      plannedTotalBytes += plannedBytes;
      logger.info(
        `${part.label}: capture plan reads ${plannedBytes} of ${part.size} bytes ` +
          `(${totalBlocks} blocks, used=${usedBits ? 'bitmap' : 'all'}, changed=${changedBits ? 'usn' : 'all'})`
      );
    }

    // Capture-byte accounting from here on. The resumed bytes stay in the
    // numerator so an interrupted run continues from where it stopped.
    progress.totalBytes = plannedTotalBytes;
    progress.bytesDone = resumedBytes;
    progress.speed = 0;
    // The rate shown in the UI is this session's read rate. Dividing the
    // resumed numerator by an elapsed time that starts now would report a
    // fictional burst on the first block after a resume.
    const captureStartedAt = Date.now();
    // Monotonic clock for sub-phase accounting. Date.now() is fine for the
    // phase totals people compare between runs, but it can jump backwards and
    // is too coarse to attribute seconds to individual block operations.
    const captureClockStartedAt = performance.now();
    const captureTiming = new CaptureTiming(captureClockStartedAt);
    let bytesCaptured = 0;
    const crc32Timed = (data: Buffer): number =>
      captureTiming.timeMainSync('crc', () => crc32(data));

    for (let pi = 0; pi < job.partitions.length; pi++) {
      const part = job.partitions[pi];
      // Resume: partitions whose frames are already on disk are skipped.
      if (isResume && resumeCheckpoint && pi < resumeCheckpoint.completedPartitions) {
        continue;
      }
      if (isCancelled()) {
        throw new CancelledError();
      }

      const plan = plans[pi];
      if (!plan) {
        throw new Error(`Backup planning did not produce a plan for ${part.label}`);
      }
      const { device, baseOffset, usedBits, changedBits } = plan;

      progress.currentPartition = part.label;
      writeProgress('reading');

      const firstBlockFileOffset = cursor;
      const entry: PartitionEntryMeta = {
        partitionIndex: part.partitionIndex,
        size: part.size,
        offsetOnDisk: part.offset,
        firstBlockFileOffset,
        blockCount: 0,
        ...(part.gptDiskGuid && part.gptPartitionGuid
          ? { gptDiskGuid: part.gptDiskGuid, gptPartitionGuid: part.gptPartitionGuid }
          : {}),
        ...(part.mbrDiskSignature ? { mbrDiskSignature: part.mbrDiskSignature } : {})
      };
      partitionEntries.push(entry);

      let partitionBytes = 0;
      // Source block index within the partition; advances for every block read,
      // whether skipped (incremental) or written, so destination offsets stay
      // stable across full and delta images.
      let sourceBlockIndex = 0;

      // Multithreaded path: a small window of read-but-not-yet-written blocks.
      // Reads advance `partitionBytes` immediately (source bytes); frame writes
      // advance the file `cursor` strictly in order via `finalizeBlock`.
      const inFlight: {
        blockIndex: number;
        rawSize: number;
        promise: Promise<CompressedBlock>;
      }[] = [];
      const windowSize = pool ? Math.max(2, pool.threads * 4) : 1;

      // The one skip rule, shared by the capture loop and the read-ahead path
      // so a prefetched block can never be one the loop would have skipped.
      const blockIsWanted = (blockIndex: number): boolean =>
        !((usedBits && !hasBlock(usedBits, blockIndex)) ||
          (changedBits && !hasBlock(changedBits, blockIndex)));

      // Opt-in overlapping reads. The default (`readLanes` unset/1) keeps the
      // original one-await-per-block path untouched.
      const readLanes = Math.max(1, Math.min(MAX_READ_LANES, Math.floor(job.readLanes ?? 1)));
      const prefetcher =
        readLanes > 1 && native.readBlocksAsync
          ? new BlockPrefetcher(
              native,
              device,
              baseOffset,
              part.size,
              blockSize,
              blockIsWanted,
              readLanes
            )
          : null;
      if (prefetcher) {
        logger.info(`${part.label}: reading with ${readLanes} overlapping read lanes`);
      }

      const setCursor = (cursor2: number): void => {
        cursor = cursor2;
      };

      // Write a single block's frame once its compressed bytes are ready.
      const shouldDrain = (): boolean => {
        if (!pool) return false;
        return inFlight.length >= windowSize;
      };

      // --- Pipelined frame writes -----------------------------------------
      // Encoding stays on this thread, but the disk write runs behind it: a
      // slow destination used to stall the capture loop completely (write was
      // 22% of an otherwise serialized run, field report 2026-12-07). Frames
      // are written strictly in order; offsets, volume rolls and ENOSPC
      // recovery are owned by the single writer below.
      const WRITE_QUEUE_MAX_BYTES = 64 * 1024 * 1024;
      interface QueuedFrame {
        /** Frame header plus payload parts; written with writev, not re-copied. */
        parts: Buffer[];
        frameLength: number;
        blockIndex: number;
        rawSize: number;
        rawCrc: number;
        compSize: number;
        entry: PartitionEntryMeta;
        partitionIndex: number;
      }
      const writeQueue: QueuedFrame[] = [];
      let writeQueuedBytes = 0;
      let writeError: Error | null = null;
      let writerRunning = false;
      let writerStopped = false;
      const writeWaiters: Array<() => void> = [];
      const wakeWriteWaiters = (): void => {
        while (writeWaiters.length > 0) writeWaiters.pop()!();
      };
      const waitForWriteSpace = (): Promise<void> =>
        new Promise<void>((resolve) => writeWaiters.push(resolve));
      // Stopped by the failure path so no write touches the fd after it closes.
      stopWriter = (): void => {
        writerStopped = true;
        writeQueue.length = 0;
        writeQueuedBytes = 0;
        wakeWriteWaiters();
      };

      const writeFrameAsync = (parts: Buffer[], offset: number): Promise<number> =>
        new Promise<number>((resolve, reject) => {
          // writev keeps the frame payload in place (no full-frame copy) and
          // the single callback/short-write semantics match the old fs.write.
          fs.writev(currentFd, parts, offset, (err, written) => {
            if (err) reject(err);
            else resolve(written);
          });
        });

      const WRITE_BATCH_MAX_BYTES = 4 * 1024 * 1024;
      const WRITE_BATCH_MAX_PARTS = 64;

      const runWriter = async (): Promise<void> => {
        if (writerRunning) return;
        writerRunning = true;
        try {
          while (!writerStopped && writeQueue.length > 0) {
            // Multi-volume: if the next frame alone would exceed the current
            // volume's size limit, close this volume and open the next one.
            const head = writeQueue[0];
            if (isMultiVolume && maxVolumeSize > 0 && cursor + head.frameLength > maxVolumeSize && cursor > dataOffset) {
              openNextVolume();
            }

            // Coalesce consecutive queued frames that fit in the current volume
            // and the batch caps into one writev call. Each frame still gets its
            // own block record, parity entry and byte offset below.
            const batchParts: Buffer[] = [];
            let batchFrames = 0;
            let batchBytes = 0;
            for (let i = 0; i < writeQueue.length; i++) {
              const q = writeQueue[i];
              if (batchFrames > 0 && batchBytes + q.frameLength > WRITE_BATCH_MAX_BYTES) break;
              if (batchFrames > 0 && batchParts.length + q.parts.length > WRITE_BATCH_MAX_PARTS) break;
              if (
                isMultiVolume &&
                maxVolumeSize > 0 &&
                cursor + batchBytes + q.frameLength > maxVolumeSize &&
                cursor + batchBytes > dataOffset
              ) {
                break;
              }
              batchFrames++;
              batchBytes += q.frameLength;
              for (const part of q.parts) batchParts.push(part);
              if (batchBytes >= WRITE_BATCH_MAX_BYTES || batchParts.length >= WRITE_BATCH_MAX_PARTS) break;
            }

            let completedFrames = batchFrames;
            let completedBytes = batchBytes;
            const writeStartedAt = performance.now();
            try {
              const written = await writeFrameAsync(batchParts, cursor);
              if (written !== batchBytes) {
                // Short write: treat like ENOSPC so we roll to the next volume
                // instead of silently corrupting the frame stream.
                const shortErr = new Error(`Short write (${written}/${batchBytes})`) as NodeJS.ErrnoException;
                shortErr.code = 'ENOSPC';
                throw shortErr;
              }
            } catch (writeErr) {
              // ENOSPC on FAT32/exFAT (or a full disk): the write failed,
              // possibly after a partial batch was left on this volume.
              // Truncate back to the batch start (cursor has not advanced yet),
              // switch to multi-volume, and retry just the first queued frame on
              // the next volume. Remaining frames follow through the normal
              // loop. Without the truncate, verifyImage streams the partial
              // frame and fails with "Decompressed size mismatch".
              if ((writeErr as NodeJS.ErrnoException).code === 'ENOSPC') {
                const wasSingle = !isMultiVolume;
                logger.info(
                  wasSingle
                    ? 'ENOSPC on write - switching to multi-volume mode'
                    : `ENOSPC on write - rolling from volume ${currentVolume} to ${currentVolume + 1}`
                );
                try {
                  fs.ftruncateSync(currentFd, cursor);
                } catch (truncErr) {
                  logger.warn(
                    `ENOSPC cleanup: truncate volume ${currentVolume} to ${cursor} failed: ${
                      truncErr instanceof Error ? truncErr.message : String(truncErr)
                    }`
                  );
                }
                if (wasSingle) {
                  isMultiVolume = true;
                  // Do not derive maxVolumeSize from `cursor` - an early
                  // ENOSPC would cap later volumes to a few frames. Leave the
                  // cap at 0 so further rolls are driven only by ENOSPC.
                  header.maxVolumeSize = maxVolumeSize;
                  header.flags |= FLAG_MULTI_VOLUME;
                }
                volumePaths[0] = job.imagePath;
                openNextVolume();
                const first = writeQueue[0];
                try {
                  const retried = await writeFrameAsync(first.parts, cursor);
                  if (retried !== first.frameLength) {
                    throw writeErr;
                  }
                } catch (retryErr) {
                  // Destination is genuinely out of space (not just a cap).
                  if ((retryErr as NodeJS.ErrnoException).code === 'ENOSPC') {
                    const fullErr = new Error(
                      `Destination is out of space while writing volume ${currentVolume} (${path.basename(
                        volumePath(currentVolume)
                      )}). Free space on the destination and retry.`
                    ) as NodeJS.ErrnoException;
                    fullErr.code = 'ENOSPC';
                    throw fullErr;
                  }
                  throw retryErr;
                }
                completedFrames = 1;
                completedBytes = first.frameLength;
              } else {
                throw writeErr;
              }
            } finally {
              captureTiming.addWriter('write', performance.now() - writeStartedAt);
            }

            // Commit the frames this write actually stored, in queue order.
            let frameOffset = cursor;
            for (let i = 0; i < completedFrames; i++) {
              const queued = writeQueue[0];
              const frameLen = queued.frameLength;

              if (parityWriter) {
                const parityStartedAt = performance.now();
                try {
                  parityWriter.add(
                    {
                      blockIndex: queued.blockIndex,
                      fileOffset: frameOffset,
                      frameLen,
                      volumeIndex: isMultiVolume ? currentVolume : undefined
                    },
                    queued.parts
                  );
                } catch (parityError) {
                  // Parity is recovery data, not the backup itself: a full or
                  // unwritable destination must not destroy an otherwise good
                  // image. Drop the sidecar; the parent retries after the run.
                  const detail = errorMessage(parityError);
                  logger.warn(`Parity sidecar disabled: ${detail}`);
                  warnings.push(
                    `Parity recovery data was not built: ${detail}. The backup itself is complete.`
                  );
                  paritySkipped = /file size limit/i.test(detail) ? 'size-limit' : 'error';
                  parityWriter.abort();
                  parityWriter = null;
                } finally {
                  captureTiming.addWriter('parity', performance.now() - parityStartedAt);
                }
              }

              const block: BlockRecord = {
                partitionIndex: queued.partitionIndex,
                blockIndex: queued.blockIndex,
                fileOffset: frameOffset,
                rawSize: queued.rawSize,
                compSize: queued.compSize,
                rawCrc32: queued.rawCrc,
                volumeIndex: isMultiVolume ? currentVolume : undefined
              };
              blocks.push(block);
              queued.entry.blockCount++;
              blocksWritten++;
              bytesWritten += queued.rawSize;
              writeQueue.shift();
              writeQueuedBytes -= frameLen;
              frameOffset += frameLen;
            }
            setCursor(cursor + completedBytes);
            wakeWriteWaiters();
          }
        } catch (error) {
          writeError = error instanceof Error ? error : new Error(String(error));
          writeQueue.length = 0;
          writeQueuedBytes = 0;
        } finally {
          writerRunning = false;
          wakeWriteWaiters();
        }
      };

      /** Hand one encoded frame to the writer; waits only for queue space. */
      const enqueueFrame = async (queued: QueuedFrame): Promise<void> => {
        if (writeError) throw writeError;
        writeQueue.push(queued);
        writeQueuedBytes += queued.frameLength;
        void runWriter();
        while (writeQueuedBytes > WRITE_QUEUE_MAX_BYTES && !writeError) {
          await captureTiming.timeMain('queueWait', () => waitForWriteSpace());
        }
        if (writeError) throw writeError;
      };

      /** Wait until every queued frame has been written (or failed). */
      const flushWrites = async (): Promise<void> => {
        while (!writerStopped && (writerRunning || writeQueue.length > 0)) {
          await captureTiming.timeMain('queueWait', () => waitForWriteSpace());
        }
        if (writeError) throw writeError;
      };

      const finalizeBlock = async (
        item: { blockIndex: number; rawSize: number; rawCrc: number; compCrc?: number },
        compressed: Buffer
      ): Promise<void> => {
        const encoded = captureTiming.timeMainSync('encode', () =>
          encodeBlockFrameParts(EMPTY_RAW, compressed, cipher, {
            rawSize: item.rawSize,
            rawCrc: item.rawCrc,
            ...(item.compCrc !== undefined ? { compCrc: item.compCrc } : {})
          })
        );
        await enqueueFrame({
          parts: encoded.parts,
          frameLength: encoded.length,
          blockIndex: item.blockIndex,
          rawSize: item.rawSize,
          rawCrc: encoded.rawCrc,
          compSize: compressed.length,
          entry,
          partitionIndex: part.partitionIndex
        });
      };

      const drainOne = async (item: {
        blockIndex: number;
        rawSize: number;
        promise: Promise<CompressedBlock>;
      }): Promise<void> => {
        // Awaiting the pool result includes worker queue/wait time as well as
        // the compression itself; that is the time the capture loop is blocked
        // on this block's compressed bytes and CRCs.
        const result = await captureTiming.timeMain('compress', () => item.promise);
        await finalizeBlock(
          {
            blockIndex: item.blockIndex,
            rawSize: item.rawSize,
            rawCrc: result.rawCrc,
            compCrc: result.compCrc
          },
          result.data
        );
      };

      const drainAll = async (): Promise<void> => {
        for (const item of inFlight) {
          await drainOne(item);
        }
        inFlight.length = 0;
        // The partition entry records `cursor` as its first frame offset, so
        // every queued write must be on disk before the next partition starts.
        await flushWrites();
      };

      while (partitionBytes < part.size) {
        if (isCancelled()) {
          throw new CancelledError();
        }

        const remaining = part.size - partitionBytes;
        const readLength = BigInt(Math.min(blockSize, remaining));
        const blockIndex = sourceBlockIndex;

        // Used-blocks / USN filtering: skip blocks that hold no allocated data
        // or did not change without reading them. Source offsets still advance,
        // but the progress numerator does not: skipped free space is not work,
        // and counting it made the bar and the MB/s figure lie on sparse
        // volumes (field report 2026-11-13: 25% shown after a quarter of the
        // *volume* while most of the data was still unread).
        if (!blockIsWanted(blockIndex)) {
          partitionBytes += Number(readLength);
          sourceBlockIndex++;
          skippedBlocks++;
          continue;
        }

        let raw: Buffer;
        try {
          const readOffset = baseOffset + BigInt(partitionBytes);
          // Use async I/O when available - frees the event loop during disk
          // reads so compression workers and progress callbacks can run. With
          // lanes enabled the read was already issued ahead of time and this
          // resolves in source order.
          raw = await captureTiming.timeMain('read', () =>
            prefetcher
              ? prefetcher.read(blockIndex)
              : native.readBlocksAsync
                ? native.readBlocksAsync(device, readOffset, readLength)
                : Promise.resolve(Buffer.from(native.readBlocks(device, readOffset, readLength)))
          );
        } catch (error) {
          // A read failure must ABORT, not warn and stop reading. The old
          // behaviour pushed a warning and `break`-ed out of the loop, so the
          // backup completed "successfully" with a silently truncated
          // partition — the same silent-success shape as every other defect
          // in this area. Windows deletes a shadow copy when its storage
          // fills, so this is the ordinary way a mid-backup read fails, and
          // an image missing a tail is worse than no image at all.
          const platformHint =
            process.platform === 'win32'
              ? ` If this was a shadow copy, the likely cause is Windows discarding it mid-run ` +
                `(shadow storage full): free some space or grow it with 'vssadmin resize shadowstorage', ` +
                `then run the backup again.`
              : ` Reading a disk needs elevated rights on this platform (the device is root-only): ` +
                `run OPBS elevated, then start the backup again.`;
          throw new Error(
            `Backup aborted: could not read ${part.label} at offset ` +
              `${baseOffset + BigInt(partitionBytes)} (${errorMessage(error)}). The image is ` +
              `incomplete and has been left on disk for inspection, but it must NOT be used — ` +
              `restoring it would write a truncated partition.${platformHint}`,
            { cause: error }
          );
        }

        // Reading is the work the plan accounts for. Advance source-side
        // accounting now (reads and subsequent writes are contiguous in source
        // space regardless of frame compression ratio), and count the bytes as
        // captured even if the content check below decides not to store them.
        partitionBytes += raw.length;
        sourceBlockIndex++;
        progress.bytesDone += raw.length;
        bytesCaptured += raw.length;

        const elapsedSec = (Date.now() - captureStartedAt) / 1000;
        progress.speed = elapsedSec > 0 ? bytesCaptured / elapsedSec : 0;

        // Incremental: skip storing blocks whose content matches the base image.
        // Compute the CRC once and reuse it for the frame when the block is
        // kept, so the sub-phase total reflects the CRC work actually done.
        const baseCrc = job.baseImagePath ? baseCrcs.get(`${part.partitionIndex}:${blockIndex}`) : undefined;
        let rawCrc: number | undefined;
        if (baseCrc !== undefined) {
          rawCrc = crc32Timed(raw);
          if (rawCrc === baseCrc) {
            skippedBlocks++;
            if (Date.now() - lastProgressWrite > 100) {
              writeProgress('reading');
            }
            continue;
          }
        }

        // With the pool, defer compression/write until the window fills; the
        // pool resolves in submission order, so draining stays sequential.
        if (pool) {
          const rawSize = raw.length;
          // Incrementals already computed rawCrc above to decide whether to
          // skip the block. Full backups let the worker compute both CRCs
          // alongside compression, keeping them off the main thread.
          // The raw buffer is handed to the pool and not touched here again;
          // the pool copies it once into a transferable buffer at dispatch.
          const promise = captureTiming.timeMainSync('compress', () =>
            pool.compressWithCrc(raw, rawCrc)
          );
          inFlight.push({ blockIndex, rawSize, promise });
          while (shouldDrain()) {
            const item = inFlight.shift()!;
            await drainOne(item);
          }
        } else {
          const compressed = captureTiming.timeMainSync('compress', () =>
            compressBlock(raw, compressionId, job.compressionLevel)
          );
          await finalizeBlock(
            { blockIndex, rawSize: raw.length, rawCrc: rawCrc ?? crc32Timed(raw) },
            compressed
          );
        }

        if (Date.now() - lastProgressWrite > 100) {
          writeProgress('reading');
        }
      }

      // Flush any remaining compressed blocks for this partition in order.
      await drainAll();
    }

    if (parityWriter) {
      const finishStartedAt = performance.now();
      try {
        const parityReport = parityWriter.finish();
        logger.info(
          `Parity sidecar written during capture: ${parityReport.groups} group(s), ` +
            `${parityReport.blocksProtected} block(s) protected, ` +
            `${parityReport.parityBytes} parity byte(s)`
        );
      } catch (parityError) {
        const detail = errorMessage(parityError);
        logger.warn(`Parity sidecar could not be finished: ${detail}`);
        warnings.push(
          `Parity recovery data was not built: ${detail}. The backup itself is complete.`
        );
        paritySkipped = 'error';
        parityWriter.abort();
        parityWriter = null;
      } finally {
        captureTiming.addWriter('parity', performance.now() - finishStartedAt);
      }
    }

    // Per-phase timing for field reports. Main-loop phases are sequential and
    // account for the capture clock; writer phases run concurrently on the same
    // event loop, so they are reported separately instead of inflating a single
    // "sub-phases" sum past 100%.
    const captureMs = Date.now() - captureStartedAt;
    const captureSnapshot = captureTiming.snapshot();
    const seconds = (ms: number): string => (ms / 1000).toFixed(1);
    logger.info(
      `Timing: capture ${seconds(captureMs)}s, ` +
        `${(bytesCaptured / 1024 / 1024 / Math.max(captureMs / 1000, 0.001)).toFixed(1)} MB/s capture throughput ` +
        `(source bytes / capture time, ${blocksWritten} block(s), ${bytesCaptured} bytes)`
    );
    logger.info(formatCaptureMainLoop(captureSnapshot));
    logger.info(formatCaptureWriter(captureSnapshot));

    // No shadow copy was available (Linux live capture, skip-snapshot volumes
    // or an explicit live fallback): the application stayed quiesced through
    // the source reads; release it now, before index/verification work.
    await releaseCaptureGuard('reading');

    // Write the block index at the end of the current volume.
    const indexStartedAt = Date.now();
    writeProgress('writing-index');
    const blockIndexOffset = cursor;
    const countBuf = Buffer.alloc(8);
    countBuf.writeBigUInt64LE(BigInt(blocks.length));
    fs.writeSync(currentFd, countBuf, 0, 8, cursor);
    cursor += 8;
    for (const block of blocks) {
      const entryBuf = encodeBlockIndexEntry(block);
      fs.writeSync(currentFd, entryBuf, 0, BLOCK_INDEX_ENTRY_SIZE, cursor);
      cursor += BLOCK_INDEX_ENTRY_SIZE;
    }
    logger.info(
      `Timing: block index ${((Date.now() - indexStartedAt) / 1000).toFixed(1)}s ` +
        `(${blocks.length} entries)`
    );

    // Patch partition table and header on the current (last) volume.
    for (let i = 0; i < partitionEntries.length; i++) {
      const entry = partitionEntries[i];
      const entryBuf = encodePartitionEntry(entry);
      fs.writeSync(currentFd, entryBuf, 0, PARTITION_TABLE_ENTRY_SIZE, HEADER_SIZE + i * PARTITION_TABLE_ENTRY_SIZE);
    }

    const patchedHeader = Buffer.alloc(HEADER_SIZE);
    fs.readSync(currentFd, patchedHeader, 0, HEADER_SIZE, 0);
    patchedHeader.writeBigUInt64LE(BigInt(blockIndexOffset), 40);
    if (isMultiVolume) {
      patchedHeader.writeUInt32LE(header.flags | FLAG_MULTI_VOLUME, 36);
      patchedHeader.writeUInt16LE(Math.ceil(maxVolumeSize / (1024 * 1024)), 6);
    }
    fs.writeSync(currentFd, patchedHeader, 0, HEADER_SIZE, 0);

    fs.closeSync(currentFd);
    const imageBytes = volumePaths.reduce(
      (sum, p) => (p && fs.existsSync(p) ? sum + fs.statSync(p).size : sum),
      0
    );
    logger.info(`Timing: image size ${imageBytes} bytes (${volumePaths.length} volume(s))`);

    // Multi-volume: patch the header AND partition table on each earlier volume.
    if (isMultiVolume && volumePaths.length > 1) {
      const tableSize = partitionEntries.length * PARTITION_TABLE_ENTRY_SIZE;
      const tableBuf = Buffer.alloc(tableSize);
      for (let i = 0; i < partitionEntries.length; i++) {
        encodePartitionEntry(partitionEntries[i]).copy(tableBuf, i * PARTITION_TABLE_ENTRY_SIZE);
      }
      for (let v = 0; v < volumePaths.length - 1; v++) {
        const vfd = fs.openSync(volumePaths[v], 'r+');
        const vhdr = Buffer.alloc(HEADER_SIZE);
        fs.readSync(vfd, vhdr, 0, HEADER_SIZE, 0);
        vhdr.writeUInt32LE(header.flags | FLAG_MULTI_VOLUME, 36);
        vhdr.writeUInt16LE(Math.ceil(maxVolumeSize / (1024 * 1024)), 6);
        fs.writeSync(vfd, vhdr, 0, HEADER_SIZE, 0);
        fs.writeSync(vfd, tableBuf, 0, tableSize, HEADER_SIZE);
        fs.closeSync(vfd);
      }
      // Write a manifest file listing all volumes.
      const manifestPath = `${job.imagePath}.volumes.json`;
      fs.writeFileSync(manifestPath, JSON.stringify({
        version: 1,
        maxVolumeSize,
        volumes: volumePaths.map((p, i) => ({ index: i, path: path.basename(p) }))
      }, null, 2));
    }

    if (job.verificationEnabled) {
      const verifyStartedAt = Date.now();
      writeProgress('verifying');
      const onVerifyProgress = (done: number, total: number): void => {
        progress.verifyDone = done;
        progress.verifyTotal = total;
        if (Date.now() - lastProgressWrite >= 500) {
          writeProgress('verifying');
        }
      };
      // Verify on a worker so the helper keeps writing progress and can react
      // while a large image is re-read and decompressed. If the worker cannot
      // start, fall back to the in-process pass rather than fail the backup.
      const verifyThreads = Math.max(1, Math.min(4, job.compressionThreads ?? 4));
      const verified = verifyWorkerAvailable()
        ? await verifyImageAsync(job.imagePath, cipher?.key, onVerifyProgress, verifyThreads).catch(
            async (error: unknown) => {
              logger.warn(
                `Verification worker failed (${errorMessage(error)}); verifying in-process instead`
              );
              return verifyImage(job.imagePath, cipher?.key, onVerifyProgress);
            }
          )
        : await verifyImage(job.imagePath, cipher?.key, onVerifyProgress);
      verifiedBlocks = verified.blocksVerified;
      if (!verified.ok) {
        throw new Error(`Image verification failed: ${verified.error ?? 'unknown error'}`);
      }
      logger.info(
        `Timing: verification ${((Date.now() - verifyStartedAt) / 1000).toFixed(1)}s ` +
          `(${verifiedBlocks} block(s))`
      );
    }

    // Mark the image as verified (and record that it was resumed, if so).
    const verifyFd = fs.openSync(job.imagePath, 'r+');
    const finalBuf = Buffer.alloc(HEADER_SIZE);
    fs.readSync(verifyFd, finalBuf, 0, HEADER_SIZE, 0);
    let flags = finalBuf.readUInt32LE(36) | FLAG_VERIFIED;
    if (isResume) {
      flags |= FLAG_RESUMED;
    }
    finalBuf.writeUInt32LE(flags, 36);
    fs.writeSync(verifyFd, finalBuf, 0, HEADER_SIZE, 0);
    fs.closeSync(verifyFd);

    // The image changed on disk; drop any cached header/block-index so later
    // reads (verify, browse) see the final flags.
    clearImageInfoCache();

    writeProgress('completed');

    // Record the journal position so the next incremental can use USN tracking.
    // The cursors were captured before the snapshot froze (see above), so the
    // sidecar matches the state this image actually contains.
    if (job.useUsnJournal && native.getUsnJournalInfo && usnCursors) {
      try {
        if (job.perPartitionUsn) {
          // Multi-volume: one v2 sidecar entry per tracked partition.
          const entries: Array<{ partitionIndex: number; volume: string; usn: string }> = [];
          for (const [pi, entry] of Object.entries(job.perPartitionUsn)) {
            // A no-VSS capture has no stable point for this cursor to describe.
            if (noVssPartitions.has(Number(pi)) || noVssVolumes.has(entry.volume)) continue;
            const usn = usnCursors.get(entry.volume);
            if (usn !== undefined) {
              entries.push({ partitionIndex: Number(pi), volume: entry.volume, usn });
            }
            // Cursor unreadable for this volume — no entry (it falls back to a
            // full scan on the next incremental instead of reusing a stale one).
          }
          if (entries.length > 0) {
            fs.writeFileSync(
              `${job.imagePath}.usn`,
              JSON.stringify({ version: 2, partitions: entries })
            );
          }
        } else if (job.usnVolume) {
          // Legacy single-volume format (hand-built jobs only).
          const usn = usnCursors.get(job.usnVolume);
          if (usn !== undefined) {
            fs.writeFileSync(
              `${job.imagePath}.usn`,
              JSON.stringify({ volume: job.usnVolume, usn })
            );
          }
        }
      } catch {
        /* best-effort: USN tracking falls back to a full scan next time */
      }
    }

    // Did the volume move while we were reading it? A shadow copy freezes it,
    // so this is a no-op for a proper backup; a live read moves under us and
    // the map proves it. Better to fail here than to hand over an image that
    // restores as a corrupt filesystem.
    for (const p of job.partitions) {
      const probe = consistencyProbes.get(p.partitionIndex);
      if (!probe?.before) continue;
      let after: AllocationMap | null = null;
      try {
        after = readAllocationMap({
          size: probe.size,
          read: (o: number, l: number) =>
            Buffer.from(native.readBlocks(probe.device, probe.baseOffset + BigInt(o), BigInt(l)))
        });
      } catch {
        after = null;
      }
      if (!after) continue;
      const change = allocationChanged(probe.before, after);
      if (change.changed) {
        const message = captureChangedMessage(probe.label, change.clustersChanged);
        if (!job.allowInconsistentCapture) {
          throw new Error(
            `${message} The backup has been stopped and this image should not be used. Retry with ` +
              `--allow-inconsistent if you accept an image captured without a point in time.`
          );
        }
        warnings.push(message);
      }
    }

    // Validate the artifact, not just the blocks. Every one of the 2026-11-03
    // images passed its CRCs and still restored as a corrupt filesystem: the
    // allocation map and the file records had been captured moments apart.
    // This asks the image whether it agrees with itself, and a "no" is a
    // failed backup — not a warning beside a green tick.
    //
    // Cost is one read-back pass over the image; on a backup that already
    // took minutes it is a few percent. The alternative is discovering it at
    // restore time, which is the worst possible moment.
    if (job.encryption?.keyHex) {
      warnings.push(
        'Filesystem consistency was not checked: the image is encrypted and the passphrase is not ' +
          'available here. Run `opbs fscheck` on it after the run for the same verdict.'
      );
    } else {
      const { checkImageConsistency, describeConsistency } = await import('../imaging/fs/fs-consistency');
      const fsCheckStartedAt = Date.now();
      for (const p of job.partitions) {
        let report;
        try {
          report = checkImageConsistency(job.imagePath, p.partitionIndex);
        } catch (error) {
          // Could not check is not the same as checked and fine.
          warnings.push(`${p.label}: filesystem consistency not checked (${errorMessage(error)}).`);
          continue;
        }
        if (!report) {
          warnings.push(`${p.label}: filesystem consistency not checked (not NTFS/ext2/3/4, or unreadable).`);
          continue;
        }
        if (report.truncated) {
          // A partition with no filesystem (an MSR, a raw volume) is a normal
          // thing to find, not a missing check — saying so on every backup
          // would train people to ignore the message.
          if (!/not an NTFS/i.test(report.truncated)) {
            warnings.push(`${p.label}: filesystem consistency not checked (${report.truncated}).`);
          }
          continue;
        }
        if (!report.ok) {
          // A no-VSS unlocked-volume capture already carries the
          // "no point in time" label. A live-read filesystem check can find
          // real smear, but that is an expected risk of this mode, not a reason
          // to discard the only backup the user could make from boot media.
          // Report it loudly and keep the image; do not claim it is sound.
          if (!p.skipSnapshot) {
            keepForInspection = true;
          }
          // Leave the machine-readable report beside the image. The people who
          // have to decide what to do with a failed image — and the people
          // debugging why it failed — should not have to run a multi-minute
          // check again to see the detail. Best effort: the verdict stands
          // whether or not the file could be written.
          const sidecarPath = `${job.imagePath}.fscheck.json`;
          let detail = 'Run `opbs fscheck` on it for the detail.';
          try {
            fs.writeFileSync(
              sidecarPath,
              JSON.stringify(
                {
                  generatedAt: new Date().toISOString(),
                  label: p.label,
                  partitionIndex: p.partitionIndex,
                  report
                },
                null,
                2
              ),
              'utf-8'
            );
            detail = `The full report is in ${sidecarPath}; run \`opbs fscheck\` on the image for the same verdict.`;
          } catch {
            // Keep the original advice if the report could not be written.
          }
          if (p.skipSnapshot) {
            warnings.push(
              `${p.label}: the live, no-VSS capture failed the filesystem consistency check: ` +
                `${describeConsistency(report)} The image is kept but is NOT guaranteed to restore ` +
                `cleanly. ${detail}`
            );
            continue;
          }
          throw new Error(
            `Backup produced an internally inconsistent image on ${p.label}: ` +
              `${describeConsistency(report)} The image has been left on disk for inspection but ` +
              `must NOT be used — restoring it would produce a filesystem that looks corrupt even ` +
              `though every block verifies. ${detail}`
          );
        }
      }
      logger.info(
        `Timing: filesystem consistency ${((Date.now() - fsCheckStartedAt) / 1000).toFixed(1)}s`
      );
    }

    // Phase C2: warn about known database files captured without a guard.
    // Detection is best-effort and read-only; it never fails the backup.
    let databaseFootprints: DatabaseFootprintHit[] = [];
    if ((job.databaseScan ?? 'common') !== 'off' && !captureGuardHandledDatabases()) {
      const detectionStartedAt = Date.now();
      try {
        const detection = detectDatabaseFootprints();
        databaseFootprints = detection.footprints;
        warnings.push(...detection.warnings);
      } catch (error) {
        const detail = `Database footprint detection failed: ${errorMessage(error)}`;
        logger.warn(`${detail}. The backup itself is complete.`);
        warnings.push(`${detail}. The backup itself is complete.`);
      }
      if (databaseFootprints.length > 0) {
        logger.info(
          `Timing: database footprint detection ${((Date.now() - detectionStartedAt) / 1000).toFixed(1)}s (${databaseFootprints.length} finding(s))`
        );
      }
    }

    const result: JobResult = {
      ok: true,
      imagePath: job.imagePath,
      totalBytes,
      bytesWritten,
      durationMs: Date.now() - start,
      blocksWritten,
      snapshotsCreated,
      verifiedBlocks,
      skippedBlocks,
      incremental: !!job.baseImagePath,
      resumed: isResume,
      parityBuilt: parityWriter !== null,
      ...(parityWriter === null && paritySkipped ? { paritySkipped } : {}),
      ...guardOutcomes(),
      consistency: computeBackupConsistency(),
      ...(databaseFootprints.length > 0 ? { databaseFootprints } : {}),
      warnings
    };
    emitResult(resultPath, result, pipeClient);
    return;
    } catch (error) {
      // If the app was quiesced and something failed before the release ran
      // (snapshot/capture error, or release itself with 'fail'), release it now.
      // Never mask the original error; release failure becomes a warning.
      await releaseCaptureGuardAfterFailure();
      // Stop the sidecar and the async writer before the descriptors go away.
      parityWriter?.abort();
      stopWriter?.();
      try {
        fs.closeSync(fd);
      } catch {
        /* already closed */
      }
      logger.error(`Backup job failed: ${errorMessage(error)}`, {
        error,
        cause: error instanceof Error ? error.cause : undefined
      });
      const cancelled = error instanceof CancelledError;
    const result: JobResult = {
      ok: false,
      error: cancelled ? 'Backup cancelled by user' : errorMessage(error),
      cancelled,
      imagePath: job.imagePath,
      totalBytes,
      bytesWritten,
      durationMs: Date.now() - start,
      blocksWritten,
      snapshotsCreated,
      verifiedBlocks,
      skippedBlocks,
      incremental: !!job.baseImagePath,
      resumed: isResume,
      ...guardOutcomes(),
      consistency: computeBackupConsistency(),
      warnings
    };
    // Keep the partial image when resume is enabled so a later run can continue
    // from where this one stopped; otherwise remove it so it is never mistaken
    // for a good backup. scanPartialImage / buildJob determine resumability.
    // An inconsistent image is the exception: it is kept as evidence for the
    // inspection the error message asks for, and its .fscheck.json beside it.
    if (!job.resume && !keepForInspection) {
      // Remove every volume file (base + .001, .002, ...) and the manifest.
      for (const p of volumePaths) {
        try { fs.unlinkSync(p); } catch { /* best-effort */ }
      }
      try { fs.unlinkSync(job.imagePath); } catch { /* best-effort */ }
      try { fs.unlinkSync(`${job.imagePath}.volumes.json`); } catch { /* best-effort */ }
      try { fs.unlinkSync(`${job.imagePath}.bitlocker.json`); } catch { /* best-effort */ }
      try { fs.unlinkSync(`${job.imagePath}.usn`); } catch { /* best-effort */ }
    }
    emitResult(resultPath, result, pipeClient);
    return;
  } finally {
    // Defensive: every path should have released the guard before reaching the
    // result, but never leave a quiesced application behind on an early exit.
    await releaseCaptureGuardAfterFailure();
    deleteSnapshots();
    try {
      pool?.stop();
    } catch {
      /* best-effort cleanup */
    }
  }
}

class CancelledError extends Error {
  constructor() {
    super('Backup cancelled by user');
    this.name = 'CancelledError';
  }
}

/**
 * After a fresh partition table is written and rescanned, wait until Windows
 * reports the new partitions and then hold briefly so volume-arrival work
 * finishes while the partitions are still empty.
 *
 * Discovery timing decides whether the target stays byte-exact: Windows
 * arriving at an empty partition never touches content, but a rescan that
 * *discovers an already-filled FAT32 volume* runs arrival processing that
 * asynchronously pokes bytes into it (boot-sector BS_Resvd at offset 0x41,
 * FSInfo, FAT) after the job reports success. Starting the content writes
 * during that same enumeration can also fail the first write with a
 * transient "device not ready"/sharing error.
 */
// Windows can briefly hold an exclusive lock on a freshly discovered volume
// (AUTOCHK on a dirty filesystem, Explorer mounting the new letter), which
// makes raw WriteFile fail with ERROR_ACCESS_DENIED until it finishes. Those
// are the only errors worth waiting for — anything else (disk full, I/O
// error, access rights) fails every attempt just the same.
const TRANSIENT_WRITE_ERROR = /access is denied|being used by another process|the semaphore timeout period has expired/i;

/**
 * Run a raw device write, retrying transient lock errors with a fixed delay.
 * The native layer closes and drops its cached handle when a write fails, so
 * each retry reopens the device cleanly.
 */
/**
 * Extra guidance appended to write failures with ERROR_ACCESS_DENIED: on a
 * restore this almost never means missing permissions — it means the target
 * region is still covered by a mounted/held volume or a BitLocker-locked one.
 */
export function writeErrorHint(message: string): string {
  if (/device is not connected|error 1167|0x48f/i.test(message)) {
    return (
      'Windows lost the target device during the write. If this is a physical disk it disconnected or was ' +
      'reset (check the USB/disk cable, port, power and drive health). If this is an attached virtual disk ' +
      '(VHD/VHDX), its host file became unavailable or could not grow: check free space on the volume holding ' +
      'it and remember FAT32 cannot hold a file over 4 GiB. The target is partially written - fix the ' +
      'connection/capacity and run the restore again.'
    );
  }
  if (!/access is denied/i.test(message)) return '';
  return (
    'This is not a permissions problem: the raw write was refused because the target region is ' +
    'still covered by a volume that is mounted or held in this environment (open files, ' +
    'chkdsk/autochk) or is BitLocker-encrypted and locked here. Check `manage-bde -status` — if ' +
    'a target volume shows "Protection On", unlock or suspend BitLocker first. If the failed ' +
    'write was at block 0 of a partition, nothing has been written to that partition yet.'
  );
}

/**
 * Why a target volume cannot be taken for writing, and the ways out. The
 * dirty-volume case matters in WinPE: a dirty NTFS volume is mounted
 * READ-ONLY there, which both refuses writes to it ("Access is denied") and
 * blocks the exclusive lock this restore needs — a chkdsk or a removed drive
 * letter clears it. `volumePath` is included so a report identifies exactly
 * which volume (GUID path) was refused.
 */
export function lockFailureMessage(label: string, volumePath?: string, detail?: string): string {
  const where = volumePath ? ` (${volumePath})` : '';
  const why = detail ? ` Step that failed: ${detail}.` : '';
  return (
    `Cannot lock ${label}${where} for writing — the volume is still in use in this environment ` +
    `(open files, chkdsk/autochk, or a mounted filesystem), is mounted read-only because its ` +
    `dirty flag is set (writes to it then say "Access is denied"), or is BitLocker-encrypted ` +
    `and locked here. Nothing has been written to the disk.${why} ` +
    `If you are running OPBS inside Windows and this is the volume Windows itself runs from, ` +
    `that is the cause: it can never be overwritten from inside the running system - boot the ` +
    `OPBS recovery media and restore from there. ` +
    `Ways out for any other volume: \`chkdsk X: /f\` clears the dirty flag; \`diskpart\` → ` +
    `\`select volume X\` → \`remove letter=X\` frees a volume that something in this environment ` +
    `holds open; and \`manage-bde -status\` shows BitLocker ("Protection On" means unlock or ` +
    `suspend it first).`
  );
}

/**
 * Turn the native layer's terse lock note into something a user can act on.
 * "the volume was in use for 10s (lock error 5); it was taken" is accurate but
 * reads like a failure; in fact the restore waited, forced the dismount and
 * carried on. Saying so turns a scary line into a non-event (field report
 * 2026-11-01: a tester re-ran a 131 GB restore just to re-read this line).
 */
export function lockNoteHint(note: string): string {
  return /in use for \d+\s*s/i.test(note)
    ? ' — the volume was held open, so the restore waited for it and then forced the dismount. The write proceeded normally.'
    : '';
}

export async function writeRawWithRetry(
  attemptWrite: () => void | Promise<unknown>,
  attempts = 20,
  delayMs = 500
): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await attemptWrite();
      return;
    } catch (error) {
      if (attempt >= attempts || !TRANSIENT_WRITE_ERROR.test(errorMessage(error))) {
        const hint = writeErrorHint(errorMessage(error));
        if (hint) {
          throw new Error(`${errorMessage(error)} ${hint}`, { cause: error });
        }
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

async function settleAfterFreshTable(
  native: NativeImagingApi,
  diskIndex: number,
  expectedEntries: number
): Promise<void> {
  if (typeof native.getPartitions === 'function') {
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      let visible: boolean;
      try {
        const parts = native.getPartitions(diskIndex);
        visible = Array.isArray(parts) && parts.length >= expectedEntries;
      } catch {
        // Layout query unavailable; rely on the fixed settle below.
        break;
      }
      if (visible) break;
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
  }
  await new Promise((resolve) => setTimeout(resolve, 800));
}

/**
 * Run the opt-in offline Windows hardware adaptation after a successful
 * restore. Never throws: a failed adaptation is reported on the restore
 * result (`hardwareAdapt.ok:false`) and in its warnings, while the restored
 * disk itself remains written and verified.
 */
async function runPostRestoreHardwareAdaptation(
  job: RestoreJob,
  native: NativeImagingApi,
  warnings: string[]
): Promise<HardwareAdaptResult | undefined> {
  if (!job.hardwareAdapt) return undefined;
  let result: HardwareAdaptResult;
  try {
    result = await adaptRestoredWindows({
      config: job.hardwareAdapt,
      targets: job.targets.map((t) => ({
        diskIndex: t.diskIndex,
        partitionIndex: t.partitionIndex,
        offset: t.offset,
        label: t.label
      })),
      native
    });
  } catch (error) {
    result = {
      ok: false,
      attempted: false,
      drivers: [],
      warnings: [],
      error: errorMessage(error)
    };
  }
  if (result.ok) {
    logger.info(
      `Hardware adaptation completed on ${result.windowsRoot ?? 'offline Windows'}: ` +
        `${result.drivers.length} driver source(s) applied.`
    );
  } else {
    const message = `Hardware adaptation failed: ${result.error ?? 'unknown error'}`;
    warnings.push(message);
    logger.warn(message);
  }
  return result;
}

/**
 * Restores partitions from a .opbs image to a target disk. Runs in the
 * elevated helper process.
 *
 * `nativeApi` is optional and injectable for testing.
 */
export async function runRestoreJob(
  jobPath: string,
  resultPath: string,
  progressPath: string,
  cancelPath: string,
  nativeApi?: NativeImagingApi,
  pipeClient?: PipeClient
): Promise<void> {
  const start = Date.now();
  const job = readAndConsumeJob<RestoreJob>(jobPath);
  applyProcessPriority(job.priority);
  const native: NativeImagingApi = nativeApi ?? loadNative<NativeImagingApi>();

  // Record that a restore has started, before anything is written. If this
  // machine does not come back cleanly — power cut, crash, someone closing
  // the console — the next start finds this marker and says so, instead of
  // leaving a person with an unexplained half-written disk. Cleared when the
  // run ends, whatever the outcome.
  //
  // Deliberately not acted on automatically: re-running a restore without a
  // person deciding is exactly what the invariants forbid.
  writeRestoreMarker({
    imagePath: job.imagePath,
    targetDiskIndex: job.targets[0]?.diskIndex,
    targetPartitions: job.targets.map((t) => t.partitionIndex)
  });

  // Macrium containers (.mrimgx / .mrimg) restore through their own reader
  // path — every block is decompressed and MD5-verified by the partition
  // reader instead of the .opbs frame/CRC machinery below.
  if (detectMacriumFormat(job.imagePath)) {
    try {
      await runMacriumRestoreJob(job, native, start, resultPath, progressPath, cancelPath, pipeClient);
    } finally {
      clearRestoreMarker();
    }
    return;
  }

  const warnings: string[] = [];
  const fsValidation: FsValidation[] = [];

  // Build-time warnings (disk-identity hints from the restore engine) are
  // reported on the final result alongside runtime warnings.
  warnings.push(...(job.warnings ?? []));

  // Chain: primary image first, then any deltas in order.
  const sources = [job.imagePath, ...(job.applyDeltas ?? [])];
  const infos = sources.map((p) => {
    try {
      return readImageInfo(p);
    } catch (error) {
      throw new Error(`Cannot read image ${p}: ${errorMessage(error)}`, { cause: error });
    }
  });

  // Each chain member was written with its own header salt, so keys are per
  // source: `sourceEncryption` (written by buildJob) carries one derivation
  // per member. `encryption` remains the fallback for jobs built by older
  // callers and single-image restores.
  const sourceKeys: Array<Buffer | undefined> = sources.map((sourcePath) => {
    const meta = job.sourceEncryption?.find((s) => s.imagePath === sourcePath) ?? job.encryption;
    if (!meta) return undefined;
    const sourceCipher = cipherFromMetadata(meta);
    return sourceCipher?.cipherId !== CIPHER_NONE ? sourceCipher.key : undefined;
  });

  // Fail fast if any source is encrypted but we have no key.
  for (let i = 0; i < infos.length; i++) {
    if (infos[i].header.cipherId !== CIPHER_NONE && !sourceKeys[i]) {
      fs.writeFileSync(
        resultPath,
        JSON.stringify({
          ok: false,
          error: `Image ${sources[i]} is encrypted; a passphrase is required`,
          imagePath: job.imagePath,
          totalBytes: 0,
          bytesWritten: 0,
          durationMs: Date.now() - start,
          blocksWritten: 0,
          targetsRestored: 0,
          verifiedBeforeWrite: false,
          warnings
        })
      );
      return;
    }
  }

  const selectedPartitions = new Set(job.targets.map((t) => t.partitionIndex));
  const usableBlocks = infos.flatMap((info) => info.blocks.filter((b) => selectedPartitions.has(b.partitionIndex)));
  const blockSize = infos[0].header.blockSize;
  const clearFreeSpace = job.clearFreeSpace !== false;

  // Blocks present anywhere in the chain, per partition — the complement of
  // this set is free space / incremental gaps that must be zeroed so data
  // written after the backup cannot survive the restore.
  const presentByPartition = new Map<number, Set<number>>();
  for (const info of infos) {
    for (const b of info.blocks) {
      let set = presentByPartition.get(b.partitionIndex);
      if (!set) {
        set = new Set();
        presentByPartition.set(b.partitionIndex, set);
      }
      set.add(b.blockIndex);
    }
  }

  let gapBytes = 0;
  if (clearFreeSpace) {
    for (const target of job.targets) {
      const partition = infos[0].partitions.find((p) => p.partitionIndex === target.partitionIndex);
      if (!partition) continue;
      const rangeSize = target.size ?? partition.size;
      const totalBlocks = Math.ceil(rangeSize / blockSize);
      const present = presentByPartition.get(target.partitionIndex) ?? new Set<number>();
      for (let i = 0; i < totalBlocks; i++) {
        if (!present.has(i)) {
          gapBytes += Math.min(blockSize, rangeSize - i * blockSize);
        }
      }
    }
  }

  // Multithreaded decompression pool. Only used when every source shares the
  // same compressed codec and the job asks for more than one thread; otherwise
  // the synchronous path runs.
  const sharedCompressionId = infos.every((info) => info.header.compressionId === infos[0].header.compressionId)
    ? infos[0].header.compressionId
    : null;
  const useDecompPool =
    sharedCompressionId !== null &&
    sharedCompressionId !== COMPRESSION_NONE &&
    typeof job.compressionThreads === 'number' &&
    job.compressionThreads > 1;
  const decompPool = useDecompPool
    ? new CompressionPool(job.compressionThreads!, 0, compressionTypeOf(sharedCompressionId!))
    : null;

  if (usableBlocks.length === 0) {
    fs.writeFileSync(
      resultPath,
      JSON.stringify({
        ok: false,
        error: 'The images contain no blocks for the requested partitions',
        imagePath: job.imagePath,
        totalBytes: 0,
        bytesWritten: 0,
        durationMs: Date.now() - start,
        blocksWritten: 0,
        targetsRestored: 0,
        verifiedBeforeWrite: false,
        warnings
      })
    );
    decompPool?.stop();
    return;
  }

  const imageBytes = usableBlocks.reduce((sum, b) => sum + b.rawSize, 0);
  const totalBytes = imageBytes + gapBytes;
  const progress: RestoreJobProgress = {
    phase: job.verifyBeforeWrite ? 'verifying' : 'reading-image',
    percent: 0,
    bytesDone: 0,
    totalBytes,
    speed: 0,
    currentPartition: '',
    createdAt: Date.now()
  };

  let lastProgressWrite = Date.now();

  const writeProgress = (phase: RestoreJobProgress['phase']): void => {
    progress.phase = phase;
    progress.percent =
      phase === 'completed'
        ? 100
        : progress.totalBytes > 0
          ? Math.min(99, (progress.bytesDone / progress.totalBytes) * 100)
          : 0;
    progress.createdAt = Date.now();
    lastProgressWrite = Date.now();
    // Send through pipe (primary) — real-time, no polling. Without this the
    // launcher's file fallback never runs (pipe IS connected) and the UI
    // never leaves "preparing 0%".
    pipeClient?.send({ type: 'progress', ...progress });
    try {
      fs.writeFileSync(progressPath, JSON.stringify(progress));
    } catch {
      /* best-effort */
    }
  };

  // Leave "preparing" immediately — the first real phase may be seconds away
  // (image reads) and the UI would otherwise sit at 0% with no signal.
  writeProgress(progress.phase);

  const isCancelled = (): boolean => fs.existsSync(cancelPath);

  let bytesWritten = 0;
  let blocksWritten = 0;
  let blocksSkippedDelta = 0;
  let freeBlocksSkippedDelta = 0;
  let freeBlocksCleared = 0;
  let targetsRestored = 0;
  let verifiedBeforeWrite = false;

  const writeRaw = async (devicePath: string, offset: bigint, data: Buffer, what: string): Promise<void> => {
    try {
      await writeRawWithRetry(() => {
        if (native.writeBlocksAsync) {
          return native.writeBlocksAsync(devicePath, offset, data);
        }
        native.writeBlocks(devicePath, offset, data);
        return undefined;
      });
    } catch (error) {
      throw new Error(`${what}: ${errorMessage(error)}`, { cause: error });
    }
  };

  try {
    // Integrity gate: verify every source that lacks the VERIFIED flag before
    // opening any target for writing.
    if (job.verifyBeforeWrite) {
      const unverified = infos
        .map((info, index) => ((info.header.flags & FLAG_VERIFIED) ? -1 : index))
        .filter((index) => index >= 0);
      if (unverified.length > 0) {
        progress.currentPartition = 'Verifying image';
        writeProgress('verifying');
        for (let n = 0; n < unverified.length; n++) {
          // Index into sources/infos with the ORIGINAL position — not the
          // filtered list — or a partially pre-verified chain verifies the
          // wrong file.
          const sourceIndex = unverified[n];
          progress.currentPartition = `Verifying image (${n + 1}/${unverified.length})`;
          writeProgress('verifying');
          const verified = await verifyImage(sources[sourceIndex], sourceKeys[sourceIndex]);
          if (!verified.ok) {
            throw new Error(
              `Image verification failed before restore (${path.basename(sources[sourceIndex])}): ${verified.error ?? 'unknown error'}`
            );
          }
        }
        verifiedBeforeWrite = true;
      }
    }

    // Dismount target volumes so ntfs.sys is not serving (or flushing back)
    // pre-restore metadata while we overwrite the physical disk. Called once
    // before writing and again after the fresh partition table has settled —
    // that is when Windows auto-mounts the new volumes, and a volume locked
    // by AUTOCHK/Explorer turns raw writes into ERROR_ACCESS_DENIED.
    const dismountTargets = (phase: string): void => {
      if (native.closeAllHandles) {
        native.closeAllHandles();
      }
      // Close image files this process may still hold open (the Macrium reader
      // caches fds per image for browse latency): an open handle anywhere in
      // the environment keeps the volume alive and blocks the exclusive lock.
      closeImageFds();
      if (native.lockAndDismountVolume && native.getVolumePath) {
        for (const target of job.targets) {
          // A file target (restore into a disk-image file) has no volume to lock.
          if (target.diskDevicePath) {
            try {
              if (fs.statSync(target.diskDevicePath).isFile()) continue;
            } catch {
              // Not statable: treat it as a device path.
            }
          }
          const volumePath = native.getVolumePath(target.diskIndex, target.offset);
          if (!volumePath) continue;
          const taken = native.lockAndDismountVolume(volumePath);
          // The native layer names the step that failed (open vs lock vs
          // dismount) and the Windows error code — field reports need that.
          const note = native.getLastLockNote?.() ?? '';
          if (!taken) {
            if (phase === 'before restore') {
              // Refuse to start: a raw write to a held volume dies partway
              // through and leaves the disk partially written. Fail here
              // instead — nothing has been touched yet.
              throw new Error(lockFailureMessage(target.label, volumePath, note));
            }
            warnings.push(
              `Could not dismount ${target.label} ${phase}${note ? ` (${note})` : ''}; eject and reinsert the drive (or reboot) if Explorer still shows stale files.`
            );
          } else if (note) {
            // Won the hard way (e.g. forced dismount after 10s in use) — say so
            // instead of pretending it was routine.
            warnings.push(`${target.label}: ${note}${lockNoteHint(note)}`);
          }
        }
      }
    };

    // Shrink-on-restore: compute the shrink plan (NTFS or FAT32) for every
    // target smaller than its captured partition BEFORE laying down the
    // partition table, so an infeasible shrink (below minimum, compressed/EFS
    // streams, dirty volume, bad clusters) fails fast without touching the
    // disk. The plan is applied after the data phase; unlike grow, a failed
    // shrink fails the restore.
    const shrinkPlans = new Map<number, { plan: AnyShrinkPlan; reader: ChainPartitionReader }>();
    for (const target of job.targets) {
      const partition = infos[0].partitions.find((p) => p.partitionIndex === target.partitionIndex);
      if (!partition || target.size === undefined || target.size >= partition.size) continue;
      const reader = new ChainPartitionReader(
        sources.map((imagePath, i) => ({ imagePath, info: infos[i] })),
        partition,
        sourceKeys
      );
      try {
        const isFat32 = detectFatType(reader.read(0, 512)) === 'FAT32';
        const plan = isExtVolume(reader)
          ? planExtShrink(reader, Math.floor(target.size / SECTOR_SIZE))
          : isFat32
            ? planFat32Shrink(reader, Math.floor(target.size / SECTOR_SIZE))
            : planNtfsShrink(reader, Math.floor(target.size / SECTOR_SIZE));
        shrinkPlans.set(target.partitionIndex, { plan, reader });
      } catch (error) {
        throw new Error(
          `Cannot shrink ${target.label} to ${target.size} bytes: ${errorMessage(error)}`,
          { cause: error }
        );
      }
    }

    // Linux has no volume lock to fall back on: refuse to write a disk that
    // hosts the running system, swap or anything mounted.
    if (process.platform !== 'win32') {
      const devices = new Set<string>();
      for (const target of job.targets) {
        if (target.diskDevicePath) devices.add(target.diskDevicePath);
      }
      if (devices.size === 0) {
        throw new Error(
          'Refusing to restore on this platform: the target device path is unknown, so it cannot be checked for safety.'
        );
      }
      for (const device of devices) {
        // Release OPBS's own read-only media scan mounts on the target disk
        // first (the rescue environment mounts everything it can read): they
        // are not a real "in use", but they would refuse every disk with a
        // readable filesystem. The image being restored stays mounted.
        try {
          const released = await releaseOwnMediaMounts(device, [job.imagePath, ...(job.applyDeltas ?? [])]);
          if (released.length > 0) {
            warnings.push(
              `Unmounted rescue media scans on the target disk before restoring: ${released.join(', ')}`
            );
          }
        } catch {
          /* best effort - the guard below still refuses if the disk stays busy */
        }
        const assessment = await checkLinuxRestoreTarget(device);
        if (!assessment.safe) {
          throw new Error(`Refusing to restore to ${device}: ${assessment.problems.join('; ')}`);
        }
      }
    }

    dismountTargets('before restore');

    // Dissimilar-hardware restore: lay down the new partition table (GPT with
    // protective MBR, or MBR) before writing any partition contents, so
    // headers, entry arrays and checksums exist on the target disk.
    if (job.writeTable && native.buildPartitionTable) {
      if (isCancelled()) {
        throw new CancelledError();
      }
      const tableDevicePath = job.targets[0].diskDevicePath || native.getPhysicalDrivePath(job.targets[0].diskIndex);
      progress.currentPartition = 'Writing partition table';
      writeProgress('writing');

      const lbaCount = BigInt(Math.floor(job.writeTable.diskSize / SECTOR_SIZE));
      const table = native.buildPartitionTable(
        job.writeTable.scheme,
        lbaCount,
        job.writeTable.entries,
        partitionTableOptions(job.writeTable)
      );
      for (const region of table.regions) {
        if (isCancelled()) {
          throw new CancelledError();
        }
        await writeRaw(
          tableDevicePath,
          BigInt(region.offset),
          Buffer.from(region.data),
          `Partition table write at ${region.offset}`
        );
      }
      // Same early rescan as runCloneJob: let Windows discover the fresh
      // (still empty) partitions now, so the post-job rescan does not trigger
      // arrival processing that asynchronously modifies restored content.
      if (native.updateDiskProperties) {
        native.updateDiskProperties(tableDevicePath);
      }
      await settleAfterFreshTable(native, job.targets[0].diskIndex, job.writeTable.entries.length);
      // The fresh partitions have just arrived: Windows may have auto-mounted
      // them, and an exclusive volume lock (AUTOCHK, Explorer) makes raw
      // writes fail with ERROR_ACCESS_DENIED. Dismount again before contents.
      dismountTargets('after partition-table write');
    }

    for (const target of job.targets) {
      if (isCancelled()) {
        throw new CancelledError();
      }

      const partition = infos[0].partitions.find((p) => p.partitionIndex === target.partitionIndex);
      if (!partition) {
        warnings.push(`Image has no partition ${target.partitionIndex}; skipping`);
        continue;
      }

      const devicePath = target.diskDevicePath || native.getPhysicalDrivePath(target.diskIndex);
      progress.currentPartition = target.label;
      writeProgress('writing');

      // Shrink-on-restore: blocks at/above the new boundary live outside the
      // smaller partition and are not written; the shrink apply step relocates
      // the used tail clusters down from the image afterwards.
      const shrinkBoundaryBytes =
        target.size !== undefined && target.size < partition.size ? target.size : undefined;

      // Destination-delta restore: `delta-exact` only needs byte comparisons
      // (done per block below). `delta-ntfs` additionally skips blocks whose
      // clusters are free in BOTH the image and the target NTFS $Bitmap, so
      // load both allocation maps once per target. Any failure here (non-NTFS
      // volume, unreadable metadata, fresh disk) falls back to exact byte
      // comparison and is reported as a warning; it never skips more.
      const restoreMode = parseRestoreDeltaMode(job.restoreMode);
      let ntfsFreeSkip = false;
      let imageNtfs: NtfsBitmapView | null = null;
      let targetNtfs: NtfsBitmapView | null = null;
      if (restoreMode === 'delta-ntfs') {
        try {
          const imageReader = new ChainPartitionReader(
            sources.map((imagePath, i) => ({ imagePath, info: infos[i] })),
            partition,
            sourceKeys
          );
          imageNtfs = readNtfsBitmap(imageReader, parseBootSector(imageReader));
        } catch (error) {
          warnings.push(
            `Delta NTFS: cannot read the image NTFS allocation map for ${target.label} (${errorMessage(error)}); ` +
              'comparing blocks byte-for-byte instead'
          );
        }
        try {
          const targetReader: PartitionReader = {
            size: target.size ?? partition.size,
            read: (offset: number, length: number) =>
              Buffer.from(native.readBlocks(devicePath, BigInt(target.offset) + BigInt(offset), BigInt(length)))
          };
          targetNtfs = readNtfsBitmap(targetReader, parseBootSector(targetReader));
        } catch (error) {
          warnings.push(
            `Delta NTFS: cannot read the target NTFS allocation map on ${target.label} (${errorMessage(error)}); ` +
              'comparing blocks byte-for-byte instead'
          );
        }
        ntfsFreeSkip = imageNtfs !== null && targetNtfs !== null;
      }

      // Apply each source in order; later sources (deltas) overwrite changed blocks.
      for (let s = 0; s < infos.length; s++) {
        const info = infos[s];
        // Each member decrypts with its own key (per-member header salts).
        const sourceKey = sourceKeys[s];
        const blocksForPartition = info.blocks.filter((b) => b.partitionIndex === target.partitionIndex);
        const useBlockPool = decompPool !== null && info.header.compressionId === sharedCompressionId;

        const writeBlock = async (block: { blockIndex: number; rawSize: number; rawCrc32: number }, raw: Buffer): Promise<void> => {
          if (raw.length !== block.rawSize) {
            throw new Error(
              `Decompressed size mismatch for ${target.label} block ${block.blockIndex} (${raw.length} != ${block.rawSize})`
            );
          }
          if (crc32(raw) !== block.rawCrc32) {
            throw new Error(`Raw data CRC mismatch for ${target.label} block ${block.blockIndex}`);
          }
          let buf = raw;
          if (shrinkBoundaryBytes !== undefined) {
            const blockStart = block.blockIndex * info.header.blockSize;
            if (blockStart >= shrinkBoundaryBytes) return;
            if (blockStart + raw.length > shrinkBoundaryBytes) {
              buf = raw.subarray(0, shrinkBoundaryBytes - blockStart);
            }
          }
          const blockOffset = block.blockIndex * info.header.blockSize;
          const writeOffset = BigInt(target.offset) + BigInt(blockOffset);
          if (restoreMode !== 'full') {
            const freeInBoth =
              ntfsFreeSkip && isBlockFreeInBothNtfs(imageNtfs, targetNtfs, blockOffset, buf.length);
            let skip = freeInBoth;
            if (!skip) {
              try {
                const targetRaw = Buffer.from(native.readBlocks(devicePath, writeOffset, BigInt(buf.length)));
                skip = !shouldWriteBlock(restoreMode, compareDeltaBlock(raw, targetRaw, false));
              } catch {
                /* unreadable target block: fall back to writing it */
              }
            }
            if (skip) {
              blocksSkippedDelta++;
              if (freeInBoth) freeBlocksSkippedDelta++;
              progress.bytesDone += buf.length;
              const skipElapsed = (Date.now() - start) / 1000;
              progress.speed = skipElapsed > 0 ? progress.bytesDone / skipElapsed : 0;
              if (Date.now() - lastProgressWrite > 100) writeProgress('writing');
              return;
            }
          }
          await writeRaw(devicePath, writeOffset, buf, `Write failed for ${target.label} block ${block.blockIndex} at ${writeOffset}`);

          blocksWritten++;
          bytesWritten += buf.length;
          progress.bytesDone += buf.length;
          const elapsedSec = (Date.now() - start) / 1000;
          progress.speed = elapsedSec > 0 ? progress.bytesDone / elapsedSec : 0;

          if (Date.now() - lastProgressWrite > 100) {
            writeProgress('writing');
          }
        };

        const inFlight: { block: { blockIndex: number; rawSize: number; rawCrc32: number }; promise?: Promise<Buffer> }[] =
          [];
        const windowSize = useBlockPool ? Math.max(2, decompPool!.threads * 4) : 1;

        for (const block of blocksForPartition) {
          if (isCancelled()) {
            throw new CancelledError();
          }

          if (useBlockPool) {
            const blockImagePath = block.volumeIndex != null ? resolveVolumePath(sources[s], block.volumeIndex) : sources[s];
            const frame = readFrameFromImage(blockImagePath, block.fileOffset, info.header.cipherId, sourceKey);
            inFlight.push({ block, promise: decompPool!.decompress(frame.comp) });
            while (inFlight.length >= windowSize) {
              const item = inFlight.shift()!;
              await writeBlock(item.block, await item.promise!);
            }
          } else {
            const blockImagePath = block.volumeIndex != null ? resolveVolumePath(sources[s], block.volumeIndex) : sources[s];
            const raw = readBlockDataFromImage(
              blockImagePath,
              block.fileOffset,
              info.header.compressionId,
              info.header.cipherId,
              sourceKey
            );
            await writeBlock(block, raw);
          }
        }

        for (const item of inFlight) {
          await writeBlock(item.block, await item.promise!);
        }
        inFlight.length = 0;
      }

      const capturedPartition = infos[0].partitions.find((p) => p.partitionIndex === target.partitionIndex)!;
      const rangeSize = target.size ?? capturedPartition.size;

      // Zero every block the image chain does not contain (used-blocks free
      // space and incremental gaps) so a file created after the backup cannot
      // survive on the restored volume.
      if (clearFreeSpace) {
        progress.currentPartition = `${target.label} — clearing free space`;
        writeProgress('writing');
        const present = presentByPartition.get(target.partitionIndex) ?? new Set<number>();
        const totalBlocks = Math.ceil(rangeSize / blockSize);
        let runStart = -1;

        const flushZeroRun = async (endExclusive: number): Promise<void> => {
          if (runStart < 0) return;
          const startBlock = runStart;
          runStart = -1;
          const startOffset = BigInt(target.offset) + BigInt(startBlock * blockSize);
          const byteLen = Math.min(rangeSize, endExclusive * blockSize) - startBlock * blockSize;
          if (byteLen <= 0) return;

          const chunkSize = Math.min(byteLen, 4 * 1024 * 1024);
          const zeroChunk = Buffer.alloc(chunkSize);
          let remaining = byteLen;
          let offset = startOffset;
          while (remaining > 0) {
            if (isCancelled()) {
              throw new CancelledError();
            }
            const n = Math.min(remaining, chunkSize);
            const buf = n === chunkSize ? zeroChunk : Buffer.alloc(n);
            await writeRaw(
              devicePath,
              offset,
              buf,
              `Free-space clear failed for ${target.label} at ${offset}`
            );
            bytesWritten += n;
            remaining -= n;
            offset += BigInt(n);
            progress.bytesDone += n;
            const elapsedSec = (Date.now() - start) / 1000;
            progress.speed = elapsedSec > 0 ? progress.bytesDone / elapsedSec : 0;
            if (Date.now() - lastProgressWrite > 100) {
              writeProgress('writing');
            }
          }
          freeBlocksCleared += endExclusive - startBlock;
        };

        for (let i = 0; i <= totalBlocks; i++) {
          if (isCancelled()) {
            throw new CancelledError();
          }
          // Blocks absent from the image normally get zeroed so later files
          // cannot survive. In delta-ntfs mode a block whose clusters are free
          // in both the image and target filesystems is left untouched instead
          // (that is the speedup); stale free-space bytes may remain.
          let needsClear = i < totalBlocks && !present.has(i);
          if (needsClear && ntfsFreeSkip) {
            const blockStart = i * blockSize;
            if (
              isBlockFreeInBothNtfs(
                imageNtfs,
                targetNtfs,
                blockStart,
                Math.min(blockSize, rangeSize - blockStart)
              )
            ) {
              needsClear = false;
              blocksSkippedDelta++;
              freeBlocksSkippedDelta++;
              progress.bytesDone += Math.min(blockSize, rangeSize - blockStart);
            }
          }
          if (needsClear) {
            if (runStart < 0) runStart = i;
          } else if (runStart >= 0) {
            await flushZeroRun(i);
          }
        }
        if (runStart >= 0) {
          await flushZeroRun(totalBlocks);
        }
        const elapsedSec = (Date.now() - start) / 1000;
        progress.speed = elapsedSec > 0 ? progress.bytesDone / elapsedSec : 0;
        progress.currentPartition = target.label;
      }

      // Filesystem grow-on-restore: when the target is explicitly larger than
      // the captured partition, extend the NTFS volume to the new size after
      // the partition data has been written. Unsupported layouts/filesystems
      // are reported as warnings and never fail the restore.
      if (target.size !== undefined && target.size > capturedPartition.size) {
        if (isCancelled()) {
          throw new CancelledError();
        }
        try {
          // XFS needs random access to the last AG's headers and btree roots;
          // NTFS uses the leading metadata bytes only.
          const growReader = new ChainPartitionReader(
            sources.map((imagePath, i) => ({ imagePath, info: infos[i] })),
            capturedPartition,
            sourceKeys
          );
          const metadata =
            readGrowMetadataPrefix(growReader) ??
            readPartitionMetadata(sources, infos, target.partitionIndex, MAX_METADATA_BYTES, sourceKeys);
          const plan = planFilesystemGrow(growReader, metadata, Math.floor(target.size / SECTOR_SIZE));
          for (const region of plan.regions) {
            if (isCancelled()) {
              throw new CancelledError();
            }
            await writeRaw(
              devicePath,
              BigInt(target.offset + region.relativeOffset),
              region.data,
              `Filesystem grow write failed on ${target.label}`
            );
          }
          warnings.push(
            `Grew filesystem on ${target.label} from ${capturedPartition.size} to ${target.size} bytes ` +
              `(${plan.description})`
          );
        } catch (error) {
          warnings.push(`Could not grow filesystem on ${target.label} to ${target.size} bytes: ${errorMessage(error)}`);
        }
      } else if (target.size !== undefined && target.size < capturedPartition.size) {
        // Shrink-on-restore (NTFS or FAT32): the plan was computed (and
        // validated) before the partition table was written, so an infeasible
        // shrink already failed fast. Apply order is crash-safe: boot sector
        // first (the volume never advertises a size larger than the
        // partition), then the relocated data clusters, then the filesystem
        // metadata (MFT/$Bitmap for NTFS, FAT/directory entries/FSInfo for
        // FAT32). Unlike grow, a failed shrink fails the restore.
        const shrink = shrinkPlans.get(target.partitionIndex);
        if (!shrink) {
          throw new Error(`Internal: missing shrink plan for ${target.label}`);
        }
        const { plan, reader } = shrink;
        if (isCancelled()) {
          throw new CancelledError();
        }
        if (isExtShrinkPlan(plan)) {
          // ext2/3/4: metadata regions only (no relocation); the primary
          // superblock is the last region in the plan.
          for (const region of plan.regions) {
            if (isCancelled()) {
              throw new CancelledError();
            }
            await writeRaw(
              devicePath,
              BigInt(target.offset) + BigInt(region.relativeOffset),
              region.data,
              `Shrink ext metadata write failed on ${target.label}`
            );
          }
          warnings.push(
            `Shrank filesystem on ${target.label} from ${capturedPartition.size} to ${target.size} bytes ` +
              `(${plan.oldBlocks} -> ${plan.newBlocks} blocks)`
          );
        } else {
          // 1. Boot sector. NTFS keeps a backup at the new last sector; FAT32
          //    keeps one at a fixed BPB slot inside the retained metadata area.
          await writeRaw(
            devicePath,
            BigInt(target.offset),
            plan.bootSector,
            `Shrink boot-sector write failed on ${target.label}`
          );
          if ('backupBootRegion' in plan) {
            if (plan.backupBootRegion) {
              await writeRaw(
                devicePath,
                BigInt(target.offset) + BigInt(plan.backupBootRegion.relativeOffset),
                plan.bootSector,
                `Shrink backup boot-sector write failed on ${target.label}`
              );
            }
          } else {
            await writeRaw(
              devicePath,
              BigInt(target.offset) + BigInt((plan.newTotalSectors - 1) * SECTOR_SIZE),
              plan.bootSector,
              `Shrink backup boot-sector write failed on ${target.label}`
            );
          }
          // 2. Relocate data clusters that lived at/above the old boundary down
          //    into their planned destinations, reading each from the image chain
          //    (the data phase skipped them, so the image is the only source).
          //    NTFS runs are LCN-based; FAT32 carries explicit partition-relative
          //    offsets because its clusters start after the metadata area.
          for (const move of plan.moves) {
            if (isCancelled()) {
              throw new CancelledError();
            }
            const srcOffset = 'srcOffset' in move ? move.srcOffset : move.srcCluster * plan.clusterSize;
            const dstOffset = 'dstOffset' in move ? move.dstOffset : move.dstCluster * plan.clusterSize;
            const bytes = reader.read(srcOffset, move.clusterCount * plan.clusterSize);
            await writeRaw(
              devicePath,
              BigInt(target.offset) + BigInt(dstOffset),
              bytes,
              `Shrink relocation write failed on ${target.label} (LCN ${move.srcCluster} -> ${move.dstCluster})`
            );
            bytesWritten += bytes.length;
            progress.bytesDone += bytes.length;
            const elapsedSec = (Date.now() - start) / 1000;
            progress.speed = elapsedSec > 0 ? progress.bytesDone / elapsedSec : 0;
            if (Date.now() - lastProgressWrite > 100) {
              writeProgress('writing');
            }
          }
          // 3. Metadata: FAT32 re-links the FAT and patches moved directory
          //    entries + FSInfo; NTFS patches MFT runlists and the $Bitmap.
          if ('fatRegions' in plan) {
            for (const patch of plan.dirPatches) {
              if (isCancelled()) {
                throw new CancelledError();
              }
              await writeRaw(
                devicePath,
                BigInt(target.offset) + BigInt(patch.relativeOffset),
                patch.data,
                `Shrink directory patch write failed on ${target.label}`
              );
            }
            for (const region of plan.fatRegions) {
              if (isCancelled()) {
                throw new CancelledError();
              }
              await writeRaw(
                devicePath,
                BigInt(target.offset) + BigInt(region.relativeOffset),
                region.data,
                `Shrink FAT write failed on ${target.label}`
              );
            }
            if (plan.fsInfoRegion) {
              if (isCancelled()) {
                throw new CancelledError();
              }
              await writeRaw(
                devicePath,
                BigInt(target.offset) + BigInt(plan.fsInfoRegion.relativeOffset),
                plan.fsInfoRegion.data,
                `Shrink FSInfo write failed on ${target.label}`
              );
            }
          } else {
            for (const patch of plan.recordPatches) {
              if (isCancelled()) {
                throw new CancelledError();
              }
              await writeRaw(
                devicePath,
                BigInt(target.offset) + BigInt(patch.relativeOffset),
                patch.data,
                `Shrink MFT patch write failed on ${target.label} (record ${patch.recordNumber})`
              );
            }
            for (const region of plan.bitmapRegions) {
              if (isCancelled()) {
                throw new CancelledError();
              }
              await writeRaw(
                devicePath,
                BigInt(target.offset) + BigInt(region.relativeOffset),
                region.data,
                `Shrink $Bitmap write failed on ${target.label}`
              );
            }
          }
          warnings.push(
            `Shrank filesystem on ${target.label} from ${capturedPartition.size} to ${target.size} bytes ` +
              `(${plan.oldTotalClusters} -> ${plan.newTotalClusters} clusters, ${plan.moves.length} relocation(s), ` +
              `${plan.relocatedBytes} bytes moved)`
          );
        }
      }

      targetsRestored++;

      // Post-restore CRC verify: read back every restored block from the target
      // disk and compare its CRC against the image's stored CRC. Catches silent
      // disk write failures that the write-time CRC check cannot detect (e.g.
      // firmware bugs, controller corruption, bad sectors that accepted the write
      // but returned garbage on read-back).
      if (job.verifyAfterRestore) {
        if (isCancelled()) {
          throw new CancelledError();
        }
        writeProgress('verifying');
        let verifyErrors = 0;
        // Collect all blocks for this target across all sources in the chain.
        // Later sources override earlier ones for the same blockIndex.
        const blockMap = new Map<number, { rawSize: number; rawCrc32: number }>();
        for (const src of infos) {
          for (const b of src.blocks) {
            if (b.partitionIndex === target.partitionIndex) {
              blockMap.set(b.blockIndex, { rawSize: b.rawSize, rawCrc32: b.rawCrc32 });
            }
          }
        }
        const blockSize = infos[0].header.blockSize;
        for (const [blockIndex, block] of blockMap) {
          if (isCancelled()) {
            throw new CancelledError();
          }
          const readOffset = BigInt(target.offset) + BigInt(blockIndex * blockSize);
          try {
            const readBack = native.readBlocksAsync
              ? await native.readBlocksAsync(devicePath, readOffset, BigInt(block.rawSize))
              : Buffer.from(native.readBlocks(devicePath, readOffset, BigInt(block.rawSize)));
            if (crc32(readBack) !== block.rawCrc32) {
              warnings.push(
                `Post-restore CRC mismatch on ${target.label} block ${blockIndex} ` +
                `(expected 0x${block.rawCrc32.toString(16)}, got 0x${crc32(readBack).toString(16)})`
              );
              verifyErrors++;
            }
          } catch (error) {
            warnings.push(
              `Post-restore read-back failed for ${target.label} block ${blockIndex}: ${errorMessage(error)}`
            );
            verifyErrors++;
          }
        }
        if (verifyErrors > 0) {
          warnings.push(`Post-restore verify: ${verifyErrors} block(s) failed CRC check on ${target.label}`);
        }
      }

      // Restore drill: read back the written filesystem and validate the boot
      // sector / $MFT. Failures land in the drill result (not here) so the
      // physical restore outcome stays accurate.
      if (job.validateAfterWrite) {
        if (isCancelled()) {
          throw new CancelledError();
        }
        const check = validateRestoredFilesystem(
          { readBlocks: native.readBlocks, getPhysicalDrivePath: native.getPhysicalDrivePath },
          devicePath,
          {
            partitionIndex: target.partitionIndex,
            label: target.label,
            offset: target.offset,
            capturedSize: capturedPartition.size
          }
        );
        fsValidation.push(check);
        // The dirty flag is a property of the image, not of our write: a
        // capture of a mounted volume always has it set. Say so before the
        // user meets "Restart to repair drive errors" at first boot and
        // assumes the restore broke their disk (field report 2026-11-02).
        if (check.checks.volumeDirty === true) {
          warnings.push(dirtyVolumeWarning(target.label));
        }
        writeProgress('writing');
      }
    }

    if (freeBlocksCleared > 0) {
      // Routine, not a problem: clearFreeSpace is on by default and this is
      // what it does. Phrased so nobody reads it as damage (field report
      // 2026-11-01: a tester ran a whole second restore just to re-read it).
      warnings.push(
        `Free space cleared on the target: ${freeBlocksCleared} block(s) absent from the image were zeroed, ` +
          `so files created after this backup cannot survive the restore (clearFreeSpace). This is expected.`
      );
    }

    let hardwareAdapt: HardwareAdaptResult | undefined;
    if (job.hardwareAdapt) {
      writeProgress('writing');
      hardwareAdapt = await runPostRestoreHardwareAdaptation(job, native, warnings);
    }

    if (blocksSkippedDelta > 0) {
      const unchanged = blocksSkippedDelta - freeBlocksSkippedDelta;
      const detail = [
        unchanged > 0 ? `${unchanged} unchanged` : '',
        freeBlocksSkippedDelta > 0 ? `${freeBlocksSkippedDelta} free in both filesystems` : ''
      ]
        .filter(Boolean)
        .join(', ');
      warnings.push(`Delta restore skipped ${blocksSkippedDelta} block(s) (${detail})`);
    }

    writeProgress('completed');

    const result: RestoreJobResult = {
      ok: true,
      imagePath: job.imagePath,
      totalBytes,
      bytesWritten,
      durationMs: Date.now() - start,
      blocksWritten,
      targetsRestored,
      verifiedBeforeWrite,
      warnings,
      freeBlocksCleared: freeBlocksCleared > 0 ? freeBlocksCleared : undefined,
      fsValidation: fsValidation.length > 0 ? fsValidation : undefined,
      drill:
        job.validateAfterWrite && fsValidation.length > 0
          ? {
              ok: fsValidation.every((c) => c.ok),
              failures: fsValidation.filter((c) => !c.ok).map((c) => `${c.label}: ${c.error ?? 'validation failed'}`)
            }
          : undefined,
      ...(job.sourceConsistency ? { sourceConsistency: job.sourceConsistency } : {}),
      ...(hardwareAdapt ? { hardwareAdapt } : {})
    };
    fs.writeFileSync(resultPath, JSON.stringify(result));
  } catch (error) {
    const cancelled = error instanceof CancelledError;
    const result: RestoreJobResult = {
      ok: false,
      error: cancelled ? 'Restore cancelled by user' : errorMessage(error),
      cancelled,
      imagePath: job.imagePath,
      totalBytes,
      bytesWritten,
      durationMs: Date.now() - start,
      blocksWritten,
      targetsRestored,
      verifiedBeforeWrite,
      warnings,
      freeBlocksCleared: freeBlocksCleared > 0 ? freeBlocksCleared : undefined,
      fsValidation: fsValidation.length > 0 ? fsValidation : undefined,
      ...(job.sourceConsistency ? { sourceConsistency: job.sourceConsistency } : {})
    };
    fs.writeFileSync(resultPath, JSON.stringify(result));
  } finally {
    // The run ended in some way — success, failure or cancellation. Only an
    // *interrupted* run leaves the marker behind.
    clearRestoreMarker();
    try {
      native.releaseLockedVolumes?.();
    } catch {
      /* best-effort unlock */
    }
    try {
      if (native.updateDiskProperties && job.targets.length > 0) {
        const devicePath = job.targets[0].diskDevicePath || native.getPhysicalDrivePath(job.targets[0].diskIndex);
        native.updateDiskProperties(devicePath);
      }
    } catch {
      /* best-effort re-read of the partition table */
    }
    try {
      native.closeAllHandles?.();
    } catch {
      /* best-effort handle cleanup */
    }
    try {
      decompPool?.stop();
    } catch {
      /* best-effort cleanup */
    }
  }
}

/**
 * Restore a Macrium Reflect image (`.mrimgx` / `.mrimg`) onto a target disk.
 *
 * The per-partition Macrium readers decompress and MD5-verify every block, so
 * this path streams partition bytes to the target in 4 MiB chunks instead of
 * walking `.opbs` frames: unallocated regions arrive as zeroes from the
 * reader, the same dismount / fresh-table / grow / drill machinery as an
 * `.opbs` restore is reused, and an optional post-restore pass reads every
 * block back and compares it against the MD5 stored in the image index.
 * Runs in the elevated helper process.
 */
async function runMacriumRestoreJob(
  job: RestoreJob,
  native: NativeImagingApi,
  start: number,
  resultPath: string,
  progressPath: string,
  cancelPath: string,
  pipeClient?: PipeClient
): Promise<void> {
  const warnings: string[] = [...(job.warnings ?? [])];
  const fsValidation: FsValidation[] = [];

  const writeResult = (result: RestoreJobResult): void => {
    fs.writeFileSync(resultPath, JSON.stringify(result));
  };
  const failBeforeWrite = (error: string): void => {
    writeResult({
      ok: false,
      error,
      imagePath: job.imagePath,
      totalBytes: 0,
      bytesWritten: 0,
      durationMs: Date.now() - start,
      blocksWritten: 0,
      targetsRestored: 0,
      verifiedBeforeWrite: false,
      warnings
    });
  };

  // Destination-delta restore compares .opbs blocks directly; Macrium
  // containers have their own reader and are refused rather than silently
  // doing a full restore.
  if (parseRestoreDeltaMode(job.restoreMode) !== 'full') {
    failBeforeWrite('Delta restore is only supported for OPBS images, not Macrium containers');
    return;
  }

  // Parse and gate the container before touching any target: refusals
  // (encrypted / split / delta / file-and-folder) and unreadable files must
  // surface as a clean job result, not an escaped exception.
  let info: MacriumImageInfo;
  try {
    // The helper receives derived key material (never the passphrase) for a
    // password-protected Reflect X image.
    const unlock = job.macriumKey
      ? { key: job.macriumKey.key, aes: job.macriumKey.aes as MacriumAesVariant }
      : undefined;
    info = readMacriumImage(job.imagePath, unlock);
    const refusal = macriumRestoreRefusal(info);
    if (refusal) {
      failBeforeWrite(refusal);
      return;
    }
  } catch (error) {
    failBeforeWrite(`Cannot read image ${job.imagePath}: ${errorMessage(error)}`);
    return;
  }

  interface TargetPlan {
    target: RestoreTarget;
    part: MacriumPartitionInfo;
    reader: PartitionReader;
    /** Captured partition bytes to write (data region ∩ partition extent). */
    writeLen: number;
    /** Partition extent on disk; grow-on-restore compares against this. */
    capturedSize: number;
  }
  const plans: TargetPlan[] = [];
  try {
    for (const target of job.targets) {
      const part = info.partitions[target.partitionIndex];
      if (!part) {
        warnings.push(`Image has no partition ${target.partitionIndex}; skipping`);
        continue;
      }
      const reader = openMacriumPartitionReader(info, target.partitionIndex);
      const capturedSize = macriumPartitionSize(part);
      plans.push({
        target,
        part,
        reader,
        writeLen: Math.min(part.blockCount * part.blockSize, capturedSize),
        capturedSize
      });
    }
  } catch (error) {
    failBeforeWrite(errorMessage(error));
    return;
  }

  const clearFreeSpace = job.clearFreeSpace !== false;
  let totalBytes = 0;
  for (const plan of plans) {
    const tailEnd = Math.max(plan.target.size ?? plan.capturedSize, plan.writeLen);
    totalBytes += plan.writeLen + (clearFreeSpace ? Math.max(0, tailEnd - plan.writeLen) : 0);
  }
  if (totalBytes <= 0) {
    failBeforeWrite('The images contain no blocks for the requested partitions');
    return;
  }

  const progress: RestoreJobProgress = {
    phase: 'writing',
    percent: 0,
    bytesDone: 0,
    totalBytes,
    speed: 0,
    currentPartition: '',
    createdAt: Date.now()
  };
  let lastProgressWrite = Date.now();

  const writeProgress = (phase: RestoreJobProgress['phase']): void => {
    progress.phase = phase;
    progress.percent =
      phase === 'completed'
        ? 100
        : progress.totalBytes > 0
          ? Math.min(99, (progress.bytesDone / progress.totalBytes) * 100)
          : 0;
    progress.createdAt = Date.now();
    lastProgressWrite = Date.now();
    pipeClient?.send({ type: 'progress', ...progress });
    try {
      fs.writeFileSync(progressPath, JSON.stringify(progress));
    } catch {
      /* best-effort */
    }
  };
  writeProgress(progress.phase);

  const isCancelled = (): boolean => fs.existsSync(cancelPath);

  let bytesWritten = 0;
  let blocksWritten = 0;
  let targetsRestored = 0;

  const writeRaw = async (devicePath: string, offset: bigint, data: Buffer, what: string): Promise<void> => {
    try {
      await writeRawWithRetry(() => {
        if (native.writeBlocksAsync) {
          return native.writeBlocksAsync(devicePath, offset, data);
        }
        native.writeBlocks(devicePath, offset, data);
        return undefined;
      });
    } catch (error) {
      throw new Error(`${what}: ${errorMessage(error)}`, { cause: error });
    }
  };

  const bumpProgress = (): void => {
    const elapsedSec = (Date.now() - start) / 1000;
    progress.speed = elapsedSec > 0 ? progress.bytesDone / elapsedSec : 0;
    if (Date.now() - lastProgressWrite > 100) {
      writeProgress('writing');
    }
  };

  try {
    // Dismount target volumes so ntfs.sys is not serving (or flushing back)
    // pre-restore metadata while we overwrite the physical disk.
    const dismountTargets = (phase: string): void => {
      if (native.closeAllHandles) {
        native.closeAllHandles();
      }
      // Close image files this process may still hold open (the Macrium reader
      // caches fds per image for browse latency): an open handle anywhere in
      // the environment keeps the volume alive and blocks the exclusive lock.
      closeImageFds();
      if (native.lockAndDismountVolume && native.getVolumePath) {
        for (const target of job.targets) {
          // A file target (restore into a disk-image file) has no volume to lock.
          if (target.diskDevicePath) {
            try {
              if (fs.statSync(target.diskDevicePath).isFile()) continue;
            } catch {
              // Not statable: treat it as a device path.
            }
          }
          const volumePath = native.getVolumePath(target.diskIndex, target.offset);
          if (!volumePath) continue;
          const taken = native.lockAndDismountVolume(volumePath);
          // The native layer names the step that failed (open vs lock vs
          // dismount) and the Windows error code — field reports need that.
          const note = native.getLastLockNote?.() ?? '';
          if (!taken) {
            if (phase === 'before restore') {
              // Refuse to start: a raw write to a held volume dies partway
              // through and leaves the disk partially written. Fail here
              // instead — nothing has been touched yet.
              throw new Error(lockFailureMessage(target.label, volumePath, note));
            }
            warnings.push(
              `Could not dismount ${target.label} ${phase}${note ? ` (${note})` : ''}; eject and reinsert the drive (or reboot) if Explorer still shows stale files.`
            );
          } else if (note) {
            // Won the hard way (e.g. forced dismount after 10s in use) — say so
            // instead of pretending it was routine.
            warnings.push(`${target.label}: ${note}${lockNoteHint(note)}`);
          }
        }
      }
    };
    // Linux has no volume lock to fall back on: refuse to write a disk that
    // hosts the running system, swap or anything mounted.
    if (process.platform !== 'win32') {
      const devices = new Set<string>();
      for (const target of job.targets) {
        if (target.diskDevicePath) devices.add(target.diskDevicePath);
      }
      if (devices.size === 0) {
        throw new Error(
          'Refusing to restore on this platform: the target device path is unknown, so it cannot be checked for safety.'
        );
      }
      for (const device of devices) {
        // Release OPBS's own read-only media scan mounts on the target disk
        // first (the rescue environment mounts everything it can read): they
        // are not a real "in use", but they would refuse every disk with a
        // readable filesystem. The image being restored stays mounted.
        try {
          const released = await releaseOwnMediaMounts(device, [job.imagePath, ...(job.applyDeltas ?? [])]);
          if (released.length > 0) {
            warnings.push(
              `Unmounted rescue media scans on the target disk before restoring: ${released.join(', ')}`
            );
          }
        } catch {
          /* best effort - the guard below still refuses if the disk stays busy */
        }
        const assessment = await checkLinuxRestoreTarget(device);
        if (!assessment.safe) {
          throw new Error(`Refusing to restore to ${device}: ${assessment.problems.join('; ')}`);
        }
      }
    }

    dismountTargets('before restore');

    // Dissimilar-hardware restore: lay down the new partition table before
    // writing any partition contents, same as an .opbs restore.
    if (job.writeTable && native.buildPartitionTable) {
      if (isCancelled()) {
        throw new CancelledError();
      }
      const tableDevicePath = job.targets[0].diskDevicePath || native.getPhysicalDrivePath(job.targets[0].diskIndex);
      progress.currentPartition = 'Writing partition table';
      writeProgress('writing');

      const lbaCount = BigInt(Math.floor(job.writeTable.diskSize / SECTOR_SIZE));
      const table = native.buildPartitionTable(
        job.writeTable.scheme,
        lbaCount,
        job.writeTable.entries,
        partitionTableOptions(job.writeTable)
      );
      for (const region of table.regions) {
        if (isCancelled()) {
          throw new CancelledError();
        }
        await writeRaw(
          tableDevicePath,
          BigInt(region.offset),
          Buffer.from(region.data),
          `Partition table write at ${region.offset}`
        );
      }
      if (native.updateDiskProperties) {
        native.updateDiskProperties(tableDevicePath);
      }
      await settleAfterFreshTable(native, job.targets[0].diskIndex, job.writeTable.entries.length);
      dismountTargets('after partition-table write');
    }

    for (const plan of plans) {
      const { target, part, reader, writeLen, capturedSize } = plan;
      if (isCancelled()) {
        throw new CancelledError();
      }

      const devicePath = target.diskDevicePath || native.getPhysicalDrivePath(target.diskIndex);
      progress.currentPartition = target.label;
      writeProgress('writing');

      // Stream the captured partition data; the reader decompresses and
      // MD5-verifies every block it hands back.
      const CHUNK = 4 * 1024 * 1024;
      let pos = 0;
      while (pos < writeLen) {
        if (isCancelled()) {
          throw new CancelledError();
        }
        const buf = reader.read(pos, Math.min(CHUNK, writeLen - pos));
        const writeOffset = BigInt(target.offset) + BigInt(pos);
        await writeRaw(devicePath, writeOffset, buf, `Write failed for ${target.label} at ${writeOffset}`);
        bytesWritten += buf.length;
        blocksWritten += Math.ceil(buf.length / part.blockSize);
        progress.bytesDone += buf.length;
        bumpProgress();
        pos += buf.length;
      }

      // Zero the part of the target range the image never captured (block
      // padding, grow headroom) so data left behind on the target cannot
      // survive. Unallocated regions inside the data block range are already
      // written as zeroes by the reader.
      const tailEnd = Math.max(target.size ?? capturedSize, writeLen);
      if (clearFreeSpace && tailEnd > writeLen) {
        progress.currentPartition = `${target.label} — clearing free space`;
        writeProgress('writing');
        const zeroChunk = Buffer.alloc(Math.min(CHUNK, tailEnd - writeLen));
        let zeroPos = writeLen;
        while (zeroPos < tailEnd) {
          if (isCancelled()) {
            throw new CancelledError();
          }
          const n = Math.min(zeroChunk.length, tailEnd - zeroPos);
          const buf = n === zeroChunk.length ? zeroChunk : Buffer.alloc(n);
          const writeOffset = BigInt(target.offset) + BigInt(zeroPos);
          await writeRaw(devicePath, writeOffset, buf, `Free-space clear failed for ${target.label} at ${writeOffset}`);
          bytesWritten += n;
          progress.bytesDone += n;
          bumpProgress();
          zeroPos += n;
        }
        progress.currentPartition = target.label;
      }

      // Filesystem grow-on-restore: when the target is explicitly larger than
      // the captured partition, extend the NTFS volume after the data lands.
      // Unsupported layouts/filesystems become warnings, never failures.
      if (target.size !== undefined && target.size > capturedSize) {
        if (isCancelled()) {
          throw new CancelledError();
        }
        try {
          const metadata =
            readGrowMetadataPrefix(reader) ?? reader.read(0, Math.min(MAX_METADATA_BYTES, writeLen));
          const growPlan = planFilesystemGrow(reader, metadata, Math.floor(target.size / SECTOR_SIZE));
          for (const region of growPlan.regions) {
            if (isCancelled()) {
              throw new CancelledError();
            }
            await writeRaw(
              devicePath,
              BigInt(target.offset + region.relativeOffset),
              region.data,
              `Filesystem grow write failed on ${target.label}`
            );
          }
          warnings.push(
            `Grew filesystem on ${target.label} from ${capturedSize} to ${target.size} bytes ` +
              `(${growPlan.description})`
          );
        } catch (error) {
          warnings.push(`Could not grow filesystem on ${target.label} to ${target.size} bytes: ${errorMessage(error)}`);
        }
      }

      targetsRestored++;

      // Post-restore MD5 verify: read every written block back from the
      // target disk and compare it against the hash in the image index.
      if (job.verifyAfterRestore) {
        if (isCancelled()) {
          throw new CancelledError();
        }
        writeProgress('verifying');
        let verifyErrors = 0;
        for (let i = 0; i < part.blockCount; i++) {
          if (isCancelled()) {
            throw new CancelledError();
          }
          const blockStart = i * part.blockSize;
          if (blockStart >= writeLen) break;
          const blockLen = Math.min(part.blockSize, writeLen - blockStart);
          const el = part.blocks[i];
          if (!el || el.storedLength === 0 || el.filePosition < 0) continue;
          if (blockLen !== part.blockSize) break; // partial trailing block: no full-block hash to compare
          try {
            const readOffset = BigInt(target.offset) + BigInt(blockStart);
            const readBack = native.readBlocksAsync
              ? await native.readBlocksAsync(devicePath, readOffset, BigInt(blockLen))
              : Buffer.from(native.readBlocks(devicePath, readOffset, BigInt(blockLen)));
            const digest = createHash('md5').update(readBack).digest();
            if (!digest.equals(el.md5)) {
              warnings.push(`Post-restore MD5 mismatch on ${target.label} block ${i}`);
              verifyErrors++;
            }
          } catch (error) {
            warnings.push(`Post-restore read-back failed for ${target.label} block ${i}: ${errorMessage(error)}`);
            verifyErrors++;
          }
        }
        if (verifyErrors > 0) {
          warnings.push(`Post-restore verify: ${verifyErrors} block(s) failed MD5 check on ${target.label}`);
        }
        writeProgress('writing');
      }

      // Restore drill: read back the written filesystem and validate the boot
      // sector / $MFT. Failures land in the drill result, not the job result.
      if (job.validateAfterWrite) {
        if (isCancelled()) {
          throw new CancelledError();
        }
        const check = validateRestoredFilesystem(
          { readBlocks: native.readBlocks, getPhysicalDrivePath: native.getPhysicalDrivePath },
          devicePath,
          {
            partitionIndex: target.partitionIndex,
            label: target.label,
            offset: target.offset,
            capturedSize
          }
        );
        fsValidation.push(check);
        writeProgress('writing');
      }
    }

    let hardwareAdapt: HardwareAdaptResult | undefined;
    if (job.hardwareAdapt) {
      writeProgress('writing');
      hardwareAdapt = await runPostRestoreHardwareAdaptation(job, native, warnings);
    }

    writeProgress('completed');

    writeResult({
      ok: true,
      imagePath: job.imagePath,
      totalBytes,
      bytesWritten,
      durationMs: Date.now() - start,
      blocksWritten,
      targetsRestored,
      verifiedBeforeWrite: false,
      warnings,
      fsValidation: fsValidation.length > 0 ? fsValidation : undefined,
      drill:
        job.validateAfterWrite && fsValidation.length > 0
          ? {
              ok: fsValidation.every((c) => c.ok),
              failures: fsValidation.filter((c) => !c.ok).map((c) => `${c.label}: ${c.error ?? 'validation failed'}`)
            }
          : undefined,
      ...(job.sourceConsistency ? { sourceConsistency: job.sourceConsistency } : {}),
      ...(hardwareAdapt ? { hardwareAdapt } : {})
    });
  } catch (error) {
    const cancelled = error instanceof CancelledError;
    writeResult({
      ok: false,
      error: cancelled ? 'Restore cancelled by user' : errorMessage(error),
      cancelled,
      imagePath: job.imagePath,
      totalBytes,
      bytesWritten,
      durationMs: Date.now() - start,
      blocksWritten,
      targetsRestored,
      verifiedBeforeWrite: false,
      warnings,
      fsValidation: fsValidation.length > 0 ? fsValidation : undefined,
      ...(job.sourceConsistency ? { sourceConsistency: job.sourceConsistency } : {})
    });
  } finally {
    try {
      native.releaseLockedVolumes?.();
    } catch {
      /* best-effort unlock */
    }
    try {
      if (native.updateDiskProperties && job.targets.length > 0) {
        const devicePath = job.targets[0].diskDevicePath || native.getPhysicalDrivePath(job.targets[0].diskIndex);
        native.updateDiskProperties(devicePath);
      }
    } catch {
      /* best-effort re-read of the partition table */
    }
    try {
      native.closeAllHandles?.();
    } catch {
      /* best-effort handle cleanup */
    }
  }
}

/**
 * A disk-to-disk clone: reads selected live partitions and writes them straight
 * onto a target disk (optionally laying a fresh partition table first). Runs in
 * the elevated helper process.
 *
 * `nativeApi` is optional and injectable for testing.
 */
export async function runCloneJob(
  jobPath: string,
  resultPath: string,
  progressPath: string,
  cancelPath: string,
  nativeApi?: NativeImagingApi,
  pipeClient?: PipeClient
): Promise<void> {
  const start = Date.now();
  let job: CloneJob;
  let native: NativeImagingApi;
  try {
    job = readAndConsumeJob<CloneJob>(jobPath);
    native = nativeApi ?? loadNative<NativeImagingApi>();
  } catch (error) {
    // Everything before the main body's own try/catch below used to be
    // unguarded: loading the native addon or the job file could throw and the
    // exception escaped runBackupJob up to runAsHelper, which exits without
    // ever writing job result.json. The parent then polled fruitlessly for
    // 45 s and reported a misleading "Elevation was not confirmed. The job did
    // not start." Write a real, specific failure result immediately instead.
    const message = errorMessage(error);
    logger.error(`Backup job failed during setup: ${message}`, { error });
    const result: JobResult = {
      ok: false,
      error: message,
      cancelled: false,
      imagePath: '',
      totalBytes: 0,
      bytesWritten: 0,
      durationMs: Date.now() - start,
      blocksWritten: 0,
      snapshotsCreated: 0,
      verifiedBlocks: 0,
      warnings: []
    };
    fs.writeFileSync(resultPath, JSON.stringify(result));
    return;
  }

  const warnings: string[] = [...(job.warnings ?? [])];
  applyProcessPriority(job.priority);
  const blockSize = job.blockSize > 0 ? job.blockSize : DEFAULT_BLOCK_SIZE;
  // Progress denominator: a shrunk target writes fewer bytes than its source
  // partition (the tail beyond the new boundary is skipped), so count the
  // clamped size for those targets.
  const effectiveSizeByPartition = new Map(job.partitions.map((p) => [p.partitionIndex, p.size]));
  for (const t of job.targets) {
    const sourceSize = effectiveSizeByPartition.get(t.partitionIndex);
    if (sourceSize !== undefined && t.size !== undefined && t.size < sourceSize) {
      effectiveSizeByPartition.set(t.partitionIndex, t.size);
    }
  }
  const totalBytes = [...effectiveSizeByPartition.values()].reduce((sum, size) => sum + size, 0);

  let bytesWritten = 0;
  let blocksWritten = 0;
  let targetsRestored = 0;
  let usedBlocksSkipped = 0;

  const progress: CloneJobProgress = {
    phase: 'snapshotting',
    percent: 0,
    bytesDone: 0,
    totalBytes,
    speed: 0,
    currentPartition: job.partitions[0]?.label ?? '',
    createdAt: Date.now()
  };

  let lastProgressWrite = Date.now();

  const writeProgress = (phase: CloneJobPhase): void => {
    progress.phase = phase;
    progress.percent =
      phase === 'completed'
        ? 100
        : progress.totalBytes > 0
          ? Math.min(99, (progress.bytesDone / progress.totalBytes) * 100)
          : 0;
    progress.createdAt = Date.now();
    lastProgressWrite = Date.now();
    // Send through pipe (primary) — real-time, no polling (same fix as
    // restore; the file fallback only runs when the pipe is NOT connected).
    pipeClient?.send({ type: 'progress', ...progress });
    try {
      fs.writeFileSync(progressPath, JSON.stringify(progress));
    } catch {
      /* progress reporting is best-effort */
    }
  };

  // Leave "preparing" immediately (see restore).
  writeProgress(progress.phase);

  const isCancelled = (): boolean => fs.existsSync(cancelPath);

  const snapshotCache = new Map<string, { id: string; devicePath: string }>();
  const createSnapshots = (): void => {
    const seen = new Set<string>();
    for (const p of job.partitions) {
      if (p.readSource === 'volume' && p.volumeDevicePath && !seen.has(p.volumeDevicePath)) {
        seen.add(p.volumeDevicePath);
        progress.currentPartition = `${p.label}: snapshotting`;
        writeProgress('snapshotting');
        const snap = native.createSnapshot(p.volumeDevicePath);
        snapshotCache.set(p.volumeDevicePath, snap);
      }
    }
  };

  const deleteSnapshots = (): void => {
    for (const snap of snapshotCache.values()) {
      try {
        native.deleteSnapshot(snap.id);
      } catch {
        warnings.push(`Failed to delete snapshot ${snap.id}`);
      }
    }
    snapshotCache.clear();
  };

  // Resolve the read source for a job partition (snapshot / volume / physical).
  const resolveSource = (
    part: CloneJob['partitions'][number]
  ): { device: string; baseOffset: bigint } => {
    if (part.readSource === 'volume' && part.volumeDevicePath) {
      const snap = snapshotCache.get(part.volumeDevicePath);
      if (snap) {
        return { device: snap.devicePath, baseOffset: 0n };
      }
      return { device: part.volumeDevicePath, baseOffset: 0n };
    }
    return { device: native.getPhysicalDrivePath(part.diskIndex), baseOffset: BigInt(part.offset) };
  };

  try {
    createSnapshots();
  } catch (error) {
    deleteSnapshots();
    throw new Error(`Failed to create VSS snapshot: ${errorMessage(error)}`, { cause: error });
  }

  try {
    // Shrink-on-clone: plan every smaller target (NTFS or FAT32) against the
    // live source before writing anything, so an infeasible shrink (too small,
    // unmovable streams, dirty bitmap, bad clusters) fails fast with the
    // numbers in the message. The reader is a structural PartitionReader over
    // the source device (physical drive or VSS snapshot) — the same shape the
    // used-blocks scan uses.
    const shrinkPlans = new Map<number, { plan: AnyShrinkPlan; reader: PartitionReader }>();
    for (const target of job.targets) {
      if (target.size === undefined) {
        continue;
      }
      const part = job.partitions.find((p) => p.partitionIndex === target.partitionIndex);
      if (!part || target.size >= part.size) {
        continue;
      }
      const src = resolveSource(part);
      const reader: PartitionReader = {
        size: part.size,
        read: (offset: number, length: number) =>
          Buffer.from(native.readBlocks(src.device, src.baseOffset + BigInt(offset), BigInt(length)))
      };
      try {
        const isFat32 = detectFatType(reader.read(0, 512)) === 'FAT32';
        const plan = isExtVolume(reader)
          ? planExtShrink(reader, Math.floor(target.size / SECTOR_SIZE))
          : isFat32
            ? planFat32Shrink(reader, Math.floor(target.size / SECTOR_SIZE))
            : planNtfsShrink(reader, Math.floor(target.size / SECTOR_SIZE));
        shrinkPlans.set(target.partitionIndex, { plan, reader });
      } catch (error) {
        throw new Error(`Cannot shrink ${target.label} to ${target.size} bytes: ${errorMessage(error)}`, {
          cause: error
        });
      }
    }

    const writeRaw = async (devicePath: string, offset: bigint, data: Buffer, what: string): Promise<void> => {
      try {
        await writeRawWithRetry(() => {
          if (native.writeBlocksAsync) {
            return native.writeBlocksAsync(devicePath, offset, data);
          }
          native.writeBlocks(devicePath, offset, data);
          return undefined;
        });
      } catch (error) {
        throw new Error(`${what}: ${errorMessage(error)}`, { cause: error });
      }
    };

    // Dissimilar clone: lay the fresh partition table before writing contents.
    if (job.writeTable && native.buildPartitionTable) {
      if (isCancelled()) {
        throw new CancelledError();
      }
      const tableDevicePath = job.targets[0].diskDevicePath || native.getPhysicalDrivePath(job.targets[0].diskIndex);
      progress.currentPartition = 'Writing partition table';
      writeProgress('writing');
      const lbaCount = BigInt(Math.floor(job.writeTable.diskSize / SECTOR_SIZE));
      const table = native.buildPartitionTable(
        job.writeTable.scheme,
        lbaCount,
        job.writeTable.entries,
        partitionTableOptions(job.writeTable)
      );
      for (const region of table.regions) {
        if (isCancelled()) {
          throw new CancelledError();
        }
        native.writeBlocks(tableDevicePath, BigInt(region.offset), Buffer.from(region.data));
      }
      // Rescan while the new partitions are still empty so Windows takes its
      // first snapshot of them before any filesystem content exists. A rescan
      // that first discovers an already-filled FAT32 volume races Windows'
      // arrival processing, which asynchronously pokes a handful of bytes in
      // the boot sector and data area (BS_Resvd at offset 0x41 among them)
      // after the job reports success - making the clone non byte-exact.
      // With this early rescan the later one only refreshes layout, and the
      // target stays byte-identical to the source.
      if (native.updateDiskProperties) {
        native.updateDiskProperties(tableDevicePath);
      }
      await settleAfterFreshTable(native, job.targets[0].diskIndex, job.writeTable.entries.length);
    }

    for (const target of job.targets) {
      if (isCancelled()) {
        throw new CancelledError();
      }

      const part = job.partitions.find((p) => p.partitionIndex === target.partitionIndex);
      if (!part) {
        warnings.push(`Clone source has no partition ${target.partitionIndex}; skipping target`);
        continue;
      }

      const source = resolveSource(part);
      const targetDevice = target.diskDevicePath || native.getPhysicalDrivePath(target.diskIndex);
      progress.currentPartition = target.label;
      writeProgress('reading');

      // Used-blocks-only: read the $Bitmap from the same source the blocks come
      // from, then skip blocks holding no allocated clusters.
      let usedBlocks: Set<number> | null = null;
      if (job.usedBlocksOnly) {
        usedBlocks = readUsedBlockIndexes(
          {
            size: part.size,
            read: (offset: number, length: number) =>
              Buffer.from(native.readBlocks(source.device, source.baseOffset + BigInt(offset), BigInt(length)))
          },
          part.size,
          blockSize
        );
        if (!usedBlocks) {
          warnings.push(
            `${target.label}: used-blocks scan could not read the NTFS $Bitmap; copying the full partition`
          );
        }
      }

      const shrinkBoundaryBytes = target.size !== undefined && target.size < part.size ? target.size : undefined;
      const blockCount = Math.ceil(part.size / blockSize);
      for (let b = 0; b < blockCount; b++) {
        if (isCancelled()) {
          throw new CancelledError();
        }

        const offset = BigInt(b * blockSize);
        const blockStart = b * blockSize;
        // Shrink clamp: blocks at or beyond the new boundary are never written
        // here (the captured tail is either free space or relocated below the
        // boundary by the post-write shrink apply). A straddling block is
        // truncated to the boundary below.
        if (shrinkBoundaryBytes !== undefined && blockStart >= shrinkBoundaryBytes) {
          continue;
        }

        const remaining = part.size - b * blockSize;
        const readLength = BigInt(Math.min(blockSize, remaining));

        if (usedBlocks && !usedBlocks.has(b)) {
          usedBlocksSkipped++;
          progress.bytesDone += Number(readLength);
          continue;
        }

        let raw: Buffer;
        try {
          raw = Buffer.from(native.readBlocks(source.device, source.baseOffset + offset, readLength));
        } catch (error) {
          warnings.push(
            `Read failed for ${target.label} at ${source.baseOffset + offset}: ${errorMessage(error)}`
          );
          continue;
        }

        // Shrink clamp: a block straddling the boundary writes only up to it.
        let buf = raw;
        if (shrinkBoundaryBytes !== undefined && blockStart + raw.length > shrinkBoundaryBytes) {
          buf = raw.subarray(0, shrinkBoundaryBytes - blockStart);
        }

        // A transient write failure (device re-enumeration right after the
        // early table rescan, USB hiccup) must not silently drop a block:
        // retry before giving up, and always surface it as a warning.
        let writeError: unknown = null;
        for (let attempt = 0; attempt < 4; attempt++) {
          if (attempt > 0) {
            await new Promise((resolve) => setTimeout(resolve, 400));
            if (isCancelled()) {
              throw new CancelledError();
            }
          }
          try {
            native.writeBlocks(targetDevice, BigInt(target.offset) + offset, buf);
            writeError = null;
            break;
          } catch (error) {
            writeError = error;
          }
        }
        if (writeError) {
          warnings.push(
            `Write failed for ${target.label} block ${b} at ${BigInt(target.offset) + offset}: ${errorMessage(writeError)}`
          );
          continue;
        }

        blocksWritten++;
        bytesWritten += buf.length;
        progress.bytesDone += buf.length;
        const elapsedSec = (Date.now() - start) / 1000;
        progress.speed = elapsedSec > 0 ? progress.bytesDone / elapsedSec : 0;

        if (Date.now() - lastProgressWrite > 100) {
          writeProgress('reading');
        }
      }

      // Grow-on-restore semantics: when the target range is larger than the
      // source partition, extend the NTFS filesystem to the new size afterwards.
      if (target.size !== undefined && target.size > part.size) {
        if (isCancelled()) {
          throw new CancelledError();
        }
        progress.currentPartition = `${target.label}: growing`;
        writeProgress('writing');
        try {
          const liveReader: PartitionReader = {
            size: part.size,
            read: (offset: number, length: number) =>
              Buffer.from(native.readBlocks(source.device, source.baseOffset + BigInt(offset), BigInt(length)))
          };
          const metadata =
            readGrowMetadataPrefix(liveReader) ??
            readLivePartitionMetadata(
              native,
              source.device,
              source.baseOffset,
              Math.min(MAX_METADATA_BYTES, part.size),
              part.size
            );
          const plan = planFilesystemGrow(liveReader, metadata, Math.floor(target.size / SECTOR_SIZE));
          for (const region of plan.regions) {
            if (isCancelled()) {
              throw new CancelledError();
            }
            native.writeBlocks(targetDevice, BigInt(target.offset + region.relativeOffset), region.data);
          }
          warnings.push(
            `Grew filesystem on ${target.label} from ${part.size} to ${target.size} bytes ` +
              `(${plan.description})`
          );
        } catch (error) {
          warnings.push(`Could not grow filesystem on ${target.label} to ${target.size} bytes: ${errorMessage(error)}`);
        }
      } else if (target.size !== undefined && target.size < part.size) {
        // Shrink-on-clone (NTFS or FAT32): the plan was computed (and
        // validated) before the partition table was written, so an infeasible
        // shrink already failed fast. Apply order is crash-safe: boot sector
        // first (the volume never advertises a size larger than the
        // partition), then the relocated data clusters (read from the live
        // source), then the filesystem metadata (MFT/$Bitmap for NTFS,
        // FAT/directory entries/FSInfo for FAT32). Unlike grow, a failed
        // shrink fails the clone.
        const shrink = shrinkPlans.get(target.partitionIndex);
        if (!shrink) {
          throw new Error(`Internal: missing shrink plan for ${target.label}`);
        }
        const { plan, reader } = shrink;
        if (isCancelled()) {
          throw new CancelledError();
        }
        progress.currentPartition = `${target.label}: shrinking`;
        writeProgress('writing');
        if (isExtShrinkPlan(plan)) {
          for (const region of plan.regions) {
            if (isCancelled()) {
              throw new CancelledError();
            }
            await writeRaw(
              targetDevice,
              BigInt(target.offset) + BigInt(region.relativeOffset),
              region.data,
              `Shrink ext metadata write failed on ${target.label}`
            );
          }
          warnings.push(
            `Shrank filesystem on ${target.label} from ${part.size} to ${target.size} bytes ` +
              `(${plan.oldBlocks} -> ${plan.newBlocks} blocks)`
          );
        } else {
          // 1. Boot sector. NTFS keeps a backup at the new last sector; FAT32
          //    keeps one at a fixed BPB slot inside the retained metadata area.
          await writeRaw(
            targetDevice,
            BigInt(target.offset),
            plan.bootSector,
            `Shrink boot-sector write failed on ${target.label}`
          );
          if ('backupBootRegion' in plan) {
            if (plan.backupBootRegion) {
              await writeRaw(
                targetDevice,
                BigInt(target.offset) + BigInt(plan.backupBootRegion.relativeOffset),
                plan.bootSector,
                `Shrink backup boot-sector write failed on ${target.label}`
              );
            }
          } else {
            await writeRaw(
              targetDevice,
              BigInt(target.offset) + BigInt((plan.newTotalSectors - 1) * SECTOR_SIZE),
              plan.bootSector,
              `Shrink backup boot-sector write failed on ${target.label}`
            );
          }
          // 2. Relocate data clusters that lived at/above the old boundary down
          //    into their planned destinations, reading each from the live source
          //    (the data phase skipped them, so the source is the only copy).
          //    NTFS runs are LCN-based; FAT32 carries explicit partition-relative
          //    offsets because its clusters start after the metadata area.
          for (const move of plan.moves) {
            if (isCancelled()) {
              throw new CancelledError();
            }
            const srcOffset = 'srcOffset' in move ? move.srcOffset : move.srcCluster * plan.clusterSize;
            const dstOffset = 'dstOffset' in move ? move.dstOffset : move.dstCluster * plan.clusterSize;
            const bytes = reader.read(srcOffset, move.clusterCount * plan.clusterSize);
            await writeRaw(
              targetDevice,
              BigInt(target.offset) + BigInt(dstOffset),
              bytes,
              `Shrink relocation write failed on ${target.label} (LCN ${move.srcCluster} -> ${move.dstCluster})`
            );
            bytesWritten += bytes.length;
            progress.bytesDone += bytes.length;
            const elapsedSec = (Date.now() - start) / 1000;
            progress.speed = elapsedSec > 0 ? progress.bytesDone / elapsedSec : 0;
            if (Date.now() - lastProgressWrite > 100) {
              writeProgress('writing');
            }
          }
          // 3. Metadata: FAT32 re-links the FAT and patches moved directory
          //    entries + FSInfo; NTFS patches MFT runlists and the $Bitmap.
          if ('fatRegions' in plan) {
            for (const patch of plan.dirPatches) {
              if (isCancelled()) {
                throw new CancelledError();
              }
              await writeRaw(
                targetDevice,
                BigInt(target.offset) + BigInt(patch.relativeOffset),
                patch.data,
                `Shrink directory patch write failed on ${target.label}`
              );
            }
            for (const region of plan.fatRegions) {
              if (isCancelled()) {
                throw new CancelledError();
              }
              await writeRaw(
                targetDevice,
                BigInt(target.offset) + BigInt(region.relativeOffset),
                region.data,
                `Shrink FAT write failed on ${target.label}`
              );
            }
            if (plan.fsInfoRegion) {
              if (isCancelled()) {
                throw new CancelledError();
              }
              await writeRaw(
                targetDevice,
                BigInt(target.offset) + BigInt(plan.fsInfoRegion.relativeOffset),
                plan.fsInfoRegion.data,
                `Shrink FSInfo write failed on ${target.label}`
              );
            }
          } else {
            for (const patch of plan.recordPatches) {
              if (isCancelled()) {
                throw new CancelledError();
              }
              await writeRaw(
                targetDevice,
                BigInt(target.offset) + BigInt(patch.relativeOffset),
                patch.data,
                `Shrink MFT patch write failed on ${target.label} (record ${patch.recordNumber})`
              );
            }
            for (const region of plan.bitmapRegions) {
              if (isCancelled()) {
                throw new CancelledError();
              }
              await writeRaw(
                targetDevice,
                BigInt(target.offset) + BigInt(region.relativeOffset),
                region.data,
                `Shrink $Bitmap write failed on ${target.label}`
              );
            }
          }
          warnings.push(
            `Shrank filesystem on ${target.label} from ${part.size} to ${target.size} bytes ` +
              `(${plan.oldTotalClusters} -> ${plan.newTotalClusters} clusters, ${plan.moves.length} relocation(s), ` +
              `${plan.relocatedBytes} bytes moved)`
          );
        }
      }

      targetsRestored++;
    }

    writeProgress('completed');

    const result: CloneJobResult = {
      ok: true,
      sourceDiskIndex: job.sourceDiskIndex,
      targetDiskIndex: job.targets[0].diskIndex,
      totalBytes,
      bytesWritten,
      durationMs: Date.now() - start,
      blocksWritten,
      targetsRestored,
      ...(job.usedBlocksOnly ? { usedBlocksSkipped } : {}),
      warnings
    };
    fs.writeFileSync(resultPath, JSON.stringify(result));
  } catch (error) {
    const cancelled = error instanceof CancelledError;
    const result: CloneJobResult = {
      ok: false,
      error: cancelled ? 'Clone cancelled by user' : errorMessage(error),
      cancelled,
      sourceDiskIndex: job.sourceDiskIndex,
      targetDiskIndex: job.targets[0]?.diskIndex ?? job.sourceDiskIndex,
      totalBytes,
      bytesWritten,
      durationMs: Date.now() - start,
      blocksWritten,
      targetsRestored,
      ...(job.usedBlocksOnly ? { usedBlocksSkipped } : {}),
      warnings
    };
    fs.writeFileSync(resultPath, JSON.stringify(result));
  } finally {
    deleteSnapshots();
    try {
      if (native.updateDiskProperties && job.targets.length > 0) {
        const devicePath = job.targets[0].diskDevicePath || native.getPhysicalDrivePath(job.targets[0].diskIndex);
        native.updateDiskProperties(devicePath);
      }
    } catch {
      /* best-effort re-read of the partition table */
    }
  }
}

function readLivePartitionMetadata(
  native: NativeImagingApi,
  device: string,
  baseOffset: bigint,
  maxBytes: number,
  partitionSize: number
): Buffer {
  const out: Buffer[] = [];
  let done = 0;
  const CHUNK = 1024 * 1024;
  while (done < maxBytes) {
    const len = Math.min(CHUNK, maxBytes - done, partitionSize - done);
    if (len <= 0) break;
    out.push(Buffer.from(native.readBlocks(device, baseOffset + BigInt(done), BigInt(len))));
    done += len;
  }
  return Buffer.concat(out);
}

/**
 * Mounts a partition from a backup image as a read-only WinFsp drive (the job
 * flavour used when the helper has to hold the mount open). Writes a
 * `{ state: 'mounted', id, mountPoint }` progress update once the volume is
 * live, then stays alive until `cancelPath` appears (the unmount request), at
 * which point the volume is unmounted and the result file is written.
 */
export async function runMountJob(
  jobPath: string,
  resultPath: string,
  progressPath: string,
  cancelPath: string,
  pipeClient?: PipeClient
): Promise<void> {
  const job = readAndConsumeJob<MountConfig>(jobPath);

  const writeResult = (result: Record<string, unknown>): void => {
    emitResult(resultPath, result, pipeClient);
  };

  if (!winfspAvailable()) {
    const error = 'WinFsp is not installed. Install the WinFsp runtime (https://winfsp.dev) and try again.';
    logger.warn(`Mount job failed: ${error}`);
    writeResult({ ok: false, error });
    return;
  }

  let handle: { id: number; mountPoint: string; unmount(): boolean };
  try {
    logger.info(`Mount job: opening ${job.imagePath}#${job.partitionIndex}`);
    handle = mountImage(job);
    logger.info(`Mount job: live at ${handle.mountPoint} (id ${handle.id})`);
  } catch (error) {
    const message = errorMessage(error);
    logger.error(`Mount job failed: ${message}`, { error });
    writeResult({ ok: false, error: message });
    return;
  }

  const progress = {
    state: 'mounted',
    // Not `id`: the parent keys mounts by UUID and spreads this payload.
    nativeId: handle.id,
    mountPoint: handle.mountPoint,
    image: job.imagePath,
    partitionIndex: job.partitionIndex
  };
  // Pipe first so the parent settles/updates without waiting on file polling.
  pipeClient?.send({ type: 'progress', ...progress });
  try {
    fs.writeFileSync(progressPath, JSON.stringify(progress));
  } catch {
    /* progress reporting is best-effort */
  }

  // Stay alive until the launcher asks us to unmount. Refresh progress.json
  // periodically so a file-IPC parent can tell this helper is still alive.
  let heartbeatAt = Date.now();
  while (!fs.existsSync(cancelPath)) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    if (Date.now() - heartbeatAt >= 5000) {
      heartbeatAt = Date.now();
      try {
        fs.writeFileSync(progressPath, JSON.stringify({ ...progress, heartbeat: heartbeatAt }));
      } catch {
        /* best-effort */
      }
    }
  }

  try {
    handle.unmount();
    logger.info(`Mount job: unmounted ${handle.mountPoint}`);
    writeResult({ ok: true });
  } catch (error) {
    const message = errorMessage(error);
    logger.error(`Mount job unmount failed: ${message}`, { error });
    writeResult({ ok: false, error: message });
  }
}

/**
 * Reads the job file and dispatches to the correct runner based on its type.
 * Used by the elevated helper entry point.
 */
export async function dispatchHelperJob(
  jobPath: string,
  resultPath: string,
  progressPath: string,
  cancelPath: string,
  nativeApi?: NativeImagingApi,
  pipeClient?: import('../utils/pipe-ipc').PipeClient
): Promise<void> {
  const raw = JSON.parse(fs.readFileSync(jobPath, 'utf-8')) as { type?: string };
  if (raw.type === 'mount') {
    await runMountJob(jobPath, resultPath, progressPath, cancelPath, pipeClient);
    return;
  }
  if (raw.type === 'restore') {
    await runRestoreJob(jobPath, resultPath, progressPath, cancelPath, nativeApi, pipeClient);
    return;
  }
  if (raw.type === 'restore-vhd') {
    const { runRestoreVhdJob } = await import('./restore-vhd-job');
    await runRestoreVhdJob(jobPath, resultPath, progressPath, cancelPath, nativeApi, pipeClient);
    return;
  }
  if (raw.type === 'backup-vhd') {
    const { runBackupVhdJob } = await import('./backup-vhd-job');
    await runBackupVhdJob(jobPath, resultPath, progressPath, cancelPath, nativeApi, pipeClient);
    return;
  }
  if (raw.type === 'clone') {
    await runCloneJob(jobPath, resultPath, progressPath, cancelPath, nativeApi, pipeClient);
    return;
  }
  if (raw.type === 'media-write') {
    const { runMediaWriteJob } = await import('./media-write-job');
    await runMediaWriteJob(jobPath, resultPath, progressPath, cancelPath, pipeClient);
    return;
  }
  if (raw.type === 'vss') {
    // runVssJob receives the already-parsed payload — this is the only read
    // of jobPath on this path, so consume it here to match every runner.
    try {
      fs.rmSync(jobPath, { force: true });
    } catch {
      /* best-effort */
    }
    const { runVssJob } = await import('./vss-job');
    const result = await runVssJob(raw as { type: 'vss'; operation: 'writers' | 'smoke-test' | 'repair' | 'start' | 'stop'; volume?: string });
    fs.writeFileSync(resultPath, JSON.stringify(result));
    pipeClient?.send({ type: 'result', ...result });
    return;
  }
  await runBackupJob(jobPath, resultPath, progressPath, cancelPath, nativeApi, pipeClient);
}

/** Native table-builder options: disk GUID (GPT) and signature (MBR). */
function partitionTableOptions(table: { diskGuid?: string; diskSignature?: number }):
  | { diskGuid?: string; diskSignature?: number }
  | undefined {
  if (!table.diskGuid && table.diskSignature === undefined) return undefined;
  return {
    ...(table.diskGuid ? { diskGuid: table.diskGuid } : {}),
    ...(table.diskSignature !== undefined ? { diskSignature: table.diskSignature } : {})
  };
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

interface FilesystemGrowPlan {
  regions: Array<{ relativeOffset: number; data: Buffer }>;
  /** Parenthetical summary for the "Grew filesystem" warning. */
  description: string;
}

/**
 * For XFS, return the leading bytes (superblock sector) so the caller can skip
 * the larger NTFS metadata read; null means "not XFS, read metadata normally".
 */
function readGrowMetadataPrefix(reader: PartitionReader): Buffer | null {
  try {
    const head = reader.read(0, Math.min(512, reader.size));
    if (head.length >= 4 && head.toString('ascii', 0, 4) === 'XFSB') return head;
  } catch {
    // fall back to the normal metadata path
  }
  return null;
}

/**
 * Pick the grow planner for a partition from its leading metadata bytes:
 * XFS (superblock magic "XFSB") uses the random-access reader; everything else
 * goes through the NTFS grow planner, which throws for non-NTFS volumes.
 */
function planFilesystemGrow(
  reader: PartitionReader,
  metadata: Buffer,
  newTotalSectors: number
): FilesystemGrowPlan {
  if (isExtVolume(reader)) {
    const plan = planExtGrow(reader, newTotalSectors);
    return { regions: plan.regions, description: `ext, ${plan.addedBlocks} blocks added` };
  }
  if (metadata.length >= 4 && metadata.toString('ascii', 0, 4) === 'XFSB') {
    const plan = planXfsGrow(reader, newTotalSectors);
    return { regions: plan.regions, description: `XFS, ${plan.addedBlocks} blocks added` };
  }
  const plan = planNtfsGrow(metadata, newTotalSectors);
  return { regions: plan.regions, description: `${plan.newTotalClusters} clusters` };
}

/**
 * Resolve the ancestor chain of a base image (root full image first, then the
 * base itself last) by following `baseImagePath` links. Used so a delta can
 * skip blocks already present anywhere in its ancestry.
 */
/**
 * Assemble the leading bytes of a restored partition from the restore chain,
 * stopping once `maxBytes` have been read (or the partition content ends).
 * Later sources in the chain (deltas) override earlier blocks for the same
 * block index, mirroring how runRestoreJob applies them during the write pass.
 */
function readPartitionMetadata(
  sources: string[],
  infos: Array<{ header: ImageHeader; blocks: BlockRecord[] }>,
  partitionIndex: number,
  maxBytes: number,
  keys: Array<Buffer | undefined>
): Buffer {
  const overlay = new Map<
    number,
    { source: string; sourceIndex: number; fileOffset: number; compressionId: number; cipherId: number }
  >();
  for (let s = 0; s < infos.length; s++) {
    const info = infos[s];
    for (const block of info.blocks) {
      if (block.partitionIndex !== partitionIndex) continue;
      overlay.set(block.blockIndex, {
        source: sources[s],
        sourceIndex: s,
        fileOffset: block.fileOffset,
        compressionId: info.header.compressionId,
        cipherId: info.header.cipherId
      });
    }
  }
  const indices = Array.from(overlay.keys()).sort((a, b) => a - b);
  const chunks: Buffer[] = [];
  let total = 0;
  for (const index of indices) {
    if (total >= maxBytes) break;
    const entry = overlay.get(index)!;
    const raw = readBlockDataFromImage(
      entry.source,
      entry.fileOffset,
      entry.compressionId,
      entry.cipherId,
      keys[entry.sourceIndex]
    );
    const take = Math.min(raw.length, maxBytes - total);
    chunks.push(raw.subarray(0, take));
    total += take;
  }
  return Buffer.concat(chunks);
}