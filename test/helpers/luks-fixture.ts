import * as crypto from 'crypto';

/**
 * Synthetic LUKS1 / LUKS2 containers for reader tests. The builders write the
 * on-disk headers and encrypt keyslot/data sectors according to the published
 * LUKS on-disk formats, so the reader is exercised through the same key
 * schedule (PBKDF2/Argon2 KDF -> keyslot cipher -> AF merge -> digest ->
 * data-area cipher) as a real cryptsetup volume.
 */

export const LUKS1_HEADER_SIZE = 592;
export const LUKS1_STRIPES = 4000;
export const LUKS1_KEY_MATERIAL_OFFSET_SECTORS = 8;
export const LUKS1_PAYLOAD_OFFSET_SECTORS = 512;

export const LUKS2_STRIPES = 4000;
export const LUKS2_HEADER_SIZE = 16384;
export const LUKS2_DEFAULT_KEYSLOTS_SIZE = 262144;
export const LUKS2_UUID = '1f2e3d4c-5b6a-7988-97a6-b5c4d3e2f101';

type Argon2Sync = (
  algorithm: 'argon2i' | 'argon2id',
  parameters: {
    message: Buffer;
    nonce: Buffer;
    parallelism: number;
    tagLength: number;
    memory: number;
    passes: number;
  }
) => Buffer;

export function hasArgon2Sync(): boolean {
  return typeof (crypto as unknown as { argon2Sync?: Argon2Sync }).argon2Sync === 'function';
}

function pattern(length: number, seed: number): Buffer {
  const out = Buffer.alloc(length);
  for (let i = 0; i < length; i++) out[i] = (seed + i * 29 + ((i * i) % 17)) & 0xff;
  return out;
}

export function fixturePattern(length: number, seed: number): Buffer {
  return pattern(length, seed);
}

function diffuse(src: Buffer, hash: string): Buffer {
  const digestSize = crypto.createHash(hash).digest().length;
  const out = Buffer.alloc(src.length);
  let iv = 0;
  for (let pos = 0; pos < src.length; pos += digestSize, iv++) {
    const prefix = Buffer.alloc(4);
    prefix.writeUInt32BE(iv, 0);
    const digest = crypto
      .createHash(hash)
      .update(prefix)
      .update(src.subarray(pos, Math.min(src.length, pos + digestSize)))
      .digest();
    digest.copy(out, pos, 0, Math.min(digest.length, src.length - pos));
  }
  return out;
}

/** Anti-forensic split (the inverse of the reader's afMerge). */
export function afSplit(src: Buffer, stripes: number, hash: string, seed = 0x5a): Buffer {
  const blockSize = src.length;
  const out = Buffer.alloc(blockSize * stripes);
  for (let i = 0; i < blockSize * (stripes - 1); i++) {
    out[i] = (seed + i * 37 + ((i * i) % 13)) & 0xff;
  }
  let acc: Buffer = Buffer.alloc(blockSize);
  for (let i = 0; i < stripes - 1; i++) {
    const piece = out.subarray(i * blockSize, (i + 1) * blockSize);
    for (let j = 0; j < blockSize; j++) acc[j] ^= piece[j];
    acc = diffuse(acc, hash);
  }
  const last = out.subarray((stripes - 1) * blockSize, stripes * blockSize);
  for (let j = 0; j < blockSize; j++) last[j] = src[j] ^ acc[j];
  return out;
}

