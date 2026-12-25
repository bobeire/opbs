# OPBS on Linux (experimental)

The Linux port is in progress. It is good enough to run the GUI, inspect
images, use repositories, do versioned file/folder backups and take live
crash-consistent disk/partition backups (`.opbs`); it is not a replacement for
the Windows build yet: VSS snapshots and real-disk restore from the desktop
GUI have not been ported.

## What works

- **Native addon**: builds on Linux with the Win32 bindings compiled out
  (`#ifdef _WIN32`). It exposes zstd, POSIX raw block I/O
  (`readBlocks`/`writeBlocks`/`closeAllHandles`, using `pread`/`pwrite`) and the
  partition-table builder (GPT/MBR).
- **Restore into a disk-image file**: a restore target whose device path is a
  regular file is written straight into it (no volume lock, no Win32 disk
  path), so an image can be restored without touching a disk.
- **Linux restore guard**: before any write to a block device, OPBS refuses a
  disk that hosts the running system, swap or a mounted filesystem (see
  `linux-restore-guard.ts`).
- **Linux disk backup**: back up selected Linux disks/partitions to `.opbs`
  from the desktop Backup wizard or the rescue console (`opbs wizard --backup`
  / `[5] Back up this machine`). Linux has no VSS: the capture is live and
  crash-consistent, only runs when the inconsistent-capture option
  (`--allow-inconsistent` / `allowInconsistentCapture`) is enabled, and the
  image header is marked inconsistent with warnings. Partitions are read
  through `/dev/<disk>` + offset; unlocked BitLocker partitions
  (`/dev/mapper/opbs-blk-*`) are read from their decrypted mapper, while locked
  ones are refused before writing. Destinations are plain POSIX paths (the
  rescue console lists mounted writable filesystems).
- **Headless CLI** (`dist/cli/index.js` - the same entry the WinPE payload
  uses): repository commands (`repo init/audit/list`) and versioned file
  backups (`files backup/list/verify/restore`).
- **Image engine**: reading/writing `.opbs` images, parity sidecars, the NTFS
  reader, repository code, browsing and extracting files from images.
- **GUI**: Electron starts under a virtual display, every view renders, and
  disks are enumerated through `lsblk` (`DiskEnumerator` on non-Windows).
- **Mounting partitions** through a read-only FUSE filesystem (`fuse_mount.cpp`)
  on a directory mountpoint - the Linux counterpart of the WinFsp mount, served
  by the same `stat`/`read`/`readDir` bridge. No elevation is needed.
- **Packaging**: an AppImage is built by `electron-builder --linux AppImage`.

Windows-only IPC backends degrade to empty results instead of crashing - for
example VSS and BitLocker simply report unavailable.

One known packaging limitation: the native addon links `libfuse3` at load time,
so the AppImage needs the FUSE 3 runtime installed (e.g. `libfuse3-3` /
`libfuse3t64`) or the app cannot start. Loading it at runtime so that a missing
FUSE only disables mounting is planned.

## BitLocker

Linux status/unlock uses `cryptsetup` BITLK (as root or in the rescue console):
`opbs bitlocker status [--json]` lists BitLocker volumes (`lsblk` detection +
`cryptsetup bitlkDump` protector types), and `opbs bitlocker unlock <device>`
takes the 48-digit recovery password (prompted without echo, or one line on
stdin - never on argv or in logs) and maps the decrypted volume at
`/dev/mapper/opbs-blk-<device>`. `opbs bitlocker lock <device>` closes the
mapping. TPM / smart-card / certificate unlock is not supported by cryptsetup
and not offered; capturing recovery passwords into `.bitlocker.json` sidecars
is the Windows `Get-BitLockerVolume` path only.

For backups, `backup --read-unlocked-volume-no-vss` resolves a BitLocker
partition to its `/dev/mapper` plaintext device only while unlocked and
refuses an unmapped one instead of silently capturing ciphertext. The rescue
console's *Unlock a BitLocker volume* menu entry unlocks a volume and mounts
the plaintext filesystem read-only, so images stored on a BitLocker drive
become visible to the restore wizard.

## What is still Windows-only

- **BitLocker in the desktop GUI / sidecar capture**: the Disk Tools BitLocker
  panel is drive-letter based and Windows-only for now (Linux has the
  `opbs bitlocker` CLI and the rescue menu); `.bitlocker.json` recovery-key
  capture needs PowerShell/Windows. Viewing an existing sidecar is
  platform-independent crypto and can be exposed on Linux later. Linux disk
  backup still reads unlocked BitLocker partitions through
  `/dev/mapper/opbs-blk-*` and refuses locked ones with an unlock hint.
