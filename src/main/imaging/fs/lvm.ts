import { PartitionReader } from '../image-browse';

/**
 * Read-only LVM2 physical-volume parser and logical-volume reader.
 *
 * Reads the PV label (LABELONE in one of the first four sectors), the PV
 * header (UUID, data/metadata area lists), the LVM2 metadata area header and
 * the text-format volume-group metadata. Logical volumes backed by linear
 * (single-stripe) segments on this physical volume are then exposed as a
 * PartitionReader over the PV's bytes, so the existing filesystem readers can
 * browse/extract them.
 *
 * Deliberately unsupported (reported per-LV, never guessed): thin pools/thin
 * volumes, snapshots, RAID/mirror/cache segments, multi-stripe segments, and
 * LVs whose stripes live on another physical volume. Checksums on the label,
 * MDA header and metadata text are not verified; malformed structures fail
 * with an explicit error so callers drop back to raw.
 */

const SECTOR_SIZE = 512;
const LVM_LABEL_SCAN_SECTORS = 4;
const LVM_LABEL_ID = 'LABELONE';
const LVM_LABEL_TYPE = 'LVM2 001';
const LVM_MDA_MAGIC = Buffer.from(' LVM2 x[5A%r0N*>', 'ascii');
const LVM_MDA_HEADER_SIZE = 512;
const LVM_MDA_VERSION = 1;
const RAW_LOCN_IGNORED = 0x00000001;
const MAX_METADATA_BYTES = 64 * 1024 * 1024;
const MAX_AREAS = 64;

export interface LvmDiskArea {
  offset: number;
  size: number;
}

export interface LvmPvLabel {
  /** 32-character PV UUID without dashes. */
  pvUuid: string;
  deviceSize: number;
  dataAreas: LvmDiskArea[];
  metadataAreas: LvmDiskArea[];
}

export interface LvmPvInfo {
  name: string;
  /** Normalized 32-character UUID (dashes removed). */
  id: string;
  device?: string;
  /** Start of the data area in 512-byte sectors. */
  peStartSectors: number;
  peCount: number;
  devSizeSectors?: number;
}

export interface LvmStripe {
  pvName: string;
  /** Start physical extent number within the PV. */
  startExtent: number;
}

export interface LvmSegment {
  startExtent: number;
  extentCount: number;
  type: string;
  stripeCount: number;
  stripes: LvmStripe[];
}

export interface LvmLvInfo {
  name: string;
  id?: string;
  status: string[];
  visible: boolean;
  segments: LvmSegment[];
  /** Total logical extents (end of the last segment). */
  extentCount: number;
  /** Virtual size in bytes. */
  sizeBytes: number;
  /** False when the segment layout is not a linear mapping we can read. */
  interpretable: boolean;
  unsupportedReason?: string;
}

export interface LvmVolumeGroup {
  name: string;
  id?: string;
  /** Extent size in 512-byte sectors. */
  extentSizeSectors: number;
  extentSizeBytes: number;
  pvs: LvmPvInfo[];
  lvs: LvmLvInfo[];
}

export interface LvmVolumeGroupInfo {
  pvUuid: string;
  vg: LvmVolumeGroup;
}

export interface LvmLvReadability {
  readable: boolean;
  reason?: string;
}

function lvmError(message: string): Error {
  return new Error(`LVM2: ${message}`);
}

function u64ToNumber(value: bigint, what: string): number {
  if (value < 0n || value > BigInt(Number.MAX_SAFE_INTEGER)) throw lvmError(`${what} is out of range`);
  return Number(value);
}

function normalizeLvmId(raw: string): string {
  return raw.trim().replace(/-/g, '');
}

function readQuiet(reader: PartitionReader, offset: number, length: number): Buffer | null {
  try {
    if (offset < 0 || length < 0 || offset + length > reader.size) return null;
    const buf = reader.read(offset, length);
    return buf.length === length ? buf : null;
  } catch {
    return null;
  }
}

/** True when one of the first four sectors carries an LVM2 PV label. */
export function isLvmPv(reader: PartitionReader): boolean {
  for (let sector = 0; sector < LVM_LABEL_SCAN_SECTORS; sector++) {
    const raw = readQuiet(reader, sector * SECTOR_SIZE, SECTOR_SIZE);
    if (!raw) break;
    if (raw.toString('ascii', 0, 8) === LVM_LABEL_ID && raw.toString('ascii', 24, 32) === LVM_LABEL_TYPE) {
      return true;
    }
  }
  return false;
}

