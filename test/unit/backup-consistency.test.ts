import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  backupConsistencyError,
  formatBackupConsistency,
  type BackupConsistency
} from '../../src/main/backup/consistency';
import { recordBackupAnalytics, readAnalytics } from '../../src/main/utils/backup-analytics';
import { buildFleetReport } from '../../src/main/fleet/report';
import { FLEET_SCHEMA_VERSION, validateCheckin } from '../../src/main/fleet/schema';
import { FLEET_DASHBOARD_HTML } from '../../src/main/fleet/dashboard';
import { runBackupJob } from '../../src/main/helper/job-runner';
import type { ImagingJob, JobResult, NativeImagingApi } from '../../src/main/imaging/imaging-job';

const BLOCK = 16 * 1024;

function tempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function baseDestination(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    directory: 'D:\\Backups',
    exists: true,
    imageCount: 1,
    chainCount: 1,
    completeChains: 1,
    brokenChains: 0,
    unparseableImages: 0,
    lastBackupAt: Date.now(),
    lastBackupImage: 'D:\\Backups\\pc.opbs',
    lastBackupBytes: 1000,
    lastBackupIncremental: false,
    anomalyOk: true,
    criticalAnomalies: 0,
    warningAnomalies: 0,
    drillTotal: 0,
    drillFailed: 0,
    drillLastAt: null,
    drillLastOk: null,
    ...overrides
  };
}

function checkinWith(destination: Record<string, unknown>): Record<string, unknown> {
  return {
    schema: FLEET_SCHEMA_VERSION,
    machineId: 'machine-1',
    hostname: 'PC-1',
    os: { platform: 'win32', release: '10', arch: 'x64' },
    appVersion: '1.16.9',
    sentAt: Date.now(),
    destinations: [destination],
    media: []
  };
}

