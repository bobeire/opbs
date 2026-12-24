import * as fs from 'fs';
import { loadNative } from '../utils/native-loader';
import {
  attachVirtualDiskFile,
  detachVirtualDiskFile,
  discoverAttachedDiskIndex,
  parsePhysicalDriveIndex,
  readVirtualDiskInfo,
  virtualDiskPhysicalPath
} from '../utils/virtual-disk';

/**
 * Shared attach/discover plumbing for jobs that treat a .vhd/.vhdx file as a
 * disk (restore targets, backup sources). Requires elevation.
 */

const DISCOVERY_TIMEOUT_MS = 15000;
const DISCOVERY_POLL_MS = 250;
const DISK_APPEAR_TIMEOUT_MS = 8000;
const PHYSICAL_PATH_TIMEOUT_MS = 3000;
const ATTACH_RETRIES = 3;
const ATTACH_RETRY_DELAY_MS = 500;
const DETACH_RETRIES = 5;
const DETACH_RETRY_DELAY_MS = 500;

// AttachVirtualDisk can fail transiently while a previous attach/detach is
// still settling (ERROR_OPERATION_ABORTED 995, ERROR_NOT_READY 21, a USB/volume
// disconnect). Access-denied and malformed-file errors are not retried.
const TRANSIENT_ATTACH_ERROR =
  /operation has been aborted|error 995|0x3e3|not ready|error 21\b|0x15\b|device is not connected|error 1167|0x48f/i;

export interface DiskLike {
  index: number;
  size: number;
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function physicalDiskIndex(vhdPath: string): number | null {
  try {
    return parsePhysicalDriveIndex(virtualDiskPhysicalPath(vhdPath));
  } catch {
    return null;
  }
}

async function pollPhysicalDiskIndex(vhdPath: string, timeoutMs: number): Promise<number | null> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const found = physicalDiskIndex(vhdPath);
    if (found !== null) {
      return found;
    }
    if (Date.now() >= deadline) {
      return null;
    }
    await sleep(DISCOVERY_POLL_MS);
  }
}

/** Poll until a disk that appeared after an attach can be identified by the
 *  exact physical path the virtdisk API reports, or the before/after list
 *  diff plus the virtual disk's capacity. */
export async function pollForAttachedDisk(
  vhdPath: string,
  before: DiskLike[],
  expectedSize: number
): Promise<number | null> {
  const getDisks = loadNative<{ getDisks(): DiskLike[] }>();
  const deadline = Date.now() + DISCOVERY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const direct = physicalDiskIndex(vhdPath);
    if (direct !== null) {
      return direct;
    }
    const found = discoverAttachedDiskIndex(before, getDisks.getDisks(), expectedSize);
    if (found !== null) {
      return found;
    }
    await sleep(DISCOVERY_POLL_MS);
  }
  return physicalDiskIndex(vhdPath);
}

export async function waitForDiskToAppear(index: number): Promise<boolean> {
  const getDisks = loadNative<{ getDisks(): DiskLike[] }>();
  const deadline = Date.now() + DISK_APPEAR_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (getDisks.getDisks().some((d) => d.index === index)) {
      return true;
    }
    await sleep(DISCOVERY_POLL_MS);
  }
  return getDisks.getDisks().some((d) => d.index === index);
}

export async function detachWithRetries(vhdPath: string): Promise<void> {
  let lastError: unknown = null;
  for (let attempt = 0; attempt < DETACH_RETRIES; attempt++) {
    try {
      detachVirtualDiskFile(vhdPath);
      return;
    } catch (error) {
      lastError = error;
      // ERROR_NOT_READY on a virtual disk that is no longer attached means
      // the detach already happened (the device dropped off the bus first).
      // Confirm via the attachment state instead of warning that a detached
      // disk could not be detached.
      let stillAttached = true;
      try {
        stillAttached = readVirtualDiskInfo(vhdPath).isLoaded;
      } catch {
        /* unreadable: keep the error and retry */
      }
      if (!stillAttached) {
        return;
      }
      await sleep(DETACH_RETRY_DELAY_MS);
    }
  }
  throw lastError;
}

