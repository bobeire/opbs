import { describe, it, expect } from 'vitest';
import {
  parseMediaDrivesJson,
  formatMediaDriveOption,
  groupMediaDrives,
  protectedDriveLetters,
  usbTargetGuard,
  usbSizeGuard,
  dualPartitionGuard,
  parseVolLabel,
  listVolumesFs,
  FAT32_FORMAT_LIMIT_BYTES,
  listMediaDrives,
  MediaDriveInfo
} from '../../src/main/utils/media-drives';

function drive(over: Partial<MediaDriveInfo> = {}): MediaDriveInfo {
  return {
    letter: 'E',
    volumeLabel: 'STICK',
    fs: 'exFAT',
    sizeBytes: 16_000_000_000,
    diskSizeBytes: 16_000_000_000,
    driveType: 'Removable',
    busType: 'USB',
    model: 'Cruzer Blade',
    removable: true,
    usb: true,
    isSystem: false,
    ...over
  };
}

describe('parseMediaDrivesJson', () => {
  it('parses the PowerShell array output', () => {
    const raw = JSON.stringify([
      {
        letter: 'E',
        volumeLabel: 'STICK',
        fs: 'exFAT',
        sizeBytes: 8_000_000_000,
        driveType: 'Removable',
        busType: 'USB',
        model: 'Cruzer',
        isSystem: false
      }
    ]);
    const drives = parseMediaDrivesJson(raw);
    expect(drives).toHaveLength(1);
    expect(drives[0]).toEqual({
      letter: 'E',
      volumeLabel: 'STICK',
      fs: 'exFAT',
      sizeBytes: 8_000_000_000,
      diskSizeBytes: 0,
      driveType: 'Removable',
      busType: 'USB',
      model: 'Cruzer',
      removable: true,
      usb: true,
      isSystem: false
    });
  });

  it('keeps the disk size separate from the volume size', () => {
    // A stick whose only volume is a leftover 4 GB partition is still an
    // 8 GB device — the media build repartitions the disk, so callers must
    // be able to see both.
    const raw = JSON.stringify([
      {
        letter: 'D',
        volumeLabel: 'OPBS-BOOT',
        fs: 'FAT32',
        sizeBytes: 4_293_918_720,
        diskSizeBytes: 8_035_237_888,
        driveType: 'Removable',
        busType: 'USB',
        model: 'Flash Disk',
        isSystem: false
      }
    ]);
    const drives = parseMediaDrivesJson(raw);
    expect(drives[0].sizeBytes).toBe(4_293_918_720);
    expect(drives[0].diskSizeBytes).toBe(8_035_237_888);
  });

  it('accepts a single object (not wrapped in an array)', () => {
    const drives = parseMediaDrivesJson('{"letter":"D","driveType":"Fixed","busType":"SATA"}');
    expect(drives).toHaveLength(1);
    expect(drives[0].letter).toBe('D');
    expect(drives[0].removable).toBe(false);
    expect(drives[0].usb).toBe(false);
  });

  it('defaults missing fields and normalizes letters and flags', () => {
    const drives = parseMediaDrivesJson(JSON.stringify([{ letter: 'e', driveType: 'Removable', busType: 'usb' }]));
    expect(drives[0].letter).toBe('E');
    expect(drives[0].usb).toBe(true);
    expect(drives[0].removable).toBe(true);
    expect(drives[0].volumeLabel).toBe('');
    expect(drives[0].sizeBytes).toBe(0);
  });

  it('drops garbage, invalid letters and null entries', () => {
    const drives = parseMediaDrivesJson(
      JSON.stringify([null, { letter: 'XY' }, { letter: '' }, 'nope', { driveType: 'Fixed' }])
    );
    expect(drives).toEqual([]);
  });

  it('returns [] for malformed JSON', () => {
    expect(parseMediaDrivesJson('not json')).toEqual([]);
    expect(parseMediaDrivesJson('')).toEqual([]);
    expect(parseMediaDrivesJson('null')).toEqual([]);
  });
});

describe('formatMediaDriveOption', () => {
  it('prefers the volume label and lists bus + removable traits', () => {
    const text = formatMediaDriveOption(drive());
    expect(text).toContain('E: — STICK');
    expect(text).toContain('GB');
    expect(text).toContain('USB, removable');
  });

  it('falls back to the disk model, then to "Local disk"', () => {
    expect(formatMediaDriveOption(drive({ volumeLabel: '' }))).toContain('Cruzer Blade');
    expect(formatMediaDriveOption(drive({ volumeLabel: '', model: '' }))).toContain('Local disk');
  });

  it('marks non-USB fixed disks as INTERNAL', () => {
    const text = formatMediaDriveOption(
      drive({ driveType: 'Fixed', busType: 'SATA', removable: false, usb: false })
    );
    expect(text).toContain('SATA, INTERNAL');
    expect(text).not.toContain('removable');
  });

  it('does not mark USB-attached SSDs as INTERNAL', () => {
    const text = formatMediaDriveOption(drive({ driveType: 'Fixed', removable: false, usb: true }));
    expect(text).toContain('USB');
    expect(text).not.toContain('INTERNAL');
  });
});

