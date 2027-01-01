import * as fs from 'fs';
import * as path from 'path';
import { Worker } from 'worker_threads';
import {
  readImageInfo,
  crc32,
  GCM_IV_LENGTH,
  GCM_TAG_LENGTH,
  CIPHER_NONE,
  resolveVolumePath
} from './image-format';
import { logger } from '../utils/logger';
import { loadNative } from '../utils/native-loader';

/**
 * Per-image XOR parity (PAR2-lite) for self-healing against bit-rot.
 *
 * A `.opar` sidecar stores, for every group of up to PARITY_GROUP_SIZE
 * consecutive blocks, a parity block computed as the XOR of the *stored frame
 * bytes* (16-byte frame header + compressed payload, or IV + auth tag +
 * ciphertext for encrypted images), zero-padded to the longest frame in the
 * group. Because parity is computed over the exact stored bytes, no
 * decompression or passphrase is needed to build or verify it — and for
 * encrypted images the parity is the XOR of ciphertexts only, leaking no
 * plaintext. Repairing a corrupted block XORs the surviving frames and the
 * parity block to recover the exact original frame bytes (same length), which
 * is written back in place, so the restored frame re-passes verification.
 *
 * A single corrupted block per group can be rebuilt (typical sector-level
 * bit-rot). If more than one block in a group is damaged, the XOR check fails
 * and repair is refused rather than guessing.
 */

export const PARITY_MAGIC = 'OPAR';
/** v2 appends the frame's volume index to each member entry (multi-volume). */
export const PARITY_VERSION = 2;
/** Sidecars written before multi-volume support carry no volume index. */
export const PARITY_VERSION_V1 = 1;
/** Number of data blocks covered by one parity block (SnapRAID-style group). */
export const PARITY_GROUP_SIZE = 31;

const MEMBER_ENTRY_SIZE_V1 = 16;
const MEMBER_ENTRY_SIZE = 20;
const GROUP_HEADER_SIZE = 8;

export interface ParityMember {
  /** Disc block index inside the image. */
  blockIndex: number;
  /** Byte offset of the frame inside the image file. */
  fileOffset: number;
  /** Total frame length (16 + payload, +IV+tag for encrypted). */
  frameLen: number;
  /** Volume holding the frame; absent means the base file (volume 0). */
  volumeIndex?: number;
}

export interface ParityGroup {
  members: ParityMember[];
  /** Byte offset of the XOR parity payload inside the `.opar`. */
  parityOffset: number;
  /** Number of bytes in the parity payload. */
  parityLen: number;
}

export interface ParityFile {
  version: number;
  groupSize: number;
  imageBlockSize: number;
  /** Base name of the image file this sidecar protects (for mismatch checks). */
  imageName: string;
  groups: ParityGroup[];
}

export interface ParityBuildReport {
  sidecarPath: string;
  groups: number;
  blocksProtected: number;
  parityBytes: number;
}

export function paritySidecarPath(imagePath: string): string {
  return `${imagePath}.opar`;
}

/** Frame payload length: 16-byte header + compressed payload (+IV+tag if encrypted). */
export function frameLength(compSize: number, cipherId: number): number {
  return 16 + (cipherId !== CIPHER_NONE ? GCM_IV_LENGTH + GCM_TAG_LENGTH : 0) + compSize;
}

/** Pure-JS fallback used when the native addon is unavailable (and by tests). */
export function xorIntoFallback(target: Buffer, src: Buffer, length: number): void {
  for (let i = 0; i < length; i++) {
    target[i] ^= src[i];
  }
}

export type XorFn = (target: Buffer, src: Buffer, length: number) => void;

interface NativeXorApi {
  xorInto?: (target: Uint8Array, src: Uint8Array, length?: number) => void;
}

let nativeXor: XorFn | null | undefined;

function getNativeXor(): XorFn | null {
  if (nativeXor === undefined) {
    try {
      const fn = loadNative<NativeXorApi>().xorInto;
      nativeXor =
        typeof fn === 'function'
          ? (target, src, length) => fn(target, src, length)
          : null;
    } catch {
      nativeXor = null;
    }
  }
  return nativeXor;
}

