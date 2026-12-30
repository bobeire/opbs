import { inflateSync } from 'zlib';
import type { PartitionReader } from '../image-browse';

/**
 * Read-only Btrfs reader for single-device filesystems.
 *
 * Supported: CRC32C metadata checksums, single/DUP chunks on one device,
 * chunk/root/FS trees with multi-level nodes, default subvolume selection,
 * inode items, DIR_ITEM directories, inline and regular/prealloc file
 * extents, sparse holes and zlib-compressed extents.
 *
 * Fail-closed refusals: multi-device filesystems, any RAID profile other than
 * single/DUP, unsupported incompat flags (including encryption and zoned),
 * unknown checksum algorithms, unreadable metadata checksums, zstd/lzo data
 * compression, and extents outside a mapped chunk. Metadata is cached by
 * logical block address; data extents are read on demand.
 */

export const BTRFS_SUPER_INFO_OFFSET = 65536;
export const BTRFS_SUPER_INFO_SIZE = 4096;
export const BTRFS_ROOT_INODE = 256;
export const BTRFS_STREAM_CHUNK_BYTES = 8 * 1024 * 1024;
export const BTRFS_FS_TREE_OBJECTID = 5;

const BTRFS_MAGIC_BYTES = Buffer.from('_BHRfS_M', 'ascii');
const BTRFS_CSUM_SIZE = 32;
const BTRFS_HEADER_SIZE = 101;
const BTRFS_DISK_KEY_SIZE = 17;
const BTRFS_ITEM_SIZE = 25;
const BTRFS_KEY_PTR_SIZE = 33;
const BTRFS_MAX_LEVEL = 8;
const BTRFS_SYSTEM_CHUNK_ARRAY_OFFSET = 811;
const BTRFS_METADATA_UUID_OFFSET = 571;

const BTRFS_ROOT_ITEM_KEY = 132;
const BTRFS_INODE_ITEM_KEY = 1;
const BTRFS_DIR_ITEM_KEY = 84;
const BTRFS_EXTENT_DATA_KEY = 108;
const BTRFS_CHUNK_ITEM_KEY = 228;
const BTRFS_ROOT_TREE_DIR_OBJECTID = 6n;
const BTRFS_FIRST_CHUNK_TREE_OBJECTID = 256n;

const BTRFS_ROOT_ITEM_LEGACY_SIZE = 239;
const BTRFS_INODE_ITEM_SIZE = 160;
const BTRFS_DIR_ITEM_HEADER_SIZE = 30;
const BTRFS_FILE_EXTENT_HEADER_SIZE = 53;
const BTRFS_FILE_EXTENT_INLINE_HEADER_SIZE = 21;

const BTRFS_FILE_EXTENT_INLINE = 0;
const BTRFS_FILE_EXTENT_REG = 1;
const BTRFS_FILE_EXTENT_PREALLOC = 2;

const BTRFS_COMPRESS_NONE = 0;
const BTRFS_COMPRESS_ZLIB = 1;
const BTRFS_COMPRESS_LZO = 2;
const BTRFS_COMPRESS_ZSTD = 3;

const BTRFS_BLOCK_GROUP_DATA = 1 << 0;
const BTRFS_BLOCK_GROUP_SYSTEM = 1 << 1;
const BTRFS_BLOCK_GROUP_METADATA = 1 << 2;
const BTRFS_BLOCK_GROUP_DUP = 1 << 5;
const BTRFS_BLOCK_GROUP_PROFILE_MASK = 0x7f8; // RAID0|RAID1|DUP|RAID10|RAID5|RAID6|RAID1C3|RAID1C4

// Incompat feature bits.
const BTRFS_INCOMPAT_MIXED_BACKREF = 1 << 0;
const BTRFS_INCOMPAT_DEFAULT_SUBVOL = 1 << 1;
const BTRFS_INCOMPAT_MIXED_GROUPS = 1 << 2;
const BTRFS_INCOMPAT_COMPRESS_LZO = 1 << 3;
const BTRFS_INCOMPAT_COMPRESS_ZSTD = 1 << 4;
const BTRFS_INCOMPAT_BIG_METADATA = 1 << 5;
const BTRFS_INCOMPAT_EXTENDED_IREF = 1 << 6;
const BTRFS_INCOMPAT_RAID56 = 1 << 7;
const BTRFS_INCOMPAT_SKINNY_METADATA = 1 << 8;
const BTRFS_INCOMPAT_NO_HOLES = 1 << 9;
const BTRFS_INCOMPAT_METADATA_UUID = 1 << 10;
const BTRFS_INCOMPAT_RAID1C34 = 1 << 11;
const BTRFS_INCOMPAT_ZONED = 1 << 12;
const BTRFS_INCOMPAT_EXTENT_TREE_V2 = 1 << 13;
const BTRFS_INCOMPAT_RAID_STRIPE_TREE = 1 << 14;
const BTRFS_INCOMPAT_ENCRYPT = 1 << 15;
const BTRFS_INCOMPAT_SIMPLE_QUOTA = 1 << 16;
const BTRFS_INCOMPAT_REMAP_TREE = 1 << 17;

const BTRFS_INCOMPAT_SUPPORTED =
  BTRFS_INCOMPAT_MIXED_BACKREF |
  BTRFS_INCOMPAT_DEFAULT_SUBVOL |
  BTRFS_INCOMPAT_MIXED_GROUPS |
  BTRFS_INCOMPAT_COMPRESS_LZO |
  BTRFS_INCOMPAT_COMPRESS_ZSTD |
  BTRFS_INCOMPAT_BIG_METADATA |
  BTRFS_INCOMPAT_EXTENDED_IREF |
  BTRFS_INCOMPAT_RAID56 |
  BTRFS_INCOMPAT_SKINNY_METADATA |
  BTRFS_INCOMPAT_NO_HOLES |
  BTRFS_INCOMPAT_METADATA_UUID |
  BTRFS_INCOMPAT_RAID1C34 |
  BTRFS_INCOMPAT_EXTENT_TREE_V2 |
  BTRFS_INCOMPAT_RAID_STRIPE_TREE |
  BTRFS_INCOMPAT_SIMPLE_QUOTA;

