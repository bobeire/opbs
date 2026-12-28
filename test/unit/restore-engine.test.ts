import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { RestoreEngine, summarizeImage } from '../../src/main/imaging/restore-engine';
import { GPT_BASIC_DATA_GUID, GPT_EFI_SYSTEM_GUID } from '../../src/main/imaging/partition-table';
import { inferMbrTypes, inferTableTypeGuids } from '../../src/main/imaging/fs/file-browse';
import { DiskEnumerator } from '../../src/main/utils/disk-enumerator';
import { launchElevatedJob } from '../../src/main/helper/launcher';
import { encodeHeader, encodePartitionEntry, encodeBlockIndexEntry, encodeBlockFrame, compressBlock, crc32, newImageCipher, deriveImageKey, ImageCipher, IMAGE_VERSION, FLAG_HAS_BLOCK_INDEX, FLAG_INCREMENTAL, HEADER_SIZE, PARTITION_TABLE_ENTRY_SIZE, BLOCK_INDEX_ENTRY_SIZE, PartitionEntryMeta, BlockRecord, ImageHeader, parseHeader, clearImageInfoCache } from '../../src/main/imaging/image-format';
import { buildMrimgxImage } from '../helpers/mrimg-image';
import { buildCanonicalNtfsVolumeData } from '../helpers/ntfs-resize-fixture';
import { VOLUME_FLAG_DIRTY } from '../../src/main/imaging/fs/ntfs';

vi.mock('../../src/main/helper/launcher', () => ({
  launchElevatedJob: vi.fn(() => ({
    promise: Promise.resolve({ ok: true }),
    cancel: vi.fn(),
    onProgress: vi.fn()
  }))
}));

const BLOCK = 4096;

/**
 * A minimal but structurally valid FAT32 boot sector + FAT tables + root
 * directory, sized to fill one 4 KiB image block. Layout: boot @0, FAT1 @512,
 * FAT2 @1024, root directory cluster 2 @1536 (reserved=1, 2 FATs of 1 sector,
 * 512-byte clusters). When `hasEfiDir` the root directory holds an `EFI`
 * subdirectory entry — what makes the partition an ESP.
 */
function fat32Payload(hasEfiDir: boolean): Buffer {
  const b = Buffer.alloc(BLOCK, 0);
  b[0] = 0xeb;
  b[1] = 0x58;
  b[2] = 0x90;
  b.write('MSDOS5.0', 3, 'ascii');
  b.writeUInt16LE(512, 0x0b); // bytes per sector
  b.writeUInt8(1, 0x0d); // sectors per cluster
  b.writeUInt16LE(1, 0x0e); // reserved sectors
  b.writeUInt8(2, 0x10); // number of FATs
  b.writeUInt16LE(0, 0x11); // root entry count (0 => FAT32)
  b.writeUInt32LE(16, 0x20); // total sectors (16 = one 8 KiB partition)
  b.writeUInt32LE(1, 0x24); // sectors per FAT32
  b.writeUInt32LE(2, 0x2c); // root directory cluster
  b[510] = 0x55;
  b[511] = 0xaa;
  for (const fat of [512, 1024]) {
    b.writeUInt32LE(0x0ffffff8, fat); // cluster 0: media
    b.writeUInt32LE(0x0fffffff, fat + 4); // cluster 1
    b.writeUInt32LE(0x0fffffff, fat + 8); // cluster 2 (root): end-of-chain
  }
  if (hasEfiDir) {
    const entry = Buffer.alloc(32, 0);
    entry.write('EFI        ', 0, 'ascii');
    entry[11] = 0x10; // directory
    entry.copy(b, 1536);
  } else {
    const entry = Buffer.alloc(32, 0);
    entry.write('DATA       ', 0, 'ascii');
    entry[11] = 0x20; // archive file
    entry.copy(b, 1536);
  }
  return b;
}

function writeImage(
  imagePath: string,
  identity?: { model: string; serial: string },
  opts?: {
    partitionPayload?: Buffer;
    cipher?: ImageCipher;
    partitionIdentity?: Pick<PartitionEntryMeta, 'gptDiskGuid' | 'gptPartitionGuid' | 'mbrDiskSignature'>;
  }
): void {
  // A payload larger than one block spans several: the NTFS fixtures used to
  // check what a restore *does* with filesystem metadata need the whole
  // volume, not just its boot sector.
  const payload = opts?.partitionPayload ? Buffer.from(opts.partitionPayload) : undefined;
  const multiBlock = !!payload && payload.length > BLOCK;
  const blockCount = multiBlock ? Math.ceil(payload!.length / BLOCK) : 2;
  const partition: PartitionEntryMeta = {
    partitionIndex: 0,
    size: blockCount * BLOCK,
    offsetOnDisk: 1048576,
    firstBlockFileOffset: 0,
    blockCount,
    ...(opts?.partitionIdentity ?? {})
  };
  const header: ImageHeader = {
    version: IMAGE_VERSION,
    timestamp: Date.now(),
    totalBytes: partition.size,
    blockSize: BLOCK,
    compressionId: 0,
    partitionCount: 1,
    flags: FLAG_HAS_BLOCK_INDEX,
    blockIndexOffset: 0,
    cipherId: opts?.cipher ? opts.cipher.cipherId : 0,
    kdfIterations: opts?.cipher ? opts.cipher.kdfIterations : 0,
    salt: opts?.cipher ? opts.cipher.salt : Buffer.alloc(16),
    baseImagePath: '',
    sourceDiskModel: identity?.model ?? '',
    sourceDiskSerial: identity?.serial ?? ''
  };
  const fd = fs.openSync(imagePath, 'w+');
  fs.writeSync(fd, encodeHeader(header), 0, HEADER_SIZE, 0);
  fs.writeSync(fd, Buffer.alloc(PARTITION_TABLE_ENTRY_SIZE), 0, PARTITION_TABLE_ENTRY_SIZE, HEADER_SIZE);
  const blocks: BlockRecord[] = [];
  let cursor = HEADER_SIZE + PARTITION_TABLE_ENTRY_SIZE;
  partition.firstBlockFileOffset = cursor;
  for (let b = 0; b < partition.blockCount; b++) {
    let raw: Buffer;
    if (multiBlock) {
      const start = b * BLOCK;
      const chunk = payload!.subarray(start, Math.min(payload!.length, start + BLOCK));
      raw = chunk.length === BLOCK ? chunk : Buffer.concat([chunk, Buffer.alloc(BLOCK - chunk.length)]);
    } else {
      raw = b === 0 && payload ? payload : Buffer.alloc(BLOCK, 0x41 + b);
    }
    const comp = compressBlock(raw, 0, 3);
    const frame = encodeBlockFrame(raw, comp, opts?.cipher);
    fs.writeSync(fd, frame, 0, frame.length, cursor);
    blocks.push({ partitionIndex: 0, blockIndex: b, fileOffset: cursor, rawSize: raw.length, compSize: comp.length, rawCrc32: crc32(raw) });
    cursor += frame.length;
  }
  const bi = cursor;
  const countBuf = Buffer.alloc(8);
  countBuf.writeBigUInt64LE(BigInt(blocks.length));
  fs.writeSync(fd, countBuf, 0, 8, cursor);
  cursor += 8;
  for (const block of blocks) {
    const entry = encodeBlockIndexEntry(block);
    fs.writeSync(fd, entry, 0, BLOCK_INDEX_ENTRY_SIZE, cursor);
    cursor += BLOCK_INDEX_ENTRY_SIZE;
  }
  fs.writeSync(fd, encodePartitionEntry(partition), 0, PARTITION_TABLE_ENTRY_SIZE, HEADER_SIZE);
  const patched = Buffer.alloc(HEADER_SIZE);
  fs.readSync(fd, patched, 0, HEADER_SIZE, 0);
  patched.writeBigUInt64LE(BigInt(bi), 40);
  fs.writeSync(fd, patched, 0, HEADER_SIZE, 0);
  fs.closeSync(fd);
}

function createFakeEnumerator(): DiskEnumerator {
  return {
    getDisks: vi.fn(async () => [{ index: 1, model: 'TEST', size: 1_000_000_000, serial: 'TEST' }]),
    getPartitions: vi.fn(async () => []),
    isDiskBlank: vi.fn(() => false),
    getPhysicalDrivePath: vi.fn((i: number) => `\\\\.\\PhysicalDrive${i}`),
    getVolumePath: vi.fn(async () => null)
  } as unknown as DiskEnumerator;
}

