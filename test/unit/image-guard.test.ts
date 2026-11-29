import { describe, it, expect, afterAll, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { initRepository, loadHeader, resolveRepoKey, recordImageCreate } from '../../src/main/imaging/repository';
import { runImageGuardSentinel, sentinelCron } from '../../src/main/utils/image-guard';
import { unprotectFiles } from '../../src/main/utils/file-protect';
import { cmdRepo } from '../../src/main/cli/repo';
import type { CommandContext } from '../../src/main/cli/index';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const tempDirs: string[] = [];

function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-image-guard-test-'));
  tempDirs.push(dir);
  return dir;
}

afterAll(async () => {
  const dirs = tempDirs.splice(0);
  const files: string[] = [];
  for (const dir of dirs) {
    const walk = (d: string): string[] => {
      const out: string[] = [];
      for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
        const full = path.join(d, entry.name);
        if (entry.isDirectory()) out.push(...walk(full));
        else out.push(full);
      }
      return out;
    };
    if (fs.existsSync(dir)) files.push(...walk(dir));
  }
  // recordImageCreate write-protects journaled images; release them first.
  if (files.length > 0) await unprotectFiles(files);
  for (const dir of dirs) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      /* best effort */
    }
  }
});

async function newRepo() {
  const dir = tempDir();
  const repoDir = path.join(dir, 'repo');
  const keyfile = path.join(dir, 'repo-key.key');
  const baselineDir = path.join(dir, 'baseline');
  const { header } = await initRepository(repoDir, { keyfile });
  return { repoDir, keyfile, baselineDir, header };
}

function addImage(repoDir: string, header: ReturnType<typeof loadHeader>, keyfile: string, name: string) {
  const image = path.join(repoDir, 'images', name);
  fs.mkdirSync(path.dirname(image), { recursive: true });
  fs.writeFileSync(image, Buffer.alloc(4096, 7));
  return recordImageCreate(repoDir, header, resolveRepoKey(header, { keyfile }), image, { lockDays: 30 });
}

describe('image guard sentinel', () => {
  it('rejects a non-repository target', async () => {
    const dir = tempDir();
    const report = await runImageGuardSentinel(dir, { baselineDir: path.join(dir, 'baseline') });
    expect(report.ok).toBe(false);
    expect(report.problems[0].kind).toBe('error');
  });

  it('creates and reuses an external baseline', async () => {
    const { repoDir, keyfile, baselineDir } = await newRepo();
    await addImage(repoDir, loadHeader(repoDir), keyfile, 'full.opbs');

    const first = await runImageGuardSentinel(repoDir, { keyfile, baselineDir });
    expect(first.ok).toBe(true);
    expect(first.baselineUpdated).toBe(true);
    expect(first.filesChecked).toBeGreaterThanOrEqual(3);

    const second = await runImageGuardSentinel(repoDir, { keyfile, baselineDir });
    expect(second.ok).toBe(true);
    expect(second.baselineUpdated).toBe(false);
    const baselineFiles = fs.readdirSync(baselineDir);
    expect(baselineFiles.some((name) => name.startsWith('image-guard-'))).toBe(true);
  });

  it('detects a missing protected file', async () => {
    const { repoDir, keyfile, baselineDir } = await newRepo();
    await addImage(repoDir, loadHeader(repoDir), keyfile, 'full.opbs');
    expect((await runImageGuardSentinel(repoDir, { keyfile, baselineDir })).ok).toBe(true);

    fs.unlinkSync(path.join(repoDir, 'images', 'full.opbs'));
    const report = await runImageGuardSentinel(repoDir, { keyfile, baselineDir });
    expect(report.ok).toBe(false);
    expect(report.problems.some((p) => p.kind === 'missing-file')).toBe(true);
  });

  it('detects a size change', async () => {
    const { repoDir, keyfile, baselineDir } = await newRepo();
    await addImage(repoDir, loadHeader(repoDir), keyfile, 'full.opbs');
    expect((await runImageGuardSentinel(repoDir, { keyfile, baselineDir })).ok).toBe(true);

    const image = path.join(repoDir, 'images', 'full.opbs');
    await unprotectFiles([image]);
    fs.appendFileSync(image, Buffer.alloc(16, 1));
    const report = await runImageGuardSentinel(repoDir, { keyfile, baselineDir });
    expect(report.ok).toBe(false);
    expect(report.problems.some((p) => p.kind === 'size-mismatch')).toBe(true);
  });

  it('detects a modification-time change without a journal change', async () => {
    const { repoDir, keyfile, baselineDir } = await newRepo();
    await addImage(repoDir, loadHeader(repoDir), keyfile, 'full.opbs');
    expect((await runImageGuardSentinel(repoDir, { keyfile, baselineDir })).ok).toBe(true);

    const image = path.join(repoDir, 'images', 'full.opbs');
    await unprotectFiles([image]);
    const future = new Date(Date.now() + 60_000);
    fs.utimesSync(image, future, future);
    const report = await runImageGuardSentinel(repoDir, { keyfile, baselineDir });
    expect(report.ok).toBe(false);
    expect(report.problems.some((p) => p.kind === 'metadata' && /modification time changed/.test(p.detail))).toBe(true);
  });

  it('refreshes the baseline when the journal sequence advances', async () => {
    const { repoDir, keyfile, baselineDir } = await newRepo();
    await addImage(repoDir, loadHeader(repoDir), keyfile, 'full.opbs');
    expect((await runImageGuardSentinel(repoDir, { keyfile, baselineDir })).ok).toBe(true);

    await addImage(repoDir, loadHeader(repoDir), keyfile, 'delta.opbs');
    const report = await runImageGuardSentinel(repoDir, { keyfile, baselineDir });
    expect(report.ok).toBe(true);
    expect(report.baselineUpdated).toBe(true);
    expect(report.filesChecked).toBeGreaterThanOrEqual(4);
  });

  it('maps sentinel minutes to valid cron expressions', () => {
    expect(sentinelCron(10)).toBe('*/10 * * * *');
    expect(sentinelCron(60)).toBe('0 */1 * * *');
    expect(sentinelCron(180)).toBe('0 */3 * * *');
    expect(sentinelCron(Number.NaN)).toBe('0 */1 * * *');
  });

  it('repo verify --json-out writes a full report without printing to stdout', async () => {
    const { repoDir, keyfile } = await newRepo();
    await addImage(repoDir, loadHeader(repoDir), keyfile, 'full.opbs');
    const out = path.join(tempDir(), 'verify.json');
    const stdout = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const code = await cmdRepo({
      argv: ['verify', repoDir, '--keyfile', keyfile, '--json-out', out],
      opts: { json: false }
    } as CommandContext);
    stdout.mockRestore();
    expect(code).toBe(0);
    expect(stdout).not.toHaveBeenCalled();
    const report = JSON.parse(fs.readFileSync(out, 'utf-8')) as { ok: boolean; problems: unknown[] };
    expect(report.ok).toBe(true);
    expect(report.problems).toEqual([]);
  });
});
