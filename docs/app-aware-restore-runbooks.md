# App-aware backup restore runbooks (Phase C3)

Operator guidance for restoring the PostgreSQL, MySQL/MariaDB and SQLite
volumes captured by OPBS application-aware backups (`docs/app-aware-backup.md`).
These runbooks cover **recovery after restoring the OPBS image volumes**; they
do not replace each database's own documentation or its native backup tooling.

> **Golden rule:** restore **all** database volumes (data plus WAL/redo/log and
> tablespace volumes) from the **same backup chain and point in time**. Mixing a
> data volume from one backup with a WAL/redo volume from another is not a
> supported recovery.

## Before restoring any database

1. **Verify the image/chain first.** Run `opbs verify` (and `opbs fscheck` for
   `.opbs` images) or use a restore drill before overwriting production
   volumes. Do not restore from a chain the tool cannot verify.
2. **Check the source capture provenance.** `opbs restore --json` reports
   `sourceConsistency` (the Phase C1 `BackupConsistency` object of the newest
   source image in the chain, read from `opbs-analytics.json`). The restore
   wizard shows it as *Source capture: ...*; `opbs drill --json` /
   `--json-out` and `opbs-drill-history.json` persist `sourceConsistency` too.
   - `snapshot-adapter` / `local-hooks`: an application quiesce guard was held
     across the capture. Still follow the database-specific recovery below.
   - `vss-writers`, `vss-crash`, `mixed`, `live-crash`: for a non-VSS-aware
     database this is at best **crash-consistent**. Phase C2 may also have
     recorded `databaseFootprints` warnings for that backup. Expect crash
     recovery and validate data before returning the service to users; where
     point-in-time recovery matters, restore a native database backup instead.
   - No `sourceConsistency`: older backup, Macrium image, or analytics missing.
     Treat the capture as unknown/crash-consistent and validate accordingly.
3. **Stop the database service** (and disable service auto-start until the
   recovery is complete). Do not let a database start half-way through a
   multi-volume restore.
4. **Restore every captured database volume together.** A separate volume for
   WAL, redo logs, binlogs or tablespaces must be restored to a path that
   matches the restored configuration (the same drive letter / mount point /
   symlink target the database expects). Restore file ownership and permissions
   to the database service account.
5. Start the database, watch its recovery output, then run integrity and
   application checks. Take a fresh verified backup before resuming normal
   backup rotation.

If the backup finished with a Phase C2 *database footprint* warning and no
guard was engaged, there may be uncommitted/partially written pages in the
image. Follow the crash-recovery path below; if the database does not recover,
keep the failed data directory and logs for diagnosis rather than deleting WAL
or redo files.

## PostgreSQL

### What the snapshot contains

- The PostgreSQL data directory (`PGDATA`) **and** `pg_wal` (which may be a
  symlink to a separate WAL volume), plus any tablespaces (restore them to the
  paths recorded in `pg_tblspc`).
- When `snapshotAdapter` type `postgresql` ran, `pg_backup_start()` forced a
  fast checkpoint at the start and recorded that WAL starts here. The protocol
  is PostgreSQL's **non-exclusive** backup: the backup label is returned by
  `pg_backup_stop()` (which OPBS runs after the snapshot/capture) for a backup
  tool to store, and is **not** written into the live `PGDATA`. The snapshot
  therefore normally contains no `backup_label`; it contains the checkpointed
  data files and the `pg_wal` segments written up to the freeze.
- A live snapshot also contains the source server's `postmaster.pid` (and
  possibly `postmaster.opts`); a stale `postmaster.pid` must be removed before
  starting the restored server. If a `backup_label`/`tablespace_map` happens
  to be present (for example from an old exclusive backup or a leftover), see
  step 3.
- A `local-hooks` pre/post pair or an unguarded capture may not have run
  PostgreSQL's backup functions at all; PostgreSQL then performs ordinary
  crash recovery from the checkpoint in `pg_control`.

### Restore procedure

1. Stop PostgreSQL. Restore the data volume, the `pg_wal` volume (or its
   symlink target) and all tablespace volumes from the same backup chain.
2. Restore ownership to the `postgres` operating-system user (directory mode
   `0700` for `PGDATA`) and ensure `pg_wal` resolves to the restored WAL volume.
   Remove `PGDATA/postmaster.pid` (and any stale `postmaster.opts`) left over
   from the live source instance.
