# Application-aware snapshots for non-VSS-aware apps

Status: **Phase A (local pre/post snapshot hooks), Phase B (built-in
PostgreSQL / MySQL-MariaDB / SQLite adapters), Phase C1 (consistency
provenance reporting), Phase C2 (database footprint detection) and Phase C3
(multi-volume recovery drills, restore provenance and runbooks)
implemented.** See `docs/app-aware-restore-runbooks.md` for operator
runbooks.

This document covers application-consistent capture for applications that do
not register a Windows VSS writer: PostgreSQL, MySQL/MariaDB, SQLite, MongoDB,
most custom services, and every live backup on Linux. The key point:

> A VSS snapshot or a live block read only gives a **crash-consistent** copy
> for an app that does not cooperate. A genuinely application-aware snapshot
> needs the application's own quiesce/backup protocol. OPBS cannot make an
> arbitrary database consistent by itself.

## What OPBS already does

- **VSS-aware apps on Windows** (SQL Server, Exchange, etc.) are quiesced by
  their own VSS writers. The default VSS path (`vssConsistency:
  'application'`) gathers writer metadata, calls `PrepareForBackup`, creates
  one snapshot set for all selected volumes, and calls `BackupComplete`.
  `--vss-crash-consistent` opts out for speed.
- **Non-VSS-aware apps** without hooks or an adapter get only a
  crash-consistent volume snapshot. Their own crash recovery (WAL/redo/journal)
  must make the restored files usable. Phase A adds local `snapshotHooks` and
  Phase B adds built-in `snapshotAdapter` quiesce protocols.
- **Linux** has no VSS at all; live backups are crash-consistent and require
  `allowInconsistentCapture` / `--allow-inconsistent`. Linux rescue media
  also read live (see `docs/linux-rescue.md`).

## Goals and non-goals

Goals:

- Give local administrators an explicit, auditable way to freeze/drain a
  non-VSS-aware app around the point-in-time capture and release it as soon
  as possible.
- Keep the freeze window minimal on Windows: release the app right after the
  shadow copy is frozen, before the long block copy begins.
- Keep the app quiesced through the whole read when there is no snapshot
  (Linux live capture, skip-snapshot volumes, or an accepted live fallback).
- Fail safely and loudly: an unreleased app must never be silently left
  frozen by a successful backup.
- Keep hooks **local-only**: fleet-pushed policies must never be able to
  deliver arbitrary executable commands to machines.

Non-goals for Phase A:

- Built-in database adapters (PostgreSQL/MySQL/SQLite) - Phase B.
- Application-aware restore/recovery automation - Phase C and app-native
  tooling.
- Making a non-atomic hook into a guarantee: if a hook lies or crashes
  mid-protocol, OPBS cannot repair the application; it can only report it.
- Hooks for clone jobs (this document is about backup jobs; clone has its own
  VSS path).
- Storing credentials or connection strings in any server-side state.

## Phase A - local snapshot hooks (implemented)

### Configuration

Add `snapshotHooks` to a local backup job JSON (`backup <config.json>`):

```json
{
  "kind": "backup",
  "sourceDiskIndex": 0,
  "sourcePartitions": [1],
  "destinationPath": "D:\\Backups",
  "compressionLevel": 3,
  "verificationEnabled": true,
  "snapshotHooks": {
    "pre": {
      "command": "C:\\opbs\\hooks\\my-db-quiesce.exe",
      "args": ["start"],
      "cwd": "C:\\opbs\\hooks",
      "timeoutSeconds": 30
    },
    "post": {
      "command": "C:\\opbs\\hooks\\my-db-quiesce.exe",
      "args": ["stop"],
      "cwd": "C:\\opbs\\hooks",
      "timeoutSeconds": 30
    },
    "onPostFailure": "fail"
  }
}
```

Fields:

| Field | Meaning |
| --- | --- |
| `pre.command` / `post.command` | **Required.** Absolute path to an executable (not a bare name, no PATH lookup). Single line, at most 4096 characters, no NUL. |
| `pre.args` / `post.args` | Optional string array (max 64 entries, each max 4096 characters, no NUL). Passed verbatim - no shell parsing. |
| `pre.cwd` / `post.cwd` | Optional absolute working directory. |
| `pre.timeoutSeconds` / `post.timeoutSeconds` | Integer 1..600; default 30. On timeout the hook process is killed (its process group on POSIX). |
| `onPostFailure` | `"fail"` (default) or `"warn"`; see failure semantics. |

Both `pre` and `post` are required. A pre-hook without a release hook is
rejected so a config typo cannot leave an application frozen. Unknown fields
in `snapshotHooks` or either hook are rejected. Configuration is validated in
`ImagingEngine.buildJob` before any disk is enumerated, and again by the
elevated helper (`runBackupJob`) before any image file is created.

