import { useEffect, useRef, useState } from 'react';
import { PassphraseInput } from './PassphraseInput';
import { useI18n } from '../lib/i18n/I18nProvider';

type Step = 'source' | 'target' | 'plan' | 'options' | 'run' | 'done';
const STEP_ORDER: Step[] = ['source', 'target', 'plan', 'options', 'run'];

interface MigrateWizardProps {
  onComplete: () => void;
}

interface ImagePartitionInfo {
  index: number;
  size: number;
  fsType?: string;
}

interface ImageInfo {
  partitions: ImagePartitionInfo[];
  encrypted?: boolean;
}

function formatSize(bytes: number): string {
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 100 || unit === 0 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}

function MigrateWizard({ onComplete }: MigrateWizardProps) {
  const { t } = useI18n();
  const [step, setStep] = useState<Step>('source');
  const [mode, setMode] = useState<'live' | 'image'>('live');

  // Image source
  const [imagePath, setImagePath] = useState('');
  const [imageInfo, setImageInfo] = useState<ImageInfo | null>(null);
  const [imageLoading, setImageLoading] = useState(false);
  const [imageError, setImageError] = useState<string | null>(null);
  const [partitionIndex, setPartitionIndex] = useState(0);
  const [passphrase, setPassphrase] = useState('');

  // Profile picker
  const [profiles, setProfiles] = useState<string[]>([]);
  const [profile, setProfile] = useState('');
  const [profilesLoading, setProfilesLoading] = useState(false);
  const [profilesError, setProfilesError] = useState<string | null>(null);

  const [target, setTarget] = useState('');
  const [targetError, setTargetError] = useState<string | null>(null);
  const [checkingTarget, setCheckingTarget] = useState(false);

  // Plan
  const [planResult, setPlanResult] = useState<MigratePlanResult | null>(null);
  const [planning, setPlanning] = useState(false);
  const [planError, setPlanError] = useState<string | null>(null);

  // Options
  const [execute, setExecute] = useState(true);
  const [registry, setRegistry] = useState(false);
  const [rewriteOwner, setRewriteOwner] = useState(true);
  const [merge, setMerge] = useState(false);
  const [resume, setResume] = useState(false);
  const [noVerify, setNoVerify] = useState(false);

  // Run
  const [running, setRunning] = useState(false);
  const [runResult, setRunResult] = useState<MigrateRunResult | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const [journal, setJournal] = useState<{ copied: number; bytes: number }>({ copied: 0, bytes: 0 });
  const [logs, setLogs] = useState<string[]>([]);
  const logsRef = useRef<HTMLPreElement | null>(null);

  const spec = (): MigrateSourceSpec =>
    mode === 'live'
      ? { live: true }
      : { imagePath, partitionIndex, ...(passphrase ? { passphrase } : {}) };

  const plan = planResult?.plan;
  const refusalCount = planResult?.refusals ?? plan?.refusals?.length ?? 0;
  const elevated = !!planResult?.elevated;

  const resetPlan = (): void => {
    setPlanResult(null);
    setPlanError(null);
    setRunResult(null);
    setRunError(null);
  };

  // Live progress: journal counts during execute, CLI stderr lines any time.
  useEffect(() => {
    const cleanup = window.electronAPI.onMigrateProgress((event) => {
      if (event.kind === 'journal') {
        setJournal({ copied: event.copied, bytes: event.bytes });
      } else if (event.kind === 'log') {
        setLogs((prev) => [...prev, event.line].slice(-400));
      }
    });
    return cleanup;
  }, []);

  useEffect(() => {
    if (logsRef.current) logsRef.current.scrollTop = logsRef.current.scrollHeight;
  }, [logs]);

  const loadProfiles = async (source: MigrateSourceSpec): Promise<void> => {
    setProfilesLoading(true);
    setProfilesError(null);
    try {
      const res = await window.electronAPI.migrateProfiles(source);
      if (res.ok) {
        setProfiles(res.profiles);
        if (res.profiles.length > 0 && !res.profiles.includes(profile)) {
          setProfile(res.profiles[0]);
        }
      } else {
        setProfiles([]);
        setProfilesError(res.error ?? t('migrate.error.listProfiles'));
      }
    } catch (error: unknown) {
      setProfiles([]);
      setProfilesError(error instanceof Error ? error.message : String(error));
    } finally {
      setProfilesLoading(false);
    }
  };

  useEffect(() => {
    // Deferred so the initial profile load never sets state synchronously
    // inside the effect body (react-hooks/setState-in-effect).
    const timer = setTimeout(() => {
      void loadProfiles({ live: true });
    }, 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pickImage = async (): Promise<void> => {
    const file = await window.electronAPI.selectFile({
      title: t('migrate.picker.imageTitle'),
      filters: [{ name: t('migrate.picker.imageFilter'), extensions: ['opbs', 'mrimg', 'mrimgx'] }]
    });
    if (!file) return;
    setImagePath(file);
    setImageInfo(null);
    setImageError(null);
    setPartitionIndex(0);
    resetPlan();
    setImageLoading(true);
    try {
      const info: ImageInfo = await window.electronAPI.getImageInfo(file);
      setImageInfo(info);
      const parts: ImagePartitionInfo[] = info?.partitions ?? [];
      if (parts.length > 0) setPartitionIndex(Number(parts[0].index ?? 0));
      if (parts.length === 0) setImageError(t('migrate.error.noPartitions'));
    } catch (error: unknown) {
      setImageError(error instanceof Error ? error.message : String(error));
    } finally {
      setImageLoading(false);
    }
  };

  const runPlan = async (): Promise<void> => {
    setPlanning(true);
    setPlanError(null);
    setPlanResult(null);
    try {
      const res = await window.electronAPI.migratePlan({
        source: spec(),
        profile,
        ...(target ? { target } : {})
      });
      if (res.ok && res.plan) {
        setPlanResult(res);
      } else {
        setPlanError(res.error ?? t('migrate.error.planningFailed'));
      }
    } catch (error: unknown) {
      setPlanError(error instanceof Error ? error.message : String(error));
    } finally {
      setPlanning(false);
    }
  };

  // Build the plan as soon as the plan step is reached (once). Deferred so
  // runPlan's first setState isn't synchronous inside the effect body.
  useEffect(() => {
    if (step !== 'plan' || planResult || planning || planError) return;
    const timer = setTimeout(() => {
      void runPlan();
    }, 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, planResult, planError]);

  const cancelPlanning = async (): Promise<void> => {
    await window.electronAPI.migrateCancel();
  };

  const startRun = async (): Promise<void> => {
    setRunning(true);
    setRunError(null);
    setRunResult(null);
    setLogs([]);
    setJournal({ copied: 0, bytes: 0 });
    try {
      const res = await window.electronAPI.migrateRun({
        source: spec(),
        profile,
        target,
        ...(plan?.planHash ? { planHash: plan.planHash } : {}),
        execute: true,
        registry: registry && elevated,
        noOwner: !rewriteOwner,
        ...(merge ? { merge: true } : {}),
        ...(resume ? { resume: true } : {}),
        ...(noVerify ? { noVerify: true } : {})
      });
      setRunResult(res);
      if (!res.ok && res.error) setRunError(res.error);
    } catch (error: unknown) {
      setRunError(error instanceof Error ? error.message : String(error));
    } finally {
      setRunning(false);
    }
  };

  const openArtifact = (p?: string): void => {
    if (p) void window.electronAPI.openPath(p);
  };

  const renderProfilePicker = (autoLoadLabel?: string) => (
    <div className="setting-item">
      <label>{t('migrate.profile.label')}</label>
      <div style={{ display: 'flex', gap: 8 }}>
        <select
          value={profile}
          onChange={(e) => {
            setProfile(e.target.value);
            resetPlan();
          }}
          disabled={profilesLoading || profiles.length === 0}
          style={{ flex: 1 }}
        >
          {profiles.length === 0 && <option value="">{profilesLoading ? t('migrate.profile.loading') : t('migrate.profile.noneLoaded')}</option>}
          {profiles.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
        <button
          className="btn-secondary"
          onClick={() => void loadProfiles(spec())}
          disabled={profilesLoading}
        >
          {profilesLoading ? t('migrate.profile.loading') : autoLoadLabel ?? t('migrate.profile.refresh')}
        </button>
      </div>
      {profilesError && <div className="error-message">{profilesError}</div>}
      {!profilesLoading && profiles.length === 0 && !profilesError && (
        <p className="field-hint">{t('migrate.profile.noneFound')}</p>
      )}
    </div>
  );

  const renderSourceStep = () => (
    <div className="wizard-step">
      <h2>{t('migrate.source.title')}</h2>
      <p className="field-hint">{t('migrate.source.hint')}</p>

      <div className="setting-item">
        <label className="checkbox-label">
          <input
            type="radio"
            checked={mode === 'live'}
            onChange={() => {
              setMode('live');
              resetPlan();
            }}
          />{' '}
          {t('migrate.source.live')}
        </label>
        <label className="checkbox-label">
          <input
            type="radio"
            checked={mode === 'image'}
            onChange={() => {
              setMode('image');
              resetPlan();
            }}
          />{' '}
          {t('migrate.source.image')}
        </label>
      </div>

      {mode === 'image' && (
        <>
          <div className="setting-item">
            <label>{t('migrate.source.imageFile')}</label>
            <div className="path-input">
              <input
                type="text"
                value={imagePath}
                readOnly
                placeholder={t('migrate.source.imagePlaceholder')}
              />
              <button onClick={() => void pickImage()} disabled={imageLoading}>
                {t('migrate.browse')}
              </button>
            </div>
            {imageLoading && <p className="field-hint">{t('migrate.source.readingHeader')}</p>}
            {imageError && <div className="error-message">{imageError}</div>}
          </div>
          {(imageInfo?.partitions?.length ?? 0) > 0 && (
            <div className="setting-item">
              <label>{t('migrate.source.partitionLabel')}</label>
              <select
                value={partitionIndex}
                onChange={(e) => {
                  setPartitionIndex(Number(e.target.value));
                  resetPlan();
                }}
              >
                {imageInfo!.partitions.map((p) => (
                  <option key={p.index} value={p.index}>
                    {t('migrate.source.partitionOption', {
                      index: p.index,
                      size: formatSize(Number(p.size) || 0),
                      fs: p.fsType ? ` — ${p.fsType}` : ''
                    })}
                  </option>
                ))}
              </select>
            </div>
          )}
          {imageInfo?.encrypted && (
            <div className="setting-item">
              <label>{t('migrate.source.passphraseLabel')}</label>
              <PassphraseInput
                value={passphrase}
                onChange={setPassphrase}
                placeholder={t('migrate.source.passphrasePlaceholder')}
                ariaLabel={t('migrate.source.passphraseAria')}
              />
            </div>
          )}
        </>
      )}

      {renderProfilePicker(mode === 'image' ? t('migrate.source.listProfiles') : undefined)}

      <div className="wizard-actions">
        <button
          className="btn-primary"
          disabled={!profile || (mode === 'image' && (!imagePath || profilesLoading))}
          onClick={() => setStep('target')}
        >
          {t('migrate.next')}
        </button>
      </div>
    </div>
  );

  const renderTargetStep = () => (
    <div className="wizard-step">
      <h2>{t('migrate.target.title')}</h2>
      <p className="field-hint">
        {t('migrate.target.hintBefore')}<strong>{t('migrate.target.hintExisting')}</strong>{t('migrate.target.hintMid')}<code>C:\Users\&lt;name&gt;</code>{t('migrate.target.hintAfter')}
      </p>
      <div className="setting-item">
        <label>{t('migrate.target.label')}</label>
        <div className="path-input">
          <input
            type="text"
            value={target}
            onChange={(e) => {
              setTarget(e.target.value);
              setTargetError(null);
              resetPlan();
            }}
            placeholder="C:\Users\Alice"
          />
          <button
            onClick={() =>
              void window.electronAPI.selectDirectory({ title: t('migrate.target.pickerTitle') }).then((dir) => {
                if (dir) {
                  setTarget(dir);
                  setTargetError(null);
                  resetPlan();
                }
              })
            }
          >
            {t('migrate.browse')}
          </button>
        </div>
      </div>
      {targetError && (
        <div className="error-message">
          <p>[target-profile-missing] {targetError}</p>
        </div>
      )}
      <div className="wizard-actions">
        <button className="btn-secondary" onClick={() => setStep('source')}>
          {t('migrate.back')}
        </button>
        <button
          className="btn-primary"
          disabled={!target.trim() || checkingTarget}
          onClick={() => {
            const candidate = target.trim().replace(/^"|"$/g, '');
            setCheckingTarget(true);
            setTargetError(null);
            void window.electronAPI
              .pathIsDirectory(candidate)
              .then((ok) => {
                setCheckingTarget(false);
                if (!ok) {
                  setTargetError(t('migrate.target.missing', { path: candidate }));
                  return;
                }
                setStep('plan');
              })
              .catch(() => {
                setCheckingTarget(false);
                setTargetError(t('migrate.target.checkFailed', { path: candidate }));
              });
          }}
        >
          {checkingTarget ? t('migrate.checking') : t('migrate.next')}
        </button>
      </div>
    </div>
  );

  const renderPlanStep = () => (
    <div className="wizard-step">
      <h2>{t('migrate.plan.title')}</h2>
      {planError && (
        <>
          <div className="error-message">{planError}</div>
          <div className="wizard-actions">
            <button className="btn-secondary" onClick={() => setStep('target')}>
              {t('migrate.back')}
            </button>
            <button className="btn-primary" onClick={() => void runPlan()}>
              {t('migrate.plan.tryAgain')}
            </button>
          </div>
        </>
      )}
      {planning && (
        <>
          <p className="field-hint">
            {t('migrate.plan.building')}
          </p>
          <div className="wizard-actions">
            <button className="btn-secondary" onClick={() => void cancelPlanning()}>
              {t('migrate.cancel')}
            </button>
          </div>
        </>
      )}
      {plan && !planning && (
        <>
          <div className="summary">
            <ul>
              <li>
                {t('migrate.plan.summaryFiles', { count: plan.totalItems, size: formatSize(plan.totalBytes) })}
              </li>
              <li>
                {t('migrate.plan.sourceLabel', { source: plan.sourceLabel })}<strong>{plan.profile}</strong> ({plan.profileRelPath})
              </li>
              <li>
                {t('migrate.plan.hashLabel')} <span className="mono-value">{plan.planHash ?? t('migrate.plan.missing')}</span>
              </li>
              <li>
                {elevated
                  ? t('migrate.plan.elevated')
                  : t('migrate.plan.notElevated')}
              </li>
            </ul>
          </div>

          {refusalCount > 0 && (
            <>
              <div className="error-message">
                <strong>
                  {t('migrate.plan.refusals', { count: refusalCount })}
                </strong>
                {plan.refusals.map((r, i) => (
                  <p key={i}>
                    [{r.reason}] {r.detail}
                  </p>
                ))}
              </div>
            </>
          )}

          <table className="backup-table">
            <thead>
              <tr>
                <th>{t('migrate.plan.col.entry')}</th>
                <th>{t('migrate.plan.col.files')}</th>
                <th>{t('migrate.plan.col.size')}</th>
              </tr>
            </thead>
            <tbody>
              {plan.entries.map((entry) => (
                <tr key={entry.sourceRelPath}>
                  <td>
                    {entry.sourceRelPath}
                    {entry.category === 'app-store' && entry.appId ? ` · ${entry.appId}` : ''}
                    {entry.capped ? t('migrate.plan.capped') : ''}
                  </td>
                  <td>{entry.itemCount}</td>
                  <td>{formatSize(entry.bytes)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          {plan.stores.some((s) => (s.registry?.length ?? 0) > 0) && (
            <div className="summary">
              <h3>{t('migrate.plan.registryTitle')}</h3>
              <ul>
                {plan.stores
                  .filter((s) => (s.registry?.length ?? 0) > 0)
                  .map((s) => (
                    <li key={s.appId}>
                      {t('migrate.plan.registryItem', { app: s.appName, count: s.registry!.length })}
                    </li>
                  ))}
              </ul>
            </div>
          )}

          {plan.reinstallHints.length > 0 && (
            <div className="summary">
              <h3>{t('migrate.plan.reinstallTitle')}</h3>
              <ul>
                {plan.reinstallHints.map((hint) => (
                  <li key={hint.appId}>
                    <code>{hint.winget ? `winget install ${hint.winget}` : t('migrate.plan.noWinget', { name: hint.name })}</code>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {plan.phaseNotes.length > 0 && (
            <div className="summary">
              <h3>{t('migrate.notes')}</h3>
              <ul>
                {plan.phaseNotes.map((note, i) => (
                  <li key={i}>{note}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="wizard-actions">
            <button className="btn-secondary" onClick={() => setStep('target')}>
              {t('migrate.back')}
            </button>
            <button className="btn-secondary" onClick={() => void runPlan()}>
              {t('migrate.plan.rebuild')}
            </button>
            <button className="btn-primary" onClick={() => setStep('options')}>
              {t('migrate.next')}
            </button>
          </div>
        </>
      )}
    </div>
  );

  const renderOptionsStep = () => (
    <div className="wizard-step">
      <h2>{t('migrate.options.title')}</h2>

      {refusalCount > 0 && (
        <div className="error-message">
          {t('migrate.options.refusals', { count: refusalCount })}
        </div>
      )}

      <div className="setting-item">
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={execute && refusalCount === 0}
            disabled={refusalCount > 0}
            onChange={(e) => setExecute(e.target.checked)}
          />
          {t('migrate.options.execute')}
        </label>
      </div>

      <div className="setting-item">
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={registry && elevated}
            disabled={!elevated}
            onChange={(e) => setRegistry(e.target.checked)}
          />
          {t('migrate.options.registry')}
        </label>
        {!elevated && (
          <p className="field-hint">
            {t('migrate.options.registryHint')}
          </p>
        )}
      </div>

      <div className="setting-item">
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={rewriteOwner}
            onChange={(e) => setRewriteOwner(e.target.checked)}
          />
          {t('migrate.options.rewriteOwner')}
        </label>
        <p className="field-hint">{t('migrate.options.rewriteOwnerHint')}</p>
      </div>

      <details>
        <summary>{t('migrate.options.advanced')}</summary>
        <div className="setting-item">
          <label className="checkbox-label">
            <input type="checkbox" checked={merge} onChange={(e) => setMerge(e.target.checked)} />
            {t('migrate.options.merge')}
          </label>
        </div>
        <div className="setting-item">
          <label className="checkbox-label">
            <input type="checkbox" checked={resume} onChange={(e) => setResume(e.target.checked)} />
            {t('migrate.options.resume')}
          </label>
        </div>
        <div className="setting-item">
          <label className="checkbox-label">
            <input type="checkbox" checked={noVerify} onChange={(e) => setNoVerify(e.target.checked)} />
            {t('migrate.options.noVerify')}
          </label>
        </div>
      </details>

      <div className="field-hint">
        {t('migrate.options.targetBefore')}<code>{target}</code>{t('migrate.options.targetAfter')}
      </div>

      <div className="wizard-actions">
        <button className="btn-secondary" onClick={() => setStep('plan')}>
          {t('migrate.back')}
        </button>
        {execute && refusalCount === 0 ? (
          <button
            className="btn-primary"
            onClick={() => {
              setStep('run');
              void startRun();
            }}
          >
            {t('migrate.options.start')}
          </button>
        ) : (
          <button className="btn-primary" onClick={() => setStep('done')}>
            {t('migrate.options.finishPlanOnly')}
          </button>
        )}
      </div>
    </div>
  );

  const renderReportBody = (report: MigrateReportInfo) => (
    <>
      <div className="summary">
        <ul>
          <li>
            {t('migrate.report.copied', { count: report.summary.copied, size: formatSize(report.summary.bytesCopied) })}
          </li>
          <li>
            {t('migrate.report.verify', { checked: report.summary.verifyChecked, mismatches: report.summary.verifyMismatches })}
          </li>
          {report.summary.skippedResume > 0 && <li>{t('migrate.report.resumeSkipped', { count: report.summary.skippedResume })}</li>}
          {report.summary.failed > 0 && <li>{t('migrate.report.failed', { count: report.summary.failed })}</li>}
          {(report.registry?.length ?? 0) > 0 && (
            <li>
              {t('migrate.report.registry', { copied: report.summary.registryCopied, failed: report.summary.registryFailed })}
            </li>
          )}
          {report.owner && (
            <li>
              {t('migrate.report.ownerRewrite', { status: report.owner.status })}
              {report.owner.sid ? t('migrate.report.ownerSid', { sid: report.owner.sid, roots: report.owner.roots }) : ''}
              {report.owner.detail ? ` — ${report.owner.detail}` : ''}
            </li>
          )}
        </ul>
      </div>

      {(report.registry?.length ?? 0) > 0 && (
        <table className="backup-table">
          <thead>
            <tr>
              <th>{t('migrate.report.col.registryKey')}</th>
              <th>{t('migrate.report.col.status')}</th>
            </tr>
          </thead>
          <tbody>
            {report.registry!.map((outcome, i) => (
              <tr key={i}>
                <td>
                  {t('migrate.report.registryEntry', { app: outcome.appName ?? outcome.appId ?? t('migrate.report.app'), key: outcome.key })}
                </td>
                <td>
                  {outcome.status}
                  {outcome.detail ? ` — ${outcome.detail}` : ''}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {report.notes.length > 0 && (
        <div className="summary">
          <h3>{t('migrate.notes')}</h3>
          <ul>
            {report.notes.map((note, i) => (
              <li key={i}>{note}</li>
            ))}
          </ul>
        </div>
      )}

      {(report.artifacts.reportPath || report.artifacts.wingetPath) && (
        <div className="setting-item">
          <label>{t('migrate.report.artifactsLabel')}</label>
          {report.artifacts.reportPath && (
            <p className="field-hint">
              <button className="btn-secondary btn-small" onClick={() => openArtifact(report.artifacts.reportPath)}>
                {t('migrate.report.openReport')}
              </button>{' '}
              <code>{report.artifacts.reportPath}</code>
            </p>
          )}
          {report.artifacts.wingetPath && (
            <p className="field-hint">
              <button className="btn-secondary btn-small" onClick={() => openArtifact(report.artifacts.wingetPath)}>
                {t('migrate.report.openWinget')}
              </button>{' '}
              {t('migrate.report.applyWingetBefore')}<code>winget import</code>{t('migrate.report.applyWingetAfter')}
            </p>
          )}
        </div>
      )}
    </>
  );

  const renderRunStep = () => {
    const report = runResult?.kind === 'report' ? (runResult.result as MigrateReportInfo) : null;
    if (running || (!runResult && !runError)) {
      return (
        <div className="wizard-step">
          <h2>{t('migrate.run.title')}</h2>
          <div className="summary">
            <ul>
              <li>
                {t('migrate.run.progress', { count: journal.copied, size: formatSize(journal.bytes) })}
              </li>
              <li>{t('migrate.run.journalHint')}</li>
            </ul>
          </div>
          <pre
            ref={logsRef}
            style={{
              maxHeight: 220,
              overflowY: 'auto',
              background: 'var(--bg-inset, #111)',
              color: 'var(--text-secondary, #aaa)',
              padding: 12,
              borderRadius: 6,
              fontSize: 12,
              whiteSpace: 'pre-wrap'
            }}
          >
            {logs.length > 0 ? logs.join('\n') : t('migrate.run.starting')}
          </pre>
          <div className="wizard-actions">
            <button
              className="btn-secondary"
              onClick={() => void window.electronAPI.migrateCancel()}
              disabled={!running}
            >
              {t('migrate.cancel')}
            </button>
          </div>
        </div>
      );
    }

    if (runResult?.ok && report) {
      return (
        <div className="wizard-step">
          <h2>{t('migrate.run.completeTitle')}</h2>
          <div className="success-message">
            <p>
              {t('migrate.run.complete', { hash: report.planHash.slice(0, 16) })}
            </p>
          </div>
          {renderReportBody(report)}
          <div className="wizard-actions">
            <button className="btn-primary" onClick={onComplete}>
              {t('migrate.done')}
            </button>
          </div>
        </div>
      );
    }

    return (
      <div className="wizard-step">
        <h2>{t('migrate.run.failedTitle')}</h2>
        <div className="error-message">
          {runError ?? runResult?.error ?? t('migrate.run.failed')}
          {runResult?.cancelled ? t('migrate.run.cancelled') : ''}
        </div>
        {report && renderReportBody(report)}
        {runResult?.stderr && (
          <pre style={{ maxHeight: 160, overflowY: 'auto', fontSize: 12, whiteSpace: 'pre-wrap' }}>
            {runResult.stderr}
          </pre>
        )}
        <div className="wizard-actions">
          <button className="btn-secondary" onClick={() => setStep('options')}>
            {t('migrate.back')}
          </button>
          <button className="btn-primary" onClick={() => void startRun()}>
            {t('migrate.run.retry')}
          </button>
        </div>
      </div>
    );
  };

  const renderDoneStep = () => (
    <div className="wizard-step">
      <h2>{t('migrate.done.title')}</h2>
      <div className="success-message">
        <p>
          {t('migrate.done.summaryBefore')}<strong>{plan?.profile}</strong>{t('migrate.done.summaryAfter', { count: plan?.totalItems ?? 0, size: plan ? formatSize(plan.totalBytes) : '' })}
        </p>
        <p>
          {t('migrate.plan.hashLabel')} <span className="mono-value">{plan?.planHash}</span>
        </p>
        <p>{t('migrate.done.note')}</p>
      </div>
      <div className="wizard-actions">
        <button className="btn-primary" onClick={onComplete}>
          {t('migrate.done')}
        </button>
      </div>
    </div>
  );

  const renderStep = () => {
    switch (step) {
      case 'source':
        return renderSourceStep();
      case 'target':
        return renderTargetStep();
      case 'plan':
        return renderPlanStep();
      case 'options':
        return renderOptionsStep();
      case 'run':
        return renderRunStep();
      case 'done':
        return renderDoneStep();
      default:
        return null;
    }
  };

  const activeIndex = STEP_ORDER.indexOf(step === 'done' ? 'run' : step);

  return (
    <div className="migrate-wizard">
      <div className="wizard-header">
        <h1>{t('migrate.title')}</h1>
        <div className="step-indicator">
          {STEP_ORDER.map((s, i) => (
            <span key={s} style={{ display: 'contents' }}>
              {i > 0 && <span className="step-line" />}
              <span className={`step ${i === activeIndex ? 'active' : ''}`}>{i + 1}</span>
            </span>
          ))}
        </div>
      </div>

      {renderStep()}
    </div>
  );
}

export default MigrateWizard;
