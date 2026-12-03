import { useEffect, useState } from 'react';
import { useI18n } from '../lib/i18n/I18nProvider';
import {
  buildCronFromFriendly,
  describeCron,
  parseCronToFriendly,
  type FriendlyScheduleType
} from '../lib/schedule-helpers';

interface SchedulePickerProps {
  /** Current 5-field cron expression. */
  value: string;
  /** Called with a valid cron expression whenever the schedule changes. */
  onChange: (cronExpression: string) => void;
}

interface PickerFields {
  type: FriendlyScheduleType;
  time: string;
  weekDays: number[];
  monthDay: number;
}

/** Parse the current cron into picker fields, or null when the picker cannot represent it. */
function fieldsFor(value: string): PickerFields | null {
  const parsed = parseCronToFriendly(value);
  if (!parsed) return null;
  return {
    type: parsed.type,
    time: parsed.time,
    weekDays: parsed.weekDays,
    monthDay: parsed.monthDay
  };
}

/** Keep the month-day input inside cron's 1–31 range even while typing. */
function clampMonthDay(raw: string): number {
  const parsed = parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return 1;
  return Math.min(31, Math.max(1, parsed));
}

/**
 * Friendly "when to run" picker shared by the Settings schedules.
 *
 * Users pick daily / chosen weekdays / a day of month plus a time, and the
 * component translates that into the 5-field cron expression the schedulers
 * run on. Expressions the picker cannot represent (step values such as
 * "every 6 hours", lists, second fields) open in a raw cron editor instead of
 * being silently rewritten.
 */
export function SchedulePicker({ value, onChange }: SchedulePickerProps) {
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
  const parsed = fieldsFor(value);
  const [fields, setFields] = useState<PickerFields>(
    () => parsed ?? { type: 'daily', time: '02:00', weekDays: [], monthDay: 1 }
  );
  const [advanced, setAdvanced] = useState(parsed === null);
  const [error, setError] = useState<string | null>(null);
  const [cronValid, setCronValid] = useState<boolean | null>(null);

  useEffect(() => {
    if (!advanced) return;
    let alive = true;
    void window.electronAPI.validateCron(value).then((ok) => {
      if (alive) setCronValid(ok);
    });
    return () => {
      alive = false;
    };
  }, [advanced, value]);

  const update = (next: PickerFields) => {
    setFields(next);
    const cron = buildCronFromFriendly(next);
    if (cron === null) {
      setError(
        next.type === 'weekly'
          ? t('schedules.error.selectWeekday')
          : t('schedules.picker.invalidTime')
      );
      return;
    }
    setError(null);
    onChange(cron);
  };

  const toggleAdvanced = () => {
    if (advanced) {
      const next = fieldsFor(value);
      if (!next) {
        setError(t('schedules.error.cronNotSimple'));
        return;
      }
      setError(null);
      setFields(next);
      setAdvanced(false);
      return;
    }
    setError(null);
    setAdvanced(true);
  };

  return (
    <div className={advanced ? 'cron-editor' : 'schedule-builder'}>
      {!advanced ? (
        <>
          <div className="schedule-builder-row">
            <select
              aria-label={t('schedules.picker.howOften')}
              value={fields.type}
              onChange={(e) => update({ ...fields, type: e.target.value as FriendlyScheduleType })}
            >
              <option value="daily">{t('schedules.form.daily')}</option>
              <option value="weekly">{t('schedules.form.weekly')}</option>
              <option value="monthly">{t('schedules.form.monthly')}</option>
            </select>
            <input
              type="time"
              aria-label={t('schedules.picker.timeToRun')}
              value={fields.time}
              onChange={(e) => update({ ...fields, time: e.target.value })}
            />
          </div>

          {fields.type === 'weekly' && (
            <div className="weekday-picker">
              {weekdayLabels.map((abbr, index) => {
                const checked = fields.weekDays.includes(index);
                return (
                  <label key={abbr} className={`weekday-chip${checked ? ' on' : ''}`}>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => {
                        const weekDays = checked
                          ? fields.weekDays.filter((d) => d !== index)
                          : [...fields.weekDays, index];
                        update({ ...fields, weekDays });
                      }}
                    />
                    {abbr}
                  </label>
                );
              })}
            </div>
          )}

          {fields.type === 'monthly' && (
            <div className="schedule-month-day">
              <label>
                {t('schedules.form.dayOfMonth')}
                <input
                  type="number"
                  min={1}
                  max={31}
                  value={fields.monthDay}
                  onChange={(e) => update({ ...fields, monthDay: clampMonthDay(e.target.value) })}
                />
              </label>
            </div>
          )}

          <div className="schedule-builder-row">
            <button type="button" className="btn-secondary btn-small" onClick={toggleAdvanced}>
              {t('schedules.form.editCron')}
            </button>
          </div>
          <p className="field-hint">
            {t('schedules.form.currentSchedule')}{' '}
            <strong>{describeCron(value, t)}</strong>
            {value ? <> (<code>{value}</code>)</> : null}.
          </p>
        </>
      ) : (
        <>
          <input
            type="text"
            aria-label={t('schedules.picker.cronAria')}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={t('schedules.form.cronPlaceholder')}
          />
          <div className="cron-presets">
            <button type="button" className="btn-secondary btn-small" onClick={() => onChange('0 2 * * *')}>
              {t('schedules.form.presetDaily')}
            </button>
            <button type="button" className="btn-secondary btn-small" onClick={() => onChange('0 3 * * 0')}>
              {t('schedules.picker.presetWeekly')}
            </button>
            <button type="button" className="btn-secondary btn-small" onClick={() => onChange('0 */6 * * *')}>
              {t('schedules.form.preset6Hours')}
            </button>
          </div>
          {value.trim() === '' ? null : cronValid === true ? (
            <p className="field-hint cron-valid">{t('schedules.form.cronValid')}</p>
          ) : cronValid === false ? (
            <p className="field-hint cron-invalid">{t('schedules.form.cronInvalid')}</p>
          ) : null}
          <div className="schedule-builder-row">
            <button type="button" className="btn-secondary btn-small" onClick={toggleAdvanced}>
              {t('schedules.form.useSimple')}
            </button>
          </div>
        </>
      )}
      {error && <p className="field-hint cron-invalid">{error}</p>}
    </div>
  );
}
