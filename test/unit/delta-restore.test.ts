import { describe, expect, it } from 'vitest';
import {
  blockDigest,
  compareDeltaBlock,
  isBlockFreeInBothNtfs,
  isNtfsClusterFree,
  isNtfsRangeFree,
  parseRestoreDeltaMode,
  shouldWriteBlock,
  summarizeDeltaDecisions,
  type NtfsBitmapView
} from '../../src/main/imaging/delta-restore';

const digest = (s: string): Buffer => Buffer.from(s);

/** 64 clusters of 4 KiB; clusters listed in `free` are marked free (bit 0). */
function bitmap(free: number[]): NtfsBitmapView {
  const bitmapBytes = Buffer.alloc(8, 0xff);
  for (const cluster of free) bitmapBytes[cluster >> 3] &= ~(1 << (cluster & 7));
  return { clusterSize: 4096, totalClusters: 64, bitmapBytes };
}

describe('destination-delta restore decisions', () => {
  it('parses full/exact/ntfs modes and defaults to full', () => {
    expect(parseRestoreDeltaMode('exact')).toBe('delta-exact');
    expect(parseRestoreDeltaMode('delta-ntfs')).toBe('delta-ntfs');
    expect(parseRestoreDeltaMode('ntfs')).toBe('delta-ntfs');
    expect(parseRestoreDeltaMode('garbage')).toBe('full');
    expect(parseRestoreDeltaMode(undefined)).toBe('full');
  });

  it('writes only differing blocks in delta modes and skips equal blocks', () => {
    const same = { imageDigest: digest('abc'), targetDigest: digest('abc') };
    const changed = { imageDigest: digest('abc'), targetDigest: digest('xyz') };
    const missing = { imageDigest: digest('abc'), targetDigest: null };
    expect(shouldWriteBlock('full', same)).toBe(true);
    expect(shouldWriteBlock('delta-exact', same)).toBe(false);
    expect(shouldWriteBlock('delta-exact', changed)).toBe(true);
    expect(shouldWriteBlock('delta-exact', missing)).toBe(true);
    expect(shouldWriteBlock('delta-ntfs', changed)).toBe(true);
  });

  it('skips clusters free in both filesystems only for delta-ntfs', () => {
    const freeBoth = { imageDigest: digest('abc'), targetDigest: digest('abc'), freeInBoth: true };
    expect(shouldWriteBlock('delta-exact', freeBoth)).toBe(false);
    expect(shouldWriteBlock('delta-ntfs', freeBoth)).toBe(false);
    expect(shouldWriteBlock('delta-ntfs', { imageDigest: digest('abc'), targetDigest: digest('abc'), freeInBoth: false })).toBe(
      false
    );
    expect(shouldWriteBlock('delta-ntfs', { imageDigest: digest('abc'), targetDigest: digest('xyz'), freeInBoth: true })).toBe(
      false
    );
    // Free in both is enough to skip: no target digest is needed.
    expect(shouldWriteBlock('delta-ntfs', { imageDigest: digest('abc'), targetDigest: null, freeInBoth: true })).toBe(false);
  });

  it('reads NTFS $Bitmap allocation bits and range freeness', () => {
    const map = bitmap([40, 41, 42, 43, 44, 45, 46, 47]);
    expect(isNtfsClusterFree(map, 39)).toBe(false);
    expect(isNtfsClusterFree(map, 40)).toBe(true);
    expect(isNtfsClusterFree(map, 47)).toBe(true);
    expect(isNtfsClusterFree(map, 48)).toBe(false);
    expect(isNtfsClusterFree(map, 64)).toBe(false);
    expect(isNtfsClusterFree(map, -1)).toBe(false);
    // A 16 KiB range aligned to four clusters starting at 40 is free...
    expect(isNtfsRangeFree(map, 40 * 4096, 16384)).toBe(true);
    expect(isNtfsRangeFree(map, 44 * 4096, 16384)).toBe(true);
    // ...but ranges touching any allocated cluster are not.
    expect(isNtfsRangeFree(map, 39 * 4096, 16384)).toBe(false);
    expect(isNtfsRangeFree(map, 47 * 4096, 16384)).toBe(false);
    expect(isNtfsRangeFree(map, 0, 0)).toBe(false);
  });

  it('requires the range to be free in both the image and target bitmaps', () => {
    const image = bitmap([40, 41, 42, 43, 44, 45, 46, 47]);
    const target = bitmap([40, 41, 42, 43, 48, 49, 50, 51]);
    // Block 10 (clusters 40..43) is free in both.
    expect(isBlockFreeInBothNtfs(image, target, 10 * 16384, 16384)).toBe(true);
    // Block 11 (clusters 44..47): free in the image, allocated on the target.
    expect(isBlockFreeInBothNtfs(image, target, 11 * 16384, 16384)).toBe(false);
    // Block 12 (clusters 48..51): free on the target, allocated in the image.
    expect(isBlockFreeInBothNtfs(image, target, 12 * 16384, 16384)).toBe(false);
    // Block 0 is allocated in both.
    expect(isBlockFreeInBothNtfs(image, target, 0, 16384)).toBe(false);
    // Missing bitmap metadata never skips a block.
    expect(isBlockFreeInBothNtfs(null, target, 10 * 16384, 16384)).toBe(false);
    expect(isBlockFreeInBothNtfs(image, null, 10 * 16384, 16384)).toBe(false);
  });

  it('hashes/compares raw blocks for destination-delta decisions', () => {
    const a = Buffer.alloc(65536, 1);
    const b = Buffer.alloc(65536, 2);
    expect(blockDigest(a).equals(blockDigest(Buffer.from(a)))).toBe(true);
    expect(blockDigest(a).equals(blockDigest(b))).toBe(false);
    const same = compareDeltaBlock(a, Buffer.from(a));
    expect(shouldWriteBlock('delta-exact', same)).toBe(false);
    const changed = compareDeltaBlock(a, b);
    expect(shouldWriteBlock('delta-exact', changed)).toBe(true);
    const missing = compareDeltaBlock(a, null);
    expect(missing.targetDigest).toBeNull();
    expect(shouldWriteBlock('delta-exact', missing)).toBe(true);
    expect(shouldWriteBlock('delta-ntfs', compareDeltaBlock(a, b, true))).toBe(false);
  });

  it('summarizes written and skipped blocks', () => {
    expect(summarizeDeltaDecisions('delta-exact', [true, false, true])).toEqual({
      mode: 'delta-exact',
      totalBlocks: 3,
      writtenBlocks: 2,
      skippedBlocks: 1
    });
  });
});
