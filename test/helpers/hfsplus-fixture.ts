import type { PartitionReader } from '../../src/main/imaging/image-browse';

/**
 * Synthetic HFS+/HFSX volume (4 KiB allocation blocks, 1024 blocks = 4 MiB).
 *
 * Block layout:
 *   0             boot + volume header at byte 1024
 *   1             allocation file bitmap
 *   2..3          extents overflow B-tree (header + one leaf)
 *   4..           catalog B-tree (header + leaves, optionally an index root)
 *   following     file data blocks (hello, fragmented blocks, symlink target,
 *                 docs note, case-sensitive lookup file)
 *
 * The catalog contains regular, fragmented (extents-overflow), nested,
 * symlink and HFSX case-sensitive entries. Options exercise HFSX mode,
 * two-level catalog trees, inconsistent volumes and corrupt catalog nodes.
 */

export const HFX_BLOCK_SIZE = 4096;
export const HFX_TOTAL_BLOCKS = 1024;
export const HFX_SIZE = HFX_BLOCK_SIZE * HFX_TOTAL_BLOCKS;
export const HFX_NODE_SIZE = 4096;
export const HFX_MTIME_UNIX = 1700000000;
const HFX_HFS_EPOCH_OFFSET = 2082844800;
export const HFX_MTIME_HFS = HFX_MTIME_UNIX + HFX_HFS_EPOCH_OFFSET;

export const HFX_HELLO = Buffer.from('Hello from HFS+!\n' + 'y'.repeat(4000), 'utf8');
export const HFX_NOTES = Buffer.from('Nested note inside docs.\n', 'utf8');
export const HFX_SYMLINK_TARGET = 'hello.txt';
export const HFX_CASE_CONTENT = Buffer.from('case-sensitive content\n', 'utf8');
export const HFX_FRAGMENTED = Buffer.alloc(2 * HFX_BLOCK_SIZE);
for (let i = 0; i < HFX_BLOCK_SIZE; i++) {
  HFX_FRAGMENTED[i] = (i * 5 + 9) & 0xff;
  HFX_FRAGMENTED[HFX_BLOCK_SIZE + i] = (i * 17 + 3) & 0xff;
}

export interface HfsPlusFixtureOptions {
  /** Build an HFSX volume with binary/case-sensitive catalog keys. */
  hfsx?: boolean;
  /** Split catalog records over two leaves under a height-2 index node. */
  twoLevelCatalog?: boolean;
  /** Mark the volume inconsistent in its volume header. */
  inconsistent?: boolean;
  /** Corrupt the first catalog leaf node type after building. */
  corruptCatalogNode?: boolean;
}

export interface HfsPlusFixture {
  data: Buffer;
  blockSize: number;
  totalBlocks: number;
  signature: 'H+' | 'HX';
  usedBlocks: number[];
  freeBlocks: number;
  catalogNodeCount: number;
  catalogStartBlock: number;
  extentsStartBlock: number;
  helloStartBlock: number;
  fragmentedBlocks: [number, number];
  notesStartBlock: number;
  symlinkTargetBlock: number;
  caseFileBlock: number;
}

function writeHfsTime(buf: Buffer, offset: number, hfsSeconds = HFX_MTIME_HFS): void {
  buf.writeUInt32BE(hfsSeconds >>> 0, offset);
}

function forkRaw(totalSize: number, totalBlocks: number, extents: Array<[number, number]>): Buffer {
  const out = Buffer.alloc(80);
  out.writeBigUInt64BE(BigInt(totalSize), 0);
  out.writeUInt32BE(0, 8); // clump size
  out.writeUInt32BE(totalBlocks, 12);
  extents.slice(0, 8).forEach(([start, count], i) => {
    out.writeUInt32BE(start, 16 + i * 8);
    out.writeUInt32BE(count, 16 + i * 8 + 4);
  });
  return out;
}

