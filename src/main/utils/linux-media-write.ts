import { execFile } from 'child_process';
import { randomBytes } from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { launchElevatedJob } from '../helper/launcher';
import { peArchForProcess } from './adk';
import { logger } from './logger';
import type { MediaCreateOptions, MediaCreateResult } from './winpe-media';

/**
 * Linux "write an existing ISO to a USB stick" support.
 *
 * Linux does not build the WinPE image; the rescue ISO is published with each
 * release and written raw to a whole USB disk device. The same module backs
 * the GUI Recovery Media page (through the elevated helper) and the CLI
 * (`media create --iso <rescue.iso> --usb <device> --yes`).
 *
 * Guards are pure functions over `lsblk` JSON, `/proc/mounts` and
 * `/proc/swaps` so they can be tested without a Linux machine. The live
 * collector resolves device symlinks before feeding them in.
 */

export interface LsblkDeviceNode {
  name?: string;
  type?: string;
  size?: number;
  model?: string;
  serial?: string;
  tran?: string | null;
  rm?: boolean | number | string;
  ro?: boolean | number | string;
  mountpoint?: string | null;
  fstype?: string | null;
  label?: string | null;
  children?: LsblkDeviceNode[];
}

export interface LinuxUsbDiskPartition {
  device: string;
  sizeBytes: number;
  label: string;
  fsType: string;
  mountpoint: string | null;
}

export interface LinuxUsbDisk {
  device: string;
  model: string;
  serial: string;
  sizeBytes: number;
  removable: boolean;
  transport: string;
  partitions: LinuxUsbDiskPartition[];
}

export interface LinuxUsbWriteAssessment {
  ok: boolean;
  target: string;
  disk?: string;
  model?: string;
  sizeBytes?: number;
  /** Mount points on the target disk that the writer may unmount first. */
  mountsToUnmount: string[];
  problems: string[];
}

export interface LinuxUsbWriteGuardInput {
  /** Whole disk device, e.g. `/dev/sdb`. */
  target: string;
  /** `lsblk -J -b -p -o NAME,TYPE,SIZE,MODEL,SERIAL,TRAN,RM,RO,MOUNTPOINT,FSTYPE,LABEL` output. */
  lsblk: unknown;
  /** `/proc/mounts` lines (device field optionally resolved). */
  mounts?: string[];
  /** `/proc/swaps` lines (header removed). */
  swaps?: string[];
  /** Paths that must not live on the target disk. Defaults to system roots. */
  protectedPaths?: string[];
  /** ISO being written; also treated as a protected path. */
  isoPath?: string;
  isoSizeBytes?: number;
  /** Mount roots that may be auto-unmounted before writing. */
  allowedMountRoots?: string[];
}

export const LINUX_DEFAULT_ALLOWED_MOUNT_ROOTS = ['/media', '/run/media', '/mnt', '/run/opbs-media', '/tmp'];
export const LINUX_DEFAULT_PROTECTED_PATHS = ['/', '/boot', '/boot/efi', '/efi'];

export interface LinuxMediaExecResult {
  ok: boolean;
  code: number;
  stdout: string;
  stderr: string;
  error?: string;
}

export type LinuxMediaRunner = (file: string, args: string[]) => Promise<LinuxMediaExecResult>;

export interface LinuxMediaDeps {
  run: LinuxMediaRunner;
  readText: (file: string) => Promise<string>;
  realpath: (file: string) => string;
  isRoot: () => boolean;
  pathExists: (file: string) => boolean;
  sleep: (ms: number) => Promise<void>;
}

/** exFAT label for the optional same-stick data partition (max 11 chars). */
export const LINUX_DATA_PARTITION_LABEL = 'OPBS-DATA';
/** Smallest trailing space worth turning into an exFAT data partition. */
export const LINUX_DATA_PARTITION_MIN_BYTES = 64 * 1024 * 1024;
/** GPT type GUID for Microsoft Basic Data (exFAT/NTFS) in on-disk byte order. */
export const GPT_MICROSOFT_BASIC_DATA_GUID_BYTES = Buffer.from(
  'a2a0d0ebe5b9334487c068b6b72699c7',
  'hex'
);

export interface LinuxGptPartitionPlan {
  diskSizeBytes: number;
  diskSectors: number;
  /** 1-based GPT partition number of the new data partition. */
  partNumber: number;
  firstLba: number;
  lastLba: number;
  sizeBytes: number;
  primaryHeaderOffset: number;
  primaryEntriesOffset: number;
  backupEntriesOffset: number;
  backupHeaderOffset: number;
  /** Old ISO-backup GPT header; cleared so no stale alternate header remains. */
  oldBackupHeaderOffset: number;
  primaryHeader: Buffer;
  primaryEntries: Buffer;
  backupHeader: Buffer;
}

export interface LinuxBlockStateResult {
  ok: boolean;
  lsblk?: unknown;
  mounts?: string[];
  swaps?: string[];
  error?: string;
}

export interface LinuxUsbDiskListResult {
  ok: boolean;
  disks: LinuxUsbDisk[];
  error?: string;
}

export interface LinuxMediaWriteProgress {
  phase: 'preparing' | 'unmounting' | 'writing' | 'verifying' | 'partitioning' | 'formatting' | 'completed';
  percent: number;
  bytesDone: number;
  totalBytes: number;
  message: string;
}

export interface LinuxIsoWriteOptions {
  isoPath: string;
  device: string;
  yesForUsb: boolean;
  /** Opt-in: add an exFAT data partition in the trailing USB space. */
  dataPartition?: boolean;
  onProgress?: (progress: LinuxMediaWriteProgress) => void;
  isCancelled?: () => boolean;
  deps?: Partial<LinuxMediaDeps>;
}

export interface LinuxIsoWriteResult {
  ok: boolean;
  output: string;
  isoPath?: string;
  sizeBytes?: number;
  verified?: boolean;
  dataPartition?: boolean;
  dataPartitionDevice?: string;
  dataPartitionSizeBytes?: number;
  cancelled?: boolean;
  error?: string;
}

export interface MediaWriteJob {
  type: 'media-write';
  isoPath: string;
  output: string;
  yesForUsb: boolean;
  dataPartition?: boolean;
}

export interface MediaWriteJobResult {
  ok: boolean;
  output?: string;
  isoPath?: string;
  sizeBytes?: number;
  verified?: boolean;
  dataPartition?: boolean;
  dataPartitionDevice?: string;
  dataPartitionSizeBytes?: number;
  cancelled?: boolean;
  error?: string;
}

// --- helpers ---------------------------------------------------------------

function ensureDevPath(name: unknown): string {
  const raw = String(name ?? '').trim();
  if (!raw) return '';
  return raw.startsWith('/') ? raw : `/dev/${raw}`;
}

