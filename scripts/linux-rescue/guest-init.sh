#!/bin/busybox sh
# PID 1 inside the QEMU guest for the Linux rescue payload proof
# (scripts/linux-rescue/qemu-smoke.sh). Runs the headless OPBS CLI restore
# against a blank virtio disk and reports the outcome on the serial console.

mount -t proc proc /proc
mount -t sysfs sysfs /sys
mount -t devtmpfs devtmpfs /dev 2>/dev/null || true
mkdir -p /dev/pts /tmp /root /run
mount -t devpts devpts /dev/pts 2>/dev/null || true

export HOME=/root
export PATH=/usr/bin:/payload/bin:/bin:/sbin
export OPENSSL_CONF=/dev/null
export TERM=dumb
export LC_ALL=C
# No ld.so.cache in the initramfs: point the loader at the copied dirs.
if [ -f /etc/ld.so.dirs ]; then
  LD_LIBRARY_PATH="$(cat /etc/ld.so.dirs)"
  export LD_LIBRARY_PATH
fi

echo "OPBS-SMOKE: guest booted"
echo "OPBS-SMOKE: loading virtio modules"
if [ -f /modules.order ]; then
  while read -r mod; do
    [ -n "$mod" ] || continue
    insmod "/modules/$mod" 2>/dev/null || echo "OPBS-SMOKE: insmod $mod failed"
  done < /modules.order
fi

i=0
while [ ! -b /dev/vda ] && [ "$i" -lt 30 ]; do
  sleep 1
  i=$((i + 1))
done
if [ ! -b /dev/vda ]; then
  echo "OPBS-SMOKE-FAIL: /dev/vda did not appear"
  poweroff -f 2>/dev/null || true
  reboot -f 2>/dev/null || true
  while true; do sleep 60; done
fi
echo "OPBS-SMOKE: /dev/vda ready"

echo "OPBS-SMOKE: lsblk"
lsblk -J -p -o NAME,TYPE,SIZE,MODEL,SERIAL,MOUNTPOINT,FSTYPE,LABEL,START || true

echo "OPBS-SMOKE: opbs disks"
/payload/node /payload/bin/opbs disks || true

echo "OPBS-SMOKE: restore"
/payload/node /payload/bin/opbs restore /restore/restore.json --elevated
rc=$?
if [ "$rc" -eq 0 ]; then
  echo "OPBS-SMOKE-OK"
else
  echo "OPBS-SMOKE-FAIL: restore exited $rc"
fi

sync
poweroff -f 2>/dev/null || true
reboot -f 2>/dev/null || true
while true; do sleep 60; done
