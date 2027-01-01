import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { execFileSync } from 'child_process';
import { DiskEnumerator } from '../utils/disk-enumerator';
import { ImagingEngine } from '../imaging/backup-engine';
import type { BackupJobConfig } from '../imaging/backup-engine';
import { RestoreEngine, resolveRestoreSourceConsistency } from '../imaging/restore-engine';
import { defaultVmDiskOutputPath, planVmDiskConversion } from '../imaging/vm-disk';
import { CloneEngine } from '../imaging/clone-engine';
import { summarizeImage } from '../imaging/restore-engine';
import type { RestoreJobConfig } from '../imaging/restore-engine';
import { verifyImage, readImageInfo, deriveImageKey, scanPartialImage, DEFAULT_BLOCK_SIZE } from '../imaging/image-format';
import { applyRetention, planRetention, scanBackupDirectory, pickDrillImage, groupIntoChains, writeManifest, selectImagesForVerify, RetentionPlan } from '../backup/retention';
import { checkDiskHealth } from '../utils/disk-health';
import { registerScheduledTask, removeScheduledTask, listScheduledTasks } from '../utils/task-scheduler';
import { decryptSecret, isSecretEncrypted } from '../utils/secret-store';
import { isJobPriority, type JobPriority } from '../utils/process-priority';
import {
  backupConsistencyError,
  formatBackupConsistency,
  type BackupConsistency
} from '../backup/consistency';
import { dispatchHelperJob } from '../helper/job-runner';
import { createStyle } from './console-style';
import type { BackupWizardDeps, RecoveryMenuDeps, WizardDeps } from './restore-wizard';
import { launchElevatedJob } from '../helper/launcher';
import type { PipeClient } from '../utils/pipe-ipc';
import { winfspAvailable } from '../imaging/mount-manager';
import { JobResult } from '../imaging/imaging-job';
import type { JobProgress, RestoreJobProgress, RestoreJob, RestoreTarget } from '../imaging/imaging-job';
import { locateAdk, peArchForProcess } from '../utils/adk';
import { createRecoveryMedia, resolveNodeExe, smokeMediaPayload } from '../utils/winpe-media';
import { openAnyBrowse, listDirectory, extractPath, formatTimestamp, resolvePath, ExtractProblem } from '../imaging/fs/file-browse';
import { detectMacriumFormat, readMacriumImage, readMacriumImageSummary, macriumJobKey, macriumUnsupportedReason } from '../imaging/mrimg';
import { SftpStore } from '../utils/sftp';
import { FtpStore } from '../utils/ftp';
import { WebDavStore } from '../utils/webdav';
import { OneDriveStore } from '../utils/onedrive';
import { GDriveStore } from '../utils/gdrive';
import { isNonFilesystemLocation, detectFilesystemType, getMaxFileSizeForFs } from '../utils/location';
import { cloudStoreFromLocation } from '../utils/cloud-store';
import { materializeImageFromCloud, isCloudImageLocation, type StagedCloudImage } from '../imaging/cloud-restore';
import { applyRetentionS3, planRetentionS3 } from '../backup/retention-s3';
import { loadNative } from '../utils/native-loader';
import { NativeImagingApi } from '../imaging/imaging-job';
import { computeAnalytics } from '../utils/backup-analytics';
import { scrubDirectory, classifyImage } from '../imaging/scrub';
import { buildParity, verifyParity, repairParityBlock, paritySidecarPath } from '../imaging/parity';
import { buildChainHealthReport } from '../backup/chain-health';
import { detectTamper } from '../utils/tamper';
import { buildStorageHealthReport } from '../utils/storage-health';
import { runDiskPerfTest, assessWriteSpeed } from '../utils/disk-perf';
import { queryVssServiceState, normalizeVolumeRoot, VssJob, VssJobResult } from '../utils/vss';
import { flagValue, flagValues } from './flags';
import { systemPower } from '../utils/system-power';
import { resolvePassphrase, resolveLuksPassphrase } from './passphrase';
import { cmdRepo, finalizeBackupRepo, parseLockDays } from './repo';
import { cmdFleet } from './fleet';
import { collectDoctorReport, formatDoctorReport } from '../utils/doctor';
import { cmdMigrate } from './migrate';
import { cmdFiles } from './files';
import { isRepository } from '../imaging/repository';
import { openRepoSession, type RepoSession } from '../imaging/repo-s3';
import { compactChain } from '../imaging/compact-engine';
import { compactCloudChain } from '../imaging/cloud-compact';

const diskEnumerator = new DiskEnumerator();
const imagingEngine = new ImagingEngine(diskEnumerator);
const restoreEngine = new RestoreEngine(diskEnumerator);
const cloneEngine = new CloneEngine(diskEnumerator);

export interface CliOptions {
  json: boolean;
}

export interface CommandContext {
  argv: string[];
  opts: CliOptions;
}

