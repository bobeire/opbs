/**
 * Database footprint detection for backups without an application quiesce
 * guard (Phase C2, docs/app-aware-backup.md).
 *
 * Two bounded, read-only detectors:
 *   1. Common filesystem locations on mounted/snapshotted source volumes
 *      (Windows standard install/data dirs, Linux /var/lib DB dirs).
 *   2. Opt-in deeper scan of the final image's NTFS MFT (`databaseScan:
 *      "image"`), which catches custom locations at the cost of walking the
 *      image's file records.
 *
 * Hits are reported as warnings on the backup result and persisted in
 * analytics/check-in metadata. They never fail a backup or change status;
 * they point to snapshotHooks/snapshotAdapter and native DB backups.
 */
import * as fs from 'fs';
import * as path from 'path';
import { CIPHER_NONE, resolveImageChain } from '../imaging/image-format';
import { ChainPartitionReader, readChainInfos } from '../imaging/image-browse';
import {
  buildTree,
  parseBootSector,
  readFileRecords,
  type NtfsFile
} from '../imaging/fs/ntfs';

export type DatabaseFootprintKind = 'postgresql' | 'mysql' | 'sqlite';
export const DATABASE_FOOTPRINT_KINDS: readonly DatabaseFootprintKind[] = [
  'postgresql',
  'mysql',
  'sqlite'
];

export type DatabaseScanMode = 'off' | 'common' | 'image';
export const DATABASE_SCAN_MODES: readonly DatabaseScanMode[] = ['off', 'common', 'image'];

export interface DatabaseFootprint {
  kind: DatabaseFootprintKind;
  /** Relative path inside the source volume (forward-slash separated). */
  evidence: string;
}

export interface DatabaseFootprintHit extends DatabaseFootprint {
  /** Partition label / drive / mount that contained the marker. */
  source: string;
}

export interface ImageDatabaseFootprint extends DatabaseFootprint {
  partitionIndex: number;
}

export const MAX_DATABASE_FOOTPRINTS = 32;
const MAX_EVIDENCE_CHARS = 1024;
const MAX_SOURCE_CHARS = 256;
const DEFAULT_MAX_DIRS = 1200;
const DEFAULT_MAX_ENTRIES = 12_000;
const DEFAULT_MAX_DEPTH = 6;

/** Common relative probe directories (bounded search, no full-volume walk). */
export const WINDOWS_DATABASE_PROBE_DIRS: readonly string[] = [
  'PostgreSQL',
  'Program Files/PostgreSQL',
  'Program Files (x86)/PostgreSQL',
  'ProgramData/PostgreSQL',
  'MySQL',
  'Program Files/MySQL',
  'Program Files (x86)/MySQL',
  'ProgramData/MySQL',
  'MariaDB',
  'Program Files/MariaDB',
  'Program Files (x86)/MariaDB',
  'ProgramData/MariaDB',
  'xampp/mysql',
  'wamp/bin/mysql',
  'wamp64/bin/mysql',
  'data',
  'databases',
  'Users'
];

export const LINUX_DATABASE_PROBE_DIRS: readonly string[] = [
  'var/lib/postgresql',
  'etc/postgresql',
  'var/lib/mysql',
  'var/lib/mariadb',
  'var/lib/sqlite3',
  'opt',
  'srv',
  'data',
  'databases',
  'home'
];

const SKIP_DIR_NAMES = new Set([
  'node_modules',
  '.git',
  'winsxs',
  'windowsapps',
  '$recycle.bin',
  'system volume information'
]);

/**
 * `LINUX_DATABASE_PROBE_DIRS` are absolute paths on a running system. When a
 * selected partition is a separate mount (e.g. `/home`, `/var`, `/opt`), the
 * probes must be relative to that partition's mountpoint rather than prefixed
 * with the full path again. Mounts that do not match a known prefix (for
 * example a system root mounted at `/mnt/root`) get the full list relative to
 * the mount, which probes `/mnt/root/var/lib/postgresql`, `/mnt/root/home`, ...
 */
