# Fleet middle target: 50–500 machines

Status: **M1 (scalable state), M2 (operator/security baseline), M3
(restore-to-local-disk assignments + boot-media support) and M4 (group-scoped
targeting/staged rollout, dashboard filters + group summaries, 500-machine
soak) are implemented and landed on `main`.** Windows WinPE and Linux rescue
(amd64 and arm64) fleet restore assignments are validated in VMs/CI (see
Validation below); physical-hardware validation remains pending.

This is the deliberately scoped middle ground between the current
single-server fleet control plane and FOG/Clonezilla SE-class mass
deployment. It targets **50–500 machines** with:

- per-machine **backup health** reporting (chains, anomalies, drills, SMART);
- **backup policy** distribution and auto-apply as scheduled tasks;
- **image restore to local disks** through boot media with external PXE glue
  or a small netboot appliance — not a built-in multicast imaging server.

## Non-goals

- No PXE/DHCP/TFTP server, multicast (`udpcast`-style) cloning, storage-node
  hierarchy or 10,000-host HA database inside OPBS.
- No destructive remote actions in the existing diagnostics queue. Restore
  assignments, when added, are a separate explicit workflow with per-machine
  confirmation/audit, not a generic command channel.
- No replacement for FOG/Clonezilla host lifecycle features (inventory,
  snapins, printer management, etc.). OPBS stays the backup/DR and
  hardware-adaptation layer.

## M1 — scalable state (implemented)

Problem: every check-in rewrote one `checkins.json` holding the whole fleet,
which becomes O(N) bytes written per check-in and blocks the single Node event
loop at larger N.

Implemented in `src/main/fleet/server.ts`:

- Authoritative state is one atomic JSON file per machine under
  `<dataDir>/machines/<sha256-prefix>.json`; a check-in writes only that
  machine's file (O(1) state size).
- Filenames are hashed, so arbitrary machineIds (including path separators)
  cannot escape the directory.
- `loadFleetStore` reads legacy `checkins.json` (migration) first, then
  per-machine files override it; corrupt individual files are skipped instead
  of losing the fleet.
- `checkins.json` is written only as a compatibility/backup snapshot on
  graceful shutdown (and remains readable by older servers).
- Alert evaluation on the check-in path uses the in-memory store (no full
  reread); the periodic sweep and the public `runAlerts()` still reload from
  disk to catch time-based staleness and external legacy edits. Alert markers
  persist per machine, not by rewriting the fleet.
- Scale tests (`test/unit/fleet-scale.test.ts`) cover a 200-machine
  check-in run (50 concurrent per batch), restart persistence/token reuse,
  legacy hydration and override precedence, hashed machineIds, and
  corrupt-file tolerance.

Still true at middle-target scale:

- `GET /api/fleet` aggregates in memory and returns the full fleet (a 500-row
  page/JSON is fine; pagination/filtering is optional if it grows).
- `actions.json`/policy files are low-frequency admin state and remain
  directory/file-backed; action claims are rare diagnostics.

## M2 — operator/security baseline (implemented)

Implemented in `src/main/fleet/server.ts` and `src/main/cli/fleet.ts`:

- **Separate machine and admin tokens.** `fleet serve` generates/loads
  `server-token.txt` (check-ins, policy pull, action claim) and
  `admin-token.txt` (policy publish, action enqueue/list) separately. A
  machine token cannot publish policies or queue/list actions; an admin token
  cannot check in or claim actions. `GET /api/policy` accepts either token so
  machines can pull and admins can inspect. The library API defaults
  `adminToken` to `token` when omitted for backward compatibility; the CLI
  always separates them (override with `--admin-token`/`--admin-token-file`
  or `OPBS_FLEET_ADMIN_TOKEN`). Older scripts can still pass `--token` as a
  fallback on the admin commands, but new deployments should use admin tokens.
- **Optional direct HTTPS.** `fleet serve --tls-cert <pem> --tls-key <pem>`
  starts `https.createServer`; the printed URL uses `https://`. A reverse
  proxy in front of the default HTTP listener remains supported and is the
  documented option when central certificate management is preferred. When
  binding `--host 0.0.0.0` without TLS the CLI warns that LAN traffic is plain
  HTTP.
- **Single-server data-directory lock.** `<dataDir>/server.lock` is created
  exclusively and checked on start; a second server on the same directory is
  refused with the pid of the live owner. A lock left by a dead process (or a
  corrupt lock file) is reclaimed. Graceful shutdown releases the lock.
