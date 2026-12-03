import { useEffect, useState } from 'react';
import { PassphraseInput } from './PassphraseInput';
import { useI18n } from '../lib/i18n/I18nProvider';

type Tab = 'mbr' | 'check' | 'trim' | 'smart' | 'bitlocker';

interface DiskInfo {
  index: number;
  model: string;
  size: number;
}

interface MbrPartitionEntry {
  index: number;
  active: boolean;
  typeLabel: string;
  startLba: number;
  sectorCount: number;
  sizeBytes: number;
  startChs: string;
  endChs: string;
}

type MbrInfo =
  | { ok: false; error: string }
  | {
      ok: true;
      partitionStyle: 'mbr' | 'gpt' | 'raw';
      diskSignature?: number;
      partitionCount: number;
      partitions: MbrPartitionEntry[];
      bootable?: number;
    };

type MbrRaw =
  | { ok: false; error: string }
  | { ok: true; bootSignature: string; diskSignatureHex: string; partitions: MbrPartitionEntry[] };

interface BootRecResult {
  ok: boolean;
  error?: string;
  action: string;
  output?: string;
}

interface ChkdskResult {
  ok: boolean;
  error?: string;
  volume?: string;
  mode?: string;
  output?: string;
}

interface TrimStatusResult {
  ok: boolean;
  error?: string;
  enabled?: boolean;
  output?: string;
}

interface RetrimResult {
  ok: boolean;
  error?: string;
  output?: string;
}

interface SmartDiskInfo {
  diskIndex: number;
  model: string;
  size: number;
  reliable: boolean;
  temperatureCelsius?: number;
  wear?: number;
  unreliableSectors?: number;
  warnings: string[];
}

// electron.d.ts types these disk-tools IPC handlers as `Promise<any>`; this
// local alias narrows just those calls to the shapes the main-process tools
// actually return (src/main/utils/disk-tools.ts).
type DiskToolsApi = Omit<
  Window['electronAPI'],
  | 'getMbrInfo'
  | 'getMbrRaw'
  | 'bootRecFixMbr'
  | 'bootRecRebuildBcd'
  | 'chkdskScan'
  | 'chkdskFix'
  | 'chkdskBadSectors'
  | 'getTrimStatus'
  | 'retrimVolume'
  | 'getSmartAllDisks'
> & {
  getMbrInfo: (diskIndex: number) => Promise<MbrInfo>;
  getMbrRaw: (diskIndex: number) => Promise<MbrRaw>;
  bootRecFixMbr: () => Promise<BootRecResult>;
  bootRecRebuildBcd: () => Promise<BootRecResult>;
  chkdskScan: (volume: string) => Promise<ChkdskResult>;
  chkdskFix: (volume: string) => Promise<ChkdskResult>;
  chkdskBadSectors: (volume: string) => Promise<ChkdskResult>;
  getTrimStatus: () => Promise<TrimStatusResult>;
  retrimVolume: (volume: string) => Promise<RetrimResult>;
  getSmartAllDisks: () => Promise<SmartDiskInfo[]>;
};

