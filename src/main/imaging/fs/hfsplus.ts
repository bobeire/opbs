import type { PartitionReader } from '../image-browse';

/**
 * Read-only HFS+/HFSX reader for backup images.
 *
 * Supported: the HFS+ volume header at byte 1024, catalog and extents
 * overflow B-trees with multi-level index nodes, extents-overflow records
 * for fragmented forks, regular files (data fork only), folders, symlinks
 * (flagged and skipped on extraction) and the allocation bitmap.
 *
 * Deliberately unsupported / fail-closed: classic HFS (signature BD),
 * embedded HFS+ wrappers, journal replay, decmpfs/xattr-compressed files,
 * HFS+ hard-link record resolution (records are flagged and not extracted as
 * regular files), resource forks and HFS+ attributes. A volume with the
 * inconsistent attribute bit set is refused.
 */

export const HFS_PLUS_SIGNATURE = 0x482b;
export const HFSX_SIGNATURE = 0x4858;
export const HFS_PLUS_VOLUME_HEADER_OFFSET = 1024;
export const HFS_PLUS_ROOT_CNID = 2;
export const HFS_PLUS_STREAM_CHUNK_BYTES = 8 * 1024 * 1024;

const HFS_PLUS_BLOCK_SIZE_MIN = 512;
const HFS_PLUS_BLOCK_SIZE_MAX = 1024 * 1024;
const HFS_PLUS_NODE_SIZE_MIN = 512;
const HFS_PLUS_NODE_SIZE_MAX = 32768;
const HFS_PLUS_FORK_EXTENT_COUNT = 8;
const HFS_PLUS_FORK_SIZE = 80;
const HFS_PLUS_ALLOCATION_MAX_BYTES = 256 * 1024 * 1024;
const HFS_TIME_TO_UNIX_SECONDS = 2082844800;
const HFS_TIME_TO_FILETIME_SECONDS = 9561628800;

const HFS_VOL_INCONSISTENT = 1 << 11;
const HFS_VOL_UNMOUNTED = 1 << 8;

const HFS_NODE_INDEX = 0x00;
const HFS_NODE_HEADER = 0x01;
const HFS_NODE_LEAF = 0xff;

const HFS_KEY_BINARY = 0xbc;

const HFS_CAT_FOLDER = 1;
const HFS_CAT_FILE = 2;
const HFS_CAT_FOLDER_THREAD = 3;
const HFS_CAT_FILE_THREAD = 4;

const HFS_FILE_TYPE_SYMLINK = 0x736c6e6b; // 'slnk'
const HFS_FILE_CREATOR_SYMLINK = 0x72686170; // 'rhap'
const HFS_FILE_TYPE_HARDLINK = 0x686c6e6b; // 'hlnk'
const HFS_FILE_CREATOR_HARDLINK = 0x6866732b; // 'hfs+'

const HFS_S_IFMT = 0xf000;
const HFS_S_IFDIR = 0x4000;
const HFS_S_IFREG = 0x8000;
const HFS_S_IFLNK = 0xa000;

export class HfsPlusUnsupportedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'HfsPlusUnsupportedError';
  }
}

export interface HfsPlusExtent {
  start: number;
  count: number;
}

export interface HfsPlusFork {
  totalSize: number;
  clumpSize: number;
  totalBlocks: number;
  /** The first eight extents stored inline in a fork descriptor. */
  extents: HfsPlusExtent[];
}

export interface HfsPlusVolumeHeader {
  signature: number;
  version: number;
  attributes: number;
  createDate: number;
  modifyDate: number;
  backupDate: number;
  checkedDate: number;
  fileCount: number;
  folderCount: number;
  blockSize: number;
  totalBlocks: number;
  freeBlocks: number;
  nextAllocationBlock: number;
  nextCnid: number;
  writeCount: number;
  encodingBitmap: bigint;
  allocationFork: HfsPlusFork;
  extentsFork: HfsPlusFork;
  catalogFork: HfsPlusFork;
  attributesFork: HfsPlusFork;
  startupFork: HfsPlusFork;
}

export interface HfsPlusEntry {
  cnid: number;
  parentId: number;
  name: string;
  kind: 'file' | 'dir' | 'symlink' | 'other';
  size: number;
  mtimeUnixSeconds: number;
  mtimeT100ns: number;
  /** Present for catalog file records (data fork). */
  dataFork?: HfsPlusFork;
  mode?: number;
}

type HfsBTree = {
  fork: HfsPlusFork;
  cnid: number;
  forkType: number;
  forkBuffer: ForkBuffer;
  header: {
    depth: number;
    rootNode: number;
    leafCount: number;
    leafHead: number;
    leafTail: number;
    nodeSize: number;
    maxKeyLen: number;
    nodeCount: number;
    freeNodes: number;
    btreeType: number;
    keyType: number;
    attributes: number;
  };
  nodes: Map<number, HfsBTreeNode>;
};

