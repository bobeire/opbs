import { useState, useEffect, useRef, useCallback } from 'react';
import { PassphraseInput } from './PassphraseInput';
import { useI18n } from '../lib/i18n/I18nProvider';
import {
  browsePartitionHint,
  browsePassphraseAttemptKey,
  needsBrowsePartitionError,
  needsBrowsePassphrase,
  shouldReopenForPassphrase
} from '../lib/browse-passphrase';

/** The subset of the i18n `t` function the module-level helper needs. */
type Translate = ReturnType<typeof useI18n>['t'];

interface BrowseNode {
  /** MFT record number (NTFS) or start cluster (FAT/exFAT), as sent by main. */
  id: number;
  name: string;
  parentId: number;
  isDirectory: boolean;
  size: number;
  modified?: number;
  isEncrypted?: boolean;
}

interface BrowsePartition {
  partitionIndex: number;
  size: number;
  offsetOnDisk: number;
  blockCount: number;
  /** Detected filesystem (NTFS, FAT32, exFAT, ...). */
  fsType?: string;
  /** Whether the built-in browser can read this partition. */
  browsable?: boolean;
  /** Why the partition cannot be browsed (recognised-but-refused container). */
  reason?: string;
  /** Display name for a volume that is not a real partition (e.g. an LVM logical volume). */
  label?: string;
  /** LUKS version wrapping this volume (locked or unlocked). */
  luks?: 1 | 2;
}

interface MountStatus {
  id: string;
  state: string;
  mountPoint?: string;
  ok?: boolean;
  error?: string;
}

interface BrowseViewProps {
  onComplete?: () => void;
  initialImagePath?: string;
  autoMount?: boolean;
}

/**
 * What to tell the user after a cancelled extraction. A cancelled single file is removed, so naming
 * it as if it were written would point at something that is not there; only a forced stop can leave
 * a partly written file behind.
 */
function cancelledNotice(
  outPath: string,
  files: number,
  isDir: boolean,
  partial: boolean,
  t: Translate
): string {
  if (isDir) {
    return (
      t('browse.cancelled.dir', { count: files, path: outPath }) +
      (partial ? t('browse.cancelled.partialDir') : '')
    );
  }
  return partial
    ? t('browse.cancelled.partialFile', { path: outPath })
    : t('browse.cancelled.none');
}