/**
 * XOR `length` bytes of `src` into `target`. Uses the native 64-bit word loop
 * when the addon is available; parity XOR runs on the event loop between frame
 * writes, where the JS byte loop costs minutes over a large image.
 */
export function xorInto(target: Buffer, src: Buffer, length: number): void {
  if (length <= 0) return;
  const native = getNativeXor();
  if (native) {
    try {
      native(target, src, length);
      return;
    } catch {
      /* fall back to the JS loop */
    }
  }
  xorIntoFallback(target, src, length);
}

/**
 * Incremental `.opar` writer: feed each stored frame as it is written and it
 * emits the same sidecar `buildParity` produces, without re-reading the image.
 * Used by the backup helper so parity costs no extra I/O pass.
 *
 * Frames must arrive in image order. A group is flushed every
 * PARITY_GROUP_SIZE frames, and a tail group with fewer than two members is
 * dropped (there is nothing to reconstruct from a single member), matching
 * `buildParity`.
 */
export class ParityWriter {
  private readonly fd: number;
  private readonly sidecarPath: string;
  private readonly headerLen: number;
  private readonly header: Buffer;
  private cursor: number;
  private groups = 0;
  private blocksProtected = 0;
  private parityBytes = 0;
  private members: ParityMember[] = [];
  private xor = Buffer.alloc(0);
  private maxLen = 0;
  private closed = false;
  /** Optional cap on the sidecar's size (a FAT32 file stops at 4 GB). */
  private readonly maxBytes?: number;
  private readonly xorFn: XorFn;

  constructor(
    imagePath: string,
    blockSize: number,
    options: { maxBytes?: number; xor?: XorFn } = {}
  ) {
    this.maxBytes = options.maxBytes;
    this.xorFn = options.xor ?? xorInto;
    this.sidecarPath = paritySidecarPath(imagePath);
    const nameBuf = Buffer.from(path.basename(imagePath), 'utf-8');
    this.headerLen = 24 + nameBuf.length;
    this.cursor = this.headerLen;
    this.fd = fs.openSync(this.sidecarPath, 'w');
    // The group count is only known at the end, so the header starts with 0
    // and is rewritten by finish().
    this.header = Buffer.alloc(this.headerLen);
    this.header.write(PARITY_MAGIC, 0, 'ascii');
    this.header.writeUInt16LE(PARITY_VERSION, 4);
    this.header.writeUInt16LE(0, 6);
    this.header.writeUInt32LE(PARITY_GROUP_SIZE, 8);
    this.header.writeUInt32LE(blockSize, 12);
    this.header.writeUInt32LE(0, 16);
    this.header.writeUInt32LE(nameBuf.length, 20);
    nameBuf.copy(this.header, 24);
    fs.writeSync(this.fd, this.header, 0, this.header.length, 0);
  }

  /**
   * Add one written frame: its index metadata and the exact stored bytes.
   * `frame` may be one Buffer or the header/payload parts that writev stores,
   * so the capture path does not have to copy a frame into one contiguous
   * buffer before writing it.
   */
  add(member: ParityMember, frame: Buffer | readonly Buffer[]): void {
    if (this.closed) return;
    const parts: readonly Buffer[] = Buffer.isBuffer(frame) ? [frame] : frame;
    let available = 0;
    for (const part of parts) available += part.length;
    const len = Math.min(member.frameLen, available);
    if (len > this.xor.length) {
      const grown = Buffer.alloc(len);
      this.xor.copy(grown);
      this.xor = grown;
    }
    let pos = 0;
    for (const part of parts) {
      if (pos >= len) break;
      const n = Math.min(part.length, len - pos);
      if (n <= 0) continue;
      this.xorFn(this.xor.subarray(pos, pos + n), part, n);
      pos += n;
    }
    this.members.push(member);
    if (len > this.maxLen) this.maxLen = len;
    if (this.members.length >= PARITY_GROUP_SIZE) this.flushGroup();
  }

