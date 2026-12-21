import { spawn } from 'child_process';

export type PowerAction = 'reboot' | 'shutdown';

export interface PowerCommand {
  file: string;
  args: string[];
}

export interface PowerResult {
  ok: boolean;
  via?: 'wpeutil' | 'shutdown' | 'systemctl' | 'poweroff' | 'reboot';
  error?: string;
}

/**
 * Windows power commands, in the order they are tried.
 *
 * Windows PE ships `wpeutil` and may not ship `shutdown.exe`; full Windows is
 * the other way round. Trying `wpeutil` first means the recovery media needs
 * no environment sniffing to find the tool that is actually there.
 */
export function powerCommands(action: PowerAction): PowerCommand[] {
  return [
    { file: 'wpeutil', args: [action] },
    { file: 'shutdown', args: action === 'reboot' ? ['/r', '/t', '0'] : ['/s', '/t', '0'] }
  ];
}

/**
 * Linux power commands: systemd first (a live rescue image runs systemd), then
 * the direct/sysvinit tools with `-f` for a kernel that is wedged or a system
 * without a running init. `--no-block` keeps the call from waiting on the
 * shutdown job it just queued (the caller is usually a service being stopped).
 */
export function linuxPowerCommands(action: PowerAction): PowerCommand[] {
  return [
    { file: 'systemctl', args: ['--no-block', action === 'reboot' ? 'reboot' : 'poweroff'] },
    { file: action === 'reboot' ? 'reboot' : 'poweroff', args: ['-f'] }
  ];
}

export function powerCommandsFor(action: PowerAction, platform: NodeJS.Platform = process.platform): PowerCommand[] {
  return platform === 'win32' ? powerCommands(action) : linuxPowerCommands(action);
}

type Runner = (file: string, args: string[]) => Promise<number>;

const spawnAndWait: Runner = (file, args) =>
  new Promise<number>((resolve, reject) => {
    const child = spawn(file, args, { windowsHide: true, stdio: 'ignore' });
    child.on('error', reject);
    child.on('exit', (code) => resolve(code ?? -1));
  });

/**
 * Reboot or shut the machine down, using whichever tool exists. Never throws:
 * a rescue environment that cannot power off must say so and stay usable
 * rather than leave the console dead (field report 2026-11-01 — the only
 * documented way out was `wpeutil shutdown`, which is not obvious).
 */
export async function systemPower(
  action: PowerAction,
  run: Runner = spawnAndWait,
  platform: NodeJS.Platform = process.platform
): Promise<PowerResult> {
  const failures: string[] = [];
  for (const cmd of powerCommandsFor(action, platform)) {
    try {
      const code = await run(cmd.file, cmd.args);
      if (code === 0) return { ok: true, via: cmd.file as PowerResult['via'] };
      failures.push(`${cmd.file} exited ${code}`);
    } catch (err) {
      failures.push(err instanceof Error ? err.message : String(err));
    }
  }
  return { ok: false, error: failures.join('; ') };
}
