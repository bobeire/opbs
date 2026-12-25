import { afterAll, describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  adaptRestoredWindows,
  buildBcdbootArgs,
  buildDismAddDriverArgs,
  parseInfServiceDeclarations,
  resolveRestoredWindowsRoot,
  runHardwareAdaptation,
  validateDriverSources,
  validateOfflineWindowsRoot,
  type AdaptCommandRunner
} from '../../src/main/imaging/hardware-adapt';

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-hwadapt-'));
afterAll(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

function fakeOfflineWindows(name: string): { root: string; windowsDir: string } {
  const root = path.join(tmpRoot, name);
  const windowsDir = path.join(root, 'Windows');
  fs.mkdirSync(path.join(windowsDir, 'System32', 'config'), { recursive: true });
  fs.writeFileSync(path.join(windowsDir, 'System32', 'config', 'SYSTEM'), 'hive');
  fs.writeFileSync(path.join(windowsDir, 'System32', 'ntoskrnl.exe'), 'kernel');
  return { root, windowsDir };
}

function driverFolder(name: string, infFiles: string[]): string {
  const dir = path.join(tmpRoot, name);
  fs.mkdirSync(dir, { recursive: true });
  for (const inf of infFiles) {
    const full = path.join(dir, inf);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, '[Version]\n');
  }
  return dir;
}

function okRunner(): { calls: Array<{ file: string; args: string[]; timeoutMs: number }>; runner: AdaptCommandRunner } {
  const calls: Array<{ file: string; args: string[]; timeoutMs: number }> = [];
  return {
    calls,
    runner: async (file, args, timeoutMs) => {
      calls.push({ file, args, timeoutMs });
      return { ok: true, exitCode: 0, stdout: 'The operation completed successfully.', stderr: '' };
    }
  };
}

describe('validateOfflineWindowsRoot', () => {
  it('accepts a root or its Windows directory and rejects missing markers', () => {
    const { root, windowsDir } = fakeOfflineWindows('win-valid');
    expect(validateOfflineWindowsRoot(root, {})).toMatchObject({ ok: true, root, windowsDir });
    const viaWindows = validateOfflineWindowsRoot(windowsDir, {});
    expect(viaWindows.ok).toBe(true);
    expect(viaWindows.root).toBe(root);
    expect(viaWindows.windowsDir).toBe(windowsDir);

    const empty = path.join(tmpRoot, 'not-windows');
    fs.mkdirSync(empty, { recursive: true });
    expect(validateOfflineWindowsRoot(empty, {}).error).toMatch(/No offline Windows installation/);
    expect(validateOfflineWindowsRoot('', {}).error).toMatch(/No offline Windows root/);
  });

  it('refuses the currently running Windows installation', () => {
    const { windowsDir } = fakeOfflineWindows('win-running');
    const res = validateOfflineWindowsRoot(windowsDir, { SystemRoot: windowsDir });
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/currently running Windows/);
  });
});

describe('validateDriverSources', () => {
  it('counts .inf files recursively and accepts individual .inf files', () => {
    const dir = driverFolder('drivers-mixed', ['net.inf', 'storage/nvme.inf', 'readme.txt']);
    const single = path.join(dir, 'net.inf');
    const res = validateDriverSources([dir, single, dir]);
    expect(res.ok).toBe(true);
    expect(res.sources).toHaveLength(2);
    expect(res.sources[0]).toMatchObject({ kind: 'directory', infCount: 2 });
    expect(res.sources[1]).toMatchObject({ kind: 'file', infCount: 1, path: single });
  });

  it('rejects empty/missing folders, non-inf files and empty input', () => {
    const empty = driverFolder('drivers-empty', ['readme.txt']);
    const missing = path.join(tmpRoot, 'drivers-missing');
    const res = validateDriverSources([empty, missing, path.join(empty, 'readme.txt'), '']);
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/No \.inf driver files found/);
    expect(res.error).toMatch(/Driver source not found/);
    expect(res.error).toMatch(/must be a \.inf file or a folder/);
    expect(validateDriverSources([]).error).toMatch(/At least one driver/);
  });
});

describe('buildDismAddDriverArgs', () => {
  it('builds folder and single-file DISM arguments, with optional ForceUnsigned', () => {
    const dir = driverFolder('drivers-args', ['a.inf']);
    const file = path.join(dir, 'a.inf');
    expect(buildDismAddDriverArgs('E:\\', { path: dir, kind: 'directory', infCount: 1 })).toEqual([
      '/English',
      '/Image:E:\\',
      '/Add-Driver',
      `/Driver:${dir}`,
      '/Recurse'
    ]);
    expect(
      buildDismAddDriverArgs('E:\\', { path: file, kind: 'file', infCount: 1 }, true)
    ).toEqual(['/English', '/Image:E:\\', '/Add-Driver', `/Driver:${file}`, '/ForceUnsigned']);
  });
});