describe('backup consistency provenance (Phase C1)', () => {
  it('validates modes, adapter pairing and partition counts', () => {
    expect(backupConsistencyError({
      mode: 'vss-writers',
      snapshottedPartitions: 1,
      livePartitions: 0
    })).toBeNull();
    expect(backupConsistencyError({
      mode: 'snapshot-adapter',
      adapter: 'postgresql',
      snapshottedPartitions: 1,
      livePartitions: 0
    })).toBeNull();
    expect(backupConsistencyError({
      mode: 'local-hooks',
      snapshottedPartitions: 0,
      livePartitions: 2
    })).toBeNull();

    const bad = (value: unknown, pattern: RegExp) => {
      const error = backupConsistencyError(value);
      expect(error).not.toBeNull();
      if (error) expect(error).toMatch(pattern);
    };
    bad(null, /must be an object/);
    bad({ mode: 'vss-something', snapshottedPartitions: 1, livePartitions: 0 }, /mode must be one of/);
    bad({ mode: 'snapshot-adapter', snapshottedPartitions: 1, livePartitions: 0 }, /adapter must be one of/);
    bad({ mode: 'snapshot-adapter', adapter: 'oracle', snapshottedPartitions: 1, livePartitions: 0 }, /adapter must be one of/);
    bad({ mode: 'live-crash', adapter: 'sqlite', snapshottedPartitions: 0, livePartitions: 1 }, /only valid when mode is snapshot-adapter/);
    bad({ mode: 'live-crash', snapshottedPartitions: -1, livePartitions: 1 }, /non-negative integer/);
    bad({ mode: 'live-crash', snapshottedPartitions: 0, livePartitions: 1.5 }, /non-negative integer/);
    bad({ mode: 'live-crash', snapshottedPartitions: 0 }, /livePartitions must be/);
  });

  it('formats compact labels for status output', () => {
    expect(formatBackupConsistency({ mode: 'snapshot-adapter', adapter: 'postgresql', snapshottedPartitions: 1, livePartitions: 0 })).toBe('snapshot-adapter:postgresql');
    expect(formatBackupConsistency({ mode: 'snapshot-adapter', adapter: 'sqlite', snapshottedPartitions: 0, livePartitions: 1 })).toBe('snapshot-adapter:sqlite (1 live)');
    expect(formatBackupConsistency({ mode: 'local-hooks', snapshottedPartitions: 2, livePartitions: 0 })).toBe('local-hooks');
    expect(formatBackupConsistency({ mode: 'vss-writers', snapshottedPartitions: 1, livePartitions: 0 })).toBe('vss-writers');
    expect(formatBackupConsistency({ mode: 'vss-crash', snapshottedPartitions: 1, livePartitions: 0 })).toBe('vss-crash');
    expect(formatBackupConsistency({ mode: 'mixed', snapshottedPartitions: 1, livePartitions: 1 })).toBe('mixed (1 live)');
    expect(formatBackupConsistency({ mode: 'live-crash', snapshottedPartitions: 0, livePartitions: 2 })).toBe('live-crash (2 live)');
  });

  it('validates lastBackupConsistency in fleet check-ins and keeps it optional', () => {
    expect(validateCheckin(checkinWith(baseDestination()))).toMatchObject({ ok: true });
    const valid = {
      mode: 'snapshot-adapter',
      adapter: 'mysql',
      snapshottedPartitions: 1,
      livePartitions: 0
    };
    expect(validateCheckin(checkinWith(baseDestination({ lastBackupConsistency: valid })))).toMatchObject({ ok: true });
    expect(validateCheckin(checkinWith(baseDestination({ lastBackupConsistency: null })))).toMatchObject({ ok: true });

    const invalid = validateCheckin(
      checkinWith(baseDestination({ lastBackupConsistency: { mode: 'snapshot-adapter', snapshottedPartitions: 1, livePartitions: 0 } }))
    );
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) expect(invalid.error).toMatch(/lastBackupConsistency\.adapter/);

    const invalid2 = validateCheckin(
      checkinWith(baseDestination({ lastBackupConsistency: { mode: 'bogus', snapshottedPartitions: 1, livePartitions: 0 } }))
    );
    expect(invalid2.ok).toBe(false);
    if (!invalid2.ok) expect(invalid2.error).toMatch(/lastBackupConsistency\.mode/);
  });

  it('persists consistency in backup analytics and exposes it in fleet reports', async () => {
    const dir = tempDir('opbs-consistency-report-');
    try {
      const consistency: BackupConsistency = {
        mode: 'snapshot-adapter',
        adapter: 'postgresql',
        snapshottedPartitions: 2,
        livePartitions: 0
      };
      const imagePath = path.join(dir, 'pc.opbs');
      recordBackupAnalytics(dir, imagePath, {
        totalBytes: 4096,
        bytesWritten: 1024,
        blocksWritten: 1,
        incremental: false,
        durationMs: 1000,
        consistency
      });
      const entries = readAnalytics(dir);
      expect(entries).toHaveLength(1);
      expect(entries[0].consistency).toEqual(consistency);

      const checkin = await buildFleetReport({
        directories: [dir],
        appVersion: '1.16.9',
        hostname: 'PC-1',
        includeMedia: false
      });
      expect(checkin.destinations[0].lastBackupConsistency).toEqual(consistency);

      // Older analytics entries without provenance map to null, never a guess.
      const oldEntry = { ...entries[0] };
      delete oldEntry.consistency;
      fs.writeFileSync(path.join(dir, 'opbs-analytics.json'), JSON.stringify([oldEntry], null, 2));
      const legacy = await buildFleetReport({
        directories: [dir],
        appVersion: '1.16.9',
        hostname: 'PC-1',
        includeMedia: false
      });
      expect(legacy.destinations[0].lastBackupConsistency).toBeNull();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('ships a Consistency column and provenance labels in the dashboard', () => {
    const html = FLEET_DASHBOARD_HTML;
    expect(html).toContain('<th>Consistency</th>');
    expect(html).toContain('function consistency(checkin)');
    expect(html).toContain('lastBackupConsistency');
    expect(html).toContain("'snapshot-adapter:'");
    expect(html).toContain("'vss-writers'");
    expect(html).toContain('<th>Policies</th>');
    expect(html).toContain('/api/fleet');
  });
});

describe('job runner consistency provenance', () => {
  let dir: string;
  let jobPath: string;
  let resultPath: string;
  let progressPath: string;
  let cancelPath: string;
  let imagePath: string;

  beforeEach(() => {
    dir = tempDir('opbs-consistency-job-');
    jobPath = path.join(dir, 'job.json');
    resultPath = path.join(dir, 'result.json');
    progressPath = path.join(dir, 'progress.json');
    cancelPath = path.join(dir, 'cancel');
    imagePath = path.join(dir, 'backup.opbs');
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function mockNative(): NativeImagingApi {
    return {
      createSnapshotSet: vi.fn((paths: string[]) =>
        paths.map((_p, i) => ({ id: `snap-${i}`, devicePath: `\\\\.\\ShadowCopy${i}` }))
      ),
      createSnapshot: vi.fn((p: string) => ({ id: 'snap-0', devicePath: `\\\\.\\ShadowCopy-${path.basename(p)}` })),
      deleteSnapshot: vi.fn(() => true),
      getPhysicalDrivePath: vi.fn((diskIndex: number) => `\\\\.\\PhysicalDrive${diskIndex}`),
      readBlocks: vi.fn((_device: string, _offset: bigint, length: bigint) => Buffer.alloc(Number(length), 0)),
      writeBlocks: vi.fn(() => 0)
    } as unknown as NativeImagingApi;
  }

  const volumePartition = (partitionIndex: number, offset: number) => ({
    diskIndex: 0,
    partitionIndex,
    size: BLOCK,
    offset,
    label: `P${partitionIndex}`,
    readSource: 'volume' as const,
    volumeDevicePath: `\\\\?\\Volume{vol-${partitionIndex}}\\`
  });
  const physicalPartition = (partitionIndex: number, offset: number) => ({
    diskIndex: 0,
    partitionIndex,
    size: BLOCK,
    offset,
    label: `P${partitionIndex}`,
    readSource: 'physical' as const
  });

  async function run(
    job: Partial<ImagingJob>,
    platform: NodeJS.Platform = 'win32'
  ): Promise<JobResult> {
    const fullJob = {
      type: 'backup',
      imagePath,
      blockSize: BLOCK,
      compressionLevel: 0,
      verificationEnabled: false,
      partitions: [volumePartition(2, 122683392)],
      ...job
    } as ImagingJob;
    fs.writeFileSync(jobPath, JSON.stringify(fullJob));
    await runBackupJob(jobPath, resultPath, progressPath, cancelPath, mockNative(), undefined, platform);
    return JSON.parse(fs.readFileSync(resultPath, 'utf-8')) as JobResult;
  }

  it('reports vss-writers for a Windows VSS application-consistent capture', async () => {
    const result = await run({});
    expect(result.ok).toBe(true);
    expect(result.consistency).toEqual({
      mode: 'vss-writers',
      snapshottedPartitions: 1,
      livePartitions: 0
    });
  });

  it('reports vss-crash when VSS writer coordination was skipped', async () => {
    const result = await run({ vssConsistency: 'crash' });
    expect(result.ok).toBe(true);
    expect(result.consistency).toEqual({
      mode: 'vss-crash',
      snapshottedPartitions: 1,
      livePartitions: 0
    });
  });

  it('reports mixed when only some partitions are frozen', async () => {
    const result = await run({
      partitions: [volumePartition(2, 122683392), physicalPartition(4, 999669366784)]
    });
    expect(result.ok).toBe(true);
    expect(result.consistency).toEqual({
      mode: 'mixed',
      snapshottedPartitions: 1,
      livePartitions: 1
    });
  });

  it('reports live-crash for a Linux live capture with no adapter or hooks', async () => {
    const result = await run(
      { partitions: [physicalPartition(2, 122683392)], allowInconsistentCapture: true },
      'linux'
    );
    expect(result.ok).toBe(true);
    expect(result.consistency).toEqual({
      mode: 'live-crash',
      snapshottedPartitions: 0,
      livePartitions: 1
    });
  });
});
