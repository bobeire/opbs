import * as crypto from 'crypto';

/**
 * Pure-JavaScript Argon2d / Argon2i / Argon2id (RFC 9106) used as a fallback
 * when the runtime's OpenSSL/BoringSSL build does not provide Argon2 through
 * `crypto.argon2Sync` (Electron ships BoringSSL, which lacks it). LUKS2
 * keyslots default to Argon2id, so this keeps encrypted volumes readable in
 * the packaged app. Natively supported runtimes still prefer `crypto.argon2Sync`
 * (see `deriveArgon2Key`).
 *
 * The implementation follows the PHC reference code: Blake2b for H0/H', and
 * the BlaMka permutation on 64-bit words represented as pairs of 32-bit
 * integers for speed. Output is verified against RFC 9106 / native Argon2 in
 * the unit tests.
 */

export type Argon2Type = 'argon2d' | 'argon2i' | 'argon2id';

export interface Argon2Params {
  message: Buffer;
  nonce: Buffer;
  parallelism: number;
  tagLength: number;
  /** Memory cost in KiB. */
  memory: number;
  /** Time cost (iterations). */
  passes: number;
}

const MASK64 = (1n << 64n) - 1n;
const BLAKE2B_IV = [
  0x6a09e667f3bcc908n,
  0xbb67ae8584caa73bn,
  0x3c6ef372fe94f82bn,
  0xa54ff53a5f1d36f1n,
  0x510e527fade682d1n,
  0x9b05688c2b3e6c1fn,
  0x1f83d9abfb41bd6bn,
  0x5be0cd19137e2179n
];
const BLAKE2B_SIGMA = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
  [14, 10, 4, 8, 9, 15, 13, 6, 1, 12, 0, 2, 11, 7, 5, 3],
  [11, 8, 12, 0, 5, 2, 15, 13, 10, 14, 3, 6, 7, 1, 9, 4],
  [7, 9, 3, 1, 13, 12, 11, 14, 2, 6, 5, 10, 4, 0, 15, 8],
  [9, 0, 5, 7, 2, 4, 10, 15, 14, 1, 11, 12, 6, 8, 3, 13],
  [2, 12, 6, 10, 0, 11, 8, 3, 4, 13, 7, 5, 15, 14, 1, 9],
  [12, 5, 1, 15, 14, 13, 4, 10, 0, 7, 6, 3, 9, 2, 8, 11],
  [13, 11, 7, 14, 12, 1, 3, 9, 5, 0, 15, 4, 8, 6, 2, 10],
  [6, 15, 14, 9, 11, 3, 0, 8, 12, 2, 13, 7, 1, 4, 10, 5],
  [10, 2, 8, 4, 7, 6, 1, 5, 15, 11, 9, 14, 3, 12, 13, 0],
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
  [14, 10, 4, 8, 9, 15, 13, 6, 1, 12, 0, 2, 11, 7, 5, 3]
];

function rotr64(x: bigint, n: bigint): bigint {
  return ((x >> n) | (x << (64n - n))) & MASK64;
}

