/**
 * Renderer-side state/conversion for app-aware backup settings (Phase A/B/C2)
 * and result-panel provenance. The main-process validators remain the source of
 * truth; this module only shapes form state into the local job-config fields
 * (`snapshotHooks`, `snapshotAdapter`, `databaseScan`).
 */

export type DatabaseScanMode = 'off' | 'common' | 'image';
export type SnapshotAdapterType = 'postgresql' | 'mysql' | 'sqlite';
export type GuardMode = 'none' | 'adapter' | 'hooks';
export type FailurePolicy = 'fail' | 'warn';

export interface SnapshotHookPayload {
  command: string;
  args?: string[];
  cwd?: string;
  timeoutSeconds?: number;
}

export interface SnapshotHooksPayload {
  pre: SnapshotHookPayload;
  post: SnapshotHookPayload;
  onPostFailure?: FailurePolicy;
}

export interface SnapshotAdapterPayload {
  type: SnapshotAdapterType;
  connection?: {
    host?: string;
    port?: number;
    socketPath?: string;
    user?: string;
    database?: string;
    passwordFile?: string;
    ssl?: { caFile?: string; rejectUnauthorized?: boolean };
  };
  databases?: string[];
  protocol?: 'pg15' | 'legacy';
  lockMode?: 'instance' | 'flush-read-lock';
  timeoutSeconds?: number;
  onReleaseFailure?: FailurePolicy;
}

/** Local job-config fields produced by the app-aware form. */
export interface AppAwarePayload {
  snapshotHooks?: SnapshotHooksPayload;
  snapshotAdapter?: SnapshotAdapterPayload;
  databaseScan?: DatabaseScanMode;
}

export interface HookFields {
  command: string;
  argsText: string;
  cwd: string;
  timeoutSeconds: string;
}

export interface AdapterFields {
  type: SnapshotAdapterType;
  host: string;
  port: string;
  user: string;
  database: string;
  passwordFile: string;
  lockMode: 'instance' | 'flush-read-lock';
  sqliteDatabasesText: string;
  timeoutSeconds: string;
  onReleaseFailure: FailurePolicy;
  /** Preserved from loaded JSON (not edited in the compact GUI). */
  protocol?: 'pg15' | 'legacy';
  socketPath?: string;
  caFile?: string;
  rejectUnauthorized?: boolean;
}

export interface AppAwareForm {
  databaseScan: DatabaseScanMode;
  guardMode: GuardMode;
  pre: HookFields;
  post: HookFields;
  onPostFailure: FailurePolicy;
  adapter: AdapterFields;
}

export interface RendererConsistency {
  mode: string;
  adapter?: string;
  snapshottedPartitions?: number;
  livePartitions?: number;
}

export interface RendererDatabaseFootprint {
  kind: string;
  source: string;
  evidence: string;
}

export interface BackupResultSummary {
  imagePath?: string;
  consistency?: RendererConsistency;
  warnings: string[];
}

function hookFields(value: unknown): HookFields {
  const h = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const args = Array.isArray(h.args) ? h.args.filter((a): a is string => typeof a === 'string') : [];
  return {
    command: typeof h.command === 'string' ? h.command : '',
    argsText: args.join('\n'),
    cwd: typeof h.cwd === 'string' ? h.cwd : '',
    timeoutSeconds:
      typeof h.timeoutSeconds === 'number' && Number.isFinite(h.timeoutSeconds)
        ? String(h.timeoutSeconds)
        : ''
  };
}

export function defaultAppAwareForm(): AppAwareForm {
  return {
    databaseScan: 'common',
    guardMode: 'none',
    pre: { command: '', argsText: '', cwd: '', timeoutSeconds: '' },
    post: { command: '', argsText: '', cwd: '', timeoutSeconds: '' },
    onPostFailure: 'fail',
    adapter: {
      type: 'postgresql',
      host: '',
      port: '5432',
      user: '',
      database: '',
      passwordFile: '',
      lockMode: 'instance',
      sqliteDatabasesText: '',
      timeoutSeconds: '',
      onReleaseFailure: 'fail'
    }
  };
}

