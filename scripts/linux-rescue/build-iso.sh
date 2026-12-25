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
ARCH="${OPBS_RESCUE_ARCH:-amd64}"
case "$ARCH" in
  amd64|arm64) ;;
  *)
    echo "error: OPBS_RESCUE_ARCH must be amd64 or arm64 (got '$ARCH')" >&2
    exit 2
    ;;
esac
if [ "$ARCH" = "amd64" ]; then
  MULTIARCH=x86_64-linux-gnu
else
  MULTIARCH=aarch64-linux-gnu
fi
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LIVE_DIR="$SCRIPT_DIR/live"

# The live rootfs is built in the container's native architecture; the payload
# (Node binary + native addon) must match it. Use an arm64 host/runner for the
# arm64 ISO (CI: ubuntu-24.04-arm).
HOST_ARCH="$(dpkg --print-architecture 2>/dev/null || echo unknown)"
if [ "$ARCH" != "$HOST_ARCH" ]; then
  echo "error: building the $ARCH ISO needs a $ARCH build host (this one is $HOST_ARCH)." >&2
  echo "       The arm64 rescue ISO is built on an arm64 runner (CI: ubuntu-24.04-arm)." >&2
  exit 1
fi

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

echo "[opbs-iso] installing build tools ($ARCH)"
apt-get update
HOST_PACKAGES=(
  debootstrap debian-archive-keyring ca-certificates
  squashfs-tools xorriso mtools dosfstools kmod
)
if [ "$ARCH" = "amd64" ]; then
  HOST_PACKAGES+=(isolinux syslinux-common shim-signed grub-efi-amd64-signed)
else
  HOST_PACKAGES+=(shim-signed grub-efi-arm64-signed)
fi
apt-get install -y --no-install-recommends "${HOST_PACKAGES[@]}"

rm -rf "$WORK"
mkdir -p "$WORK"
ROOTFS="$WORK/rootfs"

KERNEL_PACKAGE="linux-image-$ARCH"
echo "[opbs-iso] debootstrap $DISTRO ($ARCH)"
debootstrap --arch="$ARCH" --variant=minbase \
  --components=main,non-free-firmware \
  --include=systemd-sysv,udev,kmod,util-linux,e2fsprogs,initramfs-tools,live-boot,live-boot-initramfs-tools,"$KERNEL_PACKAGE",busybox \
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
# libfuse3.so.4 and common firmware are present. systemd-resolved supplies
# DHCP-provided DNS for fleet/server image paths.
for pkg in firmware-linux-free firmware-linux-nonfree cryptsetup-bin systemd-resolved; do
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
# The payload's native addon was linked on the build host, which may carry the
# previous fuse3 SONAME (e.g. Ubuntu 24.04 arm64 links libfuse3.so.3 while
# Debian trixie ships libfuse3.so.4). Install any host compat libraries the
# docker-build-iso.sh helper staged, but only when the rootfs lacks that
# SONAME, and never overwrite the distro's own matching library.
if [ -d "$PAYLOAD_DIR/fuse-compat" ]; then
  for compat_lib in "$PAYLOAD_DIR"/fuse-compat/libfuse3.so.*; do
    [ -r "$compat_lib" ] || continue
    compat_name="$(basename "$compat_lib")"
    if ! find "$ROOTFS/lib" "$ROOTFS/usr/lib" -name "$compat_name" -print -quit 2>/dev/null | grep -q .; then
      install -d "$ROOTFS/usr/lib/$MULTIARCH"
      install -m 0644 "$compat_lib" "$ROOTFS/usr/lib/$MULTIARCH/$compat_name"
      echo "[opbs-iso]   + host compatibility library $compat_name"
    fi
  done
  chroot "$ROOTFS" ldconfig
fi

echo "[opbs-iso] configuring live rootfs"
echo "opbs-rescue" > "$ROOTFS/etc/hostname"
printf '127.0.0.1 localhost\n127.0.1.1 opbs-rescue\n' > "$ROOTFS/etc/hosts"
rm -f "$ROOTFS/usr/sbin/policy-rc.d"
# cryptsetup bitlk maps the decrypted volume through device-mapper; load the
# core + crypt modules at boot so /dev/mapper/control exists.
install -d "$ROOTFS/etc/modules-load.d"
printf 'dm_mod\ndm_crypt\n' > "$ROOTFS/etc/modules-load.d/opbs-bitlocker.conf"