function catalogKey(parentId: number, name: string): Buffer {
  const nameBytes = Buffer.from(name, 'utf16le');
  const swapped = Buffer.alloc(nameBytes.length);
  for (let i = 0; i < nameBytes.length; i += 2) {
    swapped[i] = nameBytes[i + 1];
    swapped[i + 1] = nameBytes[i];
  }
  const out = Buffer.alloc(8 + swapped.length);
  out.writeUInt16BE(6 + swapped.length, 0);
  out.writeUInt32BE(parentId, 2);
  out.writeUInt16BE(name.length, 6);
  swapped.copy(out, 8);
  return out;
}

function folderRecord(cnid: number, valence: number, mode = 0x41ed): Buffer {
  const out = Buffer.alloc(88);
  out.writeUInt16BE(1, 0); // folder
  out.writeUInt16BE(0, 2);
  out.writeUInt32BE(valence, 4);
  out.writeUInt32BE(cnid, 8);
  writeHfsTime(out, 12);
  writeHfsTime(out, 16);
  writeHfsTime(out, 20);
  writeHfsTime(out, 24);
  writeHfsTime(out, 28);
  out.writeUInt32BE(501, 32); // owner
  out.writeUInt32BE(20, 36); // group
  out.writeUInt16BE(mode, 42);
  out.writeUInt32BE(1, 80); // text encoding
  return out;
}

function fileRecord(opts: {
  cnid: number;
  mode: number;
  fdType?: number;
  fdCreator?: number;
  dataFork: Buffer;
}): Buffer {
  const out = Buffer.alloc(248);
  out.writeUInt16BE(2, 0); // file
  out.writeUInt16BE(2, 2); // thread exists
  out.writeUInt32BE(opts.cnid, 8);
  writeHfsTime(out, 12);
  writeHfsTime(out, 16);
  writeHfsTime(out, 20);
  writeHfsTime(out, 24);
  writeHfsTime(out, 28);
  out.writeUInt32BE(501, 32);
  out.writeUInt32BE(20, 36);
  out.writeUInt16BE(opts.mode, 42);
  out.writeUInt32BE(opts.fdType ?? 0x3f3f3f3f, 48);
  out.writeUInt32BE(opts.fdCreator ?? 0x3f3f3f3f, 52);
  opts.dataFork.copy(out, 88);
  return out;
}

function catalogRecord(parentId: number, name: string, data: Buffer): { key: Buffer; record: Buffer } {
  const key = catalogKey(parentId, name);
  return { key, record: Buffer.concat([key, data]) };
}

function buildNode(
  nodeSize: number,
  type: number,
  height: number,
  records: Buffer[],
  next = 0,
  prev = 0
): Buffer {
  const node = Buffer.alloc(nodeSize);
  node.writeUInt32BE(next, 0);
  node.writeUInt32BE(prev, 4);
  node.writeUInt8(type, 8);
  node.writeUInt8(height, 9);
  node.writeUInt16BE(records.length, 10);
  let cursor = 14;
  const starts: number[] = [];
  for (const record of records) {
    starts.push(cursor);
    if (cursor + record.length > nodeSize - 2 * (records.length + 1)) {
      throw new Error('HFS+ fixture node records do not fit');
    }
    record.copy(node, cursor);
    cursor += record.length;
  }
  for (let i = 0; i < records.length; i++) {
    node.writeUInt16BE(starts[i], nodeSize - 2 - 2 * i);
  }
  node.writeUInt16BE(cursor, nodeSize - 2 - 2 * records.length);
  return node;
}

function btreeHeaderRecord(opts: {
  depth: number;
  root: number;
  leafCount: number;
  leafHead: number;
  leafTail: number;
  nodeSize: number;
  maxKeyLen: number;
  nodeCount: number;
  keyType: number;
  attributes: number;
}): Buffer {
  const rec = Buffer.alloc(106);
  rec.writeUInt16BE(opts.depth, 0);
  rec.writeUInt32BE(opts.root, 2);
  rec.writeUInt32BE(opts.leafCount, 6);
  rec.writeUInt32BE(opts.leafHead, 10);
  rec.writeUInt32BE(opts.leafTail, 14);
  rec.writeUInt16BE(opts.nodeSize, 18);
  rec.writeUInt16BE(opts.maxKeyLen, 20);
  rec.writeUInt32BE(opts.nodeCount, 22);
  rec.writeUInt32BE(0, 26);
  rec.writeUInt32BE(opts.nodeSize, 32);
  rec.writeUInt8(0, 36);
  rec.writeUInt8(opts.keyType, 37);
  rec.writeUInt32BE(opts.attributes, 38);
  return rec;
}

