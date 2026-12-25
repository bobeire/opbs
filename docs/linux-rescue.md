# Linux rescue media ("OPBS Rescue")

Design and delivery plan for the Linux recovery media - the counterpart of the
WinPE media: a bootable USB/ISO that restores (and can take) OPBS backups on a
machine with no working OS.

Status (2026-12-21): Phases 0 and 1 shipped and CI-green. Phase 0
(`linux-rescue-payload`) boots the headless payload and restores to a blank
virtio disk. Phase 1 (`linux-rescue-iso`) builds the 289 MB Debian trixie live
ISO in a container and boots it under QEMU/OVMF (UEFI) to run a staged restore
(serial markers `OPBS-RESCUE: firmware=efi`, `OPBS-RESCUE-OK`, MBR + byte
verification); the `rescue-iso` release job attaches
`OPBS-Rescue-<version>-amd64.iso` + `OPBS-Rescue-SHA256SUMS` on tags. Phase 2
(interactive console menu, Linux `system-power`, logs on tmpfs with save-to-
drive, wizard `--restore` + Linux mounted-media scan) is shipped and
CI-green: the QEMU serial menu smoke drives the real console through the
wizard restore (MBR + 32768 bytes verified at offset 122683392), read-only
check, BitLocker menu scan, interactive shell round-trip, Save logs
(rescue.log verified on the ext4 media disk with `debugfs`) and Shut down.
Linux BitLocker unlock porting (`cryptsetup bitlk` status/unlock/lock, rescue
menu entry, backup path mapping) is shipped and CI-green: the ISO now carries
`cryptsetup-bin` 2:2.7.5 (with `libcryptsetup12`, `dmsetup`, `dm_mod`/`dm_crypt`
loaded at boot), the Linux CLI smoke runs `opbs bitlocker status`, and the
qemu menu smoke covers the BitLocker menu entry (no volumes attached). A real
BitLocker volume unlock (recovery password, NTFS mount, backup mapping) still
needs a hardware/VHD test. Secure Boot signing is shipped and CI-green: the ISO
boots UEFI through Debian's signed shim (`shimx64.efi.signed`) and signed
removable-media GRUB (`gcdx64.efi.signed`) to the Debian-signed kernel, and
legacy BIOS through isolinux; the QEMU smoke matrix passes UEFI (282 MB ISO),
UEFI Secure Boot under OVMF with Microsoft keys (`OPBS-RESCUE:
secureboot=1`, staged restore verified), legacy BIOS (`firmware=bios`, restore
verified) and the interactive menu. Next: real-hardware checks, and Phase 3
convenience. The Linux ISO-to-USB writer is implemented (GUI Recovery Media
page + `media create --iso <OPBS-Rescue-amd64.iso> --usb <device> --yes`,
unit-tested in `test/unit/linux-media-write.test.ts`). Linux disk backup is
also implemented (desktop Backup wizard live-capture option + rescue menu
`[5] Back up this machine` / `opbs wizard --backup --destination <path>`):
path-based writable destinations, explicit crash-consistent live capture with
the inconsistent-capture flag, and unlocked BitLocker mapper reads.
Phase 3 convenience adds an optional same-stick exFAT data partition
(`OPBS-DATA`) in the USB space after the written ISO (`media create
--data-partition`, Linux Recovery Media GUI checkbox) and an **arm64** rescue
ISO (`OPBS-Rescue-<version>-arm64.iso`) built on a native arm64 runner with
Debian arm64 signed shim/GRUB, UEFI-only El Torito/GPT assembly and a
QEMU/AAVMF restore smoke test. The GPT data-partition edit preserves the ISO
hybrid MBR and ISO bytes, relocates the backup GPT to the end of the stick,
adds a Microsoft Basic Data entry and formats it with `mkfs.exfat`.

## Goal

One bootable rescue medium for Linux machines (and any machine whose backup is
an `.opbs` or Macrium `.mrimg`) that boots into the **headless OPBS CLI** and
can:

