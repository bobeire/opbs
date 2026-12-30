import type { PartitionReader } from '../image-browse';
import {
  EXT_BG_BLOCK_UNINIT,
  EXT_BG_INODE_UNINIT,
  ExtResizeContext,
  ExtResizeRegion,
  ExtResizeUnsupportedError,
  applyExtSuperblockChanges,
  buildExtBackupSuperblock,
  countFreeBits,
  createExtResizeContext,
  extActiveGroups,
  extGroupBlocks,
  extGroupHasSuper,
  extGroupStart,
  gdtBlockCountFor,
  isBitmapBitSet,
  markBitmapEnd,
  planResizeInodeBlocksUpdate,
  readExactAt,
  readExtGroupDescriptor,
  readExtSuperblockU64,
  setBitmapBit,
  setExtDescriptorBlockBitmapChecksum,
  setExtDescriptorFreeBlocks,
  updateExtDescriptorChecksum,
  verifyExtBlockBitmapChecksum,
  verifyExtDescriptorChecksum,
  type ExtGroupDescriptorData
} from './ext-resize';

/**
 * Conservative offline ext2/3/ext4 shrink planner (read-only).
 *
 * Shrinking never relocates file data. A shrink succeeds only when every block
 * that would be cut off is either free or metadata belonging solely to the
 * removed trailing block groups. That makes many shrinks possible (a volume
 * with free tail space, or freshly added trailing groups) without pretending
 * to be resize2fs: a volume with data or inode tables in the tail is refused
 * with a message saying so.
 *
 * Removed groups must have no allocated inodes; their block bitmaps must not
 * mark any non-metadata block as used. Metadata of removed groups that flex_bg
 * placed inside retained groups is freed from those groups' bitmaps. The
 * descriptor-table size may stay the same or shrink only within the existing
 * table; crossing a descriptor-block boundary that would remove a GDT block is
 * refused.
 */

export class ExtShrinkUnsupportedError extends ExtResizeUnsupportedError {
  constructor(message: string) {
    super(message);
    this.name = 'ExtShrinkUnsupportedError';
  }
}

export interface ExtShrinkMove {
  srcCluster: number;
  dstCluster: number;
  clusterCount: number;
  srcOffset: number;
  dstOffset: number;
}

export interface ExtShrinkPlan {
  /** Discriminant for the shared restore/clone shrink applier. */
  filesystem: 'ext';
  oldBlocks: number;
  newBlocks: number;
  /** Alias fields used by the shared shrink warning summary. */
  oldTotalClusters: number;
  newTotalClusters: number;
  clusterSize: number;
  newTotalSectors: number;
  relocatedBytes: number;
  /** Always empty: this planner never relocates data. */
  moves: ExtShrinkMove[];
  /** Metadata regions in apply order; the primary superblock is last. */
  regions: ExtResizeRegion[];
}

function shrinkError(message: string): ExtShrinkUnsupportedError {
  return new ExtShrinkUnsupportedError(message);
}

function readBlock(
  ctx: ExtResizeContext,
  reader: PartitionReader,
  block: number,
  what: string
): Buffer {
  return Buffer.from(readExactAt(reader, block * ctx.blockSize, ctx.blockSize, what));
}

interface MutableDescriptor {
  raw: Buffer;
  blockBitmap: number;
  inodeBitmap: number;
  inodeTable: number;
  freeBlocks: number;
  freeInodes: number;
  usedDirs: number;
  flags: number;
  itableUnused: number;
}

function mutableOf(desc: ExtGroupDescriptorData): MutableDescriptor {
  return {
    raw: Buffer.from(desc.raw),
    blockBitmap: desc.blockBitmap,
    inodeBitmap: desc.inodeBitmap,
    inodeTable: desc.inodeTable,
    freeBlocks: desc.freeBlocks,
    freeInodes: desc.freeInodes,
    usedDirs: desc.usedDirs,
    flags: desc.flags,
    itableUnused: desc.itableUnused
  };
}

/**
 * Compute the patch regions that shrink an ext2/3/4 filesystem to
 * `newTotalSectors` (512-byte sectors, typically the target partition size).
 */
export function planExtShrink(reader: PartitionReader, newTotalSectors: number): ExtShrinkPlan {
  try {
    return planExtShrinkInner(reader, newTotalSectors);
  } catch (error) {
    if (error instanceof ExtShrinkUnsupportedError) throw error;
    if (error instanceof Error) throw new ExtShrinkUnsupportedError(error.message);
    throw new ExtShrinkUnsupportedError(String(error));
  }
}

