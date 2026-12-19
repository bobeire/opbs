import { describe, it, expect } from 'vitest';
import { launchElevatedJob, jobNeedsElevation } from '../../src/main/helper/launcher';

/**
 * The CLI's non-elevated path used to crash with
 * "Cannot read properties of undefined (reading 'isPackaged')" because
 * `require('electron').app` is undefined under plain node.exe. The user saw
 * that instead of "run with --elevated", which is the actual answer.
 */
describe('launchElevatedJob under plain Node.js', () => {
  it('names --elevated instead of dereferencing electron.app', () => {
    const job = { type: 'backup' };
    expect(() => launchElevatedJob(job)).toThrow(/--elevated/);
    expect(() => launchElevatedJob(job)).not.toThrow(/isPackaged/);
  });
});

describe('jobNeedsElevation', () => {
  it('elevates disk jobs and leaves mounts unprivileged', () => {
    expect(jobNeedsElevation({ type: 'backup' })).toBe(true);
    expect(jobNeedsElevation({ type: 'backup-vhd' })).toBe(true);
    expect(jobNeedsElevation({ type: 'restore' })).toBe(true);
    expect(jobNeedsElevation({ type: 'restore-vhd' })).toBe(true);
    expect(jobNeedsElevation({ type: 'clone' })).toBe(true);
    // FUSE mounts run as the user; there is no device to open.
    expect(jobNeedsElevation({ type: 'mount' })).toBe(false);
    expect(jobNeedsElevation(null)).toBe(false);
  });
});
