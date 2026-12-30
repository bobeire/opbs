import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  detectPartitionFilesystem,
  extractPath,
  listDirectory,
  mbrTypeForFs,
  openAnyBrowse,
  openBrowseFromReader,
  readPath,
  resolvePath,
  type BrowseSession,
  type ExtBrowseSession
} from '../../src/main/imaging/fs/file-browse';
import {
  EXF2_BLOCK,
  EXF2_BIG_BLOCKS,
  EXF2_BIG_SIZE,
  EXF4_BLOCK,
  EXF4_CAFE,
  EXF4_HELLO,
  EXF4_MTIME,
  EXF4_MTIME_NS,
  EXF4_MULTI_SIZE,
  EXF4_NOTES,
  EXF4_SPARSE_SIZE,
  buildExt2VolumeData,
  buildExt4VolumeData,
  extPattern,
  extReader
} from '../helpers/ext-fixture';
import {
  EXT_SUPERBLOCK_OFFSET,
  forEachExtFileChunk,
  isExtVolume,
  parseExtDirEntries,
  parseExtSuperblock,
  readExtDirectoryEntries,
  readExtFileData,
  readExtInode
} from '../../src/main/imaging/fs/ext';
import { writeImageFromBytes } from '../helpers/opbs-image';
import { COMPRESSION_NONE } from '../../src/main/imaging/image-format';

function expectedMulti(): Buffer {
  return Buffer.concat([extPattern(0, EXF4_BLOCK), extPattern(1, EXF4_BLOCK), extPattern(2, 123)]);
}

function expectedSparse(): Buffer {
  const out = Buffer.alloc(EXF4_SPARSE_SIZE);
  extPattern(100, EXF4_BLOCK).copy(out, 0);
  extPattern(102, EXF4_BLOCK).copy(out, 2 * EXF4_BLOCK);
  return out;
}

