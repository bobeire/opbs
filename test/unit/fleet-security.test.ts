import { afterEach, describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as https from 'https';
import * as os from 'os';
import * as path from 'path';
import {
  startFleetServer,
  loadOrCreateToken,
  loadOrCreateAdminToken,
  FLEET_LOCK_FILENAME,
  inspectFleetDataDir,
  FleetServer
} from '../../src/main/fleet/server';
import { sendCheckin, pushPolicy, pullPolicies, enqueueAction, claimActions, fetchActionQueue } from '../../src/main/fleet/client';
import {
  FLEET_SCHEMA_VERSION,
  FleetCheckin,
  FleetDestinationReport
} from '../../src/main/fleet/schema';

function destination(): FleetDestinationReport {
  return {
    directory: 'D:\\backups',
    exists: true,
    imageCount: 1,
    chainCount: 1,
    completeChains: 1,
    brokenChains: 0,
    unparseableImages: 0,
    lastBackupAt: Date.now() - 60_000,
    lastBackupImage: 'D:\\backups\\pc.opbs',
    lastBackupBytes: 4096,
    lastBackupIncremental: false,
    anomalyOk: true,
    criticalAnomalies: 0,
    warningAnomalies: 0,
    drillTotal: 0,
    drillFailed: 0,
    drillLastAt: null,
    drillLastOk: null
  };
}

function makeCheckin(machineId = 'machine-1'): FleetCheckin {
  return {
    schema: FLEET_SCHEMA_VERSION,
    machineId,
    hostname: 'PC-1',
    os: { platform: 'win32', release: '10.0.26100', arch: 'x64' },
    appVersion: '1.16.9',
    sentAt: Date.now(),
    destinations: [destination()],
    media: []
  };
}

function httpsRequest(
  url: string,
  opts: { method?: string; headers?: Record<string, string>; body?: string } = {}
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = https.request(
      url,
      {
        method: opts.method ?? 'GET',
        headers: opts.headers,
        rejectUnauthorized: false
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () =>
          resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf-8') })
        );
      }
    );
    req.on('error', reject);
    if (opts.body !== undefined) req.write(opts.body);
    req.end();
  });
}

