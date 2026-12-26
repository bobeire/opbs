import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { flagValue, flagValues } from './flags';
import type { CommandContext } from './index';
import { buildFleetReport } from '../fleet/report';
import { deriveMachineStatus, FleetCheckin, lastBackupAt, FLEET_ACTION_NAMES, validateActionRequest, fleetMachineId } from '../fleet/schema';
import { formatBackupConsistency } from '../backup/consistency';
import {
  sendCheckin,
  fetchFleet,
  pullPolicies,
  pushPolicy,
  enqueueAction,
  fetchActionQueue,
  claimActions,
  createRestoreAssignment,
  listRestoreAssignments,
  revokeRestoreAssignment,
  peekNextRestoreAssignment,
  claimRestoreAssignment,
  reportRestoreAssignment,
  type CreateRestoreAssignmentBody
} from '../fleet/client';
import { startFleetServer, DEFAULT_BACKUP_STALE_DAYS, isValidPolicyName, MACHINES_DIRNAME, loadOrCreateAdminToken, inspectFleetDataDir } from '../fleet/server';
import { applyPolicies, defaultPolicyDir } from '../fleet/policy';
import { runQueuedActions } from '../fleet/action';
import { resolvePassphrase } from './passphrase';
import { RestoreEngine, type RestoreJobConfig } from '../imaging/restore-engine';
import { DiskEnumerator } from '../utils/disk-enumerator';
import { dispatchHelperJob } from '../helper/job-runner';
import { materializeImageFromCloud, isCloudImageLocation, type StagedCloudImage } from '../imaging/cloud-restore';
import type { RestoreJob, RestoreJobProgress, RestoreJobResult } from '../imaging/imaging-job';
import {
  buildRestoreConfigFromAssignment,
  type FleetRestoreAssignment
} from '../fleet/restore-assignment';

function fmtBytes(bytes: number | null): string {
  if (bytes == null) return '?';
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value >= 100 || unit === 0 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}

