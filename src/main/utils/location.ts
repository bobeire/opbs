import * as path from 'path';

/**
 * Backup-location URI handling.
 *
 * OPBS stores images under a `destinationPath` (or `backupLocation`) that is
 * normally a local filesystem directory. This module normalises URI-style
 * locations into the filesystem path the engines use, and classifies locations
 * that are not a plain filesystem (S3/SFTP) so a streaming backend can be
 * attached later.
 */

/** Normalise a backup location into a filesystem path (Windows-oriented). */
export function normalizeBackupLocation(location: string): string {
  const trimmed = (location || '').trim();
  if (!trimmed) return trimmed;

  if (trimmed.startsWith('file://')) {
    const url = new URL(trimmed);
    const p = decodeURIComponent(url.pathname);
    if (url.hostname) {
      // file://server/share/path -> UNC \\server\share\path
      return `\\\\${url.hostname}${p.replace(/\//g, '\\')}`;
    }
    // file:///C:/path -> C:\path (Windows); a POSIX path like
    // file:///home/x stays /home/x.
    return /^\/[A-Za-z]:/.test(p) ? p.slice(1).replace(/\//g, '\\') : p;
  }

  if (trimmed.startsWith('smb://') || trimmed.startsWith('smb3://')) {
    const url = new URL(trimmed);
    const p = decodeURIComponent(url.pathname);
    return `\\\\${url.hostname}${p.replace(/\//g, '\\')}`;
  }

  // Already a UNC path or plain local path.
  if (trimmed.startsWith('\\\\')) return trimmed;
  // A POSIX path keeps its forward slashes: turning /home/x into \home\x made
  // every Linux destination "not exist" and the backup refuse to start.
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return trimmed;
  return trimmed.replace(/\//g, '\\');
}

/** True when a location is not a filesystem path (S3/SFTP/FTP) and needs a
 *  streaming backend rather than direct fs access. */
export function isNonFilesystemLocation(location: string): boolean {
  const l = (location || '').trim().toLowerCase();
  return (
    l.startsWith('s3://') ||
    l.startsWith('sftp://') ||
    l.startsWith('ftp://') ||
    l.startsWith('ftps://') ||
    l.startsWith('webdav://') ||
    l.startsWith('webdavs://') ||
    l.startsWith('onedrive://') ||
    l.startsWith('gdrive://')
  );
}

/**
 * Detect the filesystem type of a given path. Returns the FS type string
 * (e.g. 'FAT32', 'NTFS', 'exFAT') or null if detection fails.
 */
export function detectFilesystemType(filePath: string): string | null {
  try {
    // Lazy require inside the detection helper: avoids loading child_process
    // until a filesystem probe actually runs.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { execFileSync } = require('child_process') as typeof import('child_process');
    const match = filePath.match(/^([A-Za-z]):/);
    if (!match) return null;
    const drive = match[1];
    // Try fsutil first (built-in, reliable in elevated contexts). Use the
    // absolute System32 path: a service/helper environment can lack System32
    // on PATH (short-path installs and stripped WinPE images do).
    try {
      const fsutilExe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'fsutil.exe');
      const out = execFileSync(
        fsutilExe,
        ['fsinfo', 'volumeinfo', `${drive}:`],
        { windowsHide: true, timeout: 10000, encoding: 'utf-8' }
      );
      // Look for "File System Name : NTFS" or "File System Name : FAT32"
      const m = out.match(/File System Name\s*:\s*(\S+)/i);
      if (m) return m[1].toUpperCase();
    } catch {
      // fsutil failed; try wmic.
    }
    // FS type of the volume root, readable without elevation. fsutil's
    // fsinfo can return Access Denied to a standard user, so PowerShell's
    // DriveInfo (GetVolumeInformation) is the reliable fallback; wmic is
    // last-resort for stripped images without PowerShell.
    try {
      const powershellExe = path.join(
        process.env.SystemRoot || 'C:\\Windows',
        'System32',
        'WindowsPowerShell',
        'v1.0',
        'powershell.exe'
      );
      const out = execFileSync(
        powershellExe,
        ['-NoProfile', '-NonInteractive', '-Command', `[System.IO.DriveInfo]::new('${drive}:').DriveFormat`],
        { windowsHide: true, timeout: 10000, encoding: 'utf-8' }
      );
      const name = out.trim().toUpperCase();
      if (name) return name;
    } catch {
      // PowerShell failed; try wmic.
    }
    try {
      const out = execFileSync(
        'wmic',
        ['logicaldisk', 'where', `DeviceID='${drive}:'`, 'get', 'FileSystem', '/value'],
        { windowsHide: true, timeout: 10000, encoding: 'utf-8' }
      );
      const m = out.match(/FileSystem=(\S+)/);
      if (m) return m[1].toUpperCase();
    } catch {
      // wmic failed.
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * If the destination filesystem is FAT32, return the max volume size for
 * multi-volume splitting (3.9 GB — slightly under the 4 GB FAT32 limit).
 * Returns 0 for filesystems with no per-file size limit.
 */
export function getMaxVolumeSizeForFs(fsType: string | null): number {
  if (fsType === 'FAT32') return Math.floor(3.9 * 1024 * 1024 * 1024); // 3.9 GB
  return 0;
}

/** FAT32's per-file limit is 4 GiB - 1 byte. */
export const FAT32_MAX_FILE_BYTES = 0xffffffff;

/**
 * Maximum size of a single file on the filesystem, or 0 when the filesystem
 * has no small per-file limit. Used to fail fast before writing a huge parity
 * sidecar that can never fit (e.g. FAT32).
 */
export function getMaxFileSizeForFs(fsType: string | null): number {
  return fsType === 'FAT32' ? FAT32_MAX_FILE_BYTES : 0;
}

/** True when a location points at a network share (UNC or SMB). */
export function isNetworkLocation(location: string): boolean {
  const t = (location || '').trim();
  return t.startsWith('\\\\') || t.startsWith('smb://') || t.startsWith('smb3://');
}
