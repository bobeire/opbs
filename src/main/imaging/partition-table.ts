/**
 * Dissimilar-hardware restore support: derive a GPT or MBR partition-table
 * layout from the target placements, validate it, and hand the entries to the
 * native addon so the elevated helper can write the table before restoring the
 * partition contents.
 */

import * as crypto from 'crypto';

export const SECTOR_SIZE = 512;
/** First usable GPT LBA (34: header + 32 sectors of entries). */
export const GPT_FIRST_USABLE_LBA = 34;
export const GPT_MIN_OFFSET = GPT_FIRST_USABLE_LBA * SECTOR_SIZE;
/** Classic Windows MBR convention: first partition at or after LBA 63. */
export const MBR_MIN_OFFSET = 63 * SECTOR_SIZE;
export const MBR_MAX_ENTRIES = 4;
export const MBR_MAX_LBA_32 = 0xffffffff;
export const MBR_SIZE_END_LBA = 0x100000000;  // start + size may reach 2^32 exactly
/** 2 TiB limit for a signed-CHS-era MBR partition table. */
export const MBR_TWO_TIB = 2 * 1024 * 1024 * 1024 * 1024;

/** Microsoft basic-data partition type GUID (NTFS/exFAT data partitions). */
export const GPT_BASIC_DATA_GUID = 'EBD0A0A2-B9E5-4433-87C0-68B6B72699C7';
/** EFI System Partition type GUID (UEFI spec; FAT32 volumes that hold bootloaders). */
export const GPT_EFI_SYSTEM_GUID = 'C12A7328-F81F-11D2-BA4B-00A0C93EC93B';
export const MBR_TYPE_BASIC_DATA = 0x07;

export type TableScheme = 'gpt' | 'mbr';

export interface TableEntry {
  offset: number;
  size: number;
  typeGuid?: string;
  /** GPT unique partition GUID. Restored from the image when captured;
   *  otherwise derived uniquely so no two partitions share a GUID. */
  uniqueGuid?: string;
  name?: string;
  bootable?: boolean;
  /** MBR-only: the partition type byte (e.g. 0x07 NTFS, 0x0C FAT32-LBA, 0xEF ESP). */
  mbrType?: number;
}

/**
 * Serializable part of the restore job. The elevated helper loads the native
 * addon and calls buildPartitionTable(scheme, lbaCount, entries, {diskGuid}).
 */
export interface RestoreTablePlan {
  scheme: TableScheme;
  /** Target disk size in bytes (drives the LBA count). */
  diskSize: number;
  diskGuid?: string;
  /** MBR disk signature (the BIOS counterpart of the GPT disk GUID). */
  diskSignature?: number;
  entries: TableEntry[];
}

export interface PartitionPlacement {
  partitionIndex: number;
  offset: number;
  size: number;
}

export interface RestoreTableOptions {
  /** Explicit scheme override; 'auto' selects MBR when representable. */
  scheme?: TableScheme | 'auto';
  diskGuid?: string;
  /** MBR disk signature from the source (when captured). */
  diskSignature?: number;
  /** Per-partition GPT type GUIDs keyed by image partition index. */
  typeGuids?: Record<number, string>;
  /** Per-partition GPT unique GUIDs keyed by image partition index. */
  uniqueGuids?: Record<number, string>;
  /** Per-partition MBR type bytes keyed by image partition index (MBR only). */
  mbrTypes?: Record<number, number>;
  /** Mark this image partition bootable (MBR only). Defaults to the first partition. */
  bootPartition?: number;
}

const GUID_TEXT_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Deterministic unique GUID for a partition whose source identity was not
 *  captured (old images / Macrium containers). Distinct per partition and
 *  disk layout; never the disk GUID. */
