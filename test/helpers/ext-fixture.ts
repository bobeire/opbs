import { PartitionReader } from '../../src/main/imaging/image-browse';

/**
 * Synthetic ext4 (extents + 64-bit descriptors + extra inode timestamps) and
 * ext2 (classic direct/indirect block maps) volumes for reader tests. The
 * layouts are minimal but real enough for mke2fs-compatible offsets.
 */

export const EXF4_BLOCK = 4096;
export const EXF4_BLOCKS = 256;
export const EXF2_BLOCK = 1024;
export const EXF2_BLOCKS = 512;

export const EXF4_MTIME = 1700000000;
export const EXF4_MTIME_NS = 123456789;
export const EXF2_MTIME = 1600000000;

function writeExtentHeader(buf: Buffer, entries: number, max: number, depth: number): void {
  buf.writeUInt16LE(0xf30a, 0);
  buf.writeUInt16LE(entries, 2);
  buf.writeUInt16LE(max, 4);
  buf.writeUInt16LE(depth, 6);
  buf.writeUInt32LE(0, 8);
}

function extentEntry(logical: number, length: number, physical: number, unwritten = false): Buffer {
  const b = Buffer.alloc(12);
  b.writeUInt32LE(logical, 0);
  b.writeUInt16LE(unwritten ? 32768 + length : length, 4);
  b.writeUInt16LE(Math.floor(physical / 4294967296), 6);
  b.writeUInt32LE(physical % 4294967296, 8);
  return b;
}

/** Build an inode extent root (header + entries) fitting in the 60-byte i_block area. */
function extentRoot(entries: Array<{ logical: number; length: number; physical: number; unwritten?: boolean }>): Buffer {
  const root = Buffer.alloc(60);
  writeExtentHeader(root, entries.length, 4, 0);
  entries.forEach((e, i) => extentEntry(e.logical, e.length, e.physical, e.unwritten).copy(root, 12 + i * 12));
  return root;
}

function dirBlock(
  blockSize: number,
  entries: Array<{ inode: number; name: string; type: number }>
): Buffer {
  const block = Buffer.alloc(blockSize);
  let offset = 0;
  entries.forEach((entry, index) => {
    const name = Buffer.from(entry.name, 'utf8');
    const base = 8 + name.length;
    const recLen = index === entries.length - 1 ? blockSize - offset : Math.ceil(base / 4) * 4;
    if (recLen < base || offset + recLen > blockSize) throw new Error('fixture directory block overflow');
    block.writeUInt32LE(entry.inode, offset);
    block.writeUInt16LE(recLen, offset + 4);
    block.writeUInt8(name.length, offset + 6);
    block.writeUInt8(entry.type, offset + 7);
    name.copy(block, offset + 8);
    offset += recLen;
  });
  return block;
}

