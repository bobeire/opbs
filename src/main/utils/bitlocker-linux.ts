import { spawn, type ChildProcess } from 'child_process';
import * as fs from 'fs';
import { logger } from './logger';
import { validateRecoveryPassword } from './bitlocker-password';

/**
 * Linux BitLocker support via `cryptsetup` (BITLK).
 *
 * Scope: status listing and unlock/lock of attached BitLocker volumes with a
 * 48-digit recovery password, plus the mapper path helpers the backup path
 * uses to read the decrypted volume. Recovery passwords are only ever sent to
 * cryptsetup on stdin (`--key-file=-`) — never on argv, in logs, or in
 * errors. TPM/smart-card/certificate unlock is unsupported by cryptsetup and
 * therefore not offered.
 */

export interface BitlockerExecResult {
  ok: boolean;
  code: number;
  stdout: string;
  stderr: string;
  error?: string;
}

export type BitlockerRunner = (file: string, args: string[], input?: string) => Promise<BitlockerExecResult>;

export const CRYPTSETUP_TIMEOUT_MS = 60_000;

/** Run a tool, feeding `input` on stdin (used only for the recovery password). */
export const defaultBitlockerRunner: BitlockerRunner = (file, args, input) =>
  new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let settled = false;
    const finish = (result: BitlockerExecResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };
    let child: ChildProcess;
    try {
      child = spawn(file, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    } catch (error) {
      resolve({
        ok: false,
        code: -1,
        stdout: '',
        stderr: '',
        error: error instanceof Error ? error.message : String(error)
      });
      return;
    }
    const timer = setTimeout(() => {
      child.kill();
      finish({ ok: false, code: -1, stdout, stderr, error: `${file} timed out` });
    }, CRYPTSETUP_TIMEOUT_MS);
    child.stdout?.on('data', (chunk) => {
      stdout += String(chunk);
    });
    child.stderr?.on('data', (chunk) => {
      stderr += String(chunk);
    });
    child.on('error', (error) => {
      finish({ ok: false, code: -1, stdout, stderr, error: error.message });
    });
    child.on('close', (code) => {
      finish({ ok: code === 0, code: code ?? -1, stdout, stderr });
    });
    // The child may exit before reading stdin (e.g. invalid device); ignore EPIPE.
    child.stdin?.on('error', () => undefined);
    child.stdin?.end(input ?? '');
  });

// --- mapper naming (shared with the disk enumerator / backup path) ----------

export interface BitlockerProtectorLike {
  type: string;
}

export function isBitlockerFsType(fsType: string | undefined | null): boolean {
  return /^bitlocker$/i.test(String(fsType ?? '').trim());
}

/** Stable device-mapper name for a BitLocker partition, e.g. /dev/sda2 -> opbs-blk-sda2. */
export function bitlockerMapperName(device: string): string {
  const parts = String(device ?? '')
    .replace(/\\/g, '/')
    .split('/')
    .filter(Boolean);
  const base = (parts[parts.length - 1] ?? '').replace(/[^A-Za-z0-9._-]/g, '_');
  return `opbs-blk-${base || 'volume'}`;
}

/** Always a POSIX path: these are Linux device paths even when the tests run elsewhere. */
export function bitlockerMapperPath(device: string): string {
  return `/dev/mapper/${bitlockerMapperName(device)}`;
}

export function isBitlockerMapperName(name: string): boolean {
  return /^opbs-blk-[A-Za-z0-9._-]+$/.test(String(name ?? '')) && !String(name).includes('..');
}

/**
 * The Linux counterpart of `DiskEnumerator.getVolumePath`: a normal partition
 * maps to its own device node, while a BitLocker partition maps to the
 * plaintext `/dev/mapper/opbs-blk-<dev>` device only while unlocked. A locked
 * BitLocker partition returns null so callers refuse instead of reading
 * ciphertext as if it were the volume.
 */
export function linuxVolumePathForPartition(
  partition: { devicePath?: string; fsType?: string } | undefined,
  mappingExists: (mapperPath: string) => boolean = (mapperPath) => {
    try {
      return fs.existsSync(mapperPath);
    } catch {
      return false;
    }
  }
): string | null {
  if (!partition?.devicePath) return null;
  if (isBitlockerFsType(partition.fsType)) {
    const mapper = bitlockerMapperPath(partition.devicePath);
    return mappingExists(mapper) ? mapper : null;
  }
  return partition.devicePath;
}

// --- parsing ----------------------------------------------------------------

