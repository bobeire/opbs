/**
 * Fleet restore-to-local-disk assignments (middle-target M3).
 *
 * An assignment is an explicitly approved, expiring, machine-scoped request
 * to restore an image onto a local disk. It is deliberately separate from the
 * read-only diagnostics action queue:
 *
 *   - only an admin token can create/list/revoke one, and creation requires an
 *     explicit `acknowledgeDestructive: true` acknowledgement;
 *   - only one active (approved/claimed, unexpired) assignment may exist per
 *     machine at a time;
 *   - boot media peeks (GET /api/restore/next) for display/preflight, then
 *     atomically claims (POST /api/restore/claim) immediately before writing,
 *     so two boot sessions cannot both restore the same assignment and a
 *     crash after claim does not silently rerun (it expires or is revoked);
 *   - the media reports the outcome back (POST /api/restore/report) and the
 *     assignment becomes completed or failed.
 *
 * The small assignment JSON is served by the fleet server; image bytes stay
 * on SMB/HTTP/S3/SFTP storage and are transferred by the existing restore
 * engine on the machine itself.
 */
import * as fs from 'fs';
import * as path from 'path';
import type { RestoreJobConfig } from '../imaging/restore-engine';

export const RESTORE_ASSIGNMENT_SCHEMA_VERSION = 1;
export const RESTORE_ASSIGNMENTS_FILENAME = 'restore-assignments.json';
export const MAX_RESTORE_ASSIGNMENT_HOURS = 720;
const MAX_IMAGE_PATH_CHARS = 4096;
const MAX_PASSPHRASE_CHARS = 4096;
const MAX_PARTITIONS = 256;
const MAX_LAYOUT_ENTRIES = 256;

export type FleetRestoreStatus =
  | 'approved'
  | 'claimed'
  | 'expired'
  | 'completed'
  | 'failed'
  | 'revoked';

export interface FleetRestoreLayoutEntry {
  partitionIndex: number;
  offset: number;
  size?: number;
}

export interface FleetRestoreResult {
  ok: boolean;
  error?: string;
  bytesWritten?: number;
  targetsRestored?: number;
  reportedAt: number;
}

export interface FleetRestoreAssignment {
  schema: number;
  id: string;
  machineId: string;
  imagePath: string;
  targetDiskIndex: number;
  targetPartitions: number[];
  passphrase?: string;
  verifyBeforeWrite?: boolean;
  applyDeltas?: boolean;
  targetLayout?: FleetRestoreLayoutEntry[];
  acknowledgeLayout?: boolean;
  acknowledgeSameDisk?: boolean;
  tableScheme?: 'gpt' | 'mbr' | 'auto';
  writePartitionTable?: boolean;
  clearFreeSpace?: boolean;
  createdAt: number;
  approvedAt: number;
  expiresAt: number;
  claimedAt?: number;
  claimCount?: number;
  completedAt?: number;
  failedAt?: number;
  revokedAt?: number;
  result?: FleetRestoreResult;
}

/** Public/list view: never includes the passphrase. */
export type PublicFleetRestoreAssignment = Omit<FleetRestoreAssignment, 'passphrase'> & {
  status: FleetRestoreStatus;
  hasPassphrase: boolean;
};

export interface RestoreAssignmentRequest {
  machineId: string;
  imagePath: string;
  targetDiskIndex: number;
  targetPartitions: number[];
  passphrase?: string;
  verifyBeforeWrite?: boolean;
  applyDeltas?: boolean;
  targetLayout?: FleetRestoreLayoutEntry[];
  acknowledgeLayout?: boolean;
  acknowledgeSameDisk?: boolean;
  tableScheme?: 'gpt' | 'mbr' | 'auto';
  writePartitionTable?: boolean;
  clearFreeSpace?: boolean;
  expiresInHours: number;
}

export interface RestoreReportRequest {
  id: string;
  machineId: string;
  ok: boolean;
  error?: string;
  bytesWritten?: number;
  targetsRestored?: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

function hasLineBreakOrNul(value: string): boolean {
  return value.includes('\0') || value.includes('\r') || value.includes('\n');
}

function isSafeImagePath(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.trim().length > 0 &&
    value.length <= MAX_IMAGE_PATH_CHARS &&
    !hasLineBreakOrNul(value)
  );
}

export function validateRestoreMachineId(value: unknown): string | null {
  if (typeof value !== 'string' || value.trim().length === 0) return 'machineId must be a non-empty string';
  if (value.length > 256) return 'machineId must be at most 256 characters';
  if (value.includes('*')) return 'machineId must name one machine (broadcast * is not allowed for restores)';
  return null;
}

