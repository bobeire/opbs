import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  DEFAULT_HOOK_TIMEOUT_SECONDS,
  MAX_HOOK_ARGS,
  MAX_HOOK_TIMEOUT_SECONDS,
  runSnapshotHook,
  validateSnapshotHooks,
  type SnapshotHook,
  type SnapshotHooksSpec
} from '../../src/main/imaging/snapshot-hooks';
import { validateBackupPolicy } from '../../src/main/fleet/schema';
import { runBackupJob } from '../../src/main/helper/job-runner';
import type { ImagingJob, JobResult, NativeImagingApi } from '../../src/main/imaging/imaging-job';

const BLOCK = 16 * 1024;
const NODE = process.execPath;

function tempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

describe('snapshot hook validation', () => {
  const base = { command: NODE, args: ['-e', '0'] };

  it('normalizes defaults and accepts args, cwd, timeout and onPostFailure', () => {
    const parsed = validateSnapshotHooks({ pre: base, post: base });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.hooks).toEqual({
      pre: { command: NODE, args: ['-e', '0'], timeoutMs: DEFAULT_HOOK_TIMEOUT_SECONDS * 1000 },
      post: { command: NODE, args: ['-e', '0'], timeoutMs: DEFAULT_HOOK_TIMEOUT_SECONDS * 1000 },
      onPostFailure: 'fail'
    });

    const cwd = os.tmpdir();
    const withOptions = validateSnapshotHooks({
      pre: { command: NODE, timeoutSeconds: 120, cwd },
      post: { command: NODE, args: [], timeoutSeconds: 1 },
      onPostFailure: 'warn'
    });
    expect(withOptions.ok).toBe(true);
    if (withOptions.ok) {
      expect(withOptions.hooks.pre).toEqual({ command: NODE, args: [], cwd, timeoutMs: 120_000 });
      expect(withOptions.hooks.post.timeoutMs).toBe(1000);
      expect(withOptions.hooks.onPostFailure).toBe('warn');
    }
  });

  it('rejects malformed hooks, missing pre/post pairs and unknown fields', () => {
    const bad = (value: unknown, pattern: RegExp) => {
      const result = validateSnapshotHooks(value);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toMatch(pattern);
    };
    bad(null, /must be an object/);
    bad([], /must be an object/);
    bad({ pre: base }, /post is required.*quiesced/i);
    bad({ post: base }, /pre is required/);
    bad({ pre: base, post: base, extra: true }, /extra is not a recognized field/);
    bad({ pre: { ...base, shell: true }, post: base }, /pre\.shell is not a recognized field/);
    bad({ pre: { command: 'hook.exe' }, post: base }, /absolute path/);
    bad({ pre: { command: '' }, post: base }, /absolute path/);
    bad({ pre: { command: `${NODE}\n--x` }, post: base }, /absolute path/);
    bad({ pre: { ...base, command: `${NODE}\0x` }, post: base }, /absolute path/);
    bad({ pre: { ...base, args: 'x' }, post: base }, /args must be an array/);
    bad({ pre: { ...base, args: Array.from({ length: MAX_HOOK_ARGS + 1 }, () => 'x') }, post: base }, /at most/);
    bad({ pre: { ...base, args: [1] }, post: base }, /args\[0\] must be a string/);
    bad({ pre: { ...base, args: ['ok', 'no\0pe'] }, post: base }, /must not contain NUL/);
    bad({ pre: { ...base, cwd: 'relative' }, post: base }, /cwd must be a non-empty absolute path/);
    bad({ pre: { ...base, timeoutSeconds: 0 }, post: base }, /timeoutSeconds must be an integer/);
    bad({ pre: { ...base, timeoutSeconds: MAX_HOOK_TIMEOUT_SECONDS + 1 }, post: base }, /timeoutSeconds/);
    bad({ pre: { ...base, timeoutSeconds: 1.5 }, post: base }, /timeoutSeconds/);
    bad({ pre: { ...base, timeoutSeconds: '30' }, post: base }, /timeoutSeconds/);
    bad({ pre: base, post: base, onPostFailure: 'ignore' }, /onPostFailure must be "fail" or "warn"/);
  });

  it('refuses snapshotHooks in fleet-distributed backup policies', () => {
    const result = validateBackupPolicy({
      kind: 'backup',
      sourceDiskIndex: 0,
      sourcePartitions: [1],
      destinationPath: 'D:\\Backups',
      snapshotHooks: { pre: base, post: base }
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/local-only.*fleet policies/);
  });
});

