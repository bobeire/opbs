import { describe, it, expect } from 'vitest';
import {
  scanV7MarkerSections,
  MRIMG_V7_TRAILER_SIZE,
  MR_V7_RECORD_SIZE,
  MR_V7_PART_REC_TAIL
} from '../../src/main/imaging/mrimg/mrimg-format';

const PATH_TEXT = 'G:\\MacriumBackups\\TEST-00-00.mrimg';
const PATH_LEN = PATH_TEXT.length;
const META_OFF = 10_000_000;

/** Write a length-prefixed path marker and its index record array; return recordsEnd. */
function writeSection(footer: Buffer, marker: number, count: number, offsets: number[]): number {
  footer[marker - 1] = PATH_LEN;
  footer.write(PATH_TEXT, marker, 'latin1');
  const rec0 = marker + PATH_LEN + MR_V7_PART_REC_TAIL;
  footer.writeUInt32LE(count, rec0 + 2);
  for (let i = 0; i < count; i++) {
    const rec = rec0 + i * MR_V7_RECORD_SIZE;
    footer.writeBigUInt64LE(BigInt(offsets[i] ?? 1000 + i * 100), rec + 6);
    footer.fill(0x20 + i, rec + 14, rec + 30);
  }
  return rec0 + count * MR_V7_RECORD_SIZE;
}

function writeHeaderPath(buf: Buffer): void {
  buf[12] = PATH_LEN;
  buf.write(PATH_TEXT, 13, 'latin1');
}

describe('scanV7MarkerSections (Macrium v7 full-image index scan)', () => {
  it('accepts a section with 33 KB of metadata after its records (issue #15)', () => {
    const buf = Buffer.alloc(200_000);
    writeHeaderPath(buf);
    const marker1 = 500;
    const end1 = writeSection(buf, marker1, 3, [0, 30605, 56743]);
    // Exactly the shape the reporter's diagnostic printed: slack 33,127 bytes
    // between section 1's records end and the next marker.
    const marker2 = end1 + 33127 + 1;
    const end2 = writeSection(buf, marker2, 2, [1000, 2000]);
    const footer = buf.subarray(0, end2 + MRIMG_V7_TRAILER_SIZE);

    const sections = scanV7MarkerSections(footer, PATH_LEN, META_OFF, PATH_TEXT);

    expect(sections).toHaveLength(2);
    expect(sections[0]).toEqual({
      rec0: marker1 + PATH_LEN + MR_V7_PART_REC_TAIL,
      count: 3,
      delta: false
    });
    expect(sections[1]).toEqual({
      rec0: marker2 + PATH_LEN + MR_V7_PART_REC_TAIL,
      count: 2,
      delta: false
    });
  });

  it('keeps the tight slack path for ordinary sections (e.g. 215 bytes)', () => {
    const buf = Buffer.alloc(50_000);
    writeHeaderPath(buf);
    const end1 = writeSection(buf, 500, 2, [1000, 2000]);
    const marker2 = end1 + 215 + 1;
    const end2 = writeSection(buf, marker2, 2, [3000, 4000]);
    const footer = buf.subarray(0, end2 + MRIMG_V7_TRAILER_SIZE);

    const sections = scanV7MarkerSections(footer, PATH_LEN, META_OFF, PATH_TEXT);

    expect(sections.map((s) => s.count)).toEqual([2, 2]);
  });

  it('rejects a large-slack section whose records do not look like real index entries', () => {
    const buf = Buffer.alloc(50_000);
    writeHeaderPath(buf);
    // Offsets beyond metadata offset are not stored blocks in the data region.
    const end1 = writeSection(buf, 500, 2, [META_OFF + 10, META_OFF + 20]);
    const marker2 = end1 + 20_000 + 1;
    const end2 = writeSection(buf, marker2, 1, [1000]);
    const footer = buf.subarray(0, end2 + MRIMG_V7_TRAILER_SIZE);

    const sections = scanV7MarkerSections(footer, PATH_LEN, META_OFF, PATH_TEXT);

    expect(sections).toHaveLength(1);
    expect(sections[0].rec0).toBe(marker2 + PATH_LEN + MR_V7_PART_REC_TAIL);
  });

  it('rejects large-slack records with decreasing stored-block offsets', () => {
    const buf = Buffer.alloc(50_000);
    writeHeaderPath(buf);
    const end1 = writeSection(buf, 500, 2, [5000, 4000]);
    const marker2 = end1 + 10_000 + 1;
    const end2 = writeSection(buf, marker2, 1, [1000]);
    const footer = buf.subarray(0, end2 + MRIMG_V7_TRAILER_SIZE);

    const sections = scanV7MarkerSections(footer, PATH_LEN, META_OFF, PATH_TEXT);

    expect(sections).toHaveLength(1);
    expect(sections[0].rec0).toBe(marker2 + PATH_LEN + MR_V7_PART_REC_TAIL);
  });
});