const BTRFS_INCOMPAT_REFUSED = BTRFS_INCOMPAT_ZONED | BTRFS_INCOMPAT_ENCRYPT | BTRFS_INCOMPAT_REMAP_TREE;

const BTRFS_S_IFMT = 0xf000;
const BTRFS_S_IFDIR = 0x4000;
const BTRFS_S_IFREG = 0x8000;
const BTRFS_S_IFLNK = 0xa000;

export class BtrfsUnsupportedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BtrfsUnsupportedError';
  }
}

export interface BtrfsSuperblock {
  raw: Buffer;
  fsid: Buffer;
  metadataUuid: Buffer;
  bytenr: number;
  flags: number;
  generation: number;
  rootLogical: number;
  chunkRootLogical: number;
  logRootLogical: number;
  totalBytes: number;
  bytesUsed: number;
  rootDirObjectid: number;
  numDevices: number;
  sectorsize: number;
  nodesize: number;
  sysChunkArraySize: number;
  compatFlags: number;
  compatRoFlags: number;
  incompatFlags: number;
  csumType: number;
  rootLevel: number;
  chunkRootLevel: number;
  logRootLevel: number;
  devid: number;
  label: string;
}

export interface BtrfsStripe {
  devid: number;
  offset: number;
  devUuid: Buffer;
}

export interface BtrfsChunk {
  logicalStart: number;
  length: number;
  type: number;
  numStripes: number;
  stripes: BtrfsStripe[];
}

export interface BtrfsKey {
  objectid: bigint;
  type: number;
  offset: bigint;
}

export interface BtrfsItem {
  key: BtrfsKey;
  data: Buffer;
}

interface BtrfsKeyPtr {
  key: BtrfsKey;
  logical: number;
  generation: number;
}

interface BtrfsTreeBlock {
  logical: number;
  owner: number;
  level: number;
  generation: number;
  items?: BtrfsItem[];
  ptrs?: BtrfsKeyPtr[];
}

export interface BtrfsRootInfo {
  id: number;
  logical: number;
  level: number;
}

interface BlockEnv {
  reader: PartitionReader;
  superblock: BtrfsSuperblock;
  chunks: BtrfsChunk[];
  blockCache: Map<number, BtrfsTreeBlock>;
}

export interface BtrfsVolume extends BlockEnv {
  rootId: number;
  fsRoot: BtrfsRootInfo;
  rootInode: number;
}

export interface BtrfsInode {
  ino: number;
  mode: number;
  size: number;
  nlink: number;
  flags: number;
  kind: 'file' | 'dir' | 'symlink' | 'other';
  mtimeUnixSeconds: number;
  mtimeT100ns: number;
}

export interface BtrfsDirEntry {
  name: string;
  locationObjectid: number;
  locationType: number;
  fileType: number;
}

function btrfsError(message: string): Error {
  return new Error(`Btrfs: ${message}`);
}

function unsupported(message: string): BtrfsUnsupportedError {
  return new BtrfsUnsupportedError(message);
}

// ---------------------------------------------------------------------------
// CRC32C (Castagnoli), standard final-complement form used by Btrfs
// ---------------------------------------------------------------------------

let btrfsCrcTable: Uint32Array | null = null;

function getBtrfsCrcTable(): Uint32Array {
  if (btrfsCrcTable) return btrfsCrcTable;
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0x82f63b78 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  btrfsCrcTable = table;
  return table;
}

