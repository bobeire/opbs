# Linux rescue media ("OPBS Rescue")

Design and delivery plan for the Linux recovery media - the counterpart of the
WinPE media: a bootable USB/ISO that restores (and can take) OPBS backups on a
machine with no working OS.

Status: design written 2026-12-21; Phase 0 (payload proof) implemented, CI
validation pending.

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
kernel/initramfs, BitLocker unlock (needs `cryptsetup bitlk` wiring first).

## Decision: Debian live + the headless payload

**Base: a console-only Debian live image built with `live-build` in CI.**
Reasons:

- glibc, so the prebuilt native addon (and the existing `.deb`) work as-is;
- Debian's signed shim/GRUB keeps a UEFI Secure Boot path plus legacy BIOS;
- firmware and storage drivers come from the distro, not from us;
- `live-build` runs on the Ubuntu CI runner; the ISO can be built and
  published next to the AppImage/.deb;
- testable in QEMU/OVMF in CI.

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
data lives on an attached exFAT/ext4 drive (an optional same-stick data
partition can come later).

### Rejected / deferred alternatives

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

- console-only Debian live, amd64 (arm64 later), kernel + `firmware-linux` and
  storage drivers;
- bundled Node LTS and the payload above;
- `libfuse3` runtime (mounting is optional; needed only if the addon still
  links it at load time);
- `cryptsetup` (reserved for `bitlk`-based BitLocker unlock later);
- tty autostart menu: *Restore (wizard)*, *Restore from staged config*,
  *Scan `OPBS-Images/`*, *Shell*, *Power off / Reboot*.

## Code prerequisites

- [x] Linux CLI launcher `bin/opbs` (Phase 0).
- [x] Linux blank-target detection: `DiskEnumerator.isDiskBlank` uses the
      `lsblk` snapshot instead of the Win32-only native call, so restoring to
      an empty disk on Linux writes a fresh partition table (Phase 0).
- [ ] `system-power.ts` Linux branch: `systemctl poweroff`/`reboot` with
      syscall fallback (`wpeutil` is Windows-only).
- [ ] `wizard` prompts verified on a plain console TTY running as root.
- [ ] `libfuse3` loaded at runtime (`dlopen`) so a missing FUSE library only
      disables mounting instead of failing addon load.
- [ ] optional: Linux "write ISO to USB" (`media create` equivalent).

## Phases

### Phase 0 - payload proof (current)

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

### Phase 1 - Debian live ISO in CI

- `live-build` config in the repo (console-only, amd64) that installs the
  staged payload and the tty autostart entry.
- CI builds `OPBS-Rescue-<version>-amd64.iso` and a SHA-256, attached to tag
  releases alongside the AppImage/.deb.
- CI boot test under QEMU + OVMF (UEFI), running the same restore check as
  Phase 0; once-per-release boot check on real hardware (UEFI/BIOS, Secure
  Boot on/off).

### Phase 2 - rescue UX

- Autostart console menu on tty1 (wizard, staged config, scan images, shell,
  power off/reboot), Linux `system-power` support, logs on tmpfs with an
  option to copy them to the USB stick.
- Same staged-config conventions as WinPE (`OPBS-restore.json`).

### Phase 3 - convenience

- "Write ISO to USB" in the Linux GUI (with confirmation) and a `media create`
  Linux variant.
- Optional data partition on the stick (exFAT), arm64 ISO, optional
  network/SSH.

## Verification

- Repo gate: `npm run verify`.
- Unit: Linux `lsblk` snapshot blank-disk test; `bin/opbs` launcher test.
- CI Linux: `node bin/opbs` smoke tests in the `linux-native` job; QEMU boot
  and restore in `linux-rescue-payload`.
- Later hardware checks: Secure Boot on/off, firmware coverage (NVMe/SATA/USB),
  power off/reboot.

## Risks and limits

- **Secure Boot / firmware**: Debian's signed boot chain must be confirmed on
  real UEFI hardware; firmware packages add size (`firmware-linux`).
- **BitLocker**: images of unlocked volumes restore at block level; locked
  BitLocker volumes need `cryptsetup bitlk` wiring, not done yet.
- **Live backup** from the media is crash-consistent only (same warning and
  inconsistent-capture flag as the Linux desktop build).
- **CI boot time**: QEMU without KVM uses TCG, so guest boot + Node cold start
  is slower; the initramfs payload stays minimal and the job keeps a generous
  timeout. A full distro ISO boot test may run as a separate/nightly job.