# Fleet restore assignments / cloud images need the network up before the
# rescue console starts: configure every wired Ethernet interface with DHCP
# via systemd-networkd and enable resolved for DHCP-provided DNS. The live
# rootfs ships no NetworkManager/live-config, so without this the guest has
# no IPv4 address on real hardware or QEMU user networking.
install -d "$ROOTFS/etc/systemd/network" "$ROOTFS/etc/systemd/system/multi-user.target.wants"
cat > "$ROOTFS/etc/systemd/network/20-opbs-dhcp.network" <<'EOF'
[Match]
Name=en* eth*

[Network]
DHCP=yes
EOF
for unit in systemd-networkd.service systemd-resolved.service; do
  if [ ! -e "$ROOTFS/lib/systemd/system/$unit" ]; then
    echo "error: $unit is missing from the rescue rootfs (networking unavailable)" >&2
    exit 1
  fi
  ln -sf "/lib/systemd/system/$unit" "$ROOTFS/etc/systemd/system/multi-user.target.wants/$unit"
done

mkdir -p "$ROOTFS/opt/opbs"
cp -a "$PAYLOAD_DIR/." "$ROOTFS/opt/opbs/"
# fuse-compat is a build-time library fallback, not part of the guest payload.
rm -rf "$ROOTFS/opt/opbs/fuse-compat"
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
# systemd-resolved writes the DHCP-provided nameservers to its stub file.
ln -sf /run/systemd/resolve/stub-resolv.conf "$ROOTFS/etc/resolv.conf"
rm -rf "$ROOTFS/var/cache/apt/archives"/* "$ROOTFS/var/lib/apt/lists"/* "$ROOTFS/tmp"/* "$ROOTFS/run"/* 2>/dev/null || true

ISO_DIR="$WORK/iso"
mkdir -p "$ISO_DIR/live" "$ISO_DIR/boot/grub" "$ISO_DIR/isolinux" \
  "$ISO_DIR/EFI/BOOT" "$ISO_DIR/EFI/debian" "$ISO_DIR/.disk"
cp "$KERNEL_FILE" "$ISO_DIR/live/vmlinuz-$KVER"
cp "$INITRD_FILE" "$ISO_DIR/live/initrd.img-$KVER"
rm -f "$ROOTFS"/boot/vmlinuz-* "$ROOTFS"/boot/initrd.img-* "$ROOTFS"/boot/System.map-* "$ROOTFS"/boot/config-* 2>/dev/null || true
du -sx --block-size=1 "$ROOTFS" | cut -f1 > "$ISO_DIR/live/filesystem.size"

echo "[opbs-iso] building squashfs"
mksquashfs "$ROOTFS" "$ISO_DIR/live/filesystem.squashfs" -comp gzip -noappend -wildcards \
  -e "proc/*" "sys/*" "dev/*" "run/*" "tmp/*" "var/cache/apt/*" "var/lib/apt/lists/*" \
  "usr/share/doc/*" "usr/share/man/*" >/dev/null

# Shared kernel command line for the BIOS (isolinux) and UEFI (GRUB) menus.
# quiet keeps the console readable on real hardware (the OPBS-RESCUE messages
# are written to /dev/console by our own script, not the kernel); the nouveau
# modeset probe is disabled because its DDC/EDID errors flood machines with an
# NVIDIA card and no attached monitor on every output.
if [ "$ARCH" = "arm64" ]; then
  SERIAL_CONSOLE="ttyAMA0"
else
  SERIAL_CONSOLE="ttyS0"
fi
LIVE_APPEND="boot=live components console=tty0 console=$SERIAL_CONSOLE,115200 loglevel=4 quiet nouveau.modeset=0"

# The LAST console= parameter becomes /dev/console, which is where systemd and
# the rescue menu read and write. The serial entry keeps the headless/CI path
# (and is the default); the screen entry puts /dev/console on tty0 so a local
# keyboard and monitor drive the menu.
LIVE_APPEND_SERIAL="$LIVE_APPEND"
# The screen entry hides KERN_ERR too (loglevel=3): machines with broken firmware
# tables print pages of harmless ACPI errors at boot, and a rescue user needs
# the OPBS menu, not the interpreter's complaints (dmesg still has them; the
# serial entry keeps loglevel=4 for diagnostics).
LIVE_APPEND_SCREEN="boot=live components console=$SERIAL_CONSOLE,115200 console=tty0 loglevel=3 quiet nouveau.modeset=0"

if [ "$ARCH" = "amd64" ]; then
cat > "$ISO_DIR/boot/grub/grub.cfg" <<EOF
serial --unit=0 --speed=115200
terminal_input console serial
terminal_output console serial
set default=0
set timeout=5

menuentry "OPBS Rescue (serial / headless console)" {
  linux /live/vmlinuz-$KVER $LIVE_APPEND_SERIAL
  initrd /live/initrd.img-$KVER
}

menuentry "OPBS Rescue (screen + keyboard)" {
  linux /live/vmlinuz-$KVER $LIVE_APPEND_SCREEN
  initrd /live/initrd.img-$KVER
}
EOF

cat > "$ISO_DIR/isolinux/isolinux.cfg" <<EOF
DEFAULT opbs
PROMPT 0
TIMEOUT 50
LABEL opbs
  KERNEL /live/vmlinuz-$KVER
  INITRD /live/initrd.img-$KVER
  APPEND $LIVE_APPEND_SERIAL
LABEL opbs-screen
  MENU LABEL OPBS Rescue (screen + keyboard)
  KERNEL /live/vmlinuz-$KVER
  INITRD /live/initrd.img-$KVER
  APPEND $LIVE_APPEND_SCREEN
EOF
for f in /usr/lib/ISOLINUX/isolinux.bin /usr/lib/syslinux/modules/bios/ldlinux.c32; do
  if [ ! -r "$f" ]; then
    echo "error: missing syslinux/isolinux file $f (install isolinux syslinux-common)" >&2
    exit 1
  fi
done
cp /usr/lib/ISOLINUX/isolinux.bin "$ISO_DIR/isolinux/isolinux.bin"
cp /usr/lib/syslinux/modules/bios/ldlinux.c32 "$ISO_DIR/isolinux/ldlinux.c32"
else
# arm64 is UEFI-only (no isolinux/legacy BIOS). GRUB's UEFI console follows the
# firmware output (serial on headless arm64 boards/AAVMF); keep the same two
# entries with the PL011 serial device.
cat > "$ISO_DIR/boot/grub/grub.cfg" <<EOF
set default=0
set timeout=5

menuentry "OPBS Rescue (serial / headless console)" {
  linux /live/vmlinuz-$KVER $LIVE_APPEND_SERIAL
  initrd /live/initrd.img-$KVER
}

menuentry "OPBS Rescue (screen + keyboard)" {
  linux /live/vmlinuz-$KVER $LIVE_APPEND_SCREEN
  initrd /live/initrd.img-$KVER
}
EOF
fi

# Secure Boot chain: firmware -> Debian shim (signed by Microsoft UEFI CA) ->
# Debian signed GRUB (removable-media image) -> Debian signed kernel.
if [ "$ARCH" = "amd64" ]; then
  SHIM_EFI=/usr/lib/shim/shimx64.efi.signed
  GRUB_EFI=/usr/lib/grub/x86_64-efi-signed/gcdx64.efi.signed
  MM_EFI=/usr/lib/shim/mmx64.efi.signed
  EFI_BOOT_NAME=BOOTX64.EFI
  EFI_GRUB_NAME=grubx64.efi
  MM_NAME=mmx64.efi
  EFI_IMG_SECTORS=8192
else
  SHIM_EFI=/usr/lib/shim/shimaa64.efi.signed
  GRUB_EFI=/usr/lib/grub/arm64-efi-signed/gcdaa64.efi.signed
  MM_EFI=/usr/lib/shim/mmaa64.efi.signed
  EFI_BOOT_NAME=BOOTAA64.EFI
  EFI_GRUB_NAME=grubaa64.efi
  MM_NAME=mmaa64.efi
  EFI_IMG_SECTORS=16384
fi
for f in "$SHIM_EFI" "$GRUB_EFI"; do
  if [ ! -r "$f" ]; then
    echo "error: missing signed Secure Boot binary $f (install shim-signed and grub-efi-$ARCH-signed)" >&2
    exit 1
  fi
done
cp -L "$SHIM_EFI" "$ISO_DIR/EFI/BOOT/$EFI_BOOT_NAME"
cp -L "$GRUB_EFI" "$ISO_DIR/EFI/BOOT/$EFI_GRUB_NAME"
if [ -r "$MM_EFI" ]; then
  cp -L "$MM_EFI" "$ISO_DIR/EFI/BOOT/$MM_NAME"
fi

# The signed GRUB's memdisk config locates the live medium by /.disk/info and
# loads /boot/grub/grub.cfg from it. The redirect at EFI/debian/grub.cfg is
# the fallback for GRUB starting with its prefix on the EFI system partition.
cat > "$WORK/efi-redirect.cfg" <<'EOF'
search --set=root --file /.disk/info
set prefix=($root)/boot/grub
configfile ($root)/boot/grub/grub.cfg
EOF
printf 'OPBS Rescue\n' > "$ISO_DIR/.disk/info"
cp "$WORK/efi-redirect.cfg" "$ISO_DIR/EFI/debian/grub.cfg"

echo "[opbs-iso] building EFI system partition image with signed shim/GRUB"
EFI_IMG="$ISO_DIR/boot/grub/efi.img"
rm -f "$EFI_IMG"
mkfs.msdos -C "$EFI_IMG" "$EFI_IMG_SECTORS" >/dev/null
for dir in ::EFI ::EFI/BOOT ::EFI/debian ::boot ::boot/grub; do
  mmd -i "$EFI_IMG" "$dir"
done
mcopy -i "$EFI_IMG" "$ISO_DIR/EFI/BOOT/$EFI_BOOT_NAME" "::EFI/BOOT/$EFI_BOOT_NAME"
mcopy -i "$EFI_IMG" "$ISO_DIR/EFI/BOOT/$EFI_GRUB_NAME" "::EFI/BOOT/$EFI_GRUB_NAME"
if [ -r "$ISO_DIR/EFI/BOOT/$MM_NAME" ]; then
  mcopy -i "$EFI_IMG" "$ISO_DIR/EFI/BOOT/$MM_NAME" "::EFI/BOOT/$MM_NAME"
fi
mcopy -i "$EFI_IMG" "$WORK/efi-redirect.cfg" ::EFI/debian/grub.cfg
mcopy -i "$EFI_IMG" "$WORK/efi-redirect.cfg" ::boot/grub/grub.cfg

mkdir -p "$(dirname "$OUT_ISO")"
rm -f "$OUT_ISO"
if [ "$ARCH" = "amd64" ]; then
  echo "[opbs-iso] assembling hybrid BIOS (isolinux) / UEFI Secure Boot ISO"
  xorriso -as mkisofs \
    -iso-level 3 -r -J -joliet-long -l -cache-inodes \
    -V OPBS_RESCUE \
    -isohybrid-mbr /usr/lib/ISOLINUX/isohdpfx.bin -partition_offset 16 \
    -c isolinux/boot.cat \
    -b isolinux/isolinux.bin \
    -no-emul-boot -boot-load-size 4 -boot-info-table \
    -eltorito-alt-boot \
    -e boot/grub/efi.img -no-emul-boot \
    -isohybrid-gpt-basdat \
    -o "$OUT_ISO" "$ISO_DIR"
else
  echo "[opbs-iso] assembling UEFI Secure Boot arm64 ISO (El Torito EFI + GPT)"
  xorriso -as mkisofs \
    -iso-level 3 -r -J -joliet-long -l -cache-inodes \
    -V OPBS_RESCUE \
    -eltorito-platform efi \
    -e boot/grub/efi.img -no-emul-boot \
    -isohybrid-gpt-basdat \
    -o "$OUT_ISO" "$ISO_DIR"
fi

echo "[opbs-iso] ISO El Torito boot catalogue:"
xorriso -indev "$OUT_ISO" -report_el_torito plain 2>/dev/null | grep -E 'El Torito|boot img|platform' | sed -n '1,12p' || true
echo "[opbs-iso] ISO /EFI/BOOT:"
xorriso -indev "$OUT_ISO" -ls /EFI/BOOT 2>/dev/null | sed -n '1,12p' || true
echo "[opbs-iso] done: $OUT_ISO ($(du -h "$OUT_ISO" | cut -f1))"
