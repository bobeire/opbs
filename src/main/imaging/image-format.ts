import * as zlib from 'zlib';
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import * as fzstd from 'fzstd';
import { loadNative } from '../utils/native-loader';

/**
 * zstdify ships ESM-only ("type": "module"), which Electron 28's Node 18
 * cannot `require()`. The build bundles it to dist/zstdify.cjs (CJS) for the
 * desktop app; where that bundle is absent (vitest source runs, fresh tree)
 * the ESM package itself still loads under the bundled stock Node. Prefer the
 * bundle so every runtime resolves the codec synchronously.
 */
function loadZstdify(): typeof import('zstdify') {
  const bundle = path.resolve(__dirname, '../zstdify.cjs');
  if (fs.existsSync(bundle)) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require(bundle) as typeof import('zstdify');
  }
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('zstdify') as typeof import('zstdify');
}

const zstdify = loadZstdify();

export const IMAGE_MAGIC = 'OPBS';
/** v3 adds source GPT disk/partition GUIDs in each partition entry's unused
 *  bytes (v1/v2 remain readable). A restored UEFI Windows disk needs the
 *  original GUIDs: its BCD locks its boot entry to the disk GUID and the
 *  partition GUID. */
export const IMAGE_VERSION = 3;
export const HEADER_SIZE = 256;
export const PARTITION_TABLE_ENTRY_SIZE = 64;
/** Partition-entry bytes holding the optional 32-byte disk/partition identity
 *  block in v3: GPT disk GUID (16) + unique partition GUID (16), or a 4-byte
 *  MBR disk signature followed by zeroes. Earlier versions left them zero. */
const ENTRY_IDENTITY_OFFSETS = [4, 5, 6, 7, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63];
export const BLOCK_INDEX_ENTRY_SIZE = 32;
export const BLOCK_INDEX_ENTRY_SIZE_V1 = 28;

export const COMPRESSION_NONE = 0;
export const COMPRESSION_DEFLATE = 1;
export const COMPRESSION_ZSTD = 2;

export type CompressionType = 'none' | 'deflate' | 'zstd';

export const FLAG_HAS_BLOCK_INDEX = 0x1;
export const FLAG_VERIFIED = 0x2;
export const FLAG_INCREMENTAL = 0x4;
export const FLAG_RESUMED = 0x8;
export const FLAG_MULTI_VOLUME = 0x10;
/**
 * The image was captured WITHOUT a consistent point in time — some partition
 * was read live because no shadow copy was available. It may restore as a
 * filesystem that looks corrupt even though every block verifies.
 *
 * This has to live in the header, not only in the job result: the result is
 * gone by the time anyone restores, and the person restoring is usually not
 * the person who made the backup. (Field report 2026-11-04.)
 */
export const FLAG_INCONSISTENT_CAPTURE = 0x20;

/** Byte offset of the flags field inside the 256-byte image header. */
export const FLAGS_OFFSET = 36;

export const CIPHER_NONE = 0;
export const CIPHER_AES256_GCM = 1;
export const GCM_IV_LENGTH = 12;
export const GCM_TAG_LENGTH = 16;
export const SALT_LENGTH = 16;
export const KEY_LENGTH = 32;
/**
 * PBKDF2-HMAC-SHA256 iterations for new encrypted images (OWASP 2023+
 * guidance). Stored per-image in the header, so existing images keep
 * deriving with their recorded count — bumping this only strengthens
 * images created from now on.
 */
export const KDF_ITERATIONS_DEFAULT = 600000;

/** Byte offset of the fixed-size base-image path field inside the header. */
export const BASE_IMAGE_PATH_OFFSET = 128;
export const BASE_IMAGE_PATH_LENGTH = 128;

/** Source-disk identity fields inside the header (used for same-disk restore guards). */
export const SOURCE_DISK_MODEL_OFFSET = 72;
export const SOURCE_DISK_SERIAL_OFFSET = 100;
export const SOURCE_DISK_IDENTITY_LENGTH = 28;

export const DEFAULT_BLOCK_SIZE = 1024 * 1024;
const CRC_TABLE = buildCrcTable();

export interface ImageHeader {
  version: number;
  timestamp: number;
  totalBytes: number;
  blockSize: number;
  compressionId: number;
  partitionCount: number;
  flags: number;
  blockIndexOffset: number;
  cipherId: number;
  kdfIterations: number;
  salt: Buffer;
  baseImagePath: string;
  /** Model/serial of the disk the image was taken from ('' when unavailable or on old images). */
  sourceDiskModel: string;
  sourceDiskSerial: string;
  /** Maximum size in bytes for each volume file (0 = single volume, no splitting).
   *  Stored as uint16 MB in the header at offset 6. */
  maxVolumeSize?: number;
}

export interface PartitionEntryMeta {
  partitionIndex: number;
  size: number;
  offsetOnDisk: number;
  firstBlockFileOffset: number;
  blockCount: number;
  /** Source GPT disk GUID (v3 images captured on GPT disks). */
  gptDiskGuid?: string;
  /** Source GPT unique partition GUID (v3 images captured on GPT disks). */
  gptPartitionGuid?: string;
  /** Source MBR disk signature (v3 images captured on MBR disks; 0 absent). */
  mbrDiskSignature?: number;
}

export interface BlockRecord {
  partitionIndex: number;
  blockIndex: number;
  fileOffset: number;
  rawSize: number;
  compSize: number;
  rawCrc32: number;
  /** Volume index for multi-volume images (0 for single-volume). */
  volumeIndex?: number;
}

export interface ImageInfo {
  header: ImageHeader;
  partitions: PartitionEntryMeta[];
  blocks: BlockRecord[];
  dataOffset: number;
}

/** Cipher parameters for writing a new image (key derived from passphrase). */
export interface ImageCipher {
  cipherId: number;
  salt: Buffer;
  kdfIterations: number;
  key: Buffer;
}

export interface EncryptionMetadata {
  cipherId: number;
  saltHex: string;
  kdfIterations: number;
  keyHex: string;
}

export function metadataFromCipher(cipher: ImageCipher): EncryptionMetadata {
  return {
    cipherId: cipher.cipherId,
    saltHex: cipher.salt.toString('hex'),
    kdfIterations: cipher.kdfIterations,
    keyHex: cipher.key.toString('hex')
  };
}

export function cipherFromMetadata(meta: EncryptionMetadata): ImageCipher {
  return {
    cipherId: meta.cipherId,
    salt: Buffer.from(meta.saltHex, 'hex'),
    kdfIterations: meta.kdfIterations,
    key: Buffer.from(meta.keyHex, 'hex')
  };
}

/** Key needed to read an encrypted image, derived from its stored KDF params. */
export function deriveImageKey(passphrase: string, salt: Buffer, kdfIterations: number): Buffer {
  return crypto.pbkdf2Sync(passphrase, salt, kdfIterations, KEY_LENGTH, 'sha256');
}

