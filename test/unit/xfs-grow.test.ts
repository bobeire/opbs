import { describe, it, expect } from 'vitest';
import { planXfsGrow, XfsGrowUnsupportedError } from '../../src/main/imaging/fs/xfs-grow';
import {
  collectXfsFreeExtents,
  parseXfsAllocBtreeBlock,
  parseXfsSuperblock,
  readXfsAgf,
  readXfsAgi,
  readXfsDirectory,
  readXfsFileData,
  readXfsInode
} from '../../src/main/imaging/fs/xfs';
import { buildXfsFixture, XFS_HELLO, type XfsFixture } from '../helpers/xfs-fixture';
import { extReader } from '../helpers/ext-fixture';

const readerOf = (data: Buffer) => extReader(data);

function applyGrow(fx: XfsFixture, regions: Array<{ relativeOffset: number; data: Buffer }>, newSize: number): Buffer {
  const out = Buffer.alloc(newSize);
  fx.data.copy(out, 0);
  for (const region of regions) {
    region.data.copy(out, region.relativeOffset);
  }
  return out;
}

describe('XFS offline grow planner', () => {
  it('extends the last AG and merges with a trailing free extent', () => {
    const fx = buildXfsFixture({ agblocks: 100, lastAgLength: 64 });
    expect(fx.geometry.dblocks).toBe(164);
    const reader = readerOf(fx.data);
    const sb = parseXfsSuperblock(reader);
    expect(sb).toMatchObject({ agblocks: 100, agcount: 2, dblocks: 164 });

    // Grow the last AG from 64 to 80 blocks (+16 blocks).
    const newDblocks = 180;
    const newTotalSectors = newDblocks * (fx.blocksize / 512);
    const plan = planXfsGrow(reader, newTotalSectors);
    expect(plan).toMatchObject({
      newDblocks,
      addedBlocks: 16,
      newTotalSectors,
      merged: true,
      lastAgno: 1
    });
    expect(plan.regions.map((r) => r.relativeOffset).sort((a, b) => a - b)).toEqual([
      0,
      fx.agblocks * fx.blocksize,
      fx.agblocks * fx.blocksize + 512,
      fx.agblocks * fx.blocksize + 1024,
      fx.agblocks * fx.blocksize + fx.blocksize,
      fx.agblocks * fx.blocksize + 2 * fx.blocksize
    ]);

    // Write the regions over a copy padded to the new size and re-read everything.
    const grown = applyGrow(fx, plan.regions, newDblocks * fx.blocksize);
    const grownReader = readerOf(grown);
    const grownSb = parseXfsSuperblock(grownReader);
    expect(grownSb).toMatchObject({ dblocks: newDblocks, agblocks: 100, agcount: 2 });
    expect(grownSb.fdblocks).toBe(sb.fdblocks + 16);

    const agf1 = readXfsAgf(grownReader, grownSb, 1).agf;
    expect(agf1).toMatchObject({ seqno: 1, length: 80, freeblks: 76, longest: 76, bnoLevel: 1, cntLevel: 1 });
    expect(readXfsAgi(grownReader, grownSb, 1).agi.length).toBe(80);

    // The trailing extent [4, 60] became [4, 76].
    const free = collectXfsFreeExtents(grownReader, grownSb);
    expect(free).toEqual([
      { start: 6, count: 4 },
      { start: 14, count: 1 },
      { start: 33, count: 67 },
      { start: 4, count: 76 }
    ]);
    // cntbt has the merged record too.
    const cntBlock = grown.subarray(
      fx.agblocks * fx.blocksize + 2 * fx.blocksize,
      fx.agblocks * fx.blocksize + 3 * fx.blocksize
    );
    expect(parseXfsAllocBtreeBlock(cntBlock, grownSb, 'cnt', 80).records).toEqual([{ start: 4, count: 76 }]);

    // All existing files remain readable after the grow.
    const root = readXfsInode(grownReader, grownSb, grownSb.rootino);
    expect(readXfsDirectory(grownReader, grownSb, root).some((e) => e.name === 'hello.txt')).toBe(true);
    const hello = readXfsInode(grownReader, grownSb, fx.inodes['hello.txt']);
    expect(readXfsFileData(grownReader, grownSb, hello).equals(XFS_HELLO)).toBe(true);
  });

  it('inserts a separate free extent when no free extent touches the old AG end', () => {
    const fx = buildXfsFixture({ agblocks: 100, lastAgLength: 64, lastAgEndUsed: true });
    const reader = readerOf(fx.data);
    // Old last AG free space is [4, 59] (blocks 4..62; block 63 is used).
    expect(collectXfsFreeExtents(reader, parseXfsSuperblock(reader))).toContainEqual({ start: 4, count: 59 });

    const plan = planXfsGrow(reader, 180 * (fx.blocksize / 512));
    expect(plan.merged).toBe(false);
    expect(plan.addedBlocks).toBe(16);
    const grown = applyGrow(fx, plan.regions, 180 * fx.blocksize);
    const grownReader = readerOf(grown);
    const sb = parseXfsSuperblock(grownReader);
    const agf = readXfsAgf(grownReader, sb, 1).agf;
    expect(agf).toMatchObject({ length: 80, freeblks: 75, longest: 59 });
    const free = collectXfsFreeExtents(grownReader, sb);
    expect(free.slice(3)).toEqual([
      { start: 4, count: 59 },
      { start: 64, count: 16 }
    ]);
    const cntBlock = grown.subarray(100 * 4096 + 2 * 4096, 100 * 4096 + 3 * 4096);
    expect(parseXfsAllocBtreeBlock(cntBlock, sb, 'cnt', 80).records).toEqual([
      { start: 64, count: 16 },
      { start: 4, count: 59 }
    ]);
    // Secondary superblock in AG1 carries the new geometry too.
    expect(grown.subarray(100 * 4096, 100 * 4096 + 512).equals(grown.subarray(0, 512))).toBe(true);
  });

  it('also grows v4 (non-CRC) filesystems', () => {
    const fx = buildXfsFixture({ crc: false, agblocks: 100, lastAgLength: 64 });
    const plan = planXfsGrow(readerOf(fx.data), 180 * (fx.blocksize / 512));
    expect(plan).toMatchObject({ newDblocks: 180, addedBlocks: 16, merged: true });
    const grown = applyGrow(fx, plan.regions, 180 * fx.blocksize);
    const reader = readerOf(grown);
    const sb = parseXfsSuperblock(reader);
    expect(sb).toMatchObject({ version: 4, hasCrc: false, dblocks: 180 });
    expect(readXfsAgf(reader, sb, 1).agf).toMatchObject({ length: 80, freeblks: 76, longest: 76 });
    expect(collectXfsFreeExtents(reader, sb)[3]).toEqual({ start: 4, count: 76 });
  });

  it('refuses shrinking, new allocation groups, multi-level trees, full leaves and bad sizes', () => {
    const fx = buildXfsFixture({ agblocks: 100, lastAgLength: 64 });
    const reader = readerOf(fx.data);

    // Not growing.
    expect(() => planXfsGrow(reader, 164 * (fx.blocksize / 512))).toThrow(XfsGrowUnsupportedError);
    expect(() => planXfsGrow(reader, 164 * (fx.blocksize / 512))).toThrow(/does not grow/);
    expect(() => planXfsGrow(reader, 150 * (fx.blocksize / 512))).toThrow(/does not grow/);
    expect(() => planXfsGrow(reader, 0)).toThrow(XfsGrowUnsupportedError);

    // Growing into a new AG (2 * 100 = 200 blocks max with the same AGs).
    expect(() => planXfsGrow(reader, 201 * (fx.blocksize / 512))).toThrow(/new allocation group/);

    // Multi-level free-space btree.
    const multi = buildXfsFixture({ agblocks: 100, lastAgLength: 64, lastAgMultiLevel: true });
    expect(() => planXfsGrow(readerOf(multi.data), 180 * (fx.blocksize / 512))).toThrow(/multiple levels/);

    // Full single-block free-space btree leaf: last AG has 505 one-block free
    // extents, which is the v5 maximum for a 4096-byte block.
    const full = buildXfsFixture({
      agblocks: 1030,
      lastAgLength: 1015,
      lastAgAlternatingUsed: true
    });
    const fullReader = readerOf(full.data);
    const fullSb = parseXfsSuperblock(fullReader);
    expect(fullSb).toMatchObject({ agblocks: 1030, agcount: 2, dblocks: 2045 });
    const lastAgFree = collectXfsFreeExtents(fullReader, fullSb).slice(3);
    expect(lastAgFree).toHaveLength(505);
    expect(lastAgFree[0]).toEqual({ start: 5, count: 1 });
    expect(lastAgFree[504]).toEqual({ start: 1013, count: 1 });
    const fullTarget = (full.geometry.dblocks + 1) * (full.blocksize / 512);
    expect(() => planXfsGrow(fullReader, fullTarget)).toThrow(/leaf is full/);

    // Unsupported superblock feature (NEEDSREPAIR) fails the same way.
    const broken = buildXfsFixture({ agblocks: 100, lastAgLength: 64, incompatExtra: 1 << 4 });
    expect(() => planXfsGrow(readerOf(broken.data), 180 * (fx.blocksize / 512))).toThrow(/needing repair/);

    // Corrupt free-space btree checksum blocks the grow.
    const badCrc = Buffer.from(fx.data);
    badCrc[100 * 4096 + 4096 + 60] ^= 0x01;
    expect(() => planXfsGrow(readerOf(badCrc), 180 * (fx.blocksize / 512))).toThrow(/checksum mismatch/);
  });
});
