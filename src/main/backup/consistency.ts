/**
 * Backup consistency provenance (Phase C1, docs/app-aware-backup.md).
 *
 * Reports how a successful backup's source capture was coordinated:
 *   - vss-writers      VSS application-consistent snapshot set (writers engaged)
 *   - vss-crash        VSS crash-consistent snapshot (writers skipped)
 *   - local-hooks      Phase A snapshotHooks held around the capture
 *   - snapshot-adapter Phase B built-in database adapter held around the capture
 *   - mixed            some partitions frozen by VSS, others read live
 *   - live-crash       live capture with no snapshot and no guard
 *
 * This is reporting only: it never changes backup status, alerts, or fleet
 * policy permission. Fleet policies still reject snapshotHooks/snapshotAdapter.
 */
export const BACKUP_CONSISTENCY_MODES = [
  'vss-writers',
  'vss-crash',
  'local-hooks',
  'snapshot-adapter',
  'mixed',
  'live-crash'
] as const;

export type BackupConsistencyMode = (typeof BACKUP_CONSISTENCY_MODES)[number];

export const BACKUP_CONSISTENCY_ADAPTERS = ['postgresql', 'mysql', 'sqlite'] as const;
export type BackupConsistencyAdapter = (typeof BACKUP_CONSISTENCY_ADAPTERS)[number];

export interface BackupConsistency {
  mode: BackupConsistencyMode;
  /** Present only when mode === 'snapshot-adapter'. */
  adapter?: BackupConsistencyAdapter;
  /** Selected partitions captured from a frozen shadow copy. */
  snapshottedPartitions: number;
  /** Selected partitions read live (no frozen point in time). */
  livePartitions: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Returns a precise error string, or null when valid. */
export function backupConsistencyError(value: unknown, label = 'consistency'): string | null {
  if (!isRecord(value)) return `${label} must be an object`;
  const mode = value.mode;
  if (
    typeof mode !== 'string' ||
    !(BACKUP_CONSISTENCY_MODES as readonly string[]).includes(mode)
  ) {
    return `${label}.mode must be one of ${BACKUP_CONSISTENCY_MODES.join('|')}`;
  }
  if (mode === 'snapshot-adapter') {
    if (
      typeof value.adapter !== 'string' ||
      !(BACKUP_CONSISTENCY_ADAPTERS as readonly string[]).includes(value.adapter)
    ) {
      return `${label}.adapter must be one of ${BACKUP_CONSISTENCY_ADAPTERS.join('|')} when mode is snapshot-adapter`;
    }
  } else if (value.adapter !== undefined) {
    return `${label}.adapter is only valid when mode is snapshot-adapter`;
  }
  for (const key of ['snapshottedPartitions', 'livePartitions'] as const) {
    if (
      typeof value[key] !== 'number' ||
      !Number.isInteger(value[key]) ||
      value[key] < 0
    ) {
      return `${label}.${key} must be a non-negative integer`;
    }
  }
  return null;
}

/** Compact human-readable label for CLI/status text and logs. */
export function formatBackupConsistency(consistency: BackupConsistency): string {
  const label =
    consistency.mode === 'snapshot-adapter'
      ? `snapshot-adapter:${consistency.adapter ?? 'unknown'}`
      : consistency.mode;
  const live =
    consistency.livePartitions > 0 ? ` (${consistency.livePartitions} live)` : '';
  return `${label}${live}`;
}
