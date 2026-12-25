import { afterEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import * as os from 'os';
import * as path from 'path';
import {
  startFleetServer,
  FleetServer,
  inspectFleetDataDir
} from '../../src/main/fleet/server';
import {
  createRestoreAssignment,
  listRestoreAssignments,
  revokeRestoreAssignment,
  peekNextRestoreAssignment,
  claimRestoreAssignment,
  reportRestoreAssignment
} from '../../src/main/fleet/client';
import { runCli } from '../../src/main/cli/index';
import {
  buildRestoreConfigFromAssignment,
  restoreAssignmentStatus,
  validateRestoreAssignmentRequest,
  validateRestoreReportRequest,
  RESTORE_ASSIGNMENT_SCHEMA_VERSION,
  type FleetRestoreAssignment
} from '../../src/main/fleet/restore-assignment';

function assignment(overrides: Partial<FleetRestoreAssignment> = {}): FleetRestoreAssignment {
  return {
    schema: RESTORE_ASSIGNMENT_SCHEMA_VERSION,
    id: 'abc123',
    machineId: 'machine-1',
    imagePath: 'D:\\backups\\pc.opbs',
    targetDiskIndex: 0,
    targetPartitions: [0, 1],
    createdAt: 1_000,
    approvedAt: 1_000,
    expiresAt: 100_000,
    ...overrides
  };
}

describe('fleet restore assignment validation', () => {
  const base = {
    acknowledgeDestructive: true,
    machineId: 'machine-1',
    imagePath: 'D:\\backups\\pc.opbs',
    targetDiskIndex: 0,
    targetPartitions: [0, 1],
    expiresInHours: 24
  };

  it('requires explicit destructive acknowledgement and a concrete machine', () => {
    expect(validateRestoreAssignmentRequest({ ...base, acknowledgeDestructive: false })).toMatchObject({
      ok: false,
      error: expect.stringMatching(/acknowledgeDestructive/)
    });
    expect(validateRestoreAssignmentRequest({ ...base, machineId: '*' })).toMatchObject({
      ok: false,
      error: expect.stringMatching(/broadcast/)
    });
    expect(validateRestoreAssignmentRequest({ ...base, machineId: '' })).toMatchObject({ ok: false });
  });

  it('validates image, disk, partitions, options and expiry', () => {
    expect(validateRestoreAssignmentRequest(base)).toEqual({
      ok: true,
      request: {
        machineId: 'machine-1',
        imagePath: 'D:\\backups\\pc.opbs',
        targetDiskIndex: 0,
        targetPartitions: [0, 1],
        expiresInHours: 24
      }
    });
    const withOptions = validateRestoreAssignmentRequest({
      ...base,
      passphrase: 'secret',
      verifyBeforeWrite: false,
      applyDeltas: false,
      acknowledgeSameDisk: true,
      tableScheme: 'gpt',
      writePartitionTable: false,
      clearFreeSpace: false,
      targetLayout: [{ partitionIndex: 0, offset: 1_048_576, size: 1_073_741_824 }],
      acknowledgeLayout: true
    });
    expect(withOptions).toMatchObject({
      ok: true,
      request: {
        passphrase: 'secret',
        verifyBeforeWrite: false,
        applyDeltas: false,
        acknowledgeSameDisk: true,
        tableScheme: 'gpt',
        writePartitionTable: false,
        clearFreeSpace: false,
        targetLayout: [{ partitionIndex: 0, offset: 1_048_576, size: 1_073_741_824 }],
        acknowledgeLayout: true
      }
    });

    expect(validateRestoreAssignmentRequest({ ...base, imagePath: '' })).toMatchObject({ ok: false });
    expect(validateRestoreAssignmentRequest({ ...base, imagePath: 'x\ny' })).toMatchObject({ ok: false });
    expect(validateRestoreAssignmentRequest({ ...base, targetDiskIndex: -1 })).toMatchObject({ ok: false });
    expect(validateRestoreAssignmentRequest({ ...base, targetPartitions: [] })).toMatchObject({ ok: false });
    expect(validateRestoreAssignmentRequest({ ...base, targetPartitions: [0, 0] })).toMatchObject({ ok: false });
    expect(validateRestoreAssignmentRequest({ ...base, targetPartitions: [0, -1] })).toMatchObject({ ok: false });
    expect(validateRestoreAssignmentRequest({ ...base, expiresInHours: 0 })).toMatchObject({ ok: false });
    expect(validateRestoreAssignmentRequest({ ...base, expiresInHours: 721 })).toMatchObject({ ok: false });
    expect(validateRestoreAssignmentRequest({ ...base, tableScheme: 'exfat' })).toMatchObject({ ok: false });
    expect(validateRestoreAssignmentRequest({ ...base, verifyBeforeWrite: 'no' })).toMatchObject({ ok: false });
    expect(validateRestoreAssignmentRequest({ ...base, passphrase: 'line\nbreak' })).toMatchObject({ ok: false });
    expect(
      validateRestoreAssignmentRequest({ ...base, targetLayout: [{ partitionIndex: 0, offset: 1048576 }] })
    ).toMatchObject({ ok: false, error: expect.stringMatching(/acknowledgeLayout/) });
    expect(
      validateRestoreAssignmentRequest({
        ...base,
        targetLayout: [{ partitionIndex: 0, offset: 1048576 }],
        acknowledgeLayout: true
      })
    ).toMatchObject({ ok: true });
  });

  it('validates report requests and derives assignment lifecycle status', () => {
    expect(
      validateRestoreReportRequest({ id: 'a1', machineId: 'm1', ok: true, bytesWritten: 100, targetsRestored: 2 })
    ).toEqual({
      ok: true,
      request: { id: 'a1', machineId: 'm1', ok: true, bytesWritten: 100, targetsRestored: 2 }
    });
    expect(validateRestoreReportRequest({ id: 'a1', machineId: '*', ok: true })).toMatchObject({ ok: false });
    expect(validateRestoreReportRequest({ id: 'a1', machineId: 'm1', ok: 'yes' })).toMatchObject({ ok: false });
    expect(validateRestoreReportRequest({ id: 'a1', machineId: 'm1', ok: true, bytesWritten: -1 })).toMatchObject({
      ok: false
    });

    expect(restoreAssignmentStatus(assignment(), 2_000)).toBe('approved');
    expect(restoreAssignmentStatus(assignment({ claimedAt: 2_000 }), 2_000)).toBe('claimed');
    expect(restoreAssignmentStatus(assignment({ completedAt: 3_000 }), 2_000)).toBe('completed');
    expect(restoreAssignmentStatus(assignment({ failedAt: 3_000 }), 2_000)).toBe('failed');
    expect(restoreAssignmentStatus(assignment({ revokedAt: 3_000 }), 2_000)).toBe('revoked');
    expect(restoreAssignmentStatus(assignment(), 100_001)).toBe('expired');
    expect(restoreAssignmentStatus(assignment({ completedAt: 90_000 }), 200_000)).toBe('completed');
  });

  it('maps an assignment to the existing RestoreJobConfig without leaking assignment metadata', () => {
    const config = buildRestoreConfigFromAssignment(
      assignment({
        passphrase: 'secret',
        verifyBeforeWrite: false,
        applyDeltas: false,
        targetLayout: [{ partitionIndex: 0, offset: 2_097_152, size: 4_194_304 }],
        acknowledgeLayout: true,
        acknowledgeSameDisk: true,
        tableScheme: 'mbr',
        writePartitionTable: false,
        clearFreeSpace: false
      })
    );
    expect(config).toEqual({
      imagePath: 'D:\\backups\\pc.opbs',
      targetDiskIndex: 0,
      targetPartitions: [0, 1],
      passphrase: 'secret',
      verifyBeforeWrite: false,
      applyDeltas: false,
      targetLayout: [{ partitionIndex: 0, offset: 2_097_152, size: 4_194_304 }],
      acknowledgeLayout: true,
      acknowledgeSameDisk: true,
      tableScheme: 'mbr',
      writePartitionTable: false,
      clearFreeSpace: false
    });
    expect(config).not.toHaveProperty('id');
    expect(config).not.toHaveProperty('machineId');
    expect(config).not.toHaveProperty('expiresAt');
  });
});

describe('fleet restore assignment API', () => {
  const dataDirs: string[] = [];
  const servers: FleetServer[] = [];

  async function start(): Promise<{ server: FleetServer; dataDir: string; machineToken: string; adminToken: string }> {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-fleet-restore-'));
    dataDirs.push(dataDir);
    const server = await startFleetServer({
      dataDir,
      port: 0,
      token: 'machine-token',
      adminToken: 'admin-token'
    });
    servers.push(server);
    return { server, dataDir, machineToken: 'machine-token', adminToken: 'admin-token' };
  }

  afterEach(async () => {
    await Promise.all(servers.splice(0).map((server) => server.close().catch(() => undefined)));
    for (const dir of dataDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  });

  const request = (overrides: Partial<Parameters<typeof createRestoreAssignment>[1]> = {}) => ({
    acknowledgeDestructive: true as const,
    machineId: 'machine-1',
    imagePath: '\\\\nas\\images\\pc.opbs',
    targetDiskIndex: 1,
    targetPartitions: [0, 1],
    expiresInHours: 24,
    ...overrides
  });

  it('creates, peeks, claims, reports and lists assignments with the right tokens', async () => {
    const { server, dataDir, machineToken, adminToken } = await start();
    const adminTarget = { server: server.url, token: adminToken };
    const machineTarget = { server: server.url, token: machineToken };

    // Machines cannot create/list/revoke assignments.
    await expect(createRestoreAssignment(machineTarget, request())).rejects.toThrow(/401/);
    await expect(listRestoreAssignments(machineTarget)).rejects.toThrow(/401/);

    const created = await createRestoreAssignment(
      adminTarget,
      request({ passphrase: 'top-secret' })
    );
    expect(created.assignment).toMatchObject({
      machineId: 'machine-1',
      imagePath: '\\\\nas\\images\\pc.opbs',
      targetDiskIndex: 1,
      targetPartitions: [0, 1],
      status: 'approved',
      hasPassphrase: true
    });
    expect(created.assignment).not.toHaveProperty('passphrase');
    expect(created.assignment.id).toMatch(/^[0-9a-f]{16}$/);

    const listed = await listRestoreAssignments(adminTarget);
    expect(listed.assignments).toHaveLength(1);
    expect(listed.assignments[0].id).toBe(created.assignment.id);
    expect(listed.assignments[0]).not.toHaveProperty('passphrase');
    expect(inspectFleetDataDir(dataDir)).toMatchObject({
      restoreAssignments: 1,
      activeRestoreAssignments: 1
    });

    // Peek does not consume and returns the passphrase to the machine only.
    const peek = await peekNextRestoreAssignment(machineTarget, 'machine-1');
    expect(peek.assignment).toMatchObject({
      id: created.assignment.id,
      passphrase: 'top-secret',
      status: 'approved'
    });
    expect((await peekNextRestoreAssignment(machineTarget, 'machine-1')).assignment?.id).toBe(
      created.assignment.id
    );
    expect((await peekNextRestoreAssignment(machineTarget, 'other-machine')).assignment).toBeNull();

    // Only one active assignment per machine.
    await expect(createRestoreAssignment(adminTarget, request({ imagePath: 'second.opbs' }))).rejects.toThrow(
      /409|already has an active/
    );

    const claimed = await claimRestoreAssignment(machineTarget, 'machine-1');
    expect(claimed.assignment).toMatchObject({
      id: created.assignment.id,
      status: 'claimed',
      claimCount: 1
    });
    expect(typeof claimed.assignment?.claimedAt).toBe('number');
    await expect(claimRestoreAssignment(machineTarget, 'machine-1')).rejects.toThrow(/409/);
    expect((await peekNextRestoreAssignment(machineTarget, 'machine-1')).assignment).toBeNull();

    // Report must name the real machine and a claimed assignment.
    await expect(
      reportRestoreAssignment(machineTarget, {
        id: created.assignment.id,
        machineId: 'other-machine',
        ok: true
      })
    ).rejects.toThrow(/403/);
    await expect(
      reportRestoreAssignment(machineTarget, {
        id: created.assignment.id,
        machineId: 'machine-1',
        ok: true,
        bytesWritten: 8192,
        targetsRestored: 2
      })
    ).resolves.toMatchObject({ ok: true, id: created.assignment.id, status: 'completed' });
    await expect(
      reportRestoreAssignment(machineTarget, {
        id: created.assignment.id,
        machineId: 'machine-1',
        ok: true
      })
    ).rejects.toThrow(/409|already completed/);

    // Completed assignment is terminal; a new assignment may be created now.
    const afterReport = await listRestoreAssignments(adminTarget);
    expect(afterReport.assignments[0].status).toBe('completed');
    expect(afterReport.assignments[0].result).toMatchObject({
      ok: true,
      bytesWritten: 8192,
      targetsRestored: 2
    });
    expect(inspectFleetDataDir(dataDir).activeRestoreAssignments).toBe(0);

    const second = await createRestoreAssignment(adminTarget, request({ imagePath: 'second.opbs' }));
    expect(second.assignment.status).toBe('approved');
    expect((await peekNextRestoreAssignment(machineTarget, 'machine-1')).assignment?.id).toBe(
      second.assignment.id
    );

    // Revoking an active assignment blocks claim and frees the slot.
    await expect(
      revokeRestoreAssignment(adminTarget, second.assignment.id)
    ).resolves.toMatchObject({ ok: true, id: second.assignment.id, status: 'revoked' });
    await expect(claimRestoreAssignment(machineTarget, 'machine-1')).rejects.toThrow(/409/);
    expect(restoreAssignmentStatus((await listRestoreAssignments(adminTarget)).assignments[0])).toBe(
      'revoked'
    );
  });

  it('reports a failed restore and rejects an unclaimed report', async () => {
    const { server, machineToken, adminToken } = await start();
    const adminTarget = { server: server.url, token: adminToken };
    const machineTarget = { server: server.url, token: machineToken };
    const created = await createRestoreAssignment(adminTarget, request());
    await expect(
      reportRestoreAssignment(machineTarget, {
        id: created.assignment.id,
        machineId: 'machine-1',
        ok: false,
        error: 'disk write failed'
      })
    ).rejects.toThrow(/409|not been claimed/);

    await claimRestoreAssignment(machineTarget, 'machine-1');
    await expect(
      reportRestoreAssignment(machineTarget, {
        id: created.assignment.id,
        machineId: 'machine-1',
        ok: false,
        error: 'disk write failed'
      })
    ).resolves.toMatchObject({ ok: true, status: 'failed' });
    const listed = await listRestoreAssignments(adminTarget);
    expect(listed.assignments[0]).toMatchObject({
      status: 'failed',
      result: { ok: false, error: 'disk write failed' }
    });
  });

  it('treats expired assignments as inactive and allows a replacement', async () => {
    const { server, machineToken, adminToken } = await start();
    const adminTarget = { server: server.url, token: adminToken };
    const machineTarget = { server: server.url, token: machineToken };
    const shortLived = await createRestoreAssignment(
      adminTarget,
      request({ expiresInHours: 1 / 3_600_000 }) // 1 ms
    );
    await new Promise((resolve) => setTimeout(resolve, 15));
    const status = restoreAssignmentStatus(shortLived.assignment);
    expect(status).toBe('expired');
    expect((await peekNextRestoreAssignment(machineTarget, 'machine-1')).assignment).toBeNull();
    const replacement = await createRestoreAssignment(adminTarget, request({ imagePath: 'new.opbs' }));
    expect(replacement.assignment.status).toBe('approved');
  });

  it('supports fleet restore fetch and non-claiming dry-run through the CLI', async () => {
    const { server, dataDir, machineToken, adminToken } = await start();
    const imagePath = path.join(dataDir, 'missing.opbs');
    await createRestoreAssignment(
      { server: server.url, token: adminToken },
      request({ imagePath, passphrase: 'secret', targetDiskIndex: 1, targetPartitions: [0, 1] })
    );
    const outPath = path.join(dataDir, 'fetched-restore.json');
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const fetchCode = await runCli([
        'fleet',
        'restore',
        'fetch',
        '--server',
        server.url,
        '--token',
        machineToken,
        '--machine-id',
        'machine-1',
        '--out',
        outPath
      ]);
      expect(fetchCode).toBe(0);
      const fetched = JSON.parse(fs.readFileSync(outPath, 'utf-8')) as Record<string, unknown>;
      expect(fetched).toMatchObject({
        imagePath,
        targetDiskIndex: 1,
        targetPartitions: [0, 1],
        passphrase: 'secret'
      });
      // fetch does not claim the assignment.
      expect((await peekNextRestoreAssignment({ server: server.url, token: machineToken }, 'machine-1')).assignment?.id)
        .toBeTruthy();

      // dry-run preflights only; the missing image fails preflight without claiming.
      const runCode = await runCli([
        'fleet',
        'restore',
        'run',
        '--server',
        server.url,
        '--token',
        machineToken,
        '--machine-id',
        'machine-1',
        '--dry-run',
        '--json'
      ]);
      expect(runCode).toBe(1);
      expect((await peekNextRestoreAssignment({ server: server.url, token: machineToken }, 'machine-1')).assignment?.status)
        .toBe('approved');
    } finally {
      log.mockRestore();
      err.mockRestore();
    }
  });

  it('accepts the server next assignment despite a skewed local clock (fetch + dry-run)', async () => {
    // A rescue VM booted with its RTC 8 hours ahead (seen in VirtualBox) used
    // to make the CLI refuse a still-active assignment locally. The server's
    // next/claim responses are authoritative, not the client expiresAt check.
    const imagePath = path.join(os.tmpdir(), `opbs-missing-${process.pid}-${Date.now()}.opbs`);
    const fake = createServer((req, res) => {
      expect(req.url).toBe('/api/restore/next?machineId=skewed-machine');
      expect(req.headers.authorization).toBe('Bearer machine-token');
      const now = Date.now();
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          assignment: assignment({
            id: 'skewed1',
            machineId: 'skewed-machine',
            imagePath,
            createdAt: now - 7_200_000,
            approvedAt: now - 7_200_000,
            // Already "expired" by the local clock, but the (fake) server says
            // this is the active next assignment for the machine.
            expiresAt: now - 1_800_000
          })
        })
      );
    });
    await new Promise<void>((resolve) => fake.listen(0, '127.0.0.1', resolve));
    const port = (fake.address() as AddressInfo).port;
    const outPath = path.join(os.tmpdir(), `opbs-skewed-fetch-${process.pid}-${Date.now()}.json`);
    const logged: string[] = [];
    const log = vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
      logged.push(args.map(String).join(' '));
    });
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const base = [
        '--server',
        `http://127.0.0.1:${port}`,
        '--token',
        'machine-token',
        '--machine-id',
        'skewed-machine'
      ];
      const fetchCode = await runCli(['fleet', 'restore', 'fetch', ...base, '--out', outPath]);
      expect(fetchCode).toBe(0);
      expect(JSON.parse(fs.readFileSync(outPath, 'utf-8'))).toMatchObject({ imagePath });

      logged.length = 0;
      const runCode = await runCli(['fleet', 'restore', 'run', ...base, '--dry-run', '--json']);
      // It reaches preflight (fails on the synthetic missing image), instead of
      // refusing the assignment locally as "expired".
      expect(runCode).toBe(1);
      expect(logged.join('\n')).toMatch(/Preflight FAILED: Image file does not exist/);
      expect(logged.join('\n')).not.toMatch(/not active \(expired\)/);
    } finally {
      log.mockRestore();
      err.mockRestore();
      await new Promise<void>((resolve) => fake.close(() => resolve()));
      fs.rmSync(outPath, { force: true });
    }
  });
});
