import { PartitionReader } from '../image-browse';

/**
 * Read-only ext2/ext3/ext4 filesystem reader for browsing and extracting files
 * from backup images.
 *
 * Supported: 1 KiB - 64 KiB blocks, 128+ byte inodes, 32/64-byte group
 * descriptors (including 64-bit block numbers), ext4 extent trees, classic
 * ext2/3 direct + single/double/triple indirect block maps, sparse files
 * (holes and unwritten extents), linear and htree directories (directory
 * blocks are scanned linearly; htree index blocks carry no real entries) and
 * extra inode timestamps.
 *
 * Deliberately not handled here: journal replay (a volume needing recovery is
 * read as-is), fscrypt-encrypted files, inline_data inodes, extents with
 * unsupported layout features, and metadata checksum verification. Anything
 * that cannot be parsed fails with an error so callers fall back to raw
 * capture/restore instead of trusting guessed metadata.
 */

export type ExtVersion = 'ext2' | 'ext3' | 'ext4';

export const EXT_SUPERBLOCK_OFFSET = 1024;
const EXT_MAGIC = 0xef53;

const EXT4_FEATURE_COMPAT_HAS_JOURNAL = 0x0004;

// Incompat feature bits. Unknown bits make a volume unreadable by design:
// Linux itself refuses unknown incompat features, and we must not guess at a
// layout we do not understand.
const INCOMPAT_COMPRESSION = 0x0001;
const INCOMPAT_FILETYPE = 0x0002;
const INCOMPAT_RECOVER = 0x0004;
const INCOMPAT_JOURNAL_DEV = 0x0008;
const INCOMPAT_META_BG = 0x0010;
const INCOMPAT_EXTENTS = 0x0040;
const INCOMPAT_64BIT = 0x0080;
const INCOMPAT_MMP = 0x0100;
const INCOMPAT_FLEX_BG = 0x0200;
const INCOMPAT_EA_INODE = 0x0400;
const INCOMPAT_DIRDATA = 0x1000;
const INCOMPAT_CSUM_SEED = 0x2000;
const INCOMPAT_LARGEDIR = 0x4000;
const INCOMPAT_INLINE_DATA = 0x8000;
const INCOMPAT_ENCRYPT = 0x10000;
const INCOMPAT_CASEFOLD = 0x20000;

const UNSUPPORTED_INCOMPAT =
  INCOMPAT_COMPRESSION | INCOMPAT_JOURNAL_DEV | INCOMPAT_META_BG | INCOMPAT_DIRDATA;
const SUPPORTED_INCOMPAT =
  INCOMPAT_FILETYPE |
  INCOMPAT_RECOVER |
  INCOMPAT_EXTENTS |
  INCOMPAT_64BIT |
  INCOMPAT_MMP |
  INCOMPAT_FLEX_BG |
  INCOMPAT_EA_INODE |
  INCOMPAT_CSUM_SEED |
  INCOMPAT_LARGEDIR |
  INCOMPAT_INLINE_DATA |
  INCOMPAT_ENCRYPT |
  INCOMPAT_CASEFOLD;

// Read-only-compatible feature bits that change how data blocks are mapped.
const RO_COMPAT_BIGALLOC = 0x0200;

const RO_COMPAT_HUGE_FILE = 0x0008;
const RO_COMPAT_GDT_CSUM = 0x0010;
const RO_COMPAT_DIR_NLINK = 0x0020;
const RO_COMPAT_EXTRA_ISIZE = 0x0040;
const RO_COMPAT_QUOTA = 0x0100;
const RO_COMPAT_METADATA_CSUM = 0x0400;
const RO_COMPAT_PROJECT = 0x2000;
const RO_COMPAT_VERITY = 0x8000;

const EXT4_EXT_MAGIC = 0xf30a;
const EXT4_EXTENTS_FL = 0x00080000;
const EXT4_ENCRYPT_FL = 0x00000800;
const EXT4_INLINE_DATA_FL = 0x10000000;

const S_IFMT = 0xf000;
const S_IFDIR = 0x4000;
const S_IFREG = 0x8000;
const S_IFLNK = 0xa000;

