import { PartitionReader } from '../image-browse';
import { parseBootSector, readNtfsBitmap } from './ntfs';
import { detectFatType, readFat32UsedBlocks } from './fat32';
import { detectExfat, readExfatUsedBlocks } from './exfat';
import { parseXfsSuperblock, readXfsAgf, readXfsAllocBtree, xfsAgBaseByte, xfsAgLength } from './xfs';
import { isHfsPlusVolume, readHfsPlusUsedBlocks } from './hfsplus';
import { logger } from '../../utils/logger';

/**
 * Compute the set of block indices (0-based, `blockSize` each) within the first
 * `partitionSize` bytes of a partition whose clusters are *allocated* according
 * to the filesystem's allocation map (NTFS $Bitmap, FAT32 FAT, exFAT allocation
 * bitmap). Blocks that touch no allocated cluster are omitted, so callers can
 * skip reading them entirely (free space needs no backup).
 *
 * Returns null when the partition is not a readable volume of a supported
 * filesystem or its allocation map cannot be resolved; callers must then fall
 * back to a full capture.
 */
export function readUsedBlockIndexes(
  reader: PartitionReader,
  partitionSize: number,
  blockSize: number
): Set<number> | null {
  let bpb: Buffer;
  try {
    bpb = reader.read(0, 512);
  } catch (e) {
    logger.warn(`used-blocks: boot sector read failed: ${e instanceof Error ? e.message : e}`);
    return null;
  }
  const oem = bpb.length >= 11 ? bpb.toString('ascii', 3, 11) : '';
  logger.info(`used-blocks: boot sector OEM="${oem}" length=${bpb.length}`);
  if (bpb.length >= 11 && oem === 'NTFS    ') {
    return readNtfsUsedBlocks(reader, partitionSize, blockSize);
  }
  if (detectFatType(bpb) === 'FAT32') {
    return readFat32UsedBlocks(reader, partitionSize, blockSize);
  }
  if (detectExfat(bpb)) {
    return readExfatUsedBlocks(reader, partitionSize, blockSize);
  }
  if (bpb.length >= 4 && bpb.toString('ascii', 0, 4) === 'XFSB') {
    return readXfsUsedBlocks(reader, partitionSize, blockSize);
  }
  if (isHfsPlusVolume(reader)) {
    return readHfsPlusUsedBlocks(reader, partitionSize, blockSize);
  }
  const ext = readExtUsedBlocks(reader, partitionSize, blockSize);
  if (ext) return ext;
  logger.warn(`used-blocks: unrecognised filesystem (OEM="${oem}")`);
  return null;
}

/**
 * XFS: every block that is not covered by a free-space extent in the per-AG
 * by-block-number btrees is needed (metadata, inodes, file data). Any layout
 * or metadata problem returns null so the caller captures the whole partition.
 */
function readXfsUsedBlocks(
  reader: PartitionReader,
  partitionSize: number,
  blockSize: number
): Set<number> | null {
  try {
    if (blockSize <= 0) return null;
    const sb = parseXfsSuperblock(reader);
    if (sb.dblocks * sb.blocksize > partitionSize) {
      logger.warn('used-blocks: XFS filesystem is larger than its partition');
      return null;
    }
    const imageBlockCount = Math.ceil(partitionSize / blockSize);
    const used = new Set<number>();
    const markBytes = (start: number, end: number): void => {
      if (end <= start) return;
      const first = Math.floor(start / blockSize);
      const last = Math.min(imageBlockCount - 1, Math.ceil(end / blockSize) - 1);
      for (let b = first; b <= last; b++) used.add(b);
    };
    for (let agno = 0; agno < sb.agcount; agno++) {
      const { agf } = readXfsAgf(reader, sb, agno);
      const free = readXfsAllocBtree(reader, sb, agno, agf.bnoRoot, agf.bnoLevel - 1, 'bno');
      const agLength = xfsAgLength(sb, agno);
      const agBase = xfsAgBaseByte(sb, agno);
      let cursor = 0;
      for (const extent of free) {
        if (extent.count <= 0 || extent.start + extent.count > agLength || extent.start < cursor) {
          logger.warn(`used-blocks: invalid free-space extent in XFS AG ${agno}`);
          return null;
        }
        if (extent.start > cursor) {
          markBytes(agBase + cursor * sb.blocksize, agBase + extent.start * sb.blocksize);
        }
        cursor = extent.start + extent.count;
      }
      if (cursor < agLength) {
        markBytes(agBase + cursor * sb.blocksize, agBase + agLength * sb.blocksize);
      }
    }
    return used;
  } catch (e) {
    logger.warn(`used-blocks: XFS scan failed: ${e instanceof Error ? e.message : e}`);
    return null;
  }
}