/** Unkeyed Blake2b with a 1..64 byte digest. */
export function blake2bHash(input: Uint8Array, outLen: number): Buffer {
  if (!Number.isInteger(outLen) || outLen < 1 || outLen > 64) throw new Error('blake2b: invalid output length');
  const h = BLAKE2B_IV.slice();
  // Parameter block: digest length, no key, fanout 1, depth 1.
  h[0] ^= 0x01010000n ^ BigInt(outLen);

  const compress = (block: Buffer, bytesHashed: bigint, isLast: boolean): void => {
    const m: bigint[] = new Array(16);
    for (let i = 0; i < 16; i++) m[i] = block.readBigUInt64LE(i * 8);
    const v: bigint[] = new Array(16);
    for (let i = 0; i < 8; i++) {
      v[i] = h[i];
      v[i + 8] = BLAKE2B_IV[i];
    }
    v[12] ^= bytesHashed & MASK64;
    v[13] ^= (bytesHashed >> 64n) & MASK64;
    if (isLast) v[14] ^= MASK64;

    const g = (a: number, b: number, c: number, d: number, x: bigint, y: bigint): void => {
      const va = (v[a] + v[b] + x) & MASK64;
      const vd = rotr64(v[d] ^ va, 32n);
      const vc = (v[c] + vd) & MASK64;
      const vb = rotr64(v[b] ^ vc, 24n);
      const va2 = (va + vb + y) & MASK64;
      const vd2 = rotr64(vd ^ va2, 16n);
      const vc2 = (vc + vd2) & MASK64;
      const vb2 = rotr64(vb ^ vc2, 63n);
      v[a] = va2;
      v[b] = vb2;
      v[c] = vc2;
      v[d] = vd2;
    };

    for (let round = 0; round < 12; round++) {
      const s = BLAKE2B_SIGMA[round];
      g(0, 4, 8, 12, m[s[0]], m[s[1]]);
      g(1, 5, 9, 13, m[s[2]], m[s[3]]);
      g(2, 6, 10, 14, m[s[4]], m[s[5]]);
      g(3, 7, 11, 15, m[s[6]], m[s[7]]);
      g(0, 5, 10, 15, m[s[8]], m[s[9]]);
      g(1, 6, 11, 12, m[s[10]], m[s[11]]);
      g(2, 7, 8, 13, m[s[12]], m[s[13]]);
      g(3, 4, 9, 14, m[s[14]], m[s[15]]);
    }
    for (let i = 0; i < 8; i++) h[i] ^= v[i] ^ v[i + 8];
  };

  const block = Buffer.alloc(128);
  if (input.length === 0) {
    compress(block, 0n, true);
  } else {
    let offset = 0;
    while (input.length - offset > 128) {
      block.set(input.subarray(offset, offset + 128));
      offset += 128;
      compress(block, BigInt(offset), false);
    }
    block.fill(0);
    block.set(input.subarray(offset), 0);
    compress(block, BigInt(input.length), true);
  }

  const out = Buffer.alloc(outLen);
  for (let i = 0; i < outLen; i++) {
    out[i] = Number((h[i >> 3] >> BigInt(8 * (i & 7))) & 0xffn);
  }
  return out;
}

/** Argon2 variable-length hash H'. */
export function blake2bLong(input: Uint8Array, outLen: number): Buffer {
  const prefix = Buffer.alloc(4);
  prefix.writeUInt32LE(outLen >>> 0, 0);
  if (outLen <= 64) {
    return blake2bHash(Buffer.concat([prefix, input]), outLen);
  }
  const out = Buffer.alloc(outLen);
  let outBuffer = blake2bHash(Buffer.concat([prefix, input]), 64);
  let outPos = 32;
  outBuffer.copy(out, 0, 0, 32);
  let toProduce = outLen - 32;
  while (toProduce > 64) {
    outBuffer = blake2bHash(outBuffer, 64);
    outBuffer.copy(out, outPos, 0, 32);
    outPos += 32;
    toProduce -= 32;
  }
  blake2bHash(outBuffer, toProduce).copy(out, outPos, 0, toProduce);
  return out;
}

/** High 32 bits of the unsigned 32x32-bit product. */
function mulHi32(a: number, b: number): number {
  const aL = a & 0xffff;
  const aH = a >>> 16;
  const bL = b & 0xffff;
  const bH = b >>> 16;
  const p0 = aL * bL;
  const p1 = aL * bH;
  const p2 = aH * bL;
  const p3 = aH * bH;
  const mid = (p0 >>> 16) + (p1 & 0xffff) + (p2 & 0xffff);
  return (p3 + (p1 >>> 16) + (p2 >>> 16) + (mid >>> 16)) >>> 0;
}

/**
 * Argon2's BlaMka G function on four 64-bit words held as lo/hi pairs in
 * `v` at array offsets a, b, c, d (each offset points at the low 32 bits,
 * offset+1 at the high 32 bits).
 */
