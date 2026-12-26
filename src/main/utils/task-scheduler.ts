import { execFile, spawn } from 'child_process';
import { promisify } from 'util';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { logger } from './logger';
import { encryptSecret } from './secret-store';
import { windowsPowerShellEnv } from './powershell-env';
import { JobPriority, normalizeJobPriority } from './process-priority';
import type { SnapshotHooksSpec } from '../imaging/snapshot-hooks';
import type { SnapshotAdapterSpec } from '../imaging/snapshot-adapters';
import type { DatabaseScanMode } from '../backup/database-footprints';

/**
 * `electron` is required lazily so the WinPE CLI (plain node.exe) can load this
 * module without crashing. It is only used when the app is unpackaged (dev).
 */
function electronApp(): typeof import('electron').app | undefined {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('electron').app;
  } catch {
    return undefined;
  }
}

const execFileAsync = promisify(execFile);

// Resolve schtasks.exe via System32: PATH may not include System32 in some
// shells (e.g. spawned from a dev build), which breaks execFile resolution.
const schtasksExe = process.env.SystemRoot
  ? path.join(process.env.SystemRoot, 'System32', 'schtasks.exe')
  : 'schtasks';

const powershellExe = process.env.SystemRoot
  ? path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  : 'powershell.exe';

const regExe = process.env.SystemRoot
  ? path.join(process.env.SystemRoot, 'System32', 'reg.exe')
  : 'reg';

export interface ScheduledTaskOptions {
  /** 24h HH:MM start time for daily tasks (ignored with onLogin). */
  time?: string;
  onLogin?: boolean;
  /** Schedule type: daily (default), weekly, or monthly. */
  scheduleType?: 'daily' | 'weekly' | 'monthly';
  /** For weekly: day-of-week names (e.g. ['MON','WED','FRI']).
   *  For monthly: day-of-month number (e.g. 15). */
  scheduleDays?: string[] | number;
  /** Run as SYSTEM: no UAC prompt, runs without an interactive logon. */
  asSystem?: boolean;
  /** Run level for user tasks. Defaults to 'high' (runs elevated, no prompt).
   *  'user' creates a non-elevated task that can be registered without admin. */
  runLevel?: 'high' | 'user';
  overwrite?: boolean;
}

export const UNATTENDED_TASK_PREFIX = 'OPBS Backup';

export interface ScheduledTaskInfo {
  name: string;
  nextRun: string;
  status: string;
  runAs: string;
}

/**
 * Build the schtasks.exe arguments for creating a task that launches
 * `commandLine` (a single quoted command-with-args string).
 */
export function buildSchTasksArgs(
  name: string,
  commandLine: string,
  options: ScheduledTaskOptions = {}
): string[] {
  const args = [
    '/Create',
    '/TN',
    name,
    '/TR',
    `"${commandLine}"`,
    ...(options.overwrite === false ? [] : ['/F'])
  ];

  if (options.onLogin) {
    args.push('/SC', 'ONLOGON');
  } else {
    const st = options.scheduleType ?? 'daily';
    const time = options.time ?? '02:00';
    if (st === 'weekly') {
      args.push('/SC', 'WEEKLY', '/ST', time);
      if (options.scheduleDays && Array.isArray(options.scheduleDays)) {
        args.push('/D', options.scheduleDays.join(','));
      }
    } else if (st === 'monthly') {
      args.push('/SC', 'MONTHLY', '/ST', time);
      if (options.scheduleDays !== undefined && typeof options.scheduleDays === 'number') {
        args.push('/D', String(options.scheduleDays));
      }
    } else {
      args.push('/SC', 'DAILY', '/ST', time);
    }
  }

  if (options.asSystem) {
    args.push('/RU', 'SYSTEM');
  } else if (options.runLevel === 'user') {
    // Task runs as the logged-on user without elevation; fine for verify
    // tasks that only read files. Registerable without admin rights.
  } else {
    // Highest available run level: the task itself runs elevated, so the
    // CLI helper no longer needs an interactive UAC prompt.
    args.push('/RL', 'HIGHEST');
  }

  return args;
}

function runSchTasks(args: string[]): Promise<string> {
  return execFileAsync(schtasksExe, args, { windowsHide: true, timeout: 25_000 }).then((r) => r.stdout);
}

