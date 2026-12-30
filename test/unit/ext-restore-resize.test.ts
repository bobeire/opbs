import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { runRestoreJob } from '../../src/main/helper/job-runner';
import { NativeImagingApi, RestoreJob, RestoreJobResult } from '../../src/main/imaging/imaging-job';
import { COMPRESSION_NONE } from '../../src/main/imaging/image-format';
import { writeImageFromBytes } from '../helpers/opbs-image';
import { buildExtResizeFixture, ERF_HELLO, ERF_ROOT_INO, extResizeReader } from '../helpers/ext-resize-fixture';
import {
  parseExtSuperblock,
  readExtDirectoryEntries,
  readExtFileData,
  readExtInode
} from '../../src/main/imaging/fs/ext';
import {
  createExtResizeContext,
  readExtGroupDescriptor,
  readExtSuperblockU64,
  verifyExtDescriptorChecksum
} from '../../src/main/imaging/fs/ext-resize';

const markerRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-ext-marker-'));
const savedSystemDrive = process.env.SystemDrive;
process.env.SystemDrive = markerRoot;
afterAll(() => {
  process.env.SystemDrive = savedSystemDrive;
  fs.rmSync(markerRoot, { recursive: true, force: true });
});

function readHello(data: Buffer): Buffer {
  const reader = extResizeReader(data);
  const layout = parseExtSuperblock(reader);
  const root = readExtInode(reader, layout, ERF_ROOT_INO);
  expect(readExtDirectoryEntries(reader, layout, root).some((e) => e.name === 'hello.txt')).toBe(true);
  const hello = readExtInode(reader, layout, 3);
  return readExtFileData(reader, layout, hello);
}

