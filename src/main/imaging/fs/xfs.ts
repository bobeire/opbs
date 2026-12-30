import { PartitionReader } from '../image-browse';

/**
 * Read-only XFS (v4 and v5/CRC) parser: superblock, allocation group headers,
 * inodes, extent lists and BMBT trees, and v2 directories (shortform, block,
 * leaf and node formats). Everything is bounds-checked and fail-closed on
 * corrupt or unsupported metadata.
 *
 * Deliberately unsupported: XFS v1-v3 superblocks, directories v1, realtime
 * data, metadata directories, zoned volumes, and files needing log replay
 * (extents with delayed-allocation start blocks are rejected).
 */

export const XFS_SB_MAGIC = 0x58465342; // 'XFSB'
export const XFS_AGF_MAGIC = 0x58414746; // 'XAGF'
export const XFS_AGI_MAGIC = 0x58414749; // 'XAGI'

export const XFS_ABTB_MAGIC = 0x41425442;
export const XFS_ABTB_CRC_MAGIC = 0x41423342;
export const XFS_ABTC_MAGIC = 0x41425443;
export const XFS_ABTC_CRC_MAGIC = 0x41423343;
export const XFS_BMAP_MAGIC = 0x424d4150;
export const XFS_BMAP_CRC_MAGIC = 0x424d4133;

export const XFS_SB_FEAT_INCOMPAT_FTYPE = 1 << 0;
export const XFS_SB_FEAT_INCOMPAT_SPINODES = 1 << 1;
export const XFS_SB_FEAT_INCOMPAT_META_UUID = 1 << 2;
export const XFS_SB_FEAT_INCOMPAT_BIGTIME = 1 << 3;
export const XFS_SB_FEAT_INCOMPAT_NEEDSREPAIR = 1 << 4;
export const XFS_SB_FEAT_INCOMPAT_NREXT64 = 1 << 5;
export const XFS_SB_FEAT_INCOMPAT_EXCHRANGE = 1 << 6;
export const XFS_SB_FEAT_INCOMPAT_PARENT = 1 << 7;
export const XFS_SB_FEAT_INCOMPAT_METADIR = 1 << 8;
export const XFS_SB_FEAT_INCOMPAT_ZONED = 1 << 9;
export const XFS_SB_FEAT_INCOMPAT_ZONE_GAPS = 1 << 10;

export const XFS_SB_FEAT_RO_COMPAT_FINOBT = 1 << 0;
export const XFS_SB_FEAT_RO_COMPAT_RMAPBT = 1 << 1;
export const XFS_SB_FEAT_RO_COMPAT_REFLINK = 1 << 2;
export const XFS_SB_FEAT_RO_COMPAT_INOBTCNT = 1 << 3;

/** Byte offset of the leaf/free space of a v2 directory in the directory file. */
export const XFS_DIR2_LEAF_OFFSET = 2 ** 35;
export const XFS_DIR2_FREE_OFFSET = 2 ** 36;

const XFS_DIR2_BLOCK_MAGIC = 0x58443242;
const XFS_DIR3_BLOCK_MAGIC = 0x58444233;
const XFS_DIR2_DATA_MAGIC = 0x58443244;
const XFS_DIR3_DATA_MAGIC = 0x58444433;
const XFS_DIR2_LEAF1_MAGIC = 0xd2f1;
const XFS_DIR2_LEAFN_MAGIC = 0xd2ff;
const XFS_DIR3_LEAF1_MAGIC = 0x3df1;
const XFS_DIR3_LEAFN_MAGIC = 0x3dff;
const XFS_DA_NODE_MAGIC = 0xfebe;
const XFS_DA3_NODE_MAGIC = 0x3ebe;
const XFS_DIR2_DATA_FREE_TAG = 0xffff;
const XFS_DIR2_NULL_DATAPTR = 0xffffffff;

const XFS_DINODE_MAGIC = 0x494e;
const XFS_DIFLAG_REALTIME = 1 << 0;
const XFS_DIFLAG2_BIGTIME = 1n << 3n;
const XFS_DIFLAG2_NREXT64 = 1n << 4n;
const XFS_DIFLAG2_METADATA = 1n << 5n;

const XFS_INCOMPAT_SUPPORTED =
  XFS_SB_FEAT_INCOMPAT_FTYPE |
  XFS_SB_FEAT_INCOMPAT_SPINODES |
  XFS_SB_FEAT_INCOMPAT_META_UUID |
  XFS_SB_FEAT_INCOMPAT_BIGTIME |
  XFS_SB_FEAT_INCOMPAT_NREXT64 |
  XFS_SB_FEAT_INCOMPAT_EXCHRANGE |
  XFS_SB_FEAT_INCOMPAT_PARENT;
const XFS_RO_COMPAT_SUPPORTED =
  XFS_SB_FEAT_RO_COMPAT_FINOBT |
  XFS_SB_FEAT_RO_COMPAT_RMAPBT |
  XFS_SB_FEAT_RO_COMPAT_REFLINK |
  XFS_SB_FEAT_RO_COMPAT_INOBTCNT;

function xfsError(message: string): Error {
  return new Error(`XFS: ${message}`);
}

// ---------------------------------------------------------------------------
// CRC32c (Castagnoli), used by every v5 metadata structure
// ---------------------------------------------------------------------------

let crc32cTable: Uint32Array | null = null;

function getCrc32cTable(): Uint32Array {
  if (crc32cTable) return crc32cTable;
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0x82f63b78 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  crc32cTable = table;
  return table;
}

function crc32cRaw(data: Uint8Array, initial = 0xffffffff): number {
  const table = getCrc32cTable();
  let crc = initial >>> 0;
  for (let i = 0; i < data.length; i++) {
    crc = table[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  }
  return crc >>> 0;
}

/** Standard CRC-32C (initial 0xffffffff, final complement). */
export function xfsCrc32c(data: Uint8Array): number {
  return (crc32cRaw(data, 0xffffffff) ^ 0xffffffff) >>> 0;
}

/** CRC of a metadata buffer with the little-endian checksum field zeroed. */
export function xfsChecksum(buffer: Buffer, crcOffset: number): number {
  let crc = crc32cRaw(buffer.subarray(0, crcOffset), 0xffffffff);
  crc = crc32cRaw(Buffer.alloc(4), crc);
  crc = crc32cRaw(buffer.subarray(crcOffset + 4), crc);
  return (crc ^ 0xffffffff) >>> 0;
}

export function verifyXfsCrc(buffer: Buffer, crcOffset: number, what: string): void {
  if (crcOffset + 4 > buffer.length) throw xfsError(`${what} is truncated`);
  const stored = buffer.readUInt32LE(crcOffset);
  const computed = xfsChecksum(buffer, crcOffset);
  if (stored !== computed) throw xfsError(`${what} checksum mismatch`);
}

export function updateXfsCrc(buffer: Buffer, crcOffset: number): void {
  buffer.writeUInt32LE(xfsChecksum(buffer, crcOffset), crcOffset);
}

function readExact(reader: PartitionReader, offset: number, length: number, what: string): Buffer {
  if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length) || offset < 0 || length < 0 || offset + length > reader.size) {
    throw xfsError(`${what} lies outside the partition`);
  }
  const data = reader.read(offset, length);
  if (!data || data.length !== length) throw xfsError(`${what} could not be read`);
  return data;
}