interface HfsBTreeRecord {
  key: Buffer;
  data?: Buffer;
  child?: number;
}

interface HfsBTreeNode {
  nodeNum: number;
  type: number;
  height: number;
  numRecords: number;
  next: number;
  prev: number;
  records: HfsBTreeRecord[];
}

export interface HfsPlusVolume {
  reader: PartitionReader;
  header: HfsPlusVolumeHeader;
  blockSize: number;
  totalBlocks: number;
  caseSensitive: boolean;
  catalogTree: HfsBTree;
  extentsTree: HfsBTree;
  rootEntry: HfsPlusEntry;
}

function hfsError(message: string): Error {
  return new Error(`HFS+: ${message}`);
}

function hfsUnsupported(message: string): HfsPlusUnsupportedError {
  return new HfsPlusUnsupportedError(message);
}

function readExact(reader: PartitionReader, offset: number, length: number, what: string): Buffer {
  if (
    !Number.isSafeInteger(offset) ||
    !Number.isSafeInteger(length) ||
    offset < 0 ||
    length < 0 ||
    offset + length > reader.size
  ) {
    throw hfsError(`${what} lies outside the partition`);
  }
  const data = reader.read(offset, length);
  if (!data || data.length !== length) throw hfsError(`${what} could not be read`);
  return data;
}

function readU64BE(buf: Buffer, offset: number, what: string): number {
  const value = buf.readBigUInt64BE(offset);
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw hfsError(`${what} is too large`);
  return Number(value);
}

function isPowerOfTwo(value: number): boolean {
  return Number.isInteger(value) && value > 0 && (value & (value - 1)) === 0;
}

export function isHfsPlusVolume(reader: PartitionReader): boolean {
  try {
    if (reader.size < HFS_PLUS_VOLUME_HEADER_OFFSET + 512) return false;
    const sig = reader.read(HFS_PLUS_VOLUME_HEADER_OFFSET, 2);
    if (sig.length < 2) return false;
    const signature = sig.readUInt16BE(0);
    return signature === HFS_PLUS_SIGNATURE || signature === HFSX_SIGNATURE;
  } catch {
    return false;
  }
}

function parseExtent(buf: Buffer, offset: number): HfsPlusExtent {
  return { start: buf.readUInt32BE(offset), count: buf.readUInt32BE(offset + 4) };
}

function parseFork(buf: Buffer, offset: number): HfsPlusFork {
  const totalSize = readU64BE(buf, offset, 'fork size');
  const clumpSize = buf.readUInt32BE(offset + 8);
  const totalBlocks = buf.readUInt32BE(offset + 12);
  const extents: HfsPlusExtent[] = [];
  for (let i = 0; i < HFS_PLUS_FORK_EXTENT_COUNT; i++) {
    const extent = parseExtent(buf, offset + 16 + i * 8);
    if (extent.count > 0) extents.push(extent);
  }
  return { totalSize, clumpSize, totalBlocks, extents };
}

function parseVolumeHeader(raw: Buffer): HfsPlusVolumeHeader {
  const signature = raw.readUInt16BE(0);
  const version = raw.readUInt16BE(2);
  if (signature !== HFS_PLUS_SIGNATURE && signature !== HFSX_SIGNATURE) {
    throw hfsError('bad volume signature (only HFS+/HFSX is supported)');
  }
  if (version !== 4 && version !== 5) throw hfsError(`unsupported volume version ${version}`);
  const attributes = raw.readUInt32BE(4);
  if ((attributes & HFS_VOL_INCONSISTENT) !== 0) {
    throw hfsError('volume is marked inconsistent (kHFSVolumeInconsistentBit)');
  }
  const blockSize = raw.readUInt32BE(40);
  const totalBlocks = raw.readUInt32BE(44);
  if (!isPowerOfTwo(blockSize) || blockSize < HFS_PLUS_BLOCK_SIZE_MIN || blockSize > HFS_PLUS_BLOCK_SIZE_MAX) {
    throw hfsError(`invalid allocation block size ${blockSize}`);
  }
  if (totalBlocks <= 0) throw hfsError('volume has no allocation blocks');
  const nextAllocationBlock = raw.readUInt32BE(52);
  const nextCnid = raw.readUInt32BE(64);
  return {
    signature,
    version,
    attributes,
    createDate: raw.readUInt32BE(16),
    modifyDate: raw.readUInt32BE(20),
    backupDate: raw.readUInt32BE(24),
    checkedDate: raw.readUInt32BE(28),
    fileCount: raw.readUInt32BE(32),
    folderCount: raw.readUInt32BE(36),
    blockSize,
    totalBlocks,
    freeBlocks: raw.readUInt32BE(48),
    nextAllocationBlock,
    nextCnid,
    writeCount: raw.readUInt32BE(68),
    encodingBitmap: raw.readBigUInt64BE(72),
    allocationFork: parseFork(raw, 112),
    extentsFork: parseFork(raw, 192),
    catalogFork: parseFork(raw, 272),
    attributesFork: parseFork(raw, 352),
    startupFork: parseFork(raw, 432)
  };
}