export const EXT_ROOT_INODE = 2;
export const EXT_STREAM_CHUNK_BYTES = 8 * 1024 * 1024;

export interface ExtLayout {
  version: ExtVersion;
  blockSize: number;
  inodeSize: number;
  inodesCount: number;
  blocksCount: number;
  blocksPerGroup: number;
  inodesPerGroup: number;
  firstDataBlock: number;
  groupCount: number;
  descSize: number;
  gdtOffset: number;
  is64Bit: boolean;
  featureCompat: number;
  featureIncompat: number;
  featureRoCompat: number;
}

export interface ExtInode {
  inodeNumber: number;
  mode: number;
  size: number;
  /** Modification time as Windows FILETIME (100 ns since 1601) for display. */
  mtimeT100ns: number;
  /** Modification time as Unix seconds for extraction timestamps. */
  mtimeUnixSeconds: number;
  flags: number;
  kind: 'file' | 'dir' | 'symlink' | 'other';
  /** fscrypt-encrypted contents (cannot be read without keys). */
  encrypted: boolean;
  /** Data stored in the inode / xattrs — not supported. */
  inlineData: boolean;
  /** Raw 60-byte i_block area (direct pointers or the extent tree root). */
  blockArea: Buffer;
}

export interface ExtDirRecord {
  inode: number;
  name: string;
  /** ext4 directory entry file type (0 unknown, 1 regular, 2 directory, 7 symlink). */
  fileType: number;
}

interface ExtDataRun {
  logicalBlock: number;
  length: number;
  /** Physical block for data runs; meaningless for unwritten extents. */
  physicalBlock: number;
  unwritten: boolean;
}

function extError(message: string): Error {
  return new Error(`ext filesystem: ${message}`);
}

function hasExtMagic(reader: PartitionReader): boolean {
  try {
    const sb = reader.read(EXT_SUPERBLOCK_OFFSET, 0x3a);
    return sb.length >= 0x3a && sb.readUInt16LE(0x38) === EXT_MAGIC;
  } catch {
    return false;
  }
}

/** True when the reader's bytes at the ext superblock offset look like an ext volume. */
export function isExtVolume(reader: PartitionReader): boolean {
  return hasExtMagic(reader);
}

/**
 * Parse and validate the ext2/3/4 superblock and its layout constants.
 * Throws when the volume is not ext or uses a feature this reader cannot
 * safely interpret.
 */
