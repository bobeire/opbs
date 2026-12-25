#!/usr/bin/env bash
# Boot the OPBS Rescue ISO under QEMU and test it:
#
#   qemu-iso-smoke.sh <iso>                UEFI (OVMF): staged OPBS-restore.json
#                                          on an attached media disk auto-restores
#                                          to a blank virtio target disk; host
#                                          verifies the MBR + restored bytes.
#   qemu-iso-smoke.sh --secure-boot <iso>  Same restore test under OVMF Secure
#                                          Boot (Microsoft keys enrolled); the
#                                          guest must report secureboot=1.
#   qemu-iso-smoke.sh --bios <iso>         Same restore test booted via legacy
#                                          BIOS (isolinux/SeaBIOS).
#   qemu-iso-smoke.sh --fleet [--secure-boot|--bios] <iso>
#                                          Fleet path: the attached media disk carries
#                                          OPBS-fleet-restore.json (no static config)
#                                          pointing at a fleet server on the host
#                                          (10.0.2.2). The guest must fetch + claim the
#                                          approved assignment, restore the image from
#                                          the media disk to /dev/vda, report completion
#                                          back to the server, power off, and the host
#                                          verifies both the server report and the bytes.
#   qemu-iso-smoke.sh --menu <iso>         Phase 2+3: drive the interactive console
#                                          menu over the serial line (restore
#                                          wizard, check, BitLocker scan, live
#                                          backup, shell, save logs, shut down)
#                                          and verify the image + saved logs.
#   qemu-iso-smoke.sh --arch arm64 <iso>   Boot the arm64 ISO under QEMU
#                                          virt + AAVMF UEFI (no BIOS path).
#                                          Default is amd64; a *-arm64.iso
#                                          filename also selects arm64.
#
# Host requirements (Ubuntu/Debian package names):
#   amd64: qemu-system-x86 ovmf e2fsprogs util-linux python3
#   arm64: qemu-system-arm qemu-efi-aarch64 e2fsprogs util-linux python3
#
# Environment:
#   OPBS_SMOKE_WORK=<dir>     base directory for the scratch dir (default /tmp)
#   OPBS_SMOKE_KEEP=1         keep the scratch dir even on success
#   OPBS_SMOKE_ARCH=amd64|arm64  target architecture (default: from filename)
#   OPBS_OVMF_CODE=<path>     override the x86 OVMF firmware code image
#   OPBS_OVMF_VARS=<path>     override the x86 OVMF variables template
#   OPBS_AAVMF_CODE=<path>    override the arm64 AAVMF firmware code image
#   OPBS_AAVMF_VARS=<path>    override the arm64 AAVMF variables template
#   OPBS_SMOKE_TCG=1          force TCG (software emulation) even if KVM exists
#   OPBS_SMOKE_TIMEOUT=<sec>  QEMU timeout (default 420; 900 for arm64 TCG)
set -euo pipefail

MODE=restore
FIRMWARE_MODE=uefi
SECURE_BOOT=0
ARCH="${OPBS_SMOKE_ARCH:-}"
while [ "$#" -gt 0 ]; do
  case "$1" in
    --menu)
      MODE=menu
      shift
      ;;
    --secure-boot)
      SECURE_BOOT=1
      shift
      ;;
    --fleet)
      MODE=fleet
      shift
      ;;
    --bios)
      FIRMWARE_MODE=bios
      shift
      ;;
    --arch)
      [ "$#" -ge 2 ] || { echo "error: --arch needs amd64 or arm64" >&2; exit 2; }
      ARCH="$2"
      shift 2
      ;;
    --arch=*)
      ARCH="${1#*=}"
      shift
      ;;
    --)
      shift
      break
      ;;
    -*)
      echo "unknown option: $1" >&2
      exit 2
      ;;
    *)
      break
      ;;
  esac
done
if [ "$#" -lt 1 ]; then
  echo "usage: $0 [--menu|--fleet] [--secure-boot] [--bios] [--arch amd64|arm64] <opbs-rescue.iso>" >&2
  exit 2
fi
ISO="$(cd "$(dirname "$1")" && pwd)/$(basename "$1")"
[ -f "$ISO" ] || { echo "error: ISO not found: $1" >&2; exit 1; }
if [ -z "$ARCH" ]; then
  case "$(basename "$ISO")" in
    *-arm64.iso) ARCH=arm64 ;;
    *) ARCH=amd64 ;;
  esac