function validateRawExtents(extents: HfsPlusExtent[], totalBlocks: number, what: string): void {
  for (const extent of extents) {
    if (
      !Number.isSafeInteger(extent.start) ||
      !Number.isSafeInteger(extent.count) ||
      extent.start < 0 ||
      extent.count <= 0 ||
      extent.start + extent.count > totalBlocks
    ) {
      throw hfsError(`${what} extent ${extent.start}+${extent.count} lies outside the volume`);
    }
  }
}

function sumExtentBlocks(extents: HfsPlusExtent[]): number {
  return extents.reduce((sum, extent) => sum + extent.count, 0);
}

class ForkBuffer {
  private readonly cumulative: number[] = [];

  constructor(
    private readonly reader: PartitionReader,
    private readonly blockSize: number,
    private readonly volumeBlocks: number,
    private readonly forkBlocks: number,
    private readonly extents: HfsPlusExtent[],
    private readonly totalSize: number,
    private readonly what: string
  ) {
    let total = 0;
    for (const extent of extents) {
      if (extent.start < 0 || extent.count <= 0 || extent.start + extent.count > volumeBlocks) {
        throw hfsError(`${what} extent lies outside the volume`);
      }
      total += extent.count;
      this.cumulative.push(total);
    }
    if (total !== forkBlocks) {
      throw hfsError(`${what} extents cover ${total} blocks, expected ${forkBlocks}`);
    }
  }

  read(offset: number, length: number): Buffer {
    if (
      !Number.isSafeInteger(offset) ||
      !Number.isSafeInteger(length) ||
      offset < 0 ||
      length < 0 ||
      offset + length > this.totalSize
    ) {
      throw hfsError(`${this.what} read ${offset}+${length} exceeds its size ${this.totalSize}`);
    }
    if (length === 0) return Buffer.alloc(0);
    const out = Buffer.alloc(length);
    let logicalBlock = Math.floor(offset / this.blockSize);
    let inBlock = offset % this.blockSize;
    let outPos = 0;
    let remaining = length;
    while (remaining > 0) {
      let index = 0;
      while (index < this.cumulative.length && this.cumulative[index] <= logicalBlock) index++;
      if (index >= this.cumulative.length) throw hfsError(`${this.what} read runs past the fork's extents`);
      const logicalStart = index === 0 ? 0 : this.cumulative[index - 1];
      const extent = this.extents[index];
      const extentBlocksLeft = logicalStart + extent.count - logicalBlock;
      const take = Math.min(remaining, extentBlocksLeft * this.blockSize - inBlock);
      const physicalBlock = extent.start + (logicalBlock - logicalStart);
      const physicalOffset = physicalBlock * this.blockSize + inBlock;
      if (physicalOffset + take > this.reader.size) {
        throw hfsError(`${this.what} physical range lies outside the partition`);
      }
      const bytes = this.reader.read(physicalOffset, take);
      if (bytes.length !== take) throw hfsError(`${this.what} could not be read`);
      bytes.copy(out, outPos);
      outPos += take;
      remaining -= take;
      inBlock = 0;
      logicalBlock = Math.floor((offset + outPos) / this.blockSize);
      if (logicalBlock >= this.volumeBlocks) break;
    }
    return out;
  }
}

function createForkBuffer(
  reader: PartitionReader,
  header: HfsPlusVolumeHeader,
  fork: HfsPlusFork,
  extents: HfsPlusExtent[],
  what: string,
  limitBytes?: number
): ForkBuffer {
  validateRawExtents(extents, header.totalBlocks, what);
  const logicalSize = limitBytes ?? Math.min(fork.totalSize, fork.totalBlocks * header.blockSize);
  return new ForkBuffer(
    reader,
    header.blockSize,
    header.totalBlocks,
    fork.totalBlocks,
    extents,
    logicalSize,
    what
  );
}

function parseBTreeHeaderRecord(record: Buffer): HfsBTree['header'] {
  if (record.length < 42) throw hfsError('B-tree header record is truncated');
  const nodeSize = record.readUInt16BE(18);
  const maxKeyLen = record.readUInt16BE(20);
  const nodeCount = record.readUInt32BE(22);
  if (!isPowerOfTwo(nodeSize) || nodeSize < HFS_PLUS_NODE_SIZE_MIN || nodeSize > HFS_PLUS_NODE_SIZE_MAX) {
    throw hfsError(`invalid B-tree node size ${nodeSize}`);
  }
  const rootNode = record.readUInt32BE(2);
  const leafCount = record.readUInt32BE(6);
  const leafHead = record.readUInt32BE(10);
  const leafTail = record.readUInt32BE(14);
  if (nodeCount <= 0) throw hfsError('B-tree has no nodes');
  if (rootNode >= nodeCount || (leafCount > 0 && (leafHead >= nodeCount || leafTail >= nodeCount))) {
    throw hfsError('B-tree root/leaf node number is outside the tree');
  }
  return {
    depth: record.readUInt16BE(0),
    rootNode,
    leafCount,
    leafHead,
    leafTail,
    nodeSize,
    maxKeyLen,
    nodeCount,
    freeNodes: record.readUInt32BE(26),
    btreeType: record[36],
    keyType: record[37],
    attributes: record.readUInt32BE(38)
  };
}