function fmtAge(ms: number | null): string {
  if (ms == null) return 'never';
  const seconds = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (seconds < 90) return `${seconds}s ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 90) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

async function resolveAppVersion(): Promise<string> {
  try {
    const { app } = await import('electron');
    if (app && typeof app.getVersion === 'function') return app.getVersion();
  } catch {
    /* not running under Electron (tests) */
  }
  return 'unknown';
}

/** Long-lived check-in settings, usually written once and referenced by a scheduled task. */
export interface CheckinSettings {
  server?: string;
  token?: string;
  tokenFile?: string;
  dirs?: string[];
  noMedia?: boolean;
  machineId?: string;
  /** Operator-defined group/tag labels (policy targeting + dashboard filters). */
  groups?: string[];
  /** Pull + apply server policies on every check-in (Tier 2 auto-apply). */
  autoApply?: boolean;
  /** Where applied policy configs + state live (default APPDATA/opbs/fleet-policies). */
  policyDir?: string;
  /** Claim and run queued remote actions on every check-in (Tier 4). */
  runActions?: boolean;
}

/** Loads and type-checks a `fleet checkin --settings` JSON file. Throws with a precise message. */
export function loadCheckinSettings(filePath: string): CheckinSettings {
  let raw: string;
  try {
    raw = fs.readFileSync(filePath, 'utf-8');
  } catch (error) {
    throw new Error(`cannot read --settings ${filePath}: ${error instanceof Error ? error.message : error}`, {
      cause: error
    });
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new Error(`--settings ${filePath} is not valid JSON`, { cause: error });
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error(`--settings ${filePath} must be a JSON object`);
  }
  const value = parsed as Record<string, unknown>;
  const settings: CheckinSettings = {};
  const bad = (key: string, expected: string): never => {
    throw new Error(`--settings ${filePath}: ${key} must be ${expected}`);
  };
  if (value.server !== undefined) {
    settings.server = typeof value.server === 'string' ? value.server : bad('server', 'a string');
  }
  if (value.token !== undefined) {
    settings.token = typeof value.token === 'string' ? value.token : bad('token', 'a string');
  }
  if (value.tokenFile !== undefined) {
    settings.tokenFile = typeof value.tokenFile === 'string' ? value.tokenFile : bad('tokenFile', 'a string');
  }
  if (value.dirs !== undefined) {
    if (!Array.isArray(value.dirs) || !value.dirs.every((d) => typeof d === 'string')) {
      bad('dirs', 'an array of strings');
    }
    settings.dirs = value.dirs as string[];
  }
  if (value.noMedia !== undefined) {
    settings.noMedia = typeof value.noMedia === 'boolean' ? value.noMedia : bad('noMedia', 'a boolean');
  }
  if (value.machineId !== undefined) {
    settings.machineId = typeof value.machineId === 'string' ? value.machineId : bad('machineId', 'a string');
  }
  if (value.groups !== undefined) {
    if (!Array.isArray(value.groups) || !value.groups.every((g) => typeof g === 'string')) {
      bad('groups', 'an array of strings');
    }
    settings.groups = value.groups as string[];
  }
  if (value.autoApply !== undefined) {
    settings.autoApply = typeof value.autoApply === 'boolean' ? value.autoApply : bad('autoApply', 'a boolean');
  }
  if (value.policyDir !== undefined) {
    settings.policyDir = typeof value.policyDir === 'string' ? value.policyDir : bad('policyDir', 'a string');
  }
  if (value.runActions !== undefined) {
    settings.runActions = typeof value.runActions === 'boolean' ? value.runActions : bad('runActions', 'a boolean');
  }
  return settings;
}

function readTokenFile(filePath: string): string {
  try {
    return fs.readFileSync(filePath, 'utf-8').trim();
  } catch (error) {
    throw new Error(`cannot read token file ${filePath}: ${error instanceof Error ? error.message : error}`, {
      cause: error
    });
  }
}

function normalizeGroupArgs(groups: string[] | undefined): string[] | undefined {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of groups ?? []) {
    const trimmed = String(raw ?? '').trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
  }
  return out.length > 0 ? out : undefined;
}

/** Flags + settings + env for `fleet checkin`, flags winning over the settings file. */
export function resolveCheckinInvocation(
  argv: string[],
  settings: CheckinSettings
): {
  server?: string;
  token?: string;
  dirs?: string[];
  includeMedia: boolean;
  machineId?: string;
  groups?: string[];
  dryRun: boolean;
  autoApply: boolean;
  policyDir?: string;
  runActions: boolean;
} {
  const server = flagValue(argv, '--server') ?? settings.server;
  const inlineToken = flagValue(argv, '--token');
  const inlineTokenFile = flagValue(argv, '--token-file');
  let token: string | undefined;
  if (inlineToken) {
    token = inlineToken;
  } else if (inlineTokenFile) {
    token = readTokenFile(inlineTokenFile);
  } else if (settings.token) {
    token = settings.token;
  } else if (settings.tokenFile) {
    token = readTokenFile(settings.tokenFile);
  } else if (process.env.OPBS_FLEET_TOKEN) {
    token = process.env.OPBS_FLEET_TOKEN.trim();
  }
  const explicitDirs = flagValues(argv, '--dir');
  const explicitGroups = flagValues(argv, '--group');
  const groups = normalizeGroupArgs(explicitGroups.length > 0 ? explicitGroups : settings.groups);
  return {
    server,
    token,
    dirs: explicitDirs.length > 0 ? explicitDirs : settings.dirs,
    includeMedia: !(argv.includes('--no-media') || settings.noMedia === true),
    machineId: flagValue(argv, '--machine-id') ?? settings.machineId,
    ...(groups ? { groups } : {}),
    dryRun: argv.includes('--dry-run'),
    autoApply: argv.includes('--auto-apply') || settings.autoApply === true,
    policyDir: flagValue(argv, '--policy-dir') ?? settings.policyDir,
    runActions: argv.includes('--run-actions') || settings.runActions === true
  };
}

async function recentDestinations(): Promise<string[]> {
  try {
    const { getRecentDestinations } = await import('../utils/recent');
    return getRecentDestinations();
  } catch {
    return [];
  }
}

async function buildFromArgs(
  directories: string[],
  opts: { machineId?: string; groups?: string[]; includeMedia: boolean }
): Promise<FleetCheckin> {
  return buildFleetReport({
    directories,
    appVersion: await resolveAppVersion(),
    machineId: opts.machineId || undefined,
    groups: opts.groups,
    includeMedia: opts.includeMedia
  });
}

function printReportSummary(checkin: FleetCheckin): void {
  console.log(
    `${checkin.hostname} (${checkin.machineId}) — OPBS ${checkin.appVersion}, ` +
      `${checkin.os.platform} ${checkin.os.release} ${checkin.os.arch}`
  );
  if (checkin.groups?.length) {
    console.log(`  groups: ${checkin.groups.join(', ')}`);
  }
  if (checkin.destinations.length === 0) {
    console.log('  no backup destinations known yet (pass --dir <directory>)');
  }
  for (const dest of checkin.destinations) {
    if (!dest.exists) {
      console.log(`  ! ${dest.directory}: unreachable`);
      continue;
    }
    const chains = dest.brokenChains > 0
      ? `${dest.completeChains}/${dest.chainCount} chains ok, ${dest.brokenChains} BROKEN`
      : `${dest.completeChains}/${dest.chainCount} chains ok`;
    const anomalies =
      dest.criticalAnomalies + dest.warningAnomalies > 0
        ? `${dest.criticalAnomalies} critical / ${dest.warningAnomalies} warning anomal(y/ies)`
        : 'no anomalies';
    const drills =
      dest.drillTotal > 0
        ? `drills ${dest.drillTotal - dest.drillFailed}/${dest.drillTotal} passed (last ${fmtAge(dest.drillLastAt)}${dest.drillLastOk === false ? ', FAILED' : ''})`
        : 'never drilled';
    const consistency = dest.lastBackupConsistency
      ? `, consistency ${formatBackupConsistency(dest.lastBackupConsistency)}`
      : '';
    const footprints = dest.lastBackupFootprints?.length
      ? `, database footprints ${[...new Set(dest.lastBackupFootprints.map((f) => f.kind))].join('/')} (${dest.lastBackupFootprints.length})`
      : '';
    console.log(
      `  ${dest.directory}: ${dest.imageCount} image(s), ${chains}, last backup ${fmtAge(dest.lastBackupAt)}` +
        `${dest.lastBackupBytes != null ? ` (${fmtBytes(dest.lastBackupBytes)} written)` : ''}, ${anomalies}, ${drills}${consistency}${footprints}`
    );
  }
  if (checkin.media.length > 0) {
    const bad = checkin.media.filter((m) => m.healthy === false && m.measured);
    const line = `${checkin.media.length} disk(s), ${bad.length === 0 ? 'SMART healthy' : `${bad.length} with SMART problems`}`;
    console.log(`  media: ${line}`);
    for (const m of bad) {
      console.log(`    ! disk ${m.diskIndex} (${m.model || 'unknown'}): ${m.warnings.join('; ') || 'SMART problems'}`);
    }
  }
}

async function cmdFleetReport(ctx: CommandContext): Promise<number> {
  const explicitDirs = flagValues(ctx.argv, '--dir');
  const checkin = await buildFromArgs(explicitDirs.length > 0 ? explicitDirs : await recentDestinations(), {
    machineId: flagValue(ctx.argv, '--machine-id'),
    groups: normalizeGroupArgs(flagValues(ctx.argv, '--group')),
    includeMedia: !ctx.argv.includes('--no-media')
  });
  if (ctx.opts.json) {
    console.log(JSON.stringify(checkin, null, 2));
  } else {
    printReportSummary(checkin);
    const { status, reasons } = deriveMachineStatus(checkin, { receivedAt: checkin.sentAt });
    console.log(`status: ${status}`);
    for (const reason of reasons) console.log(`  - ${reason}`);
  }
  const { status } = deriveMachineStatus(checkin, { receivedAt: checkin.sentAt });
  return status === 'critical' ? 1 : 0;
}

function resolveToken(argv: string[]): string | undefined {
  const inline = flagValue(argv, '--token');
  if (inline) return inline;
  const file = flagValue(argv, '--token-file');
  if (file) return readTokenFile(file);
  const env = process.env.OPBS_FLEET_TOKEN;
  return env ? env.trim() : undefined;
}

/**
 * Admin token for policy publish and action admin routes. Separate from the
 * machine token; `--token` is accepted as a fallback for older scripts.
 */
function resolveAdminTokenFlag(argv: string[]): string | undefined {
  const inline = flagValue(argv, '--admin-token');
  if (inline) return inline;
  const file = flagValue(argv, '--admin-token-file');
  if (file) return readTokenFile(file);
  const env = process.env.OPBS_FLEET_ADMIN_TOKEN;
  return env && env.trim() ? env.trim() : undefined;
}

async function cmdFleetCheckin(ctx: CommandContext): Promise<number> {
  const settingsFile = flagValue(ctx.argv, '--settings');
  const settings = settingsFile ? loadCheckinSettings(settingsFile) : {};
  const invocation = resolveCheckinInvocation(ctx.argv, settings);
  const server = invocation.server;
  if (!server) {
    console.error(
      'Usage: fleet checkin --server <url> [--settings <file>] [--token T|--token-file F] ' +
        '[--dir <dir>]... [--no-media] [--auto-apply] [--policy-dir <dir>] [--run-actions] [--dry-run] [--json]'
    );
    return 1;
  }
  const token = invocation.token;
  if (invocation.autoApply && !token) {
    console.error('--auto-apply needs a token: pass --token/--token-file, put "token" in --settings, or set OPBS_FLEET_TOKEN.');
    return 1;
  }
  if (!invocation.dryRun && !token) {
    console.error('No token: pass --token/--token-file, put "token" in --settings, or set OPBS_FLEET_TOKEN.');
    return 1;
  }

  const directories = invocation.dirs ?? (await recentDestinations());
  const checkin = await buildFromArgs(directories, {
    machineId: invocation.machineId,
    groups: invocation.groups,
    includeMedia: invocation.includeMedia
  });

  // Tier 4: drain the server's action queue (read-only diagnostics), run each
  // one, and carry the results back inside this check-in. Dry-run stays pure
  // JSON — it never executes claimed actions.
  if (invocation.runActions && !invocation.dryRun && server && token) {
    try {
      const queued = await claimActions({ server, token }, checkin.machineId);
      if (queued.length > 0) {
        const results = await runQueuedActions(queued);
        checkin.actions = results;
        for (const result of results) {
          console.log(`action ${result.action}: ${result.ok ? 'ok' : 'FAILED'} — ${result.summary}`);
        }
      }
    } catch (error) {
      console.error(`action claim failed: ${error instanceof Error ? error.message : error}`);
    }
  }

  // Tier 2: reconcile local scheduled backups against the server's policies
  // before the report goes out, so the check-in carries the apply result.
  if (invocation.autoApply && server && token) {
    try {
      const list = await pullPolicies({ server, token });
      checkin.policies = await applyPolicies(invocation.policyDir ?? defaultPolicyDir(), list, {
        dryRun: invocation.dryRun,
        identity: {
          machineId: checkin.machineId,
          hostname: checkin.hostname,
          groups: checkin.groups
        }
      });
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      checkin.policies = [{ name: '(pull)', status: 'failed', reason: `cannot pull policies: ${detail}` }];
      console.error(`policy sync skipped: ${detail}`);
    }
  }

  if (invocation.dryRun) {
    console.log(JSON.stringify(checkin, null, 2));
    return 0;
  }

  const result = await sendCheckin(checkin, { server, token: token! });
  if (ctx.opts.json) {
    console.log(JSON.stringify({ ...result, machineId: checkin.machineId }, null, 2));
  } else if (result.ok) {
    console.log(`check-in accepted by ${server} (${checkin.machineId}, ${checkin.destinations.length} destination(s))`);
  } else {
    console.error(`check-in failed: ${result.error ?? `HTTP ${result.status}`}`);
  }
  return result.ok ? 0 : 1;
}

async function defaultFleetDataDir(): Promise<string> {
  try {
    const { app } = await import('electron');
    if (app && typeof app.getPath === 'function') {
      return path.join(app.getPath('userData'), 'fleet-server');
    }
  } catch {
    /* not running under Electron */
  }
  return path.join(os.homedir(), '.opbs', 'fleet-server');
}

async function cmdFleetServe(ctx: CommandContext): Promise<number> {
  const dataDir = flagValue(ctx.argv, '--data') ?? (await defaultFleetDataDir());
  const host = flagValue(ctx.argv, '--host') ?? '127.0.0.1';
  const port = Number(flagValue(ctx.argv, '--port') ?? '8787');
  const staleDays = Number(flagValue(ctx.argv, '--stale-days') ?? '7');
  const backupStaleDays = Number(flagValue(ctx.argv, '--backup-stale-days') ?? String(DEFAULT_BACKUP_STALE_DAYS));
  const webhook = flagValue(ctx.argv, '--webhook');
  const sweepFlag = flagValue(ctx.argv, '--alert-sweep-minutes');
  const alertSweepMinutes = sweepFlag !== undefined ? Number(sweepFlag) : undefined;
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    console.error(`invalid --port`);
    return 1;
  }
  if (!Number.isFinite(staleDays) || staleDays <= 0) {
    console.error(`invalid --stale-days`);
    return 1;
  }
  if (!Number.isInteger(backupStaleDays) || backupStaleDays < 0) {
    console.error(`invalid --backup-stale-days`);
    return 1;
  }
  if (webhook !== undefined && !/^https?:\/\//i.test(webhook)) {
    console.error('invalid --webhook (must start with http:// or https://)');
    return 1;
  }
  const tlsCertPath = flagValue(ctx.argv, '--tls-cert');
  const tlsKeyPath = flagValue(ctx.argv, '--tls-key');
  if ((tlsCertPath === undefined) !== (tlsKeyPath === undefined)) {
    console.error('--tls-cert and --tls-key must be provided together');
    return 1;
  }
  let tls: { cert: Buffer; key: Buffer } | undefined;
  if (tlsCertPath && tlsKeyPath) {
    try {
      tls = { cert: fs.readFileSync(tlsCertPath), key: fs.readFileSync(tlsKeyPath) };
    } catch (error) {
      console.error(
        `cannot read TLS certificate/key: ${error instanceof Error ? error.message : String(error)}`
      );
      return 1;
    }
  }
  if (alertSweepMinutes !== undefined && (!Number.isFinite(alertSweepMinutes) || alertSweepMinutes < 0)) {
    console.error('invalid --alert-sweep-minutes (0 disables the sweep)');
    return 1;
  }
  const adminToken = resolveAdminTokenFlag(ctx.argv) ?? loadOrCreateAdminToken(dataDir);

  const server = await startFleetServer({
    dataDir,
    host,
    port,
    token: resolveToken(ctx.argv),
    adminToken,
    ...(tls ? { tls } : {}),
    staleDays,
    backupStaleDays,
    webhook,
    alertSweepMs: alertSweepMinutes !== undefined ? alertSweepMinutes * 60_000 : undefined,
    log: (line) => console.log(line)
  });

  console.log(`fleet server listening on ${server.url}`);
  console.log(`  dashboard: ${server.url}/`);
  console.log(
    `  data:      ${dataDir} (${MACHINES_DIRNAME}/ per-machine state; checkins.json snapshot on shutdown)`
  );
  console.log(`  policies:  ${path.join(dataDir, 'policies')}`);
  console.log(`  token:     ${server.token} (machine check-in, policy pull, action claim)`);
  console.log(`  admin:     ${server.adminToken} (policy push, action queue)`);
  console.log(
    `  tokens:    ${path.join(dataDir, 'server-token.txt')} / ${path.join(dataDir, 'admin-token.txt')}`
  );
  if (tls) {
    console.log('  TLS:       enabled (direct HTTPS)');
  } else if (host === '0.0.0.0') {
    console.log('  TLS:       off - LAN traffic is plain HTTP; configure a reverse proxy or --tls-cert/--tls-key');
  }
  console.log(
    `  stale:     no check-in for ${staleDays} day(s)` +
      (backupStaleDays > 0 ? `, no backup for ${backupStaleDays} day(s)` : ', backup-staleness off')
  );
  if (webhook) {
    console.log(`  webhook:   ${webhook}`);
    console.log(
      `             alerts on critical/stale transitions + recovery` +
        (alertSweepMinutes !== undefined && alertSweepMinutes === 0
          ? ' (sweep disabled — evaluated on check-ins only)'
          : ` (sweep every ${alertSweepMinutes ?? 5} min)`)
    );
  }
  if (host === '127.0.0.1') {
    console.log('  (bound to localhost — pass --host 0.0.0.0 to accept check-ins from other machines)');
  }
  console.log('Press Ctrl+C to stop.');

  return new Promise<number>((resolve) => {
    let stopping = false;
    const stop = (): void => {
      if (stopping) return;
      stopping = true;
      console.log('\nstopping fleet server…');
      server
        .close()
        .then(() => resolve(0))
        .catch(() => resolve(1));
    };
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
  });
}

async function cmdFleetStatus(ctx: CommandContext): Promise<number> {
  const server = flagValue(ctx.argv, '--server');
  if (!server) {
    console.error('Usage: fleet status --server <url> [--json]');
    return 1;
  }
  const fleet = await fetchFleet({ server });
  if (ctx.opts.json) {
    console.log(JSON.stringify(fleet, null, 2));
  } else {
    const s = fleet.summary;
    console.log(
      `${fleet.machineCount} machine(s): ${s.ok} ok, ${s.warning} warning, ${s.critical} critical, ${s.stale} stale`
    );
    for (const machine of fleet.machines) {
      if (machine.status === 'ok') continue;
      console.log(`  ${machine.status === 'critical' ? '!' : machine.status === 'stale' ? '?' : '~'} ${machine.hostname} (${machine.status})`);
      for (const reason of machine.reasons) console.log(`      - ${reason}`);
    }
    const backupless = fleet.machines.filter((m) => lastBackupAt(m.checkin) === null);
    if (backupless.length > 0) {
      console.log(`  ${backupless.length} machine(s) have never backed up`);
    }
  }
  return fleet.summary.critical > 0 || fleet.summary.stale > 0 ? 1 : 0;
}

async function cmdFleetPolicy(ctx: CommandContext): Promise<number> {
  const sub = ctx.argv[0];
  const rest = ctx.argv.slice(1);
  const server = flagValue(rest, '--server');
  if (!server) {
    console.error('Usage: fleet policy list|pull|apply|push --server <url> [--token T|--token-file F] ...');
    return 1;
  }
  const adminToken = resolveAdminTokenFlag(rest);
  const agentToken = resolveToken(rest);

  switch (sub) {
    case 'list': {
      const token = agentToken ?? adminToken;
      if (!token) {
        console.error(
          'No token: pass --token/--token-file (machine) or --admin-token/--admin-token-file, ' +
            'or set OPBS_FLEET_TOKEN/OPBS_FLEET_ADMIN_TOKEN.'
        );
        return 1;
      }
      const result = await pullPolicies({ server, token });
      if (ctx.opts.json) {
        console.log(JSON.stringify(result, null, 2));
      } else {
        for (const policy of result.policies) {
          const label = typeof policy.config === 'object' && policy.config !== null && 'name' in policy.config
            ? String((policy.config as { name?: unknown }).name)
            : '';
          console.log(`  ${policy.name}${label ? ` — ${label}` : ''}`);
        }
        for (const bad of result.invalid) {
          console.log(`  ! ${bad.name}: ${bad.error}`);
        }
        console.log(`${result.policies.length} policy file(s), ${result.invalid.length} unreadable`);
      }
      return result.invalid.length > 0 ? 1 : 0;
    }

    case 'pull': {
      const token = agentToken ?? adminToken;
      if (!token) {
        console.error('No token: pass --token/--token-file or set OPBS_FLEET_TOKEN.');
        return 1;
      }
      const out = flagValue(rest, '--out') ?? 'fleet-policies';
      const overwrite = rest.includes('--overwrite');
      const result = await pullPolicies({ server, token });
      fs.mkdirSync(out, { recursive: true });
      let written = 0;
      let skipped = 0;
      for (const policy of result.policies) {
        const target = path.join(out, path.basename(policy.name));
        if (fs.existsSync(target) && !overwrite) {
          skipped++;
          continue;
        }
        fs.writeFileSync(target, `${JSON.stringify(policy.config, null, 2)}\n`, 'utf-8');
        written++;
      }
      if (ctx.opts.json) {
        console.log(JSON.stringify({ out, written, skipped, invalid: result.invalid }, null, 2));
      } else {
        console.log(`${out}: wrote ${written} policy file(s)${skipped ? `, kept ${skipped} existing` : ''}`);
        for (const bad of result.invalid) {
          console.log(`  ! ${bad.name}: ${bad.error}`);
        }
      }
      return 0;
    }

    case 'apply': {
      const token = agentToken ?? adminToken;
      if (!token) {
        console.error('No token: pass --token/--token-file or set OPBS_FLEET_TOKEN.');
        return 1;
      }
      const policyDir = flagValue(rest, '--policy-dir') ?? defaultPolicyDir();
      const dryRun = rest.includes('--dry-run');
      const list = await pullPolicies({ server, token });
      const explicitGroups = flagValues(rest, '--group');
      const identity = {
        machineId:
          flagValue(rest, '--machine-id') ?? fleetMachineId(os.hostname(), os.arch()),
        hostname: os.hostname(),
        groups: normalizeGroupArgs(explicitGroups)
      };
      const results = await applyPolicies(policyDir, list, { dryRun, identity });
      if (ctx.opts.json) {
        console.log(JSON.stringify({ policyDir, dryRun, results }, null, 2));
      } else {
        for (const r of results) {
          const marker = r.status === 'invalid' || r.status === 'failed' ? '!' : r.status === 'removed' ? '-' : '+';
          console.log(
            `  ${marker} ${r.status.padEnd(9)} ${r.name}` +
              (r.task ? ` → ${r.task}` : '') +
              (r.reason ? ` (${r.reason})` : '')
          );
        }
        const bad = results.filter((r) => r.status === 'invalid' || r.status === 'failed');
        console.log(
          `${dryRun ? 'would apply' : 'applied'} ${results.length} polic(y/ies) in ${policyDir}` +
            (bad.length ? `, ${bad.length} problem(s)` : '')
        );
      }
      return results.some((r) => r.status === 'invalid' || r.status === 'failed') ? 1 : 0;
    }

    case 'push': {
      const token = adminToken ?? agentToken;
      if (!token) {
        console.error(
          'No admin token: pass --admin-token/--admin-token-file (or --token/--token-file), ' +
            'or set OPBS_FLEET_ADMIN_TOKEN.'
        );
        return 1;
      }
      const valueFlags = new Set([
        '--server',
        '--name',
        '--token',
        '--token-file',
        '--admin-token',
        '--admin-token-file'
      ]);
      let file: string | undefined;
      for (let i = 0; i < rest.length; i++) {
        const arg = rest[i];
        if (arg.startsWith('-')) {
          if (valueFlags.has(arg)) i++;
          continue;
        }
        file = arg;
        break;
      }
      if (!file) {
        console.error('Usage: fleet policy push <config.json> --server <url> [--name <name.json>]');
        return 1;
      }
      let config: unknown;
      try {
        config = JSON.parse(fs.readFileSync(file, 'utf-8'));
      } catch (error) {
        console.error(`cannot read ${file}: ${error instanceof Error ? error.message : error}`);
        return 1;
      }
      const name = flagValue(rest, '--name') ?? path.basename(file);
      if (!isValidPolicyName(name)) {
        console.error(`invalid policy name "${name}" — use a plain <name>.json (letters, digits, . _ -)`);
        return 1;
      }
      await pushPolicy({ server, token }, name, config);
      console.log(`pushed ${name} → ${server}`);
      return 0;
    }

    default:
      console.error('Usage: fleet policy list|pull|apply|push --server <url> ...');
      return 1;
  }
}

async function cmdFleetAction(ctx: CommandContext): Promise<number> {
  const sub = ctx.argv[0];
  const rest = ctx.argv.slice(1);
  const server = flagValue(rest, '--server');
  if (!server) {
    console.error(
      `Usage: fleet action <${FLEET_ACTION_NAMES.join('|')}> --server <url> --machine <id|*> --dir <dir> [--scope newest|all]\n` +
        '       fleet action queue --server <url>'
    );
    return 1;
  }
  const token = resolveAdminTokenFlag(rest) ?? resolveToken(rest);
  if (!token) {
    console.error(
      'No admin token: pass --admin-token/--admin-token-file (or --token/--token-file), ' +
        'or set OPBS_FLEET_ADMIN_TOKEN.'
    );
    return 1;
  }

  if (sub === 'queue') {
    const { queue } = await fetchActionQueue({ server, token });
    if (ctx.opts.json) {
      console.log(JSON.stringify({ queue }, null, 2));
    } else {
      for (const entry of queue) {
        console.log(
          `  ${entry.action} -> ${entry.machineId} (${entry.dir})` +
            (entry.scope ? ` scope=${entry.scope}` : '') +
            ` [${entry.id}]`
        );
      }
      console.log(`${queue.length} queued action(s)`);
    }
    return 0;
  }

  const groupFlag = flagValue(rest, '--group');
  if (groupFlag !== undefined) {
    if (flagValue(rest, '--machine') !== undefined) {
      console.error('Use either --machine or --group, not both.');
      return 1;
    }
    const wantedGroup = groupFlag.trim().toLowerCase();
    if (!wantedGroup) {
      console.error('--group must be a non-empty group name');
      return 1;
    }
    const dir = flagValue(rest, '--dir');
    const scope = flagValue(rest, '--scope');
    try {
      const fleet = await fetchFleet({ server });
      const targets = fleet.machines.filter((machine) =>
        (machine.groups ?? []).some((group) => group.trim().toLowerCase() === wantedGroup)
      );
      if (targets.length === 0) {
        console.error(`No checked-in machines belong to group "${groupFlag.trim()}".`);
        return 1;
      }
      let queued = 0;
      for (const machine of targets) {
        const validation = validateActionRequest({
          action: sub,
          machineId: machine.machineId,
          dir,
          scope
        });
        if (!validation.ok) {
          console.error(validation.error);
          return 1;
        }
        const result = await enqueueAction({ server, token }, validation.request);
        queued += result.queued.length;
      }
      if (ctx.opts.json) {
        console.log(
          JSON.stringify(
            { action: sub, group: groupFlag.trim(), machines: targets.map((m) => m.machineId), queued },
            null,
            2
          )
        );
      } else {
        console.log(
          `queued ${sub} for ${targets.length} machine(s) in group "${groupFlag.trim()}"; ` +
            'it runs at each machine\'s next check-in'
        );
      }
      return 0;
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      return 1;
    }
  }

  const validation = validateActionRequest({
    action: sub,
    machineId: flagValue(rest, '--machine'),
    dir: flagValue(rest, '--dir'),
    scope: flagValue(rest, '--scope') ?? undefined
  });
  if (!validation.ok) {
    console.error(validation.error);
    return 1;
  }
  const result = await enqueueAction({ server, token }, validation.request);
  console.log(
    `queued ${result.action} for ${result.queued.map((q) => q.machineId).join(', ')} ` +
      `(${result.queued.length} machine(s)); it runs at the machine's next check-in`
  );
  return 0;
}