/**
 * Validate an admin create-assignment request. `acknowledgeDestructive` must
 * be exactly true: creating a restore assignment is an explicit destructive
 * action, not a side effect of some other payload.
 */
export function validateRestoreAssignmentRequest(
  value: unknown
): { ok: true; request: RestoreAssignmentRequest } | { ok: false; error: string } {
  if (!isRecord(value)) return { ok: false, error: 'restore assignment request is not a JSON object' };
  if (value.acknowledgeDestructive !== true) {
    return {
      ok: false,
      error:
        'restore assignments overwrite local disks; set acknowledgeDestructive:true (CLI: --approve) to create one'
    };
  }
  const machineIdError = validateRestoreMachineId(value.machineId);
  if (machineIdError) return { ok: false, error: machineIdError };
  const machineId = (value.machineId as string).trim();
  if (!isSafeImagePath(value.imagePath)) {
    return {
      ok: false,
      error: 'imagePath must be a non-empty path/URI (max 4096 chars, no newlines)'
    };
  }
  const imagePath = (value.imagePath as string).trim();
  if (!isNonNegativeInteger(value.targetDiskIndex)) {
    return { ok: false, error: 'targetDiskIndex must be a non-negative integer' };
  }
  if (
    !Array.isArray(value.targetPartitions) ||
    value.targetPartitions.length === 0 ||
    value.targetPartitions.length > MAX_PARTITIONS ||
    !value.targetPartitions.every(isNonNegativeInteger)
  ) {
    return {
      ok: false,
      error: `targetPartitions must be a non-empty array of non-negative integers (max ${MAX_PARTITIONS})`
    };
  }
  const targetPartitions = value.targetPartitions as number[];
  if (new Set(targetPartitions).size !== targetPartitions.length) {
    return { ok: false, error: 'targetPartitions must not contain duplicates' };
  }
  if (value.passphrase !== undefined) {
    if (
      typeof value.passphrase !== 'string' ||
      value.passphrase.length > MAX_PASSPHRASE_CHARS ||
      hasLineBreakOrNul(value.passphrase)
    ) {
      return {
        ok: false,
        error: `passphrase must be a single-line string of at most ${MAX_PASSPHRASE_CHARS} characters`
      };
    }
  }
  const passphrase =
    typeof value.passphrase === 'string' && value.passphrase.length > 0 ? value.passphrase : undefined;

  for (const key of ['verifyBeforeWrite', 'applyDeltas', 'acknowledgeLayout', 'acknowledgeSameDisk', 'writePartitionTable', 'clearFreeSpace'] as const) {
    if (value[key] !== undefined && typeof value[key] !== 'boolean') {
      return { ok: false, error: `${key} must be a boolean` };
    }
  }
  if (
    value.tableScheme !== undefined &&
    value.tableScheme !== 'gpt' &&
    value.tableScheme !== 'mbr' &&
    value.tableScheme !== 'auto'
  ) {
    return { ok: false, error: 'tableScheme must be gpt, mbr or auto' };
  }
  let targetLayout: FleetRestoreLayoutEntry[] | undefined;
  if (value.targetLayout !== undefined) {
    if (
      !Array.isArray(value.targetLayout) ||
      value.targetLayout.length === 0 ||
      value.targetLayout.length > MAX_LAYOUT_ENTRIES
    ) {
      return {
        ok: false,
        error: `targetLayout must be a non-empty array of at most ${MAX_LAYOUT_ENTRIES} entries`
      };
    }
    const seen = new Set<number>();
    const entries: FleetRestoreLayoutEntry[] = [];
    for (const [index, raw] of value.targetLayout.entries()) {
      if (!isRecord(raw)) return { ok: false, error: `targetLayout[${index}] must be an object` };
      if (!isNonNegativeInteger(raw.partitionIndex)) {
        return { ok: false, error: `targetLayout[${index}].partitionIndex must be a non-negative integer` };
      }
      if (!isNonNegativeInteger(raw.offset)) {
        return { ok: false, error: `targetLayout[${index}].offset must be a non-negative integer` };
      }
      if (seen.has(raw.partitionIndex)) {
        return { ok: false, error: `targetLayout has duplicate partitionIndex ${raw.partitionIndex}` };
      }
      seen.add(raw.partitionIndex);
      if (raw.size !== undefined && !isPositiveInteger(raw.size)) {
        return { ok: false, error: `targetLayout[${index}].size must be a positive integer` };
      }
      entries.push({
        partitionIndex: raw.partitionIndex,
        offset: raw.offset,
        ...(raw.size !== undefined ? { size: raw.size } : {})
      });
    }
    targetLayout = entries;
    if (value.acknowledgeLayout !== true) {
      return {
        ok: false,
        error: 'targetLayout requires acknowledgeLayout:true (CLI: --confirm-layout)'
      };
    }
  }
  if (
    typeof value.expiresInHours !== 'number' ||
    !Number.isFinite(value.expiresInHours) ||
    value.expiresInHours <= 0 ||
    value.expiresInHours > MAX_RESTORE_ASSIGNMENT_HOURS
  ) {
    return {
      ok: false,
      error: `expiresInHours must be a number > 0 and <= ${MAX_RESTORE_ASSIGNMENT_HOURS}`
    };
  }
  const request: RestoreAssignmentRequest = {
    machineId,
    imagePath,
    targetDiskIndex: value.targetDiskIndex,
    targetPartitions: [...targetPartitions],
    expiresInHours: value.expiresInHours
  };
  if (passphrase !== undefined) request.passphrase = passphrase;
  for (const key of ['verifyBeforeWrite', 'applyDeltas', 'acknowledgeLayout', 'acknowledgeSameDisk', 'writePartitionTable', 'clearFreeSpace'] as const) {
    if (typeof value[key] === 'boolean') {
      (request as unknown as Record<string, unknown>)[key] = value[key];
    }
  }
  if (value.tableScheme !== undefined) request.tableScheme = value.tableScheme;
  if (targetLayout !== undefined) request.targetLayout = targetLayout;
  return { ok: true, request };
}