- **Graceful snapshot + backup procedure.** Per-machine files are always
  durable; shutdown also writes the full `checkins.json` compatibility
  snapshot. To back up the control plane: stop the server (releases lock and
  writes the snapshot), copy the whole data directory (`machines/`,
  `policies/`, `actions.json`, `restore-assignments.json`, tokens,
  `checkins.json`), and restart. Restore
  by placing that directory back before starting. Losing `admin-token.txt` or
  `server-token.txt` requires re-enrolling agents or regenerating the
  corresponding token; keep the data directory protected.
- **Operator diagnostics.** `fleet inspect [--data <dir>] [--json]` reports
  machine count, per-machine shard file count/bytes, policy files/bytes,
  queued actions, snapshot state, lock owner and token-file presence.

The 500-machine soak benchmark is covered in M4 below; synthetic check-ins
are not a substitute for a real 500-agent deployment soak.

## M3 — restore to local disks (implemented)

The middle target does **not** need multicast; each machine restores over LAN
at its own speed. Implemented in `src/main/fleet/restore-assignment.ts`,
`server.ts`, `client.ts`, `src/main/cli/fleet.ts`, `winpe-media.ts` and the
Linux rescue script:

- **Machine-scoped restore assignment** stored in
  `<dataDir>/restore-assignments.json` (separate from the read-only action
  queue). Fields: `machineId`, `imagePath` (local/UNC/S3/SFTP/FTP), target
  disk/partitions, optional passphrase, optional layout/table/verify flags,
  `approvedAt`, `expiresAt` (max 720 h; CLI default 24 h), claim/completion
  state and result. No broadcast target: a machineId with `*` is refused.
- **Admin API/CLI** (admin token): `POST /api/restore` requires
  `acknowledgeDestructive: true` (CLI `--approve`) and refuses a second active
  assignment for the same machine; `GET /api/restore` lists (passphrases
  omitted, `hasPassphrase` shown); `DELETE /api/restore/<id>` revokes before
  completion. CLI: `fleet restore assign <machineId> --image ... --disk N
  --partitions 0,1 --approve [...]`, `fleet restore list`,
  `fleet restore revoke <id>`.
- **Boot-media claim protocol** (machine token):
  - `GET /api/restore/next?machineId=...` peeks at the approved, unclaimed,
    unexpired assignment without consuming it (for dry-run/preflight and
    `fleet restore fetch`).
  - `POST /api/restore/claim` atomically marks it claimed immediately before
    the disk write (sync read-modify-write; a second boot session cannot both
    claim it). Claimed is one-shot: if the media crashes after claiming, the
    assignment does not silently rerun; it expires or is revoked/replaced.
  - `POST /api/restore/report` records `ok`/error/bytesWritten/targetsRestored
    and turns the assignment into `completed` or `failed`.
  - Statuses: `approved`, `claimed`, `expired`, `completed`, `failed`,
    `revoked`.
  - **Server clock is authoritative.** `/api/restore/next` filters by the
    server's clock and `/api/restore/claim` re-checks expiry atomically;
    `fleet restore fetch`/`run` do not reject an assignment returned by the
    server because the local rescue clock says `expiresAt` has passed.
    Boot media often has a skewed RTC (a VirtualBox WinPE guest was 8 hours
    ahead; the local check wrongly said "expired" for a valid assignment).
- **`fleet restore fetch`** writes the assignment as a normal `restore.json`
  (`--out <file>`, `--overwrite`) without claiming it, for external
  PXE/scripted glue.
- **`fleet restore run`** is the boot-media command: resolve server/token from
  flags or `--settings` (relative `tokenFile` resolves against the settings
  file directory), default machineId = existing check-in identity, peek the
  assignment, build a `RestoreJobConfig` and run the existing
  `RestoreEngine.buildJob` preflight (including cloud staging for
  `s3://`/`sftp://`/`ftp://`), print the plan, require `Type RESTORE` on an
  interactive console or `--yes` for a pre-approved media assignment, then
  claim, restore (in-process `--elevated` for WinPE/Linux rescue, or the
  normal elevated-helper path elsewhere), and report the result. `--dry-run`
  preflights only and never claims; `--config-out` also writes the config.
  Preflight failure or a declined interactive confirmation leaves the
  assignment unclaimed/available.
