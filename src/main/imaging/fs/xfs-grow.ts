import { PartitionReader } from '../image-browse';
import {
  XfsAllocRecord,
  XfsSuperblock,
  parseXfsAllocBtreeBlock,
  parseXfsSuperblock,
  readXfsAgf,
  readXfsAgi,
  updateXfsCrc,
  xfsAgBaseByte,
  xfsAgLength,
  xfsAllocBtreeHeaderSize
} from './xfs';

/**
 * Offline XFS grow-on-restore planner.
 *
 * Supports growing a filesystem by extending its *last* allocation group,
 * without adding new allocation groups. The generated patch regions update:
 *   - the last AG's single-leaf free-space btrees (bnobt and cntbt),
 *   - the last AG's AGF and AGI (length, free counters, checksums),
 *   - the primary and all secondary superblocks (dblocks, fdblocks, CRC).
 *
 * Conservative restrictions (throws `XfsGrowUnsupportedError`):
 *   - the target size must stay within the existing allocation groups,
 *   - both free-space btrees of the last AG must be single-block roots with
 *     enough free slots for the new record,
 *   - realtime volumes, unknown features and multi-level btrees are refused.
 * Any refusal is reported by the caller as a warning; the restored partition
 * keeps its old filesystem size and remains usable.
 */

export class XfsGrowUnsupportedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'XfsGrowUnsupportedError';
  }
}

export interface XfsGrowRegion {
  relativeOffset: number;
  data: Buffer;
}

export interface XfsGrowPlan {
  /** Filesystem data blocks after the grow. */
  newDblocks: number;
  /** Blocks added to the last allocation group. */
  addedBlocks: number;
  /** Number of filesystem blocks that the grown filesystem advertises. */
  newTotalSectors: number;
  /** True when the new free extent was merged with an existing trailing extent. */
  merged: boolean;
  lastAgno: number;
  regions: XfsGrowRegion[];
}

function growError(message: string): XfsGrowUnsupportedError {
  return new XfsGrowUnsupportedError(message);
}

function readExact(reader: PartitionReader, offset: number, length: number, what: string): Buffer {
  if (offset < 0 || length < 0 || offset + length > reader.size) {
    throw growError(`${what} lies outside the partition`);
  }
  const data = reader.read(offset, length);
  if (!data || data.length !== length) throw growError(`${what} could not be read`);
  return data;
}

function recordsEqual(a: XfsAllocRecord[], b: XfsAllocRecord[]): boolean {
  if (a.length !== b.length) return false;
  const sortedB = [...b].sort((x, y) => x.start - y.start || x.count - y.count);
  const sortedA = [...a].sort((x, y) => x.start - y.start || x.count - y.count);
  for (let i = 0; i < sortedA.length; i++) {
    if (sortedA[i].start !== sortedB[i].start || sortedA[i].count !== sortedB[i].count) return false;
  }
  return true;
}

function encodeAllocRecords(block: Buffer, headerSize: number, records: XfsAllocRecord[]): void {
  block.writeUInt16BE(records.length, 6);
  for (let i = 0; i < records.length; i++) {
    const offset = headerSize + i * 8;
    block.writeUInt32BE(records[i].start, offset);
    block.writeUInt32BE(records[i].count, offset + 4);
  }
}

/**
 * Compute the byte regions to write after the partition data has been
 * restored in order to grow the XFS filesystem to `newTotalSectors`
 * (512-byte sectors, typically target partition size / 512).
 */
