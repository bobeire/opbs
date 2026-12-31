import * as fs from 'fs';
import * as path from 'path';
import { PartitionReader, partitionReaderForChain } from '../image-browse';
import { baseVolumePath, resolveImageChain } from '../image-format';
import { GPT_EFI_SYSTEM_GUID } from '../partition-table';
import { logger } from '../../utils/logger';
import { parseBootSector, readFileRecords, buildTree, readFileData, readStreamData, readDirectoryIndex, forEachNtfsFileChunk, EfsEncryptedError, NtfsFile, NtfsLayout, NtfsNode } from './ntfs';
import { parseFat32BootSector, listFat32Directory, readFileData as readFat32FileData, forEachFat32FileChunk, Fat32Layout, Fat32Entry, detectFatType } from './fat32';
import { parseExfatBootSector, listExfatDirectory, readExfatFileData, forEachExfatFileChunk, detectExfat, ExfatLayout, ExfatEntry } from './exfat';
import { EXT_ROOT_INODE, ExtDirRecord, ExtInode, ExtLayout, forEachExtFileChunk, isExtVolume, parseExtSuperblock, readExtDirectoryEntries, readExtFileData, readExtInode } from './ext';
import { isLvmLvReadable, isLvmPv, openLvmLvReader, readLvmVolumeGroup } from './lvm';
import { detectLuksVersion, openLuksVolume } from './luks';
import {
  BtrfsDirEntry,
  BtrfsInode,
  BtrfsVolume,
  forEachBtrfsFileChunk,
  isBtrfsVolume,
  parseBtrfsVolume,
  readBtrfsDirectory,
  readBtrfsFileData,
  readBtrfsInode
} from './btrfs';
import {
  HFSX_SIGNATURE,
  HfsPlusEntry,
  HfsPlusVolume,
  forEachHfsPlusFileChunk,
  isHfsPlusVolume,
  listHfsPlusDirectory,
  parseHfsPlusVolume,
  readHfsPlusFileData
} from './hfsplus';
import {
  XfsDirEntry,
  XfsInode,
  XfsSuperblock,
  forEachXfsFileChunk,
  isXfsVolume,
  parseXfsSuperblock,
  readXfsDirectory,
  readXfsFileData,
  readXfsInode
} from './xfs';
import { detectMacriumFormat, readMacriumImage, openMacriumPartitionReader, MacriumUnsupportedError, MacriumPasswordError, MacriumUnlock } from '../mrimg';

/**
 * High-level file browsing/extraction over a backup image (OPBS `.opbs` chain
 * or a Macrium Reflect `.mrimgx`).
 *
 * Supports NTFS, FAT32, exFAT and ext2/3/4 filesystems. The filesystem is
 * auto-detected from the boot sector / superblock.
 */

/** Generic browse node returned by listDirectory — works for all filesystems. */
export interface BrowseNode {
  name: string;
  isDirectory: boolean;
  size: number;
  modified?: number;
  /** Internal identifier — MFT record number for NTFS, start cluster for FAT. */
  id: number;
  /** Parent's internal identifier. */
  parentId: number;
  /** True for EFS-encrypted files (NTFS only); extraction then needs a local key. */
  isEncrypted?: boolean;
}

export interface NtfsBrowseSession {
  filesystem: 'ntfs';
  imagePath: string;
  chain: string[];
  partitionIndex: number;
  reader: PartitionReader;
  layout: NtfsLayout;
  records: Map<number, NtfsFile>;
  children: Map<number, NtfsNode[]>;
  rootId: number;
}

export interface Fat32BrowseSession {
  filesystem: 'fat32';
  imagePath: string;
  chain: string[];
  partitionIndex: number;
  reader: PartitionReader;
  layout: Fat32Layout;
  /** Cached directory listings keyed by start cluster. */
  directories: Map<number, Fat32Entry[]>;
  rootCluster: number;
}

export interface ExfatBrowseSession {
  filesystem: 'exfat';
  imagePath: string;
  chain: string[];
  partitionIndex: number;
  reader: PartitionReader;
  layout: ExfatLayout;
  /** Cached directory listings keyed by start cluster. */
  directories: Map<number, ExfatEntry[]>;
  rootCluster: number;
}

export interface ExtBrowseSession {
  filesystem: 'ext';
  imagePath: string;
  chain: string[];
  partitionIndex: number;
  reader: PartitionReader;
  layout: ExtLayout;
  /** Cached inode metadata keyed by inode number. */
  inodes: Map<number, ExtInode>;
  /** Cached directory entries keyed by directory inode number. */
  directories: Map<number, ExtDirRecord[]>;
  rootInode: number;
}

export interface XfsBrowseSession {
  filesystem: 'xfs';
  imagePath: string;
  chain: string[];
  partitionIndex: number;
  reader: PartitionReader;
  superblock: XfsSuperblock;
  /** Cached inodes keyed by inode number. */
  inodes: Map<number, XfsInode>;
  /** Cached directory entries keyed by directory inode number. */
  directories: Map<number, XfsDirEntry[]>;
  rootInode: number;
}

export interface BtrfsBrowseSession {
  filesystem: 'btrfs';
  imagePath: string;
  chain: string[];
  partitionIndex: number;
  reader: PartitionReader;
  volume: BtrfsVolume;
  /** Cached inodes keyed by inode number. */
  inodes: Map<number, BtrfsInode>;
  /** Cached directory entries keyed by directory inode number. */
  directories: Map<number, BtrfsDirEntry[]>;
  rootInode: number;
}

export interface HfsplusBrowseSession {
  filesystem: 'hfsplus';
  imagePath: string;
  chain: string[];
  partitionIndex: number;
  reader: PartitionReader;
  volume: HfsPlusVolume;
  /** Cached directory listings keyed by folder CNID. */
  directories: Map<number, HfsPlusEntry[]>;
  rootId: number;
}

export type BrowseSession =
  | NtfsBrowseSession
  | Fat32BrowseSession
  | ExfatBrowseSession
  | ExtBrowseSession
  | XfsBrowseSession
  | BtrfsBrowseSession
  | HfsplusBrowseSession;

/**
 * The `.opbs` reader wants a raw passphrase; a Macrium unlock can also be
 * already-derived key material, which only the Macrium reader understands.
 */
function opbsPassphrase(unlock?: MacriumUnlock): string | undefined {
  return typeof unlock === 'string' ? unlock : undefined;
}

/**
 * Synthetic partition indexes for LVM logical volumes: a logical volume in a
 * volume group on partition P at slot N is addressed as
 * LVM_LV_INDEX_BASE + P * LVM_LV_INDEX_STRIDE + N, where slot N is the index
 * in the list of visible logical volumes returned by listLvmBrowsePartitions.
 * Real partition indexes are tiny, so the ranges cannot collide.
 */
export const LVM_LV_INDEX_BASE = 1_000_000;
const LVM_LV_INDEX_STRIDE = 1000;

export function lvmLvPartitionIndex(pvPartitionIndex: number, slot: number): number {
  return LVM_LV_INDEX_BASE + pvPartitionIndex * LVM_LV_INDEX_STRIDE + slot;
}

export function isLvmLvPartitionIndex(partitionIndex: number): boolean {
  return Number.isInteger(partitionIndex) && partitionIndex >= LVM_LV_INDEX_BASE;
}

/** Reader for one real partition of a `.opbs` chain or Macrium image. */
function rawImagePartitionReader(
  imagePath: string,
  partitionIndex: number,
  passphrase?: MacriumUnlock
): PartitionReader {
  // Normalise a multi-volume path (`.001`, `.002`, ...) to the base image so
  // chain resolution and volume mapping start from volume 0.
  const format = detectMacriumFormat(imagePath);
  if (format) {
    const info = readMacriumImage(imagePath, passphrase);
    return openMacriumPartitionReader(info, partitionIndex);
  }
  const basePath = baseVolumePath(imagePath);
  const chain = resolveImageChain(basePath);
  return partitionReaderForChain(chain, partitionIndex, opbsPassphrase(passphrase)).reader;
}

/**
 * Unwrap a LUKS1/LUKS2 container in memory. Readers that are not LUKS pass
 * through unchanged; a locked or wrongly-keyed volume fails with a message
 * that tells the user what to do.
 */
function unlockLuksIfPresent(reader: PartitionReader, luksPassphrase?: string, where = 'this partition'): PartitionReader {
  const version = detectLuksVersion(reader);
  if (version === null) return reader;
  if (!luksPassphrase) {
    throw new Error(`Cannot browse ${where}: it is LUKS${version}-encrypted. Enter the LUKS passphrase to unlock it.`);
  }
  return openLuksVolume(reader, luksPassphrase).reader;
}

/**
 * Reader for a real partition or an LVM logical volume (synthetic index),
 * before any LUKS unwrapping. The physical volume backing an LVM synthetic
 * index may itself be a LUKS container (LVM on LUKS), so it is unwrapped here
 * with `luksPassphrase` before the LVM metadata is parsed.
 */
function basePartitionReader(
  imagePath: string,
  partitionIndex: number,
  passphrase?: MacriumUnlock,
  luksPassphrase?: string
): PartitionReader {
  if (!isLvmLvPartitionIndex(partitionIndex)) {
    return rawImagePartitionReader(imagePath, partitionIndex, passphrase);
  }
  const encoded = partitionIndex - LVM_LV_INDEX_BASE;
  const pvPartitionIndex = Math.floor(encoded / LVM_LV_INDEX_STRIDE);
  const slot = encoded % LVM_LV_INDEX_STRIDE;
  const rawPvReader = rawImagePartitionReader(imagePath, pvPartitionIndex, passphrase);
  const pvReader = unlockLuksIfPresent(rawPvReader, luksPassphrase, `partition ${pvPartitionIndex}`);
  const { pvUuid, vg } = readLvmVolumeGroup(pvReader);
  const visible = vg.lvs.filter((lv) => lv.visible);
  const lv = visible[slot];
  if (!lv) throw new Error(`This LVM physical volume has no logical volume at index ${slot}`);
  return openLvmLvReader(pvReader, pvUuid, vg, lv);
}

/** Reader for a real partition or LVM logical volume, with LUKS unwrapped. */
function imagePartitionReader(
  imagePath: string,
  partitionIndex: number,
  passphrase?: MacriumUnlock,
  luksPassphrase?: string
): PartitionReader {
  const reader = basePartitionReader(imagePath, partitionIndex, passphrase, luksPassphrase);
  return unlockLuksIfPresent(reader, luksPassphrase, `partition ${partitionIndex}`);
}

