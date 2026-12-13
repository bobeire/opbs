import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { readImageInfo, COMPRESSION_NONE, newImageCipher } from '../../src/main/imaging/image-format';
import { ChainPartitionReader, partitionReaderForChain } from '../../src/main/imaging/image-browse';
import { openBrowse, listDirectory, readPath, resolvePath, extractPath, detectPartitionFilesystem, sanitizeOemId } from '../../src/main/imaging/fs/file-browse';
import { buildNtfsVolume, CLUSTER, FOREIGN_OWNER_SID } from '../helpers/ntfs-fixture';
import { writeImageFromBytes } from '../helpers/opbs-image';
import { spawnSync } from 'child_process';
import { windowsPowerShellEnv } from '../../src/main/utils/powershell-env';

/** Read a file's security descriptor as SDDL (Windows only). */
function readSddl(file: string): string {
  const ps = path.join(
    process.env.SystemRoot ?? 'C:\\Windows',
    'System32',
    'WindowsPowerShell',
    'v1.0',
    'powershell.exe'
  );
  const quoted = `'${file.replace(/'/g, "''")}'`;
  const r = spawnSync(ps, ['-NoProfile', '-Command', `(Get-Acl -LiteralPath ${quoted}).Sddl`], {
    encoding: 'utf8',
    windowsHide: true,
    // A PowerShell 7 parent publishes Core-only module roots that a 5.1 child
    // cannot load; Get-Acl then fails and prints nothing (the same failure the
    // production helper guards against).
    env: windowsPowerShellEnv()
  });
  return String(r.stdout ?? '').trim();
}