- **WinPE media**: `media create ... --fleet-restore-config <fleet.json>`
  stages it as `OPBS-fleet-restore.json` (plus an example template on media).
  `restore.cmd` sees that file and runs
  `winpe-entry.js fleet restore run --settings ... --elevated --yes`; the
  settings JSON fields are `{server, token?/tokenFile?, machineId?}` exactly
  like `fleet checkin --settings`. Static `OPBS-restore.json` keeps priority.
- **Linux rescue media**: `opbs-rescue` recognizes
  `OPBS-fleet-restore.json` on attached media and auto-runs
  `opbs fleet restore run --settings ... --yes --elevated` (static
  `OPBS-restore.json` keeps priority), powering off on success and opening
  the rescue menu on failure. The live ISO rootfs enables `systemd-networkd`
  DHCP on wired Ethernet (`en*`/`eth*`) and `systemd-resolved`, so fleet
  assignments and cloud image paths have networking from boot without
  manual configuration.
- **Passphrase handling**: if an assignment supplies a passphrase it is stored
  in plaintext in the restricted server data directory (and returned only to
  the machine token claim/next routes and written into `--config-out`/fetched
  config files with mode 0600 where supported). Protect the server data
  directory and use TLS; prefer an unencrypted image or expiring assignments.

### External PXE / netboot glue

The fleet server intentionally does **not** run DHCP/TFTP/PXE. Chain-load the
existing rescue payloads with the site's PXE/iPXE/UEFI HTTP boot setup:

- **WinPE:** boot the existing WinPE `boot.wim` (for example from a WDS/MDT/
  iPXE wimboot or HTTP WIM boot chain) with the OPBS recovery payload staged;
  put `OPBS-fleet-restore.json` (and its `tokenFile` if used) next to
  `restore.cmd` on the media/image. The payload fetches the assignment JSON;
  image bytes stay on SMB/UNC/S3/SFTP, not on the fleet server.
- **Linux:** boot the existing Linux rescue kernel/initramfs (or the rescue
  ISO) with the same fleet settings file on a mounted media drive; the rescue
  start script runs the same `fleet restore run` flow. For headless serial
  consoles, pass `--yes` as the media script does.
- **PXE service provider:** only needs to deliver the boot image and the small
  settings file; the fleet server is a plain HTTP/HTTPS JSON endpoint behind
  the site's existing LAN/TLS. No multicast or storage-node hierarchy is
  required at 50–500 machines.

Safety: restore assignments never silently overwrite a disk. Creation needs
the admin token plus explicit `acknowledgeDestructive` (`--approve`); each
assignment is machine-scoped, expires, is limited to one active per machine,
can be revoked, and the machine still runs the existing restore preflight/
layout/same-disk gates. Interactive use requires typing `RESTORE`; staged
media auto-run requires the explicit fleet settings file plus `--yes` from
the operator-built media.

## M4 — site operations (implemented)

- **Machine groups/tags.** Check-ins carry an optional `groups?: string[]`
  (max 32 unique single-line labels, <=64 chars each), set with `fleet checkin
  --group <name>` (repeatable), `fleet report --group ...`, or `groups` in the
  `--settings` file. Flags override settings; groups are trimmed/deduped
  case-insensitively. `aggregateFleet` exposes per-machine `groups` and a
  `groupSummary` of `{ok, warning, critical, stale}` counts per group (a
  machine in several groups counts in each).
- **Policy targeting (`fleetTarget`).** Backup job policies may carry
  `"fleetTarget": { "groups": ["lab"], "machines": ["PC-1"] }`. Groups and
  machines are matched case-insensitively; a listed machine matches either
  `machineId` or `hostname`; groups/machines are OR-ed; absent/empty means all
  machines. Validated by `validateBackupPolicy` (unknown target fields,
  non-arrays, duplicates, empty/oversized labels rejected); invalid policies
  remain reported as `invalid` (last-known-good task kept).
- **Staged rollout (`fleetRollout`).** Policies may carry
  `"fleetRollout": { "percent": 10 }` (integer 0–100). Machines are selected
  deterministically by `sha256("<policyName>:<machineId>")` modulo 100, so
  increasing the percentage includes more machines in a stable order and
  lowering it removes machines that fall out. Target+rollout metadata is
  stripped from the local backup config file and hash; when a machine stops
  matching an applied policy it is removed by the normal reconciliation
  (including from `checkin --auto-apply` and `fleet policy apply`).
- **Bulk read-only action targeting.** `fleet action ... --group <name>`
  fetches the group's checked-in machines via `/api/fleet` and queues the
  whitelisted diagnostic for each (one admin token; still never restore/clone/
  repair). `--machine '*'` continues to queue for every checked-in machine.
