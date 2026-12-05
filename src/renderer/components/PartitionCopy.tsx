import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { planTargetLayout } from '../../main/utils/clone-layout';
import { useI18n } from '../lib/i18n/I18nProvider';

const MiB = 1024 * 1024;
const GiB = 1024 * MiB;

function alignUpMiB(bytes: number): number {
  return Math.ceil(bytes / MiB) * MiB;
}

interface DragSource {
  diskIndex: number;
  partitionIndex: number;
}

interface PlacedDrop {
  partitionIndex: number;
}

interface ProgressInfo {
  phase: string;
  percentComplete: number;
  bytesProcessed: number;
  totalBytes: number;
  speed: number;
  currentPartition: string;
}

interface PartitionInfo {
  partitionIndex: number;
  offset: number;
  size: number;
  driveLetter?: string | null;
  label?: string;
  fsType?: string;
  usedSpace?: number;
}

interface DiskInfo {
  index: number;
  model: string;
  size: number;
  partitions: PartitionInfo[];
}

interface ClonePreflightResult {
  ok: boolean;
  error?: string;
  targetDiskPartitionCount?: number;
  writeTableScheme?: string | null;
  warnings?: string[];
}

interface CloneRunResult {
  warnings: string[];
}

function PartitionCopy({ onComplete }: { onComplete: () => void }) {
  const { t } = useI18n();
  const [disks, setDisks] = useState<DiskInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [targetDiskIndex, setTargetDiskIndex] = useState<number | null>(null);
  const [sourceDiskIndex, setSourceDiskIndex] = useState<number | null>(null);
  const [placed, setPlaced] = useState<PlacedDrop[]>([]);
  const [growLast, setGrowLast] = useState(true);
  const [shrinkToFit, setShrinkToFit] = useState(true);
  // Per-partition target size in GB (string so an empty field means "keep the
  // source size"). A smaller value shrinks the filesystem on the copy; only
  // NTFS can grow, so FAT32 entries are capped at the source size.
  const [sizeGb, setSizeGb] = useState<Record<number, string>>({});

  const [dragOver, setDragOver] = useState<number | null>(null);
  const [dragSource, setDragSource] = useState<DragSource | null>(null);
  const dragRef = useRef<DragSource | null>(null);

  const [preflightState, setPreflightState] = useState<{ configKey: string; result: ClonePreflightResult | null; error?: string } | null>(null);
  const [ack, setAck] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const [phase, setPhase] = useState<'config' | 'running' | 'done' | 'error'>('config');
  const [progress, setProgress] = useState<ProgressInfo | null>(null);
  const [result, setResult] = useState<CloneRunResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadDisks = async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const list: DiskInfo[] = await window.electronAPI.getDisks();
      setDisks(list);
    } catch (e: unknown) {
      setLoadError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    void window.electronAPI.getDisks().then((list: DiskInfo[]) => {
      if (!cancelled) {
        setDisks(list);
        setLoading(false);
      }
    }).catch((e: unknown) => {
      if (!cancelled) {
        setLoadError(e instanceof Error ? e.message : String(e));
        setLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const cleanup = window.electronAPI.onCloneProgress((p: ProgressInfo) => {
      setProgress({ ...p });
    });
    return cleanup;
  }, []);

  const targetDisk = targetDiskIndex !== null ? disks.find((d) => d.index === targetDiskIndex) : null;

  const partitionOf = useCallback((diskIndex: number, partitionIndex: number): PartitionInfo | null => {
    const disk = disks.find((d) => d.index === diskIndex);
    if (!disk) return null;
    return disk.partitions.find((p) => p.partitionIndex === partitionIndex) ?? null;
  }, [disks]);

  const partitionLabel = useCallback((p: PartitionInfo | null | undefined): string => {
    if (!p) return t('partitionCopy.partitionFallback');
    if (p.driveLetter) return `${p.driveLetter}:`;
    return p.label ?? t('partitionCopy.partitionLabel', { index: p.partitionIndex });
  }, [t]);

  // Filesystem capabilities for per-partition sizing: NTFS can both grow and
  // shrink on clone; FAT32 can only shrink; anything else is fixed at its
  // source size (the helper could not honour a different one).
  const sizingBounds = (p: PartitionInfo): { minBytes: number; maxBytes: number } => {
    const used = alignUpMiB((p.usedSpace ?? 0) + MiB);
    if (p.fsType === 'NTFS') return { minBytes: used, maxBytes: Number.MAX_SAFE_INTEGER };
    if (p.fsType === 'FAT32') return { minBytes: used, maxBytes: p.size };
    return { minBytes: p.size, maxBytes: p.size };
  };

  const plan = useMemo(() => {
    if (targetDiskIndex === null || sourceDiskIndex === null || placed.length === 0 || !targetDisk) return null;
    const parts = placed
      .map((d) => partitionOf(sourceDiskIndex, d.partitionIndex))
      .filter((p) => p !== null)
      .map((p) => {
        // Auto-scale NTFS and FAT32 partitions (the filesystems shrink-on-clone
        // supports); any other filesystem keeps its source size and the planner
        // errors instead of emitting a size the helper can't honour.
        const shrinkable = p.fsType === 'NTFS' || p.fsType === 'FAT32';
        const { minBytes, maxBytes } = sizingBounds(p);
        // An explicit user size wins: clamp it to what the filesystem supports
        // and pin it (fixedSize) so growLast / shrinkToFit never override it.
        const raw = sizeGb[p.partitionIndex];
        let size = p.size;
        let fixedSize = false;
        if (raw !== undefined && raw.trim() !== '') {
          const parsed = Number(raw);
          if (Number.isFinite(parsed) && parsed > 0) {
            size = alignUpMiB(Math.min(Math.max(parsed * GiB, minBytes), maxBytes));
            // Pinned whenever the user entered a value — even the source size —
            // so growLast / shrinkToFit never override an explicit choice.
            fixedSize = true;
          }
        }
        return {
          partitionIndex: p.partitionIndex,
          offset: p.offset,
          size,
          label: partitionLabel(p),
          noShrink: !shrinkable,
          minSize: shrinkable ? minBytes : undefined,
          fixedSize
        };
      });
    if (parts.length === 0) return null;
    return planTargetLayout(parts, targetDisk.size, { growLast, shrinkToFit });
  }, [placed, targetDiskIndex, sourceDiskIndex, targetDisk, growLast, shrinkToFit, sizeGb, partitionOf, partitionLabel]);

  const cloneConfig = useMemo(() => {
    if (!plan || !plan.ok || sourceDiskIndex === null || targetDiskIndex === null) return null;
    return {
      sourceDiskIndex,
      sourcePartitions: placed.map((d) => d.partitionIndex),
      targetDiskIndex,
      targetLayout: plan.targets.map((t) => ({ partitionIndex: t.partitionIndex, offset: t.offset, size: t.size })),
      usedBlocksOnly: true,
      acknowledgeLayout: true,
      tableScheme: 'gpt'
    };
  }, [plan, sourceDiskIndex, targetDiskIndex, placed]);

  const configKey = useMemo(() => (cloneConfig ? JSON.stringify(cloneConfig) : null), [cloneConfig]);

  const currentPreflight = preflightState && preflightState.configKey === configKey ? preflightState : null;
  const preflightError = currentPreflight?.error ?? null;

  useEffect(() => {
    if (phase !== 'config' || !cloneConfig || !configKey) return;
    let cancelled = false;
    void window.electronAPI.clonePreflight(cloneConfig).then((p: ClonePreflightResult) => {
      if (cancelled) return;
      if (p?.ok) {
        setPreflightState({ configKey, result: p });
      } else {
        setPreflightState({ configKey, result: null, error: p?.error ?? t('partitionCopy.error.planRejected') });
      }
    }).catch((e: unknown) => {
      if (!cancelled) {
        setPreflightState({ configKey, result: null, error: e instanceof Error ? e.message : String(e) });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [cloneConfig, configKey, phase, t]);

  const selectTarget = (diskIndex: number) => {
    if (targetDiskIndex !== null && targetDiskIndex !== diskIndex && placed.length > 0) {
      setPlaced([]);
      setSizeGb({});
      setSourceDiskIndex(null);
      setPreflightState(null);
      setAck(false);
      setNote(t('partitionCopy.note.targetSwitched'));
    }
    setTargetDiskIndex(diskIndex);
    setNote(null);
  };

  const addDrop = (source: DragSource) => {
    if (source.diskIndex === targetDiskIndex) {
      setNote(t('partitionCopy.note.sameDiskPartition'));
      return;
    }
    if (sourceDiskIndex !== null && source.diskIndex !== sourceDiskIndex) {
      setNote(t('partitionCopy.note.sameSource'));
      return;
    }
    setNote(null);
    if (sourceDiskIndex === null) {
      setSourceDiskIndex(source.diskIndex);
    }
    setPlaced((prev) => {
      if (prev.some((d) => d.partitionIndex === source.partitionIndex)) return prev;
      return [...prev, { partitionIndex: source.partitionIndex }];
    });
  };

  const addAll = (disk: DiskInfo) => {
    if (targetDiskIndex === null) {
      setNote(t('partitionCopy.note.selectTargetFirst'));
      return;
    }
    const empty = disk.partitions.length === 0;
    if (empty) {
      setNote(t('partitionCopy.note.diskEmpty', { index: disk.index }));
      return;
    }
    setNote(null);
    if (disk.index === targetDiskIndex) {
      setNote(t('partitionCopy.note.diskItself'));
      return;
    }
    if (sourceDiskIndex !== null && disk.index !== sourceDiskIndex) {
      setNote(t('partitionCopy.note.sameSource'));
      return;
    }
    if (sourceDiskIndex === null) {
      setSourceDiskIndex(disk.index);
    }
    setPlaced((prev) => {
      const seen = new Set(prev.map((d) => d.partitionIndex));
      const additions = disk.partitions
        .map((p) => p.partitionIndex)
        .filter((i: number) => !seen.has(i))
        .map((i: number) => ({ partitionIndex: i }));
      return [...prev, ...additions];
    });
  };

  const removeDrop = (partitionIndex: number) => {
    setSizeGb((prev) => {
      if (!(partitionIndex in prev)) return prev;
      const next = { ...prev };
      delete next[partitionIndex];
      return next;
    });
    setPlaced((prev) => {
      const next = prev.filter((d) => d.partitionIndex !== partitionIndex);
      if (next.length === 0) {
        setSourceDiskIndex(null);
      }
      return next;
    });
  };

  const onDrop = (diskIndex: number) => {
    const source = dragRef.current;
    dragRef.current = null;
    setDragOver(null);
    if (!source) return;
    if (targetDiskIndex !== null && targetDiskIndex !== diskIndex && placed.length > 0) {
      selectTarget(diskIndex);
    }
    setTargetDiskIndex(diskIndex);
    addDrop(source);
  };

  const reset = () => {
    setTargetDiskIndex(null);
    setSourceDiskIndex(null);
    setPlaced([]);
    setSizeGb({});
    setPreflightState(null);
    setAck(false);
    setNote(null);
    setProgress(null);
    setResult(null);
    setErrorMsg(null);
    setPhase('config');
  };

  const start = async () => {
    if (!cloneConfig || !currentPreflight?.result?.ok) return;
    setPhase('running');
    try {
      const res = await window.electronAPI.startClone(cloneConfig);
      setResult(res as unknown as CloneRunResult);
      setPhase('done');
    } catch (e: unknown) {
      setErrorMsg(e instanceof Error ? e.message : String(e));
      setPhase('error');
    }
  };

  const formatSize = (bytes: number): string => {
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let size = bytes;
    let unitIndex = 0;
    while (size >= 1024 && unitIndex < units.length - 1) {
      size /= 1024;
      unitIndex++;
    }
    return `${size.toFixed(2)} ${units[unitIndex]}`;
  };

  if (loading) {
    return <div className="dashboard"><h1>{t('partitionCopy.title')}</h1><p>{t('partitionCopy.loadingDisks')}</p></div>;
  }

  if (loadError) {
    return (
      <div className="dashboard">
        <h1>{t('partitionCopy.title')}</h1>
        <div className="error-message"><p>{loadError}</p></div>
        <div className="wizard-actions">
          <button className="btn-primary" onClick={() => void loadDisks()}>{t('partitionCopy.retry')}</button>
        </div>
      </div>
    );
  }

  if (phase === 'running') {
    return (
      <div className="dashboard">
        <h1>{t('partitionCopy.inProgress')}</h1>
        <div className="progress-container">
          <div className="progress-bar">
            <div className="progress-fill" style={{ width: `${progress?.percentComplete || 0}%` }} />
          </div>
          <div className="progress-info">
            <p>{t('partitionCopy.progress.phase', { phase: progress?.phase || t('partitionCopy.progress.preparing') })}</p>
            <p>{t('partitionCopy.progress.percent', { percent: Math.round((progress?.percentComplete || 0) * 10) / 10 })}</p>
            {progress?.currentPartition && <p>{t('partitionCopy.progress.partition', { partition: progress.currentPartition })}</p>}
          </div>
        </div>
        <div className="wizard-actions">
          <button className="btn-danger" onClick={() => void window.electronAPI.cancelClone()}>
            {t('partitionCopy.cancel')}
          </button>
        </div>
      </div>
    );
  }

  if (phase === 'done') {
    return (
      <div className="dashboard">
        <h1>{t('partitionCopy.complete')}</h1>
        <div className="success-message">
          <p>{t('partitionCopy.completeDetail')}</p>
          <p>{t('partitionCopy.sourceUnchanged')}</p>
          {(result?.warnings?.length ?? 0) > 0 && (
            <p className="dashboard-message">{result!.warnings.join('; ')}</p>
          )}
        </div>
        <div className="wizard-actions">
          <button className="btn-primary" onClick={() => void loadDisks().then(() => reset())}>{t('partitionCopy.startAnother')}</button>
          <button className="btn-secondary" onClick={onComplete}>{t('partitionCopy.done')}</button>
        </div>
      </div>
    );
  }

  if (phase === 'error') {
    return (
      <div className="dashboard">
        <h1>{t('partitionCopy.failed')}</h1>
        <div className="error-message"><p>{errorMsg}</p></div>
        <div className="wizard-actions">
          <button className="btn-primary" onClick={reset}>{t('partitionCopy.backToSetup')}</button>
        </div>
      </div>
    );
  }

  const sourceCandidates = disks.filter((d) => d.partitions.length > 0);

  return (
    <div className="dashboard">
      <h1>{t('partitionCopy.title')}</h1>
      <p className="copy-intro">
        {t('partitionCopy.intro')}
      </p>

      {note && (
        <div className="copy-note"><span>{note}</span></div>
      )}

      <div className="copy-layout">
        <div className="copy-sources">
          <h2>{t('partitionCopy.sourceDisks')}</h2>
          {sourceCandidates.map((disk) => (
            <div key={disk.index} className="copy-source-card">
              <div className="copy-source-head">
                <strong>{t('partitionCopy.disk', { index: disk.index })}</strong>
                <span>{disk.model || t('partitionCopy.unknownModel')} · {formatSize(disk.size)}</span>
                <button
                  className="btn-secondary btn-small"
                  disabled={targetDiskIndex === null || phase !== 'config'}
                  onClick={() => addAll(disk)}
                >
                  {t('partitionCopy.copyAll')}
                </button>
              </div>
              <div className="copy-chip-list">
                {disk.partitions.map((p) => {
                  const usedHere = placed.some((d) => d.partitionIndex === p.partitionIndex) && sourceDiskIndex === disk.index;
                  return (
                    <div
                      key={p.partitionIndex}
                      draggable
                      className={`copy-chip ${usedHere ? 'used' : ''}`}
                      onDragStart={(e) => {
                        e.dataTransfer.setData('text/plain', `part-${disk.index}-${p.partitionIndex}`);
                        e.dataTransfer.effectAllowed = 'copy';
                        dragRef.current = { diskIndex: disk.index, partitionIndex: p.partitionIndex };
                        setDragSource({ diskIndex: disk.index, partitionIndex: p.partitionIndex });
                      }}
                      onDragEnd={() => {
                        dragRef.current = null;
                        setDragSource(null);
                        setDragOver(null);
                      }}
                    >
                      <span className="copy-chip-label">{partitionLabel(p)}</span>
                      <span className="copy-chip-size">{formatSize(p.size)}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        <div className="copy-targets">
          <h2>{t('partitionCopy.targetDisks')}</h2>
          <p className="copy-hint">{t('partitionCopy.targetHint')}</p>
          {disks.map((disk) => {
            const isActive = targetDiskIndex === disk.index;
            const isSourceOfDrag = dragSource?.diskIndex === disk.index;
            const disabledTarget = phase !== 'config';
            return (
              <div
                key={disk.index}
                className={`copy-target-well ${isActive ? 'active' : ''} ${dragOver === disk.index ? 'drag-over' : ''}`}
                onClick={() => selectTarget(disk.index)}
                onDragOver={(e) => {
                  if (isSourceOfDrag || disabledTarget) return;
                  e.preventDefault();
                  setDragOver(disk.index);
                }}
                onDragLeave={() => {
                  if (dragOver === disk.index) setDragOver(null);
                }}
                onDrop={(e) => {
                  if (isSourceOfDrag || disabledTarget) return;
                  e.preventDefault();
                  onDrop(disk.index);
                }}
              >
                <div className="copy-target-head">
                  <strong>{t('partitionCopy.disk', { index: disk.index })}</strong>
                  <span>{disk.model || t('partitionCopy.unknownModel')} · {formatSize(disk.size)}</span>
                  {isActive && <span className="copy-active-badge">{t('partitionCopy.selectedTarget')}</span>}
                </div>

                <div className="copy-target-strip">
                  <div className="copy-strip-label">{t('partitionCopy.currentLayout')}</div>
                  <div className="copy-strip">
                    {disk.partitions.length === 0 && <div className="copy-strip-free" style={{ width: '100%' }}>{t('partitionCopy.empty')}</div>}
                    {disk.partitions.map((p) => (
                      <div
                        key={p.partitionIndex}
                        className="copy-strip-existing"
                        style={{ left: `${(p.offset / disk.size) * 100}%`, width: `${Math.max(1.5, (p.size / disk.size) * 100)}%`, minWidth: '2px' }}
                        title={partitionLabel(p)}
                      />
                    ))}
                  </div>
                </div>

                {isActive && (
                  <>
                    <div className="copy-target-strip">
                      <div className="copy-strip-label">{t('partitionCopy.plannedCopy')}</div>
                      {plan && plan.ok ? (
                        <div className="copy-strip">
                          {plan.targets.map((target) => (
                            <div
                              key={target.partitionIndex}
                              className="copy-strip-plan"
                              style={{ left: `${(target.offset / disk.size) * 100}%`, width: `${Math.max(1.5, (target.size / disk.size) * 100)}%` }}
                              title={t('partitionCopy.plannedPartitionTitle', {
                                index: target.partitionIndex,
                                offset: formatSize(target.offset),
                                size: formatSize(target.size)
                              })}
                            />
                          ))}
                          <div
                            className="copy-strip-free"
                            style={{ left: `${((plan.targets.length > 0 ? plan.targets[plan.targets.length - 1].offset + plan.targets[plan.targets.length - 1].size : 0) / disk.size) * 100}%`, width: `${(plan.freeBytes / disk.size) * 100}%` }}
                          />
                        </div>
                      ) : (
                        <div className="copy-error-text">{plan?.error ?? t('partitionCopy.nonePlaced')}</div>
                      )}
                    </div>

                    {placed.length > 0 && (
                      <div className="copy-placed-list">
                        {placed.map((d) => {
                          const p = partitionOf(sourceDiskIndex!, d.partitionIndex);
                          const shrinkable = p && (p.fsType === 'NTFS' || p.fsType === 'FAT32');
                          const bounds = p ? sizingBounds(p) : null;
                          const target = plan?.ok ? plan.targets.find((t) => t.partitionIndex === d.partitionIndex) : null;
                          return (
                            <div key={d.partitionIndex} className="copy-placed-item">
                              <span className="copy-placed-name">{partitionLabel(p)}</span>
                              {p && bounds ? (
                                <span className="copy-size-field">
                                  <input
                                    type="number"
                                    min={Math.max(0.001, bounds.minBytes / GiB)}
                                    max={bounds.maxBytes === Number.MAX_SAFE_INTEGER ? undefined : bounds.maxBytes / GiB}
                                    step="any"
                                    placeholder={(p.size / GiB).toFixed(1)}
                                    title={
                                      p.fsType === 'FAT32'
                                        ? t('partitionCopy.sizeHint.fat32', { min: (bounds.minBytes / GiB).toFixed(2), max: (p.size / GiB).toFixed(2) })
                                        : p.fsType === 'NTFS'
                                          ? t('partitionCopy.sizeHint.ntfs', { min: (bounds.minBytes / GiB).toFixed(2) })
                                          : t('partitionCopy.sizeHint.fixed', { fs: String(p.fsType) })
                                    }
                                    value={sizeGb[d.partitionIndex] ?? ''}
                                    onChange={(e) =>
                                      setSizeGb((prev) => ({
                                        ...prev,
                                        [d.partitionIndex]: e.target.value
                                      }))
                                    }
                                    disabled={phase !== 'config' || !shrinkable}
                                  />
                                  <span className="copy-size-unit">GB</span>
                                </span>
                              ) : (
                                <span>{p ? formatSize(p.size) : ''}</span>
                              )}
                              <span className="copy-placed-planned">
                                {target ? formatSize(target.size) : p ? formatSize(p.size) : ''}
                              </span>
                              <button className="btn-small btn-danger" onClick={() => removeDrop(d.partitionIndex)}>
                                ×
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    <label className="copy-grow-row">
                      <input type="checkbox" checked={growLast} onChange={(e) => setGrowLast(e.target.checked)} />
                      {t('partitionCopy.growLast')}
                    </label>
                    <label className="copy-grow-row">
                      <input type="checkbox" checked={shrinkToFit} onChange={(e) => setShrinkToFit(e.target.checked)} />
                      {t('partitionCopy.shrinkToFit')}
                    </label>
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {targetDiskIndex !== null && plan && (
        <div className="copy-confirm">
          <div className="copy-confirm-summary">
            <h2>{t('partitionCopy.planTitle')}</h2>
            <ul>
              <li>
                {t('partitionCopy.plan.target', {
                  name: targetDisk?.model || t('partitionCopy.disk', { index: targetDiskIndex }),
                  size: targetDisk ? formatSize(targetDisk.size) : '?'
                })}
                {currentPreflight?.result?.targetDiskPartitionCount ? t('partitionCopy.plan.existingPartitions', { count: currentPreflight.result.targetDiskPartitionCount }) : ''}
              </li>
              <li>{t('partitionCopy.plan.partitions', { count: placed.length, size: formatSize(plan.totalBytes) })}{plan.growBytes > 0 ? t('partitionCopy.plan.grow', { size: formatSize(plan.growBytes) }) : ''}{plan.shrunk ? t('partitionCopy.plan.shrunk') : ''}</li>
              <li>{t('partitionCopy.plan.table', {
                scheme: currentPreflight?.result?.writeTableScheme ? currentPreflight.result.writeTableScheme.toUpperCase() : 'GPT',
                size: formatSize(targetDisk?.size ?? 0)
              })}</li>
            </ul>
            {currentPreflight?.result?.warnings && currentPreflight.result.warnings.length > 0 && (
              <ul className="copy-warnings">
                {currentPreflight.result.warnings.map((w: string, i: number) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            )}
            {preflightError && <div className="error-message"><p>{preflightError}</p></div>}
            {!plan.ok && <div className="error-message"><p>{plan.error}</p></div>}
          </div>

          <label className="copy-ack-row">
            <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />
            {t('partitionCopy.ack')}
          </label>

          <div className="wizard-actions">
            <button className="btn-primary" disabled={!ack || !currentPreflight?.result?.ok} onClick={() => void start()}>
              {t('partitionCopy.start')}
            </button>
            <button className="btn-secondary" onClick={reset}>{t('partitionCopy.clearPlan')}</button>
          </div>
        </div>
      )}
    </div>
  );
}

export default PartitionCopy;