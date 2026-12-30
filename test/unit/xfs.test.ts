import { describe, it, expect } from 'vitest';
import {
  collectXfsFreeExtents,
  forEachXfsFileChunk,
  isXfsVolume,
  parseXfsSuperblock,
  readXfsAgf,
  readXfsDirectory,
  readXfsFileData,
  readXfsInode,
  xfsCrc32c
} from '../../src/main/imaging/fs/xfs';
import {
  XFS_BIG_SIZE,
  XFS_BTREE_SIZE,
  XFS_CAFE,
  XFS_HELLO,
  XFS_MTIME_NSEC,
  XFS_MTIME_SEC,
  XFS_NOTES,
  XFS_SPARSE_SIZE,
  buildXfsFixture,
  expectedXfsBig,
  expectedXfsBtree,
  expectedXfsSparse
} from '../helpers/xfs-fixture';
import { extReader } from '../helpers/ext-fixture';

const readerOf = (data: Buffer) => extReader(data);
const expectedT100ns = (XFS_MTIME_SEC + 11644473600) * 1e7 + Math.floor(XFS_MTIME_NSEC / 100);

function readAllChunks(
  ...args: Parameters<typeof forEachXfsFileChunk>
): Buffer {
  const parts: Buffer[] = [];
  forEachXfsFileChunk(...args, (chunk) => parts.push(chunk));
  return Buffer.concat(parts);
}