export function linuxProbeDirsForMount(mountPoint: string): string[] {
  const mount = normalizeRelDir(mountPoint);
  if (!mount) return [...LINUX_DATABASE_PROBE_DIRS];
  const mapped: string[] = [];
  for (const probe of LINUX_DATABASE_PROBE_DIRS) {
    const clean = normalizeRelDir(probe);
    if (clean === mount) mapped.push('');
    else if (clean.startsWith(`${mount}/`)) mapped.push(clean.slice(mount.length + 1));
  }
  return mapped.length > 0 ? mapped : [...LINUX_DATABASE_PROBE_DIRS];
}

export function isDatabaseScanMode(value: unknown): value is DatabaseScanMode {
  return typeof value === 'string' && (DATABASE_SCAN_MODES as readonly string[]).includes(value);
}

export function commonDatabaseProbeDirs(platform: NodeJS.Platform = process.platform): string[] {
  return [...(platform === 'win32' ? WINDOWS_DATABASE_PROBE_DIRS : LINUX_DATABASE_PROBE_DIRS)];
}

/** `ibdata*`, `ib_logfile*` and MySQL 8's `mysql.ibd` data-dictionary tablespace. */
function isMysqlDataFileName(lower: string): boolean {
  return /^ibdata\d*$/.test(lower) || /^ib_logfile\d*$/.test(lower) || lower === 'mysql.ibd';
}

function isSqliteDatabaseFileName(lower: string): boolean {
  return lower.endsWith('.sqlite') || lower.endsWith('.sqlite3');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isSingleLine(value: string): boolean {
  return !value.includes('\0') && !value.includes('\r') && !value.includes('\n');
}

/** Validate the structured footprint list carried by check-ins/analytics. */
export function validateDatabaseFootprintHits(
  value: unknown,
  label = 'databaseFootprints'
): string | null {
  if (!Array.isArray(value)) return `${label} must be an array`;
  if (value.length > MAX_DATABASE_FOOTPRINTS) {
    return `${label} must have at most ${MAX_DATABASE_FOOTPRINTS} entries`;
  }
  for (const [index, entry] of value.entries()) {
    if (!isRecord(entry)) return `${label}[${index}] must be an object`;
    if (
      typeof entry.kind !== 'string' ||
      !(DATABASE_FOOTPRINT_KINDS as readonly string[]).includes(entry.kind)
    ) {
      return `${label}[${index}].kind must be one of ${DATABASE_FOOTPRINT_KINDS.join('|')}`;
    }
    if (
      typeof entry.evidence !== 'string' ||
      entry.evidence.trim().length === 0 ||
      entry.evidence.length > MAX_EVIDENCE_CHARS ||
      !isSingleLine(entry.evidence)
    ) {
      return `${label}[${index}].evidence must be a non-empty single-line string (max ${MAX_EVIDENCE_CHARS} chars)`;
    }
    if (
      typeof entry.source !== 'string' ||
      entry.source.trim().length === 0 ||
      entry.source.length > MAX_SOURCE_CHARS ||
      !isSingleLine(entry.source)
    ) {
      return `${label}[${index}].source must be a non-empty single-line string (max ${MAX_SOURCE_CHARS} chars)`;
    }
  }
  return null;
}

function normalizeRelDir(value: string): string {
  return value
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '')
    .replace(/\/+/g, '/');
}

function joinRoot(root: string, rel: string): string {
  const cleanRel = normalizeRelDir(rel);
  if (process.platform === 'win32') {
    const base = root.replace(/[\\/]+$/, '');
    if (!cleanRel) return `${base}\\`;
    return `${base}\\${cleanRel.replace(/\//g, '\\')}`;
  }
  return cleanRel ? path.posix.join(root, cleanRel) : root;
}

function relativeChild(base: string, name: string): string {
  return base ? `${base}/${name}` : name;
}

function isSqliteHeader(filePath: string): boolean {
  let fd: number | undefined;
  try {
    fd = fs.openSync(filePath, 'r');
    const header = Buffer.alloc(16);
    const read = fs.readSync(fd, header, 0, 16, 0);
    return read === 16 && header.toString('latin1') === 'SQLite format 3\0';
  } catch {
    return false;
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {
        /* ignore */
      }
    }
  }
}

export interface DirectoryDatabaseScanOptions {
  /** Relative probe directories; defaults to commonDatabaseProbeDirs(). */
  probeDirs?: readonly string[];
  maxDirs?: number;
  maxEntries?: number;
  maxDepth?: number;
  maxFootprints?: number;
}