function roundUp(value: number, alignment: number): number {
  return Math.ceil(value / alignment) * alignment;
}

function ceilLog2(value: number): number {
  let log = 0;
  let x = value - 1;
  while (x > 0) {
    log++;
    x = Math.floor(x / 2);
  }
  return log;
}

function isPowerOfTwo(value: number): boolean {
  return value > 0 && (value & (value - 1)) === 0;
}

// ---------------------------------------------------------------------------
// Superblock
// ---------------------------------------------------------------------------

export interface XfsSuperblock {
  version: 4 | 5;
  hasCrc: boolean;
  uuid: Buffer;
  label: string;
  blocksize: number;
  sectsize: number;
  inodesize: number;
  inopblock: number;
  blocklog: number;
  sectlog: number;
  inodelog: number;
  inopblog: number;
  agblklog: number;
  dirblklog: number;
  dirBlockSize: number;
  dblocks: number;
  rblocks: number;
  agblocks: number;
  agcount: number;
  logstart: number;
  logblocks: number;
  rootino: number;
  fdblocks: number;
  icount: number;
  ifree: number;
  rextsize: number;
  featuresCompat: number;
  featuresRoCompat: number;
  featuresIncompat: number;
  featuresLogIncompat: number;
  hasFtype: boolean;
  hasSparseInodes: boolean;
  hasBigtime: boolean;
  hasNrext64: boolean;
  hasFinobt: boolean;
  hasRmapbt: boolean;
  hasReflink: boolean;
  hasInobtCounts: boolean;
  /** Raw sector-0 bytes, including the checksum. */
  rawSector: Buffer;
}

export function isXfsVolume(reader: PartitionReader): boolean {
  try {
    if (reader.size < 4) return false;
    const head = reader.read(0, 4);
    return head.length === 4 && head.readUInt32BE(0) === XFS_SB_MAGIC;
  } catch {
    return false;
  }
}

export function parseXfsSuperblock(reader: PartitionReader): XfsSuperblock {
  const head = readExact(reader, 0, 512, 'superblock');
  if (head.readUInt32BE(0) !== XFS_SB_MAGIC) throw xfsError('Not an XFS filesystem (bad superblock magic)');
  const versionnum = head.readUInt16BE(100);
  const versionBits = versionnum & 0x000f;
  if (versionBits !== 4 && versionBits !== 5) {
    throw xfsError(`unsupported XFS superblock version ${versionBits}`);
  }
  const hasCrc = versionBits === 5;
  const sectsize = head.readUInt16BE(102);
  if (!isPowerOfTwo(sectsize) || sectsize < 512 || sectsize > 4096) {
    throw xfsError(`invalid XFS sector size ${sectsize}`);
  }
  const rawSector = sectsize === 512 ? head : readExact(reader, 0, sectsize, 'superblock');
  if (hasCrc) verifyXfsCrc(rawSector, 224, 'superblock');

  const blocksize = rawSector.readUInt32BE(4);
  if (!isPowerOfTwo(blocksize) || blocksize < 512 || blocksize > 65536 || blocksize % sectsize !== 0) {
    throw xfsError(`invalid XFS block size ${blocksize}`);
  }
  const inodesize = rawSector.readUInt16BE(104);
  if (!isPowerOfTwo(inodesize) || inodesize < 256 || inodesize > 2048 || blocksize % inodesize !== 0) {
    throw xfsError(`invalid XFS inode size ${inodesize}`);
  }
  const inopblock = rawSector.readUInt16BE(106);
  const blocklog = rawSector[120];
  const sectlog = rawSector[121];
  const inodelog = rawSector[122];
  const inopblog = rawSector[123];
  const agblklog = rawSector[124];
  const dirblklog = rawSector[192];
  if (
    (1 << blocklog) !== blocksize ||
    (1 << sectlog) !== sectsize ||
    (1 << inodelog) !== inodesize ||
    (1 << inopblog) !== inopblock ||
    inopblock !== blocksize / inodesize
  ) {
    throw xfsError('inconsistent XFS geometry fields');
  }
  const dirBlockSize = 1 << (blocklog + dirblklog);
  if (dirblklog > 8 || dirBlockSize > 65536) throw xfsError(`unsupported XFS directory block size ${dirBlockSize}`);
  const agblocks = rawSector.readUInt32BE(84);
  const agcount = rawSector.readUInt32BE(88);
  if (agblocks === 0 || agcount === 0 || agblklog !== ceilLog2(agblocks) || agblklog > 31) {
    throw xfsError('invalid XFS allocation group geometry');
  }
  const dblocks = Number(rawSector.readBigUInt64BE(8));
  if (!Number.isSafeInteger(dblocks) || dblocks <= 0 || dblocks > agblocks * agcount) {
    throw xfsError('invalid XFS data block count');
  }
  if (dblocks <= (agcount - 1) * agblocks) throw xfsError('XFS last allocation group is empty');
  const rblocks = Number(rawSector.readBigUInt64BE(16));
  const rtstart = hasCrc && rawSector.length >= 296 ? Number(rawSector.readBigUInt64BE(288)) : 0;
  if (rblocks !== 0 || rtstart !== 0) throw xfsError('realtime XFS volumes are not supported');

  const featuresCompat = hasCrc ? rawSector.readUInt32BE(208) : 0;
  const featuresRoCompat = hasCrc ? rawSector.readUInt32BE(212) : 0;
  const featuresIncompat = hasCrc ? rawSector.readUInt32BE(216) : 0;
  const featuresLogIncompat = hasCrc ? rawSector.readUInt32BE(220) : 0;
  const unknownIncompat = featuresIncompat & ~XFS_INCOMPAT_SUPPORTED;
  if (unknownIncompat !== 0) {
    if (featuresIncompat & XFS_SB_FEAT_INCOMPAT_NEEDSREPAIR) {
      throw xfsError('filesystem is marked as needing repair');
    }
    throw xfsError(`unsupported XFS incompatible features 0x${unknownIncompat.toString(16)}`);
  }
  const unknownRo = featuresRoCompat & ~XFS_RO_COMPAT_SUPPORTED;
  if (unknownRo !== 0) throw xfsError(`unsupported XFS read-only-compatible features 0x${unknownRo.toString(16)}`);
  if (featuresLogIncompat !== 0) throw xfsError('XFS log-incompatible features are not supported');
  if (rawSector[126] !== 0) throw xfsError('XFS filesystem creation is marked in progress');
  if (versionBits === 4 && (versionnum & 0x2000) === 0) {
    throw xfsError('XFS v1 directories are not supported');
  }

  const rootino = Number(rawSector.readBigUInt64BE(56));
  if (!Number.isSafeInteger(rootino) || rootino <= 0) throw xfsError('invalid XFS root inode number');
  const logstart = Number(rawSector.readBigUInt64BE(48));
  const logblocks = rawSector.readUInt32BE(96);
  const fdblocks = Number(rawSector.readBigUInt64BE(144));
  const icount = Number(rawSector.readBigUInt64BE(128));
  const ifree = Number(rawSector.readBigUInt64BE(136));

  return {
    version: versionBits,
    hasCrc,
    uuid: Buffer.from(rawSector.subarray(32, 48)),
    label: rawSector.toString('utf8', 108, 120).replace(/\0+$/, ''),
    blocksize,
    sectsize,
    inodesize,
    inopblock,
    blocklog,
    sectlog,
    inodelog,
    inopblog,
    agblklog,
    dirblklog,
    dirBlockSize,
    dblocks,
    rblocks,
    agblocks,
    agcount,
    logstart,
    logblocks,
    rootino,
    fdblocks,
    icount,
    ifree,
    rextsize: rawSector.readUInt32BE(80),
    featuresCompat,
    featuresRoCompat,
    featuresIncompat,
    featuresLogIncompat,
    hasFtype: hasCrc && (featuresIncompat & XFS_SB_FEAT_INCOMPAT_FTYPE) !== 0,
    hasSparseInodes: hasCrc && (featuresIncompat & XFS_SB_FEAT_INCOMPAT_SPINODES) !== 0,
    hasBigtime: hasCrc && (featuresIncompat & XFS_SB_FEAT_INCOMPAT_BIGTIME) !== 0,
    hasNrext64: hasCrc && (featuresIncompat & XFS_SB_FEAT_INCOMPAT_NREXT64) !== 0,
    hasFinobt: hasCrc && (featuresRoCompat & XFS_SB_FEAT_RO_COMPAT_FINOBT) !== 0,
    hasRmapbt: hasCrc && (featuresRoCompat & XFS_SB_FEAT_RO_COMPAT_RMAPBT) !== 0,
    hasReflink: hasCrc && (featuresRoCompat & XFS_SB_FEAT_RO_COMPAT_REFLINK) !== 0,
    hasInobtCounts: hasCrc && (featuresRoCompat & XFS_SB_FEAT_RO_COMPAT_INOBTCNT) !== 0,
    rawSector: Buffer.from(rawSector)
  };
}

