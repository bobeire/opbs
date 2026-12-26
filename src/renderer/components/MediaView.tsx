import { useState, useEffect, useCallback } from 'react';
import { useI18n } from '../lib/i18n/I18nProvider';
import LinuxMediaView from './LinuxMediaView';

interface MediaCheckReport {
  ok: boolean;
  arch: string;
  adkRoot: string | null;
  copype: string | null;
  makeWinPEMedia: string | null;
  dism: string | null;
  oscdimg: string | null;
  winpeBitlocker: boolean;
  node: string | null;
  ready: boolean;
}

interface MediaCreateResult {
  ok: boolean;
  format: 'iso' | 'usb';
  output: string;
  arch: string;
  sizeBytes?: number;
  /** Dual-partition USB: letters of the FAT32 boot and NTFS data partitions. */
  bootLetter?: string;
  dataLetter?: string;
  error?: string;
}

interface MediaCreateOptions {
  format: 'iso' | 'usb';
  arch: 'amd64' | 'arm64';
  output: string;
  restoreConfig?: string;
  driverFolder?: string;
  yesForUsb?: boolean;
  /** FAT32 boot + NTFS data partition (USB only). */
  dualPartition?: boolean;
  bootSizeMb?: number;
  copyToData?: string[];
}

interface MediaDriveOption {
  letter: string;
  volumeLabel: string;
  sizeBytes: number;
  busType: string;
  text: string;
}

interface MediaDriveGroups {
  primary: MediaDriveOption[];
  others: MediaDriveOption[];
  error?: string;
}

interface MediaViewProps {
  onComplete?: () => void;
}

