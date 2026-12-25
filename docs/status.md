# OPBS status

Last updated: 2026-12-25

Use this file to resume work in a fresh session: it is the durable state, not
the chat. Update it after each approved commit.

## Snapshot

- Branch: `main`
- HEAD: `c7d8fbd` (`docs: record ReDeploy Phase 1-3 landing in status`) plus
  uncommitted one-click VM disk conversion (`vm-disk`) work; tag `v1.16.9` at
  `6784a43`
- Version: `1.16.9` in `package.json`; released as `v1.16.9` (latest release
  `v1.16.9`)
- Working tree: uncommitted VM disk conversion work (`README.md`, `ROADMAP.md`,
  `docs/status.md`, `src/main/index.ts`, `src/preload.ts`, `src/main/cli/index.ts`,
  `src/main/helper/restore-vhd-job.ts`, `src/main/imaging/vm-disk.ts`,
  `src/main/imaging/restore-engine.ts`, `src/main/imaging/imaging-job.ts`,
  `src/main/utils/virtual-disk.ts`, Dashboard/CSS, 11 renderer + 11 main
  catalogs, new unit tests); pre-existing untracked `release-1.0/` untouched.

## Done

- Renderer i18n extraction complete (one area per commit).
- Main-process i18n extraction complete (`0d9d7f3`): separate
  `src/main/i18n/` catalog because `tsconfig.main.json` pins `rootDir`.
- Durable workflow files: `AGENTS.md`, `docs/status.md`,
  `scripts/check-i18n-keys.mjs`, `opencode.jsonc`, `npm run verify`.
- Issue #13 fix (`bef55f3`): backup jobs with a negative `partitionIndex`
  (the v1.3.0 "Partition -1" unallocated-space entry) are rejected before any
  I/O, and `encodeBlockIndexEntry` names the cause instead of a bare
  `RangeError`. Regression tests cover the job guard, the encoder, and the
  disk-enumerator filter.
- Logs UX (`e1b2d36`): the Logs page shows the log directory and offers
  Open folder / Save log, backed by `get-log-dir`, `open-log-folder` and
  `save-log-file` IPC. Save copies the whole log, not just the displayed 2000
  lines.
- Issue #12 hardening (`09c40c3`): browse sessions are capped at one parsed
  filesystem (`BrowseSessionCache`), because an NTFS session holds the whole
  MFT; heap/rss are logged on browse open/close for future reports.
- Cancel/launch race and crash visibility (`70c458e`): a job cancelled before
  elevation no longer prompts for UAC or spawns a no-op helper, and renderer /
  child process deaths plus unresponsive windows are now logged.
- Explorer drive menu (`8dff05c`): while an image is mounted, the drive context
  menu offers "Unmount OPBS image drive" (plain registry verb, no shell
  extension); `--unmount-drive` is routed to the running app and checked
  against the real mounts.
- Email notifications (`e853d78`): SMTP settings under Settings ->
  Notifications with a test button; email follows the success/failure toggles
  alongside toasts and the webhook; the SMTP password is encrypted at rest.
  `nodemailer` is the only new dependency.
- Version bumped to `1.3.1` (`eff95e9`) and then `1.4.0` for the release that
  includes the two features above.
- Issue #14 fix (`9596e8f`): disk model/serial are compared in the same
  27-character form the image header stores, in the incremental-base check,
  automatic base selection and the same-disk restore guard.
- Released `1.4.1` (`bdc9592`) with the #14 fix.
- Released `1.5.0` (German UI) and `1.6.0` (`128280e`: Spanish UI, pipelined
  capture writes, parity built during capture, Helper-task fix).
- Reporter (kelper/Martin) confirmed 1.4.1 fixed their restore crash; no code
  change was made for it beyond the 1.4.1 hardening.
- German translation complete (`1a42d6b`…`a37b8a1`): `de` added to both
  language models, the full main-process catalog (72/72), all 1860 renderer
  keys, a language-picker option, and catalog tests that check key coverage,
  `{placeholder}` parity and non-empty values. `AGENTS.md` now allows
  reviewed translations to ship; English remains the base and fallback.
- Spanish (`ad43abb`…`0771e21`), Simplified Chinese (`52523f6`…`911c222`) and
  French (`ad43abb`…`4fdcc95`) translations complete, each with the full
  native catalog and every renderer key.
- CI workflow (`.github/workflows/verify.yml`) and `CONTRIBUTING.md`
  (`a2b343f`); winget manifests updated to `1.6.0` (`5813eb4`).
