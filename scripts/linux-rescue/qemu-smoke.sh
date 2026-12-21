#!/usr/bin/env bash
# Linux rescue payload proof (Phase 0).
#
# Boots a minimal Linux guest in QEMU with the staged headless OPBS payload,
# restores a synthetic .opbs image to a blank virtio disk through the real
# Linux raw-I/O addon and the Linux restore guard, and verifies the MBR and
# restored bytes on the host afterwards.
#
# Host requirements (Ubuntu/Debian package names):
#   qemu-system-x86 busybox-static cpio linux-image-virtual zstd xz-utils
#   util-linux kmod (lsblk, modprobe) + a built dist/ and native addon
#
# Environment:
#   OPBS_SMOKE_WORK=<dir>     base directory for the scratch dir (default /tmp)
#   OPBS_SMOKE_KEEP=1         keep the scratch dir even on success
#   OPBS_SMOKE_KERNEL=<path>  override the kernel picked from /boot
#   OPBS_SMOKE_TIMEOUT=<sec>  QEMU timeout (default 300)
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

BASE_DIR="${OPBS_SMOKE_WORK:-${TMPDIR:-/tmp}}"
mkdir -p "$BASE_DIR"
WORK="$(mktemp -d "$BASE_DIR/opbs-rescue-smoke-XXXXXX")"
KEEP_WORK="${OPBS_SMOKE_KEEP:-0}"

cleanup() {
  rc=$?
  trap - EXIT
  if [ "$KEEP_WORK" = "1" ] || [ "$rc" -ne 0 ]; then
    echo "[linux-rescue-smoke] scratch dir kept at $WORK" >&2
  else
    rm -rf "$WORK"
  fi
  exit "$rc"
}
trap cleanup EXIT

log() { echo "[linux-rescue-smoke] $*"; }
fail() { echo "[linux-rescue-smoke] FAIL: $*" >&2; exit 1; }

# --- 1. Kernel and modules --------------------------------------------------
pick_kernel() {
  local k v
  # Prefer the installed -generic kernel (the runner's own kernels may have no
  # matching modules tree), newest first; fall back to any kernel image.
  for list in "/boot/vmlinuz-*-generic" "/boot/vmlinuz-*"; do
    for k in $(ls -1 $list 2>/dev/null | sort -Vr || true); do
      v="${k##*/vmlinuz-}"
      if [ -d "/lib/modules/$v" ]; then
        echo "$k"
        return 0
      fi
    done
  done
  return 1
}

KERNEL="${OPBS_SMOKE_KERNEL:-}"
if [ -z "$KERNEL" ]; then
  KERNEL="$(pick_kernel || true)"
fi
[ -n "$KERNEL" ] && [ -f "$KERNEL" ] || fail "no kernel with modules found under /boot (install linux-image-virtual)"
KVER="${KERNEL##*/vmlinuz-}"
[ -d "/lib/modules/$KVER" ] || fail "no modules for $KVER under /lib/modules"
KERNEL_SRC="$KERNEL"
# Debian/Ubuntu 7.0+ kernels install /boot/vmlinuz-* as root-only (0600):
# stage a readable copy inside the scratch dir for QEMU.
KERNEL="$WORK/vmlinuz"
if ! cp "$KERNEL_SRC" "$KERNEL" 2>/dev/null; then
  if command -v sudo >/dev/null 2>&1 && sudo -n cp "$KERNEL_SRC" "$KERNEL" 2>/dev/null; then
    sudo -n chown "$(id -u):$(id -g)" "$KERNEL" 2>/dev/null || true
    chmod 0644 "$KERNEL" 2>/dev/null || true
  else
    fail "cannot read kernel $KERNEL_SRC (copy it to a readable path or pass OPBS_SMOKE_KERNEL)"
  fi
fi
log "kernel: $KERNEL_SRC ($KVER)"

# --- 2. Stage the payload and the synthetic fixture -------------------------
ROOTFS="$WORK/rootfs"
mkdir -p "$ROOTFS"/{bin,usr/bin,sbin,etc,proc,sys,dev,tmp,root,run,modules,restore}
bash "$SCRIPT_DIR/stage-payload.sh" "$ROOTFS/payload" >/dev/null