export function newImageCipher(passphrase: string): ImageCipher {
  const salt = crypto.randomBytes(SALT_LENGTH);
  const cipherId = passphrase ? CIPHER_AES256_GCM : CIPHER_NONE;
  if (!passphrase) {
    return { cipherId, salt, kdfIterations: 0, key: Buffer.alloc(KEY_LENGTH) };
  }
  return {
    cipherId,
    salt,
    kdfIterations: KDF_ITERATIONS_DEFAULT,
    key: deriveImageKey(passphrase, salt, KDF_ITERATIONS_DEFAULT)
  };
}

/** Usable bytes in the header's base-path field (the last byte stays NUL). */
export const BASE_IMAGE_PATH_MAX_BYTES = BASE_IMAGE_PATH_LENGTH - 1;

/**
 * Encode a base image path into the fixed-size header field as UTF-8,
 * truncated to the field on a character boundary so a multi-byte character is
 * never cut in half. Callers that need the value to survive should build it
 * with `baseImageHeaderValue`, which never lets truncation happen.
 *
 * Older versions wrote this field with 'ascii', which Node treats as latin1
 * when encoding: a character below U+0100 became one byte and anything higher
 * became its low byte. `decodeBaseImagePath` reads both forms.
 */
export function encodeBaseImagePath(value: string | undefined): Buffer {
  const buf = Buffer.alloc(BASE_IMAGE_PATH_LENGTH);
  if (value) {
    const bytes = Buffer.from(value, 'utf8');
    let end = Math.min(bytes.length, BASE_IMAGE_PATH_MAX_BYTES);
    // Back up while the first dropped byte is a UTF-8 continuation byte.
    while (end > 0 && end < bytes.length && (bytes[end] & 0xc0) === 0x80) {
      end--;
    }
    bytes.copy(buf, 0, 0, end);
  }
  return buf;
}

/**
 * Decode the header's base-path field. Valid UTF-8 is read as such; anything
 * else is a legacy latin1-style value, so accented names written by an older
 * version come back correctly instead of being mangled to 7 bits. Characters
 * above U+00FF were already lost when an old version wrote them.
 */
export function decodeBaseImagePath(buf: Buffer): string {
  const end = buf.indexOf(0);
  const raw = buf.subarray(0, end === -1 ? buf.length : end);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(raw);
  } catch {
    return raw.toString('latin1');
  }
}

/**
 * The file name at the end of a stored base path. Splits on both separators,
 * because a header written on Windows has to yield its file name when it is
 * read somewhere that uses `/`, which `path.basename` would not do.
 */
export function baseImageFileName(storedBasePath: string): string {
  return storedBasePath.split(/[\\/]/).pop() ?? '';
}

/**
 * The value to record in a new incremental image's header for its base.
 *
 * The field holds 127 bytes, which a deep folder or a network path easily
 * exceeds. A longer value used to be cut off silently (and a non-ASCII name
 * mangled), leaving a chain that could never be restored. In order of
 * preference:
 *
 *  1. the full path, when it is plain ASCII and fits - unchanged from before,
 *     so older OPBS versions keep reading these images;
 *  2. just the base's file name, when it sits in the same folder as the new
 *     image, which is where chains live. Every reader looks beside the
 *     referencing image first, so this survives moves, copies, other drive
 *     letters and recovery media;
 *  3. the full path, when it fits as UTF-8;
 *  4. otherwise it throws, so the backup stops before writing anything rather
 *     than producing a chain that cannot be restored.
 */
export function baseImageHeaderValue(newImagePath: string, basePath: string): string {
  if (!basePath) return '';
  const bytesOf = (value: string): number => Buffer.byteLength(value, 'utf8');
  // eslint-disable-next-line no-control-regex
  const isAscii = (value: string): boolean => /^[\x00-\x7f]*$/.test(value);

  if (isAscii(basePath) && bytesOf(basePath) <= BASE_IMAGE_PATH_MAX_BYTES) {
    return basePath;
  }

  const fold = (p: string): string => (process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p));
  const name = path.basename(basePath);
  if (name && fold(path.dirname(basePath)) === fold(path.dirname(newImagePath)) && bytesOf(name) <= BASE_IMAGE_PATH_MAX_BYTES) {
    return name;
  }

  if (bytesOf(basePath) <= BASE_IMAGE_PATH_MAX_BYTES) {
    return basePath;
  }

  throw new Error(
    `The base image path is too long to record in the image header (${bytesOf(basePath)} bytes; the limit is ${BASE_IMAGE_PATH_MAX_BYTES}). ` +
      'Keep the incremental chain in a single folder, or shorten the folder path.'
  );
}

/** Encode a string into a fixed-size ASCII field (truncated, NUL-padded). */
function encodeAsciiField(value: string | undefined, size: number): Buffer {
  const buf = Buffer.alloc(size);
  if (value) {
    buf.write(value.slice(0, size - 1), 0, 'ascii');
  }
  return buf;
}

function decodeAsciiField(buf: Buffer): string {
  const end = buf.indexOf(0);
  const len = end === -1 ? buf.length : end;
  return buf.toString('ascii', 0, len);
}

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

interface NativeZstdFunctions {
  zstdCompress?: (data: Uint8Array, level?: number) => Uint8Array;
  zstdDecompress?: (data: Uint8Array, maxOutput?: number) => Uint8Array;
}

let nativeZstd: NativeZstdFunctions | null | undefined;

function getNativeZstdFunctions(): NativeZstdFunctions | null {
  if (nativeZstd === undefined) {
    try {
      const mod = loadNative<NativeZstdFunctions>();
      nativeZstd =
        typeof mod.zstdCompress === 'function' && typeof mod.zstdDecompress === 'function'
          ? { zstdCompress: mod.zstdCompress, zstdDecompress: mod.zstdDecompress }
          : null;
    } catch {
      nativeZstd = null;
    }
  }
  return nativeZstd;
}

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

export function encodeHeader(header: ImageHeader): Buffer {
  const buf = Buffer.alloc(HEADER_SIZE);
  buf.write(IMAGE_MAGIC, 0, 'ascii');
  buf.writeUInt16LE(header.version, 4);
  buf.writeUInt16LE(header.maxVolumeSize ? Math.ceil(header.maxVolumeSize / (1024 * 1024)) : 0, 6);
  buf.writeBigUInt64LE(BigInt(header.timestamp), 8);
  buf.writeBigUInt64LE(BigInt(header.totalBytes), 16);
  buf.writeUInt32LE(header.blockSize, 24);
  buf.writeUInt32LE(header.compressionId, 28);
  buf.writeUInt32LE(header.partitionCount, 32);
  buf.writeUInt32LE(header.flags, 36);
  buf.writeBigUInt64LE(BigInt(header.blockIndexOffset), 40);
  buf.writeUInt32LE(header.cipherId, 48);
  buf.writeUInt32LE(header.kdfIterations, 52);
  const salt = header.salt ?? Buffer.alloc(SALT_LENGTH);
  salt.copy(buf, 56, 0, SALT_LENGTH);
  encodeSourceDiskIdentity(header.sourceDiskModel ?? '', header.sourceDiskSerial ?? '').copy(buf, SOURCE_DISK_MODEL_OFFSET);
  encodeBaseImagePath(header.baseImagePath ?? '').copy(buf, BASE_IMAGE_PATH_OFFSET, 0, BASE_IMAGE_PATH_LENGTH);
  return buf;
}

