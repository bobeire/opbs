import { describe, it, expect } from 'vitest';
import { parseLsblk, isDiskBlankInSnapshot } from '../../src/main/utils/disk-enumerator';

// Shape of `lsblk -J -b -p -o NAME,TYPE,SIZE,MODEL,SERIAL,MOUNTPOINT,FSTYPE,LABEL,START`
const sample = {
  blockdevices: [
    {
      name: '/dev/nvme0n1',
      type: 'disk',
      size: 1000204886016,
      model: 'Samsung SSD 980 PRO 1TB',
      serial: 'S5GXNX0R123456',
      children: [
        {
          name: '/dev/nvme0n1p1',
          type: 'part',
          size: 104857600,
          start: 2048,
          fstype: 'vfat',
          label: 'EFI',
          mountpoint: '/boot/efi'
        },
        {
          name: '/dev/nvme0n1p2',
          type: 'part',
          size: 995000000000,
          start: 206848,
          fstype: 'ntfs',
          label: 'Windows',
          mountpoint: null
        },
        {
          name: '/dev/nvme0n1p3',
          type: 'part',
          size: 4000000000,
          start: 995206848,
          fstype: 'ext4',
          label: '',
          mountpoint: '/'
        }
      ]
    },
    {
      name: '/dev/sda',
      type: 'disk',
      size: 4000787030016,
      model: ' USB Disk  ',
      serial: '',
      children: [
        {
          name: '/dev/sda1',
          type: 'part',
          size: 1000000000,
          start: 2048,
          fstype: 'exfat',
          label: 'STICK',
          mountpoint: '/media/stick'
        }
      ]
    },
    { name: '/dev/sdb', type: 'disk', size: 0, model: '', serial: '' }
  ]
};

describe('parseLsblk', () => {
  it('maps disks and partitions into the Windows enumerator shape', () => {
    const disks = parseLsblk(sample);

    expect(disks).toHaveLength(3);
    expect(disks[0]).toMatchObject({
      index: 0,
      model: 'Samsung SSD 980 PRO 1TB',
      serial: 'S5GXNX0R123456',
      size: 1000204886016
    });
    // 0-based ordinals, like the Windows enumerator.
    expect(disks[0].partitions.map((part) => part.partitionIndex)).toEqual([0, 1, 2]);
    // Kernel device paths are kept for the raw I/O layer.
    expect(disks[0].devicePath).toBe('/dev/nvme0n1');
    expect(disks[0].partitions[1].devicePath).toBe('/dev/nvme0n1p2');
    expect(disks[0].partitions[0]).toMatchObject({
      diskIndex: 0,
      offset: 2048 * 512,
      fsType: 'vfat',
      label: 'EFI',
      driveLetter: null,
      isBoot: true,
      isSystem: false
    });
    expect(disks[0].partitions[2].isSystem).toBe(true);
  });

  it('trims model/serial and falls back to the device name', () => {
    const disks = parseLsblk(sample);
    expect(disks[1].model).toBe('USB Disk');
    expect(disks[2].model).toBe('/dev/sdb');
    expect(disks[2].partitions).toEqual([]);
  });

  it('tolerates missing or malformed input', () => {
    expect(parseLsblk(null)).toEqual([]);
    expect(parseLsblk({})).toEqual([]);
    expect(parseLsblk({ blockdevices: [{ type: 'loop' }] })).toEqual([]);
  });

  it('detects a blank disk from the lsblk snapshot', () => {
    const disks = parseLsblk(sample);
    expect(isDiskBlankInSnapshot(disks, 2)).toBe(true);
    expect(isDiskBlankInSnapshot(disks, 0)).toBe(false);
    expect(isDiskBlankInSnapshot(disks, 1)).toBe(false);
  });

  it('treats a missing snapshot or disk as not blank', () => {
    expect(isDiskBlankInSnapshot(null, 0)).toBe(false);
    expect(isDiskBlankInSnapshot(parseLsblk(sample), 99)).toBe(false);
  });

  it('ignores legacy floppy devices that lsblk reports as disks', () => {
    const disks = parseLsblk({
      blockdevices: [
        { name: '/dev/fd0', type: 'disk', size: 4096 },
        { name: '/dev/vda', type: 'disk', size: 134217728, children: [] }
      ]
    });
    expect(disks.map((d) => d.devicePath)).toEqual(['/dev/vda']);
    expect(disks[0].index).toBe(0);
  });
});