/**
 * ext2/3/4: blocks touching an allocated filesystem block, from the per-group
 * block bitmaps. Returns null when the volume is not ext or a bitmap cannot be
 * read - the caller then captures everything, never less.
 */
function readExtUsedBlocks(
  reader: PartitionReader,
  partitionSize: number,
  blockSize: number
): Set<number> | null {
  let sb: Buffer;
  try {
    sb = reader.read(1024, 1024);
  } catch {
    return null;
  }
  // s_magic at 0x38 inside the superblock (which starts at byte 1024).
  if (sb.length < 0x6c || sb.readUInt16LE(0x38) !== 0xef53) return null;
  const incompat = sb.readUInt32LE(0x60);
  const roCompat = sb.readUInt32LE(0x64);
  // META_BG moves the descriptor table; bigalloc tracks clusters, not blocks.
  // Without parsing those layouts the bitmap cannot be trusted - capture all.
  if ((incompat & 0x10) !== 0 || (roCompat & 0x200) !== 0) return null;

  const fsBlockSize = 1024 << sb.readUInt32LE(0x18); // s_log_block_size
  const blocksPerGroup = sb.readUInt32LE(0x20);
  const is64Bit = (incompat & 0x80) !== 0;
  let blocksCount = sb.readUInt32LE(0x04); // s_blocks_count_lo
  let descSize = 32;
  if (is64Bit) {
    // s_blocks_count_hi is at 0x150; s_desc_size is at 0xFE.
    if (sb.length < 0x154) return null;
    blocksCount += sb.readUInt32LE(0x150) * 0x100000000;
    const declared = sb.readUInt16LE(0xfe);
    if (declared < 64 || declared > fsBlockSize) return null;
    descSize = declared;
  }
  if (fsBlockSize <= 0 || blocksPerGroup === 0) return null;

  // The descriptor table starts right after the superblock's block:
  // block 2 with 1 KiB blocks, block 1 otherwise.
  const firstDataBlock = fsBlockSize === 1024 ? 1 : 0;
  const groupCount = Math.ceil((blocksCount - firstDataBlock) / blocksPerGroup);
  const gdtOffset = (firstDataBlock + 1) * fsBlockSize;

  const imageBlockCount = Math.ceil(partitionSize / blockSize);
  const used = new Set<number>();
  const markBytes = (start: number, end: number): void => {
    if (end <= start) return;
    const first = Math.floor(start / blockSize);
    const last = Math.min(imageBlockCount - 1, Math.ceil(end / blockSize) - 1);
    for (let b = first; b <= last; b++) used.add(b);
  };

  for (let group = 0; group < groupCount; group++) {
    let desc: Buffer;
    try {
      desc = reader.read(gdtOffset + group * descSize, descSize);
    } catch {
      return null;
    }
    if (desc.length < 32) return null;
    const flags = desc.readUInt16LE(0x12); // bg_flags
    let bitmapBlock = desc.readUInt32LE(0x00); // bg_block_bitmap_lo
    if (descSize >= 64 && desc.length >= 0x28) {
      bitmapBlock += desc.readUInt32LE(0x20) * 0x100000000; // bg_block_bitmap_hi
    }
    const groupFirstBlock = group * blocksPerGroup;
    // EXT4_BG_BLOCK_UNINIT: the bitmap was never written, so it cannot be
    // trusted - treat the whole group as allocated (captures more, never less).
    if ((flags & 0x0004) !== 0 || bitmapBlock === 0) {
      markBytes(groupFirstBlock * fsBlockSize, (groupFirstBlock + blocksPerGroup) * fsBlockSize);
      continue;
    }
    let bitmap: Buffer;
    try {
      bitmap = reader.read(bitmapBlock * fsBlockSize, fsBlockSize);
    } catch {
      return null;
    }
    for (let byteIndex = 0; byteIndex * 8 < blocksPerGroup; byteIndex++) {
      const byte = bitmap[byteIndex];
      if (byte === undefined) {
        // Truncated bitmap: the rest of the group is unknown - capture it.
        markBytes(
          (groupFirstBlock + byteIndex * 8) * fsBlockSize,
          (groupFirstBlock + blocksPerGroup) * fsBlockSize
        );
        break;
      }
      if (byte === 0) continue;
      for (let bit = 0; bit < 8; bit++) {
        if ((byte & (1 << bit)) === 0) continue;
        const block = groupFirstBlock + byteIndex * 8 + bit;
        markBytes(block * fsBlockSize, (block + 1) * fsBlockSize);
      }
    }
  }
  return used;
}

