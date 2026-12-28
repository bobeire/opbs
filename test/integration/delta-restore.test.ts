import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { runBackupJob, runRestoreJob } from '../../src/main/helper/job-runner';
import { readImageInfo } from '../../src/main/imaging/image-format';
import type {
  ImagingJob,
  JobResult,
  NativeImagingApi,
  RestoreJob,
  RestoreJobResult
} from '../../src/main/imaging/imaging-job';
import { writeImageFromBytes } from '../helpers/opbs-image';
import { buildCanonicalNtfsVolumeData } from '../helpers/ntfs-resize-fixture';
import { buildNtfsVolumeData } from '../helpers/ntfs-fixture';

const BLOCK = 16 * 1024;
const TARGET_OFFSET = 8192;

function patternBlock(seed: number): Buffer {
  const buf = Buffer.alloc(BLOCK);
  for (let i = 0; i < BLOCK; i++) {
    buf[i] = (seed * 37 + i * 13) & 0xff;
  }
  return buf;
}

function plainVolume(blocks: number): Buffer {
  const raw = Buffer.alloc(blocks * BLOCK);
  for (let b = 0; b < blocks; b++) {
    patternBlock(b + 1).copy(raw, b * BLOCK);
  }
  return raw;
}

interface FileNative extends NativeImagingApi {
  writes: Array<{ offset: number; length: number }>;
}

/** Mock native over a target image file, recording every write. */
function targetFileNative(filePath: string): FileNative {
  const writes: Array<{ offset: number; length: number }> = [];
  return {
    writes,
    createSnapshot: vi.fn(() => ({ id: 'snap', devicePath: '\\\\.\\ShadowCopy1' })),
    deleteSnapshot: vi.fn(() => true),
    getPhysicalDrivePath: vi.fn((diskIndex: number) => `\\\\.\\PhysicalDrive${diskIndex}`),
    readBlocks: vi.fn((_device: string, offset: bigint, length: bigint): Buffer => {
      const fd = fs.openSync(filePath, 'r');
      try {
        const buf = Buffer.alloc(Number(length));
        fs.readSync(fd, buf, 0, buf.length, Number(offset));
        return buf;
      } finally {
        fs.closeSync(fd);
      }
    }),
    writeBlocks: vi.fn((_device: string, offset: bigint, data: Buffer): number => {
      const fd = fs.openSync(filePath, 'r+');
      try {
        fs.writeSync(fd, data, 0, data.length, Number(offset));
      } finally {
        fs.closeSync(fd);
      }
      writes.push({ offset: Number(offset), length: data.length });
      return data.length;
    })
  } as unknown as FileNative;
}

/** Build a target file with `volume` placed at TARGET_OFFSET. */
function writeTargetFile(filePath: string, volume: Buffer): void {
  const content = Buffer.alloc(TARGET_OFFSET + volume.length + 4096);
  volume.copy(content, TARGET_OFFSET);
  fs.writeFileSync(filePath, content);
}

function readTargetVolume(filePath: string, size: number): Buffer {
  const all = fs.readFileSync(filePath);
  return all.subarray(TARGET_OFFSET, TARGET_OFFSET + size);
}