- Japanese (`421c0fe`…`b6c0904`) and Polish (`24cf504`…`937a0fb`) translations
  complete, each with the full native catalog and every renderer key.
- Parity/ENOSPC fix (`1879234`): a sidecar failure is a warning on a successful
  backup, the sidecar stops before the FAT32 4 GB limit, and rollover no
  longer aborts it.
- MFT diagnostics (`479716e`): a browse failure now logs the first parse
  failure with magic bytes and an all-zero flag (issue #15).
- Linux rescue media design (`docs/linux-rescue.md`, ROADMAP "Planned") and
  Phase 0 payload proof: `bin/opbs` Linux CLI launcher; Linux
  `DiskEnumerator.isDiskBlank` (lsblk snapshot) and `RestoreEngine` target
  `diskDevicePath` resolution so a blank disk gets a fresh partition table;
  `scripts/linux-rescue/` (payload staging, synthetic `.opbs` fixture, QEMU
  guest bare-disk restore smoke test); CI job `linux-rescue-payload`.
- Linux rescue media Phase 1: `scripts/linux-rescue/build-iso.sh` +
  `docker-build-iso.sh` assemble a console-only Debian trixie live ISO
  (debootstrap + live-boot + payload + `opbs-rescue` autostart service +
  squashfs + grub-mkrescue hybrid BIOS/UEFI); `qemu-iso-smoke.sh` boots it
  under QEMU/OVMF and verifies a staged restore from an ext4 media disk;
  CI job `linux-rescue-iso`, release job `rescue-iso` publishing
  `OPBS-Rescue-<version>-amd64.iso` + `OPBS-Rescue-SHA256SUMS`. Unsigned
  GRUB (Secure Boot off). CI green 2026-12-21: ISO 289 MB, QEMU/OVMF UEFI
  boot on KVM, `OPBS-RESCUE: firmware=efi`, staged config on `/dev/vdb`,
  `OPBS-RESCUE-OK`, MBR + 32768 restored bytes verified at offset 122683392.
- Linux rescue media Phase 2 (rescue UX): `opbs-rescue` interactive console
  menu on `/dev/console` (systemd service with `TTYPath=/dev/console`,
  `getty.target` masked): guided restore wizard (`opbs wizard --restore`,
  Linux mounted-media scan in `scanDrivesForImages`), staged restore,
  read-only check, shell, save logs to a drive, reboot/shutdown; Linux
  `system-power` commands (`systemctl --no-block`, `poweroff/reboot -f`
  fallback); QEMU serial menu smoke (`qemu-iso-smoke.sh --menu`,
  `qemu-menu-driver.py`) in CI. CI green 2026-12-21: the menu smoke restored
  the fixture through `wizard --restore` (MBR + 32768 bytes at offset
  122683392), ran check + shell round-trip, saved logs to `/dev/vdb` (host
  read `/OPBS-logs/<ts>/rescue.log` with debugfs) and shut down; staged
  auto-restore smoke still green.
- Linux BitLocker unlock port: `utils/bitlocker-linux.ts` (lsblk detection,
  `cryptsetup bitlkDump` protector parsing, unlock via `cryptsetup open --type
  bitlk --key-file=-` with the recovery password on stdin, `cryptsetup close`,
  mapper path helpers); `opbs bitlocker status|unlock|lock` CLI command; rescue
  menu `[4] Unlock a BitLocker volume` mounts the decrypted volume read-only
  under `/run/opbs-media/opbs-blk-*`; backup path maps unlocked BitLocker
  partitions to `/dev/mapper/opbs-blk-*` and refuses unmapped ones; ISO
  installs `cryptsetup-bin` and loads `dm_mod`/`dm_crypt`. Desktop GUI Disk
  Tools and `.bitlocker.json` capture stay Windows-only. CI green 2026-12-21
  (all 5 jobs): ISO installs cryptsetup-bin 2:2.7.5 + dmsetup, Linux CLI smoke
  runs `opbs bitlocker status`, menu smoke drives the BitLocker entry (no
  volumes attached). Real BitLocker volume/VHD unlock still to test.
- Linux rescue media Secure Boot signing: ISO assembled with xorriso; UEFI
  chain = Debian signed shim (`shimx64.efi.signed` as BOOTX64.EFI) + signed
  removable GRUB (`gcdx64.efi.signed` as grubx64.efi) + Debian signed kernel,
  locating the medium via `/.disk/info` -> `/boot/grub/grub.cfg`; BIOS boot =
  isolinux; rescue script reports `secureboot=1/0/unknown` from efivars.
  `qemu-iso-smoke.sh` gains `--secure-boot` (OVMF CODE/VARS 4M.ms, q35+smm,
  pflash secure; asserts `secureboot=1`) and `--bios` (SeaBIOS; asserts
  `firmware=bios`). Linux disk enumeration now skips `/dev/fdN` floppy devices
  (QEMU/SeaBIOS exposed a 4 KiB fd0 as disk 0). CI green 2026-12-21
  (50824847197): UEFI, UEFI Secure Boot, BIOS restore smokes and menu smoke
  all pass. Real-hardware Secure Boot/BIOS boot check still pending.
- Issue #15 Macrium v7 large-gap sections (`5f8929f`): the reporter's
  diagnostic showed 4 markers/sections with section 1 having 33,127 bytes of
  slack after its records; the parser's 4,096-byte slack limit dropped it (the
  missing E: partition). `scanV7MarkerSections()` now accepts larger gaps when
  the first records look real (stored offsets < metaOff, non-decreasing), with
  regression tests in `mrimg-v7-sections.test.ts`. Released in v1.16.4.
