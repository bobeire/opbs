import { describe, it, expect, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  runRestoreWizard,
  runBackupWizard,
  runRecoveryMenu,
  askPowerNow,
  scanDrivesForImages,
  fmtBytes,
  type WizardIO,
  type WizardDeps,
  type WizardImage,
  type BackupWizardDeps
} from '../../src/main/cli/restore-wizard';

interface FakeIo {
  io: WizardIO;
  prompts: string[];
  output: string[];
  text(): string;
}

/** Scripted WizardIO: answers prompts from a fixed queue, records everything. */
function fakeIO(inputs: string[]): FakeIo {
  const prompts: string[] = [];
  const output: string[] = [];
  let next = 0;
  const io: WizardIO = {
    print: (line = '') => {
      output.push(line);
    },
    write: (text) => {
      output.push(text);
    },
    ask: async (prompt) => {
      prompts.push(prompt);
      if (next >= inputs.length) {
        throw new Error(`unexpected prompt: ${prompt}`);
      }
      return inputs[next++];
    },
    close: () => undefined
  };
  return { io, prompts, output, text: () => output.join('\n') };
}

const IMAGE_A: WizardImage = {
  path: 'D:\\backups\\sys.opbs',
  name: 'sys.opbs',
  size: 11_600_000_000,
  timestamp: Date.parse('2026-09-20T14:02:00Z'),
  incremental: false,
  encrypted: false
};

const IMAGE_B: WizardImage = {
  path: 'D:\\backups\\home.opbs',
  name: 'home.opbs',
  size: 45_000_000_000,
  timestamp: Date.parse('2026-08-02T09:11:00Z'),
  incremental: true,
  encrypted: false
};

function makeDeps(overrides: Partial<WizardDeps> = {}): WizardDeps {
  return {
    scanDrives: vi.fn(async () => [IMAGE_A]),
    scanDir: vi.fn(async () => [IMAGE_A, IMAGE_B]),
    describeImage: vi.fn(async () => ({
      encrypted: false,
      incremental: false,
      totalSize: 11_600_000_000,
      partitions: [
        { index: 0, size: 104_857_600, fsType: 'fat32' },
        { index: 1, size: 11_495_142_400, fsType: 'ntfs' }
      ],
      sourceDisk: { model: 'Samsung SSD 980', serial: 'S123' }
    })),
    getDisks: vi.fn(async () => [
      { index: 0, size: 512_000_000_000, model: 'Samsung SSD 980', serial: 'S123' },
      { index: 1, size: 2_000_000_000_000, model: 'WDC WD20EZAZ', serial: 'W777' }
    ]),
    getPartitions: vi.fn(async () => [
      { partitionIndex: 0, size: 104_857_600, fsType: 'fat32', label: 'EFI' },
      { partitionIndex: 1, size: 511_000_000_000, fsType: 'ntfs', label: 'Windows' }
    ]),
    preflight: vi.fn(async (config) => ({
      imagePath: config.imagePath,
      verifyBeforeWrite: config.verifyBeforeWrite,
      targets: config.targetPartitions.map((partitionIndex) => ({
        diskIndex: config.targetDiskIndex,
        partitionIndex,
        offset: 0
      })),
      warnings: ['preflight warning shown']
    }) as never),
    renderPlan: vi.fn(
      () => 'Image: D:\\backups\\sys.opbs\nTarget partitions: disk 0\nwarning: preflight warning shown'
    ),
    execute: vi.fn(async () => ({ ok: true, bytesWritten: 11_600_000_000 })),
    ...overrides
  };
}