fi
case "$ARCH" in
  amd64|arm64) ;;
  *) echo "error: unsupported --arch '$ARCH' (expected amd64 or arm64)" >&2; exit 2 ;;
esac
if [ "$SECURE_BOOT" = "1" ] && [ "$FIRMWARE_MODE" != "uefi" ]; then
  echo "error: --secure-boot requires UEFI firmware" >&2
  exit 2
fi
if [ "$FIRMWARE_MODE" = "bios" ] && [ "$ARCH" != "amd64" ]; then
  echo "error: --bios is only supported for amd64 (arm64 uses UEFI only)" >&2
  exit 2
fi
if [ "$MODE" = "menu" ] && [ "$FIRMWARE_MODE" = "bios" ]; then
  echo "error: --menu is only supported with UEFI firmware" >&2
  exit 2
fi
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"

BASE_DIR="${OPBS_SMOKE_WORK:-${TMPDIR:-/tmp}}"
mkdir -p "$BASE_DIR"
WORK="$(mktemp -d "$BASE_DIR/opbs-rescue-iso-smoke-XXXXXX")"
KEEP_WORK="${OPBS_SMOKE_KEEP:-0}"
FLEET_SERVER_PID=""
FLEET_SERVER_URL=""
FLEET_ADMIN_TOKEN="opbs-smoke-admin-token"
FLEET_MACHINE_TOKEN="opbs-smoke-machine-token"
FLEET_MACHINE_ID="opbs-linux-smoke"

cleanup() {
  rc=$?
  trap - EXIT
  if [ -n "$FLEET_SERVER_PID" ]; then
    kill "$FLEET_SERVER_PID" 2>/dev/null || true
    # Give the server a moment to release server.lock and write its snapshot.
    for _ in $(seq 1 30); do
      kill -0 "$FLEET_SERVER_PID" 2>/dev/null || break
      sleep 0.1
    done
    kill -9 "$FLEET_SERVER_PID" 2>/dev/null || true
    wait "$FLEET_SERVER_PID" 2>/dev/null || true
  fi
  if [ "$KEEP_WORK" = "1" ] || [ "$rc" -ne 0 ]; then
    echo "[linux-rescue-iso-smoke] scratch dir kept at $WORK" >&2
  else
    rm -rf "$WORK"
  fi
  exit "$rc"
}
trap cleanup EXIT

log() { echo "[linux-rescue-iso-smoke] $*"; }
fail() { echo "[linux-rescue-iso-smoke] FAIL: $*" >&2; exit 1; }

# --- 1. Fixture media disk + blank target disk ------------------------------
STAGING="$WORK/staging"
FIXTURE="$WORK/fixture"
if ! node "$SCRIPT_DIR/make-test-image.js" "$FIXTURE" "OPBS-Images/image.opbs" > "$WORK/fixture.log" 2>&1; then
  cat "$WORK/fixture.log" >&2 || true
  fail "synthetic fixture generation failed"
fi
mkdir -p "$STAGING/OPBS-Images"
cp "$FIXTURE/image.opbs" "$STAGING/OPBS-Images/image.opbs"
if [ "$MODE" = "restore" ]; then
  cp "$FIXTURE/restore.json" "$STAGING/OPBS-restore.json"
