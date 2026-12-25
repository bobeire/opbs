import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { runBackupJob, runRestoreJob } from '../../src/main/helper/job-runner';
import { loadNative } from '../../src/main/utils/native-loader';
import type { ImagingJob, NativeImagingApi, RestoreJob } from '../../src/main/imaging/imaging-job';

const BLOCK = 16 * 1024;

function blockPattern(seed: number, size: number): Buffer {
  const buf = Buffer.alloc(size);
  for (let i = 0; i < size; i++) {
    buf[i] = (seed * 31 + i * 7) & 0xff;
  }
  return buf;
}

/** Enough of the native API to capture one partition with the backup helper. */
function createMockNative(): NativeImagingApi {
  return {
    createSnapshot: vi.fn(() => ({ id: 'snap', devicePath: '\\\\.\\ShadowCopy1' })),
    deleteSnapshot: vi.fn(() => true),
    getPhysicalDrivePath: vi.fn((diskIndex: number) => `\\\\.\\PhysicalDrive${diskIndex}`),
    writeBlocks: vi.fn(() => 0),
    readBlocks: vi.fn((_device: string, _offset: bigint, length: bigint): Buffer =>
      blockPattern(3, Number(length))
    )
  };
}

// The real addon is the point of this test: restoring into a file must work
// through the actual POSIX/Win32 raw I/O, not a mock.
let realNative: Record<string, unknown> | null = null;
try {
  realNative = loadNative<Record<string, unknown>>();
} catch {
  realNative = null;
}

describe.skipIf(!realNative)('restore into a file through the real native addon', () => {
  let dir: string;
  let jobPath: string;
  let resultPath: string;
  let progressPath: string;
  let cancelPath: string;
  let imagePath: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-real-restore-'));
    jobPath = path.join(dir, 'job.json');
    resultPath = path.join(dir, 'result.json');
    progressPath = path.join(dir, 'progress.json');
    cancelPath = path.join(dir, 'cancel');
    imagePath = path.join(dir, 'image.opbs');
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('writes the restored blocks into the file', async () => {
    // 1. Capture a two-block partition into an image (mocked source disk).
    fs.writeFileSync(
      jobPath,
      JSON.stringify({
        type: 'backup',
        imagePath,
        blockSize: BLOCK,
        compressionLevel: 0,
        verificationEnabled: false,
        // Linux has no VSS: this synthetic capture explicitly accepts a live
        // (no-snapshot) read, the same flag the GUI/CLI sets on Linux.
        ...(process.platform !== 'win32' ? { allowInconsistentCapture: true } : {}),
        partitions: [
          {
            diskIndex: 0,
            partitionIndex: 2,
            size: BLOCK * 2,
            offset: 122683392,
            label: 'Partition 2',
            readSource: 'physical'
          }
        ]
      } as ImagingJob)
    );
    await runBackupJob(jobPath, resultPath, progressPath, cancelPath, createMockNative());

    // 2. Restore it into a regular file using the real addon for the writes.
    const targetFile = path.join(dir, 'target.img');
    fs.writeFileSync(targetFile, Buffer.alloc(64 * 1024));
    const targetOffset = 4096;
    fs.writeFileSync(
      jobPath,
      JSON.stringify({
        type: 'restore',
        imagePath,
        verifyBeforeWrite: false,
        // Exercises the post-restore adaptation hook without invoking DISM:
        // an invalid explicit root must report hardwareAdapt.ok:false while
        // leaving the verified disk restore result ok:true.
        hardwareAdapt: { driverPaths: [], windowsRoot: path.join(dir, 'not-a-windows-root') },
        targets: [
          {
            partitionIndex: 2,
            diskIndex: 0,
            diskDevicePath: targetFile,
            offset: targetOffset,
            label: 'Partition 2'
          }
        ]
      } as RestoreJob)
    );

    await runRestoreJob(
      jobPath,
      resultPath,
      progressPath,
      cancelPath,
      realNative as unknown as NativeImagingApi
    );

    const result = JSON.parse(fs.readFileSync(resultPath, 'utf-8'));
    expect(result.ok).toBe(true);
    expect(result.hardwareAdapt).toMatchObject({ ok: false, attempted: false });
    expect(result.hardwareAdapt.error).toMatch(/No offline Windows installation/);
    expect(result.warnings.join(' ')).toMatch(/Hardware adaptation failed/);
    const restored = fs.readFileSync(targetFile);
    expect(restored.subarray(targetOffset, targetOffset + BLOCK)).toEqual(blockPattern(3, BLOCK));
  });
});
