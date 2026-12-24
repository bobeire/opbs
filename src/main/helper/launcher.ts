import { spawn } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { EventEmitter } from 'events';
import { logger } from '../utils/logger';
import { resolvePowershell } from '../utils/elevated';
import { windowsPowerShellEnv } from '../utils/powershell-env';
import { ensureHelperTaskRegistered, triggerHelperTask } from '../utils/task-scheduler';
import { isElevatedSync } from '../imaging/migrate/identity';
import { PipeServer, generatePipeName, type PipeMessage } from '../utils/pipe-ipc';

/**
 * `electron` is required lazily: the WinPE CLI (plain node.exe) imports
 * backup-engine, which imports this module, and a top-level `require('electron')`
 * would crash there. `launchElevatedJob` is only ever called from the Electron
 * main process, where the require resolves.
 */
function electronApp(): typeof import('electron').app | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const electron = require('electron') as { app?: typeof import('electron').app };
    return electron?.app ?? null;
  } catch {
    return null;
  }
}

export const HELPER_FLAG = '--opbs-helper';
export const PIPE_FLAG = '--pipe';

const STARTED_TIMEOUT_MS = 45000;
const JOB_DIR_PREFIX = 'opbs-job-';

// Set when the OPBS Helper task could not be used (denied UAC prompt, or a
// registration that did not actually create the task). Until the app restarts,
// further jobs go straight to the UAC launch the user approves instead of
// prompting for the helper task again on every backup.
/**
 * True when the job touches raw disks and therefore needs elevated rights on
 * POSIX (block devices are root-only there). Mounts go through FUSE and are
 * unprivileged; file-only work never needs elevation.
 */
export function jobNeedsElevation(job: unknown): boolean {
  const type = (job as { type?: string } | null)?.type;
  return (
    type === 'backup' ||
    type === 'backup-vhd' ||
    type === 'restore' ||
    type === 'restore-vhd' ||
    type === 'clone' ||
    type === 'media-write'
  );
}

let helperTaskUnavailable = false;

export interface JobLaunchOptions<P> {
  onProgress(cb: (p: P) => void): void;
}

export interface ElevatedJobOptions {
  /**
   * Message the promise rejects with when the job is cancelled before the
   * helper is launched. Callers pass their operation's usual cancellation
   * text so the UI stays consistent.
   */
  cancelMessage?: string;
}

function quotePowerShell(value: string): string {
  return "'" + value.replace(/'/g, "''") + "'";
}

function newTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), JOB_DIR_PREFIX));
  return dir;
}

/**
 * Spawn an elevated instance of this application to execute an imaging job.
 *
 * Primary IPC: Windows named pipe (real-time, no polling).
 * Fallback IPC: temp-file polling (if pipe creation fails).
 *
 * Pipe messages (NDJSON, helper → parent):
 *   { type: "started" }                         — elevation confirmed
 *   { type: "progress", phase, percent, ... }   — progress update
 *   { type: "result", ok, error, ... }          — job complete
 *   { type: "cancelled" }                       — cancel acknowledged
 */
