import { updateXfsCrc } from '../../src/main/imaging/fs/xfs';

/**
 * Synthetic XFS v4/v5 fixture (default 2 allocation groups x 64 blocks x 4 KiB).
 * Layout is minimal but matches the on-disk structures the reader parses:
 * superblock + AGF/AGI/AGFL in block 0 of each AG, single-block bnobt/cntbt/
 * inobt roots in blocks 1-3, inode blocks 4-5, and data/directory blocks.
 *
 * Directories cover all four v2 formats (shortform root, block-format docs,
 * leaf1 leafdir, node+leafN nodedir). Files cover inline symlink, EXTENTS with
 * holes and an unwritten extent, and an inode-rooted BMBT (BTREE format).
 */

export const XFS_FX_BLOCKSIZE = 4096;
export const XFS_FX_SECTSIZE = 512;
export const XFS_FX_INODESIZE = 512;
export const XFS_FX_DEFAULT_AGBLOCKS = 64;
export const XFS_FX_DEFAULT_AGCOUNT = 2;

export const XFS_HELLO = Buffer.from('Hello from XFS!\n', 'utf8');
export const XFS_NOTES = Buffer.from('Nested note inside docs.\n', 'utf8');
export const XFS_CAFE = Buffer.from('café\n', 'utf8');
export const XFS_ALPHA = Buffer.from('alpha\n', 'utf8');
export const XFS_BETA = Buffer.from('beta\n', 'utf8');
export const XFS_NESTED = Buffer.from('nested\n', 'utf8');
export const XFS_BIG_SIZE = 5 * XFS_FX_BLOCKSIZE - 100;
export const XFS_SPARSE_SIZE = 3 * XFS_FX_BLOCKSIZE;
export const XFS_BTREE_SIZE = 2 * XFS_FX_BLOCKSIZE;
export const XFS_MTIME_SEC = 1700000000;
export const XFS_MTIME_NSEC = 123456789;

export function xfsPattern(blockIndex: number, length: number): Buffer {
  const b = Buffer.alloc(length);
  for (let i = 0; i < length; i++) b[i] = (blockIndex * 37 + i * 13 + 7) & 0xff;
  return b;
}

export function expectedXfsBig(): Buffer {
  const out = Buffer.alloc(XFS_BIG_SIZE);
  xfsPattern(0, XFS_FX_BLOCKSIZE).copy(out, 0);
  xfsPattern(1, XFS_FX_BLOCKSIZE).copy(out, XFS_FX_BLOCKSIZE);
  // logical block 2 is a hole (stays zero)
  xfsPattern(3, XFS_FX_BLOCKSIZE).copy(out, 3 * XFS_FX_BLOCKSIZE);
  // logical block 4 is unwritten (stays zero)
  return out.subarray(0, XFS_BIG_SIZE);
}

export function expectedXfsSparse(): Buffer {
  const out = Buffer.alloc(XFS_SPARSE_SIZE);
  xfsPattern(10, XFS_FX_BLOCKSIZE).copy(out, 0);
  return out;
}

export function expectedXfsBtree(): Buffer {
  const out = Buffer.alloc(XFS_BTREE_SIZE);
  xfsPattern(20, XFS_FX_BLOCKSIZE).copy(out, 0);
  xfsPattern(21, XFS_FX_BLOCKSIZE).copy(out, XFS_FX_BLOCKSIZE);
  return out;
}

export interface XfsFixtureOptions {
  /** v5 CRC-enabled filesystem (default true); false builds a v4 volume. */
  crc?: boolean;
  bigtime?: boolean;
  nrext64?: boolean;
  label?: string;
  agblocks?: number;
  agcount?: number;
  /** Length of the last AG in blocks (defaults to agblocks, a full last AG). */
  lastAgLength?: number;
  /** Mark the last block of the last AG as used (no free extent touches its end). */
  lastAgEndUsed?: boolean;
  /** In the last AG, mark every even block in [4, agblocks) used (leaves ~1-block free extents). */
  lastAgAlternatingUsed?: boolean;
  /** Set bnobt/cntbt root levels to 2 in the last AG (unsupported for grow). */
  lastAgMultiLevel?: boolean;
  /** Extra incompat feature bits for the superblock. */
  incompatExtra?: number;
  /** Give hello.txt an attribute fork (di_forkoff=2, 16-byte data fork). */
  withAttrFork?: boolean;
}

export interface XfsFixture {
  data: Buffer;
  crc: boolean;
  blocksize: number;
  sectsize: number;
  inodesize: number;
  inopblock: number;
  agblocks: number;
  agcount: number;
  agblklog: number;
  uuid: Buffer;
  rootIno: number;
  inodes: Record<string, number>;
  freeExtents: Array<{ agno: number; start: number; count: number }>;
  usedFsBlocks: number[];
  geometry: { dblocks: number; fdblocks: number };
}