describe('groupMediaDrives', () => {
  it('routes USB/removable drives to primary and internal disks to others', () => {
    const groups = groupMediaDrives(
      [
        drive({ letter: 'E' }),
        drive({ letter: 'D', driveType: 'Fixed', busType: 'SATA', removable: false, usb: false, volumeLabel: 'DATA' }),
        drive({ letter: 'F', driveType: 'Fixed', busType: 'USB', removable: false, usb: true, volumeLabel: 'SSD' })
      ],
      []
    );
    expect(groups.primary.map((d) => d.letter)).toEqual(['E', 'F']);
    expect(groups.others.map((d) => d.letter)).toEqual(['D']);
    expect(groups.others[0].text).toContain('INTERNAL');
    expect(groups.primary[0].text).toContain('STICK');
  });

  it('never offers the system drive or explicitly protected letters', () => {
    const groups = groupMediaDrives(
      [
        drive({ letter: 'C', isSystem: true, volumeLabel: '' }),
        drive({ letter: 'A', volumeLabel: 'OPBS-ON-USB' }),
        drive({ letter: 'E' })
      ],
      ['A']
    );
    const letters = [...groups.primary, ...groups.others].map((d) => d.letter);
    expect(letters).toEqual(['E']);
  });

  it('drops optical and network volumes', () => {
    const groups = groupMediaDrives(
      [drive({ letter: 'D', driveType: 'CDRom' }), drive({ letter: 'Z', driveType: 'Network' }), drive({ letter: 'E' })],
      []
    );
    expect(groups.primary.map((d) => d.letter)).toEqual(['E']);
    expect(groups.others).toHaveLength(0);
  });

  it('sorts each group by drive letter', () => {
    const groups = groupMediaDrives([drive({ letter: 'M' }), drive({ letter: 'E' }), drive({ letter: 'G' })], []);
    expect(groups.primary.map((d) => d.letter)).toEqual(['E', 'G', 'M']);
  });
});

describe('protectedDriveLetters', () => {
  it('collects letters from the system drive, executable and app data paths', () => {
    expect(
      protectedDriveLetters({
        systemDrive: 'C:',
        execPath: 'D:\\Program Files\\OPBS\\opbs.exe',
        appData: 'C:\\Users\\me\\AppData\\Roaming\\opbs'
      })
    ).toEqual(['C', 'D']);
  });

  it('tolerates missing values', () => {
    expect(protectedDriveLetters({ systemDrive: null, execPath: undefined, appData: '' })).toEqual([]);
    expect(protectedDriveLetters()).toContain('C');
  });
});

describe('parseVolLabel', () => {
  it('reads the label from `vol` output', () => {
    expect(parseVolLabel('Volume in drive E is OPBS-DATA\r\n Volume Serial Number is 1234')).toBe('OPBS-DATA');
    expect(parseVolLabel('Volume in drive E has no label.')).toBe('');
    expect(parseVolLabel('garbage')).toBe('');
    expect(parseVolLabel('')).toBe('');
  });
});

describe('listVolumesFs', () => {
  it('lists lettered volumes with free space and labels, without PowerShell', () => {
    // The whole point: this must work in WinPE, where `listMediaDrives`
    // dies with "spawnSync powershell.exe ENOENT" (field report 2026-11-01).
    const roots = new Set(['E:\\', 'F:\\', 'X:\\']);
    const volumes = listVolumesFs({
      exists: (root) => roots.has(root),
      freeBytes: (root) => (root === 'E:\\' ? 3_500_000_000 : 100),
      label: (letter) => (letter === 'E' ? 'OPBS-DATA' : '')
    });
    expect(volumes.map((v) => v.letter)).toEqual(['E', 'F', 'X']);
    expect(volumes[0]).toEqual({ letter: 'E', label: 'OPBS-DATA', freeBytes: 3_500_000_000 });
  });

  it('reports zero free space rather than throwing when a volume cannot be measured', () => {
    const volumes = listVolumesFs({
      exists: (root) => root === 'Z:\\',
      freeBytes: () => 0,
      label: () => ''
    });
    expect(volumes).toEqual([{ letter: 'Z', label: '', freeBytes: 0 }]);
  });
});