/** Length in blocks of allocation group `agno` (the last AG can be shorter). */
export function xfsAgLength(sb: XfsSuperblock, agno: number): number {
  if (agno < 0 || agno >= sb.agcount) throw xfsError(`allocation group ${agno} is out of range`);
  return agno === sb.agcount - 1 ? sb.dblocks - agno * sb.agblocks : sb.agblocks;
}

export function xfsAgBaseByte(sb: XfsSuperblock, agno: number): number {
  return agno * sb.agblocks * sb.blocksize;
}

/** Decode an inode number into its allocation group, block and slot. */
export function xfsDecodeInode(
  sb: XfsSuperblock,
  ino: number
): { agno: number; agbno: number; offset: number } {
  if (!Number.isSafeInteger(ino) || ino < 0) throw xfsError(`invalid inode number ${ino}`);
  const aginoBits = sb.agblklog + sb.inopblog;
  const aginoSpan = 2 ** aginoBits;
  const agno = Math.floor(ino / aginoSpan);
  const agino = ino % aginoSpan;
  if (agno >= sb.agcount) throw xfsError(`inode ${ino} is outside the filesystem`);
  const agbno = Math.floor(agino / sb.inopblock);
  const offset = agino % sb.inopblock;
  if (agbno >= xfsAgLength(sb, agno)) throw xfsError(`inode ${ino} is outside its allocation group`);
  return { agno, agbno, offset };
}

// ---------------------------------------------------------------------------
// Inodes and extents
// ---------------------------------------------------------------------------

export type XfsInodeKind = 'file' | 'dir' | 'symlink' | 'other';

export interface XfsExtent {
  /** Logical file block. */
  logicalBlock: number;
  /** Absolute filesystem block. */
  physicalBlock: number;
  blockCount: number;
  /** Preallocated/unwritten extent: reads as zeroes. */
  unwritten: boolean;
}

export interface XfsInode {
  ino: number;
  mode: number;
  version: number;
  format: number;
  kind: XfsInodeKind;
  size: number;
  /** Modified time in 100 ns units since 1601-01-01 (for BrowseNode). */
  mtimeT100ns: number;
  mtimeUnixSeconds: number;
  flags: number;
  flags2: bigint;
  coreSize: number;
  dataFork: Buffer;
  literal: boolean;
  extents: XfsExtent[];
}

const XFS_DINODE_V2_CORE_SIZE = 100;
const XFS_DINODE_V3_SIZE = 176;

function parseBmbtRecord(record: Buffer, offset: number, sb: XfsSuperblock): XfsExtent {
  const l0 = record.readBigUInt64BE(offset);
  const l1 = record.readBigUInt64BE(offset + 8);
  const unwritten = (l0 >> 63n) === 1n;
  const logicalBlock = (l0 >> 9n) & ((1n << 54n) - 1n);
  const physicalBlock = ((l0 & 0x1ffn) << 43n) | (l1 >> 21n);
  const blockCount = l1 & ((1n << 21n) - 1n);
  // Delayed-allocation start blocks (all ones in the startblock mask) only
  // exist in an un-replayed log; refuse them rather than reading garbage.
  const delayedMask = ((1n << 35n) - 1n) << 17n;
  if ((physicalBlock & delayedMask) === delayedMask) {
    throw xfsError('extent has a delayed-allocation start block (log replay required)');
  }
  if (blockCount === 0n) throw xfsError('extent has zero length');
  if (
    logicalBlock > BigInt(Number.MAX_SAFE_INTEGER) ||
    physicalBlock > BigInt(Number.MAX_SAFE_INTEGER) ||
    blockCount > BigInt(Number.MAX_SAFE_INTEGER)
  ) {
    throw xfsError('extent value is too large');
  }
  const extent: XfsExtent = {
    logicalBlock: Number(logicalBlock),
    physicalBlock: Number(physicalBlock),
    blockCount: Number(blockCount),
    unwritten
  };
  if (extent.physicalBlock + extent.blockCount > sb.dblocks) {
    throw xfsError('extent points outside the filesystem');
  }
  return extent;
}

function validateExtents(extents: XfsExtent[]): XfsExtent[] {
  extents.sort((a, b) => a.logicalBlock - b.logicalBlock);
  for (let i = 0; i < extents.length; i++) {
    if (extents[i].blockCount <= 0) throw xfsError('extent has zero length');
    if (i > 0 && extents[i - 1].logicalBlock + extents[i - 1].blockCount > extents[i].logicalBlock) {
      throw xfsError('overlapping extents in inode data fork');
    }
  }
  return extents;
}