export function derivePartitionGuid(
  diskGuid: string | undefined,
  partitionIndex: number,
  offset: number,
  size: number
): string {
  const digest = crypto
    .createHash('sha256')
    .update(`opbs:gpt-partition:${diskGuid ?? 'derived'}:${partitionIndex}:${offset}:${size}`)
    .digest();
  const b = Buffer.from(digest.subarray(0, 16));
  b[6] = (b[6] & 0x0f) | 0x40; // UUID version 4
  b[8] = (b[8] & 0x3f) | 0x80; // RFC 4122 variant
  const hex = b.toString('hex').toUpperCase();
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

export function mbrProblem(entries: TableEntry[], diskSize: number): string | null {
  if (entries.length > MBR_MAX_ENTRIES) {
    return `MBR supports at most ${MBR_MAX_ENTRIES} partitions (got ${entries.length}); use GPT`;
  }
  if (diskSize > MBR_TWO_TIB) {
    return 'MBR is limited to 2 TiB disks; use GPT';
  }
  for (const e of entries) {
    const startLba = e.offset / SECTOR_SIZE;
    const sizeLba = e.size / SECTOR_SIZE;
    if (e.mbrType !== undefined && (!Number.isInteger(e.mbrType) || e.mbrType < 0 || e.mbrType > 255)) {
      return `Invalid MBR partition type ${e.mbrType} (must be an integer 0-255)`;
    }
    if (e.offset % SECTOR_SIZE !== 0 || e.size % SECTOR_SIZE !== 0) {
      return `Partition at offset ${e.offset} is not sector-aligned (512 bytes)`;
    }
    if (e.offset < MBR_MIN_OFFSET) {
      return `MBR partitions must start at or after LBA 63 (byte ${MBR_MIN_OFFSET}); offset ${e.offset} cannot be represented`;
    }
    if (startLba > MBR_MAX_LBA_32 || sizeLba > MBR_MAX_LBA_32) {
      return 'MBR partition exceeds the 32-bit LBA limit; use GPT';
    }
    if (startLba + sizeLba > MBR_SIZE_END_LBA) {
      return 'MBR partition extends past the 2 TiB LBA boundary; use GPT';
    }
  }
  return null;
}

export function gptProblem(entries: TableEntry[], diskSize: number): string | null {
  if (entries.length > 128) {
    return `GPT supports at most 128 partitions (got ${entries.length})`;
  }
  if (diskSize < GPT_MIN_OFFSET * 2) {
    return 'Target disk is too small for a GPT layout';
  }
  const uniqueSeen = new Set<string>();
  for (const e of entries) {
    if (e.offset % SECTOR_SIZE !== 0 || e.size % SECTOR_SIZE !== 0) {
      return `Partition at offset ${e.offset} is not sector-aligned (512 bytes)`;
    }
    if (e.offset < GPT_MIN_OFFSET) {
      return `GPT partitions must start at or after LBA 34 (byte ${GPT_MIN_OFFSET}); offset ${e.offset} cannot be represented`;
    }
    if (e.uniqueGuid !== undefined) {
      if (!GUID_TEXT_RE.test(e.uniqueGuid)) {
        return `Invalid GPT unique partition GUID "${e.uniqueGuid}" for partition at offset ${e.offset}`;
      }
      const key = e.uniqueGuid.toUpperCase();
      if (uniqueSeen.has(key)) {
        return `Duplicate GPT unique partition GUID "${e.uniqueGuid}" — every partition must have its own GUID`;
      }
      uniqueSeen.add(key);
    }
  }
  return null;
}

export function commonProblem(entries: TableEntry[], diskSize: number): string | null {
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    if (e.offset < 0 || e.size <= 0) {
      return `Invalid partition geometry at offset ${e.offset} size ${e.size}`;
    }
    if (e.offset + e.size > diskSize) {
      return `Partition at offset ${e.offset} (size ${e.size}) does not fit on a ${diskSize}-byte target disk`;
    }
    if (i > 0 && e.offset < entries[i - 1].offset + entries[i - 1].size) {
      return `Partition at offset ${e.offset} overlaps the previous partition`;
    }
  }
  return null;
}

export function validateTableEntries(
  entries: TableEntry[],
  scheme: TableScheme,
  diskSize: number
): string | null {
  const common = commonProblem(entries, diskSize);
  if (common) {
    return common;
  }
  return scheme === 'gpt' ? gptProblem(entries, diskSize) : mbrProblem(entries, diskSize);
}

export function resolveTableScheme(
  entries: TableEntry[],
  diskSize: number,
  preferred: TableScheme | 'auto' = 'auto'
): TableScheme {
  if (preferred === 'gpt' || preferred === 'mbr') {
    return preferred;
  }
  return mbrProblem(entries, diskSize) === null ? 'mbr' : 'gpt';
}

/**
 * Build a serializable partition-table plan for the given placements. Entries
 * are sorted by offset (partition tables must be in ascending LBA order).
 * Throws with a descriptive message when the layout cannot be represented.
 */
export function buildRestoreTablePlan(
  placements: PartitionPlacement[],
  diskSize: number,
  opts: RestoreTableOptions = {}
): RestoreTablePlan {
  const raw = [...placements].sort((a, b) => a.offset - b.offset);
  const scheme = resolveTableScheme(
    raw.map((p) => ({ offset: p.offset, size: p.size })),
    diskSize,
    opts.scheme ?? 'auto'
  );

  const firstIndex = raw[0]?.partitionIndex;
  const entries: TableEntry[] = raw.map((p) => {
    const typeGuid =
      scheme !== 'gpt'
        ? undefined
        : opts.typeGuids && opts.typeGuids[p.partitionIndex] !== undefined
          ? opts.typeGuids[p.partitionIndex]
          : GPT_BASIC_DATA_GUID;
    const mbrType =
      scheme === 'mbr' && opts.mbrTypes && opts.mbrTypes[p.partitionIndex] !== undefined
        ? opts.mbrTypes[p.partitionIndex]
        : undefined;
    const uniqueGuid =
      scheme === 'gpt'
        ? (opts.uniqueGuids?.[p.partitionIndex] ??
          derivePartitionGuid(opts.diskGuid, p.partitionIndex, p.offset, p.size))
        : undefined;
    const bootTarget = opts.bootPartition ?? firstIndex;
    return {
      offset: p.offset,
      size: p.size,
      typeGuid,
      ...(uniqueGuid !== undefined ? { uniqueGuid } : {}),
      name: `Partition ${p.partitionIndex}`,
      bootable: scheme === 'mbr' && p.partitionIndex === bootTarget,
      mbrType
    };
  });

  const problem = validateTableEntries(entries, scheme, diskSize);
  if (problem) {
    throw new Error(`Cannot build a ${scheme.toUpperCase()} partition table: ${problem}`);
  }

  return {
    scheme,
    diskSize,
    diskGuid: opts.diskGuid,
    ...(scheme === 'mbr' && opts.diskSignature !== undefined
      ? { diskSignature: opts.diskSignature >>> 0 }
      : {}),
    entries
  };
}