elif [ "$MODE" = "fleet" ]; then
  # Fleet path: no static OPBS-restore.json. The media disk carries only the
  # fleet settings + token, and the fleet server (host loopback via QEMU's
  # 10.0.2.2 gateway) holds the explicitly approved, machine-scoped assignment.
  command -v node >/dev/null 2>&1 || fail "node not found (needed for fleet server/CLI)"
  [ -f "$REPO_ROOT/bin/opbs" ] || fail "missing $REPO_ROOT/bin/opbs"
  FLEET_DATA="$WORK/fleet-data"
  FLEET_SERVER_LOG="$WORK/fleet-server.log"
  FLEET_PORT=""
  log "starting host fleet server for the restore assignment smoke test"
  node "$REPO_ROOT/bin/opbs" fleet serve --host 0.0.0.0 --port 0 --data "$FLEET_DATA" \
    --token "$FLEET_MACHINE_TOKEN" --admin-token "$FLEET_ADMIN_TOKEN" > "$FLEET_SERVER_LOG" 2>&1 &
  FLEET_SERVER_PID=$!
  for _ in $(seq 1 150); do
    if ! kill -0 "$FLEET_SERVER_PID" 2>/dev/null; then
      cat "$FLEET_SERVER_LOG" >&2 || true
      fail "fleet server exited before it started listening"
    fi
    FLEET_PORT="$(sed -n 's|.*fleet server listening on http://[^:]*:\([0-9][0-9]*\).*|\1|p' "$FLEET_SERVER_LOG" | head -n 1)"
    [ -n "$FLEET_PORT" ] && break
    sleep 0.1
  done
  [ -n "$FLEET_PORT" ] || {
    cat "$FLEET_SERVER_LOG" >&2 || true
    fail "fleet server did not report a listening port"
  }
  FLEET_SERVER_URL="http://127.0.0.1:$FLEET_PORT"
  log "fleet server on $FLEET_SERVER_URL (machine $FLEET_MACHINE_ID)"
  # The guest mounts the staging ext4 disk as /dev/vdb at /run/opbs-media/vdb,
  # so the assignment's image path is the mounted-media path.
  FLEET_GUEST_IMAGE="/run/opbs-media/vdb/OPBS-Images/image.opbs"
  if ! node "$REPO_ROOT/bin/opbs" fleet restore assign "$FLEET_MACHINE_ID" \
    --server "$FLEET_SERVER_URL" --admin-token "$FLEET_ADMIN_TOKEN" \
    --image "$FLEET_GUEST_IMAGE" --disk 0 --partitions 2 \
    --table-scheme mbr --no-verify --expires-hours 24 --approve > "$WORK/fleet-assign.log" 2>&1; then
    cat "$WORK/fleet-assign.log" >&2 || true
    fail "could not create the fleet restore assignment"
  fi
  printf '{\n  "server": "http://10.0.2.2:%s",\n  "tokenFile": "OPBS-fleet-token.txt",\n  "machineId": "%s"\n}\n' \
    "$FLEET_PORT" "$FLEET_MACHINE_ID" > "$STAGING/OPBS-fleet-restore.json"
  printf '%s\n' "$FLEET_MACHINE_TOKEN" > "$STAGING/OPBS-fleet-token.txt"
else
  # Menu test: a writable ext4 media disk with the fixture image but no staged
  # config, so the ISO opens the interactive menu; the wizard finds the image
  # on the mounted media and "Save logs" has somewhere to write.
  echo "OPBS Rescue menu smoke-test media (no staged restore config)" > "$STAGING/README.txt"
fi

command -v mkfs.ext4 >/dev/null 2>&1 || fail "mkfs.ext4 not found (install e2fsprogs)"
STAGE_DISK="$WORK/staging.img"
truncate -s 33554432 "$STAGE_DISK"
mkfs.ext4 -q -F -L OPBSMEDIA -d "$STAGING" "$STAGE_DISK"

TARGET="$WORK/target.img"
truncate -s 134217728 "$TARGET"

# Menu test also backs up a small partitioned source disk (/dev/vdd) to a
# writable ext4 backup disk (/dev/vdc, label OPBSBACKUP).
BACKUP_DISK=""
BACKUP_SOURCE=""
if [ "$MODE" = "menu" ]; then
  command -v sfdisk >/dev/null 2>&1 || fail "sfdisk not found (install util-linux)"
  BACKUP_DISK="$WORK/backup-disk.img"
  truncate -s 100663296 "$BACKUP_DISK"
  mkfs.ext4 -q -F -L OPBSBACKUP "$BACKUP_DISK"
  BACKUP_SOURCE="$WORK/backup-source.img"
  truncate -s 83886080 "$BACKUP_SOURCE"
  printf 'label: dos\nstart=2048, size=131072, type=83\n' | sfdisk -q "$BACKUP_SOURCE" >/dev/null
  printf 'OPBS-RESCUE-BACKUP-SOURCE-MARKER' | dd of="$BACKUP_SOURCE" bs=1 seek=1048576 conv=notrunc status=none
fi

# --- 2. Firmware + QEMU ------------------------------------------------------
if [ "$ARCH" = "arm64" ]; then
  QEMU="${OPBS_SMOKE_QEMU:-qemu-system-aarch64}"
  QEMU_HINT="qemu-system-arm qemu-efi-aarch64"
else
  QEMU="${OPBS_SMOKE_QEMU:-qemu-system-x86_64}"
  QEMU_HINT="qemu-system-x86 ovmf"