function truthyFlag(value: unknown): boolean {
  return value === true || value === 1 || value === '1' || String(value).toLowerCase() === 'true';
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

function sanitizeError(raw: string, max = 400): string {
  return String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function unescapeProcPath(value: string): string {
  return value.replace(/\\([0-7]{3})/g, (_match, octal: string) =>
    String.fromCharCode(parseInt(octal, 8))
  );
}

function normalizePosixPath(value: string): string {
  const normalized = path.posix.normalize(String(value ?? '').trim());
  return normalized.length > 1 && normalized.endsWith('/') ? normalized.replace(/\/+$/, '') : normalized;
}

function mountContainsPath(mountpoint: string, protectedPath: string): boolean {
  if (!protectedPath.startsWith('/')) return false;
  const mount = normalizePosixPath(mountpoint);
  const target = normalizePosixPath(protectedPath);
  if (mount === '/') return true;
  return target === mount || target.startsWith(`${mount}/`);
}

export function defaultProtectedPaths(isoPath?: string): string[] {
  const paths = [...LINUX_DEFAULT_PROTECTED_PATHS, os.homedir(), process.cwd()];
  if (isoPath) paths.push(isoPath);
  return [...new Set(paths.filter(Boolean).map((p) => path.resolve(p)))];
}

// --- parsing ---------------------------------------------------------------

/** Pick USB / removable whole disks from `lsblk` JSON (read-only disks excluded). */
export function parseLinuxUsbDisks(json: unknown): LinuxUsbDisk[] {
  const blockdevices = (json as { blockdevices?: unknown } | null)?.blockdevices;
  const devices = Array.isArray(blockdevices) ? (blockdevices as LsblkDeviceNode[]) : [];
  const disks: LinuxUsbDisk[] = [];
  for (const node of devices) {
    if (!node || typeof node !== 'object' || node.type !== 'disk') continue;
    const device = ensureDevPath(node.name);
    if (!device) continue;
    if (/^\/dev\/(?:loop|ram|zram|fd)\d*/.test(device)) continue;
    const removable = truthyFlag(node.rm);
    const transport = String(node.tran ?? '').trim();
    const usb = transport.toLowerCase() === 'usb';
    if (!usb && !removable) continue;
    if (truthyFlag(node.ro)) continue;

    const partitions: LinuxUsbDiskPartition[] = [];
    const walk = (children: LsblkDeviceNode[] | undefined): void => {
      for (const child of children ?? []) {
        if (!child || typeof child !== 'object') continue;
        if (child.type === 'part') {
          partitions.push({
            device: ensureDevPath(child.name),
            sizeBytes: Number(child.size) || 0,
            label: String(child.label ?? '').trim(),
            fsType: String(child.fstype ?? '').trim(),
            mountpoint: typeof child.mountpoint === 'string' ? child.mountpoint : null
          });
        }
        walk(child.children);
      }
    };
    walk(node.children);

    disks.push({
      device,
      model: String(node.model ?? '').trim(),
      serial: String(node.serial ?? '').trim(),
      sizeBytes: Number(node.size) || 0,
      removable,
      transport: transport || (usb ? 'usb' : ''),
      partitions
    });
  }
  disks.sort((a, b) => a.device.localeCompare(b.device));
  return disks;
}

interface IndexedNode {
  node: LsblkDeviceNode;
  parent?: string;
  disk: string;
}

function indexLsblkTree(json: unknown): Map<string, IndexedNode> {
  const index = new Map<string, IndexedNode>();
  const blockdevices = (json as { blockdevices?: unknown } | null)?.blockdevices;
  const roots = Array.isArray(blockdevices) ? (blockdevices as LsblkDeviceNode[]) : [];
  const walk = (nodes: LsblkDeviceNode[] | undefined, parent: string | undefined, disk: string | undefined): void => {
    for (const node of nodes ?? []) {
      if (!node || typeof node !== 'object') continue;
      const name = ensureDevPath(node.name);
      if (!name) continue;
      const diskName = disk ?? (node.type === 'disk' ? name : parent ?? name);
      index.set(name, { node, ...(parent ? { parent } : {}), disk: diskName });
      walk(node.children, name, diskName);
    }
  };
  walk(roots, undefined, undefined);
  return index;
}

function collectFamily(index: Map<string, IndexedNode>, disk: string): Set<string> {
  const family = new Set<string>([disk]);
  const add = (parent: string): void => {
    for (const [name, entry] of index) {
      if (entry.parent === parent && !family.has(name)) {
        family.add(name);
        add(name);
      }
    }
  };
  add(disk);
  return family;
}

function parseMountLines(lines: string[] | undefined): Array<{ device: string; mountpoint: string }> {
  const out: Array<{ device: string; mountpoint: string }> = [];
  for (const line of lines ?? []) {
    const fields = String(line ?? '').trim().split(/\s+/);
    if (fields.length < 2) continue;
    const device = fields[0];
    const mountpoint = unescapeProcPath(fields[1]);
    if (!device || !mountpoint.startsWith('/')) continue;
    out.push({ device, mountpoint });
  }
  return out;
}

function parseSwapLines(lines: string[] | undefined): string[] {
  const out: string[] = [];
  for (const line of lines ?? []) {
    const fields = String(line ?? '').trim().split(/\s+/);
    if (fields.length < 1 || !fields[0]) continue;
    out.push(fields[0]);
  }
  return out;
}

// --- safety guard ----------------------------------------------------------

/**
 * Decide whether `target` is a safe USB write target using only observed
 * state. Refuses partitions, non-USB disks, read-only disks, disks hosting
 * protected paths or system mounts, swap, undersized drives, and mounts
 * outside the removable-media roots. Mounts under `/media`, `/run/media`,
 * `/mnt`, `/run/opbs-media` or `/tmp` on an otherwise-safe USB disk are
 * returned in `mountsToUnmount`.
 */
export function assessLinuxUsbWriteTarget(input: LinuxUsbWriteGuardInput): LinuxUsbWriteAssessment {
  const target = String(input.target ?? '').trim();
  const problems: string[] = [];
  const mountsToUnmount: string[] = [];

  if (!target.startsWith('/dev/') || /\s/.test(target)) {
    return {
      ok: false,
      target,
      mountsToUnmount,
      problems: [`Invalid USB target "${target}": expected a whole-device path such as /dev/sdb.`]
    };
  }

  const index = indexLsblkTree(input.lsblk);
  const found = index.get(target);
  if (!found) {
    return { ok: false, target, mountsToUnmount, problems: [`${target} is not a known block device.`] };
  }
  if (found.node.type !== 'disk') {
    return {
      ok: false,
      target,
      mountsToUnmount,
      problems: [
        `${target} is not a whole disk device (it is a ${found.node.type || 'partition'}). ` +
          `Select the USB drive itself, for example ${found.disk}, not one of its partitions.`
      ]
    };
  }

  const diskNode = found.node;
  const transport = String(diskNode.tran ?? '').trim();
  const usb = transport.toLowerCase() === 'usb';
  const removable = truthyFlag(diskNode.rm);
  const readOnly = truthyFlag(diskNode.ro);
  const sizeBytes = Number(diskNode.size) || 0;

  if (!usb && !removable) {
    problems.push(
      `${target} is not a USB or removable drive (bus "${transport || 'unknown'}"). ` +
        'Refusing to overwrite an internal disk - pick the USB stick.'
    );
  }
  if (readOnly) {
    problems.push(`${target} is read-only (write-protected or locked); unlock it or use another USB drive.`);
  }
  if (sizeBytes <= 0) {
    problems.push(`${target} reports no usable capacity.`);
  }
  if (typeof input.isoSizeBytes === 'number' && input.isoSizeBytes > 0 && sizeBytes > 0) {
    if (input.isoSizeBytes > sizeBytes) {
      problems.push(
        `The ISO is ${formatSize(input.isoSizeBytes)} but ${target} is only ${formatSize(sizeBytes)} - use a larger USB drive.`
      );
    }
  }

  const family = collectFamily(index, target);
  const protectedPaths = [
    ...(input.protectedPaths ?? LINUX_DEFAULT_PROTECTED_PATHS),
    ...(input.isoPath ? [input.isoPath] : [])
  ];
  const allowedRoots = (input.allowedMountRoots ?? LINUX_DEFAULT_ALLOWED_MOUNT_ROOTS).map(normalizePosixPath);

  // Mounts come from lsblk's MOUNTPOINT fields (authoritative for the tree)
  // and from /proc/mounts (covers entries whose device is a child alias).
  const mounts = new Map<string, string>();
  const swaps = new Set<string>();
  for (const [device, entry] of index) {
    if (!family.has(device)) continue;
    const mountpoint = typeof entry.node.mountpoint === 'string' ? entry.node.mountpoint.trim() : '';
    if (mountpoint === '[SWAP]' || String(entry.node.fstype ?? '').toLowerCase() === 'swap') {
      swaps.add(device);
      continue;
    }
    if (mountpoint.startsWith('/')) mounts.set(mountpoint, device);
  }
  for (const entry of parseMountLines(input.mounts)) {
    if (family.has(entry.device) && !mounts.has(entry.mountpoint)) {
      mounts.set(entry.mountpoint, entry.device);
    }
  }
  for (const device of parseSwapLines(input.swaps)) {
    if (family.has(device)) swaps.add(device);
  }

  for (const device of swaps) {
    problems.push(`${device} on ${target} is used as swap - turn swap off (swapoff) and try again.`);
  }

  for (const [mountpoint, device] of mounts) {
    const protectedHit = protectedPaths.find((p) => mountContainsPath(mountpoint, p));
    if (protectedHit) {
      problems.push(
        `${device} on ${target} is mounted at ${mountpoint}, which holds the protected path ${protectedHit}; ` +
          `refusing to write to ${target}.`
      );
      continue;
    }
    const allowed = allowedRoots.some((root) => root === '/' || mountpoint === root || mountpoint.startsWith(`${root}/`));
    if (allowed) {
      if (!mountsToUnmount.includes(mountpoint)) mountsToUnmount.push(mountpoint);
      continue;
    }
    problems.push(
      `${device} on ${target} is mounted at ${mountpoint} - unmount it first (umount ${mountpoint}) and try again.`
    );
  }

  const uniqueProblems = [...new Set(problems)];
  return {
    ok: uniqueProblems.length === 0,
    target,
    disk: target,
    model: String(diskNode.model ?? '').trim(),
    sizeBytes,
    mountsToUnmount: uniqueProblems.length === 0 ? mountsToUnmount : [],
    problems: uniqueProblems
  };
}

// --- live state ------------------------------------------------------------

const defaultRunner: LinuxMediaRunner = (file, args) =>
  new Promise((resolve) => {
    execFile(
      file,
      args,
      { encoding: 'utf-8', timeout: 30_000, maxBuffer: 16 * 1024 * 1024, windowsHide: true },
      (error, stdout, stderr) => {
        if (!error) {
          resolve({ ok: true, code: 0, stdout: String(stdout ?? ''), stderr: String(stderr ?? '') });
          return;
        }
        const rawCode = (error as NodeJS.ErrnoException & { code?: string | number }).code;
        resolve({
          ok: false,
          code: typeof rawCode === 'number' ? rawCode : -1,
          stdout: String(stdout ?? ''),
          stderr: String(stderr ?? ''),
          error: error.message
        });
      }
    );
  });

const defaultDeps: LinuxMediaDeps = {
  run: defaultRunner,
  readText: (file) => fs.promises.readFile(file, 'utf-8'),
  realpath: (file) => {
    try {
      return fs.realpathSync(file);
    } catch {
      return file;
    }
  },
  isRoot: () => typeof process.getuid !== 'function' || process.getuid() === 0,
  pathExists: (file) => fs.existsSync(file),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms))
};

