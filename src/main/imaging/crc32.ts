import { loadNative } from '../utils/native-loader';

function buildCrcTable(): Uint32Array {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
}

const CRC_TABLE = buildCrcTable();

interface NativeCrc32Function {
  crc32?: (data: Uint8Array, seed?: number) => number;
}

let nativeCrc32: ((data: Uint8Array, seed?: number) => number) | null | undefined;

function getNativeCrc32(): ((data: Uint8Array, seed?: number) => number) | null {
  if (nativeCrc32 === undefined) {
    try {
      // Lazy: only load the addon when a CRC is computed, and fall back to the
      // JS table if it is unavailable (e.g. tests, non-native contexts).
      nativeCrc32 = loadNative<NativeCrc32Function>().crc32 ?? null;
    } catch {
      nativeCrc32 = null;
    }
  }
  return nativeCrc32;
}

/** CRC-32/ISO-HDLC (same polynomial/output as zlib.crc32 and the JS table). */
export function crc32(data: Uint8Array, seed = 0): number {
  const native = getNativeCrc32();
  if (native) {
    try {
      return native(data, seed) >>> 0;
    } catch {
      /* fall back to the JS implementation */
    }
  }
  let crc = seed ^ -1;
  for (let i = 0; i < data.length; i++) {
    crc = CRC_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ -1) >>> 0;
}
