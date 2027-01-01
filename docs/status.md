# OPBS status

Last updated: 2027-01-01

Use this file to resume work in a fresh session: it is the durable state, not
the chat. Update it after each approved commit.

## Snapshot

- Branch: `main` at `7ff672a` (`chore(winget): update manifests to 1.24.2`)
  after release commit `3d621f1` (`chore: release 1.24.2`), `88957d4`
  (`docs(status): record parity FAT32 skip fix`), `7c739b2` (`fix(parity):
  stop retrying parity that cannot fit FAT32`), `a5d4c4f` (`docs(status):
  record v1.24.1 release`), `ad87f9d`, `ba38dc1`, `f3c634a`, `8a95720`,
  `4efb686`, `2c7e01d`, `5b0153b`, `45a1bbb`, `e13152e` and earlier
  `v1.23.0`/perf/filesystem history; annotated tag `v1.24.2` at `3d621f1`,
  earlier `v1.24.1` at `ba38dc1`, `v1.24.0` at `5b0153b`, `v1.23.0` at
  `2b7adff`, `v1.22.0` at `e5f68e2`, `v1.21.0` at `48d51fa`, `v1.20.0` at
  `2717339`, `v1.19.1` at `a860d0b`, `v1.19.0` at `860b092`, `v1.18.1` at
  `61431ea`, `v1.18.0` at `9cb7821`, `v1.17.0` at `f230079`, `v1.16.9` at
  `6784a43`; `feat/delta-restore` deleted after squash-merge
- Feature branches: `feat/linux-filesystems` at `f5796d9`, merged into `main`
  by fast-forward; `perf/backup-capture-pipeline` at `71bd7fd` (pushed
  pre-rebase; its 5 commits were rebased onto `origin/main` `3b96963` as
  `1f97062`, `eafe6f2`, `f1648bf`, `4a91566`, `25502dc` and merged into
  `main`; branch ref itself not updated); `perf/hardware-crc32` at `45a1bbb`,
  merged into `main` by fast-forward; `fix/portable-auto-update` at `f3c634a`,
  merged into `main` by fast-forward; `fix/parity-fat32-retry` at `88957d4`,
  merged into `main` by fast-forward (`88957d4`)
- Version: `1.24.2` in `package.json`; released as `v1.24.2` (latest release
  `v1.24.2`)
- Working tree: clean apart from the pre-existing untracked `release-1.0/`

## Done

- `v1.24.2` released (release commit `3d621f1`, annotated tag `v1.24.2` at
  `3d621f1`): parity FAT32 retry fix (details in the entry below). 11 assets
  published: Windows NSIS/portable/ZIP/latest.yml/blockmap built locally with
  `--publish never` and uploaded with hyphenated names; Linux AppImage/deb/
  latest-linux.yml and amd64/arm64 rescue ISOs + `OPBS-Rescue-SHA256SUMS` from
  `release-linux` run `53214531193` (green first attempt: appimage, both
  rescue-iso jobs and rescue-publish). Release notes edited to cover the FAT32
  parity fix, tests and compatibility; builds remain unsigned. `npm run
  verify` passed (13 files / 73 tests; i18n 2111/2111, 78/78); full `npx
  vitest run` passed (221 files passed, 3 skipped; 2276 tests passed, 28
  skipped). Winget manifests updated to `1.24.2` (commit `7ff672a`;
  `InstallerSha256`
  `5A3D514167DF08255853932F282EC82513840030B724731880AFD3737DC3F635`,
  release date 2027-01-01, `winget validate` passed); fork branch
  `bobeire:rhitcs-opbs-1.18.0` advanced to manifest commit `557b5782` and
  upstream PR microsoft/winget-pkgs#520063 title/body updated to 1.24.2 (CLA
  still unsigned; PR body CodeFlow link corrected). Docs-site pages unchanged;
  Releases page picks up the GitHub release dynamically.
- Parity FAT32 retry fix (`fix/parity-fat32-retry`, released in `v1.24.2`,
  merged into `main` by fast-forward `88957d4`; field report: 390.8 GB C:
  backup to FAT32 `E:` wrote 75 volumes (312 GB) in 49m52s then spent 23m42s
  retrying parity that cannot exceed FAT32's 4 GB per-file limit, failing
  ENOSPC): `7c739b2` `fix(parity): stop retrying parity that cannot fit
  FAT32`:
  - Helper (`job-runner.ts`): derives parity cap from destination filesystem
    (`getMaxFileSizeForFs(detectFilesystemType(job.imagePath))`) instead of
    `maxVolumeSize > 0`; tracks `paritySkipped` (`'size-limit'` when the
    inline writer stops on the file-size limit, `'error'` for other parity
    failures) and returns it in `JobResult` (`imaging-job.ts`); creation
    failures now also warn.
  - `BackupManager` (`backup/manager.ts`): when `paritySkipped` is set, logs
    `Timing: parity 0.0s (skipped during capture: ...)` and emits `completed`
    directly - no finalizing phase and no pointless rebuild. Genuine fallback
    rebuilds (resume/legacy) pass the destination's max file size to
    `buildParityAsync`; failures append a `Parity recovery data was not
    built: ...` warning to `result.warnings`.
  - `buildParity(imagePath, onProgress?, { maxBytes })` computes the exact
    sidecar size from the block index (`header + sum(group header + member
    entries + parityLen)`) before creating the file and throws
    `parity sidecar would exceed the X GB file size limit (needs Y GB)` when
    over; `buildParityAsync`/`parity-worker.ts` forward `maxBytes`;
    `compact-engine.ts` and CLI `parity build` pass the FS limit too.
  - `location.ts`: `FAT32_MAX_FILE_BYTES = 0xffffffff` and
    `getMaxFileSizeForFs()`.
  - Tests: new `test/unit/backup-manager-parity.test.ts` (3: skip without
    retry, FAT32 maxBytes passed to fallback, fast preflight failure surfaces
    as warning without failing backup) + `parity.test.ts` (+2: sync/async
    maxBytes preflight, no sidecar created). `npm run verify` passed (13 files
    / 73 tests; i18n main 78/78, renderer 2111/2111); full `npx vitest run`
    passed (221 files passed, 3 skipped; 2276 tests passed, 28 skipped). No
    format change or new UI strings; current `1.24.1` still retries parity
    until next release.
- `v1.24.1` released (release commit `ba38dc1`, annotated tag `v1.24.1` at
  `ba38dc1`): portable auto-update fix (issue #35 - details in the entry
  below). 11 assets published: Windows NSIS/portable/ZIP/latest.yml/blockmap
  built locally with `--publish never` and uploaded with hyphenated names;
  Linux AppImage/deb/latest-linux.yml and amd64/arm64 rescue ISOs +
  `OPBS-Rescue-SHA256SUMS` from `release-linux` run `53161290359`.
  `rescue-iso-amd64` hit the known QEMU/OVMF Secure Boot flake (QEMU segfault
  exit 139 loading grubx64.efi) on the first and second attempts; two
  `gh run rerun --failed` attempts later it passed and `rescue-publish`
  completed green (arm64 and appimage green on first try). Release notes
  edited to cover highlights, tests and compatibility; builds remain
  unsigned. `npm run verify` passed (13 files / 73 tests; i18n 2111/2111,
  78/78); full `npx vitest run` passed (220 files passed, 3 skipped; 2271
  tests passed, 28 skipped). Winget manifests updated to `1.24.1` (commit
  `ad87f9d`; `InstallerSha256`
  `2041043D38C135625ECF6B83C0D8410333AF835BCA5F1B9453028CE65B1FA433`,
  release date 2027-01-01, `winget validate` passed); fork branch
  `bobeire:rhitcs-opbs-1.18.0` advanced to manifest commit `b076cd43` and
  upstream PR microsoft/winget-pkgs#520063 title/body updated to 1.24.1 (CLA
  still unsigned). Docs-site pages unchanged; Releases page picks up the
  GitHub release dynamically. Issue #35 reply posted before release
  (comment 8284730550); left open for reporter verification.
- Portable auto-update fix (`fix/portable-auto-update`, released in `v1.24.1`,
  merged into `main` by fast-forward `f3c634a`; issue #35 - portable ZIP/SFX
  builds silently downloaded the NSIS installer and auto-installed it on quit
  into `%LOCALAPPDATA%\Programs\OPBS`):
  `8a95720` `fix(updater): never auto-install updates from portable builds`:
  new pure `src/main/utils/portable.ts` (`detectPortableBuild`: packaged
  win32 + `PORTABLE_EXECUTABLE_DIR/FILE` env or missing `Uninstall OPBS.exe`
  beside `process.execPath`; `releasePageUrl`; `updaterCacheDir`;
  `clearPortableUpdaterCache`) and `portable-runtime.ts` wrapper.
  `auto-updater.ts`: portable sets `autoInstallOnAppQuit = false`, never calls
  `downloadUpdate()`, ignores `update-downloaded`, sends
  `portable-available` (version + release URL) instead of `available`,
  refuses `quitAndInstall()`, clears cached
  `%LOCALAPPDATA%\opbs-updater` installer/pending files on init; new
  `openUpdateReleasePage()` + `open-update-page` IPC/preload; ToastHost shows
  portable-available toast with new `toast.available.portableBody` and opens
  the release page on click. `settings-manager.ts`: packaged portable builds
  default `checkForUpdatesOnStartup` to off (installed builds keep default on);
  setting hint updated in all 11 renderer catalogs (translations pending
  review). Tests: `test/unit/portable-update.test.ts` (6),
  `test/unit/auto-updater-portable.test.ts` (2, mocked electron/electron-updater
  proving portable never downloads/installs and installed still does), +
  portable-default case in `settings-update-check.test.ts` (4 total).
  `npm run verify` passed (13 files / 73 tests; i18n main 78/78, renderer
  2111/2111); full `npx vitest run` passed (220 files passed, 3 skipped; 2271
  tests passed, 28 skipped). No version bump/tag; current 1.24.0 still has the
  old behavior until next release.
- `v1.24.0` released (release commit `5b0153b`, annotated tag `v1.24.0` at
  `5b0153b`): hardware-accelerated CRC32 (PCLMULQDQ on x86-64, slice-by-8
  fallback, native export on all platforms; details in the entry below). 11
  assets published: Windows NSIS/portable/ZIP/latest.yml/blockmap built
  locally with `--publish never` and uploaded with hyphenated names; Linux
  AppImage/deb/latest-linux.yml and amd64/arm64 rescue ISOs +
  `OPBS-Rescue-SHA256SUMS` from `release-linux` run `53059488738` (green
  first attempt: appimage + both rescue-iso jobs + rescue-publish). Release
  notes edited to cover highlights, tests and compatibility; builds remain
  unsigned. `npm run build:native` passed; `npm run verify` passed (13 files
  / 73 tests; i18n 2110/2110, 78/78); full `npx vitest run` passed (218 files
  passed, 3 skipped; 2262 tests passed, 28 skipped). Winget manifests updated
  to `1.24.0` (commit `2c7e01d`; `InstallerSha256`
  `74B80B8975220D356A3E10046C859FF54805469BA60CAFE6D54EDB59029E1B0A`,
  release date 2027-01-01, `winget validate` passed); fork branch
  `bobeire:rhitcs-opbs-1.18.0` advanced to manifest commit `fae13f85` and
  upstream PR microsoft/winget-pkgs#520063 title/body updated to 1.24.0 (CLA
  still unsigned). Docs-site pages unchanged; Releases page picks up the
  GitHub release dynamically.
- Hardware-accelerated CRC32 (`perf/hardware-crc32`, released in `v1.24.0`,
  merged into `main` by fast-forward `45a1bbb`; keeps every existing OPBS
  check, only makes CRC faster):
  `e13152e` `perf(crc): hardware-accelerated CRC32 with PCLMULQDQ`: new
  portable `src/native/src/crc32.{h,cpp}` implementing CRC-32/ISO-HDLC
  (0xEDB88320, same output as the JS/native slice-by-8) with an x86-64
  PCLMULQDQ folding path (adapted from Chromium's BSD-licensed
  `third_party/zlib/crc32_simd.c` / Intel's folding paper, attribution in the
  file) and a runtime CPUID check; slice-by-8 fallback for non-x86-64, CPUs
  without PCLMUL and short/tail buffers. The `crc32` addon export moved out of
  `#ifdef _WIN32` to the common Init, so Linux/macOS now get native CRC
  instead of the JS table loop; old Windows-only `DiskReader::Crc32` removed;
  `binding.gyp` includes `src/crc32.cpp`. Tests:
  `test/unit/crc32-native.test.ts` (3: standard vector, JS-reference across
  lengths/seeds around the 64-byte SIMD threshold and tails, unaligned views +
  seeded chaining; 1,590 correctness cases checked with 0 mismatches outside
  vitest). Local benchmark 1 MiB: 25,037 MB/s native vs 360 MB/s JS fallback
  (~17x faster than the ~1.45 GB/s slice-by-8 implied by the v1.22 field log).
  `npm run build:native` passed; `npm run verify` passed (13 files / 73 tests;
  i18n 2110/2110, 78/78); full `npx vitest run` passed (218 files passed,
  3 skipped; 2262 tests passed, 28 skipped). No format or check-strength
  change; keep in mind the CRC is the same CRC-32 as before, parity/
  consistency/verification untouched.
