import { useState, useEffect } from 'react';
import { useI18n } from '../lib/i18n/I18nProvider';

interface VssServiceState {
  service: string;
  displayName: string;
  state: string;
  stateCode: number;
  startType: string;
  running: boolean;
  queryError?: string;
}

interface VssWriterInfo {
  name: string;
  id?: string;
  instanceId?: string;
  state: string;
  stateCode: number;
  lastError: string;
}

interface VssProviderInfo {
  name: string;
  type?: string;
  id?: string;
  version?: string;
}

interface VssInspectResult {
  operation: 'writers';
  ok: boolean;
  writers: VssWriterInfo[];
  providers: VssProviderInfo[];
  errors: string[];
}

interface VssSmokeResult {
  operation: 'smoke-test';
  ok: boolean;
  volume?: string;
  id?: string;
  devicePath?: string;
  durationMs?: number;
  deleted?: boolean;
  deleteError?: string;
  error?: string;
}

interface VssRepairResult {
  operation: 'repair';
  ok: boolean;
  results: Array<{ dll: string; ok: boolean; skipped?: boolean; error?: string }>;
  service?: { running: boolean; state?: string; startError?: string };
  error?: string;
}

interface VssServiceControlResult {
  operation: 'start' | 'stop';
  ok: boolean;
  already?: string;
  message?: string;
  service?: { running: boolean; state?: string; startError?: string };
  error?: string;
}

interface VssViewProps {
  onComplete?: () => void;
}

