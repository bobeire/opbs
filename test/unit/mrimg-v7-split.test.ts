import { afterAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import {
  MRIMG_V7_MAGIC,
  MRIMG_V7_TRAILER_SIZE,
  MR_V7_PART_REC_TAIL,
  MR_V7_RECORD_SIZE,
  clearMacriumInfoCache,
  macriumRestoreRefusal,
  macriumUnsupportedReason,
  readMacriumImage,
  readMacriumImageSummary
} from '../../src/main/imaging/mrimg/mrimg-format';
import { openMacriumPartitionReader } from '../../src/main/imaging/mrimg/mrimg-reader';

const BLOCK = 4096;
const FRAME_LEN = 17; // 9-byte QuickLZ header + 4-byte control word + 3-byte token + 1 literal

interface BlockSpec {
  fill: number;
  tail: number;
  frame: Buffer;
  raw: Buffer;
  md5: Buffer;
}

/**
 * Compressed QuickLZ block: one RLE token fills 4095 bytes, one literal byte
 * ends the 4096-byte block. Every block has distinct content and a matching md5.
 */
function makeBlock(fill: number, tail: number): BlockSpec {
  const raw = Buffer.alloc(BLOCK, fill);
  raw[BLOCK - 1] = tail;
  const header = Buffer.alloc(9);
  header[0] = 0x03;
  header.writeUInt32LE(FRAME_LEN, 1);
  header.writeUInt32LE(BLOCK, 5);
  const cword = Buffer.alloc(4);
  cword.writeUInt32LE(0x80000001, 0);
  const fetch = Buffer.from([0xff, 0xff, fill]);
  const frame = Buffer.concat([header, cword, fetch, Buffer.from([tail])]);
  return { fill, tail, frame, raw, md5: createHash('md5').update(raw).digest() };
}

const p1 = [makeBlock(0x11, 0xa1), makeBlock(0x12, 0xa2), makeBlock(0x13, 0xa3)];
const p2 = [makeBlock(0x21, 0xb1), makeBlock(0x22, 0xb2), makeBlock(0x23, 0xb3)];

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-mrimg-split-'));
afterAll(() => {
  clearMacriumInfoCache();
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

function partName(part: number): string {
  return `SPLITFIX-00-${String(part).padStart(2, '0')}.mrimg`;
}

function partPath(dir: string, part: number): string {
  return path.join(dir, partName(part));
}

function markerPath(part: number): string {
  return `C:\\Backups\\${partName(part)}`;
}

function writeFrame(target: Buffer, offset: number, block: BlockSpec): void {
  block.frame.copy(target, offset);
}

/** Write a 30-byte-record section at rec0; record 0's file number overlaps count. */
function writeSection(footer: Buffer, rec0: number, records: Array<{ file: number; offset: number; md5: Buffer }>): number {
  footer.writeUInt32LE(records.length, rec0 + 2);
  records.forEach((record, index) => {
    const rec = rec0 + index * MR_V7_RECORD_SIZE;
    if (index > 0) footer.writeUInt16LE(record.file, rec + 4);
    footer.writeBigUInt64LE(BigInt(record.offset), rec + 6);
    record.md5.copy(footer, rec + 14);
  });
  return rec0 + records.length * MR_V7_RECORD_SIZE;
}

function writeMarker(footer: Buffer, at: number, part: number, real: boolean): number {
  const text = markerPath(part);
  footer[at - 1] = text.length;
  footer.write(text, at, 'latin1');
  if (real) {
    return at + text.length + MR_V7_PART_REC_TAIL;
  }
  // Fixed-size split-part list entry: 6 padding bytes before the next length.
  return at + text.length + 6;
}

/**
 * Build a three-part v7 split fixture with two partitions:
 *  - partition 1 blocks: part0 offset 0, part0 offset 64, part1 offset 0
 *  - partition 2 blocks: part1 offset 64, part1 offset 128, part2 offset 0
 * The final part carries the footer with both index sections. Each section is
 * preceded by a list of length-prefixed part paths (decoys rejected by scan)
 * whose last entry names the part where that partition's data ends.
 */
function buildSplitFixture(
  dir: string,
  omitParts: number[] = [],
  options: { indexOnlyFinalPart?: boolean } = {}
): { part0: string; part1: string; part2: string } {
  fs.mkdirSync(dir, { recursive: true });
  const indexOnly = options.indexOnlyFinalPart === true;
  const metaOff = 512;
  const headerPath = markerPath(2);
  const pathLen = headerPath.length;
  const xml =
    '<?xml version="1.0" encoding="UTF-8"?><backup>' +
    '<method>3</method><backup_type>0</backup_type><aes>0</aes><netbios>TEST</netbios>' +
    '<image_entry><disk>1</disk><partition>1</partition><BitLocker>0</BitLocker></image_entry>' +
    '<image_entry><disk>1</disk><partition>2</partition><BitLocker>0</BitLocker></image_entry>' +
    '</backup>';

  const footer = Buffer.alloc(32_768);
  footer[12] = pathLen;
  footer.write(headerPath, 13, 'latin1');
  const xmlStart = 512;
  footer.writeUInt16LE(xml.length, xmlStart - 2);
  footer.write(xml, xmlStart, 'latin1');

  let pos = 2048;
  // Partition 1: a decoy list entry for part0, then the real marker (part1).
  pos = writeMarker(footer, pos, 0, false);
  let rec0 = writeMarker(footer, pos, 1, true);
  pos = writeSection(footer, rec0, [
    { file: 0, offset: 0, md5: p1[0].md5 },
    { file: 0, offset: 64, md5: p1[1].md5 },
    { file: 1, offset: 0, md5: p1[2].md5 }
  ]);

  // Partition 2: fixed-size list decoys for parts 0 and 1, then real marker part2.
  pos += 64;
  pos = writeMarker(footer, pos, 0, false);
  pos = writeMarker(footer, pos, 1, false);
  rec0 = writeMarker(footer, pos, 2, true);
  pos = writeSection(
    footer,
    rec0,
    indexOnly
      ? [
          // Every block lives in a data part; the final part is metadata only.
          { file: 1, offset: 64, md5: p2[0].md5 },
          { file: 1, offset: 128, md5: p2[1].md5 },
          { file: 1, offset: 192, md5: p2[2].md5 }
        ]
      : [
          { file: 1, offset: 64, md5: p2[0].md5 },
          { file: 1, offset: 128, md5: p2[1].md5 },
          { file: 2, offset: 0, md5: p2[2].md5 }
        ]
  );
  const footerLength = pos + MRIMG_V7_TRAILER_SIZE;
  const trailer = footer.subarray(footerLength - MRIMG_V7_TRAILER_SIZE, footerLength);
  // An index-only final part stores the footer from offset 0 (metaOff=0).
  trailer.writeBigUInt64LE(BigInt(indexOnly ? 0 : metaOff), 6);
  Buffer.from(MRIMG_V7_MAGIC, 'latin1').copy(trailer, 14);
  trailer[35] = 0;

  const part0 = Buffer.alloc(64 + FRAME_LEN);
  writeFrame(part0, 0, p1[0]);
  writeFrame(part0, 64, p1[1]);
  const part1 = Buffer.alloc((indexOnly ? 192 : 128) + FRAME_LEN);
  writeFrame(part1, 0, p1[2]);
  writeFrame(part1, 64, p2[0]);
  writeFrame(part1, 128, p2[1]);
  if (indexOnly) writeFrame(part1, 192, p2[2]);
  const part2 = Buffer.alloc(indexOnly ? footerLength : metaOff + footerLength);
  if (indexOnly) {
    footer.subarray(0, footerLength).copy(part2, 0);
  } else {
    writeFrame(part2, 0, p2[2]);
    footer.subarray(0, footerLength).copy(part2, metaOff);
  }

  for (const part of [0, 1, 2]) {
    if (omitParts.includes(part)) continue;
    const data = part === 0 ? part0 : part === 1 ? part1 : part2;
    fs.writeFileSync(partPath(dir, part), data);
  }
  return { part0: partPath(dir, 0), part1: partPath(dir, 1), part2: partPath(dir, 2) };
}

describe('mrimg v7 split sets', () => {
  it('routes each index record to its part and reads every block (issue #17)', () => {
    clearMacriumInfoCache();
    const dir = path.join(tmpRoot, 'full');
    const paths = buildSplitFixture(dir);
    const info = readMacriumImage(paths.part0);

    expect(info.format).toBe('mrimg-v7');
    expect(info.splitFile).toBe(true);
    expect(Object.keys(info.splitFiles ?? {}).map(Number).sort((a, b) => a - b)).toEqual([0, 1, 2]);
    expect(info.splitMissing).toBeUndefined();
    expect(macriumUnsupportedReason(info)).toBeNull();
    expect(macriumRestoreRefusal(info)).toBeNull();
    expect(info.partitions).toHaveLength(2);
    expect(info.partitions.map((p) => p.blockCount)).toEqual([3, 3]);
    expect(info.partitions.map((p) => p.blockSize)).toEqual([BLOCK, BLOCK]);
    // Record 0 carries the right part even though its file-number bytes overlap
    // the section count (record 0 of partition 2 is in part1, not part0).
    expect(info.partitions[0].blocks.map((b) => b.fileNumber)).toEqual([0, 0, 1]);
    expect(info.partitions[1].blocks.map((b) => b.fileNumber)).toEqual([1, 1, 2]);

    const reader0 = openMacriumPartitionReader(info, 0);
    for (let i = 0; i < p1.length; i++) {
      expect(reader0.read(i * BLOCK, BLOCK).equals(p1[i].raw)).toBe(true);
    }
    const reader1 = openMacriumPartitionReader(info, 1);
    for (let i = 0; i < p2.length; i++) {
      expect(reader1.read(i * BLOCK, BLOCK).equals(p2[i].raw)).toBe(true);
    }
  });

  it('opens the same set from the last part and parses a summary', () => {
    clearMacriumInfoCache();
    const dir = path.join(tmpRoot, 'from-last');
    const paths = buildSplitFixture(dir);
    const info = readMacriumImage(paths.part2);
    expect(info.splitFile).toBe(true);
    expect(macriumUnsupportedReason(info)).toBeNull();
    expect(openMacriumPartitionReader(info, 1).read(2 * BLOCK, BLOCK).equals(p2[2].raw)).toBe(true);

    const summary = readMacriumImageSummary(paths.part0);
    expect(summary.splitFile).toBe(true);
    expect(summary.partitions).toHaveLength(2);
    expect(summary.partitions.map((p) => p.blockCount)).toEqual([3, 3]);
  });

  it('reads a set whose final part carries only the footer/index (metaOff=0)', () => {
    clearMacriumInfoCache();
    const dir = path.join(tmpRoot, 'index-only');
    const paths = buildSplitFixture(dir, [], { indexOnlyFinalPart: true });
    const info = readMacriumImage(paths.part0);

    expect(info.format).toBe('mrimg-v7');
    expect(info.splitFile).toBe(true);
    expect(info.splitMissing).toBeUndefined();
    expect(info.partitions.map((p) => p.blockCount)).toEqual([3, 3]);
    // Partition 2 blocks are all routed to data part 1; part 2 holds no data.
    expect(info.partitions[1].blocks.map((b) => b.fileNumber)).toEqual([1, 1, 1]);

    const reader1 = openMacriumPartitionReader(info, 1);
    for (let i = 0; i < p2.length; i++) {
      expect(reader1.read(i * BLOCK, BLOCK).equals(p2[i].raw)).toBe(true);
    }
    // Opening from the index-only last part and summary mode work too.
    const fromLast = readMacriumImage(paths.part2);
    expect(fromLast.partitions).toHaveLength(2);
    const summary = readMacriumImageSummary(paths.part2);
    expect(summary.splitFile).toBe(true);
    expect(summary.partitions.map((p) => p.blockCount)).toEqual([3, 3]);
  });

  it('reports a missing middle part instead of silently dropping partitions', () => {
    clearMacriumInfoCache();
    const dir = path.join(tmpRoot, 'missing');
    const paths = buildSplitFixture(dir, [1]);
    const info = readMacriumImage(paths.part0);
    expect(info.partitions).toHaveLength(2);
    expect(info.splitMissing).toEqual([1]);
    expect(macriumUnsupportedReason(info)).toMatch(/split.*part 1.*not found/);
    expect(() => openMacriumPartitionReader(info, 0)).toThrow(/split.*part 1.*not found/);
  });
});