export async function runCli(args: string[]): Promise<number> {
  const [command, ...rest] = args;
  if (!command || command === 'help' || command === '--help' || command === '-h') {
    printHelp();
    return 0;
  }

  const opts: CliOptions = { json: rest.includes('--json') };
  const cleanArgv = rest.filter((a) => a !== '--json');
  const ctx: CommandContext = { argv: cleanArgv, opts };

  try {
    switch (command) {
      case 'disks':
        return await cmdDisks(ctx);
      case 'partitions':
        return await cmdPartitions(ctx);
      case 'list':
        return await cmdList(ctx);
      case 'resume-list':
        return await cmdResumeList(ctx);
      case 'backup':
        return await cmdBackup(ctx);
      case 'restore':
        return await cmdRestore(ctx);
      case 'vm-disk':
        return await cmdVmDisk(ctx);
      case 'wizard':
        return await cmdWizard(ctx);
      case 'drill':
        return await cmdDrill(ctx);
      case 'analytics':
        return cmdAnalytics(ctx);
      case 'clone':
        return await cmdClone(ctx);
      case 'verify':
        return await cmdVerify(ctx);
      case 'fscheck':
        return await cmdFsCheck(ctx);
      case 'scrub':
        return await cmdScrub(ctx);
      case 'parity':
        return await cmdParity(ctx);
      case 'chain':
        return await cmdChainCheck(ctx);
      case 'compact':
        return await cmdCompact(ctx);
      case 'tamper':
        return await cmdTamperCheck(ctx);
      case 'storage-health':
        return await cmdStorageHealth(ctx);
      case 'anomalies':
        return await cmdAnomalies(ctx);
      case 'perf':
        return cmdPerf(ctx);
      case 'vss':
        return await cmdVss(ctx);
      case 'schedule':
        return await cmdSchedule(ctx);
      case 'prune':
        return await cmdPrune(ctx);
      case 'repo':
        return await cmdRepo(ctx);
      case 'fleet':
        return await cmdFleet(ctx);
      case 'files':
        return await cmdFiles(ctx);
      case 'health':
        return await cmdHealth(ctx);
      case 'doctor':
        return await cmdDoctor(ctx);
      case 'media':
        return await cmdMedia(ctx);
      case 'recovery':
        return await cmdRecovery(ctx);
      case 'mrimg':
        return await cmdMrimg(ctx);
      case 'migrate':
        return await cmdMigrate(ctx);
      case 'browse':
        return await cmdBrowse(ctx);
      case 'extract':
        return await cmdExtract(ctx);
      case 'store':
        return await cmdStore(ctx);
      case 'usn-changes':
        return await cmdUsn(ctx);
      case 'mount':
        return await cmdMount(ctx);
      case 'bitlocker':
        return await cmdBitlocker(ctx);
      case 'new-config':
        return cmdNewConfig(ctx);
      case 'smoke-selfcheck':
        return cmdSmokeSelfcheck(ctx);
      default:
        console.error(`Unknown command: ${command}`);
        printHelp();
        return 1;
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    return 1;
  }
}

function printHelp(): void {
  // prettier-ignore
  console.log(`OPBS (Open Pickle Backup System) CLI

Usage: <app> --cli <command> [options]

Commands:
  disks                                  List physical disks.
  partitions <diskIndex>                 List partitions on a disk.
  list [directory]                       List backups in a directory (default: backup location).
  resume-list [directory]                List interrupted (resumable) images in a directory
                                         (default: backup location). Shows how many frames were
                                         already written so a later backup --resume can continue.
  backup <config.json> [--elevated] [--zstd] [--threads N] [--read-lanes N] [--priority normal|below-normal|idle] [--used-blocks-only] [--resume]
                           [--usn] [--usn-full-scan-threshold PCT] [--vss-crash-consistent] [--read-unlocked-volume-no-vss] [--repo <dir>] [--lock-days N]
                           Run a backup job (config as JSON file). With --repo, the image is
                           written into the repository's images/ directory and journaled as
                           immutable for --lock-days days (default: the repository default).
                           --usn reads only NTFS-journal-changed blocks for incrementals;
                           --usn-full-scan-threshold PCT (0-100) gives up on the journal
                           when it flags more than PCT% of a partition (implies --usn).
                           --vss-crash-consistent skips VSS writer coordination for a faster
                           crash-consistent snapshot (not application-consistent).
                           --read-lanes N (2-8) keeps N source reads in flight; experimental,
                           default is one read at a time.
                           --priority normal|below-normal|idle sets the job process CPU
                           priority (default: normal). Lower priorities leave more CPU for
                           other work while a backup/restore/clone/drill runs.
                            --read-unlocked-volume-no-vss reads unlocked BitLocker volume devices
                            from boot media in decrypted form without VSS (no USN); expect no
                            point-in-time guarantee.
                           Local app quiesce hooks: optional "snapshotHooks" in the config
                           ({pre, post, onPostFailure}) run an absolute command+args (no shell)
                           before/after the snapshot; local-only, rejected in fleet policies.
                           Built-in local "snapshotAdapter" (postgresql/mysql/sqlite) holds the
                           database's own quiesce session across the snapshot; passwords come
                           from passwordFile, never policy payloads; local-only as well.
                           Optional "databaseScan": "common" (default, bounded probes of common
                           DB paths), "image" (also walk the final image MFT for custom paths),
                           or "off"; warnings only, never fails the backup.
  restore <config.json> [--elevated] [--threads N] [--priority normal|below-normal|idle] [--restore-delta full|exact|ntfs] [--layout P:OFF[:SIZE],...] [--table-scheme gpt|mbr|auto] [--confirm-layout] [--no-write-table] [--acknowledge-same-disk] [--adapt-drivers <dir,...> [--adapt-windows-root <path>] [--adapt-allow-unsigned] [--adapt-repair-boot-services] [--adapt-reset-pnp] [--adapt-refresh-boot [--adapt-boot-firmware uefi|bios] [--adapt-boot-root <path>]]]] Run a restore job (config as JSON file; imagePath accepts .opbs, .mrimgx, and .mrimg).
                                     --adapt-drivers injects offline Windows storage/chipset/NIC drivers after the restore (DISM /Add-Driver; ReDeploy-style hardware adaptation).
                                     --adapt-refresh-boot refreshes the restored ESP/system partition boot files with bcdboot after adaptation (uses the restored ESP/system partition or --adapt-boot-root).
  vm-disk <image> [output.vhdx] [--type dynamic|fixed] [--size-gb N] [--overwrite] [--passphrase-file <path|->|--passphrase p] [--elevated] [--threads N] [--priority normal|below-normal|idle] [--json]
                                     One-click convert an image (.opbs/.mrimgx/.mrimg) into a bootable VM disk (.vhdx/.vhd): restores every partition into a fresh, auto-sized VHDX with a GPT/MBR table and ESP type, no disk or partition selection. Writes to a sibling temp file and moves it into place only after success; --size-gb overrides the auto size, --type fixed pre-allocates, --overwrite replaces an existing output only on success.
  wizard [--restore] [--backup] [--destination <path>]
                                     Interactive recovery menu (restore wizard, backup wizard,
                                     read-only check, shell, reboot/shutdown). --restore goes
                                     straight to the guided restore wizard and --backup to the
                                     guided backup wizard (used by the Linux rescue media);
                                     --destination presets the backup target path. Scans drives and
                                     mounted media for .opbs/.mrimgx/.mrimg images, picks a target disk
                                     and partitions, preflights, asks for confirmation, then restores
                                     with live progress. Run as administrator/root for disk writes.
  drill <config.json> [--elevated] [--priority normal|below-normal|idle] [--json-out FILE]  Restore the newest image in a directory
  drill --dir <dir> --disk <targetDiskIndex> [--verify] [--elevated] [--priority normal|below-normal|idle] [--json-out FILE]
                           Restore drill: writes an image to a scratch disk, reads it
                           back, and validates the filesystems so "restores work" is
                           proven. Exits 0 only when the restore AND validation pass.
                           Without a config it drills the newest unencrypted image in
                           <dir>; encrypted images are skipped.
  analytics [directory]              Compute backup analytics: chain efficiency,
                                     compression ratios, total disk vs image size,
                                     and estimated restore time.
                                     (default: backup location).
  clone <config.json> [--elevated] [--priority normal|below-normal|idle] [--used-blocks-only] [--layout P:OFF[:SIZE],...] [--table-scheme gpt|mbr|auto] [--confirm-layout] [--no-write-table] [--acknowledge-same-disk]
                           Clone live partitions to a different local disk.
  verify <image.opbs> [--passphrase p] Verify a single image (no elevation needed).
  verify --dir <directory> [--scope newest|all] [--passphrase p] [--json-out FILE]
  fscheck <image.opbs> [--partition N]  Check filesystem consistency: do the file
                                         runlists agree with the allocation map?
                                         Catches internally inconsistent images that
                                         block verification cannot see.
                                         Verify images in a directory.
  scrub --dir <directory> [--scope newest|all] [--repair] [--passphrase p] [--json] [--json-out FILE]
                                         Idle scrub: read back every block of every image
                                         and report bit-rot per block. With --repair, blocks
                                         with a .opar sidecar are rebuilt from XOR parity
                                         (a corrupt block is fixed, not just reported) and
                                         the image is re-verified. Without parity data the
                                         image is reported as unprotected.
  parity build <image.opbs>              Build/rebuild the XOR parity sidecar (.opar).
  parity verify <image.opbs>             Recompute group parity and flag mismatches.
  parity repair <image.opbs> [--block N] Rebuild a corrupted block from its parity group
                                         (default: repair every block flagged by a verify).
  chain check --dir <directory> [--json] Check restore-chain integrity: every incremental's
                                         base image must still be present. Missing delta
                                         bases (silent deletes) are reported per chain and
                                         the command exits 1 when any chain is broken.
  compact <image|s3://…|sftp://…|ftp://…|webdavs://…> [--remove-source] [--dry-run]
           [--repo-keyfile <file>] [--repo-passphrase <p>] [--region <r>]
                                         Compact a delta chain into a single new image.
                                         Any chain member names the whole chain. The
                                         composed (newest-wins) blocks are relocated into
                                         one verified image; encrypted chains are
                                         re-encrypted under a fresh key (needs the
                                         passphrase). --remove-source deletes the old
                                         chain after the new image is in place; --dry-run
                                         only prints the plan. Repository and Macrium
                                         images are refused.
  tamper check --dir <directory> [--json] Compare the directory against the last-known-good
                                         manifest: missing images, size-changed images, and
                                         unexpected .opbs files are reported (ransomware /
                                         external modification detection). Exits 1 on drift.
  storage-health --dir <directory> [--json]
                                         Storage health dashboard: capacity, restore-chain
                                         integrity, verification/scrub/drill coverage, parity
                                         protection, tamper drift, SMART health of the backing
                                         drive, and a 0-100 reliability score. Exits 1 for an
                                         at-risk destination.
  anomalies check --dir <directory> [--json]
                                         Detect backup deviations: the latest run is compared
                                         against a robust baseline built from the analytics
                                         history (opbs-analytics.json) — size blow-ups/drops
                                         (type-aware for full vs delta), compression-ratio
                                         collapse, throughput collapse, and backups that stopped
                                         arriving. Exits 1 when an anomaly is found.
  perf --dir <directory> [--size MB] [--json]
                                          Non-destructive disk write/read performance test on a
                                          destination: writes a scratch file (default 256 MiB),
                                          fsyncs, reads it back, then deletes it. Reports
                                          sustained sequential write/read MiB/s and stores the
                                          result in opbs-perf.json for the storage-health score.
                                          Exits 1 when the test cannot run or is unreachable.
  vss status                              Report the VSS service state and start type (no
                                          elevation).
  vss writers                             List VSS writers and storage providers (elevated).
                                          Exits 1 when a writer is unstable or vssadmin fails.
  vss smoke-test <volume>                 Create + immediately delete a shadow copy on
                                          <volume> (e.g. C:\\ or C:) to prove VSS works
                                          end-to-end (elevated).
  vss start | vss stop                    Start or stop the Volume Shadow Copy service
                                          (elevated).
  vss repair [--yes]                      Re-register the core VSS DLLs and start the service
                                          if stopped (elevated). Requires --yes.
  schedule install-backup <name> --config <config.json> [--time HH:MM|--on-login] [--as-system] [--run-as-user]
  schedule install-verify <name> --dir <dir> [--scope newest|all] [--time HH:MM|--on-login] [--run-as-user]
  schedule install-drill <name> --dir <dir> --disk <targetDiskIndex> [--verify] [--time HH:MM|--on-login] [--run-as-user]
  schedule install-checkin <name> --server <url> [--settings <file>] [--token-file <f>|--token <t>] [--dir <dir>]... [--no-media] [--auto-apply]
                                          Register a scheduled fleet check-in (daily --time HH:MM, default
                                          02:00, or --on-login). With --settings the task just references a
                                          JSON settings file (short command line, token stays off the task;
                                          put "autoApply": true inside to auto-apply policies); inline mode
                                          embeds --server/--token-file/--dir/--auto-apply instead.
  schedule list                          List Windows scheduled tasks.
  schedule remove <name>                 Delete a scheduled task.
  prune <directory> [options]            Apply retention/GFS policy. Never runs inside a
                                         repository — use 'repo prune' there.
  repo init <dir> [--lock-days N] [--remote s3://…] [--remote-lock MODE]
                                         Create an immutable repository: append-only signed
                                         journal + OS-level delete protection on every image.
                                         Default lock is 30 days. The signing key stays OUTSIDE
                                         the repository (keyfile in ~/.opbs/repo-keys, or
                                         passphrase-derived — nothing stored). Back the key up:
                                         without it the journal cannot be signed or verified.
                                         --remote mirrors image volumes to s3://bucket/prefix
                                         (AWS_* env creds); --remote-lock GOVERNANCE|COMPLIANCE
                                         adds S3 Object Lock retention equal to the journal
                                         lock, so the WORM copy outlives the backup machine.
  repo list <dir> [--json]               List repository images with lock/unlock/expiry state.
  repo audit <dir> [--json] [--json-out F] [--anchor t]
                                         Read-only audit report: header, journal chain and
                                         signatures, image lock state and file presence,
                                         orphans, optional anchor. Exits 1 when failed.
  repo verify <dir> [--fast] [--anchor t] Verify journal chain + signatures and re-hash every
                                         image (catches tampering, truncation, silent
                                         encryption). --fast checks sizes only. --anchor
                                         <target> also compares the journal against an
                                         off-box snapshot (detects rollback). Exits 1 on any
                                         problem. Without the key only structure is checked.
  repo anchor <dir> --to <target>         Snapshot header + journal off-box (local directory,
                                         s3://bucket/prefix or sftp://host/path). After a
                                         local journal rollback, 'repo verify --anchor'
                                         reports it. Anchor targets are written under
                                         <target>/<repo-id>/opbs-repo.anchor.
  repo prune <dir> [--dry-run] [--json]  Delete images whose lock expired or that were
                                         explicitly unlocked. Locked images are never touched;
                                         a chain root waits for all of its deltas.
  repo unlock <dir> <image|--all>        Audited escape hatch: append an unlock record and drop
                                         the OS protection so the image can be pruned or
                                         deleted manually. Afterwards run 'repo prune'.
  fleet report [--dir <dir>]... [--group <name>]... [--no-media] [--json]
                                          Build this machine's fleet check-in: per-destination
                                          backup health (chains, last run, anomalies, restore
                                          drills) plus a SMART disk inventory. Exits 1 when the
                                          derived machine status is critical. Without --dir the
                                          recent backup destinations are scanned.
  fleet checkin --server <url> [--settings <file>] [--token-file F|--token T] [--dir <dir>]... [--group <name>]... [--no-media] [--auto-apply] [--policy-dir <dir>] [--run-actions] [--dry-run] [--json]
                                          Send the check-in to a fleet server (token also from --settings or
                                          OPBS_FLEET_TOKEN). --settings <file> reads a JSON object
                                          {server, token?, tokenFile?, dirs?, groups?, noMedia?, machineId?,
                                          autoApply?, policyDir?, runActions?} - flags override the file.
                                          --group labels this machine for group-scoped policies and dashboard filters.
                                          --dry-run prints the JSON instead of sending it. With --auto-apply
                                          the machine pulls the server's policies first, applies them
                                          (validate → config file → scheduled backup task) and reports the
                                          result inside the check-in. With --run-actions it first claims any
                                          queued remote actions, runs them (read-only diagnostics, each in a
                                          child process with a timeout) and carries the results back.
  fleet serve [--host H] [--port N] [--data <dir>] [--token T] [--admin-token T] [--tls-cert <pem> --tls-key <pem>] [--stale-days N] [--backup-stale-days N] [--webhook <url>] [--alert-sweep-minutes N]
                                          Run the fleet control server (default http://127.0.0.1:8787):
                                          accepts token-authenticated check-ins, stores one atomic
                                          state file per machine under machines/ and serves the fleet
                                          dashboard plus /api/fleet. Machine and admin tokens are
                                          separate (server-token.txt / admin-token.txt, generated on
                                          first start): check-ins, policy pulls and action claims use
                                          the machine token; policy push and action queue/list use the
                                          admin token. Pass --host 0.0.0.0 to accept check-ins from
                                          other machines; on a LAN use --tls-cert/--tls-key or a TLS
                                          reverse proxy. Only one server can use a data directory at a
                                          time (server.lock). Machines go stale after --stale-days (7)
                                          without a check-in or --backup-stale-days (14, 0 disables)
                                          without a backup. --webhook <url> POSTs a JSON alert
                                          ({text, content, kind, status, reasons, hostname, ...} -
                                          Slack/Discord-compatible) whenever a machine becomes
                                          critical/stale or recovers; machines that stopped checking in
                                          are caught by a sweep every --alert-sweep-minutes (default 5,
                                          0 = check-ins only). Failed deliveries retry.
  fleet inspect [--data <dir>] [--json]   Show fleet data-directory diagnostics (machines/shard
                                          files, policy files, queued actions, snapshot, lock, tokens).
  fleet status --server <url> [--json]    Summarize the fleet from the server: exits 1 when any machine
                                          is critical or has stopped checking in (or backing up).
  fleet policy list --server <url> [--json]
                                          List policy files (backup job configs) the server offers.
  fleet policy pull --server <url> [--out DIR] [--overwrite] [--json]
                                          Download every policy into DIR (default ./fleet-policies);
                                          existing files are kept unless --overwrite.
  fleet policy apply --server <url> [--policy-dir DIR] [--machine-id ID] [--group <name>]... [--dry-run] [--json]
                                          Pull the policies and apply the ones targeted at this machine
                                          (same reconciliation as check-in auto-apply): register/refresh
                                          the scheduled backup tasks, drop removed/non-targeted ones.
                                          --dry-run previews.
  fleet policy push <config.json> --server <url> [--name <name.json>]
                                          Upload a backup job config as a server-side policy
                                          (admin token: --admin-token/--admin-token-file or
                                          OPBS_FLEET_ADMIN_TOKEN). Drop files into
                                          <dataDir>/policies/ on the server to publish them.
                                          Optional policy metadata: fleetTarget {groups?, machines?}
                                          scopes who may apply it; fleetRollout {percent 0-100}
                                          gives a deterministic staged rollout.
  fleet action <verify|scrub|chain|analytics|anomalies|storage-health> --server <url> (--machine <id|*> | --group <name>) --dir <dir> [--scope newest|all]
                                          Queue a read-only diagnostic for a machine, every known
                                          machine (*), or every checked-in machine in a group;
                                          uses the admin token. It runs at each machine's next
                                          check-in - when it has --run-actions - and the result
                                          arrives in the check-in (failures show up as warning
                                          reasons on the dashboard/status). Only whitelisted
                                          read-only commands can ever be queued.
  fleet action queue --server <url>      List the pending action queue (admin token).
  fleet restore assign <machineId> --server <url> --image <path|uri> --disk N --partitions 0,1 --approve [--expires-hours N] [--passphrase-file F] [--layout P:OFF[:SIZE],... --confirm-layout] [--table-scheme gpt|mbr|auto] [--no-write-table] [--acknowledge-same-disk] [--no-verify] [--no-clear-free-space]
                                          Create an explicitly approved, expiring restore-to-local-disk assignment for one machine (admin token). --approve acknowledges the target disk will be overwritten; at most one active assignment per machine. Passphrase is stored in restore-assignments.json on the server (protect the data dir/use TLS).
  fleet restore list --server <url> [--json]
                                          List restore assignments (admin token; passphrases omitted, hasPassphrase flag shown).
  fleet restore revoke <id> --server <url>
                                          Revoke an active restore assignment before it is claimed/completed (admin token).
  fleet restore fetch --server <url> [--settings S|--token-file F|--token T] [--machine-id ID] --out <restore.json> [--overwrite] [--json]
                                          Fetch this machine's approved restore assignment without claiming it and write a static restore config (for external PXE/scripted glue).
  fleet restore run --server <url> [--settings S|--token-file F|--token T] [--machine-id ID] [--dry-run] [--yes] [--config-out <restore.json>] [--elevated] [--priority normal|below-normal|idle] [--json]
                                          Boot-media restore: peek the machine's approved assignment, preflight the image/disk/layout, ask for RESTORE confirmation (or --yes for a pre-approved assignment/media), atomically claim it, restore to the local disk, and report completed/failed back to the server. --elevated runs the restore job in-process (WinPE/Linux rescue).
  health <diskIndex>                     Report SMART/reliability health (no elevation needed).
  doctor [--json]                        Diagnose environment (platform, elevation, VSS, ADK, WinFsp, cloud profiles).
  media smart [--json]                   SMART health inventory of every physical disk:
                                         temperature, SSD wear, unreliable sectors, read errors.
                                         Exits 1 when any disk reports problems. The same check
                                         gates every backup: backups are refused when the drive
                                         they write to reports SMART problems.
  media check                            Verify the WinPE ADK tools are installed.
  media smoke [--node <node.exe>] [--dist <dir>] [--native <addon>]
                                         Stage the media payload headlessly and smoke-test it
                                         (boots the bundled Node + winpe-entry, no elevation).
  media create --iso <OPBS-Rescue-<arch>.iso> --usb <device> --yes [--data-partition]   (Linux)
                                         Write an existing ISO (an OPBS Rescue ISO, amd64 or arm64)
                                         to a whole USB disk device such as /dev/sdb. Destructive:
                                         erases the device. Writes, flushes and verifies the data;
                                         needs root (run in the rescue console or with sudo).
                                         --data-partition (opt-in) adds an exFAT data partition
                                         (OPBS-DATA) in the remaining USB space after the ISO, for
                                         backup images and OPBS-Images on the same stick; needs
                                         mkfs.exfat (exfatprogs). The Linux GUI Recovery Media page
                                         offers the same flow.
  media create --iso <out.iso> [--arch amd64|arm64] [--adk <root>] [--node <node.exe>]
                                         [--restore-config <restore.json>] [--fleet-restore-config <fleet.json>] [--driver <dir,...>]
                                         [--driver-folder <dir>] [--script-only]
                                         Build an OPBS WinPE recovery ISO (elevated; --script-only writes
                                         the build script and exits so you can run it in an admin shell).
                                         --fleet-restore-config stages OPBS-fleet-restore.json so
                                         restore.cmd fetches this machine's approved fleet restore
                                         assignment and runs it automatically.
                                         --driver injects drivers into the WinPE boot.wim itself;
                                         --driver-folder copies a driver folder to OPBS-Drivers on the
                                         media for post-restore ReDeploy-style Windows adaptation.
  media create --usb <drive> --yes [--arch ...] [--adk <root>] [--node <node.exe>]
                                         [--restore-config <restore.json>] [--fleet-restore-config <fleet.json>] [--driver <dir,...>]
                                         [--driver-folder <dir>] [--script-only]
                                         [--dual-partition] [--boot-size-mb N] [--copy-data <path,...>]
                                         Build recovery media on a USB drive (destructive).
                                         --dual-partition (opt-in) repartitions the stick as a small
                                         FAT32 boot partition plus an NTFS data partition on the rest
                                         of it, so backup images bigger than FAT32's 4 GB file limit
                                         can live on the media (--copy-data copies them across).
                                         The default stays the single FAT32 partition.
  recovery stage <config.json>           Stage a restore that runs after one reboot in the
                                         Windows Recovery Environment (elevated; one UAC
                                         prompt). Uses a COPY of winre.wim plus a one-shot
                                         boot entry; the normal boot menu is unchanged.
                                         Config schema matches restore: imagePath,
                                         targetDiskIndex, targetPartitions, passphrase?,
                                         verifyBeforeWrite?
  recovery cleanup                       Cancel a staged recovery restore (elevated): the
                                         boot entry, the ramdisk object and the staged
                                         files are removed.
  recovery status                        Show whether a recovery restore is staged and any
                                         pending result of the last recovery-environment run.
  recovery reboot                        Reboot into the staged recovery environment.
  browse <image> [--partition N] [--path DIR] [--passphrase p] [--luks-passphrase p]
                                         List files/directories in an image (no elevation).
                                         Accepts .opbs, .mrimgx, and .mrimg (Reflect 7/8).
                                         --luks-passphrase-file <path|-> or OPBS_LUKS_PASSPHRASE
                                         supplies the passphrase for LUKS-encrypted partitions.
  extract <image> --partition N --path DIR --out DEST [--passphrase p] [--luks-passphrase p]
                                         Extract a file/folder from an image (no elevation).
   mrimg info <image.mrimgx|image.mrimg> [--blocks]
                                          Show the structure of a Macrium Reflect image
                                          (.mrimgx = Reflect X; .mrimg = Reflect 7/8).
   migrate inventory [--live|image] [--partition N] [--passphrase p] [--apps-db file] [--json] [--json-out FILE]
                                          User-state migration: inventory user
                                          profiles, standard folders and known app data stores
                                          on a live system drive or an image partition.
                                          Read-only.
   migrate plan [--live|image] [--partition N] --profile <name|all> [--target DIR]
                [--folder NAME]... [--apps-db file] [--json] [--json-out FILE]
                                          Dry-run migration plan for a profile: tier-1 file
                                          data, registry keys planned for tier 2 execution,
                                          winget reinstall hints, and refusals with reasons.
                                          Prints the plan hash. Exits 1 when refusals exist.
                                          Read-only.
   migrate run [--live|image] [--partition N] --profile <name> --target DIR [--folder NAME]...
               [--execute --plan-hash H] [--merge] [--resume] [--no-verify] [--registry] [--no-owner] [--json] [--json-out FILE]
                                          Execute a migration: copy file data into the
                                          existing target profile, journal every file, verify
                                          content, and write report.json + winget-import.json
                                          under .opbs-migrate/. Dry-run by default; --execute
                                          requires the hash printed by the plan/dry run.
                                          --registry also transplants the curated per-user
                                          registry keys (elevated shell required);
                                          --no-owner skips the owner/SID rewrite of the
                                          copied tree (done by default when elevated).
                                          Exits 1 on any failure or verify mismatch.
store put <s3://bucket/prefix|sftp://user@host/path|ftp://user@host/path|webdavs://user@host/path> <file> [--region R]
                                         Upload a file to the object store (AWS_* / SFTP_* / FTP_* / WEBDAV_* env vars).
  store get <s3://bucket/prefix|sftp://user@host/path|ftp://user@host/path|webdavs://user@host/path> <file> [--region R]
                                         Download an object from the store.
  store list <s3://bucket/prefix|sftp://user@host/path|ftp://user@host/path|webdavs://user@host/path> [--region R]
                                         List objects under a store prefix.
  store verify <s3://bucket/prefix|sftp://user@host/path|ftp://user@host/path|webdavs://user@host/path> [--key K] [--passphrase p] [--region R]
                                         Download + verify store objects (per-block CRC).
  usn-changes <volume> [--count N]       List recent NTFS USN journal changes (elevation needed).
  mount <image> --partition N [--letter X:] [--label L] [--passphrase p] [--check]
                                         Mount an image partition as a read-only drive (WinFsp).
                                         Stays mounted until you press Ctrl+C (unmount). The
                                         volume is virtual: no extra disk space is used.
                                         --check only reports whether WinFsp is installed.
  bitlocker status [--json]              List BitLocker-protected volumes (Linux: lsblk +
                                         cryptsetup bitlkDump: device, label, size, locked/unlocked,
                                         mapper path, key protector types).
  bitlocker unlock <device>              Unlock a BitLocker volume with its 48-digit recovery password
                                         (Linux; prompted without echo, or one line on stdin; never on
                                         argv or in logs). Maps the decrypted volume at
                                         /dev/mapper/opbs-blk-<device>.
  bitlocker lock <device|mapper-name>    Close an OPBS BitLocker mapping (cryptsetup close).
  files backup <config.json> [--dry-run] [--mirror <dir>] [--apply-mirror]
                            Create an encrypted, versioned file/folder snapshot in an OPBS repository.
  files list|restore|verify|prune|mirror  List, restore, verify, retain, or one-way mirror file snapshots.
                            Run 'files help' for the full additive command list.
  new-config <output.json>               Write an example job configuration.
  new-config backup-files <output.json>  Write an example file/folder backup configuration.

Global:
  --json        Machine-readable output.
  --elevated    Run the job in-process (use inside an elevated scheduled task).
  --passphrase P  Passphrase for encrypted images (legacy — visible in process lists; a warning is printed).
  --passphrase-file F  Read the passphrase from file F ('-' reads stdin).
  OPBS_PASSPHRASE  Environment variable alternative to --passphrase.
  --keep-full N   prune: number of recent full chains to keep.
  --keep-deltas N prune: trailing deltas kept per chain.
  --days N        prune: never delete images newer than N days.
  --dry-run       prune: plan only, delete nothing.
`);
}



async function cmdDisks(ctx: CommandContext): Promise<number> {
  const disks = await diskEnumerator.getDisks();
  if (ctx.opts.json) {
    console.log(JSON.stringify(disks, null, 2));
    return 0;
  }
  for (const disk of disks) {
    console.log(`${disk.index}\t${disk.size} bytes\t${disk.model}\t${disk.serial}`);
  }
  return 0;
}

async function cmdPartitions(ctx: CommandContext): Promise<number> {
  const diskIndex = Number(ctx.argv[0]);
  if (!Number.isInteger(diskIndex) || diskIndex < 0) {
    console.error('Usage: partitions <diskIndex>');
    return 1;
  }
  const partitions = await diskEnumerator.getPartitions(diskIndex);
  if (ctx.opts.json) {
    console.log(JSON.stringify(partitions, null, 2));
    return 0;
  }
  for (const part of partitions) {
    console.log(
      `${part.partitionIndex}\t${part.size} bytes\t${part.fsType}\toffset ${part.offset}\t${part.label ?? ''}`
    );
  }
  return 0;
}

async function cmdList(ctx: CommandContext): Promise<number> {
  const { SettingsManager } = await import('../utils/settings-manager');
  const dir = ctx.argv[0] ?? new SettingsManager().getSettings().backupLocation;
  if (!dir) {
    console.error('No backup directory given and no backup location configured.');
    return 1;
  }
  const entries = scanBackupDirectory(dir);
  const chains = groupIntoChains(entries);
  if (ctx.opts.json) {
    console.log(JSON.stringify({ directory: dir, chains }, null, 2));
    return 0;
  }
  for (const entry of entries.sort((a, b) => b.timestamp - a.timestamp)) {
    const info = summarizeImage(entry.path);
    const tag = entry.incremental ? 'delta' : 'full';
    const enc = entry.encrypted ? ' [encrypted]' : '';
    const ver = entry.verified ? ' [verified]' : '';
    console.log(
      `${entry.name}\t${new Date(entry.timestamp).toISOString()}\t${tag}${enc}${ver}\t` +
        `${info.blocks} blocks\t${(entry.size / 1024 / 1024).toFixed(1)} MB`
    );
    if (entry.baseImagePath) {
      console.log(`  base: ${entry.baseImagePath}`);
    }
  }
  console.log(`\n${entries.length} image(s) across ${chains.length} chain(s)`);
  return 0;
}

/**
 * List interrupted backups in a directory. Interrupted images are `.opbs`
 * files that exist but never received their final block index (writing the
 * index is the very last step of a run), so `scanPartialImage` reports them
 * as incomplete. Each entry also shows how many block frames are already on
 * disk, which is the work a `backup --resume` run will keep.
 */
async function cmdResumeList(ctx: CommandContext): Promise<number> {
  const { SettingsManager } = await import('../utils/settings-manager');
  const dir = ctx.argv[0] ?? new SettingsManager().getSettings().backupLocation;
  if (!dir) {
    console.error('No backup directory given and no backup location configured.');
    return 1;
  }
  if (!fs.existsSync(dir)) {
    console.error(`Backup directory does not exist: ${dir}`);
    return 1;
  }

  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.opbs'));
  const partials: Array<{
    name: string;
    path: string;
    size: number;
    modified: string;
    partitionCount: number;
    blockSize: number;
    totalBytes: number;
    framesWritten: number;
    confirmedBytes: number;
    encrypted: boolean;
  }> = [];

  for (const name of files) {
    const filePath = path.join(dir, name);
    try {
      const scan = scanPartialImage(filePath, [], DEFAULT_BLOCK_SIZE);
      if (scan.complete) continue; // finished image, not a partial
      const header = scan.header;
      // Re-scan with a synthetic single partition covering the header's total
      // size so every valid frame in the file is counted regardless of the
      // real partition layout (unknown without the source disk config).
      const counted = scanPartialImage(
        filePath,
        [{ size: header.totalBytes, partitionIndex: 0 }],
        header.blockSize
      );
      partials.push({
        name,
        path: filePath,
        size: fs.statSync(filePath).size,
        modified: new Date(fs.statSync(filePath).mtimeMs).toISOString(),
        partitionCount: header.partitionCount,
        blockSize: header.blockSize,
        totalBytes: header.totalBytes,
        framesWritten: counted.blocks.length,
        confirmedBytes: counted.blocks.reduce((s, b) => s + b.rawSize, 0),
        encrypted: header.cipherId !== 0
      });
    } catch {
      // Not a valid OPBS header (or an already-complete/different product's
      // file): not something a --resume run could continue.
    }
  }

  partials.sort((a, b) => (a.modified < b.modified ? 1 : -1));

  if (ctx.opts.json) {
    console.log(JSON.stringify({ directory: dir, partials }, null, 2));
    return 0;
  }

  if (partials.length === 0) {
    console.log(`No interrupted images found in ${dir}`);
    return 0;
  }

  console.log(`Interrupted backups in ${dir} (` +
    `resume with 'backup <config> --resume'):`);
  for (const p of partials) {
    const fractional = p.totalBytes > 0 ? (p.confirmedBytes / p.totalBytes) * 100 : 0;
    console.log(
      `${p.name}\t${p.modified}\t${p.framesWritten} frame(s), ` +
      `${formatBytes(p.confirmedBytes)} of ${formatBytes(p.totalBytes)} ` +
      `(${fractional.toFixed(0)}%)${p.encrypted ? '\t[encrypted]' : ''}`
    );
  }
  console.log(`\n${partials.length} interrupted image(s)`);
  return 0;
}

function cmdAnalytics(ctx: CommandContext): Promise<number> {
  const dir = ctx.argv[0];
  if (!dir) {
    console.error('Usage: analytics <directory>');
    return Promise.resolve(1);
  }

  const summary = computeAnalytics(dir);

  if (ctx.opts.json) {
    console.log(JSON.stringify(summary, null, 2));
    return Promise.resolve(0);
  }

  console.log(`Analytics for ${dir}`);
  console.log(`  ${summary.imageCount} image(s) across ${summary.chainCount} chain(s)`);
  console.log(`  Total disk space captured: ${formatBytes(summary.totalDiskBytes)}`);
  console.log(`  Total image storage: ${formatBytes(summary.totalImageBytes)}`);
  console.log(`  Average compression ratio: ${summary.avgCompressionRatio.toFixed(1)}x`);

  if (summary.chains.length === 0) {
    console.log('\nNo chains to analyze.');
    return Promise.resolve(0);
  }

  console.log('\nPer-chain breakdown:');
  for (const chain of summary.chains) {
    const oldest = new Date(chain.oldestTimestamp).toLocaleDateString();
    const newest = new Date(chain.newestTimestamp).toLocaleDateString();
    console.log(`\n  Chain: ${chain.chainPath.length} image(s), ${oldest} to ${newest}`);
    console.log(`    Disk captured: ${formatBytes(chain.totalDiskBytes)}`);
    console.log(`    Image storage: ${formatBytes(chain.totalImageBytes)}`);
    console.log(`    Compression: ${chain.avgCompressionRatio.toFixed(1)}x`);
    console.log(`    Unique blocks: ${chain.uniqueBlocks} / ${chain.totalBlocksAcrossImages} total`);
    console.log(`    Chain efficiency: ${(chain.chainEfficiency * 100).toFixed(1)}%`);
    console.log(`    Full: ${chain.fullCount}, Delta: ${chain.deltaCount}`);
    console.log(`    Estimated restore time: ~${Math.ceil(chain.estimatedRestoreTimeSec / 60)} min`);
  }

  return Promise.resolve(0);
}

/** Parse the additive `--priority` flag shared by the disk-job commands. */
function parsePriorityFlag(argv: string[]): JobPriority | undefined {
  const raw = flagValue(argv, '--priority');
  if (raw === undefined) return undefined;
  if (!isJobPriority(raw)) {
    throw new Error('--priority must be one of: normal, below-normal, idle');
  }
  return raw;
}

async function cmdBackup(ctx: CommandContext): Promise<number> {
  const configPath = ctx.argv[0];
  if (!configPath) {
    console.error(
      'Usage: backup <config.json> [--elevated] [--zstd] [--threads N] [--read-lanes N] [--priority normal|below-normal|idle] [--used-blocks-only] [--resume] [--usn] [--usn-full-scan-threshold PCT] [--vss-crash-consistent] [--read-unlocked-volume-no-vss] [--source-vhd <path>] [--repo <dir|s3://bucket/prefix>] [--lock-days N]'
    );
    return 1;
  }
  const config = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
  const priority = parsePriorityFlag(ctx.argv);
  if (priority) {
    config.priority = priority;
  }

  // Unattended task configs carry the passphrase as an `enc:v1:` safeStorage
  // blob (written by the GUI); hand-written configs stay plaintext and pass
  // through decryptSecret unchanged.
  //
  // A blob that cannot be decrypted (settings from another machine or user,
  // a reinstalled Windows, a task running as a different account) must NOT be
  // used as the passphrase. It would encrypt the backup with `enc:v1:...` as
  // the literal key — a backup nobody can ever open, created without a word
  // of warning. Refuse instead. (Field report 2026-11-04.)
  if (typeof config.passphrase === 'string') {
    config.passphrase = decryptSecret(config.passphrase);
    if (isSecretEncrypted(config.passphrase)) {
      console.error(
        'Refusing to back up: the stored passphrase could not be decrypted, so it cannot be used.\n' +
          'This happens when the settings came from another machine or user account, or Windows was\n' +
          'reinstalled. Using it as-is would encrypt this backup with a key nobody knows and you would\n' +
          'only find out when trying to restore.\n' +
          'Re-enter the passphrase in Settings (or set it in the config) and run the backup again. ' +
          'Nothing has been written.'
      );
      return 1;
    }
  }

  // --repo flag wins; config-driven runs (GUI wizard / scheduled) can carry
  // repoDir + repoLockDays inside the job JSON instead.
  const repoTarget: string | undefined =
    flagValue(ctx.argv, '--repo') ??
    (typeof config.repoDir === 'string' && config.repoDir ? config.repoDir : undefined);
  let lockDays: number | undefined;
  try {
    lockDays = parseLockDays(ctx.argv) ?? (typeof config.repoLockDays === 'number' ? config.repoLockDays : undefined);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    return 1;
  }
  let repoSession: RepoSession | undefined;
  if (repoTarget) {
    try {
      // S3-hosted repositories hydrate here: the job stages image volumes in
      // the cache, `finalizeBackupRepo` uploads + journals them, and the
      // session flushes the journal to the bucket afterwards.
      repoSession = await openRepoSession(repoTarget);
    } catch (error) {
      console.error(error instanceof Error ? error.message : error);
      return 1;
    }
    if (!isRepository(repoSession.dir)) {
      console.error(`Not an OPBS repository — run 'repo init ${repoTarget}' first.`);
      return 1;
    }
    const dest = typeof config.destinationPath === 'string' ? config.destinationPath : '';
    if (isNonFilesystemLocation(dest) && dest !== repoTarget) {
      console.error('--repo cannot be combined with a different cloud destination — images go to the repository.');
      return 1;
    }
    config.destinationPath = path.join(repoSession.dir, 'images');
  }
  const repoOpts = {
    lockDays,
    quiet: ctx.opts.json,
    passphrase: resolvePassphrase(ctx.argv).value,
    keyfile: flagValue(ctx.argv, '--keyfile')
  };
  const finalizeRepoBackup = async (result: JobResult): Promise<void> => {
    if (!repoSession || !result.ok) return;
    await finalizeBackupRepo(repoSession.dir, config, result, repoOpts);
    // Journal to S3 before dropping the staged volumes — a failed flush must
    // leave the local copy in place for inspection/retry.
    await repoSession.flush();
    await repoSession.cleanup();
  };

  if (ctx.argv.includes('--zstd')) {
    config.compressionType = 'zstd';
  }
  if (ctx.argv.includes('--used-blocks-only')) {
    config.usedBlocksOnly = true;
  }
  // Escape hatch, never the default: capture partitions that cannot be
  // snapshotted by reading them live. Without a shadow copy the image has no
  // single point in time and may be internally inconsistent — every block can
  // verify while the filesystem it forms is broken.
  if (ctx.argv.includes('--allow-inconsistent')) {
    config.allowInconsistentCapture = true;
  }
  // Boot-media capture of an unlocked BitLocker volume: read the decrypted
  // volume device without VSS. buildJob() disables USN for these partitions.
  if (ctx.argv.includes('--read-unlocked-volume-no-vss')) {
    config.readUnlockedVolumeNoVss = true;
  }
  if (ctx.argv.includes('--usn')) {
    config.useUsnJournal = true;
  }
  const usnThresholdFlag = flagValue(ctx.argv, '--usn-full-scan-threshold');
  if (usnThresholdFlag !== undefined) {
    const pct = Number(usnThresholdFlag);
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
      console.error('--usn-full-scan-threshold must be a percentage between 0 and 100');
      return 1;
    }
    // The knob implies the feature: a threshold without USN tracking is noise.
    config.useUsnJournal = true;
    config.usnFullScanThreshold = pct / 100;
  }
  if (ctx.argv.includes('--vss-crash-consistent')) {
    config.vssConsistency = 'crash';
  }
  if (ctx.argv.includes('--resume')) {
    config.resume = true;
  }
  const threadsFlag = flagValue(ctx.argv, '--threads');
  if (threadsFlag !== undefined) {
    const parsed = Number(threadsFlag);
    config.compressionThreads = Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
  }
  const readLanesFlag = flagValue(ctx.argv, '--read-lanes');
  if (readLanesFlag !== undefined) {
    const parsed = Number(readLanesFlag);
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > 8) {
      console.error('--read-lanes must be an integer between 1 and 8');
      return 1;
    }
    config.readLanes = Math.floor(parsed);
  }
  const sourceVhdFlag = flagValue(ctx.argv, '--source-vhd');
  if (sourceVhdFlag !== undefined) {
    // Source is a VHD/VHDX file: the helper attaches it read-only, discovers
    // the disk index and builds the job. Empty sourcePartitions = all.
    config.sourceVirtualDisk = sourceVhdFlag;
    config.sourceDiskIndex = -1;
    if (!Array.isArray(config.sourcePartitions) || config.sourcePartitions.length === 0) {
      config.sourcePartitions = [];
    }
  }

  if (ctx.argv.includes('--elevated')) {
    // In-process execution: used inside an elevated scheduled task, so the
    // job runs here without spawning the UAC helper relaunch.
    return await runJobInProcess(
      async function () {
        return config.sourceVirtualDisk
          ? { type: 'backup-vhd', config }
          : imagingEngine.buildJob(config);
      },
      ctx,
      async (result) => {
        await finalizeRepoBackup(result);
      }
    );
  }

  const result = await imagingEngine.runBackup(config, (progress) => {
    if (!ctx.opts.json) {
      process.stdout.write(
        `\r[${progress.phase}] ${progress.percent.toFixed(0)}%  ` +
          `${progress.currentPartition || ''}  ${formatBytes(progress.bytesDone)} at ` +
          `${formatBytes(progress.speed)}/s` +
          `${progress.resuming ? '  (resuming)' : ''}     `
      );
    }
  });
  if (!ctx.opts.json) {
    process.stdout.write('\n');
    console.log(result.ok ? `Backup OK (${formatBytes(result.bytesWritten)})` : `Backup FAILED: ${result.error}`);
    if (result.ok && result.resumed) {
      console.log('[resumed] continued an interrupted partial image; completed partitions kept.');
    }
    if (result.warnings?.length) {
      for (const warning of result.warnings) {
        console.log(`warning: ${warning}`);
      }
    }
  } else {
    console.log(JSON.stringify(result, null, 2));
  }
  if (typeof config.destinationPath === 'string') {
    await writeManifest(config.destinationPath).catch(() => undefined);
  }
  if (repoTarget && result.ok) {
    try {
      await finalizeRepoBackup(result);
    } catch (error) {
      console.error(`Repository record failed: ${error instanceof Error ? error.message : error}`);
      return 1;
    }
  }
  return result.ok ? 0 : 1;
}