fi
command -v "$QEMU" >/dev/null 2>&1 || fail "$QEMU not found (install $QEMU_HINT)"
ACCEL=(-accel tcg -cpu max)
ACCEL_NAME=tcg
if [ "${OPBS_SMOKE_TCG:-0}" != "1" ] && [ -e /dev/kvm ] && [ -w /dev/kvm ]; then
  # Probe KVM with a frozen, device-less VM: timeout exit 124 means it started.
  probe_rc=0
  if [ "$ARCH" = "arm64" ]; then
    timeout 5 "$QEMU" -accel kvm -cpu host -machine virt -m 64 -display none \
      -monitor none -nodefaults -S >/dev/null 2>&1 || probe_rc=$?
  else
    timeout 5 "$QEMU" -accel kvm -cpu host -machine pc -m 64 -display none \
      -monitor none -nodefaults -S >/dev/null 2>&1 || probe_rc=$?
  fi
  if [ "$probe_rc" -eq 124 ]; then
    ACCEL=(-enable-kvm -cpu host)
    ACCEL_NAME=kvm
  else
    log "KVM probe failed (exit $probe_rc); falling back to TCG"
  fi
fi

if [ "$ARCH" = "arm64" ]; then
  # arm64 has no legacy BIOS: always UEFI, via AAVMF firmware + pflash vars.
  AAVMF_CODE="${OPBS_AAVMF_CODE:-}"
  AAVMF_VARS="${OPBS_AAVMF_VARS:-}"
  if [ "$SECURE_BOOT" = "1" ]; then
    if [ -z "$AAVMF_CODE" ]; then
      for c in \
        /usr/share/AAVMF/AAVMF_CODE.ms.fd \
        /usr/share/AAVMF/AAVMF_CODE.secboot.fd \
        /usr/share/AAVMF/AAVMF_CODE_4M.ms.fd; do
        if [ -f "$c" ]; then
          AAVMF_CODE="$c"
          break
        fi
      done
    fi
    if [ -z "$AAVMF_VARS" ]; then
      for v in \
        /usr/share/AAVMF/AAVMF_VARS.ms.fd \
        /usr/share/AAVMF/AAVMF_VARS.secboot.fd \
        /usr/share/AAVMF/AAVMF_VARS_4M.ms.fd; do
        if [ -f "$v" ]; then
          AAVMF_VARS="$v"
          break
        fi
      done
    fi
  else
    if [ -z "$AAVMF_CODE" ]; then
      for c in \
        /usr/share/AAVMF/AAVMF_CODE.fd \
        /usr/share/AAVMF/AAVMF_CODE_4M.fd \
        /usr/share/AAVMF/AAVMF_CODE.4m.fd; do
        if [ -f "$c" ]; then
          AAVMF_CODE="$c"
          break
        fi
      done
    fi
    if [ -z "$AAVMF_VARS" ] && [ -n "$AAVMF_CODE" ]; then
      AAVMF_VARS="${AAVMF_CODE/CODE/VARS}"
      if [ ! -f "$AAVMF_VARS" ]; then
        AAVMF_VARS="$(ls "$(dirname "$AAVMF_CODE")"/AAVMF_VARS*.fd 2>/dev/null | head -1 || true)"
      fi
    fi
  fi
  if [ "$SECURE_BOOT" = "1" ]; then
    [ -n "$AAVMF_CODE" ] || fail "AAVMF Secure Boot firmware not found (install qemu-efi-aarch64)"
    [ -n "$AAVMF_VARS" ] && [ -f "$AAVMF_VARS" ] || fail "AAVMF MS-key vars template not found (install qemu-efi-aarch64)"
    log "firmware: $AAVMF_CODE + $AAVMF_VARS (Secure Boot, Microsoft keys, arm64)"
  else
    [ -n "$AAVMF_CODE" ] || fail "AAVMF firmware not found (install qemu-efi-aarch64)"
    [ -n "$AAVMF_VARS" ] && [ -f "$AAVMF_VARS" ] || fail "AAVMF vars template not found next to $AAVMF_CODE"
  fi
  cp "$AAVMF_VARS" "$WORK/AAVMF_VARS.fd"
  MACHINE_ARGS=(-machine virt)
  PFLASH_ARGS=(
    -drive "if=pflash,format=raw,unit=0,readonly=on,file=$AAVMF_CODE"
    -drive "if=pflash,format=raw,unit=1,file=$WORK/AAVMF_VARS.fd"
  )
  BOOT_DESC="UEFI/AAVMF (arm64)"
  if [ "$SECURE_BOOT" = "1" ]; then
    BOOT_DESC="UEFI Secure Boot/AAVMF (arm64)"
  fi