export function btrfsCrc32c(data: Uint8Array): number {
  const table = getBtrfsCrcTable();
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    crc = table[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function readU64Num(buf: Buffer, offset: number, what: string): number {
  const value = buf.readBigUInt64LE(offset);
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw btrfsError(`${what} is too large (${value.toString()})`);
  }
  return Number(value);
}

function readExact(reader: PartitionReader, offset: number, length: number, what: string): Buffer {
  if (
    !Number.isSafeInteger(offset) ||
    !Number.isSafeInteger(length) ||
    offset < 0 ||
    length < 0 ||
    offset + length > reader.size
  ) {
    throw btrfsError(`${what} lies outside the partition`);
  }
  const data = reader.read(offset, length);
  if (!data || data.length !== length) throw btrfsError(`${what} could not be read`);
  return data;
}

function isPowerOfTwo(value: number): boolean {
  return Number.isInteger(value) && value > 0 && (value & (value - 1)) === 0;
}

/** True when bytes at the primary Btrfs superblock offset carry the magic. */
export function isBtrfsVolume(reader: PartitionReader): boolean {
  try {
    if (reader.size < BTRFS_SUPER_INFO_OFFSET + BTRFS_SUPER_INFO_SIZE) return false;
    const head = reader.read(BTRFS_SUPER_INFO_OFFSET + 0x40, 8);
    return head.length === 8 && head.equals(BTRFS_MAGIC_BYTES);
  } catch {
    return false;
  }
}

export function parseBtrfsSuperblock(reader: PartitionReader): BtrfsSuperblock {
  if (reader.size < BTRFS_SUPER_INFO_OFFSET + BTRFS_SUPER_INFO_SIZE) {
    throw btrfsError('partition is too small to hold a Btrfs superblock');
  }
  const raw = Buffer.from(readExact(reader, BTRFS_SUPER_INFO_OFFSET, BTRFS_SUPER_INFO_SIZE, 'superblock'));
  if (!raw.subarray(0x40, 0x48).equals(BTRFS_MAGIC_BYTES)) {
    throw btrfsError('bad superblock magic');
  }
  const csumType = raw.readUInt16LE(0xc4);
  if (csumType !== 0) {
    throw unsupported(`checksum type ${csumType} is not supported (only CRC32C)`);
  }
  const storedCsum = raw.readUInt32LE(0);
  const computedCsum = btrfsCrc32c(raw.subarray(BTRFS_CSUM_SIZE));
  if (storedCsum !== computedCsum) throw btrfsError('superblock checksum mismatch');
  for (let i = 4; i < BTRFS_CSUM_SIZE; i++) {
    if (raw[i] !== 0) throw btrfsError('superblock checksum field has non-zero padding');
  }

  const bytenr = readU64Num(raw, 0x30, 'superblock bytenr');
  if (bytenr !== BTRFS_SUPER_INFO_OFFSET) {
    throw btrfsError(`superblock bytenr ${bytenr} does not match its offset`);
  }
  const incompatFlags = Number(raw.readBigUInt64LE(0xbc));
  if ((incompatFlags & BTRFS_INCOMPAT_REFUSED) !== 0) {
    if ((incompatFlags & BTRFS_INCOMPAT_ENCRYPT) !== 0) throw unsupported('encrypted Btrfs filesystems are not supported');
    if ((incompatFlags & BTRFS_INCOMPAT_ZONED) !== 0) throw unsupported('zoned Btrfs filesystems are not supported');
    throw unsupported('Btrfs remap-tree filesystems are not supported');
  }
  if ((incompatFlags & ~BTRFS_INCOMPAT_SUPPORTED) !== 0) {
    throw unsupported(`unsupported incompat feature flags (0x${incompatFlags.toString(16)})`);
  }
  if ((incompatFlags & BTRFS_INCOMPAT_METADATA_UUID) !== 0 && raw.subarray(BTRFS_METADATA_UUID_OFFSET, BTRFS_METADATA_UUID_OFFSET + 16).every((b) => b === 0)) {
    throw btrfsError('metadata_uuid feature is set but the metadata UUID is empty');
  }

  const sectorsize = raw.readUInt32LE(0x90);
  const nodesize = raw.readUInt32LE(0x94);
  if (!isPowerOfTwo(sectorsize) || sectorsize < 512 || sectorsize > 65536) {
    throw btrfsError(`invalid sector size ${sectorsize}`);
  }
  if (!isPowerOfTwo(nodesize) || nodesize < sectorsize || nodesize > 65536) {
    throw btrfsError(`invalid node size ${nodesize}`);
  }
  const totalBytes = readU64Num(raw, 0x70, 'total bytes');
  if (totalBytes <= 0 || totalBytes > reader.size) {
    throw btrfsError(`filesystem size ${totalBytes} does not fit the partition (${reader.size} bytes)`);
  }
  const numDevices = readU64Num(raw, 0x88, 'device count');
  if (numDevices !== 1) {
    throw unsupported(`multi-device Btrfs filesystems are not supported (${numDevices} devices)`);
  }
  const logRootLogical = readU64Num(raw, 0x60, 'log root');
  if (logRootLogical !== 0) {
    throw unsupported('the Btrfs log tree is not empty; an unreplayed log is not supported');
  }
  const sysChunkArraySize = raw.readUInt32LE(0xa0);
  if (sysChunkArraySize <= 0 || sysChunkArraySize > 2048) {
    throw btrfsError(`invalid system chunk array size ${sysChunkArraySize}`);
  }
  const fsid = Buffer.from(raw.subarray(0x20, 0x30));
  const metadataUuid = Buffer.from(raw.subarray(BTRFS_METADATA_UUID_OFFSET, BTRFS_METADATA_UUID_OFFSET + 16));
  const devid = readU64Num(raw, 0xc9, 'device id');
  const labelRaw = raw.subarray(0x12b, 0x12b + 256);
  const nul = labelRaw.indexOf(0);
  const label = labelRaw.subarray(0, nul >= 0 ? nul : labelRaw.length).toString('utf8');

  return {
    raw,
    fsid,
    metadataUuid,
    bytenr,
    flags: readU64Num(raw, 0x38, 'superblock flags'),
    generation: readU64Num(raw, 0x48, 'generation'),
    rootLogical: readU64Num(raw, 0x50, 'root tree'),
    chunkRootLogical: readU64Num(raw, 0x58, 'chunk tree'),
    logRootLogical,
    totalBytes,
    bytesUsed: readU64Num(raw, 0x78, 'used bytes'),
    rootDirObjectid: readU64Num(raw, 0x80, 'root dir objectid'),
    numDevices,
    sectorsize,
    nodesize,
    sysChunkArraySize,
    compatFlags: readU64Num(raw, 0xac, 'compat flags'),
    compatRoFlags: readU64Num(raw, 0xb4, 'ro compat flags'),
    incompatFlags,
    csumType,
    rootLevel: raw[0xc6],
    chunkRootLevel: raw[0xc7],
    logRootLevel: raw[0xc8],
    devid,
    label
  };
}

function expectedHeaderFsid(sb: BtrfsSuperblock): Buffer {
  return (sb.incompatFlags & BTRFS_INCOMPAT_METADATA_UUID) !== 0 ? sb.metadataUuid : sb.fsid;
}

interface ParsedChunk extends BtrfsChunk {
  owner: number;
  stripeLen: number;
  subStripes: number;
}

function parseChunkItem(data: Buffer, logicalStart: number, sb: BtrfsSuperblock, reader: PartitionReader): ParsedChunk {
  if (data.length < 48) throw btrfsError('chunk item is truncated');
  const length = readU64Num(data, 0, 'chunk length');
  const owner = readU64Num(data, 8, 'chunk owner');
  const stripeLen = readU64Num(data, 16, 'chunk stripe length');
  const type = readU64Num(data, 24, 'chunk type');
  const numStripes = data.readUInt16LE(44);
  const subStripes = data.readUInt16LE(46);
  if (length <= 0 || stripeLen <= 0 || numStripes <= 0) throw btrfsError('chunk has invalid geometry');
  const expectedSize = 48 + numStripes * 32;
  if (data.length < expectedSize) throw btrfsError('chunk item is shorter than its stripe count');
  const profile = type & BTRFS_BLOCK_GROUP_PROFILE_MASK;
  if (profile !== 0 && profile !== BTRFS_BLOCK_GROUP_DUP) {
    throw unsupported(`chunk profile 0x${profile.toString(16)} is not supported (single/DUP only)`);
  }
  if (profile === 0 && numStripes !== 1) {
    throw unsupported('single-profile chunk with multiple stripes is not supported');
  }
  if (profile === BTRFS_BLOCK_GROUP_DUP && numStripes !== 2) {
    throw unsupported('DUP chunk must have exactly two stripes');
  }
  if ((type & (BTRFS_BLOCK_GROUP_DATA | BTRFS_BLOCK_GROUP_SYSTEM | BTRFS_BLOCK_GROUP_METADATA)) === 0) {
    throw btrfsError('chunk has no data/system/metadata type');
  }
  const stripes: BtrfsStripe[] = [];
  for (let i = 0; i < numStripes; i++) {
    const off = 48 + i * 32;
    const devid = readU64Num(data, off, 'stripe device id');
    const stripePhysical = readU64Num(data, off + 8, 'stripe offset');
    const devUuid = Buffer.from(data.subarray(off + 16, off + 32));
    if (devid !== sb.devid) {
      throw unsupported('chunk stripe lives on a different device (multi-device Btrfs)');
    }
    if (!Number.isSafeInteger(stripePhysical + length) || stripePhysical + length > reader.size) {
      throw btrfsError('chunk stripe lies outside the partition');
    }
    stripes.push({ devid, offset: stripePhysical, devUuid });
  }
  const logicalEnd = logicalStart + length;
  if (!Number.isSafeInteger(logicalStart) || !Number.isSafeInteger(logicalEnd)) {
    throw btrfsError('chunk logical address is too large');
  }
  return { logicalStart, length, owner, stripeLen, type, numStripes, subStripes, stripes };
}

function normalizeChunks(parsed: ParsedChunk[]): BtrfsChunk[] {
  const chunks = parsed
    .map((c) => ({
      logicalStart: c.logicalStart,
      length: c.length,
      type: c.type,
      numStripes: c.numStripes,
      stripes: c.stripes.map((s) => ({ ...s, devUuid: Buffer.from(s.devUuid) }))
    }))
    .sort((a, b) => a.logicalStart - b.logicalStart);
  for (let i = 0; i < chunks.length; i++) {
    const c = chunks[i];
    if (c.logicalStart < 0 || c.logicalStart + c.length > Number.MAX_SAFE_INTEGER) {
      throw btrfsError('chunk logical range is invalid');
    }
    if (i > 0 && chunks[i - 1].logicalStart + chunks[i - 1].length > c.logicalStart) {
      throw btrfsError('chunk logical ranges overlap');
    }
  }
  return chunks;
}

function parseSysChunkArray(sb: BtrfsSuperblock, reader: PartitionReader): ParsedChunk[] {
  const array = sb.raw.subarray(
    BTRFS_SYSTEM_CHUNK_ARRAY_OFFSET,
    BTRFS_SYSTEM_CHUNK_ARRAY_OFFSET + sb.sysChunkArraySize
  );
  const chunks: ParsedChunk[] = [];
  let pos = 0;
  while (pos < array.length) {
    if (pos + BTRFS_DISK_KEY_SIZE + 48 > array.length) {
      throw btrfsError('system chunk array has a truncated item');
    }
    const objectid = array.readBigUInt64LE(pos);
    const type = array[pos + 8];
    const logicalStart = readU64Num(array, pos + 9, 'system chunk logical address');
    if (objectid !== BTRFS_FIRST_CHUNK_TREE_OBJECTID || type !== BTRFS_CHUNK_ITEM_KEY) {
      throw btrfsError('system chunk array contains a non-chunk item');
    }
    const dataStart = pos + BTRFS_DISK_KEY_SIZE;
    const numStripes = array[dataStart + 44] | (array[dataStart + 45] << 8);
    const dataLen = 48 + numStripes * 32;
    if (dataStart + dataLen > array.length) throw btrfsError('system chunk array chunk item overruns the array');
    chunks.push(parseChunkItem(array.subarray(dataStart, dataStart + dataLen), logicalStart, sb, reader));
    pos = dataStart + dataLen;
  }
  return chunks;
}

function compareKeys(a: BtrfsKey, b: BtrfsKey): number {
  if (a.objectid !== b.objectid) return a.objectid < b.objectid ? -1 : 1;
  if (a.type !== b.type) return a.type < b.type ? -1 : 1;
  if (a.offset !== b.offset) return a.offset < b.offset ? -1 : 1;
  return 0;
}

function readDiskKey(buf: Buffer, offset: number): BtrfsKey {
  return {
    objectid: buf.readBigUInt64LE(offset),
    type: buf[offset + 8],
    offset: buf.readBigUInt64LE(offset + 9)
  };
}

function mapLogicalAddress(
  reader: PartitionReader,
  chunks: BtrfsChunk[],
  logical: number,
  length: number
): number {
  if (!Number.isSafeInteger(logical) || !Number.isSafeInteger(length) || length < 0) {
    throw btrfsError('invalid logical read');
  }
  if (length === 0) return 0;
  let lo = 0;
  let hi = chunks.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (chunks[mid].logicalStart <= logical) lo = mid + 1;
    else hi = mid;
  }
  const chunk = chunks[lo - 1];
  if (!chunk || logical < chunk.logicalStart || logical + length > chunk.logicalStart + chunk.length) {
    throw btrfsError(`logical range ${logical}+${length} is not mapped by any chunk`);
  }
  const stripe = chunk.stripes[0];
  const physical = stripe.offset + (logical - chunk.logicalStart);
  if (physical + length > reader.size) throw btrfsError('mapped physical range lies outside the partition');
  return physical;
}

