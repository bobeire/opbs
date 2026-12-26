# Restore Windows to different hardware (ReDeploy-style adaptation)

Status: **Phases 1-4 implemented (2026-12-26)**. The opt-in post-restore
offline driver-injection engine, offline boot-critical service inspection/
repair, optional PnP `Enum` device-state reset, opt-in bcdboot boot-file
refresh, restore-job/CLI plumbing, WinPE/restore-wizard prompts, optional
`OPBS-Drivers` folder on media and desktop GUI/Config Builder controls are
implemented and unit-tested. Broader `CriticalDeviceDatabase` work (if VM
testing shows a gap) and real different-hardware/VM validation are still to
come.

This document is the implementation plan for making an OPBS Windows image
bootable on different hardware, comparable to Macrium Reflect's ReDeploy.
OPBS restores disk blocks faithfully; it does not currently generalize the
Windows installation or inject drivers into the restored OS. On a motherboard,
storage-controller or platform change the restored Windows can fail with
`INACCESSIBLE_BOOT_DEVICE` or a missing boot-critical driver before Windows'
own Plug and Play runs.

## Goals

- After a verified block restore, optionally adapt the restored **offline**
  Windows installation to new hardware before the target disk is booted.
- Inject storage, chipset and network driver packages supplied by the user
  into the restored Windows driver store (`DISM /Image:<root> /Add-Driver`).
- Report adaptation separately from restore success: the disk data may be
  restored and verified while adaptation failed; callers must see both.
- Stay opt-in, auditable and safe: never touch the running Windows install,
  never enable unsigned drivers by default, and never silently alter a target
  that was not explicitly requested for adaptation.
- Keep the shared restore path (`runRestoreJob`) as the single place where
  post-restore adaptation runs, so physical disks, VHD/VHDX targets, WinPE
  recovery media and CLI restores all use the same logic.

## Non-goals (for Phase 1)

- No Windows kernel driver, no custom boot loader and no unsigned builds.
- No automatic download or bundling of third-party driver packs.
- No `sysprep /generalize` execution (it requires a running Windows source
  and has its own licensing/setup constraints); restoring a generalized image
  remains compatible, but OPBS does not generalize a live Windows install.
- No support for adapting Linux installations (Linux restores are already
  hardware-independent at the block level; the Linux rescue media is separate).
- No automatic repair of an encrypted/BitLocker-restored system volume that
  Windows PE cannot mount without keys. Such a target fails the offline
  Windows probe with a clear message rather than guessing.

## User flow

### Restore config JSON

```json
{
  "imagePath": "E:\\OPBS-Images\\workstation.opbs",
  "targetDiskIndex": 1,
  "targetPartitions": [0, 1, 2],
  "hardwareAdapt": {
    "driverPaths": ["E:\\OPBS-Drivers\\storage", "E:\\OPBS-Drivers\\nic"],
    "allowUnsignedDrivers": false,
    "repairBootCriticalServices": false,
    "resetPnpDevices": false,
    "refreshBootFiles": false
  }
}
```