- Hardware validation of the rescue media (2026-12-21, HP Z4 G4 + USB):
  BitLocker unlock via `cryptsetup bitlk` with the recovery password, the
  decrypted volume mounted read-only, and the restore wizard found the image
  on it. A restore from a corrupted image copy failed correctly with a
  compressed-data CRC mismatch at 97%; the `verify` probe then showed a
  garbage index count, confirming the copy is damaged, not the parser.
- Damaged-image reporting (`aa4cd3d`): `readImageInfo` bounds the block-index
  count by the file size (descriptive "block index is corrupt ... damaged or
  incomplete" instead of `RangeError: Invalid array length`); `verifyImage`
  returns it as a FAILED result; `verify` prints `FAILED: <reason>`. The
  restore marker no longer writes to a Windows `C:` path on Linux. Released
  in v1.16.5.
- Rescue console selection (`c41ab75`): GRUB/isolinux offer "serial /
  headless" (default) and "screen + keyboard" entries - the last `console=`
  parameter owns `/dev/console` - and the serial entry mirrors output to
  tty0. Boots with `quiet nouveau.modeset=0`; every mount in `opbs-rescue`
  is bounded by `timeout`. Released in v1.16.5.
- v1.16.7 fixes (released): kept-table mismatch warning before writing
  (`fc5bb98`, restored NTFS under an old exFAT table showed as RAW); rescue
  scan skips `opbs-blk-*` mapper and retries NTFS with `ntfs3` (`cd315b0`);
  `Save logs` prefers vfat/exfat/ntfs over ext4 so logs are readable from
  Windows (`a6d18a5`); VHD/VHDX restoration (`b70410f`): refuse >4 GiB virtual
  disks on FAT32 up front (dynamic VHDX stopped at 4 GiB - 28 MiB and the disk
  dropped with error 1167), detach on discovery failure, recover stale
  attachments, poll physical-path, retry transient attach errors, detach
  not-ready on already detached disk counts as done, 1167 hint, non-elevated
  filesystem-detection fallback; image v3 preserves boot identity (`f7ffa29`):
  partition entries carry source GPT disk GUID + unique partition GUID (or MBR
  signature), restore/clone preserve them and reject duplicates, native GPT
  builder stops writing disk GUID/partition number into the unique GUID field,
  old images get distinct derived GUIDs plus a BCD-refresh warning. Fixes
  restored Windows 10 VHDX failing before the kernel (no BugCheck/minidump).
- v1.16.6 rescue hardware validation (HP Z4 G4): UEFI Secure Boot on and off
  (`secureboot=1/0`), BitLocker unlock + decrypted mount, encrypted restore
  OK (20.1 GB), menu and Save logs worked.
- v1.16.8 Linux ISO-to-USB writer (`16ac603`): Linux Recovery Media GUI page
  (`LinuxMediaView.tsx`) writes an existing OPBS Rescue ISO to a whole USB disk
  after a destructive-erase confirmation through the pkexec helper
  (`media-write-job.ts`, new `media-write` job type); CLI `media create --iso
  <OPBS-Rescue-amd64.iso> --usb <device> --yes`. Shared `utils/linux-media-write.ts`
  lists USB/removable disks via `lsblk` and guards against internal/non-USB
  disks, partitions, read-only and undersized drives, swap, protected paths
  (system mounts, home, cwd, source ISO) and non-removable mount roots;
  auto-unmounts `/media`, `/run/media`, `/mnt`, `/run/opbs-media`, `/tmp`;
  writes raw + fsync + reads every byte back to verify. 23 unit tests in
  `test/unit/linux-media-write.test.ts` (added to Linux CI), 16 new renderer
  keys in all 11 languages. Linux disk backup added to the `docs/linux.md`
  work list.
- Released `v1.16.8` (`6008c47`): Windows NSIS/portable, Linux
  AppImage/deb, Rescue ISO and SHA-256 sums published with the release.
- Linux live disk backup (`d8ba946`): `ImagingEngine` requires explicit live
  capture on Linux (`FLAG_INCONSISTENT_CAPTURE` + warnings), reads partitions
  through physical `/dev/sdX` offsets, maps unlocked BitLocker volumes to
  `/dev/mapper/opbs-blk-*` and refuses locked ones, adds Linux GUI Backup
  wizard flow, `wizard --backup --destination <path>`, rescue menu
  `[5] Back up this machine` (mounts the destination read-write for the run),
  and QEMU menu backup smoke coverage plus Linux tests (`linux-backup`,
  `backup-engine`, `job-runner`, `restore-wizard`).
- Issue #17 Macrium Reflect 7/8 v7 split-image routing (`836078f`): opens the
  last part's footer for a `-00-NN` set, accepts the four path-marked index
  sections (marker parts 0, 39, 40, 124; counts 1,600 / 3,276,800 / 12,544 /
  3,618,420), ignores packed part-path list decoys, routes 30-byte records by
  their 16-bit part number to local offsets, resolves record 0's overlapped
  count/file-number bytes from record 1 / marker, and reports missing parts
  clearly. Synthetic 3-part fixture and existing Macrium suites pass.
- `v1.16.9` release includes Linux live crash-consistent disk backup
  (`d8ba946`), Macrium v7 split-image routing (`836078f`), and the `1.16.9`
  version bump.
- Linux rescue enhancements pushed to `main` after `v1.16.9`: optional exFAT
  data partition on the rescue USB (`ca6c76c`, CLI `--data-partition`, GUI,
  GPT edit preserving MBR/ISO + backup GPT), arm64 rescue ISO (`a55b692`,
  Debian signed arm64 shim/GRUB, `ttyAMA0`, native `ubuntu-24.04-arm` CI
  smoke, release workflow amd64+arm64), host fuse3 SONAME `.so.3` carried
  into trixie rootfs (`c566a65`). Not in a release yet.
- One-click VM disk conversion (uncommitted): `src/main/imaging/vm-disk.ts`
  planner (`defaultVmDiskOutputPath`, `planVmDiskConversion`) restores all
  image partitions into a fresh auto-sized GPT/MBR VM disk with ESP typing,
  encrypted-image passphrase check, explicit size/type/overwrite validation and
  FAT32/large-file host checks. CLI `vm-disk <image> [output.vhdx] [--type
  dynamic|fixed] [--size-gb N] [--overwrite] [--elevated] [--threads N]
  [--priority ...] [--json]`. `RestoreJobConfig.vmDiskConvert` + helper
  `restore-vhd-job.ts` create/attach a sibling temp disk, restore into it,
  detach, and move it to the final path only after success (replacing an
  existing output only then; failure/cancel removes temp and preserves existing
  file; move failure reports the leftover temp path). Electron IPC
  `convert-vm-disk` shows save dialog, runs through `RestoreManager`,
  notifies, and returns `vmDisk` metadata; Dashboard selected-backup button
  **Convert to VM disk** (Windows-only), passphrase modal for encrypted images,
  restore progress + cancel. All 11 renderer + 11 main catalogs updated.
  Unit tests: `vm-disk.test.ts` (8) and `restore-vhd-job.test.ts` (5) for
  planner, temp naming/replace and atomic helper flows. Real VM boot validation
  pending.
- ReDeploy-style hardware adaptation (plan in `docs/redeploy.md`),
  committed as `3afc683` (pushed to `main`): Phase 1 offline DISM driver
  injection into the
  restored Windows volume (validation, restored-volume discovery via native
  `getVolumePath` + temporary `mountvol` mapping/cleanup, running-Windows
  refusal, separate `hardwareAdapt` result/CLI exit semantics); Phase 2 INF
  `AddService` parsing + offline `SYSTEM` hive boot-service checks/report and
  opt-in verified `Start` repair (`--adapt-repair-boot-services`), opt-in PnP
  `Enum` reset with `SYSTEM` hive backup (`--adapt-reset-pnp`); Phase 3 opt-in
  bcdboot boot-file refresh (`--adapt-refresh-boot`, `--adapt-boot-firmware`,
  `--adapt-boot-root`; ESP/system partition discovery or explicit volume root,
  firmware detection, temporary boot-volume mount released with the Windows
  mount, `bcdboot /s <letter>: /f UEFI|BIOS`, BCD file verification); CLI
  preflight plan/usage updates; integration failure hook + 30 unit tests in
  `test/unit/hardware-adapt.test.ts`. VM/VHD and real-hardware validation and
  Phase 4 WinPE/GUI prompts remain.

## Verification (current)

- `npm run verify` at `3afc683` passed (typechecks, lint, build, 13 i18n/GUI
  test files = 73 tests, key coverage).
- Uncommitted vm-disk work: `npm run verify` passed (typechecks, lint, build,
  13 i18n/GUI test files = 73 tests, key coverage main 78/78, renderer
  1903/1903) plus targeted `vm-disk.test.ts` (8) +
  `restore-vhd-job.test.ts` (5) = 13 tests passing.
- Targeted: `hardware-adapt.test.ts` (30 tests), `restore-engine.test.ts`
  (78, includes hardware-adapt preflight) and `restore-to-file.test.ts` pass
  together (109 tests).
- Key coverage: renderer 1896/1896, main 73/73 - zero missing, zero unused.
- Targeted Macrium tests pass: `mrimg-format`, `mrimg-v7-sections`,
  `mrimg-v7-split`, `mrimg-browse`, `mrimg-v7-encrypted`, `quicklz`
  (v7 chain suite skipped without local real samples).
- All six translation catalog tests assert full key coverage and
  `{placeholder}` parity against English.
- Full unit suite: one environment-bound timeout in `preflight-health` (each
  preflight runs a real ~10 s BitLocker query). Test timeout raised to 60 s for
  the heavy imaging tests.

## Next

- One-click VM disk conversion is implemented in the working tree; get
  approval to commit/push after `npm run verify`, then boot-test a converted
  image in Hyper-V/VirtualBox (UEFI and BIOS) and on real hardware.
- ReDeploy Phases 1–3 are landed on `main` (`3afc683`); next is VM/VHD
  validation, then Phase 4 WinPE/GUI prompts.
- ReDeploy validation: disposable Windows VM/VHD DISM + registry + PnP-reset +
  bcdboot integration, then the hardware-change matrix (SATA/NVMe/virtio bus,
  NIC model, chipset); decide on broader `CriticalDeviceDatabase` handling.
- ReDeploy Phase 4: WinPE restore wizard prompt + optional `OPBS-Drivers`
  folder on media, desktop restore-wizard UI with all 11 languages; then
  real-hardware validation (Secure Boot on/off).
- Linux rescue data-partition / arm64 ISO / fuse3 changes are on `main` but
  not yet in a release; next release should publish both amd64 and arm64
  rescue ISOs.
- Issue #17 Macrium v7 split-image routing shipped in `v1.16.9`; awaiting the
  reporter's validation against the real 125-part set (not available locally).
- Test the Linux ISO-to-USB writer on a real USB stick from the GUI and CLI.
- Still need real Linux hardware validation of the rescue `[5]` backup path
  and real-disk restore GUI support.
- Winget manifests are at 1.7.0; update them to the current release and open
  the winget-pkgs PR.
- All translations should still get a native speaker's review before they are
  considered final.

## Decisions worth not re-litigating

- In-house i18n with stable keys and `{name}` interpolation; English is the
  complete base catalog and the fallback for every language.
- German, Spanish, Simplified Chinese, French, Portuguese (Brazil), Japanese
  and Polish are complete translations; `AppLanguage` is
  `'system' | 'en' | 'de' | 'es' | 'zh' | 'fr' | 'pt' | 'ja' | 'pl'` and
  defaults to `'system'`.
- The main process has a separate catalog; do not import the renderer catalog
  there.
- CLI output, logs, engine warning/data strings, and internal activity labels
  stay English.
- One component/concern per commit, with the full gate run before approval.
- The product must keep: no kernel driver, opt-in read-only image protection,
  and unsigned builds.
