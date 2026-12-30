import type { PartitionReader } from '../image-browse';
import {
  collectExtInodeBlocks,
  isExtVolume,
  parseExtSuperblock,
  readExtInode,
  type ExtLayout
} from './ext';
import type { ConsistencyIssue, ConsistencyReport } from './ntfs-consistency';

interface ExtGroupInfo {
  blockBitmap: number;
  inodeBitmap: number;
  inodeTable: number;
  flags: number;
  freeInodes: number;
}

/**
 * Allocation-map consistency for ext2/ext3/ext4, the same question the NTFS
 * checker answers: does the bitmap agree with what the inodes claim?
 *
 * The walker tolerates features it does not own (filesystem metadata blocks,
 * reserved inodes, inline data, fast symlinks) and flags only clear
 * contradictions: an inode claiming a block the block bitmap marks free, or
 * two inodes claiming the same block. Allocated blocks not attributed to any
 * inode we parsed remain informational, never a failure.
 */

const MAX_ISSUES = 50;
const BG_INODE_UNINIT = 0x0001;
const BG_BLOCK_UNINIT = 0x0002;

type BlockState = 'free' | 'used' | 'unknown';

function readExact(reader: PartitionReader, offset: number, length: number, what: string): Buffer {
  if (offset < 0 || length < 0 || offset + length > reader.size) {
    throw new Error(`${what} lies outside the partition`);
  }
  const data = reader.read(offset, length);
  if (!data || data.length !== length) throw new Error(`${what} could not be read`);
  return data;
}

function readGroup(reader: PartitionReader, layout: ExtLayout, group: number): ExtGroupInfo {
  const offset = layout.gdtOffset + group * layout.descSize;
  const raw = readExact(reader, offset, layout.descSize, `group ${group} descriptor`);
  if (raw.length < 32) throw new Error(`group ${group} descriptor is truncated`);
  let blockBitmap = raw.readUInt32LE(0x00);
  let inodeBitmap = raw.readUInt32LE(0x04);
  let inodeTable = raw.readUInt32LE(0x08);
  if (layout.descSize >= 64 && raw.length >= 0x2c) {
    blockBitmap += raw.readUInt32LE(0x20) * 4294967296;
    inodeBitmap += raw.readUInt32LE(0x24) * 4294967296;
    inodeTable += raw.readUInt32LE(0x28) * 4294967296;
  }
  let freeInodes = raw.readUInt16LE(0x0e);
  if (layout.descSize >= 64 && raw.length >= 0x30) {
    freeInodes += raw.readUInt16LE(0x2e) * 4294967296;
  }
  return {
    blockBitmap,
    inodeBitmap,
    inodeTable,
    flags: raw.readUInt16LE(0x12),
    freeInodes
  };
}

/**
 * Check an ext2/3/4 volume's allocation map against its inode block maps.
 * Never throws: a volume that cannot be parsed returns a report with
 * `truncated` set, which callers treat as "not checked", never as a pass.
 */