describe('runHardwareAdaptation', () => {
  it('runs DISM /Add-Driver for each source in order and reports results', async () => {
    const { root } = fakeOfflineWindows('win-run');
    const d1 = driverFolder('drivers-run-1', ['net.inf', 'sub/storage.inf']);
    const infFile = driverFolder('drivers-run-2', ['chipset.inf']);
    const file = path.join(infFile, 'chipset.inf');
    const { calls, runner } = okRunner();
    const progress: string[] = [];
    const res = await runHardwareAdaptation({
      windowsRoot: root,
      config: { driverPaths: [d1, file], allowUnsignedDrivers: true, timeoutMs: 1234 },
      runCommand: runner,
      dismPath: 'Dism.exe',
      platform: 'win32',
      env: {},
      onProgress: (m) => progress.push(m)
    });
    expect(res.ok).toBe(true);
    expect(res.attempted).toBe(true);
    expect(res.windowsRoot).toBe(root);
    expect(res.drivers).toHaveLength(2);
    expect(res.drivers.every((d) => d.ok && d.exitCode === 0)).toBe(true);
    expect(calls).toEqual([
      {
        file: 'Dism.exe',
        args: ['/English', `/Image:${root}`, '/Add-Driver', `/Driver:${d1}`, '/Recurse', '/ForceUnsigned'],
        timeoutMs: 1234
      },
      {
        file: 'Dism.exe',
        args: ['/English', `/Image:${root}`, '/Add-Driver', `/Driver:${file}`, '/ForceUnsigned'],
        timeoutMs: 1234
      }
    ]);
    expect(res.warnings.join(' ')).toMatch(/Unsigned drivers were allowed/);
    expect(progress).toHaveLength(2);
  });

  it('stops on a failed DISM command and includes the output tail', async () => {
    const { root } = fakeOfflineWindows('win-fail');
    const d1 = driverFolder('drivers-fail-1', ['one.inf']);
    const d2 = driverFolder('drivers-fail-2', ['two.inf']);
    const calls: string[] = [];
    const runner: AdaptCommandRunner = async (_file, args) => {
      calls.push(args.join(' '));
      if (args.some((a) => a.includes(d2))) {
        return {
          ok: false,
          exitCode: 50,
          stdout: 'Error: 50\r\nThe driver package is not digitally signed.\r\n',
          stderr: ''
        };
      }
      return { ok: true, exitCode: 0, stdout: 'ok', stderr: '' };
    };
    const res = await runHardwareAdaptation({
      windowsRoot: root,
      config: { driverPaths: [d1, d2] },
      runCommand: runner,
      platform: 'win32',
      env: {}
    });
    expect(res.ok).toBe(false);
    expect(res.attempted).toBe(true);
    expect(res.drivers).toHaveLength(2);
    expect(res.drivers[0].ok).toBe(true);
    expect(res.drivers[1].ok).toBe(false);
    expect(res.drivers[1].exitCode).toBe(50);
    expect(res.error).toMatch(/DISM \/Add-Driver failed/);
    expect(res.error).toMatch(/not digitally signed/);
    expect(calls).toHaveLength(2);
    expect(res.warnings.join(' ')).toMatch(/stopped/);
  });

  it('refuses non-Windows platforms and invalid config before invoking DISM', async () => {
    const { root } = fakeOfflineWindows('win-platform');
    const d = driverFolder('drivers-platform', ['x.inf']);
    const runner: AdaptCommandRunner = async () => {
      throw new Error('runner should not be called');
    };
    const linux = await runHardwareAdaptation({
      windowsRoot: root,
      config: { driverPaths: [d] },
      runCommand: runner,
      platform: 'linux',
      env: {}
    });
    expect(linux.ok).toBe(false);
    expect(linux.attempted).toBe(false);
    expect(linux.error).toMatch(/only available on Windows/);

    const missing = await runHardwareAdaptation({
      windowsRoot: root,
      config: { driverPaths: [path.join(tmpRoot, 'missing-driver')] },
      runCommand: runner,
      platform: 'win32',
      env: {}
    });
    expect(missing.ok).toBe(false);
    expect(missing.attempted).toBe(false);
    expect(missing.error).toMatch(/Driver source not found/);
  });
});

