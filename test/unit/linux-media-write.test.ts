import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  assessLinuxUsbWriteTarget,
  loadLinuxBlockState,
  parseLinuxMediaCreateArgs,
  parseLinuxUsbDisks,
  validateIsoFile,
  writeIsoContent
} from '../../src/main/utils/linux-media-write';
import { formatLinuxUsbDriveOption } from '../../src/main/utils/media-drives';

const baseLsblk = {
  blockdevices: [
    {
      name: '/dev/sda',
      type: 'disk',
      size: 512_000_000_000,
      model: 'System SSD',
      serial: 'SYS1',
      tran: 'sata',
      rm: false,
      ro: false,
      mountpoint: null,
      children: [
        { name: '/dev/sda1', type: 'part', size: 1_000_000_000, fstype: 'vfat', mountpoint: '/boot/efi', label: 'EFI' },
        { name: '/dev/sda2', type: 'part', size: 500_000_000_000, fstype: 'ext4', mountpoint: '/', label: 'root' }
      ]
    },
    {
      name: '/dev/sdb',
      type: 'disk',
      size: 16_000_000_000,
      model: 'Cruzer Blade',
      serial: 'USB1',
      tran: 'usb',
      rm: true,
      ro: false,
      mountpoint: null,
      children: [
        {
          name: '/dev/sdb1',
          type: 'part',
          size: 16_000_000_000,
          fstype: 'exfat',
          mountpoint: '/media/me/STICK',
          label: 'STICK'
        }
      ]
    },
    {
      name: '/dev/sdc',
      type: 'disk',
      size: 8_000_000_000,
      model: 'Locked Stick',
      tran: 'usb',
      rm: true,
      ro: true,
      mountpoint: null,
      children: []
    },
    {
      name: '/dev/sdd',
      type: 'disk',
      size: 32_000_000_000,
      model: 'USB SSD',
      tran: 'usb',
      rm: false,
      ro: false,
      mountpoint: null,
      children: []
    },
    { name: '/dev/loop0', type: 'loop', size: 1_000_000_000 }
  ]
};

const baseMounts = [
  '/dev/sda1 /boot/efi vfat rw 0 0',
  '/dev/sda2 / ext4 rw 0 0',
  '/dev/sdb1 /media/me/STICK exfat rw 0 0'
];

function copyLsblk(): typeof baseLsblk {
  return JSON.parse(JSON.stringify(baseLsblk)) as typeof baseLsblk;
}

describe('parseLinuxUsbDisks', () => {
  it('lists writable USB/removable whole disks and their partitions', () => {
    const disks = parseLinuxUsbDisks(baseLsblk);
    expect(disks.map((d) => d.device)).toEqual(['/dev/sdb', '/dev/sdd']);
    const stick = disks[0];
    expect(stick.model).toBe('Cruzer Blade');
    expect(stick.sizeBytes).toBe(16_000_000_000);
    expect(stick.removable).toBe(true);
    expect(stick.transport).toBe('usb');
    expect(stick.partitions).toHaveLength(1);
    expect(stick.partitions[0]).toMatchObject({ device: '/dev/sdb1', label: 'STICK', fsType: 'exfat' });
  });

  it('excludes internal disks, read-only sticks, loops and malformed JSON', () => {
    expect(parseLinuxUsbDisks(baseLsblk).some((d) => d.device === '/dev/sda')).toBe(false);
    expect(parseLinuxUsbDisks(baseLsblk).some((d) => d.device === '/dev/sdc')).toBe(false);
    expect(parseLinuxUsbDisks(baseLsblk).some((d) => d.device === '/dev/loop0')).toBe(false);
    expect(parseLinuxUsbDisks(null)).toEqual([]);
    expect(parseLinuxUsbDisks({ blockdevices: [null, { type: 'disk' }] })).toEqual([]);
  });

  it('formats a picker label with device path, model, size and traits', () => {
    const stick = parseLinuxUsbDisks(baseLsblk)[0];
    const text = formatLinuxUsbDriveOption(stick);
    expect(text).toContain('/dev/sdb - Cruzer Blade');
    expect(text).toContain('GB');
    expect(text).toContain('USB, removable');
  });
});