function runSchTasksElevated(args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    // Build a PowerShell script that runs schtasks elevated.
    // Using a script file avoids quoting hell with Start-Process -ArgumentList.
    const quotedArgs = args.map((a) => `'${a.replace(/'/g, "''")}'`).join(',');
    const script = [
      `$p = Start-Process -FilePath '${schtasksExe}' -ArgumentList @(${quotedArgs}) -Verb RunAs -WindowStyle Hidden -Wait -PassThru`,
      'exit $p.ExitCode'
    ].join('\n');
    const scriptFile = path.join(os.tmpdir(), `opbs-register-${Date.now()}.ps1`);
    fs.writeFileSync(scriptFile, script);
    const child = spawn(powershellExe, [
      '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptFile
    ], {
      windowsHide: true,
      stdio: 'ignore',
      env: windowsPowerShellEnv()
    });
    child.on('error', (err) => {
      try { fs.unlinkSync(scriptFile); } catch { /* already cleaned */ }
      reject(err);
    });
    child.on('close', (code) => {
      try { fs.unlinkSync(scriptFile); } catch { /* already cleaned */ }
      if (code === 0) {
        resolve('');
      } else {
        reject(new Error(`Elevated schtasks exited with code ${code}`));
      }
    });
  });
}

async function runSchTasksWithElevatedFallback(args: string[]): Promise<string> {
  try {
    return await runSchTasks(args);
  } catch (error) {
    logger.info('Direct schtasks call failed, retrying elevated:', error);
    await runSchTasksElevated(args);
    return 'Created elevated task';
  }
}

/**
 * Register a scheduled task. Registration itself may need elevation once (the
 * UAC prompt appears at install time, not at every task run). At run time the
 * task is already elevated, so the CLI helper runs without a UAC prompt.
 */
export async function registerScheduledTask(
  name: string,
  commandLine: string,
  options: ScheduledTaskOptions = {}
): Promise<string> {
  const args = buildSchTasksArgs(name, commandLine, options);
  const output = await runSchTasksWithElevatedFallback(args);
  logger.info(`Registered scheduled task ${name}`);
  return output;
}

export async function removeScheduledTask(name: string): Promise<string> {
  const args = ['/Delete', '/TN', name, '/F'];
  const output = await runSchTasksWithElevatedFallback(args);
  logger.info(`Removed scheduled task ${name}`);
  return output;
}

export interface ScheduledTaskStatus {
  name: string;
  status: string;
  lastRun: string;
  lastResult: string;
  nextRun: string;
  taskToRun: string;
}

export async function getTaskStatus(name: string): Promise<ScheduledTaskStatus | null> {
  try {
    const { stdout } = await execFileAsync(
      schtasksExe,
      ['/Query', '/TN', name, '/FO', 'LIST', '/V'],
      { windowsHide: true, timeout: 25_000 }
    );
    const fields: Record<string, string> = {};
    for (const line of stdout.split(/\r?\n/)) {
      const idx = line.indexOf(':');
      if (idx > 0) {
        const key = line.slice(0, idx).trim();
        const val = line.slice(idx + 1).trim();
        fields[key] = val;
      }
    }
    return {
      name: fields['TaskName'] ?? name,
      status: fields['Status'] ?? 'Unknown',
      lastRun: fields['Last Run Time'] ?? 'N/A',
      lastResult: fields['Last Result'] ?? 'N/A',
      nextRun: fields['Next Run Time'] ?? 'N/A',
      taskToRun: fields['Task To Run'] ?? ''
    };
  } catch {
    return null;
  }
}

export async function listScheduledTasks(): Promise<ScheduledTaskInfo[]> {
  try {
    const { stdout } = await execFileAsync(
      schtasksExe,
      ['/Query', '/FO', 'CSV', '/NH'],
      { windowsHide: true, timeout: 25_000 }
    );
    const lines = stdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    return lines.map(parseCsvLine).filter((t): t is ScheduledTaskInfo => t !== null);
  } catch (error) {
    logger.warn(`Failed to list scheduled tasks: ${error instanceof Error ? error.message : error}`);
    return [];
  }
}

// ---------------------------------------------------------------------------
// OPBS Helper task: a persistent Windows scheduled task that runs the helper
// binary elevated (as the current user, /RL HIGHEST) without a UAC prompt.
// Registered once on first backup; triggered via schtasks /run for each job.
// ---------------------------------------------------------------------------