function blamkaG(v: Uint32Array, a: number, b: number, c: number, d: number): void {
  let alo = v[a];
  let ahi = v[a + 1];
  let blo = v[b];
  let bhi = v[b + 1];
  let clo = v[c];
  let chi = v[c + 1];
  let dlo = v[d];
  let dhi = v[d + 1];

  // a = fBlaMka(a, b)
  {
    const pLo = Math.imul(alo, blo) >>> 0;
    const pHi = mulHi32(alo, blo);
    const tLo = (pLo << 1) >>> 0;
    const tHi = ((pHi << 1) | (pLo >>> 31)) >>> 0;
    const sum = alo + blo;
    const sLo = sum >>> 0;
    const sHi = (ahi + bhi + (sum >= 0x100000000 ? 1 : 0)) >>> 0;
    const total = sLo + tLo;
    alo = total >>> 0;
    ahi = (sHi + tHi + (total >= 0x100000000 ? 1 : 0)) >>> 0;
  }
  // d = rotr64(d ^ a, 32)
  {
    const xLo = dlo ^ alo;
    const xHi = dhi ^ ahi;
    dlo = xHi >>> 0;
    dhi = xLo >>> 0;
  }
  // c = fBlaMka(c, d)
  {
    const pLo = Math.imul(clo, dlo) >>> 0;
    const pHi = mulHi32(clo, dlo);
    const tLo = (pLo << 1) >>> 0;
    const tHi = ((pHi << 1) | (pLo >>> 31)) >>> 0;
    const sum = clo + dlo;
    const sLo = sum >>> 0;
    const sHi = (chi + dhi + (sum >= 0x100000000 ? 1 : 0)) >>> 0;
    const total = sLo + tLo;
    clo = total >>> 0;
    chi = (sHi + tHi + (total >= 0x100000000 ? 1 : 0)) >>> 0;
  }
  // b = rotr64(b ^ c, 24)
  {
    const xLo = blo ^ clo;
    const xHi = bhi ^ chi;
    blo = ((xLo >>> 24) | (xHi << 8)) >>> 0;
    bhi = ((xHi >>> 24) | (xLo << 8)) >>> 0;
  }
  // a = fBlaMka(a, b)
  {
    const pLo = Math.imul(alo, blo) >>> 0;
    const pHi = mulHi32(alo, blo);
    const tLo = (pLo << 1) >>> 0;
    const tHi = ((pHi << 1) | (pLo >>> 31)) >>> 0;
    const sum = alo + blo;
    const sLo = sum >>> 0;
    const sHi = (ahi + bhi + (sum >= 0x100000000 ? 1 : 0)) >>> 0;
    const total = sLo + tLo;
    alo = total >>> 0;
    ahi = (sHi + tHi + (total >= 0x100000000 ? 1 : 0)) >>> 0;
  }
  // d = rotr64(d ^ a, 16)
  {
    const xLo = dlo ^ alo;
    const xHi = dhi ^ ahi;
    dlo = ((xLo >>> 16) | (xHi << 16)) >>> 0;
    dhi = ((xHi >>> 16) | (xLo << 16)) >>> 0;
  }
  // c = fBlaMka(c, d)
  {
    const pLo = Math.imul(clo, dlo) >>> 0;
    const pHi = mulHi32(clo, dlo);
    const tLo = (pLo << 1) >>> 0;
    const tHi = ((pHi << 1) | (pLo >>> 31)) >>> 0;
    const sum = clo + dlo;
    const sLo = sum >>> 0;
    const sHi = (chi + dhi + (sum >= 0x100000000 ? 1 : 0)) >>> 0;
    const total = sLo + tLo;
    clo = total >>> 0;
    chi = (sHi + tHi + (total >= 0x100000000 ? 1 : 0)) >>> 0;
  }
  // b = rotr64(b ^ c, 63) == rotl64(b ^ c, 1)
  {
    const xLo = blo ^ clo;
    const xHi = bhi ^ chi;
    blo = ((xLo << 1) | (xHi >>> 31)) >>> 0;
    bhi = ((xHi << 1) | (xLo >>> 31)) >>> 0;
  }

  v[a] = alo;
  v[a + 1] = ahi;
  v[b] = blo;
  v[b + 1] = bhi;
  v[c] = clo;
  v[c + 1] = chi;
  v[d] = dlo;
  v[d + 1] = dhi;
}