- `v1.23.0` released (release commit `2b7adff`, annotated tag `v1.23.0` at
  `2b7adff`): backup capture pipeline performance work (5 commits rebased
  onto `3b96963` as `1f97062`, `eafe6f2`, `f1648bf`, `4a91566`, `25502dc`:
  separated capture timing/log settings, native parity XOR + batched sidecar
  writes, worker-side CRC32 + zero-copy frame writing, coalesced 4 MiB frame
  writes, default compression threads raised to `min(8, cpus-1)`; details in
  the entry below). 11 assets published: Windows NSIS/portable/ZIP/latest.yml/
  blockmap built locally with `--publish never` and uploaded with hyphenated
  names; Linux AppImage/deb/latest-linux.yml and amd64/arm64 rescue ISOs +
  `OPBS-Rescue-SHA256SUMS` from `release-linux` run `53030304186`. The first
  run's `rescue-iso-amd64` failed in the known QEMU/OVMF Secure Boot smoke
  (QEMU segfault, exit 139, before `OPBS-RESCUE-OK`); `gh run rerun --failed`
  passed, and the run is green (appimage + both rescue-iso jobs +
  rescue-publish). Release notes edited to cover highlights, tests and
  compatibility; builds remain unsigned. `npm run build:native` rebuilt the
  addon; `npm run verify` passed (13 files / 73 tests; i18n 2110/2110,
  78/78); full `npx vitest run` passed (217 files passed, 3 skipped; 2259
  tests passed, 28 skipped). Winget manifests updated to `1.23.0` (commit
  `b2cf9cd`; `InstallerSha256`
  `3AE6433A18ABE50F278BAC53969BABB5F60463C2354A2031C63B5F9D24F8679C`,
  release date 2026-12-31, `winget validate` passed); fork branch
  `bobeire:rhitcs-opbs-1.18.0` advanced to manifest commit `7af35b94` and
  upstream PR microsoft/winget-pkgs#520063 title/body updated to 1.23.0 (CLA
  still unsigned). Docs-site pages unchanged; Releases page picks up the
  GitHub release dynamically.
- Backup capture pipeline performance (`perf/backup-capture-pipeline`,
  released in `v1.23.0`; hashes below are the pre-rebase branch commits, also
  reachable as `1f97062`/`eafe6f2`/`f1648bf`/`4a91566`/`25502dc` on `main`;
  triggered by a field log showing 227.5 GB captured in 24 min 46 s at
  146 MiB/s, with parity XOR, two main-thread CRC32 passes, redundant block
  copies and single-frame writes on the hot path):
  - `b6fe1ee` `perf(capture): measure pipeline stages and log capture
    settings`: new `src/main/helper/capture-timing.ts` separates sequential
    main-loop phases (read/crc/compress/encode/queue wait/other) from the
    concurrent writer (write/parity) instead of clamping `other` to 0; logs
    compression type/level/threads, read lanes, block size, parity on/off
    (`Capture settings`), parity bytes and total image size. Tests:
    `test/unit/capture-timing.test.ts` (5) + job-runner log assertion.
  - `c97cf8d` `perf(parity): vectorize parity XOR and batch sidecar writes`:
    native `xorInto` (`src/native/src/xor.cpp`, 64-bit word loop, registered
    in `addon.cpp`/`binding.gyp`, JS fallback `xorIntoFallback`; ~17 GB/s vs
    ~0.76 GB/s JS locally), `ParityWriter` accepts frame part arrays and writes
    each group in one buffered `writeSync`; `buildParity` likewise batches
    group metadata + parity. `.opar` bytes unchanged. Tests: native/fallback
    equality across lengths/alignments, byte-identical sidecar with native vs
    fallback XOR, group boundaries/tail drops, existing parity suites.
  - `22653ba` `perf(capture): move CRC work off the main thread and cut block
    copies`: `CompressionPool.compressWithCrc` returns raw + compressed CRC32
    computed in the worker (`src/main/imaging/crc32.ts` shared module,
    `compression-worker.ts`); `encodeBlockFrameParts` frames header + payload
    (or header/iv/tag/ciphertext) without copying the payload; writer uses
    `fs.writev`; pool copies the raw block once into an unpooled transferable
    buffer and wraps the returned ArrayBuffer zero-copy; parity XORs parts.
    Synchronous/non-pool path still computes CRCs as before. Tests:
    compression-pool CRC tests, `encodeBlockFrameParts` plain/precomputed/
    encrypted tests, parity/job-runner suites.
  - `2e50c95` `perf(capture): coalesce frame writes and raise default
    compression workers`: writer batches consecutive queued frames (up to
    4 MiB / 64 parts, never across a volume boundary) into one `writev`, with
    ENOSPC truncation + single-frame retry on the next volume; default
    compression threads raised from `min(4, cpus-1)` to `min(8, cpus-1)` in
    `backup-engine.ts`, BackupWizard and Schedules. Tests: pooled multi-volume
    rollover with incompressible frames (`job-runner.test.ts`), ENOSPC mock
    extended to `fs.writev`.
  - Verification: `npm run build:native` (rebuilt `opbs_native.node`),
    `npm run verify` passed (13 files / 73 tests; i18n 2110/2110, 78/78); full
    `npx vitest run` passed (217 files passed, 3 skipped; 2259 tests passed,
    28 skipped). No renderer strings added; no on-disk format change.
- Linux filesystems slice 1 (`feat/linux-filesystems`, `da24af7`, unreleased):
  ext2/3/4 read-only file browsing/extraction in the image browser and CLI
  (`src/main/imaging/fs/ext.ts`, `file-browse.ts` `ExtBrowseSession`):
  superblock validation, 1K-64K blocks, 128+ byte inodes, 32/64-byte group
  descriptors, 64-bit block numbers, flex_bg, ext4 extent trees (unwritten
  extents/holes), ext2/3 direct + single/double/triple indirect maps, linear +
  htree directory parsing, fast symlinks, extra mtime nanoseconds/epoch,
  64-bit sizes; fail-closed on META_BG/bigalloc/journal-dev/inline_data/
  fscrypt/unknown incompat/out-of-bounds. `detectPartitionFilesystem` returns
  `ext2`/`ext3`/`ext4` browsable (or `ext` + reason); `mbrTypeForFs` maps ext
  to 0x83; extraction skips symlinks/encrypted/inline_data files with
  problems. Fixed ext allocation-map offsets in `used-blocks.ts`
  (`s_blocks_count_hi` 0x150 not 0x104, `s_desc_size` 0xFE not 0x100) and
  rejected META_BG/bigalloc there. `browse.partitionHint` /
  `browse.error.noBrowsablePartitions` / `backup.options.usedDataHint` list
  ext2/3/4 across all 11 catalogs. Tests: `test/unit/ext-browse.test.ts` (10),
  `test/unit/used-blocks.test.ts` (+2), fixture `test/helpers/ext-fixture.ts`.
  `npm run verify` passed (13 files / 73 tests; i18n 2105/2105, 78/78).
- Linux filesystems slice 2 (`feat/linux-filesystems`, `8788a4b`, unreleased):
  read-only LVM2 logical volume browsing (`src/main/imaging/fs/lvm.ts`):
  PV label scan sectors 0-3 + PV header, MDA/text VG metadata parser, linear
  single-stripe LVs (multi-segment supported) exposed as synthetic browse
  partitions (`LVM_LV_INDEX_BASE = 1_000_000`, stride 1000, slot per visible
  LV), hidden LVs excluded; refuses thin/snapshot/RAID/multi-stripe/cross-PV
  LVs per-LV with a reason; MBR 0x8e for LVM2 PV. `BrowseView` shows
  `vg/lv — size` labels. Tests: `test/unit/lvm.test.ts` (6), fixture
  `test/helpers/lvm-fixture.ts`; `npm run verify` passed (13 files / 73 tests).
