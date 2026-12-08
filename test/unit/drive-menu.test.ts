import { describe, it, expect } from 'vitest';
import {
  collectDriveMenuEntries,
  parseUnmountDriveArg,
  registerDriveMenu,
  unregisterDriveMenu,
  DRIVE_VERB_KEY
} from '../../src/main/utils/drive-menu';

describe('drive context menu', () => {
  it('registers the unmount verb under the Drive shell class', () => {
    const entries = collectDriveMenuEntries('C:\\Program Files\\OPBS\\OPBS.exe');

    expect(entries[0].key).toBe(DRIVE_VERB_KEY);
    expect(entries[0].key).toBe('Drive\\shell\\OPBSUnmount');
    expect(entries[0].default).toBeTruthy();
    const command = entries.find((entry) => entry.key === `${DRIVE_VERB_KEY}\\command`);
    expect(command?.default).toBe(
      '"C:\\Program Files\\OPBS\\OPBS.exe" --unmount-drive "%1"'
    );
  });

  it('parses the drive letter Explorer substitutes for %1', () => {
    expect(parseUnmountDriveArg(['opbs.exe', '--unmount-drive', 'Z:\\'])).toBe('Z:');
    expect(parseUnmountDriveArg(['opbs.exe', '--unmount-drive', 'c:'])).toBe('C:');
    expect(parseUnmountDriveArg(['opbs.exe', '--unmount-drive', 'Z:\\backups'])).toBe('Z:');
  });

  it('ignores a missing or malformed drive argument', () => {
    expect(parseUnmountDriveArg(['opbs.exe'])).toBeNull();
    expect(parseUnmountDriveArg(['opbs.exe', '--unmount-drive'])).toBeNull();
    expect(parseUnmountDriveArg(['opbs.exe', '--unmount-drive', 'notadrive'])).toBeNull();
  });

  it('writes the verb through the injected registry runner', () => {
    const calls: string[][] = [];
    const result = registerDriveMenu('C:\\OPBS\\OPBS.exe', (args) => {
      calls.push(args);
      return { status: 0 };
    });

    expect(result.ok).toBe(true);
    expect(calls).toHaveLength(2);
    for (const args of calls) {
      expect(args[0]).toBe('add');
      expect(args[1]).toMatch(/^HKCU\\Software\\Classes\\Drive\\shell\\OPBSUnmount/);
    }
  });

  it('reports whether the verb was actually removed', () => {
    expect(unregisterDriveMenu(() => ({ status: 0 }))).toBe(true);
    expect(unregisterDriveMenu(() => ({ status: 1 }))).toBe(false);
  });
});
