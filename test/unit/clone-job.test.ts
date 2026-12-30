import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { runCloneJob, runBackupJob } from '../../src/main/helper/job-runner';
import { readImageInfo } from '../../src/main/imaging/image-format';
import { CloneJob, JobResult, CloneJobResult, NativeImagingApi } from '../../src/main/imaging/imaging-job';
import { buildCanonicalNtfsVolumeData, GR_CLUSTER } from '../helpers/ntfs-resize-fixture';
import { buildExtResizeFixture, extResizeReader } from '../helpers/ext-resize-fixture';
import { parseExtSuperblock } from '../../src/main/imaging/fs/ext';
import {
  createExtResizeContext,
  readExtSuperblockU64
} from '../../src/main/imaging/fs/ext-resize';
import {
  buildShrinkVolumeData,
  clusterPattern,
  SK_CLUSTER,
  SK_TOTAL_CLUSTERS,
  SK_TARGET_CLUSTERS,
  SK_TARGET_SECTORS,
  SK_USER_LCN,
  SK_USER_CLUSTERS
} from '../helpers/ntfs-shrink-fixture';

const TOTAL_CLUSTERS = 64;
const VOLUME_SIZE = TOTAL_CLUSTERS * GR_CLUSTER;

interface WrittenBlock {
  device: string;
  offset: bigint;
  data: Buffer;
}

/** A native mock whose readBlocks serves an in-memory buffer (a live volume). */
function bufferNative(buf: Buffer): NativeImagingApi & { writes: WrittenBlock[] } {
  const writes: WrittenBlock[] = [];
  return {
    writes,
    createSnapshot: vi.fn(() => ({ id: 'snap-1', devicePath: '\\\\.\\ShadowCopy1' })),
    deleteSnapshot: vi.fn(() => true),
    getPhysicalDrivePath: vi.fn((diskIndex: number) => `\\\\.\\PhysicalDrive${diskIndex}`),
    readBlocks: vi.fn((_device: string, offset: bigint, length: bigint): Buffer => {
      const start = Number(offset);
      return Buffer.from(buf.subarray(start, start + Number(length)));
    }),
    writeBlocks: vi.fn((device: string, offset: bigint, data: Buffer): number => {
      writes.push({ device, offset, data: Buffer.from(data) });
      return 0;
    })
  };
}

/** Reconstruct the target volume from the recorded writes (assumes zero fill). */
function reconstruct(native: NativeImagingApi & { writes: WrittenBlock[] }, size: number): Buffer {
  const out = Buffer.alloc(size);
  for (const w of native.writes) {
    Buffer.from(w.data).copy(out, Number(w.offset));
  }
  return out;
}

