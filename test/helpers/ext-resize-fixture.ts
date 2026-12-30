import type { PartitionReader } from '../../src/main/imaging/image-browse';
import { ext4Crc32c } from '../../src/main/imaging/fs/ext-resize';

/**
 * Synthetic ext4 volume tailored for grow/shrink tests. Uses 1 KiB blocks,
 * 128 blocks per group and 256-byte inodes so tests can cross group and
 * descriptor-table boundaries without multi-megabyte fixtures.
 *
 * Group layout (inside a group holding a superblock):
 *   local 0                     primary/backup superblock
 *   local 1 .. gdtBlocks        group descriptor table (primary/backup)
 *   local 1+gdtBlocks .. +res  reserved GDT blocks (resize_inode)
 *   next                        block bitmap
 *   next                        inode bitmap
 *   next                        inode table (itbPerGroup blocks)
 *   remaining                   data blocks
 */

export const ERF_BLOCK_SIZE = 1024;
export const ERF_BPG = 128;
export const ERF_INODE_SIZE = 256;
export const ERF_INODES_PER_GROUP = 32;
export const ERF_DESC_SIZE = 64;
export const ERF_UUID = Buffer.from('102132435465768798a9bacbdcedfe0f', 'hex');
export const ERF_HELLO = Buffer.from('hello ext4\n', 'utf8');
export const ERF_ROOT_INO = 2;
export const ERF_HELLO_INO = 3;
export const ERF_RESIZE_INO = 7;

export interface ExtResizeFixtureOptions {
  /** Number of block groups (default 2). */
  groupCount?: number;
  /** Valid blocks in the last group (default blocksPerGroup). */
  lastGroupBlocks?: number;
  /** Turn metadata_csum on (default true). */
  metadataCsum?: boolean;
  /** Reserved GDT blocks and resize inode (default 2). */
  reservedGdtBlocks?: number;
  /** Include a file + directory in group 0 (default true). */
  withFiles?: boolean;
  /** Put hello.txt's data block at the end of the last group (shrink refusals). */
  dataInLastGroup?: boolean;
  /** Add an extra data block in the last group without an inode reference. */
  strayAllocatedTailBlock?: boolean;
  /** Allocate an inode in the last group (shrink refusal test). */
  allocatedInodeInLastGroup?: boolean;
  /** Mark trailing groups' bitmaps as uninitialised (grow refusal test). */
  uninitLastBlockBitmap?: boolean;
  /** Corrupt the superblock checksum after building (refusal test). */
  corruptSuperblockChecksum?: boolean;
}

export interface ExtResizeFixture {
  data: Buffer;
  blockSize: number;
  blocksPerGroup: number;
  inodeSize: number;
  firstDataBlock: number;
  blocksCount: number;
  groupCount: number;
  gdtBlocks: number;
  reservedGdtBlocks: number;
  inodesPerGroup: number;
  itbPerGroup: number;
  metadataCsum: boolean;
  uuid: Buffer;
  csumSeed: number;
  groups: Array<{
    index: number;
    start: number;
    blocks: number;
    hasSuper: boolean;
    blockBitmap: number;
    inodeBitmap: number;
    inodeTable: number;
    freeBlocks: number;
    freeInodes: number;
    flags: number;
  }>;
  rootDataBlock: number;
  helloDataBlock: number;
  resizeInodeBlocks: number;
  freeBlocks: number;
  freeInodes: number;
}

function le32(value: number): Buffer {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(value >>> 0, 0);
  return b;
}

function isPowerOf(value: number, base: number): boolean {
  let x = value;
  while (x > 1 && x % base === 0) x /= base;
  return x === 1;
}

function hasSuperSparse(group: number): boolean {
  if (group === 0 || group === 1) return true;
  if ((group & 1) === 0) return false;
  return isPowerOf(group, 3) || isPowerOf(group, 5) || isPowerOf(group, 7);
}

