import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type { RestoreVhdJob } from '../../src/main/imaging/restore-engine';
import type { RestoreJobResult } from '../../src/main/imaging/imaging-job';
import type { PipeClient } from '../../src/main/utils/pipe-ipc';
import { runRestoreVhdJob } from '../../src/main/helper/restore-vhd-job';
import { runRestoreJob } from '../../src/main/helper/job-runner';
import { attachAndDiscoverDisk, detachWithRetries } from '../../src/main/helper/vhd-attach';
import { createVirtualDiskFile } from '../../src/main/utils/virtual-disk';

vi.mock('../../src/main/utils/virtual-disk', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/main/utils/virtual-disk')>();
  const fsPromises = await import('fs');
  return {
    ...actual,
    createVirtualDiskFile: vi.fn((target: { path: string }) => {
      fsPromises.writeFileSync(target.path, 'created-vhd');
    })
  };
});

vi.mock('../../src/main/helper/vhd-attach', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/main/helper/vhd-attach')>();
  return {
    ...actual,
    attachAndDiscoverDisk: vi.fn(async () => ({ diskIndex: 7, attachedByUs: true })),
    detachWithRetries: vi.fn(async () => undefined)
  };
});

vi.mock('../../src/main/helper/job-runner', () => ({
  runRestoreJob: vi.fn()
}));

vi.mock('../../src/main/imaging/restore-engine', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/main/imaging/restore-engine')>();
  return {
    ...actual,
    RestoreEngine: class {
      async buildJob(config: { imagePath: string }) {
        return { type: 'restore', imagePath: config.imagePath, targets: [] };
      }
    }
  };
});

const MiB = 1048576;
const VIRTUAL_SIZE = 5 * MiB;

function restoreResult(overrides: Partial<RestoreJobResult> = {}): RestoreJobResult {
  return {
    ok: true,
    imagePath: 'image.opbs',
    totalBytes: 4 * MiB,
    bytesWritten: 1234,
    durationMs: 5,
    blocksWritten: 1,
    targetsRestored: 1,
    verifiedBeforeWrite: false,
    warnings: [],
    ...overrides
  };
}

