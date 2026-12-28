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
  if (!block.targetDigest || block.targetDigest.length !== block.imageDigest.length) return true;
  if (mode === 'delta-ntfs' && block.freeInBoth === true) return false;
  return !block.imageDigest.equals(block.targetDigest);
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
