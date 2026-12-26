import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  commonDatabaseProbeDirs,
  databaseFootprintWarnings,
  detectNtfsDatabaseFootprints,
  linuxProbeDirsForMount,
  LINUX_DATABASE_PROBE_DIRS,
  scanDirectoryForDatabases,
  scanImageForDatabases,
  validateDatabaseFootprintHits,
  type DatabaseFootprintHit
} from '../../src/main/backup/database-footprints';
import { recordBackupAnalytics, readAnalytics } from '../../src/main/utils/backup-analytics';
import { buildFleetReport } from '../../src/main/fleet/report';
import {
  FLEET_SCHEMA_VERSION,
  validateBackupPolicy,
  validateCheckin
} from '../../src/main/fleet/schema';
import { FLEET_DASHBOARD_HTML } from '../../src/main/fleet/dashboard';
import { runBackupJob } from '../../src/main/helper/job-runner';
import type {
  ImagingJob,
  JobResult,
  NativeImagingApi
} from '../../src/main/imaging/imaging-job';
import {
  encodeBlockFrame,
  encodeBlockIndexEntry,
  encodeHeader,
  encodePartitionEntry,
  newImageCipher,
  crc32,
  HEADER_SIZE,
  PARTITION_TABLE_ENTRY_SIZE,
  IMAGE_VERSION,
  FLAG_HAS_BLOCK_INDEX,
  FLAG_VERIFIED,
  type BlockRecord,
  type ImageCipher,
  type ImageHeader,
  type PartitionEntryMeta
} from '../../src/main/imaging/image-format';
import { parseBootSector, readFileRecords } from '../../src/main/imaging/fs/ntfs';
import {
  buildFileRecord,
  buildNtfsVolumeData,
  fileNameAttr,
  CLUSTER as NTFS_CLUSTER,
  FILE_RECORD as NTFS_FILE_RECORD,
  MFT_CLUSTER as NTFS_MFT_CLUSTER
} from '../helpers/ntfs-fixture';

const BLOCK = 16 * 1024;
const IMAGE_BLOCK = 16 * 1024;

function tempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function touch(file: string, content: Buffer | string = ''): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

const SQLITE_HEADER = Buffer.concat([
  Buffer.from('SQLite format 3\0', 'latin1'),
  Buffer.alloc(48)
]);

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

/** A valid synthetic NTFS volume (from the shared fixture) plus custom-path DB markers. */
function buildDatabaseNtfsVolume(): Buffer {
  const data = buildNtfsVolumeData();
  const put = (id: number, parent: number, name: string, directory = false): void => {
    buildFileRecord(id, {
      inUse: true,
      directory,
      attrs: [{ type: 0x30, nonResident: false, resident: fileNameAttr(parent, name, 1) }]
    }).copy(data, NTFS_MFT_CLUSTER * NTFS_CLUSTER + id * NTFS_FILE_RECORD);
  };
  put(20, 5, 'custom', true);
  put(21, 20, 'pgdata', true);
  put(22, 21, 'PG_VERSION');
  put(23, 21, 'base', true);
  put(24, 20, 'ib_logfile2');
  put(25, 20, 'app.sqlite');
  put(26, 20, 'app.sqlite-wal');
  put(27, 20, 'notes.sqlite3');
  put(28, 5, 'empty-pg', true);
  put(29, 28, 'pg_wal', true);
  return data;
}

