import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  detectPartitionFilesystem,
  extractPath,
  listDirectory,
  listLvmBrowsePartitions,
  lvmLvPartitionIndex,
  mbrTypeForFs,
  openAnyBrowse,
  readPath,
  resolvePath,
  type XfsBrowseSession
} from '../../src/main/imaging/fs/file-browse';
import { readUsedBlockIndexes } from '../../src/main/imaging/fs/used-blocks';
import {
  XFS_BIG_SIZE,
  XFS_BTREE_SIZE,
  XFS_CAFE,
  XFS_HELLO,
  XFS_NOTES,
  XFS_SPARSE_SIZE,
  buildXfsFixture,
  expectedXfsBig,
  expectedXfsBtree,
  expectedXfsSparse
} from '../helpers/xfs-fixture';
import { buildLuks2Volume } from '../helpers/luks-fixture';
import { LVM_DATA_OFFSET, LVM_EXTENT_SIZE, buildLvmPvData } from '../helpers/lvm-fixture';
import { extReader } from '../helpers/ext-fixture';
import { writeImageFromBytes } from '../helpers/opbs-image';
import { COMPRESSION_NONE } from '../../src/main/imaging/image-format';

describe('XFS browsing, extraction and used-block map', () => {
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-xfs-'));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('detects and browses an XFS filesystem in an image', () => {
    const fx = buildXfsFixture();
    const imagePath = path.join(dir, 'xfs.opbs');
    writeImageFromBytes(imagePath, fx.data, 4096, COMPRESSION_NONE);

    expect(mbrTypeForFs('XFS')).toBe(0x83);
    expect(mbrTypeForFs('ext4')).toBe(0x83);
    expect(detectPartitionFilesystem(imagePath, 0)).toEqual({ fsType: 'XFS', browsable: true });

    const session = openAnyBrowse(imagePath, 0) as XfsBrowseSession;
    expect(session.filesystem).toBe('xfs');
    expect(session.superblock.version).toBe(5);
    expect(listDirectory(session).map((n) => n.name)).toEqual([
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
    expect(listDirectory(session, 'docs').map((n) => n.name)).toEqual(['notes.txt']);
    expect(listDirectory(session, 'leafdir').map((n) => n.name)).toEqual(['a.txt', 'b.txt']);
    expect(listDirectory(session, 'nodedir').map((n) => n.name)).toEqual(['n.txt']);

    const hello = resolvePath(session, 'hello.txt');
    expect(hello).toMatchObject({
      name: 'hello.txt',
      isDirectory: false,
      size: XFS_HELLO.length,
      id: fx.inodes['hello.txt'],
      parentId: fx.inodes.root
    });
    expect(resolvePath(session, 'docs')).toMatchObject({ isDirectory: true, id: fx.inodes.docs });
    expect(resolvePath(session, 'docs/notes.txt')).toMatchObject({ name: 'notes.txt', size: XFS_NOTES.length });
    expect(resolvePath(session, 'leafdir/a.txt')).toMatchObject({ name: 'a.txt', size: 6 });
    expect(resolvePath(session, 'nodedir/n.txt')).toMatchObject({ name: 'n.txt', size: 7 });
    expect(resolvePath(session, 'missing')).toBeNull();
    expect(resolvePath(session, 'hello.txt/child')).toBeNull();
    expect(() => listDirectory(session, 'hello.txt')).toThrow(/Directory not found/);

    expect(readPath(session, 'hello.txt').equals(XFS_HELLO)).toBe(true);
    expect(readPath(session, 'docs/notes.txt').equals(XFS_NOTES)).toBe(true);
    expect(readPath(session, 'leafdir/a.txt').toString('utf8')).toBe('alpha\n');
    expect(readPath(session, 'leafdir/b.txt').toString('utf8')).toBe('beta\n');
    expect(readPath(session, 'nodedir/n.txt').toString('utf8')).toBe('nested\n');
    expect(readPath(session, 'café.txt').equals(XFS_CAFE)).toBe(true);
    expect(readPath(session, 'big.bin').equals(expectedXfsBig())).toBe(true);
    expect(readPath(session, 'sparse.bin').equals(expectedXfsSparse())).toBe(true);
    expect(readPath(session, 'btree.bin').equals(expectedXfsBtree())).toBe(true);
    expect(() => readPath(session, 'docs')).toThrow(/Is a directory/);
    expect(() => readPath(session, 'symlink')).toThrow(/Not a regular file/);
    expect(() => readPath(session, 'missing')).toThrow(/File not found/);
  });

  it('extracts files and folders, skipping symlinks with a problem entry', () => {
    const fx = buildXfsFixture();
    const imagePath = path.join(dir, 'xfs-extract.opbs');
    writeImageFromBytes(imagePath, fx.data, 4096, COMPRESSION_NONE);
    const session = openAnyBrowse(imagePath, 0) as XfsBrowseSession;

    const single = path.join(dir, 'hello.txt');
    expect(extractPath(session, 'hello.txt', single)).toBe(1);
    expect(fs.readFileSync(single).equals(XFS_HELLO)).toBe(true);

    const docsOut = path.join(dir, 'docs-out');
    expect(extractPath(session, 'docs', docsOut)).toBe(1);
    expect(fs.readFileSync(path.join(docsOut, 'docs', 'notes.txt')).equals(XFS_NOTES)).toBe(true);

    const allOut = path.join(dir, 'all-out');
    const problems: Array<{ path: string; kind: string; reason: string }> = [];
    const count = extractPath(session, '', allOut, problems as never);
    expect(count).toBe(9);
    expect(fs.readFileSync(path.join(allOut, 'big.bin')).equals(expectedXfsBig())).toBe(true);
    expect(fs.readFileSync(path.join(allOut, 'sparse.bin')).equals(expectedXfsSparse())).toBe(true);
    expect(fs.readFileSync(path.join(allOut, 'btree.bin')).equals(expectedXfsBtree())).toBe(true);
    expect(fs.readFileSync(path.join(allOut, 'leafdir', 'a.txt'), 'utf8')).toBe('alpha\n');
    expect(fs.readFileSync(path.join(allOut, 'nodedir', 'n.txt'), 'utf8')).toBe('nested\n');
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatchObject({ path: '/symlink', kind: 'skipped' });
    expect(problems[0].reason).toMatch(/Symbolic links are not extracted/);

    expect(() => extractPath(session, 'symlink', path.join(dir, 'link-out'))).toThrow(/Symbolic links are not extracted/);
    expect(() => extractPath(session, 'missing', path.join(dir, 'missing-out'))).toThrow(/Path not found/);
  });

  it('browses a v4 XFS filesystem', () => {
    const fx = buildXfsFixture({ crc: false });
    const imagePath = path.join(dir, 'xfs4.opbs');
    writeImageFromBytes(imagePath, fx.data, 4096, COMPRESSION_NONE);
    expect(detectPartitionFilesystem(imagePath, 0)).toEqual({ fsType: 'XFS', browsable: true });
    const session = openAnyBrowse(imagePath, 0) as XfsBrowseSession;
    expect(session.superblock.version).toBe(4);
    expect(readPath(session, 'hello.txt').equals(XFS_HELLO)).toBe(true);
    expect(readPath(session, 'docs/notes.txt').equals(XFS_NOTES)).toBe(true);
    expect(listDirectory(session, 'leafdir').map((n) => n.name)).toEqual(['a.txt', 'b.txt']);
    expect(listDirectory(session, 'nodedir').map((n) => n.name)).toEqual(['n.txt']);
  });

  it('composes XFS inside LUKS2 and inside an LVM logical volume', () => {
    const fx = buildXfsFixture();
    const luks = buildLuks2Volume(fx.data);
    const luksImage = path.join(dir, 'luks-xfs.opbs');
    writeImageFromBytes(luksImage, luks.data, 4096, COMPRESSION_NONE);
    expect(detectPartitionFilesystem(luksImage, 0)).toMatchObject({ fsType: 'LUKS2', browsable: false, luks: 2 });
    expect(detectPartitionFilesystem(luksImage, 0, undefined, luks.passphrase)).toEqual({
      fsType: 'XFS',
      browsable: true,
      luks: 2
    });
    const luksSession = openAnyBrowse(luksImage, 0, undefined, luks.passphrase) as XfsBrowseSession;
    expect(luksSession.filesystem).toBe('xfs');
    expect(readPath(luksSession, 'hello.txt').equals(XFS_HELLO)).toBe(true);

    const pv = buildLvmPvData();
    fx.data.copy(pv, LVM_DATA_OFFSET + 2 * LVM_EXTENT_SIZE);
    const lvmImage = path.join(dir, 'lvm-xfs.opbs');
    writeImageFromBytes(lvmImage, pv, 4096, COMPRESSION_NONE);
    const lvs = listLvmBrowsePartitions(lvmImage, 0);
    expect(lvs[0]).toMatchObject({ partitionIndex: lvmLvPartitionIndex(0, 0), fsType: 'XFS', browsable: true });
    const lvmSession = openAnyBrowse(lvmImage, lvs[0].partitionIndex) as XfsBrowseSession;
    expect(lvmSession.filesystem).toBe('xfs');
    expect(readPath(lvmSession, 'docs/notes.txt').equals(XFS_NOTES)).toBe(true);
  });

  it('maps XFS used blocks from the per-AG free-space btrees', () => {
    const fx = buildXfsFixture();
    const reader = extReader(fx.data);
    const used = readUsedBlockIndexes(reader, fx.data.length, 4096);
    expect(used).not.toBeNull();
    expect([...used!].sort((a, b) => a - b)).toEqual(fx.usedFsBlocks);

    // Smaller image blocks: each used filesystem block marks four 1 KiB blocks.
    const usedSmall = readUsedBlockIndexes(reader, fx.data.length, 1024);
    expect(usedSmall).not.toBeNull();
    expect(usedSmall!.size).toBe(fx.usedFsBlocks.length * 4);
    expect(usedSmall!.has(fx.usedFsBlocks[0] * 4)).toBe(true);
    expect(usedSmall!.has(fx.usedFsBlocks[0] * 4 + 3)).toBe(true);
    // The free extent at AG0 blocks 6..9 is skipped.
    expect(usedSmall!.has(6 * 4)).toBe(false);
    expect(usedSmall!.has(9 * 4 + 3)).toBe(false);

    // Partition bytes beyond the filesystem are not marked used.
    const padded = Buffer.concat([fx.data, Buffer.alloc(256 * 1024, 0xee)]);
    const usedPadded = readUsedBlockIndexes(extReader(padded), padded.length, 4096);
    expect([...usedPadded!].sort((a, b) => a - b)).toEqual(fx.usedFsBlocks);

    // Corrupt free-space metadata makes the map unavailable (caller captures all).
    const bad = Buffer.from(fx.data);
    bad[64 * 4096 + 4096 + 60] ^= 0x01;
    expect(readUsedBlockIndexes(extReader(bad), bad.length, 4096)).toBeNull();
  });
});
