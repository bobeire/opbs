import { useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../lib/i18n/I18nProvider';
import type { MessageKey } from '../lib/i18n/catalog';
import { buildCronFromFriendly } from '../lib/schedule-helpers';
import { evaluateThreeTwoOne, type ThreeTwoOneWarning } from '../lib/three-two-one';
import DestinationPicker from './DestinationPicker';

interface DiskInfo {
  index: number;
  model: string;
  size: number;
  partitions: Array<{ partitionIndex: number; driveLetter: string | null; label: string; size: number }>;
}

interface ThreeTwoOneWizardProps {
  onClose: () => void;
  onOpenSchedules?: () => void;
}

const WARNING_KEYS: Partial<Record<ThreeTwoOneWarning, MessageKey>> = {
  sameMediaAsSource: 'wizard321.warn.sameMediaAsSource',
  duplicateDestination: 'wizard321.warn.duplicateDestination',
  offSiteNotOffsite: 'wizard321.warn.offSiteNotOffsite',
  onSiteOffsite: 'wizard321.warn.onSiteOffsite',
  sameMedia: 'wizard321.warn.sameMedia',
  missingOnSite: 'wizard321.warn.missingOnSite',
  missingOffSite: 'wizard321.warn.missingOffSite'
};

const DAYS = [1, 2, 3, 4, 5, 6, 0];

function formatSize(bytes: number): string {
  if (bytes >= 1024 ** 4) return `${(bytes / 1024 ** 4).toFixed(1)} TB`;
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(0)} MB`;
  return `${bytes} B`;
}

export default function ThreeTwoOneWizard({ onClose, onOpenSchedules }: ThreeTwoOneWizardProps) {
  const { t } = useI18n();
  const [step, setStep] = useState(0);
  const [disks, setDisks] = useState<DiskInfo[]>([]);
  const [diskIndex, setDiskIndex] = useState<number | null>(null);
  const [partitions, setPartitions] = useState<number[]>([]);
  const [passphrase, setPassphrase] = useState('');
  const [onSite, setOnSite] = useState('');
  const [offSite, setOffSite] = useState('');
  const [removableOffSite, setRemovableOffSite] = useState(false);
  const [frequency, setFrequency] = useState<'daily' | 'weekly'>('weekly');
  const [time, setTime] = useState('02:00');
  const [weekDays, setWeekDays] = useState<number[]>([1]);
  const [namePrefix, setNamePrefix] = useState('3-2-1');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [created, setCreated] = useState<number | null>(null);
  const modalRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    modalRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, saving]);

  useEffect(() => {
    void window.electronAPI.getDisks().then((list: DiskInfo[]) => {
      const eligible = (list ?? []).filter((d) => d.partitions.length > 0);
      setDisks(eligible);
      if (eligible[0]) {
        setDiskIndex(eligible[0].index);
        setPartitions(eligible[0].partitions.map((p) => p.partitionIndex));
      }
    });
  }, []);

  const selectedDisk = disks.find((d) => d.index === diskIndex);
  const sourceRoots = useMemo(() => {
    const letters = (selectedDisk?.partitions ?? [])
      .filter((p) => partitions.includes(p.partitionIndex) && p.driveLetter)
      .map((p) => `${p.driveLetter}:`.toUpperCase());
    return [...new Set(letters)];
  }, [selectedDisk, partitions]);

  const report = useMemo(
    () => evaluateThreeTwoOne({ sourceRoots, onSite, offSite, removableOffSite }),
    [sourceRoots, onSite, offSite, removableOffSite]
  );

  const cron = useMemo(
    () => buildCronFromFriendly({ type: frequency, time, weekDays, monthDay: 1 }),
    [frequency, time, weekDays]
  );

  const liveValidation =
    step === 0 && (!selectedDisk || partitions.length === 0)
      ? t('wizard321.error.source')
      : (step === 1 && !onSite.trim()) || (step === 2 && !offSite.trim())
        ? t('wizard321.error.paths')
        : step === 3 && !cron
          ? t('wizard321.error.cron')
          : '';

  const chooseDisk = (index: number) => {
    setDiskIndex(index);
    const disk = disks.find((d) => d.index === index);
    setPartitions(disk ? disk.partitions.map((p) => p.partitionIndex) : []);
  };

  const togglePartition = (index: number) => {
    setPartitions((prev) => (prev.includes(index) ? prev.filter((p) => p !== index) : [...prev, index]));
  };

  const browseInto = async (setter: (v: string) => void): Promise<void> => {
    const dir = await window.electronAPI.selectDirectory();
    if (dir) setter(dir);
  };

  const next = () => {
    setError('');
    if (step === 0 && (!selectedDisk || partitions.length === 0)) {
      setError(t('wizard321.error.source'));
      return;
    }
    if (step === 1 && !onSite.trim()) {
      setError(t('wizard321.error.paths'));
      return;
    }
    if (step === 2 && !offSite.trim()) {
      setError(t('wizard321.error.paths'));
      return;
    }
    setStep((s) => Math.min(3, s + 1));
  };

  const createSchedules = async () => {
    setError('');
    if (!selectedDisk || partitions.length === 0) {
      setError(t('wizard321.error.source'));
      return;
    }
    if (!onSite.trim() || !offSite.trim()) {
      setError(t('wizard321.error.paths'));
      return;
    }
    if (!cron) {
      setError(t('wizard321.error.cron'));
      return;
    }
    setSaving(true);
    try {
      const base = {
        cronExpression: cron,
        sourceDiskIndex: selectedDisk.index,
        sourcePartitions: partitions,
        compressionLevel: 3,
        compressionType: 'zstd' as const,
        verificationEnabled: true,
        incremental: true,
        maxRetries: 2,
        retryDelayMinutes: 5,
        ...(passphrase.trim() ? { passphrase: passphrase.trim() } : {}),
        retentionApplied: false
      };
      const prefix = namePrefix.trim() || '3-2-1';
      await window.electronAPI.addScheduledBackup({
        ...base,
        name: `${prefix} - ${t('wizard321.onsite.name')}`,
        destinationPath: onSite.trim()
      });
      await window.electronAPI.addScheduledBackup({
        ...base,
        name: `${prefix} - ${t('wizard321.offsite.name')}`,
        destinationPath: offSite.trim()
      });
      setCreated(2);
    } catch (e: unknown) {
      setError(t('wizard321.error.failed', { error: e instanceof Error ? e.message : String(e) }));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="three-two-one-overlay" role="dialog" aria-modal="true" aria-label={t('wizard321.title')}>
      <div className="three-two-one-modal" ref={modalRef} tabIndex={-1} aria-labelledby="three-two-one-title">
        <div className="three-two-one-head">
          <div>
            <h2 id="three-two-one-title">{t('wizard321.title')}</h2>
            <p className="field-hint">{t('wizard321.subtitle')}</p>
          </div>
          <button className="btn-secondary btn-small" onClick={onClose}>
            {t('wizard321.cancel')}
          </button>
        </div>

        <div className="three-two-one-steps">
          {(['source', 'onsite', 'offsite', 'schedule'] as const).map((key, i) => (
            <span key={key} className={i === step ? 'active' : i < step ? 'done' : ''}>
              {t(`wizard321.step.${key}` as MessageKey)}
            </span>
          ))}
        </div>

        {created !== null ? (
          <div className="three-two-one-body">
            <div className="success-message">{t('wizard321.created', { count: created })}</div>
            <p className="field-hint">{t('wizard321.review.copies', { count: report.copies })}</p>
            <div className="wizard-actions">
              {onOpenSchedules && (
                <button
                  className="btn-secondary"
                  onClick={() => {
                    onClose();
                    onOpenSchedules();
                  }}
                >
                  {t('wizard321.openSchedules')}
                </button>
              )}
              <button className="btn-primary" onClick={onClose}>
                {t('wizard321.close')}
              </button>
            </div>
          </div>
        ) : (
          <div className="three-two-one-body">
            {step === 0 && (
              <>
                <div className="setting-item">
                  <label>{t('wizard321.source.disk')}</label>
                  <select value={diskIndex ?? ''} onChange={(e) => chooseDisk(Number(e.target.value))}>
                    {disks.map((d) => (
                      <option key={d.index} value={d.index}>
                        Disk {d.index} - {d.model} ({formatSize(d.size)})
                      </option>
                    ))}
                  </select>
                </div>
                {selectedDisk && (
                  <div className="setting-item">
                    <label>{t('wizard321.source.partitions')}</label>
                    <div className="three-two-one-partitions">
                      {selectedDisk.partitions.map((p) => (
                        <label key={p.partitionIndex} className="checkbox-label">
                          <input
                            type="checkbox"
                            checked={partitions.includes(p.partitionIndex)}
                            onChange={() => togglePartition(p.partitionIndex)}
                          />
                          {p.driveLetter ? `${p.driveLetter}: ` : `#${p.partitionIndex} `}
                          {p.label || 'Partition'} ({formatSize(p.size)})
                        </label>
                      ))}
                    </div>
                  </div>
                )}
                <div className="setting-item">
                  <label>{t('wizard321.source.passphrase')}</label>
                  <input type="password" value={passphrase} onChange={(e) => setPassphrase(e.target.value)} autoComplete="new-password" />
                </div>
              </>
            )}

            {step === 1 && (
              <>
                <div className="setting-item">
                  <label>{t('wizard321.onsite.path')}</label>
                  <DestinationPicker
                    value={onSite}
                    onChange={setOnSite}
                    onBrowse={() => browseInto(setOnSite)}
                    allowCloud={false}
                    placeholder="D:\OPBS-Backups"
                  />
                  <p className="field-hint">{t('wizard321.onsite.hint')}</p>
                </div>
              </>
            )}

            {step === 2 && (
              <>
                <div className="setting-item">
                  <label>{t('wizard321.offsite.path')}</label>
                  <DestinationPicker
                    value={offSite}
                    onChange={setOffSite}
                    onBrowse={() => browseInto(setOffSite)}
                    placeholder="s3://bucket/prefix or onedrive://OPBS"
                  />
                  <p className="field-hint">{t('wizard321.offsite.uriHint')}</p>
                </div>
                <div className="setting-item">
                  <label className="checkbox-label">
                    <input
                      type="checkbox"
                      checked={removableOffSite}
                      onChange={(e) => setRemovableOffSite(e.target.checked)}
                    />
                    {t('wizard321.offsite.removable')}
                  </label>
                </div>
              </>
            )}

            {step === 3 && (
              <>
                <div className="setting-item">
                  <label>{t('wizard321.schedule.frequency')}</label>
                  <select value={frequency} onChange={(e) => setFrequency(e.target.value as 'daily' | 'weekly')}>
                    <option value="daily">{t('wizard321.schedule.daily')}</option>
                    <option value="weekly">{t('wizard321.schedule.weekly')}</option>
                  </select>
                </div>
                {frequency === 'weekly' && (
                  <div className="setting-item">
                    <label>{t('wizard321.schedule.days')}</label>
                    <div className="three-two-one-days">
                      {DAYS.map((d) => (
                        <label key={d} className="checkbox-label">
                          <input
                            type="checkbox"
                            checked={weekDays.includes(d)}
                            onChange={() =>
                              setWeekDays((prev) =>
                                prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d]
                              )
                            }
                          />
                          {t(`schedules.weekday.${['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][d]}` as MessageKey)}
                        </label>
                      ))}
                    </div>
                  </div>
                )}
                <div className="setting-item">
                  <label>{t('wizard321.schedule.time')}</label>
                  <input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
                </div>
                <div className="setting-item">
                  <label>{t('wizard321.schedule.names')}</label>
                  <input type="text" value={namePrefix} onChange={(e) => setNamePrefix(e.target.value)} />
                </div>

                <div className="three-two-one-review">
                  <div className={report.copiesOk ? 'ok' : 'bad'}>
                    {t('wizard321.review.copies', { count: report.copies })}
                    <button type="button" className="btn-secondary btn-small" onClick={() => setStep(0)}>
                      {t('wizard321.edit')}
                    </button>
                  </div>
                  <div className={report.mediaOk ? 'ok' : 'bad'}>
                    {t('wizard321.review.media', { count: report.mediaCount })}
                    <button type="button" className="btn-secondary btn-small" onClick={() => setStep(1)}>
                      {t('wizard321.edit')}
                    </button>
                  </div>
                  <div className={report.offsiteOk ? 'ok' : 'bad'}>
                    {t('wizard321.review.offsite', {
                      status: report.offsiteOk ? t('wizard321.review.yes') : t('wizard321.review.no')
                    })}
                    <button type="button" className="btn-secondary btn-small" onClick={() => setStep(2)}>
                      {t('wizard321.edit')}
                    </button>
                  </div>
                </div>
                {report.warnings.map((w) =>
                  WARNING_KEYS[w] ? (
                    <p key={w} className="error-text">
                      {t(WARNING_KEYS[w]!)}
                    </p>
                  ) : null
                )}
              </>
            )}

            {(error || liveValidation) && (
              <p className="error-text" role="alert" aria-live="polite">
                {error || liveValidation}
              </p>
            )}

            <div className="wizard-actions">
              {step > 0 && (
                <button className="btn-secondary" onClick={() => setStep((s) => s - 1)}>
                  {t('wizard321.back')}
                </button>
              )}
              {step < 3 ? (
                <button className="btn-primary" onClick={next}>
                  {t('wizard321.next')}
                </button>
              ) : (
                <button className="btn-primary" disabled={saving || !report.ok || !cron} onClick={() => void createSchedules()}>
                  {saving ? t('wizard321.creating') : t('wizard321.finish')}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
