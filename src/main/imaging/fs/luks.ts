import * as crypto from 'crypto';
import { PartitionReader } from '../image-browse';
import { deriveArgon2Key } from './argon2';

/**
 * Read-only LUKS1 / LUKS2 decryption of encrypted partitions in memory.
 *
 * The unlock pipeline follows the published LUKS on-disk formats:
 *   passphrase -> keyslot KDF (PBKDF2, Argon2i/Argon2id) -> decrypt keyslot
 *   area (AES-XTS plain64 / AES-CBC ESSIV) -> anti-forensic merge -> verify
 *   against the volume-key digest (PBKDF2).
 * The decrypted data area is exposed through a PartitionReader that decrypts
 * data units on demand (aes-xts-plain64 / aes-cbc-* only).
 *
 * Deliberately unsupported and reported with a clear error: non-AES ciphers,
 * integrity (AEAD) segments, re-encryption keyslots/tokens, detached headers,
 * and KDFs/hashes not available in the runtime. Nothing is written.
 */

const SECTOR_SIZE = 512;
const LUKS_MAGIC = Buffer.from([0x4c, 0x55, 0x4b, 0x53, 0xba, 0xbe]);
const LUKS1_ACTIVE = 0x00ac71f3;
const LUKS1_HEADER_SIZE = 592;
const MAX_LUKS2_HEADER = 4 * 1024 * 1024;
const MAX_KDF_ITERATIONS = 50_000_000;
const MAX_ARGON2_MEMORY_KB = 4 * 1024 * 1024;

const SUPPORTED_HASHES = new Set(['sha1', 'sha224', 'sha256', 'sha384', 'sha512']);

function luksError(message: string): Error {
  return new Error(`LUKS: ${message}`);
}

function fixedString(buf: Buffer): string {
  const end = buf.indexOf(0);
  return (end >= 0 ? buf.subarray(0, end) : buf).toString('ascii').trim();
}

function readQuiet(reader: PartitionReader, offset: number, length: number): Buffer | null {
  try {
    if (offset < 0 || length < 0 || offset + length > reader.size) return null;
    const data = reader.read(offset, length);
    return data.length === length ? data : null;
  } catch {
    return null;
  }
}

/** LUKS version from the magic/version bytes, or null when not LUKS. */
export function detectLuksVersion(reader: PartitionReader): 1 | 2 | null {
  const head = readQuiet(reader, 0, 8);
  if (!head || !head.subarray(0, 6).equals(LUKS_MAGIC)) return null;
  const version = head.readUInt16BE(6);
  return version === 1 || version === 2 ? version : null;
}

export function isLuksVolume(reader: PartitionReader): boolean {
  return detectLuksVersion(reader) !== null;
}

export interface Luks1KeySlot {
  index: number;
  active: boolean;
  iterations: number;
  salt: Buffer;
  keyMaterialOffsetSectors: number;
  stripes: number;
}

export interface Luks1Header {
  version: 1;
  cipherName: string;
  cipherMode: string;
  hashSpec: string;
  payloadOffsetSectors: number;
  keyBytes: number;
  mkDigest: Buffer;
  mkDigestSalt: Buffer;
  mkDigestIterations: number;
  uuid: string;
  slots: Luks1KeySlot[];
}

export interface Luks2Kdf {
  type: string;
  salt: Buffer;
  hash?: string;
  iterations?: number;
  time?: number;
  memory?: number;
  cpus?: number;
}

export interface Luks2Keyslot {
  id: number;
  type: string;
  keySize: number;
  kdf: Luks2Kdf;
  afType: string;
  afStripes: number;
  afHash: string;
  /** Keyslot area type ("raw" for normal passphrase keyslots). */
  areaType?: string;
  areaEncryption: string;
  areaKeySize: number;
  areaOffset: number;
  areaSize: number;
  priority?: number;
}

export interface Luks2Digest {
  id: number;
  type: string;
  keyslots: number[];
  segments: number[];
  hash: string;
  iterations: number;
  salt: Buffer;
  digest: Buffer;
}

export interface Luks2Segment {
  id: number;
  type: string;
  offset: number;
  /** Byte length, or null for "dynamic" (rest of the partition). */
  size: number | null;
  encryption: string;
  sectorSize: number;
  ivTweak: number;
  flags: string[];
  /** True when the segment carries dm-integrity/AEAD metadata. */
  hasIntegrity: boolean;
}

export interface Luks2Header {
  version: 2;
  hdrSize: number;
  uuid: string;
  label: string;
  subsystem: string;
  checksumAlgorithm: string;
  keyslots: Luks2Keyslot[];
  digests: Luks2Digest[];
  segments: Luks2Segment[];
  /** Byte range reserved for binary keyslots (after both metadata copies). */
  keyslotsStart: number;
  keyslotsEnd: number;
  configFlags: string[];
  requirements: string[];
  /** Keyslot ids that are active, in try order (priority 2 first). */
  order: number[];
}

export type LuksHeader = Luks1Header | Luks2Header;