/** Simulates a brand-new disk: no partition table at all. */
function createBlankEnumerator(): DiskEnumerator {
  const enumerator = createFakeEnumerator();
  (enumerator as unknown as { isDiskBlank: ReturnType<typeof vi.fn> }).isDiskBlank = vi.fn(() => true);
  return enumerator;
}

/** Simulates an unreadable partition layout — must be treated as "not blank". */
function createFailingEnumerator(): DiskEnumerator {
  const enumerator = createFakeEnumerator();
  (enumerator as unknown as { isDiskBlank: ReturnType<typeof vi.fn> }).isDiskBlank = vi.fn(() => {
    throw new Error('ioctl failed');
  });
  return enumerator;
}

function createTargetEnumerator(disk: { index?: number; model?: string; serial?: string; size?: number }): DiskEnumerator {
  const disks = [{
    index: disk.index ?? 1,
    model: disk.model ?? '',
    size: disk.size ?? 1_000_000_000,
    serial: disk.serial ?? ''
  }];
  return {
    getDisks: vi.fn(async () => disks),
    getPartitions: vi.fn(async () => []),
    isDiskBlank: vi.fn(() => false),
    getPhysicalDrivePath: vi.fn((i: number) => `\\\\.\\PhysicalDrive${i}`),
    getVolumePath: vi.fn(async () => null)
  } as unknown as DiskEnumerator;
}

describe('RestoreEngine dissimilar layout', () => {
  let dir: string;
  let imagePath: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-restore-layout-'));
    imagePath = path.join(dir, 'image.opbs');
    writeImage(imagePath);
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('uses the captured on-disk offset by default', async () => {
    const engine = new RestoreEngine(createFakeEnumerator());
    const job = await engine.buildJob({ imagePath, targetDiskIndex: 1, targetPartitions: [0] });
    expect(job.targets[0].offset).toBe(1048576);
    expect(job.clearFreeSpace).toBe(true);
  });

  it('defaults restoreMode to full and forwards/normalizes delta modes', async () => {
    const engine = new RestoreEngine(createFakeEnumerator());
    const base = { imagePath, targetDiskIndex: 1, targetPartitions: [0] };
    expect((await engine.buildJob(base)).restoreMode).toBe('full');
    expect((await engine.buildJob({ ...base, restoreMode: 'delta-exact' as const })).restoreMode).toBe('delta-exact');
    expect((await engine.buildJob({ ...base, restoreMode: 'delta-ntfs' as const })).restoreMode).toBe('delta-ntfs');
    expect((await engine.buildJob({ ...base, restoreMode: 'exact' as never })).restoreMode).toBe('delta-exact');
    expect((await engine.buildJob({ ...base, restoreMode: 'ntfs' as never })).restoreMode).toBe('delta-ntfs');
    expect((await engine.buildJob({ ...base, restoreMode: 'bogus' as never })).restoreMode).toBe('full');
  });

  it('warns when the kept partition table does not describe the restored partitions', async () => {
    // Field report 2026-12-23: restoring onto a disk with an old exFAT entry
    // kept that table, so Windows showed the restored NTFS data as a RAW
    // drive even though every block verified.
    const staleTable = {
      getDisks: vi.fn(async () => [
        {
          index: 1,
          model: 'TEST',
          size: 1_000_000_000,
          serial: 'TEST',
          partitions: [{ diskIndex: 1, partitionIndex: 0, offset: 999_999, size: 500_000_000, type: 7 }]
        }
      ]),
      getPartitions: vi.fn(async () => []),
      isDiskBlank: vi.fn(() => false),
      getPhysicalDrivePath: vi.fn(() => '\\\\.\\PhysicalDrive1'),
      getVolumePath: vi.fn(async () => null)
    } as unknown as DiskEnumerator;
    const job = await new RestoreEngine(staleTable).buildJob({
      imagePath,
      targetDiskIndex: 1,
      targetPartitions: [0]
    });
    expect(job.writeTable).toBeUndefined();
    expect(job.warnings?.join(' ')).toMatch(/does not describe the restored partition/i);
    expect(job.warnings?.join(' ')).toMatch(/RAW drive/);

    // A table that already has the captured offset is left alone silently.
    const matchingTable = {
      ...staleTable,
      getDisks: vi.fn(async () => [
        {
          index: 1,
          model: 'TEST',
          size: 1_000_000_000,
          serial: 'TEST',
          partitions: [{ diskIndex: 1, partitionIndex: 0, offset: 1_048_576, size: 4096, type: 7 }]
        }
      ])
    } as unknown as DiskEnumerator;
    const matching = await new RestoreEngine(matchingTable).buildJob({
      imagePath,
      targetDiskIndex: 1,
      targetPartitions: [0]
    });
    expect(matching.warnings).toBeUndefined();
  });

  it('resolves the Linux device path from the enumerated disk when no snapshot existed yet', async () => {
    // Linux mimic: during the targets loop getPhysicalDrivePath() returns ''
    // (no lsblk snapshot yet), while getDisks() carries the kernel devicePath.
    let enumerated = false;
    const enumerator = {
      getDisks: vi.fn(async () => {
        enumerated = true;
        return [
          { index: 1, model: 'TEST', size: 1_000_000_000, serial: 'TEST', devicePath: '/dev/vda', partitions: [] }
        ];
      }),
      getPartitions: vi.fn(async () => []),
      isDiskBlank: vi.fn(() => true),
      getPhysicalDrivePath: vi.fn(() => (enumerated ? '/dev/vda' : '')),
      getVolumePath: vi.fn(async () => null)
    } as unknown as DiskEnumerator;

    const engine = new RestoreEngine(enumerator);
    const job = await engine.buildJob({ imagePath, targetDiskIndex: 1, targetPartitions: [0] });

    expect(job.targets[0].diskDevicePath).toBe('/dev/vda');
  });

  it('restores into a disk-image file without a target disk', async () => {
    const engine = new RestoreEngine(createFakeEnumerator());
    const targetFile = path.join(dir, 'target.img');
    const job = await engine.buildJob({
      imagePath,
      targetFile,
      targetPartitions: [0]
    });

    expect(job.targets[0].diskDevicePath).toBe(targetFile);
    expect(job.targets[0].offset).toBe(1048576);
    expect(job.writeTable).toBeDefined();
    expect(fs.existsSync(targetFile)).toBe(true);
    // The file was sized for the restored partition, 1 MiB aligned.
    expect(fs.statSync(targetFile).size).toBeGreaterThanOrEqual(1048576);
  });

  it('forwards clearFreeSpace:false onto the job (skip free-space zero-fill)', async () => {
    const engine = new RestoreEngine(createFakeEnumerator());
    const job = await engine.buildJob({
      imagePath,
      targetDiskIndex: 1,
      targetPartitions: [0],
      clearFreeSpace: false
    });
    expect(job.clearFreeSpace).toBe(false);
  });

  it('honors a custom targetLayout offset (dissimilar-hardware re-order/move)', async () => {
    const engine = new RestoreEngine(createFakeEnumerator());
    const job = await engine.buildJob({
      imagePath,
      targetDiskIndex: 1,
      targetPartitions: [0],
      targetLayout: [{ partitionIndex: 0, offset: 2097152 }],
      acknowledgeLayout: true
    });
    expect(job.targets[0].offset).toBe(2097152);
    // A small (<2 TiB) single-partition placement maps to an MBR table.
    expect(job.writeTable).toBeDefined();
    expect(job.writeTable!.scheme).toBe('mbr');
    expect(job.writeTable!.diskSize).toBe(1_000_000_000);
    expect(job.writeTable!.entries![0].offset).toBe(2097152);
    expect(job.writeTable!.entries[0].size).toBe(8192);
  });

  it('requires acknowledgement before writing a new partition table', async () => {
    const engine = new RestoreEngine(createFakeEnumerator());
    await expect(
      engine.buildJob({ imagePath, targetDiskIndex: 1, targetPartitions: [0], targetLayout: [{ partitionIndex: 0, offset: 2097152 }] })
    ).rejects.toThrow(/acknowledgeLayout/i);
  });

  it('does not require acknowledgement for an identity layout', async () => {
    const engine = new RestoreEngine(createFakeEnumerator());
    const job = await engine.buildJob({
      imagePath,
      targetDiskIndex: 1,
      targetPartitions: [0],
      targetLayout: [{ partitionIndex: 0, offset: 1048576 }]
    });
    expect(job.targets[0].offset).toBe(1048576);
    expect(job.writeTable).toBeUndefined();
  });

  it('rejects an unrepresentable custom offset even when acknowledged', async () => {
    const engine = new RestoreEngine(createFakeEnumerator());
    await expect(
      engine.buildJob({
        imagePath,
        targetDiskIndex: 1,
        targetPartitions: [0],
        targetLayout: [{ partitionIndex: 0, offset: 4096 }],
        acknowledgeLayout: true
      })
    ).rejects.toThrow(/cannot be represented|Cannot build/);
  });

  it('honors an explicit GPT scheme for a dissimilar layout', async () => {
    const engine = new RestoreEngine(createFakeEnumerator());
    const job = await engine.buildJob({
      imagePath,
      targetDiskIndex: 1,
      targetPartitions: [0],
      targetLayout: [{ partitionIndex: 0, offset: 2097152 }],
      acknowledgeLayout: true,
      tableScheme: 'gpt',
      tableDiskGuid: '11111111-2222-3333-4444-555555555555'
    });
    expect(job.writeTable).toBeDefined();
    expect(job.writeTable!.scheme).toBe('gpt');
    expect(job.writeTable!.diskGuid).toBe('11111111-2222-3333-4444-555555555555');
  });

  it('skips the partition table when writePartitionTable is false', async () => {
    const engine = new RestoreEngine(createFakeEnumerator());
    const job = await engine.buildJob({
      imagePath,
      targetDiskIndex: 1,
      targetPartitions: [0],
      targetLayout: [{ partitionIndex: 0, offset: 2097152 }],
      acknowledgeLayout: true,
      writePartitionTable: false
    });
    expect(job.targets[0].offset).toBe(2097152);
    expect(job.writeTable).toBeUndefined();
  });

  it('rejects a layout that does not fit on the target disk', async () => {
    const engine = new RestoreEngine(createFakeEnumerator());
    await expect(
      engine.buildJob({ imagePath, targetDiskIndex: 1, targetPartitions: [0], targetLayout: [{ partitionIndex: 0, offset: 999_999_999 }] })
    ).rejects.toThrow(/does not fit/i);
  });

  it('accepts a larger target size and uses it for the partition table entry', async () => {
    const engine = new RestoreEngine(createFakeEnumerator());
    const job = await engine.buildJob({
      imagePath,
      targetDiskIndex: 1,
      targetPartitions: [0],
      targetLayout: [{ partitionIndex: 0, offset: 1048576, size: 16384 }],
      acknowledgeLayout: true
    });
    expect(job.targets[0].size).toBe(16384);
    expect(job.writeTable).toBeDefined();
    expect(job.writeTable!.entries[0].size).toBe(16384);
  });

  it('refuses to shrink a partition below its captured size', async () => {
    const engine = new RestoreEngine(createFakeEnumerator());
    await expect(
      engine.buildJob({
        imagePath,
        targetDiskIndex: 1,
        targetPartitions: [0],
        targetLayout: [{ partitionIndex: 0, offset: 1048576, size: 4096 }],
        acknowledgeLayout: true
      })
    ).rejects.toThrow(/shrink/i);
  });

  it('treats a size-only deviation like an offset deviation (ack still required)', async () => {
    const engine = new RestoreEngine(createFakeEnumerator());
    await expect(
      engine.buildJob({
        imagePath,
        targetDiskIndex: 1,
        targetPartitions: [0],
        targetLayout: [{ partitionIndex: 0, offset: 1048576, size: 16384 }]
      })
    ).rejects.toThrow(/acknowledgeLayout/i);
  });

  it('rejects a grown target that does not fit on the disk', async () => {
    const engine = new RestoreEngine(createFakeEnumerator());
    await expect(
      engine.buildJob({
        imagePath,
        targetDiskIndex: 1,
        targetPartitions: [0],
        targetLayout: [{ partitionIndex: 0, offset: 999_000_000, size: 2_000_000 }],
        acknowledgeLayout: true
      })
    ).rejects.toThrow(/does not fit/i);
  });
});