elif [ "$FIRMWARE_MODE" = "uefi" ]; then
  OVMF_CODE="${OPBS_OVMF_CODE:-}"
  OVMF_VARS="${OPBS_OVMF_VARS:-}"
  if [ "$SECURE_BOOT" = "1" ]; then
    if [ -z "$OVMF_CODE" ]; then
      # Documented Ubuntu Core pair: secure-boot code + Microsoft-key vars.
      for c in /usr/share/OVMF/OVMF_CODE_4M.secboot.fd /usr/share/OVMF/OVMF_CODE_4M.ms.fd; do
        if [ -f "$c" ]; then
          OVMF_CODE="$c"
          break
        fi
      done
    fi
    if [ -z "$OVMF_VARS" ]; then
      for v in /usr/share/OVMF/OVMF_VARS_4M.ms.fd "${OVMF_CODE/CODE/VARS}"; do
        if [ -n "$v" ] && [ -f "$v" ]; then
          OVMF_VARS="$v"
          break
        fi
      done
    fi
  else
    if [ -z "$OVMF_CODE" ]; then
      for c in \
        /usr/share/OVMF/OVMF_CODE_4M.fd \
        /usr/share/OVMF/OVMF_CODE.fd \
        /usr/share/ovmf/OVMF_CODE.fd \
        /usr/share/edk2/ovmf/OVMF_CODE.fd \
        /usr/share/edk2/x64/OVMF_CODE.fd; do
        if [ -f "$c" ]; then
          OVMF_CODE="$c"
          break
        fi
      done
    fi
    if [ -z "$OVMF_VARS" ]; then
      OVMF_VARS="${OVMF_CODE/CODE/VARS}"
      if [ ! -f "$OVMF_VARS" ]; then
        OVMF_VARS="$(ls "$(dirname "$OVMF_CODE")"/OVMF_VARS*.fd 2>/dev/null | head -1 || true)"
      fi
    fi
  fi
  if [ "$SECURE_BOOT" = "1" ]; then
    [ -n "$OVMF_CODE" ] || fail "OVMF Secure Boot firmware not found (install ovmf)"
    [ -n "$OVMF_VARS" ] && [ -f "$OVMF_VARS" ] || fail "OVMF MS-key vars template not found (install ovmf)"
    log "firmware: $OVMF_CODE + $OVMF_VARS (Secure Boot, Microsoft keys)"
  else
    [ -n "$OVMF_CODE" ] || fail "OVMF firmware not found (install ovmf)"
    [ -n "$OVMF_VARS" ] && [ -f "$OVMF_VARS" ] || fail "OVMF vars template not found next to $OVMF_CODE"
  fi
  cp "$OVMF_VARS" "$WORK/OVMF_VARS.fd"
  # The secure-boot OVMF code + MS-key vars pair enforces Secure Boot without
  # SMM; skipping SMM avoids occasional QEMU segfaults seen on nested-virt CI
  # runners, and disable_s3 is the pairing's documented q35 workaround.
  MACHINE_ARGS=(-machine q35)
  if [ "$SECURE_BOOT" = "1" ]; then
    MACHINE_ARGS=(-machine q35 -global ICH9-LPC.disable_s3=1)
  fi
  PFLASH_ARGS=(
    -drive "if=pflash,format=raw,readonly=on,file=$OVMF_CODE"
    -drive "if=pflash,format=raw,file=$WORK/OVMF_VARS.fd"
  )
  BOOT_DESC="UEFI/OVMF"
  if [ "$SECURE_BOOT" = "1" ]; then
    BOOT_DESC="UEFI Secure Boot/OVMF"
  fi
else
  MACHINE_ARGS=(-machine pc)
  PFLASH_ARGS=()
  BOOT_DESC="BIOS"
fi

SERIAL="$WORK/serial.log"
if [ -n "${OPBS_SMOKE_TIMEOUT:-}" ]; then
  TIMEOUT="$OPBS_SMOKE_TIMEOUT"
elif [ "$ARCH" = "arm64" ]; then
  TIMEOUT=900