function parseNodeRecordOffsets(
  node: Buffer,
  nodeSize: number,
  numRecords: number,
  what: string
): Array<{ start: number; end: number }> {
  if (numRecords < 0 || numRecords > Math.floor((nodeSize - 14) / 4)) {
    throw hfsError(`${what} has an invalid record count ${numRecords}`);
  }
  const tableStart = nodeSize - 2 * (numRecords + 1);
  if (tableStart < 14) throw hfsError(`${what} record offset table overlaps the header`);
  const offsets: number[] = [];
  for (let i = 0; i <= numRecords; i++) {
    offsets.push(node.readUInt16BE(nodeSize - 2 - 2 * i));
  }
  if (offsets[0] !== 14) throw hfsError(`${what} first record does not start after the node descriptor`);
  const ranges: Array<{ start: number; end: number }> = [];
  for (let i = 0; i < numRecords; i++) {
    const start = offsets[i];
    const end = offsets[i + 1];
    if (start < 14 || end <= start || end > tableStart) {
      throw hfsError(`${what} record ${i} has an invalid offset range`);
    }
    ranges.push({ start, end });
  }
  return ranges;
}

function readBTreeNode(tree: HfsBTree, nodeNum: number): HfsBTreeNode {
  if (!Number.isSafeInteger(nodeNum) || nodeNum < 0 || nodeNum >= tree.header.nodeCount) {
    throw hfsError(`B-tree node ${nodeNum} is outside the tree`);
  }
  const cached = tree.nodes.get(nodeNum);
  if (cached) return cached;
  const nodeSize = tree.header.nodeSize;
  const nodeOffset = nodeNum * nodeSize;
  const node = tree.forkBuffer.read(nodeOffset, nodeSize);
  const next = node.readUInt32BE(0);
  const prev = node.readUInt32BE(4);
  const type = node[8];
  const height = node[9];
  const numRecords = node.readUInt16BE(10);
  if (type !== HFS_NODE_LEAF && type !== HFS_NODE_INDEX) {
    throw hfsError(`B-tree node ${nodeNum} is not a leaf or index node`);
  }
  if (type === HFS_NODE_LEAF && height !== 1) {
    throw hfsError(`B-tree leaf node ${nodeNum} has height ${height}`);
  }
  if (type === HFS_NODE_INDEX && (height <= 1 || height > tree.header.depth)) {
    throw hfsError(`B-tree index node ${nodeNum} has invalid height ${height}`);
  }
  const ranges = parseNodeRecordOffsets(node, nodeSize, numRecords, `B-tree node ${nodeNum}`);
  const records: HfsBTreeRecord[] = [];
  for (let i = 0; i < ranges.length; i++) {
    const { start, end } = ranges[i];
    const keyFieldLength = node.readUInt16BE(start);
    const totalKeyLength = keyFieldLength + 2;
    if (totalKeyLength < 2 || (totalKeyLength & 1) !== 0 || totalKeyLength >= end - start) {
      throw hfsError(`B-tree node ${nodeNum} record ${i} has an invalid key length`);
    }
    const key = Buffer.from(node.subarray(start, start + totalKeyLength));
    if (type === HFS_NODE_INDEX) {
      if (start + totalKeyLength + 4 > end) {
        throw hfsError(`B-tree node ${nodeNum} index record ${i} has no child pointer`);
      }
      const child = node.readUInt32BE(start + totalKeyLength);
      if (child >= tree.header.nodeCount) {
        throw hfsError(`B-tree node ${nodeNum} child ${child} is outside the tree`);
      }
      records.push({ key, child });
    } else {
      records.push({ key, data: Buffer.from(node.subarray(start + totalKeyLength, end)) });
    }
  }
  const result: HfsBTreeNode = { nodeNum, type, height, numRecords, next, prev, records };
  tree.nodes.set(nodeNum, result);
  return result;
}