function readDiskLocns(buf: Buffer, start: number, what: string): { areas: LvmDiskArea[]; next: number } {
  const areas: LvmDiskArea[] = [];
  let pos = start;
  for (;;) {
    if (pos + 16 > buf.length) throw lvmError(`PV header is truncated in its ${what} area list`);
    const offset = buf.readBigUInt64LE(pos);
    const size = buf.readBigUInt64LE(pos + 8);
    pos += 16;
    if (offset === 0n && size === 0n) return { areas, next: pos };
    if (offset === 0n || size === 0n) throw lvmError(`invalid ${what} area descriptor`);
    areas.push({ offset: u64ToNumber(offset, `${what} area offset`), size: u64ToNumber(size, `${what} area size`) });
    if (areas.length > MAX_AREAS) throw lvmError(`too many ${what} areas`);
  }
}

/** Parse the LVM2 PV label, PV header and its data/metadata area lists. */
export function parseLvmPvLabel(reader: PartitionReader): LvmPvLabel {
  for (let sector = 0; sector < LVM_LABEL_SCAN_SECTORS; sector++) {
    const labelOffset = sector * SECTOR_SIZE;
    const label = readQuiet(reader, labelOffset, SECTOR_SIZE);
    if (!label) break;
    if (label.toString('ascii', 0, 8) !== LVM_LABEL_ID) continue;
    if (label.toString('ascii', 24, 32) !== LVM_LABEL_TYPE) continue;
    const pvHeaderOffsetInLabel = label.readUInt32LE(20);
    if (pvHeaderOffsetInLabel < 32 || pvHeaderOffsetInLabel >= SECTOR_SIZE) {
      throw lvmError(`invalid PV header offset ${pvHeaderOffsetInLabel}`);
    }
    const pvHeaderOffset = labelOffset + pvHeaderOffsetInLabel;
    const room = Math.min(4096, reader.size - pvHeaderOffset);
    if (room < 40) throw lvmError('PV header lies outside the partition');
    const pvHeader = readQuiet(reader, pvHeaderOffset, room);
    if (!pvHeader) throw lvmError('PV header could not be read');
    const pvUuidRaw = pvHeader.toString('ascii', 0, 32);
    const pvUuid = normalizeLvmId(pvUuidRaw);
    if (!/^[A-Za-z0-9]{32}$/.test(pvUuid)) throw lvmError('invalid PV UUID in PV header');
    const deviceSize = u64ToNumber(pvHeader.readBigUInt64LE(32), 'device size');
    const data = readDiskLocns(pvHeader, 40, 'data');
    const metadata = readDiskLocns(pvHeader, data.next, 'metadata');
    return {
      pvUuid,
      deviceSize,
      dataAreas: data.areas,
      metadataAreas: metadata.areas
    };
  }
  throw lvmError('Not an LVM2 physical volume (no LABELONE/LVM2 001 label found)');
}

class LvmTextParser {
  private pos = 0;

  constructor(private readonly text: string) {}

