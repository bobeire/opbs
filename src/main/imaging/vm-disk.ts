import * as fs from 'fs';
import * as path from 'path';
import { summarizeImage, type RestoreJobConfig } from './restore-engine';
import {
  alignUp,
  defaultVirtualSizeBytes,
  roundToSector,
  validateVirtualSize,
  virtualDiskFormatFromPath,
  virtualDiskHostProblem,
  type VirtualDiskFormat,
  type VirtualDiskType
} from '../utils/virtual-disk';

/**
 * One-click conversion of a backup image into a bootable VM disk
 * (.vhdx/.vhd), regardless of whether the image came from an OPBS or Macrium
 * container.
 *
 * Unlike a manual restore-to-VHD configuration, the planner discovers every
 * partition, derives an adequate virtual capacity, validates host-FS limits
 * (FAT32's 4 GiB file cap) and emits a complete RestoreJobConfig. The elevated
 * helper (`restore-vhd`) creates the disk at a temporary sibling path and
 * atomically moves it to the requested output on success, so a failed or
 * cancelled conversion does not destroy an existing output file.
 */

export interface VmDiskConvertOptions {
  /** Explicit virtual capacity in bytes. Defaults to a size derived from all image partitions. */
  virtualSize?: number;
  /** Allocation style for the new virtual disk. Defaults to dynamic. */
  type?: VirtualDiskType;
  passphrase?: string;
  /** Replace an existing output file after a successful conversion. Defaults to false. */
  overwrite?: boolean;
  verifyBeforeWrite?: boolean;
  clearFreeSpace?: boolean;
  compressionThreads?: number;
}

export interface VmDiskConvertPlan {
  imagePath: string;
  outputPath: string;
  format: VirtualDiskFormat;
  type: VirtualDiskType;
  virtualSize: number;
  targetPartitions: number[];
  partitions: Array<{
    index: number;
    size: number;
    fsType: string;
    offsetOnDisk: number;
  }>;
  /** Sum of captured partition sizes (not the virtual capacity). */
  totalImageBytes: number;
  overwrite: boolean;
  replacesExisting: boolean;
  warnings: string[];
  config: RestoreJobConfig;
}

function formatBytes(bytes: number): string {
  const gib = bytes / 1024 ** 3;
  if (gib >= 1) return `${gib.toFixed(gib >= 10 ? 1 : 2)} GiB`;
  const mib = bytes / 1024 ** 2;
  return `${mib.toFixed(1)} MiB`;
}

/** Default one-click output path: a sibling of the image with a `.vhdx` extension. */
export function defaultVmDiskOutputPath(imagePath: string): string {
  const resolved = path.resolve(String(imagePath ?? '').trim());
  const ext = path.extname(resolved);
  const base = ext ? resolved.slice(0, -ext.length) : resolved;
  return `${base}.vhdx`;
}

/**
 * Build a complete VM-disk conversion plan/config from an image. Throws
 * descriptive errors for missing files, locked/unreadable images, host-FS
 * limits, existing output without `overwrite`, and invalid sizes.
 */