function parseLayoutFlag(raw: string): NonNullable<CreateRestoreAssignmentBody['targetLayout']> {
  return raw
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

function adminTokenForCommand(argv: string[]): string | undefined {
  return resolveAdminTokenFlag(argv) ?? resolveToken(argv);
}

async function promptConsoleLine(prompt: string): Promise<string> {
  const { createInterface } = await import('readline/promises');
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await rl.question(prompt);
  } finally {
    rl.close();
  }
}

function writeRestoreConfigFile(outPath: string, config: RestoreJobConfig, overwrite: boolean): string {
  const resolved = path.resolve(outPath);
  if (fs.existsSync(resolved) && !overwrite) {
    throw new Error(`Output config already exists: ${resolved} (pass --overwrite)`);
  }
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  fs.writeFileSync(resolved, `${JSON.stringify(config, null, 2)}\n`, { encoding: 'utf-8', mode: 0o600 });
  try {
    fs.chmodSync(resolved, 0o600);
  } catch {
    /* best-effort on platforms without chmod semantics */
  }
  return resolved;
}

function printRestorePlanSummary(plan: RestoreJob): void {
  const targets = Array.isArray(plan.targets) ? plan.targets : [];
  console.log(`Image: ${plan.imagePath}`);
  console.log(
    `Target partitions: ${targets.map((t) => `disk ${t.diskIndex} part ${t.partitionIndex} @${t.offset}`).join(', ') || 'none'}`
  );
  if (plan.writeTable) {
    console.log(
      `Partition table: fresh ${plan.writeTable.scheme.toUpperCase()} (${plan.writeTable.entries.length} entries)`
    );
  }
  for (const warning of plan.warnings ?? []) {
    console.log(`warning: ${warning}`);
  }
}