  private flushGroup(): void {
    const members = this.members;
    const parityLen = this.maxLen;
    this.members = [];
    this.maxLen = 0;
    if (members.length < 2) {
      this.xor.fill(0);
      return;
    }
    // Refuse before writing anything: a partially written group would make the
    // sidecar unreadable, and the caller can still fall back cleanly.
    const groupBytes = GROUP_HEADER_SIZE + members.length * MEMBER_ENTRY_SIZE + parityLen;
    if (this.maxBytes !== undefined && this.cursor + groupBytes > this.maxBytes) {
      throw new Error(
        `parity sidecar would exceed the ${(this.maxBytes / (1024 * 1024 * 1024)).toFixed(0)} GB file size limit`
      );
    }
    // One buffer and one write per group: the old path issued a separate sync
    // write for the group header, each member record and the parity block.
    const metaLen = GROUP_HEADER_SIZE + members.length * MEMBER_ENTRY_SIZE;
    const group = Buffer.allocUnsafe(metaLen + parityLen);
    group.writeUInt16LE(members.length, 0);
    group.writeUInt16LE(0, 2);
    group.writeUInt32LE(parityLen, 4);
    let pos = GROUP_HEADER_SIZE;
    for (const member of members) {
      group.writeUInt32LE(member.blockIndex, pos);
      group.writeBigUInt64LE(BigInt(member.fileOffset), pos + 4);
      group.writeUInt32LE(member.frameLen, pos + 12);
      group.writeUInt32LE(member.volumeIndex ?? 0, pos + 16);
      pos += MEMBER_ENTRY_SIZE;
    }
    this.xor.copy(group, metaLen, 0, parityLen);
    fs.writeSync(this.fd, group, 0, group.length, this.cursor);
    this.cursor += group.length;
    this.blocksProtected += members.length;
    this.parityBytes += parityLen;
    this.groups++;
    this.xor.fill(0);
  }

  /** Flush the tail group, patch the header and close. */
  finish(): ParityBuildReport {
    if (!this.closed) {
      this.flushGroup();
      this.header.writeUInt32LE(this.groups, 16);
      fs.writeSync(this.fd, this.header, 0, this.header.length, 0);
      fs.closeSync(this.fd);
      this.closed = true;
    }
    return {
      sidecarPath: this.sidecarPath,
      groups: this.groups,
      blocksProtected: this.blocksProtected,
      parityBytes: this.parityBytes
    };
  }

  /** Discard the sidecar: the capture failed or will be resumed. */
  abort(): void {
    if (!this.closed) {
      try {
        fs.closeSync(this.fd);
      } catch {
        /* already closed */
      }
      this.closed = true;
    }
    try {
      fs.rmSync(this.sidecarPath, { force: true });
    } catch {
      /* best-effort */
    }
  }
}

/**
 * Per-volume fd cache for multi-volume images: block-index offsets are
 * volume-relative, so every frame read must go through the volume file the
 * block actually lives in. Volume 0 is the base image path.
 */
function openVolumeReader(baseImagePath: string): {
  fdFor(volumeIndex: number | undefined): number;
  close(): void;
} {
  const fds = new Map<string, number>();
  return {
    fdFor(volumeIndex) {
      const p = resolveVolumePath(baseImagePath, volumeIndex ?? 0);
      let fd = fds.get(p);
      if (fd === undefined) {
        fd = fs.openSync(p, 'r');
        fds.set(p, fd);
      }
      return fd;
    },
    close() {
      for (const fd of fds.values()) fs.closeSync(fd);
      fds.clear();
    }
  };
}

/**
 * Build (or rebuild) the `.opar` sidecar for an image. Reads frame bytes from
 * the image and XORs them into per-group parity blocks. Does not touch the
 * image itself. Returns the group count (0 for images with no block index).
 *
 * `onProgress` (optional) is invoked once per completed group with
 * `(groupsDone, groupsTotal)` — every sync call site can ignore it; the
 * worker-thread wrapper uses it to stream progress to the main process.
 */
export interface ParityBuildOptions {
  /** Refuse before writing when the complete sidecar would exceed this size. */
  maxBytes?: number;
}