function readBmbtExtents(reader: PartitionReader, sb: XfsSuperblock, inode: XfsInode): XfsExtent[] {
  const fork = inode.dataFork;
  if (fork.length < 4) throw xfsError('BMBT root is truncated');
  const rootLevel = fork.readUInt16BE(0);
  const rootNumrecs = fork.readUInt16BE(2);
  if (rootLevel < 1 || rootLevel > 10) throw xfsError(`invalid BMBT root level ${rootLevel}`);
  const rootMaxrecs = Math.floor((fork.length - 4) / 16);
  if (rootNumrecs > rootMaxrecs || rootNumrecs === 0) throw xfsError('invalid BMBT root record count');
  const headerSize = sb.hasCrc ? 72 : 24;
  const blockSize = sb.blocksize;
  const maxrecs = Math.floor((blockSize - headerSize) / 16);
  const extents: XfsExtent[] = [];
  const visited = new Set<number>();

  const visit = (fsb: number, expectedLevel: number, depth: number): void => {
    if (depth > 10) throw xfsError('BMBT tree is too deep');
    if (!Number.isSafeInteger(fsb) || fsb < 0 || fsb >= sb.dblocks) throw xfsError('BMBT block pointer is outside the filesystem');
    if (visited.has(fsb)) throw xfsError('BMBT tree contains a loop');
    visited.add(fsb);
    const block = readExact(reader, fsb * blockSize, blockSize, 'BMBT block');
    const magic = block.readUInt32BE(0);
    const expectedMagic = sb.hasCrc ? XFS_BMAP_CRC_MAGIC : XFS_BMAP_MAGIC;
    if (magic !== expectedMagic) throw xfsError('bad BMBT block magic');
    if (sb.hasCrc) verifyXfsCrc(block, 64, 'BMBT block');
    const level = block.readUInt16BE(4);
    const numrecs = block.readUInt16BE(6);
    if (level !== expectedLevel) throw xfsError('BMBT block level mismatch');
    if (numrecs > maxrecs) throw xfsError('BMBT block has too many records');
    if (level === 0) {
      for (let i = 0; i < numrecs; i++) {
        extents.push(parseBmbtRecord(block, headerSize + i * 16, sb));
      }
      return;
    }
    const keyBytes = maxrecs * 8;
    for (let i = 0; i < numrecs; i++) {
      const ptrOffset = headerSize + keyBytes + i * 8;
      const child = Number(block.readBigUInt64BE(ptrOffset));
      visit(child, level - 1, depth + 1);
    }
  };

  if (rootLevel === 1) {
    // Root pointers are leaf blocks.
    const keyBytes = rootMaxrecs * 8;
    for (let i = 0; i < rootNumrecs; i++) {
      const ptrOffset = 4 + keyBytes + i * 8;
      const child = Number(fork.readBigUInt64BE(ptrOffset));
      visit(child, 0, 1);
    }
  } else {
    const keyBytes = rootMaxrecs * 8;
    for (let i = 0; i < rootNumrecs; i++) {
      const ptrOffset = 4 + keyBytes + i * 8;
      const child = Number(fork.readBigUInt64BE(ptrOffset));
      visit(child, rootLevel - 1, 1);
    }
  }
  return validateExtents(extents);
}

export function readXfsInode(reader: PartitionReader, sb: XfsSuperblock, ino: number): XfsInode {
  const { agno, agbno, offset } = xfsDecodeInode(sb, ino);
  const blockOffset = xfsAgBaseByte(sb, agno) + agbno * sb.blocksize;
  const raw = readExact(reader, blockOffset + offset * sb.inodesize, sb.inodesize, `inode ${ino}`);
  if (raw.readUInt16BE(0) !== XFS_DINODE_MAGIC) throw xfsError(`inode ${ino} has bad magic`);
  const version = raw[4];
  if (version !== 2 && version !== 3) throw xfsError(`inode ${ino} has unsupported version ${version}`);
  if (version === 3 && sb.version < 5) throw xfsError(`v3 inode ${ino} in a non-CRC filesystem`);
  const coreSize = version === 3 ? XFS_DINODE_V3_SIZE : XFS_DINODE_V2_CORE_SIZE;
  if (sb.inodesize < coreSize) throw xfsError('inode size is smaller than the inode core');
  if (sb.hasCrc && version === 3) verifyXfsCrc(raw, 100, `inode ${ino}`);
  const flags2 = version === 3 ? raw.readBigUInt64BE(120) : 0n;
  if (flags2 & XFS_DIFLAG2_METADATA) throw xfsError(`inode ${ino} is an internal metadata inode`);
  if (version === 3) {
    const diIno = raw.readBigUInt64BE(152);
    if (diIno !== BigInt(ino)) throw xfsError(`inode ${ino} number does not match its location`);
  }
  const mode = raw.readUInt16BE(2);
  const format = raw[5];
  const flags = raw.readUInt16BE(90);
  if (flags & XFS_DIFLAG_REALTIME) throw xfsError(`inode ${ino} stores realtime data, which is not supported`);
  const size = Number(raw.readBigUInt64BE(56));
  if (!Number.isSafeInteger(size) || size < 0) throw xfsError(`inode ${ino} has an invalid size`);
  const forkoff = raw[82];
  // di_forkoff is measured in 8-byte units from the start of the literal area
  // (right after the inode core), not from the start of the inode.
  const literalSize = sb.inodesize - coreSize;
  const dataForkSize = forkoff !== 0 ? forkoff * 8 : literalSize;
  if (dataForkSize <= 0 || dataForkSize > literalSize) {
    throw xfsError(`inode ${ino} has an invalid fork offset`);
  }
  if (coreSize + dataForkSize > raw.length) throw xfsError(`inode ${ino} data fork is out of range`);
  const dataFork = Buffer.from(raw.subarray(coreSize, coreSize + dataForkSize));

  const nrext64 = version === 3 && (flags2 & XFS_DIFLAG2_NREXT64) !== 0n;
  let nextents: number;
  if (nrext64) {
    const big = raw.readBigUInt64BE(24);
    if (big > BigInt(Number.MAX_SAFE_INTEGER)) throw xfsError(`inode ${ino} has too many extents`);
    nextents = Number(big);
  } else {
    nextents = raw.readUInt32BE(76);
  }

  const bigtime = version === 3 && (flags2 & XFS_DIFLAG2_BIGTIME) !== 0n;
  let mtimeUnixSeconds: number;
  let mtimeNsec: number;
  if (bigtime) {
    const ns = raw.readBigUInt64BE(40);
    const unixSeconds = ns / 1_000_000_000n - 2147483648n;
    mtimeUnixSeconds = Number(unixSeconds);
    mtimeNsec = Number(ns % 1_000_000_000n);
  } else {
    mtimeUnixSeconds = raw.readInt32BE(40);
    mtimeNsec = raw.readUInt32BE(44);
  }
  const mtimeT100ns = (mtimeUnixSeconds + 11644473600) * 1e7 + Math.floor(mtimeNsec / 100);

  const fileType = mode & 0xf000;
  const kind: XfsInodeKind =
    fileType === 0x4000 ? 'dir' : fileType === 0x8000 ? 'file' : fileType === 0xa000 ? 'symlink' : 'other';
  if (format !== 1 && format !== 2 && format !== 3) {
    if (kind === 'other') {
      // Device nodes etc. carry a device number in the data fork.
      return {
        ino, mode, version, format, kind, size, mtimeT100ns, mtimeUnixSeconds, flags, flags2,
        coreSize, dataFork, literal: false, extents: []
      };
    }
    throw xfsError(`inode ${ino} has unsupported data fork format ${format}`);
  }
  if (format === 1 && size > dataFork.length) {
    throw xfsError(`inode ${ino} literal data is larger than its data fork`);
  }

  const inode: XfsInode = {
    ino, mode, version, format, kind, size, mtimeT100ns, mtimeUnixSeconds, flags, flags2,
    coreSize, dataFork, literal: format === 1, extents: []
  };
  if (format === 2) {
    if (nextents * 16 > dataFork.length) throw xfsError(`inode ${ino} extent list is larger than its data fork`);
    const extents: XfsExtent[] = [];
    for (let i = 0; i < nextents; i++) extents.push(parseBmbtRecord(dataFork, i * 16, sb));
    inode.extents = validateExtents(extents);
  } else if (format === 3) {
    inode.extents = readBmbtExtents(reader, sb, inode);
  }
  return inode;
}