describe('RestoreEngine same-disk identity guards', () => {
  let dir: string;
  let imagePath: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-restore-identity-'));
    imagePath = path.join(dir, 'image.opbs');
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const base = {
    targetDiskIndex: 1,
    targetPartitions: [0],
    targetLayout: [{ partitionIndex: 0, offset: 2097152 }],
    acknowledgeLayout: true
  };

  it('refuses a dissimilar layout onto the same physical disk unless acknowledged', async () => {
    writeImage(imagePath, { model: 'ACME NVMe', serial: 'SRC123' });
    const engine = new RestoreEngine(createTargetEnumerator({ serial: 'SRC123' }));
    await expect(engine.buildJob({ ...base, imagePath })).rejects.toThrow(/same disk|acknowledgeSameDisk/i);
  });

  it('allows a same-disk dissimilar layout when acknowledged, with a warning', async () => {
    writeImage(imagePath, { model: 'ACME NVMe', serial: 'SRC123' });
    const engine = new RestoreEngine(createTargetEnumerator({ serial: 'SRC123' }));
    const job = await engine.buildJob({ ...base, imagePath, acknowledgeSameDisk: true });
    expect(job.targets[0].offset).toBe(2097152);
    expect(job.warnings?.join(' ')).toMatch(/restoring onto the imaged disk/i);
  });

  it('only warns (does not block) when the model matches but serials differ', async () => {
    writeImage(imagePath, { model: 'ACME NVMe', serial: 'SRC123' });
    const engine = new RestoreEngine(createTargetEnumerator({ model: 'ACME NVMe', serial: 'TARGET9' }));
    const job = await engine.buildJob({ ...base, imagePath });
    expect(job.writeTable).toBeDefined();
    expect(job.warnings?.join(' ')).toMatch(/matches the source disk model/i);
  });

  it('applies no identity gate when the image recorded no source disk', async () => {
    writeImage(imagePath);
    const engine = new RestoreEngine(createTargetEnumerator({ model: 'ACME NVMe', serial: 'SRC123' }));
    const job = await engine.buildJob({ ...base, imagePath });
    expect(job.targets[0].offset).toBe(2097152);
    expect(job.warnings?.join(' ')).toMatch(/does not record the source disk\/partition boot identity/i);
  });

  it('fires the same-disk guard when the serial is longer than the header field', async () => {
    // Issue #14: the image stores 27 characters; the live serial is longer.
    const serial = 'XXXX_XXXX_XXXX_XXXX_XXXX_XXXX_XXXX_XXXX';
    writeImage(imagePath, { model: 'WD PC SN810 SDCPNRY-1T00-1006', serial });
    const engine = new RestoreEngine(createTargetEnumerator({ serial }));
    await expect(engine.buildJob({ ...base, imagePath })).rejects.toThrow(/same disk|acknowledgeSameDisk/i);
  });

  it('does not treat a different long serial as the same disk', async () => {
    writeImage(imagePath, { model: 'ACME NVMe', serial: 'A'.repeat(40) });
    const engine = new RestoreEngine(createTargetEnumerator({ serial: 'B'.repeat(40) }));
    const job = await engine.buildJob({ ...base, imagePath });
    expect(job.targets[0].offset).toBe(2097152);
  });

  it('does not gate an identity-layout restore even on the same serial', async () => {
    writeImage(imagePath, { model: 'ACME NVMe', serial: 'SRC123' });
    const engine = new RestoreEngine(createTargetEnumerator({ serial: 'SRC123' }));
    const job = await engine.buildJob({
      imagePath,
      targetDiskIndex: 1,
      targetPartitions: [0]
    });
    expect(job.targets[0].offset).toBe(1048576);
    expect(job.warnings).toBeUndefined();
  });
});

