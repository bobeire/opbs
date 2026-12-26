import { execFile } from 'child_process';
import * as path from 'path';
import { loadNative } from './native-loader';
import { windowsPowerShellEnv } from './powershell-env';
import { linuxVolumePathForPartition } from './bitlocker-linux';

const powershellExe = process.env.SystemRoot
  ? path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  : 'powershell.exe';

/**
 * Run a PowerShell snippet asynchronously. PowerShell startup (3-4 s, worse
 * under antivirus) must never block the Electron main process: a sync call
 * here froze the whole UI — and Playwright's click bookkeeping — on every
 * view that enumerates disks.
 */
function runPowerShell(script: string, timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      powershellExe,
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { encoding: 'utf-8', timeout: timeoutMs, windowsHide: true, maxBuffer: 16 * 1024 * 1024, env: windowsPowerShellEnv() },
      (error, stdout) => {
        if (error) reject(error);
        else resolve(String(stdout ?? ''));
      }
    );
  });
}

interface VolumeInfo {
  driveLetter: string | null;
  fsType: string;
  label: string;
  usedSpace: number;
  isSystem?: boolean;
  isBoot?: boolean;
}

/** Shape of the ConvertTo-Json objects emitted by the queryVolumes script below
 *  (JSON.parse output is untrusted, so every field is optional/loose). */
interface PsVolumeRecord {
  PartitionNumber?: number;
  DriveLetter?: string;
  FileSystem?: string;
  Label?: string;
  Used?: number;
  IsSystem?: boolean;
  IsBoot?: boolean;
}

/** Query drive letter / filesystem / label / used space / system-boot flags per partition via PowerShell. */
async function queryVolumes(diskIndex: number): Promise<Map<number, VolumeInfo>> {
  const result = new Map<number, VolumeInfo>();
  try {
    const script =
      `Get-Partition -DiskNumber ${diskIndex} -ErrorAction SilentlyContinue | ForEach-Object { ` +
      `$p=$_; $v = if ($p.DriveLetter) { Get-Volume -DriveLetter $p.DriveLetter -ErrorAction SilentlyContinue } else { $null }; ` +
      `[pscustomobject]@{ PartitionNumber=$p.PartitionNumber; DriveLetter=[string]$p.DriveLetter; ` +
      `FileSystem=if($v){[string]$v.FileSystem}else{''}; Label=if($v){[string]$v.FileSystemLabel}else{''}; ` +
      `Used=if($v -and $v.Size){[int64]($v.Size - $v.SizeRemaining)}else{0}; ` +
      `IsSystem=[bool]$p.IsSystem; IsBoot=[bool]$p.IsBoot } } | ConvertTo-Json -Compress`;
    const out = (await runPowerShell(script, 15_000)).trim();
    if (!out) return result;
    const parsed = JSON.parse(out);
    const arr: PsVolumeRecord[] = Array.isArray(parsed) ? parsed : [parsed];
    for (const item of arr) {
      const pn = Number(item.PartitionNumber);
      if (!Number.isFinite(pn)) continue;
      // PowerShell serializes a letterless partition's [char]0 as a NUL
      // character — a truthy string that would wrongly mark the volume as
      // lettered (and route it through the VSS snapshot path). Normalize it
      // to null along with empty/whitespace values.
      const letter =
        typeof item.DriveLetter === 'string' ? item.DriveLetter.replace(/[^A-Za-z]/g, '').trim() : '';
      result.set(pn, {
        driveLetter: letter || null,
        fsType: item.FileSystem || 'Unknown',
        label: item.Label || '',
        usedSpace: Number(item.Used) || 0,
        isSystem: !!item.IsSystem,
        isBoot: !!item.IsBoot
      });
    }
  } catch {
    // PowerShell unavailable — skip enrichment.
  }
  return result;
}