export function planVmDiskConversion(
  imagePathInput: string,
  outputPathInput: string,
  options: VmDiskConvertOptions = {}
): VmDiskConvertPlan {
  const rawImage = String(imagePathInput ?? '').trim();
  if (!rawImage) throw new Error('Image path is empty.');
  const imagePath = path.resolve(rawImage);
  if (!fs.existsSync(imagePath)) throw new Error(`Image file does not exist: ${imagePath}`);

  const rawOutput = String(outputPathInput ?? '').trim();
  if (!rawOutput) throw new Error('VM disk output path is empty.');
  const outputPath = path.resolve(rawOutput);
  const samePath =
    process.platform === 'win32'
      ? outputPath.toLowerCase() === imagePath.toLowerCase()
      : outputPath === imagePath;
  if (samePath) throw new Error('The VM disk output cannot be the source image file itself.');
  if (!/\.vhdx?$/i.test(outputPath)) {
    throw new Error(`VM disk output must be a .vhd or .vhdx file: ${outputPath}`);
  }

  const outputDir = path.dirname(outputPath);
  let dirStat: fs.Stats | undefined;
  try {
    dirStat = fs.statSync(outputDir);
  } catch {
    dirStat = undefined;
  }
  if (!dirStat || !dirStat.isDirectory()) {
    throw new Error(`VM disk output folder does not exist: ${outputDir}`);
  }

  const outputExists = fs.existsSync(outputPath);
  if (outputExists) {
    let outputStat: fs.Stats | undefined;
    try {
      outputStat = fs.statSync(outputPath);
    } catch {
      outputStat = undefined;
    }
    if (outputStat?.isDirectory()) {
      throw new Error(`VM disk output path is a directory: ${outputPath}`);
    }
    if (!options.overwrite) {
      throw new Error(
        `Output virtual disk already exists: ${outputPath}. Pass overwrite (CLI: --overwrite) to replace it.`
      );
    }
  }

  const summary = summarizeImage(imagePath, options.passphrase);
  if (
    summary.passphraseRequired ||
    (summary.encrypted && !(typeof options.passphrase === 'string' && options.passphrase.trim()))
  ) {
    throw new Error('This image is encrypted; provide the passphrase to convert it to a VM disk.');
  }
  if (!Array.isArray(summary.partitions) || summary.partitions.length === 0) {
    throw new Error('The image contains no partitions to restore into a VM disk.');
  }

  const partitions = summary.partitions.map((p) => ({
    index: p.index,
    size: p.size,
    fsType: p.fsType,
    offsetOnDisk: p.offsetOnDisk
  }));
  const targetPartitions = partitions.map((p) => p.index);
  const minimumSize = defaultVirtualSizeBytes(
    partitions.map((p) => ({ offsetOnDisk: p.offsetOnDisk, size: p.size }))
  );
  if (!(minimumSize > 0)) {
    throw new Error('Could not determine a virtual disk size from the image partitions.');
  }

  let virtualSize = minimumSize;
  if (options.virtualSize !== undefined) {
    if (!Number.isFinite(options.virtualSize) || options.virtualSize <= 0) {
      throw new Error('Virtual disk size must be a positive number of bytes.');
    }
    const requested = alignUp(roundToSector(Math.floor(options.virtualSize)), 1048576);
    if (requested < minimumSize) {
      throw new Error(
        `Virtual disk size ${formatBytes(requested)} is too small for the image; ` +
          `needs at least ${formatBytes(minimumSize)} to hold every partition at its captured offset.`
      );
    }
    virtualSize = requested;
  }

  const format = virtualDiskFormatFromPath(outputPath);
  const sizeProblem = validateVirtualSize(format, virtualSize);
  if (sizeProblem) throw new Error(sizeProblem);

  const rawType = String(options.type ?? 'dynamic').toLowerCase();
  if (rawType !== 'dynamic' && rawType !== 'fixed') {
    throw new Error(`Invalid virtual disk type "${String(options.type)}" (expected dynamic or fixed).`);
  }
  const type = rawType as VirtualDiskType;

  const warnings: string[] = [];
  if (outputExists) {
    warnings.push(
      `An existing file at ${outputPath} will be replaced only after the conversion succeeds.`
    );
  }
  const hostProblem = virtualDiskHostProblem(
    { path: outputPath, virtualSize, format, type },
    virtualSize
  );
  if (hostProblem) throw new Error(hostProblem);

  const config: RestoreJobConfig = {
    imagePath,
    targetVirtualDisk: { path: outputPath, virtualSize, format, type },
    targetPartitions,
    verifyBeforeWrite: options.verifyBeforeWrite !== false,
    clearFreeSpace: options.clearFreeSpace !== false,
    ...(options.passphrase ? { passphrase: options.passphrase } : {}),
    ...(options.compressionThreads !== undefined
      ? { compressionThreads: options.compressionThreads }
      : {}),
    vmDiskConvert: { overwrite: options.overwrite === true }
  };

  return {
    imagePath,
    outputPath,
    format,
    type,
    virtualSize,
    targetPartitions,
    partitions,
    totalImageBytes: partitions.reduce((sum, p) => sum + p.size, 0),
    overwrite: options.overwrite === true,
    replacesExisting: outputExists,
    warnings,
    config
  };
}