### Execution model

Hooks are spawned directly (`spawn(command, args, { shell: false })`) - not
through `cmd.exe`, PowerShell, or `/bin/sh`. If a script is needed, invoke the
interpreter explicitly as `command` with the script in `args` (for example
`powershell.exe -NoProfile -NonInteractive -File ...` on Windows, or
`/bin/sh` with `-c` on Linux, accepting the quoting/security consequences of
doing so).

Hooks inherit the environment plus:

- `OPBS_HOOK_PHASE` - `pre` or `post`.
- `OPBS_IMAGE_PATH` - the image path the backup is being written to.

Stdout and stderr are captured (bounded to 8 KiB) and included in the error
when the hook fails or times out. Successful hook output is logged neither to
the job result nor to the dashboard; scripts should write diagnostics to
their own logs if needed.

### Lifecycle and safety semantics

The helper releases the app at the earliest safe point:

| Scenario | Order |
| --- | --- |
| Windows, shadow copy obtained | `pre` → VSS snapshot set frozen → `post` → capture reads the snapshot |
| Linux live capture | `pre` → all source reads complete → `post` → index/verify/finalize |
| Windows, no snapshot obtained (skip-snapshot volumes or explicit live fallback) | `pre` → all source reads complete → `post` |
| Mixed snapshotted and live partitions | `pre` → snapshot set → `post` → reads (live partitions remain crash-consistent and carry their existing warnings) |

Failure rules:

- **Pre hook fails or times out:** the backup stops before the snapshot or
  capture, creates no image, and does **not** run `post`. Result is
  `ok:false` with `Pre-snapshot hook failed: ...`. The hook itself owns any
  partial freeze cleanup when it exits non-zero.
- **Snapshot or capture fails after a successful pre hook:** `post` is still
  attempted before cleanup, so the app is not left frozen. A failure of that
  release is added to the job warnings while the original error remains the
  job error.
- **Post hook fails after a successful snapshot/capture:**
  - `onPostFailure: "fail"` (default): the job fails (`Post-snapshot hook
    failed: ...`), the image is removed by the normal failed-backup cleanup
    (unless resume keeps a partial), and the error explicitly warns that the
    application may still be quiesced.
  - `onPostFailure: "warn"`: the backup succeeds, the warning stays in
    `JobResult.warnings`, and the message again says the application may
    still be quiesced. Use this only when the snapshot is known valid and
    keeping it is more important than failing the job on a broken release
    hook.
- `post` runs at most once per job and only if `pre` succeeded.

On Windows, a crash-consistent VSS snapshot (`--vss-crash-consistent`) still
releases the app immediately after the snapshot; the snapshot is crash-
consistent at the VSS level, not app-quiesced. Hooks and VSS writers can be
combined, but for VSS-aware applications the writer is normally the correct
quiesce path; do not stack a second freeze unless the app explicitly supports
it.

### Result metadata

When `snapshotHooks` is configured, `JobResult.snapshotHooks` reports:

```json
"snapshotHooks": { "pre": "completed", "post": "completed" }
```

Possible values are `completed`, `failed`, `skipped` for each phase. A
pre-hook failure yields `{ "pre": "failed", "post": "skipped" }`. Warnings
from a failed post hook are also included in `warnings`. The field is absent
for jobs without hooks, so existing results are unchanged.

### Security and fleet policy boundary

- `snapshotHooks` is accepted only in a **local** backup config. Fleet policy
  validation (`validateBackupPolicy`) rejects any policy containing
  `snapshotHooks` with `snapshotHooks are local-only and cannot be
  distributed via fleet policies`. A machine auto-applying policies marks
  that policy `invalid` and keeps any last-known-good task; a server-stored
  policy file cannot cause hook execution. Dropping a file directly into the
  local policy directory does not bypass the check at apply/run time.
- Commands must be absolute paths; there is no shell, so arguments are not
  re-parsed and cannot inject shell metacharacters.
- Hooks run with the helper's privileges - elevated on Windows, root on
  Linux. Treat a backup config containing hooks as trusted local
  administrator code, protect it like a scheduled task, and never copy
  database credentials into `args` if the backup config or job files are
  readable by less-trusted users. Prefer a helper executable that reads its
  own protected configuration.
- Hook logs/output can contain database details; the bounded output is only
  included in job errors/warnings.

### Application notes

