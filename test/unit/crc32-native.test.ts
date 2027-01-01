import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';

const NATIVE_PATH = path.join(__dirname, '../../src/native/build/Release/opbs_native.node');

interface NativeCrc32 {
  crc32(data: Uint8Array, seed?: number): number;
}

let native: NativeCrc32 | null = null;
try {
  if (fs.existsSync(NATIVE_PATH)) {
    native = require(NATIVE_PATH) as NativeCrc32;
  }
} catch {
  native = null;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

/** Reference CRC-32/ISO-HDLC used by the JS fallback. */
function jsCrc32(data: Uint8Array, seed = 0): number {
  let crc = seed ^ -1;
  for (let i = 0; i < data.length; i++) {
    crc = CRC_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ -1) >>> 0;
}

function randomBytes(length: number): Buffer {
  const buf = Buffer.alloc(length);
  let x = 0x9e3779b9 ^ length;
  for (let i = 0; i < length; i++) {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    buf[i] = (x >>> 24) & 0xff;
  }
  return buf;
}

describe.skipIf(!native)('native crc32 (PCLMULQDQ / slice-by-8 in the addon)', () => {
  it('matches the standard CRC-32/ISO-HDLC test vector', () => {
    expect(native!.crc32(Buffer.from('123456789'))).toBe(0xcbf43926);
    expect(native!.crc32(Buffer.from('123456789'), 0)).toBe(0xcbf43926);
  });

  it('matches the JS reference across lengths around the 64-byte SIMD threshold and tails', () => {
    const lengths: number[] = [];
    for (let i = 0; i <= 140; i++) lengths.push(i);
    for (const n of [255, 256, 257, 511, 512, 513, 1023, 1024, 1025, 4095, 4096, 4097, 16384, 65535, 65537]) {
      lengths.push(n);
    }
    for (const length of lengths) {
      const data = randomBytes(length);
      for (const seed of [0, 1, 0xffffffff, 0x12345678, length * 2654435761]) {
        const seed32 = seed >>> 0;
        expect(native!.crc32(data, seed32) >>> 0).toBe(jsCrc32(data, seed32));
      }
    }
  });

  it('handles unaligned Buffer views and seeded chaining', () => {
    const backing = randomBytes(9000);
    const view = backing.subarray(13, 13 + 4096);
    expect(view.byteOffset).toBeGreaterThan(0);
    expect(native!.crc32(view) >>> 0).toBe(jsCrc32(view));

    const whole = randomBytes(100000);
    for (const split of [1, 63, 64, 65, 1000, 65536]) {
      const first = native!.crc32(whole.subarray(0, split)) >>> 0;
      const chained = native!.crc32(whole.subarray(split), first) >>> 0;
      expect(chained).toBe(jsCrc32(whole));
    }
  });
});
