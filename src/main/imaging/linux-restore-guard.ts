import { execFile } from 'child_process';
import * as fs from 'fs';

/**
 * Linux restore safety.
 *
 * The Windows build leans on Win32 volume locking, dismount and system-disk
 * flags before it writes a target. POSIX has no equivalent lock, so the guard
 * is a check instead: refuse to write to a device whose disk hosts the running
 * system, swap or any mounted filesystem.
 *
 * The assessment is a pure function over `lsblk` JSON, `/proc/mounts` and
 * `/proc/swaps` lines so it can be tested without a Linux machine.
 */

export interface LsblkNode {
  name?: string;
  type?: string;
  mountpoint?: string | null;
  children?: LsblkNode[];
}

export interface LinuxRestoreTargetInput {
  /** Device path being written, e.g. /dev/sda or /dev/sda1. */
  target: string;
  /** `lsblk -J -p -o NAME,TYPE,MOUNTPOINT` output. */
  lsblk: unknown;
  /** Lines of /proc/mounts ("device mountpoint fstype options ..."). */
  mounts: string[];
  /** Device lines of /proc/swaps (header already removed). */
  swaps: string[];
}

export interface LinuxRestoreAssessment {
  safe: boolean;
  device: string;
  /** The disk the target belongs to, when it is a known block device. */
  disk?: string;
  problems: string[];
}

interface NodeEntry {
  node: LsblkNode;
  parent?: string;
}

function collectNodes(nodes: LsblkNode[] | undefined, into: Map<string, NodeEntry>, parent?: string): void {
  for (const node of nodes ?? []) {
    if (!node.name) continue;
    into.set(node.name, { node, parent });
    collectNodes(node.children, into, node.name);
  }
}

export function assessLinuxRestoreTarget(input: LinuxRestoreTargetInput): LinuxRestoreAssessment {
  const target = input.target.trim();
  // A regular file (restoring into a disk-image file) cannot damage the host.
  if (!target.startsWith('/dev/')) {
    return { safe: true, device: target, problems: [] };
  }

  const nodes = new Map<string, NodeEntry>();
  collectNodes((input.lsblk as { blockdevices?: LsblkNode[] } | null)?.blockdevices, nodes);

  const found = nodes.get(target);
  if (!found) {
    return { safe: false, device: target, problems: [`${target} is not a known block device`] };
  }

  // Walk up to the disk that owns the target.
  let disk = target;
  for (let current: string | undefined = target; current; current = nodes.get(current)?.parent) {
    if (nodes.get(current)?.node.type === 'disk') {
      disk = current;
      break;
    }
  }

  // Everything on that disk is off-limits while anything on it is in use.
  const family = new Set<string>([disk]);
  const addDescendants = (name: string): void => {
    for (const [child, entry] of nodes) {
      if (entry.parent === name) {
        family.add(child);
        addDescendants(child);
      }
    }
  };
  addDescendants(disk);

  const inUse = new Map<string, string>();
  for (const line of input.mounts) {
    const fields = line.trim().split(/\s+/);
    if (fields.length < 2) continue;
    if (fields[0].startsWith('/dev/')) inUse.set(fields[0], `mounted at ${fields[1]}`);
  }
  for (const line of input.swaps) {
    const fields = line.trim().split(/\s+/);
    if (fields.length < 1) continue;
    if (fields[0].startsWith('/dev/')) inUse.set(fields[0], 'used as swap');
  }

  const problems: string[] = [];
  for (const [device, where] of inUse) {
    if (family.has(device)) problems.push(`${device} is ${where}`);
  }
  if (problems.length > 0) {
    problems.push(`refusing to write to ${target}: it belongs to ${disk}, which is in use`);
  }
  return { safe: problems.length === 0, device: target, disk, problems };
}

/** Resolve symlinked device names (/dev/root, /dev/disk/by-uuid/…) when possible. */
function resolveDevice(device: string): string {
  try {
    return fs.realpathSync(device);
  } catch {
    return device;
  }
}

/** Where the rescue media mounts the attached filesystems it scans. */
export const MEDIA_SCAN_ROOT = '/run/opbs-media';

/**
 * Mount points under the rescue media scan root that sit on the same disk as
 * `target` and can be unmounted before writing to it.
 *
 * These mounts are OPBS's own read-only scan (made by opbs-rescue), so they are
 * not "the disk is in use" in the dangerous sense - but they do make Windows-
 * style restore targets look busy. Anything that still holds `keepPaths` (the
 * image being restored, its chain) stays mounted: unmounting the source would
 * break the restore.
 */
