import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

/**
 * Portable-build detection and update-page helpers.
 *
 * The Windows portable ZIP and the SFX portable exe contain the same app as
 * the NSIS installer; electron-updater otherwise treats both as an installed
 * NSIS copy and will download and run the installer. These helpers keep that
 * from happening without weakening the installed build's automatic updates.
 */

export const UNINSTALLER_NAME = 'Uninstall OPBS.exe';
export const UPDATER_CACHE_DIR_NAME = 'opbs-updater';
const RELEASES_BASE_URL = 'https://github.com/bobeire/opbs/releases';

export interface PortableProbe {
  platform: NodeJS.Platform;
  env: NodeJS.ProcessEnv;
  packaged: boolean;
  exePath?: string;
  exists: (candidate: string) => boolean;
}

/**
 * True when this process is a packaged Windows portable copy:
 *  - the electron-builder portable SFX target sets PORTABLE_EXECUTABLE_DIR /
 *    PORTABLE_EXECUTABLE_FILE in the child environment; or
 *  - the app runs from an extracted portable ZIP. The NSIS installer always
 *    writes `Uninstall OPBS.exe` beside OPBS.exe; the ZIP has no uninstaller.
 * Unpackaged/dev runs and other platforms return false (the updater's own
 * dev/packaged guards handle those).
 */
export function detectPortableBuild(probe: PortableProbe): boolean {
  if (probe.platform !== 'win32' || !probe.packaged) return false;
  if (probe.env.PORTABLE_EXECUTABLE_DIR || probe.env.PORTABLE_EXECUTABLE_FILE) return true;
  if (!probe.exePath) return true;
  return !probe.exists(path.join(path.dirname(probe.exePath), UNINSTALLER_NAME));
}

/** Release page for an update version; falls back to the latest release page. */
export function releasePageUrl(version?: string): string {
  const value = version?.trim();
  if (value && /^[0-9A-Za-z][0-9A-Za-z.+-]*$/.test(value)) {
    return `${RELEASES_BASE_URL}/tag/v${value}`;
  }
  return `${RELEASES_BASE_URL}/latest`;
}

/** electron-updater's cache directory on Windows (see app-update.yml). */
export function updaterCacheDir(
  localAppData: string | undefined = process.env.LOCALAPPDATA,
  homedir: string = os.homedir()
): string {
  const base = localAppData || path.join(homedir, 'AppData', 'Local');
  return path.join(base, UPDATER_CACHE_DIR_NAME);
}

/**
 * Best-effort removal of cached NSIS update files left by earlier versions
 * (the installer and pending\*.exe under %LOCALAPPDATA%\opbs-updater). A
 * portable copy must never offer or run those. Returns true when a cache
 * directory existed and was removed.
 */
export function clearPortableUpdaterCache(
  localAppData: string | undefined = process.env.LOCALAPPDATA,
  homedir: string = os.homedir()
): boolean {
  const dir = updaterCacheDir(localAppData, homedir);
  try {
    if (!fs.existsSync(dir)) return false;
    fs.rmSync(dir, { recursive: true, force: true });
    return true;
  } catch {
    return false;
  }
}
