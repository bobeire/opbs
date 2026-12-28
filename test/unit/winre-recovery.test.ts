import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  parseBcdCreateGuid,
  parseReagentcWinreDir,
  buildRecoveryStartnetCmd,
  buildRecoveryRestoreCmd,
  buildCancelWindowJs,
  readRecoveryStatus,
  recoveryPayloadTextFiles,
  resolveStagedImagePath,
  buildStageScript,
  buildCleanupScript,
  elevatedLogPath,
  preserveElevatedLog,
  buildWinpeshlIni,
  stageRecoveryRestore,
  type RecoveryStageConfig,
  type StagedImageFallback,
  type StageScriptParams
} from '../../src/main/recovery/winre-recovery';

function stageParams(over: Partial<StageScriptParams> = {}): StageScriptParams {
  return {
    work: 'C:\\Users\\me\\AppData\\Local\\Temp\\opbs-recovery-x',
    progressFile: 'C:\\Users\\me\\AppData\\Local\\Temp\\opbs-recovery-x\\progress.txt',
    resultFile: 'C:\\Users\\me\\AppData\\Local\\Temp\\opbs-recovery-x\\result.json',
    payload: [{ from: 'C:\\pkg\\node.exe', to: 'node.exe' }],
    textFiles: [{ name: 'restore.cmd', b64: 'cmVzdG9yZS5jbWQ=' }],
    startnetB64: 'c3RhcnRuZXQuY21k',
    winpeshlB64: 'd2luZXBlc2hsLmluaQ==',
    ...over
  };
}

function restoreConfig(over: Partial<RecoveryStageConfig> = {}): RecoveryStageConfig {
  return {
    imagePath: 'D:\\images\\pc-2026-10-27.opbs',
    targetDiskIndex: 1,
    targetPartitions: [2, 3],
    ...over
  };
}

function restoreJson(config: RecoveryStageConfig): Record<string, unknown> {
  const file = recoveryPayloadTextFiles(config).find((f) => f.name === 'OPBS-restore.json');
  if (!file) throw new Error('OPBS-restore.json missing from the payload text files');
  return JSON.parse(file.content) as Record<string, unknown>;
}

describe('parseBcdCreateGuid', () => {
  it('extracts the entry GUID from bcdedit output', () => {
    expect(parseBcdCreateGuid('The entry {7a2b4c8e-1f3d-4a5b-9c0d-1234567890ab} was successfully created.')).toBe(
      '{7a2b4c8e-1f3d-4a5b-9c0d-1234567890ab}'
    );
    expect(parseBcdCreateGuid('The entry {7A2B4C8E-1F3D-4A5B-9C0D-1234567890AB} was successfully copied.')).toBe(
      '{7A2B4C8E-1F3D-4A5B-9C0D-1234567890AB}'
    );
    expect(parseBcdCreateGuid('noise before\nThe entry {11111111-2222-3333-4444-555555555555} was created.')).toBe(
      '{11111111-2222-3333-4444-555555555555}'
    );
  });

  it('returns null on garbage', () => {
    expect(parseBcdCreateGuid('bcdedit exploded')).toBeNull();
    expect(parseBcdCreateGuid('{not-a-guid}')).toBeNull();
    expect(parseBcdCreateGuid('')).toBeNull();
    expect(parseBcdCreateGuid(undefined as unknown as string)).toBeNull();
  });
});

describe('parseReagentcWinreDir', () => {
  it('extracts the Windows RE location line', () => {
    const out = [
      'Windows Recovery Environment (Windows RE) and system reset configuration',
      'Information:',
      '',
      '    Windows RE status:         Enabled',
      '    Windows RE location:       \\\\?\\GLOBALROOT\\device\\harddisk0\\partition4\\Recovery\\WindowsRE',
      '    Boot Configuration Data (BCD) identifier: 12345678-1234-1234-1234-123456789012',
      '    Recovery image location:'
    ].join('\r\n');
    expect(parseReagentcWinreDir(out)).toBe('\\\\?\\GLOBALROOT\\device\\harddisk0\\partition4\\Recovery\\WindowsRE');
  });

  it('returns null when the line is missing', () => {
    expect(parseReagentcWinreDir('Windows RE status: Disabled')).toBeNull();
    expect(parseReagentcWinreDir('some other output')).toBeNull();
    expect(parseReagentcWinreDir('')).toBeNull();
    expect(parseReagentcWinreDir(undefined as unknown as string)).toBeNull();
  });
});