// ---------------------------------------------------------------------------
// Reading file data
// ---------------------------------------------------------------------------

function forEachExtentChunk(
  reader: PartitionReader,
  sb: XfsSuperblock,
  inode: XfsInode,
  offsetBytes: number,
  lengthBytes: number,
  emit: (chunk: Buffer) => void
): void {
  if (lengthBytes <= 0) return;
  const blockSize = sb.blocksize;
  const extents = inode.extents;
  const endByte = offsetBytes + lengthBytes;
  const firstBlock = Math.floor(offsetBytes / blockSize);
  const lastBlock = Math.floor((endByte - 1) / blockSize);
  let extIndex = 0;
  while (extIndex < extents.length && extents[extIndex].logicalBlock + extents[extIndex].blockCount <= firstBlock) {
    extIndex++;
  }
  for (let block = firstBlock; block <= lastBlock; block++) {
    while (extIndex < extents.length && extents[extIndex].logicalBlock + extents[extIndex].blockCount <= block) {
      extIndex++;
    }
    const ext = extIndex < extents.length && extents[extIndex].logicalBlock <= block ? extents[extIndex] : null;
    const blockStart = block * blockSize;
    const from = Math.max(offsetBytes, blockStart);
    const to = Math.min(endByte, blockStart + blockSize);
    if (to <= from) continue;
    if (ext && !ext.unwritten) {
      const physical = ext.physicalBlock + (block - ext.logicalBlock);
      const blockData = readExact(reader, physical * blockSize, blockSize, 'file block');
      if (from === blockStart && to === blockStart + blockSize) {
        emit(Buffer.from(blockData));
      } else {
        emit(Buffer.from(blockData.subarray(from - blockStart, to - blockStart)));
      }
    } else {
      emit(Buffer.alloc(to - from));
    }
  }
}

/** Stream a regular file's bytes in chunks (sparse/unwritten extents read as zeroes). */
export function forEachXfsFileChunk(
  reader: PartitionReader,
  sb: XfsSuperblock,
  inode: XfsInode,
  emit: (chunk: Buffer) => void
): void {
  if (inode.kind !== 'file') throw xfsError(`inode ${inode.ino} is not a regular file`);
  if (inode.size === 0) return;
  if (inode.literal) {
    const data = inode.dataFork.subarray(0, inode.size);
    const CHUNK = 1024 * 1024;
    for (let pos = 0; pos < data.length; pos += CHUNK) {
      emit(Buffer.from(data.subarray(pos, Math.min(data.length, pos + CHUNK))));
    }
    return;
  }
  forEachExtentInChunks(reader, sb, inode, 0, inode.size, 1024 * 1024, emit);
}

function forEachExtentInChunks(
  reader: PartitionReader,
  sb: XfsSuperblock,
  inode: XfsInode,
  offsetBytes: number,
  lengthBytes: number,
  chunkBytes: number,
  emit: (chunk: Buffer) => void
): void {
  const blockSize = sb.blocksize;
  const chunkBlocks = Math.max(1, Math.floor(chunkBytes / blockSize));
  let done = 0;
  while (done < lengthBytes) {
    const chunkLength = Math.min(chunkBlocks * blockSize, lengthBytes - done);
    const parts: Buffer[] = [];
    forEachExtentChunk(reader, sb, inode, offsetBytes + done, chunkLength, (part) => parts.push(part));
    const chunk = Buffer.concat(parts);
    if (chunk.length !== chunkLength) throw xfsError(`file ${inode.ino} range read returned a short chunk`);
    emit(chunk);
    done += chunkLength;
  }
}

export function readXfsFileData(reader: PartitionReader, sb: XfsSuperblock, inode: XfsInode): Buffer {
  if (inode.kind !== 'file') throw xfsError(`inode ${inode.ino} is not a regular file`);
  if (inode.size > 1024 * 1024 * 1024) throw xfsError(`file is too large to read into memory (${inode.size} bytes)`);
  const parts: Buffer[] = [];
  let total = 0;
  forEachXfsFileChunk(reader, sb, inode, (chunk) => {
    parts.push(chunk);
    total += chunk.length;
  });
  if (total !== inode.size) throw xfsError(`file ${inode.ino} produced ${total} bytes, expected ${inode.size}`);
  return Buffer.concat(parts, total);
}

/** Read bytes from a file's data fork at an arbitrary file offset without a size clamp. */
function readFileRange(
  reader: PartitionReader,
  sb: XfsSuperblock,
  inode: XfsInode,
  offsetBytes: number,
  lengthBytes: number,
  what: string
): Buffer {
  if (offsetBytes < 0 || lengthBytes < 0 || !Number.isSafeInteger(offsetBytes) || !Number.isSafeInteger(lengthBytes)) {
    throw xfsError(`${what} read is out of range`);
  }
  if (lengthBytes === 0) return Buffer.alloc(0);
  const parts: Buffer[] = [];
  let total = 0;
  forEachExtentChunk(reader, sb, inode, offsetBytes, lengthBytes, (chunk) => {
    parts.push(chunk);
    total += chunk.length;
  });
  if (total !== lengthBytes) throw xfsError(`${what} could not be read completely`);
  return Buffer.concat(parts, total);
}

// ---------------------------------------------------------------------------
// Directories (v2: shortform, block, leaf, node)
// ---------------------------------------------------------------------------

export interface XfsDirEntry {
  name: string;
  ino: number;
  /** Directory entry file type (when the ftype feature is enabled). */
  ftype?: number;
}