describe('assessLinuxUsbWriteTarget', () => {
  it('accepts a USB stick mounted under /media and asks to unmount it first', () => {
    const result = assessLinuxUsbWriteTarget({
      target: '/dev/sdb',
      lsblk: baseLsblk,
      mounts: baseMounts,
      isoSizeBytes: 8_000_000_000
    });
    expect(result.ok).toBe(true);
    expect(result.mountsToUnmount).toEqual(['/media/me/STICK']);
    expect(result.problems).toEqual([]);
  });

  it('accepts an unmounted USB SSD', () => {
    const result = assessLinuxUsbWriteTarget({
      target: '/dev/sdd',
      lsblk: baseLsblk,
      mounts: baseMounts,
      isoSizeBytes: 8_000_000_000
    });
    expect(result.ok).toBe(true);
    expect(result.mountsToUnmount).toEqual([]);
  });

  it('refuses a USB stick that holds the ISO being written', () => {
    const result = assessLinuxUsbWriteTarget({
      target: '/dev/sdb',
      lsblk: baseLsblk,
      mounts: baseMounts,
      isoPath: '/media/me/STICK/OPBS-Rescue-amd64.iso',
      isoSizeBytes: 8_000_000_000
    });
    expect(result.ok).toBe(false);
    expect(result.mountsToUnmount).toEqual([]);
    expect(result.problems.join(' ')).toMatch(/protected path/);
  });

  it('refuses a USB disk that hosts the running system', () => {
    const lsblk = {
      blockdevices: [
        {
          name: '/dev/sda',
          type: 'disk',
          size: 512_000_000_000,
          tran: 'usb',
          rm: true,
          children: [
            { name: '/dev/sda1', type: 'part', fstype: 'vfat', mountpoint: '/boot/efi' },
            { name: '/dev/sda2', type: 'part', fstype: 'ext4', mountpoint: '/' }
          ]
        }
      ]
    };
    const result = assessLinuxUsbWriteTarget({
      target: '/dev/sda',
      lsblk,
      mounts: ['/dev/sda1 /boot/efi vfat rw 0 0', '/dev/sda2 / ext4 rw 0 0']
    });
    expect(result.ok).toBe(false);
    expect(result.problems.join(' ')).toMatch(/protected path/);
  });

  it('refuses a stick that holds /home', () => {
    const lsblk = copyLsblk();
    lsblk.blockdevices[1].children[0].mountpoint = '/home';
    const result = assessLinuxUsbWriteTarget({
      target: '/dev/sdb',
      lsblk,
      mounts: ['/dev/sdb1 /home ext4 rw 0 0'],
      protectedPaths: ['/', '/home/user']
    });
    expect(result.ok).toBe(false);
    expect(result.problems.join(' ')).toMatch(/protected path \/home\/user/);
  });

  it('refuses an internal disk even when asked directly', () => {
    const result = assessLinuxUsbWriteTarget({ target: '/dev/sda', lsblk: baseLsblk, mounts: baseMounts });
    expect(result.ok).toBe(false);
    expect(result.problems.join(' ')).toMatch(/not a USB or removable drive/);
  });

  it('refuses a partition and tells the user to select the whole disk', () => {
    const result = assessLinuxUsbWriteTarget({ target: '/dev/sdb1', lsblk: baseLsblk, mounts: baseMounts });
    expect(result.ok).toBe(false);
    expect(result.problems.join(' ')).toMatch(/not a whole disk device/);
    expect(result.problems.join(' ')).toContain('/dev/sdb');
  });

  it('refuses an unknown device and a malformed target', () => {
    expect(
      assessLinuxUsbWriteTarget({ target: '/dev/sdz', lsblk: baseLsblk, mounts: baseMounts }).problems.join(' ')
    ).toMatch(/not a known block device/);
    expect(
      assessLinuxUsbWriteTarget({ target: 'sdb', lsblk: baseLsblk, mounts: baseMounts }).problems.join(' ')
    ).toMatch(/Invalid USB target/);
  });

  it('refuses read-only and too-small devices', () => {
    const readOnly = assessLinuxUsbWriteTarget({ target: '/dev/sdc', lsblk: baseLsblk, mounts: baseMounts });
    expect(readOnly.ok).toBe(false);
    expect(readOnly.problems.join(' ')).toMatch(/read-only/);

    const tooSmall = assessLinuxUsbWriteTarget({
      target: '/dev/sdb',
      lsblk: baseLsblk,
      mounts: baseMounts,
      isoSizeBytes: 20_000_000_000
    });
    expect(tooSmall.ok).toBe(false);
    expect(tooSmall.problems.join(' ')).toMatch(/larger USB drive/);
  });

  it('refuses a disk used as swap, from lsblk or /proc/swaps', () => {
    const lsblk = copyLsblk();
    lsblk.blockdevices[1].children[0].mountpoint = '[SWAP]';
    lsblk.blockdevices[1].children[0].fstype = 'swap';
    const fromTree = assessLinuxUsbWriteTarget({
      target: '/dev/sdb',
      lsblk,
      mounts: [],
      protectedPaths: []
    });
    expect(fromTree.ok).toBe(false);
    expect(fromTree.problems.join(' ')).toMatch(/used as swap/);

    const fromProc = assessLinuxUsbWriteTarget({
      target: '/dev/sdb',
      lsblk: baseLsblk,
      mounts: [],
      swaps: ['/dev/sdb1 partition 8388604 0 -2'],
      protectedPaths: []
    });
    expect(fromProc.ok).toBe(false);
    expect(fromProc.problems.join(' ')).toMatch(/used as swap/);
  });

  it('refuses a mount outside removable-media roots and suggests unmounting', () => {
    const lsblk = copyLsblk();
    lsblk.blockdevices[1].children[0].mountpoint = null;
    const result = assessLinuxUsbWriteTarget({
      target: '/dev/sdb',
      lsblk,
      mounts: ['/dev/sdb1 /data ext4 rw 0 0'],
      protectedPaths: ['/']
    });
    expect(result.ok).toBe(false);
    expect(result.problems.join(' ')).toMatch(/mounted at \/data/);
    expect(result.problems.join(' ')).toMatch(/umount \/data/);
  });

  it('matches /proc/mounts entries by child device when lsblk has no mountpoint', () => {
    const lsblk = copyLsblk();
    lsblk.blockdevices[1].children[0].mountpoint = null;
    const result = assessLinuxUsbWriteTarget({
      target: '/dev/sdb',
      lsblk,
      mounts: ['/dev/sdb1 /media/me/STICK exfat rw 0 0'],
      protectedPaths: ['/']
    });
    expect(result.ok).toBe(true);
    expect(result.mountsToUnmount).toEqual(['/media/me/STICK']);
  });
});