describe('RestoreEngine virtual-disk targets', () => {
  let dir: string;
  let imagePath: string;
  let vhdPath: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-restore-vhd-'));
    imagePath = path.join(dir, 'image.opbs');
    vhdPath = path.join(dir, 'target.vhdx');
    writeImage(imagePath);
    vi.mocked(launchElevatedJob).mockClear();
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('preflights against the configured virtual size when no disk exists yet', async () => {
    const engine = new RestoreEngine(createFakeEnumerator());
    const job = await engine.buildJob({
      imagePath,
      targetPartitions: [0],
      targetVirtualDisk: { path: vhdPath, virtualSize: 2 * 1024 ** 3 }
    });
    expect(job.targets[0].diskIndex).toBe(-1);
    // The captured layout fits: a fresh GPT table is planned for the blank file.
    expect(job.writeTable).toBeDefined();
    expect(job.writeTable!.scheme).toBe('gpt');
    expect(job.writeTable!.diskSize).toBe(2 * 1024 ** 3);
    expect(job.warnings?.join(' ')).toMatch(/blank target/);
    expect(job.warnings?.join(' ')).toMatch(/after the virtual disk is attached/);
  });

  it('preserves captured GPT disk/partition GUIDs in a fresh table (BCD boot identity)', async () => {
    writeImage(imagePath, undefined, {
      partitionIdentity: {
        gptDiskGuid: '11111111-2222-3333-4444-555555555555',
        gptPartitionGuid: 'AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE'
      }
    });
    const engine = new RestoreEngine(createFakeEnumerator());
    const job = await engine.buildJob({
      imagePath,
      targetPartitions: [0],
      targetVirtualDisk: { path: vhdPath, virtualSize: 2 * 1024 ** 3 }
    });
    expect(job.writeTable!.scheme).toBe('gpt');
    expect(job.writeTable!.diskGuid).toBe('11111111-2222-3333-4444-555555555555');
    expect(job.writeTable!.entries[0].uniqueGuid).toBe('AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE');
  });

  it('preserves a captured MBR disk signature in a fresh MBR table', async () => {
    writeImage(imagePath, undefined, { partitionIdentity: { mbrDiskSignature: 0x12345678 } });
    const engine = new RestoreEngine(createFakeEnumerator());
    const job = await engine.buildJob({
      imagePath,
      targetPartitions: [0],
      targetVirtualDisk: { path: vhdPath, virtualSize: 2 * 1024 ** 3 },
      tableScheme: 'mbr'
    });
    expect(job.writeTable!.scheme).toBe('mbr');
    expect(job.writeTable!.diskSignature).toBe(0x12345678);
  });

  it('rejects a virtual disk that is too small for the captured layout', async () => {
    const engine = new RestoreEngine(createFakeEnumerator());
    await expect(
      engine.buildJob({
        imagePath,
        targetPartitions: [0],
        targetVirtualDisk: { path: vhdPath, virtualSize: 1048576 }
      })
    ).rejects.toThrow(/does not fit on virtual disk/);
  });

  it('runs the full disk gates once the helper has attached the disk', async () => {
    const engine = new RestoreEngine(createTargetEnumerator({ model: 'MSFT Virtual Disk', size: 2 * 1024 ** 3 }));
    const job = await engine.buildJob({
      imagePath,
      targetDiskIndex: 1,
      targetPartitions: [0],
      targetVirtualDisk: { path: vhdPath, virtualSize: 2 * 1024 ** 3 }
    });
    expect(job.targets[0].diskIndex).toBe(1);
    expect(job.writeTable).toBeDefined();
    expect(job.writeTable!.diskSize).toBe(2 * 1024 ** 3);
    expect(job.warnings?.join(' ')).not.toMatch(/after the virtual disk is attached/);
  });

  it('skips the fresh table when writePartitionTable is false', async () => {
    const engine = new RestoreEngine(createFakeEnumerator());
    const job = await engine.buildJob({
      imagePath,
      targetPartitions: [0],
      targetVirtualDisk: { path: vhdPath, virtualSize: 2 * 1024 ** 3 },
      writePartitionTable: false
    });
    expect(job.writeTable).toBeUndefined();
  });

  it('launches a restore-vhd payload for virtual-disk targets', async () => {
    const engine = new RestoreEngine(createFakeEnumerator());
    const config = {
      imagePath,
      targetPartitions: [0],
      targetVirtualDisk: { path: vhdPath, virtualSize: 2 * 1024 ** 3 }
    };
    const result = await engine.runRestore(config, () => undefined);
    expect(result).toEqual({ ok: true });
    expect(launchElevatedJob).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'restore-vhd', config }),
      { cancelMessage: 'Restore cancelled by user' }
    );
  });

  it('builds and launches a normal restore job for physical targets', async () => {
    const engine = new RestoreEngine(createFakeEnumerator());
    const result = await engine.runRestore(
      { imagePath, targetDiskIndex: 1, targetPartitions: [0] },
      () => undefined
    );
    expect(result).toEqual({ ok: true });
    expect(launchElevatedJob).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'restore' }),
      { cancelMessage: 'Restore cancelled by user' }
    );
  });
});

describe('RestoreEngine EFI type-GUID inference', () => {
  let dir: string;
  let imagePath: string;
  let vhdPath: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-restore-esp-'));
    imagePath = path.join(dir, 'image.opbs');
    vhdPath = path.join(dir, 'target.vhdx');
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function buildVhdJob(payload?: Buffer) {
    writeImage(imagePath, undefined, { partitionPayload: payload });
    const engine = new RestoreEngine(createFakeEnumerator());
    return engine.buildJob({
      imagePath,
      targetPartitions: [0],
      targetVirtualDisk: { path: vhdPath, virtualSize: 2 * 1024 ** 3 }
    });
  }

  it('types a FAT32 ESP (root \\EFI) as the EFI System partition on a blank GPT target', async () => {
    const job = await buildVhdJob(fat32Payload(true));
    expect(job.writeTable).toBeDefined();
    expect(job.writeTable!.scheme).toBe('gpt');
    expect(job.writeTable!.entries[0].typeGuid).toBe(GPT_EFI_SYSTEM_GUID);
  });

  it('keeps a plain FAT32 data partition as basic data (no \\EFI directory)', async () => {
    const job = await buildVhdJob(fat32Payload(false));
    expect(job.writeTable!.entries[0].typeGuid).toBe(GPT_BASIC_DATA_GUID);
  });

  it('keeps the basic-data default for non-FAT32 payloads', async () => {
    const job = await buildVhdJob();
    expect(job.writeTable!.entries[0].typeGuid).toBe(GPT_BASIC_DATA_GUID);
  });

  it('an explicit tableTypeGuids entry overrides the inference', async () => {
    writeImage(imagePath, undefined, { partitionPayload: fat32Payload(true) });
    const engine = new RestoreEngine(createFakeEnumerator());
    const job = await engine.buildJob({
      imagePath,
      targetPartitions: [0],
      targetVirtualDisk: { path: vhdPath, virtualSize: 2 * 1024 ** 3 },
      tableTypeGuids: { 0: '11111111-2222-3333-4444-555555555555' }
    });
    expect(job.writeTable!.entries[0].typeGuid).toBe('11111111-2222-3333-4444-555555555555');
  });

  it('summarizeImage reports the detected filesystem', () => {
    writeImage(imagePath, undefined, { partitionPayload: fat32Payload(true) });
    const summary = summarizeImage(imagePath);
    expect(summary.partitions[0].fsType).toBe('FAT32');
  });
});

describe('inferTableTypeGuids', () => {
  it('assigns the EFI GUID to every partition the probe accepts', () => {
    const probe = vi.fn((_imagePath: string, idx: number) => idx === 1 || idx === 3);
    const got = inferTableTypeGuids('image.opbs', [0, 1, 3], undefined, probe);
    expect(got).toEqual({ 1: GPT_EFI_SYSTEM_GUID, 3: GPT_EFI_SYSTEM_GUID });
    expect(probe).toHaveBeenCalledTimes(3);
    expect(probe).toHaveBeenCalledWith('image.opbs', 1, undefined);
  });

  it('returns an empty map when nothing qualifies', () => {
    expect(inferTableTypeGuids('image.opbs', [0, 1], undefined, () => false)).toEqual({});
  });
});