- **Restore to a real disk from the desktop GUI**: the CLI and rescue media
  restore through the Linux guard, but the desktop GUI has no real-disk target
  workflow yet (only the restore-to-disk-image-file path).
- **VSS snapshots**. Snapshots are Windows-only; on Linux a disk backup is a
  live crash-consistent capture, is refused unless the inconsistent-capture
  option is enabled, marks the image inconsistent, and saves a warning.

## Work list

Linux port items still open, in rough priority order:

- [x] **Write ISO to USB** - Linux GUI Recovery Media page and CLI
  `sudo node bin/opbs media create --iso <OPBS-Rescue-amd64.iso> --usb /dev/sdX --yes`
  (root is already available in the rescue console). Whole USB/removable disks
  only; refuses internal system disks, mounted/protected paths, swap,
  read-only and undersized drives; unmounts removable-media mounts (`/media`,
  `/run/media`, `/mnt`, `/run/opbs-media`, `/tmp`); writes the ISO raw, flushes
  and reads it back to verify every byte. The GUI confirms the erase and runs
  the write through `pkexec`. Add `--data-partition` (or the GUI checkbox) to
  create an exFAT `OPBS-DATA` data partition in the remaining USB space after
  the ISO: the GPT is extended in place (hybrid MBR and ISO bytes untouched,
  backup GPT moved to the end), then `mkfs.exfat` (exfatprogs) formats it.
  The rescue console mounts it automatically like any attached drive.
- [x] **arm64 rescue ISO** - `OPBS_RESCUE_ARCH=arm64` builds the UEFI-only
  arm64 Debian live ISO on an arm64 host/runner (CI `ubuntu-24.04-arm`) with
  signed arm64 shim/GRUB; release publishes both `-amd64.iso` and `-arm64.iso`
  under one `OPBS-Rescue-SHA256SUMS`.
- [x] **Disk backup on Linux** - back up Linux disks/partitions to `.opbs` from
  the desktop GUI and the rescue console (`[5] Back up this machine` /
  `opbs wizard --backup --destination <path>`). Linux path-based writable
  destination discovery (`/proc/mounts`), explicit crash-consistent live
  capture without VSS (`--allow-inconsistent` / `allowInconsistentCapture`,
  required by `ImagingEngine` on Linux; warning + `FLAG_INCONSISTENT_CAPTURE`),
  and unlocked BitLocker volume mapping (`/dev/mapper/opbs-blk-*`; locked
  partitions refused with an `opbs bitlocker unlock` hint). The rescue menu
  mounts the selected destination drive read-write while the wizard runs.
- [ ] Real-disk restore from the desktop GUI (the CLI and rescue media already
  restore through the Linux restore guard).
- [ ] `libfuse3` loaded at runtime (`dlopen`) so a missing FUSE library only
  disables mounting instead of failing addon load.

## Build

```bash
npm ci
sudo apt-get install libfuse3-dev   # only for the FUSE mount binding
npm run build:native   # Linux build: zstd + posix I/O + partition tables + FUSE
npm run build
npx electron-builder --linux AppImage   # optional package
```

## CLI on Linux

The Electron main process cannot run as the CLI on Linux (it expects the
Electron app object), so run the CLI through the launcher with a stock Node
runtime:

```bash
node bin/opbs repo list /path/to/repo
# live crash-consistent disk backup as root (in the rescue console run without sudo)
sudo node bin/opbs backup job.json --elevated --allow-inconsistent
# interactive backup wizard, optionally preset to a mounted destination
sudo node bin/opbs wizard --backup [--destination /media/usb/OPBS]
```

`bin/opbs` is also the headless entry point for the rescue media payload.
On Linux the backup job JSON uses the usual `sourceDiskIndex` /
`sourcePartitions` / `destinationPath` fields; `allowInconsistentCapture`
(or `--allow-inconsistent`) is required, and the destination must be an
existing directory on a writable filesystem. The GUI Backup wizard shows the
Linux live-capture warning and the "Capture live without a snapshot (required
on Linux)" option.

## Rescue media

The design and phased plan for a bootable Linux rescue medium ("OPBS Rescue" -
a Debian live ISO carrying the headless CLI payload) is in
[docs/linux-rescue.md](linux-rescue.md). The payload proof (Linux CLI launcher
+ QEMU guest restore smoke test) and the Debian live ISO build / QEMU-OVMF
restore test live in `scripts/linux-rescue/`:

```bash
# payload proof (Phase 0)
bash scripts/linux-rescue/qemu-smoke.sh
# build the rescue ISO in a Debian trixie container (Phase 1)
bash scripts/linux-rescue/docker-build-iso.sh /tmp/OPBS-Rescue-dev-amd64.iso
# boot-test the ISO under QEMU/OVMF: staged restore, Secure Boot, BIOS, menu
bash scripts/linux-rescue/qemu-iso-smoke.sh /tmp/OPBS-Rescue-dev-amd64.iso
bash scripts/linux-rescue/qemu-iso-smoke.sh --secure-boot /tmp/OPBS-Rescue-dev-amd64.iso
bash scripts/linux-rescue/qemu-iso-smoke.sh --bios /tmp/OPBS-Rescue-dev-amd64.iso
bash scripts/linux-rescue/qemu-iso-smoke.sh --menu /tmp/OPBS-Rescue-dev-amd64.iso
# arm64: build on an arm64 host/runner, then test under QEMU/AAVMF (UEFI only)
OPBS_RESCUE_ARCH=arm64 bash scripts/linux-rescue/docker-build-iso.sh /tmp/OPBS-Rescue-dev-arm64.iso
bash scripts/linux-rescue/qemu-iso-smoke.sh --arch arm64 /tmp/OPBS-Rescue-dev-arm64.iso
```

The UEFI boot chain is Secure Boot signed with Debian's shim + signed GRUB
(`shim-signed`, `grub-efi-amd64-signed` / `grub-efi-arm64-signed`) and the
Debian-signed kernel; legacy BIOS boots through isolinux on amd64. The rescue
console reports `firmware=` and `secureboot=` at startup.

The ISO boots into `opbs-rescue` on `/dev/console`. It mounts attached
filesystems read-only under `/run/opbs-media`. If an `OPBS-restore.json` is
staged on attached media, it restores that image (relative paths and
`OPBS-Images/<name>` are resolved on the same medium), prints
`OPBS-RESCUE-OK` / `OPBS-RESCUE-FAIL` and powers off on success. Otherwise it
shows the rescue menu: guided restore wizard (`opbs wizard --restore` on the
mounted media), staged restore, read-only machine check, unlock a BitLocker
volume (`cryptsetup bitlk`, then the decrypted filesystem is mounted
read-only), back up this machine (`[5]`: pick an attached filesystem, remount
it read-write, run `opbs wizard --backup`, then return it to read-only),
command prompt, save logs to a drive, reboot, shut down.
`scripts/linux-rescue/qemu-menu-driver.py` drives that menu over the QEMU
serial line in the `--menu` test, including a live backup whose `.opbs` image
is dumped from the backup disk and verified on the host.

To write the published rescue ISO to a USB stick, open **Recovery Media** in
the desktop app (choose the ISO, the USB disk, confirm, and approve the polkit
password prompt), or from a terminal:

```bash
sudo node bin/opbs media create --iso /path/OPBS-Rescue-<version>-amd64.iso --usb /dev/sdX --yes
# optional exFAT OPBS-DATA partition in the remaining USB space (needs exfatprogs)
sudo node bin/opbs media create --iso /path/OPBS-Rescue-<version>-amd64.iso --usb /dev/sdX --yes --data-partition
```

`--usb` is the whole disk device (`/dev/sdb`, not `/dev/sdb1`); `--yes` confirms
that the stick is erased. The writer refuses internal disks and protected
mounts, unmounts the stick first, then writes and verifies the data.

## Disk devices

On Linux disks and partitions come from `lsblk`, with their kernel paths
(`/dev/nvme0n1`, `/dev/nvme0n1p2`). Raw I/O opens those paths like any file,
so no kernel driver is involved - the same no-kernel-driver rule as Windows.

Block devices are root-only by default, so a backup that reads a disk needs
elevated rights. For those jobs OPBS launches its helper through `pkexec`
(a polkit prompt - the Linux counterpart of the UAC prompt); everything else
runs unprivileged, including mounts (FUSE) and all work on images,
repositories and file/folder backups.

## Tests

`npm run verify` is the gate. CI additionally runs a Linux job that builds the
addon on Ubuntu, runs the CLI smoke tests (repository + file backup/restore),
and executes the portable image, browse, extract and repository suites there.

The FUSE mount test (`test/unit/native-fuse.test.ts`) is opt-in: it hangs on
the CI runner, so it only runs with `OPBS_FUSE_TEST=1` on a machine with
`/dev/fuse`. The rest of the FUSE binding is compile-checked in CI.