function groupHasSuper(group: number, sparseSuper: boolean): boolean {
  if (group === 0) return true;
  if (!sparseSuper) return true;
  return hasSuperSparse(group);
}

function writeU64Pair(buf: Buffer, loOffset: number, hiOffset: number, value: number): void {
  buf.writeUInt32LE(value % 4294967296, loOffset);
  buf.writeUInt32LE(Math.floor(value / 4294967296), hiOffset);
}

function writeU48Pair16(buf: Buffer, loOffset: number, hiOffset: number, value: number): void {
  buf.writeUInt16LE(value % 65536, loOffset);
  buf.writeUInt16LE(Math.floor(value / 4294967296), hiOffset);
}

function writeInodeChecksum(
  raw: Buffer,
  inodeNumber: number,
  seed: number,
  hasHi: boolean
): void {
  const copy = Buffer.from(raw);
  copy.writeUInt16LE(0, 0x7c);
  if (hasHi) copy.writeUInt16LE(0, 0x82);
  let csum = ext4Crc32c(seed, le32(inodeNumber));
  csum = ext4Crc32c(csum, copy.subarray(0x64, 0x68));
  csum = ext4Crc32c(csum, copy);
  raw.writeUInt16LE(csum & 0xffff, 0x7c);
  if (hasHi) raw.writeUInt16LE(csum >>> 16, 0x82);
}

function writeDescriptorChecksum(
  raw: Buffer,
  group: number,
  csumSeed: number,
  metadataCsum: boolean
): void {
  if (!metadataCsum) return;
  let csum = ext4Crc32c(csumSeed, le32(group));
  csum = ext4Crc32c(csum, raw.subarray(0, 0x1e));
  csum = ext4Crc32c(csum, Buffer.alloc(2));
  csum = ext4Crc32c(csum, raw.subarray(0x20, ERF_DESC_SIZE));
  raw.writeUInt16LE(csum & 0xffff, 0x1e);
}

function writeSuperChecksum(sb: Buffer): void {
  sb.writeUInt32LE(ext4Crc32c(0xffffffff, sb.subarray(0, 0x3fc)), 0x3fc);
}

function extentRoot(physical: number, length: number): Buffer {
  const root = Buffer.alloc(60);
  root.writeUInt16LE(0xf30a, 0);
  root.writeUInt16LE(1, 2);
  root.writeUInt16LE(4, 4);
  root.writeUInt16LE(0, 6);
  root.writeUInt32LE(0, 8);
  root.writeUInt32LE(0, 12);
  root.writeUInt16LE(length, 16);
  root.writeUInt16LE(Math.floor(physical / 4294967296), 18);
  root.writeUInt32LE(physical % 4294967296, 20);
  return root;
}

function dirBlock(entries: Array<{ inode: number; name: string; type: number }>): Buffer {
  const block = Buffer.alloc(ERF_BLOCK_SIZE);
  let offset = 0;
  entries.forEach((entry, index) => {
    const name = Buffer.from(entry.name, 'utf8');
    const base = 8 + name.length;
    const recLen = index === entries.length - 1 ? block.length - offset : Math.ceil(base / 4) * 4;
    block.writeUInt32LE(entry.inode, offset);
    block.writeUInt16LE(recLen, offset + 4);
    block.writeUInt8(name.length, offset + 6);
    block.writeUInt8(entry.type, offset + 7);
    Buffer.from(entry.name, 'utf8').copy(block, offset + 8);
    offset += recLen;
  });
  return block;
}