describe('buildRecoveryStartnetCmd', () => {
  const script = buildRecoveryStartnetCmd();

  it('copies the staged payload to the X: ramdisk before anything is written', () => {
    expect(script).toContain('xcopy "%STAGED%\\media\\OPBS" "X:\\OPBS\\"');
    expect(script).toContain('if not exist "X:\\OPBS\\node.exe" goto :notfound');
    expect(script.indexOf('xcopy "%STAGED%')).toBeLessThan(script.indexOf('call "X:\\OPBS\\restore.cmd"'));
  });

  it('has a 10-second cancel window before the automatic restore', () => {
    expect(script).toContain('The restore will start automatically in 10 seconds.');
    // choice.exe is absent from winre.wim (field regression - it failed safe
    // to the cancel branch); the window runs on node, which travels with us.
    expect(script).toContain('cancel-window.js');
    expect(script).not.toContain('choice /c');
    expect(script).toContain('if errorlevel 1 goto :cancelled');
    expect(script).toContain('Cancelled - no restore has been run.');
  });

  it('reboots back to Windows only after a successful restore', () => {
    expect(script).toContain('wpeutil reboot');
    // Exactly one reboot *command* (the hold prompt mentions the command too).
    expect(script.match(/^wpeutil reboot$/gm)).toHaveLength(1);
    expect(script.indexOf('wpeutil reboot')).toBeGreaterThan(script.indexOf('call "X:\\OPBS\\restore.cmd"'));
  });

  it('holds the screen after a successful restore instead of rebooting over the output', () => {
    // Field report 2026-11-01: the restore finished, the console closed before
    // the warnings could be read, and the only way to see them was to run the
    // whole restore again. Hold for 30s; any key stays in the window.
    const hold = script.indexOf('Rebooting back into Windows in 30 seconds.');
    expect(hold).toBeGreaterThan(script.indexOf('call "X:\\OPBS\\restore.cmd"'));
    expect(script).toContain('Press any key to stay in this window');
    expect(script).toContain('X:\\OPBS\\node.exe X:\\OPBS\\cancel-window.js 30');
    expect(script).toContain('if errorlevel 1 goto :stay');
    // The reboot command must come after the hold, not before it.
    expect(script.indexOf('wpeutil reboot')).toBeGreaterThan(script.indexOf('cancel-window.js 30'));
    const stay = script.slice(script.lastIndexOf(':stay'));
    expect(stay).toContain('cmd /k');
  });

  it('points at the result file that survives the reboot', () => {
    expect(script).toContain('echo Full result, warnings included: %VOLROOT%\\OPBS-restore-result.json');
    expect(script).toContain('for %%I in ("%STAGED%\\..\\..") do set "VOLROOT=%%~fI"');
  });

  it('does NOT reboot on the failure path', () => {
    expect(script).toContain('if errorlevel 1 goto :failed');
    expect(script).toContain('THE RESTORE FAILED');
    expect(script).toContain('The machine has NOT been rebooted.');
    const failedSection = script.slice(script.lastIndexOf(':failed'));
    expect(failedSection).toContain('cmd /k');
    expect(failedSection).not.toContain('wpeutil reboot');
  });
});

