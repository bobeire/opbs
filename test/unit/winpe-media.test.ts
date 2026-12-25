import { describe, it, expect, vi } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import {
  buildStartnetCmd,
  buildRestoreCmd,
  buildExampleRestoreConfig,
  buildReadme,
  payloadTextFiles,
  resolveNodeExe,
  resolveBundleNodeModules,
  planPayloadCopies,
  planRestoreConfigCopy,
  planFleetRestoreConfigCopy,
  buildElevatedScript,
  buildDualPartitionLines,
  FAT32_BOOT_LABEL,
  NTFS_DATA_LABEL,
  DUAL_BOOT_DEFAULT_MB,
  smokeMediaPayload,
  stagePayloadFiles,
  copyPath,
  readLogTail,
  elevatedNoResultError,
  PE_ARCH_DEFAULT
} from '../../src/main/utils/winpe-media';
import * as os from 'os';

describe('winpe-media', () => {
  const ARCH = PE_ARCH_DEFAULT;

  describe('resolveNodeExe', () => {
    it('returns null when the explicit path is not a node exe', () => {
      expect(resolveNodeExe('C:/nonexistent/foo.exe')).toBeNull();
    });
    it('resolves a real node executable from the environment', () => {
      const found = resolveNodeExe();
      expect(found).toBeTruthy();
      expect(path.basename(found!)).toBe('node.exe');
    });
  });

  describe('stagePayloadFiles', () => {
    it('copies payload sources to real flat files the elevated script can read', () => {
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-stage-'));
      try {
        const srcDir = path.join(tmp, 'fake-asar', 'node_modules', 'fzstd');
        fs.mkdirSync(srcDir, { recursive: true });
        fs.writeFileSync(path.join(srcDir, 'index.js'), 'codec');
        const srcFile = path.join(tmp, 'fake-asar', 'node.exe');
        fs.writeFileSync(srcFile, 'exe');

        const payloadDir = path.join(tmp, 'payload');
        const staged = stagePayloadFiles(
          [
            { from: srcDir, to: 'node_modules/fzstd' },
            { from: srcFile, to: 'node.exe' }
          ],
          payloadDir
        );

        expect(staged).toHaveLength(2);
        for (const item of staged) {
          expect(item.from.startsWith(payloadDir)).toBe(true);
          expect(path.basename(item.from).startsWith('0-') || path.basename(item.from).startsWith('1-')).toBe(true);
          expect(fs.existsSync(item.from)).toBe(true);
        }
        // Destinations are preserved for the script; content survives the copy.
        expect(staged[0].to).toBe('node_modules/fzstd');
        expect(fs.readFileSync(path.join(staged[0].from, 'index.js'), 'utf8')).toBe('codec');
        expect(fs.readFileSync(staged[1].from, 'utf8')).toBe('exe');
        // The originals are untouched.
        expect(fs.existsSync(srcDir)).toBe(true);
        expect(fs.existsSync(srcFile)).toBe(true);
      } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
      }
    });

    it('keeps sources distinct when basenames collide', () => {
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-stage-'));
      try {
        const a = path.join(tmp, 'a', 'dist');
        const b = path.join(tmp, 'b', 'dist');
        fs.mkdirSync(a, { recursive: true });
        fs.mkdirSync(b, { recursive: true });
        fs.writeFileSync(path.join(a, 'x'), 'a');
        fs.writeFileSync(path.join(b, 'x'), 'b');

        const staged = stagePayloadFiles(
          [
            { from: a, to: 'dist' },
            { from: b, to: 'dist2' }
          ],
          path.join(tmp, 'payload')
        );
        expect(staged[0].from).not.toBe(staged[1].from);
        expect(fs.readFileSync(path.join(staged[0].from, 'x'), 'utf8')).toBe('a');
        expect(fs.readFileSync(path.join(staged[1].from, 'x'), 'utf8')).toBe('b');
      } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
      }
    });
  });

  describe('copyPath', () => {
    it('copies a nested directory tree', () => {
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-copypath-'));
      try {
        const src = path.join(tmp, 'src', 'dist');
        fs.mkdirSync(path.join(src, 'cli'), { recursive: true });
        fs.writeFileSync(path.join(src, 'cli', 'index.js'), 'cli');
        fs.writeFileSync(path.join(src, 'root.js'), 'root');
        const dest = path.join(tmp, 'dest');
        copyPath(src, dest);
        expect(fs.readFileSync(path.join(dest, 'cli', 'index.js'), 'utf8')).toBe('cli');
        expect(fs.readFileSync(path.join(dest, 'root.js'), 'utf8')).toBe('root');
      } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
      }
    });

    it('copies a single file, creating the destination directory', () => {
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-copypath-'));
      try {
        const src = path.join(tmp, 'opbs_native.node');
        fs.writeFileSync(src, 'binary');
        const dest = path.join(tmp, 'out', 'deep', 'opbs_native.node');
        copyPath(src, dest);
        expect(fs.readFileSync(dest, 'utf8')).toBe('binary');
      } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
      }
    });
  });

  describe('readLogTail', () => {
    it('returns the last bytes of a file', () => {
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-log-'));
      try {
        const file = path.join(tmp, 'x.log');
        fs.writeFileSync(file, 'line1\nline2\nline3\n');
        const tail = readLogTail(file, 7);
        expect(tail).toBe('line3'); // trailing whitespace is trimmed for messages
        expect(readLogTail(path.join(tmp, 'missing.log'))).toBeNull();
        const empty = path.join(tmp, 'empty.log');
        fs.writeFileSync(empty, '');
        expect(readLogTail(empty)).toBeNull();
      } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
      }
    });
  });

  describe('elevatedNoResultError', () => {
    it('attributes exit code 5 to the UAC prompt itself', () => {
      const msg = elevatedNoResultError(5, 'C:/work', 'C:/work/build.ps1', null);
      expect(msg).toContain('exit code 5');
      expect(msg).toContain('declined or never appeared');
      expect(msg).toContain('C:/work');
      expect(msg).toContain('C:/work/build.ps1');
      expect(msg).not.toContain('script output');
    });

    it('attributes other exits to the script and embeds captured output', () => {
      const msg = elevatedNoResultError(1, 'C:/work', 'C:/work/build.ps1', 'ItemNotFoundException: bad path');
      expect(msg).toContain('exit code 1');
      expect(msg).toContain('failed before writing result.json');
      expect(msg).toContain('ItemNotFoundException: bad path');
    });

    it('omits the output section when no log was captured', () => {
      const msg = elevatedNoResultError(1, 'C:/work', 'C:/work/build.ps1', null);
      expect(msg).not.toContain('script output');
      expect(msg).toContain('Work kept at C:/work');
    });

    it('trims long output to its final 600 chars so the error stays readable', () => {
      const long = 'a'.repeat(1000) + 'TAIL-MARKER';
      const msg = elevatedNoResultError(1, 'C:/work', 'C:/work/build.ps1', long);
      expect(msg).toContain('TAIL-MARKER');
      expect(msg).toContain('…');
      expect(msg).not.toContain('a'.repeat(601));
    });
  });

  describe('resolveBundleNodeModules', () => {
    it('resolves the installed codec packages', () => {
      const mods = resolveBundleNodeModules(['fzstd', 'zstdify']);
      expect(mods.every((m) => m.dir.length > 0)).toBe(true);
      for (const m of mods) {
        expect(path.basename(m.dir)).toBe(m.name);
        expect(m.dir).toContain('node_modules');
      }
    });
    it('returns an empty dir for an unknown package', () => {
      const mods = resolveBundleNodeModules(['definitely-not-a-package-xyz']);
      expect(mods[0].dir).toBe('');
    });
  });

  describe('planPayloadCopies', () => {    it('lays out node.exe, dist, native addon and codecs under OPBS', () => {
      const distDir = path.resolve('src', 'main');
      const nativeNode = path.resolve('src', 'native', 'build', 'Release', 'opbs_native.node');
      const items = planPayloadCopies({
        nodeExe: 'C:/node/node.exe',
        distDir,
        nativeNode,
        nodeModules: [
          { name: 'fzstd', dir: 'C:/app/node_modules/fzstd' },
          { name: 'zstdify', dir: 'C:/app/node_modules/zstdify' }
        ]
      });
      const tos = items.map((i) => i.to);
      expect(tos).toContain('node.exe');
      expect(tos).toContain('dist');
      expect(tos).toContain('node_modules/fzstd');
      expect(tos).toContain('node_modules/zstdify');
      expect(tos).toContain(path.join('src', 'native', 'build', 'Release', 'opbs_native.node'));
    });
  });

  describe('planRestoreConfigCopy', () => {
    it('returns null when no config is requested', () => {
      expect(planRestoreConfigCopy()).toBeNull();
      expect(planRestoreConfigCopy('')).toBeNull();
    });

    it('stages a supplied config as OPBS-restore.json in the payload root', () => {
      const item = planRestoreConfigCopy('C:/restore.json')!;
      expect(item).toEqual({ from: 'C:/restore.json', to: 'OPBS-restore.json' });
    });
  });

  describe('planFleetRestoreConfigCopy', () => {
    it('returns null when no fleet settings are requested', () => {
      expect(planFleetRestoreConfigCopy()).toBeNull();
      expect(planFleetRestoreConfigCopy('')).toBeNull();
    });

    it('stages fleet settings as OPBS-fleet-restore.json in the payload root', () => {
      const item = planFleetRestoreConfigCopy('C:/fleet.json')!;
      expect(item).toEqual({ from: 'C:/fleet.json', to: 'OPBS-fleet-restore.json' });
    });

    it('restore.cmd launches fleet restore run when fleet settings are staged', () => {
      const s = buildRestoreCmd();
      expect(s).toContain('if exist "%~dp0OPBS-fleet-restore.json" goto :fleet');
      expect(s).toContain(
        'winpe-entry.js" fleet restore run --settings "%~dp0OPBS-fleet-restore.json" --elevated --yes'
      );
      expect(s).toContain(':fleet');
      expect(s.indexOf(':fleet')).toBeGreaterThan(s.indexOf('if exist "%~dp0OPBS-fleet-restore.json"'));
    });
  });

  describe('templates', () => {
    it('startnet.cmd finds the OPBS payload and launches restore.cmd', () => {
      const s = buildStartnetCmd();
      expect(s).toContain('call wpeinit');
      expect(s).toContain('OPBS\\node.exe');
      expect(s).toContain('restore.cmd');
      expect(s.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/); // strictly CRLF
    });

    it('startnet.cmd runs restore.cmd inline, not via start (title gotcha)', () => {
      const s = buildStartnetCmd();
      expect(s).toContain('call "%OPBS_ROOT%\\restore.cmd"');
      // `start "path"` consumes the first quoted token as the WINDOW TITLE
      // and opens an empty second prompt — restore.cmd never runs.
      expect(s).not.toMatch(/^\s*start\s+"/m);
    });

    it('leaves a shell behind instead of a black screen', () => {
      // When winpeshl's command finishes the console closes and there is no
      // way to open one again (Shift+F10 is a Windows Setup gesture, not a
      // WinPE one) — a dead end for anyone running test-vhd.cmd or diskpart.
      // Both the finished and the payload-not-found paths must end in `cmd /k`.
      const s = buildStartnetCmd();
      expect(s).toContain('cmd /k');
      expect(s).not.toContain('exit /b 0');
      expect(s).not.toContain('exit /b 1');
      // The shell is the last thing that happens in each path.
      const lines = s.split('\r\n');
      expect(lines[lines.length - 1]).toBe('cmd /k');
      expect(lines.filter((l) => l.trim() === 'cmd /k')).toHaveLength(2);
    });

    it('both scripts neutralize OPENSSL_CONF before node.exe starts', () => {
      // A stale OPENSSL_CONF (installer leftover) makes node exit fatally at
      // startup with "openssl configuration error ... BIO_new_file" before any
      // of our code runs. Empty value = documented "skip config loading".
      const startnet = buildStartnetCmd();
      expect(startnet).toContain('set "OPENSSL_CONF="');
      expect(startnet.indexOf('set "OPENSSL_CONF="')).toBeLessThan(startnet.indexOf('wpeinit'));
      const restore = buildRestoreCmd();
      expect(restore).toContain('set "OPENSSL_CONF="');
      expect(restore.indexOf('set "OPENSSL_CONF="')).toBeLessThan(restore.indexOf('winpe-entry.js'));
    });

    it('restore.cmd invokes the embedded CLI on a config', () => {
      const s = buildRestoreCmd();
      expect(s).toContain('winpe-entry.js');
      expect(s).toContain('restore');
      expect(s).toContain('--elevated');
      expect(s).toContain('OPBS-restore.json');
    });

    it('restore.cmd starts the interactive wizard when no config is staged', () => {
      const s = buildRestoreCmd();
      expect(s).toContain('winpe-entry.js" wizard');
      // The old bare "Config path:" prompt is gone.
      expect(s).not.toContain('set /p CFG=');
      // A staged config still runs headless, before the wizard fallback.
      expect(s.indexOf('restore "%CFG%" --elevated')).toBeGreaterThan(s.indexOf('if defined CFG goto :run'));
      expect(s.indexOf('winpe-entry.js" wizard')).toBeGreaterThan(s.indexOf('if defined CFG goto :run'));
    });

    it('restore.cmd reopens the menu after the command prompt exits', () => {
      // Field report 2026-11-01: option 3 was a one-way door. Closing the
      // console was the only obvious way out, and that dropped the machine
      // into Windows repair mode.
      const s = buildRestoreCmd();
      const lines = s.split('\r\n');
      // The menu needs to know a batch script is waiting to hand a shell to.
      expect(s).toContain('set "OPBS_WINPE=1"');
      expect(s).toContain('if "%RC%"=="90" goto :shell');
      const shell = lines.indexOf(':shell');
      expect(shell).toBeGreaterThan(-1);
      expect(lines).toContain(':wizard');
      // The shell is opened by the batch script, never by node.
      const loop = lines.indexOf('goto :wizard', shell);
      expect(loop).toBeGreaterThan(shell);
      expect(lines.slice(shell, loop)).toContain('cmd');
    });

    it('README documents the menu as the primary recovery flow', () => {
      const readme = buildReadme();
      expect(readme).toContain('interactive recovery menu');
      expect(readme).toContain('node.exe winpe-entry.js wizard');
      expect(readme).toContain('you to type RESTORE');
      // The three ways out of the media must be written down somewhere the
      // user will actually read (field report 2026-11-01).
      expect(readme).toContain('[3] Command prompt');
      expect(readme).toContain('[4] Reboot');
      expect(readme).toContain('[5] Shut down');
    });

    it('example restore config uses canonical CLI keys', () => {
      const cfg = buildExampleRestoreConfig();
      expect(cfg).toContain('imagePath');
      expect(cfg).toContain('targetDiskIndex');
      expect(cfg).toContain('targetPartitions');
      expect(cfg).toContain('verifyBeforeWrite');
    });

    it('README documents the restore workflow and preflight', () => {
      expect(buildReadme()).toContain('winpe-entry.js');
      expect(buildReadme()).toContain('--preflight');
      expect(buildReadme()).toContain('sourceImagePath / destinationDiskIndex');
    });

    it('payloadTextFiles emits all embedded files once', () => {
      const names = payloadTextFiles().map((f) => f.name);
      expect(names).toContain('restore.cmd');
      expect(names).toContain('winpe-entry.js');
      expect(names).toContain('OPBS-restore.example.json');
      expect(names).toContain('OPBS-fleet-restore.example.json');
      expect(names).toContain('README.txt');
      expect(new Set(names).size).toBe(names.length);
    });
  });

  describe('buildElevatedScript', () => {
    const base = {
      arch: ARCH,
      format: 'iso' as const,
      output: 'C:/out/opbs.iso',
      stage: 'C:/stage',
      adkCopype: 'C:/adk/copype.cmd',
      adkDandISetEnv: 'C:/adk/Deployment Tools/DandISetEnv.bat',
      adkDism: 'C:/adk/dism.exe',
      adkMakeWinPEMedia: 'C:/adk/MakeWinPEMedia.cmd',
      payloadCopies: [{ from: 'C:/x/node.exe', to: 'node.exe' }],
      payloadTextFiles: [{ name: 'restore.cmd', content: 'echo hi' }],
      startnetCmd: 'call wpeinit',
      yesForUsb: false
    };

    it('runs copype, DISM mount/commit, and MakeWinPEMedia in order', () => {
      const s = buildElevatedScript(base);
      const copypeIdx = s.indexOf('copype.cmd');
      const mountIdx = s.indexOf('/Mount-Wim');
      const writeIdx = s.indexOf('startnet.cmd');
      // lastIndexOf: the FIRST /Unmount-Wim is Fail-Media's discard helper,
      // the commit unmount is the one that must follow the customization.
      const unmountIdx = s.lastIndexOf('/Unmount-Wim');
      const isoIdx = s.indexOf('/ISO');
      expect(copypeIdx).toBeGreaterThan(-1);
      expect(mountIdx).toBeGreaterThan(copypeIdx);
      expect(writeIdx).toBeGreaterThan(mountIdx);
      expect(unmountIdx).toBeGreaterThan(writeIdx);
      expect(isoIdx).toBeGreaterThan(unmountIdx);
    });

    it('sources the Deployment Tools environment before copype and MakeWinPEMedia', () => {
      const s = buildElevatedScript(base);
      const calls = s.split('\r\n').filter((l) => l.includes('DandISetEnv.bat'));
      expect(calls.length).toBe(2);
      for (const call of calls) {
        expect(call).toMatch(/ComSpec \/d \/s \/c/);
      }
      expect(calls[0]).toContain('copype.cmd');
      expect(calls[1]).toContain('MakeWinPEMedia.cmd');
    });

    it('writes payload text files as base64 into <stage>/media/OPBS', () => {
      const s = buildElevatedScript(base);
      expect(s).toContain('media\\OPBS\\restore.cmd');
      expect(s).toContain('[Convert]::FromBase64String');
    });

    it('transcripts its output into elevated.log next to the script', () => {
      const s = buildElevatedScript(base);
      // The wrapper cannot use -RedirectStandard* with -Verb RunAs
      // (AmbiguousParameterSet), so the script must capture its own output.
      expect(s).toContain(`Start-Transcript -Path (Join-Path $PSScriptRoot 'elevated.log')`);
      expect(s).toContain('-ErrorAction SilentlyContinue | Out-Null');
      // Transcript starts before the first operation that can fail.
      expect(s.indexOf('Start-Transcript')).toBeLessThan(s.indexOf('copype.cmd'));
      // And is stopped on the success path just before the final exit.
      expect(s).toContain('Stop-Transcript -ErrorAction SilentlyContinue | Out-Null\r\nexit 0');
    });

    it('uses MakeWinPEMedia /UFD /f and guards without confirmation', () => {
      const s = buildElevatedScript({ ...base, format: 'usb', output: 'E:', yesForUsb: false });
      // MakeWinPEMedia only accepts /UFD — /USB prints usage and exits 1.
      expect(s).toContain('/UFD');
      expect(s).not.toContain('/USB');
      // /f: -NonInteractive build must not hit the format/overwrite prompt.
      expect(s).toMatch(/MakeWinPEMedia\.cmd" \/UFD \/f /);
      expect(s).toContain('explicit confirmation');
    });

    it('errors out of USB step before writing when not confirmed', () => {
      const s = buildElevatedScript({ ...base, format: 'usb', output: 'E:', yesForUsb: false });
      expect(s.indexOf('Write-Result @{ok=$false;error="USB output requires explicit confirmation')).toBeLessThan(
        s.indexOf('MakeWinPEMedia.cmd')
      );
    });

    it('injects third-party drivers into the mounted WIM before committing', () => {
      const s = buildElevatedScript({ ...base, drivers: ['C:/drivers/net', 'C:/drivers/storage'] });
      const startnetIdx = s.indexOf('startnet.cmd');
      const addDriverIdx = s.indexOf('/Add-Driver');
      const unmountIdx = s.lastIndexOf('/Unmount-Wim');
      expect(addDriverIdx).toBeGreaterThan(startnetIdx);
      expect(unmountIdx).toBeGreaterThan(addDriverIdx);
      expect(s.indexOf("C:/drivers/net")).toBeGreaterThan(-1);
      expect(s.indexOf("C:/drivers/storage")).toBeGreaterThan(-1);
      // A missing driver dir aborts before DISM is touched.
      expect(s).toContain('Driver directory not found');
      // Without drivers, no Add-Driver step is emitted.
      expect(buildElevatedScript(base)).not.toContain('/Add-Driver');
    });

    it('adds WinPE-SecureStartup into the mounted WIM before committing', () => {
      const cab = 'C:/adk/WinPE_OCs/WinPE-SecureStartup.cab';
      const s = buildElevatedScript({ ...base, adkSecureStartupCab: cab });
      const addPackageIdx = s.indexOf('/Add-Package');
      const unmountIdx = s.lastIndexOf('/Unmount-Wim');
      expect(addPackageIdx).toBeGreaterThan(-1);
      expect(s).toContain(`PackagePath:'${cab}'`);
      expect(s).toContain('WinPE-SecureStartup (BitLocker support) failed');
      expect(unmountIdx).toBeGreaterThan(addPackageIdx);
      expect(buildElevatedScript(base)).not.toContain('/Add-Package');
    });

    it('stages WinPE-WMI BEFORE WinPE-SecureStartup (declared parent package)', () => {
      const wmi = 'C:/adk/WinPE_OCs/WinPE-WMI.cab';
      const ss = 'C:/adk/WinPE_OCs/WinPE-SecureStartup.cab';
      const s = buildElevatedScript({ ...base, adkWmiCab: wmi, adkSecureStartupCab: ss });
      const wmiIdx = s.indexOf(`PackagePath:'${wmi}'`);
      const ssIdx = s.indexOf(`PackagePath:'${ss}'`);
      expect(wmiIdx).toBeGreaterThan(-1);
      expect(ssIdx).toBeGreaterThan(wmiIdx);
      expect(s).toContain('adding WinPE-WMI (parent package) failed');
      // Without WinPE-WMI, SecureStartup is rejected with 0x800f081e.
      expect(s.indexOf('WinPE-WMI (parent package)')).toBeLessThan(
        s.indexOf('WinPE-SecureStartup (BitLocker support)')
      );
    });

    it('discards the mount on failure paths instead of leaking a wimserv mount', () => {
      const s = buildElevatedScript({ ...base, adkSecureStartupCab: 'C:/adk/WinPE_OCs/WinPE-SecureStartup.cab' });
      expect(s).toContain('function Fail-Media($msg)');
      expect(s).toContain('/Discard /Quiet');
      expect(s).toContain('$script:mounted = $true');
      // Post-mount failures (drivers/packages) and unexpected terminating
      // errors all route through Fail-Media (discard + result + exit).
      expect(s).toContain('Fail-Media "adding WinPE-SecureStartup (BitLocker support) failed');
      expect(s).toContain('Fail-Media ("build step failed: " + $_.Exception.Message)');
      // The commit unmount clears the flag so Fail-Media stops trying to discard.
      expect(s).toContain('$script:mounted = $false');
    });

    it('emits progress steps the main process streams to the UI', () => {
      const s = buildElevatedScript({ ...base, drivers: ['C:/drivers/net'] });
      expect(s).toContain(`function Write-Step($msg) { Add-Content -Path (Join-Path $PSScriptRoot 'progress.txt')`);
      expect(s).toContain(`Write-Step 'Creating the Windows PE working directory (copype)...'`);
      expect(s).toContain(`Write-Step 'Staging the OPBS recovery payload...'`);
      expect(s).toContain(`Write-Step 'Mounting the WinPE boot image...'`);
      expect(s).toContain(`Write-Step 'Injecting storage/network drivers...'`);
      expect(s).toContain(`Write-Step 'Writing the recovery media (this can take several minutes)...'`);
      expect(s).toContain(`Write-Step 'Done.'`);
    });
  });

  describe('dual-partition media (FAT32 boot + NTFS data)', () => {
    const base = {
      arch: ARCH,
      format: 'usb' as const,
      output: 'E:',
      stage: 'C:/stage',
      adkCopype: 'C:/adk/copype.cmd',
      adkDandISetEnv: 'C:/adk/Deployment Tools/DandISetEnv.bat',
      adkDism: 'C:/adk/dism.exe',
      adkMakeWinPEMedia: 'C:/adk/MakeWinPEMedia.cmd',
      payloadCopies: [{ from: 'C:/x/node.exe', to: 'node.exe' }],
      payloadTextFiles: [{ name: 'restore.cmd', content: 'echo hi' }],
      startnetCmd: 'call wpeinit',
      yesForUsb: true
    };

    const lines = (over: Partial<Parameters<typeof buildDualPartitionLines>[0]> = {}): string =>
      buildDualPartitionLines({
        mediaDir: 'C:/stage/media',
        targetLetter: 'e:',
        adkDandISetEnv: 'C:/adk/Deployment Tools/DandISetEnv.bat',
        ...over
      }).join('\r\n');

    it('partitions the stick as a FAT32 boot partition plus an NTFS data partition', () => {
      const s = lines();
      expect(s).toContain(`$diskNum = [int]$disk.Number`);
      expect(s).toContain(`('select disk ' + $diskNum),`);
      expect(s).toContain(`'clean',`);
      expect(s).toContain(`'convert mbr',`);
      expect(s).toContain(`('create partition primary size=${DUAL_BOOT_DEFAULT_MB}'),`);
      expect(s).toContain(`'active',`);
      expect(s).toContain(`'format fs=fat32 quick label="${FAT32_BOOT_LABEL}"',`);
      expect(s).toContain(`('assign letter=E'),`);
      expect(s).toContain(`'create partition primary',`);
      expect(s).toContain(`'format fs=ntfs quick label="${NTFS_DATA_LABEL}"',`);
      // diskpart next to the running script, so a re-run is inspectable.
      expect(s).toContain(`Join-Path $PSScriptRoot 'diskpart.txt'`);
    });

    it('keeps the FAT32 boot label within the 11-character FAT limit', () => {
      // Longer labels fail in diskpart with "Virtual Disk Service error: The
      // label is illegal" (the first dual-partition build died exactly there).
      expect(FAT32_BOOT_LABEL.length).toBeLessThanOrEqual(11);
      expect(NTFS_DATA_LABEL.length).toBeLessThanOrEqual(32);
      const s = lines();
      const fatLabel = /format fs=fat32 quick label="([^"]+)"/.exec(s);
      expect(fatLabel).not.toBeNull();
      expect(fatLabel![1].length).toBeLessThanOrEqual(11);
    });

    it('clamps the boot size to the supported range', () => {
      expect(lines({ bootSizeMb: 100 })).toContain('create partition primary size=1024');
      expect(lines({ bootSizeMb: 999_999 })).toContain('create partition primary size=32768');
      expect(lines({ bootSizeMb: 2048 })).toContain('create partition primary size=2048');
      expect(lines({ bootSizeMb: undefined })).toContain('create partition primary size=2048');
    });

    it('refuses the system disk and discovers the letters Windows assigns', () => {
      const s = lines();
      expect(s).toContain('Refusing to repartition the disk Windows is running from');
      expect(s).toContain('$script:bootLetter = [string]$boot.DriveLetter');
      expect(s).toContain('$script:dataLetter = [string]$data.DriveLetter');
      // A stale letter reservation must not leave a partition unlettered.
      expect(s).toContain('Add-PartitionAccessPath -AssignDriveLetter');
      expect(s).toContain('Windows did not assign drive letters to both partitions');
    });

    it('copies the built tree and installs the boot code instead of MakeWinPEMedia', () => {
      const s = lines();
      // Mirrors MakeWinPEMedia's own /UFD steps: xcopy /herky (hidden/system
      // attributes on bootmgr survive) + bootsect /nt60 ... /mbr /force.
      expect(s).toContain(String.raw`xcopy /herky "`);
      expect(s).toContain(String.raw`*.*" "' + $script:bootLetter + ':\" >NUL')`);
      expect(s).toContain('bootsect /nt60 ');
      expect(s).toContain(': /mbr /force');
      // MakeWinPEMedia formats the WHOLE target FAT32 — unusable here.
      expect(s).not.toContain('MakeWinPEMedia');
    });

    it('copies requested images into OPBS-Images on the data partition', () => {
      const s = lines({ copyToData: ['D:/images', 'E:/more.opbs'] });
      expect(s).toContain(`$dataRoot = $script:dataLetter + ':\\OPBS-Images'`);
      expect(s).toContain(`Copy-Item -Path 'D:/images' -Destination $dataRoot -Recurse -Force`);
      expect(s).toContain(`Copy-Item -Path 'E:/more.opbs' -Destination $dataRoot -Recurse -Force`);
      expect(s).toContain(`Copy source not found: D:/images`);
      expect(lines()).not.toContain('OPBS-Images');
    });

    it('builds the dual layout into the elevated script and reports the letters', () => {
      const s = buildElevatedScript({
        ...base,
        format: 'usb',
        output: 'E:',
        yesForUsb: true,
        dualPartition: true
      });
      expect(s).not.toContain('MakeWinPEMedia.cmd');
      expect(s).toContain('diskpart /s $dp');
      expect(s).toContain('bootsect /nt60 ');
      expect(s).toContain(';bootLetter=$script:bootLetter;dataLetter=$script:dataLetter');
    });

    it('keeps the single-partition MakeWinPEMedia flow by default', () => {
      const s = buildElevatedScript({ ...base, format: 'usb', output: 'E:', yesForUsb: true });
      expect(s).toContain('MakeWinPEMedia.cmd');
      expect(s).not.toContain('diskpart /s');
      expect(s).not.toContain('bootLetter=');
    });
  });

  describe('smokeMediaPayload', () => {
    const distDir = path.resolve(__dirname, '../../dist');
    const nativeNode = path.resolve(__dirname, '../../src/native/build/Release/opbs_native.node');
    let addonLoads = false;
    try { require(nativeNode); addonLoads = true; } catch { /* needs Electron runtime */ }
    const available = fs.existsSync(distDir) && fs.existsSync(nativeNode) && addonLoads;
    const opts = () => ({ distDir, nativeNode });

    it('rejects a missing native addon without touching the payload root', () => {
      const result = smokeMediaPayload({ ...opts(), nativeNode: 'C:/definitely/missing/opbs_native.node' });
      expect(result.ok).toBe(false);
      expect(result.checks.find((c) => c.check === 'native addon')!.ok).toBe(false);
    });

    it.skipIf(!available)(
      'boots the staged payload (real node.exe + winpe-entry.js + native addon) successfully',
      () => {
        const result = smokeMediaPayload(opts());
        if (!result.ok) {
          // eslint-disable-next-line no-console
          console.log(result.checks.map((c) => `${c.check}: ${c.ok ? 'ok' : c.detail}`).join('\n'));
        }
        expect(result.checks.find((c) => c.check === 'node.exe')!.ok).toBe(true);
        expect(result.checks.find((c) => c.check === 'native addon loads')!.ok).toBe(true);
        expect(result.checks.find((c) => c.check === 'codec fzstd')!.ok).toBe(true);
        expect(result.checks.find((c) => c.check === 'codec zstdify')!.ok).toBe(true);
        expect(result.ok).toBe(true);
      }
    );

    it.skipIf(!available)('stages the payload root and cleans it up on success', () => {
      const result = smokeMediaPayload(opts());
      expect(result.ok).toBe(true);
      // payloadRoot points at the now-removed temp dir (cleaned up on success).
      expect(result.payloadRoot).toBeTruthy();
      expect(fs.existsSync(result.payloadRoot!)).toBe(false);
    });
  });
});