function resolveDeps(partial?: Partial<LinuxMediaDeps>): LinuxMediaDeps {
  return { ...defaultDeps, ...(partial ?? {}) };
}

function canonicalizeLsblk(json: unknown, realpath: (file: string) => string): void {
  const blockdevices = (json as { blockdevices?: unknown } | null)?.blockdevices;
  const walk = (nodes: unknown): void => {
    if (!Array.isArray(nodes)) return;
    for (const node of nodes as LsblkDeviceNode[]) {
      if (!node || typeof node !== 'object') continue;
      if (typeof node.name === 'string' && node.name) node.name = realpath(ensureDevPath(node.name));
      walk(node.children);
    }
  };
  walk(blockdevices);
}

/** Read `lsblk -J -b -p` plus mounted and swap device lines. Linux only. */
export async function loadLinuxBlockState(
  deps?: Partial<LinuxMediaDeps>
): Promise<LinuxBlockStateResult> {
  const d = resolveDeps(deps);
  const lsblk = await d.run('lsblk', [
    '-J',
    '-b',
    '-p',
    '-o',
    'NAME,TYPE,SIZE,MODEL,SERIAL,TRAN,RM,RO,MOUNTPOINT,FSTYPE,LABEL'
  ]);
  if (!lsblk.ok) {
    return {
      ok: false,
      error: `Could not list block devices: ${sanitizeError(lsblk.error || lsblk.stderr || lsblk.stdout || 'lsblk failed')}`
    };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(lsblk.stdout);
  } catch {
    return { ok: false, error: 'lsblk returned unparseable output.' };
  }
  canonicalizeLsblk(parsed, d.realpath);

  let mountsText: string;
  let swapsText: string;
  try {
    [mountsText, swapsText] = await Promise.all([
      d.readText('/proc/mounts'),
      d.readText('/proc/swaps')
    ]);
  } catch (error) {
    return { ok: false, error: `Could not read mounted filesystems: ${sanitizeError(errorMessage(error))}` };
  }

  const mounts = mountsText
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      const fields = line.trim().split(/\s+/);
      if (fields.length < 2) return line;
      if (fields[0].startsWith('/dev/')) fields[0] = d.realpath(fields[0]);
      return fields.join(' ');
    });
  const swaps = swapsText
    .split(/\r?\n/)
    .filter(Boolean)
    .slice(1)
    .map((line) => {
      const fields = line.trim().split(/\s+/);
      if (fields.length < 1) return line;
      if (fields[0].startsWith('/dev/')) fields[0] = d.realpath(fields[0]);
      return fields.join(' ');
    });

  return { ok: true, lsblk: parsed, mounts, swaps };
}