export function encodeSourceDiskIdentity(model: string, serial: string): Buffer {
  const buf = Buffer.alloc(SOURCE_DISK_SERIAL_OFFSET + SOURCE_DISK_IDENTITY_LENGTH - SOURCE_DISK_MODEL_OFFSET);
  encodeAsciiField(model, SOURCE_DISK_IDENTITY_LENGTH).copy(buf, 0);
  encodeAsciiField(serial, SOURCE_DISK_IDENTITY_LENGTH).copy(buf, SOURCE_DISK_IDENTITY_LENGTH);
  return buf;
}

/**
 * The header keeps at most `SOURCE_DISK_IDENTITY_LENGTH - 1` ASCII characters
 * of the disk model and serial. Every comparison against a live disk value must
 * run through this, or a model/serial longer than the field can never match
 * what was stored and the disk is reported as a different one (issue #14).
 */
export function normalizeSourceDiskIdentity(value: string | undefined): string {
  if (!value) return '';
  return decodeAsciiField(encodeAsciiField(value, SOURCE_DISK_IDENTITY_LENGTH));
}

export function parseHeader(buf: Buffer): ImageHeader {
  if (buf.length < HEADER_SIZE) {
    throw new Error('Image header is truncated');
  }
  if (buf.toString('ascii', 0, 4) !== IMAGE_MAGIC) {
    throw new Error('Not an OPBS image (bad magic)');
  }
  return {
    version: buf.readUInt16LE(4),
    timestamp: Number(buf.readBigUInt64LE(8)),
    totalBytes: Number(buf.readBigUInt64LE(16)),
    blockSize: buf.readUInt32LE(24),
    compressionId: buf.readUInt32LE(28),
    partitionCount: buf.readUInt32LE(32),
    flags: buf.readUInt32LE(36),
    blockIndexOffset: Number(buf.readBigUInt64LE(40)),
    cipherId: buf.readUInt32LE(48),
    kdfIterations: buf.readUInt32LE(52),
    salt: Buffer.from(buf.subarray(56, 56 + SALT_LENGTH)),
    baseImagePath: decodeBaseImagePath(buf.subarray(BASE_IMAGE_PATH_OFFSET, BASE_IMAGE_PATH_OFFSET + BASE_IMAGE_PATH_LENGTH)),
    sourceDiskModel: decodeAsciiField(buf.subarray(SOURCE_DISK_MODEL_OFFSET, SOURCE_DISK_MODEL_OFFSET + SOURCE_DISK_IDENTITY_LENGTH)),
    sourceDiskSerial: decodeAsciiField(buf.subarray(SOURCE_DISK_SERIAL_OFFSET, SOURCE_DISK_SERIAL_OFFSET + SOURCE_DISK_IDENTITY_LENGTH)),
    maxVolumeSize: (() => { const mb = buf.readUInt16LE(6); return mb > 0 ? mb * 1024 * 1024 : undefined; })()
  };
}

const GUID_TEXT = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

/** Parse "XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX" into the 16 raw GPT bytes
 *  (first three fields little-endian, as the disk stores them). */
export function parseGuidRaw(text: string): Buffer | null {
  if (!GUID_TEXT.test(text)) return null;
  const hex = text.replace(/-/g, '');
  const b = Buffer.from(hex, 'hex');
  return Buffer.from([b[3], b[2], b[1], b[0], b[5], b[4], b[7], b[6], ...b.subarray(8)]);
}