export function planXfsGrow(reader: PartitionReader, newTotalSectors: number): XfsGrowPlan {
  if (!Number.isSafeInteger(newTotalSectors) || newTotalSectors <= 0) {
    throw growError(`invalid target size (${newTotalSectors} sectors)`);
  }
  const sb: XfsSuperblock = parseXfsSuperblock(reader);
  const totalBytes = newTotalSectors * 512;
  if (!Number.isSafeInteger(totalBytes)) throw growError('target size is too large');
  const newDblocks = Math.floor(totalBytes / sb.blocksize);
  if (newDblocks <= sb.dblocks) {
    throw growError(
      `new partition size does not grow the filesystem (${newDblocks} <= ${sb.dblocks} filesystem blocks)`
    );
  }
  const maxBlocksWithSameAgs = sb.agcount * sb.agblocks;
  if (newDblocks > maxBlocksWithSameAgs) {
    throw growError(`growing into a new allocation group is not supported (${newDblocks} > ${maxBlocksWithSameAgs} blocks)`);
  }
  const addedBlocks = newDblocks - sb.dblocks;
  const lastAgno = sb.agcount - 1;
  const oldAgLength = xfsAgLength(sb, lastAgno);
  const newAgLength = oldAgLength + addedBlocks;
  if (newAgLength > sb.agblocks) {
    throw growError('the last allocation group would exceed the maximum AG size');
  }

  const agBase = xfsAgBaseByte(sb, lastAgno);
  const { agf, raw: agfSector } = readXfsAgf(reader, sb, lastAgno);
  const { raw: agiSector } = readXfsAgi(reader, sb, lastAgno);
  if (agf.bnoLevel !== 1 || agf.cntLevel !== 1) {
    throw growError('free-space btree has multiple levels; offline grow only supports single-block roots');
  }
  if (agf.bnoRoot >= oldAgLength || agf.cntRoot >= oldAgLength) {
    throw growError('free-space btree root lies outside the allocation group');
  }
  if (agf.bnoRoot === agf.cntRoot) throw growError('free-space btree roots overlap');

  const bnoBlock = Buffer.from(
    readExact(reader, agBase + agf.bnoRoot * sb.blocksize, sb.blocksize, 'bnobt root block')
  );
  const cntBlock = Buffer.from(
    readExact(reader, agBase + agf.cntRoot * sb.blocksize, sb.blocksize, 'cntbt root block')
  );
  // The headers use 32-bit sibling pointers in both v4 and v5 short-form format.
  const checkRootSiblings = (block: Buffer, what: string): void => {
    if (block.readUInt32BE(8) !== 0xffffffff || block.readUInt32BE(12) !== 0xffffffff) {
      throw growError(`${what} is not a single-block root (it has siblings)`);
    }
  };
  checkRootSiblings(bnoBlock, 'bnobt root');
  checkRootSiblings(cntBlock, 'cntbt root');

  const bnoParsed = parseXfsAllocBtreeBlock(bnoBlock, sb, 'bno', oldAgLength);
  const cntParsed = parseXfsAllocBtreeBlock(cntBlock, sb, 'cnt', oldAgLength);
  if (bnoParsed.level !== 0 || cntParsed.level !== 0) {
    throw growError('free-space btree root is not a leaf');
  }
  const bnoRecords = bnoParsed.records;
  const cntRecords = cntParsed.records;
  if (bnoRecords.length !== cntRecords.length || !recordsEqual(bnoRecords, cntRecords)) {
    throw growError('the by-block and by-size free-space btrees disagree');
  }
  for (let i = 0; i < bnoRecords.length; i++) {
    const rec = bnoRecords[i];
    if (rec.count <= 0 || rec.start + rec.count > oldAgLength) {
      throw growError('free-space extent lies outside the old allocation group');
    }
    if (i > 0 && bnoRecords[i - 1].start + bnoRecords[i - 1].count > rec.start) {
      throw growError('free-space extents overlap or are unsorted');
    }
  }
  for (let i = 1; i < cntRecords.length; i++) {
    const prev = cntRecords[i - 1];
    const cur = cntRecords[i];
    if (prev.count > cur.count || (prev.count === cur.count && prev.start >= cur.start)) {
      throw growError('by-size free-space btree records are out of order');
    }
  }
  const freeSum = bnoRecords.reduce((sum, r) => sum + r.count, 0);
  const longest = cntRecords.length > 0 ? cntRecords[cntRecords.length - 1].count : 0;
  if (freeSum !== agf.freeblks || longest !== agf.longest) {
    throw growError('AGF free-space counters do not match the free-space btrees');
  }

  // Extend the free extent that touches the old end of the AG, or add a new one.
  const newBno: XfsAllocRecord[] = bnoRecords.map((record) => ({ ...record }));
  let merged = false;
  const trailingIndex = newBno.findIndex((record) => record.start + record.count === oldAgLength);
  if (trailingIndex >= 0) {
    newBno[trailingIndex].count += addedBlocks;
    merged = true;
  } else {
    newBno.push({ start: oldAgLength, count: addedBlocks });
  }
  const newCnt: XfsAllocRecord[] = [...newBno]
    .map((record) => ({ ...record }))
    .sort((a, b) => a.count - b.count || a.start - b.start);
  if (newBno.length > bnoParsed.maxrecs) {
    throw growError('by-block free-space btree leaf is full; offline grow cannot split it');
  }
  if (newCnt.length > cntParsed.maxrecs) {
    throw growError('by-size free-space btree leaf is full; offline grow cannot split it');
  }
  const newBnoSum = newBno.reduce((sum, r) => sum + r.count, 0);
  const newLongest = newCnt.length > 0 ? newCnt[newCnt.length - 1].count : 0;
  if (newBnoSum !== agf.freeblks + addedBlocks) {
    throw growError('internal error: free-space count mismatch after grow');
  }

  const bnoHeaderSize = xfsAllocBtreeHeaderSize(sb.hasCrc);
  encodeAllocRecords(bnoBlock, bnoHeaderSize, newBno);
  encodeAllocRecords(cntBlock, bnoHeaderSize, newCnt);
  if (sb.hasCrc) {
    updateXfsCrc(bnoBlock, 52);
    updateXfsCrc(cntBlock, 52);
  }

  // Updated AGF and AGI sectors.
  const newAgf = Buffer.from(agfSector);
  newAgf.writeUInt32BE(newAgLength, 12);
  newAgf.writeUInt32BE(agf.freeblks + addedBlocks, 52);
  newAgf.writeUInt32BE(newLongest, 56);
  if (sb.hasCrc) updateXfsCrc(newAgf, 216);
  const newAgi = Buffer.from(agiSector);
  newAgi.writeUInt32BE(newAgLength, 12);
  if (sb.hasCrc) updateXfsCrc(newAgi, 312);

  // Updated primary superblock sector.
  const newSb = Buffer.from(sb.rawSector);
  newSb.writeBigUInt64BE(BigInt(newDblocks), 8);
  const newFdblocks = sb.fdblocks + addedBlocks;
  if (!Number.isSafeInteger(newFdblocks) || newFdblocks > newDblocks) {
    throw growError('free block count would exceed the filesystem size');
  }
  newSb.writeBigUInt64BE(BigInt(newFdblocks), 144);
  if (sb.hasCrc) updateXfsCrc(newSb, 224);

  const regions: XfsGrowRegion[] = [
    { relativeOffset: agBase + agf.bnoRoot * sb.blocksize, data: bnoBlock },
    { relativeOffset: agBase + agf.cntRoot * sb.blocksize, data: cntBlock },
    { relativeOffset: agBase + sb.sectsize, data: newAgf },
    { relativeOffset: agBase + 2 * sb.sectsize, data: newAgi }
  ];
  // Refresh every secondary superblock copy, then the primary last.
  for (let agno = 1; agno < sb.agcount; agno++) {
    const secondaryOffset = xfsAgBaseByte(sb, agno);
    const existing = readExact(reader, secondaryOffset, sb.sectsize, `secondary superblock ${agno}`);
    if (existing.readUInt32BE(0) !== 0x58465342) {
      throw growError(`secondary superblock in allocation group ${agno} is missing or corrupt`);
    }
    regions.push({ relativeOffset: secondaryOffset, data: Buffer.from(newSb) });
  }
  regions.push({ relativeOffset: 0, data: Buffer.from(newSb) });

  return {
    newDblocks,
    addedBlocks,
    newTotalSectors: newDblocks * (sb.blocksize / 512),
    merged,
    lastAgno,
    regions
  };
}
