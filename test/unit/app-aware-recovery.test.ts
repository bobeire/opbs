import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { execFileSync } from 'child_process';
import { Client as PgClient } from 'pg';
import mysql from 'mysql2/promise';
import { runBackupJob, runRestoreJob } from '../../src/main/helper/job-runner';
import {
  RestoreEngine,
  resolveRestoreSourceConsistency
} from '../../src/main/imaging/restore-engine';
import type { DiskEnumerator } from '../../src/main/utils/disk-enumerator';
import {
  createSnapshotAdapterSession,
  validateSnapshotAdapter,
  type SnapshotAdapterSession
} from '../../src/main/imaging/snapshot-adapters';
import type {
  ImagingJob,
  JobResult,
  NativeImagingApi,
  RestoreJob,
  RestoreJobResult
} from '../../src/main/imaging/imaging-job';
import {
  encodeBlockFrame,
  encodeBlockIndexEntry,
  encodeHeader,
  encodePartitionEntry,
  crc32,
  HEADER_SIZE,
  PARTITION_TABLE_ENTRY_SIZE,
  IMAGE_VERSION,
  FLAG_HAS_BLOCK_INDEX,
  type BlockRecord,
  type ImageHeader,
  type PartitionEntryMeta
} from '../../src/main/imaging/image-format';
import {
  readImageConsistency,
  recordBackupAnalytics
} from '../../src/main/utils/backup-analytics';
import { readDrillHistory, recordDrillResult } from '../../src/main/utils/drill-history';
import type { BackupConsistency } from '../../src/main/backup/consistency';

vi.setConfig({ testTimeout: 300_000, hookTimeout: 120_000 });

function tempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function readJson<T>(file: string): T {
  return JSON.parse(fs.readFileSync(file, 'utf-8')) as T;
}

type SqliteTestDb = {
  exec(sql: string): void;
  prepare(sql: string): {
    get(...params: unknown[]): unknown;
    all(...params: unknown[]): unknown[];
  };
  close(): void;
};

const sqliteCtor: (new (file: string) => SqliteTestDb) | null = (() => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('node:sqlite') as { DatabaseSync: new (file: string) => SqliteTestDb };
    return mod.DatabaseSync;
  } catch {
    return null;
  }
})();
const describeSqlite = sqliteCtor ? describe : describe.skip;

/** Minimal valid `.opbs` image with one full partition (used for provenance tests). */
function writeTestImage(imagePath: string, payload = Buffer.alloc(8192, 0x41)): void {
  const blockSize = 4096;
  const blockCount = Math.ceil(payload.length / blockSize);
  const partition: PartitionEntryMeta = {
    partitionIndex: 0,
    size: payload.length,
    offsetOnDisk: 1048576,
    firstBlockFileOffset: 0,
    blockCount
  };
  const blocks: BlockRecord[] = [];
  const frames: Buffer[] = [];
  let cursor = HEADER_SIZE + PARTITION_TABLE_ENTRY_SIZE;
  partition.firstBlockFileOffset = cursor;
  for (let b = 0; b < blockCount; b++) {
    const raw = Buffer.alloc(blockSize);
    payload.copy(raw, 0, b * blockSize, Math.min(payload.length, (b + 1) * blockSize));
    const frame = encodeBlockFrame(raw, raw);
    blocks.push({
      partitionIndex: 0,
      blockIndex: b,
      fileOffset: cursor,
      rawSize: blockSize,
      compSize: blockSize,
      rawCrc32: crc32(raw)
    });
    frames.push(frame);
    cursor += frame.length;
  }
  const header: ImageHeader = {
    version: IMAGE_VERSION,
    timestamp: Date.now(),
    totalBytes: payload.length,
    blockSize,
    compressionId: 0,
    partitionCount: 1,
    flags: FLAG_HAS_BLOCK_INDEX,
    blockIndexOffset: cursor,
    cipherId: 0,
    kdfIterations: 0,
    salt: Buffer.alloc(16),
    baseImagePath: '',
    sourceDiskModel: '',
    sourceDiskSerial: ''
  };
  const fd = fs.openSync(imagePath, 'w+');
  try {
    let pos = 0;
    const write = (buf: Buffer): void => {
      fs.writeSync(fd, buf, 0, buf.length, pos);
      pos += buf.length;
    };
    write(encodeHeader(header));
    write(encodePartitionEntry(partition));
    for (const frame of frames) write(frame);
    const count = Buffer.alloc(8);
    count.writeBigUInt64LE(BigInt(blocks.length));
    write(count);
    for (const block of blocks) write(encodeBlockIndexEntry(block));
  } finally {
    fs.closeSync(fd);
  }
}

