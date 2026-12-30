import { deflateSync } from 'zlib';
import type { PartitionReader } from '../../src/main/imaging/image-browse';

/**
 * Synthetic single-device Btrfs filesystem for parser/browse tests.
 *
 * Geometry (bytes):
 *   partition        16 MiB
 *   primary super    64 KiB
 *   system chunk      logical 1 MiB, physical 1 MiB, 2 MiB
 *   metadata chunk    logical 4 MiB, physical 4 MiB + 6 MiB (DUP), 2 MiB
 *   data chunk        logical 8 MiB, physical 8 MiB, 4 MiB
 *
 * Trees use 4 KiB blocks and CRC32C checksums. The default FS tree holds
 * regular, inline, sparse, zlib-compressed, nested-directory and symlink
 * entries; options exercise default subvolumes, two-level trees, metadata_uuid
 * and the fail-closed refusal paths.
 */

export const BFX_NODESIZE = 4096;
export const BFX_SECTORSIZE = 4096;
export const BFX_SIZE = 16 * 1024 * 1024;
export const BFX_FSID = Buffer.from('00112233445566778899aabbccddeeff', 'hex');
export const BFX_METADATA_UUID = Buffer.from('ffeeddccbbaa99887766554433221100', 'hex');
export const BFX_DEV_UUID = Buffer.from('1234567890abcdef1234567890abcdef', 'hex');
export const BFX_CHUNK_UUID = Buffer.from('abcdef1234567890abcdef1234567890', 'hex');

export const BFX_SYS_LOGICAL = 1024 * 1024;
export const BFX_SYS_PHYSICAL = 1024 * 1024;
export const BFX_META_LOGICAL = 4 * 1024 * 1024;
export const BFX_META_PHYSICAL_0 = 4 * 1024 * 1024;
export const BFX_META_PHYSICAL_1 = 6 * 1024 * 1024;
export const BFX_DATA_LOGICAL = 8 * 1024 * 1024;
export const BFX_DATA_PHYSICAL = 8 * 1024 * 1024;

export const BFX_HELLO = Buffer.from('Hello from Btrfs!\n', 'utf8').toString('utf8') + 'x'.repeat(4000);
export const BFX_HELLO_BUFFER = Buffer.from(BFX_HELLO, 'utf8');
export const BFX_INLINE = Buffer.from('inline btrfs\n', 'utf8');
export const BFX_NOTES = Buffer.from('Nested note inside docs.\n', 'utf8');
export const BFX_SYMLINK_TARGET = 'hello.txt';
export const BFX_SPARSE = Buffer.alloc(3 * BFX_NODESIZE);
export const BFX_COMPRESSED = Buffer.from('compress me '.repeat(300), 'utf8');
export const BFX_MTIME = 1700000000;
export const BFX_MTIME_NSEC = 123456789;

export interface BtrfsFixtureOptions {
  /** Default subvolume (root id 257); FS tree 5 is omitted. */
  defaultSubvol?: boolean;
  /** Put FS tree items in two leaves under a level-1 root node. */
  twoLevelFsTree?: boolean;
  /** Set METADATA_UUID and use a distinct metadata UUID in tree headers. */
  distinctMetadataUuid?: boolean;
  /** Override the advertised device count (refusal test). */
  numDevices?: number;
  /** Non-zero log_root (unreplayed log refusal test). */
  logRoot?: number;
  /** Extra incompat bits (refusal test). */
  incompatExtra?: number;
  /** Corrupt one tree block checksum after building (refusal test). */
  corruptTreeChecksum?: boolean;
}

export interface BtrfsFixture {
  data: Buffer;
  fsid: Buffer;
  metadataUuid: Buffer;
  rootId: number;
  rootTreeLogical: number;
  rootTreeLevel: number;
  chunkTreeLogical: number;
  fsTreeLogical: number;
  fsTreeLevel: number;
  dataLogical: number;
  chunkUuids: Buffer;
  compressedLength: number;
}

interface Key {
  objectid: bigint;
  type: number;
  offset: bigint;
}

