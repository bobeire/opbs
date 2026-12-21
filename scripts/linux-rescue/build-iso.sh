#!/usr/bin/env bash
# Build the OPBS Rescue Debian live ISO (Phase 1).
#
# Runs as root inside a Debian trixie container (see docker-build-iso.sh):
#   debootstrap a console-only Debian rootfs, install the headless OPBS
#   payload + the autostart rescue service, build the live-boot initramfs,
#   squash the rootfs and assemble a hybrid BIOS/UEFI ISO with grub-mkrescue.
#
# Usage: build-iso.sh <payload-dir> <output.iso>
set -euo pipefail

if [ "$#" -lt 2 ]; then
  echo "usage: $0 <payload-dir> <output.iso>" >&2
  exit 2
fi

PAYLOAD_DIR="$(cd "$1" && pwd)"
OUT_ISO="$2"
DISTRO="${OPBS_RESCUE_DISTRO:-trixie}"
MIRROR="${OPBS_RESCUE_MIRROR:-http://deb.debian.org/debian}"
WORK="${OPBS_RESCUE_WORK:-/tmp/opbs-rescue-iso}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LIVE_DIR="$SCRIPT_DIR/live"

if [ "$(id -u)" -ne 0 ]; then
  echo "error: build-iso.sh must run as root (use docker-build-iso.sh or a Debian container)" >&2
  exit 1
fi
for required in "$PAYLOAD_DIR/node" "$PAYLOAD_DIR/bin/opbs" "$PAYLOAD_DIR/dist/cli/index.js" "$LIVE_DIR/opbs-rescue"; do
  if [ ! -e "$required" ]; then
    echo "error: missing $required (stage the payload first)" >&2
    exit 1
  fi
done

export DEBIAN_FRONTEND=noninteractive

echo "[opbs-iso] installing build tools"
apt-get update
apt-get install -y --no-install-recommends \
  debootstrap debian-archive-keyring ca-certificates \
  squashfs-tools xorriso grub-pc-bin grub-efi-amd64-bin mtools dosfstools kmod

rm -rf "$WORK"
mkdir -p "$WORK"
ROOTFS="$WORK/rootfs"

echo "[opbs-iso] debootstrap $DISTRO"
debootstrap --arch=amd64 --variant=minbase \
  --components=main,non-free-firmware \
  --include=systemd-sysv,udev,kmod,util-linux,e2fsprogs,initramfs-tools,live-boot,live-boot-initramfs-tools,linux-image-amd64,busybox \
  "$DISTRO" "$ROOTFS" "$MIRROR"

cleanup_mounts() {
  local m
  for m in dev/pts dev proc sys; do
    if mountpoint -q "$ROOTFS/$m" 2>/dev/null; then
      umount -l "$ROOTFS/$m" 2>/dev/null || true
    fi
  done
}
trap cleanup_mounts EXIT

mkdir -p "$ROOTFS/dev/pts" "$ROOTFS/proc" "$ROOTFS/sys"
mount --bind /dev "$ROOTFS/dev"
mount --bind /proc "$ROOTFS/proc"
mount --bind /sys "$ROOTFS/sys"
mount -t devpts devpts "$ROOTFS/dev/pts" 2>/dev/null || true
cp -L /etc/resolv.conf "$ROOTFS/etc/resolv.conf"

echo "[opbs-iso] installing runtime packages in the rootfs"
chroot "$ROOTFS" apt-get update
# Package names move between Debian releases (firmware split, libfuse3 ABI
# package); install whichever variants exist so the payload's NEEDED
# libfuse3.so.4 and common firmware are present.
for pkg in firmware-linux-free firmware-linux-nonfree cryptsetup-bin; do
  if chroot "$ROOTFS" apt-cache show "$pkg" >/dev/null 2>&1; then
    echo "[opbs-iso]   + $pkg"
    chroot "$ROOTFS" apt-get install -y --no-install-recommends "$pkg"
  fi
done
if [ ! -x "$ROOTFS/usr/sbin/cryptsetup" ] && [ ! -x "$ROOTFS/sbin/cryptsetup" ]; then
  echo "error: cryptsetup is missing from the rootfs (BitLocker unlock needs it)" >&2
  exit 1
fi
FUSE_PKG="$(chroot "$ROOTFS" apt-cache search --names-only '^libfuse3-[0-9]+$' 2>/dev/null | awk '{print $1}' | sort -V | tail -1)"
if [ -n "$FUSE_PKG" ]; then
  echo "[opbs-iso]   + $FUSE_PKG"
  chroot "$ROOTFS" apt-get install -y --no-install-recommends "$FUSE_PKG"
fi
if ! find "$ROOTFS/lib" "$ROOTFS/usr/lib" -name 'libfuse3.so.4*' -print -quit 2>/dev/null | grep -q .; then
  echo "error: libfuse3.so.4 not found in the rootfs (the native addon needs it at load time)" >&2
  exit 1
fi

echo "[opbs-iso] configuring live rootfs"
echo "opbs-rescue" > "$ROOTFS/etc/hostname"
printf '127.0.0.1 localhost\n127.0.1.1 opbs-rescue\n' > "$ROOTFS/etc/hosts"
rm -f "$ROOTFS/usr/sbin/policy-rc.d"
# cryptsetup bitlk maps the decrypted volume through device-mapper; load the
# core + crypt modules at boot so /dev/mapper/control exists.
install -d "$ROOTFS/etc/modules-load.d"
printf 'dm_mod\ndm_crypt\n' > "$ROOTFS/etc/modules-load.d/opbs-bitlocker.conf"

