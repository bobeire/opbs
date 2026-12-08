import { spawnSync } from 'child_process';
import path from 'path';
import * as fs from 'fs';

/** Run a registry command and report its exit status (never throws). */
export type RegRunner = (args: string[]) => { status: number | null; error?: string };

/** The Windows registry command lives in System32; fall back to PATH resolution. */
export function regExe(): string {
  const windir = process.env.windir ?? 'C:\\Windows';
  const viaSystem32 = path.join(windir, 'System32', 'reg.exe');
  if (fs.existsSync(viaSystem32)) {
    return viaSystem32;
  }
  return 'reg';
}

export const execReg: RegRunner = (args) => {
  // A timeout, deliberately. `reg.exe` is a separate process and can stall —
  // a locked registry hive, a policy, a bad filter driver — and without a
  // limit this blocks whatever called it. At launch that means the window
  // never opens and the app looks dead. (Field report 2026-11-04.)
  const res = spawnSync(regExe(), args, { encoding: 'utf8', windowsHide: true, timeout: 15_000 });
  return { status: res.status, error: res.error?.message };
};
