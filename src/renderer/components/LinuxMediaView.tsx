import { useCallback, useEffect, useState } from 'react';
import { useI18n } from '../lib/i18n/I18nProvider';

interface LinuxMediaDriveOption {
  letter: string;
  volumeLabel: string;
  sizeBytes: number;
  busType: string;
  text: string;
}

interface LinuxMediaDriveGroups {
  primary: LinuxMediaDriveOption[];
  others: LinuxMediaDriveOption[];
  error?: string;
}

interface LinuxMediaCreateResult {
  ok: boolean;
  output: string;
  sizeBytes?: number;
  isoPath?: string;
  verified?: boolean;
  dataPartition?: boolean;
  dataPartitionDevice?: string;
  dataPartitionSizeBytes?: number;
  error?: string;
}

interface LinuxMediaViewProps {
  onComplete?: () => void;
}

function formatBytes(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let size = bytes;
  let unitIndex = 0;
  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex++;
  }
  return `${size.toFixed(1)} ${units[unitIndex]}`;
}

/**
 * Linux Recovery Media page: write an existing OPBS Rescue ISO to a whole USB
 * disk device. The main process runs the same guard + raw write + read-back
 * verification as `opbs media create --iso <rescue.iso> --usb <device> --yes`,
 * elevating the write through pkexec.
 */