function parseLuks1Header(reader: PartitionReader): Luks1Header {
  const raw = readQuiet(reader, 0, LUKS1_HEADER_SIZE);
  if (!raw) throw luksError('LUKS1 header is truncated');
  const cipherName = fixedString(raw.subarray(8, 40));
  const cipherMode = fixedString(raw.subarray(40, 72));
  const hashSpec = fixedString(raw.subarray(72, 104));
  const payloadOffsetSectors = raw.readUInt32BE(104);
  const keyBytes = raw.readUInt32BE(108);
  const mkDigest = Buffer.from(raw.subarray(112, 132));
  const mkDigestSalt = Buffer.from(raw.subarray(132, 164));
  const mkDigestIterations = raw.readUInt32BE(164);
  const uuid = fixedString(raw.subarray(168, 208));
  if (!cipherName || !cipherMode || !hashSpec) throw luksError('LUKS1 header has an empty cipher/hash name');
  if (keyBytes < 16 || keyBytes > 128) throw luksError(`invalid LUKS1 key size ${keyBytes}`);
  if (payloadOffsetSectors === 0 || payloadOffsetSectors * SECTOR_SIZE >= reader.size) {
    throw luksError('LUKS1 payload offset lies outside the partition');
  }
  if (mkDigestIterations === 0) throw luksError('LUKS1 master key digest iterations are zero');
  const slots: Luks1KeySlot[] = [];
  for (let i = 0; i < 8; i++) {
    const off = 208 + i * 48;
    const active = raw.readUInt32BE(off) === LUKS1_ACTIVE;
    const iterations = raw.readUInt32BE(off + 4);
    const salt = Buffer.from(raw.subarray(off + 8, off + 40));
    const keyMaterialOffsetSectors = raw.readUInt32BE(off + 40);
    const stripes = raw.readUInt32BE(off + 44);
    slots.push({ index: i, active, iterations, salt, keyMaterialOffsetSectors, stripes });
  }
  return {
    version: 1,
    cipherName,
    cipherMode,
    hashSpec,
    payloadOffsetSectors,
    keyBytes,
    mkDigest,
    mkDigestSalt,
    mkDigestIterations,
    uuid,
    slots
  };
}

function jsonUint(value: unknown, what: string): number {
  let n: number;
  if (typeof value === 'number') n = value;
  else if (typeof value === 'string' && /^(0|[1-9][0-9]*)$/.test(value)) n = Number(value);
  else throw luksError(`invalid ${what}`);
  if (!Number.isSafeInteger(n) || n < 0) throw luksError(`invalid ${what}`);
  return n;
}

function jsonInt(value: unknown, what: string, min = 0): number {
  const n = jsonUint(value, what);
  if (n < min) throw luksError(`invalid ${what}`);
  return n;
}

function jsonString(value: unknown, what: string): string {
  if (typeof value !== 'string' || value.length === 0) throw luksError(`invalid ${what}`);
  return value;
}

function jsonObject(value: unknown, what: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw luksError(`invalid ${what}`);
  return value as Record<string, unknown>;
}

function decodeBase64(value: unknown, what: string): Buffer {
  if (typeof value !== 'string' || value.length === 0 || value.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) {
    throw luksError(`invalid base64 in ${what}`);
  }
  return Buffer.from(value, 'base64');
}

function requireHash(value: unknown, what: string): string {
  const name = typeof value === 'string' ? value.toLowerCase() : '';
  if (!SUPPORTED_HASHES.has(name)) throw luksError(`unsupported hash "${String(value)}" in ${what}`);
  return name;
}

function parseNumericIds(value: unknown, what: string): number[] {
  if (!Array.isArray(value)) throw luksError(`invalid ${what}`);
  return value.map((entry) => jsonUint(entry, what));
}

function jsonStringArray(value: unknown, what: string): string[] {
  if (!Array.isArray(value)) throw luksError(`invalid ${what}`);
  return value.map((entry) => {
    if (typeof entry !== 'string' || entry.length === 0) throw luksError(`invalid ${what}`);
    return entry;
  });
}