export interface DirectoryDatabaseScanResult {
  footprints: DatabaseFootprint[];
  dirsScanned: number;
  entriesScanned: number;
  /** Budget or footprint cap hit; results are partial. */
  truncated: boolean;
}

/**
 * Bounded BFS of the given probe directories below `root`. Detects:
 *   - PostgreSQL: `PG_VERSION` or a `pg_wal` directory (either is unique to a
 *     PostgreSQL data directory)
 *   - MySQL/MariaDB: `ibdata*`, `ib_logfile*` or `mysql.ibd`
 *   - SQLite: `*.sqlite`/`*.sqlite3`, `*.db` with the SQLite header magic, or
 *     a `*-wal` sidecar (either next to its main `.sqlite` file or naming a
 *     base file that carries the SQLite header)
 */
export function scanDirectoryForDatabases(
  root: string,
  options: DirectoryDatabaseScanOptions = {}
): DirectoryDatabaseScanResult {
  const probeDirs = options.probeDirs ?? commonDatabaseProbeDirs();
  const maxDirs = options.maxDirs ?? DEFAULT_MAX_DIRS;
  const maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES;
  const maxDepth = options.maxDepth ?? DEFAULT_MAX_DEPTH;
  const maxFootprints = options.maxFootprints ?? MAX_DATABASE_FOOTPRINTS;
  const footprints: DatabaseFootprint[] = [];
  let dirsScanned = 0;
  let entriesScanned = 0;
  let truncated = false;

  try {
    if (!fs.statSync(root).isDirectory()) {
      return { footprints, dirsScanned, entriesScanned, truncated };
    }
  } catch {
    return { footprints, dirsScanned, entriesScanned, truncated };
  }

  const queue: Array<{ rel: string; depth: number }> = [];
  const queued = new Set<string>();
  for (const probe of probeDirs) {
    const rel = normalizeRelDir(probe);
    if (queued.has(rel)) continue;
    queued.add(rel);
    queue.push({ rel, depth: 0 });
  }

  const seenFootprints = new Set<string>();
  const add = (kind: DatabaseFootprintKind, evidence: string): void => {
    const key = `${kind}\0${evidence}`;
    if (seenFootprints.has(key)) return;
    if (footprints.length >= maxFootprints) {
      truncated = true;
      return;
    }
    seenFootprints.add(key);
    footprints.push({ kind, evidence });
  };

  let head = 0;
  while (head < queue.length && !truncated) {
    const { rel, depth } = queue[head++];
    if (dirsScanned >= maxDirs) {
      truncated = true;
      break;
    }
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(joinRoot(root, rel), { withFileTypes: true });
    } catch {
      continue;
    }
    dirsScanned++;
    entries.sort((a, b) => a.name.localeCompare(b.name));
    if (entriesScanned + entries.length > maxEntries) {
      entries = entries.slice(0, Math.max(0, maxEntries - entriesScanned));
      truncated = true;
    }
    entriesScanned += entries.length;

    const files = entries.filter((entry) => entry.isFile());

    // PostgreSQL: PG_VERSION is the canonical data-directory marker; pg_wal
    // alone (e.g. a partial copy that lost PG_VERSION) is still specific.
    const pgVersion = files.find((entry) => entry.name.toLowerCase() === 'pg_version');
    const pgWal = entries.find(
      (entry) => entry.isDirectory() && entry.name.toLowerCase() === 'pg_wal'
    );
    if (pgVersion) {
      add('postgresql', relativeChild(rel, pgVersion.name));
    } else if (pgWal) {
      add('postgresql', relativeChild(rel, pgWal.name));
    }
    if (truncated) break;

    // MySQL/MariaDB InnoDB data directory.
    const mysqlMarker = files.find((entry) => isMysqlDataFileName(entry.name.toLowerCase()));
    if (mysqlMarker) {
      add('mysql', relativeChild(rel, mysqlMarker.name));
    }
    if (truncated) break;

    // SQLite database files (common extensions, or .db with real magic).
    const reportedSqlite = new Set<string>();
    for (const entry of files) {
      if (truncated) break;
      const lower = entry.name.toLowerCase();
      const evidence = relativeChild(rel, entry.name);
      if (isSqliteDatabaseFileName(lower)) {
        add('sqlite', evidence);
        reportedSqlite.add(lower);
      } else if (lower.endsWith('.db') && isSqliteHeader(joinRoot(root, evidence))) {
        add('sqlite', evidence);
        reportedSqlite.add(lower);
      }
    }
    // SQLite WAL sidecars: report only when the main database was not already
    // reported (no double counting), or when the main file is absent.
    for (const entry of files) {
      if (truncated) break;
      const lower = entry.name.toLowerCase();
      if (!lower.endsWith('-wal')) continue;
      const baseName = entry.name.slice(0, -4);
      const baseLower = baseName.toLowerCase();
      if (!baseName || reportedSqlite.has(baseLower)) continue;
      if (isSqliteDatabaseFileName(baseLower)) {
        add('sqlite', relativeChild(rel, entry.name));
      } else if (isSqliteHeader(joinRoot(root, relativeChild(rel, baseName)))) {
        add('sqlite', relativeChild(rel, entry.name));
      }
    }
    if (truncated) break;

    if (depth < maxDepth) {
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const lower = entry.name.toLowerCase();
        if (SKIP_DIR_NAMES.has(lower)) continue;
        const childRel = relativeChild(rel, entry.name);
        if (queued.has(childRel)) continue;
        queued.add(childRel);
        queue.push({ rel: childRel, depth: depth + 1 });
      }
    }
  }

  return { footprints, dirsScanned, entriesScanned, truncated };
}