function renderRestorePlan(plan: RestoreJob): string {
  const lines: string[] = [];
  lines.push(`Image: ${plan.imagePath}`);
  lines.push(`Verify before write: ${plan.verifyBeforeWrite ? 'yes' : 'no'}`);
  if (Array.isArray(plan.applyDeltas) && plan.applyDeltas.length > 0) {
    lines.push(`Apply delta chain: ${plan.applyDeltas.length} image(s)`);
  }
  const targets: RestoreTarget[] = Array.isArray(plan.targets) ? plan.targets : [];
  lines.push(`Target partitions: ${targets.map((t) => `disk ${t.diskIndex} part ${t.partitionIndex} @${formatBytes(t.offset)}`).join(', ') || 'none'}`);
  if (Array.isArray(plan.shrinkInfo)) {
    for (const s of plan.shrinkInfo) {
      lines.push(
        `Shrink partition ${s.partitionIndex}: ${formatBytes(s.currentBytes)} -> ${formatBytes(s.targetBytes)} ` +
          `(minimum shrink target: ${formatBytes(s.minTargetBytes)}, ${s.usedClusters} clusters in use)`
      );
    }
  }
  if (plan.macriumKey) {
    lines.push('Encryption: Macrium image key derived from the passphrase');
  } else if (plan.encryption) {
    lines.push('Encryption: AES-256-GCM (key derived from the passphrase)');
  }
  if (plan.writeTable) {
    const entries: NonNullable<RestoreJob['writeTable']>['entries'] = Array.isArray(plan.writeTable.entries) ? plan.writeTable.entries : [];
    lines.push(`Partition table: ${plan.writeTable.scheme} (${entries.length} entries, disk size ${formatBytes(plan.writeTable.diskSize)})`);
  } else {
    lines.push('Partition table: keep existing (no layout change)');
  }
  if (plan.hardwareAdapt) {
    lines.push(
      `Hardware adaptation: inject ${plan.hardwareAdapt.driverPaths.length} driver source(s) with DISM` +
        (plan.hardwareAdapt.windowsRoot ? ` into ${plan.hardwareAdapt.windowsRoot}` : ' into the restored Windows volume') +
        (plan.hardwareAdapt.allowUnsignedDrivers ? ' (unsigned drivers allowed)' : '') +
        (plan.hardwareAdapt.repairBootCriticalServices
          ? ' (repair boot-critical service Start values)'
          : ' (boot-service checks are report-only)') +
        (plan.hardwareAdapt.resetPnpDevices
          ? ' (reset offline PnP Enum device state, with SYSTEM hive backup)'
          : '') +
        (plan.hardwareAdapt.refreshBootFiles
          ? ` (refresh boot files with bcdboot${plan.hardwareAdapt.bootFirmware ? ` for ${plan.hardwareAdapt.bootFirmware.toUpperCase()}` : ', firmware auto-detected'}${plan.hardwareAdapt.bootPartitionRoot ? ` on ${plan.hardwareAdapt.bootPartitionRoot}` : ''})`
          : '')
    );
  }
  if (Array.isArray(plan.warnings) && plan.warnings.length > 0) {
    for (const warning of plan.warnings) {
      lines.push(`warning: ${warning}`);
    }
  }
  return lines.join('\n');
}

async function cmdRestore(ctx: CommandContext): Promise<number> {
  const configPath = ctx.argv[0];
  if (!configPath) {
    console.error('Usage: restore <config.json> [--preflight] [--elevated] [--threads N] [--priority normal|below-normal|idle] [--restore-delta full|exact|ntfs] [--layout P:OFF[:SIZE],...] [--table-scheme gpt|mbr|auto] [--confirm-layout] [--no-write-table] [--acknowledge-same-disk] [--region R] [--result <path>] [--adapt-drivers <dir,...> [--adapt-windows-root <path>] [--adapt-allow-unsigned] [--adapt-repair-boot-services] [--adapt-reset-pnp] [--adapt-refresh-boot [--adapt-boot-firmware uefi|bios] [--adapt-boot-root <path>]]]]');
    console.error('imagePath accepts a local .opbs/.mrimgx/.mrimg file, or an s3://, sftp://, ftp://, webdav:// or webdavs:// .opbs URI (the chain is staged to a temp dir first).');
    return 1;
  }
  const config = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
  const restoreDelta = flagValue(ctx.argv, '--restore-delta');
  if (restoreDelta !== undefined) {
    const mode = restoreDelta.trim().toLowerCase();
    if (mode !== 'full' && mode !== 'exact' && mode !== 'ntfs') {
      console.error('--restore-delta expects full, exact or ntfs');
      return 1;
    }
    config.restoreMode = mode === 'exact' ? 'delta-exact' : mode === 'ntfs' ? 'delta-ntfs' : 'full';
  }
  const priority = parsePriorityFlag(ctx.argv);
  if (priority) {
    config.priority = priority;
  }

  // Accept GUI/WinPE-era aliases for parity with configs written by older
  // media and docs. The canonical keys are imagePath / targetDiskIndex.
  if (config.imagePath === undefined && config.sourceImagePath !== undefined) {
    config.imagePath = config.sourceImagePath;
  }
  if (config.targetDiskIndex === undefined && config.destinationDiskIndex !== undefined) {
    config.targetDiskIndex = config.destinationDiskIndex;
  }

  // A staged recovery config records the image with a letter that the recovery
  // environment may not have: fall back to the recorded path-on-its-volume and
  // find it wherever that volume is now (see resolveStagedImagePath).
  if (!fs.existsSync(config.imagePath ?? '') && config.imagePathFallback) {
    const { resolveStagedImagePath } = await import('../recovery/winre-recovery');
    const resolved = resolveStagedImagePath(String(config.imagePath ?? ''), config.imagePathFallback);
    if (resolved) {
      console.error(`note: image moved to ${resolved} (the recorded ${config.imagePath} is gone — drive letters changed)`);
      config.imagePath = resolved;
    }
  }
  if (config.targetVirtualDisk && config.targetDiskIndex !== undefined) {
    console.error('Restore config: set either targetDiskIndex or targetVirtualDisk, not both.');
    return 1;
  }

  const threadsFlag = flagValue(ctx.argv, '--threads');
  if (threadsFlag !== undefined) {
    const parsed = Number(threadsFlag);
    config.compressionThreads = Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
  }
  const layoutFlag = flagValue(ctx.argv, '--layout');
  if (layoutFlag !== undefined) {
    // e.g. --layout 0:4096:1073741824,1:8388608 -> targetLayout [{partitionIndex,offset,size?},...]
    config.targetLayout = layoutFlag
      .split(',')
      .filter(Boolean)
      .map((pair) => {
        const parts = pair.split(':').map((n) => Number(n));
        const partitionIndex = parts[0];
        const offset = parts[1];
        if (!Number.isInteger(partitionIndex) || partitionIndex < 0 || !Number.isInteger(offset) || offset < 0) {
          throw new Error(`Invalid --layout entry "${pair}"; expected P:OFF[:SIZE] with non-negative integers`);
        }
        if (parts.length > 2) {
          if (!Number.isInteger(parts[2]) || parts[2] <= 0) {
            throw new Error(`Invalid --layout size in "${pair}"; expected a positive integer of bytes`);
          }
          return { partitionIndex, offset, size: parts[2] };
        }
        return { partitionIndex, offset };
      });
  }

  if (ctx.argv.includes('--confirm-layout')) {
    config.acknowledgeLayout = true;
  }
  const tableSchemeFlag = flagValue(ctx.argv, '--table-scheme');
  if (tableSchemeFlag !== undefined) {
    if (!['gpt', 'mbr', 'auto'].includes(tableSchemeFlag)) {
      console.error('--table-scheme must be one of: gpt, mbr, auto');
      return 1;
    }
    config.tableScheme = tableSchemeFlag;
  }
  if (ctx.argv.includes('--no-write-table')) {
    config.writePartitionTable = false;
  }
  if (ctx.argv.includes('--acknowledge-same-disk')) {
    config.acknowledgeSameDisk = true;
  }
  const adaptDrivers = flagValue(ctx.argv, '--adapt-drivers');
  const adaptWindowsRoot = flagValue(ctx.argv, '--adapt-windows-root');
  const adaptAllowUnsigned = ctx.argv.includes('--adapt-allow-unsigned');
  const adaptRepairBootServices = ctx.argv.includes('--adapt-repair-boot-services');
  const adaptResetPnp = ctx.argv.includes('--adapt-reset-pnp');
  const adaptRefreshBoot = ctx.argv.includes('--adapt-refresh-boot');
  const adaptBootFirmwareRaw = flagValue(ctx.argv, '--adapt-boot-firmware');
  const adaptBootRoot = flagValue(ctx.argv, '--adapt-boot-root');
  let adaptBootFirmware: 'uefi' | 'bios' | undefined;
  if (adaptBootFirmwareRaw !== undefined) {
    const normalized = adaptBootFirmwareRaw.trim().toLowerCase();
    if (normalized !== 'uefi' && normalized !== 'bios') {
      console.error('--adapt-boot-firmware must be either uefi or bios');
      return 1;
    }
    adaptBootFirmware = normalized;
  }
  if (
    adaptDrivers !== undefined ||
    adaptWindowsRoot !== undefined ||
    adaptAllowUnsigned ||
    adaptRepairBootServices ||
    adaptResetPnp ||
    adaptRefreshBoot ||
    adaptBootFirmware !== undefined ||
    adaptBootRoot !== undefined
  ) {
    const existing =
      config.hardwareAdapt && typeof config.hardwareAdapt === 'object' ? config.hardwareAdapt : {};
    const driverPaths =
      adaptDrivers !== undefined
        ? adaptDrivers
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : Array.isArray(existing.driverPaths)
          ? existing.driverPaths
          : [];
    if (driverPaths.length === 0) {
      console.error(
        'Hardware adaptation needs at least one driver folder or .inf file: pass --adapt-drivers <dir,...>.'
      );
      return 1;
    }
    config.hardwareAdapt = {
      ...existing,
      driverPaths,
      ...(adaptWindowsRoot !== undefined && adaptWindowsRoot.trim()
        ? { windowsRoot: adaptWindowsRoot.trim() }
        : {}),
      ...(adaptAllowUnsigned ? { allowUnsignedDrivers: true } : {}),
      ...(adaptRepairBootServices ? { repairBootCriticalServices: true } : {}),
      ...(adaptResetPnp ? { resetPnpDevices: true } : {}),
      ...(adaptRefreshBoot ? { refreshBootFiles: true } : {}),
      ...(adaptBootFirmware !== undefined ? { bootFirmware: adaptBootFirmware } : {}),
      ...(adaptBootRoot !== undefined && adaptBootRoot.trim()
        ? { bootPartitionRoot: adaptBootRoot.trim() }
        : {})
    };
  }

  // A cloud imagePath (s3://, sftp://, ftp://) is staged to a temp dir first:
  // the restore engine, the elevated helper and the per-block reads only ever
  // open local paths. The temp dir is removed whatever happens afterwards.
  const cloudImagePath = String(config.imagePath ?? '');
  let staged: StagedCloudImage | undefined;
  try {
    if (isCloudImageLocation(cloudImagePath)) {
      if (!ctx.opts.json) console.log(`Staging cloud image ${cloudImagePath}…`);
      let lastPrint = 0;
      let printedProgress = false;
      staged = await materializeImageFromCloud(cloudImagePath, {
        storeOptions: { region: flagValue(ctx.argv, '--region') },
        onProgress: ctx.opts.json
          ? undefined
          : (p) => {
              const now = Date.now();
              if (now - lastPrint < 400) return;
              lastPrint = now;
              printedProgress = true;
              const pct = p.bytesTotal > 0 ? ((p.bytesDone / p.bytesTotal) * 100).toFixed(1) : '0.0';
              process.stdout.write(
                `\r[download] ${pct}%  ${p.file} (${p.fileIndex}/${p.fileCount})  ` +
                  `${formatBytes(p.bytesDone)} / ${formatBytes(p.bytesTotal)}   `
              );
            }
      });
      if (printedProgress) process.stdout.write('\n');
      config.imagePath = staged.imagePath;
    }

    // Dry-run: build the restore plan and validate the image, target disk and
    // layout gates without writing a single block.
    if (ctx.argv.includes('--preflight')) {
      try {
        const plan = await restoreEngine.buildJob(config);
        console.log(ctx.opts.json ? JSON.stringify(plan, null, 2) : renderRestorePlan(plan));
        return plan ? 0 : 1;
      } catch (error) {
        console.error(`Preflight FAILED: ${error instanceof Error ? error.message : error}`);
        return 1;
      }
    }

    if (ctx.argv.includes('--elevated')) {
      return await runJobInProcess(async function () {
        if (config.targetVirtualDisk) {
          return { type: 'restore-vhd', config };
        }
        return restoreEngine.buildJob(config);
      }, ctx);
    }

    const result = await restoreEngine.runRestore(config, (progress) => {
      if (!ctx.opts.json) {
        process.stdout.write(
          `\r[${progress.phase}] ${progress.percent.toFixed(0)}%  ` +
            `${progress.currentPartition || ''}  ${formatBytes(progress.bytesDone)} at ` +
            `${formatBytes(progress.speed)}/s     `
        );
      }
    });
    if (!ctx.opts.json) {
      process.stdout.write('\n');
      console.log(
        result.ok
          ? `Restore OK (${formatBytes(result.bytesWritten)})` +
              (result.sourceConsistency
                ? `; source backup consistency: ${formatBackupConsistency(result.sourceConsistency)}`
                : '')
          : `Restore FAILED: ${result.error}`
      );
      if (result.hardwareAdapt) {
        if (result.hardwareAdapt.ok) {
          console.log(
            `Hardware adaptation OK: ${result.hardwareAdapt.drivers.length} driver source(s) applied` +
              (result.hardwareAdapt.windowsRoot ? ` to ${result.hardwareAdapt.windowsRoot}` : '') +
              '.'
          );
          if (result.hardwareAdapt.bootRefresh) {
            const refresh = result.hardwareAdapt.bootRefresh;
            if (refresh.performed) {
              console.log(
                `Boot files refreshed: ${refresh.firmware?.toUpperCase() ?? ''} target ${refresh.bootPartitionRoot ?? 'unknown'}` +
                  (refresh.driveLetter ? ` (${refresh.driveLetter}:)` : '') +
                  (refresh.verified === false ? ' - warning: expected BCD file was not found' : '') +
                  '.'
              );
            } else {
              console.error(`Boot file refresh FAILED: ${refresh.error ?? 'unknown error'}`);
            }
          }
        } else {
          console.error(`Hardware adaptation FAILED: ${result.hardwareAdapt.error ?? 'unknown error'}`);
        }
      }
    } else {
      console.log(JSON.stringify(result, null, 2));
    }
    const adaptationOk = !result.hardwareAdapt || result.hardwareAdapt.ok;
    return result.ok && adaptationOk ? 0 : 1;
  } finally {
    staged?.cleanup();
  }
}