describe('buildRecoveryRestoreCmd', () => {
  const script = buildRecoveryRestoreCmd();

  it('runs the staged restore config through the CLI', () => {
    expect(script).toContain('node.exe winpe-entry.js restore "OPBS-restore.json" --elevated --acknowledge-same-disk --result "%VOLROOT%\\OPBS-restore-result.json"');
    expect(script).toContain('if not exist "%~dp0OPBS-restore.json" goto :wizard');
  });

  it('asks the CLI to persist the warnings, not just print them', () => {
    // The console scrolls and the machine reboots; a warning that only exists
    // on screen is lost (field report 2026-11-01).
    expect(script).toContain('--result "%VOLROOT%\\OPBS-restore-result.json"');
  });

  it('writes the result marker on both the success and the failure path', () => {
    expect(script).toContain('OPBS-restore-result.json');
    expect(script).toContain('{"ok":true');
    expect(script).toContain('{"ok":false,"exitCode":%RC%');
  });

  it('falls back to its own marker only when the CLI wrote no result', () => {
    expect(script).toContain('if exist "%VOLROOT%\\OPBS-restore-result.json" exit /b %RC%');
  });

  it('resolves the marker volume from the staged payload location', () => {
    expect(script).toContain('if not defined VOLROOT if defined OPBS_STAGED for %%I in ("%OPBS_STAGED%\\..\\..") do set "VOLROOT=%%~fI"');
    expect(script).toContain('if not defined VOLROOT set "VOLROOT=%SystemDrive%"');
  });

  it('exits 0 on success and 1 on failure', () => {
    expect(script).toContain('exit /b 0');
    expect(script).toContain('exit /b 1');
  });
});

