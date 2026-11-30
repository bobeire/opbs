import { useEffect, useState } from 'react';
import {
  buildCronFromFriendly,
  describeCron,
  parseCronToFriendly,
  WEEKDAY_ABBREVS,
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
      setError(next.type === 'weekly' ? 'Select at least one day of the week.' : 'Enter a valid time.');
      return;
    }
    setError(null);
    onChange(cron);
  };

  const toggleAdvanced = () => {
    if (advanced) {
      const next = fieldsFor(value);
      if (!next) {
        setError("This cron expression can't be shown in the simple schedule picker.");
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
              aria-label="How often to run"
              value={fields.type}
              onChange={(e) => update({ ...fields, type: e.target.value as FriendlyScheduleType })}
            >
              <option value="daily">Every day</option>
              <option value="weekly">On chosen weekdays</option>
              <option value="monthly">Once a month</option>
            </select>
            <input
              type="time"
              aria-label="Time to run"
              value={fields.time}
              onChange={(e) => update({ ...fields, time: e.target.value })}
            />
          </div>

          {fields.type === 'weekly' && (
            <div className="weekday-picker">
              {WEEKDAY_ABBREVS.map((abbr, index) => {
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
                Day of month:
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
              Edit raw cron expression
            </button>
          </div>
          <p className="field-hint">
            Runs while the app is open. Current schedule: <strong>{describeCron(value)}</strong>
            {value ? <> (<code>{value}</code>)</> : null}.
          </p>
        </>
      ) : (
        <>
          <input
            type="text"
            aria-label="Cron expression"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder="0 2 * * * (daily at 02:00)"
          />
          <div className="cron-presets">
            <button type="button" className="btn-secondary btn-small" onClick={() => onChange('0 2 * * *')}>
              Daily 02:00
            </button>
            <button type="button" className="btn-secondary btn-small" onClick={() => onChange('0 3 * * 0')}>
              Weekly Sun 03:00
            </button>
            <button type="button" className="btn-secondary btn-small" onClick={() => onChange('0 */6 * * *')}>
              Every 6 hours
            </button>
          </div>
          {value.trim() === '' ? null : cronValid === true ? (
            <p className="field-hint cron-valid">Valid cron expression.</p>
          ) : cronValid === false ? (
            <p className="field-hint cron-invalid">Invalid cron expression.</p>
          ) : null}
          <div className="schedule-builder-row">
            <button type="button" className="btn-secondary btn-small" onClick={toggleAdvanced}>
              Use simple schedule picker
            </button>
          </div>
        </>
      )}
      {error && <p className="field-hint cron-invalid">{error}</p>}
    </div>
  );
}