function parseLuks2Header(reader: PartitionReader): Luks2Header {
  const head = readQuiet(reader, 0, 512);
  if (!head) throw luksError('LUKS2 header is truncated');
  const hdrSize = Number(head.readBigUInt64BE(8));
  if (
    !Number.isSafeInteger(hdrSize) ||
    hdrSize < 16384 ||
    hdrSize > MAX_LUKS2_HEADER ||
    (hdrSize & (hdrSize - 1)) !== 0
  ) {
    throw luksError(`invalid LUKS2 header size ${hdrSize}`);
  }
  if (hdrSize > reader.size) throw luksError('LUKS2 header lies outside the partition');
  const raw = readQuiet(reader, 0, hdrSize);
  if (!raw) throw luksError('LUKS2 header could not be read');

  const checksumAlgorithm = fixedString(raw.subarray(72, 104)).toLowerCase();
  if (checksumAlgorithm !== 'sha256' && checksumAlgorithm !== 'sha512') {
    throw luksError(`unsupported LUKS2 header checksum algorithm "${checksumAlgorithm}"`);
  }
  const storedChecksum = raw.subarray(448, 448 + 64);
  const withoutChecksum = Buffer.from(raw);
  withoutChecksum.fill(0, 448, 512);
  const computed = crypto.createHash(checksumAlgorithm).update(withoutChecksum).digest();
  if (!computed.equals(storedChecksum.subarray(0, computed.length))) {
    throw luksError('LUKS2 header checksum mismatch');
  }

  const uuid = fixedString(raw.subarray(168, 208));
  const label = fixedString(raw.subarray(24, 72));
  const subsystem = fixedString(raw.subarray(208, 256));
  const jsonArea = raw.subarray(4096);
  const nul = jsonArea.indexOf(0);
  const jsonBytes = nul >= 0 ? jsonArea.subarray(0, nul) : jsonArea;
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonBytes.toString('utf8'));
  } catch (error) {
    throw luksError(`LUKS2 JSON metadata could not be parsed (${error instanceof Error ? error.message : String(error)})`);
  }
  const metadata = jsonObject(parsed, 'LUKS2 JSON metadata');
  const config = jsonObject(metadata.config, 'LUKS2 config');
  const jsonSize = jsonUint(config.json_size, 'LUKS2 config json_size');
  if (jsonSize !== hdrSize - 4096) throw luksError('LUKS2 config json_size does not match the header size');
  const keyslotsSize = jsonUint(config.keyslots_size, 'LUKS2 config keyslots_size');
  if (keyslotsSize === 0 || keyslotsSize % 4096 !== 0) throw luksError('invalid LUKS2 keyslots_size');
  const configFlags = config.flags !== undefined ? jsonStringArray(config.flags, 'LUKS2 config flags') : [];
  let requirements: string[] = [];
  if (config.requirements !== undefined) {
    if (Array.isArray(config.requirements)) {
      requirements = jsonStringArray(config.requirements, 'LUKS2 config requirements');
    } else {
      const req = jsonObject(config.requirements, 'LUKS2 config requirements');
      if (req.mandatory !== undefined) {
        requirements = jsonStringArray(req.mandatory, 'LUKS2 config requirements');
      }
    }
  }
  // Both metadata copies (primary + secondary binary header and JSON area)
  // come first; the binary keyslot area follows and must fit in the partition.
  const keyslotsStart = 2 * hdrSize;
  if (!Number.isSafeInteger(keyslotsStart) || keyslotsStart + keyslotsSize > reader.size) {
    throw luksError('LUKS2 keyslot area lies outside the partition');
  }
  const keyslotsEnd = keyslotsStart + keyslotsSize;

  const keyslotsObj = metadata.keyslots !== undefined ? jsonObject(metadata.keyslots, 'keyslots') : {};
  const digestsObj = metadata.digests !== undefined ? jsonObject(metadata.digests, 'digests') : {};
  const segmentsObj = metadata.segments !== undefined ? jsonObject(metadata.segments, 'segments') : {};

  const keyslots: Luks2Keyslot[] = [];
  for (const [idStr, rawSlot] of Object.entries(keyslotsObj)) {
    const id = jsonUint(idStr, `keyslot id "${idStr}"`);
    const slot = jsonObject(rawSlot, `keyslot ${id}`);
    const kdfObj = jsonObject(slot.kdf, `keyslot ${id} kdf`);
    const afObj = jsonObject(slot.af, `keyslot ${id} af`);
    const areaObj = jsonObject(slot.area, `keyslot ${id} area`);
    const kdf: Luks2Kdf = {
      type: jsonString(kdfObj.type, `keyslot ${id} kdf type`),
      salt: decodeBase64(kdfObj.salt, `keyslot ${id} kdf salt`)
    };
    if (kdfObj.hash !== undefined) kdf.hash = requireHash(kdfObj.hash, `keyslot ${id} kdf hash`);
    if (kdfObj.iterations !== undefined) kdf.iterations = jsonInt(kdfObj.iterations, `keyslot ${id} kdf iterations`, 1);
    if (kdfObj.time !== undefined) kdf.time = jsonInt(kdfObj.time, `keyslot ${id} kdf time`, 1);
    if (kdfObj.memory !== undefined) kdf.memory = jsonInt(kdfObj.memory, `keyslot ${id} kdf memory`, 1);
    if (kdfObj.cpus !== undefined) kdf.cpus = jsonInt(kdfObj.cpus, `keyslot ${id} kdf cpus`, 1);
    keyslots.push({
      id,
      type: jsonString(slot.type, `keyslot ${id} type`),
      keySize: jsonInt(slot.key_size, `keyslot ${id} key_size`, 16),
      kdf,
      afType: jsonString(afObj.type, `keyslot ${id} af type`),
      afStripes: jsonInt(afObj.stripes, `keyslot ${id} af stripes`, 1),
      afHash: requireHash(afObj.hash, `keyslot ${id} af hash`),
      ...(areaObj.type !== undefined
        ? { areaType: jsonString(areaObj.type, `keyslot ${id} area type`) }
        : {}),
      areaEncryption: jsonString(areaObj.encryption, `keyslot ${id} area encryption`),
      areaKeySize: jsonInt(areaObj.key_size, `keyslot ${id} area key_size`, 16),
      areaOffset: jsonUint(areaObj.offset, `keyslot ${id} area offset`),
      areaSize: jsonUint(areaObj.size, `keyslot ${id} area size`),
      ...(slot.priority !== undefined ? { priority: jsonInt(slot.priority, `keyslot ${id} priority`) } : {})
    });
  }
  keyslots.sort((a, b) => a.id - b.id);

  const digests: Luks2Digest[] = [];
  for (const [idStr, rawDigest] of Object.entries(digestsObj)) {
    const id = jsonUint(idStr, `digest id "${idStr}"`);
    const dig = jsonObject(rawDigest, `digest ${id}`);
    const type = jsonString(dig.type, `digest ${id} type`);
    const hash = requireHash(dig.hash, `digest ${id} hash`);
    const iterations = jsonInt(dig.iterations, `digest ${id} iterations`, 1);
    const salt = decodeBase64(dig.salt, `digest ${id} salt`);
    const digest = decodeBase64(dig.digest, `digest ${id} digest`);
    if (salt.length !== 32) throw luksError(`digest ${id} salt must be 32 bytes`);
    if (digest.length < 20 || digest.length > 64) throw luksError(`invalid digest ${id} length`);
    digests.push({
      id,
      type,
      keyslots: parseNumericIds(dig.keyslots, `digest ${id} keyslots`),
      segments: parseNumericIds(dig.segments, `digest ${id} segments`),
      hash,
      iterations,
      salt,
      digest
    });
  }

  const segments: Luks2Segment[] = [];
  for (const [idStr, rawSegment] of Object.entries(segmentsObj)) {
    const id = jsonUint(idStr, `segment id "${idStr}"`);
    const seg = jsonObject(rawSegment, `segment ${id}`);
    const type = jsonString(seg.type, `segment ${id} type`);
    const offset = jsonUint(seg.offset, `segment ${id} offset`);
    if (seg.size === undefined) throw luksError(`invalid segment ${id} size`);
    let size: number | null = null;
    if (seg.size !== 'dynamic') size = jsonUint(seg.size, `segment ${id} size`);
    const flags = seg.flags !== undefined ? jsonStringArray(seg.flags, `segment ${id} flags`) : [];
    const hasIntegrity = seg.integrity !== undefined;
    let encryption = '';
    let sectorSize = 512;
    let ivTweak = 0;
    if (type === 'crypt') {
      encryption = jsonString(seg.encryption, `segment ${id} encryption`);
      if (seg.sector_size === undefined) throw luksError(`invalid segment ${id} sector_size`);
      sectorSize = jsonInt(seg.sector_size, `segment ${id} sector_size`, 512);
      if (sectorSize !== 512 && sectorSize !== 1024 && sectorSize !== 2048 && sectorSize !== 4096) {
        throw luksError(`unsupported sector size ${sectorSize} in segment ${id}`);
      }
      ivTweak = seg.iv_tweak !== undefined ? jsonUint(seg.iv_tweak, `segment ${id} iv_tweak`) : 0;
    } else if (type !== 'integrity' && type !== 'linear') {
      throw luksError(`unsupported segment type "${type}" in segment ${id}`);
    }
    segments.push({ id, type, offset, size, encryption, sectorSize, ivTweak, flags, hasIntegrity });
  }
  segments.sort((a, b) => a.id - b.id);
  if (segments.length > 0) {
    const minOffset = Math.min(...segments.map((seg) => seg.offset));
    if (keyslotsEnd > minOffset) throw luksError('LUKS2 keyslot area overlaps the data area');
  }

  const order = keyslots
    .filter((slot) => slot.priority !== 0)
    .sort((a, b) => (b.priority === 2 ? 1 : 0) - (a.priority === 2 ? 1 : 0) || a.id - b.id)
    .map((slot) => slot.id);

  return {
    version: 2,
    hdrSize,
    uuid,
    label,
    subsystem,
    checksumAlgorithm,
    keyslots,
    digests,
    segments,
    keyslotsStart,
    keyslotsEnd,
    configFlags,
    requirements,
    order
  };
}