/** Write a minimal valid `.opbs` image whose partitions hold the supplied raw bytes. */
function writeSyntheticImage(
  imagePath: string,
  partitions: Array<{ index: number; data: Buffer }>,
  cipher?: ImageCipher
): void {
  const blockSize = IMAGE_BLOCK;
  const tableSize = partitions.length * PARTITION_TABLE_ENTRY_SIZE;
  let cursor = HEADER_SIZE + tableSize;
  const frames: Buffer[] = [];
  const blocks: BlockRecord[] = [];
  const entries: PartitionEntryMeta[] = [];
  for (const part of partitions) {
    const firstBlockFileOffset = cursor;
    const blockCount = Math.ceil(part.data.length / blockSize);
    for (let b = 0; b < blockCount; b++) {
      const raw = Buffer.alloc(blockSize);
      part.data.copy(raw, 0, b * blockSize, Math.min(part.data.length, (b + 1) * blockSize));
      const frame = encodeBlockFrame(raw, raw, cipher);
      blocks.push({
        partitionIndex: part.index,
        blockIndex: b,
        fileOffset: cursor,
        rawSize: blockSize,
        compSize: blockSize,
        rawCrc32: crc32(raw)
      });
      frames.push(frame);
      cursor += frame.length;
    }
    entries.push({
      partitionIndex: part.index,
      size: part.data.length,
      offsetOnDisk: 1_048_576,
      firstBlockFileOffset,
      blockCount
    });
  }
  const header: ImageHeader = {
    version: IMAGE_VERSION,
    timestamp: Date.now(),
    totalBytes: partitions.reduce((sum, part) => sum + part.data.length, 0),
    blockSize,
    compressionId: 0,
    partitionCount: partitions.length,
    flags: FLAG_HAS_BLOCK_INDEX | FLAG_VERIFIED,
    blockIndexOffset: cursor,
    cipherId: cipher ? cipher.cipherId : 0,
    kdfIterations: cipher ? cipher.kdfIterations : 0,
    salt: cipher ? cipher.salt : Buffer.alloc(16),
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
    for (const entry of entries) write(encodePartitionEntry(entry));
    for (const frame of frames) write(frame);
    const count = Buffer.alloc(8);
    count.writeBigUInt64LE(BigInt(blocks.length));
    write(count);
    for (const block of blocks) write(encodeBlockIndexEntry(block));
  } finally {
    fs.closeSync(fd);
  }
}