function LinuxMediaView({ onComplete }: LinuxMediaViewProps) {
  const { t } = useI18n();
  const [isoPath, setIsoPath] = useState('');
  const [device, setDevice] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [dataPartition, setDataPartition] = useState(false);
  const [drives, setDrives] = useState<LinuxMediaDriveGroups | null>(null);
  const [drivesLoading, setDrivesLoading] = useState(false);
  const [drivesError, setDrivesError] = useState('');
  const [writing, setWriting] = useState(false);
  const [progress, setProgress] = useState('');
  const [result, setResult] = useState<LinuxMediaCreateResult | null>(null);
  const [error, setError] = useState('');

  const loadDrives = useCallback(async () => {
    setDrivesLoading(true);
    setDrivesError('');
    try {
      const g: LinuxMediaDriveGroups = await window.electronAPI.mediaDrives();
      setDrives(g);
      setDrivesError(g?.error ?? '');
      const all = [...(g?.primary ?? []), ...(g?.others ?? [])];
      setDevice((current) => (current && !all.some((d) => d.letter === current) ? '' : current));
    } catch (e) {
      setDrivesError(e instanceof Error ? e.message : t('media.error.listDrives'));
    } finally {
      setDrivesLoading(false);
    }
  }, [t]);

  useEffect(() => {
    // Deferred so loadDrives' initial setState doesn't run synchronously
    // inside the effect (react-hooks/set-state-in-effect).
    const timer = setTimeout(() => void loadDrives(), 0);
    return () => clearTimeout(timer);
  }, [loadDrives]);

  useEffect(() => {
    if (!writing) return;
    const off = window.electronAPI.onMediaProgress?.((p) => setProgress(p?.message ?? ''));
    return () => off?.();
  }, [writing]);

  const handleSelectIso = async () => {
    const p = await window.electronAPI.selectFile({
      filters: [
        { name: t('media.filter.iso'), extensions: ['iso'] },
        { name: t('media.filter.allFiles'), extensions: ['*'] }
      ]
    });
    if (p) {
      setIsoPath(p);
      setResult(null);
      setError('');
    }
  };

  const handleWrite = async () => {
    setError('');
    setResult(null);
    setProgress('');
    setWriting(true);
    try {
      const r: LinuxMediaCreateResult = await window.electronAPI.mediaCreate({
        format: 'usb',
        arch: 'amd64',
        output: device,
        sourceIso: isoPath,
        yesForUsb: true,
        dataPartition
      });
      setResult(r);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setWriting(false);
    }
  };

  const allDrives = drives ? [...drives.primary, ...drives.others] : [];
  const selectedDrive = allDrives.find((d) => d.letter === device);
  const canWrite = !writing && !!isoPath && !!selectedDrive && confirmed;

  return (
    <div className="media-view">
      <div className="wizard-header">
        <h1>{t('media.title')}</h1>
        <p className="field-hint">{t('media.linux.intro')}</p>
      </div>

      <div className="settings-section">
        <h2>{t('media.linux.isoTitle')}</h2>
        <div className="setting-item">
          <label>{t('media.linux.isoLabel')}</label>
          <div className="path-input">
            <input
              type="text"
              value={isoPath}
              readOnly
              placeholder={t('media.linux.isoPlaceholder')}
            />
            <button onClick={() => void handleSelectIso()} disabled={writing}>
              {t('media.format.browse')}
            </button>
          </div>
          <p className="field-hint">{t('media.linux.isoHint')}</p>
        </div>
      </div>

      <div className="settings-section">
        <h2>{t('media.linux.driveTitle')}</h2>
        <div className="setting-item">
          <label>{t('media.format.usbDrive')}</label>
          <div className="path-input">
            <select
              value={selectedDrive ? device : ''}
              disabled={writing}
              onChange={(e) => {
                setDevice(e.target.value);
                setConfirmed(false);
              }}
            >
              <option value="" disabled>
                {drivesLoading && !drives
                  ? t('media.format.listingDrives')
                  : t('media.format.selectDrive')}
              </option>
              {drives && drives.primary.length > 0 && (
                <optgroup label={t('media.format.usbGroup')}>
                  {drives.primary.map((d) => (
                    <option key={d.letter} value={d.letter}>
                      {d.text}
                    </option>
                  ))}
                </optgroup>
              )}
              {drives && drives.others.length > 0 && (
                <optgroup label={t('media.format.otherGroup')}>
                  {drives.others.map((d) => (
                    <option key={d.letter} value={d.letter}>
                      {d.text}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
            <button onClick={() => void loadDrives()} disabled={drivesLoading || writing}>
              {drivesLoading ? t('media.format.listing') : t('media.format.refresh')}
            </button>
          </div>
          {drivesError && <p className="field-hint">{drivesError}</p>}
          {!drivesLoading && !drivesError && drives && allDrives.length === 0 && (
            <p className="field-hint">{t('media.linux.noDrives')}</p>
          )}
          <p className="field-hint">{t('media.linux.driveHint')}</p>
        </div>
        {selectedDrive && (
          <div className="setting-item">
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={confirmed}
                disabled={writing}
                onChange={(e) => setConfirmed(e.target.checked)}
              />
              {t('media.linux.confirmErase', { device: selectedDrive.text })}
            </label>
          </div>
        )}
        <div className="setting-item">
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={dataPartition}
              disabled={writing}
              onChange={(e) => {
                setDataPartition(e.target.checked);
                setResult(null);
                setError('');
              }}
            />
            {t('media.linux.dataPartition')}
          </label>
          <p className="field-hint">{t('media.linux.dataPartitionHint')}</p>
        </div>
      </div>

      <div className="settings-section">
        {error && (
          <div className="error-message">
            <p>{error}</p>
          </div>
        )}

        {result && (result.ok ? (
          <div className="success-message">
            <p>
              {t('media.linux.result.written', {
                device: result.output,
                iso: result.isoPath ?? isoPath
              })}
              {result.sizeBytes ? t('media.result.size', { size: formatBytes(result.sizeBytes) }) : ''}
            </p>
            {result.verified && <p>{t('media.linux.result.verified')}</p>}
            {result.dataPartitionDevice && (
              <p>{t('media.linux.result.dataPartition', { device: result.dataPartitionDevice })}</p>
            )}
            <p>
              <strong>{t('media.result.next')}</strong>
            </p>
            <ol className="field-hint" style={{ margin: '6px 0 0 18px' }}>
              <li>{t('media.linux.result.step1')}</li>
              <li>{t('media.linux.result.step2')}</li>
            </ol>
          </div>
        ) : (
          <div className="error-message">
            <p>{t('media.result.failed', { error: result.error ?? '' })}</p>
          </div>
        ))}

        <div className="wizard-actions">
          {onComplete && (
            <button className="btn-secondary" onClick={onComplete} disabled={writing}>
              {t('media.action.back')}
            </button>
          )}
          {result?.ok ? (
            onComplete ? (
              <button className="btn-primary" onClick={onComplete}>
                {t('media.action.done')}
              </button>
            ) : null
          ) : (
            <button className="btn-primary" disabled={!canWrite} onClick={() => void handleWrite()}>
              {writing ? t('media.linux.writing') : t('media.linux.write')}
            </button>
          )}
        </div>

        {writing && (
          <p className="field-hint media-progress">
            {progress || t('media.linux.waiting')}
          </p>
        )}
      </div>
    </div>
  );
}

export default LinuxMediaView;
