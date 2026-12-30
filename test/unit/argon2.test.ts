import { describe, it, expect } from 'vitest';
import * as crypto from 'crypto';
import {
  argon2Derive,
  blake2bHash,
  blake2bLong,
  deriveArgon2Key,
  hasNativeArgon2,
  type Argon2Params,
  type Argon2Type
} from '../../src/main/imaging/fs/argon2';

type NativeArgon2 = (type: Argon2Type, params: Argon2Params) => Buffer;
const native = (crypto as unknown as { argon2Sync?: NativeArgon2 }).argon2Sync;

function pattern(length: number, seed: number): Buffer {
  const out = Buffer.alloc(length);
  for (let i = 0; i < length; i++) out[i] = (seed + i * 31 + i * i) & 0xff;
  return out;
}

describe('pure-JS Argon2 fallback', () => {
  it('matches native Blake2b-512', () => {
    const nativeHash = (data: Buffer): Buffer => crypto.createHash('blake2b512').update(data).digest();
    for (const length of [0, 1, 64, 127, 128, 129, 255, 256, 1000]) {
      const data = pattern(length, 0x17);
      expect(blake2bHash(data, 64).equals(nativeHash(data)), `length ${length}`).toBe(true);
    }
    // A different digest length changes the parameter block, not just the truncation.
    const data = Buffer.from('abc');
    const short = blake2bHash(data, 32);
    expect(short).toHaveLength(32);
    expect(short.equals(nativeHash(data).subarray(0, 32))).toBe(false);
    expect(() => blake2bHash(data, 0)).toThrow(/invalid output length/);
    expect(() => blake2bHash(data, 65)).toThrow(/invalid output length/);
  });

  it('produces consistent long hashes of every length', () => {
    const input = pattern(72, 0x05);
    for (const outLen of [1, 4, 32, 64, 65, 96, 1024]) {
      const out = blake2bLong(input, outLen);
      expect(out).toHaveLength(outLen);
      // Deterministic and distinct for different lengths.
      expect(blake2bLong(input, outLen).equals(out)).toBe(true);
    }
    expect(blake2bLong(input, 65).equals(blake2bLong(input, 64))).toBe(false);
  });

  it('matches the runtime native Argon2 across types, lanes, passes and memory rounding', () => {
    if (typeof native !== 'function') return;
    const cases: Array<{ type: Argon2Type; message: Buffer; nonce: Buffer; parallelism: number; tagLength: number; memory: number; passes: number }> = [
      { type: 'argon2id', message: Buffer.from('password'), nonce: pattern(16, 1), parallelism: 1, tagLength: 32, memory: 64, passes: 1 },
      { type: 'argon2id', message: Buffer.from('pässwörd-utf8'), nonce: pattern(32, 2), parallelism: 2, tagLength: 64, memory: 256, passes: 2 },
      { type: 'argon2id', message: pattern(40, 3), nonce: pattern(16, 4), parallelism: 4, tagLength: 32, memory: 1024, passes: 1 },
      // Memory not a multiple of 4 * parallelism exercises the m' rounding.
      { type: 'argon2id', message: Buffer.from('rounding'), nonce: pattern(16, 5), parallelism: 3, tagLength: 32, memory: 1021, passes: 2 },
      { type: 'argon2i', message: Buffer.from('independent'), nonce: pattern(16, 6), parallelism: 2, tagLength: 32, memory: 128, passes: 3 },
      { type: 'argon2i', message: Buffer.from('i-odd'), nonce: pattern(16, 7), parallelism: 3, tagLength: 16, memory: 300, passes: 1 },
      { type: 'argon2d', message: Buffer.from('dependent'), nonce: pattern(16, 8), parallelism: 1, tagLength: 32, memory: 64, passes: 2 },
      { type: 'argon2d', message: Buffer.from('d-lanes'), nonce: pattern(8, 9), parallelism: 2, tagLength: 48, memory: 200, passes: 2 }
    ];
    for (const params of cases) {
      const expected = native(params.type, params);
      const actual = argon2Derive(params.type, params);
      expect(actual.equals(expected), `${params.type} p=${params.parallelism} m=${params.memory} t=${params.passes}`).toBe(true);
    }
  });

  it('rejects invalid Argon2 parameters', () => {
    const base: Argon2Params = {
      message: Buffer.from('x'),
      nonce: pattern(16, 1),
      parallelism: 1,
      tagLength: 32,
      memory: 64,
      passes: 1
    };
    expect(() => argon2Derive('argon2id', { ...base, parallelism: 0 })).toThrow(/parallelism/);
    expect(() => argon2Derive('argon2id', { ...base, memory: 4 })).toThrow(/memory/);
    expect(() => argon2Derive('argon2id', { ...base, passes: 0 })).toThrow(/time cost/);
    expect(() => argon2Derive('argon2id', { ...base, tagLength: 2 })).toThrow(/tag length/);
    expect(() => argon2Derive('argon2id', { ...base, nonce: pattern(4, 1) })).toThrow(/salt/);
  });

  it('prefers working native Argon2 and falls back cleanly', () => {
    if (typeof native !== 'function') return;
    const params: Argon2Params = {
      message: Buffer.from('native-check'),
      nonce: pattern(16, 0x55),
      parallelism: 2,
      tagLength: 32,
      memory: 256,
      passes: 2
    };
    expect(hasNativeArgon2()).toBe(true);
    const viaHelper = deriveArgon2Key('argon2id', params);
    expect(viaHelper.equals(native('argon2id', params))).toBe(true);
    expect(viaHelper.equals(argon2Derive('argon2id', params))).toBe(true);
  });
});
