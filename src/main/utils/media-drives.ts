import { execFile, spawnSync } from 'child_process';
import * as fs from 'fs';
import { resolvePowershell } from './elevated';
import { windowsPowerShellEnv } from './powershell-env';
import { logger } from './logger';
import { listLinuxUsbDisks, type LinuxUsbDisk } from './linux-media-write';

/**
 * USB target picker for the recovery-media wizard.
 *
 * Enumerates every lettered volume with the info a noob needs to recognize
 * the right stick (label, model, size, bus, removable flag), so the UI can
 * offer a dropdown instead of a free-typed drive letter.
 */

export interface MediaDriveInfo {
  letter: string;
  volumeLabel: string;
  fs: string;
  /** Size of the VOLUME on this letter. */
  sizeBytes: number;
  /**
   * Size of the underlying DISK. A stick whose volume is smaller than its
   * disk (a partial repartition, or a small first partition) must be judged
   * by the disk: the media build repartitions the whole device.
   */
  diskSizeBytes: number;
  /** Get-Volume DriveType: 'Removable' | 'Fixed' | 'CDRom' | 'Network' | ... */
  driveType: string;
  /** Get-Disk BusType: 'USB' | 'SATA' | 'NVMe' | ... */
  busType: string;
  model: string;
  removable: boolean;
  usb: boolean;
  isSystem: boolean;
}

export interface MediaDriveOption extends MediaDriveInfo {
  /** Pre-formatted picker text, e.g. `E: — Cruzer Blade (7.7 GB, USB, removable)`. */
  text: string;
}

export interface MediaDriveGroups {
  primary: MediaDriveOption[];
  others: MediaDriveOption[];
  error?: string;
}

const LIST_SCRIPT = `
$ErrorActionPreference = 'Stop'
$sys = ((Get-CimInstance Win32_OperatingSystem).SystemDrive) -replace ':',''
$vols = @()
foreach ($v in @(Get-Volume | Where-Object { $_.DriveLetter })) {
  $letter = [string]$v.DriveLetter
  $part = $null
  try { $part = Get-Partition -DriveLetter $letter -ErrorAction SilentlyContinue } catch {}
  $disk = $null
  if ($part) {
    try { $disk = $part | Get-Disk -ErrorAction SilentlyContinue } catch {}
  }
  $bus = ''
  $model = ''
  $diskSize = [int64]0
  if ($disk) {
    $bus = [string]$disk.BusType
    $model = [string]$disk.FriendlyName
    $diskSize = [int64]$disk.Size
  }
  $vols += [pscustomobject][ordered]@{
    letter = $letter
    volumeLabel = [string]$v.FileSystemLabel
    fs = [string]$v.FileSystem
    sizeBytes = [int64]$v.Size
    diskSizeBytes = $diskSize
    driveType = [string]$v.DriveType
    busType = $bus
    model = $model
    isSystem = ($letter -ieq $sys)
  }
}
ConvertTo-Json -InputObject $vols -Compress
`;

/** Parse the PowerShell JSON output into drive records (defensively). */
export function parseMediaDrivesJson(raw: string): MediaDriveInfo[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(String(raw ?? '').trim());
  } catch {
    return [];
  }
  const list = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object'
      ? [parsed]
      : [];
  const drives: MediaDriveInfo[] = [];
  for (const entry of list as Array<Record<string, unknown> | null | undefined>) {
    if (!entry || typeof entry !== 'object') continue;
    const letter = String(entry.letter ?? '').toUpperCase();
    if (!/^[A-Z]$/.test(letter)) continue;
    const driveType = String(entry.driveType ?? '');
    const busType = String(entry.busType ?? '');
    drives.push({
      letter,
      volumeLabel: String(entry.volumeLabel ?? ''),
      fs: String(entry.fs ?? ''),
      sizeBytes: Number(entry.sizeBytes) || 0,
      diskSizeBytes: Number(entry.diskSizeBytes) || 0,
      driveType,
      busType,
      model: String(entry.model ?? ''),
      removable: driveType === 'Removable',
      usb: busType.toUpperCase() === 'USB',
      isSystem: entry.isSystem === true
    });
  }
  return drives;
}

function formatSize(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let size = bytes;
  let unitIndex = 0;
  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex += 1;
  }
  return `${size.toFixed(1)} ${units[unitIndex]}`;
}

/** Picker text for one drive: letter, best human name, size, and bus traits. */
export function formatMediaDriveOption(d: MediaDriveInfo): string {
  const name = d.volumeLabel || d.model || 'Local disk';
  const traits = [d.busType || 'unknown bus'];
  if (d.removable) traits.push('removable');
  else if (!d.usb) traits.push('INTERNAL');
  const tooBig = typeof d.sizeBytes === 'number' && d.sizeBytes > FAT32_FORMAT_LIMIT_BYTES;
  return `${d.letter}: — ${name} (${formatSize(d.sizeBytes)}, ${traits.join(', ')})${tooBig ? ' — TOO LARGE FOR FAT32 (>32 GB)' : ''}`;
}

