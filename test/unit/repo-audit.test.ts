import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { initRepository } from '../../src/main/imaging/repository';
import { buildRepoAudit, renderRepoAudit } from '../../src/main/imaging/repo-audit';

describe('repository audit', () => {
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-audit-'));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('reports a fresh repository as OK', async () => {
    await initRepository(dir, { passphrase: 'audit passphrase', lockDays: 7 });
    const report = await buildRepoAudit(dir, { passphrase: 'audit passphrase' });

    expect(report.verdict).toBe('ok');
    expect(report.repository.key).toBe('passphrase');
    expect(report.journal.records).toBe(0);
    expect(report.journal.chainOk).toBe(true);
    expect(report.journal.signaturesOk).toBe(true);
    expect(report.images.total).toBe(0);
    expect(report.anchor).toBeNull();
    expect(renderRepoAudit(report)).toContain('Verdict: OK');
  });

  it('flags image files that are not in the journal', async () => {
    await initRepository(dir, { passphrase: 'audit passphrase' });
    fs.mkdirSync(path.join(dir, 'images'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'images', 'stray.opbs'), 'not really an image');

    const report = await buildRepoAudit(dir, { passphrase: 'audit passphrase' });

    expect(report.orphanFiles).toBe(1);
    expect(report.verdict).toBe('attention');
    expect(report.problems.join(' ')).toMatch(/not in the journal/);
    expect(renderRepoAudit(report)).toContain('Verdict: ATTENTION');
  });

  it('says signatures were not checked when no key is available', async () => {
    await initRepository(dir, { passphrase: 'audit passphrase' });

    const report = await buildRepoAudit(dir);

    expect(report.journal.signaturesOk).toBeNull();
    expect(report.problems.join(' ')).toMatch(/key is not available/);
  });

  it('fails when the journal chain is broken', async () => {
    await initRepository(dir, { passphrase: 'audit passphrase' });
    const journal = path.join(dir, 'opbs-repo.journal');
    fs.appendFileSync(journal, JSON.stringify({ seq: 1, type: 'create', image: 'x' }) + '\n');

    const report = await buildRepoAudit(dir, { passphrase: 'audit passphrase' });

    expect(report.journal.chainOk).toBe(false);
    expect(report.verdict).toBe('failed');
    expect(report.problems.join(' ')).toMatch(/chain is broken/);
  });

  it('reports a problem when an anchor target cannot be read', async () => {
    await initRepository(dir, { passphrase: 'audit passphrase' });
    const anchorDir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-audit-anchor-'));
    try {
      const report = await buildRepoAudit(dir, {
        passphrase: 'audit passphrase',
        anchorTarget: anchorDir
      });
      expect(report.anchor).toBeNull();
      expect(report.problems.join(' ')).toMatch(/anchor could not be read/);
    } finally {
      fs.rmSync(anchorDir, { recursive: true, force: true });
    }
  });
});