function VssView({ onComplete }: VssViewProps) {
  const { t } = useI18n();
  const [status, setStatus] = useState<VssServiceState | null>(null);
  const [volumes, setVolumes] = useState<string[]>([]);
  const [selectedVolume, setSelectedVolume] = useState('');
  const [inspect, setInspect] = useState<VssInspectResult | null>(null);
  const [smoke, setSmoke] = useState<VssSmokeResult | null>(null);
  const [repair, setRepair] = useState<VssRepairResult | null>(null);
  const [control, setControl] = useState<VssServiceControlResult | null>(null);
  const [busy, setBusy] = useState<{ kind: string; label: string } | null>(null);
  const [confirmAction, setConfirmAction] = useState<null | 'stop' | 'start' | 'repair'>(null);
  const [error, setError] = useState('');

  const loadStatus = async () => {
    try {
      setStatus(await window.electronAPI.getVssStatus());
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  useEffect(() => {
    void (async () => {
      try {
        setStatus(await window.electronAPI.getVssStatus());
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : String(e));
      }
    })();
    void (async () => {
      try {
        const vols = await window.electronAPI.getVssVolumes();
        setVolumes(vols);
        setSelectedVolume((prev) => (prev && vols.includes(prev) ? prev : vols[0] ?? ''));
      } catch {
        /* leave empty */
      }
    })();
  }, []);

  const runInspect = async () => {
    setInspect(null);
    setBusy({ kind: 'inspect', label: t('vss.busy.inspect') });
    setError('');
    try {
      const r = await window.electronAPI.inspectVss();
      setInspect(r);
      setControl(null);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const runSmokeTest = async () => {
    if (!selectedVolume) return;
    setSmoke(null);
    setBusy({ kind: 'smoke', label: t('vss.busy.smoke', { volume: selectedVolume }) });
    setError('');
    try {
      const r = await window.electronAPI.vssSmokeTest(selectedVolume);
      setSmoke(r);
      setControl(null);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const runServiceControl = async (action: 'start' | 'stop') => {
    setConfirmAction(null);
    setControl(null);
    setBusy({
      kind: 'control',
      label: action === 'start' ? t('vss.busy.start') : t('vss.busy.stop')
    });
    setError('');
    try {
      const r = await window.electronAPI.vssServiceControl(action);
      setControl(r);
      await loadStatus();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const runRepair = async () => {
    setConfirmAction(null);
    setRepair(null);
    setBusy({ kind: 'repair', label: t('vss.busy.repair') });
    setError('');
    try {
      const r = await window.electronAPI.vssRepair();
      setRepair(r);
      await loadStatus();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const stateBadge = (state: string, running: boolean) => {
    if (running) return <span className="badge badge-ok">{t('vss.badge.running')}</span>;
    if (/STOPPED|DISABLED/.test(state)) return <span className="badge badge-err">{state}</span>;
    return <span className="badge badge-warn">{state}</span>;
  };

  const writerBadge = (w: VssWriterInfo) => {
    const stable = w.stateCode === 1 && /no error/i.test(w.lastError);
    if (stable) return <span className="badge badge-ok">{t('vss.badge.stable')}</span>;
    if (w.stateCode === 1)
      return <span className="badge badge-warn">{t('vss.badge.stableLastError')}</span>;
    return (
      <span className="badge badge-err">
        {w.stateCode === 0 ? t('vss.badge.unknown') : w.state}
      </span>
    );
  };

  const confirm = (action: 'stop' | 'start' | 'repair'): void => {
    if (confirmAction === action) {
      if (action === 'repair') void runRepair();
      else void runServiceControl(action);
    } else {
      setConfirmAction(action);
      window.setTimeout(() => setConfirmAction((prev) => (prev === action ? null : prev)), 5000);
    }
  };

  return (
    <div className="vss-view">
      <div className="wizard-header">
        <h1>{t('vss.title')}</h1>
        <p className="field-hint">{t('vss.intro')}</p>
      </div>

      {error && (
        <div className="error-message">
          <p>{error}</p>
        </div>
      )}

      <div className="settings-section">
        <h2>{t('vss.service.title')}</h2>
        <div className="setting-item">
          <label>{t('vss.service.state')}</label>
          {status ? (
            <span>
              {stateBadge(status.state, status.running)}
              <span className="mono-value">
                {t('vss.service.startType', { type: status.startType })}
              </span>
            </span>
          ) : (
            <span>…</span>
          )}
        </div>
        {status?.queryError && (
          <div className="error-message">
            <p>{t('vss.service.queryError', { error: status.queryError })}</p>
          </div>
        )}
        <div className="wizard-actions">
          <button className="btn-secondary btn-small" onClick={() => void loadStatus()} disabled={busy != null}>
            {t('vss.service.refresh')}
          </button>
          <button
            className="btn-secondary btn-small"
            disabled={busy != null || !status || status.running}
            onClick={() => confirm('start')}
          >
            {busy?.kind === 'control'
              ? '…'
              : confirmAction === 'start'
                ? t('vss.service.startConfirm')
                : t('vss.service.start')}
          </button>
          <button
            className="btn-danger btn-small"
            disabled={busy != null || !status || !status.running}
            onClick={() => confirm('stop')}
          >
            {busy?.kind === 'control'
              ? '…'
              : confirmAction === 'stop'
                ? t('vss.service.stopConfirm')
                : t('vss.service.stop')}
          </button>
        </div>
        {control && (
          control.ok ? (
            <div className="success-message">
              <p>
                {control.message ??
                  (control.already
                    ? t('vss.service.already', { state: control.already })
                    : t('vss.service.done'))}
              </p>
            </div>
          ) : (
            <div className="error-message">
              <p>{control.error}</p>
            </div>
          )
        )}
      </div>

      <div className="settings-section">
        <h2>{t('vss.writers.title')}</h2>
        <p className="field-hint">{t('vss.writers.hint')}</p>
        <div className="wizard-actions">
          <button className="btn-secondary btn-small" disabled={busy != null} onClick={() => void runInspect()}>
            {busy?.kind === 'inspect' ? t('vss.writers.waiting') : t('vss.writers.inspect')}
          </button>
        </div>
        {inspect && inspect.writers.length === 0 && inspect.providers.length === 0 && (
          <div className="error-message">
            <p>
              {t('vss.writers.nothingReturned', {
                details: inspect.errors.join('; ') || t('vss.writers.noneFound')
              })}
            </p>
          </div>
        )}
        {inspect && inspect.writers.length > 0 && (
          <table className="data-table">
            <thead>
              <tr>
                <th>{t('vss.writers.col.writer')}</th>
                <th>{t('vss.writers.col.state')}</th>
                <th>{t('vss.writers.col.lastError')}</th>
              </tr>
            </thead>
            <tbody>
              {inspect.writers.map((w, i) => (
                <tr key={`${w.name}-${i}`}>
                  <td>{w.name}</td>
                  <td>{writerBadge(w)}</td>
                  <td className="mono-value">{w.lastError || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {inspect && inspect.providers.length > 0 && (
          <div className="setting-item">
            <label>{t('vss.writers.providers')}</label>
            <ul>
              {inspect.providers.map((p, i) => (
                <li key={`${p.name}-${i}`}>
                  <span className="mono-value">{p.name}</span>
                  {p.version ? t('vss.writers.providerVersion', { version: p.version }) : ''}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <div className="settings-section">
        <h2>{t('vss.smoke.title')}</h2>
        <p className="field-hint">{t('vss.smoke.hint')}</p>
        <div className="setting-item">
          <label>{t('vss.smoke.volume')}</label>
          <select value={selectedVolume} onChange={(e) => setSelectedVolume(e.target.value)}>
            {volumes.length === 0 && <option value="">{t('vss.smoke.noVolumes')}</option>}
            {volumes.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
        </div>
        <div className="wizard-actions">
          <button className="btn-secondary btn-small" disabled={busy != null || !selectedVolume} onClick={() => void runSmokeTest()}>
            {busy?.kind === 'smoke' ? busy.label : t('vss.smoke.action')}
          </button>
        </div>
        {smoke &&
          (smoke.ok ? (
            <div className="success-message">
              <p>
                {t('vss.smoke.ok', {
                  volumePart: smoke.volume ? t('vss.smoke.okVolume', { volume: smoke.volume }) : '',
                  duration: smoke.durationMs ?? '?',
                  device: smoke.devicePath ?? '',
                  deleted: smoke.deleted ? t('vss.smoke.deleted') : t('vss.smoke.notDeleted')
                })}
              </p>
            </div>
          ) : (
            <div className="error-message">
              <p>
                {t('vss.smoke.failed', {
                  error: smoke.error ?? smoke.deleteError ?? t('vss.smoke.unknownError')
                })}
              </p>
            </div>
          ))}
      </div>

      <div className="settings-section">
        <h2>{t('vss.repair.title')}</h2>
        <p className="field-hint">
          {t('vss.repair.hint.before')}
          {'vssapi.dll, vss_ps.dll, vsscore.dll, vsstrace.dll'}
          {t('vss.repair.hint.after')}
        </p>
        <div className="wizard-actions">
          <button className="btn-danger btn-small" disabled={busy != null} onClick={() => confirm('repair')}>
            {busy?.kind === 'repair'
              ? busy.label
              : confirmAction === 'repair'
                ? t('vss.repair.confirm')
                : t('vss.repair.action')}
          </button>
        </div>
        {repair && (
          <div className="setting-item">
            <label>{t('vss.repair.dlls')}</label>
            <ul>
              {repair.results.map((r) => (
                <li key={r.dll}>
                  <span className="mono-value">{r.dll}</span>{' '}
                  {r.skipped ? (
                    <span className="drill-not-tested">{t('vss.repair.skipped')}</span>
                  ) : r.ok ? (
                    <span className="badge badge-ok">{t('vss.repair.ok')}</span>
                  ) : (
                    <span className="badge badge-err">
                      {t('vss.repair.failed', { error: r.error ?? '?' })}
                    </span>
                  )}
                </li>
              ))}
            </ul>
            <p className="field-hint">
              {t('vss.repair.service', {
                status: repair.service?.running
                  ? t('vss.repair.running')
                  : repair.service
                    ? t('vss.repair.notRunning')
                    : t('vss.repair.unknown')
              })}
              {repair.service?.startError
                ? t('vss.repair.detail', { detail: repair.service.startError })
                : ''}
              {repair.error ? t('vss.repair.detail', { detail: repair.error }) : ''}
            </p>
          </div>
        )}
      </div>

      {onComplete && (
        <div className="wizard-actions">
          <button className="btn-secondary" onClick={onComplete}>
            {t('vss.back')}
          </button>
        </div>
      )}

      <p className="field-hint">{t('vss.footer')}</p>
    </div>
  );
}

export default VssView;