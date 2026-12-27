import { useState, useEffect } from 'react';
import { PassphraseInput } from './PassphraseInput';
import { confirmReady } from '../lib/passphrase';
import { AppAwareFields } from './AppAwareFields';
import {
  appAwareFieldsFromForm,
  appAwareFormFromConfig,
  defaultAppAwareForm,
  type AppAwareForm,
  type AppAwarePayload
} from '../lib/app-aware';
import { useI18n } from '../lib/i18n/I18nProvider';
import {
  buildCronFromFriendly,
  parseCronToFriendly,
  describeCron
} from '../lib/schedule-helpers';

interface ScheduledBackup extends AppAwarePayload {
  id: string;
  name: string;
  cronExpression: string;
  sourceDiskIndex: number;
  sourcePartitions: number[];
  destinationPath: string;
  compressionLevel: number;
  compressionType?: 'deflate' | 'zstd';
  compressionThreads?: number;
  /** Overlapping source-read lanes (1/unset = one read at a time). */
  readLanes?: number;
  verificationEnabled: boolean;
  allowInconsistentCapture?: boolean;
  /** VSS snapshot consistency: 'application' (default) or crash-consistent fast path. */
  vssConsistency?: 'application' | 'crash';

  incremental: boolean;
  passphrase?: string;
  enabled: boolean;
  lastRun?: string;
  nextRun?: string;
  maxRetries?: number;
  retryDelayMinutes?: number;
  retentionApplied?: boolean;
  retentionKeepFull?: number;
  retentionKeepDeltasPerFull?: number;
  retentionDays?: number;
  unattended?: boolean;
}

interface ScheduleForm {
  id?: string;
  name: string;
  cronExpression: string;
  scheduleType: 'daily' | 'weekly' | 'monthly';
  scheduleTime: string;
  scheduleWeekDays: number[];
  scheduleMonthDay: number;
  advancedCron: boolean;
  sourceDiskIndex: number;
  sourcePartitions: number[];
  destinationPath: string;
  compressionLevel: number;
  compressionType: 'deflate' | 'zstd';
  compressionThreads: number;
  /** Overlapping source-read lanes (1 = one read at a time, the default). */
  readLanes: number;
  verificationEnabled: boolean;
  /** Capture live when Windows cannot freeze a volume (no point in time). */
  allowInconsistentCapture: boolean;
  /** VSS snapshot consistency: 'application' (default) or crash-consistent fast path. */
  vssConsistency: 'application' | 'crash';

  incremental: boolean;
  passphrase: string;
  passphraseConfirm: string;
  maxRetries: number;
  retryDelayMinutes: number;
  retentionApplied: boolean;
  retentionKeepFull: number;
  retentionKeepDeltasPerFull: number;
  retentionDays: number;
  unattended: boolean;
  appAware: AppAwareForm;
}

interface DiskInfo {
  index: number;
  model: string;
  size: number;
  partitions: PartitionInfo[];
}

interface PartitionInfo {
  diskIndex: number;
  partitionIndex: number;
  driveLetter: string | null;
  label: string;
  fsType: string;
  size: number;
  usedSpace: number;
  isSystem: boolean;
  isBoot: boolean;
}

interface ScheduleDefaults {
  backupLocation: string;
  defaultCompression: number;
  defaultVerification: boolean;
  keepFull: number;
  keepDeltasPerFull: number;
  retentionDays: number;
  autoCleanup: boolean;
}

/** Config handed to startBackup when a scheduled backup is run on demand. */
interface RunBackupConfig extends AppAwarePayload {
  sourceDiskIndex: number;
  sourcePartitions: number[];
  destinationPath: string;
  compressionLevel: number;
  compressionType: 'deflate' | 'zstd';
  compressionThreads: number;
  /** Overlapping source-read lanes (unset/1 = one read at a time). */
  readLanes?: number;
  verificationEnabled: boolean;
  allowInconsistentCapture?: boolean;
  vssConsistency?: 'application' | 'crash';

  passphrase?: string;
  /** Newest image in the destination directory; set for incremental runs. */
  baseImagePath?: string;
}

function mergeDefaults(loaded: Partial<ScheduleDefaults> | null): ScheduleDefaults {
  return {
    backupLocation: loaded?.backupLocation ?? '',
    defaultCompression: loaded?.defaultCompression ?? 3,
    defaultVerification: loaded?.defaultVerification ?? true,
    keepFull: loaded?.keepFull ?? 3,
    keepDeltasPerFull: loaded?.keepDeltasPerFull ?? 3,
    retentionDays: loaded?.retentionDays ?? 30,
    autoCleanup: loaded?.autoCleanup ?? false
  };
}

function formatSize(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let size = bytes;
  let unitIndex = 0;
  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex++;
  }
  return `${size.toFixed(2)} ${units[unitIndex]}`;
}