- **PostgreSQL:** `pg_backup_start` and `pg_backup_stop` must run in the
  **same database session**. Two independent one-shot CLI invocations cannot
  implement the protocol; use a single helper process that opens the session
  in `pre`, holds it (or records the backup label) and calls
  `pg_backup_stop` in `post`. Alternatively, run `pg_basebackup` as the
  backup mechanism rather than a cold volume snapshot.
- **MySQL/MariaDB:** `LOCK INSTANCE FOR BACKUP` / `UNLOCK INSTANCE` has the
  same session-affinity requirement; a helper process held across the
  snapshot is needed. Plain filesystem copies of InnoDB files are otherwise
  crash-consistent, not cleanly quiesced.
- **SQLite:** Use the SQLite online backup API or a WAL checkpoint in a
  helper, or accept WAL crash recovery from a crash-consistent volume copy.
  WAL/SHM files must be on the captured volumes.
- **VSS-aware apps** (SQL Server, Exchange on Windows): keep using their VSS
  writers. Do not add snapshot hooks unless the vendor documents a custom
  quiesce protocol.
- **Multi-volume databases:** put all of the database's data, WAL, and log
  volumes in one backup job. The Windows VSS path creates one snapshot set
  for all selected volumes, and hooks wrap that single set. On Linux the hook
  spans the entire live read of all selected volumes.

A volume image still relies on the application's own startup recovery after
restore. For databases where the vendor requires a native backup for strict
consistency or point-in-time recovery, use the native tool as the primary
backup and keep OPBS for DR/system imaging.

### Phase A files and tests

- `src/main/imaging/snapshot-hooks.ts` - validation, normalization, and
  shell-free bounded/timeout execution.
- `src/main/imaging/imaging-job.ts` - `ImagingJob.snapshotHooks` and
  `JobResult.snapshotHooks`.
- `src/main/imaging/backup-engine.ts` - early validation and propagation
  into the job.
- `src/main/helper/job-runner.ts` - pre/post lifecycle around snapshots and
  live capture, failure release, warnings.
- `src/main/fleet/schema.ts` - fleet policy rejection.
- `test/unit/snapshot-hooks.test.ts` - validation matrix, fleet rejection,
  real hook process success/failure/timeout, and backup-job ordering/failure
  tests (Windows snapshot, Linux live capture, pre failure, snapshot failure
  release, post fail/warn, live-capture failure release, malformed hook).

## Phase B - built-in adapters (implemented)

`snapshotAdapter` is the built-in alternative to generic `snapshotHooks`: it
keeps a database session open across the capture so multi-statement protocols
(PostgreSQL backup mode, MySQL instance lock, SQLite write transaction) work
without the user writing a helper. `snapshotAdapter` and `snapshotHooks` are
**mutually exclusive**; specifying both is rejected before any I/O.