export interface ImageDatabaseScanOptions {
  /** Derived key of the newest image when it is encrypted (current job). */
  encryptionKey?: Buffer;
  maxFootprints?: number;
}

export interface ImageDatabaseScanResult {
  footprints: ImageDatabaseFootprint[];
  scannedPartitions: number;
  truncated: boolean;
  /** Set when the optional scan was skipped or could not cover the chain. */
  note?: string;
}

/**
 * Opt-in deep scan: walk the NTFS MFT of every partition in the final image
 * chain. Works on encrypted full images when the current job key is supplied;
 * encrypted incremental chains are skipped with a note (base keys unknown).
 * Non-NTFS partitions are skipped silently.
 */
export function scanImageForDatabases(
  imagePath: string,
  options: ImageDatabaseScanOptions = {}
): ImageDatabaseScanResult {
  const maxFootprints = options.maxFootprints ?? MAX_DATABASE_FOOTPRINTS;
  let chain: string[];
  try {
    chain = resolveImageChain(imagePath);
  } catch (error) {
    return {
      footprints: [],
      scannedPartitions: 0,
      truncated: false,
      note: `cannot resolve image chain: ${error instanceof Error ? error.message : String(error)}`
    };
  }
  const sources = readChainInfos(chain);
  let missingKey = false;
  const keys: Array<Buffer | undefined> = sources.map((source, index) => {
    if (source.info.header.cipherId === CIPHER_NONE) return undefined;
    if (
      index === sources.length - 1 &&
      options.encryptionKey &&
      options.encryptionKey.length === 32
    ) {
      return options.encryptionKey;
    }
    missingKey = true;
    return undefined;
  });
  if (missingKey) {
    return {
      footprints: [],
      scannedPartitions: 0,
      truncated: false,
      note: 'encrypted image chain: base-image keys are unavailable to the post-capture scan'
    };
  }

  const footprints: ImageDatabaseFootprint[] = [];
  let scannedPartitions = 0;
  let truncated = false;
  const partitions = sources[0].info.partitions;
  for (const partition of partitions) {
    if (footprints.length >= maxFootprints) {
      truncated = true;
      break;
    }
    try {
      const reader = new ChainPartitionReader(sources, partition, keys);
      const layout = parseBootSector(reader);
      const records = readFileRecords(reader, layout);
      const found = detectNtfsDatabaseFootprints(records, maxFootprints - footprints.length);
      scannedPartitions++;
      for (const entry of found) {
        footprints.push({ ...entry, partitionIndex: partition.partitionIndex });
      }
      if (footprints.length >= maxFootprints) truncated = true;
    } catch {
      // Non-NTFS (ext4/xfs/...), encrypted filesystem, or unreadable image.
    }
  }
  return { footprints, scannedPartitions, truncated };
}