const DIR2_BLOCK_MAGIC = 0x58443242;
const DIR3_BLOCK_MAGIC = 0x58444233;
const DIR2_DATA_MAGIC = 0x58443244;
const DIR3_DATA_MAGIC = 0x58444433;
const DIR2_LEAF1_MAGIC = 0xd2f1;
const DIR2_LEAFN_MAGIC = 0xd2ff;
const DIR3_LEAF1_MAGIC = 0x3df1;
const DIR3_LEAFN_MAGIC = 0x3dff;
const DA_NODE_MAGIC = 0xfebe;
const DA3_NODE_MAGIC = 0x3ebe;
const ABTB_MAGIC = 0x41425442;
const ABTB_CRC_MAGIC = 0x41423342;
const ABTC_MAGIC = 0x41425443;
const ABTC_CRC_MAGIC = 0x41423343;
const IBT_MAGIC = 0x49414254;
const IBT_CRC_MAGIC = 0x49414233;
const BMAP_MAGIC = 0x424d4150;
const BMAP_CRC_MAGIC = 0x424d4133;
const LEAF_OFFSET = 2 ** 35;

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

interface Entry {
  name: string;
  ino: number;
  ftype?: number;
}

interface FxConfig {
  crc: boolean;
  hasFtype: boolean;
  bigtime: boolean;
  nrext64: boolean;
  blocksize: number;
  sectsize: number;
  inodesize: number;
  inopblock: number;
  dirBlockSize: number;
  agblocks: number;
  agcount: number;
  agblklog: number;
  uuid: Buffer;
  metaUuid: Buffer;
  label: string;
  featuresIncompat: number;
  featuresRoCompat: number;
  freeExtents: Array<{ agno: number; start: number; count: number }>;
  usedByAg: Set<number>[];
  lastAgMultiLevel?: boolean;
}

function writeDataEntries(
  block: Buffer,
  start: number,
  entries: Entry[],
  hasFtype: boolean
): number[] {
  let offset = start;
  const offsets: number[] = [];
  for (const e of entries) {
    const nameBuf = Buffer.from(e.name, 'utf8');
    const recordSize = roundUp(9 + nameBuf.length + (hasFtype ? 1 : 0) + 2, 8);
    offsets.push(offset);
    block.writeBigUInt64BE(BigInt(e.ino), offset);
    block[offset + 8] = nameBuf.length;
    nameBuf.copy(block, offset + 9);
    if (hasFtype) block[offset + 9 + nameBuf.length] = e.ftype ?? 1;
    block.writeUInt16BE(offset, offset + recordSize - 2);
    offset += recordSize;
  }
  return offsets;
}

function fillFreeEntry(block: Buffer, offset: number, end: number): void {
  const length = end - offset;
  if (length === 0) return;
  if (length < 8 || length % 8 !== 0) throw new Error('fixture: bad free-space length');
  block.writeUInt16BE(0xffff, offset);
  block.writeUInt16BE(length, offset + 2);
  block.writeUInt16BE(offset, offset + length - 2);
}

function buildDataBlock(cfg: FxConfig, entries: Entry[]): { block: Buffer; offsets: number[] } {
  const block = Buffer.alloc(cfg.dirBlockSize);
  block.writeUInt32BE(cfg.crc ? DIR3_DATA_MAGIC : DIR2_DATA_MAGIC, 0);
  const start = cfg.crc ? 64 : 16;
  const offsets = writeDataEntries(block, start, entries, cfg.hasFtype);
  fillFreeEntry(block, offsets[offsets.length - 1] + roundUp(9 + Buffer.byteLength(entries[entries.length - 1].name) + (cfg.hasFtype ? 1 : 0) + 2, 8), cfg.dirBlockSize);
  return { block, offsets };
}

function buildBlockDir(cfg: FxConfig, entries: Entry[]): { block: Buffer; offsets: number[] } {
  const block = Buffer.alloc(cfg.dirBlockSize);
  block.writeUInt32BE(cfg.crc ? DIR3_BLOCK_MAGIC : DIR2_BLOCK_MAGIC, 0);
  const start = cfg.crc ? 64 : 16;
  const dataEnd = cfg.dirBlockSize - 8 - entries.length * 8;
  const offsets = writeDataEntries(block, start, entries, cfg.hasFtype);
  const afterEntries = offsets[offsets.length - 1] + roundUp(
    9 + Buffer.byteLength(entries[entries.length - 1].name) + (cfg.hasFtype ? 1 : 0) + 2,
    8
  );
  fillFreeEntry(block, afterEntries, dataEnd);
  offsets.forEach((offset, i) => {
    block.writeUInt32BE(i + 1, dataEnd + i * 8);
    block.writeUInt32BE(offset >> 3, dataEnd + i * 8 + 4);
  });
  block.writeUInt32BE(entries.length, cfg.dirBlockSize - 8);
  block.writeUInt32BE(0, cfg.dirBlockSize - 4);
  return { block, offsets };
}

