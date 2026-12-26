import { describe, expect, it } from 'vitest';
import {
  appAwareFieldsFromForm,
  appAwareFormFromConfig,
  defaultAppAwareForm,
  formatCaptureConsistency
} from '../../src/renderer/lib/app-aware';
import { buildUnattendedBackupConfig } from '../../src/main/utils/task-scheduler';

describe('app-aware GUI form conversion', () => {
  it('defaults to common database scan with no quiesce guard', () => {
    const fields = appAwareFieldsFromForm(defaultAppAwareForm());
    expect(fields).toEqual({ databaseScan: 'common' });
    expect(fields).not.toHaveProperty('snapshotHooks');
    expect(fields).not.toHaveProperty('snapshotAdapter');
  });

  it('builds a PostgreSQL adapter payload without inline credentials', () => {
    const form = defaultAppAwareForm();
    form.guardMode = 'adapter';
    form.adapter = {
      ...form.adapter,
      type: 'postgresql',
      host: 'db.local',
      port: '5433',
      user: 'opbs',
      database: 'app',
      passwordFile: 'C:\\secret\\pg.pass',
      timeoutSeconds: '45',
      onReleaseFailure: 'warn'
    };
    expect(appAwareFieldsFromForm(form)).toEqual({
      databaseScan: 'common',
      snapshotAdapter: {
        type: 'postgresql',
        connection: {
          host: 'db.local',
          port: 5433,
          user: 'opbs',
          database: 'app',
          passwordFile: 'C:\\secret\\pg.pass'
        },
        timeoutSeconds: 45,
        onReleaseFailure: 'warn'
      }
    });
  });

  it('builds MySQL and SQLite adapter payloads with their own fields', () => {
    const mysqlForm = defaultAppAwareForm();
    mysqlForm.guardMode = 'adapter';
    mysqlForm.adapter = {
      ...mysqlForm.adapter,
      type: 'mysql',
      host: 'mysql.local',
      port: '3307',
      user: 'backup',
      database: 'app',
      passwordFile: '/run/opbs/mysql.pass',
      lockMode: 'flush-read-lock'
    };
    expect(appAwareFieldsFromForm(mysqlForm).snapshotAdapter).toEqual({
      type: 'mysql',
      connection: {
        host: 'mysql.local',
        port: 3307,
        user: 'backup',
        database: 'app',
        passwordFile: '/run/opbs/mysql.pass'
      },
      lockMode: 'flush-read-lock'
    });

    const sqliteForm = defaultAppAwareForm();
    sqliteForm.guardMode = 'adapter';
    sqliteForm.adapter = {
      ...sqliteForm.adapter,
      type: 'sqlite',
      sqliteDatabasesText: ' /var/lib/app/a.sqlite \n\n/var/lib/app/b.sqlite ',
      passwordFile: 'ignored-for-sqlite',
      timeoutSeconds: '15'
    };
    expect(appAwareFieldsFromForm(sqliteForm).snapshotAdapter).toEqual({
      type: 'sqlite',
      databases: ['/var/lib/app/a.sqlite', '/var/lib/app/b.sqlite'],
      timeoutSeconds: 15
    });
  });

  it('builds hook payloads with verbatim args and timeout', () => {
    const form = defaultAppAwareForm();
    form.guardMode = 'hooks';
    form.pre = {
      command: ' /opt/opbs/freeze ',
      argsText: '--mode\n\n  spaced arg  \ndb-1',
      cwd: '/opt/opbs',
      timeoutSeconds: '20'
    };
    form.post = { command: '/opt/opbs/release', argsText: '', cwd: '', timeoutSeconds: '' };
    form.onPostFailure = 'warn';
    expect(appAwareFieldsFromForm(form)).toEqual({
      databaseScan: 'common',
      snapshotHooks: {
        pre: {
          command: '/opt/opbs/freeze',
          args: ['--mode', '  spaced arg  ', 'db-1'],
          cwd: '/opt/opbs',
          timeoutSeconds: 20
        },
        post: { command: '/opt/opbs/release' },
        onPostFailure: 'warn'
      }
    });
  });

  it('round-trips loaded JSON/profile/schedule configs back into the form', () => {
    const config = {
      databaseScan: 'image',
      snapshotAdapter: {
        type: 'mysql',
        connection: {
          host: 'db.local',
          port: 3306,
          user: 'backup',
          database: 'app',
          passwordFile: '/etc/opbs/mysql.pass'
        },
        lockMode: 'flush-read-lock',
        timeoutSeconds: 45,
        onReleaseFailure: 'warn'
      }
    };
    const form = appAwareFormFromConfig(config);
    expect(form.databaseScan).toBe('image');
    expect(form.guardMode).toBe('adapter');
    expect(form.adapter).toMatchObject({
      type: 'mysql',
      host: 'db.local',
      port: '3306',
      user: 'backup',
      database: 'app',
      passwordFile: '/etc/opbs/mysql.pass',
      lockMode: 'flush-read-lock',
      timeoutSeconds: '45',
      onReleaseFailure: 'warn'
    });
    expect(appAwareFieldsFromForm(form)).toEqual(config);

    const advancedConfig = {
      snapshotAdapter: {
        type: 'postgresql',
        connection: {
          host: 'db.local',
          user: 'opbs',
          database: 'app',
          ssl: { caFile: '/etc/ssl/ca.pem', rejectUnauthorized: false }
        },
        protocol: 'legacy',
        timeoutSeconds: 60
      }
    };
    const advancedForm = appAwareFormFromConfig(advancedConfig);
    expect(advancedForm.adapter.protocol).toBe('legacy');
    expect(advancedForm.adapter.caFile).toBe('/etc/ssl/ca.pem');
    expect(advancedForm.adapter.rejectUnauthorized).toBe(false);
    expect(appAwareFieldsFromForm(advancedForm)).toEqual({
      databaseScan: 'common',
      snapshotAdapter: {
        type: 'postgresql',
        connection: {
          host: 'db.local',
          port: 5432,
          user: 'opbs',
          database: 'app',
          ssl: { caFile: '/etc/ssl/ca.pem', rejectUnauthorized: false }
        },
        protocol: 'legacy',
        timeoutSeconds: 60
      }
    });

    const hooksForm = appAwareFormFromConfig({
      snapshotHooks: {
        pre: { command: 'C:\\opbs\\pre.exe', args: ['freeze', 'db 1'] },
        post: { command: 'C:\\opbs\\post.exe', cwd: 'C:\\opbs' },
        onPostFailure: 'fail'
      }
    });
    expect(hooksForm.guardMode).toBe('hooks');
    expect(hooksForm.pre.argsText).toBe('freeze\ndb 1');
    expect(hooksForm.post.cwd).toBe('C:\\opbs');
    expect(appAwareFieldsFromForm(hooksForm).snapshotHooks?.onPostFailure).toBeUndefined();
  });

  it('formats capture provenance labels for the desktop result panel', () => {
    expect(formatCaptureConsistency({ mode: 'live-crash', livePartitions: 2 })).toBe(
      'live-crash (2 live)'
    );
    expect(
      formatCaptureConsistency({
        mode: 'snapshot-adapter',
        adapter: 'postgresql',
        snapshottedPartitions: 2,
        livePartitions: 0
      })
    ).toBe('snapshot-adapter:postgresql');
  });

  it('carries app-aware fields into unattended backup configs', () => {
    const adapter = {
      type: 'sqlite' as const,
      databases: ['/data/app.sqlite'],
      timeoutSeconds: 30
    };
    const hooks = {
      pre: { command: '/opt/pre', args: ['--freeze'] },
      post: { command: '/opt/post', args: [] }
    };
    const base = {
      sourceDiskIndex: 0,
      sourcePartitions: [2],
      destinationPath: 'D:\\bk',
      compressionLevel: 3,
      verificationEnabled: true,
      incremental: false
    };
    expect(
      buildUnattendedBackupConfig({
        ...base,
        snapshotAdapter: adapter,
        databaseScan: 'image'
      })
    ).toMatchObject({ snapshotAdapter: adapter, databaseScan: 'image' });
    expect(buildUnattendedBackupConfig({ ...base, snapshotHooks: hooks })).toMatchObject({
      snapshotHooks: hooks
    });
  });
});