describe('RestoreEngine blank physical targets', () => {
  let dir: string;
  let imagePath: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-restore-blank-'));
    imagePath = path.join(dir, 'image.opbs');
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('lays down a fresh GPT table on a blank physical target when the image has an ESP', async () => {
    writeImage(imagePath, undefined, { partitionPayload: fat32Payload(true) });
    const engine = new RestoreEngine(createBlankEnumerator());
    const job = await engine.buildJob({ imagePath, targetDiskIndex: 1, targetPartitions: [0] });
    expect(job.writeTable).toBeDefined();
    expect(job.writeTable!.scheme).toBe('gpt');
    expect(job.writeTable!.entries[0].typeGuid).toBe(GPT_EFI_SYSTEM_GUID);
    expect(job.warnings!.join(' ')).toMatch(/has no partition table/);
  });

  it('falls back to MBR with a FAT32 type byte and active flag for a blank non-ESP image', async () => {
    writeImage(imagePath, undefined, { partitionPayload: fat32Payload(false) });
    const engine = new RestoreEngine(createBlankEnumerator());
    const job = await engine.buildJob({ imagePath, targetDiskIndex: 1, targetPartitions: [0] });
    expect(job.writeTable!.scheme).toBe('mbr');
    expect(job.writeTable!.entries[0].mbrType).toBe(0x0c);
    expect(job.writeTable!.entries[0].bootable).toBe(true);
    expect(job.warnings!.join(' ')).toMatch(/has no partition table/);
  });

  it('infers an ESP through an encrypted image when the passphrase is provided', async () => {
    const cipher = newImageCipher('correct horse battery staple');
    writeImage(imagePath, undefined, { partitionPayload: fat32Payload(true), cipher });
    const engine = new RestoreEngine(createBlankEnumerator());

    // Without the key the probe cannot read the volume, so no ESP is claimed.
    const blind = await engine.buildJob({ imagePath, targetDiskIndex: 1, targetPartitions: [0] });
    expect(blind.writeTable!.scheme).toBe('mbr');

    const job = await engine.buildJob({
      imagePath,
      targetDiskIndex: 1,
      targetPartitions: [0],
      passphrase: 'correct horse battery staple'
    });
    expect(job.writeTable!.scheme).toBe('gpt');
    expect(job.writeTable!.entries[0].typeGuid).toBe(GPT_EFI_SYSTEM_GUID);
  });

  it('does not write a table on a target that already has partitions', async () => {
    writeImage(imagePath, undefined, { partitionPayload: fat32Payload(true) });
    const engine = new RestoreEngine(createFakeEnumerator());
    const job = await engine.buildJob({ imagePath, targetDiskIndex: 1, targetPartitions: [0] });
    expect(job.writeTable).toBeUndefined();
    expect(job.warnings).toBeUndefined();
  });

  it('treats an unreadable partition layout as not blank (never overwrites blindly)', async () => {
    writeImage(imagePath, undefined, { partitionPayload: fat32Payload(true) });
    const engine = new RestoreEngine(createFailingEnumerator());
    const job = await engine.buildJob({ imagePath, targetDiskIndex: 1, targetPartitions: [0] });
    expect(job.writeTable).toBeUndefined();
  });

  it('respects writePartitionTable:false on a blank target', async () => {
    writeImage(imagePath, undefined, { partitionPayload: fat32Payload(true) });
    const engine = new RestoreEngine(createBlankEnumerator());
    const job = await engine.buildJob({
      imagePath,
      targetDiskIndex: 1,
      targetPartitions: [0],
      writePartitionTable: false
    });
    expect(job.writeTable).toBeUndefined();
  });

  it('honors an explicit MBR scheme even when the image has an ESP (0xEF type byte)', async () => {
    writeImage(imagePath, undefined, { partitionPayload: fat32Payload(true) });
    const engine = new RestoreEngine(createBlankEnumerator());
    const job = await engine.buildJob({
      imagePath,
      targetDiskIndex: 1,
      targetPartitions: [0],
      tableScheme: 'mbr'
    });
    expect(job.writeTable!.scheme).toBe('mbr');
    expect(job.writeTable!.entries[0].mbrType).toBe(0xef);
    expect(job.writeTable!.entries[0].bootable).toBe(true);
    expect(job.writeTable!.entries[0].typeGuid).toBeUndefined();
  });
});

describe('RestoreEngine fresh-table scheme preference', () => {
  let dir: string;
  let imagePath: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-restore-scheme-'));
    imagePath = path.join(dir, 'image.opbs');
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('prefers GPT over MBR for a dissimilar restore whose image contains an ESP', async () => {
    writeImage(imagePath, undefined, { partitionPayload: fat32Payload(true) });
    const engine = new RestoreEngine(createFakeEnumerator());
    const job = await engine.buildJob({
      imagePath,
      targetDiskIndex: 1,
      targetPartitions: [0],
      targetLayout: [{ partitionIndex: 0, offset: 4194304 }],
      acknowledgeLayout: true
    });
    expect(job.writeTable!.scheme).toBe('gpt');
    expect(job.writeTable!.entries[0].typeGuid).toBe(GPT_EFI_SYSTEM_GUID);
  });

  it('keeps auto→MBR for a dissimilar restore without an ESP and types the partition from its filesystem', async () => {
    writeImage(imagePath, undefined, { partitionPayload: fat32Payload(false) });
    const engine = new RestoreEngine(createFakeEnumerator());
    const job = await engine.buildJob({
      imagePath,
      targetDiskIndex: 1,
      targetPartitions: [0],
      targetLayout: [{ partitionIndex: 0, offset: 4194304 }],
      acknowledgeLayout: true
    });
    expect(job.writeTable!.scheme).toBe('mbr');
    expect(job.writeTable!.entries[0].mbrType).toBe(0x0c);
    expect(job.writeTable!.entries[0].bootable).toBe(true);
  });
});

describe('inferMbrTypes', () => {
  let dir: string;
  let imagePath: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-infer-mbr-'));
    imagePath = path.join(dir, 'image.opbs');
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('maps FAT32 to 0x0C and unrecognized payloads to 0x07', () => {
    writeImage(imagePath, undefined, { partitionPayload: fat32Payload(false) });
    expect(inferMbrTypes(imagePath, [0])).toEqual({ 0: 0x0c });
    writeImage(imagePath, undefined);
    expect(inferMbrTypes(imagePath, [0])).toEqual({ 0: 0x07 });
  });
});

