import { execFile } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { logger } from '../utils/logger';

/**
 * Offline Windows hardware adaptation ("ReDeploy"-style) after a restore.
 *
 * A restored Windows installation can fail to boot on different hardware when
 * the new machine's storage controller / chipset needs a driver that is not in
 * the restored image. This module is the first phase of OPBS's recovery path:
 * it injects user-supplied driver folders into the restored, offline Windows
 * image with DISM (`/Image:<root> /Add-Driver /Driver:<path> /Recurse`). It is
 * strictly opt-in, Windows-only, and refuses to touch the running Windows
 * installation.
 *
 * Later phases (planned in docs/redeploy.md) add offline boot-critical
 * service/registry adaptation, BCD refresh, WinPE/GUI discovery and hardware
 * validation. Keeping the DISM layer separate makes those additions testable
 * without writing to a real disk.
 */

export interface HardwareAdaptConfig {
  /** Driver folders or individual `.inf` files to inject into the offline image. */
  driverPaths: string[];
  /** Pass `/ForceUnsigned` to DISM. Off by default; unsigned drivers are a security risk. */
  allowUnsignedDrivers?: boolean;
  /**
   * Phase 2 opt-in: when a supplied INF declares a boot/system-start service
   * (StartType 0/1) whose offline `Start` value is not boot-start, repair the
   * offline SYSTEM hive value to the INF's declared StartType (logged).
   */
  repairBootCriticalServices?: boolean;
  /**
   * Phase 2 opt-in (advanced/experimental): remove machine-specific device
   * instances from the offline active control set's `Enum` key (except
   * `ROOT`/`SWD`) so Windows re-enumerates the new hardware on first boot.
   * The SYSTEM hive is backed up next to the original first.
   */
  resetPnpDevices?: boolean;
  /**
   * Phase 3 opt-in: refresh the restored Windows boot files with bcdboot after
   * adaptation (requires a restored ESP for UEFI or system partition for BIOS,
   * or an explicit `bootPartitionRoot`).
   */
  refreshBootFiles?: boolean;
  /** Target firmware mode for bcdboot (`/f`). Auto-detected when omitted and unambiguous. */
  bootFirmware?: 'uefi' | 'bios';
  /** Explicit restored boot/ESP root when it is not among the restored targets. */
  bootPartitionRoot?: string;
  /**
   * Explicit offline Windows root (drive root or `\\?\Volume{GUID}\`), or a
   * Windows directory. When omitted, the restored target partitions are
   * probed for the installation.
   */
  windowsRoot?: string;
  /** Per-DISM-command timeout in milliseconds (default 30 minutes); also bounds bcdboot (capped at 2 minutes). */
  timeoutMs?: number;
}

/** One service declaration parsed from an INF's AddService directive. */
export interface InfServiceDeclaration {
  serviceName: string;
  /** INF StartType: 0 boot, 1 system, 2 auto, 3 demand, 4 disabled. */
  startType?: number;
  /** INF ErrorControl (0-3). */
  errorControl?: number;
  infPath: string;
}

export interface OfflineBootServiceState {
  service: string;
  infPath: string;
  declaredStartType?: number;
  offlineStart?: number;
  group?: string;
  errorControl?: number;
  status: 'ok' | 'mismatch' | 'repaired' | 'missing' | 'error';
  detail?: string;
}

export interface OfflinePnpDeviceReport {
  requested: boolean;
  performed: boolean;
  backupPath?: string;
  removed: string[];
  kept: string[];
  error?: string;
}

export interface OfflineBootServiceReport {
  checked: boolean;
  controlSet?: string;
  services: OfflineBootServiceState[];
  modified: Array<{ service: string; value: string; from?: string; to: string }>;
  pnpDevices?: OfflinePnpDeviceReport;
  warnings: string[];
  error?: string;
}

export interface DriverSource {
  path: string;
  kind: 'directory' | 'file';
  /** Number of `.inf` files found (1 for an individual `.inf` file). */
  infCount: number;
}

export interface DriverSourceValidation {
  ok: boolean;
  sources: DriverSource[];
  error?: string;
}

export interface OfflineWindowsRootValidation {
  ok: boolean;
  root?: string;
  windowsDir?: string;
  error?: string;
}

export interface DriverInjectionResult {
  path: string;
  kind: 'directory' | 'file';
  infCount: number;
  ok: boolean;
  exitCode: number | null;
  durationMs: number;
  /** Bounded tail of DISM output when the command failed. */
  outputTail?: string;
  error?: string;
}

export interface BootRefreshResult {
  requested: boolean;
  performed: boolean;
  firmware?: 'uefi' | 'bios';
  windowsDir?: string;
  bootPartitionRoot?: string;
  /** Drive letter passed to bcdboot `/s` (for example `S`). */
  driveLetter?: string;
  exitCode?: number | null;
  /** Whether the expected BCD file was observed after bcdboot succeeded. */
  verified?: boolean;
  outputTail?: string;
  error?: string;
}

export interface BootRefreshTarget {
  firmware: 'uefi' | 'bios';
  /** Drive root or volume GUID root of the restored ESP/system partition. */
  root: string;
  volumePath?: string;
  /** Bare drive letter (for example `S`) used for bcdboot `/s S:`. */
  driveLetter: string;
  /** Set when the volume was mounted at a temporary letter that must be released. */
  temporaryDriveLetter?: string;
}

export interface HardwareAdaptResult {
  ok: boolean;
  /** True once DISM was actually invoked (not just validation/refusal). */
  attempted: boolean;
  windowsRoot?: string;
  drivers: DriverInjectionResult[];
  /** Phase 2 offline boot-service inspection/repair, when driver INFs declare services. */
  bootServices?: OfflineBootServiceReport;
  /** Phase 3 bcdboot boot-file refresh, when requested. */
  bootRefresh?: BootRefreshResult;
  warnings: string[];
  error?: string;
}

export interface AdaptCommandResult {
  ok: boolean;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  error?: string;
}

export type AdaptCommandRunner = (
  file: string,
  args: string[],
  timeoutMs: number
) => Promise<AdaptCommandResult>;

type FsProbe = Pick<typeof fs, 'existsSync' | 'statSync' | 'readdirSync'>;

const DRIVER_SCAN_LIMIT = 20_000;
const OUTPUT_TAIL_CHARS = 4_000;
const DEFAULT_DISM_TIMEOUT_MS = 30 * 60 * 1000;
const DEFAULT_VOLUME_WAIT_MS = 12_000;

const defaultCommandRunner: AdaptCommandRunner = (file, args, timeoutMs) =>
  new Promise((resolve) => {
    execFile(
      file,
      args,
      {
        encoding: 'utf-8',
        timeout: timeoutMs,
        windowsHide: true,
        maxBuffer: 16 * 1024 * 1024
      },
      (error, stdout, stderr) => {
        const err = error as (NodeJS.ErrnoException & { killed?: boolean }) | null;
        let exitCode: number | null = 0;
        if (err) {
          exitCode = typeof err.code === 'number' ? err.code : null;
          if (err.killed && err.code === 'ETIMEDOUT') exitCode = null;
        }
        const base = {
          ok: !err,
          exitCode,
          stdout: String(stdout ?? ''),
          stderr: String(stderr ?? '')
        };
        resolve(err ? { ...base, error: err.message } : base);
      }
    );
  });

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function outputTail(result: AdaptCommandResult): string {
  const combined = [result.stdout, result.stderr].filter((s) => s.trim()).join('\n').trim();
  if (combined.length <= OUTPUT_TAIL_CHARS) return combined;
  return `...${combined.slice(-(OUTPUT_TAIL_CHARS - 3))}`;
}

function isVolumeGuidPath(value: string): boolean {
  return /^\\\\\?\\Volume\{[^}]+\}\\?$/i.test(value);
}

function ensureTrailingSlash(value: string): string {
  return value.endsWith('\\') ? value : `${value}\\`;
}

/**
 * Normalize an input that may be a drive root, a volume GUID root, or a
 * Windows directory. Preserves POSIX paths for tests on non-Windows hosts.
 */