describe('loadLinuxBlockState', () => {
  it('reads lsblk, canonicalizes devices and returns mounts/swaps lines', async () => {
    const state = await loadLinuxBlockState({
      run: async () => ({
        ok: true,
        code: 0,
        stdout: JSON.stringify({
          blockdevices: [{ name: '/dev/mapper/root', type: 'disk', mountpoint: '/' }]
        }),
        stderr: ''
      }),
      readText: async (file) =>
        file === '/proc/mounts'
          ? '/dev/mapper/root / ext4 rw 0 0\n/dev/sdb1 /media/me/STICK\\040one exfat rw 0 0\n'
          : 'Filename Type Size Used Priority\n/dev/sdb2 partition 100 0 -2\n',
      realpath: (file) => (file === '/dev/mapper/root' ? '/dev/dm-0' : file),
      isRoot: () => true
    });
    expect(state.ok).toBe(true);
    expect((state.lsblk as { blockdevices: Array<{ name: string }> }).blockdevices[0].name).toBe('/dev/dm-0');
    expect(state.mounts).toEqual([
      '/dev/dm-0 / ext4 rw 0 0',
      '/dev/sdb1 /media/me/STICK\\040one exfat rw 0 0'
    ]);
    expect(state.swaps).toEqual(['/dev/sdb2 partition 100 0 -2']);
  });

  it('reports lsblk failures and unparseable output', async () => {
    const failed = await loadLinuxBlockState({
      run: async () => ({ ok: false, code: 1, stdout: '', stderr: 'lsblk: boom', error: 'exit 1' })
    });
    expect(failed.ok).toBe(false);
    expect(failed.error).toMatch(/Could not list block devices/);
    const badJson = await loadLinuxBlockState({
      run: async () => ({ ok: true, code: 0, stdout: 'not json', stderr: '' })
    });
    expect(badJson.ok).toBe(false);
    expect(badJson.error).toMatch(/unparseable/);
  });
});