/**
 * One-click VM disk conversion: restore every partition from an image into a
 * fresh auto-sized VHDX/VHD that can be attached to a virtual machine.
 */
async function cmdVmDisk(ctx: CommandContext): Promise<number> {
  const usage =
    'Usage: vm-disk <image> [output.vhdx] [--type dynamic|fixed] [--size-gb N] [--overwrite] ' +
    '[--passphrase-file <path|->|--passphrase p] [--elevated] [--threads N] ' +
    '[--priority normal|below-normal|idle] [--json]';
  const imagePath = ctx.argv[0];
  if (!imagePath || imagePath.startsWith('--')) {
    console.error(usage);
    return 1;
  }
  if (process.platform !== 'win32') {
    console.error(
      'vm-disk is only available on Windows: VHD/VHDX creation uses the Windows Virtual Disk API.'
    );
    return 1;
  }
  const outputArg =
    ctx.argv[1] && !ctx.argv[1].startsWith('--') ? ctx.argv[1] : undefined;
  const outputPath = outputArg ?? defaultVmDiskOutputPath(imagePath);

  const typeFlag = flagValue(ctx.argv, '--type');
  let type: 'dynamic' | 'fixed' = 'dynamic';
  if (typeFlag !== undefined) {
    const normalized = typeFlag.trim().toLowerCase();
    if (normalized !== 'dynamic' && normalized !== 'fixed') {
      console.error('--type must be either dynamic or fixed');
      return 1;
    }
    type = normalized;
  }

  const sizeGbFlag = flagValue(ctx.argv, '--size-gb');
  let virtualSize: number | undefined;
  if (sizeGbFlag !== undefined) {
    const gb = Number(sizeGbFlag);
    if (!Number.isFinite(gb) || gb <= 0) {
      console.error('--size-gb must be a positive number');
      return 1;
    }
    virtualSize = Math.round(gb * 1024 ** 3);
  }

  const threadsFlag = flagValue(ctx.argv, '--threads');
  let compressionThreads: number | undefined;
  if (threadsFlag !== undefined) {
    const parsed = Number(threadsFlag);
    compressionThreads = Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
  }

  const overwrite = ctx.argv.includes('--overwrite') || ctx.argv.includes('--force');
  const priority = parsePriorityFlag(ctx.argv);
  const passphrase = resolvePassphrase(ctx.argv).value;

  let plan: ReturnType<typeof planVmDiskConversion>;
  try {
    plan = planVmDiskConversion(imagePath, outputPath, {
      type,
      overwrite,
      ...(virtualSize !== undefined ? { virtualSize } : {}),
      ...(compressionThreads !== undefined ? { compressionThreads } : {}),
      ...(passphrase ? { passphrase } : {})
    });
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
  if (priority) plan.config.priority = priority;

  if (!ctx.opts.json) {
    for (const warning of plan.warnings) {
      console.log(`warning: ${warning}`);
    }
    console.log(`Converting ${plan.imagePath} to VM disk ${plan.outputPath}`);
    console.log(
      `${plan.format.toUpperCase()} ${plan.type}, ${formatBytes(plan.virtualSize)}, ` +
        `${plan.targetPartitions.length} partition(s) (all)`
    );
  }

  if (ctx.argv.includes('--elevated')) {
    return await runJobInProcess(
      async () => ({ type: 'restore-vhd', config: plan.config }),
      ctx,
      async () => {
        if (!ctx.opts.json) {
          console.log(
            `VM disk ready: ${plan.outputPath} (${plan.format.toUpperCase()}, ${plan.type}, ` +
              `${formatBytes(plan.virtualSize)})`
          );
        }
      }
    );
  }

  try {
    const result = await restoreEngine.runRestore(plan.config, (progress) => {
      if (!ctx.opts.json) {
        process.stdout.write(
          `\r[${progress.phase}] ${progress.percent.toFixed(0)}%  ` +
            `${progress.currentPartition || ''}  ${formatBytes(progress.bytesDone)} at ` +
            `${formatBytes(progress.speed)}/s     `
        );
      }
    });
    if (!ctx.opts.json) process.stdout.write('\n');
    const output = {
      ...result,
      vmDisk: result.vmDisk ?? {
        outputPath: plan.outputPath,
        format: plan.format,
        virtualSize: plan.virtualSize,
        type: plan.type
      }
    };
    if (ctx.opts.json) {
      console.log(JSON.stringify(output, null, 2));
    } else if (result.ok) {
      console.log(
        `VM disk OK: ${plan.outputPath} (${plan.format.toUpperCase()}, ${plan.type}, ` +
          `${formatBytes(plan.virtualSize)})`
      );
      for (const warning of result.warnings ?? []) {
        console.log(`warning: ${warning}`);
      }
    } else {
      console.error(`VM disk FAILED: ${result.error ?? 'unknown error'}`);
      for (const warning of result.warnings ?? []) {
        console.log(`warning: ${warning}`);
      }
    }
    return result.ok ? 0 : 1;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

/**
 * Run a validated restore job through the same in-process helper dispatch the
 * recovery media's `restore --elevated` path uses (buildJob -> job.json ->
 * dispatchHelperJob), while tailing progress.json so the wizard can render a
 * live progress line — the bare --elevated path prints nothing until done.
 */
async function executeWizardRestore(
  config: RestoreJobConfig,
  onProgress: (progress: RestoreJobProgress) => void
): Promise<{ ok: boolean; bytesWritten?: number; error?: string }> {
  const job = await restoreEngine.buildJob(config);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-wizard-'));
  const jobPath = path.join(dir, 'job.json');
  const resultPath = path.join(dir, 'result.json');
  const progressPath = path.join(dir, 'progress.json');
  const cancelPath = path.join(dir, 'cancel');
  fs.writeFileSync(jobPath, JSON.stringify(job));
  const timer = setInterval(() => {
    try {
      onProgress(JSON.parse(fs.readFileSync(progressPath, 'utf-8')) as RestoreJobProgress);
    } catch {
      /* no progress file yet */
    }
  }, 400);
  try {
    await dispatchHelperJob(jobPath, resultPath, progressPath, cancelPath);
    const parsed = JSON.parse(fs.readFileSync(resultPath, 'utf-8')) as {
      ok: boolean;
      bytesWritten?: number;
      error?: string;
      hardwareAdapt?: { ok: boolean; error?: string };
    };
    if (parsed.ok && parsed.hardwareAdapt && !parsed.hardwareAdapt.ok) {
      return {
        ok: false,
        bytesWritten: parsed.bytesWritten,
        error: `The disk restore finished, but hardware adaptation failed: ${parsed.hardwareAdapt.error ?? 'unknown error'}`
      };
    }
    return parsed;
  } finally {
    clearInterval(timer);
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Run a validated backup job through the in-process helper dispatch (buildJob
 * -> job.json -> dispatchHelperJob), used by the Linux/rescue wizard where the
 * CLI already runs as root and has no Electron helper launcher.
 */
async function executeWizardBackup(
  config: BackupJobConfig,
  onProgress: (progress: JobProgress) => void
): Promise<JobResult> {
  const job = await imagingEngine.buildJob(config);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-wizard-'));
  const jobPath = path.join(dir, 'job.json');
  const resultPath = path.join(dir, 'result.json');
  const progressPath = path.join(dir, 'progress.json');
  const cancelPath = path.join(dir, 'cancel');
  fs.writeFileSync(jobPath, JSON.stringify(job));
  const timer = setInterval(() => {
    try {
      onProgress(JSON.parse(fs.readFileSync(progressPath, 'utf-8')) as JobProgress);
    } catch {
      /* no progress file yet */
    }
  }, 400);
  try {
    await dispatchHelperJob(jobPath, resultPath, progressPath, cancelPath);
    return JSON.parse(fs.readFileSync(resultPath, 'utf-8')) as JobResult;
  } finally {
    clearInterval(timer);
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Interactive restore wizard (`wizard`). All heavy dependencies are wired
 * here so restore-wizard.ts stays a pure, unit-testable flow: it never
 * imports the restore engine, disk enumerator or readline itself beyond the
 * IO factory.
 */
async function cmdWizard(ctx: CommandContext): Promise<number> {
  if (ctx.opts.json) {
    console.error('The wizard is interactive; --json is not supported.');
    return 1;
  }
  const {
    runRestoreWizard,
    runBackupWizard,
    runRecoveryMenu,
    runMachineCheck,
    askPowerNow,
    createConsoleIO,
    scanDrivesForImages,
    findStandardDriverFolder,
    SHELL_EXIT_CODE
  } = await import('./restore-wizard');
  const { hasRecoveryProtector, isWinPE, listBitlockerStatus } = await import('../utils/bitlocker');
  const { unlockVolume } = await import('../utils/bitlocker-unlock');
  const io = createConsoleIO();
  // Console colour, resolved once: the recovery environment must never show
  // escape sequences at someone whose machine is already broken.
  const style = createStyle();
  const menuDeps: RecoveryMenuDeps = {
    collectStatus: async () => {
      const disks = await diskEnumerator.getDisks();
      let imagesFound: number;
      try {
        imagesFound = scanDrivesForImages().length;
      } catch {
        imagesFound = 0;
      }
      return {
        opbsVersion: process.env.OPBS_VERSION || 'unknown',
        disks: disks.map((d) => ({
          index: d.index,
          model: d.model ?? '',
          size: d.size,
          partitions: d.partitions?.length ?? 0
        })),
        imagesFound
      };
    },
    listPartitions: async (diskIndex) =>
      (await diskEnumerator.getPartitions(diskIndex)).map((p) => ({
        partitionIndex: p.partitionIndex,
        size: p.size,
        driveLetter: p.driveLetter ?? undefined
      })),
    scanImages: () => scanDrivesForImages()
  };
  const restoreOnly = ctx.argv.includes('--restore');
  const backupOnly = ctx.argv.includes('--backup');
  const presetDestination = flagValue(ctx.argv, '--destination')?.trim() || undefined;
  const restoreWizardDeps: WizardDeps = {
    scanDrives: async () => scanDrivesForImages(),
    scanDir: async (dir) => {
      const entries = scanBackupDirectory(dir).map((entry) => ({
        path: entry.path,
        name: entry.name,
        size: entry.size,
        timestamp: entry.timestamp,
        incremental: entry.incremental,
        encrypted: entry.encrypted
      }));
      // Macrium containers are not prune/chain entries, so
      // scanBackupDirectory skips them; list them for restore selection.
      for (const name of fs.readdirSync(dir)) {
        const lower = name.toLowerCase();
        if (!lower.endsWith('.mrimgx') && !lower.endsWith('.mrimg')) continue;
        try {
          const filePath = path.join(dir, name);
          const stat = fs.statSync(filePath);
          entries.push({
            path: filePath,
            name,
            size: stat.size,
            timestamp: stat.mtimeMs,
            incremental: false,
            encrypted: false
          });
        } catch {
          /* unreadable - skip */
        }
      }
      return entries.sort((a, b) => b.timestamp - a.timestamp);
    },
    describeImage: async (imagePath) => {
      const summary = summarizeImage(imagePath);
      return {
        encrypted: summary.encrypted,
        incremental: summary.incremental,
        totalSize: summary.totalSize,
        partitions: summary.partitions.map((p) => ({ index: p.index, size: p.size, fsType: p.fsType })),
        sourceDisk: summary.sourceDisk
      };
    },
    getDisks: async () =>
      (await diskEnumerator.getDisks()).map((disk) => ({
        index: disk.index,
        size: disk.size,
        model: disk.model ?? '',
        serial: disk.serial ?? ''
      })),
    getPartitions: async (diskIndex) =>
      (await diskEnumerator.getPartitions(diskIndex)).map((part) => ({
        partitionIndex: part.partitionIndex,
        size: part.size,
        fsType: part.fsType ?? '',
        label: part.label ?? ''
      })),
    preflight: (config) => restoreEngine.buildJob(config),
    renderPlan: (plan) => renderRestorePlan(plan),
    execute: (config, onProgress) => executeWizardRestore(config, onProgress),
    isWinPE: () => isWinPE(),
    findDriverFolder: () => findStandardDriverFolder()
  };
  const backupWizardDeps: BackupWizardDeps = {
    getDisks: async () =>
      (await diskEnumerator.getDisks()).map((d) => ({
        index: d.index,
        size: d.size,
        model: d.model ?? '',
        serial: d.serial ?? ''
      })),
    getPartitions: async (diskIndex) =>
      (await diskEnumerator.getPartitions(diskIndex)).map((p) => ({
        partitionIndex: p.partitionIndex,
        size: p.size,
        fsType: p.fsType ?? '',
        label: p.label ?? '',
        driveLetter: p.driveLetter ?? undefined
      })),
    isWinPE: () => isWinPE(),
    platform: process.platform,
    ...(presetDestination ? { presetDestination } : {}),
    getBitlockerStatus: async () => {
      const result = await listBitlockerStatus({ refresh: true });
      return {
        ok: result.ok,
        error: result.error,
        volumes: result.volumes.map((v) => ({
          letter: v.letter,
          locked: v.locked,
          volumeType: v.volumeType,
          conversion: v.conversion,
          hasRecoveryProtector: hasRecoveryProtector(v)
        }))
      };
    },
    unlockBitlocker: async (letter, recoveryPassword) => {
      const result = await unlockVolume(letter, recoveryPassword);
      return result.ok ? { ok: true } : { ok: false, error: result.error };
    },
    listDestinations: async () => {
      if (process.platform === 'linux') {
        const { listLinuxBackupDestinations } = await import('../utils/linux-backup');
        const result = await listLinuxBackupDestinations();
        return result.destinations.map((d) => ({
          path: d.path,
          label: d.label,
          freeBytes: d.freeBytes
        }));
      }
      // NOT listMediaDrives(): that shells out to PowerShell, which does
      // not exist in WinPE - the recovery environment then saw "no
      // destination volume" for a partition diskpart could see plainly.
      const { listVolumesFs } = await import('../utils/media-drives');
      return listVolumesFs()
        .filter((v) => v.letter !== 'X') // the WinPE RAM drive
        .map((v) => ({
          path: `${v.letter}:\\`,
          label: `${v.letter}: ${v.label || 'Local disk'}`,
          freeBytes: v.freeBytes
        }));
    },
    execute: async (config, onProgress) => {
      const jobConfig: BackupJobConfig = {
        sourceDiskIndex: config.sourceDiskIndex,
        sourcePartitions: config.sourcePartitions,
        destinationPath: config.destinationPath,
        compressionLevel: config.compressionLevel,
        verificationEnabled: config.verificationEnabled,
        usedBlocksOnly: config.usedBlocksOnly,
        readUnlockedVolumeNoVss: config.readUnlockedVolumeNoVss,
        ...(config.allowInconsistentCapture ? { allowInconsistentCapture: true } : {})
      };
      if (process.platform === 'linux') {
        const result = await executeWizardBackup(jobConfig, (progress) =>
          onProgress({
            phase: progress.phase,
            percent: progress.percent,
            bytesDone: progress.bytesDone,
            totalBytes: progress.totalBytes,
            speed: progress.speed,
            currentPartition: progress.currentPartition
          })
        );
        return {
          ok: result.ok,
          bytesWritten: result.bytesWritten,
          error: result.error,
          warnings: result.warnings
        };
      }
      const result = await imagingEngine.runBackup(jobConfig, (progress) =>
        onProgress({
          phase: progress.phase,
          percent: progress.percent,
          bytesDone: progress.bytesDone,
          totalBytes: progress.totalBytes,
          speed: progress.speed,
          currentPartition: progress.currentPartition
        })
      );
      return {
        ok: result.ok,
        bytesWritten: result.bytesWritten,
        error: result.error,
        warnings: result.warnings
      };
    }
  };
  try {
    // `wizard --restore`: the Linux rescue menu calls the guided wizard
    // directly (it provides its own menu); WinPE-style flows keep the
    // recovery menu below.
    if (restoreOnly) {
      return await runRestoreWizard(io, restoreWizardDeps, style);
    }
    // `wizard --backup`: the Linux rescue menu already mounted a writable
    // destination and runs the guided backup wizard directly.
    if (backupOnly) {
      return await runBackupWizard(io, backupWizardDeps, style);
    }
    // The recovery media used to open the restore wizard directly, so a user
    // who wanted to SAVE a machine that would not boot had no path. Offer the
    // choice first - and keep offering it: every action comes back here, so
    // the command prompt is not a one-way door out of the tool, and leaving
    // the machine does not depend on knowing that `wpeutil shutdown` exists
    // (field report 2026-11-01: the tester closed the console instead, which
    // dropped the machine into Windows repair mode).
    for (;;) {
      const choice = await runRecoveryMenu(io, { style, deps: menuDeps });
      if (choice === 'exit') return 0;

      // Read-only report on this machine. Nothing here writes, locks or
      // dismounts — it exists so a user can see what they have before being
      // asked what to do with it (the "test harness first" idea).
      if (choice === 'check') {
        await runMachineCheck(io, menuDeps, style);
        continue;
      }

      if (choice === 'shell') {
        if (!process.env.OPBS_WINPE) {
          // Not the recovery media, so there is no batch script to hand the
          // console to. The user already has a prompt; leave it.
          io.print('');
          io.print('  Leaving the wizard - your own command prompt is still open.');
          return 0;
        }
        // Hand the console to restore.cmd, which opens the shell and comes
        // back here when it exits. Spawning cmd from inside this process
        // would put node and the shell on the same console handle.
        io.print('');
        io.print('  Type  exit  to come back to this menu.');
        return SHELL_EXIT_CODE;
      }

      if (choice === 'reboot' || choice === 'shutdown') {
        if (!(await askPowerNow(io, choice))) continue;
        io.print(choice === 'reboot' ? '  Rebooting...' : '  Shutting down...');
        const power = await systemPower(choice);
        if (power.ok) return 0;
        io.print(`  Could not ${choice === 'reboot' ? 'reboot' : 'shut down'}: ${power.error}`);
        io.print('  Nothing was changed - pick another option.');
        continue;
      }

      if (choice === 'backup') {
        await runBackupWizard(io, backupWizardDeps, style);
        continue;
      }

      await runRestoreWizard(io, restoreWizardDeps, style);
    }
  } finally {
    io.close();
  }
}

interface DrillOutput {
  ok: boolean;
  restored: boolean;
  validated: boolean;
  failures: string[];
  imagePath: string;
  fsValidation?: Array<{
    partitionIndex: number;
    label: string;
    ok: boolean;
    skipped?: boolean;
    error?: string;
    note?: string;
  }>;
  /** Partitions with no filesystem to check (MSR, vendor reserved, non-Windows). */
  skipped?: number;
  /** Phase C3: capture provenance of the drilled source image (when known). */
  sourceConsistency?: BackupConsistency;
  durationMs: number;
}

async function cmdDrill(ctx: CommandContext): Promise<number> {
  const jsonOutPath = flagValue(ctx.argv, '--json-out');
  const started = Date.now();

  let config: {
    kind?: string;
    imagePath: string;
    targetDiskIndex: number;
    targetPartitions: number[];
    verifyBeforeWrite?: boolean;
    applyDeltas?: boolean;
    compressionThreads?: number;
    validateAfterWrite?: boolean;
    passphrase?: string;
    priority?: JobPriority;
  };

  const dirFlag = flagValue(ctx.argv, '--dir');
  if (dirFlag) {
    if (isCloudImageLocation(dirFlag)) {
      console.error('drill --dir takes a local directory; for cloud destinations use a scheduled restore drill (Settings → Scheduled Restore Drills)');
      return 1;
    }
    // Inline mode: drill the newest unencrypted image in a directory (no
    // passphrase source here — encrypted images drill via the scheduled
    // drill's configured passphrase).
    const diskFlag = flagValue(ctx.argv, '--disk');
    if (diskFlag === undefined) {
      console.error('Usage: drill --dir <directory> --disk <targetDiskIndex> [--verify] [--elevated] [--priority normal|below-normal|idle] [--json-out FILE]');
      return 1;
    }
    const diskIndex = Number(diskFlag);
    if (!Number.isInteger(diskIndex) || diskIndex < 0) {
      console.error('--disk must be a non-negative disk index');
      return 1;
    }
    const picked = pickDrillImage(scanBackupDirectory(dirFlag));
    if (!picked) {
      console.error(
        `No drillable images in ${dirFlag} (encrypted images need a scheduled drill with a passphrase); skipping drill`
      );
      return 1;
    }
    const imagePath = picked.path;
    const summary = summarizeImage(imagePath);
    config = {
      kind: 'restore-drill',
      imagePath,
      targetDiskIndex: diskIndex,
      targetPartitions: summary.partitions.map((p) => p.index),
      verifyBeforeWrite: ctx.argv.includes('--verify'),
      applyDeltas: true
    };
  } else {
    const configPath = ctx.argv[0];
    if (!configPath) {
      console.error('Usage: drill [<config.json>|--dir <dir> --disk <targetDiskIndex>] [--elevated] [--priority normal|below-normal|idle] [--json-out FILE]');
      return 1;
    }
    config = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
    if (!config.imagePath || config.targetDiskIndex === undefined) {
      console.error('Drill config requires imagePath and targetDiskIndex.');
      return 1;
    }
  }

  config.validateAfterWrite = true;
  config.applyDeltas = config.applyDeltas ?? true;
  const priority = parsePriorityFlag(ctx.argv);
  if (priority) {
    config.priority = priority;
  }

  // Cloud drill configs stage the chain to a temp dir (like cmdRestore); the
  // ORIGINAL URI is what gets reported so drill history keeps a durable label.
  const reportedImagePath = String(config.imagePath);
  const knownSourceConsistency = isCloudImageLocation(reportedImagePath)
    ? undefined
    : resolveRestoreSourceConsistency({
        imagePath: reportedImagePath,
        applyDeltas: config.applyDeltas
      });
  let staged: StagedCloudImage | undefined;
  if (isCloudImageLocation(reportedImagePath)) {
    if (!ctx.opts.json) console.error(`Staging cloud image ${reportedImagePath}…`);
    staged = await materializeImageFromCloud(reportedImagePath, {});
    config.imagePath = staged.imagePath;
  }

  const finish = (result: {
    ok: boolean;
    error?: string;
    fsValidation?: Array<{
      partitionIndex: number;
      label: string;
      ok: boolean;
      skipped?: boolean;
      error?: string;
      note?: string;
    }>;
    drill?: { ok: boolean; failures?: string[] };
    sourceConsistency?: BackupConsistency;
  }): number => {
    const restored = result.ok;
    const validated = restored && result.drill?.ok === true;
    const failures = result.drill?.failures ?? (result.ok ? [] : [result.error ?? 'restore failed']);
    const validatedCount = (result.fsValidation ?? []).filter((p) => p.ok && !p.skipped).length;
    const skippedCount = (result.fsValidation ?? []).filter((p) => p.skipped).length;
    const sourceConsistency =
      result.sourceConsistency !== undefined &&
      backupConsistencyError(result.sourceConsistency) === null
        ? result.sourceConsistency
        : knownSourceConsistency;
    const output: DrillOutput = {
      ok: restored && validated,
      restored,
      validated,
      failures,
      imagePath: reportedImagePath,
      fsValidation: result.fsValidation,
      skipped: skippedCount > 0 ? skippedCount : undefined,
      ...(sourceConsistency ? { sourceConsistency } : {}),
      durationMs: Date.now() - started
    };
    const consistencyNote = sourceConsistency
      ? `; source backup consistency: ${formatBackupConsistency(sourceConsistency)}`
      : '';
    if (jsonOutPath) {
      fs.writeFileSync(jsonOutPath, JSON.stringify(output, null, 2));
    }
    if (ctx.opts.json) {
      console.log(JSON.stringify(output, null, 2));
    } else if (restored && validated) {
      const skippedNote = skippedCount > 0 ? `, skipped ${skippedCount} with no filesystem` : '';
      console.log(
        `Drill PASSED: ${path.basename(reportedImagePath)} restored to disk ${config.targetDiskIndex} and validated ${validatedCount} partition(s)${skippedNote}${consistencyNote}`
      );
    } else if (restored) {
      console.error(`Drill FAILED: filesystem validation error(s): ${failures.join('; ')}${consistencyNote}`);
    } else {
      console.error(`Drill FAILED: restore error: ${result.error}${consistencyNote}`);
    }
    return restored && validated ? 0 : 1;
  };

  try {
    if (ctx.argv.includes('--elevated')) {
      const job = await restoreEngine.buildJob(config);
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-drill-inproc-'));
      const jobPath = path.join(dir, 'job.json');
      const resultPath = path.join(dir, 'result.json');
      const progressPath = path.join(dir, 'progress.json');
      const cancelPath = path.join(dir, 'cancel');
      try {
        fs.writeFileSync(jobPath, JSON.stringify(job));
        await dispatchHelperJob(jobPath, resultPath, progressPath, cancelPath);
        const result = JSON.parse(fs.readFileSync(resultPath, 'utf-8'));
        return finish(result);
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }

    const result = await restoreEngine.runRestore(config, (progress) => {
      if (!ctx.opts.json) {
        process.stdout.write(
          `\r[${progress.phase}] ${progress.percent.toFixed(0)}%  ` +
            `${progress.currentPartition || ''}  ${formatBytes(progress.bytesDone)} at ` +
            `${formatBytes(progress.speed)}/s     `
        );
      }
    });
    return finish(result);
  } finally {
    staged?.cleanup();
  }
}

async function cmdClone(ctx: CommandContext): Promise<number> {
  const configPath = ctx.argv[0];
  if (!configPath) {
    console.error(
      'Usage: clone <config.json> [--elevated] [--priority normal|below-normal|idle] [--used-blocks-only] [--layout P:OFF[:SIZE],...] [--table-scheme gpt|mbr|auto] [--confirm-layout] [--no-write-table] [--acknowledge-same-disk]'
    );
    return 1;
  }
  const config = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
  const priority = parsePriorityFlag(ctx.argv);
  if (priority) {
    config.priority = priority;
  }

  if (ctx.argv.includes('--used-blocks-only')) {
    config.usedBlocksOnly = true;
  }
  const layoutFlag = flagValue(ctx.argv, '--layout');
  if (layoutFlag !== undefined) {
    config.targetLayout = layoutFlag
      .split(',')
      .filter(Boolean)
      .map((pair) => {
        const parts = pair.split(':').map((n) => Number(n));
        const partitionIndex = parts[0];
        const offset = parts[1];
        if (!Number.isInteger(partitionIndex) || partitionIndex < 0 || !Number.isInteger(offset) || offset < 0) {
          throw new Error(`Invalid --layout entry "${pair}"; expected P:OFF[:SIZE] with non-negative integers`);
        }
        if (parts.length > 2) {
          if (!Number.isInteger(parts[2]) || parts[2] <= 0) {
            throw new Error(`Invalid --layout size in "${pair}"; expected a positive integer of bytes`);
          }
          return { partitionIndex, offset, size: parts[2] };
        }
        return { partitionIndex, offset };
      });
  }
  if (ctx.argv.includes('--confirm-layout')) {
    config.acknowledgeLayout = true;
  }
  const tableSchemeFlag = flagValue(ctx.argv, '--table-scheme');
  if (tableSchemeFlag !== undefined) {
    if (!['gpt', 'mbr', 'auto'].includes(tableSchemeFlag)) {
      console.error('--table-scheme must be one of: gpt, mbr, auto');
      return 1;
    }
    config.tableScheme = tableSchemeFlag;
  }
  if (ctx.argv.includes('--no-write-table')) {
    config.writePartitionTable = false;
  }
  if (ctx.argv.includes('--acknowledge-same-disk')) {
    config.acknowledgeSameDisk = true;
  }

  if (ctx.argv.includes('--elevated')) {
    return await runJobInProcess(function () {
      return cloneEngine.buildJob(config);
    }, ctx);
  }

  const result = await cloneEngine.runClone(config, (progress) => {
    if (!ctx.opts.json) {
      process.stdout.write(
        `\r[${progress.phase}] ${progress.percent.toFixed(0)}%  ` +
          `${progress.currentPartition || ''}  ${formatBytes(progress.bytesDone)} at ` +
          `${formatBytes(progress.speed)}/s     `
      );
    }
  });
  if (!ctx.opts.json) {
    process.stdout.write('\n');
    console.log(
      result.ok
        ? `Clone OK (${formatBytes(result.bytesWritten)}${result.usedBlocksSkipped ? `, ${result.usedBlocksSkipped} free blocks skipped` : ''})`
        : `Clone FAILED: ${result.error}`
    );
    if (result.warnings?.length) {
      for (const warning of result.warnings) {
        console.log(`warning: ${warning}`);
      }
    }
  } else {
    console.log(JSON.stringify(result, null, 2));
  }
  return result.ok ? 0 : 1;
}

/** Execute a prebuilt job in this process (scheduled/elevated context). */
async function runJobInProcess(
  buildJob: () => Promise<unknown>,
  ctx: CommandContext,
  onResult?: (result: JobResult) => Promise<void> | void
): Promise<number> {
  const job = await buildJob();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-scheduled-'));
  const jobPath = path.join(dir, 'job.json');
  const resultPath = path.join(dir, 'result.json');
  const progressPath = path.join(dir, 'progress.json');
  const cancelPath = path.join(dir, 'cancel');
  // The job normally reports progress over a named pipe to the launcher that
  // spawned it; here it runs in-process, so hand it a stand-in that prints.
  // Without this an elevated/inline restore is a silent console for minutes -
  // exactly what a user in the recovery environment asked for feedback on.
  let printedProgress = false;
  // Only `send` is ever called on it - the rest of the PipeClient surface
  // (socket, connect, ...) is the real transport, which this stand-in replaces.
  const progressPipe = {
    send: (msg: unknown): boolean => {
      const m = msg as {
        type?: string;
        phase?: string;
        percent?: number;
        bytesDone?: number;
        speed?: number;
        currentPartition?: string;
      };
      if (m && m.type === 'progress' && !ctx.opts.json) {
        printedProgress = true;
        process.stdout.write(
          `\r[${m.phase ?? 'working'}] ${Number(m.percent ?? 0).toFixed(0)}%  ` +
            `${m.currentPartition || ''}  ${formatBytes(Number(m.bytesDone ?? 0))} at ` +
            `${formatBytes(Number(m.speed ?? 0))}/s     `
        );
      }
      return true;
    }
  } as unknown as PipeClient;
  try {
    fs.writeFileSync(jobPath, JSON.stringify(job));
    await dispatchHelperJob(jobPath, resultPath, progressPath, cancelPath, undefined, progressPipe);
    if (printedProgress) process.stdout.write('\n');
    const result = JSON.parse(fs.readFileSync(resultPath, 'utf-8')) as JobResult;
    // --result <path>: persist the outcome, warnings included. A caller that
    // reboots or closes the console seconds later (the recovery environment)
    // cannot rely on stdout, and a warning nobody can read is not a warning.
    const resultOut = flagValue(ctx.argv, '--result');
    if (resultOut) {
      try {
        fs.writeFileSync(
          resultOut,
          JSON.stringify({ ...result, finishedAt: new Date().toISOString() }, null, 2)
        );
      } catch (error) {
        console.error(
          `warning: could not write ${resultOut}: ${error instanceof Error ? error.message : error}`
        );
      }
    }
    if (ctx.opts.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(result.ok ? `Job OK (${formatBytes(result.bytesWritten)})` : `Job FAILED: ${result.error}`);
      const jobWarnings = (result as { warnings?: string[] }).warnings;
      if (result.ok && jobWarnings?.length) {
        for (const warning of jobWarnings) {
          console.log(`warning: ${warning}`);
        }
      }
    }
    if (onResult && result.ok) {
      try {
        await onResult(result);
      } catch (error) {
        console.error(error instanceof Error ? error.message : error);
        return 1;
      }
    }
    return result.ok ? 0 : 1;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Filesystem-level consistency of an image partition: does the allocation map
 * agree with what the files claim? Block verification cannot answer this —
 * the 2026-11-03 images passed every CRC and were still internally
 * inconsistent. This is the check that sees it, so it is worth being able to
 * run on any image without restoring it first.
 */
async function cmdFsCheck(ctx: CommandContext): Promise<number> {
  const imagePath = ctx.argv[0];
  if (!imagePath) {
    console.error('Usage: fscheck <image.opbs> [--partition N] [--json]');
    return 1;
  }
  const { baseVolumePath, resolveImageChain } = await import('../imaging/image-format');
  const { partitionReaderForChain, readChainInfos } = await import('../imaging/image-browse');
  const { checkFilesystemConsistency, describeConsistency } = await import('../imaging/fs/fs-consistency');
  const chain = resolveImageChain(baseVolumePath(imagePath));
  const { info } = readChainInfos(chain)[0];
  const partitionFlag = flagValue(ctx.argv, '--partition');
  const indexes =
    partitionFlag !== undefined
      ? [Number(partitionFlag)]
      : info.partitions.map((p) => p.partitionIndex);

  let anyFailed = false;
  const reports: Array<{ partitionIndex: number; report: import('../imaging/fs/ntfs-consistency').ConsistencyReport }> = [];
  for (const partitionIndex of indexes) {
    try {
      const { reader } = partitionReaderForChain(chain, partitionIndex);
      reports.push({ partitionIndex, report: checkFilesystemConsistency(reader) });
    } catch (error) {
      reports.push({
        partitionIndex,
        report: {
          ok: true,
          clusterSize: 0,
          totalClusters: 0,
          recordsChecked: 0,
          claimedButFree: [],
          doubleClaimed: [],
          unreferencedClusterCount: 0,
          truncated: error instanceof Error ? error.message : String(error)
        }
      });
    }
    if (!reports[reports.length - 1].report.ok) anyFailed = true;
  }

  if (ctx.opts.json) {
    console.log(JSON.stringify(reports, null, 2));
  } else {
    for (const { partitionIndex, report } of reports) {
      console.log(`partition ${partitionIndex}: ${describeConsistency(report)}`);
    }
    if (anyFailed) {
      console.error('At least one partition is internally inconsistent. Do not rely on this image.');
    }
  }
  return anyFailed ? 1 : 0;
}

async function cmdVerify(ctx: CommandContext): Promise<number> {
  const dir = flagValue(ctx.argv, '--dir');
  const jsonOutPath = flagValue(ctx.argv, '--json-out');
  const scope = (flagValue(ctx.argv, '--scope') ?? 'newest') as 'newest' | 'all';
  const passphrase = resolvePassphrase(ctx.argv).value;

  if (dir) {
    return await verifyDirectory(dir, scope, passphrase, ctx.opts.json, jsonOutPath);
  }

  const imagePath = ctx.argv[0];
  if (!imagePath) {
    console.error('Usage: verify <image.opbs> [--passphrase p]');
    return 1;
  }
  let key: Buffer | undefined;
  let info: ReturnType<typeof readImageInfo>;
  try {
    info = readImageInfo(imagePath);
  } catch (error) {
    // Report a damaged/truncated image as a FAILED verification instead of
    // letting the raw parse error escape without context.
    console.error(`FAILED: ${error instanceof Error ? error.message : error}`);
    return 1;
  }
  if (passphrase && info.header.cipherId !== 0) {
    key = deriveImageKey(passphrase, info.header.salt, info.header.kdfIterations);
  }
  const result = await verifyImage(imagePath, key);
  // Block verification answers "did every frame survive?". It cannot see an
  // image whose filesystem is internally inconsistent — the 2026-11-03
  // images passed every CRC and still restored as a corrupt filesystem. Ask
  // the filesystem too, and say so when we could not.
  const { checkImageConsistency, describeConsistency } = await import('../imaging/fs/fs-consistency');
  const fsReports: Array<{ partitionIndex: number; summary: string; ok: boolean }> = [];
  for (const p of readImageInfo(imagePath).partitions) {
    const report = checkImageConsistency(imagePath, p.partitionIndex, passphrase);
    fsReports.push(
      report
        ? { partitionIndex: p.partitionIndex, summary: describeConsistency(report), ok: report.ok }
        : {
            partitionIndex: p.partitionIndex,
            summary: 'not checked (not NTFS or ext2/3/4, or unreadable without a passphrase)',
            ok: true
          }
    );
  }
  const fsOk = fsReports.every((r) => r.ok);
  const ok = result.ok && fsOk;
  if (ctx.opts.json) {
    console.log(JSON.stringify({ ...result, ok, filesystem: fsReports }, null, 2));
  } else if (ok) {
    console.log(`OK: ${result.blocksVerified} block(s) verified`);
    for (const r of fsReports) console.log(`  partition ${r.partitionIndex}: ${r.summary}`);
  } else {
    console.error(`FAILED: ${result.error ?? `${result.blocksVerified} block(s) verified; no frame data in image`}`);
    for (const r of fsReports) console.error(`  partition ${r.partitionIndex}: ${r.summary}`);
  }
  return ok ? 0 : 1;
}

interface VerifySummary {
  ok: boolean;
  directory: string;
  scope: 'newest' | 'all';
  checked: number;
  verified: number;
  failed: number;
  skippedEncrypted: number;
  images: Array<{
    name: string;
    ok: boolean;
    skippedEncrypted?: boolean;
    blocksVerified?: number;
    error?: string;
  }>;
}

async function verifyDirectory(
  dir: string,
  scope: 'newest' | 'all',
  passphrase: string | undefined,
  json: boolean,
  jsonOutPath?: string
): Promise<number> {
  const entries = selectImagesForVerify(scanBackupDirectory(dir), scope);
  const summary: VerifySummary = {
    ok: true,
    directory: dir,
    scope,
    checked: 0,
    verified: 0,
    failed: 0,
    skippedEncrypted: 0,
    images: []
  };

  for (const entry of entries) {
    summary.checked++;
    if (entry.encrypted) {
      if (!passphrase) {
        summary.skippedEncrypted++;
        summary.images.push({ name: entry.name, ok: true, skippedEncrypted: true });
        continue;
      }
      const info = readImageInfo(entry.path);
      const key = passphrase ? deriveImageKey(passphrase, info.header.salt, info.header.kdfIterations) : undefined;
      const verified = await verifyImage(entry.path, key);
      if (verified.ok) {
        summary.verified++;
        summary.images.push({ name: entry.name, ok: true, blocksVerified: verified.blocksVerified });
} else {
        summary.failed++;
        summary.ok = false;
        summary.images.push({ name: entry.name, ok: false, error: verified.error ?? 'no frame data in image' });
      }
      continue;
    }
    const verified = await verifyImage(entry.path);
    if (verified.ok) {
      summary.verified++;
      summary.images.push({ name: entry.name, ok: true, blocksVerified: verified.blocksVerified });
    } else {
      summary.failed++;
      summary.ok = false;
      summary.images.push({ name: entry.name, ok: false, error: verified.error ?? 'no frame data in image' });
    }
  }

  if (jsonOutPath) {
    fs.writeFileSync(jsonOutPath, JSON.stringify(summary, null, 2), 'utf-8');
  }
  if (json) {
    console.log(JSON.stringify(summary, null, 2));
  } else {
    for (const image of summary.images) {
      if (image.skippedEncrypted) {
        console.log(`  ~ ${image.name} (encrypted, skipped)`);
      } else if (image.ok) {
        console.log(`  + ${image.name} (${image.blocksVerified} blocks)`);
      } else {
        console.log(`  ! ${image.name}: ${image.error}`);
      }
    }
    console.log(
      `${summary.directory}: ${summary.verified} verified, ${summary.failed} failed, ${summary.skippedEncrypted} skipped (encrypted)`
    );
  }
  return summary.failed === 0 ? 0 : 1;
}

async function cmdScrub(ctx: CommandContext): Promise<number> {
  const dir = flagValue(ctx.argv, '--dir');
  if (!dir) {
    console.error('Usage: scrub --dir <directory> [--scope newest|all] [--repair] [--passphrase p] [--json] [--json-out FILE]');
    return 1;
  }
  const scope = (flagValue(ctx.argv, '--scope') ?? 'all') as 'newest' | 'all';
  const repair = ctx.argv.includes('--repair');
  const passphrase = resolvePassphrase(ctx.argv).value;
  const jsonOutPath = flagValue(ctx.argv, '--json-out');

  const summary = scrubDirectory(dir, { scope, repair, passphrase });
  if (jsonOutPath) {
    fs.writeFileSync(jsonOutPath, JSON.stringify(summary, null, 2), 'utf-8');
  }
  if (ctx.opts.json) {
    console.log(JSON.stringify(summary, null, 2));
    return summary.ok ? 0 : 1;
  }
  for (const image of summary.images) {
    if (image.stillFailed > 0) {
      console.log(`  ! ${image.name}: ${image.firstError ?? 'corrupt blocks remain'}`);
    } else if (image.repaired > 0) {
      console.log(`  + ${image.name}: repaired ${image.repaired} block(s)`);
    } else if (image.parityPresent && image.blocksChecked > 0) {
      console.log(`  + ${image.name} (${image.blocksChecked} blocks, parity protected)`);
    } else if (image.blocksChecked > 0) {
      console.log(`  + ${image.name} (${image.blocksChecked} blocks, no parity sidecar)`);
    } else {
      console.log(`  ~ ${image.name} (no block data)`);
    }
  }
  console.log(
    `${summary.directory}: ${summary.okCount} ok, ${summary.failed} failed, ` +
      `${summary.skippedEncrypted} skipped (encrypted), ${summary.repairedBlocks} block(s) repaired`
  );
  return summary.ok ? 0 : 1;
}

async function cmdParity(ctx: CommandContext): Promise<number> {
  const action = ctx.argv[0];
  const imagePath = ctx.argv[1];
  if (!action || !imagePath) {
    console.error('Usage: parity build|verify|repair <image.opbs> [--block N]');
    return 1;
  }
  if (!fs.existsSync(imagePath)) {
    console.error(`Image does not exist: ${imagePath}`);
    return 1;
  }

  switch (action) {
    case 'build': {
      const report = buildParity(imagePath, undefined, {
        maxBytes: getMaxFileSizeForFs(detectFilesystemType(imagePath)) || undefined
      });
      console.log(
        `Built ${report.groups} parity group(s) covering ${report.blocksProtected} block(s) ` +
          `(${report.parityBytes} parity bytes) -> ${paritySidecarPath(imagePath)}`
      );
      return 0;
    }
    case 'verify': {
      const report = verifyParity(imagePath);
      if (report.ok) {
        console.log(`Parity OK (${report.groupsChecked} group(s) matched)`);
        return 0;
      }
      console.error(
        `Parity mismatch in ${report.mismatchedGroups.length} group(s) — ` +
          `corruption detected (image or sidecar); run 'parity repair' after confirming block damage`
      );
      return 1;
    }
    case 'repair': {
      const blockFlag = flagValue(ctx.argv, '--block');
      if (blockFlag) {
        const block = parseInt(blockFlag, 10);
        if (!Number.isInteger(block)) {
          console.error('--block must be an integer block index');
          return 1;
        }
        const report = repairParityBlock(imagePath, block);
        console.log(`Block ${block} repaired: ${report.message ?? 'frame rewritten'}`);
        return 0;
      }
      const scan = classifyImage(imagePath);
      const bad = scan.checks.filter((c) => !c.ok);
      if (bad.length === 0) {
        console.log('No corruption found; nothing to repair');
        return 0;
      }
      let failed = 0;
      for (const block of bad) {
        try {
          const report = repairParityBlock(imagePath, block.blockIndex);
          console.log(`Repaired block ${block.blockIndex}`);
          void report;
        } catch (error) {
          console.error(`Block ${block.blockIndex} NOT repaired: ${error instanceof Error ? error.message : error}`);
          failed++;
        }
      }
      return failed === 0 ? 0 : 1;
    }
    default:
      console.error('Usage: parity build|verify|repair <image.opbs> [--block N]');
      return 1;
  }
}

async function cmdChainCheck(ctx: CommandContext): Promise<number> {
  const dir = flagValue(ctx.argv, '--dir');
  if (!dir) {
    console.error('Usage: chain check --dir <directory> [--json]');
    return 1;
  }
  const report = buildChainHealthReport(dir);
  if (ctx.opts.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    for (const chain of report.chains) {
      if (chain.orphaned) {
        console.log(`  ! ${chain.rootName}: MISSING base ${chain.missingBaseName ?? '(unset)'} (restore impossible)`);
      } else if (!chain.complete) {
        console.log(`  ! ${chain.rootName}: broken chain (${chain.itemCount} image(s))`);
      } else if (chain.itemCount > 1) {
        console.log(`  + ${chain.rootName}: chain ok (${chain.itemCount} image(s))`);
      } else {
        console.log(`  + ${chain.rootName}: ok`);
      }
    }
    for (const name of report.unparseableImages) {
      console.log(`  ? ${name}: not parseable as an image`);
    }
    console.log(
      `${report.directory}: ${report.completeChains}/${report.chainCount} chains ok, ` +
        `${report.missingBases.length} missing base(s), ${report.unparseableImages.length} unparseable`
    );
  }
  return report.brokenChains === 0 ? 0 : 1;
}

/** Live progress line for `compact`; staging shows bytes, the rest blocks. */
function compactProgressPrinter(json: boolean) {
  return json
    ? undefined
    : (p: { phase: string; percent: number; blocksDone: number; blocksTotal: number; bytesDone: number; totalBytes: number }) => {
        const detail =
          p.phase === 'staging'
            ? `${formatBytes(p.bytesDone)}/${formatBytes(p.totalBytes)}`
            : `${p.blocksDone}/${p.blocksTotal} blocks`;
        process.stdout.write(`\r[${p.phase}] ${p.percent}% (${detail})   `);
      };
}

async function cmdCompact(ctx: CommandContext): Promise<number> {
  const imagePath = ctx.argv[0];
  if (!imagePath) {
    console.error(
      'Usage: compact <image|s3://…|sftp://…|ftp://…|webdavs://…> [--remove-source] [--dry-run] [--json] ' +
        '[--passphrase-file <file>] [--repo-keyfile <file>] [--repo-passphrase <p>] [--region <r>]'
    );
    return 1;
  }
  const removeSource = ctx.argv.includes('--remove-source');
  const dryRun = ctx.argv.includes('--dry-run');
  const passphrase = resolvePassphrase(ctx.argv).value;
  const repoKey: { passphrase?: string; keyfile?: string } = {};
  const repoPassphrase = flagValue(ctx.argv, '--repo-passphrase');
  if (repoPassphrase) repoKey.passphrase = repoPassphrase;
  const repoKeyfile = flagValue(ctx.argv, '--repo-keyfile');
  if (repoKeyfile) repoKey.keyfile = repoKeyfile;

  const result = await (isCloudImageLocation(imagePath)
    ? compactCloudChain({
        imagePath,
        passphrase,
        removeSource,
        dryRun,
        cloudStoreOptions: { region: flagValue(ctx.argv, '--region') },
        onProgress: compactProgressPrinter(ctx.opts.json)
      })
    : compactChain({
        imagePath,
        passphrase,
        ...(Object.keys(repoKey).length > 0 ? { repoKey } : {}),
        removeSource,
        dryRun,
        onProgress: compactProgressPrinter(ctx.opts.json)
      }));
  if (!ctx.opts.json && !dryRun) process.stdout.write('\n');

  if (ctx.opts.json) {
    console.log(JSON.stringify(result, null, 2));
    return result.ok ? 0 : 1;
  }

  if (result.plan.members.length > 0) {
    console.log('Chain (root-first):');
    for (const member of result.plan.members) {
      console.log(
        `  + ${member.path}  ${new Date(member.timestamp).toISOString()}  ` +
          `${member.blocks} block(s), ${formatBytes(member.bytes)}`
      );
    }
    console.log(
      `Composed: ${result.plan.uniqueBlocks} unique block(s), ` +
        `${formatBytes(result.plan.uniqueRawBytes)} raw -> ~${formatBytes(result.plan.estimatedOutputBytes)} output` +
        (result.plan.encrypted ? ' (encrypted)' : '')
    );
  }

  if (result.dryRun) {
    if (result.ok) {
      console.log(`[dry-run] would compact to ${result.outputPath ?? '(default name)'}`);
      if (removeSource) console.log('[dry-run] would then remove the old chain (newest first)');
    } else {
      console.error(`Gated: ${result.error}`);
    }
    return result.ok ? 0 : 1;
  }

  if (!result.ok) {
    console.error(`Compaction failed: ${result.error}${result.cancelled ? ' (cancelled)' : ''}`);
    return 1;
  }

  console.log(
    `Compacted ${result.plan.members.length} member(s) -> ${result.outputPath} ` +
      `(${result.blocksWritten} block(s), ${formatBytes(result.bytesWritten ?? 0)}, ` +
      `${(result.durationMs / 1000).toFixed(1)}s)`
  );
  if (removeSource) {
    for (const removed of result.sourcesRemoved ?? []) {
      console.log(`  - removed source: ${removed}`);
    }
  }
  for (const warning of result.warnings) {
    console.log(`  ! warning: ${warning}`);
  }
  return 0;
}

async function cmdTamperCheck(ctx: CommandContext): Promise<number> {
  const dir = flagValue(ctx.argv, '--dir');
  if (!dir) {
    console.error('Usage: tamper check --dir <directory> [--json]');
    return 1;
  }
  const report = detectTamper(dir);
  if (ctx.opts.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    if (!report.manifestPresent) {
      console.log(`${report.directory}: no manifest yet (run a backup to create one), nothing to compare against`);
      return 1;
    }
    for (const m of report.diff.missing) {
      console.log(`  ! deleted: ${m.name} (was ${m.manifestSize} bytes)`);
    }
    for (const s of report.diff.sizeChanged) {
      console.log(`  ! modified: ${s.name} (manifest ${s.manifestSize} → disk ${s.diskSize} bytes)`);
    }
    for (const u of report.diff.unexpected) {
      console.log(`  ! unexpected: ${u.name} (${u.size} bytes)`);
    }
    console.log(
      `${report.directory}: manifest ${report.manifestUpdatedAt ?? ''} — ` +
        `${report.diff.missing.length} missing, ${report.diff.sizeChanged.length} modified, ` +
        `${report.diff.unexpected.length} unexpected`
    );
    return report.ok ? 0 : 1;
  }
  return report.ok ? 0 : 1;
}

async function cmdStorageHealth(ctx: CommandContext): Promise<number> {
  const dir = flagValue(ctx.argv, '--dir');
  if (!dir) {
    console.error('Usage: storage-health --dir <directory> [--json]');
    return 1;
  }
  const report = await buildStorageHealthReport(dir, {
    keepFull: 0,
    keepDeltasPerFull: 0,
    retentionDays: 0,
    autoCleanup: false
  });
  if (ctx.opts.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`${report.path}\n  reliability: ${report.score}/100 (${report.status})`);
    for (const warning of report.warnings) {
      console.log(`  ! ${warning}`);
    }
    console.log(
      `  ${report.imageCount} image(s), ${report.chainCount} chain(s) ` +
        `(${report.completeChains} complete, ${report.brokenChains} broken), ` +
        `${report.verifiedImages} verified, ${report.parityProtectedImages} parity-protected, ` +
        `free ${report.freeBytes != null ? Math.round(((report.freeBytes / Math.max(1, report.totalBytes ?? 1)) * 100)) : '?'}%`
    );
    if (report.smart.available) {
      console.log(`  SMART: ${report.smart.warnings.length === 0 ? 'healthy' : report.smart.warnings.join('; ')}`);
    } else if (report.smart.driveLetter) {
      console.log(`  SMART: unavailable for ${report.smart.driveLetter}:`);
    }
  }
  return report.status === 'at-risk' ? 1 : 0;
}

async function cmdAnomalies(ctx: CommandContext): Promise<number> {
  const action = ctx.argv[0];
  if (action !== 'check') {
    console.error('Usage: anomalies check --dir <directory> [--json]');
    return 1;
  }
  const dir = flagValue(ctx.argv, '--dir');
  if (!dir) {
    console.error('Usage: anomalies check --dir <directory> [--json]');
    return 1;
  }
  const { detectAnomalies } = await import('../backup/anomaly-detect');
  const report = detectAnomalies(dir);
  if (ctx.opts.json) {
    console.log(JSON.stringify(report, null, 2));
    return report.ok ? 0 : 1;
  }
  console.log(`${report.directory}`);
  console.log(
    `  baseline: ${report.historyCount} run(s) in history` +
      (report.baseline.medianRatio != null ? `, ratio ~${report.baseline.medianRatio.toFixed(2)}` : '') +
      (report.baseline.medianSpeedMBs != null ? `, speed ~${report.baseline.medianSpeedMBs.toFixed(1)} MB/s` : '') +
      (report.baseline.medianIntervalMs != null
        ? `, cadence ~${Math.max(1, Math.round(report.baseline.medianIntervalMs / (24 * 3600 * 1000)))} day(s)`
        : '')
  );
  if (report.anomalies.length === 0) {
    console.log('  no anomalies');
  }
  let failed = false;
  for (const anomaly of report.anomalies) {
    const tag = anomaly.severity === 'critical' ? 'CRITICAL' : anomaly.severity === 'warning' ? 'warning' : 'note';
    const icon = anomaly.severity === 'info' ? '  ' : '! ';
    console.log(`  ${icon}${tag}: ${anomaly.message}`);
    if (anomaly.severity !== 'info') failed = true;
  }
  return failed ? 1 : 0;
}

async function cmdPerf(ctx: CommandContext): Promise<number> {
  const dir = flagValue(ctx.argv, '--dir');
  if (!dir) {
    console.error('Usage: perf --dir <directory> [--size MB] [--json]');
    return 1;
  }
  const sizeMb = Number(flagValue(ctx.argv, '--size'));
  const result = runDiskPerfTest(dir, Number.isFinite(sizeMb) && sizeMb > 0 ? { sizeBytes: sizeMb * 1024 * 1024 } : {});
  if (ctx.opts.json) {
    console.log(JSON.stringify(result, null, 2));
  } else if (result.ok) {
    const { penalty, label } = assessWriteSpeed(result.seqWriteMBs);
    console.log(
      `${result.directory}\n  write: ${result.seqWriteMBs.toFixed(1)} MiB/s | read: ${result.seqReadMBs.toFixed(1)} MiB/s | ${result.bytes} bytes`
    );
    if (label !== 'good') {
      console.log(`  note: write speed is ${label} for a backup destination (${result.seqWriteMBs.toFixed(0)} MiB/s)`);
    }
    if (penalty !== 0) {
      console.log(`  note: this will subtract ${Math.abs(penalty)} point(s) from the storage-health score`);
    }
  } else {
    console.error(`${result.directory}: write test failed — ${result.error}`);
  }
  return result.ok ? 0 : 1;
}

async function launchVssCli(job: VssJob): Promise<VssJobResult> {
  const launcher = launchElevatedJob<VssJob, unknown, VssJobResult>(job);
  return launcher.promise;
}

function printVssWriters(result: VssJobResult): void {
  const failed = (result.writers ?? []).filter((w) => w.stateCode !== 1 || !/no error|no error/i.test(w.lastError));
  for (const w of result.writers ?? []) {
    const flag = w.stateCode === 1 ? 'stable' : w.state === 'Unknown' ? 'unknown' : 'problem';
    console.log(`  ${w.name}  [${flag}]  last error: ${w.lastError || '—'}`);
  }
  for (const p of result.providers ?? []) {
    console.log(`  provider: ${p.name}${p.version ? ` (v${p.version})` : ''}`);
  }
  if (result.errors?.length) {
    for (const e of result.errors) console.error(`  error: ${e}`);
  }
  if ((result.writers ?? []).length === 0 && (result.providers ?? []).length === 0) {
    console.log('  no writers or providers returned');
  }
  if (failed.length > 0) {
    console.error(`  ${failed.length} writer(s) are not stable`);
  }
}

async function cmdVss(ctx: CommandContext): Promise<number> {
  const sub = ctx.argv[0];
  switch (sub) {
    case 'status': {
      const state = await queryVssServiceState();
      if (ctx.opts.json) {
        console.log(JSON.stringify(state, null, 2));
        return 0;
      }
      console.log(`VSS service (${state.displayName}):`);
      console.log(`  state: ${state.state} (code ${state.stateCode}) | start type: ${state.startType}`);
      if (state.queryError) {
        console.error(`  error: ${state.queryError}`);
        return 1;
      }
      if (state.running) {
        console.log('  ready: yes — shadow copies can be created');
      } else {
        console.log(`  ready: no — start the service (vss start) or check why it is stopped`);
      }
      return 0;
    }
    case 'writers': {
      let result: VssJobResult;
      try {
        result = await launchVssCli({ type: 'vss', operation: 'writers' });
      } catch (e: unknown) {
        console.error(e instanceof Error ? e.message : String(e));
        return 1;
      }
      if (ctx.opts.json) {
        console.log(JSON.stringify(result, null, 2));
      } else {
        printVssWriters(result);
      }
      const failed = (result.writers ?? []).some((w) => w.stateCode !== 1) || !result.ok;
      return failed ? 1 : 0;
    }
    case 'smoke-test': {
      const volume = normalizeVolumeRoot(ctx.argv[1] ?? '');
      if (!volume) {
        console.error('Usage: vss smoke-test <volume>  (e.g. "C:" or "C:\\")');
        return 1;
      }
      let result: VssJobResult;
      try {
        result = await launchVssCli({ type: 'vss', operation: 'smoke-test', volume });
      } catch (e: unknown) {
        console.error(e instanceof Error ? e.message : String(e));
        return 1;
      }
      if (ctx.opts.json) {
        console.log(JSON.stringify(result, null, 2));
      } else if (result.ok) {
        console.log(`Snapshot OK on ${volume} (${result.durationMs ?? '?'} ms): ${result.devicePath ?? result.id ?? ''} — deleted.`);
      } else {
        console.error(`Snapshot test failed on ${volume}: ${result.error ?? result.deleteError ?? 'unknown error'}`);
      }
      return result.ok ? 0 : 1;
    }
    case 'start':
    case 'stop': {
      if (sub === 'stop') {
        // Stopping VSS affects other programs using shadow copies; require confirmation.
        if (!ctx.argv.includes('--yes')) {
          console.error('This stops the Volume Shadow Copy service for every program on the machine. Pass --yes to proceed.');
          return 1;
        }
      }
      let result: VssJobResult;
      try {
        result = await launchVssCli({ type: 'vss', operation: sub });
      } catch (e: unknown) {
        console.error(e instanceof Error ? e.message : String(e));
        return 1;
      }
      if (ctx.opts.json) {
        console.log(JSON.stringify(result, null, 2));
      } else if (result.ok) {
        console.log(result.message ?? `${sub === 'start' ? 'Started' : 'Stopped'} the VSS service.`);
      } else {
        console.error(`${sub === 'start' ? 'Failed to start' : 'Failed to stop'} the VSS service: ${result.error ?? 'unknown error'}`);
      }
      return result.ok ? 0 : 1;
    }
    case 'repair': {
      if (!ctx.argv.includes('--yes')) {
        console.error('vss repair re-registers the core VSS DLLs and starts the service. Pass --yes to proceed.');
        return 1;
      }
      let result: VssJobResult;
      try {
        result = await launchVssCli({ type: 'vss', operation: 'repair' });
      } catch (e: unknown) {
        console.error(e instanceof Error ? e.message : String(e));
        return 1;
      }
      if (ctx.opts.json) {
        console.log(JSON.stringify(result, null, 2));
      } else {
        for (const r of result.results ?? []) {
          if (r.skipped) {
            console.log(`  ${r.dll}: not present — skipped`);
          } else if (r.ok) {
            console.log(`  ${r.dll}: re-registered`);
          } else {
            console.error(`  ${r.dll}: FAILED — ${r.error ?? 'unknown error'}`);
          }
        }
        if (result.service?.running) {
          console.log('  service: running');
        } else {
          console.error(`  service: not running${result.service?.startError ? ` — ${result.service.startError}` : ''}`);
        }
        if (result.error) console.error(`  error: ${result.error}`);
      }
      return result.ok ? 0 : 1;
    }
    default:
      console.error('Usage: vss <status|writers|smoke-test <volume>|start|stop|repair [--yes]>');
      return 1;
  }
}

async function cmdSchedule(ctx: CommandContext): Promise<number> {
  const action = ctx.argv[0];
  switch (action) {
    case 'install-backup':
      return cmdScheduleInstallBackup(ctx);
    case 'install-verify':
      return cmdScheduleInstallVerify(ctx);
    case 'install-drill':
      return cmdScheduleInstallDrill(ctx);
    case 'install-checkin':
      return cmdScheduleInstallCheckin(ctx);
    case 'remove': {
      const name = ctx.argv[1];
      if (!name) {
        console.error('Usage: schedule remove <name>');
        return 1;
      }
      await removeScheduledTask(name);
      console.log(`Removed scheduled task ${name}`);
      return 0;
    }
    case 'list': {
      const tasks = await listScheduledTasks();
      if (ctx.opts.json) {
        console.log(JSON.stringify(tasks, null, 2));
        return 0;
      }
      for (const task of tasks) {
        console.log(`${task.name}\t${task.status}\t${task.nextRun}\trun as ${task.runAs}`);
      }
      console.log(`${tasks.length} task(s)`);
      return 0;
    }
    default:
      console.error('Usage: schedule install-backup|install-verify|install-drill|install-checkin|list|remove <name>');
      return 1;
  }
}

function scheduleOptionsOf(ctx: CommandContext): {
  time?: string;
  onLogin: boolean;
  asSystem: boolean;
  runLevel?: 'high' | 'user';
} {
  return {
    time: flagValue(ctx.argv, '--time'),
    onLogin: ctx.argv.includes('--on-login'),
    asSystem: ctx.argv.includes('--as-system'),
    runLevel: ctx.argv.includes('--run-as-user') ? 'user' : 'high'
  };
}

async function cmdScheduleInstallBackup(ctx: CommandContext): Promise<number> {
  const name = ctx.argv[1];
  const configPath = flagValue(ctx.argv, '--config');
  if (!name || !configPath) {
    console.error('Usage: schedule install-backup <name> --config <config.json> [--time HH:MM|--on-login] [--as-system]');
    return 1;
  }
  const opts = scheduleOptionsOf(ctx);
  const commandLine = `"${process.execPath}" --cli backup "${configPath}" --elevated`;
  await registerScheduledTask(name, commandLine, opts);
  console.log(`Registered task "${name}": ${commandLine}`);
  return 0;
}

async function cmdScheduleInstallVerify(ctx: CommandContext): Promise<number> {
  const name = ctx.argv[1];
  const dir = flagValue(ctx.argv, '--dir');
  if (!name || !dir) {
    console.error('Usage: schedule install-verify <name> --dir <directory> [--scope newest|all] [--time HH:MM|--on-login]');
    return 1;
  }
  const opts = scheduleOptionsOf(ctx);
  const scope = flagValue(ctx.argv, '--scope') ?? 'newest';
  const commandLine = `"${process.execPath}" --cli verify --dir "${dir}" --scope ${scope}`;
  await registerScheduledTask(name, commandLine, opts);
  console.log(`Registered task "${name}": ${commandLine}`);
  return 0;
}

async function cmdScheduleInstallDrill(ctx: CommandContext): Promise<number> {
  const name = ctx.argv[1];
  const dir = flagValue(ctx.argv, '--dir');
  const disk = flagValue(ctx.argv, '--disk');
  if (!name || !dir || disk === undefined) {
    console.error('Usage: schedule install-drill <name> --dir <directory> --disk <targetDiskIndex> [--verify] [--time HH:MM|--on-login]');
    return 1;
  }
  if (!Number.isInteger(Number(disk)) || Number(disk) < 0) {
    console.error('--disk must be a non-negative disk index');
    return 1;
  }
  const opts = scheduleOptionsOf(ctx);
  const verify = ctx.argv.includes('--verify') ? ' --verify' : '';
  const commandLine = `"${process.execPath}" --cli drill --dir "${dir}" --disk ${disk}${verify} --elevated --json`;
  await registerScheduledTask(name, commandLine, opts);
  console.log(`Registered task "${name}": ${commandLine}`);
  return 0;
}

async function cmdScheduleInstallCheckin(ctx: CommandContext): Promise<number> {
  const name = ctx.argv[1];
  const settingsFile = flagValue(ctx.argv, '--settings');
  const server = flagValue(ctx.argv, '--server');
  if (!name || (!settingsFile && !server)) {
    console.error(
      'Usage: schedule install-checkin <name> --server <url> [--settings <file>] ' +
        '[--token-file <f>|--token <t>] [--dir <dir>]... [--no-media] [--auto-apply] [--policy-dir <dir>] ' +
        '[--time HH:MM|--on-login] [--run-as-user] [--as-system]'
    );
    return 1;
  }
  if (settingsFile && !fs.existsSync(settingsFile)) {
    console.error(`--settings file not found: ${settingsFile}`);
    return 1;
  }

  const opts = scheduleOptionsOf(ctx);
  let commandLine: string;
  if (settingsFile) {
    commandLine = `"${process.execPath}" --cli fleet checkin --settings "${settingsFile}"`;
  } else {
    const parts = [`"${process.execPath}" --cli fleet checkin --server "${server}"`];
    const tokenFile = flagValue(ctx.argv, '--token-file');
    const token = flagValue(ctx.argv, '--token');
    if (tokenFile) parts.push(`--token-file "${tokenFile}"`);
    if (token) {
      parts.push(`--token "${token}"`);
      console.log('note: --token is stored in cleartext inside the task definition; --token-file is safer');
    }
    for (const dir of flagValues(ctx.argv, '--dir')) parts.push(`--dir "${dir}"`);
    if (ctx.argv.includes('--no-media')) parts.push('--no-media');
    if (ctx.argv.includes('--auto-apply')) parts.push('--auto-apply');
    const policyDir = flagValue(ctx.argv, '--policy-dir');
    if (policyDir) parts.push(`--policy-dir "${policyDir}"`);
    commandLine = parts.join(' ');
    if (!tokenFile && !token) {
      console.log(
        'note: no token given — the task needs --token-file, --token, or OPBS_FLEET_TOKEN in its environment; ' +
          '--token-file (or a --settings file) is recommended for scheduled runs'
      );
    }
    if (commandLine.length > 250) {
      console.log('note: long command line — schtasks caps /TR at 261 chars; prefer a --settings file' +
        (ctx.argv.includes('--auto-apply') ? ' (with "autoApply": true inside it)' : ''));
    }
  }

  await registerScheduledTask(name, commandLine, opts);
  console.log(`Registered task "${name}": ${commandLine}`);
  return 0;
}

async function cmdPrune(ctx: CommandContext): Promise<number> {
  const dir = ctx.argv[0];
  if (!dir) {
    console.error('Usage: prune <directory> [--keep-full N] [--keep-deltas N] [--days N] [--dry-run]');
    return 1;
  }
  const keepFull = Number(flagValue(ctx.argv, '--keep-full') ?? '3');
  const keepDeltas = Number(flagValue(ctx.argv, '--keep-deltas') ?? '3');
  const days = flagValue(ctx.argv, '--days') ? Number(flagValue(ctx.argv, '--days')) : undefined;
  const dryRun = ctx.argv.includes('--dry-run');
  const options = { keepFull, keepDeltasPerFull: keepDeltas, retentionDays: days, dryRun };

  let plan: RetentionPlan;
  if (isNonFilesystemLocation(dir)) {
    const store = cloudStoreFromLocation(dir, { region: flagValue(ctx.argv, '--region') });
    plan = dryRun ? await planRetentionS3(store, options) : await applyRetentionS3(store, options);
  } else {
    plan = dryRun ? planRetention(dir, options) : await applyRetention(dir, options);
  }
  if (ctx.opts.json) {
    console.log(JSON.stringify({ ...plan, keep: plan.keep, prune: plan.prune }, null, 2));
    return 0;
  }
  if (dryRun) {
    console.log(`[dry-run] would delete ${plan.prune.length} image(s):`);
  } else {
    console.log(`Deleted ${plan.prune.length} image(s):`);
  }
  for (const entry of plan.prune) {
    console.log(`  - ${entry.name} (${plan.reason[path.resolve(entry.path)] ?? 'policy'})`);
  }
  console.log(`Kept ${plan.keep.length} image(s).`);
  for (const reminder of plan.reminders ?? []) {
    console.log(`  ! ${reminder}`);
  }
  return 0;
}

async function cmdDoctor(ctx: CommandContext): Promise<number> {
  const report = await collectDoctorReport();
  if (ctx.opts.json) console.log(JSON.stringify(report, null, 2));
  else {
    for (const line of formatDoctorReport(report)) console.log(line);
  }
  return 0;
}

async function cmdHealth(ctx: CommandContext): Promise<number> {
  const diskIndex = Number(ctx.argv[0]);
  if (!Number.isInteger(diskIndex) || diskIndex < 0) {
    console.error('Usage: health <diskIndex>');
    return 1;
  }
  const health = await checkDiskHealth(diskIndex);
  if (ctx.opts.json) {
    console.log(JSON.stringify(health, null, 2));
  } else if (health.ok) {
    console.log(`disk ${diskIndex} is healthy${health.data.model ? ` (${health.data.model})` : ''}`);
    if (health.warnings.length) {
      for (const warning of health.warnings) {
        console.log(`  ${warning}`);
      }
    }
  } else {
    console.error(`disk ${diskIndex} needs attention:`);
    for (const warning of health.warnings) {
      console.error(`  - ${warning}`);
    }
  }
  return health.ok ? 0 : 1;
}

async function cmdMedia(ctx: CommandContext): Promise<number> {
  const action = ctx.argv[0];

  if (action === 'smart') {
    return cmdMediaSmart(ctx);
  }

  if (action === 'check' && process.platform !== 'win32') {
    if (process.platform !== 'linux') {
      console.error('Recovery media is only available on Windows and Linux.');
      return 1;
    }
    const report = {
      ok: true,
      supported: true,
      platform: 'linux',
      mode: 'iso-to-usb',
      ready: true
    };
    if (ctx.opts.json) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log('WinPE ADK check is Windows-only.');
      console.log('On Linux, media create writes an existing OPBS Rescue ISO to a whole USB disk device:');
      console.log('  media create --iso <OPBS-Rescue-<arch>.iso> --usb <device> --yes [--data-partition]');
    }
    return 0;
  }

  if (action === 'create' && process.platform !== 'win32') {
    if (process.platform !== 'linux') {
      console.error('Recovery media is only available on Windows and Linux.');
      return 1;
    }
    const { parseLinuxMediaCreateArgs } = await import('../utils/linux-media-write');
    const parsed = parseLinuxMediaCreateArgs(ctx.argv);
    if (!parsed.ok) {
      console.error(parsed.error);
      return 1;
    }
    let printedProgress = false;
    const result = await createRecoveryMedia({
      arch: peArchForProcess(),
      format: 'usb',
      output: parsed.device,
      sourceIso: parsed.isoPath,
      yesForUsb: parsed.confirmed,
      dataPartition: parsed.dataPartition,
      directWrite: true,
      onProgress: ctx.opts.json
        ? undefined
        : (message) => {
            printedProgress = true;
            process.stdout.write(`\r${message}   `);
          }
    });
    if (ctx.opts.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      if (printedProgress) process.stdout.write('\n');
      if (result.ok) {
        const size = result.sizeBytes ? ` (${formatBytes(result.sizeBytes)})` : '';
        const verified = result.verified ? ' - verified' : '';
        console.log(`Rescue ISO written: ${result.isoPath ?? parsed.isoPath} -> ${result.output}${size}${verified}`);
        if (result.dataPartition && result.dataPartitionDevice) {
          const partSize = result.dataPartitionSizeBytes
            ? ` (${formatBytes(result.dataPartitionSizeBytes)} exFAT, label OPBS-DATA)`
            : ' (exFAT, label OPBS-DATA)';
          console.log(`Data partition created: ${result.dataPartitionDevice}${partSize}`);
        }
      } else {
        console.error(`Recovery media failed: ${result.error}`);
      }
    }
    return result.ok ? 0 : 1;
  }

  if (action === 'check') {
    const arch = peArchForProcess();
    const adk = locateAdk(arch, flagValue(ctx.argv, '--adk'));
    const node = resolveNodeExe(flagValue(ctx.argv, '--node'));
    const report = {
      ok: !!adk,
      arch,
      adkRoot: adk?.root ?? null,
      copype: adk?.copype ?? null,
      makeWinPEMedia: adk?.makeWinPEMedia ?? null,
      dism: adk?.dism ?? null,
      oscdimg: adk?.oscdimg ?? null,
      node,
      ready: !!adk && !!adk.dism && !!node
    };
    if (ctx.opts.json) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      if (adk) {
        console.log(`WinPE ADK found: ${adk.root}`);
        console.log(`  copype:           ${adk.copype}`);
        console.log(`  MakeWinPEMedia:   ${adk.makeWinPEMedia}`);
        console.log(`  DISM:             ${adk.dism}`);
        if (adk.oscdimg) {
          console.log(`  oscdimg:          ${adk.oscdimg}`);
        }
      } else {
        console.error(
          'WinPE ADK not found. Install the Windows ADK (Windows Preinstallation Environment component) ' +
            'or pass --adk <root>.'
        );
      }
      console.log(`Bundled Node:     ${node ?? '(not found)'}`);
    }
    return report.ready ? 0 : 1;
  }

  if (action === 'create') {
    const iso = flagValue(ctx.argv, '--iso');
    const usb = flagValue(ctx.argv, '--usb');
    const arch = (flagValue(ctx.argv, '--arch') ?? peArchForProcess()) as 'amd64' | 'arm64';
    const adkRoot = flagValue(ctx.argv, '--adk');
    const nodeExe = flagValue(ctx.argv, '--node');
    const distDir = flagValue(ctx.argv, '--dist');
    const nativeNode = flagValue(ctx.argv, '--native');
    const restoreConfig = flagValue(ctx.argv, '--restore-config');
    const fleetRestoreConfig = flagValue(ctx.argv, '--fleet-restore-config');
    const drivers = (flagValue(ctx.argv, '--driver') ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const driverFolder = flagValue(ctx.argv, '--driver-folder');
    const dualPartition = ctx.argv.includes('--dual-partition');
    const bootSizeMbRaw = flagValue(ctx.argv, '--boot-size-mb');
    let bootSizeMb: number | undefined;
    if (bootSizeMbRaw !== undefined) {
      bootSizeMb = Number(bootSizeMbRaw);
      if (!Number.isInteger(bootSizeMb) || bootSizeMb < 1024 || bootSizeMb > 32768) {
        console.error('--boot-size-mb must be an integer between 1024 and 32768');
        return 1;
      }
    }
    if ((bootSizeMb !== undefined || ctx.argv.includes('--copy-data')) && !dualPartition) {
      console.error('--boot-size-mb / --copy-data only apply to --dual-partition media');
      return 1;
    }
    const copyToData = (flagValue(ctx.argv, '--copy-data') ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    if ((iso && usb) || (!iso && !usb)) {
      console.error('Usage: media create --iso <out.iso> [options] | --usb <drive> --yes [options]');
      return 1;
    }
    const result = await createRecoveryMedia({
      arch,
      format: iso ? 'iso' : 'usb',
      output: iso ?? usb ?? '',
      adkRoot,
      nodeExe,
      distDir,
      nativeNode,
      restoreConfig,
      fleetRestoreConfig,
      drivers,
      driverFolder,
      dualPartition,
      bootSizeMb,
      copyToData,
      yesForUsb: !!iso || ctx.argv.includes('--yes'),
      scriptOnly: ctx.argv.includes('--script-only')
    });
    if (ctx.opts.json) {
      console.log(JSON.stringify(result, null, 2));
    } else if (result.ok && result.scriptPath) {
      console.log(
        `Build script written (no elevation attempted): ${result.scriptPath}\n` +
        `Run it from an already-elevated PowerShell to produce:\n` +
        `  powershell -NoProfile -ExecutionPolicy Bypass -File "${result.scriptPath}"\n` +
        `Result will appear at ${path.join(path.dirname(result.scriptPath), 'build', 'result.json')}.`
      );
    } else if (result.ok) {
      const partitions =
        result.bootLetter && result.dataLetter
          ? ` — boot ${result.bootLetter}:, data ${result.dataLetter}: (OPBS-Images)`
          : '';
      console.log(
        `Recovery media written: ${result.output}${result.sizeBytes ? ` (${formatBytes(result.sizeBytes)})` : ''}${partitions}`
      );
    } else {
      console.error(`Recovery media failed: ${result.error}`);
    }
    return result.ok ? 0 : 1;
  }

  if (action === 'smoke') {
    const result = smokeMediaPayload({
      nodeExe: flagValue(ctx.argv, '--node'),
      distDir: flagValue(ctx.argv, '--dist'),
      nativeNode: flagValue(ctx.argv, '--native'),
      restoreConfig: flagValue(ctx.argv, '--restore-config'),
      fleetRestoreConfig: flagValue(ctx.argv, '--fleet-restore-config')
    });
    if (ctx.opts.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      for (const c of result.checks) {
        console.log(`  ${c.ok ? '[ok]' : '[FAIL]'} ${c.check}${c.detail ? ` — ${c.detail}` : ''}`);
      }
      if (result.ok) {
        console.log('WinPE payload smoke test passed.');
      } else {
        console.error(`WinPE payload smoke test failed: ${result.error ?? 'see checks above'}`);
        if (result.output) console.error(result.output.slice(0, 2000));
      }
    }
    return result.ok ? 0 : 1;
  }

  console.error('Usage: media check | media create --iso <out.iso> [options] | media create --usb <drive> --yes | media smoke [options]');
  return 1;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 B';
  }
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value.toFixed(1)} ${units[unit]}`;
}

function formatIsoDate(unix: number): string {
  if (!unix) return '';
  return new Date(unix * 1000).toISOString().replace('T', ' ').slice(0, 19);
}

/** Print a human-readable overview of a Macrium Reflect image. */
function printMrimgInfo(info: import('../imaging/mrimg').MacriumImageInfo): void {
  const enc = info.encryption;
  console.log(`Macrium Reflect ${info.format === 'mrimg-v7' ? '7/8' : 'X'} image: ${info.imagePath}`);
  console.log(`  image ID: ${info.imageId || '(none)'}`);
  console.log(`  backup:   ${info.backupType || '?'} (${info.backupFormat || '?'}), created ${formatIsoDate(info.backupTime ?? 0) || '?'}`);
  console.log(`  system:   ${info.netbiosName || '?'}`);
  const disk = info.disks[0];
  if (disk && (disk.diskFormat || disk.diskSignature || disk.size)) {
    const sig = disk.diskSignature ? `, sig ${disk.diskSignature}` : '';
    const size = disk.size ? `, ${formatBytes(disk.size)}` : '';
    console.log(`  disk:     ${disk.diskFormat || '?'}${sig}${size}`);
  }
  console.log(`  compression: ${info.compression.level && info.compression.level !== 'none' ? `${info.compression.method || 'zstd'} @ ${info.compression.level}` : 'none'}`);
  console.log(`  encryption:  ${enc.enable ? `yes (${enc.aesType === 10 ? 'AES-128' : enc.aesType === 12 ? 'AES-192' : 'AES-256'}-CBC, ${enc.keyIterations} iterations${info.unlocked ? ', unlocked' : ', locked'})` : 'no'}`);
  if (info.splitFile) {
    const parts = info.splitFiles ? Object.keys(info.splitFiles).length : 0;
    const supported = info.format === 'mrimg-v7' && info.splitFiles;
    console.log(
      `  split-file:  yes (multi-part${supported ? `, ${parts} parts routed` : '; browsing not yet supported'})`
    );
  }
  const chain = info.chain ?? info.partitions.find((p) => p.chain)?.chain;
  if (chain) {
    const base = chain.basePath ? `, base ${chain.basePath.split(/[\\/]/).pop()}` : '';
    const extra = chain.role === 'incremental' && chain.delta ? `, ${chain.delta.length} changed blocks` : '';
    console.log(`  chain:        ${chain.role} (increment ${chain.incrementNo}${base}${extra})`);
  } else if (info.backupSet) {
    const set = info.backupSet;
    const base = set.basePath ? `, base ${set.basePath.split(/[\\/]/).pop()}` : '';
    const changed = info.partitions.reduce((n, p) => n + (p.deltaBlocks?.length ?? 0), 0);
    const extra = changed ? `, ${changed} changed blocks` : '';
    const files = set.members.length > 1 ? `, ${set.members.length} files` : '';
    console.log(`  chain:        ${set.role} (increment ${set.incrementNumber}${base}${extra}${files})`);
  } else if (info.deltaIndex) {
    console.log('  delta index: yes (unsupported container)');
  }
  const unsupported = macriumUnsupportedReason(info);
  if (unsupported) {
    console.log(`  unsupported: ${unsupported.replace(`${info.imagePath}: `, '')}`);
  }
  console.log(`  partitions: ${info.partitions.length}`);
  for (const p of info.partitions) {
    const gb = p.blockCount > 0 ? formatBytes(p.blockCount * p.blockSize) : formatBytes(p.geometry.length);
    console.log(`    partition ${p.partitionNumber} (disk ${p.diskIndex + 1}): ${p.fsType || '?'}${p.volumeLabel ? ` "${p.volumeLabel}"` : ''} ${gb}, block size ${p.blockSize} (${p.blockCount} blocks)`);
  }
}

async function cmdMediaSmart(ctx: CommandContext): Promise<number> {
  const { inventoryMediaHealth } = await import('../utils/media-health');
  const entries = await inventoryMediaHealth();
  if (ctx.opts.json) {
    console.log(JSON.stringify(entries, null, 2));
    return entries.some((e) => e.unhealthy) ? 1 : 0;
  }
  let anyUnhealthy = false;
  for (const entry of entries) {
    const letters = entry.driveLetters.length > 0 ? ` [${entry.driveLetters.join(', ')}:]` : '';
    if (entry.unhealthy) {
      anyUnhealthy = true;
      console.log(`! Disk ${entry.diskIndex} — ${entry.model}${letters}`);
      for (const warning of entry.health.warnings) {
        console.log(`    ${warning}`);
      }
    } else if (entry.health.data) {
      console.log(`ok  Disk ${entry.diskIndex} — ${entry.model}${letters} (${entry.health.data.mediaType ?? ''} ${entry.health.data.temperatureCelsius != null ? `${entry.health.data.temperatureCelsius.toFixed(0)}°C ` : ''}${entry.health.data.wear != null ? `${entry.health.data.wear.toFixed(0)}% wear ` : ''}${entry.health.data.healthStatus ?? 'Healthy'})`);
    } else {
      console.log(`?   Disk ${entry.diskIndex} — ${entry.model}${letters} (SMART data unavailable — may require elevation)`);
    }
  }
  if (entries.length === 0) {
    console.log('No physical disks discovered.');
  }
  return anyUnhealthy ? 1 : 0;
}

/**
 * Recovery reboot (`recovery`): stage a restore that runs after one reboot in
 * the Windows Recovery Environment, plus cleanup/status/reboot. The
 * winre-recovery module is loaded lazily inside the actions so the CLI keeps
 * loading on plain node.exe (WinPE) without Electron.
 */
async function cmdRecovery(ctx: CommandContext): Promise<number> {
  const action = ctx.argv[0];

  if (action === 'stage') {
    const configPath = ctx.argv[1];
    if (!configPath) {
      console.error('Usage: recovery stage <config.json>');
      return 1;
    }
    const config = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
    const { stageRecoveryRestore } = await import('../recovery/winre-recovery');
    const result = await stageRecoveryRestore(config, {
      onProgress: ctx.opts.json
        ? undefined
        : (message: string) => {
            console.log(message);
          }
    });
    if (ctx.opts.json) {
      console.log(JSON.stringify(result, null, 2));
    } else if (result.ok) {
      console.log(`Recovery restore staged at ${result.stagedPath}${result.bitLockerSuspended ? ' (BitLocker suspended for one boot)' : ''}`);
      console.log('Reboot to run it: recovery reboot');
    } else {
      console.error(`Recovery staging failed: ${result.error}`);
    }
    return result.ok ? 0 : 1;
  }

  if (action === 'cleanup') {
    const { cleanupRecovery } = await import('../recovery/winre-recovery');
    const result = await cleanupRecovery({
      onProgress: ctx.opts.json
        ? undefined
        : (message: string) => {
            console.log(message);
          }
    });
    if (ctx.opts.json) {
      console.log(JSON.stringify(result, null, 2));
    } else if (result.ok) {
      console.log(result.cleaned ? 'Staged recovery restore removed.' : 'No staged recovery restore to remove.');
    } else {
      console.error(`Recovery cleanup failed: ${result.error}`);
    }
    return result.ok ? 0 : 1;
  }

  if (action === 'status') {
    const { readRecoveryStatus } = await import('../recovery/winre-recovery');
    const status = readRecoveryStatus();
    if (ctx.opts.json) {
      console.log(JSON.stringify(status, null, 2));
    } else {
      console.log(status.staged ? `Staged: yes (${status.stagedPath})` : 'Staged: no');
      if (status.pendingResult) {
        console.log(
          `Last recovery run: ${status.pendingResult.ok ? 'succeeded' : `failed (exit code ${status.pendingResult.exitCode ?? '?'})`}` +
            `${status.pendingResult.finishedAt ? ` at ${status.pendingResult.finishedAt}` : ''}`
        );
      } else {
        console.log('Last recovery run: no pending result.');
      }
    }
    return 0;
  }

  if (action === 'reboot') {
    const { rebootToRecovery } = await import('../recovery/winre-recovery');
    const result = rebootToRecovery();
    if (ctx.opts.json) {
      console.log(JSON.stringify(result, null, 2));
    } else if (result.ok) {
      console.log('Rebooting into the recovery environment in 5 seconds...');
    } else {
      console.error(`Reboot failed: ${result.error}`);
    }
    return result.ok ? 0 : 1;
  }

  console.error('Usage: recovery stage <config.json> | recovery cleanup | recovery status | recovery reboot');
  return 1;
}

async function cmdMrimg(ctx: CommandContext): Promise<number> {
  const action = ctx.argv[0];
  const file = ctx.argv[1];
  if (action !== 'info' || !file) {
    console.error('Usage: mrimg info <image.mrimgx|image.mrimg> [--blocks] [--passphrase-file <path|->]');
    return 1;
  }
  try {
    const format = detectMacriumFormat(file);
    if (!format) {
      console.error(`Not a Macrium Reflect image: ${file}`);
      return 1;
    }
    // Password-protected Reflect X images need the passphrase to read their
    // index; without it the container's geometry is still reported.
    const passphrase = resolvePassphrase(ctx.argv).value;
    // Summary only: the full block index is millions of records on a large
    // image and none of the printed fields need it.
    const info = readMacriumImageSummary(file, passphrase);
    if (ctx.opts.json && !ctx.argv.includes('--blocks')) {
      // Never serialize the block index: millions of records overflow V8's
      // maximum string length ("Invalid string length", issue #15).
      console.log(JSON.stringify(info, (key, value) => (key === 'blocks' ? undefined : value), 2));
    } else {
      printMrimgInfo(info);
    }
    if (ctx.argv.includes('--blocks')) {
      // Deep diagnostic: parse the full index but print only per-partition
      // statistics and the first unallocated element (a whole index is far too
      // large to print, and these are the numbers a field report needs).
      const full = readMacriumImage(file, passphrase);
      for (const p of full.partitions) {
        const zeroMd5 = p.blocks.filter((b) => b.md5.every((x) => x === 0)).length;
        const unallocated = p.blocks.filter((b) => b.storedLength === 0 || b.filePosition < 0).length;
        console.log(
          `  partition ${p.partitionNumber}: parsed ${p.blocks.length}/${p.blockCount} block(s), ` +
            `zero-md5 ${zeroMd5}, unallocated ${unallocated}`
        );
        const first = p.blocks.findIndex((b) => b.storedLength === 0 || b.filePosition < 0);
        if (first >= 0) {
          const b = p.blocks[first];
          console.log(
            `    first unallocated at ${first}: storedLength=${b.storedLength} filePosition=${b.filePosition} ` +
              `carry=${b.carry ? 1 : 0} md5zero=${b.md5.every((x) => x === 0) ? 1 : 0}`
          );
        }
      }
    }
    return 0;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

/**
 * Self-check used by the WinPE payload smoke test: proves the bundled native
 * addon loads (via the same native-loader path restore uses) and the runtime
 * codecs resolve, then prints a JSON report. Not intended for normal use.
 */
function cmdSmokeSelfcheck(ctx: CommandContext): number {
  try {
    const native = loadNative<{ crc32?: (buf: Buffer) => number }>();
    const crc = native.crc32?.(Buffer.from('OPBS smoke-check payload', 'utf-8')) ?? null;
    const codecs: Record<string, boolean> = {};
    for (const pkg of ['fzstd', 'zstdify']) {
      try {
        require.resolve(pkg);
        codecs[pkg] = true;
      } catch {
        codecs[pkg] = false;
      }
    }
    const report = {
      ok: typeof crc === 'number' && Object.values(codecs).every(Boolean),
      native: 'opbs_native.node',
      crc32: crc,
      codecs,
      node: process.version,
      cwd: process.cwd()
    };
    console.log(ctx.opts.json ? JSON.stringify(report, null, 2) : JSON.stringify(report));
    return report.ok ? 0 : 1;
  } catch (error) {
    console.error(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }));
    return 1;
  }
}

function parsePartitionIndex(argv: string[]): number | null {
  const raw = flagValue(argv, '--partition');
  const value = raw === undefined ? 0 : Number(raw);
  return Number.isInteger(value) && value >= 0 ? value : null;
}

async function cmdBrowse(ctx: CommandContext): Promise<number> {
  const imagePath = ctx.argv[0];
  if (!imagePath) {
    console.error('Usage: browse <image> [--partition N] [--path DIR] [--passphrase p] [--luks-passphrase p]');
    return 1;
  }
  const partitionIndex = parsePartitionIndex(ctx.argv);
  if (partitionIndex === null) {
    console.error('Invalid --partition value');
    return 1;
  }
  const relPath = flagValue(ctx.argv, '--path') ?? '';
  const passphrase = resolvePassphrase(ctx.argv).value;
  const luksPassphrase = resolveLuksPassphrase(ctx.argv).value;

  try {
    const session = openAnyBrowse(imagePath, partitionIndex, passphrase, luksPassphrase);
    const entries = listDirectory(session, relPath);
    if (ctx.opts.json) {
      console.log(
        JSON.stringify(
          {
            imagePath,
            partitionIndex,
            path: relPath || '/',
            entries: entries.map((n) => ({
              name: n.name,
              type: n.isDirectory ? 'directory' : 'file',
              size: n.size,
              modified: formatTimestamp(n.modified)
            }))
          },
          null,
          2
        )
      );
    } else {
      console.log(`${relPath || '/'} (partition ${partitionIndex}):`);
      for (const entry of entries) {
        const suffix = entry.isDirectory ? '/' : '';
        const size = entry.isDirectory ? '          ' : `${entry.size}`.padStart(10, ' ');
        console.log(`  ${entry.name}${suffix}\t${size}\t${formatTimestamp(entry.modified)}`);
      }
      console.log(`${entries.length} entr${entries.length === 1 ? 'y' : 'ies'}`);
    }
    return 0;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

async function cmdExtract(ctx: CommandContext): Promise<number> {
  const imagePath = ctx.argv[0];
  const relPath = flagValue(ctx.argv, '--path');
  const outPath = flagValue(ctx.argv, '--out');
  if (!imagePath || !relPath || !outPath) {
    console.error('Usage: extract <image> --partition N --path DIR --out DEST [--passphrase p] [--luks-passphrase p]');
    return 1;
  }
  const partitionIndex = parsePartitionIndex(ctx.argv);
  if (partitionIndex === null) {
    console.error('Invalid --partition value');
    return 1;
  }
  const passphrase = resolvePassphrase(ctx.argv).value;
  const luksPassphrase = resolveLuksPassphrase(ctx.argv).value;

  try {
    const session = openAnyBrowse(imagePath, partitionIndex, passphrase, luksPassphrase);
    const rec = resolvePath(session, relPath);
    if (!rec) {
      console.error(`Path not found: ${relPath}`);
      return 1;
    }
    const problems: ExtractProblem[] = [];
    const count = extractPath(session, relPath, outPath, problems);
    const skipped = problems.filter((p) => p.kind === 'skipped');
    if (!ctx.opts.json) {
      console.log(`Extracted ${count} file(s) from ${relPath} to ${outPath}`);
      for (const p of problems) console.error(`${p.kind === 'skipped' ? 'Skipped' : 'Renamed'} ${p.path}: ${p.reason}`);
      if (skipped.length > 0) console.error(`${skipped.length} item(s) could not be recovered.`);
    } else {
      console.log(
        JSON.stringify({ imagePath, partitionIndex, path: relPath, outPath, extracted: count, ok: skipped.length === 0, problems }, null, 2)
      );
    }
    // A partial extraction is not a success: a script that checks the exit code must not take a
    // folder with missing files for a complete one.
    return skipped.length === 0 ? 0 : 1;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

async function cmdStore(ctx: CommandContext): Promise<number> {
  const action = ctx.argv[0];
  const uri = ctx.argv[1];
  const file = ctx.argv[2];
  const region = flagValue(ctx.argv, '--region');
  const store = uri && isNonFilesystemLocation(uri) ? cloudStoreFromLocation(uri, { region }) : undefined;

  if (action === 'put' && store && file) {
    const key = file.includes('/') ? path.basename(file) : file;
    if (
      store instanceof SftpStore ||
      store instanceof FtpStore ||
      store instanceof WebDavStore ||
      store instanceof OneDriveStore ||
      store instanceof GDriveStore
    ) {
      await store.uploadFile(file, key);
    } else {
      const data = fs.readFileSync(file);
      await store.put(key, data);
    }
    if (!ctx.opts.json) console.log(`Uploaded ${file} to ${store.resolveKey(key)}`);
    else console.log(JSON.stringify({ ok: true, key: store.resolveKey(key) }, null, 2));
    return 0;
  }

  if (action === 'get' && store && file) {
    const data = await store.get(path.basename(file));
    fs.writeFileSync(file, data);
    if (!ctx.opts.json) console.log(`Downloaded to ${file} (${data.length} bytes)`);
    else console.log(JSON.stringify({ ok: true, bytes: data.length }, null, 2));
    return 0;
  }

  if (action === 'list' && store) {
    const keys = await store.list();
    if (ctx.opts.json) {
      console.log(JSON.stringify({ ok: true, keys }, null, 2));
    } else {
      for (const key of keys) console.log(key);
      console.log(`${keys.length} object(s)`);
    }
    return 0;
  }

  if (action === 'verify' && store) {
    const key = flagValue(ctx.argv, '--key');
    const passphrase = resolvePassphrase(ctx.argv).value;
    const objects = key ? [key] : await store.list();
    if (objects.length === 0) {
      console.error('No objects found to verify');
      return 1;
    }
    const tmp = path.join(os.tmpdir(), `opbs-store-verify-${Date.now()}.opbs`);
    let ok = 0;
    let failed = 0;
    try {
      for (const objKey of objects) {
        const data = await store.get(objKey);
        fs.writeFileSync(tmp, data);
        const v = await verifyImage(tmp, passphrase ? deriveImageKey(passphrase, readImageInfo(tmp).header.salt, readImageInfo(tmp).header.kdfIterations) : undefined);
        if (v.ok) {
          ok++;
        } else {
          failed++;
          if (!ctx.opts.json) console.error(`FAILED ${objKey}: ${v.error ?? 'unknown'}`);
        }
      }
      if (ctx.opts.json) console.log(JSON.stringify({ ok: true, verified: ok, failed }, null, 2));
      else console.log(`${ok} verified, ${failed} failed`);
      return failed === 0 ? 0 : 1;
    } finally {
      try {
        fs.rmSync(tmp, { force: true });
      } catch {
        /* best-effort */
      }
    }
  }

  console.error('Usage: store put <s3://bucket/prefix|sftp://user@host/path|ftp://user@host/path|webdavs://user@host/path> <file> [--region R] | store get <uri> <file> [--region R] | store list <uri> [--region R] | store verify <uri> [--key K] [--passphrase p]');
  return 1;
}

async function cmdUsn(ctx: CommandContext): Promise<number> {
  const volume = ctx.argv[0];
  if (!volume) {
    console.error('Usage: usn-changes <volume> [--count N]');
    return 1;
  }
  const count = Number(flagValue(ctx.argv, '--count') ?? 200);
  try {
    const native = loadNative<NativeImagingApi>();
    const changes = native.queryUsnJournal?.(volume) ?? [];
    const limited = changes.slice(0, count);
    if (ctx.opts.json) {
      console.log(
        JSON.stringify(
          { volume, count: limited.length, changes: limited.map((c) => ({ usn: c.usn.toString(), fileName: c.fileName, reason: c.reason })) },
          null,
          2
        )
      );
    } else {
      for (const c of limited) {
        console.log(`${c.fileName}\t${c.usn.toString()}\treason=${c.reason}`);
      }
      console.log(`${limited.length} change(s)`);
    }
    return 0;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

async function cmdMount(ctx: CommandContext): Promise<number> {
  if (ctx.argv.includes('--check')) {
    console.log(winfspAvailable() ? 'WinFsp: installed' : 'WinFsp: not installed (https://winfsp.dev)');
    return winfspAvailable() ? 0 : 1;
  }

  const imagePath = ctx.argv[0];
  if (!imagePath) {
    console.error('Usage: mount <image> --partition N [--letter X:] [--label L] [--passphrase p] [--luks-passphrase p] [--check]');
    return 1;
  }
  const partitionIndex = parsePartitionIndex(ctx.argv);
  if (partitionIndex === null) {
    console.error('Invalid --partition value');
    return 1;
  }
  const letter = flagValue(ctx.argv, '--letter');
  const label = flagValue(ctx.argv, '--label');
  const passphrase = resolvePassphrase(ctx.argv).value;
  const luksPassphrase = resolveLuksPassphrase(ctx.argv).value;
  if (letter && !/^[A-Za-z]:$/.test(letter)) {
    console.error('--letter must look like "X:"');
    return 1;
  }

  if (!winfspAvailable()) {
    console.error('WinFsp is not installed. Install the WinFsp runtime (https://winfsp.dev) and try again.');
    return 1;
  }

  let mountKey: ReturnType<typeof macriumJobKey>;
  try {
    // A password-protected Reflect X image is opened with its derived key:
    // the job file must not hold the passphrase (a wrong one fails here).
    mountKey = macriumJobKey(imagePath, passphrase);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
  const job = {
    type: 'mount',
    imagePath,
    partitionIndex,
    driveLetter: letter,
    label,
    ...(mountKey ? { macriumKey: mountKey } : { passphrase }),
    ...(luksPassphrase ? { luksPassphrase } : {})
  };

  try {
    const launcher = launchElevatedJob<typeof job, Record<string, unknown>, { ok?: boolean }>(job);
    let mountedInfo: string | null = null;
    launcher.onProgress((p) => {
      if (p && p.state === 'mounted') {
        mountedInfo = `${p.mountPoint as string} (id ${String(p.id)})`;
        if (ctx.opts.json) {
          console.log(JSON.stringify({ ok: true, state: 'mounted', ...p }));
        } else {
          console.log(`Mounted at ${mountedInfo}. Press Ctrl+C to unmount.`);
        }
      }
    });
    const onInterrupt = (): void => {
      launcher.cancel();
    };
    process.once('SIGINT' as string, onInterrupt);
    const result = await launcher.promise;
    if (ctx.opts.json) {
      console.log(JSON.stringify({ ok: result?.ok !== false, state: 'unmounted' }));
    } else {
      console.log('Unmounted.');
    }
    return result?.ok === false ? 1 : 0;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

/** Read one line from a piped stdin without waiting for EOF (for secrets). */
function readLineFromPipe(timeoutMs = 30_000): Promise<string> {
  return new Promise((resolve) => {
    let buffer = '';
    let done = false;
    const finish = (value: string) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      process.stdin.off('data', onData);
      process.stdin.off('end', onEnd);
      process.stdin.pause();
      resolve(value.trim());
    };
    const onData = (chunk: Buffer | string) => {
      buffer += chunk.toString();
      const newline = buffer.indexOf('\n');
      if (newline >= 0) finish(buffer.slice(0, newline));
    };
    const onEnd = () => finish(buffer);
    const timer = setTimeout(() => finish(buffer), timeoutMs);
    process.stdin.on('data', onData);
    process.stdin.on('end', onEnd);
    process.stdin.resume();
  });
}

/** Prompt for a recovery password with terminal echo disabled (or read one piped line). */
async function readBitlockerRecoveryPassword(): Promise<string> {
  if (!process.stdin.isTTY) {
    return readLineFromPipe();
  }
  process.stdout.write('Recovery password (hidden): ');
  try {
    execFileSync('stty', ['-echo'], { stdio: ['inherit', 'ignore', 'ignore'] });
  } catch {
    /* no stty available: fall through */
  }
  try {
    const { createInterface } = await import('readline/promises');
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: false });
    try {
      return (await rl.question('')).trim();
    } finally {
      rl.close();
    }
  } finally {
    try {
      execFileSync('stty', ['echo'], { stdio: ['inherit', 'ignore', 'ignore'] });
    } catch {
      /* ignore */
    }
    process.stdout.write('\n');
  }
}

async function cmdBitlocker(ctx: CommandContext): Promise<number> {
  if (process.platform === 'win32') {
    console.error('The bitlocker CLI command is Linux-only; on Windows use the Disk Tools BitLocker panel.');
    return 1;
  }
  const { listLinuxBitlockerVolumes, unlockLinuxBitlockerVolume, lockLinuxBitlockerVolume } = await import(
    '../utils/bitlocker-linux'
  );
  const sub = (ctx.argv[0] ?? '').toLowerCase();
  if (sub === 'status' || sub === 'list') {
    const result = await listLinuxBitlockerVolumes();
    if (ctx.opts.json) {
      console.log(JSON.stringify(result, null, 2));
      return result.ok ? 0 : 1;
    }
    if (!result.ok) {
      console.error(`BitLocker status failed: ${result.error ?? 'unknown error'}`);
      return 1;
    }
    if (result.volumes.length === 0) {
      console.log('No BitLocker-protected volumes found.');
      return 0;
    }
    for (const volume of result.volumes) {
      const protectors =
        volume.protectors.length > 0
          ? volume.protectors.map((p) => p.type).join(', ')
          : 'none reported';
      console.log(
        `${volume.device}\t${volume.label || '(no label)'}\t${formatBytes(volume.size)}\t` +
          `${volume.locked ? 'locked' : 'unlocked'} (${volume.mapperDevice})\tprotectors: ${protectors}`
      );
    }
    return 0;
  }
  if (sub === 'unlock' || sub === 'open') {
    const device = ctx.argv[1] ?? '';
    if (!device || device.startsWith('--')) {
      console.error('Usage: bitlocker unlock <device>');
      return 1;
    }
    const password = await readBitlockerRecoveryPassword();
    const result = await unlockLinuxBitlockerVolume(device, password);
    if (ctx.opts.json) {
      console.log(JSON.stringify(result, null, 2));
    } else if (result.ok) {
      console.log(`Unlocked ${result.device} at ${result.mapperDevice}`);
      console.log(
        'The decrypted volume is available at that mapper device (mount it read-only, or back it up with --read-unlocked-volume-no-vss).'
      );
    } else {
      console.error(`BitLocker unlock failed for ${result.device}: ${result.error ?? 'unknown error'}`);
    }
    return result.ok ? 0 : 1;
  }
  if (sub === 'lock' || sub === 'close') {
    const target = ctx.argv[1] ?? '';
    if (!target) {
      console.error('Usage: bitlocker lock <device|mapper-name>');
      return 1;
    }
    const result = await lockLinuxBitlockerVolume(target);
    if (ctx.opts.json) {
      console.log(JSON.stringify(result, null, 2));
    } else if (result.ok) {
      console.log(`Closed mapper ${result.mapperName}`);
    } else {
      console.error(`Could not close BitLocker mapper: ${result.error ?? 'unknown error'}`);
    }
    return result.ok ? 0 : 1;
  }
  console.error('Usage: bitlocker status [--json] | bitlocker unlock <device> | bitlocker lock <device|mapper-name>');
  return 1;
}

function cmdNewConfig(ctx: CommandContext): Promise<number> {
  if (ctx.argv[0] === 'backup-files') {
    const fileOutput = ctx.argv[1];
    if (!fileOutput) {
      console.error('Usage: new-config backup-files <output.json>');
      return Promise.resolve(1);
    }
    const fileExample = {
      type: 'backup-files',
      sources: ['C:\\Users\\me\\Documents', 'C:\\Users\\me\\Pictures'],
      repo: 'D:\\OPBS-REPO',
      excludes: ['**\\node_modules\\**', '**\\*.tmp'],
      chunkSize: 1024 * 1024,
      lockDays: 30,
      onUnreadable: 'warn',
      mirror: {
        enabled: false,
        apply: false,
        path: 'E:\\Mirror',
        deletions: 'off',
        maxDeleteFiles: 10,
        maxDeleteBytes: 104857600
      }
    };
    fs.writeFileSync(fileOutput, JSON.stringify(fileExample, null, 2));
    console.log(`Example file backup configuration written to ${fileOutput}`);
    return Promise.resolve(0);
  }
  const output = ctx.argv[0];
  if (!output) {
    console.error('Usage: new-config <output.json>');
    return Promise.resolve(1);
  }
  const example = {
    kind: 'backup',
    sourceDiskIndex: 0,
    sourcePartitions: [2],
    destinationPath: 'D:\\OPBS',
    compressionLevel: 3,
    compressionType: 'zstd',
    compressionThreads: 4,
    verificationEnabled: true,
    baseImagePath: undefined,
    passphrase: undefined
  };
  fs.writeFileSync(output, JSON.stringify(example, null, 2));
  console.log(`Example configuration written to ${output}`);

  console.log('\nRestore example (change "kind" to "restore"):');
  const restoreExample = {
    kind: 'restore',
    imagePath: 'D:\\OPBS\\img_0_1746300000000.opbs',
    targetDiskIndex: 1,
    targetPartitions: [2],
    verifyBeforeWrite: true,
    passphrase: undefined,
    applyDeltas: true
  };
  fs.writeFileSync(path.join(path.dirname(output), 'restore-example.json'), JSON.stringify(restoreExample, null, 2));
  console.log(`Restore example written to ${path.join(path.dirname(output), 'restore-example.json')}`);

  console.log('\nVirtual-disk restore example (restore into a new .vhdx file):');
  const vhdExample = {
    kind: 'restore',
    imagePath: 'D:\\OPBS\\img_0_1746300000000.opbs',
    targetVirtualDisk: { path: 'D:\\VMs\\restored.vhdx', virtualSize: 128 * 1024 ** 3, type: 'dynamic' },
    targetPartitions: [2],
    verifyBeforeWrite: true,
    applyDeltas: true
  };
  fs.writeFileSync(path.join(path.dirname(output), 'restore-vhd-example.json'), JSON.stringify(vhdExample, null, 2));
  console.log(`Restore example written to ${path.join(path.dirname(output), 'restore-vhd-example.json')}`);

  console.log('\nDrill example (restore to a scratch disk and validate):');
  const drillExample = {
    kind: 'restore-drill',
    imagePath: 'D:\\OPBS\\img_0_1746300000000.opbs',
    targetDiskIndex: 1,
    targetPartitions: [2],
    verifyBeforeWrite: true,
    applyDeltas: true,
    validateAfterWrite: true
  };
  fs.writeFileSync(path.join(path.dirname(output), 'drill-example.json'), JSON.stringify(drillExample, null, 2));
  console.log(`Drill example written to ${path.join(path.dirname(output), 'drill-example.json')}`);
  return Promise.resolve(0);
}