Common fields: `timeoutSeconds` (integer 1-600, default 60, used for
connect/query/busy timeouts), `onReleaseFailure` (`"fail"` default or
`"warn"`, same semantics as hooks' `onPostFailure`). Unknown fields are
rejected. Passwords are **never inline**: `connection.passwordFile` must be an
absolute path to a protected single-line password file, read by the elevated
helper at run time and never written into job JSON. Optional
`connection.ssl` accepts `{ "caFile": "<absolute PEM>", "rejectUnauthorized":
true|false }` (default verification on, system CAs when `caFile` is omitted).

All adapters use the same lifecycle as hooks (adapted table):

| Scenario | Order |
| --- | --- |
| Windows, shadow copy obtained | `adapter.start` → VSS snapshot set frozen → `adapter.release` → capture reads the snapshot |
| Linux live capture / skip-snapshot / live fallback | `adapter.start` → all source reads complete → `adapter.release` |
| Start fails | backup aborts before snapshot/capture (`pre: failed`, `post: skipped`); no release is attempted |
| Snapshot/capture fails after start | `adapter.release` is still attempted; release failure is added as a warning |
| Release fails on success path | fails the job by default (`post: failed`); `onReleaseFailure: "warn"` keeps the backup with a warning that the app may still be quiesced |

Release runs at most once and always closes any session it opened.
`JobResult.snapshotAdapter` records `{ type, pre: completed|failed|skipped,
post: completed|failed|skipped }` (and is absent for jobs without an adapter).

### PostgreSQL

```json
"snapshotAdapter": {
  "type": "postgresql",
  "connection": {
    "host": "127.0.0.1",
    "port": 5432,
    "user": "opbs_backup",
    "database": "postgres",
    "passwordFile": "C:\\ProgramData\\OPBS\\pg-backup.pass"
  },
  "protocol": "pg15",
  "timeoutSeconds": 60,
  "onReleaseFailure": "fail"
}
```

- `user` and `database` are required; `host` defaults to `127.0.0.1`, `port`
  to 5432. `ssl` is optional as described above.
- `protocol: "pg15"` (default) runs `SELECT pg_backup_start($1, true)`, keeps
  that connection open across the snapshot/capture, then runs
  `SELECT * FROM pg_backup_stop()` on the same connection. `protocol:
  "legacy"` uses `pg_start_backup($1, true, false)` /
  `pg_stop_backup(false)` for pre-15 servers.
- The timeout applies to connect, query and server statement timeout
  (`connectionTimeoutMillis`, `query_timeout`, `statement_timeout`).
- PostgreSQL backup mode does **not** freeze writes. It marks a consistent
  backup start and manages WAL retention; the volume snapshot must include the
  data directory **and** `pg_wal` (and any tablespaces) in one snapshot set so
  restore can replay WAL. The account needs permission to execute the backup
  control functions (commonly a superuser or a role granted that function).
- Requires the `pg` driver (bundled with the full OPBS app; loaded lazily so
  rescue restore payloads do not need it).

### MySQL / MariaDB

```json
"snapshotAdapter": {
  "type": "mysql",
  "connection": {
    "host": "127.0.0.1",
    "port": 3306,
    "user": "opbs_backup",
    "database": "mysql",
    "passwordFile": "C:\\ProgramData\\OPBS\\mysql-backup.pass"
  },
  "lockMode": "instance",
  "timeoutSeconds": 60,
  "onReleaseFailure": "fail"
}
```

- `user` is required; `database` is optional; `host` defaults to `127.0.0.1`,
  `port` to 3306. On Unix, `connection.socketPath` (absolute) can be used
  instead of host/port. `ssl` is optional as above.
- `lockMode: "instance"` (default) runs `LOCK INSTANCE FOR BACKUP` and
  releases with `UNLOCK INSTANCE` on the same connection. It requires the
  `BACKUP_ADMIN` privilege (MySQL 8.0+). This blocks DDL and backup-conflicting
  operations while allowing normal DML; InnoDB redo/WAL plus an atomic volume
  snapshot provide the consistent recovery point. Use this for InnoDB-heavy
  MySQL servers.
- `lockMode: "flush-read-lock"` runs `FLUSH TABLES WITH READ LOCK` and
  releases with `UNLOCK TABLES` on the same connection. It blocks writes (and
  commits) from other sessions for the duration - the safer choice for
  MyISAM/older MariaDB servers where `LOCK INSTANCE FOR BACKUP` is unavailable
  or not sufficient, at the cost of blocking application writes. The account
  needs `RELOAD` (and `LOCK TABLES`/SELECT privileges as applicable).
- Requires the `mysql2` driver (bundled with the full OPBS app; loaded lazily
  for rescue restore payloads). The same `type: "mysql"` works with MySQL and
  MariaDB; pick the lock mode the server actually supports.

### SQLite

```json
"snapshotAdapter": {
  "type": "sqlite",
  "databases": [
    "D:\\apps\\inventory\\inventory.sqlite",
    "D:\\apps\\billing\\billing.sqlite"
  ],
  "timeoutSeconds": 30,
  "onReleaseFailure": "fail"
}
```

- `databases` is a non-empty array of at most 64 unique absolute file paths.
  Files are locked in sorted path order to avoid deadlocks. Missing files,
  directories, duplicates and relative paths are rejected.
- Uses Node's built-in `node:sqlite` (`DatabaseSync`, Node 22.5+; Electron 45
  ships Node 24) - no external SQLite driver. The CLI under older Node fails
  with a clear message.
- For each database: sets `PRAGMA busy_timeout = timeoutMs`, then executes
  `BEGIN IMMEDIATE` and holds that write transaction across the snapshot/capture.
  Other writers are blocked (they get `SQLITE_BUSY` after their busy timeout);
  readers continue and see the pre-transaction state. Release executes
  `ROLLBACK` (no data is modified) and closes every connection.
- If a later database fails to open/lock, earlier connections are rolled back
  and closed before the error is returned. Nothing is created for a missing
  path.
- On Linux live captures (and any no-snapshot read) SQLite writers stay
  blocked for the whole read, which can be long; schedule backups accordingly.
  With a VSS/atomic snapshot the write transaction is held only until the
  snapshot freezes. WAL/`-wal`/`-shm` files must be on the captured volume(s).
- Because SQLite's lock releases automatically if the helper process dies,
  a crashed helper does not leave the database locked.

### Phase B files, tests and CI

- `src/main/imaging/snapshot-adapters.ts` - config validation/normalization,
  lazy driver loading, PostgreSQL/MySQL/SQLite sessions.
