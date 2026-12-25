import * as fs from 'fs';

/**
 * Linux backup destination discovery.
 *
 * The rescue console and CLI wizard list mounted writable filesystems instead
 * of Windows drive letters. Entries are read from `/proc/mounts`; pseudo
 * filesystems and read-only mounts are ignored. The GUI uses the native
 * directory picker (a plain POSIX path), so it does not need this list.
 */

export interface LinuxBackupDestination {
  path: string;
  label: string;
  freeBytes: number;
  device: string;
  fsType: string;
}

export interface LinuxBackupDestinationList {
  ok: boolean;
  destinations: LinuxBackupDestination[];
  error?: string;
}

export interface LinuxBackupDestinationDeps {
  readText?: (file: string) => Promise<string>;
  isWritable?: (mountpoint: string) => boolean;
  freeBytes?: (mountpoint: string) => number;
}

const NON_DESTINATION_FS = new Set([
  'autofs',
  'binfmt_misc',
  'bpf',
  'cgroup',
  'cgroup2',
  'configfs',
  'debugfs',
  'devpts',
  'devtmpfs',
  'efivarfs',
  'fusectl',
  'hugetlbfs',
  'iso9660',
  'mqueue',
  'nsfs',
  'overlay',
  'proc',
  'pstore',
  'ramfs',
  'rootfs',
  'rpc_pipefs',
  'securityfs',
  'selinuxfs',
  'squashfs',
  'sysfs',
  'tracefs',
  'udf'
]);

function unescapeMountField(value: string): string {
  return value.replace(/\\([0-7]{3})/g, (_match, octal: string) =>
    String.fromCharCode(parseInt(octal, 8))
  );
}

function defaultWritable(mountpoint: string): boolean {
  try {
    fs.accessSync(mountpoint, fs.constants.W_OK);
    return fs.statSync(mountpoint).isDirectory();
  } catch {
    return false;
  }
}

function defaultFreeBytes(mountpoint: string): number {
  try {
    const stats = fs.statfsSync(mountpoint);
    return Number(stats.bavail) * Number(stats.bsize);
  } catch {
    return 0;
  }
}

function destinationRank(mountpoint: string): number {
  if (mountpoint.startsWith('/run/opbs-media-rw')) return 0;
  if (mountpoint.startsWith('/run/opbs-media')) return 1;
  if (mountpoint.startsWith('/media/') || mountpoint.startsWith('/run/media/')) return 2;
  if (mountpoint.startsWith('/mnt/')) return 3;
  return 4;
}

/**
 * Filter `/proc/mounts` (or `/etc/mtab`) down to writable block-backed
 * filesystems a backup image can be written to. Pure apart from the injected
 * writability / free-space probes, so it is testable off Linux.
 */
export function parseLinuxBackupDestinations(
  mountsText: string,
  deps: Pick<LinuxBackupDestinationDeps, 'isWritable' | 'freeBytes'> = {}
): LinuxBackupDestination[] {
  const isWritable = deps.isWritable ?? defaultWritable;
  const freeBytes = deps.freeBytes ?? defaultFreeBytes;
  const byPath = new Map<string, LinuxBackupDestination>();
  for (const rawLine of String(mountsText ?? '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const fields = line.split(/\s+/);
    if (fields.length < 4) continue;
    const device = unescapeMountField(fields[0]);
    const mountpoint = unescapeMountField(fields[1]);
    const fsType = fields[2].toLowerCase();
    const options = fields[3].split(',');
    if (!device.startsWith('/dev/')) continue;
    if (!mountpoint.startsWith('/')) continue;
    if (options.includes('ro')) continue;
    if (NON_DESTINATION_FS.has(fsType)) continue;
    if (byPath.has(mountpoint)) continue;
    if (!isWritable(mountpoint)) continue;
    const base = mountpoint === '/' ? 'root' : mountpoint;
    byPath.set(mountpoint, {
      path: mountpoint,
      label: `${base} (${device}${fsType ? `, ${fsType}` : ''})`,
      freeBytes: freeBytes(mountpoint),
      device,
      fsType
    });
  }
  return [...byPath.values()].sort((a, b) => {
    const rank = destinationRank(a.path) - destinationRank(b.path);
    return rank !== 0 ? rank : a.path.localeCompare(b.path);
  });
}

/** List writable mounted filesystems on Linux. */
export async function listLinuxBackupDestinations(
  deps: LinuxBackupDestinationDeps = {}
): Promise<LinuxBackupDestinationList> {
  if (process.platform !== 'linux') {
    return {
      ok: false,
      destinations: [],
      error: 'Linux backup destination discovery is only available on Linux.'
    };
  }
  const readText = deps.readText ?? ((file: string) => fs.promises.readFile(file, 'utf-8'));
  let mountsText: string;
  try {
    mountsText = await readText('/proc/mounts');
  } catch (error) {
    return {
      ok: false,
      destinations: [],
      error: `Could not read mounted filesystems: ${error instanceof Error ? error.message : String(error)}`
    };
  }
  return {
    ok: true,
    destinations: parseLinuxBackupDestinations(mountsText, {
      ...(deps.isWritable ? { isWritable: deps.isWritable } : {}),
      ...(deps.freeBytes ? { freeBytes: deps.freeBytes } : {})
    })
  };
}