/** Open a browse session for a partition (or LVM logical volume) in an image. */
export function openBrowse(
  imagePath: string,
  partitionIndex: number,
  passphrase?: MacriumUnlock,
  luksPassphrase?: string
): BrowseSession {
  return openBrowseFromReader(
    imagePath,
    partitionIndex,
    imagePartitionReader(imagePath, partitionIndex, passphrase, luksPassphrase)
  );
}

/**
 * Open a browse session over an already-built `PartitionReader`.
 * Auto-detects the filesystem from the boot sector / superblock.
 */
export function openBrowseFromReader(
  imagePath: string,
  partitionIndex: number,
  reader: PartitionReader
): BrowseSession {
  const bpb = reader.read(0, 512);
  // Check the NTFS OEM id FIRST. NTFS's extended BPB reuses bytes at 0x24
  // (physical drive number — typically 0x80 on real volumes) that satisfy
  // detectFatType()'s FAT32 heuristic (rootEntryCount === 0 &&
  // sectorsPerFat16 === 0 && sectorsPerFat32 > 0). The FAT32 parser then
  // walks garbage offsets and silently returns an empty listing instead of
  // throwing. detectPartitionFilesystem() already checks NTFS first for
  // exactly this reason.
  const oem = bpb.toString('ascii', 3, 11);
  if (oem === '-FVE-FS-') {
    throw new Error(
      `Cannot browse partition ${partitionIndex}: it is BitLocker-encrypted. Unlock it first ` +
        `(Windows: Disk Tools; Linux: cryptsetup open --type bitlk).`
    );
  }
  const luksVersion = detectLuksVersion(reader);
  if (luksVersion !== null) {
    throw new Error(
      `Cannot browse partition ${partitionIndex}: it is LUKS${luksVersion}-encrypted. Enter the LUKS passphrase to unlock it.`
    );
  }
  if (oem === 'NTFS    ') {
    return openNtfsBrowse(imagePath, partitionIndex, reader);
  }
  const fatType = detectFatType(bpb);
  if (fatType === 'FAT32') {
    return openFat32Browse(imagePath, partitionIndex, reader);
  }
  if (detectExfat(bpb)) {
    return openExfatBrowse(imagePath, partitionIndex, reader);
  }
  if (isBtrfsVolume(reader)) {
    return openBtrfsBrowse(imagePath, partitionIndex, reader);
  }
  if (isHfsPlusVolume(reader)) {
    return openHfsPlusBrowse(imagePath, partitionIndex, reader);
  }
  if (isXfsVolume(reader)) {
    return openXfsBrowse(imagePath, partitionIndex, reader);
  }
  if (isExtVolume(reader)) {
    return openExtBrowse(imagePath, partitionIndex, reader);
  }
  // Default: NTFS (throws with a clear error on unrecognised filesystems).
  return openNtfsBrowse(imagePath, partitionIndex, reader);
}

function openNtfsBrowse(
  imagePath: string,
  partitionIndex: number,
  reader: PartitionReader
): NtfsBrowseSession {
  const layout = parseBootSector(reader);
  const fileRecords = readFileRecords(reader, layout);
  const records = new Map<number, NtfsFile>();
  for (const rec of fileRecords) {
    records.set(rec.recordNumber, rec);
  }
  const children = buildTree(fileRecords);
  logger.info(
    `openNtfsBrowse: partition ${partitionIndex} loaded ${records.size} MFT records ` +
      `(root ${records.has(5) ? 'present' : 'MISSING'})`
  );
  if (!records.has(5)) {
    throw new Error(
      `Cannot browse partition ${partitionIndex}: the NTFS root directory record could not be read ` +
        `(${records.size} MFT records loaded). See the Logs page for details.`
    );
  }
  return { filesystem: 'ntfs', imagePath, chain: [imagePath], partitionIndex, reader, layout, records, children, rootId: 5 };
}

function openFat32Browse(
  imagePath: string,
  partitionIndex: number,
  reader: PartitionReader
): Fat32BrowseSession {
  const layout = parseFat32BootSector(reader);
  const directories = new Map<number, Fat32Entry[]>();
  // Pre-cache the root directory.
  directories.set(layout.rootDirCluster, listFat32Directory(reader, layout, layout.rootDirCluster));
  return { filesystem: 'fat32', imagePath, chain: [imagePath], partitionIndex, reader, layout, directories, rootCluster: layout.rootDirCluster };
}

function openExfatBrowse(
  imagePath: string,
  partitionIndex: number,
  reader: PartitionReader
): ExfatBrowseSession {
  const layout = parseExfatBootSector(reader);
  const directories = new Map<number, ExfatEntry[]>();
  // Pre-cache the root directory.
  directories.set(layout.rootDirCluster, listExfatDirectory(reader, layout, layout.rootDirCluster));
  return { filesystem: 'exfat', imagePath, chain: [imagePath], partitionIndex, reader, layout, directories, rootCluster: layout.rootDirCluster };
}

function openHfsPlusBrowse(
  imagePath: string,
  partitionIndex: number,
  reader: PartitionReader
): HfsplusBrowseSession {
  const volume = parseHfsPlusVolume(reader);
  return {
    filesystem: 'hfsplus',
    imagePath,
    chain: [imagePath],
    partitionIndex,
    reader,
    volume,
    directories: new Map(),
    rootId: volume.rootEntry.cnid
  };
}

function getHfsPlusDirectory(session: HfsplusBrowseSession, dirId: number): HfsPlusEntry[] {
  const cached = session.directories.get(dirId);
  if (cached) return cached;
  const entries = listHfsPlusDirectory(session.volume, dirId).filter((entry) => !entry.name.includes('\u0000'));
  session.directories.set(dirId, entries);
  return entries;
}

function openBtrfsBrowse(
  imagePath: string,
  partitionIndex: number,
  reader: PartitionReader
): BtrfsBrowseSession {
  const volume = parseBtrfsVolume(reader);
  const session: BtrfsBrowseSession = {
    filesystem: 'btrfs',
    imagePath,
    chain: [imagePath],
    partitionIndex,
    reader,
    volume,
    inodes: new Map(),
    directories: new Map(),
    rootInode: volume.rootInode
  };
  const root = getBtrfsInode(session, session.rootInode);
  if (root.kind !== 'dir') {
    throw new Error(`Cannot browse partition ${partitionIndex}: the Btrfs root inode is not a directory`);
  }
  return session;
}

function getBtrfsInode(session: BtrfsBrowseSession, ino: number): BtrfsInode {
  const cached = session.inodes.get(ino);
  if (cached) return cached;
  const inode = readBtrfsInode(session.volume, ino);
  session.inodes.set(ino, inode);
  return inode;
}

function getBtrfsDirectoryEntries(session: BtrfsBrowseSession, dirInode: BtrfsInode): BtrfsDirEntry[] {
  const cached = session.directories.get(dirInode.ino);
  if (cached) return cached;
  const entries = readBtrfsDirectory(session.volume, dirInode);
  session.directories.set(dirInode.ino, entries);
  return entries;
}

function openXfsBrowse(
  imagePath: string,
  partitionIndex: number,
  reader: PartitionReader
): XfsBrowseSession {
  const superblock = parseXfsSuperblock(reader);
  const session: XfsBrowseSession = {
    filesystem: 'xfs',
    imagePath,
    chain: [imagePath],
    partitionIndex,
    reader,
    superblock,
    inodes: new Map(),
    directories: new Map(),
    rootInode: superblock.rootino
  };
  const root = getXfsInode(session, session.rootInode);
  if (root.kind !== 'dir') {
    throw new Error(`Cannot browse partition ${partitionIndex}: the XFS root inode is not a directory`);
  }
  return session;
}

function getXfsInode(session: XfsBrowseSession, ino: number): XfsInode {
  const cached = session.inodes.get(ino);
  if (cached) return cached;
  const inode = readXfsInode(session.reader, session.superblock, ino);
  session.inodes.set(ino, inode);
  return inode;
}

function getXfsDirectoryEntries(session: XfsBrowseSession, inode: XfsInode): XfsDirEntry[] {
  const cached = session.directories.get(inode.ino);
  if (cached) return cached;
  const entries = readXfsDirectory(session.reader, session.superblock, inode);
  session.directories.set(inode.ino, entries);
  return entries;
}

function openExtBrowse(
  imagePath: string,
  partitionIndex: number,
  reader: PartitionReader
): ExtBrowseSession {
  const layout = parseExtSuperblock(reader);
  const session: ExtBrowseSession = {
    filesystem: 'ext',
    imagePath,
    chain: [imagePath],
    partitionIndex,
    reader,
    layout,
    inodes: new Map(),
    directories: new Map(),
    rootInode: EXT_ROOT_INODE
  };
  const root = getExtInode(session, session.rootInode);
  if (root.kind !== 'dir') {
    throw new Error(`Cannot browse partition ${partitionIndex}: the ext root inode is not a directory`);
  }
  return session;
}

function getExtInode(session: ExtBrowseSession, inodeNumber: number): ExtInode {
  const cached = session.inodes.get(inodeNumber);
  if (cached) return cached;
  const inode = readExtInode(session.reader, session.layout, inodeNumber);
  session.inodes.set(inodeNumber, inode);
  return inode;
}

function getExtDirectoryEntries(session: ExtBrowseSession, dirInode: ExtInode): ExtDirRecord[] {
  const cached = session.directories.get(dirInode.inodeNumber);
  if (cached) return cached;
  const entries = readExtDirectoryEntries(session.reader, session.layout, dirInode);
  session.directories.set(dirInode.inodeNumber, entries);
  return entries;
}

/**
 * Open a browse session for whatever image flavor the path holds: a `.opbs`
 * image chain, a `.mrimgx` Reflect X image, or a `.mrimg` Reflect 7/8 image.
 */
export function openAnyBrowse(
  imagePath: string,
  partitionIndex: number,
  passphrase?: MacriumUnlock,
  luksPassphrase?: string
): BrowseSession {
  return openBrowseFromReader(
    imagePath,
    partitionIndex,
    imagePartitionReader(imagePath, partitionIndex, passphrase, luksPassphrase)
  );
}

/**
 * Detect a partition's filesystem type by reading just its boot sector.
 * Cheap relative to a full browse-session parse. Returns the filesystem name
 * and whether the built-in browser can read it (NTFS or FAT32).
 */
/**
 * A filesystem OEM id is a short printable identifier ("NTFS    ", "MSDOS5.0").
 * Anything else is bytes that happen to sit where an OEM id would be, and
 * rendering them as a name produces mojibake. Returns null when the bytes are
 * not a plausible identifier.
 */