function createBTree(
  reader: PartitionReader,
  header: HfsPlusVolumeHeader,
  fork: HfsPlusFork,
  cnid: number,
  forkType: number,
  extents: HfsPlusExtent[],
  what: string
): HfsBTree {
  if (fork.totalBlocks <= 0) throw hfsError(`${what} fork is empty`);
  const forkBuffer = createForkBuffer(
    reader,
    header,
    fork,
    extents,
    what,
    fork.totalBlocks * header.blockSize
  );
  const prefix = forkBuffer.read(0, Math.min(512, fork.totalBlocks * header.blockSize));
  if (prefix.length < 512) throw hfsError(`${what} header node is truncated`);
  // Locate node size from the header record (record 0 starts at byte 14 and
  // its node_size field is at record offset 18, i.e. byte 32 of node 0).
  const nodeSize = prefix.readUInt16BE(32);
  if (!isPowerOfTwo(nodeSize) || nodeSize < HFS_PLUS_NODE_SIZE_MIN || nodeSize > HFS_PLUS_NODE_SIZE_MAX) {
    throw hfsError(`${what} has an invalid node size ${nodeSize}`);
  }
  if (nodeSize > fork.totalBlocks * header.blockSize) throw hfsError(`${what} node size exceeds its fork`);
  const node0 = forkBuffer.read(0, nodeSize);
  const nodeType = node0[8];
  const numRecords = node0.readUInt16BE(10);
  if (nodeType !== HFS_NODE_HEADER) throw hfsError(`${what} node 0 is not a header node`);
  if (numRecords < 1) throw hfsError(`${what} header node has no records`);
  const ranges = parseNodeRecordOffsets(node0, nodeSize, numRecords, `${what} header node`);
  const headerRecord = node0.subarray(ranges[0].start, ranges[0].end);
  const parsedHeader = parseBTreeHeaderRecord(headerRecord);
  if (parsedHeader.nodeSize !== nodeSize) throw hfsError(`${what} header node size mismatch`);
  if (parsedHeader.nodeCount * nodeSize > fork.totalBlocks * header.blockSize) {
    throw hfsError(`${what} node count does not fit its fork`);
  }
  return {
    fork,
    cnid,
    forkType,
    forkBuffer,
    header: parsedHeader,
    nodes: new Map()
  };
}

function compareExtentKeys(a: { forkType: number; cnid: number; startBlock: number }, b: typeof a): number {
  if (a.forkType !== b.forkType) return a.forkType < b.forkType ? -1 : 1;
  if (a.cnid !== b.cnid) return a.cnid < b.cnid ? -1 : 1;
  if (a.startBlock !== b.startBlock) return a.startBlock < b.startBlock ? -1 : 1;
  return 0;
}

function parseExtentKey(key: Buffer): { forkType: number; cnid: number; startBlock: number } {
  if (key.length < 12) throw hfsError('extents overflow key is truncated');
  return { forkType: key[2], cnid: key.readUInt32BE(4), startBlock: key.readUInt32BE(8) };
}

function findExtentsOverflowRecord(
  tree: HfsBTree,
  target: { forkType: number; cnid: number; startBlock: number }
): HfsPlusExtent[] | null {
  if (tree.header.rootNode === 0 || tree.header.leafCount === 0) return null;
  let nodeNum = tree.header.rootNode;
  let leaf: HfsBTreeNode | null = null;
  for (let guard = 0; guard < 64; guard++) {
    const node = readBTreeNode(tree, nodeNum);
    if (node.type === HFS_NODE_LEAF) {
      leaf = node;
      break;
    }
    let lo = 0;
    let hi = node.records.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      const recKey = parseExtentKey(node.records[mid].key);
      if (compareExtentKeys(recKey, target) <= 0) lo = mid + 1;
      else hi = mid;
    }
    const index = Math.max(0, lo - 1);
    const child = node.records[index]?.child;
    if (child === undefined) throw hfsError('extents overflow index node has no child');
    nodeNum = child;
  }
  if (!leaf) throw hfsError('extents overflow tree is too deep');
  let current: HfsBTreeNode | null = leaf;
  const visited = new Set<number>();
  let first = true;
  while (current) {
    if (visited.has(current.nodeNum)) throw hfsError('extents overflow leaf chain loops');
    visited.add(current.nodeNum);
    let startIndex = 0;
    if (first) {
      let lo = 0;
      let hi = current.records.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (compareExtentKeys(parseExtentKey(current.records[mid].key), target) < 0) lo = mid + 1;
        else hi = mid;
      }
      startIndex = lo;
      first = false;
    }
    for (let i = startIndex; i < current.records.length; i++) {
      const rec = current.records[i];
      const recKey = parseExtentKey(rec.key);
      const cmp = compareExtentKeys(recKey, target);
      if (cmp === 0) {
        if (!rec.data || rec.data.length < 64) throw hfsError('extents overflow record is truncated');
        const extents: HfsPlusExtent[] = [];
        for (let j = 0; j < HFS_PLUS_FORK_EXTENT_COUNT; j++) {
          const extent = parseExtent(rec.data, j * 8);
          if (extent.count > 0) extents.push(extent);
        }
        return extents;
      }
      if (cmp > 0) return null;
    }
    if (current.next === 0) break;
    current = readBTreeNode(tree, current.next);
  }
  return null;
}