export function buildParity(
  imagePath: string,
  onProgress?: (groupsDone: number, groupsTotal: number) => void,
  options: ParityBuildOptions = {}
): ParityBuildReport {
  const info = readImageInfo(imagePath);
  const nameBuf = Buffer.from(path.basename(imagePath), 'utf-8');
  const headerBufferLen = 24 + nameBuf.length;

  const blocks = info.header.blockIndexOffset > 0 ? info.blocks : [];
  const groups: ParityGroup[] = [];
  for (let i = 0; i < blocks.length; i += PARITY_GROUP_SIZE) {
    const chunk = blocks.slice(i, i + PARITY_GROUP_SIZE);
    if (chunk.length < 2) continue;
    const members = chunk.map((block) => ({
      blockIndex: block.blockIndex,
      fileOffset: block.fileOffset,
      frameLen: frameLength(block.compSize, info.header.cipherId),
      volumeIndex: block.volumeIndex
    }));
    const maxLen = Math.max(...members.map((m) => m.frameLen));
    groups.push({ members, parityOffset: 0, parityLen: maxLen });
  }

  // Exact sidecar size is known from the block index before any payload is
  // read. Refuse up front when it cannot fit the destination filesystem's
  // per-file limit: previously a FAT32 rebuild wrote ~4 GB over many minutes
  // and only then failed with ENOSPC (field report 2027-01-01).
  let requiredBytes = headerBufferLen;
  for (const group of groups) {
    requiredBytes += GROUP_HEADER_SIZE + group.members.length * MEMBER_ENTRY_SIZE + group.parityLen;
  }
  if (options.maxBytes !== undefined && requiredBytes > options.maxBytes) {
    const limitGb = (options.maxBytes / (1024 * 1024 * 1024)).toFixed(2);
    const neededGb = (requiredBytes / (1024 * 1024 * 1024)).toFixed(2);
    throw new Error(
      `parity sidecar would exceed the ${limitGb} GB file size limit (needs ${neededGb} GB)`
    );
  }

  const volumes = openVolumeReader(imagePath);
  const sidecarPath = paritySidecarPath(imagePath);
  const outFd = fs.openSync(sidecarPath, 'w');

  const label = `parity for ${path.basename(imagePath)}`;
  let blocksProtected = 0;
  let parityBytes = 0;
  try {
    const headerBuf = Buffer.alloc(headerBufferLen);
    headerBuf.write(PARITY_MAGIC, 0, 'ascii');
    headerBuf.writeUInt16LE(PARITY_VERSION, 4);
    headerBuf.writeUInt16LE(0, 6);
    headerBuf.writeUInt32LE(PARITY_GROUP_SIZE, 8);
    headerBuf.writeUInt32LE(info.header.blockSize, 12);
    headerBuf.writeUInt32LE(groups.length, 16);
    headerBuf.writeUInt32LE(nameBuf.length, 20);
    nameBuf.copy(headerBuf, 24);
    fs.writeSync(outFd, headerBuf, 0, headerBuf.length, 0);

    let cursor = headerBufferLen;
    const parityBuf = Buffer.alloc(4 * 1024 * 1024);
    const frameBuf = Buffer.alloc(4 * 1024 * 1024);

    let groupsDone = 0;
    for (const group of groups) {
      if (group.parityLen > parityBuf.length) {
        throw new Error(`${label}: group parity exceeds scratch buffer`);
      }
      parityBuf.fill(0);
      for (const member of group.members) {
        if (member.frameLen > frameBuf.length) {
          throw new Error(`${label}: frame ${member.blockIndex} exceeds scratch buffer`);
        }
        const read = fs.readSync(volumes.fdFor(member.volumeIndex), frameBuf, 0, member.frameLen, member.fileOffset);
        if (read !== member.frameLen) {
          throw new Error(`${label}: truncated frame for block ${member.blockIndex}`);
        }
        xorInto(parityBuf, frameBuf, member.frameLen);
      }

      const metaLen = GROUP_HEADER_SIZE + group.members.length * MEMBER_ENTRY_SIZE;
      const groupBuf = Buffer.allocUnsafe(metaLen + group.parityLen);
      groupBuf.writeUInt16LE(group.members.length, 0);
      groupBuf.writeUInt16LE(0, 2);
      groupBuf.writeUInt32LE(group.parityLen, 4);
      let pos = GROUP_HEADER_SIZE;
      for (const member of group.members) {
        groupBuf.writeUInt32LE(member.blockIndex, pos);
        groupBuf.writeBigUInt64LE(BigInt(member.fileOffset), pos + 4);
        groupBuf.writeUInt32LE(member.frameLen, pos + 12);
        groupBuf.writeUInt32LE(member.volumeIndex ?? 0, pos + 16);
        pos += MEMBER_ENTRY_SIZE;
        blocksProtected++;
      }
      parityBuf.copy(groupBuf, metaLen, 0, group.parityLen);
      group.parityOffset = cursor + metaLen;
      fs.writeSync(outFd, groupBuf, 0, groupBuf.length, cursor);
      cursor += groupBuf.length;
      parityBytes += group.parityLen;
      groupsDone++;
      onProgress?.(groupsDone, groups.length);
    }

    return { sidecarPath, groups: groups.length, blocksProtected, parityBytes };
  } catch (error) {
    logger.warn(`Build ${label} failed: ${error instanceof Error ? error.message : error}`);
    fs.rmSync(sidecarPath, { force: true });
    throw error;
  } finally {
    volumes.close();
    fs.closeSync(outFd);
  }
}

