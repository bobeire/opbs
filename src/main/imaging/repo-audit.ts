import {
  hasRepositoryKey,
  openRepository,
  repoOverview,
  resolveRepoKey,
  verifySignatures,
  type RepoKeyOptions
} from './repository';
import { readRepositoryAnchor, type AnchorTransportOptions } from './repo-anchor';

/**
 * Read-only audit of an OPBS repository, meant to be exportable evidence:
 * header identity, journal chain and signature state, per-image lock state and
 * file presence, orphans, and (optionally) the off-box anchor.
 *
 * It never writes to the repository. Signature verification is reported as
 * "not checked" when no key is available instead of pretending it passed.
 */

export interface RepoAuditImage {
  name: string;
  created: string;
  lockUntil: string | null;
  state: 'locked' | 'expired' | 'unlocked';
  bytes: number;
  base?: string;
  filesPresent: boolean;
}

export interface RepoAuditReport {
  generatedAt: string;
  repository: {
    dir: string;
    id: string;
    schema: number;
    createdAt: string;
    algorithm: string;
    defaultLockDays: number;
    key: 'keyfile' | 'passphrase' | 'unavailable';
    remoteUri?: string;
  };
  journal: {
    records: number;
    chainOk: boolean;
    keyAvailable: boolean;
    signaturesOk: boolean | null;
    signatureError?: string;
  };
  images: {
    total: number;
    locked: number;
    expired: number;
    unlocked: number;
    missingFiles: number;
    bytes: number;
    entries: RepoAuditImage[];
  };
  orphanFiles: number;
  anchor: { target: string; anchoredAt: string } | null;
  verdict: 'ok' | 'attention' | 'failed';
  problems: string[];
}

export async function buildRepoAudit(
  dir: string,
  opts: RepoKeyOptions & AnchorTransportOptions & { anchorTarget?: string } = {}
): Promise<RepoAuditReport> {
  const overview = repoOverview(dir, opts);
  const header = overview.header;
  const problems: string[] = [];

  let signaturesOk: boolean | null = null;
  let signatureError: string | undefined;
  if (overview.keyAvailable) {
    try {
      const { records } = openRepository(dir);
      const key = resolveRepoKey(header, opts);
      signatureError = verifySignatures(records, key) ?? undefined;
      signaturesOk = signatureError === undefined;
    } catch (error) {
      signaturesOk = false;
      signatureError = error instanceof Error ? error.message : String(error);
    }
  }

  const entries: RepoAuditImage[] = overview.states.map((state) => ({
    name: state.name,
    created: state.created,
    lockUntil: state.lockUntil,
    state: state.unlocked ? 'unlocked' : state.expired ? 'expired' : 'locked',
    bytes: state.bytes,
    ...(state.base ? { base: state.base } : {}),
    filesPresent: state.filesPresent
  }));

  let anchor: RepoAuditReport['anchor'] = null;
  if (opts.anchorTarget) {
    try {
      const found = await readRepositoryAnchor(opts.anchorTarget, header.id, opts);
      anchor = { target: opts.anchorTarget, anchoredAt: found.anchoredAt };
    } catch (error) {
      problems.push(
        `anchor could not be read from ${opts.anchorTarget}: ${error instanceof Error ? error.message : error}`
      );
    }
  }

  const missing = entries.filter((entry) => !entry.filesPresent).length;
  if (!overview.chainOk) problems.push('journal chain is broken');
  if (signaturesOk === false) {
    problems.push(`journal signatures failed: ${signatureError ?? 'unknown error'}`);
  }
  if (missing > 0) problems.push(`${missing} image(s) are recorded but missing on disk`);
  if (overview.orphanCount > 0) {
    problems.push(`${overview.orphanCount} image file(s) on disk are not in the journal`);
  }
  if (entries.some((entry) => entry.state === 'unlocked')) {
    problems.push('image(s) were unlocked and still have to be pruned');
  }
  if (!overview.keyAvailable) {
    problems.push('repository key is not available, signatures not checked');
  }

  const failed = !overview.chainOk || signaturesOk === false || missing > 0;
  const verdict: RepoAuditReport['verdict'] = failed
    ? 'failed'
    : problems.length > 0
      ? 'attention'
      : 'ok';

  return {
    generatedAt: new Date().toISOString(),
    repository: {
      dir,
      id: header.id,
      schema: header.schema,
      createdAt: header.createdAt,
      algorithm: header.algo,
      defaultLockDays: header.defaultLockDays,
      key: hasRepositoryKey(header, opts) ? (header.kdf ? 'passphrase' : 'keyfile') : 'unavailable',
      ...(header.remote ? { remoteUri: header.remote.uri } : {})
    },
    journal: {
      records: overview.recordCount,
      chainOk: overview.chainOk,
      keyAvailable: overview.keyAvailable,
      signaturesOk,
      ...(signatureError ? { signatureError } : {})
    },
    images: {
      total: entries.length,
      locked: entries.filter((entry) => entry.state === 'locked').length,
      expired: entries.filter((entry) => entry.state === 'expired').length,
      unlocked: entries.filter((entry) => entry.state === 'unlocked').length,
      missingFiles: missing,
      bytes: entries.reduce((sum, entry) => sum + entry.bytes, 0),
      entries
    },
    orphanFiles: overview.orphanCount,
    anchor,
    verdict,
    problems
  };
}