- **Dashboard filters/search and per-site summaries.** The embedded dashboard
  now has a search box (hostname, machine ID, group), status filter, group
  filter, a Groups column, per-group summary chips (ok / warning / critical /
  stale) and a "Showing X of Y" count, in addition to the existing status
  chips and 60 s auto-refresh. Filtering is client-side, so `/api/fleet` stays
  a single aggregate response for scripts.
- **500-machine soak test.** `fleet-scale.test.ts` adds a 500-machine run in
  10 batches of 50 concurrent check-ins with groups across five sites,
  asserting per-machine files, restart-free aggregate counts, per-group
  summaries and sample group membership. On the local Windows dev machine the
  whole 5-test fleet-scale file (200-machine + 500-machine runs) takes about
  8–9 s; CI timing will vary. No DB or extra dependency was added.

## Validation (2026-12-25)

- **WinPE fleet restore, BIOS and UEFI (VirtualBox VMs).** A WinPE ISO built
  from the current `dist` with the fleet settings staged on media booted in a
  VirtualBox VM (SATA target VDI), auto-ran the fleet branch and completed the
  server assignment in both firmware modes: `claimCount=1`, restored
  `32768` bytes to `1` target, and the target VDI's raw bytes at the fixture
  offset matched the expected pattern byte-for-byte. The WinPE VM clock was
  8 hours ahead of the server; that exposed the local-expiry rejection fixed
  by the restore-assignment clock change (PR #18). The test build used `wimlib-imagex` to replace
  `startnet.cmd` in `boot.wim` plus ADK `MakeWinPEMedia /ISO` (non-admin
  harness); the product `media create` path is unchanged and still uses the
  normal ADK/DISM flow.
- **Linux rescue fleet restore (CI, QEMU/OVMF UEFI).**
  `qemu-iso-smoke.sh --fleet` starts a host fleet server, stages only
  `OPBS-fleet-restore.json` + token on the ext4 media disk, boots with QEMU
  user networking (`10.0.2.2` host), and verifies the guest's claim/report:
  the rescue console found the fleet settings, mounted the media, restored
  the image from the media path to `/dev/vda`, reported completed, powered off
  and the host confirmed the server assignment (`status=completed`,
  `claimCount=1`, `bytesWritten=32768`, `targetsRestored=1`), the server
  claim/completed log records and the restored target bytes. It passed in
  GitHub Actions `verify` CI (PR #18) alongside the existing UEFI, UEFI Secure
  Boot, BIOS, interactive-menu, Linux-payload and arm64 static smoke tests.
  The fleet smoke step is wired into `verify.yml` and `release-linux.yml`.
- **Linux arm64 rescue fleet restore (CI, QEMU/AAVMF UEFI, TCG).** PR #19
  adds `qemu-iso-smoke.sh --arch arm64 --fleet` after the static arm64 smoke
  in `verify.yml` and `release-linux.yml`. On the native arm64 runner the ISO
  built, the static smoke passed (~2m20s guest run) and the fleet smoke passed
  (~2m26s) with the same guest claim/report, server completion log and
  `32768` target-byte checks. `opbs-rescue` waits up to 30 s for an IPv4
  default route before the fleet auto-run so slow DHCP cannot race the fetch;
  static `OPBS-restore.json` runs never wait.
- **Regression coverage.** `fleet-restore-assignment.test.ts` (9 tests)
  includes a fake-server test proving `fleet restore fetch` and `restore run
  --dry-run` accept an active assignment even when its `expiresAt` is already
  in the local past.
- **Still pending:** physical machines (real NIC/storage/USB/PXE boot), real
  different-hardware validation for ReDeploy/VM-disk features, and a soak
  with real agents rather than synthetic check-ins.

## Acceptance for the middle target

- 500 machines checking in within one scheduled window are accepted with
  per-machine durable state, no data loss across restart, and bounded server
  memory/disk activity.
- Operators can see health, publish backup policies, queue read-only
  diagnostics, and run an explicit restore to local disks with result
  verification on at least Windows WinPE and Linux rescue paths. (Validated in
  VirtualBox BIOS/UEFI WinPE VMs and QEMU/OVMF amd64 + QEMU/AAVMF arm64 Linux
  CI; physical hardware still pending.)
- The server runs on a single modest host behind TLS/reverse proxy, with a
  documented backup/restore procedure for its data directory.