function parseTreeBlock(
  raw: Buffer,
  sb: BtrfsSuperblock,
  logical: number,
  expectedLevel?: number,
  expectedOwner?: number
): BtrfsTreeBlock {
  if (raw.length < BTRFS_HEADER_SIZE) throw btrfsError('tree block is truncated');
  const stored = raw.readUInt32LE(0);
  const computed = btrfsCrc32c(raw.subarray(BTRFS_CSUM_SIZE));
  if (stored !== computed) throw btrfsError(`tree block ${logical} checksum mismatch`);
  for (let i = 4; i < BTRFS_CSUM_SIZE; i++) {
    if (raw[i] !== 0) throw btrfsError(`tree block ${logical} checksum padding is not zero`);
  }
  if (!raw.subarray(0x20, 0x30).equals(expectedHeaderFsid(sb))) {
    throw btrfsError(`tree block ${logical} fsid mismatch`);
  }
  const bytenr = readU64Num(raw, 0x30, 'tree block bytenr');
  if (bytenr !== logical) throw btrfsError(`tree block ${logical} has bytenr ${bytenr}`);
  const level = raw[100];
  const owner = readU64Num(raw, 0x58, 'tree block owner');
  if (level >= BTRFS_MAX_LEVEL) throw btrfsError(`tree block ${logical} has invalid level ${level}`);
  if (expectedLevel !== undefined && level !== expectedLevel) {
    throw btrfsError(`tree block ${logical} level ${level}, expected ${expectedLevel}`);
  }
  if (expectedOwner !== undefined && owner !== expectedOwner) {
    throw btrfsError(`tree block ${logical} owner ${owner}, expected ${expectedOwner}`);
  }
  const nritems = raw.readUInt32LE(0x60);
  const maxItems =
    level === 0
      ? Math.floor((sb.nodesize - BTRFS_HEADER_SIZE) / BTRFS_ITEM_SIZE)
      : Math.floor((sb.nodesize - BTRFS_HEADER_SIZE) / BTRFS_KEY_PTR_SIZE);
  if (nritems > maxItems || (level > 0 && nritems === 0)) {
    throw btrfsError(`tree block ${logical} has invalid item count ${nritems}`);
  }
  const generation = readU64Num(raw, 0x50, 'tree block generation');
  const base: BtrfsTreeBlock = { logical, owner, level, generation };

  if (level === 0) {
    const dataAreaSize = sb.nodesize - BTRFS_HEADER_SIZE;
    const tableEnd = nritems * BTRFS_ITEM_SIZE;
    const items: BtrfsItem[] = [];
    let previous: BtrfsKey | null = null;
    for (let i = 0; i < nritems; i++) {
      const entry = BTRFS_HEADER_SIZE + i * BTRFS_ITEM_SIZE;
      const key = readDiskKey(raw, entry);
      const itemOffset = raw.readUInt32LE(entry + 17);
      const size = raw.readUInt32LE(entry + 21);
      if (previous && compareKeys(previous, key) >= 0) {
        throw btrfsError(`tree block ${logical} item keys are not strictly sorted`);
      }
      previous = key;
      if (itemOffset < tableEnd || itemOffset + size > dataAreaSize) {
        throw btrfsError(`tree block ${logical} item ${i} lies outside the leaf data area`);
      }
      const dataStart = BTRFS_HEADER_SIZE + itemOffset;
      items.push({ key, data: Buffer.from(raw.subarray(dataStart, dataStart + size)) });
    }
    base.items = items;
  } else {
    if (BTRFS_HEADER_SIZE + nritems * BTRFS_KEY_PTR_SIZE > sb.nodesize) {
      throw btrfsError(`tree block ${logical} key pointers overrun the block`);
    }
    const ptrs: BtrfsKeyPtr[] = [];
    let previous: BtrfsKey | null = null;
    for (let i = 0; i < nritems; i++) {
      const entry = BTRFS_HEADER_SIZE + i * BTRFS_KEY_PTR_SIZE;
      const key = readDiskKey(raw, entry);
      if (previous && compareKeys(previous, key) >= 0) {
        throw btrfsError(`tree block ${logical} node keys are not strictly sorted`);
      }
      previous = key;
      const child = readU64Num(raw, entry + 17, 'node child address');
      const childGeneration = readU64Num(raw, entry + 25, 'node child generation');
      if (child < 0) throw btrfsError(`tree block ${logical} has an invalid child address`);
      ptrs.push({ key, logical: child, generation: childGeneration });
    }
    base.ptrs = ptrs;
  }
  return base;
}

