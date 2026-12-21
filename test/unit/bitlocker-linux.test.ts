import { describe, it, expect } from 'vitest';
import {
  isBitlockerFsType,
  bitlockerMapperName,
  bitlockerMapperPath,
  isBitlockerMapperName,
  linuxVolumePathForPartition,
  parseBitlockerLsblk,
  parseBitlkDump,
  listLinuxBitlockerVolumes,
  unlockLinuxBitlockerVolume,
  lockLinuxBitlockerVolume,
  validateBitlockerDevice,
  type BitlockerRunner
} from '../../src/main/utils/bitlocker-linux';

const PASSWORD = '111111-222222-333333-444444-555555-666666-777777-888888';

function ok(stdout: string): { ok: true; code: number; stdout: string; stderr: string } {
  return { ok: true, code: 0, stdout, stderr: '' };
}

function failed(stderr: string): { ok: false; code: number; stdout: string; stderr: string } {
  return { ok: false, code: 1, stdout: '', stderr };
}

const LSBLK_JSON = JSON.stringify({
  blockdevices: [
    {
      name: '/dev/sda',
      type: 'disk',
      fstype: null,
      size: 1000,
      children: [
        { name: '/dev/sda1', type: 'part', fstype: 'vfat', label: 'EFI', size: 100 },
        { name: '/dev/sda2', type: 'part', fstype: 'BitLocker', label: 'Windows', size: 900 }
      ]
    },
    { name: '/dev/sdb', type: 'disk', fstype: 'BitLocker', label: 'To Go', size: 2000 },
    { name: '/dev/loop0', type: 'loop', fstype: 'BitLocker', size: 10 }
  ]
});

const BITLK_DUMP = `Info for BITLK device /dev/sda2.
Version: \t2
GUID: \t8f595209-f5b9-49a0-85d4-cb8f80258c27
Created: \tThu Jul 4 09:01:55 2019
Description: \tDESKTOP-NPM7RCA H: 7/4/2019
Cipher name: \taes
Cipher mode: \txts-plain64
Cipher key: \t128 bits

Keyslots:
 0: VMK
 GUID: \t3e55195c-8811-4d9b-97b4-2b9e5f8f5384
 Protection: \tVMK protected with TPM
 Salt: \t8d7637cc5d885d5ff4f748dbc8440d2e
 Key data size: \t44 [bytes]
 1: VMK
 GUID: \tabc
 Protection: \tVMK protected with recovery passphrase
 Salt: \t00000000000000000000000000000000
 Key data size: \t44 [bytes]
 2: VMK
 GUID: \tdef
 Protection: \tVMK protected with passphrase
 Salt: \t00000000000000000000000000000000
 Key data size: \t44 [bytes]
 3: FVEK
 Key data size: \t44 [bytes]
`;

describe('BitLocker Linux helpers', () => {
  it('recognises BitLocker filesystem types and mapper names', () => {
    expect(isBitlockerFsType('BitLocker')).toBe(true);
    expect(isBitlockerFsType('bitlocker')).toBe(true);
    expect(isBitlockerFsType('ntfs')).toBe(false);
    expect(isBitlockerFsType(undefined)).toBe(false);

    expect(bitlockerMapperName('/dev/sda2')).toBe('opbs-blk-sda2');
    expect(bitlockerMapperName('/dev/nvme0n1p3')).toBe('opbs-blk-nvme0n1p3');
    expect(bitlockerMapperPath('/dev/sda2')).toBe('/dev/mapper/opbs-blk-sda2');
    expect(isBitlockerMapperName('opbs-blk-sda2')).toBe(true);
    expect(isBitlockerMapperName('opbs-blk-../evil')).toBe(false);
    expect(isBitlockerMapperName('other')).toBe(false);
  });

  it('maps a partition to its decrypted device only when a BitLocker mapping exists', () => {
    expect(linuxVolumePathForPartition({ devicePath: '/dev/sda1', fsType: 'vfat' })).toBe('/dev/sda1');
    expect(linuxVolumePathForPartition({ devicePath: '/dev/sda2', fsType: 'BitLocker' }, () => false)).toBeNull();
    const seen: string[] = [];
    const mapped = linuxVolumePathForPartition({ devicePath: '/dev/sda2', fsType: 'BitLocker' }, (p) => {
      seen.push(p);
      return true;
    });
    expect(mapped).toBe('/dev/mapper/opbs-blk-sda2');
    expect(seen).toEqual(['/dev/mapper/opbs-blk-sda2']);
    expect(linuxVolumePathForPartition(undefined)).toBeNull();
    expect(linuxVolumePathForPartition({})).toBeNull();
  });

  it('parses BitLocker partitions and whole-disk BitLocker To Go from lsblk', () => {
    const devices = parseBitlockerLsblk(JSON.parse(LSBLK_JSON));
    expect(devices).toEqual([
      { device: '/dev/sda2', label: 'Windows', size: 900, type: 'part' },
      { device: '/dev/sdb', label: 'To Go', size: 2000, type: 'disk' }
    ]);
  });

  it('parses cryptsetup bitlkDump protector types', () => {
    const info = parseBitlkDump(BITLK_DUMP);
    expect(info.version).toBe('2');
    expect(info.cipher).toBe('aes');
    expect(info.protectors).toEqual([
      { type: 'TPM' },
      { type: 'RecoveryPassword' },
      { type: 'Password' }
    ]);
  });
});

