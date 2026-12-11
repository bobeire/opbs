import { useEffect, useState } from 'react';
import { PassphraseInput } from './PassphraseInput';
import { confirmReady, confirmStatus } from '../lib/passphrase';
import { useI18n } from '../lib/i18n/I18nProvider';
import { type MessageKey } from '../lib/i18n/catalog';

type BusyAction = 'open' | 'init' | 'verify' | 'prune' | 'unlock' | 'anchor' | null;

type RepoTranslator = (key: MessageKey, params?: Record<string, string | number>) => string;

function formatBytes(bytes: number): string {
  if (!bytes) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value >= 100 || unit === 0 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}

function formatDate(iso: string): string {
  const parsed = Date.parse(iso);
  return Number.isNaN(parsed) ? iso : new Date(parsed).toLocaleString();
}

function statusBadge(state: RepoImageStateInfo, t: RepoTranslator): { cls: string; label: string } {
  if (!state.filesPresent) return { cls: 'repo-badge repo-badge-err', label: t('repositories.status.filesMissing') };
  if (state.unlocked) return { cls: 'repo-badge repo-badge-warn', label: t('repositories.status.unlocked') };
  if (state.expired) {
    return {
      cls: 'repo-badge repo-badge-warn',
      label: state.lockUntil
        ? t('repositories.status.expired', { date: formatDate(state.lockUntil) })
        : t('repositories.status.noLock')
    };
  }
  return {
    cls: 'repo-badge repo-badge-ok',
    label: t('repositories.status.lockedUntil', { date: formatDate(state.lockUntil ?? '') })
  };
}