describe('database footprint scanning (Phase C2)', () => {
  let root: string;

  beforeEach(() => {
    root = tempDir('opbs-db-scan-');
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('detects PostgreSQL, MySQL/MariaDB and SQLite markers including -wal sidecars', () => {
    // PostgreSQL: PG_VERSION alone or a pg_wal directory (even without PG_VERSION).
    touch(path.join(root, 'db', 'pgdata', 'PG_VERSION'), '16\n');
    touch(path.join(root, 'db', 'pgveronly', 'PG_VERSION'), '16\n');
    fs.mkdirSync(path.join(root, 'db', 'pgwalonly', 'pg_wal'), { recursive: true });

    // MySQL/MariaDB InnoDB data files: ibdata*, ib_logfile*, mysql.ibd.
    touch(path.join(root, 'mysql-a', 'ibdata1'), 'innodb');
    touch(path.join(root, 'mysql-b', 'ibdata2'), 'innodb');
    touch(path.join(root, 'mysql-c', 'ib_logfile2'), 'log');
    touch(path.join(root, 'mysql-d', 'mysql.ibd'), 'dict');

    // SQLite: common extensions, .db with real magic, and -wal sidecars.
    touch(path.join(root, 'sqlite-main', 'app.sqlite'), 'x');
    touch(path.join(root, 'sqlite-main', 'app.sqlite-wal'), 'x');
    touch(path.join(root, 'sqlite-orphan', 'orphan.sqlite-wal'), 'x');
    touch(path.join(root, 'sqlite-orphan3', 'orphan.sqlite3-wal'), 'x');
    touch(path.join(root, 'sqlite-db', 'data.db'), SQLITE_HEADER);
    touch(path.join(root, 'sqlite-db', 'data.db-wal'), 'x');
    touch(path.join(root, 'sqlite-custom', 'custom.data'), SQLITE_HEADER);
    touch(path.join(root, 'sqlite-custom', 'custom.data-wal'), 'x');
    touch(path.join(root, 'apps', 'inventory.sqlite'), 'x');
    touch(path.join(root, 'apps', 'billing.sqlite3'), 'x');
    touch(path.join(root, 'apps', 'real.db'), SQLITE_HEADER);
    touch(path.join(root, 'apps', 'not-a-db.db'), 'just text');
    touch(path.join(root, 'unprobed', 'secret.sqlite'), 'x');

    const result = scanDirectoryForDatabases(root, {
      probeDirs: [
        'db',
        'mysql-a',
        'mysql-b',
        'mysql-c',
        'mysql-d',
        'sqlite-main',
        'sqlite-orphan',
        'sqlite-orphan3',
        'sqlite-db',
        'sqlite-custom',
        'apps'
      ]
    });
    expect(result.truncated).toBe(false);
    const expected = [
      { kind: 'postgresql', evidence: 'db/pgdata/PG_VERSION' },
      { kind: 'postgresql', evidence: 'db/pgveronly/PG_VERSION' },
      { kind: 'postgresql', evidence: 'db/pgwalonly/pg_wal' },
      { kind: 'mysql', evidence: 'mysql-a/ibdata1' },
      { kind: 'mysql', evidence: 'mysql-b/ibdata2' },
      { kind: 'mysql', evidence: 'mysql-c/ib_logfile2' },
      { kind: 'mysql', evidence: 'mysql-d/mysql.ibd' },
      { kind: 'sqlite', evidence: 'sqlite-main/app.sqlite' },
      { kind: 'sqlite', evidence: 'sqlite-orphan/orphan.sqlite-wal' },
      { kind: 'sqlite', evidence: 'sqlite-orphan3/orphan.sqlite3-wal' },
      { kind: 'sqlite', evidence: 'sqlite-db/data.db' },
      { kind: 'sqlite', evidence: 'sqlite-custom/custom.data-wal' },
      { kind: 'sqlite', evidence: 'apps/inventory.sqlite' },
      { kind: 'sqlite', evidence: 'apps/billing.sqlite3' },
      { kind: 'sqlite', evidence: 'apps/real.db' }
    ];
    expect(result.footprints).toEqual(expect.arrayContaining(expected));
    expect(result.footprints).toHaveLength(expected.length);
    expect(result.footprints.map((f) => f.evidence)).not.toContain('sqlite-main/app.sqlite-wal');
    expect(result.footprints.map((f) => f.evidence)).not.toContain('sqlite-db/data.db-wal');
    expect(result.footprints.map((f) => f.evidence)).not.toContain('apps/not-a-db.db');
    expect(result.footprints.map((f) => f.evidence)).not.toContain('unprobed/secret.sqlite');
    expect(result.dirsScanned).toBeGreaterThanOrEqual(11);
    expect(result.entriesScanned).toBeGreaterThan(0);
  });

  it('honors depth, directory, entry and footprint budgets', () => {
    touch(path.join(root, 'p', 'a', 'b', 'c', 'PG_VERSION'), '16');
    expect(
      scanDirectoryForDatabases(root, { probeDirs: ['p'], maxDepth: 2 }).footprints
    ).toEqual([]);
    expect(
      scanDirectoryForDatabases(root, { probeDirs: ['p'], maxDepth: 3 }).footprints
    ).toEqual([{ kind: 'postgresql', evidence: 'p/a/b/c/PG_VERSION' }]);

    const noDirs = scanDirectoryForDatabases(root, { probeDirs: ['p'], maxDirs: 0 });
    expect(noDirs.footprints).toEqual([]);
    expect(noDirs.truncated).toBe(true);

    touch(path.join(root, 'p', 'huge', 'app.sqlite'), 'x');
    touch(path.join(root, 'p', 'huge', 'ibdata1'), 'x');
    touch(path.join(root, 'p', 'huge', 'mysql.ibd'), 'x');
    const capped = scanDirectoryForDatabases(root, {
      probeDirs: ['p', 'p/huge'],
      maxFootprints: 1
    });
    expect(capped.footprints).toHaveLength(1);
    expect(capped.truncated).toBe(true);

    const entryCapped = scanDirectoryForDatabases(root, {
      probeDirs: ['p', 'p/huge'],
      maxEntries: 1
    });
    expect(entryCapped.truncated).toBe(true);
  });

  it('returns no findings for missing roots/files, and skips node_modules and .git', () => {
    expect(
      scanDirectoryForDatabases(path.join(root, 'missing'), { probeDirs: ['db'] }).footprints
    ).toEqual([]);
    touch(path.join(root, 'afile'), 'x');
    expect(
      scanDirectoryForDatabases(path.join(root, 'afile'), { probeDirs: ['db'] }).footprints
    ).toEqual([]);

    touch(path.join(root, 'proj', 'node_modules', 'pkg', 'cache.sqlite'), 'x');
    touch(path.join(root, 'proj', '.git', 'objects', 'fixture.sqlite'), 'x');
    touch(path.join(root, 'proj', 'app.sqlite'), 'x');
    const scanned = scanDirectoryForDatabases(root, { probeDirs: ['proj'] });
    expect(scanned.footprints).toEqual([{ kind: 'sqlite', evidence: 'proj/app.sqlite' }]);
  });

  it('offers common Windows/Linux probe dirs and mount-aware Linux mapping', () => {
    expect(commonDatabaseProbeDirs('win32')).toEqual(
      expect.arrayContaining(['Program Files/PostgreSQL', 'ProgramData/MySQL', 'Users'])
    );
    expect(commonDatabaseProbeDirs('linux')).toEqual(
      expect.arrayContaining(['var/lib/postgresql', 'var/lib/mysql', 'etc/postgresql'])
    );

    // Root filesystem: every common absolute path is relative to it.
    expect(linuxProbeDirsForMount('/')).toEqual([...LINUX_DATABASE_PROBE_DIRS]);
    // Separate /home mount: probe the mount root itself, not /home/home.
    expect(linuxProbeDirsForMount('/home')).toEqual(['']);
    expect(linuxProbeDirsForMount('/home/')).toEqual(['']);
    // Separate /var mount: strip the /var prefix instead of doubling it.
    const varProbes = linuxProbeDirsForMount('/var');
    expect(varProbes).toEqual(
      expect.arrayContaining(['lib/postgresql', 'lib/mysql', 'lib/mariadb', 'lib/sqlite3'])
    );
    expect(varProbes.some((probe) => probe.startsWith('var/'))).toBe(false);
    // A system root mounted elsewhere (or an arbitrary test root) is probed
    // with the common paths relative to that mount.
    expect(linuxProbeDirsForMount('/mnt/root')).toEqual([...LINUX_DATABASE_PROBE_DIRS]);
  });

  it('formats grouped warnings with evidence and the honest crash-consistency consequence', () => {
    const hits: DatabaseFootprintHit[] = [
      { kind: 'postgresql', source: 'C:', evidence: 'Program Files/PostgreSQL/16/data/PG_VERSION' },
      { kind: 'postgresql', source: 'C:', evidence: 'Program Files/PostgreSQL/17/data/PG_VERSION' },
      { kind: 'postgresql', source: 'C:', evidence: 'Program Files/PostgreSQL/18/data/PG_VERSION' },
      { kind: 'postgresql', source: 'C:', evidence: 'Program Files/PostgreSQL/19/data/PG_VERSION' },
      { kind: 'sqlite', source: 'D:', evidence: 'apps/app.sqlite' },
      { kind: 'sqlite', source: 'D:', evidence: 'apps/app.sqlite' } // de-duplicated
    ];
    const warnings = databaseFootprintWarnings(hits);
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toMatch(/Detected PostgreSQL files \(.*16.*17.*18.*\+1 more\) on C:/);
    expect(warnings[0]).toMatch(/only crash-consistent/);
    expect(warnings[0]).toMatch(/not unusable/);
    expect(warnings[0]).toMatch(/snapshotHooks\/snapshotAdapter/);
    expect(warnings[1]).toMatch(/Detected SQLite files \(apps\/app\.sqlite\) on D:/);
  });

  it('validates footprint metadata for check-ins, analytics schema and policies', () => {
    const valid: DatabaseFootprintHit[] = [
      { kind: 'postgresql', source: 'C:', evidence: 'db/PG_VERSION' }
    ];
    expect(validateDatabaseFootprintHits(valid)).toBeNull();
    expect(validateDatabaseFootprintHits([])).toBeNull();
    expect(validateDatabaseFootprintHits(null)).toMatch(/must be an array/);
    expect(validateDatabaseFootprintHits([{ kind: 'oracle', source: 'C:', evidence: 'x' }])).toMatch(
      /kind must be/
    );
    expect(validateDatabaseFootprintHits([{ kind: 'sqlite', source: '', evidence: 'x' }])).toMatch(
      /source must be/
    );
    expect(validateDatabaseFootprintHits([{ kind: 'sqlite', source: 'C:', evidence: 'x\ny' }])).toMatch(
      /evidence must be/
    );
    expect(
      validateDatabaseFootprintHits(
        Array.from({ length: 33 }, (_, i) => ({
          kind: 'sqlite',
          source: 'C:',
          evidence: `${i}.sqlite`
        }))
      )
    ).toMatch(/at most 32/);

    expect(validateCheckin(checkinWith(baseDestination()))).toMatchObject({ ok: true });
    expect(
      validateCheckin(checkinWith(baseDestination({ lastBackupFootprints: valid })))
    ).toMatchObject({ ok: true });
    expect(
      validateCheckin(checkinWith(baseDestination({ lastBackupFootprints: null })))
    ).toMatchObject({ ok: true });
    const bad = validateCheckin(
      checkinWith(baseDestination({ lastBackupFootprints: [{ kind: 'mysql', source: 'C:' }] }))
    );
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error).toMatch(/lastBackupFootprints\[0\]\.evidence/);

    const minimalPolicy = {
      sourceDiskIndex: 0,
      sourcePartitions: [2],
      destinationPath: 'D:\\OPBS'
    };
    expect(validateBackupPolicy({ ...minimalPolicy, databaseScan: 'image' })).toMatchObject({
      ok: true
    });
    expect(validateBackupPolicy({ ...minimalPolicy, databaseScan: 'common' }).ok).toBe(true);
    expect(validateBackupPolicy({ ...minimalPolicy, databaseScan: 'off' }).ok).toBe(true);
    const invalidPolicy = validateBackupPolicy({ ...minimalPolicy, databaseScan: 'deep' });
    expect(invalidPolicy.ok).toBe(false);
    if (!invalidPolicy.ok) expect(invalidPolicy.error).toMatch(/databaseScan/);
  });

  it('detects markers in parsed NTFS records (deep image scan core)', () => {
    const volume = buildDatabaseNtfsVolume();
    const reader = {
      size: volume.length,
      read: (offset: number, length: number) => volume.subarray(offset, offset + length)
    };
    const records = readFileRecords(reader, parseBootSector(reader));
    const found = detectNtfsDatabaseFootprints(records);
    expect(found).toEqual(
      expect.arrayContaining([
        { kind: 'postgresql', evidence: 'custom/pgdata/PG_VERSION' },
        { kind: 'postgresql', evidence: 'empty-pg/pg_wal' },
        { kind: 'mysql', evidence: 'custom/ib_logfile2' },
        { kind: 'sqlite', evidence: 'custom/app.sqlite' },
        { kind: 'sqlite', evidence: 'custom/notes.sqlite3' }
      ])
    );
    expect(found).toHaveLength(5);
    // The WAL sidecar next to a reported main SQLite file is not double-counted.
    expect(found.map((f) => f.evidence)).not.toContain('custom/app.sqlite-wal');
    expect(detectNtfsDatabaseFootprints(records, 2)).toHaveLength(2);
  });
});

describe('deep image database scan (opt-in)', () => {
  let root: string;

  beforeEach(() => {
    root = tempDir('opbs-db-image-');
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  const expected = [
    { kind: 'mysql', evidence: 'custom/ib_logfile2', partitionIndex: 2 },
    { kind: 'sqlite', evidence: 'custom/app.sqlite', partitionIndex: 2 },
    { kind: 'sqlite', evidence: 'custom/notes.sqlite3', partitionIndex: 2 },
    { kind: 'postgresql', evidence: 'empty-pg/pg_wal', partitionIndex: 2 },
    { kind: 'postgresql', evidence: 'custom/pgdata/PG_VERSION', partitionIndex: 2 }
  ];

  it('walks the NTFS partitions of an unencrypted image chain', () => {
    const imagePath = path.join(root, 'custom.opbs');
    writeSyntheticImage(imagePath, [{ index: 2, data: buildDatabaseNtfsVolume() }]);
    const result = scanImageForDatabases(imagePath);
    expect(result.note).toBeUndefined();
    expect(result.truncated).toBe(false);
    expect(result.scannedPartitions).toBe(1);
    expect(result.footprints).toEqual(expect.arrayContaining(expected));
    expect(result.footprints).toHaveLength(expected.length);
  });

  it('needs the current job key for encrypted images and reports the skip honestly', () => {
    const imagePath = path.join(root, 'encrypted.opbs');
    const cipher = newImageCipher('correct horse battery staple');
    writeSyntheticImage(imagePath, [{ index: 2, data: buildDatabaseNtfsVolume() }], cipher);

    const withoutKey = scanImageForDatabases(imagePath);
    expect(withoutKey.footprints).toEqual([]);
    expect(withoutKey.note).toMatch(/encrypted image chain/);

    const withKey = scanImageForDatabases(imagePath, { encryptionKey: cipher.key });
    expect(withKey.note).toBeUndefined();
    expect(withKey.footprints).toEqual(expect.arrayContaining(expected));
    expect(withKey.footprints).toHaveLength(expected.length);
  });

  it('reports a note instead of throwing for a missing image', () => {
    const result = scanImageForDatabases(path.join(root, 'missing.opbs'));
    expect(result.footprints).toEqual([]);
    expect(result.scannedPartitions).toBe(0);
    expect(result.note).toMatch(/cannot resolve image chain/);
  });
});

describe('database footprint warnings in backup jobs', () => {
  let root: string;
  let scanRoot: string;
  let jobPath: string;
  let resultPath: string;
  let progressPath: string;
  let cancelPath: string;
  let imagePath: string;

  beforeEach(() => {
    root = tempDir('opbs-db-job-');
    scanRoot = path.join(root, 'mounted');
    fs.mkdirSync(scanRoot);
    touch(path.join(scanRoot, 'var', 'lib', 'postgresql', '16', 'main', 'PG_VERSION'), '16\n');
    jobPath = path.join(root, 'job.json');
    resultPath = path.join(root, 'result.json');
    progressPath = path.join(root, 'progress.json');
    cancelPath = path.join(root, 'cancel');
    imagePath = path.join(root, 'backup.opbs');
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  function native(): NativeImagingApi {
    return {
      createSnapshot: vi.fn((p: string) => ({ id: 'snap', devicePath: p })),
      deleteSnapshot: vi.fn(() => true),
      getPhysicalDrivePath: vi.fn((i: number) => `/dev/mock${i}`),
      readBlocks: vi.fn((_device: string, _offset: bigint, length: bigint) =>
        Buffer.alloc(Number(length), 0)
      ),
      writeBlocks: vi.fn(() => 0)
    } as unknown as NativeImagingApi;
  }

  function ntfsNative(volume: Buffer): NativeImagingApi {
    const api = native();
    (api.readBlocks as ReturnType<typeof vi.fn>).mockImplementation(
      (_device: string, offset: bigint, length: bigint) => {
        const start = Number(offset);
        const out = Buffer.alloc(Number(length));
        if (start >= 0 && start < volume.length) {
          volume.copy(out, 0, start, Math.min(volume.length, start + Number(length)));
        }
        return out;
      }
    );
    return api;
  }

  async function run(
    extra: Partial<ImagingJob> = {},
    nativeApi: NativeImagingApi = native()
  ): Promise<JobResult> {
    const job: ImagingJob = {
      type: 'backup',
      imagePath,
      blockSize: BLOCK,
      compressionLevel: 0,
      verificationEnabled: false,
      allowInconsistentCapture: true,
      partitions: [
        {
          diskIndex: 0,
          partitionIndex: 2,
          size: BLOCK,
          offset: 122683392,
          label: 'Linux root',
          readSource: 'physical',
          mountPoint: scanRoot
        }
      ],
      ...extra
    };
    fs.writeFileSync(jobPath, JSON.stringify(job));
    await runBackupJob(jobPath, resultPath, progressPath, cancelPath, nativeApi, undefined, 'linux');
    return JSON.parse(fs.readFileSync(resultPath, 'utf-8')) as JobResult;
  }

  it('warns about PostgreSQL files when no hook/adapter was engaged, without failing', async () => {
    const result = await run();
    expect(result.ok).toBe(true);
    expect(result.consistency).toEqual({
      mode: 'live-crash',
      snapshottedPartitions: 0,
      livePartitions: 1
    });
    expect(result.databaseFootprints).toEqual([
      {
        kind: 'postgresql',
        source: scanRoot,
        evidence: 'var/lib/postgresql/16/main/PG_VERSION'
      }
    ]);
    const dbWarnings = result.warnings.filter((w) => w.includes('Detected PostgreSQL'));
    expect(dbWarnings).toHaveLength(1);
    expect(dbWarnings[0]).toMatch(/only crash-consistent/);
    expect(dbWarnings[0]).toMatch(/not unusable/);
    expect(dbWarnings[0]).toMatch(/snapshotHooks\/snapshotAdapter/);
  });

  it('suppresses detection with databaseScan "off" or an engaged hook guard', async () => {
    const off = await run({ databaseScan: 'off' });
    expect(off.ok).toBe(true);
    expect(off.databaseFootprints).toBeUndefined();
    expect(off.warnings.some((w) => w.includes('Detected PostgreSQL'))).toBe(false);

    const guarded = await run({
      snapshotHooks: {
        pre: { command: process.execPath, args: ['-e', '0'] },
        post: { command: process.execPath, args: ['-e', '0'] }
      }
    });
    expect(guarded.ok).toBe(true);
    expect(guarded.snapshotHooks).toEqual({ pre: 'completed', post: 'completed' });
    expect(guarded.databaseFootprints).toBeUndefined();
    expect(guarded.warnings.some((w) => w.includes('Detected PostgreSQL'))).toBe(false);
  });

  it('rejects an invalid databaseScan before touching the native layer or image', async () => {
    const nativeApi = native();
    const result = await run({ databaseScan: 'deep' as never }, nativeApi);
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/Invalid databaseScan/);
    expect(nativeApi.readBlocks).not.toHaveBeenCalled();
    expect(nativeApi.createSnapshot).not.toHaveBeenCalled();
    expect(fs.existsSync(imagePath)).toBe(false);
  });

  it('common mode misses custom locations; databaseScan "image" finds them in the final image', async () => {
    const volume = buildDatabaseNtfsVolume();
    const customPartitions = [
      {
        diskIndex: 0,
        partitionIndex: 2,
        size: volume.length,
        offset: 0,
        label: 'Custom disk',
        readSource: 'physical' as const
      }
    ];

    const common = await run({ partitions: customPartitions }, ntfsNative(volume));
    expect(common.ok).toBe(true);
    expect(common.databaseFootprints).toBeUndefined();
    expect(common.warnings.some((w) => w.includes('Detected '))).toBe(false);

    const deep = await run(
      { partitions: customPartitions, databaseScan: 'image' },
      ntfsNative(volume)
    );
    expect(deep.ok).toBe(true);
    expect(deep.databaseFootprints).toEqual(
      expect.arrayContaining([
        { kind: 'postgresql', source: 'Custom disk', evidence: 'custom/pgdata/PG_VERSION' },
        { kind: 'postgresql', source: 'Custom disk', evidence: 'empty-pg/pg_wal' },
        { kind: 'mysql', source: 'Custom disk', evidence: 'custom/ib_logfile2' },
        { kind: 'sqlite', source: 'Custom disk', evidence: 'custom/app.sqlite' },
        { kind: 'sqlite', source: 'Custom disk', evidence: 'custom/notes.sqlite3' }
      ])
    );
    expect(deep.databaseFootprints).toHaveLength(5);
    const warnings = deep.warnings.filter((w) => w.startsWith('Detected '));
    expect(warnings).toHaveLength(3);
    for (const warning of warnings) {
      expect(warning).toMatch(/not unusable/);
      expect(warning).toMatch(/snapshotHooks\/snapshotAdapter/);
    }
  });

  it('persists footprints in analytics and surfaces them in fleet report/check-in', async () => {
    const result = await run();
    // Analytics records the result's provenance/footprints when the manager records it.
    recordBackupAnalytics(root, imagePath, result);
    const entries = readAnalytics(root);
    expect(entries[0].databaseFootprints).toEqual(result.databaseFootprints);
    expect(
      validateCheckin(
        checkinWith(baseDestination({ lastBackupFootprints: entries[0].databaseFootprints }))
      )
    ).toMatchObject({ ok: true });

    const checkin = await buildFleetReport({
      directories: [root],
      appVersion: '1.16.9',
      hostname: 'PC-1',
      includeMedia: false
    });
    expect(checkin.destinations[0].lastBackupFootprints).toEqual(result.databaseFootprints);

    // Newest backup without footprints maps to null, never stale findings.
    recordBackupAnalytics(root, imagePath, {
      totalBytes: result.totalBytes,
      bytesWritten: result.bytesWritten,
      blocksWritten: result.blocksWritten,
      durationMs: result.durationMs,
      consistency: result.consistency
    });
    const clean = await buildFleetReport({
      directories: [root],
      appVersion: '1.16.9',
      hostname: 'PC-1',
      includeMedia: false
    });
    expect(clean.destinations[0].lastBackupFootprints).toBeNull();

    const html = FLEET_DASHBOARD_HTML;
    expect(html).toContain('lastBackupFootprints');
    expect(html).toContain('database footprints without hook/adapter');
    expect(html).toContain('DB: ');
  });
});