/** Human-readable form of the report (the CLI and the GUI export use it). */
export function renderRepoAudit(report: RepoAuditReport): string {
  const lines: string[] = [];
  lines.push('OPBS repository audit');
  lines.push(`Generated: ${report.generatedAt}`);
  lines.push('');
  lines.push(`Repository: ${report.repository.dir}`);
  lines.push(`  id: ${report.repository.id}`);
  lines.push(`  created: ${report.repository.createdAt}`);
  lines.push(`  schema: ${report.repository.schema}  algorithm: ${report.repository.algorithm}`);
  lines.push(`  default lock: ${report.repository.defaultLockDays} day(s)`);
  lines.push(`  key: ${report.repository.key}`);
  if (report.repository.remoteUri) lines.push(`  remote: ${report.repository.remoteUri}`);
  lines.push('');
  lines.push(
    `Journal: ${report.journal.records} record(s), chain ${report.journal.chainOk ? 'OK' : 'BROKEN'}, ` +
      `signatures ${
        report.journal.signaturesOk === null
          ? 'not checked (no key)'
          : report.journal.signaturesOk
            ? 'OK'
            : `FAILED (${report.journal.signatureError ?? 'unknown'})`
      }`
  );
  lines.push(
    `Images: ${report.images.total} (${report.images.locked} locked, ${report.images.expired} expired, ` +
      `${report.images.unlocked} unlocked, ${report.images.missingFiles} missing on disk), ` +
      `${report.images.bytes} byte(s) recorded`
  );
  for (const entry of report.images.entries) {
    lines.push(
      `  - ${entry.name}  ${entry.state.padEnd(8)}  lock until ${entry.lockUntil ?? '-'}  ` +
        `${entry.filesPresent ? `present, ${entry.bytes} byte(s)` : 'MISSING ON DISK'}` +
        `${entry.base ? `  base ${entry.base}` : ''}`
    );
  }
  lines.push(`Orphan image files: ${report.orphanFiles}`);
  lines.push(
    `Anchor: ${report.anchor ? `${report.anchor.target} (anchored ${report.anchor.anchoredAt})` : 'not checked'}`
  );
  lines.push('');
  lines.push(`Verdict: ${report.verdict.toUpperCase()}`);
  if (report.problems.length > 0) {
    for (const problem of report.problems) lines.push(`  ! ${problem}`);
  }
  return lines.join('\n');
}
