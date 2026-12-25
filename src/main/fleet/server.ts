/**
 * Fleet server: a dependency-free node:http service that accepts
 * token-authenticated check-ins, keeps the newest document per machine on
 * disk, and serves the aggregated fleet as JSON plus the HTML dashboard.
 *
 * Storage is one JSON file per machine under `machines/<hash>.json`, written
 * with a synchronous atomic rename. A check-in therefore writes only that
 * machine's state (O(1)), instead of rewriting one whole-fleet file - the
 * layout needed for the 50-500 machine middle target. The legacy
 * `checkins.json` file is imported on start and written back as a
 * compatibility/backup snapshot on graceful shutdown; per-machine files are
 * authoritative when both exist.
 */
import * as http from 'http';
import * as https from 'https';
import * as fs from 'fs';
import * as path from 'path';
import { createHash, randomBytes, timingSafeEqual } from 'crypto';
import { AddressInfo } from 'net';
import { FLEET_DASHBOARD_HTML } from './dashboard';
import {
  deriveMachineStatus,
  isValidPolicyName,
  validateActionRequest,
  FleetActionRequest,
  FleetCheckin,
  FleetStatus,
  validateCheckin
} from './schema';
import { evaluateAlerts, postWebhook } from './alerts';
import {
  RESTORE_ASSIGNMENT_SCHEMA_VERSION,
  findClaimableRestoreAssignment,
  findRestoreAssignment,
  isRestoreAssignmentTerminal,
  loadRestoreAssignments,
  restoreAssignmentStatus,
  saveRestoreAssignments,
  toPublicRestoreAssignment,
  validateRestoreAssignmentRequest,
  validateRestoreMachineId,
  validateRestoreReportRequest,
  type FleetRestoreAssignment
} from './restore-assignment';

export { isValidPolicyName } from './schema';

export const MAX_CHECKIN_BYTES = 256 * 1024;
/** Policy configs use the same cap as check-ins. */
export const MAX_POLICY_BYTES = MAX_CHECKIN_BYTES;
/** Default days without a backup before a machine reads as stale. */
export const DEFAULT_BACKUP_STALE_DAYS = 14;
/** Default interval for re-evaluating machines that stopped checking in. */
export const DEFAULT_ALERT_SWEEP_MS = 5 * 60_000;

export interface FleetStore {
  schema: number;
  machines: Record<string, { receivedAt: number; checkin: FleetCheckin; lastAlertedStatus?: FleetStatus }>;
}

export interface FleetTlsOptions {
  /** PEM certificate (or chain) contents. */
  cert: string | Buffer;
  /** PEM private key contents. */
  key: string | Buffer;
}

export interface FleetServerOptions {
  dataDir: string;
  host?: string;
  port?: number;
  /** Bearer token for check-ins/action claims. Generated into the data dir when absent. */
  token?: string;
  /**
   * Separate bearer token for admin routes (policy publish, action queue
   * enqueue/list). When omitted it defaults to `token` for backward
   * compatibility; `fleet serve` generates/loads `admin-token.txt` separately.
   */
  adminToken?: string;
  /** When set the server speaks HTTPS directly (otherwise use a reverse proxy for TLS). */
  tls?: FleetTlsOptions;
  staleDays?: number;
  /** Days without a backup before a machine reads as stale (0 disables, default 14). */
  backupStaleDays?: number;
  /** Set false to skip the single-server data-directory lock (tests/embedding only). */
  lock?: boolean;
  /**
   * Generic webhook (Slack/Discord/ntfy-style JSON POST) that receives an
   * alert whenever a machine becomes critical or stale — or recovers.
   */
  webhook?: string;
  /** How often machines are re-evaluated without a fresh check-in (default 5 min, 0 disables). */
  alertSweepMs?: number;
  /** Per-delivery webhook timeout (default 5 s). */
  webhookTimeoutMs?: number;
  log?: (line: string) => void;
}

export interface FleetServer {
  url: string;
  host: string;
  port: number;
  token: string;
  /** Admin token for policy publish/action queue (equals `token` when not separated). */
  adminToken: string;
  /** Evaluate alert transitions now (also runs on every check-in and the sweep timer). */
  runAlerts(): Promise<void>;
  close(): Promise<void>;
}

function storePath(dataDir: string): string {
  return path.join(dataDir, 'checkins.json');
}

/** Per-machine state directory ("machines/<hash>.json"), authoritative live store. */
export const MACHINES_DIRNAME = 'machines';

export function machinesDir(dataDir: string): string {
  return path.join(dataDir, MACHINES_DIRNAME);
}

/**
 * Path of one machine's authoritative state file. The key is a fixed-length
 * SHA-256 prefix so user-supplied machineIds (which may contain path
 * separators or Windows-reserved names) can never escape the directory.
 */
export function machineStatePath(dataDir: string, machineId: string): string {
  const digest = createHash('sha256').update(machineId).digest('hex').slice(0, 32);
  return path.join(machinesDir(dataDir), `${digest}.json`);
}

function tokenFile(dataDir: string, name: 'server-token.txt' | 'admin-token.txt'): string {
  return path.join(dataDir, name);
}

export const FLEET_LOCK_FILENAME = 'server.lock';

