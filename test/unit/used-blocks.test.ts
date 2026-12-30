import { describe, it, expect } from 'vitest';
import { PartitionReader } from '../../src/main/imaging/image-browse';
import { readUsedBlockIndexes } from '../../src/main/imaging/fs/used-blocks';
import { buildCanonicalNtfsVolumeData, GR_CLUSTER, GR_MFT_LCN } from '../helpers/ntfs-resize-fixture';
import { buildFileRecord, FILE_RECORD, standardInfo, fileNameAttr } from '../helpers/ntfs-fixture';

/** Expose raw NTFS volume bytes as a PartitionReader for the block scanner. */
function readerOf(buf: Buffer): PartitionReader {
  return {
    size: buf.length,
    read: (offset: number, length: number) => buf.subarray(offset, offset + length)
  } as PartitionReader;
}

/**
 * Minimal ext2/3/4 volume: 1 KiB filesystem blocks, one block group whose
 * block bitmap sits at filesystem block 5, with `allocated` blocks marked.
 */
function buildExt4VolumeData(allocated: number[]): Buffer {
  const FS_BLOCK = 1024;
  const BLOCKS = 8192; // 8 MiB
  const buf = Buffer.alloc(BLOCKS * FS_BLOCK);
  const sb = 1024;
  buf.writeUInt32LE(128, sb + 0x00); // s_inodes_count
  buf.writeUInt32LE(BLOCKS, sb + 0x04); // s_blocks_count_lo
  buf.writeUInt32LE(0, sb + 0x18); // s_log_block_size => 1 KiB
  buf.writeUInt32LE(BLOCKS, sb + 0x20); // s_blocks_per_group
  buf.writeUInt32LE(128, sb + 0x28); // s_inodes_per_group
  buf.writeUInt16LE(0xef53, sb + 0x38); // s_magic
  buf.writeUInt16LE(256, sb + 0x58); // s_inode_size
  const gd = 2 * FS_BLOCK; // descriptor table at filesystem block 2
  buf.writeUInt32LE(5, gd + 0x00); // bg_block_bitmap_lo
  const bitmap = 5 * FS_BLOCK;
  for (const block of allocated) {
    buf[bitmap + (block >> 3)] |= 1 << (block & 7);
  }
  return buf;
}

const TOTAL_CLUSTERS = 64;

