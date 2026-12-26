import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { psQuote, runElevatedPowerShell as runPowershell } from './elevated';
import { locateAdk, peArchForProcess, PeArch } from './adk';
import { nodeRuntimeDir } from './node-install';
import { usbTargetGuard, usbSizeGuard, dualPartitionGuard, listMediaDrives, protectedDriveLetters } from './media-drives';
import { logger } from './logger';

/**
 * WinPE recovery media builder.
 *
 * Creates a bootable OPBS recovery ISO (or USB key) carrying:
 *   - a stock Node.js runtime + the compiled CLI/dist tree,
 *   - the native disk-addon (kept at the relative path native-loader expects),
 *   - winpe-entry.js (headless runCli entry) + restore.cmd / example config,
 *   - a startnet.cmd injected into the WinPE boot.wim that launches restore.cmd.
 *
 * The heavy ADK steps (copype, DISM mount/commit, MakeWinPEMedia) run in a
 * single elevated PowerShell so the whole build needs one UAC confirmation.
 */

export const PE_ARCH_DEFAULT = peArchForProcess();

export interface MediaCreateOptions {
  arch?: PeArch;
  /** iso => produce a .iso file; usb => write to a removable drive letter. */
  format: 'iso' | 'usb';
  /** ISO output path, or USB drive letter (e.g. 'E'). */
  output: string;
  /** Override the ADK kit root when it is not at the default location. */
  adkRoot?: string;
  /** Override the bundled Node.exe (default: the running Node installation). */
  nodeExe?: string;
  /** Compiled main JS tree (defaults to <repo>/dist). */
  distDir?: string;
  /** Compiled native addon (defaults to <repo>/src/native/build/Release). */
  nativeNode?: string;
  /** A restore config (JSON) to pre-seed onto the media as OPBS-restore.json,
   *  so restore.cmd runs it automatically instead of prompting. */
  restoreConfig?: string;
  /** Fleet machine check-in settings (JSON: server, token/tokenFile, machineId)
   *  staged as OPBS-fleet-restore.json; restore.cmd then runs
   *  `fleet restore run --settings ... --elevated --yes` instead of a static config. */
  fleetRestoreConfig?: string;
  /** Required for USB output (destroys the target drive contents). */
  yesForUsb?: boolean;
  /** Third-party driver directories to inject into the boot.wim via DISM
   *  (/Add-Driver /Recurse) before the media image is finalized. */
  drivers?: string[];
  /** Optional driver folder copied onto the recovery media as
   *  `OPBS-Drivers\\` (for ReDeploy-style post-restore hardware adaptation).
   *  This is separate from `drivers`, which injects into WinPE itself. */
  driverFolder?: string;
  /**
   * Dual-partition USB (opt-in): repartition the stick as a small FAT32 boot
   * partition plus an NTFS data partition on the rest of it. Boot works the
   * same way (UEFI + BIOS), but backup images larger than FAT32's 4 GiB
   * file-size limit can live on the media. The default stays the single
   * FAT32 partition MakeWinPEMedia produces.
   */
  dualPartition?: boolean;
  /** Boot partition size in MiB for `dualPartition` (default 2048). */
  bootSizeMb?: number;
  /** Files/directories copied onto the NTFS data partition after the build. */
  copyToData?: string[];
  /** Linux: source rescue ISO to write to the USB device (`--iso`). */
  sourceIso?: string;
  /**
   * Linux only: opt-in exFAT data partition in the trailing USB space after
   * the rescue ISO (`--data-partition`). The rescue console mounts it like
   * any attached drive, so images and OPBS-Images travel on the same stick.
   */
  dataPartition?: boolean;
  /** Linux: run the write in this process (CLI already root) instead of
   *  launching the elevated GUI helper. */
  directWrite?: boolean;
  /** Stage the payload + build script only; do NOT spawn the elevated ADK
   *  step. Useful in CI or shells that cannot raise UAC: run the returned
   *  `scriptPath` from an already-elevated PowerShell. */
  scriptOnly?: boolean;
  /** Receives human-readable build steps as the elevated script progresses
   *  (streamed from <work>/progress.txt by the main process). */
  onProgress?: (message: string) => void;
}

export interface MediaCreateResult {
  ok: boolean;
  format: 'iso' | 'usb';
  output: string;
  arch: PeArch;
  sizeBytes?: number;
  /** Present when `scriptOnly` was requested: run this from an elevated PowerShell. */
  scriptPath?: string;
  /** Dual-partition USB: the letters Windows assigned to the two partitions. */
  bootLetter?: string;
  dataLetter?: string;
  /** Linux ISO-to-USB: the source ISO that was written. */
  isoPath?: string;
  /** Linux ISO-to-USB: the written bytes were read back and matched. */
  verified?: boolean;
  /** Linux ISO-to-USB: optional exFAT data partition was added. */
  dataPartition?: boolean;
  dataPartitionDevice?: string;
  dataPartitionSizeBytes?: number;
  error?: string;
}

/** A file to stage relative to the OPBS payload root. */
export interface PayloadItem {
  from: string;
  /** Relative destination under <stage>/media/OPBS. */
  to: string;
}

/**
 * Copy payload sources into `payloadDir` as real files BEFORE the elevated
 * script is written. The packaged app resolves payload paths inside
 * `app.asar`, which Electron's fs can read but the elevated PowerShell (.NET)
 * cannot — a script referencing `app.asar\...` crashes on its first Copy-Item
 * and never writes its result.json. Staging first keeps every source real.
 */
/**
 * Copy a file or directory tree from either the real filesystem or inside
 * `app.asar`. Node's `fs.cpSync`/`fs.copyFileSync` are NOT patched for
 * archive paths: `cpSync` walks the source with `opendir`, which Electron
 * does not implement inside an asar, so it throws ENOENT. Electron's
 * `readdirSync`/`statSync`/`readFileSync` ARE patched and read straight
 * through the archive, so archive sources are walked manually with those.
 */
export function copyPath(src: string, dest: string): void {
  const inAsar = src.includes('app.asar' + path.sep);
  if (!inAsar) {
    const stat = fs.statSync(src);
    if (stat.isDirectory()) {
      fs.cpSync(src, dest, { recursive: true });
    } else {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(src, dest);
    }
    return;
  }
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      const child = src.endsWith(path.sep) ? src + entry : src + path.sep + entry;
      copyPath(child, path.join(dest, entry));
    }
    return;
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, fs.readFileSync(src));
}

export function stagePayloadFiles(payloadCopies: PayloadItem[], payloadDir: string): PayloadItem[] {
  fs.mkdirSync(payloadDir, { recursive: true });
  return payloadCopies.map((item, index) => {
    const stagedFrom = path.join(payloadDir, `${index}-${path.basename(item.from)}`);
    copyPath(item.from, stagedFrom);
    return { from: stagedFrom, to: item.to };
  });
}

/** Last `maxBytes` of a log file (for error messages), or null if unreadable. */
export function readLogTail(file: string, maxBytes = 2000): string | null {
  try {
    if (!fs.existsSync(file)) return null;
    const size = fs.statSync(file).size;
    if (size === 0) return null;
    const length = Math.min(maxBytes, size);
    const buffer = Buffer.alloc(length);
    const fd = fs.openSync(file, 'r');
    try {
      fs.readSync(fd, buffer, 0, length, size - length);
    } finally {
      fs.closeSync(fd);
    }
    const text = buffer.toString('utf8').trim();
    return text.length > 0 ? text : null;
  } catch {
    return null;
  }
}

/**
 * Explain a completed elevation that produced no result.json: exit code 5 is
 * the wrapper's own "elevation failed" sentinel, anything else means the
 * elevated script crashed (include its captured output when available).
 */