describe('recoveryPayloadTextFiles', () => {
  it('round-trips imagePath, targetDiskIndex and targetPartitions in OPBS-restore.json', () => {
    const parsed = restoreJson(restoreConfig());
    expect(parsed.imagePath).toBe('D:\\images\\pc-2026-10-27.opbs');
    expect(parsed.targetDiskIndex).toBe(1);
    expect(parsed.targetPartitions).toEqual([2, 3]);
  });

  it('omits the passphrase when there is none and keeps it otherwise', () => {
    expect(restoreJson(restoreConfig()).passphrase).toBeUndefined();
    expect(restoreJson(restoreConfig({ passphrase: 'hunter2' })).passphrase).toBe('hunter2');
  });

  it('forwards a destination-delta restore mode and omits it when full', () => {
    expect(restoreJson(restoreConfig({ restoreMode: 'delta-ntfs' })).restoreMode).toBe('delta-ntfs');
    expect(restoreJson(restoreConfig({ restoreMode: 'delta-exact' })).restoreMode).toBe('delta-exact');
    expect(restoreJson(restoreConfig({ restoreMode: 'full' })).restoreMode).toBeUndefined();
    expect(restoreJson(restoreConfig()).restoreMode).toBeUndefined();
  });

  it('round-trips explicit placement so a staged restore keeps the wizard choice', () => {
    const parsed = restoreJson(
      restoreConfig({
        targetLayout: [{ partitionIndex: 0, offset: 1_048_576 }],
        acknowledgeLayout: true
      })
    );
    expect(parsed.targetLayout).toEqual([{ partitionIndex: 0, offset: 1_048_576 }]);
    expect(parsed.acknowledgeLayout).toBe(true);
  });

  it('does not imply layout acknowledgement when only a layout was supplied', () => {
    const parsed = restoreJson(
      restoreConfig({ targetLayout: [{ partitionIndex: 0, offset: 1_048_576 }] })
    );
    expect(parsed.targetLayout).toBeDefined();
    expect(parsed.acknowledgeLayout).toBeUndefined();
  });

  it('writes targetVirtualDisk instead of targetDiskIndex for virtual-disk targets', () => {
    const parsed = restoreJson(
      restoreConfig({
        targetDiskIndex: undefined,
        targetVirtualDisk: { path: 'C:\\test\\restored.vhdx', virtualSize: 268435456, type: 'dynamic' }
      })
    );
    expect(parsed.targetDiskIndex).toBeUndefined();
    expect(parsed.targetVirtualDisk).toEqual({
      path: 'C:\\test\\restored.vhdx',
      virtualSize: 268435456,
      type: 'dynamic'
    });
    expect(parsed.targetPartitions).toEqual([2, 3]);
  });

  it('defaults verifyBeforeWrite to true and honors an explicit false', () => {
    expect(restoreJson(restoreConfig()).verifyBeforeWrite).toBe(true);
    expect(restoreJson(restoreConfig({ verifyBeforeWrite: false })).verifyBeforeWrite).toBe(false);
  });

  it('ships the launcher scripts alongside the config', () => {
    const names = recoveryPayloadTextFiles(restoreConfig()).map((f) => f.name);
    expect(names).toContain('winpe-entry.js');
    expect(names).toContain('restore.cmd');
    expect(names).toContain('OPBS-restore.json');
  });

  it('records where the image lives on its volume so re-lettering cannot lose it', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-staged-'));
    try {
      const imagePath = path.join(dir, 'images', 'pc.opbs');
      fs.mkdirSync(path.join(dir, 'images'), { recursive: true });
      fs.writeFileSync(imagePath, Buffer.alloc(4096));
      const parsed = restoreJson(restoreConfig({ imagePath }));
      // Path from the volume root + size: no drive letter involved.
      expect(parsed.imagePathFallback).toBeDefined();
      const fallback = parsed.imagePathFallback as StagedImageFallback;
      expect(fallback.relativePath.replace(/\//g, '\\')).toMatch(/images\\pc\.opbs$/i);
      expect(fallback.sizeBytes).toBe(4096);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('omits the fallback when the image cannot be stat-ed at stage time', () => {
    expect(restoreJson(restoreConfig({ imagePath: 'Z:\\gone\\pc.opbs' })).imagePathFallback).toBeUndefined();
  });
});

describe('resolveStagedImagePath', () => {
  const fallback: StagedImageFallback = { relativePath: 'images\\pc.opbs', sizeBytes: 1000 };
  const GONE = 'Z:\\__no_such_volume__\\images\\pc.opbs';
  const probe = (present: Record<string, number>) => ({
    exists: (p: string) => present[p] !== undefined,
    sizeOf: (p: string) => present[p]
  });

  it('returns the recorded path when it still exists', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-staged-'));
    try {
      const imagePath = path.join(dir, 'pc.opbs');
      fs.writeFileSync(imagePath, Buffer.alloc(1000));
      expect(resolveStagedImagePath(imagePath, fallback)).toBe(imagePath);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('finds the image on whatever letter its volume has now', () => {
    const p = probe({ 'Q:\\images\\pc.opbs': 1000 });
    expect(resolveStagedImagePath(GONE, fallback, p.exists, p.sizeOf)).toBe('Q:\\images\\pc.opbs');
  });

  it('accepts a relative path recorded with forward slashes', () => {
    const p = probe({ 'Q:\\images\\pc.opbs': 1000 });
    expect(
      resolveStagedImagePath(GONE, { relativePath: 'images/pc.opbs', sizeBytes: 1000 }, p.exists, p.sizeOf)
    ).toBe('Q:\\images\\pc.opbs');
  });

  it('refuses a same-named file of a different size', () => {
    const p = probe({ 'Q:\\images\\pc.opbs': 999 });
    expect(resolveStagedImagePath(GONE, fallback, p.exists, p.sizeOf)).toBeNull();
  });

  it('refuses to guess when the file sits on more than one volume', () => {
    const p = probe({ 'Q:\\images\\pc.opbs': 1000, 'R:\\images\\pc.opbs': 1000 });
    expect(resolveStagedImagePath(GONE, fallback, p.exists, p.sizeOf)).toBeNull();
  });

  it('does nothing without a fallback record', () => {
    const p = probe({ 'Q:\\images\\pc.opbs': 1000 });
    expect(resolveStagedImagePath(GONE, undefined, p.exists, p.sizeOf)).toBeNull();
    expect(resolveStagedImagePath(GONE, { relativePath: '', sizeBytes: 1000 }, p.exists, p.sizeOf)).toBeNull();
  });
});

describe('buildStageScript', () => {
  const script = buildStageScript(stageParams());

  it('boots the staged recovery image exactly once via bootsequence', () => {
    expect(script).toContain('bcdedit /bootsequence');
  });

  it('creates a dedicated ramdisk device object for the copied winre.wim', () => {
    expect(script).toContain("bcdedit /create /d 'OPBS ramdisk options' /device");
    expect(script).toContain('ramdisksdidevice');
    expect(script).toContain('ramdisksdipath');
    expect(script).toContain('ramdisk=');
    expect(script).toContain('bcdedit /create /d \'OPBS Recovery\' /application osloader');
  });

  it('finds winre.wim through reagentc GLOBALROOT device paths (field regression)', () => {
    // reagentc /info prints \\?\GLOBALROOT\... which PowerShell's Test-Path
    // and Copy-Item cannot open - the lookup must try the \\.\ Win32 form and
    // use the .NET file APIs, or staging fails on every modern machine.
    expect(script).toContain("StartsWith('\\\\?\\')");
    expect(script).toContain("StartsWith('\\\\.\\')");
    expect(script).toContain('[System.IO.File]::Exists');
    expect(script).toContain('[System.IO.File]::Copy');
  });

  it('points the ramdisk at boot.sdi and boots winload like WinRE does (field regression)', () => {
    // The boot manager builds the RAM disk from boot.sdi BEFORE mounting the
    // WIM: ramdisksdipath at the WIM boots to 0xc000007b ("a required device
    // isn't connected"). The loader path must mirror WinRE's own entry.
    expect(script).toContain("ramdisksdipath '\\Recovery\\OPBS\\boot.sdi'");
    expect(script).not.toContain("ramdisksdipath '\\Recovery\\OPBS\\winre.wim'");
    expect(script).toContain("'boot.sdi'");
    expect(script).toContain("'\\windows\\system32\\winload.efi'");
    expect(script).not.toContain('system32\\boot\\winload');
    // The loader path must come from {current}: PEFirmwareType exists only in
    // WinPE's registry, so probing it from Windows silently picks the BIOS
    // loader on UEFI machines (field regression - black screen after load).
    expect(script).toContain("bcdedit /enum '{current}'");
    expect(script).not.toContain('Get-ItemProperty');
    // Progress/result writes must survive the poller's concurrent reads.
    expect(script).toContain('Start-Sleep');
  });

  it('wires winpeshl.ini to the OPBS launcher instead of recenv (field regression)', () => {
    // winre.wim boots via winpeshl.exe running winpeshl.ini INSTEAD of
    // startnet.cmd. The stock ini launches recenv.exe (recovery UI) - a
    // black screen for our purposes. Both files must be injected, and the
    // entry mirrors WinRE's proven loader settings.
    expect(script).toContain('winpeshl.ini');
    expect(script).toContain('startnet.cmd');
    const ini = buildWinpeshlIni();
    // The stock parser takes "[LaunchApp]" + "AppPath=<command line>" - the
    // [LaunchApps] form black-screens on this winpeshl.exe (field regression).
    expect(ini).toContain('[LaunchApp]');
    expect(ini).not.toContain('[LaunchApps]');
    expect(ini).toContain('AppPath=X:\\Windows\\System32\\cmd.exe /c X:\\Windows\\System32\\startnet.cmd');
    expect(ini).not.toContain('recenv');
    // The HVCI parity fields (isolatedcontext/allowedinmemorysettings) were
    // tried here and REGRESSED the boot (stuck at the firmware logo) - the
    // entry stays at the field set that at least reaches the load phase.
    expect(script).not.toContain('isolatedcontext');
    expect(script).not.toContain('allowedinmemorysettings');
    expect(script).toContain("inherit '{bootloadersettings}'");
    expect(script).toContain('nx OptIn');
    expect(script).toContain('bootmenupolicy Standard');
  });

  it('mounts the copied wim, injects startnet.cmd and commits', () => {
    expect(script).toContain('/Mount-Wim');
    expect(script).toContain('/Unmount-Wim');
    expect(script).toContain('/Commit');
    expect(script).toContain('startnet.cmd');
    // a failed injection must discard the mount, never commit it
    expect(script).toContain('/Discard');
  });

  it('suspends BitLocker protectors for one boot', () => {
    expect(script).toContain('manage-bde -protectors -disable');
    expect(script).toContain('-RebootCount 1');
  });

  it('never touches the shared {ramdiskoptions} object', () => {
    // WinRE keeps booting only because its own ramdisk device object is left
    // alone - the staging script must never write to {ramdiskoptions}.
    expect(script).not.toContain('set {ramdiskoptions}');
    expect(script).not.toContain("/set '{ramdiskoptions}'");
  });
});

describe('buildCleanupScript', () => {
  const script = buildCleanupScript({
    progressFile: 'C:\\Users\\me\\AppData\\Local\\Temp\\opbs-recovery-clean-x\\progress.txt',
    resultFile: 'C:\\Users\\me\\AppData\\Local\\Temp\\opbs-recovery-clean-x\\result.json',
    entryGuid: '{11111111-2222-3333-4444-555555555555}',
    ramdiskGuid: '{aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee}'
  });

  it('deletes the one-shot boot entry and its dedicated ramdisk object', () => {
    expect(script).toContain("bcdedit /delete '{11111111-2222-3333-4444-555555555555}'");
    expect(script).toContain("bcdedit /delete '{aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee}'");
  });

  it('clears the one-shot bootsequence', () => {
    expect(script).toContain('bcdedit /deletevalue {bootmgr} bootsequence');
  });

  it('removes the staged recovery folder and reports the result', () => {
    expect(script).toContain('Remove-Item -Recurse -Force $stageRoot');
    expect(script).toContain('ok = $true');
    expect(script).toContain('ConvertTo-Json');
  });

  it('never deletes the canonical {ramdiskoptions} shared with Windows RE', () => {
    expect(script).toContain('{ae5534e0-a924-466c-b836-758539a3ee3a}');
    expect(script).toContain('-ne');
  });
});

describe('stageRecoveryRestore validation (early exits — nothing machine-level runs)', () => {
  it('rejects a missing image', async () => {
    const r = await stageRecoveryRestore({ imagePath: '', targetDiskIndex: 0, targetPartitions: [0] });
    expect(r.ok).toBe(false);
    expect(r.error).toContain('No image');
  });

  it('rejects setting both a disk and a virtual-disk target', async () => {
    const r = await stageRecoveryRestore({
      imagePath: 'D:\\x.opbs',
      targetDiskIndex: 0,
      targetVirtualDisk: { path: 'C:\\t.vhdx', virtualSize: 1, type: 'dynamic' },
      targetPartitions: [0]
    });
    expect(r.ok).toBe(false);
    expect(r.error).toContain('exactly one');
  });

  it('rejects setting neither target', async () => {
    const r = await stageRecoveryRestore({ imagePath: 'D:\\x.opbs', targetPartitions: [0] });
    expect(r.ok).toBe(false);
    expect(r.error).toContain('exactly one');
  });

  it('rejects an empty partition selection', async () => {
    const r = await stageRecoveryRestore({ imagePath: 'D:\\x.opbs', targetDiskIndex: 0, targetPartitions: [] });
    expect(r.ok).toBe(false);
    expect(r.error).toContain('No partitions');
  });
});

describe('cancel-window.js', () => {
  it('takes its duration from argv so one script serves cancel and hold', () => {
    const js = buildCancelWindowJs();
    expect(js).toContain('const seconds = Number(process.argv[2]) > 0 ? Number(process.argv[2]) : 10;');
    expect(js).toContain('seconds * 1000');
    // A keypress must still exit non-zero - that is how batch tells "stay".
    expect(js).toContain('process.exit(1)');
  });
});

describe('readRecoveryStatus', () => {
  let dir: string;
  const originalSystemDrive = process.env.SystemDrive;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-recovery-status-'));
    // readRecoveryStatus resolves paths against SystemDrive; pointing it at a
    // temp directory keeps the test off the real C: root.
    process.env.SystemDrive = dir;
  });

  afterEach(() => {
    process.env.SystemDrive = originalSystemDrive;
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const resultPath = () => path.join(dir, 'OPBS-restore-result.json');

  it('returns the warnings the recovery restore reported', () => {
    // Field report 2026-11-01: the console closed before these could be read.
    fs.writeFileSync(
      resultPath(),
      JSON.stringify({
        ok: true,
        bytesWritten: 141_000_000_000,
        warnings: [
          'Partition 2: the volume was in use for 10s (lock error 5); it was taken — the volume was held open, so the restore waited for it and then forced the dismount. The write proceeded normally.',
          'Free space cleared on the target: 52528 block(s) absent from the image were zeroed, so files created after this backup cannot survive the restore (clearFreeSpace). This is expected.'
        ],
        finishedAt: '2026-11-01T19:19:16.947Z'
      })
    );

    const status = readRecoveryStatus();

    expect(status.pendingResult?.ok).toBe(true);
    expect(status.pendingResult?.warnings).toHaveLength(2);
    expect(status.pendingResult?.warnings?.[0]).toContain('lock error 5');
    expect(status.pendingResult?.bytesWritten).toBe(141_000_000_000);
    // Consumed on read so the toast does not nag on every launch.
    expect(fs.existsSync(resultPath())).toBe(false);
  });

  it('still reads the batch fallback marker, which has no warnings', () => {
    fs.writeFileSync(resultPath(), '{"ok":true,"finishedAt":"2026-11-01 19:19:16"}');
    const status = readRecoveryStatus();
    expect(status.pendingResult?.ok).toBe(true);
    expect(status.pendingResult?.warnings).toBeUndefined();
  });

  it('bounds a pathological warning list and entry length', () => {
    fs.writeFileSync(
      resultPath(),
      JSON.stringify({
        ok: true,
        warnings: Array.from({ length: 50 }, (_, i) => `${i}:` + 'x'.repeat(2000))
      })
    );
    const status = readRecoveryStatus();
    expect(status.pendingResult?.warnings).toHaveLength(20);
    expect(status.pendingResult?.warnings?.[0].length).toBe(500);
  });

  it('treats an unreadable marker as absent instead of throwing', () => {
    fs.writeFileSync(resultPath(), 'not json');
    expect(readRecoveryStatus().pendingResult).toBeNull();
  });
});

/**
 * Field report 2026-11-02 (kelper, on the forum): "The logs don't say much.
 * I think it would be better to capture all the output in the PowerShell
 * window." He was right, on two counts. The elevated wrapper cannot redirect
 * output from outside (Start-Process -Verb RunAs plus -RedirectStandard* is
 * an ambiguous parameter set), so a script has to record its own session —
 * and the staging/cleanup scripts did not. Worse, the commands themselves
 * were piped to Out-Null, so even a transcript would have shown nothing.
 */
describe('elevated scripts record their own output', () => {
  it('staging captures the whole elevated session', () => {
    const script = buildStageScript(stageParams());
    expect(script).toContain('Start-Transcript -Path');
    expect(script).toContain('elevated.log');
    expect(script).toContain('Stop-Transcript');
    // The transcript opens before any work and closes after the result.
    expect(script.indexOf('Start-Transcript')).toBeLessThan(script.indexOf('Write-Step'));
    expect(script.indexOf('Stop-Transcript')).toBeGreaterThan(script.lastIndexOf('Write-Result'));
  });

  it('cleanup captures it too', () => {
    const script = buildCleanupScript({
      progressFile: 'C:\Users\me\AppData\Local\Temp\opbs-recovery-clean-x\progress.txt',
      resultFile: 'C:\Users\me\AppData\Local\Temp\opbs-recovery-clean-x\result.json',
      entryGuid: '{11111111-2222-3333-4444-555555555555}',
      ramdiskGuid: '{aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee}'
    });
    expect(script).toContain('Start-Transcript -Path');
    expect(script).toContain('Stop-Transcript');
  });

  it('does not silence the tools whose output the transcript exists for', () => {
    // Piping to Out-Null is what made the logs say nothing.
    for (const script of [
      buildStageScript(stageParams()),
      buildCleanupScript({
        progressFile: 'C:\\x\\progress.txt',
        resultFile: 'C:\\x\\result.json',
        entryGuid: '{1}',
        ramdiskGuid: '{2}'
      })
    ]) {
      const silenced = script
        .split('\n')
        .filter((line) => /& (dism|bcdedit|manage-bde)/.test(line) && line.includes('Out-Null'));
      expect(silenced).toEqual([]);
    }
  });

  it('keeps the transcript in the work dir the caller can reach', () => {
    expect(elevatedLogPath('C:\\tmp\\opbs-recovery-x')).toBe(path.join('C:\\tmp\\opbs-recovery-x', 'elevated.log'));
  });

  it('preserves the transcript where a person will actually find it', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-log-keep-'));
    try {
      const work = path.join(dir, 'work');
      fs.mkdirSync(work);
      fs.writeFileSync(elevatedLogPath(work), 'transcript body');

      const kept = preserveElevatedLog(work, 'recovery-stage');

      expect(kept).not.toBeNull();
      expect(fs.existsSync(kept!)).toBe(true);
      expect(fs.readFileSync(kept!, 'utf-8')).toBe('transcript body');
      expect(path.basename(kept!)).toMatch(/^recovery-stage-/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('returns null instead of throwing when there is nothing to keep', () => {
    expect(preserveElevatedLog(path.join(os.tmpdir(), 'opbs-no-such-dir-xyz'), 'x')).toBeNull();
  });
});

/**
 * The recovery run itself logs to a folder on the RAM disk, which dies with
 * the environment. restore.cmd copies it onto the restored volume; the app
 * then preserves it into its own log directory. Without that chain the only
 * record of what a recovery run did was a console that has already gone
 * (field report 2026-11-02: "the logs don't say much").
 */
describe('recovery run log survives the reboot', () => {
  const script = buildRecoveryRestoreCmd();

  it('points node at a log folder it owns', () => {
    expect(script).toContain('set "OPBS_LOG_DIR=%~dp0logs"');
  });

  it('copies that log onto the restored volume alongside the result', () => {
    // Writing it there during the restore would be writing into the area
    // being overwritten, so it is copied after the run instead.
    expect(script).toContain('for %%F in ("%OPBS_LOG_DIR%\\*.log") do copy /y "%%~fF" "%VOLROOT%\\OPBS-restore.log" >nul');
    // And it happens before any exit path leaves the script.
    expect(script.indexOf('OPBS-restore.log')).toBeGreaterThan(script.indexOf('winpe-entry.js restore'));
    expect(script.indexOf('OPBS-restore.log')).toBeLessThan(script.indexOf('exit /b %RC%'));
  });
});

describe('readRecoveryStatus preserves the recovery run log', () => {
  let dir: string;
  const originalSystemDrive = process.env.SystemDrive;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-recovery-log-'));
    process.env.SystemDrive = dir;
  });

  afterEach(() => {
    process.env.SystemDrive = originalSystemDrive;
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('moves the run log into the app log directory and reports where', () => {
    fs.writeFileSync(path.join(dir, 'OPBS-restore.log'), 'recovery run output');
    fs.writeFileSync(path.join(dir, 'OPBS-restore-result.json'), JSON.stringify({ ok: true, warnings: ['w1'] }));

    const status = readRecoveryStatus();

    expect(status.pendingResult?.logPath).toBeTruthy();
    expect(fs.existsSync(status.pendingResult!.logPath!)).toBe(true);
    expect(fs.readFileSync(status.pendingResult!.logPath!, 'utf-8')).toBe('recovery run output');
    // Consumed, so a stale log is not re-reported on every launch.
    expect(fs.existsSync(path.join(dir, 'OPBS-restore.log'))).toBe(false);
  });

  it('still reports a result when there is no log', () => {
    fs.writeFileSync(path.join(dir, 'OPBS-restore-result.json'), JSON.stringify({ ok: true }));
    const status = readRecoveryStatus();
    expect(status.pendingResult?.ok).toBe(true);
    expect(status.pendingResult?.logPath).toBeUndefined();
  });
});
