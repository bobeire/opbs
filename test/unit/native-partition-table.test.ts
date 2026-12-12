import { describe, it, expect } from 'vitest';
import { loadNative } from '../../src/main/utils/native-loader';

interface TableRegion {
  offset: number | bigint;
  data: Buffer;
}

interface NativeTable {
  buildPartitionTable(
    scheme: string,
    lbaCount: bigint,
    entries: unknown[],
    options?: { diskGuid?: string }
  ): { regions: TableRegion[] };
}

// The builder is native; without a built addon there is nothing to test.
let native: NativeTable | null = null;
try {
  native = loadNative<NativeTable>();
} catch {
  native = null;
}

const MiB = 1024 * 1024;

describe.skipIf(!native)('native partition-table builder', () => {
  it('writes a protective MBR and a GPT header', () => {
    const lbaCount = BigInt((100 * MiB) / 512);
    const table = native!.buildPartitionTable('gpt', lbaCount, [
      {
        offset: 1 * MiB,
        size: 10 * MiB,
        typeGuid: 'ebd0a0a2-b9e5-4433-87c0-68b6b72699c7',
        name: 'Data'
      }
    ]);

    const byOffset = new Map(table.regions.map((region) => [Number(region.offset), region.data]));
    // Protective MBR: one 0xEE entry plus the boot signature.
    const mbr = byOffset.get(0)!;
    expect(mbr).toBeDefined();
    expect(mbr.readUInt16LE(510)).toBe(0xaa55);
    expect(mbr[446 + 4]).toBe(0xee);
    // Primary GPT header at LBA 1.
    const header = byOffset.get(512)!;
    expect(header.toString('ascii', 0, 8)).toBe('EFI PART');
  });

  it('writes an MBR table', () => {
    const table = native!.buildPartitionTable('mbr', BigInt((100 * MiB) / 512), [
      { offset: 1 * MiB, size: 10 * MiB, mbrType: 0x07, bootable: true }
    ]);

    const mbr = table.regions.find((region) => Number(region.offset) === 0)!.data;
    expect(mbr.readUInt16LE(510)).toBe(0xaa55);
    expect(mbr[446]).toBe(0x80); // bootable flag
    expect(mbr[446 + 4]).toBe(0x07); // partition type
  });
});