function Repositories() {
  const { t } = useI18n();
  const [dir, setDir] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [passphraseConfirm, setPassphraseConfirm] = useState('');
  const [overview, setOverview] = useState<RepoOpenResult | null>(null);
  const [busy, setBusy] = useState<BusyAction>(null);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [verifyReport, setVerifyReport] = useState<RepoVerifyResult | null>(null);
  const [pruneResult, setPruneResult] = useState<RepoPruneResult | null>(null);
  const [initLockDays, setInitLockDays] = useState('30');
  const [remoteUri, setRemoteUri] = useState('');
  const [remoteLock, setRemoteLock] = useState<'' | 'GOVERNANCE' | 'COMPLIANCE'>('');
  const [anchorTarget, setAnchorTarget] = useState('');
  const [anchorStatus, setAnchorStatus] = useState('');
  const [confirmPrune, setConfirmPrune] = useState(false);
  const [confirmUnlockAll, setConfirmUnlockAll] = useState(false);
  const [confirmUnlockRow, setConfirmUnlockRow] = useState('');

  // Streamed verify progress.
  useEffect(() => {
    if (busy !== 'verify') return;
    const off = window.electronAPI.onRepoProgress((p) => setProgress(p.message));
    return off;
  }, [busy]);

  // Remember the last opened repository and anchor target.
  useEffect(() => {
    void window.electronAPI.getSettings().then((settings) => {
      if (settings?.lastRepoDir) setDir(settings.lastRepoDir);
      if (settings?.lastRepoAnchorTarget) setAnchorTarget(settings.lastRepoAnchorTarget);
    });
  }, []);

  const fail = (message: string) => {
    setError(message);
    setNotice('');
  };

  const dirIsS3 = /^s3:\/\//i.test(dir.trim());

  const openRepo = async (showErrors = true): Promise<boolean> => {
    if (!dir) return false;
    setBusy('open');
    if (showErrors) {
      setError('');
      setNotice('');
    }
    try {
      const res = await window.electronAPI.repoOpen(dir);
      if (res.ok) {
        setOverview(res);
        if (showErrors) {
          setError('');
        }
        void window.electronAPI.updateSettings({ lastRepoDir: dir });
        return true;
      }
      setOverview(null);
      if (showErrors) fail(res.error ?? t('repositories.error.openFailed'));
      return false;
    } catch (caught) {
      setOverview(null);
      if (showErrors) fail(caught instanceof Error ? caught.message : String(caught));
      return false;
    } finally {
      setBusy(null);
    }
  };

  const pickDir = async () => {
    const picked = await window.electronAPI.selectDirectory({ title: t('repositories.selectDirectory') });
    if (picked) {
      setDir(picked);
      setOverview(null);
      setError('');
      setNotice('');
      setVerifyReport(null);
      setPruneResult(null);
    }
  };

  const initRepo = async () => {
    if (!dir) return;
    if (!confirmReady(passphrase, passphraseConfirm)) {
      setError(t('repositories.error.passphraseMismatch'));
      return;
    }
    setBusy('init');
    setError('');
    setNotice('');
    try {
      const lockDays = Number(initLockDays);
      const uri = remoteUri.trim();
      const lockMode = remoteLock || undefined;
      // For an s3:// path the target IS the storage location — the mirror
      // input is hidden and only the lock mode matters; a typed mirror URI
      // that points elsewhere is rejected server-side.
      const remote = uri
        ? { uri, ...(remoteLock ? { lockMode } : {}) }
        : dirIsS3
          ? { uri: dir.trim(), ...(lockMode ? { lockMode } : {}) }
          : undefined;
      const res = await window.electronAPI.repoInit({
        dir,
        lockDays: Number.isFinite(lockDays) && lockDays >= 0 ? lockDays : undefined,
        passphrase: passphrase || undefined,
        ...(remote ? { remote } : {})
      });
      if (!res.ok) {
        fail(res.error ?? t('repositories.error.initFailed'));
        return;
      }
      setNotice(
        res.keyfile
          ? t('repositories.notice.initializedKeyfile', { keyfile: res.keyfile })
          : t('repositories.notice.initializedPassphrase')
      );
      await openRepo(false);
    } catch (caught) {
      fail(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(null);
    }
  };

  const runVerify = async (fast: boolean) => {
    if (!dir) return;
    setBusy('verify');
    setError('');
    setNotice('');
    setVerifyReport(null);
    setProgress('');
    try {
      const res = await window.electronAPI.repoVerify({
        dir,
        fast,
        passphrase: passphrase || undefined,
        anchorTarget: anchorTarget.trim() || undefined
      });
      setVerifyReport(res);
      if (res.error) setError(res.error);
      await openRepo(false);
    } catch (caught) {
      fail(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setProgress('');
      setBusy(null);
    }
  };

  const runAuditExport = async (): Promise<void> => {
    if (!dir.trim()) return;
    setBusy('verify');
    setError('');
    setNotice('');
    try {
      const res = await window.electronAPI.repoAudit({
        dir,
        passphrase: passphrase || undefined,
        anchorTarget: anchorTarget.trim() || undefined
      });
      if (!res.ok || !res.text) {
        fail(res.error ?? t('repositories.error.openFailed'));
        return;
      }
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const target = await window.electronAPI.selectSaveFile({
        name: `opbs-repository-audit-${stamp}.txt`,
        filters: [{ name: 'Text', extensions: ['txt'] }]
      });
      if (!target) return;
      await window.electronAPI.saveTextFile(target, res.text);
      setNotice(t('repositories.notice.auditSaved', { path: target }));
    } catch (caught) {
      fail(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(null);
    }
  };

  const runAnchor = async () => {
    const target = anchorTarget.trim();
    if (!dir || !target) return;
    setBusy('anchor');
    setError('');
    setNotice('');
    setAnchorStatus('');
    try {
      const res = await window.electronAPI.repoAnchor({ dir, target });
      if (!res.ok) {
        fail(res.error ?? t('repositories.error.anchorFailed'));
        return;
      }
      setAnchorStatus(
        t('repositories.notice.anchoredStatus', {
          seq: res.seq ?? 0,
          date: formatDate(res.anchoredAt ?? '')
        })
      );
      setNotice(
        t('repositories.notice.anchored', {
          seq: res.seq ?? 0,
          bytes: res.journalBytes ?? 0,
          target: res.target ?? target
        })
      );
      void window.electronAPI.updateSettings({ lastRepoAnchorTarget: target });
    } catch (caught) {
      fail(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(null);
    }
  };

  const runPrune = async (dryRun: boolean) => {
    if (!dir) return;
    setBusy('prune');
    setError('');
    setNotice('');
    try {
      const res = await window.electronAPI.repoPrune({ dir, dryRun, passphrase: passphrase || undefined });
      if (!res.ok) {
        fail(res.error ?? t('repositories.error.pruneFailed'));
        setConfirmPrune(false);
        return;
      }
      setPruneResult(res);
      setConfirmPrune(!dryRun ? false : (res.eligible?.length ?? 0) > 0);
      if (dryRun) {
        setNotice(
          (res.eligible?.length ?? 0) > 0
            ? t('repositories.notice.pruneEligible', { count: res.eligible?.length ?? 0 })
            : t('repositories.notice.pruneNothingEligible')
        );
      } else {
        setNotice(t('repositories.notice.pruned', { count: res.removed?.length ?? 0 }));
        await openRepo(false);
      }
    } catch (caught) {
      fail(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(null);
    }
  };

  const runUnlock = async (target: string) => {
    if (!dir) return;
    setBusy('unlock');
    setError('');
    setNotice('');
    try {
      const res = await window.electronAPI.repoUnlock({ dir, target, passphrase: passphrase || undefined });
      if (!res.ok) {
        fail(res.error ?? t('repositories.error.unlockFailed'));
        return;
      }
      setNotice(
        res.unlocked && res.unlocked.length > 0
          ? t('repositories.notice.unlocked', { names: res.unlocked.join(', ') })
          : t('repositories.notice.nothingToUnlock')
      );
      await openRepo(false);
    } catch (caught) {
      fail(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setConfirmUnlockAll(false);
      setConfirmUnlockRow('');
      setBusy(null);
    }
  };

  const states = overview?.states ?? [];
  const verifying = busy === 'verify';

  const initConfirmStatus = confirmStatus(passphrase, passphraseConfirm);

  return (
    <div className="dashboard">
      <h1>{t('repositories.title')}</h1>
      <p className="field-hint">
        {t('repositories.intro.before')}
        <code>{t('repositories.verifyWord')}</code>
        {t('repositories.intro.after')}
      </p>

      <div className="settings-section">
        <div className="path-input" style={{ flex: 1, minWidth: 260 }}>
          <input
            type="text"
            value={dir}
            placeholder={t('repositories.dirPlaceholder')}
            onChange={(e) => {
              setDir(e.target.value);
              setOverview(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void openRepo();
            }}
          />
          <button onClick={() => void pickDir()}>{t('repositories.browse')}</button>
          <button className="btn-primary" disabled={!dir || busy !== null} onClick={() => void openRepo()}>
            {busy === 'open' ? t('repositories.opening') : t('repositories.open')}
          </button>
        </div>
        <div style={{ flex: 1, minWidth: 260, marginTop: 8 }}>
          <PassphraseInput
            value={passphrase}
            onChange={setPassphrase}
            placeholder={t('repositories.passphrasePlaceholder')}
            ariaLabel={t('repositories.passphraseAria')}
          />
        </div>
        {progress && <p className="field-hint">{progress}</p>}
        {error && <div className="error-message">{error}</div>}
        {notice && <div className="success-message">{notice}</div>}
      </div>

      {!overview && busy === null && (
        <div className="settings-section">
          <h3>{t('repositories.init.title')}</h3>
          <p className="field-hint">
            {dirIsS3 ? (
              <>
                {t('repositories.init.s3.before')}
                <code>opbs-repo.json</code>
                {t('repositories.init.s3.after')}
                <code>{dir.trim()}</code>
                {t('repositories.init.s3.suffix')}
              </>
            ) : (
              <>
                {t('repositories.init.local.before')}
                <code>opbs-repo.json</code>
                {t('repositories.init.local.afterRepo')}
                <code>images/</code>
                {t('repositories.init.local.afterImages')}
                <code>~/.opbs/repo-keys</code>
                {t('repositories.init.local.suffix')}
              </>
            )}
          </p>
          <div className="disk-tools-row" style={{ marginTop: 8 }}>
            <label>{t('repositories.init.confirmPassphrase')}</label>
            <PassphraseInput
              compact
              style={{ flex: 1, minWidth: 240 }}
              value={passphraseConfirm}
              onChange={setPassphraseConfirm}
              placeholder={t('repositories.init.confirmPlaceholder')}
              ariaLabel={t('repositories.init.confirmAria')}
              disabled={busy !== null}
              onEnter={() => void initRepo()}
            />
          </div>
          {initConfirmStatus === 'incomplete' && (
            <p className="passphrase-status pending">{t('repositories.init.confirmPending')}</p>
          )}
          {initConfirmStatus === 'match' && passphrase !== '' && (
            <p className="passphrase-status ok">{t('repositories.init.confirmMatch')}</p>
          )}
          {initConfirmStatus === 'mismatch' && (
            <p className="passphrase-status err">{t('repositories.init.confirmMismatch')}</p>
          )}
          <div className="disk-tools-row">
            <label>{t('repositories.init.defaultLock')}</label>
            <input
              type="number"
              min={0}
              value={initLockDays}
              onChange={(e) => setInitLockDays(e.target.value)}
              style={{ width: 90 }}
            />
            <button
              className="btn-primary"
              disabled={!dir || busy !== null || !confirmReady(passphrase, passphraseConfirm)}
              onClick={() => void initRepo()}
            >
              {busy === 'init' ? t('repositories.init.initializing') : t('repositories.init.submit')}
            </button>
          </div>
          <div className="disk-tools-row" style={{ marginTop: 8 }}>
            <label>
              {dirIsS3 ? t('repositories.init.objectLockBucket') : t('repositories.init.s3Mirror')}
            </label>
            {!dirIsS3 && (
              <input
                type="text"
                value={remoteUri}
                placeholder={t('repositories.init.mirrorPlaceholder')}
                onChange={(e) => setRemoteUri(e.target.value)}
                style={{ flex: 1, minWidth: 240 }}
              />
            )}
            <label>{t('repositories.init.objectLock')}</label>
            <select value={remoteLock} onChange={(e) => setRemoteLock(e.target.value as '' | 'GOVERNANCE' | 'COMPLIANCE')}>
              <option value="">{dirIsS3 ? t('repositories.init.none') : t('repositories.init.noneMirror')}</option>
              <option value="GOVERNANCE">{t('repositories.init.governance')}</option>
              <option value="COMPLIANCE">{t('repositories.init.compliance')}</option>
            </select>
          </div>
          <p className="field-hint">
            {dirIsS3 ? (
              <>
                {t('repositories.init.s3Hint.before')}
                <strong>{t('repositories.settingsCloudPath')}</strong>
                {t('repositories.init.s3Hint.mid')}
                <code>AWS_*</code>
                {t('repositories.init.s3Hint.after')}
              </>
            ) : (
              <>
                {t('repositories.init.mirrorHint.before')}
                <strong>{t('repositories.settingsCloudPath')}</strong>
                {t('repositories.init.mirrorHint.mid')}
                <code>AWS_*</code>
                {t('repositories.init.mirrorHint.after')}
              </>
            )}
          </p>
        </div>
      )}

      {overview && overview.header && (
        <>
          <div className="settings-section">
            <div className="repo-header-grid">
              <div>
                <span className="field-hint">{t('repositories.header.id')}</span>
                <p className="mono-value">{overview.header.id}</p>
              </div>
              <div>
                <span className="field-hint">{t('repositories.header.created')}</span>
                <p className="mono-value">{formatDate(overview.header.createdAt)}</p>
              </div>
              <div>
                <span className="field-hint">{t('repositories.header.defaultLock')}</span>
                <p className="mono-value">{t('repositories.header.days', { count: overview.header.defaultLockDays })}</p>
              </div>
              <div>
                <span className="field-hint">{t('repositories.header.journalRecords')}</span>
                <p className="mono-value">{overview.recordCount}</p>
              </div>
              <div>
                <span className="field-hint">{t('repositories.header.key')}</span>
                <p>
                  <span className={overview.keyAvailable ? 'repo-badge repo-badge-ok' : 'repo-badge repo-badge-warn'}>
                    {overview.keyAvailable ? t('repositories.header.keyAvailable') : t('repositories.header.passphraseRequired')}
                  </span>
                </p>
              </div>
              {overview.header.remote && (
                <div>
                  <span className="field-hint">
                    {overview.s3Repo ? t('repositories.header.s3Storage') : t('repositories.header.s3Mirror')}
                  </span>
                  <p className="mono-value">
                    {overview.header.remote.uri}
                    {overview.header.remote.lockMode ? ` · ${overview.header.remote.lockMode}` : ''}
                  </p>
                </div>
              )}
              <div>
                <span className="field-hint">{t('repositories.header.chain')}</span>
                <p>
                  <span className={overview.chainOk ? 'repo-badge repo-badge-ok' : 'repo-badge repo-badge-err'}>
                    {overview.chainOk ? t('repositories.header.chainIntact') : t('repositories.header.chainBroken')}
                  </span>
                  {(overview.orphanCount ?? 0) > 0 && (
                    <span className="repo-badge repo-badge-err" style={{ marginLeft: 6 }}>
                      {t('repositories.header.orphans', { count: overview.orphanCount ?? 0 })}
                    </span>
                  )}
                </p>
              </div>
            </div>
          </div>

          <div className="settings-section">
            <div className="repo-actions">
              <button disabled={busy !== null} onClick={() => void openRepo()}>
                {busy === 'open' ? t('repositories.action.refreshing') : t('repositories.action.refresh')}
              </button>
              <button className="btn-primary" disabled={busy !== null} onClick={() => void runVerify(false)}>
                {verifying ? t('repositories.action.verifying') : t('repositories.action.verifyFull')}
              </button>
              <button disabled={busy !== null} onClick={() => void runVerify(true)}>
                {t('repositories.action.verifyFast')}
              </button>
              <button disabled={busy !== null || !dir} onClick={() => void runAuditExport()}>
                {t('repositories.action.exportAudit')}
              </button>
              <button
                className={confirmPrune ? 'btn-danger' : 'btn-secondary'}
                disabled={busy !== null}
                onClick={() => {
                  if (confirmPrune) void runPrune(false);
                  else void runPrune(true);
                }}
              >
                {busy === 'prune'
                  ? t('repositories.action.pruning')
                  : confirmPrune
                    ? t('repositories.action.confirmPrune', { count: pruneResult?.eligible?.length ?? 0 })
                    : t('repositories.action.prune')}
              </button>
              <button
                className={confirmUnlockAll ? 'btn-danger' : 'btn-secondary'}
                disabled={busy !== null}
                onClick={() => {
                  if (confirmUnlockAll) void runUnlock('*');
                  else setConfirmUnlockAll(true);
                }}
              >
                {confirmUnlockAll ? t('repositories.action.confirmUnlockAll') : t('repositories.action.unlockAll')}
              </button>
              {confirmUnlockAll && (
                <button disabled={busy !== null} onClick={() => setConfirmUnlockAll(false)}>
                  {t('repositories.action.cancel')}
                </button>
              )}
            </div>

            <div className="path-input" style={{ flex: 1, minWidth: 260, marginTop: 8 }}>
              <input
                type="text"
                value={anchorTarget}
                placeholder={t('repositories.anchor.placeholder')}
                onChange={(e) => setAnchorTarget(e.target.value)}
              />
              <button
                className="btn-secondary"
                disabled={busy !== null || !anchorTarget.trim()}
                onClick={() => void runAnchor()}
              >
                {busy === 'anchor' ? t('repositories.anchor.anchoring') : t('repositories.anchor.submit')}
              </button>
            </div>
            <p className="field-hint">
              {t('repositories.anchor.hint.before')}
              <strong>{t('repositories.verifyWord')}</strong>
              {t('repositories.anchor.hint.after')}
              {anchorStatus && <span className="mono-value"> — {anchorStatus}</span>}
            </p>

            {verifying && <p className="field-hint">{progress || t('repositories.working')}</p>}

            {verifyReport && !verifyReport.error && (
              <div className={`disk-tools-output ${verifyReport.ok ? 'ok' : 'err'}`}>
                <p className="disk-tools-output-head">
                  {verifyReport.ok
                    ? t('repositories.verify.ok')
                    : t('repositories.verify.problems', { count: verifyReport.problems.length })}
                </p>
                <p className="field-hint">
                  {verifyReport.signaturesVerified
                    ? t('repositories.verify.signaturesVerified')
                    : t('repositories.verify.signaturesUnverified')}
                  {verifyReport.anchor &&
                    (verifyReport.anchor.ok
                      ? t('repositories.verify.anchorOk', {
                          seq: verifyReport.anchor.seq,
                          date: formatDate(verifyReport.anchor.anchoredAt)
                        })
                      : t('repositories.verify.anchorFailed'))}
                </p>
                {verifyReport.problems.length > 0 && (
                  <ul className="repo-problem-list">
                    {verifyReport.problems.map((problem, index) => (
                      <li key={`${problem.kind}-${index}`}>
                        <strong>{problem.kind}</strong>: {problem.detail}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {pruneResult?.dryRun && (
              <div className="disk-tools-output ok">
                <p className="disk-tools-output-head">{t('repositories.prune.dryRun')}</p>
                {(pruneResult.eligible ?? []).length > 0 && (
                  <>
                    <p className="field-hint">{t('repositories.prune.eligible')}</p>
                    <ul className="repo-problem-list">
                      {(pruneResult.eligible ?? []).map((entry) => (
                        <li key={entry.name}>
                          {entry.name} — {entry.reason} ({formatBytes(entry.bytes)})
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                {(pruneResult.skipped ?? []).length > 0 && (
                  <>
                    <p className="field-hint">{t('repositories.prune.kept')}</p>
                    <ul className="repo-problem-list">
                      {(pruneResult.skipped ?? []).map((entry) => (
                        <li key={entry.name}>
                          {entry.name} — {entry.reason}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </div>
            )}
          </div>

          <div className="settings-section">
            <h3>{t('repositories.images.title')}</h3>
            {states.length === 0 ? (
              <p className="table-empty">{t('repositories.images.empty')}</p>
            ) : (
              <div className="mbr-table-wrap">
                <table className="mbr-table">
                  <thead>
                    <tr>
                      <th>{t('repositories.table.image')}</th>
                      <th>{t('repositories.table.created')}</th>
                      <th>{t('repositories.table.size')}</th>
                      <th>{t('repositories.table.base')}</th>
                      <th>{t('repositories.table.status')}</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {states.map((state) => {
                      const badge = statusBadge(state, t);
                      return (
                        <tr key={state.name}>
                          <td className="repo-name-cell">{state.name}</td>
                          <td>{formatDate(state.created)}</td>
                          <td>{formatBytes(state.bytes)}</td>
                          <td>{state.base ?? '—'}</td>
                          <td>
                            <span className={badge.cls}>{badge.label}</span>
                          </td>
                          <td>
                            <button
                              className={`btn-small ${confirmUnlockRow === state.name ? 'btn-danger' : ''}`}
                              disabled={busy !== null || state.unlocked}
                              onClick={() => {
                                if (confirmUnlockRow === state.name) void runUnlock(state.name);
                                else setConfirmUnlockRow(state.name);
                              }}
                            >
                              {state.unlocked
                                ? t('repositories.row.unlocked')
                                : confirmUnlockRow === state.name
                                  ? t('repositories.row.confirmUnlock')
                                  : t('repositories.row.unlock')}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <p className="field-hint" style={{ marginTop: 8 }}>
              {t('repositories.footer.before')}
              <strong>{t('repositories.verifyWord')}</strong>
              {t('repositories.footer.mid')}
              <code> --repo &lt;dir&gt;</code>
              {t('repositories.footer.after')}
            </p>
          </div>
        </>
      )}
    </div>
  );
}

export default Repositories;
