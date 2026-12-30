import type { PartitionReader } from '../image-browse';
import {
  EXT_BG_BLOCK_UNINIT,
  EXT_BG_INODE_ZEROED,
  EXT_COMPAT_RESIZE_INODE,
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
  markBitmapEnd,
  planResizeInodeBlocksUpdate,
  readExactAt,
  readExtGroupDescriptor,
  readExtSuperblockU64,
  setBitmapBit,
  setExtDescriptorBitmapChecksums,
  setExtDescriptorBlockBitmap,
  setExtDescriptorBlockBitmapChecksum,
  setExtDescriptorFlags,
  setExtDescriptorFreeBlocks,
  setExtDescriptorFreeInodes,
  setExtDescriptorInodeBitmap,
  setExtDescriptorInodeTable,
  setExtDescriptorItableUnused,
  setExtDescriptorUsedDirs,
  updateExtDescriptorChecksum,
  verifyExtBlockBitmapChecksum,
  verifyExtDescriptorChecksum
} from './ext-resize';

/**
 * Offline ext2/ext3/ext4 grow-on-restore planner (read-only).
 *
 * The planner extends the filesystem block count and adds any required block
 * groups in the same harness the target partition already has. New groups
 * get their own metadata inside the group (valid with or without flex_bg):
 * superblock/GDT copies when the group is a backup group, reserved GDT space
 * while the resize inode still holds reservations, block/inode bitmaps and a
 * zeroed inode table.
 *
 * Descriptor-table growth uses existing reserved GDT blocks when the
 * resize_inode feature provides them. If a grow needs more descriptor blocks
 * than are already present and no reserved GDT blocks remain, it fails closed.
 *
 * The generated patch is not crash-atomic: metadata regions are written first
 * and the primary superblock last. Any refusal is reported by the caller as a
 * warning and leaves the restored filesystem at its original size.
 */

export class ExtGrowUnsupportedError extends ExtResizeUnsupportedError {
  constructor(message: string) {
    super(message);
    this.name = 'ExtGrowUnsupportedError';
  }
}

export interface ExtGrowPlan {
  oldBlocks: number;
  newBlocks: number;
  addedBlocks: number;
  newTotalSectors: number;
  newGroupCount: number;
  addedGroups: number;
  /** Blocks appended to the previous last group before any new group. */
  lastGroupAddedBlocks: number;
  /** Reserved GDT blocks consumed to enlarge the descriptor table. */
  gdtBlocksAdded: number;
  regions: ExtResizeRegion[];
}

interface NewGroupBuild {
  descriptor: Buffer;
  regions: ExtResizeRegion[];
  freeBlocks: number;
}

function growError(message: string): ExtGrowUnsupportedError {
  return new ExtGrowUnsupportedError(message);
}

function readBlock(
  ctx: ExtResizeContext,
  reader: PartitionReader,
  block: number,
  what: string
): Buffer {
  return readExactAt(reader, block * ctx.blockSize, ctx.blockSize, what);
}

function buildNewGroup(
  ctx: ExtResizeContext,
  group: number,
  blocksCount: number,
  gdtBlockCount: number,
  reservedGdtAfter: number
): NewGroupBuild {
  const start = extGroupStart(ctx, group);
  const groupBlocks = extGroupBlocks(ctx, group, blocksCount);
  const hasSuper = extGroupHasSuper(ctx, group);
  let cursor = hasSuper ? 1 + gdtBlockCount + reservedGdtAfter : 0;
  const blockBitmapLocal = cursor++;
  const inodeBitmapLocal = cursor++;
  const inodeTableLocal = cursor;
  cursor += ctx.itbPerGroup;
  if (cursor > groupBlocks) {
    throw growError(
      `new block group ${group} has ${groupBlocks} blocks, too few for its metadata (${cursor} needed)`
    );
  }

  const blockBitmap = Buffer.alloc(ctx.blockSize);
  for (let local = 0; local < cursor; local++) setBitmapBit(blockBitmap, local, true);
  markBitmapEnd(blockBitmap, groupBlocks);

  const inodeBitmap = Buffer.alloc(ctx.blockSize);
  markBitmapEnd(inodeBitmap, ctx.layout.inodesPerGroup);

  const blockBitmapBlock = start + blockBitmapLocal;
  const inodeBitmapBlock = start + inodeBitmapLocal;
  const inodeTableBlock = start + inodeTableLocal;

  const descriptor = Buffer.alloc(ctx.descSize);
  setExtDescriptorBlockBitmap(ctx, descriptor, blockBitmapBlock);
  setExtDescriptorInodeBitmap(ctx, descriptor, inodeBitmapBlock);
  setExtDescriptorInodeTable(ctx, descriptor, inodeTableBlock);
  const freeBlocks = groupBlocks - cursor;
  setExtDescriptorFreeBlocks(ctx, descriptor, freeBlocks);
  setExtDescriptorFreeInodes(ctx, descriptor, ctx.layout.inodesPerGroup);
  setExtDescriptorUsedDirs(ctx, descriptor, 0);
  setExtDescriptorItableUnused(ctx, descriptor, ctx.layout.inodesPerGroup);
  setExtDescriptorFlags(descriptor, ctx.hasGroupDescCsum ? EXT_BG_INODE_ZEROED : 0);
  setExtDescriptorBitmapChecksums(ctx, descriptor, blockBitmap, inodeBitmap);
  updateExtDescriptorChecksum(ctx, descriptor, group);

  const regions: ExtResizeRegion[] = [
    { relativeOffset: blockBitmapBlock * ctx.blockSize, data: blockBitmap },
    { relativeOffset: inodeBitmapBlock * ctx.blockSize, data: inodeBitmap }
  ];
  if (ctx.itbPerGroup > 0) {
    regions.push({
      relativeOffset: inodeTableBlock * ctx.blockSize,
      data: Buffer.alloc(ctx.itbPerGroup * ctx.blockSize)
    });
  }
  if (hasSuper && reservedGdtAfter > 0) {
    regions.push({
      relativeOffset: (start + 1 + gdtBlockCount) * ctx.blockSize,
      data: Buffer.alloc(reservedGdtAfter * ctx.blockSize)
    });
  }
  return { descriptor, regions, freeBlocks };
}

