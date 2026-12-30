import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  LVM_DATA_OFFSET,
  LVM_EXTENT_SIZE,
  LVM_MULTI_SEG1_BYTE,
  LVM_MULTI_SEG2_BYTE,
  LVM_OTHER_PV_UUID,
  LVM_PV_SIZE,
  LVM_PV_UUID,
  LVM_ROOT_SIZE,
  LVM_VG_NAME,
  buildLvmPvData
} from '../helpers/lvm-fixture';
import { EXF4_HELLO, EXF4_NOTES, buildExt4VolumeData, extReader } from '../helpers/ext-fixture';
import {
  isLvmPv,
  openLvmLogicalVolume,
  parseLvmMetadataText,
  parseLvmPvLabel,
  readLvmVolumeGroup
} from '../../src/main/imaging/fs/lvm';
import {
  detectPartitionFilesystem,
  extractPath,
  listLvmBrowsePartitions,
  lvmLvPartitionIndex,
  mbrTypeForFs,
  openAnyBrowse,
  openBrowseFromReader,
  readPath,
  type ExtBrowseSession
} from '../../src/main/imaging/fs/file-browse';
import { parseExtSuperblock } from '../../src/main/imaging/fs/ext';
import { writeImageFromBytes } from '../helpers/opbs-image';
import { COMPRESSION_NONE } from '../../src/main/imaging/image-format';

