import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  LINUX_DATA_PARTITION_LABEL,
  applyGptDataPartitionPlan,
  assessLinuxUsbWriteTarget,
  buildGptDataPartitionPlan,
  createLinuxExfatDataPartition,
  loadLinuxBlockState,
  parseLinuxMediaCreateArgs,
  parseLinuxUsbDisks,
  partitionDeviceNode,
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

function testCrc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of buf) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) {
      if ((crc & 1) !== 0) crc = (crc >>> 1) ^ 0xedb88320;
      else crc >>>= 1;
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

interface GptFixture {
  iso: string;
  isoBytes: Buffer;
  isoSize: number;
  isoEntriesBytes: Buffer;
  isoPrimary: Buffer;
  oldBackupOffset: number;
}

/**
 * A synthetic hybrid rescue ISO: MBR + protective-like hybrid table, a GPT
 * primary header/entry array with 248 slots sized like xorriso's ISO, two
 * existing partitions and an ISO-end backup GPT header.
 */
function buildGptIsoFixture(dir: string): GptFixture {
  const sector = 512;
  const isoSize = 4 * 1024 * 1024;
  const iso = path.join(dir, 'rescue.iso');
  const buf = Buffer.alloc(isoSize);
  for (let i = 0; i < 446; i++) buf[i] = (i * 13 + 7) & 0xff;
  // Hybrid MBR partition 1: bootable ISO partition (boot code/table stays).
  buf[446] = 0x80;
  buf[450] = 0x00;
  buf.writeUInt32LE(64, 454);
  buf.writeUInt32LE(isoSize / sector - 64, 458);
  buf.writeUInt16LE(0xaa55, 510);

  const numEntries = 248;
  const entrySize = 128;
  const entriesBytes = numEntries * entrySize;
  const entriesSectors = Math.ceil(entriesBytes / sector);
  const isoAlt = isoSize / sector - 1;
  const backupEntriesLba = isoAlt - entriesSectors;
  const lastUsable = backupEntriesLba - 1;
  const entries = Buffer.alloc(entriesBytes);
  const typeGuid = Buffer.from('a2a0d0ebe5b9334487c068b6b72699c7', 'hex');
  const putEntry = (
    slot: number,
    first: number,
    last: number,
    name: string,
    uniqueFill: number
  ): void => {
    const off = slot * entrySize;
    typeGuid.copy(entries, off);
    Buffer.alloc(16, uniqueFill).copy(entries, off + 16);
    entries.writeBigUInt64LE(BigInt(first), off + 32);
    entries.writeBigUInt64LE(BigInt(last), off + 40);
    entries.writeUInt16LE(0, off + 48);
    Buffer.from(name, 'utf16le').copy(entries, off + 56);
  };
  putEntry(0, 64, lastUsable, 'ISO', 0x11);
  putEntry(1, 128, 1023, 'EFI', 0x22);

  const makeHeader = (myLba: number, altLba: number, entryLba: number): Buffer => {
    const h = Buffer.alloc(sector);
    h.write('EFI PART', 0, 'latin1');
    h.writeUInt32LE(0x00010000, 8);
    h.writeUInt32LE(92, 12);
    h.writeUInt32LE(0, 16);
    h.writeBigUInt64LE(BigInt(myLba), 24);
    h.writeBigUInt64LE(BigInt(altLba), 32);
    h.writeBigUInt64LE(64n, 40);
    h.writeBigUInt64LE(BigInt(lastUsable), 48);
    Buffer.alloc(16, 0x33).copy(h, 56);
    h.writeBigUInt64LE(BigInt(entryLba), 72);
    h.writeUInt32LE(numEntries, 80);
    h.writeUInt32LE(entrySize, 84);
    h.writeUInt32LE(testCrc32(entries), 88);
    h.writeUInt32LE(testCrc32(h.subarray(0, 92)), 16);
    return h;
  };
  const primary = makeHeader(1, isoAlt, 2);
  primary.copy(buf, sector);
  entries.copy(buf, 2 * sector);
  const oldBackup = makeHeader(isoAlt, 1, backupEntriesLba);
  oldBackup.copy(buf, isoAlt * sector);
  entries.copy(buf, backupEntriesLba * sector);
  fs.writeFileSync(iso, buf);
  return {
    iso,
    isoBytes: buf,
    isoSize,
    isoEntriesBytes: entries,
    isoPrimary: primary,
    oldBackupOffset: isoAlt * sector
  };
}

function readAt(fd: number, offset: number, length: number): Buffer {
  const buf = Buffer.alloc(length);
  let got = 0;
  while (got < length) {
    const n = fs.readSync(fd, buf, got, length - got, offset + got);
    if (n <= 0) break;
    got += n;
  }
  return buf.subarray(0, got);
}

describe('optional exFAT data partition (GPT edit)', () => {
  it('derives Linux partition node names for sd, nvme and mmc devices', () => {
    expect(partitionDeviceNode('/dev/sdb', 3)).toBe('/dev/sdb3');
    expect(partitionDeviceNode('/dev/nvme0n1', 3)).toBe('/dev/nvme0n1p3');
    expect(partitionDeviceNode('/dev/mmcblk0', 3)).toBe('/dev/mmcblk0p3');
    expect(partitionDeviceNode('/dev/sdb/', 2)).toBe('/dev/sdb2');
  });

  it('plans a trailing Microsoft-basic partition, relocates backup GPT and preserves MBR/ISO entries', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-gpt-plan-'));
    try {
      const fx = buildGptIsoFixture(dir);
      const deviceSize = fx.isoSize + 68 * 1024 * 1024;
      const diskSectors = Math.floor(deviceSize / 512);
      const plan = buildGptDataPartitionPlan(fx.iso, deviceSize);
      const entriesSectors = Math.ceil((248 * 128) / 512);
      const lastUsable = diskSectors - entriesSectors - 2;
      expect(plan.partNumber).toBe(3);
      expect(plan.firstLba).toBe(fx.isoSize / 512);
      expect(plan.firstLba % 2048).toBe(0);
      expect(plan.lastLba).toBe(lastUsable);
      expect(plan.sizeBytes).toBe((lastUsable - plan.firstLba + 1) * 512);
      expect(plan.sizeBytes).toBeGreaterThanOrEqual(64 * 1024 * 1024);
      expect(plan.backupHeaderOffset).toBe((diskSectors - 1) * 512);
      expect(plan.oldBackupHeaderOffset).toBe(fx.oldBackupOffset);

      const target = path.join(dir, 'usb.img');
      fs.writeFileSync(target, Buffer.alloc(deviceSize));
      const seed = fs.openSync(target, 'r+');
      try {
        fs.writeSync(seed, fx.isoBytes, 0, fx.isoBytes.length, 0);
      } finally {
        fs.closeSync(seed);
      }
      applyGptDataPartitionPlan(target, plan);

      const fd = fs.openSync(target, 'r');
      try {
        // MBR/boot code and hybrid table are untouched.
        expect(readAt(fd, 0, 512).equals(fx.isoBytes.subarray(0, 512))).toBe(true);
        const primary = readAt(fd, 512, 512);
        expect(primary.subarray(0, 8).toString('latin1')).toBe('EFI PART');
        expect(Number(primary.readBigUInt64LE(24))).toBe(1);
        expect(Number(primary.readBigUInt64LE(32))).toBe(diskSectors - 1);
        expect(Number(primary.readBigUInt64LE(48))).toBe(lastUsable);
        const hdrForCrc = Buffer.from(primary);
        hdrForCrc.writeUInt32LE(0, 16);
        expect(testCrc32(hdrForCrc.subarray(0, 92))).toBe(primary.readUInt32LE(16));
        const entries = readAt(fd, 2 * 512, 248 * 128);
        expect(testCrc32(entries)).toBe(primary.readUInt32LE(88));
        // Existing two entries are unchanged; the third is the new exFAT partition.
        expect(entries.subarray(0, 2 * 128).equals(fx.isoEntriesBytes.subarray(0, 2 * 128))).toBe(true);
        const entry = entries.subarray(2 * 128, 3 * 128);
        expect(entry.subarray(0, 16).toString('hex')).toBe('a2a0d0ebe5b9334487c068b6b72699c7');
        expect(Number(entry.readBigUInt64LE(32))).toBe(plan.firstLba);
        expect(Number(entry.readBigUInt64LE(40))).toBe(plan.lastLba);
        expect(entry.subarray(56, 56 + LINUX_DATA_PARTITION_LABEL.length * 2).toString('utf16le')).toBe(
          LINUX_DATA_PARTITION_LABEL
        );
        // Backup entries + header live at the end of the larger USB device.
        const backupHeader = readAt(fd, plan.backupHeaderOffset, 512);
        expect(backupHeader.subarray(0, 8).toString('latin1')).toBe('EFI PART');
        expect(Number(backupHeader.readBigUInt64LE(24))).toBe(diskSectors - 1);
        expect(Number(backupHeader.readBigUInt64LE(32))).toBe(1);
        expect(backupHeader.readBigUInt64LE(72)).toBe(BigInt(plan.backupEntriesOffset / 512));
        const backupEntries = readAt(fd, plan.backupEntriesOffset, entries.length);
        expect(backupEntries.equals(entries)).toBe(true);
        // The ISO-build backup header at the old end is cleared.
        expect(readAt(fd, fx.oldBackupOffset, 512).every((b) => b === 0)).toBe(true);
      } finally {
        fs.closeSync(fd);
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('refuses non-GPT images, too little trailing space and corrupted GPT checksums', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-gpt-refuse-'));
    try {
      const plain = path.join(dir, 'plain.iso');
      fs.writeFileSync(plain, Buffer.alloc(2 * 1024 * 1024));
      expect(() => buildGptDataPartitionPlan(plain, 128 * 1024 * 1024)).toThrow(/no GPT/);

      const fx = buildGptIsoFixture(dir);
      expect(() => buildGptDataPartitionPlan(fx.iso, fx.isoSize + 16 * 1024 * 1024)).toThrow(/at least/);
      expect(() => buildGptDataPartitionPlan(fx.iso, fx.isoSize)).toThrow(/no trailing space|no room/);

      const corrupt = Buffer.from(fx.isoBytes);
      corrupt[2 * 512 + 32] ^= 0xff; // entry array no longer matches its CRC
      const bad = path.join(dir, 'corrupt.iso');
      fs.writeFileSync(bad, corrupt);
      expect(() => buildGptDataPartitionPlan(bad, 128 * 1024 * 1024)).toThrow(/checksum is invalid/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('applies the GPT edit, rereads the table and formats the new node as exFAT', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-exfat-create-'));
    try {
      const fx = buildGptIsoFixture(dir);
      const deviceSize = fx.isoSize + 68 * 1024 * 1024;
      const plan = buildGptDataPartitionPlan(fx.iso, deviceSize);
      const target = path.join(dir, 'usb.img');
      fs.writeFileSync(target, Buffer.alloc(deviceSize));
      const fd = fs.openSync(target, 'r+');
      try {
        fs.writeSync(fd, fx.isoBytes, 0, fx.isoBytes.length, 0);
      } finally {
        fs.closeSync(fd);
      }
      const calls: Array<{ file: string; args: string[] }> = [];
      const phases: string[] = [];
      const deps = {
        run: async (file: string, args: string[]) => {
          calls.push({ file, args });
          return { ok: true, code: 0, stdout: '', stderr: '' };
        },
        pathExists: (p: string) => p === '/dev/sdb3',
        sleep: async () => {}
      };
      const result = await createLinuxExfatDataPartition({
        device: '/dev/sdb',
        targetPath: target,
        plan,
        deps,
        onPhase: (phase) => phases.push(phase),
        isCancelled: () => false
      });
      expect(result).toEqual({ ok: true, partitionDevice: '/dev/sdb3', sizeBytes: plan.sizeBytes });
      expect(calls.map((c) => c.file)).toEqual(['blockdev', 'udevadm', 'mkfs.exfat']);
      expect(calls[0].args).toEqual(['--rereadpt', '/dev/sdb']);
      expect(calls[2].args).toEqual(['-n', LINUX_DATA_PARTITION_LABEL, '/dev/sdb3']);
      expect(phases).toEqual(['partitioning', 'formatting']);

      const failing = await createLinuxExfatDataPartition({
        device: '/dev/sdb',
        targetPath: target,
        plan,
        deps: {
          ...deps,
          run: async (file, args) => {
            if (file === 'mkfs.exfat') {
              return { ok: false, code: 1, stdout: '', stderr: 'mkfs.exfat: No such device' };
            }
            return { ok: true, code: 0, stdout: '', stderr: '' };
          }
        }
      });
      expect(failing.ok).toBe(false);
      expect(failing.error).toMatch(/mkfs\.exfat failed: mkfs\.exfat: No such device/);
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
      confirmed: true,
      dataPartition: false
    });
    expect(
      parseLinuxMediaCreateArgs(['create', '--iso=/tmp/r.iso', '--usb=/dev/sdc', '--yes'])
    ).toMatchObject({ ok: true, isoPath: '/tmp/r.iso', device: '/dev/sdc', confirmed: true, dataPartition: false });
    expect(
      parseLinuxMediaCreateArgs([
        'create',
        '--iso',
        '/tmp/OPBS-Rescue-arm64.iso',
        '--usb',
        '/dev/sdb',
        '--yes',
        '--data-partition'
      ])
    ).toMatchObject({ ok: true, dataPartition: true, confirmed: true });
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