export function elevatedNoResultError(exitCode: number, work: string, script: string, logTail: string | null): string {
  const cause =
    exitCode === 5
      ? 'the UAC prompt was declined or never appeared'
      : 'the elevated script failed before writing result.json';
  // Keep the message readable: only the last bit of output, where the error is.
  const trimmed = logTail && logTail.length > 600 ? `…${logTail.slice(-600)}` : logTail;
  const tail = trimmed ? ` — script output: ${trimmed}` : '';
  return (
    `Elevated ADK step did not produce a result (exit code ${exitCode}: ${cause})${tail}. ` +
    `Work kept at ${work} (run ${script} from an elevated PowerShell to retry).`
  );
}

/**
 * Resolve a stock Node.exe to bundle. Preference order: the portable runtime
 * installed by `installNodeRuntime()` (version-pinned, per-user, silent),
 * then PATH/env candidates. Never returns a path inside the app.
 *
 * `runtimeDir` is injectable so tests can point at a fake node.exe.
 */
export function resolveNodeExe(explicit?: string, runtimeDir: string | null = nodeRuntimeDir()): string | null {
  const seen = (candidate: string): boolean => {
    if (!candidate) return false;
    return /node(\.exe)?$/i.test(path.basename(candidate)) && fs.existsSync(candidate);
  };
  if (explicit) return seen(explicit) ? explicit : null;

  const candidates: string[] = [];
  if (process.env.npm_node_execpath) candidates.push(process.env.npm_node_execpath);
  if (seen(process.execPath)) candidates.unshift(process.execPath);

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const out = require('child_process').execFileSync('node', ['-p', 'process.execPath'], {
      encoding: 'utf8',
      windowsHide: true
    });
    const reported = out.trim();
    if (seen(reported)) candidates.unshift(reported);
  } catch {
    /* fall through */
  }

  // Portable OPBS-managed runtime wins over system installs (version-pinned).
  if (runtimeDir) candidates.unshift(path.join(runtimeDir, 'node.exe'));

  for (const pf of [process.env.ProgramFiles, process.env['ProgramFiles(x86)']]) {
    if (pf) candidates.push(path.join(pf, 'nodejs', 'node.exe'));
  }
  return candidates.find(seen) ?? null;
}

export function resolveDistDir(explicit?: string): string {
  return explicit ?? path.resolve(__dirname, '../../dist');
}

export function resolveNativeNode(explicit?: string): string {
  return explicit ?? path.resolve(__dirname, '../../src/native/build/Release/opbs_native.node');
}

/** Resolve the source folders of the runtime-only npm packages (pure JS). */
export function resolveBundleNodeModules(packages: string[]): Array<{ name: string; dir: string }> {
  return packages.map((pkg) => {
    const pkgName = pkg.split('/')[0];
    try {
      const entry = require.resolve(pkg);
      let dir = path.dirname(entry);
      while (dir !== path.dirname(dir)) {
        const pkgJson = path.join(dir, 'package.json');
        try {
          if (JSON.parse(fs.readFileSync(pkgJson, 'utf-8')).name === pkg) {
            return { name: pkgName, dir: realDir(dir) };
          }
        } catch {
          /* keep climbing */
        }
        dir = path.dirname(dir);
      }
      return { name: pkgName, dir: '' };
    } catch {
      return { name: pkgName, dir: '' };
    }
  });
}

/**
 * require.resolve() returns paths inside app.asar when the app is
 * packaged, but those are not real directories (opendir/readdir fail).
 * asarUnpack populates the sibling app.asar.unpacked directory, so map
 * the asar path to the corresponding unpacked path.
 */
function realDir(dir: string): string {
  const unpacked = dir.replace('app.asar', 'app.asar.unpacked');
  return fs.existsSync(unpacked) ? unpacked : dir;
}

export function planPayloadCopies(options: {
  nodeExe: string;
  distDir: string;
  nativeNode: string;
  nodeModules: Array<{ name: string; dir: string }>;
}): PayloadItem[] {
  const items: PayloadItem[] = [];
  for (const mod of options.nodeModules) {
    if (mod.dir) {
      items.push({ from: mod.dir, to: `node_modules/${mod.name}` });
    }
  }
  items.push({
    from: options.nativeNode,
    to: path.join('src', 'native', 'build', 'Release', path.basename(options.nativeNode))
  });
  items.push({ from: options.distDir, to: 'dist' });
  items.push({ from: options.nodeExe, to: 'node.exe' });
  return items;
}

/**
 * If a restore config is supplied, stage it as `OPBS-restore.json` in the
 * payload root so `restore.cmd` runs it automatically instead of prompting.
 * Returns null when no config was requested.
 */
export function planRestoreConfigCopy(restoreConfig?: string): PayloadItem | null {
  if (!restoreConfig) return null;
  return { from: restoreConfig, to: 'OPBS-restore.json' };
}

/**
 * Stage a fleet restore settings file as `OPBS-fleet-restore.json` in the
 * payload root so restore.cmd fetches this machine's approved fleet assignment
 * and runs it (instead of a static OPBS-restore.json config).
 */
export function planFleetRestoreConfigCopy(fleetRestoreConfig?: string): PayloadItem | null {
  if (!fleetRestoreConfig) return null;
  return { from: fleetRestoreConfig, to: 'OPBS-fleet-restore.json' };
}

/** Files written into the OPBS payload root from embedded templates. */
export interface PayloadTextFile {
  name: string;
  content: string;
}

export function buildStartnetCmd(): string {
  return [
    '@echo off',
    'title OPBS Recovery',
    'mode con cols=100 lines=40',
    // node.js (OpenSSL 3) fatals at startup when OPENSSL_CONF points at an
    // unreadable path — before any of our code runs. An EMPTY value is the
    // documented "skip config loading" switch, so neutralize it for every
    // node.exe spawned from this console (restore.cmd, manual Shift+F10 use).
    'set "OPENSSL_CONF="',
    'echo.',
    'echo  Starting OPBS Recovery Media, please wait...',
    'call wpeinit',
    '',
    'set OPBS_ROOT=',
    'for %%D in (C D E F G H I J K L M N O P Q R S T U V W X Y Z) do (',
    '  if not defined OPBS_ROOT if exist "%%D:\\OPBS\\node.exe" set OPBS_ROOT=%%D:\\OPBS',
    ')',
    'if defined OPBS_ROOT goto :found',
    'timeout /t 8 /nobreak >nul',
    'for %%D in (C D E F G H I J K L M N O P Q R S T U V W X Y Z) do (',
    '  if not defined OPBS_ROOT if exist "%%D:\\OPBS\\node.exe" set OPBS_ROOT=%%D:\\OPBS',
    ')',
    'if not defined OPBS_ROOT goto :notfound',
    ':found',
    'cd /d "%OPBS_ROOT%"',
    // `call` keeps the flow in THIS console. `start "%OPBS_ROOT%\restore.cmd"`
    // would parse the quoted path as the window TITLE (classic cmd gotcha)
    // and open a bare second prompt — restore.cmd never ran, so no wizard.
    'call "%OPBS_ROOT%\\restore.cmd"',
    // Leave a shell instead of exiting: when winpeshl's command finishes the
    // console closes and the machine sits on a black screen with no way to
    // open one (Shift+F10 is a Windows Setup gesture, not a WinPE one). A
    // recovery stick owes the user a prompt for test-vhd.cmd, diskpart or
    // copying files out.
    'echo.',
    'echo  OPBS is finished. This prompt stays open for manual recovery work',
    'echo  (diskpart, copying files out). Run  restore.cmd  to open the menu',
    'echo  again, or  wpeutil reboot  /  wpeutil shutdown  to leave Windows PE.',
    'cmd /k',
    ':notfound',
    'echo.',
    'echo  ERROR: OPBS payload not found on this media.',
    'echo  Burn/copy the ISO and boot it again, or mount the added drive.',
    'echo  This prompt stays open so you can look around.',
    'cmd /k'
  ].join('\r\n');
}