describe('runRestoreVhdJob one-click VM disk conversion', () => {
  let dir: string;
  let jobPath: string;
  let resultPath: string;
  let progressPath: string;
  let cancelPath: string;
  let outputPath: string;
  let pipe: PipeClient & { send: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-convert-vhd-'));
    jobPath = path.join(dir, 'job.json');
    resultPath = path.join(dir, 'result.json');
    progressPath = path.join(dir, 'progress.json');
    cancelPath = path.join(dir, 'cancel');
    outputPath = path.join(dir, 'vm.vhdx');
    pipe = { send: vi.fn(() => true) } as unknown as PipeClient & { send: ReturnType<typeof vi.fn> };

    vi.mocked(createVirtualDiskFile).mockClear();
    vi.mocked(createVirtualDiskFile).mockImplementation((target) => {
      fs.writeFileSync(target.path, 'created-vhd');
    });
    vi.mocked(attachAndDiscoverDisk).mockClear();
    vi.mocked(attachAndDiscoverDisk).mockResolvedValue({ diskIndex: 7, attachedByUs: true });
    vi.mocked(detachWithRetries).mockClear();
    vi.mocked(detachWithRetries).mockResolvedValue(undefined);
    vi.mocked(runRestoreJob).mockClear();
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function writeConvertJob(vmDiskConvert: { overwrite?: boolean } = { overwrite: false }): void {
    const imagePath = path.join(dir, 'image.opbs');
    fs.writeFileSync(imagePath, 'image');
    const job: RestoreVhdJob = {
      type: 'restore-vhd',
      config: {
        imagePath,
        targetVirtualDisk: {
          path: outputPath,
          virtualSize: VIRTUAL_SIZE,
          format: 'vhdx',
          type: 'dynamic'
        },
        targetPartitions: [0],
        vmDiskConvert
      }
    };
    fs.writeFileSync(jobPath, JSON.stringify(job));
  }

  function run(): Promise<void> {
    return runRestoreVhdJob(jobPath, resultPath, progressPath, cancelPath, undefined, pipe);
  }

  function readResult(): RestoreJobResult {
    return JSON.parse(fs.readFileSync(resultPath, 'utf-8')) as RestoreJobResult;
  }

  it('writes to a sibling temp file, detaches, then moves the disk into place', async () => {
    writeConvertJob();
    vi.mocked(runRestoreJob).mockImplementation(async (_job, innerResultPath) => {
      fs.writeFileSync(innerResultPath!, JSON.stringify(restoreResult()));
    });

    await run();

    const result = readResult();
    expect(result.ok).toBe(true);
    expect(result.vmDisk).toEqual({
      outputPath,
      format: 'vhdx',
      virtualSize: VIRTUAL_SIZE,
      type: 'dynamic'
    });
    expect(fs.readFileSync(outputPath, 'utf8')).toBe('created-vhd');
    expect(fs.readdirSync(dir).filter((name) => name.includes('.opbs-tmp-'))).toEqual([]);

    const created = vi.mocked(createVirtualDiskFile).mock.calls[0][0];
    expect(path.dirname(created.path)).toBe(dir);
    expect(created.path).not.toBe(outputPath);
    expect(path.extname(created.path)).toBe('.vhdx');
    expect(created.path).toContain('.opbs-tmp-');
    expect(vi.mocked(attachAndDiscoverDisk)).toHaveBeenCalledWith(
      created.path,
      expect.any(Object)
    );
    expect(vi.mocked(detachWithRetries)).toHaveBeenCalledWith(created.path);
    expect(pipe.send).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'result', ok: true })
    );
  });

  it('keeps an existing output and removes the temp disk when the restore fails', async () => {
    fs.writeFileSync(outputPath, 'old-disk');
    writeConvertJob({ overwrite: true });
    vi.mocked(runRestoreJob).mockImplementation(async (_job, innerResultPath) => {
      fs.writeFileSync(
        innerResultPath!,
        JSON.stringify(restoreResult({ ok: false, error: 'write failed' }))
      );
    });

    await run();

    const result = readResult();
    expect(result.ok).toBe(false);
    expect(result.error).toBe('write failed');
    expect(result.vmDisk).toBeUndefined();
    expect(fs.readFileSync(outputPath, 'utf8')).toBe('old-disk');
    expect(fs.readdirSync(dir).filter((name) => name.includes('.opbs-tmp-'))).toEqual([]);
    expect(fs.existsSync(`${resultPath}.inner`)).toBe(false);
  });

  it('refuses an existing output without overwrite and runs nothing', async () => {
    fs.writeFileSync(outputPath, 'old-disk');
    writeConvertJob({ overwrite: false });

    await run();

    const result = readResult();
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/already exists/);
    expect(fs.readFileSync(outputPath, 'utf8')).toBe('old-disk');
    expect(createVirtualDiskFile).not.toHaveBeenCalled();
    expect(attachAndDiscoverDisk).not.toHaveBeenCalled();
    expect(runRestoreJob).not.toHaveBeenCalled();
  });

  it('reports cancellation before creating the disk', async () => {
    writeConvertJob();
    fs.writeFileSync(cancelPath, '1');

    await run();

    const result = readResult();
    expect(result.ok).toBe(false);
    expect(result.cancelled).toBe(true);
    expect(createVirtualDiskFile).not.toHaveBeenCalled();
    expect(fs.existsSync(outputPath)).toBe(false);
  });

  it('reports a failed final move and leaves the completed temp disk in place', async () => {
    // An output path that is a non-empty directory makes the rename fail.
    fs.mkdirSync(outputPath);
    fs.writeFileSync(path.join(outputPath, 'keep.txt'), 'keep');
    writeConvertJob({ overwrite: true });
    vi.mocked(runRestoreJob).mockImplementation(async (_job, innerResultPath) => {
      fs.writeFileSync(innerResultPath!, JSON.stringify(restoreResult()));
    });

    await run();

    const result = readResult();
    const tempPath = vi.mocked(createVirtualDiskFile).mock.calls[0][0].path;
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/could not be moved/);
    expect(result.error).toContain(tempPath);
    expect(fs.readFileSync(path.join(outputPath, 'keep.txt'), 'utf8')).toBe('keep');
    expect(fs.readFileSync(tempPath, 'utf8')).toBe('created-vhd');
    expect(vi.mocked(detachWithRetries)).toHaveBeenCalledWith(tempPath);
  });
});
