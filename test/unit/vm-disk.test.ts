import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { newImageCipher } from '../../src/main/imaging/image-format';
import {
  defaultVmDiskOutputPath,
  planVmDiskConversion
} from '../../src/main/imaging/vm-disk';
import {
  replaceVirtualDiskFile,
  temporaryVirtualDiskPath
} from '../../src/main/utils/virtual-disk';
import { writeImageFromBytes } from '../helpers/opbs-image';

const MiB = 1048576;
const GiB = 1024 ** 3;
const RAW_SIZE = 4 * MiB;
const EXPECTED_AUTO_SIZE = 5 * MiB; // end 4 MiB + 1 MiB headroom, already MiB-aligned

describe('vm-disk conversion planner', () => {
  let dir: string;
  let imagePath: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-vmdisk-'));
    imagePath = path.join(dir, 'source.opbs');
    writeImageFromBytes(imagePath, Buffer.alloc(RAW_SIZE, 0x41), 64 * 1024);
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('derives a sibling .vhdx default output path', () => {
    expect(defaultVmDiskOutputPath(imagePath)).toBe(path.join(dir, 'source.vhdx'));
    expect(defaultVmDiskOutputPath(path.join(dir, 'archive.mrimgx'))).toBe(
      path.join(dir, 'archive.vhdx')
    );
  });

  it('plans all partitions into an auto-sized dynamic VHDX', () => {
    const output = path.join(dir, 'restored.vhdx');
    const plan = planVmDiskConversion(imagePath, output);
    expect(plan).toMatchObject({
      imagePath,
      outputPath: output,
      format: 'vhdx',
      type: 'dynamic',
      virtualSize: EXPECTED_AUTO_SIZE,
      targetPartitions: [0],
      totalImageBytes: RAW_SIZE,
      overwrite: false,
      replacesExisting: false,
      warnings: []
    });
    expect(plan.partitions).toHaveLength(1);
    expect(plan.partitions[0]).toMatchObject({ index: 0, size: RAW_SIZE, offsetOnDisk: 0 });
    expect(plan.config).toMatchObject({
      imagePath,
      targetPartitions: [0],
      verifyBeforeWrite: true,
      clearFreeSpace: true,
      targetVirtualDisk: {
        path: output,
        virtualSize: EXPECTED_AUTO_SIZE,
        format: 'vhdx',
        type: 'dynamic'
      },
      vmDiskConvert: { overwrite: false }
    });
    expect(plan.config.passphrase).toBeUndefined();
  });

  it('respects an explicit size/type and rejects undersized or invalid sizes', () => {
    const output = path.join(dir, 'fixed.vhd');
    const plan = planVmDiskConversion(imagePath, output, {
      type: 'fixed',
      virtualSize: 2 * GiB + 123
    });
    expect(plan.format).toBe('vhd');
    expect(plan.type).toBe('fixed');
    expect(plan.virtualSize).toBe(2 * GiB + MiB); // aligned up to MiB
    expect(plan.config.targetVirtualDisk).toMatchObject({ format: 'vhd', type: 'fixed' });

    expect(() => planVmDiskConversion(imagePath, output, { virtualSize: MiB })).toThrow(
      /too small for the image/
    );
    expect(() =>
      planVmDiskConversion(imagePath, output, { virtualSize: 0 })
    ).toThrow(/positive number of bytes/);
    expect(() =>
      planVmDiskConversion(imagePath, output, { type: 'sparse' as never })
    ).toThrow(/Invalid virtual disk type/);
  });

  it('refuses to replace an existing output unless overwrite is requested', () => {
    const output = path.join(dir, 'restored.vhdx');
    fs.writeFileSync(output, 'old-disk');
    expect(() => planVmDiskConversion(imagePath, output)).toThrow(/already exists/);

    const plan = planVmDiskConversion(imagePath, output, { overwrite: true });
    expect(plan.replacesExisting).toBe(true);
    expect(plan.overwrite).toBe(true);
    expect(plan.warnings.join(' ')).toMatch(/replaced only after the conversion succeeds/);
    expect(plan.config.vmDiskConvert).toEqual({ overwrite: true });
  });

  it('validates the output path, existing folder and source separation', () => {
    expect(() => planVmDiskConversion(imagePath, path.join(dir, 'disk.img'))).toThrow(
      /must be a \.vhd or \.vhdx file/
    );
    expect(() => planVmDiskConversion(imagePath, imagePath)).toThrow(
      /cannot be the source image/
    );
    expect(() =>
      planVmDiskConversion(imagePath, path.join(dir, 'missing', 'disk.vhdx'))
    ).toThrow(/output folder does not exist/);
    const outputDir = path.join(dir, 'folder.vhdx');
    fs.mkdirSync(outputDir);
    expect(() => planVmDiskConversion(imagePath, outputDir, { overwrite: true })).toThrow(
      /output path is a directory/
    );
    expect(() => planVmDiskConversion(path.join(dir, 'missing.opbs'), path.join(dir, 'x.vhdx'))).toThrow(
      /Image file does not exist/
    );
  });

  it('requires the passphrase for an encrypted image', () => {
    const encryptedPath = path.join(dir, 'encrypted.opbs');
    const cipher = newImageCipher('correct horse battery staple');
    writeImageFromBytes(encryptedPath, Buffer.alloc(RAW_SIZE, 0x42), 64 * 1024, undefined, {
      cipher
    });
    const output = path.join(dir, 'encrypted.vhdx');
    expect(() => planVmDiskConversion(encryptedPath, output)).toThrow(/encrypted.*passphrase/i);
    const plan = planVmDiskConversion(encryptedPath, output, {
      passphrase: 'correct horse battery staple'
    });
    expect(plan.config.passphrase).toBe('correct horse battery staple');
    expect(plan.virtualSize).toBe(EXPECTED_AUTO_SIZE);
  });
});

describe('VM disk temporary files', () => {
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-vmdisk-tmp-'));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('uses a unique sibling path with the same virtual-disk extension', () => {
    const finalPath = path.join(dir, 'target.vhdx');
    const a = temporaryVirtualDiskPath(finalPath, 'a');
    const b = temporaryVirtualDiskPath(finalPath, 'b');
    expect(path.dirname(a)).toBe(dir);
    expect(path.extname(a)).toBe('.vhdx');
    expect(path.basename(a)).toBe('.target.opbs-tmp-a.vhdx');
    expect(a).not.toBe(b);
    expect(a).not.toBe(finalPath);

    const vhd = temporaryVirtualDiskPath(path.join(dir, 'target.vhd'), 'c');
    expect(path.extname(vhd)).toBe('.vhd');
  });

  it('moves the completed disk into place and replaces an existing file', () => {
    const finalPath = path.join(dir, 'target.vhdx');
    const tempPath = temporaryVirtualDiskPath(finalPath, 'done');
    fs.writeFileSync(finalPath, 'old');
    fs.writeFileSync(tempPath, 'new');
    replaceVirtualDiskFile(tempPath, finalPath);
    expect(fs.readFileSync(finalPath, 'utf8')).toBe('new');
    expect(fs.existsSync(tempPath)).toBe(false);
  });
});