/** BLAKE2_ROUND_NOMSG on 16 64-bit words (indexed as qword numbers 0..127). */
function roundNoMsg(
  v: Uint32Array,
  v0: number, v1: number, v2: number, v3: number,
  v4: number, v5: number, v6: number, v7: number,
  v8: number, v9: number, v10: number, v11: number,
  v12: number, v13: number, v14: number, v15: number
): void {
  const q = (w: number): number => w << 1;
  const q0 = q(v0), q1 = q(v1), q2 = q(v2), q3 = q(v3);
  const q4 = q(v4), q5 = q(v5), q6 = q(v6), q7 = q(v7);
  const q8 = q(v8), q9 = q(v9), q10 = q(v10), q11 = q(v11);
  const q12 = q(v12), q13 = q(v13), q14 = q(v14), q15 = q(v15);
  blamkaG(v, q0, q4, q8, q12);
  blamkaG(v, q1, q5, q9, q13);
  blamkaG(v, q2, q6, q10, q14);
  blamkaG(v, q3, q7, q11, q15);
  blamkaG(v, q0, q5, q10, q15);
  blamkaG(v, q1, q6, q11, q12);
  blamkaG(v, q2, q7, q8, q13);
  blamkaG(v, q3, q4, q9, q14);
}

function fillBlock(
  prev: Uint32Array,
  prevOff: number,
  ref: Uint32Array,
  refOff: number,
  next: Uint32Array,
  nextOff: number,
  withXor: boolean,
  blockR: Uint32Array,
  blockTmp: Uint32Array
): void {
  if (withXor) {
    for (let i = 0; i < 256; i++) {
      const r = ref[refOff + i] ^ prev[prevOff + i];
      blockR[i] = r;
      blockTmp[i] = r ^ next[nextOff + i];
    }
  } else {
    for (let i = 0; i < 256; i++) {
      const r = ref[refOff + i] ^ prev[prevOff + i];
      blockR[i] = r;
      blockTmp[i] = r;
    }
  }

  for (let i = 0; i < 8; i++) {
    const b = 16 * i;
    roundNoMsg(
      blockR,
      b, b + 1, b + 2, b + 3, b + 4, b + 5, b + 6, b + 7,
      b + 8, b + 9, b + 10, b + 11, b + 12, b + 13, b + 14, b + 15
    );
  }
  for (let i = 0; i < 8; i++) {
    const b = 2 * i;
    roundNoMsg(
      blockR,
      b, b + 1, b + 16, b + 17, b + 32, b + 33, b + 48, b + 49,
      b + 64, b + 65, b + 80, b + 81, b + 96, b + 97, b + 112, b + 113
    );
  }

  for (let i = 0; i < 256; i++) {
    next[nextOff + i] = blockTmp[i] ^ blockR[i];
  }
}

function typeCode(type: Argon2Type): number {
  return type === 'argon2d' ? 0 : type === 'argon2i' ? 1 : 2;
}

/**
 * Compute an Argon2 tag (no secret / associated data, Argon2 version 0x13).
 * Throws on invalid parameters or allocation failure.
 */