describe('resolveRestoredWindowsRoot', () => {
  it('discovers the Windows volume among restored target partitions and ignores data volumes', async () => {
    const win = fakeOfflineWindows('win-discover');
    const data = path.join(tmpRoot, 'data-volume');
    fs.mkdirSync(data, { recursive: true });
    const targets = [
      { diskIndex: 2, partitionIndex: 0, offset: 1048576, label: 'EFI' },
      { diskIndex: 2, partitionIndex: 1, offset: 104857600, label: 'Windows' },
      { diskIndex: 2, partitionIndex: 2, offset: 2147483648, label: 'Data' }
    ];
    const res = await resolveRestoredWindowsRoot({
      config: { driverPaths: ['dummy'] },
      targets,
      native: {
        getVolumePath: (_disk, offset) =>
          offset === 104857600 ? win.root : offset === 1048576 ? data : data
      },
      platform: 'win32',
      env: {},
      waitForVolumesMs: 0
    });
    expect(res.ok).toBe(true);
    expect(res.root).toBe(win.root);
    expect(res.cleanup).toBeUndefined();
  });

  it('waits for a delayed volume, refuses multiples, and reports no volume/no Windows', async () => {
    const win = fakeOfflineWindows('win-delay');
    const target = { diskIndex: 1, partitionIndex: 0, offset: 1048576, label: 'Windows' };
    let calls = 0;
    const sleeps: number[] = [];
    const delayed = await resolveRestoredWindowsRoot({
      config: { driverPaths: ['dummy'] },
      targets: [target],
      native: {
        getVolumePath: () => {
          calls++;
          return calls >= 3 ? win.root : '';
        }
      },
      platform: 'win32',
      env: {},
      waitForVolumesMs: 5000,
      sleep: async (ms) => {
        sleeps.push(ms);
      }
    });
    expect(delayed.ok).toBe(true);
    expect(delayed.root).toBe(win.root);
    expect(calls).toBe(3);
    expect(sleeps.length).toBe(2);

    const none = await resolveRestoredWindowsRoot({
      config: { driverPaths: ['dummy'] },
      targets: [target],
      native: { getVolumePath: () => '' },
      platform: 'win32',
      env: {},
      waitForVolumesMs: 0
    });
    expect(none.ok).toBe(false);
    expect(none.error).toMatch(/None of the 1 restored partition/);

    const data = path.join(tmpRoot, 'not-win');
    fs.mkdirSync(data, { recursive: true });
    const notWin = await resolveRestoredWindowsRoot({
      config: { driverPaths: ['dummy'] },
      targets: [target],
      native: { getVolumePath: () => data },
      platform: 'win32',
      env: {},
      waitForVolumesMs: 0
    });
    expect(notWin.ok).toBe(false);
    expect(notWin.error).toMatch(/contains a complete offline Windows installation/);

    const win2 = fakeOfflineWindows('win-other');
    const multiple = await resolveRestoredWindowsRoot({
      config: { driverPaths: ['dummy'] },
      targets: [
        { diskIndex: 1, partitionIndex: 0, offset: 0, label: 'Win A' },
        { diskIndex: 1, partitionIndex: 1, offset: 1000, label: 'Win B' }
      ],
      native: { getVolumePath: (_d, off) => (off === 0 ? win.root : win2.root) },
      platform: 'win32',
      env: {},
      waitForVolumesMs: 0
    });
    expect(multiple.ok).toBe(false);
    expect(multiple.error).toMatch(/Multiple restored Windows installations/);
  });

  it('mounts a volume GUID path at a temporary letter and cleans it up', async () => {
    const win = fakeOfflineWindows('win-guid');
    const volumePath = '\\\\?\\Volume{11111111-2222-3333-4444-555555555555}\\';
    let mountedLetter = '';
    const mountCalls: string[][] = [];
    const fakeFs = {
      existsSync: (p: string) => {
        if (/^[A-Z]:\\$/.test(p)) {
          return !!mountedLetter && p.startsWith(mountedLetter);
        }
        return false;
      },
      statSync: (p: string) => {
        const ok =
          p.startsWith(volumePath) || (mountedLetter !== '' && p.startsWith(`${mountedLetter}\\`));
        if (!ok) throw new Error('ENOENT');
        return { isFile: () => true, isDirectory: () => false };
      },
      readdirSync: () => []
    };
    const runner: AdaptCommandRunner = async (file, args) => {
      mountCalls.push([file, ...args]);
      if (args[1] === '/D') {
        mountedLetter = '';
        return { ok: true, exitCode: 0, stdout: '', stderr: '' };
      }
      mountedLetter = args[0];
      return { ok: true, exitCode: 0, stdout: '', stderr: '' };
    };
    const res = await resolveRestoredWindowsRoot({
      config: { driverPaths: ['dummy'] },
      targets: [{ diskIndex: 0, partitionIndex: 1, offset: 1234, label: 'Windows' }],
      native: { getVolumePath: () => volumePath },
      fsProbe: fakeFs as unknown as Pick<typeof fs, 'existsSync' | 'statSync' | 'readdirSync'>,
      platform: 'win32',
      env: {},
      waitForVolumesMs: 0,
      mountvolPath: 'mountvol.exe',
      runCommand: runner
    });
    expect(res.ok).toBe(true);
    expect(res.root).toBe('Z:\\');
    expect(res.temporaryDriveLetter).toBe('Z');
    expect(res.volumePath).toBe(volumePath);
    expect(typeof res.cleanup).toBe('function');
    if (res.cleanup) await res.cleanup();
    expect(mountCalls[mountCalls.length - 1]).toEqual(['mountvol.exe', 'Z:', '/D']);
    expect(mountedLetter).toBe('');
    // win fixture is only for consistent path creation; no real files needed.
    expect(fs.existsSync(win.root)).toBe(true);
  });

  it('uses an explicit windowsRoot without discovery', async () => {
    const { root } = fakeOfflineWindows('win-explicit');
    let called = false;
    const res = await resolveRestoredWindowsRoot({
      config: { driverPaths: ['dummy'], windowsRoot: root },
      targets: [],
      native: {
        getVolumePath: () => {
          called = true;
          return '';
        }
      },
      platform: 'win32',
      env: {},
      waitForVolumesMs: 0
    });
    expect(res.ok).toBe(true);
    expect(res.root).toBe(root);
    expect(called).toBe(false);
  });
});

describe('adaptRestoredWindows', () => {
  it('runs DISM on the discovered root and returns the combined result', async () => {
    const { root } = fakeOfflineWindows('win-adapt');
    const driver = driverFolder('drivers-adapt', ['net.inf']);
    const { calls, runner } = okRunner();
    const res = await adaptRestoredWindows({
      config: { driverPaths: [driver] },
      targets: [{ diskIndex: 0, partitionIndex: 0, offset: 4096, label: 'Windows' }],
      native: { getVolumePath: () => root },
      platform: 'win32',
      env: {},
      waitForVolumesMs: 0,
      dismPath: 'Dism.exe',
      runCommand: runner
    });
    expect(res.ok).toBe(true);
    expect(res.windowsRoot).toBe(root);
    expect(calls).toHaveLength(1);
    expect(calls[0].args).toContain(`/Image:${root}`);
  });

  it('reports discovery failure cleanly without invoking DISM', async () => {
    const runner: AdaptCommandRunner = async () => {
      throw new Error('should not run');
    };
    const res = await adaptRestoredWindows({
      config: { driverPaths: [driverFolder('drivers-adapt-fail', ['x.inf'])] },
      targets: [{ diskIndex: 0, partitionIndex: 0, offset: 0, label: 'Windows' }],
      native: { getVolumePath: () => '' },
      platform: 'win32',
      env: {},
      waitForVolumesMs: 0,
      runCommand: runner
    });
    expect(res.ok).toBe(false);
    expect(res.attempted).toBe(false);
    expect(res.drivers).toEqual([]);
    expect(res.error).toMatch(/None of the 1 restored partition/);
  });
});

function serviceInf(services: Array<{ name: string; startType?: number; errorControl?: number }>): string {
  const sections: string[] = ['[Version]', 'Signature="$Windows NT$"', '', '[Install.Services]'];
  for (const svc of services) {
    sections.push(`AddService = ${svc.name}, 0x00000002, ${svc.name}_Service`);
  }
  for (const svc of services) {
    sections.push('', `[${svc.name}_Service]`);
    if (svc.startType !== undefined) sections.push(`StartType = ${svc.startType}`);
    if (svc.errorControl !== undefined) sections.push(`ErrorControl = ${svc.errorControl}`);
    sections.push(`ServiceBinary = %12%\\${svc.name}.sys`);
  }
  return sections.join('\r\n');
}