describe('XFS read-only parser', () => {
  it('computes standard CRC-32C', () => {
    expect(xfsCrc32c(Buffer.from('123456789'))).toBe(0xe3069283);
    expect(xfsCrc32c(Buffer.alloc(0))).toBe(0);
  });

  it('parses v5 and v4 superblocks and free-space trees', () => {
    const v5 = buildXfsFixture();
    const reader = readerOf(v5.data);
    expect(isXfsVolume(reader)).toBe(true);
    const sb = parseXfsSuperblock(reader);
    expect(sb).toMatchObject({
      version: 5,
      hasCrc: true,
      blocksize: 4096,
      sectsize: 512,
      inodesize: 512,
      inopblock: 8,
      blocklog: 12,
      inopblog: 3,
      agblocks: 64,
      agcount: 2,
      agblklog: 6,
      dirblklog: 0,
      dirBlockSize: 4096,
      dblocks: 128,
      rootino: v5.rootIno,
      label: 'OPBS XFS',
      hasFtype: true,
      hasBigtime: false,
      hasNrext64: false
    });
    expect(sb.uuid.equals(v5.uuid)).toBe(true);

    const agf1 = readXfsAgf(reader, sb, 1).agf;
    expect(agf1).toMatchObject({ seqno: 1, length: 64, bnoRoot: 1, cntRoot: 2, bnoLevel: 1, cntLevel: 1, freeblks: 60, longest: 60 });
    const free = collectXfsFreeExtents(reader, sb);
    expect(free).toEqual([
      { start: 6, count: 4 },
      { start: 14, count: 1 },
      { start: 33, count: 31 },
      { start: 4, count: 60 }
    ]);

    const v4fx = buildXfsFixture({ crc: false });
    const sb4 = parseXfsSuperblock(readerOf(v4fx.data));
    expect(sb4).toMatchObject({ version: 4, hasCrc: false, hasFtype: false, dblocks: 128 });
    expect(collectXfsFreeExtents(readerOf(v4fx.data), sb4)).toHaveLength(4);
  });

  it('rejects corrupt or unsupported superblocks', () => {
    const fx = buildXfsFixture();
    const badCrc = Buffer.from(fx.data);
    badCrc[300] ^= 0x01;
    expect(() => parseXfsSuperblock(readerOf(badCrc))).toThrow(/superblock checksum mismatch/);

    const badMagic = Buffer.from(fx.data);
    badMagic.writeUInt32BE(0x12345678, 0);
    expect(isXfsVolume(readerOf(badMagic))).toBe(false);
    expect(() => parseXfsSuperblock(readerOf(badMagic))).toThrow(/bad superblock magic/);

    const needsRepair = buildXfsFixture({ incompatExtra: 1 << 4 });
    expect(() => parseXfsSuperblock(readerOf(needsRepair.data))).toThrow(/needing repair/);

    const metadir = buildXfsFixture({ incompatExtra: 1 << 8 });
    expect(() => parseXfsSuperblock(readerOf(metadir.data))).toThrow(/unsupported XFS incompatible features/);

    // Clearing DIRV2 on a v4 superblock is refused.
    const v1dir = Buffer.from(buildXfsFixture({ crc: false }).data);
    const versionnum = v1dir.readUInt16BE(100);
    v1dir.writeUInt16BE(versionnum & ~0x2000, 100);
    expect(() => parseXfsSuperblock(readerOf(v1dir))).toThrow(/v1 directories/);

    // Realtime block count is unsupported.
    const realtime = Buffer.from(buildXfsFixture({ crc: false }).data);
    realtime.writeBigUInt64BE(1n, 16);
    expect(() => parseXfsSuperblock(readerOf(realtime))).toThrow(/realtime/);
  });

  it('reads shortform, block, leaf and node v2 directories', () => {
    const fx = buildXfsFixture();
    const reader = readerOf(fx.data);
    const sb = parseXfsSuperblock(reader);
    const root = readXfsInode(reader, sb, sb.rootino);
    expect(root).toMatchObject({ kind: 'dir', format: 1, literal: true });
    expect(root.mtimeT100ns).toBe(expectedT100ns);
    expect(root.mtimeUnixSeconds).toBe(XFS_MTIME_SEC);
    const names = readXfsDirectory(reader, sb, root).map((e) => e.name).sort();
    expect(names).toEqual([
      'big.bin',
      'btree.bin',
      'café.txt',
      'docs',
      'hello.txt',
      'leafdir',
      'nodedir',
      'sparse.bin',
      'symlink'
    ]);
    const entries = readXfsDirectory(reader, sb, root);
    expect(entries.find((e) => e.name === 'hello.txt')).toMatchObject({ ino: fx.inodes['hello.txt'], ftype: 1 });
    expect(entries.find((e) => e.name === 'docs')).toMatchObject({ ino: fx.inodes.docs, ftype: 2 });

    const docs = readXfsInode(reader, sb, fx.inodes.docs);
    expect(docs).toMatchObject({ kind: 'dir', format: 2, literal: false });
    expect(readXfsDirectory(reader, sb, docs)).toEqual([{ name: 'notes.txt', ino: fx.inodes['notes.txt'], ftype: 1 }]);

    const leafdir = readXfsInode(reader, sb, fx.inodes.leafdir);
    expect(readXfsDirectory(reader, sb, leafdir).map((e) => e.name).sort()).toEqual(['a.txt', 'b.txt']);

    const nodedir = readXfsInode(reader, sb, fx.inodes.nodedir);
    expect(readXfsDirectory(reader, sb, nodedir)).toEqual([{ name: 'n.txt', ino: fx.inodes['nodedir/n.txt'], ftype: 1 }]);

    // v4 directories have no filetype byte.
    const fx4 = buildXfsFixture({ crc: false });
    const reader4 = readerOf(fx4.data);
    const sb4 = parseXfsSuperblock(reader4);
    const entries4 = readXfsDirectory(reader4, sb4, readXfsInode(reader4, sb4, sb4.rootino));
    expect(entries4.find((e) => e.name === 'hello.txt')).toEqual({ name: 'hello.txt', ino: fx4.inodes['hello.txt'] });
    expect(readXfsDirectory(reader4, sb4, readXfsInode(reader4, sb4, fx4.inodes.docs))).toEqual([
      { name: 'notes.txt', ino: fx4.inodes['notes.txt'] }
    ]);
    expect(
      readXfsDirectory(reader4, sb4, readXfsInode(reader4, sb4, fx4.inodes.leafdir))
        .map((e) => e.name)
        .sort()
    ).toEqual(['a.txt', 'b.txt']);
    expect(readXfsDirectory(reader4, sb4, readXfsInode(reader4, sb4, fx4.inodes.nodedir))).toEqual([
      { name: 'n.txt', ino: fx4.inodes['nodedir/n.txt'] }
    ]);
  });

  it('reads regular files: inline extents, holes, unwritten extents and BMBT trees', () => {
    const fx = buildXfsFixture();
    const reader = readerOf(fx.data);
    const sb = parseXfsSuperblock(reader);

    const read = (name: string): Buffer => {
      const inode = readXfsInode(reader, sb, fx.inodes[name]);
      return readXfsFileData(reader, sb, inode);
    };
    expect(read('hello.txt').equals(XFS_HELLO)).toBe(true);
    expect(read('notes.txt').equals(XFS_NOTES)).toBe(true);
    expect(read('café.txt').equals(XFS_CAFE)).toBe(true);

    const bigInode = readXfsInode(reader, sb, fx.inodes['big.bin']);
    expect(bigInode).toMatchObject({ kind: 'file', format: 2, size: XFS_BIG_SIZE });
    expect(bigInode.extents).toEqual([
      { logicalBlock: 0, physicalBlock: 12, blockCount: 2, unwritten: false },
      { logicalBlock: 3, physicalBlock: 15, blockCount: 1, unwritten: false },
      { logicalBlock: 4, physicalBlock: 16, blockCount: 1, unwritten: true }
    ]);
    const big = read('big.bin');
    expect(big.length).toBe(XFS_BIG_SIZE);
    expect(big.equals(expectedXfsBig())).toBe(true);
    expect(readAllChunks(reader, sb, bigInode).equals(expectedXfsBig())).toBe(true);

    const sparse = read('sparse.bin');
    expect(sparse.length).toBe(XFS_SPARSE_SIZE);
    expect(sparse.equals(expectedXfsSparse())).toBe(true);

    const btreeInode = readXfsInode(reader, sb, fx.inodes['btree.bin']);
    expect(btreeInode).toMatchObject({ kind: 'file', format: 3, size: XFS_BTREE_SIZE });
    expect(btreeInode.extents).toEqual([{ logicalBlock: 0, physicalBlock: 20, blockCount: 2, unwritten: false }]);
    const btreeData = readXfsFileData(reader, sb, btreeInode);
    expect(btreeData.length).toBe(XFS_BTREE_SIZE);
    expect(btreeData.equals(expectedXfsBtree())).toBe(true);

    const link = readXfsInode(reader, sb, fx.inodes.symlink);
    expect(link).toMatchObject({ kind: 'symlink', format: 1, size: 9 });
    expect(() => readXfsFileData(reader, sb, link)).toThrow(/not a regular file/);
  });

  it('honours di_forkoff when an inode also has an attribute fork', () => {
    const fx = buildXfsFixture({ withAttrFork: true });
    const reader = readerOf(fx.data);
    const sb = parseXfsSuperblock(reader);
    const hello = readXfsInode(reader, sb, fx.inodes['hello.txt']);
    expect(hello.dataFork).toHaveLength(16);
    expect(hello.extents).toEqual([{ logicalBlock: 0, physicalBlock: 10, blockCount: 1, unwritten: false }]);
    expect(readXfsFileData(reader, sb, hello).equals(XFS_HELLO)).toBe(true);
    // Directories without an attribute fork are unaffected.
    const root = readXfsInode(reader, sb, sb.rootino);
    expect(readXfsDirectory(reader, sb, root).some((e) => e.name === 'docs')).toBe(true);
  });

  it('handles bigtime timestamps, large extent counts and NREXT64 inodes', () => {
    const fx = buildXfsFixture({ bigtime: true, nrext64: true });
    const reader = readerOf(fx.data);
    const sb = parseXfsSuperblock(reader);
    expect(sb).toMatchObject({ hasBigtime: true, hasNrext64: true });
    const root = readXfsInode(reader, sb, sb.rootino);
    expect(root.mtimeUnixSeconds).toBe(XFS_MTIME_SEC);
    expect(root.mtimeT100ns).toBe(expectedT100ns);

    const big = readXfsInode(reader, sb, fx.inodes['big.bin']);
    expect(big.extents).toHaveLength(3);
    expect(readXfsFileData(reader, sb, big).equals(expectedXfsBig())).toBe(true);
    expect(readXfsDirectory(reader, sb, root).map((e) => e.name)).toContain('big.bin');
  });

  it('rejects corrupt metadata', () => {
    const fx = buildXfsFixture();
    const reader = readerOf(fx.data);
    const sb = parseXfsSuperblock(reader);

    // Corrupt inode CRC.
    const badInode = Buffer.from(fx.data);
    badInode[4 * 4096 + 200] ^= 0x01;
    expect(() => readXfsInode(readerOf(badInode), sb, fx.rootIno)).toThrow(/inode .* checksum mismatch/);

    // Unused inode slot (block 5, slot 6) has bad magic.
    expect(() => readXfsInode(reader, sb, 5 * 8 + 6)).toThrow(/bad magic/);

    // Corrupt directory entry tag in the block-format docs directory.
    const badDir = Buffer.from(fx.data);
    const docsBlock = 23 * 4096;
    const firstEntryTag = docsBlock + 64 + 16 - 2; // "." entry tag for v5 (header 64, record 16)
    badDir.writeUInt16BE(0x1234, firstEntryTag);
    const docsInode = readXfsInode(readerOf(badDir), sb, fx.inodes.docs);
    expect(() => readXfsDirectory(readerOf(badDir), sb, docsInode)).toThrow(/tag mismatch/);

    // Corrupt free-space btree checksum.
    const badBno = Buffer.from(fx.data);
    badBno[1 * 4096 + 60] ^= 0x01;
    expect(() => collectXfsFreeExtents(readerOf(badBno), sb)).toThrow(/free-space btree block checksum mismatch/);
  });
});
