import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  afMerge,
  detectLuksVersion,
  isLuksVolume,
  openLuksVolume,
  parseLuksHeader,
  type Luks1Header,
  type Luks2Header
} from '../../src/main/imaging/fs/luks';
import {
  afSplit,
  buildLuks1Volume,
  buildLuks2Volume,
  hasArgon2Sync,
  type Luks2Fixture
} from '../helpers/luks-fixture';
import {
  EXF4_HELLO,
  EXF4_NOTES,
  buildExt4VolumeData,
  extReader
} from '../helpers/ext-fixture';
import {
  LVM_DATA_OFFSET,
  LVM_EXTENT_SIZE,
  buildLvmPvData
} from '../helpers/lvm-fixture';
import { parseExtSuperblock } from '../../src/main/imaging/fs/ext';
import {
  detectPartitionFilesystem,
  extractPath,
  listDirectory,
  listLvmBrowsePartitions,
  lvmLvPartitionIndex,
  mbrTypeForFs,
  openAnyBrowse,
  openBrowseFromReader,
  readPath,
  type ExtBrowseSession
} from '../../src/main/imaging/fs/file-browse';
import { writeImageFromBytes } from '../helpers/opbs-image';
import { COMPRESSION_NONE } from '../../src/main/imaging/image-format';

const readerOf = (data: Buffer) => extReader(data);

/** Mutate the LUKS2 JSON metadata and recompute the primary header checksum. */
function rewriteLuks2Json(data: Buffer, headerSize: number, mutate: (json: Record<string, any>) => void): Buffer {
  const copy = Buffer.from(data);
  const area = copy.subarray(4096, headerSize);
  const end = area.indexOf(0);
  const parsed = JSON.parse(area.subarray(0, end >= 0 ? end : area.length).toString('utf8'));
  mutate(parsed);
  const json = Buffer.from(JSON.stringify(parsed), 'utf8');
  if (json.length > headerSize - 4096) throw new Error('test JSON does not fit');
  copy.fill(0, 4096, headerSize);
  json.copy(copy, 4096);
  copy.fill(0, 448, 512);
  crypto.createHash('sha256').update(copy.subarray(0, headerSize)).digest().copy(copy, 448);
  return copy;
}

function luks2From(fx: Luks2Fixture, mutate: (json: Record<string, any>) => void): Buffer {
  return rewriteLuks2Json(fx.data, fx.headerSize, mutate);
}

