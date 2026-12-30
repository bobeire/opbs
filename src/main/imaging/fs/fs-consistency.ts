import type { PartitionReader } from '../image-browse';
import { partitionReaderForChain } from '../image-browse';
import { baseVolumePath, resolveImageChain } from '../image-format';
import { isExtVolume } from './ext';
import { checkExtConsistency } from './ext-consistency';
import { checkNtfsConsistency, type ConsistencyReport } from './ntfs-consistency';

export { describeConsistency, type ConsistencyIssue, type ConsistencyReport } from './ntfs-consistency';

/**
 * Run the allocation-map consistency checker for whichever filesystem the
 * reader holds. NTFS keeps its existing checker; ext2/3/4 use the ext walker.
 * Anything else returns the NTFS checker's "not an NTFS volume" report so
 * callers can say "not checked" without treating unsupported filesystems as
 * failures.
 */
export function checkFilesystemConsistency(reader: PartitionReader): ConsistencyReport {
  if (isExtVolume(reader)) return checkExtConsistency(reader);
  return checkNtfsConsistency(reader);
}

/**
 * Check one partition of an image file. Builds the reader from the image
 * chain, so verification can answer "is this filesystem consistent?" without
 * restoring anything first.
 *
 * Returns null when the partition cannot be read - callers report that as
 * "not checked", never as "fine".
 */
export function checkImageConsistency(
  imagePath: string,
  partitionIndex: number,
  passphrase?: string
): ConsistencyReport | null {
  try {
    const chain = resolveImageChain(baseVolumePath(imagePath));
    const { reader } = partitionReaderForChain(chain, partitionIndex, passphrase);
    return checkFilesystemConsistency(reader);
  } catch {
    return null;
  }
}