describe('runCloneJob', () => {
  let dir: string;
  let jobPath: string;
  let resultPath: string;
  let progressPath: string;
  let cancelPath: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-clone-'));
    jobPath = path.join(dir, 'job.json');
    resultPath = path.join(dir, 'result.json');
    progressPath = path.join(dir, 'progress.json');
    cancelPath = path.join(dir, 'cancel');
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const writeJob = (job: CloneJob): void => {
    fs.writeFileSync(jobPath, JSON.stringify(job));
  };

  const readResult = (): CloneJobResult => JSON.parse(fs.readFileSync(resultPath, 'utf-8')) as CloneJobResult;

  it('copies selected partitions to the target disk', async () => {
    writeJob({
      type: 'clone',
      sourceDiskIndex: 0,
      blockSize: GR_CLUSTER,
      partitions: [
        { diskIndex: 0, partitionIndex: 0, size: VOLUME_SIZE, offset: 0, label: 'P0', readSource: 'physical' }
      ],
      targets: [{ partitionIndex: 0, diskIndex: 1, offset: 0, label: 'P0' }]
    });

    const vol = buildCanonicalNtfsVolumeData();
    const native = bufferNative(vol);
    await runCloneJob(jobPath, resultPath, progressPath, cancelPath, native);

    const result = readResult();
    expect(result.ok).toBe(true);
    expect(result.targetsRestored).toBe(1);
    expect(result.blocksWritten).toBe(TOTAL_CLUSTERS);
    expect(result.snapshotsCreated).toBeUndefined();
    expect(result.warnings).toEqual([]);
    // Every byte of the source made it to the target.
    expect(reconstruct(native, VOLUME_SIZE).equals(vol)).toBe(true);
  });

  it('shrinks an NTFS filesystem onto a smaller target and relocates the tail', async () => {
    writeJob({
      type: 'clone',
      sourceDiskIndex: 0,
      blockSize: SK_CLUSTER,
      partitions: [
        {
          diskIndex: 0,
          partitionIndex: 0,
          size: SK_TOTAL_CLUSTERS * SK_CLUSTER,
          offset: 0,
          label: 'P0',
          readSource: 'physical'
        }
      ],
      targets: [{ partitionIndex: 0, diskIndex: 1, offset: 0, size: SK_TARGET_CLUSTERS * SK_CLUSTER, label: 'P0' }]
    });

    const vol = buildShrinkVolumeData();
    const native = bufferNative(vol);
    await runCloneJob(jobPath, resultPath, progressPath, cancelPath, native);

    const result = readResult();
    expect(result.ok).toBe(true);
    expect(
      result.warnings.some((w) => new RegExp(`Shrank filesystem .* to ${SK_TARGET_CLUSTERS * SK_CLUSTER} bytes`).test(w))
    ).toBe(true);

    // Boot sector: new total sector count written at the partition start.
    const boot = native.writes.find((w) => w.offset === 0n && w.data.length === 512);
    expect(boot).toBeDefined();
    expect(boot!.data.readBigUInt64LE(0x28)).toBe(BigInt(SK_TARGET_SECTORS));

    // Backup boot sector at the new last sector.
    const backupBoot = native.writes.find(
      (w) => w.offset === BigInt((SK_TARGET_SECTORS - 1) * 512) && w.data.length === 512
    );
    expect(backupBoot).toBeDefined();
    expect(backupBoot!.data.readBigUInt64LE(0x28)).toBe(BigInt(SK_TARGET_SECTORS));

    // The tail user data is relocated to the free LCN 17 below the boundary.
    const relocated = Buffer.concat(
      Array.from({ length: SK_USER_CLUSTERS }, (_v, k) => clusterPattern(SK_USER_LCN + k))
    );
    const relocate = native.writes.find((w) => w.offset === BigInt(17 * SK_CLUSTER) && w.data.equals(relocated));
    expect(relocate).toBeDefined();

    // The tail is NOT written at its original (now out-of-bounds) location.
    const tailAtOriginal = native.writes.find(
      (w) => w.offset === BigInt(SK_USER_LCN * SK_CLUSTER) && w.data.equals(relocated)
    );
    expect(tailAtOriginal).toBeUndefined();
  });

  it('fails the clone when the shrink target is below the minimum', async () => {
    writeJob({
      type: 'clone',
      sourceDiskIndex: 0,
      blockSize: SK_CLUSTER,
      partitions: [
        {
          diskIndex: 0,
          partitionIndex: 0,
          size: SK_TOTAL_CLUSTERS * SK_CLUSTER,
          offset: 0,
          label: 'P0',
          readSource: 'physical'
        }
      ],
      targets: [{ partitionIndex: 0, diskIndex: 1, offset: 0, size: 128 * SK_CLUSTER, label: 'P0' }]
    });

    const vol = buildShrinkVolumeData();
    const native = bufferNative(vol);
    await runCloneJob(jobPath, resultPath, progressPath, cancelPath, native);

    const result = readResult();
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/cannot shrink/i);
  });

  it('skips free-space blocks when usedBlocksOnly is set', async () => {
    writeJob({
      type: 'clone',
      sourceDiskIndex: 0,
      blockSize: GR_CLUSTER,
      usedBlocksOnly: true,
      partitions: [
        { diskIndex: 0, partitionIndex: 0, size: VOLUME_SIZE, offset: 0, label: 'P0', readSource: 'physical' }
      ],
      targets: [{ partitionIndex: 0, diskIndex: 1, offset: 0, label: 'P0' }]
    });

    const vol = buildCanonicalNtfsVolumeData(); // clusters 0..15 allocated
    const native = bufferNative(vol);
    await runCloneJob(jobPath, resultPath, progressPath, cancelPath, native);

    const result = readResult();
    expect(result.ok).toBe(true);
    expect(result.blocksWritten).toBe(16);
    expect(result.usedBlocksSkipped).toBe(TOTAL_CLUSTERS - 16);
    expect(native.writes).toHaveLength(16);
    // Only allocated blocks reach the target.
    for (let i = 0; i < 16; i++) {
      expect(native.writes[i].offset).toBe(BigInt(i * GR_CLUSTER));
    }
    // The copied region reconstructs to the source exactly (free clusters are
    // zeroes in the fixture, matching their untouched target state).
    expect(reconstruct(native, VOLUME_SIZE).equals(vol)).toBe(true);
  });

  it('grows an ext4 filesystem onto a larger clone target', async () => {
    const fx = buildExtResizeFixture({ groupCount: 2 });
    const newBlocks = fx.firstDataBlock + 3 * fx.blocksPerGroup;
    const targetSize = newBlocks * fx.blockSize;
    writeJob({
      type: 'clone',
      sourceDiskIndex: 0,
      blockSize: fx.blockSize,
      partitions: [
        { diskIndex: 0, partitionIndex: 0, size: fx.data.length, offset: 0, label: 'P0', readSource: 'physical' }
      ],
      targets: [{ partitionIndex: 0, diskIndex: 1, offset: 0, size: targetSize, label: 'P0' }]
    });
    const native = bufferNative(fx.data);
    await runCloneJob(jobPath, resultPath, progressPath, cancelPath, native);
    const result = readResult();
    expect(result.ok).toBe(true);
    expect(result.warnings.some((w) => /Grew filesystem on P0 .*\(ext, 128 blocks added\)/.test(w))).toBe(true);

    const target = reconstruct(native, targetSize);
    const ctx = createExtResizeContext(extResizeReader(target));
    expect(ctx.layout.blocksCount).toBe(newBlocks);
    expect(ctx.layout.groupCount).toBe(3);
    expect(readExtSuperblockU64(ctx.superblock, 0x0c, 0x158)).toBeGreaterThan(fx.freeBlocks);
  });

  it('shrinks an ext4 filesystem onto a smaller clone target', async () => {
    const fx = buildExtResizeFixture({ groupCount: 4 });
    const newBlocks = fx.firstDataBlock + 2 * fx.blocksPerGroup;
    const targetSize = newBlocks * fx.blockSize;
    writeJob({
      type: 'clone',
      sourceDiskIndex: 0,
      blockSize: fx.blockSize,
      partitions: [
        { diskIndex: 0, partitionIndex: 0, size: fx.data.length, offset: 0, label: 'P0', readSource: 'physical' }
      ],
      targets: [{ partitionIndex: 0, diskIndex: 1, offset: 0, size: targetSize, label: 'P0' }]
    });
    const native = bufferNative(fx.data);
    await runCloneJob(jobPath, resultPath, progressPath, cancelPath, native);
    const result = readResult();
    expect(result.ok).toBe(true);
    expect(result.warnings.some((w) => w.includes('Shrank filesystem on P0') && w.includes('(513 -> 257 blocks)'))).toBe(true);

    const target = reconstruct(native, targetSize);
    const layout = parseExtSuperblock(extResizeReader(target));
    expect(layout.blocksCount).toBe(newBlocks);
    expect(layout.groupCount).toBe(2);
  });

  it('cancels cleanly', async () => {
    writeJob({
      type: 'clone',
      sourceDiskIndex: 0,
      blockSize: GR_CLUSTER,
      partitions: [
        { diskIndex: 0, partitionIndex: 0, size: TOTAL_CLUSTERS * 10 * GR_CLUSTER, offset: 0, label: 'P0', readSource: 'physical' }
      ],
      targets: [{ partitionIndex: 0, diskIndex: 1, offset: 0, label: 'P0' }]
    });

    fs.writeFileSync(cancelPath, '1');
    const native = bufferNative(buildCanonicalNtfsVolumeData());
    await runCloneJob(jobPath, resultPath, progressPath, cancelPath, native);

    const result = readResult();
    expect(result.ok).toBe(false);
    expect(result.cancelled).toBe(true);
  });

  it('never writes to the source disk - clone is source-table non-deviating', async () => {
    writeJob({
      type: 'clone',
      sourceDiskIndex: 0,
      blockSize: GR_CLUSTER,
      writeTable: {
        scheme: 'gpt',
        diskSize: 512 * 1024 * 1024,
        entries: [{ offset: 1048576, size: VOLUME_SIZE, name: 'P0' }]
      },
      partitions: [
        { diskIndex: 0, partitionIndex: 0, size: VOLUME_SIZE, offset: 0, label: 'P0', readSource: 'physical' }
      ],
      targets: [{ partitionIndex: 0, diskIndex: 1, offset: 0, label: 'P0' }]
    });

    const vol = buildCanonicalNtfsVolumeData();
    const native = bufferNative(vol);
    native.buildPartitionTable = vi.fn(() => ({
      firstUsableLBA: 34,
      lastUsableLBA: 102366,
      regions: [{ offset: 0, data: Buffer.alloc(512, 0xaa) }]
    }));
    await runCloneJob(jobPath, resultPath, progressPath, cancelPath, native);

    const result = readResult();
    expect(result.ok).toBe(true);

    const sourceDevice = '\\\\.\\PhysicalDrive0';
    const targetDevice = '\\\\.\\PhysicalDrive1';

    // Content AND the fresh partition table land exclusively on the target.
    expect(native.writes.length).toBeGreaterThan(0);
    for (const write of native.writes) {
      expect(write.device).toBe(targetDevice);
    }
    expect(native.writes.some((w) => w.device === sourceDevice)).toBe(false);

    // Reads may only come from the source device (or a VSS snapshot of it).
    const readDevices = vi.mocked(native.readBlocks).mock.calls.map((call) => call[0]);
    expect(readDevices.length).toBeGreaterThan(0);
    expect(readDevices.every((d) => d === sourceDevice)).toBe(true);
  });
});