/** Disk number holding %SystemDrive% (usually C:), or null if unknown. */
export async function querySystemDiskIndex(): Promise<number | null> {
  try {
    const letter = (process.env.SystemDrive || 'C:').replace(':', '');
    const out = (
      await runPowerShell(
        `(Get-Partition -DriveLetter '${letter}' -ErrorAction Stop).DiskNumber | Out-String`,
        10_000
      )
    ).trim();
    const n = Number(out);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

export interface NativePartition {
  diskIndex: number;
  partitionIndex: number;
  offset: number;
  size: number;
  type: number;
  guid?: string;
  diskGuid?: string;
  mbrDiskSignature?: number;
}

export interface NativeDiskInfo {
  index: number;
  model: string;
  size: number;
  serial: string;
}

export interface NativeDiskApi {
  getDisks(): NativeDiskInfo[];
  getPartitions(diskIndex: number): NativePartition[];
  getPhysicalDrivePath(diskIndex: number): string;
  getVolumePath(diskIndex: number, partitionOffset: number): string;
}

/** One node of `lsblk -J` output (fields optional: JSON is untrusted). */
export interface LsblkNode {
  name?: string;
  type?: string;
  size?: number;
  model?: string;
  serial?: string;
  mountpoint?: string | null;
  fstype?: string | null;
  label?: string | null;
  /** Partition start in 512-byte sectors (the START column). */
  start?: number;
  children?: LsblkNode[];
}

/**
 * Map `lsblk -J -b -o NAME,TYPE,SIZE,MODEL,SERIAL,MOUNTPOINT,FSTYPE,LABEL,START`
 * output to the DiskInfo shape the Windows enumerator returns. Disk and
 * partition indexes are 0-based ordinals, matching the Windows convention
 * (partitionIndex is not the kernel device name).
 *
 * Exported for tests: this is the portable half of Linux disk enumeration.
 */
export function parseLsblk(json: unknown): DiskInfo[] {
  const devices = (json as { blockdevices?: LsblkNode[] } | null)?.blockdevices ?? [];
  const disks: DiskInfo[] = [];
  for (const node of devices) {
    if (node.type !== 'disk') continue;
    // Legacy floppy drives (e.g. QEMU/SeaBIOS /dev/fd0 with no media reports
    // a 4 KiB "disk") are never restore targets and would otherwise take disk
    // index 0 ahead of the real disks in lsblk order.
    if (/^(?:\/dev\/)?fd\d+$/.test(node.name ?? '')) continue;
    const diskIndex = disks.length;
    const partitions: PartitionInfo[] = [];
    const walk = (children: LsblkNode[] | undefined): void => {
      for (const child of children ?? []) {
        if (child.type === 'part') {
          const mount = child.mountpoint ?? undefined;
          partitions.push({
            diskIndex,
            partitionIndex: partitions.length,
            offset: (child.start ?? 0) * 512,
            size: child.size ?? 0,
            type: 0,
            devicePath: child.name,
            driveLetter: null,
            ...(mount && mount.startsWith('/') ? { mountPoint: mount } : {}),
            label: child.label ?? '',
            fsType: child.fstype ?? 'Unknown',
            usedSpace: 0,
            isSystem: mount === '/',
            isBoot: mount === '/boot' || mount === '/boot/efi' || mount === '/efi'
          });
        }
        walk(child.children);
      }
    };
    walk(node.children);
    disks.push({
      index: diskIndex,
      model: (node.model ?? '').trim() || node.name || 'Linux disk',
      size: node.size ?? 0,
      serial: (node.serial ?? '').trim(),
      devicePath: node.name,
      partitions
    });
  }
  return disks;
}

/**
 * True when a disk has no partitions in the Linux `lsblk` snapshot. A missing
 * snapshot or unknown disk is "not blank" (false) so callers never overwrite a
 * layout they could not inspect.
 */
export function isDiskBlankInSnapshot(disks: DiskInfo[] | null, diskIndex: number): boolean {
  const disk = disks?.find((entry) => entry.index === diskIndex);
  return disk !== undefined && disk.partitions.length === 0;
}

/** Run lsblk and return its JSON. Linux only. */
function runLsblk(): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      'lsblk',
      ['-J', '-b', '-p', '-o', 'NAME,TYPE,SIZE,MODEL,SERIAL,MOUNTPOINT,FSTYPE,LABEL,START'],
      { encoding: 'utf-8', timeout: 15_000, maxBuffer: 16 * 1024 * 1024 },
      (error, stdout) => {
        if (error) reject(error);
        else resolve(String(stdout ?? ''));
      }
    );
  });
}

export interface DiskInfo {
  index: number;
  model: string;
  size: number;
  serial: string;
  /** Kernel device path (Linux, e.g. /dev/nvme0n1); absent on Windows. */
  devicePath?: string;
  partitions: PartitionInfo[];
}

export interface PartitionInfo {
  diskIndex: number;
  partitionIndex: number;
  offset: number;
  size: number;
  type: number;
  /** Kernel device path (Linux, e.g. /dev/nvme0n1p2); absent on Windows. */
  devicePath?: string;
  driveLetter?: string | null;
  /** Linux mountpoint when mounted (not carried on Windows). */
  mountPoint?: string;
  label?: string;
  fsType?: string;
  usedSpace?: number;
  isSystem?: boolean;
  isBoot?: boolean;
  /** GPT unique partition GUID and disk GUID (Windows, when available). */
  guid?: string;
  diskGuid?: string;
  /** MBR disk signature (Windows, when available). */
  mbrDiskSignature?: number;
}

/**
 * Disk enumeration using the native C++ addon.
 * The native addon uses Windows SetupAPI (no elevation required)
 * for disk detection and volume-based APIs for partition mapping.
 */
export class DiskEnumerator {
  private native: NativeDiskApi;
  /** Last `lsblk` snapshot (Linux only): partitions come from the same read. */
  private linuxSnapshot: DiskInfo[] | null = null;