function buildLeafBlock(
  cfg: FxConfig,
  kind: 'leaf1' | 'leafn',
  addresses: number[],
  dataBlockCount = 1
): Buffer {
  const block = Buffer.alloc(cfg.dirBlockSize);
  const headerSize = cfg.crc ? 64 : 16;
  const magic = cfg.crc
    ? kind === 'leaf1'
      ? DIR3_LEAF1_MAGIC
      : DIR3_LEAFN_MAGIC
    : kind === 'leaf1'
      ? DIR2_LEAF1_MAGIC
      : DIR2_LEAFN_MAGIC;
  block.writeUInt16BE(magic, 8);
  block.writeUInt16BE(addresses.length, cfg.crc ? 56 : 12);
  block.writeUInt16BE(0, cfg.crc ? 58 : 14);
  addresses.forEach((address, i) => {
    block.writeUInt32BE(i + 1, headerSize + i * 8);
    block.writeUInt32BE(address, headerSize + i * 8 + 4);
  });
  if (kind === 'leaf1') {
    const tail = cfg.dirBlockSize - 4;
    block.writeUInt32BE(dataBlockCount, tail);
    for (let i = 0; i < dataBlockCount; i++) block.writeUInt16BE(0, tail - dataBlockCount * 2 + i * 2);
  }
  return block;
}

function buildNodeBlock(cfg: FxConfig, children: number[]): Buffer {
  const block = Buffer.alloc(cfg.dirBlockSize);
  const headerSize = cfg.crc ? 64 : 16;
  block.writeUInt16BE(cfg.crc ? DA3_NODE_MAGIC : DA_NODE_MAGIC, 8);
  block.writeUInt16BE(children.length, cfg.crc ? 56 : 12);
  block.writeUInt16BE(0, cfg.crc ? 58 : 14);
  children.forEach((child, i) => {
    block.writeUInt32BE(i + 1, headerSize + i * 8);
    block.writeUInt32BE(child, headerSize + i * 8 + 4);
  });
  return block;
}

function buildShortformDir(cfg: FxConfig, selfIno: number, parentIno: number, entries: Entry[]): Buffer {
  const all: Entry[] = [{ name: '.', ino: selfIno, ftype: 2 }, { name: '..', ino: parentIno, ftype: 2 }, ...entries];
  const header = Buffer.alloc(6);
  header[0] = all.length;
  header[1] = 0;
  header.writeUInt32BE(parentIno, 2);
  const parts: Buffer[] = [header];
  for (const e of all) {
    const nameBuf = Buffer.from(e.name, 'utf8');
    const entry = Buffer.alloc(3 + nameBuf.length + (cfg.hasFtype ? 1 : 0) + 4);
    entry[0] = nameBuf.length;
    nameBuf.copy(entry, 3);
    let p = 3 + nameBuf.length;
    if (cfg.hasFtype) entry[p++] = e.ftype ?? 1;
    entry.writeUInt32BE(e.ino, p);
    parts.push(entry);
  }
  return Buffer.concat(parts);
}

function encodeExtents(
  extents: Array<{ logical: number; physical: number; count: number; unwritten?: boolean }>
): Buffer {
  const out = Buffer.alloc(extents.length * 16);
  extents.forEach((ext, i) => {
    const l0 =
      (ext.unwritten ? 1n << 63n : 0n) |
      (BigInt(ext.logical) << 9n) |
      ((BigInt(ext.physical) >> 43n) & 0x1ffn);
    const l1 = ((BigInt(ext.physical) & ((1n << 43n) - 1n)) << 21n) | BigInt(ext.count);
    out.writeBigUInt64BE(l0, i * 16);
    out.writeBigUInt64BE(l1, i * 16 + 8);
  });
  return out;
}

interface InodeSpec {
  mode: number;
  format: number;
  size: number;
  dataFork: Buffer;
  nextents?: number;
  nblocks?: number;
  mtimeSec?: number;
  mtimeNsec?: number;
  forkoff?: number;
}

function buildInode(cfg: FxConfig, ino: number, spec: InodeSpec): Buffer {
  const buf = Buffer.alloc(cfg.inodesize);
  const version = cfg.crc ? 3 : 2;
  const coreSize = version === 3 ? 176 : 100;
  buf.writeUInt16BE(0x494e, 0); // di_magic
  buf.writeUInt16BE(spec.mode, 2);
  buf[4] = version;
  buf[5] = spec.format;
  buf.writeUInt32BE(1, 16); // di_nlink
  const flags2 = (cfg.bigtime ? 1n << 3n : 0n) | (cfg.nrext64 ? 1n << 4n : 0n);
  if (cfg.nrext64) {
    buf.writeBigUInt64BE(BigInt(spec.nextents ?? 0), 24);
  } else {
    buf.writeUInt32BE(spec.nextents ?? 0, 76);
  }
  buf.writeBigUInt64BE(BigInt(spec.size), 56);
  buf.writeBigUInt64BE(BigInt(spec.nblocks ?? 0), 64);
  buf[82] = spec.forkoff ?? 0; // di_forkoff (relative to the literal area)
  buf.writeUInt16BE(0, 90); // di_flags
  buf.writeUInt32BE(0xffffffff, 96); // di_next_unlinked
  if (version === 3) {
    buf.writeBigUInt64BE(flags2, 120);
    buf.writeBigUInt64BE(BigInt(ino), 152);
    cfg.metaUuid.copy(buf, 160);
  }
  const mtimeSec = spec.mtimeSec ?? XFS_MTIME_SEC;
  const mtimeNsec = spec.mtimeNsec ?? XFS_MTIME_NSEC;
  if (version === 3 && (flags2 & (1n << 3n)) !== 0n) {
    const ns = (BigInt(mtimeSec) + 2147483648n) * 1000000000n + BigInt(mtimeNsec);
    buf.writeBigUInt64BE(ns, 40);
  } else {
    buf.writeInt32BE(mtimeSec, 40);
    buf.writeUInt32BE(mtimeNsec, 44);
  }
  if (coreSize + spec.dataFork.length > cfg.inodesize) {
    throw new Error(`fixture: data fork does not fit in inode ${ino}`);
  }
  spec.dataFork.copy(buf, coreSize);
  if (version === 3) updateXfsCrc(buf, 100);
  return buf;
}