interface Item {
  key: Key;
  data: Buffer;
}

interface ChunkDef {
  logicalStart: number;
  length: number;
  type: number;
  numStripes: number;
  stripes: Array<{ devid: number; offset: number; uuid: Buffer }>;
}

function crc32c(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    crc ^= data[i];
    for (let bit = 0; bit < 8; bit++) {
      crc = crc & 1 ? 0x82f63b78 ^ (crc >>> 1) : crc >>> 1;
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function compareKey(a: Key, b: Key): number {
  if (a.objectid !== b.objectid) return a.objectid < b.objectid ? -1 : 1;
  if (a.type !== b.type) return a.type < b.type ? -1 : 1;
  if (a.offset !== b.offset) return a.offset < b.offset ? -1 : 1;
  return 0;
}

function writeDiskKey(buf: Buffer, offset: number, key: Key): void {
  buf.writeBigUInt64LE(key.objectid, offset);
  buf.writeUInt8(key.type, offset + 8);
  buf.writeBigUInt64LE(key.offset, offset + 9);
}

function btrfsNameHash(name: string): bigint {
  return BigInt(crc32c(Buffer.from(name, 'utf8')));
}

function dirItemData(name: string, locationObjectid: number, locationType: number, fileType: number): Buffer {
  const nameBuf = Buffer.from(name, 'utf8');
  const out = Buffer.alloc(30 + nameBuf.length);
  writeDiskKey(out, 0, { objectid: BigInt(locationObjectid), type: locationType, offset: 0n });
  out.writeBigUInt64LE(1n, 17); // transid
  out.writeUInt16LE(0, 25); // data_len
  out.writeUInt16LE(nameBuf.length, 27);
  out.writeUInt8(fileType, 29);
  nameBuf.copy(out, 30);
  return out;
}

function inodeItem(opts: {
  mode: number;
  size: number;
  nlink: number;
  mtime?: number;
  nsec?: number;
}): Buffer {
  const out = Buffer.alloc(160);
  out.writeBigUInt64LE(1n, 0); // generation
  out.writeBigUInt64LE(1n, 8); // transid
  out.writeBigUInt64LE(BigInt(opts.size), 16);
  out.writeBigUInt64LE(BigInt(opts.size), 24);
  out.writeUInt32LE(opts.nlink, 40);
  out.writeUInt32LE(opts.mode >>> 0, 52);
  const mtime = opts.mtime ?? BFX_MTIME;
  out.writeBigUInt64LE(BigInt(mtime), 136);
  out.writeUInt32LE(opts.nsec ?? BFX_MTIME_NSEC, 144);
  return out;
}

function extentInline(payload: Buffer, ramBytes = payload.length): Buffer {
  const out = Buffer.alloc(21 + payload.length);
  out.writeBigUInt64LE(1n, 0); // generation
  out.writeBigUInt64LE(BigInt(ramBytes), 8);
  out.writeUInt8(0, 16); // compression none
  out.writeUInt8(0, 17);
  out.writeUInt16LE(0, 18);
  out.writeUInt8(0, 20); // inline
  payload.copy(out, 21);
  return out;
}

function extentRegular(opts: {
  diskBytenr: number;
  diskNumBytes: number;
  extentOffset: number;
  numBytes: number;
  ramBytes?: number;
  compression?: number;
  type?: number;
}): Buffer {
  const out = Buffer.alloc(53);
  out.writeBigUInt64LE(1n, 0);
  out.writeBigUInt64LE(BigInt(opts.ramBytes ?? opts.numBytes), 8);
  out.writeUInt8(opts.compression ?? 0, 16);
  out.writeUInt8(0, 17);
  out.writeUInt16LE(0, 18);
  out.writeUInt8(opts.type ?? 1, 20);
  out.writeBigUInt64LE(BigInt(opts.diskBytenr), 21);
  out.writeBigUInt64LE(BigInt(opts.diskNumBytes), 29);
  out.writeBigUInt64LE(BigInt(opts.extentOffset), 37);
  out.writeBigUInt64LE(BigInt(opts.numBytes), 45);
  return out;
}

function rootItem(bytenr: number, level: number): Buffer {
  const out = Buffer.alloc(439);
  out.writeBigUInt64LE(1n, 0); // inode generation
  out.writeUInt32LE(0x41ed, 52); // mode dir in embedded inode
  out.writeBigUInt64LE(1n, 160); // generation
  out.writeBigUInt64LE(BigInt(bytenr), 176);
  out.writeBigUInt64LE(1n, 192); // bytes_used
  out.writeBigUInt64LE(0n, 208); // flags
  out.writeUInt32LE(1, 216); // refs
  out.writeUInt8(0, 237);
  out.writeUInt8(level, 238);
  out.writeBigUInt64LE(1n, 239); // generation_v2
  return out;
}

function chunkItem(chunk: ChunkDef): Buffer {
  const out = Buffer.alloc(48 + chunk.numStripes * 32);
  out.writeBigUInt64LE(BigInt(chunk.length), 0);
  out.writeBigUInt64LE(2n, 8); // owner (extent tree id)
  out.writeBigUInt64LE(64n * 1024n, 16); // stripe_len
  out.writeBigUInt64LE(BigInt(chunk.type), 24);
  out.writeUInt32LE(BFX_SECTORSIZE, 32);
  out.writeUInt32LE(BFX_SECTORSIZE, 36);
  out.writeUInt32LE(BFX_SECTORSIZE, 40);
  out.writeUInt16LE(chunk.numStripes, 44);
  out.writeUInt16LE(0, 46);
  chunk.stripes.forEach((stripe, i) => {
    const off = 48 + i * 32;
    out.writeBigUInt64LE(BigInt(stripe.devid), off);
    out.writeBigUInt64LE(BigInt(stripe.offset), off + 8);
    stripe.uuid.copy(out, off + 16);
  });
  return out;
}

export function buildBtrfsFixture(options: BtrfsFixtureOptions = {}): BtrfsFixture {
  const nodesize = BFX_NODESIZE;
  const fsRootId = options.defaultSubvol ? 257 : 5;
  const metadataUuid = options.distinctMetadataUuid ? BFX_METADATA_UUID : BFX_FSID;
  const headerFsid = metadataUuid;

  const chunks: ChunkDef[] = [
    {
      logicalStart: BFX_SYS_LOGICAL,
      length: 2 * 1024 * 1024,
      type: 2, // SYSTEM
      numStripes: 1,
      stripes: [{ devid: 1, offset: BFX_SYS_PHYSICAL, uuid: BFX_DEV_UUID }]
    },
    {
      logicalStart: BFX_META_LOGICAL,
      length: 2 * 1024 * 1024,
      type: 4 | 32, // METADATA | DUP
      numStripes: 2,
      stripes: [
        { devid: 1, offset: BFX_META_PHYSICAL_0, uuid: BFX_DEV_UUID },
        { devid: 1, offset: BFX_META_PHYSICAL_1, uuid: BFX_DEV_UUID }
      ]
    },
    {
      logicalStart: BFX_DATA_LOGICAL,
      length: 4 * 1024 * 1024,
      type: 1, // DATA
      numStripes: 1,
      stripes: [{ devid: 1, offset: BFX_DATA_PHYSICAL, uuid: BFX_DEV_UUID }]
    }
  ];

  const data = Buffer.alloc(BFX_SIZE);

  const writeLogical = (logical: number, bytes: Buffer): void => {
    const chunk = chunks.find((c) => logical >= c.logicalStart && logical + bytes.length <= c.logicalStart + c.length);
    if (!chunk) throw new Error(`fixture write ${logical}+${bytes.length} is not in a chunk`);
    for (const stripe of chunk.stripes) {
      const physical = stripe.offset + (logical - chunk.logicalStart);
      bytes.copy(data, physical);
    }
  };

  const buildLeaf = (logical: number, owner: number, items: Item[]): Buffer => {
    const sorted = [...items].sort((a, b) => compareKey(a.key, b.key));
    const block = Buffer.alloc(nodesize);
    block.fill(0);
    const tableSize = sorted.length * 25;
    let dataUsed = 0;
    for (const item of sorted) {
      dataUsed += item.data.length;
    }
    if (101 + tableSize > nodesize - dataUsed) throw new Error('fixture leaf items do not fit');
    let dataCursor = nodesize;
    sorted.forEach((item, i) => {
      dataCursor -= item.data.length;
      item.data.copy(block, dataCursor);
      const entry = 101 + i * 25;
      writeDiskKey(block, entry, item.key);
      block.writeUInt32LE(dataCursor - 101, entry + 17);
      block.writeUInt32LE(item.data.length, entry + 21);
    });
    block.writeUInt32LE(sorted.length, 96);
    block.writeUInt8(0, 100);
    finishHeader(block, logical, owner, 1, 0);
    return block;
  };

  const buildNode = (logical: number, owner: number, ptrs: Array<{ key: Key; logical: number }>): Buffer => {
    const block = Buffer.alloc(nodesize);
    const sorted = [...ptrs].sort((a, b) => compareKey(a.key, b.key));
    sorted.forEach((ptr, i) => {
      const entry = 101 + i * 33;
      writeDiskKey(block, entry, ptr.key);
      block.writeBigUInt64LE(BigInt(ptr.logical), entry + 17);
      block.writeBigUInt64LE(1n, entry + 25);
    });
    block.writeUInt32LE(sorted.length, 96);
    block.writeUInt8(1, 100);
    finishHeader(block, logical, owner, 1, 1);
    return block;
  };

  const finishHeader = (block: Buffer, logical: number, owner: number, generation: number, level: number): void => {
    block.fill(0, 0, 32);
    headerFsid.copy(block, 0x20);
    block.writeBigUInt64LE(BigInt(logical), 0x30);
    block.writeBigUInt64LE(1n, 0x38); // WRITTEN
    BFX_CHUNK_UUID.copy(block, 0x40);
    block.writeBigUInt64LE(BigInt(generation), 0x50);
    block.writeBigUInt64LE(BigInt(owner), 0x58);
    // nritems was written by caller before this call; level too (rewritten here)
    block.writeUInt8(level, 100);
    block.writeUInt32LE(crc32c(block.subarray(32)), 0);
  };

  // Data blocks in the data chunk.
  const helloDiskBytes = 2 * nodesize;
  const helloData = Buffer.alloc(helloDiskBytes);
  for (let i = 0; i < helloDiskBytes; i++) helloData[i] = (i * 13 + 7) & 0xff;
  BFX_HELLO_BUFFER.copy(helloData, 0);
  const sparse1Offset = 4 * nodesize;
  const sparse2Offset = 6 * nodesize;
  const sparse1 = Buffer.alloc(nodesize);
  for (let i = 0; i < sparse1.length; i++) sparse1[i] = (i * 7 + 1) & 0xff;
  const sparse2 = Buffer.alloc(2048);
  for (let i = 0; i < sparse2.length; i++) sparse2[i] = (i * 11 + 3) & 0xff;
  const compressedOffset = 8 * nodesize;
  const compressedBytes = deflateSync(BFX_COMPRESSED);

  const dataLogical = BFX_DATA_LOGICAL;
  writeLogical(dataLogical, helloData);
  writeLogical(dataLogical + sparse1Offset, sparse1);
  writeLogical(dataLogical + sparse2Offset, sparse2);
  writeLogical(dataLogical + compressedOffset, compressedBytes);

  // FS tree items.
  const fileMode = 0x81a4;
  const dirMode = 0x41ed;
  const linkMode = 0xa1ff;
  const rootEntries: Array<{ name: string; ino: number; type: number }> = [
    { name: 'hello.txt', ino: 257, type: 1 },
    { name: 'inline.txt', ino: 258, type: 1 },
    { name: 'sparse.bin', ino: 259, type: 1 },
    { name: 'compressed.bin', ino: 260, type: 1 },
    { name: 'docs', ino: 261, type: 2 },
    { name: 'link', ino: 263, type: 7 }
  ];
  const docsEntries: Array<{ name: string; ino: number; type: number }> = [
    { name: 'notes.txt', ino: 262, type: 1 }
  ];
  const fsItems: Item[] = [];
  fsItems.push({
    key: { objectid: 256n, type: 1, offset: 0n },
    data: inodeItem({ mode: dirMode, size: nodesize, nlink: 3 })
  });
  fsItems.push({
    key: { objectid: 257n, type: 1, offset: 0n },
    data: inodeItem({ mode: fileMode, size: BFX_HELLO_BUFFER.length, nlink: 1 })
  });
  fsItems.push({
    key: { objectid: 258n, type: 1, offset: 0n },
    data: inodeItem({ mode: fileMode, size: BFX_INLINE.length, nlink: 1 })
  });
  fsItems.push({
    key: { objectid: 259n, type: 1, offset: 0n },
    data: inodeItem({ mode: fileMode, size: 2 * nodesize + sparse2.length, nlink: 1 })
  });
  fsItems.push({
    key: { objectid: 260n, type: 1, offset: 0n },
    data: inodeItem({ mode: fileMode, size: BFX_COMPRESSED.length, nlink: 1 })
  });
  fsItems.push({
    key: { objectid: 261n, type: 1, offset: 0n },
    data: inodeItem({ mode: dirMode, size: nodesize, nlink: 2 })
  });
  fsItems.push({
    key: { objectid: 262n, type: 1, offset: 0n },
    data: inodeItem({ mode: fileMode, size: BFX_NOTES.length, nlink: 1 })
  });
  fsItems.push({
    key: { objectid: 263n, type: 1, offset: 0n },
    data: inodeItem({ mode: linkMode, size: BFX_SYMLINK_TARGET.length, nlink: 1 })
  });
  for (const entry of rootEntries) {
    fsItems.push({
      key: { objectid: 256n, type: 84, offset: btrfsNameHash(entry.name) },
      data: dirItemData(entry.name, entry.ino, 1, entry.type)
    });
  }
  for (const entry of docsEntries) {
    fsItems.push({
      key: { objectid: 261n, type: 84, offset: btrfsNameHash(entry.name) },
      data: dirItemData(entry.name, entry.ino, 1, entry.type)
    });
  }
  // hello.txt: one uncompressed extent covering 5000 bytes (allocated 8192).
  fsItems.push({
    key: { objectid: 257n, type: 108, offset: 0n },
    data: extentRegular({
      diskBytenr: dataLogical,
      diskNumBytes: helloDiskBytes,
      extentOffset: 0,
      numBytes: BFX_HELLO_BUFFER.length,
      ramBytes: BFX_HELLO_BUFFER.length
    })
  });
  // inline.txt: inline data at file offset 0.
  fsItems.push({
    key: { objectid: 258n, type: 108, offset: 0n },
    data: extentInline(BFX_INLINE)
  });
  // sparse.bin: block 0 -> data, block 1 -> hole, block 2 -> 2048 bytes.
  fsItems.push({
    key: { objectid: 259n, type: 108, offset: 0n },
    data: extentRegular({
      diskBytenr: dataLogical + sparse1Offset,
      diskNumBytes: nodesize,
      extentOffset: 0,
      numBytes: nodesize,
      ramBytes: nodesize
    })
  });
  fsItems.push({
    key: { objectid: 259n, type: 108, offset: BigInt(2 * nodesize) },
    data: extentRegular({
      diskBytenr: dataLogical + sparse2Offset,
      diskNumBytes: nodesize,
      extentOffset: 0,
      numBytes: sparse2.length,
      ramBytes: sparse2.length
    })
  });
  // compressed.bin: a zlib extent.
  fsItems.push({
    key: { objectid: 260n, type: 108, offset: 0n },
    data: extentRegular({
      diskBytenr: dataLogical + compressedOffset,
      diskNumBytes: compressedBytes.length,
      extentOffset: 0,
      numBytes: BFX_COMPRESSED.length,
      ramBytes: BFX_COMPRESSED.length,
      compression: 1
    })
  });
  // docs/notes.txt inline.
  fsItems.push({
    key: { objectid: 262n, type: 108, offset: 0n },
    data: extentInline(BFX_NOTES)
  });
  // symlink target inline.
  fsItems.push({
    key: { objectid: 263n, type: 108, offset: 0n },
    data: extentInline(Buffer.from(BFX_SYMLINK_TARGET, 'utf8'))
  });

  // Allocate tree blocks in the metadata chunk (logical + physical DUP).
  let nextMetaLogical = BFX_META_LOGICAL + 0x10000;
  const allocMeta = (): number => {
    const logical = nextMetaLogical;
    nextMetaLogical += nodesize;
    return logical;
  };

  let fsTreeLogical: number;
  let fsTreeLevel: number;
  if (options.twoLevelFsTree) {
    const sorted = [...fsItems].sort((a, b) => compareKey(a.key, b.key));
    const split = Math.ceil(sorted.length / 2);
    const leftItems = sorted.slice(0, split);
    const rightItems = sorted.slice(split);
    const leftLogical = allocMeta();
    const rightLogical = allocMeta();
    const leftBlock = buildLeaf(leftLogical, fsRootId, leftItems);
    const rightBlock = buildLeaf(rightLogical, fsRootId, rightItems);
    fsTreeLogical = allocMeta();
    fsTreeLevel = 1;
    const rootNode = buildNode(fsTreeLogical, fsRootId, [
      { key: leftItems[0].key, logical: leftLogical },
      { key: rightItems[0].key, logical: rightLogical }
    ]);
    writeLogical(leftLogical, leftBlock);
    writeLogical(rightLogical, rightBlock);
    writeLogical(fsTreeLogical, rootNode);
  } else {
    fsTreeLogical = allocMeta();
    fsTreeLevel = 0;
    writeLogical(fsTreeLogical, buildLeaf(fsTreeLogical, fsRootId, fsItems));
  }

  // Root tree: root item(s) + default subvolume directory entry.
  const rootItems: Item[] = [];
  if (!options.defaultSubvol) {
    rootItems.push({
      key: { objectid: 5n, type: 132, offset: 0n },
      data: rootItem(fsTreeLogical, fsTreeLevel)
    });
  } else {
    rootItems.push({
      key: { objectid: 257n, type: 132, offset: 0n },
      data: rootItem(fsTreeLogical, fsTreeLevel)
    });
    rootItems.push({
      key: { objectid: 6n, type: 84, offset: btrfsNameHash('default') },
      data: dirItemData('default', 257, 132, 2)
    });
  }
  const rootTreeLogical = allocMeta();
  const rootTreeLevel = 0;
  writeLogical(rootTreeLogical, buildLeaf(rootTreeLogical, 1, rootItems));

  // Chunk tree: one CHUNK_ITEM for each chunk, plus an unrelated dev item.
  const chunkTreeLogical = BFX_SYS_LOGICAL + 0x10000;
  const chunkItems: Item[] = chunks.map((chunk) => ({
    key: { objectid: 256n, type: 228, offset: BigInt(chunk.logicalStart) },
    data: chunkItem(chunk)
  }));
  chunkItems.push({
    key: { objectid: 1n, type: 216, offset: 1n },
    data: Buffer.alloc(98)
  });
  writeLogical(chunkTreeLogical, buildLeaf(chunkTreeLogical, 3, chunkItems));

  // Primary superblock.
  const sb = Buffer.alloc(4096);
  BFX_FSID.copy(sb, 0x20);
  sb.writeBigUInt64LE(65536n, 0x30);
  sb.writeBigUInt64LE(0n, 0x38);
  Buffer.from('_BHRfS_M', 'ascii').copy(sb, 0x40);
  sb.writeBigUInt64LE(1n, 0x48);
  sb.writeBigUInt64LE(BigInt(rootTreeLogical), 0x50);
  sb.writeBigUInt64LE(BigInt(chunkTreeLogical), 0x58);
  sb.writeBigUInt64LE(BigInt(options.logRoot ?? 0), 0x60);
  sb.writeBigUInt64LE(BigInt(BFX_SIZE), 0x70);
  sb.writeBigUInt64LE(BigInt(nextMetaLogical - BFX_META_LOGICAL), 0x78);
  sb.writeBigUInt64LE(6n, 0x80);
  sb.writeBigUInt64LE(BigInt(options.numDevices ?? 1), 0x88);
  sb.writeUInt32LE(BFX_SECTORSIZE, 0x90);
  sb.writeUInt32LE(nodesize, 0x94);
  sb.writeUInt32LE(nodesize, 0x98);
  sb.writeUInt32LE(BFX_SECTORSIZE, 0x9c);
  const sysChunkItem = chunkItem(chunks[0]);
  const sysKey = Buffer.alloc(17);
  writeDiskKey(sysKey, 0, { objectid: 256n, type: 228, offset: BigInt(BFX_SYS_LOGICAL) });
  const sysChunkArray = Buffer.concat([sysKey, sysChunkItem]);
  sb.writeUInt32LE(sysChunkArray.length, 0xa0);
  sb.writeBigUInt64LE(1n, 0xa8); // chunk_root_generation
  let incompat = (1 << 0) | (1 << 2); // MIXED_BACKREF | MIXED_GROUPS
  if (options.defaultSubvol) incompat |= 1 << 1; // DEFAULT_SUBVOL
  if (options.distinctMetadataUuid) incompat |= 1 << 10; // METADATA_UUID
  incompat |= options.incompatExtra ?? 0;
  sb.writeBigUInt64LE(BigInt(incompat), 0xbc);
  sb.writeUInt16LE(0, 0xc4); // CRC32C
  sb.writeUInt8(rootTreeLevel, 0xc6);
  sb.writeUInt8(0, 0xc7);
  sb.writeUInt8(0, 0xc8);
  // dev_item at 0xc9
  sb.writeBigUInt64LE(1n, 0xc9);
  sb.writeBigUInt64LE(BigInt(BFX_SIZE), 0xc9 + 8);
  sb.writeBigUInt64LE(BigInt(nextMetaLogical - BFX_META_LOGICAL), 0xc9 + 16);
  sb.writeUInt32LE(BFX_SECTORSIZE, 0xc9 + 24);
  sb.writeUInt32LE(BFX_SECTORSIZE, 0xc9 + 28);
  sb.writeUInt32LE(BFX_SECTORSIZE, 0xc9 + 32);
  BFX_DEV_UUID.copy(sb, 0xc9 + 66);
  BFX_FSID.copy(sb, 0xc9 + 82);
  Buffer.from('OPBS BTRFS', 'ascii').copy(sb, 0x12b);
  metadataUuid.copy(sb, 0x23b);
  sysChunkArray.copy(sb, 0x32b);
  sb.writeUInt32LE(crc32c(sb.subarray(32)), 0);
  sb.copy(data, 65536);

  if (options.corruptTreeChecksum) {
    data[BFX_META_PHYSICAL_0 + (rootTreeLogical - BFX_META_LOGICAL)] ^= 0x01;
  }

  return {
    data,
    fsid: BFX_FSID,
    metadataUuid,
    rootId: fsRootId,
    rootTreeLogical,
    rootTreeLevel,
    chunkTreeLogical,
    fsTreeLogical,
    fsTreeLevel,
    dataLogical,
    chunkUuids: Buffer.from(BFX_CHUNK_UUID),
    compressedLength: compressedBytes.length
  };
}

export function btrfsFixtureReader(data: Buffer): PartitionReader {
  return {
    size: data.length,
    read: (offset: number, length: number) => data.subarray(offset, offset + length)
  };
}

export function expectedBtrfsSparse(): Buffer {
  const out = Buffer.alloc(2 * BFX_NODESIZE + 2048);
  for (let i = 0; i < BFX_NODESIZE; i++) out[i] = (i * 7 + 1) & 0xff;
  for (let i = 0; i < 2048; i++) out[2 * BFX_NODESIZE + i] = (i * 11 + 3) & 0xff;
  return out;
}