function resolveForkExtents(
  reader: PartitionReader,
  header: HfsPlusVolumeHeader,
  extentsTree: HfsBTree | null,
  fork: HfsPlusFork,
  cnid: number,
  forkType: number,
  what: string
): HfsPlusExtent[] {
  const extents: HfsPlusExtent[] = fork.extents.map((e) => ({ ...e }));
  validateRawExtents(extents, header.totalBlocks, what);
  let total = sumExtentBlocks(extents);
  if (total > fork.totalBlocks) throw hfsError(`${what} inline extents exceed total_blocks`);
  let guard = 0;
  while (total < fork.totalBlocks) {
    if (!extentsTree) throw hfsUnsupported(`${what} is fragmented but the extents overflow tree is unavailable`);
    if (++guard > 4096) throw hfsError(`${what} extents overflow chain is too long`);
    const overflow = findExtentsOverflowRecord(extentsTree, { forkType, cnid, startBlock: total });
    if (!overflow || overflow.length === 0) {
      throw hfsError(`${what} is missing an extents overflow record at block ${total}`);
    }
    validateRawExtents(overflow, header.totalBlocks, `${what} overflow`);
    extents.push(...overflow);
    total = sumExtentBlocks(extents);
    if (total > fork.totalBlocks) throw hfsError(`${what} extents cover more than total_blocks`);
  }
  return extents;
}

function createExtentsTree(reader: PartitionReader, header: HfsPlusVolumeHeader): HfsBTree {
  const fork = header.extentsFork;
  if (fork.totalBlocks <= 0) throw hfsError('volume has no extents overflow file');
  const raw = fork.extents.map((e) => ({ ...e }));
  validateRawExtents(raw, header.totalBlocks, 'extents overflow file');
  if (sumExtentBlocks(raw) !== fork.totalBlocks) {
    throw hfsUnsupported('the extents overflow file is itself fragmented');
  }
  return createBTree(reader, header, fork, 3, 0, raw, 'extents overflow B-tree');
}

function catalogKey(key: Buffer): { parentId: number; name: string } {
  if (key.length < 8) throw hfsError('catalog key is truncated');
  const parentId = key.readUInt32BE(2);
  const nameLength = key.readUInt16BE(6);
  const byteLength = nameLength * 2;
  if (8 + byteLength > key.length) throw hfsError('catalog key name exceeds the key');
  let name = '';
  for (let i = 0; i < nameLength; i++) {
    name += String.fromCharCode(key.readUInt16BE(8 + i * 2));
  }
  return { parentId, name: name.normalize('NFC') };
}

function hfsDateToUnixSeconds(hfsSeconds: number): number {
  return hfsSeconds - HFS_TIME_TO_UNIX_SECONDS;
}

function hfsDateToEntryTimes(hfsSeconds: number): { unix: number; filetime: number } {
  return {
    unix: hfsDateToUnixSeconds(hfsSeconds),
    filetime: (hfsSeconds + HFS_TIME_TO_FILETIME_SECONDS) * 1e7
  };
}

function parseCatalogEntry(key: Buffer, data: Buffer): HfsPlusEntry | null {
  const { parentId, name } = catalogKey(key);
  if (data.length < 2) throw hfsError('catalog record is truncated');
  const type = data.readUInt16BE(0);
  if (type === HFS_CAT_FOLDER_THREAD || type === HFS_CAT_FILE_THREAD) return null;
  if (type === HFS_CAT_FOLDER) {
    if (data.length < 88) throw hfsError(`catalog folder record "${name}" is truncated`);
    const flags = data.readUInt16BE(2);
    const cnid = data.readUInt32BE(8);
    const mtime = hfsDateToEntryTimes(data.readUInt32BE(16));
    if (cnid <= 0) throw hfsError(`catalog folder record "${name}" has an invalid CNID`);
    void flags;
    return {
      cnid,
      parentId,
      name,
      kind: 'dir',
      size: 0,
      mtimeUnixSeconds: mtime.unix,
      mtimeT100ns: mtime.filetime,
      mode: data.readUInt16BE(42)
    };
  }
  if (type === HFS_CAT_FILE) {
    if (data.length < 88 + HFS_PLUS_FORK_SIZE) {
      throw hfsError(`catalog file record "${name}" is truncated`);
    }
    const flags = data.readUInt16BE(2);
    const cnid = data.readUInt32BE(8);
    if (cnid <= 0) throw hfsError(`catalog file record "${name}" has an invalid CNID`);
    const mtime = hfsDateToEntryTimes(data.readUInt32BE(16));
    const mode = data.readUInt16BE(42);
    const fdType = data.readUInt32BE(48);
    const fdCreator = data.readUInt32BE(52);
    const dataFork = parseFork(data, 88);
    const typeBits = mode & HFS_S_IFMT;
    let kind: HfsPlusEntry['kind'];
    if (typeBits === HFS_S_IFLNK || (fdType === HFS_FILE_TYPE_SYMLINK && fdCreator === HFS_FILE_CREATOR_SYMLINK)) {
      kind = 'symlink';
    } else if (fdType === HFS_FILE_TYPE_HARDLINK && fdCreator === HFS_FILE_CREATOR_HARDLINK) {
      kind = 'other';
    } else if (typeBits === HFS_S_IFDIR) {
      kind = 'dir';
    } else if (typeBits === 0 || typeBits === HFS_S_IFREG) {
      kind = 'file';
    } else {
      kind = 'other';
    }
    void flags;
    return {
      cnid,
      parentId,
      name,
      kind,
      size: dataFork.totalSize,
      mtimeUnixSeconds: mtime.unix,
      mtimeT100ns: mtime.filetime,
      dataFork,
      mode
    };
  }
  // Unknown catalog record types are ignored rather than guessed as files.
  return null;
}