/**
 * Drives that must never be offered as a format target (and are refused
 * server-side too): the Windows system drive, the drive OPBS itself runs
 * from, and the drive holding the app data.
 */
export function protectedDriveLetters(
  sources?: { systemDrive?: string | null; execPath?: string | null; appData?: string | null }
): string[] {
  const s = sources ?? {
    systemDrive: process.env.SystemDrive,
    execPath: process.execPath,
    appData: process.env.APPDATA
  };
  const letters = new Set<string>();
  for (const value of [s.systemDrive, s.execPath, s.appData]) {
    const match = /^([A-Za-z]):/.exec(String(value ?? ''));
    if (match) letters.add(match[1].toUpperCase());
  }
  return [...letters];
}

/**
 * Split eligible targets into safe groups: USB/removable first, other
 * non-system fixed disks in a clearly-marked secondary group. System drives,
 * optical and network volumes are dropped entirely.
 */
export function groupMediaDrives(drives: MediaDriveInfo[], protectedLetters: string[]): MediaDriveGroups {
  const blocked = new Set(protectedLetters.map((l) => l.toUpperCase()));
  const eligible = drives.filter(
    (d) =>
      !d.isSystem &&
      !blocked.has(d.letter) &&
      (d.driveType === 'Removable' || d.driveType === 'Fixed')
  );
  const withText = (d: MediaDriveInfo): MediaDriveOption => ({ ...d, text: formatMediaDriveOption(d) });
  const byLetter = (a: MediaDriveOption, b: MediaDriveOption) => a.letter.localeCompare(b.letter);
  const primary = eligible.filter((d) => d.usb || d.removable).map(withText).sort(byLetter);
  const others = eligible.filter((d) => !d.usb && !d.removable).map(withText).sort(byLetter);
  return { primary, others };
}

/**
 * Windows refuses to FAT32-format volumes larger than 32 GiB, and
 * MakeWinPEMedia formats the USB stick as FAT32 — so anything bigger fails
 * at the very end of the media build unless it is caught up front.
 */
export const FAT32_FORMAT_LIMIT_BYTES = 32 * 1024 * 1024 * 1024;

/**
 * Server-side capacity check for USB creation: MakeWinPEMedia's FAT32 format
 * cannot succeed on volumes above the limit. Returns an error message, or
 * null when the size is acceptable (or unknown).
 */
export function usbSizeGuard(sizeBytes: number | undefined | null): string | null {
  if (typeof sizeBytes !== 'number' || !Number.isFinite(sizeBytes) || sizeBytes <= 0) return null;
  if (sizeBytes > FAT32_FORMAT_LIMIT_BYTES) {
    return (
      `This USB drive is larger than 32 GB, and Windows can only FAT32-format drives up to ` +
      `32 GB — the recovery media build would fail at the format step. Use a USB drive of ` +
      `32 GB or smaller, or build an ISO and write it to this drive with a tool that can ` +
      `format larger FAT32 volumes (e.g. Rufus).`
    );
  }
  return null;
}

/**
 * Guards for the opt-in dual-partition layout (FAT32 boot + NTFS data). Only
 * the boot partition is FAT32, so the 32 GB format cap does not apply — but
 * the boot size must be sane and the stick must still hold a usable data
 * area. `diskSizeBytes` is the whole device (the build repartitions it, so a
 * small existing volume on a big stick must not fail this). Returns an error
 * message, or null when the target is acceptable.
 */
export function dualPartitionGuard(
  bootSizeMb: number | undefined,
  diskSizeBytes: number | undefined | null
): string | null {
  const bootMb = bootSizeMb ?? 2048;
  if (!Number.isFinite(bootMb) || bootMb < 1024 || bootMb > 32 * 1024) {
    return `Boot partition size ${bootSizeMb} MiB is out of range (1024–32768 MiB).`;
  }
  if (typeof diskSizeBytes === 'number' && Number.isFinite(diskSizeBytes) && diskSizeBytes > 0) {
    const needed = (bootMb + 1024) * 1024 * 1024; // boot + 1 GiB of data space
    if (diskSizeBytes < needed) {
      return (
        `This USB drive is too small for a dual-partition layout: the ${bootMb} MiB boot partition ` +
        `plus at least 1 GiB of data space needs ${Math.ceil(needed / 1024 ** 3)} GB of drive space. ` +
        `Use a bigger drive, shrink the boot partition (--boot-size-mb), or build single-partition media.`
      );
    }
  }
  return null;
}

/**
 * Parse `vol X:` output into the volume label. `vol` is a cmd built-in, which
 * makes it the one label source that exists in a recovery environment —
 * PowerShell (and therefore listMediaDrives) does not.
 */
export function parseVolLabel(output: string): string {
  const m = /Volume in drive [A-Za-z] is (.+)/i.exec(String(output ?? ''));
  if (!m) return '';
  const label = m[1].trim();
  return /^has no label\.?$/i.test(label) ? '' : label;
}

export interface FsVolume {
  letter: string;
  label: string;
  /** Free bytes available to the current user (0 when unknown). */
  freeBytes: number;
}