function buildSuperblock(cfg: FxConfig, dblocks: number, fdblocks: number, rootino: number, inodeCount: number): Buffer {
  const sb = Buffer.alloc(cfg.sectsize);
  sb.writeUInt32BE(0x58465342, 0); // XFSB
  sb.writeUInt32BE(cfg.blocksize, 4);
  sb.writeBigUInt64BE(BigInt(dblocks), 8);
  sb.writeBigUInt64BE(0n, 16); // rblocks
  sb.writeBigUInt64BE(0n, 24); // rextents
  cfg.uuid.copy(sb, 32);
  sb.writeBigUInt64BE(0n, 48); // logstart
  sb.writeBigUInt64BE(BigInt(rootino), 56);
  sb.writeBigUInt64BE(0n, 64); // rbmino
  sb.writeBigUInt64BE(0n, 72); // rsumino
  sb.writeUInt32BE(1, 80); // rextsize
  sb.writeUInt32BE(cfg.agblocks, 84);
  sb.writeUInt32BE(cfg.agcount, 88);
  sb.writeUInt32BE(0, 92); // rbmblocks
  sb.writeUInt32BE(0, 96); // logblocks
  sb.writeUInt16BE(cfg.crc ? 0xb4a5 : 0xb4a4, 100);
  sb.writeUInt16BE(cfg.sectsize, 102);
  sb.writeUInt16BE(cfg.inodesize, 104);
  sb.writeUInt16BE(cfg.inopblock, 106);
  sb.write(cfg.label, 108, 12, 'utf8');
  sb[120] = Math.log2(cfg.blocksize);
  sb[121] = Math.log2(cfg.sectsize);
  sb[122] = Math.log2(cfg.inodesize);
  sb[123] = Math.log2(cfg.inopblock);
  sb[124] = cfg.agblklog;
  sb[125] = 0; // rextslog
  sb[126] = 0; // inprogress
  sb[127] = 25; // imax_pct
  sb.writeBigUInt64BE(BigInt(inodeCount), 128); // icount
  sb.writeBigUInt64BE(0n, 136); // ifree
  sb.writeBigUInt64BE(BigInt(fdblocks), 144);
  sb.writeBigUInt64BE(0n, 152); // frextents
  sb.writeBigUInt64BE(0xffffffffffffffffn, 160); // uquotino
  sb.writeBigUInt64BE(0xffffffffffffffffn, 168); // gquotino
  sb.writeUInt16BE(0, 176); // qflags
  sb[178] = 0; // flags
  sb.writeUInt32BE(0, 200); // features2
  sb.writeUInt32BE(0, 204); // bad_features2
  if (cfg.crc) {
    sb.writeUInt32BE(0, 208); // features_compat
    sb.writeUInt32BE(cfg.featuresRoCompat, 212);
    sb.writeUInt32BE(cfg.featuresIncompat, 216);
    sb.writeUInt32BE(0, 220); // features_log_incompat
    sb.writeBigUInt64BE(0xffffffffffffffffn, 232); // pquotino
    cfg.metaUuid.copy(sb, 248);
    updateXfsCrc(sb, 224);
  }
  return sb;
}

function buildAgf(cfg: FxConfig, agno: number, agLength: number, freeExtents: Array<{ start: number; count: number }>): Buffer {
  const agf = Buffer.alloc(cfg.sectsize);
  agf.writeUInt32BE(0x58414746, 0); // XAGF
  agf.writeUInt32BE(1, 4);
  agf.writeUInt32BE(agno, 8);
  agf.writeUInt32BE(agLength, 12);
  agf.writeUInt32BE(1, 16); // bno_root at block 1
  agf.writeUInt32BE(2, 20); // cnt_root at block 2
  agf.writeUInt32BE(0, 24); // rmap_root
  const multiLevel = cfg.lastAgMultiLevel === true && agno === cfg.agcount - 1;
  agf.writeUInt32BE(multiLevel ? 2 : 1, 28); // bno_level
  agf.writeUInt32BE(multiLevel ? 2 : 1, 32); // cnt_level
  agf.writeUInt32BE(0, 36); // rmap_level
  agf.writeUInt32BE(0, 40); // flfirst
  agf.writeUInt32BE(0, 44); // fllast
  agf.writeUInt32BE(0, 48); // flcount
  const freeblks = freeExtents.reduce((sum, e) => sum + e.count, 0);
  const longest = freeExtents.reduce((max, e) => Math.max(max, e.count), 0);
  agf.writeUInt32BE(freeblks, 52);
  agf.writeUInt32BE(longest, 56);
  agf.writeUInt32BE(0, 60); // btreeblks
  if (cfg.crc) {
    cfg.metaUuid.copy(agf, 64);
    updateXfsCrc(agf, 216);
  }
  return agf;
}

