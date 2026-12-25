import { describe, it, expect } from 'vitest';
import {
  parseLinuxBackupDestinations,
  type LinuxBackupDestination
} from '../../src/main/utils/linux-backup';

const MOUNTS = [
  'proc /proc proc rw,nosuid,nodev,noexec,relatime 0 0',
  'sysfs /sys sysfs rw,nosuid,nodev,noexec,relatime 0 0',
  'tmpfs /run tmpfs rw,nosuid,nodev 0 0',
  '/dev/sda2 / ext4 rw,relatime 0 0',
  '/dev/sda1 /boot/efi vfat rw,relatime 0 0',
  '/dev/sdb1 /media/me/OPBS\\040USB exfat rw,nosuid,nodev 0 0',
  '/dev/sdc1 /run/opbs-media/sdc1 ext4 ro,relatime 0 0',
  '/dev/sdd1 /run/opbs-media-rw/sdd1 ntfs rw,relatime 0 0',
  '/dev/loop0 /snap/core/1 squashfs ro,relatime 0 0',
  'overlay /var/lib/docker/overlay2/abc overlay rw,lowerdir=/a 0 0',
  '/dev/sde1 /srv/readonly ext4 ro,relatime 0 0'
].join('\n');

const writable = (p: string): boolean => p !== '/srv/readonly';

describe('parseLinuxBackupDestinations', () => {
  it('keeps writable block-backed mounts and skips pseudo/read-only filesystems', () => {
    const dst = parseLinuxBackupDestinations(MOUNTS, {
      isWritable: writable,
      freeBytes: (p) => (p === '/media/me/OPBS USB' ? 123_456 : 10)
    });
    expect(dst.map((d) => d.path)).toEqual([
      '/run/opbs-media-rw/sdd1',
      '/media/me/OPBS USB',
      '/',
      '/boot/efi'
    ]);
    const usb = dst.find((d) => d.path === '/media/me/OPBS USB') as LinuxBackupDestination;
    expect(usb.device).toBe('/dev/sdb1');
    expect(usb.fsType).toBe('exfat');
    expect(usb.freeBytes).toBe(123_456);
    expect(usb.label).toContain('/media/me/OPBS USB');
    expect(usb.label).toContain('/dev/sdb1');
  });

  it('excludes a writable entry the probe rejects and drops duplicates', () => {
    const text = [
      '/dev/sda2 / ext4 rw 0 0',
      '/dev/sdb1 /mnt/data ext4 rw 0 0',
      '/dev/sdb1 /mnt/data ext4 rw 0 0',
      '/dev/sdc1 /mnt/no-write vfat rw 0 0'
    ].join('\n');
    const dst = parseLinuxBackupDestinations(text, {
      isWritable: (p) => p !== '/mnt/no-write',
      freeBytes: () => 0
    });
    expect(dst.map((d) => d.path)).toEqual(['/mnt/data', '/']);
  });

  it('ignores malformed lines and non-/dev sources', () => {
    expect(parseLinuxBackupDestinations('', { isWritable: () => true, freeBytes: () => 0 })).toEqual([]);
    expect(
      parseLinuxBackupDestinations('garbage\n/dev/sda1 relative ext4 rw 0 0', {
        isWritable: () => true,
        freeBytes: () => 0
      })
    ).toEqual([]);
  });
});