- `src/main/helper/job-runner.ts` - shared capture-guard lifecycle for hooks
  and adapters (outcome metadata, failure release, warning/fail semantics).
- `src/main/imaging/backup-engine.ts`, `imaging-job.ts` - validation,
  propagation, result metadata; mutual exclusion with `snapshotHooks`.
- `src/main/fleet/schema.ts` - rejects both `snapshotHooks` and
  `snapshotAdapter` in fleet policies.
- `test/unit/snapshot-adapters.test.ts` - validation matrix, real SQLite
  locking/rollback/busy/missing-file tests using `node:sqlite`, job-runner
  ordering/failure tests for adapters, and optional real PostgreSQL/MySQL
  integration tests driven by `OPBS_TEST_PG_URL` / `OPBS_TEST_MYSQL_URL`
  (skipped locally when unset).
- `.github/workflows/verify.yml` `app-adapters` job runs those integration
  tests against real `postgres:16` and `mysql:8.0` service containers plus
  SQLite on Node 24. The PostgreSQL test round-trips the backup-mode session
  on the same connection, checks an independent connection still works, runs
  a second start/release cycle, and checks a wrong password error does not
  echo the password; the MySQL test round-trips both lock modes and verifies
  `flush-read-lock` blocks another session's write until release.

Remaining beyond Phase B: multi-volume database restore/recovery drills and
real hardware/DB production validation (tracked under Phase C).

Open design questions for later:

- How to discover installed instances safely without scanning arbitrary
  credentials or auto-selecting databases.
- How to surface adapter/protocol status in check-ins and the dashboard
  (Phase C).

## Phase C - reporting, detection and recovery

### C1 - consistency provenance (implemented)

Every backup result now records how its source capture was coordinated:

```json
"consistency": {
  "mode": "snapshot-adapter",
  "adapter": "postgresql",
  "snapshottedPartitions": 2,
  "livePartitions": 0
}
```

`mode` is one of:

| Mode | Meaning |
| --- | --- |
| `vss-writers` | Windows VSS application-consistent snapshot set (writers engaged), no local hook/adapter. |
| `vss-crash` | Windows VSS crash-consistent snapshot (`vssConsistency: "crash"`), no local hook/adapter. |
| `local-hooks` | Phase A `snapshotHooks` pre hook completed; post outcome remains in `JobResult.snapshotHooks`. |
| `snapshot-adapter` | Phase B `snapshotAdapter` started (with `adapter`: `postgresql` / `mysql` / `sqlite`); release outcome remains in `JobResult.snapshotAdapter`. |
| `mixed` | No hook/adapter guard; some partitions captured from VSS snapshots and others read live. |
| `live-crash` | No snapshot and no guard (Linux live capture, skip-snapshot volumes, or full live fallback). |

`snapshottedPartitions`/`livePartitions` count the selected partitions read
from a frozen shadow copy versus read live. A guard mode with
`livePartitions > 0` (for example hooks/adapters on a Linux live capture, or a
partial VSS fallback) stays visibly flagged. `adapter` is present only for
`snapshot-adapter`. The field is reporting only: it does not alter backup
status, alerts, warnings, or fleet policy enforcement (hooks/adapters remain
local-only and rejected in policies).

Where it is surfaced:

- **`JobResult.consistency`** (helper result / CLI `--json`).
- **`opbs-analytics.json`**: each analytics entry carries the optional
  `consistency` object; older entries without it remain valid.
- **Fleet check-in**: `destinations[].lastBackupConsistency` is the newest
  analytics entry's provenance, or `null` when the entry predates C1 or is
  malformed. The field is optional in the check-in schema (older agents and
  stored check-ins keep working).
- **Dashboard**: a **Consistency** column shows the newest backup's label
  (`snapshot-adapter:postgresql`, `local-hooks`, `vss-writers`, `vss-crash`,
  `mixed (N live)`, `live-crash (N live)`), coloured good for hook/adapter,
  muted for `vss-writers`, warning for crash/mixed modes, with a tooltip
  showing partition counts.
- **CLI `fleet status`**: appends `, consistency <label>` to each destination
  line when present.

Tests: `test/unit/backup-consistency.test.ts` covers validation, labels,
check-in validation (valid/optional/invalid), analytics + fleet report
mapping (including legacy entries -> `null`), dashboard markup, and job-runner
provenance for `vss-writers`, `vss-crash`, `mixed` and `live-crash`;
`snapshot-hooks.test.ts` and `snapshot-adapters.test.ts` assert
`local-hooks` and `snapshot-adapter` provenance with live/snapshot counts.

### C2 - database footprint detection (implemented)