export function buildRestoreCmd(): string {
  return [
    '@echo off',
    'setlocal EnableDelayedExpansion',
    'title OPBS Restore',
    'mode con cols=100 lines=40',
    // See buildStartnetCmd: a bad OPENSSL_CONF makes node.exe exit fatally
    // before running winpe-entry.js (this also covers double-click runs on a
    // normal Windows where some installer left a stale OPENSSL_CONF behind).
    'set "OPENSSL_CONF="',
    // Marks this console as the recovery media, so the menu knows a batch
    // script is waiting to hand a shell to and loop back afterwards.
    'set "OPBS_WINPE=1"',
    'cd /d "%~dp0"',
    'echo =============================================================',
    'echo  OPBS - Open Pickle Backup System by RHITCS - Recovery Media',
    'echo =============================================================',
    'echo.',
    'set "CFG="',
    'if exist "%~dp0OPBS-restore.json" set CFG=%~dp0OPBS-restore.json',
    'if defined CFG goto :run',
    'if exist "%~dp0OPBS-fleet-restore.json" goto :fleet',
    'echo  No restore config is staged on this media.',
    'echo  Starting the recovery menu (restore / backup / command prompt / reboot / shut down)...',
    'echo.',
    // Node exits with SHELL_EXIT_CODE (90) when the user picks "Command
    // prompt". Opening the shell here, after node is gone, means the two
    // never share a console handle - and `exit` in the shell loops back to
    // the menu instead of ending the tool (field report 2026-11-01: closing
    // the console was the only obvious way out, and that dropped the machine
    // into Windows repair mode).
    ':wizard',
    '"%~dp0node.exe" "%~dp0winpe-entry.js" wizard',
    'set RC=%ERRORLEVEL%',
    'if "%RC%"=="90" goto :shell',
    'echo.',
    'if not "%RC%"=="0" (',
    '  echo  The wizard ended with code %RC%.',
    '  pause',
    '  exit /b %RC%',
    ')',
    // No pause here: the menu loops, so reaching this point means the user
    // typed q on purpose. A "Press any key" after a deliberate quit is noise.
    'endlocal',
    'exit /b 0',
    ':shell',
    'echo.',
    'echo  Type  exit  to come back to the OPBS menu.',
    'cmd',
    'goto :wizard',
    ':fleet',
    '"%~dp0node.exe" "%~dp0winpe-entry.js" fleet restore run --settings "%~dp0OPBS-fleet-restore.json" --elevated --yes',
    'set RC=%ERRORLEVEL%',
    'echo.',
    'if not "%RC%"=="0" (',
    '  echo  Fleet restore finished with error code %RC%.',
    '  pause',
    '  exit /b %RC%',
    ')',
    'echo  Fleet restore completed successfully.',
    'pause',
    'endlocal',
    'exit /b 0',
    ':run',
    '"%~dp0node.exe" "%~dp0winpe-entry.js" restore "%CFG%" --elevated',
    'set RC=%ERRORLEVEL%',
    'echo.',
    'if not "%RC%"=="0" (',
    '  echo  Restore finished with error code %RC%.',
    '  pause',
    '  exit /b %RC%',
    ')',
    'echo  Restore completed successfully.',
    'pause',
    'endlocal'
  ].join('\r\n');
}

export function buildExampleRestoreConfig(): string {
  return JSON.stringify(
    {
      imagePath: 'D:\\backups\\system.opbs',
      targetDiskIndex: 0,
      targetPartitions: [0, 1],
      passphrase: '',
      verifyBeforeWrite: true
    },
    null,
    2
  );
}

export function buildReadme(): string {
  return [
    'OPBS Recovery Media',
    '===================',
    '',
    'This media boots into Windows PE and restores an OPBS .opbs backup image',
    'to a selected disk using the headless OPBS CLI.',
    '',
    'How to restore',
    '--------------',
    '1. Boot this media on the target machine.',
    '2. The interactive recovery menu starts automatically:',
    '     [1] Restore this machine from a backup image',
    '     [2] Back up this machine (save an image before reinstalling)',
    '     [3] Command prompt  (type  exit  to come back to the menu)',
    '     [4] Reboot',
    '     [5] Shut down',
    '   Restore scans the drives for .opbs images, lets you pick the image,',
    '   target disk and partitions, runs a preflight check (no writes), asks',
    '   you to type RESTORE, and then restores with a live progress line.',
    '   Inside WinPE it also offers ReDeploy-style hardware adaptation: driver',
    '   injection from a folder/file (defaults to ..\\OPBS-Drivers next to this',
    '   OPBS folder when present), with optional boot-service repair, PnP reset,',
    '   bcdboot refresh and explicit unsigned-driver opt-in.',
    '   (If OPBS-restore.json is staged on the media, that config runs',
    '   directly instead of the menu. If OPBS-fleet-restore.json is staged,',
    '   the CLI asks the fleet server for this machine\'s approved restore',
    '   assignment and runs it automatically. Fleet settings file fields:',
    '   server, token? or tokenFile?, machineId?.)',
    '   Every action returns to the menu, so nothing here is a dead end.',
    '3. Headless / scripted:  node.exe winpe-entry.js restore <config> --elevated',
    '',
    'The restore config fields (sourceImagePath / destinationDiskIndex are',
    'accepted as aliases for imagePath / targetDiskIndex):',
    '   imagePath          : the .opbs image to restore',
    '   targetDiskIndex    : target physical disk (list with the disks command)',
    '   targetVirtualDisk  : {path, virtualSize, type} to restore into a .vhd/.vhdx',
    '                        instead of a physical disk (replaces targetDiskIndex)',
    '   targetPartitions   : partition indexes to restore (0 = whole disk)',
    '   passphrase         : passphrase for encrypted images (leave empty if none)',
    '   hardwareAdapt      : optional ReDeploy-style offline Windows driver',
    '                        injection after the restore, e.g.',
    '                        {"driverPaths": ["..\\\\OPBS-Drivers"],',
    '                         "repairBootCriticalServices": true,',
    '                         "refreshBootFiles": true}',
    '                        (relative paths resolve from this OPBS folder; the',
    '                        media wizard prompts for the same options, and',
    '                        media create --driver-folder copies OPBS-Drivers here)',
    '',
    'Dry-run the restore without writing anything (validates the image, the',
    'target disk size and the safety gates):',
    '   node.exe winpe-entry.js restore X:\\path\\restore.json --preflight',
    '',
    'Manual CLI usage (Shift+F10 console):',
    '   cd /d <media-drive>:\\OPBS',
    '   node.exe winpe-entry.js wizard',
    '   node.exe winpe-entry.js disks',
    '   node.exe winpe-entry.js restore X:\\path\\restore.json --elevated',
    '',
    'OPBS headless CLI embedded on this media.'
  ].join('\r\n');
}

export function payloadTextFiles(): PayloadTextFile[] {
  return [
    { name: 'restore.cmd', content: buildRestoreCmd() },
    { name: 'winpe-entry.js', content: buildWinpeEntry() },
    { name: 'OPBS-restore.example.json', content: buildExampleRestoreConfig() },
    {
      name: 'OPBS-fleet-restore.example.json',
      content: JSON.stringify(
        {
          server: 'http://fleet-host:8787',
          tokenFile: 'OPBS-fleet-token.txt',
          machineId: ''
        },
        null,
        2
      )
    },
    { name: 'README.txt', content: buildReadme() }
  ];
}

export function buildWinpeEntry(): string {
  return [
    "'use strict';",
    "const path = require('path');",
    "const { runCli } = require(path.join(__dirname, 'dist', 'cli', 'index.js'));",
    'runCli(process.argv.slice(2))',
    '  .then((code) => {',
    '    process.exitCode = code;',
    '    setTimeout(() => process.exit(code), 3000).unref();',
    '  })',
    '  .catch((error) => {',
    '    console.error(error instanceof Error ? error.stack : String(error));',
    '    process.exit(1);',
    '  });'
  ].join('\n');
}

function base64(value: string): string {
  return Buffer.from(value, 'utf-8').toString('base64');
}

/**
 * Default size of the FAT32 boot partition on a dual-partition stick. The
 * media itself is roughly 700 MB (boot.wim + the OPBS payload); 2 GiB leaves
 * room for injected drivers and future growth without wasting half of a
 * small stick, which the old 4 GiB default did (field report 2026-10-31).
 */