describe('destination-delta restore through the helper', () => {
  let dir: string;
  let imagePath: string;
  let targetPath: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-delta-'));
    imagePath = path.join(dir, 'image.opbs');
    targetPath = path.join(dir, 'target.img');
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  async function restore(options: {
    restoreMode?: RestoreJob['restoreMode'];
    clearFreeSpace?: boolean;
  }): Promise<{ result: RestoreJobResult; native: FileNative }> {
    const jobPath = path.join(dir, 'restore-job.json');
    const resultPath = path.join(dir, 'restore-result.json');
    const progressPath = path.join(dir, 'restore-progress.json');
    const cancelPath = path.join(dir, 'restore-cancel');
    fs.writeFileSync(
      jobPath,
      JSON.stringify({
        type: 'restore',
        imagePath,
        verifyBeforeWrite: false,
        ...(options.restoreMode ? { restoreMode: options.restoreMode } : {}),
        ...(options.clearFreeSpace !== undefined ? { clearFreeSpace: options.clearFreeSpace } : {}),
        targets: [
          {
            partitionIndex: 0,
            diskIndex: 0,
            diskDevicePath: targetPath,
            offset: TARGET_OFFSET,
            label: 'P0'
          }
        ]
      } as RestoreJob)
    );
    const native = targetFileNative(targetPath);
    await runRestoreJob(jobPath, resultPath, progressPath, cancelPath, native);
    const result = JSON.parse(fs.readFileSync(resultPath, 'utf-8')) as RestoreJobResult;
    return { result, native };
  }

  it('delta-exact skips identical blocks and produces byte-identical output', async () => {
    const raw = plainVolume(12);
    writeImageFromBytes(imagePath, raw, BLOCK);
    const target = Buffer.from(raw);
    patternBlock(101).copy(target, 3 * BLOCK);
    patternBlock(102).copy(target, 9 * BLOCK);
    writeTargetFile(targetPath, target);

    const { result, native } = await restore({ restoreMode: 'delta-exact', clearFreeSpace: false });
    expect(result.ok).toBe(true);
    expect(result.blocksWritten).toBe(2);
    expect(result.bytesWritten).toBe(2 * BLOCK);
    expect(native.writes.length).toBe(2);
    expect(native.writes.map((w) => w.offset).sort((a, b) => a - b)).toEqual([
      TARGET_OFFSET + 3 * BLOCK,
      TARGET_OFFSET + 9 * BLOCK
    ]);
    expect(result.warnings).toContain('Delta restore skipped 10 block(s) (10 unchanged)');
    expect(readTargetVolume(targetPath, raw.length).equals(raw)).toBe(true);
  });

  it('defaults to a full restore that writes every block', async () => {
    const raw = plainVolume(12);
    writeImageFromBytes(imagePath, raw, BLOCK);
    const target = Buffer.from(raw);
    patternBlock(101).copy(target, 3 * BLOCK);
    writeTargetFile(targetPath, target);

    const { result, native } = await restore({ clearFreeSpace: false });
    expect(result.ok).toBe(true);
    expect(result.blocksWritten).toBe(12);
    expect(native.writes.length).toBe(12);
    expect(result.warnings.some((w) => w.includes('Delta restore skipped'))).toBe(false);
    expect(readTargetVolume(targetPath, raw.length).equals(raw)).toBe(true);
  });

  it('delta-ntfs skips free-in-both blocks, preserves their stale bytes, and still writes changed allocated blocks', async () => {
    // Capture a used-blocks-only image of a 64-cluster NTFS volume. The
    // canonical fixture allocates clusters 0..15, so with 16 KiB blocks only
    // blocks 0..3 are captured; blocks 4..15 are free space (absent).
    const volume = buildCanonicalNtfsVolumeData();
    const backupJobPath = path.join(dir, 'backup-job.json');
    const backupResultPath = path.join(dir, 'backup-result.json');
    fs.writeFileSync(
      backupJobPath,
      JSON.stringify({
        type: 'backup',
        imagePath,
        blockSize: BLOCK,
        compressionLevel: 0,
        verificationEnabled: false,
        usedBlocksOnly: true,
        ...(process.platform !== 'win32' ? { allowInconsistentCapture: true } : {}),
        partitions: [
          { diskIndex: 0, partitionIndex: 0, size: volume.length, offset: 0, label: 'P0', readSource: 'physical' }
        ]
      } as ImagingJob)
    );
    const backupNative = {
      createSnapshot: vi.fn(() => ({ id: 'snap', devicePath: '\\\\.\\ShadowCopy1' })),
      deleteSnapshot: vi.fn(() => true),
      getPhysicalDrivePath: vi.fn(() => '\\\\.\\PhysicalDrive0'),
      readBlocks: vi.fn((_device: string, offset: bigint, length: bigint): Buffer =>
        Buffer.from(volume.subarray(Number(offset), Number(offset) + Number(length)))
      ),
      writeBlocks: vi.fn(() => 0)
    } as unknown as NativeImagingApi;
    await runBackupJob(
      backupJobPath,
      backupResultPath,
      path.join(dir, 'backup-progress.json'),
      path.join(dir, 'backup-cancel'),
      backupNative
    );
    const backupResult = JSON.parse(fs.readFileSync(backupResultPath, 'utf-8')) as JobResult;
    expect(backupResult.ok).toBe(true);
    const info = readImageInfo(imagePath);
    expect(info.blocks.map((b) => b.blockIndex).sort((a, b) => a - b)).toEqual([0, 1, 2, 3]);

    // The target is the same volume with one allocated block changed and stale
    // data sitting in two free (absent-from-image) blocks.
    const target = Buffer.from(volume);
    patternBlock(201).copy(target, 3 * BLOCK);
    Buffer.alloc(BLOCK, 0xee).copy(target, 5 * BLOCK);
    Buffer.alloc(BLOCK, 0xdd).copy(target, 7 * BLOCK);
    writeTargetFile(targetPath, target);

    // delta-ntfs: writes block 3 only; blocks 4..15 stay untouched even
    // though clearFreeSpace is on by default.
    const { result, native } = await restore({ restoreMode: 'delta-ntfs' });
    expect(result.ok).toBe(true);
    expect(result.blocksWritten).toBe(1);
    expect(native.writes.length).toBe(1);
    expect(native.writes[0].offset).toBe(TARGET_OFFSET + 3 * BLOCK);
    expect(result.freeBlocksCleared ?? 0).toBe(0);
    expect(result.warnings).toContain(
      'Delta restore skipped 15 block(s) (3 unchanged, 12 free in both filesystems)'
    );
    const restored = readTargetVolume(targetPath, volume.length);
    expect(restored.subarray(0, 4 * BLOCK).equals(volume.subarray(0, 4 * BLOCK))).toBe(true);
    expect(restored.subarray(5 * BLOCK, 6 * BLOCK).equals(Buffer.alloc(BLOCK, 0xee))).toBe(true);
    expect(restored.subarray(7 * BLOCK, 8 * BLOCK).equals(Buffer.alloc(BLOCK, 0xdd))).toBe(true);

    // delta-exact on a fresh copy of the same target still zeroes the blocks
    // absent from the image (clearFreeSpace), so the result is byte-identical
    // to a full restore.
    writeTargetFile(targetPath, target);
    const exact = await restore({ restoreMode: 'delta-exact' });
    expect(exact.result.ok).toBe(true);
    expect(exact.result.blocksWritten).toBe(1);
    expect(exact.result.freeBlocksCleared).toBe(12);
    expect(exact.result.warnings).toContain('Delta restore skipped 3 block(s) (3 unchanged)');
    const exactRestored = readTargetVolume(targetPath, volume.length);
    const expected = Buffer.from(volume);
    // The capture only had blocks 0..3; zeros everywhere else.
    expected.fill(0, 4 * BLOCK);
    expect(exactRestored.equals(expected)).toBe(true);

    // Full restore writes all four captured blocks and zeroes the same gaps.
    writeTargetFile(targetPath, target);
    const full = await restore({});
    expect(full.result.ok).toBe(true);
    expect(full.result.blocksWritten).toBe(4);
    expect(full.result.freeBlocksCleared).toBe(12);
    expect(readTargetVolume(targetPath, volume.length).equals(expected)).toBe(true);
  });

  it('delta-ntfs only skips blocks free in both bitmaps', async () => {
    // Image: clusters 40..63 free => blocks 10..15 free in the image.
    const imageVolume = buildNtfsVolumeData({ freeClusters: Array.from({ length: 24 }, (_, i) => 40 + i) });
    // Target: clusters 40..43 and 48..63 free; block 10 is free in both,
    // block 11 (clusters 44..47) is allocated on the target, blocks 12..15 are
    // free in both.
    const targetFree = [...Array.from({ length: 4 }, (_, i) => 40 + i), ...Array.from({ length: 16 }, (_, i) => 48 + i)];
    const targetVolume = buildNtfsVolumeData({ freeClusters: targetFree });
    patternBlock(301).copy(targetVolume, 5 * BLOCK);
    Buffer.alloc(BLOCK, 0xaa).copy(targetVolume, 11 * BLOCK);
    Buffer.alloc(BLOCK, 0xee).copy(targetVolume, 10 * BLOCK);

    writeImageFromBytes(imagePath, imageVolume, BLOCK);
    writeTargetFile(targetPath, targetVolume);

    const { result, native } = await restore({ restoreMode: 'delta-ntfs', clearFreeSpace: false });
    expect(result.ok).toBe(true);
    // Block 1 carries the $Bitmap (the two bitmaps differ), block 5
    // (allocated, changed) and block 11 (allocated on target, changed) are
    // written; block 10 (free in both) is skipped despite differing bytes,
    // and blocks 12..15 (free in both) are skipped too.
    expect(result.blocksWritten).toBe(3);
    expect(native.writes.length).toBe(3);
    expect(native.writes.map((w) => w.offset - TARGET_OFFSET).sort((a, b) => a - b)).toEqual([
      1 * BLOCK,
      5 * BLOCK,
      11 * BLOCK
    ]);
    expect(result.warnings).toContain(
      'Delta restore skipped 13 block(s) (8 unchanged, 5 free in both filesystems)'
    );
    const restored = readTargetVolume(targetPath, imageVolume.length);
    expect(restored.subarray(5 * BLOCK, 6 * BLOCK).equals(imageVolume.subarray(5 * BLOCK, 6 * BLOCK))).toBe(true);
    expect(restored.subarray(11 * BLOCK, 12 * BLOCK).equals(imageVolume.subarray(11 * BLOCK, 12 * BLOCK))).toBe(true);
    expect(restored.subarray(10 * BLOCK, 11 * BLOCK).equals(Buffer.alloc(BLOCK, 0xee))).toBe(true);
  });

  it('falls back to byte comparison when delta-ntfs metadata is unavailable', async () => {
    const raw = plainVolume(8);
    writeImageFromBytes(imagePath, raw, BLOCK);
    const target = Buffer.from(raw);
    patternBlock(401).copy(target, 2 * BLOCK);
    writeTargetFile(targetPath, target);

    const { result, native } = await restore({ restoreMode: 'delta-ntfs', clearFreeSpace: false });
    expect(result.ok).toBe(true);
    expect(result.blocksWritten).toBe(1);
    expect(native.writes.length).toBe(1);
    expect(result.warnings.some((w) => w.includes('Delta NTFS: cannot read the image NTFS allocation map'))).toBe(true);
    expect(result.warnings).toContain('Delta restore skipped 7 block(s) (7 unchanged)');
    expect(readTargetVolume(targetPath, raw.length).equals(raw)).toBe(true);
  });
});