describe('fleet server security and operations baseline', () => {
  const dataDirs: string[] = [];
  const servers: FleetServer[] = [];

  function tempDir(prefix = 'opbs-fleet-sec-'): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
    dataDirs.push(dir);
    return dir;
  }

  async function start(overrides: Parameters<typeof startFleetServer>[0]): Promise<FleetServer> {
    const server = await startFleetServer(overrides);
    servers.push(server);
    return server;
  }

  afterEach(async () => {
    await Promise.all(servers.splice(0).map((server) => server.close().catch(() => undefined)));
    for (const dir of dataDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('separates the machine token from the admin token for policy and action admin routes', async () => {
    const dataDir = tempDir();
    const server = await start({
      dataDir,
      port: 0,
      token: 'machine-secret',
      adminToken: 'admin-secret'
    });
    expect(server.token).toBe('machine-secret');
    expect(server.adminToken).toBe('admin-secret');

    // Check-in accepts only the machine token.
    expect((await sendCheckin(makeCheckin(), { server: server.url, token: 'machine-secret' })).ok).toBe(true);
    expect((await sendCheckin(makeCheckin('machine-2'), { server: server.url, token: 'admin-secret' })).ok).toBe(false);

    // Policy publish requires the admin token; machines can still pull policies.
    await expect(
      pushPolicy({ server: server.url, token: 'machine-secret' }, 'nightly.json', { kind: 'backup' })
    ).rejects.toThrow(/401/);
    await expect(
      pushPolicy({ server: server.url, token: 'admin-secret' }, 'nightly.json', { kind: 'backup' })
    ).resolves.toEqual({ ok: true, name: 'nightly.json' });
    expect((await pullPolicies({ server: server.url, token: 'machine-secret' })).policies).toHaveLength(1);
    expect((await pullPolicies({ server: server.url, token: 'admin-secret' })).policies).toHaveLength(1);
    const noToken = await fetch(`${server.url}/api/policy`);
    expect(noToken.status).toBe(401);

    // Action enqueue/list are admin-only; claiming uses the machine token.
    await expect(
      enqueueAction(
        { server: server.url, token: 'machine-secret' },
        { action: 'verify', machineId: 'machine-1', dir: 'D:\\OPBS' }
      )
    ).rejects.toThrow(/401/);
    const queued = await enqueueAction(
      { server: server.url, token: 'admin-secret' },
      { action: 'verify', machineId: 'machine-1', dir: 'D:\\OPBS' }
    );
    expect(queued.queued).toHaveLength(1);
    await expect(
      fetchActionQueue({ server: server.url, token: 'machine-secret' })
    ).rejects.toThrow(/401/);
    expect((await fetchActionQueue({ server: server.url, token: 'admin-secret' })).queue).toHaveLength(1);
    await expect(
      claimActions({ server: server.url, token: 'admin-secret' }, 'machine-1')
    ).rejects.toThrow(/401/);
    expect((await claimActions({ server: server.url, token: 'machine-secret' }, 'machine-1'))).toHaveLength(1);
  });

  it('keeps adminToken equal to token when no separate admin token is configured', async () => {
    const server = await start({ dataDir: tempDir(), port: 0, token: 'legacy-token' });
    expect(server.token).toBe('legacy-token');
    expect(server.adminToken).toBe('legacy-token');
  });

  it('generates and reuses distinct machine and admin token files', () => {
    const dataDir = tempDir();
    const machine = loadOrCreateToken(dataDir);
    const admin = loadOrCreateAdminToken(dataDir);
    expect(machine).not.toBe(admin);
    expect(fs.existsSync(path.join(dataDir, 'server-token.txt'))).toBe(true);
    expect(fs.existsSync(path.join(dataDir, 'admin-token.txt'))).toBe(true);
    expect(loadOrCreateToken(dataDir)).toBe(machine);
    expect(loadOrCreateAdminToken(dataDir)).toBe(admin);
    expect(loadOrCreateAdminToken(dataDir, 'explicit-admin')).toBe('explicit-admin');
  });

  it('locks a data directory to one server at a time and reclaims dead locks', async () => {
    const dataDir = tempDir();
    const first = await start({ dataDir, port: 0 });
    expect(fs.existsSync(path.join(dataDir, FLEET_LOCK_FILENAME))).toBe(true);

    await expect(startFleetServer({ dataDir, port: 0 })).rejects.toThrow(/already using|lock/i);
    expect(fs.existsSync(path.join(dataDir, FLEET_LOCK_FILENAME))).toBe(true);

    await first.close();
    servers.splice(servers.indexOf(first), 1);
    expect(fs.existsSync(path.join(dataDir, FLEET_LOCK_FILENAME))).toBe(false);

    const second = await start({ dataDir, port: 0 });
    await second.close();
    servers.splice(servers.indexOf(second), 1);

    // A lock left behind by a dead process is reclaimed.
    fs.writeFileSync(
      path.join(dataDir, FLEET_LOCK_FILENAME),
      JSON.stringify({ pid: 2_000_000_000, startedAt: Date.now() })
    );
    const reclaimed = await start({ dataDir, port: 0 });
    expect(reclaimed.url).toMatch(/^http:\/\//);
  });

  it('reports data-directory diagnostics for fleet inspect', async () => {
    const dataDir = tempDir();
    const adminToken = loadOrCreateAdminToken(dataDir);
    const server = await start({ dataDir, port: 0, adminToken });
    await sendCheckin(makeCheckin(), { server: server.url, token: server.token });
    await pushPolicy({ server: server.url, token: server.adminToken }, 'nightly.json', { kind: 'backup' });
    await enqueueAction(
      { server: server.url, token: server.adminToken },
      { action: 'verify', machineId: 'machine-1', dir: 'D:\\OPBS' }
    );

    const live = inspectFleetDataDir(dataDir);
    expect(live).toMatchObject({
      machines: 1,
      machineShardFiles: 1,
      policyFiles: 1,
      queuedActions: 1,
      snapshot: null,
      tokens: { machine: true, admin: true }
    });
    expect(live.machineBytes).toBeGreaterThan(0);
    expect(live.policyBytes).toBeGreaterThan(0);
    expect(live.lock?.pid).toBe(process.pid);

    await server.close();
    servers.splice(servers.indexOf(server), 1);
    const stopped = inspectFleetDataDir(dataDir);
    expect(stopped.lock).toBeNull();
    expect(stopped.snapshot?.bytes).toBeGreaterThan(0);
  });

  it('serves HTTPS directly when TLS cert/key are provided', async () => {
    const cert = fs.readFileSync(path.resolve('test', 'fixtures', 'fleet-test-cert.pem'));
    const key = fs.readFileSync(path.resolve('test', 'fixtures', 'fleet-test-key.pem'));
    const server = await start({ dataDir: tempDir(), port: 0, token: 'tls-token', tls: { cert, key } });
    expect(server.url).toMatch(/^https:\/\//);

    const health = await httpsRequest(`${server.url}/health`);
    expect(health.status).toBe(200);
    expect(health.body).toBe('ok\n');

    const checkin = await httpsRequest(`${server.url}/api/checkin`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer tls-token' },
      body: JSON.stringify(makeCheckin())
    });
    expect(checkin.status).toBe(200);
    expect(JSON.parse(checkin.body)).toMatchObject({ ok: true });
  });
});