function BrowseView({ onComplete, initialImagePath, autoMount }: BrowseViewProps) {
  const { t } = useI18n();
  const [imagePath, setImagePath] = useState('');
  const [info, setInfo] = useState<{
    encrypted: boolean;
    imageFormat?: string;
    partitions: BrowsePartition[];
  } | null>(null);
  const [partitionIndex, setPartitionIndex] = useState<number | null>(null);
  const [passphrase, setPassphrase] = useState('');
  // `luksPassphrase` is the field being typed; `activeLuksPassphrase` is the
  // last submitted value that sessions are actually opened with, so typing
  // does not re-open the volume on every keystroke.
  const [luksPassphrase, setLuksPassphrase] = useState('');
  const [activeLuksPassphrase, setActiveLuksPassphrase] = useState('');
  const [cwd, setCwd] = useState('');
  const [nodes, setNodes] = useState<BrowseNode[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [, setExpanded] = useState<Set<number>>(new Set());
  const [extracting, setExtracting] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [winfspOk, setWinfspOk] = useState(false);
  const [mountId, setMountId] = useState<string | null>(null);
  const [mountPoint, setMountPoint] = useState('');
  const [mountedOf, setMountedOf] = useState('');

  // Whether the currently selected partition can be browsed.
  const currentPartition = info?.partitions.find((p) => p.partitionIndex === partitionIndex);
  const currentBrowsable = currentPartition ? currentPartition.browsable !== false : false;
  const [mounting, setMounting] = useState(false);
  const [mountError, setMountError] = useState('');
  // Optional drive letter for the mount ('' = let WinFsp pick one). Letters
  // already in use are offered disabled, so the picker cannot collide.
  const [mountLetter, setMountLetter] = useState('');
  const [usedLetters, setUsedLetters] = useState<string[]>([]);
  // The mount-status listener is registered once ([]); it must read the current
  // mount id / image key through refs or it closes over null and drops every event.
  const mountIdRef = useRef<string | null>(null);
  const mountKeyRef = useRef('');
  // Debounced unlocks are keyed by image + passphrase. Without this guard,
  // adding info readiness to the effect dependencies would re-open forever.
  const lastUnlockAttempt = useRef<string | null>(null);

  useEffect(() => {
    void window.electronAPI
      .winfspStatus()
      .then((status: { available: boolean; note?: string }) => {
        setWinfspOk(status.available);
        if (!status.available && status.note && status.note !== 'not attempted') {
          setMountError(t('browse.mount.winfspUnavailable', { note: status.note }));
        }
      })
      .catch(() => setWinfspOk(false));
    const unsubscribe = window.electronAPI.onMountStatus((status: MountStatus) => {
      // Late/foreign events (previous mount, unmount after navigate) must not
      // touch this view unless they belong to the active mount id.
      if (!mountIdRef.current || status.id !== mountIdRef.current) return;
      if (status.state === 'mounted') {
        setMountPoint(status.mountPoint ?? '');
        setMountedOf(mountKeyRef.current);
        setMounting(false);
        setMountError('');
      } else if (status.state === 'unmounted') {
        if (status.ok === false) {
          setMountError(status.error ?? t('browse.mount.removedUnexpectedly'));
        }
        mountIdRef.current = null;
        mountKeyRef.current = '';
        setMountId(null);
        setMountPoint('');
        setMountedOf('');
        setMounting(false);
      }
    });
    return () => {
      unsubscribe();
    };
    // Listener is registered once; `t` only supplies English fallback text.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    return () => {
      void window.electronAPI.browseClose();
    };
  }, []);

  useEffect(() => {
    if (imagePath && partitionIndex !== null && currentBrowsable) {
      void loadDirectory('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imagePath, partitionIndex, passphrase, activeLuksPassphrase, currentBrowsable]);

  // Auto-mount triggered by context menu "Mount image" verb
  useEffect(() => {
    if (autoMount && imagePath && partitionIndex !== null && currentBrowsable && !mountId && !mounting) {
      void handleMount();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoMount, imagePath, partitionIndex]);

  useEffect(() => {
    if (!initialImagePath) return;
    let alive = true;
    Promise.resolve().then(() => {
      if (alive) void openImage(initialImagePath);
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialImagePath]);

  const openImage = async (path: string, keepSelection = false, submittedLuks?: string) => {
    // A different image must not inherit the previous image's LUKS passphrase.
    const luksForCall = keepSelection ? (submittedLuks ?? activeLuksPassphrase) || undefined : undefined;
    if (!keepSelection) {
      setImagePath(path);
      setPartitionIndex(null);
      setNodes([]);
      setCwd('');
      setNotice('');
      setLuksPassphrase('');
      setActiveLuksPassphrase('');
    }
    setError('');
    try {
      const loaded = await window.electronAPI.browsePartitions(
        path,
        passphrase || undefined,
        luksForCall
      );
      setInfo(loaded);
      if (keepSelection) {
        setActiveLuksPassphrase(submittedLuks ?? activeLuksPassphrase);
        // Re-open after a passphrase change: keep the current partition. When
        // it is browsable again the unlock succeeded; otherwise its refusal
        // reason (wrong passphrase, LVM PV now unlocked, ...) stays visible.
        const current = loaded.partitions.find((p: BrowsePartition) => p.partitionIndex === partitionIndex);
        if (current) {
          if (current.browsable !== false) {
            setNotice(submittedLuks !== undefined ? t('browse.luks.unlocked') : t('browse.imageUnlocked'));
          } else {
            setNotice('');
            if (needsBrowsePartitionError(current.reason)) {
              setError(t('browse.error.noBrowsablePartitions'));
            }
          }
          return;
        }
      }
      const browsable = loaded.partitions.filter((p: BrowsePartition) => p.browsable !== false);
      if (browsable.length > 0) {
        setPartitionIndex(browsable[0].partitionIndex);
      } else if (loaded.partitions.length > 0) {
        // Partitions exist but none are browsable — still show the list so the
        // user can see which filesystems are present. An exact refusal reason
        // (encrypted/split/delta Macrium container) is shown by the partition
        // hint below; only set a generic error when there is no reason.
        setPartitionIndex(loaded.partitions[0].partitionIndex);
        const refusal = loaded.partitions.find((p: BrowsePartition) => p.reason)?.reason;
        if (needsBrowsePartitionError(refusal)) {
          setError(t('browse.error.noBrowsablePartitions'));
        }
      } else {
        setError(t('browse.error.noPartitions'));
      }
    } catch (e: unknown) {
      // A wrong passphrase must not discard the partition list: keep the locked
      // view so the user can correct the field instead of re-selecting a file.
      if (!keepSelection) setInfo(null);
      setError(e instanceof Error ? e.message : t('browse.error.readFailed'));
    }
  };

  // Password-protected Macrium images (.mrimgx and .mrimg) re-open shortly
  // after the passphrase changes (debounced while typing), so the partition
  // list reflects the unlocked — or wrong-key — state without an explicit button.
  // info readiness is a dependency too: a passphrase typed before the locked
  // image info arrives must still trigger the unlock.
  useEffect(() => {
    if (!shouldReopenForPassphrase(imagePath, info?.encrypted, info?.imageFormat)) return;
    const key = browsePassphraseAttemptKey(imagePath, passphrase);
    if (lastUnlockAttempt.current === key) return;
    const timer = setTimeout(() => {
      lastUnlockAttempt.current = key;
      void openImage(imagePath, true);
    }, 500);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [passphrase, imagePath, info?.encrypted, info?.imageFormat]);

  const handleSelectImage = async () => {
    const path = await window.electronAPI.selectFile({
      filters: [
        { name: t('browse.filter.allSupported'), extensions: ['opbs', 'mrimgx', 'mrimg'] },
        { name: t('browse.filter.backupImages'), extensions: ['opbs'] },
        { name: t('browse.filter.macrium'), extensions: ['mrimgx', 'mrimg'] },
        { name: t('browse.filter.allFiles'), extensions: ['*'] }
      ]
    });
    if (path) {
      await openImage(path);
    }
  };

  const loadDirectory = async (relPath: string) => {
    if (partitionIndex === null) return;
    setLoading(true);
    setError('');
    try {
      const list = await window.electronAPI.browseList(
        imagePath,
        partitionIndex,
        relPath,
        passphrase || undefined,
        activeLuksPassphrase || undefined
      );
      setNodes(list);
      setCwd(relPath);
    } catch (e: unknown) {
      // Never leave the previous partition's (or folder's) contents on screen
      // under a new selection: it reads as if that partition had them.
      setNodes([]);
      setCwd('');
      setError(e instanceof Error ? e.message : t('browse.error.listFailed'));
    } finally {
      setLoading(false);
    }
  };

  /** Switch partition, clearing the old listing before anything is read. */
  const selectPartition = (index: number): void => {
    if (index === partitionIndex) return;
    setNodes([]);
    setCwd('');
    setError('');
    setPartitionIndex(index);
  };

  const joinPath = (base: string, name: string): string => {
    if (!base) return name;
    return `${base}/${name}`;
  };

  const stripLastSegment = (relPath: string): string => {
    if (!relPath) return '';
    const idx = relPath.lastIndexOf('/');
    return idx === -1 ? '' : relPath.slice(0, idx);
  };

  const onEnterDir = (node: BrowseNode) => {
    if (!node.isDirectory) return;
    setExpanded((prev) => new Set(prev).add(node.id));
    void loadDirectory(joinPath(cwd, node.name));
  };

  const onUp = () => {
    void loadDirectory(stripLastSegment(cwd));
  };

  // Extraction runs on a worker thread in the main process; this is its latest report.
  const [extractProgress, setExtractProgress] = useState<{ files: number; bytes: number; current: string } | null>(null);
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => window.electronAPI.onBrowseExtractProgress(setExtractProgress), []);

  const cancelExtraction = async () => {
    setCancelling(true);
    try {
      await window.electronAPI.browseExtractCancel();
    } catch {
      // the extraction ends on its own either way
    }
  };

  const extractTarget = async (relPath: string, displayName: string, isDir: boolean) => {
    if (partitionIndex === null) return;
    let outPath: string | undefined;
    if (isDir) {
      // Folder picker: the chosen folder is the destination root, and the
      // directory is recreated inside it as <folder>/<name>.
      outPath = await window.electronAPI.selectDirectory({
        title: t('browse.extract.chooseFolder', { name: displayName })
      });
    } else {
      const suggested = displayName.replace(/[<>:"/\\|?*]/g, '_');
      outPath = await window.electronAPI.selectSaveFile({
        filters: [{ name: t('browse.filter.extractedFiles'), extensions: ['*'] }],
        name: suggested
      });
    }
    if (!outPath) return;
    setExtracting(relPath);
    setExtractProgress(null);
    setCancelling(false);
    setNotice('');
    try {
      const result = await window.electronAPI.browseExtract(
        imagePath,
        partitionIndex,
        relPath,
        outPath,
        passphrase || undefined,
        activeLuksPassphrase || undefined
      );
      const problems = result.problems ?? [];
      const skipped = problems.filter((p) => p.kind === 'skipped');
      const renamed = problems.filter((p) => p.kind === 'renamed');
      setNotice(
        result.cancelled
          ? cancelledNotice(result.outPath, result.files, isDir, result.partial === true, t)
          : t('browse.extract.done', { count: result.files, path: result.outPath }) +
              (renamed.length > 0 ? t('browse.extract.renamed', { count: renamed.length }) : '')
      );
      if (skipped.length > 0) {
        // Say which files were not recovered and why, rather than leaving a short folder to be noticed later.
        const shown = skipped.slice(0, 3).map((p) => `${p.path}: ${p.reason}`).join(' ');
        const more = skipped.length > 3 ? t('browse.extract.skippedMore', { count: skipped.length - 3 }) : '';
        setError(t('browse.extract.skipped', { count: skipped.length, details: shown, more }));
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : t('browse.error.extractionFailed'));
    } finally {
      setExtracting(null);
      setExtractProgress(null);
      setCancelling(false);
    }
  };

  const handleExtract = (node: BrowseNode) =>
    void extractTarget(joinPath(cwd, node.name), node.name, node.isDirectory);

  const handleExtractCurrent = () => {
    if (partitionIndex === null) return;
    const displayName = cwd ? cwd.split('/').pop() ?? cwd : t('browse.partitionDefaultName', { index: partitionIndex });
    void extractTarget(cwd, displayName, true);
  };

  const handleMount = async (): Promise<void> => {
    if (partitionIndex === null || mountIdRef.current || mounting) return;
    setMounting(true);
    setMountError('');
    try {
      const result = await window.electronAPI.mountImage({
        imagePath,
        partitionIndex,
        label: t('browse.mount.label', {
          name: imagePath.split(/[\\/]/).pop() ?? t('browse.mount.imageFallback'),
          index: partitionIndex
        }),
        ...(mountLetter ? { driveLetter: mountLetter } : {}),
        passphrase: passphrase || undefined,
        luksPassphrase: activeLuksPassphrase || undefined
      });
      // Refs first so a concurrent mount-status event is not dropped.
      const key = `${imagePath}#${partitionIndex}`;
      mountKeyRef.current = key;
      mountIdRef.current = result.id ?? null;
      if (!result.ok || !result.id) {
        setMountError(result.error ?? t('browse.mount.failed'));
        setMountId(null);
        setMounting(false);
        setMountPoint('');
        setMountedOf('');
      } else {
        setMountId(result.id);
        // The invoke resolves only after the helper reports mounted, so the
        // bar can flip without depending on a separate progress event.
        setMountPoint(result.mountPoint || '');
        setMountedOf(key);
        setMounting(false);
        setMountError('');
      }
    } catch (e: unknown) {
      mountIdRef.current = null;
      mountKeyRef.current = '';
      setMountError(e instanceof Error ? e.message : t('browse.mount.failed'));
      setMounting(false);
    }
  };

  const handleUnmount = async (): Promise<void> => {
    const id = mountIdRef.current;
    if (!id) return;
    await window.electronAPI.unmountImage(id);
  };

  // Drive letters already in use on this machine, for the optional
  // mount-letter picker. Best-effort: an empty list just means every letter
  // looks free (WinFsp then still refuses a taken one).
  const refreshUsedLetters = useCallback(async () => {
    try {
      const groups = await window.electronAPI.mediaDrives();
      setUsedLetters(
        [...(groups?.primary ?? []), ...(groups?.others ?? [])].map((d) => (d.letter ?? '').toUpperCase())
      );
    } catch {
      /* keep whatever list we have */
    }
  }, []);

  useEffect(() => {
    // Deferred so the initial setState does not run synchronously inside the
    // effect (react-hooks/set-state-in-effect).
    const timer = setTimeout(() => void refreshUsedLetters(), 0);
    return () => clearTimeout(timer);
  }, [refreshUsedLetters, mountPoint]);

  const formatSize = (bytes: number): string => {
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let size = bytes;
    let unitIndex = 0;
    while (size >= 1024 && unitIndex < units.length - 1) {
      size /= 1024;
      unitIndex++;
    }
    return `${size.toFixed(1)} ${units[unitIndex]}`;
  };

  const breadcrumbSegments = cwd ? cwd.split('/') : [];

  return (
    <div className="browse-view">
      <div className="wizard-header">
        <h1>{t('browse.title')}</h1>
        <p className="field-hint">
          {t('browse.intro')}
        </p>
      </div>

      <div className="image-selector">
        <div className="current-path">
          <label>{t('browse.imageLabel')}</label>
          <div className="path-input">
            <input type="text" value={imagePath} readOnly placeholder={t('browse.selectImagePlaceholder')} />
            <button onClick={handleSelectImage}>{t('browse.browse')}</button>
          </div>
        </div>

        {needsBrowsePassphrase(info?.encrypted) && (
          <div className="setting-item">
            <label>{t('browse.passphraseLabel')}</label>
            <PassphraseInput
              value={passphrase}
              onChange={setPassphrase}
              placeholder={t('browse.passphrasePlaceholder')}
              ariaLabel={t('browse.passphraseAria')}
            />
          </div>
        )}

        {info?.partitions.some((p) => p.luks) && (
          <div className="setting-item">
            <label>{t('browse.luks.passphraseLabel')}</label>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <PassphraseInput
                value={luksPassphrase}
                onChange={setLuksPassphrase}
                placeholder={t('browse.luks.passphrasePlaceholder')}
                ariaLabel={t('browse.luks.passphraseAria')}
                onEnter={() => {
                  if (imagePath) void openImage(imagePath, true, luksPassphrase);
                }}
              />
              <button
                type="button"
                className="btn-secondary btn-small"
                disabled={!imagePath}
                onClick={() => {
                  if (imagePath) void openImage(imagePath, true, luksPassphrase);
                }}
              >
                {t('browse.luks.unlock')}
              </button>
            </div>
          </div>
        )}

        {info && info.partitions.length > 0 && (
          <div className="setting-item">
            <label>{t('browse.partitionLabel')}</label>
            <select
              value={partitionIndex ?? ''}
              onChange={(e) => selectPartition(parseInt(e.target.value))}
            >
              {info.partitions.map((p) => (
                <option
                  key={p.partitionIndex}
                  value={p.partitionIndex}
                  disabled={p.browsable === false}
                >
                  {p.label ? `${p.label} — ${formatSize(p.size)}` : t('browse.partitionOption', { index: p.partitionIndex, size: formatSize(p.size) })}
                  {p.fsType ? t('browse.partitionFs', { fs: p.fsType }) : ''}
                  {p.browsable === false ? t('browse.partitionNotBrowsable') : ''}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {(mountPoint || (mountedOf && mountedOf === `${imagePath}#${partitionIndex}`)) ? (
        <div className="mount-bar mount-active">
          <span className="mount-point">{t('browse.mount.mountedAt', { target: mountPoint || mountedOf })}</span>
          <button className="btn-secondary btn-small" onClick={() => void handleUnmount()}>
            {t('browse.mount.unmount')}
          </button>
        </div>
      ) : (
        <div className="mount-bar">
          <label className="field-hint" htmlFor="mount-letter">
            {t('browse.mount.letter')}
          </label>
          <select
            id="mount-letter"
            value={mountLetter}
            onChange={(e) => setMountLetter(e.target.value)}
            disabled={mounting}
            aria-label={t('browse.mount.letterAria')}
          >
            <option value="">{t('browse.mount.auto')}</option>
            {'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((L) => (
              <option key={L} value={`${L}:`} disabled={usedLetters.includes(L) && mountLetter !== `${L}:`}>
                {L}: {usedLetters.includes(L) ? t('browse.mount.inUse') : ''}
              </option>
            ))}
          </select>
          <button
            className="btn-secondary btn-small"
            disabled={mounting || partitionIndex === null || currentPartition?.fsType !== 'NTFS'}
            onClick={() => void handleMount()}
          >
            {mounting ? t('browse.mount.mounting') : t('browse.mount.action')}
          </button>
          {!winfspOk && <span className="field-hint">{t('browse.mount.winfspMissing')}</span>}
          {winfspOk && currentPartition && currentPartition.fsType !== 'NTFS' && (
            <span className="field-hint">{t('browse.mount.ntfsOnly')}</span>
          )}
          {mountError && <span className="error-text">{mountError}</span>}
        </div>
      )}

      {error && (
        <div className="error-message">
          <p>{error}</p>
        </div>
      )}

      {notice && (
        <div className="success-message">
          <p>{notice}</p>
        </div>
      )}

      {extracting !== null && (
        // Deliberately not a live region: the figures change several times a second and would be
        // announced continuously. The outcome is announced where the notice/error is shown.
        <div className="field-hint" style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {cancelling
              ? t('browse.extract.cancelling')
              : extractProgress
                ? t('browse.extract.progress', { count: extractProgress.files, size: formatSize(extractProgress.bytes) }) +
                  (extractProgress.current ? t('browse.extract.progressCurrent', { path: extractProgress.current }) : '')
                : t('browse.extract.preparing')}
          </span>
          <button className="btn btn-secondary" onClick={() => void cancelExtraction()} disabled={cancelling}>
            {t('browse.extract.cancel')}
          </button>
        </div>
      )}

      {imagePath && partitionIndex !== null && !currentBrowsable && currentPartition && (
        <div className="error-message">
          <p>{browsePartitionHint(currentPartition, t)}</p>
        </div>
      )}

      {(imagePath && partitionIndex !== null && currentBrowsable) && (
        <div className="file-browser">
          <div className="breadcrumb-bar">
            <button className="btn-secondary btn-small" onClick={onUp} disabled={!cwd}>
              {t('browse.up')}
            </button>
            <div className="breadcrumb">
              <span
                className={`crumb ${cwd === '' ? 'active' : ''}`}
                onClick={() => void loadDirectory('')}
              >
                /
              </span>
              {breadcrumbSegments.map((seg, i) => {
                const crumbPath = breadcrumbSegments.slice(0, i + 1).join('/');
                const isLast = i === breadcrumbSegments.length - 1;
                return (
                  <span key={crumbPath} className="crumb-wrap">
                    <span className="crumb-sep">›</span>
                    <span
                      className={`crumb ${isLast ? 'active' : ''}`}
                      onClick={() => void loadDirectory(crumbPath)}
                    >
                      {seg}
                    </span>
                  </span>
                );
              })}
            </div>
            <button
              className="btn-secondary btn-small btn-extract-dir"
              disabled={loading || extracting !== null}
              onClick={handleExtractCurrent}
              title={t('browse.extract.folderTitle')}
            >
              {extracting === cwd ? t('browse.extract.extracting') : t('browse.extract.folder')}
            </button>
          </div>

          <div className="file-table">
            <div className="file-table-head">
              <span className="col-name">{t('browse.col.name')}</span>
              <span className="col-size">{t('browse.col.size')}</span>
              <span className="col-modified">{t('browse.col.modified')}</span>
              <span className="col-actions" />
            </div>
            {loading ? (
              <p className="table-empty">{t('browse.loading')}</p>
            ) : nodes.length === 0 ? (
              <p className="table-empty">{t('browse.emptyDirectory')}</p>
            ) : (
              nodes.map((node) => (
                <div className="file-row" key={node.id}>
                  <span
                    className={`col-name node-name ${node.isDirectory ? 'is-dir' : ''}`}
                    onDoubleClick={() => onEnterDir(node)}
                    title={
                      node.isDirectory
                        ? t('browse.node.openTitle')
                        : node.isEncrypted
                          ? t('browse.node.efsTitle', { name: node.name })
                          : node.name
                    }
                  >
                    {node.isDirectory ? '📁' : node.isEncrypted ? '🔒' : '📄'} {node.name}
                  </span>
                  <span className="col-size">
                    {node.isDirectory ? '—' : formatSize(node.size)}
                  </span>
                  <span className="col-modified">
                    {node.modified ? new Date(node.modified / 10000 - 11644473600000).toLocaleString() : ''}
                  </span>
                  <span className="col-actions">
                    {node.isDirectory ? (
                      <>
                        <button className="btn-secondary btn-small" onClick={() => onEnterDir(node)}>
                          {t('browse.open')}
                        </button>
                        <button
                          className="btn-primary btn-small"
                          disabled={extracting !== null}
                          onClick={() => handleExtract(node)}
                        >
                          {extracting === joinPath(cwd, node.name) ? t('browse.extract.extracting') : t('browse.extract.action')}
                        </button>
                      </>
                    ) : (
                      <button
                        className="btn-primary btn-small"
                        disabled={extracting !== null}
                        onClick={() => handleExtract(node)}
                        title={
                          node.isEncrypted
                            ? t('browse.extract.efsTitle')
                            : undefined
                        }
                      >
                        {extracting === joinPath(cwd, node.name)
                          ? t('browse.extract.extracting')
                          : node.isEncrypted
                            ? t('browse.extract.efs')
                            : t('browse.extract.action')}
                      </button>
                    )}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {onComplete && (
        <div className="wizard-actions">
          <button className="btn-secondary" onClick={onComplete}>
            {t('browse.back')}
          </button>
        </div>
      )}
    </div>
  );
}

export default BrowseView;