interface MockRegOptions {
  serviceStart?: number | ((service: string) => number | undefined);
  missingServices?: string[];
  failLoad?: boolean;
  failUnload?: boolean;
  pnpChildren?: string[];
  failEnumQuery?: boolean;
}

function mockRegistryRunner(opts: MockRegOptions = {}) {
  const regCalls: string[][] = [];
  const state = {
    hiveLoaded: false,
    unloaded: false,
    starts: new Map<string, number | undefined>(),
    missing: new Set(opts.missingServices ?? []),
    deleted: [] as string[]
  };
  const getStart = (service: string): number | undefined => {
    if (state.starts.has(service)) return state.starts.get(service);
    if (typeof opts.serviceStart === 'function') return opts.serviceStart(service);
    return opts.serviceStart ?? 3;
  };
  const runner: AdaptCommandRunner = async (file, args) => {
    if (file.toLowerCase().endsWith('dism.exe')) {
      return { ok: true, exitCode: 0, stdout: 'The operation completed successfully.', stderr: '' };
    }
    regCalls.push([file, ...args]);
    const op = args[0]?.toLowerCase();
    if (op === 'load') {
      if (opts.failLoad) return { ok: false, exitCode: 1, stdout: '', stderr: 'ERROR: The process cannot access the file because it is being used by another process.' };
      state.hiveLoaded = true;
      return { ok: true, exitCode: 0, stdout: 'The operation completed successfully.\r\n', stderr: '' };
    }
    if (op === 'unload') {
      if (opts.failUnload) return { ok: false, exitCode: 1, stdout: '', stderr: 'ERROR: Access is denied.' };
      state.hiveLoaded = false;
      state.unloaded = true;
      return { ok: true, exitCode: 0, stdout: 'The operation completed successfully.\r\n', stderr: '' };
    }
    if (op === 'query') {
      const key = args[1] ?? '';
      if (key.toLowerCase().endsWith('\\enum')) {
        if (opts.failEnumQuery) {
          return { ok: false, exitCode: 1, stdout: '', stderr: 'ERROR: Access is denied.' };
        }
        const full = `HKEY_LOCAL_MACHINE\\${key.slice('HKLM\\'.length)}`;
        const lines = [
          full,
          ...(opts.pnpChildren ?? ['ACPI', 'PCI', 'USB']).map((child) => `${full}\\${child}`)
        ];
        return { ok: true, exitCode: 0, stdout: `${lines.join('\r\n')}\r\n`, stderr: '' };
      }
      if (key.endsWith('\\Select')) {
        return {
          ok: true,
          exitCode: 0,
          stdout: `${key}\r\n    Current    REG_DWORD    0x1\r\n`,
          stderr: ''
        };
      }
      const service = key.split('\\Services\\')[1] ?? '';
      if (!service || state.missing.has(service)) {
        return { ok: false, exitCode: 1, stdout: '', stderr: 'ERROR: The system was unable to find the specified registry key or value.\r\n' };
      }
      const start = getStart(service);
      const lines = [key];
      if (start !== undefined) lines.push(`    Start    REG_DWORD    0x${start.toString(16)}`);
      lines.push('    Group    REG_SZ    SCSI miniport');
      lines.push('    ErrorControl    REG_DWORD    0x1');
      return { ok: true, exitCode: 0, stdout: `${lines.join('\r\n')}\r\n`, stderr: '' };
    }
    if (op === 'delete') {
      const key = args[1] ?? '';
      const child = key.split('\\Enum\\')[1] ?? key;
      state.deleted.push(child);
      return { ok: true, exitCode: 0, stdout: 'The operation completed successfully.\r\n', stderr: '' };
    }
    if (op === 'add') {
      const key = args[1] ?? '';
      const service = key.split('\\Services\\')[1] ?? '';
      const vIdx = args.indexOf('/v');
      const dIdx = args.indexOf('/d');
      if (args[vIdx + 1] === 'Start' && dIdx >= 0) {
        state.starts.set(service, Number(args[dIdx + 1]));
      }
      return { ok: true, exitCode: 0, stdout: 'The operation completed successfully.\r\n', stderr: '' };
    }
    return { ok: false, exitCode: 1, stdout: '', stderr: 'unknown reg operation' };
  };
  return { runner, regCalls, state };
}