/** Encrypt/decrypt whole data units with a dm-crypt-compatible cipher spec. */
export function cryptUnits(
  encryption: string,
  key: Buffer,
  data: Buffer,
  unitSize: number,
  options: { ivTweak?: number; ivLargeSectors?: boolean; decrypt?: boolean } = {}
): Buffer {
  if (data.length % unitSize !== 0) throw new Error('cryptUnits: data is not unit aligned');
  const parts = encryption.toLowerCase().split('-');
  const cipherName = parts[0];
  const mode = parts[1];
  const ivSpec = parts.slice(2).join('-');
  // Node names XTS ciphers after one half of the key (aes-256-xts takes 64 bytes).
  const bits = mode === 'xts' ? key.length * 4 : key.length * 8;
  const ivTweak = options.ivTweak ?? 0;
  const ivLarge = options.ivLargeSectors ?? false;
  let essivKey: Buffer | null = null;
  let essivCipher: string | null = null;
  if (ivSpec.startsWith('essiv:')) {
    essivKey = crypto.createHash(ivSpec.slice('essiv:'.length)).update(key).digest();
    essivCipher = `${cipherName}-${essivKey.length * 8}-ecb`;
  }
  const algorithm = `${cipherName}-${bits}-${mode}`;
  const out = Buffer.alloc(data.length);
  const units = data.length / unitSize;
  const sectorsPerUnit = unitSize / 512;
  for (let i = 0; i < units; i++) {
    const tweak = ivTweak + (ivLarge ? i : i * sectorsPerUnit);
    const input = Buffer.alloc(16);
    input.writeBigUInt64LE(BigInt(tweak), 0);
    let iv: Buffer;
    if (ivSpec === 'plain64') {
      iv = input;
    } else if (essivKey && essivCipher) {
      const ecb = crypto.createCipheriv(essivCipher, essivKey, null);
      ecb.setAutoPadding(false);
      iv = Buffer.concat([ecb.update(input), ecb.final()]);
    } else {
      throw new Error(`cryptUnits: unsupported IV spec "${ivSpec}"`);
    }
    const cipher = options.decrypt
      ? crypto.createDecipheriv(algorithm, key, iv)
      : crypto.createCipheriv(algorithm, key, iv);
    cipher.setAutoPadding(false);
    const start = i * unitSize;
    const result = Buffer.concat([cipher.update(data.subarray(start, start + unitSize)), cipher.final()]);
    result.copy(out, start);
  }
  return out;
}

export interface Luks1Fixture {
  data: Buffer;
  passphrase: string;
  masterKey: Buffer;
  keyslotKey: Buffer;
  payloadOffset: number;
  uuid: string;
  cipherMode: string;
  keyBytes: number;
  hash: string;
  iterations: number;
  keyslotSalt: Buffer;
  mkDigestSalt: Buffer;
  keyslotMaterialOffset: number;
  volumeSize: number;
}

export interface Luks1Options {
  passphrase?: string;
  /** Full dm-crypt spec, e.g. "aes-xts-plain64" or "aes-cbc-essiv:sha256". */
  encryption?: string;
  keyBytes?: number;
  hash?: string;
  iterations?: number;
  mkIterations?: number;
  payloadOffsetSectors?: number;
  uuid?: string;
}