FIXTURE="$WORK/fixture"
if ! node "$SCRIPT_DIR/make-test-image.js" "$FIXTURE" > "$WORK/fixture.log" 2>&1; then
  cat "$WORK/fixture.log" >&2 || true
  fail "synthetic fixture generation failed"
fi
cp "$FIXTURE/image.opbs" "$ROOTFS/restore/image.opbs"
cp "$FIXTURE/restore.json" "$ROOTFS/restore/restore.json"

TARGET="$WORK/target.img"
truncate -s 134217728 "$TARGET"

# --- 3. Build the initramfs rootfs ------------------------------------------
BUSYBOX="$(command -v busybox || true)"
[ -n "$BUSYBOX" ] || fail "busybox not found (install busybox-static)"
cp -L "$BUSYBOX" "$ROOTFS/bin/busybox"
chmod +x "$ROOTFS/bin/busybox"
for applet in sh ash mount umount sleep insmod poweroff reboot echo cat ls mkdir dmesg grep awk sed head tail cut sort tr readlink sync true false printf chmod cp mv rm touch stat; do
  ln -sf busybox "$ROOTFS/bin/$applet"
done
ln -sf /proc/mounts "$ROOTFS/etc/mtab"

: > "$WORK/libdirs.txt"
copy_libs() {
  local src="$1" lib
  { ldd "$src" 2>/dev/null || true; } | awk '{ for (i = 1; i <= NF; i++) if ($i ~ /^\//) print $i }' | sort -u > "$WORK/ldd.txt"
  while read -r lib; do
    [ -n "$lib" ] || continue
    [ -e "$lib" ] || { log "warning: shared library missing on host: $lib"; continue; }
    mkdir -p "$ROOTFS$(dirname "$lib")"
    cp -L "$lib" "$ROOTFS$lib"
    chmod +x "$ROOTFS$lib" 2>/dev/null || true
    dirname "$lib" >> "$WORK/libdirs.txt"
  done < "$WORK/ldd.txt"
}

copy_bin() {
  local src="$1" dest="$2"
  mkdir -p "$ROOTFS$(dirname "$dest")"
  cp -L "$src" "$ROOTFS$dest"
  chmod +x "$ROOTFS$dest"
  copy_libs "$ROOTFS$dest"
}

LSBLK="$(command -v lsblk || true)"
[ -n "$LSBLK" ] || fail "lsblk not found (install util-linux)"
copy_bin "$LSBLK" /usr/bin/lsblk
copy_libs "$ROOTFS/payload/node"
copy_libs "$ROOTFS/payload/src/native/build/Release/opbs_native.node"
sort -u "$WORK/libdirs.txt" | tr '\n' ':' | sed 's/:$//' > "$ROOTFS/etc/ld.so.dirs"

: > "$WORK/module-paths.txt"
for mod in virtio_pci virtio_blk; do
  { modprobe -S "$KVER" --show-depends "$mod" 2>/dev/null || true; } \
    | awk '$1 == "insmod" { print $2 }' >> "$WORK/module-paths.txt"
done
awk '!seen[$0]++' "$WORK/module-paths.txt" > "$WORK/module-paths.dedup"
: > "$ROOTFS/modules.order"
while read -r modpath; do
  [ -n "$modpath" ] || continue
  [ -f "$modpath" ] || { log "warning: module file missing: $modpath"; continue; }
  base="$(basename "$modpath")"
  case "$base" in
    *.ko) out="$base"; cp "$modpath" "$ROOTFS/modules/$out" ;;
    *.ko.zst) out="${base%.zst}"; zstd -dc "$modpath" > "$ROOTFS/modules/$out" ;;
    *.ko.xz) out="${base%.xz}"; xz -dc "$modpath" > "$ROOTFS/modules/$out" ;;
    *.ko.gz) out="${base%.gz}"; gzip -dc "$modpath" > "$ROOTFS/modules/$out" ;;
    *) out="$base"; cp "$modpath" "$ROOTFS/modules/$out" ;;
  esac
  echo "$out" >> "$ROOTFS/modules.order"
