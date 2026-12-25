import { afterEach, describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  startFleetServer,
  loadFleetStore,
  machineStatePath,
  machinesDir,
  FleetServer
} from '../../src/main/fleet/server';
import { sendCheckin, fetchFleet } from '../../src/main/fleet/client';
import {
  FLEET_SCHEMA_VERSION,
  fleetMachineId,
  FleetCheckin,
  FleetDestinationReport
} from '../../src/main/fleet/schema';

function destination(overrides: Partial<FleetDestinationReport> = {}): FleetDestinationReport {
  return {
    directory: 'D:\\backups',
    exists: true,
    imageCount: 2,
    chainCount: 1,
    completeChains: 1,
    brokenChains: 0,
    unparseableImages: 0,
    lastBackupAt: Date.now() - 60 * 60 * 1000,
    lastBackupImage: 'D:\\backups\\pc.opbs',
    lastBackupBytes: 5000,
    lastBackupIncremental: false,
    anomalyOk: true,
    criticalAnomalies: 0,
    warningAnomalies: 0,
    drillTotal: 1,
    drillFailed: 0,
    drillLastAt: Date.now() - 60 * 60 * 1000,
    drillLastOk: true,
    ...overrides
  };
}

function makeCheckin(hostname: string, overrides: Partial<FleetCheckin> = {}): FleetCheckin {
  const machineId = overrides.machineId ?? fleetMachineId(hostname, 'x64');
  return {
    schema: FLEET_SCHEMA_VERSION,
    machineId,
    hostname,
    os: { platform: 'win32', release: '10.0.26100', arch: 'x64' },
    appVersion: '1.16.9',
    sentAt: Date.now(),
    destinations: [destination()],
    media: [],
    ...overrides
  };
}