/** Parse the LUKS1/LUKS2 header (LUKS2 checksum is verified). */
export function parseLuksHeader(reader: PartitionReader): LuksHeader {
  const version = detectLuksVersion(reader);
  if (version === 1) return parseLuks1Header(reader);
  if (version === 2) return parseLuks2Header(reader);
  throw luksError('Not a LUKS volume');
}

function diffuse(src: Buffer, hash: string): Buffer {
  const digestSize = crypto.createHash(hash).digest().length;
  const out = Buffer.alloc(src.length);
  let iv = 0;
  for (let pos = 0; pos < src.length; pos += digestSize, iv++) {
    const chunk = src.subarray(pos, Math.min(src.length, pos + digestSize));
    const h = crypto.createHash(hash);
    const prefix = Buffer.alloc(4);
    prefix.writeUInt32BE(iv, 0);
    h.update(prefix);
    h.update(chunk);
    const digest = h.digest();
    digest.copy(out, pos, 0, Math.min(digest.length, src.length - pos));
  }
  return out;
}

/** LUKS anti-forensic merge: reversibly collapses `stripes` pieces into the key. */
export function afMerge(src: Buffer, blockSize: number, stripes: number, hash: string): Buffer {
  if (blockSize <= 0 || stripes <= 0 || blockSize * stripes > src.length) {
    throw luksError('invalid anti-forensic split layout');
  }
  let acc: Buffer = Buffer.alloc(blockSize);
  for (let i = 0; i < stripes - 1; i++) {
    const piece = src.subarray(i * blockSize, (i + 1) * blockSize);
    for (let j = 0; j < blockSize; j++) acc[j] ^= piece[j];
    acc = diffuse(acc, hash);
  }
  const last = src.subarray((stripes - 1) * blockSize, stripes * blockSize);
  for (let j = 0; j < blockSize; j++) acc[j] ^= last[j];
  return acc;
}

interface CipherSpec {
  cipher: string;
  mode: 'xts' | 'cbc';
  iv: 'plain64' | 'essiv';
  essivHash?: string;
}