describe('Phase 2 offline boot-service checks', () => {
  it('parses AddService StartType/ErrorControl from ASCII and UTF-16LE INFs', () => {
    const dir = path.join(tmpRoot, 'inf-parse');
    fs.mkdirSync(dir, { recursive: true });
    const ascii = path.join(dir, 'storage.inf');
    fs.writeFileSync(ascii, serviceInf([
      { name: 'myboot', startType: 0, errorControl: 1 },
      { name: 'mysystem', startType: 1, errorControl: 2 },
      { name: 'mydemand', startType: 3 }
    ]));
    const decls = parseInfServiceDeclarations(ascii);
    expect(decls).toHaveLength(3);
    expect(decls.find((d) => d.serviceName === 'myboot')).toMatchObject({ startType: 0, errorControl: 1 });
    expect(decls.find((d) => d.serviceName === 'mysystem')).toMatchObject({ startType: 1, errorControl: 2 });
    expect(decls.find((d) => d.serviceName === 'mydemand')).toMatchObject({ startType: 3 });

    const utf16 = path.join(dir, 'utf16.inf');
    const content = serviceInf([{ name: 'bootfromutf16', startType: 0 }]);
    fs.writeFileSync(utf16, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(content, 'utf16le')]));
    expect(parseInfServiceDeclarations(utf16)).toEqual([
      expect.objectContaining({ serviceName: 'bootfromutf16', startType: 0 })
    ]);
  });

  it('reports a boot-critical service whose offline Start is demand-start without changing it by default', async () => {
    const { root } = fakeOfflineWindows('win-reg-report');
    const dir = path.join(tmpRoot, 'drivers-reg-report');
    fs.mkdirSync(dir, { recursive: true });
    const inf = path.join(dir, 'storage.inf');
    fs.writeFileSync(inf, serviceInf([{ name: 'myboot', startType: 0, errorControl: 1 }]));
    const mock = mockRegistryRunner({ serviceStart: 3 });
    const res = await runHardwareAdaptation({
      windowsRoot: root,
      config: { driverPaths: [dir] },
      runCommand: mock.runner,
      dismPath: 'Dism.exe',
      platform: 'win32',
      env: { SystemRoot: process.env.SystemRoot ?? 'C:\\Windows' }
    });
    expect(res.ok).toBe(true);
    expect(res.bootServices).toMatchObject({ checked: true, controlSet: 'ControlSet001' });
    expect(res.bootServices?.services).toEqual([
      expect.objectContaining({
        service: 'myboot',
        declaredStartType: 0,
        offlineStart: 3,
        status: 'mismatch',
        group: 'SCSI miniport',
        errorControl: 1
      })
    ]);
    expect(res.bootServices?.modified).toEqual([]);
    expect(res.warnings.join(' ')).toMatch(/not boot-start/);
    expect(res.warnings.join(' ')).toMatch(/repairBootCriticalServices/);
    expect(mock.regCalls.some((c) => c[1] === 'add')).toBe(false);
    expect(mock.regCalls.some((c) => c[1] === 'unload')).toBe(true);
    expect(mock.state.hiveLoaded).toBe(false);
  });

  it('repairs Start to the INF StartType when requested and verifies it, then unloads', async () => {
    const { root } = fakeOfflineWindows('win-reg-repair');
    const dir = path.join(tmpRoot, 'drivers-reg-repair');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'storage.inf'),
      serviceInf([
        { name: 'myboot', startType: 0, errorControl: 1 },
        { name: 'mysystem', startType: 1, errorControl: 1 }
      ])
    );
    const mock = mockRegistryRunner({
      serviceStart: (svc) => (svc === 'myboot' ? 3 : 0)
    });
    const res = await runHardwareAdaptation({
      windowsRoot: root,
      config: { driverPaths: [dir], repairBootCriticalServices: true },
      runCommand: mock.runner,
      dismPath: 'Dism.exe',
      platform: 'win32',
      env: { SystemRoot: process.env.SystemRoot ?? 'C:\\Windows' }
    });
    expect(res.ok).toBe(true);
    const services = res.bootServices?.services ?? [];
    expect(services.find((s) => s.service === 'myboot')).toMatchObject({
      status: 'repaired',
      offlineStart: 0,
      declaredStartType: 0
    });
    expect(services.find((s) => s.service === 'mysystem')).toMatchObject({
      status: 'ok',
      offlineStart: 0,
      declaredStartType: 1
    });
    expect(res.bootServices?.modified).toEqual([
      { service: 'myboot', value: 'Start', from: '3', to: '0' }
    ]);
    expect(res.warnings.join(' ')).toMatch(/Repaired offline boot-critical service myboot: Start 3 -> 0/);
    const addCall = mock.regCalls.find((c) => c[1] === 'add');
    expect(addCall).toBeDefined();
    expect(addCall?.slice(-7)).toEqual(['/v', 'Start', '/t', 'REG_DWORD', '/d', '0', '/f']);
    expect(mock.regCalls.some((c) => c[1] === 'unload')).toBe(true);
    expect(mock.state.hiveLoaded).toBe(false);
  });

  it('warns when a boot-critical service has no offline Services entry', async () => {
    const { root } = fakeOfflineWindows('win-reg-missing');
    const dir = path.join(tmpRoot, 'drivers-reg-missing');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'storage.inf'), serviceInf([{ name: 'missingdrv', startType: 0 }]));
    const mock = mockRegistryRunner({ missingServices: ['missingdrv'] });
    const res = await runHardwareAdaptation({
      windowsRoot: root,
      config: { driverPaths: [dir] },
      runCommand: mock.runner,
      dismPath: 'Dism.exe',
      platform: 'win32',
      env: { SystemRoot: process.env.SystemRoot ?? 'C:\\Windows' }
    });
    expect(res.ok).toBe(true);
    expect(res.bootServices?.services[0]).toMatchObject({ service: 'missingdrv', status: 'missing' });
    expect(res.warnings.join(' ')).toMatch(/has no ControlSet001\\Services entry/);
    expect(mock.state.hiveLoaded).toBe(false);
  });

  it('fails when repair was requested but the hive cannot load, and when unload fails after checking', async () => {
    const { root } = fakeOfflineWindows('win-reg-fail');
    const dir = path.join(tmpRoot, 'drivers-reg-fail');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'storage.inf'), serviceInf([{ name: 'myboot', startType: 0 }]));

    const loadFail = mockRegistryRunner({ failLoad: true });
    const resLoad = await runHardwareAdaptation({
      windowsRoot: root,
      config: { driverPaths: [dir], repairBootCriticalServices: true },
      runCommand: loadFail.runner,
      dismPath: 'Dism.exe',
      platform: 'win32',
      env: { SystemRoot: process.env.SystemRoot ?? 'C:\\Windows' }
    });
    expect(resLoad.ok).toBe(false);
    expect(resLoad.error).toMatch(/Could not load the offline SYSTEM hive/);
    expect(resLoad.bootServices?.checked).toBe(false);

    // Report-only mode still succeeds with a warning when the hive cannot load.
    const reportOnly = mockRegistryRunner({ failLoad: true });
    const resReport = await runHardwareAdaptation({
      windowsRoot: root,
      config: { driverPaths: [dir] },
      runCommand: reportOnly.runner,
      dismPath: 'Dism.exe',
      platform: 'win32',
      env: { SystemRoot: process.env.SystemRoot ?? 'C:\\Windows' }
    });
    expect(resReport.ok).toBe(true);
    expect(resReport.warnings.join(' ')).toMatch(/Could not load the offline SYSTEM hive/);

    const unloadFail = mockRegistryRunner({ serviceStart: 0, failUnload: true });
    const resUnload = await runHardwareAdaptation({
      windowsRoot: root,
      config: { driverPaths: [dir] },
      runCommand: unloadFail.runner,
      dismPath: 'Dism.exe',
      platform: 'win32',
      env: { SystemRoot: process.env.SystemRoot ?? 'C:\\Windows' }
    });
    expect(resUnload.ok).toBe(false);
    expect(resUnload.error).toMatch(/Could not unload the offline SYSTEM hive/);
    expect(resUnload.bootServices?.checked).toBe(true);
  });
});