function readTreeBlock(
  env: BlockEnv,
  logical: number,
  expectedLevel?: number,
  expectedOwner?: number
): BtrfsTreeBlock {
  const cached = env.blockCache.get(logical);
  if (cached) {
    if (expectedLevel !== undefined && cached.level !== expectedLevel) {
      throw btrfsError(`tree block ${logical} level ${cached.level}, expected ${expectedLevel}`);
    }
    if (expectedOwner !== undefined && cached.owner !== expectedOwner) {
      throw btrfsError(`tree block ${logical} owner ${cached.owner}, expected ${expectedOwner}`);
    }
    return cached;
  }
  const physical = mapLogicalAddress(env.reader, env.chunks, logical, env.superblock.nodesize);
  const raw = Buffer.from(readExact(env.reader, physical, env.superblock.nodesize, `tree block ${logical}`));
  const block = parseTreeBlock(raw, env.superblock, logical, expectedLevel, expectedOwner);
  env.blockCache.set(logical, block);
  return block;
}

function findItem(
  env: BlockEnv,
  rootLogical: number,
  rootLevel: number,
  owner: number,
  target: BtrfsKey
): BtrfsItem | null {
  let logical = rootLogical;
  let level = rootLevel;
  for (;;) {
    const block = readTreeBlock(env, logical, level, owner);
    if (level === 0) {
      const items = block.items ?? [];
      let lo = 0;
      let hi = items.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (compareKeys(items[mid].key, target) < 0) lo = mid + 1;
        else hi = mid;
      }
      const found = items[lo];
      return found && compareKeys(found.key, target) === 0 ? found : null;
    }
    const ptrs = block.ptrs ?? [];
    let lo = 0;
    let hi = ptrs.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (compareKeys(ptrs[mid].key, target) <= 0) lo = mid + 1;
      else hi = mid;
    }
    const index = lo - 1;
    if (index < 0) return null;
    logical = ptrs[index].logical;
    level -= 1;
  }
}

function walkRange(
  env: BlockEnv,
  rootLogical: number,
  rootLevel: number,
  owner: number,
  startKey: BtrfsKey,
  endKey: BtrfsKey | null,
  visit: (item: BtrfsItem) => boolean | void
): void {
  let stopped = false;
  const walk = (logical: number, level: number): void => {
    if (stopped) return;
    const block = readTreeBlock(env, logical, level, owner);
    if (level === 0) {
      for (const item of block.items ?? []) {
        if (compareKeys(item.key, startKey) < 0) continue;
        if (endKey && compareKeys(item.key, endKey) >= 0) {
          stopped = true;
          return;
        }
        if (visit(item) === false) {
          stopped = true;
          return;
        }
      }
      return;
    }
    const ptrs = block.ptrs ?? [];
    for (let i = 0; i < ptrs.length; i++) {
      const lower = ptrs[i].key;
      const upper = i + 1 < ptrs.length ? ptrs[i + 1].key : null;
      if (upper && compareKeys(upper, startKey) <= 0) continue;
      if (endKey && compareKeys(lower, endKey) >= 0) break;
      walk(ptrs[i].logical, level - 1);
      if (stopped) return;
    }
  };
  walk(rootLogical, rootLevel);
}

