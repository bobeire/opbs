import { createHash } from 'crypto';

/**
 * Destination-delta restore foundation.
 *
 * A delta restore compares the destination partition with the image before
 * writing, skipping blocks that already match. `exact` preserves exact
 * free-space bytes (final disk is byte-identical to a full restore);
 * `ntfs` additionally skips clusters free in both the image and destination
 * filesystem bitmaps (faster, but stale free-space bytes remain).
 */
export type RestoreDeltaMode = 'full' | 'delta-exact' | 'delta-ntfs';

export function parseRestoreDeltaMode(value: unknown): RestoreDeltaMode {
  const normalized = String(value ?? '').trim().toLowerCase();
  if (normalized === 'delta-exact' || normalized === 'exact') return 'delta-exact';
  if (normalized === 'delta-ntfs' || normalized === 'ntfs') return 'delta-ntfs';
  return 'full';
}

export interface DeltaBlockComparison {
  /** Digest of the uncompressed image block. */
  imageDigest: Buffer;
  /** Digest of the current destination block, or null if the destination has no block there. */
  targetDigest: Buffer | null;
  /** True when the block is marked free in both filesystems (only used for delta-ntfs). */
  freeInBoth?: boolean;
}

/** Whether a block must be written in the requested restore mode. */
export function shouldWriteBlock(mode: RestoreDeltaMode, block: DeltaBlockComparison): boolean {
  if (mode === 'full') return true;
  if (mode === 'delta-ntfs' && block.freeInBoth === true) return false;
  if (!block.targetDigest || block.targetDigest.length !== block.imageDigest.length) return true;
  return !block.imageDigest.equals(block.targetDigest);
}

/** Minimal NTFS $Bitmap view (see `readNtfsBitmap` in fs/ntfs.ts). */
export interface NtfsBitmapView {
  clusterSize: number;
  /** Number of clusters covered by the $Bitmap (its logical size in bits). */
  totalClusters: number;
  /** Raw bit map: bit N set = cluster N allocated. */
  bitmapBytes: Buffer;
}

/** True when cluster `cluster` is within the bitmap and its allocation bit is clear. */
export function isNtfsClusterFree(view: NtfsBitmapView, cluster: number): boolean {
  if (!Number.isInteger(cluster) || cluster < 0 || cluster >= view.totalClusters) return false;
  const byte = view.bitmapBytes[cluster >> 3];
  if (byte === undefined) return false;
  return (byte & (1 << (cluster & 7))) === 0;
}

/**
 * True when every cluster overlapping `[offset, offset + length)` is marked
 * free in the allocation bitmap. A range touching any allocated cluster, a
 * non-positive length, or clusters outside the bitmap is not free (fail-safe:
 * the caller writes it).
 */
export function isNtfsRangeFree(view: NtfsBitmapView, offset: number, length: number): boolean {
  if (view.clusterSize <= 0 || length <= 0 || offset < 0) return false;
  const firstCluster = Math.floor(offset / view.clusterSize);
  const lastCluster = Math.floor((offset + length - 1) / view.clusterSize);
  for (let cluster = firstCluster; cluster <= lastCluster; cluster++) {
    if (!isNtfsClusterFree(view, cluster)) return false;
  }
  return true;
}

/**
 * True when the byte range is free in both the image's and the target's NTFS
 * allocation maps. Missing bitmaps (non-NTFS volumes or unreadable metadata)
 * always return false so callers fall back to a byte comparison/write.
 */
export function isBlockFreeInBothNtfs(
  image: NtfsBitmapView | null | undefined,
  target: NtfsBitmapView | null | undefined,
  offset: number,
  length: number
): boolean {
  if (!image || !target) return false;
  return isNtfsRangeFree(image, offset, length) && isNtfsRangeFree(target, offset, length);
}

export interface DeltaDecisionSummary {
  mode: RestoreDeltaMode;
  totalBlocks: number;
  writtenBlocks: number;
  skippedBlocks: number;
}

/** Build a summary from per-block write decisions (diagnostics and tests). */
export function summarizeDeltaDecisions(mode: RestoreDeltaMode, decisions: boolean[]): DeltaDecisionSummary {
  const writtenBlocks = decisions.filter(Boolean).length;
  return {
    mode,
    totalBlocks: decisions.length,
    writtenBlocks,
    skippedBlocks: decisions.length - writtenBlocks
  };
}

/** SHA-256 digest for a raw (uncompressed) block. */
export function blockDigest(block: Buffer): Buffer {
  return createHash('sha256').update(block).digest();
}

/** Compare an image block with the current destination block for delta restore. */
export function compareDeltaBlock(
  imageBlock: Buffer,
  targetBlock: Buffer | null,
  freeInBoth = false
): DeltaBlockComparison {
  return {
    imageDigest: blockDigest(imageBlock),
    targetDigest: targetBlock ? blockDigest(targetBlock) : null,
    freeInBoth
  };
}
