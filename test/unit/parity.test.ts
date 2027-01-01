import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  encodeHeader,
  encodePartitionEntry,
  encodeBlockIndexEntry,
  encodeBlockFrame,
  compressBlock,
  crc32,
  readImageInfo,
  verifyImage,
  deriveImageKey,
  newImageCipher,
  metadataFromCipher,
  IMAGE_VERSION,
  FLAG_HAS_BLOCK_INDEX,
  COMPRESSION_ZSTD,
  COMPRESSION_NONE,
  HEADER_SIZE,
  PARTITION_TABLE_ENTRY_SIZE,
  BLOCK_INDEX_ENTRY_SIZE,
  PartitionEntryMeta,
  BlockRecord,
  ImageHeader
} from '../../src/main/imaging/image-format';
import {
  buildParity,
  buildParityAsync,
  verifyParity,
  repairParityBlock,
  paritySidecarPath,
  readParity,
  frameLength,
  ParityWriter,
  PARITY_GROUP_SIZE,
  xorInto,
  xorIntoFallback
} from '../../src/main/imaging/parity';
import { classifyImage } from '../../src/main/imaging/scrub';
import { writeMultiVolumeImage } from '../helpers/opbs-image';

const BLOCK = 64 * 1024;

function writeImageFromBytes(
  imagePath: string,
  raw: Buffer,
  blockSize: number,
  compressionId = COMPRESSION_ZSTD,
  timestamp = Date.now(),
  cipher?: { cipherId: number; salt: Buffer; kdfIterations: number; key: Buffer }
): BlockRecord[] {
  const partition: PartitionEntryMeta = {
    partitionIndex: 0,
    size: raw.length,
    offsetOnDisk: 0,
    firstBlockFileOffset: 0,
    blockCount: Math.ceil(raw.length / blockSize)
  };
  const header: ImageHeader = {
    version: IMAGE_VERSION,
    timestamp,
    totalBytes: raw.length,
    blockSize,
    compressionId,
    partitionCount: 1,
    flags: FLAG_HAS_BLOCK_INDEX,
    blockIndexOffset: 0,
    cipherId: cipher?.cipherId ?? 0,
    kdfIterations: cipher?.kdfIterations ?? 0,
    salt: cipher?.salt ?? Buffer.alloc(16),
    baseImagePath: '',
    sourceDiskModel: '',
    sourceDiskSerial: ''
  };

  const fd = fs.openSync(imagePath, 'w+');
  fs.writeSync(fd, encodeHeader(header), 0, HEADER_SIZE, 0);
  fs.writeSync(fd, Buffer.alloc(PARTITION_TABLE_ENTRY_SIZE), 0, PARTITION_TABLE_ENTRY_SIZE, HEADER_SIZE);

  const blocks: BlockRecord[] = [];
  let cursor = HEADER_SIZE + PARTITION_TABLE_ENTRY_SIZE;
  partition.firstBlockFileOffset = cursor;
  for (let b = 0; b < partition.blockCount; b++) {
    const start = b * blockSize;
    const blockRaw = raw.subarray(start, Math.min(start + blockSize, raw.length));
    const comp = compressBlock(blockRaw, compressionId, 3);
    const frame = encodeBlockFrame(blockRaw, comp, cipher ?? null);
    fs.writeSync(fd, frame, 0, frame.length, cursor);
    blocks.push({
      partitionIndex: 0,
      blockIndex: b,
      fileOffset: cursor,
      rawSize: blockRaw.length,
      compSize: cipher ? comp.length : frame.length - 16,
      rawCrc32: crc32(blockRaw)
    });
    cursor += frame.length;
  }

  const blockIndexOffset = cursor;
  const countBuf = Buffer.alloc(8);
  countBuf.writeBigUInt64LE(BigInt(blocks.length));
  fs.writeSync(fd, countBuf, 0, 8, cursor);
  cursor += 8;
  for (const block of blocks) {
    const entryBuf = encodeBlockIndexEntry(block);
    fs.writeSync(fd, entryBuf, 0, BLOCK_INDEX_ENTRY_SIZE, cursor);
    cursor += BLOCK_INDEX_ENTRY_SIZE;
  }

  fs.writeSync(fd, encodePartitionEntry(partition), 0, PARTITION_TABLE_ENTRY_SIZE, HEADER_SIZE);
  const patched = Buffer.alloc(HEADER_SIZE);
  fs.readSync(fd, patched, 0, HEADER_SIZE, 0);
  patched.writeBigUInt64LE(BigInt(blockIndexOffset), 40);
  fs.writeSync(fd, patched, 0, HEADER_SIZE, 0);
  fs.closeSync(fd);

  return blocks;
}

