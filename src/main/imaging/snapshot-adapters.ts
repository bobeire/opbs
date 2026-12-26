/**
 * Built-in application quiesce adapters around backup capture (Phase B of
 * docs/app-aware-backup.md).
 *
 * Unlike the generic one-shot snapshotHooks (Phase A), these adapters need a
 * session that stays open across the snapshot:
 *
 *   - PostgreSQL: pg_backup_start() / pg_backup_stop() must run in the same
 *     database session.
 *   - MySQL/MariaDB: LOCK INSTANCE FOR BACKUP / UNLOCK INSTANCE (or
 *     FLUSH TABLES WITH READ LOCK / UNLOCK TABLES) is session-scoped.
 *   - SQLite: an IMMEDIATE write transaction on each configured database
 *     blocks writers while still allowing readers, holds through the
 *     snapshot/live read, then rolls back (no data is modified).
 *
 * Adapters are local-only configuration: fleet policy validation rejects
 * snapshotAdapter just like snapshotHooks. Connection passwords are read at
 * runtime from an absolute passwordFile, never from the job JSON.
 */
import * as fs from 'fs';
import * as path from 'path';
// Runtime drivers are loaded lazily inside the PostgreSQL/MySQL adapters:
// job-runner is also loaded in WinPE/Linux rescue payloads that only ship the
// restore path and do not bundle the database drivers.
import type * as PgModule from 'pg';
import type * as MysqlPromise from 'mysql2/promise';

export type SnapshotAdapterType = 'postgresql' | 'mysql' | 'sqlite';

export interface AdapterSslSpec {
  /** Optional PEM CA bundle; absolute path. System CAs when omitted. */
  caFile?: string;
  /** Default true. */
  rejectUnauthorized?: boolean;
}

export interface PostgresConnectionSpec {
  host?: string;
  port?: number;
  user: string;
  database: string;
  /** Absolute path to a protected single-line password file. */
  passwordFile?: string;
  ssl?: AdapterSslSpec;
}

export interface PostgresAdapterSpec {
  type: 'postgresql';
  connection: PostgresConnectionSpec;
  /** 'pg15' (default) uses pg_backup_start/pg_backup_stop; 'legacy' uses pg_start_backup/pg_stop_backup. */
  protocol?: 'pg15' | 'legacy';
  timeoutSeconds?: number;
  onReleaseFailure?: 'fail' | 'warn';
}

export interface MysqlConnectionSpec {
  host?: string;
  port?: number;
  /** Unix socket path (absolute); when set host/port are ignored. */
  socketPath?: string;
  user: string;
  database?: string;
  /** Absolute path to a protected single-line password file. */
  passwordFile?: string;
  ssl?: AdapterSslSpec;
}

export interface MysqlAdapterSpec {
  type: 'mysql';
  connection: MysqlConnectionSpec;
  /** 'instance' (default) uses LOCK INSTANCE FOR BACKUP; 'flush-read-lock' uses FLUSH TABLES WITH READ LOCK. */
  lockMode?: 'instance' | 'flush-read-lock';
  timeoutSeconds?: number;
  onReleaseFailure?: 'fail' | 'warn';
}

export interface SqliteAdapterSpec {
  type: 'sqlite';
  /** Absolute database file paths; all locks are held across the capture. */
  databases: string[];
  timeoutSeconds?: number;
  onReleaseFailure?: 'fail' | 'warn';
}

export type SnapshotAdapterSpec = PostgresAdapterSpec | MysqlAdapterSpec | SqliteAdapterSpec;

export interface AdapterSslConfig {
  caFile?: string;
  rejectUnauthorized: boolean;
}

export interface PostgresAdapterConfig {
  type: 'postgresql';
  connection: {
    host: string;
    port: number;
    user: string;
    database: string;
    passwordFile?: string;
    ssl?: AdapterSslConfig;
  };
  protocol: 'pg15' | 'legacy';
  timeoutMs: number;
  onReleaseFailure: 'fail' | 'warn';
}