interface ParsedRootItem {
  id: number;
  bytenr: number;
  level: number;
  refs: number;
  flags: number;
}

function parseRootItem(id: number, data: Buffer): ParsedRootItem {
  if (data.length < BTRFS_ROOT_ITEM_LEGACY_SIZE) {
    throw btrfsError(`root item for ${id} is truncated (${data.length} bytes)`);
  }
  const bytenr = readU64Num(data, 176, 'root bytenr');
  const level = data[238];
  const refs = data.readUInt32LE(216);
  const flags = readU64Num(data, 208, 'root flags');
  if (level >= BTRFS_MAX_LEVEL) throw btrfsError(`root ${id} has invalid level ${level}`);
  return { id, bytenr, level, refs, flags };
}

function parseDirItemEntries(data: Buffer): BtrfsDirEntry[] {
  const entries: BtrfsDirEntry[] = [];
  let pos = 0;
  while (pos < data.length) {
    if (pos + BTRFS_DIR_ITEM_HEADER_SIZE > data.length) {
      throw btrfsError('directory item is truncated');
    }
    const locationObjectid = readU64Num(data, pos, 'dir entry location objectid');
    const locationType = data[pos + 8];
    const dataLen = data.readUInt16LE(pos + 25);
    const nameLen = data.readUInt16LE(pos + 27);
    const fileType = data[pos + 29];
    const nameStart = pos + BTRFS_DIR_ITEM_HEADER_SIZE;
    const next = nameStart + nameLen + dataLen;
    if (next > data.length) throw btrfsError('directory item name/data overruns the item');
    const name = data.subarray(nameStart, nameStart + nameLen).toString('utf8');
    if (name.length > 0) {
      entries.push({ name, locationObjectid, locationType, fileType });
    }
    pos = next;
  }
  return entries;
}

function parseChunkTree(env: BlockEnv): BtrfsChunk[] {
  const sb = env.superblock;
  const parsed: ParsedChunk[] = [];
  walkRange(
    env,
    sb.chunkRootLogical,
    sb.chunkRootLevel,
    3,
    { objectid: 0n, type: 0, offset: 0n },
    null,
    (item) => {
      if (item.key.objectid === BTRFS_FIRST_CHUNK_TREE_OBJECTID && item.key.type === BTRFS_CHUNK_ITEM_KEY) {
        const logicalStart = Number(item.key.offset);
        parsed.push(parseChunkItem(item.data, logicalStart, sb, env.reader));
      }
    }
  );
  if (parsed.length === 0) throw btrfsError('chunk tree contains no chunk items');
  return normalizeChunks(parsed);
}

interface RootTreeScan {
  roots: Map<number, ParsedRootItem>;
  defaultSubvolId: number | null;
}

function scanRootTree(env: BlockEnv): RootTreeScan {
  const roots = new Map<number, ParsedRootItem>();
  let defaultSubvolId: number | null = null;
  walkRange(
    env,
    env.superblock.rootLogical,
    env.superblock.rootLevel,
    1,
    { objectid: 0n, type: 0, offset: 0n },
    null,
    (item) => {
      if (item.key.type === BTRFS_ROOT_ITEM_KEY) {
        const id = Number(item.key.objectid);
        if (!Number.isSafeInteger(id) || id <= 0) return;
        try {
          roots.set(id, parseRootItem(id, item.data));
        } catch {
          // Root items for other trees may be legacy/partial; only the one we
          // select has to be complete.
        }
        return;
      }
      if (item.key.objectid === BTRFS_ROOT_TREE_DIR_OBJECTID && item.key.type === BTRFS_DIR_ITEM_KEY) {
        try {
          for (const entry of parseDirItemEntries(item.data)) {
            if (entry.name === 'default') defaultSubvolId = entry.locationObjectid;
          }
        } catch {
          // ignore malformed non-default root-tree directory entries
        }
      }
    }
  );
  return { roots, defaultSubvolId };
}

function selectFsRoot(scan: RootTreeScan): ParsedRootItem {
  const candidates: number[] = [];
  if (scan.defaultSubvolId !== null) candidates.push(scan.defaultSubvolId);
  candidates.push(BTRFS_FS_TREE_OBJECTID);
  for (const id of candidates) {
    const root = scan.roots.get(id);
    if (root && root.bytenr !== 0 && root.refs > 0) return root;
  }
  throw btrfsError('no usable filesystem tree root was found');
}

/**
 * Parse a single-device Btrfs volume far enough to browse it: superblock,
 * system/chunk trees, root tree, and the selected filesystem tree root.
 */
export function parseBtrfsVolume(reader: PartitionReader): BtrfsVolume {
  const superblock = parseBtrfsSuperblock(reader);
  if (!Number.isSafeInteger(superblock.rootLevel) || !Number.isSafeInteger(superblock.chunkRootLevel)) {
    throw btrfsError('invalid root levels');
  }
  if (superblock.rootLevel >= BTRFS_MAX_LEVEL || superblock.chunkRootLevel >= BTRFS_MAX_LEVEL) {
    throw btrfsError('root level is too deep');
  }
  const sysChunks = parseSysChunkArray(superblock, reader);
  const sysMap = normalizeChunks(sysChunks);
  const sysEnv: BlockEnv = {
    reader,
    superblock,
    chunks: sysMap,
    blockCache: new Map()
  };
  // The chunk tree itself must be readable through the system chunk mappings
  // embedded in the superblock.
  const fullChunks = parseChunkTree(sysEnv);
  // The system chunk mappings in the superblock must still describe the same
  // chunks in the full chunk tree.
  for (const sysChunk of sysMap) {
    const match = fullChunks.find((c) => c.logicalStart === sysChunk.logicalStart);
    if (
      !match ||
      match.length !== sysChunk.length ||
      match.type !== sysChunk.type ||
      match.stripes[0].offset !== sysChunk.stripes[0].offset
    ) {
      throw btrfsError(`system chunk at ${sysChunk.logicalStart} is not present in the chunk tree`);
    }
  }
  const env: BlockEnv = {
    reader,
    superblock,
    chunks: fullChunks,
    blockCache: new Map()
  };
  const scan = scanRootTree(env);
  const fsRoot = selectFsRoot(scan);
  const volume: BtrfsVolume = {
    ...env,
    rootId: fsRoot.id,
    fsRoot: { id: fsRoot.id, logical: fsRoot.bytenr, level: fsRoot.level },
    rootInode: BTRFS_ROOT_INODE
  };
  // Force one read of the selected tree root so a corrupt root fails at open
  // time instead of on the first directory listing.
  readTreeBlock(volume, fsRoot.bytenr, fsRoot.level, fsRoot.id);
  const rootInode = readBtrfsInode(volume, volume.rootInode);
  if (rootInode.kind !== 'dir') {
    throw btrfsError('the filesystem tree root inode is not a directory');
  }
  return volume;
}