export const DUAL_BOOT_DEFAULT_MB = 2048;
/** Smallest boot partition that still holds a WinPE tree plus the payload. */
export const DUAL_BOOT_MIN_MB = 1024;
/** FAT32-formatable ceiling: Windows refuses larger FAT32 volumes. */
export const DUAL_BOOT_MAX_MB = 32 * 1024;
/**
 * Volume labels on the dual-partition stick. The boot partition is FAT32,
 * whose labels are capped at 11 characters (longer ones fail with VDS "The
 * label is illegal" — MakeWinPEMedia uses the short "WinPE" for the same
 * reason); the data partition is NTFS but keeps the same short style so both
 * are easy to spot in a drive picker.
 */
export const FAT32_BOOT_LABEL = 'OPBS-BOOT';
export const NTFS_DATA_LABEL = 'OPBS-DATA';

/**
 * Partitioning + copy steps for the opt-in dual-partition USB layout: a small
 * FAT32 boot partition (UEFI and BIOS both boot it) plus an NTFS data
 * partition on the rest of the stick, so backup images bigger than FAT32's
 * 4 GiB file-size limit can live on the recovery media.
 *
 * The stick is repartitioned destructively (`diskpart clean`), the built
 * WinPE tree is copied to the boot partition and made bootable with
 * `bootsect /nt60 ... /mbr`, and any `copyToData` items land in
 * `OPBS-Images` on the data partition. Returns the generated script lines;
 * they rely on `Fail-Media`/`Write-Step` from the caller and set
 * `$script:bootLetter` / `$script:dataLetter` for the final result. The
 * single-partition flow (MakeWinPEMedia) stays the default and never runs
 * this.
 */
export function buildDualPartitionLines(options: {
  /** `<stage>/media`: the built WinPE tree to copy to the boot partition. */
  mediaDir: string;
  /** The stick's drive letter as chosen by the user (re-used for boot). */
  targetLetter: string;
  bootSizeMb?: number;
  copyToData?: string[];
  /** ADK DandISetEnv.bat, so `bootsect` resolves on PATH. */
  adkDandISetEnv: string;
  /** Name of the diskpart script written next to the running script. */
  diskpartFileName?: string;
}): string[] {
  const requested = options.bootSizeMb ?? DUAL_BOOT_DEFAULT_MB;
  const bootSizeMb = Number.isFinite(requested)
    ? Math.min(DUAL_BOOT_MAX_MB, Math.max(DUAL_BOOT_MIN_MB, Math.round(requested)))
    : DUAL_BOOT_DEFAULT_MB;
  const letter = String(options.targetLetter ?? '').replace(/:$/, '').toUpperCase().slice(0, 1);
  const drive = `${letter}:`;
  const dpPath = `Join-Path $PSScriptRoot ${psQuote(options.diskpartFileName ?? 'diskpart.txt')}`;
  const lines: string[] = [];
  lines.push(`Write-Step 'Partitioning the USB drive (FAT32 boot + NTFS data)...'`);
  lines.push(`$letter = ${psQuote(letter)}`);
  lines.push(`$part = Get-Partition -DriveLetter $letter -ErrorAction SilentlyContinue`);
  lines.push(`if (-not $part) { Fail-Media ${psQuote(`Target drive ${drive} was not found`)} }`);
  lines.push(`$disk = $part | Get-Disk`);
  lines.push(
    `if ($disk.IsBoot -or $disk.IsSystem) { Fail-Media 'Refusing to repartition the disk Windows is running from' }`
  );
  lines.push(`$diskNum = [int]$disk.Number`);
  lines.push(`$dp = ${dpPath}`);
  // diskpart is the only tool that partitions AND formats in one pass; the
  // script is written to disk because quoting inside a here-string breaks on
  // `label="..."`.
  lines.push('@(');
  lines.push(`  ('select disk ' + $diskNum),`);
  lines.push(`  'clean',`);
  lines.push(`  'convert mbr',`);
  lines.push(`  ('create partition primary size=${bootSizeMb}'),`);
  lines.push(`  'active',`);
  // FAT volume labels are limited to 11 characters (VDS: "The label is
  // illegal") — the same reason MakeWinPEMedia uses the short "WinPE".
  lines.push(`  'format fs=fat32 quick label="${FAT32_BOOT_LABEL}"',`);
  lines.push(`  ('assign letter=${letter}'),`);
  lines.push(`  'create partition primary',`);
  lines.push(`  'format fs=ntfs quick label="${NTFS_DATA_LABEL}"',`);
  lines.push(`  'assign'`);
  lines.push(') | Set-Content -Path $dp -Encoding ASCII');
  lines.push(`Write-Step 'Repartitioning the stick (this erases the whole drive)...'`);
  lines.push(`& diskpart /s $dp`);
  lines.push(
    `if ($LASTEXITCODE -ne 0) { Fail-Media "diskpart failed with exit code $LASTEXITCODE - DiskPart's own message is in elevated.log next to this script" }`
  );
  // Windows normally re-uses the letter, but a stale letter reservation can
  // leave the new volumes unlettered — assign on demand and discover.
  lines.push(`$boot = Get-Partition -DiskNumber $diskNum -PartitionNumber 1`);
  lines.push(
    `if (-not $boot.DriveLetter) { $boot | Add-PartitionAccessPath -AssignDriveLetter | Out-Null; $boot = Get-Partition -DiskNumber $diskNum -PartitionNumber 1 }`
  );
  lines.push(`$data = Get-Partition -DiskNumber $diskNum -PartitionNumber 2`);
  lines.push(
    `if (-not $data.DriveLetter) { $data | Add-PartitionAccessPath -AssignDriveLetter | Out-Null; $data = Get-Partition -DiskNumber $diskNum -PartitionNumber 2 }`
  );
  lines.push(`$script:bootLetter = [string]$boot.DriveLetter`);
  lines.push(`$script:dataLetter = [string]$data.DriveLetter`);
  lines.push(
    `if (-not $script:bootLetter -or -not $script:dataLetter) { Fail-Media 'Windows did not assign drive letters to both partitions' }`
  );
  // MakeWinPEMedia formats the WHOLE target as FAT32, so the dual layout
  // copies the already-built <stage>/media tree itself and installs the boot
  // code with bootsect — the same steps it would have done (`xcopy /herky`
  // preserves hidden/system attributes on bootmgr).
  lines.push(`Write-Step 'Copying the recovery environment to the boot partition...'`);
  const mediaGlob = path.join(options.mediaDir, '*.*');
  lines.push(
    `& $env:ComSpec /d /s /c ('xcopy /herky "${mediaGlob}" "' + $script:bootLetter + ':\\" >NUL')`
  );
  lines.push(`if ($LASTEXITCODE -ne 0) { Fail-Media "copying the WinPE tree failed with exit code $LASTEXITCODE" }`);
  lines.push(
    `& $env:ComSpec /d /s /c ('call "${options.adkDandISetEnv}" >NUL && bootsect /nt60 ' + $script:bootLetter + ': /mbr /force')`
  );
  lines.push(`if ($LASTEXITCODE -ne 0) { Fail-Media "bootsect failed with exit code $LASTEXITCODE" }`);
  const copyToData = (options.copyToData ?? []).filter((p) => String(p ?? '').trim() !== '');
  if (copyToData.length > 0) {
    lines.push(`Write-Step 'Copying backup images to the data partition...'`);
    lines.push(`$dataRoot = $script:dataLetter + ':\\OPBS-Images'`);
    lines.push(`New-Item -ItemType Directory -Force -Path $dataRoot | Out-Null`);
    for (const item of copyToData) {
      lines.push(`if (-not (Test-Path -LiteralPath ${psQuote(item)})) { Fail-Media ${psQuote(`Copy source not found: ${item}`)} }`);
      lines.push(`Copy-Item -Path ${psQuote(item)} -Destination $dataRoot -Recurse -Force`);
    }
  }
  return lines;
}

/**
 * The elevated PowerShell orchestrator. Written to a temp script and launched
 * via `Start-Process -Verb RunAs`. Writes <stage>/result.json on completion.
 */
