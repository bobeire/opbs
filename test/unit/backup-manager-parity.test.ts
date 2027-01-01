import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const hoisted = vi.hoisted(() => ({
  runBackup: vi.fn(),
  buildParityAsync: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  detectFilesystemType: vi.fn(() => 'FAT32')
}));

vi.mock('../../src/main/imaging/backup-engine', () => ({
  BackupCoordinator: class {},
  mapJobProgress: (p: unknown) => p
}));

vi.mock('../../src/main/imaging/parity', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/main/imaging/parity')>();
  return { ...actual, buildParityAsync: hoisted.buildParityAsync };
});

vi.mock('../../src/main/utils/media-health', () => ({
  checkMediaHealth: vi.fn(async () => ({ blocked: false, measured: true, warnings: [] }))
}));
vi.mock('../../src/main/utils/recent', () => ({ recordBackupDestination: vi.fn() }));
vi.mock('../../src/main/utils/backup-analytics', () => ({ recordBackupAnalytics: vi.fn() }));
vi.mock('../../src/main/utils/logger', () => ({
  logger: { info: hoisted.info, warn: hoisted.warn, error: vi.fn() }
}));
vi.mock('../../src/main/utils/location', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/main/utils/location')>();
  return {
    ...actual,
    detectFilesystemType: hoisted.detectFilesystemType,
    isNonFilesystemLocation: () => false
  };
});

import { BackupManager } from '../../src/main/backup/manager';

function jobResult(overrides: Record<string, unknown> = {}) {
  return {
    ok: true,
    imagePath: 'E:\\opbs-disk0.opbs',
    totalBytes: 1000,
    bytesWritten: 1000,
    durationMs: 10,
    blocksWritten: 1,
    snapshotsCreated: 1,
    verifiedBlocks: 0,
    warnings: [],
    ...overrides
  };
}

describe('BackupManager parity fallback', () => {
  let dir: string;
  let progress: Array<{ phase: string; currentPartition: string }>;
  let manager: BackupManager;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-manager-parity-'));
    progress = [];
    hoisted.runBackup.mockReset();
    hoisted.buildParityAsync.mockReset();
    hoisted.info.mockReset();
    hoisted.warn.mockReset();
    hoisted.detectFilesystemType.mockClear();
    const coordinator = { runBackup: hoisted.runBackup, cancel: vi.fn() };
    manager = new BackupManager(coordinator as never);
    manager.on('progress', (p: { phase: string; currentPartition: string }) => progress.push(p));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const config = (): never =>
    ({ destinationPath: dir, sourceDiskIndex: 0, sourcePartitions: [0] }) as never;

  it('does not retry parity when the helper already skipped it (FAT32 size limit)', async () => {
    const warnings = [
      'Parity recovery data was not built: parity sidecar would exceed the 4 GB file size limit. The backup itself is complete.'
    ];
    hoisted.runBackup.mockResolvedValue(
      jobResult({ parityBuilt: false, paritySkipped: 'size-limit', warnings })
    );

    const result = await manager.startBackup(config());

    expect(hoisted.buildParityAsync).not.toHaveBeenCalled();
    expect(progress.some((p) => p.phase === 'finalizing')).toBe(false);
    expect(progress.at(-1)?.phase).toBe('completed');
    expect(result.warnings).toEqual(warnings);
    expect(
      hoisted.info.mock.calls.some(([msg]) => String(msg).includes('skipped during capture: parity sidecar exceeds'))
    ).toBe(true);
  });

  it('passes the FAT32 file-size limit to a fallback parity rebuild', async () => {
    hoisted.runBackup.mockResolvedValue(jobResult({ parityBuilt: false }));
    hoisted.buildParityAsync.mockResolvedValue({
      sidecarPath: 'E:\\opbs-disk0.opar',
      groups: 1,
      blocksProtected: 1,
      parityBytes: 10
    });

    await manager.startBackup(config());

    expect(hoisted.buildParityAsync).toHaveBeenCalledTimes(1);
    const [, , options] = hoisted.buildParityAsync.mock.calls[0];
    expect(options).toEqual({ maxBytes: 0xffffffff });
    expect(progress.at(-1)?.phase).toBe('completed');
  });

  it('surfaces a fast parity preflight failure as a warning without failing the backup', async () => {
    hoisted.runBackup.mockResolvedValue(jobResult({ parityBuilt: false }));
    hoisted.buildParityAsync.mockRejectedValue(
      new Error('parity sidecar would exceed the 4.00 GB file size limit (needs 10.20 GB)')
    );

    const result = await manager.startBackup(config());

    expect(result.ok).toBe(true);
    expect(result.warnings.join(' ')).toMatch(/needs 10\.20 GB/);
    expect(hoisted.warn.mock.calls.some(([msg]) => String(msg).includes('Could not build parity'))).toBe(true);
  });
});