- Linux filesystems slice 3 (`feat/linux-filesystems`, `1966b49`, unreleased):
  read-only LUKS1/LUKS2 unlock in memory (`src/main/imaging/fs/luks.ts`,
  `src/main/imaging/fs/argon2.ts`): LUKS1/LUKS2 header parsing, LUKS2 metadata
  checksum + config/keyslot-area bounds validation, PBKDF2 and Argon2i/Argon2id
  keyslot KDFs, LUKS1 AF-split merge (sha1/sha224/sha256/sha384/sha512),
  keyslot AES-XTS plain64 / AES-CBC ESSIV|plain64 decryption, volume-key
  digest verification, data-area AES-XTS plain64 / AES-CBC ESSIV|plain64 with
  512-4096 byte sectors, `iv_tweak` and `iv_large_sectors`; fail-closed on
  non-AES ciphers, AEAD/dm-integrity segments, re-encryption/non-raw keyslots,
  unsupported flags/segment types/config requirements, nested LUKS, unknown
  or malformed metadata. Electron 45 ships BoringSSL without `aes-*-xts` or a
  working `crypto.argon2Sync` (the function exists but throws "Argon2 algorithm
  not supported"), so `luks.ts` implements XTS over AES-ECB and `argon2.ts`
  provides a pure-JS Blake2b + Argon2d/i/id fallback (native Argon2 is used
  when its probe succeeds); verified in Electron-as-Node v24.24.0 against
  fixtures built with OpenSSL's native XTS/Argon2. Composition: LUKS wrapping
  ext2/3/4 (and other detected filesystems) and both LUKS-on-LVM and
  LVM-on-LUKS via optional `luksPassphrase` threaded through `file-browse.ts`
  (`openBrowse`/`openAnyBrowse`/`detectPartitionFilesystem`/
  `listLvmBrowsePartitions`), IPC (`browse-partitions`/`browse-list`/
  `browse-extract`), preload + `electron.d.ts`, extraction worker,
  `mount-manager`/helper job, CLI `--luks-passphrase-file` /
  `OPBS_LUKS_PASSPHRASE` / `--luks-passphrase` (`resolveLuksPassphrase` in
  `src/main/cli/passphrase.ts`) for `browse`/`extract`/`mount`, and BrowseView
  (LUKS passphrase field + Unlock button, separate from the image passphrase
  and only applied on submit). Detection returns `LUKS1`/`LUKS2` with
  `luks: 1|2` and a locked/wrong-passphrase reason; with the passphrase the
  inner fsType is reported with `luks` set; `mbrTypeForFs` maps LUKS1/LUKS2 to
  0x83. i18n: 5 keys (`browse.luks.*`) in all 11 catalogs (English base,
  translations pending native review). Tests: `test/unit/luks.test.ts` (12),
  `test/unit/argon2.test.ts` (5), `test/unit/cli-passphrase.test.ts` (+3),
  fixtures `test/helpers/luks-fixture.ts`, `lvm-fixture.ts` `rootExtents`
  option. `npm run verify` passed (13 files / 73 tests; i18n 2109/2109, 78/78).
  Known limits: pure-JS Argon2/XTS in Electron are slower than native (~0.6 s
  per 64 MiB·pass Argon2id, ~80 MB/s XTS measured in Electron-as-Node) and run
  synchronously; LUKS2 secondary-header recovery, tokens, detached headers and
  non-AES ciphers are unsupported.
- Linux filesystems slice 4 (`feat/linux-filesystems`, `74b3643`, unreleased):
  XFS v4/v5 read-only browsing, free-space used-block map and offline grow
  (`src/main/imaging/fs/xfs.ts`, `src/main/imaging/fs/xfs-grow.ts`):
  superblock validation + CRC32c (CRC offsets/endianness and AGF/AGI parsing
  checked against libyal/libfsxfs real v5 superblock/AGF/AGI test data),
  inode v2/v3 parsing (di_forkoff attr forks, bigtime, NREXT64, realtime/
  metadata-inode refusal), inline/EXTENTS/BMBT data forks (holes, unwritten
  extents, delayed-allocation refusal), v2 directories in shortform, block,
  leaf1 and node/leafN formats (left/leaf pointers as absolute dablk), used
  blocks = complement of per-AG bnobt free extents (AGFL/btree blocks counted
  used, conservative; failure falls back to full capture), `detectPartitionFilesystem`
  returns `XFS` browsable, `mbrTypeForFs('XFS') = 0x83`, browse/extract session
  with per-inode/dir cache and symlink skip problems. Grow-on-restore
  `planXfsGrow(reader, newTotalSectors)` extends only the last AG (no new
  AGs): requires single-leaf bnobt/cntbt roots with room, matching free
  records/AGF counters, merged trailing extent or one inserted record,
  updates bnobt/cntbt (v5 CRC at 52), AGF (length/freeblks/longest, CRC 216),
  AGI (length, CRC 312), every secondary superblock and primary superblock
  (dblocks/fdblocks, CRC 224) last; refuses shrink/non-block growth/new AG/
  multi-level trees/full leaves/unsupported features. Wired into
  `helper/job-runner.ts` for OPBS restore, Macrium restore and clone grow via
  `planFilesystemGrow` (XFS detected by the "XFSB" metadata prefix; OPBS path
  uses `ChainPartitionReader` for random access, clone uses a live
  `PartitionReader`). README updated (used-blocks, file browse, grow section);
  i18n hint values in all 11 catalogs changed `ext2/3/4` -> `ext2/3/4/XFS`
  (no new keys; translations pending native review). Known limits: no XFS
  shrink, no new-AG grow, no log-replay/dirty-log handling (delayed-allocation
  extents refused), realtime/metadir/zoned refused, no xattrs/ACL exposure,
  directory data parsing assumes leaf entries point at valid live entries;
  grow regions are not atomic on crash. Tests: `test/unit/xfs.test.ts` (8),
  `test/unit/xfs-browse.test.ts` (5), `test/unit/xfs-grow.test.ts` (4),
  `test/unit/xfs-restore-grow.test.ts` (2), fixture
  `test/helpers/xfs-fixture.ts` (v4/v5, bigtime/NREXT64/attr-fork/alternating
  AG options).
- Linux filesystems slice 5 (`feat/linux-filesystems`, `4cb30a3`, unreleased):
  ext2/3/4 offline grow/shrink and allocation-map consistency
  (`src/main/imaging/fs/ext-resize.ts`, `ext-grow.ts`, `ext-shrink.ts`,
  `ext-consistency.ts`, `fs-consistency.ts`):
  - Shared resize helpers: ext4 CRC32C (no final XOR, matching Linux/ext4),
    legacy CRC16 group-descriptor checksum, superblock/group-descriptor/bitmap
    checksum updates, 64-bit field codecs, sparse_super/sparse_super2 backup
    group layout, backup/primary superblock builders, resize-inode i_blocks +
    inode-checksum updates.
  - Grow (`planExtGrow`): extends the old last group's bitmap and adds any
    required new groups (metadata inside each group: bitmaps, zeroed inode
    tables, backup SB/GDT when the group has a superblock, reserved GDT backup
    space). When the descriptor table must grow it consumes pre-reserved GDT
    blocks from `resize_inode`, appends new backup groups to the primary
    reserved-GDT pointer blocks, updates resize inode i_blocks, and refreshes
    backup superblocks/GDTs plus primary superblock last. Refuses dirty/needs-
    recovery filesystems, bigalloc/meta_bg, descriptor-table growth without
    enough reserved GDT blocks, uninitialised last-group bitmap, inconsistent
    free counts/checksums and invalid targets. Wired into `job-runner`
    `planFilesystemGrow` for OPBS restore, Macrium restore and clone grow
    (detected before XFS/NTFS; refusal warns and keeps old filesystem size).
  - Shrink (`planExtShrink`, conservative, no data relocation): trims free tail
    blocks in the last retained group and removes trailing groups only when
    their inodes are free and allocated blocks are removable metadata; frees
    metadata of removed groups stored in retained groups; refuses allocated
    data/inodes/metadata crossing the boundary, shrinking across a GDT block
    boundary, dirty/recovery/bigalloc/meta_bg/corrupt volumes. Updates trimmed
    bitmaps, GDT/backup GDTs, backup/primary superblocks (primary last),
    reserved-GDT pointer arrays and resize inode blocks. Planned before writes
    in restore and clone; infeasible shrink fails the job without touching the
    target.
  - Consistency (`checkExtConsistency`): walks allocated ext inodes (extent
    trees, indirect/extent-index blocks, written/unwritten blocks) and compares
    with per-group block bitmaps; reports `claimedButFree` and `doubleClaimed`
    failures, informational unreferenced blocks, skipped inodes, and
    truncated/unreadable metadata. `checkFilesystemConsistency` dispatches NTFS
    or ext; `verify`, `fscheck`, post-backup checks and `checkImageConsistency`
    now use it (`describeConsistency` says block/inode for ext). ext 1 KiB
    group-count math corrected in `ext.ts`/`used-blocks.ts` to
    `ceil((blocks - first_data_block) / blocks_per_group)`.
  - README updated (fscheck, used-blocks maps, grow/shrink section for
    NTFS/XFS/ext2/3/4 with limitations). Known limits: ext shrink never
    relocates data and removes no GDT block; ext grow can add groups only while
    the descriptor table has free slots or reserved GDT blocks cover its
    growth; `s_overhead_clusters` is not recomputed; no journal replay/dirty
    mounts, bigalloc/meta_bg or uninitialised bitmap handling; grow/shrink
    patch regions are not crash-atomic. Tests: `test/unit/ext-grow.test.ts` (7),
    `test/unit/ext-shrink.test.ts` (8), `test/unit/ext-consistency.test.ts`
    (6), `test/unit/ext-restore-resize.test.ts` (3), `clone-job.test.ts`
    (+2 ext clone grow/shrink), fixture `test/helpers/ext-resize-fixture.ts`
    (1 KiB blocks, configurable groups/GDT reservations/metadata_csum, corrupt
    and tail-allocation cases). `npm run verify` passed (13 files / 73 tests;
    i18n 2110/2110, 78/78); full `npx vitest run` passed (212 files passed,
    3 skipped; 2223 tests passed, 28 skipped).
- Linux filesystems slice 6 (`feat/linux-filesystems`, `fc08917`, unreleased):
  read-only Btrfs browsing/extraction (`src/main/imaging/fs/btrfs.ts`,
  `file-browse.ts` `BtrfsBrowseSession`):
  - Layout/parser: primary superblock at 64 KiB with CRC32C checksum (checksum
    field padding checked), magic/geometry/feature validation, sys_chunk_array
    parsing, chunk tree/root tree/FS tree traversal via logical->physical chunk
    maps, B-tree leaf/node checksum + fsid/bytenr/owner/level/item-bounds/order
    checks, multi-level nodes and default-subvolume selection from the root
    tree `default` DIR_ITEM (falls back to FS tree 5), metadata_uuid support.
    Single-device only; allows single and DUP chunks (DUP reads first stripe,
    verifies both stripe ranges in the partition); refuses multi-device,
    RAID/other profiles, encryption, zoned, remap-tree, unknown incompat flags,
    non-CRC32C checksums and unreplayed log trees.
  - Files/directories: INODE_ITEM mode/size/mtime (FILETIME + Unix seconds),
    DIR_ITEM iteration and name resolution, inline and regular/prealloc file
    extents, holes/sparse gaps, zlib-compressed extents (eager bounded cache),
    symlink kind flagged and skipped on extraction (single extract throws);
    LZO/ZSTD-compressed extents fail with a clear unsupported error; other
    encoding/encryption refused. Btrfs subvolume directory entries are skipped
    on listing/extraction. Used-blocks capture remains a full capture for
    Btrfs (no allocation-map reader yet). `detectFilesystemOnReader` returns
    `Btrfs` browsable (or `Btrfs` + reason), `mbrTypeForFs('Btrfs') = 0x83`.
  - Browse hints (`browse.partitionHint`,
    `browse.error.noBrowsablePartitions`) in all 11 catalogs now include
    `ext2/3/4/XFS/Btrfs` (used-data hint unchanged because Btrfs has no
    used-block map; translations pending native review). README updated
    (Btrfs support and limitations). Tests: `test/unit/btrfs.test.ts` (6),
    `test/unit/btrfs-browse.test.ts` (5), fixture
    `test/helpers/btrfs-fixture.ts` (16 MiB single-device image, system +
    DUP metadata + data chunks, 4 KiB nodes, inline/regular/sparse/zlib files,
    nested dir, symlink, default subvol, two-level FS tree, distinct
    metadata_uuid, refusal options), validated against btrfs-progs UAPI struct
    offsets compiled locally. `npm run verify` passed (13 files / 73 tests;
    i18n 2110/2110, 78/78); full `npx vitest run` passed (214 files passed,
    3 skipped; 2234 tests passed, 28 skipped). Known limits: no data-checksum
    verification on file reads, no multi-device/RAID or nested subvolume
    traversal, no LZO/ZSTD file extent decompression, no Btrfs used-block map,
    no Btrfs grow/shrink.
- Linux filesystems slice 7 (`feat/linux-filesystems`, `40b75ee`, unreleased):
  read-only HFS+/HFSX browsing, extraction and used-block map
  (`src/main/imaging/fs/hfsplus.ts`, `file-browse.ts`
  `HfsplusBrowseSession`, `used-blocks.ts`):
  - Volume/forks: HFS+ volume header at byte 1024, signatures H+ (0x482b)
    and HX (0x4858), version 4/5, block-size/geometry validation, inconsistent
    attribute bit refusal, inline 8-extent fork headers, extents-overflow
    B-tree lookup for fragmented forks (catalog/extents/allocation/data
    forks), volume-size vs partition bounds checks.
  - B-trees: header-node parsing with 16-bit record-offset tables, node
    type/height/key-length/bounds validation, leaf and index nodes, leaf
    chains with loop guards, depth-2+ catalog traversal (tested with a
    two-level catalog), extents-overflow exact key lookup, catalog range scan
    by parent CNID (numeric parent component, no HFS+ name-collation needed),
    HFS+ case-insensitive vs HFSX binary/case-sensitive key mode.
  - Files: catalog folder/file records, `.` thread records ignored, file data
    forks streamed in chunks across fragmented extents, HFS epoch → Unix /
    FILETIME conversion, symlinks detected by POSIX mode or `slnk`/`rhap`
    Finder type and skipped on extraction (single extract throws), HFS+
    hard-link records (`hlnk`/`hfs+`) flagged as non-regular/other rather
    than guessed. No journal replay, resource forks, xattr/decmpfs-compressed
    files, classic HFS, embedded HFS+ wrappers or attribute-file parsing.
  - Integration: `isHfsPlusVolume` backed detection returns `HFS+`/`HFSX`
    browsable or unbrowsable + reason; `mbrTypeForFs('HFS+'|'HFSX') = 0xaf`;
    `openAnyBrowse`/list/resolve/read/extract dispatch with case-insensitive
    HFS+ name lookup and case-sensitive HFSX lookup. Used-blocks capture reads
    the allocation file bitmap (MSB-first bits) through the same fork/extents
    machinery and maps allocated allocation blocks to capture blocks; any
    failure returns null → full capture. Hints: `backup.options.usedDataHint`
    plus the two browse hints in all 11 catalogs now include `HFS+`
    (translations pending native review); README updated.
  - Tests: `test/unit/hfsplus.test.ts` (6), `test/unit/hfsplus-browse.test.ts`
    (5), fixture `test/helpers/hfsplus-fixture.ts` (4 MiB HFS+/HFSX volume,
    4 KiB blocks, extents-overflow fragmented file, nested folder, symlink,
    case-lookup file, two-level catalog, HFSX, inconsistent/corrupt options).
    On-disk struct offsets validated with a local gcc compile against the
    kernel HFS+ UAPI definitions. `npm run verify` passed (13 files / 73 tests;
    i18n 2110/2110, 78/78); full `npx vitest run` passed (216 files passed,
    3 skipped; 2245 tests passed, 28 skipped). Known limits: no
    xattr/decmpfs decompression, no hard-link resolving, no resource forks, no
    journal replay, no HFS+ consistency/grow/shrink helpers. All planned
    filesystem slices done; raw fallback stays default.
- Docs site updates (main, 2026-12-29): `e887a2e` new logo/favicon on all
  pages (local `docs/images/opbs-icon.png`, `docs/favicon.ico`; replaced stale
  `raw.githubusercontent.com/.../master` icon URLs); `a0d453c` refreshed
  index features (cloud destinations, 3-2-1, app-aware, delta restore,
  ReDeploy, Linux/rescue, VM disks, fleet, Doctor, disk tools), Linux
  downloads, 11-language section, added guides (`cloud-backup`, `app-aware`,
  `delta-restore`, `redeploy`, `linux`, `fleet`, `doctor`), fixed stale claims
  in first-backup/macrium/migrate/privacy/code-signing/wont-boot/
  keep-it-working/prove-your-restore; `fa07e8d` localized all 20 pages into
  10 languages (`de`, `es`, `zh`, `fr`, `pt`, `ja`, `pl`, `ga`, `ru`, `it`;
  220 pages) with language switcher, hreflang alternates, localized
  canonicals and 220-URL sitemap. Translations are AI-generated and pending
  native-speaker review (terminology notes recorded in chat).

- `v1.22.0` released (release commit `e5f68e2`, annotated tag `v1.22.0` at
  `e5f68e2`, merged to `main` by fast-forward `f5796d9`): Linux filesystem
  support across slices 1-7 — ext2/3/4, linear LVM2, LUKS1/LUKS2, XFS v4/v5
  browsing/used blocks/last-AG grow, ext4 grow/shrink + allocation-map
  consistency, single-device Btrfs browsing, HFS+/HFSX browsing and used-block
  map (details in slices above). 11 assets published: Windows NSIS/portable/
  ZIP/latest.yml/blockmap uploaded with hyphenated names after local
  `--publish never` build; Linux AppImage/deb/latest-linux.yml and amd64/arm64
  rescue ISOs + `OPBS-Rescue-SHA256SUMS` from `release-linux` run `52872448575`
  (green; appimage + both rescue-iso jobs + rescue-publish). Release notes
  edited to cover highlights, tests and limitations; builds remain unsigned.
  `npm run verify` passed (13 files / 73 tests; i18n 2110/2110, 78/78); full
  `npx vitest run` passed on the merged feature tree (216 files passed,
  3 skipped; 2245 tests passed, 28 skipped). Winget manifests updated to
  `1.22.0` (commit `04e5f73`; `InstallerSha256`
  `5A7F1D2EC5488CF9F4A7421E5A6A984F3BDCFC605DA73815A33250A39F80A681`,
  release date 2026-12-31, `winget validate` passed); fork branch
  `bobeire:rhitcs-opbs-1.18.0` advanced to manifest commit `c4440b61` and
  upstream PR microsoft/winget-pkgs#520063 title/body updated to 1.22.0 (CLA
  still unsigned). Docs-site feature pages were not changed for this release
  (README, release notes and status only); site Releases page picks up the
  GitHub release dynamically.