describe('ext4 grow/shrink through the restore helper', () => {
  let dir: string;
  let jobPath: string;
  let resultPath: string;
  let progressPath: string;
  let cancelPath: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-ext-restore-'));
    jobPath = path.join(dir, 'job.json');
    resultPath = path.join(dir, 'result.json');
    progressPath = path.join(dir, 'progress.json');
    cancelPath = path.join(dir, 'cancel');
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function makeNative(
    targetSize: number,
    baseOffset: number
  ): { native: NativeImagingApi; target: Buffer; writes: Array<[bigint, Buffer]> } {
    const target = Buffer.alloc(targetSize);
    const writes: Array<[bigint, Buffer]> = [];
    const native = {
      getPhysicalDrivePath: vi.fn((diskIndex: number) => `\\\\.\\PhysicalDrive${diskIndex}`),
      writeBlocks: vi.fn((_device: string, offset: bigint, data: Buffer) => {
        writes.push([offset, Buffer.from(data)]);
        const start = Number(offset) - baseOffset;
        if (start >= 0 && start < target.length) {
          data.copy(target, start, 0, Math.min(data.length, target.length - start));
        }
        return data.length;
      }),
      readBlocks: vi.fn(() => Buffer.alloc(0))
    } as unknown as NativeImagingApi;
    return { native, target, writes };
  }

  it('grows an ext4 filesystem onto a larger target with new block groups', async () => {
    const fx = buildExtResizeFixture({ groupCount: 2 });
    const imagePath = path.join(dir, 'ext-grow.opbs');
    writeImageFromBytes(imagePath, fx.data, 4096, COMPRESSION_NONE);
    const newBlocks = fx.firstDataBlock + 3 * fx.blocksPerGroup; // 385 blocks
    const targetSize = newBlocks * fx.blockSize;
    const targetOffset = 1048576;
    fs.writeFileSync(
      jobPath,
      JSON.stringify({
        type: 'restore',
        imagePath,
        verifyBeforeWrite: false,
        targets: [{ partitionIndex: 0, diskIndex: 3, offset: targetOffset, size: targetSize, label: 'ext root' }]
      } as RestoreJob)
    );

    const { native, target } = makeNative(targetSize, targetOffset);
    await runRestoreJob(jobPath, resultPath, progressPath, cancelPath, native);
    const result = JSON.parse(fs.readFileSync(resultPath, 'utf-8')) as RestoreJobResult;
    expect(result.ok).toBe(true);
    expect(
      result.warnings.some((w) =>
        new RegExp(
          `Grew filesystem on ext root from ${fx.data.length} to ${targetSize} bytes \\(ext, ${newBlocks - fx.blocksCount} blocks added\\)`
        ).test(w)
      )
    ).toBe(true);

    const ctx = createExtResizeContext(extResizeReader(target));
    expect(ctx.layout.blocksCount).toBe(newBlocks);
    expect(ctx.layout.groupCount).toBe(3);
    expect(readExtSuperblockU64(ctx.superblock, 0x0c, 0x158)).toBeGreaterThan(fx.freeBlocks);
    for (let g = 0; g < 3; g++) {
      expect(verifyExtDescriptorChecksum(ctx, readExtGroupDescriptor(ctx, extResizeReader(target), g).raw, g)).toBe(true);
    }
    expect(readHello(target).equals(ERF_HELLO)).toBe(true);
  });

  it('shrinks an ext4 filesystem onto a smaller target and removes trailing empty groups', async () => {
    const fx = buildExtResizeFixture({ groupCount: 4 });
    const imagePath = path.join(dir, 'ext-shrink.opbs');
    writeImageFromBytes(imagePath, fx.data, 4096, COMPRESSION_NONE);
    const newBlocks = fx.firstDataBlock + 2 * fx.blocksPerGroup; // 257 blocks
    const targetSize = newBlocks * fx.blockSize;
    const targetOffset = 1048576;
    fs.writeFileSync(
      jobPath,
      JSON.stringify({
        type: 'restore',
        imagePath,
        verifyBeforeWrite: false,
        targets: [{ partitionIndex: 0, diskIndex: 3, offset: targetOffset, size: targetSize, label: 'ext root' }]
      } as RestoreJob)
    );

    const { native, target } = makeNative(targetSize, targetOffset);
    await runRestoreJob(jobPath, resultPath, progressPath, cancelPath, native);
    const result = JSON.parse(fs.readFileSync(resultPath, 'utf-8')) as RestoreJobResult;
    expect(result.ok).toBe(true);
    expect(
      result.warnings.some((w) =>
        w.includes(`Shrank filesystem on ext root from ${fx.data.length} to ${targetSize} bytes (513 -> 257 blocks)`)
      )
    ).toBe(true);

    const ctx = createExtResizeContext(extResizeReader(target));
    expect(ctx.layout.blocksCount).toBe(newBlocks);
    expect(ctx.layout.groupCount).toBe(2);
    expect(readExtSuperblockU64(ctx.superblock, 0x0c, 0x158)).toBe(225);
    expect(readHello(target).equals(ERF_HELLO)).toBe(true);
  });

  it('fails before writing anything when an ext4 shrink would cut off allocated data', async () => {
    const fx = buildExtResizeFixture({ groupCount: 2, dataInLastGroup: true });
    const imagePath = path.join(dir, 'ext-shrink-bad.opbs');
    writeImageFromBytes(imagePath, fx.data, 4096, COMPRESSION_NONE);
    const newBlocks = fx.firstDataBlock + fx.blocksPerGroup + 90;
    const targetSize = newBlocks * fx.blockSize;
    const targetOffset = 1048576;
    fs.writeFileSync(
      jobPath,
      JSON.stringify({
        type: 'restore',
        imagePath,
        verifyBeforeWrite: false,
        targets: [{ partitionIndex: 0, diskIndex: 3, offset: targetOffset, size: targetSize, label: 'ext root' }]
      } as RestoreJob)
    );

    const { native, writes } = makeNative(targetSize, targetOffset);
    await runRestoreJob(jobPath, resultPath, progressPath, cancelPath, native);
    const result = JSON.parse(fs.readFileSync(resultPath, 'utf-8')) as RestoreJobResult;
    expect(result.ok).toBe(false);
    expect(result.error ?? '').toMatch(/Cannot shrink.*would be cut off/i);
    expect(writes).toHaveLength(0);
  });
});