export function normalizeOfflineRoot(raw: string): string {
  const text = String(raw ?? '').trim();
  if (!text) return '';
  if (isVolumeGuidPath(text)) return ensureTrailingSlash(text);
  if (/^[A-Za-z]:$/.test(text)) return `${text}\\`;
  if (/^[A-Za-z]:[\\/]$/.test(text)) return `${text.slice(0, 2)}\\`;
  if (process.platform !== 'win32' && text.startsWith('/')) return path.resolve(text);
  return path.resolve(text.replace(/\//g, '\\'));
}

/** Join a path under a root, preserving a `\\?\Volume{…}\` prefix. */
function joinUnderRoot(root: string, ...parts: string[]): string {
  if (isVolumeGuidPath(root)) return ensureTrailingSlash(root) + parts.join('\\');
  return path.join(root, ...parts);
}

/** Parent root of a Windows directory (for `X:\Windows` or `\\?\Volume{…}\Windows`). */
function parentOfWindowsDir(windowsDir: string): string {
  const clean = windowsDir.replace(/[\\/]+$/, '');
  if (isVolumeGuidPath(clean)) {
    // Unlikely here, but keep the volume root well-formed.
    return ensureTrailingSlash(clean);
  }
  const parent = path.dirname(clean);
  if (/^[A-Za-z]:$/.test(parent)) return `${parent}\\`;
  if (isVolumeGuidPath(parent)) return ensureTrailingSlash(parent);
  return parent;
}

function samePath(a: string, b: string): boolean {
  const norm = (value: string): string => {
    const cleaned = value.replace(/[\\/]+$/, '');
    return process.platform === 'win32' ? cleaned.toLowerCase() : cleaned;
  };
  return norm(a) === norm(b);
}

function fileExists(probe: FsProbe, file: string): boolean {
  try {
    return probe.statSync(file).isFile();
  } catch {
    return false;
  }
}

/**
 * Resolve and validate an offline Windows root. Accepts either the volume/
 * drive root containing `Windows` or the `Windows` directory itself, and
 * requires the offline SYSTEM hive and kernel to be present. Refuses the
 * currently running Windows directory/source drive.
 */
export function validateOfflineWindowsRoot(
  rawRoot: string,
  env: NodeJS.ProcessEnv = process.env,
  fsProbe: FsProbe = fs
): OfflineWindowsRootValidation {
  const normalized = normalizeOfflineRoot(rawRoot);
  if (!normalized) {
    return { ok: false, error: 'No offline Windows root was specified.' };
  }

  let root: string | undefined;
  let windowsDir: string | undefined;
  const directWindows = joinUnderRoot(normalized, 'Windows');
  const directSystem = joinUnderRoot(directWindows, 'System32', 'config', 'SYSTEM');
  const directKernel = joinUnderRoot(directWindows, 'System32', 'ntoskrnl.exe');
  if (fileExists(fsProbe, directSystem) && fileExists(fsProbe, directKernel)) {
    root = normalized;
    windowsDir = directWindows;
  } else {
    // Caller passed the Windows directory itself (`...\Windows`).
    const selfSystem = joinUnderRoot(normalized, 'System32', 'config', 'SYSTEM');
    const selfKernel = joinUnderRoot(normalized, 'System32', 'ntoskrnl.exe');
    if (
      path.basename(normalized.replace(/[\\/]+$/, '')).toLowerCase() === 'windows' &&
      fileExists(fsProbe, selfSystem) &&
      fileExists(fsProbe, selfKernel)
    ) {
      windowsDir = normalized;
      root = parentOfWindowsDir(normalized);
    }
  }

  if (!root || !windowsDir) {
    return {
      ok: false,
      error:
        `No offline Windows installation found at ${normalized}. ` +
        'Expected Windows\\System32\\config\\SYSTEM and Windows\\System32\\ntoskrnl.exe ' +
        '(the restored volume may be BitLocker-encrypted, RAW, or not a Windows system partition).'
    };
  }

  const runningWindows = env.SystemRoot || env.windir || '';
  if (runningWindows) {
    const runningNorm = normalizeOfflineRoot(runningWindows);
    const runningRoot = parentOfWindowsDir(runningNorm);
    if (samePath(windowsDir, runningNorm) || samePath(root, runningRoot)) {
      return {
        ok: false,
        error:
          'Refusing to modify the currently running Windows installation. ' +
          'Run hardware adaptation from WinPE/recovery media or target an offline restored Windows volume.'
      };
    }
  }

  return { ok: true, root, windowsDir };
}

function collectInfFiles(
  dir: string,
  fsProbe: FsProbe,
  files: string[],
  depth = 0
): void {
  if (depth > 10 || files.length >= DRIVER_SCAN_LIMIT) return;
  let entries: fs.Dirent[];
  try {
    entries = fsProbe.readdirSync(dir, { withFileTypes: true }) as fs.Dirent[];
  } catch (error) {
    throw new Error(`Could not read driver directory ${dir}: ${errorMessage(error)}`, { cause: error });
  }
  for (const entry of entries) {
    if (files.length >= DRIVER_SCAN_LIMIT) return;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectInfFiles(full, fsProbe, files, depth + 1);
    } else if (entry.isFile() && /\.inf$/i.test(entry.name)) {
      files.push(full);
    }
  }
}

/**
 * Validate driver folders/files before anything is written. Every folder must
 * contain at least one `.inf` recursively; individual entries must be `.inf`
 * files. Duplicate paths are collapsed.
 */
export function validateDriverSources(
  driverPaths: string[],
  fsProbe: FsProbe = fs
): DriverSourceValidation {
  const rawPaths = (driverPaths ?? []).map((p) => String(p ?? '').trim()).filter(Boolean);
  if (rawPaths.length === 0) {
    return {
      ok: false,
      sources: [],
      error: 'At least one driver folder or .inf file is required for hardware adaptation.'
    };
  }
  const sources: DriverSource[] = [];
  const errors: string[] = [];
  const seen = new Set<string>();
  for (const raw of rawPaths) {
    const resolved = path.resolve(raw);
    const key = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
    if (seen.has(key)) continue;
    seen.add(key);
    let stat: fs.Stats;
    try {
      stat = fsProbe.statSync(resolved);
    } catch {
      errors.push(`Driver source not found: ${resolved}.`);
      continue;
    }
    if (stat.isDirectory()) {
      const infFiles: string[] = [];
      try {
        collectInfFiles(resolved, fsProbe, infFiles);
      } catch (error) {
        errors.push(errorMessage(error));
        continue;
      }
      if (infFiles.length >= DRIVER_SCAN_LIMIT) {
        errors.push(`Driver folder ${resolved} is too large to scan safely.`);
        continue;
      }
      if (infFiles.length === 0) {
        errors.push(`No .inf driver files found under ${resolved}.`);
        continue;
      }
      sources.push({ path: resolved, kind: 'directory', infCount: infFiles.length });
    } else if (stat.isFile()) {
      if (!/\.inf$/i.test(resolved)) {
        errors.push(`Driver source must be a .inf file or a folder containing .inf files: ${resolved}.`);
        continue;
      }
      sources.push({ path: resolved, kind: 'file', infCount: 1 });
    } else {
      errors.push(`Driver source is not a file or folder: ${resolved}.`);
    }
  }
  if (errors.length > 0) {
    return { ok: false, sources, error: errors.join(' ') };
  }
  return { ok: true, sources };
}

/** Build the DISM command line for one validated driver source. */
export function buildDismAddDriverArgs(
  offlineRoot: string,
  source: DriverSource,
  allowUnsignedDrivers = false
): string[] {
  const args = ['/English', `/Image:${offlineRoot}`, '/Add-Driver', `/Driver:${source.path}`];
  if (source.kind === 'directory') args.push('/Recurse');
  if (allowUnsignedDrivers) args.push('/ForceUnsigned');
  return args;
}

export function resolveDismExecutable(env: NodeJS.ProcessEnv = process.env): string {
  const root = env.SystemRoot || env.windir;
  if (root) {
    const candidate = path.join(root, 'System32', 'Dism.exe');
    if (fs.existsSync(candidate)) return candidate;
  }
  return 'Dism.exe';
}

export function resolveMountvolExecutable(env: NodeJS.ProcessEnv = process.env): string {
  const root = env.SystemRoot || env.windir;
  if (root) {
    const candidate = path.join(root, 'System32', 'mountvol.exe');
    if (fs.existsSync(candidate)) return candidate;
  }
  return 'mountvol.exe';
}

export function resolveRegExecutable(env: NodeJS.ProcessEnv = process.env): string {
  const root = env.SystemRoot || env.windir;
  if (root) {
    const candidate = path.join(root, 'System32', 'reg.exe');
    if (fs.existsSync(candidate)) return candidate;
  }
  return 'reg.exe';
}

export function resolveBcdbootExecutable(env: NodeJS.ProcessEnv = process.env): string {
  const root = env.SystemRoot || env.windir;
  if (root) {
    const candidate = path.join(root, 'System32', 'bcdboot.exe');
    if (fs.existsSync(candidate)) return candidate;
  }
  return 'bcdboot.exe';
}

// --- Phase 2: offline boot-critical service checks -------------------------

function decodeInfText(raw: Buffer): string {
  if (raw.length >= 2 && raw[0] === 0xff && raw[1] === 0xfe) {
    return raw.subarray(2).toString('utf16le');
  }
  if (raw.length >= 2 && raw[0] === 0xfe && raw[1] === 0xff) {
    const swapped = Buffer.from(raw.subarray(2));
    if (swapped.length % 2 === 0) swapped.swap16();
    return swapped.toString('utf16le');
  }
  return raw.toString('latin1');
}

function unquoteInfValue(value: string): string {
  const trimmed = value.trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

/** Split an INF comma-separated field list, respecting quotes. */
function splitInfFields(value: string): string[] {
  const out: string[] = [];
  let current = '';
  let quoted = false;
  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    if (ch === '"') {
      quoted = !quoted;
      current += ch;
    } else if (ch === ',' && !quoted) {
      out.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  out.push(current);
  return out;
}

/**
 * Parse an INF file for `AddService` declarations and their install-section
 * `StartType`/`ErrorControl` values. Handles UTF-16LE/BE and ASCII INF files.
 * Only explicit literal service names are returned (a `%token%` name cannot
 * be resolved without the INF Strings table and is skipped).
 */
export function parseInfServiceDeclarations(infPath: string): InfServiceDeclaration[] {
  let raw: Buffer;
  try {
    raw = fs.readFileSync(infPath);
  } catch {
    return [];
  }
  const text = decodeInfText(raw).replace(/\r\n?/g, '\n');
  const sections = new Map<string, string[]>();
  let current = '';
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith(';')) continue;
    if (line.startsWith('[')) {
      const close = line.indexOf(']');
      if (close > 1) {
        current = line.slice(1, close).trim().toLowerCase();
        if (!sections.has(current)) sections.set(current, []);
      }
      continue;
    }
    if (current) sections.get(current)!.push(line);
  }

  const declarations = new Map<string, InfServiceDeclaration>();
  for (const lines of sections.values()) {
    for (const line of lines) {
      const match = /^AddService\s*=\s*(.+)$/i.exec(line);
      if (!match) continue;
      const fields = splitInfFields(match[1]);
      const serviceName = unquoteInfValue(fields[0] ?? '');
      if (!serviceName || serviceName.includes('%')) continue;
      const installSection = (fields[2] ?? '').trim().toLowerCase();
      let startType: number | undefined;
      let errorControl: number | undefined;
      if (installSection) {
        for (const sectionLine of sections.get(installSection) ?? []) {
          const sep = sectionLine.indexOf('=');
          if (sep <= 0) continue;
          const key = sectionLine.slice(0, sep).trim().toLowerCase();
          const val = Number(unquoteInfValue(sectionLine.slice(sep + 1)));
          if (!Number.isInteger(val)) continue;
          if (key === 'starttype' && val >= 0 && val <= 4) startType = val;
          else if (key === 'errorcontrol' && val >= 0 && val <= 3) errorControl = val;
        }
      }
      const key = serviceName.toLowerCase();
      const existing = declarations.get(key);
      if (!existing) {
        declarations.set(key, {
          serviceName,
          ...(startType !== undefined ? { startType } : {}),
          ...(errorControl !== undefined ? { errorControl } : {}),
          infPath
        });
      } else {
        if (existing.startType === undefined && startType !== undefined) existing.startType = startType;
        if (existing.errorControl === undefined && errorControl !== undefined) existing.errorControl = errorControl;
      }
    }
  }
  return [...declarations.values()];
}

/** Collect AddService declarations from validated driver sources. */
export function collectInfServiceDeclarations(
  sources: DriverSource[],
  fsProbe: FsProbe = fs
): InfServiceDeclaration[] {
  const out: InfServiceDeclaration[] = [];
  const seen = new Set<string>();
  for (const source of sources) {
    let infFiles: string[];
    if (source.kind === 'file') {
      infFiles = [source.path];
    } else {
      infFiles = [];
      try {
        collectInfFiles(source.path, fsProbe, infFiles);
      } catch {
        continue;
      }
    }
    for (const inf of infFiles) {
      for (const decl of parseInfServiceDeclarations(inf)) {
        const key = `${inf.toLowerCase()}\u0000${decl.serviceName.toLowerCase()}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(decl);
      }
    }
  }
  return out;
}

interface RegValue {
  type: string;
  data: string;
}

function parseRegValues(output: string): Map<string, RegValue> {
  const values = new Map<string, RegValue>();
  for (const line of output.split(/\r?\n/)) {
    const match = /^\s+(.+?)\s+(REG_[A-Z_]+)\s+(.*)$/.exec(line);
    if (!match) continue;
    values.set(match[1].trim().toLowerCase(), { type: match[2], data: match[3].trim() });
  }
  return values;
}

function parseRegDword(raw: string | undefined): number | undefined {
  if (raw === undefined) return undefined;
  const text = raw.trim();
  if (/^0x[0-9a-f]+$/i.test(text)) return Number.parseInt(text, 16);
  if (/^\d+$/.test(text)) return Number.parseInt(text, 10);
  return undefined;
}

export interface OfflineBootServiceCheckOptions {
  windowsDir: string;
  declarations: InfServiceDeclaration[];
  repair: boolean;
  /** Remove stale Enum enumerator subkeys (ROOT and SWD are kept). */
  resetPnpDevices?: boolean;
  runCommand: AdaptCommandRunner;
  regPath: string;
  env?: NodeJS.ProcessEnv;
}

/**
 * Inspect the offline SYSTEM hive for services declared boot-start/system-start
 * by the injected INFs. With `repair: true`, a service whose offline `Start`
 * is not boot-start is changed to the INF's declared StartType and logged.
 * The hive is always unloaded (retried) before returning.
 */
export async function checkOfflineBootServices(
  options: OfflineBootServiceCheckOptions
): Promise<OfflineBootServiceReport> {
  const report: OfflineBootServiceReport = {
    checked: false,
    services: [],
    modified: [],
    warnings: []
  };
  const critical = options.declarations.filter(
    (decl) => decl.startType === 0 || decl.startType === 1
  );
  if (critical.length === 0 && !options.resetPnpDevices) return report;

  const mountKey = `HKLM\\OPBS_ADAPT_${process.pid}_${Date.now()}`;
  const hivePath = path.join(options.windowsDir, 'System32', 'config', 'SYSTEM');
  if (options.resetPnpDevices) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    let backupPath = `${hivePath}.opbs-backup-${stamp}.bak`;
    for (let n = 1; fs.existsSync(backupPath); n++) {
      backupPath = `${hivePath}.opbs-backup-${stamp}-${n}.bak`;
    }
    try {
      fs.copyFileSync(hivePath, backupPath);
      report.pnpDevices = {
        requested: true,
        performed: false,
        backupPath,
        removed: [],
        kept: []
      };
    } catch (error) {
      const message = `Could not back up the offline SYSTEM hive before PnP cleanup: ${errorMessage(error)}`;
      report.pnpDevices = {
        requested: true,
        performed: false,
        removed: [],
        kept: [],
        error: message
      };
      report.error = message;
      report.warnings.push(message);
      return report;
    }
  }
  const load = await options.runCommand(options.regPath, ['load', mountKey, hivePath], 60_000);
  if (!load.ok) {
    const detail = outputTail(load) || load.error || `exit ${load.exitCode ?? 'unknown'}`;
    report.error = `Could not load the offline SYSTEM hive (${hivePath}): ${detail}`;
    report.warnings.push(report.error);
    return report;
  }
  report.checked = true;

  try {
    let controlSet = 'ControlSet001';
    const select = await options.runCommand(
      options.regPath,
      ['query', `${mountKey}\\Select`, '/v', 'Current'],
      30_000
    );
    if (select.ok) {
      const current = parseRegDword(parseRegValues(select.stdout).get('current')?.data);
      if (current !== undefined && current >= 1 && current <= 999) {
        controlSet = `ControlSet${String(current).padStart(3, '0')}`;
      }
    } else {
      report.warnings.push(
        'Could not read Select\\Current from the offline SYSTEM hive; checking ControlSet001 instead.'
      );
    }
    report.controlSet = controlSet;

    for (const decl of critical) {
      const declared = decl.startType as 0 | 1;
      const state: OfflineBootServiceState = {
        service: decl.serviceName,
        infPath: decl.infPath,
        declaredStartType: declared,
        status: 'ok'
      };
      const serviceKey = `${mountKey}\\${controlSet}\\Services\\${decl.serviceName}`;
      const query = await options.runCommand(options.regPath, ['query', serviceKey], 30_000);
      if (!query.ok) {
        state.status = 'missing';
        state.detail = `Services\\${decl.serviceName} was not found in ${controlSet}`;
        report.services.push(state);
        report.warnings.push(
          `Boot-critical service ${decl.serviceName} (StartType ${declared} in ${path.basename(decl.infPath)}) ` +
            `has no ${controlSet}\\Services entry in the restored Windows. The driver package may need its ` +
            'vendor installer, or Windows may fail to boot on the new hardware.'
        );
        continue;
      }
      const values = parseRegValues(query.stdout);
      state.offlineStart = parseRegDword(values.get('start')?.data);
      const group = values.get('group');
      if (group) state.group = group.data;
      state.errorControl = parseRegDword(values.get('errorcontrol')?.data);

      // A boot-start driver (0) may satisfy a system-start declaration (1)
      // because it loads even earlier; anything else for StartType 0/1 is not
      // boot/system-start and should not be left silently.
      const startOk = state.offlineStart === declared || (declared === 1 && state.offlineStart === 0);
      if (startOk) {
        report.services.push(state);
        continue;
      }

      const mismatch = `Start is ${state.offlineStart ?? 'missing'} but INF StartType is ${declared}`;
      if (!options.repair) {
        state.status = 'mismatch';
        state.detail = mismatch;
        report.services.push(state);
        report.warnings.push(
          `Boot-critical service ${decl.serviceName} (${path.basename(decl.infPath)}) is not boot-start in the ` +
            `offline SYSTEM hive (${mismatch}). Re-run with boot-critical service repair enabled ` +
            '(hardwareAdapt.repairBootCriticalServices / --adapt-repair-boot-services) if Windows fails to boot.'
        );
        continue;
      }

      const add = await options.runCommand(
        options.regPath,
        [
          'add',
          serviceKey,
          '/v',
          'Start',
          '/t',
          'REG_DWORD',
          '/d',
          String(declared),
          '/f'
        ],
        30_000
      );
      if (!add.ok) {
        const detail = outputTail(add) || add.error || `exit ${add.exitCode ?? 'unknown'}`;
        state.status = 'error';
        state.detail = `${mismatch}; repair failed: ${detail}`;
        report.services.push(state);
        report.error = `Could not repair boot-critical service ${decl.serviceName}: ${detail}`;
        break;
      }
      const verify = await options.runCommand(options.regPath, ['query', serviceKey], 30_000);
      const verifiedStart = verify.ok
        ? parseRegDword(parseRegValues(verify.stdout).get('start')?.data)
        : undefined;
      if (verifiedStart !== declared && !(declared === 1 && verifiedStart === 0)) {
        state.status = 'error';
        state.detail = `${mismatch}; repair did not verify`;
        report.services.push(state);
        report.error = `Repair of boot-critical service ${decl.serviceName} did not verify (Start=${verifiedStart ?? 'missing'}).`;
        break;
      }
      report.modified.push({
        service: decl.serviceName,
        value: 'Start',
        from: state.offlineStart === undefined ? undefined : String(state.offlineStart),
        to: String(declared)
      });
      state.offlineStart = verifiedStart;
      state.status = 'repaired';
      state.detail = `repaired Start ${report.modified[report.modified.length - 1].from ?? 'missing'} -> ${declared}`;
      report.services.push(state);
      report.warnings.push(
        `Repaired offline boot-critical service ${decl.serviceName}: Start ${report.modified[report.modified.length - 1].from ?? 'missing'} -> ${declared} (${controlSet}).`
      );
    }

    if (options.resetPnpDevices && report.pnpDevices) {
      const pnp = report.pnpDevices;
      const enumKey = `${mountKey}\\${controlSet}\\Enum`;
      const enumFull = enumKey.replace(/^HKLM\\/i, 'HKEY_LOCAL_MACHINE\\');
      const queried = await options.runCommand(options.regPath, ['query', enumKey], 60_000);
      if (!queried.ok) {
        const detail = outputTail(queried) || queried.error || `exit ${queried.exitCode ?? 'unknown'}`;
        pnp.error = `Could not list the offline ${controlSet}\\Enum key before PnP cleanup: ${detail}`;
        report.error = report.error ? `${report.error}; ${pnp.error}` : pnp.error;
        report.warnings.push(pnp.error);
      } else {
        const children = new Set<string>();
        for (const rawLine of queried.stdout.split(/\r?\n/)) {
          const line = rawLine.trim();
          if (!/^HKEY_LOCAL_MACHINE\\/i.test(line)) continue;
          if (!line.toLowerCase().startsWith(`${enumFull.toLowerCase()}\\`)) continue;
          const rest = line.slice(enumFull.length + 1);
          if (!rest || rest.includes('\\')) continue;
          children.add(rest);
        }
        const keep = new Set(['root', 'swd']);
        const errors: string[] = [];
        for (const child of [...children].sort((a, b) => a.localeCompare(b))) {
          if (keep.has(child.toLowerCase())) {
            pnp.kept.push(child);
            continue;
          }
          const removed = await options.runCommand(
            options.regPath,
            ['delete', `${enumKey}\\${child}`, '/f'],
            60_000
          );
          if (removed.ok) {
            pnp.removed.push(child);
          } else {
            const detail = outputTail(removed) || removed.error || `exit ${removed.exitCode ?? 'unknown'}`;
            errors.push(`${child}: ${detail}`);
          }
        }
        if (errors.length > 0) {
          pnp.error = `Failed to remove stale Enum subkey(s): ${errors.join('; ')}`;
          report.error = report.error ? `${report.error}; ${pnp.error}` : pnp.error;
          report.warnings.push(pnp.error);
        } else {
          pnp.performed = true;
          report.warnings.push(
            `Offline PnP device state reset: removed ${pnp.removed.length} Enum enumerator key(s) ` +
              `(${pnp.removed.join(', ') || 'none'}); kept ${pnp.kept.join(', ') || 'none'}. ` +
              `SYSTEM hive backup: ${pnp.backupPath}.`
          );
        }
      }
    }
  } finally {
    let unloaded = false;
    let lastError = '';
    for (let attempt = 0; attempt < 3 && !unloaded; attempt++) {
      const unload = await options.runCommand(options.regPath, ['unload', mountKey], 60_000);
      if (unload.ok) {
        unloaded = true;
        break;
      }
      lastError = outputTail(unload) || unload.error || `exit ${unload.exitCode ?? 'unknown'}`;
    }
    if (!unloaded) {
      const message = `Could not unload the offline SYSTEM hive (${mountKey}): ${lastError}`;
      report.error = report.error ? `${report.error}; ${message}` : message;
      report.warnings.push(message);
    }
  }
  return report;
}

export interface HardwareAdaptRunOptions {
  windowsRoot: string;
  config: HardwareAdaptConfig;
  /** Resolved restored boot/system partition for bcdboot (Phase 3). */
  bootRefreshTarget?: Pick<BootRefreshTarget, 'firmware' | 'root' | 'driveLetter'>;
  runCommand?: AdaptCommandRunner;
  dismPath?: string;
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  fsProbe?: FsProbe;
  onProgress?: (message: string) => void;
}

/**
 * Inject the configured driver folders into one offline Windows root with
 * DISM. Does not assign drive letters or discover volumes; callers pass a
 * validated root (or use `adaptRestoredWindows`).
 */
export async function runHardwareAdaptation(
  options: HardwareAdaptRunOptions
): Promise<HardwareAdaptResult> {
  const platform = options.platform ?? process.platform;
  const warnings: string[] = [];
  if (platform !== 'win32') {
    return {
      ok: false,
      attempted: false,
      drivers: [],
      warnings,
      error: 'Hardware adaptation (offline Windows driver injection) is only available on Windows.'
    };
  }
  const { config } = options;
  if (!config || !Array.isArray(config.driverPaths)) {
    return {
      ok: false,
      attempted: false,
      drivers: [],
      warnings,
      error: 'Hardware adaptation config is missing driverPaths.'
    };
  }
  const driverValidation = validateDriverSources(config.driverPaths, options.fsProbe ?? fs);
  if (!driverValidation.ok) {
    return {
      ok: false,
      attempted: false,
      drivers: [],
      warnings,
      error: driverValidation.error
    };
  }
  const rootValidation = validateOfflineWindowsRoot(
    options.windowsRoot,
    options.env ?? process.env,
    options.fsProbe ?? fs
  );
  if (!rootValidation.ok || !rootValidation.root) {
    return {
      ok: false,
      attempted: false,
      drivers: [],
      warnings,
      error: rootValidation.error
    };
  }

  if (config.allowUnsignedDrivers) {
    warnings.push(
      'Unsigned drivers were allowed for this adaptation (/ForceUnsigned); only use trusted driver packages.'
    );
  }
  const root = rootValidation.root;
  const dism = options.dismPath ?? resolveDismExecutable(options.env ?? process.env);
  const runner = options.runCommand ?? defaultCommandRunner;
  const timeoutMs =
    config.timeoutMs && config.timeoutMs > 0 ? Math.floor(config.timeoutMs) : DEFAULT_DISM_TIMEOUT_MS;
  const drivers: DriverInjectionResult[] = [];

  for (const source of driverValidation.sources) {
    const args = buildDismAddDriverArgs(root, source, config.allowUnsignedDrivers === true);
    const started = Date.now();
    logger.info(
      `Hardware adaptation: injecting drivers from ${source.path} (${source.infCount} INF file(s)).`
    );
    options.onProgress?.(`Injecting drivers from ${source.path}...`);
    const result = await runner(dism, args, timeoutMs);
    const durationMs = Date.now() - started;
    const entry: DriverInjectionResult = {
      path: source.path,
      kind: source.kind,
      infCount: source.infCount,
      ok: result.ok,
      exitCode: result.exitCode,
      durationMs
    };
    if (!result.ok) {
      const tail = outputTail(result);
      const detail = result.error || `exit ${result.exitCode ?? 'unknown'}`;
      entry.error = `DISM /Add-Driver failed for ${source.path} (${detail})${tail ? `: ${tail}` : ''}`;
      if (tail) entry.outputTail = tail;
      drivers.push(entry);
      warnings.push(`Hardware adaptation stopped at ${source.path}; earlier drivers remain applied.`);
      logger.warn(entry.error);
      return {
        ok: false,
        attempted: true,
        windowsRoot: root,
        drivers,
        warnings,
        error: entry.error
      };
    }
    drivers.push(entry);
    logger.info(`Hardware adaptation: ${source.infCount} driver file(s) injected from ${source.path}.`);
  }

  // Phase 2: inspect the offline SYSTEM hive for driver services declared
  // boot/system-start by the supplied INFs. Only load the hive when there is
  // something to check; repair is opt-in and logged.
  const declarations = collectInfServiceDeclarations(driverValidation.sources, options.fsProbe ?? fs);
  let bootServices: OfflineBootServiceReport | undefined;
  if (
    declarations.some((decl) => decl.startType === 0 || decl.startType === 1) ||
    config.resetPnpDevices === true
  ) {
    const env = options.env ?? process.env;
    bootServices = await checkOfflineBootServices({
      windowsDir: rootValidation.windowsDir!,
      declarations,
      repair: config.repairBootCriticalServices === true,
      resetPnpDevices: config.resetPnpDevices === true,
      runCommand: runner,
      regPath: resolveRegExecutable(env),
      env
    });
    warnings.push(...bootServices.warnings);
    const fatal =
      bootServices.checked ||
      config.repairBootCriticalServices === true ||
      config.resetPnpDevices === true;
    if (bootServices.error && fatal) {
      return {
        ok: false,
        attempted: true,
        windowsRoot: root,
        drivers,
        bootServices,
        warnings,
        error: bootServices.error
      };
    }
  }

  // Phase 3: refresh boot files with bcdboot when explicitly requested and a
  // boot/system partition was resolved by adaptRestoredWindows.
  let bootRefresh: BootRefreshResult | undefined;
  if (config.refreshBootFiles) {
    const target = options.bootRefreshTarget;
    if (!target) {
      const error =
        'Boot file refresh was requested but no restored boot/system partition was resolved. ' +
        'Restore the ESP/system partition too or set hardwareAdapt.bootPartitionRoot.';
      warnings.push(error);
      return {
        ok: false,
        attempted: true,
        windowsRoot: root,
        drivers,
        ...(bootServices ? { bootServices } : {}),
        warnings,
        error
      };
    }
    const env = options.env ?? process.env;
    const bcdboot = resolveBcdbootExecutable(env);
    const windowsDir = rootValidation.windowsDir!;
    const args = buildBcdbootArgs(windowsDir, target.driveLetter, target.firmware);
    options.onProgress?.(`Refreshing ${target.firmware.toUpperCase()} boot files with bcdboot...`);
    logger.info(
      `Hardware adaptation: refreshing ${target.firmware.toUpperCase()} boot files on ${target.root} (${target.driveLetter}:) with bcdboot.`
    );
    const result = await runner(bcdboot, args, Math.min(timeoutMs, 120_000));
    const bcdPath =
      target.firmware === 'uefi'
        ? joinUnderRoot(target.root, 'EFI', 'Microsoft', 'Boot', 'BCD')
        : joinUnderRoot(target.root, 'Boot', 'BCD');
    const verified = result.ok ? fileExists(options.fsProbe ?? fs, bcdPath) : undefined;
    const refresh: BootRefreshResult = {
      requested: true,
      performed: result.ok,
      firmware: target.firmware,
      windowsDir,
      bootPartitionRoot: target.root,
      driveLetter: target.driveLetter,
      exitCode: result.exitCode,
      ...(verified !== undefined ? { verified } : {})
    };
    if (!result.ok) {
      const tail = outputTail(result);
      const detail = result.error || `exit ${result.exitCode ?? 'unknown'}`;
      refresh.error = `bcdboot failed (${detail})${tail ? `: ${tail}` : ''}`;
      if (tail) refresh.outputTail = tail;
      warnings.push(refresh.error);
      logger.warn(refresh.error);
      return {
        ok: false,
        attempted: true,
        windowsRoot: root,
        drivers,
        ...(bootServices ? { bootServices } : {}),
        bootRefresh: refresh,
        warnings,
        error: refresh.error
      };
    }
    if (!verified) {
      warnings.push(`bcdboot completed but the expected BCD file was not found at ${bcdPath}.`);
    } else {
      logger.info(`Hardware adaptation: bcdboot wrote ${bcdPath}.`);
    }
    bootRefresh = refresh;
  }

  return {
    ok: true,
    attempted: true,
    windowsRoot: root,
    drivers,
    ...(bootServices ? { bootServices } : {}),
    ...(bootRefresh ? { bootRefresh } : {}),
    warnings
  };
}

/** Minimal target shape needed to find the restored offline Windows volume. */
export interface AdaptTargetRef {
  diskIndex: number;
  partitionIndex: number;
  offset: number;
  label: string;
}

export interface NativeAdaptVolumeApi {
  getVolumePath?(diskIndex: number, partitionOffset: number): string;
  updateDiskProperties?(devicePath: string): boolean;
  getPhysicalDrivePath?(diskIndex: number): string;
}

export interface ResolvedRestoredWindowsRoot {
  ok: boolean;
  root?: string;
  volumePath?: string;
  temporaryDriveLetter?: string;
  cleanup?: () => Promise<void>;
  /** Resolved boot/system partition when `refreshBootFiles` was requested. */
  bootRefresh?: BootRefreshTarget;
  warnings: string[];
  error?: string;
}

export interface ResolveRestoredWindowsRootOptions {
  config: HardwareAdaptConfig;
  targets: AdaptTargetRef[];
  native: NativeAdaptVolumeApi;
  fsProbe?: FsProbe;
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  runCommand?: AdaptCommandRunner;
  /** How long to wait for restored partitions to appear as volumes. */
  waitForVolumesMs?: number;
  sleep?: (ms: number) => Promise<void>;
  mountvolPath?: string;
}

function driveLetterOfPath(value: string): string {
  const match = /^([A-Za-z]):/.exec(value.trim());
  return match ? match[1].toUpperCase() : '';
}

/** Build the bcdboot arguments for a UEFI (ESP) or BIOS (system partition) refresh. */
export function buildBcdbootArgs(
  offlineWindowsDir: string,
  bootDriveLetter: string,
  firmware: 'uefi' | 'bios'
): string[] {
  const raw = String(bootDriveLetter ?? '').trim();
  const letter =
    driveLetterOfPath(raw) || /^([A-Za-z]):?$/.exec(raw)?.[1]?.toUpperCase() || '';
  if (!letter) {
    throw new Error(`bcdboot needs a drive letter for /s; got "${bootDriveLetter}".`);
  }
  return [
    offlineWindowsDir,
    '/s',
    `${letter}:`,
    '/f',
    firmware === 'uefi' ? 'UEFI' : 'BIOS'
  ];
}

function dirExists(fsProbe: FsProbe, dir: string): boolean {
  try {
    return fsProbe.statSync(dir).isDirectory();
  } catch {
    return false;
  }
}

function hasUefiEspMarkers(fsProbe: FsProbe, root: string): boolean {
  return dirExists(fsProbe, joinUnderRoot(root, 'EFI'));
}

function hasBiosSystemMarkers(fsProbe: FsProbe, root: string): boolean {
  return (
    fileExists(fsProbe, joinUnderRoot(root, 'bootmgr')) ||
    fileExists(fsProbe, joinUnderRoot(root, 'Boot', 'BCD'))
  );
}

function hasFirmwareMarkers(
  fsProbe: FsProbe,
  root: string,
  firmware: 'uefi' | 'bios'
): boolean {
  return firmware === 'uefi'
    ? hasUefiEspMarkers(fsProbe, root)
    : hasBiosSystemMarkers(fsProbe, root);
}

function detectBootFirmware(fsProbe: FsProbe, root: string): 'uefi' | 'bios' | undefined {
  if (hasUefiEspMarkers(fsProbe, root)) return 'uefi';
  if (hasBiosSystemMarkers(fsProbe, root)) return 'bios';
  return undefined;
}

function isDriveRootPath(value: string): boolean {
  return /^[A-Za-z]:\\$/.test(value);
}

function combineCleanups(
  ...fns: Array<(() => Promise<void>) | undefined>
): (() => Promise<void>) | undefined {
  const active = fns.filter((fn): fn is () => Promise<void> => typeof fn === 'function');
  if (active.length === 0) return undefined;
  if (active.length === 1) return active[0];
  let done = false;
  return async () => {
    if (done) return;
    done = true;
    for (const fn of active) {
      try {
        await fn();
      } catch (error) {
        logger.warn(`Hardware adaptation cleanup failed: ${errorMessage(error)}`);
      }
    }
  };
}

async function mountVolumeWithTemporaryLetter(
  volumePath: string,
  options: ResolveRestoredWindowsRootOptions,
  fsProbe: FsProbe,
  isValidRoot: (driveRoot: string) => boolean
): Promise<{ ok: boolean; root?: string; driveLetter?: string; cleanup?: () => Promise<void>; error?: string }> {
  const env = options.env ?? process.env;
  const runner = options.runCommand ?? defaultCommandRunner;
  const mountvol = options.mountvolPath ?? resolveMountvolExecutable(env);
  const systemLetter = driveLetterOfPath(env.SystemDrive || '') || driveLetterOfPath(env.SystemRoot || '');
  const failures: string[] = [];
  for (let code = 90; code >= 68; code--) {
    // Z: down to D:, avoiding the running system drive and assigned letters.
    const letter = String.fromCharCode(code);
    if (letter === systemLetter) continue;
    const driveRoot = `${letter}:\\`;
    if (fsProbe.existsSync(driveRoot)) continue;
    const mounted = await runner(mountvol, [`${letter}:`, volumePath], 30_000);
    if (!mounted.ok) {
      const detail = outputTail(mounted) || mounted.error || `exit ${mounted.exitCode ?? 'unknown'}`;
      failures.push(`${letter}: ${detail}`);
      continue;
    }
    if (!isValidRoot(driveRoot)) {
      await runner(mountvol, [`${letter}:`, '/D'], 30_000);
      failures.push(`${letter}: mounted volume does not contain the expected files`);
      continue;
    }
    let cleaned = false;
    const cleanup = async (): Promise<void> => {
      if (cleaned) return;
      cleaned = true;
      const res = await runner(mountvol, [`${letter}:`, '/D'], 30_000);
      if (!res.ok) {
        logger.warn(`Hardware adaptation: could not remove temporary drive letter ${letter}: ${outputTail(res) || res.error || 'unknown error'}`);
      }
    };
    return { ok: true, root: driveRoot, driveLetter: letter, cleanup };
  }
  return {
    ok: false,
    error: failures.length > 0 ? failures.join('; ') : 'no free drive letter was available for the restored Windows volume'
  };
}

async function resolveBootRefreshTarget(input: {
  config: HardwareAdaptConfig;
  windowsRoot: string;
  windowsVolumePath?: string;
  volumes: string[];
  options: ResolveRestoredWindowsRootOptions;
  fsProbe: FsProbe;
}): Promise<{
  ok: boolean;
  target?: BootRefreshTarget;
  cleanup?: () => Promise<void>;
  warnings: string[];
  error?: string;
}> {
  const warnings: string[] = [];
  const { config, fsProbe } = input;
  if (!config.refreshBootFiles) return { ok: true, warnings };

  let firmware = config.bootFirmware;
  let bootVolume: string | undefined;

  if (config.bootPartitionRoot) {
    const normalized = normalizeOfflineRoot(config.bootPartitionRoot);
    if (!normalized || (!isVolumeGuidPath(normalized) && !isDriveRootPath(normalized))) {
      return {
        ok: false,
        warnings,
        error:
          `Boot partition root must be a drive root (e.g. S:\\) or a \\\\?\\Volume{...}\\ path: ` +
          `${config.bootPartitionRoot}.`
      };
    }
    if (!isVolumeGuidPath(normalized)) {
      if (!dirExists(fsProbe, normalized)) {
        return { ok: false, warnings, error: `Boot partition root not found: ${config.bootPartitionRoot}.` };
      }
      if (!firmware) {
        const detected = detectBootFirmware(fsProbe, normalized);
        if (!detected) {
          return {
            ok: false,
            warnings,
            error:
              `Cannot detect the firmware mode of boot partition root ${normalized}: ` +
              'no EFI directory or bootmgr/Boot\\BCD found. Set bootFirmware to uefi or bios.'
          };
        }
        firmware = detected;
      } else if (!hasFirmwareMarkers(fsProbe, normalized, firmware)) {
        const detected = detectBootFirmware(fsProbe, normalized);
        return {
          ok: false,
          warnings,
          error:
            `Boot partition root ${normalized} does not look like a ${firmware.toUpperCase()} boot partition` +
            `${detected ? ` (it looks like ${detected.toUpperCase()})` : ''}.`
        };
      }
    }
    bootVolume = normalized;
  } else {
    if (input.volumes.length === 0) {
      return {
        ok: false,
        warnings,
        error:
          'Boot file refresh needs a restored EFI System Partition/system partition; ' +
          'none was found among the restored volumes. Set bootPartitionRoot explicitly.'
      };
    }
    const espVolumes = input.volumes.filter((v) => hasUefiEspMarkers(fsProbe, v));
    const biosVolumes = input.volumes.filter((v) => hasBiosSystemMarkers(fsProbe, v));
    if (!firmware) {
      if (espVolumes.length > 0) firmware = 'uefi';
      else if (biosVolumes.length > 0) firmware = 'bios';
      else {
        return {
          ok: false,
          warnings,
          error:
            'Cannot detect the target firmware mode for boot refresh: no restored volume contains an EFI ' +
            'System Partition (EFI directory) or BIOS system partition markers (bootmgr / Boot\\BCD). ' +
            'Set bootFirmware and bootPartitionRoot explicitly, or restore the ESP/system partition too.'
        };
      }
    }
    const candidates = firmware === 'uefi' ? espVolumes : biosVolumes;
    if (candidates.length === 0) {
      return {
        ok: false,
        warnings,
        error:
          `No restored ${firmware === 'uefi' ? 'EFI System Partition (EFI directory)' : 'BIOS system partition (bootmgr / Boot\\BCD)'} ` +
          `was found for firmware mode ${firmware}. Restore that partition too or set bootPartitionRoot.`
      };
    }
    if (candidates.length > 1) {
      return {
        ok: false,
        warnings,
        error:
          `Multiple ${firmware === 'uefi' ? 'EFI System Partitions' : 'BIOS boot partitions'} were found ` +
          `(${candidates.join(', ')}); set bootPartitionRoot to choose the target.`
      };
    }
    bootVolume = candidates[0];
  }

  // Reuse the already-resolved Windows root when the boot partition is the
  // same volume (single-partition BIOS installs or explicit same-root setup).
  const bootNormalized = ensureTrailingSlash(bootVolume);
  const windowsVolume = input.windowsVolumePath ? ensureTrailingSlash(input.windowsVolumePath) : undefined;
  const sameAsWindows =
    samePath(bootVolume, input.windowsRoot) || samePath(bootNormalized, input.windowsRoot) ||
    (windowsVolume !== undefined && samePath(bootNormalized, windowsVolume));
  if (sameAsWindows) {
    const root = ensureTrailingSlash(normalizeOfflineRoot(input.windowsRoot));
    const letter = driveLetterOfPath(root);
    if (letter) {
      let resolvedFirmware = firmware;
      if (!resolvedFirmware) {
        resolvedFirmware = detectBootFirmware(fsProbe, root);
        if (!resolvedFirmware) {
          return {
            ok: false,
            warnings,
            error:
              `Cannot detect the firmware mode of the boot partition on ${root}: ` +
              'no EFI directory or bootmgr/Boot\\BCD found. Set bootFirmware to uefi or bios.'
          };
        }
      } else if (!hasFirmwareMarkers(fsProbe, root, resolvedFirmware)) {
        const detected = detectBootFirmware(fsProbe, root);
        return {
          ok: false,
          warnings,
          error:
            `The boot partition on ${root} does not look like a ${resolvedFirmware.toUpperCase()} boot partition` +
            `${detected ? ` (it looks like ${detected.toUpperCase()})` : ''}.`
        };
      }
      return {
        ok: true,
        target: {
          firmware: resolvedFirmware,
          root,
          ...(windowsVolume ? { volumePath: windowsVolume } : { volumePath: bootVolume }),
          driveLetter: letter
        },
        warnings
      };
    }
  }

  if (isVolumeGuidPath(bootVolume)) {
    const firmwareBeforeMount = firmware;
    const mounted = await mountVolumeWithTemporaryLetter(
      bootVolume,
      input.options,
      fsProbe,
      (driveRoot) =>
        firmwareBeforeMount === 'uefi'
          ? hasUefiEspMarkers(fsProbe, driveRoot)
          : firmwareBeforeMount === 'bios'
            ? hasBiosSystemMarkers(fsProbe, driveRoot)
            : hasUefiEspMarkers(fsProbe, driveRoot) || hasBiosSystemMarkers(fsProbe, driveRoot)
    );
    if (!mounted.ok || !mounted.root || !mounted.driveLetter) {
      return {
        ok: false,
        warnings,
        error:
          `Could not assign a temporary drive letter to the boot volume ${bootVolume}: ` +
          `${mounted.error ?? 'mountvol failed'}.`
      };
    }
    let mountedFirmware = firmwareBeforeMount;
    if (!mountedFirmware) {
      mountedFirmware = detectBootFirmware(fsProbe, mounted.root);
      if (!mountedFirmware) {
        if (mounted.cleanup) {
          try {
            await mounted.cleanup();
          } catch {
            /* logged by cleanup */
          }
        }
        return {
          ok: false,
          warnings,
          error:
            `Cannot detect the firmware mode of the boot volume ${bootVolume}: ` +
            'no EFI directory or bootmgr/Boot\\BCD found. Set bootFirmware to uefi or bios.'
        };
      }
    }
    return {
      ok: true,
      target: {
        firmware: mountedFirmware,
        root: mounted.root,
        volumePath: bootVolume,
        driveLetter: mounted.driveLetter,
        temporaryDriveLetter: mounted.driveLetter
      },
      cleanup: mounted.cleanup,
      warnings
    };
  }

  const root = ensureTrailingSlash(normalizeOfflineRoot(bootVolume));
  const letter = driveLetterOfPath(root);
  if (!letter) {
    return {
      ok: false,
      warnings,
      error: `Boot partition root ${bootVolume} has no drive letter; bcdboot /s needs a mounted volume letter.`
    };
  }
  return {
    ok: true,
    target: {
      firmware: firmware as 'uefi' | 'bios',
      root,
      volumePath: config.bootPartitionRoot ? root : bootVolume,
      driveLetter: letter
    },
    warnings
  };
}

/**
 * Find the restored offline Windows volume among the restore targets. An
 * explicit `config.windowsRoot` skips discovery. Otherwise volumes are mapped
 * through the native `getVolumePath` API and probed for Windows markers; a
 * volume GUID path is temporarily mounted at a free drive letter for DISM
 * (removed by the returned cleanup callback).
 */
export async function resolveRestoredWindowsRoot(
  options: ResolveRestoredWindowsRootOptions
): Promise<ResolvedRestoredWindowsRoot> {
  const warnings: string[] = [];
  const fsProbe = options.fsProbe ?? fs;
  const env = options.env ?? process.env;
  const platform = options.platform ?? process.platform;

  if (options.config?.windowsRoot) {
    const validation = validateOfflineWindowsRoot(options.config.windowsRoot, env, fsProbe);
    if (!validation.ok || !validation.root) {
      return { ok: false, warnings, error: validation.error };
    }
    if (options.config.refreshBootFiles) {
      const boot = await resolveBootRefreshTarget({
        config: options.config,
        windowsRoot: validation.root,
        windowsVolumePath: validation.root,
        volumes: [validation.root],
        options,
        fsProbe
      });
      if (!boot.ok || !boot.target) {
        if (boot.cleanup) {
          try {
            await boot.cleanup();
          } catch {
            /* logged by cleanup */
          }
        }
        return { ok: false, warnings: [...warnings, ...boot.warnings], error: boot.error };
      }
      return {
        ok: true,
        root: validation.root,
        volumePath: validation.root,
        ...(boot.cleanup ? { cleanup: boot.cleanup } : {}),
        bootRefresh: boot.target,
        warnings: [...warnings, ...boot.warnings]
      };
    }
    return { ok: true, root: validation.root, volumePath: validation.root, warnings };
  }

  if (platform !== 'win32') {
    return {
      ok: false,
      warnings,
      error: 'Restored Windows volume discovery is only available on Windows.'
    };
  }
  if (typeof options.native.getVolumePath !== 'function') {
    return {
      ok: false,
      warnings,
      error: 'The native disk API cannot map restored partitions to volumes (getVolumePath is unavailable).'
    };
  }

  // Ask Windows to re-read each restored target disk before waiting for
  // volume arrival (the helper may have written a fresh partition table).
  if (options.native.updateDiskProperties && options.native.getPhysicalDrivePath) {
    const disks = new Set(options.targets.map((t) => t.diskIndex));
    for (const disk of disks) {
      try {
        options.native.updateDiskProperties(options.native.getPhysicalDrivePath(disk));
      } catch {
        /* best-effort; volume arrival wait below still applies */
      }
    }
  }

  const waitMs = options.waitForVolumesMs ?? DEFAULT_VOLUME_WAIT_MS;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const volumeByTarget = new Map<string, string>();
  const keyOf = (target: AdaptTargetRef): string => `${target.diskIndex}:${target.partitionIndex}:${target.offset}`;
  const deadline = Date.now() + Math.max(0, waitMs);
  for (;;) {
    let allFound = true;
    for (const target of options.targets) {
      const key = keyOf(target);
      if (volumeByTarget.has(key)) continue;
      let volume: string;
      try {
        volume = String(options.native.getVolumePath(target.diskIndex, target.offset) || '').trim();
      } catch {
        volume = '';
      }
      if (volume) volumeByTarget.set(key, volume);
      else allFound = false;
    }
    if (allFound || Date.now() >= deadline) break;
    await sleep(Math.min(250, Math.max(1, deadline - Date.now())));
  }

  const distinctVolumes = [...new Set([...volumeByTarget.values()].map((v) => ensureTrailingSlash(v)))];
  if (distinctVolumes.length === 0) {
    return {
      ok: false,
      warnings,
      error:
        `None of the ${options.targets.length} restored partition(s) appeared as a Windows volume. ` +
        'The restored system may be BitLocker-encrypted, RAW, or on a disk Windows did not re-scan.'
    };
  }

  const candidates: Array<{ volumePath: string; root: string }> = [];
  for (const volumePath of distinctVolumes) {
    const validation = validateOfflineWindowsRoot(volumePath, env, fsProbe);
    if (validation.ok && validation.root) candidates.push({ volumePath, root: validation.root });
  }
  if (candidates.length === 0) {
    return {
      ok: false,
      warnings,
      error:
        `None of the restored Windows volumes (${distinctVolumes.join(', ')}) contains a complete offline Windows installation. ` +
        'The restored system may be BitLocker-encrypted, RAW, or these targets are not the Windows system partition.'
    };
  }
  if (candidates.length > 1) {
    return {
      ok: false,
      warnings,
      error:
        `Multiple restored Windows installations were found (${candidates.map((c) => c.volumePath).join(', ')}). ` +
        'Set hardwareAdapt.windowsRoot explicitly to choose one.'
    };
  }

  const chosen = candidates[0];
  const finish = async (
    root: string,
    volumePath: string,
    temporaryDriveLetter?: string,
    cleanup?: () => Promise<void>
  ): Promise<ResolvedRestoredWindowsRoot> => {
    if (options.config.refreshBootFiles) {
      const boot = await resolveBootRefreshTarget({
        config: options.config,
        windowsRoot: root,
        windowsVolumePath: volumePath,
        volumes: distinctVolumes,
        options,
        fsProbe
      });
      if (!boot.ok || !boot.target) {
        if (cleanup) {
          try {
            await cleanup();
          } catch {
            /* best-effort cleanup before returning the resolution error */
          }
        }
        if (boot.cleanup) {
          try {
            await boot.cleanup();
          } catch {
            /* logged by cleanup */
          }
        }
        return { ok: false, warnings: [...warnings, ...boot.warnings], error: boot.error };
      }
      const combinedCleanup = combineCleanups(cleanup, boot.cleanup);
      return {
        ok: true,
        root,
        volumePath,
        ...(temporaryDriveLetter ? { temporaryDriveLetter } : {}),
        ...(combinedCleanup ? { cleanup: combinedCleanup } : {}),
        bootRefresh: boot.target,
        warnings: [...warnings, ...boot.warnings]
      };
    }
    return {
      ok: true,
      root,
      volumePath,
      ...(temporaryDriveLetter ? { temporaryDriveLetter } : {}),
      ...(cleanup ? { cleanup } : {}),
      warnings
    };
  };

  if (isVolumeGuidPath(chosen.volumePath)) {
    const mounted = await mountVolumeWithTemporaryLetter(
      chosen.volumePath,
      options,
      fsProbe,
      (driveRoot) =>
        fileExists(fsProbe, `${driveRoot}Windows\\System32\\config\\SYSTEM`) &&
        fileExists(fsProbe, `${driveRoot}Windows\\System32\\ntoskrnl.exe`)
    );
    if (mounted.ok && mounted.root && mounted.driveLetter) {
      return finish(mounted.root, chosen.volumePath, mounted.driveLetter, mounted.cleanup);
    }
    warnings.push(
      `Could not assign a temporary drive letter to ${chosen.volumePath} (${mounted.error ?? 'mountvol failed'}); ` +
        'passing the volume path to DISM directly.'
    );
    return finish(chosen.root, chosen.volumePath);
  }
  return finish(chosen.root, chosen.volumePath);
}

export interface AdaptRestoredWindowsOptions extends ResolveRestoredWindowsRootOptions {
  /** Optional explicit DISM executable (tests or custom ADK installation). */
  dismPath?: string;
  onProgress?: (message: string) => void;
}

/**
 * End-to-end post-restore adaptation: discover the offline Windows root,
 * inject the configured drivers with DISM, and clean up any temporary drive
 * mapping. Never throws for validation/DISM failures; returns a structured
 * result so the restore result can report `ok:true` (disk restored) with
 * `hardwareAdapt.ok:false` (adaptation failed).
 */
export async function adaptRestoredWindows(
  options: AdaptRestoredWindowsOptions
): Promise<HardwareAdaptResult> {
  const resolved = await resolveRestoredWindowsRoot(options);
  if (!resolved.ok || !resolved.root) {
    return {
      ok: false,
      attempted: false,
      drivers: [],
      warnings: resolved.warnings,
      error: resolved.error
    };
  }
  try {
    const result = await runHardwareAdaptation({
      windowsRoot: resolved.root,
      config: options.config,
      ...(resolved.bootRefresh
        ? {
            bootRefreshTarget: {
              firmware: resolved.bootRefresh.firmware,
              root: resolved.bootRefresh.root,
              driveLetter: resolved.bootRefresh.driveLetter
            }
          }
        : {}),
      runCommand: options.runCommand,
      dismPath: options.dismPath,
      platform: options.platform,
      env: options.env,
      fsProbe: options.fsProbe,
      onProgress: options.onProgress
    });
    return { ...result, warnings: [...resolved.warnings, ...result.warnings] };
  } finally {
    if (resolved.cleanup) {
      try {
        await resolved.cleanup();
      } catch (error) {
        logger.warn(`Hardware adaptation cleanup failed: ${errorMessage(error)}`);
      }
    }
  }
}