- `v1.21.0` released (release commit `48d51fa`, annotated tag `v1.21.0`):
  destination-delta restore (PR #33 squash-merged as `b54b5ba`): `restoreMode`
  `full` (default) / `delta-exact` / `delta-ntfs` + CLI `--restore-delta`,
  Restore Wizard/Config Builder selects, staged WinRE recovery forwarding,
  README docs, i18n keys in all 11 catalogs (English base text pending native
  review), unit + integration tests. 11 assets published (Windows
  NSIS/portable/ZIP/latest.yml/blockmap uploaded with hyphenated names to the
  release `release-linux` created; Linux AppImage/deb/latest-linux.yml;
  amd64 + arm64 rescue ISOs and SHA256SUMS); `release-linux` run `52378200091`
  green. PR #33 CI green after rerunning the known QEMU/OVMF flake
  (`linux-rescue-iso`, 3 attempts). Builds remain unsigned. Winget repo
  manifests updated to `1.21.0` (`InstallerSha256`
  `763FB2DC34CA4ED13141FD071290128B695A7D5FE231C4E68CE6342027724235`,
  release date 2026-12-28, `winget validate` passed). Old upstream PR
  microsoft/winget-pkgs#518334 was closed by the automation bot on
  2026-12-28 (noContent) and could not be reopened; fork branch
  `bobeire:rhitcs-opbs-1.18.0` updated to the 1.21.0 manifests (1.19.1
  removed) and replacement PR microsoft/winget-pkgs#520063 opened — the CLA
  remains unsigned in the PR checklist (user action needed before merge).

- Destination-delta restore (now released in `v1.21.0`; `feat/delta-restore`
  merged via PR #33 squash `b54b5ba`, 2026-12-28):
  `restoreMode: 'full' | 'delta-exact' | 'delta-ntfs'` in restore JSON /
  `RestoreEngine` / `RestoreJob` and `--restore-delta full|exact|ntfs` on the
  CLI `restore` command. `delta-exact` reads each target block and skips
  identical blocks (byte-identical to full with the same `clearFreeSpace`);
  `delta-ntfs` also skips blocks whose clusters are free in both the image
  and target NTFS `$Bitmap` during the write pass and the free-space clearing
  pass (faster; stale free-space bytes remain and free-in-both blocks are left
  untouched even with `clearFreeSpace` on; never for secure erasure). Missing
  or unreadable bitmaps (non-NTFS, fresh disk) fall back to `delta-exact`
  byte comparison with a warning; Macrium containers are refused (engine and
  helper). Wired into Config Builder, Restore Wizard and staged WinRE recovery
  (`RecoveryStageConfig.restoreMode`), documented in README ("Destination-delta
  restore"). i18n: 4 `config.restore.mode*` keys + `restore.options.deltaHint`
  in all 11 catalogs (English base text, translations pending). Tests:
  `test/unit/delta-restore.test.ts` (7: parsing, digest/compare, bitmap range
  helpers, free-in-both), `test/integration/delta-restore.test.ts` (5:
  delta-exact byte identity + skipped count, full default, delta-ntfs
  free-in-both/stale bytes/clear-free interaction, free-in-one-bitmap writes,
  non-NTFS fallback), plus RestoreEngine mode forwarding/Macrium refusal and
  staged-recovery JSON forwarding. `tsc`/eslint/i18n key check passed
  (renderer 2105/2105, main 78/78); `npm run verify` only flaked in
  `gui-click.test.ts` (passed standalone). PR #33 CI green (only the known
  QEMU/OVMF rescue-ISO flake needed reruns); squash-merged as `b54b5ba` and
  released in `v1.21.0`.

- `v1.20.0` released (release commit `2717339`, annotated tag `v1.20.0`):
  11 assets published (Windows NSIS/portable/ZIP/latest.yml/blockmap uploaded
  with hyphenated names to the release `release-linux` created; Linux
  AppImage/deb/latest-linux.yml; amd64 + arm64 rescue ISOs and SHA256SUMS);
  `release-linux` green (run `52314126595`). Bundles the post-1.19.1 UI polish:
  cloud destination picker, Settings tabs/cloud status/sticky save, 3-2-1
  wizard UX, Doctor diagnostics (CLI + Settings copy/save/logs/cloud link),
  Dashboard health strip + detail-table collapse, focus-visible styles, and
  translations across all 11 catalogs (pending native-speaker review).
  Builds remain unsigned. Winget repo manifests updated to `1.20.0`
  (`InstallerSha256` `65333918E65FADDFC652B4FA39E578993FCD6CEF9E823F68F264F8E163D41BF5`,
  release date 2026-12-28); upstream PR microsoft/winget-pkgs#518334 still
  needs updating from 1.19.1 to 1.20.0.

- `v1.19.1` released (release commit `a860d0b`, annotated tag `v1.19.1`):
  11 assets published (Windows NSIS/portable/ZIP/latest.yml/blockmap uploaded
  with hyphenated names to the release `release-linux` created; Linux
  AppImage/deb/latest-linux.yml; amd64 + arm64 rescue ISOs and SHA256SUMS);
  `release-linux` green on first run. Patch release bundling the post-1.19.0
  Advanced Dashboard description-card layout (`766be80`) and the 3-2-1 wizard
  translations across all 11 catalogs (`fc90a2a`); builds remain unsigned.
  Issue #17 closed (split browsing fixed, USB eject symptom showed no OPBS
  process/handle). Winget manifests updated to `1.19.1`
  (`InstallerSha256` `E1D453C7AF1A8417020F4AD4A01144B35936009B9E5FA3962129AEC3174DE0B1`,
  release date 2026-12-28) and validated; upstream PR
  microsoft/winget-pkgs#518334 updated in place to 1.19.1 (validation
  restarted).

