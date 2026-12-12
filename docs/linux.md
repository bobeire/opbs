# OPBS on Linux (experimental)

The Linux port is in progress. It is good enough to run the GUI, inspect
images, use repositories and do versioned file/folder backups, but it is not a
replacement for the Windows build yet: real disk backup/restore with the
Windows safety model has not been ported.

## What works

- **Native addon**: builds on Linux with the Win32 bindings compiled out
  (`#ifdef _WIN32`). It exposes zstd plus POSIX raw block I/O
  (`readBlocks`/`writeBlocks`/`closeAllHandles`, using `pread`/`pwrite`).
- **Headless CLI** (`dist/cli/index.js` - the same entry the WinPE payload
  uses): repository commands (`repo init/audit/list`) and versioned file
  backups (`files backup/list/verify/restore`).
- **Image engine**: reading/writing `.opbs` images, parity sidecars, the NTFS
  reader, repository code, browsing and extracting files from images.
- **GUI**: Electron starts under a virtual display, every view renders, and
  disks are enumerated through `lsblk` (`DiskEnumerator` on non-Windows).
- **Packaging**: an AppImage is built by `electron-builder --linux AppImage`.

Windows-only IPC backends degrade to empty results instead of crashing - for
example VSS, WinFsp mounts and BitLocker simply report unavailable.

## What is still Windows-only

- **Mounting image partitions as drives** (WinFsp). Linux needs a FUSE
  backend instead.
- **BitLocker unlock / stored key viewing** - Linux would use `cryptsetup
  bitlk`.
- **Restore to a real disk** with the existing safety guards (system-disk
  refusal, volume lock/dismount, partition-table refresh). Linux needs its own
  safety model before it may write to a device.
- **VSS snapshots**. Outside Windows a backup can only be captured live:
  the backup explicitly warns, marks the image inconsistent in its header,
  and is refused unless live capture is accepted.

## Build

```bash
npm ci
npm run build:native   # Linux build: zstd + posix I/O only
npm run build
npx electron-builder --linux AppImage   # optional package
```

## CLI on Linux

The Electron main process cannot run as the CLI on Linux (it expects the
Electron app object), so call the CLI entry directly:

```bash
node -e "require('./dist/cli/index.js').runCli(process.argv.slice(1)).then((c) => { process.exitCode = c })" repo list /path/to/repo
```

## Disk devices

On Linux disks and partitions come from `lsblk`, with their kernel paths
(`/dev/nvme0n1`, `/dev/nvme0n1p2`). Raw I/O opens those paths like any file,
so no kernel driver is involved - the same no-kernel-driver rule as Windows.

## Tests

`npm run verify` is the gate. CI additionally runs a Linux job that builds the
addon on Ubuntu, runs the CLI smoke tests (repository + file backup/restore),
and executes the portable image, browse, extract and repository suites there.