const HELPER_TASK_NAME = 'OPBS Helper';

/**
 * Check whether the OPBS Helper task is already registered.
 */
export async function isHelperTaskRegistered(): Promise<boolean> {
  try {
    await runSchTasks(['/Query', '/TN', HELPER_TASK_NAME]);
    return true;
  } catch {
    return false;
  }
}

/**
 * Check whether the app is configured to run as administrator via the
 * Windows registry compatibility layer.  This is an alternative to the
 * scheduled-task approach that works even when schtasks /Create fails.
 */
export function isRunAsAdmin(exePath: string): boolean {
  try {
    // Lazy require inside the registry probe: avoids loading child_process
    // until the check actually runs.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { execFileSync } = require('child_process') as typeof import('child_process');
    const out = execFileSync(
      regExe,
      ['query', 'HKCU\\Software\\Microsoft\\Windows NT\\CurrentVersion\\AppCompatFlags\\Layers', '/v', exePath],
      { windowsHide: true, timeout: 5000, encoding: 'utf-8' }
    );
    return out.includes('RunAsAdmin');
  } catch {
    return false;
  }
}

/**
 * Set the app to run as administrator via the Windows registry compatibility
 * layer.  HKCU writes don't need elevation, so this completes without UAC.
 */
export async function ensureRunAsAdmin(exePath: string): Promise<void> {
  if (isRunAsAdmin(exePath)) return;
  try {
    await execFileAsync(regExe, [
      'ADD',
      'HKCU\\Software\\Microsoft\\Windows NT\\CurrentVersion\\AppCompatFlags\\Layers',
      '/v', exePath,
      '/t', 'REG_SZ',
      '/d', 'RunAsAdmin',
      '/f'
    ], { windowsHide: true, timeout: 10_000 });
    logger.info(`Set RunAsAdmin for ${exePath}`);
  } catch (error) {
    logger.error('Failed to set RunAsAdmin:', error);
    throw error;
  }
}

/**
 * Register the OPBS Helper task if it doesn't already exist.  The task is
 * dormant (/SC ONCE at midnight, never auto-fires) and is only triggered
 * on-demand via `triggerHelperTask`.  Registration may trigger a one-time UAC
 * prompt (acceptable — it happens once per machine, not per backup).
 */
export async function ensureHelperTaskRegistered(exePath: string, appPath?: string): Promise<void> {
  if (await isHelperTaskRegistered()) {
    return;
  }
  // The command line will be overwritten by changeHelperTaskCommand before
  // each run, but schtasks requires /TR at creation time — use a placeholder.
  const placeholderArgs = appPath
    ? `"${appPath}" --opbs-helper ""`
    : `--opbs-helper ""`;
  const commandLine = `"${exePath}" ${placeholderArgs}`;
  await registerScheduledTask(HELPER_TASK_NAME, commandLine, {
    onLogin: false,
    time: '00:00',
    runLevel: 'high',
    overwrite: true
  });
  // Registration can report success without the task existing (an elevated
  // schtasks that exits 0, a denied prompt swallowed by the wrapper). Verify,
  // so callers can stop retrying instead of prompting on every backup.
  if (!(await isHelperTaskRegistered())) {
    throw new Error('The OPBS Helper task was not created (registration did not take effect)');
  }
  logger.info(`Registered helper task: ${commandLine}`);
}

/**
 * Overwrite the helper task's command line so it picks up the right temp-file
 * paths for the current job, then trigger the task.  No UAC prompt.
 */
export async function triggerHelperTask(
  exePath: string,
  jobPath: string,
  appPath?: string
): Promise<void> {
  // Only the job path is passed on the command line; the result/progress/cancel
  // paths and pipe name are read by the helper from the sibling io.json. Passing
  // them here overflows the 261-char schtasks /TR limit.
  const helperArgs = `--opbs-helper "${jobPath}"`;
  const args = appPath
    ? `"${appPath}" ${helperArgs}`
    : helperArgs;
  const commandLine = `"${exePath}" ${args}`;

  // Overwrite the task's action with the current job paths.
  await runSchTasks([
    '/Change',
    '/TN', HELPER_TASK_NAME,
    '/TR', commandLine
  ]);

  // Trigger the task — runs elevated, no UAC.
  await runSchTasks(['/Run', '/TN', HELPER_TASK_NAME]);
}