describe('RestoreEngine Macrium images', () => {
  let dir: string;
  let imagePath: string;

  const GEOM_OFFSET = 1048576;
  const PART_SIZE = 2 * 8192;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-restore-mrimg-'));
    imagePath = path.join(dir, 'image.mrimgx');
    vi.mocked(launchElevatedJob).mockClear();
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function ntfsBlock(seed: number): Buffer {
    const b = Buffer.alloc(8192, seed);
    b.write('NTFS    ', 3, 'ascii');
    return b;
  }

  function writeMacrium(
    tweak?: (json: any) => void,
    opts?: {
      start?: number;
      length?: number;
      /** Password-protected Reflect X container (needs a 16-hex image id). */
      encrypt?: { passphrase: string; imageId?: string };
    }
  ): void {
    const start = opts?.start ?? GEOM_OFFSET;
    const length = opts?.length ?? PART_SIZE;
    const built = buildMrimgxImage(
      [ntfsBlock(0x11), ntfsBlock(0x22)],
      (json) => {
        json.disks[0].partitions[0]._geometry = {
          start,
          end: start + length - 1,
          length,
          boot_sector_offset: 0
        };
        if (opts?.encrypt) {
          // The key derivation hashes an 8-byte image id, so encrypted
          // fixtures must carry 16 hex characters of it.
          json._header.imageid = opts.encrypt.imageId ?? 'DE17A00000000002';
        }
        tweak?.(json);
      },
      opts?.encrypt ? { encrypt: { passphrase: opts.encrypt.passphrase } } : undefined
    );
    fs.writeFileSync(imagePath, built.buffer);
  }

  it('places the partition at the captured on-disk offset from the geometry (bytes)', async () => {
    writeMacrium();
    const engine = new RestoreEngine(createFakeEnumerator());
    const job = await engine.buildJob({ imagePath, targetDiskIndex: 1, targetPartitions: [0] });
    expect(job.targets).toHaveLength(1);
    expect(job.targets[0].offset).toBe(GEOM_OFFSET);
    expect(job.targets[0].size).toBeUndefined();
    expect(job.writeTable).toBeUndefined();
    expect(job.verifyBeforeWrite).toBe(false);
    expect(job.applyDeltas).toEqual([]);
    expect(job.compressionThreads).toBe(0);
    expect(job.warnings).toBeUndefined();
  });

  it('refuses destination-delta restore modes for Macrium containers', async () => {
    writeMacrium();
    const engine = new RestoreEngine(createFakeEnumerator());
    for (const restoreMode of ['delta-exact', 'delta-ntfs'] as const) {
      await expect(
        engine.buildJob({ imagePath, targetDiskIndex: 1, targetPartitions: [0], restoreMode })
      ).rejects.toThrow(/delta restore is only supported for OPBS images/i);
    }
    const full = await engine.buildJob({ imagePath, targetDiskIndex: 1, targetPartitions: [0], restoreMode: 'full' });
    expect(full.restoreMode).toBe('full');
  });

  it('never carries an encryption key for a Macrium source', async () => {
    writeMacrium();
    const engine = new RestoreEngine(createFakeEnumerator());
    const job = await engine.buildJob({
      imagePath,
      targetDiskIndex: 1,
      targetPartitions: [0],
      passphrase: 'hunter2'
    });
    expect(job.encryption).toBeUndefined();
    expect(job.sourceEncryption).toBeUndefined();
    // An unencrypted container has nothing to derive either.
    expect(job.macriumKey).toBeUndefined();
  });

  it('hands the elevated helper the derived key, never the passphrase', async () => {
    writeMacrium(undefined, { encrypt: { passphrase: 'hunter2' } });
    const engine = new RestoreEngine(createFakeEnumerator());
    const job = await engine.buildJob({
      imagePath,
      targetDiskIndex: 1,
      targetPartitions: [0],
      passphrase: 'hunter2'
    });
    expect(job.macriumKey).toBeDefined();
    expect(job.macriumKey!.key).toMatch(/^[0-9a-f]{64}$/);
    expect(job.macriumKey!.aes).toBe(14);
    expect(job.encryption).toBeUndefined();
    expect(job.sourceEncryption).toBeUndefined();
    expect(JSON.stringify(job)).not.toContain('hunter2');
  });

  it('refuses a Macrium restore without a passphrase, and with a wrong one', async () => {
    writeMacrium(undefined, { encrypt: { passphrase: 'hunter2' } });
    const engine = new RestoreEngine(createFakeEnumerator());
    await expect(
      engine.buildJob({ imagePath, targetDiskIndex: 1, targetPartitions: [0] })
    ).rejects.toThrow(/passphrase/);
    await expect(
      engine.buildJob({ imagePath, targetDiskIndex: 1, targetPartitions: [0], passphrase: 'wrong' })
    ).rejects.toThrow(/incorrect passphrase/i);
  });

  it('summarizes a locked Macrium image instead of failing', () => {
    writeMacrium(undefined, { encrypt: { passphrase: 'hunter2' } });
    const locked = summarizeImage(imagePath);
    expect(locked.encrypted).toBe(true);
    expect(locked.passphraseRequired).toBe(true);
    expect(locked.encryptionAlgorithm).toBe('AES-256-CBC');
    expect(locked.partitions).toHaveLength(1);
    expect(locked.partitions[0].size).toBe(PART_SIZE);

    const unlocked = summarizeImage(imagePath, 'hunter2');
    expect(unlocked.encrypted).toBe(true);
    expect(unlocked.passphraseRequired).toBe(false);
    expect(unlocked.partitions[0].fsType).toBe('NTFS');
  });

  it('refuses to restore over the volume the running Windows lives on', async () => {
    // Field report (kelper, 2026-10-31): the wizard was run from inside
    // Windows against the live system volume and the restore died at "cannot
    // lock" - a dead end by construction. The plan must refuse it up front
    // with the recovery-media answer instead.
    writeMacrium();
    const enumerator = createFakeEnumerator();
    (enumerator as unknown as { getDisks: ReturnType<typeof vi.fn> }).getDisks = vi.fn(async () => [
      {
        index: 1,
        model: 'TEST',
        size: 1_000_000_000,
        serial: 'TEST',
        partitions: [
          { partitionIndex: 0, offset: GEOM_OFFSET, size: PART_SIZE, type: 7, driveLetter: 'C:', isBoot: true, isSystem: true }
        ]
      }
    ]);
    const engine = new RestoreEngine(enumerator);
    await expect(
      engine.buildJob({ imagePath, targetDiskIndex: 1, targetPartitions: [0] })
    ).rejects.toThrow(/recovery media/);
  });

  it('still restores a data partition on the system disk', async () => {
    // Only the live system/boot volume is off limits - a data partition that
    // merely shares the disk is a legitimate restore target.
    writeMacrium();
    const enumerator = createFakeEnumerator();
    (enumerator as unknown as { getDisks: ReturnType<typeof vi.fn> }).getDisks = vi.fn(async () => [
      {
        index: 1,
        model: 'TEST',
        size: 1_000_000_000,
        serial: 'TEST',
        partitions: [
          { partitionIndex: 0, offset: GEOM_OFFSET, size: PART_SIZE, type: 7, driveLetter: 'D:', isBoot: false, isSystem: false },
          { partitionIndex: 1, offset: 2_000_000_000, size: PART_SIZE, type: 7, driveLetter: 'C:', isBoot: true, isSystem: true }
        ]
      }
    ]);
    const engine = new RestoreEngine(enumerator);
    const job = await engine.buildJob({ imagePath, targetDiskIndex: 1, targetPartitions: [0] });
    expect(job.targets[0].offset).toBe(GEOM_OFFSET);
  });

  it('grows a partition when targetLayout requests a larger size (fresh table planned)', async () => {
    writeMacrium();
    const engine = new RestoreEngine(createFakeEnumerator());
    const targetLayout = [{ partitionIndex: 0, offset: GEOM_OFFSET, size: PART_SIZE * 2 }];
    await expect(
      engine.buildJob({ imagePath, targetDiskIndex: 1, targetPartitions: [0], targetLayout })
    ).rejects.toThrow(/acknowledgeLayout/i);
    const job = await engine.buildJob({
      imagePath,
      targetDiskIndex: 1,
      targetPartitions: [0],
      targetLayout,
      acknowledgeLayout: true
    });
    expect(job.targets[0].size).toBe(PART_SIZE * 2);
    expect(job.writeTable).toBeDefined();
    expect(job.writeTable!.scheme).toBe('mbr');
    expect(job.writeTable!.entries[0].size).toBe(PART_SIZE * 2);
    expect(job.writeTable!.entries[0].mbrType).toBe(0x07); // NTFS
  });

  it('refuses to shrink below the captured partition size', async () => {
    writeMacrium();
    const engine = new RestoreEngine(createFakeEnumerator());
    await expect(
      engine.buildJob({
        imagePath,
        targetDiskIndex: 1,
        targetPartitions: [0],
        targetLayout: [{ partitionIndex: 0, offset: GEOM_OFFSET, size: 4096 }],
        acknowledgeLayout: true
      })
    ).rejects.toThrow(/shrink/i);
  });

  it('requires explicit placement when the image records no source offset', async () => {
    writeMacrium(undefined, { start: 0 });
    const engine = new RestoreEngine(createFakeEnumerator());
    await expect(engine.buildJob({ imagePath, targetDiskIndex: 1, targetPartitions: [0] })).rejects.toThrow(
      /Cannot determine the source on-disk offset/
    );
    await expect(engine.buildJob({ imagePath, targetDiskIndex: 1, targetPartitions: [0] })).rejects.toThrow(
      /--layout 0:/
    );
    // A layout override against a captured offset of 0 still deviates, so the
    // generic acknowledgement gate applies.
    await expect(
      engine.buildJob({
        imagePath,
        targetDiskIndex: 1,
        targetPartitions: [0],
        targetLayout: [{ partitionIndex: 0, offset: GEOM_OFFSET }]
      })
    ).rejects.toThrow(/acknowledgeLayout/i);
    const job = await engine.buildJob({
      imagePath,
      targetDiskIndex: 1,
      targetPartitions: [0],
      targetLayout: [{ partitionIndex: 0, offset: GEOM_OFFSET }],
      acknowledgeLayout: true
    });
    expect(job.targets[0].offset).toBe(GEOM_OFFSET);
  });

  it('rejects a placement that does not fit on the target disk', async () => {
    writeMacrium();
    const engine = new RestoreEngine(createFakeEnumerator());
    await expect(
      engine.buildJob({
        imagePath,
        targetDiskIndex: 1,
        targetPartitions: [0],
        targetLayout: [{ partitionIndex: 0, offset: 999_999_999 }],
        acknowledgeLayout: true
      })
    ).rejects.toThrow(/does not fit/i);
  });

  it('refuses a file-and-folder backup instead of restoring it as a disk image', async () => {
    writeMacrium((json) => {
      json._header.backup_format = 'file_and_folder';
    });
    const engine = new RestoreEngine(createFakeEnumerator());
    await expect(engine.buildJob({ imagePath, targetDiskIndex: 1, targetPartitions: [0] })).rejects.toThrow(
      /file and folder/
    );
    expect(() => summarizeImage(imagePath)).toThrow(/file and folder/);
  });

  it('refuses a differential image that cannot be restored independently', async () => {
    writeMacrium((json) => {
      json._header.backup_type = 'diff';
    });
    const engine = new RestoreEngine(createFakeEnumerator());
    await expect(engine.buildJob({ imagePath, targetDiskIndex: 1, targetPartitions: [0] })).rejects.toThrow(
      /differential/
    );
    expect(() => summarizeImage(imagePath)).toThrow(/differential/);
  });

  it('rejects a delta chain for a Macrium source', async () => {
    writeMacrium();
    const engine = new RestoreEngine(createFakeEnumerator());
    await expect(
      engine.buildJob({
        imagePath,
        targetDiskIndex: 1,
        targetPartitions: [0],
        applyDeltas: ['more.mrimgx']
      })
    ).rejects.toThrow(/delta chains are not supported/);
  });

  it('summarizes the Macrium layout (size, offset, filesystem, backup time)', () => {
    writeMacrium();
    const summary = summarizeImage(imagePath);
    expect(summary.totalSize).toBe(PART_SIZE);
    expect(summary.partitions).toEqual([
      { index: 0, size: PART_SIZE, fsType: 'NTFS', offsetOnDisk: GEOM_OFFSET, blockCount: 2 }
    ]);
    expect(summary.blockSize).toBe(8192);
    expect(summary.blocks).toBe(2);
    expect(summary.compressionId).toBe(0);
    expect(summary.backupDate).toBe(new Date(1600000000 * 1000).toISOString());
    expect(summary.encrypted).toBe(false);
    expect(summary.incremental).toBe(false);
  });

  it('applies no same-disk gate (the container records no source identity)', async () => {
    writeMacrium();
    const engine = new RestoreEngine(createTargetEnumerator({ serial: 'SRC123' }));
    const job = await engine.buildJob({
      imagePath,
      targetDiskIndex: 1,
      targetPartitions: [0],
      targetLayout: [{ partitionIndex: 0, offset: 2097152 }],
      acknowledgeLayout: true
    });
    expect(job.targets[0].offset).toBe(2097152);
    expect(job.warnings?.join(' ')).toMatch(/does not record the source disk\/partition boot identity/i);
  });

  it('runs the full engine pipeline (build + launch) for a Macrium source', async () => {
    writeMacrium();
    const engine = new RestoreEngine(createFakeEnumerator());
    const result = await engine.runRestore(
      { imagePath, targetDiskIndex: 1, targetPartitions: [0] },
      () => undefined
    );
    expect(result).toEqual({ ok: true });
    expect(launchElevatedJob).toHaveBeenCalledWith(expect.objectContaining({ type: 'restore' }), {
      cancelMessage: 'Restore cancelled by user'
    });
  });

  it('forwards a virtual-disk restore with the derived key, never the passphrase', async () => {
    writeMacrium(undefined, { encrypt: { passphrase: 'hunter2' } });
    const engine = new RestoreEngine(createFakeEnumerator());
    await engine.runRestore(
      {
        imagePath,
        targetVirtualDisk: { path: path.join(dir, 'target.vhdx'), virtualSize: 128 * 1024 ** 3, type: 'dynamic' },
        targetPartitions: [0],
        passphrase: 'hunter2'
      },
      () => undefined
    );
    expect(launchElevatedJob).toHaveBeenCalledWith(expect.objectContaining({ type: 'restore-vhd' }), {
      cancelMessage: 'Restore cancelled by user'
    });
    const payload = vi.mocked(launchElevatedJob).mock.calls[0][0] as {
      config: { passphrase?: string; macriumKey?: { key: string; aes: number } };
    };
    expect(payload.config.passphrase).toBeUndefined();
    expect(payload.config.macriumKey?.key).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(payload)).not.toContain('hunter2');
  });
});

