import { createInterface } from 'readline/promises';
import * as fs from 'fs';
import * as path from 'path';
import type { RestoreJob, RestoreJobProgress } from '../imaging/imaging-job';
import type { RestoreJobConfig } from '../imaging/restore-engine';
import { Style, createStyle } from './console-style';

/**
 * Interactive, text-only restore wizard for the recovery console.
 *
 * The recovery media boots WinPE and runs `restore.cmd`, which historically
 * showed a bare "Config path:" prompt — useless when the user has no staged
 * config. This wizard walks a user through the whole restore instead:
 *
 *   1. find the backup image (drive scan / typed path / folder listing)
 *   2. pick the target disk (with partition list + same-disk warnings)
 *   3. options (pre-write verify, passphrase for encrypted images)
 *   4. review, preflight (no writes), explicit RESTORE confirmation,
 *      then the actual restore with a live progress line.
 *
 * All I/O goes through WizardIO and all system access through WizardDeps so
 * the flow is fully scriptable in unit tests (no real stdin, disks or
 * restore engine). Nothing here imports Electron or heavy imaging modules —
 * the CLI wires the real implementations in cmdWizard().
 */

export interface WizardIO {
  /** Print one line (empty = blank line). */
  print(line?: string): void;
  /** Write raw text without a newline (used for the progress line). */
  write(text: string): Promise<void> | void;
  /** Ask for one line of input; resolves the trimmed answer. */
  ask(prompt: string): Promise<string>;
  close(): void;
}

export interface WizardImage {
  path: string;
  name: string;
  size: number;
  timestamp: number;
  /** undefined when unknown (drive scan does not read headers). */
  incremental?: boolean;
  encrypted?: boolean;
}

export interface WizardDisk {
  index: number;
  size: number;
  model: string;
  serial: string;
}

export interface WizardPartition {
  partitionIndex: number;
  size: number;
  fsType: string;
  label?: string;
  driveLetter?: string;
}

export interface WizardImageDetails {
  encrypted: boolean;
  incremental: boolean;
  totalSize: number;
  partitions: Array<{ index: number; size: number; fsType: string }>;
  sourceDisk?: { model: string; serial: string };
}

export interface WizardRestoreResult {
  ok: boolean;
  bytesWritten?: number;
  error?: string;
}

export interface WizardDeps {
  /** Find backup images (.opbs/.mrimgx/.mrimg) on local drives (bounded scan). */
  scanDrives(): Promise<WizardImage[]>;
  /** List backup images (.opbs/.mrimgx/.mrimg) in one folder (throws if the folder is missing). */
  scanDir(dir: string): Promise<WizardImage[]>;
  /** Read image header details (throws when the file is not a usable image). */
  describeImage(imagePath: string): Promise<WizardImageDetails>;
  getDisks(): Promise<WizardDisk[]>;
  getPartitions(diskIndex: number): Promise<WizardPartition[]>;
  /** Dry-run validation; rejects with a user-facing message on gate failure. */
  preflight(config: RestoreJobConfig): Promise<RestoreJob>;
  renderPlan(plan: RestoreJob): string;
  /** Run the restore, streaming progress; must resolve even on failure. */
  execute(config: RestoreJobConfig, onProgress: (p: RestoreJobProgress) => void): Promise<WizardRestoreResult>;
  /** True when running inside WinPE recovery media (enables ReDeploy prompts). */
  isWinPE?(): boolean;
  /** Optional default driver folder lookup (defaults to <media>\OPBS-Drivers). */
  findDriverFolder?(): string | undefined;
}

/**
 * Ask for a partition selection. `initial` lets a caller pass what was typed
 * at the previous prompt — reaching for the list itself ("0,1,2,3") is the
 * natural first try, and bouncing it teaches people a menu they didn't need
 * (field report 2026-11-01).
 */
async function askPartitionList(io: WizardIO, valid: number[], initial?: string): Promise<number[]> {
  let raw = initial;
  for (;;) {
    if (raw === undefined) {
      raw = (await io.ask('Partitions > ')).trim();
      if (raw.toLowerCase() === 'q') throw new AbortWizard();
    }
    const parsed = raw
      .split(',')
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isInteger(n));
    const ok =
      parsed.length > 0 && parsed.every((n) => valid.includes(n)) && new Set(parsed).size === parsed.length;
    if (ok) return parsed.sort((a, b) => a - b);
    io.print(`  Invalid selection; use comma-separated indexes from: ${valid.join(', ')}`);
    raw = undefined;
  }
}

/** True for "0", "0,1,2,3", "0, 1" — a partition list typed at a mode prompt. */
function looksLikePartitionList(answer: string): boolean {
  return /^\d+(\s*,\s*\d+)*$/.test(answer);
}

/** Thrown when the user types q at any prompt. */
class AbortWizard extends Error {
  constructor() {
    super('aborted by user');
  }
}