function parseCipherSpec(encryption: string): CipherSpec {
  const parts = encryption.trim().toLowerCase().split('-');
  if (parts.length < 3) throw luksError(`unsupported encryption "${encryption}"`);
  const cipher = parts[0];
  if (cipher !== 'aes') throw luksError(`unsupported cipher "${cipher}"`);
  const mode = parts[1];
  const ivSpec = parts.slice(2).join('-');
  if (mode === 'xts' && ivSpec === 'plain64') return { cipher, mode, iv: 'plain64' };
  if (mode === 'cbc' && ivSpec === 'plain64') return { cipher, mode, iv: 'plain64' };
  if (mode === 'cbc' && ivSpec.startsWith('essiv:')) {
    const hash = ivSpec.slice('essiv:'.length);
    if (!SUPPORTED_HASHES.has(hash)) throw luksError(`unsupported ESSIV hash "${hash}"`);
    return { cipher, mode, iv: 'essiv', essivHash: hash };
  }
  throw luksError(`unsupported encryption "${encryption}"`);
}

function cipherNameForBits(bits: number, mode: string): string {
  return `aes-${bits}-${mode}`;
}

/** Multiply a 16-byte XTS tweak by the primitive element x in GF(2^128). */
function xtsMultiplyAlphaInPlace(tweak: Buffer): void {
  let carry = 0;
  for (let i = 0; i < 16; i++) {
    const byte = tweak[i];
    tweak[i] = ((byte << 1) | carry) & 0xff;
    carry = (byte >> 7) & 1;
  }
  if (carry) tweak[0] ^= 0x87;
}

/**
 * AES-XTS decryption built on the AES-ECB block primitive. Electron ships
 * BoringSSL, which does not expose an "aes-*-xts" cipher to Node's crypto
 * module, so implementing the XTS tweak schedule over ECB keeps LUKS volumes
 * readable in the packaged app as well as under plain Node.js.
 */
function decryptXtsUnits(
  key: Buffer,
  data: Buffer,
  unitSize: number,
  ivTweak: number,
  ivLargeSectors: boolean,
  firstUnitIndex: number
): Buffer {
  if (key.length !== 32 && key.length !== 64) throw luksError(`AES-XTS needs a 32 or 64 byte key (got ${key.length})`);
  const half = key.length / 2;
  const ecbName = cipherNameForBits(half * 8, 'ecb');
  const dataKey = key.subarray(0, half);
  const tweakKey = key.subarray(half);
  const unitCount = data.length / unitSize;
  const sectorsPerUnit = unitSize / SECTOR_SIZE;
  const blocksPerUnit = unitSize / 16;

  // AES-ECB(tweakKey, LE64(sector) padded to 16 bytes) seeds each unit's tweak.
  const tweakInputs = Buffer.alloc(unitCount * 16);
  for (let i = 0; i < unitCount; i++) {
    const unitIndex = firstUnitIndex + i;
    const tweak = ivTweak + (ivLargeSectors ? unitIndex : unitIndex * sectorsPerUnit);
    if (!Number.isSafeInteger(tweak) || tweak < 0) throw luksError('data unit tweak out of range');
    tweakInputs.writeBigUInt64LE(BigInt(tweak), i * 16);
  }
  const tweakSeedCipher = crypto.createCipheriv(ecbName, tweakKey, null);
  tweakSeedCipher.setAutoPadding(false);
  const seeds = Buffer.concat([tweakSeedCipher.update(tweakInputs), tweakSeedCipher.final()]);

  // Expand each unit's seed into one tweak per 16-byte block.
  const tweaks = Buffer.allocUnsafe(data.length);
  for (let u = 0; u < unitCount; u++) {
    const base = u * unitSize;
    seeds.copy(tweaks, base, u * 16, (u + 1) * 16);
    for (let j = 1; j < blocksPerUnit; j++) {
      const prev = base + (j - 1) * 16;
      const cur = base + j * 16;
      tweaks.copy(tweaks, cur, prev, prev + 16);
      xtsMultiplyAlphaInPlace(tweaks.subarray(cur, cur + 16));
    }
  }

  // P = AES-ECB-decrypt(C XOR T) XOR T, one bulk ECB call for the whole input.
  const masked = Buffer.allocUnsafe(data.length);
  for (let i = 0; i < data.length; i++) masked[i] = data[i] ^ tweaks[i];
  const blockDecipher = crypto.createDecipheriv(ecbName, dataKey, null);
  blockDecipher.setAutoPadding(false);
  const blocks = Buffer.concat([blockDecipher.update(masked), blockDecipher.final()]);
  if (blocks.length !== data.length) throw luksError('decrypted data has an unexpected size');
  const out = Buffer.allocUnsafe(data.length);
  for (let i = 0; i < data.length; i++) out[i] = blocks[i] ^ tweaks[i];
  return out;
}

/**
 * Decrypt whole data units. `firstUnitIndex` is the index of the first unit
 * of `data` within the volume; `ivTweak` is added to each unit's sector
 * number. With `ivLargeSectors` the tweak counts data units, otherwise
 * 512-byte sectors (dm-crypt's default plain64 behaviour).
 */