export function argon2Derive(type: Argon2Type, params: Argon2Params): Buffer {
  const { message, nonce, parallelism: lanes, tagLength, memory, passes } = params;
  if (type !== 'argon2d' && type !== 'argon2i' && type !== 'argon2id') throw new Error('argon2: unsupported type');
  if (!Number.isInteger(lanes) || lanes < 1 || lanes > 0xffffff) throw new Error('argon2: invalid parallelism');
  if (!Number.isInteger(passes) || passes < 1 || passes > 0xffffffff) throw new Error('argon2: invalid time cost');
  if (!Number.isInteger(memory) || memory < 8 * lanes || memory > 0xffffffff) throw new Error('argon2: invalid memory cost');
  if (!Number.isInteger(tagLength) || tagLength < 4 || tagLength > 0xffffffff) throw new Error('argon2: invalid tag length');
  if (nonce.length < 8) throw new Error('argon2: salt is too short');

  const kind = typeCode(type);
  const memoryBlocks = 4 * lanes * Math.floor(memory / (4 * lanes));
  const laneLength = memoryBlocks / lanes;
  const segmentLength = laneLength / 4;
  if (segmentLength < 2) throw new Error('argon2: memory cost is too small');

  // H0 = Blake2b-512(parameters || password || salt)
  const h0Parts: Buffer[] = [];
  const le32 = (n: number): Buffer => {
    const b = Buffer.alloc(4);
    b.writeUInt32LE(n >>> 0, 0);
    return b;
  };
  h0Parts.push(le32(lanes), le32(tagLength), le32(memory), le32(passes), le32(0x13), le32(kind));
  h0Parts.push(le32(message.length), message, le32(nonce.length), nonce, le32(0), le32(0));
  const h0 = blake2bHash(Buffer.concat(h0Parts), 64);

  // Memory is one flat interleaved lo/hi Uint32Array: 256 entries per 1024-byte block.
  let memoryArr: Uint32Array;
  try {
    memoryArr = new Uint32Array(memoryBlocks * 256);
  } catch (error) {
    throw new Error(
      `argon2: cannot allocate ${memory} KiB of memory (${error instanceof Error ? error.message : String(error)})`,
      { cause: error }
    );
  }
  const zeroBlock = new Uint32Array(256);
  const blockR = new Uint32Array(256);
  const blockTmp = new Uint32Array(256);

  const blockToMemory = (bytes: Buffer, blockIndex: number): void => {
    const off = blockIndex * 256;
    for (let w = 0; w < 128; w++) {
      memoryArr[off + 2 * w] = bytes.readUInt32LE(w * 8);
      memoryArr[off + 2 * w + 1] = bytes.readUInt32LE(w * 8 + 4);
    }
  };

  try {
    // First two blocks of each lane: H'(H0 || LE32(0/1) || LE32(lane), 1024).
    const seed = Buffer.alloc(72);
    h0.copy(seed, 0);
    for (let lane = 0; lane < lanes; lane++) {
      seed.writeUInt32LE(0, 64);
      seed.writeUInt32LE(lane, 68);
      blockToMemory(blake2bLong(seed, 1024), lane * laneLength);
      seed.writeUInt32LE(1, 64);
      blockToMemory(blake2bLong(seed, 1024), lane * laneLength + 1);
    }

    const inputBlock = new Uint32Array(256);
    const addressBlock = new Uint32Array(256);

    const nextAddresses = (): void => {
      // inputBlock.v[6]++ (64-bit counter; low/high words at indices 12/13).
      const lo = (inputBlock[12] + 1) >>> 0;
      inputBlock[12] = lo;
      if (lo === 0) inputBlock[13] = (inputBlock[13] + 1) >>> 0;
      fillBlock(zeroBlock, 0, inputBlock, 0, addressBlock, 0, false, blockR, blockTmp);
      fillBlock(zeroBlock, 0, addressBlock, 0, addressBlock, 0, false, blockR, blockTmp);
    };

    const indexAlpha = (
      pass: number,
      slice: number,
      index: number,
      pseudoRandLo: number,
      sameLane: boolean
    ): number => {
      let referenceAreaSize: number;
      if (pass === 0) {
        if (slice === 0) {
          referenceAreaSize = index - 1;
        } else if (sameLane) {
          referenceAreaSize = slice * segmentLength + index - 1;
        } else {
          referenceAreaSize = slice * segmentLength + (index === 0 ? -1 : 0);
        }
      } else if (sameLane) {
        referenceAreaSize = laneLength - segmentLength + index - 1;
      } else {
        referenceAreaSize = laneLength - segmentLength + (index === 0 ? -1 : 0);
      }
      const area = referenceAreaSize >>> 0;
      const relSqHi = mulHi32(pseudoRandLo, pseudoRandLo);
      const relativePosition = (area - 1 - mulHi32(area, relSqHi)) >>> 0;
      let startPosition = 0;
      if (pass !== 0) startPosition = slice === 3 ? 0 : (slice + 1) * segmentLength;
      return (startPosition + relativePosition) % laneLength;
    };

    const fillSegment = (pass: number, lane: number, slice: number): void => {
      const dataIndependent = type === 'argon2i' || (type === 'argon2id' && pass === 0 && slice < 2);
      if (dataIndependent) {
        zeroBlock.fill(0);
        inputBlock.fill(0);
        addressBlock.fill(0);
        inputBlock[0] = pass;
        inputBlock[2] = lane;
        inputBlock[4] = slice;
        inputBlock[6] = memoryBlocks;
        inputBlock[8] = passes;
        inputBlock[10] = kind;
      }

      let startingIndex = 0;
      if (pass === 0 && slice === 0) {
        startingIndex = 2;
        if (dataIndependent) nextAddresses();
      }

      let currOffset = lane * laneLength + slice * segmentLength + startingIndex;
      let prevOffset =
        currOffset % laneLength === 0 ? currOffset + laneLength - 1 : currOffset - 1;

      for (let i = startingIndex; i < segmentLength; i++, currOffset++, prevOffset++) {
        if (currOffset % laneLength === 1) prevOffset = currOffset - 1;

        let pseudoLo: number;
        let pseudoHi: number;
        if (dataIndependent) {
          if (i % 128 === 0) nextAddresses();
          const w = (i % 128) * 2;
          pseudoLo = addressBlock[w];
          pseudoHi = addressBlock[w + 1];
        } else {
          const p = prevOffset * 256;
          pseudoLo = memoryArr[p];
          pseudoHi = memoryArr[p + 1];
        }

        let refLane = pseudoHi % lanes;
        if (pass === 0 && slice === 0) refLane = lane;
        const refIndex = indexAlpha(pass, slice, i, pseudoLo, refLane === lane);
        const refOffset = refLane * laneLength + refIndex;
        fillBlock(
          memoryArr,
          prevOffset * 256,
          memoryArr,
          refOffset * 256,
          memoryArr,
          currOffset * 256,
          pass !== 0,
          blockR,
          blockTmp
        );
      }
    };

    for (let pass = 0; pass < passes; pass++) {
      for (let slice = 0; slice < 4; slice++) {
        for (let lane = 0; lane < lanes; lane++) fillSegment(pass, lane, slice);
      }
    }

    // Finalize: XOR the last block of every lane, then H'(block, tagLength).
    const finalBlock = new Uint32Array(256);
    const lastBase = (laneLength - 1) * 256;
    for (let i = 0; i < 256; i++) finalBlock[i] = memoryArr[lastBase + i];
    for (let lane = 1; lane < lanes; lane++) {
      const off = (lane * laneLength + laneLength - 1) * 256;
      for (let i = 0; i < 256; i++) finalBlock[i] ^= memoryArr[off + i];
    }
    const finalBytes = Buffer.alloc(1024);
    for (let w = 0; w < 128; w++) {
      finalBytes.writeUInt32LE(finalBlock[2 * w] >>> 0, w * 8);
      finalBytes.writeUInt32LE(finalBlock[2 * w + 1] >>> 0, w * 8 + 4);
    }
    return blake2bLong(finalBytes, tagLength);
  } finally {
    memoryArr.fill(0);
    zeroBlock.fill(0);
    blockR.fill(0);
    blockTmp.fill(0);
  }
}