function parseShortformDir(data: Buffer, sb: XfsSuperblock): XfsDirEntry[] {
  if (data.length < 6) throw xfsError('shortform directory is truncated');
  const count = data[0];
  const i8count = data[1];
  const headerSize = i8count === 0 ? 6 : 10;
  if (data.length < headerSize) throw xfsError('shortform directory header is truncated');
  let offset = headerSize;
  const entries: XfsDirEntry[] = [];
  for (let i = 0; i < count; i++) {
    if (offset + 3 > data.length) throw xfsError('shortform directory entry is truncated');
    const namelen = data[offset];
    offset += 3; // namelen + saved offset (2 bytes)
    if (namelen === 0 || offset + namelen > data.length) throw xfsError('shortform directory entry has an invalid name length');
    const name = data.toString('utf8', offset, offset + namelen);
    offset += namelen;
    let ftype: number | undefined;
    if (sb.hasFtype) {
      if (offset >= data.length) throw xfsError('shortform directory entry is truncated');
      ftype = data[offset++];
    }
    let ino: number;
    if (i8count !== 0) {
      if (offset + 8 > data.length) throw xfsError('shortform directory inode is truncated');
      ino = Number(data.readBigUInt64BE(offset) & 0x00ffffffffffffffn);
      offset += 8;
    } else {
      if (offset + 4 > data.length) throw xfsError('shortform directory inode is truncated');
      ino = data.readUInt32BE(offset);
      offset += 4;
    }
    if (!Number.isSafeInteger(ino) || ino === 0) throw xfsError('shortform directory entry has an invalid inode number');
    if (name !== '.' && name !== '..') entries.push({ name, ino, ...(ftype !== undefined ? { ftype } : {}) });
  }
  return entries;
}

function parseDataEntryAt(
  block: Buffer,
  offset: number,
  end: number,
  sb: XfsSuperblock
): { entry: XfsDirEntry; next: number } | { free: true; next: number } {
  if (offset + 4 > end) throw xfsError('directory block entry is truncated');
  const freetag = block.readUInt16BE(offset);
  if (freetag === XFS_DIR2_DATA_FREE_TAG) {
    const length = block.readUInt16BE(offset + 2);
    if (length < 8 || length % 8 !== 0 || offset + length > end) {
      throw xfsError('directory free-space entry is invalid');
    }
    return { free: true, next: offset + length };
  }
  if (offset + 9 > end) throw xfsError('directory entry header is truncated');
  const ino = Number(block.readBigUInt64BE(offset));
  const namelen = block[offset + 8];
  if (namelen === 0 || namelen > 255) throw xfsError('directory entry has an invalid name length');
  const ftypeSize = sb.hasFtype ? 1 : 0;
  const recordSize = roundUp(9 + namelen + ftypeSize + 2, 8);
  if (offset + recordSize > end) throw xfsError('directory entry extends past the block data');
  const tag = block.readUInt16BE(offset + recordSize - 2);
  if (tag !== offset) throw xfsError('directory entry tag mismatch');
  const name = block.toString('utf8', offset + 9, offset + 9 + namelen);
  const ftype = sb.hasFtype ? block[offset + 9 + namelen] : undefined;
  if (!Number.isSafeInteger(ino) || ino === 0) throw xfsError('directory entry has an invalid inode number');
  return {
    entry: { name, ino, ...(ftype !== undefined ? { ftype } : {}) },
    next: offset + recordSize
  };
}

function parseDataEntries(
  block: Buffer,
  start: number,
  end: number,
  sb: XfsSuperblock
): XfsDirEntry[] {
  const entries: XfsDirEntry[] = [];
  let offset = start;
  while (offset < end) {
    const parsed = parseDataEntryAt(block, offset, end, sb);
    if (!('free' in parsed)) {
      if (parsed.entry.name !== '.' && parsed.entry.name !== '..') entries.push(parsed.entry);
    }
    if (parsed.next <= offset) throw xfsError('directory entry loop');
    offset = parsed.next;
  }
  return entries;
}

function dirDataHeaderSize(hasCrc: boolean): number {
  // v4: magic + 3 * bestfree; v5: dir3_blk_hdr + best_free + pad.
  return hasCrc ? 64 : 16;
}

function parseBlockDir(block: Buffer, sb: XfsSuperblock): XfsDirEntry[] {
  if (block.length < 24) throw xfsError('directory block is truncated');
  const count = block.readUInt32BE(block.length - 8);
  const stale = block.readUInt32BE(block.length - 4);
  if (count > (block.length - 8) / 8 || stale > count) throw xfsError('directory block leaf count is invalid');
  const dataEnd = block.length - 8 - count * 8;
  const start = dirDataHeaderSize(sb.hasCrc);
  if (dataEnd < start) throw xfsError('directory block has no data area');
  return parseDataEntries(block, start, dataEnd, sb);
}

function parseLeafEntries(block: Buffer, expectedSpaceLeaf: boolean): Array<{ address: number }> {
  if (block.length < 16) throw xfsError('directory leaf block is truncated');
  const magic = block.readUInt16BE(8);
  let headerSize: number;
  let isV3: boolean;
  if (magic === XFS_DIR2_LEAF1_MAGIC || magic === XFS_DIR2_LEAFN_MAGIC) {
    headerSize = 16;
    isV3 = false;
  } else if (magic === XFS_DIR3_LEAF1_MAGIC || magic === XFS_DIR3_LEAFN_MAGIC) {
    headerSize = 64;
    isV3 = true;
  } else {
    throw xfsError(`unexpected directory leaf magic 0x${magic.toString(16)}`);
  }
  if (isV3 !== expectedSpaceLeaf) throw xfsError('directory leaf header version mismatch');
  const count = block.readUInt16BE(isV3 ? 56 : 12);
  if (headerSize + count * 8 > block.length) throw xfsError('directory leaf entries are out of range');
  const entries: Array<{ address: number }> = [];
  for (let i = 0; i < count; i++) {
    const offset = headerSize + i * 8;
    const address = block.readUInt32BE(offset + 4);
    if (address === XFS_DIR2_NULL_DATAPTR) continue;
    entries.push({ address });
  }
  return entries;
}

function readLeafEntries(
  reader: PartitionReader,
  sb: XfsSuperblock,
  inode: XfsInode,
  leafBlock: Buffer
): XfsDirEntry[] {
  const entries: XfsDirEntry[] = [];
  const seenBlocks = new Map<number, Buffer>();
  for (const leaf of parseLeafEntries(leafBlock, sb.hasCrc)) {
    const byteOffset = leaf.address * 8;
    const db = Math.floor(byteOffset / sb.dirBlockSize);
    const off = byteOffset % sb.dirBlockSize;
    let dataBlock = seenBlocks.get(db);
    if (!dataBlock) {
      dataBlock = readFileRange(reader, sb, inode, db * sb.dirBlockSize, sb.dirBlockSize, 'directory data block');
      const magic = dataBlock.readUInt32BE(0);
      const expected = sb.hasCrc ? XFS_DIR3_DATA_MAGIC : XFS_DIR2_DATA_MAGIC;
      if (magic !== expected) throw xfsError('directory data block has bad magic');
      seenBlocks.set(db, dataBlock);
    }
    const parsed = parseDataEntryAt(dataBlock, off, sb.dirBlockSize, sb);
    if ('free' in parsed) throw xfsError('directory leaf points at free space');
    if (parsed.entry.name !== '.' && parsed.entry.name !== '..') entries.push(parsed.entry);
  }
  return entries;
}