describe('Phase 2 offline PnP device reset (opt-in)', () => {
  it('backs up the SYSTEM hive, removes stale Enum enumerators and keeps ROOT/SWD', async () => {
    const { root, windowsDir } = fakeOfflineWindows('win-pnp-reset');
    const dir = path.join(tmpRoot, 'drivers-pnp-reset');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'plain.inf'), '[Version]\r\nSignature="$Windows NT$"\r\n');
    const mock = mockRegistryRunner({
      pnpChildren: ['USB', 'ACPI', 'ROOT', 'SWD', 'PCI']
    });
    const res = await runHardwareAdaptation({
      windowsRoot: root,
      config: { driverPaths: [dir], resetPnpDevices: true },
      runCommand: mock.runner,
      dismPath: 'Dism.exe',
      platform: 'win32',
      env: { SystemRoot: process.env.SystemRoot ?? 'C:\\Windows' }
    });
    expect(res.ok).toBe(true);
    expect(res.bootServices?.checked).toBe(true);
    expect(res.bootServices?.pnpDevices).toMatchObject({
      requested: true,
      performed: true,
      removed: ['ACPI', 'PCI', 'USB'],
      kept: ['ROOT', 'SWD']
    });
    expect(mock.state.deleted).toEqual(['ACPI', 'PCI', 'USB']);
    expect(mock.state.hiveLoaded).toBe(false);
    const backupPath = res.bootServices?.pnpDevices?.backupPath ?? '';
    expect(fs.existsSync(backupPath)).toBe(true);
    expect(fs.readFileSync(backupPath, 'utf8')).toBe('hive');
    expect(backupPath.startsWith(path.join(windowsDir, 'System32', 'config'))).toBe(true);
    expect(res.warnings.join(' ')).toMatch(/Offline PnP device state reset: removed 3 Enum enumerator key/);
    expect(res.warnings.join(' ')).toMatch(/SYSTEM hive backup/);
  });

  it('does not back up or query Enum unless resetPnpDevices is requested', async () => {
    const { root } = fakeOfflineWindows('win-pnp-off');
    const dir = path.join(tmpRoot, 'drivers-pnp-off');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'plain.inf'), '[Version]\r\nSignature="$Windows NT$"\r\n');
    const mock = mockRegistryRunner();
    const res = await runHardwareAdaptation({
      windowsRoot: root,
      config: { driverPaths: [dir] },
      runCommand: mock.runner,
      dismPath: 'Dism.exe',
      platform: 'win32',
      env: { SystemRoot: process.env.SystemRoot ?? 'C:\\Windows' }
    });
    expect(res.ok).toBe(true);
    expect(res.bootServices).toBeUndefined();
    expect(mock.regCalls).toEqual([]);
  });

  it('fails the requested reset (and still unloads the hive) when Enum cannot be listed', async () => {
    const { root } = fakeOfflineWindows('win-pnp-fail');
    const dir = path.join(tmpRoot, 'drivers-pnp-fail');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'plain.inf'), '[Version]\r\nSignature="$Windows NT$"\r\n');
    const mock = mockRegistryRunner({ failEnumQuery: true });
    const res = await runHardwareAdaptation({
      windowsRoot: root,
      config: { driverPaths: [dir], resetPnpDevices: true },
      runCommand: mock.runner,
      dismPath: 'Dism.exe',
      platform: 'win32',
      env: { SystemRoot: process.env.SystemRoot ?? 'C:\\Windows' }
    });
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/Could not list the offline ControlSet001\\Enum key/);
    expect(res.bootServices?.pnpDevices).toMatchObject({ requested: true, performed: false, removed: [] });
    expect(mock.state.hiveLoaded).toBe(false);
    expect(mock.regCalls.some((c) => c[1] === 'unload')).toBe(true);
  });
});

