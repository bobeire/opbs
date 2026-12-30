import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { runRestoreJob } from '../../src/main/helper/job-runner';
import { NativeImagingApi, RestoreJob, RestoreJobResult } from '../../src/main/imaging/imaging-job';
import { COMPRESSION_NONE } from '../../src/main/imaging/image-format';
import { writeImageFromBytes } from '../helpers/opbs-image';
import { buildXfsFixture, XFS_HELLO } from '../helpers/xfs-fixture';
import {
  parseXfsSuperblock,
  readXfsAgf,
  readXfsDirectory,
  readXfsFileData,
  readXfsInode
} from '../../src/main/imaging/fs/xfs';
import { extReader } from '../helpers/ext-fixture';

const markerRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-xfs-marker-'));
const savedSystemDrive = process.env.SystemDrive;
process.env.SystemDrive = markerRoot;
afterAll(() => {
  process.env.SystemDrive = savedSystemDrive;
  fs.rmSync(markerRoot, { recursive: true, force: true });
});

describe('XFS grow-on-restore through the restore helper', () => {
  let dir: string;
  let jobPath: string;
  let resultPath: string;
  let progressPath: string;
  let cancelPath: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-xfs-restore-'));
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

  it('grows the XFS filesystem when the target partition is larger than the capture', async () => {
    const fx = buildXfsFixture({ agblocks: 100, lastAgLength: 64 });
    const imagePath = path.join(dir, 'xfs.opbs');
    writeImageFromBytes(imagePath, fx.data, 4096, COMPRESSION_NONE);

    const targetOffset = 1048576;
    const targetSize = 180 * 4096;
    fs.writeFileSync(
      jobPath,
      JSON.stringify({
        type: 'restore',
        imagePath,
        verifyBeforeWrite: false,
        targets: [{ partitionIndex: 0, diskIndex: 3, offset: targetOffset, size: targetSize, label: 'XFS root' }]
      } as RestoreJob)
    );
    const { native, target } = makeNative(targetSize, targetOffset);
    await runRestoreJob(jobPath, resultPath, progressPath, cancelPath, native);

    const result = JSON.parse(fs.readFileSync(resultPath, 'utf-8')) as RestoreJobResult;
    expect(result.ok).toBe(true);
    expect(result.warnings.some((w) => /Grew filesystem on XFS root from 671744 to 737280 bytes \(XFS, 16 blocks added\)/.test(w))).toBe(true);

    // Reassemble the restored partition from the writes and read it back as a
    // grown filesystem: new geometry, free space, and all files still intact.
    const reader = extReader(target);
    const sb = parseXfsSuperblock(reader);
    expect(sb).toMatchObject({ agblocks: 100, agcount: 2, dblocks: 180 });
    expect(sb.fdblocks).toBe(fx.geometry.fdblocks + 16);
    expect(readXfsAgf(reader, sb, 1).agf).toMatchObject({ length: 80, freeblks: 76, longest: 76 });
    const root = readXfsInode(reader, sb, sb.rootino);
    expect(readXfsDirectory(reader, sb, root).some((e) => e.name === 'hello.txt')).toBe(true);
    const hello = readXfsInode(reader, sb, fx.inodes['hello.txt']);
    expect(readXfsFileData(reader, sb, hello).equals(XFS_HELLO)).toBe(true);
  });

  it('warns and keeps the old filesystem when XFS cannot grow into a new allocation group', async () => {
    const fx = buildXfsFixture(); // 2 full AGs of 64 blocks: any growth needs a new AG
    const imagePath = path.join(dir, 'xfs-full.opbs');
    writeImageFromBytes(imagePath, fx.data, 4096, COMPRESSION_NONE);

    const targetOffset = 1048576;
    const targetSize = fx.data.length + 16 * 4096;
    fs.writeFileSync(
      jobPath,
      JSON.stringify({
        type: 'restore',
        imagePath,
        verifyBeforeWrite: false,
        targets: [{ partitionIndex: 0, diskIndex: 3, offset: targetOffset, size: targetSize, label: 'XFS root' }]
      } as RestoreJob)
    );
    const { native, target } = makeNative(targetSize, targetOffset);
    await runRestoreJob(jobPath, resultPath, progressPath, cancelPath, native);

    const result = JSON.parse(fs.readFileSync(resultPath, 'utf-8')) as RestoreJobResult;
    expect(result.ok).toBe(true);
    expect(result.warnings.some((w) => /Could not grow filesystem on XFS root .*new allocation group/.test(w))).toBe(true);

    const reader = extReader(target);
    const sb = parseXfsSuperblock(reader);
    expect(sb).toMatchObject({ agblocks: 64, agcount: 2, dblocks: 128 });
    const hello = readXfsInode(reader, sb, fx.inodes['hello.txt']);
    expect(readXfsFileData(reader, sb, hello).equals(XFS_HELLO)).toBe(true);
  });
});