describe('RestoreEngine auto chain resolution', () => {
  /** Write a full image, then mark `deltaPath` incremental with `basePath` recorded the way backups do. */
  function makeChain(dir: string): { rootPath: string; deltaPath: string } {
    const rootPath = path.join(dir, 'full.opbs');
    writeImage(rootPath);
    const deltaPath = path.join(dir, 'delta.opbs');
    writeImage(deltaPath);
    const fd = fs.openSync(deltaPath, 'r+');
    const raw = Buffer.alloc(HEADER_SIZE);
    fs.readSync(fd, raw, 0, HEADER_SIZE, 0);
    const header = parseHeader(raw);
    header.flags |= FLAG_INCREMENTAL;
    header.baseImagePath = rootPath;
    fs.writeSync(fd, encodeHeader(header), 0, HEADER_SIZE, 0);
    fs.closeSync(fd);
    clearImageInfoCache();
    return { rootPath, deltaPath };
  }

  it('roots the job at the chain full when a delta is picked', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-chain-order-'));
    try {
      const { rootPath, deltaPath } = makeChain(dir);
      const engine = new RestoreEngine(createFakeEnumerator());
      const job = await engine.buildJob({
        imagePath: deltaPath,
        targetDiskIndex: 1,
        targetPartitions: [0],
        writePartitionTable: false
      });
      // job-runner applies sources in order, so the full must be primary —
      // a picked delta as imagePath used to drop the root from the job.
      expect(job.imagePath).toBe(rootPath);
      expect(job.applyDeltas).toEqual([deltaPath]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('keeps the picked image primary when deltas are disabled', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-chain-order-'));
    try {
      const { deltaPath } = makeChain(dir);
      const engine = new RestoreEngine(createFakeEnumerator());
      const job = await engine.buildJob({
        imagePath: deltaPath,
        targetDiskIndex: 1,
        targetPartitions: [0],
        writePartitionTable: false,
        applyDeltas: false
      });
      expect(job.imagePath).toBe(deltaPath);
      expect(job.applyDeltas).toEqual([]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('keeps an explicitly supplied chain order', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-chain-order-'));
    try {
      const { rootPath, deltaPath } = makeChain(dir);
      const engine = new RestoreEngine(createFakeEnumerator());
      const job = await engine.buildJob({
        imagePath: rootPath,
        targetDiskIndex: 1,
        targetPartitions: [0],
        writePartitionTable: false,
        applyDeltas: [deltaPath]
      });
      expect(job.imagePath).toBe(rootPath);
      expect(job.applyDeltas).toEqual([deltaPath]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

/** Mark `deltaPath` incremental with its base recorded the way backups do. */
function linkDeltaToBase(deltaPath: string, rootPath: string): void {
  const fd = fs.openSync(deltaPath, 'r+');
  const raw = Buffer.alloc(HEADER_SIZE);
  fs.readSync(fd, raw, 0, HEADER_SIZE, 0);
  const header = parseHeader(raw);
  header.flags |= FLAG_INCREMENTAL;
  header.baseImagePath = rootPath;
  fs.writeSync(fd, encodeHeader(header), 0, HEADER_SIZE, 0);
  fs.closeSync(fd);
  clearImageInfoCache();
}

describe('RestoreEngine encrypted chain keys', () => {
  it("derives one job key per chain member from that member's own header salt", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-enc-keys-'));
    try {
      const passphrase = 'correct horse battery staple';
      const rootPath = path.join(dir, 'full.opbs');
      const cipherA = newImageCipher(passphrase);
      writeImage(rootPath, undefined, { cipher: cipherA });
      const deltaPath = path.join(dir, 'delta.opbs');
      const cipherB = newImageCipher(passphrase);
      writeImage(deltaPath, undefined, { cipher: cipherB });
      linkDeltaToBase(deltaPath, rootPath);

      const engine = new RestoreEngine(createFakeEnumerator());
      const job = await engine.buildJob({
        imagePath: deltaPath,
        passphrase,
        targetDiskIndex: 1,
        targetPartitions: [0]
      });

      // Each member was written with its own salt, so the helper must hold
      // one derivation per source — a single key cannot decrypt the chain.
      expect(job.sourceEncryption).toHaveLength(2);
      expect(job.sourceEncryption![0]).toEqual(
        expect.objectContaining({
          imagePath: rootPath,
          keyHex: deriveImageKey(passphrase, cipherA.salt, cipherA.kdfIterations).toString('hex')
        })
      );
      expect(job.sourceEncryption![1]).toEqual(
        expect.objectContaining({
          imagePath: deltaPath,
          keyHex: deriveImageKey(passphrase, cipherB.salt, cipherB.kdfIterations).toString('hex')
        })
      );
      expect(job.sourceEncryption![0].keyHex).not.toBe(job.sourceEncryption![1].keyHex);
      // The legacy single-field fallback keeps the ROOT's key.
      expect(job.encryption?.keyHex).toBe(job.sourceEncryption![0].keyHex);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

/**
 * The running-system-volume refusal was added in 0.6.95 so the wizard could
 * stop before writing. It also has to be escapable for a DRY RUN: the app's
 * preflight needs to report `targetsIncludeSystemVolume` so it can offer
 * "restore after reboot into recovery" instead of only "boot the media"
 * (field report 2026-11-01).
 */
describe('RestoreEngine running-system-volume guard', () => {
  let dir: string;
  let imagePath: string;

  function systemDiskEnumerator(): DiskEnumerator {
    return {
      getDisks: vi.fn(async () => [
        {
          index: 1,
          model: 'SYSDISK',
          size: 1_000_000_000,
          serial: 'SYS',
          partitions: [
            { partitionIndex: 1, offset: 1048576, size: 8192, isSystem: true, isBoot: true, driveLetter: 'C:' }
          ]
        }
      ]),
      getPartitions: vi.fn(async () => []),
      isDiskBlank: vi.fn(() => false),
      getPhysicalDrivePath: vi.fn((i: number) => `\\\\.\\PhysicalDrive${i}`),
      getVolumePath: vi.fn(async () => null)
    } as unknown as DiskEnumerator;
  }

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-restore-sysvol-'));
    imagePath = path.join(dir, 'image.opbs');
    writeImage(imagePath);
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('refuses to plan a restore over the volume Windows is running from', async () => {
    const engine = new RestoreEngine(systemDiskEnumerator());
    await expect(engine.buildJob({ imagePath, targetDiskIndex: 1, targetPartitions: [0] })).rejects.toThrow(
      /Refusing to restore onto/
    );
  });

  it('names the ways out, not just the recovery media', async () => {
    const engine = new RestoreEngine(systemDiskEnumerator());
    const error = await engine
      .buildJob({ imagePath, targetDiskIndex: 1, targetPartitions: [0] })
      .then(() => null)
      .catch((e: Error) => e);
    expect(error?.message).toMatch(/Restore after reboot into recovery/);
    expect(error?.message).toMatch(/recovery stage/);
    expect(error?.message).toMatch(/recovery media/);
  });

  it('builds the plan when the caller asked for it (preflight)', async () => {
    const engine = new RestoreEngine(systemDiskEnumerator());
    const job = await engine.buildJob(
      { imagePath, targetDiskIndex: 1, targetPartitions: [0] },
      { allowRunningSystemVolume: true }
    );
    expect(job.targets).toHaveLength(1);
    expect(job.targets[0].offset).toBe(1048576);
  });

  it('still allows a data partition that merely shares the system disk', async () => {
    const engine = new RestoreEngine(systemDiskEnumerator());
    // Same disk, different offset: not the live volume, so no guard at all.
    const job = await engine.buildJob({
      imagePath,
      targetDiskIndex: 1,
      targetPartitions: [0],
      targetLayout: [{ partitionIndex: 0, offset: 5_242_880 }],
      acknowledgeLayout: true
    });
    expect(job.targets[0].offset).toBe(5_242_880);
  });
});

/**
 * NTFS's dirty bit travels with the image: a capture of a mounted volume has
 * it set, so the restored volume is one Windows considers dirty and the first
 * boot schedules a repair. A tester who hit this (2026-11-02) read the
 * resulting "Restart to repair drive errors" prompt as the restore having
 * broken their disk. Warn when the plan is built, where the decision is made.
 */
describe('RestoreEngine dirty-flag warning', () => {
  let dir: string;
  let imagePath: string;

  function writeWithVolumeFlags(flags: number): void {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-restore-dirty-'));
    imagePath = path.join(dir, 'image.opbs');
    const vol = buildCanonicalNtfsVolumeData({ totalClusters: 64, volumeFlags: flags });
    vol.writeUInt16LE(0xaa55, 510);
    writeImage(imagePath, undefined, { partitionPayload: vol });
  }

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('warns up front that the first boot will want a repair', async () => {
    writeWithVolumeFlags(VOLUME_FLAG_DIRTY);
    const engine = new RestoreEngine(createFakeEnumerator());
    const job = await engine.buildJob({ imagePath, targetDiskIndex: 1, targetPartitions: [0] });

    const warning = (job.warnings ?? []).find((w) => /dirty/i.test(w));
    expect(warning).toBeDefined();
    // Name the prompt the user will actually see, or the warning is useless.
    expect(warning).toContain('Restart to repair drive errors');
    expect(warning).toContain('not the restore');
    // And the consequence, not just the symptom: a tester lost a browser
    // profile to this repair (2026-11-02) and the earlier wording did not say
    // it could happen.
    expect(warning).toContain('discard files');
    expect(warning).toContain('Close open applications');
  });

  it('says nothing for a volume captured clean', async () => {
    writeWithVolumeFlags(0);
    const engine = new RestoreEngine(createFakeEnumerator());
    const job = await engine.buildJob({ imagePath, targetDiskIndex: 1, targetPartitions: [0] });

    expect((job.warnings ?? []).some((w) => /dirty/i.test(w))).toBe(false);
  });

  it('does not fail the plan — a dirty image is a fact to report, not a gate', async () => {
    writeWithVolumeFlags(VOLUME_FLAG_DIRTY);
    const engine = new RestoreEngine(createFakeEnumerator());
    const job = await engine.buildJob({ imagePath, targetDiskIndex: 1, targetPartitions: [0] });
    expect(job.targets).toHaveLength(1);
  });
});

describe('RestoreEngine hardware adaptation preflight', () => {
  let dir: string;
  let imagePath: string;
  let drivers: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-restore-adapt-'));
    imagePath = path.join(dir, 'image.opbs');
    writeImage(imagePath);
    drivers = path.join(dir, 'drivers');
    fs.mkdirSync(drivers, { recursive: true });
    fs.writeFileSync(path.join(drivers, 'net.inf'), '[Version]\r\n');
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('forwards Phase 1-3 options and rejects invalid boot refresh options', async () => {
    const engine = new RestoreEngine(createFakeEnumerator());
    const hardwareAdapt = {
      driverPaths: [drivers],
      refreshBootFiles: true,
      bootFirmware: 'uefi' as const,
      bootPartitionRoot: 'S:\\'
    };
    const base = { imagePath, targetDiskIndex: 1, targetPartitions: [0], hardwareAdapt };
    const job = await engine.buildJob(base);
    expect(job.hardwareAdapt).toMatchObject({
      driverPaths: [drivers],
      refreshBootFiles: true,
      bootFirmware: 'uefi',
      bootPartitionRoot: 'S:\\'
    });

    await expect(
      engine.buildJob({ ...base, hardwareAdapt: { ...hardwareAdapt, bootFirmware: 'biosx' as never } })
    ).rejects.toThrow(/bootFirmware must be 'uefi' or 'bios'/);
    await expect(
      engine.buildJob({ ...base, hardwareAdapt: { ...hardwareAdapt, bootPartitionRoot: path.join(dir, 'esp') } })
    ).rejects.toThrow(/bootPartitionRoot must be a drive root/);
    await expect(
      engine.buildJob({ ...base, hardwareAdapt: { ...hardwareAdapt, refreshBootFiles: 'yes' as never } })
    ).rejects.toThrow(/refreshBootFiles must be a boolean/);
  });
});