describe('image browse', () => {
  let dir: string;
  let imagePath: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-browse-'));
    imagePath = path.join(dir, 'ntfs.opbs');
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('maps partition byte ranges to decompressed blocks via ChainPartitionReader', () => {
    const raw = Buffer.alloc(CLUSTER * 4);
    for (let i = 0; i < raw.length; i++) raw[i] = (i * 13) & 0xff;
    writeImageFromBytes(imagePath, raw, CLUSTER);

    const { reader, partition } = partitionReaderForChain([imagePath], 0);
    expect(partition.size).toBe(raw.length);

    // Whole range
    expect(Buffer.compare(reader.read(0, raw.length), raw)).toBe(0);

    // A range crossing a block boundary
    const sub = raw.subarray(CLUSTER - 10, CLUSTER + 10);
    expect(Buffer.compare(reader.read(CLUSTER - 10, 20), sub)).toBe(0);

    // A single byte in the middle
    expect(reader.read(CLUSTER * 2 + 5, 1)[0]).toBe(raw[CLUSTER * 2 + 5]);
  });

  it('throws on an out-of-bounds read', () => {
    writeImageFromBytes(imagePath, Buffer.alloc(CLUSTER), CLUSTER);
    const { reader } = partitionReaderForChain([imagePath], 0);
    expect(() => reader.read(CLUSTER, 10)).toThrow(/out of bounds/i);
  });

  it('reads an encrypted chain with per-member salts via the passphrase', () => {
    // Every backup mints its own salt, so full and delta carry different
    // keys; one key cannot decrypt the chain.
    const passphrase = 'correct horse battery staple';
    const cipherRoot = newImageCipher(passphrase);
    const cipherDelta = newImageCipher(passphrase);
    const rawRoot = Buffer.alloc(CLUSTER, 0x41);
    const rawDelta = Buffer.alloc(CLUSTER, 0x42);
    writeImageFromBytes(imagePath, rawRoot, CLUSTER, COMPRESSION_NONE, { cipher: cipherRoot });
    const deltaPath = path.join(dir, 'delta.opbs');
    writeImageFromBytes(deltaPath, rawDelta, CLUSTER, COMPRESSION_NONE, { cipher: cipherDelta });

    const { reader } = partitionReaderForChain([imagePath, deltaPath], 0, passphrase);
    // Newest member wins for the overlapping block.
    expect(reader.read(0, 1)[0]).toBe(0x42);
    expect(reader.read(CLUSTER - 1, 1)[0]).toBe(0x42);
  });

  it('explains a missing used-space block when browsing', () => {
    // A used-blocks backup omits free-space blocks; reading one must not
    // look like a generic corruption error.
    writeImageFromBytes(imagePath, Buffer.alloc(CLUSTER), CLUSTER);
    const { reader, partition } = partitionReaderForChain([imagePath], 0);
    expect(partition.blockCount).toBe(1);
    // Simulate an incomplete index by reading through a partition that
    // claims more blocks than the image stores.
    const incomplete = { ...partition, size: CLUSTER * 2, blockCount: 2 };
    const info = readImageInfo(imagePath);
    const chain = new ChainPartitionReader([{ imagePath, info }], incomplete);
    expect(() => chain.read(CLUSTER, 10)).toThrow(/No block 1.*skipped free space|No block 1 for partition/i);
    expect(reader.read(0, 4)).toHaveLength(4);
  });

  it('does not misdetect a real NTFS boot sector as FAT32', () => {
    // Real NTFS boot sectors set a non-zero physical drive number at 0x24
    // (typically 0x80) and a 0x55/0xAA signature — bytes detectFatType()
    // treats as FAT32's sectorsPerFat32. Checking FAT before the NTFS OEM id
    // sent every real volume down the FAT32 parser, which returned an empty
    // listing instead of throwing.
    const volume = buildNtfsVolume();
    const raw = Buffer.from(volume.read(0, volume.size));
    raw.writeUInt8(0x55, 510);
    raw.writeUInt8(0xaa, 511);
    raw.writeUInt8(0x80, 0x24);
    writeImageFromBytes(imagePath, raw, CLUSTER, COMPRESSION_NONE);

    const session = openBrowse(imagePath, 0);
    expect((session as { filesystem: string }).filesystem).toBe('ntfs');
    const root = listDirectory(session);
    expect(root.map((n) => n.name)).toContain('hello.txt');
  });

  it('browses and extracts NTFS files from the image', () => {
    const volume = buildNtfsVolume();
    writeImageFromBytes(imagePath, volume.read(0, volume.size), CLUSTER, COMPRESSION_NONE);

    const session = openBrowse(imagePath, 0);
    const root = listDirectory(session);
    const names = root.map((n) => n.name);
    expect(names).toContain('hello.txt');
    expect(names).toContain('docs');

    // Resident file content
    expect(readPath(session, 'hello.txt').toString()).toBe('Hello, OPBS world!');

    // Non-resident file inside a subdirectory
    const big = readPath(session, 'docs/big.bin');
    expect(big.length).toBe(2 * CLUSTER);
    expect(big[0]).toBe((32 * 31) & 0xff);

    // Path resolution is case-insensitive
    const rec = resolvePath(session, 'DOCS/BIG.BIN');
    expect(rec?.name).toBe('big.bin');
    expect(rec?.id).toBeDefined();
    expect(typeof rec?.id).toBe('number');
  });

  it('extracts a folder recursively, and the partition root, without re-entering itself', () => {
    const volume = buildNtfsVolume();
    writeImageFromBytes(imagePath, volume.read(0, volume.size), CLUSTER, COMPRESSION_NONE);

    const session = openBrowse(imagePath, 0);
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-extract-'));
    try {
      expect(extractPath(session, 'docs', out)).toBe(1);
      const big = fs.readFileSync(path.join(out, 'docs', 'big.bin'));
      expect(big.length).toBe(2 * CLUSTER);
      expect(big[0]).toBe((32 * 31) & 0xff);

      // The root record lists itself as a child; extracting the root must
      // land the volume contents in out/ rather than recurse forever.
      const rootOut = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-extract-root-'));
      try {
        expect(extractPath(session, '', rootOut)).toBe(4);
        expect(fs.readFileSync(path.join(rootOut, 'hello.txt'), 'utf8')).toBe('Hello, OPBS world!');
        expect(fs.existsSync(path.join(rootOut, 'docs', 'big.bin'))).toBe(true);
      } finally {
        fs.rmSync(rootOut, { recursive: true, force: true });
      }
    } finally {
      fs.rmSync(out, { recursive: true, force: true });
    }
  });

  it.skipIf(process.platform !== 'win32')(
    'extracts as new files: no ACL or owner carry-over from the image',
    () => {
      // hello.txt in the fixture carries a security descriptor whose owner is
      // a SID that exists on no installation. Extraction must not copy it:
      // the extracted file is a NEW file that inherits the destination
      // folder's ACLs and is owned by the current user (README: "What
      // extraction carries, and what it does not").
      const volume = buildNtfsVolume({ alienOwner: true });
      writeImageFromBytes(imagePath, volume.read(0, volume.size), CLUSTER, COMPRESSION_NONE);

      const session = openBrowse(imagePath, 0);
      const out = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-acl-'));
      try {
        const extracted = path.join(out, 'hello.txt');
        expect(extractPath(session, 'hello.txt', extracted)).toBe(1);
        // Control: a plain file created in the same folder by the same
        // process. A fresh file carries exactly the destination's ACLs, so
        // any descriptor copied from the image shows up as a difference.
        const control = path.join(out, 'control.txt');
        fs.writeFileSync(control, 'control');

        const extractedSddl = readSddl(extracted);
        const controlSddl = readSddl(control);
        // Guard the comparison itself: a failed SDDL read would make two
        // empty strings look equal.
        expect(controlSddl).toMatch(/^O:.+D:/);
        expect(extractedSddl).not.toContain(FOREIGN_OWNER_SID);
        expect(extractedSddl).toBe(controlSddl);
      } finally {
        fs.rmSync(out, { recursive: true, force: true });
      }
    }
  );

  it('falls back to the directory tree when index entries miss the MFT cache', () => {
    const volume = buildNtfsVolume();
    writeImageFromBytes(imagePath, volume.read(0, volume.size), CLUSTER, COMPRESSION_NONE);

    const session = openBrowse(imagePath, 0);
    expect(session.filesystem).toBe('ntfs');
    if (session.filesystem !== 'ntfs') return;

    // Simulate a truncated readFileRecords() pass: keep only the root.
    for (const key of [...session.records.keys()]) {
      if (key !== session.rootId) session.records.delete(key);
    }
    session.children.clear();

    // The $I30 index still lists entries, but none resolve against the
    // gutted cache — listNtfs must fall back to the tree (empty here) with
    // a warning rather than pretend the folder has no children silently.
    // Re-populate children from a fresh parse to prove the fallback works.
    const fresh = openBrowse(imagePath, 0);
    if (fresh.filesystem !== 'ntfs') return;
    session.children = fresh.children;

    const root = listDirectory(session, '');
    expect(root.map((n) => n.name)).toContain('hello.txt');
  });
});