export function sanitizeOemId(raw: string): string | null {
  const trimmed = (raw ?? '').replace(/\0+$/, '').trim();
  if (trimmed.length === 0 || trimmed.length > 11) return null;
  return /^[A-Za-z0-9 ._-]+$/.test(trimmed) ? trimmed : null;
}

export interface FilesystemDetection {
  fsType: string;
  browsable: boolean;
  reason?: string;
  /** LUKS version wrapping this volume (even when already unlocked). */
  luks?: 1 | 2;
}

/**
 * Filesystem detection over an already-open partition/logical-volume reader.
 * When the reader starts with a LUKS header the volume is detected as LUKS1 /
 * LUKS2; if `luksPassphrase` is supplied the container is unlocked in memory
 * and the filesystem inside it is reported instead (with `luks` set).
 */
function detectFilesystemOnReader(reader: PartitionReader, luksPassphrase?: string): FilesystemDetection {
  if (reader.size === 0) return { fsType: 'Empty', browsable: false };
  const luksVersion = detectLuksVersion(reader);
  if (luksVersion !== null) {
    const fsType = luksVersion === 1 ? 'LUKS1' : 'LUKS2';
    if (!luksPassphrase) {
      return {
        fsType,
        browsable: false,
        luks: luksVersion,
        reason: `The partition is LUKS${luksVersion}-encrypted. Enter the LUKS passphrase to unlock it.`
      };
    }
    try {
      const opened = openLuksVolume(reader, luksPassphrase);
      if (detectLuksVersion(opened.reader) !== null) {
        return {
          fsType,
          browsable: false,
          luks: luksVersion,
          reason: 'Nested LUKS volumes are not supported.'
        };
      }
      const inner = detectFilesystemOnReader(opened.reader);
      return { ...inner, luks: luksVersion };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        fsType,
        browsable: false,
        luks: luksVersion,
        reason: `The LUKS${luksVersion} volume could not be unlocked: ${message.replace(/^LUKS: /, '')}`
      };
    }
  }
  const bpb = reader.read(0, 512);
  const oem = bpb.toString('ascii', 3, 11);
  if (oem === '-FVE-FS-') {
    // BitLocker: the boot sector is Microsoft's FVE header, not a filesystem.
    return {
      fsType: 'BitLocker',
      browsable: false,
      reason:
        'The partition is BitLocker-encrypted. Unlock it first (Windows: Disk Tools; Linux: cryptsetup open --type bitlk).'
    };
  }
  if (oem === 'NTFS    ') return { fsType: 'NTFS', browsable: true };
  const fatType = detectFatType(bpb);
  if (fatType === 'FAT32') return { fsType: 'FAT32', browsable: true };
  if (fatType === 'FAT16') return { fsType: 'FAT16', browsable: false };
  if (fatType === 'FAT12') return { fsType: 'FAT12', browsable: false };
  if (detectExfat(bpb)) return { fsType: 'exFAT', browsable: true };
  if (isBtrfsVolume(reader)) {
    try {
      parseBtrfsVolume(reader);
      return { fsType: 'Btrfs', browsable: true };
    } catch (e) {
      return { fsType: 'Btrfs', browsable: false, reason: e instanceof Error ? e.message : String(e) };
    }
  }
  if (isHfsPlusVolume(reader)) {
    const signature = reader.read(1024, 2).readUInt16BE(0);
    const fsType = signature === HFSX_SIGNATURE ? 'HFSX' : 'HFS+';
    try {
      parseHfsPlusVolume(reader);
      return { fsType, browsable: true };
    } catch (e) {
      return { fsType, browsable: false, reason: e instanceof Error ? e.message : String(e) };
    }
  }
  if (isXfsVolume(reader)) {
    try {
      parseXfsSuperblock(reader);
      return { fsType: 'XFS', browsable: true };
    } catch (e) {
      return { fsType: 'XFS', browsable: false, reason: e instanceof Error ? e.message : String(e) };
    }
  }
  if (isExtVolume(reader)) {
    try {
      return { fsType: parseExtSuperblock(reader).version, browsable: true };
    } catch (e) {
      return { fsType: 'ext', browsable: false, reason: e instanceof Error ? e.message : String(e) };
    }
  }
  if (isLvmPv(reader)) {
    return {
      fsType: 'LVM2 PV',
      browsable: false,
      reason: 'LVM2 physical volume. Its logical volumes are listed separately as partitions when they are readable.'
    };
  }
  // Not every partition has a filesystem. A Microsoft Reserved partition (or
  // any raw/reserved region) has no boot sector, so bytes 3..10 are just
  // whatever the partition table left there - printing them as an OEM id
  // produced "(??????PcFP)" on a real machine (field report 2026-11-03).
  // Only accept a plausible identifier.
  return { fsType: sanitizeOemId(oem) ?? 'None', browsable: false };
}

export function detectPartitionFilesystem(
  imagePath: string,
  partitionIndex: number,
  passphrase?: MacriumUnlock,
  luksPassphrase?: string
): FilesystemDetection {
  try {
    // basePartitionReader leaves LUKS locked containers wrapped so detection
    // can report LUKS1/LUKS2 (with a reason) instead of throwing.
    const reader = basePartitionReader(imagePath, partitionIndex, passphrase, luksPassphrase);
    if (reader.size === 0) return { fsType: 'Empty', browsable: false };
    const result = detectFilesystemOnReader(reader, luksPassphrase);
    logger.info(
      `detectPartitionFilesystem: partition ${partitionIndex} size=${reader.size} fsType=${result.fsType} browsable=${result.browsable}` +
        (result.luks ? ` luks=${result.luks}` : '')
    );
    return result;
  } catch (e) {
    if (e instanceof MacriumPasswordError) {
      // Wrong/missing passphrase for a password-protected Macrium image: keep
      // the exact reason so the UI can prompt for the passphrase.
      logger.info(`detectPartitionFilesystem: partition ${partitionIndex} locked: ${e.message}`);
      return { fsType: 'Encrypted', browsable: false, reason: e.message };
    }
    if (e instanceof MacriumUnsupportedError) {
      // A recognised-but-refused container (encrypted/split/delta): keep the
      // exact verdict instead of collapsing it into "Unknown", so callers can
      // explain why the partition cannot be browsed.
      logger.info(`detectPartitionFilesystem: partition ${partitionIndex} unsupported: ${e.message}`);
      return { fsType: 'Unsupported', browsable: false, reason: e.message };
    }
    if (isLvmLvPartitionIndex(partitionIndex)) {
      const reason = e instanceof Error ? e.message : String(e);
      logger.info(`detectPartitionFilesystem: LVM logical volume ${partitionIndex}: ${reason}`);
      return { fsType: 'LVM LV', browsable: false, reason };
    }
    logger.warn(`detectPartitionFilesystem: partition ${partitionIndex} failed: ${e instanceof Error ? e.message : e}`);
    return { fsType: 'Unknown', browsable: false };
  }
}

export interface LvmBrowsePartition {
  partitionIndex: number;
  size: number;
  offsetOnDisk: number;
  blockCount: number;
  fsType: string;
  browsable: boolean;
  reason?: string;
  label: string;
  /** LUKS version wrapping this logical volume (locked or unlocked). */
  luks?: 1 | 2;
}

/**
 * Enumerate the visible logical volumes of an LVM2 physical volume partition
 * as synthetic browse partitions. Readable linear LVs get the filesystem
 * detected through their mapped reader; unsupported ones stay listed with a
 * reason so the UI can explain why they cannot be opened. The PV itself may be
 * a LUKS container (LVM on LUKS) and an LV may be one too (LUKS on LVM); both
 * are unwrapped in memory with `luksPassphrase`.
 */
export function listLvmBrowsePartitions(
  imagePath: string,
  pvPartitionIndex: number,
  passphrase?: MacriumUnlock,
  luksPassphrase?: string
): LvmBrowsePartition[] {
  const rawPvReader = rawImagePartitionReader(imagePath, pvPartitionIndex, passphrase);
  const pvReader = unlockLuksIfPresent(rawPvReader, luksPassphrase, `partition ${pvPartitionIndex}`);
  const { pvUuid, vg } = readLvmVolumeGroup(pvReader);
  const out: LvmBrowsePartition[] = [];
  const visible = vg.lvs.filter((lv) => lv.visible);
  visible.forEach((lv, slot) => {
    const base = {
      partitionIndex: lvmLvPartitionIndex(pvPartitionIndex, slot),
      size: lv.sizeBytes,
      offsetOnDisk: 0,
      blockCount: Math.ceil(lv.sizeBytes / 512),
      label: `${vg.name}/${lv.name}`
    };
    const readable = isLvmLvReadable(vg, lv, pvUuid, pvReader.size);
    if (!readable.readable) {
      out.push({ ...base, fsType: 'LVM LV', browsable: false, reason: readable.reason ?? 'unsupported logical volume layout' });
      return;
    }
    try {
      const lvReader = openLvmLvReader(pvReader, pvUuid, vg, lv);
      const det = detectFilesystemOnReader(lvReader, luksPassphrase);
      out.push({
        ...base,
        fsType: det.fsType,
        browsable: det.browsable,
        ...(det.luks ? { luks: det.luks } : {}),
        ...(det.browsable ? {} : { reason: det.reason ?? `Logical volume contains ${det.fsType}, which is not browsable` })
      });
    } catch (e) {
      out.push({
        ...base,
        fsType: 'LVM LV',
        browsable: false,
        reason: e instanceof Error ? e.message : String(e)
      });
    }
  });
  return out;
}

/**
 * Probe whether an image partition is an EFI System Partition: a FAT32 volume
 * whose root contains the spec-required `\EFI` directory. Reads only the boot
 * sector plus the root directory cluster — cheap enough to run while planning
 * a restore. Never throws; failures (encrypted image without a key, corrupt
 * data) mean "not an ESP".
 */
export function probeEspPartition(imagePath: string, partitionIndex: number, passphrase?: MacriumUnlock): boolean {
  try {
    const { fsType } = detectPartitionFilesystem(imagePath, partitionIndex, passphrase);
    if (fsType !== 'FAT32') {
      return false;
    }
    const session = openAnyBrowse(imagePath, partitionIndex, passphrase);
    if (session.filesystem !== 'fat32') {
      return false;
    }
    return listDirectory(session, '').some((n) => n.isDirectory && n.name.toUpperCase() === 'EFI');
  } catch (e) {
    logger.warn(`probeEspPartition: partition ${partitionIndex} failed: ${e instanceof Error ? e.message : e}`);
    return false;
  }
}

export type EspProbe = (imagePath: string, partitionIndex: number, passphrase?: MacriumUnlock) => boolean;

