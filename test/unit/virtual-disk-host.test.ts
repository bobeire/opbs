import { describe, it, expect, vi, beforeEach } from 'vitest';

const fsState = vi.hoisted(() => ({ type: 'FAT32' as string | null }));
vi.mock('../../src/main/utils/location', () => ({
  detectFilesystemType: vi.fn(() => fsState.type)
}));

import { virtualDiskHostProblem, FAT32_MAX_FILE_BYTES } from '../../src/main/utils/virtual-disk';
import { detectFilesystemType } from '../../src/main/utils/location';

const GiB = 1024 ** 3;

describe('virtualDiskHostProblem', () => {
  beforeEach(() => {
    fsState.type = 'FAT32';
    vi.mocked(detectFilesystemType).mockClear();
  });

  it('refuses a virtual disk larger than 4 GiB on FAT32 with the reason and a way out', () => {
    const problem = virtualDiskHostProblem(
      { path: 'E:\\restore-target.vhdx', virtualSize: 256 * GiB, type: 'dynamic' },
      256 * GiB
    );
    expect(problem).toMatch(/FAT32/);
    expect(problem).toMatch(/4 GiB/);
    expect(problem).toContain('E:\\restore-target.vhdx');
    expect(problem).toMatch(/NTFS, exFAT or ReFS/);
  });

  it('allows a virtual disk that fits within the FAT32 file-size ceiling', () => {
    expect(
      virtualDiskHostProblem(
        { path: 'E:\\small.vhdx', virtualSize: FAT32_MAX_FILE_BYTES, type: 'dynamic' },
        FAT32_MAX_FILE_BYTES
      )
    ).toBeNull();
  });

  it('does not object on NTFS or when the filesystem cannot be detected', () => {
    const target = { path: 'C:\\VMs\\target.vhdx', virtualSize: 256 * GiB, type: 'dynamic' };
    fsState.type = 'NTFS';
    expect(virtualDiskHostProblem(target, 256 * GiB)).toBeNull();
    fsState.type = null;
    expect(virtualDiskHostProblem(target, 256 * GiB)).toBeNull();
  });
});
