import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../lib/i18n/I18nProvider';
import ThreeTwoOneWizard from './ThreeTwoOneWizard';

/** The subset of the i18n `t` function the module-level helper needs. */
type Translate = ReturnType<typeof useI18n>['t'];

interface RecentBackup {
  id: string;
  name: string;
  path: string;
  date: number;
  encrypted?: boolean;
}

interface DestinationHealth {
  path: string;
  reachable: boolean;
}

interface StandardHomeProps {
  onNavigate: (page: 'backup' | 'restore' | 'browse' | 'media' | 'files' | 'schedules') => void;
  /** Fires once the initial backup-list queries settle (drives the startup splash). */
  onLoaded?: () => void;
}

function formatWhen(date: number | undefined, t: Translate): string {
  if (typeof date !== 'number') return t('home.dateUnavailable');
  const parsed = new Date(date);
  if (Number.isNaN(parsed.getTime())) return t('home.dateUnavailable');
  return parsed.toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function StandardHome({ onNavigate, onLoaded }: StandardHomeProps) {
  const { t } = useI18n();
  const [latest, setLatest] = useState<RecentBackup | null>(null);
  const [destinationSummary, setDestinationSummary] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [listUnavailable, setListUnavailable] = useState(false);
  const [show321, setShow321] = useState(false);
  const notifiedLoaded = useRef(false);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const res = await window.electronAPI.listRecentBackups();
        if (!alive) return;
        const entries = (res?.entries ?? []) as RecentBackup[];
        const newest = [...entries].sort((a, b) => (b.date ?? 0) - (a.date ?? 0))[0] ?? null;
        setLatest(newest);

        const dirs = res?.destinations ?? [];
        if (dirs.length === 0) {
          setDestinationSummary(t('home.destinations.none'));
        } else {
          const health = (await window.electronAPI.destinationHealth(dirs)) as DestinationHealth[];
          if (!alive) return;
          const reachable = health.filter((entry) => entry.reachable).length;
          setDestinationSummary(
            t('home.destinations.reachable', { reachable, total: dirs.length })
          );
        }
      } catch {
        if (alive) setListUnavailable(true);
      } finally {
        if (alive) {
          setLoading(false);
          if (!notifiedLoaded.current) {
            notifiedLoaded.current = true;
            onLoaded?.();
          }
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, [onLoaded, t]);

  return (
    <div className="standard-home">
      <div className="standard-intro">
        <h1>{t('home.title')}</h1>
        <p>{t('home.intro')}</p>
      </div>

      <div className="standard-actions">
        <button className="standard-action-card" onClick={() => onNavigate('backup')}>
          <span className="standard-action-icon" aria-hidden="true">💾</span>
          <span className="standard-action-copy">
            <strong>{t('home.card.backup.title')}</strong>
            <small>{t('home.card.backup.body')}</small>
          </span>
          <span className="standard-action-arrow" aria-hidden="true">→</span>
        </button>
        <button className="standard-action-card" onClick={() => onNavigate('files')}>
          <span className="standard-action-icon" aria-hidden="true">📁</span>
          <span className="standard-action-copy">
            <strong>{t('home.card.files.title')}</strong>
            <small>{t('home.card.files.body')}</small>
          </span>
          <span className="standard-action-arrow" aria-hidden="true">→</span>
        </button>
        <button className="standard-action-card" onClick={() => onNavigate('restore')}>
          <span className="standard-action-icon" aria-hidden="true">♻️</span>
          <span className="standard-action-copy">
            <strong>{t('home.card.restore.title')}</strong>
            <small>{t('home.card.restore.body')}</small>
          </span>
          <span className="standard-action-arrow" aria-hidden="true">→</span>
        </button>
        <button className="standard-action-card" onClick={() => onNavigate('browse')}>
          <span className="standard-action-icon" aria-hidden="true">🗂️</span>
          <span className="standard-action-copy">
            <strong>{t('home.card.browse.title')}</strong>
            <small>{t('home.card.browse.body')}</small>
          </span>
          <span className="standard-action-arrow" aria-hidden="true">→</span>
        </button>
        <button className="standard-action-card" onClick={() => onNavigate('media')}>
          <span className="standard-action-icon" aria-hidden="true">💿</span>
          <span className="standard-action-copy">
            <strong>{t('home.card.media.title')}</strong>
            <small>{t('home.card.media.body')}</small>
          </span>
          <span className="standard-action-arrow" aria-hidden="true">→</span>
        </button>
      </div>

      <div className="standard-actions">
        <button className="btn-primary" onClick={() => setShow321(true)}>{t('wizard321.open')}</button>
      </div>
      {show321 && (
        <ThreeTwoOneWizard
          onClose={() => setShow321(false)}
          onOpenSchedules={() => onNavigate('schedules')}
        />
      )}

      <section className="standard-status">
        <h2>{t('home.overview.title')}</h2>
        {loading ? (
          <p className="standard-muted">{t('home.overview.checking')}</p>
        ) : listUnavailable ? (
          <p className="standard-muted">{t('home.overview.unavailable')}</p>
        ) : latest ? (
          <div className="standard-status-grid">
            <div className="standard-status-item">
              <span className="standard-muted">{t('home.overview.latest')}</span>
              <strong title={latest.path}>{latest.name || latest.path}</strong>
              <small>{formatWhen(latest.date, t)}</small>
            </div>
            <div className="standard-status-item">
              <span className="standard-muted">{t('home.overview.destinations')}</span>
              <strong>{destinationSummary}</strong>
              <small>{t('home.overview.destinationsHint')}</small>
            </div>
          </div>
        ) : (
          <p className="standard-muted">
            {t('home.overview.none.before')}
            <strong>{t('home.card.backup.title')}</strong>
            {t('home.overview.none.after')}
          </p>
        )}
      </section>

      <p className="standard-mode-note">
        {t('home.modeNote.before')}
        <strong>{t('home.modeNote.advanced')}</strong>
        {t('home.modeNote.after')}
      </p>
    </div>
  );
}

export default StandardHome;