export function readBtrfsInode(volume: BtrfsVolume, ino: number): BtrfsInode {
  if (!Number.isSafeInteger(ino) || ino <= 0) throw btrfsError(`invalid inode number ${ino}`);
  const item = findItem(
    volume,
    volume.fsRoot.logical,
    volume.fsRoot.level,
    volume.rootId,
    { objectid: BigInt(ino), type: BTRFS_INODE_ITEM_KEY, offset: 0n }
  );
  if (!item) throw btrfsError(`inode ${ino} was not found`);
  if (item.data.length < BTRFS_INODE_ITEM_SIZE) throw btrfsError(`inode ${ino} item is truncated`);
  const size = readU64Num(item.data, 16, 'inode size');
  const nlink = item.data.readUInt32LE(40);
  const mode = item.data.readUInt32LE(52);
  const flags = readU64Num(item.data, 64, 'inode flags');
  const mtimeSeconds = readU64Num(item.data, 136, 'inode mtime seconds');
  const mtimeNsec = item.data.readUInt32LE(144);
  const type = mode & BTRFS_S_IFMT;
  const kind: BtrfsInode['kind'] =
    type === BTRFS_S_IFDIR ? 'dir' : type === BTRFS_S_IFREG ? 'file' : type === BTRFS_S_IFLNK ? 'symlink' : 'other';
  return {
    ino,
    mode,
    size,
    nlink,
    flags,
    kind,
    mtimeUnixSeconds: mtimeSeconds,
    mtimeT100ns: (mtimeSeconds + 11644473600) * 1e7 + Math.floor(mtimeNsec / 100)
  };
}

/** List a Btrfs directory's DIR_ITEM entries. */
export function readBtrfsDirectory(volume: BtrfsVolume, dirInode: BtrfsInode): BtrfsDirEntry[] {
  if (dirInode.kind !== 'dir') throw btrfsError(`inode ${dirInode.ino} is not a directory`);
  const entries: BtrfsDirEntry[] = [];
  const objectid = BigInt(dirInode.ino);
  walkRange(
    volume,
    volume.fsRoot.logical,
    volume.fsRoot.level,
    volume.rootId,
    { objectid, type: BTRFS_DIR_ITEM_KEY, offset: 0n },
    { objectid, type: BTRFS_DIR_ITEM_KEY + 1, offset: 0n },
    (item) => {
      for (const entry of parseDirItemEntries(item.data)) {
        if (entry.name === '.' || entry.name === '..') continue;
        entries.push(entry);
      }
    }
  );
  return entries;
}

function emitZeros(emit: (chunk: Buffer) => void, bytes: number, zeroChunk: Buffer): void {
  let remaining = bytes;
  while (remaining > 0) {
    const n = Math.min(remaining, zeroChunk.length);
    emit(zeroChunk.subarray(0, n));
    remaining -= n;
  }
}

function readLogicalToBuffer(volume: BtrfsVolume, logical: number, length: number): Buffer {
  const out = Buffer.alloc(length);
  let pos = 0;
  while (pos < length) {
    const cur = logical + pos;
    let lo = 0;
    let hi = volume.chunks.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (volume.chunks[mid].logicalStart <= cur) lo = mid + 1;
      else hi = mid;
    }
    const chunk = volume.chunks[lo - 1];
    if (!chunk || cur < chunk.logicalStart || cur >= chunk.logicalStart + chunk.length) {
      throw btrfsError(`logical byte ${cur} is not mapped by any chunk`);
    }
    const take = Math.min(length - pos, chunk.logicalStart + chunk.length - cur);
    const physical = mapLogicalAddress(volume.reader, volume.chunks, cur, take);
    const bytes = readExact(volume.reader, physical, take, `logical read at ${cur}`);
    bytes.copy(out, pos);
    pos += take;
  }
  return out;
}

function emitLogicalRange(
  volume: BtrfsVolume,
  logicalStart: number,
  length: number,
  emit: (chunk: Buffer) => void,
  chunkBytes: number
): void {
  let pos = 0;
  while (pos < length) {
    const cur = logicalStart + pos;
    let lo = 0;
    let hi = volume.chunks.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (volume.chunks[mid].logicalStart <= cur) lo = mid + 1;
      else hi = mid;
    }
    const chunk = volume.chunks[lo - 1];
    if (!chunk || cur < chunk.logicalStart || cur >= chunk.logicalStart + chunk.length) {
      throw btrfsError(`logical byte ${cur} is not mapped by any chunk`);
    }
    const take = Math.min(length - pos, chunkBytes, chunk.logicalStart + chunk.length - cur);
    const physical = mapLogicalAddress(volume.reader, volume.chunks, cur, take);
    const bytes = readExact(volume.reader, physical, take, `file data at logical ${cur}`);
    emit(bytes);
    pos += take;
  }
}

function decompressData(data: Buffer, compression: number, what: string): Buffer {
  if (compression === BTRFS_COMPRESS_NONE) return data;
  if (compression === BTRFS_COMPRESS_ZLIB) {
    try {
      return inflateSync(data);
    } catch (error) {
      throw btrfsError(`${what} zlib decompression failed: ${error instanceof Error ? error.message : error}`);
    }
  }
  if (compression === BTRFS_COMPRESS_LZO) throw unsupported(`${what} uses LZO compression, which is not supported`);
  if (compression === BTRFS_COMPRESS_ZSTD) throw unsupported(`${what} uses ZSTD compression, which is not supported`);
  throw unsupported(`${what} uses unknown compression ${compression}`);
}

/**
 * Stream a regular file's bytes in logical order. Holes and preallocated
 * extents emit zeros; zlib extents are decompressed on demand.
 */