export function parseExtSuperblock(reader: PartitionReader): ExtLayout {
  const sb = reader.read(EXT_SUPERBLOCK_OFFSET, 1024);
  if (sb.length < 0x160) throw extError('superblock is truncated');
  if (sb.readUInt16LE(0x38) !== EXT_MAGIC) throw extError('bad superblock magic');

  const logBlockSize = sb.readUInt32LE(0x18);
  if (logBlockSize > 6) throw extError(`unsupported block size exponent ${logBlockSize}`);
  const blockSize = 1024 << logBlockSize;

  const featureCompat = sb.readUInt32LE(0x5c) >>> 0;
  const featureIncompat = sb.readUInt32LE(0x60) >>> 0;
  const featureRoCompat = sb.readUInt32LE(0x64) >>> 0;

  if (featureIncompat & UNSUPPORTED_INCOMPAT) {
    throw extError(
      `unsupported incompatible features (0x${(featureIncompat & UNSUPPORTED_INCOMPAT).toString(16)})`
    );
  }
  if (featureIncompat & ~(SUPPORTED_INCOMPAT | UNSUPPORTED_INCOMPAT)) {
    throw extError(`unknown incompatible features (0x${featureIncompat.toString(16)})`);
  }
  if (featureRoCompat & RO_COMPAT_BIGALLOC) {
    throw extError('bigalloc volumes are not supported');
  }

  const revLevel = sb.readUInt32LE(0x4c);
  let inodeSize = 128;
  if (revLevel >= 1) {
    inodeSize = sb.readUInt16LE(0x58);
    if (inodeSize < 128 || inodeSize > blockSize || (inodeSize & (inodeSize - 1)) !== 0) {
      throw extError(`invalid inode size ${inodeSize}`);
    }
  }

  const inodesCount = sb.readUInt32LE(0x00);
  const blocksPerGroup = sb.readUInt32LE(0x20);
  const inodesPerGroup = sb.readUInt32LE(0x28);
  const firstDataBlock = sb.readUInt32LE(0x14);
  const is64Bit = (featureIncompat & INCOMPAT_64BIT) !== 0;

  let blocksCount = sb.readUInt32LE(0x04);
  if (is64Bit) {
    blocksCount += sb.readUInt32LE(0x150) * 4294967296;
  }
  if (
    !Number.isSafeInteger(blocksCount) ||
    !Number.isSafeInteger(inodesCount) ||
    blocksCount <= 0 ||
    inodesCount <= 0 ||
    blocksPerGroup === 0 ||
    inodesPerGroup === 0
  ) {
    throw extError('invalid volume geometry');
  }
  if (firstDataBlock > 1) throw extError(`invalid first data block ${firstDataBlock}`);
  if (blocksCount * blockSize > reader.size) {
    throw extError('filesystem is larger than its partition');
  }

  let descSize = 32;
  if (is64Bit) {
    const declared = sb.readUInt16LE(0xfe);
    if (declared < 64 || declared > blockSize) {
      throw extError(`invalid 64-bit group descriptor size ${declared}`);
    }
    descSize = declared;
  }
  // Group 0 starts at s_first_data_block, so the 1 KiB block layout's boot
  // block 0 does not count towards the last group.
  const groupCount = Math.ceil((blocksCount - firstDataBlock) / blocksPerGroup);
  if (groupCount <= 0 || groupCount > 4294967296) throw extError('invalid block group count');
  if (Math.ceil(inodesCount / inodesPerGroup) > groupCount) {
    throw extError('inode groups exceed block groups');
  }
  const gdtOffset = (firstDataBlock + 1) * blockSize;
  if (gdtOffset + groupCount * descSize > blocksCount * blockSize) {
    throw extError('group descriptor table lies outside the filesystem');
  }

  return {
    version: detectExtVersion(featureCompat, featureIncompat, featureRoCompat),
    blockSize,
    inodeSize,
    inodesCount,
    blocksCount,
    blocksPerGroup,
    inodesPerGroup,
    firstDataBlock,
    groupCount,
    descSize,
    gdtOffset,
    is64Bit,
    featureCompat,
    featureIncompat,
    featureRoCompat
  };
}

function detectExtVersion(compat: number, incompat: number, roCompat: number): ExtVersion {
  const ext4Incompat =
    INCOMPAT_EXTENTS |
    INCOMPAT_64BIT |
    INCOMPAT_MMP |
    INCOMPAT_FLEX_BG |
    INCOMPAT_EA_INODE |
    INCOMPAT_CSUM_SEED |
    INCOMPAT_LARGEDIR |
    INCOMPAT_INLINE_DATA |
    INCOMPAT_ENCRYPT |
    INCOMPAT_CASEFOLD;
  const ext4RoCompat =
    RO_COMPAT_HUGE_FILE |
    RO_COMPAT_GDT_CSUM |
    RO_COMPAT_DIR_NLINK |
    RO_COMPAT_EXTRA_ISIZE |
    RO_COMPAT_QUOTA |
    RO_COMPAT_METADATA_CSUM |
    RO_COMPAT_PROJECT |
    RO_COMPAT_VERITY;
  if ((incompat & ext4Incompat) !== 0 || (roCompat & ext4RoCompat) !== 0) return 'ext4';
  if ((compat & EXT4_FEATURE_COMPAT_HAS_JOURNAL) !== 0) return 'ext3';
  return 'ext2';
}

interface ExtGroupDescriptor {
  blockBitmap: number;
  inodeBitmap: number;
  inodeTable: number;
}