export function validateRestoreReportRequest(
  value: unknown
): { ok: true; request: RestoreReportRequest } | { ok: false; error: string } {
  if (!isRecord(value)) return { ok: false, error: 'restore report is not a JSON object' };
  if (typeof value.id !== 'string' || value.id.trim().length === 0 || value.id.length > 128) {
    return { ok: false, error: 'id must be a non-empty string' };
  }
  const machineIdError = validateRestoreMachineId(value.machineId);
  if (machineIdError) return { ok: false, error: machineIdError };
  if (typeof value.ok !== 'boolean') return { ok: false, error: 'ok must be a boolean' };
  if (value.error !== undefined && (typeof value.error !== 'string' || value.error.length > 4000)) {
    return { ok: false, error: 'error must be a string of at most 4000 characters' };
  }
  if (
    value.bytesWritten !== undefined &&
    (typeof value.bytesWritten !== 'number' || !Number.isFinite(value.bytesWritten) || value.bytesWritten < 0)
  ) {
    return { ok: false, error: 'bytesWritten must be a non-negative number' };
  }
  if (value.targetsRestored !== undefined && !isNonNegativeInteger(value.targetsRestored)) {
    return { ok: false, error: 'targetsRestored must be a non-negative integer' };
  }
  const request: RestoreReportRequest = {
    id: value.id.trim(),
    machineId: (value.machineId as string).trim(),
    ok: value.ok
  };
  if (typeof value.error === 'string') request.error = value.error;
  if (typeof value.bytesWritten === 'number') request.bytesWritten = value.bytesWritten;
  if (typeof value.targetsRestored === 'number') request.targetsRestored = value.targetsRestored;
  return { ok: true, request };
}

export function restoreAssignmentStatus(
  assignment: FleetRestoreAssignment,
  now = Date.now()
): FleetRestoreStatus {
  if (assignment.revokedAt != null) return 'revoked';
  if (assignment.completedAt != null) return 'completed';
  if (assignment.failedAt != null) return 'failed';
  if (now >= assignment.expiresAt) return 'expired';
  if (assignment.claimedAt != null) return 'claimed';
  return 'approved';
}

/** True when the assignment may be picked up and run (unclaimed, unexpired, not revoked). */
export function isRestoreAssignmentClaimable(
  assignment: FleetRestoreAssignment,
  now = Date.now()
): boolean {
  return restoreAssignmentStatus(assignment, now) === 'approved';
}

/** True when the assignment is terminal or expired and a machine may get a new one. */
export function isRestoreAssignmentTerminal(
  assignment: FleetRestoreAssignment,
  now = Date.now()
): boolean {
  return !isRestoreAssignmentClaimable(assignment, now);
}

function isStoredAssignment(value: unknown): value is FleetRestoreAssignment {
  if (!isRecord(value)) return false;
  if (value.schema !== RESTORE_ASSIGNMENT_SCHEMA_VERSION) return false;
  if (typeof value.id !== 'string' || value.id.length === 0) return false;
  if (validateRestoreMachineId(value.machineId) !== null) return false;
  if (!isSafeImagePath(value.imagePath)) return false;
  if (!isNonNegativeInteger(value.targetDiskIndex)) return false;
  if (
    !Array.isArray(value.targetPartitions) ||
    value.targetPartitions.length === 0 ||
    !value.targetPartitions.every(isNonNegativeInteger)
  ) {
    return false;
  }
  if (typeof value.createdAt !== 'number' || typeof value.approvedAt !== 'number' || typeof value.expiresAt !== 'number') {
    return false;
  }
  return true;
}