function decryptUnits(
  encryption: string,
  key: Buffer,
  data: Buffer,
  unitSize: number,
  ivTweak: number,
  ivLargeSectors: boolean,
  firstUnitIndex = 0
): Buffer {
  if (unitSize < 512 || (unitSize & (unitSize - 1)) !== 0) throw luksError(`invalid data unit size ${unitSize}`);
  if (data.length % unitSize !== 0) throw luksError('data area is not aligned to the data unit size');
  const spec = parseCipherSpec(encryption);
  if (spec.mode === 'xts') {
    return decryptXtsUnits(key, data, unitSize, ivTweak, ivLargeSectors, firstUnitIndex);
  }
  if (key.length !== 16 && key.length !== 24 && key.length !== 32) {
    throw luksError(`AES-CBC needs a 16, 24 or 32 byte key (got ${key.length})`);
  }
  const decipherName = cipherNameForBits(key.length * 8, 'cbc');
  let essivKey: Buffer | null = null;
  let essivCipher: string | null = null;
  if (spec.iv === 'essiv') {
    essivKey = crypto.createHash(spec.essivHash!).update(key).digest();
    if (essivKey.length !== 16 && essivKey.length !== 24 && essivKey.length !== 32) {
      throw luksError('ESSIV hash size does not match an AES key size');
    }
    essivCipher = cipherNameForBits(essivKey.length * 8, 'ecb');
  }

  const out = Buffer.alloc(data.length);
  const units = data.length / unitSize;
  const sectorsPerUnit = unitSize / SECTOR_SIZE;
  for (let i = 0; i < units; i++) {
    const unitIndex = firstUnitIndex + i;
    const tweak = ivTweak + (ivLargeSectors ? unitIndex : unitIndex * sectorsPerUnit);
    if (!Number.isSafeInteger(tweak) || tweak < 0) throw luksError('data unit tweak out of range');
    let iv: Buffer;
    if (spec.iv === 'plain64') {
      iv = Buffer.alloc(16);
      iv.writeBigUInt64LE(BigInt(tweak), 0);
    } else {
      const input = Buffer.alloc(16);
      input.writeBigUInt64LE(BigInt(tweak), 0);
      const ecb = crypto.createCipheriv(essivCipher!, essivKey!, null);
      ecb.setAutoPadding(false);
      iv = Buffer.concat([ecb.update(input), ecb.final()]);
    }
    const decipher = crypto.createDecipheriv(decipherName, key, iv);
    decipher.setAutoPadding(false);
    const start = i * unitSize;
    const decrypted = Buffer.concat([decipher.update(data.subarray(start, start + unitSize)), decipher.final()]);
    if (decrypted.length !== unitSize) throw luksError('decrypted data unit has an unexpected size');
    decrypted.copy(out, start);
  }
  return out;
}

