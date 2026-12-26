/**
 * Local application quiesce hooks around backup capture (Phase A of
 * docs/app-aware-backup.md).
 *
 * VSS writers only exist for VSS-aware applications. For everything else
 * (PostgreSQL, MySQL/MariaDB, SQLite, custom services, and every live Linux
 * capture) the user can supply a `pre` command that freezes/drains the
 * application and a `post` command that releases it:
 *
 *   Windows with a shadow copy:  pre -> snapshot -> post -> read shadow copy
 *   no shadow copy / Linux live: pre -> read live volume -> post
 *
 * Safety rules baked into this module:
 *   - the hooks are part of a LOCAL backup config only; fleet policy
 *     validation refuses them (see fleet/schema.ts);
 *   - commands are executed directly (absolute executable + argv, no shell),
 *     so arguments cannot be re-parsed by cmd/PowerShell/sh;
 *   - stdout/stderr are captured (bounded) and timeouts kill the hook;
 *   - both `pre` and `post` must be present: a freeze without a release is
 *     never accepted.
 */
import { spawn } from 'child_process';
import * as path from 'path';

export const DEFAULT_HOOK_TIMEOUT_SECONDS = 30;
export const MAX_HOOK_TIMEOUT_SECONDS = 600;
export const MAX_HOOK_COMMAND_CHARS = 4096;
export const MAX_HOOK_ARGS = 64;
export const MAX_HOOK_TIMEOUT_MS = MAX_HOOK_TIMEOUT_SECONDS * 1000;

/** Hook spec as written in a local backup job config (validated + normalized below). */
export interface SnapshotHookSpec {
  /** Absolute path to the executable/script (no shell, no PATH lookup). */
  command: string;
  /** Arguments passed verbatim (each string, no NUL). */
  args?: string[];
  /** Absolute working directory for the hook process. */
  cwd?: string;
  /** Kill the hook after this many seconds (integer 1..600, default 30). */
  timeoutSeconds?: number;
}

export interface SnapshotHooksSpec {
  /** Freeze/drain the application before the snapshot or live capture. */
  pre: SnapshotHookSpec;
  /** Release/resume the application; must be present whenever pre is. */
  post: SnapshotHookSpec;
  /**
   * What to do when `post` fails after a snapshot/capture:
   * - 'fail' (default): fail the backup job loudly; the app may still be frozen.
   * - 'warn': keep the backup, record a warning naming the risk.
   */
  onPostFailure?: 'fail' | 'warn';
}

/** Normalized hook used by the job runner. */
export interface SnapshotHook {
  command: string;
  args: string[];
  cwd?: string;
  timeoutMs: number;
}

export interface SnapshotHooks {
  pre: SnapshotHook;
  post: SnapshotHook;
  onPostFailure: 'fail' | 'warn';
}

export type SnapshotHookPhase = 'pre' | 'post';

