import { useEffect, useState } from 'react';
import { PassphraseInput } from './PassphraseInput';
import { useI18n } from '../lib/i18n/I18nProvider';
import { type MessageKey } from '../lib/i18n/catalog';

type FileBackupTranslator = (key: MessageKey, params?: Record<string, string | number>) => string;

/**
 * GUI for the headless file-backup engine. Everything that changes data is an
 * explicit button press here: previews do not write, mirror apply and deletions
 * are separate opt-ins, and restore defaults to skipping existing files.
 */
type BusyAction =
  | 'preview'
  | 'create'
  | 'list'
  | 'verify'
  | 'restore'
  | 'prune-plan'
  | 'prune-apply'
  | 'mirror-plan'
  | 'mirror-apply'
  | null;

interface Notice {
  kind: 'ok' | 'error' | 'info';
  text: string;
  details?: string[];
}

function formatBytes(bytes?: number): string {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value >= 100 || unit === 0 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}

function formatWhen(iso: string): string {
  const parsed = Date.parse(iso);
  return Number.isNaN(parsed) ? iso : new Date(parsed).toLocaleString();
}

function splitLines(value: string): string[] {
  return value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

interface MirrorLike {
  dryRun?: boolean;
  applied?: boolean;
  added?: unknown[];
  changed?: unknown[];
  deleted?: unknown[];
  replaced?: unknown[];
  quarantined?: number;
  confirmationRequired?: boolean;
  problems?: string[];
}

function mirrorLines(report: MirrorLike, t: FileBackupTranslator): string[] {
  const params = {
    added: report.added?.length ?? 0,
    changed: report.changed?.length ?? 0,
    deleted: report.deleted?.length ?? 0,
    replaced: report.replaced?.length ?? 0
  };
  const lines = [t(report.dryRun ? 'fileBackup.mirror.headPlan' : 'fileBackup.mirror.headResult', params)];
  if (!report.applied) lines.push(t('fileBackup.mirror.notApplied'));
  if (report.quarantined && report.quarantined > 0) {
    lines.push(t('fileBackup.mirror.quarantined', { count: report.quarantined }));
  }
  if (report.confirmationRequired) {
    lines.push(t('fileBackup.mirror.confirmation'));
  }
  for (const problem of report.problems ?? []) {
    lines.push(t('fileBackup.mirror.problem', { problem }));
  }
  return lines;
}

function FileBackupView() {
  const { t } = useI18n();
  const [repo, setRepo] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [keyfile, setKeyfile] = useState('');
  const [sources, setSources] = useState<string[]>([]);
  const [excludesText, setExcludesText] = useState('');
  const [snapshots, setSnapshots] = useState<FileListRecordInfo[]>([]);
  const [snapshotId, setSnapshotId] = useState('');
  const [restoreTarget, setRestoreTarget] = useState('');
  const [includeText, setIncludeText] = useState('');
  const [overwrite, setOverwrite] = useState<'skip' | 'replace' | 'rename'>('skip');
  const [keep, setKeep] = useState(3);
  const [fastVerify, setFastVerify] = useState(false);
  const [mirrorTarget, setMirrorTarget] = useState('');
  const [applyMirror, setApplyMirror] = useState(false);
  const [allowDeletes, setAllowDeletes] = useState(false);
  const [confirmDeletes, setConfirmDeletes] = useState(false);
  const [busy, setBusy] = useState<BusyAction>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [progress, setProgress] = useState<FileBackupProgressInfo | null>(null);

  useEffect(() => window.electronAPI.onFileBackupProgress(setProgress), []);

  const keyOpts = () => ({
    ...(passphrase ? { passphrase } : {}),
    ...(keyfile ? { keyfile } : {})
  });

  const requireRepo = (): string => {
    if (!repo.trim()) throw new Error(t('fileBackup.error.chooseRepository'));
    return repo.trim();
  };

  const setRepoAndReset = (value: string): void => {
    setRepo(value);
    // Versions belong to one repository: never show the old list under a new
    // path, and never let a restore act on a version from another repo.
    setSnapshots([]);
    setSnapshotId('');
  };

  const requireSnapshot = (): string => {
    if (!snapshotId.trim()) throw new Error(t('fileBackup.error.chooseVersion'));
    return snapshotId.trim();
  };

  const requireMirrorTarget = (): string => {
    if (!mirrorTarget.trim()) throw new Error(t('fileBackup.error.chooseMirror'));
    return mirrorTarget.trim();
  };

  const perform = async (action: Exclude<BusyAction, null>, fn: () => Promise<void>): Promise<void> => {
    setBusy(action);
    setNotice(null);
    try {
      await fn();
    } catch (error) {
      setNotice({ kind: 'error', text: error instanceof Error ? error.message : String(error) });
    } finally {
      setBusy(null);
    }
  };

  const choose = async (kind: 'repo' | 'source-dir' | 'source-file' | 'keyfile' | 'restore' | 'mirror') => {
    try {
      if (kind === 'source-file' || kind === 'keyfile') {
        const picked = await window.electronAPI.selectFile({
          title: kind === 'keyfile' ? t('fileBackup.picker.keyfile') : t('fileBackup.picker.sourceFile')
        });
        if (!picked) return;
        if (kind === 'keyfile') setKeyfile(picked);
        else setSources((prev) => (prev.includes(picked) ? prev : [...prev, picked]));
      } else {
        const titles: Record<string, string> = {
          repo: t('fileBackup.picker.repo'),
          'source-dir': t('fileBackup.picker.sourceDir'),
          restore: t('fileBackup.picker.restore'),
          mirror: t('fileBackup.picker.mirror')
        };
        const picked = await window.electronAPI.selectDirectory({ title: titles[kind] });
        if (!picked) return;
        if (kind === 'repo') {
          setRepoAndReset(picked);
          // Validate the choice immediately: the versions list is the cheapest
          // check and its error says exactly why the folder cannot be used.
          await perform('list', () => refreshVersions(false));
        } else if (kind === 'source-dir') setSources((prev) => (prev.includes(picked) ? prev : [...prev, picked]));
        else if (kind === 'restore') setRestoreTarget(picked);
        else setMirrorTarget(picked);
      }
    } catch (error) {
      setNotice({
        kind: 'error',
        text: t('fileBackup.error.pickerFailed', {
          error: error instanceof Error ? error.message : String(error)
        })
      });
    }
  };

  const refreshVersions = async (silent: boolean): Promise<void> => {
    const res = await window.electronAPI.filesList({ repo: requireRepo() });
    if (!res.ok) throw new Error(res.error ?? t('fileBackup.error.readVersionsFailed'));
    setSnapshots(res.snapshots);
    if (!silent) {
      setNotice({
        kind: 'ok',
        text: t('fileBackup.notice.versionsFound', { count: res.snapshots.length })
      });
    }
  };

  const runBackup = async (preview: boolean) => {
    const repoDir = requireRepo();
    if (sources.length === 0) throw new Error(t('fileBackup.error.addSource'));
    const config = {
      type: 'backup-files' as const,
      sources,
      repo: repoDir,
      excludes: splitLines(excludesText),
      ...(mirrorTarget.trim()
        ? {
            mirror: {
              enabled: true,
              apply: !preview && applyMirror,
              path: mirrorTarget.trim(),
              deletions: allowDeletes ? ('quarantine' as const) : ('off' as const)
            }
          }
        : {})
    };
    const res = await window.electronAPI.filesBackup({
      config,
      ...keyOpts(),
      dryRun: preview,
      applyMirror: !preview && applyMirror,
      allowDeletes,
      confirmDeletes,
      deletions: allowDeletes ? 'quarantine' : 'off'
    });
    if (!res.ok) throw new Error(res.error ?? t('fileBackup.error.backupFailed'));

    if (!preview) {
      const list = await window.electronAPI.filesList({ repo: repoDir });
      if (list.ok) setSnapshots(list.snapshots);
      if (res.snapshotId) setSnapshotId(res.snapshotId);
    }
    const stats = res.manifest?.stats;
    const details = [...(res.warnings ?? [])];
    if (res.mirror) details.push(...mirrorLines(res.mirror, t));
    setNotice({
      kind: 'ok',
      text: preview
        ? t('fileBackup.notice.preview', {
            count: stats?.files ?? 0,
            size: formatBytes(stats?.logicalBytes)
          })
        : t('fileBackup.notice.saved', {
            id: res.snapshotId ?? '',
            count: stats?.files ?? 0,
            size: formatBytes(stats?.logicalBytes)
          }),
      details: details.length > 0 ? details : undefined
    });
  };

  const runVerify = async () => {
    const res = await window.electronAPI.filesVerify({
      repo: requireRepo(),
      ...keyOpts(),
      ...(snapshotId.trim() ? { id: snapshotId.trim() } : {}),
      fast: fastVerify
    });
    const details = res.problems.map((problem) => `${problem.kind}: ${problem.detail}`);
    if (!res.ok && details.length === 0) {
      details.push(res.error ?? t('fileBackup.error.verificationFailed'));
    }
    setNotice({
      kind: res.ok && details.length === 0 ? 'ok' : 'error',
      text:
        res.ok && details.length === 0
          ? res.signaturesVerified
            ? t('fileBackup.notice.verifyOkVerified', { count: res.snapshots.length })
            : t('fileBackup.notice.verifyOkUnverified', { count: res.snapshots.length })
          : t('fileBackup.notice.verifyProblems'),
      details: details.length > 0 ? details : undefined
    });
  };

  const runRestore = async () => {
    const target = restoreTarget.trim();
    if (!target) throw new Error(t('fileBackup.error.chooseRestoreTarget'));
    const res = await window.electronAPI.filesRestore({
      repo: requireRepo(),
      id: requireSnapshot(),
      target,
      include: splitLines(includeText),
      overwrite,
      ...keyOpts()
    });
    if (!res.ok) throw new Error(res.error ?? t('fileBackup.error.restoreFailed'));
    const details = [
      ...(res.skipped ?? []).map((item) =>
        t('fileBackup.restore.skipped', { path: item.path, reason: item.reason })
      ),
      ...(res.warnings ?? [])
    ];
    const handling =
      overwrite === 'skip'
        ? t('fileBackup.restore.handlingSkip')
        : overwrite === 'replace'
          ? t('fileBackup.restore.handlingReplace')
          : t('fileBackup.restore.handlingRename');
    setNotice({
      kind: 'ok',
      text: t('fileBackup.notice.restored', {
        count: res.restored?.length ?? 0,
        target: res.target ?? target,
        handling
      }),
      details: details.length > 0 ? details : undefined
    });
  };

  const runPrune = async (apply: boolean) => {
    const res = await window.electronAPI.filesPrune({
      repo: requireRepo(),
      keep,
      apply,
      ...keyOpts()
    });
    if (!res.ok) throw new Error(res.error ?? t('fileBackup.error.cleanupFailed'));
    const details = (res.eligible ?? []).map((entry) => `${entry.id}: ${entry.reason}`);
    setNotice({
      kind: 'ok',
      text: apply
        ? t('fileBackup.notice.pruned', {
            count: res.removed?.length ?? 0,
            chunks: res.chunksRemoved ?? 0
          })
        : t('fileBackup.notice.prunePlan', {
            eligible: res.eligible?.length ?? 0,
            kept: res.skipped?.length ?? 0
          }),
      details: details.length > 0 ? details : undefined
    });
  };

  const runMirror = async (apply: boolean) => {
    const res = await window.electronAPI.filesMirror({
      repo: requireRepo(),
      id: requireSnapshot(),
      target: requireMirrorTarget(),
      apply,
      allowDeletes,
      confirmDeletes,
      deletions: allowDeletes ? 'quarantine' : 'off',
      ...keyOpts()
    });
    if (!res.ok) throw new Error(res.error ?? t('fileBackup.error.mirrorRefused'));
    setNotice({
      kind: res.problems && res.problems.length > 0 ? 'error' : 'ok',
      text: apply ? t('fileBackup.notice.mirrorRan') : t('fileBackup.notice.mirrorPlan'),
      details: mirrorLines(res, t)
    });
  };

  const noticeClass = notice?.kind === 'ok' ? 'success-message' : 'error-message';

  return (
    <div className="file-backup-view">
      <div className="wizard-header">
        <h1>{t('fileBackup.title')}</h1>
        <p className="field-hint">{t('fileBackup.intro')}</p>
      </div>

      {notice && (
        <div className={noticeClass}>
          <p>{notice.text}</p>
          {notice.details && notice.details.length > 0 && (
            <ul className="file-backup-details">
              {notice.details.map((detail, index) => (
                <li key={index}>{detail}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="settings-section">
        <h2>{t('fileBackup.repo.title')}</h2>
        <p className="field-hint">{t('fileBackup.repo.hint')}</p>
        <div className="setting-item">
          <label>{t('fileBackup.repo.folder')}</label>
          <div className="file-backup-inline">
            <input
              type="text"
              value={repo}
              onChange={(event) => setRepoAndReset(event.target.value)}
              placeholder="D:\\OPBS-REPO"
              aria-label={t('fileBackup.repo.folderAria')}
            />
            <button className="btn-secondary btn-small" onClick={() => void choose('repo')} disabled={busy !== null}>
              {t('fileBackup.browse')}
            </button>
          </div>
        </div>
        <div className="setting-item">
          <label>{t('fileBackup.repo.passphrase')}</label>
          <PassphraseInput
            value={passphrase}
            onChange={setPassphrase}
            ariaLabel={t('fileBackup.repo.passphraseAria')}
            placeholder={t('fileBackup.repo.passphrasePlaceholder')}
            disabled={busy !== null}
          />
        </div>
        <div className="setting-item">
          <label>{t('fileBackup.repo.keyfile')}</label>
          <div className="file-backup-inline">
            <input
              type="text"
              value={keyfile}
              onChange={(event) => setKeyfile(event.target.value)}
              placeholder="C:\\keys\\opbs.key"
              aria-label={t('fileBackup.repo.keyfileAria')}
            />
            <button className="btn-secondary btn-small" onClick={() => void choose('keyfile')} disabled={busy !== null}>
              {t('fileBackup.browse')}
            </button>
          </div>
        </div>
      </div>

      <div className="settings-section">
        <h2>{t('fileBackup.create.title')}</h2>
        <p className="field-hint">{t('fileBackup.create.hint')}</p>
        <div className="setting-item">
          <label>{t('fileBackup.create.sources')}</label>
          <div className="wizard-actions">
            <button className="btn-secondary btn-small" onClick={() => void choose('source-dir')} disabled={busy !== null}>
              {t('fileBackup.create.addFolder')}
            </button>
            <button className="btn-secondary btn-small" onClick={() => void choose('source-file')} disabled={busy !== null}>
              {t('fileBackup.create.addFile')}
            </button>
          </div>
          {sources.length === 0 ? (
            <p className="field-hint">{t('fileBackup.create.noSources')}</p>
          ) : (
            <ul className="file-backup-sources">
              {sources.map((source) => (
                <li key={source}>
                  <span className="mono-value">{source}</span>
                  <button
                    className="btn-secondary btn-small"
                    onClick={() => setSources((prev) => prev.filter((item) => item !== source))}
                    disabled={busy !== null}
                  >
                    {t('fileBackup.create.remove')}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="setting-item">
          <label>{t('fileBackup.create.excludes')}</label>
          <textarea
            rows={3}
            value={excludesText}
            onChange={(event) => setExcludesText(event.target.value)}
            placeholder={'**\\node_modules\\**\n**\\*.tmp'}
            aria-label={t('fileBackup.create.excludesAria')}
          />
        </div>
        <div className="wizard-actions">
          <button
            className="btn-secondary"
            onClick={() => void perform('preview', () => runBackup(true))}
            disabled={busy !== null}
          >
            {busy === 'preview' ? t('fileBackup.create.previewBusy') : t('fileBackup.create.preview')}
          </button>
          <button
            className="btn-primary"
            onClick={() => void perform('create', () => runBackup(false))}
            disabled={busy !== null}
          >
            {busy === 'create' ? t('fileBackup.create.saving') : t('fileBackup.create.save')}
          </button>
        </div>
        {progress && (busy === 'preview' || busy === 'create') && (
          <div className="file-backup-progress">
            <div>{progress.phase} — {Math.round(progress.percent)}%</div>
            <div className="file-backup-progress-bar">
              <div style={{ width: `${Math.max(0, Math.min(100, progress.percent))}%` }} />
            </div>
            {progress.currentPath && <p className="field-hint mono-value">{progress.currentPath}</p>}
          </div>
        )}
      </div>

      <div className="settings-section">
        <h2>{t('fileBackup.versions.title')}</h2>
        <p className="field-hint">{t('fileBackup.versions.hint')}</p>
        <div className="wizard-actions">
          <button
            className="btn-secondary btn-small"
            onClick={() => void perform('list', () => refreshVersions(false))}
            disabled={busy !== null}
          >
            {busy === 'list' ? t('fileBackup.versions.refreshing') : t('fileBackup.versions.refresh')}
          </button>
          <label className="checkbox-label">
            <input type="checkbox" checked={fastVerify} onChange={(event) => setFastVerify(event.target.checked)} />
            {t('fileBackup.versions.quickVerify')}
          </label>
          <button
            className="btn-secondary btn-small"
            onClick={() => void perform('verify', runVerify)}
            disabled={busy !== null}
          >
            {busy === 'verify' ? t('fileBackup.versions.verifying') : t('fileBackup.versions.verify')}
          </button>
        </div>
        {snapshots.length === 0 ? (
          <p className="field-hint">{t('fileBackup.versions.empty')}</p>
        ) : (
          <table className="data-table">
            <thead>
              <tr>
                <th>{t('fileBackup.versions.table.version')}</th>
                <th>{t('fileBackup.versions.table.saved')}</th>
                <th>{t('fileBackup.versions.table.files')}</th>
                <th>{t('fileBackup.versions.table.size')}</th>
                <th>{t('fileBackup.versions.table.lockedUntil')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {snapshots.map((snapshot) => (
                <tr key={snapshot.id}>
                  <td className="mono-value">{snapshot.id}</td>
                  <td>{formatWhen(snapshot.at)}</td>
                  <td>{snapshot.files ?? 0}</td>
                  <td>{formatBytes(snapshot.bytes)}</td>
                  <td>{snapshot.lockUntil ? formatWhen(snapshot.lockUntil) : '—'}</td>
                  <td>
                    <button className="btn-secondary btn-small" onClick={() => setSnapshotId(snapshot.id)}>
                      {t('fileBackup.versions.use')}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <div className="setting-item">
          <label>{t('fileBackup.versions.selected')}</label>
          <input
            type="text"
            value={snapshotId}
            onChange={(event) => setSnapshotId(event.target.value)}
            placeholder={t('fileBackup.versions.selectedPlaceholder')}
            aria-label={t('fileBackup.versions.selectedAria')}
          />
        </div>
      </div>

      <div className="settings-section">
        <h2>{t('fileBackup.restore.title')}</h2>
        <p className="field-hint">{t('fileBackup.restore.hint')}</p>
        <div className="setting-item">
          <label>{t('fileBackup.restore.into')}</label>
          <div className="file-backup-inline">
            <input
              type="text"
              value={restoreTarget}
              onChange={(event) => setRestoreTarget(event.target.value)}
              placeholder="E:\\Restored"
              aria-label={t('fileBackup.restore.targetAria')}
            />
            <button className="btn-secondary btn-small" onClick={() => void choose('restore')} disabled={busy !== null}>
              {t('fileBackup.browse')}
            </button>
          </div>
        </div>
        <div className="setting-item">
          <label>{t('fileBackup.restore.ifExists')}</label>
          <select value={overwrite} onChange={(event) => setOverwrite(event.target.value as typeof overwrite)}>
            <option value="skip">{t('fileBackup.restore.skip')}</option>
            <option value="rename">{t('fileBackup.restore.rename')}</option>
            <option value="replace">{t('fileBackup.restore.replace')}</option>
          </select>
        </div>
        <div className="setting-item">
          <label>{t('fileBackup.restore.include')}</label>
          <textarea
            rows={2}
            value={includeText}
            onChange={(event) => setIncludeText(event.target.value)}
            placeholder={'**\\*.docx\nDocuments\\**'}
            aria-label={t('fileBackup.restore.includeAria')}
          />
        </div>
        <div className="wizard-actions">
          <button
            className="btn-primary"
            onClick={() => void perform('restore', runRestore)}
            disabled={busy !== null}
          >
            {busy === 'restore' ? t('fileBackup.restore.busy') : t('fileBackup.restore.submit')}
          </button>
        </div>
      </div>

      <div className="settings-section">
        <h2>{t('fileBackup.mirror.title')}</h2>
        <p className="field-hint">{t('fileBackup.mirror.hint')}</p>
        <div className="setting-item">
          <label>{t('fileBackup.mirror.destination')}</label>
          <div className="file-backup-inline">
            <input
              type="text"
              value={mirrorTarget}
              onChange={(event) => setMirrorTarget(event.target.value)}
              placeholder="E:\\Mirror"
              aria-label={t('fileBackup.mirror.destinationAria')}
            />
            <button className="btn-secondary btn-small" onClick={() => void choose('mirror')} disabled={busy !== null}>
              {t('fileBackup.browse')}
            </button>
          </div>
          <p className="field-hint">{t('fileBackup.mirror.destinationHint')}</p>
        </div>
        <div className="setting-item">
          <label className="checkbox-label">
            <input type="checkbox" checked={applyMirror} onChange={(event) => setApplyMirror(event.target.checked)} />
            {t('fileBackup.mirror.applyAfter')}
          </label>
        </div>
        <div className="setting-item">
          <label className="checkbox-label">
            <input type="checkbox" checked={allowDeletes} onChange={(event) => setAllowDeletes(event.target.checked)} />
            {t('fileBackup.mirror.allowRemovals')}
          </label>
        </div>
        <div className="setting-item">
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={confirmDeletes}
              onChange={(event) => setConfirmDeletes(event.target.checked)}
            />
            {t('fileBackup.mirror.confirmRemovals')}
          </label>
          <p className="field-hint">{t('fileBackup.mirror.removalsOffHint')}</p>
        </div>
        <div className="wizard-actions">
          <button
            className="btn-secondary"
            onClick={() => void perform('mirror-plan', () => runMirror(false))}
            disabled={busy !== null}
          >
            {busy === 'mirror-plan' ? t('fileBackup.planning') : t('fileBackup.mirror.plan')}
          </button>
          <button
            className="btn-danger"
            onClick={() => void perform('mirror-apply', () => runMirror(true))}
            disabled={busy !== null}
          >
            {busy === 'mirror-apply' ? t('fileBackup.mirror.applying') : t('fileBackup.mirror.apply')}
          </button>
        </div>
      </div>

      <div className="settings-section">
        <h2>{t('fileBackup.cleanup.title')}</h2>
        <p className="field-hint">{t('fileBackup.cleanup.hint')}</p>
        <div className="setting-item">
          <label>{t('fileBackup.cleanup.keep')}</label>
          <input
            type="number"
            min={0}
            value={keep}
            onChange={(event) => setKeep(Number(event.target.value))}
            aria-label={t('fileBackup.cleanup.keepAria')}
          />
        </div>
        <div className="wizard-actions">
          <button
            className="btn-secondary"
            onClick={() => void perform('prune-plan', () => runPrune(false))}
            disabled={busy !== null}
          >
            {busy === 'prune-plan' ? t('fileBackup.planning') : t('fileBackup.cleanup.plan')}
          </button>
          <button
            className="btn-danger"
            onClick={() => void perform('prune-apply', () => runPrune(true))}
            disabled={busy !== null}
          >
            {busy === 'prune-apply' ? t('fileBackup.cleanup.busy') : t('fileBackup.cleanup.submit')}
          </button>
        </div>
      </div>
    </div>
  );
}

export default FileBackupView;