function lockFilePath(dataDir: string): string {
  return path.join(dataDir, FLEET_LOCK_FILENAME);
}

function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/**
 * Single-server guard for one data directory: two `fleet serve` processes on
 * the same directory would race each other's per-machine files and action
 * queue. Creates `<dataDir>/server.lock` exclusively; a lock left by a dead
 * process is reclaimed. Returns a release callback (idempotent).
 */
export function acquireServerLock(dataDir: string): () => void {
  fs.mkdirSync(dataDir, { recursive: true });
  const target = lockFilePath(dataDir);
  const payload = `${JSON.stringify({ pid: process.pid, startedAt: Date.now() })}\n`;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = fs.openSync(target, 'wx', 0o600);
      try {
        fs.writeFileSync(fd, payload, 'utf-8');
      } finally {
        fs.closeSync(fd);
      }
      let released = false;
      return () => {
        if (released) return;
        released = true;
        try {
          const current = JSON.parse(fs.readFileSync(target, 'utf-8')) as { pid?: unknown };
          if (current.pid === process.pid) fs.rmSync(target, { force: true });
        } catch {
          /* already removed / unreadable */
        }
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      let existingPid: number | null = null;
      try {
        const parsed = JSON.parse(fs.readFileSync(target, 'utf-8')) as { pid?: unknown };
        if (typeof parsed.pid === 'number' && Number.isInteger(parsed.pid) && parsed.pid > 0) {
          existingPid = parsed.pid;
        }
      } catch {
        /* corrupt lock: treat as stale */
      }
      if (existingPid !== null && processAlive(existingPid)) {
        throw new Error(
          `Another fleet server is already using ${dataDir} (pid ${existingPid}). ` +
            'Stop it first or choose another data directory.',
          { cause: error }
        );
      }
      try {
        fs.rmSync(target, { force: true });
      } catch {
        /* try to create again; the next attempt reports a clear error */
      }
    }
  }
  throw new Error(`Could not acquire the fleet server lock ${target}.`);
}

export function policiesDir(dataDir: string): string {
  return path.join(dataDir, 'policies');
}

type FleetMachineEntry = FleetStore['machines'][string];

/** Shape guard for one stored machine entry (legacy snapshot or per-machine file). */
function parseStoredMachineEntry(value: unknown): FleetMachineEntry | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.receivedAt !== 'number' || !Number.isFinite(raw.receivedAt)) return null;
  const checkin = raw.checkin;
  if (!checkin || typeof checkin !== 'object' || Array.isArray(checkin)) return null;
  const machineId = (checkin as { machineId?: unknown }).machineId;
  if (typeof machineId !== 'string' || machineId.length === 0) return null;
  const entry: FleetMachineEntry = {
    receivedAt: raw.receivedAt,
    checkin: checkin as FleetCheckin
  };
  if (
    raw.lastAlertedStatus === 'ok' ||
    raw.lastAlertedStatus === 'warning' ||
    raw.lastAlertedStatus === 'critical' ||
    raw.lastAlertedStatus === 'stale'
  ) {
    entry.lastAlertedStatus = raw.lastAlertedStatus;
  }
  return entry;
}

/**
 * Load the fleet store. Legacy `checkins.json` (older server versions, or a
 * backup snapshot) is read first for migration; per-machine files under
 * `machines/` override it for the same machineId. Corrupt individual files
 * are skipped so one bad write cannot take the whole fleet down.
 */
export function loadFleetStore(dataDir: string): FleetStore {
  const machines: FleetStore['machines'] = {};

  try {
    const raw = fs.readFileSync(storePath(dataDir), 'utf-8');
    const parsed = JSON.parse(raw) as { machines?: Record<string, unknown> };
    if (parsed && typeof parsed === 'object' && parsed.machines && typeof parsed.machines === 'object' && !Array.isArray(parsed.machines)) {
      for (const value of Object.values(parsed.machines)) {
        const entry = parseStoredMachineEntry(value);
        if (entry) machines[entry.checkin.machineId] = entry;
      }
    }
  } catch {
    /* first start or corrupt/missing legacy snapshot: continue with current store */
  }

  try {
    const dir = machinesDir(dataDir);
    for (const name of fs.readdirSync(dir)) {
      if (!name.endsWith('.json')) continue;
      try {
        const parsed = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf-8'));
        const entry = parseStoredMachineEntry(parsed);
        if (entry) machines[entry.checkin.machineId] = entry;
      } catch {
        /* skip one corrupt per-machine file rather than failing the whole load */
      }
    }
  } catch {
    /* no per-machine directory yet */
  }

  return { schema: 1, machines };
}

let stateWriteSeq = 0;

function writeJsonAtomic(target: string, value: unknown, pretty = false): void {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const tmp = `${target}.${process.pid}.${++stateWriteSeq}.tmp`;
  fs.writeFileSync(tmp, pretty ? JSON.stringify(value, null, 2) : JSON.stringify(value), 'utf-8');
  fs.renameSync(tmp, target);
}

/** Write one machine's authoritative state (O(1) per check-in). */
export function saveMachineState(dataDir: string, machineId: string, entry: FleetMachineEntry): void {
  writeJsonAtomic(machineStatePath(dataDir, machineId), entry);
}

