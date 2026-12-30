import type { PartitionReader } from '../image-browse';
import { EXT_SUPERBLOCK_OFFSET, parseExtSuperblock, type ExtLayout } from './ext';

/**
 * Shared ext2/ext3/ext4 resize primitives: superblock/group-descriptor
 * checksums, geometry helpers and backup-superblock layout. Both the grow and
 * shrink planners use these so the checksum and layout rules live in one
 * place. Everything here is read-only against the source except for the raw
 * buffer helpers the planners use to build patch regions.
 */

export const EXT_COMPAT_RESIZE_INODE = 0x0010;
export const EXT_COMPAT_SPARSE_SUPER2 = 0x0200;
export const EXT_RO_COMPAT_SPARSE_SUPER = 0x0001;
export const EXT_RO_COMPAT_GDT_CSUM = 0x0010;
export const EXT_RO_COMPAT_METADATA_CSUM = 0x0400;
export const EXT_INCOMPAT_RECOVER = 0x0004;
export const EXT_INCOMPAT_CSUM_SEED = 0x2000;
export const EXT_BG_INODE_UNINIT = 0x0001;
export const EXT_BG_BLOCK_UNINIT = 0x0002;
export const EXT_BG_INODE_ZEROED = 0x0004;

const EXT_VALID_FS = 0x0001;
const EXT_DESC_CSUM_OFFSET = 0x1e;

export class ExtResizeUnsupportedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ExtResizeUnsupportedError';
  }
}

export interface ExtResizeRegion {
  relativeOffset: number;
  data: Buffer;
}

export interface ExtResizeContext {
  layout: ExtLayout;
  /** Primary superblock bytes (the 1024-byte structure starting at offset 1024). */
  superblock: Buffer;
  superblockOffset: number;
  blockSize: number;
  descSize: number;
  descPerBlock: number;
  /** Number of group-descriptor blocks in the source filesystem. */
  gdtBlockCount: number;
  itbPerGroup: number;
  reservedGdtBlocks: number;
  csumSeed: number;
  hasMetadataCsum: boolean;
  hasGroupDescCsum: boolean;
  has64BitDesc: boolean;
}

let extCrc32cTable: Uint32Array | null = null;

function getExtCrc32cTable(): Uint32Array {
  if (extCrc32cTable) return extCrc32cTable;
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0x82f63b78 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  extCrc32cTable = table;
  return table;
}

/**
 * Incremental CRC-32C as ext4 uses it: the running value is updated without
 * a final XOR, matching Linux's crc32c() / e2fsprogs' crc32c_le().
 */
