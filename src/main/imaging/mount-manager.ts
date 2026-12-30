import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { loadNative } from '../utils/native-loader';
import { openAnyBrowse, BrowseSession } from './fs/file-browse';
import { handleBridgeRequest, BridgeRequest, BridgeReply } from './fs/mount-fs';
import { MacriumAesVariant } from './mrimg';
import { logger } from '../utils/logger';

/**
 * Mounts a partition from a backup image as a read-only drive letter using the
 * WinFsp filesystem in the native addon. The mounted volume is virtual: WinFsp
 * asks the JS bridge for files, and the bridge reads bytes straight from the
 * image (decompressing only the blocks that are touched). No extra disk space
 * is used.
 *
 * Mounting needs administrator rights (the WinFsp DISK device), so in the GUI
 * and CLI a mount normally lives in the elevated helper process.
 */

export interface MountConfig {
  imagePath: string;
  partitionIndex: number;
  /** Optional drive letter (`X:`). When omitted WinFsp assigns a letter. */
  driveLetter?: string;
  /** Linux: directory to mount on (created when missing; defaults to a temp dir). */
  mountPoint?: string;
  /** Volume label shown in Explorer. */
  label?: string;
  passphrase?: string;
  /** Passphrase for a LUKS-encrypted partition or logical volume. */
  luksPassphrase?: string;
  /**
   * Derived key for a password-protected Reflect X image: the helper's job
   * file carries this instead of the passphrase.
   */
  macriumKey?: { key: string; aes: MacriumAesVariant };
}

export interface MountHandle {
  id: number;
  mountPoint: string;
  unmount(): boolean;
}

interface NativeMount {
  winfspAvailable?(): boolean;
  winfspLoadNote?(): string;
  winfspMount?(
    config: { label: string; totalSize: number; driveLetter?: string },
    handler: (req: BridgeRequest) => BridgeReply
  ): { id: number; mountPoint: string };
  winfspUnmount?(id: number): boolean;
  /** Linux: read-only FUSE filesystem served by the same bridge. */
  fuseMount?(
    options: { mountPoint: string },
    handler: (req: BridgeRequest) => BridgeReply
  ): { id: number; mountPoint: string };
  fuseUnmount?(id: number): boolean;
  /** Diagnostic: validate all process heaps (no-op unless OPBS_HEAPCHECK is set). */
  heapCheck?(): void;
}

interface ActiveMount {
  session: BrowseSession;
  unmount: () => boolean;
}

let nativeCache: NativeMount | null = null;

function nativeApi(): NativeMount {
  if (nativeCache === null) {
    nativeCache = loadNative<NativeMount>();
  }
  return nativeCache;
}

/** True when a mount backend is available (WinFsp on Windows, FUSE on Linux). */
export function winfspAvailable(): boolean {
  try {
    const native = nativeApi();
    if (process.platform !== 'win32') return typeof native.fuseMount === 'function';
    return native.winfspAvailable?.() === true;
  } catch {
    return false;
  }
}

/** Human-readable note from the last WinFsp detection attempt (empty when unknown). */
export function winfspLoadNote(): string {
  try {
    const note = nativeApi().winfspLoadNote?.();
    return typeof note === 'string' ? note : '';
  } catch {
    return '';
  }
}

const mounts = new Map<number, ActiveMount>();

/** Open an image partition as a read-only volume. Returns synchronously. */
export function mountImage(config: MountConfig): MountHandle {
  const native = nativeApi();
  if (process.platform === 'win32' && !native.winfspAvailable?.()) {
    const note = winfspLoadNote();
    const detail = note && note !== 'not attempted' ? ` (${note})` : '';
    throw new Error(
      `WinFsp is not installed. Install the WinFsp runtime (https://winfsp.dev) and try again.${detail}`
    );
  }
  logger.info(`mountImage: opening ${config.imagePath}#${config.partitionIndex}`);
  const session = openAnyBrowse(
    config.imagePath,
    config.partitionIndex,
    config.macriumKey ?? config.passphrase,
    config.luksPassphrase
  );
  const handler = (req: BridgeRequest): BridgeReply => handleBridgeRequest(session, req);
  const label = config.label ?? `OPBS ${path.basename(config.imagePath)}`;

  if (process.platform === 'win32') {
    const res = native.winfspMount!(
      { label, totalSize: session.reader.size, driveLetter: config.driveLetter },
      handler
    );
    logger.info(`mountImage: mounted ${res.mountPoint} (id ${res.id}, fs=${session.filesystem})`);
    mounts.set(res.id, { session, unmount: () => native.winfspUnmount!(res.id) });
    return { id: res.id, mountPoint: res.mountPoint, unmount: () => unmountImage(res.id) };
  }

  // Linux: a read-only FUSE mount on a directory. No elevation is involved.
  if (!native.fuseMount) throw new Error('FUSE is not available in this build.');
  const mountPoint = config.mountPoint ?? fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-mount-'));
  fs.mkdirSync(mountPoint, { recursive: true });
  const res = native.fuseMount({ mountPoint }, handler);
  logger.info(`mountImage: mounted ${res.mountPoint} (id ${res.id}, fs=${session.filesystem})`);
  mounts.set(res.id, { session, unmount: () => native.fuseUnmount!(res.id) });
  return { id: res.id, mountPoint: res.mountPoint, unmount: () => unmountImage(res.id) };
}

/** Unmount a mounted volume by id. Returns false when the id is unknown. */
export function unmountImage(id: number): boolean {
  const active = mounts.get(id);
  if (!active) return false;
  mounts.delete(id);
  logger.info(`unmountImage: id ${id}`);
  try {
    return active.unmount();
  } catch (error) {
    logger.warn(`unmountImage: id ${id} failed: ${error instanceof Error ? error.message : error}`);
    return false;
  }
}

/** Number of currently mounted volumes (status reporting / tests). */
export function activeMountCount(): number {
  return mounts.size;
}

/** Diagnostic heap checkpoint (no-op unless OPBS_HEAPCHECK is set). */
export function heapCheckNow(): void {
  try {
    nativeApi().heapCheck?.();
  } catch {
    // addon too old / missing export
  }
}