export interface MysqlAdapterConfig {
  type: 'mysql';
  connection: {
    host: string;
    port: number;
    socketPath?: string;
    user: string;
    database?: string;
    passwordFile?: string;
    ssl?: AdapterSslConfig;
  };
  lockMode: 'instance' | 'flush-read-lock';
  timeoutMs: number;
  onReleaseFailure: 'fail' | 'warn';
}

export interface SqliteAdapterConfig {
  type: 'sqlite';
  databases: string[];
  timeoutMs: number;
  onReleaseFailure: 'fail' | 'warn';
}

export type SnapshotAdapterConfig = PostgresAdapterConfig | MysqlAdapterConfig | SqliteAdapterConfig;

export type SnapshotAdapterValidation =
  | { ok: true; adapter: SnapshotAdapterConfig }
  | { ok: false; error: string };

export const DEFAULT_ADAPTER_TIMEOUT_SECONDS = 60;
export const MAX_ADAPTER_TIMEOUT_SECONDS = 600;
const MAX_PATH_CHARS = 4096;
const MAX_NAME_CHARS = 256;
const MAX_SQLITE_DATABASES = 64;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasNulOrLineBreak(value: string): boolean {
  return value.includes('\0') || value.includes('\r') || value.includes('\n');
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

type FieldResult = { ok: true; value: string | undefined } | { ok: false; error: string };

function readStringField(
  value: unknown,
  label: string,
  opts: { required?: boolean; max: number }
): FieldResult {
  if (value === undefined) {
    return opts.required ? { ok: false, error: `${label} is required` } : { ok: true, value: undefined };
  }
  if (typeof value !== 'string') return { ok: false, error: `${label} must be a string` };
  const trimmed = value.trim();
  if (!trimmed) return { ok: false, error: `${label} must be a non-empty string` };
  if (trimmed.length > opts.max) return { ok: false, error: `${label} must be at most ${opts.max} characters` };
  if (hasNulOrLineBreak(trimmed)) return { ok: false, error: `${label} must be a single line` };
  return { ok: true, value: trimmed };
}

function readAbsolutePathField(
  value: unknown,
  label: string,
  opts: { required?: boolean } = {}
): FieldResult {
  const read = readStringField(value, label, { required: opts.required, max: MAX_PATH_CHARS });
  if (!read.ok) return read;
  if (read.value !== undefined && !path.isAbsolute(read.value)) {
    return { ok: false, error: `${label} must be an absolute path` };
  }
  return read;
}

function readPortField(value: unknown, label: string): { ok: true; value: number | undefined } | { ok: false; error: string } {
  if (value === undefined) return { ok: true, value: undefined };
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 65535) {
    return { ok: false, error: `${label} must be an integer from 1 to 65535` };
  }
  return { ok: true, value };
}

function readSsl(
  value: unknown,
  label: string
): { ok: true; ssl: AdapterSslConfig | undefined } | { ok: false; error: string } {
  if (value === undefined) return { ok: true, ssl: undefined };
  if (!isRecord(value)) return { ok: false, error: `${label} must be an object` };
  for (const key of Object.keys(value)) {
    if (key !== 'caFile' && key !== 'rejectUnauthorized') {
      return { ok: false, error: `${label}.${key} is not a recognized field` };
    }
  }
  const caFile = readAbsolutePathField(value.caFile, `${label}.caFile`);
  if (!caFile.ok) return caFile;
  if (value.rejectUnauthorized !== undefined && typeof value.rejectUnauthorized !== 'boolean') {
    return { ok: false, error: `${label}.rejectUnauthorized must be a boolean` };
  }
  return {
    ok: true,
    ssl: {
      ...(caFile.value !== undefined ? { caFile: caFile.value } : {}),
      rejectUnauthorized: value.rejectUnauthorized !== false
    }
  };
}