export function buildLuks1Volume(plaintext: Buffer, options: Luks1Options = {}): Luks1Fixture {
  const passphrase = options.passphrase ?? 'correct horse battery staple';
  const encryption = options.encryption ?? 'aes-xts-plain64';
  const hash = options.hash ?? 'sha256';
  const keyBytes = options.keyBytes ?? (encryption.includes('-xts-') ? 64 : 32);
  const iterations = options.iterations ?? 2;
  const mkIterations = options.mkIterations ?? 2;
  const payloadOffsetSectors = options.payloadOffsetSectors ?? LUKS1_PAYLOAD_OFFSET_SECTORS;
  const uuid = options.uuid ?? '0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0';
  const cipherName = encryption.slice(0, encryption.indexOf('-'));
  const cipherMode = encryption.slice(encryption.indexOf('-') + 1);

  const paddedLength = Math.ceil(plaintext.length / 512) * 512;
  const plain = Buffer.alloc(paddedLength);
  plaintext.copy(plain);
  const volumeSize = payloadOffsetSectors * 512 + paddedLength;
  const data = Buffer.alloc(volumeSize);

  const keyslotSalt = pattern(32, 0x21);
  const mkDigestSalt = pattern(32, 0x42);
  const masterKey = pattern(keyBytes, 0x63);
  const mkDigest = crypto.pbkdf2Sync(masterKey, mkDigestSalt, mkIterations, 20, hash);
  const keyslotKey = crypto.pbkdf2Sync(Buffer.from(passphrase, 'utf8'), keyslotSalt, iterations, keyBytes, hash);

  // Header (all integer fields big-endian).
  Buffer.from([0x4c, 0x55, 0x4b, 0x53, 0xba, 0xbe]).copy(data, 0);
  data.writeUInt16BE(1, 6);
  data.write(cipherName, 8, 32, 'ascii');
  data.write(cipherMode, 40, 32, 'ascii');
  data.write(hash, 72, 32, 'ascii');
  data.writeUInt32BE(payloadOffsetSectors, 104);
  data.writeUInt32BE(keyBytes, 108);
  mkDigest.copy(data, 112);
  mkDigestSalt.copy(data, 132);
  data.writeUInt32BE(mkIterations, 164);
  data.write(uuid, 168, 40, 'ascii');
  // Keyslot 0 active, keyslots 1..7 stay inactive (state = 0).
  const slot0 = 208;
  data.writeUInt32BE(0x00ac71f3, slot0);
  data.writeUInt32BE(iterations, slot0 + 4);
  keyslotSalt.copy(data, slot0 + 8);
  data.writeUInt32BE(LUKS1_KEY_MATERIAL_OFFSET_SECTORS, slot0 + 40);
  data.writeUInt32BE(LUKS1_STRIPES, slot0 + 44);

  // Keyslot material: AF-split master key, encrypted with the keyslot key.
  const af = afSplit(masterKey, LUKS1_STRIPES, hash);
  const afPadded = Buffer.alloc(Math.ceil(af.length / 512) * 512);
  af.copy(afPadded);
  const encryptedMaterial = cryptUnits(encryption, keyslotKey, afPadded, 512);
  encryptedMaterial.copy(data, LUKS1_KEY_MATERIAL_OFFSET_SECTORS * 512);

  // Data area.
  const encryptedPayload = cryptUnits(encryption, masterKey, plain, 512);
  encryptedPayload.copy(data, payloadOffsetSectors * 512);

  return {
    data,
    passphrase,
    masterKey,
    keyslotKey,
    payloadOffset: payloadOffsetSectors * 512,
    uuid,
    cipherMode,
    keyBytes,
    hash,
    iterations,
    keyslotSalt,
    mkDigestSalt,
    keyslotMaterialOffset: LUKS1_KEY_MATERIAL_OFFSET_SECTORS * 512,
    volumeSize
  };
}

export interface Luks2SlotInput {
  passphrase: string;
  kdf?: 'pbkdf2' | 'argon2id' | 'argon2i';
  kdfHash?: string;
  iterations?: number;
  argon2Time?: number;
  argon2Memory?: number;
  argon2Cpus?: number;
  priority?: number;
}

export interface Luks2Options extends Luks2SlotInput {
  /** Extra keyslot for a passphrase that must be ignored (priority 0). */
  ignoredPassphrase?: string;
  /** Data-area cipher spec, default "aes-xts-plain64". */
  encryption?: string;
  /** Volume (master) key length in bytes, default 64. */
  keyBytes?: number;
  /** Keyslot area cipher spec, default "aes-xts-plain64". */
  areaEncryption?: string;
  /** Keyslot area key length in bytes, default 64. */
  areaKeySize?: number;
  sectorSize?: number;
  ivTweak?: number;
  ivLargeSectors?: boolean;
  headerSize?: number;
  keyslotsSize?: number;
  uuid?: string;
  label?: string;
}

export interface Luks2Fixture {
  data: Buffer;
  passphrase: string;
  masterKey: Buffer;
  uuid: string;
  headerSize: number;
  keyslotsStart: number;
  keyslotsEnd: number;
  dataOffset: number;
  keyslotAreaOffsets: number[];
  keyslotAreaSize: number;
  json: Record<string, unknown>;
  volumeSize: number;
}