export function buildElevatedScript(options: {
  arch: PeArch;
  format: 'iso' | 'usb';
  output: string;
  stage: string;
  adkCopype: string;
  adkDandISetEnv: string;
  adkDism: string;
  adkMakeWinPEMedia: string;
  adkSecureStartupCab?: string;
  /** WinPE-WMI.cab — must be staged into the image BEFORE WinPE-SecureStartup
   *  (it is that package's declared parent; without it DISM reports 0x800f081e
   *  "not applicable"). */
  adkWmiCab?: string;
  payloadCopies: PayloadItem[];
  payloadTextFiles: PayloadTextFile[];
  startnetCmd: string;
  yesForUsb: boolean;
  drivers?: string[];
  /** Staged driver folder to copy to <media>/OPBS-Drivers (ReDeploy drivers). */
  driverFolderStaged?: string;
  /** Dual-partition USB: FAT32 boot + NTFS data instead of MakeWinPEMedia. */
  dualPartition?: boolean;
  bootSizeMb?: number;
  copyToData?: string[];
}): string {
  const { arch, format, output, stage, payloadCopies, payloadTextFiles, startnetCmd } = options;
  const outputArg = format === 'usb' ? `${output.replace(/:$/, '')}:` : output;
  const lines: string[] = [];
  lines.push('$ErrorActionPreference = "Stop"');
  // Record everything this elevated session does (including terminating errors)
  // into a file next to the script: the outer wrapper cannot combine
  // Start-Process -Verb RunAs with -RedirectStandard* (AmbiguousParameterSet),
  // so the script captures its own output for post-mortem reading.
  lines.push(`Start-Transcript -Path (Join-Path $PSScriptRoot 'elevated.log') -Append -ErrorAction SilentlyContinue | Out-Null`);
  // Ensure System32 is on PATH so `reg` (needed by DandISetEnv) and `dism`
  // resolve even when this process was spawned from an environment with a
  // restricted PATH (e.g. a dev shell).
  lines.push('$env:Path = "$env:SystemRoot\\System32;$env:SystemRoot\\System32\\WindowsPowerShell\\v1.0;$env:Path"');
  lines.push('function Write-Result($obj) {');
  lines.push(`  $obj | ConvertTo-Json | Set-Content -Path ${psQuote(path.join(stage, 'result.json'))} -Encoding UTF8`);
  lines.push('}');
  // copype + MakeWinPEMedia need the Deployment Tools environment (DandISetEnv
  // sets WinPERoot/OSCDImgRoot and puts oscdimg on PATH), so each runs inside
  // one cmd that sources it first. NOTE: do not pre-create <stage>: copype
  // refuses an existing destination.
  const cmdCall = (inner: string): string =>
    `& $env:ComSpec /d /s /c 'call "${options.adkDandISetEnv}" >NUL && ${inner}'`;
  const mountDir = path.join(stage, 'mount');
  // Progress markers: the main process tails this file and streams each new
  // line to the UI, so a multi-minute build is never a silent spinner.
  lines.push(
    `function Write-Step($msg) { Add-Content -Path (Join-Path $PSScriptRoot 'progress.txt') -Value $msg -Encoding UTF8 }`
  );
  // Failure helper: once the WIM is mounted, EVERY failure path must unmount
  // (discard) first — otherwise wimserv keeps the mount alive, the work dir
  // stays locked and the next run inherits a dirty mount.
  lines.push('$script:mounted = $false');
  lines.push('function Fail-Media($msg) {');
  lines.push('  if ($script:mounted) {');
  lines.push('    $script:mounted = $false');
  lines.push('    $eapSave = $ErrorActionPreference');
  lines.push('    $ErrorActionPreference = "Continue"');
  lines.push(
    `    try { & ${psQuote(options.adkDism)} /Unmount-Wim /MountDir:${psQuote(mountDir)} /Discard /Quiet | Out-Null } catch { }`
  );
  lines.push('    $ErrorActionPreference = $eapSave');
  lines.push('  }');
  lines.push('  Write-Result @{ok=$false;error=$msg}');
  lines.push('  exit 0');
  lines.push('}');
  lines.push(`Write-Step 'Creating the Windows PE working directory (copype)...'`);
  lines.push(cmdCall(`call "${options.adkCopype}" ${arch} "${stage}"`));
  lines.push(`if ($LASTEXITCODE -ne 0) { Write-Result @{ok=$false;error="copype failed with exit code $LASTEXITCODE"}; exit 0 }`);
  lines.push('');
  // Payload + embedded files into <stage>/media/OPBS
  lines.push(`Write-Step 'Staging the OPBS recovery payload...'`);
  lines.push(`New-Item -ItemType Directory -Force -Path ${psQuote(path.join(stage, 'media', 'OPBS'))} | Out-Null`);
  for (const item of payloadCopies) {
    const dest = path.resolve(stage, 'media', 'OPBS', item.to);
    lines.push(`New-Item -ItemType Directory -Force -Path ${psQuote(path.dirname(dest))} | Out-Null`);
    lines.push(`Copy-Item -Path ${psQuote(item.from)} -Destination ${psQuote(dest)} -Recurse -Force`);
  }
  for (const file of payloadTextFiles) {
    const dest = path.join(stage, 'media', 'OPBS', file.name);
    lines.push(
      `[IO.File]::WriteAllText(${psQuote(dest)}, [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String(${psQuote(base64(file.content))})))`
    );
  }
  if (options.driverFolderStaged) {
    const driversDest = path.join(stage, 'media', 'OPBS-Drivers');
    lines.push(`Write-Step 'Copying OPBS-Drivers to the recovery media...'`);
    lines.push(`New-Item -ItemType Directory -Force -Path ${psQuote(driversDest)} | Out-Null`);
    lines.push(
      `Copy-Item -Path ${psQuote(path.join(options.driverFolderStaged, '*'))} -Destination ${psQuote(driversDest)} -Recurse -Force`
    );
  }
  lines.push('');
  // Inject startnet.cmd into the boot.wim
  lines.push(`New-Item -ItemType Directory -Force -Path ${psQuote(mountDir)} | Out-Null`);
  lines.push(`Write-Step 'Mounting the WinPE boot image...'`);
  lines.push(`& ${psQuote(options.adkDism)} /Mount-Wim /WimFile:${psQuote(path.join(stage, 'media', 'sources', 'boot.wim'))} /index:1 /MountDir:${psQuote(mountDir)}`);
  lines.push(`if ($LASTEXITCODE -ne 0) { Write-Result @{ok=$false;error="DISM mount failed with exit code $LASTEXITCODE"}; exit 0 }`);
  lines.push(`$script:mounted = $true`);
  // Everything below runs with the WIM mounted: any error (terminating or a
  // failed native command) must go through Fail-Media so the mount is
  // discarded instead of leaking a wimserv-held mount dir.
  lines.push('try {');
  lines.push(
    `[IO.File]::WriteAllText(${psQuote(path.join(mountDir, 'Windows', 'System32', 'startnet.cmd'))}, [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String(${psQuote(base64(startnetCmd))})))`
  );
  if ((options.drivers ?? []).length > 0) {
    lines.push(`Write-Step 'Injecting storage/network drivers...'`);
  }
  for (const driver of options.drivers ?? []) {
    lines.push(`if (-not (Test-Path -LiteralPath ${psQuote(driver)})) { Fail-Media "Driver directory not found: ${psQuote(driver)}" }`);
    lines.push(`& ${psQuote(options.adkDism)} /Image:${psQuote(mountDir)} /Add-Driver /Driver:${psQuote(driver)} /Recurse`);
    lines.push(`if ($LASTEXITCODE -ne 0) { Fail-Media "DISM /Add-Driver failed (${psQuote(driver)}) with exit code $LASTEXITCODE" }`);
  }
  if (options.adkWmiCab || options.adkSecureStartupCab) {
    lines.push(`Write-Step 'Adding BitLocker support packages (WMI + SecureStartup)...'`);
  }
  // WinPE-SecureStartup declares WinPE-WMI-Package as its <parent>: without
  // WinPE-WMI installed in the image first, DISM rejects SecureStartup with
  // 0x800f081e "the specified package is not applicable to this image".
  if (options.adkWmiCab) {
    lines.push(`& ${psQuote(options.adkDism)} /Image:${psQuote(mountDir)} /Add-Package /PackagePath:${psQuote(options.adkWmiCab)}`);
    lines.push(`if ($LASTEXITCODE -ne 0) { Fail-Media "adding WinPE-WMI (parent package) failed with exit code $LASTEXITCODE" }`);
  }
  if (options.adkSecureStartupCab) {
    lines.push(`& ${psQuote(options.adkDism)} /Image:${psQuote(mountDir)} /Add-Package /PackagePath:${psQuote(options.adkSecureStartupCab)}`);
    lines.push(`if ($LASTEXITCODE -ne 0) { Fail-Media "adding WinPE-SecureStartup (BitLocker support) failed with exit code $LASTEXITCODE" }`);
  }
  lines.push(`Write-Step 'Finalizing the WinPE boot image...'`);
  lines.push(`& ${psQuote(options.adkDism)} /Unmount-Wim /MountDir:${psQuote(mountDir)} /Commit`);
  lines.push(`if ($LASTEXITCODE -ne 0) { Fail-Media "DISM unmount failed with exit code $LASTEXITCODE" }`);
  lines.push(`$script:mounted = $false`);
  lines.push('} catch {');
  lines.push('  Fail-Media ("build step failed: " + $_.Exception.Message)');
  lines.push('}');
  lines.push('');
  // Produce the media
  if (format === 'usb' && !options.yesForUsb) {
    lines.push('Write-Result @{ok=$false;error="USB output requires explicit confirmation (--yes)"}; exit 0');
  }
  lines.push(`Write-Step 'Writing the recovery media (this can take several minutes)...'`);
  if (format === 'usb' && options.dualPartition) {
    // Dual layout: partition the stick (FAT32 boot + NTFS data), copy the
    // built tree and install the boot code. MakeWinPEMedia would format the
    // WHOLE target as FAT32, so it cannot be used here.
    lines.push(
      ...buildDualPartitionLines({
        mediaDir: path.join(stage, 'media'),
        targetLetter: outputArg.replace(/:$/, ''),
        bootSizeMb: options.bootSizeMb,
        copyToData: options.copyToData,
        adkDandISetEnv: options.adkDandISetEnv
      })
    );
  } else {
    // /UFD (NOT /USB — other switches print usage and exit 1) and /f: the
    // script runs -NonInteractive with a hidden console, so MakeWinPEMedia's
    // format/overwrite prompt would abort the build. Confirmation is already
    // enforced upstream (yesForUsb gate above; ISO mode is implicitly confirmed).
    lines.push(cmdCall(`call "${options.adkMakeWinPEMedia}" /${format === 'iso' ? 'ISO' : 'UFD'} /f "${stage}" "${outputArg}"`));
    lines.push(`if ($LASTEXITCODE -ne 0) { Write-Result @{ok=$false;error="MakeWinPEMedia failed with exit code $LASTEXITCODE"}; exit 0 }`);
  }
  lines.push(`Write-Step 'Done.'`);
  lines.push(
    'Write-Result @{ok=$true;output=' +
      psQuote(outputArg) +
      (format === 'usb' && options.dualPartition ? ';bootLetter=$script:bootLetter;dataLetter=$script:dataLetter' : '') +
      '}'
  );
  lines.push('Stop-Transcript -ErrorAction SilentlyContinue | Out-Null');
  lines.push('exit 0');
  return lines.join('\r\n');
}