describe('fleet server storage at 50-500 machine scale', () => {
  const dataDirs: string[] = [];
  const servers: FleetServer[] = [];

  async function start(dataDir: string): Promise<FleetServer> {
    const server = await startFleetServer({ dataDir, port: 0 });
    servers.push(server);
    return server;
  }

  afterEach(async () => {
    await Promise.all(servers.splice(0).map((server) => server.close().catch(() => undefined)));
    for (const dir of dataDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('accepts 200 machine check-ins into per-machine files and persists across restart', async () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-fleet-scale-'));
    dataDirs.push(dataDir);
    const server = await start(dataDir);
    const count = 200;
    const batchSize = 50;

    const results = [];
    for (let offset = 0; offset < count; offset += batchSize) {
      const batch = Array.from({ length: Math.min(batchSize, count - offset) }, (_, i) => {
        const hostname = `PC-${String(offset + i).padStart(3, '0')}`;
        return sendCheckin(makeCheckin(hostname), { server: server.url, token: server.token });
      });
      results.push(...(await Promise.all(batch)));
    }
    const failed = results.filter((result) => !result.ok);
    expect(failed).toEqual([]);

    const files = fs.readdirSync(machinesDir(dataDir)).filter((name) => name.endsWith('.json'));
    expect(files).toHaveLength(count);
    expect(fs.readdirSync(machinesDir(dataDir)).some((name) => name.endsWith('.tmp'))).toBe(false);
    // The legacy full-fleet file is only written as a graceful-shutdown snapshot.
    expect(fs.existsSync(path.join(dataDir, 'checkins.json'))).toBe(false);

    const fleet = await fetchFleet({ server: server.url });
    expect(fleet.machineCount).toBe(count);
    expect(fleet.summary).toEqual({ ok: count, warning: 0, critical: 0, stale: 0 });
    expect(loadFleetStore(dataDir).machines).toHaveProperty(fleetMachineId('PC-199', 'x64'));

    await server.close();
    servers.splice(servers.indexOf(server), 1);
    expect(fs.existsSync(path.join(dataDir, 'checkins.json'))).toBe(true);
    expect(Object.keys(loadFleetStore(dataDir).machines)).toHaveLength(count);

    const restarted = await start(dataDir);
    expect(restarted.token).toBe(server.token);
    const afterRestart = await fetchFleet({ server: restarted.url });
    expect(afterRestart.machineCount).toBe(count);
  });

  it('hydrates legacy checkins.json and lets per-machine state override it', async () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-fleet-legacy-'));
    dataDirs.push(dataDir);
    const legacyOne = makeCheckin('LEGACY-ONE');
    const legacyTwo = makeCheckin('LEGACY-TWO');
    const override = makeCheckin('OVERRIDE-NEW', {
      machineId: legacyOne.machineId,
      appVersion: '9.9.9'
    });
    fs.writeFileSync(
      path.join(dataDir, 'checkins.json'),
      JSON.stringify(
        {
          schema: 1,
          machines: {
            [legacyOne.machineId]: { receivedAt: Date.now() - 5000, checkin: legacyOne },
            [legacyTwo.machineId]: { receivedAt: Date.now() - 5000, checkin: legacyTwo }
          }
        },
        null,
        2
      )
    );
    // Write the authoritative per-machine entry for legacyOne's machineId.
    fs.mkdirSync(machinesDir(dataDir), { recursive: true });
    fs.writeFileSync(
      machineStatePath(dataDir, legacyOne.machineId),
      JSON.stringify({ receivedAt: Date.now(), checkin: override })
    );

    const store = loadFleetStore(dataDir);
    expect(Object.keys(store.machines)).toHaveLength(2);
    expect(store.machines[legacyOne.machineId].checkin.appVersion).toBe('9.9.9');
    expect(store.machines[legacyOne.machineId].checkin.hostname).toBe('OVERRIDE-NEW');
    expect(store.machines[legacyTwo.machineId].checkin.hostname).toBe('LEGACY-TWO');

    const server = await start(dataDir);
    const fleet = await fetchFleet({ server: server.url });
    expect(fleet.machineCount).toBe(2);

    // A new check-in writes one per-machine file; the legacy file stays as it
    // was until graceful shutdown writes a fresh snapshot.
    const before = fs.readFileSync(path.join(dataDir, 'checkins.json'), 'utf-8');
    const updated = makeCheckin('LEGACY-TWO', { appVersion: '1.17.0', machineId: legacyTwo.machineId });
    expect((await sendCheckin(updated, { server: server.url, token: server.token })).ok).toBe(true);
    expect(fs.existsSync(machineStatePath(dataDir, legacyTwo.machineId))).toBe(true);
    expect(fs.readFileSync(path.join(dataDir, 'checkins.json'), 'utf-8')).toBe(before);
    await server.close();
    servers.splice(servers.indexOf(server), 1);
    const snapshot = loadFleetStore(dataDir);
    expect(snapshot.machines[legacyTwo.machineId].checkin.appVersion).toBe('1.17.0');
  });

  it(
    'accepts a 500-machine check-in run in 50-connection batches with group summaries',
    async () => {
      const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-fleet-soak-'));
      dataDirs.push(dataDir);
      const server = await start(dataDir);
      const count = 500;
      const batchSize = 50;
      const results = [];
      for (let offset = 0; offset < count; offset += batchSize) {
        const batch = Array.from({ length: Math.min(batchSize, count - offset) }, (_, i) => {
          const index = offset + i;
          const hostname = `SOAK-${String(index).padStart(3, '0')}`;
          return sendCheckin(
            makeCheckin(hostname, { groups: [`site-${Math.floor(index / 100)}`] }),
            { server: server.url, token: server.token }
          );
        });
        results.push(...(await Promise.all(batch)));
      }
      expect(results.filter((result) => !result.ok)).toEqual([]);
      const shardFiles = fs.readdirSync(machinesDir(dataDir)).filter((name) => name.endsWith('.json'));
      expect(shardFiles).toHaveLength(count);
      expect(loadFleetStore(dataDir).machines).toHaveProperty(
        fleetMachineId('SOAK-499', 'x64')
      );

      const fleet = await fetchFleet({ server: server.url });
      expect(fleet.machineCount).toBe(count);
      expect(fleet.summary).toEqual({ ok: count, warning: 0, critical: 0, stale: 0 });
      expect(fleet.groupSummary?.['site-0']).toEqual({
        ok: 100,
        warning: 0,
        critical: 0,
        stale: 0
      });
      expect(fleet.groupSummary?.['site-4'].ok).toBe(100);
      const sample = fleet.machines.find((machine) => machine.hostname === 'SOAK-250');
      expect(sample?.groups).toEqual(['site-2']);
    },
    60_000
  );

  it('keeps machineIds with path separators inside machines/ via hashed filenames', async () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-fleet-ids-'));
    dataDirs.push(dataDir);
    const server = await start(dataDir);
    const machineId = '../../escape\\machine/name';
    const result = await sendCheckin(makeCheckin('ODD-ID', { machineId }), {
      server: server.url,
      token: server.token
    });
    expect(result.ok).toBe(true);

    const statePath = machineStatePath(dataDir, machineId);
    expect(path.dirname(statePath)).toBe(machinesDir(dataDir));
    expect(path.basename(statePath)).toMatch(/^[0-9a-f]{32}\.json$/);
    expect(fs.existsSync(statePath)).toBe(true);
    expect(fs.existsSync(path.join(dataDir, 'escape'))).toBe(false);
    expect(fs.existsSync(path.join(path.dirname(dataDir), 'escape'))).toBe(false);

    const fleet = await fetchFleet({ server: server.url });
    expect(fleet.machineCount).toBe(1);
    expect(fleet.machines[0].hostname).toBe('ODD-ID');
  });

  it('skips a corrupt per-machine file without losing the rest of the fleet', () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-fleet-corrupt-shard-'));
    dataDirs.push(dataDir);
    const good = makeCheckin('GOOD-PC');
    fs.mkdirSync(machinesDir(dataDir), { recursive: true });
    fs.writeFileSync(
      machineStatePath(dataDir, good.machineId),
      JSON.stringify({ receivedAt: Date.now(), checkin: good })
    );
    fs.writeFileSync(path.join(machinesDir(dataDir), `${'f'.repeat(32)}.json`), '{ broken');
    // A corrupt legacy snapshot must not hide valid per-machine state either.
    fs.writeFileSync(path.join(dataDir, 'checkins.json'), '{ also broken');
    const store = loadFleetStore(dataDir);
    expect(Object.keys(store.machines)).toEqual([good.machineId]);
    expect(store.machines[good.machineId].checkin.hostname).toBe('GOOD-PC');
  });
});