function writeSuperblockCommon(
  sb: Buffer,
  opts: {
    inodesCount: number;
    blocksCountLo: number;
    blocksCountHi: number;
    blockSize: number;
    blocksPerGroup: number;
    inodesPerGroup: number;
    firstDataBlock: number;
    inodeSize: number;
    incompat: number;
    roCompat: number;
    descSize: number;
    label: string;
  }
): void {
  sb.writeUInt32LE(opts.inodesCount, 0x00);
  sb.writeUInt32LE(opts.blocksCountLo >>> 0, 0x04);
  sb.writeUInt32LE(Math.max(0, opts.blocksCountLo - 32), 0x0c); // s_free_blocks_count_lo
  sb.writeUInt32LE(Math.max(0, opts.inodesCount - 11), 0x10); // s_free_inodes_count_lo
  sb.writeUInt32LE(opts.firstDataBlock, 0x14);
  sb.writeUInt32LE(Math.log2(opts.blockSize / 1024), 0x18); // s_log_block_size
  sb.writeUInt32LE(Math.log2(opts.blockSize / 1024), 0x1c); // s_log_cluster_size
  sb.writeUInt32LE(opts.blocksPerGroup, 0x20);
  sb.writeUInt32LE(opts.blocksPerGroup, 0x24);
  sb.writeUInt32LE(opts.inodesPerGroup, 0x28);
  sb.writeUInt16LE(0xef53, 0x38); // s_magic
  sb.writeUInt16LE(1, 0x3a); // s_state: clean
  sb.writeUInt16LE(1, 0x3c); // s_errors: continue
  sb.writeUInt32LE(1, 0x4c); // s_rev_level: dynamic
  sb.writeUInt16LE(11, 0x54); // s_first_ino
  sb.writeUInt16LE(opts.inodeSize, 0x58);
  sb.writeUInt32LE(0, 0x5c); // s_feature_compat
  sb.writeUInt32LE(opts.incompat, 0x60);
  sb.writeUInt32LE(opts.roCompat, 0x64);
  // s_uuid (16 bytes) - fixed test UUID
  Buffer.from('0f1e2d3c4b5a69788796a5b4c3d2e1f0', 'hex').copy(sb, 0x68);
  Buffer.from(opts.label, 'ascii').copy(sb, 0x78);
  sb.writeUInt16LE(opts.descSize, 0xfe); // s_desc_size
  sb.writeUInt32LE(0, 0x104); // s_first_meta_bg
  sb.writeUInt32LE(opts.blocksCountHi, 0x150); // s_blocks_count_hi
}

function inodeOffset(tableBlock: number, blockSize: number, inodeSize: number, ino: number): number {
  return tableBlock * blockSize + (ino - 1) * inodeSize;
}

interface Ext4InodeSpec {
  mode: number;
  size: number;
  flags: number;
  links: number;
  mtime?: number;
  extra?: number;
  blockArea?: Buffer;
  uid?: number;
}

function writeInodeExt4(buf: Buffer, ino: number, spec: Ext4InodeSpec): void {
  const off = inodeOffset(4, EXF4_BLOCK, 256, ino);
  buf.writeUInt16LE(spec.mode, off + 0x00);
  buf.writeUInt16LE(spec.uid ?? 0, off + 0x02);
  buf.writeUInt32LE(spec.size >>> 0, off + 0x04);
  buf.writeUInt32LE(Math.floor(spec.size / 4294967296), off + 0x6c); // i_size_high
  buf.writeUInt32LE((spec.mtime ?? EXF4_MTIME) >>> 0, off + 0x10);
  buf.writeUInt16LE(spec.links, off + 0x1a);
  buf.writeUInt32LE(spec.flags >>> 0, off + 0x20);
  (spec.blockArea ?? Buffer.alloc(0)).copy(buf, off + 0x28, 0, 60);
  buf.writeUInt16LE(32, off + 0x80); // i_extra_isize (256-byte inode)
  buf.writeUInt32LE(spec.extra ?? 0, off + 0x88); // i_mtime_extra
}

function writeInodeExt2(
  buf: Buffer,
  ino: number,
  spec: { mode: number; size: number; links: number; mtime?: number; pointers?: Buffer }
): void {
  const off = inodeOffset(5, EXF2_BLOCK, 128, ino);
  buf.writeUInt16LE(spec.mode, off + 0x00);
  buf.writeUInt32LE(spec.size >>> 0, off + 0x04);
  buf.writeUInt32LE((spec.mtime ?? EXF2_MTIME) >>> 0, off + 0x10);
  buf.writeUInt16LE(spec.links, off + 0x1a);
  (spec.pointers ?? Buffer.alloc(0)).copy(buf, off + 0x28, 0, 60);
}

function writePointerBlock(buf: Buffer, block: number, blockSize: number, pointers: number[]): void {
  const base = block * blockSize;
  pointers.forEach((ptr, i) => buf.writeUInt32LE(ptr >>> 0, base + i * 4));
}