function makeRaw(blocks: number, seed = 3): Buffer {
  const raw = Buffer.alloc(blocks * BLOCK);
  for (let i = 0; i < raw.length; i++) raw[i] = (i * seed + 7) & 0xff;
  return raw;
}

function corruptFrame(imagePath: string, block: BlockRecord, byteOffset: number): void {
  const fd = fs.openSync(imagePath, 'r+');
  const pos = block.fileOffset + 16 + byteOffset;
  const buf = Buffer.alloc(1);
  fs.readSync(fd, buf, 0, 1, pos);
  buf[0] = buf[0] ^ 0xff;
  fs.writeSync(fd, buf, 0, 1, pos);
  fs.closeSync(fd);
}

describe('parity XOR', () => {
  it('native xorInto matches the JS fallback across lengths and alignments', () => {
    const seed = Buffer.alloc(4096 + 37);
    for (let i = 0; i < seed.length; i++) seed[i] = (i * 73 + 19) & 0xff;
    for (const length of [0, 1, 2, 7, 8, 15, 16, 31, 32, 33, 255, 256, 4096, seed.length]) {
      const src = Buffer.alloc(length);
      seed.copy(src, 0, 0, length);
      const nativeTarget = Buffer.alloc(length, 0x5a);
      const jsTarget = Buffer.alloc(length, 0x5a);
      xorInto(nativeTarget, src, length);
      xorIntoFallback(jsTarget, src, length);
      expect(nativeTarget.equals(jsTarget)).toBe(true);
    }
    // Offset (unaligned) slices exercise the word loop on shifted addresses.
    const src = seed.subarray(13, 13 + 1000);
    const a = Buffer.alloc(1000, 0x33);
    const b = Buffer.alloc(1000, 0x33);
    xorInto(a.subarray(1), src, 998);
    xorIntoFallback(b.subarray(1), src, 998);
    expect(a.equals(b)).toBe(true);
  });

  it('incremental ParityWriter is byte-identical with native and fallback XOR', () => {
    const nativeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-parity-native-'));
    const jsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-parity-js-'));
    try {
      const frames: Buffer[] = [];
      const members = [];
      for (let i = 0; i < 70; i++) {
        const frame = Buffer.alloc(300 + ((i * 197) % 1400));
        for (let j = 0; j < frame.length; j++) frame[j] = (i * 31 + j * 13) & 0xff;
        frames.push(frame);
        members.push({
          blockIndex: i,
          fileOffset: 256 + i * 100000,
          frameLen: frame.length,
          volumeIndex: i >= 60 ? 1 : undefined
        });
      }
      const writeSidecar = (root: string, useFallback: boolean): string => {
        const p = path.join(root, 'img.opbs');
        const writer = new ParityWriter(p, 65536, useFallback ? { xor: xorIntoFallback } : {});
        for (let i = 0; i < frames.length; i++) writer.add(members[i], frames[i]);
        const report = writer.finish();
        expect(report.groups).toBe(3);
        expect(report.blocksProtected).toBe(70);
        return fs.readFileSync(paritySidecarPath(p)).toString('base64');
      };
      expect(writeSidecar(nativeDir, false)).toBe(writeSidecar(jsDir, true));
      const parsed = readParity(path.join(nativeDir, 'img.opbs'));
      expect(parsed.groups.map((g) => g.members.length)).toEqual([31, 31, 8]);
      expect(parsed.groups[2].members[5].volumeIndex).toBe(1);
    } finally {
      fs.rmSync(nativeDir, { recursive: true, force: true });
      fs.rmSync(jsDir, { recursive: true, force: true });
    }
  });

  it('keeps group boundaries and tail drops unchanged across batching', () => {
    for (const blocks of [1, 2, 30, 31, 32, 61, 62, 63]) {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-parity-bounds-'));
      try {
        const p = path.join(dir, 'bounds.opbs');
        const writer = new ParityWriter(p, 4096);
        const frame = Buffer.alloc(128, 0x7c);
        for (let i = 0; i < blocks; i++) {
          writer.add({ blockIndex: i, fileOffset: i * 128, frameLen: frame.length }, frame);
        }
        const report = writer.finish();
        const full = Math.floor(blocks / PARITY_GROUP_SIZE);
        const tail = blocks % PARITY_GROUP_SIZE;
        const expectedGroups = full + (tail >= 2 ? 1 : 0);
        const expectedProtected = full * PARITY_GROUP_SIZE + (tail >= 2 ? tail : 0);
        expect(report.groups).toBe(expectedGroups);
        expect(report.blocksProtected).toBe(expectedProtected);
        expect(readParity(p).groups).toHaveLength(report.groups);
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });
});

describe('parity (XOR repair)', () => {
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-parity-'));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('builds a sidecar and verifies cleanly', () => {
    const imagePath = path.join(dir, 'img.opbs');
    writeImageFromBytes(imagePath, makeRaw(40), BLOCK);

    const report = buildParity(imagePath);
    expect(report.groups).toBeGreaterThan(0);
    expect(report.blocksProtected).toBe(40);
    expect(fs.existsSync(paritySidecarPath(imagePath))).toBe(true);
    expect(verifyParity(imagePath).ok).toBe(true);
  });

  it('detects a corrupted block and repairs it back to the exact stored bytes', async () => {
    const imagePath = path.join(dir, 'img.opbs');
    const blocks = writeImageFromBytes(imagePath, makeRaw(40), BLOCK);
    buildParity(imagePath);

    const victim = blocks[5];
    corruptFrame(imagePath, victim, 10);

    expect(verifyParity(imagePath).ok).toBe(false);
    const before = classifyImage(imagePath);
    const bad = before.checks.find((c) => c.blockIndex === 5);
    expect(bad?.ok).toBe(false);
    expect(before.checks.filter((c) => !c.ok).length).toBe(1);

    const repair = repairParityBlock(imagePath, 5);
    expect(repair.repaired).toBe(true);

    const after = classifyImage(imagePath);
    expect(after.checks.filter((c) => !c.ok).length).toBe(0);
    const verified = await verifyImage(imagePath);
    expect(verified.ok).toBe(true);
    expect(verifyParity(imagePath).ok).toBe(true);
  });

  it('repairs without needing a passphrase for encrypted images', async () => {
    const imagePath = path.join(dir, 'enc.opbs');
    const passphrase = 'correct horse battery staple';
    const cipher = newImageCipher(passphrase);
    const meta = metadataFromCipher(cipher);
    const raw = makeRaw(6, 11);
    const blocks = writeImageFromBytes(imagePath, raw, BLOCK, COMPRESSION_ZSTD, Date.now(), {
      cipherId: meta.cipherId,
      salt: Buffer.from(meta.saltHex, 'hex'),
      kdfIterations: meta.kdfIterations,
      key: cipher.key
    });
    buildParity(imagePath);

    const victim = blocks[2];
    corruptFrame(imagePath, victim, 20);

    // Key-less detect: frame-level structural scan flags corruption but cannot
    // decompress; either way repair must not need the key.
    const repair = repairParityBlock(imagePath, victim.blockIndex);
    expect(repair.repaired).toBe(true);

    // Confirm with the key: the repaired image verifies and raw data intact.
    const key = deriveImageKey(passphrase, readImageInfo(imagePath).header.salt, meta.kdfIterations);
    const verified = await verifyImage(imagePath, key);
    expect(verified.ok).toBe(true);
    const after = classifyImage(imagePath, passphrase);
    expect(after.checks.filter((c) => !c.ok).length).toBe(0);
    expect(verifyParity(imagePath).ok).toBe(true);
  });

  it('refuses repair when two blocks in a group are damaged', () => {
    const imagePath = path.join(dir, 'img.opbs');
    const blocks = writeImageFromBytes(imagePath, makeRaw(40), BLOCK);
    buildParity(imagePath);

    const a = blocks[0];
    const b = blocks[1];
    corruptFrame(imagePath, a, 5);
    corruptFrame(imagePath, b, 5);

    expect(() => repairParityBlock(imagePath, a.blockIndex)).toThrow();
    const scan = classifyImage(imagePath);
    expect(scan.checks.filter((c) => !c.ok).length).toBe(2);
  });

  it('is self-consistent with the PAR2-style group size', () => {
    const imagePath = path.join(dir, 'img.opbs');
    writeImageFromBytes(imagePath, makeRaw(PARITY_GROUP_SIZE + 2), BLOCK);
    const report = buildParity(imagePath);
    expect(report.groups).toBe(2);
    expect(report.blocksProtected).toBe(PARITY_GROUP_SIZE + 2);
  });
});