function catalogEntriesForParent(tree: HfsBTree, parentId: number): HfsPlusEntry[] {
  if (tree.header.rootNode === 0 || tree.header.leafCount === 0) return [];
  let nodeNum = tree.header.rootNode;
  let leaf: HfsBTreeNode | null = null;
  for (let guard = 0; guard < 64; guard++) {
    const node = readBTreeNode(tree, nodeNum);
    if (node.type === HFS_NODE_LEAF) {
      leaf = node;
      break;
    }
    let lo = 0;
    let hi = node.records.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      const p = node.records[mid].key.readUInt32BE(2);
      if (p < parentId) lo = mid + 1;
      else hi = mid;
    }
    const index = lo > 0 ? lo - 1 : 0;
    const child = node.records[index]?.child;
    if (child === undefined) throw hfsError('catalog index node has no child');
    nodeNum = child;
  }
  if (!leaf) throw hfsError('catalog tree is too deep');
  const entries: HfsPlusEntry[] = [];
  const visited = new Set<number>();
  let current: HfsBTreeNode | null = leaf;
  let first = true;
  while (current) {
    if (visited.has(current.nodeNum)) throw hfsError('catalog leaf chain loops');
    visited.add(current.nodeNum);
    let startIndex = 0;
    if (first) {
      let lo = 0;
      let hi = current.records.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        const p = current.records[mid].key.readUInt32BE(2);
        if (p < parentId) lo = mid + 1;
        else hi = mid;
      }
      startIndex = lo;
      first = false;
    }
    let passedParent = false;
    for (let i = startIndex; i < current.records.length; i++) {
      const rec = current.records[i];
      const p = rec.key.readUInt32BE(2);
      if (p < parentId) continue;
      if (p > parentId) {
        passedParent = true;
        break;
      }
      if (!rec.data) throw hfsError('catalog leaf record has no data');
      const entry = parseCatalogEntry(rec.key, rec.data);
      if (entry) entries.push(entry);
    }
    if (passedParent || current.next === 0) break;
    current = readBTreeNode(tree, current.next);
  }
  return entries;
}

function parseVolumeCore(reader: PartitionReader): {
  header: HfsPlusVolumeHeader;
  extentsTree: HfsBTree;
  catalogTree: HfsBTree;
  volumeSizeBytes: number;
} {
  if (reader.size < HFS_PLUS_VOLUME_HEADER_OFFSET + 512) {
    throw hfsError('partition is too small to hold an HFS+ volume header');
  }
  const raw = Buffer.from(readExact(reader, HFS_PLUS_VOLUME_HEADER_OFFSET, 512, 'volume header'));
  const header = parseVolumeHeader(raw);
  const volumeSizeBytes = header.blockSize * header.totalBlocks;
  if (!Number.isSafeInteger(volumeSizeBytes) || volumeSizeBytes > reader.size) {
    throw hfsError(`volume size ${volumeSizeBytes} does not fit the partition (${reader.size} bytes)`);
  }
  const extentsTree = createExtentsTree(reader, header);
  const catalogExtents = resolveForkExtents(reader, header, extentsTree, header.catalogFork, 4, 0, 'catalog file');
  const catalogTree = createBTree(reader, header, header.catalogFork, 4, 0, catalogExtents, 'catalog B-tree');
  return { header, extentsTree, catalogTree, volumeSizeBytes };
}

export function parseHfsPlusVolume(reader: PartitionReader): HfsPlusVolume {
  const { header, extentsTree, catalogTree } = parseVolumeCore(reader);
  const rootTime = hfsDateToEntryTimes(header.modifyDate);
  const rootEntry: HfsPlusEntry = {
    cnid: HFS_PLUS_ROOT_CNID,
    parentId: 1,
    name: '',
    kind: 'dir',
    size: 0,
    mtimeUnixSeconds: rootTime.unix,
    mtimeT100ns: rootTime.filetime
  };
  return {
    reader,
    header,
    blockSize: header.blockSize,
    totalBlocks: header.totalBlocks,
    caseSensitive:
      header.signature === HFSX_SIGNATURE && catalogTree.header.keyType === HFS_KEY_BINARY,
    catalogTree,
    extentsTree,
    rootEntry
  };
}