/**
 * Validate the optional `OPBS-Drivers` source folder copied onto recovery
 * media. It must be a directory containing at least one `.inf` file
 * (recursively); returns the resolved absolute path.
 */
export function validateMediaDriverFolder(
  folder: string
): { ok: true; folder: string } | { ok: false; error: string } {
  const resolved = path.resolve(folder);
  let stat: fs.Stats;
  try {
    stat = fs.statSync(resolved);
  } catch {
    return { ok: false, error: `OPBS-Drivers folder not found or not a directory: ${resolved}` };
  }
  if (!stat.isDirectory()) {
    return { ok: false, error: `OPBS-Drivers folder not found or not a directory: ${resolved}` };
  }
  let infCount = 0;
  const scan = (dir: string, depth: number): void => {
    if (depth > 16 || infCount >= 5000) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) scan(path.join(dir, entry.name), depth + 1);
      else if (entry.isFile() && /\.inf$/i.test(entry.name)) infCount++;
    }
  };
  scan(resolved, 0);
  if (infCount === 0) {
    return { ok: false, error: `No .inf driver files found in ${resolved}` };
  }
  return { ok: true, folder: resolved };
}

/** Create the recovery media. Requires a UAC confirmation for the ADK steps. */
export async function createRecoveryMedia(options: MediaCreateOptions): Promise<MediaCreateResult> {
  if (process.platform !== 'win32') {
    // Linux writes the published rescue ISO to a USB disk; the WinPE build is
    // Windows-only and handled below.
    const { createLinuxRecoveryMedia } = await import('./linux-media-write');
    return createLinuxRecoveryMedia(options);
  }
  const arch = options.arch ?? PE_ARCH_DEFAULT;
  if (options.dataPartition) {
    return {
      ok: false,
      format: options.format,
      output: options.output,
      arch,
      error:
        'The --data-partition exFAT option is only for writing a Linux rescue ISO to USB; ' +
        'use --dual-partition for an NTFS data partition on WinPE media.'
    };
  }
  // Never allow USB creation to target the drive Windows or OPBS runs from,
  // no matter what the UI sent.
  if (options.format === 'usb') {
    const guardError = usbTargetGuard(options.output, protectedDriveLetters());
    if (guardError) {
      return { ok: false, format: options.format, output: options.output, arch, error: guardError };
    }
    // Capacity check: MakeWinPEMedia formats the stick as FAT32, and Windows
    // refuses to FAT32-format volumes above 32 GB — catch it before the
    // lengthy build instead of at the very last step. A dual-partition stick
    // is FAT32 only on its (small) boot partition, so the cap does not apply
    // there; it still needs to hold boot + a usable data area.
    const letterMatch = /^([A-Za-z]):?/.exec(String(options.output ?? '').trim());
    const groups = await listMediaDrives();
    const drive = [...groups.primary, ...groups.others].find(
      (d) => d.letter.toUpperCase() === (letterMatch?.[1] ?? '').toUpperCase()
    );
    const sizeError = options.dualPartition
      ? // The build repartitions the whole device, so judge by the DISK: a
        // stick whose only volume is a leftover 4 GB partition is still a
        // 8 GB stick.
        dualPartitionGuard(options.bootSizeMb, drive?.diskSizeBytes || drive?.sizeBytes)
      : usbSizeGuard(drive?.sizeBytes);
    if (sizeError) {
      return { ok: false, format: options.format, output: options.output, arch, error: sizeError };
    }
  }
  if (options.dualPartition && options.format !== 'usb') {
    return {
      ok: false,
      format: options.format,
      output: options.output,
      arch,
      error: 'The dual-partition layout needs a USB drive target (--usb), not an ISO output.'
    };
  }
  for (const item of options.copyToData ?? []) {
    if (!fs.existsSync(item)) {
      return {
        ok: false,
        format: options.format,
        output: options.output,
        arch,
        error: `Copy source not found: ${item}`
      };
    }
  }
  const adk = locateAdk(arch, options.adkRoot);
  if (!adk || !adk.copype || !adk.dism || !adk.makeWinPEMedia) {
    return {
      ok: false,
      format: options.format,
      output: options.output,
      arch,
      error:
        'Windows ADK (Assessment and Deployment Kit) with the Windows Preinstallation Environment ' +
        'component was not found. Install it from Microsoft, then retry (--adk can point at the kit).'
    };
  }

  if (options.format === 'usb' && !options.yesForUsb) {
    return {
      ok: false,
      format: 'usb',
      output: options.output,
      arch,
      error: 'USB output replaces the drive contents; pass --yes to confirm.'
    };
  }

  const nodeExe = resolveNodeExe(options.nodeExe);
  if (!nodeExe) {
    return {
      ok: false,
      format: options.format,
      output: options.output,
      arch,
      error: 'Could not locate a bundled Node.exe (install Node.js or pass --node <path>).'
    };
  }

  const distDir = resolveDistDir(options.distDir);
  const nativeNode = resolveNativeNode(options.nativeNode);
  for (const [label, p] of [
    ['dist', distDir],
    ['native addon', nativeNode]
  ] as const) {
    if (!fs.existsSync(p)) {
      return { ok: false, format: options.format, output: options.output, arch, error: `${label} not found: ${p}` };
    }
  }

  const moduleRoots = resolveBundleNodeModules(['fzstd', 'zstdify']);
  if (moduleRoots.some((m) => !m.dir)) {
    return {
      ok: false,
      format: options.format,
      output: options.output,
      arch,
      error: 'Runtime codec packages (fzstd/zstdify) are not installed in this workspace.'
    };
  }

  const restoreConfigCopy = planRestoreConfigCopy(options.restoreConfig);
  if (restoreConfigCopy && !fs.existsSync(restoreConfigCopy.from)) {
    return {
      ok: false,
      format: options.format,
      output: options.output,
      arch,
      error: `Restore config not found: ${restoreConfigCopy.from}`
    };
  }
  const fleetRestoreConfigCopy = planFleetRestoreConfigCopy(options.fleetRestoreConfig);
  if (fleetRestoreConfigCopy && !fs.existsSync(fleetRestoreConfigCopy.from)) {
    return {
      ok: false,
      format: options.format,
      output: options.output,
      arch,
      error: `Fleet restore settings not found: ${fleetRestoreConfigCopy.from}`
    };
  }

  for (const driver of options.drivers ?? []) {
    if (!fs.existsSync(driver)) {
      return {
        ok: false,
        format: options.format,
        output: options.output,
        arch,
        error: `Driver directory not found: ${driver}`
      };
    }
  }

  let driverFolder: string | undefined;
  if (options.driverFolder?.trim()) {
    const checked = validateMediaDriverFolder(options.driverFolder.trim());
    if (!checked.ok) {
      return {
        ok: false,
        format: options.format,
        output: options.output,
        arch,
        error: checked.error
      };
    }
    driverFolder = checked.folder;
  }

  // `work` holds the build script + result; `stage` is the copype destination
  // and MUST NOT exist beforehand (copype refuses an existing destination).
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-winpe-'));
  const stage = path.join(work, 'build');
  const payloadCopies = [
    ...planPayloadCopies({ nodeExe, distDir, nativeNode, nodeModules: moduleRoots }),
    ...(restoreConfigCopy ? [restoreConfigCopy] : []),
    ...(fleetRestoreConfigCopy ? [fleetRestoreConfigCopy] : [])
  ];
  // Real-file staging: the elevated PowerShell cannot read inside app.asar.
  const stagedCopies = stagePayloadFiles(payloadCopies, path.join(work, 'payload'));
  let driverFolderStaged: string | undefined;
  if (driverFolder) {
    driverFolderStaged = path.join(work, 'payload', 'OPBS-Drivers');
    copyPath(driverFolder, driverFolderStaged);
  }
  logger.info(`Building recovery media: ${options.format} → ${options.output} (arch ${arch}, work at ${work})`);
  const script = path.join(work, 'build.ps1');
  fs.writeFileSync(
    script,
    buildElevatedScript({
      arch,
      format: options.format,
      output: options.output,
      stage,
      adkCopype: adk.copype,
      adkDandISetEnv: adk.dandiSetEnv,
      adkDism: adk.dism,
      adkMakeWinPEMedia: adk.makeWinPEMedia,
      adkSecureStartupCab: adk.winpeSecureStartupCab,
      adkWmiCab: adk.winpeWmiCab,
      payloadCopies: stagedCopies,
      payloadTextFiles: payloadTextFiles(),
      startnetCmd: buildStartnetCmd(),
      yesForUsb: options.yesForUsb ?? false,
      drivers: options.drivers ?? [],
      driverFolderStaged,
      dualPartition: options.dualPartition,
      bootSizeMb: options.bootSizeMb,
      copyToData: options.copyToData
    }),
    'utf-8'
  );

  // `--script-only`: hand the build over to the caller instead of raising UAC.
  // Return before the `try` below, whose `finally` deletes `work` on success.
  if (options.scriptOnly) {
    return {
      ok: true,
      format: options.format,
      output: options.output,
      arch,
      scriptPath: script
    };
  }

  const resultPath = path.join(stage, 'result.json');
  const progressFile = path.join(work, 'progress.txt');
  let seenProgressLines = 0;
  const progressTimer = setInterval(() => {
    try {
      if (!fs.existsSync(progressFile)) return;
      const all = fs
        .readFileSync(progressFile, 'utf-8')
        .split(/\r?\n/)
        .filter((line) => line.trim().length > 0);
      if (all.length > seenProgressLines) {
        seenProgressLines = all.length;
        try {
          options.onProgress?.(all[all.length - 1]);
        } catch {
          /* renderer may be gone by now */
        }
      }
    } catch {
      /* partial or locked write */
    }
  }, 700);
  // The authoritative completion signal is result.json (the script writes it
  // on every path). Poll for it instead of awaiting the wrapper's `close`
  // blindly: an elevated wrapper that fails to observe child exit (observed
  // live with Start-Process -Verb RunAs -Wait, which sat forever while the
  // build had actually finished) would otherwise leave this promise pending
  // and the UI stuck on a silent spinner.
  options.onProgress?.('Starting the elevated ADK build (copype/DISM)...');
  const startedAt = Date.now();
  const CLOSE_GRACE_MS = 15_000;
  const BUILD_TIMEOUT_MS = 60 * 60 * 1000;
  let exitCode: number | undefined;
  let closeError: unknown;
  let closeAtMs = 0;
  const closing = runPowershell(script)
    .then((code) => {
      exitCode = code;
      closeAtMs = Date.now();
    })
    .catch((err: unknown) => {
      closeError = err;
      closeAtMs = Date.now();
    });
  let timedOut = false;
  for (;;) {
    if (fs.existsSync(resultPath)) {
      try {
        JSON.parse(fs.readFileSync(resultPath, 'utf-8').replace(/^\uFEFF/, ''));
        break;
      } catch {
        /* still being written */
      }
    }
    if (closeError) break;
    if (exitCode === 5) break; // elevation refused — no script ever ran
    if (exitCode !== undefined && Date.now() - closeAtMs > CLOSE_GRACE_MS) break;
    if (Date.now() - startedAt > BUILD_TIMEOUT_MS) {
      timedOut = true;
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  clearInterval(progressTimer);
  // Never leave a rejection unobserved when we stop waiting on the wrapper.
  void closing.catch(() => undefined);

  let succeeded = false;
  try {
    logger.info(
      timedOut
        ? 'Elevated ADK step timed out'
        : `Elevated ADK step settled (wrapper exit ${exitCode ?? 'n/a'})`
    );
    if (closeError) throw closeError;
    if (timedOut) {
      const logTail = readLogTail(path.join(work, 'elevated.log'));
      const error =
        `Media build timed out after 60 minutes (work kept at ${work} for inspection)` +
        (logTail ? `\n\nLast elevated output:\n${logTail}` : '');
      logger.error(`Recovery media build failed: ${error}`);
      return {
        ok: false,
        format: options.format,
        output: options.output,
        arch,
        error
      };
    }
    if (!fs.existsSync(resultPath)) {
      const logTail = readLogTail(path.join(work, 'elevated.log'));
      const error = elevatedNoResultError(exitCode ?? -1, work, script, logTail);
      logger.error(`Recovery media build failed: ${error}`);
      return {
        ok: false,
        format: options.format,
        output: options.output,
        arch,
        error
      };
    }
    const parsed = JSON.parse(
      fs.readFileSync(resultPath, 'utf-8').replace(/^\uFEFF/, '')
    ) as { ok?: boolean; error?: string; output?: string; bootLetter?: string; dataLetter?: string };
    if (!parsed.ok) {
      const formatHint = /Failed to format|DiskPart errorlevel|-2147024809|0x80070057/i.test(parsed.error ?? '')
        ? ' Hint: MakeWinPEMedia formats the stick as FAT32, which Windows limits to 32 GB — ' +
          'use a USB drive of 32 GB or smaller, or write an ISO image to the drive with Rufus.'
        : '';
      const error = `${parsed.error ?? 'Media build failed'}${formatHint} (work kept at ${work} for inspection)`;
      logger.error(`Recovery media build failed: ${error}`);
      return {
        ok: false,
        format: options.format,
        output: options.output,
        arch,
        error
      };
    }
    let sizeBytes: number | undefined;
    if (options.format === 'iso') {
      const iso = path.resolve(options.output);
      sizeBytes = fs.existsSync(iso) ? fs.statSync(iso).size : undefined;
    }
    logger.info(`Recovery media created: ${options.output}${sizeBytes ? ` (${sizeBytes} bytes)` : ''}`);
    succeeded = true;
    return {
      ok: true,
      format: options.format,
      output: options.output,
      arch,
      sizeBytes,
      ...(parsed.bootLetter ? { bootLetter: parsed.bootLetter } : {}),
      ...(parsed.dataLetter ? { dataLetter: parsed.dataLetter } : {})
    };
  } finally {
    clearInterval(progressTimer);
    // Keep the staging directory when the build failed (so the elevated script
    // can be re-run manually); clean it up on success.
    if (succeeded) {
      try {
        fs.rmSync(work, { recursive: true, force: true });
      } catch {
        /* best-effort temp cleanup */
      }
    }
  }
}

/** A single observed fact from a payload smoke run. */
export interface SmokeCheck {
  check: string;
  ok: boolean;
  detail?: string;
}

export interface PayloadSmokeOptions {
  /** Bundled Node.exe (default: resolved from the running environment). */
  nodeExe?: string;
  distDir?: string;
  nativeNode?: string;
  restoreConfig?: string;
  fleetRestoreConfig?: string;
}

export interface PayloadSmokeResult {
  ok: boolean;
  payloadRoot?: string;
  output?: string;
  error?: string;
  checks: SmokeCheck[];
}

/** Check an individual smoke fact, preserving detail text. */
function check(name: string, ok: boolean, detail?: string): SmokeCheck {
  return { check: name, ok, detail };
}

/**
 * Headless payload smoke test for recovery media. Stages the exact payload
 * plan (node.exe, dist, native addon, codecs, embedded text files) into a temp
 * directory and boots the *payload* the same way restore.cmd would — running
 * the bundled Node.exe against winpe-entry.js — with a self-check command that
 * loads the native addon and codecs. This exercises everything the media
 * carries except the actual WinPE boot itself (which needs a real machine).
 */
export function smokeMediaPayload(options: PayloadSmokeOptions = {}): PayloadSmokeResult {
  const checks: SmokeCheck[] = [];
  const nodeExe = resolveNodeExe(options.nodeExe);
  if (!nodeExe) {
    checks.push(check('node.exe', false, 'No stock Node.exe found'));
    return { ok: false, error: 'Could not locate a bundled Node.exe.', checks };
  }
  checks.push(check('node.exe', true, nodeExe));

  const distDir = resolveDistDir(options.distDir);
  const nativeNode = resolveNativeNode(options.nativeNode);
  checks.push(check('dist', fs.existsSync(distDir), distDir));
  checks.push(check('native addon', fs.existsSync(nativeNode), nativeNode));
  if (!fs.existsSync(distDir) || !fs.existsSync(nativeNode)) {
    return { ok: false, error: 'dist or native addon missing in the workspace.', checks };
  }

  const moduleRoots = resolveBundleNodeModules(['fzstd', 'zstdify']);
  for (const mod of moduleRoots) {
    checks.push(check(`codec ${mod.name}`, !!mod.dir, mod.dir || 'not resolvable'));
  }
  if (moduleRoots.some((m) => !m.dir)) {
    return { ok: false, error: 'Runtime codec packages are not installed.', checks };
  }

  const restoreConfigCopy = planRestoreConfigCopy(options.restoreConfig);
  if (restoreConfigCopy && !fs.existsSync(restoreConfigCopy.from)) {
    checks.push(check('restore config', false, restoreConfigCopy.from));
    return { ok: false, error: `Restore config not found: ${restoreConfigCopy.from}`, checks };
  }
  const fleetRestoreConfigCopy = planFleetRestoreConfigCopy(options.fleetRestoreConfig);
  if (fleetRestoreConfigCopy && !fs.existsSync(fleetRestoreConfigCopy.from)) {
    checks.push(check('fleet restore settings', false, fleetRestoreConfigCopy.from));
    return {
      ok: false,
      error: `Fleet restore settings not found: ${fleetRestoreConfigCopy.from}`,
      checks
    };
  }

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-winpe-smoke-'));
  const payloadRoot = path.join(root, 'OPBS');
  let succeeded = false;
  try {
    fs.mkdirSync(path.join(payloadRoot, 'dist'), { recursive: true });
    const copies = [
      ...planPayloadCopies({ nodeExe, distDir, nativeNode, nodeModules: moduleRoots }),
      ...(restoreConfigCopy ? [restoreConfigCopy] : []),
      ...(fleetRestoreConfigCopy ? [fleetRestoreConfigCopy] : [])
    ];
    for (const item of copies) {
      const dest = path.resolve(payloadRoot, item.to);
      copyPath(item.from, dest);
    }
    for (const file of payloadTextFiles()) {
      fs.writeFileSync(path.join(payloadRoot, file.name), file.content, 'utf-8');
    }
    checks.push(check('winpe-entry.js', fs.existsSync(path.join(payloadRoot, 'winpe-entry.js')), payloadRoot));
    checks.push(
      check('restore.cmd', fs.existsSync(path.join(payloadRoot, 'restore.cmd')), 'restore.cmd present')
    );

    let output = '';
    let exitCode = 0;
    try {
      output = execFileSync(nodeExe, ['winpe-entry.js', 'smoke-selfcheck'], {
        cwd: payloadRoot,
        encoding: 'utf-8',
        windowsHide: true,
        timeout: 30000,
        // Empty OPENSSL_CONF skips config loading — a stale system var would
        // otherwise make node.exe exit fatally before winpe-entry.js runs.
        env: { ...process.env, OPENSSL_CONF: '' }
      }).trim();
    } catch (error) {
      const err = error as { status?: number | null; stdout?: string; stderr?: string; message?: string };
      exitCode = err.status ?? 1;
      output = [err.stdout, err.stderr].filter(Boolean).join('\n').trim();
    }
    checks.push(check('payload exit', exitCode === 0, `exit ${exitCode}`));
    let parsed: { ok?: boolean; crc32?: number | null; codecs?: Record<string, boolean> } | null = null;
    try {
      const decoded = JSON.parse(output.split('\n').filter((l) => l.startsWith('{')).pop() ?? 'null') as
        | { ok?: boolean; crc32?: number | null; codecs?: Record<string, boolean> }
        | null;
      parsed = decoded && typeof decoded === 'object' ? decoded : null;
    } catch {
      parsed = null;
    }
    const nativeOk = parsed?.ok === true;
    checks.push(check('native addon loads', nativeOk, output.slice(0, 400) || 'no output'));
    succeeded = exitCode === 0 && nativeOk;
    return {
      ok: succeeded,
      payloadRoot,
      output,
      checks
    };
  } catch (error) {
    checks.push(check('stage', false, error instanceof Error ? error.message : String(error)));
    return { ok: false, payloadRoot, checks };
  } finally {
    if (succeeded) {
      try {
        fs.rmSync(root, { recursive: true, force: true });
      } catch {
        /* best-effort cleanup */
      }
    }
  }
}