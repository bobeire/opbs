import { describe, it, expect } from 'vitest';
import { planExtGrow, ExtGrowUnsupportedError } from '../../src/main/imaging/fs/ext-grow';
import {
  EXT_SUPERBLOCK_OFFSET,
  parseExtSuperblock,
  readExtDirectoryEntries,
  readExtFileData,
  readExtInode
} from '../../src/main/imaging/fs/ext';
import {
  extGroupStart,
  readExtGroupDescriptor,
  readExtSuperblockU64,
  createExtResizeContext,
  verifyExtBlockBitmapChecksum,
  verifyExtDescriptorChecksum,
  verifyExtInodeBitmapChecksum,
  ext4Crc32c,
  type ExtResizeContext
} from '../../src/main/imaging/fs/ext-resize';
import {
  applyExtRegions,
  buildExtResizeFixture,
  ERF_BLOCK_SIZE,
  ERF_HELLO,
  ERF_ROOT_INO,
  extResizeReader
} from '../helpers/ext-resize-fixture';

function verifyAllDescriptors(ctx: ExtResizeContext, data: Buffer): void {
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

function verifyInodeChecksum(data: Buffer, fx: ReturnType<typeof buildExtResizeFixture>, inodeNumber: number): boolean {
  const offset = fx.groups[0].inodeTable * fx.blockSize + (inodeNumber - 1) * fx.inodeSize;
  const raw = Buffer.from(data.subarray(offset, offset + fx.inodeSize));
  const hasHi = fx.inodeSize > 128 && raw.readUInt16LE(0x80) >= 4 && fx.inodeSize >= 0x84;
  const provided = raw.readUInt16LE(0x7c) + (hasHi ? raw.readUInt16LE(0x82) * 65536 : 0);
  raw.writeUInt16LE(0, 0x7c);
  if (hasHi) raw.writeUInt16LE(0, 0x82);
  const ino = Buffer.alloc(4);
  ino.writeUInt32LE(inodeNumber, 0);
  let csum = ext4Crc32c(fx.csumSeed, ino);
  csum = ext4Crc32c(csum, raw.subarray(0x64, 0x68));
  csum = ext4Crc32c(csum, raw);
  const expected = hasHi ? csum : csum & 0xffff;
  return provided === expected;
}

function readHello(data: Buffer): Buffer {
  const reader = extResizeReader(data);
  const layout = parseExtSuperblock(reader);
  const root = readExtInode(reader, layout, ERF_ROOT_INO);
  const entries = readExtDirectoryEntries(reader, layout, root);
  expect(entries.some((e) => e.name === 'hello.txt')).toBe(true);
  // Directory order is stable in the fixture: hello.txt is inode 3.
  const hello = readExtInode(reader, layout, 3);
  return readExtFileData(reader, layout, hello);
}

describe('ext4 offline grow planner', () => {
  it('extends the last existing group without adding descriptors', () => {
    const fx = buildExtResizeFixture({ groupCount: 2, lastGroupBlocks: 100 });
    const reader = extResizeReader(fx.data);
    const oldLayout = parseExtSuperblock(reader);
    expect(oldLayout).toMatchObject({ version: 'ext4', blockSize: 1024, blocksCount: 229, groupCount: 2 });

    const newBlocks = fx.firstDataBlock + 2 * fx.blocksPerGroup - 13; // 244 blocks
    const plan = planExtGrow(reader, newBlocks * 2);
    expect(plan).toMatchObject({
      oldBlocks: 229,
      newBlocks: 244,
      addedBlocks: 15,
      addedGroups: 0,
      lastGroupAddedBlocks: 15,
      gdtBlocksAdded: 0
    });

    const grown = applyExtRegions(fx.data, plan.regions, newBlocks * fx.blockSize);
    const grownReader = extResizeReader(grown);
    // Recreating the resize context validates superblock and descriptor checksums.
    const ctx = createExtResizeContext(grownReader);
    expect(ctx.layout.blocksCount).toBe(newBlocks);
    expect(ctx.layout.groupCount).toBe(2);
    verifyAllDescriptors(ctx, grown);
    expect(readExtSuperblockU64(ctx.superblock, 0x0c, 0x158)).toBe(fx.freeBlocks + 15);
    const lastDesc = readExtGroupDescriptor(ctx, grownReader, 1);
    expect(lastDesc.freeBlocks).toBe(fx.groups[1].freeBlocks + 15);
    expect(readHello(grown).equals(ERF_HELLO)).toBe(true);

    // Backup superblock in group 1 carries the new geometry and group number.
    const backupOffset = extGroupStart(ctx, 1) * fx.blockSize;
    expect(grown.readUInt16LE(backupOffset + 0x38)).toBe(0xef53);
    expect(grown.readUInt32LE(backupOffset + 0x04)).toBe(newBlocks);
    expect(grown.readUInt16LE(backupOffset + 0x5a)).toBe(1);
  });

  it('adds new block groups with bitmaps, inode tables and backup superblocks', () => {
    const fx = buildExtResizeFixture({ groupCount: 2 });
    const reader = extResizeReader(fx.data);
    const newGroupCount = 4;
    const newBlocks = fx.firstDataBlock + newGroupCount * fx.blocksPerGroup;
    const plan = planExtGrow(reader, newBlocks * 2);
    expect(plan).toMatchObject({
      oldBlocks: 257,
      newBlocks,
      addedBlocks: 2 * fx.blocksPerGroup,
      addedGroups: 2,
      lastGroupAddedBlocks: 0,
      gdtBlocksAdded: 0
    });

    const grown = applyExtRegions(fx.data, plan.regions, newBlocks * fx.blockSize);
    const grownReader = extResizeReader(grown);
    const ctx = createExtResizeContext(grownReader);
    expect(ctx.layout.blocksCount).toBe(newBlocks);
    expect(ctx.layout.groupCount).toBe(4);
    verifyAllDescriptors(ctx, grown);
    // Group 2 has no superblock (10 metadata blocks); group 3 is a backup
    // group (superblock + GDT + 2 reserved GDT + bitmaps + inode table = 14).
    expect(readExtSuperblockU64(ctx.superblock, 0x0c, 0x158)).toBe(
      fx.freeBlocks + (fx.blocksPerGroup - 10) + (fx.blocksPerGroup - 14)
    );

    for (const g of [2, 3]) {
      const desc = readExtGroupDescriptor(ctx, grownReader, g);
      expect(desc.flags).toBe(4); // INODE_ZEROED
      expect(desc.freeInodes).toBe(fx.inodesPerGroup);
      expect(desc.freeBlocks).toBe(fx.blocksPerGroup - (g === 3 ? 14 : 10));
      // Metadata blocks live inside the new group and are marked used.
      const bitmap = grown.subarray(desc.blockBitmap * fx.blockSize, (desc.blockBitmap + 1) * fx.blockSize);
      expect(bitmap[0] & 1).toBe(1); // block bitmap itself (and earlier metadata)
      // Group 2 has no superblock (10 metadata blocks); group 3 has one (14).
      const firstDataLocal = g === 3 ? 14 : 10;
      expect(bitmap[firstDataLocal >> 3] & (1 << (firstDataLocal & 7))).toBe(0);
    }

    // Group 3 is a sparse_super backup group and got SB + GDT copies.
    const g3Start = extGroupStart(ctx, 3);
    expect(grown.readUInt16LE(g3Start * fx.blockSize + 0x38)).toBe(0xef53);
    expect(grown.readUInt16LE(g3Start * fx.blockSize + 0x5a)).toBe(3);
    // Its GDT copy matches the primary GDT block.
    const primaryGdt = grown.subarray((fx.firstDataBlock + 1) * fx.blockSize, (fx.firstDataBlock + 2) * fx.blockSize);
    const backupGdt = grown.subarray((g3Start + 1) * fx.blockSize, (g3Start + 2) * fx.blockSize);
    expect(backupGdt.equals(primaryGdt)).toBe(true);
    expect(readHello(grown).equals(ERF_HELLO)).toBe(true);
  });

  it('uses reserved GDT blocks and updates the resize inode when descriptors grow', () => {
    const fx = buildExtResizeFixture({ groupCount: 16 });
    const reader = extResizeReader(fx.data);
    expect(fx.gdtBlocks).toBe(1);
    const oldFormat = parseExtSuperblock(reader);
    expect(oldFormat.groupCount).toBe(16);

    const newGroupCount = 26; // 26 groups need a second GDT block; group 25 is a backup group
    const newBlocks = fx.firstDataBlock + newGroupCount * fx.blocksPerGroup;
    const plan = planExtGrow(reader, newBlocks * 2);
    expect(plan).toMatchObject({
      oldBlocks: 2049,
      newBlocks,
      addedGroups: 10,
      gdtBlocksAdded: 1
    });
    expect(plan.lastGroupAddedBlocks).toBe(0);

    const grown = applyExtRegions(fx.data, plan.regions, newBlocks * fx.blockSize);
    const grownReader = extResizeReader(grown);
    const ctx = createExtResizeContext(grownReader);
    expect(ctx.layout.groupCount).toBe(26);
    expect(ctx.gdtBlockCount).toBe(2);
    expect(ctx.reservedGdtBlocks).toBe(1);
    verifyAllDescriptors(ctx, grown);

    // The primary GDT now spans blocks 2..3; block 3 was a reserved GDT
    // block before and now holds descriptors (checked via context below).
    expect(grown.subarray(3 * fx.blockSize, 4 * fx.blockSize).equals(
      grown.subarray(2 * fx.blockSize, 3 * fx.blockSize)
    )).toBe(false);
    // Promoted backup GDT blocks were refreshed in every old backup group.
    for (const g of [1, 3, 5, 7, 9]) {
      const start = extGroupStart(ctx, g);
      expect(grown.readUInt16LE(start * fx.blockSize + 0x38)).toBe(0xef53);
      expect(grown.readUInt16LE(start * fx.blockSize + 0x5a)).toBe(g);
      expect(
        grown.subarray((start + 1) * fx.blockSize, (start + 1 + 2) * fx.blockSize)
          .equals(grown.subarray(2 * fx.blockSize, 4 * fx.blockSize))
      ).toBe(true);
    }

    // Group 25 is the new backup group; its reserved GDT pointer was appended
    // to the remaining primary reserved block at block 4.
    const g25Start = extGroupStart(ctx, 25);
    expect(grown.readUInt16LE(g25Start * fx.blockSize + 0x38)).toBe(0xef53);
    expect(grown.readUInt16LE(g25Start * fx.blockSize + 0x5a)).toBe(25);
    // New backup group's GDT copy spans both descriptor blocks.
    expect(
      grown.subarray((g25Start + 1) * fx.blockSize, (g25Start + 3) * fx.blockSize)
        .equals(grown.subarray(2 * fx.blockSize, 4 * fx.blockSize))
    ).toBe(true);
    const remainingReservedPrimary = 4;
    const pointers = grown.subarray(
      remainingReservedPrimary * fx.blockSize,
      (remainingReservedPrimary + 1) * fx.blockSize
    );
    const oldBackupGroups = [1, 3, 5, 7, 9];
    oldBackupGroups.forEach((g, i) => {
      expect(pointers.readUInt32LE(i * 4)).toBe(remainingReservedPrimary + g * fx.blocksPerGroup);
    });
    expect(pointers.readUInt32LE(oldBackupGroups.length * 4)).toBe(
      remainingReservedPrimary + 25 * fx.blocksPerGroup
    );

    // Resize inode lost the promoted GDT block and its old backup copies, and
    // gained one reserved backup block for the new backup group.
    const expectedDelta = -1 * (1 + oldBackupGroups.length) + 1 * 1;
    const inode7Offset = fx.groups[0].inodeTable * fx.blockSize + 6 * fx.inodeSize;
    const inode7Blocks = grown.readUInt32LE(inode7Offset + 0x1c);
    expect(inode7Blocks).toBe((fx.resizeInodeBlocks + expectedDelta) * (fx.blockSize / 512));
    expect(verifyInodeChecksum(grown, fx, 7)).toBe(true);
    expect(readHello(grown).equals(ERF_HELLO)).toBe(true);
  });

  it('extends a partial last group and adds new groups in the same grow', () => {
    const fx = buildExtResizeFixture({ groupCount: 2, lastGroupBlocks: 100 });
    const newBlocks = fx.firstDataBlock + 3 * fx.blocksPerGroup; // 385 blocks
    const plan = planExtGrow(extResizeReader(fx.data), newBlocks * 2);
    expect(plan).toMatchObject({
      oldBlocks: 229,
      newBlocks,
      addedGroups: 1,
      lastGroupAddedBlocks: 28
    });
    const grown = applyExtRegions(fx.data, plan.regions, newBlocks * fx.blockSize);
    const ctx = createExtResizeContext(extResizeReader(grown));
    verifyAllDescriptors(ctx, grown);
    // Group 1 is now full (114 free), group 2 adds 118 free.
    expect(readExtGroupDescriptor(ctx, extResizeReader(grown), 1).freeBlocks).toBe(114);
    expect(readExtGroupDescriptor(ctx, extResizeReader(grown), 2).freeBlocks).toBe(118);
    expect(readExtSuperblockU64(ctx.superblock, 0x0c, 0x158)).toBe(343);
    expect(readHello(grown).equals(ERF_HELLO)).toBe(true);
  });

  it('supports a partial last new group', () => {
    const fx = buildExtResizeFixture({ groupCount: 2 });
    const newBlocks = fx.firstDataBlock + 3 * fx.blocksPerGroup + 50;
    const plan = planExtGrow(extResizeReader(fx.data), newBlocks * 2);
    expect(plan.addedGroups).toBe(2);
    const grown = applyExtRegions(fx.data, plan.regions, newBlocks * fx.blockSize);
    const ctx = createExtResizeContext(extResizeReader(grown));
    expect(ctx.layout.groupCount).toBe(4);
    const last = readExtGroupDescriptor(ctx, extResizeReader(grown), 3);
    // Group 3 has a superblock, 50 valid blocks and 14 metadata blocks.
    expect(last.freeBlocks).toBe(36);
    const bitmap = grown.subarray(last.blockBitmap * fx.blockSize, (last.blockBitmap + 1) * fx.blockSize);
    // Blocks 50.. are padding and marked used.
    expect(bitmap[50 >> 3] & (1 << (50 & 7))).not.toBe(0);
    expect(readHello(grown).equals(ERF_HELLO)).toBe(true);
  });

  it('works without metadata_csum (ext2-style checksumless metadata)', () => {
    const fx = buildExtResizeFixture({ groupCount: 2, metadataCsum: false });
    const newBlocks = fx.firstDataBlock + 3 * fx.blocksPerGroup;
    const plan = planExtGrow(extResizeReader(fx.data), newBlocks * 2);
    expect(plan.addedGroups).toBe(1);
    const grown = applyExtRegions(fx.data, plan.regions, newBlocks * fx.blockSize);
    const layout = parseExtSuperblock(extResizeReader(grown));
    expect(layout.blocksCount).toBe(newBlocks);
    expect(layout.groupCount).toBe(3);
    expect(readHello(grown).equals(ERF_HELLO)).toBe(true);
  });

  it('refuses shrinking, non-growing targets, corrupt metadata and exhausted GDT reservations', () => {
    const fx = buildExtResizeFixture({ groupCount: 2 });
    const reader = extResizeReader(fx.data);
    expect(() => planExtGrow(reader, fx.blocksCount * 2)).toThrow(ExtGrowUnsupportedError);
    expect(() => planExtGrow(reader, (fx.blocksCount - 1) * 2)).toThrow(/does not grow/);
    expect(() => planExtGrow(reader, 0)).toThrow(/invalid target size/);

    const corrupt = buildExtResizeFixture({ groupCount: 2, corruptSuperblockChecksum: true });
    expect(() => planExtGrow(extResizeReader(corrupt.data), 500 * 2)).toThrow(/superblock checksum mismatch/);

    // 16 groups already fill the single descriptor block; with no reserved
    // GDT blocks, adding a 17th group cannot extend the descriptor table.
    const noReserve = buildExtResizeFixture({ groupCount: 16, reservedGdtBlocks: 0 });
    const noReserveLayout = parseExtSuperblock(extResizeReader(noReserve.data));
    expect(noReserveLayout.groupCount).toBe(16);
    const target = (noReserve.firstDataBlock + 17 * noReserve.blocksPerGroup) * 2;
    expect(() => planExtGrow(extResizeReader(noReserve.data), target)).toThrow(/resize_inode|reserved GDT/);

    // One reserved block can grow to 32 groups but not to 34 (needs 3 GDT blocks).
    const oneReserve = buildExtResizeFixture({ groupCount: 16, reservedGdtBlocks: 1 });
    const tooFar = (oneReserve.firstDataBlock + 34 * oneReserve.blocksPerGroup) * 2;
    expect(() => planExtGrow(extResizeReader(oneReserve.data), tooFar)).toThrow(/reserved GDT/);

    // A last group with an uninitialised block bitmap cannot be extended safely.
    const uninit = buildExtResizeFixture({ groupCount: 2, lastGroupBlocks: 100, uninitLastBlockBitmap: true });
    const uninitTarget = (uninit.firstDataBlock + 2 * uninit.blocksPerGroup - 13) * 2;
    expect(() => planExtGrow(extResizeReader(uninit.data), uninitTarget)).toThrow(/uninitialised block bitmap/);
  });
});