/** List direct catalog children of a folder CNID. */
export function listHfsPlusDirectory(volume: HfsPlusVolume, dirCnid: number): HfsPlusEntry[] {
  const entries = catalogEntriesForParent(volume.catalogTree, dirCnid);
  return entries;
}

function resolveEntryDataFork(volume: HfsPlusVolume, entry: HfsPlusEntry): ForkBuffer {
  if (!entry.dataFork) throw hfsError(`entry ${entry.cnid} has no data fork`);
  const extents = resolveForkExtents(
    volume.reader,
    volume.header,
    volume.extentsTree,
    entry.dataFork,
    entry.cnid,
    0,
    `file ${entry.cnid} data fork`
  );
  return createForkBuffer(volume.reader, volume.header, entry.dataFork, extents, `file ${entry.cnid}`);
}

/** Stream a regular file's data fork in logical order. */
export function forEachHfsPlusFileChunk(
  volume: HfsPlusVolume,
  entry: HfsPlusEntry,
  emit: (chunk: Buffer) => void,
  chunkBytes = HFS_PLUS_STREAM_CHUNK_BYTES
): void {
  if (entry.kind !== 'file') throw hfsError(`entry ${entry.cnid} is not a regular file`);
  if (!Number.isFinite(chunkBytes) || chunkBytes <= 0) throw hfsError('invalid chunk size');
  if (entry.size === 0) return;
  const fork = entry.dataFork;
  if (!fork) throw hfsError(`file ${entry.cnid} has no data fork`);
  if (entry.size > fork.totalBlocks * volume.blockSize) {
    throw hfsError(`file ${entry.cnid} size exceeds its allocated blocks`);
  }
  const buffer = resolveEntryDataFork(volume, entry);
  let offset = 0;
  while (offset < entry.size) {
    const take = Math.min(chunkBytes, entry.size - offset);
    emit(buffer.read(offset, take));
    offset += take;
  }
}

export function readHfsPlusFileData(volume: HfsPlusVolume, entry: HfsPlusEntry): Buffer {
  const chunks: Buffer[] = [];
  forEachHfsPlusFileChunk(volume, entry, (chunk) => chunks.push(Buffer.from(chunk)));
  return Buffer.concat(chunks, entry.size);
}

/** True when the volume header advertises a journaled HFS+ volume. */
export function isHfsPlusJournaled(volume: HfsPlusVolume): boolean {
  return (volume.header.attributes & (1 << 13)) !== 0;
}

/** True when the volume header's clean-unmount bit is set. */
export function isHfsPlusCleanlyUnmounted(volume: HfsPlusVolume): boolean {
  return (volume.header.attributes & HFS_VOL_UNMOUNTED) !== 0;
}

/**
 * Read the HFS+ allocation file and map allocated allocation blocks onto the
 * caller's capture blocks. Returns null on any unreadable/unsupported layout
 * so used-blocks capture falls back to a full capture.
 */
export function readHfsPlusUsedBlocks(
  reader: PartitionReader,
  partitionSize: number,
  captureBlockSize: number
): Set<number> | null {
  try {
    if (captureBlockSize <= 0) return null;
    const { header, extentsTree } = parseVolumeCore(reader);
    const allocFork = header.allocationFork;
    const bitmapBytes = Math.ceil(header.totalBlocks / 8);
    if (bitmapBytes <= 0 || bitmapBytes > HFS_PLUS_ALLOCATION_MAX_BYTES) return null;
    if (allocFork.totalSize < bitmapBytes) return null;
    const extents = resolveForkExtents(
      reader,
      header,
      extentsTree,
      allocFork,
      6,
      0,
      'allocation file'
    );
    const buffer = createForkBuffer(
      reader,
      header,
      allocFork,
      extents,
      'allocation file',
      bitmapBytes
    );
    const bitmap = buffer.read(0, bitmapBytes);
    const imageBlocks = Math.ceil(partitionSize / captureBlockSize);
    const used = new Set<number>();
    const markRange = (startByte: number, endByte: number): void => {
      if (endByte <= startByte) return;
      const first = Math.floor(startByte / captureBlockSize);
      const last = Math.min(imageBlocks - 1, Math.ceil(endByte / captureBlockSize) - 1);
      for (let b = first; b <= last; b++) used.add(b);
    };
    for (let block = 0; block < header.totalBlocks; block++) {
      const byte = bitmap[block >> 3];
      const mask = 0x80 >> (block & 7);
      if ((byte & mask) === 0) continue;
      const start = block * header.blockSize;
      const end = Math.min(partitionSize, start + header.blockSize);
      markRange(start, end);
    }
    return used;
  } catch {
    return null;
  }
}