describe('usbTargetGuard', () => {
  it('refuses the system/app drive even if the UI asks for it', () => {
    const err = usbTargetGuard('C:', ['C', 'D']);
    expect(err).toContain('Refusing');
    expect(err).toContain('C:');
    expect(usbTargetGuard('D', ['C', 'D'])).toContain('Refusing');
  });

  it('accepts a normal letter in any of the shapes the UI may send', () => {
    expect(usbTargetGuard('E', ['C'])).toBeNull();
    expect(usbTargetGuard('E:', ['C'])).toBeNull();
    expect(usbTargetGuard('E:\\', ['C'])).toBeNull();
    expect(usbTargetGuard('e', ['C'])).toBeNull();
  });

  it('refuses malformed targets', () => {
    expect(usbTargetGuard('', ['C'])).toContain('Invalid USB target');
    expect(usbTargetGuard('garbage', ['C'])).toContain('Invalid USB target');
    expect(usbTargetGuard('12:', ['C'])).toContain('Invalid USB target');
  });
});

describe('usbSizeGuard', () => {
  it('accepts drives at or below the FAT32 format limit', () => {
    expect(usbSizeGuard(FAT32_FORMAT_LIMIT_BYTES)).toBeNull();
    expect(usbSizeGuard(16 * 1024 ** 3)).toBeNull();
    expect(usbSizeGuard(32_000_000_000)).toBeNull();
  });

  it('refuses drives above the limit with the FAT32 explanation', () => {
    const err = usbSizeGuard(64 * 1024 ** 3);
    expect(err).toContain('larger than 32 GB');
    expect(err).toContain('FAT32');
    expect(usbSizeGuard(128 * 1024 ** 3)).toContain('Rufus');
  });

  it('stays quiet when the size is unknown or nonsensical', () => {
    expect(usbSizeGuard(undefined)).toBeNull();
    expect(usbSizeGuard(null)).toBeNull();
    expect(usbSizeGuard(0)).toBeNull();
    expect(usbSizeGuard(NaN)).toBeNull();
  });
});

describe('dualPartitionGuard', () => {
  it('accepts big sticks (only the small boot partition is FAT32)', () => {
    expect(dualPartitionGuard(undefined, 128 * 1024 ** 3)).toBeNull();
    expect(dualPartitionGuard(4096, 2 * 1024 ** 4)).toBeNull();
  });

  it('accepts an unknown size instead of blocking the build', () => {
    expect(dualPartitionGuard(4096, undefined)).toBeNull();
    expect(dualPartitionGuard(4096, 0)).toBeNull();
  });

  it('refuses a boot size outside the FAT32-formatable range', () => {
    expect(dualPartitionGuard(512, 32 * 1024 ** 3)).toContain('out of range');
    expect(dualPartitionGuard(64 * 1024, 32 * 1024 ** 3)).toContain('out of range');
  });

  it('refuses a stick that cannot hold boot plus a usable data area', () => {
    const err = dualPartitionGuard(4096, 4.5 * 1024 ** 3);
    expect(err).toContain('too small');
    expect(err).toContain('--boot-size-mb');
    expect(dualPartitionGuard(4096, 8 * 1024 ** 3)).toBeNull();
  });

  it('is handed the DISK size, so a leftover 4 GB volume on an 8 GB stick passes', () => {
    // The first dual-partition build refused exactly this: the failed run had
    // left a single 4 GB partition, the guard saw the volume size and said
    // "too small" for a stick that is in fact 8 GB. winpe-media now passes
    // diskSizeBytes for the device.
    expect(dualPartitionGuard(4096, 8 * 1024 ** 3)).toBeNull();
    expect(dualPartitionGuard(4096, 4 * 1024 ** 3)).toContain('too small');
  });
});

describe('listMediaDrives (live query)', () => {
  it('returns grouped drives with valid letters and never a protected one', async () => {
    const groups = await listMediaDrives();
    expect(Array.isArray(groups.primary)).toBe(true);
    expect(Array.isArray(groups.others)).toBe(true);
    if (groups.error) {
      expect(groups.primary).toHaveLength(0);
      expect(groups.others).toHaveLength(0);
      return;
    }
    const protectedLetters = protectedDriveLetters();
    for (const d of [...groups.primary, ...groups.others]) {
      if (process.platform === 'linux') {
        // Linux lists whole USB disks by device path instead of drive letters.
        expect(d.letter).toMatch(/^\/dev\//);
        expect(d.text).toContain(d.letter);
      } else {
        expect(d.letter).toMatch(/^[A-Z]$/);
        expect(d.text).toContain(`${d.letter}:`);
        expect(protectedLetters).not.toContain(d.letter);
      }
      expect(d.isSystem).toBe(false);
    }
  }, 30_000);
});