function buildAgi(cfg: FxConfig, agno: number, agLength: number, inodeCount: number): Buffer {
  const agi = Buffer.alloc(cfg.sectsize);
  agi.writeUInt32BE(0x58414749, 0); // XAGI
  agi.writeUInt32BE(1, 4);
  agi.writeUInt32BE(agno, 8);
  agi.writeUInt32BE(agLength, 12);
  agi.writeUInt32BE(inodeCount, 16);
  agi.writeUInt32BE(3, 20); // inobt root block 3
  agi.writeUInt32BE(1, 24); // level
  agi.writeUInt32BE(0, 28); // freecount
  agi.writeUInt32BE(0xffffffff, 32); // newino
  agi.writeUInt32BE(0xffffffff, 36); // dirino
  for (let i = 0; i < 64; i++) agi.writeUInt32BE(0xffffffff, 40 + i * 4);
  if (cfg.crc) {
    cfg.metaUuid.copy(agi, 296);
    updateXfsCrc(agi, 312);
  }
  return agi;
}

function buildAgfl(cfg: FxConfig, agno: number): Buffer {
  const agfl = Buffer.alloc(cfg.sectsize);
  if (cfg.crc) {
    agfl.writeUInt32BE(0x5841464c, 0); // XAFL
    agfl.writeUInt32BE(agno, 4);
    cfg.metaUuid.copy(agfl, 8);
    updateXfsCrc(agfl, 32);
  }
  return agfl;
}

function buildAllocRoot(
  cfg: FxConfig,
  magic: number,
  records: Array<{ start: number; count: number }>,
  agno: number,
  agbno: number
): Buffer {
  const block = Buffer.alloc(cfg.blocksize);
  block.writeUInt32BE(magic, 0);
  block.writeUInt16BE(0, 4); // bb_level: leaf
  block.writeUInt16BE(records.length, 6);
  if (cfg.crc) {
    block.writeUInt32BE(0xffffffff, 8); // left sibling (short header)
    block.writeUInt32BE(0xffffffff, 12); // right sibling
    const daddr = BigInt(agno * cfg.agblocks + agbno) * BigInt(cfg.blocksize / 512);
    block.writeBigUInt64BE(daddr, 16);
    block.writeBigUInt64BE(0n, 24);
    cfg.metaUuid.copy(block, 32);
    block.writeUInt32BE(agno, 48); // owner
    records.forEach((r, i) => {
      block.writeUInt32BE(r.start, 56 + i * 8);
      block.writeUInt32BE(r.count, 56 + i * 8 + 4);
    });
    updateXfsCrc(block, 52);
  } else {
    block.writeUInt32BE(0xffffffff, 8);
    block.writeUInt32BE(0xffffffff, 12);
    records.forEach((r, i) => {
      block.writeUInt32BE(r.start, 16 + i * 8);
      block.writeUInt32BE(r.count, 16 + i * 8 + 4);
    });
  }
  return block;
}

function buildInobtRoot(cfg: FxConfig, agno: number): Buffer {
  const block = Buffer.alloc(cfg.blocksize);
  block.writeUInt32BE(cfg.crc ? IBT_CRC_MAGIC : IBT_MAGIC, 0);
  block.writeUInt16BE(0, 4);
  block.writeUInt16BE(0, 6);
  if (cfg.crc) {
    block.writeUInt32BE(0xffffffff, 8);
    block.writeUInt32BE(0xffffffff, 12);
    const daddr = BigInt(agno * cfg.agblocks + 3) * BigInt(cfg.blocksize / 512);
    block.writeBigUInt64BE(daddr, 16);
    block.writeBigUInt64BE(0n, 24);
    cfg.metaUuid.copy(block, 32);
    block.writeUInt32BE(agno, 48);
    updateXfsCrc(block, 52);
  }
  return block;
}

function buildBmbtLeafBlock(cfg: FxConfig, agno: number, agbno: number, extent: { logical: number; physical: number; count: number }): Buffer {
  const block = Buffer.alloc(cfg.blocksize);
  const headerSize = cfg.crc ? 72 : 24;
  block.writeUInt32BE(cfg.crc ? BMAP_CRC_MAGIC : BMAP_MAGIC, 0);
  block.writeUInt16BE(0, 4); // level: leaf
  block.writeUInt16BE(1, 6); // numrecs
  if (cfg.crc) {
    block.writeBigUInt64BE(0xffffffffffffffffn, 8); // left sibling
    block.writeBigUInt64BE(0xffffffffffffffffn, 16); // right sibling
    const daddr = BigInt(agno * cfg.agblocks + agbno) * BigInt(cfg.blocksize / 512);
    block.writeBigUInt64BE(daddr, 24);
    block.writeBigUInt64BE(0n, 32);
    cfg.metaUuid.copy(block, 40);
    block.writeBigUInt64BE(0n, 56); // owner
  }
  encodeExtents([extent]).copy(block, headerSize);
  if (cfg.crc) updateXfsCrc(block, 64);
  return block;
}

