import { describe, it, expect } from 'vitest';
import { planExtShrink, ExtShrinkUnsupportedError } from '../../src/main/imaging/fs/ext-shrink';
import {
  parseExtSuperblock,
  readExtDirectoryEntries,
  readExtFileData,
  readExtInode
} from '../../src/main/imaging/fs/ext';
import {
  createExtResizeContext,
  extGroupStart,
  readExtGroupDescriptor,
  readExtSuperblockU64,
  verifyExtBlockBitmapChecksum,
  verifyExtDescriptorChecksum,
  verifyExtInodeBitmapChecksum,
  type ExtResizeContext
} from '../../src/main/imaging/fs/ext-resize';
import {
  applyExtRegions,
  buildExtResizeFixture,
  ERF_HELLO,
  ERF_RESIZE_INO,
  ERF_ROOT_INO,
  extResizeReader
} from '../helpers/ext-resize-fixture';

function readHello(data: Buffer): Buffer {
  const reader = extResizeReader(data);
  const layout = parseExtSuperblock(reader);
  const root = readExtInode(reader, layout, ERF_ROOT_INO);
  const entries = readExtDirectoryEntries(reader, layout, root);
  expect(entries.some((e) => e.name === 'hello.txt')).toBe(true);
  const hello = readExtInode(reader, layout, 3);
  return readExtFileData(reader, layout, hello);
}

function inodeBlocks(raw: Buffer, inodeNumber: number, inodeSize: number): number {
  const off = (inodeNumber - 1) * inodeSize;
  return raw.readUInt32LE(off + 0x1c);
}

function verifyBitmaps(ctx: ExtResizeContext, data: Buffer): void {
  const reader = extResizeReader(data);
  for (let g = 0; g < ctx.layout.groupCount; g++) {
    const desc = readExtGroupDescriptor(ctx, reader, g);
    expect(verifyExtDescriptorChecksum(ctx, desc.raw, g)).toBe(true);
    const blockBitmap = data.subarray(desc.blockBitmap * ctx.blockSize, (desc.blockBitmap + 1) * ctx.blockSize);
    const inodeBitmap = data.subarray(desc.inodeBitmap * ctx.blockSize, (desc.inodeBitmap + 1) * ctx.blockSize);
    expect(verifyExtBlockBitmapChecksum(ctx, desc.raw, blockBitmap)).toBe(true);
    expect(verifyExtInodeBitmapChecksum(ctx, desc.raw, inodeBitmap)).toBe(true);
  }
}