3. **Do not keep a stale backup label.** Normally the OPBS snapshot has no
   `backup_label` because `pg_backup_stop()` returns it after the snapshot; the
   end-of-backup WAL record written by `pg_backup_stop()` is therefore also
   absent from the restored WAL. If a `PGDATA/backup_label` (and
   `PGDATA/tablespace_map`) is present, delete it before starting so
   PostgreSQL performs normal crash recovery instead of waiting forever for an
   end-of-backup record that is not in the image.

   (Advanced point-in-time recovery exception: if you have an external WAL
   archive that contains the end-of-backup record and all later WAL up to a
   chosen target, keep `backup_label`, configure `restore_command` /
   `recovery.signal` and recover to the target as usual. That requires an
   archive captured *after* the snapshot; the OPBS image alone does not carry
   it.)
4. Start PostgreSQL and inspect its log:
   - `database system was interrupted; last known up at ...`
   - `redo starts at ...` / `consistent recovery state reached`
   - the database opens for connections and accepts reads.

   PostgreSQL replays the copied WAL from the checkpoint in `pg_control` to
   the last complete record present in the restored WAL, then completes crash
   recovery. Never delete WAL segments from the restored `pg_wal` before
   startup: they are the recovery log.
5. Verify:
   - `SELECT pg_is_in_recovery()` returns `false` (or wait for promotion if
     you intentionally configured a standby/PITR flow).
   - Connect as the application role and run row counts on critical tables;
     `REINDEX DATABASE` / `ANALYZE` if needed.
   - Check the server log for `invalid checkpoint record`, `could not locate a
     valid checkpoint record`, `requested recovery stop point` or
     `end-of-backup record` errors. If recovery does not reach a consistent
     state, check that the restored `pg_wal` volume really contains the
     segments from before the checkpoint and that `PG_VERSION`, `pg_control`
     and tablespaces all come from the same backup.
6. If the instance is healthy, re-enable service startup, run application
   smoke tests, and take a fresh verified backup.

### Point-in-time recovery note

OPBS captures the database's own backup label but does not ship WAL archive
management. For PITR (for example up to a transaction before an accidental
DELETE), use a native solution (`pg_basebackup` + continuous WAL archiving,
pgBackRest, etc.) as the primary backup and keep its WAL archive continuous.
The OPBS multi-volume image is designed for restoring a consistent
point-in-time copy of the complete server, not for replaying an arbitrary
transaction target.

## MySQL / MariaDB

### What the snapshot contains

- The MySQL data directory: `ibdata*`, `mysql.ibd`, per-table `*.ibd` files,
  undo tablespaces, `#innodb_redo` (MySQL 8.0.30+) or `ib_logfile*` for older
  InnoDB, and the grant/system tables. The redo log directory can be on a
  separate volume (`innodb_log_group_home_dir`); binlogs may also live on a
  separate volume when configured.
- With `snapshotAdapter` type `mysql`, `lockMode: "instance"` holds
  `LOCK INSTANCE FOR BACKUP` across the snapshot (allows DML, blocks DDL and
  backup-conflicting operations; InnoDB redo covers the consistent recovery
  point). `lockMode: "flush-read-lock"` holds `FLUSH TABLES WITH READ LOCK`
  across the snapshot, blocking writes for MyISAM/older MariaDB consistency.

### Restore procedure

1. Stop `mysqld`/`mariadbd`. Restore the data directory **and** the redo-log
   directory (`innodb_log_group_home_dir`; `#innodb_redo` / `ib_logfile*`) **and**
   any separate binlog/undo volumes from the same backup chain to paths that
   match the restored configuration. Remove any stale `*.pid` file copied from
   the live data directory.
2. Restore ownership to the `mysql` service account and preserve the directory
   layout. Make sure `innodb_log_group_home_dir` points at the restored redo
   volume and that the redo files are writable by the service account.
3. Do **not** delete or replace InnoDB redo log files before the first start.
   InnoDB crash recovery needs them. If the server starts in a normal state,
   the error log should show crash recovery / redo application before InnoDB
   opens for use.
4. Start `mysqld` and watch the error log (or `journalctl -u mysql` /
   `mariadb`):
   - `Starting crash recovery`
   - `InnoDB: ... recovery ...`
   - the server accepts connections.
5. Verify:
   - Connect and run `CHECK TABLE` / `mysqlcheck --all-databases` on critical
     tables; run application row counts.
   - For MyISAM tables, run `REPAIR TABLE` (or offline `myisamchk`) if the
     server reports them as crashed; MyISAM has no redo log, which is why
     `flush-read-lock` is the safer mode for MyISAM-only servers.
   - Check `SHOW ENGINE INNODB STATUS` for recovery/error messages.