describe('runRestoreWizard', () => {
  it('restores the whole disk after image/disk selection, defaults and RESTORE confirm', async () => {
    const { io, text } = fakeIO(['1', '0', '', '', '', '', 'RESTORE']);
    const deps = makeDeps();

    const code = await runRestoreWizard(io, deps);

    expect(code).toBe(0);
    expect(deps.execute).toHaveBeenCalledTimes(1);
    expect(deps.execute).toHaveBeenCalledWith(
      {
        imagePath: 'D:\\backups\\sys.opbs',
        targetDiskIndex: 0,
        targetPartitions: [0, 1],
        verifyBeforeWrite: true,
        verifyAfterRestore: true,
        clearFreeSpace: true
      },
      expect.any(Function)
    );
    // Preflight runs before the restore is executed.
    expect((deps.preflight as ReturnType<typeof vi.fn>).mock.invocationCallOrder[0]).toBeLessThan(
      (deps.execute as ReturnType<typeof vi.fn>).mock.invocationCallOrder[0]
    );
    const out = text();
    expect(out).toContain('[1/4] Select the backup image');
    expect(out).toContain('[4/4] Review and confirm');
    expect(out).toContain('preflight warning shown');
    expect(out).toContain('Restore OK');
    // Disk 0 shares the image's source serial — the wizard must say so.
    expect(out).toContain('same physical disk the backup came from');
  });

  it('asks for a passphrase on encrypted images and passes it through', async () => {
    const { io } = fakeIO(['1', 'hunter2', '0', 'w', '', '', '', 'RESTORE']);
    const deps = makeDeps({
      describeImage: vi.fn(async () => ({
        encrypted: true,
        incremental: false,
        totalSize: 11_600_000_000,
        partitions: [{ index: 0, size: 11_600_000_000, fsType: 'ntfs' }]
      }))
    });

    const code = await runRestoreWizard(io, deps);

    expect(code).toBe(0);
    expect(deps.execute).toHaveBeenCalledWith(
      expect.objectContaining({ passphrase: 'hunter2', targetPartitions: [0] }),
      expect.any(Function)
    );
  });

  it('re-asks after an invalid disk number', async () => {
    const { io, prompts, text } = fakeIO(['1', '9', '1', 'w', 'n', '', '', 'RESTORE']);
    const deps = makeDeps();

    const code = await runRestoreWizard(io, deps);

    expect(code).toBe(0);
    expect(prompts.filter((p) => p === 'Disk > ')).toHaveLength(2);
    expect(text()).toContain('Enter a disk number from this list');
    expect(deps.execute).toHaveBeenCalledWith(
      expect.objectContaining({ targetDiskIndex: 1, verifyBeforeWrite: false }),
      expect.any(Function)
    );
  });

  it('supports selecting specific partitions and rejects invalid ones first', async () => {
    const { io, text } = fakeIO(['1', '1', 'p', '7', '0,1', '', '', '', 'RESTORE']);
    const deps = makeDeps();

    const code = await runRestoreWizard(io, deps);

    expect(code).toBe(0);
    expect(text()).toContain('Invalid selection');
    expect(deps.execute).toHaveBeenCalledWith(
      expect.objectContaining({ targetPartitions: [0, 1] }),
      expect.any(Function)
    );
  });

  it('cancels without executing when the confirmation is not RESTORE', async () => {
    const { io, text } = fakeIO(['1', '0', 'w', 'y', '', '', 'no']);
    const deps = makeDeps();

    const code = await runRestoreWizard(io, deps);

    expect(code).toBe(0);
    expect(deps.execute).not.toHaveBeenCalled();
    expect(text()).toContain('Cancelled — nothing was written');
  });

  it('aborts cleanly when q is typed at the image prompt', async () => {
    const { io, text } = fakeIO(['q']);
    const deps = makeDeps();

    const code = await runRestoreWizard(io, deps);

    expect(code).toBe(0);
    expect(deps.scanDrives).toHaveBeenCalledTimes(1);
    expect(deps.execute).not.toHaveBeenCalled();
    expect(text()).toContain('Aborted — nothing was written');
  });

  it('verifies the written blocks only when asked to', async () => {
    // The after-write check is the one that proves a restore actually landed
    // (field report: a restore that "succeeded" but left the volume needing
    // chkdsk). On by default; say n to skip it.
    const { io, text } = fakeIO(['1', '0', '', '', '', 'n', 'RESTORE']);
    const deps = makeDeps();

    expect(await runRestoreWizard(io, deps)).toBe(0);
    expect(deps.execute).toHaveBeenCalledWith(
      expect.objectContaining({ verifyAfterRestore: false }),
      expect.any(Function)
    );
    expect(text()).toContain('Verify write: no');
  });

  it('returns 1 and explains a failed preflight without executing', async () => {
    const { io, text } = fakeIO(['1', '0', 'w', '', '', '']);
    const deps = makeDeps({
      preflight: vi.fn(async () => {
        throw new Error('target disk too small');
      })
    });

    const code = await runRestoreWizard(io, deps);

    expect(code).toBe(1);
    expect(deps.execute).not.toHaveBeenCalled();
    expect(text()).toContain('Preflight FAILED: target disk too small');
    expect(text()).toContain('Nothing was written');
  });

  it('reports a failed restore result', async () => {
    const { io, text } = fakeIO(['1', '0', 'w', '', '', '', 'RESTORE']);
    const deps = makeDeps({
      execute: vi.fn(async () => ({ ok: false, error: 'write failed' }))
    });

    const code = await runRestoreWizard(io, deps);

    expect(code).toBe(1);
    expect(text()).toContain('Restore FAILED: write failed');
  });

  it('treats a thrown execute as a failed restore', async () => {
    const { io, text } = fakeIO(['1', '0', 'w', '', '', '', 'RESTORE']);
    const deps = makeDeps({
      execute: vi.fn(async () => {
        throw new Error('disk vanished');
      })
    });

    const code = await runRestoreWizard(io, deps);

    expect(code).toBe(1);
    expect(text()).toContain('Restore FAILED: disk vanished');
  });

  it('renders live progress from the execute callback', async () => {
    const { io, text } = fakeIO(['1', '0', 'w', '', '', '', 'RESTORE']);
    const deps = makeDeps({
      execute: vi.fn(async (_config, onProgress) => {
        onProgress({
          phase: 'writing',
          percent: 50,
          bytesDone: 5 * 1024 ** 3,
          totalBytes: 10 * 1024 ** 3,
          speed: 100 * 1024 ** 2,
          currentPartition: 'Partition 1',
          createdAt: 0
        });
        return { ok: true, bytesWritten: 5 * 1024 ** 3 };
      })
    });

    const code = await runRestoreWizard(io, deps);

    expect(code).toBe(0);
    const out = text();
    expect(out).toContain('[writing]  50%  5.0 GB/10.0 GB  100 MB/s  Partition 1');
  });

  it('accepts a typed .opbs path when the drive scan finds nothing', async () => {
    const { io } = fakeIO(['D:\\backups\\sys.opbs', '0', 'w', '', '', '', 'RESTORE']);
    const deps = makeDeps({ scanDrives: vi.fn(async () => []) });

    const code = await runRestoreWizard(io, deps);

    expect(code).toBe(0);
    expect(deps.scanDir).not.toHaveBeenCalled();
    expect(deps.execute).toHaveBeenCalledWith(
      expect.objectContaining({ imagePath: 'D:\\backups\\sys.opbs' }),
      expect.any(Function)
    );
  });

  it('accepts a typed Macrium .mrimgx path when the drive scan finds nothing', async () => {
    const { io } = fakeIO(['D:\\backups\\win.mrimgx', '0', 'w', '', '', '', 'RESTORE']);
    const deps = makeDeps({ scanDrives: vi.fn(async () => []) });

    const code = await runRestoreWizard(io, deps);

    expect(code).toBe(0);
    expect(deps.scanDir).not.toHaveBeenCalled();
    expect(deps.execute).toHaveBeenCalledWith(
      expect.objectContaining({ imagePath: 'D:\\backups\\win.mrimgx' }),
      expect.any(Function)
    );
  });

  it('lists a typed folder and lets the user pick one of its images', async () => {
    const { io } = fakeIO(['D:\\backups', '2', '1', 'w', '', '', '', 'RESTORE']);
    const deps = makeDeps({ scanDrives: vi.fn(async () => []) });

    const code = await runRestoreWizard(io, deps);

    expect(code).toBe(0);
    expect(deps.scanDir).toHaveBeenCalledWith('D:\\backups');
    expect(deps.execute).toHaveBeenCalledWith(
      expect.objectContaining({ imagePath: 'D:\\backups\\home.opbs', targetPartitions: [0, 1] }),
      expect.any(Function)
    );
  });

  it('rejects an unreadable image and re-prompts', async () => {
    const { io, text } = fakeIO(['1', '1', '0', 'w', '', '', '', 'RESTORE']);
    const describeCalls: string[] = [];
    let shouldFail = true;
    const deps = makeDeps({
      describeImage: async (imagePath) => {
        describeCalls.push(imagePath);
        if (shouldFail) {
          shouldFail = false;
          throw new Error('not an OPBS image');
        }
        return {
          encrypted: false,
          incremental: false,
          totalSize: 11_600_000_000,
          partitions: [
            { index: 0, size: 104_857_600, fsType: 'fat32' },
            { index: 1, size: 11_495_142_400, fsType: 'ntfs' }
          ],
          sourceDisk: { model: 'Samsung SSD 980', serial: 'S123' }
        };
      }
    });

    const code = await runRestoreWizard(io, deps);

    expect(code).toBe(0);
    expect(describeCalls).toHaveLength(2);
    expect(text()).toContain('Cannot use that image: not an OPBS image');
  });

  it('nudges a numeric answer when the scan found no images', async () => {
    const { io, text } = fakeIO(['3', 'D:\\backups\\sys.opbs', '0', 'w', '', '', '', 'RESTORE']);
    const deps = makeDeps({ scanDrives: vi.fn(async () => []) });

    const code = await runRestoreWizard(io, deps);

    expect(code).toBe(0);
    expect(text()).toContain('No image list');
  });

  it('rescans when r is entered', async () => {
    const { io } = fakeIO(['r', '1', '0', 'w', '', '', '', 'RESTORE']);
    const deps = makeDeps();

    const code = await runRestoreWizard(io, deps);

    expect(code).toBe(0);
    expect(deps.scanDrives).toHaveBeenCalledTimes(2);
  });

  it('returns 1 when no disks are available', async () => {
    const { io, text } = fakeIO(['1']);
    const deps = makeDeps({ getDisks: vi.fn(async () => []) });

    const code = await runRestoreWizard(io, deps);

    expect(code).toBe(1);
    expect(text()).toContain('No disks found');
    expect(deps.execute).not.toHaveBeenCalled();
  });

  it('prompts for ReDeploy hardware adaptation inside WinPE and passes hardwareAdapt', async () => {
    const driverDir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-wizard-drivers-'));
    try {
      const { io, prompts, text } = fakeIO([
        '1',
        '0',
        '',
        '',
        '',
        '',
        'y',
        driverDir,
        'y',
        'y',
        'n',
        'y',
        'uefi',
        'RESTORE'
      ]);
      const deps = makeDeps({
        isWinPE: () => true,
        findDriverFolder: () => driverDir
      });

      const code = await runRestoreWizard(io, deps);

      expect(code).toBe(0);
      expect(deps.execute).toHaveBeenCalledWith(
        expect.objectContaining({
          hardwareAdapt: {
            driverPaths: [path.resolve(driverDir)],
            allowUnsignedDrivers: true,
            repairBootCriticalServices: true,
            refreshBootFiles: true,
            bootFirmware: 'uefi'
          }
        }),
        expect.any(Function)
      );
      expect(prompts.join('\n')).toContain('Prepare restored Windows for different hardware');
      expect(prompts.join('\n')).toContain(`Driver folder(s) or .inf file(s), comma-separated [${driverDir}]`);
      expect(prompts.join('\n')).toContain('Allow unsigned driver packages');
      expect(text()).toContain(`Adapt     : Windows drivers from ${path.resolve(driverDir)}`);
      expect(text()).toContain('unsigned allowed');
    } finally {
      fs.rmSync(driverDir, { recursive: true, force: true });
    }
  });

  it('does not ask about hardware adaptation outside WinPE or for non-Windows images', async () => {
    const { io, prompts } = fakeIO(['1', '0', '', '', '', '', 'RESTORE']);
    const deps = makeDeps({ isWinPE: () => false });
    expect(await runRestoreWizard(io, deps)).toBe(0);
    expect(prompts.join('\n')).not.toContain('different hardware');

    const { io: io2, prompts: prompts2 } = fakeIO(['1', '0', '', '', '', '', 'RESTORE']);
    const linuxDeps = makeDeps({
      isWinPE: () => true,
      describeImage: vi.fn(async () => ({
        encrypted: false,
        incremental: false,
        totalSize: 4_000_000_000,
        partitions: [{ index: 0, size: 4_000_000_000, fsType: 'ext4' }]
      }))
    });
    expect(await runRestoreWizard(io2, linuxDeps)).toBe(0);
    expect(prompts2.join('\n')).not.toContain('different hardware');
  });
});