export function ext4Crc32c(initial: number, data: Uint8Array): number {
  const table = getExtCrc32cTable();
  let crc = initial >>> 0;
  for (let i = 0; i < data.length; i++) {
    crc = table[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  }
  return crc >>> 0;
}

function crc16Update(crc: number, data: Uint8Array): number {
  let value = crc & 0xffff;
  for (let i = 0; i < data.length; i++) {
    value ^= data[i];
    for (let bit = 0; bit < 8; bit++) {
      value = value & 1 ? (value >>> 1) ^ 0xa001 : value >>> 1;
    }
  }
  return value & 0xffff;
}

function le32(value: number): Buffer {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(value >>> 0, 0);
  return b;
}

export function readExactAt(
  reader: PartitionReader,
  offset: number,
  length: number,
  what: string
): Buffer {
  if (
    !Number.isSafeInteger(offset) ||
    !Number.isSafeInteger(length) ||
    offset < 0 ||
    length < 0 ||
    offset + length > reader.size
  ) {
    throw new ExtResizeUnsupportedError(`${what} lies outside the partition`);
  }
  const data = reader.read(offset, length);
  if (!data || data.length !== length) {
    throw new ExtResizeUnsupportedError(`${what} could not be read`);
  }
  return data;
}

export function createExtResizeContext(reader: PartitionReader): ExtResizeContext {
  const layout = parseExtSuperblock(reader);
  const superblock = readExactAt(reader, EXT_SUPERBLOCK_OFFSET, 1024, 'superblock');
  if (layout.featureIncompat & EXT_INCOMPAT_RECOVER) {
    throw new ExtResizeUnsupportedError('filesystem needs journal recovery');
  }
  const state = superblock.readUInt16LE(0x3a);
  if ((state & EXT_VALID_FS) === 0) {
    throw new ExtResizeUnsupportedError('filesystem is not clean');
  }
  const hasMetadataCsum = (layout.featureRoCompat & EXT_RO_COMPAT_METADATA_CSUM) !== 0;
  if (hasMetadataCsum) {
    if (superblock[0x175] !== 1) {
      throw new ExtResizeUnsupportedError('unsupported metadata checksum algorithm');
    }
    const stored = superblock.readUInt32LE(0x3fc);
    const computed = ext4Crc32c(0xffffffff, superblock.subarray(0, 0x3fc));
    if (stored !== computed) {
      throw new ExtResizeUnsupportedError('superblock checksum mismatch');
    }
  }

  const descPerBlock = Math.floor(layout.blockSize / layout.descSize);
  if (descPerBlock <= 0) throw new ExtResizeUnsupportedError('group descriptor is larger than a block');
  const hasGroupDescCsum = hasMetadataCsum || (layout.featureRoCompat & EXT_RO_COMPAT_GDT_CSUM) !== 0;
  let csumSeed = 0;
  if (hasMetadataCsum) {
    if ((layout.featureIncompat & EXT_INCOMPAT_CSUM_SEED) !== 0) {
      csumSeed = superblock.readUInt32LE(0x270);
    } else {
      csumSeed = ext4Crc32c(0xffffffff, superblock.subarray(0x68, 0x78));
    }
  }

  return {
    layout,
    superblock,
    superblockOffset: EXT_SUPERBLOCK_OFFSET,
    blockSize: layout.blockSize,
    descSize: layout.descSize,
    descPerBlock,
    gdtBlockCount: Math.ceil(layout.groupCount / descPerBlock),
    itbPerGroup: Math.ceil((layout.inodesPerGroup * layout.inodeSize) / layout.blockSize),
    reservedGdtBlocks: superblock.readUInt16LE(0xce),
    csumSeed,
    hasMetadataCsum,
    hasGroupDescCsum,
    has64BitDesc: layout.descSize >= 64
  };
}

export function gdtBlockCountFor(ctx: ExtResizeContext, groupCount: number): number {
  return Math.ceil(groupCount / ctx.descPerBlock);
}

/** First filesystem block belonging to a block group. */
export function extGroupStart(ctx: ExtResizeContext, group: number): number {
  return ctx.layout.firstDataBlock + group * ctx.layout.blocksPerGroup;
}

/** Number of valid blocks in a group at a given filesystem block count. */
export function extGroupBlocks(ctx: ExtResizeContext, group: number, blocksCount: number): number {
  const start = extGroupStart(ctx, group);
  const end = Math.min(blocksCount, start + ctx.layout.blocksPerGroup);
  return Math.max(0, end - start);
}

export function extActiveGroups(ctx: ExtResizeContext, blocksCount: number): number {
  return Math.ceil((blocksCount - ctx.layout.firstDataBlock) / ctx.layout.blocksPerGroup);
}

function isPowerOf(value: number, base: number): boolean {
  let x = value;
  while (x > 1 && x % base === 0) x /= base;
  return x === 1;
}

/** Whether a group holds a backup (or the primary) superblock. */
export function extGroupHasSuper(ctx: ExtResizeContext, group: number): boolean {
  if (group === 0) return true;
  const compat = ctx.layout.featureCompat;
  const roCompat = ctx.layout.featureRoCompat;
  if ((compat & EXT_COMPAT_SPARSE_SUPER2) !== 0) {
    const first = ctx.superblock.readUInt32LE(0x24c);
    const second = ctx.superblock.readUInt32LE(0x250);
    return group === first || group === second;
  }
  if (group <= 1 || (roCompat & EXT_RO_COMPAT_SPARSE_SUPER) === 0) return true;
  if ((group & 1) === 0) return false;
  return isPowerOf(group, 3) || isPowerOf(group, 5) || isPowerOf(group, 7);
}

export interface ExtGroupDescriptorData {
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

function readU64Pair(raw: Buffer, loOffset: number, hiOffset: number, supports64: boolean): number {
  let value = raw.readUInt32LE(loOffset);
  if (supports64 && raw.length >= hiOffset + 4) {
    value += raw.readUInt32LE(hiOffset) * 4294967296;
  }
  return value;
}

function writeU64Pair(
  raw: Buffer,
  loOffset: number,
  hiOffset: number,
  value: number,
  supports64: boolean,
  what: string
): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new ExtResizeUnsupportedError(`${what} is out of range`);
  }
  const lo = value % 4294967296;
  const hi = Math.floor(value / 4294967296);
  if (!supports64 && hi !== 0) {
    throw new ExtResizeUnsupportedError(`${what} does not fit in a 32-byte group descriptor`);
  }
  raw.writeUInt32LE(lo, loOffset);
  if (supports64) raw.writeUInt32LE(hi, hiOffset);
}