  parseDocument(): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (;;) {
      this.skip();
      if (this.pos >= this.text.length) break;
      const key = this.readKey();
      this.skip();
      const ch = this.text[this.pos];
      if (ch === '{') out[key] = this.parseObject();
      else if (ch === '=') {
        this.pos++;
        out[key] = this.parseValue();
      } else {
        throw lvmError(`metadata: expected '{' or '=' after "${key}" at offset ${this.pos}`);
      }
    }
    return out;
  }

  private skip(): void {
    for (;;) {
      while (this.pos < this.text.length && /\s/.test(this.text[this.pos])) this.pos++;
      if (this.text[this.pos] === '#') {
        while (this.pos < this.text.length && this.text[this.pos] !== '\n') this.pos++;
        continue;
      }
      break;
    }
  }

  private readKey(): string {
    this.skip();
    if (this.text[this.pos] === '"') return this.readString();
    const start = this.pos;
    while (this.pos < this.text.length && /[A-Za-z0-9_.\-+]/.test(this.text[this.pos])) this.pos++;
    if (this.pos === start) throw lvmError(`metadata: unexpected character at offset ${this.pos}`);
    return this.text.slice(start, this.pos);
  }

  private parseObject(): Record<string, unknown> {
    // Current character is '{'.
    this.pos++;
    const out: Record<string, unknown> = {};
    for (;;) {
      this.skip();
      if (this.pos >= this.text.length) throw lvmError('metadata: unexpected end of text inside an object');
      if (this.text[this.pos] === '}') {
        this.pos++;
        return out;
      }
      const key = this.readKey();
      this.skip();
      const ch = this.text[this.pos];
      if (ch === '=') {
        this.pos++;
        out[key] = this.parseValue();
      } else if (ch === '{') {
        out[key] = this.parseObject();
      } else {
        throw lvmError(`metadata: expected '{' or '=' after "${key}" at offset ${this.pos}`);
      }
    }
  }

  private parseValue(): unknown {
    this.skip();
    const ch = this.text[this.pos];
    if (ch === '"') return this.readString();
    if (ch === '[') return this.parseArray();
    if (ch === '-' || (ch >= '0' && ch <= '9')) {
      const start = this.pos;
      if (ch === '-') this.pos++;
      while (this.pos < this.text.length && this.text[this.pos] >= '0' && this.text[this.pos] <= '9') this.pos++;
      if (this.pos === start || (this.pos === start + 1 && ch === '-')) {
        throw lvmError(`metadata: invalid number at offset ${start}`);
      }
      const value = Number(this.text.slice(start, this.pos));
      if (!Number.isSafeInteger(value)) throw lvmError(`metadata: number out of range at offset ${start}`);
      return value;
    }
    // Bare word value (tolerated for unquoted strings).
    const start = this.pos;
    while (this.pos < this.text.length) {
      const c = this.text[this.pos];
      if (/\s/.test(c) || '{}[]=,"#'.includes(c)) break;
      this.pos++;
    }
    if (this.pos === start) throw lvmError(`metadata: unexpected character at offset ${this.pos}`);
    return this.text.slice(start, this.pos);
  }

  private parseArray(): unknown[] {
    // Current character is '['.
    this.pos++;
    const out: unknown[] = [];
    for (;;) {
      this.skip();
      if (this.pos >= this.text.length) throw lvmError('metadata: unterminated array');
      if (this.text[this.pos] === ']') {
        this.pos++;
        return out;
      }
      out.push(this.parseValue());
      this.skip();
      if (this.text[this.pos] === ',') {
        this.pos++;
        continue;
      }
      if (this.text[this.pos] === ']') {
        this.pos++;
        return out;
      }
      throw lvmError(`metadata: expected ',' or ']' at offset ${this.pos}`);
    }
  }

  private readString(): string {
    // Current character is '"'.
    this.pos++;
    let out = '';
    while (this.pos < this.text.length) {
      const ch = this.text[this.pos++];
      if (ch === '"') return out;
      if (ch === '\\') {
        if (this.pos >= this.text.length) break;
        const esc = this.text[this.pos++];
        out += esc === 'n' ? '\n' : esc === 't' ? '\t' : esc;
      } else {
        out += ch;
      }
    }
    throw lvmError('metadata: unterminated string');
  }
}

function asObject(value: unknown, what: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw lvmError(`metadata: ${what} is not a section`);
  return value as Record<string, unknown>;
}

function asNumber(value: unknown, what: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw lvmError(`metadata: ${what} is not a number`);
  return value;
}

function asString(value: unknown, what: string): string {
  if (typeof value !== 'string') throw lvmError(`metadata: ${what} is not a string`);
  return value;
}

function asStringArray(value: unknown, what: string): string[] {
  if (!Array.isArray(value) || value.some((v) => typeof v !== 'string')) {
    throw lvmError(`metadata: ${what} is not a string list`);
  }
  return value as string[];
}

/**
 * Parse LVM2 text-format volume group metadata (the contents of a metadata
 * area, with or without surrounding comments).
 */