/**
 * Not every partition has a filesystem. A Microsoft Reserved partition (16 MB,
 * no boot sector) has bytes at the OEM-id offset that are not an identifier at
 * all, and rendering them produced "(??????PcFP)" in the restore wizard on a
 * real machine (field report 2026-11-03). A partition with no filesystem must
 * say so, not print whatever is lying there.
 */
describe('filesystem detection on a partition that has no filesystem', () => {
  let dir: string;
  let imagePath: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-browse-none-'));
    imagePath = path.join(dir, 'raw.opbs');
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('reports None instead of the raw bytes', () => {
    const raw = Buffer.alloc(CLUSTER * 4);
    // Bytes where an OEM id would live, copied from a real MSR capture.
    raw.write('??????PcFP', 3, 'latin1');
    writeImageFromBytes(imagePath, raw, CLUSTER);

    const result = detectPartitionFilesystem(imagePath, 0);
    expect(result.fsType).toBe('None');
    expect(result.browsable).toBe(false);
    // The whole point: nothing unreadable reaches the UI.
    expect(result.fsType).not.toMatch(/[^\x20-\x7e]/);
  });

  it('still recognises a real filesystem', () => {
    const raw = Buffer.alloc(CLUSTER * 4);
    raw.write('NTFS    ', 3, 'ascii');
    writeImageFromBytes(imagePath, raw, CLUSTER);
    expect(detectPartitionFilesystem(imagePath, 0).fsType).toBe('NTFS');
  });

  it('names a BitLocker volume instead of showing its raw header', () => {
    const raw = Buffer.alloc(CLUSTER * 4);
    raw.write('-FVE-FS-', 3, 'ascii');
    writeImageFromBytes(imagePath, raw, CLUSTER);

    const result = detectPartitionFilesystem(imagePath, 0);
    expect(result.fsType).toBe('BitLocker');
    expect(result.browsable).toBe(false);
    expect(result.reason).toMatch(/BitLocker-encrypted/);
  });
});

describe('sanitizeOemId', () => {
  it('keeps plausible identifiers', () => {
    expect(sanitizeOemId('NTFS    ')).toBe('NTFS');
    expect(sanitizeOemId('MSDOS5.0')).toBe('MSDOS5.0');
    expect(sanitizeOemId('FAT32   ')).toBe('FAT32');
    expect(sanitizeOemId('EXFAT   ')).toBe('EXFAT');
  });

  it('rejects bytes that are not an identifier', () => {
    expect(sanitizeOemId('??????PcF')).toBeNull();
    expect(sanitizeOemId('')).toBeNull();
    expect(sanitizeOemId('   ')).toBeNull();
    expect(sanitizeOemId('\u0000\u0000\u0000')).toBeNull();
    expect(sanitizeOemId('way too long to be an oem id')).toBeNull();
    expect(sanitizeOemId('bad\u0001chars')).toBeNull();
  });
});