`driverPaths` accepts folders (recursively scanned for `.inf` packages) or
individual `.inf` files. `windowsRoot` is optional; when set it selects the
offline Windows volume explicitly (drive root, `\\?\Volume{GUID}\`, or the
`Windows` directory). `timeoutMs` optionally bounds each DISM invocation.
`refreshBootFiles` opts into Phase 3 bcdboot refresh; `bootFirmware` (`uefi`
or `bios`) overrides firmware auto-detection, and `bootPartitionRoot` (drive
root or `\\?\Volume{GUID}\`) selects the ESP/system partition explicitly.

### CLI

```powershell
OPBS.exe --cli restore restore.json --elevated `
  --adapt-drivers E:\OPBS-Drivers\storage,E:\OPBS-Drivers\nic

# explicit offline Windows volume (otherwise discovered from targetPartitions)
OPBS.exe --cli restore restore.json --elevated `
  --adapt-drivers E:\OPBS-Drivers\storage --adapt-windows-root D:\

# unsigned driver packages are refused unless explicitly allowed
OPBS.exe --cli restore restore.json --elevated `
  --adapt-drivers E:\OPBS-Drivers\storage --adapt-allow-unsigned

# repair a boot-critical driver's offline Start value from its INF StartType
OPBS.exe --cli restore restore.json --elevated `
  --adapt-drivers E:\OPBS-Drivers\storage --adapt-repair-boot-services

# Or in restore.json: "hardwareAdapt": { ... "repairBootCriticalServices": true }

# advanced/experimental: remove stale offline PnP Enum device state
# (SYSTEM hive is backed up next to the original first)
OPBS.exe --cli restore restore.json --elevated `
  --adapt-drivers E:\OPBS-Drivers\storage --adapt-reset-pnp

# refresh restored boot files with bcdboot (uses the restored ESP/system partition)
OPBS.exe --cli restore restore.json --elevated `
  --adapt-drivers E:\OPBS-Drivers\storage --adapt-refresh-boot

# force firmware mode / boot partition when detection is ambiguous
OPBS.exe --cli restore restore.json --elevated `
  --adapt-drivers E:\OPBS-Drivers\storage --adapt-refresh-boot `
  --adapt-boot-firmware uefi --adapt-boot-root S:\
```

Inside WinPE media the same flags are passed to the payload CLI:

```bat
X:\OPBS\node.exe X:\OPBS\winpe-entry.js restore X:\OPBS\OPBS-restore.json --elevated --adapt-drivers X:\OPBS-Drivers\storage
```

`--preflight` validates image, layout and driver sources before any write.
The CLI prints `Hardware adaptation OK: N driver source(s) applied` or
`Hardware adaptation FAILED: ...` after the restore summary, and exits nonzero
when requested adaptation failed.

## Design

### Where it runs

Inside the elevated helper after all target blocks are written and the
existing restore verification/validation passes, before the restore result is
finalized. `RestoreJob.hardwareAdapt` carries the config from
`RestoreEngine.buildJob` (or the VHD job's raw config) to the helper.
`job-runner.ts` calls `adaptRestoredWindows` once, then writes the result with
optional `hardwareAdapt` outcome:

```ts
interface RestoreJobResult {
  ok: boolean;                 // disk restore result (unchanged meaning)
  hardwareAdapt?: {
    ok: boolean;
    attempted: boolean;
    windowsRoot?: string;
    drivers: Array<{ path; kind; infCount; ok; exitCode; durationMs; error? }>;
    bootServices?: { checked: boolean; services: Array<{ service; status; ... }>; modified: Array<...> };
    bootRefresh?: {
      requested: boolean; performed: boolean; firmware?: 'uefi' | 'bios';
      driveLetter?: string; bootPartitionRoot?: string; verified?: boolean; error?: string;
    };
    warnings: string[];
    error?: string;
  };
}
```

`ok:true` with `hardwareAdapt.ok:false` means "the disk was restored and
verified, but adaptation failed". CLI/wizard callers treat a failed requested
adaptation as a failed operation while keeping the destructive part honest
and avoiding a misleading "restore failed, run it again" message.

### Finding the offline Windows installation

1. An explicit `hardwareAdapt.windowsRoot` is validated directly.
2. Otherwise, after the restore's fresh partition table and volume-arrival
   settling, map each restored target partition through the native Windows
   `getVolumePath(diskIndex, partitionOffset)` API (`\\?\Volume{GUID}\`).
3. Probe each volume for `Windows\System32\config\SYSTEM` and
   `Windows\System32\ntoskrnl.exe`. Ignore EFI/recovery/data volumes. Exactly
   one Windows installation must be found; zero or multiple produce a clear
   refusal and require an explicit `windowsRoot`.
4. If the found root is a volume GUID path, temporarily assign a free drive
   letter with `mountvol.exe` and verify the Windows markers through it; DISM
   uses the drive-letter root. Cleanup (`mountvol X: /D`) always runs in a
   `finally` block. If no letter can be assigned, fall back to passing the
   volume path directly and warn.

### Driver injection (Phase 1, implemented)

- Validate every source before any DISM call: folders must contain at least
  one `.inf` recursively; individual files must be `.inf`; missing paths fail
  the build preflight (or post-restore resolution if not caught earlier).
- For each source run:
  `Dism.exe /English /Image:<offline-root> /Add-Driver /Driver:<source> [/Recurse] [/ForceUnsigned]`.
- `/Recurse` is added for folders, not individual files. `/ForceUnsigned` is
  only passed when `allowUnsignedDrivers: true`, with a warning in the result.
- Stop at the first failing source, include the last 4 KiB of DISM output,
  and report which earlier sources were already applied. Earlier changes are
  not rolled back automatically (servicing an offline image is not
  transactional); the error states that clearly.
- DISM's own exit code is authoritative; `/English` makes diagnostics
  consistent. No passphrases or secrets are passed to DISM.

### Boot-critical services, registry and PnP reset (Phase 2 — implemented, VM validation pending)

Driver packages normally register their own services via INF defaults when
DISM installs them, but ReDeploy-class hardware changes still need offline
bootability checks. Implemented now:

- Collect `AddService` declarations from every injected INF (ASCII,
  UTF-16LE/BE; resolves `StartType` and `ErrorControl` from the referenced
  service-install section). Only `StartType` 0 (boot) and 1 (system) are
  treated as boot-critical.
- Load the offline `SYSTEM` hive with `reg load` under a temporary
  `HKLM\OPBS_ADAPT_<pid>_<time>` key, read `Select\Current` to pick the active
  `ControlSetNNN`, and query each declared boot-critical service's `Start`,
  `Group` and `ErrorControl`. The hive is always unloaded (up to 3 attempts)
  in a `finally` block.
- Report every checked service in `HardwareAdaptResult.bootServices`:
  `ok`, `mismatch` (default report-only warning with a flag hint), `repaired`,
  `missing` (warning that the vendor installer may be required), or `error`.
- With `repairBootCriticalServices: true` (`--adapt-repair-boot-services`), a
  mismatched `Start` is set to the INF's declared `StartType` via `reg add`,
  verified by reading it back, and recorded in `bootServices.modified`.
  A system-start declaration (1) is already satisfied by an offline Start of
  0; a boot-start declaration (0) requires Start 0. Repair/load/unload failures
  set adaptation `ok:false`; default report-only mode still succeeds with
  warnings. No hive is wholesale-replaced, and no runtime passwords/secrets
  are involved.

- Optional PnP reset (advanced/experimental): with `resetPnpDevices: true`
  (`--adapt-reset-pnp`), the offline `SYSTEM` hive is first backed up next to
  the original (`SYSTEM.opbs-backup-<timestamp>.bak`), then every immediate
  enumerator subkey under the active control set's `Enum` (for example
  `ACPI`, `PCI`, `USB`, `SCSI`) is removed with `reg delete`, keeping `ROOT`
  and `SWD`. The backup path, removed keys and kept keys are recorded in
  `bootServices.pnpDevices` and printed as a warning; any failure sets
  adaptation `ok:false` (the hive is still unloaded in `finally`). Default
  remains **off**: inject drivers and let Windows PnP adapt the rest.

Still planned for Phase 2:

- Broader `CriticalDeviceDatabase` population for legacy/third-party
  drivers that require explicit critical-device entries, if VM validation
  shows a real gap.
- Validate the PnP reset path in the VM hardware-change matrix before treating
  it as production-ready; the hive backup is the rollback path (copy the
  `.opbs-backup-*.bak` over `SYSTEM` with recovery media if needed).

### Boot files and firmware mode (Phase 3 — implemented, opt-in)

Opt-in with `refreshBootFiles: true` (`--adapt-refresh-boot`); without it no
bcdboot call is made. Auto-run was intentionally not enabled even when the
layout is unambiguous.

- Preserve the existing boot-identity behavior (captured GPT GUIDs/MBR
  signature) from the restore path; bcdboot only refreshes the restored
  Windows boot files on the restored ESP/system partition.
- Resolve the boot target after the Windows root: an explicit
  `bootPartitionRoot` (drive root like `S:\` or `\?\Volume{GUID}\`) is used
  directly; otherwise the restored target volumes are probed for a UEFI ESP
  (`EFI` directory) or BIOS system partition (`bootmgr` / `Boot\BCD`). Exactly
  one matching partition must exist, else the request fails with a clear
  message (restore the ESP/system partition too or set `bootPartitionRoot`).
- Firmware mode is auto-detected from those markers when unambiguous; set
  `bootFirmware` (`--adapt-boot-firmware uefi|bios`) to override/cross-check.
  A root that does not have the requested firmware's markers is refused.
- A single-volume BIOS install reuses the Windows root/drive letter. A
  volume-GUID boot partition is temporarily mounted with `mountvol` to a free
  drive letter (Z: downward); its cleanup is combined with the Windows root's
  temporary mount and always runs in `finally`.
- Run `bcdboot <offline Windows dir> /s <letter>: /f UEFI|BIOS` (the CLI
  needs the drive letter; non-root/non-volume `bootPartitionRoot` is rejected
  earlier instead of silently writing the wrong volume). Arguments and result
  are logged. If bcdboot fails, adaptation is `ok:false` with the exit code and
  a bounded output tail; on success the expected BCD file
  (`EFI\Microsoft\Boot\BCD` for UEFI, `Boot\BCD` for BIOS) is checked and
  `bootRefresh.verified` records the observation (missing file is a warning).
- Preflight (`buildJob`) validates `refreshBootFiles`, `bootFirmware` and the
  format of `bootPartitionRoot`; existence/implicit-discovery happens during
  post-restore adaptation.

### UX integration (Phase 4 - implemented)

- **WinPE restore wizard / recovery media:** after the normal restore options,
  when running inside WinPE (`isWinPE`) and the image has an NTFS partition,
  the interactive wizard asks "Prepare restored Windows for different
  hardware (driver injection)?" (default no). On yes it prompts for one or more
  driver folders/`.inf` files (comma-separated, defaulting to the standard
  `OPBS-Drivers` folder next to the payload when present), unsigned-driver
  permission (default no), boot-critical service repair, offline PnP reset,
  bcdboot refresh, and firmware mode (if refreshing boot files). The choices
  are shown on the review screen and carried as `config.hardwareAdapt`.
  `OPBS_DRIVERS_DIR` can override the standard-folder lookup.
- **Recovery media:** `media create --driver-folder <dir>` (and the Recovery
  Media GUI checkbox/folder picker) copies the folder to `OPBS-Drivers\` on
  the media (validated to contain at least one `.inf` recursively). The
  existing `--driver` remains separate: it injects drivers into WinPE's
  `boot.wim`.
- **Staged recovery / `OPBS-restore.json`:** recovery-stage configs accept and
  serialize `hardwareAdapt` into the staged `OPBS-restore.json` (validated
  before staging). Driver folders/`.inf` files are copied into the staged
  payload (`X:\OPBS\OPBS-Drivers\`) and the staged config points there, so
  drive-letter changes in WinRE do not break adaptation. `restore.cmd`/the CLI
  read the same fields, and the WinPE README documents `hardwareAdapt` with
  relative `..\OPBS-Drivers` paths.
- **Desktop restore wizard:** an advanced "Adapt restored Windows to new
  hardware (driver injection)" section is shown in the options step only when
  restoring from Windows onto a target that includes an NTFS partition (not
  clone). It offers folder/`.inf` pickers, unsigned-driver warning, boot
  service repair, bcdboot refresh (firmware/root), PnP reset warning, explicit
  offline Windows root and per-DISM timeout. The completion screen reports
  adaptation success (driver source count) or a separate failure message while
  keeping the disk-restore outcome honest.
- **Config Builder:** the restore tab exposes the same hardware adaptation
  editor plus the `hardwareAdapt` JSON round-trip. It also builds the image
  file target (`targetFile`), `clearFreeSpace`, and backup
  `allowInconsistentCapture` / `readUnlockedVolumeNoVss` options (app-aware
  fields were added earlier).

## Safety and failure rules

- Adaptation runs only when configured; existing restores are unchanged.
- Windows-only; refuses the running Windows root (compare normalized path to
  `%SystemRoot%` and its volume root). This prevents servicing the live OS from
  inside itself; use WinPE or an offline/VHD target.
- Validate driver folders before any restore write when possible; a missing
  folder fails `restore --preflight` / `buildJob` before erasing a disk.
- No auto-reboot, no automatic driver download, no unsigned default.
- BitLocker/RAW/unknown restored volumes are refused by the Windows-marker
  probe with an actionable message.
- Boot-critical registry changes happen in the offline SYSTEM hive only,
  under a temporary `HKLM\OPBS_ADAPT_*` key that is unloaded in `finally`;
  repair is opt-in and logged. Report-only mode never writes registry values.
- PnP reset is separate opt-in; it backs up the SYSTEM hive before writing and
  removes only immediate `Enum` enumerator subkeys (keeping `ROOT` and `SWD`).
  Until validated on real/VM hardware it is labeled advanced/experimental.
- Boot refresh is separate opt-in (`refreshBootFiles`); it runs only against
  the restored ESP/system partition, requires a mounted drive letter for
  bcdboot `/s`, logs its arguments, and releases any temporary boot-volume
  mount together with the Windows-root mount in `finally`.
- Report `hardwareAdapt` separately from restore `ok`; print the failure in
  CLI and treat a requested adaptation failure as a nonzero CLI exit.

## Validation plan

1. **Unit (current):** driver-source validation (recursive `.inf` count,
   missing/empty/non-inf refusals, dedupe); offline root validation (root vs
   `Windows` dir, markers, running-root refusal); DISM argument construction;
   successful/failed DISM orchestration with mocked runner and output tail;
   volume discovery (delayed arrival, data-volume filtering, zero/multiple
   candidates); volume-GUID mount/cleanup with mocked `mountvol`; explicit
   root shortcut. Phase 2: INF parsing for AddService/StartType (ASCII and
   UTF-16LE), report-only mismatch, verified Start repair + modification log,
   missing service warning, hive load failure (repair vs report-only),
   unload failure, and the opt-in PnP reset (SYSTEM hive backup, Enum
   enumerator deletion, ROOT/SWD retention, Enum-query failure). Phase 3:
   bcdboot argument building (`/s S:` + `/f UEFI|BIOS`), post-DISM refresh
   with BCD verification, bcdboot failure tail, missing boot target refusal,
   GUID ESP + Windows simultaneous temp mounts and release, single-volume BIOS
   letter reuse, no-ESP discovery refusal and invalid explicit boot-root
   refusal. Run on Windows CI (`vitest`).
2. **Restore integration:** restore a `.opbs` image to a temporary disk image
   file with a deliberately invalid adaptation config (must keep restored
   result plus `hardwareAdapt.ok:false`); buildJob preflight rejects missing
   driver folders before writes. Then a disposable Windows VM/VHD test with a
   real DISM injection and bcdboot refresh into a non-running Windows
   installation.
3. **VM hardware-change matrix:**
   - same hypervisor, change disk bus (SATA ↔ NVMe/virtio) and NIC model;
   - restore Windows 10 and Windows 11 images to a second VM with a different
     chipset/storage controller, with storage driver added;
   - verify boot, login, Device Manager devices, and absence of
     `INACCESSIBLE_BOOT_DEVICE`.
4. **Physical hardware:** capture on one UEFI machine, restore to a second
   machine with a different storage controller/driver requirement using a
   vendor storage/NIC driver folder; validate boot and network; repeat with
   Secure Boot on. Record results in `docs/status.md` / release notes.
5. **WinPE integration:** boot the recovery ISO, restore with adaptation from
   a driver folder on the media/data partition, verify the target boots and
   `x:\Windows\Logs\DISM\dism.log` (and the serial/console log) shows the
   injected packages.

## Current implementation (Phases 1-4)

- `src/main/imaging/hardware-adapt.ts` - validation, DISM command building
  and execution, restored-volume discovery, temporary `mountvol` drive-letter
  mapping/cleanup, `adaptRestoredWindows` orchestration, INF `AddService`
  parsing, offline SYSTEM hive boot-service inspection, opt-in Start repair,
  opt-in PnP Enum cleanup with hive backup, and opt-in bcdboot boot refresh
  (boot-target discovery, firmware detection, temporary boot-volume mount,
  BCD verification).
- `src/main/imaging/imaging-job.ts` - `hardwareAdapt` on `RestoreJob`/result.
- `src/main/imaging/restore-engine.ts` - `hardwareAdapt` config forwarding
  and preflight validation of driver sources/explicit root plus Phase 3 boot
  refresh options.
- `src/main/helper/job-runner.ts` - post-restore hook in both `.opbs` and
  Macrium restore paths; failure is warning + `hardwareAdapt.ok:false`, not a
  silent success.
- `src/main/cli/index.ts` - `restore --adapt-drivers`, `--adapt-windows-root`,
  `--adapt-allow-unsigned`, `--adapt-repair-boot-services`,
  `--adapt-reset-pnp`, `--adapt-refresh-boot`, `--adapt-boot-firmware`,
  `--adapt-boot-root`; preflight plan line; result/exit handling. `media
  create --driver-folder` copies `OPBS-Drivers` onto the media separately
  from `--driver` (WIM injection).
- `src/main/cli/restore-wizard.ts` - WinPE restore wizard ReDeploy prompts
  (driver paths/default `OPBS-Drivers` lookup, unsigned opt-in, boot-service
  repair, PnP reset, bcdboot refresh/firmware) and review output.
- `src/main/recovery/winre-recovery.ts` - staged `OPBS-restore.json` carries
  and validates `hardwareAdapt`; driver sources are copied into the staged
  WinRE payload and rewritten to `X:\OPBS\OPBS-Drivers\...`; post-restore
  hardwareAdapt outcome is available in the CLI result.
- `src/main/utils/winpe-media.ts` - `--driver-folder` validation/staging onto
  `OPBS-Drivers`, WinPE README `hardwareAdapt` guidance.
- `src/renderer/lib/hardware-adapt.ts`, `components/HardwareAdaptFields.tsx`,
  `components/RestoreWizard.tsx`, `components/ConfigBuilder.tsx`,
  `components/MediaView.tsx` - shared ReDeploy editor (driver folder/.inf
  pickers, warnings, firmware/root/timeout options), restore completion
  result reporting, Config Builder restore fields and Recovery Media
  `Include driver folder` picker, all 11 renderer catalogs updated.
- `test/unit/hardware-adapt.test.ts` - 30 unit tests covering Phases 1-3;
  `test/unit/redeploy-gui.test.ts` covers form conversion/round-trip,
  `OPBS-Drivers` media validation/script copy and staged recovery JSON;
  `test/unit/restore-wizard.test.ts` covers the WinPE prompt/non-WinPE skip.

## Next steps

1. Add a disposable Windows VM/VHD DISM + registry + PnP-reset + bcdboot
   integration test, and a real `.opbs` restore-to-file adaptation-success
   test using a non-running Windows image.
2. Run the VM hardware-change matrix (change SATA/NVMe/virtio disk bus, NIC
   model, chipset) to decide whether PnP reset and broader
   `CriticalDeviceDatabase` handling are needed and safe; this finishes the
   Phase 2/3 validation.
3. Real-hardware validation (including Secure Boot on/off) before claiming
   ReDeploy-equivalent support; also a manual packaged-build visual check of
   the new restore-wizard/Config Builder/MediaView controls and WinPE ISO
   boot with an `OPBS-Drivers` folder.