function readTimeoutAndFailure(value: Record<string, unknown>): {
  ok: true;
  timeoutMs: number;
  onReleaseFailure: 'fail' | 'warn';
} | { ok: false; error: string } {
  let timeoutSeconds = DEFAULT_ADAPTER_TIMEOUT_SECONDS;
  if (value.timeoutSeconds !== undefined) {
    if (
      typeof value.timeoutSeconds !== 'number' ||
      !Number.isInteger(value.timeoutSeconds) ||
      value.timeoutSeconds < 1 ||
      value.timeoutSeconds > MAX_ADAPTER_TIMEOUT_SECONDS
    ) {
      return {
        ok: false,
        error: `snapshotAdapter.timeoutSeconds must be an integer from 1 to ${MAX_ADAPTER_TIMEOUT_SECONDS}`
      };
    }
    timeoutSeconds = value.timeoutSeconds;
  }
  let onReleaseFailure: 'fail' | 'warn' = 'fail';
  if (value.onReleaseFailure !== undefined) {
    if (value.onReleaseFailure !== 'fail' && value.onReleaseFailure !== 'warn') {
      return { ok: false, error: 'snapshotAdapter.onReleaseFailure must be "fail" or "warn"' };
    }
    onReleaseFailure = value.onReleaseFailure;
  }
  return { ok: true, timeoutMs: timeoutSeconds * 1000, onReleaseFailure };
}

/**
 * Validate and normalize `snapshotAdapter`. Rejects unknown fields, relative
 * paths, inline passwords (use passwordFile), and malformed timeouts.
 */
