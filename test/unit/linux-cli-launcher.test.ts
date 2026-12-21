import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { spawnSync } from 'child_process';

const repoRoot = path.resolve(__dirname, '..', '..');
const launcher = path.join(repoRoot, 'bin', 'opbs');

describe('Linux CLI launcher (bin/opbs)', () => {
  it('uses the Node shebang and is executable on POSIX', () => {
    const text = fs.readFileSync(launcher, 'utf8');
    // A Windows checkout may have CRLF in the working tree; the repository
    // blob (what Linux checks out) is LF.
    expect(text.split(/\r?\n/, 1)[0]).toBe('#!/usr/bin/env node');
    if (process.platform !== 'win32') {
      expect(() => fs.accessSync(launcher, fs.constants.X_OK)).not.toThrow();
    }
  });

  it('runs the headless CLI and exits 0 for --help', () => {
    const res = spawnSync(process.execPath, [launcher, '--help'], { encoding: 'utf8', timeout: 30000 });
    expect(res.status).toBe(0);
    expect(res.stdout).toContain('OPBS (Open Pickle Backup System) CLI');
  });

  it('returns the CLI exit code for an unknown command', () => {
    const res = spawnSync(process.execPath, [launcher, 'not-a-command'], { encoding: 'utf8', timeout: 30000 });
    expect(res.status).toBe(1);
    expect(res.stderr).toContain('Unknown command: not-a-command');
  });
});