function readU48Pair16(raw: Buffer, loOffset: number, hiOffset: number, supports64: boolean): number {
  let value = raw.readUInt16LE(loOffset);
  if (supports64 && raw.length >= hiOffset + 2) {
    value += raw.readUInt16LE(hiOffset) * 4294967296;
  }
  return value;
}

function writeU48Pair16(
  raw: Buffer,
  loOffset: number,
  hiOffset: number,
  value: number,
  supports64: boolean,
  what: string
): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new ExtResizeUnsupportedError(`${what} is out of range`);
  }
  const lo = value % 4294967296;
  const hi = Math.floor(value / 4294967296);
  if (!supports64 && hi !== 0) {
    throw new ExtResizeUnsupportedError(`${what} does not fit in a 32-byte group descriptor`);
  }
  if (hi > 0xffff) throw new ExtResizeUnsupportedError(`${what} is too large`);
  raw.writeUInt16LE(lo & 0xffff, loOffset);
  if (supports64) raw.writeUInt16LE(hi, hiOffset);
}

export function readExtGroupDescriptor(
  ctx: ExtResizeContext,
  reader: PartitionReader,
  group: number
): ExtGroupDescriptorData {
  if (group < 0 || group >= ctx.layout.groupCount) {
    throw new ExtResizeUnsupportedError(`block group ${group} out of range`);
  }
  const raw = Buffer.from(
    readExactAt(
      reader,
      ctx.layout.gdtOffset + group * ctx.descSize,
      ctx.descSize,
      `group ${group} descriptor`
    )
  );
  const supports64 = ctx.has64BitDesc;
  return {
    raw,
    blockBitmap: readU64Pair(raw, 0x00, 0x20, supports64),
    inodeBitmap: readU64Pair(raw, 0x04, 0x24, supports64),
    inodeTable: readU64Pair(raw, 0x08, 0x28, supports64),
    freeBlocks: readU48Pair16(raw, 0x0c, 0x2c, supports64),
    freeInodes: readU48Pair16(raw, 0x0e, 0x2e, supports64),
    usedDirs: readU48Pair16(raw, 0x10, 0x30, supports64),
    flags: raw.readUInt16LE(0x12),
    itableUnused: readU48Pair16(raw, 0x1c, 0x32, supports64)
  };
}

export function setExtDescriptorBlockBitmap(ctx: ExtResizeContext, raw: Buffer, value: number): void {
  writeU64Pair(raw, 0x00, 0x20, value, ctx.has64BitDesc, 'block bitmap block');
}

export function setExtDescriptorInodeBitmap(ctx: ExtResizeContext, raw: Buffer, value: number): void {
  writeU64Pair(raw, 0x04, 0x24, value, ctx.has64BitDesc, 'inode bitmap block');
}

export function setExtDescriptorInodeTable(ctx: ExtResizeContext, raw: Buffer, value: number): void {
  writeU64Pair(raw, 0x08, 0x28, value, ctx.has64BitDesc, 'inode table block');
}

export function setExtDescriptorFreeBlocks(ctx: ExtResizeContext, raw: Buffer, value: number): void {
  writeU48Pair16(raw, 0x0c, 0x2c, value, ctx.has64BitDesc, 'free block count');
}

export function setExtDescriptorFreeInodes(ctx: ExtResizeContext, raw: Buffer, value: number): void {
  writeU48Pair16(raw, 0x0e, 0x2e, value, ctx.has64BitDesc, 'free inode count');
}

export function setExtDescriptorUsedDirs(ctx: ExtResizeContext, raw: Buffer, value: number): void {
  writeU48Pair16(raw, 0x10, 0x30, value, ctx.has64BitDesc, 'used directory count');
}

export function setExtDescriptorItableUnused(ctx: ExtResizeContext, raw: Buffer, value: number): void {
  writeU48Pair16(raw, 0x1c, 0x32, value, ctx.has64BitDesc, 'unused inode count');
}

