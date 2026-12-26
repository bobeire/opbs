import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Client as PgClient } from 'pg';
import mysql from 'mysql2/promise';
import {
  createSnapshotAdapterSession,
  validateSnapshotAdapter,
  type MysqlAdapterSpec,
  type PostgresAdapterSpec,
  type SnapshotAdapterConfig,
  type SnapshotAdapterSession,
  type SnapshotAdapterSessionFactory,
  type SqliteAdapterSpec
} from '../../src/main/imaging/snapshot-adapters';
import { validateBackupPolicy } from '../../src/main/fleet/schema';
import { runBackupJob } from '../../src/main/helper/job-runner';
import type { ImagingJob, JobResult, NativeImagingApi } from '../../src/main/imaging/imaging-job';

const BLOCK = 16 * 1024;

function tempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

type SqliteTestDb = {
  exec(sql: string): void;
  prepare(sql: string): { get(...params: unknown[]): unknown };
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

describe('snapshot adapter validation', () => {
  const dir = tempDir('opbs-adapter-validation-');
  const db = path.join(dir, 'app.sqlite');
  const pass = path.join(dir, 'db.pass');
  const ca = path.join(dir, 'ca.pem');

  it('normalizes PostgreSQL config and defaults', () => {
    const minimal = validateSnapshotAdapter({
      type: 'postgresql',
      connection: { user: 'opbs', database: 'postgres' }
    });
    expect(minimal.ok).toBe(true);
    if (minimal.ok && minimal.adapter.type === 'postgresql') {
      expect(minimal.adapter).toEqual({
        type: 'postgresql',
        connection: { host: '127.0.0.1', port: 5432, user: 'opbs', database: 'postgres' },
        protocol: 'pg15',
        timeoutMs: 60_000,
        onReleaseFailure: 'fail'
      });
    }
    const full = validateSnapshotAdapter({
      type: 'postgresql',
      connection: {
        host: 'localhost',
        port: 5433,
        user: 'backup',
        database: 'mydb',
        passwordFile: pass,
        ssl: { caFile: ca, rejectUnauthorized: false }
      },
      protocol: 'legacy',
      timeoutSeconds: 15,
      onReleaseFailure: 'warn'
    });
    expect(full).toEqual({
      ok: true,
      adapter: {
        type: 'postgresql',
        connection: {
          host: 'localhost',
          port: 5433,
          user: 'backup',
          database: 'mydb',
          passwordFile: pass,
          ssl: { caFile: ca, rejectUnauthorized: false }
        },
        protocol: 'legacy',
        timeoutMs: 15_000,
        onReleaseFailure: 'warn'
      }
    });

    const bad = (value: unknown, pattern: RegExp) => {
      const result = validateSnapshotAdapter(value);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toMatch(pattern);
    };
    bad(null, /must be an object/);
    bad({ type: 'oracle' }, /type must be/);
    bad(
      { type: 'postgresql', connection: { user: 'u', database: 'd', password: 'inline' } },
      /connection\.password is not a recognized field/
    );
    bad({ type: 'postgresql', connection: { user: 'u' } }, /connection\.database is required/);
    bad({ type: 'postgresql', connection: { user: 'u', database: 'd', passwordFile: 'rel.pass' } }, /passwordFile must be an absolute path/);
    bad({ type: 'postgresql', connection: { user: 'u', database: 'd' }, protocol: 'v9' }, /protocol must be/);
    bad({ type: 'postgresql', connection: { user: 'u', database: 'd' }, timeoutSeconds: 0 }, /timeoutSeconds/);
    bad({ type: 'postgresql', connection: { user: 'u', database: 'd' }, timeoutSeconds: 601 }, /timeoutSeconds/);
    bad({ type: 'postgresql', connection: { user: 'u', database: 'd' }, timeoutSeconds: 1.5 }, /timeoutSeconds/);
    bad({ type: 'postgresql', connection: { user: 'u', database: 'd' }, onReleaseFailure: 'ignore' }, /onReleaseFailure/);
    bad({ type: 'postgresql', connection: { user: 'u', database: 'd', port: 70000 } }, /port must be/);
    bad({ type: 'postgresql', connection: { user: 'u', database: 'd', ssl: { caFile: 'rel.pem' } } }, /ssl\.caFile must be an absolute path/);
    bad({ type: 'postgresql', connection: { user: 'u', database: 'd', ssl: { nope: true } } }, /ssl\.nope is not a recognized field/);
    bad({ type: 'postgresql', connection: 'x' }, /connection must be an object/);
    bad({ type: 'postgresql', connection: { user: 'u', database: 'd' }, extra: 1 }, /extra is not a recognized field/);
  });

  it('normalizes MySQL config and validates lock mode/socket', () => {
    const minimal = validateSnapshotAdapter({
      type: 'mysql',
      connection: { user: 'backup' }
    });
    expect(minimal).toEqual({
      ok: true,
      adapter: {
        type: 'mysql',
        connection: { host: '127.0.0.1', port: 3306, user: 'backup' },
        lockMode: 'instance',
        timeoutMs: 60_000,
        onReleaseFailure: 'fail'
      }
    });
    const full = validateSnapshotAdapter({
      type: 'mysql',
      connection: {
        socketPath: path.join(dir, 'mysql.sock'),
        user: 'backup',
        database: 'shop',
        passwordFile: pass,
        ssl: { caFile: ca }
      },
      lockMode: 'flush-read-lock',
      timeoutSeconds: 20,
      onReleaseFailure: 'warn'
    });
    expect(full.ok).toBe(true);
    if (full.ok && full.adapter.type === 'mysql') {
      expect(full.adapter.connection).toEqual({
        host: '127.0.0.1',
        port: 3306,
        socketPath: path.join(dir, 'mysql.sock'),
        user: 'backup',
        database: 'shop',
        passwordFile: pass,
        ssl: { caFile: ca, rejectUnauthorized: true }
      });
      expect(full.adapter.lockMode).toBe('flush-read-lock');
      expect(full.adapter.onReleaseFailure).toBe('warn');
    }
    const bad = (value: unknown, pattern: RegExp) => {
      const result = validateSnapshotAdapter(value);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toMatch(pattern);
    };
    bad({ type: 'mysql', connection: { user: 'u' }, lockMode: 'global' }, /lockMode must be/);
    bad({ type: 'mysql', connection: { user: 'u', socketPath: 'relative.sock' } }, /socketPath must be an absolute path/);
    bad({ type: 'mysql', connection: { user: 'u', password: 'inline' } }, /connection\.password is not a recognized field/);
    bad({ type: 'mysql', connection: { user: 'u' }, databases: [] }, /databases is not a recognized field/);
    bad({ type: 'mysql', connection: { user: 'u' }, timeoutSeconds: 601 }, /timeoutSeconds/);
  });

  it('normalizes SQLite config and rejects duplicate/relative databases', () => {
    const minimal = validateSnapshotAdapter({
      type: 'sqlite',
      databases: [db]
    });
    expect(minimal.ok).toBe(true);
    if (minimal.ok && minimal.adapter.type === 'sqlite') {
      expect(minimal.adapter.databases).toEqual([db]);
      expect(minimal.adapter.timeoutMs).toBe(60_000);
      expect(minimal.adapter.onReleaseFailure).toBe('fail');
    }
    const bad = (value: unknown, pattern: RegExp) => {
      const result = validateSnapshotAdapter(value);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toMatch(pattern);
    };
    bad({ type: 'sqlite' }, /databases must be a non-empty array/);
    bad({ type: 'sqlite', databases: [] }, /databases must be a non-empty array/);
    bad({ type: 'sqlite', databases: Array.from({ length: 65 }, (_, i) => path.join(dir, `${i}.sqlite`)) }, /at most 64/);
    bad({ type: 'sqlite', databases: ['relative.sqlite'] }, /must be an absolute path/);
    bad({ type: 'sqlite', databases: [db, db] }, /duplicates/);
    bad({ type: 'sqlite', databases: [db], onReleaseFailure: 'nope' }, /onReleaseFailure/);
    bad({ type: 'sqlite', databases: [db], connection: {} }, /connection is not a recognized field/);
  });

  it('rejects snapshotAdapter in fleet policies (local-only)', () => {
    const result = validateBackupPolicy({
      kind: 'backup',
      sourceDiskIndex: 0,
      sourcePartitions: [1],
      destinationPath: 'D:\\Backups',
      snapshotAdapter: { type: 'sqlite', databases: [db] }
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/snapshotAdapter is local-only.*fleet policies/);
  });
});

const describeSqlite = sqliteCtor ? describe : describe.skip;

describeSqlite('SQLite adapter (real node:sqlite)', () => {
  let dir: string;

  beforeEach(() => {
    dir = tempDir('opbs-adapter-sqlite-');
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function makeDb(name = 'app.sqlite'): string {
    const file = path.join(dir, name);
    const db = new (sqliteCtor as NonNullable<typeof sqliteCtor>)(file);
    db.exec('CREATE TABLE t (v INTEGER); INSERT INTO t VALUES (1)');
    db.close();
    return file;
  }

  function config(databases: string[], timeoutMs = 1000, onReleaseFailure: 'fail' | 'warn' = 'fail'): SnapshotAdapterConfig {
    return { type: 'sqlite', databases, timeoutMs, onReleaseFailure };
  }

  const open = (file: string): SqliteTestDb => new (sqliteCtor as NonNullable<typeof sqliteCtor>)(file);

  it('blocks writers during the session, allows readers, and restores writes on release', async () => {
    const file = makeDb();
    const session = createSnapshotAdapterSession(config([file]));
    await session.start();
    const other = open(file);
    try {
      other.exec('PRAGMA busy_timeout = 100');
      expect(() => other.exec('INSERT INTO t VALUES (2)')).toThrow(/locked|busy/i);
      expect(other.prepare('SELECT count(*) AS c FROM t').get()).toMatchObject({ c: 1 });
    } finally {
      other.close();
    }
    await session.release();
    const after = open(file);
    try {
      after.exec('INSERT INTO t VALUES (3)');
      expect(after.prepare('SELECT count(*) AS c FROM t').get()).toMatchObject({ c: 2 });
    } finally {
      after.close();
    }
    // release is idempotent
    await expect(session.release()).resolves.toBeUndefined();
  });

  it('locks multiple databases and rolls back/ closes earlier locks if a later one fails', async () => {
    const a = makeDb('a.sqlite');
    const z = path.join(dir, 'z.sqlite');
    const session = createSnapshotAdapterSession(config([a, z]));
    await expect(session.start()).rejects.toThrow(/SQLite database not found/);
    // a.sqlite must not remain locked or open
    const check = open(a);
    try {
      check.exec('INSERT INTO t VALUES (5)');
    } finally {
      check.close();
    }
  });

  it('fails clearly when another writer holds the lock past the timeout', async () => {
    const file = makeDb();
    const holder = open(file);
    try {
      holder.exec('BEGIN IMMEDIATE');
      const session = createSnapshotAdapterSession(config([file], 100));
      await expect(session.start()).rejects.toThrow(/SQLite quiesce failed/);
      await expect(session.start()).rejects.toThrow(/locked|busy/i);
    } finally {
      holder.exec('ROLLBACK');
      holder.close();
    }
    const session = createSnapshotAdapterSession(config([file]));
    await session.start();
    await session.release();
  });

  it('rejects a directory or missing file without creating anything', async () => {
    const missing = path.join(dir, 'missing.sqlite');
    const session = createSnapshotAdapterSession(config([missing]));
    await expect(session.start()).rejects.toThrow(/SQLite database not found/);
    expect(fs.existsSync(missing)).toBe(false);

    const dirPath = path.join(dir, 'subdir');
    fs.mkdirSync(dirPath);
    const session2 = createSnapshotAdapterSession(config([dirPath]));
    await expect(session2.start()).rejects.toThrow(/not a regular file/);
  });
});

describe('snapshotAdapter in backup jobs', () => {
  let dir: string;
  let jobPath: string;
  let resultPath: string;
  let progressPath: string;
  let cancelPath: string;
  let imagePath: string;
  let eventLog: string;

  beforeEach(() => {
    dir = tempDir('opbs-adapter-job-');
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

  const mark = (event: string): void => {
    fs.appendFileSync(eventLog, `${event}\n`);
  };

  const events = (): string[] =>
    fs.existsSync(eventLog)
      ? fs.readFileSync(eventLog, 'utf-8').trim().split('\n').filter(Boolean)
      : [];

  const adapterSpec = (onReleaseFailure?: 'fail' | 'warn'): SqliteAdapterSpec => ({
    type: 'sqlite',
    databases: [path.join(dir, 'fake-app.sqlite')],
    timeoutSeconds: 5,
    ...(onReleaseFailure ? { onReleaseFailure } : {})
  });

  const writeJob = (
    adapter: unknown,
    opts: { linux?: boolean; snapshotHooks?: unknown } = {}
  ): void => {
    const job = {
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
          readSource: opts.linux ? 'physical' : 'volume',
          ...(opts.linux ? {} : { volumeDevicePath: '\\\\?\\Volume{vol-1}\\' })
        }
      ],
      ...(opts.linux ? { allowInconsistentCapture: true } : {}),
      ...(adapter !== undefined ? { snapshotAdapter: adapter } : {}),
      ...(opts.snapshotHooks !== undefined ? { snapshotHooks: opts.snapshotHooks } : {})
    } as ImagingJob;
    fs.writeFileSync(jobPath, JSON.stringify(job));
  };

  const readResult = (): JobResult =>
    JSON.parse(fs.readFileSync(resultPath, 'utf-8')) as JobResult;

  function loggingNative(options: { failSnapshot?: boolean } = {}) {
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
    };
  }

  function factory(mode: { startFail?: boolean; releaseFail?: boolean } = {}): SnapshotAdapterSessionFactory {
    return (config: SnapshotAdapterConfig): SnapshotAdapterSession => ({
      type: config.type,
      description: 'fake adapter',
      start: vi.fn(async () => {
        mark('start');
        if (mode.startFail) throw new Error('start failed: connection refused');
      }),
      release: vi.fn(async () => {
        mark('release');
        if (mode.releaseFail) throw new Error('release failed: connection lost');
      })
    });
  }

  it('Windows snapshot: start -> snapshot -> release -> read', async () => {
    writeJob(adapterSpec());
    const native = loggingNative();
    await runBackupJob(jobPath, resultPath, progressPath, cancelPath, native, undefined, 'win32', factory());

    const result = readResult();
    expect(result.ok).toBe(true);
    expect(result.snapshotAdapter).toEqual({ type: 'sqlite', pre: 'completed', post: 'completed' });
    expect(result.consistency).toEqual({
      mode: 'snapshot-adapter',
      adapter: 'sqlite',
      snapshottedPartitions: 1,
      livePartitions: 0
    });
    const seen = events();
    expect(seen.slice(0, 3)).toEqual(['start', 'snapshot', 'release']);
    expect(seen).toContain('read');
    expect(seen.indexOf('read')).toBeGreaterThan(seen.indexOf('release'));
    expect(native.deleteSnapshot).toHaveBeenCalled();
  });

  it('Linux live capture: keeps adapter held through all reads, releases last', async () => {
    writeJob(adapterSpec(), { linux: true });
    const native = loggingNative();
    await runBackupJob(jobPath, resultPath, progressPath, cancelPath, native, undefined, 'linux', factory());

    const result = readResult();
    expect(result.ok).toBe(true);
    expect(result.snapshotAdapter).toEqual({ type: 'sqlite', pre: 'completed', post: 'completed' });
    expect(result.consistency).toEqual({
      mode: 'snapshot-adapter',
      adapter: 'sqlite',
      snapshottedPartitions: 0,
      livePartitions: 1
    });
    const seen = events();
    expect(seen[0]).toBe('start');
    expect(seen[seen.length - 1]).toBe('release');
    expect(seen.filter((e) => e === 'read').length).toBeGreaterThan(0);
    expect(seen).not.toContain('snapshot');
  });

  it('start failure aborts before snapshot/read and reports pre=failed, post=skipped', async () => {
    writeJob(adapterSpec());
    const native = loggingNative();
    await runBackupJob(jobPath, resultPath, progressPath, cancelPath, native, undefined, 'win32', factory({ startFail: true }));

    const result = readResult();
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/Application snapshot adapter failed to start/);
    expect(result.error).toMatch(/start failed: connection refused/);
    expect(result.snapshotAdapter).toEqual({ type: 'sqlite', pre: 'failed', post: 'skipped' });
    expect(events()).toEqual(['start']);
    expect(native.createSnapshotSet).not.toHaveBeenCalled();
    expect(fs.existsSync(imagePath)).toBe(false);
  });

  it('releases the adapter when snapshot creation fails', async () => {
    writeJob(adapterSpec());
    const native = loggingNative({ failSnapshot: true });
    await runBackupJob(jobPath, resultPath, progressPath, cancelPath, native, undefined, 'win32', factory());

    const result = readResult();
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/Failed to create VSS snapshot/);
    expect(result.snapshotAdapter).toEqual({ type: 'sqlite', pre: 'completed', post: 'completed' });
    expect(events().slice(0, 3)).toEqual(['start', 'snapshot', 'release']);
    expect(fs.existsSync(imagePath)).toBe(false);
  });

  it('fails the job by default when release fails after the snapshot', async () => {
    writeJob(adapterSpec());
    const native = loggingNative();
    await runBackupJob(jobPath, resultPath, progressPath, cancelPath, native, undefined, 'win32', factory({ releaseFail: true }));

    const result = readResult();
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/Application snapshot adapter release failed/);
    expect(result.error).toMatch(/may still be quiesced/);
    expect(result.error).toMatch(/release failed: connection lost/);
    expect(result.snapshotAdapter).toEqual({ type: 'sqlite', pre: 'completed', post: 'failed' });
    expect(events()).toEqual(['start', 'snapshot', 'release']);
    expect(fs.existsSync(imagePath)).toBe(false);
    expect(native.deleteSnapshot).toHaveBeenCalled();
  });

  it('keeps the backup with a warning when onReleaseFailure is "warn"', async () => {
    writeJob(adapterSpec('warn'));
    const native = loggingNative();
    await runBackupJob(jobPath, resultPath, progressPath, cancelPath, native, undefined, 'win32', factory({ releaseFail: true }));

    const result = readResult();
    expect(result.ok).toBe(true);
    expect(result.snapshotAdapter).toEqual({ type: 'sqlite', pre: 'completed', post: 'failed' });
    expect(result.warnings.join('\n')).toMatch(/Application snapshot adapter release failed/);
    expect(result.warnings.join('\n')).toMatch(/may still be quiesced/);
    expect(result.warnings.join('\n')).toMatch(/onReleaseFailure is "warn"/);
    expect(fs.existsSync(imagePath)).toBe(true);
    const seen = events();
    expect(seen.slice(0, 4)).toEqual(['start', 'snapshot', 'release', 'read']);
  });

  it('releases the adapter when a Linux live capture fails before release', async () => {
    writeJob(adapterSpec(), { linux: true });
    const native = loggingNative();
    (native.readBlocks as ReturnType<typeof vi.fn>).mockImplementation(() => {
      mark('read');
      throw new Error('read failed: EIO');
    });
    await runBackupJob(jobPath, resultPath, progressPath, cancelPath, native, undefined, 'linux', factory());

    const result = readResult();
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/read failed: EIO|Backup aborted/);
    expect(result.snapshotAdapter).toEqual({ type: 'sqlite', pre: 'completed', post: 'completed' });
    const seen = events();
    expect(seen[0]).toBe('start');
    expect(seen[seen.length - 1]).toBe('release');
    expect(fs.existsSync(imagePath)).toBe(false);
  });

  it('rejects malformed adapters and hooks+adapter together before any I/O', async () => {
    writeJob({ type: 'postgresql', connection: { user: 'u' } });
    const native = loggingNative();
    await runBackupJob(jobPath, resultPath, progressPath, cancelPath, native, undefined, 'win32', factory());
    let result = readResult();
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/Invalid snapshotAdapter/);
    expect(native.createSnapshotSet).not.toHaveBeenCalled();
    expect(events()).toEqual([]);

    writeJob(adapterSpec(), {
      snapshotHooks: {
        pre: { command: process.execPath, args: ['-e', '0'] },
        post: { command: process.execPath, args: ['-e', '0'] }
      }
    });
    await runBackupJob(jobPath, resultPath, progressPath, cancelPath, native, undefined, 'win32', factory());
    result = readResult();
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/snapshotHooks or snapshotAdapter.*not both/);
    expect(native.createSnapshotSet).not.toHaveBeenCalled();
    expect(events()).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Real database integration tests. They run in CI (verify.yml app-adapters
// job) when the connection URLs are set; locally they skip cleanly.
// ---------------------------------------------------------------------------

interface ParsedDbUrl {
  host: string;
  port?: number;
  user: string;
  password: string;
  database: string;
}

function parseDbUrl(raw: string): ParsedDbUrl {
  const url = new URL(raw);
  return {
    host: url.hostname,
    ...(url.port ? { port: Number(url.port) } : {}),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: decodeURIComponent(url.pathname.replace(/^\//, ''))
  };
}

const PG_URL = process.env.OPBS_TEST_PG_URL;
const MYSQL_URL = process.env.OPBS_TEST_MYSQL_URL;
const describePg = PG_URL ? describe : describe.skip;
const describeMysql = MYSQL_URL ? describe : describe.skip;

describePg('PostgreSQL adapter (real server)', () => {
  let dir: string;
  let session: SnapshotAdapterSession | null = null;

  beforeEach(() => {
    dir = tempDir('opbs-adapter-pg-');
  });

  afterEach(async () => {
    if (session) {
      try {
        await session.release();
      } catch {
        /* already released */
      }
      session = null;
    }
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('pg_backup_start / pg_backup_stop round-trip and clean release', async () => {
    const parsed = parseDbUrl(PG_URL as string);
    const passFile = path.join(dir, 'pg.pass');
    fs.writeFileSync(passFile, `${parsed.password}\n`);
    const spec: PostgresAdapterSpec = {
      type: 'postgresql',
      connection: {
        host: parsed.host,
        ...(parsed.port ? { port: parsed.port } : {}),
        user: parsed.user,
        database: parsed.database,
        passwordFile: passFile
      },
      timeoutSeconds: 30
    };
    const validated = validateSnapshotAdapter(spec);
    expect(validated.ok).toBe(true);
    if (!validated.ok) return;
    session = createSnapshotAdapterSession(validated.adapter);

    await session.start();
    // The server stays reachable for ordinary clients while the adapter holds
    // its backup-mode session open.
    const probe = new PgClient({
      host: parsed.host,
      ...(parsed.port ? { port: parsed.port } : {}),
      user: parsed.user,
      password: parsed.password,
      database: parsed.database
    });
    try {
      await probe.connect();
      const active = await probe.query('SELECT current_database() AS db');
      expect(active.rows[0].db).toBe(parsed.database);
    } finally {
      await probe.end().catch(() => undefined);
    }

    await session.release();
    session = null;
    // A second cycle on a fresh connection proves release finished cleanly and
    // the server accepts another backup session.
    const second = createSnapshotAdapterSession(validated.adapter);
    try {
      await second.start();
    } finally {
      await second.release();
    }
  });

  it('reports bad credentials/connection cleanly without leaking the password', async () => {
    const parsed = parseDbUrl(PG_URL as string);
    const passFile = path.join(dir, 'wrong.pass');
    const wrong = 'definitely-wrong-password-xyz';
    fs.writeFileSync(passFile, `${wrong}\n`);
    const validated = validateSnapshotAdapter({
      type: 'postgresql',
      connection: {
        host: parsed.host,
        port: parsed.port ?? 5432,
        user: parsed.user,
        database: parsed.database,
        passwordFile: passFile
      },
      timeoutSeconds: 10
    });
    expect(validated.ok).toBe(true);
    if (!validated.ok) return;
    const bad = createSnapshotAdapterSession(validated.adapter);
    try {
      await bad.start();
      throw new Error('connection unexpectedly succeeded');
    } catch (error) {
      const message = errorMessage(error);
      expect(message).toMatch(/PostgreSQL quiesce failed/);
      expect(message).not.toContain(wrong);
    }
  });
});

describeMysql('MySQL/MariaDB adapter (real server)', () => {
  let dir: string;
  let session: SnapshotAdapterSession | null = null;

  beforeEach(() => {
    dir = tempDir('opbs-adapter-mysql-');
  });

  afterEach(async () => {
    if (session) {
      try {
        await session.release();
      } catch {
        /* already released */
      }
      session = null;
    }
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function specFor(parsed: ParsedDbUrl, passFile: string, lockMode: 'instance' | 'flush-read-lock'): MysqlAdapterSpec {
    return {
      type: 'mysql',
      connection: {
        host: parsed.host,
        ...(parsed.port ? { port: parsed.port } : {}),
        user: parsed.user,
        database: parsed.database,
        passwordFile: passFile
      },
      lockMode,
      timeoutSeconds: 30
    };
  }

  for (const lockMode of ['instance', 'flush-read-lock'] as const) {
    it(`acquires and releases with lockMode=${lockMode}`, async () => {
      const parsed = parseDbUrl(MYSQL_URL as string);
      const passFile = path.join(dir, 'mysql.pass');
      fs.writeFileSync(passFile, `${parsed.password}\n`);
      const validated = validateSnapshotAdapter(specFor(parsed, passFile, lockMode));
      expect(validated.ok).toBe(true);
      if (!validated.ok) return;
      session = createSnapshotAdapterSession(validated.adapter);
      await session.start();
      await session.release();
      session = null;
    });
  }

  it('flush-read-lock blocks another session write until release', async () => {
    const parsed = parseDbUrl(MYSQL_URL as string);
    const passFile = path.join(dir, 'mysql.pass');
    fs.writeFileSync(passFile, `${parsed.password}\n`);
    const validated = validateSnapshotAdapter(specFor(parsed, passFile, 'flush-read-lock'));
    expect(validated.ok).toBe(true);
    if (!validated.ok) return;

    const admin = await mysql.createConnection({
      host: parsed.host,
      ...(parsed.port ? { port: parsed.port } : {}),
      user: parsed.user,
      password: parsed.password,
      database: parsed.database
    });
    try {
      await admin.query('DROP TABLE IF EXISTS opbs_lock_probe');
      await admin.query('CREATE TABLE opbs_lock_probe (v INT)');
    } finally {
      await admin.end();
    }

    session = createSnapshotAdapterSession(validated.adapter);
    await session.start();
    const writer = await mysql.createConnection({
      host: parsed.host,
      ...(parsed.port ? { port: parsed.port } : {}),
      user: parsed.user,
      password: parsed.password,
      database: parsed.database
    });
    let settled = false;
    const insert = writer
      .query('INSERT INTO opbs_lock_probe VALUES (1)')
      .then(() => {
        settled = true;
      })
      .catch((error: unknown) => {
        settled = true;
        throw error;
      });
    try {
      await new Promise((resolve) => setTimeout(resolve, 250));
      expect(settled).toBe(false);
      await session.release();
      session = null;
      await insert;
      expect(settled).toBe(true);
    } finally {
      await writer.end().catch(() => undefined);
      const cleanup = await mysql.createConnection({
        host: parsed.host,
        ...(parsed.port ? { port: parsed.port } : {}),
        user: parsed.user,
        password: parsed.password,
        database: parsed.database
      });
      try {
        await cleanup.query('DROP TABLE IF EXISTS opbs_lock_probe');
      } finally {
        await cleanup.end().catch(() => undefined);
      }
    }
  });
});