function deriveLuks2SlotKey(slot: Luks2Keyslot, passphrase: Buffer): Buffer {
  // The keyslot area is encrypted with a key of area.key_size bytes; the
  // recovered volume key inside may have a different length (keyslot.key_size).
  const keyLength = slot.areaKeySize;
  if (keyLength < 16 || keyLength > 128) throw luksError(`keyslot ${slot.id} has an invalid area key size`);
  const kdf = slot.kdf;
  if (kdf.type === 'pbkdf2') {
    if (kdf.iterations === undefined || kdf.iterations > MAX_KDF_ITERATIONS) {
      throw luksError(`keyslot ${slot.id} has invalid PBKDF2 iterations`);
    }
    const hash = requireHash(kdf.hash, `keyslot ${slot.id} kdf hash`);
    return crypto.pbkdf2Sync(passphrase, kdf.salt, kdf.iterations, keyLength, hash);
  }
  if (kdf.type === 'argon2i' || kdf.type === 'argon2id') {
    const time = kdf.time;
    const memory = kdf.memory;
    const cpus = kdf.cpus;
    if (time === undefined || memory === undefined || cpus === undefined) {
      throw luksError(`keyslot ${slot.id} has incomplete Argon2 parameters`);
    }
    if (time < 1 || time > 4096 || cpus < 1 || cpus > 64 || memory < 8 * cpus || memory > MAX_ARGON2_MEMORY_KB) {
      throw luksError(`keyslot ${slot.id} has out-of-range Argon2 parameters`);
    }
    try {
      return deriveArgon2Key(kdf.type, {
        message: passphrase,
        nonce: kdf.salt,
        parallelism: cpus,
        tagLength: keyLength,
        memory,
        passes: time
      });
    } catch (error) {
      throw luksError(
        `keyslot ${slot.id} Argon2 derivation failed: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }
  throw luksError(`unsupported keyslot KDF "${kdf.type}"`);
}

function makeDataReader(
  reader: PartitionReader,
  payloadOffset: number,
  dataSize: number,
  encryption: string,
  key: Buffer,
  sectorSize: number,
  ivTweak: number,
  ivLargeSectors: boolean
): PartitionReader {
  // Validate the cipher spec/key once up front so unsupported volumes fail at open time.
  decryptUnits(encryption, key, Buffer.alloc(0), sectorSize, ivTweak, ivLargeSectors);
  return {
    size: dataSize,
    read(offset: number, length: number): Buffer {
      if (
        !Number.isInteger(offset) ||
        !Number.isInteger(length) ||
        offset < 0 ||
        length < 0 ||
        offset + length > dataSize
      ) {
        throw luksError(`decrypted volume read out of bounds: ${offset}+${length} > ${dataSize}`);
      }
      if (length === 0) return Buffer.alloc(0);
      const firstUnit = Math.floor(offset / sectorSize);
      const lastUnit = Math.floor((offset + length - 1) / sectorSize);
      const startByte = firstUnit * sectorSize;
      const endByte = Math.min(dataSize, (lastUnit + 1) * sectorSize);
      const encrypted = reader.read(payloadOffset + startByte, endByte - startByte);
      if (encrypted.length !== endByte - startByte) throw luksError('encrypted volume read returned short data');
      const decrypted = decryptUnits(encryption, key, encrypted, sectorSize, ivTweak, ivLargeSectors, firstUnit);
      const startInChunk = offset - startByte;
      return decrypted.subarray(startInChunk, startInChunk + length);
    }
  };
}

export interface OpenLuksVolume {
  version: 1 | 2;
  uuid: string;
  encryption: string;
  keyBytes: number;
  sectorSize: number;
  payloadOffset: number;
  dataSize: number;
  ivTweak: number;
  /** Decrypted view of the data area (read-only). */
  reader: PartitionReader;
}

function openLuks1(reader: PartitionReader, header: Luks1Header, passphrase: Buffer): OpenLuksVolume {
  const hash = requireHash(header.hashSpec, 'LUKS1 hash-spec');
  const payloadOffset = header.payloadOffsetSectors * SECTOR_SIZE;
  const dataSize = Math.floor((reader.size - payloadOffset) / SECTOR_SIZE) * SECTOR_SIZE;
  if (dataSize <= 0) throw luksError('LUKS1 payload area is empty');
  if (header.mkDigestIterations > MAX_KDF_ITERATIONS) throw luksError('LUKS1 digest iterations are too large');
  const encryption = `${header.cipherName.toLowerCase()}-${header.cipherMode.toLowerCase()}`;
  // Validate the cipher spec early.
  parseCipherSpec(encryption);

  let unsupported: string | undefined;
  for (const slot of header.slots) {
    if (!slot.active) continue;
    try {
      if (slot.iterations <= 0 || slot.iterations > MAX_KDF_ITERATIONS) throw luksError('invalid slot iterations');
      if (slot.stripes <= 0 || slot.stripes > 1_000_000) throw luksError('invalid slot stripe count');
      if (crypto.createHash(hash).digest().length === 0) throw luksError('invalid hash');
      const slotKey = crypto.pbkdf2Sync(passphrase, slot.salt, slot.iterations, header.keyBytes, hash);
      const afLength = header.keyBytes * slot.stripes;
      const storedLength = Math.ceil(afLength / SECTOR_SIZE) * SECTOR_SIZE;
      const materialOffset = slot.keyMaterialOffsetSectors * SECTOR_SIZE;
      if (materialOffset < LUKS1_HEADER_SIZE || materialOffset + storedLength > payloadOffset) {
        throw luksError(`keyslot ${slot.index} area lies outside the header`);
      }
      const encrypted = readQuiet(reader, materialOffset, storedLength);
      if (!encrypted) throw luksError(`keyslot ${slot.index} area could not be read`);
      const decrypted = decryptUnits(encryption, slotKey, encrypted, SECTOR_SIZE, 0, false);
      slotKey.fill(0);
      const masterKey = afMerge(decrypted.subarray(0, afLength), header.keyBytes, slot.stripes, hash);
      const digest = crypto.pbkdf2Sync(masterKey, header.mkDigestSalt, header.mkDigestIterations, 20, hash);
      if (!digest.equals(header.mkDigest)) {
        masterKey.fill(0);
        continue;
      }
      return {
        version: 1,
        uuid: header.uuid,
        encryption,
        keyBytes: header.keyBytes,
        sectorSize: SECTOR_SIZE,
        payloadOffset,
        dataSize,
        ivTweak: 0,
        reader: makeDataReader(reader, payloadOffset, dataSize, encryption, masterKey, SECTOR_SIZE, 0, false)
      };
    } catch (error) {
      unsupported ??= error instanceof Error ? error.message : String(error);
    }
  }
  if (unsupported) throw luksError(`LUKS1 volume could not be unlocked (${stripLuksPrefix(unsupported)})`);
  throw luksError('passphrase does not match any active keyslot');
}

function openLuks2(reader: PartitionReader, header: Luks2Header, passphrase: Buffer): OpenLuksVolume {
  if (header.requirements.length > 0) {
    throw luksError(`LUKS2 volume requires unsupported features: ${header.requirements.join(', ')}`);
  }
  const slots = new Map(header.keyslots.map((slot) => [slot.id, slot]));
  let unsupported: string | undefined;
  for (const slotId of header.order) {
    const slot = slots.get(slotId);
    if (!slot) continue;
    try {
      if (slot.type !== 'luks2') throw luksError(`keyslot ${slot.id} type "${slot.type}" is not supported`);
      if (slot.areaType !== undefined && slot.areaType !== 'raw') {
        throw luksError(`keyslot ${slot.id} area type "${slot.areaType}" is not supported`);
      }
      if (slot.afType !== 'luks1') throw luksError(`keyslot ${slot.id} AF type "${slot.afType}" is not supported`);
      if (slot.afStripes <= 0 || slot.afStripes > 1_000_000) throw luksError(`keyslot ${slot.id} has an invalid stripe count`);
      if (slot.keySize < 16 || slot.keySize > 128) throw luksError(`keyslot ${slot.id} has an invalid key size`);
      if (
        slot.areaSize <= 0 ||
        slot.areaOffset < header.keyslotsStart ||
        slot.areaOffset + slot.areaSize > header.keyslotsEnd
      ) {
        throw luksError(`keyslot ${slot.id} area lies outside the keyslot area`);
      }
      const afLength = slot.keySize * slot.afStripes;
      if (!Number.isSafeInteger(afLength)) throw luksError(`keyslot ${slot.id} key material is too large`);
      const areaLength = Math.ceil(afLength / SECTOR_SIZE) * SECTOR_SIZE;
      if (areaLength > slot.areaSize) throw luksError(`keyslot ${slot.id} area is smaller than its key material`);

      const slotKey = deriveLuks2SlotKey(slot, passphrase);
      let masterKey: Buffer;
      try {
        const encrypted = readQuiet(reader, slot.areaOffset, areaLength);
        if (!encrypted) throw luksError(`keyslot ${slot.id} area could not be read`);
        const decrypted = decryptUnits(slot.areaEncryption, slotKey, encrypted, SECTOR_SIZE, 0, false);
        masterKey = afMerge(decrypted.subarray(0, afLength), slot.keySize, slot.afStripes, slot.afHash);
      } finally {
        slotKey.fill(0);
      }

      const digestEntry = header.digests.find((d) => d.keyslots.includes(slot.id));
      if (!digestEntry) {
        masterKey.fill(0);
        throw luksError(`no digest is associated with keyslot ${slot.id}`);
      }
      if (digestEntry.type !== 'pbkdf2') {
        masterKey.fill(0);
        throw luksError(`unsupported digest type "${digestEntry.type}"`);
      }
      if (digestEntry.iterations > MAX_KDF_ITERATIONS) {
        masterKey.fill(0);
        throw luksError('digest iterations are too large');
      }
      const hashLength = crypto.createHash(digestEntry.hash).digest().length;
      const expected = digestEntry.digest;
      if (expected.length !== 20 && expected.length !== hashLength) {
        masterKey.fill(0);
        throw luksError(`digest ${digestEntry.id} has an invalid length`);
      }
      const computed = crypto.pbkdf2Sync(masterKey, digestEntry.salt, digestEntry.iterations, expected.length, digestEntry.hash);
      const matched = computed.equals(expected);
      computed.fill(0);
      if (!matched) {
        masterKey.fill(0);
        continue;
      }

      if (digestEntry.segments.length !== 1) {
        masterKey.fill(0);
        throw luksError(`digest ${digestEntry.id} must reference exactly one crypt segment`);
      }
      const segment = header.segments.find((seg) => seg.id === digestEntry.segments[0]);
      if (!segment) {
        masterKey.fill(0);
        throw luksError(`digest ${digestEntry.id} references a missing segment`);
      }
      if (segment.type !== 'crypt' || segment.hasIntegrity) {
        masterKey.fill(0);
        throw luksError('only plain dm-crypt segments are supported (dm-integrity/AEAD is unsupported)');
      }
      for (const flag of segment.flags) {
        if (flag !== 'iv_large_sectors') {
          masterKey.fill(0);
          throw luksError(`unsupported segment flag "${flag}"`);
        }
      }
      if (segment.offset < header.keyslotsEnd || segment.offset >= reader.size) {
        masterKey.fill(0);
        throw luksError('segment offset lies outside the data area');
      }
      const available = reader.size - segment.offset;
      let dataSize: number;
      if (segment.size === null) {
        // "dynamic": the segment runs to the end of the partition. Like the
        // kernel's dm-crypt mapping, ignore a trailing partial sector.
        dataSize = Math.floor(available / segment.sectorSize) * segment.sectorSize;
      } else {
        if (segment.size <= 0 || segment.size % segment.sectorSize !== 0 || segment.size > available) {
          masterKey.fill(0);
          throw luksError('segment size is invalid for this partition');
        }
        dataSize = segment.size;
      }
      if (dataSize <= 0) {
        masterKey.fill(0);
        throw luksError('segment is empty');
      }
      parseCipherSpec(segment.encryption);
      const ivLargeSectors =
        segment.flags.includes('iv_large_sectors') || header.configFlags.includes('iv_large_sectors');
      try {
        const dataReader = makeDataReader(
          reader,
          segment.offset,
          dataSize,
          segment.encryption,
          masterKey,
          segment.sectorSize,
          segment.ivTweak,
          ivLargeSectors
        );
        return {
          version: 2,
          uuid: header.uuid,
          encryption: segment.encryption,
          keyBytes: slot.keySize,
          sectorSize: segment.sectorSize,
          payloadOffset: segment.offset,
          dataSize,
          ivTweak: segment.ivTweak,
          reader: dataReader
        };
      } catch (error) {
        masterKey.fill(0);
        throw error;
      }
    } catch (error) {
      unsupported ??= error instanceof Error ? error.message : String(error);
    }
  }
  if (unsupported) throw luksError(`LUKS2 volume could not be unlocked (${stripLuksPrefix(unsupported)})`);
  throw luksError('passphrase does not match any active keyslot');
}

function stripLuksPrefix(message: string): string {
  return message.startsWith('LUKS: ') ? message.slice('LUKS: '.length) : message;
}

/**
 * Unlock a LUKS1 or LUKS2 partition in memory and return a decrypted reader
 * for its data area. Only a passphrase is accepted; tokens, detached headers
 * and non-AES ciphers are unsupported.
 */
export function openLuksVolume(reader: PartitionReader, passphrase: string): OpenLuksVolume {
  const header = parseLuksHeader(reader);
  const pass = Buffer.from(passphrase, 'utf8');
  return header.version === 1 ? openLuks1(reader, header, pass) : openLuks2(reader, header, pass);
}