describe('ext4 offline shrink planner', () => {
  it('trims free blocks inside the last existing group and updates both superblocks', () => {
    const fx = buildExtResizeFixture({ groupCount: 2, lastGroupBlocks: 100 });
    const reader = extResizeReader(fx.data);
    const newBlocks = fx.firstDataBlock + fx.blocksPerGroup + 71; // 200 blocks
    const plan = planExtShrink(reader, newBlocks * 2);
    expect(plan).toMatchObject({
      filesystem: 'ext',
      oldBlocks: 229,
      newBlocks,
      oldTotalClusters: 229,
      newTotalClusters: newBlocks,
      relocatedBytes: 0,
      moves: []
    });
    // Primary superblock is the final region.
    expect(plan.regions[plan.regions.length - 1].relativeOffset).toBe(1024);
    expect(plan.regions[plan.regions.length - 1].data.readUInt32LE(0x04)).toBe(newBlocks);

    const shrunk = applyExtRegions(fx.data, plan.regions, newBlocks * fx.blockSize);
    const shrunkReader = extResizeReader(shrunk);
    const ctx = createExtResizeContext(shrunkReader);
    expect(ctx.layout.blocksCount).toBe(newBlocks);
    expect(ctx.layout.groupCount).toBe(2);
    // Group 1 retains 71 blocks, 14 of them metadata.
    const desc1 = readExtGroupDescriptor(ctx, shrunkReader, 1);
    expect(desc1.freeBlocks).toBe(57);
    verifyBitmaps(ctx, shrunk);
    // Group 0 is untouched: 128 - 14 metadata - 3 data blocks.
    expect(readExtGroupDescriptor(ctx, shrunkReader, 0).freeBlocks).toBe(111);
    expect(readExtSuperblockU64(ctx.superblock, 0x0c, 0x158)).toBe(168);

    // Backup superblock in group 1 reports the new size and its group number.
    const backupOffset = extGroupStart(ctx, 1) * fx.blockSize;
    expect(shrunk.readUInt32LE(backupOffset + 0x04)).toBe(newBlocks);
    expect(shrunk.readUInt16LE(backupOffset + 0x5a)).toBe(1);
    expect(shrunk.readUInt16LE(backupOffset + 0x38)).toBe(0xef53);
    expect(readHello(shrunk).equals(ERF_HELLO)).toBe(true);
  });

  it('removes trailing empty groups and trims the descriptor table and resize inode', () => {
    const fx = buildExtResizeFixture({ groupCount: 4 });
    const reader = extResizeReader(fx.data);
    const newBlocks = fx.firstDataBlock + 2 * fx.blocksPerGroup; // keep groups 0 and 1
    const plan = planExtShrink(reader, newBlocks * 2);
    expect(plan.oldBlocks).toBe(513);
    expect(plan.newBlocks).toBe(newBlocks);

    const shrunk = applyExtRegions(fx.data, plan.regions, newBlocks * fx.blockSize);
    const shrunkReader = extResizeReader(shrunk);
    const ctx = createExtResizeContext(shrunkReader);
    expect(ctx.layout.blocksCount).toBe(newBlocks);
    expect(ctx.layout.groupCount).toBe(2);
    expect(ctx.superblock.readUInt32LE(0x00)).toBe(64);
    expect(ctx.superblock.readUInt32LE(0x10)).toBe(61);
    expect(readExtSuperblockU64(ctx.superblock, 0x0c, 0x158)).toBe(225); // 111 + 114
    verifyBitmaps(ctx, shrunk);

    // Removed descriptor slots in the primary GDT are zeroed; the retained
    // backup GDT in group 1 matches the primary table.
    const gdtOffset = (fx.firstDataBlock + 1) * fx.blockSize;
    expect(shrunk.subarray(gdtOffset + 2 * fx.descSize, gdtOffset + 4 * fx.descSize).every((b) => b === 0)).toBe(true);
    const g1Start = extGroupStart(ctx, 1);
    expect(
      shrunk.subarray((g1Start + 1) * fx.blockSize, (g1Start + 2) * fx.blockSize)
        .equals(shrunk.subarray(gdtOffset, gdtOffset + fx.blockSize))
    ).toBe(true);
    expect(shrunk.readUInt32LE(g1Start * fx.blockSize + 0x04)).toBe(newBlocks);
    expect(shrunk.readUInt16LE(g1Start * fx.blockSize + 0x5a)).toBe(1);

    // Primary reserved GDT pointer arrays dropped group 3's entry.
    for (let reserve = 0; reserve < fx.reservedGdtBlocks; reserve++) {
      const primaryReserved = fx.firstDataBlock + 1 + fx.gdtBlocks + reserve;
      const pointers = shrunk.subarray(primaryReserved * fx.blockSize, (primaryReserved + 1) * fx.blockSize);
      expect(pointers.readUInt32LE(0)).toBe(primaryReserved + 1 * fx.blocksPerGroup);
      expect(pointers.readUInt32LE(4)).toBe(0);
    }

    // Resize inode lost two reserved backup blocks per removed backup group.
    const g0Table = fx.groups[0].inodeTable;
    expect(inodeBlocks(shrunk.subarray(g0Table * fx.blockSize), ERF_RESIZE_INO, 256))
      .toBe((fx.resizeInodeBlocks - 2) * 2);
    expect(readHello(shrunk).equals(ERF_HELLO)).toBe(true);
  });

  it('can shrink all the way down to a trimmed group 0', () => {
    const fx = buildExtResizeFixture({ groupCount: 2 });
    const newBlocks = 100; // group 0 keeps 99 valid blocks; group 1 is removed
    const plan = planExtShrink(extResizeReader(fx.data), newBlocks * 2);
    const shrunk = applyExtRegions(fx.data, plan.regions, newBlocks * fx.blockSize);
    const shrunkReader = extResizeReader(shrunk);
    const ctx = createExtResizeContext(shrunkReader);
    expect(ctx.layout.blocksCount).toBe(newBlocks);
    expect(ctx.layout.groupCount).toBe(1);
    // 99 valid blocks - 14 metadata - 3 data blocks (root dir, hello, dind).
    expect(readExtSuperblockU64(ctx.superblock, 0x0c, 0x158)).toBe(82);
    expect(ctx.superblock.readUInt32LE(0x00)).toBe(32);
    expect(ctx.superblock.readUInt32LE(0x10)).toBe(29);
    const desc0 = readExtGroupDescriptor(ctx, shrunkReader, 0);
    expect(desc0.freeBlocks).toBe(82);
    verifyBitmaps(ctx, shrunk);
    expect(inodeBlocks(shrunk.subarray(fx.groups[0].inodeTable * fx.blockSize), ERF_RESIZE_INO, 256))
      .toBe((fx.resizeInodeBlocks - 2) * 2);
    // Primary reserved GDT pointer arrays are empty (no backup groups remain).
    const primaryReserved = fx.firstDataBlock + 1 + fx.gdtBlocks;
    for (let r = 0; r < fx.reservedGdtBlocks; r++) {
      expect(shrunk.readUInt32LE((primaryReserved + r) * fx.blockSize)).toBe(0);
    }
    expect(readHello(shrunk).equals(ERF_HELLO)).toBe(true);
  });

  it('works without metadata_csum', () => {
    const fx = buildExtResizeFixture({ groupCount: 2, lastGroupBlocks: 100, metadataCsum: false });
    const newBlocks = 200;
    const plan = planExtShrink(extResizeReader(fx.data), newBlocks * 2);
    const shrunk = applyExtRegions(fx.data, plan.regions, newBlocks * fx.blockSize);
    const layout = parseExtSuperblock(extResizeReader(shrunk));
    expect(layout.blocksCount).toBe(newBlocks);
    expect(layout.groupCount).toBe(2);
    expect(readHello(shrunk).equals(ERF_HELLO)).toBe(true);
  });

  it('refuses to cut off allocated data in the tail of the volume', () => {
    const fx = buildExtResizeFixture({ groupCount: 2, dataInLastGroup: true });
    // Keep 90 valid blocks in group 1; hello.txt's data sits at local block 99.
    const newBlocks = fx.firstDataBlock + fx.blocksPerGroup + 90;
    expect(() => planExtShrink(extResizeReader(fx.data), newBlocks * 2)).toThrow(ExtShrinkUnsupportedError);
    expect(() => planExtShrink(extResizeReader(fx.data), newBlocks * 2)).toThrow(/would be cut off/);

    // Removing group 1 entirely hits the same refusal.
    expect(() => planExtShrink(extResizeReader(fx.data), 100 * 2)).toThrow(/allocated.*cut off/);
  });

  it('refuses to remove a group that still has allocated inodes', () => {
    const fx = buildExtResizeFixture({ groupCount: 2, allocatedInodeInLastGroup: true });
    expect(() => planExtShrink(extResizeReader(fx.data), 100 * 2)).toThrow(/group 1 has allocated inodes/);
  });

  it('refuses shrinking across a group-descriptor block boundary', () => {
    const fx = buildExtResizeFixture({ groupCount: 17 });
    // 17 groups need two GDT blocks; 16 groups need one, which would free a
    // descriptor block the planner does not know how to retire safely.
    const newBlocks = fx.firstDataBlock + 16 * fx.blocksPerGroup;
    expect(() => planExtShrink(extResizeReader(fx.data), newBlocks * 2)).toThrow(
      /group descriptor block boundary/
    );
  });

  it('refuses non-shrinking targets and corrupt metadata', () => {
    const fx = buildExtResizeFixture({ groupCount: 2 });
    const reader = extResizeReader(fx.data);
    expect(() => planExtShrink(reader, fx.blocksCount * 2)).toThrow(ExtShrinkUnsupportedError);
    expect(() => planExtShrink(reader, fx.blocksCount * 2)).toThrow(/does not shrink/);
    expect(() => planExtShrink(reader, 0)).toThrow(/invalid target size/);

    const corrupt = buildExtResizeFixture({ groupCount: 2, corruptSuperblockChecksum: true });
    expect(() => planExtShrink(extResizeReader(corrupt.data), 200 * 2)).toThrow(/superblock checksum mismatch/);
  });
});