// ---------------------------------------------------------------------------
// Unattended backup tasks: per-schedule Windows Task Scheduler entries that
// run `opbs --cli backup <config.json> --elevated` on a cron-like cadence.
// ---------------------------------------------------------------------------

function getUnattendedTaskDir(): string {
  const dir = path.join(
    process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'),
    'opbs', 'tasks'
  );
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function taskNameForSchedule(scheduleId: string): string {
  return `${UNATTENDED_TASK_PREFIX} ${scheduleId}`;
}

/**
 * Build the job-config JSON for an unattended backup. The passphrase is
 * encrypted at rest (`enc:v1:` + safeStorage/DPAPI) — only the GUI writes
 * these files and only `OPBS.exe --cli backup` reads them, both post-ready.
 * Plaintext passphrases (hand-edited configs) remain accepted at read time.
 */
export function buildUnattendedBackupConfig(schedule: {
  sourceDiskIndex: number;
  sourcePartitions: number[];
  destinationPath: string;
  compressionLevel: number;
  compressionType?: string;
  compressionThreads?: number;
  readLanes?: number;
  verificationEnabled: boolean;
  allowInconsistentCapture?: boolean;
  incremental: boolean;
  /** Only capture allocated clusters; defaults to true (falls back to full if map unavailable). */
  usedBlocksOnly?: boolean;
  /** Read only NTFS-journal-changed blocks for incrementals (runner enforces safety/fallbacks). */
  useUsnJournal?: boolean;
  /** Fraction (0..1) of a partition changed before USN gives up to a full scan. */
  usnFullScanThreshold?: number;
  /** VSS snapshot consistency: 'application' (default) or crash-consistent fast path. */
  vssConsistency?: 'application' | 'crash';
  passphrase?: string;
  /** Local-only app-aware capture fields. */
  snapshotHooks?: SnapshotHooksSpec;
  snapshotAdapter?: SnapshotAdapterSpec;
  databaseScan?: DatabaseScanMode;
  /** CPU priority for the elevated helper (default normal). */
  priority?: JobPriority;
}): Record<string, unknown> {
  const config: Record<string, unknown> = {
    sourceDiskIndex: schedule.sourceDiskIndex,
    sourcePartitions: schedule.sourcePartitions,
    destinationPath: schedule.destinationPath,
    compressionLevel: schedule.compressionLevel,
    compressionType: schedule.compressionType ?? 'zstd',
    compressionThreads: schedule.compressionThreads ?? 1,
    ...(schedule.readLanes && schedule.readLanes > 1 ? { readLanes: schedule.readLanes } : {}),
    verificationEnabled: schedule.verificationEnabled,
    ...(schedule.allowInconsistentCapture ? { allowInconsistentCapture: true } : {}),
    incremental: schedule.incremental,
    // Default to used-blocks capture for scheduled/unattended runs unless explicitly disabled.
    // The capture falls back to a full partition read if the allocation map cannot be resolved.
    usedBlocksOnly: schedule.usedBlocksOnly ?? true,
    // USN narrowing is applied by the runner only for safe incremental cases (own-volume
    // journal/cursor, with threshold fallback), so carrying these settings is safe.
    ...(schedule.useUsnJournal ? { useUsnJournal: true } : {}),
    ...(schedule.usnFullScanThreshold !== undefined
      ? { usnFullScanThreshold: schedule.usnFullScanThreshold }
      : {}),
    ...(schedule.vssConsistency === 'crash' ? { vssConsistency: 'crash' } : {}),
    ...(schedule.snapshotHooks ? { snapshotHooks: schedule.snapshotHooks } : {}),
    ...(schedule.snapshotAdapter ? { snapshotAdapter: schedule.snapshotAdapter } : {}),
    ...(schedule.databaseScan ? { databaseScan: schedule.databaseScan } : {}),
    priority: normalizeJobPriority(schedule.priority),
    // For incremental: omit baseImagePath - the CLI resolves it dynamically
    // via findNewestImage() so each run picks up the latest chain.
  };
  if (schedule.passphrase) {
    config.passphrase = encryptSecret(schedule.passphrase);
  }
  return config;
}

/**
 * Write a job-config JSON for the given schedule and register a Windows
 * scheduled task.  When `incremental` is true the config is written WITHOUT
 * a `baseImagePath` — the CLI resolves the newest image at run time via
 * `findNewestImage()` so each run picks up the latest full+delta chain.
 */
export async function registerUnattendedBackupTask(
  scheduleId: string,
  schedule: {
    cronExpression: string;
    sourceDiskIndex: number;
    sourcePartitions: number[];
    destinationPath: string;
    compressionLevel: number;
    compressionType?: string;
    compressionThreads?: number;
    readLanes?: number;
    verificationEnabled: boolean;
    allowInconsistentCapture?: boolean;
    incremental: boolean;
    usedBlocksOnly?: boolean;
    useUsnJournal?: boolean;
    usnFullScanThreshold?: number;
    vssConsistency?: 'application' | 'crash';
    passphrase?: string;
    /** Local-only app-aware capture fields. */
    snapshotHooks?: SnapshotHooksSpec;
    snapshotAdapter?: SnapshotAdapterSpec;
    databaseScan?: DatabaseScanMode;
    /** CPU priority for the elevated helper (default normal). */
    priority?: JobPriority;
  }
): Promise<void> {
  const taskDir = getUnattendedTaskDir();
  const configPath = path.join(taskDir, `${scheduleId}.json`);

  // Build the config the CLI backup command will read.
  fs.writeFileSync(configPath, JSON.stringify(buildUnattendedBackupConfig(schedule), null, 2));

  // Determine schedule type + days from the cron expression.
  const cronParts = schedule.cronExpression.split(/\s+/);
  const time = `${cronParts[1].padStart(2, '0')}:${cronParts[0].padStart(2, '0')}`;
  let scheduleType: 'daily' | 'weekly' | 'monthly' = 'daily';
  let scheduleDays: string[] | number | undefined;

  if (cronParts[4] && cronParts[4] !== '*') {
    // Day-of-week field is set → weekly
    scheduleType = 'weekly';
    const dowMap = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
    scheduleDays = cronParts[4].split(',').map((d) => dowMap[parseInt(d, 10)] ?? d);
  } else if (cronParts[2] && cronParts[2] !== '*') {
    // Day-of-month field is set → monthly
    scheduleType = 'monthly';
    scheduleDays = parseInt(cronParts[2], 10);
  }

  const exe = process.execPath;
  const app = electronApp();
  const appArg = app && !app.isPackaged ? `"${app.getAppPath()}" ` : '';
  const commandLine = `"${exe}" ${appArg}--cli backup "${configPath}" --elevated`;

  await registerScheduledTask(taskNameForSchedule(scheduleId), commandLine, {
    time,
    scheduleType,
    scheduleDays,
    runLevel: 'high',
    overwrite: true
  });

  logger.info(`Registered unattended backup task for schedule ${scheduleId}: ${commandLine}`);
}

export async function unregisterUnattendedBackupTask(scheduleId: string): Promise<void> {
  const name = taskNameForSchedule(scheduleId);
  try {
    await removeScheduledTask(name);
  } catch {
    // Task may not exist — that's fine.
  }
  // Clean up the job-config file.
  const configPath = path.join(getUnattendedTaskDir(), `${scheduleId}.json`);
  try {
    fs.unlinkSync(configPath);
  } catch {
    /* already gone */
  }
  logger.info(`Unregistered unattended backup task for schedule ${scheduleId}`);
}

export async function listUnattendedBackupTasks(): Promise<string[]> {
  const tasks = await listScheduledTasks();
  return tasks
    .filter((t) => t.name.startsWith(UNATTENDED_TASK_PREFIX))
    .map((t) => t.name.slice(UNATTENDED_TASK_PREFIX.length + 1));
}

function parseCsvLine(line: string): ScheduledTaskInfo | null {
  // Default non-verbose CSV has 3 columns (name, next run, status); run-as
  // identity is unavailable without verbose mode, so it defaults to ''.
  const fields = line.split(',').map((f) => f.trim().replace(/^"|"$/g, ''));
  if (fields.length < 3) {
    return null;
  }
  return {
    name: fields[0],
    nextRun: fields[1],
    status: fields[2],
    runAs: fields[4] ?? ''
  };
}