describe('runSnapshotHook', () => {
  let dir: string;

  beforeEach(() => {
    dir = tempDir('opbs-hook-run-');
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('runs an absolute command without a shell, passes phase/image/cwd and returns output', async () => {
    const marker = path.join(dir, 'marker.json');
    const code = [
      "const fs = require('fs');",
      "fs.writeFileSync(process.argv[1], JSON.stringify({",
      '  phase: process.env.OPBS_HOOK_PHASE,',
      '  imagePath: process.env.OPBS_IMAGE_PATH,',
      '  cwd: process.cwd()',
      '}));',
      "process.stdout.write('hook output ok');"
    ].join('\n');
    const hook: SnapshotHook = {
      command: NODE,
      args: ['-e', code, marker],
      cwd: dir,
      timeoutMs: 5000
    };
    const output = await runSnapshotHook(hook, { phase: 'pre', imagePath: 'X:\\backups\\pc.opbs' });
    expect(output).toBe('hook output ok');
    const seen = JSON.parse(fs.readFileSync(marker, 'utf-8')) as {
      phase: string;
      imagePath: string;
      cwd: string;
    };
    expect(seen.phase).toBe('pre');
    expect(seen.imagePath).toBe('X:\\backups\\pc.opbs');
    expect(path.resolve(seen.cwd).toLowerCase()).toBe(path.resolve(dir).toLowerCase());
  });

  it('rejects on non-zero exit and includes the code and captured stderr', async () => {
    const hook: SnapshotHook = {
      command: NODE,
      args: ['-e', "process.stderr.write('database is not accepting connections'); process.exit(7)"],
      timeoutMs: 5000
    };
    await expect(runSnapshotHook(hook, { phase: 'post' })).rejects.toThrow(
      /exited with code 7.*database is not accepting connections/s
    );
  });

  it('kills a hook that exceeds its timeout', async () => {
    const hook: SnapshotHook = {
      command: NODE,
      args: ['-e', 'setInterval(() => {}, 1000)'],
      timeoutMs: 200
    };
    const started = Date.now();
    await expect(runSnapshotHook(hook, { phase: 'post' })).rejects.toThrow(/timed out after 200 ms/);
    expect(Date.now() - started).toBeLessThan(3000);
  });

  it('reports a missing executable clearly', async () => {
    const hook: SnapshotHook = {
      command: path.join(dir, 'no-such-hook.exe'),
      args: [],
      timeoutMs: 5000
    };
    await expect(runSnapshotHook(hook, { phase: 'pre' })).rejects.toThrow(/could not start/);
  });
});

describe('snapshot hooks in backup jobs', () => {
  let dir: string;
  let hookScript: string;
  let jobPath: string;
  let resultPath: string;
  let progressPath: string;
  let cancelPath: string;
  let imagePath: string;
  let eventLog: string;

  beforeEach(() => {
    dir = tempDir('opbs-hook-job-');
    hookScript = path.join(dir, 'hook.js');
    fs.writeFileSync(
      hookScript,
      [
        "'use strict';",
        "const fs = require('fs');",
        'const log = process.argv[2];',
        "const failPhase = process.argv[3] || '';",
        'const phase = process.env.OPBS_HOOK_PHASE;',
        "fs.appendFileSync(log, phase + '\\n');",
        'if (phase === failPhase) {',
        "  process.stderr.write('hook-failed-' + phase);",
        '  process.exit(9);',
        '}'
      ].join('\n')
    );
    jobPath = path.join(dir, 'job.json');
    resultPath = path.join(dir, 'result.json');
    progressPath = path.join(dir, 'progress.json');
    cancelPath = path.join(dir, 'cancel');
    imagePath = path.join(dir, 'backup.opbs');
    eventLog = path.join(dir, 'events.log');
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const hooks = (
    failPhase = '',
    onPostFailure?: 'fail' | 'warn'
  ): SnapshotHooksSpec => ({
    pre: { command: NODE, args: [hookScript, eventLog, failPhase], timeoutSeconds: 10 },
    post: { command: NODE, args: [hookScript, eventLog, failPhase], timeoutSeconds: 10 },
    ...(onPostFailure ? { onPostFailure } : {})
  });

  const makeJob = (
    hookSpec: unknown,
    opts: { readSource?: 'volume' | 'physical'; linux?: boolean; vssConsistency?: 'application' | 'crash' } = {}
  ): ImagingJob =>
    ({
      type: 'backup',
      imagePath,
      blockSize: BLOCK,
      compressionLevel: 0,
      verificationEnabled: false,
      partitions: [
        {
          diskIndex: 0,
          partitionIndex: 2,
          size: BLOCK,
          offset: 122683392,
          label: 'Partition 2',
          readSource: opts.readSource ?? 'volume',
          ...(opts.readSource === 'physical'
            ? {}
            : { volumeDevicePath: '\\\\?\\Volume{vol-1}\\' })
        }
      ],
      ...(opts.linux ? { allowInconsistentCapture: true } : {}),
      ...(opts.vssConsistency ? { vssConsistency: opts.vssConsistency } : {}),
      snapshotHooks: hookSpec
    }) as ImagingJob;

  const writeJob = (job: ImagingJob): void => {
    fs.writeFileSync(jobPath, JSON.stringify(job));
  };

  const readResult = (): JobResult =>
    JSON.parse(fs.readFileSync(resultPath, 'utf-8')) as JobResult;

  const events = (): string[] =>
    fs.existsSync(eventLog)
      ? fs.readFileSync(eventLog, 'utf-8').trim().split('\n').filter(Boolean)
      : [];

  function loggingNative(options: { failSnapshot?: boolean } = {}) {
    const mark = (event: string): void => {
      fs.appendFileSync(eventLog, `${event}\n`);
    };
    return {
      createSnapshotSet: vi.fn((paths: string[]) => {
        mark('snapshot');
        if (options.failSnapshot) {
          throw new Error("VSS operation 'DoSnapshotSet' failed with HRESULT 0x80042306");
        }
        return paths.map((_p, i) => ({ id: `snap-${i}`, devicePath: `\\\\.\\ShadowCopy${i}` }));
      }),
      createSnapshot: vi.fn((volumePath: string) => {
        mark('snapshot');
        if (options.failSnapshot) {
          throw new Error("VSS operation 'DoSnapshotSet' failed with HRESULT 0x80042306");
        }
        return { id: 'snap-0', devicePath: `\\\\.\\ShadowCopy-${path.basename(volumePath)}` };
      }),
      deleteSnapshot: vi.fn(() => true),
      getPhysicalDrivePath: vi.fn((diskIndex: number) => `\\\\.\\PhysicalDrive${diskIndex}`),
      readBlocks: vi.fn((_device: string, _offset: bigint, length: bigint) => {
        mark('read');
        return Buffer.alloc(Number(length), 0x5a);
      }),
      writeBlocks: vi.fn(() => 0)
    } as unknown as NativeImagingApi & {
      createSnapshotSet: ReturnType<typeof vi.fn>;
      deleteSnapshot: ReturnType<typeof vi.fn>;
      readBlocks: ReturnType<typeof vi.fn>;
    };
  }

  it('Windows: runs pre -> snapshot -> post -> read, releasing the app before the long capture', async () => {
    writeJob(makeJob(hooks()));
    const native = loggingNative();
    await runBackupJob(jobPath, resultPath, progressPath, cancelPath, native, undefined, 'win32');

    const result = readResult();
    expect(result.ok).toBe(true);
    expect(result.snapshotHooks).toEqual({ pre: 'completed', post: 'completed' });
    expect(result.consistency).toEqual({
      mode: 'local-hooks',
      snapshottedPartitions: 1,
      livePartitions: 0
    });
    const seen = events();
    expect(seen.slice(0, 3)).toEqual(['pre', 'snapshot', 'post']);
    expect(seen).toContain('read');
    expect(seen.indexOf('read')).toBeGreaterThan(seen.indexOf('post'));
    expect(native.deleteSnapshot).toHaveBeenCalled();
  });

  it('Linux live capture: keeps the app quiesced through all reads, then runs post last', async () => {
    writeJob(makeJob(hooks(), { readSource: 'physical', linux: true }));
    const native = loggingNative();
    await runBackupJob(jobPath, resultPath, progressPath, cancelPath, native, undefined, 'linux');

    const result = readResult();
    expect(result.ok).toBe(true);
    expect(result.snapshotsCreated).toBe(0);
    expect(result.snapshotHooks).toEqual({ pre: 'completed', post: 'completed' });
    expect(result.consistency).toEqual({
      mode: 'local-hooks',
      snapshottedPartitions: 0,
      livePartitions: 1
    });
    const seen = events();
    expect(seen[0]).toBe('pre');
    expect(seen[seen.length - 1]).toBe('post');
    expect(seen.filter((e) => e === 'read').length).toBeGreaterThan(0);
    expect(seen).not.toContain('snapshot');
  });

  it('aborts before any snapshot or read when the pre hook fails, and does not run post', async () => {
    writeJob(makeJob(hooks('pre')));
    const native = loggingNative();
    await runBackupJob(jobPath, resultPath, progressPath, cancelPath, native, undefined, 'win32');

    const result = readResult();
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/Pre-snapshot hook failed/);
    expect(result.error).toMatch(/hook-failed-pre/);
    expect(result.snapshotHooks).toEqual({ pre: 'failed', post: 'skipped' });
    expect(events()).toEqual(['pre']);
    expect(native.createSnapshotSet).not.toHaveBeenCalled();
    expect(native.readBlocks).not.toHaveBeenCalled();
    expect(fs.existsSync(imagePath)).toBe(false);
  });

  it('runs the post hook to release the app when snapshot creation fails', async () => {
    writeJob(makeJob(hooks()));
    const native = loggingNative({ failSnapshot: true });
    await runBackupJob(jobPath, resultPath, progressPath, cancelPath, native, undefined, 'win32');

    const result = readResult();
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/Failed to create VSS snapshot/);
    expect(result.snapshotHooks).toEqual({ pre: 'completed', post: 'completed' });
    expect(events().slice(0, 2)).toEqual(['pre', 'snapshot']);
    expect(events()).toContain('post');
    expect(native.readBlocks).not.toHaveBeenCalled();
    expect(fs.existsSync(imagePath)).toBe(false);
  });

  it('fails the job by default when the post hook fails after the snapshot', async () => {
    writeJob(makeJob(hooks('post')));
    const native = loggingNative();
    await runBackupJob(jobPath, resultPath, progressPath, cancelPath, native, undefined, 'win32');

    const result = readResult();
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/Post-snapshot hook failed/);
    expect(result.error).toMatch(/may still be quiesced/);
    expect(result.error).toMatch(/hook-failed-post/);
    expect(result.snapshotHooks).toEqual({ pre: 'completed', post: 'failed' });
    expect(events()).toContain('post');
    expect(native.readBlocks).not.toHaveBeenCalled();
    expect(fs.existsSync(imagePath)).toBe(false);
    expect(native.deleteSnapshot).toHaveBeenCalled();
  });

  it('records a warning and keeps the image when onPostFailure is "warn"', async () => {
    writeJob(makeJob(hooks('post', 'warn')));
    const native = loggingNative();
    await runBackupJob(jobPath, resultPath, progressPath, cancelPath, native, undefined, 'win32');

    const result = readResult();
    expect(result.ok).toBe(true);
    expect(result.snapshotHooks).toEqual({ pre: 'completed', post: 'failed' });
    expect(result.warnings.join('\n')).toMatch(/Post-snapshot hook failed/);
    expect(result.warnings.join('\n')).toMatch(/may still be quiesced/);
    expect(result.warnings.join('\n')).toMatch(/onPostFailure is "warn"/);
    expect(fs.existsSync(imagePath)).toBe(true);
    const seen = events();
    expect(seen.slice(0, 3)).toEqual(['pre', 'snapshot', 'post']);
    expect(seen).toContain('read');
  });

  it('releases the app when a Linux live capture fails before post', async () => {
    writeJob(
      makeJob(
        hooks('', 'fail'),
        { readSource: 'physical', linux: true }
      )
    );
    const native = loggingNative();
    (native.readBlocks as ReturnType<typeof vi.fn>).mockImplementation(() => {
      fs.appendFileSync(eventLog, 'read\n');
      throw new Error('read failed: EIO');
    });
    await runBackupJob(jobPath, resultPath, progressPath, cancelPath, native, undefined, 'linux');

    const result = readResult();
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/read failed: EIO|Backup aborted/);
    expect(result.snapshotHooks).toEqual({ pre: 'completed', post: 'completed' });
    const seen = events();
    expect(seen[0]).toBe('pre');
    expect(seen[seen.length - 1]).toBe('post');
    expect(fs.existsSync(imagePath)).toBe(false);
  });

  it('rejects malformed hooks before creating an image or calling the native layer', async () => {
    writeJob(makeJob({ pre: { command: NODE } }));
    const native = loggingNative();
    await runBackupJob(jobPath, resultPath, progressPath, cancelPath, native, undefined, 'win32');

    const result = readResult();
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/Invalid snapshotHooks/);
    expect(result.error).toMatch(/post is required/);
    expect(native.createSnapshotSet).not.toHaveBeenCalled();
    expect(events()).toEqual([]);
    expect(fs.existsSync(imagePath)).toBe(false);
  });
});