export interface BitlockerLsblkDevice {
  device: string;
  label: string;
  size: number;
  type: string;
}

/** Extract BitLocker-protected partitions/disks from `lsblk -J -b -p` output. */
export function parseBitlockerLsblk(json: unknown): BitlockerLsblkDevice[] {
  const devices = (json as { blockdevices?: unknown[] } | null)?.blockdevices ?? [];
  const found: BitlockerLsblkDevice[] = [];
  const visit = (nodes: unknown[] | undefined): void => {
    for (const raw of nodes ?? []) {
      if (!raw || typeof raw !== 'object') continue;
      const node = raw as Record<string, unknown>;
      const name = String(node.name ?? '').trim();
      const type = String(node.type ?? '').trim();
      const fstype = String(node.fstype ?? '').trim();
      if (name && isBitlockerFsType(fstype) && (type === 'part' || type === 'disk')) {
        found.push({
          device: name,
          label: String(node.label ?? '').trim(),
          size: Number(node.size ?? 0) || 0,
          type
        });
      }
      if (Array.isArray(node.children)) visit(node.children);
    }
  };
  visit(devices);
  return found;
}

export interface BitlkDumpInfo {
  protectors: BitlockerProtectorLike[];
  version?: string;
  cipher?: string;
}

function protectorTypeName(raw: string): string {
  const norm = raw.toLowerCase().replace(/\s+/g, ' ').trim();
  if (norm === 'recovery passphrase' || norm === 'recovery password') return 'RecoveryPassword';
  if (norm === 'passphrase' || norm === 'password') return 'Password';
  if (norm === 'tpm') return 'TPM';
  if (norm === 'tpm and pin') return 'TPMAndPIN';
  if (norm === 'startup key') return 'StartupKey';
  if (norm === 'smart card') return 'SmartCard';
  if (norm === 'clear key') return 'ClearKey';
  return raw.trim();
}

/** Parse `cryptsetup bitlkDump` text: protector types + version/cipher. */
export function parseBitlkDump(raw: string): BitlkDumpInfo {
  const text = String(raw ?? '');
  const protectors: BitlockerProtectorLike[] = [];
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*(?:Protection:\s*VMK protected with|VMK protector type:)\s*(.+?)\s*$/i.exec(line);
    if (!match) continue;
    protectors.push({ type: protectorTypeName(match[1]) });
  }
  const version = /^\s*Version:\s*(\S+)/m.exec(text)?.[1];
  const cipher = /^\s*Cipher name:\s*(\S+)/m.exec(text)?.[1];
  return { protectors, ...(version ? { version } : {}), ...(cipher ? { cipher } : {}) };
}

function existsDefault(p: string): boolean {
  try {
    return fs.existsSync(p);
  } catch {
    return false;
  }
}

function sanitizeError(raw: string, secrets: string[] = []): string {
  let text = String(raw ?? '').replace(/\s+/g, ' ').trim();
  for (const secret of secrets) {
    if (!secret) continue;
    text = text.split(secret).join('***');
  }
  return text.slice(0, 600);
}

// --- operations -------------------------------------------------------------

export interface LinuxBitlockerVolume {
  device: string;
  label: string;
  size: number;
  locked: boolean;
  mapperName: string;
  mapperDevice: string;
  protectors: BitlockerProtectorLike[];
  version?: string;
  cipher?: string;
}

export interface LinuxBitlockerListResult {
  ok: boolean;
  volumes: LinuxBitlockerVolume[];
  error?: string;
}

export interface LinuxBitlockerDeps {
  run?: BitlockerRunner;
  exists?: (path: string) => boolean;
}

/** Enumerate attached BitLocker volumes, their lock state and protector types. */
export async function listLinuxBitlockerVolumes(
  deps: LinuxBitlockerDeps = {}
): Promise<LinuxBitlockerListResult> {
  const run = deps.run ?? defaultBitlockerRunner;
  const exists = deps.exists ?? existsDefault;
  const lsblk = await run('lsblk', ['-J', '-b', '-p', '-o', 'NAME,TYPE,FSTYPE,LABEL,SIZE']);
  if (!lsblk.ok) {
    return {
      ok: false,
      volumes: [],
      error: sanitizeError(lsblk.error || lsblk.stderr || 'lsblk failed') || 'lsblk failed'
    };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(lsblk.stdout);
  } catch {
    return { ok: false, volumes: [], error: 'lsblk returned unparseable output' };
  }
  const volumes: LinuxBitlockerVolume[] = [];
  for (const dev of parseBitlockerLsblk(parsed)) {
    const mapperName = bitlockerMapperName(dev.device);
    const mapperDevice = bitlockerMapperPath(dev.device);
    const dump = await run('cryptsetup', ['bitlkDump', dev.device]);
    const info: BitlkDumpInfo = dump.ok ? parseBitlkDump(dump.stdout) : { protectors: [] };
    volumes.push({
      device: dev.device,
      label: dev.label,
      size: dev.size,
      locked: !exists(mapperDevice),
      mapperName,
      mapperDevice,
      protectors: info.protectors,
      ...(info.version ? { version: info.version } : {}),
      ...(info.cipher ? { cipher: info.cipher } : {})
    });
  }
  return { ok: true, volumes };
}