`databaseScan` is an optional backup config field (accepted in local configs
and fleet policies; it never executes anything):

| Value | Behaviour |
| --- | --- |
| `"common"` (default) | Bounded probes of common service/data paths on each captured source volume. |
| `"image"` | `"common"` plus an opt-in deep scan of the final image's NTFS MFT, covering custom locations. |
| `"off"` | No detection. |

Any other value is rejected before I/O by `backup-engine.ts` and
`job-runner.ts`; `validateBackupPolicy` accepts the same three values.
`ImagingJob.databaseScan` carries the mode to the helper.

When it runs: after a successful capture, and only when no `snapshotHooks` /
`snapshotAdapter` pre-guard completed (a guarded capture is assumed to be
application-aware and skips detection). Unguarded/crash-only provenance
(`vss-writers`, `vss-crash`, `mixed`, `live-crash`) is scanned. Detection is
read-only and best-effort: a failed probe or optional image scan becomes a
warning and never fails the backup.

Markers:

- **PostgreSQL**: a `PG_VERSION` file or a `pg_wal` directory (each is
  specific to a PostgreSQL data directory; no sibling layout is required).
- **MySQL/MariaDB**: `ibdata*`, `ib_logfile*` or `mysql.ibd`.
- **SQLite**: `*.sqlite`/`*.sqlite3`, `*.db` whose first 16 bytes carry the
  `SQLite format 3\0` header magic, and `-wal` sidecars (`*.sqlite-wal`,
  `*.sqlite3-wal`, or `<base>-wal` where `<base>` is a SQLite database or
  carries the header magic). A WAL beside a main database already reported is
  not counted twice.

Common probes (`"common"`):

- **Windows** source volumes: the active VSS snapshot device when available
  (the exact frozen point in time), else the drive letter. Probe dirs include
  `PostgreSQL`, `Program Files/PostgreSQL`, `ProgramData/MySQL`,
  `Program Files/MariaDB`, `xampp/mysql`, `wamp/bin/mysql`, `data`,
  `databases` and `Users`.
- **Linux**: only partitions with an `lsblk` `mountPoint` are probed, with
  the probe paths mapped relative to that partition (`/` gets the full list,
  `/home` probes the mount root, `/var` probes `lib/postgresql`,
  `lib/mysql`, ...; other mounts such as `/mnt/root` get the common relative
  list). Probe dirs include `var/lib/postgresql`, `etc/postgresql`,
  `var/lib/mysql`, `var/lib/mariadb`, `var/lib/sqlite3`, `opt`, `srv`,
  `data`, `databases` and `home`. Unmounted partitions, custom directories on
  non-NTFS filesystems, and non-NTFS image partitions are not deep-scanned.
- Each probe is a bounded BFS: at most 1,200 directories, 12,000 entries,
  depth 6 and 32 footprints across the backup. `node_modules`, `.git`,
  `WinSxS`, `WindowsApps`, `$Recycle.Bin` and `System Volume Information`
  are skipped.
- **`"image"`**: after capture, `scanImageForDatabases` walks the final image
  chain's NTFS MFT and reports each hit's partition index mapped to its source
  label. An encrypted full image works with the current job's derived key; an
  encrypted incremental chain (base-image keys are unknown to the post-capture
  scan) is skipped with a warning note. Non-NTFS partitions are skipped
  silently. The image scan is opt-in because a full MFT walk costs time on
  large volumes; it reads the final image, not the live source.

Reporting:

- **`JobResult.databaseFootprints`** is
  `{ kind: 'postgresql'|'mysql'|'sqlite', source, evidence }[]` (`evidence` is
  a forward-slash relative path in the source volume/partition); it is absent
  when there are no findings. Hits also add one warning per `(source, kind)`
  listing up to three evidence paths and the total count. The warning says
  the image is only crash-consistent for that database, **may need crash
  recovery - it is not unusable**, and points to local
  `snapshotHooks`/`snapshotAdapter` (or the database's native backup for
  point-in-time consistency). It never changes backup status or fails the job.
- **`opbs-analytics.json`**: entries persist optional `databaseFootprints`.
- **Fleet check-in**: `destinations[].lastBackupFootprints` is the newest
  analytics entry's valid non-empty footprints, else `null`; optional in the
  schema (older agents and stored check-ins remain valid). Reporting only: no
  status, alert, or policy-enforcement change.
- **Dashboard**: the Consistency column appends ` · DB: kinds` for the newest
  backup and uses the warning colour while footprints are present, with a
  tooltip listing source/evidence (up to three plus count).
- **CLI `fleet status`**: appends
  `, database footprints <kinds> (<count>)` when present.