mkdir -p "$ROOTFS/opt/opbs"
cp -a "$PAYLOAD_DIR/." "$ROOTFS/opt/opbs/"
chmod +x "$ROOTFS/opt/opbs/node" "$ROOTFS/opt/opbs/bin/opbs"
install -m 0755 "$LIVE_DIR/opbs-rescue" "$ROOTFS/usr/local/bin/opbs-rescue"
install -m 0644 "$LIVE_DIR/opbs-rescue.service" "$ROOTFS/etc/systemd/system/opbs-rescue.service"
install -d "$ROOTFS/etc/systemd/system/multi-user.target.wants"
ln -sf /etc/systemd/system/opbs-rescue.service \
  "$ROOTFS/etc/systemd/system/multi-user.target.wants/opbs-rescue.service"
# The rescue menu owns /dev/console. Keep gettys off it (and off the active
# VT when /dev/console is tty0) so no login prompt or second console consumer
# races the menu; the menu's Command prompt option is the shell.
ln -sf /dev/null "$ROOTFS/etc/systemd/system/getty.target"
rm -f "$ROOTFS/etc/systemd/system/getty.target.wants/getty@tty1.service" \
  "$ROOTFS/etc/systemd/system/getty.target.wants/serial-getty@ttyS0.service" 2>/dev/null || true

# live-boot needs the live-media and storage modules in the initramfs; the
# default MODULES=dep would build an initrd for the container's kernel context.
if [ -f "$ROOTFS/etc/initramfs-tools/initramfs.conf" ]; then
  if grep -q '^MODULES=' "$ROOTFS/etc/initramfs-tools/initramfs.conf"; then
    sed -i 's/^MODULES=.*/MODULES=most/' "$ROOTFS/etc/initramfs-tools/initramfs.conf"
  else
    echo 'MODULES=most' >> "$ROOTFS/etc/initramfs-tools/initramfs.conf"
  fi
  if grep -q '^COMPRESS=' "$ROOTFS/etc/initramfs-tools/initramfs.conf"; then
    sed -i 's/^COMPRESS=.*/COMPRESS=gzip/' "$ROOTFS/etc/initramfs-tools/initramfs.conf"
  else
    echo 'COMPRESS=gzip' >> "$ROOTFS/etc/initramfs-tools/initramfs.conf"
  fi
fi
echo "[opbs-iso] rebuilding the initramfs"
chroot "$ROOTFS" update-initramfs -u -k all

KERNEL_FILE="$(ls -1 "$ROOTFS"/boot/vmlinuz-* | sort -V | tail -1)"
KVER="${KERNEL_FILE##*/vmlinuz-}"
INITRD_FILE="$ROOTFS/boot/initrd.img-$KVER"
if [ ! -f "$INITRD_FILE" ]; then
  echo "error: initramfs missing at $INITRD_FILE" >&2
  exit 1
fi

cleanup_mounts
trap - EXIT
rm -f "$ROOTFS/etc/resolv.conf"
rm -rf "$ROOTFS/var/cache/apt/archives"/* "$ROOTFS/var/lib/apt/lists"/* "$ROOTFS/tmp"/* "$ROOTFS/run"/* 2>/dev/null || true

ISO_DIR="$WORK/iso"
mkdir -p "$ISO_DIR/live" "$ISO_DIR/boot/grub"
cp "$KERNEL_FILE" "$ISO_DIR/live/vmlinuz-$KVER"
cp "$INITRD_FILE" "$ISO_DIR/live/initrd.img-$KVER"
rm -f "$ROOTFS"/boot/vmlinuz-* "$ROOTFS"/boot/initrd.img-* "$ROOTFS"/boot/System.map-* "$ROOTFS"/boot/config-* 2>/dev/null || true
du -sx --block-size=1 "$ROOTFS" | cut -f1 > "$ISO_DIR/live/filesystem.size"

echo "[opbs-iso] building squashfs"
mksquashfs "$ROOTFS" "$ISO_DIR/live/filesystem.squashfs" -comp gzip -noappend -wildcards \
  -e "proc/*" "sys/*" "dev/*" "run/*" "tmp/*" "var/cache/apt/*" "var/lib/apt/lists/*" \
  "usr/share/doc/*" "usr/share/man/*" >/dev/null

cat > "$ISO_DIR/boot/grub/grub.cfg" <<EOF
serial --unit=0 --speed=115200
terminal_input console serial
terminal_output console serial
set default=0
set timeout=1

menuentry "OPBS Rescue" {
  linux /live/vmlinuz-$KVER boot=live components console=tty0 console=ttyS0,115200 loglevel=4
  initrd /live/initrd.img-$KVER
}
EOF

mkdir -p "$(dirname "$OUT_ISO")"
echo "[opbs-iso] assembling hybrid BIOS/UEFI ISO with grub-mkrescue"
grub-mkrescue -o "$OUT_ISO" "$ISO_DIR"

echo "[opbs-iso] ISO El Torito boot catalogue:"
xorriso -indev "$OUT_ISO" -report_el_torito plain 2>/dev/null | grep -E 'El Torito|boot img|platform' | sed -n '1,12p' || true
echo "[opbs-iso] ISO /EFI/BOOT:"
xorriso -indev "$OUT_ISO" -ls /EFI/BOOT 2>/dev/null | sed -n '1,12p' || true
echo "[opbs-iso] done: $OUT_ISO ($(du -h "$OUT_ISO" | cut -f1))"