- restore `.opbs` / `.mrimg` images to a bare disk,
- scan attached drives for `OPBS-Images/`, or run a staged restore config
  (`OPBS-restore.json`) automatically,
- take a crash-consistent live backup before a reinstall,
- browse/extract files and manage repositories,
- power off / reboot reliably.

Explicit non-goals for v1: Electron/GUI inside the rescue image, a custom
kernel/initramfs. (BitLocker unlock was added later via `cryptsetup bitlk`.)

## Decision: Debian live + the headless payload

**Base: a console-only Debian live image assembled in a `debian:trixie`
container in CI** (`scripts/linux-rescue/build-iso.sh`): debootstrap rootfs,
`live-boot` initramfs, squashfs root and a hybrid BIOS/UEFI ISO assembled with
`xorriso` (BIOS via isolinux/SeaBIOS, UEFI via an EFI system partition image
carrying the signed Secure Boot chain). Reasons:

- glibc, so the prebuilt native addon (and the existing `.deb`) work as-is;
- firmware and storage drivers come from the distro, not from us;
- the assembly is a short, explicit script (debootstrap + live-boot +
  mksquashfs + xorriso) that runs unchanged in a Debian trixie container on
  the Ubuntu CI runner, instead of depending on live-build's version-specific
  flags;
- the ISO can be built and published next to the AppImage/.deb and booted in
  QEMU/OVMF (including Secure Boot and legacy BIOS) in CI.

Secure Boot chain: firmware -> Debian `shimx64.efi.signed` (signed by the
Microsoft UEFI CA, installed as `EFI/BOOT/BOOTX64.EFI`) -> Debian signed
removable-media GRUB (`gcdx64.efi.signed`, installed as
`EFI/BOOT/grubx64.efi`, with `mmx64.efi` alongside) -> the Debian-signed
kernel from `linux-image-amd64`. The signed GRUB's embedded config finds the
live medium via `/.disk/info` and loads `/boot/grub/grub.cfg`; an
`/EFI/debian/grub.cfg` redirect covers a GRUB starting with its prefix on the
EFI partition. BIOS boot uses isolinux (`isolinux.bin` + `ldlinux.c32`) from
the same `xorriso -isohybrid-mbr` layout.

**Payload: the same shape as the WinPE payload, without Electron.**

```
payload/
  node                                  # bundled Node LTS (not distro nodejs)
  bin/opbs                              # headless CLI launcher (Phase 0)
  dist/                                 # compiled CLI + main code
  node_modules/fzstd, zstdify           # runtime codec packages
  src/native/build/Release/opbs_native.node
```

The ISO only has to supply kernel, firmware, console utilities and this
payload; the restore logic stays in the shared CLI (`dist/cli/index.js`), the
same entry the WinPE payload runs.

**Restore flow stays identical to WinPE:**

- interactive `wizard` (console) or scripted `restore <config.json>`;
- `OPBS-Images/` on the stick or attached drives;
- an optional staged `OPBS-restore.json` next to the payload runs directly
  instead of the menu.

**Media writing:** the ISO is written to USB with `dd`, balenaEtcher or Rufus.
ISO9660/UDF has no 4 GiB file-size limit, so the WinPE dual-partition
workaround for large images riding on the same stick is unnecessary; backup
data normally lives on an attached exFAT/ext4 drive. For convenience, the
Linux USB writer can opt into an exFAT `OPBS-DATA` partition in the trailing
space of the same stick: the rescue ISO stays at the front (hybrid MBR/ISO
bytes untouched), a Microsoft Basic Data GPT entry is added after it, the
backup GPT moves to the end of the device, and `mkfs.exfat` formats the new
partition. The rescue console mounts it like any other attached filesystem.

### Rejected / deferred alternatives

- **`live-build`** - the standard Debian live tool, but its config surface is
  version-sensitive and it pulls in a heavier build dependency chain; the
  debootstrap/live-boot/grub-mkrescue assembly is smaller and explicit. Can
  still be revisited if the custom assembly grows too much.
- **SystemRescue remaster** - fastest proof-of-concept (drivers and rescue
  tools are already there, glibc), but ties the build to an upstream distro's
  layout; useful for a demo, not the long-term home.