Recovery drills/runbooks for the detected databases remain Phase C3. Tests:
`test/unit/database-footprints.test.ts` covers marker detection (PostgreSQL,
MySQL/MariaDB, SQLite including `-wal`), probe budgets/skips, Linux
mount-aware probe mapping, warning text/grouping, validation (footprints,
check-ins, policy `databaseScan`), synthetic NTFS volumes and `.opbs` images
(unencrypted and encrypted), job-runner suppression (`off`, engaged hooks),
custom-location image scan, invalid config rejection, and
analytics/fleet/dashboard surfacing.

### C3 - restore drills and runbooks (implemented)

Operator runbooks: **`docs/app-aware-restore-runbooks.md`** (general
pre-restore checklist plus per-adapter PostgreSQL WAL replay, MySQL/MariaDB
InnoDB recovery and SQLite WAL recovery procedures; native database backups
remain the recommended primary backup for point-in-time recovery).

- **Restore/drill provenance**: `resolveRestoreSourceConsistency` /
  `readImageConsistency` resolve the newest applied source image's Phase C1
  provenance from `opbs-analytics.json`. `RestoreJob.sourceConsistency` is set
  by `RestoreEngine.buildJob` and copied into `RestoreJobResult` by the helper
  (success and failure). `DrillOutput` (`drill --json` / `--json-out`),
  `opbs-drill-history.json` (`DrillRecord.sourceConsistency`) and scheduled
  drill records persist it; CLI human output appends the source backup
  consistency, and the restore wizard completion summary shows *Source
  capture: ...* (all 11 renderer languages). Reporting only - missing or
  malformed provenance never affects restore/drill behavior.
- **Multi-volume recovery tests** (`test/unit/app-aware-recovery.test.ts`):
  - Probe/delta provenance, `RestoreEngine.buildJob` -> helper result, drill
    history persistence.
  - Real SQLite WAL recovery: a live WAL-mode database (auto-checkpoint off,
    committed rows in `-wal`) is captured as two partitions (data + WAL) in
    one job guarded by the real `sqlite` snapshot adapter, restored through
    `runRestoreJob` into separate target files, and reopened with `node:sqlite`
    to verify WAL replay; the data-volume-only control loses the uncheckpointed
    rows.
  - Docker-gated real recovery drills (`OPBS_TEST_DOCKER_DB=1`, CI
    `verify.yml` `app-recovery` job): PostgreSQL 16 with data and `pg_wal` on
    separate volumes, snapshotted under `pg_backup_start`/`pg_backup_stop`
    (non-exclusive backup: no `backup_label` in the live PGDATA) and restored
    into fresh volumes with the stale `postmaster.pid` removed (and any stale
    `backup_label`/`tablespace_map` stripped), verifying WAL replay of rows
    committed after the start checkpoint; MySQL 8.0 with data and
    `innodb_log_group_home_dir` redo on separate volumes, snapshotted under
    `LOCK INSTANCE FOR BACKUP`, restored with stale pid files removed and
    verified for InnoDB crash recovery of committed rows.
- **No fleet distribution**: hooks/adapters remain rejected in fleet policies;
  check-ins report provenance (`lastBackupConsistency`,
  `lastBackupFootprints`) and outcomes (drill history) only.

## Desktop GUI

- **Backup Wizard** (Advanced options), the **Schedules** editor (Advanced options) and
  **Config Builder > Backup > Advanced options** include an *App-aware capture*
  editor:
  - Database footprint detection: `common` (default), `image` (deep NTFS
    scan) or `off`.
  - Database quiesce guard: none, built-in adapter (`PostgreSQL` / `MySQL /
    MariaDB` / `SQLite` with host/port/user/database/password file/lock mode/
    timeout/on-release failure) or custom pre/post hooks (absolute command,
    one arg per line, optional cwd, timeout, post-failure policy).
  - Passwords are never entered into the job: the adapter's `passwordFile`
    field only names an absolute local file read by the helper. Hooks and
    adapters stay local-only; fleet policies still reject them.
- Backup profiles and scheduled backups (including the unattended Windows
  task config) persist these fields. Config Builder also round-trips
  hand-written `snapshotHooks`/`snapshotAdapter`/`databaseScan` keys loaded
  from existing JSON.
- The **Backup Wizard completion panel** shows the capture consistency
  provenance (`mode`, adapter/live counts) and the result's warnings - including
  Phase C2 database footprint warnings and hook/adapter release failures - so
  the operator sees them immediately instead of only in logs/notifications.
  The **Restore Wizard completion panel** shows the source capture provenance
  (Phase C3). The fleet web dashboard remains the cross-machine view.

## Validation checklist

Phase A:

1. `npm run verify` passes.
2. `test/unit/snapshot-hooks.test.ts` passes (validation, real child
   processes, ordering, failure release, fleet rejection).
3. Existing backup/job-runner tests remain green (no hooks means unchanged
   behavior and result shape).
4. Manual/VM check: a hook script writes `pre`/`post` markers around a VSS
   snapshot and a Linux live capture; verify ordering and result metadata.
5. Security check: a policy containing `snapshotHooks` is marked invalid by
   fleet auto-apply and never executes a command.

Phase B:

6. `test/unit/snapshot-adapters.test.ts` validation matrix + job-runner
   adapter lifecycle tests pass (Windows snapshot ordering, Linux live-capture
   ordering, start failure, snapshot failure release, release fail/warn,
   malformed adapter, hooks+adapter mutual exclusion, fleet rejection).
7. Real SQLite tests pass locally and in CI (`node:sqlite` locking, readers
   allowed, writer blocked, release restores writes, missing/directory
   rejection, busy-timeout start failure).
8. `verify.yml` `app-adapters` job passes against real `postgres:16` and
   `mysql:8.0` service containers: PG backup-mode start/stop round-trips with
   an independent client still able to connect and a second cycle succeeding;
   MySQL both lock modes round-trip and `flush-read-lock` blocks another
   session's write until release.
9. Still to validate manually/on hardware: PostgreSQL/MySQL backup + restore
   recovery drills with real data directories/WAL volumes; multi-volume
   snapshot sets spanning data + WAL; long-running write blocking under
   `flush-read-lock`/SQLite on Linux live capture.

Phase C2:

13. `test/unit/database-footprints.test.ts` passes: marker detection
    (`PG_VERSION`/`pg_wal`, `ibdata*`/`ib_logfile*`/`mysql.ibd`,
    `*.sqlite`/`-wal` and SQLite-header `.db`), budgets/skips, Linux
    mount-aware probes, honest warning text, check-in/policy validation,
    synthetic NTFS volumes and `.opbs` images (plain/encrypted), job-runner
    suppression (`off`, engaged hooks), opt-in `"image"` scan of custom
    locations, invalid-config rejection, and analytics/fleet/dashboard
    surfacing.
14. Still to validate manually: probe budget/timing and marker hits against
    real Windows volumes + VSS snapshots (`Program Files`, `ProgramData`,
    `Users`), Linux mounts including separate `/home` and `/var`, and a large
    encrypted full vs incremental chain in `"image"` mode.

Phase C3:

15. `test/unit/app-aware-recovery.test.ts` passes locally: restore/drill
    provenance (analytics lookup, delta selection, `buildJob` ->
    `RestoreJobResult.sourceConsistency`, drill history) and real SQLite WAL
    multi-volume backup/restore recovery (data + `-wal` volumes in one
    adapter-guarded job; data-only negative control).
16. CI `verify.yml` `app-recovery` job passes with `OPBS_TEST_DOCKER_DB=1`:
    real PostgreSQL 16 WAL replay and MySQL 8.0 InnoDB recovery from restored
    data + WAL/redo volumes.
17. Restore runbooks (`docs/app-aware-restore-runbooks.md`) cover per-adapter
    pre-restore checks, multi-volume restore order, PostgreSQL stale
    `postmaster.pid`/`backup_label` removal and WAL replay, MySQL redo
    recovery/pid cleanup and MyISAM repair, SQLite `-wal` recovery, provenance
    reporting and the native-PITR recommendation.
18. Still to validate manually: production multi-terabyte databases, custom
    tablespace/redo paths, MariaDB variants and long-running write load during
    capture; restore wizard display on a real GUI run with provenance present.
19. Desktop GUI exposure: Backup Wizard / Schedules / Config Builder render the
    app-aware capture editor and persist its fields through profiles and
    scheduled/unattended jobs; Backup Wizard completion shows consistency and
    warnings (incl. footprint warnings). Covered by
    `test/unit/app-aware-gui.test.ts` conversion/round-trip tests and the GUI
    click-through build; still needs a manual visual pass in a packaged build.

Phase C1:

10. `test/unit/backup-consistency.test.ts` passes: provenance validation,
    labels, check-in validation, analytics/fleet-report mapping (legacy ->
    `null`), dashboard column, and job-runner modes `vss-writers`,
    `vss-crash`, `mixed`, `live-crash`.
11. Hook/adapter tests assert `local-hooks` / `snapshot-adapter` provenance
    with the right snapshot/live partition counts.
12. Still to validate manually: dashboard rendering with a real 500-machine
    fleet including mixed legacy/new agents, and CLI `fleet status` output.