export function parseLvmMetadataText(text: string): LvmVolumeGroup {
  const doc = new LvmTextParser(text).parseDocument();
  const candidates = Object.entries(doc).filter(
    ([, value]) => value !== null && typeof value === 'object' && !Array.isArray(value)
  );
  const vgEntry = candidates.find(([, value]) => {
    const obj = value as Record<string, unknown>;
    return obj.physical_volumes !== undefined || obj.logical_volumes !== undefined;
  });
  if (!vgEntry) throw lvmError('metadata: no volume group section found');
  const [vgName, vgRaw] = vgEntry;
  const vgObj = asObject(vgRaw, `volume group ${vgName}`);
  const extentSizeSectors = asNumber(vgObj.extent_size, 'extent_size');
  if (!Number.isInteger(extentSizeSectors) || extentSizeSectors <= 0) {
    throw lvmError(`metadata: invalid extent_size ${extentSizeSectors}`);
  }
  const extentSizeBytes = extentSizeSectors * SECTOR_SIZE;
  if (!Number.isSafeInteger(extentSizeBytes)) throw lvmError('metadata: extent_size is too large');

  const pvSection = asObject(vgObj.physical_volumes, 'physical_volumes');
  const pvs: LvmPvInfo[] = [];
  for (const [pvName, raw] of Object.entries(pvSection)) {
    const pvObj = asObject(raw, `physical volume ${pvName}`);
    const id = normalizeLvmId(asString(pvObj.id, `${pvName}.id`));
    if (!/^[A-Za-z0-9]{32}$/.test(id)) throw lvmError(`metadata: invalid id for physical volume ${pvName}`);
    const peStartSectors = asNumber(pvObj.pe_start, `${pvName}.pe_start`);
    const peCount = asNumber(pvObj.pe_count, `${pvName}.pe_count`);
    if (!Number.isInteger(peStartSectors) || peStartSectors < 0 || !Number.isInteger(peCount) || peCount < 0) {
      throw lvmError(`metadata: invalid geometry for physical volume ${pvName}`);
    }
    pvs.push({
      name: pvName,
      id,
      ...(typeof pvObj.device === 'string' ? { device: pvObj.device } : {}),
      peStartSectors,
      peCount,
      ...(typeof pvObj.dev_size === 'number' ? { devSizeSectors: pvObj.dev_size } : {})
    });
  }

  const lvs: LvmLvInfo[] = [];
  if (vgObj.logical_volumes !== undefined) {
    const lvSection = asObject(vgObj.logical_volumes, 'logical_volumes');
    for (const [lvName, raw] of Object.entries(lvSection)) {
      const lvObj = asObject(raw, `logical volume ${lvName}`);
      const status = lvObj.status !== undefined ? asStringArray(lvObj.status, `${lvName}.status`) : [];
      const segmentEntries = Object.entries(lvObj)
        .map(([key, value]) => ({ key, match: /^segment(\d+)$/.exec(key), value }))
        .filter((e) => e.match !== null)
        .sort((a, b) => Number(a.match![1]) - Number(b.match![1]));
      const segments: LvmSegment[] = [];
      let unsupportedReason: string | undefined;
      for (const entry of segmentEntries) {
        const segObj = asObject(entry.value, `${lvName}.${entry.key}`);
        const startExtent = asNumber(segObj.start_extent, `${lvName}.start_extent`);
        const extentCount = asNumber(segObj.extent_count, `${lvName}.extent_count`);
        if (
          !Number.isInteger(startExtent) ||
          startExtent < 0 ||
          !Number.isInteger(extentCount) ||
          extentCount <= 0
        ) {
          throw lvmError(`metadata: invalid extent range in ${lvName}.${entry.key}`);
        }
        const type = typeof segObj.type === 'string' ? segObj.type : 'striped';
        const stripeCount = segObj.stripe_count !== undefined ? asNumber(segObj.stripe_count, `${lvName}.stripe_count`) : 1;
        const stripes: LvmStripe[] = [];
        const segmentSupported = type === 'striped' && stripeCount === 1;
        if (!segmentSupported) {
          unsupportedReason ??= `segment type "${type}"${type === 'striped' ? ` with ${stripeCount} stripes` : ''} is not supported`;
        }
        if (segmentSupported) {
          if (!Array.isArray(segObj.stripes) || segObj.stripes.length !== 2) {
            unsupportedReason ??= 'segment has an unexpected stripe list';
          } else {
            const pvName = segObj.stripes[0];
            const startPhysical = segObj.stripes[1];
            if (typeof pvName !== 'string' || typeof startPhysical !== 'number' || !Number.isInteger(startPhysical) || startPhysical < 0) {
              unsupportedReason ??= 'segment has an invalid stripe entry';
            } else {
              stripes.push({ pvName, startExtent: startPhysical });
            }
          }
        }
        segments.push({ startExtent, extentCount, type, stripeCount, stripes });
      }
      if (segments.length === 0) {
        unsupportedReason ??= 'logical volume has no segments';
      }
      let extentCount = 0;
      let segmentsContiguous = segments.length > 0;
      const byStart = [...segments].sort((a, b) => a.startExtent - b.startExtent);
      let expectedStart = 0;
      for (const seg of byStart) {
        if (seg.startExtent !== expectedStart) segmentsContiguous = false;
        expectedStart = seg.startExtent + seg.extentCount;
        extentCount = Math.max(extentCount, expectedStart);
      }
      if (segments.length > 0 && !segmentsContiguous) {
        unsupportedReason ??= 'logical volume segments do not cover it contiguously';
      }
      if (!Number.isSafeInteger(extentCount * extentSizeBytes)) throw lvmError(`metadata: ${lvName} is too large`);
      const interpretable = !unsupportedReason && segmentsContiguous && segments.length > 0;
      lvs.push({
        name: lvName,
        ...(typeof lvObj.id === 'string' ? { id: lvObj.id } : {}),
        status,
        visible: status.length === 0 || status.includes('VISIBLE'),
        segments,
        extentCount,
        sizeBytes: extentCount * extentSizeBytes,
        interpretable,
        ...(unsupportedReason ? { unsupportedReason } : {})
      });
    }
  }

  return {
    name: vgName,
    ...(typeof vgObj.id === 'string' ? { id: vgObj.id } : {}),
    extentSizeSectors,
    extentSizeBytes,
    pvs,
    lvs
  };
}