6. Avoid `innodb_force_recovery > 0` unless normal startup cannot recover. If
   you must use it, start read-only, dump every database, and rebuild a clean
   instance; do not treat a forced-recovery instance as production-ready.
7. If the instance is healthy, re-enable service startup, run application
   smoke tests, and take a fresh verified backup.

### Point-in-time recovery note

Use native tooling for PITR: `mysqldump --single-transaction` / `mysqlpump`,
Percona XtraBackup or MySQL Enterprise Backup plus continuous binary logs
(`mysqlbinlog` replay). OPBS restores a whole-server crash-consistent copy;
it does not ship binlog replay automation.

## SQLite

### What the snapshot contains

- The main database file (`*.sqlite`, `*.sqlite3`, `*.db`, ...) plus, in WAL
  mode, its sibling `-wal` file (and optionally `-shm`). SQLite requires the
  `-wal` file to have the same basename and directory as the main database.
- A `snapshotAdapter` type `sqlite` holds `BEGIN IMMEDIATE` on each configured
  database across the snapshot/capture (readers allowed, writers blocked) and
  releases with `ROLLBACK`; it never modifies the database. A WAL-mode
  database keeps recent committed transactions in `-wal` until a checkpoint.

### Restore procedure

1. Stop the application using the database (stop the service/process pool).
2. Restore the main database file and its `-wal` file together into the same
   directory, preserving the exact file names. Do not restore an old `-shm`
   from a different capture; remove a stale `-shm` if one is present — SQLite
   rebuilds it from the WAL. Keep the restored `-wal` file.
3. Ensure the directory is writable by the SQLite process (WAL recovery needs
   to create the shared-memory file and checkpoint).
4. Open the restored database with SQLite (a normal application start or
   `sqlite3 <file>`):
   - SQLite automatically recovers committed frames from `-wal` and builds
     `-shm`; `PRAGMA integrity_check;` should return `ok`.
   - Run `PRAGMA wal_checkpoint(TRUNCATE);` only **after** verifying the
     recovered data, then force a backup/checkpoint cycle as appropriate.
5. Verify application-level queries and row counts. If the database is healthy,
   restart the application and take a fresh verified backup.

If only the main database file is restored without its `-wal`, every committed
transaction that had not yet been checkpointed into the main file is lost
(or the file may have no schema yet). Restore both volumes from the same
backup.

### Point-in-time recovery note

Use SQLite's `.backup` / `VACUUM INTO` or application-level export/backup for
independent native copies and point-in-time snapshots. OPBS multi-volume
images preserve a consistent copy of the database and WAL for crash recovery.

## Fleet and automation boundary

- Hooks and built-in adapters remain **local-only** configuration; fleet
  policies continue to reject `snapshotHooks` and `snapshotAdapter`. No
  fleet-distributed policy can execute a command, run a runbook, or receive a
  database password/connection string.
- Fleet check-ins report provenance and outcomes only: backup
  `lastBackupConsistency` / `lastBackupFootprints`, and restore-drill history
  (`sourceConsistency` is stored locally in `opbs-drill-history.json`).
- Restoring a database still requires operator action for database-specific
  startup, crash recovery and verification as described above.

## Validation tests (Phase C3)

- `test/unit/app-aware-recovery.test.ts`:
  - restore/drill provenance (`readImageConsistency`, newest-delta resolution,
    `RestoreEngine.buildJob` -> `RestoreJobResult.sourceConsistency`,
    `DrillRecord.sourceConsistency` in `opbs-drill-history.json`);
  - real SQLite WAL recovery from two volumes (data + `-wal`) captured in one
    adapter-guarded OPBS backup job, restored through the real restore helper;
    the negative control (data volume only) loses the uncheckpointed rows;
  - opt-in Docker recovery drills (`OPBS_TEST_DOCKER_DB=1`, CI `app-recovery`
    job): PostgreSQL 16 data + `pg_wal` volumes snapshotted under
    `pg_backup_start`/`pg_backup_stop`, restored into fresh volumes with
    stale `postmaster.pid` removed (and any stale `backup_label` stripped),
    and verified for WAL replay of rows committed after the start checkpoint;
    MySQL 8.0 data + redo-log volumes snapshotted under
    `LOCK INSTANCE FOR BACKUP`, restored into fresh volumes with stale pid
    files removed, and verified for InnoDB crash recovery of committed rows.
- Still requires production/manual validation: real vendor databases with
  multi-terabyte volumes, custom tablespaces, MariaDB versions, MyISAM repair
  paths, and long-running write load during capture.