/**
 * Legacy-compatible full snapshot (`checkins.json`). Written only on graceful
 * shutdown/backup, never per check-in - importing it lets an older server or a
 * simple file backup see the whole fleet.
 */
function writeFleetSnapshot(dataDir: string, store: FleetStore): void {
  writeJsonAtomic(storePath(dataDir), store, true);
}

export interface FleetDataInspection {
  dataDir: string;
  machines: number;
  machineShardFiles: number;
  machineBytes: number;
  policyFiles: number;
  policyBytes: number;
  queuedActions: number;
  restoreAssignments: number;
  activeRestoreAssignments: number;
  snapshot: { path: string; bytes: number; updatedAt: number } | null;
  lock: { pid: number | null; startedAt: number | null } | null;
  tokens: { machine: boolean; admin: boolean };
}

/** Read-only operator diagnostics for a fleet data directory (`fleet inspect`). */
export function inspectFleetDataDir(dataDir: string): FleetDataInspection {
  const store = loadFleetStore(dataDir);
  let machineShardFiles = 0;
  let machineBytes = 0;
  try {
    for (const name of fs.readdirSync(machinesDir(dataDir))) {
      if (!name.endsWith('.json')) continue;
      machineShardFiles++;
      try {
        machineBytes += fs.statSync(path.join(machinesDir(dataDir), name)).size;
      } catch {
        /* disappeared between readdir and stat */
      }
    }
  } catch {
    /* no shards yet */
  }
  let policyFiles = 0;
  let policyBytes = 0;
  try {
    for (const name of fs.readdirSync(policiesDir(dataDir))) {
      if (!name.endsWith('.json')) continue;
      policyFiles++;
      try {
        policyBytes += fs.statSync(path.join(policiesDir(dataDir), name)).size;
      } catch {
        /* disappeared between readdir and stat */
      }
    }
  } catch {
    /* no policies yet */
  }
  let snapshot: FleetDataInspection['snapshot'] = null;
  try {
    const st = fs.statSync(storePath(dataDir));
    snapshot = { path: storePath(dataDir), bytes: st.size, updatedAt: st.mtimeMs };
  } catch {
    /* no legacy snapshot yet */
  }
  let lock: FleetDataInspection['lock'] = null;
  try {
    const parsed = JSON.parse(fs.readFileSync(lockFilePath(dataDir), 'utf-8')) as {
      pid?: unknown;
      startedAt?: unknown;
    };
    lock = {
      pid: typeof parsed.pid === 'number' ? parsed.pid : null,
      startedAt: typeof parsed.startedAt === 'number' ? parsed.startedAt : null
    };
  } catch {
    /* no lock file */
  }
  const restoreAssignments = loadRestoreAssignments(dataDir);
  return {
    dataDir,
    machines: Object.keys(store.machines).length,
    machineShardFiles,
    machineBytes,
    policyFiles,
    policyBytes,
    queuedActions: loadActionStore(dataDir).queue.length,
    restoreAssignments: restoreAssignments.length,
    activeRestoreAssignments: restoreAssignments.filter(
      (assignment) => !isRestoreAssignmentTerminal(assignment)
    ).length,
    snapshot,
    lock,
    tokens: {
      machine: fs.existsSync(tokenFile(dataDir, 'server-token.txt')),
      admin: fs.existsSync(tokenFile(dataDir, 'admin-token.txt'))
    }
  };
}

function loadOrCreateTokenFile(
  dataDir: string,
  name: 'server-token.txt' | 'admin-token.txt',
  provided?: string
): string {
  if (provided && provided.length > 0) return provided;
  const target = tokenFile(dataDir, name);
  try {
    const existing = fs.readFileSync(target, 'utf-8').trim();
    if (existing) return existing;
  } catch {
    /* generate below */
  }
  const token = randomBytes(24).toString('base64url');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(target, `${token}\n`, { encoding: 'utf-8', mode: 0o600 });
  return token;
}

/** Machine (agent) token for check-ins, policy pulls and action claims. */
export function loadOrCreateToken(dataDir: string, provided?: string): string {
  return loadOrCreateTokenFile(dataDir, 'server-token.txt', provided);
}

/** Admin token for policy publishing and the action admin queue. */
export function loadOrCreateAdminToken(dataDir: string, provided?: string): string {
  return loadOrCreateTokenFile(dataDir, 'admin-token.txt', provided);
}

function tokenMatches(expected: string, presented: string | undefined): boolean {
  if (!presented) return false;
  // Compare digests so unequal lengths never leak through timingSafeEqual.
  const a = createHash('sha256').update(expected).digest();
  const b = createHash('sha256').update(presented).digest();
  return timingSafeEqual(a, b);
}

/** Returns true when the request carries one of the accepted bearer tokens; replies 401 otherwise. */
function requireAnyToken(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  expected: readonly string[]
): boolean {
  const presented = bearerToken(req);
  if (expected.some((candidate) => tokenMatches(candidate, presented))) return true;
  sendJson(res, 401, { error: 'missing or invalid bearer token' });
  return false;
}

function requireToken(req: http.IncomingMessage, res: http.ServerResponse, expected: string): boolean {
  return requireAnyToken(req, res, [expected]);
}