else
  TIMEOUT=420
fi
: > "$SERIAL"

# Fleet mode needs a NIC + user-mode networking (guest 10.0.2.15, host at
# 10.0.2.2) so the rescue CLI can reach the host fleet server. Static/menu
# smokes stay NIC-less.
NET_ARGS=(-net none)
if [ "$MODE" = "fleet" ]; then
  NET_ARGS=(-netdev user,id=opbsnet -device virtio-net-pci,netdev=opbsnet)
fi

if [ "$ARCH" = "arm64" ]; then
  # arm64 virt has no IDE controller: attach the ISO as a virtio-scsi CD-ROM
  # and boot from it. The remaining virtio-blk disks keep vda/vdb/... names.
  QEMU_ARGS=(
    "${MACHINE_ARGS[@]}" -m 2048 -smp 2 "${ACCEL[@]}"
    -display none -serial stdio -monitor none -no-reboot "${NET_ARGS[@]}"
    "${PFLASH_ARGS[@]}"
    -device virtio-scsi-pci
    -drive "if=none,id=cd0,file=$ISO,format=raw,media=cdrom,readonly=on"
    -device "scsi-cd,drive=cd0,bootindex=0"
    -drive "file=$TARGET,format=raw,if=virtio"
    -drive "file=$STAGE_DISK,format=raw,if=virtio"
  )
else
  QEMU_ARGS=(
    "${MACHINE_ARGS[@]}" -boot order=d -m 2048 -smp 2 "${ACCEL[@]}"
    -display none -serial stdio -monitor none -no-reboot "${NET_ARGS[@]}"
    "${PFLASH_ARGS[@]}"
    -cdrom "$ISO"
    -drive "file=$TARGET,format=raw,if=virtio"
    -drive "file=$STAGE_DISK,format=raw,if=virtio"
  )
fi
if [ -n "$BACKUP_DISK" ]; then
  QEMU_ARGS+=(
    -drive "file=$BACKUP_DISK,format=raw,if=virtio"
    -drive "file=$BACKUP_SOURCE,format=raw,if=virtio"
  )
fi