describe('ext2/ext3/ext4 read support', () => {
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-ext-'));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('parses ext4 and ext2 superblocks', () => {
    const ext4 = buildExt4VolumeData();
    expect(isExtVolume(extReader(ext4))).toBe(true);
    const l4 = parseExtSuperblock(extReader(ext4));
    expect(l4.version).toBe('ext4');
    expect(l4.blockSize).toBe(4096);
    expect(l4.inodeSize).toBe(256);
    expect(l4.blocksCount).toBe(256);
    expect(l4.inodesCount).toBe(64);
    expect(l4.is64Bit).toBe(true);
    expect(l4.descSize).toBe(64);
    expect(l4.gdtOffset).toBe(EXF4_BLOCK);

    const ext2 = buildExt2VolumeData();
    const l2 = parseExtSuperblock(extReader(ext2));
    expect(l2.version).toBe('ext2');
    expect(l2.blockSize).toBe(1024);
    expect(l2.inodeSize).toBe(128);
    expect(l2.blocksCount).toBe(512);
    expect(l2.firstDataBlock).toBe(1);
    expect(l2.is64Bit).toBe(false);
    expect(l2.descSize).toBe(32);
    expect(l2.gdtOffset).toBe(2 * EXF2_BLOCK);
  });

  it('reports non-ext data as not ext and rejects corrupt/unsupported superblocks', () => {
    expect(isExtVolume(extReader(Buffer.alloc(4096)))).toBe(false);
    expect(mbrTypeForFs('ext4')).toBe(0x83);
    expect(mbrTypeForFs('ext3')).toBe(0x83);
    expect(mbrTypeForFs('ext2')).toBe(0x83);
    expect(mbrTypeForFs('NTFS')).toBe(0x07);

    const badMagic = buildExt4VolumeData();
    badMagic.writeUInt16LE(0x1234, EXT_SUPERBLOCK_OFFSET + 0x38);
    expect(() => parseExtSuperblock(extReader(badMagic))).toThrow(/bad superblock magic/i);

    const metaBg = buildExt4VolumeData();
    metaBg.writeUInt32LE(0x10, EXT_SUPERBLOCK_OFFSET + 0x60); // META_BG
    expect(() => parseExtSuperblock(extReader(metaBg))).toThrow(/incompatible features/i);

    const bigalloc = buildExt4VolumeData();
    bigalloc.writeUInt32LE(0x200, EXT_SUPERBLOCK_OFFSET + 0x64);
    expect(() => parseExtSuperblock(extReader(bigalloc))).toThrow(/bigalloc/i);

    const hugeBlock = buildExt4VolumeData();
    hugeBlock.writeUInt32LE(7, EXT_SUPERBLOCK_OFFSET + 0x18);
    expect(() => parseExtSuperblock(extReader(hugeBlock))).toThrow(/block size/i);
  });

  it('detects ext4 partitions in an image and opens a browse session', () => {
    const imagePath = path.join(dir, 'ext4.opbs');
    writeImageFromBytes(imagePath, buildExt4VolumeData(), EXF4_BLOCK, COMPRESSION_NONE);
    expect(detectPartitionFilesystem(imagePath, 0)).toEqual({ fsType: 'ext4', browsable: true });

    const session = openAnyBrowse(imagePath, 0) as ExtBrowseSession;
    expect(session.filesystem).toBe('ext');
    expect(session.layout.version).toBe('ext4');
    const names = listDirectory(session).map((n) => n.name);
    expect(names).toEqual([
      'café.txt',
      'docs',
      'encrypted.bin',
      'hello.txt',
      'inline.txt',
      'link',
      'multi.bin',
      'sparse.bin'
    ]);
  });

  it('lists directories and resolves paths (case-sensitive)', () => {
    const session = openBrowseFromReader(undefined as unknown as string, 0, extReader(buildExt4VolumeData()));
    // openBrowseFromReader needs only a reader for a non-image path in this test.
    expect(session.filesystem).toBe('ext');
    const hello = listDirectory(session).find((n) => n.name === 'hello.txt');
    expect(hello).toMatchObject({ isDirectory: false, size: EXF4_HELLO.length, id: 3, parentId: 2 });
    expect(hello?.modified).toBe((EXF4_MTIME + 11644473600) * 1e7 + Math.floor(EXF4_MTIME_NS / 100));

    const docs = resolvePath(session, 'docs');
    expect(docs).toMatchObject({ name: 'docs', isDirectory: true, id: 4, parentId: 2 });
    expect(listDirectory(session, 'docs').map((n) => n.name)).toEqual(['notes.txt']);
    const notes = listDirectory(session, 'docs')[0];
    expect(notes).toMatchObject({ size: EXF4_NOTES.length, id: 5, parentId: 4 });

    expect(resolvePath(session, 'docs/notes.txt')).toMatchObject({ name: 'notes.txt', id: 5 });
    expect(resolvePath(session, 'docs\\notes.txt')).toMatchObject({ id: 5 });
    expect(resolvePath(session, 'Hello.txt')).toBeNull();
    expect(() => listDirectory(session, 'missing')).toThrow(/Directory not found/);
    expect(() => listDirectory(session, 'hello.txt')).toThrow(/Directory not found/);
  });

  it('reads regular files through extent maps, holes, unwritten extents and partial blocks', () => {
    const session = openBrowseFromReader(undefined as unknown as string, 0, extReader(buildExt4VolumeData()));
    expect(readPath(session, 'hello.txt').equals(EXF4_HELLO)).toBe(true);
    expect(readPath(session, 'café.txt').equals(EXF4_CAFE)).toBe(true);
    expect(readPath(session, 'docs/notes.txt').equals(EXF4_NOTES)).toBe(true);

    const multi = readPath(session, 'multi.bin');
    expect(multi.length).toBe(EXF4_MULTI_SIZE);
    expect(multi.equals(expectedMulti())).toBe(true);

    const sparse = readPath(session, 'sparse.bin');
    expect(sparse.length).toBe(EXF4_SPARSE_SIZE);
    expect(sparse.equals(expectedSparse())).toBe(true);
    expect(sparse.subarray(EXF4_BLOCK, 2 * EXF4_BLOCK).every((b) => b === 0)).toBe(true);
    expect(sparse.subarray(3 * EXF4_BLOCK).every((b) => b === 0)).toBe(true);

    // Streaming in small chunks must produce the same bytes.
    const inode = readExtInode(extReader(buildExt4VolumeData()), parseExtSuperblock(extReader(buildExt4VolumeData())), 6);
    const chunks: Buffer[] = [];
    forEachExtFileChunk(
      extReader(buildExt4VolumeData()),
      parseExtSuperblock(extReader(buildExt4VolumeData())),
      inode,
      (chunk) => chunks.push(Buffer.from(chunk)),
      1000
    );
    expect(Buffer.concat(chunks).equals(expectedMulti())).toBe(true);

    expect(() => readPath(session, 'docs')).toThrow(/Is a directory/);
    expect(() => readPath(session, 'link')).toThrow(/Not a regular file/);
    expect(() => readPath(session, 'missing.txt')).toThrow(/File not found/);
  });

  it('extracts files and folders, skipping symlinks, encrypted and inline_data files', () => {
    const session = openAnyBrowseFromReaderExt(buildExt4VolumeData());
    const out = path.join(dir, 'out');
    const problems: Array<{ path: string; kind: string; reason: string }> = [];
    const count = extractPath(session, '', out, problems);
    expect(count).toBe(5); // hello, café, notes, multi, sparse
    expect(fs.readFileSync(path.join(out, 'hello.txt')).equals(EXF4_HELLO)).toBe(true);
    expect(fs.readFileSync(path.join(out, 'café.txt')).equals(EXF4_CAFE)).toBe(true);
    expect(fs.readFileSync(path.join(out, 'docs', 'notes.txt')).equals(EXF4_NOTES)).toBe(true);
    expect(fs.readFileSync(path.join(out, 'multi.bin')).equals(expectedMulti())).toBe(true);
    expect(fs.readFileSync(path.join(out, 'sparse.bin')).equals(expectedSparse())).toBe(true);
    expect(fs.existsSync(path.join(out, 'encrypted.bin'))).toBe(false);
    expect(fs.existsSync(path.join(out, 'link'))).toBe(false);
    expect(fs.existsSync(path.join(out, 'inline.txt'))).toBe(false);
    const skipped = problems.filter((p) => p.kind === 'skipped').map((p) => path.basename(p.path)).sort();
    expect(skipped).toEqual(['encrypted.bin', 'inline.txt', 'link']);
    expect(problems.find((p) => p.path.endsWith('link'))?.reason).toMatch(/Symbolic links are not extracted/);
    expect(problems.find((p) => p.path.endsWith('encrypted.bin'))?.reason).toMatch(/fscrypt/);
    expect(problems.find((p) => p.path.endsWith('inline.txt'))?.reason).toMatch(/inline_data/);

    // Extracted files keep the ext mtime.
    const stat = fs.statSync(path.join(out, 'hello.txt'));
    expect(Math.round(stat.mtimeMs / 1000)).toBe(EXF4_MTIME);

    // Whole single-file extraction and symlink refusal.
    const single = path.join(dir, 'single.txt');
    expect(extractPath(session, 'docs/notes.txt', single)).toBe(1);
    expect(fs.readFileSync(single).equals(EXF4_NOTES)).toBe(true);
    expect(() => extractPath(session, 'link', path.join(dir, 'link-out'))).toThrow(/Symbolic links/);
    expect(() => extractPath(session, 'encrypted.bin', path.join(dir, 'enc-out'))).toThrow(/fscrypt/);
  });

  it('reads ext2 direct and single-indirect block maps', () => {
    const session = openBrowseFromReader(undefined as unknown as string, 0, extReader(buildExt2VolumeData()));
    expect(session.filesystem).toBe('ext');
    expect(listDirectory(session).map((n) => n.name)).toEqual(['a.txt', 'big.bin', 'docs']);
    expect(readPath(session, 'a.txt').toString('utf8')).toBe('ext2 direct file\n');
    expect(readPath(session, 'docs/inner.txt').toString('utf8')).toBe('indirect-nested\n');

    const big = readPath(session, 'big.bin');
    const expected = Buffer.concat(Array.from({ length: EXF2_BIG_BLOCKS }, (_, i) => extPattern(i, EXF2_BLOCK)));
    expect(big.length).toBe(EXF2_BIG_SIZE);
    expect(big.equals(expected)).toBe(true);

    const out = path.join(dir, 'ext2-out');
    const count = extractPath(session, 'big.bin', out);
    expect(count).toBe(1);
    expect(fs.readFileSync(out).equals(expected)).toBe(true);
  });

  it('parses directory records and rejects corrupt records', () => {
    const b = Buffer.alloc(64);
    // . (12 bytes) then .. (12 bytes) then file (rest of block)
    const make = (off: number, ino: number, recLen: number, name: string, type: number): void => {
      b.writeUInt32LE(ino, off);
      b.writeUInt16LE(recLen, off + 4);
      b.writeUInt8(name.length, off + 6);
      b.writeUInt8(type, off + 7);
      b.write(name, off + 8, 'utf8');
    };
    make(0, 2, 12, '.', 2);
    make(12, 2, 12, '..', 2);
    make(24, 7, 40, 'note.txt', 1);
    expect(parseExtDirEntries(b)).toEqual([{ inode: 7, name: 'note.txt', fileType: 1 }]);

    const bad = Buffer.from(b);
    bad.writeUInt16LE(0, 24 + 4);
    expect(() => parseExtDirEntries(bad)).toThrow(/corrupt directory entry/);
    const trailing = Buffer.alloc(8);
    trailing.writeUInt32LE(2, 0);
    trailing.writeUInt16LE(4, 4);
    expect(() => parseExtDirEntries(trailing)).toThrow(/corrupt directory entry/);
  });

  it('reports an unparsable ext volume as unbrowsable with the reason', () => {
    const volume = buildExt4VolumeData();
    // Corrupt the block size exponent so the superblock parses as magic-only ext.
    volume.writeUInt32LE(9, EXT_SUPERBLOCK_OFFSET + 0x18);
    const imagePath = path.join(dir, 'ext-broken.opbs');
    writeImageFromBytes(imagePath, volume, EXF4_BLOCK, COMPRESSION_NONE);
    const detected = detectPartitionFilesystem(imagePath, 0);
    expect(detected.fsType).toBe('ext');
    expect(detected.browsable).toBe(false);
    expect(detected.reason).toMatch(/block size/i);
  });

  it('reads directory entries and file data through the low-level API', () => {
    const data = buildExt4VolumeData();
    const reader = extReader(data);
    const layout = parseExtSuperblock(reader);
    const root = readExtInode(reader, layout, 2);
    const entries = readExtDirectoryEntries(reader, layout, root);
    expect(entries.map((e) => e.name)).toContain('hello.txt');
    const helloInode = readExtInode(reader, layout, 3);
    expect(readExtFileData(reader, layout, helloInode).equals(EXF4_HELLO)).toBe(true);
  });
});

/** Open a browse session over raw fixture bytes (no image file needed). */
function openAnyBrowseFromReaderExt(volume: Buffer): BrowseSession {
  return openBrowseFromReader(undefined as unknown as string, 0, extReader(volume));
}