describe('listLinuxBitlockerVolumes', () => {
  it('lists BitLocker volumes with lock state, mapper path and protectors', async () => {
    const calls: Array<{ file: string; args: string[]; input: string | undefined }> = [];
    const run: BitlockerRunner = async (file, args, input) => {
      calls.push({ file, args, input });
      if (file === 'lsblk') return ok(LSBLK_JSON);
      if (file === 'cryptsetup' && args[0] === 'bitlkDump') return ok(BITLK_DUMP);
      return failed('unexpected command');
    };
    const result = await listLinuxBitlockerVolumes({
      run,
      exists: (p) => p === '/dev/mapper/opbs-blk-sdb'
    });
    expect(result.ok).toBe(true);
    expect(calls[0]).toEqual({
      file: 'lsblk',
      args: ['-J', '-b', '-p', '-o', 'NAME,TYPE,FSTYPE,LABEL,SIZE'],
      input: undefined
    });
    expect(calls.filter((c) => c.file === 'cryptsetup')).toHaveLength(2);
    expect(result.volumes).toHaveLength(2);
    expect(result.volumes[0]).toMatchObject({
      device: '/dev/sda2',
      label: 'Windows',
      size: 900,
      locked: true,
      mapperName: 'opbs-blk-sda2',
      mapperDevice: '/dev/mapper/opbs-blk-sda2',
      protectors: [{ type: 'TPM' }, { type: 'RecoveryPassword' }, { type: 'Password' }]
    });
    expect(result.volumes[1]).toMatchObject({
      device: '/dev/sdb',
      label: 'To Go',
      size: 2000,
      locked: false,
      mapperName: 'opbs-blk-sdb',
      mapperDevice: '/dev/mapper/opbs-blk-sdb'
    });
  });

  it('reports lsblk failures and tolerates a failed bitlkDump', async () => {
    const failing: BitlockerRunner = async (file) =>
      file === 'lsblk' ? failed('lsblk: permission denied') : ok(BITLK_DUMP);
    const noLsblk = await listLinuxBitlockerVolumes({ run: failing });
    expect(noLsblk.ok).toBe(false);
    expect(noLsblk.error).toContain('permission denied');

    const dumpFails: BitlockerRunner = async (file) =>
      file === 'lsblk' ? ok(LSBLK_JSON) : failed('cryptsetup: not root');
    const result = await listLinuxBitlockerVolumes({ run: dumpFails, exists: () => false });
    expect(result.ok).toBe(true);
    expect(result.volumes[0]?.protectors).toEqual([]);
    expect(result.volumes[0]?.locked).toBe(true);
  });
});