export function checkExtConsistency(reader: PartitionReader): ConsistencyReport {
  const empty = (blockSize: number, totalBlocks: number, truncated?: string): ConsistencyReport => ({
    ok: true,
    filesystem: 'ext',
    clusterSize: blockSize,
    totalClusters: totalBlocks,
    recordsChecked: 0,
    claimedButFree: [],
    doubleClaimed: [],
    unreferencedClusterCount: 0,
    ...(truncated ? { truncated } : {})
  });

  if (!isExtVolume(reader)) {
    return empty(0, 0, 'not an ext2/3/4 volume');
  }
  let layout: ExtLayout;
  try {
    layout = parseExtSuperblock(reader);
  } catch (error) {
    return empty(0, 0, `superblock unreadable: ${error instanceof Error ? error.message : error}`);
  }

  let groups: ExtGroupInfo[];
  try {
    groups = [];
    for (let g = 0; g < layout.groupCount; g++) groups.push(readGroup(reader, layout, g));
  } catch (error) {
    return empty(layout.blockSize, layout.blocksCount, `group descriptors unreadable: ${error instanceof Error ? error.message : error}`);
  }

  const blockBitmaps = new Map<number, Buffer>();
  const inodeBitmaps = new Map<number, Buffer>();
  const readBitmap = (map: Map<number, Buffer>, group: number, block: number, what: string): Buffer => {
    const cached = map.get(group);
    if (cached) return cached;
    if (!Number.isSafeInteger(block) || block < 0 || block >= layout.blocksCount) {
      throw new Error(`${what} block ${block} lies outside the volume`);
    }
    const data = readExact(reader, block * layout.blockSize, layout.blockSize, what);
    map.set(group, data);
    return data;
  };

  const blockState = (block: number): BlockState => {
    if (block < layout.firstDataBlock || block >= layout.blocksCount) return 'unknown';
    const group = Math.floor((block - layout.firstDataBlock) / layout.blocksPerGroup);
    const local = (block - layout.firstDataBlock) % layout.blocksPerGroup;
    const info = groups[group];
    if (!info) return 'unknown';
    if ((info.flags & BG_BLOCK_UNINIT) !== 0) return 'unknown';
    let bitmap: Buffer;
    try {
      bitmap = readBitmap(blockBitmaps, group, info.blockBitmap, `group ${group} block bitmap`);
    } catch {
      return 'unknown';
    }
    return (bitmap[local >> 3] & (1 << (local & 7))) !== 0 ? 'used' : 'free';
  };

  const claimedBy = new Map<number, number>();
  const claimedButFree: ConsistencyIssue[] = [];
  const doubleClaimed: ConsistencyIssue[] = [];
  let claimedButFreeTotal = 0;
  let doubleClaimedTotal = 0;
  const addIssue = (list: ConsistencyIssue[], issue: ConsistencyIssue): void => {
    if (list === claimedButFree) claimedButFreeTotal++;
    else doubleClaimedTotal++;
    if (list.length < MAX_ISSUES) list.push(issue);
  };

  let recordsChecked = 0;
  let skippedInodes = 0;
  try {
    // Load every initialised block bitmap first so an unreadable allocation
    // map produces a truncated report instead of silently skipping findings.
    for (let group = 0; group < layout.groupCount; group++) {
      const info = groups[group];
      if ((info.flags & BG_BLOCK_UNINIT) !== 0) continue;
      readBitmap(blockBitmaps, group, info.blockBitmap, `group ${group} block bitmap`);
    }
    for (let group = 0; group < layout.groupCount; group++) {
      const info = groups[group];
      if ((info.flags & BG_INODE_UNINIT) !== 0) continue;
      const inodeBitmap = readBitmap(
        inodeBitmaps,
        group,
        info.inodeBitmap,
        `group ${group} inode bitmap`
      );
      for (let local = 0; local < layout.inodesPerGroup; local++) {
        if ((inodeBitmap[local >> 3] & (1 << (local & 7))) === 0) continue;
        const inodeNumber = group * layout.inodesPerGroup + local + 1;
        if (inodeNumber > layout.inodesCount) continue;
        let inode;
        try {
          inode = readExtInode(reader, layout, inodeNumber);
        } catch {
          skippedInodes++;
          continue;
        }
        if (inode.mode === 0 || inode.kind === 'other') continue;
        let blocks: number[];
        try {
          blocks = collectExtInodeBlocks(reader, layout, inode);
        } catch {
          skippedInodes++;
          continue;
        }
        if (blocks.length === 0) continue;
        recordsChecked++;
        for (const block of blocks) {
          if (!Number.isSafeInteger(block) || block < 0 || block >= layout.blocksCount) continue;
          const previous = claimedBy.get(block);
          if (previous !== undefined && previous !== inodeNumber) {
            addIssue(doubleClaimed, {
              cluster: block,
              clusterCount: 1,
              recordNumber: inodeNumber,
              label: `also claimed by inode ${previous}`
            });
            continue;
          }
          if (previous === undefined) claimedBy.set(block, inodeNumber);
          if (blockState(block) === 'free') {
            addIssue(claimedButFree, {
              cluster: block,
              clusterCount: 1,
              recordNumber: inodeNumber,
              label: `inode ${inodeNumber}`
            });
          }
        }
      }
    }
  } catch (error) {
    return {
      ...empty(
        layout.blockSize,
        layout.blocksCount,
        `allocation map or inode tables unreadable: ${error instanceof Error ? error.message : error}`
      ),
      recordsChecked,
      skippedInodes
    };
  }

  // Informational: blocks the bitmap marks used that no parsed inode claims.
  // This includes all filesystem metadata and reserved blocks, so it is never
  // a failure by itself.
  let unreferencedClusterCount = 0;
  for (let group = 0; group < layout.groupCount; group++) {
    const info = groups[group];
    if ((info.flags & BG_BLOCK_UNINIT) !== 0) continue;
    let bitmap: Buffer;
    try {
      bitmap = readBitmap(blockBitmaps, group, info.blockBitmap, `group ${group} block bitmap`);
    } catch {
      continue;
    }
    const start = layout.firstDataBlock + group * layout.blocksPerGroup;
    const valid = Math.max(0, Math.min(layout.blocksCount, start + layout.blocksPerGroup) - start);
    for (let local = 0; local < valid; local++) {
      if ((bitmap[local >> 3] & (1 << (local & 7))) === 0) continue;
      if (!claimedBy.has(start + local)) unreferencedClusterCount++;
    }
  }

  return {
    ok: claimedButFreeTotal === 0 && doubleClaimedTotal === 0,
    filesystem: 'ext',
    clusterSize: layout.blockSize,
    totalClusters: layout.blocksCount,
    recordsChecked,
    claimedButFree,
    doubleClaimed,
    ...(claimedButFreeTotal > claimedButFree.length ? { claimedButFreeCapped: true } : {}),
    ...(doubleClaimedTotal > doubleClaimed.length ? { doubleClaimedCapped: true } : {}),
    unreferencedClusterCount,
    ...(skippedInodes > 0 ? { skippedInodes } : {})
  };
}