/** Deterministic content pattern for multi-block files. */
export function extPattern(blockIndex: number, length: number): Buffer {
  const b = Buffer.alloc(length);
  for (let i = 0; i < length; i++) b[i] = (blockIndex * 37 + i * 13 + 7) & 0xff;
  return b;
}

export const EXF4_HELLO = Buffer.from('Hello from ext4!\n', 'utf8');
export const EXF4_NOTES = Buffer.from('Nested note inside docs.\n', 'utf8');
export const EXF4_CAFE = Buffer.from('café\n', 'utf8');
export const EXF4_MULTI_SIZE = 2 * EXF4_BLOCK + 123;
export const EXF4_SPARSE_SIZE = 5 * EXF4_BLOCK - 200;

export function buildExt4VolumeData(): Buffer {
  const B = EXF4_BLOCK;
  const buf = Buffer.alloc(EXF4_BLOCKS * B);
  const sb = Buffer.alloc(1024);
  writeSuperblockCommon(sb, {
    inodesCount: 64,
    blocksCountLo: EXF4_BLOCKS,
    blocksCountHi: 0,
    blockSize: B,
    blocksPerGroup: EXF4_BLOCKS,
    inodesPerGroup: 64,
    firstDataBlock: 0,
    inodeSize: 256,
    incompat: 0x0002 | 0x0040 | 0x0080, // FILETYPE | EXTENTS | 64BIT
    roCompat: 0x0040, // EXTRA_ISIZE
    descSize: 64,
    label: 'OPBS EXT4'
  });
  sb.copy(buf, 1024);

  // Group descriptor table at block 1 (64-byte descriptor).
  const gd = 1 * B;
  buf.writeUInt32LE(2, gd + 0x00); // block bitmap
  buf.writeUInt32LE(3, gd + 0x04); // inode bitmap
  buf.writeUInt32LE(4, gd + 0x08); // inode table
  buf.writeUInt16LE(100, gd + 0x0c); // free blocks count lo
  buf.writeUInt16LE(50, gd + 0x0e); // free inodes count lo
  buf.writeUInt32LE(0, gd + 0x20); // block bitmap hi
  buf.writeUInt32LE(0, gd + 0x24); // inode bitmap hi
  buf.writeUInt32LE(0, gd + 0x28); // inode table hi

  // Block bitmap (block 2): blocks 0..18 allocated.
  for (let blk = 0; blk <= 18; blk++) buf[2 * B + (blk >> 3)] |= 1 << (blk & 7);
  // Inode bitmap (block 3): inodes 1..11 allocated.
  for (let ino = 1; ino <= 11; ino++) buf[3 * B + ((ino - 1) >> 3)] |= 1 << ((ino - 1) & 7);

  // --- data blocks ---
  // 8: root directory, 10: docs directory
  dirBlock(B, [
    { inode: 2, name: '.', type: 2 },
    { inode: 2, name: '..', type: 2 },
    { inode: 3, name: 'hello.txt', type: 1 },
    { inode: 4, name: 'docs', type: 2 },
    { inode: 6, name: 'multi.bin', type: 1 },
    { inode: 7, name: 'sparse.bin', type: 1 },
    { inode: 8, name: 'link', type: 7 },
    { inode: 9, name: 'café.txt', type: 1 },
    { inode: 10, name: 'encrypted.bin', type: 1 },
    { inode: 11, name: 'inline.txt', type: 1 }
  ]).copy(buf, 8 * B);
  EXF4_HELLO.copy(buf, 9 * B);
  dirBlock(B, [
    { inode: 4, name: '.', type: 2 },
    { inode: 2, name: '..', type: 2 },
    { inode: 5, name: 'notes.txt', type: 1 }
  ]).copy(buf, 10 * B);
  EXF4_NOTES.copy(buf, 11 * B);
  // 12..14: multi.bin (3 contiguous blocks)
  for (let i = 0; i < 3; i++) extPattern(i, B).copy(buf, (12 + i) * B);
  // 15: sparse logical block 0, 16: sparse logical block 2
  extPattern(100, B).copy(buf, 15 * B);
  extPattern(102, B).copy(buf, 16 * B);
  EXF4_CAFE.copy(buf, 17 * B);
  Buffer.from('ciphertext-bytes').copy(buf, 18 * B);

  // --- inodes ---
  const dirFlags = 0x00080000; // EXTENTS_FL
  const rootExt = extentRoot([{ logical: 0, length: 1, physical: 8 }]);
  writeInodeExt4(buf, 2, { mode: 0x41ed, size: B, flags: dirFlags, links: 3, blockArea: rootExt });
  writeInodeExt4(buf, 3, {
    mode: 0x81a4,
    size: EXF4_HELLO.length,
    flags: dirFlags,
    links: 1,
    extra: (EXF4_MTIME_NS << 2) >>> 0,
    blockArea: extentRoot([{ logical: 0, length: 1, physical: 9 }])
  });
  writeInodeExt4(buf, 4, {
    mode: 0x41ed,
    size: B,
    flags: dirFlags,
    links: 2,
    blockArea: extentRoot([{ logical: 0, length: 1, physical: 10 }])
  });
  writeInodeExt4(buf, 5, {
    mode: 0x81a4,
    size: EXF4_NOTES.length,
    flags: dirFlags,
    links: 1,
    blockArea: extentRoot([{ logical: 0, length: 1, physical: 11 }])
  });
  writeInodeExt4(buf, 6, {
    mode: 0x81a4,
    size: EXF4_MULTI_SIZE,
    flags: dirFlags,
    links: 1,
    blockArea: extentRoot([{ logical: 0, length: 3, physical: 12 }])
  });
  writeInodeExt4(buf, 7, {
    mode: 0x81a4,
    size: EXF4_SPARSE_SIZE,
    flags: dirFlags,
    links: 1,
    blockArea: extentRoot([
      { logical: 0, length: 1, physical: 15 },
      { logical: 2, length: 1, physical: 16 },
      { logical: 3, length: 2, physical: 0, unwritten: true }
    ])
  });
  // Fast symlink: target stored inline in i_block (no block allocated).
  const link = Buffer.alloc(60);
  Buffer.from('hello.txt', 'utf8').copy(link, 0);
  writeInodeExt4(buf, 8, { mode: 0xa1ff, size: 9, flags: 0, links: 1, blockArea: link });
  writeInodeExt4(buf, 9, {
    mode: 0x81a4,
    size: EXF4_CAFE.length,
    flags: dirFlags,
    links: 1,
    blockArea: extentRoot([{ logical: 0, length: 1, physical: 17 }])
  });
  writeInodeExt4(buf, 10, {
    mode: 0x81a4,
    size: 16,
    flags: dirFlags | 0x00000800, // EXT4_ENCRYPT_FL
    links: 1,
    blockArea: extentRoot([{ logical: 0, length: 1, physical: 18 }])
  });
  // Inline-data regular file (unsupported by the reader, detected via the inode flag).
  const inlineArea = Buffer.alloc(60);
  Buffer.from('hello', 'utf8').copy(inlineArea, 0);
  writeInodeExt4(buf, 11, {
    mode: 0x81a4,
    size: 5,
    flags: 0x10000000, // EXT4_INLINE_DATA_FL
    links: 1,
    blockArea: inlineArea
  });
  return buf;
}

