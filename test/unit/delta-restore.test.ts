import { describe, expect, it } from 'vitest';
import {
  blockDigest,
  compareDeltaBlock,
  parseRestoreDeltaMode,
  shouldWriteBlock,
  summarizeDeltaDecisions
} from '../../src/main/imaging/delta-restore';

const digest = (s: string): Buffer => Buffer.from(s);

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
