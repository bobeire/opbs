import { describe, it, expect } from 'vitest';
import {
  BtrfsUnsupportedError,
  forEachBtrfsFileChunk,
  parseBtrfsVolume,
  readBtrfsDirectory,
  readBtrfsFileData,
  readBtrfsInode
} from '../../src/main/imaging/fs/btrfs';
import {
  BFX_COMPRESSED,
  BFX_HELLO_BUFFER,
  BFX_INLINE,
  BFX_META_LOGICAL,
  BFX_MTIME,
  BFX_MTIME_NSEC,
  BFX_NOTES,
  BFX_NODESIZE,
  BFX_SYMLINK_TARGET,
  buildBtrfsFixture,
  btrfsFixtureReader,
  expectedBtrfsSparse
} from '../helpers/btrfs-fixture';

function names(volume: ReturnType<typeof parseBtrfsVolume>, ino: number): string[] {
  return readBtrfsDirectory(volume, readBtrfsInode(volume, ino))
    .map((e) => e.name)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

function streamed(volume: ReturnType<typeof parseBtrfsVolume>, ino: number, chunkSize: number): Buffer {
  const chunks: Buffer[] = [];
  forEachBtrfsFileChunk(volume, readBtrfsInode(volume, ino), (chunk) => chunks.push(Buffer.from(chunk)), chunkSize);
  return Buffer.concat(chunks);
}

describe('Btrfs read-only parser', () => {
  it('parses the superblock, chunks, root tree and FS tree', () => {
    const fx = buildBtrfsFixture();
    const volume = parseBtrfsVolume(btrfsFixtureReader(fx.data));
    expect(volume.rootId).toBe(5);
    expect(volume.rootInode).toBe(256);
    expect(volume.superblock).toMatchObject({
      sectorsize: BFX_NODESIZE,
      nodesize: BFX_NODESIZE,
      numDevices: 1,
      devid: 1,
      label: 'OPBS BTRFS',
      incompatFlags: (1 << 0) | (1 << 2)
    });
    expect(volume.chunks).toHaveLength(3);
    const metadata = volume.chunks.find((c) => c.logicalStart === BFX_META_LOGICAL)!;
    expect(metadata).toMatchObject({ numStripes: 2, type: 4 | 32 });
    expect(metadata.stripes.map((s) => s.offset)).toEqual([4 * 1024 * 1024, 6 * 1024 * 1024]);

    expect(names(volume, 256)).toEqual([
      'compressed.bin',
      'docs',
      'hello.txt',
      'inline.txt',
      'link',
      'sparse.bin'
    ]);
    expect(names(volume, 261)).toEqual(['notes.txt']);
    const root = readBtrfsInode(volume, 256);
    expect(root.kind).toBe('dir');
    expect(root.mtimeUnixSeconds).toBe(BFX_MTIME);
    expect(root.mtimeT100ns).toBe((BFX_MTIME + 11644473600) * 1e7 + Math.floor(BFX_MTIME_NSEC / 100));
  });

  it('reads regular, inline, sparse, zlib-compressed and nested inline files', () => {
    const volume = parseBtrfsVolume(btrfsFixtureReader(buildBtrfsFixture().data));
    expect(readBtrfsFileData(volume, readBtrfsInode(volume, 257)).equals(BFX_HELLO_BUFFER)).toBe(true);
    expect(readBtrfsFileData(volume, readBtrfsInode(volume, 258)).equals(BFX_INLINE)).toBe(true);
    expect(readBtrfsFileData(volume, readBtrfsInode(volume, 259)).equals(expectedBtrfsSparse())).toBe(true);
    expect(readBtrfsFileData(volume, readBtrfsInode(volume, 260)).equals(BFX_COMPRESSED)).toBe(true);
    expect(readBtrfsFileData(volume, readBtrfsInode(volume, 262)).equals(BFX_NOTES)).toBe(true);

    const link = readBtrfsInode(volume, 263);
    expect(link.kind).toBe('symlink');
    expect(link.size).toBe(BFX_SYMLINK_TARGET.length);

    // Streaming with a tiny chunk size crosses file/data-extent boundaries
    // identically to the whole-file reader.
    expect(streamed(volume, 257, 777).equals(BFX_HELLO_BUFFER)).toBe(true);
    expect(streamed(volume, 259, 1000).equals(expectedBtrfsSparse())).toBe(true);
    const tiny: Buffer[] = [];
    forEachBtrfsFileChunk(volume, readBtrfsInode(volume, 260), (chunk) => tiny.push(Buffer.from(chunk)), 53);
    expect(Buffer.concat(tiny).equals(BFX_COMPRESSED)).toBe(true);
    expect(tiny.length).toBeGreaterThan(1);
  });

  it('selects the default subvolume from the root tree', () => {
    const fx = buildBtrfsFixture({ defaultSubvol: true });
    const volume = parseBtrfsVolume(btrfsFixtureReader(fx.data));
    expect(volume.rootId).toBe(257);
    expect(volume.superblock.incompatFlags & (1 << 1)).not.toBe(0);
    expect(names(volume, 256)).toContain('hello.txt');
    expect(readBtrfsFileData(volume, readBtrfsInode(volume, 257)).equals(BFX_HELLO_BUFFER)).toBe(true);
  });

  it('walks a two-level FS tree across two leaves', () => {
    const fx = buildBtrfsFixture({ twoLevelFsTree: true });
    const volume = parseBtrfsVolume(btrfsFixtureReader(fx.data));
    expect(fx.fsTreeLevel).toBe(1);
    expect(volume.fsRoot.level).toBe(1);
    expect(names(volume, 256)).toEqual([
      'compressed.bin',
      'docs',
      'hello.txt',
      'inline.txt',
      'link',
      'sparse.bin'
    ]);
    expect(readBtrfsFileData(volume, readBtrfsInode(volume, 257)).equals(BFX_HELLO_BUFFER)).toBe(true);
    expect(readBtrfsFileData(volume, readBtrfsInode(volume, 259)).equals(expectedBtrfsSparse())).toBe(true);
    expect(readBtrfsFileData(volume, readBtrfsInode(volume, 262)).equals(BFX_NOTES)).toBe(true);
  });

  it('uses metadata_uuid for tree block fsid checks when enabled', () => {
    const fx = buildBtrfsFixture({ distinctMetadataUuid: true });
    const volume = parseBtrfsVolume(btrfsFixtureReader(fx.data));
    expect(volume.superblock.metadataUuid.equals(fx.metadataUuid)).toBe(true);
    expect(volume.superblock.metadataUuid.equals(volume.superblock.fsid)).toBe(false);
    expect(readBtrfsFileData(volume, readBtrfsInode(volume, 258)).equals(BFX_INLINE)).toBe(true);
  });

  it('refuses multi-device, zoned, encrypted, logged, unknown-feature and corrupt volumes', () => {
    const check = (data: Buffer, pattern: RegExp): void => {
      expect(() => parseBtrfsVolume(btrfsFixtureReader(data))).toThrow(pattern);
    };
    check(buildBtrfsFixture({ numDevices: 2 }).data, /multi-device Btrfs/);
    check(buildBtrfsFixture({ logRoot: 65536 }).data, /log tree is not empty/);
    check(buildBtrfsFixture({ incompatExtra: 1 << 12 }).data, /zoned/);
    check(buildBtrfsFixture({ incompatExtra: 1 << 15 }).data, /encrypted/);
    check(buildBtrfsFixture({ incompatExtra: 1 << 30 }).data, /unsupported incompat/);
    check(buildBtrfsFixture({ corruptTreeChecksum: true }).data, /checksum mismatch/);

    const badSuper = Buffer.from(buildBtrfsFixture().data);
    badSuper[65536 + 0x12b] ^= 0x01;
    check(badSuper, /superblock checksum mismatch/);

    try {
      parseBtrfsVolume(btrfsFixtureReader(buildBtrfsFixture({ numDevices: 2 }).data));
    } catch (error) {
      expect(error).toBeInstanceOf(BtrfsUnsupportedError);
    }
  });
});