export function setExtDescriptorFlags(raw: Buffer, value: number): void {
  raw.writeUInt16LE(value & 0xffff, 0x12);
}

/** Store block/inode bitmap checksums in a group descriptor when metadata_csum is on. */
export function setExtDescriptorBlockBitmapChecksum(
  ctx: ExtResizeContext,
  raw: Buffer,
  blockBitmap: Buffer
): void {
  if (!ctx.hasMetadataCsum) return;
  const blockBytes = Math.floor(ctx.layout.blocksPerGroup / 8);
  if (blockBytes > blockBitmap.length) {
    throw new ExtResizeUnsupportedError('block bitmap is shorter than its checksum coverage');
  }
  const blockCsum = ext4Crc32c(ctx.csumSeed, blockBitmap.subarray(0, blockBytes));
  raw.writeUInt16LE(blockCsum & 0xffff, 0x18);
  raw.writeUInt16LE(blockCsum >>> 16, 0x38);
}

export function setExtDescriptorInodeBitmapChecksum(
  ctx: ExtResizeContext,
  raw: Buffer,
  inodeBitmap: Buffer
): void {
  if (!ctx.hasMetadataCsum) return;
  const inodeBytes = Math.floor(ctx.layout.inodesPerGroup / 8);
  if (inodeBytes > inodeBitmap.length) {
    throw new ExtResizeUnsupportedError('inode bitmap is shorter than its checksum coverage');
  }
  const inodeCsum = ext4Crc32c(ctx.csumSeed, inodeBitmap.subarray(0, inodeBytes));
  raw.writeUInt16LE(inodeCsum & 0xffff, 0x1a);
  raw.writeUInt16LE(inodeCsum >>> 16, 0x3a);
}

/** Store block/inode bitmap checksums in a group descriptor when metadata_csum is on. */
export function setExtDescriptorBitmapChecksums(
  ctx: ExtResizeContext,
  raw: Buffer,
  blockBitmap: Buffer,
  inodeBitmap: Buffer
): void {
  setExtDescriptorBlockBitmapChecksum(ctx, raw, blockBitmap);
  setExtDescriptorInodeBitmapChecksum(ctx, raw, inodeBitmap);
}

export function verifyExtDescriptorChecksum(
  ctx: ExtResizeContext,
  raw: Buffer,
  group: number
): boolean {
  if (!ctx.hasGroupDescCsum) return true;
  const copy = Buffer.from(raw);
  updateExtDescriptorChecksum(ctx, copy, group);
  return copy.readUInt16LE(EXT_DESC_CSUM_OFFSET) === raw.readUInt16LE(EXT_DESC_CSUM_OFFSET);
}

export function verifyExtBlockBitmapChecksum(
  ctx: ExtResizeContext,
  rawDescriptor: Buffer,
  bitmap: Buffer
): boolean {
  if (!ctx.hasMetadataCsum) return true;
  const bytes = Math.floor(ctx.layout.blocksPerGroup / 8);
  if (bytes > bitmap.length) return false;
  let expected = rawDescriptor.readUInt16LE(0x18);
  if (ctx.has64BitDesc && rawDescriptor.length >= 0x3a) {
    expected += rawDescriptor.readUInt16LE(0x38) * 65536;
  }
  const computed = ext4Crc32c(ctx.csumSeed, bitmap.subarray(0, bytes));
  return expected === (ctx.has64BitDesc ? computed : computed & 0xffff);
}

export function verifyExtInodeBitmapChecksum(
  ctx: ExtResizeContext,
  rawDescriptor: Buffer,
  bitmap: Buffer
): boolean {
  if (!ctx.hasMetadataCsum) return true;
  const bytes = Math.floor(ctx.layout.inodesPerGroup / 8);
  if (bytes > bitmap.length) return false;
  let expected = rawDescriptor.readUInt16LE(0x1a);
  if (ctx.has64BitDesc && rawDescriptor.length >= 0x3c) {
    expected += rawDescriptor.readUInt16LE(0x3a) * 65536;
  }
  const computed = ext4Crc32c(ctx.csumSeed, bitmap.subarray(0, bytes));
  return expected === (ctx.has64BitDesc ? computed : computed & 0xffff);
}

export function readExtSuperblockU64(
  superblock: Buffer,
  loOffset: number,
  hiOffset: number
): number {
  const value = superblock.readUInt32LE(loOffset) + superblock.readUInt32LE(hiOffset) * 4294967296;
  if (!Number.isSafeInteger(value)) throw new ExtResizeUnsupportedError('superblock counter is too large');
  return value;
}