export function selectOwnMediaMountsToRelease(input: {
  target: string;
  lsblk: unknown;
  /** Lines of /proc/mounts ("device mountpoint fstype options ..."), devices resolved. */
  mounts: string[];
  keepPaths: string[];
  mediaRoot?: string;
}): string[] {
  const mediaRoot = (input.mediaRoot ?? MEDIA_SCAN_ROOT).replace(/\/+$/, '');
  const target = input.target.trim();
  if (!target.startsWith('/dev/')) return [];

  const nodes = new Map<string, NodeEntry>();
  collectNodes((input.lsblk as { blockdevices?: LsblkNode[] } | null)?.blockdevices, nodes);
  if (!nodes.has(target)) return [];

  let disk = target;
  for (let current: string | undefined = target; current; current = nodes.get(current)?.parent) {
    if (nodes.get(current)?.node.type === 'disk') {
      disk = current;
      break;
    }
  }
  const family = new Set<string>([disk]);
  const addDescendants = (name: string): void => {
    for (const [child, entry] of nodes) {
      if (entry.parent === name) {
        family.add(child);
        addDescendants(child);
      }
    }
  };
  addDescendants(disk);

  const keep = input.keepPaths
    .filter((p) => typeof p === 'string' && p.length > 0)
    .map((p) => {
      try {
        return fs.realpathSync(p);
      } catch {
        return p;
      }
    });

  const selected: string[] = [];
  for (const line of input.mounts) {
    const fields = line.trim().split(/\s+/);
    if (fields.length < 2) continue;
    const [device, mountpoint] = fields;
    if (!family.has(device)) continue;
    if (!(mountpoint === mediaRoot || mountpoint.startsWith(`${mediaRoot}/`))) continue;
    if (keep.some((p) => p === mountpoint || p.startsWith(`${mountpoint}/`))) continue;
    if (!selected.includes(mountpoint)) selected.push(mountpoint);
  }
  return selected;
}

/**
 * Unmount OPBS's own read-only media scan mounts on the target disk (except
 * the ones holding `keepPaths`). Returns the released mount points.
 */
export async function releaseOwnMediaMounts(target: string, keepPaths: string[]): Promise<string[]> {
  if (!target.startsWith('/dev/')) return [];
  const run = (cmd: string, args: string[]): Promise<string> =>
    new Promise((resolve, reject) => {
      execFile(cmd, args, { timeout: 15_000, maxBuffer: 16 * 1024 * 1024 }, (error, stdout) =>
        error ? reject(error) : resolve(String(stdout ?? ''))
      );
    });
  try {
    const [lsblkOut, mountsText] = await Promise.all([
      run('lsblk', ['-J', '-p', '-o', 'NAME,TYPE,MOUNTPOINT']),
      fs.promises.readFile('/proc/mounts', 'utf-8')
    ]);
    const mounts = mountsText
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => {
        const fields = line.trim().split(/\s+/);
        if (fields.length < 2) return line;
        fields[0] = resolveDevice(fields[0]);
        return fields.join(' ');
      });
    const selected = selectOwnMediaMountsToRelease({
      target,
      lsblk: JSON.parse(lsblkOut),
      mounts,
      keepPaths
    });
    const released: string[] = [];
    for (const mountpoint of selected) {
      try {
        await run('umount', [mountpoint]);
        released.push(mountpoint);
      } catch {
        /* busy for another reason: the guard below reports it */
      }
    }
    return released;
  } catch {
    return [];
  }
}

/** Read the live system state and assess `target`. Linux only. */
export async function checkLinuxRestoreTarget(target: string): Promise<LinuxRestoreAssessment> {
  if (!target.startsWith('/dev/')) {
    return { safe: true, device: target, problems: [] };
  }
  const run = (cmd: string, args: string[]): Promise<string> =>
    new Promise((resolve, reject) => {
      execFile(cmd, args, { timeout: 15_000, maxBuffer: 16 * 1024 * 1024 }, (error, stdout) =>
        error ? reject(error) : resolve(String(stdout ?? ''))
      );
    });

  const [lsblkOut, mountsText, swapsText] = await Promise.all([
    run('lsblk', ['-J', '-p', '-o', 'NAME,TYPE,MOUNTPOINT']),
    fs.promises.readFile('/proc/mounts', 'utf-8'),
    fs.promises.readFile('/proc/swaps', 'utf-8')
  ]);

  const mounts = mountsText
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      const fields = line.trim().split(/\s+/);
      if (fields.length < 2) return line;
      fields[0] = resolveDevice(fields[0]);
      return fields.join(' ');
    });

  return assessLinuxRestoreTarget({
    target,
    lsblk: JSON.parse(lsblkOut),
    mounts,
    swaps: swapsText.split(/\r?\n/).filter(Boolean).slice(1)
  });
}
