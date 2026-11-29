import * as fs from 'fs';
import * as path from 'path';
import {
  isRepository,
  loadHeader,
  loadJournal,
  repoImageStates,
  verifyRepository,
  REPO_HEADER_NAME,
  REPO_IMAGES_DIR,
  REPO_JOURNAL_NAME,
  type RepoKeyOptions,
  type VerifyProblem
} from '../imaging/repository';
import { verifyWithAnchor } from '../imaging/repo-anchor';
import { isS3RepoTarget } from '../imaging/repo-s3';
import type { S3Config } from './s3';
import type { SftpConfig } from './sftp';

/**
 * Read-only image protection audits.
 *
 * The sentinel deliberately does no content hashing: it replays the signed
 * journal, checks file presence/sizes against it, optionally compares the
 * journal with the off-box anchor, and compares file metadata with a baseline
 * kept outside the repository. Full SHA-256 verification is a separate,
 * scheduled job. Nothing here prunes, unlocks, repairs or deletes anything.
 */

export type ImageGuardProblemKind = VerifyProblem['kind'] | 'metadata' | 'error';

export interface ImageGuardProblem {
  kind: ImageGuardProblemKind;
  detail: string;
}

export interface ImageGuardReport {
  ok: boolean;
  problems: ImageGuardProblem[];
  journalSeq: number;
  filesChecked: number;
  checkedAt: string;
  /** True when a fresh baseline was written (first run or new journal seq). */
  baselineUpdated: boolean;
}

export interface SentinelOptions extends RepoKeyOptions {
  /** Off-box anchor target; checked with `--fast` semantics (no hashing). */
  anchorTarget?: string;
  /** Where the metadata baseline lives — must be outside the repository. */
  baselineDir: string;
  s3Profile?: Partial<S3Config>;
  sftpProfile?: Partial<SftpConfig>;
}

interface FileMeta {
  size: number;
  mtimeMs: number;
  /** Best-effort Windows write-protection signal; never authoritative. */
  writable: boolean;
}

interface SentinelBaseline {
  schema: 1;
  repoId: string;
  journalSeq: number;
  files: Record<string, FileMeta>;
}

/** Convert a minutes value into a node-cron expression with sane bounds. */
export function sentinelCron(minutes: number): string {
  const value = Number.isFinite(minutes) ? Math.max(5, Math.min(1440, Math.floor(minutes))) : 60;
  if (value < 60) return `*/${value} * * * *`;
  return `0 */${Math.max(1, Math.min(23, Math.round(value / 60)))} * * *`;
}

function baselineFile(baselineDir: string, repoId: string): string {
  const safe = repoId.replace(/[^a-zA-Z0-9_-]/g, '_');
  return path.join(baselineDir, `image-guard-${safe}.json`);
}

function readMeta(file: string): FileMeta | undefined {
  try {
    const stat = fs.statSync(file);
    let writable = true;
    try {
      fs.accessSync(file, fs.constants.W_OK);
    } catch {
      writable = false;
    }
    return { size: stat.size, mtimeMs: stat.mtimeMs, writable };
  } catch {
    return undefined;
  }
}

function expectedFiles(repoDir: string, records: ReturnType<typeof loadJournal>): string[] {
  const files = [path.join(repoDir, REPO_HEADER_NAME), path.join(repoDir, REPO_JOURNAL_NAME)];
  const creates = new Map<string, ReturnType<typeof loadJournal>[number]>();
  for (const record of records) {
    if (record.type === 'create') creates.set(record.image, record);
  }
  for (const state of repoImageStates(records)) {
    if (!state.active) continue;
    for (const volume of creates.get(state.name)?.volumes ?? []) {
      files.push(path.join(repoDir, REPO_IMAGES_DIR, volume.name));
    }
  }
  return files;
}

function saveBaseline(file: string, baseline: SentinelBaseline): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(baseline, null, 2), 'utf-8');
  fs.renameSync(tmp, file);
}

function errorReport(detail: string, checkedAt = new Date().toISOString()): ImageGuardReport {
  return {
    ok: false,
    problems: [{ kind: 'error', detail }],
    journalSeq: 0,
    filesChecked: 0,
    checkedAt,
    baselineUpdated: false
  };
}

/** Cheap, read-only audit. Never modifies the repository. */
export async function runImageGuardSentinel(
  repoDir: string,
  opts: SentinelOptions
): Promise<ImageGuardReport> {
  const checkedAt = new Date().toISOString();
  if (!isRepository(repoDir)) {
    return errorReport(`Not an OPBS repository: ${repoDir}`, checkedAt);
  }

  try {
    const header = loadHeader(repoDir);
    const records = loadJournal(repoDir);
    const journalSeq = records.length > 0 ? records[records.length - 1].seq : 0;
    const keyOpts: RepoKeyOptions = {
      ...(opts.passphrase ? { passphrase: opts.passphrase } : {}),
      ...(opts.keyfile ? { keyfile: opts.keyfile } : {})
    };
    const verifyOpts = {
      fast: true,
      ...keyOpts,
      ...(opts.s3Profile ? { s3Profile: opts.s3Profile } : {}),
      ...(isS3RepoTarget(repoDir) ? { remoteOnly: true } : {})
    };
    const base = opts.anchorTarget
      ? await verifyWithAnchor(repoDir, {
          ...verifyOpts,
          anchorTarget: opts.anchorTarget,
          ...(opts.s3Profile ? { s3Profile: opts.s3Profile } : {}),
          ...(opts.sftpProfile ? { sftpProfile: opts.sftpProfile } : {})
        })
      : await verifyRepository(repoDir, verifyOpts);
    const problems: ImageGuardProblem[] = base.problems.map((problem) => ({
      kind: problem.kind,
      detail: problem.detail
    }));

    // Metadata baseline lives outside the repository. A new journal seq means
    // OPBS itself changed the file set, so refresh rather than cry wolf.
    const current: Record<string, FileMeta> = {};
    for (const file of expectedFiles(repoDir, records)) {
      const meta = readMeta(file);
      if (meta) current[path.relative(repoDir, file).replace(/\\/g, '/')] = meta;
    }

    const file = baselineFile(opts.baselineDir, header.id);
    let baseline: SentinelBaseline | undefined;
    try {
      if (fs.existsSync(file)) baseline = JSON.parse(fs.readFileSync(file, 'utf-8')) as SentinelBaseline;
    } catch {
      // A damaged baseline is replaced below; it is never evidence of tampering.
    }
    const baselineUpdated =
      !baseline || baseline.schema !== 1 || baseline.repoId !== header.id || baseline.journalSeq !== journalSeq;
    if (baselineUpdated) {
      saveBaseline(file, { schema: 1, repoId: header.id, journalSeq, files: current });
    } else {
      for (const [name, meta] of Object.entries(current)) {
        const previous = baseline!.files[name];
        if (!previous) {
          problems.push({ kind: 'metadata', detail: `New protected file since last audit: ${name}` });
          continue;
        }
        if (previous.mtimeMs !== meta.mtimeMs) {
          problems.push({ kind: 'metadata', detail: `${name}: modification time changed since last audit` });
        }
        if (!previous.writable && meta.writable) {
          problems.push({ kind: 'metadata', detail: `${name}: write protection was removed` });
        }
      }
    }

    return {
      ok: problems.length === 0,
      problems,
      journalSeq,
      filesChecked: Object.keys(current).length,
      checkedAt,
      baselineUpdated
    };
  } catch (error) {
    return errorReport(
      `Image protection check failed: ${error instanceof Error ? error.message : String(error)}`,
      checkedAt
    );
  }
}