function parseNodeEntries(block: Buffer, isV3: boolean): number[] {
  const magic = block.readUInt16BE(8);
  if (magic !== (isV3 ? XFS_DA3_NODE_MAGIC : XFS_DA_NODE_MAGIC)) throw xfsError('bad directory node magic');
  const headerSize = isV3 ? 64 : 16;
  const count = block.readUInt16BE(isV3 ? 56 : 12);
  if (headerSize + count * 8 > block.length) throw xfsError('directory node entries are out of range');
  const children: number[] = [];
  for (let i = 0; i < count; i++) {
    children.push(block.readUInt32BE(headerSize + i * 8 + 4));
  }
  return children;
}

function readDirectoryBlock(
  reader: PartitionReader,
  sb: XfsSuperblock,
  inode: XfsInode,
  fileOffset: number,
  what: string
): Buffer {
  return readFileRange(reader, sb, inode, fileOffset, sb.dirBlockSize, what);
}

/** Parse a v2 directory inode's entries. Returns names without "." and "..". */
export function readXfsDirectory(
  reader: PartitionReader,
  sb: XfsSuperblock,
  inode: XfsInode
): XfsDirEntry[] {
  if (inode.kind !== 'dir') throw xfsError(`inode ${inode.ino} is not a directory`);
  if (inode.literal) {
    const data = inode.dataFork.subarray(0, inode.size);
    return parseShortformDir(data, sb);
  }
  const first = readDirectoryBlock(reader, sb, inode, 0, 'directory block');
  const magic = first.readUInt32BE(0);
  if (magic === XFS_DIR2_BLOCK_MAGIC || magic === XFS_DIR3_BLOCK_MAGIC) {
    const isV3 = magic === XFS_DIR3_BLOCK_MAGIC;
    if (isV3 !== sb.hasCrc) throw xfsError('directory block version does not match the filesystem');
    return parseBlockDir(first, sb);
  }
  if (magic !== (sb.hasCrc ? XFS_DIR3_DATA_MAGIC : XFS_DIR2_DATA_MAGIC)) {
    throw xfsError(`unrecognised directory block magic 0x${magic.toString(16)}`);
  }
  // Leaf or node format: walk the leaf/free-space btree rooted at leaf space 0.
  const entries: XfsDirEntry[] = [];
  const visited = new Set<number>();
  const visit = (fileOffset: number, depth: number): void => {
    if (depth > 8) throw xfsError('directory btree is too deep');
    if (visited.has(fileOffset)) throw xfsError('directory btree contains a loop');
    visited.add(fileOffset);
    const block = readDirectoryBlock(reader, sb, inode, fileOffset, 'directory leaf block');
    const leafMagic = block.readUInt16BE(8);
    if (
      leafMagic === XFS_DIR2_LEAF1_MAGIC ||
      leafMagic === XFS_DIR2_LEAFN_MAGIC ||
      leafMagic === XFS_DIR3_LEAF1_MAGIC ||
      leafMagic === XFS_DIR3_LEAFN_MAGIC
    ) {
      entries.push(...readLeafEntries(reader, sb, inode, block));
      return;
    }
    if (leafMagic === XFS_DA_NODE_MAGIC || leafMagic === XFS_DA3_NODE_MAGIC) {
      const isV3 = leafMagic === XFS_DA3_NODE_MAGIC;
      if (isV3 !== sb.hasCrc) throw xfsError('directory node version does not match the filesystem');
      for (const child of parseNodeEntries(block, isV3)) {
        // Child pointers are absolute directory file block numbers (dablk),
        // inside [leaf space start, free space start).
        const childBytes = child * sb.blocksize;
        if (childBytes < XFS_DIR2_LEAF_OFFSET || childBytes >= XFS_DIR2_FREE_OFFSET) {
          throw xfsError('directory node child pointer lies outside the leaf space');
        }
        visit(childBytes, depth + 1);
      }
      return;
    }
    throw xfsError(`unexpected directory leaf/node magic 0x${leafMagic.toString(16)}`);
  };
  visit(XFS_DIR2_LEAF_OFFSET, 0);
  return entries;
}

// ---------------------------------------------------------------------------
// Allocation groups and the free-space tree (used-block map and grow)
// ---------------------------------------------------------------------------

export interface XfsAgf {
  seqno: number;
  length: number;
  bnoRoot: number;
  cntRoot: number;
  rmapRoot: number;
  bnoLevel: number;
  cntLevel: number;
  rmapLevel: number;
  flfirst: number;
  fllast: number;
  flcount: number;
  freeblks: number;
  longest: number;
  btreeblks: number;
  rmapBlocks: number;
  refcountBlocks: number;
  refcountRoot: number;
  refcountLevel: number;
}

export interface XfsAgi {
  seqno: number;
  length: number;
  count: number;
  root: number;
  level: number;
  freecount: number;
  freeRoot: number;
  freeLevel: number;
}

export function readXfsAgf(reader: PartitionReader, sb: XfsSuperblock, agno: number): { agf: XfsAgf; raw: Buffer } {
  const base = xfsAgBaseByte(sb, agno);
  const raw = readExact(reader, base + sb.sectsize, sb.sectsize, `AGF ${agno}`);
  if (raw.length < 64 || raw.readUInt32BE(0) !== XFS_AGF_MAGIC) throw xfsError(`AGF ${agno} has bad magic`);
  if (raw.readUInt32BE(4) !== 1) throw xfsError(`AGF ${agno} has an unsupported version`);
  if (sb.hasCrc) verifyXfsCrc(raw, 216, `AGF ${agno}`);
  const agf: XfsAgf = {
    seqno: raw.readUInt32BE(8),
    length: raw.readUInt32BE(12),
    bnoRoot: raw.readUInt32BE(16),
    cntRoot: raw.readUInt32BE(20),
    rmapRoot: raw.readUInt32BE(24),
    bnoLevel: raw.readUInt32BE(28),
    cntLevel: raw.readUInt32BE(32),
    rmapLevel: raw.readUInt32BE(36),
    flfirst: raw.readUInt32BE(40),
    fllast: raw.readUInt32BE(44),
    flcount: raw.readUInt32BE(48),
    freeblks: raw.readUInt32BE(52),
    longest: raw.readUInt32BE(56),
    btreeblks: raw.readUInt32BE(60),
    rmapBlocks: raw.readUInt32BE(80),
    refcountBlocks: raw.readUInt32BE(84),
    refcountRoot: raw.readUInt32BE(88),
    refcountLevel: raw.readUInt32BE(92)
  };
  if (agf.seqno !== agno) throw xfsError(`AGF ${agno} sequence number mismatch`);
  if (agf.length !== xfsAgLength(sb, agno)) throw xfsError(`AGF ${agno} length does not match the superblock`);
  if (agf.bnoLevel < 1 || agf.cntLevel < 1) throw xfsError(`AGF ${agno} has invalid free-space btree levels`);
  if (agf.freeblks > agf.length || agf.longest > agf.freeblks) throw xfsError(`AGF ${agno} has invalid free-space counters`);
  return { agf, raw };
}