export function updateExtDescriptorChecksum(
  ctx: ExtResizeContext,
  raw: Buffer,
  group: number
): void {
  if (!ctx.hasGroupDescCsum) return;
  const groupBytes = le32(group);
  let csum: number;
  if (ctx.hasMetadataCsum) {
    const zero = Buffer.alloc(2);
    csum = ext4Crc32c(ctx.csumSeed, groupBytes);
    csum = ext4Crc32c(csum, raw.subarray(0, EXT_DESC_CSUM_OFFSET));
    csum = ext4Crc32c(csum, zero);
    if (EXT_DESC_CSUM_OFFSET + 2 < ctx.descSize) {
      csum = ext4Crc32c(csum, raw.subarray(EXT_DESC_CSUM_OFFSET + 2, ctx.descSize));
    }
    raw.writeUInt16LE(csum & 0xffff, EXT_DESC_CSUM_OFFSET);
  } else {
    csum = crc16Update(0xffff, ctx.superblock.subarray(0x68, 0x78));
    csum = crc16Update(csum, groupBytes);
    csum = crc16Update(csum, raw.subarray(0, EXT_DESC_CSUM_OFFSET));
    if (ctx.layout.is64Bit && EXT_DESC_CSUM_OFFSET + 2 < ctx.descSize) {
      csum = crc16Update(csum, raw.subarray(EXT_DESC_CSUM_OFFSET + 2, ctx.descSize));
    }
    raw.writeUInt16LE(csum & 0xffff, EXT_DESC_CSUM_OFFSET);
  }
}

export function updateExtSuperblockChecksum(ctx: ExtResizeContext, superblock: Buffer): void {
  if (!ctx.hasMetadataCsum) return;
  const csum = ext4Crc32c(0xffffffff, superblock.subarray(0, 0x3fc));
  superblock.writeUInt32LE(csum >>> 0, 0x3fc);
}

export interface ExtSuperblockChanges {
  blocksCount?: number;
  freeBlocks?: number;
  reservedBlocks?: number;
  inodesCount?: number;
  freeInodes?: number;
  reservedGdtBlocks?: number;
  blockGroupNr?: number;
}

function writeSuperblockU64(superblock: Buffer, loOffset: number, hiOffset: number, value: number, what: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new ExtResizeUnsupportedError(`${what} is out of range`);
  }
  const lo = value % 4294967296;
  const hi = Math.floor(value / 4294967296);
  if (hi > 0xffffffff) throw new ExtResizeUnsupportedError(`${what} is too large`);
  superblock.writeUInt32LE(lo, loOffset);
  superblock.writeUInt32LE(hi, hiOffset);
}

export function applyExtSuperblockChanges(
  ctx: ExtResizeContext,
  superblock: Buffer,
  changes: ExtSuperblockChanges
): Buffer {
  const out = Buffer.from(superblock);
  if (changes.blocksCount !== undefined) writeSuperblockU64(out, 0x04, 0x150, changes.blocksCount, 'block count');
  if (changes.reservedBlocks !== undefined) writeSuperblockU64(out, 0x08, 0x154, changes.reservedBlocks, 'reserved block count');
  if (changes.freeBlocks !== undefined) writeSuperblockU64(out, 0x0c, 0x158, changes.freeBlocks, 'free block count');
  if (changes.inodesCount !== undefined) {
    if (!Number.isSafeInteger(changes.inodesCount) || changes.inodesCount < 0 || changes.inodesCount > 0xffffffff) {
      throw new ExtResizeUnsupportedError('inode count is out of range');
    }
    out.writeUInt32LE(changes.inodesCount, 0x00);
  }
  if (changes.freeInodes !== undefined) {
    if (!Number.isSafeInteger(changes.freeInodes) || changes.freeInodes < 0 || changes.freeInodes > 0xffffffff) {
      throw new ExtResizeUnsupportedError('free inode count is out of range');
    }
    out.writeUInt32LE(changes.freeInodes, 0x10);
  }
  if (changes.reservedGdtBlocks !== undefined) {
    if (changes.reservedGdtBlocks < 0 || changes.reservedGdtBlocks > 0xffff) {
      throw new ExtResizeUnsupportedError('reserved GDT block count is out of range');
    }
    out.writeUInt16LE(changes.reservedGdtBlocks, 0xce);
  }
  if (changes.blockGroupNr !== undefined) {
    out.writeUInt16LE(changes.blockGroupNr & 0xffff, 0x5a);
  }
  updateExtSuperblockChecksum(ctx, out);
  return out;
}