function readGroupDescriptor(reader: PartitionReader, layout: ExtLayout, group: number): ExtGroupDescriptor {
  if (group < 0 || group >= layout.groupCount) throw extError(`block group ${group} out of range`);
  const offset = layout.gdtOffset + group * layout.descSize;
  const raw = reader.read(offset, layout.descSize);
  if (raw.length < 32) throw extError(`group ${group} descriptor is truncated`);
  let blockBitmap = raw.readUInt32LE(0x00);
  let inodeBitmap = raw.readUInt32LE(0x04);
  let inodeTable = raw.readUInt32LE(0x08);
  if (layout.descSize >= 64 && raw.length >= 0x2c) {
    blockBitmap += raw.readUInt32LE(0x20) * 4294967296;
    inodeBitmap += raw.readUInt32LE(0x24) * 4294967296;
    inodeTable += raw.readUInt32LE(0x28) * 4294967296;
  }
  if (
    !Number.isSafeInteger(inodeTable) ||
    inodeTable <= 0 ||
    inodeTable >= layout.blocksCount ||
    !Number.isSafeInteger(blockBitmap) ||
    !Number.isSafeInteger(inodeBitmap)
  ) {
    throw extError(`group ${group} descriptor points outside the volume`);
  }
  return { blockBitmap, inodeBitmap, inodeTable };
}

function decodeExtTimestamp(raw: Buffer, layout: ExtLayout, loOffset: number, extraOffset: number): {
  seconds: number;
  nanoseconds: number;
} {
  const lo = raw.readInt32LE(loOffset);
  let epoch = 0;
  let nanoseconds = 0;
  if (layout.inodeSize > 128 && raw.length >= 0x80 + 4) {
    const extraIsize = raw.readUInt16LE(0x80);
    // Field at `extraOffset` must fit within 128 + i_extra_isize.
    if (extraOffset + 4 <= 0x80 + extraIsize && extraOffset + 4 <= raw.length) {
      const extra = raw.readUInt32LE(extraOffset) >>> 0;
      epoch = extra & 0x3;
      nanoseconds = (extra >>> 2) & 0x3fffffff;
    }
  }
  // Same formula as Linux ext4_decode_extra_time: the low 32 bits are signed
  // and the epoch bits add 2^32 increments (handles dates after 2038).
  const seconds = lo + (epoch ? epoch * 4294967296 : 0);
  return { seconds, nanoseconds };
}

function unixToFiletime(seconds: number, nanoseconds: number): number {
  return (seconds + 11644473600) * 1e7 + Math.floor(nanoseconds / 100);
}

/** Read and parse one inode from the inode table. */
export function readExtInode(reader: PartitionReader, layout: ExtLayout, inodeNumber: number): ExtInode {
  if (!Number.isInteger(inodeNumber) || inodeNumber < 1 || inodeNumber > layout.inodesCount) {
    throw extError(`inode ${inodeNumber} out of range`);
  }
  const group = Math.floor((inodeNumber - 1) / layout.inodesPerGroup);
  const index = (inodeNumber - 1) % layout.inodesPerGroup;
  const desc = readGroupDescriptor(reader, layout, group);
  const offset = desc.inodeTable * layout.blockSize + index * layout.inodeSize;
  if (offset + layout.inodeSize > layout.blocksCount * layout.blockSize || offset + layout.inodeSize > reader.size) {
    throw extError(`inode ${inodeNumber} lies outside the volume`);
  }
  const raw = reader.read(offset, layout.inodeSize);
  if (raw.length < layout.inodeSize) throw extError(`inode ${inodeNumber} is truncated`);

  const mode = raw.readUInt16LE(0x00);
  const type = mode & S_IFMT;
  const kind: ExtInode['kind'] =
    type === S_IFDIR ? 'dir' : type === S_IFREG ? 'file' : type === S_IFLNK ? 'symlink' : 'other';
  const sizeLo = raw.readUInt32LE(0x04);
  const sizeHi = raw.readUInt32LE(0x6c);
  const useHi = kind === 'file' || (kind === 'dir' && (layout.featureIncompat & INCOMPAT_LARGEDIR) !== 0);
  const size = useHi ? sizeLo + sizeHi * 4294967296 : sizeLo;
  if (!Number.isSafeInteger(size) || size < 0) throw extError(`inode ${inodeNumber} has an invalid size`);
  if (size > layout.blocksCount * layout.blockSize) {
    throw extError(`inode ${inodeNumber} size exceeds the volume`);
  }
  const flags = raw.readUInt32LE(0x20) >>> 0;
  const mtime = decodeExtTimestamp(raw, layout, 0x10, 0x88);

  return {
    inodeNumber,
    mode,
    size,
    mtimeUnixSeconds: mtime.seconds,
    mtimeT100ns: unixToFiletime(mtime.seconds, mtime.nanoseconds),
    flags,
    kind,
    encrypted: (flags & EXT4_ENCRYPT_FL) !== 0,
    inlineData: (flags & EXT4_INLINE_DATA_FL) !== 0,
    blockArea: Buffer.from(raw.subarray(0x28, 0x28 + 60))
  };
}