function Schedules() {
  const { t } = useI18n();
  const weekdayLabels = [
    t('schedules.weekday.sun'),
    t('schedules.weekday.mon'),
    t('schedules.weekday.tue'),
    t('schedules.weekday.wed'),
    t('schedules.weekday.thu'),
    t('schedules.weekday.fri'),
    t('schedules.weekday.sat')
  ];
  const [defaults, setDefaults] = useState<ScheduleDefaults>(mergeDefaults(null));
  const [disks, setDisks] = useState<DiskInfo[]>([]);
  const [scheduleForm, setScheduleForm] = useState<ScheduleForm | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [cronValid, setCronValid] = useState<boolean | null>(null);
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const [scheduleMsg, setScheduleMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [jobs, setJobs] = useState<ScheduledBackup[]>([]);
  const [taskStatuses, setTaskStatuses] = useState<Record<string, { lastRun: string; lastResult: string; nextRun: string; status: string }>>({});

  const fetchTaskStatuses = async (scheduleList: ScheduledBackup[]) => {
    const unattended = scheduleList.filter((j) => j.unattended);
    if (unattended.length === 0) { setTaskStatuses({}); return; }
    const statuses: Record<string, { lastRun: string; lastResult: string; nextRun: string; status: string }> = {};
    for (const job of unattended) {
      const taskName = `OPBS Backup ${job.id}`;
      const status = await window.electronAPI.getTaskStatus(taskName);
      if (status) {
        statuses[job.id] = { lastRun: status.lastRun, lastResult: status.lastResult, nextRun: status.nextRun, status: status.status };
      }
    }
    setTaskStatuses(statuses);
  };

  useEffect(() => {
    let alive = true;
    window.electronAPI.getSettings().then((loaded) => {
      if (alive) setDefaults(mergeDefaults(loaded));
    });
    window.electronAPI.getDisks().then((diskList) => {
      if (alive) setDisks(diskList ?? []);
    });
    window.electronAPI.getSettings().then((loaded) => {
      const loadedJobs = loaded?.scheduledBackups ?? [];
      if (alive) {
        setJobs(loadedJobs);
        void fetchTaskStatuses(loadedJobs);
      }
    });
    return () => {
      alive = false;
    };
  }, []);

  const reloadJobs = async () => {
    const loaded = await window.electronAPI.getSettings();
    const loadedJobs = loaded?.scheduledBackups ?? [];
    setJobs(loadedJobs);
    void fetchTaskStatuses(loadedJobs);
  };

  const defaultScheduleForm = (): ScheduleForm => ({
    name: '',
    cronExpression: '0 2 * * *',
    scheduleType: 'daily',
    scheduleTime: '02:00',
    scheduleWeekDays: [],
    scheduleMonthDay: 1,
    advancedCron: false,
    sourceDiskIndex: -1,
    sourcePartitions: [],
    destinationPath: defaults.backupLocation || '',
    compressionLevel: defaults.defaultCompression,
    compressionType: 'zstd',
    compressionThreads: Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 1)),
    readLanes: 1,
    verificationEnabled: defaults.defaultVerification,
    allowInconsistentCapture: false,
    vssConsistency: 'application',
    incremental: false,
    passphrase: '',
    passphraseConfirm: '',
    maxRetries: 2,
    retryDelayMinutes: 5,
    retentionApplied: false,
    retentionKeepFull: defaults.keepFull,
    retentionKeepDeltasPerFull: defaults.keepDeltasPerFull,
    retentionDays: defaults.retentionDays,
    unattended: false,
    appAware: defaultAppAwareForm()
  });

  const openNewSchedule = () => {
    setEditingId(null);
    setScheduleError(null);
    setCronValid(null);
    setScheduleForm(defaultScheduleForm());
  };

  const openEditSchedule = (job: ScheduledBackup) => {
    setEditingId(job.id);
    setScheduleError(null);
    setCronValid(null);
    const parsed = parseCronToFriendly(job.cronExpression);
    const base = defaultScheduleForm();
    setScheduleForm({
      id: job.id,
      name: job.name,
      cronExpression: job.cronExpression,
      scheduleType: parsed?.type ?? 'daily',
      scheduleTime: parsed?.time ?? '02:00',
      scheduleWeekDays: parsed?.weekDays ?? [],
      scheduleMonthDay: parsed?.monthDay ?? 1,
      advancedCron: !parsed,
      sourceDiskIndex: job.sourceDiskIndex,
      sourcePartitions: job.sourcePartitions || [],
      destinationPath: job.destinationPath,
      compressionLevel: job.compressionLevel,
      compressionType: job.compressionType || 'zstd',
      compressionThreads: job.compressionThreads || base.compressionThreads,
      readLanes: job.readLanes ?? 1,
      verificationEnabled: job.verificationEnabled,
      allowInconsistentCapture: job.allowInconsistentCapture ?? false,
      vssConsistency: job.vssConsistency ?? 'application',
      incremental: job.incremental,
      passphrase: job.passphrase || '',
      passphraseConfirm: job.passphrase || '',
      maxRetries: job.maxRetries ?? 2,
      retryDelayMinutes: job.retryDelayMinutes ?? 5,
      retentionApplied: job.retentionApplied ?? false,
      retentionKeepFull: job.retentionKeepFull ?? base.retentionKeepFull,
      retentionKeepDeltasPerFull: job.retentionKeepDeltasPerFull ?? base.retentionKeepDeltasPerFull,
      retentionDays: job.retentionDays ?? base.retentionDays,
      unattended: job.unattended ?? false,
      appAware: appAwareFormFromConfig(job)
    });
  };

  const closeScheduleForm = () => {
    setScheduleForm(null);
    setEditingId(null);
    setScheduleError(null);
    setCronValid(null);
  };

  const selectScheduleDisk = (diskIndex: number) => {
    const disk = disks.find((d) => d.index === diskIndex);
    setScheduleForm((f) => ({
      ...(f as ScheduleForm),
      sourceDiskIndex: diskIndex,
      sourcePartitions: disk ? disk.partitions.map((p) => p.partitionIndex) : []
    }));
  };

  const toggleSchedulePartition = (partitionIndex: number) => {
    if (!scheduleForm) return;
    const has = scheduleForm.sourcePartitions.includes(partitionIndex);
    setScheduleForm({
      ...scheduleForm,
      sourcePartitions: has
        ? scheduleForm.sourcePartitions.filter((p) => p !== partitionIndex)
        : [...scheduleForm.sourcePartitions, partitionIndex]
    });
  };

  const onCronChange = (value: string) => {
    setScheduleForm((f) => ({ ...(f as ScheduleForm), cronExpression: value }));
    void window.electronAPI.validateCron(value).then((ok) => setCronValid(ok));
  };

  const applyFriendlySchedule = (form: ScheduleForm): ScheduleForm => {
    const cron = buildCronFromFriendly({
      type: form.scheduleType,
      time: form.scheduleTime,
      weekDays: form.scheduleWeekDays,
      monthDay: form.scheduleMonthDay
    });
    return cron === null ? form : { ...form, cronExpression: cron };
  };

  const onScheduleTypeChange = (type: ScheduleForm['scheduleType']) => {
    setScheduleForm((f) => applyFriendlySchedule({ ...(f as ScheduleForm), scheduleType: type }));
  };

  const onScheduleTimeChange = (time: string) => {
    setScheduleForm((f) => applyFriendlySchedule({ ...(f as ScheduleForm), scheduleTime: time }));
  };

  const toggleScheduleWeekDay = (dayIndex: number) => {
    setScheduleForm((f) => {
      const form = f as ScheduleForm;
      const has = form.scheduleWeekDays.includes(dayIndex);
      return applyFriendlySchedule({
        ...form,
        scheduleWeekDays: has
          ? form.scheduleWeekDays.filter((d) => d !== dayIndex)
          : [...form.scheduleWeekDays, dayIndex]
      });
    });
  };

  const onScheduleMonthDayChange = (day: number) => {
    setScheduleForm((f) => applyFriendlySchedule({ ...(f as ScheduleForm), scheduleMonthDay: day }));
  };

  const toggleAdvancedCron = () => {
    setScheduleForm((f) => {
      const form = f as ScheduleForm;
      if (!form.advancedCron) {
        return { ...form, advancedCron: true };
      }
      const parsed = parseCronToFriendly(form.cronExpression);
      if (!parsed) {
        setScheduleError(t('schedules.error.cronNotSimple'));
        return form;
      }
      setScheduleError(null);
      return {
        ...form,
        scheduleType: parsed.type,
        scheduleTime: parsed.time,
        scheduleWeekDays: parsed.weekDays,
        scheduleMonthDay: parsed.monthDay,
        advancedCron: false
      };
    });
  };

  const handleScheduleDir = async () => {
    const dir = await window.electronAPI.selectDirectory();
    if (dir && scheduleForm) {
      setScheduleForm({ ...scheduleForm, destinationPath: dir });
    }
  };

  const handleScheduleSave = async () => {
    if (!scheduleForm) return;
    setScheduleError(null);
    if (!confirmReady(scheduleForm.passphrase, scheduleForm.passphraseConfirm)) {
      setScheduleError(t('schedules.error.passphraseMismatch'));
      return;
    }

    let cronExpression = scheduleForm.cronExpression;
    if (!scheduleForm.advancedCron) {
      const rebuilt = buildCronFromFriendly({
        type: scheduleForm.scheduleType,
        time: scheduleForm.scheduleTime,
        weekDays: scheduleForm.scheduleWeekDays,
        monthDay: scheduleForm.scheduleMonthDay
      });
      if (!rebuilt) {
        setScheduleError(t('schedules.error.selectWeekday'));
        return;
      }
      cronExpression = rebuilt;
    }

    const valid = await window.electronAPI.validateCron(cronExpression);
    if (!valid) {
      setScheduleError(t('schedules.error.invalidCronExample'));
      return;
    }
    const disk = disks.find((d) => d.index === scheduleForm.sourceDiskIndex);
    if (!disk) {
      setScheduleError(t('schedules.error.selectSourceDisk'));
      return;
    }
    if (!scheduleForm.destinationPath.trim()) {
      setScheduleError(t('schedules.error.selectDestination'));
      return;
    }
    if (scheduleForm.sourcePartitions.length === 0) {
      setScheduleError(t('schedules.error.selectPartition'));
      return;
    }
    const payload = {
      name: scheduleForm.name.trim() || t('schedules.defaultName'),
      cronExpression,
      sourceDiskIndex: disk.index,
      sourcePartitions: scheduleForm.sourcePartitions,
      destinationPath: scheduleForm.destinationPath.trim(),
      compressionLevel: scheduleForm.compressionLevel,
      compressionType: scheduleForm.compressionType,
      compressionThreads: scheduleForm.compressionThreads,
      ...(scheduleForm.readLanes > 1 ? { readLanes: scheduleForm.readLanes } : {}),
      verificationEnabled: scheduleForm.verificationEnabled,
      ...(scheduleForm.allowInconsistentCapture ? { allowInconsistentCapture: true } : {}),
      ...(scheduleForm.vssConsistency === 'crash' ? { vssConsistency: 'crash' } : {}),
      incremental: scheduleForm.incremental,
      maxRetries: scheduleForm.maxRetries,
      retryDelayMinutes: scheduleForm.retryDelayMinutes,
      ...(scheduleForm.passphrase.trim() ? { passphrase: scheduleForm.passphrase.trim() } : {}),
      ...appAwareFieldsFromForm(scheduleForm.appAware),
      retentionApplied: scheduleForm.retentionApplied,
      ...(scheduleForm.retentionApplied
        ? {
            retentionKeepFull: scheduleForm.retentionKeepFull,
            retentionKeepDeltasPerFull: scheduleForm.retentionKeepDeltasPerFull,
            retentionDays: scheduleForm.retentionDays
          }
        : {})
    };
    try {
      let savedId = editingId;
      if (editingId) {
        await window.electronAPI.updateScheduledBackup(editingId, payload);
        setScheduleMsg({ ok: true, text: t('schedules.message.updated') });
      } else {
        const result = await window.electronAPI.addScheduledBackup(payload);
        savedId = result?.id;
        setScheduleMsg({ ok: true, text: t('schedules.message.added') });
      }

      // Register or unregister the Windows Task Scheduler entry.
      if (scheduleForm.unattended && savedId) {
        try {
          await window.electronAPI.registerUnattendedBackupTask(savedId, payload);
          setScheduleMsg({ ok: true, text: t('schedules.message.unattendedRegistered') });
        } catch (taskErr: unknown) {
          setScheduleMsg({ ok: false, text: t('schedules.message.taskRegistrationFailed', { error: taskErr instanceof Error ? taskErr.message : String(taskErr) }) });
        }
      } else if (!scheduleForm.unattended && savedId) {
        await window.electronAPI.unregisterUnattendedBackupTask(savedId).catch(() => {});
      }

      closeScheduleForm();
      await reloadJobs();
    } catch (e: unknown) {
      setScheduleError(e instanceof Error ? e.message : t('schedules.error.saveFailed'));
    }
  };

  const handleToggleSchedule = async (job: ScheduledBackup) => {
    await window.electronAPI.updateScheduledBackup(job.id, { enabled: !job.enabled });
    await reloadJobs();
  };

  const handleDeleteSchedule = async (job: ScheduledBackup) => {
    if (job.unattended) {
      await window.electronAPI.unregisterUnattendedBackupTask(job.id).catch(() => {});
    }
    await window.electronAPI.deleteScheduledBackup(job.id);
    if (editingId === job.id) closeScheduleForm();
    setScheduleMsg({ ok: true, text: t('schedules.message.removed', { name: job.name }) });
    await reloadJobs();
  };

  const handleRunSchedule = async (job: ScheduledBackup) => {
    const cfg: RunBackupConfig = {
      sourceDiskIndex: job.sourceDiskIndex,
      sourcePartitions: job.sourcePartitions,
      destinationPath: job.destinationPath,
      compressionLevel: job.compressionLevel,
      compressionType: job.compressionType || 'zstd',
      compressionThreads: job.compressionThreads || 0,
      ...(job.readLanes && job.readLanes > 1 ? { readLanes: job.readLanes } : {}),
      verificationEnabled: job.verificationEnabled,
      ...(job.allowInconsistentCapture ? { allowInconsistentCapture: true } : {}),
      ...(job.vssConsistency === 'crash' ? { vssConsistency: 'crash' } : {}),
      ...(job.passphrase ? { passphrase: job.passphrase } : {}),
      ...(job.snapshotHooks ? { snapshotHooks: job.snapshotHooks } : {}),
      ...(job.snapshotAdapter ? { snapshotAdapter: job.snapshotAdapter } : {}),
      ...(job.databaseScan ? { databaseScan: job.databaseScan } : {})
    };
    if (job.incremental) {
      try {
        const li = await window.electronAPI.listImages(job.destinationPath);
        const newest = li?.entries?.[0]?.path;
        if (newest) cfg.baseImagePath = newest;
      } catch {
        // no base image resolvable; run as a full backup
      }
    }
    try {
      await window.electronAPI.startBackup(cfg);
      setScheduleMsg({ ok: true, text: t('schedules.message.finished', { name: job.name }) });
    } catch (e: unknown) {
      setScheduleMsg({ ok: false, text: t('schedules.message.runFailed', { name: job.name, error: e instanceof Error ? e.message : t('schedules.common.unknownError') }) });
    }
  };

  const scheduleSourceLabel = (job: ScheduledBackup): string => {
    const disk = disks.find((d) => d.index === job.sourceDiskIndex);
    const base = disk ? disk.model : t('schedules.common.disk', { index: job.sourceDiskIndex });
    return job.sourcePartitions.length === 1
      ? t('schedules.common.sourceOne', { base, count: job.sourcePartitions.length })
      : t('schedules.common.sourceMany', { base, count: job.sourcePartitions.length });
  };

  return (
    <div className="settings">
      <h1>{t('schedules.title')}</h1>
      <p className="field-hint">
        {t('schedules.intro.before')}
        <code> opbs schedule install-backup &lt;name&gt; --config config.json</code>
        {t('schedules.intro.after')}
      </p>

      {scheduleMsg && (
        scheduleMsg.ok ? (
          <div className="success-message">
            <p>{scheduleMsg.text}</p>
          </div>
        ) : (
          <div className="error-message">
            <p>{scheduleMsg.text}</p>
          </div>
        )
      )}

      {jobs.length === 0 && !scheduleForm && (
        <div className="schedule-empty">{t('schedules.empty')}</div>
      )}

      {jobs.length > 0 && (
        <div className="schedule-list">
          {jobs.map((job) => (
            <div key={job.id} className="schedule-row">
              <div className="schedule-main">
                <strong>{job.name}</strong>
                <span className={`schedule-badge ${job.enabled ? 'on' : 'off'}`}>
                  {job.enabled ? t('schedules.badge.enabled') : t('schedules.badge.paused')}
                </span>
                {job.unattended && (
                  <span className="schedule-badge on" title={t('schedules.badge.unattendedTitle')}>
                    {t('schedules.badge.unattended')}
                  </span>
                )}
              </div>
              <div className="schedule-meta">
                <span>{describeCron(job.cronExpression, t)}</span>
                <span> · <code>{job.cronExpression}</code></span>
                <span> · {scheduleSourceLabel(job)}</span>
                <span> · {job.incremental ? t('schedules.badge.incremental') : t('schedules.badge.full')}</span>
                <span> · {job.destinationPath}</span>
              </div>
              {job.lastRun && (
                <div className="schedule-meta">
                  {t('schedules.meta.lastRun', { value: new Date(job.lastRun).toLocaleString() })}
                </div>
              )}
              {job.unattended && taskStatuses[job.id] && (
                <div className="schedule-meta">
                  <span>{t('schedules.meta.taskStatus', { value: taskStatuses[job.id].status })}</span>
                  {taskStatuses[job.id].lastRun !== 'N/A' && (
                    <span> · {t('schedules.meta.lastTaskRun', { value: taskStatuses[job.id].lastRun })}</span>
                  )}
                  {taskStatuses[job.id].lastResult !== 'N/A' && taskStatuses[job.id].lastResult !== '0' && (
                    <span> · {t('schedules.meta.lastResult', { value: taskStatuses[job.id].lastResult })}</span>
                  )}
                  {taskStatuses[job.id].nextRun !== 'N/A' && (
                    <span> · {t('schedules.meta.nextRun', { value: taskStatuses[job.id].nextRun })}</span>
                  )}
                </div>
              )}
              <div className="schedule-actions">
                <button className="btn-secondary btn-small" onClick={() => void handleToggleSchedule(job)}>
                  {job.enabled ? t('schedules.action.pause') : t('schedules.action.enable')}
                </button>
                <button className="btn-secondary btn-small" onClick={() => void handleRunSchedule(job)}>
                  {t('schedules.action.runNow')}
                </button>
                <button className="btn-secondary btn-small" onClick={() => openEditSchedule(job)}>
                  {t('schedules.action.edit')}
                </button>
                <button className="btn-danger btn-small" onClick={() => void handleDeleteSchedule(job)}>
                  {t('schedules.action.delete')}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {scheduleForm && (
        <div className="schedule-form">
          <h3>{editingId ? t('schedules.form.editTitle') : t('schedules.form.newTitle')}</h3>

          <div className="setting-item">
            <label>{t('schedules.form.name')}</label>
            <input
              type="text"
              value={scheduleForm.name}
              onChange={(e) => setScheduleForm({ ...scheduleForm, name: e.target.value })}
              placeholder={t('schedules.form.namePlaceholder')}
            />
          </div>

          <div className="setting-item">
            <label>{t('schedules.form.when')}</label>
            {!scheduleForm.advancedCron ? (
              <div className="schedule-builder">
                <div className="schedule-builder-row">
                  <select
                    value={scheduleForm.scheduleType}
                    onChange={(e) => onScheduleTypeChange(e.target.value as ScheduleForm['scheduleType'])}
                  >
                    <option value="daily">{t('schedules.form.daily')}</option>
                    <option value="weekly">{t('schedules.form.weekly')}</option>
                    <option value="monthly">{t('schedules.form.monthly')}</option>
                  </select>
                  <input
                    type="time"
                    value={scheduleForm.scheduleTime}
                    onChange={(e) => onScheduleTimeChange(e.target.value)}
                  />
                </div>

                {scheduleForm.scheduleType === 'weekly' && (
                  <div className="weekday-picker">
                    {weekdayLabels.map((abbr, index) => {
                      const checked = scheduleForm.scheduleWeekDays.includes(index);
                      return (
                        <label key={abbr} className={`weekday-chip${checked ? ' on' : ''}`}>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleScheduleWeekDay(index)}
                          />
                          {abbr}
                        </label>
                      );
                    })}
                  </div>
                )}

                {scheduleForm.scheduleType === 'monthly' && (
                  <div className="schedule-month-day">
                    <label>
                      {t('schedules.form.dayOfMonth')}
                      <input
                        type="number"
                        min={1}
                        max={31}
                        value={scheduleForm.scheduleMonthDay}
                        onChange={(e) => onScheduleMonthDayChange(parseInt(e.target.value, 10) || 1)}
                      />
                    </label>
                  </div>
                )}

                <div className="schedule-builder-row">
                  <button type="button" className="btn-secondary btn-small" onClick={toggleAdvancedCron}>
                    {t('schedules.form.editCron')}
                  </button>
                </div>
                <p className="field-hint">
                  {t('schedules.form.currentSchedule')}{' '}
                  <strong>{describeCron(scheduleForm.cronExpression, t)}</strong> (<code>{scheduleForm.cronExpression}</code>).
                </p>
              </div>
            ) : (
              <div className="cron-editor">
                <input
                  type="text"
                  value={scheduleForm.cronExpression}
                  onChange={(e) => onCronChange(e.target.value)}
                  placeholder={t('schedules.form.cronPlaceholder')}
                />
                <div className="cron-presets">
                  <button className="btn-secondary btn-small" onClick={() => onCronChange('0 2 * * *')}>{t('schedules.form.presetDaily')}</button>
                  <button className="btn-secondary btn-small" onClick={() => onCronChange('0 2 * * 0')}>{t('schedules.form.presetWeekly')}</button>
                  <button className="btn-secondary btn-small" onClick={() => onCronChange('0 */6 * * *')}>{t('schedules.form.preset6Hours')}</button>
                </div>
                {scheduleForm.cronExpression.trim() === '' ? null : cronValid === true ? (
                  <p className="field-hint cron-valid">{t('schedules.form.cronValid')}</p>
                ) : cronValid === false ? (
                  <p className="field-hint cron-invalid">{t('schedules.form.cronInvalid')}</p>
                ) : null}
                <div className="schedule-builder-row">
                  <button type="button" className="btn-secondary btn-small" onClick={toggleAdvancedCron}>
                    {t('schedules.form.useSimple')}
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="setting-item">
            <label>{t('schedules.form.sourceDisk')}</label>
            <select
              value={scheduleForm.sourceDiskIndex}
              onChange={(e) => selectScheduleDisk(parseInt(e.target.value))}
            >
              <option value={-1} disabled>{t('schedules.form.selectDisk')}</option>
              {disks.map((disk) => (
                <option key={disk.index} value={disk.index}>
                  {disk.model} ({formatSize(disk.size)})
                </option>
              ))}
            </select>
          </div>

          {scheduleForm.sourceDiskIndex >= 0 && (
            <div className="setting-item">
              <label>{t('schedules.form.partitions')}</label>
              <div className="partition-list">
                {disks
                  .find((d) => d.index === scheduleForm.sourceDiskIndex)
                  ?.partitions.map((partition) => (
                    <label key={partition.partitionIndex} className="partition-item">
                      <input
                        type="checkbox"
                        checked={scheduleForm.sourcePartitions.includes(partition.partitionIndex)}
                        onChange={() => toggleSchedulePartition(partition.partitionIndex)}
                      />
                      <span className="partition-info">
                        {partition.driveLetter ? `${partition.driveLetter}:` : t('schedules.form.partition', { index: partition.partitionIndex })}
                        {' - '}
                        {partition.label}
                        {' ('}
                        {formatSize(partition.size)}
                        {')'}
                      </span>
                    </label>
                  ))}
              </div>
            </div>
          )}

          <div className="setting-item">
            <label>{t('schedules.form.destination')}</label>
            <div className="path-input">
              <input
                type="text"
                value={scheduleForm.destinationPath}
                onChange={(e) => setScheduleForm({ ...scheduleForm, destinationPath: e.target.value })}
                placeholder={t('schedules.form.destinationPlaceholder')}
              />
              <button onClick={() => void handleScheduleDir()}>{t('schedules.form.browse')}</button>
            </div>
            <p className="field-hint">
              {t('schedules.form.networkHintBefore')}<code>\\server\share</code>
              {t('schedules.form.networkHintMiddle')}<code>smb://server/share</code>
              {t('schedules.form.networkHintCloud')}<code>s3://</code>, <code>sftp://</code>,{' '}
              <code>webdavs://</code>
              {t('schedules.form.networkHintAfter')}
            </p>
          </div>

          <div className="setting-item">
            <label>{t('schedules.form.compressionLevel')}</label>
            <select
              value={scheduleForm.compressionLevel}
              onChange={(e) =>
                setScheduleForm({ ...scheduleForm, compressionLevel: parseInt(e.target.value) })
              }
            >
              <option value={0}>{t('schedules.form.compression0')}</option>
              <option value={1}>{t('schedules.form.compression1')}</option>
              <option value={3}>{t('schedules.form.compression3')}</option>
              <option value={6}>{t('schedules.form.compression6')}</option>
              <option value={9}>{t('schedules.form.compression9')}</option>
            </select>
          </div>

          <div className="setting-item">
            <label>{t('schedules.form.compressionMethod')}</label>
            <select
              value={scheduleForm.compressionType}
              onChange={(e) =>
                setScheduleForm({ ...scheduleForm, compressionType: e.target.value as 'deflate' | 'zstd' })
              }
            >
              <option value="zstd">{t('schedules.form.methodZstd')}</option>
              <option value="deflate">{t('schedules.form.methodDeflate')}</option>
            </select>
          </div>

          <div className="setting-item">
            <label>{t('schedules.form.compressionThreads')}</label>
            <input
              type="number"
              min={0}
              max={32}
              value={scheduleForm.compressionThreads}
              onChange={(e) =>
                setScheduleForm({ ...scheduleForm, compressionThreads: Math.max(0, parseInt(e.target.value) || 0) })
              }
            />
            <p className="field-hint">{t('schedules.form.threadsHint')}</p>
          </div>

          <details className="advanced-options">
            <summary>{t('schedules.form.advanced')}</summary>
            <div className="setting-item">
              <label>{t('schedules.form.readLanes')}</label>
              <select
                value={scheduleForm.readLanes}
                onChange={(e) => setScheduleForm({ ...scheduleForm, readLanes: parseInt(e.target.value) })}
              >
                <option value={1}>{t('schedules.form.lane1')}</option>
                <option value={2}>{t('schedules.form.lane2')}</option>
                <option value={4}>{t('schedules.form.lane4')}</option>
                <option value={8}>{t('schedules.form.lane8')}</option>
              </select>
              <p className="field-hint">
                {t('schedules.form.lanesHint')}
              </p>
            </div>

            <div className="setting-item">
              <label>{t('schedules.form.vss')}</label>
              <select
                value={scheduleForm.vssConsistency}
                onChange={(e) =>
                  setScheduleForm({
                    ...scheduleForm,
                    vssConsistency: e.target.value === 'crash' ? 'crash' : 'application'
                  })
                }
              >
                <option value="application">{t('schedules.form.vssApplication')}</option>
                <option value="crash">{t('schedules.form.vssCrash')}</option>
              </select>
              <p className="field-hint">
                {t('schedules.form.vssHint')}
              </p>
            </div>

            <AppAwareFields
              value={scheduleForm.appAware}
              onChange={(appAware) => setScheduleForm({ ...scheduleForm, appAware })}
            />
          </details>

          <div className="setting-item">
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={scheduleForm.incremental}
                onChange={(e) => setScheduleForm({ ...scheduleForm, incremental: e.target.checked })}
              />
              {t('schedules.form.incremental')}
            </label>
          </div>

          <div className="setting-item">
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={scheduleForm.allowInconsistentCapture}
                onChange={(e) =>
                  setScheduleForm({ ...scheduleForm, allowInconsistentCapture: e.target.checked })
                }
              />
              {t('schedules.form.allowInconsistent')}
            </label>
            <p className="field-hint" style={{ marginTop: 4 }}>
              {t('schedules.form.inconsistentHint')}
            </p>
          </div>

          <div className="setting-item">
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={scheduleForm.unattended}
                onChange={(e) => setScheduleForm({ ...scheduleForm, unattended: e.target.checked })}
              />
              {t('schedules.form.unattended')}
            </label>
            {scheduleForm.unattended && (
              <p className="field-hint" style={{ marginTop: 4 }}>
                {t('schedules.form.unattendedHint')}
              </p>
            )}
          </div>

          <div className="setting-item">
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={scheduleForm.verificationEnabled}
                onChange={(e) => setScheduleForm({ ...scheduleForm, verificationEnabled: e.target.checked })}
              />
              {t('schedules.form.verify')}
            </label>
          </div>

          <div className="setting-item">
            <label>{t('schedules.form.retries')}</label>
            <input
              type="number"
              min={0}
              max={10}
              value={scheduleForm.maxRetries}
              onChange={(e) =>
                setScheduleForm({ ...scheduleForm, maxRetries: Math.max(0, parseInt(e.target.value) || 0) })
              }
            />
            <p className="field-hint">{t('schedules.form.retriesHint')}</p>
          </div>

          <div className="setting-item">
            <label>{t('schedules.form.retryDelay')}</label>
            <input
              type="number"
              min={1}
              max={1440}
              value={scheduleForm.retryDelayMinutes}
              onChange={(e) =>
                setScheduleForm({ ...scheduleForm, retryDelayMinutes: Math.max(1, parseInt(e.target.value) || 1) })
              }
            />
            <p className="field-hint">{t('schedules.form.retryDelayHint')}</p>
          </div>

          <div className="setting-item">
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={scheduleForm.retentionApplied}
                onChange={(e) =>
                  setScheduleForm({ ...scheduleForm, retentionApplied: e.target.checked })
                }
              />
              {t('schedules.form.retention')}
            </label>
            <p className="field-hint">
              {t('schedules.form.retentionHint', { state: defaults.autoCleanup ? t('schedules.common.enabled') : t('schedules.common.disabled') })}
            </p>
            {scheduleForm.retentionApplied && (
              <div className="retention-fields">
                <label>
                  {t('schedules.form.keepFull')}
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={scheduleForm.retentionKeepFull}
                    onChange={(e) =>
                      setScheduleForm({
                        ...scheduleForm,
                        retentionKeepFull: Math.max(1, parseInt(e.target.value) || 1)
                      })
                    }
                  />
                </label>
                <label>
                  {t('schedules.form.deltasPerFull')}
                  <input
                    type="number"
                    min={0}
                    max={50}
                    value={scheduleForm.retentionKeepDeltasPerFull}
                    onChange={(e) =>
                      setScheduleForm({
                        ...scheduleForm,
                        retentionKeepDeltasPerFull: Math.max(0, parseInt(e.target.value) || 0)
                      })
                    }
                  />
                </label>
                <label>
                  {t('schedules.form.keepDays')}
                  <input
                    type="number"
                    min={0}
                    max={3650}
                    value={scheduleForm.retentionDays}
                    onChange={(e) =>
                      setScheduleForm({
                        ...scheduleForm,
                        retentionDays: Math.max(0, parseInt(e.target.value) || 0)
                      })
                    }
                  />
                </label>
              </div>
            )}
          </div>

          <div className="setting-item">
            <label>{t('schedules.form.passphrase')}</label>
            <PassphraseInput
              mode="create"
              value={scheduleForm.passphrase}
              onChange={(v) => setScheduleForm({ ...scheduleForm, passphrase: v })}
              confirmValue={scheduleForm.passphraseConfirm}
              onConfirmChange={(v) => setScheduleForm({ ...scheduleForm, passphraseConfirm: v })}
              placeholder={t('schedules.form.passphrasePlaceholder')}
              ariaLabel={t('schedules.form.passphraseAria')}
              confirmAriaLabel={t('schedules.form.passphraseConfirmAria')}
            />
            <p className="field-hint">
              {t('schedules.form.passphraseHint')}
            </p>
          </div>

          {scheduleError && (
            <div className="error-message">
              <p>{scheduleError}</p>
            </div>
          )}

          <div className="wizard-actions">
            <button className="btn-secondary" onClick={closeScheduleForm}>{t('schedules.action.cancel')}</button>
            <button className="btn-primary" onClick={() => void handleScheduleSave()}>
              {editingId ? t('schedules.action.saveChanges') : t('schedules.action.addScheduled')}
            </button>
          </div>
        </div>
      )}

      {!scheduleForm && (
        <div className="schedule-add">
          <button className="btn-secondary" onClick={openNewSchedule}>
            {t('schedules.action.addScheduled')}
          </button>
        </div>
      )}
    </div>
  );
}

export default Schedules;