  constructor(native?: NativeDiskApi) {
    if (native) {
      this.native = native;
      return;
    }

    // Default: load the built native addon
    this.native = loadNative<NativeDiskApi>();
  }

  async getDisks(): Promise<DiskInfo[]> {
    if (process.platform !== 'win32') {
      // No Win32 addon bindings here: ask the kernel through lsblk instead.
      try {
        this.linuxSnapshot = parseLsblk(JSON.parse(await runLsblk()));
        return this.linuxSnapshot;
      } catch (error) {
        console.error('Failed to enumerate disks:', error);
        return [];
      }
    }
    try {
      const disks = this.native.getDisks();

      // Enrich disks concurrently: the PowerShell volume query is the slow
      // part and serializing it per disk multiplied the latency.
      return await Promise.all(
        disks.map(async (disk): Promise<DiskInfo> => {
          const fullDisk: DiskInfo = {
            index: disk.index,
            model: disk.model,
            size: disk.size,
            serial: disk.serial,
            partitions: []
          };

          try {
            fullDisk.partitions = await this.getPartitions(disk.index);
          } catch (error) {
            console.error(`Failed to enumerate partitions for disk ${disk.index}:`, error);
          }

          return fullDisk;
        })
      );
    } catch (error) {
      console.error('Failed to enumerate disks:', error);
      return [];
    }
  }

  async getPartitions(diskIndex: number): Promise<PartitionInfo[]> {
    if (process.platform !== 'win32') {
      if (!this.linuxSnapshot) await this.getDisks();
      return this.linuxSnapshot?.find((disk) => disk.index === diskIndex)?.partitions ?? [];
    }
    try {
      const partitions = this.native.getPartitions(diskIndex);
      const volumes = await queryVolumes(diskIndex);

      return partitions
        // Native enumeration normally rejects these; guard again here so a
        // stale addon cannot surface a bogus "Partition -1" entry. Valid
        // partition indexes are 0-based and therefore never negative.
        .filter((partition) => partition.partitionIndex >= 0)
        .map((partition) => {
          // PartitionNumber is 1-based; partitionIndex is 0-based.
          const vol = volumes.get(partition.partitionIndex + 1);
          return {
            ...partition,
            driveLetter: vol?.driveLetter ?? null,
            label: vol?.label || `Partition ${partition.partitionIndex}`,
            fsType: vol?.fsType || 'Unknown',
            usedSpace: vol?.usedSpace ?? 0,
            isSystem: vol?.isSystem ?? false,
            isBoot: vol?.isBoot ?? false
          };
        });
    } catch (error) {
      console.error(`Failed to enumerate partitions for disk ${diskIndex}:`, error);
      return [];
    }
  }

  /**
   * True when a disk has no partition table at all (RAW/uninitialized).
   * Uses the native call directly so enumeration errors propagate — callers
   * treat a thrown error as "not blank" and never overwrite a table that
   * could not be inspected. The wrapped getPartitions() swallows errors into
   * an empty array, which would be indistinguishable from a blank disk.
   */
  isDiskBlank(diskIndex: number): boolean {
    if (process.platform !== 'win32') {
      // Posix builds have no native getPartitions: use the lsblk snapshot
      // populated by getDisks() (the restore engine always reads disks first).
      return isDiskBlankInSnapshot(this.linuxSnapshot, diskIndex);
    }
    return this.native.getPartitions(diskIndex).length === 0;
  }

  /**
   * Get the physical drive device path, e.g. "\\\\.\\PhysicalDrive0"
   */
  getPhysicalDrivePath(diskIndex: number): string {
    if (process.platform !== 'win32') {
      // POSIX devices are plain paths; lsblk already named them.
      return this.linuxSnapshot?.find((disk) => disk.index === diskIndex)?.devicePath ?? '';
    }
    try {
      return this.native.getPhysicalDrivePath(diskIndex) as string;
    } catch (error) {
      console.error(`Failed to get physical drive path for disk ${diskIndex}:`, error);
      return '';
    }
  }

  /**
   * Get the volume device path (e.g. "\\?\Volume{GUID}\") that backs the
   * partition starting at the given offset on the given disk, or null.
   */
  getVolumePath(diskIndex: number, partitionOffset: number): string | null {
    if (process.platform !== 'win32') {
      const disk = this.linuxSnapshot?.find((entry) => entry.index === diskIndex);
      const partition = disk?.partitions.find((part) => part.offset === partitionOffset);
      // A BitLocker partition resolves to its decrypted /dev/mapper device only
      // while unlocked; null lets the backup path refuse instead of reading
      // ciphertext.
      return linuxVolumePathForPartition(partition);
    }
    try {
      const path = this.native.getVolumePath(diskIndex, partitionOffset) as string;
      return path ? path : null;
    } catch (error) {
      console.error(`Failed to get volume path for disk ${diskIndex}:`, error);
      return null;
    }
  }
}