function readMdaCandidates(reader: PartitionReader, area: LvmDiskArea): { text: string; error?: string }[] {
  const results: { text: string; error?: string }[] = [];
  if (area.offset < 0 || area.size < LVM_MDA_HEADER_SIZE || area.offset + area.size > reader.size) {
    return [{ text: '', error: 'metadata area lies outside the partition' }];
  }
  const header = readQuiet(reader, area.offset, LVM_MDA_HEADER_SIZE);
  if (!header) return [{ text: '', error: 'metadata area header could not be read' }];
  if (!header.subarray(4, 20).equals(LVM_MDA_MAGIC)) {
    return [{ text: '', error: 'metadata area header has bad magic' }];
  }
  const version = header.readUInt32LE(20);
  if (version !== LVM_MDA_VERSION) return [{ text: '', error: `unsupported metadata area version ${version}` }];
  const declaredSize = header.readBigUInt64LE(32);
  const regionSize = Math.min(
    area.size,
    declaredSize > 0n && declaredSize <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(declaredSize) : area.size
  );
  for (let pos = 40; pos + 24 <= LVM_MDA_HEADER_SIZE; pos += 24) {
    const offset = header.readBigUInt64LE(pos);
    const size = header.readBigUInt64LE(pos + 8);
    const flags = header.readUInt32LE(pos + 20);
    if (offset === 0n && size === 0n) break;
    if (
      offset === 0n ||
      size === 0n ||
      (flags & RAW_LOCN_IGNORED) !== 0 ||
      offset > BigInt(Number.MAX_SAFE_INTEGER) ||
      size > BigInt(Number.MAX_SAFE_INTEGER)
    ) {
      continue;
    }
    const off = Number(offset);
    const len = Number(size);
    if (len > MAX_METADATA_BYTES) {
      results.push({ text: '', error: 'metadata text is unreasonably large' });
      continue;
    }
    if (off + len > regionSize) {
      results.push({ text: '', error: 'metadata text extends past the metadata area' });
      continue;
    }
    const raw = readQuiet(reader, area.offset + off, len);
    if (!raw) {
      results.push({ text: '', error: 'metadata text could not be read' });
      continue;
    }
    // Text may be followed by NUL padding or old circular-buffer bytes.
    const text = raw.toString('utf8').split('\0')[0];
    results.push({ text });
  }
  if (results.length === 0) results.push({ text: '', error: 'metadata area has no raw location entries' });
  return results;
}

/** Read the PV label and parse the VG metadata stored on this physical volume. */
export function readLvmVolumeGroup(reader: PartitionReader): LvmVolumeGroupInfo {
  const pv = parseLvmPvLabel(reader);
  const errors: string[] = [];
  for (const area of pv.metadataAreas) {
    for (const candidate of readMdaCandidates(reader, area)) {
      if (candidate.error) {
        errors.push(candidate.error);
        continue;
      }
      try {
        const vg = parseLvmMetadataText(candidate.text);
        if (!vg.pvs.some((p) => p.id === pv.pvUuid)) {
          errors.push('metadata does not list this physical volume');
          continue;
        }
        return { pvUuid: pv.pvUuid, vg };
      } catch (error) {
        errors.push(error instanceof Error ? error.message : String(error));
      }
    }
  }
  throw lvmError(`no readable volume group metadata (${errors[0] ?? 'no metadata areas'})`);
}

/**
 * Check whether an LV can be mapped to this physical volume as a linear
 * reader. `reason` explains the refusal when it cannot.
 */