function fakeEnumerator(): DiskEnumerator {
  return {
    getDisks: vi.fn(async () => []),
    getPartitions: vi.fn(async () => []),
    isDiskBlank: vi.fn(() => true),
    getPhysicalDrivePath: vi.fn(() => ''),
    getVolumePath: vi.fn(async () => null)
  } as unknown as DiskEnumerator;
}

const VALID_CONSISTENCY: BackupConsistency = {
  mode: 'snapshot-adapter',
  adapter: 'postgresql',
  snapshottedPartitions: 2,
  livePartitions: 0
};

describe('restore and drill consistency provenance (Phase C3)', () => {
  let dir: string;

  beforeEach(() => {
    dir = tempDir('opbs-c3-provenance-');
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('reads valid per-image provenance from analytics and ignores legacy/malformed entries', () => {
    const imagePath = path.join(dir, 'pc.opbs');
    writeTestImage(imagePath);
    expect(readImageConsistency(imagePath)).toBeUndefined();

    recordBackupAnalytics(dir, imagePath, {
      totalBytes: 8192,
      bytesWritten: 4096,
      blocksWritten: 1,
      durationMs: 10,
      consistency: VALID_CONSISTENCY
    });
    expect(readImageConsistency(imagePath)).toEqual(VALID_CONSISTENCY);

    // Malformed provenance is ignored rather than trusted/reported.
    const analyticsFile = path.join(dir, 'opbs-analytics.json');
    const entries = readJson<Array<Record<string, unknown>>>(analyticsFile);
    entries[0].consistency = { mode: 'bogus', snapshottedPartitions: 1, livePartitions: 0 };
    fs.writeFileSync(analyticsFile, JSON.stringify(entries));
    expect(readImageConsistency(imagePath)).toBeUndefined();
  });

  it('resolves the newest applied delta provenance and falls back to the full image', () => {
    const fullDir = path.join(dir, 'full');
    const deltaDir = path.join(dir, 'delta');
    fs.mkdirSync(fullDir);
    fs.mkdirSync(deltaDir);
    const full = path.join(fullDir, 'pc-full.opbs');
    writeTestImage(full);
    const delta = path.join(deltaDir, 'pc-delta.opbs');
    writeTestImage(delta);

    const fullConsistency: BackupConsistency = {
      mode: 'vss-writers',
      snapshottedPartitions: 1,
      livePartitions: 0
    };
    const deltaConsistency: BackupConsistency = {
      mode: 'local-hooks',
      snapshottedPartitions: 2,
      livePartitions: 0
    };
    recordBackupAnalytics(fullDir, full, {
      totalBytes: 8192,
      bytesWritten: 4096,
      blocksWritten: 1,
      durationMs: 10,
      consistency: fullConsistency
    });
    recordBackupAnalytics(deltaDir, delta, {
      totalBytes: 8192,
      bytesWritten: 4096,
      blocksWritten: 1,
      durationMs: 10,
      consistency: deltaConsistency
    });

    expect(resolveRestoreSourceConsistency({ imagePath: full })).toEqual(fullConsistency);
    expect(
      resolveRestoreSourceConsistency({ imagePath: full, applyDeltas: false })
    ).toEqual(fullConsistency);
    expect(
      resolveRestoreSourceConsistency({ imagePath: full, applyDeltas: [delta] })
    ).toEqual(deltaConsistency);
  });

  it('carries sourceConsistency through RestoreEngine.buildJob and the helper result', async () => {
    const imagePath = path.join(dir, 'pc.opbs');
    writeTestImage(imagePath);
    recordBackupAnalytics(dir, imagePath, {
      totalBytes: 8192,
      bytesWritten: 4096,
      blocksWritten: 1,
      durationMs: 10,
      consistency: VALID_CONSISTENCY
    });

    const targetFile = path.join(dir, 'target.img');
    const engine = new RestoreEngine(fakeEnumerator());
    const job = await engine.buildJob({
      imagePath,
      targetFile,
      targetPartitions: [0],
      writePartitionTable: false,
      verifyBeforeWrite: false,
      validateAfterWrite: false
    });
    expect(job.sourceConsistency).toEqual(VALID_CONSISTENCY);

    const jobPath = path.join(dir, 'restore-job.json');
    const resultPath = path.join(dir, 'restore-result.json');
    const progressPath = path.join(dir, 'restore-progress.json');
    const cancelPath = path.join(dir, 'restore-cancel');
    fs.writeFileSync(jobPath, JSON.stringify(job));

    const native = {
      createSnapshot: vi.fn(),
      deleteSnapshot: vi.fn(),
      getPhysicalDrivePath: vi.fn(() => ''),
      readBlocks: vi.fn(() => Buffer.alloc(0)),
      writeBlocks: vi.fn((device: string, offset: bigint, data: Buffer) => {
        const fd = fs.openSync(device, 'r+');
        try {
          fs.writeSync(fd, data, 0, data.length, Number(offset));
        } finally {
          fs.closeSync(fd);
        }
        return data.length;
      })
    } as unknown as NativeImagingApi;

    await runRestoreJob(jobPath, resultPath, progressPath, cancelPath, native);
    const result = readJson<RestoreJobResult>(resultPath);
    expect(result.ok).toBe(true);
    expect(result.sourceConsistency).toEqual(VALID_CONSISTENCY);
    const restored = fs.readFileSync(targetFile);
    expect(restored.subarray(1048576, 1048576 + 8192)).toEqual(Buffer.alloc(8192, 0x41));
  });

  it('persists sourceConsistency in the restore-drill history record', () => {
    const imagePath = path.join(dir, 'pc.opbs');
    recordDrillResult(imagePath, {
      ok: true,
      targetDiskIndex: 1,
      partitionsValidated: 2,
      durationMs: 1234,
      sourceConsistency: VALID_CONSISTENCY
    });
    const history = readDrillHistory(dir);
    expect(history[path.resolve(imagePath)]).toMatchObject({
      ok: true,
      targetDiskIndex: 1,
      partitionsValidated: 2,
      sourceConsistency: VALID_CONSISTENCY
    });
  });
});

describeSqlite('SQLite WAL multi-volume backup/restore recovery (Phase C3)', () => {
  let dir: string;
  let writer: SqliteTestDb | null = null;

  beforeEach(() => {
    dir = tempDir('opbs-c3-sqlite-');
  });

  afterEach(() => {
    if (writer) {
      try {
        writer.close();
      } catch {
        /* already closed */
      }
      writer = null;
    }
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const open = (file: string): SqliteTestDb =>
    new (sqliteCtor as NonNullable<typeof sqliteCtor>)(file);

  it('restores committed rows from data + WAL volumes captured in one adapter-guarded job', async () => {
    const sourceDir = path.join(dir, 'source');
    fs.mkdirSync(sourceDir);
    const dbFile = path.join(sourceDir, 'app.sqlite');
    const walFile = `${dbFile}-wal`;

    // Real WAL-mode database: committed rows live in the -wal file while the
    // connection stays open and auto-checkpoint is disabled.
    writer = open(dbFile);
    writer.exec('PRAGMA journal_mode=WAL');
    writer.exec('PRAGMA wal_autocheckpoint=0');
    writer.exec('CREATE TABLE items (id INTEGER PRIMARY KEY, name TEXT)');
    writer.exec("INSERT INTO items VALUES (1, 'alpha'), (2, 'beta'), (3, 'gamma')");
    const dbSize = fs.statSync(dbFile).size;
    const walSize = fs.statSync(walFile).size;
    expect(dbSize).toBeGreaterThan(0);
    expect(walSize).toBeGreaterThan(0);

    const BLOCK = 4096;
    const WAL_OFFSET = 4 * 1024 * 1024;
    const jobPath = path.join(dir, 'backup-job.json');
    const resultPath = path.join(dir, 'backup-result.json');
    const progressPath = path.join(dir, 'backup-progress.json');
    const cancelPath = path.join(dir, 'backup-cancel');
    const imagePath = path.join(dir, 'sqlite-multi-volume.opbs');

    const backupNative = {
      createSnapshot: vi.fn((p: string) => ({ id: 'snap', devicePath: p })),
      deleteSnapshot: vi.fn(() => true),
      getPhysicalDrivePath: vi.fn((i: number) => `/dev/mock${i}`),
      readBlocks: vi.fn((_device: string, offset: bigint, length: bigint) => {
        const pos = Number(offset);
        const len = Number(length);
        const out = Buffer.alloc(len, 0);
        const file = pos >= WAL_OFFSET ? walFile : dbFile;
        const fileOffset = pos >= WAL_OFFSET ? pos - WAL_OFFSET : pos;
        try {
          const fd = fs.openSync(file, 'r');
          try {
            fs.readSync(fd, out, 0, len, fileOffset);
          } finally {
            fs.closeSync(fd);
          }
        } catch {
          /* missing region reads as zeros */
        }
        return out;
      }),
      writeBlocks: vi.fn(() => 0)
    } as unknown as NativeImagingApi;

    const job: ImagingJob = {
      type: 'backup',
      imagePath,
      blockSize: BLOCK,
      compressionLevel: 0,
      verificationEnabled: false,
      allowInconsistentCapture: true,
      snapshotAdapter: { type: 'sqlite', databases: [dbFile], timeoutSeconds: 10 },
      partitions: [
        {
          diskIndex: 0,
          partitionIndex: 2,
          size: dbSize,
          offset: 0,
          label: 'SQLite data volume',
          readSource: 'physical'
        },
        {
          diskIndex: 0,
          partitionIndex: 3,
          size: walSize,
          offset: WAL_OFFSET,
          label: 'SQLite WAL volume',
          readSource: 'physical'
        }
      ]
    };
    fs.writeFileSync(jobPath, JSON.stringify(job));
    await runBackupJob(
      jobPath,
      resultPath,
      progressPath,
      cancelPath,
      backupNative,
      undefined,
      'linux'
    );
    const backupResult = readJson<JobResult>(resultPath);
    expect(backupResult.ok).toBe(true);
    expect(backupResult.consistency).toEqual({
      mode: 'snapshot-adapter',
      adapter: 'sqlite',
      snapshottedPartitions: 0,
      livePartitions: 2
    });
    expect(backupResult.snapshotAdapter).toEqual({
      type: 'sqlite',
      pre: 'completed',
      post: 'completed'
    });
    expect(backupResult.databaseFootprints).toBeUndefined();

    // Analytics records the capture provenance next to the image for restore.
    recordBackupAnalytics(dir, imagePath, backupResult);
    expect(readImageConsistency(imagePath)).toEqual(backupResult.consistency);

    // Closing the writer checkpoints the source DB; the image already froze
    // both volumes, so the restored pair must still recover from WAL.
    writer.close();
    writer = null;

    const restoreNative = {
      createSnapshot: vi.fn(),
      deleteSnapshot: vi.fn(),
      getPhysicalDrivePath: vi.fn(() => ''),
      readBlocks: vi.fn(() => Buffer.alloc(0)),
      writeBlocks: vi.fn((devicePath: string, offset: bigint, data: Buffer) => {
        if (!fs.existsSync(devicePath)) fs.writeFileSync(devicePath, Buffer.alloc(0));
        const fd = fs.openSync(devicePath, 'r+');
        try {
          fs.writeSync(fd, data, 0, data.length, Number(offset));
        } finally {
          fs.closeSync(fd);
        }
        return data.length;
      })
    } as unknown as NativeImagingApi;

    const restoreBoth = async (targetDir: string, includeWal: boolean): Promise<RestoreJobResult> => {
      fs.mkdirSync(targetDir);
      const targetDb = path.join(targetDir, 'app.sqlite');
      const targetWal = path.join(targetDir, 'app.sqlite-wal');
      const targetList = [
        {
          partitionIndex: 2,
          diskIndex: 0,
          diskDevicePath: targetDb,
          offset: 0,
          label: 'SQLite data volume'
        },
        ...(includeWal
          ? [
              {
                partitionIndex: 3,
                diskIndex: 0,
                diskDevicePath: targetWal,
                offset: 0,
                label: 'SQLite WAL volume'
              }
            ]
          : [])
      ];
      const jobFile = path.join(dir, `restore-${path.basename(targetDir)}.json`);
      const resultFile = path.join(dir, `restore-${path.basename(targetDir)}-result.json`);
      fs.writeFileSync(
        jobFile,
        JSON.stringify({
          type: 'restore',
          imagePath,
          verifyBeforeWrite: false,
          targets: targetList
        } as RestoreJob)
      );
      await runRestoreJob(
        jobFile,
        resultFile,
        path.join(dir, `restore-${path.basename(targetDir)}-progress.json`),
        path.join(dir, `restore-${path.basename(targetDir)}-cancel`),
        restoreNative
      );
      return readJson<RestoreJobResult>(resultFile);
    };

    // Full restore of BOTH captured volumes (data + WAL) recovers every row.
    const fullDir = path.join(dir, 'recovered');
    const fullResult = await restoreBoth(fullDir, true);
    expect(fullResult.ok).toBe(true);
    expect(fullResult.targetsRestored).toBe(2);
    expect(fs.statSync(path.join(fullDir, 'app.sqlite')).size).toBe(dbSize);
    expect(fs.statSync(path.join(fullDir, 'app.sqlite-wal')).size).toBe(walSize);
    const recovered = open(path.join(fullDir, 'app.sqlite'));
    try {
      expect(recovered.prepare('PRAGMA integrity_check').get()).toMatchObject({
        integrity_check: 'ok'
      });
      const rows = recovered.prepare('SELECT id, name FROM items ORDER BY id').all() as Array<{
        id: number;
        name: string;
      }>;
      expect(rows.map((r) => ({ id: r.id, name: r.name }))).toEqual([
        { id: 1, name: 'alpha' },
        { id: 2, name: 'beta' },
        { id: 3, name: 'gamma' }
      ]);
    } finally {
      recovered.close();
    }

    // Negative control: restoring only the data volume loses the uncheckpointed
    // WAL frames (the main file alone has no table yet).
    const dataOnlyDir = path.join(dir, 'data-only');
    const dataOnlyResult = await restoreBoth(dataOnlyDir, false);
    expect(dataOnlyResult.ok).toBe(true);
    const withoutWal = open(path.join(dataOnlyDir, 'app.sqlite'));
    try {
      expect(() => withoutWal.prepare('SELECT id, name FROM items').all()).toThrow(
        /no such table|malformed/i
      );
    } finally {
      withoutWal.close();
    }
  });
});

// ---------------------------------------------------------------------------
// Real multi-volume recovery drills (Phase C3). These start dedicated
// postgres:16 and mysql:8.0 containers with data and WAL/redo on separate
// volumes, snapshot both volumes while the built-in adapter guard is held,
// restore them into fresh volumes, and verify crash recovery. They run in
// CI's app-recovery job (OPBS_TEST_DOCKER_DB=1); locally they skip cleanly.
// ---------------------------------------------------------------------------

const DOCKER_DB = process.env.OPBS_TEST_DOCKER_DB === '1';
const describeDockerDb = DOCKER_DB ? describe : describe.skip;

function runDocker(args: string[], timeoutMs = 180_000): string {
  return execFileSync('docker', args, {
    encoding: 'utf-8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: timeoutMs,
    maxBuffer: 32 * 1024 * 1024
  }).trim();
}

function tryDocker(args: string[]): void {
  try {
    execFileSync('docker', args, { stdio: 'ignore', timeout: 60_000 });
  } catch {
    /* best-effort cleanup */
  }
}

function dockerExecOk(args: string[]): boolean {
  try {
    execFileSync('docker', ['exec', ...args], { stdio: 'ignore', timeout: 15_000 });
    return true;
  } catch {
    return false;
  }
}

function containerRunning(name: string): boolean {
  try {
    return runDocker(['inspect', '-f', '{{.State.Running}}', name]) === 'true';
  } catch {
    return false;
  }
}

function containerLogs(name: string): string {
  try {
    return runDocker(['logs', name]);
  } catch {
    return '';
  }
}

function publishedPort(container: string, containerPort: number): number {
  const out = runDocker(['port', container, `${containerPort}/tcp`]);
  const line = out.split(/\r?\n/)[0] ?? '';
  const match = /:(\d+)$/.exec(line);
  if (!match) throw new Error(`Could not parse published port for ${container}: ${out}`);
  return Number(match[1]);
}

async function waitForReady(
  container: string,
  label: string,
  probe: () => boolean,
  timeoutMs = 180_000
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let runningFor = 0;
  while (Date.now() < deadline) {
    if (probe()) return;
    if (containerRunning(container)) {
      runningFor += 500;
    } else if (runningFor > 0) {
      // It was running and then exited: fail fast with its logs.
      throw new Error(`${label} stopped before becoming ready:\n${containerLogs(container)}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(
    `${label} did not become ready within ${timeoutMs} ms:\n${containerLogs(container)}`
  );
}

function hostIds(): string {
  return `${process.getuid?.() ?? 0}:${process.getgid?.() ?? 0}`;
}

describeDockerDb('multi-volume PostgreSQL/MySQL recovery (Docker, Phase C3)', () => {
  let work: string;

  beforeEach(() => {
    work = tempDir('opbs-c3-docker-');
    fs.chmodSync(work, 0o755);
  });

  afterEach(() => {
    fs.rmSync(work, { recursive: true, force: true });
  });

  const uniqueTag = (): string => `${process.pid}-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6)}`;

  it('replays PostgreSQL WAL from restored data + WAL volumes after removing backup_label', async () => {
    const tag = uniqueTag();
    const src = `opbs-c3-pg-${tag}-src`;
    const dst = `opbs-c3-pg-${tag}-dst`;
    const image = 'postgres:16';
    const srcData = path.join(work, 'pg-src-data');
    const srcWal = path.join(work, 'pg-src-wal');
    let session: SnapshotAdapterSession | undefined;
    let sourceClient: PgClient | undefined;
    let restoredClient: PgClient | undefined;
    try {
      for (const d of [srcData, srcWal]) {
        fs.mkdirSync(d);
        fs.chmodSync(d, 0o777);
      }
      runDocker(
        [
          'run',
          '-d',
          '--name',
          src,
          '-e',
          'POSTGRES_USER=opbs',
          '-e',
          'POSTGRES_PASSWORD=opbs_test_password',
          '-e',
          'POSTGRES_DB=opbs',
          '-e',
          'POSTGRES_INITDB_WALDIR=/var/lib/pgwal',
          '-v',
          `${srcData}:/var/lib/postgresql/data`,
          '-v',
          `${srcWal}:/var/lib/pgwal`,
          '-p',
          '127.0.0.1::5432',
          image
        ],
        240_000
      );
      await waitForReady(
        src,
        'PostgreSQL source',
        () => dockerExecOk([src, 'pg_isready', '-h', '127.0.0.1', '-p', '5432', '-U', 'opbs', '-d', 'opbs'])
      );

      const srcPort = publishedPort(src, 5432);
      sourceClient = new PgClient({
        host: '127.0.0.1',
        port: srcPort,
        user: 'opbs',
        password: 'opbs_test_password',
        database: 'opbs'
      });
      await sourceClient.connect();
      await sourceClient.query('CREATE TABLE opbs_recovery (id int PRIMARY KEY, note text)');
      await sourceClient.query("INSERT INTO opbs_recovery VALUES (1, 'alpha'), (2, 'beta')");

      const passFile = path.join(work, 'pg.pass');
      fs.writeFileSync(passFile, 'opbs_test_password\n', { mode: 0o600 });
      const validated = validateSnapshotAdapter({
        type: 'postgresql',
        connection: {
          host: '127.0.0.1',
          port: srcPort,
          user: 'opbs',
          database: 'opbs',
          passwordFile: passFile
        },
        timeoutSeconds: 30
      });
      expect(validated.ok).toBe(true);
      if (!validated.ok) return;

      session = createSnapshotAdapterSession(validated.adapter);
      await session.start();

      const snapData = path.join(work, 'pg-snap-data');
      const snapWal = path.join(work, 'pg-snap-wal');
      runDocker(['cp', `${src}:/var/lib/postgresql/data`, snapData], 120_000);
      runDocker(['cp', `${src}:/var/lib/pgwal`, snapWal], 120_000);
      await session.release();
      session = undefined;
      await sourceClient.end();
      sourceClient = undefined;

      // The snapshot really is two volumes: data has PG_VERSION while pg_wal
      // is a symlink to the separate WAL volume holding WAL segments. A live
      // server snapshot also carries a stale postmaster.pid.
      expect(fs.existsSync(path.join(snapData, 'PG_VERSION'))).toBe(true);
      expect(fs.existsSync(path.join(snapData, 'postmaster.pid'))).toBe(true);
      // pg_backup_start/pg_backup_stop is non-exclusive: the label file is
      // returned by pg_backup_stop for a backup tool to store, not written
      // into the live data directory, so the snapshot has none.
      expect(fs.existsSync(path.join(snapData, 'backup_label'))).toBe(false);
      const walLink = path.join(snapData, 'pg_wal');
      expect(fs.lstatSync(walLink).isSymbolicLink()).toBe(true);
      expect(fs.readlinkSync(walLink)).toBe('/var/lib/pgwal');
      expect(fs.readdirSync(snapWal).some((name) => /^[0-9A-F]{24}$/.test(name))).toBe(true);

      tryDocker(['rm', '-f', src]);

      // Restore both volumes to fresh directories and follow the runbook:
      // remove stale runtime files (postmaster.pid; and any leftover
      // backup_label/tablespace_map, which would demand an end-of-backup WAL
      // record that is not in the snapshot), then let PostgreSQL crash-recover
      // from the checkpoint in pg_control through the copied WAL.
      const dstData = path.join(work, 'pg-dst-data');
      const dstWal = path.join(work, 'pg-dst-wal');
      fs.cpSync(snapData, dstData, { recursive: true, verbatimSymlinks: true });
      fs.cpSync(snapWal, dstWal, { recursive: true, verbatimSymlinks: true });
      for (const name of ['postmaster.pid', 'backup_label', 'tablespace_map']) {
        fs.rmSync(path.join(dstData, name), { force: true });
      }
      runDocker([
        'run',
        '--rm',
        '-v',
        `${dstData}:/data`,
        '-v',
        `${dstWal}:/wal`,
        '--entrypoint',
        'chown',
        image,
        '-R',
        'postgres:postgres',
        '/data',
        '/wal'
      ]);

      runDocker(
        [
          'run',
          '-d',
          '--name',
          dst,
          '-e',
          'POSTGRES_USER=opbs',
          '-e',
          'POSTGRES_PASSWORD=opbs_test_password',
          '-e',
          'POSTGRES_DB=opbs',
          '-v',
          `${dstData}:/var/lib/postgresql/data`,
          '-v',
          `${dstWal}:/var/lib/pgwal`,
          '-p',
          '127.0.0.1::5432',
          image
        ],
        240_000
      );
      await waitForReady(
        dst,
        'PostgreSQL restored',
        () => dockerExecOk([dst, 'pg_isready', '-h', '127.0.0.1', '-p', '5432', '-U', 'opbs', '-d', 'opbs'])
      );

      const dstPort = publishedPort(dst, 5432);
      restoredClient = new PgClient({
        host: '127.0.0.1',
        port: dstPort,
        user: 'opbs',
        password: 'opbs_test_password',
        database: 'opbs'
      });
      await restoredClient.connect();
      const rows = await restoredClient.query('SELECT id, note FROM opbs_recovery ORDER BY id');
      expect(rows.rows).toEqual([
        { id: 1, note: 'alpha' },
        { id: 2, note: 'beta' }
      ]);
    } finally {
      if (session) await session.release().catch(() => undefined);
      if (sourceClient) await sourceClient.end().catch(() => undefined);
      if (restoredClient) await restoredClient.end().catch(() => undefined);
      tryDocker(['rm', '-f', src]);
      tryDocker(['rm', '-f', dst]);
      tryDocker([
        'run',
        '--rm',
        '-v',
        `${work}:/work`,
        '--entrypoint',
        'chown',
        image,
        '-R',
        hostIds(),
        '/work'
      ]);
    }
  });

  it('recovers committed InnoDB rows from restored data + redo-log volumes', async () => {
    const tag = uniqueTag();
    const src = `opbs-c3-mysql-${tag}-src`;
    const dst = `opbs-c3-mysql-${tag}-dst`;
    const image = 'mysql:8.0';
    const srcData = path.join(work, 'mysql-src-data');
    const srcRedo = path.join(work, 'mysql-src-redo');
    let session: SnapshotAdapterSession | undefined;
    let sourceConn: mysql.Connection | undefined;
    let restoredConn: mysql.Connection | undefined;
    try {
      for (const d of [srcData, srcRedo]) {
        fs.mkdirSync(d);
        fs.chmodSync(d, 0o777);
      }
      runDocker(
        [
          'run',
          '-d',
          '--name',
          src,
          '-e',
          'MYSQL_ROOT_PASSWORD=opbs_test_password',
          '-e',
          'MYSQL_ROOT_HOST=%',
          '-e',
          'MYSQL_DATABASE=opbs',
          '-v',
          `${srcData}:/var/lib/mysql`,
          '-v',
          `${srcRedo}:/var/lib/mysql-redo`,
          '-p',
          '127.0.0.1::3306',
          image,
          '--innodb-log-group-home-dir=/var/lib/mysql-redo'
        ],
        240_000
      );
      await waitForReady(
        src,
        'MySQL source',
        () =>
          dockerExecOk([
            src,
            'mysqladmin',
            'ping',
            '-h',
            '127.0.0.1',
            '-P',
            '3306',
            '-uroot',
            '-popbs_test_password',
            '--silent'
          ]),
        240_000
      );

      const srcPort = publishedPort(src, 3306);
      sourceConn = await mysql.createConnection({
        host: '127.0.0.1',
        port: srcPort,
        user: 'root',
        password: 'opbs_test_password',
        database: 'opbs'
      });
      await sourceConn.query(
        'CREATE TABLE opbs_recovery (id INT PRIMARY KEY, note VARCHAR(32)) ENGINE=InnoDB'
      );
      await sourceConn.query("INSERT INTO opbs_recovery VALUES (1, 'alpha'), (2, 'beta')");
      await sourceConn.end();
      sourceConn = undefined;

      const passFile = path.join(work, 'mysql.pass');
      fs.writeFileSync(passFile, 'opbs_test_password\n', { mode: 0o600 });
      const validated = validateSnapshotAdapter({
        type: 'mysql',
        connection: {
          host: '127.0.0.1',
          port: srcPort,
          user: 'root',
          database: 'opbs',
          passwordFile: passFile
        },
        lockMode: 'instance',
        timeoutSeconds: 30
      });
      expect(validated.ok).toBe(true);
      if (!validated.ok) return;

      session = createSnapshotAdapterSession(validated.adapter);
      await session.start();

      const snapData = path.join(work, 'mysql-snap-data');
      const snapRedo = path.join(work, 'mysql-snap-redo');
      runDocker(['cp', `${src}:/var/lib/mysql`, snapData], 120_000);
      runDocker(['cp', `${src}:/var/lib/mysql-redo`, snapRedo], 120_000);
      await session.release();
      session = undefined;

      // Both volumes were captured: data has mysql.ibd; the separate redo
      // home has InnoDB redo files.
      expect(fs.existsSync(path.join(snapData, 'mysql.ibd'))).toBe(true);
      expect(fs.readdirSync(snapRedo).length).toBeGreaterThan(0);

      tryDocker(['rm', '-f', src]);

      // Restore both volumes to fresh directories and start MySQL on them:
      // InnoDB crash recovery replays the restored redo log and recovers the
      // committed rows.
      const dstData = path.join(work, 'mysql-dst-data');
      const dstRedo = path.join(work, 'mysql-dst-redo');
      fs.cpSync(snapData, dstData, { recursive: true, verbatimSymlinks: true });
      fs.cpSync(snapRedo, dstRedo, { recursive: true, verbatimSymlinks: true });
      // Drop stale pid file(s) copied from the live source instance.
      for (const name of fs.readdirSync(dstData)) {
        if (name.endsWith('.pid')) fs.rmSync(path.join(dstData, name), { force: true });
      }
      runDocker([
        'run',
        '--rm',
        '-v',
        `${dstData}:/data`,
        '-v',
        `${dstRedo}:/redo`,
        '--entrypoint',
        'chown',
        image,
        '-R',
        'mysql:mysql',
        '/data',
        '/redo'
      ]);

      runDocker(
        [
          'run',
          '-d',
          '--name',
          dst,
          '-e',
          'MYSQL_ROOT_PASSWORD=opbs_test_password',
          '-e',
          'MYSQL_ROOT_HOST=%',
          '-e',
          'MYSQL_DATABASE=opbs',
          '-v',
          `${dstData}:/var/lib/mysql`,
          '-v',
          `${dstRedo}:/var/lib/mysql-redo`,
          '-p',
          '127.0.0.1::3306',
          image,
          '--innodb-log-group-home-dir=/var/lib/mysql-redo'
        ],
        240_000
      );
      await waitForReady(
        dst,
        'MySQL restored',
        () =>
          dockerExecOk([
            dst,
            'mysqladmin',
            'ping',
            '-h',
            '127.0.0.1',
            '-P',
            '3306',
            '-uroot',
            '-popbs_test_password',
            '--silent'
          ]),
        240_000
      );

      const dstPort = publishedPort(dst, 3306);
      restoredConn = await mysql.createConnection({
        host: '127.0.0.1',
        port: dstPort,
        user: 'root',
        password: 'opbs_test_password',
        database: 'opbs'
      });
      const [rows] = await restoredConn.query('SELECT id, note FROM opbs_recovery ORDER BY id');
      expect(
        (rows as Array<{ id: number; note: string }>).map((r) => ({
          id: Number(r.id),
          note: r.note
        }))
      ).toEqual([
        { id: 1, note: 'alpha' },
        { id: 2, note: 'beta' }
      ]);
    } finally {
      if (session) await session.release().catch(() => undefined);
      if (sourceConn) await sourceConn.end().catch(() => undefined);
      if (restoredConn) await restoredConn.end().catch(() => undefined);
      tryDocker(['rm', '-f', src]);
      tryDocker(['rm', '-f', dst]);
      tryDocker([
        'run',
        '--rm',
        '-v',
        `${work}:/work`,
        '--entrypoint',
        'chown',
        image,
        '-R',
        hostIds(),
        '/work'
      ]);
    }
  });
});