type JsonBodyResult = { ok: true; value: unknown } | { ok: false; status: number; error: string };

async function readJsonBody(req: http.IncomingMessage, maxBytes: number): Promise<JsonBodyResult> {
  let body: { overflow: boolean; buffer: Buffer | null };
  try {
    body = await readBody(req, maxBytes);
  } catch (error) {
    return { ok: false, status: 413, error: error instanceof Error ? error.message : 'body too large' };
  }
  if (body.overflow) {
    return { ok: false, status: 413, error: `body exceeds ${maxBytes} bytes` };
  }
  if (!body.buffer || body.buffer.length === 0) {
    return { ok: false, status: 400, error: 'empty body' };
  }
  try {
    return { ok: true, value: JSON.parse(body.buffer.toString('utf-8')) };
  } catch {
    return { ok: false, status: 400, error: 'body is not valid JSON' };
  }
}

function bearerToken(req: http.IncomingMessage): string | undefined {
  const header = req.headers.authorization;
  if (header && header.toLowerCase().startsWith('bearer ')) {
    return header.slice(7).trim();
  }
  const custom = req.headers['x-opbs-token'];
  if (typeof custom === 'string') return custom;
  return undefined;
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(payload);
}

/**
 * Reads the request body with a hard size cap. On overflow the rest of the
 * upload is drained (not buffered) so the client receives a clean 413 instead
 * of a reset connection; only a body beyond `hardLimit` is cut off.
 */
function readBody(
  req: http.IncomingMessage,
  limit: number,
  hardLimit = limit * 16
): Promise<{ overflow: boolean; buffer: Buffer | null }> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let overflow = false;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > hardLimit) {
        reject(new Error(`body exceeds ${hardLimit} bytes`));
        req.destroy();
        return;
      }
      if (overflow) return;
      if (size > limit) {
        overflow = true;
        chunks.length = 0;
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve({ overflow, buffer: overflow ? null : Buffer.concat(chunks) }));
    req.on('error', reject);
  });
}

export interface FleetMachineView {
  machineId: string;
  hostname: string;
  groups: string[];
  receivedAt: number;
  status: FleetStatus;
  reasons: string[];
  checkin: FleetCheckin;
}

export interface FleetGroupSummary {
  ok: number;
  warning: number;
  critical: number;
  stale: number;
}

export interface FleetAggregate {
  generatedAt: number;
  staleDays: number;
  /** null when backup staleness checking is disabled. */
  backupStaleDays: number | null;
  machineCount: number;
  summary: { ok: number; warning: number; critical: number; stale: number };
  /** Per-group status counts (a machine in several groups counts in each). */
  groupSummary: Record<string, FleetGroupSummary>;
  machines: FleetMachineView[];
}

export function aggregateFleet(
  store: FleetStore,
  opts: { staleDays: number; backupStaleDays?: number; now?: number }
): FleetAggregate {
  const now = opts.now ?? Date.now();
  const summary = { ok: 0, warning: 0, critical: 0, stale: 0 };
  const groupSummary: Record<string, FleetGroupSummary> = {};
  const machines: FleetMachineView[] = [];
  for (const [machineId, entry] of Object.entries(store.machines)) {
    const { status, reasons } = deriveMachineStatus(entry.checkin, {
      receivedAt: entry.receivedAt,
      now,
      staleDays: opts.staleDays,
      backupStaleDays: opts.backupStaleDays
    });
    summary[status]++;
    const groups = [...new Set(Array.isArray(entry.checkin.groups) ? entry.checkin.groups : [])];
    for (const group of groups) {
      const counts = groupSummary[group] ?? (groupSummary[group] = { ok: 0, warning: 0, critical: 0, stale: 0 });
      counts[status]++;
    }
    machines.push({
      machineId,
      hostname: entry.checkin.hostname,
      groups,
      receivedAt: entry.receivedAt,
      status,
      reasons,
      checkin: entry.checkin
    });
  }
  const order: Record<FleetStatus, number> = { critical: 0, stale: 1, warning: 2, ok: 3 };
  machines.sort((a, b) => order[a.status] - order[b.status] || a.hostname.localeCompare(b.hostname));
  return {
    generatedAt: now,
    staleDays: opts.staleDays,
    backupStaleDays: opts.backupStaleDays && opts.backupStaleDays > 0 ? opts.backupStaleDays : null,
    machineCount: machines.length,
    summary,
    groupSummary,
    machines
  };
}

export interface FleetPolicyList {
  policies: Array<{ name: string; config: unknown }>;
  invalid: Array<{ name: string; error: string }>;
}

/** Policies are plain job-config JSON files dropped into <dataDir>/policies/. */
export function listPolicies(dataDir: string): FleetPolicyList {
  const result: FleetPolicyList = { policies: [], invalid: [] };
  let entries: string[];
  try {
    entries = fs.readdirSync(policiesDir(dataDir));
  } catch {
    return result;
  }
  for (const name of entries.sort()) {
    if (!name.endsWith('.json') || !isValidPolicyName(name)) continue;
    try {
      const config = JSON.parse(fs.readFileSync(path.join(policiesDir(dataDir), name), 'utf-8'));
      result.policies.push({ name, config });
    } catch (error) {
      result.invalid.push({ name, error: error instanceof Error ? error.message : String(error) });
    }
  }
  return result;
}