function collectExtentRuns(
  reader: PartitionReader,
  layout: ExtLayout,
  inode: ExtInode,
  treeBlocks?: number[]
): ExtDataRun[] {
  const runs: ExtDataRun[] = [];
  const visited = new Set<number>();
  let totalEntries = 0;

  const visit = (buf: Buffer, expectedDepth: number | null, where: string): void => {
    if (buf.length < 12) throw extError(`extent tree ${where} is truncated`);
    if (buf.readUInt16LE(0x00) !== EXT4_EXT_MAGIC) throw extError(`extent tree ${where} has bad magic`);
    const entries = buf.readUInt16LE(0x02);
    const max = buf.readUInt16LE(0x04);
    const depth = buf.readUInt16LE(0x06);
    if (entries > max) throw extError(`extent tree ${where} entries exceed maximum`);
    if (12 + entries * 12 > buf.length) throw extError(`extent tree ${where} overruns its block`);
    if (expectedDepth !== null && depth !== expectedDepth) {
      throw extError(`extent tree ${where} depth ${depth} does not match parent`);
    }
    totalEntries += entries;
    if (totalEntries > 1_000_000) throw extError('extent tree is unreasonably large');
    if (depth === 0) {
      for (let i = 0; i < entries; i++) {
        const o = 12 + i * 12;
        const logicalBlock = buf.readUInt32LE(o);
        const rawLen = buf.readUInt16LE(o + 4);
        const hi = buf.readUInt16LE(o + 6);
        const lo = buf.readUInt32LE(o + 8);
        if (rawLen === 0) throw extError(`extent entry at ${where} has zero length`);
        const unwritten = rawLen > 32768;
        const length = unwritten ? rawLen - 32768 : rawLen;
        if (length <= 0) throw extError(`extent entry at ${where} has invalid length`);
        const physicalBlock = hi * 4294967296 + lo;
        if (!unwritten) {
          if (
            !Number.isSafeInteger(physicalBlock) ||
            physicalBlock <= 0 ||
            physicalBlock + length > layout.blocksCount
          ) {
            throw extError(`extent at logical block ${logicalBlock} points outside the volume`);
          }
        }
        runs.push({ logicalBlock, length, physicalBlock, unwritten });
      }
      return;
    }
    if (depth > 8) throw extError('extent tree is too deep');
    for (let i = 0; i < entries; i++) {
      const o = 12 + i * 12;
      const lo = buf.readUInt32LE(o + 4);
      const hi = buf.readUInt16LE(o + 8);
      const child = hi * 4294967296 + lo;
      if (!Number.isSafeInteger(child) || child <= 0 || child >= layout.blocksCount) {
        throw extError(`extent index at ${where} points outside the volume`);
      }
      if (visited.has(child)) throw extError('extent tree loops');
      visited.add(child);
      treeBlocks?.push(child);
      const childBuf = reader.read(child * layout.blockSize, layout.blockSize);
      if (childBuf.length < layout.blockSize) throw extError(`extent block ${child} is truncated`);
      visit(childBuf, depth - 1, `block ${child}`);
    }
  };

  visit(inode.blockArea, null, 'root');
  return normalizeRuns(runs, layout);
}