function freeExtentsFor(used: Set<number>, agLength: number): Array<{ start: number; count: number }> {
  const out: Array<{ start: number; count: number }> = [];
  let start = -1;
  for (let b = 0; b <= agLength; b++) {
    const isFree = b < agLength && !used.has(b);
    if (isFree && start < 0) start = b;
    if (!isFree && start >= 0) {
      out.push({ start, count: b - start });
      start = -1;
    }
  }
  return out;
}

export function buildXfsFixture(options: XfsFixtureOptions = {}): XfsFixture {
  const crc = options.crc ?? true;
  const hasFtype = crc; // v5 fixture enables FTYPE
  const agblocks = options.agblocks ?? XFS_FX_DEFAULT_AGBLOCKS;
  const agcount = options.agcount ?? XFS_FX_DEFAULT_AGCOUNT;
  const lastAgLength = options.lastAgLength ?? agblocks;
  if (lastAgLength <= 4 || lastAgLength > agblocks) throw new Error('fixture: invalid lastAgLength');
  const blocksize = XFS_FX_BLOCKSIZE;
  const sectsize = XFS_FX_SECTSIZE;
  const inodesize = XFS_FX_INODESIZE;
  const inopblock = blocksize / inodesize;
  const agblklog = ceilLog2(agblocks);
  const uuid = Buffer.from('0f1e2d3c4b5a69788796a5b4c3d2e1f0', 'hex');
  const dblocks = (agcount - 1) * agblocks + lastAgLength;
  const size = dblocks * blocksize;
  const usedByAg: Set<number>[] = Array.from({ length: agcount }, () => new Set<number>());
  for (let agno = 0; agno < agcount; agno++) {
    for (const b of [0, 1, 2, 3]) usedByAg[agno].add(b);
  }
  // Inode blocks and data blocks live in AG 0.
  for (const b of [4, 5]) usedByAg[0].add(b);
  for (const b of [10, 11, 12, 13, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32]) {
    usedByAg[0].add(b);
  }
  const lastAg = agcount - 1;
  if (options.lastAgEndUsed) usedByAg[lastAg].add(lastAgLength - 1);
  if (options.lastAgAlternatingUsed) {
    for (let b = 4; b < lastAgLength; b += 2) usedByAg[lastAg].add(b);
  }

  let featuresIncompat = 0;
  if (crc) {
    featuresIncompat |= 1; // FTYPE
    if (options.bigtime) featuresIncompat |= 1 << 3;
    if (options.nrext64) featuresIncompat |= 1 << 5;
    featuresIncompat |= options.incompatExtra ?? 0;
  }
  const cfg: FxConfig = {
    crc,
    hasFtype,
    bigtime: options.bigtime === true,
    nrext64: options.nrext64 === true,
    blocksize,
    sectsize,
    inodesize,
    inopblock,
    dirBlockSize: blocksize,
    agblocks,
    agcount,
    agblklog,
    uuid,
    metaUuid: uuid,
    label: options.label ?? 'OPBS XFS',
    featuresIncompat,
    featuresRoCompat: 0,
    freeExtents: [],
    usedByAg,
    lastAgMultiLevel: options.lastAgMultiLevel === true
  };
  const data = Buffer.alloc(size);

  const inoOf = (agbno: number, slot: number): number => agbno * inopblock + slot;
  const inodes: Record<string, number> = {
    root: inoOf(4, 0),
    docs: inoOf(4, 1),
    leafdir: inoOf(4, 2),
    nodedir: inoOf(4, 3),
    'hello.txt': inoOf(4, 4),
    'notes.txt': inoOf(4, 5),
    'big.bin': inoOf(4, 6),
    'sparse.bin': inoOf(4, 7),
    symlink: inoOf(5, 0),
    'café.txt': inoOf(5, 1),
    'btree.bin': inoOf(5, 2),
    'leafdir/a.txt': inoOf(5, 3),
    'leafdir/b.txt': inoOf(5, 4),
    'nodedir/n.txt': inoOf(5, 5)
  };
  const rootIno = inodes.root;

  const writeBlock = (agbno: number, block: Buffer): void => {
    block.copy(data, agbno * blocksize);
  };
  const writeInode = (agbno: number, slot: number, spec: InodeSpec): void => {
    const ino = inoOf(agbno, slot);
    buildInode(cfg, ino, spec).copy(data, agbno * blocksize + slot * inodesize);
  };

  // --- File contents and directory blocks ---
  XFS_HELLO.copy(data, 10 * blocksize);
  XFS_NOTES.copy(data, 11 * blocksize);
  xfsPattern(0, blocksize).copy(data, 12 * blocksize);
  xfsPattern(1, blocksize).copy(data, 13 * blocksize);
  xfsPattern(3, blocksize).copy(data, 15 * blocksize);
  data.fill(0xaa, 16 * blocksize, 17 * blocksize); // unwritten big.bin block
  xfsPattern(10, blocksize).copy(data, 17 * blocksize);
  data.fill(0x55, 18 * blocksize, 19 * blocksize); // unwritten sparse.bin block
  XFS_CAFE.copy(data, 19 * blocksize);
  xfsPattern(20, blocksize).copy(data, 20 * blocksize);
  xfsPattern(21, blocksize).copy(data, 21 * blocksize);
  buildBmbtLeafBlock(cfg, 0, 22, { logical: 0, physical: 20, count: 2 }).copy(data, 22 * blocksize);
  XFS_ALPHA.copy(data, 30 * blocksize);
  XFS_BETA.copy(data, 31 * blocksize);
  XFS_NESTED.copy(data, 32 * blocksize);

  const docsEntries: Entry[] = [
    { name: '.', ino: inodes.docs, ftype: 2 },
    { name: '..', ino: rootIno, ftype: 2 },
    { name: 'notes.txt', ino: inodes['notes.txt'], ftype: 1 }
  ];
  writeBlock(23, buildBlockDir(cfg, docsEntries).block);

  const leafDoc0: Entry[] = [
    { name: '.', ino: inodes.leafdir, ftype: 2 },
    { name: '..', ino: rootIno, ftype: 2 },
    { name: 'a.txt', ino: inodes['leafdir/a.txt'], ftype: 1 }
  ];
  const leafDoc1: Entry[] = [{ name: 'b.txt', ino: inodes['leafdir/b.txt'], ftype: 1 }];
  const leaf0 = buildDataBlock(cfg, leafDoc0);
  const leaf1 = buildDataBlock(cfg, leafDoc1);
  leaf0.block.copy(data, 24 * blocksize);
  leaf1.block.copy(data, 25 * blocksize);
  const leafAddresses = [
    leaf0.offsets[0] >> 3,
    leaf0.offsets[1] >> 3,
    leaf0.offsets[2] >> 3,
    (blocksize + leaf1.offsets[0]) >> 3
  ];
  buildLeafBlock(cfg, 'leaf1', leafAddresses, 2).copy(data, 26 * blocksize);

  const nodeDoc: Entry[] = [
    { name: '.', ino: inodes.nodedir, ftype: 2 },
    { name: '..', ino: rootIno, ftype: 2 },
    { name: 'n.txt', ino: inodes['nodedir/n.txt'], ftype: 1 }
  ];
  const nodeData = buildDataBlock(cfg, nodeDoc);
  nodeData.block.copy(data, 27 * blocksize);
  // Node entry pointers are absolute file block numbers: the leaf block sits
  // one block after the start of the leaf space.
  buildNodeBlock(cfg, [LEAF_OFFSET / blocksize + 1]).copy(data, 28 * blocksize);
  buildLeafBlock(
    cfg,
    'leafn',
    [nodeData.offsets[0] >> 3, nodeData.offsets[1] >> 3, nodeData.offsets[2] >> 3],
    1
  ).copy(data, 29 * blocksize);

  // --- Inodes ---
  const rootEntries: Entry[] = [
    { name: 'hello.txt', ino: inodes['hello.txt'], ftype: 1 },
    { name: 'docs', ino: inodes.docs, ftype: 2 },
    { name: 'big.bin', ino: inodes['big.bin'], ftype: 1 },
    { name: 'sparse.bin', ino: inodes['sparse.bin'], ftype: 1 },
    { name: 'symlink', ino: inodes.symlink, ftype: 7 },
    { name: 'café.txt', ino: inodes['café.txt'], ftype: 1 },
    { name: 'leafdir', ino: inodes.leafdir, ftype: 2 },
    { name: 'nodedir', ino: inodes.nodedir, ftype: 2 },
    { name: 'btree.bin', ino: inodes['btree.bin'], ftype: 1 }
  ];
  const rootLiteral = buildShortformDir(cfg, rootIno, rootIno, rootEntries);
  const leafBlock = LEAF_OFFSET / blocksize;
  const nodeBlock = LEAF_OFFSET / blocksize;
  const bigExtents = [
    { logical: 0, physical: 12, count: 2 },
    { logical: 3, physical: 15, count: 1 },
    { logical: 4, physical: 16, count: 1, unwritten: true }
  ];
  const sparseExtents = [
    { logical: 0, physical: 17, count: 1 },
    { logical: 2, physical: 18, count: 1, unwritten: true }
  ];
  const bmbtForkSize = inodesize - (crc ? 176 : 100);
  const bmbtRootMaxrecs = Math.floor((bmbtForkSize - 4) / 16);
  const btreeFork = Buffer.alloc(bmbtForkSize);
  btreeFork.writeUInt16BE(1, 0); // root level
  btreeFork.writeUInt16BE(1, 2); // root numrecs
  btreeFork.writeBigUInt64BE(0n, 4); // key: startoff 0
  btreeFork.writeBigUInt64BE(22n, 4 + bmbtRootMaxrecs * 8); // pointer: bmbt leaf fsb

  // Block 4: root, docs, leafdir, nodedir, hello, notes, big, sparse.
  writeInode(4, 0, { mode: 0x41ed, format: 1, size: rootLiteral.length, dataFork: rootLiteral });
  writeInode(4, 1, {
    mode: 0x41ed, format: 2, size: blocksize, nextents: 1,
    dataFork: encodeExtents([{ logical: 0, physical: 23, count: 1 }])
  });
  writeInode(4, 2, {
    mode: 0x41ed, format: 2, size: LEAF_OFFSET + blocksize, nextents: 2,
    dataFork: encodeExtents([
      { logical: 0, physical: 24, count: 2 },
      { logical: leafBlock, physical: 26, count: 1 }
    ])
  });
  writeInode(4, 3, {
    mode: 0x41ed, format: 2, size: LEAF_OFFSET + 2 * blocksize, nextents: 2,
    dataFork: encodeExtents([
      { logical: 0, physical: 27, count: 1 },
      { logical: nodeBlock, physical: 28, count: 2 }
    ])
  });
  writeInode(4, 4, {
    mode: 0x81a4, format: 2, size: XFS_HELLO.length, nextents: 1,
    dataFork: encodeExtents([{ logical: 0, physical: 10, count: 1 }]),
    ...(options.withAttrFork ? { forkoff: 2 } : {})
  });
  writeInode(4, 5, {
    mode: 0x81a4, format: 2, size: XFS_NOTES.length, nextents: 1,
    dataFork: encodeExtents([{ logical: 0, physical: 11, count: 1 }])
  });
  writeInode(4, 6, {
    mode: 0x81a4, format: 2, size: XFS_BIG_SIZE, nextents: bigExtents.length,
    dataFork: encodeExtents(bigExtents)
  });
  writeInode(4, 7, {
    mode: 0x81a4, format: 2, size: XFS_SPARSE_SIZE, nextents: sparseExtents.length,
    dataFork: encodeExtents(sparseExtents)
  });
  // Block 5: symlink, café.txt, btree.bin, leafdir files, nodedir file.
  writeInode(5, 0, { mode: 0xa1ff, format: 1, size: Buffer.byteLength('hello.txt'), dataFork: Buffer.from('hello.txt', 'utf8') });
  writeInode(5, 1, {
    mode: 0x81a4, format: 2, size: XFS_CAFE.length, nextents: 1,
    dataFork: encodeExtents([{ logical: 0, physical: 19, count: 1 }])
  });
  writeInode(5, 2, {
    mode: 0x81a4, format: 3, size: XFS_BTREE_SIZE, nextents: 1, dataFork: btreeFork
  });
  writeInode(5, 3, {
    mode: 0x81a4, format: 2, size: XFS_ALPHA.length, nextents: 1,
    dataFork: encodeExtents([{ logical: 0, physical: 30, count: 1 }])
  });
  writeInode(5, 4, {
    mode: 0x81a4, format: 2, size: XFS_BETA.length, nextents: 1,
    dataFork: encodeExtents([{ logical: 0, physical: 31, count: 1 }])
  });
  writeInode(5, 5, {
    mode: 0x81a4, format: 2, size: XFS_NESTED.length, nextents: 1,
    dataFork: encodeExtents([{ logical: 0, physical: 32, count: 1 }])
  });

  // --- Free space btrees, AG headers, superblocks ---
  const freeExtents: Array<{ agno: number; start: number; count: number }> = [];
  let totalFree = 0;
  for (let agno = 0; agno < agcount; agno++) {
    const agLength = agno === agcount - 1 ? lastAgLength : agblocks;
    const agFree = freeExtentsFor(usedByAg[agno], agLength);
    for (const e of agFree) freeExtents.push({ agno, ...e });
    totalFree += agFree.reduce((sum, e) => sum + e.count, 0);
    const agBase = agno * agblocks * blocksize;
    const bnoRecords = [...agFree].sort((a, b) => a.start - b.start);
    const cntRecords = [...agFree].sort((a, b) => a.count - b.count || a.start - b.start);
    buildAllocRoot(cfg, crc ? ABTB_CRC_MAGIC : ABTB_MAGIC, bnoRecords, agno, 1).copy(data, agBase + 1 * blocksize);
    buildAllocRoot(cfg, crc ? ABTC_CRC_MAGIC : ABTC_MAGIC, cntRecords, agno, 2).copy(data, agBase + 2 * blocksize);
    buildInobtRoot(cfg, agno).copy(data, agBase + 3 * blocksize);
    buildAgf(cfg, agno, agLength, agFree).copy(data, agBase + sectsize);
    buildAgi(cfg, agno, agLength, agno === 0 ? 14 : 0).copy(data, agBase + 2 * sectsize);
    buildAgfl(cfg, agno).copy(data, agBase + 3 * sectsize);
  }
  const usedInodes = 14;
  const sb = buildSuperblock(cfg, dblocks, totalFree, rootIno, usedInodes);
  for (let agno = 0; agno < agcount; agno++) {
    sb.copy(data, agno * agblocks * blocksize);
  }

  cfg.freeExtents = freeExtents;
  const usedFsBlocks: number[] = [];
  for (let agno = 0; agno < agcount; agno++) {
    const agLength = agno === agcount - 1 ? lastAgLength : agblocks;
    for (let b = 0; b < agLength; b++) {
      if (usedByAg[agno].has(b)) usedFsBlocks.push(agno * agblocks + b);
    }
  }
  return {
    data,
    crc,
    blocksize,
    sectsize,
    inodesize,
    inopblock,
    agblocks,
    agcount,
    agblklog,
    uuid,
    rootIno,
    inodes,
    freeExtents,
    usedFsBlocks,
    geometry: { dblocks, fdblocks: totalFree }
  };
}