export type SnapshotHooksValidation =
  | { ok: true; hooks: SnapshotHooks }
  | { ok: false; error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasNulOrLineBreak(value: string): boolean {
  return value.includes('\0') || value.includes('\r') || value.includes('\n');
}

function validateHookSpec(
  value: unknown,
  label: string
): { ok: true; hook: SnapshotHook } | { ok: false; error: string } {
  if (!isRecord(value)) return { ok: false, error: `${label} must be an object` };
  for (const key of Object.keys(value)) {
    if (key !== 'command' && key !== 'args' && key !== 'cwd' && key !== 'timeoutSeconds') {
      return { ok: false, error: `${label}.${key} is not a recognized field` };
    }
  }
  if (typeof value.command !== 'string') {
    return { ok: false, error: `${label}.command must be a non-empty absolute path string` };
  }
  const command = value.command.trim();
  if (
    !command ||
    command.length > MAX_HOOK_COMMAND_CHARS ||
    hasNulOrLineBreak(command) ||
    !path.isAbsolute(command)
  ) {
    return {
      ok: false,
      error: `${label}.command must be a non-empty absolute path (max ${MAX_HOOK_COMMAND_CHARS} chars, single line)`
    };
  }
  let args: string[] = [];
  if (value.args !== undefined) {
    if (!Array.isArray(value.args)) return { ok: false, error: `${label}.args must be an array of strings` };
    if (value.args.length > MAX_HOOK_ARGS) {
      return { ok: false, error: `${label}.args must have at most ${MAX_HOOK_ARGS} entries` };
    }
    for (const [index, arg] of value.args.entries()) {
      if (typeof arg !== 'string') return { ok: false, error: `${label}.args[${index}] must be a string` };
      if (arg.length > MAX_HOOK_COMMAND_CHARS) {
        return {
          ok: false,
          error: `${label}.args[${index}] must be at most ${MAX_HOOK_COMMAND_CHARS} characters`
        };
      }
      if (arg.includes('\0')) return { ok: false, error: `${label}.args[${index}] must not contain NUL` };
    }
    args = value.args as string[];
  }
  let cwd: string | undefined;
  if (value.cwd !== undefined) {
    if (typeof value.cwd !== 'string') return { ok: false, error: `${label}.cwd must be an absolute path string` };
    const trimmed = value.cwd.trim();
    if (
      !trimmed ||
      trimmed.length > MAX_HOOK_COMMAND_CHARS ||
      hasNulOrLineBreak(trimmed) ||
      !path.isAbsolute(trimmed)
    ) {
      return {
        ok: false,
        error: `${label}.cwd must be a non-empty absolute path (max ${MAX_HOOK_COMMAND_CHARS} chars, single line)`
      };
    }
    cwd = trimmed;
  }
  let timeoutSeconds = DEFAULT_HOOK_TIMEOUT_SECONDS;
  if (value.timeoutSeconds !== undefined) {
    if (
      typeof value.timeoutSeconds !== 'number' ||
      !Number.isInteger(value.timeoutSeconds) ||
      value.timeoutSeconds < 1 ||
      value.timeoutSeconds > MAX_HOOK_TIMEOUT_SECONDS
    ) {
      return {
        ok: false,
        error: `${label}.timeoutSeconds must be an integer from 1 to ${MAX_HOOK_TIMEOUT_SECONDS}`
      };
    }
    timeoutSeconds = value.timeoutSeconds;
  }
  return {
    ok: true,
    hook: {
      command,
      args,
      ...(cwd !== undefined ? { cwd } : {}),
      timeoutMs: timeoutSeconds * 1000
    }
  };
}

/**
 * Validate and normalize `snapshotHooks`. Requires both `pre` and `post` and
 * rejects unknown fields so typos do not silently disable a freeze/release.
 */
export function validateSnapshotHooks(
  value: unknown,
  label = 'snapshotHooks'
): SnapshotHooksValidation {
  if (!isRecord(value)) return { ok: false, error: `${label} must be an object` };
  for (const key of Object.keys(value)) {
    if (key !== 'pre' && key !== 'post' && key !== 'onPostFailure') {
      return { ok: false, error: `${label}.${key} is not a recognized field` };
    }
  }
  if (value.pre === undefined) return { ok: false, error: `${label}.pre is required` };
  if (value.post === undefined) {
    return { ok: false, error: `${label}.post is required (a pre hook without a post release would leave the application quiesced)` };
  }
  const pre = validateHookSpec(value.pre, `${label}.pre`);
  if (!pre.ok) return pre;
  const post = validateHookSpec(value.post, `${label}.post`);
  if (!post.ok) return post;
  let onPostFailure: 'fail' | 'warn' = 'fail';
  if (value.onPostFailure !== undefined) {
    if (value.onPostFailure !== 'fail' && value.onPostFailure !== 'warn') {
      return { ok: false, error: `${label}.onPostFailure must be "fail" or "warn"` };
    }
    onPostFailure = value.onPostFailure;
  }
  return { ok: true, hooks: { pre: pre.hook, post: post.hook, onPostFailure } };
}

export interface RunSnapshotHookOptions {
  phase: SnapshotHookPhase;
  /** Passed as OPBS_IMAGE_PATH so scripts can log/locate the target image. */
  imagePath?: string;
  /** Extra environment merged over process.env (mainly for tests/embedders). */
  env?: NodeJS.ProcessEnv;
  /** Override the bounded output capture (tests). */
  maxOutputChars?: number;
}

const DEFAULT_MAX_OUTPUT_CHARS = 8192;

/**
 * Run one local hook. No shell is involved: `command` is an absolute path and
 * `args` are passed verbatim. Resolves with captured output on exit code 0;
 * rejects with the exit code/ signal, timeout, or spawn error otherwise.
 * The child gets OPBS_HOOK_PHASE=pre|post and OPBS_IMAGE_PATH.
 */
export function runSnapshotHook(hook: SnapshotHook, opts: RunSnapshotHookOptions): Promise<string> {
  const label = opts.phase === 'pre' ? 'pre-snapshot hook' : 'post-snapshot hook';
  const maxOutput = opts.maxOutputChars ?? DEFAULT_MAX_OUTPUT_CHARS;
  return new Promise<string>((resolve, reject) => {
    let settled = false;
    let timedOut = false;
    let output = '';
    let truncated = false;
    const append = (chunk: Buffer): void => {
      if (output.length >= maxOutput) {
        truncated = true;
        return;
      }
      const text = chunk.toString('utf8');
      if (output.length + text.length > maxOutput) {
        output += text.slice(0, maxOutput - output.length);
        truncated = true;
      } else {
        output += text;
      }
    };
    const excerpt = (): string => {
      const body = output.trim();
      if (!body) return '';
      return `; output: ${body}${truncated ? ' [truncated]' : ''}`;
    };

    const env: NodeJS.ProcessEnv = {
      ...process.env,
      ...(opts.env ?? {}),
      OPBS_HOOK_PHASE: opts.phase,
      ...(opts.imagePath ? { OPBS_IMAGE_PATH: opts.imagePath } : {})
    };

    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(hook.command, hook.args, {
        cwd: hook.cwd,
        env,
        shell: false,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        // A POSIX process group lets a timed-out hook's children be killed too.
        detached: process.platform !== 'win32'
      });
    } catch (error) {
      reject(
        new Error(`${label} could not start "${hook.command}": ${error instanceof Error ? error.message : String(error)}`)
      );
      return;
    }

    const finish = (error?: Error): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve(output.trim());
    };

    const killHook = (): void => {
      const pid = child.pid;
      if (process.platform !== 'win32' && pid) {
        try {
          process.kill(-pid, 'SIGKILL');
          return;
        } catch {
          /* fall back to the direct child */
        }
      }
      try {
        child.kill('SIGKILL');
      } catch {
        /* already gone */
      }
    };

    const timer = setTimeout(() => {
      timedOut = true;
      killHook();
    }, hook.timeoutMs);
    timer.unref?.();

    child.stdout?.on('data', append);
    child.stderr?.on('data', append);
    child.on('error', (error) => {
      finish(new Error(`${label} could not start "${hook.command}": ${error.message}`));
    });
    child.on('close', (code, signal) => {
      if (timedOut) {
        finish(new Error(`${label} timed out after ${hook.timeoutMs} ms${excerpt()}`));
        return;
      }
      if (code === 0) {
        finish();
        return;
      }
      const detail =
        code === null
          ? `terminated by signal ${signal ?? 'unknown'}`
          : `exited with code ${code}${signal ? ` (signal ${signal})` : ''}`;
      finish(new Error(`${label} ${detail}${excerpt()}`));
    });
  });
}