function deriveArgon2(kdf: 'argon2i' | 'argon2id', params: {
  message: Buffer;
  salt: Buffer;
  time: number;
  memory: number;
  cpus: number;
  keyLength: number;
}): Buffer {
  const fn = (crypto as unknown as { argon2Sync?: Argon2Sync }).argon2Sync;
  if (typeof fn !== 'function') throw new Error('crypto.argon2Sync is not available in this Node.js runtime');
  return fn(kdf, {
    message: params.message,
    nonce: params.salt,
    parallelism: params.cpus,
    tagLength: params.keyLength,
    memory: params.memory,
    passes: params.time
  });
}

export function buildLuks2Volume(plaintext: Buffer, options: Luks2Options = {}): Luks2Fixture {
  const mainSlot: Luks2SlotInput = {
    passphrase: options.passphrase ?? 'correct horse battery staple',
    kdf: options.kdf ?? 'pbkdf2',
    kdfHash: options.kdfHash ?? 'sha256',
    iterations: options.iterations ?? 2,
    argon2Time: options.argon2Time ?? 1,
    argon2Memory: options.argon2Memory ?? 1024,
    argon2Cpus: options.argon2Cpus ?? 1,
    priority: options.priority
  };
  const slots: Luks2SlotInput[] = options.ignoredPassphrase
    ? [{ passphrase: options.ignoredPassphrase, priority: 0 }, mainSlot]
    : [mainSlot];

  const encryption = options.encryption ?? 'aes-xts-plain64';
  const keyBytes = options.keyBytes ?? 64;
  const areaEncryption = options.areaEncryption ?? 'aes-xts-plain64';
  const areaKeySize = options.areaKeySize ?? 64;
  const sectorSize = options.sectorSize ?? 512;
  const ivTweak = options.ivTweak ?? 0;
  const ivLargeSectors = options.ivLargeSectors ?? false;
  const headerSize = options.headerSize ?? LUKS2_HEADER_SIZE;
  const uuid = options.uuid ?? LUKS2_UUID;
  const label = options.label ?? 'OPBS LUKS2';
  const digestHash = 'sha256';
  const digestIterations = 2;

  const afLength = keyBytes * LUKS2_STRIPES;
  const areaLength = Math.ceil(afLength / 512) * 512;
  const areaSize = Math.ceil(areaLength / 4096) * 4096;
  const keyslotsStart = 2 * headerSize;
  const slotsTotal = areaSize * slots.length;
  const minimumKeyslotsSize = options.keyslotsSize ?? LUKS2_DEFAULT_KEYSLOTS_SIZE;
  const keyslotsSize = Math.ceil(Math.max(minimumKeyslotsSize, slotsTotal) / 4096) * 4096;
  const keyslotsEnd = keyslotsStart + keyslotsSize;
  const dataOffset = keyslotsEnd;

  const masterKey = pattern(keyBytes, 0x71);
  const digestSalt = pattern(32, 0x18);
  const digest = crypto.pbkdf2Sync(masterKey, digestSalt, digestIterations, 32, digestHash);

  const paddedLength = Math.ceil(plaintext.length / sectorSize) * sectorSize;
  const plain = Buffer.alloc(paddedLength);
  plaintext.copy(plain);
  const volumeSize = dataOffset + paddedLength;
  const data = Buffer.alloc(volumeSize);

  const keyslotsJson: Record<string, unknown> = {};
  const keyslotAreaOffsets: number[] = [];
  const slotIds: string[] = [];
  slots.forEach((slot, index) => {
    const id = String(index);
    slotIds.push(id);
    const slotSalt = pattern(32, 0x31 + index * 7);
    const slotOffset = keyslotsStart + index * areaSize;
    keyslotAreaOffsets.push(slotOffset);

    const kdfType = slot.kdf ?? 'pbkdf2';
    let kdfJson: Record<string, unknown>;
    let slotKey: Buffer;
    let kdfHash: string;
    if (kdfType === 'pbkdf2') {
      kdfHash = slot.kdfHash ?? 'sha256';
      const iterations = slot.iterations ?? 2;
      slotKey = crypto.pbkdf2Sync(Buffer.from(slot.passphrase, 'utf8'), slotSalt, iterations, areaKeySize, kdfHash);
      kdfJson = {
        type: 'pbkdf2',
        hash: kdfHash,
        iterations,
        salt: slotSalt.toString('base64')
      };
    } else {
      const time = slot.argon2Time ?? 1;
      const memory = slot.argon2Memory ?? 1024;
      const cpus = slot.argon2Cpus ?? 1;
      slotKey = deriveArgon2(kdfType, {
        message: Buffer.from(slot.passphrase, 'utf8'),
        salt: slotSalt,
        time,
        memory,
        cpus,
        keyLength: areaKeySize
      });
      kdfJson = {
        type: kdfType,
        time,
        memory,
        cpus,
        salt: slotSalt.toString('base64')
      };
    }

    const af = afSplit(masterKey, LUKS2_STRIPES, 'sha256', 0x40 + index * 11);
    const afPadded = Buffer.alloc(areaLength);
    af.copy(afPadded);
    const encryptedArea = cryptUnits(areaEncryption, slotKey, afPadded, 512);
    encryptedArea.copy(data, slotOffset);

    keyslotsJson[id] = {
      type: 'luks2',
      key_size: keyBytes,
      ...(slot.priority !== undefined ? { priority: slot.priority } : {}),
      af: { type: 'luks1', stripes: LUKS2_STRIPES, hash: 'sha256' },
      area: {
        type: 'raw',
        offset: String(slotOffset),
        size: String(areaSize),
        encryption: areaEncryption,
        key_size: areaKeySize
      },
      kdf: kdfJson
    };
  });

  const jsonObject: Record<string, unknown> = {
    keyslots: keyslotsJson,
    tokens: {},
    digests: {
      '0': {
        type: 'pbkdf2',
        keyslots: slotIds,
        segments: ['0'],
        hash: digestHash,
        iterations: digestIterations,
        salt: digestSalt.toString('base64'),
        digest: digest.toString('base64')
      }
    },
    segments: {
      '0': {
        type: 'crypt',
        offset: String(dataOffset),
        size: 'dynamic',
        iv_tweak: String(ivTweak),
        encryption,
        sector_size: sectorSize,
        ...(ivLargeSectors ? { flags: ['iv_large_sectors'] } : {})
      }
    },
    config: {
      json_size: String(headerSize - 4096),
      keyslots_size: String(keyslotsSize)
    }
  };

  const jsonBuf = Buffer.from(JSON.stringify(jsonObject), 'utf8');
  if (jsonBuf.length > headerSize - 4096) throw new Error('LUKS2 fixture JSON does not fit in the header');

  const salt = pattern(64, 0x99);
  const writeHeaderCopy = (base: number, magic: Buffer, hdrOffset: number): void => {
    magic.copy(data, base);
    data.writeUInt16BE(2, base + 6);
    data.writeBigUInt64BE(BigInt(headerSize), base + 8);
    data.writeBigUInt64BE(7n, base + 16);
    data.write(label, base + 24, 48, 'utf8');
    data.write('sha256', base + 72, 32, 'ascii');
    salt.copy(data, base + 104);
    data.write(uuid, base + 168, 40, 'ascii');
    data.writeBigUInt64BE(BigInt(hdrOffset), base + 256);
    jsonBuf.copy(data, base + 4096);
    const checksum = crypto.createHash('sha256').update(data.subarray(base, base + headerSize)).digest();
    checksum.copy(data, base + 448);
  };
  writeHeaderCopy(0, Buffer.from([0x4c, 0x55, 0x4b, 0x53, 0xba, 0xbe]), 0);
  writeHeaderCopy(headerSize, Buffer.from([0x53, 0x4b, 0x55, 0x4c, 0xba, 0xbe]), headerSize);

  // Data area.
  const encryptedPlain = cryptUnits(encryption, masterKey, plain, sectorSize, { ivTweak, ivLargeSectors });
  encryptedPlain.copy(data, dataOffset);

  return {
    data,
    passphrase: mainSlot.passphrase,
    masterKey,
    uuid,
    headerSize,
    keyslotsStart,
    keyslotsEnd,
    dataOffset,
    keyslotAreaOffsets,
    keyslotAreaSize: areaSize,
    json: jsonObject,
    volumeSize
  };
}