- **Buildroot / Yocto / custom initramfs** - smallest and fastest boot, but we
  would own kernel config, firmware coverage and boot signing. Too costly now.
- **Alpine** - tiny, but musl conflicts with the prebuilt addon/Electron
  packaging and would need extra rebuilds.

## Why a live environment fits the Linux restore model

The Linux restore guard (`imaging/linux-restore-guard.ts`) refuses to write a
disk that hosts the running system, swap or any mounted filesystem, and
permits unmounted disks. Booted from rescue media the boot device is the
ramdisk/ISO, so every candidate target disk is unmounted - the live environment
is the safest place for the Linux disk-restore path. Raw I/O goes through the
same POSIX native addon; no kernel driver is involved.

## Rescue environment contents (Phase 1)

- console-only Debian live (`trixie`), amd64 and arm64, kernel +
  `firmware-linux-free` / non-free firmware where available, storage drivers;
- bundled Node LTS and the payload above under `/opt/opbs`;
- `libfuse3` runtime (mounting is optional; needed only if the addon still
  links it at load time);
- `opbs-rescue.service` owns `/dev/console` (`StandardInput=tty`,
  `TTYPath=/dev/console`); `getty.target` is masked so no login prompt or
  second console consumer races the rescue UI on the serial line or the active
  VT. The `opbs-rescue` script runs there:
  - mounts every readable attached filesystem read-only under
    `/run/opbs-media/<dev>`;
  - auto-runs a staged `OPBS-restore.json` on attached media (resolving
    relative / `OPBS-Images/<name>` image paths on the same medium), prints
    `OPBS-RESCUE-OK` / `OPBS-RESCUE-FAIL` and powers off on success; a failed
    staged restore falls through to the menu;
  - otherwise shows the interactive rescue menu:
    `[1]` restore from a backup image (the guided `opbs wizard --restore`,
    which scans the mounted media via the Linux roots in
    `scanDrivesForImages`), `[2]` run a staged restore, `[3]` read-only
    machine check, `[4]` unlock a BitLocker volume (`cryptsetup bitlk` with
    the 48-digit recovery password; the plaintext volume is then mounted
    read-only under `/run/opbs-media/opbs-blk-*` so images on the drive become
    visible), `[5]` back up this machine (choose an attached writable
    filesystem, mount/remount it read-write, run `opbs wizard --backup
    --destination <mount>`, then restore read-only/unmount), `[6]` interactive
    shell (returns to the menu on `exit`), `[7]` save logs (rescue console log
    + `/root/.config/opbs/logs` + `last-result.json`) to a writable drive,
    `[8]` reboot, `[9]` shut down.
- BitLocker runtime: `cryptsetup-bin` in the rootfs, `dm_mod` + `dm_crypt`
  loaded at boot via `/etc/modules-load.d/opbs-bitlocker.conf`.
- Kernel command line: `quiet nouveau.modeset=0` keeps the console readable
  on real hardware (an NVIDIA card with no monitor on some outputs floods the
  screen with DDC/EDID errors; the OPBS-RESCUE messages are written to
  /dev/console by our own script, so they stay visible).
- Console selection: the LAST `console=` parameter becomes `/dev/console` -
  where systemd and the rescue menu read and write. GRUB offers
  "OPBS Rescue (serial / headless console)" (default, `console=tty0
  console=ttyS0,115200`) and "OPBS Rescue (screen + keyboard)"
  (`console=ttyS0,115200 console=tty0`); the same two entries exist in
  isolinux. On the serial entry the script mirrors its output to tty0 (with an
  on-screen hint), so a local monitor shows the menu even though keyboard
  input stays on the serial console.
- Every `mount` (and the `lsblk`/`find` probes) in `opbs-rescue` is bounded
  with `timeout` so a failing drive reports "skipped" instead of hanging the
  rescue console.

## Code prerequisites