export function readXfsAgi(reader: PartitionReader, sb: XfsSuperblock, agno: number): { agi: XfsAgi; raw: Buffer } {
  const base = xfsAgBaseByte(sb, agno);
  const raw = readExact(reader, base + 2 * sb.sectsize, sb.sectsize, `AGI ${agno}`);
  if (raw.length < 64 || raw.readUInt32BE(0) !== XFS_AGI_MAGIC) throw xfsError(`AGI ${agno} has bad magic`);
  if (raw.readUInt32BE(4) !== 1) throw xfsError(`AGI ${agno} has an unsupported version`);
  if (sb.hasCrc) verifyXfsCrc(raw, 312, `AGI ${agno}`);
  const agi: XfsAgi = {
    seqno: raw.readUInt32BE(8),
    length: raw.readUInt32BE(12),
    count: raw.readUInt32BE(16),
    root: raw.readUInt32BE(20),
    level: raw.readUInt32BE(24),
    freecount: raw.readUInt32BE(28),
    ...(raw.length >= 336
      ? { freeRoot: raw.readUInt32BE(328), freeLevel: raw.readUInt32BE(332) }
      : { freeRoot: 0, freeLevel: 0 })
  };
  if (agi.seqno !== agno) throw xfsError(`AGI ${agno} sequence number mismatch`);
  if (agi.length !== xfsAgLength(sb, agno)) throw xfsError(`AGI ${agno} length does not match the superblock`);
  return { agi, raw };
}

export interface XfsAllocRecord {
  start: number;
  count: number;
}

/** Header bytes of an allocation btree block (short-form pointers). */
export function xfsAllocBtreeHeaderSize(hasCrc: boolean): number {
  return hasCrc ? 56 : 16;
}

export function xfsAllocBtreeMagic(tree: 'bno' | 'cnt', hasCrc: boolean): number {
  if (tree === 'bno') return hasCrc ? XFS_ABTB_CRC_MAGIC : XFS_ABTB_MAGIC;
  return hasCrc ? XFS_ABTC_CRC_MAGIC : XFS_ABTC_MAGIC;
}

/** Validate an allocation btree block header and return its level/records. */
export function parseXfsAllocBtreeBlock(
  block: Buffer,
  sb: XfsSuperblock,
  tree: 'bno' | 'cnt',
  agLength: number
): { level: number; records: XfsAllocRecord[]; maxrecs: number } {
  const headerSize = xfsAllocBtreeHeaderSize(sb.hasCrc);
  if (block.length < headerSize + 8) throw xfsError('free-space btree block is truncated');
  if (block.readUInt32BE(0) !== xfsAllocBtreeMagic(tree, sb.hasCrc)) {
    throw xfsError('free-space btree block has bad magic');
  }
  if (sb.hasCrc) verifyXfsCrc(block, 52, 'free-space btree block');
  const level = block.readUInt16BE(4);
  const numrecs = block.readUInt16BE(6);
  if (level > 8) throw xfsError('free-space btree block has an invalid level');
  const maxrecs = level === 0
    ? Math.floor((block.length - headerSize) / 8)
    : Math.floor((block.length - headerSize) / 12);
  if (numrecs > maxrecs) throw xfsError('free-space btree block has too many records');
  const records: XfsAllocRecord[] = [];
  if (level === 0) {
    for (let i = 0; i < numrecs; i++) {
      const offset = headerSize + i * 8;
      const start = block.readUInt32BE(offset);
      const count = block.readUInt32BE(offset + 4);
      if (count === 0 || start + count > agLength) throw xfsError('free-space extent is out of range');
      records.push({ start, count });
    }
  }
  return { level, records, maxrecs };
}

/** Collect all free-space records from an allocation btree rooted at `rootAgbno`. */
export function readXfsAllocBtree(
  reader: PartitionReader,
  sb: XfsSuperblock,
  agno: number,
  rootAgbno: number,
  rootBlockLevel: number,
  tree: 'bno' | 'cnt'
): XfsAllocRecord[] {
  const agLength = xfsAgLength(sb, agno);
  const agBase = xfsAgBaseByte(sb, agno);
  const records: XfsAllocRecord[] = [];
  const visited = new Set<number>();
  const visit = (agbno: number, expectedLevel: number, depth: number): void => {
    if (depth > 10) throw xfsError('free-space btree is too deep');
    if (agbno >= agLength) throw xfsError('free-space btree pointer is outside the allocation group');
    if (visited.has(agbno)) throw xfsError('free-space btree contains a loop');
    visited.add(agbno);
    const block = readExact(reader, agBase + agbno * sb.blocksize, sb.blocksize, 'free-space btree block');
    const parsed = parseXfsAllocBtreeBlock(block, sb, tree, agLength);
    if (parsed.level !== expectedLevel) throw xfsError('free-space btree level mismatch');
    if (parsed.level === 0) {
      records.push(...parsed.records);
      return;
    }
    const keyBytes = parsed.maxrecs * 8;
    const headerSize = xfsAllocBtreeHeaderSize(sb.hasCrc);
    const numrecs = block.readUInt16BE(6);
    for (let i = 0; i < numrecs; i++) {
      const child = block.readUInt32BE(headerSize + keyBytes + i * 4);
      visit(child, parsed.level - 1, depth + 1);
    }
  };
  if (rootBlockLevel < 0 || rootBlockLevel > 8) throw xfsError('invalid free-space btree root level');
  visit(rootAgbno, rootBlockLevel, 0);
  return records;
}

/** Collect every free extent of the filesystem from the per-AG bnobt trees. */
export function collectXfsFreeExtents(reader: PartitionReader, sb: XfsSuperblock): XfsAllocRecord[] {
  const out: XfsAllocRecord[] = [];
  for (let agno = 0; agno < sb.agcount; agno++) {
    const { agf } = readXfsAgf(reader, sb, agno);
    const agRecords = readXfsAllocBtree(reader, sb, agno, agf.bnoRoot, agf.bnoLevel - 1, 'bno');
    const agLength = xfsAgLength(sb, agno);
    // Validate ordering / non-overlap of free extents within the AG.
    for (let i = 0; i < agRecords.length; i++) {
      if (agRecords[i].count === 0 || agRecords[i].start + agRecords[i].count > agLength) {
        throw xfsError(`free-space extent in AG ${agno} is out of range`);
      }
      if (i > 0 && agRecords[i - 1].start + agRecords[i - 1].count > agRecords[i].start) {
        throw xfsError(`free-space extents in AG ${agno} overlap or are unsorted`);
      }
    }
    out.push(...agRecords);
  }
  return out;
}
