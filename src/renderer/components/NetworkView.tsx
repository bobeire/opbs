import { useState, useEffect, useCallback } from 'react';
import { useI18n } from '../lib/i18n/I18nProvider';

interface Machine {
  name: string;
  addresses: string[];
  services: string[];
}

interface Share {
  unc: string;
  name: string;
  kind: 'share' | 'admin';
  reachable: boolean;
  writable: boolean;
  remark?: string;
}

interface NetworkViewProps {
  onStartBackup: (destinationPath: string, allDisks: boolean) => void;
}

function NetworkView({ onStartBackup }: NetworkViewProps) {
  const { t } = useI18n();
  const [machines, setMachines] = useState<Machine[] | null>(null);
  const [discovering, setDiscovering] = useState(false);
  const [openHost, setOpenHost] = useState<string | null>(null);
  const [sharesByHost, setSharesByHost] = useState<Map<string, Share[]>>(new Map());
  const [loadingShares, setLoadingShares] = useState<string | null>(null);
  const [pendingTest, setPendingTest] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Map<string, { ok: boolean; error?: string }>>(new Map());
  const [customPath, setCustomPath] = useState('');
  const [customResult, setCustomResult] = useState<{ ok: boolean; error?: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const discover = useCallback(async () => {
    setDiscovering(true);
    setError(null);
    try {
      const res = await window.electronAPI.networkDiscover();
      setMachines(res.machines);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : t('network.error.discovery'));
    } finally {
      setDiscovering(false);
    }
  }, [t]);

  useEffect(() => {
    let cancelled = false;
    window.electronAPI
      .networkDiscover()
      .then((res) => {
        if (!cancelled) setMachines(res.machines);
      })
      .catch(() => {
        if (!cancelled) setError(t('network.error.discovery'));
      })
      .finally(() => {
        if (!cancelled) setDiscovering(false);
      });
    return () => {
      cancelled = true;
    };
  }, [t]);

  const toggleHost = async (host: string) => {
    if (openHost === host) {
      setOpenHost(null);
      return;
    }
    setOpenHost(host);
    if (sharesByHost.has(host)) return;
    setLoadingShares(host);
    try {
      const res = await window.electronAPI.networkShares(host);
      setSharesByHost((m) => {
        const next = new Map(m);
        next.set(host, res.shares);
        return next;
      });
    } catch {
      setSharesByHost((m) => {
        const next = new Map(m);
        next.set(host, []);
        return next;
      });
    } finally {
      setLoadingShares(null);
    }
  };

  const testShare = async (unc: string) => {
    setPendingTest(unc);
    const res = await window.electronAPI.networkTest(unc, true);
    setPendingTest(null);
    setTestResults((m) => {
      const next = new Map(m);
      next.set(unc, { ok: res.ok, error: res.error });
      return next;
    });
  };

  const applyDestination = (unc: string, allDisks: boolean) => {
    const dest = unc.endsWith('\\') ? unc + 'opbs' : unc + '\\opbs';
    onStartBackup(dest, allDisks);
  };

  const testCustom = async () => {
    setCustomResult(null);
    const res = await window.electronAPI.networkTest(customPath, true);
    setCustomResult(res.ok ? { ok: true } : { ok: false, error: res.error });
  };

  const stateFor = (unc: string) => testResults.get(unc);

  return (
    <div className="network-view">
      <div className="log-viewer-head">
        <h1>{t('network.title')}</h1>
        <div className="log-viewer-actions">
          <button className="btn-secondary btn-small" onClick={() => void discover()} disabled={discovering}>
            {discovering ? t('network.discovering') : t('network.refresh')}
          </button>
        </div>
      </div>

      {error && (
        <div className="error-message">
          <p>{error}</p>
        </div>
      )}

      <p className="field-hint">{t('network.intro')}</p>

      <div className="settings-section">
        <h2>{t('network.machines.title')}</h2>
        {discovering && <div className="table-empty">{t('network.machines.scanning')}</div>}
        {!discovering && machines && machines.length === 0 && (
          <div className="table-empty">
            {t('network.machines.none.before')}
            <code>smb://host/share</code>
            {t('network.machines.none.after')}
          </div>
        )}
        {!discovering && !machines && (
          <div className="table-empty">{t('network.machines.pressRefresh')}</div>
        )}

        {machines && machines.length > 0 && (
          <div className="net-machines">
            {machines.map((m) => (
              <div key={m.name} className="net-machine">
                <button className="net-machine-head" onClick={() => void toggleHost(m.name)}>
                  <span className="net-machine-name">{m.name}</span>
                  <span className="net-machine-meta">
                    {m.addresses.join(', ') || t('network.machines.noAddress')}
                    {m.services.length > 0
                      ? t('network.machines.services', {
                          services: m.services
                            .map((s) => s.replace(/^_/, '').replace(/\._tcp$/, ''))
                            .join(', ')
                        })
                      : ''}
                  </span>
                  <span className="net-caret">{openHost === m.name ? '▾' : '▸'}</span>
                </button>
                {openHost === m.name && (
                  <div className="net-shares">
                    {loadingShares === m.name && (
                      <div className="table-empty">{t('network.shares.listing')}</div>
                    )}
                    {sharesByHost.get(m.name)?.length === 0 && !loadingShares && (
                      <div className="table-empty">{t('network.shares.none')}</div>
                    )}
                    {sharesByHost.get(m.name)?.map((s) => {
                      const tr = stateFor(s.unc);
                      return (
                        <div key={s.unc} className="net-share">
                          <div className="net-share-main">
                            <span className={`share-dot ${s.reachable && s.writable ? 'ok' : ''}`} />
                            <code>{s.unc}</code>
                            <span className="share-kind">
                              {s.kind === 'admin'
                                ? t('network.share.kind.admin')
                                : t('network.share.kind.share')}
                            </span>
                            {tr && tr.ok && (
                              <span className="share-ok">{t('network.share.reachable')}</span>
                            )}
                            {tr && !tr.ok && (
                              <span className="share-bad">
                                {tr.error ?? t('network.share.notWritable')}
                              </span>
                            )}
                          </div>
                          <div className="net-share-actions">
                            <button className="btn-secondary btn-small" onClick={() => void testShare(s.unc)}>
                              {pendingTest === s.unc
                                ? t('network.share.testing')
                                : t('network.share.test')}
                            </button>
                            <button
                              className="btn-secondary btn-small"
                              disabled={!s.reachable && !s.writable}
                              onClick={() => applyDestination(s.unc, false)}
                            >
                              {t('network.share.backupHere')}
                            </button>
                            <button
                              className="btn-primary btn-small"
                              disabled={!s.reachable && !s.writable}
                              onClick={() => applyDestination(s.unc, true)}
                            >
                              {t('network.share.central')}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="settings-section">
        <h2>{t('network.manual.title')}</h2>
        <p className="field-hint">
          {t('network.manual.hint.before')}
          <code>\\SERVER\Share</code>
          {t('network.manual.hint.between')}
          <code>\\SERVER\Share\opbs</code>
          {t('network.manual.hint.beforeUri')}
          <code>smb://SERVER/share</code>
          {t('network.manual.hint.after')}
        </p>
        <div className="path-input">
          <input
            type="text"
            value={customPath}
            onChange={(e) => setCustomPath(e.target.value)}
            placeholder="\\\\SERVER\\Share\\opbs"
          />
          <button className="btn-secondary" onClick={() => void testCustom()} disabled={!customPath.trim()}>
            {t('network.share.test')}
          </button>
        </div>
        {customResult && (
          customResult.ok ? (
            <div className="success-message" style={{ marginTop: 8 }}>
              <p>{t('network.manual.reachable')}</p>
            </div>
          ) : (
            <div className="error-message" style={{ marginTop: 8 }}>
              <p>{customResult.error}</p>
            </div>
          )
        )}
        {customResult?.ok && (
          <div className="net-share-actions" style={{ marginTop: 10 }}>
            <button className="btn-primary" onClick={() => applyDestination(customPath, false)}>
              {t('network.share.backupHere')}
            </button>
            <button className="btn-primary" onClick={() => applyDestination(customPath, true)}>
              {t('network.manual.central')}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export default NetworkView;