function resolveFleetMachineInvocation(argv: string[]): {
  server?: string;
  token?: string;
  machineId: string;
} {
  const settingsFile = flagValue(argv, '--settings');
  const settings = settingsFile ? loadCheckinSettings(settingsFile) : {};
  // Media configs travel with a sibling token file: resolve a relative
  // settings.tokenFile against the settings file's own directory.
  if (settingsFile && settings.tokenFile && !path.isAbsolute(settings.tokenFile)) {
    settings.tokenFile = path.resolve(path.dirname(path.resolve(settingsFile)), settings.tokenFile);
  }
  const invocation = resolveCheckinInvocation(argv, settings);
  return {
    server: invocation.server,
    token: invocation.token,
    machineId: invocation.machineId?.trim() || fleetMachineId(os.hostname(), os.arch())
  };
}

function summarizeRestoreAssignment(assignment: FleetRestoreAssignment): Record<string, unknown> {
  return {
    id: assignment.id,
    machineId: assignment.machineId,
    imagePath: assignment.imagePath,
    targetDiskIndex: assignment.targetDiskIndex,
    targetPartitions: assignment.targetPartitions,
    expiresAt: assignment.expiresAt,
    ...(assignment.passphrase ? { hasPassphrase: true } : {})
  };
}

async function dispatchFleetRestoreInProcess(
  plan: RestoreJob,
  onProgress: (progress: RestoreJobProgress) => void
): Promise<RestoreJobResult> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-fleet-restore-'));
  const jobPath = path.join(dir, 'job.json');
  const resultPath = path.join(dir, 'result.json');
  const progressPath = path.join(dir, 'progress.json');
  const cancelPath = path.join(dir, 'cancel');
  fs.writeFileSync(jobPath, JSON.stringify(plan));
  let lastProgress = '';
  const timer = setInterval(() => {
    try {
      const raw = fs.readFileSync(progressPath, 'utf-8');
      if (raw !== lastProgress) {
        lastProgress = raw;
        onProgress(JSON.parse(raw) as RestoreJobProgress);
      }
    } catch {
      /* no progress file yet */
    }
  }, 400);
  try {
    await dispatchHelperJob(jobPath, resultPath, progressPath, cancelPath);
    return JSON.parse(fs.readFileSync(resultPath, 'utf-8')) as RestoreJobResult;
  } finally {
    clearInterval(timer);
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function cmdFleetRestoreAssign(argv: string[], opts: CommandContext['opts']): Promise<number> {
  const server = flagValue(argv, '--server');
  const machineId = argv[0] && !argv[0].startsWith('--') ? argv[0].trim() : '';
  if (!server || !machineId) {
    console.error(
      'Usage: fleet restore assign <machineId> --server <url> --image <path|uri> --disk N --partitions 0,1 [--expires-hours 24] [--passphrase-file F] [--layout P:OFF[:SIZE],... --confirm-layout] [--table-scheme gpt|mbr|auto] [--no-write-table] [--acknowledge-same-disk] [--approve]'
    );
    return 1;
  }
  const token = adminTokenForCommand(argv);
  if (!token) {
    console.error(
      'No admin token: pass --admin-token/--admin-token-file (or --token/--token-file), or set OPBS_FLEET_ADMIN_TOKEN.'
    );
    return 1;
  }
  if (!argv.includes('--approve')) {
    console.error(
      'Refusing to create a restore assignment without --approve: it authorises overwriting the target disk on that machine.'
    );
    return 1;
  }
  const imagePath = (flagValue(argv, '--image') ?? '').trim();
  if (!imagePath) {
    console.error('--image <path|uri> is required');
    return 1;
  }
  const diskRaw = flagValue(argv, '--disk');
  const targetDiskIndex = diskRaw !== undefined ? Number(diskRaw) : NaN;
  if (!Number.isInteger(targetDiskIndex) || targetDiskIndex < 0) {
    console.error('--disk must be a non-negative integer (the target disk index in the recovery environment)');
    return 1;
  }
  const partitionsRaw = flagValue(argv, '--partitions');
  if (!partitionsRaw) {
    console.error('--partitions is required, e.g. --partitions 0,1');
    return 1;
  }
  const targetPartitions = partitionsRaw
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => Number(part));
  if (
    targetPartitions.length === 0 ||
    !targetPartitions.every((n) => Number.isInteger(n) && n >= 0) ||
    new Set(targetPartitions).size !== targetPartitions.length
  ) {
    console.error('--partitions must be unique comma-separated non-negative integers');
    return 1;
  }
  const expiresRaw = flagValue(argv, '--expires-hours');
  const expiresInHours = expiresRaw !== undefined ? Number(expiresRaw) : 24;
  if (!Number.isFinite(expiresInHours) || expiresInHours <= 0 || expiresInHours > 720) {
    console.error('--expires-hours must be > 0 and <= 720');
    return 1;
  }
  const passphrase = resolvePassphrase(argv).value;
  const request: CreateRestoreAssignmentBody = {
    acknowledgeDestructive: true,
    machineId,
    imagePath,
    targetDiskIndex,
    targetPartitions,
    expiresInHours
  };
  try {
    if (passphrase) request.passphrase = passphrase;
    const layoutRaw = flagValue(argv, '--layout');
    if (layoutRaw !== undefined) {
      if (!argv.includes('--confirm-layout')) {
        console.error('--layout requires --confirm-layout');
        return 1;
      }
      request.targetLayout = parseLayoutFlag(layoutRaw);
      request.acknowledgeLayout = true;
    }
    const tableScheme = flagValue(argv, '--table-scheme');
    if (tableScheme !== undefined) {
      if (!['gpt', 'mbr', 'auto'].includes(tableScheme)) {
        console.error('--table-scheme must be one of: gpt, mbr, auto');
        return 1;
      }
      request.tableScheme = tableScheme as 'gpt' | 'mbr' | 'auto';
    }
    if (argv.includes('--no-write-table')) request.writePartitionTable = false;
    if (argv.includes('--acknowledge-same-disk')) request.acknowledgeSameDisk = true;
    if (argv.includes('--no-verify')) request.verifyBeforeWrite = false;
    if (argv.includes('--no-clear-free-space')) request.clearFreeSpace = false;

    if (passphrase && !opts.json) {
      console.error(
        'warning: the passphrase is stored in the fleet server restore-assignments file; protect the data directory and use TLS.'
      );
    }
    const result = await createRestoreAssignment({ server, token }, request);
    if (opts.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(
        `Restore assignment ${result.assignment.id} approved for ${result.assignment.machineId}: ` +
          `disk ${result.assignment.targetDiskIndex}, partitions ${result.assignment.targetPartitions.join(',')}, ` +
          `expires ${new Date(result.assignment.expiresAt).toISOString()}`
      );
    }
    return 0;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

async function cmdFleetRestoreList(argv: string[], opts: CommandContext['opts']): Promise<number> {
  const server = flagValue(argv, '--server');
  const token = adminTokenForCommand(argv);
  if (!server || !token) {
    console.error('Usage: fleet restore list --server <url> [--admin-token ...] [--json]');
    return 1;
  }
  try {
    const result = await listRestoreAssignments({ server, token });
    if (opts.json) {
      console.log(JSON.stringify(result, null, 2));
      return 0;
    }
    for (const assignment of result.assignments) {
      console.log(
        `  ${assignment.id}  ${assignment.status.padEnd(9)}  ${assignment.machineId}  ` +
          `disk ${assignment.targetDiskIndex} parts ${assignment.targetPartitions.join(',')}  ` +
          `${assignment.imagePath}${assignment.hasPassphrase ? '  [passphrase set]' : ''}  ` +
          `expires ${new Date(assignment.expiresAt).toISOString()}` +
          (assignment.claimedAt ? `  claimed ${new Date(assignment.claimedAt).toISOString()}` : '') +
          (assignment.result
            ? `  result ${assignment.result.ok ? 'ok' : `FAILED: ${assignment.result.error ?? 'unknown error'}`}`
            : '')
      );
    }
    console.log(`${result.assignments.length} restore assignment(s)`);
    return 0;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

async function cmdFleetRestoreRevoke(argv: string[], opts: CommandContext['opts']): Promise<number> {
  const server = flagValue(argv, '--server');
  const id = argv[0] && !argv[0].startsWith('--') ? argv[0].trim() : '';
  const token = adminTokenForCommand(argv);
  if (!server || !id || !token) {
    console.error('Usage: fleet restore revoke <assignmentId> --server <url> [--admin-token ...] [--json]');
    return 1;
  }
  try {
    const result = await revokeRestoreAssignment({ server, token }, id);
    if (opts.json) console.log(JSON.stringify(result, null, 2));
    else console.log(`Restore assignment ${id} revoked`);
    return 0;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

async function cmdFleetRestoreFetch(argv: string[], opts: CommandContext['opts']): Promise<number> {
  const out = flagValue(argv, '--out');
  if (!out) {
    console.error(
      'Usage: fleet restore fetch --server <url> [--token-file F|--token T|--settings S] --out <restore.json> [--overwrite] [--machine-id ID] [--json]'
    );
    return 1;
  }
  const invocation = resolveFleetMachineInvocation(argv);
  if (!invocation.server || !invocation.token) {
    console.error('fleet restore fetch needs --server <url> and a machine token (--token/--token-file/--settings/OPBS_FLEET_TOKEN).');
    return 1;
  }
  try {
    const { assignment } = await peekNextRestoreAssignment(
      { server: invocation.server, token: invocation.token },
      invocation.machineId
    );
    if (!assignment) {
      if (opts.json) {
        console.log(JSON.stringify({ ok: true, machineId: invocation.machineId, assignment: null }, null, 2));
      } else {
        console.log(`No approved restore assignment for ${invocation.machineId}.`);
      }
      return 0;
    }
    // The server only returns an assignment from /api/restore/next when it is
    // still approved by the SERVER clock. Do not re-check expiresAt locally:
    // rescue media often boots with a skewed RTC (observed +8 h in a VM),
    // which would falsely refuse a valid assignment. The server-side claim
    // (and fetch's next filter) remain the authoritative expiry/one-shot check.
    const config = buildRestoreConfigFromAssignment(assignment);
    const written = writeRestoreConfigFile(out, config, argv.includes('--overwrite'));
    if (opts.json) {
      console.log(
        JSON.stringify(
          {
            ok: true,
            machineId: invocation.machineId,
            assignment: summarizeRestoreAssignment(assignment),
            configOut: written
          },
          null,
          2
        )
      );
    } else {
      console.log(
        `Fetched restore assignment ${assignment.id} for ${invocation.machineId}: ${assignment.imagePath} ` +
          `-> disk ${assignment.targetDiskIndex}, partitions ${assignment.targetPartitions.join(',')}`
      );
      console.log(`Restore config written to ${written}.`);
      if (assignment.passphrase) {
        console.error('warning: the config file contains the image passphrase; protect it and delete it after use.');
      }
    }
    return 0;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

async function cmdFleetRestoreRun(argv: string[], opts: CommandContext['opts']): Promise<number> {
  const invocation = resolveFleetMachineInvocation(argv);
  if (!invocation.server || !invocation.token) {
    console.error(
      'Usage: fleet restore run --server <url> [--token-file F|--token T|--settings S] [--machine-id ID] [--dry-run] [--yes] [--config-out <restore.json>] [--elevated] [--priority normal|below-normal|idle] [--json]'
    );
    return 1;
  }
  const dryRun = argv.includes('--dry-run');
  const yes = argv.includes('--yes');
  const elevated = argv.includes('--elevated');
  const tokenTarget = { server: invocation.server, token: invocation.token };
  const machineId = invocation.machineId;

  let peeked: FleetRestoreAssignment | null;
  try {
    peeked = (await peekNextRestoreAssignment(tokenTarget, machineId)).assignment;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
  if (!peeked) {
    if (opts.json) {
      console.log(JSON.stringify({ ok: true, machineId, claimed: false, assignment: null }, null, 2));
    } else {
      console.log(`No approved restore assignment for ${machineId}.`);
    }
    return 0;
  }
  const assignment = peeked;
  // Trust the server's /api/restore/next filtering rather than comparing
  // expiresAt with this machine's clock: boot media can have a skewed RTC,
  // and the server-side atomic claim is the authoritative check.

  const config = buildRestoreConfigFromAssignment(assignment);
  const priorityRaw = flagValue(argv, '--priority');
  if (priorityRaw !== undefined) {
    if (priorityRaw === 'normal' || priorityRaw === 'below-normal' || priorityRaw === 'idle') {
      config.priority = priorityRaw;
    } else {
      console.error('--priority must be normal, below-normal or idle');
      return 1;
    }
  }
  const configOut = flagValue(argv, '--config-out');
  if (configOut) {
    try {
      const written = writeRestoreConfigFile(configOut, config, true);
      if (!opts.json) console.log(`Restore config written to ${written}.`);
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      return 1;
    }
  }

  let staged: StagedCloudImage | undefined;
  try {
    const cloudImagePath = String(config.imagePath ?? '');
    if (isCloudImageLocation(cloudImagePath)) {
      if (!opts.json) console.log(`Staging cloud image ${cloudImagePath}.`);
      let lastPrint = 0;
      let printed = false;
      staged = await materializeImageFromCloud(cloudImagePath, {
        storeOptions: {},
        onProgress: opts.json
          ? undefined
          : (p) => {
              const now = Date.now();
              if (now - lastPrint < 400) return;
              lastPrint = now;
              printed = true;
              const pct = p.bytesTotal > 0 ? ((p.bytesDone / p.bytesTotal) * 100).toFixed(1) : '0.0';
              process.stdout.write(
                `\r[download] ${pct}%  ${p.file} (${p.fileIndex}/${p.fileCount})  ` +
                  `${fmtBytes(p.bytesDone)} / ${fmtBytes(p.bytesTotal)}   `
              );
            }
      });
      if (printed) process.stdout.write('\n');
      config.imagePath = staged.imagePath;
    }

    const engine = new RestoreEngine(new DiskEnumerator());
    let plan: RestoreJob;
    try {
      plan = await engine.buildJob(config);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (opts.json) {
        console.log(
          JSON.stringify(
            { ok: false, error: `Preflight FAILED: ${message}`, machineId, assignmentId: assignment.id },
            null,
            2
          )
        );
      } else {
        console.error(`Preflight FAILED: ${message}`);
      }
      return 1;
    }

    if (dryRun) {
      if (opts.json) {
        console.log(
          JSON.stringify(
            {
              ok: true,
              dryRun: true,
              machineId,
              assignment: summarizeRestoreAssignment(assignment),
              plan
            },
            null,
            2
          )
        );
      } else {
        console.log(
          `Dry run: assignment ${assignment.id} for ${machineId} (expires ${new Date(assignment.expiresAt).toISOString()})`
        );
        printRestorePlanSummary(plan);
      }
      return 0;
    }

    if (!yes) {
      if (opts.json) {
        console.error('Refusing to restore without confirmation in --json mode; pass --yes for a pre-approved assignment.');
        return 1;
      }
      printRestorePlanSummary(plan);
      if (!process.stdin.isTTY) {
        console.error('Refusing to restore without confirmation: pass --yes for a pre-approved assignment or run interactively.');
        return 1;
      }
      const answer = await promptConsoleLine('Type RESTORE to apply: ');
      if (answer.trim().toUpperCase() !== 'RESTORE') {
        console.log('Restore cancelled; assignment was not claimed.');
        return 1;
      }
    }

    let claimed: FleetRestoreAssignment | null;
    try {
      claimed = (await claimRestoreAssignment(tokenTarget, machineId)).assignment;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (opts.json) console.log(JSON.stringify({ ok: false, error: message, machineId, assignmentId: assignment.id }, null, 2));
      else console.error(message);
      return 1;
    }
    if (!claimed || claimed.id !== assignment.id) {
      const message = 'Restore assignment is no longer available (already claimed, revoked, or expired).';
      if (opts.json) console.log(JSON.stringify({ ok: false, error: message, machineId, assignmentId: assignment.id }, null, 2));
      else console.error(message);
      return 1;
    }

    if (!opts.json) process.stdout.write(`Applying restore assignment ${assignment.id}...\n`);
    const onProgress = (progress: RestoreJobProgress): void => {
      if (!opts.json) {
        process.stdout.write(
          `\r[${progress.phase}] ${progress.percent.toFixed(0)}%  ${progress.currentPartition || ''}  ` +
            `${fmtBytes(progress.bytesDone)} at ${fmtBytes(progress.speed)}/s     `
        );
      }
    };
    let result: RestoreJobResult;
    try {
      result = elevated
        ? await dispatchFleetRestoreInProcess(plan, onProgress)
        : await engine.runRestore(config, onProgress);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      result = {
        ok: false,
        error: message,
        imagePath: config.imagePath,
        totalBytes: 0,
        bytesWritten: 0,
        durationMs: 0,
        blocksWritten: 0,
        targetsRestored: 0,
        verifiedBeforeWrite: false,
        warnings: []
      };
    }
    if (!opts.json) process.stdout.write('\n');

    let reported = false;
    let reportError: string | undefined;
    try {
      await reportRestoreAssignment(tokenTarget, {
        id: assignment.id,
        machineId,
        ok: result.ok,
        ...(result.error !== undefined ? { error: result.error } : {}),
        ...(typeof result.bytesWritten === 'number' ? { bytesWritten: result.bytesWritten } : {}),
        ...(typeof result.targetsRestored === 'number' ? { targetsRestored: result.targetsRestored } : {})
      });
      reported = true;
    } catch (error) {
      reportError = error instanceof Error ? error.message : String(error);
    }

    if (opts.json) {
      console.log(
        JSON.stringify(
          {
            ...result,
            fleetRestore: {
              assignmentId: assignment.id,
              machineId,
              reported,
              ...(reportError ? { reportError } : {})
            }
          },
          null,
          2
        )
      );
    } else if (result.ok) {
      console.log(`Restore OK (${fmtBytes(result.bytesWritten)})`);
      for (const warning of result.warnings ?? []) console.log(`warning: ${warning}`);
      if (reported) console.log(`Restore assignment ${assignment.id} reported completed.`);
      else if (reportError) console.error(`warning: could not report restore result: ${reportError}`);
    } else {
      console.error(`Restore FAILED: ${result.error ?? 'unknown error'}`);
      for (const warning of result.warnings ?? []) console.log(`warning: ${warning}`);
      if (reported) console.error(`Restore assignment ${assignment.id} reported failed.`);
      else if (reportError) console.error(`warning: could not report restore result: ${reportError}`);
    }
    return result.ok ? 0 : 1;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  } finally {
    staged?.cleanup();
  }
}

async function cmdFleetRestore(ctx: CommandContext): Promise<number> {
  const sub = ctx.argv[0];
  const rest = ctx.argv.slice(1);
  switch (sub) {
    case 'assign':
      return cmdFleetRestoreAssign(rest, ctx.opts);
    case 'list':
      return cmdFleetRestoreList(rest, ctx.opts);
    case 'revoke':
      return cmdFleetRestoreRevoke(rest, ctx.opts);
    case 'fetch':
      return cmdFleetRestoreFetch(rest, ctx.opts);
    case 'run':
      return cmdFleetRestoreRun(rest, ctx.opts);
    default:
      console.error(
        'Usage: fleet restore assign|list|revoke|fetch|run ... (see "fleet" in the main help)'
      );
      return 1;
  }
}

async function cmdFleetInspect(ctx: CommandContext): Promise<number> {
  const dataDir = flagValue(ctx.argv, '--data') ?? (await defaultFleetDataDir());
  const report = inspectFleetDataDir(dataDir);
  if (ctx.opts.json) {
    console.log(JSON.stringify(report, null, 2));
    return 0;
  }
  const fmtWhen = (ms: number | null): string => (ms == null ? 'unknown' : new Date(ms).toLocaleString());
  console.log(`Fleet data: ${report.dataDir}`);
  console.log(
    `  machines:  ${report.machines} machine(s), ${report.machineShardFiles} shard file(s), ${fmtBytes(report.machineBytes)}`
  );
  console.log(`  policies:  ${report.policyFiles} file(s), ${fmtBytes(report.policyBytes)}`);
  console.log(`  actions:   ${report.queuedActions} queued`);
  console.log(
    `  restores:  ${report.restoreAssignments} assignment(s), ${report.activeRestoreAssignments} active`
  );
  console.log(
    report.snapshot
      ? `  snapshot:  ${report.snapshot.path} (${fmtBytes(report.snapshot.bytes)}, written ${fmtWhen(report.snapshot.updatedAt)})`
      : '  snapshot:  none yet (written on graceful shutdown)'
  );
  console.log(
    report.lock
      ? `  lock:      pid ${report.lock.pid ?? '?'} (started ${fmtWhen(report.lock.startedAt)})`
      : '  lock:      none'
  );
  console.log(
    `  tokens:    machine file ${report.tokens.machine ? 'present' : 'missing'}, admin file ${report.tokens.admin ? 'present' : 'missing'}`
  );
  return 0;
}

export async function cmdFleet(ctx: CommandContext): Promise<number> {
  const action = ctx.argv[0];
  const rest: CommandContext = { argv: ctx.argv.slice(1), opts: ctx.opts };

  switch (action) {
    case 'report':
      return cmdFleetReport(rest);
    case 'checkin':
      return cmdFleetCheckin(rest);
    case 'serve':
      return cmdFleetServe(rest);
    case 'inspect':
      return cmdFleetInspect(rest);
    case 'status':
      return cmdFleetStatus(rest);
    case 'policy':
      return cmdFleetPolicy(rest);
    case 'action':
      return cmdFleetAction(rest);
    case 'restore':
      return cmdFleetRestore(rest);
    default:
      console.error('Usage: fleet report|checkin|serve|inspect|status|policy|action|restore [options]  (see "fleet" in the main help)');
      return 1;
  }
}