describe('Phase 3 bcdboot boot-file refresh', () => {
  it('builds bcdboot arguments with a drive-letter /s target', () => {
    expect(buildBcdbootArgs('E:\\Windows', 's', 'uefi')).toEqual([
      'E:\\Windows',
      '/s',
      'S:',
      '/f',
      'UEFI'
    ]);
    expect(buildBcdbootArgs('E:\\Windows', 'S:\\', 'bios')).toEqual([
      'E:\\Windows',
      '/s',
      'S:',
      '/f',
      'BIOS'
    ]);
    expect(() => buildBcdbootArgs('E:\\Windows', '', 'uefi')).toThrow(/drive letter/);
  });

  it('refreshes boot files after DISM and verifies the BCD file', async () => {
    const { root, windowsDir } = fakeOfflineWindows('win-boot-run');
    const esp = path.join(tmpRoot, 'esp-boot-run');
    fs.mkdirSync(path.join(esp, 'EFI', 'Microsoft', 'Boot'), { recursive: true });
    fs.writeFileSync(path.join(esp, 'EFI', 'Microsoft', 'Boot', 'BCD'), 'bcd');
    const dir = driverFolder('drivers-boot-run', ['plain.inf']);
    const { calls, runner } = okRunner();
    const progress: string[] = [];
    const res = await runHardwareAdaptation({
      windowsRoot: root,
      config: { driverPaths: [dir], refreshBootFiles: true },
      bootRefreshTarget: { firmware: 'uefi', root: esp, driveLetter: 'S' },
      runCommand: runner,
      dismPath: 'Dism.exe',
      platform: 'win32',
      env: {},
      onProgress: (m) => progress.push(m)
    });
    expect(res.ok).toBe(true);
    expect(res.windowsRoot).toBe(root);
    expect(res.bootRefresh).toMatchObject({
      requested: true,
      performed: true,
      firmware: 'uefi',
      windowsDir,
      bootPartitionRoot: esp,
      driveLetter: 'S',
      exitCode: 0,
      verified: true
    });
    expect(calls.map((c) => c.file)).toEqual(['Dism.exe', 'bcdboot.exe']);
    expect(calls[1].args).toEqual([windowsDir, '/s', 'S:', '/f', 'UEFI']);
    expect(calls[1].timeoutMs).toBeLessThanOrEqual(120_000);
    expect(progress.some((m) => /Refreshing UEFI boot files/.test(m))).toBe(true);
  });

  it('reports a failed bcdboot command as an adaptation failure', async () => {
    const { root } = fakeOfflineWindows('win-boot-fail');
    const esp = path.join(tmpRoot, 'esp-boot-fail');
    fs.mkdirSync(path.join(esp, 'EFI'), { recursive: true });
    const dir = driverFolder('drivers-boot-fail', ['plain.inf']);
    const calls: string[] = [];
    const runner: AdaptCommandRunner = async (file, args) => {
      calls.push(`${file} ${args.join(' ')}`);
      if (file.toLowerCase().includes('bcdboot')) {
        return {
          ok: false,
          exitCode: 1,
          stdout: '',
          stderr: 'Failure when attempting to copy boot files.'
        };
      }
      return { ok: true, exitCode: 0, stdout: 'ok', stderr: '' };
    };
    const res = await runHardwareAdaptation({
      windowsRoot: root,
      config: { driverPaths: [dir], refreshBootFiles: true },
      bootRefreshTarget: { firmware: 'uefi', root: esp, driveLetter: 'S' },
      runCommand: runner,
      dismPath: 'Dism.exe',
      platform: 'win32',
      env: {}
    });
    expect(res.ok).toBe(false);
    expect(res.attempted).toBe(true);
    expect(res.drivers).toHaveLength(1);
    expect(res.drivers[0].ok).toBe(true);
    expect(res.bootRefresh).toMatchObject({
      requested: true,
      performed: false,
      firmware: 'uefi',
      bootPartitionRoot: esp,
      driveLetter: 'S',
      exitCode: 1
    });
    expect(res.bootRefresh?.error).toMatch(/bcdboot failed/);
    expect(res.bootRefresh?.error).toMatch(/Failure when attempting to copy boot files/);
    expect(res.error).toBe(res.bootRefresh?.error);
    expect(calls.some((c) => c.includes('/s S: /f UEFI'))).toBe(true);
  });

  it('fails a requested refresh when no boot target was resolved', async () => {
    const { root } = fakeOfflineWindows('win-boot-missing');
    const dir = driverFolder('drivers-boot-missing', ['plain.inf']);
    const { calls, runner } = okRunner();
    const res = await runHardwareAdaptation({
      windowsRoot: root,
      config: { driverPaths: [dir], refreshBootFiles: true },
      runCommand: runner,
      dismPath: 'Dism.exe',
      platform: 'win32',
      env: {}
    });
    expect(res.ok).toBe(false);
    expect(res.attempted).toBe(true);
    expect(res.bootRefresh).toBeUndefined();
    expect(res.error).toMatch(/no restored boot\/system partition was resolved/);
    expect(calls).toHaveLength(1);
    expect(calls[0].file).toBe('Dism.exe');
  });

  function guidVolumeFixture(opts: { winHasBiosBoot?: boolean } = {}) {
    const WIN_VOL = '\\\\?\\Volume{11111111-1111-1111-1111-111111111111}\\';
    const ESP_VOL = '\\\\?\\Volume{22222222-2222-2222-2222-222222222222}\\';
    const mounts = new Map<string, string>();
    const calls: Array<{ file: string; args: string[] }> = [];
    const win = WIN_VOL.toLowerCase();
    const esp = ESP_VOL.toLowerCase();
    const statKind = (input: string): 'file' | 'dir' | undefined => {
      let target = input;
      const drive = /^([A-Z]):\\(.*)$/.exec(input);
      if (drive) {
        const vol = mounts.get(drive[1]);
        if (!vol) return undefined;
        target = `${vol}${drive[2].replace(/\//g, '\\')}`;
      }
      const norm = target.toLowerCase();
      const sys = `${win}windows\\system32\\config\\system`;
      const kernel = `${win}windows\\system32\\ntoskrnl.exe`;
      if (norm === sys || norm === kernel) return 'file';
      if (norm === `${win}bootmgr`) return opts.winHasBiosBoot ? 'file' : undefined;
      if (norm === `${win}boot`) return opts.winHasBiosBoot ? 'dir' : undefined;
      if (norm === `${win}boot\\bcd`) return opts.winHasBiosBoot ? 'file' : undefined;
      if (norm === `${esp}efi`) return 'dir';
      if (norm === `${esp}efi\\microsoft`) return 'dir';
      if (norm === `${esp}efi\\microsoft\\boot`) return 'dir';
      if (norm === `${esp}efi\\microsoft\\boot\\bcd`) return 'file';
      return undefined;
    };
    const fsProbe = {
      existsSync: (p: string) => {
        if (/^[A-Z]:\\$/.test(p)) return mounts.has(p[0].toUpperCase());
        if (statKind(p) !== undefined) return true;
        const drive = /^([A-Z]):\\/.exec(p);
        if (drive && mounts.has(drive[1])) return false;
        return fs.existsSync(p);
      },
      statSync: (p: string) => {
        const kind = statKind(p);
        if (kind) return { isFile: () => kind === 'file', isDirectory: () => kind === 'dir' };
        const drive = /^([A-Z]):\\/.exec(p);
        if (drive && mounts.has(drive[1])) throw new Error(`ENOENT: ${p}`);
        return fs.statSync(p);
      },
      readdirSync: ((...args: Parameters<typeof fs.readdirSync>) => fs.readdirSync(...args)) as typeof fs.readdirSync
    };
    const runner: AdaptCommandRunner = async (file, args) => {
      calls.push({ file, args });
      const lower = file.toLowerCase();
      if (lower.includes('mountvol')) {
        if ((args[1] ?? '').toLowerCase() === '/d') {
          mounts.delete(args[0][0].toUpperCase());
        } else {
          mounts.set(args[0][0].toUpperCase(), args[1]);
        }
        return { ok: true, exitCode: 0, stdout: '', stderr: '' };
      }
      return { ok: true, exitCode: 0, stdout: 'ok', stderr: '' };
    };
    return { WIN_VOL, ESP_VOL, mounts, calls, fsProbe, runner };
  }

  it('mounts GUID ESP and Windows volumes, refreshes UEFI boot, and releases both letters', async () => {
    const fx = guidVolumeFixture();
    const driver = driverFolder('drivers-boot-guid', ['plain.inf']);
    const res = await adaptRestoredWindows({
      config: { driverPaths: [driver], refreshBootFiles: true },
      targets: [
        { diskIndex: 3, partitionIndex: 0, offset: 1048576, label: 'EFI' },
        { diskIndex: 3, partitionIndex: 1, offset: 104857600, label: 'Windows' }
      ],
      native: {
        getVolumePath: (_disk, offset) => (offset === 1048576 ? fx.ESP_VOL : fx.WIN_VOL)
      },
      fsProbe: fx.fsProbe as unknown as Pick<typeof fs, 'existsSync' | 'statSync' | 'readdirSync'>,
      platform: 'win32',
      env: {},
      waitForVolumesMs: 0,
      mountvolPath: 'mountvol.exe',
      dismPath: 'Dism.exe',
      runCommand: fx.runner
    });
    expect(res.ok).toBe(true);
    expect(res.windowsRoot).toBe('Z:\\');
    expect(res.bootRefresh).toMatchObject({
      requested: true,
      performed: true,
      firmware: 'uefi',
      windowsDir: 'Z:\\Windows',
      bootPartitionRoot: 'Y:\\',
      driveLetter: 'Y',
      verified: true
    });
    const bcdCall = fx.calls.find((c) => c.file.toLowerCase().includes('bcdboot'));
    expect(bcdCall?.args).toEqual(['Z:\\Windows', '/s', 'Y:', '/f', 'UEFI']);
    const dismCall = fx.calls.find((c) => c.file.toLowerCase().includes('dism'));
    expect(dismCall?.args).toContain('/Image:Z:\\');
    expect(fx.mounts.size).toBe(0);
    expect(fx.calls.filter((c) => c.file.toLowerCase().includes('mountvol'))).toEqual([
      { file: 'mountvol.exe', args: ['Z:', fx.WIN_VOL] },
      { file: 'mountvol.exe', args: ['Y:', fx.ESP_VOL] },
      { file: 'mountvol.exe', args: ['Z:', '/D'] },
      { file: 'mountvol.exe', args: ['Y:', '/D'] }
    ]);
  });

  it('reuses the Windows root /s letter for a single-volume BIOS install', async () => {
    const fx = guidVolumeFixture({ winHasBiosBoot: true });
    const driver = driverFolder('drivers-boot-bios', ['plain.inf']);
    const res = await adaptRestoredWindows({
      config: { driverPaths: [driver], refreshBootFiles: true },
      targets: [{ diskIndex: 1, partitionIndex: 0, offset: 4096, label: 'Windows' }],
      native: { getVolumePath: () => fx.WIN_VOL },
      fsProbe: fx.fsProbe as unknown as Pick<typeof fs, 'existsSync' | 'statSync' | 'readdirSync'>,
      platform: 'win32',
      env: {},
      waitForVolumesMs: 0,
      mountvolPath: 'mountvol.exe',
      dismPath: 'Dism.exe',
      runCommand: fx.runner
    });
    expect(res.ok).toBe(true);
    expect(res.bootRefresh).toMatchObject({
      requested: true,
      performed: true,
      firmware: 'bios',
      windowsDir: 'Z:\\Windows',
      bootPartitionRoot: 'Z:\\',
      driveLetter: 'Z',
      verified: true
    });
    const bcdCall = fx.calls.find((c) => c.file.toLowerCase().includes('bcdboot'));
    expect(bcdCall?.args).toEqual(['Z:\\Windows', '/s', 'Z:', '/f', 'BIOS']);
    expect(fx.calls.filter((c) => c.file.toLowerCase().includes('mountvol'))).toEqual([
      { file: 'mountvol.exe', args: ['Z:', fx.WIN_VOL] },
      { file: 'mountvol.exe', args: ['Z:', '/D'] }
    ]);
    expect(fx.mounts.size).toBe(0);
  });

  it('refuses a refresh when no restored ESP/system partition can be identified', async () => {
    const win = fakeOfflineWindows('win-boot-noesp');
    const res = await resolveRestoredWindowsRoot({
      config: { driverPaths: ['dummy'], refreshBootFiles: true },
      targets: [{ diskIndex: 0, partitionIndex: 0, offset: 4096, label: 'Windows' }],
      native: { getVolumePath: () => win.root },
      platform: 'win32',
      env: {},
      waitForVolumesMs: 0
    });
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/Cannot detect the target firmware mode/);
    expect(res.cleanup).toBeUndefined();
  });

  it('rejects an explicit bootPartitionRoot that is not a drive root or volume GUID', async () => {
    const win = fakeOfflineWindows('win-boot-badroot');
    const res = await resolveRestoredWindowsRoot({
      config: {
        driverPaths: ['dummy'],
        windowsRoot: win.root,
        refreshBootFiles: true,
        bootPartitionRoot: path.join(tmpRoot, 'esp-subdir')
      },
      targets: [],
      native: { getVolumePath: () => '' },
      platform: 'win32',
      env: {},
      waitForVolumesMs: 0
    });
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/Boot partition root must be a drive root/);
  });
});