describe('runBackupJob with usedBlocksOnly', () => {
  let dir: string;
  let jobPath: string;
  let resultPath: string;
  let progressPath: string;
  let cancelPath: string;
  let imagePath: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-ub-'));
    jobPath = path.join(dir, 'job.json');
    resultPath = path.join(dir, 'result.json');
    progressPath = path.join(dir, 'progress.json');
    cancelPath = path.join(dir, 'cancel');
    imagePath = path.join(dir, 'backup.opbs');
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('stores only allocated blocks in the image', async () => {
    fs.writeFileSync(
      jobPath,
      JSON.stringify({
        type: 'backup',
        imagePath,
        blockSize: GR_CLUSTER,
        compressionLevel: 0,
        verificationEnabled: true,
        usedBlocksOnly: true,
        partitions: [
          { diskIndex: 0, partitionIndex: 0, size: VOLUME_SIZE, offset: 0, label: 'P0', readSource: 'physical' }
        ]
      })
    );

    const vol = buildCanonicalNtfsVolumeData();
    const native = bufferNative(vol);
    await runBackupJob(jobPath, resultPath, progressPath, cancelPath, native);

    const result = JSON.parse(fs.readFileSync(resultPath, 'utf-8')) as JobResult;
    expect(result.ok).toBe(true);
    expect(result.blocksWritten).toBe(16);
    expect(result.skippedBlocks).toBe(TOTAL_CLUSTERS - 16);
    // The synthetic volume gives the consistency check no verdict, and it
    // says so. What must not appear is a claim that anything is wrong.
    expect(result.warnings.every((w) => w.includes('filesystem consistency not checked'))).toBe(true);

    const info = readImageInfo(imagePath);
    expect(info.partitions[0].blockCount).toBe(16);
    const indices = info.blocks.map((b) => b.blockIndex).sort((a, b) => a - b);
    expect(indices).toEqual(Array.from({ length: 16 }, (_, i) => i));
  });

  it('measures progress in captured bytes, not partition geometry', async () => {
    fs.writeFileSync(
      jobPath,
      JSON.stringify({
        type: 'backup',
        imagePath,
        blockSize: GR_CLUSTER,
        compressionLevel: 0,
        verificationEnabled: false,
        usedBlocksOnly: true,
        partitions: [
          { diskIndex: 0, partitionIndex: 0, size: VOLUME_SIZE, offset: 0, label: 'P0', readSource: 'physical' }
        ]
      })
    );

    await runBackupJob(jobPath, resultPath, progressPath, cancelPath, bufferNative(buildCanonicalNtfsVolumeData()));

    const progress = JSON.parse(fs.readFileSync(progressPath, 'utf-8')) as {
      totalBytes: number;
      bytesDone: number;
      percent: number;
    };
    // The fixture allocates clusters 0..15 of 64. Free blocks are skipped
    // without being read, so they must appear on neither side of the ratio:
    // a bar measured in partition geometry would show 25% before a single
    // data block had been read.
    expect(progress.totalBytes).toBe(16 * GR_CLUSTER);
    expect(progress.bytesDone).toBe(16 * GR_CLUSTER);
    expect(progress.percent).toBe(100);
  });
});