function collectIndirectRuns(
  reader: PartitionReader,
  layout: ExtLayout,
  inode: ExtInode,
  metadataBlocks?: number[]
): ExtDataRun[] {
  const ptrs = Math.floor(layout.blockSize / 4);
  if (ptrs <= 1) throw extError('block size is too small for indirect blocks');
  const runs: ExtDataRun[] = [];
  const pushRun = (logicalBlock: number, physicalBlock: number): void => {
    if (physicalBlock === 0) return; // sparse hole
    if (physicalBlock >= layout.blocksCount) {
      throw extError(`indirect block pointer ${physicalBlock} points outside the volume`);
    }
    const last = runs[runs.length - 1];
    if (
      last &&
      last.logicalBlock + last.length === logicalBlock &&
      last.physicalBlock + last.length === physicalBlock
    ) {
      last.length++;
      return;
    }
    runs.push({ logicalBlock, length: 1, physicalBlock, unwritten: false });
  };
  const walk = (block: number, level: number, baseLogical: number, depthBudget: number): void => {
    if (block === 0) return;
    if (depthBudget <= 0) throw extError('indirect block tree is too deep');
    if (block >= layout.blocksCount) throw extError(`indirect block ${block} points outside the volume`);
    metadataBlocks?.push(block);
    const buf = reader.read(block * layout.blockSize, layout.blockSize);
    if (buf.length < layout.blockSize) throw extError(`indirect block ${block} is truncated`);
    for (let i = 0; i < ptrs; i++) {
      const ptr = buf.readUInt32LE(i * 4);
      if (ptr === 0) continue;
      if (level === 1) {
        pushRun(baseLogical + i, ptr);
      } else {
        walk(ptr, level - 1, baseLogical + i * Math.pow(ptrs, level - 1), depthBudget - 1);
      }
    }
  };

  for (let i = 0; i < 12; i++) pushRun(i, inode.blockArea.readUInt32LE(i * 4));
  walk(inode.blockArea.readUInt32LE(12 * 4), 1, 12, 4);
  walk(inode.blockArea.readUInt32LE(13 * 4), 2, 12 + ptrs, 4);
  walk(inode.blockArea.readUInt32LE(14 * 4), 3, 12 + ptrs + ptrs * ptrs, 4);
  return normalizeRuns(runs, layout);
}

function normalizeRuns(runs: ExtDataRun[], layout: ExtLayout): ExtDataRun[] {
  runs.sort((a, b) => a.logicalBlock - b.logicalBlock);
  let previousEnd = 0;
  for (const run of runs) {
    if (!Number.isSafeInteger(run.logicalBlock) || run.logicalBlock < previousEnd) {
      throw extError('data extent runs overlap or are out of order');
    }
    if (run.logicalBlock + run.length > layout.blocksCount) {
      throw extError('data extent extends beyond the volume');
    }
    previousEnd = run.logicalBlock + run.length;
  }
  // Merge adjacent runs that map contiguous physical blocks.
  const merged: ExtDataRun[] = [];
  for (const run of runs) {
    const last = merged[merged.length - 1];
    if (
      last &&
      last.unwritten === run.unwritten &&
      last.logicalBlock + last.length === run.logicalBlock &&
      (last.unwritten || last.physicalBlock + last.length === run.physicalBlock)
    ) {
      last.length += run.length;
    } else {
      merged.push({ ...run });
    }
  }
  return merged;
}

function collectRuns(reader: PartitionReader, layout: ExtLayout, inode: ExtInode): ExtDataRun[] {
  if (inode.inlineData) throw extError(`inode ${inode.inodeNumber} uses inline_data, which is not supported`);
  if (inode.encrypted) {
    throw extError(`inode ${inode.inodeNumber} is encrypted (fscrypt) and cannot be read without its key`);
  }
  if (inode.size === 0) return [];
  if ((inode.flags & EXT4_EXTENTS_FL) !== 0) return collectExtentRuns(reader, layout, inode);
  return collectIndirectRuns(reader, layout, inode);
}

/**
 * Every filesystem block an inode's data fork references: data blocks (both
 * written and unwritten extents) plus the indirect/extent-tree blocks that
 * locate them. Used by the allocation-map consistency checker; not for data
 * reading. Inline-data inodes and fast symlinks own no external blocks.
 */