async function attachForUse(vhdPath: string, readOnly: boolean): Promise<void> {
  let lastError: unknown = null;
  for (let attempt = 0; attempt < ATTACH_RETRIES; attempt++) {
    try {
      attachVirtualDiskFile(vhdPath, { readOnly });
      return;
    } catch (error) {
      lastError = error;
      // A racing attach between our isLoaded check and this attempt leaves
      // the disk attached - that is still a state we can use.
      try {
        if (readVirtualDiskInfo(vhdPath).isLoaded) {
          return;
        }
      } catch {
        /* keep the attach error */
      }
      if (attempt >= ATTACH_RETRIES - 1 || !TRANSIENT_ATTACH_ERROR.test(errorMessage(error))) {
        throw error;
      }
      await sleep(ATTACH_RETRY_DELAY_MS);
    }
  }
  throw lastError;
}

/** Append a warning to an already-written result (best-effort: the parent
 *  may have consumed and removed the file already). */
export function appendResultWarning(resultPath: string, warning: string): void {
  try {
    const result = JSON.parse(fs.readFileSync(resultPath, 'utf-8')) as { warnings?: string[] };
    result.warnings = [...(result.warnings ?? []), warning];
    fs.writeFileSync(resultPath, JSON.stringify(result));
  } catch {
    /* result already consumed or unreadable — log only */
  }
}

export interface AttachDiscoveryResult {
  diskIndex: number;
  /** True only when *we* attached the file — the caller owns the detach. */
  attachedByUs: boolean;
}

/**
 * Attach `vhdPath` (unless it is already attached) and resolve the physical
 * disk index it maps to. The discovery prefers the exact `\\.\PhysicalDriveN`
 * the virtdisk API reports and falls back to a before/after disk-list diff; a
 * pre-existing physical disk can never be matched because only newly-appearing
 * disks are considered.
 *
 * If this call attached the disk and discovery then fails, the disk is
 * detached again before the error is thrown: leaving a half-attached VHDX
 * behind used to make every later restore fail with "could not determine
 * which disk it maps to" until the user detached it by hand. A stale
 * attachment found at entry is detached and re-attached once for the same
 * reason.
 */
export async function attachAndDiscoverDisk(
  vhdPath: string,
  opts: { readOnly?: boolean; report?: (message: string) => void } = {}
): Promise<AttachDiscoveryResult> {
  const report = opts.report ?? (() => undefined);
  const info = readVirtualDiskInfo(vhdPath);

  let diskIndex: number | null;
  let attachedByUs = false;

  try {
    if (info.isLoaded) {
      report('Virtual disk is already attached — locating it…');
      diskIndex = await pollPhysicalDiskIndex(vhdPath, PHYSICAL_PATH_TIMEOUT_MS);
      if (diskIndex !== null) {
        if (!(await waitForDiskToAppear(diskIndex))) {
          throw new Error(`Virtual disk attached as disk ${diskIndex} but the device never appeared`);
        }
        return { diskIndex, attachedByUs: false };
      }
      report('Virtual disk is attached but could not be located — detaching it and retrying…');
      try {
        await detachWithRetries(vhdPath);
      } catch (detachError) {
        throw new Error(
          `Virtual disk ${vhdPath} is already attached but could not be located, and detaching it failed: ` +
            `${errorMessage(detachError)} — detach it manually and retry`,
          { cause: detachError }
        );
      }
      await sleep(DISCOVERY_POLL_MS);
    }

    const getDisks = loadNative<{ getDisks(): DiskLike[] }>();
    const before = getDisks.getDisks().map((d) => ({ index: d.index, size: d.size }));
    report('Attaching virtual disk…');
    await attachForUse(vhdPath, opts.readOnly === true);
    attachedByUs = true;

    diskIndex = await pollForAttachedDisk(vhdPath, before, info.virtualSize);
    if (diskIndex === null) {
      throw new Error(`Attached the virtual disk ${vhdPath} but could not determine which disk it maps to`);
    }
    if (!(await waitForDiskToAppear(diskIndex))) {
      throw new Error(`Virtual disk attached as disk ${diskIndex} but the device never appeared`);
    }
    return { diskIndex, attachedByUs };
  } catch (error) {
    let suffix = '';
    if (attachedByUs) {
      try {
        await detachWithRetries(vhdPath);
        suffix = ' The virtual disk was detached again; retry when ready.';
      } catch (detachError) {
        suffix =
          ` The virtual disk could not be detached automatically (${errorMessage(detachError)}); ` +
          `detach it manually and retry.`;
      }
    } else if (info.isLoaded) {
      suffix = ' The virtual disk remains attached; detach it manually and retry.';
    }
    throw new Error(`${errorMessage(error)}${suffix}`, { cause: error });
  }
}