describe('unlockLinuxBitlockerVolume', () => {
  it('pipes the recovery password to cryptsetup open on stdin, never in argv', async () => {
    const calls: Array<{ file: string; args: string[]; input: string | undefined }> = [];
    const run: BitlockerRunner = async (file, args, input) => {
      calls.push({ file, args, input });
      return ok('');
    };
    const result = await unlockLinuxBitlockerVolume('/dev/sda2', PASSWORD, {
      run,
      exists: () => false
    });
    expect(result).toEqual({
      ok: true,
      device: '/dev/sda2',
      mapperName: 'opbs-blk-sda2',
      mapperDevice: '/dev/mapper/opbs-blk-sda2'
    });
    expect(calls).toHaveLength(1);
    expect(calls[0].file).toBe('cryptsetup');
    expect(calls[0].args).toEqual(['open', '--type', 'bitlk', '--key-file=-', '/dev/sda2', 'opbs-blk-sda2']);
    expect(calls[0].input).toBe(`${PASSWORD}\n`);
    // The password must never appear in any argument vector or serialized result.
    expect(JSON.stringify(calls.map((c) => c.args))).not.toContain(PASSWORD);
    expect(JSON.stringify(result)).not.toContain(PASSWORD);
  });

  it('normalises contiguous or space-separated recovery passwords', async () => {
    let seenInput = '';
    const run: BitlockerRunner = async (_file, _args, input) => {
      seenInput = String(input ?? '');
      return ok('');
    };
    const result = await unlockLinuxBitlockerVolume('/dev/nvme0n1p3', PASSWORD.replace(/-/g, ' '), {
      run,
      exists: () => false
    });
    expect(result.ok).toBe(true);
    expect(seenInput).toBe(`${PASSWORD}\n`);
  });

  it('returns the mapper when the volume is already unlocked without calling cryptsetup', async () => {
    let called = false;
    const run: BitlockerRunner = async () => {
      called = true;
      return ok('');
    };
    const result = await unlockLinuxBitlockerVolume('/dev/sda2', PASSWORD, {
      run,
      exists: () => true
    });
    expect(result.ok).toBe(true);
    expect(result.mapperDevice).toBe('/dev/mapper/opbs-blk-sda2');
    expect(called).toBe(false);
  });

  it('rejects bad passwords and bad device paths before spawning anything', async () => {
    let called = false;
    const run: BitlockerRunner = async () => {
      called = true;
      return ok('');
    };
    const short = await unlockLinuxBitlockerVolume('/dev/sda2', '1234', { run });
    expect(short.ok).toBe(false);
    expect(short.error).toContain('48 digits');
    const zeroGroup = await unlockLinuxBitlockerVolume('/dev/sda2', `${'000000'}-222222-333333-444444-555555-666666-777777-888888`, { run });
    expect(zeroGroup.ok).toBe(false);
    expect(zeroGroup.error).toContain('000000');
    const injection = await unlockLinuxBitlockerVolume('/dev/sda2; rm -rf /', PASSWORD, { run });
    expect(injection.ok).toBe(false);
    expect(called).toBe(false);
    expect(validateBitlockerDevice('/dev/sda2').ok).toBe(true);
    expect(validateBitlockerDevice('sda2').ok).toBe(false);
  });

  it('surfaces cryptsetup errors without ever echoing the password', async () => {
    const run: BitlockerRunner = async () =>
      failed(`No key available with this passphrase. (input ${PASSWORD})`);
    const result = await unlockLinuxBitlockerVolume('/dev/sda2', PASSWORD, {
      run,
      exists: () => false
    });
    expect(result.ok).toBe(false);
    expect(result.error).toContain('No key available');
    expect(result.error).not.toContain(PASSWORD);
    expect(result.error).not.toContain(PASSWORD.replace(/-/g, ''));
  });
});

describe('lockLinuxBitlockerVolume', () => {
  it('closes the mapper by device path or mapper name', async () => {
    const calls: string[][] = [];
    const run: BitlockerRunner = async (_file, args) => {
      calls.push(args);
      return ok('');
    };
    expect(await lockLinuxBitlockerVolume('/dev/sda2', { run })).toEqual({
      ok: true,
      mapperName: 'opbs-blk-sda2'
    });
    expect(await lockLinuxBitlockerVolume('opbs-blk-sdb', { run })).toEqual({
      ok: true,
      mapperName: 'opbs-blk-sdb'
    });
    expect(calls).toEqual([
      ['close', 'opbs-blk-sda2'],
      ['close', 'opbs-blk-sdb']
    ]);
    const bad = await lockLinuxBitlockerVolume('sda2', { run });
    expect(bad.ok).toBe(false);
    expect(calls).toHaveLength(2);
  });

  it('reports cryptsetup close failures', async () => {
    const run: BitlockerRunner = async () => failed('Device or resource busy.');
    const result = await lockLinuxBitlockerVolume('/dev/sda2', { run });
    expect(result.ok).toBe(false);
    expect(result.error).toContain('Device or resource busy');
  });
});
