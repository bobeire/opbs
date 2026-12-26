import { afterEach, describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  defaultHardwareAdaptForm,
  hardwareAdaptFormFromConfig,
  hardwareAdaptPayload
} from '../../src/renderer/lib/hardware-adapt';
import {
  buildElevatedScript,
  validateMediaDriverFolder
} from '../../src/main/utils/winpe-media';
import {
  recoveryDriverPayloadCopies,
  recoveryPayloadTextFiles
} from '../../src/main/recovery/winre-recovery';

const dirs: string[] = [];

function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-redeploy-gui-'));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('hardware adaptation GUI form conversion', () => {
  it('returns no payload unless enabled', () => {
    expect(hardwareAdaptPayload(defaultHardwareAdaptForm())).toBeUndefined();
  });

  it('builds the hardwareAdapt payload from enabled fields', () => {
    const form = defaultHardwareAdaptForm();
    form.enabled = true;
    form.driverPaths = ['D:\\Drivers\\storage', 'D:\\Drivers\\nic.inf'];
    form.allowUnsignedDrivers = true;
    form.repairBootCriticalServices = true;
    form.resetPnpDevices = true;
    form.refreshBootFiles = true;
    form.bootFirmware = 'uefi';
    form.windowsRoot = ' D:\\ ';
    form.bootPartitionRoot = ' S:\\ ';
    form.timeoutSeconds = '45';
    expect(hardwareAdaptPayload(form)).toEqual({
      driverPaths: ['D:\\Drivers\\storage', 'D:\\Drivers\\nic.inf'],
      allowUnsignedDrivers: true,
      repairBootCriticalServices: true,
      resetPnpDevices: true,
      refreshBootFiles: true,
      bootFirmware: 'uefi',
      bootPartitionRoot: 'S:\\',
      windowsRoot: 'D:\\',
      timeoutMs: 45000
    });
  });

  it('round-trips a loaded restore config', () => {
    const config = {
      driverPaths: ['E:\\OPBS-Drivers'],
      allowUnsignedDrivers: false,
      repairBootCriticalServices: true,
      refreshBootFiles: true,
      bootFirmware: 'bios',
      bootPartitionRoot: 'S:\\',
      timeoutMs: 60000
    };
    const form = hardwareAdaptFormFromConfig(config);
    expect(form.enabled).toBe(true);
    expect(form.driverPaths).toEqual(['E:\\OPBS-Drivers']);
    expect(form.timeoutSeconds).toBe('60');
    expect(hardwareAdaptPayload(form)).toEqual({
      driverPaths: ['E:\\OPBS-Drivers'],
      repairBootCriticalServices: true,
      refreshBootFiles: true,
      bootFirmware: 'bios',
      bootPartitionRoot: 'S:\\',
      timeoutMs: 60000
    });
  });
});

describe('OPBS-Drivers media folder', () => {
  it('validates driver folders recursively and rejects missing/empty folders', () => {
    const root = tempDir();
    const valid = path.join(root, 'OPBS-Drivers');
    fs.mkdirSync(path.join(valid, 'storage'), { recursive: true });
    fs.writeFileSync(path.join(valid, 'storage', 'disk.inf'), '[Version]\n');
    expect(validateMediaDriverFolder(valid)).toEqual({ ok: true, folder: valid });

    const empty = path.join(root, 'empty');
    fs.mkdirSync(empty);
    fs.writeFileSync(path.join(empty, 'readme.txt'), 'no inf');
    expect(validateMediaDriverFolder(empty)).toMatchObject({ ok: false });
    if (!validateMediaDriverFolder(empty).ok) {
      expect((validateMediaDriverFolder(empty) as { error: string }).error).toMatch(/No \.inf/);
    }

    const file = path.join(root, 'file.inf');
    fs.writeFileSync(file, '');
    expect(validateMediaDriverFolder(file)).toMatchObject({ ok: false });
    expect(validateMediaDriverFolder(path.join(root, 'missing'))).toMatchObject({ ok: false });
  });

  it('copies the staged driver folder to OPBS-Drivers before the WIM mount', () => {
    const script = buildElevatedScript({
      arch: 'amd64',
      format: 'iso',
      output: 'C:/out/opbs.iso',
      stage: 'C:/stage',
      adkCopype: 'C:/adk/copype.bat',
      adkDandISetEnv: 'C:/adk/DandISetEnv.bat',
      adkDism: 'C:/adk/dism.exe',
      adkMakeWinPEMedia: 'C:/adk/MakeWinPEMedia.cmd',
      payloadCopies: [],
      payloadTextFiles: [],
      startnetCmd: 'x',
      yesForUsb: false,
      driverFolderStaged: 'C:/stage/payload/OPBS-Drivers'
    });
    expect(script).toContain('Copying OPBS-Drivers to the recovery media');
    expect(script).toContain(`New-Item -ItemType Directory -Force -Path '${path.join('C:/stage', 'media', 'OPBS-Drivers')}'`);
    expect(script).toContain(`Copy-Item -Path '${path.join('C:/stage', 'payload', 'OPBS-Drivers')}\\*'`);
    expect(script).toContain(`-Destination '${path.join('C:/stage', 'media', 'OPBS-Drivers')}'`);
    expect(script.indexOf('Copying OPBS-Drivers')).toBeLessThan(script.indexOf('/Mount-Wim'));
    expect(script.indexOf('OPBS-Drivers')).toBeLessThan(script.indexOf('/Mount-Wim'));
  });
});

describe('staged recovery carries hardwareAdapt', () => {
  it('stages driver sources into the WinRE payload and rewrites OPBS-restore.json paths', () => {
    const root = tempDir();
    const drivers = path.join(root, 'OPBS-Drivers');
    fs.mkdirSync(drivers, { recursive: true });
    const config = {
      imagePath: 'D:\\backup.opbs',
      targetDiskIndex: 0,
      targetPartitions: [0, 1],
      hardwareAdapt: {
        driverPaths: [drivers],
        repairBootCriticalServices: true,
        refreshBootFiles: true
      }
    };
    const json = recoveryPayloadTextFiles(config as never).find(
      (f) => f.name === 'OPBS-restore.json'
    );
    expect(json).toBeDefined();
    expect(JSON.parse(json!.content)).toMatchObject({
      hardwareAdapt: {
        driverPaths: [`X:\\OPBS\\OPBS-Drivers\\0-OPBS-Drivers`],
        repairBootCriticalServices: true,
        refreshBootFiles: true
      }
    });
    expect(recoveryDriverPayloadCopies(config as never)).toEqual([
      { from: drivers, to: 'OPBS-Drivers/0-OPBS-Drivers' }
    ]);
  });
});