export interface RestoreAssignmentStoreState {
  schema: number;
  assignments: FleetRestoreAssignment[];
}

export function loadRestoreAssignments(dataDir: string): FleetRestoreAssignment[] {
  try {
    const raw = fs.readFileSync(path.join(dataDir, RESTORE_ASSIGNMENTS_FILENAME), 'utf-8');
    const parsed = JSON.parse(raw) as { assignments?: unknown };
    if (parsed && typeof parsed === 'object' && Array.isArray(parsed.assignments)) {
      return parsed.assignments.filter(isStoredAssignment);
    }
  } catch {
    /* first run or unreadable file */
  }
  return [];
}

export function saveRestoreAssignments(dataDir: string, assignments: FleetRestoreAssignment[]): void {
  fs.mkdirSync(dataDir, { recursive: true });
  const target = path.join(dataDir, RESTORE_ASSIGNMENTS_FILENAME);
  const tmp = `${target}.${process.pid}.${Date.now()}.tmp`;
  const state: RestoreAssignmentStoreState = {
    schema: RESTORE_ASSIGNMENT_SCHEMA_VERSION,
    assignments
  };
  fs.writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`, 'utf-8');
  fs.renameSync(tmp, target);
}

export function findRestoreAssignment(
  assignments: FleetRestoreAssignment[],
  id: string
): FleetRestoreAssignment | undefined {
  return assignments.find((assignment) => assignment.id === id);
}

/** Oldest-first/any active assignment for a machine; at most one should exist. */
export function findActiveRestoreAssignment(
  assignments: FleetRestoreAssignment[],
  machineId: string,
  now = Date.now()
): FleetRestoreAssignment | undefined {
  return assignments
    .filter((assignment) => assignment.machineId === machineId && !isRestoreAssignmentTerminal(assignment, now))
    .sort((a, b) => b.createdAt - a.createdAt)[0];
}

/** Next unclaimed, approved, unexpired assignment for a machine (peek/claim). */
export function findClaimableRestoreAssignment(
  assignments: FleetRestoreAssignment[],
  machineId: string,
  now = Date.now()
): FleetRestoreAssignment | undefined {
  return assignments
    .filter((assignment) => assignment.machineId === machineId && isRestoreAssignmentClaimable(assignment, now))
    .sort((a, b) => b.createdAt - a.createdAt)[0];
}

/** Public view without the passphrase. */
export function toPublicRestoreAssignment(
  assignment: FleetRestoreAssignment,
  now = Date.now()
): PublicFleetRestoreAssignment {
  const { passphrase, ...rest } = assignment;
  return {
    ...rest,
    status: restoreAssignmentStatus(assignment, now),
    hasPassphrase: typeof passphrase === 'string' && passphrase.length > 0
  };
}

/** Build the existing RestoreJobConfig that the restore engine already knows how to run and gate. */
export function buildRestoreConfigFromAssignment(
  assignment: FleetRestoreAssignment
): RestoreJobConfig {
  const config: RestoreJobConfig = {
    imagePath: assignment.imagePath,
    targetDiskIndex: assignment.targetDiskIndex,
    targetPartitions: [...assignment.targetPartitions]
  };
  if (assignment.passphrase) config.passphrase = assignment.passphrase;
  if (assignment.verifyBeforeWrite !== undefined) config.verifyBeforeWrite = assignment.verifyBeforeWrite;
  if (assignment.applyDeltas !== undefined) config.applyDeltas = assignment.applyDeltas;
  if (assignment.targetLayout !== undefined) {
    config.targetLayout = assignment.targetLayout.map((entry) => ({
      partitionIndex: entry.partitionIndex,
      offset: entry.offset,
      ...(entry.size !== undefined ? { size: entry.size } : {})
    }));
  }
  if (assignment.acknowledgeLayout !== undefined) config.acknowledgeLayout = assignment.acknowledgeLayout;
  if (assignment.acknowledgeSameDisk !== undefined) config.acknowledgeSameDisk = assignment.acknowledgeSameDisk;
  if (assignment.tableScheme !== undefined) config.tableScheme = assignment.tableScheme;
  if (assignment.writePartitionTable !== undefined) config.writePartitionTable = assignment.writePartitionTable;
  if (assignment.clearFreeSpace !== undefined) config.clearFreeSpace = assignment.clearFreeSpace;
  return config;
}
