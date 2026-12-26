import { useI18n } from '../lib/i18n/I18nProvider';
import type {
  AppAwareForm,
  HookFields,
  SnapshotAdapterType,
  AdapterFields
} from '../lib/app-aware';

interface AppAwareFieldsProps {
  value: AppAwareForm;
  onChange: (next: AppAwareForm) => void;
}

function HookEditor({
  titleKey,
  value,
  onChange
}: {
  titleKey: 'appAware.hooks.preTitle' | 'appAware.hooks.postTitle';
  value: HookFields;
  onChange: (next: HookFields) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="app-aware-hook">
      <h4>{t(titleKey)}</h4>
      <div className="setting-item">
        <label>{t('appAware.hooks.command')}</label>
        <input
          type="text"
          value={value.command}
          onChange={(e) => onChange({ ...value, command: e.target.value })}
        />
      </div>
      <div className="setting-item">
        <label>{t('appAware.hooks.args')}</label>
        <textarea
          rows={2}
          value={value.argsText}
          onChange={(e) => onChange({ ...value, argsText: e.target.value })}
        />
      </div>
      <div className="setting-item">
        <label>{t('appAware.hooks.cwd')}</label>
        <input
          type="text"
          value={value.cwd}
          onChange={(e) => onChange({ ...value, cwd: e.target.value })}
        />
      </div>
      <div className="setting-item">
        <label>{t('appAware.timeout')}</label>
        <input
          type="number"
          min={1}
          max={600}
          value={value.timeoutSeconds}
          onChange={(e) => onChange({ ...value, timeoutSeconds: e.target.value })}
        />
      </div>
    </div>
  );
}