function planExtShrinkInner(reader: PartitionReader, newTotalSectors: number): ExtShrinkPlan {
  if (!Number.isSafeInteger(newTotalSectors) || newTotalSectors <= 0) {
    throw shrinkError(`invalid target size (${newTotalSectors} sectors)`);
  }
  const ctx = createExtResizeContext(reader);
  const totalBytes = newTotalSectors * 512;
  if (!Number.isSafeInteger(totalBytes)) throw shrinkError('target size is too large');
  const newBlocks = Math.floor(totalBytes / ctx.blockSize);
  const oldBlocks = ctx.layout.blocksCount;
  if (newBlocks <= 0) throw shrinkError('target size is smaller than one filesystem block');
  if (newBlocks >= oldBlocks) {
    throw shrinkError(
      `new partition size does not shrink the filesystem (${newBlocks} >= ${oldBlocks} filesystem blocks)`
    );
  }
  if (
    (ctx.layout.featureRoCompat & 0x0200) !== 0 ||
    (ctx.layout.featureIncompat & 0x0010) !== 0
  ) {
    throw shrinkError('bigalloc and meta_bg filesystems are not supported');
  }

  const oldGroupCount = ctx.layout.groupCount;
  if (oldGroupCount !== extActiveGroups(ctx, oldBlocks)) {
    throw shrinkError('superblock group count is inconsistent with the block count');
  }
  const newGroupCount = extActiveGroups(ctx, newBlocks);
  if (newGroupCount < 1 || newGroupCount > oldGroupCount) {
    throw shrinkError('target size leaves no valid block group');
  }
  const newGdtBlockCount = gdtBlockCountFor(ctx, newGroupCount);
  if (newGdtBlockCount < ctx.gdtBlockCount) {
    throw shrinkError('shrinking across a group descriptor block boundary is not supported');
  }
  if (newGdtBlockCount > ctx.gdtBlockCount) {
    throw shrinkError('internal error: descriptor table grew during shrink');
  }

  const descriptors: MutableDescriptor[] = [];
  let oldFreeBlocksTotal = 0;
  let oldFreeInodesTotal = 0;
  for (let group = 0; group < oldGroupCount; group++) {
    const desc = readExtGroupDescriptor(ctx, reader, group);
    if (!verifyExtDescriptorChecksum(ctx, desc.raw, group)) {
      throw shrinkError(`group ${group} descriptor checksum mismatch`);
    }
    descriptors.push(mutableOf(desc));
    oldFreeBlocksTotal += desc.freeBlocks;
    oldFreeInodesTotal += desc.freeInodes;
  }
  const oldFreeBlocks = readExtSuperblockU64(ctx.superblock, 0x0c, 0x158);
  const oldFreeInodes = ctx.superblock.readUInt32LE(0x10);
  const oldInodesCount = ctx.superblock.readUInt32LE(0x00);
  if (oldFreeBlocks !== oldFreeBlocksTotal) {
    throw shrinkError(
      `superblock free block count (${oldFreeBlocks}) does not match the group descriptors (${oldFreeBlocksTotal})`
    );
  }
  if (oldFreeInodes !== oldFreeInodesTotal) {
    throw shrinkError(
      `superblock free inode count (${oldFreeInodes}) does not match the group descriptors (${oldFreeInodesTotal})`
    );
  }
  if (oldInodesCount !== oldGroupCount * ctx.layout.inodesPerGroup) {
    throw shrinkError('superblock inode count does not match the block group count');
  }

  // Build the metadata block sets. A removed group's own metadata is
  // removable; metadata of a retained group is protected even when flex_bg
  // placed it in another group.
  const protectedBlocks = new Set<number>();
  const removableBlocks = new Set<number>();
  const addRange = (set: Set<number>, start: number, count: number): void => {
    for (let i = 0; i < count; i++) set.add(start + i);
  };
  for (let group = 0; group < oldGroupCount; group++) {
    const desc = descriptors[group];
    const target = group < newGroupCount ? protectedBlocks : removableBlocks;
    addRange(target, desc.blockBitmap, 1);
    addRange(target, desc.inodeBitmap, 1);
    addRange(target, desc.inodeTable, ctx.itbPerGroup);
    if (extGroupHasSuper(ctx, group)) {
      const start = extGroupStart(ctx, group);
      addRange(target, start, 1); // superblock block (primary or backup)
      addRange(target, start + 1, ctx.gdtBlockCount); // GDT copy
      addRange(target, start + 1 + ctx.gdtBlockCount, ctx.reservedGdtBlocks);
    }
  }
  for (const block of protectedBlocks) {
    if (block < 0 || block >= newBlocks) {
      throw shrinkError(`retained filesystem metadata block ${block} would lie outside the shrunk volume`);
    }
  }

  // Removed groups must be empty of inodes and non-metadata blocks.
  const removedGroupCount = oldGroupCount - newGroupCount;
  if (removedGroupCount > 0) {
    for (let group = newGroupCount; group < oldGroupCount; group++) {
      const desc = descriptors[group];
      if ((desc.flags & EXT_BG_INODE_UNINIT) === 0) {
        const inodeBitmap = readBlock(ctx, reader, desc.inodeBitmap, `group ${group} inode bitmap`);
        if (desc.freeInodes !== ctx.layout.inodesPerGroup) {
          throw shrinkError(`group ${group} has allocated inodes and cannot be removed`);
        }
        for (let i = 0; i < ctx.layout.inodesPerGroup; i++) {
          if (isBitmapBitSet(inodeBitmap, i)) {
            throw shrinkError(`block group ${group} still has allocated inodes`);
          }
        }
      } else if (desc.freeInodes !== ctx.layout.inodesPerGroup) {
        throw shrinkError(`group ${group} inode counts are inconsistent with its uninitialised bitmap`);
      }

      if ((desc.flags & EXT_BG_BLOCK_UNINIT) === 0) {
        const blockBitmap = readBlock(ctx, reader, desc.blockBitmap, `group ${group} block bitmap`);
        const start = extGroupStart(ctx, group);
        for (let local = 0; local < ctx.layout.blocksPerGroup; local++) {
          if (!isBitmapBitSet(blockBitmap, local)) continue;
          const block = start + local;
          if (!removableBlocks.has(block)) {
            throw shrinkError(
              `block ${block} in block group ${group} is allocated and would be cut off`
            );
          }
        }
      }
    }
  }

  // Validate and trim retained groups.
  const regions: ExtResizeRegion[] = [];
  let newFreeBlocksTotal = 0;
  let newFreeInodesTotal = 0;
  for (let group = 0; group < newGroupCount; group++) {
    const desc = descriptors[group];
    if ((desc.flags & EXT_BG_BLOCK_UNINIT) !== 0) {
      throw shrinkError(`block group ${group} has an uninitialised block bitmap`);
    }
    const originalBitmap = readBlock(ctx, reader, desc.blockBitmap, `group ${group} block bitmap`);
    if (!verifyExtBlockBitmapChecksum(ctx, desc.raw, originalBitmap)) {
      throw shrinkError(`group ${group} block bitmap checksum mismatch`);
    }
    const bitmap = Buffer.from(originalBitmap);
    const oldValid = extGroupBlocks(ctx, group, oldBlocks);
    const countedOldFree = countFreeBits(bitmap, oldValid);
    if (countedOldFree !== desc.freeBlocks) {
      throw shrinkError(
        `group ${group} free block count (${desc.freeBlocks}) does not match its bitmap (${countedOldFree})`
      );
    }
    const newValid = extGroupBlocks(ctx, group, newBlocks);
    const start = extGroupStart(ctx, group);
    for (let local = newValid; local < oldValid; local++) {
      if (!isBitmapBitSet(bitmap, local)) continue;
      const block = start + local;
      if (!removableBlocks.has(block)) {
        throw shrinkError(`block ${block} at the end of block group ${group} is allocated and would be cut off`);
      }
    }
    for (let local = 0; local < newValid; local++) {
      const block = start + local;
      if (removableBlocks.has(block)) setBitmapBit(bitmap, local, false);
    }
    markBitmapEnd(bitmap, newValid);
    const newFree = countFreeBits(bitmap, newValid);
    desc.freeBlocks = newFree;
    setExtDescriptorFreeBlocks(ctx, desc.raw, newFree);
    setExtDescriptorBlockBitmapChecksum(ctx, desc.raw, bitmap);
    updateExtDescriptorChecksum(ctx, desc.raw, group);
    newFreeBlocksTotal += newFree;
    newFreeInodesTotal += desc.freeInodes;
    if (!bitmap.equals(originalBitmap)) {
      regions.push({ relativeOffset: desc.blockBitmap * ctx.blockSize, data: bitmap });
    }
  }

  // Updated primary descriptor table: removed descriptor slots become zero.
  const gdtBuffer = Buffer.alloc(ctx.gdtBlockCount * ctx.blockSize);
  for (let group = 0; group < newGroupCount; group++) {
    descriptors[group].raw.copy(gdtBuffer, group * ctx.descSize);
  }
  regions.push({
    relativeOffset: (ctx.layout.firstDataBlock + 1) * ctx.blockSize,
    data: gdtBuffer
  });

  const oldBackupGroups: number[] = [];
  for (let group = 1; group < oldGroupCount; group++) {
    if (extGroupHasSuper(ctx, group)) oldBackupGroups.push(group);
  }
  const newBackupGroups: number[] = [];
  for (let group = 1; group < newGroupCount; group++) {
    if (extGroupHasSuper(ctx, group)) newBackupGroups.push(group);
  }
  const removedBackupGroups = oldBackupGroups.filter((group) => group >= newGroupCount);
  for (const group of newBackupGroups) {
    regions.push({
      relativeOffset: (extGroupStart(ctx, group) + 1) * ctx.blockSize,
      data: gdtBuffer
    });
  }

  // Trim the backup-group pointers stored in the primary reserved GDT blocks.
  if (ctx.reservedGdtBlocks > 0 && removedGroupCount > 0) {
    const primaryReservedBase = ctx.layout.firstDataBlock + 1 + ctx.gdtBlockCount;
    for (let reserve = 0; reserve < ctx.reservedGdtBlocks; reserve++) {
      const primaryReservedBlock = primaryReservedBase + reserve;
      if (removedBackupGroups.length === 0) break;
      const primary = readBlock(ctx, reader, primaryReservedBlock, `reserved GDT block ${primaryReservedBlock}`);
      for (let i = 0; i < oldBackupGroups.length; i++) {
        const expected = primaryReservedBlock + oldBackupGroups[i] * ctx.layout.blocksPerGroup;
        if (primary.readUInt32LE(i * 4) !== expected) {
          throw shrinkError('reserved GDT resize-inode mapping is inconsistent');
        }
      }
      for (let i = 0; i < newBackupGroups.length; i++) {
        const expected = primaryReservedBlock + newBackupGroups[i] * ctx.layout.blocksPerGroup;
        primary.writeUInt32LE(expected >>> 0, i * 4);
      }
      for (let i = newBackupGroups.length; i < Math.floor(ctx.blockSize / 4); i++) {
        primary.writeUInt32LE(0, i * 4);
      }
      regions.push({ relativeOffset: primaryReservedBlock * ctx.blockSize, data: primary });
    }
  }

  // The resize inode loses one reserved backup block per removed backup group.
  const resizeDeltaBlocks = -removedBackupGroups.length * ctx.reservedGdtBlocks;
  if (resizeDeltaBlocks !== 0) {
    const inodeRegion = planResizeInodeBlocksUpdate(ctx, reader, descriptors[0], resizeDeltaBlocks);
    if (inodeRegion) regions.push(inodeRegion);
  }

  const oldReservedBlocks = readExtSuperblockU64(ctx.superblock, 0x08, 0x154);
  const newReservedBlocks = Number(
    (BigInt(oldReservedBlocks) * BigInt(newBlocks)) / BigInt(oldBlocks)
  );
  const newSuperblock = applyExtSuperblockChanges(ctx, ctx.superblock, {
    blocksCount: newBlocks,
    freeBlocks: newFreeBlocksTotal,
    reservedBlocks: Math.min(newBlocks, newReservedBlocks),
    inodesCount: oldInodesCount - removedGroupCount * ctx.layout.inodesPerGroup,
    freeInodes: newFreeInodesTotal,
    reservedGdtBlocks: ctx.reservedGdtBlocks
  });

  for (const group of newBackupGroups) {
    regions.push({
      relativeOffset: extGroupStart(ctx, group) * ctx.blockSize,
      data: buildExtBackupSuperblock(ctx, newSuperblock, group)
    });
  }
  // The primary superblock is written last so the volume never advertises a
  // smaller size before its metadata has been trimmed.
  regions.push({ relativeOffset: ctx.superblockOffset, data: newSuperblock });

  return {
    filesystem: 'ext',
    oldBlocks,
    newBlocks,
    oldTotalClusters: oldBlocks,
    newTotalClusters: newBlocks,
    clusterSize: ctx.blockSize,
    newTotalSectors: Math.floor((newBlocks * ctx.blockSize) / 512),
    relocatedBytes: 0,
    moves: [],
    regions
  };
}