/**
 * Parse a `.opar` metadata (member tables + parity offsets). Does not load the
 * parity payloads. Throws when the sidecar is missing, malformed, or names a
 * different image than `imagePath`.
 */
export function readParity(imagePath: string): ParityFile {
  const sidecarPath = paritySidecarPath(imagePath);
  if (!fs.existsSync(sidecarPath)) {
    throw new Error(`No parity sidecar for ${imagePath}`);
  }
  const fd = fs.openSync(sidecarPath, 'r');
  try {
    const stat = fs.fstatSync(fd);
    const head = Buffer.alloc(24);
    const headRead = fs.readSync(fd, head, 0, 24, 0);
    if (headRead < 24 || head.toString('ascii', 0, 4) !== PARITY_MAGIC) {
      throw new Error('Not an OPAR parity sidecar (bad magic)');
    }
    const version = head.readUInt16LE(4);
    if (version !== PARITY_VERSION && version !== PARITY_VERSION_V1) {
      throw new Error('Unsupported parity sidecar version');
    }
    const memberSize = version >= PARITY_VERSION ? MEMBER_ENTRY_SIZE : MEMBER_ENTRY_SIZE_V1;
    const groupSize = head.readUInt32LE(8);
    const imageBlockSize = head.readUInt32LE(12);
    const groupCount = head.readUInt32LE(16);
    const nameLen = head.readUInt32LE(20);

    const nameBuf = Buffer.alloc(nameLen);
    const nameRead = fs.readSync(fd, nameBuf, 0, nameLen, 24);
    if (nameRead !== nameLen) {
      throw new Error('Truncated parity sidecar header');
    }
    const imageName = nameBuf.toString('utf-8');
    if (imageName !== path.basename(imagePath)) {
      throw new Error(`Parity sidecar is for a different image (${imageName})`);
    }

    let cursor = 24 + nameLen;
    const groups: ParityGroup[] = [];
    const memberBuf = Buffer.alloc(MEMBER_ENTRY_SIZE);
    for (let g = 0; g < groupCount; g++) {
      const groupHead = Buffer.alloc(GROUP_HEADER_SIZE);
      fs.readSync(fd, groupHead, 0, GROUP_HEADER_SIZE, cursor);
      cursor += GROUP_HEADER_SIZE;
      const memberCount = groupHead.readUInt16LE(0);
      const parityLen = groupHead.readUInt32LE(4);
      const members: ParityMember[] = [];
      for (let m = 0; m < memberCount; m++) {
        fs.readSync(fd, memberBuf, 0, memberSize, cursor);
        cursor += memberSize;
        members.push({
          blockIndex: memberBuf.readUInt32LE(0),
          fileOffset: Number(memberBuf.readBigUInt64LE(4)),
          frameLen: memberBuf.readUInt32LE(12),
          volumeIndex: version >= PARITY_VERSION ? memberBuf.readUInt32LE(16) || undefined : undefined
        });
      }
      groups.push({ members, parityOffset: cursor, parityLen });
      cursor += parityLen;
    }
    if (cursor > stat.size) {
      throw new Error(`Truncated parity sidecar (expected ${cursor} bytes, got ${stat.size})`);
    }

    return { version, groupSize, imageBlockSize, imageName, groups };
  } finally {
    fs.closeSync(fd);
  }
}