function errMsg(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Image sources the restore wizard accepts: `.opbs` plus Macrium containers. */
const IMAGE_EXTENSIONS = ['.opbs', '.mrimgx', '.mrimg'];

function isImageFile(name: string): boolean {
  const lower = name.toLowerCase();
  return IMAGE_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

export function fmtBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const digits = unit === 0 || value >= 100 ? 0 : 1;
  return `${value.toFixed(digits)} ${units[unit]}`;
}

function fmtDate(timestamp: number): string {
  try {
    return new Date(timestamp).toISOString().slice(0, 16).replace('T', ' ');
  } catch {
    return '';
  }
}

function printImageList(io: WizardIO, images: WizardImage[]): void {
  images.forEach((image, index) => {
    const tags: string[] = [];
    if (image.incremental === true) tags.push('delta');
    else if (image.incremental === false) tags.push('full');
    if (image.encrypted) tags.push('encrypted');
    const tagText = tags.length > 0 ? `  [${tags.join(', ')}]` : '';
    io.print(`    ${index + 1}) ${image.path}  ${fmtBytes(image.size)}  ${fmtDate(image.timestamp)}${tagText}`);
  });
}

function renderProgress(progress: RestoreJobProgress): string {
  const percent = Number.isFinite(progress.percent) ? Math.round(progress.percent) : 0;
  const parts: string[] = [`[${progress.phase || 'working'}]`, `${percent}%`];
  if (progress.totalBytes > 0) {
    parts.push(`${fmtBytes(progress.bytesDone)}/${fmtBytes(progress.totalBytes)}`);
  }
  if (progress.speed > 0) {
    parts.push(`${fmtBytes(progress.speed)}/s`);
  }
  if (progress.currentPartition) {
    parts.push(progress.currentPartition);
  }
  return parts.join('  ');
}

async function selectImage(
  io: WizardIO,
  deps: WizardDeps
): Promise<{ image: WizardImage; details: WizardImageDetails }> {
  io.print('  Scanning drives for backup images (.opbs/.mrimgx/.mrimg, this can take a moment)...');
  let found: WizardImage[] = [];
  let scanned = false;
  for (;;) {
    if (!scanned) {
      found = await deps.scanDrives();
      scanned = true;
      io.print();
      if (found.length > 0) {
        io.print(`  Found ${found.length} image(s):`);
        printImageList(io, found);
      } else {
        io.print('  No backup images found on the local drives.');
      }
    }
    io.print();
    io.print('  Enter a number, a path to an image file (.opbs/.mrimgx/.mrimg) or a backup folder,');
    io.print('  (r) rescan, (q) quit.');
    const input = (await io.ask('Image > ')).trim();
    if (input.toLowerCase() === 'q') throw new AbortWizard();
    if (input.toLowerCase() === 'r') {
      scanned = false;
      io.print();
      io.print('  Scanning drives for backup images...');
      continue;
    }

    let candidate: WizardImage;
    if (/^\d+$/.test(input)) {
      if (found.length === 0) {
        io.print('  No image list — enter a full path instead.');
        continue;
      }
      const index = Number(input) - 1;
      if (index < 0 || index >= found.length) {
        io.print(`  Pick a number between 1 and ${found.length}.`);
        continue;
      }
      candidate = found[index];
    } else if (input === '') {
      io.print('  Please enter a number or a path.');
      continue;
    } else if (isImageFile(input)) {
      candidate = { path: input, name: path.basename(input), size: 0, timestamp: Date.now() };
    } else {
      let entries: WizardImage[];
      try {
        entries = await deps.scanDir(input);
      } catch (error) {
        io.print(`  Cannot list folder: ${errMsg(error)}`);
        continue;
      }
      if (entries.length === 0) {
        io.print('  That folder contains no backup images.');
        continue;
      }
      io.print(`  ${entries.length} image(s) in ${input}:`);
      printImageList(io, entries);
      for (;;) {
        const sub = (await io.ask('Number > ')).trim();
        if (sub.toLowerCase() === 'q') throw new AbortWizard();
        const index = Number(sub) - 1;
        if (/^\d+$/.test(sub) && index >= 0 && index < entries.length) {
          candidate = entries[index];
          break;
        }
        io.print(`  Pick a number between 1 and ${entries.length}.`);
      }
    }

    try {
      const details = await deps.describeImage(candidate.path);
      return { image: candidate, details };
    } catch (error) {
      io.print(`  Cannot use that image: ${errMsg(error)}`);
    }
  }
}

/** Run the full wizard. Returns the process exit code. */
export async function runRestoreWizard(
  io: WizardIO,
  deps: WizardDeps,
  style: Style = createStyle()
): Promise<number> {
  try {
    io.print(style.dim('='.repeat(64)));
    io.print(`  ${style.bold('OPBS Recovery Wizard')}`);
    io.print('  Restore a backup image onto a disk, step by step.');
    io.print(style.dim('='.repeat(64)));
    io.print();

    // [1/4] image ------------------------------------------------------------
    io.print('[1/4] Select the backup image');
    const { image, details } = await selectImage(io, deps);
    io.print();
    io.print(`  Selected: ${image.path}`);
    io.print(`    Size      : ${fmtBytes(details.totalSize)}`);
    io.print(
      `    Partitions: ${details.partitions
        .map((p) => `${p.index} - ${fmtBytes(p.size)} (${p.fsType})`)
        .join(', ') || 'none'}`
    );
    if (details.incremental) {
      io.print('    Chain     : delta image (base resolved automatically)');
    }
    if (details.sourceDisk) {
      io.print(`    Source    : ${details.sourceDisk.model} / ${details.sourceDisk.serial}`);
    }

    let passphrase: string | undefined;
    if (details.encrypted) {
      io.print();
      io.print('  This image is encrypted. Enter its passphrase (blank if none).');
      const entered = await io.ask('Passphrase > ');
      passphrase = entered === '' ? undefined : entered;
    }

    // [2/4] target disk ------------------------------------------------------
    io.print();
    io.print('[2/4] Choose the target disk');
    io.print();
    const disks = await deps.getDisks();
    if (disks.length === 0) {
      io.print('  No disks found.');
      return 1;
    }
    io.print('  #  Size        Model                      Serial');
    io.print('  ------------------------------------------------------------');
    for (const disk of disks) {
      const index = String(disk.index).padEnd(2);
      const size = fmtBytes(disk.size).padEnd(11);
      const model = (disk.model || 'unknown').slice(0, 26).padEnd(26);
      io.print(`  ${index} ${size} ${model} ${disk.serial}`);
    }
    io.print();
    io.print(`  ${style.red('WARNING')}: everything on the selected disk will be overwritten.`);
    let targetDisk: WizardDisk;
    for (;;) {
      const input = (await io.ask('Disk > ')).trim();
      if (input.toLowerCase() === 'q') throw new AbortWizard();
      const index = Number(input);
      const match = disks.find((d) => d.index === index);
      if (/^\d+$/.test(input) && match) {
        targetDisk = match;
        break;
      }
      io.print(`  Enter a disk number from this list (e.g. ${disks[0].index}).`);
    }

    const currentPartitions = await deps.getPartitions(targetDisk.index);
    if (currentPartitions.length > 0) {
      io.print(`  Partitions currently on disk ${targetDisk.index}:`);
      for (const part of currentPartitions) {
        const label = part.label ? `  "${part.label}"` : '';
        io.print(`    ${part.partitionIndex}) ${fmtBytes(part.size).padEnd(10)} ${part.fsType}${label}`);
      }
    }
    if (details.sourceDisk && targetDisk.serial && targetDisk.serial === details.sourceDisk.serial) {
      io.print();
      io.print('  NOTE: this is the same physical disk the backup came from.');
    }

    let targetPartitions: number[];
    for (;;) {
      io.print();
      io.print('  Restore [w] whole disk (recommended), [p] specific partitions, or (q) quit.');
      const mode = (await io.ask('Mode > ')).trim().toLowerCase();
      if (mode === 'q') throw new AbortWizard();
      if (mode === '' || mode === 'w') {
        targetPartitions = details.partitions.map((p) => p.index);
        break;
      }
      const valid = details.partitions.map((p) => p.index);
      if (looksLikePartitionList(mode)) {
        targetPartitions = await askPartitionList(io, valid, mode);
        break;
      }
      if (mode !== 'p') {
        io.print('  Enter w or p, or type the partition list directly (e.g. 0,1,2,3).');
        continue;
      }
      io.print(
        `  Available image partitions: ${details.partitions
          .map((p) => `${p.index} (${fmtBytes(p.size)})`)
          .join(', ')}`
      );
      targetPartitions = await askPartitionList(io, valid);
      break;
    }

    // [3/4] options ----------------------------------------------------------
    io.print();
    io.print('[3/4] Options');
    let verifyBeforeWrite: boolean;
    for (;;) {
      const input = (await io.ask('  Verify the image before writing? [Y/n] > ')).trim().toLowerCase();
      if (input === 'q') throw new AbortWizard();
      if (input === '' || input === 'y' || input === 'yes') {
        verifyBeforeWrite = true;
        break;
      }
      if (input === 'n' || input === 'no') {
        verifyBeforeWrite = false;
        break;
      }
      io.print('  Enter y or n.');
    }
    let clearFreeSpace: boolean;
    for (;;) {
      const input = (
        await io.ask('  Clear free space after restore? (zeroes blocks not in the image - much slower) [Y/n] > ')
      )
        .trim()
        .toLowerCase();
      if (input === 'q') throw new AbortWizard();
      if (input === '' || input === 'y' || input === 'yes') {
        clearFreeSpace = true;
        break;
      }
      if (input === 'n' || input === 'no') {
        clearFreeSpace = false;
        break;
      }
      io.print('  Enter y or n.');
    }
    // The check that answers "did the restore actually land": read every
    // written block back and compare it against the backup. Without it a
    // write that silently went wrong only shows up when the machine fails to
    // behave afterwards (field report 2026-10-31).
    const verifyAfterRestore = await askYesNo(
      io,
      '  Verify the restore after writing? (reads every written block back and compares) [Y/n] > ',
      true
    );

    // WinPE recovery media: optional ReDeploy-style offline driver injection
    // for restored Windows installations. Only offered inside WinPE and when
    // the image contains an NTFS (Windows) partition; existing flows are
    // unchanged when the user answers no (the default).
    let hardwareAdapt: RestoreJobConfig['hardwareAdapt'];
    const imageHasWindowsPartition = details.partitions.some((p) =>
      /^ntfs$/i.test((p.fsType || '').trim())
    );
    if (deps.isWinPE?.() === true && imageHasWindowsPartition) {
      const wantAdapt = await askYesNo(
        io,
        '  Prepare restored Windows for different hardware (driver injection)? [y/N] > ',
        false
      );
      if (wantAdapt) {
        const defaultFolder = deps.findDriverFolder?.() ?? findStandardDriverFolder();
        let driverPaths: string[] = [];
        for (;;) {
          const prompt = defaultFolder
            ? `  Driver folder(s) or .inf file(s), comma-separated [${defaultFolder}] > `
            : '  Driver folder(s) or .inf file(s), comma-separated > ';
          const input = (await io.ask(prompt)).trim();
          if (input.toLowerCase() === 'q') throw new AbortWizard();
          const raw = input || defaultFolder || '';
          if (!raw) {
            io.print('  Enter at least one driver folder or .inf file.');
            continue;
          }
          const paths = raw
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
            .map((p) => path.resolve(p));
          const missing = paths.filter((p) => !fs.existsSync(p));
          if (missing.length > 0) {
            io.print(`  Not found: ${missing.join(', ')}`);
            continue;
          }
          driverPaths = paths;
          break;
        }
        io.print('  Unsigned driver packages are refused unless explicitly allowed.');
        const allowUnsignedDrivers = await askYesNo(
          io,
          '  Allow unsigned driver packages? (not recommended) [y/N] > ',
          false
        );
        const repairBootCriticalServices = await askYesNo(
          io,
          '  Repair boot-critical driver service start settings? [y/N] > ',
          false
        );
        const resetPnpDevices = await askYesNo(
          io,
          '  Reset offline PnP device state (advanced/experimental)? [y/N] > ',
          false
        );
        const refreshBootFiles = await askYesNo(
          io,
          '  Refresh boot files with bcdboot after adaptation? [y/N] > ',
          false
        );
        let bootFirmware: 'uefi' | 'bios' | undefined;
        if (refreshBootFiles) {
          const firmware = (await io.ask('  Boot firmware [auto/uefi/bios] (auto) > '))
            .trim()
            .toLowerCase();
          if (firmware === 'q') throw new AbortWizard();
          if (firmware === 'uefi' || firmware === 'bios') bootFirmware = firmware;
          else if (firmware && firmware !== 'auto') {
            io.print('  Unknown firmware; using auto-detection.');
          }
        }
        hardwareAdapt = {
          driverPaths,
          ...(allowUnsignedDrivers ? { allowUnsignedDrivers: true } : {}),
          ...(repairBootCriticalServices ? { repairBootCriticalServices: true } : {}),
          ...(resetPnpDevices ? { resetPnpDevices: true } : {}),
          ...(refreshBootFiles ? { refreshBootFiles: true } : {}),
          ...(bootFirmware ? { bootFirmware } : {})
        };
      }
    }

    // [4/4] review + preflight + confirm ------------------------------------
    io.print();
    io.print(style.bold('[4/4] Review and confirm'));
    io.print();
    io.print(`  Image     : ${image.path}`);
    const allPartitions =
      details.partitions.length === targetPartitions.length &&
      targetPartitions.every((n) => details.partitions.some((p) => p.index === n));
    io.print(
      `  Partitions: ${targetPartitions.join(', ')}${allPartitions ? ' (all image partitions)' : ' (selected)'}`
    );
    io.print(`  Target    : disk ${targetDisk.index} - ${targetDisk.model || 'unknown'} (${fmtBytes(targetDisk.size)})`);
    io.print(`  Overwrite : ${style.red(`ALL current data on disk ${targetDisk.index}`)}`);
    io.print(`  Verify    : ${verifyBeforeWrite ? 'yes (before writing)' : 'no'}`);
    io.print(
      `  Verify write: ${verifyAfterRestore ? 'yes (every written block read back and compared)' : 'no'}`
    );
    io.print(
      `  Clear free: ${clearFreeSpace ? 'yes (zeroes every block not in the image - slower)' : 'no'}`
    );
    if (hardwareAdapt) {
      io.print(
        `  Adapt     : Windows drivers from ${hardwareAdapt.driverPaths.join(', ')}` +
          `${hardwareAdapt.allowUnsignedDrivers ? ' (unsigned allowed)' : ''}` +
          `${hardwareAdapt.repairBootCriticalServices ? ', repair boot services' : ''}` +
          `${hardwareAdapt.resetPnpDevices ? ', reset PnP state' : ''}` +
          `${hardwareAdapt.refreshBootFiles ? `, refresh boot files${hardwareAdapt.bootFirmware ? ` (${hardwareAdapt.bootFirmware})` : ''}` : ''}`
      );
    }
    if (passphrase !== undefined) {
      io.print('  Passphrase: set (encrypted image)');
    }
    io.print();

    const config: RestoreJobConfig = {
      imagePath: image.path,
      targetDiskIndex: targetDisk.index,
      targetPartitions,
      verifyBeforeWrite,
      verifyAfterRestore,
      clearFreeSpace,
      ...(hardwareAdapt ? { hardwareAdapt } : {})
    };
    if (passphrase !== undefined) {
      config.passphrase = passphrase;
    }

    io.print(`  ${style.dim('Validating the plan (preflight — nothing is written)...')}`);
    let plan: RestoreJob;
    try {
      plan = await deps.preflight(config);
    } catch (error) {
      io.print();
      io.print(`  ${style.red('Preflight FAILED')}: ${errMsg(error)}`);
      io.print(`  ${style.green('Nothing was written.')} Run the wizard again to choose different options.`);
      return 1;
    }
    const rendered = deps.renderPlan(plan);
    if (rendered) {
      io.print();
      for (const line of rendered.split('\n')) {
        io.print(`  ${line}`);
      }
    }
    io.print();
    io.print(`  ${style.amber('Type RESTORE to start the restore, anything else to cancel.')}`);
    const confirm = (await io.ask('Confirm > ')).trim();
    if (confirm !== 'RESTORE') {
      io.print(`  ${style.green('Cancelled')} — nothing was written.`);
      return 0;
    }

    io.print();
    io.print(`  ${style.amber('Starting restore')} — do not power off this machine.`);
    let result: WizardRestoreResult;
    try {
      result = await deps.execute(config, (progress) => {
        void io.write(`\r  ${renderProgress(progress)}   `);
      });
    } catch (error) {
      io.write('\n');
      io.print(`  ${style.red('Restore FAILED')}: ${errMsg(error)}`);
      return 1;
    }
    io.write('\n');
    if (result.ok) {
      io.print(`  ${style.green('Restore OK')} (${fmtBytes(result.bytesWritten ?? 0)} written)`);
      io.print('  Done. Remove the recovery media and reboot.');
      return 0;
    }
    io.print(`  ${style.red('Restore FAILED')}: ${result.error ?? 'unknown error'}`);
    return 1;
  } catch (error) {
    if (error instanceof AbortWizard) {
      io.print();
      io.print(`  ${style.green('Aborted')} — nothing was written.`);
      return 0;
    }
    io.print();
    io.print(`  ${style.red('Wizard failed')}: ${errMsg(error)}`);
    return 1;
  }
}

/**
 * Locate the standard `OPBS-Drivers` directory alongside the recovery payload
 * (restore.cmd cd's into <media>\OPBS, so `..\OPBS-Drivers` is the media root).
 * OPBS_DRIVERS_DIR can override the lookup.
 */
export function findStandardDriverFolder(): string | undefined {
  const explicit = process.env.OPBS_DRIVERS_DIR?.trim();
  const candidates = [explicit, path.resolve(process.cwd(), '..', 'OPBS-Drivers')].filter(
    (p): p is string => typeof p === 'string' && p.length > 0
  );
  for (const candidate of candidates) {
    try {
      if (fs.statSync(candidate).isDirectory()) return candidate;
    } catch {
      /* keep looking */
    }
  }
  return undefined;
}

const SCAN_SKIP_DIRS = new Set([
  'windows',
  'program files',
  'program files (x86)',
  'programdata',
  '$recycle.bin',
  'system volume information',
  'recovery',
  'node_modules',
  '.git'
]);

export interface DriveScanOptions {
  /** Drive letters to scan (default: C-Z; X is always skipped — WinPE ramdisk). */
  drives?: string[];
  /** Explicit scan roots (Linux rescue media mounts; overrides drives/platform default). */
  roots?: string[];
  /** Directory depth to descend into (default 4). */
  maxDepth?: number;
  /** Per-drive time budget (default 10s) so a huge disk cannot hang the wizard. */
  deadlineMs?: number;
  /** Stop after this many hits (default 200). */
  maxResults?: number;
}

/**
 * Bounded recursive scan of local drives / mounted media for backup images
 * (.opbs and Macrium .mrimgx/.mrimg). Used by the wizard's first step; the
 * budget/depth/result caps keep it responsive even on multi-terabyte data
 * disks. Returns entries sorted newest-first.
 *
 * On Linux the rescue script mounts every readable attached filesystem under
 * `/run/opbs-media`; `/media` and `/mnt` are scanned too for desktop use.
 */
export function scanDrivesForImages(options: DriveScanOptions = {}): WizardImage[] {
  const maxDepth = options.maxDepth ?? 4;
  const deadlineMs = options.deadlineMs ?? 10_000;
  const maxResults = options.maxResults ?? 200;
  const found: WizardImage[] = [];
  const roots: string[] = [];
  if (options.roots) {
    roots.push(...options.roots);
  } else if (process.platform !== 'win32') {
    for (const root of ['/run/opbs-media', '/media', '/mnt']) {
      if (fs.existsSync(root)) roots.push(root);
    }
  } else {
    for (const letter of options.drives ?? 'CDEFGHIJKLMNOPQRSTUVWXYZ'.split('')) {
      if (letter.toUpperCase() === 'X') continue;
      const root = `${letter.toUpperCase()}:\\`;
      if (fs.existsSync(root)) roots.push(root);
    }
  }
  for (const root of roots) {
    const deadline = Date.now() + deadlineMs;
    const stack: Array<{ dir: string; depth: number }> = [{ dir: root, depth: 0 }];
    while (stack.length > 0 && Date.now() < deadline && found.length < maxResults) {
      const current = stack.pop() as { dir: string; depth: number };
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(current.dir, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const entry of entries) {
        if (found.length >= maxResults) break;
        const full = path.join(current.dir, entry.name);
        if (entry.isDirectory()) {
          if (current.depth < maxDepth && !SCAN_SKIP_DIRS.has(entry.name.toLowerCase())) {
            stack.push({ dir: full, depth: current.depth + 1 });
          }
        } else if (entry.isFile() && isImageFile(entry.name)) {
          try {
            const stat = fs.statSync(full);
            found.push({ path: full, name: entry.name, size: stat.size, timestamp: stat.mtimeMs });
          } catch {
            /* vanished/unreadable — skip */
          }
        }
      }
    }
  }
  found.sort((a, b) => b.timestamp - a.timestamp);
  return found;
}

/** Where a backup wizard run writes its image: an existing folder on a volume. */
export interface BackupWizardDestination {
  path: string;
  label: string;
  freeBytes: number;
}

/** Non-secret BitLocker state needed before a no-VSS volume capture. */
export interface WizardBitlockerVolume {
  letter: string;
  locked: boolean;
  volumeType?: string;
  conversion?: string;
  hasRecoveryProtector?: boolean;
}

export interface WizardBitlockerStatus {
  ok: boolean;
  volumes: WizardBitlockerVolume[];
  error?: string;
}

/** The backup job the wizard builds (CLI `backup` config shape). */
export interface BackupWizardJob {
  sourceDiskIndex: number;
  /** Explicit partition indexes. Whole-disk selection fills this in. */
  sourcePartitions: number[];
  destinationPath: string;
  compressionLevel: number;
  verificationEnabled: boolean;
  usedBlocksOnly: boolean;
  /** WinPE recovery capture: unlocked volume devices, no VSS, no USN. */
  readUnlockedVolumeNoVss: boolean;
  /** Linux live capture: no snapshot provider; image is marked inconsistent. */
  allowInconsistentCapture?: boolean;
}

export interface BackupWizardDeps {
  getDisks(): Promise<WizardDisk[]>;
  getPartitions(diskIndex: number): Promise<WizardPartition[]>;
  /** True on the bootable recovery media (X: / MiniNT), where VSS is absent. */
  isWinPE?(): boolean;
  /** Host platform override (tests / Linux rescue console). */
  platform?: NodeJS.Platform;
  /** Skip the destination picker (Linux rescue already mounted the target). */
  presetDestination?: string;
  /** Read-only BitLocker preflight (manage-bde -status in WinPE). */
  getBitlockerStatus?(): Promise<WizardBitlockerStatus>;
  /** Unlock one volume with a 48-digit recovery password. Never logs it. */
  unlockBitlocker?(letter: string, recoveryPassword: string): Promise<{ ok: boolean; error?: string }>;
  /** Volumes that can hold an image: letter, label, free space. */
  listDestinations(): Promise<BackupWizardDestination[]>;
  /** Run the backup, streaming progress; must resolve even on failure. */
  execute(
    config: BackupWizardJob,
    onProgress: (p: {
      phase?: string;
      percent: number;
      bytesDone: number;
      totalBytes: number;
      speed: number;
      currentPartition?: string;
    }) => void
  ): Promise<{ ok: boolean; bytesWritten?: number; error?: string; warnings?: string[] }>;
}

/**
 * Exit code that means "the user asked for a command prompt". The recovery
 * media's restore.cmd sees it, opens a shell, and loops back to the menu when
 * that shell exits. Doing it in batch rather than spawning a child from here
 * keeps the two processes off the same console handle: node has fully exited
 * before the shell starts, so nothing can swallow what the user types.
 */
export const SHELL_EXIT_CODE = 90;

export type RecoveryChoice = 'check' | 'restore' | 'backup' | 'shell' | 'reboot' | 'shutdown' | 'exit';

/** What the machine looks like, for the menu header and the read-only check. */
export interface RecoveryMenuStatus {
  opbsVersion: string;
  disks: Array<{ index: number; model: string; size: number; partitions: number }>;
  imagesFound: number;
}

export interface RecoveryMenuDeps {
  /** Read-only summary of this machine. Omitted in tests and when unavailable. */
  collectStatus?: () => Promise<RecoveryMenuStatus | null>;
  /** Read-only listing of disks and their partitions. */
  listPartitions?: (diskIndex: number) => Promise<Array<{ partitionIndex: number; size: number; driveLetter?: string }>>;
  /** Read-only scan for backup images on attached drives. */
  scanImages?: () => Array<WizardImage>;
}

function formatSize(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value >= 100 || unit === 0 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}

/**
 * The first screen of the recovery media.
 *
 * It now opens with what this machine actually is before asking for a
 * decision. A user at this screen has a machine that will not start; being
 * told "1 disk, 4 partitions, 2 images found" before being asked to choose is
 * the difference between a tool that seems to know where it is and one that
 * does not (WinRE-Manager's menu does this, and it is why it feels calm).
 */
export async function runRecoveryMenu(
  io: WizardIO,
  opts?: { style?: Style; deps?: RecoveryMenuDeps }
): Promise<RecoveryChoice> {
  const style = opts?.style ?? createStyle();

  let status: RecoveryMenuStatus | null;
  try {
    status = (await opts?.deps?.collectStatus?.()) ?? null;
  } catch {
    status = null;
  }

  if (status) {
    io.print(style.dim('------------------------------------------------'));
    io.print(`  ${style.bold('OPBS Recovery')}  ${style.dim(`v${status.opbsVersion}`)}`);
    io.print(
      `  ${status.disks.length} disk${status.disks.length === 1 ? '' : 's'}` +
        `${status.disks.length > 0 ? ` (${status.disks.map((d) => `${d.model || 'disk'} ${formatSize(d.size)}`).join(', ')})` : ''}`
    );
    io.print(
      `  ${status.imagesFound} backup image${status.imagesFound === 1 ? '' : 's'} found on attached drives` +
        `${status.imagesFound === 0 ? style.amber('  - none yet') : ''}`
    );
    io.print(style.dim('------------------------------------------------'));
  }

  io.print();
  io.print(style.bold('What would you like to do?'));
  io.print(`  [${style.cyan('0')}] Check this machine  ${style.dim('(read-only: disks, partitions, images)')}`);
  io.print(`  [${style.cyan('1')}] Restore this machine from a backup image`);
  io.print(`  [${style.cyan('2')}] Back up this machine ${style.dim('(save an image before reinstalling)')}`);
  io.print(`  [${style.cyan('3')}] Command prompt  ${style.dim('(type  exit  to come back to this menu)')}`);
  io.print(`  [${style.cyan('4')}] Reboot`);
  io.print(`  [${style.cyan('5')}] Shut down`);
  io.print(`  [${style.dim('q')}] Quit to a command prompt without the menu`);
  for (;;) {
    const answer = (await io.ask('Choice [0-5] > ')).trim().toLowerCase();
    if (answer === '0' || answer === 'check' || answer === 'c' || answer === 'status') return 'check';
    if (answer === '1' || answer === 'r' || answer === 'restore') return 'restore';
    if (answer === '2' || answer === 'b' || answer === 'backup') return 'backup';
    if (answer === '3' || answer === 'cmd' || answer === 'shell') return 'shell';
    if (answer === '4' || answer === 'reboot' || answer === 'restart') return 'reboot';
    if (answer === '5' || answer === 'shutdown' || answer === 'shut' || answer === 'off') return 'shutdown';
    if (answer === 'q' || answer === 'quit' || answer === 'exit') return 'exit';
    io.print(`  ${style.amber('Enter')} 0, 1, 2, 3, 4, 5 ${style.amber('or q.')}`);
  }
}

/**
 * Read-only report on this machine. Nothing here writes, locks or dismounts
 * anything — it exists so a user can see what the machine has before being
 * asked what to do with it, and so a support conversation can start from
 * facts rather than guesses.
 *
 * Modelled on the "test harness" idea from WinRE-Manager: every destructive
 * flow should have a read-only equivalent that runs first.
 */
export async function runMachineCheck(
  io: WizardIO,
  deps: RecoveryMenuDeps,
  style: Style = createStyle()
): Promise<void> {
  io.print();
  io.print(style.bold('Checking this machine (nothing is changed)'));
  io.print(style.dim('------------------------------------------------'));

  let status: RecoveryMenuStatus | null;
  try {
    status = (await deps.collectStatus?.()) ?? null;
  } catch {
    status = null;
  }

  if (status) {
    io.print(`  OPBS version : ${status.opbsVersion}`);
    io.print(`  Disks        : ${status.disks.length}`);
    io.print(`  Images found : ${status.imagesFound}`);
    io.print();
  }

  if (deps.listPartitions && status) {
    for (const disk of status.disks) {
      io.print(`  ${style.bold(`Disk ${disk.index}`)}  ${disk.model || '(unknown model)'}  ${formatSize(disk.size)}`);
      try {
        const parts = await deps.listPartitions(disk.index);
        if (parts.length === 0) {
          io.print(`      ${style.dim('(no partitions readable)')}`);
        }
        for (const p of parts) {
          const where = p.driveLetter ? ` -> ${p.driveLetter}` : '';
          io.print(`      partition ${p.partitionIndex}  ${formatSize(p.size)}${where}`);
        }
      } catch (error) {
        io.print(`      ${style.amber('could not read partitions')}: ${error instanceof Error ? error.message : error}`);
      }
      io.print();
    }
  }

  if (deps.scanImages) {
    let images: WizardImage[];
    try {
      images = deps.scanImages();
    } catch {
      images = [];
    }
    if (images.length === 0) {
      io.print(`  ${style.amber('No backup images found')} on the attached drives.`);
      io.print(`  ${style.dim('If your backup is on a drive that is not plugged in, plug it in and check again.')}`);
    } else {
      io.print(`  ${style.green(`Found ${images.length} backup image${images.length === 1 ? '' : 's'}:`)}`);
      for (const image of images.slice(0, 20)) {
        const kind = image.incremental === true ? 'delta' : image.incremental === false ? 'full' : 'image';
        const enc = image.encrypted ? ', encrypted' : '';
        io.print(`      ${image.path}  ${style.dim(`(${kind}, ${formatSize(image.size)}${enc})`)}`);
      }
      if (images.length > 20) {
        io.print(`      ${style.dim(`... and ${images.length - 20} more`)}`);
      }
    }
    io.print();
  }

  io.print(style.dim('Nothing was changed. Choose 1 to restore, 2 to back up.'));
}

/**
 * Confirm a power action, and give the user a chance to pull the recovery
 * media out first: rebooting with the stick still inserted just boots Windows
 * PE again, which is the loop the tester was trying to escape by closing the
 * console (field report 2026-11-01).
 */
export async function askPowerNow(io: WizardIO, action: 'reboot' | 'shutdown'): Promise<boolean> {
  io.print();
  if (action === 'reboot') {
    io.print('  Remove the recovery media before the machine restarts, or it boots');
    io.print('  straight back into Windows PE.');
  }
  const verb = action === 'reboot' ? 'reboot' : 'shut down';
  const answer = (await io.ask(`  Press Enter to ${verb} now (q to stay here) > `)).trim().toLowerCase();
  return answer !== 'q';
}

/**
 * Preflight BitLocker before a no-VSS volume read.
 *
 * WinPE has no VSS, so the only safe way to capture an encrypted Windows
 * volume is to unlock it first and read the volume device (plaintext) rather
 * than the physical disk (ciphertext). `manage-bde -status` supplies the lock
 * state and conversion state; a locked volume gets one recovery-password
 * prompt, handled by the existing unlock tool. No password is printed or
 * stored by the wizard.
 */
async function preflightUnlockedVolumeCapture(
  io: WizardIO,
  deps: BackupWizardDeps,
  style: Style
): Promise<boolean> {
  io.print();
  io.print('  Checking BitLocker before reading unlocked volumes...');
  let status: WizardBitlockerStatus;
  try {
    status = await deps.getBitlockerStatus!();
  } catch (error) {
    io.print(`  ${style.red('Preflight FAILED')}: ${errMsg(error)}`);
    io.print('  Nothing was written. The backup cannot safely continue without BitLocker status.');
    return false;
  }
  if (!status.ok) {
    io.print(`  ${style.red('Preflight FAILED')}: ${status.error ?? 'BitLocker status is unavailable.'}`);
    io.print('  Nothing was written. Unlock BitLocker manually or use a normal VSS backup.');
    return false;
  }

  const midConversion = status.volumes.filter((v) =>
    /InProgress|Paused/i.test(v.conversion ?? '')
  );
  if (midConversion.length > 0) {
    io.print(
      `  ${style.red('Preflight FAILED')}: encryption or decryption is ${midConversion
        .map((v) => `${v.letter}: (${v.conversion})`)
        .join(', ')}.`
    );
    io.print('  Nothing was written. Wait for conversion to finish and run the backup again.');
    return false;
  }

  for (const volume of status.volumes.filter((v) => v.locked)) {
    io.print(`  ${style.amber(`${volume.letter}: is locked`)}${volume.volumeType ? ` [${volume.volumeType}]` : ''}.`);
    if (volume.hasRecoveryProtector === false) {
      io.print(
        `  ${style.red('Preflight FAILED')}: ${volume.letter}: has no recovery-password protector, ` +
          'so the wizard cannot unlock it here.'
      );
      io.print('  Nothing was written. Unlock the volume before starting this backup.');
      return false;
    }
    if (!deps.unlockBitlocker) {
      io.print(`  ${style.red('Preflight FAILED')}: no unlock tool is available for ${volume.letter}:.`);
      return false;
    }

    let unlocked = false;
    for (let attempt = 0; attempt < 3 && !unlocked; attempt++) {
      const password = (await io.ask(`  Recovery password for ${volume.letter}: (q to cancel) > `)).trim();
      if (password.toLowerCase() === 'q') throw new AbortWizard();
      if (!password) {
        io.print('  Enter the 48-digit recovery password.');
        continue;
      }
      let error: string | undefined;
      try {
        const result = await deps.unlockBitlocker(volume.letter, password);
        unlocked = result.ok;
        error = result.error;
      } catch (err) {
        error = errMsg(err);
      }
      if (unlocked) {
        io.print(`  ${style.green(`${volume.letter}: unlocked`)}.`);
      } else {
        io.print(`  ${style.amber('Unlock failed')}${error ? `: ${error}` : ''}`);
      }
    }
    if (!unlocked) {
      io.print(`  ${style.red('Preflight FAILED')}: ${volume.letter}: could not be unlocked.`);
      io.print('  Nothing was written.');
      return false;
    }
  }

  if (status.volumes.length === 0) {
    io.print(`  ${style.dim('No BitLocker volumes were reported; continuing with volume reads.')}`);
  }
  return true;
}

/**
 * Guided backup for the recovery environment: pick a disk, pick somewhere to
 * write the image, confirm. Nothing on the source disk is touched — this is
 * for saving a machine before reinstalling it. Deliberately whole-disk by
 * default (a rescue medium should be hard to get wrong), with an explicit
 * partition list for the cases that need it.
 */
export async function runBackupWizard(
  io: WizardIO,
  deps: BackupWizardDeps,
  style: Style = createStyle()
): Promise<number> {
  try {
    io.print(style.dim('================================================'));
    io.print(`  ${style.bold('OPBS Recovery')} - back up this computer`);
    io.print(style.dim('================================================'));
    io.print();
    io.print('  Writes an image of a disk to another drive. Nothing on the source');
    io.print('  disk is changed - use this to save a machine before reinstalling.');

    // WinPE cannot create VSS snapshots. On boot media, read unlocked volume
    // devices instead; a raw disk read there would copy BitLocker ciphertext.
    // Linux never has a snapshot provider at all: capture live,
    // crash-consistently, and mark the image inconsistent.
    const linuxLive = deps.platform === 'linux';
    const readUnlockedVolumeNoVss = !linuxLive && deps.isWinPE?.() === true;
    if (linuxLive) {
      io.print();
      io.print(
        `  ${style.amber('Linux live capture')}: this platform has no VSS snapshot provider. ` +
          'Selected partitions are read live (crash-consistent, no guaranteed point in time) and the image is ' +
          'marked inconsistent in its header.'
      );
    } else if (readUnlockedVolumeNoVss) {
      io.print();
      io.print(
        `  ${style.amber('Recovery media mode')}: unlocked volumes will be read in decrypted form ` +
          'without VSS (no USN). These images have no guaranteed point in time.'
      );
    }

    // [1/3] what to back up -------------------------------------------------
    io.print();
    io.print('[1/3] What to back up');
    const disks = await deps.getDisks();
    if (disks.length === 0) {
      io.print('  No disks found.');
      return 1;
    }
    io.print('  Disks:');
    for (const d of disks) {
      const serial = d.serial ? `  ${d.serial}` : '';
      io.print(`    ${d.index}) ${fmtBytes(d.size).padEnd(10)} ${d.model}${serial}`);
    }
    let sourceDisk: WizardDisk | undefined;
    for (;;) {
      io.print();
      const raw = (await io.ask('Source disk > ')).trim();
      if (raw.toLowerCase() === 'q') throw new AbortWizard();
      sourceDisk = disks.find((d) => String(d.index) === raw);
      if (sourceDisk) break;
      io.print(`  Enter a disk number from this list (e.g. ${disks[0].index}).`);
    }

    const currentPartitions = await deps.getPartitions(sourceDisk.index);
    if (currentPartitions.length > 0) {
      io.print(`  Partitions on disk ${sourceDisk.index}:`);
      for (const part of currentPartitions) {
        const label = part.label ? `  "${part.label}"` : '';
        io.print(`    ${part.partitionIndex}) ${fmtBytes(part.size).padEnd(10)} ${part.fsType}${label}`);
      }
    }

    if (currentPartitions.length === 0) {
      io.print('  No partitions were found on the source disk.');
      return 1;
    }

    let sourcePartitions: number[];
    for (;;) {
      io.print();
      io.print('  Back up [w] whole disk (recommended), [p] specific partitions, or (q) quit.');
      const mode = (await io.ask('Mode > ')).trim().toLowerCase();
      if (mode === 'q') throw new AbortWizard();
      if (mode === '' || mode === 'w') {
        // buildJob rejects an empty selection on a physical disk. Fill it in
        // here so "whole disk" actually works from recovery media.
        sourcePartitions = currentPartitions.map((p) => p.partitionIndex);
        break;
      }
      const valid = currentPartitions.map((p) => p.partitionIndex);
      if (looksLikePartitionList(mode)) {
        sourcePartitions = await askPartitionList(io, valid, mode);
        break;
      }
      if (mode !== 'p') {
        io.print('  Enter w or p, or type the partition list directly (e.g. 0,1,2,3).');
        continue;
      }
      sourcePartitions = await askPartitionList(io, valid);
      break;
    }

    if (readUnlockedVolumeNoVss) {
      if (!deps.getBitlockerStatus) {
        io.print('  BitLocker status is unavailable; a no-VSS volume backup cannot be trusted.');
        return 1;
      }
      if (!(await preflightUnlockedVolumeCapture(io, deps, style))) return 1;
    }

    // [2/3] where to write it ------------------------------------------------
    io.print();
    io.print('[2/3] Where to write the image');
    let destination: BackupWizardDestination | undefined;
    const preset = deps.presetDestination?.trim();
    if (preset) {
      destination = { path: preset, label: preset, freeBytes: 0 };
      io.print(`  Destination: ${preset}`);
    } else {
      const destinations = await deps.listDestinations();
      if (destinations.length === 0) {
        io.print('  No destination volume found (plug in a USB drive or another disk).');
        return 1;
      }
      io.print('  Destinations:');
      destinations.forEach((d, i) => {
        io.print(`    ${i}) ${d.label}  ${fmtBytes(d.freeBytes)} free`);
      });
      for (;;) {
        io.print();
        const raw = (await io.ask('Destination > ')).trim();
        if (raw.toLowerCase() === 'q') throw new AbortWizard();
        destination = destinations[Number(raw)];
        if (destination && Number.isInteger(Number(raw))) break;
        io.print(`  Enter a number from 0 to ${destinations.length - 1}.`);
      }
    }

    // [3/3] options ----------------------------------------------------------
    io.print();
    io.print('[3/3] Options');
    let compressionLevel = 1;
    for (;;) {
      const raw = (await io.ask('  Compression level 0-3 (1 = fast, 2 = smaller) [1] > ')).trim();
      if (raw.toLowerCase() === 'q') throw new AbortWizard();
      if (raw === '') break;
      const n = Number(raw);
      if (Number.isInteger(n) && n >= 0 && n <= 3) {
        compressionLevel = n;
        break;
      }
      io.print('  Enter 0, 1, 2 or 3.');
    }
    const verificationEnabled = await askYesNo(io, '  Verify the image after writing? [Y/n] > ', true);
    const usedBlocksOnly = await askYesNo(io, '  Back up only used blocks (faster, smaller image)? [Y/n] > ', true);

    // [4/4] review -----------------------------------------------------------
    io.print();
    io.print('[4/4] Review and confirm');
    io.print(`  Source : disk ${sourceDisk.index} - ${sourceDisk.model} (${fmtBytes(sourceDisk.size)})`);
    io.print(`           ${sourcePartitions.length ? `partitions ${sourcePartitions.join(', ')}` : 'whole disk (all partitions)'}`);
    io.print(`  Target : ${destination.label} (${fmtBytes(destination.freeBytes)} free)`);
    io.print(`  Verify : ${verificationEnabled ? 'yes' : 'no'}   Used blocks only: ${usedBlocksOnly ? 'yes' : 'no'}`);
    io.print(
      `  Capture: ${
        readUnlockedVolumeNoVss
          ? 'unlocked volume devices, no VSS (no point in time)'
          : linuxLive
            ? 'live, crash-consistent (no VSS; no guaranteed point in time)'
            : 'standard VSS snapshot path'
      }`
    );
    io.print();
    io.print(`  ${style.amber('Type BACKUP to start, anything else to cancel.')}`);
    const confirm = (await io.ask('Confirm > ')).trim();
    if (confirm !== 'BACKUP') {
      io.print('  Cancelled - nothing was written.');
      return 1;
    }

    io.print();
    io.print('  Starting backup - do not power off this machine.');
    const result = await deps.execute(
      {
        sourceDiskIndex: sourceDisk.index,
        sourcePartitions,
        destinationPath: destination.path,
        compressionLevel,
        verificationEnabled,
        usedBlocksOnly,
        readUnlockedVolumeNoVss,
        ...(linuxLive ? { allowInconsistentCapture: true } : {})
      },
      (p) => {
        const pct = Number.isFinite(p.percent) ? p.percent.toFixed(0) : '0';
        io.write(
          `\r  [${p.phase || 'working'}] ${pct}%  ${p.currentPartition || ''}  ` +
            `${fmtBytes(p.bytesDone)} at ${fmtBytes(p.speed)}/s     `
        );
      }
    );
    io.print('');
    if (!result.ok) {
      io.print(`  ${style.red('Backup FAILED')}: ${result.error ?? 'unknown error'}`);
      return 1;
    }
    io.print(`  ${style.green('Backup complete')} (${result.bytesWritten ? fmtBytes(result.bytesWritten) : 'written'}).`);
    for (const warning of result.warnings ?? []) {
      io.print(`  ${style.amber('warning')}: ${warning}`);
    }
    io.print(`  The image is in ${destination.path}.`);
    return 0;
  } catch (error) {
    if (error instanceof AbortWizard) {
      io.print(`  ${style.green('Cancelled')} - nothing was written.`);
      return 1;
    }
    io.print(`  ${style.red('Backup failed')}: ${errMsg(error)}`);
    return 1;
  }
}

async function askYesNo(io: WizardIO, prompt: string, def: boolean): Promise<boolean> {
  for (;;) {
    const input = (await io.ask(prompt)).trim().toLowerCase();
    if (input === 'q') throw new AbortWizard();
    if (input === '') return def;
    if (input === 'y' || input === 'yes') return true;
    if (input === 'n' || input === 'no') return false;
    io.print('  Enter y or n.');
  }
}

/**
 * Real console-backed WizardIO.
 *
 * Lines are queued by a persistent 'line' listener instead of readline's
 * question(): input that arrives while the wizard is busy (drive scan, or a
 * piped/automated session) used to be dropped, and a pending question never
 * settled when stdin closed — which made the process exit 0 with no restore
 * done. With the queue, buffered lines are drained first, and only a truly
 * closed console rejects the prompt.
 */
export function createConsoleIO(): WizardIO {
  const rl = createInterface({ input: process.stdin, terminal: false });
  const queue: string[] = [];
  let settle: { resolve: (line: string) => void; reject: (error: Error) => void } | null = null;
  let closed = false;

  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (settle) {
      const pending = settle;
      settle = null;
      pending.resolve(trimmed);
    } else {
      queue.push(trimmed);
    }
  });
  rl.on('close', () => {
    closed = true;
    if (settle) {
      const pending = settle;
      settle = null;
      pending.reject(new Error('console input closed'));
    }
  });

  return {
    print: (line = '') => {
      process.stdout.write(line + '\r\n');
    },
    write: (text) => {
      process.stdout.write(text);
    },
    ask: async (prompt) => {
      process.stdout.write(prompt);
      if (queue.length > 0) {
        return queue.shift() as string;
      }
      if (closed) {
        throw new Error('console input closed');
      }
      return new Promise<string>((resolve, reject) => {
        settle = { resolve, reject };
      });
    },
    close: () => {
      rl.close();
    }
  };
}