function writeExtentInode(
  inodeTable: Buffer,
  inodeIndex: number,
  inodeSize: number,
  opts: {
    mode: number;
    size: number;
    links: number;
    physical: number;
    inodeNumber: number;
    csumSeed: number;
    metadataCsum: boolean;
  }
): void {
  const raw = Buffer.alloc(inodeSize);
  const off = inodeIndex * inodeSize;
  raw.writeUInt16LE(opts.mode, 0x00);
  raw.writeUInt32LE(opts.size, 0x04);
  raw.writeUInt16LE(opts.links, 0x1a);
  raw.writeUInt32LE(0x00080000, 0x20); // EXT4_EXTENTS_FL
  extentRoot(opts.physical, 1).copy(raw, 0x28);
  raw.writeUInt16LE(32, 0x80); // i_extra_isize
  if (opts.metadataCsum) {
    const hasHi = inodeSize > 128 && raw.readUInt16LE(0x80) >= 4;
    raw.writeUInt32LE(1, 0x64); // i_generation
    writeInodeChecksum(raw, opts.inodeNumber, opts.csumSeed, hasHi);
  }
  raw.copy(inodeTable, off, 0, inodeSize);
}

function writeResizeInode(
  inodeTable: Buffer,
  inodeSize: number,
  dindBlock: number,
  blocks: number,
  inodeNumber: number,
  csumSeed: number,
  metadataCsum: boolean
): void {
  const raw = Buffer.alloc(inodeSize);
  raw.writeUInt16LE(0x8180, 0x00); // regular file, 0600
  raw.writeUInt32LE(0x8000000, 0x04); // large i_size like e2fsprogs
  raw.writeUInt16LE(1, 0x1a);
  raw.writeUInt32LE(blocks * (ERF_BLOCK_SIZE / 512), 0x1c);
  raw.writeUInt32LE(dindBlock, 0x28 + 13 * 4);
  raw.writeUInt16LE(32, 0x80);
  if (metadataCsum) {
    raw.writeUInt32LE(1, 0x64);
    const hasHi = inodeSize > 128 && raw.readUInt16LE(0x80) >= 4;
    writeInodeChecksum(raw, inodeNumber, csumSeed, hasHi);
  }
  raw.copy(inodeTable, (inodeNumber - 1) * inodeSize, 0, inodeSize);
}

