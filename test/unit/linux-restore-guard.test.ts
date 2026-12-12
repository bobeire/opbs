import { describe, it, expect } from 'vitest';
import { assessLinuxRestoreTarget } from '../../src/main/imaging/linux-restore-guard';

// Shape of `lsblk -J -p -o NAME,TYPE,MOUNTPOINT`
const lsblk = {
  blockdevices: [
    {
      name: '/dev/sda',
      type: 'disk',
      mountpoint: null,
      children: [
        { name: '/dev/sda1', type: 'part', mountpoint: '/boot/efi' },
        { name: '/dev/sda2', type: 'part', mountpoint: '/' },
        { name: '/dev/sda3', type: 'part', mountpoint: '[SWAP]' }
      ]
    },
    {
      name: '/dev/sdb',
      type: 'disk',
      mountpoint: null,
      children: [{ name: '/dev/sdb1', type: 'part', mountpoint: null }]
    },
    {
      name: '/dev/sdc',
      type: 'disk',
      mountpoint: null,
      children: [{ name: '/dev/sdc1', type: 'part', mountpoint: '/mnt/data' }]
    },
    {
      name: '/dev/nvme0n1',
      type: 'disk',
      mountpoint: null,
      children: [
        {
          name: '/dev/nvme0n1p1',
          type: 'part',
          mountpoint: null,
          children: [{ name: '/dev/mapper/cryptroot', type: 'crypt', mountpoint: '/' }]
        }
      ]
    }
  ]
};

const mounts = [
  '/dev/sda2 / ext4 rw,relatime 0 0',
  '/dev/sda1 /boot/efi vfat rw 0 0',
  '/dev/sdc1 /mnt/data ext4 rw 0 0',
  '/dev/mapper/cryptroot / ext4 rw 0 0'
];

const swaps = ['/dev/sda3 partition 8388604 0 -2'];

describe('assessLinuxRestoreTarget', () => {
  it('refuses the disk that hosts the running system', () => {
    const result = assessLinuxRestoreTarget({ target: '/dev/sda', lsblk, mounts, swaps });
    expect(result.safe).toBe(false);
    expect(result.problems.join(' ')).toMatch(/\/dev\/sda2 is mounted at \//);
  });

  it('refuses a single partition of an in-use disk', () => {
    expect(assessLinuxRestoreTarget({ target: '/dev/sda1', lsblk, mounts, swaps }).safe).toBe(false);
  });

  it('refuses a disk used as swap', () => {
    const result = assessLinuxRestoreTarget({ target: '/dev/sda', lsblk, mounts: [], swaps });
    expect(result.safe).toBe(false);
    expect(result.problems.join(' ')).toMatch(/swap/);
  });

  it('allows an unused disk', () => {
    expect(assessLinuxRestoreTarget({ target: '/dev/sdb', lsblk, mounts, swaps }).safe).toBe(true);
  });

  it('refuses a disk with a mounted partition', () => {
    expect(assessLinuxRestoreTarget({ target: '/dev/sdc', lsblk, mounts, swaps }).safe).toBe(false);
  });

  it('follows dm/crypt children up to their disk', () => {
    const result = assessLinuxRestoreTarget({ target: '/dev/nvme0n1', lsblk, mounts, swaps });
    expect(result.safe).toBe(false);
    expect(result.problems.join(' ')).toMatch(/cryptroot/);
  });

  it('refuses an unknown device', () => {
    const result = assessLinuxRestoreTarget({ target: '/dev/sdz', lsblk, mounts, swaps });
    expect(result.safe).toBe(false);
    expect(result.problems.join(' ')).toMatch(/not a known block device/);
  });

  it('allows a regular file target', () => {
    expect(assessLinuxRestoreTarget({ target: '/tmp/disk.img', lsblk, mounts, swaps }).safe).toBe(true);
  });
});