interface ActionStore {
  schema: number;
  queue: FleetActionRequest[];
}

function actionsPath(dataDir: string): string {
  return path.join(dataDir, 'actions.json');
}

export function loadActionStore(dataDir: string): ActionStore {
  try {
    const raw = fs.readFileSync(actionsPath(dataDir), 'utf-8');
    const parsed = JSON.parse(raw) as ActionStore;
    if (parsed && typeof parsed === 'object' && Array.isArray(parsed.queue)) {
      return { schema: 1, queue: parsed.queue };
    }
  } catch {
    /* no queue yet */
  }
  return { schema: 1, queue: [] };
}

function saveActionStore(dataDir: string, actionStore: ActionStore): void {
  const target = actionsPath(dataDir);
  const tmp = `${target}.tmp`;
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(tmp, JSON.stringify(actionStore, null, 2), 'utf-8');
  fs.renameSync(tmp, target);
}

export async function startFleetServer(opts: FleetServerOptions): Promise<FleetServer> {
  const host = opts.host ?? '127.0.0.1';
  const port = opts.port ?? 8787;
  const staleDays = opts.staleDays ?? 7;
  const backupStaleDays = opts.backupStaleDays ?? DEFAULT_BACKUP_STALE_DAYS;
  const webhookTimeoutMs = opts.webhookTimeoutMs ?? 5_000;
  const log = opts.log ?? (() => undefined);
  const releaseLock = opts.lock === false ? (() => undefined) : acquireServerLock(opts.dataDir);
  let token: string;
  let adminToken: string;
  let store: FleetStore;
  try {
    token = loadOrCreateToken(opts.dataDir, opts.token);
    adminToken =
      typeof opts.adminToken === 'string' && opts.adminToken.length > 0 ? opts.adminToken : token;
    store = loadFleetStore(opts.dataDir);
  } catch (error) {
    releaseLock();
    throw error;
  }
  let fleetUrl = '';
  let alerting = false;

  /**
   * Evaluate alert transitions for every machine and deliver them. The sweep
   * and public entry pass `reload: true` so time-based staleness and external
   * legacy-snapshot edits are picked up from disk; the check-in path uses the
   * in-memory store since it just wrote the machine's state file itself. Only
   * advances `lastAlertedStatus` after a successful POST so failed deliveries
   * retry on the next cycle, and writes just that machine's file. Re-entrancy
   * is guarded: the sweep and a burst of check-ins never deliver two alerts at
   * once.
   */
  async function runAlerts(reload: boolean): Promise<void> {
    if (!opts.webhook || alerting) return;
    alerting = true;
    try {
      const working = reload ? loadFleetStore(opts.dataDir) : store;
      const candidates = evaluateAlerts(working, { staleDays, backupStaleDays, fleetUrl });
      for (const alert of candidates) {
        const delivered = await postWebhook(opts.webhook, alert.payload, { timeoutMs: webhookTimeoutMs });
        if (!delivered) {
          log(`alert delivery failed (${alert.kind}: ${alert.hostname}) - will retry`);
          continue;
        }
        // Prefer the live entry: a check-in can arrive while the webhook POST
        // is in flight and must not be overwritten by the older sweep snapshot.
        const entry = store.machines[alert.machineId] ?? working.machines[alert.machineId];
        if (entry) {
          entry.lastAlertedStatus = alert.status;
          if (!store.machines[alert.machineId]) store.machines[alert.machineId] = entry;
          try {
            saveMachineState(opts.dataDir, alert.machineId, store.machines[alert.machineId]);
          } catch (error) {
            log(
              `alert state save failed for ${alert.hostname} (${alert.machineId}): ` +
                `${error instanceof Error ? error.message : String(error)}`
            );
          }
        }
        log(`alert ${alert.kind}: ${alert.hostname} (${alert.machineId})`);
      }
    } finally {
      alerting = false;
    }
  }

  const sweepMs = opts.alertSweepMs ?? DEFAULT_ALERT_SWEEP_MS;
  const sweep = opts.webhook && sweepMs > 0 ? setInterval(() => void runAlerts(true), sweepMs) : undefined;
  sweep?.unref();

  const onRequest = (req: http.IncomingMessage, res: http.ServerResponse): void => {
    void handle(req, res).catch((error) => {
      if (!res.headersSent) {
        sendJson(res, 500, { error: error instanceof Error ? error.message : String(error) });
      } else {
        res.end();
      }
    });
  };
  let server: http.Server;
  try {
    server = opts.tls
      ? (https.createServer({ cert: opts.tls.cert, key: opts.tls.key }, onRequest) as unknown as http.Server)
      : http.createServer(onRequest);
  } catch (error) {
    releaseLock();
    throw error;
  }

  async function handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://fleet.local');
    const route = `${req.method ?? 'GET'} ${url.pathname}`;

    if (route === 'POST /api/checkin') {
      if (!requireToken(req, res, token)) return;
      const body = await readJsonBody(req, MAX_CHECKIN_BYTES);
      if (!body.ok) {
        sendJson(res, body.status, { error: body.error });
        return;
      }
      const validation = validateCheckin(body.value);
      if (!validation.ok) {
        sendJson(res, 400, { error: validation.error });
        return;
      }
      const receivedAt = Date.now();
      const machineId = validation.checkin.machineId;
      const previous = store.machines[machineId];
      const entry: FleetStore['machines'][string] = {
        receivedAt,
        checkin: validation.checkin,
        // Carry the alert marker across the overwrite so an unchanged bad
        // status does not re-alert on every check-in.
        ...(previous?.lastAlertedStatus ? { lastAlertedStatus: previous.lastAlertedStatus } : {})
      };
      // Persist only this machine's state (O(1)); the legacy full snapshot is
      // written on graceful shutdown, not on every check-in.
      saveMachineState(opts.dataDir, machineId, entry);
      store.machines[machineId] = entry;
      log(
        `check-in: ${validation.checkin.hostname} (${machineId}) - ` +
          `${validation.checkin.destinations.length} destination(s), ${validation.checkin.media.length} disk(s)`
      );
      await runAlerts(false);
      sendJson(res, 200, { ok: true, receivedAt });
      return;
    }

    if (route === 'GET /api/fleet') {
      sendJson(res, 200, aggregateFleet(store, { staleDays, backupStaleDays }));
      return;
    }

    if (route === 'GET /api/policy') {
      // Agents pull policies with the machine token; admins may inspect with either.
      if (!requireAnyToken(req, res, [token, adminToken])) return;
      sendJson(res, 200, listPolicies(opts.dataDir));
      return;
    }

    if ((req.method === 'PUT' || req.method === 'POST') && url.pathname.startsWith('/api/policy/')) {
      if (!requireToken(req, res, adminToken)) return;
      const name = url.pathname.slice('/api/policy/'.length);
      if (!isValidPolicyName(name)) {
        sendJson(res, 400, { error: `invalid policy name "${name}" (expected <name>.json)` });
        return;
      }
      const body = await readJsonBody(req, MAX_POLICY_BYTES);
      if (!body.ok) {
        sendJson(res, body.status, { error: body.error });
        return;
      }
      const dir = policiesDir(opts.dataDir);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, name), `${JSON.stringify(body.value, null, 2)}\n`, 'utf-8');
      log(`policy stored: ${name}`);
      sendJson(res, 200, { ok: true, name });
      return;
    }

    if (route === 'POST /api/action') {
      if (!requireToken(req, res, adminToken)) return;
      const body = await readJsonBody(req, MAX_CHECKIN_BYTES);
      if (!body.ok) {
        sendJson(res, body.status, { error: body.error });
        return;
      }
      const validation = validateActionRequest(body.value);
      if (!validation.ok) {
        sendJson(res, 400, { error: validation.error });
        return;
      }
      const { request } = validation;
      let targets: string[];
      if (request.machineId === '*') {
        targets = Object.keys(store.machines);
        if (targets.length === 0) {
          sendJson(res, 400, { error: 'cannot broadcast: no machines have checked in yet' });
          return;
        }
      } else {
        targets = [request.machineId];
      }
      const actionStore = loadActionStore(opts.dataDir);
      const id = randomBytes(8).toString('hex');
      const issuedAt = Date.now();
      const queued = targets.map((machineId) => {
        const entry: FleetActionRequest = { id, machineId, action: request.action, dir: request.dir, issuedAt };
        if (request.scope) entry.scope = request.scope;
        actionStore.queue.push(entry);
        return { id, machineId };
      });
      saveActionStore(opts.dataDir, actionStore);
      log(`action queued: ${request.action} → ${targets.join(', ')}`);
      sendJson(res, 200, { action: request.action, queued });
      return;
    }

    if (route === 'GET /api/action') {
      if (!requireToken(req, res, adminToken)) return;
      sendJson(res, 200, { queue: loadActionStore(opts.dataDir).queue });
      return;
    }

    if (req.method === 'POST' && url.pathname.startsWith('/api/actions/') && url.pathname.endsWith('/claim')) {
      if (!requireToken(req, res, token)) return;
      let machineId: string;
      try {
        machineId = decodeURIComponent(url.pathname.slice('/api/actions/'.length, -'/claim'.length));
      } catch {
        sendJson(res, 400, { error: 'malformed machineId' });
        return;
      }
      if (!machineId) {
        sendJson(res, 400, { error: 'machineId is missing' });
        return;
      }
      // Read-pop-save with no awaits in between: a machine never double-claims.
      const actionStore = loadActionStore(opts.dataDir);
      const actions = actionStore.queue.filter((a) => a.machineId === machineId);
      if (actions.length > 0) {
        actionStore.queue = actionStore.queue.filter((a) => a.machineId !== machineId);
        saveActionStore(opts.dataDir, actionStore);
        log(`action claimed by ${machineId}: ${actions.map((a) => a.action).join(', ')}`);
      }
      sendJson(res, 200, { actions });
      return;
    }

    if (route === 'GET /api/restore/next') {
      if (!requireToken(req, res, token)) return;
      const machineId = (url.searchParams.get('machineId') ?? '').trim();
      const problem = validateRestoreMachineId(machineId);
      if (problem) {
        sendJson(res, 400, { error: problem });
        return;
      }
      const now = Date.now();
      const assignment = findClaimableRestoreAssignment(
        loadRestoreAssignments(opts.dataDir),
        machineId,
        now
      );
      sendJson(res, 200, {
        assignment: assignment
          ? { ...assignment, status: restoreAssignmentStatus(assignment, now) }
          : null
      });
      return;
    }

    if (route === 'POST /api/restore/claim') {
      if (!requireToken(req, res, token)) return;
      const body = await readJsonBody(req, MAX_CHECKIN_BYTES);
      if (!body.ok) {
        sendJson(res, body.status, { error: body.error });
        return;
      }
      const raw =
        body.value && typeof body.value === 'object' && !Array.isArray(body.value)
          ? (body.value as { machineId?: unknown })
          : {};
      const machineId = typeof raw.machineId === 'string' ? raw.machineId.trim() : '';
      const problem = validateRestoreMachineId(machineId);
      if (problem) {
        sendJson(res, 400, { error: problem });
        return;
      }
      const now = Date.now();
      // Read-claim-save with no awaits between: two boot sessions cannot both claim.
      const assignments = loadRestoreAssignments(opts.dataDir);
      const assignment = findClaimableRestoreAssignment(assignments, machineId, now);
      if (!assignment) {
        sendJson(res, 409, { error: 'no approved restore assignment is active for this machine' });
        return;
      }
      assignment.claimedAt = now;
      assignment.claimCount = (assignment.claimCount ?? 0) + 1;
      saveRestoreAssignments(opts.dataDir, assignments);
      log(`restore assignment claimed: ${assignment.id} by ${machineId}`);
      sendJson(res, 200, { assignment: { ...assignment, status: restoreAssignmentStatus(assignment, now) } });
      return;
    }

    if (route === 'POST /api/restore/report') {
      if (!requireToken(req, res, token)) return;
      const body = await readJsonBody(req, MAX_CHECKIN_BYTES);
      if (!body.ok) {
        sendJson(res, body.status, { error: body.error });
        return;
      }
      const validation = validateRestoreReportRequest(body.value);
      if (!validation.ok) {
        sendJson(res, 400, { error: validation.error });
        return;
      }
      const report = validation.request;
      const now = Date.now();
      const assignments = loadRestoreAssignments(opts.dataDir);
      const assignment = findRestoreAssignment(assignments, report.id);
      if (!assignment) {
        sendJson(res, 404, { error: `restore assignment ${report.id} was not found` });
        return;
      }
      if (assignment.machineId !== report.machineId) {
        sendJson(res, 403, { error: 'restore assignment belongs to another machine' });
        return;
      }
      const status = restoreAssignmentStatus(assignment, now);
      if (status === 'completed' || status === 'failed' || status === 'revoked') {
        sendJson(res, 409, { error: `restore assignment is already ${status}` });
        return;
      }
      if (assignment.claimedAt == null) {
        sendJson(res, 409, { error: 'restore assignment has not been claimed' });
        return;
      }
      assignment.result = {
        ok: report.ok,
        ...(report.error !== undefined ? { error: report.error } : {}),
        ...(report.bytesWritten !== undefined ? { bytesWritten: report.bytesWritten } : {}),
        ...(report.targetsRestored !== undefined ? { targetsRestored: report.targetsRestored } : {}),
        reportedAt: now
      };
      if (report.ok) assignment.completedAt = now;
      else assignment.failedAt = now;
      saveRestoreAssignments(opts.dataDir, assignments);
      log(
        `restore assignment ${report.ok ? 'completed' : 'failed'}: ${assignment.id} on ${report.machineId}` +
          (report.error ? ` (${report.error})` : '')
      );
      sendJson(res, 200, { ok: true, id: assignment.id, status: report.ok ? 'completed' : 'failed' });
      return;
    }

    if (route === 'GET /api/restore') {
      if (!requireToken(req, res, adminToken)) return;
      const now = Date.now();
      const assignments = loadRestoreAssignments(opts.dataDir)
        .slice()
        .sort((a, b) => b.createdAt - a.createdAt)
        .map((assignment) => toPublicRestoreAssignment(assignment, now));
      sendJson(res, 200, { assignments });
      return;
    }

    if (route === 'POST /api/restore') {
      if (!requireToken(req, res, adminToken)) return;
      const body = await readJsonBody(req, MAX_CHECKIN_BYTES);
      if (!body.ok) {
        sendJson(res, body.status, { error: body.error });
        return;
      }
      const validation = validateRestoreAssignmentRequest(body.value);
      if (!validation.ok) {
        sendJson(res, 400, { error: validation.error });
        return;
      }
      const request = validation.request;
      const now = Date.now();
      const expiresAt = now + Math.round(request.expiresInHours * 3_600_000);
      if (!(expiresAt > now)) {
        sendJson(res, 400, { error: 'expiresInHours is too small to produce a future expiry' });
        return;
      }
      const assignments = loadRestoreAssignments(opts.dataDir);
      const active = assignments.find(
        (assignment) => assignment.machineId === request.machineId && !isRestoreAssignmentTerminal(assignment, now)
      );
      if (active) {
        sendJson(res, 409, {
          error:
            `machine ${request.machineId} already has an active restore assignment ${active.id} ` +
            `(${restoreAssignmentStatus(active, now)}); revoke it first`
        });
        return;
      }
      const assignment: FleetRestoreAssignment = {
        schema: RESTORE_ASSIGNMENT_SCHEMA_VERSION,
        id: randomBytes(8).toString('hex'),
        machineId: request.machineId,
        imagePath: request.imagePath,
        targetDiskIndex: request.targetDiskIndex,
        targetPartitions: [...request.targetPartitions],
        createdAt: now,
        approvedAt: now,
        expiresAt
      };
      if (request.passphrase !== undefined) assignment.passphrase = request.passphrase;
      if (request.verifyBeforeWrite !== undefined) assignment.verifyBeforeWrite = request.verifyBeforeWrite;
      if (request.applyDeltas !== undefined) assignment.applyDeltas = request.applyDeltas;
      if (request.targetLayout !== undefined) assignment.targetLayout = request.targetLayout;
      if (request.acknowledgeLayout !== undefined) assignment.acknowledgeLayout = request.acknowledgeLayout;
      if (request.acknowledgeSameDisk !== undefined) assignment.acknowledgeSameDisk = request.acknowledgeSameDisk;
      if (request.tableScheme !== undefined) assignment.tableScheme = request.tableScheme;
      if (request.writePartitionTable !== undefined) assignment.writePartitionTable = request.writePartitionTable;
      if (request.clearFreeSpace !== undefined) assignment.clearFreeSpace = request.clearFreeSpace;
      assignments.push(assignment);
      saveRestoreAssignments(opts.dataDir, assignments);
      log(
        `restore assignment created: ${assignment.id} -> ${assignment.machineId} ` +
          `(disk ${assignment.targetDiskIndex}, partitions ${assignment.targetPartitions.join(',')}, ` +
          `expires ${new Date(assignment.expiresAt).toISOString()})`
      );
      sendJson(res, 200, { ok: true, assignment: toPublicRestoreAssignment(assignment, now) });
      return;
    }

    if (req.method === 'DELETE' && url.pathname.startsWith('/api/restore/')) {
      if (!requireToken(req, res, adminToken)) return;
      let id: string;
      try {
        id = decodeURIComponent(url.pathname.slice('/api/restore/'.length));
      } catch {
        sendJson(res, 400, { error: 'malformed restore assignment id' });
        return;
      }
      if (!id || id.includes('/')) {
        sendJson(res, 400, { error: 'malformed restore assignment id' });
        return;
      }
      const now = Date.now();
      const assignments = loadRestoreAssignments(opts.dataDir);
      const assignment = findRestoreAssignment(assignments, id);
      if (!assignment) {
        sendJson(res, 404, { error: `restore assignment ${id} was not found` });
        return;
      }
      const status = restoreAssignmentStatus(assignment, now);
      if (status === 'completed' || status === 'failed') {
        sendJson(res, 409, { error: `restore assignment is already ${status}` });
        return;
      }
      if (assignment.revokedAt == null) {
        assignment.revokedAt = now;
        saveRestoreAssignments(opts.dataDir, assignments);
        log(`restore assignment revoked: ${assignment.id} (${assignment.machineId})`);
      }
      sendJson(res, 200, { ok: true, id: assignment.id, status: 'revoked' });
      return;
    }

    if (route === 'GET /' || route === 'GET /index.html') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(FLEET_DASHBOARD_HTML);
      return;
    }

    if (route === 'GET /health') {
      res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('ok\n');
      return;
    }

    const knownPath =
      url.pathname === '/api/checkin' ||
      url.pathname === '/api/fleet' ||
      url.pathname === '/api/policy' ||
      url.pathname.startsWith('/api/policy/') ||
      url.pathname === '/api/action' ||
      url.pathname.startsWith('/api/actions/') ||
      url.pathname === '/api/restore' ||
      url.pathname === '/api/restore/next' ||
      url.pathname === '/api/restore/claim' ||
      url.pathname === '/api/restore/report' ||
      url.pathname.startsWith('/api/restore/') ||
      url.pathname === '/health' ||
      url.pathname === '/' ||
      url.pathname === '/index.html';
    sendJson(res, knownPath ? 405 : 404, { error: knownPath ? 'method not allowed' : 'not found' });
  }

  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, host, () => {
        server.removeListener('error', reject);
        resolve();
      });
    });
  } catch (error) {
    releaseLock();
    throw error;
  }

  const address = server.address() as AddressInfo;
  const displayHost = host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host;
  const url = `${opts.tls ? 'https' : 'http'}://${displayHost}:${address.port}`;
  fleetUrl = url;

  let closePromise: Promise<void> | undefined;
  const close = (): Promise<void> => {
    if (closePromise) return closePromise;
    closePromise = new Promise<void>((resolve) => {
      if (sweep) clearInterval(sweep);
      server.closeAllConnections();
      server.close(() => {
        try {
          writeFleetSnapshot(opts.dataDir, store);
        } catch (error) {
          log(`fleet snapshot failed: ${error instanceof Error ? error.message : String(error)}`);
        }
        releaseLock();
        resolve();
      });
    });
    return closePromise;
  };

  return {
    url,
    host,
    port: address.port,
    token,
    adminToken,
    runAlerts: () => runAlerts(true),
    close
  };
}