done < "$WORK/module-paths.dedup"
log "guest modules: $(tr '\n' ' ' < "$ROOTFS/modules.order")"
if [ ! -s "$ROOTFS/modules.order" ]; then
  log "note: no loadable modules listed for virtio_pci/virtio_blk (builtin kernel?)"
fi

cp "$SCRIPT_DIR/guest-init.sh" "$ROOTFS/init"
chmod +x "$ROOTFS/init"

INITRD="$WORK/initrd.cpio.gz"
( cd "$ROOTFS" && find . -print0 | cpio --null -o --format=newc 2>/dev/null | gzip -1 ) > "$INITRD"
log "initramfs: $(du -h "$INITRD" | cut -f1)"

# --- 4. Boot the guest -------------------------------------------------------
QEMU="${OPBS_SMOKE_QEMU:-qemu-system-x86_64}"
command -v "$QEMU" >/dev/null 2>&1 || fail "$QEMU not found (install qemu-system-x86)"
SERIAL="$WORK/serial.log"
TIMEOUT="${OPBS_SMOKE_TIMEOUT:-300}"

log "booting QEMU (TCG) - timeout ${TIMEOUT}s"
set +e
timeout "$TIMEOUT" "$QEMU" \
  -accel tcg -cpu max -m 1024 -smp 2 \
  -display none -serial stdio -monitor none -no-reboot -net none \
  -kernel "$KERNEL" -initrd "$INITRD" \
  -append "console=ttyS0 rdinit=/init panic=1 loglevel=4" \
  -drive "file=$TARGET,format=raw,if=virtio" \
  > "$SERIAL" 2>&1
qemu_rc=$?
set -e
log "QEMU exit code: $qemu_rc"
grep "OPBS-SMOKE" "$SERIAL" | tail -n 25 || true

if [ "$qemu_rc" -eq 124 ]; then
  echo "----- serial log (last 120 lines) -----" >&2
  tail -n 120 "$SERIAL" >&2 || true
  fail "QEMU timed out after ${TIMEOUT}s"
fi
if ! grep -q "OPBS-SMOKE-OK" "$SERIAL"; then
  echo "----- serial log (last 120 lines) -----" >&2
  tail -n 120 "$SERIAL" >&2 || true
  fail "guest did not report OPBS-SMOKE-OK"
fi
if grep -q "OPBS-SMOKE-FAIL" "$SERIAL"; then
  fail "guest reported a failure"
fi

# --- 5. Verify the restored target disk on the host --------------------------
node - "$TARGET" "$FIXTURE" <<'NODE'
const fs = require('fs');
const path = require('path');
const [targetPath, fixtureDir] = process.argv.slice(2);
const fixture = JSON.parse(fs.readFileSync(path.join(fixtureDir, 'fixture.json'), 'utf8'));
const expected = fs.readFileSync(path.join(fixtureDir, 'expected.bin'));
const fd = fs.openSync(targetPath, 'r');
const read = (offset, length) => {
  const buf = Buffer.alloc(length);
  fs.readSync(fd, buf, 0, length, offset);
  return buf;
};
try {
  const mbr = read(0, 512);
  if (mbr[510] !== 0x55 || mbr[511] !== 0xaa) {
    throw new Error(`no MBR signature on the restored target (got ${mbr[510].toString(16)} ${mbr[511].toString(16)})`);
  }
  if (mbr.subarray(446, 462).every((b) => b === 0)) {
    throw new Error('MBR has no partition entry');
  }
  const got = read(fixture.partitionOffset, expected.length);
  if (!got.equals(expected)) {
    throw new Error('restored bytes do not match the fixture');
  }
  console.log(
    `[linux-rescue-smoke] verified MBR + ${expected.length} restored bytes at offset ${fixture.partitionOffset}`
  );
} finally {
  fs.closeSync(fd);
}
NODE

log "PASS: QEMU guest restored the synthetic image to /dev/vda through the headless CLI"