/**
 * Infer GPT type GUIDs for the partitions a restore will lay down: every EFI
 * System Partition gets `GPT_EFI_SYSTEM_GUID` so a restored disk boots in a
 * VM out of the box; everything else keeps the plan's basic-data default.
 * Callers merge explicit `tableTypeGuids` over the result so config wins.
 */
export function inferTableTypeGuids(
  imagePath: string,
  partitionIndexes: number[],
  passphrase?: MacriumUnlock,
  probe: EspProbe = probeEspPartition
): Record<number, string> {
  const typeGuids: Record<number, string> = {};
  for (const idx of partitionIndexes) {
    if (probe(imagePath, idx, passphrase)) {
      typeGuids[idx] = GPT_EFI_SYSTEM_GUID;
    }
  }
  return typeGuids;
}

/**
 * MBR partition type byte for a detected filesystem: FAT32→0x0C (FAT32 LBA),
 * FAT16→0x06, FAT12→0x01, everything else (NTFS/exFAT/ReFS/unknown)→0x07.
 */
export function mbrTypeForFs(fsType: string): number {
  if (fsType === 'FAT32') return 0x0c;
  if (fsType === 'FAT16') return 0x06;
  if (fsType === 'FAT12') return 0x01;
  if (fsType === 'ext2' || fsType === 'ext3' || fsType === 'ext4') return 0x83;
  if (fsType === 'XFS' || fsType === 'Btrfs') return 0x83;
  if (fsType === 'HFS+' || fsType === 'HFSX') return 0xaf;
  if (fsType === 'LUKS1' || fsType === 'LUKS2') return 0x83;
  if (fsType === 'LVM2 PV') return 0x8e;
  return 0x07;
}

/**
 * Infer MBR partition type bytes for the partitions a restore will lay down,
 * keyed by image partition index. Callers layer ESP→0xEF over the result when
 * a partition is an EFI System Partition, and merge explicit config values
 * over both.
 */
export function inferMbrTypes(
  imagePath: string,
  partitionIndexes: number[],
  passphrase?: MacriumUnlock
): Record<number, number> {
  const mbrTypes: Record<number, number> = {};
  for (const idx of partitionIndexes) {
    const { fsType } = detectPartitionFilesystem(imagePath, idx, passphrase);
    mbrTypes[idx] = mbrTypeForFs(fsType);
  }
  return mbrTypes;
}

function splitPath(relPath: string): string[] {
  return relPath.replace(/^[\\/]+/, '').split(/[\\/]/).filter(Boolean);
}

// ---------------------------------------------------------------------------
// NTFS path resolution
// ---------------------------------------------------------------------------

/** Resolve a case-insensitive path (relative to the volume root) to a file record. */
function resolveNtfsPath(session: NtfsBrowseSession, relPath: string): NtfsFile | null {
  const segs = splitPath(relPath);
  if (segs.length === 0) {
    return session.records.get(session.rootId) ?? null;
  }
  let parentRecord = session.rootId;
  for (let i = 0; i < segs.length; i++) {
    const seg = segs[i];
    const segLower = seg.toLowerCase();
    const match = findNtfsChild(session, parentRecord, seg, segLower);
    if (!match) return null;
    if (i === segs.length - 1) {
      return session.records.get(match.recordNumber) ?? null;
    }
    if (!match.isDirectory) return null;
    parentRecord = match.recordNumber;
  }
  return session.records.get(parentRecord) ?? null;
}

/**
 * Find a child of `parentRecord` by name. Tries the parent/child tree first
 * (Win32 names from $FILE_NAME), then the $I30 index (which may key the same
 * file under a DOS 8.3 name such as DUMPST~1.TMP).
 */