describe('scanDrivesForImages', () => {
  it('returns an empty list for drives that do not exist', () => {
    expect(scanDrivesForImages({ drives: ['?'] })).toEqual([]);
  });

  it('finds images under explicit roots (Linux mounted media)', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-scan-roots-'));
    try {
      fs.mkdirSync(path.join(root, 'OPBS-Images', 'nested'), { recursive: true });
      fs.writeFileSync(path.join(root, 'OPBS-Images', 'sys.opbs'), 'x');
      fs.writeFileSync(path.join(root, 'OPBS-Images', 'nested', 'data.mrimgx'), 'xx');
      fs.writeFileSync(path.join(root, 'OPBS-Images', 'old.mrimg'), 'xxx');
      fs.writeFileSync(path.join(root, 'notes.txt'), 'not an image');
      const found = scanDrivesForImages({ roots: [root] });
      expect(found.map((image) => image.name).sort()).toEqual(['data.mrimgx', 'old.mrimg', 'sys.opbs']);
      expect(found.find((image) => image.name === 'sys.opbs')?.path).toBe(
        path.join(root, 'OPBS-Images', 'sys.opbs')
      );
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('fmtBytes', () => {
  it('formats sizes', () => {
    expect(fmtBytes(0)).toBe('0 B');
    expect(fmtBytes(1024)).toBe('1.0 KB');
    expect(fmtBytes(5 * 1024 ** 3)).toBe('5.0 GB');
    expect(fmtBytes(-1)).toBe('0 B');
    expect(fmtBytes(Number.NaN)).toBe('0 B');
  });
});

describe('runRecoveryMenu', () => {
  it('offers restore, backup, a shell and a way out of Windows PE', async () => {
    const { io, text } = fakeIO(['2']);
    expect(await runRecoveryMenu(io)).toBe('backup');
    expect(text()).toContain('Restore this machine');
    expect(text()).toContain('Back up this machine');
    expect(text()).toContain('Command prompt');
    // Closing the console used to be the only way off the media, and that
    // dropped the machine into Windows repair mode (field report 2026-11-01).
    expect(text()).toContain('[4] Reboot');
    expect(text()).toContain('[5] Shut down');
  });

  it('says that exit returns from the shell to the menu', async () => {
    const { io, text } = fakeIO(['3']);
    expect(await runRecoveryMenu(io)).toBe('shell');
    expect(text()).toContain('type  exit  to come back to this menu');
  });

  it('accepts the short answers and re-prompts on nonsense', async () => {
    const nonsense = fakeIO(['what', 'r']);
    expect(await runRecoveryMenu(nonsense.io)).toBe('restore');
    expect(nonsense.text()).toContain('Enter 0, 1, 2, 3, 4, 5 or q.');
    expect(await runRecoveryMenu(fakeIO(['3']).io)).toBe('shell');
    expect(await runRecoveryMenu(fakeIO(['4']).io)).toBe('reboot');
    expect(await runRecoveryMenu(fakeIO(['5']).io)).toBe('shutdown');
    expect(await runRecoveryMenu(fakeIO(['reboot']).io)).toBe('reboot');
    expect(await runRecoveryMenu(fakeIO(['shutdown']).io)).toBe('shutdown');
    // q leaves the menu for a plain prompt instead of looping.
    expect(await runRecoveryMenu(fakeIO(['q']).io)).toBe('exit');
  });
});

describe('askPowerNow', () => {
  it('warns that the media must come out before a reboot', async () => {
    const { io, prompts, text } = fakeIO(['']);
    expect(await askPowerNow(io, 'reboot')).toBe(true);
    expect(text()).toContain('Remove the recovery media');
    expect(prompts[prompts.length - 1]).toContain('Press Enter to reboot now');
  });

  it('does not nag about media when shutting down', async () => {
    const { io, prompts, text } = fakeIO(['']);
    expect(await askPowerNow(io, 'shutdown')).toBe(true);
    expect(text()).not.toContain('Remove the recovery media');
    expect(prompts[prompts.length - 1]).toContain('Press Enter to shut down now');
  });

  it('lets the user back out', async () => {
    const { io } = fakeIO(['q']);
    expect(await askPowerNow(io, 'reboot')).toBe(false);
  });
});

describe('runBackupWizard', () => {
  function makeBackupDeps(overrides: Partial<BackupWizardDeps> = {}): BackupWizardDeps {
    return {
      getDisks: vi.fn(async () => [
        { index: 0, size: 512_000_000_000, model: 'Samsung SSD 980', serial: 'S123' }
      ]),
      getPartitions: vi.fn(async () => [
        { partitionIndex: 0, size: 104_857_600, fsType: 'fat32', label: 'EFI' },
        { partitionIndex: 1, size: 511_000_000_000, fsType: 'ntfs', label: 'Windows' }
      ]),
      listDestinations: vi.fn(async () => [
        { path: 'E:\\', label: 'E: Image files', freeBytes: 1_400_000_000_000 }
      ]),
      execute: vi.fn(async () => ({ ok: true, bytesWritten: 46_000_000_000 })),
      ...overrides
    };
  }

  it('backs up the whole disk to the chosen destination on defaults', async () => {
    // source disk, mode (default = whole disk), destination, then three
    // option prompts left at their defaults, then BACKUP.
    const { io, text } = fakeIO(['0', '', '0', '', '', '', 'BACKUP']);
    const deps = makeBackupDeps();

    const code = await runBackupWizard(io, deps);

    expect(code).toBe(0);
    expect(deps.execute).toHaveBeenCalledWith(
      {
        sourceDiskIndex: 0,
        sourcePartitions: [0, 1],
        destinationPath: 'E:\\',
        compressionLevel: 1,
        verificationEnabled: true,
        usedBlocksOnly: true,
        readUnlockedVolumeNoVss: false
      },
      expect.any(Function)
    );
    expect(text()).toContain('Backup complete');
    expect(text()).toContain('The image is in E:\\');
  });

  it('prompts for a recovery password on WinPE before a no-VSS backup', async () => {
    // Deliberately not a real recovery key: the wizard never prints or stores
    // whatever the user types here.
    const recoveryPassword = '9'.repeat(48);
    const { io, text } = fakeIO(['0', '', recoveryPassword, '0', '', '', '', 'BACKUP']);
    const deps = makeBackupDeps({
      isWinPE: () => true,
      getBitlockerStatus: vi.fn(async () => ({
        ok: true,
        volumes: [
          {
            letter: 'C',
            locked: true,
            volumeType: 'OS Volume',
            conversion: 'FullyEncrypted',
            hasRecoveryProtector: true
          }
        ]
      })),
      unlockBitlocker: vi.fn(async () => ({ ok: true }))
    });

    expect(await runBackupWizard(io, deps)).toBe(0);
    expect(deps.unlockBitlocker).toHaveBeenCalledWith('C', recoveryPassword);
    expect(deps.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceDiskIndex: 0,
        sourcePartitions: [0, 1],
        readUnlockedVolumeNoVss: true
      }),
      expect.any(Function)
    );
    const out = text();
    expect(out).toContain('Recovery media mode');
    expect(out).toContain('C: is locked');
    expect(out).toContain('C: unlocked');
    // Secret hygiene: the entered password must never appear in wizard output.
    expect(out).not.toContain(recoveryPassword);
  });

  it('stops the no-VSS backup when the recovery password cannot unlock the volume', async () => {
    const recoveryPassword = '8'.repeat(48);
    const { io, text } = fakeIO(['0', '', recoveryPassword, recoveryPassword, recoveryPassword]);
    const deps = makeBackupDeps({
      isWinPE: () => true,
      getBitlockerStatus: vi.fn(async () => ({
        ok: true,
        volumes: [{ letter: 'C', locked: true, hasRecoveryProtector: true }]
      })),
      unlockBitlocker: vi.fn(async () => ({ ok: false, error: 'invalid password' }))
    });

    expect(await runBackupWizard(io, deps)).toBe(1);
    expect(deps.unlockBitlocker).toHaveBeenCalledTimes(3);
    expect(deps.execute).not.toHaveBeenCalled();
    expect(text()).toContain('Preflight FAILED');
    expect(text()).not.toContain(recoveryPassword);
  });

  it('refuses a no-VSS backup while BitLocker conversion is in progress', async () => {
    const { io, text } = fakeIO(['0', '']);
    const deps = makeBackupDeps({
      isWinPE: () => true,
      getBitlockerStatus: vi.fn(async () => ({
        ok: true,
        volumes: [{ letter: 'C', locked: false, conversion: 'EncryptionInProgress' }]
      }))
    });

    expect(await runBackupWizard(io, deps)).toBe(1);
    expect(deps.execute).not.toHaveBeenCalled();
    expect(text()).toContain('encryption or decryption is');
  });

  it('writes nothing when the confirmation is not BACKUP', async () => {
    const { io, text } = fakeIO(['0', '', '0', '', '', '', 'nope']);
    const deps = makeBackupDeps();

    expect(await runBackupWizard(io, deps)).toBe(1);
    expect(deps.execute).not.toHaveBeenCalled();
    expect(text()).toContain('nothing was written');
  });

  it('re-prompts for partitions the disk does not have', async () => {
    const { io, text } = fakeIO(['0', 'p', '7', '0,1', '0', '', '', '', 'BACKUP']);
    const deps = makeBackupDeps();

    expect(await runBackupWizard(io, deps)).toBe(0);
    expect(deps.execute).toHaveBeenCalledWith(
      expect.objectContaining({ sourcePartitions: [0, 1] }),
      expect.any(Function)
    );
    expect(text()).toContain('Invalid selection');
  });

  it('accepts the partition list typed straight at the mode prompt', async () => {
    // Reaching for "0,1,2,3" is the natural first try; bouncing it with
    // "Enter w or p" teaches a menu nobody asked for (field report
    // 2026-11-01: "Mode > 0,1,2,3" -> "Enter w or p.").
    const { io, text } = fakeIO(['0', '0,1', '0', '', '', '', 'BACKUP']);
    const deps = makeBackupDeps();

    expect(await runBackupWizard(io, deps)).toBe(0);
    expect(deps.execute).toHaveBeenCalledWith(
      expect.objectContaining({ sourcePartitions: [0, 1] }),
      expect.any(Function)
    );
    expect(text()).not.toContain('Enter w or p');
  });

  it('reports a failed backup instead of claiming success', async () => {
    const { io, text } = fakeIO(['0', '', '0', '', '', '', 'BACKUP']);
    const deps = makeBackupDeps({ execute: vi.fn(async () => ({ ok: false, error: 'disk full' })) });

    expect(await runBackupWizard(io, deps)).toBe(1);
    expect(text()).toContain('Backup FAILED: disk full');
    expect(text()).not.toContain('Backup complete');
  });

  it('says so when there is nowhere to write', async () => {
    const { io, text } = fakeIO(['0', '']);
    const deps = makeBackupDeps({ listDestinations: vi.fn(async () => []) });

    expect(await runBackupWizard(io, deps)).toBe(1);
    expect(deps.execute).not.toHaveBeenCalled();
    expect(text()).toContain('No destination volume found');
  });

  it('back up wizard on Linux warns about live capture and sets allowInconsistentCapture', async () => {
    const { io, text } = fakeIO(['0', '', '0', '', '', '', 'BACKUP']);
    const deps = makeBackupDeps({
      platform: 'linux',
      listDestinations: vi.fn(async () => [
        { path: '/media/me/OPBS-USB', label: '/media/me/OPBS-USB (/dev/sdb1, ext4)', freeBytes: 100_000_000 }
      ])
    });

    expect(await runBackupWizard(io, deps)).toBe(0);
    expect(deps.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        destinationPath: '/media/me/OPBS-USB',
        readUnlockedVolumeNoVss: false,
        allowInconsistentCapture: true
      }),
      expect.any(Function)
    );
    const out = text();
    expect(out).toContain('Linux live capture');
    expect(out).toContain('crash-consistent');
    expect(out).toContain('live, crash-consistent (no VSS; no guaranteed point in time)');
  });

  it('accepts a rescue-console preset destination without listing volumes', async () => {
    const { io, prompts, text } = fakeIO(['0', '', '', '', '', 'BACKUP']);
    const listDestinations = vi.fn(async () => []);
    const deps = makeBackupDeps({
      platform: 'linux',
      presetDestination: '/run/opbs-media-rw/vdb',
      listDestinations
    });

    expect(await runBackupWizard(io, deps)).toBe(0);
    expect(listDestinations).not.toHaveBeenCalled();
    expect(prompts.join('\n')).not.toContain('Destination >');
    expect(deps.execute).toHaveBeenCalledWith(
      expect.objectContaining({ destinationPath: '/run/opbs-media-rw/vdb', allowInconsistentCapture: true }),
      expect.any(Function)
    );
    expect(text()).toContain('Destination: /run/opbs-media-rw/vdb');
  });
});