export interface ParityVerifyReport {
  ok: boolean;
  sidecarPath: string;
  groupsChecked: number;
  mismatchedGroups: number[];
  imageName: string;
}

/**
 * Re-compute each group's XOR from the image and compare with the stored
 * parity. Mismatches mean either the stored parity or one of the group's
 * frames was damaged.
 */
export function verifyParity(imagePath: string): ParityVerifyReport {
  const parity = readParity(imagePath);
  const result: ParityVerifyReport = {
    ok: true,
    sidecarPath: paritySidecarPath(imagePath),
    groupsChecked: parity.groups.length,
    mismatchedGroups: [],
    imageName: parity.imageName
  };

  const sidecarPath = paritySidecarPath(imagePath);
  const sidecarFd = fs.openSync(sidecarPath, 'r');
  const volumes = openVolumeReader(imagePath);
  const scratch = Buffer.alloc(64 * 1024 * 1024);
  try {
    for (let g = 0; g < parity.groups.length; g++) {
      const group = parity.groups[g];
      const payload = Buffer.alloc(group.parityLen);
      const payloadLen = fs.readSync(sidecarFd, payload, 0, group.parityLen, group.parityOffset);
      if (payloadLen !== group.parityLen) {
        result.ok = false;
        result.mismatchedGroups.push(g);
        continue;
      }

      const computed = Buffer.alloc(group.parityLen);
      for (const member of group.members) {
        if (member.frameLen > scratch.length) {
          throw new Error(`Frame ${member.blockIndex} exceeds scratch buffer`);
        }
        fs.readSync(volumes.fdFor(member.volumeIndex), scratch, 0, member.frameLen, member.fileOffset);
        xorInto(computed, scratch, member.frameLen);
      }
      if (!computed.equals(payload)) {
        result.ok = false;
        result.mismatchedGroups.push(g);
      }
    }
  } finally {
    fs.closeSync(sidecarFd);
    volumes.close();
  }
  return result;
}

export interface ParityRepairReport {
  blockIndex: number;
  repaired: boolean;
  groupIndex: number;
  message?: string;
}

/**
 * Rebuild one block from its parity group and write the recovered frame back
 * in place. The recovered bytes are validated against the frame's own CRCs
 * (for unencrypted images; encrypted frames cannot be checked without the
 * key, so the repair is confirmed by the next verify pass instead).
 */