export function validateSnapshotAdapter(value: unknown): SnapshotAdapterValidation {
  if (!isRecord(value)) return { ok: false, error: 'snapshotAdapter must be an object' };
  const type = value.type;
  if (type !== 'postgresql' && type !== 'mysql' && type !== 'sqlite') {
    return { ok: false, error: 'snapshotAdapter.type must be "postgresql", "mysql" or "sqlite"' };
  }
  const common = readTimeoutAndFailure(value);
  if (!common.ok) return common;

  if (type === 'postgresql') {
    for (const key of Object.keys(value)) {
      if (!['type', 'connection', 'protocol', 'timeoutSeconds', 'onReleaseFailure'].includes(key)) {
        return { ok: false, error: `snapshotAdapter.${key} is not a recognized field` };
      }
    }
    const conn = value.connection;
    if (!isRecord(conn)) return { ok: false, error: 'snapshotAdapter.connection must be an object' };
    for (const key of Object.keys(conn)) {
      if (!['host', 'port', 'user', 'database', 'passwordFile', 'ssl'].includes(key)) {
        return { ok: false, error: `snapshotAdapter.connection.${key} is not a recognized field` };
      }
    }
    const host = readStringField(conn.host, 'snapshotAdapter.connection.host', { max: MAX_NAME_CHARS });
    if (!host.ok) return host;
    const port = readPortField(conn.port, 'snapshotAdapter.connection.port');
    if (!port.ok) return port;
    const user = readStringField(conn.user, 'snapshotAdapter.connection.user', {
      required: true,
      max: MAX_NAME_CHARS
    });
    if (!user.ok) return user;
    const database = readStringField(conn.database, 'snapshotAdapter.connection.database', {
      required: true,
      max: MAX_NAME_CHARS
    });
    if (!database.ok) return database;
    const passwordFile = readAbsolutePathField(conn.passwordFile, 'snapshotAdapter.connection.passwordFile');
    if (!passwordFile.ok) return passwordFile;
    const ssl = readSsl(conn.ssl, 'snapshotAdapter.connection.ssl');
    if (!ssl.ok) return ssl;
    if (value.protocol !== undefined && value.protocol !== 'pg15' && value.protocol !== 'legacy') {
      return { ok: false, error: 'snapshotAdapter.protocol must be "pg15" or "legacy"' };
    }
    return {
      ok: true,
      adapter: {
        type: 'postgresql',
        connection: {
          host: host.value ?? '127.0.0.1',
          port: port.value ?? 5432,
          user: user.value!,
          database: database.value!,
          ...(passwordFile.value !== undefined ? { passwordFile: passwordFile.value } : {}),
          ...(ssl.ssl !== undefined ? { ssl: ssl.ssl } : {})
        },
        protocol: value.protocol === 'legacy' ? 'legacy' : 'pg15',
        timeoutMs: common.timeoutMs,
        onReleaseFailure: common.onReleaseFailure
      }
    };
  }

  if (type === 'mysql') {
    for (const key of Object.keys(value)) {
      if (
        !['type', 'connection', 'lockMode', 'timeoutSeconds', 'onReleaseFailure'].includes(key)
      ) {
        return { ok: false, error: `snapshotAdapter.${key} is not a recognized field` };
      }
    }
    const conn = value.connection;
    if (!isRecord(conn)) return { ok: false, error: 'snapshotAdapter.connection must be an object' };
    for (const key of Object.keys(conn)) {
      if (!['host', 'port', 'socketPath', 'user', 'database', 'passwordFile', 'ssl'].includes(key)) {
        return { ok: false, error: `snapshotAdapter.connection.${key} is not a recognized field` };
      }
    }
    const host = readStringField(conn.host, 'snapshotAdapter.connection.host', { max: MAX_NAME_CHARS });
    if (!host.ok) return host;
    const port = readPortField(conn.port, 'snapshotAdapter.connection.port');
    if (!port.ok) return port;
    const socketPath = readAbsolutePathField(conn.socketPath, 'snapshotAdapter.connection.socketPath');
    if (!socketPath.ok) return socketPath;
    const user = readStringField(conn.user, 'snapshotAdapter.connection.user', {
      required: true,
      max: MAX_NAME_CHARS
    });
    if (!user.ok) return user;
    const database = readStringField(conn.database, 'snapshotAdapter.connection.database', {
      max: MAX_NAME_CHARS
    });
    if (!database.ok) return database;
    const passwordFile = readAbsolutePathField(conn.passwordFile, 'snapshotAdapter.connection.passwordFile');
    if (!passwordFile.ok) return passwordFile;
    const ssl = readSsl(conn.ssl, 'snapshotAdapter.connection.ssl');
    if (!ssl.ok) return ssl;
    if (value.lockMode !== undefined && value.lockMode !== 'instance' && value.lockMode !== 'flush-read-lock') {
      return { ok: false, error: 'snapshotAdapter.lockMode must be "instance" or "flush-read-lock"' };
    }
    return {
      ok: true,
      adapter: {
        type: 'mysql',
        connection: {
          host: host.value ?? '127.0.0.1',
          port: port.value ?? 3306,
          ...(socketPath.value !== undefined ? { socketPath: socketPath.value } : {}),
          user: user.value!,
          ...(database.value !== undefined ? { database: database.value } : {}),
          ...(passwordFile.value !== undefined ? { passwordFile: passwordFile.value } : {}),
          ...(ssl.ssl !== undefined ? { ssl: ssl.ssl } : {})
        },
        lockMode: value.lockMode === 'flush-read-lock' ? 'flush-read-lock' : 'instance',
        timeoutMs: common.timeoutMs,
        onReleaseFailure: common.onReleaseFailure
      }
    };
  }

  // sqlite
  for (const key of Object.keys(value)) {
    if (!['type', 'databases', 'timeoutSeconds', 'onReleaseFailure'].includes(key)) {
      return { ok: false, error: `snapshotAdapter.${key} is not a recognized field` };
    }
  }
  if (!Array.isArray(value.databases) || value.databases.length === 0 || value.databases.length > MAX_SQLITE_DATABASES) {
    return {
      ok: false,
      error: `snapshotAdapter.databases must be a non-empty array of at most ${MAX_SQLITE_DATABASES} absolute database paths`
    };
  }
  const databases: string[] = [];
  const seen = new Set<string>();
  for (const [index, entry] of value.databases.entries()) {
    const read = readAbsolutePathField(entry, `snapshotAdapter.databases[${index}]`, { required: true });
    if (!read.ok) return read;
    const resolved = path.resolve(read.value!);
    const key = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
    if (seen.has(key)) return { ok: false, error: `snapshotAdapter.databases[${index}] duplicates "${resolved}"` };
    seen.add(key);
    databases.push(resolved);
  }
  return {
    ok: true,
    adapter: {
      type: 'sqlite',
      databases,
      timeoutMs: common.timeoutMs,
      onReleaseFailure: common.onReleaseFailure
    }
  };
}