function DiskTools({ onComplete: _onComplete }: { onComplete: () => void }) {
  const { t } = useI18n();
  const [tab, setTab] = useState<Tab>('mbr');
  const [disks, setDisks] = useState<DiskInfo[]>([]);
  const [loading, setLoading] = useState(true);

  // MBR state
  const [selectedDisk, setSelectedDisk] = useState<number | null>(null);
  const [mbrInfo, setMbrInfo] = useState<MbrInfo | null>(null);
  const [mbrRaw, setMbrRaw] = useState<MbrRaw | null>(null);
  const [mbrLoading, setMbrLoading] = useState(false);
  const [bootAction, setBootAction] = useState<string | null>(null);
  const [bootResult, setBootResult] = useState<BootRecResult | null>(null);
  const [bootConfirm, setBootConfirm] = useState<string | null>(null);
  const [bootBusy, setBootBusy] = useState(false);

  // Chkdsk state
  const [chkdskVolume, setChkdskVolume] = useState('C:');
  const [chkdskMode, setChkdskMode] = useState<string | null>(null);
  const [chkdskResult, setChkdskResult] = useState<ChkdskResult | null>(null);
  const [chkdskBusy, setChkdskBusy] = useState(false);

  // TRIM state
  const [trimStatus, setTrimStatus] = useState<TrimStatusResult | null>(null);
  const [trimBusy, setTrimBusy] = useState(false);
  const [retrimResult, setRetrimResult] = useState<RetrimResult | null>(null);
  const [retrimVolume, setRetrimVolume] = useState('C:');

  // SMART state
  const [smart, setSmart] = useState<SmartDiskInfo[]>([]);
  const [smartLoading, setSmartLoading] = useState(false);

  // BitLocker state (unlock tool + recovery-key viewer)
  const [blLetter, setBlLetter] = useState('');
  const [blPassword, setBlPassword] = useState('');
  const [blBusy, setBlBusy] = useState(false);
  const [blResult, setBlResult] = useState<
    { ok: true; letter: string; source?: string } | { ok: false; letter?: string; error: string } | null
  >(null);
  const [keysImage, setKeysImage] = useState('');
  const [keysPassphrase, setKeysPassphrase] = useState('');
  const [keysBusy, setKeysBusy] = useState(false);
  const [keysResult, setKeysResult] = useState<
    { ok: true; keys: Array<{ letter: string; label: string; recoveryPassword: string }> } | { ok: false; error: string } | null
  >(null);
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);

  const api = window.electronAPI as DiskToolsApi;

  useEffect(() => {
    void window.electronAPI.getDisks().then((list) => {
      setDisks(list);
      if (list.length > 0) setSelectedDisk((cur) => (cur === null ? list[0].index : cur));
      setLoading(false);
    });
  }, []);

  const loadSmart = async () => {
    setSmartLoading(true);
    try {
      const result = await api.getSmartAllDisks();
      setSmart(result);
    } catch { /* ignore */ }
    setSmartLoading(false);
  };

  useEffect(() => {
    if (tab !== 'smart' || smart.length > 0) return;
    let cancelled = false;
    (window.electronAPI as DiskToolsApi).getSmartAllDisks().then((result) => {
      if (!cancelled) setSmart(result);
    }).catch(() => { /* ignore */ }).finally(() => {
      if (!cancelled) setSmartLoading(false);
    });
    return () => { cancelled = true; };
  }, [tab, smart.length]);

  const formatSize = (bytes: number): string => {
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let size = bytes;
    let unitIndex = 0;
    while (size >= 1024 && unitIndex < units.length - 1) { size /= 1024; unitIndex++; }
    return `${size.toFixed(1)} ${units[unitIndex]}`;
  };

  const readMbr = async () => {
    if (selectedDisk === null) return;
    setMbrLoading(true);
    setMbrRaw(null);
    try {
      const info = await api.getMbrInfo(selectedDisk);
      setMbrInfo(info);
    } catch (e: unknown) { setMbrInfo({ ok: false, error: e instanceof Error ? e.message : String(e) }); }
    setMbrLoading(false);
  };

  const readMbrRaw = async () => {
    if (selectedDisk === null) return;
    setMbrLoading(true);
    setMbrInfo(null);
    try {
      const raw = await api.getMbrRaw(selectedDisk);
      setMbrRaw(raw);
    } catch (e: unknown) { setMbrRaw({ ok: false, error: e instanceof Error ? e.message : String(e) }); }
    setMbrLoading(false);
  };

  const runBootRec = async (action: 'fixmbr' | 'rebuildbcd') => {
    if (bootConfirm !== action) { setBootConfirm(action); return; }
    setBootConfirm(null);
    setBootBusy(true);
    setBootAction(action);
    try {
      const result = await api[action === 'fixmbr' ? 'bootRecFixMbr' : 'bootRecRebuildBcd']();
      setBootResult(result);
    } catch (e: unknown) { setBootResult({ ok: false, error: e instanceof Error ? e.message : String(e), action }); }
    setBootBusy(false);
  };

  const runChkdsk = async (mode: 'scan' | 'fix' | 'bad-sectors') => {
    if (mode !== 'scan' && bootConfirm !== `chkdsk-${mode}`) { setBootConfirm(`chkdsk-${mode}`); return; }
    setBootConfirm(null);
    setChkdskBusy(true);
    setChkdskMode(mode);
    try {
      const result = await api[`chkdsk${mode === 'scan' ? 'Scan' : mode === 'fix' ? 'Fix' : 'BadSectors'}`](chkdskVolume);
      setChkdskResult(result);
    } catch (e: unknown) { setChkdskResult({ ok: false, error: e instanceof Error ? e.message : String(e) }); }
    setChkdskBusy(false);
  };

  const checkTrim = async () => {
    setTrimBusy(true);
    try {
      const result = await api.getTrimStatus();
      setTrimStatus(result);
    } catch (e: unknown) { setTrimStatus({ ok: false, error: e instanceof Error ? e.message : String(e) }); }
    setTrimBusy(false);
  };

  const runRetrim = async () => {
    if (bootConfirm !== 'retrim') { setBootConfirm('retrim'); return; }
    setBootConfirm(null);
    setTrimBusy(true);
    try {
      const result = await api.retrimVolume(retrimVolume);
      setRetrimResult(result);
    } catch (e: unknown) { setRetrimResult({ ok: false, error: e instanceof Error ? e.message : String(e) }); }
    setTrimBusy(false);
  };

  const runUnlock = async () => {
    const letter = blLetter.trim().replace(/:$/, '');
    if (!letter || !blPassword.trim()) return;
    setBlBusy(true);
    setBlResult(null);
    try {
      setBlResult(await window.electronAPI.bitlockerUnlock(letter, blPassword.trim()));
    } catch (e) {
      setBlResult({ ok: false, letter, error: e instanceof Error ? e.message : String(e) });
    }
    setBlBusy(false);
  };

  const pickKeysImage = async () => {
    const picked = await window.electronAPI.selectFile({
      filters: [
        { name: t('diskTools.picker.opbsImages'), extensions: ['opbs'] },
        { name: t('diskTools.picker.allFiles'), extensions: ['*'] }
      ]
    });
    if (picked) {
      setKeysImage(picked);
      setKeysResult(null);
    }
  };

  const runKeysRead = async () => {
    if (!keysImage) return;
    setKeysBusy(true);
    setKeysResult(null);
    try {
      setKeysResult(await window.electronAPI.bitlockerKeysRead(keysImage, keysPassphrase));
    } catch (e) {
      setKeysResult({ ok: false, error: e instanceof Error ? e.message : t('diskTools.bitlocker.couldNotRead') });
    }
    setKeysBusy(false);
  };

  const copyKey = async (text: string, index: number) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedIndex(index);
      setTimeout(() => setCopiedIndex((i) => (i === index ? null : i)), 1500);
    } catch { /* clipboard unavailable */ }
  };

  if (loading) return <div className="dashboard"><h1>{t('diskTools.title')}</h1><p>{t('diskTools.loading')}</p></div>;

  const tabs: { key: Tab; label: string }[] = [
    { key: 'mbr', label: t('diskTools.tab.mbr') },
    { key: 'check', label: t('diskTools.tab.check') },
    { key: 'trim', label: t('diskTools.tab.trim') },
    { key: 'smart', label: t('diskTools.tab.smart') },
    { key: 'bitlocker', label: t('diskTools.tab.bitlocker') }
  ];

  return (
    <div className="dashboard">
      <h1>{t('diskTools.title')}</h1>
      <div className="disk-tools-tabs">
        {tabs.map((item) => (
          <button key={item.key} className={`disk-tools-tab ${tab === item.key ? 'active' : ''}`} onClick={() => setTab(item.key)}>
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'mbr' && (
        <div className="disk-tools-panel">
          <h2>{t('diskTools.mbr.title')}</h2>
          <p className="disk-tools-note">{t('diskTools.mbr.note')}</p>

          <div className="disk-tools-row">
            <label>{t('diskTools.diskLabel')}</label>
            <select value={selectedDisk ?? ''} onChange={(e) => setSelectedDisk(parseInt(e.target.value, 10))}>
              {disks.map((d) => (
                <option key={d.index} value={d.index}>
                  {t('diskTools.mbr.diskOption', {
                    index: d.index,
                    model: d.model || t('diskTools.unknown'),
                    size: formatSize(d.size)
                  })}
                </option>
              ))}
            </select>
            <button className="btn-primary btn-small" disabled={mbrLoading || selectedDisk === null} onClick={() => void readMbr()}>
              {mbrLoading ? t('diskTools.reading') : t('diskTools.mbr.readInfo')}
            </button>
            <button className="btn-secondary btn-small" disabled={mbrLoading || selectedDisk === null} onClick={() => void readMbrRaw()}>
              {mbrLoading ? t('diskTools.reading') : t('diskTools.mbr.readRaw')}
            </button>
          </div>

          {mbrInfo && (
            <div className="mbr-result">
              <h3>{t('diskTools.mbr.infoTitle')}</h3>
              {mbrInfo.ok === false ? (
                <div className="error-message"><p>{mbrInfo.error}</p></div>
              ) : (
                <div className="mbr-details">
                  <div className="mbr-row"><span className="mbr-label">{t('diskTools.mbr.partitionStyle')}</span> <strong>{mbrInfo.partitionStyle?.toUpperCase()}</strong></div>
                  {mbrInfo.diskSignature !== undefined && <div className="mbr-row"><span className="mbr-label">{t('diskTools.mbr.diskSignature')}</span> 0x{(mbrInfo.diskSignature >>> 0).toString(16).toUpperCase().padStart(8, '0')}</div>}
                  <div className="mbr-row"><span className="mbr-label">{t('diskTools.mbr.partitions')}</span> {mbrInfo.partitionCount}</div>
                  {mbrInfo.bootable !== undefined && <div className="mbr-row"><span className="mbr-label">{t('diskTools.mbr.bootablePartition')}</span> #{mbrInfo.bootable}</div>}

                  {mbrInfo.partitions.length > 0 && (
                    <div className="mbr-table-wrap">
                      <table className="mbr-table">
                        <thead>
                          <tr>
                            <th>{t('diskTools.mbr.col.index')}</th><th>{t('diskTools.mbr.col.active')}</th><th>{t('diskTools.mbr.col.type')}</th><th>{t('diskTools.mbr.col.offset')}</th><th>{t('diskTools.mbr.col.size')}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {mbrInfo.partitions.map((p, i) => (
                            <tr key={i}>
                              <td>{p.index + 1}</td>
                              <td>{p.active ? '✓' : ''}</td>
                              <td>{p.typeLabel}</td>
                              <td>LBA {p.startLba}</td>
                              <td>{formatSize(p.sizeBytes)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {mbrRaw && (
            <div className="mbr-result">
              <h3>{t('diskTools.mbr.rawTitle')}</h3>
              {mbrRaw.ok === false ? (
                <div className="error-message"><p>{mbrRaw.error}</p></div>
              ) : (
                <div className="mbr-details">
                  <div className="mbr-row"><span className="mbr-label">{t('diskTools.mbr.bootSignature')}</span> {mbrRaw.bootSignature} {mbrRaw.bootSignature === '0x55AA' ? '✓' : t('diskTools.mbr.invalid')}</div>
                  <div className="mbr-row"><span className="mbr-label">{t('diskTools.mbr.diskSignature')}</span> {mbrRaw.diskSignatureHex}</div>
                  {mbrRaw.partitions.length > 0 && (
                    <table className="mbr-table">
                      <thead>
                        <tr><th>{t('diskTools.mbr.col.index')}</th><th>{t('diskTools.mbr.col.active')}</th><th>{t('diskTools.mbr.col.type')}</th><th>{t('diskTools.mbr.col.startLba')}</th><th>{t('diskTools.mbr.col.sectors')}</th><th>{t('diskTools.mbr.col.size')}</th><th>{t('diskTools.mbr.col.startChs')}</th><th>{t('diskTools.mbr.col.endChs')}</th></tr>
                      </thead>
                      <tbody>
                        {mbrRaw.partitions.map((p, i) => (
                          <tr key={i}>
                            <td>{p.index + 1}</td>
                            <td>{p.active ? '✓' : ''}</td>
                            <td>{p.typeLabel}</td>
                            <td>{p.startLba.toLocaleString()}</td>
                            <td>{p.sectorCount.toLocaleString()}</td>
                            <td>{formatSize(p.sizeBytes)}</td>
                            <td>{p.startChs}</td>
                            <td>{p.endChs}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="disk-tools-section">
            <h3>{t('diskTools.mbr.bootRepairTitle')}</h3>
            <p className="disk-tools-note">{t('diskTools.mbr.bootRepairNote')}</p>
            <div className="disk-tools-actions">
              <button className="btn-danger btn-small" disabled={bootBusy} onClick={() => void runBootRec('fixmbr')}>
                {bootBusy && bootAction === 'fixmbr' ? t('diskTools.working') : bootConfirm === 'fixmbr' ? t('diskTools.mbr.fixMbrConfirm') : t('diskTools.mbr.fixMbr')}
              </button>
              <button className="btn-danger btn-small" disabled={bootBusy} onClick={() => void runBootRec('rebuildbcd')}>
                {bootBusy && bootAction === 'rebuildbcd' ? t('diskTools.working') : bootConfirm === 'rebuildbcd' ? t('diskTools.mbr.rebuildBcdConfirm') : t('diskTools.mbr.rebuildBcd')}
              </button>
            </div>
            {bootResult && bootResult.action !== 'chkdsk' && (
              <div className={`disk-tools-output ${bootResult.ok ? 'ok' : 'err'}`}>
                <p className="disk-tools-output-head">{t('diskTools.mbr.bootResultHead', { action: bootResult.action?.toUpperCase() ?? '', status: bootResult.ok ? t('diskTools.success') : t('diskTools.failed') })}</p>
                {bootResult.error && <p>{bootResult.error}</p>}
                {bootResult.output && <pre className="disk-tools-pre">{bootResult.output}</pre>}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'check' && (
        <div className="disk-tools-panel">
          <h2>{t('diskTools.check.title')}</h2>
          <p className="disk-tools-note">{t('diskTools.check.note')}</p>

          <div className="disk-tools-row">
            <label>{t('diskTools.volumeLabel')}</label>
            <input className="disk-tools-input" value={chkdskVolume} onChange={(e) => setChkdskVolume(e.target.value.toUpperCase())} placeholder="C:" />
            <button className="btn-primary btn-small" disabled={chkdskBusy} onClick={() => void runChkdsk('scan')}>
              {chkdskBusy && chkdskMode === 'scan' ? t('diskTools.scanning') : t('diskTools.check.scan')}
            </button>
            <button className="btn-secondary btn-small" disabled={chkdskBusy} onClick={() => void runChkdsk('fix')}>
              {chkdskBusy && chkdskMode === 'fix' ? t('diskTools.check.fixing') : bootConfirm === 'chkdsk-fix' ? t('diskTools.check.fixConfirm') : t('diskTools.check.fix')}
            </button>
            <button className="btn-danger btn-small" disabled={chkdskBusy} onClick={() => void runChkdsk('bad-sectors')}>
              {chkdskBusy && chkdskMode === 'bad-sectors' ? t('diskTools.scanning') : bootConfirm === 'chkdsk-bad-sectors' ? t('diskTools.check.badSectorsConfirm') : t('diskTools.check.badSectors')}
            </button>
          </div>

          {bootConfirm && bootConfirm.startsWith('chkdsk-') && (
            <div className="disk-tools-confirm-note">
              {t('diskTools.check.confirmNote')}
            </div>
          )}

          {chkdskResult && (
            <div className={`disk-tools-output ${chkdskResult.ok ? 'ok' : 'err'}`}>
              <p className="disk-tools-output-head">{t('diskTools.check.outputHead', { mode: chkdskResult.mode?.toUpperCase() ?? '', volume: chkdskResult.volume ?? '', status: chkdskResult.ok ? t('diskTools.ok') : t('diskTools.error') })}</p>
              {chkdskResult.error && <p>{chkdskResult.error}</p>}
              {chkdskResult.output && <pre className="disk-tools-pre">{chkdskResult.output}</pre>}
            </div>
          )}
        </div>
      )}

      {tab === 'trim' && (
        <div className="disk-tools-panel">
          <h2>{t('diskTools.trim.title')}</h2>
          <p className="disk-tools-note">{t('diskTools.trim.note')}</p>

          <div className="disk-tools-row">
            <button className="btn-primary btn-small" disabled={trimBusy} onClick={() => void checkTrim()}>
              {trimBusy ? t('diskTools.trim.checking') : t('diskTools.trim.check')}
            </button>
          </div>

          {trimStatus && (
            <div className={`disk-tools-output ${trimStatus.ok ? 'ok' : 'err'}`}>
              <p className="disk-tools-output-head">
                {t('diskTools.trim.status', { status: trimStatus.ok ? (trimStatus.enabled ? t('diskTools.trim.enabled') : t('diskTools.trim.disabled')) : t('diskTools.error') })}
              </p>
              {trimStatus.error && <p>{trimStatus.error}</p>}
              {trimStatus.output && <pre className="disk-tools-pre">{trimStatus.output}</pre>}
            </div>
          )}

          <div className="disk-tools-section">
            <h3>{t('diskTools.trim.manualTitle')}</h3>
            <p className="disk-tools-note">{t('diskTools.trim.manualNote')}</p>
            <div className="disk-tools-row">
              <label>{t('diskTools.volumeLabel')}</label>
              <input className="disk-tools-input" value={retrimVolume} onChange={(e) => setRetrimVolume(e.target.value.toUpperCase())} placeholder="C:" />
              <button className="btn-danger btn-small" disabled={trimBusy} onClick={() => void runRetrim()}>
                {trimBusy ? t('diskTools.trim.running') : bootConfirm === 'retrim' ? t('diskTools.trim.runConfirm') : t('diskTools.trim.run')}
              </button>
            </div>
            {retrimResult && (
              <div className={`disk-tools-output ${retrimResult.ok ? 'ok' : 'err'}`}>
                <p className="disk-tools-output-head">{t('diskTools.trim.outputHead', { status: retrimResult.ok ? t('diskTools.ok') : t('diskTools.error') })}</p>
                {retrimResult.error && <p>{retrimResult.error}</p>}
                {retrimResult.output && <pre className="disk-tools-pre">{retrimResult.output}</pre>}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'smart' && (
        <div className="disk-tools-panel">
          <h2>{t('diskTools.smart.title')}</h2>
          <p className="disk-tools-note">{t('diskTools.smart.note')}</p>
          <div className="disk-tools-row">
            <button className="btn-primary btn-small" disabled={smartLoading} onClick={() => void loadSmart()}>
              {smartLoading ? t('diskTools.loadingShort') : t('diskTools.refresh')}
            </button>
          </div>
          {smart.length > 0 && (
            <div className="mbr-table-wrap">
              <table className="mbr-table smart-table">
                <thead>
                  <tr>
                    <th>{t('diskTools.smart.col.disk')}</th>
                    <th>{t('diskTools.smart.col.model')}</th>
                    <th>{t('diskTools.smart.col.size')}</th>
                    <th>{t('diskTools.smart.col.status')}</th>
                    <th>{t('diskTools.smart.col.temp')}</th>
                    <th>{t('diskTools.smart.col.wear')}</th>
                    <th>{t('diskTools.smart.col.badSectors')}</th>
                    <th>{t('diskTools.smart.col.warnings')}</th>
                  </tr>
                </thead>
                <tbody>
                  {smart.map((s) => (
                    <tr key={s.diskIndex}>
                      <td>{s.diskIndex}</td>
                      <td>{s.model}</td>
                      <td>{formatSize(s.size)}</td>
                      <td>
                        <span className={s.reliable ? 'badge-ok' : 'badge-err'}>
                          {s.reliable ? t('diskTools.ok') : t('diskTools.smart.warning')}
                        </span>
                      </td>
                      <td>{s.temperatureCelsius != null ? `${s.temperatureCelsius}°C` : '—'}</td>
                      <td>{s.wear != null ? `${s.wear}%` : '—'}</td>
                      <td>{s.unreliableSectors != null ? s.unreliableSectors : '—'}</td>
                      <td>{s.warnings?.length > 0 ? s.warnings.join('; ') : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {smart.length === 0 && !smartLoading && (
            <p className="disk-tools-note">{t('diskTools.smart.empty')}</p>
          )}
        </div>
      )}

      {tab === 'bitlocker' && (
        <div className="disk-tools-panel">
          <h2>{t('diskTools.bitlocker.title')}</h2>
          <p className="disk-tools-note">
            {t('diskTools.bitlocker.note')}
          </p>

          <div className="disk-tools-section">
            <h3>{t('diskTools.bitlocker.unlockTitle')}</h3>
            <p className="disk-tools-note">
              {t('diskTools.bitlocker.unlockNote')}
            </p>
            <div className="disk-tools-row">
              <label>{t('diskTools.volumeLabel')}</label>
              <input className="disk-tools-input" value={blLetter} onChange={(e) => setBlLetter(e.target.value.toUpperCase())} placeholder="D:" />
              <PassphraseInput
                compact
                style={{ flex: 1, minWidth: 220 }}
                value={blPassword}
                onChange={setBlPassword}
                placeholder={t('diskTools.bitlocker.passwordPlaceholder')}
                ariaLabel={t('diskTools.bitlocker.passwordAria')}
                disabled={blBusy}
                onEnter={() => void runUnlock()}
              />
              <button
                className="btn-primary btn-small"
                disabled={blBusy || !blLetter.trim() || !blPassword.trim()}
                onClick={() => void runUnlock()}
              >
                {blBusy ? t('diskTools.bitlocker.unlocking') : t('diskTools.bitlocker.unlock')}
              </button>
            </div>
            {blResult && (
              <div className={`disk-tools-output ${blResult.ok ? 'ok' : 'err'}`}>
                <p className="disk-tools-output-head">
                  {blResult.ok
                    ? t('diskTools.bitlocker.unlockHeadOk', { letter: blResult.letter })
                    : t('diskTools.bitlocker.unlockHeadFail', { letter: blResult.letter || blLetter })}
                </p>
                {!blResult.ok && <p>{blResult.error}</p>}
                {blResult.ok && blResult.source && <p>{t('diskTools.bitlocker.source', { source: blResult.source === 'winpe' ? t('diskTools.bitlocker.sourceWinpe') : t('diskTools.bitlocker.sourceWindows') })}</p>}
              </div>
            )}
          </div>

          <div className="disk-tools-section">
            <h3>{t('diskTools.bitlocker.keysTitle')}</h3>
            <p className="disk-tools-note">
              {t('diskTools.bitlocker.keysNoteBefore')}<code>.bitlocker.json</code>{t('diskTools.bitlocker.keysNoteAfter')}
            </p>
            <div className="disk-tools-row">
              <div className="path-input" style={{ flex: 1, minWidth: 260 }}>
                <input type="text" readOnly value={keysImage} placeholder={t('diskTools.bitlocker.imagePlaceholder')} />
                <button onClick={() => void pickKeysImage()}>{t('diskTools.browse')}</button>
              </div>
            </div>
            <div className="disk-tools-row">
              <label>{t('diskTools.passphraseLabel')}</label>
              <PassphraseInput
                compact
                style={{ flex: 1, minWidth: 220 }}
                value={keysPassphrase}
                onChange={setKeysPassphrase}
                placeholder={t('diskTools.bitlocker.passphrasePlaceholder')}
                ariaLabel={t('diskTools.bitlocker.passphraseAria')}
                disabled={keysBusy}
                onEnter={() => void runKeysRead()}
              />
              <button
                className="btn-primary btn-small"
                disabled={keysBusy || !keysImage}
                onClick={() => void runKeysRead()}
              >
                {keysBusy ? t('diskTools.bitlocker.decrypting') : t('diskTools.bitlocker.viewKeys')}
              </button>
            </div>
            {keysResult && !keysResult.ok && (
              <div className="disk-tools-output err">
                <p className="disk-tools-output-head">{t('diskTools.bitlocker.viewKeysFailed')}</p>
                <p>{keysResult.error}</p>
              </div>
            )}
            {keysResult?.ok && (
              <div className="mbr-table-wrap">
                <table className="mbr-table">
                  <thead>
                    <tr>
                      <th>{t('diskTools.bitlocker.col.volume')}</th>
                      <th>{t('diskTools.bitlocker.col.label')}</th>
                      <th>{t('diskTools.bitlocker.col.recoveryPassword')}</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {keysResult.keys.map((k, i) => (
                      <tr key={i}>
                        <td>{k.letter}:</td>
                        <td>{k.label || '—'}</td>
                        <td className="bitlocker-key-cell">{k.recoveryPassword}</td>
                        <td>
                          <button className="btn-secondary btn-small" onClick={() => void copyKey(k.recoveryPassword, i)}>
                            {copiedIndex === i ? t('diskTools.copied') : t('diskTools.copy')}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default DiskTools;
