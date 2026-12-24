import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const state = vi.hoisted(() => ({
  infoLoaded: false,
  virtualSize: 64 * 1024 ** 3,
  physicalPath: '\\\\.\\PhysicalDrive7' as string | null,
  disks: [] as Array<{ index: number; size: number }>,
  attachError: null as string | null,
  detachError: null as string | null,
  attachCalls: 0,
  detachCalls: 0
}));

vi.mock('../../src/main/utils/native-loader', () => ({
  loadNative: vi.fn(() => ({ getDisks: () => state.disks }))
}));

vi.mock('../../src/main/utils/virtual-disk', () => ({
  attachVirtualDiskFile: vi.fn(() => {
    state.attachCalls++;
    if (state.attachError) throw new Error(state.attachError);
    state.infoLoaded = true;
  }),
  detachVirtualDiskFile: vi.fn(() => {
    state.detachCalls++;
    if (state.detachError) throw new Error(state.detachError);
    state.infoLoaded = false;
  }),
  readVirtualDiskInfo: vi.fn(() => ({
    virtualSize: state.virtualSize,
    physicalSize: 0,
    blockSize: 32 * 1024 ** 2,
    sectorSize: 512,
    isLoaded: state.infoLoaded
  })),
  virtualDiskPhysicalPath: vi.fn(() => {
    if (state.physicalPath === null) throw new Error('device is not ready (code 21)');
    return state.physicalPath;
  }),
  parsePhysicalDriveIndex: vi.fn((p: string) => {
    const m = /PhysicalDrive(\d+)/i.exec(p ?? '');
    return m ? Number(m[1]) : null;
  }),
  discoverAttachedDiskIndex: vi.fn(() => null)
}));

import { attachAndDiscoverDisk, detachWithRetries } from '../../src/main/helper/vhd-attach';
import { attachVirtualDiskFile, detachVirtualDiskFile } from '../../src/main/utils/virtual-disk';

const VHD = 'E:\\restore-target.vhdx';

describe('vhd-attach', () => {
  beforeEach(() => {
    state.infoLoaded = false;
    state.physicalPath = '\\\\.\\PhysicalDrive7';
    state.disks = [];
    state.attachError = null;
    state.detachError = null;
    state.attachCalls = 0;
    state.detachCalls = 0;
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('detaches a disk it attached when the disk cannot be discovered', async () => {
    vi.useFakeTimers();
    state.physicalPath = null;
    state.disks = [];
    const pending = attachAndDiscoverDisk(VHD);
    const failure = expect(pending).rejects.toThrow(/could not determine which disk it maps to.*detached again/i);
    await vi.advanceTimersByTimeAsync(16000);
    await failure;
    expect(attachVirtualDiskFile).toHaveBeenCalledTimes(1);
    expect(detachVirtualDiskFile).toHaveBeenCalledTimes(1);
  });

  it('detaches and re-attaches a stale attachment that cannot be located', async () => {
    vi.useFakeTimers();
    state.infoLoaded = true;
    state.physicalPath = null;
    state.disks = [];
    // After the stale detach and fresh attach, the disk becomes locatable.
    const originalDetach = vi.mocked(detachVirtualDiskFile).getMockImplementation();
    vi.mocked(detachVirtualDiskFile).mockImplementation(() => {
      state.detachCalls++;
      state.infoLoaded = false;
      state.physicalPath = '\\\\.\\PhysicalDrive7';
      state.disks = [{ index: 7, size: state.virtualSize }];
    });
    const pending = attachAndDiscoverDisk(VHD);
    await vi.advanceTimersByTimeAsync(4000);
    const result = await pending;
    expect(result).toEqual({ diskIndex: 7, attachedByUs: true });
    expect(detachVirtualDiskFile).toHaveBeenCalledTimes(1);
    expect(attachVirtualDiskFile).toHaveBeenCalledTimes(1);
    if (originalDetach) vi.mocked(detachVirtualDiskFile).mockImplementation(originalDetach);
  });

  it('treats a detach that reports not-ready on an already detached disk as done', async () => {
    state.infoLoaded = false;
    state.detachError = 'detachVirtualDisk failed: The device is not ready. (code 21)';
    await expect(detachWithRetries(VHD)).resolves.toBeUndefined();
    expect(detachVirtualDiskFile).toHaveBeenCalledTimes(1);
  });

  it('retries a transient attach failure (ERROR_OPERATION_ABORTED)', async () => {
    vi.useFakeTimers();
    state.physicalPath = '\\\\.\\PhysicalDrive7';
    state.disks = [{ index: 7, size: state.virtualSize }];
    vi.mocked(attachVirtualDiskFile).mockImplementationOnce(() => {
      state.attachCalls++;
      throw new Error('attachVirtualDisk failed: The I/O operation has been aborted ... (code 995)');
    });
    const pending = attachAndDiscoverDisk(VHD);
    await vi.advanceTimersByTimeAsync(1000);
    const result = await pending;
    expect(result).toEqual({ diskIndex: 7, attachedByUs: true });
    expect(state.attachCalls).toBe(2);
  });
});