describe('readUsedBlockIndexes', () => {
  it('marks exactly the $Bitmap-allocated clusters as used (block == cluster)', () => {
    const reader = readerOf(buildCanonicalNtfsVolumeData());
    const used = readUsedBlockIndexes(reader, TOTAL_CLUSTERS * GR_CLUSTER, GR_CLUSTER);
    expect(used).not.toBeNull();
    // The canonical fixture marks clusters 0..15 in use.
    expect(Array.from(used!.values()).sort((a, b) => a - b)).toEqual(
      Array.from({ length: 16 }, (_, i) => i)
    );
  });

  it('maps cluster ranges across larger blocks (block > cluster)', () => {
    const reader = readerOf(buildCanonicalNtfsVolumeData());
    const used = readUsedBlockIndexes(reader, TOTAL_CLUSTERS * GR_CLUSTER, 4 * GR_CLUSTER);
    expect(used).not.toBeNull();
    // 4-cluster blocks: blocks 0..3 cover clusters 0..15 (all used).
    expect(Array.from(used!.values()).sort((a, b) => a - b)).toEqual([0, 1, 2, 3]);
  });

  it('ignores padding beyond the volume end', () => {
    const reader = readerOf(buildCanonicalNtfsVolumeData());
    const used = readUsedBlockIndexes(reader, (TOTAL_CLUSTERS + 6) * GR_CLUSTER, GR_CLUSTER);
    expect(used!.has(64)).toBe(false);
    expect(used!.has(69)).toBe(false);
    expect(used!.size).toBe(16);
  });

  it('respects a partition that is smaller than the full volume', () => {
    const reader = readerOf(buildCanonicalNtfsVolumeData());
    const used = readUsedBlockIndexes(reader, 8 * GR_CLUSTER, GR_CLUSTER);
    expect(Array.from(used!.values()).sort((a, b) => a - b)).toEqual(
      Array.from({ length: 8 }, (_, i) => i)
    );
  });

  it('returns null for a non-NTFS volume', () => {
    const nonNtfs = Buffer.alloc(GR_CLUSTER);
    nonNtfs.write('FAT32   ', 3, 'ascii');
    const reader = readerOf(nonNtfs);
    expect(readUsedBlockIndexes(reader, GR_CLUSTER, GR_CLUSTER)).toBeNull();
  });

  it('reads ext4 allocation from the group block bitmap', () => {
    const MiB = 1024 * 1024;
    const reader = readerOf(buildExt4VolumeData([0, 1, 2, 100, 2047, 2048]));
    const used = readUsedBlockIndexes(reader, 8 * MiB, MiB);
    expect(used).not.toBeNull();
    // Allocated 1 KiB blocks run to 2048, which starts at 2 MiB: image blocks
    // 0, 1 and 2 are touched, nothing above.
    expect(Array.from(used!).sort((a, b) => a - b)).toEqual([0, 1, 2]);
  });

  it('reads 64-bit ext4 group descriptors (s_desc_size at 0xFE, s_blocks_count_hi at 0x150)', () => {
    const FS_BLOCK = 1024;
    const BLOCKS = 8192; // 8 MiB, two 4096-block groups
    const buf = Buffer.alloc(BLOCKS * FS_BLOCK);
    const sb = 1024;
    buf.writeUInt32LE(BLOCKS, sb + 0x04);
    buf.writeUInt32LE(1, sb + 0x14); // s_first_data_block
    buf.writeUInt32LE(0, sb + 0x18); // 1 KiB blocks
    buf.writeUInt32LE(4096, sb + 0x20); // blocks per group
    buf.writeUInt32LE(4096, sb + 0x28);
    buf.writeUInt16LE(0xef53, sb + 0x38);
    buf.writeUInt32LE(0x80, sb + 0x60); // INCOMPAT_64BIT
    buf.writeUInt16LE(64, sb + 0xfe); // s_desc_size
    buf.writeUInt32LE(7, sb + 0x104); // s_first_meta_bg - not blocks_count_hi
    buf.writeUInt32LE(0, sb + 0x150); // s_blocks_count_hi
    const gdt = 2 * FS_BLOCK;
    buf.writeUInt32LE(5, gdt + 0x00); // group 0 block bitmap
    buf.writeUInt32LE(100, gdt + 64 + 0x00); // group 1 block bitmap (64-byte stride)
    buf[5 * FS_BLOCK + (2048 >> 3)] |= 1 << (2048 & 7); // group 0: block 2048
    buf[100 * FS_BLOCK + (7 >> 3)] |= 1 << (7 & 7); // group 1: relative 7 -> block 4103

    const used = readUsedBlockIndexes(readerOf(buf), BLOCKS * FS_BLOCK, FS_BLOCK);
    expect(used).not.toBeNull();
    expect(Array.from(used!).sort((a, b) => a - b)).toEqual([2048, 4103]);
  });

  it('returns null for ext4 volumes using META_BG or bigalloc', () => {
    const metaBg = buildExt4VolumeData([0, 1]);
    metaBg.writeUInt32LE(0x10, 1024 + 0x60);
    expect(readUsedBlockIndexes(readerOf(metaBg), 8 * 1024 * 1024, 1024 * 1024)).toBeNull();

    const bigalloc = buildExt4VolumeData([0, 1]);
    bigalloc.writeUInt32LE(0x200, 1024 + 0x64);
    expect(readUsedBlockIndexes(readerOf(bigalloc), 8 * 1024 * 1024, 1024 * 1024)).toBeNull();
  });

  it('treats an ext4 group with an uninitialized bitmap as fully used', () => {
    const MiB = 1024 * 1024;
    const volume = buildExt4VolumeData([0]);
    volume.writeUInt16LE(0x0004, 2 * 1024 + 0x12); // EXT4_BG_BLOCK_UNINIT
    const used = readUsedBlockIndexes(readerOf(volume), 8 * MiB, MiB);
    expect(used).not.toBeNull();
    expect(used!.size).toBe(8); // the whole 8 MiB partition
  });

  it('returns null when the $Bitmap cannot be resolved', () => {
    // A volume whose record 6 does not parse (no MFT) must fall back to full scan.
    const notAnMft = Buffer.alloc(64 * GR_CLUSTER);
    notAnMft.write('NTFS    ', 3, 'ascii');
    notAnMft.writeUInt16LE(512, 0x0b);
    notAnMft.writeUInt8(8, 0x0d);
    notAnMft.writeBigUInt64LE(BigInt(64 * 8), 0x28);
    notAnMft.writeBigUInt64LE(70n, 0x30);
    notAnMft.writeBigUInt64LE(71n, 0x38);
    notAnMft.writeInt8(-10, 0x40);
    expect(readUsedBlockIndexes(readerOf(notAnMft), 64 * GR_CLUSTER, GR_CLUSTER)).toBeNull();
  });

  it('treats bits past a truncated $Bitmap as allocated', () => {
    // $Bitmap realSize covers only 16 clusters (2 bytes) while the boot
    // sector claims 64 — clusters 16+ have no bitmap byte and must be
    // captured, not treated as free (browsing would hit "No block N").
    const totalClusters = 64;
    const buf = Buffer.alloc(totalClusters * GR_CLUSTER);
    const mftBase = GR_MFT_LCN * GR_CLUSTER;
    const rec0 = buildFileRecord(0, {
      inUse: true,
      attrs: [
        { type: 0x10, nonResident: false, resident: standardInfo(1000) },
        { type: 0x30, nonResident: false, resident: fileNameAttr(5, '$MFT', 1) },
        { type: 0x80, nonResident: true, runs: [{ startLcn: GR_MFT_LCN, runLength: 12 }], realSize: 12 * GR_CLUSTER }
      ]
    });
    rec0.copy(buf, mftBase);
    // realSize=2 → 16 clusters covered by $Bitmap; volume has 64.
    const rec6 = buildFileRecord(6, {
      inUse: true,
      attrs: [
        { type: 0x10, nonResident: false, resident: standardInfo(3000) },
        { type: 0x30, nonResident: false, resident: fileNameAttr(5, '$Bitmap', 1) },
        {
          type: 0x80,
          nonResident: true,
          runs: [{ startLcn: 3, runLength: 1 }],
          realSize: 2
        }
      ]
    });
    rec6.copy(buf, mftBase + 6 * FILE_RECORD);
    buf.write('NTFS    ', 3, 'ascii');
    buf.writeUInt16LE(512, 0x0b);
    buf.writeUInt8(8, 0x0d);
    buf.writeUInt8(0xf8, 0x15);
    buf.writeBigUInt64LE(BigInt(totalClusters * 8), 0x28);
    buf.writeBigUInt64LE(BigInt(GR_MFT_LCN), 0x30);
    buf.writeBigUInt64LE(BigInt(GR_MFT_LCN + 1), 0x38);
    buf.writeInt8(-10, 0x40);
    // $Bitmap content: first byte marks clusters 0..7 used; clusters 16+
    // fall past the 2-byte $Bitmap entirely.
    const bmBase = 3 * GR_CLUSTER;
    buf[bmBase] = 0xff;

    const used = readUsedBlockIndexes(readerOf(buf), totalClusters * GR_CLUSTER, GR_CLUSTER);
    expect(used).not.toBeNull();
    expect(used!.has(0)).toBe(true);
    // past $Bitmap coverage → treated allocated
    expect(used!.has(16)).toBe(true);
    expect(used!.has(32)).toBe(true);
    // beyond the boot-sector volume size → still unused
    expect(used!.has(64)).toBe(false);
  });
});