- [x] Linux CLI launcher `bin/opbs` (Phase 0).
- [x] Linux blank-target detection: `DiskEnumerator.isDiskBlank` uses the
      `lsblk` snapshot instead of the Win32-only native call, so restoring to
      an empty disk on Linux writes a fresh partition table (Phase 0).
- [x] Staged-restore autostart service (`scripts/linux-rescue/live/`) with the
      same `OPBS-restore.json` / `OPBS-Images/` conventions as WinPE.
- [x] Interactive console menu (restore wizard, staged restore, check, shell,
      save logs, reboot/shutdown) on `/dev/console`; getty masked.
- [x] `system-power.ts` Linux branch: `systemctl --no-block poweroff/reboot`
      with `poweroff -f` / `reboot -f` fallback (`wpeutil` stays Windows-only).
- [x] `wizard --restore` skips the recovery menu for the Linux rescue menu;
      `scanDrivesForImages` takes explicit roots / scans `/run/opbs-media`,
      `/media`, `/mnt` on Linux.
- [x] Logs on tmpfs (`/run/opbs-rescue/rescue.log`, `/root/.config/opbs/logs`)
      with a menu entry to copy them (plus `last-result.json`) to a drive.
- [x] Linux BitLocker unlock via `cryptsetup bitlk`: `opbs bitlocker
      status/unlock/lock`, rescue menu entry, and backup path resolution
      (`DiskEnumerator` maps unlocked BitLocker partitions to
      `/dev/mapper/opbs-blk-*`, refuses unmapped ones instead of capturing
      ciphertext). Recovery passwords go to cryptsetup on stdin only.
- [x] `wizard --restore` prompts exercised on the QEMU serial console by the
      rescue menu smoke test (real hardware still to check).
- [ ] `libfuse3` loaded at runtime (`dlopen`) so a missing FUSE library only
      disables mounting instead of failing addon load.
- [x] Linux "write ISO to USB": the Linux GUI Recovery Media page and
      `media create --iso <OPBS-Rescue-amd64.iso> --usb <device> --yes`
      (`utils/linux-media-write.ts`, elevated helper `media-write-job.ts`).
      Guard refuses non-USB/internal disks, partitions, read-only and
      undersized drives, swap, protected paths (system mounts, home, cwd, the
      source ISO) and non-removable mount roots; removable-media mounts are
      unmounted first. Writes the ISO raw, flushes, and reads the range back
      to verify every byte.
- [x] Linux disk backup: disk/partition backup to `.opbs` from the desktop GUI
      and the rescue console (`[5] Back up this machine` /
      `opbs wizard --backup --destination <path>`): Linux path-based writable
      destination discovery, explicit live capture without VSS
      (`--allow-inconsistent` required; warning + `FLAG_INCONSISTENT_CAPTURE`),
      and unlocked BitLocker volume mapping (`/dev/mapper/opbs-blk-*`; locked
      partitions refused before writing).
- [x] Optional same-stick exFAT data partition: Linux GUI checkbox and
      `media create --iso ... --usb ... --yes --data-partition`; GPT planner
      adds a Microsoft Basic Data partition in trailing space, relocates the
      backup GPT, leaves MBR/ISO bytes intact, rereads the table and formats
      `OPBS-DATA` with `mkfs.exfat` (exfatprogs required). Unit tests build a
      hybrid-GPT fixture, verify CRCs/extents/MBR preservation and the
      `blockdev --rereadpt`/`mkfs.exfat` command sequence.
- [x] arm64 rescue ISO: `OPBS_RESCUE_ARCH=arm64` builds an arm64 Debian
      trixie live rootfs/payload on a native arm64 runner, uses Debian arm64
      signed `shimaa64.efi.signed` + `gcdaa64.efi.signed` (`BOOTAA64.EFI` /
      `grubaa64.efi`), PL011 serial console (`ttyAMA0`) and UEFI-only
      El Torito/GPT xorriso assembly; a host fuse3 SONAME that differs from
      trixie's `libfuse3.so.4` (Ubuntu 24.04 arm64 links `.so.3`) is staged
      by `docker-build-iso.sh` and added only when the rootfs lacks it;
      QEMU/AAVMF restore smoke runs in CI and the release attaches both
      `OPBS-Rescue-<version>-amd64.iso` and `-arm64.iso` with one combined
      `OPBS-Rescue-SHA256SUMS`.

