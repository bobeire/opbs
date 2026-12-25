import { describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { buildFleetReport } from '../../src/main/fleet/report';
import { aggregateFleet } from '../../src/main/fleet/server';
import { FLEET_DASHBOARD_HTML } from '../../src/main/fleet/dashboard';
import {
  applyPolicies,
  loadAppliedState,
  policyAppliesToMachine,
  policyRolloutBucket
} from '../../src/main/fleet/policy';
import {
  FLEET_SCHEMA_VERSION,
  validateBackupPolicy,
  validateCheckin,
  type FleetCheckin
} from '../../src/main/fleet/schema';
import { loadCheckinSettings, resolveCheckinInvocation } from '../../src/main/cli/fleet';
import type { PolicyList } from '../../src/main/fleet/client';

const BACKUP_CONFIG = {
  kind: 'backup',
  sourceDiskIndex: 0,
  sourcePartitions: [2],
  destinationPath: 'D:\\OPBS',
  fleetSchedule: { time: '03:30' }
};

function policyList(...configs: Array<[string, unknown]>): PolicyList {
  return {
    policies: configs.map(([name, config]) => ({ name, config })),
    invalid: []
  };
}

function fakeApplyDeps() {
  const registered: Array<{ name: string; commandLine: string; opts: Record<string, unknown> }> = [];
  const removed: string[] = [];
  return {
    registered,
    removed,
    registerTask: async (name: string, commandLine: string, opts: Record<string, unknown>) => {
      registered.push({ name, commandLine, opts });
    },
    removeTask: async (name: string) => {
      removed.push(name);
    },
    now: () => 1000
  };
}

describe('fleet policy targeting and staged rollout', () => {
  it('validates fleetTarget and fleetRollout metadata in backup policies', () => {
    expect(validateBackupPolicy({ ...BACKUP_CONFIG, fleetTarget: { groups: ['lab'], machines: ['PC-1'] } })).toMatchObject({
      ok: true
    });
    expect(validateBackupPolicy({ ...BACKUP_CONFIG, fleetRollout: { percent: 25 } })).toMatchObject({ ok: true });
    expect(validateBackupPolicy({ ...BACKUP_CONFIG, fleetTarget: 'lab' })).toMatchObject({ ok: false });
    expect(validateBackupPolicy({ ...BACKUP_CONFIG, fleetTarget: { groups: 'lab' } })).toMatchObject({ ok: false });
    expect(validateBackupPolicy({ ...BACKUP_CONFIG, fleetTarget: { groups: [''] } })).toMatchObject({ ok: false });
    expect(validateBackupPolicy({ ...BACKUP_CONFIG, fleetTarget: { groups: ['Lab', 'lab'] } })).toMatchObject({
      ok: false
    });
    expect(validateBackupPolicy({ ...BACKUP_CONFIG, fleetTarget: { bogus: [] } })).toMatchObject({ ok: false });
    expect(validateBackupPolicy({ ...BACKUP_CONFIG, fleetRollout: { percent: 101 } })).toMatchObject({ ok: false });
    expect(validateBackupPolicy({ ...BACKUP_CONFIG, fleetRollout: { percent: -1 } })).toMatchObject({ ok: false });
    expect(validateBackupPolicy({ ...BACKUP_CONFIG, fleetRollout: { percent: 12.5 } })).toMatchObject({ ok: false });
    expect(validateBackupPolicy({ ...BACKUP_CONFIG, fleetRollout: { percent: 50, extra: true } })).toMatchObject({
      ok: false
    });
    expect(validateBackupPolicy({ ...BACKUP_CONFIG, fleetRollout: '25%' })).toMatchObject({ ok: false });
  });

  it('matches group and machine targets case-insensitively, with OR semantics', () => {
    const config = { ...BACKUP_CONFIG, fleetTarget: { groups: ['Lab'], machines: ['PC-ONE'] } };
    expect(policyAppliesToMachine('p.json', config, { machineId: 'm1', hostname: 'pc-other', groups: ['lab'] })).toBe(true);
    expect(policyAppliesToMachine('p.json', config, { machineId: 'm1', hostname: 'pc-one', groups: [] })).toBe(true);
    expect(policyAppliesToMachine('p.json', config, { machineId: 'pc-one', hostname: 'other', groups: [] })).toBe(true);
    expect(policyAppliesToMachine('p.json', config, { machineId: 'm2', hostname: 'pc-two', groups: ['other'] })).toBe(false);
    expect(policyAppliesToMachine('p.json', BACKUP_CONFIG, { machineId: 'm2', groups: [] })).toBe(true);
    const emptyTarget = { ...BACKUP_CONFIG, fleetTarget: { groups: [], machines: [] } };
    expect(policyAppliesToMachine('p.json', emptyTarget, { machineId: 'm2', groups: [] })).toBe(true);
  });

  it('uses a deterministic per-machine bucket for staged rollouts', () => {
    const bucket = policyRolloutBucket('nightly.json', 'machine-1');
    expect(bucket).toBeGreaterThanOrEqual(0);
    expect(bucket).toBeLessThan(100);
    expect(policyRolloutBucket('nightly.json', 'machine-1')).toBe(bucket);
    expect(policyAppliesToMachine('nightly.json', { ...BACKUP_CONFIG, fleetRollout: { percent: 0 } }, { machineId: 'machine-1' })).toBe(false);
    expect(policyAppliesToMachine('nightly.json', { ...BACKUP_CONFIG, fleetRollout: { percent: 100 } }, { machineId: 'machine-1' })).toBe(true);
    expect(
      policyAppliesToMachine('nightly.json', { ...BACKUP_CONFIG, fleetRollout: { percent: bucket } }, { machineId: 'machine-1' })
    ).toBe(false);
    const includeBucket = bucket < 100 ? bucket + 1 : 100;
    expect(
      policyAppliesToMachine(
        'nightly.json',
        { ...BACKUP_CONFIG, fleetRollout: { percent: includeBucket } },
        { machineId: 'machine-1' }
      )
    ).toBe(true);
    // The bucket is stable per policy name + machine, not global position.
    const buckets = new Set(['m1', 'm2', 'm3', 'm4', 'm5'].map((id) => policyRolloutBucket('p.json', id)));
    expect(buckets.size).toBeGreaterThan(1);
  });

  it('filters policies per machine, removes non-targeted earlier applies and strips targeting metadata', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-fleet-target-'));
    try {
      const deps = fakeApplyDeps();
      const list = policyList(
        ['all.json', BACKUP_CONFIG],
        ['lab.json', { ...BACKUP_CONFIG, fleetTarget: { groups: ['lab'] } }],
        ['desktop.json', { ...BACKUP_CONFIG, fleetTarget: { groups: ['desktop'] } }],
        ['site.json', { ...BACKUP_CONFIG, fleetTarget: { machines: ['PC-ONE'] } }],
        ['rollout.json', { ...BACKUP_CONFIG, fleetRollout: { percent: 0 } }]
      );

      const first = await applyPolicies(dir, list, {
        ...deps,
        identity: { machineId: 'm1', hostname: 'PC-ONE', groups: ['lab'] }
      });
      expect(first.map((r) => `${r.name}:${r.status}`)).toEqual([
        'all.json:applied',
        'lab.json:applied',
        'site.json:applied'
      ]);
      expect(Object.keys(loadAppliedState(dir).policies).sort()).toEqual([
        'all.json',
        'lab.json',
        'site.json'
      ]);
      const labFile = JSON.parse(fs.readFileSync(path.join(dir, 'lab.json'), 'utf-8')) as Record<string, unknown>;
      expect(labFile).toEqual(BACKUP_CONFIG);
      expect(labFile).not.toHaveProperty('fleetTarget');

      const second = await applyPolicies(dir, list, {
        ...deps,
        identity: { machineId: 'm2', hostname: 'PC-TWO', groups: ['desktop'] }
      });
      expect(second.map((r) => `${r.name}:${r.status}`)).toEqual([
        'all.json:unchanged',
        'desktop.json:applied',
        'lab.json:removed',
        'site.json:removed'
      ]);
      expect(deps.removed.sort()).toEqual(['OPBS Fleet lab', 'OPBS Fleet site']);
      expect(Object.keys(loadAppliedState(dir).policies).sort()).toEqual(['all.json', 'desktop.json']);
      expect(fs.existsSync(path.join(dir, 'lab.json'))).toBe(false);
      expect(fs.existsSync(path.join(dir, 'site.json'))).toBe(false);
      expect(fs.existsSync(path.join(dir, 'rollout.json'))).toBe(false);

      // A rollout that includes this machine now starts applying.
      const rolledOut = await applyPolicies(
        dir,
        policyList(
          ['all.json', BACKUP_CONFIG],
          ['desktop.json', { ...BACKUP_CONFIG, fleetTarget: { groups: ['desktop'] } }],
          ['rollout.json', { ...BACKUP_CONFIG, fleetRollout: { percent: 100 } }]
        ),
        { ...deps, identity: { machineId: 'm2', hostname: 'PC-TWO', groups: ['desktop'] } }
      );
      expect(rolledOut.map((r) => `${r.name}:${r.status}`)).toEqual([
        'all.json:unchanged',
        'desktop.json:unchanged',
        'rollout.json:applied'
      ]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('fleet machine groups, aggregate and dashboard filters', () => {
  it('builds/validates check-ins with normalized groups', async () => {
    const report = await buildFleetReport({
      directories: [],
      appVersion: '1.16.9',
      hostname: 'PC-A',
      machineId: 'm-a',
      groups: [' Lab ', 'lab', 'site-a', ''],
      includeMedia: false
    });
    expect(report.groups).toEqual(['Lab', 'site-a']);
    expect(validateCheckin(report)).toMatchObject({ ok: true });

    const bad = (groups: unknown) =>
      validateCheckin({
        schema: FLEET_SCHEMA_VERSION,
        machineId: 'm',
        hostname: 'PC',
        groups,
        os: { platform: 'win32', release: '10', arch: 'x64' },
        appVersion: '1',
        sentAt: Date.now(),
        destinations: [],
        media: []
      });
    expect(bad('lab')).toMatchObject({ ok: false });
    expect(bad(['Lab', 'lab'])).toMatchObject({ ok: false });
    expect(bad([''])).toMatchObject({ ok: false });
    expect(bad(Array.from({ length: 33 }, (_, i) => `g${i}`))).toMatchObject({ ok: false });
    expect(bad(['ok'])).toMatchObject({ ok: true });
  });

  it('surfaces groups per machine and groupSummary in aggregateFleet', () => {
    const now = Date.now();
    const make = (machineId: string, hostname: string, groups?: string[]): FleetCheckin => ({
      schema: FLEET_SCHEMA_VERSION,
      machineId,
      hostname,
      ...(groups ? { groups } : {}),
      os: { platform: 'win32', release: '10', arch: 'x64' },
      appVersion: '1.16.9',
      sentAt: now,
      destinations: [
        {
          directory: 'D:\\backups',
          exists: true,
          imageCount: 1,
          chainCount: 1,
          completeChains: 1,
          brokenChains: 0,
          unparseableImages: 0,
          lastBackupAt: now - 60_000,
          lastBackupImage: 'D:\\backups\\pc.opbs',
          lastBackupBytes: 1000,
          lastBackupIncremental: false,
          anomalyOk: true,
          criticalAnomalies: 0,
          warningAnomalies: 0,
          drillTotal: 0,
          drillFailed: 0,
          drillLastAt: null,
          drillLastOk: null
        }
      ],
      media: []
    });
    const fleet = aggregateFleet(
      {
        schema: 1,
        machines: {
          m1: { receivedAt: now, checkin: make('m1', 'PC-1', ['lab', 'site-a']) },
          m2: { receivedAt: now, checkin: make('m2', 'PC-2', ['site-a']) },
          m3: { receivedAt: now, checkin: make('m3', 'PC-3') }
        }
      },
      { staleDays: 7, backupStaleDays: 14, now }
    );
    const byHost = new Map(fleet.machines.map((m) => [m.hostname, m]));
    expect(byHost.get('PC-1')?.groups).toEqual(['lab', 'site-a']);
    expect(byHost.get('PC-3')?.groups).toEqual([]);
    expect(fleet.groupSummary).toEqual({
      lab: { ok: 1, warning: 0, critical: 0, stale: 0 },
      'site-a': { ok: 2, warning: 0, critical: 0, stale: 0 }
    });
  });

  it('ships dashboard search/status/group filters and group summaries', () => {
    const html = FLEET_DASHBOARD_HTML;
    expect(html).toContain('id="search"');
    expect(html).toContain('id="status"');
    expect(html).toContain('id="group"');
    expect(html).toContain('id="groupSummary"');
    expect(html).toContain('<th>Groups</th>');
    expect(html).toContain('<th>Policies</th>');
    expect(html).toContain('/api/fleet');
    expect(html).toContain('No machines match the current filters');
  });

  it('reads groups from check-in settings and lets --group flags override them', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-fleet-groups-'));
    try {
      const file = path.join(dir, 'settings.json');
      fs.writeFileSync(
        file,
        JSON.stringify({ server: 'http://s:1', groups: ['lab', 'site-a'] })
      );
      const settings = loadCheckinSettings(file);
      expect(settings.groups).toEqual(['lab', 'site-a']);
      expect(resolveCheckinInvocation([], settings).groups).toEqual(['lab', 'site-a']);
      expect(
        resolveCheckinInvocation(['--group', 'desktop', '--group', 'Desktop'], settings).groups
      ).toEqual(['desktop']);
      expect(resolveCheckinInvocation([], {}).groups).toBeUndefined();
      fs.writeFileSync(file, JSON.stringify({ groups: 'lab' }));
      expect(() => loadCheckinSettings(file)).toThrow(/groups must be an array/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