describe('validateIsoFile', () => {
  it('accepts a non-empty .iso regular file and rejects other inputs', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-linux-media-'));
    try {
      const iso = path.join(dir, 'OPBS-Rescue-amd64.iso');
      fs.writeFileSync(iso, Buffer.from('iso bytes'));
      expect(validateIsoFile(iso)).toMatchObject({ ok: true, path: iso, sizeBytes: 9 });

      expect(validateIsoFile('').error).toMatch(/No ISO file/);
      const notIso = path.join(dir, 'rescue.txt');
      fs.writeFileSync(notIso, 'x');
      expect(validateIsoFile(notIso).error).toMatch(/not an \.iso/);
      expect(validateIsoFile(path.join(dir, 'missing.iso')).error).toMatch(/not found/);
      const empty = path.join(dir, 'empty.iso');
      fs.writeFileSync(empty, '');
      expect(validateIsoFile(empty).error).toMatch(/empty/);
      const dirIso = path.join(dir, 'folder.iso');
      fs.mkdirSync(dirIso);
      expect(validateIsoFile(dirIso).error).toMatch(/Not a regular file/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('writeIsoContent', () => {
  it('writes the whole ISO, verifies it and reports writing/verifying/completed', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-linux-write-'));
    try {
      const source = path.join(dir, 'rescue.iso');
      const target = path.join(dir, 'target.img');
      const payload = Buffer.alloc(5 * 1024 * 1024 + 123);
      for (let i = 0; i < payload.length; i++) payload[i] = (i * 31 + 7) & 0xff;
      fs.writeFileSync(source, payload);
      fs.writeFileSync(target, Buffer.alloc(0));

      const phases: string[] = [];
      const result = await writeIsoContent(source, target, payload.length, (p) => phases.push(p.phase));
      expect(result).toEqual({ bytesWritten: payload.length, verified: true });
      expect(fs.readFileSync(target).equals(payload)).toBe(true);
      expect(phases).toContain('writing');
      expect(phases).toContain('verifying');
      expect(phases[phases.length - 1]).toBe('completed');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('stops with a clear error when the source is shorter than expected', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-linux-write-'));
    try {
      const source = path.join(dir, 'short.iso');
      const target = path.join(dir, 'target.img');
      fs.writeFileSync(source, Buffer.alloc(1024, 1));
      fs.writeFileSync(target, Buffer.alloc(0));
      await expect(writeIsoContent(source, target, 4096)).rejects.toThrow(/ended early/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('honours cancellation before writing anything', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-linux-write-'));
    try {
      const source = path.join(dir, 'rescue.iso');
      const target = path.join(dir, 'target.img');
      fs.writeFileSync(source, Buffer.alloc(1024, 2));
      fs.writeFileSync(target, Buffer.alloc(0));
      await expect(writeIsoContent(source, target, 1024, undefined, () => true)).rejects.toThrow(
        /cancelled/i
      );
      expect(fs.statSync(target).size).toBe(0);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('parseLinuxMediaCreateArgs', () => {
  it('accepts --iso <rescue.iso> --usb <device> --yes in both flag forms', () => {
    expect(
      parseLinuxMediaCreateArgs(['create', '--iso', '/tmp/OPBS-Rescue-amd64.iso', '--usb', '/dev/sdb', '--yes'])
    ).toEqual({
      ok: true,
      isoPath: '/tmp/OPBS-Rescue-amd64.iso',
      device: '/dev/sdb',
      confirmed: true
    });
    expect(
      parseLinuxMediaCreateArgs(['create', '--iso=/tmp/r.iso', '--usb=/dev/sdc', '--yes'])
    ).toMatchObject({ ok: true, isoPath: '/tmp/r.iso', device: '/dev/sdc', confirmed: true });
  });

  it('requires both the source ISO and the USB device, and the --yes confirmation', () => {
    const missing = parseLinuxMediaCreateArgs(['create', '--iso', '/tmp/r.iso']);
    expect(missing.ok).toBe(false);
    expect(missing.error).toMatch(/Windows-only/);
    expect(missing.error).toMatch(/--usb/);
    const unconfirmed = parseLinuxMediaCreateArgs(['create', '--iso', '/tmp/r.iso', '--usb', '/dev/sdb']);
    expect(unconfirmed.ok).toBe(false);
    expect(unconfirmed.error).toMatch(/--yes/);
    const flagAsValue = parseLinuxMediaCreateArgs(['create', '--iso', '--usb', '/dev/sdb', '--yes']);
    expect(flagAsValue.ok).toBe(false);
  });
});