function headerNode(headerRec: Buffer): Buffer {
  return buildNode(HFX_NODE_SIZE, 0x01, 0, [headerRec, Buffer.alloc(128), Buffer.alloc(16, 0xff)]);
}

function extentsKey(forkType: number, cnid: number, startBlock: number): Buffer {
  const out = Buffer.alloc(12);
  out.writeUInt16BE(10, 0);
  out.writeUInt8(forkType, 2);
  out.writeUInt8(0, 3);
  out.writeUInt32BE(cnid, 4);
  out.writeUInt32BE(startBlock, 8);
  return out;
}

function indexRecord(key: Buffer, child: number): Buffer {
  const out = Buffer.alloc(key.length + 4);
  key.copy(out, 0);
  out.writeUInt32BE(child, key.length);
  return out;
}

function writeBlock(data: Buffer, block: number, bytes: Buffer): void {
  bytes.copy(data, block * HFX_BLOCK_SIZE);
}

export function buildHfsPlusFixture(options: HfsPlusFixtureOptions = {}): HfsPlusFixture {
  const blockSize = HFX_BLOCK_SIZE;
  const totalBlocks = HFX_TOTAL_BLOCKS;
  const nodeSize = HFX_NODE_SIZE;
  const data = Buffer.alloc(HFX_SIZE);
  const signature = options.hfsx ? 'HX' : 'H+';
  const extentsStartBlock = 2;
  const extentsNodeCount = 2;
  const catalogStartBlock = 4;
  const catalogNodeCount = options.twoLevelCatalog ? 4 : 2;
  const nextDataBlock = catalogStartBlock + catalogNodeCount;
  const helloStartBlock = nextDataBlock;
  const fragmentedBlocks: [number, number] = [nextDataBlock + 2, nextDataBlock + 3];
  const symlinkTargetBlock = nextDataBlock + 4;
  const notesStartBlock = nextDataBlock + 5;
  const caseFileBlock = nextDataBlock + 6;

  // File data contents.
  writeBlock(data, helloStartBlock, HFX_HELLO.subarray(0, blockSize));
  if (HFX_HELLO.length > blockSize) {
    const second = Buffer.alloc(blockSize);
    HFX_HELLO.subarray(blockSize).copy(second, 0);
    second.copy(data, (helloStartBlock + 1) * blockSize);
  }
  HFX_FRAGMENTED.subarray(0, blockSize).copy(data, fragmentedBlocks[0] * blockSize);
  HFX_FRAGMENTED.subarray(blockSize).copy(data, fragmentedBlocks[1] * blockSize);
  Buffer.from(HFX_SYMLINK_TARGET, 'utf8').copy(data, symlinkTargetBlock * blockSize);
  HFX_NOTES.copy(data, notesStartBlock * blockSize);
  HFX_CASE_CONTENT.copy(data, caseFileBlock * blockSize);

  // Catalog entries.
  const records: Array<{ key: Buffer; record: Buffer }> = [];
  const addFolder = (parentId: number, name: string, cnid: number, valence: number): void => {
    const rec = catalogRecord(parentId, name, folderRecord(cnid, valence));
    records.push(rec);
  };
  const addFile = (
    parentId: number,
    name: string,
    cnid: number,
    mode: number,
    fork: Buffer,
    fdType?: number,
    fdCreator?: number
  ): void => {
    const rec = catalogRecord(parentId, name, fileRecord({ cnid, mode, fdType, fdCreator, dataFork: fork }));
    records.push(rec);
  };

  addFolder(1, 'TESTVOL', 2, 7);
  addFolder(2, 'docs', 17, 1);
  addFile(
    2,
    'hello.txt',
    16,
    0x81a4,
    forkRaw(HFX_HELLO.length, 2, [[helloStartBlock, 2]])
  );
  addFile(
    2,
    'fragmented.bin',
    19,
    0x81a4,
    forkRaw(2 * blockSize, 2, [[fragmentedBlocks[0], 1]])
  );
  addFile(
    2,
    'link',
    18,
    0xa1ff,
    forkRaw(Buffer.byteLength(HFX_SYMLINK_TARGET), 1, [[symlinkTargetBlock, 1]]),
    0x736c6e6b,
    0x72686170
  );
  // caseFileBlock is used for the case-lookup test file on HFS+.
  addFile(
    2,
    'CaseFile.txt',
    20,
    0x81a4,
    forkRaw(HFX_CASE_CONTENT.length, 1, [[caseFileBlock, 1]])
  );
  addFile(17, 'notes.txt', 21, 0x81a4, forkRaw(HFX_NOTES.length, 1, [[notesStartBlock, 1]]));

  // HFS+ catalog keys sort by parent then name. Names here are ASCII, so a
  // bytewise sort matches the fixture's needs (the parser only relies on the
  // parent component being nondecreasing).
  const sorted = [...records].sort((a, b) => {
    const pa = a.key.readUInt32BE(2);
    const pb = b.key.readUInt32BE(2);
    if (pa !== pb) return pa - pb;
    return a.key.toString('hex') < b.key.toString('hex') ? -1 : a.key.toString('hex') > b.key.toString('hex') ? 1 : 0;
  });

  const keyType = options.hfsx ? 0xbc : 0xcf;
  const catalogHeaderAttrs = 0x00000006;
  let catalogNodes: Buffer[];
  if (options.twoLevelCatalog) {
    const split = Math.ceil(sorted.length / 2);
    const left = sorted.slice(0, split).map((r) => r.record);
    const right = sorted.slice(split).map((r) => r.record);
    const leaf1 = buildNode(nodeSize, 0xff, 1, left, 2, 0);
    const leaf2 = buildNode(nodeSize, 0xff, 1, right, 0, 1);
    const index = buildNode(
      nodeSize,
      0x00,
      2,
      [indexRecord(sorted[0].key, 1), indexRecord(sorted[split].key, 2)]
    );
    const hdr = headerNode(
      btreeHeaderRecord({
        depth: 2,
        root: 3,
        leafCount: 2,
        leafHead: 1,
        leafTail: 2,
        nodeSize,
        maxKeyLen: 516,
        nodeCount: 4,
        keyType,
        attributes: catalogHeaderAttrs
      })
    );
    catalogNodes = [hdr, leaf1, leaf2, index];
  } else {
    const leaf = buildNode(nodeSize, 0xff, 1, sorted.map((r) => r.record));
    const hdr = headerNode(
      btreeHeaderRecord({
        depth: 1,
        root: 1,
        leafCount: 1,
        leafHead: 1,
        leafTail: 1,
        nodeSize,
        maxKeyLen: 516,
        nodeCount: 2,
        keyType,
        attributes: catalogHeaderAttrs
      })
    );
    catalogNodes = [hdr, leaf];
  }
  if (options.corruptCatalogNode) {
    catalogNodes[1][8] = 0x55;
  }
  for (let i = 0; i < catalogNodeCount; i++) {
    catalogNodes[i].copy(data, (catalogStartBlock + i) * blockSize);
  }

  // Extents overflow B-tree: a header node and one leaf with the overflow
  // extent for fragmented.bin (CNID 19, starting at logical block 1).
  const extentsLeafRecord = Buffer.concat([
    extentsKey(0, 19, 1),
    (() => {
      const ext = Buffer.alloc(64);
      ext.writeUInt32BE(fragmentedBlocks[1], 0);
      ext.writeUInt32BE(1, 4);
      return ext;
    })()
  ]);
  const extentsHeader = headerNode(
    btreeHeaderRecord({
      depth: 1,
      root: 1,
      leafCount: 1,
      leafHead: 1,
      leafTail: 1,
      nodeSize,
      maxKeyLen: 10,
      nodeCount: 2,
      keyType: 0,
      attributes: 0x00000002
    })
  );
  const extentsLeaf = buildNode(nodeSize, 0xff, 1, [extentsLeafRecord]);
  extentsHeader.copy(data, extentsStartBlock * blockSize);
  extentsLeaf.copy(data, (extentsStartBlock + 1) * blockSize);

  // Allocation bitmap: block 0, allocation file, both B-trees and data blocks.
  const usedBlocksSet = new Set<number>();
  usedBlocksSet.add(0);
  usedBlocksSet.add(1);
  for (let i = 0; i < extentsNodeCount; i++) usedBlocksSet.add(extentsStartBlock + i);
  for (let i = 0; i < catalogNodeCount; i++) usedBlocksSet.add(catalogStartBlock + i);
  usedBlocksSet.add(helloStartBlock);
  usedBlocksSet.add(helloStartBlock + 1);
  usedBlocksSet.add(fragmentedBlocks[0]);
  usedBlocksSet.add(fragmentedBlocks[1]);
  usedBlocksSet.add(symlinkTargetBlock);
  usedBlocksSet.add(notesStartBlock);
  usedBlocksSet.add(caseFileBlock);
  const bitmap = Buffer.alloc(Math.ceil(totalBlocks / 8));
  for (const block of usedBlocksSet) {
    bitmap[block >> 3] |= 0x80 >> (block & 7);
  }
  writeBlock(data, 1, bitmap);

  // Volume header at byte 1024 (block 0).
  const vh = Buffer.alloc(512);
  const signatureValue = options.hfsx ? 0x4858 : 0x482b;
  vh.writeUInt16BE(signatureValue, 0);
  vh.writeUInt16BE(options.hfsx ? 5 : 4, 2);
  let attributes = 1 << 8; // cleanly unmounted
  if (options.inconsistent) attributes |= 1 << 11;
  vh.writeUInt32BE(attributes >>> 0, 4);
  vh.writeUInt32BE(0x482b4c78, 8); // H+Lx
  writeHfsTime(vh, 16);
  writeHfsTime(vh, 20);
  writeHfsTime(vh, 24);
  writeHfsTime(vh, 28);
  vh.writeUInt32BE(1, 32); // file count (fixture bookkeeping only)
  vh.writeUInt32BE(3, 36);
  vh.writeUInt32BE(blockSize, 40);
  vh.writeUInt32BE(totalBlocks, 44);
  vh.writeUInt32BE(totalBlocks - usedBlocksSet.size, 48);
  vh.writeUInt32BE(nextDataBlock + 7, 52);
  vh.writeUInt32BE(blockSize, 56);
  vh.writeUInt32BE(blockSize, 60);
  vh.writeUInt32BE(64, 64);
  vh.writeUInt32BE(1, 68);
  vh.writeBigUInt64BE(1n, 72);
  forkRaw(bitmap.length, 1, [[1, 1]]).copy(vh, 112); // allocation file
  forkRaw(extentsNodeCount * nodeSize, extentsNodeCount, [[extentsStartBlock, extentsNodeCount]]).copy(vh, 192);
  forkRaw(catalogNodeCount * nodeSize, catalogNodeCount, [[catalogStartBlock, catalogNodeCount]]).copy(vh, 272);
  // attributes/startup forks stay zero
  vh.copy(data, 1024);

  // Keep the alternate volume header at the end of the volume for realism.
  vh.copy(data, HFX_SIZE - 1024);

  return {
    data,
    blockSize,
    totalBlocks,
    signature,
    usedBlocks: [...usedBlocksSet].sort((a, b) => a - b),
    freeBlocks: totalBlocks - usedBlocksSet.size,
    catalogNodeCount,
    catalogStartBlock,
    extentsStartBlock,
    helloStartBlock,
    fragmentedBlocks,
    notesStartBlock,
    symlinkTargetBlock,
    caseFileBlock
  };
}

export function hfsPlusFixtureReader(data: Buffer): PartitionReader {
  return {
    size: data.length,
    read: (offset: number, length: number) => data.subarray(offset, offset + length)
  };
}
