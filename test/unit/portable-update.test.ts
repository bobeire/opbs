import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  clearPortableUpdaterCache,
  detectPortableBuild,
  releasePageUrl,
  updaterCacheDir
} from '../../src/main/utils/portable';

describe('detectPortableBuild', () => {

  it('treats the electron-builder portable SFX environment as portable', () => {
    expect(
      detectPortableBuild({
        platform: 'win32',
        env: { PORTABLE_EXECUTABLE_DIR: 'D:\\OPBS' },
        packaged: true,
        exePath: 'C:\\Temp\\opbs-sfx\\OPBS.exe',
        exists: () => true
      })
    ).toBe(true);
    expect(
      detectPortableBuild({
        platform: 'win32',
        env: { PORTABLE_EXECUTABLE_FILE: 'D:\\OPBS.exe' },
        packaged: true,
        exePath: 'C:\\Temp\\opbs-sfx\\OPBS.exe',
        exists: () => true
      })
    ).toBe(true);
  });

  it('treats a packaged Windows copy without the NSIS uninstaller as portable', () => {
    expect(
      detectPortableBuild({
        platform: 'win32',
        env: {},
        packaged: true,
        exePath: 'D:\\Tools\\OPBS\\OPBS.exe',
        exists: () => false
      })
    ).toBe(true);
  });

  it('treats a packaged Windows copy beside Uninstall OPBS.exe as installed', () => {
    expect(
      detectPortableBuild({
        platform: 'win32',
        env: {},
        packaged: true,
        exePath: 'C:\\Users\\u\\AppData\\Local\\Programs\\OPBS\\OPBS.exe',
        exists: () => true
      })
    ).toBe(false);
  });

  it('is false for dev/unpackaged runs and other platforms', () => {
    expect(
      detectPortableBuild({
        platform: 'win32',
        env: { PORTABLE_EXECUTABLE_DIR: 'D:\\OPBS' },
        packaged: false,
        exePath: 'D:\\Tools\\OPBS\\OPBS.exe',
        exists: () => false
      })
    ).toBe(false);
    expect(
      detectPortableBuild({
        platform: 'linux',
        env: {},
        packaged: true,
        exePath: '/opt/OPBS/opbs',
        exists: () => false
      })
    ).toBe(false);
  });
});

describe('update release links', () => {
  it('links a version to its release tag and falls back safely', () => {
    expect(releasePageUrl('1.25.0')).toBe('https://github.com/bobeire/opbs/releases/tag/v1.25.0');
    expect(releasePageUrl('1.25.0-beta.1')).toBe(
      'https://github.com/bobeire/opbs/releases/tag/v1.25.0-beta.1'
    );
    expect(releasePageUrl(undefined)).toBe('https://github.com/bobeire/opbs/releases/latest');
    expect(releasePageUrl('')).toBe('https://github.com/bobeire/opbs/releases/latest');
    expect(releasePageUrl('../evil')).toBe('https://github.com/bobeire/opbs/releases/latest');
    expect(releasePageUrl('1.2.3/../../x')).toBe('https://github.com/bobeire/opbs/releases/latest');
  });
});

describe('portable updater cache cleanup', () => {
  let localAppData: string;

  beforeEach(() => {
    localAppData = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-portable-cache-'));
  });

  afterEach(() => {
    fs.rmSync(localAppData, { recursive: true, force: true });
  });

  it('removes cached installer and pending files from the updater cache dir', () => {
    const pending = path.join(updaterCacheDir(localAppData, localAppData), 'pending');
    fs.mkdirSync(pending, { recursive: true });
    fs.writeFileSync(path.join(pending, 'OPBS-Setup-1.24.0.exe'), 'installer');
    fs.writeFileSync(path.join(pending, 'update-info.json'), '{}');
    expect(fs.existsSync(updaterCacheDir(localAppData, localAppData))).toBe(true);

    expect(clearPortableUpdaterCache(localAppData, localAppData)).toBe(true);
    expect(fs.existsSync(updaterCacheDir(localAppData, localAppData))).toBe(false);

    // Nothing cached: reports false and does not throw.
    expect(clearPortableUpdaterCache(localAppData, localAppData)).toBe(false);
  });
});