## Phases

### Phase 0 - payload proof (shipped)

Prove the payload end to end **before** building a distribution ISO:

- `bin/opbs` - standalone Linux CLI launcher. The `node -e` workaround in
  Linux CI/docs is replaced by `node bin/opbs <command>`.
- `DiskEnumerator.isDiskBlank` Linux fix (see above) + unit test.
- `scripts/linux-rescue/stage-payload.sh` - stages a relocatable payload
  directory (node, launcher, dist, codec packages, native addon).
- `scripts/linux-rescue/make-test-image.js` - creates a small synthetic
  `.opbs` image, the expected restored bytes, and a restore config.
- `scripts/linux-rescue/qemu-smoke.sh` - builds a minimal initramfs around the
  payload and the host's Linux kernel modules (`virtio_blk`), boots QEMU with a
  blank virtio target disk, runs
  `node /payload/bin/opbs restore /restore/restore.json --elevated` as guest
  init, and fails unless the serial console reports `OPBS-SMOKE-OK` and the
  host sees a fresh MBR plus the exact restored bytes on the target image.
- CI job `linux-rescue-payload` in `.github/workflows/verify.yml`.

Success: a blank virtual disk receives a fresh partition table and the exact
captured bytes, written by the real Linux raw-I/O addon, through the guard,
with the CLI running on bundled Node inside a QEMU guest kernel.

### Phase 1 - Debian live ISO in CI (shipped)

- `scripts/linux-rescue/build-iso.sh` builds the console-only Debian trixie
  rootfs in a `debian:trixie` container (debootstrap + live-boot + payload +
  autostart service + squashfs + signed-secure-boot hybrid BIOS/UEFI ISO via
  `shim-signed`, `grub-efi-amd64-signed`, isolinux and `xorriso`);
  `docker-build-iso.sh` stages the payload and runs it.
- `scripts/linux-rescue/live/`: `opbs-rescue` autostart script,
  `opbs-rescue.service`, getty autologin drop-ins.
- `scripts/linux-rescue/qemu-iso-smoke.sh` boots the ISO under QEMU + OVMF
  (UEFI), with an ext4 "staged media" disk (`OPBS-restore.json` +
  `OPBS-Images/image.opbs`) and a blank virtio target disk, and verifies the
  `firmware=efi` + `OPBS-RESCUE-OK` markers plus the restored MBR/bytes.
- CI job `linux-rescue-iso` (`.github/workflows/verify.yml`) builds and
  boots the ISO on every push; the `rescue-iso` job in
  `.github/workflows/release-linux.yml` publishes
  `OPBS-Rescue-<version>-amd64.iso` + `OPBS-Rescue-SHA256SUMS` on tags.
- Secure Boot signing: UEFI boots through Debian's signed shim + signed GRUB
  (`shimx64.efi.signed`, `gcdx64.efi.signed`) to the Debian-signed kernel;
  BIOS uses isolinux. CI runs the restore smoke under UEFI, UEFI Secure Boot
  (OVMF `OVMF_CODE_4M.ms.fd` + `OVMF_VARS_4M.ms.fd`, q35 + SMM, asserting
  `secureboot=1`) and legacy BIOS (SeaBIOS, asserting `firmware=bios`). The
  rescue script reports `OPBS-RESCUE: secureboot=1/0/unknown` from efivars.
- Floppy devices (`/dev/fdN`, which SeaBIOS/QEMU exposes as a 4 KiB "disk")
  are ignored by Linux disk enumeration so they cannot take disk index 0.
- Still needed for real hardware: once-per-release boot check on real
  UEFI/BIOS hardware with Secure Boot on and off.

### Phase 2 - rescue UX (shipped)

- `scripts/linux-rescue/live/opbs-rescue` is now the interactive console UI:
  media mounting, staged auto-restore, then the rescue menu (wizard, staged
  restore, read-only check, shell, save logs, reboot, shut down).