function findNtfsChild(
  session: NtfsBrowseSession,
  parentRecord: number,
  seg: string,
  segLower: string
): { recordNumber: number; isDirectory: boolean } | null {
  const kids = session.children.get(parentRecord) ?? [];
  const fromTree = kids.find((n) => n.name === seg || n.name.toLowerCase() === segLower);
  if (fromTree) return fromTree;

  const parent = session.records.get(parentRecord);
  if (!parent) return null;
  const indexEntries = readDirectoryIndex(session.reader, session.layout, parent);
  for (const e of indexEntries) {
    if (e.name !== seg && e.name.toLowerCase() !== segLower) continue;
    const rec = session.records.get(e.fileReference);
    if (rec && rec.inUse && rec.name) return { recordNumber: rec.recordNumber, isDirectory: rec.isDirectory };
  }
  // Also accept a Win32 name when the index only carried the DOS key (or vice versa).
  for (const e of indexEntries) {
    const rec = session.records.get(e.fileReference);
    if (!rec?.inUse || !rec.name) continue;
    const recName = rec.name.name;
    if (recName === seg || recName.toLowerCase() === segLower || e.name === seg || e.name.toLowerCase() === segLower) {
      return { recordNumber: rec.recordNumber, isDirectory: rec.isDirectory };
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// FAT32 path resolution
// ---------------------------------------------------------------------------

function resolveFat32Path(session: Fat32BrowseSession, relPath: string): Fat32Entry | null {
  const segs = splitPath(relPath);
  let cluster = session.rootCluster;
  let entries = session.directories.get(cluster);
  if (!entries) {
    entries = listFat32Directory(session.reader, session.layout, cluster);
    session.directories.set(cluster, entries);
  }
  if (segs.length === 0) {
    // Return a synthetic root entry.
    return { name: '', isDirectory: true, size: 0, startCluster: session.rootCluster };
  }
  for (let i = 0; i < segs.length; i++) {
    const seg = segs[i];
    const match = entries.find((e) => e.name === seg || e.name.toLowerCase() === seg.toLowerCase());
    if (!match) return null;
    if (i === segs.length - 1) return match;
    if (!match.isDirectory) return null;
    cluster = match.startCluster;
    entries = session.directories.get(cluster);
    if (!entries) {
      entries = listFat32Directory(session.reader, session.layout, cluster);
      session.directories.set(cluster, entries);
    }
  }
  return null;
}

/** Resolve a relative path to an exFAT entry. */
function resolveExfatPath(session: ExfatBrowseSession, relPath: string): ExfatEntry | null {
  const segs = splitPath(relPath);
  let cluster = session.rootCluster;
  let entries = session.directories.get(cluster);
  if (!entries) {
    entries = listExfatDirectory(session.reader, session.layout, cluster);
    session.directories.set(cluster, entries);
  }
  if (segs.length === 0) {
    return { name: '', isDirectory: true, size: 0, startCluster: session.rootCluster };
  }
  for (let i = 0; i < segs.length; i++) {
    const seg = segs[i];
    const match = entries.find((e) => e.name === seg || e.name.toLowerCase() === seg.toLowerCase());
    if (!match) return null;
    if (i === segs.length - 1) return match;
    if (!match.isDirectory) return null;
    cluster = match.startCluster;
    entries = session.directories.get(cluster);
    if (!entries) {
      entries = listExfatDirectory(session.reader, session.layout, cluster);
      session.directories.set(cluster, entries);
    }
  }
  return null;
}

/** Resolve a relative path to an ext inode plus its displayed name and parent id. */
function resolveExtRecord(
  session: ExtBrowseSession,
  relPath: string
): { inode: ExtInode; name: string; parentId: number } | null {
  const segs = splitPath(relPath);
  const root = getExtInode(session, session.rootInode);
  if (segs.length === 0) return { inode: root, name: '', parentId: session.rootInode };
  let dir = root;
  for (let i = 0; i < segs.length; i++) {
    if (dir.kind !== 'dir') return null;
    const entries = getExtDirectoryEntries(session, dir);
    const match = entries.find((e) => e.name === segs[i]);
    if (!match) return null;
    const child = getExtInode(session, match.inode);
    if (i === segs.length - 1) return { inode: child, name: match.name, parentId: dir.inodeNumber };
    if (child.kind !== 'dir') return null;
    dir = child;
  }
  return null;
}

/** Resolve a relative path to an XFS inode plus its displayed name and parent id. */
function resolveXfsRecord(
  session: XfsBrowseSession,
  relPath: string
): { inode: XfsInode; name: string; parentId: number } | null {
  const segs = splitPath(relPath);
  const root = getXfsInode(session, session.rootInode);
  if (segs.length === 0) return { inode: root, name: '', parentId: session.rootInode };
  let dir = root;
  for (let i = 0; i < segs.length; i++) {
    if (dir.kind !== 'dir') return null;
    const entries = getXfsDirectoryEntries(session, dir);
    const match = entries.find((entry) => entry.name === segs[i]);
    if (!match) return null;
    const child = getXfsInode(session, match.ino);
    if (i === segs.length - 1) return { inode: child, name: match.name, parentId: dir.ino };
    if (child.kind !== 'dir') return null;
    dir = child;
  }
  return null;
}

/** Resolve a relative path to a Btrfs inode plus its displayed name and parent id. */
function resolveBtrfsRecord(
  session: BtrfsBrowseSession,
  relPath: string
): { inode: BtrfsInode; name: string; parentId: number } | null {
  const segs = splitPath(relPath);
  const root = getBtrfsInode(session, session.rootInode);
  if (segs.length === 0) return { inode: root, name: '', parentId: session.rootInode };
  let dir = root;
  for (let i = 0; i < segs.length; i++) {
    if (dir.kind !== 'dir') return null;
    const entries = getBtrfsDirectoryEntries(session, dir);
    const match = entries.find((entry) => entry.name === segs[i]);
    if (!match || match.locationType !== 1) return null;
    const child = getBtrfsInode(session, match.locationObjectid);
    if (i === segs.length - 1) return { inode: child, name: match.name, parentId: dir.ino };
    if (child.kind !== 'dir') return null;
    dir = child;
  }
  return null;
}

/** Resolve a relative path to an HFS+ catalog entry. */
function resolveHfsPlusRecord(
  session: HfsplusBrowseSession,
  relPath: string
): { entry: HfsPlusEntry; name: string; parentId: number } | null {
  const segs = splitPath(relPath);
  const root = session.volume.rootEntry;
  if (segs.length === 0) return { entry: root, name: '', parentId: root.cnid };
  let dir = root;
  for (let i = 0; i < segs.length; i++) {
    if (dir.kind !== 'dir') return null;
    const entries = getHfsPlusDirectory(session, dir.cnid);
    const seg = segs[i];
    const segLower = seg.toLowerCase();
    let match = entries.find((entry) => entry.name === seg);
    if (!match && !session.volume.caseSensitive) {
      match = entries.find((entry) => entry.name.toLowerCase() === segLower);
    }
    if (!match) return null;
    if (i === segs.length - 1) return { entry: match, name: match.name, parentId: dir.cnid };
    if (match.kind !== 'dir') return null;
    dir = match;
  }
  return null;
}

/** Resolve a relative path to a browse node (filesystem-agnostic). */
export function resolvePath(session: BrowseSession, relPath: string): BrowseNode | null {
  if (session.filesystem === 'hfsplus') {
    const rec = resolveHfsPlusRecord(session, relPath);
    if (!rec) return null;
    return {
      name: rec.name,
      isDirectory: rec.entry.kind === 'dir',
      size: rec.entry.kind === 'dir' ? 0 : rec.entry.size,
      modified: rec.entry.mtimeT100ns,
      id: rec.entry.cnid,
      parentId: rec.parentId
    };
  }
  if (session.filesystem === 'btrfs') {
    const rec = resolveBtrfsRecord(session, relPath);
    if (!rec) return null;
    return {
      name: rec.name,
      isDirectory: rec.inode.kind === 'dir',
      size: rec.inode.kind === 'dir' ? 0 : rec.inode.size,
      modified: rec.inode.mtimeT100ns,
      id: rec.inode.ino,
      parentId: rec.parentId
    };
  }
  if (session.filesystem === 'xfs') {
    const rec = resolveXfsRecord(session, relPath);
    if (!rec) return null;
    return {
      name: rec.name,
      isDirectory: rec.inode.kind === 'dir',
      size: rec.inode.kind === 'dir' ? 0 : rec.inode.size,
      modified: rec.inode.mtimeT100ns,
      id: rec.inode.ino,
      parentId: rec.parentId
    };
  }
  if (session.filesystem === 'ext') {
    const rec = resolveExtRecord(session, relPath);
    if (!rec) return null;
    return {
      name: rec.name,
      isDirectory: rec.inode.kind === 'dir',
      size: rec.inode.kind === 'dir' ? 0 : rec.inode.size,
      modified: rec.inode.mtimeT100ns,
      id: rec.inode.inodeNumber,
      parentId: rec.parentId,
      ...(rec.inode.encrypted ? { isEncrypted: true } : {})
    };
  }
  if (session.filesystem === 'ntfs') {
    const rec = resolveNtfsPath(session, relPath);
    if (!rec) return null;
    const recName = typeof rec.name === 'string' ? rec.name : rec.name?.name ?? '';
    const recParent = typeof rec.name === 'object' ? rec.name?.parentRecord ?? 0 : 0;
    return {
      name: recName,
      isDirectory: rec.isDirectory,
      size: rec.size,
      modified: rec.modified,
      id: rec.recordNumber,
      parentId: recParent,
      isEncrypted: rec.isEncrypted
    };
  }
  if (session.filesystem === 'exfat') {
    const entry = resolveExfatPath(session, relPath);
    if (!entry) return null;
    return {
      name: entry.name,
      isDirectory: entry.isDirectory,
      size: entry.size,
      modified: entry.modified,
      id: entry.startCluster,
      parentId: 0
    };
  }
  // FAT32
  const entry = resolveFat32Path(session, relPath);
  if (!entry) return null;
  return {
    name: entry.name,
    isDirectory: entry.isDirectory,
    size: entry.size,
    modified: entry.modified,
    id: entry.startCluster,
    parentId: 0
  };
}

/** Resolve a relative path to an NtfsFile (NTFS only). Returns null for FAT32 sessions or missing files. */
export function resolveNtfsFile(session: BrowseSession, relPath: string): NtfsFile | null {
  if (session.filesystem !== 'ntfs') return null;
  return resolveNtfsPath(session, relPath);
}

// ---------------------------------------------------------------------------
// Public API — dispatches on session.filesystem
// ---------------------------------------------------------------------------

/** List the direct children of a directory path (empty = volume root). */
export function listDirectory(session: BrowseSession, relPath = ''): BrowseNode[] {
  if (session.filesystem === 'fat32') {
    return listFat32(session, relPath);
  }
  if (session.filesystem === 'exfat') {
    return listExfat(session, relPath);
  }
  if (session.filesystem === 'xfs') {
    return listXfs(session, relPath);
  }
  if (session.filesystem === 'ext') {
    return listExt(session, relPath);
  }
  if (session.filesystem === 'btrfs') {
    return listBtrfs(session, relPath);
  }
  if (session.filesystem === 'hfsplus') {
    return listHfsPlus(session, relPath);
  }
  return listNtfs(session, relPath);
}

function listHfsPlus(session: HfsplusBrowseSession, relPath: string): BrowseNode[] {
  const target = relPath.trim().length > 0 ? resolveHfsPlusRecord(session, relPath) : null;
  if (relPath.trim().length > 0 && !target) throw new Error(`Directory not found: ${relPath}`);
  const dir = target ? target.entry : session.volume.rootEntry;
  if (dir.kind !== 'dir') throw new Error(`Directory not found: ${relPath}`);
  return getHfsPlusDirectory(session, dir.cnid)
    .map((entry) => ({
      name: entry.name,
      isDirectory: entry.kind === 'dir',
      size: entry.kind === 'dir' ? 0 : entry.size,
      modified: entry.mtimeT100ns,
      id: entry.cnid,
      parentId: dir.cnid
    }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

function listBtrfs(session: BtrfsBrowseSession, relPath: string): BrowseNode[] {
  const target = relPath.trim().length > 0 ? resolveBtrfsRecord(session, relPath) : null;
  if (relPath.trim().length > 0 && !target) throw new Error(`Directory not found: ${relPath}`);
  const dir = target ? target.inode : getBtrfsInode(session, session.rootInode);
  if (dir.kind !== 'dir') throw new Error(`Directory not found: ${relPath}`);
  const nodes: BrowseNode[] = [];
  for (const entry of getBtrfsDirectoryEntries(session, dir)) {
    if (entry.locationType !== 1) continue;
    let inode: BtrfsInode;
    try {
      inode = getBtrfsInode(session, entry.locationObjectid);
    } catch (error) {
      logger.warn(
        `listBtrfs: skipping "${entry.name}" in "${relPath || '/'}": ` +
          `${error instanceof Error ? error.message : String(error)}`
      );
      continue;
    }
    nodes.push({
      name: entry.name,
      isDirectory: inode.kind === 'dir',
      size: inode.kind === 'dir' ? 0 : inode.size,
      modified: inode.mtimeT100ns,
      id: inode.ino,
      parentId: dir.ino
    });
  }
  return nodes.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

function listXfs(session: XfsBrowseSession, relPath: string): BrowseNode[] {
  const target = relPath.trim().length > 0 ? resolveXfsRecord(session, relPath) : null;
  if (relPath.trim().length > 0 && !target) throw new Error(`Directory not found: ${relPath}`);
  const dir = target ? target.inode : getXfsInode(session, session.rootInode);
  if (dir.kind !== 'dir') throw new Error(`Directory not found: ${relPath}`);
  const nodes: BrowseNode[] = [];
  for (const entry of getXfsDirectoryEntries(session, dir)) {
    let inode: XfsInode;
    try {
      inode = getXfsInode(session, entry.ino);
    } catch (error) {
      logger.warn(
        `listXfs: skipping "${entry.name}" in "${relPath || '/'}": ` +
          `${error instanceof Error ? error.message : String(error)}`
      );
      continue;
    }
    nodes.push({
      name: entry.name,
      isDirectory: inode.kind === 'dir',
      size: inode.kind === 'dir' ? 0 : inode.size,
      modified: inode.mtimeT100ns,
      id: inode.ino,
      parentId: dir.ino
    });
  }
  return nodes.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

function listExt(session: ExtBrowseSession, relPath: string): BrowseNode[] {
  const target = relPath.trim().length > 0 ? resolveExtRecord(session, relPath) : null;
  if (relPath.trim().length > 0 && !target) throw new Error(`Directory not found: ${relPath}`);
  const dir = target ? target.inode : getExtInode(session, session.rootInode);
  if (dir.kind !== 'dir') throw new Error(`Directory not found: ${relPath}`);
  const nodes: BrowseNode[] = [];
  for (const entry of getExtDirectoryEntries(session, dir)) {
    let inode: ExtInode;
    try {
      inode = getExtInode(session, entry.inode);
    } catch (error) {
      logger.warn(
        `listExt: skipping "${entry.name}" in "${relPath || '/'}": ` +
          `${error instanceof Error ? error.message : String(error)}`
      );
      continue;
    }
    // A deleted entry can keep a dirent pointing at an inode whose mode is 0.
    if (inode.mode === 0) continue;
    nodes.push({
      name: entry.name,
      isDirectory: inode.kind === 'dir',
      size: inode.kind === 'dir' ? 0 : inode.size,
      modified: inode.mtimeT100ns,
      id: inode.inodeNumber,
      parentId: dir.inodeNumber,
      ...(inode.encrypted ? { isEncrypted: true } : {})
    });
  }
  return nodes.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

function listNtfs(session: NtfsBrowseSession, relPath: string): BrowseNode[] {
  const target = relPath.trim().length > 0 ? resolveNtfsPath(session, relPath) : session.records.get(session.rootId);
  if (!target) throw new Error(`Directory not found: ${relPath}`);
  const indexEntries = readDirectoryIndex(session.reader, session.layout, target);
  if (indexEntries.length > 0) {
    const nodes: BrowseNode[] = [];
    const seen = new Set<number>();
    let missing = 0;
    let dosOnly = 0;
    for (const e of indexEntries) {
      const rec = session.records.get(e.fileReference);
      if (rec && rec.inUse && rec.name) {
        if (seen.has(rec.recordNumber)) continue;
        seen.add(rec.recordNumber);
        // Prefer the Win32 name from the MFT; fall back to the index key
        // (which may be a DOS 8.3 name such as DUMPST~1.TMP).
        const useIndexName = e.namespace === 2 && rec.name.namespace !== 2;
        if (useIndexName) dosOnly++;
        nodes.push({
          name: useIndexName ? e.name : (rec.name.name || e.name),
          isDirectory: rec.isDirectory,
          size: rec.size,
          modified: rec.modified,
          id: rec.recordNumber,
          parentId: target.recordNumber,
          isEncrypted: rec.isEncrypted
        });
      } else {
        missing++;
      }
    }
    if (nodes.length === 0) {
      // Index entries exist but none resolved against the MFT cache — almost
      // always a truncated readFileRecords() pass. Fall back to the
      // parent/child tree instead of silently reporting an empty folder.
      logger.warn(
        `listNtfs: ${indexEntries.length} index entries in "${relPath || '/'}" but none resolved ` +
          `(${missing} missing from the MFT cache of ${session.records.size} records); falling back to the directory tree`
      );
    } else {
      if (missing > 0 || dosOnly > 0) {
        logger.warn(
          `listNtfs: "${relPath || '/'}" resolved ${nodes.length}/${indexEntries.length} index entries ` +
            `(${missing} missing from the MFT cache of ${session.records.size} records, ${dosOnly} DOS-name keys)`
        );
      }
      return nodes.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    }
  }
  return (session.children.get(target.recordNumber) ?? []).map((n) => ({
    name: n.name,
    isDirectory: n.isDirectory,
    size: n.size,
    modified: n.modified,
    id: n.recordNumber,
    parentId: n.parentRecord,
    isEncrypted: n.isEncrypted
  }));
}

function listFat32(session: Fat32BrowseSession, relPath: string): BrowseNode[] {
  const target = relPath.trim().length > 0 ? resolveFat32Path(session, relPath) : null;
  if (relPath.trim().length > 0 && !target) {
    throw new Error(`Directory not found: ${relPath}`);
  }
  const cluster = target?.startCluster ?? session.rootCluster;
  let entries = session.directories.get(cluster);
  if (!entries) {
    entries = listFat32Directory(session.reader, session.layout, cluster);
    session.directories.set(cluster, entries);
  }
  return entries
    .filter((e) => e.name !== '.' && e.name !== '..')
    .map((e) => ({
      name: e.name,
      isDirectory: e.isDirectory,
      size: e.size,
      modified: e.modified,
      id: e.startCluster,
      parentId: cluster
    }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

function listExfat(session: ExfatBrowseSession, relPath: string): BrowseNode[] {
  const target = relPath.trim().length > 0 ? resolveExfatPath(session, relPath) : null;
  if (relPath.trim().length > 0 && !target) {
    throw new Error(`Directory not found: ${relPath}`);
  }
  const cluster = target?.startCluster ?? session.rootCluster;
  let entries = session.directories.get(cluster);
  if (!entries) {
    entries = listExfatDirectory(session.reader, session.layout, cluster);
    session.directories.set(cluster, entries);
  }
  return entries
    .filter((e) => e.name !== '.' && e.name !== '..')
    .map((e) => ({
      name: e.name,
      isDirectory: e.isDirectory,
      size: e.size,
      modified: e.modified,
      id: e.startCluster,
      parentId: cluster
    }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/** Read the bytes of a file path. */
export function readPath(session: BrowseSession, relPath: string): Buffer {
  if (session.filesystem === 'hfsplus') {
    const rec = resolveHfsPlusRecord(session, relPath);
    if (!rec) throw new Error(`File not found: ${relPath}`);
    if (rec.entry.kind === 'dir') throw new Error(`Is a directory: ${relPath}`);
    if (rec.entry.kind !== 'file') throw new Error(`Not a regular file: ${relPath}`);
    return readHfsPlusFileData(session.volume, rec.entry);
  }
  if (session.filesystem === 'btrfs') {
    const rec = resolveBtrfsRecord(session, relPath);
    if (!rec) throw new Error(`File not found: ${relPath}`);
    if (rec.inode.kind === 'dir') throw new Error(`Is a directory: ${relPath}`);
    if (rec.inode.kind !== 'file') throw new Error(`Not a regular file: ${relPath}`);
    return readBtrfsFileData(session.volume, rec.inode);
  }
  if (session.filesystem === 'xfs') {
    const rec = resolveXfsRecord(session, relPath);
    if (!rec) throw new Error(`File not found: ${relPath}`);
    if (rec.inode.kind === 'dir') throw new Error(`Is a directory: ${relPath}`);
    if (rec.inode.kind !== 'file') throw new Error(`Not a regular file: ${relPath}`);
    return readXfsFileData(session.reader, session.superblock, rec.inode);
  }
  if (session.filesystem === 'ext') {
    const rec = resolveExtRecord(session, relPath);
    if (!rec) throw new Error(`File not found: ${relPath}`);
    if (rec.inode.kind === 'dir') throw new Error(`Is a directory: ${relPath}`);
    if (rec.inode.kind !== 'file') throw new Error(`Not a regular file: ${relPath}`);
    return readExtFileData(session.reader, session.layout, rec.inode);
  }
  if (session.filesystem === 'fat32') {
    const entry = resolveFat32Path(session, relPath);
    if (!entry) throw new Error(`File not found: ${relPath}`);
    if (entry.isDirectory) throw new Error(`Is a directory: ${relPath}`);
    return readFat32FileData(session.reader, session.layout, entry.startCluster, entry.size);
  }
  if (session.filesystem === 'exfat') {
    const entry = resolveExfatPath(session, relPath);
    if (!entry) throw new Error(`File not found: ${relPath}`);
    if (entry.isDirectory) throw new Error(`Is a directory: ${relPath}`);
    return readExfatFileData(session.reader, session.layout, entry.startCluster, entry.size, {
      noFatChain: entry.noFatChain,
      validDataLength: entry.validDataLength
    });
  }
  const rec = resolveNtfsPath(session, relPath);
  if (!rec) throw new Error(`File not found: ${relPath}`);
  if (rec.isDirectory) throw new Error(`Is a directory: ${relPath}`);
  return readFileData(session.reader, session.layout, rec);
}

/** Write a file's alternate data streams (ADS) as `file:stream` on NTFS. */
function writeAlternateStreams(session: NtfsBrowseSession, rec: NtfsFile, dest: string): void {
  // Alternate streams of an encrypted file are ciphertext as well, and $EFS
  // metadata exists only for the unnamed stream.
  if (rec.isEncrypted) return;
  for (const stream of rec.streams.values()) {
    if (stream.name === '$DATA' || stream.name === '') continue;
    try {
      const data = readStreamData(session.reader, session.layout, stream);
      fs.writeFileSync(`${dest}:${stream.name}`, data);
    } catch {
      // ADS requires an NTFS destination; skip non-NTFS targets.
    }
  }
}

/** One item an extraction could not recover as it was, or had to rename. */
export interface ExtractProblem {
  /** Path inside the image. */
  path: string;
  kind: 'skipped' | 'renamed';
  reason: string;
}

/** Live figures from an extraction, for a progress display. */
export interface ExtractProgress {
  /** Files written so far, including the one whose data is being written. */
  files: number;
  /** Bytes written so far. */
  bytes: number;
  /** The item being worked on, as a path inside the image. */
  current: string;
}

/** Optional callbacks for a long-running extraction. */
export interface ExtractHooks {
  /** Polled between files and between the pieces of a file; return true to stop. */
  isCancelled?: () => boolean;
  /** Called as pieces are written and files finish. The caller decides how often to act on it. */
  onProgress?: (progress: ExtractProgress) => void;
  /** Called as a file is skipped or renamed. */
  onProblem?: (problem: ExtractProblem) => void;
}

/** Thrown out of an extraction that was cancelled. `files` is how many were written before it stopped. */
export class ExtractCancelledError extends Error {
  files = 0;

  constructor() {
    super('Extraction cancelled.');
    this.name = 'ExtractCancelledError';
  }
}

const RESERVED_DEVICE_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

/**
 * A name that is safe to create on the host, whatever the image says it is. Names come
 * from the image, which may be untrusted (someone else's backup, a damaged disk, a crafted
 * file), so a separator or `..` must not be able to leave the destination folder, and a
 * character or device name Windows rejects must not be able to abort the whole extraction.
 */
export function safeFileName(name: string): string {
  // eslint-disable-next-line no-control-regex
  let safe = name.replace(/[\u0000-\u001f<>:"/\\|?*]/g, '_');
  safe = safe.replace(/[. ]+$/, ''); // Windows silently drops trailing dots and spaces
  if (safe === '') safe = '_'; // also covers '.' and '..'
  if (RESERVED_DEVICE_NAMES.test(safe)) safe = `_${safe}`;
  return safe.length > 255 ? safe.slice(0, 255) : safe;
}

/** Hands out names that cannot collide in one folder, ignoring case as Windows does. */
class DirectoryNames {
  private readonly taken = new Set<string>();

  claim(wanted: string): string {
    let name = wanted;
    const ext = path.extname(wanted);
    const stem = ext ? wanted.slice(0, -ext.length) : wanted;
    for (let n = 2; this.taken.has(name.toLowerCase()); n++) {
      name = `${stem} (${n})${ext}`;
    }
    this.taken.add(name.toLowerCase());
    return name;
  }
}

const describeError = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** State of one extraction: the count, and (optionally) a list to collect problems in. */
class Extraction {
  count = 0;
  bytes = 0;
  current = '';
  /** True while a file's data is being written, so progress can count it before it is finished. */
  private inFlight = false;

  /**
   * With a list, a file that cannot be extracted is recorded there and the run carries on.
   * Without one, the first failure propagates, as it always did.
   */
  constructor(
    readonly problems?: ExtractProblem[],
    readonly hooks?: ExtractHooks
  ) {}

  /** Stop at the next safe point if the caller asked to. Never swallowed by per-file error handling. */
  throwIfCancelled(): void {
    if (this.hooks?.isCancelled?.()) throw new ExtractCancelledError();
  }

  /** Account for bytes just written, and tell the caller. */
  wrote(bytes: number): void {
    this.bytes += bytes;
    this.report();
  }

  report(): void {
    this.hooks?.onProgress?.({
      files: this.count + (this.inFlight ? 1 : 0),
      bytes: this.bytes,
      current: this.current
    });
  }

  /** Mark the file whose data is about to be written, so progress shows it while it is written. */
  beginItem(): void {
    this.inFlight = true;
  }

  endItem(): void {
    this.inFlight = false;
  }

  note(problem: ExtractProblem): void {
    this.problems?.push(problem);
    this.hooks?.onProblem?.(problem);
  }

  /** Pick the on-disk name for a child, recording a rename, and refuse anything outside `outDir`. */
  place(outDir: string, names: DirectoryNames, rawName: string, shown: string): string {
    const name = names.claim(safeFileName(rawName));
    if (name !== rawName) {
      this.note({
        path: shown,
        kind: 'renamed',
        reason: `Saved as "${name}": the name is not valid on Windows or is already used in this folder.`
      });
    }
    const dest = path.join(outDir, name);
    const rel = path.relative(outDir, dest);
    // `..` is only a parent reference as a whole path segment: `..hidden` and `.._x` are ordinary names.
    if (rel === '' || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
      throw new Error(`Refusing to write outside the destination folder: ${rawName}`);
    }
    return dest;
  }

  /** Run one item. `work` returns false when it did not produce a file, so it is not counted. */
  attempt(shown: string, work: () => boolean | void): void {
    this.throwIfCancelled();
    this.current = shown;
    if (!this.problems) {
      if (work() !== false) this.count++;
      this.report();
      return;
    }
    try {
      if (work() !== false) this.count++;
    } catch (err) {
      // Stopping on request is not a file that failed: let it out of the loop.
      if (err instanceof ExtractCancelledError) throw err;
      this.problems.push({ path: shown, kind: 'skipped', reason: describeError(err) });
    }
    this.report();
  }
}

/**
 * Write a file a piece at a time, so its size is not limited by what one Buffer can hold
 * (4 GiB under the Node that Electron 28 ships) and it is not held in memory whole. A partly
 * written file is removed on failure: it would otherwise look like a complete, shorter one.
 */
function writeStreamed(dest: string, produce: (emit: (chunk: Buffer) => void) => void, ex?: Extraction): void {
  const fd = fs.openSync(dest, 'w');
  let finished = false;
  ex?.beginItem();
  try {
    produce((chunk) => {
      // Checked before each piece, so cancelling a multi-gigabyte file stops within one piece and the
      // partly written file is removed below rather than left looking complete.
      ex?.throwIfCancelled();
      let written = 0;
      while (written < chunk.length) {
        written += fs.writeSync(fd, chunk, written, chunk.length - written);
      }
      ex?.wrote(chunk.length);
    });
    finished = true;
  } finally {
    ex?.endItem();
    fs.closeSync(fd);
    if (!finished) {
      try {
        fs.unlinkSync(dest);
      } catch {
        // already gone
      }
    }
  }
}

/** Give an extracted file or folder its original modified time, as the image records it. */
function applyTimes(dest: string, unixSeconds: number | undefined): void {
  if (unixSeconds === undefined || !Number.isFinite(unixSeconds) || unixSeconds <= 0) return;
  try {
    fs.utimesSync(dest, unixSeconds, unixSeconds);
  } catch {
    // best effort: a destination that cannot hold the time still holds the data
  }
}

const ntfsToUnixSeconds = (t100ns: number | undefined): number | undefined =>
  t100ns ? t100ns / 1e7 - 11644473600 : undefined;

/**
 * Extract a file (or a directory recursively) to `outPath` on the host.
 *
 * Pass `problems` to extract a folder without one bad file ending the run: files that cannot
 * be recovered are listed there (with the reason) and the rest are still written, and names
 * that had to change to be valid on Windows are noted too. Extracting a single file always
 * throws on failure, so its exact reason reaches the caller.
 *
 * `hooks` lets a caller watch a long extraction and stop it. `isCancelled` is polled between files
 * and between the pieces of a file; when it returns true the extraction throws `ExtractCancelledError`
 * (with the number of files already written) and removes the file it was part-way through.
 */
export function extractPath(
  session: BrowseSession,
  relPath: string,
  outPath: string,
  problems?: ExtractProblem[],
  hooks?: ExtractHooks
): number {
  const ex = new Extraction(problems, hooks);
  ex.current = relPath;
  try {
    if (session.filesystem === 'fat32') {
      extractFat32(session, relPath, outPath, ex);
    } else if (session.filesystem === 'exfat') {
      extractExfat(session, relPath, outPath, ex);
    } else if (session.filesystem === 'xfs') {
      extractXfs(session, relPath, outPath, ex);
    } else if (session.filesystem === 'ext') {
      extractExt(session, relPath, outPath, ex);
    } else if (session.filesystem === 'btrfs') {
      extractBtrfs(session, relPath, outPath, ex);
    } else if (session.filesystem === 'hfsplus') {
      extractHfsPlus(session, relPath, outPath, ex);
    } else {
      extractNtfs(session, relPath, outPath, ex);
    }
  } catch (err) {
    if (err instanceof ExtractCancelledError) err.files = ex.count;
    throw err;
  }
  return ex.count;
}

const joinShown = (dir: string, name: string): string => (dir === '' || dir === '/' ? `/${name}` : `${dir}/${name}`);

function copyNtfsFile(session: NtfsBrowseSession, rec: NtfsFile, dest: string, ex: Extraction): void {
  writeStreamed(dest, (emit) => forEachNtfsFileChunk(session.reader, session.layout, rec, emit), ex);
  writeAlternateStreams(session, rec, dest);
  applyTimes(dest, ntfsToUnixSeconds(rec.modified));
}

function mkdirpSafe(dir: string): void {
  if (!dir) return;
  const root = path.parse(dir).root;
  if (dir === root || dir === root.replace(/[\\/]+$/, '')) return;
  fs.mkdirSync(dir, { recursive: true });
}

function extractNtfs(session: NtfsBrowseSession, relPath: string, outPath: string, ex: Extraction): void {
  const rec = resolveNtfsPath(session, relPath);
  if (!rec) throw new Error(`Path not found: ${relPath}`);
  if (rec.isDirectory) {
    const isRoot = rec.recordNumber === session.rootId;
    const dir = isRoot ? outPath : path.join(outPath, safeFileName(rec.name?.name ?? ''));
    mkdirpSafe(dir);
    extractNtfsDir(session, rec.recordNumber, dir, relPath, ex, new Set());
    applyTimes(dir, ntfsToUnixSeconds(rec.modified));
  } else {
    mkdirpSafe(path.dirname(outPath));
    copyNtfsFile(session, rec, outPath, ex);
    ex.count = 1;
  }
}

function extractNtfsDir(
  session: NtfsBrowseSession,
  recordNumber: number,
  outDir: string,
  shownDir: string,
  ex: Extraction,
  ancestors: Set<number>
): void {
  const here = new Set(ancestors).add(recordNumber);
  const names = new DirectoryNames();
  for (const node of session.children.get(recordNumber) ?? []) {
    // The root record lists itself as a child (its $FILE_NAME parent is 5);
    // extracting it would recurse into the same directory forever.
    if (node.recordNumber === recordNumber) continue;
    const shown = joinShown(shownDir, node.name);
    ex.attempt(shown, () => {
      // A damaged directory index can point back at a folder already being extracted.
      if (here.has(node.recordNumber)) throw new Error('This folder loops back to one of its parent folders.');
      const rec = session.records.get(node.recordNumber);
      if (!rec) throw new Error('Its file record could not be read.');
      const dest = ex.place(outDir, names, node.name, shown);
      if (rec.isDirectory) {
        mkdirpSafe(dest);
        extractNtfsDir(session, rec.recordNumber, dest, shown, ex, here);
        applyTimes(dest, ntfsToUnixSeconds(rec.modified));
        return false;
      }
      try {
        copyNtfsFile(session, rec, dest, ex);
      } catch (err) {
        // An EFS file whose key cannot be unwrapped locally is skipped rather
        // than aborting the extraction of everything around it.
        if (err instanceof EfsEncryptedError) {
          ex.note({ path: shown, kind: 'skipped', reason: 'Encrypted with EFS, and its key is not available on this computer.' });
          return false;
        }
        throw err;
      }
      return true;
    });
  }
}

function copyFat32File(session: Fat32BrowseSession, entry: Fat32Entry, dest: string, ex: Extraction): void {
  writeStreamed(
    dest,
    (emit) => forEachFat32FileChunk(session.reader, session.layout, entry.startCluster, entry.size, emit),
    ex
  );
  applyTimes(dest, entry.modified);
}

function extractFat32(session: Fat32BrowseSession, relPath: string, outPath: string, ex: Extraction): void {
  const entry = resolveFat32Path(session, relPath);
  if (!entry) throw new Error(`Path not found: ${relPath}`);
  if (entry.isDirectory) {
    const dir = entry.name === '' ? outPath : path.join(outPath, safeFileName(entry.name));
    mkdirpSafe(dir);
    extractFat32Dir(session, entry.startCluster, dir, relPath, ex, new Set());
    applyTimes(dir, entry.modified);
  } else {
    mkdirpSafe(path.dirname(outPath));
    copyFat32File(session, entry, outPath, ex);
    ex.count = 1;
  }
}

function extractFat32Dir(
  session: Fat32BrowseSession,
  cluster: number,
  outDir: string,
  shownDir: string,
  ex: Extraction,
  ancestors: Set<number>
): void {
  let entries = session.directories.get(cluster);
  if (!entries) {
    entries = listFat32Directory(session.reader, session.layout, cluster);
    session.directories.set(cluster, entries);
  }
  const here = new Set(ancestors).add(cluster);
  const names = new DirectoryNames();
  for (const entry of entries) {
    if (entry.name === '.' || entry.name === '..') continue;
    const shown = joinShown(shownDir, entry.name);
    ex.attempt(shown, () => {
      if (entry.isDirectory && here.has(entry.startCluster)) {
        throw new Error('This folder loops back to one of its parent folders.');
      }
      const dest = ex.place(outDir, names, entry.name, shown);
      if (entry.isDirectory) {
        mkdirpSafe(dest);
        extractFat32Dir(session, entry.startCluster, dest, shown, ex, here);
        applyTimes(dest, entry.modified);
        return false;
      }
      copyFat32File(session, entry, dest, ex);
      return true;
    });
  }
}

function copyExfatFile(session: ExfatBrowseSession, entry: ExfatEntry, dest: string, ex: Extraction): void {
  writeStreamed(
    dest,
    (emit) =>
      forEachExfatFileChunk(session.reader, session.layout, entry.startCluster, entry.size, emit, {
        noFatChain: entry.noFatChain,
        validDataLength: entry.validDataLength
      }),
    ex
  );
  applyTimes(dest, entry.modified);
}

function extractExfat(session: ExfatBrowseSession, relPath: string, outPath: string, ex: Extraction): void {
  const entry = resolveExfatPath(session, relPath);
  if (!entry) throw new Error(`Path not found: ${relPath}`);
  if (entry.isDirectory) {
    const dir = entry.name === '' ? outPath : path.join(outPath, safeFileName(entry.name));
    mkdirpSafe(dir);
    extractExfatDir(session, entry.startCluster, dir, relPath, ex, new Set());
    applyTimes(dir, entry.modified);
  } else {
    mkdirpSafe(path.dirname(outPath));
    copyExfatFile(session, entry, outPath, ex);
    ex.count = 1;
  }
}

function extractExfatDir(
  session: ExfatBrowseSession,
  cluster: number,
  outDir: string,
  shownDir: string,
  ex: Extraction,
  ancestors: Set<number>
): void {
  let entries = session.directories.get(cluster);
  if (!entries) {
    entries = listExfatDirectory(session.reader, session.layout, cluster);
    session.directories.set(cluster, entries);
  }
  const here = new Set(ancestors).add(cluster);
  const names = new DirectoryNames();
  for (const entry of entries) {
    if (entry.name === '.' || entry.name === '..') continue;
    const shown = joinShown(shownDir, entry.name);
    ex.attempt(shown, () => {
      if (entry.isDirectory && here.has(entry.startCluster)) {
        throw new Error('This folder loops back to one of its parent folders.');
      }
      const dest = ex.place(outDir, names, entry.name, shown);
      if (entry.isDirectory) {
        mkdirpSafe(dest);
        extractExfatDir(session, entry.startCluster, dest, shown, ex, here);
        applyTimes(dest, entry.modified);
        return false;
      }
      copyExfatFile(session, entry, dest, ex);
      return true;
    });
  }
}

function copyExtFile(session: ExtBrowseSession, inode: ExtInode, dest: string, ex: Extraction): void {
  if (inode.kind === 'symlink') throw new Error('Symbolic links are not extracted.');
  if (inode.kind !== 'file') throw new Error('Not a regular file.');
  if (inode.encrypted) {
    throw new Error('Encrypted with ext4 fscrypt, and its key is not available on this computer.');
  }
  if (inode.inlineData) throw new Error('Stored with ext4 inline_data, which is not supported.');
  writeStreamed(dest, (emit) => forEachExtFileChunk(session.reader, session.layout, inode, emit), ex);
  applyTimes(dest, inode.mtimeUnixSeconds);
}

function extractExt(session: ExtBrowseSession, relPath: string, outPath: string, ex: Extraction): void {
  const rec = resolveExtRecord(session, relPath);
  if (!rec) throw new Error(`Path not found: ${relPath}`);
  if (rec.inode.kind === 'dir') {
    const isRoot = rec.inode.inodeNumber === session.rootInode;
    const dir = isRoot ? outPath : path.join(outPath, safeFileName(rec.name));
    mkdirpSafe(dir);
    extractExtDir(session, rec.inode.inodeNumber, dir, relPath, ex, new Set());
    applyTimes(dir, rec.inode.mtimeUnixSeconds);
  } else {
    mkdirpSafe(path.dirname(outPath));
    copyExtFile(session, rec.inode, outPath, ex);
    ex.count = 1;
  }
}

function extractExtDir(
  session: ExtBrowseSession,
  inodeNumber: number,
  outDir: string,
  shownDir: string,
  ex: Extraction,
  ancestors: Set<number>
): void {
  const dirInode = getExtInode(session, inodeNumber);
  const entries = getExtDirectoryEntries(session, dirInode);
  const here = new Set(ancestors).add(inodeNumber);
  const names = new DirectoryNames();
  for (const entry of entries) {
    const shown = joinShown(shownDir, entry.name);
    ex.attempt(shown, () => {
      const inode = getExtInode(session, entry.inode);
      if (inode.mode === 0) throw new Error('The inode for this entry could not be read.');
      const dest = ex.place(outDir, names, entry.name, shown);
      if (inode.kind === 'dir') {
        if (here.has(inode.inodeNumber)) {
          throw new Error('This folder loops back to one of its parent folders.');
        }
        mkdirpSafe(dest);
        extractExtDir(session, inode.inodeNumber, dest, shown, ex, here);
        applyTimes(dest, inode.mtimeUnixSeconds);
        return false;
      }
      copyExtFile(session, inode, dest, ex);
      return true;
    });
  }
}

function copyXfsFile(session: XfsBrowseSession, inode: XfsInode, dest: string, ex: Extraction): void {
  if (inode.kind === 'symlink') throw new Error('Symbolic links are not extracted.');
  if (inode.kind !== 'file') throw new Error('Not a regular file.');
  writeStreamed(dest, (emit) => forEachXfsFileChunk(session.reader, session.superblock, inode, emit), ex);
  applyTimes(dest, ntfsToUnixSeconds(inode.mtimeT100ns));
}

function extractXfs(session: XfsBrowseSession, relPath: string, outPath: string, ex: Extraction): void {
  const rec = resolveXfsRecord(session, relPath);
  if (!rec) throw new Error(`Path not found: ${relPath}`);
  if (rec.inode.kind === 'dir') {
    const isRoot = rec.inode.ino === session.rootInode;
    const dir = isRoot ? outPath : path.join(outPath, safeFileName(rec.name));
    mkdirpSafe(dir);
    extractXfsDir(session, rec.inode.ino, dir, relPath, ex, new Set());
    applyTimes(dir, ntfsToUnixSeconds(rec.inode.mtimeT100ns));
  } else {
    mkdirpSafe(path.dirname(outPath));
    copyXfsFile(session, rec.inode, outPath, ex);
    ex.count = 1;
  }
}

function extractXfsDir(
  session: XfsBrowseSession,
  ino: number,
  outDir: string,
  shownDir: string,
  ex: Extraction,
  ancestors: Set<number>
): void {
  const dirInode = getXfsInode(session, ino);
  const entries = getXfsDirectoryEntries(session, dirInode);
  const here = new Set(ancestors).add(ino);
  const names = new DirectoryNames();
  for (const entry of entries) {
    const shown = joinShown(shownDir, entry.name);
    ex.attempt(shown, () => {
      const inode = getXfsInode(session, entry.ino);
      const dest = ex.place(outDir, names, entry.name, shown);
      if (inode.kind === 'dir') {
        if (here.has(inode.ino)) {
          throw new Error('This folder loops back to one of its parent folders.');
        }
        mkdirpSafe(dest);
        extractXfsDir(session, inode.ino, dest, shown, ex, here);
        applyTimes(dest, ntfsToUnixSeconds(inode.mtimeT100ns));
        return false;
      }
      copyXfsFile(session, inode, dest, ex);
      return true;
    });
  }
}

function copyBtrfsFile(session: BtrfsBrowseSession, inode: BtrfsInode, dest: string, ex: Extraction): void {
  if (inode.kind === 'symlink') throw new Error('Symbolic links are not extracted.');
  if (inode.kind !== 'file') throw new Error('Not a regular file.');
  writeStreamed(dest, (emit) => forEachBtrfsFileChunk(session.volume, inode, emit), ex);
  applyTimes(dest, inode.mtimeUnixSeconds);
}

function extractBtrfs(session: BtrfsBrowseSession, relPath: string, outPath: string, ex: Extraction): void {
  const rec = resolveBtrfsRecord(session, relPath);
  if (!rec) throw new Error(`Path not found: ${relPath}`);
  if (rec.inode.kind === 'dir') {
    const isRoot = rec.inode.ino === session.rootInode;
    const dir = isRoot ? outPath : path.join(outPath, safeFileName(rec.name));
    mkdirpSafe(dir);
    extractBtrfsDir(session, rec.inode.ino, dir, relPath, ex, new Set());
    applyTimes(dir, rec.inode.mtimeUnixSeconds);
  } else {
    mkdirpSafe(path.dirname(outPath));
    copyBtrfsFile(session, rec.inode, outPath, ex);
    ex.count = 1;
  }
}

function extractBtrfsDir(
  session: BtrfsBrowseSession,
  ino: number,
  outDir: string,
  shownDir: string,
  ex: Extraction,
  ancestors: Set<number>
): void {
  const dirInode = getBtrfsInode(session, ino);
  const entries = getBtrfsDirectoryEntries(session, dirInode);
  const here = new Set(ancestors).add(ino);
  const names = new DirectoryNames();
  for (const entry of entries) {
    const shown = joinShown(shownDir, entry.name);
    ex.attempt(shown, () => {
      if (entry.locationType !== 1) {
        ex.note({
          path: shown,
          kind: 'skipped',
          reason: 'Btrfs subvolume entries are not extracted.'
        });
        return false;
      }
      const inode = getBtrfsInode(session, entry.locationObjectid);
      const dest = ex.place(outDir, names, entry.name, shown);
      if (inode.kind === 'dir') {
        if (here.has(inode.ino)) {
          throw new Error('This folder loops back to one of its parent folders.');
        }
        mkdirpSafe(dest);
        extractBtrfsDir(session, inode.ino, dest, shown, ex, here);
        applyTimes(dest, inode.mtimeUnixSeconds);
        return false;
      }
      copyBtrfsFile(session, inode, dest, ex);
      return true;
    });
  }
}

function copyHfsPlusFile(session: HfsplusBrowseSession, entry: HfsPlusEntry, dest: string, ex: Extraction): void {
  if (entry.kind === 'symlink') throw new Error('Symbolic links are not extracted.');
  if (entry.kind !== 'file') throw new Error('Not a regular file.');
  writeStreamed(dest, (emit) => forEachHfsPlusFileChunk(session.volume, entry, emit), ex);
  applyTimes(dest, entry.mtimeUnixSeconds);
}

function extractHfsPlus(session: HfsplusBrowseSession, relPath: string, outPath: string, ex: Extraction): void {
  const rec = resolveHfsPlusRecord(session, relPath);
  if (!rec) throw new Error(`Path not found: ${relPath}`);
  if (rec.entry.kind === 'dir') {
    const isRoot = rec.entry.cnid === session.rootId;
    const dir = isRoot ? outPath : path.join(outPath, safeFileName(rec.name));
    mkdirpSafe(dir);
    extractHfsPlusDir(session, rec.entry.cnid, dir, relPath, ex, new Set());
    applyTimes(dir, rec.entry.mtimeUnixSeconds);
  } else {
    mkdirpSafe(path.dirname(outPath));
    copyHfsPlusFile(session, rec.entry, outPath, ex);
    ex.count = 1;
  }
}

function extractHfsPlusDir(
  session: HfsplusBrowseSession,
  dirId: number,
  outDir: string,
  shownDir: string,
  ex: Extraction,
  ancestors: Set<number>
): void {
  const entries = getHfsPlusDirectory(session, dirId);
  const here = new Set(ancestors).add(dirId);
  const names = new DirectoryNames();
  for (const entry of entries) {
    const shown = joinShown(shownDir, entry.name);
    ex.attempt(shown, () => {
      const dest = ex.place(outDir, names, entry.name, shown);
      if (entry.kind === 'dir') {
        if (here.has(entry.cnid)) {
          throw new Error('This folder loops back to one of its parent folders.');
        }
        mkdirpSafe(dest);
        extractHfsPlusDir(session, entry.cnid, dest, shown, ex, here);
        applyTimes(dest, entry.mtimeUnixSeconds);
        return false;
      }
      copyHfsPlusFile(session, entry, dest, ex);
      return true;
    });
  }
}

/** Format an NTFS 100ns timestamp (since 1601) as an ISO string. */
export function formatTimestamp(t100ns?: number): string {
  if (!t100ns) return '';
  const ms = t100ns / 10000 - 11644473600000;
  return new Date(ms).toISOString();
}