/** Full-block backup superblock (superblock copy at offset 0, rest zeroed). */
export function buildExtBackupSuperblock(
  ctx: ExtResizeContext,
  updatedPrimarySuperblock: Buffer,
  group: number
): Buffer {
  const block = Buffer.alloc(ctx.blockSize);
  updatedPrimarySuperblock.copy(block, 0, 0, 1024);
  block.writeUInt16LE(group & 0xffff, 0x5a);
  updateExtSuperblockChecksum(ctx, block.subarray(0, 1024));
  return block;
}

export function countFreeBits(bitmap: Buffer, count: number): number {
  let free = 0;
  for (let i = 0; i < count; i++) {
    if ((bitmap[i >> 3] & (1 << (i & 7))) === 0) free++;
  }
  return free;
}

export function setBitmapBit(bitmap: Buffer, index: number, used: boolean): void {
  if (index < 0 || index >= bitmap.length * 8) return;
  const mask = 1 << (index & 7);
  if (used) bitmap[index >> 3] |= mask;
  else bitmap[index >> 3] &= ~mask;
}

export function isBitmapBitSet(bitmap: Buffer, index: number): boolean {
  if (index < 0 || index >= bitmap.length * 8) return false;
  return (bitmap[index >> 3] & (1 << (index & 7))) !== 0;
}

export function markBitmapEnd(bitmap: Buffer, firstUnused: number): void {
  const totalBits = bitmap.length * 8;
  for (let i = Math.max(0, firstUnused); i < totalBits; i++) {
    bitmap[i >> 3] |= 1 << (i & 7);
  }
}

/**
 * Update the reserved-GDT accounting inode (inode 7) by `deltaFsBlocks`
 * filesystem blocks, updating its 48-bit i_blocks count and, when
 * metadata_csum is enabled, its inode checksum. Returns null when the delta
 * is zero. The returned region is partition-relative.
 */
export function planResizeInodeBlocksUpdate(
  ctx: ExtResizeContext,
  reader: PartitionReader,
  group0: ExtGroupDescriptorData,
  deltaFsBlocks: number
): ExtResizeRegion | null {
  if (deltaFsBlocks === 0) return null;
  const inodeSize = ctx.layout.inodeSize;
  const inodeOffset = group0.inodeTable * ctx.blockSize + 6 * inodeSize;
  const raw = Buffer.from(readExactAt(reader, inodeOffset, inodeSize, 'resize inode'));
  const lo = raw.readUInt32LE(0x1c);
  const hi = inodeSize >= 0x76 ? raw.readUInt16LE(0x74) : 0;
  let current = lo + hi * 4294967296;
  const deltaSectors = deltaFsBlocks * (ctx.blockSize / 512);
  current += deltaSectors;
  if (!Number.isSafeInteger(current) || current < 0) {
    throw new ExtResizeUnsupportedError('resize inode block count is out of range');
  }
  raw.writeUInt32LE(current % 4294967296, 0x1c);
  if (inodeSize >= 0x76) {
    const newHi = Math.floor(current / 4294967296);
    if (newHi > 0xffff) throw new ExtResizeUnsupportedError('resize inode block count is too large');
    raw.writeUInt16LE(newHi, 0x74);
  }
  if (ctx.hasMetadataCsum) {
    const hasHi = inodeSize > 128 && raw.readUInt16LE(0x80) >= 4 && inodeSize >= 0x84;
    const checksumCopy = Buffer.from(raw);
    checksumCopy.writeUInt16LE(0, 0x7c);
    if (hasHi) checksumCopy.writeUInt16LE(0, 0x82);
    const inoBytes = le32(7);
    const generation = checksumCopy.subarray(0x64, 0x68);
    let csum = ext4Crc32c(ctx.csumSeed, inoBytes);
    csum = ext4Crc32c(csum, generation);
    csum = ext4Crc32c(csum, checksumCopy);
    raw.writeUInt16LE(csum & 0xffff, 0x7c);
    if (hasHi) raw.writeUInt16LE(csum >>> 16, 0x82);
  }
  return { relativeOffset: inodeOffset, data: raw };
}