if [ "$MODE" = "menu" ]; then
  command -v python3 >/dev/null 2>&1 || fail "python3 not found (needed for the menu driver)"
  log "booting ISO for interactive menu test (${BOOT_DESC}, ${ACCEL_NAME}) - timeout ${TIMEOUT}s"
  if ! python3 "$SCRIPT_DIR/qemu-menu-driver.py" "$SERIAL" "$TIMEOUT" "$QEMU" "${QEMU_ARGS[@]}"; then
    echo "----- serial log (last 160 lines) -----" >&2
    tail -n 160 "$SERIAL" >&2 || true
    fail "interactive menu smoke test failed"
  fi
  grep -a "OPBS-RESCUE" "$SERIAL" | tail -n 25 || true
  command -v debugfs >/dev/null 2>&1 || fail "debugfs not found (install e2fsprogs)"
  # debugfs `ls -p` lines are /inode/mode/uid/gid/name/size/ (directories end
  # with an empty size field). Strip the optional leading slash, then the
  # fifth field is the name.
  LS_OUT="$(debugfs -R "ls -p /OPBS-logs" "$STAGE_DISK" 2>/dev/null || true)"
  LOGDIR="$(printf '%s\n' "$LS_OUT" | awk '{ line = $0; sub(/^\//, "", line); n = split(line, f, "/"); if (n >= 5 && f[5] != "." && f[5] != ".." && f[5] != "") { print f[5]; exit } }')"
  if [ -z "$LOGDIR" ]; then
    echo "debugfs ls -p /OPBS-logs:" >&2
    printf '%s\n' "$LS_OUT" >&2
    fail "OPBS-logs directory not present on the media disk after Save logs"
  fi
  SAVED_LOG="$WORK/saved-rescue.log"
  debugfs -R "cat /OPBS-logs/$LOGDIR/rescue.log" "$STAGE_DISK" > "$SAVED_LOG" 2> "$WORK/debugfs-cat.err" || true
  if ! grep -aq "OPBS-RESCUE: starting" "$SAVED_LOG"; then
    echo "debugfs ls -p /OPBS-logs:" >&2
    printf '%s\n' "$LS_OUT" >&2
    echo "debugfs cat stderr:" >&2
    cat "$WORK/debugfs-cat.err" >&2 || true
    fail "saved rescue.log missing or empty on the media disk"
  fi
  log "verifying wizard-restored target: $(node "$SCRIPT_DIR/verify-target.js" "$TARGET" "$FIXTURE")"
  # The backup step wrote a live crash-consistent .opbs image to /dev/vdc.
  # Dump it out of the ext4 backup disk with debugfs and verify it on the host.
  IMG_NAME="$(debugfs -R "ls -p /" "$BACKUP_DISK" 2>/dev/null | awk '
    { line = $0; sub(/^\//, "", line); n = split(line, f, "/");
      if (n >= 5 && f[5] ~ /\.opbs$/) { print f[5]; exit } }')"
  if [ -z "$IMG_NAME" ]; then
    echo "debugfs ls -p / on backup disk:" >&2
    debugfs -R "ls -p /" "$BACKUP_DISK" 2>&1 >&2 || true
    fail "no .opbs image found on the backup disk after the rescue backup"
  fi
  BACKED_IMAGE="$WORK/backed-up.opbs"
  debugfs -R "dump /$IMG_NAME $BACKED_IMAGE" "$BACKUP_DISK" >/dev/null 2>"$WORK/debugfs-dump.err" || true
  if [ ! -s "$BACKED_IMAGE" ]; then
    cat "$WORK/debugfs-dump.err" >&2 || true
    fail "could not dump $IMG_NAME from the backup disk"
  fi
  REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
  node -e '
    const m = require(process.argv[1]);
    const p = process.argv[2];
    const info = m.readImageInfo(p);
    if ((info.header.flags & m.FLAG_INCONSISTENT_CAPTURE) === 0) {
      console.error("backup image is missing the inconsistent-capture flag");
      process.exit(1);
    }
    m.verifyImage(p).then((r) => {
      if (!r.ok) { console.error(r.error || "verify failed"); process.exit(1); }
      console.log(`verified blocks=${r.blocksVerified} inconsistent-flag=yes`);
    }).catch((e) => { console.error(e); process.exit(1); });
  ' "$REPO_ROOT/dist/imaging/image-format.js" "$BACKED_IMAGE" > "$WORK/backup-verify.log" 2>&1 ||
    { cat "$WORK/backup-verify.log" >&2 || true; fail "rescue backup image failed host verification"; }
  log "backup image verified: $(cat "$WORK/backup-verify.log")"
  log "PASS: interactive rescue menu (wizard restore, check, backup, shell, save logs, shut down) works on the serial console; logs saved at /OPBS-logs/$LOGDIR; backup $IMG_NAME verified"
  exit 0
fi

log "booting ISO (${BOOT_DESC}, ${ACCEL_NAME}) - timeout ${TIMEOUT}s"
"$QEMU" "${QEMU_ARGS[@]}" > "$SERIAL" 2>&1 &
qemu_pid=$!

outcome=""
deadline=$((SECONDS + TIMEOUT))
while [ "$SECONDS" -lt "$deadline" ]; do
  if grep -aq "OPBS-RESCUE-OK" "$SERIAL" 2>/dev/null; then
    outcome=ok
    break
  fi
  if grep -aq "OPBS-RESCUE-FAIL" "$SERIAL" 2>/dev/null; then
    outcome=fail
    break
  fi
  if ! kill -0 "$qemu_pid" 2>/dev/null; then
    outcome=exited
    break
  fi
  sleep 2
done

if [ "$outcome" = "ok" ]; then
  # The rescue service powers off after a successful restore; give QEMU time
  # to exit cleanly (flushes the target disk).
  for _ in $(seq 1 30); do
    kill -0 "$qemu_pid" 2>/dev/null || break
    sleep 1
  done
fi
if kill -0 "$qemu_pid" 2>/dev/null; then
  kill "$qemu_pid" 2>/dev/null || true
fi
qemu_rc=0
wait "$qemu_pid" 2>/dev/null || qemu_rc=$?
log "QEMU exit code: $qemu_rc (outcome: ${outcome:-timeout})"
grep -a "OPBS-RESCUE" "$SERIAL" | tail -n 30 || true

if [ "$outcome" != "ok" ]; then
  echo "----- serial log (last 160 lines) -----" >&2
  tail -n 160 "$SERIAL" >&2 || true
  case "$outcome" in
    fail) fail "guest reported OPBS-RESCUE-FAIL" ;;
    timeout|"") fail "QEMU boot/restore timed out after ${TIMEOUT}s" ;;
    *) fail "QEMU exited before reporting OPBS-RESCUE-OK" ;;
  esac