export function launchElevatedJob<J, P, R>(
  job: J,
  options: ElevatedJobOptions = {}
): JobLaunchOptions<P> & { promise: Promise<R>; cancel(): void } {
  // Under plain node.exe `require('electron').app` is undefined, and the old
  // code dereferenced it: a CLI backup died with "Cannot read properties of
  // undefined (reading 'isPackaged')" before VSS was ever reached. That is a
  // misleading failure — the real answer is "use --elevated from an admin
  // terminal". Fail with that instead of a TypeError.
  const app = electronApp();
  if (!app) {
    throw new Error(
      'Elevated jobs are normally launched by the OPBS app. When running the CLI ' +
        'under plain Node.js, start it from an administrator terminal with --elevated.'
    );
  }

  const dir = newTempDir();
  const jobPath = path.join(dir, 'job.json');
  const resultPath = path.join(dir, 'result.json');
  const progressPath = path.join(dir, 'progress.json');
  const cancelPath = path.join(dir, 'cancel');
  const ioPath = path.join(dir, 'io.json');
  const pipeName = generatePipeName();

  fs.writeFileSync(jobPath, JSON.stringify(job));
  // The helper reads its I/O paths (and pipe name) from this sibling file.
  // Passing them on the command line overflows the 261-char schtasks /TR limit.
  fs.writeFileSync(ioPath, JSON.stringify({ resultPath, progressPath, cancelPath, pipeName }));

  const emitter = new EventEmitter();
  let cancelled = false;
  // True once we actually asked Windows to start the helper (spawn, scheduled
  // task, or UAC). A cancel before that point must not launch anything.
  let launchAttempted = false;
  let settled = false;
  let pipeConnected = false;
  let pipeResult: unknown = null;
  let lastFileProgress = '';
  let lastProgressAt = 0;

  const pipe = new PipeServer(pipeName);

  // --- Promise settlement ---
  let settle: () => void = () => undefined;
  let fail: (error: Error) => void = () => undefined;
  const promise = new Promise<R>((resolve, reject) => {
    settle = () => {
      if (settled) return;
      settled = true;
      if (pipeResult) {
        resolve(pipeResult as R);
        cleanup();
        return;
      }
      try {
        const result = JSON.parse(fs.readFileSync(resultPath, 'utf-8')) as R;
        resolve(result);
      } catch (error) {
        reject(error instanceof Error ? error : new Error(String(error)));
      }
      cleanup();
    };
    fail = (error: Error) => {
      if (settled) return;
      settled = true;
      reject(error);
      cleanup();
    };
  });

  // --- Pipe message handler ---
  pipe.onMessage((msg: PipeMessage) => {
    switch (msg.type) {
      case 'started':
        pipeConnected = true;
        helperStarted = true;
        // Keep startupTimer running: it doubles as the result.json watchdog
        // if the pipe later drops before the result message arrives.
        break;
      case 'progress':
        pipeConnected = true;
        lastProgressAt = Date.now();
        emitter.emit('progress', msg);
        break;
      case 'result':
        pipeConnected = true;
        pipeResult = msg;
        settle();
        break;
      case 'cancelled':
        break;
    }
  });

  // When the pipe dies, the helper may still be flushing result.json (or may
  // have crashed without writing one). Poll briefly, then fail loudly instead
  // of hanging the wizard on a progress screen forever.
  const failAfterPipeLoss = (reason: string): void => {
    if (settled) return;
    if (fs.existsSync(resultPath)) {
      settle();
      return;
    }
    const deadline = Date.now() + 5000;
    const grace = setInterval(() => {
      if (settled) {
        clearInterval(grace);
        return;
      }
      if (fs.existsSync(resultPath)) {
        clearInterval(grace);
        settle();
        return;
      }
      if (Date.now() >= deadline) {
        clearInterval(grace);
        fail(new Error(`${reason}. The helper exited without reporting a result.`));
      }
    }, 200);
  };

  pipe.onError((err) => {
    logger.warn(`Pipe error: ${err.message}`);
    failAfterPipeLoss(`The job pipe failed (${err.message})`);
  });

  pipe.onClose(() => {
    failAfterPipeLoss('The job pipe closed');
  });

  // --- Cleanup ---
  const cleanup = (): void => {
    clearInterval(startupTimer);
    pipe.close();
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      /* best-effort */
    }
  };

  // --- Elevation confirmation timer (fallback if pipe doesn't connect) ---
  const startedAt = Date.now();
  let helperStarted = false;
  const startupTimer = setInterval(() => {
    // File-based IPC: detect that the helper is alive and surface progress.json
    // changes (the pipe never delivered them). Do NOT clear the timer here —
    // we still need to poll for result.json so the promise can settle.
    if (!pipeConnected) {
      if (!helperStarted && (fs.existsSync(progressPath) || fs.existsSync(resultPath))) {
        helperStarted = true;
      }
      if (helperStarted && fs.existsSync(progressPath)) {
        try {
          const raw = fs.readFileSync(progressPath, 'utf-8');
          if (raw !== lastFileProgress) {
            lastFileProgress = raw;
            lastProgressAt = Date.now();
            emitter.emit('progress', JSON.parse(raw) as P);
          }
        } catch {
          /* partial write — try again next tick */
        }
      }
    }

    if (fs.existsSync(resultPath)) {
      settle();
      return;
    }
    if (!helperStarted && Date.now() - startedAt > STARTED_TIMEOUT_MS) {
      clearInterval(startupTimer);
      fail(new Error('Elevation was not confirmed. The job did not start.'));
      return;
    }
    // Helper started but never produced a result and the pipe never settled
    // us: catch a silently-dead helper so the UI gets an error, not a hang.
    // Recent progress (pipe or file) means the helper is still working.
    if (
      helperStarted &&
      !pipe.connected &&
      !settled &&
      Date.now() - startedAt > STARTED_TIMEOUT_MS * 4
    ) {
      const recentActivity = lastProgressAt > 0 && Date.now() - lastProgressAt < STARTED_TIMEOUT_MS * 4;
      if (recentActivity) {
        return;
      }
      clearInterval(startupTimer);
      fail(new Error('The backup helper exited without reporting a result.'));
    }
  }, 300);

  // --- Spawn helper ---
  const exe = process.execPath;
  const appPath = app.isPackaged ? undefined : app.getAppPath();

  // Launch through UAC: the reliable path when the helper task is missing or
  // cannot be registered. A UAC prompt appears once per job.
  const launchViaUac = (): void => {
    const args = [
      ...(appPath ? [appPath] : []),
      HELPER_FLAG,
      jobPath
    ];
    const psArgs = args.map(quotePowerShell);
    const psScript =
      `Start-Process -FilePath ${quotePowerShell(exe)} -ArgumentList @(${psArgs.join(', ')}) ` +
      `-Verb RunAs -WindowStyle Hidden -PassThru`;

    logger.info(`Launching elevated helper (UAC fallback): ${psScript}`);
    const ps = spawn(resolvePowershell(), ['-NoProfile', '-NonInteractive', '-Command', psScript], {
      windowsHide: true,
      env: windowsPowerShellEnv()
    });

    ps.on('error', (error) => {
      clearInterval(startupTimer);
      fail(error);
    });
  };

  (async (): Promise<void> => {
    if (cancelled) return;
    if (process.platform !== 'win32') {
      if (!jobNeedsElevation(job)) {
        // File-only work needs no privileges: run it in this process. Progress
        // and the result still flow through the same files, and the cancel
        // file stops it exactly as it would stop the helper.
        logger.info('Running helper job in-process (non-Windows, no device access).');
        launchAttempted = true;
        try {
          const { dispatchHelperJob } = await import('./job-runner');
          await dispatchHelperJob(jobPath, resultPath, progressPath, cancelPath);
        } catch (error) {
          fail(error instanceof Error ? error : new Error(String(error)));
        }
        return;
      }
      // Raw disks are root-only on POSIX, so the helper must run elevated:
      // pkexec is the Linux counterpart of the UAC prompt.
      logger.info('Launching helper via pkexec (needs raw device access).');
      launchAttempted = true;
      const helperArgs = [...(appPath ? [appPath] : []), HELPER_FLAG, jobPath];
      // Electron's Chromium sandbox cannot run as root; the helper is headless.
      const child = spawn('pkexec', [exe, '--no-sandbox', ...helperArgs], {
        stdio: ['ignore', 'ignore', 'pipe']
      });
      // pkexec's own reason (no polkit agent, dismissed prompt, cannot open
      // display) must reach the log - stdio 'ignore' threw it away.
      child.stderr?.on('data', (chunk) => {
        const text = String(chunk).trim();
        if (text) logger.warn(`pkexec: ${text}`);
      });
      child.on('error', (error) => {
        fail(
          (error as NodeJS.ErrnoException).code === 'ENOENT'
            ? new Error('pkexec was not found. Install polkit or run OPBS elevated.')
            : error
        );
      });
      child.on('exit', (code) => {
        if (code === 0 || settled) return;
        // A helper that already wrote its result settles through the file.
        if (fs.existsSync(resultPath)) {
          settle();
          return;
        }
        fail(
          code === 126 || code === 127
            ? new Error('Elevation was not confirmed. The job did not start.')
            : new Error(`The elevated helper exited with code ${code}.`)
        );
      });
      return;
    }
    // Try to start the pipe server.
    try {
      await pipe.start();
      logger.info(`Pipe server listening on ${pipeName}`);
    } catch (pipeError) {
      logger.warn(`Pipe server creation failed, using file-based IPC: ${pipeError}`);
    }
    // Cancelled while the pipe server was starting: nothing was launched.
    if (cancelled) return;

    // Spawn the helper via task scheduler (primary) or UAC fallback.
    // If this process is already elevated, the helper inherits elevation —
    // spawn it directly, no task/UAC needed. Do not treat the RunAsAdmin
    // registry flag as "elevated now": it only takes effect after a restart.
    const alreadyElevated = isElevatedSync();
    const args = [
      ...(appPath ? [appPath] : []),
      HELPER_FLAG,
      jobPath
    ];

    launchAttempted = true;
    if (alreadyElevated) {
      logger.info('App is already elevated, spawning helper directly.');
      const child = spawn(exe, args, { windowsHide: true, stdio: 'ignore' });
      child.on('error', (error) => {
        clearInterval(startupTimer);
        fail(error);
      });
    } else if (helperTaskUnavailable) {
      // The helper task failed earlier in this session (denied UAC prompt or a
      // registration that did not take effect). Asking again on every backup
      // is noise: use the UAC launch the user actually approves.
      logger.info('Skipping the OPBS Helper task (unavailable this session); launching with UAC.');
      launchViaUac();
    } else {
      try {
        await ensureHelperTaskRegistered(exe, appPath);
        await triggerHelperTask(exe, jobPath, appPath);
        logger.info('Launched helper via scheduled task (no UAC).');
      } catch (taskError) {
        // Cancelled during the scheduled-task attempt: do not fall through to
        // a UAC prompt for a job the user already cancelled.
        if (cancelled) return;
        helperTaskUnavailable = true;
        logger.warn('Scheduled task launch failed, falling back to UAC:', taskError);
        launchViaUac();
      }
    }
  })();

  // --- Cancel ---
  const cancel = (): void => {
    if (cancelled) return;
    cancelled = true;
    logger.info('Cancellation requested for elevated job.');
    // Always write the cancel file: the helper polls it (isCancelled) and does
    // not consume pipe messages, so the pipe send is best-effort only.
    try {
      fs.writeFileSync(cancelPath, '1');
    } catch {
      /* best-effort */
    }
    pipe.send({ type: 'cancel' });
    // Nothing was launched yet: a UAC prompt for a job the user already
    // cancelled is confusing and the run would be a no-op (field report).
    // Settle now instead of waiting for the 45 s elevation timeout.
    if (!launchAttempted && !settled) {
      fail(new Error(options.cancelMessage ?? 'Operation cancelled by user'));
    }
  };

  return {
    promise,
    cancel,
    onProgress: (cb: (p: P) => void) => {
      emitter.on('progress', cb);
    }
  };
}