type NativeArgon2Sync = (type: Argon2Type, params: Argon2Params) => Buffer;
let nativeArgon2Usable: boolean | null = null;

/** True when the runtime's native `crypto.argon2Sync` actually works. */
export function hasNativeArgon2(): boolean {
  if (nativeArgon2Usable !== null) return nativeArgon2Usable;
  const fn = (crypto as unknown as { argon2Sync?: NativeArgon2Sync }).argon2Sync;
  if (typeof fn !== 'function') {
    nativeArgon2Usable = false;
    return false;
  }
  try {
    // Probe: some builds expose the function but reject the algorithm at call time.
    fn('argon2id', { message: Buffer.alloc(0), nonce: Buffer.alloc(8), parallelism: 1, tagLength: 4, memory: 8, passes: 1 });
    nativeArgon2Usable = true;
  } catch {
    nativeArgon2Usable = false;
  }
  return nativeArgon2Usable;
}

/**
 * Derive an Argon2 tag with the runtime's native implementation when it is
 * available and working, otherwise with the pure-JS implementation.
 */
export function deriveArgon2Key(type: Argon2Type, params: Argon2Params): Buffer {
  if (hasNativeArgon2()) {
    const fn = (crypto as unknown as { argon2Sync: NativeArgon2Sync }).argon2Sync;
    return fn(type, params);
  }
  return argon2Derive(type, params);
}