export function buildExtResizeFixture(options: ExtResizeFixtureOptions = {}): ExtResizeFixture {
  const blockSize = ERF_BLOCK_SIZE;
  const bpg = ERF_BPG;
  const inodeSize = ERF_INODE_SIZE;
  const ipg = ERF_INODES_PER_GROUP;
  const descSize = ERF_DESC_SIZE;
  const firstDataBlock = 1;
  const groupCount = options.groupCount ?? 2;
  const lastGroupBlocks = options.lastGroupBlocks ?? bpg;
  if (groupCount < 1 || lastGroupBlocks < 1 || lastGroupBlocks > bpg) {
    throw new Error('invalid fixture geometry');
  }
  const blocksCount = firstDataBlock + (groupCount - 1) * bpg + lastGroupBlocks;
  const metadataCsum = options.metadataCsum !== false;
  const reservedGdtBlocks = options.reservedGdtBlocks ?? 2;
  const withFiles = options.withFiles !== false;
  const descPerBlock = Math.floor(blockSize / descSize);
  const gdtBlocks = Math.ceil(groupCount / descPerBlock);
  const itbPerGroup = Math.ceil((ipg * inodeSize) / blockSize);
  const sparseSuper = true;
  const itbPerGroupLocal = itbPerGroup;

  const groupStarts: number[] = [];
  for (let g = 0; g < groupCount; g++) groupStarts.push(firstDataBlock + g * bpg);
  const groups = Array.from({ length: groupCount }, (_, g) => {
    const start = groupStarts[g];
    const blocks = Math.min(blocksCount, start + bpg) - start;
    const hasSuper = groupHasSuper(g, sparseSuper);
    let cursor = hasSuper ? 1 + gdtBlocks + reservedGdtBlocks : 0;
    const blockBitmap = start + cursor++;
    const inodeBitmap = start + cursor++;
    const inodeTable = start + cursor;
    cursor += itbPerGroup;
    return {
      index: g,
      start,
      blocks,
      hasSuper,
      blockBitmap,
      inodeBitmap,
      inodeTable,
      freeBlocks: 0,
      freeInodes: 0,
      flags: 0,
      metaEnd: cursor
    };
  });

  // Data block placement: normally inside group 0 after its metadata. For
  // shrink refusal tests, hello.txt's data goes at the end of the last group.
  const lastGroup = groups[groupCount - 1];
  const rootDataBlock = groups[0].start + groups[0].metaEnd;
  let helloDataBlock = rootDataBlock + 1;
  if (options.dataInLastGroup) {
    helloDataBlock = lastGroup.start + lastGroup.blocks - 1;
    if (helloDataBlock <= rootDataBlock) throw new Error('fixture too small for tail data');
  }
  const resizeFeature = reservedGdtBlocks > 0;
  const backupGroups: number[] = [];
  for (let g = 1; g < groupCount; g++) {
    if (groupHasSuper(g, sparseSuper)) backupGroups.push(g);
  }
  // Primary reserved GDT blocks live after the primary GDT in group 0.
  const primaryReservedBase = firstDataBlock + 1 + gdtBlocks;
  const primaryReservedBlocks = Array.from(
    { length: reservedGdtBlocks },
    (_, r) => primaryReservedBase + r
  );
  const backupReservedBlocks: number[] = [];
  for (const g of backupGroups) {
    for (let r = 0; r < reservedGdtBlocks; r++) {
      backupReservedBlocks.push(groups[g].start + 1 + gdtBlocks + r);
    }
  }
  const dindBlock = resizeFeature
    ? rootDataBlock + (withFiles ? (options.dataInLastGroup ? 1 : 2) : 0)
    : 0;
  const resizeInodeBlocks = resizeFeature
    ? 1 + primaryReservedBlocks.length + backupReservedBlocks.length
    : 0;

  const buf = Buffer.alloc(blocksCount * blockSize);
  const superblock = Buffer.alloc(1024);
  superblock.writeUInt32LE(groupCount * ipg, 0x00);
  superblock.writeUInt32LE(blocksCount, 0x04);
  superblock.writeUInt32LE(0, 0x08);
  superblock.writeUInt32LE(0, 0x0c);
  superblock.writeUInt32LE(0, 0x10);
  superblock.writeUInt32LE(firstDataBlock, 0x14);
  superblock.writeUInt32LE(0, 0x18); // 1 KiB blocks
  superblock.writeUInt32LE(0, 0x1c);
  superblock.writeUInt32LE(bpg, 0x20);
  superblock.writeUInt32LE(bpg, 0x24);
  superblock.writeUInt32LE(ipg, 0x28);
  superblock.writeUInt16LE(0xef53, 0x38);
  superblock.writeUInt16LE(1, 0x3a);
  superblock.writeUInt16LE(1, 0x3c);
  superblock.writeUInt32LE(1, 0x4c);
  superblock.writeUInt16LE(11, 0x54);
  superblock.writeUInt16LE(inodeSize, 0x58);
  superblock.writeUInt32LE(resizeFeature ? 0x0010 : 0, 0x5c);
  superblock.writeUInt32LE(0x0002 | 0x0040 | 0x0080, 0x60); // FILETYPE | EXTENTS | 64BIT
  superblock.writeUInt32LE(0x0001 | 0x0040 | (metadataCsum ? 0x0400 : 0), 0x64);
  ERF_UUID.copy(superblock, 0x68);
  Buffer.from('OPBS EXT4').copy(superblock, 0x78);
  superblock.writeUInt16LE(reservedGdtBlocks, 0xce);
  superblock.writeUInt16LE(descSize, 0xfe);
  superblock.writeUInt32LE(0, 0x150);
  superblock.writeUInt8(1, 0x175); // checksum type CRC32C
  const csumSeed = ext4Crc32c(0xffffffff, ERF_UUID);

  // Build block/inode bitmaps and inode tables for each group.
  const blockBitmaps: Buffer[] = [];
  const inodeBitmaps: Buffer[] = [];
  const inodeTables: Buffer[] = [];
  const descriptors: Buffer[] = [];

  for (let g = 0; g < groupCount; g++) {
    const group = groups[g];
    const blockBitmap = Buffer.alloc(blockSize);
    const inodeBitmap = Buffer.alloc(blockSize);
    const inodeTable = Buffer.alloc(itbPerGroup * blockSize);
    const markBlock = (block: number): void => {
      const local = block - group.start;
      if (local >= 0 && local < group.blocks) blockBitmap[local >> 3] |= 1 << (local & 7);
    };
    const markInode = (inodeNumber: number): void => {
      if (inodeNumber < 1 || inodeNumber > ipg) return;
      const index = inodeNumber - 1;
      inodeBitmap[index >> 3] |= 1 << (index & 7);
    };
    let inodesUsed = 0;

    // Metadata blocks in this group.
    if (group.hasSuper) {
      for (let local = 0; local < 1 + gdtBlocks + reservedGdtBlocks; local++) {
        markBlock(group.start + local);
      }
    }
    markBlock(group.blockBitmap);
    markBlock(group.inodeBitmap);
    for (let b = 0; b < itbPerGroup; b++) markBlock(group.inodeTable + b);

    // Subtract fixed metadata so free counts are exact.
    const countUsed = (): number => {
      let used = 0;
      for (let local = 0; local < group.blocks; local++) {
        if ((blockBitmap[local >> 3] & (1 << (local & 7))) !== 0) used++;
      }
      return used;
    };

    const ownerGroup = (block: number): number =>
      Math.floor((block - firstDataBlock) / bpg);
    if (withFiles) {
      if (ownerGroup(rootDataBlock) === g) markBlock(rootDataBlock);
      if (ownerGroup(helloDataBlock) === g) markBlock(helloDataBlock);
      if (resizeFeature && ownerGroup(dindBlock) === g) markBlock(dindBlock);
    }
    if (g === 0 && withFiles) {
      markInode(ERF_ROOT_INO);
      markInode(ERF_HELLO_INO);
      inodesUsed += 2;
      if (resizeFeature) {
        markInode(ERF_RESIZE_INO);
        inodesUsed += 1;
      }
    }
    if (options.strayAllocatedTailBlock) {
      const strayLocal = group.blocks - 1;
      if (groups[groupCount - 1].index === g) {
        blockBitmap[strayLocal >> 3] |= 1 << (strayLocal & 7);
      }
    }
    if (options.allocatedInodeInLastGroup && g === groupCount - 1) {
      markInode(5);
      inodesUsed += 1;
    }
    // Trailing bits beyond the group's valid blocks are always used.
    for (let local = group.blocks; local < blockSize * 8; local++) {
      blockBitmap[local >> 3] |= 1 << (local & 7);
    }
    for (let i = ipg; i < blockSize * 8; i++) {
      inodeBitmap[i >> 3] |= 1 << (i & 7);
    }
    if (options.uninitLastBlockBitmap && g === groupCount - 1) {
      group.flags |= 0x0002; // EXT4_BG_BLOCK_UNINIT
    } else {
      const used = countUsed();
      group.freeBlocks = group.blocks - used;
    }
    group.freeInodes = ipg - inodesUsed;

    // Write root/hello/resize inodes in group 0's inode table.
    if (g === 0 && withFiles) {
      writeExtentInode(inodeTable, ERF_ROOT_INO - 1, inodeSize, {
        mode: 0x41ed,
        size: blockSize,
        links: 3,
        physical: rootDataBlock,
        inodeNumber: ERF_ROOT_INO,
        csumSeed,
        metadataCsum
      });
      writeExtentInode(inodeTable, ERF_HELLO_INO - 1, inodeSize, {
        mode: 0x81a4,
        size: ERF_HELLO.length,
        links: 1,
        physical: helloDataBlock,
        inodeNumber: ERF_HELLO_INO,
        csumSeed,
        metadataCsum
      });
      if (resizeFeature) {
        writeResizeInode(
          inodeTable,
          inodeSize,
          dindBlock,
          resizeInodeBlocks,
          ERF_RESIZE_INO,
          csumSeed,
          metadataCsum
        );
      }
      dirBlock([
        { inode: ERF_ROOT_INO, name: '.', type: 2 },
        { inode: ERF_ROOT_INO, name: '..', type: 2 },
        { inode: ERF_HELLO_INO, name: 'hello.txt', type: 1 }
      ]).copy(buf, rootDataBlock * blockSize);
      ERF_HELLO.copy(buf, helloDataBlock * blockSize);
    }
    blockBitmaps.push(blockBitmap);
    inodeBitmaps.push(inodeBitmap);
    inodeTables.push(inodeTable);
  }

  // Data for the resize inode: dind block and primary/backup reserved GDT blocks.
  if (resizeFeature) {
    // Group 0 must have the dind block marked in its bitmap.
    const g0 = groups[0];
    const local = dindBlock - g0.start;
    blockBitmaps[0][local >> 3] |= 1 << (local & 7);
    const dind = Buffer.alloc(blockSize);
    for (let r = 0; r < reservedGdtBlocks; r++) {
      const primaryBlock = primaryReservedBlocks[r];
      dind.writeUInt32LE(primaryBlock, (gdtBlocks + r) * 4);
      const pointers = Buffer.alloc(blockSize);
      for (let i = 0; i < backupGroups.length; i++) {
        const backupGroup = backupGroups[i];
        const backupBlock = primaryBlock + backupGroup * bpg;
        pointers.writeUInt32LE(backupBlock, i * 4);
      }
      pointers.copy(buf, primaryBlock * blockSize);
    }
    dind.copy(buf, dindBlock * blockSize);
    for (const block of backupReservedBlocks) buf.writeUInt32LE(0, block * blockSize);
    if (!options.uninitLastBlockBitmap) {
      // Recompute group 0 free blocks after adding the dind block.
      let used0 = 0;
      for (let l = 0; l < g0.blocks; l++) {
        if ((blockBitmaps[0][l >> 3] & (1 << (l & 7))) !== 0) used0++;
      }
      g0.freeBlocks = g0.blocks - used0;
    }
  }

  // Superblock counts derived from descriptors.
  let freeBlocks = 0;
  let freeInodes = 0;
  for (let g = 0; g < groupCount; g++) {
    const group = groups[g];
    freeBlocks += group.freeBlocks;
    freeInodes += group.freeInodes;
    const raw = Buffer.alloc(descSize);
    writeU64Pair(raw, 0x00, 0x20, group.blockBitmap);
    writeU64Pair(raw, 0x04, 0x24, group.inodeBitmap);
    writeU64Pair(raw, 0x08, 0x28, group.inodeTable);
    writeU48Pair16(raw, 0x0c, 0x2c, group.freeBlocks);
    writeU48Pair16(raw, 0x0e, 0x2e, group.freeInodes);
    writeU48Pair16(raw, 0x10, 0x30, 0);
    raw.writeUInt16LE(group.flags, 0x12);
    writeU48Pair16(raw, 0x1c, 0x32, ipg);
    if (metadataCsum) {
      const blockCsum = ext4Crc32c(csumSeed, blockBitmaps[g].subarray(0, Math.floor(bpg / 8)));
      const inodeCsum = ext4Crc32c(csumSeed, inodeBitmaps[g].subarray(0, Math.floor(ipg / 8)));
      raw.writeUInt16LE(blockCsum & 0xffff, 0x18);
      raw.writeUInt16LE((blockCsum >>> 16) & 0xffff, 0x38);
      raw.writeUInt16LE(inodeCsum & 0xffff, 0x1a);
      raw.writeUInt16LE((inodeCsum >>> 16) & 0xffff, 0x3a);
    }
    writeDescriptorChecksum(raw, g, csumSeed, metadataCsum);
    descriptors.push(raw);
  }
  superblock.writeUInt32LE(freeBlocks, 0x0c);
  superblock.writeUInt32LE(freeInodes, 0x10);
  superblock.writeUInt32LE(0, 0x158);
  const reservedBlocks = Math.floor(blocksCount / 20);
  superblock.writeUInt32LE(reservedBlocks, 0x08);
  superblock.writeUInt32LE(0, 0x154);
  if (metadataCsum) writeSuperChecksum(superblock);

  // Primary superblock at byte 1024 (block 1's first 1024 bytes for 1 KiB blocks).
  superblock.copy(buf, 1024);
  // Primary GDT after the primary superblock.
  const gdtBuf = Buffer.alloc(gdtBlocks * blockSize);
  descriptors.forEach((raw, g) => raw.copy(gdtBuf, g * descSize));
  gdtBuf.copy(buf, (firstDataBlock + 1) * blockSize);

  for (let g = 0; g < groupCount; g++) {
    const group = groups[g];
    blockBitmaps[g].copy(buf, group.blockBitmap * blockSize);
    inodeBitmaps[g].copy(buf, group.inodeBitmap * blockSize);
    inodeTables[g].copy(buf, group.inodeTable * blockSize);
    if (group.hasSuper && g > 0) {
      // Backup superblock (block group start) with s_block_group_nr.
      const backupSb = Buffer.alloc(blockSize);
      superblock.copy(backupSb, 0, 0, 1024);
      backupSb.writeUInt16LE(g, 0x5a);
      if (metadataCsum) writeSuperChecksum(backupSb.subarray(0, 1024));
      backupSb.copy(buf, group.start * blockSize);
      gdtBuf.copy(buf, (group.start + 1) * blockSize);
    }
  }
  if (options.corruptSuperblockChecksum && metadataCsum) {
    buf[1024 + 0x3fc] ^= 0x01;
  }

  // Strip helper field that is not part of the public fixture shape.
  const publicGroups = groups.map((g) => ({
    index: g.index,
    start: g.start,
    blocks: g.blocks,
    hasSuper: g.hasSuper,
    blockBitmap: g.blockBitmap,
    inodeBitmap: g.inodeBitmap,
    inodeTable: g.inodeTable,
    freeBlocks: g.freeBlocks,
    freeInodes: g.freeInodes,
    flags: g.flags
  }));

  return {
    data: buf,
    blockSize,
    blocksPerGroup: bpg,
    inodeSize,
    firstDataBlock,
    blocksCount,
    groupCount,
    gdtBlocks,
    reservedGdtBlocks,
    inodesPerGroup: ipg,
    itbPerGroup: itbPerGroupLocal,
    metadataCsum,
    uuid: ERF_UUID,
    csumSeed,
    groups: publicGroups,
    rootDataBlock,
    helloDataBlock,
    resizeInodeBlocks,
    freeBlocks,
    freeInodes
  };
}

export function extResizeReader(data: Buffer): PartitionReader {
  return {
    size: data.length,
    read: (offset: number, length: number) => data.subarray(offset, offset + length)
  };
}

export function applyExtRegions(
  base: Buffer,
  regions: Array<{ relativeOffset: number; data: Buffer }>,
  newSize?: number
): Buffer {
  const size = Math.max(newSize ?? base.length, ...regions.map((r) => r.relativeOffset + r.data.length));
  const out = Buffer.alloc(size);
  base.copy(out, 0, 0, Math.min(base.length, size));
  for (const region of regions) region.data.copy(out, region.relativeOffset);
  return out;
}