/** Populate the form from a loaded job config / profile / schedule. */
export function appAwareFormFromConfig(config: unknown): AppAwareForm {
  const form = defaultAppAwareForm();
  if (!config || typeof config !== 'object') return form;
  const raw = config as Record<string, unknown>;
  if (raw.databaseScan === 'off' || raw.databaseScan === 'common' || raw.databaseScan === 'image') {
    form.databaseScan = raw.databaseScan;
  }
  if (raw.snapshotHooks && typeof raw.snapshotHooks === 'object') {
    const hooks = raw.snapshotHooks as Record<string, unknown>;
    form.guardMode = 'hooks';
    form.pre = hookFields(hooks.pre);
    form.post = hookFields(hooks.post);
    form.onPostFailure = hooks.onPostFailure === 'warn' ? 'warn' : 'fail';
  } else if (raw.snapshotAdapter && typeof raw.snapshotAdapter === 'object') {
    const adapter = raw.snapshotAdapter as Record<string, unknown>;
    form.guardMode = 'adapter';
    form.adapter.type =
      adapter.type === 'mysql' || adapter.type === 'sqlite' ? adapter.type : 'postgresql';
    const connection =
      adapter.connection && typeof adapter.connection === 'object'
        ? (adapter.connection as Record<string, unknown>)
        : {};
    form.adapter.host = typeof connection.host === 'string' ? connection.host : '';
    form.adapter.port =
      typeof connection.port === 'number' && Number.isFinite(connection.port)
        ? String(connection.port)
        : form.adapter.type === 'mysql'
          ? '3306'
          : '5432';
    form.adapter.user = typeof connection.user === 'string' ? connection.user : '';
    form.adapter.database = typeof connection.database === 'string' ? connection.database : '';
    form.adapter.passwordFile =
      typeof connection.passwordFile === 'string' ? connection.passwordFile : '';
    form.adapter.lockMode = adapter.lockMode === 'flush-read-lock' ? 'flush-read-lock' : 'instance';
    form.adapter.sqliteDatabasesText = Array.isArray(adapter.databases)
      ? adapter.databases.filter((d): d is string => typeof d === 'string').join('\n')
      : '';
    form.adapter.timeoutSeconds =
      typeof adapter.timeoutSeconds === 'number' && Number.isFinite(adapter.timeoutSeconds)
        ? String(adapter.timeoutSeconds)
        : '';
    form.adapter.onReleaseFailure = adapter.onReleaseFailure === 'warn' ? 'warn' : 'fail';
    if (adapter.protocol === 'legacy' || adapter.protocol === 'pg15') {
      form.adapter.protocol = adapter.protocol;
    }
    if (typeof connection.socketPath === 'string') form.adapter.socketPath = connection.socketPath;
    if (connection.ssl && typeof connection.ssl === 'object') {
      const ssl = connection.ssl as Record<string, unknown>;
      if (typeof ssl.caFile === 'string') form.adapter.caFile = ssl.caFile;
      if (ssl.rejectUnauthorized === false) form.adapter.rejectUnauthorized = false;
    }
  }
  return form;
}

function parseOptionalInt(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : undefined;
}

function parseArgsText(text: string): string[] {
  return text.split(/\r?\n/).filter((line) => line.length > 0);
}

function parsePathsText(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

function hookPayload(fields: HookFields): SnapshotHookPayload {
  const args = parseArgsText(fields.argsText);
  const timeoutSeconds = parseOptionalInt(fields.timeoutSeconds);
  return {
    command: fields.command.trim(),
    ...(args.length > 0 ? { args } : {}),
    ...(fields.cwd.trim() ? { cwd: fields.cwd.trim() } : {}),
    ...(timeoutSeconds !== undefined ? { timeoutSeconds } : {})
  };
}

/** Convert the form state to the local job-config fields (guardMode none = omit both guards). */
export function appAwareFieldsFromForm(form: AppAwareForm): AppAwarePayload {
  const payload: AppAwarePayload = { databaseScan: form.databaseScan };
  if (form.guardMode === 'hooks') {
    payload.snapshotHooks = {
      pre: hookPayload(form.pre),
      post: hookPayload(form.post),
      ...(form.onPostFailure === 'warn' ? { onPostFailure: 'warn' as const } : {})
    };
    return payload;
  }
  if (form.guardMode === 'adapter') {
    const a = form.adapter;
    const timeoutSeconds = parseOptionalInt(a.timeoutSeconds);
    const common = {
      ...(timeoutSeconds !== undefined ? { timeoutSeconds } : {}),
      ...(a.onReleaseFailure === 'warn' ? { onReleaseFailure: 'warn' as const } : {})
    };
    if (a.type === 'sqlite') {
      payload.snapshotAdapter = {
        type: 'sqlite',
        databases: parsePathsText(a.sqliteDatabasesText),
        ...common
      };
      return payload;
    }
    const port = parseOptionalInt(a.port);
    const ssl =
      a.caFile?.trim() || a.rejectUnauthorized === false
        ? {
            ...(a.caFile?.trim() ? { caFile: a.caFile.trim() } : {}),
            ...(a.rejectUnauthorized === false ? { rejectUnauthorized: false } : {})
          }
        : undefined;
    const connection = {
      ...(a.host.trim() ? { host: a.host.trim() } : {}),
      ...(port !== undefined ? { port } : {}),
      ...(a.type === 'mysql' && a.socketPath?.trim() ? { socketPath: a.socketPath.trim() } : {}),
      ...(a.user.trim() ? { user: a.user.trim() } : {}),
      ...(a.database.trim() ? { database: a.database.trim() } : {}),
      ...(a.passwordFile.trim() ? { passwordFile: a.passwordFile.trim() } : {}),
      ...(ssl ? { ssl } : {})
    };
    if (a.type === 'mysql') {
      payload.snapshotAdapter = {
        type: 'mysql',
        connection,
        ...(a.lockMode === 'flush-read-lock' ? { lockMode: 'flush-read-lock' as const } : {}),
        ...common
      };
    } else {
      payload.snapshotAdapter = {
        type: 'postgresql',
        connection,
        ...(a.protocol === 'legacy' ? { protocol: 'legacy' as const } : {}),
        ...common
      };
    }
  }
  return payload;
}

export function formatCaptureConsistency(consistency: RendererConsistency): string {
  const label =
    consistency.mode === 'snapshot-adapter'
      ? `snapshot-adapter:${consistency.adapter ?? 'unknown'}`
      : consistency.mode;
  const live = consistency.livePartitions && consistency.livePartitions > 0
    ? ` (${consistency.livePartitions} live)`
    : '';
  return `${label}${live}`;
}