describe('parity (multi-volume images)', () => {
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-parity-mv-'));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('builds, verifies, detects and repairs frames across volumes', async () => {
    const imagePath = path.join(dir, 'mv.opbs');
    const blocks = writeMultiVolumeImage(imagePath, makeRaw(12), BLOCK, 300 * 1024, {
      compressionId: COMPRESSION_NONE
    });
    expect(fs.existsSync(`${imagePath}.001`)).toBe(true);
    expect(fs.existsSync(`${imagePath}.002`)).toBe(true);

    const report = buildParity(imagePath);
    expect(report.blocksProtected).toBe(12);
    expect(verifyParity(imagePath).ok).toBe(true);

    // Victim lives in .001 (blocks 4-7): a base-file read would miss this
    // corruption entirely, so verify must fail and repair must rewrite the
    // frame inside .001 with the exact original bytes.
    const victim = blocks[6];
    expect(victim.volumeIndex).toBe(1);
    const victimPath = `${imagePath}.001`;
    const frameLen = frameLength(victim.compSize, 0);
    const original = Buffer.alloc(frameLen);
    let fd = fs.openSync(victimPath, 'r');
    fs.readSync(fd, original, 0, frameLen, victim.fileOffset);
    fs.closeSync(fd);

    const corrupted = Buffer.from(original);
    corrupted[16 + 10] ^= 0xff;
    fd = fs.openSync(victimPath, 'r+');
    fs.writeSync(fd, corrupted, 0, frameLen, victim.fileOffset);
    fs.closeSync(fd);

    expect(verifyParity(imagePath).ok).toBe(false);

    const repair = repairParityBlock(imagePath, victim.blockIndex);
    expect(repair.repaired).toBe(true);

    const restored = Buffer.alloc(frameLen);
    fd = fs.openSync(victimPath, 'r');
    fs.readSync(fd, restored, 0, frameLen, victim.fileOffset);
    fs.closeSync(fd);
    expect(restored.equals(original)).toBe(true);

    expect(verifyParity(imagePath).ok).toBe(true);
    const scan = classifyImage(imagePath);
    expect(scan.checks.filter((c) => !c.ok)).toHaveLength(0);
    const verified = await verifyImage(imagePath);
    expect(verified.ok).toBe(true);
  });

  it('classifies every block of a multi-volume image cleanly', () => {
    const imagePath = path.join(dir, 'mv-scan.opbs');
    writeMultiVolumeImage(imagePath, makeRaw(12), BLOCK, 300 * 1024, {
      compressionId: COMPRESSION_NONE
    });

    const scan = classifyImage(imagePath);
    expect(scan.checks).toHaveLength(12);
    expect(scan.checks.filter((c) => !c.ok)).toHaveLength(0);
  });

  it('parses v1 sidecars written before multi-volume support', () => {
    const imagePath = path.join(dir, 'v1.opbs');
    const blocks = writeImageFromBytes(imagePath, makeRaw(4), BLOCK);

    // Hand-roll a v1 sidecar: 16-byte member entries without a volume index,
    // parity payload = XOR of the stored frames (same rule as buildParity).
    const nameBuf = Buffer.from(path.basename(imagePath), 'utf-8');
    const lens = blocks.map((b) => frameLength(b.compSize, 0));
    const parityLen = Math.max(...lens);
    const headerLen = 24 + nameBuf.length;
    const total = headerLen + 8 + blocks.length * 16 + parityLen;
    const sidecar = Buffer.alloc(total);
    sidecar.write('OPAR', 0, 'ascii');
    sidecar.writeUInt16LE(1, 4);
    sidecar.writeUInt16LE(0, 6);
    sidecar.writeUInt32LE(PARITY_GROUP_SIZE, 8);
    sidecar.writeUInt32LE(BLOCK, 12);
    sidecar.writeUInt32LE(1, 16);
    sidecar.writeUInt32LE(nameBuf.length, 20);
    nameBuf.copy(sidecar, 24);

    let cursor = headerLen;
    sidecar.writeUInt16LE(blocks.length, cursor);
    sidecar.writeUInt16LE(0, cursor + 2);
    sidecar.writeUInt32LE(parityLen, cursor + 4);
    cursor += 8;

    const parityPayload = Buffer.alloc(parityLen);
    const imgFd = fs.openSync(imagePath, 'r');
    const frameBuf = Buffer.alloc(parityLen);
    for (let i = 0; i < blocks.length; i++) {
      const block = blocks[i];
      sidecar.writeUInt32LE(block.blockIndex, cursor);
      sidecar.writeBigUInt64LE(BigInt(block.fileOffset), cursor + 4);
      sidecar.writeUInt32LE(lens[i], cursor + 12);
      cursor += 16;

      frameBuf.fill(0);
      fs.readSync(imgFd, frameBuf, 0, lens[i], block.fileOffset);
      for (let b = 0; b < lens[i]; b++) parityPayload[b] ^= frameBuf[b];
    }
    fs.closeSync(imgFd);
    parityPayload.copy(sidecar, cursor);
    fs.writeFileSync(paritySidecarPath(imagePath), sidecar);

    const parsed = readParity(imagePath);
    expect(parsed.version).toBe(1);
    expect(parsed.groups).toHaveLength(1);
    expect(parsed.groups[0].members).toHaveLength(4);
    expect(parsed.groups[0].members[0].volumeIndex).toBeUndefined();
    expect(parsed.groups[0].members[0].fileOffset).toBe(blocks[0].fileOffset);
    expect(verifyParity(imagePath).ok).toBe(true);
  });
});