export function validateBitlockerDevice(
  device: string
): { ok: true; device: string } | { ok: false; error: string } {
  const value = String(device ?? '').trim();
  if (!/^\/dev\/[A-Za-z0-9._/-]+$/.test(value) || value.includes('..') || value.endsWith('/')) {
    return { ok: false, error: 'Enter a block device path such as /dev/sda2.' };
  }
  return { ok: true, device: value };
}

export interface LinuxBitlockerUnlockOutcome {
  ok: boolean;
  device: string;
  mapperName?: string;
  mapperDevice?: string;
  error?: string;
}

/**
 * Unlock a BitLocker volume with its 48-digit recovery password. The password
 * is piped to `cryptsetup open --type bitlk --key-file=-` on stdin.
 */
export async function unlockLinuxBitlockerVolume(
  device: string,
  recoveryPassword: string,
  deps: LinuxBitlockerDeps = {}
): Promise<LinuxBitlockerUnlockOutcome> {
  const dev = validateBitlockerDevice(device);
  if (!dev.ok) return { ok: false, device: String(device ?? ''), error: dev.error };
  const password = validateRecoveryPassword(recoveryPassword);
  if (!password.ok) return { ok: false, device: dev.device, error: password.error };

  const run = deps.run ?? defaultBitlockerRunner;
  const exists = deps.exists ?? existsDefault;
  const mapperName = bitlockerMapperName(dev.device);
  const mapperDevice = bitlockerMapperPath(dev.device);
  if (exists(mapperDevice)) {
    return { ok: true, device: dev.device, mapperName, mapperDevice };
  }

  logger.info(`Unlocking BitLocker volume ${dev.device} as ${mapperDevice}`);
  const result = await run(
    'cryptsetup',
    ['open', '--type', 'bitlk', '--key-file=-', dev.device, mapperName],
    `${password.normalized}\n`
  );
  if (result.ok) {
    logger.info(`Unlocked BitLocker volume ${dev.device} at ${mapperDevice}`);
    return { ok: true, device: dev.device, mapperName, mapperDevice };
  }
  const detail =
    sanitizeError(result.error || result.stderr || result.stdout || 'cryptsetup open failed', [
      password.normalized,
      password.normalized.replace(/-/g, '')
    ]) || 'cryptsetup open failed';
  logger.warn(`BitLocker unlock failed for ${dev.device}: ${detail}`);
  return { ok: false, device: dev.device, mapperName, mapperDevice, error: detail };
}

/** Remove an OPBS BitLocker mapping (`cryptsetup close`). */
export async function lockLinuxBitlockerVolume(
  deviceOrName: string,
  deps: Pick<LinuxBitlockerDeps, 'run'> = {}
): Promise<{ ok: boolean; mapperName?: string; error?: string }> {
  const raw = String(deviceOrName ?? '').trim();
  let mapperName: string;
  if (raw.startsWith('/dev/')) {
    const dev = validateBitlockerDevice(raw);
    if (!dev.ok) return { ok: false, error: dev.error };
    mapperName = bitlockerMapperName(dev.device);
  } else if (isBitlockerMapperName(raw)) {
    mapperName = raw;
  } else {
    return { ok: false, error: 'Pass a /dev device path or an opbs-blk-<device> mapper name.' };
  }
  const run = deps.run ?? defaultBitlockerRunner;
  const result = await run('cryptsetup', ['close', mapperName]);
  if (result.ok) return { ok: true, mapperName };
  return {
    ok: false,
    mapperName,
    error:
      sanitizeError(result.error || result.stderr || result.stdout || 'cryptsetup close failed') ||
      'cryptsetup close failed'
  };
}