export function isLvmLvReadable(
  vg: LvmVolumeGroup,
  lv: LvmLvInfo,
  pvUuid: string,
  readerSize: number
): LvmLvReadability {
  if (!lv.interpretable) return { readable: false, reason: lv.unsupportedReason ?? 'unsupported segment layout' };
  if (lv.segments.length === 0) return { readable: true };
  const pvByName = new Map(vg.pvs.map((pv) => [pv.name, pv]));
  for (const segment of lv.segments) {
    if (segment.stripes.length !== 1) return { readable: false, reason: 'multi-stripe segments are not supported' };
    const stripe = segment.stripes[0];
    const pv = pvByName.get(stripe.pvName);
    if (!pv) return { readable: false, reason: `references unknown physical volume "${stripe.pvName}"` };
    if (pv.id !== pvUuid) return { readable: false, reason: 'logical volume extends onto another physical volume' };
    const startBytes = pv.peStartSectors * SECTOR_SIZE + stripe.startExtent * vg.extentSizeBytes;
    const endBytes = startBytes + segment.extentCount * vg.extentSizeBytes;
    if (
      !Number.isSafeInteger(startBytes) ||
      !Number.isSafeInteger(endBytes) ||
      startBytes < 0 ||
      endBytes > readerSize
    ) {
      return { readable: false, reason: 'segment lies outside the physical volume' };
    }
  }
  return { readable: true };
}

interface MappedLvmSegment {
  startExtent: number;
  extentCount: number;
  physicalStart: number;
}

/**
 * Build a PartitionReader for a linear LV on this PV. Throws when the LV is
 * not readable here (see `isLvmLvReadable`).
 */
export function openLvmLvReader(
  reader: PartitionReader,
  pvUuid: string,
  vg: LvmVolumeGroup,
  lv: LvmLvInfo
): PartitionReader {
  const readable = isLvmLvReadable(vg, lv, pvUuid, reader.size);
  if (!readable.readable) throw lvmError(`logical volume "${lv.name}" cannot be read: ${readable.reason}`);
  const pvByName = new Map(vg.pvs.map((pv) => [pv.name, pv]));
  const segments: MappedLvmSegment[] = lv.segments
    .map((segment) => {
      const stripe = segment.stripes[0];
      const pv = pvByName.get(stripe.pvName)!;
      return {
        startExtent: segment.startExtent,
        extentCount: segment.extentCount,
        physicalStart: pv.peStartSectors * SECTOR_SIZE + stripe.startExtent * vg.extentSizeBytes
      };
    })
    .sort((a, b) => a.startExtent - b.startExtent);
  const size = lv.sizeBytes;
  const extentBytes = vg.extentSizeBytes;

  return {
    size,
    read(offset: number, length: number): Buffer {
      if (!Number.isInteger(offset) || !Number.isInteger(length) || offset < 0 || length < 0 || offset + length > size) {
        throw lvmError(`logical volume "${lv.name}" read out of bounds: ${offset}+${length} > ${size}`);
      }
      if (length === 0) return Buffer.alloc(0);
      const out = Buffer.alloc(length);
      let written = 0;
      while (written < length) {
        const pos = offset + written;
        const logicalExtent = Math.floor(pos / extentBytes);
        let segment: MappedLvmSegment | undefined;
        for (const candidate of segments) {
          if (logicalExtent >= candidate.startExtent && logicalExtent < candidate.startExtent + candidate.extentCount) {
            segment = candidate;
            break;
          }
        }
        if (!segment) throw lvmError(`logical volume "${lv.name}" has no mapping for extent ${logicalExtent}`);
        const segmentStartByte = segment.startExtent * extentBytes;
        const segmentEndByte = (segment.startExtent + segment.extentCount) * extentBytes;
        const chunk = Math.min(length - written, segmentEndByte - pos);
        const physical = segment.physicalStart + (pos - segmentStartByte);
        const data = reader.read(physical, chunk);
        if (data.length !== chunk) throw lvmError(`physical read returned ${data.length} of ${chunk} bytes`);
        data.copy(out, written);
        written += chunk;
      }
      return out;
    }
  };
}

/** Open one logical volume by its metadata name (`lvName`, no VG prefix). */
export function openLvmLogicalVolume(reader: PartitionReader, lvName: string): PartitionReader {
  const { pvUuid, vg } = readLvmVolumeGroup(reader);
  const lv = vg.lvs.find((candidate) => candidate.name === lvName);
  if (!lv) throw lvmError(`volume group "${vg.name}" has no logical volume "${lvName}"`);
  return openLvmLvReader(reader, pvUuid, vg, lv);
}