/** Public for tests: detect markers in parsed NTFS file records using the root tree. */
export function detectNtfsDatabaseFootprints(
  records: NtfsFile[],
  limit = MAX_DATABASE_FOOTPRINTS
): DatabaseFootprint[] {
  const result: DatabaseFootprint[] = [];
  const add = (kind: DatabaseFootprintKind, evidence: string): boolean => {
    if (result.length >= limit) return false;
    result.push({ kind, evidence });
    return true;
  };
  const children = buildTree(records);
  const dirPaths = new Map<number, string>([[5, '']]);
  const visited = new Set<number>([5]);
  const queue: number[] = [5];
  let head = 0;
  while (head < queue.length && result.length < limit) {
    const parent = queue[head++];
    const basePath = dirPaths.get(parent) ?? '';
    const kids = children.get(parent) ?? [];

    // PostgreSQL: PG_VERSION file or a pg_wal directory.
    const pgVersion = kids.find(
      (child) => !child.isDirectory && child.name.toLowerCase() === 'pg_version'
    );
    const pgWal = kids.find(
      (child) => child.isDirectory && child.name.toLowerCase() === 'pg_wal'
    );
    if (pgVersion) {
      add('postgresql', relativeChild(basePath, pgVersion.name));
    } else if (pgWal) {
      add('postgresql', relativeChild(basePath, pgWal.name));
    }

    const mysql = kids.find(
      (child) => !child.isDirectory && isMysqlDataFileName(child.name.toLowerCase())
    );
    if (mysql) {
      add('mysql', relativeChild(basePath, mysql.name));
    }

    const reportedSqlite = new Set<string>();
    for (const child of kids) {
      if (result.length >= limit) break;
      if (child.isDirectory) continue;
      const lower = child.name.toLowerCase();
      if (isSqliteDatabaseFileName(lower)) {
        add('sqlite', relativeChild(basePath, child.name));
        reportedSqlite.add(lower);
      }
    }
    for (const child of kids) {
      if (result.length >= limit) break;
      if (child.isDirectory) continue;
      const lower = child.name.toLowerCase();
      if (!lower.endsWith('-wal')) continue;
      const baseLower = lower.slice(0, -4);
      if (!baseLower || reportedSqlite.has(baseLower)) continue;
      if (isSqliteDatabaseFileName(baseLower) || baseLower.endsWith('.db')) {
        add('sqlite', relativeChild(basePath, child.name));
      }
    }

    for (const child of kids) {
      if (!child.isDirectory || visited.has(child.recordNumber)) continue;
      if (SKIP_DIR_NAMES.has(child.name.toLowerCase())) continue;
      visited.add(child.recordNumber);
      dirPaths.set(child.recordNumber, relativeChild(basePath, child.name));
      queue.push(child.recordNumber);
    }
  }
  return result;
}

/** One warning per source+kind with up to three example evidence paths. */
export function databaseFootprintWarnings(
  footprints: readonly DatabaseFootprintHit[]
): string[] {
  const groups = new Map<
    string,
    { kind: DatabaseFootprintKind; source: string; evidence: string[] }
  >();
  for (const footprint of footprints) {
    const key = `${footprint.source}\0${footprint.kind}`;
    let group = groups.get(key);
    if (!group) {
      group = { kind: footprint.kind, source: footprint.source, evidence: [] };
      groups.set(key, group);
    }
    if (!group.evidence.includes(footprint.evidence)) group.evidence.push(footprint.evidence);
  }
  const labels: Record<DatabaseFootprintKind, string> = {
    postgresql: 'PostgreSQL',
    mysql: 'MySQL/MariaDB',
    sqlite: 'SQLite'
  };
  return [...groups.values()].map((group) => {
    const shown = group.evidence.slice(0, 3).join(', ');
    const more =
      group.evidence.length > 3 ? `, +${group.evidence.length - 3} more` : '';
    return (
      `Detected ${labels[group.kind]} files (${shown}${more}) on ${group.source} during a backup ` +
      `with no snapshotHooks or snapshotAdapter engaged. This image is only crash-consistent for ` +
      `that database and may need crash recovery - it is not unusable. For an application-aware ` +
      `capture configure local snapshotHooks/snapshotAdapter (or use the database's native backup ` +
      `for point-in-time consistency).`
    );
  });
}