/** NTFS: blocks touching an allocated cluster per the $Bitmap. */
function readNtfsUsedBlocks(
  reader: PartitionReader,
  partitionSize: number,
  blockSize: number
): Set<number> | null {
  let layout;
  try {
    layout = parseBootSector(reader);
  } catch (e) {
    logger.warn(`used-blocks: NTFS boot sector parse failed: ${e instanceof Error ? e.message : e}`);
    return null;
  }
  let bitmap;
  try {
    bitmap = readNtfsBitmap(reader, layout);
  } catch (e) {
    logger.warn(`used-blocks: NTFS $Bitmap read failed: ${e instanceof Error ? e.message : e}`);
    return null;
  }
  const { clusterSize, totalClusters, bitmapBytes } = bitmap;
  if (clusterSize <= 0 || blockSize <= 0) {
    return null;
  }
  // Prefer the boot-sector volume size when $Bitmap claims fewer clusters
  // (truncated bitmap) so high clusters are scanned and the out-of-range
  // bits below mark them allocated instead of silently dropping them.
  let scanTo = totalClusters;
  try {
    const bpb = reader.read(0, 512);
    const totalSectors = Number(bpb.readBigUInt64LE(0x28));
    const spc = bpb.readUInt8(0x0d);
    if (totalSectors > 0 && spc > 0) {
      scanTo = Math.max(scanTo, Math.floor(totalSectors / spc));
    }
  } catch {
    // keep $Bitmap-derived totalClusters
  }

  const used = new Set<number>();
  const blockCount = Math.ceil(partitionSize / blockSize);
  for (let b = 0; b < blockCount; b++) {
    const start = b * blockSize;
    const end = Math.min((b + 1) * blockSize, partitionSize);
    const clusterStart = Math.floor(start / clusterSize);
    const clusterEnd = Math.min(Math.ceil(end / clusterSize), scanTo);
    if (clusterStart >= scanTo) {
      continue;
    }
    let touched = false;
    for (let c = clusterStart; c < clusterEnd; c++) {
      const byteIndex = c >> 3;
      // Bits past a short/truncated $Bitmap are unknown — capture those
      // blocks rather than silently dropping them (browse would 404 later).
      if (byteIndex >= bitmapBytes.length || (bitmapBytes[byteIndex] & (1 << (c & 7))) !== 0) {
        touched = true;
        break;
      }
    }
    if (touched) {
      used.add(b);
    }
  }
  return used;
}