- `opbs-rescue.service` attaches to `/dev/console` (`TTYPath=/dev/console`,
  `StandardInput=tty`); `getty.target` is masked so nothing else owns the
  console.
- `scripts/linux-rescue/live/autologin*.conf` were removed with the getty
  autologin (the menu's Command prompt covers the shell).
- `system-power.ts`: Linux command list (`systemctl --no-block`, then
  `poweroff -f`/`reboot -f`), selectable by platform for tests.
- CLI: `wizard --restore` goes straight to the guided restore wizard;
  `scanDrivesForImages` accepts explicit roots and on Linux scans
  `/run/opbs-media`, `/media`, `/mnt`.
- CI: `qemu-iso-smoke.sh --menu <iso>` uses `qemu-menu-driver.py` over a QEMU
  serial pipe to drive the real console: wizard restore of the fixture image
  from the media disk to the blank target, read-only check, interactive shell
  round-trip, save logs to the ext4 media disk (verified with `debugfs`),
  shutdown; the host also re-verifies the wizard-restored target.
- Linux BitLocker backend (`utils/bitlocker-linux.ts`): `lsblk` detection,
  `cryptsetup bitlkDump` protector parsing, `cryptsetup open --type bitlk
  --key-file=-` with the password on stdin, `cryptsetup close`, pure mapper
  path helpers shared with the disk enumerator; unit tests cover the no-secret
  argv/log guarantees and the locked/unlocked backup mapping. The desktop GUI
  Disk Tools panel and `.bitlocker.json` capture remain Windows-only.

### Phase 3 - convenience

- [x] "Write ISO to USB" in the Linux GUI (with confirmation) and a `media create`
  Linux variant (`media create --iso <OPBS-Rescue-amd64.iso> --usb <device> --yes`).
  Shared guard/write/verify module `utils/linux-media-write.ts`: whole
  USB/removable disks only, protected-path/system-disk/swap/read-only/size
  guards, auto-unmount of removable-media mounts, raw write + flush + read-back
  verification. The GUI runs the write through the pkexec helper
  (`media-write-job.ts`); the CLI requires root. Unit tests:
  `test/unit/linux-media-write.test.ts`.
- [x] Linux disk backup: back up Linux disks/partitions to `.opbs` from the
  desktop GUI and the rescue console (path-based writable destinations,
  crash-consistent live capture without VSS, unlocked BitLocker volume
  handling). `utils/linux-backup.ts` lists writable block-backed mounts from
  `/proc/mounts`; `ImagingEngine` (Linux platform path) requires
  `allowInconsistentCapture`, maps unlocked BitLocker partitions to
  `/dev/mapper/opbs-blk-*`, refuses locked ones, and carries `/dev/sdX` +
  partition offsets; the helper's non-Windows snapshot path converts live
  volume reads to physical disk reads, emits the no-snapshot warning and the
  image header carries `FLAG_INCONSISTENT_CAPTURE`. `wizard --backup
  --destination <path>` and the rescue `[5]` menu action drive it. Unit tests:
  `test/unit/linux-backup.test.ts`, `backup-engine.test.ts` and
  `job-runner.test.ts`; QEMU menu smoke backs up the source disk and verifies
  the image on the host.
- [x] Optional data partition on the stick (exFAT): `--data-partition` /
  Linux GUI checkbox, GPT edit with MBR/ISO preservation, `mkfs.exfat`
  (`OPBS-DATA`) — see Code prerequisites.
- [x] arm64 ISO under UEFI (Debian signed shim/GRUB, `ttyAMA0`, QEMU/AAVMF
  restore smoke) — see Code prerequisites.
- [ ] Optional network/SSH convenience.

## Verification

- Repo gate: `npm run verify`.
- Unit: Linux `lsblk` snapshot blank-disk test; `bin/opbs` launcher test;
  Linux ISO-to-USB guard/parse/write-verify tests
  (`test/unit/linux-media-write.test.ts`, including the optional GPT exFAT
  data-partition planner/apply/reread/mkfs tests); Linux backup destination
  parser (`test/unit/linux-backup.test.ts`); Linux `ImagingEngine`
  live-capture / BitLocker mapping and helper snapshot/BitLocker routing tests
  (`backup-engine.test.ts`, `job-runner.test.ts`, `restore-wizard.test.ts`).
  The Linux CI job runs the media-write and backup parser tests.
- CI Linux menu smoke now backs up a small partitioned source disk to an ext4
  backup disk through `[5]`, dumps the `.opbs` image out with `debugfs`, checks
  `FLAG_INCONSISTENT_CAPTURE` and verifies it with `verifyImage` on the host,
  in addition to the restore wizard/check/shell/save-logs/shutdown steps.
- CI Linux: `node bin/opbs` smoke tests in the `linux-native` job; QEMU boot
  and restore in `linux-rescue-payload` (Phase 0) and `linux-rescue-iso`
  (UEFI staged restore, UEFI Secure Boot staged restore with `secureboot=1`,
  legacy BIOS staged restore with `firmware=bios`, and the interactive menu
  smoke; QEMU/OVMF, KVM when the runner exposes writable `/dev/kvm`, TCG
  otherwise).
- Linux arm64: `linux-rescue-iso-arm64` runs on `ubuntu-24.04-arm`, builds
  the arm64 ISO with `OPBS_RESCUE_ARCH=arm64`, and boots it under
  QEMU/AAVMF to verify a staged restore. The release workflow builds both
  ISOs on their native runners and publishes one combined
  `OPBS-Rescue-SHA256SUMS`.
- Later hardware checks: Secure Boot on/off, firmware coverage (NVMe/SATA/USB),
  power off/reboot, and real arm64 hardware boot.

## Risks and limits

- **Secure Boot**: the chain relies on Debian's `shim-signed` +
  `grub-efi-amd64-signed` + signed kernel; CI proves it under OVMF with
  Microsoft keys enrolled, but a real firmware/Secure Boot machine is still
  needed (some firmware rejects shim/GRUB versions via SBAT or dbx updates,
  and the ISO itself is not reproducibly signed beyond the distro binaries).
- **Firmware**: `firmware-linux-free` plus non-free firmware when the
  distribution has it; rare Wi-Fi/storage firmware may still be missing.
- **BitLocker**: unlock is recovery-password only (`cryptsetup bitlk` cannot
  use TPM/smart-card/certificate protectors). Block-level restore of an image
  does not need the BitLocker key; unlock is for accessing plaintext volumes
  (images stored on a BitLocker drive, or `--read-unlocked-volume-no-vss`
  backups). Capturing recovery passwords into `.bitlocker.json` remains
  Windows-only. A real BitLocker volume test on hardware is still needed.
- **Live backup** from the media is crash-consistent only (same warning and
  inconsistent-capture flag as the Linux desktop build).
- **CI boot time**: QEMU with TCG is slow (a full distro ISO takes minutes);
  the jobs enable `/dev/kvm` where the runner allows it and keep generous
  timeouts. KVM availability on hosted runners is not guaranteed, so TCG
  must remain workable.
- **arm64**: built/tested on an arm64 CI runner via QEMU/AAVMF; real arm64
  UEFI hardware (Secure Boot and storage controllers) still needs a boot check.
  The arm64 ISO is UEFI-only (no legacy BIOS path). The boot chain uses
  Debian's signed arm64 shim/GRUB; Secure Boot enforcement on arm64 hardware
  still needs the same real-machine check as amd64.
- **Optional exFAT data partition**: needs a GPT rescue ISO, `mkfs.exfat`
  (`exfatprogs`) on the machine writing the stick, at least 64 MiB trailing
  space, and root (the existing elevated writer). It edits only the GPT
  primary/backup areas after the ISO write and read-back, leaving the ISO's
  hybrid MBR byte-for-byte unchanged; if formatting fails the error says the
  rescue ISO itself was written and verified. Mounting the new partition on
  the writing machine is left to the desktop's normal automount.
