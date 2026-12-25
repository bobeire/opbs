#!/usr/bin/env python3
"""Drive the OPBS Rescue console menu over a QEMU serial stdio pipe.

Usage: qemu-menu-driver.py <serial-log> <timeout-seconds> <qemu-cmd> [args...]

Spawns QEMU with stdin/stdout pipes, logs the guest serial stream to
<serial-log>, walks the rescue menu (restore wizard, read-only check,
BitLocker scan, live backup, interactive shell, save logs, shut down) by
waiting for known prompts and typing answers, and exits 0 only if every marker
appeared and QEMU powered off cleanly.
"""

import os
import re
import select
import subprocess
import sys
import time


def main() -> int:
    if len(sys.argv) < 4:
        print('usage: qemu-menu-driver.py <serial-log> <timeout-seconds> <qemu-cmd> [args...]', file=sys.stderr)
        return 2
    serial_path = sys.argv[1]
    timeout_s = float(sys.argv[2])
    args = sys.argv[3:]

    proc = subprocess.Popen(args, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    buf = bytearray()
    pos = 0
    log = open(serial_path, 'wb')

    def pump(wait: float) -> bool:
        r, _, _ = select.select([proc.stdout], [], [], wait)
        if not r:
            return False
        chunk = os.read(proc.stdout.fileno(), 65536)
        if not chunk:
            return False
        buf.extend(chunk)
        log.write(chunk)
        log.flush()
        return True

    def wait_for(needle: bytes, timeout: float) -> bool:
        nonlocal pos
        deadline = time.time() + timeout
        while True:
            idx = buf.find(needle, pos)
            if idx != -1:
                pos = idx + len(needle)
                return True
            if time.time() >= deadline:
                return False
            if not pump(0.2) and proc.poll() is not None:
                # Drain whatever is left after exit.
                while pump(0.05):
                    pass
                return buf.find(needle, pos) != -1

    def send(data: bytes) -> None:
        proc.stdin.write(data)
        proc.stdin.flush()

    def expect(needle: bytes, timeout: float, what: str) -> None:
        if not wait_for(needle, timeout):
            raise AssertionError(f'{what}: timed out waiting for {needle!r}')

    failures: list[str] = []
    rc = 1
    try:
        expect(b'Choice > ', timeout_s, 'rescue menu')
        for marker in (
            b'OPBS Rescue (Linux)',
            b'firmware=efi',
            b'[1] Restore from a backup image',
            b'[2] Run a staged restore',
            b'[4] Unlock a BitLocker volume',
            b'[5] Back up this machine',
            b'[6] Command prompt',
            b'[7] Save logs to a drive',
            b'[9] Shut down',
        ):
            if marker not in buf:
                failures.append(f'menu header/menu missing {marker!r}')

        # 1: guided restore wizard restores the fixture image from the media
        # disk (/dev/vdb) onto the blank target disk (disk 0 = /dev/vda).
        send(b'1\n')
        expect(b'Image > ', 120, 'wizard image prompt')
        send(b'1\n')
        expect(b'Disk > ', 120, 'wizard disk prompt')
        send(b'0\n')
        expect(b'Mode > ', 60, 'wizard mode prompt')
        send(b'w\n')
        expect(b'Verify the image before writing?', 60, 'wizard verify-before prompt')
        send(b'n\n')
        expect(b'Clear free space after restore?', 60, 'wizard clear-free prompt')
        send(b'n\n')
        expect(b'Verify the restore after writing?', 60, 'wizard verify-after prompt')
        send(b'n\n')
        expect(b'Confirm > ', 60, 'wizard confirm prompt')
        send(b'RESTORE\n')
        expect(b'Restore OK', 180, 'wizard restore result')
        expect(b'Press Enter to return to the menu', 60, 'wizard return pause')
        send(b'\n')
        expect(b'Choice > ', 60, 'menu after wizard')

        # 3: read-only machine check, then back to the menu.
        send(b'3\n')
        expect(b'Press Enter to return to the menu', 60, 'machine check')
        if b'machine check (read-only)' not in buf:
            failures.append('machine check output missing')
        send(b'\n')
        expect(b'Choice > ', 60, 'menu after machine check')

        # 4: BitLocker unlock entry with no BitLocker volumes attached.
        send(b'4\n')
        expect(b'no BitLocker-protected volumes found', 60, 'bitlocker scan')
        expect(b'Press Enter to return to the menu', 60, 'bitlocker pause')
        send(b'\n')
        expect(b'Choice > ', 60, 'menu after bitlocker')

        # 5: back up the partitioned source disk (/dev/vdd, 80 MB) to the
        # OPBSBACKUP filesystem (/dev/vdc, 96 MB); the rescue script mounts it
        # read-write, runs the Linux backup wizard, then restores the mount.
        backup_start = len(buf)
        send(b'5\n')
        expect(b'Backup drive number (or Enter to go back) > ', 60, 'backup destination prompt')
        dest_match = re.search(rb'\[(\d+)\][^\r\n]*OPBSBACKUP', bytes(buf[backup_start:]))
        if not dest_match:
            failures.append('backup drive list did not offer OPBSBACKUP')
            raise AssertionError('backup destination selection')
        send(dest_match.group(1) + b'\n')
        expect(b'Source disk > ', 180, 'backup source disk prompt')
        src_tail = bytes(buf[backup_start:])
        src_match = re.search(rb'^\s*(\d+)\)\s+80\.0 MB\b', src_tail, re.M)
        if not src_match:
            src_match = re.search(rb'^\s*(\d+)\)[^\r\n]*\/dev\/vdd\b', src_tail, re.M)
        if not src_match:
            failures.append('backup source disk 80.0 MB / /dev/vdd not offered')
            raise AssertionError('backup source selection')
        send(src_match.group(1) + b'\n')
        expect(b'Mode > ', 60, 'backup mode prompt')
        send(b'\n')
        expect(b'Compression level', 60, 'backup compression prompt')
        send(b'\n')
        expect(b'Verify the image after writing?', 60, 'backup verify prompt')
        send(b'n\n')
        expect(b'Back up only used blocks', 60, 'backup used blocks prompt')
        send(b'n\n')
        expect(b'Confirm > ', 60, 'backup confirm prompt')
        send(b'BACKUP\n')
        expect(b'Backup complete', 240, 'backup result')
        expect(b'Press Enter to return to the menu', 60, 'backup return pause')
        send(b'\n')
        expect(b'Choice > ', 60, 'menu after backup')

        # 6: interactive shell; prove it ran a command and returns on exit.
        send(b'6\n')
        expect(b'Type  exit  to return to the OPBS Rescue menu.', 60, 'shell prompt')
        send(b"printf 'OPBS-%s-OK\\n' SHELL-INTERACTIVE\n")
        expect(b'OPBS-SHELL-INTERACTIVE-OK', 60, 'shell command output')
        send(b'exit\n')
        expect(b'Choice > ', 60, 'menu after shell')

        # 7: copy logs to the attached ext4 media disk (/dev/vdb), then back.
        send(b'7\n')
        expect(b'logs copied to', 60, 'save logs')
        expect(b'Press Enter to return to the menu', 60, 'save logs pause')
        send(b'\n')
        expect(b'Choice > ', 60, 'menu after save logs')

        # 9: shut down (with the confirmation prompt).
        send(b'9\n')
        expect(b'Shut down? [y/N]', 30, 'shutdown confirmation')
        send(b'y\n')
        expect(b'OPBS-RESCUE: shutting down', 30, 'shutdown message')

        deadline = time.time() + 60
        while proc.poll() is None and time.time() < deadline:
            pump(0.2)
        if proc.poll() is None:
            failures.append('QEMU did not exit after shutdown')
            proc.kill()
        else:
            while pump(0.05):
                pass
            if proc.returncode != 0:
                failures.append(f'QEMU exit code {proc.returncode}')
            elif not failures:
                rc = 0
    except AssertionError as exc:
        failures.append(str(exc))
    except BrokenPipeError as exc:
        failures.append(f'QEMU serial pipe closed: {exc}')
    finally:
        if proc.poll() is None:
            proc.kill()
        try:
            proc.wait(timeout=15)
        except subprocess.TimeoutExpired:
            pass
        log.close()

    if failures:
        for failure in failures:
            print(f'OPBS-ISO-MENU-TEST-FAIL: {failure}', file=sys.stderr)
        return 1
    print('OPBS-ISO-MENU-TEST-OK')
    return rc


if __name__ == '__main__':
    sys.exit(main())