/**
 * Compute the patch regions that grow an ext2/3/4 filesystem to
 * `newTotalSectors` (512-byte sectors, typically the target partition size).
 */
export function planExtGrow(reader: PartitionReader, newTotalSectors: number): ExtGrowPlan {
  try {
    return planExtGrowInner(reader, newTotalSectors);
  } catch (error) {
    if (error instanceof ExtGrowUnsupportedError) throw error;
    if (error instanceof Error) throw new ExtGrowUnsupportedError(error.message);
    throw new ExtGrowUnsupportedError(String(error));
  }
}

function planExtGrowInner(reader: PartitionReader, newTotalSectors: number): ExtGrowPlan {
  if (!Number.isSafeInteger(newTotalSectors) || newTotalSectors <= 0) {
    throw growError(`invalid target size (${newTotalSectors} sectors)`);
  }
  const ctx = createExtResizeContext(reader);
  const totalBytes = newTotalSectors * 512;
  if (!Number.isSafeInteger(totalBytes)) throw growError('target size is too large');
  const newBlocks = Math.floor(totalBytes / ctx.blockSize);
  const oldBlocks = ctx.layout.blocksCount;
  if (newBlocks <= oldBlocks) {
    throw growError(
      `new partition size does not grow the filesystem (${newBlocks} <= ${oldBlocks} filesystem blocks)`
    );
  }
  if (
    (ctx.layout.featureRoCompat & 0x0200) !== 0 ||
    (ctx.layout.featureIncompat & 0x0010) !== 0
  ) {
    throw growError('bigalloc and meta_bg filesystems are not supported');
  }
  if (!ctx.superblock.subarray(0x68, 0x78).some((b) => b !== 0)) {
    throw growError('superblock has no UUID');
  }

  const oldGroupCount = ctx.layout.groupCount;
  if (oldGroupCount !== extActiveGroups(ctx, oldBlocks)) {
    throw growError('superblock group count is inconsistent with the block count');
  }
  const oldDescriptors = [];
  let descriptorFreeBlocks = 0;
  let descriptorFreeInodes = 0;
  for (let group = 0; group < oldGroupCount; group++) {
    const desc = readExtGroupDescriptor(ctx, reader, group);
    if (!verifyExtDescriptorChecksum(ctx, desc.raw, group)) {
      throw growError(`group ${group} descriptor checksum mismatch`);
    }
    oldDescriptors.push(desc);
    descriptorFreeBlocks += desc.freeBlocks;
    descriptorFreeInodes += desc.freeInodes;
  }
  const oldFreeBlocks = readExtSuperblockU64(ctx.superblock, 0x0c, 0x158);
  const oldFreeInodes = ctx.superblock.readUInt32LE(0x10);
  const oldInodesCount = ctx.superblock.readUInt32LE(0x00);
  if (oldFreeBlocks !== descriptorFreeBlocks) {
    throw growError(
      `superblock free block count (${oldFreeBlocks}) does not match the group descriptors (${descriptorFreeBlocks})`
    );
  }
  if (oldFreeInodes !== descriptorFreeInodes) {
    throw growError(
      `superblock free inode count (${oldFreeInodes}) does not match the group descriptors (${descriptorFreeInodes})`
    );
  }
  if (oldInodesCount !== oldGroupCount * ctx.layout.inodesPerGroup) {
    throw growError('superblock inode count does not match the block group count');
  }

  const newGroupCount = extActiveGroups(ctx, newBlocks);
  const newGdtBlockCount = gdtBlockCountFor(ctx, newGroupCount);
  const gdtBlocksAdded = Math.max(0, newGdtBlockCount - ctx.gdtBlockCount);
  if (gdtBlocksAdded > 0) {
    if ((ctx.layout.featureCompat & EXT_COMPAT_RESIZE_INODE) === 0) {
      throw growError('the group descriptor table has no room and resize_inode is not enabled');
    }
    if (ctx.reservedGdtBlocks < gdtBlocksAdded) {
      throw growError(
        `growing needs ${gdtBlocksAdded} more group descriptor block(s), but only ${ctx.reservedGdtBlocks} reserved GDT block(s) exist`
      );
    }
  }
  const reservedGdtAfter = ctx.reservedGdtBlocks - gdtBlocksAdded;
  if (reservedGdtAfter > 0 && (ctx.layout.featureCompat & EXT_COMPAT_RESIZE_INODE) === 0) {
    throw growError('reserved GDT blocks exist without the resize_inode feature');
  }

  const oldBackupGroups: number[] = [];
  for (let group = 1; group < oldGroupCount; group++) {
    if (extGroupHasSuper(ctx, group)) oldBackupGroups.push(group);
  }
  const newGroups = oldGroupCount < newGroupCount
    ? Array.from({ length: newGroupCount - oldGroupCount }, (_, i) => oldGroupCount + i)
    : [];
  const newBackupGroups = newGroups.filter((group) => extGroupHasSuper(ctx, group));

  // Extend the old last block group first if it was only partially used.
  const oldLastGroup = oldGroupCount - 1;
  const oldLastStart = extGroupStart(ctx, oldLastGroup);
  const oldLastCapacityEnd = oldLastStart + ctx.layout.blocksPerGroup;
  const extendedLastEnd = Math.min(newBlocks, oldLastCapacityEnd);
  const lastGroupAddedBlocks = Math.max(0, extendedLastEnd - oldBlocks);
  let lastGroupFreeDelta = 0;
  const mutableDescribe = oldDescriptors.map((desc) => ({
    raw: Buffer.from(desc.raw),
    blockBitmap: desc.blockBitmap,
    inodeBitmap: desc.inodeBitmap,
    inodeTable: desc.inodeTable,
    freeBlocks: desc.freeBlocks,
    freeInodes: desc.freeInodes,
    usedDirs: desc.usedDirs,
    flags: desc.flags,
    itableUnused: desc.itableUnused
  }));
  const regions: ExtResizeRegion[] = [];

  if (lastGroupAddedBlocks > 0) {
    const desc = mutableDescribe[oldLastGroup];
    if ((desc.flags & EXT_BG_BLOCK_UNINIT) !== 0) {
      throw growError('the last block group has an uninitialised block bitmap');
    }
    const bitmap = Buffer.from(readBlock(ctx, reader, desc.blockBitmap, 'last group block bitmap'));
    if (!verifyExtBlockBitmapChecksum(ctx, desc.raw, bitmap)) {
      throw growError('last group block bitmap checksum mismatch');
    }
    const oldValid = extGroupBlocks(ctx, oldLastGroup, oldBlocks);
    const newValid = extGroupBlocks(ctx, oldLastGroup, extendedLastEnd);
    const oldCountedFree = countFreeBits(bitmap, oldValid);
    if (oldCountedFree !== desc.freeBlocks) {
      throw growError(
        `last group free block count (${desc.freeBlocks}) does not match its bitmap (${oldCountedFree})`
      );
    }
    for (let local = oldValid; local < newValid; local++) setBitmapBit(bitmap, local, false);
    markBitmapEnd(bitmap, newValid);
    const newFree = countFreeBits(bitmap, newValid);
    lastGroupFreeDelta = newFree - desc.freeBlocks;
    desc.freeBlocks = newFree;
    setExtDescriptorFreeBlocks(ctx, desc.raw, newFree);
    setExtDescriptorBlockBitmapChecksum(ctx, desc.raw, bitmap);
    updateExtDescriptorChecksum(ctx, desc.raw, oldLastGroup);
    regions.push({ relativeOffset: desc.blockBitmap * ctx.blockSize, data: bitmap });
  }

  // Build descriptors and metadata for new groups.
  const newBuilds: NewGroupBuild[] = [];
  for (const group of newGroups) {
    const build = buildNewGroup(ctx, group, newBlocks, newGdtBlockCount, reservedGdtAfter);
    newBuilds.push(build);
    regions.push(...build.regions);
  }

  // Build the primary group descriptor table (all descriptors, new slots zeroed).
  const gdtBuffer = Buffer.alloc(newGdtBlockCount * ctx.blockSize);
  for (let group = 0; group < oldGroupCount; group++) {
    mutableDescribe[group].raw.copy(gdtBuffer, group * ctx.descSize);
  }
  for (let i = 0; i < newBuilds.length; i++) {
    const group = newGroups[i];
    newBuilds[i].descriptor.copy(gdtBuffer, group * ctx.descSize);
  }
  regions.push({
    relativeOffset: (ctx.layout.firstDataBlock + 1) * ctx.blockSize,
    data: gdtBuffer
  });

  // Reserved GDT backup blocks in new backup groups need to be referenced by
  // the primary reserved GDT blocks (the resize inode layout).
  if (newBackupGroups.length > 0 && reservedGdtAfter > 0) {
    const existingBackupCount = oldBackupGroups.length;
    const totalBackupCount = existingBackupCount + newBackupGroups.length;
    if (totalBackupCount > Math.floor(ctx.blockSize / 4)) {
      throw growError('too many backup groups for the reserved GDT pointer block');
    }
    for (let reserve = 0; reserve < reservedGdtAfter; reserve++) {
      const primaryReservedBlock =
        ctx.layout.firstDataBlock + 1 + newGdtBlockCount + reserve;
      const primary = Buffer.from(
        readBlock(ctx, reader, primaryReservedBlock, `reserved GDT block ${primaryReservedBlock}`)
      );
      for (let i = 0; i < existingBackupCount; i++) {
        const expected = primaryReservedBlock + oldBackupGroups[i] * ctx.layout.blocksPerGroup;
        if (primary.readUInt32LE(i * 4) !== expected) {
          throw growError('reserved GDT resize-inode mapping is inconsistent');
        }
      }
      for (let i = 0; i < newBackupGroups.length; i++) {
        const backupBlock = primaryReservedBlock + newBackupGroups[i] * ctx.layout.blocksPerGroup;
        primary.writeUInt32LE(backupBlock >>> 0, (existingBackupCount + i) * 4);
      }
      for (let i = totalBackupCount; i < Math.floor(ctx.blockSize / 4); i++) {
        primary.writeUInt32LE(0, i * 4);
      }
      regions.push({ relativeOffset: primaryReservedBlock * ctx.blockSize, data: primary });
    }
  }

  // Update the resize inode's i_blocks when reserved GDT blocks moved between
  // the resize inode and the descriptor table / new backup groups.
  const resizeInodeDeltaBlocks =
    -gdtBlocksAdded * (1 + oldBackupGroups.length) +
    newBackupGroups.length * reservedGdtAfter;
  if (resizeInodeDeltaBlocks !== 0) {
    const inodeRegion = planResizeInodeBlocksUpdate(
      ctx,
      reader,
      oldDescriptors[0],
      resizeInodeDeltaBlocks
    );
    if (inodeRegion) regions.push(inodeRegion);
  }

  // Updated superblock, its backups, and every backup GDT copy.
  const newFreeBlocks =
    oldFreeBlocks +
    lastGroupFreeDelta +
    newBuilds.reduce((sum, build) => sum + build.freeBlocks, 0);
  const newInodesCount = oldInodesCount + newGroups.length * ctx.layout.inodesPerGroup;
  const newFreeInodes = oldFreeInodes + newGroups.length * ctx.layout.inodesPerGroup;
  const newSuperblock = applyExtSuperblockChanges(ctx, ctx.superblock, {
    blocksCount: newBlocks,
    freeBlocks: newFreeBlocks,
    inodesCount: newInodesCount,
    freeInodes: newFreeInodes,
    reservedGdtBlocks: reservedGdtAfter
  });

  for (const group of [...oldBackupGroups, ...newBackupGroups]) {
    const start = extGroupStart(ctx, group);
    regions.push({
      relativeOffset: (start + 1) * ctx.blockSize,
      data: gdtBuffer
    });
    regions.push({
      relativeOffset: start * ctx.blockSize,
      data: buildExtBackupSuperblock(ctx, newSuperblock, group)
    });
  }

  // The primary superblock is written last: once it advertises the new size,
  // every descriptor, bitmap and backup copy is already in place.
  regions.push({ relativeOffset: ctx.superblockOffset, data: newSuperblock });

  return {
    oldBlocks,
    newBlocks,
    addedBlocks: newBlocks - oldBlocks,
    newTotalSectors: Math.floor((newBlocks * ctx.blockSize) / 512),
    newGroupCount,
    addedGroups: newGroups.length,
    lastGroupAddedBlocks,
    gdtBlocksAdded,
    regions
  };
}