export interface SnapshotAdapterSession {
  readonly type: SnapshotAdapterType;
  /** Short non-secret description for logs. */
  readonly description: string;
  /** Acquire the quiesce/locks. Must clean up partial locks and throw on failure. */
  start(): Promise<void>;
  /** Release the quiesce/locks (idempotent); always closes connections. */
  release(): Promise<void>;
}

export type SnapshotAdapterSessionFactory = (config: SnapshotAdapterConfig) => SnapshotAdapterSession;

export function snapshotAdapterDescription(config: SnapshotAdapterConfig): string {
  if (config.type === 'postgresql') {
    return `PostgreSQL (${config.protocol === 'legacy' ? 'pg_start_backup/pg_stop_backup' : 'pg_backup_start/pg_backup_stop'})`;
  }
  if (config.type === 'mysql') {
    return `MySQL/MariaDB (${config.lockMode === 'flush-read-lock' ? 'FLUSH TABLES WITH READ LOCK' : 'LOCK INSTANCE FOR BACKUP'})`;
  }
  return `SQLite (BEGIN IMMEDIATE on ${config.databases.length} database(s))`;
}

function readPassword(passwordFile: string | undefined, service: string): string | undefined {
  if (!passwordFile) return undefined;
  let raw: string;
  try {
    raw = fs.readFileSync(passwordFile, 'utf-8');
  } catch (error) {
    throw new Error(`cannot read ${service} passwordFile: ${errorMessage(error)}`, { cause: error });
  }
  const value = raw.replace(/\r?\n$/, '');
  if (value.includes('\r') || value.includes('\n') || value.includes('\0')) {
    throw new Error(`${service} passwordFile must contain a single-line password`);
  }
  return value;
}

function loadSsl(
  ssl: AdapterSslConfig | undefined,
  service: string
): { ca?: Buffer; rejectUnauthorized: boolean } | undefined {
  if (!ssl) return undefined;
  let ca: Buffer | undefined;
  if (ssl.caFile) {
    try {
      ca = fs.readFileSync(ssl.caFile);
    } catch (error) {
      throw new Error(`cannot read ${service} ssl.caFile: ${errorMessage(error)}`, { cause: error });
    }
  }
  return { ...(ca ? { ca } : {}), rejectUnauthorized: ssl.rejectUnauthorized };
}

type PgConstructor = {
  Client: new (config: PgModule.ClientConfig) => PgModule.Client;
};

function loadPgDriver(): PgConstructor {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('pg') as PgConstructor;
  } catch (error) {
    throw new Error(
      'PostgreSQL adapter requires the pg driver (installed with the full OPBS app; not present in minimal rescue payloads)',
      { cause: error }
    );
  }
}

type MysqlDriver = {
  createConnection(options: MysqlPromise.ConnectionOptions): Promise<MysqlPromise.Connection>;
};

function loadMysqlDriver(): MysqlDriver {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('mysql2/promise') as MysqlDriver;
  } catch (error) {
    throw new Error(
      'MySQL adapter requires the mysql2 driver (installed with the full OPBS app; not present in minimal rescue payloads)',
      { cause: error }
    );
  }
}

class PostgresAdapter implements SnapshotAdapterSession {
  readonly type = 'postgresql' as const;
  readonly description: string;
  private client: PgModule.Client | null = null;
  private started = false;

  constructor(private readonly config: PostgresAdapterConfig) {
    this.description = snapshotAdapterDescription(config);
  }