export function collectExtInodeBlocks(
  reader: PartitionReader,
  layout: ExtLayout,
  inode: ExtInode
): number[] {
  const blocks = new Set<number>();
  if (inode.inlineData) return [];
  const extents = (inode.flags & EXT4_EXTENTS_FL) !== 0;
  if (inode.kind === 'symlink' && !extents && inode.size <= 60) return [];
  if (inode.size === 0) return [];
  const treeBlocks: number[] = [];
  const runs = extents
    ? collectExtentRuns(reader, layout, inode, treeBlocks)
    : collectIndirectRuns(reader, layout, inode, treeBlocks);
  for (const block of treeBlocks) blocks.add(block);
  for (const run of runs) {
    // Unwritten extents normally carry a real physical block. A synthetic
    // zero unit started at block zero carries none; skip it rather than
    // claiming the boot/superblock area.
    for (let offset = 0; offset < run.length; offset++) {
      const block = run.physicalBlock + offset;
      if (!run.unwritten || block > 0) blocks.add(block);
    }
  }
  return [...blocks];
}

function spanBytes(startBlock: number, blockCount: number, blockSize: number, size: number): number {
  if (blockCount <= 0) return 0;
  const start = startBlock * blockSize;
  if (start >= size) return 0;
  const end = Math.min(size, (startBlock + blockCount) * blockSize);
  return Math.max(0, end - start);
}

function emitZeros(emit: (chunk: Buffer) => void, bytes: number, zeroChunk: Buffer): void {
  let remaining = bytes;
  while (remaining > 0) {
    const n = Math.min(remaining, zeroChunk.length);
    emit(zeroChunk.subarray(0, n));
    remaining -= n;
  }
}

/** Stream an inode's data bytes in logical order (holes and unwritten extents emit zeros). */
function forEachExtDataChunk(
  reader: PartitionReader,
  layout: ExtLayout,
  inode: ExtInode,
  emit: (chunk: Buffer) => void,
  chunkBytes = EXT_STREAM_CHUNK_BYTES
): void {
  if (!Number.isFinite(chunkBytes) || chunkBytes <= 0) throw extError('invalid chunk size');
  if (!inode.encrypted && !inode.inlineData && inode.kind === 'symlink' && inode.size <= 60 && inode.blockArea.length >= inode.size) {
    // Fast symlinks keep their target inline in i_block; nothing to read from blocks.
    emit(inode.blockArea.subarray(0, inode.size));
    return;
  }
  const runs = collectRuns(reader, layout, inode);
  if (inode.size === 0) return;
  const blocks = Math.ceil(inode.size / layout.blockSize);
  const zeroChunk = Buffer.alloc(Math.min(chunkBytes, 64 * 1024));
  let logical = 0;
  for (const run of runs) {
    if (run.logicalBlock >= blocks) break;
    if (run.logicalBlock > logical) {
      const gapBlocks = Math.min(run.logicalBlock, blocks) - logical;
      emitZeros(emit, spanBytes(logical, gapBlocks, layout.blockSize, inode.size), zeroChunk);
    }
    const runBlocks = Math.min(run.length, blocks - run.logicalBlock);
    const bytes = spanBytes(run.logicalBlock, runBlocks, layout.blockSize, inode.size);
    if (run.unwritten) {
      emitZeros(emit, bytes, zeroChunk);
    } else {
      const base = run.physicalBlock * layout.blockSize;
      let offset = 0;
      while (offset < bytes) {
        const n = Math.min(chunkBytes, bytes - offset);
        const data = reader.read(base + offset, n);
        if (data.length < n) throw extError(`file data extends past the end of the partition`);
        emit(data);
        offset += n;
      }
    }
    logical = run.logicalBlock + runBlocks;
  }
  if (logical < blocks) {
    emitZeros(emit, spanBytes(logical, blocks - logical, layout.blockSize, inode.size), zeroChunk);
  }
}