- Advanced Dashboard quick actions layout (`766be80`, post-1.19.0): replaced
  the inline button row + trailing note with three description cards matching
  the reported easy-to-miss layout: Partition Copy ("Drag partitions to copy
  them."), Disk Tools ("Disk health checks and MBR repair.") and 3-2-1 backup
  wizard ("Start a standard 3-2-1 backup policy."); responsive 3-column grid
  in `globals.css`; added `dashboard.actions.partitionCopyDesc`,
  `diskToolsDesc` and `wizardDesc` in all 11 catalogs, removed
  `dashboard.actions.note`; `npm run verify` passed (renderer 2055/2055 keys).
- 3-2-1 wizard translation pass (`fc90a2a`, post-1.19.0): all 48 wizard
  strings translated into the 10 non-English catalogs (pending
  native-speaker review); `i18n.test.ts` + `three-two-one.test.ts` (11 tests)
  and `npm run verify` passed.
- `v1.19.0` released (release commit `860b092`, annotated tag `v1.19.0`):
  11 assets published to the GitHub release - Windows NSIS/portable/ZIP,
  `latest.yml`, blockmap (unsigned local build uploaded with hyphenated names
  to the release `release-linux` created), Linux AppImage/deb,
  `latest-linux.yml`, amd64 and arm64 rescue ISOs and `OPBS-Rescue-SHA256SUMS`;
  `release-linux` green on first run. Bundles S3-compatible provider presets +
  WebDAV destinations (PR #30), OneDrive + Google Drive OAuth destinations
  with user-supplied client IDs (PR #31), and the guided 3-2-1 backup rule
  wizard (PR #32); builds remain unsigned. 3-2-1 wizard strings are translated
  across all 11 catalogs (pending native-speaker review); OneDrive/Google Drive
  need user-supplied OAuth client credentials. Winget manifests updated to
  `1.19.0` (installer SHA-256 `89EFC9FC4DE9B86D62FFD0E71C09C242F228A5A00D21F7C6AD59A3FA9CAD8BA1`,
  release date 2026-12-27) and `winget validate` passed.

- OneDrive + Google Drive OAuth destinations (PR #31, `a810016`, after
  `v1.18.1`): `utils/oauth.ts` PKCE + loopback listener; `onedrive://folder`
  (Entra public client, `Files.ReadWrite.AppFolder`, app folder, resumable
  uploads) and `gdrive://folder` (Desktop OAuth client, `drive.file`,
  resumable uploads, folder cache); user-supplied client IDs/secrets in
  Settings with env fallbacks (`OPBS_ONEDRIVE_*`, `OPBS_GDRIVE_*`), refresh
  tokens + Google secret encrypted at rest, Sign in/Sign out/Test Connection
  UI, wired into cloud-store/profiles, backup upload + sidecar,
  restore-from-cloud, compact, prune, `store` CLI, upload-to-cloud; 16 new
  i18n keys ×11; `cloud-oauth.test.ts` (6). `npm run verify` / PR #31 checks
  green after rerunning the QEMU/OVMF flake (`linux-rescue-iso`).
- 3-2-1 backup rule wizard (PR #32, `797e76a`): `renderer/lib/three-two-one.ts`
  destination classifier + evaluator (3 copies / 2 media / 1 offsite, warnings
  for same source disk, duplicate destination, same media, local offsite,
  missing destinations), `ThreeTwoOneWizard.tsx` (source disk/partitions +
  optional passphrase, on-site folder, off-site cloud/network URI or
  removable-drive-offsite checkbox, schedule frequency/time/weekdays/name
  prefix, live checklist, creates two scheduled backups via
  `addScheduledBackup`), opened from Advanced Dashboard and Standard Home;
  modal CSS; `three-two-one.test.ts` (3). 48 new renderer keys present in all
  11 catalogs but currently English base text only (translations pending);
  `npm run verify` / PR #32 checks green after rerunning the QEMU/OVMF flake.
- Cloud destinations phase 1-2 (PR #30, `5b716c5`, after `v1.18.1`):
  Settings → Cloud (S3) provider presets (AWS, Backblaze B2, Cloudflare R2,
  Wasabi, DigitalOcean Spaces, custom MinIO/Ceph) fill endpoint/region/path
  style (`provider` persisted, 8 new i18n keys ×11, `cloud-providers` tests);
  dependency-free WebDAV backend `src/main/utils/webdav.ts` (`webdav://` /
  `webdavs://`, Basic auth, MKCOL, streamed PUT, GET/Range, streamed download,
  DELETE, recursive PROPFIND listing; `WEBDAV_USER`/`WEBDAV_PASSWORD` env
  fallback) wired into cloud-store/profiles, encrypted settings, backup upload
  + BitLocker sidecar, restore-from-cloud, compact, prune, `store` CLI,
  dashboard upload-to-cloud, `verify-webdav`, Settings WebDAV section and
  hints in all 11 catalogs. Tests `webdav.test.ts` (6, local mock DAV server)
  + `cloud-providers.test.ts` (3) + updated `backup-engine.test.ts`; targeted
  6 files / 73 passed, `npm run verify` and all PR #30 checks green.
- `v1.18.1` released (release commit `61431ea`, annotated tag `v1.18.1`):
  11 assets published to the GitHub release - Windows NSIS/portable/ZIP,
  `latest.yml`, blockmap (unsigned local build), Linux AppImage/deb and
  `latest-linux.yml`, amd64 and arm64 rescue ISOs and `OPBS-Rescue-SHA256SUMS`
  (checksums match asset digests); CI and verify on the release commit green;
  `release-linux` green after rerunning the known QEMU/OVMF Secure Boot flake.
  Patch release fixing browsing/restoring fresh Macrium Reflect 7/8 split sets
  whose final part is metadata/index-only (`metaOff=0`, issue #17, PR #29); no
  other feature changes, builds unsigned. Note: `gh release upload` turned
  spaces in the Windows names into dots, so the three space-bearing assets
  were renamed via the releases/assets API to `OPBS-Setup-1.18.1.exe`,
  `OPBS-Setup-1.18.1.exe.blockmap` and `OPBS-1.18.1.exe`; for future releases
  upload with hyphenated filenames or rename immediately. Windows was built
  with `--publish never` and uploaded to the release `release-linux` created,
  avoiding the v1.18.0 duplicate-release race.
- Issue #17 fresh 126-part split set (PR #29, `fc695e8`, after `v1.18.0`):
  Macrium can put the footer/index in a metadata-only final part (reporter
  probe: part 125 len 207,332,437, trailer magic valid, `metaOff=0`), which
  `readMacriumV7Image` rejected with "Invalid .mrimg metadata offset".
  Validation now accepts `metaOff >= 0`; new synthetic index-only-final-part
  fixture covers full parse, opening from last part, summary and block
  routing. Targeted Macrium suites 30 passed / 2 skipped; `npm run verify`
  and all PR #29 checks green. Reply posted on issue #17; released in
  `v1.18.1`; pending reporter retest.
- Winget manifests updated to `1.18.0` (PR #28, `40c3402`): installer URL,
  SHA-256 matching the published release asset digest, release date
  2026-12-26, stable ProductCode; `winget/README.md` validates a temp folder
  of the three YAMLs because `winget validate --manifest winget` rejects the
  repo README. `winget validate` passed. Upstream new-package PR:
  https://github.com/microsoft/winget-pkgs/pull/518334 (`New package:
  RHITCS.OPBS version 1.18.0`, fork branch `bobeire:rhitcs-opbs-1.18.0`) -
  all winget-pkgs validation checks passed (`Validation-Completed`,
  `Azure-Pipeline-Passed`, `New-Package`), awaiting winget-pkgs maintainer
  merge (earlier PRs #452913 and #477099 were closed unmerged, so the
  package is not in winget-pkgs yet).
- `v1.18.0` released (release commit `9cb7821`, annotated tag `v1.18.0`):
  11 assets published to the GitHub release - Windows NSIS/portable/ZIP,
  `latest.yml` and blockmap (unsigned local build), Linux AppImage/deb and
  `latest-linux.yml` (tag workflow `release-linux`), amd64 and arm64 rescue
  ISOs and `OPBS-Rescue-SHA256SUMS`; CI and verify on the release commit green.
  Bundles app-aware backup controls in the desktop GUI (PR #25), ReDeploy
  Phase 4 hardware-adaptation GUI/WinPE prompts/`OPBS-Drivers` media folder
  (PR #26), and browse image-handle cleanup on quit plus bounded split-set
  descriptor cache (PR #27), plus the `1.18.0` version bump; builds remain
  unsigned. Publishing note: electron-builder's parallel Windows publish
  raced `release-linux` and created a duplicate GitHub release for the tag
  (Linux `softprops/action-gh-release` failed with `tag_name already_exists`);
  fixed by keeping release id 498823469, uploading the blockmap there, deleting
  the duplicate, and rerunning the failed Linux jobs. For the next release,
  avoid two release creators racing (e.g. run Windows `--publish never` and
  upload assets to the release `release-linux` creates, or delete/merge any
  duplicate before rerunning Linux).
- `v1.17.0` released (commit `f230079`, annotated tag `v1.17.0`): Windows
  NSIS/portable, Linux AppImage/deb, amd64 and arm64 rescue ISOs and SHA-256
  sums published to the GitHub release; `release-linux` tag workflow green.
  Bundles Fleet M1-M4
  (50-500 machine state, separate machine/admin tokens, optional HTTPS, data
  lock, `fleet inspect`, restore assignments, groups/targeting/rollout,
  dashboard filters, 500-machine soak), Linux rescue fixes (RTC-skew expiry
  fix, systemd-networkd/resolved networking, arm64 rescue ISO workflow,
  IPv4 default-route wait) and amd64/arm64 rescue ISOs, ReDeploy Phases 1-3,
  one-click VM disk conversion, and app-aware backups Phases A/B/C1/C2/C3
  (local `snapshotHooks`, built-in PostgreSQL/MySQL/SQLite `snapshotAdapter`s,
  consistency provenance, database footprint detection, restore/drill
  provenance, multi-volume recovery drills and restore runbooks), plus the
  `1.17.0` version bump.
- Renderer i18n extraction complete (one area per commit).
- Main-process i18n extraction complete (`0d9d7f3`): separate
  `src/main/i18n/` catalog because `tsconfig.main.json` pins `rootDir`.
- Durable workflow files: `AGENTS.md`, `docs/status.md`,
  `scripts/check-i18n-keys.mjs`, `opencode.jsonc`, `npm run verify`.
- Issue #13 fix (`bef55f3`): backup jobs with a negative `partitionIndex`
  (the v1.3.0 "Partition -1" unallocated-space entry) are rejected before any
  I/O, and `encodeBlockIndexEntry` names the cause instead of a bare
  `RangeError`. Regression tests cover the job guard, the encoder, and the
  disk-enumerator filter.
- Logs UX (`e1b2d36`): the Logs page shows the log directory and offers
  Open folder / Save log, backed by `get-log-dir`, `open-log-folder` and
  `save-log-file` IPC. Save copies the whole log, not just the displayed 2000
  lines.
- Issue #12 hardening (`09c40c3`): browse sessions are capped at one parsed
  filesystem (`BrowseSessionCache`), because an NTFS session holds the whole
  MFT; heap/rss are logged on browse open/close for future reports.
- Cancel/launch race and crash visibility (`70c458e`): a job cancelled before
  elevation no longer prompts for UAC or spawns a no-op helper, and renderer /
  child process deaths plus unresponsive windows are now logged.
- Explorer drive menu (`8dff05c`): while an image is mounted, the drive context
  menu offers "Unmount OPBS image drive" (plain registry verb, no shell
  extension); `--unmount-drive` is routed to the running app and checked
  against the real mounts.
- Email notifications (`e853d78`): SMTP settings under Settings ->
  Notifications with a test button; email follows the success/failure toggles
  alongside toasts and the webhook; the SMTP password is encrypted at rest.
  `nodemailer` is the only new dependency.
- Version bumped to `1.3.1` (`eff95e9`) and then `1.4.0` for the release that
  includes the two features above.
- Issue #14 fix (`9596e8f`): disk model/serial are compared in the same
  27-character form the image header stores, in the incremental-base check,
  automatic base selection and the same-disk restore guard.
- Released `1.4.1` (`bdc9592`) with the #14 fix.
- Released `1.5.0` (German UI) and `1.6.0` (`128280e`: Spanish UI, pipelined
  capture writes, parity built during capture, Helper-task fix).
- Reporter (kelper/Martin) confirmed 1.4.1 fixed their restore crash; no code
  change was made for it beyond the 1.4.1 hardening.
- German translation complete (`1a42d6b`…`a37b8a1`): `de` added to both
  language models, the full main-process catalog (72/72), all 1860 renderer
  keys, a language-picker option, and catalog tests that check key coverage,
  `{placeholder}` parity and non-empty values. `AGENTS.md` now allows
  reviewed translations to ship; English remains the base and fallback.
- Spanish (`ad43abb`…`0771e21`), Simplified Chinese (`52523f6`…`911c222`) and
  French (`ad43abb`…`4fdcc95`) translations complete, each with the full
  native catalog and every renderer key.
- CI workflow (`.github/workflows/verify.yml`) and `CONTRIBUTING.md`
  (`a2b343f`); winget manifests updated to `1.6.0` (`5813eb4`).
- Japanese (`421c0fe`…`b6c0904`) and Polish (`24cf504`…`937a0fb`) translations
  complete, each with the full native catalog and every renderer key.
- Parity/ENOSPC fix (`1879234`): a sidecar failure is a warning on a successful
  backup, the sidecar stops before the FAT32 4 GB limit, and rollover no
  longer aborts it.
- MFT diagnostics (`479716e`): a browse failure now logs the first parse
  failure with magic bytes and an all-zero flag (issue #15).
- Linux rescue media design (`docs/linux-rescue.md`, ROADMAP "Planned") and
  Phase 0 payload proof: `bin/opbs` Linux CLI launcher; Linux
  `DiskEnumerator.isDiskBlank` (lsblk snapshot) and `RestoreEngine` target
  `diskDevicePath` resolution so a blank disk gets a fresh partition table;
  `scripts/linux-rescue/` (payload staging, synthetic `.opbs` fixture, QEMU
  guest bare-disk restore smoke test); CI job `linux-rescue-payload`.
- Linux rescue media Phase 1: `scripts/linux-rescue/build-iso.sh` +
  `docker-build-iso.sh` assemble a console-only Debian trixie live ISO
  (debootstrap + live-boot + payload + `opbs-rescue` autostart service +
  squashfs + grub-mkrescue hybrid BIOS/UEFI); `qemu-iso-smoke.sh` boots it
  under QEMU/OVMF and verifies a staged restore from an ext4 media disk;
  CI job `linux-rescue-iso`, release job `rescue-iso` publishing
  `OPBS-Rescue-<version>-amd64.iso` + `OPBS-Rescue-SHA256SUMS`. Unsigned
  GRUB (Secure Boot off). CI green 2026-12-21: ISO 289 MB, QEMU/OVMF UEFI
  boot on KVM, `OPBS-RESCUE: firmware=efi`, staged config on `/dev/vdb`,
  `OPBS-RESCUE-OK`, MBR + 32768 restored bytes verified at offset 122683392.
- Linux rescue media Phase 2 (rescue UX): `opbs-rescue` interactive console
  menu on `/dev/console` (systemd service with `TTYPath=/dev/console`,
  `getty.target` masked): guided restore wizard (`opbs wizard --restore`,
  Linux mounted-media scan in `scanDrivesForImages`), staged restore,
  read-only check, shell, save logs to a drive, reboot/shutdown; Linux
  `system-power` commands (`systemctl --no-block`, `poweroff/reboot -f`
  fallback); QEMU serial menu smoke (`qemu-iso-smoke.sh --menu`,
  `qemu-menu-driver.py`) in CI. CI green 2026-12-21: the menu smoke restored
  the fixture through `wizard --restore` (MBR + 32768 bytes at offset
  122683392), ran check + shell round-trip, saved logs to `/dev/vdb` (host
  read `/OPBS-logs/<ts>/rescue.log` with debugfs) and shut down; staged
  auto-restore smoke still green.
- Linux BitLocker unlock port: `utils/bitlocker-linux.ts` (lsblk detection,
  `cryptsetup bitlkDump` protector parsing, unlock via `cryptsetup open --type
  bitlk --key-file=-` with the recovery password on stdin, `cryptsetup close`,
  mapper path helpers); `opbs bitlocker status|unlock|lock` CLI command; rescue
  menu `[4] Unlock a BitLocker volume` mounts the decrypted volume read-only
  under `/run/opbs-media/opbs-blk-*`; backup path maps unlocked BitLocker
  partitions to `/dev/mapper/opbs-blk-*` and refuses unmapped ones; ISO
  installs `cryptsetup-bin` and loads `dm_mod`/`dm_crypt`. Desktop GUI Disk
  Tools and `.bitlocker.json` capture stay Windows-only. CI green 2026-12-21
  (all 5 jobs): ISO installs cryptsetup-bin 2:2.7.5 + dmsetup, Linux CLI smoke
  runs `opbs bitlocker status`, menu smoke drives the BitLocker entry (no
  volumes attached). Real BitLocker volume/VHD unlock still to test.
- Linux rescue media Secure Boot signing: ISO assembled with xorriso; UEFI
  chain = Debian signed shim (`shimx64.efi.signed` as BOOTX64.EFI) + signed
  removable GRUB (`gcdx64.efi.signed` as grubx64.efi) + Debian signed kernel,
  locating the medium via `/.disk/info` -> `/boot/grub/grub.cfg`; BIOS boot =
  isolinux; rescue script reports `secureboot=1/0/unknown` from efivars.
  `qemu-iso-smoke.sh` gains `--secure-boot` (OVMF CODE/VARS 4M.ms, q35+smm,
  pflash secure; asserts `secureboot=1`) and `--bios` (SeaBIOS; asserts
  `firmware=bios`). Linux disk enumeration now skips `/dev/fdN` floppy devices
  (QEMU/SeaBIOS exposed a 4 KiB fd0 as disk 0). CI green 2026-12-21
  (50824847197): UEFI, UEFI Secure Boot, BIOS restore smokes and menu smoke
  all pass. Real-hardware Secure Boot/BIOS boot check still pending.
- Issue #15 Macrium v7 large-gap sections (`5f8929f`): the reporter's
  diagnostic showed 4 markers/sections with section 1 having 33,127 bytes of
  slack after its records; the parser's 4,096-byte slack limit dropped it (the
  missing E: partition). `scanV7MarkerSections()` now accepts larger gaps when
  the first records look real (stored offsets < metaOff, non-decreasing), with
  regression tests in `mrimg-v7-sections.test.ts`. Released in v1.16.4.
- Hardware validation of the rescue media (2026-12-21, HP Z4 G4 + USB):
  BitLocker unlock via `cryptsetup bitlk` with the recovery password, the
  decrypted volume mounted read-only, and the restore wizard found the image
  on it. A restore from a corrupted image copy failed correctly with a
  compressed-data CRC mismatch at 97%; the `verify` probe then showed a
  garbage index count, confirming the copy is damaged, not the parser.
- Damaged-image reporting (`aa4cd3d`): `readImageInfo` bounds the block-index
  count by the file size (descriptive "block index is corrupt ... damaged or
  incomplete" instead of `RangeError: Invalid array length`); `verifyImage`
  returns it as a FAILED result; `verify` prints `FAILED: <reason>`. The
  restore marker no longer writes to a Windows `C:` path on Linux. Released
  in v1.16.5.
- Rescue console selection (`c41ab75`): GRUB/isolinux offer "serial /
  headless" (default) and "screen + keyboard" entries - the last `console=`
  parameter owns `/dev/console` - and the serial entry mirrors output to
  tty0. Boots with `quiet nouveau.modeset=0`; every mount in `opbs-rescue`
  is bounded by `timeout`. Released in v1.16.5.
- v1.16.7 fixes (released): kept-table mismatch warning before writing
  (`fc5bb98`, restored NTFS under an old exFAT table showed as RAW); rescue
  scan skips `opbs-blk-*` mapper and retries NTFS with `ntfs3` (`cd315b0`);
  `Save logs` prefers vfat/exfat/ntfs over ext4 so logs are readable from
  Windows (`a6d18a5`); VHD/VHDX restoration (`b70410f`): refuse >4 GiB virtual
  disks on FAT32 up front (dynamic VHDX stopped at 4 GiB - 28 MiB and the disk
  dropped with error 1167), detach on discovery failure, recover stale
  attachments, poll physical-path, retry transient attach errors, detach
  not-ready on already detached disk counts as done, 1167 hint, non-elevated
  filesystem-detection fallback; image v3 preserves boot identity (`f7ffa29`):
  partition entries carry source GPT disk GUID + unique partition GUID (or MBR
  signature), restore/clone preserve them and reject duplicates, native GPT
  builder stops writing disk GUID/partition number into the unique GUID field,
  old images get distinct derived GUIDs plus a BCD-refresh warning. Fixes
  restored Windows 10 VHDX failing before the kernel (no BugCheck/minidump).
- v1.16.6 rescue hardware validation (HP Z4 G4): UEFI Secure Boot on and off
  (`secureboot=1/0`), BitLocker unlock + decrypted mount, encrypted restore
  OK (20.1 GB), menu and Save logs worked.
- v1.16.8 Linux ISO-to-USB writer (`16ac603`): Linux Recovery Media GUI page
  (`LinuxMediaView.tsx`) writes an existing OPBS Rescue ISO to a whole USB disk
  after a destructive-erase confirmation through the pkexec helper
  (`media-write-job.ts`, new `media-write` job type); CLI `media create --iso
  <OPBS-Rescue-amd64.iso> --usb <device> --yes`. Shared `utils/linux-media-write.ts`
  lists USB/removable disks via `lsblk` and guards against internal/non-USB
  disks, partitions, read-only and undersized drives, swap, protected paths
  (system mounts, home, cwd, source ISO) and non-removable mount roots;
  auto-unmounts `/media`, `/run/media`, `/mnt`, `/run/opbs-media`, `/tmp`;
  writes raw + fsync + reads every byte back to verify. 23 unit tests in
  `test/unit/linux-media-write.test.ts` (added to Linux CI), 16 new renderer
  keys in all 11 languages. Linux disk backup added to the `docs/linux.md`
  work list.
- Released `v1.16.8` (`6008c47`): Windows NSIS/portable, Linux
  AppImage/deb, Rescue ISO and SHA-256 sums published with the release.
- Linux live disk backup (`d8ba946`): `ImagingEngine` requires explicit live
  capture on Linux (`FLAG_INCONSISTENT_CAPTURE` + warnings), reads partitions
  through physical `/dev/sdX` offsets, maps unlocked BitLocker volumes to
  `/dev/mapper/opbs-blk-*` and refuses locked ones, adds Linux GUI Backup
  wizard flow, `wizard --backup --destination <path>`, rescue menu
  `[5] Back up this machine` (mounts the destination read-write for the run),
  and QEMU menu backup smoke coverage plus Linux tests (`linux-backup`,
  `backup-engine`, `job-runner`, `restore-wizard`).
- Issue #17 Macrium Reflect 7/8 v7 split-image routing (`836078f`): opens the
  last part's footer for a `-00-NN` set, accepts the four path-marked index
  sections (marker parts 0, 39, 40, 124; counts 1,600 / 3,276,800 / 12,544 /
  3,618,420), ignores packed part-path list decoys, routes 30-byte records by
  their 16-bit part number to local offsets, resolves record 0's overlapped
  count/file-number bytes from record 1 / marker, and reports missing parts
  clearly. Synthetic 3-part fixture and existing Macrium suites pass.
- `v1.16.9` release includes Linux live crash-consistent disk backup
  (`d8ba946`), Macrium v7 split-image routing (`836078f`), and the `1.16.9`
  version bump.
- Linux rescue enhancements pushed to `main` after `v1.16.9`: optional exFAT
  data partition on the rescue USB (`ca6c76c`, CLI `--data-partition`, GUI,
  GPT edit preserving MBR/ISO + backup GPT), arm64 rescue ISO (`a55b692`,
  Debian signed arm64 shim/GRUB, `ttyAMA0`, native `ubuntu-24.04-arm` CI
  smoke, release workflow amd64+arm64), host fuse3 SONAME `.so.3` carried
  into trixie rootfs (`c566a65`). Not in a release yet.
- One-click VM disk conversion, committed as `0402be4` (pushed to `main`):
  `src/main/imaging/vm-disk.ts`
  planner (`defaultVmDiskOutputPath`, `planVmDiskConversion`) restores all
  image partitions into a fresh auto-sized GPT/MBR VM disk with ESP typing,
  encrypted-image passphrase check, explicit size/type/overwrite validation and
  FAT32/large-file host checks. CLI `vm-disk <image> [output.vhdx] [--type
  dynamic|fixed] [--size-gb N] [--overwrite] [--elevated] [--threads N]
  [--priority ...] [--json]`. `RestoreJobConfig.vmDiskConvert` + helper
  `restore-vhd-job.ts` create/attach a sibling temp disk, restore into it,
  detach, and move it to the final path only after success (replacing an
  existing output only then; failure/cancel removes temp and preserves existing
  file; move failure reports the leftover temp path). Electron IPC
  `convert-vm-disk` shows save dialog, runs through `RestoreManager`,
  notifies, and returns `vmDisk` metadata; Dashboard selected-backup button
  **Convert to VM disk** (Windows-only), passphrase modal for encrypted images,
  restore progress + cancel. All 11 renderer + 11 main catalogs updated.
  Unit tests: `vm-disk.test.ts` (8) and `restore-vhd-job.test.ts` (5) for
  planner, temp naming/replace and atomic helper flows. Real VM boot validation
  pending.
- Fleet middle target (50–500 machines) documented in
  `docs/fleet-middle-target.md`; M1 scalable state, committed as `979de87`
  (pushed to `main`):
  `fleet serve` now writes one atomic JSON file per machine under
  `<dataDir>/machines/<sha256-prefix>.json` per check-in (O(1), path-safe
  hashed names), imports legacy `checkins.json` for migration with
  per-machine override and skips corrupt shards; legacy `checkins.json` is
  rewritten as a snapshot only on graceful shutdown. Check-in alert evaluation
  uses the in-memory store; sweep/public `runAlerts()` reload from disk; alert
  markers persist per machine. CLI output names `machines/`. New
  `fleet-scale.test.ts` (4 tests: 200-machine run in 50-connection batches +
  restart, legacy hydration/no whole-file rewrite, path-separator machineIds,
  corrupt shard/legacy tolerance).
- Fleet middle-target M2 operator/security baseline, committed as `979de87`:
  separate machine (`server-token.txt`) and admin (`admin-token.txt`) tokens
  (CLI `fleet serve` generates/loads both; checkin/policy pull/action claim
  use machine token; policy push/action queue/list use admin token;
  `GET /api/policy` accepts either; library default adminToken=token for
  compatibility; CLI `--admin-token`/`--admin-token-file` /
  `OPBS_FLEET_ADMIN_TOKEN` with `--token` fallback). Optional direct HTTPS
  (`--tls-cert`/`--tls-key`; `https.createServer`, `server.url` https),
  exclusive `<dataDir>/server.lock` with live-pid refusal and dead/corrupt lock
  reclaim, `fleet inspect [--data] [--json]` diagnostics (machine shards/bytes,
  policies, queued actions, snapshot, lock, token files), documented
  stop-copy-restart backup procedure. New `fleet-security.test.ts` (6 tests:
  token separation, library compat, token files, lock/reclaim, HTTPS
  round-trip, inspect report). CLI help updated for
  serve/policy push/action/inspect.
- Fleet middle-target M3 restore assignments/boot-media flow, committed as
  `979de87`:
  `fleet/restore-assignment.ts` (validated `acknowledgeDestructive` + expiry
  <=720h + one active per machine, target layout/table/verify options,
  lifecycle/status, config builder), `restore-assignments.json` store.
  Admin endpoints `POST/GET /api/restore`, `DELETE /api/restore/<id>` (admin
  token); machine endpoints `GET /api/restore/next?machineId=...` (peek),
  `POST /api/restore/claim` (atomic one-shot claim before writes),
  `POST /api/restore/report` (completed/failed result). CLI
  `fleet restore assign|list|revoke|fetch|run`; `run` resolves settings/flags
  (relative tokenFile next to settings), peeks, builds config and preflights
  via existing RestoreEngine (cloud staging included), prints plan, requires
  `Type RESTORE` or `--yes`, claims, restores (`--elevated` in-process
  dispatch), reports; `--dry-run`/`--config-out`; optional passphrase stored
  in restricted server state (warned). WinPE media
  `--fleet-restore-config` stages `OPBS-fleet-restore.json` + example and
  `restore.cmd` runs `fleet restore run --settings ... --elevated --yes`;
  Linux rescue script detects/auto-runs it (`--yes --elevated`, poweroff on
  success, static OPBS-restore.json priority). `docs/fleet-middle-target.md`
  updated with workflow + external PXE/iPXE/UEFI HTTP glue. New
  `fleet-restore-assignment.test.ts` (now 9 tests: validation/lifecycle/config
  mapping, admin+machine token separation, create/peek/claim/report, expiry,
  failure, CLI fetch/dry-run, skewed-local-clock fetch/dry-run) +
  winpe-media fleet staging tests (52 total).
- Fleet middle-target M4 site operations, committed as `979de87`:
  `FleetCheckin.groups` optional labels (max 32 unique <=64 chars) from
  `fleet checkin --group`/settings `groups`/`fleet report --group`, normalized
  in `buildFleetReport`; `aggregateFleet` adds per-machine `groups` and
  `groupSummary` status counts. `validateBackupPolicy` validates optional
  `fleetTarget {groups?, machines?}` (case-insensitive OR; machines matches
  machineId or hostname) and `fleetRollout {percent 0-100}`; `policy.ts`
  provides `policyRolloutBucket` (sha256 policy:name modulo 100),
  `policyAppliesToMachine`, `stripPolicyTargeting`; `applyPolicies` accepts
  `identity` and filters per-machine, removing previously applied policies
  that stop matching, and strips targeting metadata from local config/hash;
  `fleet checkin --auto-apply` and `fleet policy apply --machine-id/--group`
  pass identity. `fleet action ... --group <name>` expands group members via
  `/api/fleet` and queues per machine (existing `--machine *` broadcast
  kept). Embedded dashboard `dashboard.ts` gains search box, status/group
  filters, Groups column, per-group summary chips and shown count. New
  `fleet-targeting.test.ts` (8 tests) + 500-machine soak in
  `fleet-scale.test.ts` (10 batches of 50, 5 groups). Docs/ROADMAP updated.
- Fleet restore end-to-end validation, PR #18 (squash-merged on top of
  `624072f`):
  - WinPE ISO built from current `dist` with fleet settings/token staged,
    booted in VirtualBox VMs under BIOS and UEFI: guest auto-ran `fleet
    restore run`, claimed the assignment, restored 32768 bytes / 1 target,
    reported completed; host confirmed server `claimCount=1` and byte-identical
    target VDI raw region at the fixture offset in both modes. The WinPE VM
    RTC was 8 h ahead of the server, exposing a bug where CLI fetch/run
    rejected the still-active server assignment as locally expired; fixed by
    trusting `/api/restore/next` + atomic server claim (regression test added).
  - Linux rescue Debian live rootfs now enables `systemd-networkd` DHCP on
    wired Ethernet (`en*`/`eth*`) + `systemd-resolved` with the resolved stub
    `/etc/resolv.conf`, so fleet/cloud restores have networking from boot.
  - `qemu-iso-smoke.sh --fleet` starts a host fleet server on an ephemeral
    port, stages `OPBS-fleet-restore.json` + token (no static config) on the
    media disk, boots QEMU with user networking, and verifies the guest
    claim/report, server completion log and restored target bytes. Wired into
    `verify.yml` and `release-linux.yml`.
  - GitHub `verify` and `CI` both passed on PR #18: new Linux rescue fleet
    smoke (QEMU/OVMF UEFI, KVM), existing UEFI / UEFI Secure Boot / BIOS /
    interactive-menu / Linux payload / arm64 static smokes, and all gates.
  - Still pending: physical hardware (real NIC/storage/USB/PXE) and real-agent
    soak. (Arm64 fleet-mode smoke landed next in PR #19.)
- Fleet arm64 rescue validation, PR #19 (squash-merged on top of `34feffa`):
  - `opbs-rescue` waits up to 30 s for an IPv4 default route before the Linux
    fleet auto-run so slow DHCP cannot race the first fetch; static
    `OPBS-restore.json` runs do not wait.
  - `verify.yml` and `release-linux.yml` arm64 jobs now run
    `qemu-iso-smoke.sh --arch arm64 --fleet` after the static smoke. GitHub
    `verify` and `CI` both passed on PR #19: native arm64 runner built the
    Debian live ISO, QEMU/AAVMF UEFI (TCG) arm64 static smoke passed (~2m20s
    guest run) and fleet smoke passed (~2m26s) with guest claim/report, server
    completion log, and 32768 target bytes verified at offset 122683392.
  - Remaining: physical-hardware boot/restore validation and real-agent soak.
- Application-aware backup Phase A + plan, PR #20 (squash-merged on top of
  `a260faa`):
  - `docs/app-aware-backup.md` documents the problem (VSS writers only cover
    VSS-aware apps), Phase A local hooks, database protocol notes
    (PostgreSQL same-session `pg_backup_start`/`pg_backup_stop`, MySQL/MariaDB
    same-session `LOCK INSTANCE FOR BACKUP`, SQLite online backup/WAL),
    security/fleet boundary, and Phases B (built-in adapters) and C
    (detection/reporting/recovery). ROADMAP has the phased entry with Phase A
    checked.
  - Local-only `snapshotHooks` in backup job configs: `pre`/`post` (both
    required), absolute `command` + verbatim `args` (no shell), optional
    absolute `cwd`, `timeoutSeconds` integer 1-600 (default 30), and
    `onPostFailure: fail|warn` (default fail). Validated in
    `ImagingEngine.buildJob` and again in the helper before any image I/O.
  - Lifecycle: Windows snapshotted jobs run `pre -> VSS snapshot -> post ->
    capture reads shadow copy` (released immediately after freeze); Linux live
    captures / skipSnapshot / live fallback run `pre -> live reads -> post`.
    Pre failure aborts before snapshot/capture and skips post; snapshot/capture
    failure still runs post to release the app; post failure fails the job by
    default and warns that the app may still be quiesced (`warn` keeps the
    backup with that warning). `JobResult.snapshotHooks` records
    completed/failed/skipped; post runs at most once after a successful pre.
    Timeouts kill the hook (POSIX process group); stdout/stderr capped at 8 KiB
    in errors; hooks receive `OPBS_HOOK_PHASE` and `OPBS_IMAGE_PATH`.
  - `validateBackupPolicy` rejects `snapshotHooks` (local-only; fleet policies
    cannot deliver arbitrary commands). CLI backup help mentions the field.
  - Tests: `snapshot-hooks.test.ts` (15: validation matrix, fleet rejection,
    real child-process success/non-zero/timeout/ENOENT, Windows snapshot
    ordering, Linux live-capture ordering, pre-fail abort/no post,
    snapshot-failure release, post fail default, post fail warn, Linux
    capture-failure release, malformed hooks rejected before I/O) +
    `backup-engine.test.ts` buildJob validation/propagation test.
    `npm run verify` passes and GitHub `verify`/`CI` passed on PR #20.
    Real live-VSS/VM hook validation and PostgreSQL/MySQL/SQLite integration
    tests remain for Phase B.
- Application-aware backup Phase B built-in adapters, PR #21 (squash-merged on
  top of `61f18e3`):
  - New `src/main/imaging/snapshot-adapters.ts`: local-only `snapshotAdapter`
    (`postgresql` | `mysql` | `sqlite`), mutually exclusive with
    `snapshotHooks`; closed validation schema; common `timeoutSeconds` 1-600
    default 60 and `onReleaseFailure: fail|warn`; passwords only via absolute
    `connection.passwordFile` (never inline/policy), optional `ssl.caFile` +
    `rejectUnauthorized`.
  - PostgreSQL keeps one `pg` connection across `pg_backup_start(label,true)`
    and `SELECT * FROM pg_backup_stop()` (or legacy
    `pg_start_backup`/`pg_stop_backup`). MySQL/MariaDB keeps one `mysql2`
    connection across `LOCK INSTANCE FOR BACKUP`/`UNLOCK INSTANCE` or
    `FLUSH TABLES WITH READ LOCK`/`UNLOCK TABLES`. SQLite uses Node 22.5+
    `node:sqlite` (`DatabaseSync`; Electron 45 has Node 24): sorted databases,
    `PRAGMA busy_timeout`, `BEGIN IMMEDIATE`, `ROLLBACK` + close on release.
    SQLite blocks writers, allows readers while held, rolls back earlier locks
    on start failure, and rejects missing/directory paths without creating
    files.
  - Shared capture guard in `job-runner.ts` for hooks and adapters:
    start -> snapshot -> release (Windows), start -> live reads -> release
    (Linux/skipSnapshot/fallback); start failure aborts before snapshot/capture
    and skips release; snapshot/capture failure still releases; release
    failure fails the job by default or warns with `onReleaseFailure:"warn"`.
    `JobResult.snapshotAdapter` records `{type, pre, post}` outcomes.
    `validateBackupPolicy` rejects `snapshotAdapter`. `pg` and `mysql2` are
    runtime dependencies loaded lazily so WinPE/Linux rescue restore payloads
    still load without them; SQLite needs `node:sqlite`.
  - Tests: `snapshot-adapters.test.ts` (21 total: validation matrix for all
    three adapters + fleet rejection, real SQLite tests, job-runner adapter
    lifecycle/failure tests with fake factory, and 5 optional real
    PostgreSQL/MySQL integration tests via `OPBS_TEST_PG_URL`/
    `OPBS_TEST_MYSQL_URL`) + `backup-engine.test.ts` adapter validation/
    propagation/mutual-exclusion test. Local `npm run verify` passes; 205
    affected tests pass with 6 skipped (5 DB integration tests when env is
    unset + 1 pre-existing).
  - CI: new `verify.yml` `app-adapters` job passed on PR #21 against real
    `postgres:16` and `mysql:8.0` service containers plus SQLite on Node 24:
    PG backup-mode start/stop roundtrip with independent client and second
    cycle; PG wrong-password error does not echo password; MySQL both lock
    modes roundtrip and `flush-read-lock` blocks another session's write until
    release. Full `CI` and `verify` green on PR #21.
  - Still pending: multi-volume DB restore/recovery drills, production/hardware
    validation, Phase C2/C3 detection and restore runbooks.
- Application-aware backup Phase C1 consistency provenance, PR #22
  (squash-merged on top of `c70f264`):
  - New `src/main/backup/consistency.ts`: `BackupConsistency` (`mode`:
    `vss-writers` | `vss-crash` | `local-hooks` | `snapshot-adapter` |
    `mixed` | `live-crash`, optional `adapter` only for `snapshot-adapter`,
    non-negative `snapshottedPartitions`/`livePartitions` counts), validation
    and `formatBackupConsistency` (`snapshot-adapter:<type>`, `(N live)`).
  - `job-runner.ts` derives `JobResult.consistency` after capture: guard
    modes when hooks/adapters pre completed; VSS writer/crash when all
    partitions frozen by VSS; `mixed` when some snapshotted + some live with
    no guard; `live-crash` when none frozen. Hook/adapter pre/post outcomes
    remain in `snapshotHooks`/`snapshotAdapter`. Reporting only - no status,
    alert, warning, or policy changes.
  - `backup-analytics.ts` persists optional `consistency` per entry
    (`opbs-analytics.json`; old entries remain valid). `buildFleetReport`
    copies the newest valid entry to optional `lastBackupConsistency` (legacy
    or malformed -> null); `fleet/schema.ts` validates it when present (older
    agents/check-ins without it accepted). Dashboard adds a **Consistency**
    column (label + live count suffix + partition-count tooltip + good/sub/
    warn colours); `fleet status` appends `, consistency <label>` when present.
  - Tests: new `backup-consistency.test.ts` (9: validation, labels,
    check-in valid/optional/null/invalid, analytics + fleet report mapping +
    legacy null, dashboard markup, job-runner `vss-writers`, `vss-crash`,
    `mixed`, `live-crash`) plus `local-hooks`/`snapshot-adapter` provenance
    assertions with counts in hook/adapter tests. Local `npm run verify`
    passes; 181 affected tests pass with 5 optional PG/MySQL tests skipped.
    PR #22 `CI` and `verify` (including `app-adapters`) green.
  - Still pending: C2 database footprint detection, C3 restore drills/
    runbooks, manual dashboard/`fleet status` check with mixed legacy/new
    agents.
- Application-aware backup Phase C2 database footprint detection, PR #23
  (squash-merged on top of `b8f094e`):
  - New `src/main/backup/database-footprints.ts` detects PostgreSQL
    (`PG_VERSION`/`pg_wal`), MySQL/MariaDB (`ibdata*`/`ib_logfile*`/
    `mysql.ibd`) and SQLite (`*.sqlite`/`*.sqlite3`, header-validated `.db`,
    `-wal` sidecars without double-counting the main DB) through bounded
    common-path probes (1,200 dirs / 12,000 entries / depth 6 / 32 footprints;
    skip `node_modules`, `.git`, `WinSxS`, etc.) and an opt-in `"image"` scan
    of the final image chain's NTFS MFT (current job key for encrypted full
    images; encrypted incremental chains skip with a note; non-NTFS skipped).
  - `databaseScan: "off" | "common" | "image"` (default `common`) validated in
    `backup-engine.ts`/`job-runner.ts` and accepted by `validateBackupPolicy`;
    `ImagingJob.databaseScan` propagates it. `lsblk` mountpoints now carried on
    partitions; Linux probes map mount-aware (`/`, `/home`, `/var`, other
    mounted roots) while Windows probes read the active VSS snapshot device
    (else drive letter). Runs after a successful capture only when no
    hook/adapter pre-guard completed; best-effort warnings never fail the
    backup.
  - Output: `JobResult.databaseFootprints` (`kind`/`source`/`evidence`) plus
    warnings that say the image is only crash-consistent for that database,
    may need crash recovery, is **not unusable**, and point to local
    `snapshotHooks`/`snapshotAdapter` (or native DB backups); optional
    analytics `databaseFootprints`; optional check-in
    `lastBackupFootprints` (newest valid non-empty entry else null);
    dashboard Consistency column suffix `· DB: kinds` with warning colour and
    tooltip; `fleet status` appends `, database footprints <kinds> (<count>)`.
    Reporting only - no status/alert/policy-enforcement change.
  - Docs: `docs/app-aware-backup.md` Phase C2 section + validation checklist;
    `ROADMAP.md` C2 checked. Tests: new `database-footprints.test.ts` (15:
    markers incl. `-wal`/`ibdata2`/`pg_wal`-only, budgets/skips, Linux probe
    mapping, warning text/grouping, footprint/check-in/policy validation,
    synthetic NTFS + `.opbs` images incl. encrypted, job-runner `off`/hook
    suppression + invalid-config rejection + `"image"` custom-location scan,
    analytics/fleet/dashboard). Local `npm run verify` passed; 18 affected
    suites 235 passed / 5 skipped; `job-runner.test.ts` 76 passed / 1 skipped.
    PR #23 `verify`, `CI` (including `app-adapters` with real PG16/MySQL8 and
    both rescue ISO jobs) all green.
  - Still pending: C3 restore drills/runbooks; manual validation of probes
    against real Windows VSS snapshots and Linux separate mounts, plus large
    encrypted incremental `"image"` chains.
- Application-aware backup Phase C3 restore drills/runbooks and restore
  provenance, PR #24 (squash-merged on top of `7d17d76`):
  - Provenance: `readImageConsistency()` reads the newest source image's
    Phase C1 provenance from `opbs-analytics.json` (validating it; missing,
    malformed or legacy entries ignored);
    `resolveRestoreSourceConsistency()` selects the newest applied delta
    (explicit `applyDeltas` array) or the resolved chain tip.
    `RestoreEngine.buildJob` sets `RestoreJob.sourceConsistency`; the helper
    copies it to `RestoreJobResult` on success and failure; CLI restore prints
    it, `drill --json`/`--json-out` includes it (with a pre-staging lookup so
    local reports keep it), scheduled drills persist it into
    `opbs-drill-history.json` (`DrillRecord.sourceConsistency`), and the
    restore wizard completion step shows *Source capture: ...* (one new key
    in all 11 renderer catalogs). Reporting only - no restore/drill behavior
    change.
  - New `docs/app-aware-restore-runbooks.md`: pre-restore checklist
    (verify/fscheck, provenance check, stop service, restore all data+WAL/
    redo+tablespace volumes from the same chain), PostgreSQL runbook
    (non-exclusive `pg_backup_start/stop`, stale `postmaster.pid` removal,
    stale `backup_label`/`tablespace_map` handling, WAL replay, PITR caveat),
    MySQL/MariaDB runbook (`innodb_log_group_home_dir` / `#innodb_redo` /
    `ib_logfile*`, stale pid cleanup, automatic InnoDB recovery, MyISAM repair,
    forced-recovery warning), SQLite runbook (`-wal` restore, stale `-shm`
    rebuild, integrity check/checkpoint), native-PITR recommendation and fleet
    boundary (hooks/adapters stay local-only; check-ins report provenance/
    outcomes only).
  - Tests: new `test/unit/app-aware-recovery.test.ts` (4 provenance tests:
    analytics lookup/legacy/malformed, delta/full resolution, buildJob ->
    helper result success, drill-history persistence; 1 real SQLite WAL
    multi-volume test: WAL-mode DB with committed rows in `-wal` captured as
    data + WAL partitions in one real sqlite-adapter-guarded backup job,
    restored through `runRestoreJob` into separate files and reopened with
    `node:sqlite` to verify WAL replay + integrity_check; data-only negative
    control loses the uncheckpointed rows; 2 Docker-gated drills).
  - CI: new `verify.yml` `app-recovery` job runs the suite with
    `OPBS_TEST_DOCKER_DB=1` on ubuntu-latest. PostgreSQL 16 source with data
    and `POSTGRES_INITDB_WALDIR=/var/lib/pgwal` on separate host dirs, rows
    committed after `pg_backup_start(fast)`, both dirs snapshotted under the
    real PostgreSQL adapter (`pg_backup_start/stop`), restored to fresh dirs
    with stale `postmaster.pid`/any stale label removed, restored server
    verified for WAL replay; MySQL 8.0 source with data dir and
    `--innodb-log-group-home-dir=/var/lib/mysql-redo` on separate dirs,
    snapshotted under `LOCK INSTANCE FOR BACKUP`, restored to fresh dirs with
    stale pid files removed, restored server verified for InnoDB crash
    recovery of committed rows. `app-recovery` passed on PR #24 (1m26s);
    `verify`, `CI` (incl. `app-adapters`), `gates` and all Linux rescue jobs
    green.
  - Local: `npm run verify` passed; new suite 5 passed / 2 Docker-gated
    skipped; affected suites (`app-aware-recovery`, `backup-consistency`,
    `restore-engine`, `restore-wizard`, `restore-vhd-job`, `job-runner`,
    `fleet-report`, `fleet-schema`, `storage-health`, `drill-pick`,
    `drill-validation`, `scheduler-permanent-failure`) = 296 passed /
    3 skipped.
  - Still pending: production validation (multi-terabyte DBs, custom
    tablespaces/redo paths, MariaDB variants, long-running write load) and a
    real GUI run showing source provenance.
- App-aware desktop GUI, PR #25 (squash-merged on top of `acef538`):
  - New `src/renderer/lib/app-aware.ts` + `AppAwareFields.tsx` shared editor,
    wired into Backup Wizard / Schedules Advanced options and Config Builder
    Backup Advanced options: database scan (common/image/off), quiesce guard
    (none/built-in PostgreSQL-MySQL-SQLite adapter/custom pre+post hooks),
    adapter host/port/user/database/passwordFile (path only)/MySQL lock
    mode/SQLite paths/timeout/release policy, hooks command/one-arg-per-line
    args/cwd/timeout/post-failure policy, local-only hint.
  - Persisted through backup profiles, scheduled backups and unattended
    Windows task configs (`settings-manager`, `task-scheduler`, `scheduler`);
    Config Builder round-trips hand-written JSON incl. adapter protocol/
    socketPath/SSL extras. 40 new i18n keys in all 11 renderer catalogs; CSS.
  - Backup Wizard completion panel shows source consistency provenance and all
    result warnings (database footprint warnings, hook/adapter release
    failures); `startBackup` renderer typing updated.
  - Tests: `app-aware-gui.test.ts` (7) + affected suites 118 passed / 2
    skipped; `npm run verify` passed; PR #25 verify, CI (incl. app-recovery
    and app-adapters), gates and all Linux rescue jobs green.
- ReDeploy Phase 4 GUI/UX, PR #26 (squash-merged on top of `cd00549`):
  - New `src/renderer/lib/hardware-adapt.ts` + `HardwareAdaptFields.tsx`
    shared editor: driver folder/.inf pickers, unsigned-driver warning,
    boot-service repair, PnP-reset warning, bcdboot refresh with firmware/boot
    root, explicit offline Windows root, DISM timeout.
  - Restore Wizard: adaptation section only for Windows restores targeting an
    NTFS partition (not clone); passes `hardwareAdapt` to normal restore and
    after-reboot staged recovery; completion panel reports adaptation success
    (driver source count) or a separate failure with disk-restore outcome kept.
  - Config Builder: restore-tab hardware adaptation editor, `clearFreeSpace`,
    raw image-file target (`targetFile`), and backup `allowInconsistentCapture`
    / `readUnlockedVolumeNoVss`; app-aware fields came in PR #25. Audit:
    feature-level buildable options covered; advanced JSON/CLI-only fields
    remain (`targetLayout`, table GUID/type overrides, `vmDiskConvert`,
    `validateAfterWrite`, backup `sourceVirtualDisk`/`maxVolumeSize`/
    `blockSize`/`repoDir`/`repoLockDays`/`priority`).
  - WinPE restore wizard: inside WinPE + NTFS image prompts for hardware
    adaptation (default media `OPBS-Drivers` lookup / `OPBS_DRIVERS_DIR`),
    unsigned opt-in, boot-service repair, PnP reset, bcdboot refresh/firmware;
    review summary and hardwareAdapt passed to restore.
  - Staged recovery: validates `hardwareAdapt`, copies driver sources into the
    staged payload and rewrites `OPBS-restore.json` paths to
    `X:\OPBS\OPBS-Drivers\...`; media builder `media create --driver-folder`
    + Recovery Media GUI folder picker copy a validated (`.inf` recursive)
    folder to `OPBS-Drivers\` on the media, separate from `--driver` WIM
    injection; WinPE README documents `hardwareAdapt`.
  - 29 new i18n keys in all 11 catalogs, CSS, docs (`docs/redeploy.md`,
    `ROADMAP.md`, `README.md`). Tests: new `redeploy-gui.test.ts` (6),
    WinPE wizard prompt tests in `restore-wizard.test.ts`, affected suites
    8 files / 283 passed; `npm run verify` passed (renderer 1973/1973, main
    78/78, GUI click-through green); PR #26 CI green.
  - Still pending: VM/VHD DISM+registry+PnP-reset+bcdboot integration and
    hardware-change matrix, real-hardware Secure Boot on/off validation,
    packaged-build visual/WinPE ISO check with OPBS-Drivers, and broader
    CriticalDeviceDatabase work if VM testing shows a gap.
- ReDeploy-style hardware adaptation (plan in `docs/redeploy.md`),
  committed as `3afc683` (pushed to `main`): Phase 1 offline DISM driver
  injection into the
  restored Windows volume (validation, restored-volume discovery via native
  `getVolumePath` + temporary `mountvol` mapping/cleanup, running-Windows
  refusal, separate `hardwareAdapt` result/CLI exit semantics); Phase 2 INF
  `AddService` parsing + offline `SYSTEM` hive boot-service checks/report and
  opt-in verified `Start` repair (`--adapt-repair-boot-services`), opt-in PnP
  `Enum` reset with `SYSTEM` hive backup (`--adapt-reset-pnp`); Phase 3 opt-in
  bcdboot boot-file refresh (`--adapt-refresh-boot`, `--adapt-boot-firmware`,
  `--adapt-boot-root`; ESP/system partition discovery or explicit volume root,
  firmware detection, temporary boot-volume mount released with the Windows
  mount, `bcdboot /s <letter>: /f UEFI|BIOS`, BCD file verification); CLI
  preflight plan/usage updates; integration failure hook + 30 unit tests in
  `test/unit/hardware-adapt.test.ts`. VM/VHD and real-hardware validation and
  Phase 4 WinPE/GUI prompts remain.

## Verification (current)

- `npm run verify` at `0402be4` passed (typechecks, lint, build, 13 i18n/GUI
  test files = 73 tests, key coverage main 78/78, renderer 1903/1903).
- Targeted: `vm-disk.test.ts` (8) + `restore-vhd-job.test.ts` (5) = 13 tests;
  `hardware-adapt.test.ts` (30) + `restore-engine.test.ts` (78) +
  `restore-to-file.test.ts` pass together (109 tests).
- Fleet tests after M1/M2/M3/M4 + PR #18/#19: 7 existing fleet suites (144) +
  `fleet-scale` (5, incl. 500-machine soak) + `fleet-security` (6) +
  `fleet-restore-assignment` (9) + `fleet-targeting` (8) = 172 tests;
  `winpe-media.test.ts` 52 tests (including fleet settings staging/restore.cmd
  branch); 224 targeted tests together. `bash -n` passes for
  `build-iso.sh`, `qemu-iso-smoke.sh` and `opbs-rescue`. `npm run verify`
  passes on PR #18, PR #19 and PR #20 (typechecks, lint, build, i18n/GUI
  tests, key coverage); GitHub `verify` and `CI` checks passed on PR #18
  (Linux rescue fleet restore assignment smoke, amd64), PR #19 (arm64 static +
  fleet smokes) and PR #20 (Phase A hooks) with all existing rescue smokes.
- Application-aware backup Phase A: `snapshot-hooks.test.ts` (15 tests) and
  the new `backup-engine.test.ts` `buildJob` hooks test pass; affected suites
  `snapshot-hooks`, `backup-engine`, `job-runner`, `fleet-schema` and
  `fleet-targeting` = 189 passed / 1 skipped before the PR.
- Application-aware backup Phase B (PR #21): `snapshot-adapters.test.ts` (16
  local passing + 5 PG/MySQL integration tests skipped without DB env; all 21
  passed in CI `app-adapters`), `backup-engine.test.ts` adapter test, and
  suites `snapshot-adapters`, `snapshot-hooks`, `backup-engine`,
  `fleet-schema`, `fleet-targeting`, `job-runner` = 205 passed / 6 skipped
  locally. `npm run verify` passes on PR #21; GitHub `verify` (including new
  `app-adapters`) and `CI` passed on PR #21.
- Application-aware backup Phase C1 (PR #22): new `backup-consistency.test.ts`
  (9 tests) + provenance assertions in hook/adapter tests; affected suites
  `backup-consistency`, `snapshot-hooks`, `snapshot-adapters`, `fleet-report`,
  `fleet-schema`, `fleet-targeting`, `fleet-server`, `backup-analytics`,
  `backup-engine` = 181 passed / 5 skipped (optional PG/MySQL tests) locally.
  `npm run verify` passes on PR #22; GitHub `verify` (incl. `app-adapters`)
  and `CI` passed on PR #22.
- Application-aware backup Phase C2 (PR #23): new
  `database-footprints.test.ts` (15 tests); affected suites (analytics,
  backup-engine/consistency/failure-hint/vhd, capture-consistency,
  database-footprints, disk-enumerator + Linux/volumes, fleet
  action/alerts/policy/report/schema, linux-backup, snapshot-hooks/adapters)
  = 235 passed / 5 skipped; `job-runner.test.ts` 76 passed / 1 skipped.
  `npm run verify` passes on PR #23; GitHub `verify`, `CI` (incl.
  `app-adapters`), `gates` and all Linux rescue jobs passed on PR #23.
- Application-aware backup Phase C3 (PR #24): new
  `app-aware-recovery.test.ts` (5 local tests + 2 Docker-gated recovery
  drills); affected suites 296 passed / 3 skipped locally; `npm run verify`
  passes on PR #24; GitHub `verify`, `CI` (incl. new `app-recovery` Docker
  PostgreSQL/MySQL recovery job and `app-adapters`), `gates` and all Linux
  rescue jobs passed on PR #24.
- App-aware desktop GUI (PR #25): new `app-aware-gui.test.ts` (7 tests) +
  affected suites 118 passed / 2 skipped locally; `npm run verify` passes on
  PR #25; GitHub `verify`, `CI` (incl. `app-recovery`, `app-adapters`),
  `gates` and all Linux rescue jobs passed on PR #25.
- ReDeploy Phase 4 GUI (PR #26): new `redeploy-gui.test.ts` (6 tests) + 2
  WinPE restore-wizard tests; affected suites 8 files / 283 passed locally;
  `npm run verify` passes on PR #26; GitHub `verify`, `CI`, `gates` and all
  Linux rescue jobs passed on PR #26.
- Targeted Macrium tests pass: `mrimg-format`, `mrimg-v7-sections`,
  `mrimg-v7-split`, `mrimg-browse`, `mrimg-v7-encrypted`, `quicklz`
  (v7 chain suite skipped without local real samples).
- All six translation catalog tests assert full key coverage and
  `{placeholder}` parity against English.
- Full unit suite: one environment-bound timeout in `preflight-health` (each
  preflight runs a real ~10 s BitLocker query). Test timeout raised to 60 s for
  the heavy imaging tests.

## Next

- Fleet middle target (`docs/fleet-middle-target.md`): M1 (50–500 machine
  state), M2 (separate machine/admin tokens, optional HTTPS, data-dir lock,
  `fleet inspect`, backup procedure), M3 (explicit machine-scoped restore
  assignments, atomic claim/report lifecycle, `fleet restore
  assign|list|revoke|fetch|run`, WinPE `--fleet-restore-config` auto flow,
  Linux rescue `OPBS-fleet-restore.json` auto flow, external PXE glue docs)
  and M4 (machine groups, `fleetTarget`/`fleetRollout` policy targeting,
  group-scoped read-only actions, dashboard search/status/group filters +
  group summaries, 500-machine soak) are landed on `main` (`979de87`).
  Restore-assignment VM/CI validation (WinPE BIOS/UEFI, Linux amd64 + arm64
  UEFI) + RTC-skew fix + Linux rescue networking landed via PR #18 and PR #19.
  Remaining validation: physical-hardware WinPE/Linux rescue +
  restore-assignment boot, and broader real multi-machine hardware/VMs.
- Application-aware backups (`docs/app-aware-backup.md`): Phase A local
  `snapshotHooks` landed via PR #20; Phase B built-in
  PostgreSQL/MySQL/MariaDB/SQLite `snapshotAdapter` adapters landed via PR #21
  (real PG16/MySQL8/SQLite integration in CI); Phase C1 consistency provenance
  (`JobResult.consistency`, analytics, fleet check-in `lastBackupConsistency`,
  dashboard column, `fleet status` suffix) landed via PR #22; Phase C2
  database footprint detection (`databaseScan` off/common/image, bounded
  common-path probes + opt-in NTFS image scan, `JobResult.databaseFootprints`,
  warnings, analytics/check-in/dashboard/CLI reporting) landed via PR #23;
  Phase C3 restore provenance (`sourceConsistency` in restore/drill results,
  drill history and wizard), multi-volume SQLite/PostgreSQL/MySQL recovery
  tests (Docker PG16 WAL replay + MySQL8 InnoDB recovery in `app-recovery` CI)
  and `docs/app-aware-restore-runbooks.md` landed via PR #24; app-aware
  desktop GUI controls and result panel landed via PR #25 (`v1.18.0`). All
  Phase A-C implementation is on `main`; remaining work is production/hardware
  validation (real VSS snapshot probes, Linux separate mounts, real
  multi-terabyte DB recovery, live-VM hook check around a real VSS snapshot).
- One-click VM disk conversion is landed on `main` (`0402be4`); next
  boot-test a converted image in Hyper-V/VirtualBox (UEFI and BIOS) and on
  real hardware.
- ReDeploy Phases 1-3 landed on `main` (`3afc683`) and Phase 4 GUI/WinPE/
  media-folder UX landed via PR #26 (`v1.18.0`, `docs/redeploy.md`); next is
  VM/VHD validation and real-hardware validation (Secure Boot on/off),
  including a packaged-build visual/WinPE ISO check with `OPBS-Drivers`.
- ReDeploy validation: disposable Windows VM/VHD DISM + registry + PnP-reset +
  bcdboot integration, then the hardware-change matrix (SATA/NVMe/virtio bus,
  NIC model, chipset); decide on broader `CriticalDeviceDatabase` handling.
- Linux rescue data-partition / arm64 ISO / fuse3 changes shipped in
  `v1.17.0` (both amd64 and arm64 rescue ISOs are published with the release).
- Issue #17 Macrium v7 split-image routing shipped in `v1.16.9`, browse
  handle cleanup (quit release + bounded split-set fd cache) shipped in
  `v1.18.0`, and metadata-only final-part support (`metaOff=0`, 126-part
  fresh set) landed in PR #29 (`fc695e8`) and shipped in `v1.18.1`; awaiting
  the reporter's retest on the 126-part set and elevated handle check on USB
  eject (not available locally).
- Test the Linux ISO-to-USB writer on a real USB stick from the GUI and CLI.
- Still need real Linux hardware validation of the rescue `[5]` backup path
  and real-disk restore GUI support.
- Cloud destinations phase 3-4 COMPLETE (PR #31) and 3-2-1 wizard COMPLETE
  (PR #32); next is the next release (version to be approved) and manual
  real-provider validation of OneDrive/Google OAuth with user-supplied client
  IDs; 3-2-1 wizard strings translated into all 11 catalogs (pending native
  review).
- Winget: repo manifests are updated to `1.20.0`; upstream PR
  https://github.com/microsoft/winget-pkgs/pull/518334 is still at 1.19.1
  (branch `bobeire:rhitcs-opbs-1.18.0`) and awaits winget-pkgs maintainer
  merge — update it to 1.20.0 or open a version-update PR once merged. Old
  PRs #452913/#477099 were closed unmerged and the package is not yet in
  winget-pkgs.
- All translations should still get a native speaker's review before they are
  considered final.

## Decisions worth not re-litigating

- In-house i18n with stable keys and `{name}` interpolation; English is the
  complete base catalog and the fallback for every language.
- German, Spanish, Simplified Chinese, French, Portuguese (Brazil), Japanese
  and Polish are complete translations; `AppLanguage` is
  `'system' | 'en' | 'de' | 'es' | 'zh' | 'fr' | 'pt' | 'ja' | 'pl'` and
  defaults to `'system'`.
- The main process has a separate catalog; do not import the renderer catalog
  there.
- CLI output, logs, engine warning/data strings, and internal activity labels
  stay English.
- One component/concern per commit, with the full gate run before approval.
- The product must keep: no kernel driver, opt-in read-only image protection,
  and unsigned builds.