describe('LVM2 physical volume parser and logical volume reader', () => {
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-lvm-'));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('detects and parses the PV label, header and metadata', () => {
    const reader = extReader(buildLvmPvData());
    expect(isLvmPv(reader)).toBe(true);
    expect(isLvmPv(extReader(buildExt4VolumeData()))).toBe(false);

    const label = parseLvmPvLabel(reader);
    expect(label.pvUuid).toBe(LVM_PV_UUID);
    expect(label.deviceSize).toBe(LVM_PV_SIZE);
    expect(label.dataAreas).toEqual([{ offset: LVM_DATA_OFFSET, size: LVM_PV_SIZE - LVM_DATA_OFFSET }]);
    expect(label.metadataAreas).toEqual([{ offset: 4096, size: LVM_DATA_OFFSET - 4096 }]);

    const { pvUuid, vg } = readLvmVolumeGroup(reader);
    expect(pvUuid).toBe(LVM_PV_UUID);
    expect(vg.name).toBe(LVM_VG_NAME);
    expect(vg.extentSizeSectors).toBe(8);
    expect(vg.extentSizeBytes).toBe(LVM_EXTENT_SIZE);
    expect(vg.pvs.map((p) => p.name)).toEqual(['pv0', 'pv1']);
    expect(vg.pvs[1].id).toBe(LVM_OTHER_PV_UUID);
    expect(vg.lvs.map((l) => l.name)).toEqual(['root', 'multi', 'thinlv', 'otherpv', 'pool00_tdata']);

    const root = vg.lvs.find((l) => l.name === 'root')!;
    expect(root).toMatchObject({
      visible: true,
      interpretable: true,
      extentCount: 256,
      sizeBytes: LVM_ROOT_SIZE
    });
    const multi = vg.lvs.find((l) => l.name === 'multi')!;
    expect(multi.segments).toHaveLength(2);
    expect(multi.segments.map((s) => [s.startExtent, s.extentCount])).toEqual([
      [0, 2],
      [2, 2]
    ]);
    const thin = vg.lvs.find((l) => l.name === 'thinlv')!;
    expect(thin.interpretable).toBe(false);
    expect(thin.unsupportedReason).toMatch(/thin/);
    const hidden = vg.lvs.find((l) => l.name === 'pool00_tdata')!;
    expect(hidden.visible).toBe(false);
  });

  it('composes a PV -> logical volume -> ext4 filesystem and reads files through it', () => {
    const reader = extReader(buildLvmPvData());
    const lvReader = openLvmLogicalVolume(reader, 'root');
    expect(lvReader.size).toBe(LVM_ROOT_SIZE);
    const layout = parseExtSuperblock(lvReader);
    expect(layout.version).toBe('ext4');

    const session = openBrowseFromReader('lvm-root', 0, lvReader) as ExtBrowseSession;
    expect(session.filesystem).toBe('ext');
    expect(readPath(session, 'hello.txt').equals(EXF4_HELLO)).toBe(true);
    expect(readPath(session, 'docs/notes.txt').equals(EXF4_NOTES)).toBe(true);

    const out = path.join(dir, 'notes.txt');
    expect(extractPath(session, 'docs/notes.txt', out)).toBe(1);
    expect(fs.readFileSync(out).equals(EXF4_NOTES)).toBe(true);
  });

  it('maps multiple linear segments and checks read bounds', () => {
    const reader = extReader(buildLvmPvData());
    const multi = openLvmLogicalVolume(reader, 'multi');
    expect(multi.size).toBe(4 * LVM_EXTENT_SIZE);
    expect(multi.read(0, 2 * LVM_EXTENT_SIZE).every((b) => b === LVM_MULTI_SEG1_BYTE)).toBe(true);
    expect(multi.read(2 * LVM_EXTENT_SIZE, 2 * LVM_EXTENT_SIZE).every((b) => b === LVM_MULTI_SEG2_BYTE)).toBe(true);
    // A read crossing the segment boundary returns bytes from both segments.
    const cross = multi.read(2 * LVM_EXTENT_SIZE - 4, 8);
    expect(cross.subarray(0, 4).every((b) => b === LVM_MULTI_SEG1_BYTE)).toBe(true);
    expect(cross.subarray(4).every((b) => b === LVM_MULTI_SEG2_BYTE)).toBe(true);
    expect(multi.read(multi.size, 0)).toHaveLength(0);
    expect(() => multi.read(multi.size - 4, 8)).toThrow(/out of bounds/i);
    expect(() => multi.read(-1, 4)).toThrow(/out of bounds/i);
  });

  it('refuses unsupported and cross-PV logical volumes with clear reasons', () => {
    const reader = extReader(buildLvmPvData());
    expect(() => openLvmLogicalVolume(reader, 'thinlv')).toThrow(/segment type "thin"/);
    expect(() => openLvmLogicalVolume(reader, 'otherpv')).toThrow(/another physical volume/);
    expect(() => openLvmLogicalVolume(reader, 'missing')).toThrow(/no logical volume "missing"/);
  });

  it('rejects malformed metadata', () => {
    expect(() => parseLvmMetadataText('this is not lvm metadata')).toThrow(/metadata/);
    expect(() =>
      parseLvmMetadataText(`
        vg {
          extent_size = 0
          physical_volumes { pv0 { id = "${LVM_PV_UUID}" pe_start = 2048 pe_count = 1 } }
          logical_volumes { }
        }
      `)
    ).toThrow(/extent_size/);
    expect(() =>
      parseLvmMetadataText(`
        vg {
          extent_size = 8
          physical_volumes { pv0 { id = "short" pe_start = 2048 pe_count = 1 } }
          logical_volumes { }
        }
      `)
    ).toThrow(/invalid id/);
  });

  it('lists LVs as synthetic browse partitions and browses the ext4 LV in an image', () => {
    const imagePath = path.join(dir, 'lvm.opbs');
    writeImageFromBytes(imagePath, buildLvmPvData(), 4096, COMPRESSION_NONE);

    expect(mbrTypeForFs('LVM2 PV')).toBe(0x8e);
    const pvDetection = detectPartitionFilesystem(imagePath, 0);
    expect(pvDetection).toMatchObject({ fsType: 'LVM2 PV', browsable: false });
    expect(pvDetection.reason).toMatch(/logical volumes/i);

    const parts = listLvmBrowsePartitions(imagePath, 0);
    expect(parts.map((p) => p.label)).toEqual(['opbsvg/root', 'opbsvg/multi', 'opbsvg/thinlv', 'opbsvg/otherpv']);
    const rootPart = parts[0];
    expect(rootPart).toMatchObject({
      partitionIndex: lvmLvPartitionIndex(0, 0),
      size: LVM_ROOT_SIZE,
      fsType: 'ext4',
      browsable: true
    });
    expect(parts[1].browsable).toBe(false);
    expect(parts[1].reason).toBeTruthy();
    expect(parts[2]).toMatchObject({ partitionIndex: lvmLvPartitionIndex(0, 2), fsType: 'LVM LV', browsable: false });
    expect(parts[2].reason).toMatch(/thin/);
    expect(parts[3].reason).toMatch(/another physical volume/);

    expect(detectPartitionFilesystem(imagePath, rootPart.partitionIndex)).toMatchObject({
      fsType: 'ext4',
      browsable: true
    });
    expect(detectPartitionFilesystem(imagePath, parts[2].partitionIndex)).toMatchObject({
      fsType: 'LVM LV',
      browsable: false
    });

    const session = openAnyBrowse(imagePath, rootPart.partitionIndex);
    expect(session.filesystem).toBe('ext');
    expect(readPath(session, 'hello.txt').equals(EXF4_HELLO)).toBe(true);
    const out = path.join(dir, 'lv-out');
    expect(extractPath(session, 'docs', out, [])).toBe(1);
    expect(fs.readFileSync(path.join(out, 'docs', 'notes.txt')).equals(EXF4_NOTES)).toBe(true);
  });
});