  async start(): Promise<void> {
    const c = this.config.connection;
    const password = readPassword(c.passwordFile, 'PostgreSQL');
    const ssl = loadSsl(c.ssl, 'PostgreSQL');
    const options: PgModule.ClientConfig = {
      host: c.host,
      port: c.port,
      user: c.user,
      database: c.database,
      ...(password !== undefined ? { password } : {}),
      ...(ssl ? { ssl } : {}),
      connectionTimeoutMillis: this.config.timeoutMs,
      query_timeout: this.config.timeoutMs,
      statement_timeout: this.config.timeoutMs
    };
    const { Client } = loadPgDriver();
    const client = new Client(options);
    this.client = client;
    try {
      await client.connect();
      if (this.config.protocol === 'legacy') {
        await client.query('SELECT pg_start_backup($1, true, false)', [`opbs_${Date.now()}`]);
      } else {
        await client.query('SELECT pg_backup_start($1, true)', [`opbs_${Date.now()}`]);
      }
      this.started = true;
    } catch (error) {
      await this.closeQuietly();
      throw new Error(`PostgreSQL quiesce failed: ${errorMessage(error)}`, { cause: error });
    }
  }

  async release(): Promise<void> {
    const client = this.client;
    if (!client) return;
    try {
      if (this.started) {
        if (this.config.protocol === 'legacy') {
          await client.query('SELECT pg_stop_backup(false)');
        } else {
          await client.query('SELECT * FROM pg_backup_stop()');
        }
        this.started = false;
      }
    } catch (error) {
      throw new Error(`PostgreSQL release failed: ${errorMessage(error)}`, { cause: error });
    } finally {
      await this.closeQuietly();
    }
  }

  private async closeQuietly(): Promise<void> {
    const client = this.client;
    this.client = null;
    if (!client) return;
    try {
      await client.end();
    } catch {
      /* connection may already be closed/broken */
    }
  }
}

function withQueryTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${timeoutMs} ms`)), timeoutMs);
    timer.unref?.();
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

class MysqlAdapter implements SnapshotAdapterSession {
  readonly type = 'mysql' as const;
  readonly description: string;
  private connection: MysqlPromise.Connection | null = null;
  private started = false;

  constructor(private readonly config: MysqlAdapterConfig) {
    this.description = snapshotAdapterDescription(config);
  }

  async start(): Promise<void> {
    const c = this.config.connection;
    const password = readPassword(c.passwordFile, 'MySQL');
    const ssl = loadSsl(c.ssl, 'MySQL');
    const driver = loadMysqlDriver();
    let connection: MysqlPromise.Connection;
    try {
      connection = await driver.createConnection({
        host: c.host,
        port: c.port,
        ...(c.socketPath ? { socketPath: c.socketPath } : {}),
        user: c.user,
        ...(c.database !== undefined ? { database: c.database } : {}),
        ...(password !== undefined ? { password } : {}),
        ...(ssl ? { ssl } : {}),
        connectTimeout: this.config.timeoutMs,
        multipleStatements: false
      });
    } catch (error) {
      throw new Error(`MySQL quiesce connection failed: ${errorMessage(error)}`, { cause: error });
    }
    this.connection = connection;
    try {
      const sql =
        this.config.lockMode === 'flush-read-lock'
          ? 'FLUSH TABLES WITH READ LOCK'
          : 'LOCK INSTANCE FOR BACKUP';
      await withQueryTimeout(connection.query(sql), this.config.timeoutMs, 'MySQL quiesce query');
      this.started = true;
    } catch (error) {
      await this.closeQuietly();
      throw new Error(`MySQL quiesce failed: ${errorMessage(error)}`, { cause: error });
    }
  }

  async release(): Promise<void> {
    const connection = this.connection;
    if (!connection) return;
    try {
      if (this.started) {
        const sql = this.config.lockMode === 'flush-read-lock' ? 'UNLOCK TABLES' : 'UNLOCK INSTANCE';
        await withQueryTimeout(connection.query(sql), this.config.timeoutMs, 'MySQL release query');
        this.started = false;
      }
    } catch (error) {
      throw new Error(`MySQL release failed: ${errorMessage(error)}`, { cause: error });
    } finally {
      await this.closeQuietly();
    }
  }

  private async closeQuietly(): Promise<void> {
    const connection = this.connection;
    this.connection = null;
    if (!connection) return;
    try {
      await withQueryTimeout(connection.end(), 5000, 'MySQL connection close');
    } catch {
      try {
        connection.destroy();
      } catch {
        /* already closed */
      }
    }
  }
}

type NodeSqliteDatabase = {
  exec(sql: string): void;
  close(): void;
};

type NodeSqliteModule = {
  DatabaseSync: new (path: string) => NodeSqliteDatabase;
};

function loadNodeSqlite(): NodeSqliteModule {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('node:sqlite') as NodeSqliteModule;
  } catch (error) {
    throw new Error(
      `SQLite adapter requires Node.js 22.5+ with node:sqlite (Electron 45 provides it): ${errorMessage(error)}`,
      { cause: error }
    );
  }
}

class SqliteAdapter implements SnapshotAdapterSession {
  readonly type = 'sqlite' as const;
  readonly description: string;
  private open: Array<{ path: string; db: NodeSqliteDatabase }> = [];
  private started = false;

  constructor(private readonly config: SqliteAdapterConfig) {
    this.description = snapshotAdapterDescription(config);
  }

  async start(): Promise<void> {
    const sqlite = loadNodeSqlite();
    // Deterministic lock order across databases avoids deadlocks between
    // concurrent adapter runs.
    const paths = [...this.config.databases].sort((a, b) => a.localeCompare(b));
    const opened: Array<{ path: string; db: NodeSqliteDatabase }> = [];
    try {
      for (const file of paths) {
        let stat: fs.Stats;
        try {
          stat = fs.statSync(file);
        } catch {
          throw new Error(`SQLite database not found: ${file}`);
        }
        if (!stat.isFile()) throw new Error(`SQLite database is not a regular file: ${file}`);
        let db: NodeSqliteDatabase;
        try {
          db = new sqlite.DatabaseSync(file);
        } catch (error) {
          throw new Error(`SQLite open failed for ${file}: ${errorMessage(error)}`, { cause: error });
        }
        try {
          db.exec(`PRAGMA busy_timeout = ${this.config.timeoutMs}`);
          db.exec('BEGIN IMMEDIATE');
        } catch (error) {
          try {
            db.close();
          } catch {
            /* best-effort */
          }
          throw new Error(`SQLite quiesce failed for ${file}: ${errorMessage(error)}`, { cause: error });
        }
        opened.push({ path: file, db });
      }
      this.open = opened;
      this.started = true;
    } catch (error) {
      this.rollbackAndClose(opened);
      throw error;
    }
  }

  async release(): Promise<void> {
    const open = this.open;
    this.open = [];
    const errors: string[] = [];
    if (this.started) {
      for (const { path: file, db } of open) {
        try {
          db.exec('ROLLBACK');
        } catch (error) {
          errors.push(`${file}: ${errorMessage(error)}`);
        }
        try {
          db.close();
        } catch (error) {
          errors.push(`${file}: close failed: ${errorMessage(error)}`);
        }
      }
      this.started = false;
    } else {
      this.rollbackAndClose(open);
    }
    if (errors.length > 0) throw new Error(`SQLite release failed: ${errors.join('; ')}`);
  }

  private rollbackAndClose(open: Array<{ path: string; db: NodeSqliteDatabase }>): void {
    for (const { db } of open) {
      try {
        db.exec('ROLLBACK');
      } catch {
        /* transaction may not have started */
      }
      try {
        db.close();
      } catch {
        /* best-effort */
      }
    }
  }
}

export function createSnapshotAdapterSession(config: SnapshotAdapterConfig): SnapshotAdapterSession {
  if (config.type === 'postgresql') return new PostgresAdapter(config);
  if (config.type === 'mysql') return new MysqlAdapter(config);
  return new SqliteAdapter(config);
}