function WindowsMediaView({ onComplete }: MediaViewProps) {
  const { t } = useI18n();
  const [report, setReport] = useState<MediaCheckReport | null>(null);
  const [checking, setChecking] = useState(true);
  const [format, setFormat] = useState<'iso' | 'usb'>('iso');
  const [isoPath, setIsoPath] = useState('');
  const [usbDrive, setUsbDrive] = useState('');
  const [usbConfirmed, setUsbConfirmed] = useState(false);
  // Opt-in dual-partition layout (FAT32 boot + NTFS data); the default stays
  // the single FAT32 partition for the one-click flow.
  const [dualPartition, setDualPartition] = useState(false);
  const [bootSizeMb, setBootSizeMb] = useState('2048');
  const [dataFolder, setDataFolder] = useState('');
  const [arch, setArch] = useState('amd64');
  const [restoreConfig, setRestoreConfig] = useState('');
  const [driverFolder, setDriverFolder] = useState('');
  const [building, setBuilding] = useState(false);
  const [progress, setProgress] = useState('');
  const [result, setResult] = useState<MediaCreateResult | null>(null);
  const [error, setError] = useState('');
  const [installing, setInstalling] = useState<'adk' | 'node' | null>(null);
  const [installError, setInstallError] = useState('');
  const [drives, setDrives] = useState<MediaDriveGroups | null>(null);
  const [drivesLoading, setDrivesLoading] = useState(false);
  const [drivesError, setDrivesError] = useState('');

  const loadDrives = useCallback(async () => {
    setDrivesLoading(true);
    setDrivesError('');
    try {
      const g = await window.electronAPI.mediaDrives();
      setDrives(g);
      setDrivesError(g?.error ?? '');
    } catch (e) {
      setDrivesError(e instanceof Error ? e.message : t('media.error.listDrives'));
    } finally {
      setDrivesLoading(false);
    }
  }, [t]);

  useEffect(() => {
    if (format !== 'usb') return;
    // Deferred so loadDrives' initial setState doesn't run synchronously
    // inside the effect (react-hooks/set-state-in-effect).
    const timer = setTimeout(() => void loadDrives(), 0);
    return () => clearTimeout(timer);
  }, [format, loadDrives]);

  useEffect(() => {
    void (async () => {
      try {
        const r: MediaCheckReport = await window.electronAPI.mediaCheck();
        setReport(r);
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setChecking(false);
      }
    })();
  }, []);

  const handleSelectIso = async () => {
    const p = await window.electronAPI.selectSaveFile({
      filters: [{ name: t('media.filter.iso'), extensions: ['iso'] }],
      name: 'opbs-winpe'
    });
    if (p) setIsoPath(p);
  };

  const handleSelectRestoreConfig = async () => {
    const p = await window.electronAPI.selectFile({
      filters: [
        { name: t('media.filter.json'), extensions: ['json'] },
        { name: t('media.filter.allFiles'), extensions: ['*'] }
      ]
    });
    if (p) setRestoreConfig(p);
  };

  const handleCreate = async () => {
    setError('');
    setResult(null);
    setProgress('');
    setBuilding(true);
    try {
      const options: MediaCreateOptions = {
        format,
        arch: arch as 'amd64' | 'arm64',
        output: format === 'iso' ? isoPath : usbDrive,
        restoreConfig: restoreConfig || undefined,
        driverFolder: driverFolder.trim() || undefined
      };
      if (format === 'usb') {
        options.yesForUsb = true;
        if (dualPartition) {
          options.dualPartition = true;
          const mb = Number(bootSizeMb);
          if (Number.isFinite(mb)) options.bootSizeMb = mb;
          if (dataFolder) options.copyToData = [dataFolder];
        }
      }
      const r: MediaCreateResult = await window.electronAPI.mediaCreate(options);
      setResult(r);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBuilding(false);
    }
  };

  // Live build steps streamed from the elevated script (progress.txt), so the
  // multi-minute media build never looks frozen. Progress is cleared in
  // handleCreate (event context), not here — setState in an effect body is
  // a cascading-render hazard.
  useEffect(() => {
    if (!building) return;
    const off = window.electronAPI.onMediaProgress?.((p) => setProgress(p?.message ?? ''));
    return () => off?.();
  }, [building]);

  const refreshReport = async () => {
    try {
      const r: MediaCheckReport = await window.electronAPI.mediaCheck();
      setReport(r);
    } catch (e) {
      setInstallError(e instanceof Error ? e.message : t('media.error.recheckTools'));
    }
  };

  const handleInstall = async (kind: 'adk' | 'node') => {
    setInstallError('');
    setInstalling(kind);
    try {
      const r = kind === 'adk' ? await window.electronAPI.adkInstall({}) : await window.electronAPI.nodeInstall();
      if (!r?.ok) {
        setInstallError(
          r?.error ??
            (kind === 'adk' ? t('media.error.adkInstall') : t('media.error.nodeInstall'))
        );
      }
      await refreshReport();
    } catch (e) {
      setInstallError(e instanceof Error ? e.message : t('media.error.install'));
    } finally {
      setInstalling(null);
    }
  };

  const allDrives = drives ? [...drives.primary, ...drives.others] : [];
  const selectedDrive = allDrives.find((d) => d.letter === usbDrive);
  // The picker text carries a "TOO LARGE FOR FAT32" warning for big drives —
  // which is exactly what the dual-partition layout removes. Saying it while
  // that layout is selected (and having the build succeed anyway) is just
  // confusing, so drop the warning in dual mode.
  const driveLabel = (d: MediaDriveOption): string =>
    dualPartition ? d.text.replace(/ — TOO LARGE FOR FAT32 \(>32 GB\).*$/, '') : d.text;
  // Windows can only FAT32-format drives up to 32 GB, and the default build
  // formats the whole stick as FAT32 — larger sticks fail at the format step.
  // A dual-partition stick is FAT32 only on its small boot partition, so the
  // cap does not apply there.
  const FAT32_MAX_BYTES = 32 * 1024 * 1024 * 1024;
  const usbTooLarge = !!selectedDrive && selectedDrive.sizeBytes > FAT32_MAX_BYTES && !dualPartition;
  const bootMb = Number(bootSizeMb);
  const bootSizeInvalid = dualPartition && (!Number.isInteger(bootMb) || bootMb < 1024 || bootMb > 32768);

  const canCreate =
    !building &&
    report?.ready &&
    !bootSizeInvalid &&
    (format === 'iso' ? !!isoPath : !!selectedDrive && !usbTooLarge && usbConfirmed);

  return (
    <div className="media-view">
      <div className="wizard-header">
        <h1>{t('media.title')}</h1>
        <p className="field-hint">{t('media.intro')}</p>
      </div>

      {checking ? (
        <p>{t('media.checking')}</p>
      ) : (
        <div className="settings-section">
          <h2>{t('media.tools.title')}</h2>
          {report?.ready ? (
            <div className="success-message">
              <p>{t('media.tools.ready')}</p>
            </div>
          ) : (
            <div className="media-missing">
              {(!report?.adkRoot || !report?.dism) && (
                <div className="error-message">
                  <p>
                    <strong>{t('media.tools.adkMissing.title')}</strong>{' '}
                    {t('media.tools.adkMissing.body')}
                  </p>
                  <button
                    className="btn-secondary"
                    disabled={!!installing}
                    onClick={() => void handleInstall('adk')}
                  >
                    {installing === 'adk'
                      ? t('media.tools.adk.installing')
                      : t('media.tools.adk.install')}
                  </button>
                  {installing === 'adk' && (
                    <p className="field-hint">{t('media.tools.adk.hint')}</p>
                  )}
                </div>
              )}
              {!report?.node && (
                <div className="error-message">
                  <p>
                    <strong>{t('media.tools.nodeMissing.title')}</strong>{' '}
                    {t('media.tools.nodeMissing.body')}
                  </p>
                  <button
                    className="btn-secondary"
                    disabled={!!installing}
                    onClick={() => void handleInstall('node')}
                  >
                    {installing === 'node'
                      ? t('media.tools.node.installing')
                      : t('media.tools.node.install')}
                  </button>
                  {installing === 'node' && (
                    <p className="field-hint">{t('media.tools.node.hint')}</p>
                  )}
                </div>
              )}
              {installError && (
                <div className="error-message">
                  <p>{installError}</p>
                </div>
              )}
            </div>
          )}
          <div className="setting-item">
            <label>{t('media.tools.adkRoot')}</label>
            <span className="mono-value">{report?.adkRoot ?? t('media.tools.notFound')}</span>
          </div>
          <div className="setting-item">
            <label>{t('media.tools.nodePath')}</label>
            <span className="mono-value">{report?.node ?? t('media.tools.notFound')}</span>
          </div>
          <div className="setting-item">
            <label>{t('media.tools.arch')}</label>
            <select value={arch} onChange={(e) => setArch(e.target.value)}>
              <option value="amd64">{t('media.tools.arch.amd64')}</option>
              <option value="arm64">{t('media.tools.arch.arm64')}</option>
            </select>
          </div>
          {report?.adkRoot && (
            <div className="setting-item">
              <label>{t('media.tools.bitlocker')}</label>
              <span className="mono-value">
                {report.winpeBitlocker
                  ? t('media.tools.bitlocker.included')
                  : t('media.tools.bitlocker.missing')}
              </span>
            </div>
          )}
        </div>
      )}

      <div className="settings-section">
        <h2>{t('media.format.title')}</h2>
        <div className="setting-item">
          <label className="checkbox-label">
            <input
              type="radio"
              name="format"
              checked={format === 'iso'}
              onChange={() => setFormat('iso')}
            />
            {t('media.format.iso')}
          </label>
        </div>
        {format === 'iso' && (
          <div className="setting-item">
            <label>{t('media.format.output')}</label>
            <div className="path-input">
              <input
                type="text"
                value={isoPath}
                readOnly
                placeholder={t('media.format.isoPlaceholder')}
              />
              <button onClick={handleSelectIso}>{t('media.format.browse')}</button>
            </div>
          </div>
        )}

        <div className="setting-item">
          <label className="checkbox-label">
            <input
              type="radio"
              name="format"
              checked={format === 'usb'}
              onChange={() => setFormat('usb')}
            />
            {t('media.format.usb')}
          </label>
        </div>
        {format === 'usb' && (
          <>
            <div className="setting-item">
              <label>{t('media.format.usbDrive')}</label>
              <div className="path-input">
                <select
                  value={selectedDrive ? usbDrive : ''}
                  onChange={(e) => {
                    setUsbDrive(e.target.value);
                    setUsbConfirmed(false);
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
                          {driveLabel(d)}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {drives && drives.others.length > 0 && (
                    <optgroup label={t('media.format.otherGroup')}>
                      {drives.others.map((d) => (
                        <option key={d.letter} value={d.letter}>
                          {driveLabel(d)}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
                <button onClick={() => void loadDrives()} disabled={drivesLoading}>
                  {drivesLoading ? t('media.format.listing') : t('media.format.refresh')}
                </button>
              </div>
              {drivesError && <p className="field-hint">{drivesError}</p>}
              {!drivesLoading && !drivesError && drives && allDrives.length === 0 && (
                <p className="field-hint">{t('media.format.noDrives')}</p>
              )}
              <p className="field-hint">{t('media.format.usbHint')}</p>
            </div>
            {usbTooLarge && (
              <div className="error-message">
                <p>{t('media.format.tooLarge', { drive: selectedDrive.text })}</p>
              </div>
            )}
            {selectedDrive && (
              <>
                <div className="setting-item">
                  <label className="checkbox-label">
                    <input
                      type="checkbox"
                      checked={dualPartition}
                      onChange={(e) => setDualPartition(e.target.checked)}
                    />
                    {t('media.format.dual')}
                  </label>
                  <p className="field-hint">{t('media.format.dualHint')}</p>
                </div>
                {dualPartition && (
                  <div className="setting-item">
                    <label>{t('media.format.bootSize')}</label>
                    <input
                      type="text"
                      value={bootSizeMb}
                      onChange={(e) => setBootSizeMb(e.target.value)}
                      placeholder={t('media.format.bootSizePlaceholder')}
                    />
                    {bootSizeInvalid && (
                      <p className="error-text">{t('media.format.bootSizeInvalid')}</p>
                    )}
                  </div>
                )}
                {dualPartition && (
                  <div className="setting-item">
                    <label>{t('media.format.dataFolder')}</label>
                    <div className="path-input">
                      <input
                        type="text"
                        value={dataFolder}
                        readOnly
                        placeholder={t('media.format.dataFolderPlaceholder')}
                      />
                      <button
                        onClick={async () => {
                          const p = await window.electronAPI.selectDirectory({
                            title: t('media.format.dataFolderTitle')
                          });
                          if (p) setDataFolder(p);
                        }}
                      >
                        {t('media.format.browse')}
                      </button>
                    </div>
                    <p className="field-hint">
                      {t('media.format.dataFolderHint.before')}
                      <code>OPBS-Images</code>
                      {t('media.format.dataFolderHint.after')}
                    </p>
                  </div>
                )}
                <div className="setting-item">
                  <label className="checkbox-label">
                    <input
                      type="checkbox"
                      checked={usbConfirmed}
                      onChange={(e) => setUsbConfirmed(e.target.checked)}
                    />
                    {t('media.format.confirmErase', { drive: driveLabel(selectedDrive) })}
                  </label>
                </div>
              </>
            )}
          </>
        )}

        <div className="setting-item">
          <label>{t('media.restore.title')}</label>
          <div className="path-input">
            <input
              type="text"
              value={restoreConfig}
              readOnly
              placeholder={t('media.restore.placeholder')}
            />
            <button onClick={handleSelectRestoreConfig}>{t('media.format.browse')}</button>
          </div>
          <p className="field-hint">{t('media.restore.hint')}</p>
        </div>

        <div className="setting-item">
          <label>{t('media.driverFolder.title')}</label>
          <div className="path-input">
            <input
              type="text"
              value={driverFolder}
              readOnly
              placeholder={t('media.driverFolder.placeholder')}
            />
            <button
              onClick={async () => {
                const p = await window.electronAPI.selectDirectory({
                  title: t('media.driverFolder.title')
                });
                if (p) setDriverFolder(p);
              }}
            >
              {t('media.format.browse')}
            </button>
            {driverFolder && (
              <button onClick={() => setDriverFolder('')}>{t('adapt.remove')}</button>
            )}
          </div>
          <p className="field-hint">{t('media.driverFolder.hint')}</p>
        </div>

        {error && (
          <div className="error-message">
            <p>{error}</p>
          </div>
        )}

        {result && (
          result.ok ? (
            <div className="success-message">
              <p>
                {t('media.result.written', { output: result.output })}
                {result.sizeBytes ? t('media.result.size', { size: formatBytes(result.sizeBytes) }) : ''}
                {result.bootLetter && result.dataLetter
                  ? t('media.result.dual', {
                      boot: result.bootLetter,
                      data: result.dataLetter
                    })
                  : ''}
              </p>
              <p>
                <strong>{t('media.result.next')}</strong>
              </p>
              <ol className="field-hint" style={{ margin: '6px 0 0 18px' }}>
                <li>
                  {t('media.result.step1.before')}
                  <em>{t('media.result.step1.em')}</em>
                  {t('media.result.step1.between')}
                  <code>\EFI\BOOT\BOOTX64.EFI</code>
                  {t('media.result.step1.after')}
                </li>
                <li>
                  {t('media.result.step2.before')}
                  <strong>OPBS-BOOT</strong>
                  {result.bootLetter ? ` (${result.bootLetter}:)` : ''}
                  {t('media.result.step2.after')}
                </li>
              </ol>
            </div>
          ) : (
            <div className="error-message">
              <p>{t('media.result.failed', { error: result.error ?? '' })}</p>
            </div>
          )
        )}

        <div className="wizard-actions">
          {onComplete && (
            <button className="btn-secondary" onClick={onComplete}>
              {t('media.action.back')}
            </button>
          )}
          {result?.ok ? (
            <>
              <button className="btn-secondary" onClick={() => void handleCreate()}>
                {t('media.action.rebuild')}
              </button>
              {onComplete ? (
                <button className="btn-primary" onClick={onComplete}>
                  {t('media.action.done')}
                </button>
              ) : null}
            </>
          ) : (
            <button className="btn-primary" disabled={!canCreate} onClick={() => void handleCreate()}>
              {building
                ? t('media.action.building')
                : format === 'iso'
                  ? t('media.action.createIso')
                  : t('media.action.createUsb')}
            </button>
          )}
        </div>

        {building && (
          <p className="field-hint media-progress">
            {progress || t('media.action.waiting')}
          </p>
        )}
      </div>
    </div>
  );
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

function MediaView(props: MediaViewProps) {
  // The Windows build creates WinPE media; Linux writes the published rescue
  // ISO to a USB disk through its own page and the shared media-create IPC.
  return window.electronAPI.platform === 'linux' ? (
    <LinuxMediaView onComplete={props.onComplete} />
  ) : (
    <WindowsMediaView onComplete={props.onComplete} />
  );
}

export default MediaView;