fi

if [ "$FIRMWARE_MODE" = "bios" ]; then
  if ! grep -aq "OPBS-RESCUE: firmware=bios" "$SERIAL"; then
    fail "ISO did not boot via BIOS (no firmware=bios marker in the serial log)"
  fi
  BOOT_PROOF="BIOS"
else
  if ! grep -aq "OPBS-RESCUE: firmware=efi" "$SERIAL"; then
    fail "ISO did not boot via UEFI (no firmware=efi marker in the serial log)"
  fi
  if [ "$SECURE_BOOT" = "1" ]; then
    if ! grep -aq "OPBS-RESCUE: secureboot=1" "$SERIAL"; then
      echo "----- serial log (last 160 lines) -----" >&2
      tail -n 160 "$SERIAL" >&2 || true
      fail "guest did not report secureboot=1 under UEFI Secure Boot"
    fi
    BOOT_PROOF="UEFI Secure Boot (secureboot=1)"
  else
    BOOT_PROOF="UEFI"
  fi
fi

# --- 3. Verify the fleet server report (fleet mode) --------------------------
if [ "$MODE" = "fleet" ]; then
  grep -aq "OPBS-RESCUE: found fleet restore settings" "$SERIAL" ||
    fail "guest did not take the fleet restore branch (serial log has no fleet settings marker)"
  grep -aq "Restore assignment .* reported completed" "$SERIAL" ||
    fail "guest serial log has no 'reported completed' line for the fleet assignment"
  if ! node "$REPO_ROOT/bin/opbs" fleet restore list --server "$FLEET_SERVER_URL" \
    --admin-token "$FLEET_ADMIN_TOKEN" --json > "$WORK/fleet-list.json"; then
    cat "$FLEET_SERVER_LOG" >&2 || true
    fail "could not list fleet restore assignments after the guest run"
  fi
  EXPECTED_BYTES="$(node -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).bytes)' "$FIXTURE/fixture.json")"
  node -e '
    const fs = require("fs");
    const list = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
    const expectedBytes = Number(process.argv[2]);
    const a = list.assignments && list.assignments[0];
    if (!a) { console.error("no restore assignment on the server"); process.exit(1); }
    if (a.machineId !== "opbs-linux-smoke") { console.error("machineId=" + a.machineId); process.exit(1); }
    if (a.status !== "completed") { console.error("status=" + a.status + " result=" + JSON.stringify(a.result)); process.exit(1); }
    if (a.claimCount !== 1) { console.error("claimCount=" + a.claimCount); process.exit(1); }
    if (!a.result || a.result.ok !== true || a.result.bytesWritten !== expectedBytes) {
      console.error("unexpected restore result: " + JSON.stringify(a.result)); process.exit(1);
    }
    if (a.result.targetsRestored !== 1) { console.error("targetsRestored=" + a.result.targetsRestored); process.exit(1); }
    console.log("assignment " + a.id + " completed: claimed once, " + a.result.bytesWritten + " bytes, " + a.result.targetsRestored + " target(s)");
  ' "$WORK/fleet-list.json" "$EXPECTED_BYTES" || {
    cat "$FLEET_SERVER_LOG" >&2 || true
    fail "fleet restore assignment report verification failed"
  }
  if ! grep -aq "restore assignment claimed:" "$FLEET_SERVER_LOG" ||
    ! grep -aq "restore assignment completed:" "$FLEET_SERVER_LOG"; then
    cat "$FLEET_SERVER_LOG" >&2 || true
    fail "fleet server log is missing the claim/completed records"
  fi
  log "fleet restore assignment verified on the host server"
fi

# --- 4. Verify the restored target disk on the host --------------------------
log "$BOOT_PROOF boot confirmed; verifying target"
log "verifying target: $(node "$SCRIPT_DIR/verify-target.js" "$TARGET" "$FIXTURE")"
if [ "$MODE" = "fleet" ]; then
  log "PASS: $BOOT_PROOF-booted OPBS Rescue ISO claimed + completed a fleet restore assignment and restored the assigned image from the media disk to /dev/vda"
else
  log "PASS: $BOOT_PROOF-booted OPBS Rescue ISO restored the staged image to /dev/vda"
fi