export const EXF2_A = Buffer.from('ext2 direct file\n', 'utf8');
export const EXF2_INNER = Buffer.from('indirect-nested\n', 'utf8');
export const EXF2_BIG_BLOCKS = 16;
export const EXF2_BIG_SIZE = EXF2_BIG_BLOCKS * EXF2_BLOCK;

export function buildExt2VolumeData(): Buffer {
  const B = EXF2_BLOCK;
  const buf = Buffer.alloc(EXF2_BLOCKS * B);
  const sb = Buffer.alloc(1024);
  writeSuperblockCommon(sb, {
    inodesCount: 64,
    blocksCountLo: EXF2_BLOCKS,
    blocksCountHi: 0,
    blockSize: B,
    blocksPerGroup: EXF2_BLOCKS,
    inodesPerGroup: 64,
    firstDataBlock: 1,
    inodeSize: 128,
    incompat: 0x0002, // FILETYPE (no journal, no ext4 features -> ext2)
    roCompat: 0,
    descSize: 0,
    label: 'OPBS EXT2'
  });
  sb.copy(buf, 1024); // block 1 (superblock at byte 1024)

  // Group descriptor at block 2 (32 bytes).
  const gd = 2 * B;
  buf.writeUInt32LE(3, gd + 0x00); // block bitmap
  buf.writeUInt32LE(4, gd + 0x04); // inode bitmap
  buf.writeUInt32LE(5, gd + 0x08); // inode table

  // Block bitmap at block 3: blocks 0..33 allocated.
  for (let blk = 0; blk <= 33; blk++) buf[3 * B + (blk >> 3)] |= 1 << (blk & 7);
  // Inode bitmap at block 4: inodes 1..6 allocated.
  for (let ino = 1; ino <= 6; ino++) buf[4 * B + ((ino - 1) >> 3)] |= 1 << ((ino - 1) & 7);

  dirBlock(B, [
    { inode: 2, name: '.', type: 2 },
    { inode: 2, name: '..', type: 2 },
    { inode: 3, name: 'a.txt', type: 1 },
    { inode: 6, name: 'big.bin', type: 1 },
    { inode: 4, name: 'docs', type: 2 }
  ]).copy(buf, 13 * B);
  EXF2_A.copy(buf, 14 * B);
  dirBlock(B, [
    { inode: 4, name: '.', type: 2 },
    { inode: 2, name: '..', type: 2 },
    { inode: 5, name: 'inner.txt', type: 1 }
  ]).copy(buf, 15 * B);
  EXF2_INNER.copy(buf, 16 * B);
  for (let i = 0; i < 12; i++) extPattern(i, B).copy(buf, (17 + i) * B);
  // Block 29: single indirect block pointing to blocks 30..33.
  writePointerBlock(buf, 29, B, [30, 31, 32, 33]);
  for (let i = 12; i < EXF2_BIG_BLOCKS; i++) extPattern(i, B).copy(buf, (30 + (i - 12)) * B);

  const rootPointers = Buffer.alloc(60);
  rootPointers.writeUInt32LE(13, 0);
  writeInodeExt2(buf, 2, { mode: 0x41ed, size: B, links: 2, pointers: rootPointers });
  const aPointers = Buffer.alloc(60);
  aPointers.writeUInt32LE(14, 0);
  writeInodeExt2(buf, 3, { mode: 0x81a4, size: EXF2_A.length, links: 1, pointers: aPointers });
  const docsPointers = Buffer.alloc(60);
  docsPointers.writeUInt32LE(15, 0);
  writeInodeExt2(buf, 4, { mode: 0x41ed, size: B, links: 2, pointers: docsPointers });
  const innerPointers = Buffer.alloc(60);
  innerPointers.writeUInt32LE(16, 0);
  writeInodeExt2(buf, 5, { mode: 0x81a4, size: EXF2_INNER.length, links: 1, pointers: innerPointers });
  const bigPointers = Buffer.alloc(60);
  for (let i = 0; i < 12; i++) bigPointers.writeUInt32LE(17 + i, i * 4);
  bigPointers.writeUInt32LE(29, 12 * 4); // single indirect
  writeInodeExt2(buf, 6, { mode: 0x81a4, size: EXF2_BIG_SIZE, links: 1, pointers: bigPointers });
  return buf;
}

/** Wrap a raw volume buffer as a PartitionReader (tests only). */
export function extReader(data: Buffer): PartitionReader {
  return {
    size: data.length,
    read: (offset: number, length: number) => data.subarray(offset, offset + length)
  } as PartitionReader;
}