/**
 * Lettered volumes with free space, using only Node's fs plus `vol` for the
 * label. `listMediaDrives` is richer (bus, model, system flags) but shells out
 * to PowerShell, which does not exist in WinPE — a destination picker built on
 * it finds nothing on the recovery media (field report 2026-11-01:
 * "spawnSync powershell.exe ENOENT"). The `probe` seam exists so the logic is
 * testable without a real volume.
 */
export function listVolumesFs(probe?: {
  exists(root: string): boolean;
  freeBytes(root: string): number;
  label(letter: string): string;
}): FsVolume[] {
  const exists = probe?.exists ?? ((root: string) => fs.existsSync(root));
  const freeBytes =
    probe?.freeBytes ??
    ((root: string) => {
      try {
        const st = fs.statfsSync(root, { bigint: true });
        return Number(st.bavail * st.bsize);
      } catch {
        return 0;
      }
    });
  const label =
    probe?.label ??
    ((letter: string) => {
      try {
        const res = spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/c', `vol ${letter}:`], {
          encoding: 'utf8',
          windowsHide: true,
          timeout: 5000
        });
        return parseVolLabel(String(res.stdout ?? ''));
      } catch {
        return '';
      }
    });

  const out: FsVolume[] = [];
  for (let i = 0; i < 26; i++) {
    const letter = String.fromCharCode(65 + i);
    const root = `${letter}:\\`;
    if (!exists(root)) continue;
    out.push({ letter, label: label(letter), freeBytes: freeBytes(root) });
  }
  return out;
}

/**
 * Server-side safety net for USB creation: refuse a target letter that holds
 * Windows or OPBS itself, regardless of what the UI sent. Returns an error
 * message, or null when the target is acceptable.
 */
export function usbTargetGuard(output: string, protectedLetters: string[]): string | null {
  const match = /^([A-Za-z]):?(?:[\\/].*)?$/.exec(String(output ?? '').trim());
  if (!match) {
    return `Invalid USB target: "${output}" (expected a drive letter).`;
  }
  const letter = match[1].toUpperCase();
  if (protectedLetters.includes(letter)) {
    return (
      `Refusing to write recovery media to drive ${letter}: — that drive holds Windows or ` +
      `OPBS itself. Pick a different USB drive.`
    );
  }
  return null;
}

/** Picker text for one Linux USB disk: device path, model, size, traits. */
export function formatLinuxUsbDriveOption(disk: LinuxUsbDisk): string {
  const name = disk.model || 'USB drive';
  const traits = ['USB'];
  if (disk.removable) traits.push('removable');
  return `${disk.device} - ${name} (${formatSize(disk.sizeBytes)}, ${traits.join(', ')})`;
}

function linuxDiskToOption(disk: LinuxUsbDisk): MediaDriveOption {
  const part = disk.partitions.find((p) => p.label) ?? disk.partitions[0];
  return {
    letter: disk.device,
    volumeLabel: part?.label ?? '',
    fs: part?.fsType ?? '',
    sizeBytes: disk.sizeBytes,
    diskSizeBytes: disk.sizeBytes,
    driveType: disk.removable ? 'Removable' : 'Fixed',
    busType: disk.transport ? disk.transport.toUpperCase() : 'USB',
    model: disk.model,
    removable: disk.removable,
    usb: true,
    isSystem: false,
    text: formatLinuxUsbDriveOption(disk)
  };
}

/**
 * Enumerate picker candidates (non-elevated, one PowerShell call on Windows;
 * `lsblk` on Linux, where the picker lists whole USB/removable disks).
 *
 * Asynchronous on purpose: PowerShell can hang for many seconds (antivirus,
 * a broken profile), and a synchronous call would freeze the whole app -
 * menu, windows and every IPC handler - until its timeout.
 */
export async function listMediaDrives(): Promise<MediaDriveGroups> {
  if (process.platform === 'linux') {
    const result = await listLinuxUsbDisks();
    if (!result.ok) {
      return {
        primary: [],
        others: [],
        error: result.error ? `Could not list USB drives: ${result.error}` : 'Could not list USB drives.'
      };
    }
    return { primary: result.disks.map(linuxDiskToOption), others: [] };
  }
  if (process.platform !== 'win32') {
    return { primary: [], others: [], error: 'Recovery media is only available on Windows and Linux.' };
  }
  try {
    const raw = await new Promise<string>((resolve, reject) => {
      execFile(
        resolvePowershell(),
        ['-NoProfile', '-NonInteractive', '-Command', LIST_SCRIPT],
        { encoding: 'utf-8', windowsHide: true, timeout: 20_000, env: windowsPowerShellEnv() },
        (error, stdout) => (error ? reject(error) : resolve(String(stdout ?? '')))
      );
    });
    return groupMediaDrives(parseMediaDrivesJson(raw), protectedDriveLetters());
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    logger.warn(`Drive enumeration failed: ${error}`);
    return { primary: [], others: [], error: `Could not list drives: ${error}` };
  }
}