export function forEachBtrfsFileChunk(
  volume: BtrfsVolume,
  inode: BtrfsInode,
  emit: (chunk: Buffer) => void,
  chunkBytes = BTRFS_STREAM_CHUNK_BYTES
): void {
  if (inode.kind !== 'file') throw btrfsError(`inode ${inode.ino} is not a regular file`);
  if (!Number.isFinite(chunkBytes) || chunkBytes <= 0) throw btrfsError('invalid chunk size');
  if (inode.size === 0) return;
  const zeroChunk = Buffer.alloc(Math.min(chunkBytes, 64 * 1024));
  const compressedCache = new Map<string, Buffer>();
  let cursor = 0;
  const objectid = BigInt(inode.ino);
  walkRange(
    volume,
    volume.fsRoot.logical,
    volume.fsRoot.level,
    volume.rootId,
    { objectid, type: BTRFS_EXTENT_DATA_KEY, offset: 0n },
    { objectid, type: BTRFS_EXTENT_DATA_KEY + 1, offset: 0n },
    (item) => {
      const logicalStart = Number(item.key.offset);
      if (!Number.isSafeInteger(logicalStart) || logicalStart < 0) {
        throw btrfsError(`inode ${inode.ino} has an invalid extent offset`);
      }
      if (logicalStart >= inode.size) return false;
      if (logicalStart < cursor) throw btrfsError(`inode ${inode.ino} has overlapping extents at ${logicalStart}`);
      if (logicalStart > cursor) {
        emitZeros(emit, logicalStart - cursor, zeroChunk);
        cursor = logicalStart;
      }
      const data = item.data;
      if (data.length < BTRFS_FILE_EXTENT_INLINE_HEADER_SIZE) {
        throw btrfsError(`inode ${inode.ino} extent at ${logicalStart} is truncated`);
      }
      const ramBytes = readU64Num(data, 8, 'extent ram bytes');
      const compression = data[16];
      const encryption = data[17];
      const otherEncoding = data.readUInt16LE(18);
      const extentType = data[20];
      if (encryption !== 0) throw unsupported(`inode ${inode.ino} extent is encrypted (encryption type ${encryption})`);
      if (otherEncoding !== 0) throw unsupported(`inode ${inode.ino} extent uses other_encoding ${otherEncoding}`);

      if (extentType === BTRFS_FILE_EXTENT_INLINE) {
        const payload = data.subarray(BTRFS_FILE_EXTENT_INLINE_HEADER_SIZE);
        const decoded = decompressData(payload, compression, `inode ${inode.ino} inline extent`);
        if (decoded.length < ramBytes) {
          throw btrfsError(`inode ${inode.ino} inline extent decoded to ${decoded.length}, expected ${ramBytes}`);
        }
        const length = Math.min(ramBytes, inode.size - logicalStart);
        let offset = 0;
        while (offset < length) {
          const take = Math.min(chunkBytes, length - offset);
          emit(decoded.subarray(offset, offset + take));
          offset += take;
        }
        cursor = logicalStart + length;
        return;
      }
      if (extentType !== BTRFS_FILE_EXTENT_REG && extentType !== BTRFS_FILE_EXTENT_PREALLOC) {
        throw unsupported(`inode ${inode.ino} extent has unsupported type ${extentType}`);
      }
      if (data.length < BTRFS_FILE_EXTENT_HEADER_SIZE) {
        throw btrfsError(`inode ${inode.ino} extent at ${logicalStart} is truncated`);
      }
      const diskBytenr = readU64Num(data, 21, 'extent disk bytenr');
      const diskNumBytes = readU64Num(data, 29, 'extent disk bytes');
      const extentOffset = readU64Num(data, 37, 'extent offset');
      const numBytes = readU64Num(data, 45, 'extent logical bytes');
      const length = Math.min(numBytes, inode.size - logicalStart);
      if (length <= 0) {
        cursor = logicalStart;
        return;
      }
      if (extentType === BTRFS_FILE_EXTENT_PREALLOC || diskBytenr === 0) {
        emitZeros(emit, length, zeroChunk);
        cursor = logicalStart + length;
        return;
      }
      if (compression === BTRFS_COMPRESS_NONE) {
        if (extentOffset + length > diskNumBytes) {
          throw btrfsError(`inode ${inode.ino} extent at ${logicalStart} exceeds its allocated extent`);
        }
        emitLogicalRange(volume, diskBytenr + extentOffset, length, emit, chunkBytes);
      } else if (compression === BTRFS_COMPRESS_ZLIB) {
        if (extentOffset + length > ramBytes) {
          throw btrfsError(`inode ${inode.ino} compressed extent at ${logicalStart} exceeds ram_bytes`);
        }
        const key = `${diskBytenr}:${diskNumBytes}:${ramBytes}`;
        let decoded = compressedCache.get(key);
        if (!decoded) {
          const compressed = readLogicalToBuffer(volume, diskBytenr, diskNumBytes);
          decoded = decompressData(compressed, compression, `inode ${inode.ino} extent`);
          if (decoded.length !== ramBytes) {
            throw btrfsError(`inode ${inode.ino} extent decoded to ${decoded.length}, expected ${ramBytes}`);
          }
          if (compressedCache.size > 8) compressedCache.clear();
          compressedCache.set(key, decoded);
        }
        const slice = decoded.subarray(extentOffset, extentOffset + length);
        let offset = 0;
        while (offset < slice.length) {
          const take = Math.min(chunkBytes, slice.length - offset);
          emit(slice.subarray(offset, offset + take));
          offset += take;
        }
      } else {
        // LZO/ZSTD are explicitly unsupported even though the chunk/tree
        // metadata remains readable.
        decompressData(Buffer.alloc(0), compression, `inode ${inode.ino} extent`);
      }
      cursor = logicalStart + length;
      return;
    }
  );
  if (cursor < inode.size) emitZeros(emit, inode.size - cursor, zeroChunk);
}

/** Read a regular file's whole contents. */
export function readBtrfsFileData(volume: BtrfsVolume, inode: BtrfsInode): Buffer {
  const chunks: Buffer[] = [];
  forEachBtrfsFileChunk(volume, inode, (chunk) => chunks.push(Buffer.from(chunk)));
  return Buffer.concat(chunks, inode.size);
}