/** Collect an inode's whole contents into one buffer (regular files and directories). */
function readExtContent(reader: PartitionReader, layout: ExtLayout, inode: ExtInode): Buffer {
  if (inode.inlineData) throw extError(`inode ${inode.inodeNumber} uses inline_data, which is not supported`);
  if (inode.encrypted) {
    throw extError(`inode ${inode.inodeNumber} is encrypted (fscrypt) and cannot be read without its key`);
  }
  const chunks: Buffer[] = [];
  forEachExtDataChunk(reader, layout, inode, (chunk) => chunks.push(Buffer.from(chunk)));
  return Buffer.concat(chunks);
}

/** Read a regular file's whole contents. */
export function readExtFileData(reader: PartitionReader, layout: ExtLayout, inode: ExtInode): Buffer {
  if (inode.kind !== 'file') throw extError(`inode ${inode.inodeNumber} is not a regular file`);
  return readExtContent(reader, layout, inode);
}

/** Stream a regular file's bytes in order, in pieces of at most `chunkBytes`. */
export function forEachExtFileChunk(
  reader: PartitionReader,
  layout: ExtLayout,
  inode: ExtInode,
  emit: (chunk: Buffer) => void,
  chunkBytes = EXT_STREAM_CHUNK_BYTES
): void {
  if (inode.kind !== 'file') throw extError(`inode ${inode.inodeNumber} is not a regular file`);
  forEachExtDataChunk(reader, layout, inode, emit, chunkBytes);
}

/**
 * Parse ext directory entries from one directory block (or a whole small
 * directory). A record length of 0 or a record crossing the block boundary is
 * treated as corruption; checksum fields are ignored.
 */
export function parseExtDirEntries(data: Buffer): ExtDirRecord[] {
  const entries: ExtDirRecord[] = [];
  let offset = 0;
  while (offset + 8 <= data.length) {
    const inode = data.readUInt32LE(offset);
    const recLen = data.readUInt16LE(offset + 4);
    if (recLen < 8 || recLen % 4 !== 0 || offset + recLen > data.length) {
      throw extError(`corrupt directory entry (rec_len ${recLen} at offset ${offset})`);
    }
    const nameLen = data[offset + 6];
    const fileType = data[offset + 7];
    if (nameLen > recLen - 8) throw extError('corrupt directory entry (name length exceeds record)');
    if (inode !== 0 && nameLen > 0) {
      const name = data.toString('utf8', offset + 8, offset + 8 + nameLen);
      if (name !== '.' && name !== '..') entries.push({ inode, name, fileType });
    }
    offset += recLen;
  }
  if (offset !== data.length) throw extError('corrupt directory: trailing bytes after last entry');
  return entries;
}

/**
 * List a directory inode's entries (excluding `.` and `..`). Each filesystem
 * block is parsed on its own because directory records never span blocks;
 * this keeps memory bounded even for large directories and handles htree
 * directories, whose index blocks contain only a zero-inode placeholder.
 */
export function readExtDirectoryEntries(
  reader: PartitionReader,
  layout: ExtLayout,
  dirInode: ExtInode
): ExtDirRecord[] {
  if (dirInode.kind !== 'dir') throw extError(`inode ${dirInode.inodeNumber} is not a directory`);
  const runs = collectRuns(reader, layout, dirInode);
  if (dirInode.size === 0) return [];
  const blocks = Math.ceil(dirInode.size / layout.blockSize);
  const entries: ExtDirRecord[] = [];
  let runIndex = 0;
  for (let logical = 0; logical < blocks; logical++) {
    while (runIndex < runs.length && runs[runIndex].logicalBlock + runs[runIndex].length <= logical) runIndex++;
    const run = runs[runIndex];
    if (!run || logical < run.logicalBlock || run.unwritten) {
      throw extError(`directory inode ${dirInode.inodeNumber} has a hole or unwritten block at ${logical}`);
    }
    const physical = run.physicalBlock + (logical - run.logicalBlock);
    const offsetInFile = logical * layout.blockSize;
    const length = Math.min(layout.blockSize, dirInode.size - offsetInFile);
    const block = reader.read(physical * layout.blockSize, length);
    if (block.length < length) throw extError(`directory block ${physical} is truncated`);
    entries.push(...parseExtDirEntries(block));
  }
  return entries;
}