describe('parity build size-limit preflight', () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-parity-limit-'));
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('refuses before writing when the sidecar cannot fit maxBytes', () => {
    const imagePath = path.join(dir, 'img.opbs');
    writeImageFromBytes(imagePath, makeRaw(20), BLOCK);
    expect(() => buildParity(imagePath, undefined, { maxBytes: 128 })).toThrow(/file size limit/i);
    expect(fs.existsSync(paritySidecarPath(imagePath))).toBe(false);

    // A sufficient limit still builds normally.
    const report = buildParity(imagePath, undefined, { maxBytes: 1024 * 1024 });
    expect(report.groups).toBe(1);
    expect(fs.existsSync(paritySidecarPath(imagePath))).toBe(true);
  });

  it('passes maxBytes through the async worker and fails fast', async () => {
    const imagePath = path.join(dir, 'img.opbs');
    writeImageFromBytes(imagePath, makeRaw(20), BLOCK);
    await expect(buildParityAsync(imagePath, undefined, { maxBytes: 128 })).rejects.toThrow(
      /file size limit/i
    );
    expect(fs.existsSync(paritySidecarPath(imagePath))).toBe(false);
  });
});

describe('parity async (worker thread)', () => {
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-parity-async-'));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('produces a byte-identical sidecar to the sync build', async () => {
    const imagePath = path.join(dir, 'img.opbs');
    writeImageFromBytes(imagePath, makeRaw(40), BLOCK);

    const report = await buildParityAsync(imagePath);
    expect(report.groups).toBeGreaterThan(0);
    expect(report.blocksProtected).toBe(40);

    const asyncBytes = fs.readFileSync(paritySidecarPath(imagePath));

    // Rebuild synchronously over the same image and compare raw bytes: the
    // sidecar format carries no timestamps, so the two must match exactly.
    const syncReport = buildParity(imagePath);
    const syncBytes = fs.readFileSync(paritySidecarPath(imagePath));

    expect(report).toEqual(syncReport);
    expect(Buffer.compare(asyncBytes, syncBytes)).toBe(0);
    expect(verifyParity(imagePath).ok).toBe(true);
  });

  it('streams monotonic per-group progress that ends at the total', async () => {
    const imagePath = path.join(dir, 'img.opbs');
    writeImageFromBytes(imagePath, makeRaw(PARITY_GROUP_SIZE * 2 + 5), BLOCK);

    const progress: Array<[number, number]> = [];
    const report = await buildParityAsync(imagePath, (done, total) => {
      progress.push([done, total]);
    });

    expect(progress.length).toBe(report.groups);
    for (let i = 0; i < progress.length; i++) {
      expect(progress[i][0]).toBe(i + 1);
      expect(progress[i][1]).toBe(report.groups);
    }
    expect(progress[progress.length - 1][0]).toBe(progress[progress.length - 1][1]);
  });

  it('rejects for a missing image and leaves no sidecar behind', async () => {
    const imagePath = path.join(dir, 'missing.opbs');
    await expect(buildParityAsync(imagePath)).rejects.toThrow();
    expect(fs.existsSync(paritySidecarPath(imagePath))).toBe(false);
  });

  it('stops the incremental writer before the sidecar crosses a file size limit', () => {
    const imagePath = path.join(dir, 'streamed.opbs');
    const writer = new ParityWriter(imagePath, 4096, { maxBytes: 512 });
    const frame = Buffer.alloc(64, 0xab);
    expect(() => {
      for (let i = 0; i < 100; i++) {
        writer.add({ blockIndex: i, fileOffset: i * frame.length, frameLen: frame.length }, frame);
      }
    }).toThrow(/file size limit/);
    writer.abort();
    expect(fs.existsSync(paritySidecarPath(imagePath))).toBe(false);
  });
});