/** Inverse of parseGuidRaw: raw GPT bytes to the standard text form. */
export function formatGuidRaw(raw: Buffer): string {
  if (raw.length < 16) throw new Error('GUID needs 16 bytes');
  const order = [3, 2, 1, 0, 5, 4, 7, 6, 8, 9, 10, 11, 12, 13, 14, 15];
  const hex = order.map((i) => raw[i].toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`.toUpperCase();
}

export function encodePartitionEntry(entry: PartitionEntryMeta): Buffer {
  const buf = Buffer.alloc(PARTITION_TABLE_ENTRY_SIZE);
  buf.writeUInt32LE(Math.max(0, entry.partitionIndex), 0);
  buf.writeUInt32LE(0, 4);
  buf.writeBigUInt64LE(BigInt(Math.max(0, entry.size)), 8);
  buf.writeBigUInt64LE(BigInt(Math.max(0, entry.offsetOnDisk)), 16);
  buf.writeBigUInt64LE(BigInt(Math.max(0, entry.firstBlockFileOffset)), 24);
  buf.writeUInt32LE(Math.max(0, entry.blockCount), 32);
  buf.writeUInt32LE(0, 36);

  const identity = Buffer.alloc(32);
  if (entry.gptDiskGuid && entry.gptPartitionGuid) {
    const disk = parseGuidRaw(entry.gptDiskGuid);
    const part = parseGuidRaw(entry.gptPartitionGuid);
    if (!disk || !part) {
      throw new Error(`Invalid GPT disk/partition GUID in partition ${entry.partitionIndex} entry`);
    }
    disk.copy(identity, 0);
    part.copy(identity, 16);
  } else if (entry.mbrDiskSignature) {
    identity.writeUInt32LE(entry.mbrDiskSignature >>> 0, 0);
  }
  for (let i = 0; i < ENTRY_IDENTITY_OFFSETS.length; i++) {
    buf[ENTRY_IDENTITY_OFFSETS[i]] = identity[i];
  }
  return buf;
}

export function parsePartitionEntry(buf: Buffer): PartitionEntryMeta {
  const out: PartitionEntryMeta = {
    partitionIndex: buf.readUInt32LE(0),
    size: Number(buf.readBigUInt64LE(8)),
    offsetOnDisk: Number(buf.readBigUInt64LE(16)),
    firstBlockFileOffset: Number(buf.readBigUInt64LE(24)),
    blockCount: buf.readUInt32LE(32)
  };
  const identity = Buffer.alloc(32);
  for (let i = 0; i < ENTRY_IDENTITY_OFFSETS.length; i++) {
    identity[i] = buf[ENTRY_IDENTITY_OFFSETS[i]];
  }
  if (identity.every((b) => b === 0)) return out;
  const partitionRaw = identity.subarray(16, 32);
  const diskRaw = Buffer.from(identity.subarray(0, 16));
  if (partitionRaw.every((b) => b === 0) && diskRaw.subarray(4).every((b) => b === 0) && diskRaw.readUInt32LE(0) !== 0) {
    out.mbrDiskSignature = diskRaw.readUInt32LE(0);
    return out;
  }
  out.gptDiskGuid = formatGuidRaw(diskRaw);
  out.gptPartitionGuid = formatGuidRaw(partitionRaw);
  return out;
}

export function encodeBlockIndexEntry(record: BlockRecord): Buffer {
  // The on-disk field is unsigned. A negative partition index reaches here only
  // from a job built off a bogus partition listing; name the cause instead of
  // letting Node throw a bare RangeError after a long capture.
  if (!Number.isInteger(record.partitionIndex) || record.partitionIndex < 0) {
    throw new Error(
      `Invalid block index partition ${record.partitionIndex}: partition indexes must be zero or greater`
    );
  }
  const buf = Buffer.alloc(BLOCK_INDEX_ENTRY_SIZE);
  buf.writeUInt32LE(record.partitionIndex, 0);
  buf.writeUInt32LE(record.blockIndex, 4);
  buf.writeBigUInt64LE(BigInt(record.fileOffset), 8);
  buf.writeUInt32LE(record.rawSize, 16);
  buf.writeUInt32LE(record.compSize, 20);
  buf.writeUInt32LE(record.rawCrc32, 24);
  buf.writeUInt32LE(record.volumeIndex ?? 0, 28);
  return buf;
}

export function parseBlockIndexEntry(buf: Buffer, version: number = IMAGE_VERSION): BlockRecord {
  const entrySize = version >= 2 ? BLOCK_INDEX_ENTRY_SIZE : BLOCK_INDEX_ENTRY_SIZE_V1;
  const raw = buf.length >= entrySize ? buf : Buffer.concat([buf, Buffer.alloc(entrySize - buf.length)]);
  const record: BlockRecord = {
    partitionIndex: raw.readUInt32LE(0),
    blockIndex: raw.readUInt32LE(4),
    fileOffset: Number(raw.readBigUInt64LE(8)),
    rawSize: raw.readUInt32LE(16),
    compSize: raw.readUInt32LE(20),
    rawCrc32: raw.readUInt32LE(24)
  };
  if (version >= 2 && buf.length >= BLOCK_INDEX_ENTRY_SIZE) {
    record.volumeIndex = raw.readUInt32LE(28) || undefined;
  }
  return record;
}

export function encodeBlockFrame(
  raw: Uint8Array,
  compressed: Uint8Array,
  cipher?: ImageCipher | null,
  precomputed?: { rawSize: number; rawCrc: number }
): Buffer {
  const encrypted = cipher && cipher.cipherId !== CIPHER_NONE;
  const extra = encrypted ? GCM_IV_LENGTH + GCM_TAG_LENGTH : 0;
  const rawSize = precomputed?.rawSize ?? raw.length;
  const rawCrc = precomputed?.rawCrc ?? crc32(raw);
  const frame = Buffer.alloc(16 + extra + compressed.length);
  frame.writeUInt32LE(rawSize, 0);
  frame.writeUInt32LE(compressed.length, 4);
  frame.writeUInt32LE(rawCrc, 8);
  frame.writeUInt32LE(crc32(compressed), 12);

  if (!encrypted) {
    Buffer.from(compressed).copy(frame, 16);
    return frame;
  }

  const iv = crypto.randomBytes(GCM_IV_LENGTH);
  const gcm = crypto.createCipheriv('aes-256-gcm', cipher!.key, iv);
  const ciphertext = Buffer.concat([gcm.update(compressed), gcm.final()]);
  const tag = gcm.getAuthTag();
  if (tag.length !== GCM_TAG_LENGTH) {
    throw new Error('Unexpected GCM tag length');
  }
  iv.copy(frame, 16);
  tag.copy(frame, 16 + GCM_IV_LENGTH);
  ciphertext.copy(frame, 16 + GCM_IV_LENGTH + GCM_TAG_LENGTH);
  return frame;
}

/**
 * Read and decrypt a single frame's payload at `dataPos` (the start of the
 * variable-length area after the 16-byte frame header). Returns the compressed
 * plaintext buffer, throwing on auth failure (corrupted/tampered data).
 */
export function readFrameCompressed(
  fd: number,
  compSize: number,
  dataPos: number,
  cipherId: number,
  key?: Buffer
): Buffer {
  if (cipherId === CIPHER_NONE) {
    const comp = Buffer.alloc(compSize);
    const dataRead = fs.readSync(fd, comp, 0, compSize, dataPos);
    if (dataRead !== compSize) {
      throw new Error(`Truncated frame data at offset ${dataPos}`);
    }
    return comp;
  }

  if (!key || key.length !== KEY_LENGTH) {
    throw new Error('Image is encrypted; a passphrase is required');
  }
  if (cipherId !== CIPHER_AES256_GCM) {
    throw new Error(`Unsupported cipher id: ${cipherId}`);
  }

  const iv = Buffer.alloc(GCM_IV_LENGTH);
  const ivRead = fs.readSync(fd, iv, 0, GCM_IV_LENGTH, dataPos);
  if (ivRead !== GCM_IV_LENGTH) {
    throw new Error(`Truncated frame IV at offset ${dataPos}`);
  }
  const tag = Buffer.alloc(GCM_TAG_LENGTH);
  const tagRead = fs.readSync(fd, tag, 0, GCM_TAG_LENGTH, dataPos + GCM_IV_LENGTH);
  if (tagRead !== GCM_TAG_LENGTH) {
    throw new Error(`Truncated frame auth tag at offset ${dataPos}`);
  }
  const ctextStart = dataPos + GCM_IV_LENGTH + GCM_TAG_LENGTH;
  const ciphertext = Buffer.alloc(compSize);
  const cRead = fs.readSync(fd, ciphertext, 0, compSize, ctextStart);
  if (cRead !== compSize) {
    throw new Error(`Truncated frame ciphertext at offset ${ctextStart}`);
  }

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  try {
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch {
    throw new Error(`Frame authentication failed at offset ${dataPos}`);
  }
}

/**
 * Candidate locations for the base image an incremental points at, most
 * likely first: the same file name beside the referencing image, then the
 * stored path itself.
 *
 * Headers store the base as an absolute path captured at backup time, which
 * stops being valid as soon as the backup folder is moved, copied to a NAS,
 * or its drive letter changes (routine for USB backup drives and for WinPE
 * recovery media, where letters are reassigned). Chains are written into one
 * folder, so the co-located name is the base of *this* chain — while the
 * stored path may still exist yet already hold a different generation of the
 * same file (a copy with the original still attached, a rotated full). The
 * stored path stays as the fallback for layouts where the base legitimately
 * lives elsewhere. Duplicates (unmoved chains) are collapsed.
 */
export function baseImageCandidates(referencingImagePath: string, storedBasePath: string): string[] {
  const name = baseImageFileName(storedBasePath);
  const sibling = name ? path.join(path.dirname(referencingImagePath), name) : '';
  const candidates: string[] = [];
  for (const c of [sibling, storedBasePath]) {
    if (!c || candidates.includes(c)) continue;
    // A bare file name only means something beside the referencing image.
    // Resolving it against the process's working directory would be a guess.
    if (c !== sibling && !path.isAbsolute(c) && !path.win32.isAbsolute(c)) continue;
    candidates.push(c);
  }
  return candidates;
}

/**
 * Locate the base image a delta points at: the first candidate that exists
 * on disk (see `baseImageCandidates` — co-located file first, stored path
 * second). `.001` continuation volumes count as existing. Returns the stored
 * path unchanged when neither does, so callers raise their usual not-found
 * error against the path the header recorded.
 */
export function locateBaseImage(referencingImagePath: string, storedBasePath: string): string {
  const exists = (p: string): boolean => fs.existsSync(p) || fs.existsSync(`${p}.001`);
  for (const candidate of baseImageCandidates(referencingImagePath, storedBasePath)) {
    if (exists(candidate)) return candidate;
  }
  return storedBasePath;
}

/**
 * Resolve the restore chain for an image: walk `baseImagePath` links back to
 * the root full image, then return [root, ...intermediates, image]. Each hop
 * is located relative to the file that references it first, so a chain keeps
 * resolving after its folder is moved or copied.
 */
export function resolveImageChain(imagePath: string): string[] {
  const chain: string[] = [];
  const seen = new Set<string>();
  let current = imagePath;
  while (true) {
    if (seen.has(current)) {
      throw new Error(`Circular incremental chain detected at ${current}`);
    }
    seen.add(current);
    chain.unshift(current);
    const info = readImageInfo(current);
    if (!(info.header.flags & FLAG_INCREMENTAL) || !info.header.baseImagePath) {
      break;
    }
    const stored = info.header.baseImagePath;
    const located = locateBaseImage(current, stored);
    if (
      located === stored &&
      !fs.existsSync(located) &&
      !fs.existsSync(`${located}.001`) &&
      Buffer.byteLength(stored, 'utf8') >= BASE_IMAGE_PATH_MAX_BYTES
    ) {
      // The field is full to the last byte, so this value was almost certainly
      // cut off by the old 127-character limit rather than being a real path.
      throw new Error(
        `Cannot locate the base image for ${path.basename(current)}. The path recorded in its header fills the whole ` +
          `${BASE_IMAGE_PATH_MAX_BYTES}-byte field and was cut off by the limit of earlier versions: "${stored}". ` +
          'Images made by this version record only the base\'s file name, so this only affects older chains. ' +
          'Keep every image of the chain in one folder; a header cut off this way cannot be repaired automatically.'
      );
    }
    current = located;
  }
  return chain;
}

/**
 * Strip a multi-volume suffix (`.001`, `.002`, ...) to get the base image path.
 */
export function baseVolumePath(imagePath: string): string {
  return imagePath.replace(/\.\d{3}$/, '');
}

/**
 * Find the last volume file of a multi-volume image by scanning `.001`,
 * `.002`, ... until a file doesn't exist. Returns the base path when the
 * image is single-volume.
 */
export function lastVolumePath(imagePath: string): string {
  const base = baseVolumePath(imagePath);
  let last = base;
  for (let i = 1; i < 10_000; i++) {
    const candidate = `${base}.${String(i).padStart(3, '0')}`;
    if (!fs.existsSync(candidate)) break;
    last = candidate;
  }
  return last;
}

/**
 * Read an image's header, partition table and block index.
 *
 * For multi-volume images the header/partition table are read from the given
 * volume, but the block index lives in the LAST volume, so it is resolved
 * there. Browsing any volume of a multi-volume set therefore works.
 */
interface ImageInfoCacheEntry {
  info: ImageInfo;
  /** Hex of the header bytes + file size at parse time. */
  headerSig: string;
  size: number;
}
const imageInfoCache = new Map<string, ImageInfoCacheEntry>();

/** Clear the cached image-info parses (call when browsing ends). */
export function clearImageInfoCache(): void {
  imageInfoCache.clear();
}

/** Cheap change-detector: the first HEADER_SIZE bytes plus the file size. */
function headerSignature(imagePath: string): { sig: string; size: number } | null {
  try {
    const fd = fs.openSync(imagePath, 'r');
    try {
      const buf = Buffer.alloc(HEADER_SIZE);
      const n = fs.readSync(fd, buf, 0, HEADER_SIZE, 0);
      return { sig: buf.subarray(0, n).toString('hex'), size: fs.fstatSync(fd).size };
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return null;
  }
}

export function readImageInfo(imagePath: string): ImageInfo {
  // The header flags (VERIFIED/RESUMED) and the block-index offset are patched
  // after the frames are written, so a cache keyed only by path would report the
  // pre-patch state. Re-read the header (256 bytes) to detect the change; the
  // expensive part — parsing the block index — stays cached.
  const before = headerSignature(imagePath);
  const cached = imageInfoCache.get(imagePath);
  if (before && cached && cached.headerSig === before.sig && cached.size === before.size) {
    return cached.info;
  }
  const info = readImageInfoUncached(imagePath);
  const after = before ?? headerSignature(imagePath);
  imageInfoCache.set(imagePath, {
    info,
    headerSig: after?.sig ?? '',
    size: after?.size ?? -1
  });
  return info;
}

function readImageInfoUncached(imagePath: string): ImageInfo {
  // Clear error when the base volume is missing (e.g. a failed backup whose
  // base file was removed but continuation volumes remain).
  if (!fs.existsSync(imagePath)) {
    const base = baseVolumePath(imagePath);
    if (base !== imagePath && fs.existsSync(base)) {
      // The requested path is a volume, the base exists — fall through.
    } else if (fs.existsSync(`${base}.001`)) {
      throw new Error(
        `The base image volume is missing (${base}). This backup is incomplete and cannot be browsed.`
      );
    } else {
      throw new Error(`Image not found: ${imagePath}`);
    }
  }
  const fd = fs.openSync(imagePath, 'r');
  try {
    const headerBuf = Buffer.alloc(HEADER_SIZE);
    fs.readSync(fd, headerBuf, 0, HEADER_SIZE, 0);
    const header = parseHeader(headerBuf);

    if (header.version !== IMAGE_VERSION && header.version !== 1 && header.version !== 2) {
      throw new Error(`Unsupported image version: ${header.version}`);
    }
    if (
      header.compressionId !== COMPRESSION_NONE &&
      header.compressionId !== COMPRESSION_DEFLATE &&
      header.compressionId !== COMPRESSION_ZSTD
    ) {
      throw new Error(`Unsupported compression id: ${header.compressionId}`);
    }
    if (header.cipherId !== CIPHER_NONE && header.cipherId !== CIPHER_AES256_GCM) {
      throw new Error(`Unsupported cipher id: ${header.cipherId}`);
    }

    const partitions: PartitionEntryMeta[] = [];
    for (let i = 0; i < header.partitionCount; i++) {
      const entryBuf = Buffer.alloc(PARTITION_TABLE_ENTRY_SIZE);
      fs.readSync(fd, entryBuf, 0, PARTITION_TABLE_ENTRY_SIZE, HEADER_SIZE + i * PARTITION_TABLE_ENTRY_SIZE);
      partitions.push(parsePartitionEntry(entryBuf));
    }

    const dataOffset = HEADER_SIZE + header.partitionCount * PARTITION_TABLE_ENTRY_SIZE;

    // For multi-volume images, the real partition table and block index live in
    // the LAST volume. Read metadata from there so browsing any volume works.
    const isMultiVolume = (header.flags & FLAG_MULTI_VOLUME) !== 0;
    const metaPath = isMultiVolume ? lastVolumePath(imagePath) : imagePath;
    let metaFd = fd;
    let closeMetaFd = false;
    if (metaPath !== imagePath) {
      metaFd = fs.openSync(metaPath, 'r');
      closeMetaFd = true;
    }

    try {
      // Earlier volumes carry a header whose blockIndexOffset is still 0 (only
      // the LAST volume's header is patched once the index is written). Re-read
      // the header from the metadata source so the block index is found.
      let metaHeader = header;
      if (closeMetaFd) {
        const metaHeaderBuf = Buffer.alloc(HEADER_SIZE);
        fs.readSync(metaFd, metaHeaderBuf, 0, HEADER_SIZE, 0);
        metaHeader = parseHeader(metaHeaderBuf);
      }

      // Re-read the partition table from the metadata source if it's a
      // different file (earlier volumes may have placeholder tables).
      if (closeMetaFd) {
        for (let i = 0; i < header.partitionCount; i++) {
          const entryBuf = Buffer.alloc(PARTITION_TABLE_ENTRY_SIZE);
          fs.readSync(metaFd, entryBuf, 0, PARTITION_TABLE_ENTRY_SIZE, HEADER_SIZE + i * PARTITION_TABLE_ENTRY_SIZE);
          partitions[i] = parsePartitionEntry(entryBuf);
        }
      }

      let blocks: BlockRecord[] = [];
      if (metaHeader.blockIndexOffset > 0) {
        const countBuf = Buffer.alloc(8);
        fs.readSync(metaFd, countBuf, 0, 8, metaHeader.blockIndexOffset);
        const count = Number(countBuf.readBigUInt64LE(0));
        const entrySize = metaHeader.version >= 2 ? BLOCK_INDEX_ENTRY_SIZE : BLOCK_INDEX_ENTRY_SIZE_V1;
        // The count is untrusted file data: a damaged image can claim billions
        // of entries, which used to surface as a bare RangeError ("Invalid
        // array length") from `new Array(count)` or a multi-billion iteration
        // loop reading past the end. Every entry must fit in the file.
        const metaSize = fs.fstatSync(metaFd).size;
        const indexBytes = metaHeader.blockIndexOffset + 8 + count * entrySize;
        if (!Number.isSafeInteger(count) || indexBytes > metaSize) {
          throw new Error(
            `Image block index is corrupt: it claims ${count} block(s) at offset ${metaHeader.blockIndexOffset}, ` +
              `but ${metaPath} is only ${metaSize} bytes. The image is damaged or incomplete.`
          );
        }
        blocks = new Array<BlockRecord>(count);
        for (let i = 0; i < count; i++) {
          const entryBuf = Buffer.alloc(entrySize);
          fs.readSync(
            metaFd,
            entryBuf,
            0,
            entrySize,
            metaHeader.blockIndexOffset + 8 + i * entrySize
          );
          blocks[i] = parseBlockIndexEntry(entryBuf, metaHeader.version);
        }
      }

      return { header: metaHeader, partitions, blocks, dataOffset };
    } finally {
      if (closeMetaFd) {
        try { fs.closeSync(metaFd); } catch { /* already closed */ }
      }
    }
  } finally {
    fs.closeSync(fd);
  }
}

export interface ResumeScanResult {
  header: ImageHeader;
  /** Valid block frames found, in file order (pre-resume records). */
  blocks: BlockRecord[];
  /** File offset of the first invalid/truncated frame (the resume cursor). */
  cursor: number;
  /** Number of fully-written partitions (frames cover every block). */
  completedPartitions: number;
  /** Frames belonging to the last (partially written) partition, if any. */
  resumePartitionFrames: number;
  /** File offset where each partition's frames start. */
  partitionStartOffsets: number[];
  /** True if the image has a complete block index (i.e. not a partial image). */
  complete: boolean;
}

/**
 * Scan a (possibly partial) image file to recover the exact resume position
 * and the block records already written. Frames are self-describing (raw size,
 * compressed size and both CRCs in the 16-byte header), so a valid prefix can
 * be walked without the block index that is only written at the very end.
 *
 * Frame headers are decoded structurally (no key required even for encrypted
 * images, whose payload is opaque) and, for plaintext images, the stored
 * compressed CRC is cross-checked so a truncated tail frame is rejected.
 */
export function scanPartialImage(
  imagePath: string,
  partitions: Array<{ size: number; partitionIndex?: number }>,
  blockSize: number
): ResumeScanResult {
  const fd = fs.openSync(imagePath, 'r');
  try {
    const fileSize = fs.fstatSync(fd).size;
    if (fileSize < HEADER_SIZE) {
      throw new Error(`Image file too small to be a partial backup: ${imagePath}`);
    }
    const headerBuf = Buffer.alloc(HEADER_SIZE);
    fs.readSync(fd, headerBuf, 0, HEADER_SIZE, 0);
    const header = parseHeader(headerBuf);
    if (header.version < 1 || header.version > IMAGE_VERSION) {
      throw new Error(`Unsupported image version: ${header.version}`);
    }

    const encrypted = header.cipherId === CIPHER_AES256_GCM;
    const frameExtra = encrypted ? GCM_IV_LENGTH + GCM_TAG_LENGTH : 0;
    const dataOffset = HEADER_SIZE + header.partitionCount * PARTITION_TABLE_ENTRY_SIZE;

    if (dataOffset > fileSize) {
      throw new Error(`Image header/table extends past the end of the file: ${imagePath}`);
    }

    const complete = header.blockIndexOffset > 0 && (header.flags & FLAG_HAS_BLOCK_INDEX) !== 0;
    if (complete) {
      return { header, blocks: [], cursor: dataOffset, completedPartitions: 0, resumePartitionFrames: 0, partitionStartOffsets: [], complete: true };
    }

    // Expected frame count per partition, in job order.
    const perPartitionBlocks = partitions.map((p) => Math.ceil(p.size / blockSize));
    const blocks: BlockRecord[] = [];
    const partitionStartOffsets: number[] = [];
    let cursor = dataOffset;
    let partIndex = 0;
    let framesInPart = 0;
    let sawValidFrame = false;

    while (partIndex < partitions.length) {
      if (cursor + 16 > fileSize) break;
      const head = Buffer.alloc(16);
      const headRead = fs.readSync(fd, head, 0, 16, cursor);
      if (headRead < 16) break;

      const rawSize = head.readUInt32LE(0);
      const compSize = head.readUInt32LE(4);
      const rawCrc = head.readUInt32LE(8);
      const compCrc = head.readUInt32LE(12);

      // Structural sanity: a raw block can never exceed blockSize, and an
      // implausible compressed size means garbage or a torn tail.
      if (rawSize === 0 || rawSize > blockSize * 4 || compSize === 0 || compSize > 1024 * 1024 * 1024) break;

      const frameEnd = cursor + 16 + frameExtra + compSize;
      if (frameEnd > fileSize) break;

      if (!encrypted) {
        const comp = Buffer.alloc(compSize);
        const compRead = fs.readSync(fd, comp, 0, compSize, cursor + 16);
        if (compRead !== compSize || crc32(comp) !== compCrc) break;
      }

      if (!sawValidFrame) {
        partitionStartOffsets[0] = cursor;
        sawValidFrame = true;
      }

      blocks.push({
        partitionIndex: partitions[partIndex]?.partitionIndex ?? partIndex,
        blockIndex: framesInPart,
        fileOffset: cursor,
        rawSize,
        compSize,
        rawCrc32: rawCrc
      });
      cursor = frameEnd;
      framesInPart++;

      if (framesInPart >= (perPartitionBlocks[partIndex] ?? Infinity)) {
        partIndex++;
        framesInPart = 0;
        if (partIndex < partitions.length) {
          partitionStartOffsets[partIndex] = cursor;
        }
      }
    }

    return {
      header,
      blocks,
      cursor,
      completedPartitions: Math.min(partIndex, partitions.length),
      resumePartitionFrames: partIndex < partitions.length ? framesInPart : 0,
      partitionStartOffsets,
      complete: false
    };
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Compress a raw block using the given compression id. `level` is only used
 * for deflate/zstd (ignored when compressionId is NONE).
 */
export function compressBlock(raw: Uint8Array, compressionId: number, level = 0): Buffer {
  if (compressionId === COMPRESSION_NONE) {
    return Buffer.from(raw);
  }
  if (compressionId === COMPRESSION_DEFLATE) {
    return zlib.deflateRawSync(raw, { level });
  }
  if (compressionId === COMPRESSION_ZSTD) {
    const useLevel = level > 0 ? level : 3;
    const native = getNativeZstdFunctions();
    if (native?.zstdCompress) {
      try {
        return Buffer.from(native.zstdCompress(raw, useLevel));
      } catch {
        /* fall back to the JS encoder below */
      }
    }
    try {
      return Buffer.from(zstdify.compress(raw, { level: useLevel }));
    } catch {
      // zstdify's encoder has a bug that throws `corruption_detected` on some
      // content at certain levels (observed at levels 2-3, e.g. boot-sector
      // data). The level is not part of the frame's decode contract, so a block
      // compressed at any other level still decodes with fzstd. Retry at a
      // known-safe level before giving up.
      for (const fallbackLevel of [1, 4, 6]) {
        if (fallbackLevel === useLevel) continue;
        try {
          return Buffer.from(zstdify.compress(raw, { level: fallbackLevel }));
        } catch {
          /* try next */
        }
      }
      throw new Error(`zstdify could not compress a block at level ${useLevel}`);
    }
  }
  throw new Error(`Unsupported compression id: ${compressionId}`);
}

/**
 * Decompress a stored block.
 */
export function decompressBlock(compressed: Uint8Array, compressionId: number): Buffer {
  if (compressionId === COMPRESSION_NONE) {
    return Buffer.from(compressed);
  }
  if (compressionId === COMPRESSION_DEFLATE) {
    return zlib.inflateRawSync(compressed);
  }
  if (compressionId === COMPRESSION_ZSTD) {
    const native = getNativeZstdFunctions();
    if (native?.zstdDecompress) {
      try {
        return Buffer.from(native.zstdDecompress(compressed));
      } catch {
        /* fall back to fzstd */
      }
    }
    return Buffer.from(fzstd.decompress(compressed));
  }
  throw new Error(`Unsupported compression id: ${compressionId}`);
}

export interface VerifyResult {
  ok: boolean;
  blocksVerified: number;
  error?: string;
}

/**
 * Verify an image by streaming through all block frames from the data offset
 * and re-checking frame CRCs (decrypting encrypted frames first), then matching
 * the frame count/positions against the stored block index.
 *
 * `key` is optional and required only for encrypted images.
 */
export async function verifyImage(
  imagePath: string,
  key?: Buffer,
  onProgress?: (done: number, total: number) => void
): Promise<VerifyResult> {
  let info: ImageInfo;
  try {
    info = readImageInfo(imagePath);
  } catch (error) {
    // A truncated/damaged image is a verification result, not an exception:
    // the caller asked "is this image intact?" and the answer is no, with why.
    return {
      ok: false,
      blocksVerified: 0,
      error: error instanceof Error ? error.message : String(error)
    };
  }
  const hasIndex = info.header.blockIndexOffset > 0;
  const cipherId = info.header.cipherId;

  if (cipherId !== CIPHER_NONE && (!key || key.length !== KEY_LENGTH)) {
    return { ok: false, blocksVerified: 0, error: 'Image is encrypted; a passphrase is required' };
  }

  if (hasIndex && info.blocks.length === 0) {
    return {
      ok: false,
      blocksVerified: 0,
      error: `Image flags indicate a block index but the index is empty at offset ${info.header.blockIndexOffset}`
    };
  }

  // Multi-volume images store frames across the base file and `.001`, `.002`,
  // ... The block index (and its offset) live in the LAST volume, so stream
  // every volume and compare the total frame count against the index.
  const base = baseVolumePath(imagePath);
  const volumes = [base];
  for (let i = 1; i < 10_000; i++) {
    const candidate = `${base}.${String(i).padStart(3, '0')}`;
    if (!fs.existsSync(candidate)) break;
    volumes.push(candidate);
  }

  const total = info.blocks.length;
  let verified = 0;
  for (let vi = 0; vi < volumes.length; vi++) {
    const isLast = vi === volumes.length - 1;
    const fd = fs.openSync(volumes[vi], 'r');
    try {
      const fileSize = fs.fstatSync(fd).size;
      const limit = isLast && hasIndex ? info.header.blockIndexOffset : fileSize;
      const result = verifyVolumeFrames(
        fd,
        info.dataOffset,
        limit,
        cipherId,
        key,
        info.header.compressionId,
        onProgress ? (count) => onProgress(verified + count, total) : undefined
      );
      verified += result.verified;
      if (result.error) {
        return { ok: false, blocksVerified: verified, error: result.error };
      }
    } finally {
      fs.closeSync(fd);
    }
  }

  if (hasIndex && verified !== info.blocks.length) {
    return {
      ok: false,
      blocksVerified: verified,
      error: `Verified ${verified} blocks but the index expects ${info.blocks.length}`
    };
  }

  return { ok: verified > 0, blocksVerified: verified };
}

interface VolumeVerifyResult {
  verified: number;
  error?: string;
}

/** Stream and CRC-check the block frames in one volume, from `start` to `limit`. */
function verifyVolumeFrames(
  fd: number,
  start: number,
  limit: number,
  cipherId: number,
  key: Buffer | undefined,
  compressionId: number,
  onFrame?: (verifiedInVolume: number) => void
): VolumeVerifyResult {
  let verified = 0;
  let pos = start;
  while (pos + 16 <= limit) {
    const head = Buffer.alloc(16);
    const read = fs.readSync(fd, head, 0, 16, pos);
    if (read < 16) break;

    const rawSize = head.readUInt32LE(0);
    const compSize = head.readUInt32LE(4);
    const rawCrc = head.readUInt32LE(8);
    const compCrc = head.readUInt32LE(12);

    if (compSize > 1024 * 1024 * 1024) {
      return { verified, error: `Implausible frame size at offset ${pos}` };
    }

    let comp: Buffer;
    try {
      comp = readFrameCompressed(fd, compSize, pos + 16, cipherId, key);
    } catch (error) {
      return {
        verified,
        error: `${error instanceof Error ? error.message : String(error)} at offset ${pos}`
      };
    }

    if (crc32(comp) !== compCrc) {
      return { verified, error: `Compressed data CRC mismatch at offset ${pos}` };
    }

    let raw: Buffer;
    try {
      raw = decompressBlock(comp, compressionId);
    } catch (error) {
      return {
        verified,
        error: `Failed to decompress block at offset ${pos}: ${error instanceof Error ? error.message : String(error)}`
      };
    }
    if (raw.length !== rawSize) {
      return { verified, error: `Decompressed size mismatch at offset ${pos}` };
    }
    if (crc32(raw) !== rawCrc) {
      return { verified, error: `Raw data CRC mismatch at offset ${pos}` };
    }

    verified++;
    pos += 16 + (cipherId !== CIPHER_NONE ? GCM_IV_LENGTH + GCM_TAG_LENGTH : 0) + compSize;
    onFrame?.(verified);
  }
  return { verified };
}

export function defaultImagePath(destinationDirectory: string, diskIndex: number, timestamp = Date.now()): string {
  const date = new Date(timestamp).toISOString().replace(/[:.]/g, '-').slice(0, 19);
  return path.join(destinationDirectory, `opbs-disk${diskIndex}-${date}.opbs`);
}

export function getCompressionId(level: number, type?: CompressionType): number {
  if (level <= 0) {
    return COMPRESSION_NONE;
  }
  if (type === 'zstd') {
    return COMPRESSION_ZSTD;
  }
  return COMPRESSION_DEFLATE;
}

/** Map a compression id back to its symbolic type (default deflate fallback). */
export function compressionTypeOf(compressionId: number): CompressionType {
  if (compressionId === COMPRESSION_ZSTD) {
    return 'zstd';
  }
  if (compressionId === COMPRESSION_NONE) {
    return 'none';
  }
  return 'deflate';
}

/**
 * Read, decrypt, decompress and CRC-check a single stored block frame at the
 * given file offset. Returns the raw data buffer.
 *
 * `cipherId`/`key` describe the image cipher (key optional for plain images).
 */
export function readBlockDataFromImage(
  imagePath: string,
  fileOffset: number,
  compressionId: number,
  cipherId: number = CIPHER_NONE,
  key?: Buffer
): Buffer {
  const frame = readFrameFromImage(imagePath, fileOffset, cipherId, key);
  const raw = decompressBlock(frame.comp, compressionId);
  if (raw.length !== frame.rawSize) {
    throw new Error(`Decompressed size mismatch at offset ${fileOffset}`);
  }
  if (crc32(raw) !== frame.rawCrc) {
    throw new Error(`Raw data CRC mismatch at offset ${fileOffset}`);
  }
  return raw;
}

export interface ReadFrameResult {
  rawSize: number;
  compSize: number;
  rawCrc: number;
  compCrc: number;
  comp: Buffer;
}

/**
 * Resolve the file path for a specific volume of a multi-volume image.
 * Volume 0 is the base image path; volumes 1+ are `.001`, `.002`, etc.
 */
export function resolveVolumePath(baseImagePath: string, volumeIndex: number): string {
  if (volumeIndex === 0) return baseImagePath;
  return `${baseImagePath}.${String(volumeIndex).padStart(3, '0')}`;
}

/**
 * Read a block frame header + compressed (and possibly decrypted) payload from
 * an image, validating the compressed-frame CRC. Decompression is left to the
 * caller so it can be parallelised.
 */
export function readFrameFromImage(
  imagePath: string,
  fileOffset: number,
  cipherId: number = CIPHER_NONE,
  key?: Buffer
): ReadFrameResult {
  if (cipherId !== CIPHER_NONE && (!key || key.length !== KEY_LENGTH)) {
    throw new Error('Image is encrypted; a passphrase is required');
  }

  const fd = fs.openSync(imagePath, 'r');
  try {
    const head = Buffer.alloc(16);
    const read = fs.readSync(fd, head, 0, 16, fileOffset);
    if (read < 16) {
      throw new Error(`Truncated frame at offset ${fileOffset}`);
    }

    const rawSize = head.readUInt32LE(0);
    const compSize = head.readUInt32LE(4);
    const rawCrc = head.readUInt32LE(8);
    const compCrc = head.readUInt32LE(12);

    const comp = readFrameCompressed(fd, compSize, fileOffset + 16, cipherId, key);
    if (crc32(comp) !== compCrc) {
      throw new Error(`Compressed data CRC mismatch at offset ${fileOffset}`);
    }

    return { rawSize, compSize, rawCrc, compCrc, comp };
  } finally {
    fs.closeSync(fd);
  }
}