export function AppAwareFields({ value, onChange }: AppAwareFieldsProps) {
  const { t } = useI18n();

  const setAdapter = (patch: Partial<AdapterFields>): void =>
    onChange({ ...value, adapter: { ...value.adapter, ...patch } });

  const changeAdapterType = (type: SnapshotAdapterType): void => {
    const oldDefault =
      value.adapter.type === 'postgresql' ? '5432' : value.adapter.type === 'mysql' ? '3306' : '';
    const newDefault = type === 'postgresql' ? '5432' : type === 'mysql' ? '3306' : '';
    const port =
      value.adapter.port === oldDefault || value.adapter.port === '' ? newDefault : value.adapter.port;
    setAdapter({ type, port });
  };

  const adapter = value.adapter;

  return (
    <div className="app-aware-fields">
      <h3>{t('appAware.title')}</h3>
      <p className="field-hint">{t('appAware.localOnly')}</p>

      <div className="setting-item">
        <label>{t('appAware.databaseScan')}</label>
        <select
          value={value.databaseScan}
          onChange={(e) =>
            onChange({ ...value, databaseScan: e.target.value as AppAwareForm['databaseScan'] })
          }
        >
          <option value="common">{t('appAware.databaseScan.common')}</option>
          <option value="image">{t('appAware.databaseScan.image')}</option>
          <option value="off">{t('appAware.databaseScan.off')}</option>
        </select>
        <p className="field-hint">{t('appAware.databaseScan.hint')}</p>
      </div>

      <div className="setting-item">
        <label>{t('appAware.guard')}</label>
        <select
          value={value.guardMode}
          onChange={(e) =>
            onChange({ ...value, guardMode: e.target.value as AppAwareForm['guardMode'] })
          }
        >
          <option value="none">{t('appAware.guard.none')}</option>
          <option value="adapter">{t('appAware.guard.adapter')}</option>
          <option value="hooks">{t('appAware.guard.hooks')}</option>
        </select>
        <p className="field-hint">{t('appAware.guard.hint')}</p>
      </div>

      {value.guardMode === 'adapter' && (
        <div className="app-aware-adapter">
          <div className="setting-item">
            <label>{t('appAware.adapterType')}</label>
            <select
              value={adapter.type}
              onChange={(e) => changeAdapterType(e.target.value as SnapshotAdapterType)}
            >
              <option value="postgresql">{t('appAware.adapter.postgresql')}</option>
              <option value="mysql">{t('appAware.adapter.mysql')}</option>
              <option value="sqlite">{t('appAware.adapter.sqlite')}</option>
            </select>
          </div>

          {adapter.type === 'sqlite' ? (
            <div className="setting-item">
              <label>{t('appAware.adapter.sqliteDatabases')}</label>
              <textarea
                rows={3}
                value={adapter.sqliteDatabasesText}
                onChange={(e) => setAdapter({ sqliteDatabasesText: e.target.value })}
              />
            </div>
          ) : (
            <>
              <div className="setting-item">
                <label>{t('appAware.adapter.host')}</label>
                <input
                  type="text"
                  value={adapter.host}
                  placeholder={adapter.type === 'postgresql' ? '127.0.0.1' : 'localhost'}
                  onChange={(e) => setAdapter({ host: e.target.value })}
                />
              </div>
              <div className="setting-item">
                <label>{t('appAware.adapter.port')}</label>
                <input
                  type="number"
                  min={1}
                  max={65535}
                  value={adapter.port}
                  onChange={(e) => setAdapter({ port: e.target.value })}
                />
              </div>
              <div className="setting-item">
                <label>{t('appAware.adapter.user')}</label>
                <input
                  type="text"
                  value={adapter.user}
                  onChange={(e) => setAdapter({ user: e.target.value })}
                />
              </div>
              <div className="setting-item">
                <label>{t('appAware.adapter.database')}</label>
                <input
                  type="text"
                  value={adapter.database}
                  onChange={(e) => setAdapter({ database: e.target.value })}
                />
              </div>
              <div className="setting-item">
                <label>{t('appAware.adapter.passwordFile')}</label>
                <input
                  type="text"
                  value={adapter.passwordFile}
                  onChange={(e) => setAdapter({ passwordFile: e.target.value })}
                />
                <p className="field-hint">{t('appAware.adapter.passwordFileHint')}</p>
              </div>
              {adapter.type === 'mysql' && (
                <div className="setting-item">
                  <label>{t('appAware.adapter.lockMode')}</label>
                  <select
                    value={adapter.lockMode}
                    onChange={(e) =>
                      setAdapter({
                        lockMode: e.target.value === 'flush-read-lock' ? 'flush-read-lock' : 'instance'
                      })
                    }
                  >
                    <option value="instance">{t('appAware.adapter.lockMode.instance')}</option>
                    <option value="flush-read-lock">{t('appAware.adapter.lockMode.flush')}</option>
                  </select>
                </div>
              )}
            </>
          )}

          <div className="setting-item">
            <label>{t('appAware.timeout')}</label>
            <input
              type="number"
              min={1}
              max={600}
              value={adapter.timeoutSeconds}
              onChange={(e) => setAdapter({ timeoutSeconds: e.target.value })}
            />
          </div>
          <div className="setting-item">
            <label>{t('appAware.onReleaseFailure')}</label>
            <select
              value={adapter.onReleaseFailure}
              onChange={(e) =>
                setAdapter({ onReleaseFailure: e.target.value === 'warn' ? 'warn' : 'fail' })
              }
            >
              <option value="fail">{t('appAware.failure.fail')}</option>
              <option value="warn">{t('appAware.failure.warn')}</option>
            </select>
          </div>
        </div>
      )}

      {value.guardMode === 'hooks' && (
        <div className="app-aware-hooks">
          <HookEditor
            titleKey="appAware.hooks.preTitle"
            value={value.pre}
            onChange={(pre) => onChange({ ...value, pre })}
          />
          <HookEditor
            titleKey="appAware.hooks.postTitle"
            value={value.post}
            onChange={(post) => onChange({ ...value, post })}
          />
          <div className="setting-item">
            <label>{t('appAware.hooks.onPostFailure')}</label>
            <select
              value={value.onPostFailure}
              onChange={(e) =>
                onChange({ ...value, onPostFailure: e.target.value === 'warn' ? 'warn' : 'fail' })
              }
            >
              <option value="fail">{t('appAware.failure.fail')}</option>
              <option value="warn">{t('appAware.failure.warn')}</option>
            </select>
          </div>
          <p className="field-hint">{t('appAware.hooks.hint')}</p>
        </div>
      )}
    </div>
  );
}