export function repairParityBlock(imagePath: string, blockIndex: number): ParityRepairReport {
  const parity = readParity(imagePath);
  const groupIndex = parity.groups.findIndex((g) => g.members.some((m) => m.blockIndex === blockIndex));
  if (groupIndex === -1) {
    throw new Error(`Block ${blockIndex} is not covered by parity`);
  }
  const group = parity.groups[groupIndex];
  const target = group.members.find((m) => m.blockIndex === blockIndex)!;

  const info = readImageInfo(imagePath);
  const isEncrypted = info.header.cipherId !== CIPHER_NONE;

  const sidecarPath = paritySidecarPath(imagePath);
  const sidecarFd = fs.openSync(sidecarPath, 'r');
  const volumes = openVolumeReader(imagePath);
  // The recovered frame goes back into the volume the block lives in — not
  // necessarily the base file.
  const targetPath = resolveVolumePath(imagePath, target.volumeIndex ?? 0);
  const imgFd = fs.openSync(targetPath, 'r+');
  const scratch = Buffer.alloc(64 * 1024 * 1024);
  try {
    const recovered = Buffer.alloc(group.parityLen);
    for (const member of group.members) {
      if (member.blockIndex === blockIndex) continue;
      if (member.frameLen > scratch.length) {
        throw new Error(`Frame ${member.blockIndex} exceeds scratch buffer`);
      }
      fs.readSync(volumes.fdFor(member.volumeIndex), scratch, 0, member.frameLen, member.fileOffset);
      xorInto(recovered, scratch, member.frameLen);
    }
    const parityPayload = Buffer.alloc(group.parityLen);
    const parityRead = fs.readSync(sidecarFd, parityPayload, 0, group.parityLen, group.parityOffset);
    if (parityRead !== group.parityLen) {
      throw new Error('Truncated parity sidecar');
    }
    xorInto(recovered, parityPayload, group.parityLen);

    const frame = Buffer.alloc(target.frameLen);
    recovered.copy(frame, 0, 0, target.frameLen);

    if (!isEncrypted && target.frameLen >= 16) {
      const compSize = frame.readUInt32LE(4);
      const compCrc = frame.readUInt32LE(12);
      if (compSize !== target.frameLen - 16 || crc32(frame.subarray(16)) !== compCrc) {
        throw new Error(
          `Block ${blockIndex} XOR recovery failed CRC validation ` +
            `(${group.members.length} members, parity ${group.parityLen} bytes) — ` +
            'likely more than one corrupted block in the group'
        );
      }
    }

    const written = fs.writeSync(imgFd, frame, 0, target.frameLen, target.fileOffset);
    if (written !== target.frameLen) {
      throw new Error(`Short write repairing block ${blockIndex}`);
    }
    fs.fsyncSync(imgFd);

    return { blockIndex, repaired: true, groupIndex, message: isEncrypted ? 'frame rewritten; confirm with a verify pass' : 'frame rewritten and CRC-validated' };
  } finally {
    fs.closeSync(sidecarFd);
    fs.closeSync(imgFd);
    volumes.close();
  }
}

/**
 * Resolve the path to the compiled parity worker. Mirrors the
 * compression-pool resolution: in production the worker lives next to this
 * module in dist/; in vitest (running from source) fall back to dist/.
 */
function resolveParityWorkerPath(): string {
  const candidate = path.resolve(__dirname, 'parity-worker.js');
  if (fs.existsSync(candidate)) return candidate;
  const distCandidate = path.resolve(__dirname, '../../../dist/imaging/parity-worker.js');
  if (fs.existsSync(distCandidate)) return distCandidate;
  return candidate; // let it fail with a clear error
}

/**
 * Run {@link buildParity} on a worker thread so the Electron main thread (or
 * any other event loop) stays responsive while every frame of the image is
 * re-read. Streams per-group progress; resolves with the same report the
 * sync build returns. On failure the worker has already removed the partial
 * sidecar (buildParity's own catch), so the promise simply rejects.
 */
export function buildParityAsync(
  imagePath: string,
  onProgress?: (groupsDone: number, groupsTotal: number) => void,
  options: ParityBuildOptions = {}
): Promise<ParityBuildReport> {
  return new Promise<ParityBuildReport>((resolve, reject) => {
    const worker = new Worker(resolveParityWorkerPath(), {
      workerData: { imagePath, maxBytes: options.maxBytes }
    });
    let settled = false;
    const settle = (fn: () => void) => {
      if (settled) return;
      settled = true;
      fn();
      void worker.terminate();
    };
    worker.on('message', (msg: { type: string; groupsDone?: number; groupsTotal?: number; report?: ParityBuildReport; error?: string }) => {
      if (msg.type === 'progress') {
        onProgress?.(msg.groupsDone ?? 0, msg.groupsTotal ?? 0);
      } else if (msg.type === 'done') {
        settle(() => resolve(msg.report!));
      } else if (msg.type === 'error') {
        settle(() => reject(new Error(msg.error ?? 'Parity worker failed')));
      }
    });
    worker.on('error', (err) => settle(() => reject(err)));
    worker.on('exit', (code) => {
      settle(() => reject(new Error(`Parity worker exited unexpectedly with code ${code}`)));
    });
  });
}