describe('LUKS1 / LUKS2 read-only decryption', () => {
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-luks-'));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('detects and parses LUKS1 headers', () => {
    const plain = buildExt4VolumeData();
    const fx = buildLuks1Volume(plain);
    const reader = readerOf(fx.data);
    expect(detectLuksVersion(reader)).toBe(1);
    expect(isLuksVolume(reader)).toBe(true);

    const header = parseLuksHeader(reader) as Luks1Header;
    expect(header).toMatchObject({
      version: 1,
      cipherName: 'aes',
      cipherMode: 'xts-plain64',
      hashSpec: 'sha256',
      payloadOffsetSectors: 512,
      keyBytes: 64,
      mkDigestIterations: 2,
      uuid: fx.uuid
    });
    expect(header.slots[0]).toMatchObject({
      index: 0,
      active: true,
      iterations: 2,
      keyMaterialOffsetSectors: 8,
      stripes: 4000
    });
    expect(header.slots[0].salt.equals(fx.keyslotSalt)).toBe(true);
    expect(header.slots.slice(1).every((slot) => !slot.active)).toBe(true);

    expect(detectLuksVersion(readerOf(plain))).toBeNull();
    expect(detectLuksVersion(readerOf(Buffer.alloc(2048)))).toBeNull();
    expect(isLuksVolume(readerOf(plain))).toBe(false);
    expect(() => parseLuksHeader(readerOf(plain))).toThrow(/Not a LUKS volume/);

    // Unknown version (magic but version 3) is not treated as LUKS.
    const badVersion = Buffer.from(fx.data.subarray(0, 64));
    badVersion.writeUInt16BE(3, 6);
    expect(detectLuksVersion(readerOf(badVersion))).toBeNull();
  });

  it('detects and parses LUKS2 headers, checksum, keyslot range and order', () => {
    const plain = buildExt4VolumeData();
    const fx = buildLuks2Volume(plain, { label: 'OPBS TESTLUKS2' });
    const reader = readerOf(fx.data);
    expect(detectLuksVersion(reader)).toBe(2);

    const header = parseLuksHeader(reader) as Luks2Header;
    expect(header).toMatchObject({
      version: 2,
      hdrSize: 16384,
      uuid: fx.uuid,
      label: 'OPBS TESTLUKS2',
      checksumAlgorithm: 'sha256',
      keyslotsStart: 2 * 16384,
      keyslotsEnd: fx.keyslotsEnd,
      requirements: [],
      order: [0]
    });
    expect(header.keyslots[0]).toMatchObject({
      id: 0,
      type: 'luks2',
      keySize: 64,
      afType: 'luks1',
      afStripes: 4000,
      afHash: 'sha256',
      areaType: 'raw',
      areaEncryption: 'aes-xts-plain64',
      areaKeySize: 64,
      areaOffset: fx.keyslotAreaOffsets[0],
      areaSize: fx.keyslotAreaSize
    });
    expect(header.keyslots[0].kdf.type).toBe('pbkdf2');
    expect(header.digests[0]).toMatchObject({
      id: 0,
      type: 'pbkdf2',
      keyslots: [0],
      segments: [0],
      hash: 'sha256',
      iterations: 2
    });
    expect(header.segments[0]).toMatchObject({
      id: 0,
      type: 'crypt',
      offset: fx.dataOffset,
      size: null,
      encryption: 'aes-xts-plain64',
      sectorSize: 512,
      ivTweak: 0,
      flags: [],
      hasIntegrity: false
    });

    // Header checksum covers the whole 16 KiB metadata area; any flipped byte fails closed.
    const tampered = Buffer.from(fx.data);
    tampered[4096 + 5] ^= 0x01;
    expect(() => parseLuksHeader(readerOf(tampered))).toThrow(/checksum mismatch/);
    const tamperedChecksum = Buffer.from(fx.data);
    tamperedChecksum[448] ^= 0x80;
    expect(() => parseLuksHeader(readerOf(tamperedChecksum))).toThrow(/checksum mismatch/);
  });

  it('round-trips the anti-forensic splitter', () => {
    for (const [hash, keyLength, stripes] of [
      ['sha256', 64, 4000],
      ['sha256', 64, 7],
      ['sha512', 32, 9],
      ['sha1', 20, 5]
    ] as const) {
      const key = Buffer.alloc(keyLength);
      for (let i = 0; i < keyLength; i++) key[i] = (i * 41 + 7) & 0xff;
      const split = afSplit(key, stripes, hash, 0x17);
      expect(split.length).toBe(keyLength * stripes);
      expect(afMerge(split, keyLength, stripes, hash).equals(key)).toBe(true);
      // Changing one byte of the last stripe changes the merged key.
      const changed = Buffer.from(split);
      changed[changed.length - 1] ^= 0x01;
      expect(afMerge(changed, keyLength, stripes, hash).equals(key)).toBe(false);
      // Invalid layouts are rejected.
      expect(() => afMerge(split, keyLength, stripes + 1, hash)).toThrow(/anti-forensic split layout/);
      expect(() => afMerge(split, 0, stripes, hash)).toThrow(/anti-forensic split layout/);
    }
  });

  it('unlocks a LUKS1 AES-XTS volume, decrypts arbitrary reads and composes with ext4', () => {
    const plain = buildExt4VolumeData();
    const fx = buildLuks1Volume(plain);
    const reader = readerOf(fx.data);

    expect(() => openLuksVolume(reader, 'wrong passphrase')).toThrow(/passphrase does not match/i);
    expect(() => openLuksVolume(reader, '')).toThrow(/passphrase does not match/i);

    const opened = openLuksVolume(reader, fx.passphrase);
    expect(opened).toMatchObject({
      version: 1,
      uuid: fx.uuid,
      encryption: 'aes-xts-plain64',
      keyBytes: 64,
      sectorSize: 512,
      payloadOffset: fx.payloadOffset,
      dataSize: plain.length
    });
    expect(opened.reader.read(0, plain.length).equals(plain)).toBe(true);
    // Unaligned read crossing a sector boundary.
    expect(opened.reader.read(511, 1024).equals(plain.subarray(511, 511 + 1024))).toBe(true);
    // Read touching the end of the data area.
    expect(opened.reader.read(plain.length - 33, 33).equals(plain.subarray(plain.length - 33))).toBe(true);
    expect(opened.reader.read(opened.reader.size, 0)).toHaveLength(0);
    expect(() => opened.reader.read(opened.reader.size - 10, 20)).toThrow(/out of bounds/i);
    expect(() => opened.reader.read(-1, 4)).toThrow(/out of bounds/i);

    expect(parseExtSuperblock(opened.reader).version).toBe('ext4');
  });

  it('unlocks a LUKS1 AES-CBC-ESSIV volume and refuses unsupported ciphers', () => {
    const plain = buildExt4VolumeData();
    const fx = buildLuks1Volume(plain, { encryption: 'aes-cbc-essiv:sha256', keyBytes: 32 });
    const opened = openLuksVolume(readerOf(fx.data), fx.passphrase);
    expect(opened).toMatchObject({
      version: 1,
      encryption: 'aes-cbc-essiv:sha256',
      keyBytes: 32,
      uuid: fx.uuid
    });
    expect(opened.reader.read(0, plain.length).equals(plain)).toBe(true);

    const unsupported = Buffer.from(fx.data);
    unsupported.fill(0, 8, 40);
    unsupported.write('serpent', 8, 'ascii');
    expect(() => openLuksVolume(readerOf(unsupported), fx.passphrase)).toThrow(/unsupported cipher "serpent"/);

    const badMode = Buffer.from(fx.data);
    badMode.fill(0, 40, 72);
    badMode.write('cbc-plain', 40, 'ascii');
    expect(() => openLuksVolume(readerOf(badMode), fx.passphrase)).toThrow(/unsupported encryption/);
  });

  it('unlocks a LUKS2 PBKDF2 volume and rejects wrong passphrases', () => {
    const plain = buildExt4VolumeData();
    const fx = buildLuks2Volume(plain);
    const reader = readerOf(fx.data);

    expect(() => openLuksVolume(reader, 'wrong')).toThrow(/passphrase does not match/i);

    const opened = openLuksVolume(reader, fx.passphrase);
    expect(opened).toMatchObject({
      version: 2,
      uuid: fx.uuid,
      encryption: 'aes-xts-plain64',
      keyBytes: 64,
      sectorSize: 512,
      payloadOffset: fx.dataOffset,
      dataSize: plain.length,
      ivTweak: 0
    });
    expect(opened.reader.read(0, plain.length).equals(plain)).toBe(true);
    expect(opened.reader.read(1000, 3000).equals(plain.subarray(1000, 4000))).toBe(true);
    expect(parseExtSuperblock(opened.reader).version).toBe('ext4');
  });

  it('supports Argon2 KDFs, priority ordering, ignored keyslots and differing keyslot/volume key sizes', () => {
    if (!hasArgon2Sync()) return;
    const plain = buildExt4VolumeData();
    const fx = buildLuks2Volume(plain, {
      passphrase: 'argon2-pass',
      ignoredPassphrase: 'ignored-pass',
      kdf: 'argon2id',
      argon2Memory: 1024,
      argon2Time: 1,
      argon2Cpus: 1,
      keyBytes: 32,
      areaKeySize: 64
    });
    const header = parseLuksHeader(readerOf(fx.data)) as Luks2Header;
    // Slot 0 has priority 0 ("ignore"), so only slot 1 is tried.
    expect(header.order).toEqual([1]);
    expect(header.keyslots[1].keySize).toBe(32);
    expect(header.keyslots[1].areaKeySize).toBe(64);
    expect(header.keyslots[1].kdf).toMatchObject({ type: 'argon2id', memory: 1024, time: 1, cpus: 1 });

    expect(() => openLuksVolume(readerOf(fx.data), 'ignored-pass')).toThrow(/passphrase does not match/i);
    const opened = openLuksVolume(readerOf(fx.data), 'argon2-pass');
    expect(opened).toMatchObject({ version: 2, keyBytes: 32, encryption: 'aes-xts-plain64' });
    expect(opened.reader.read(0, plain.length).equals(plain)).toBe(true);

    const argon2i = buildLuks2Volume(plain, { passphrase: 'i-pass', kdf: 'argon2i', argon2Memory: 1024, argon2Time: 1 });
    expect(openLuksVolume(readerOf(argon2i.data), 'i-pass').reader.read(0, plain.length).equals(plain)).toBe(true);
  });

  it('decrypts LUKS2 volumes with 4096-byte sectors, a non-zero IV tweak and iv_large_sectors', () => {
    const plain = buildExt4VolumeData(); // 1 MiB, multiple of 4096

    const regular = buildLuks2Volume(plain, { sectorSize: 4096 });
    const openedRegular = openLuksVolume(readerOf(regular.data), regular.passphrase);
    expect(openedRegular).toMatchObject({ sectorSize: 4096, ivTweak: 0, dataSize: plain.length });
    expect(openedRegular.reader.read(0, plain.length).equals(plain)).toBe(true);
    // A partial read inside a 4096-byte data unit.
    expect(openedRegular.reader.read(4096 + 17, 5000).equals(plain.subarray(4096 + 17, 4096 + 17 + 5000))).toBe(true);

    const large = buildLuks2Volume(plain, { sectorSize: 4096, ivTweak: 5, ivLargeSectors: true });
    const header = parseLuksHeader(readerOf(large.data)) as Luks2Header;
    expect(header.segments[0]).toMatchObject({ sectorSize: 4096, ivTweak: 5, flags: ['iv_large_sectors'] });
    const openedLarge = openLuksVolume(readerOf(large.data), large.passphrase);
    expect(openedLarge).toMatchObject({ sectorSize: 4096, ivTweak: 5 });
    expect(openedLarge.reader.read(0, plain.length).equals(plain)).toBe(true);
  });

  it('rejects malformed LUKS2 metadata and unsupported layouts fail-closed', () => {
    const plain = buildExt4VolumeData();
    const fx = buildLuks2Volume(plain);
    const open = (data: Buffer) => openLuksVolume(readerOf(data), fx.passphrase);

    expect(() => parseLuksHeader(readerOf(luks2From(fx, (j) => { j.config.keyslots_size = '12345'; })))).toThrow(
      /invalid LUKS2 keyslots_size/
    );
    expect(() => parseLuksHeader(readerOf(luks2From(fx, (j) => { j.config.json_size = '1'; })))).toThrow(
      /json_size does not match/
    );
    expect(() => parseLuksHeader(readerOf(luks2From(fx, (j) => { j.segments['0'].type = 'wipe'; })))).toThrow(
      /unsupported segment type/
    );
    const expectOpenError = (mutate: (json: Record<string, any>) => void, pattern: RegExp) => {
      expect(() => open(luks2From(fx, mutate))).toThrow(pattern);
    };
    expectOpenError((j) => { j.segments['0'].type = 'linear'; }, /only plain dm-crypt segments/);
    expectOpenError((j) => { j.segments['0'].encryption = 'serpent-xts-plain64'; }, /unsupported cipher "serpent"/);
    expectOpenError((j) => { j.segments['0'].flags = ['in-reencryption']; }, /unsupported segment flag/);
    expectOpenError((j) => {
      j.segments['0'].integrity = { type: 'hmac(sha256)', journal_encryption: 'none', journal_integrity: 'none' };
    }, /dm-integrity\/AEAD is unsupported/);
    expectOpenError((j) => { j.keyslots['0'].type = 'reencrypt'; }, /not supported/);
    expectOpenError((j) => { j.keyslots['0'].area.offset = '4096'; }, /outside the keyslot area/);
    expectOpenError((j) => { j.keyslots['0'].area.type = 'checksum'; }, /area type .* not supported/);
    expectOpenError((j) => { j.keyslots['0'].area.size = '4096'; }, /area is smaller than its key material/);
    expectOpenError((j) => { j.config.requirements = { mandatory: ['online-reencrypt'] }; }, /requires unsupported features/);
    expectOpenError((j) => { j.digests['0'].segments = ['0', '1']; }, /exactly one crypt segment/);
    expectOpenError((j) => { j.digests['0'].type = 'blake2'; }, /unsupported digest type/);
    // Wrong digest bytes mean the passphrase cannot be verified.
    expectOpenError(
      (j) => { j.digests['0'].digest = Buffer.alloc(32, 0xaa).toString('base64'); },
      /passphrase does not match/i
    );
    // Keyslot area overlapping the data area is rejected during parsing.
    expect(() =>
      parseLuksHeader(
        readerOf(
          luks2From(fx, (j) => {
            j.segments['0'].offset = String(fx.keyslotsStart + 4096);
          })
        )
      )
    ).toThrow(/keyslot area overlaps the data area/);

    // A truncated partition cannot hold the header.
    expect(() => parseLuksHeader(readerOf(fx.data.subarray(0, 1024)))).toThrow(/LUKS2 header/);
  });

  it('browses and extracts an ext4 filesystem inside a LUKS2 partition of an image', () => {
    const plain = buildExt4VolumeData();
    const fx = buildLuks2Volume(plain);
    const imagePath = path.join(dir, 'luks2.opbs');
    writeImageFromBytes(imagePath, fx.data, 4096, COMPRESSION_NONE);

    expect(mbrTypeForFs('LUKS1')).toBe(0x83);
    expect(mbrTypeForFs('LUKS2')).toBe(0x83);

    const locked = detectPartitionFilesystem(imagePath, 0);
    expect(locked).toMatchObject({ fsType: 'LUKS2', browsable: false, luks: 2 });
    expect(locked.reason).toMatch(/LUKS2-encrypted.*passphrase/i);

    const wrong = detectPartitionFilesystem(imagePath, 0, undefined, 'wrong passphrase');
    expect(wrong).toMatchObject({ fsType: 'LUKS2', browsable: false, luks: 2 });
    expect(wrong.reason).toMatch(/could not be unlocked.*passphrase does not match/i);

    const unlocked = detectPartitionFilesystem(imagePath, 0, undefined, fx.passphrase);
    expect(unlocked).toEqual({ fsType: 'ext4', browsable: true, luks: 2 });
    expect(detectPartitionFilesystem(imagePath, 0)).toMatchObject({ fsType: 'LUKS2', browsable: false, luks: 2 });

    expect(() => openAnyBrowse(imagePath, 0)).toThrow(/LUKS2-encrypted/);
    expect(() => openAnyBrowse(imagePath, 0, undefined, 'wrong')).toThrow(/passphrase does not match/i);
    expect(() => openBrowseFromReader(imagePath, 0, readerOf(fx.data))).toThrow(/LUKS2-encrypted/);

    const session = openAnyBrowse(imagePath, 0, undefined, fx.passphrase) as ExtBrowseSession;
    expect(session.filesystem).toBe('ext');
    expect(listDirectory(session).map((n) => n.name)).toContain('hello.txt');
    expect(readPath(session, 'hello.txt').equals(EXF4_HELLO)).toBe(true);

    const out = path.join(dir, 'extracted');
    expect(extractPath(session, 'docs', out, [])).toBe(1);
    expect(fs.readFileSync(path.join(out, 'docs', 'notes.txt')).equals(EXF4_NOTES)).toBe(true);
  });

  it('composes LUKS on LVM: an encrypted logical volume inside a PV', () => {
    const plain = buildExt4VolumeData();
    const luks = buildLuks2Volume(plain);
    const pv = buildLvmPvData({ rootExtents: 512 });
    luks.data.copy(pv, LVM_DATA_OFFSET + 2 * LVM_EXTENT_SIZE);

    const imagePath = path.join(dir, 'luks-on-lvm.opbs');
    writeImageFromBytes(imagePath, pv, 4096, COMPRESSION_NONE);

    const locked = listLvmBrowsePartitions(imagePath, 0);
    expect(locked.map((p) => p.label)).toEqual(['opbsvg/root', 'opbsvg/multi', 'opbsvg/thinlv', 'opbsvg/otherpv']);
    const rootPart = locked[0];
    expect(rootPart).toMatchObject({
      partitionIndex: lvmLvPartitionIndex(0, 0),
      fsType: 'LUKS2',
      browsable: false,
      luks: 2
    });
    expect(rootPart.reason).toMatch(/LUKS2-encrypted/);

    const wrong = listLvmBrowsePartitions(imagePath, 0, undefined, 'wrong');
    expect(wrong[0]).toMatchObject({ fsType: 'LUKS2', browsable: false, luks: 2 });
    expect(wrong[0].reason).toMatch(/could not be unlocked/);

    const unlocked = listLvmBrowsePartitions(imagePath, 0, undefined, luks.passphrase);
    expect(unlocked[0]).toMatchObject({ fsType: 'ext4', browsable: true, luks: 2 });
    expect(unlocked[3].reason).toMatch(/another physical volume/);

    expect(detectPartitionFilesystem(imagePath, rootPart.partitionIndex)).toMatchObject({
      fsType: 'LUKS2',
      browsable: false,
      luks: 2
    });
    expect(detectPartitionFilesystem(imagePath, rootPart.partitionIndex, undefined, luks.passphrase)).toMatchObject({
      fsType: 'ext4',
      browsable: true,
      luks: 2
    });

    expect(() => openAnyBrowse(imagePath, rootPart.partitionIndex)).toThrow(/LUKS2-encrypted/);
    const session = openAnyBrowse(imagePath, rootPart.partitionIndex, undefined, luks.passphrase) as ExtBrowseSession;
    expect(session.filesystem).toBe('ext');
    expect(readPath(session, 'hello.txt').equals(EXF4_HELLO)).toBe(true);
  });

  it('composes LVM on LUKS: a LUKS-encrypted partition containing an LVM physical volume', () => {
    const pvData = buildLvmPvData();
    const luks = buildLuks2Volume(pvData);

    const imagePath = path.join(dir, 'lvm-on-luks.opbs');
    writeImageFromBytes(imagePath, luks.data, 4096, COMPRESSION_NONE);

    expect(detectPartitionFilesystem(imagePath, 0)).toMatchObject({ fsType: 'LUKS2', browsable: false, luks: 2 });
    expect(detectPartitionFilesystem(imagePath, 0, undefined, 'wrong')).toMatchObject({
      fsType: 'LUKS2',
      browsable: false,
      luks: 2
    });
    expect(detectPartitionFilesystem(imagePath, 0, undefined, luks.passphrase)).toMatchObject({
      fsType: 'LVM2 PV',
      browsable: false,
      luks: 2
    });

    expect(() => listLvmBrowsePartitions(imagePath, 0)).toThrow(/LUKS2-encrypted/);
    const lvs = listLvmBrowsePartitions(imagePath, 0, undefined, luks.passphrase);
    expect(lvs.map((p) => p.label)).toEqual(['opbsvg/root', 'opbsvg/multi', 'opbsvg/thinlv', 'opbsvg/otherpv']);
    expect(lvs[0]).toMatchObject({ fsType: 'ext4', browsable: true });
    expect(lvs[1].browsable).toBe(false);
    expect(lvs[2].reason).toMatch(/thin/);

    const rootPart = lvs[0];
    expect(detectPartitionFilesystem(imagePath, rootPart.partitionIndex, undefined, luks.passphrase)).toMatchObject({
      fsType: 'ext4',
      browsable: true
    });
    // Without the LUKS passphrase the synthetic LV cannot resolve its physical volume.
    const noPass = detectPartitionFilesystem(imagePath, rootPart.partitionIndex);
    expect(noPass).toMatchObject({ fsType: 'LVM LV', browsable: false });
    expect(noPass.reason).toMatch(/LUKS2-encrypted/);

    expect(() => openAnyBrowse(imagePath, rootPart.partitionIndex)).toThrow(/LUKS2-encrypted/);
    const session = openAnyBrowse(imagePath, rootPart.partitionIndex, undefined, luks.passphrase) as ExtBrowseSession;
    expect(session.filesystem).toBe('ext');
    expect(readPath(session, 'hello.txt').equals(EXF4_HELLO)).toBe(true);
  });
});