/** Enumerate USB/removable whole disks for the picker (non-elevated). */
export async function listLinuxUsbDisks(deps?: Partial<LinuxMediaDeps>): Promise<LinuxUsbDiskListResult> {
  const state = await loadLinuxBlockState(deps);
  if (!state.ok) return { ok: false, disks: [], error: state.error ?? 'Could not list block devices.' };
  return { ok: true, disks: parseLinuxUsbDisks(state.lsblk) };
}

// --- optional exFAT data partition (GPT edit) -----------------------------

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let bit = 0; bit < 8; bit++) {
      if ((crc & 1) !== 0) crc = (crc >>> 1) ^ 0xedb88320;
      else crc >>>= 1;
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function readExactSync(fd: number, length: number, position: number, what: string): Buffer {
  const buf = Buffer.alloc(length);
  let got = 0;
  while (got < length) {
    const n = fs.readSync(fd, buf, got, length - got, position + got);
    if (n <= 0) break;
    got += n;
  }
  if (got !== length) {
    throw new Error(`Could not read ${what} (wanted ${length} bytes at offset ${position}, got ${got}).`);
  }
  return buf;
}

function writeExactSync(fd: number, buf: Buffer, position: number, what: string): void {
  let written = 0;
  while (written < buf.length) {
    const n = fs.writeSync(fd, buf, written, buf.length - written, position + written);
    if (n <= 0) {
      throw new Error(`Could not write ${what} at offset ${position + written}.`);
    }
    written += n;
  }
}

function randomGptGuidBytes(): Buffer {
  const r = randomBytes(16);
  r[6] = (r[6] & 0x0f) | 0x40;
  r[8] = (r[8] & 0x3f) | 0x80;
  // GPT stores the first three RFC-4122 fields little-endian.
  return Buffer.from([
    r[3], r[2], r[1], r[0], r[5], r[4], r[7], r[6],
    r[8], r[9], r[10], r[11], r[12], r[13], r[14], r[15]
  ]);
}

/** Partition node for a whole disk (`/dev/sdb3`, `/dev/nvme0n1p3`). */
export function partitionDeviceNode(device: string, partNumber: number): string {
  const base = String(device ?? '').trim().replace(/\/+$/, '');
  const separator = /\d$/.test(base) ? 'p' : '';
  return `${base}${separator}${partNumber}`;
}

/**
 * Plan an exFAT data partition in the unused tail of a USB stick after the
 * rescue ISO. The ISO is written raw and its hybrid MBR/EFI partitions cover
 * only the ISO; we add one GPT entry after the ISO's last LBA, move the
 * backup GPT to the end of the stick, and leave the boot sector (MBR) and
 * all ISO bytes untouched. The returned buffers are ready to write to the
 * device after the ISO write is verified.
 */
export function buildGptDataPartitionPlan(isoPath: string, deviceSizeBytes: number): LinuxGptPartitionPlan {
  if (!Number.isFinite(deviceSizeBytes) || deviceSizeBytes < 512) {
    throw new Error('The USB device size is unknown; cannot place a data partition on it.');
  }
  const diskSectors = Math.floor(deviceSizeBytes / 512);
  let isoSize: number;
  try {
    isoSize = fs.statSync(isoPath).size;
  } catch {
    throw new Error(`ISO file not found while planning the data partition: ${isoPath}`);
  }
  if (diskSectors * 512 <= isoSize) {
    throw new Error(
      `The USB drive is ${formatSize(deviceSizeBytes)} but the rescue ISO is ${formatSize(isoSize)}; ` +
        'there is no trailing space for a data partition.'
    );
  }
  const fd = fs.openSync(isoPath, 'r');
  try {
    const primary = readExactSync(fd, 512, 512, 'the ISO GPT header');
    if (primary.subarray(0, 8).toString('latin1') !== 'EFI PART') {
      throw new Error(
        'The rescue ISO has no GPT partition table; the optional exFAT data partition needs a GPT rescue ISO.'
      );
    }
    const headerSize = primary.readUInt32LE(12);
    if (headerSize < 92 || headerSize > 512) {
      throw new Error(`The rescue ISO's GPT header size (${headerSize}) is invalid.`);
    }
    const expectedHeaderCrc = primary.readUInt32LE(16);
    const headerForCrc = Buffer.from(primary);
    headerForCrc.writeUInt32LE(0, 16);
    if (crc32(headerForCrc.subarray(0, headerSize)) !== expectedHeaderCrc) {
      throw new Error("The rescue ISO's GPT header checksum is invalid; rebuild the rescue ISO.");
    }
    if (Number(primary.readBigUInt64LE(24)) !== 1) {
      throw new Error("The rescue ISO's GPT primary header is not at LBA 1.");
    }
    const oldAlternateLba = Number(primary.readBigUInt64LE(32));
    const firstUsableLba = Number(primary.readBigUInt64LE(40));
    const entryLba = Number(primary.readBigUInt64LE(72));
    const numEntries = primary.readUInt32LE(80);
    const entrySize = primary.readUInt32LE(84);
    if (
      !Number.isSafeInteger(entryLba) || entryLba < 2 ||
      numEntries < 1 || numEntries > 4096 ||
      entrySize < 128 || entrySize > 4096 || entrySize % 8 !== 0
    ) {
      throw new Error("The rescue ISO's GPT partition-entry array geometry is invalid.");
    }
    const entriesBytes = numEntries * entrySize;
    const entries = readExactSync(fd, entriesBytes, entryLba * 512, 'the ISO GPT partition entries');
    if (crc32(entries) !== primary.readUInt32LE(88)) {
      throw new Error("The rescue ISO's GPT partition-entry checksum is invalid; rebuild the rescue ISO.");
    }

    let maxUsedLba = 0;
    let freeSlot = -1;
    for (let i = 0; i < numEntries; i++) {
      const entry = entries.subarray(i * entrySize, (i + 1) * entrySize);
      let used = false;
      for (let b = 0; b < 16; b++) {
        if (entry[b] !== 0) {
          used = true;
          break;
        }
      }
      if (!used) {
        if (freeSlot < 0) freeSlot = i;
        continue;
      }
      const first = Number(entry.readBigUInt64LE(32));
      const last = Number(entry.readBigUInt64LE(40));
      if (Number.isSafeInteger(last) && last > maxUsedLba) maxUsedLba = last;
      if (first > last) {
        throw new Error('The rescue ISO GPT contains an invalid partition extent.');
      }
    }
    if (freeSlot < 0) {
      throw new Error('The rescue ISO GPT has no free partition-entry slot for a data partition.');
    }

    const entriesSectors = Math.ceil(entriesBytes / 512);
    const backupHeaderLba = diskSectors - 1;
    const backupEntriesLba = backupHeaderLba - entriesSectors;
    const lastUsableLba = backupEntriesLba - 1;
    // The ISO's old backup GPT sits at oldAlternateLba. Start strictly after
    // both the last ISO partition and that stale header, then align to 1 MiB.
    const minimumStart = Math.max(maxUsedLba + 1, oldAlternateLba + 1, firstUsableLba);
    const firstLba = Math.ceil(minimumStart / 2048) * 2048;
    const lastLba = lastUsableLba;
    if (lastLba < firstLba) {
      throw new Error(
        `The USB drive has no trailing space for a data partition (ISO ends at LBA ${oldAlternateLba}, ` +
          `last usable LBA is ${lastLba}).`
      );
    }
    const sizeBytes = (lastLba - firstLba + 1) * 512;
    if (sizeBytes < LINUX_DATA_PARTITION_MIN_BYTES) {
      throw new Error(
        `Only ${formatSize(sizeBytes)} remains after the rescue ISO; a data partition needs at least ` +
          `${formatSize(LINUX_DATA_PARTITION_MIN_BYTES)}. Use a larger USB drive.`
      );
    }

    const newEntries = Buffer.from(entries);
    const entryOffset = freeSlot * entrySize;
    newEntries.fill(0, entryOffset, entryOffset + entrySize);
    GPT_MICROSOFT_BASIC_DATA_GUID_BYTES.copy(newEntries, entryOffset);
    randomGptGuidBytes().copy(newEntries, entryOffset + 16);
    newEntries.writeBigUInt64LE(BigInt(firstLba), entryOffset + 32);
    newEntries.writeBigUInt64LE(BigInt(lastLba), entryOffset + 40);
    newEntries.writeBigUInt64LE(0n, entryOffset + 48);
    const name = Buffer.from(LINUX_DATA_PARTITION_LABEL, 'utf16le').subarray(0, 72);
    name.copy(newEntries, entryOffset + 56);

    const entriesCrc = crc32(newEntries);
    const primaryHeader = Buffer.from(primary);
    primaryHeader.writeBigUInt64LE(BigInt(backupHeaderLba), 32);
    primaryHeader.writeBigUInt64LE(BigInt(lastLba), 48);
    primaryHeader.writeUInt32LE(entriesCrc, 88);
    primaryHeader.writeUInt32LE(0, 16);
    primaryHeader.writeUInt32LE(crc32(primaryHeader.subarray(0, headerSize)), 16);

    const backupHeader = Buffer.from(primaryHeader);
    backupHeader.writeBigUInt64LE(BigInt(backupHeaderLba), 24);
    backupHeader.writeBigUInt64LE(1n, 32);
    backupHeader.writeBigUInt64LE(BigInt(backupEntriesLba), 72);
    backupHeader.writeUInt32LE(0, 16);
    backupHeader.writeUInt32LE(crc32(backupHeader.subarray(0, headerSize)), 16);

    return {
      diskSizeBytes: deviceSizeBytes,
      diskSectors,
      partNumber: freeSlot + 1,
      firstLba,
      lastLba,
      sizeBytes,
      primaryHeaderOffset: 512,
      primaryEntriesOffset: entryLba * 512,
      backupEntriesOffset: backupEntriesLba * 512,
      backupHeaderOffset: backupHeaderLba * 512,
      oldBackupHeaderOffset: oldAlternateLba * 512,
      primaryHeader,
      primaryEntries: newEntries,
      backupHeader
    };
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Write a planned GPT data partition to the target (block device or file):
 * primary entries, backup entries, backup header, then the primary header
 * last, fsynced and read back. LBA 0 (MBR/boot code) is never touched.
 */
export function applyGptDataPartitionPlan(targetPath: string, plan: LinuxGptPartitionPlan): void {
  const fd = fs.openSync(targetPath, 'r+');
  try {
    writeExactSync(fd, plan.primaryEntries, plan.primaryEntriesOffset, 'primary GPT entries');
    writeExactSync(fd, plan.primaryEntries, plan.backupEntriesOffset, 'backup GPT entries');
    writeExactSync(fd, plan.backupHeader, plan.backupHeaderOffset, 'backup GPT header');
    if (
      plan.oldBackupHeaderOffset >= 1024 &&
      plan.oldBackupHeaderOffset !== plan.backupHeaderOffset
    ) {
      // Erase the ISO-build backup GPT header so only the new end-of-disk
      // backup remains. Its old entry table lies in the gap before the new
      // data partition and is never read once the old header signature is gone.
      writeExactSync(fd, Buffer.alloc(512), plan.oldBackupHeaderOffset, 'old backup GPT header');
    }
    fs.fsyncSync(fd);
    writeExactSync(fd, plan.primaryHeader, plan.primaryHeaderOffset, 'primary GPT header');
    fs.fsyncSync(fd);

    const checkPrimary = readExactSync(fd, plan.primaryHeader.length, plan.primaryHeaderOffset, 'written primary GPT header');
    if (!checkPrimary.equals(plan.primaryHeader)) {
      throw new Error('The USB drive did not retain the new primary GPT header.');
    }
    const checkEntries = readExactSync(fd, plan.primaryEntries.length, plan.primaryEntriesOffset, 'written GPT entries');
    if (!checkEntries.equals(plan.primaryEntries)) {
      throw new Error('The USB drive did not retain the new GPT partition entries.');
    }
    const checkBackup = readExactSync(fd, plan.backupHeader.length, plan.backupHeaderOffset, 'written backup GPT header');
    if (!checkBackup.equals(plan.backupHeader)) {
      throw new Error('The USB drive did not retain the new backup GPT header.');
    }
  } finally {
    fs.closeSync(fd);
  }
}

export interface LinuxExfatPartitionResult {
  ok: boolean;
  partitionDevice?: string;
  sizeBytes?: number;
  error?: string;
}

/**
 * Publish the planned GPT data partition to the kernel, wait for its node,
 * and format it as exFAT (`OPBS-DATA`). Runs as root from the elevated
 * media-write helper (or the CLI in the rescue console).
 */
export async function createLinuxExfatDataPartition(options: {
  device: string;
  /** Target path for the partition-table writes (defaults to `device`). */
  targetPath?: string;
  plan: LinuxGptPartitionPlan;
  deps?: Partial<LinuxMediaDeps>;
  onPhase?: (phase: 'partitioning' | 'formatting', message: string) => void;
  isCancelled?: () => boolean;
}): Promise<LinuxExfatPartitionResult> {
  const deps = resolveDeps(options.deps);
  const { device, plan } = options;
  try {
    if (options.isCancelled?.()) throw new Error('Media write cancelled.');
    options.onPhase?.(
      'partitioning',
      `Adding a ${formatSize(plan.sizeBytes)} exFAT data partition (${LINUX_DATA_PARTITION_LABEL})...`
    );
    applyGptDataPartitionPlan(options.targetPath ?? device, plan);
    let reread = await deps.run('blockdev', ['--rereadpt', device]);
    if (!reread.ok) reread = await deps.run('partx', ['-u', device]);
    if (!reread.ok) {
      const detail = sanitizeError(reread.error || reread.stderr || reread.stdout || 'exit ' + reread.code);
      throw new Error(`the kernel did not reread the partition table: ${detail}`);
    }
    await deps.run('udevadm', ['settle', '--timeout=15']);
    const partitionDevice = partitionDeviceNode(device, plan.partNumber);
    let appeared = false;
    for (let waited = 0; waited <= 10_000; waited += 100) {
      if (deps.pathExists(partitionDevice)) {
        appeared = true;
        break;
      }
      if (waited < 10_000) await deps.sleep(100);
    }
    if (!appeared) {
      throw new Error(`the new partition node ${partitionDevice} did not appear after updating the partition table`);
    }
    if (options.isCancelled?.()) throw new Error('Media write cancelled.');
    options.onPhase?.(
      'formatting',
      `Formatting ${partitionDevice} as exFAT (${LINUX_DATA_PARTITION_LABEL})...`
    );
    const formatted = await deps.run('mkfs.exfat', ['-n', LINUX_DATA_PARTITION_LABEL, partitionDevice]);
    if (!formatted.ok) {
      const detail = sanitizeError(
        formatted.error || formatted.stderr || formatted.stdout || `exit ${formatted.code}`
      );
      throw new Error(`mkfs.exfat failed: ${detail}`);
    }
    return { ok: true, partitionDevice, sizeBytes: plan.sizeBytes };
  } catch (error) {
    return { ok: false, error: errorMessage(error) };
  }
}

async function checkDataPartitionTools(deps: LinuxMediaDeps): Promise<string | undefined> {
  const mkfs = await deps.run('sh', ['-c', 'command -v mkfs.exfat >/dev/null 2>&1']);
  if (!mkfs.ok) {
    return (
      'Creating the optional exFAT data partition needs mkfs.exfat. Install exfatprogs ' +
      '(Debian/Ubuntu: sudo apt install exfatprogs), then try again.'
    );
  }
  const reread = await deps.run('sh', ['-c', 'command -v blockdev >/dev/null 2>&1 || command -v partx >/dev/null 2>&1']);
  if (!reread.ok) {
    return 'Creating the optional data partition needs blockdev or partx from util-linux.';
  }
  return undefined;
}

// --- ISO validation + raw write --------------------------------------------

export interface IsoValidation {
  ok: boolean;
  path?: string;
  sizeBytes?: number;
  error?: string;
}

export function validateIsoFile(
  isoPath: string,
  deps: { stat?: (file: string) => fs.Stats } = {}
): IsoValidation {
  const raw = String(isoPath ?? '').trim();
  if (!raw) return { ok: false, error: 'No ISO file specified.' };
  if (!/\.iso$/i.test(raw)) {
    return {
      ok: false,
      error: `"${raw}" is not an .iso file - choose an ISO image such as OPBS-Rescue-<version>-amd64.iso or -arm64.iso.`
    };
  }
  const resolved = path.resolve(raw);
  let stat: fs.Stats;
  try {
    stat = (deps.stat ?? fs.statSync)(resolved);
  } catch {
    return { ok: false, error: `ISO file not found: ${resolved}` };
  }
  if (!stat.isFile()) return { ok: false, error: `Not a regular file: ${resolved}` };
  if (stat.size <= 0) return { ok: false, error: `ISO file is empty: ${resolved}` };
  return { ok: true, path: resolved, sizeBytes: stat.size };
}

function makeProgress(
  phase: LinuxMediaWriteProgress['phase'],
  bytesDone: number,
  totalBytes: number,
  overrideMessage?: string
): LinuxMediaWriteProgress {
  const percent = totalBytes > 0 ? Math.min(100, Math.max(0, (bytesDone / totalBytes) * 100)) : 0;
  let message: string;
  switch (phase) {
    case 'preparing':
      message = 'Preparing the USB write.';
      break;
    case 'unmounting':
      message = overrideMessage ?? 'Unmounting the USB drive.';
      break;
    case 'writing':
      message = `Writing ISO to USB: ${percent.toFixed(0)}% (${formatSize(bytesDone)} of ${formatSize(totalBytes)})`;
      break;
    case 'verifying':
      message = `Verifying USB contents: ${percent.toFixed(0)}% (${formatSize(bytesDone)} of ${formatSize(totalBytes)})`;
      break;
    case 'partitioning':
      message = overrideMessage ?? 'Adding the exFAT data partition.';
      break;
    case 'formatting':
      message = overrideMessage ?? 'Formatting the exFAT data partition.';
      break;
    case 'completed':
    default:
      message = overrideMessage ?? 'ISO written and verified.';
      break;
  }
  return { phase, percent, bytesDone, totalBytes, message };
}

/**
 * Copy the ISO bytes to `targetPath`, flush, then read the written range back
 * and compare it with the source. `targetPath` is normally a block device; a
 * regular file works too, which keeps the core testable off Linux.
 */
export async function writeIsoContent(
  isoPath: string,
  targetPath: string,
  totalBytes: number,
  onProgress?: (progress: LinuxMediaWriteProgress) => void,
  isCancelled?: () => boolean
): Promise<{ bytesWritten: number; verified: boolean }> {
  const CHUNK = 4 * 1024 * 1024;
  const source = Buffer.allocUnsafe(CHUNK);
  const compare = Buffer.allocUnsafe(CHUNK);
  let lastEmit = 0;
  const report = (phase: LinuxMediaWriteProgress['phase'], done: number, force = false): void => {
    const now = Date.now();
    if (!force && now - lastEmit < 250) return;
    lastEmit = now;
    onProgress?.(makeProgress(phase, done, totalBytes));
  };
  let isoFd = -1;
  let targetFd = -1;
  try {
    isoFd = fs.openSync(isoPath, 'r');
    targetFd = fs.openSync(targetPath, 'r+');

    let position = 0;
    while (position < totalBytes) {
      if (isCancelled?.()) throw new Error('Media write cancelled.');
      const length = Math.min(CHUNK, totalBytes - position);
      const read = fs.readSync(isoFd, source, 0, length, position);
      if (read <= 0) {
        throw new Error(`The ISO file ended early at byte ${position}; expected ${totalBytes} bytes.`);
      }
      let written = 0;
      while (written < read) {
        const n = fs.writeSync(targetFd, source, written, read - written, position + written);
        if (n <= 0) throw new Error(`The USB device accepted no data at byte ${position + written}.`);
        written += n;
      }
      position += read;
      report('writing', position, position === totalBytes);
    }
    fs.fsyncSync(targetFd);

    lastEmit = 0;
    report('verifying', 0, true);
    let verifyPosition = 0;
    while (verifyPosition < totalBytes) {
      if (isCancelled?.()) throw new Error('Media write cancelled during verification.');
      const length = Math.min(CHUNK, totalBytes - verifyPosition);
      const read = fs.readSync(isoFd, source, 0, length, verifyPosition);
      if (read <= 0) throw new Error(`The ISO file ended early during verification at byte ${verifyPosition}.`);
      let got = 0;
      while (got < read) {
        const n = fs.readSync(targetFd, compare, got, read - got, verifyPosition + got);
        if (n <= 0) {
          throw new Error(
            `Verification failed: could not read back ${targetPath} at byte ${verifyPosition + got}.`
          );
        }
        got += n;
      }
      let mismatch = -1;
      for (let i = 0; i < read; i++) {
        if (source[i] !== compare[i]) {
          mismatch = i;
          break;
        }
      }
      if (mismatch >= 0) {
        throw new Error(
          `Verification failed at byte ${verifyPosition + mismatch}: the USB device did not retain the written ISO data. ` +
            'The drive may be failing or counterfeit - try another USB drive.'
        );
      }
      verifyPosition += read;
      report('verifying', verifyPosition, verifyPosition === totalBytes);
    }
    report('completed', totalBytes, true);
    return { bytesWritten: position, verified: true };
  } finally {
    if (targetFd >= 0) {
      try {
        fs.closeSync(targetFd);
      } catch {
        /* best-effort */
      }
    }
    if (isoFd >= 0) {
      try {
        fs.closeSync(isoFd);
      } catch {
        /* best-effort */
      }
    }
  }
}

/** Guarded, elevated-safe write of one ISO to a whole USB disk device. */
export async function writeIsoToDevice(options: LinuxIsoWriteOptions): Promise<LinuxIsoWriteResult> {
  const target = String(options.device ?? '').trim();
  if (!options.yesForUsb) {
    return { ok: false, output: target, error: 'USB output replaces the device contents; pass --yes to confirm.' };
  }
  const iso = validateIsoFile(options.isoPath);
  if (!iso.ok || !iso.path || !iso.sizeBytes) {
    return { ok: false, output: target, error: iso.error ?? 'Invalid ISO file.' };
  }
  const isoPath = iso.path;
  const sizeBytes = iso.sizeBytes;
  const deps = resolveDeps(options.deps);
  const base = { output: target, isoPath, sizeBytes };
  if (!deps.isRoot()) {
    return {
      ...base,
      ok: false,
      error:
        'Writing to a USB device needs root. Run this from the rescue console, from OPBS with administrator rights, or with sudo.'
    };
  }
  const emit = (progress: LinuxMediaWriteProgress): void => {
    try {
      options.onProgress?.(progress);
    } catch {
      /* frontend may be gone */
    }
  };
  emit(makeProgress('preparing', 0, sizeBytes));

  const audit = async (): Promise<{ assessment?: LinuxUsbWriteAssessment; error?: string }> => {
    const state = await loadLinuxBlockState(options.deps);
    if (!state.ok || !state.lsblk || !state.mounts || !state.swaps) {
      return { error: state.error ?? 'Could not inspect block devices.' };
    }
    return {
      assessment: assessLinuxUsbWriteTarget({
        target,
        lsblk: state.lsblk,
        mounts: state.mounts,
        swaps: state.swaps,
        protectedPaths: defaultProtectedPaths(isoPath),
        isoPath,
        isoSizeBytes: sizeBytes
      })
    };
  };

  const before = await audit();
  if (before.error || !before.assessment) {
    return { ...base, ok: false, error: before.error ?? 'Could not inspect block devices.' };
  }
  if (!before.assessment.ok) {
    return { ...base, ok: false, error: before.assessment.problems.join(' ') };
  }

  // Preflight the optional exFAT data partition before unmounting/erasing:
  // the ISO must carry a valid GPT with room for one more partition, the
  // stick must have trailing space, and mkfs.exfat must be installed.
  let partitionPlan: LinuxGptPartitionPlan | undefined;
  if (options.dataPartition) {
    const toolError = await checkDataPartitionTools(deps);
    if (toolError) return { ...base, ok: false, error: toolError };
    try {
      partitionPlan = buildGptDataPartitionPlan(isoPath, before.assessment.sizeBytes ?? 0);
    } catch (error) {
      return { ...base, ok: false, error: errorMessage(error) };
    }
  }

  for (const mountpoint of before.assessment.mountsToUnmount) {
    emit(makeProgress('unmounting', 0, sizeBytes, `Unmounting ${mountpoint}...`));
    const unmounted = await deps.run('umount', [mountpoint]);
    if (!unmounted.ok) {
      const detail = sanitizeError(unmounted.error || unmounted.stderr || unmounted.stdout || 'umount failed');
      return {
        ...base,
        ok: false,
        error: `Could not unmount ${mountpoint}: ${detail}. Close programs using it and try again.`
      };
    }
  }

  const after = await audit();
  if (after.error || !after.assessment) {
    return { ...base, ok: false, error: after.error ?? 'Could not inspect block devices.' };
  }
  if (!after.assessment.ok) {
    return { ...base, ok: false, error: after.assessment.problems.join(' ') };
  }
  if (after.assessment.mountsToUnmount.length > 0) {
    return {
      ...base,
      ok: false,
      error: `Could not clear the mounts on ${target}: ${after.assessment.mountsToUnmount.join(', ')}.`
    };
  }

  try {
    const result = await writeIsoContent(
      isoPath,
      target,
      sizeBytes,
      emit,
      options.isCancelled
    );
    logger.info(`Rescue ISO written to ${target} and verified (${sizeBytes} bytes).`);
    if (options.dataPartition && partitionPlan) {
      const partition = await createLinuxExfatDataPartition({
        device: target,
        plan: partitionPlan,
        deps: options.deps,
        isCancelled: options.isCancelled,
        onPhase: (phase, message) => emit(makeProgress(phase, sizeBytes, sizeBytes, message))
      });
      if (!partition.ok || !partition.partitionDevice) {
        const detail = partition.error ?? 'unknown error';
        const cancelled = /cancelled/i.test(detail) || options.isCancelled?.() === true;
        logger.warn(`Rescue ISO data partition on ${target} failed: ${detail}`);
        return {
          ...base,
          ok: false,
          verified: result.verified,
          error: `The rescue ISO was written and verified, but creating the exFAT data partition failed: ${detail}`,
          ...(cancelled ? { cancelled: true } : {})
        };
      }
      logger.info(
        `Data partition ${partition.partitionDevice} (${LINUX_DATA_PARTITION_LABEL}, exFAT) created on ${target}.`
      );
      emit(
        makeProgress(
          'completed',
          sizeBytes,
          sizeBytes,
          `Rescue ISO written and verified; exFAT data partition ${partition.partitionDevice} created.`
        )
      );
      return {
        ...base,
        ok: true,
        verified: result.verified,
        dataPartition: true,
        dataPartitionDevice: partition.partitionDevice,
        dataPartitionSizeBytes: partition.sizeBytes
      };
    }
    return { ...base, ok: true, verified: result.verified };
  } catch (error) {
    const message = errorMessage(error);
    const cancelled = /cancelled/i.test(message) || options.isCancelled?.() === true;
    logger.warn(`Rescue ISO write to ${target} failed: ${message}`);
    return { ...base, ok: false, error: message, ...(cancelled ? { cancelled: true } : {}) };
  }
}

// --- CLI parsing + GUI/CLI entry point -------------------------------------

export interface LinuxMediaCreateArgs {
  ok: boolean;
  isoPath: string;
  device: string;
  confirmed: boolean;
  /** Opt-in exFAT data partition in the USB stick's trailing space. */
  dataPartition: boolean;
  error?: string;
}

function readArg(argv: string[], name: string): string {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === name) return argv[i + 1] ?? '';
    if (arg.startsWith(`${name}=`)) return arg.slice(name.length + 1);
  }
  return '';
}

/**
 * Interpret `media create` arguments on Linux. `--iso` is the source rescue
 * ISO (not an output path, as it is for the Windows WinPE builder).
 */
export function parseLinuxMediaCreateArgs(argv: string[]): LinuxMediaCreateArgs {
  const isoRaw = readArg(argv, '--iso').trim();
  const usbRaw = readArg(argv, '--usb').trim();
  const iso = isoRaw.startsWith('-') ? '' : isoRaw;
  const usb = usbRaw.startsWith('-') ? '' : usbRaw;
  const confirmed = argv.includes('--yes');
  const dataPartition = argv.includes('--data-partition');
  const usage =
    'On Linux, media create writes an existing ISO to a USB device: ' +
    'media create --iso <OPBS-Rescue-<arch>.iso> --usb <device> --yes [--data-partition]. ' +
    'Building a WinPE ISO is Windows-only.';
  if (!iso || !usb) {
    return { ok: false, isoPath: iso, device: usb, confirmed, dataPartition, error: usage };
  }
  if (!confirmed) {
    return {
      ok: false,
      isoPath: iso,
      device: usb,
      confirmed,
      dataPartition,
      error: 'USB output replaces the device contents; pass --yes to confirm.'
    };
  }
  return { ok: true, isoPath: iso, device: usb, confirmed, dataPartition };
}

/** Linux variant of `createRecoveryMedia`: write an existing ISO to a USB disk. */
export async function createLinuxRecoveryMedia(options: MediaCreateOptions): Promise<MediaCreateResult> {
  const arch = options.arch ?? peArchForProcess();
  const base = { format: options.format, output: options.output, arch };
  if (process.platform !== 'linux') {
    return {
      ...base,
      ok: false,
      error: 'Writing a rescue ISO to USB is only available on Linux; the Windows build creates WinPE media instead.'
    };
  }
  if (options.format !== 'usb') {
    return {
      ...base,
      ok: false,
      error:
        'On Linux, media create writes an existing ISO to a USB device: use --usb <device> --iso <source.iso> --yes. ' +
        'Building WinPE media is Windows-only.'
    };
  }
  const sourceIso = String(options.sourceIso ?? '').trim();
  if (!sourceIso) {
    return {
      ...base,
      ok: false,
      error: 'A source ISO is required on Linux: choose the OPBS Rescue ISO (--iso <path-to-OPBS-Rescue.iso>).'
    };
  }
  const iso = validateIsoFile(sourceIso);
  if (!iso.ok || !iso.path || !iso.sizeBytes) {
    return { ...base, ok: false, error: iso.error ?? 'Invalid ISO file.' };
  }
  if (!options.yesForUsb) {
    return { ...base, ok: false, error: 'USB output replaces the device contents; pass --yes to confirm.' };
  }

  if (options.directWrite) {
    const result = await writeIsoToDevice({
      isoPath: iso.path,
      device: options.output,
      yesForUsb: true,
      dataPartition: options.dataPartition === true,
      onProgress: (progress) => options.onProgress?.(progress.message)
    });
    return result.ok
      ? {
          ...base,
          ok: true,
          output: result.output,
          isoPath: result.isoPath ?? iso.path,
          sizeBytes: result.sizeBytes ?? iso.sizeBytes,
          verified: result.verified,
          ...(result.dataPartition
            ? {
                dataPartition: true,
                dataPartitionDevice: result.dataPartitionDevice,
                dataPartitionSizeBytes: result.dataPartitionSizeBytes
              }
            : {})
        }
      : { ...base, ok: false, error: result.error ?? 'Media write failed.' };
  }

  try {
    const launched = launchElevatedJob<MediaWriteJob, LinuxMediaWriteProgress, MediaWriteJobResult>({
      type: 'media-write',
      isoPath: iso.path,
      output: options.output,
      yesForUsb: true,
      dataPartition: options.dataPartition === true
    });
    launched.onProgress((progress) => {
      if (progress && typeof progress.message === 'string') options.onProgress?.(progress.message);
    });
    const result = await launched.promise;
    if (!result || !result.ok) {
      return { ...base, ok: false, error: result?.error ?? 'Media write failed.' };
    }
    return {
      ...base,
      ok: true,
      output: result.output ?? options.output,
      isoPath: result.isoPath ?? iso.path,
      sizeBytes: result.sizeBytes ?? iso.sizeBytes,
      verified: result.verified,
      ...(result.dataPartition
        ? {
            dataPartition: true,
            dataPartitionDevice: result.dataPartitionDevice,
            dataPartitionSizeBytes: result.dataPartitionSizeBytes
          }
        : {})
    };
  } catch (error) {
    return { ...base, ok: false, error: errorMessage(error) };
  }
}
