import { useEffect, useState } from 'react';
import { PassphraseInput } from './PassphraseInput';
import { confirmReady } from '../lib/passphrase';
import { AppAwareFields } from './AppAwareFields';
import { HardwareAdaptFields } from './HardwareAdaptFields';
import {
  appAwareFieldsFromForm,
  appAwareFormFromConfig,
  defaultAppAwareForm,
  type AppAwareForm
} from '../lib/app-aware';
import {
  defaultHardwareAdaptForm,
  hardwareAdaptFormFromConfig,
  hardwareAdaptPayload,
  type HardwareAdaptForm
} from '../lib/hardware-adapt';
import { useI18n } from '../lib/i18n/I18nProvider';
import DestinationPicker from './DestinationPicker';

type Tab = 'backup' | 'restore' | 'clone' | 'drill' | 'schedule';
type ScheduleMode = 'backup' | 'verify' | 'drill';

interface PartitionInfo {
  partitionIndex: number;
  size: number;
  usedSpace?: number;
  driveLetter?: string | null;
  label?: string;
  fsType?: string;
  isSystem?: boolean;
  isBoot?: boolean;
}

interface DiskInfo {
  index: number;
  model: string;
  size: number;
  partitions: PartitionInfo[];
}

interface BackupForm {
  sourceDiskIndex: number | null;
  sourcePartitions: number[];
  destinationPath: string;
  imageName: string;
  compressionType: 'zstd' | 'deflate';
  compressionLevel: number;
  compressionThreads: number;
  /** Overlapping source-read lanes (0/unset = one read at a time). */
  readLanes: number;
  verificationEnabled: boolean;
  usedBlocksOnly: boolean;
  useUsnJournal: boolean;
  usnThresholdPct: string;
  resume: boolean;
  baseImagePath: string;
  passphrase: string;
  vssConsistency: 'application' | 'crash';
  allowInconsistentCapture: boolean;
  readUnlockedVolumeNoVss: boolean;
}

interface RestoreForm {
  imagePath: string;
  targetKind: 'disk' | 'vhd' | 'file';
  targetDiskIndex: number | null;
  vhdPath: string;
  vhdSizeGb: number;
  vhdType: 'dynamic' | 'fixed';
  targetFile: string;
  targetPartitions: number[];
  restoreMode: 'full' | 'delta-exact' | 'delta-ntfs';
  verifyBeforeWrite: boolean;
  applyDeltas: boolean;
  writePartitionTable: boolean;
  tableScheme: string;
  verifyAfterRestore: boolean;
  clearFreeSpace: boolean;
  acknowledgeSameDisk: boolean;
  passphrase: string;
  compressionThreads: number;
}

interface CloneForm {
  sourceDiskIndex: number | null;
  sourcePartitions: number[];
  targetDiskIndex: number | null;
  usedBlocksOnly: boolean;
  writePartitionTable: boolean;
  tableScheme: string;
  acknowledgeSameDisk: boolean;
}

interface DrillForm {
  imagePath: string;
  targetDiskIndex: number | null;
  targetPartitions: number[];
  verifyBeforeWrite: boolean;
  applyDeltas: boolean;
}

interface ScheduleForm {
  mode: ScheduleMode;
  taskName: string;
  configPath: string;
  dirPath: string;
  scope: 'newest' | 'all';
  drillDiskIndex: number | null;
  drillVerify: boolean;
  timeMode: 'time' | 'login';
  time: string;
  runAs: 'default' | 'system' | 'user';
}

const errText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

const compact = (obj: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined && v !== ''));

const asNum = (v: unknown, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : fallback;
const asStr = (v: unknown, fallback: string): string => (typeof v === 'string' ? v : fallback);
const asBool = (v: unknown, fallback: boolean): boolean => (typeof v === 'boolean' ? v : fallback);
const asIndex = (v: unknown, fallback: number | null): number | null =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : fallback;
const asList = (v: unknown, fallback: number[]): number[] =>
  Array.isArray(v)
    ? v.filter((n): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0)
    : fallback;
const asScheme = (v: unknown, fallback: string): string =>
  v === 'gpt' || v === 'mbr' || v === 'auto' ? v : fallback;

/** Parse a 0-100% USN threshold field into the 0..1 fraction (undefined = invalid/blank). */
const parseUsnPctInput = (raw: string): number | undefined => {
  const n = parseInt(raw, 10);
  return Number.isFinite(n) && n >= 0 && n <= 100 ? n / 100 : undefined;
};

const DEFAULT_BACKUP: BackupForm = {
  sourceDiskIndex: null,
  sourcePartitions: [],
  destinationPath: '',
  imageName: '',
  compressionType: 'zstd',
  compressionLevel: 3,
  compressionThreads: 0,
  readLanes: 1,
  verificationEnabled: true,
  usedBlocksOnly: true,
  useUsnJournal: true,
  usnThresholdPct: '',
  resume: false,
  baseImagePath: '',
  passphrase: '',
  vssConsistency: 'application',
  allowInconsistentCapture: false,
  readUnlockedVolumeNoVss: false
};

const DEFAULT_RESTORE: RestoreForm = {
  imagePath: '',
  targetKind: 'disk',
  targetDiskIndex: null,
  vhdPath: '',
  vhdSizeGb: 64,
  vhdType: 'dynamic',
  targetFile: '',
  targetPartitions: [],
  restoreMode: 'full',
  verifyBeforeWrite: true,
  applyDeltas: true,
  writePartitionTable: true,
  tableScheme: '',
  verifyAfterRestore: false,
  clearFreeSpace: true,
  acknowledgeSameDisk: false,
  passphrase: '',
  compressionThreads: 0
};

const DEFAULT_CLONE: CloneForm = {
  sourceDiskIndex: null,
  sourcePartitions: [],
  targetDiskIndex: null,
  usedBlocksOnly: true,
  writePartitionTable: true,
  tableScheme: '',
  acknowledgeSameDisk: false
};

const DEFAULT_DRILL: DrillForm = {
  imagePath: '',
  targetDiskIndex: null,
  targetPartitions: [],
  verifyBeforeWrite: true,
  applyDeltas: true
};

const DEFAULT_SCHEDULE: ScheduleForm = {
  mode: 'backup',
  taskName: '',
  configPath: '',
  dirPath: '',
  scope: 'newest',
  drillDiskIndex: null,
  drillVerify: false,
  timeMode: 'time',
  time: '02:00',
  runAs: 'default'
};

function ConfigBuilder() {
  const [tab, setTab] = useState<Tab>('backup');
  const [disks, setDisks] = useState<DiskInfo[]>([]);
  const [disksLoading, setDisksLoading] = useState(true);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [extras, setExtras] = useState<Partial<Record<Tab, Record<string, unknown>>>>({});
  const [imageInfo, setImageInfo] = useState<{
    partitions?: Array<{ index: number; size: number; fsType?: string }>;
  } | null>(null);

  const [backup, setBackup] = useState<BackupForm>(DEFAULT_BACKUP);
  const [appAware, setAppAware] = useState<AppAwareForm>(() => defaultAppAwareForm());
  const [hardwareAdapt, setHardwareAdapt] = useState<HardwareAdaptForm>(() =>
    defaultHardwareAdaptForm()
  );
  const [backupPassphraseConfirm, setBackupPassphraseConfirm] = useState('');
  const [restore, setRestore] = useState<RestoreForm>(DEFAULT_RESTORE);
  const [clone, setClone] = useState<CloneForm>(DEFAULT_CLONE);
  const [drill, setDrill] = useState<DrillForm>(DEFAULT_DRILL);
  const [sched, setSched] = useState<ScheduleForm>(DEFAULT_SCHEDULE);

  const { t } = useI18n();
  const tabs: { key: Tab; label: string }[] = [
    { key: 'backup', label: t('config.tab.backup') },
    { key: 'restore', label: t('config.tab.restore') },
    { key: 'clone', label: t('config.tab.clone') },
    { key: 'drill', label: t('config.tab.drill') },
    { key: 'schedule', label: t('config.tab.schedule') }
  ];
  const jsonFilters = [{ name: t('config.filter.json'), extensions: ['json'] }];

  useEffect(() => {
    let alive = true;
    window.electronAPI
      .getDisks()
      .then((list) => {
        if (alive) setDisks((list ?? []) as DiskInfo[]);
      })
      .catch(() => {
        if (alive) setDisks([]);
      })
      .finally(() => {
        if (alive) setDisksLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  // Read the image's partition list for the restore tab — a VHD target has no
  // disk to read partitions from, so the image is the only source.
  useEffect(() => {
    let alive = true;
    const p = restore.imagePath.trim();
    Promise.resolve().then(() => {
      if (!alive) return;
      if (!p) {
        setImageInfo(null);
        return;
      }
      window.electronAPI
        .getImageInfo(p)
        .then((info) => {
          if (alive) setImageInfo(info);
        })
        .catch(() => {
          if (alive) setImageInfo(null);
        });
    });
    return () => {
      alive = false;
    };
  }, [restore.imagePath]);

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

  const partLabel = (p: PartitionInfo): string => {
    const bits = [t('config.common.partition', { index: p.partitionIndex })];
    if (p.driveLetter) bits.push(p.driveLetter);
    if (p.label) bits.push(`"${p.label}"`);
    bits.push(formatSize(p.size));
    if (p.fsType) bits.push(p.fsType);
    if (p.isSystem) bits.push(t('config.common.partitionSystem'));
    if (p.isBoot) bits.push(t('config.common.partitionBoot'));
    return bits.join(' · ');
  };

  const toggle = (arr: number[], i: number): number[] =>
    arr.includes(i) ? arr.filter((x) => x !== i) : [...arr, i];

  const pickDirectory = async (setPath: (p: string) => void, title: string): Promise<void> => {
    const p = await window.electronAPI.selectDirectory({ title });
    if (p) setPath(p);
  };

  const pickFile = async (
    setPath: (p: string) => void,
    filters: Array<{ name: string; extensions: string[] }>
  ): Promise<void> => {
    const p = await window.electronAPI.selectFile({ filters });
    if (p) setPath(p);
  };

  const IMAGE_FILTERS = [
    { name: t('config.filter.opbs'), extensions: ['opbs'] },
    { name: t('config.filter.all'), extensions: ['*'] }
  ];
  // Restore/drill sources also accept Macrium containers; the incremental
  // base image above must stay an .opbs chain member.
  const RESTORE_IMAGE_FILTERS = [
    { name: t('config.filter.backupImages'), extensions: ['opbs'] },
    { name: t('config.filter.macrium'), extensions: ['mrimgx', 'mrimg'] },
    { name: t('config.filter.all'), extensions: ['*'] }
  ];
  const VHD_FILTERS = [{ name: t('config.filter.virtualDisks'), extensions: ['vhdx', 'vhd'] }];

  const pickSaveFile = async (
    setPath: (p: string) => void,
    name: string,
    filters: Array<{ name: string; extensions: string[] }>
  ): Promise<void> => {
    const p = await window.electronAPI.selectSaveFile({ name, filters });
    if (p) setPath(p);
  };

  const diskSelect = (label: string, value: number | null, onChange: (i: number | null) => void) => (
    <div className="builder-row">
      <label>{label}</label>
      <select value={value ?? ''} onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}>
        <option value="">{disksLoading ? t('config.common.loadingDisks') : t('config.common.selectDisk')}</option>
        {disks.map((d) => (
          <option key={d.index} value={d.index}>
            {t('config.common.diskOption', { index: d.index, model: d.model, size: formatSize(d.size) })}
          </option>
        ))}
      </select>
    </div>
  );

  const partitionList = (diskIndex: number | null, selected: number[], onToggle: (i: number) => void) => {
    const disk = disks.find((d) => d.index === diskIndex);
    if (!disk) return null;
    if (disk.partitions.length === 0) {
      return <p className="field-hint">{t('config.common.noPartitions', { index: disk.index })}</p>;
    }
    return (
      <div className="partition-list builder-partitions">
        {disk.partitions.map((p) => (
          <label key={p.partitionIndex} className="partition-item">
            <input
              type="checkbox"
              checked={selected.includes(p.partitionIndex)}
              onChange={() => onToggle(p.partitionIndex)}
            />
            <span className="partition-info">{partLabel(p)}</span>
          </label>
        ))}
      </div>
    );
  };

  const buildObject = (): Record<string, unknown> => {
    const ex = extras[tab] ?? {};
    switch (tab) {
      case 'backup':
        return {
          ...ex,
          ...appAwareFieldsFromForm(appAware),
          ...compact({
            kind: 'backup',
            sourceDiskIndex: backup.sourceDiskIndex ?? undefined,
            sourcePartitions: backup.sourcePartitions,
            destinationPath: backup.destinationPath.trim(),
            compressionLevel: backup.compressionLevel,
            compressionType: backup.compressionType,
            compressionThreads: backup.compressionThreads > 0 ? backup.compressionThreads : undefined,
            readLanes: backup.readLanes > 1 ? Math.min(8, backup.readLanes) : undefined,
            verificationEnabled: backup.verificationEnabled,
            usedBlocksOnly: backup.usedBlocksOnly,
            vssConsistency: backup.vssConsistency === 'crash' ? 'crash' : undefined,
            useUsnJournal: backup.useUsnJournal ? true : undefined,
            usnFullScanThreshold: parseUsnPctInput(backup.usnThresholdPct),
            resume: backup.resume ? true : undefined,
            imageName: backup.imageName.trim(),
            baseImagePath: backup.baseImagePath.trim(),
            passphrase: backup.passphrase,
            allowInconsistentCapture: backup.allowInconsistentCapture ? true : undefined,
            readUnlockedVolumeNoVss: backup.readUnlockedVolumeNoVss ? true : undefined
          })
        };
      case 'restore':
        return {
          ...ex,
          ...compact({
            kind: 'restore',
            imagePath: restore.imagePath.trim(),
            targetDiskIndex: restore.targetKind === 'disk' ? restore.targetDiskIndex ?? undefined : undefined,
            targetFile: restore.targetKind === 'file' ? restore.targetFile.trim() : undefined,
            targetVirtualDisk:
              restore.targetKind === 'vhd' && restore.vhdPath.trim()
                ? {
                    path: restore.vhdPath.trim(),
                    virtualSize: Math.round(restore.vhdSizeGb * 1024 ** 3),
                    type: restore.vhdType
                  }
                : undefined,
            targetPartitions: restore.targetPartitions,
            restoreMode: restore.restoreMode !== 'full' ? restore.restoreMode : undefined,
            verifyBeforeWrite: restore.verifyBeforeWrite,
            applyDeltas: restore.applyDeltas,
            writePartitionTable: restore.writePartitionTable,
            tableScheme: restore.tableScheme,
            compressionThreads: restore.compressionThreads > 0 ? restore.compressionThreads : undefined,
            verifyAfterRestore: restore.verifyAfterRestore ? true : undefined,
            clearFreeSpace: restore.clearFreeSpace,
            acknowledgeSameDisk: restore.acknowledgeSameDisk ? true : undefined,
            hardwareAdapt: hardwareAdaptPayload(hardwareAdapt),
            passphrase: restore.passphrase
          })
        };
      case 'clone':
        return {
          ...ex,
          ...compact({
            kind: 'clone',
            sourceDiskIndex: clone.sourceDiskIndex ?? undefined,
            sourcePartitions: clone.sourcePartitions,
            targetDiskIndex: clone.targetDiskIndex ?? undefined,
            usedBlocksOnly: clone.usedBlocksOnly,
            writePartitionTable: clone.writePartitionTable,
            tableScheme: clone.tableScheme,
            acknowledgeSameDisk: clone.acknowledgeSameDisk ? true : undefined
          })
        };
      case 'drill':
        return {
          ...ex,
          ...compact({
            kind: 'restore-drill',
            imagePath: drill.imagePath.trim(),
            targetDiskIndex: drill.targetDiskIndex ?? undefined,
            targetPartitions: drill.targetPartitions,
            verifyBeforeWrite: drill.verifyBeforeWrite,
            applyDeltas: drill.applyDeltas,
            validateAfterWrite: true
          })
        };
      case 'schedule':
        return ex;
    }
  };

  const buildCommand = (): string => {
    const parts = ['OPBS.exe', '--cli', 'schedule'];
    const name = `"${sched.taskName.trim()}"`;
    if (sched.mode === 'backup') {
      parts.push('install-backup', name, '--config', `"${sched.configPath}"`);
    } else if (sched.mode === 'verify') {
      parts.push('install-verify', name, '--dir', `"${sched.dirPath}"`, '--scope', sched.scope);
    } else {
      parts.push('install-drill', name, '--dir', `"${sched.dirPath}"`);
      if (sched.drillDiskIndex !== null) parts.push('--disk', String(sched.drillDiskIndex));
      if (sched.drillVerify) parts.push('--verify');
    }
    if (sched.timeMode === 'login') {
      parts.push('--on-login');
    } else if (sched.time) {
      parts.push('--time', sched.time);
    }
    if (sched.runAs === 'system') parts.push('--as-system');
    if (sched.runAs === 'user') parts.push('--run-as-user');
    return parts.join(' ');
  };

  const outputText = tab === 'schedule' ? buildCommand() : JSON.stringify(buildObject(), null, 2);

  const missingFor = (tabKind: Tab): string[] => {
    const missing: string[] = [];
    if (tabKind === 'backup') {
      if (backup.sourceDiskIndex === null) missing.push(t('config.missing.sourceDisk'));
      if (backup.sourcePartitions.length === 0) missing.push(t('config.missing.partitions'));
      if (!backup.destinationPath.trim()) missing.push(t('config.missing.destination'));
      if (!confirmReady(backup.passphrase, backupPassphraseConfirm)) missing.push(t('config.missing.passphrase'));
    } else if (tabKind === 'restore') {
      if (!restore.imagePath.trim()) missing.push(t('config.missing.imagePath'));
      if (restore.targetKind === 'disk') {
        if (restore.targetDiskIndex === null) missing.push(t('config.missing.targetDisk'));
      } else if (restore.targetKind === 'vhd') {
        if (!restore.vhdPath.trim()) missing.push(t('config.missing.virtualDiskFile'));
      } else if (!restore.targetFile.trim()) {
        missing.push(t('config.missing.targetFile'));
      }
      if (restore.targetPartitions.length === 0) missing.push(t('config.missing.partitions'));
    } else if (tabKind === 'clone') {
      if (clone.sourceDiskIndex === null) missing.push(t('config.missing.sourceDisk'));
      if (clone.sourcePartitions.length === 0) missing.push(t('config.missing.partitions'));
      if (clone.targetDiskIndex === null) missing.push(t('config.missing.targetDisk'));
    } else if (tabKind === 'drill') {
      if (!drill.imagePath.trim()) missing.push(t('config.missing.imagePath'));
      if (drill.targetDiskIndex === null) missing.push(t('config.missing.targetDisk'));
      if (drill.targetPartitions.length === 0) missing.push(t('config.missing.partitions'));
    } else {
      if (!sched.taskName.trim()) missing.push(t('config.missing.taskName'));
      if (sched.mode === 'backup' && !sched.configPath.trim()) missing.push(t('config.missing.configFile'));
      if (sched.mode !== 'backup' && !sched.dirPath.trim()) missing.push(t('config.missing.imageDirectory'));
      if (sched.mode === 'drill' && sched.drillDiskIndex === null) missing.push(t('config.missing.scratchDisk'));
      if (sched.timeMode === 'time' && !sched.time) missing.push(t('config.missing.runTime'));
    }
    return missing;
  };

  const applyParsed = (tabKind: Tab, parsed: Record<string, unknown>): void => {
    const rest: Record<string, unknown> = { ...parsed };
    delete rest.kind;
    if (tabKind === 'backup') {
      setAppAware(appAwareFormFromConfig(rest));
      delete rest.snapshotHooks;
      delete rest.snapshotAdapter;
      delete rest.databaseScan;
    }
    if (tabKind === 'restore') {
      setHardwareAdapt(hardwareAdaptFormFromConfig(rest.hardwareAdapt));
      delete rest.hardwareAdapt;
    }
    // A restore config carries its virtual-disk target as targetVirtualDisk -
    // fold it into the form fields and keep it out of the unknown-key extras
    // (buildObject regenerates it from the form, so no stale copy can linger).
    let parsedVhd: Record<string, unknown> | null = null;
    if (
      tabKind === 'restore' &&
      typeof rest.targetVirtualDisk === 'object' &&
      rest.targetVirtualDisk !== null &&
      !Array.isArray(rest.targetVirtualDisk)
    ) {
      parsedVhd = rest.targetVirtualDisk as Record<string, unknown>;
      delete rest.targetVirtualDisk;
    }
    const knownByTab: Record<Exclude<Tab, 'schedule'>, string[]> = {
      backup: Object.keys(DEFAULT_BACKUP),
      restore: Object.keys(DEFAULT_RESTORE),
      clone: Object.keys(DEFAULT_CLONE),
      drill: Object.keys(DEFAULT_DRILL)
    };
    if (tabKind === 'schedule') return;
    const known = new Set(knownByTab[tabKind]);
    const unknown: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(rest)) {
      if (!known.has(k)) unknown[k] = v;
    }
    setExtras((prev) => ({ ...prev, [tabKind]: unknown }));
    if (tabKind === 'backup') {
      setBackup((prev) => ({
        ...prev,
        sourceDiskIndex: asIndex(rest.sourceDiskIndex, prev.sourceDiskIndex),
        sourcePartitions: asList(rest.sourcePartitions, prev.sourcePartitions),
        destinationPath: asStr(rest.destinationPath, prev.destinationPath),
        imageName: asStr(rest.imageName, prev.imageName),
        compressionType: rest.compressionType === 'deflate' ? 'deflate' : rest.compressionType === 'zstd' ? 'zstd' : prev.compressionType,
        compressionLevel: asNum(rest.compressionLevel, prev.compressionLevel),
        compressionThreads: asNum(rest.compressionThreads, prev.compressionThreads),
        readLanes: Math.max(1, Math.min(8, asNum(rest.readLanes, prev.readLanes))),
        verificationEnabled: asBool(rest.verificationEnabled, prev.verificationEnabled),
        usedBlocksOnly: asBool(rest.usedBlocksOnly, prev.usedBlocksOnly),
        useUsnJournal: asBool(rest.useUsnJournal, prev.useUsnJournal),
        usnThresholdPct:
          typeof rest.usnFullScanThreshold === 'number' && Number.isFinite(rest.usnFullScanThreshold)
            ? String(Math.max(0, Math.min(100, Math.round(rest.usnFullScanThreshold * 100))))
            : prev.usnThresholdPct,
        resume: asBool(rest.resume, prev.resume),
        baseImagePath: asStr(rest.baseImagePath, prev.baseImagePath),
        passphrase: asStr(rest.passphrase, prev.passphrase),
        vssConsistency: rest.vssConsistency === 'crash' ? 'crash' : 'application',
        allowInconsistentCapture: asBool(rest.allowInconsistentCapture, prev.allowInconsistentCapture),
        readUnlockedVolumeNoVss: asBool(rest.readUnlockedVolumeNoVss, prev.readUnlockedVolumeNoVss)
      }));
      // A loaded config's passphrase is already set — treat it as confirmed.
      setBackupPassphraseConfirm(asStr(rest.passphrase, ''));
    } else if (tabKind === 'restore') {
      const vhdObj = parsedVhd;
      const vhdPathParsed = vhdObj ? asStr(vhdObj.path, '') : '';
      const vhdSizeParsed = vhdObj ? asNum(vhdObj.virtualSize, 0) : 0;
      setRestore((prev) => ({
        ...prev,
        imagePath: asStr(rest.imagePath, prev.imagePath),
        targetKind: vhdPathParsed
          ? 'vhd'
          : typeof rest.targetFile === 'string' && rest.targetFile
            ? 'file'
            : rest.targetDiskIndex !== undefined && rest.targetDiskIndex !== null
              ? 'disk'
              : prev.targetKind,
        targetDiskIndex: asIndex(rest.targetDiskIndex, prev.targetDiskIndex),
        vhdPath: vhdPathParsed || prev.vhdPath,
        vhdSizeGb: vhdSizeParsed > 0 ? Math.max(1, Math.ceil(vhdSizeParsed / 1024 ** 3)) : prev.vhdSizeGb,
        vhdType: vhdObj && vhdObj.type === 'fixed' ? 'fixed' : vhdObj ? 'dynamic' : prev.vhdType,
        targetFile: asStr(rest.targetFile, prev.targetFile),
        targetPartitions: asList(rest.targetPartitions, prev.targetPartitions),
        restoreMode:
          rest.restoreMode === 'delta-exact' || rest.restoreMode === 'delta-ntfs'
            ? rest.restoreMode
            : prev.restoreMode,
        verifyBeforeWrite: asBool(rest.verifyBeforeWrite, prev.verifyBeforeWrite),
        applyDeltas: asBool(rest.applyDeltas, prev.applyDeltas),
        writePartitionTable: asBool(rest.writePartitionTable, prev.writePartitionTable),
        tableScheme: asScheme(rest.tableScheme, prev.tableScheme),
        verifyAfterRestore: asBool(rest.verifyAfterRestore, prev.verifyAfterRestore),
        clearFreeSpace: asBool(rest.clearFreeSpace, prev.clearFreeSpace),
        acknowledgeSameDisk: asBool(rest.acknowledgeSameDisk, prev.acknowledgeSameDisk),
        passphrase: asStr(rest.passphrase, prev.passphrase),
        compressionThreads: asNum(rest.compressionThreads, prev.compressionThreads)
      }));
    } else if (tabKind === 'clone') {
      setClone((prev) => ({
        ...prev,
        sourceDiskIndex: asIndex(rest.sourceDiskIndex, prev.sourceDiskIndex),
        sourcePartitions: asList(rest.sourcePartitions, prev.sourcePartitions),
        targetDiskIndex: asIndex(rest.targetDiskIndex, prev.targetDiskIndex),
        usedBlocksOnly: asBool(rest.usedBlocksOnly, prev.usedBlocksOnly),
        writePartitionTable: asBool(rest.writePartitionTable, prev.writePartitionTable),
        tableScheme: asScheme(rest.tableScheme, prev.tableScheme),
        acknowledgeSameDisk: asBool(rest.acknowledgeSameDisk, prev.acknowledgeSameDisk)
      }));
    } else {
      setDrill((prev) => ({
        ...prev,
        imagePath: asStr(rest.imagePath, prev.imagePath),
        targetDiskIndex: asIndex(rest.targetDiskIndex, prev.targetDiskIndex),
        targetPartitions: asList(rest.targetPartitions, prev.targetPartitions),
        verifyBeforeWrite: asBool(rest.verifyBeforeWrite, prev.verifyBeforeWrite),
        applyDeltas: asBool(rest.applyDeltas, prev.applyDeltas)
      }));
    }
  };

  const loadJson = async (): Promise<void> => {
    try {
      const p = await window.electronAPI.selectFile({ filters: jsonFilters });
      if (!p) return;
      const text = await window.electronAPI.loadTextFile(p);
      const parsed = JSON.parse(text) as Record<string, unknown>;
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        throw new Error('not a JSON object');
      }
      applyParsed(tab, parsed);
      setMsg({ kind: 'ok', text: t('config.message.loaded', { path: p }) });
    } catch (e) {
      setMsg({ kind: 'err', text: t('config.message.loadFailed', { error: errText(e) }) });
    }
  };

  const saveJson = async (): Promise<void> => {
    if (tab === 'backup' && !confirmReady(backup.passphrase, backupPassphraseConfirm)) {
      setMsg({ kind: 'err', text: t('config.message.passphraseMismatch') });
      return;
    }
    try {
      const defaultName = tab === 'backup' ? 'job-backup.json'
        : tab === 'restore' ? 'job-restore.json'
        : tab === 'clone' ? 'job-clone.json'
        : 'drill-config.json';
      const p = await window.electronAPI.selectSaveFile({ name: defaultName, filters: jsonFilters });
      if (!p) return;
      await window.electronAPI.saveTextFile(p, outputText);
      setMsg({ kind: 'ok', text: t('config.message.saved', { path: p }) });
    } catch (e) {
      setMsg({ kind: 'err', text: t('config.message.saveFailed', { error: errText(e) }) });
    }
  };

  const copyOutput = async (): Promise<void> => {
    if (tab === 'backup' && !confirmReady(backup.passphrase, backupPassphraseConfirm)) {
      setMsg({ kind: 'err', text: t('config.message.passphraseMismatch') });
      return;
    }
    try {
      await navigator.clipboard.writeText(outputText);
      setMsg({ kind: 'ok', text: tab === 'schedule' ? t('config.message.copiedCommand') : t('config.message.copiedJson') });
    } catch (e) {
      setMsg({ kind: 'err', text: t('config.message.copyFailed', { error: errText(e) }) });
    }
  };

  const missing = missingFor(tab);

  return (
    <div className="dashboard">
      <h1>{t('config.title')}</h1>
      <p className="builder-note">
        {t('config.intro.before')}<code>OPBS.exe --cli backup job.json</code>
        {t('config.intro.after')}
      </p>

      <div className="builder-tabs">
        {tabs.map((tabItem) => (
          <button
            key={tabItem.key}
            className={`builder-tab ${tab === tabItem.key ? 'active' : ''}`}
            onClick={() => {
              setTab(tabItem.key);
              setMsg(null);
            }}
          >
            {tabItem.label}
          </button>
        ))}
      </div>

      <div className="builder-panel">
        {tab === 'backup' && (
          <>
            {diskSelect(t('config.common.sourceDisk'), backup.sourceDiskIndex, (i) =>
              setBackup((prev) => ({ ...prev, sourceDiskIndex: i, sourcePartitions: [] })))
            }
            <div className="builder-row">
              <label>{t('config.common.partitionsToImage')}</label>
              <div className="builder-hint-row">
                <button
                  className="btn-secondary btn-small"
                  onClick={() => {
                    const disk = disks.find((d) => d.index === backup.sourceDiskIndex);
                    setBackup((prev) => ({ ...prev, sourcePartitions: disk ? disk.partitions.map((p) => p.partitionIndex) : [] }));
                  }}
                >
                  {t('config.common.selectAll')}
                </button>
                <button
                  className="btn-secondary btn-small"
                  onClick={() => setBackup((prev) => ({ ...prev, sourcePartitions: [] }))}
                >
                  {t('config.common.clear')}
                </button>
              </div>
            </div>
            {partitionList(backup.sourceDiskIndex, backup.sourcePartitions, (i) =>
              setBackup((prev) => ({ ...prev, sourcePartitions: toggle(prev.sourcePartitions, i) })))}

            <div className="builder-row">
              <label>{t('config.backup.destination')}</label>
              <DestinationPicker
                value={backup.destinationPath}
                onChange={(v) => setBackup((prev) => ({ ...prev, destinationPath: v }))}
                onBrowse={() => void pickDirectory((p) => setBackup((prev) => ({ ...prev, destinationPath: p })), t('config.backup.chooseDestination'))}
                placeholder={t('config.common.destinationPlaceholder')}
                browseLabel={t('config.common.browse')}
              />
            </div>

            <div className="builder-row">
              <label>{t('config.backup.imageName')}</label>
              <input
                type="text"
                value={backup.imageName}
                placeholder={t('config.backup.imageNamePlaceholder')}
                onChange={(e) => setBackup((prev) => ({ ...prev, imageName: e.target.value }))}
              />
            </div>

            <div className="builder-grid">
              <div className="builder-row">
                <label>{t('config.backup.compression')}</label>
                <select
                  value={backup.compressionType}
                  onChange={(e) => setBackup((prev) => ({ ...prev, compressionType: e.target.value === 'deflate' ? 'deflate' : 'zstd' }))}
                >
                  <option value="zstd">{t('config.backup.compressionZstd')}</option>
                  <option value="deflate">{t('config.backup.compressionDeflate')}</option>
                </select>
              </div>
              <div className="builder-row">
                <label>{t('config.backup.level')}</label>
                <input
                  type="number"
                  min={0}
                  max={9}
                  value={backup.compressionLevel}
                  onChange={(e) => setBackup((prev) => ({ ...prev, compressionLevel: Math.max(0, Math.min(9, Number(e.target.value))) }))}
                />
              </div>
              <div className="builder-row">
                <label>{t('config.common.threads')}</label>
                <input
                  type="number"
                  min={0}
                  value={backup.compressionThreads}
                  onChange={(e) => setBackup((prev) => ({ ...prev, compressionThreads: Math.max(0, Number(e.target.value)) }))}
                />
              </div>
              <details className="advanced-options" style={{ gridColumn: '1 / -1' }}>
                <summary>{t('config.backup.advanced')}</summary>
                <div className="builder-grid">
                  <div className="builder-row">
                    <label>{t('config.backup.readLanes')}</label>
                    <input
                      type="number"
                      min={1}
                      max={8}
                      value={backup.readLanes}
                      onChange={(e) => setBackup((prev) => ({ ...prev, readLanes: Math.max(1, Math.min(8, Number(e.target.value))) }))}
                    />
                  </div>
                  <div className="builder-row">
                    <label>{t('config.backup.vssConsistency')}</label>
                    <select
                      value={backup.vssConsistency}
                      onChange={(e) =>
                        setBackup((prev) => ({
                          ...prev,
                          vssConsistency: e.target.value === 'crash' ? 'crash' : 'application'
                        }))
                      }
                    >
                      <option value="application">{t('config.backup.vssApplication')}</option>
                      <option value="crash">{t('config.backup.vssCrash')}</option>
                    </select>
                  </div>
                </div>
                <AppAwareFields value={appAware} onChange={setAppAware} />
              </details>
            </div>

            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={backup.verificationEnabled}
                onChange={(e) => setBackup((prev) => ({ ...prev, verificationEnabled: e.target.checked }))}
              />
              {t('config.backup.verifyAfterWrite')}
            </label>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={backup.usedBlocksOnly}
                onChange={(e) => setBackup((prev) => ({ ...prev, usedBlocksOnly: e.target.checked }))}
              />
              {t('config.common.usedBlocksOnly')}
            </label>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={backup.useUsnJournal}
                onChange={(e) => setBackup((prev) => ({ ...prev, useUsnJournal: e.target.checked }))}
              />
              {t('config.backup.usnJournal')}
            </label>
            {backup.useUsnJournal && (
              <div className="builder-row">
                <label>{t('config.backup.usnThreshold')}</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  placeholder={t('config.backup.usnNoLimit')}
                  value={backup.usnThresholdPct}
                  onChange={(e) => setBackup((prev) => ({ ...prev, usnThresholdPct: e.target.value }))}
                />
              </div>
            )}
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={backup.readUnlockedVolumeNoVss}
                onChange={(e) =>
                  setBackup((prev) => ({ ...prev, readUnlockedVolumeNoVss: e.target.checked }))
                }
              />
              {t('config.backup.readUnlockedNoVss')}
            </label>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={backup.allowInconsistentCapture}
                onChange={(e) =>
                  setBackup((prev) => ({ ...prev, allowInconsistentCapture: e.target.checked }))
                }
              />
              {t('config.backup.allowInconsistent')}
            </label>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={backup.resume}
                onChange={(e) => setBackup((prev) => ({ ...prev, resume: e.target.checked }))}
              />
              {t('config.backup.resume')}
            </label>

            <div className="builder-row">
              <label>{t('config.backup.baseImage')}</label>
              <div className="path-input">
                <input
                  type="text"
                  value={backup.baseImagePath}
                  placeholder={t('config.backup.baseImagePlaceholder')}
                  onChange={(e) => setBackup((prev) => ({ ...prev, baseImagePath: e.target.value }))}
                />
                <button
                  className="btn-secondary"
                  onClick={() => void pickFile((p) => setBackup((prev) => ({ ...prev, baseImagePath: p })), IMAGE_FILTERS)}
                >
                  {t('config.common.browse')}
                </button>
              </div>
            </div>

            <div className="builder-row">
              <label>{t('config.backup.passphrase')}</label>
              <PassphraseInput
                mode="create"
                value={backup.passphrase}
                onChange={(v) => setBackup((prev) => ({ ...prev, passphrase: v }))}
                confirmValue={backupPassphraseConfirm}
                onConfirmChange={setBackupPassphraseConfirm}
                placeholder={t('config.backup.passphrasePlaceholder')}
                ariaLabel={t('config.backup.passphraseAria')}
                confirmAriaLabel={t('config.backup.passphraseConfirmAria')}
              />
            </div>
          </>
        )}

        {tab === 'restore' && (
          <>
            <div className="builder-row">
              <label>{t('config.common.imageFile')}</label>
              <div className="path-input">
                <input
                  type="text"
                  value={restore.imagePath}
                  placeholder={t('config.common.imagePlaceholder')}
                  onChange={(e) => setRestore((prev) => ({ ...prev, imagePath: e.target.value }))}
                />
                <button
                  className="btn-secondary"
                  onClick={() => void pickFile((p) => setRestore((prev) => ({ ...prev, imagePath: p })), RESTORE_IMAGE_FILTERS)}
                >
                  {t('config.common.browse')}
                </button>
              </div>
            </div>

            <div className="builder-row">
              <label>{t('config.restore.target')}</label>
              <select
                value={restore.targetKind}
                onChange={(e) =>
                  setRestore((prev) => ({
                    ...prev,
                    targetKind:
                      e.target.value === 'vhd'
                        ? 'vhd'
                        : e.target.value === 'file'
                          ? 'file'
                          : 'disk'
                  }))
                }
              >
                <option value="disk">{t('config.restore.physicalDisk')}</option>
                <option value="vhd">{t('config.restore.virtualDisk')}</option>
                <option value="file">{t('config.restore.imageFileTarget')}</option>
              </select>
            </div>

            {restore.targetKind === 'disk' ? (
              diskSelect(t('config.common.targetDisk'), restore.targetDiskIndex, (i) =>
                setRestore((prev) => ({ ...prev, targetDiskIndex: i, targetPartitions: [] })))
            ) : restore.targetKind === 'vhd' ? (
              <>
                <div className="builder-row">
                  <label>{t('config.restore.vhdFile')}</label>
                  <div className="path-input">
                    <input
                      type="text"
                      value={restore.vhdPath}
                      placeholder={t('config.restore.vhdPlaceholder')}
                      onChange={(e) => setRestore((prev) => ({ ...prev, vhdPath: e.target.value }))}
                    />
                    <button
                      className="btn-secondary"
                      onClick={() =>
                        void pickSaveFile(
                          (p) => setRestore((prev) => ({ ...prev, vhdPath: p })),
                          'restore-target.vhdx',
                          VHD_FILTERS
                        )
                      }
                    >
                      {t('config.common.browse')}
                    </button>
                  </div>
                </div>
                <div className="builder-grid">
                  <div className="builder-row">
                    <label>{t('config.restore.sizeGb')}</label>
                    <input
                      type="number"
                      min={1}
                      value={restore.vhdSizeGb}
                      onChange={(e) =>
                        setRestore((prev) => ({ ...prev, vhdSizeGb: Math.max(1, Number(e.target.value) || 1) }))
                      }
                    />
                  </div>
                  <div className="builder-row">
                    <label>{t('config.restore.type')}</label>
                    <select
                      value={restore.vhdType}
                      onChange={(e) =>
                        setRestore((prev) => ({ ...prev, vhdType: e.target.value === 'fixed' ? 'fixed' : 'dynamic' }))
                      }
                    >
                      <option value="dynamic">{t('config.restore.dynamic')}</option>
                      <option value="fixed">{t('config.restore.fixed')}</option>
                    </select>
                  </div>
                </div>
                <p className="field-hint">
                  {t('config.restore.sizeHint')}
                </p>
              </>
            ) : (
              <div className="builder-row">
                <label>{t('config.restore.imageFileTarget')}</label>
                <div className="path-input">
                  <input
                    type="text"
                    value={restore.targetFile}
                    placeholder={t('config.restore.imageFilePlaceholder')}
                    onChange={(e) => setRestore((prev) => ({ ...prev, targetFile: e.target.value }))}
                  />
                  <button
                    className="btn-secondary"
                    onClick={() =>
                      void pickSaveFile(
                        (p) => setRestore((prev) => ({ ...prev, targetFile: p })),
                        'restore-target.img',
                        [{ name: t('config.filter.all'), extensions: ['*'] }]
                      )
                    }
                  >
                    {t('config.common.browse')}
                  </button>
                </div>
              </div>
            )}

            <div className="builder-row">
              <label>{t('config.common.partitionsToRestore')}</label>
              <div className="builder-hint-row">
                <button
                  className="btn-secondary btn-small"
                  onClick={() => {
                    const all =
                      restore.targetKind === 'disk'
                        ? disks.find((d) => d.index === restore.targetDiskIndex)?.partitions.map((p) => p.partitionIndex) ?? []
                        : (imageInfo?.partitions ?? []).map((p) => p.index);
                    setRestore((prev) => ({ ...prev, targetPartitions: all }));
                  }}
                >
                  {t('config.common.selectAll')}
                </button>
                <button
                  className="btn-secondary btn-small"
                  onClick={() => setRestore((prev) => ({ ...prev, targetPartitions: [] }))}
                >
                  {t('config.common.clear')}
                </button>
              </div>
            </div>
            {restore.targetKind === 'disk' ? (
              partitionList(restore.targetDiskIndex, restore.targetPartitions, (i) =>
                setRestore((prev) => ({ ...prev, targetPartitions: toggle(prev.targetPartitions, i) })))
            ) : imageInfo?.partitions?.length ? (
              <div className="partition-list builder-partitions">
                {imageInfo.partitions.map((p) => (
                  <label key={p.index} className="partition-item">
                    <input
                      type="checkbox"
                      checked={restore.targetPartitions.includes(p.index)}
                      onChange={() =>
                        setRestore((prev) => ({ ...prev, targetPartitions: toggle(prev.targetPartitions, p.index) }))
                      }
                    />
                    <span className="partition-info">
                      {t('config.common.imagePartition', { index: p.index, size: formatSize(p.size), fs: p.fsType ?? t('config.common.unknown') })}
                    </span>
                  </label>
                ))}
              </div>
            ) : (
              <p className="field-hint">
                {restore.imagePath.trim()
                  ? imageInfo
                    ? t('config.restore.noPartitionsInImage')
                    : t('config.restore.couldNotRead')
                  : t('config.restore.pickImage')}
              </p>
            )}

            <div className="builder-grid">
              <div className="builder-row">
                <label>{t('config.common.partitionTable')}</label>
                <select
                  value={restore.tableScheme}
                  onChange={(e) => setRestore((prev) => ({ ...prev, tableScheme: e.target.value }))}
                >
                  <option value="">{t('config.common.defaultAuto')}</option>
                  <option value="gpt">GPT</option>
                  <option value="mbr">MBR</option>
                  <option value="auto">auto</option>
                </select>
              </div>
              <div className="builder-row">
                <label>{t('config.common.threads')}</label>
                <input
                  type="number"
                  min={0}
                  value={restore.compressionThreads}
                  onChange={(e) => setRestore((prev) => ({ ...prev, compressionThreads: Math.max(0, Number(e.target.value)) }))}
                />
              </div>
            </div>

            <div className="builder-row">
              <label>{t('config.restore.mode')}</label>
              <select
                value={restore.restoreMode}
                onChange={(e) =>
                  setRestore((prev) => ({
                    ...prev,
                    restoreMode: e.target.value as RestoreForm['restoreMode']
                  }))
                }
              >
                <option value="full">{t('config.restore.mode.full')}</option>
                <option value="delta-exact">{t('config.restore.mode.exact')}</option>
                <option value="delta-ntfs">{t('config.restore.mode.ntfs')}</option>
              </select>
              <p className="option-note">{t('restore.options.deltaHint')}</p>
            </div>

            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={restore.verifyBeforeWrite}
                onChange={(e) => setRestore((prev) => ({ ...prev, verifyBeforeWrite: e.target.checked }))}
              />
              {t('config.common.verifyBeforeWrite')}
            </label>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={restore.applyDeltas}
                onChange={(e) => setRestore((prev) => ({ ...prev, applyDeltas: e.target.checked }))}
              />
              {t('config.restore.applyDeltas')}
            </label>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={restore.writePartitionTable}
                onChange={(e) => setRestore((prev) => ({ ...prev, writePartitionTable: e.target.checked }))}
              />
              {t('config.restore.writeTable')}
            </label>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={restore.verifyAfterRestore}
                onChange={(e) => setRestore((prev) => ({ ...prev, verifyAfterRestore: e.target.checked }))}
              />
              {t('config.restore.verifyAfter')}
            </label>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={restore.clearFreeSpace}
                onChange={(e) => setRestore((prev) => ({ ...prev, clearFreeSpace: e.target.checked }))}
              />
              {t('restore.options.clearFreeSpace')}
            </label>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={restore.acknowledgeSameDisk}
                onChange={(e) => setRestore((prev) => ({ ...prev, acknowledgeSameDisk: e.target.checked }))}
              />
              {t('config.restore.sameDisk')}
            </label>

            <div className="builder-row">
              <label>{t('config.restore.passphrase')}</label>
              <PassphraseInput
                value={restore.passphrase}
                onChange={(v) => setRestore((prev) => ({ ...prev, passphrase: v }))}
                ariaLabel={t('config.restore.passphraseAria')}
              />
            </div>

            <div className="builder-row hardware-adapt-builder">
              <HardwareAdaptFields value={hardwareAdapt} onChange={setHardwareAdapt} />
            </div>
          </>
        )}

        {tab === 'clone' && (
          <>
            {diskSelect(t('config.common.sourceDisk'), clone.sourceDiskIndex, (i) =>
              setClone((prev) => ({ ...prev, sourceDiskIndex: i, sourcePartitions: [] })))}

            <div className="builder-row">
              <label>{t('config.common.partitionsToClone')}</label>
              <div className="builder-hint-row">
                <button
                  className="btn-secondary btn-small"
                  onClick={() => {
                    const disk = disks.find((d) => d.index === clone.sourceDiskIndex);
                    setClone((prev) => ({ ...prev, sourcePartitions: disk ? disk.partitions.map((p) => p.partitionIndex) : [] }));
                  }}
                >
                  {t('config.common.selectAll')}
                </button>
                <button
                  className="btn-secondary btn-small"
                  onClick={() => setClone((prev) => ({ ...prev, sourcePartitions: [] }))}
                >
                  {t('config.common.clear')}
                </button>
              </div>
            </div>
            {partitionList(clone.sourceDiskIndex, clone.sourcePartitions, (i) =>
              setClone((prev) => ({ ...prev, sourcePartitions: toggle(prev.sourcePartitions, i) })))}

            {diskSelect(t('config.common.targetDisk'), clone.targetDiskIndex, (i) =>
              setClone((prev) => ({ ...prev, targetDiskIndex: i })))}

            <div className="builder-row">
              <label>{t('config.common.partitionTable')}</label>
              <select
                value={clone.tableScheme}
                onChange={(e) => setClone((prev) => ({ ...prev, tableScheme: e.target.value }))}
              >
                <option value="">{t('config.common.defaultAuto')}</option>
                <option value="gpt">GPT</option>
                <option value="mbr">MBR</option>
                <option value="auto">auto</option>
              </select>
            </div>

            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={clone.usedBlocksOnly}
                onChange={(e) => setClone((prev) => ({ ...prev, usedBlocksOnly: e.target.checked }))}
              />
              {t('config.common.usedBlocksOnly')}
            </label>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={clone.writePartitionTable}
                onChange={(e) => setClone((prev) => ({ ...prev, writePartitionTable: e.target.checked }))}
              />
              {t('config.clone.writeTable')}
            </label>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={clone.acknowledgeSameDisk}
                onChange={(e) => setClone((prev) => ({ ...prev, acknowledgeSameDisk: e.target.checked }))}
              />
              {t('config.clone.sameDisk')}
            </label>
          </>
        )}

        {tab === 'drill' && (
          <>
            <div className="builder-row">
              <label>{t('config.common.imageFile')}</label>
              <div className="path-input">
                <input
                  type="text"
                  value={drill.imagePath}
                  placeholder={t('config.common.imagePlaceholder')}
                  onChange={(e) => setDrill((prev) => ({ ...prev, imagePath: e.target.value }))}
                />
                <button
                  className="btn-secondary"
                  onClick={() => void pickFile((p) => setDrill((prev) => ({ ...prev, imagePath: p })), RESTORE_IMAGE_FILTERS)}
                >
                  {t('config.common.browse')}
                </button>
              </div>
            </div>

            {diskSelect(t('config.common.scratchTargetDisk'), drill.targetDiskIndex, (i) =>
              setDrill((prev) => ({ ...prev, targetDiskIndex: i, targetPartitions: [] })))}

            <div className="builder-row">
              <label>{t('config.common.partitionsToDrill')}</label>
              <div className="builder-hint-row">
                <button
                  className="btn-secondary btn-small"
                  onClick={() => {
                    const disk = disks.find((d) => d.index === drill.targetDiskIndex);
                    setDrill((prev) => ({ ...prev, targetPartitions: disk ? disk.partitions.map((p) => p.partitionIndex) : [] }));
                  }}
                >
                  {t('config.common.selectAll')}
                </button>
                <button
                  className="btn-secondary btn-small"
                  onClick={() => setDrill((prev) => ({ ...prev, targetPartitions: [] }))}
                >
                  {t('config.common.clear')}
                </button>
              </div>
            </div>
            {partitionList(drill.targetDiskIndex, drill.targetPartitions, (i) =>
              setDrill((prev) => ({ ...prev, targetPartitions: toggle(prev.targetPartitions, i) })))}

            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={drill.verifyBeforeWrite}
                onChange={(e) => setDrill((prev) => ({ ...prev, verifyBeforeWrite: e.target.checked }))}
              />
              {t('config.common.verifyBeforeWrite')}
            </label>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={drill.applyDeltas}
                onChange={(e) => setDrill((prev) => ({ ...prev, applyDeltas: e.target.checked }))}
              />
              {t('config.drill.applyDeltas')}
            </label>
            <p className="field-hint">
              {t('config.drill.hint')}
            </p>
          </>
        )}

        {tab === 'schedule' && (
          <>
            <div className="builder-row">
              <label>{t('config.schedule.taskType')}</label>
              <select
                value={sched.mode}
                onChange={(e) => setSched((prev) => ({ ...prev, mode: e.target.value === 'verify' ? 'verify' : e.target.value === 'drill' ? 'drill' : 'backup' }))}
              >
                <option value="backup">{t('config.schedule.modeBackup')}</option>
                <option value="verify">{t('config.schedule.modeVerify')}</option>
                <option value="drill">{t('config.schedule.modeDrill')}</option>
              </select>
            </div>

            <div className="builder-row">
              <label>{t('config.schedule.taskName')}</label>
              <input
                type="text"
                value={sched.taskName}
                placeholder={t('config.schedule.taskNamePlaceholder')}
                onChange={(e) => setSched((prev) => ({ ...prev, taskName: e.target.value }))}
              />
            </div>

            {sched.mode === 'backup' ? (
              <div className="builder-row">
                <label>{t('config.schedule.configFile')}</label>
                <div className="path-input">
                  <input
                    type="text"
                    value={sched.configPath}
                    placeholder={t('config.schedule.configPlaceholder')}
                    onChange={(e) => setSched((prev) => ({ ...prev, configPath: e.target.value }))}
                  />
                  <button
                    className="btn-secondary"
                    onClick={() => void pickFile((p) => setSched((prev) => ({ ...prev, configPath: p })), jsonFilters)}
                  >
                    {t('config.common.browse')}
                  </button>
                </div>
              </div>
            ) : (
              <div className="builder-row">
                <label>{t('config.schedule.imageDir')}</label>
                <div className="path-input">
                  <input
                    type="text"
                    value={sched.dirPath}
                    placeholder={t('config.common.destinationPlaceholder')}
                    onChange={(e) => setSched((prev) => ({ ...prev, dirPath: e.target.value }))}
                  />
                  <button
                    className="btn-secondary"
                    onClick={() => void pickDirectory((p) => setSched((prev) => ({ ...prev, dirPath: p })), t('config.schedule.chooseDir'))}
                  >
                    {t('config.common.browse')}
                  </button>
                </div>
              </div>
            )}

            {sched.mode === 'verify' && (
              <div className="builder-row">
                <label>{t('config.schedule.scope')}</label>
                <select
                  value={sched.scope}
                  onChange={(e) => setSched((prev) => ({ ...prev, scope: e.target.value === 'all' ? 'all' : 'newest' }))}
                >
                  <option value="newest">{t('config.schedule.newest')}</option>
                  <option value="all">{t('config.schedule.all')}</option>
                </select>
              </div>
            )}

            {sched.mode === 'drill' && (
              <>
                {diskSelect(t('config.common.scratchTargetDisk'), sched.drillDiskIndex, (i) =>
                  setSched((prev) => ({ ...prev, drillDiskIndex: i })))}
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={sched.drillVerify}
                    onChange={(e) => setSched((prev) => ({ ...prev, drillVerify: e.target.checked }))}
                  />
                  {t('config.common.verifyBeforeWrite')}
                </label>
              </>
            )}

            <div className="builder-grid">
              <div className="builder-row">
                <label>{t('config.schedule.trigger')}</label>
                <select
                  value={sched.timeMode}
                  onChange={(e) => setSched((prev) => ({ ...prev, timeMode: e.target.value === 'login' ? 'login' : 'time' }))}
                >
                  <option value="time">{t('config.schedule.daily')}</option>
                  <option value="login">{t('config.schedule.login')}</option>
                </select>
              </div>
              {sched.timeMode === 'time' && (
                <div className="builder-row">
                  <label>{t('config.schedule.time')}</label>
                  <input
                    type="time"
                    value={sched.time}
                    onChange={(e) => setSched((prev) => ({ ...prev, time: e.target.value }))}
                  />
                </div>
              )}
              <div className="builder-row">
                <label>{t('config.schedule.runAs')}</label>
                <select
                  value={sched.runAs}
                  onChange={(e) => setSched((prev) => ({ ...prev, runAs: e.target.value === 'system' ? 'system' : e.target.value === 'user' ? 'user' : 'default' }))}
                >
                  <option value="default">{t('config.schedule.runDefault')}</option>
                  <option value="system">{t('config.schedule.runSystem')}</option>
                  <option value="user">{t('config.schedule.runUser')}</option>
                </select>
              </div>
            </div>

            <p className="field-hint">
              {t('config.schedule.hint')}
              {sched.mode === 'backup' ? (
                <> {t('config.schedule.hintBackup')}</>
              ) : (
                <>{t('config.schedule.hintEnd')}</>
              )}
            </p>
          </>
        )}
      </div>

      <div className="builder-preview-block">
        <div className="builder-preview-head">
          <span>{tab === 'schedule' ? t('config.preview.command') : t('config.preview.json')}</span>
        </div>
        <pre className="builder-preview">{outputText}</pre>
      </div>

      {missing.length > 0 && (
        <p className="field-hint builder-missing">
          {t('config.missing.prefix')}{missing.join(t('config.missing.separator'))}
        </p>
      )}

      {msg && (
        msg.kind === 'ok' ? (
          <div className="success-message">
            <p>{msg.text}</p>
          </div>
        ) : (
          <div className="error-message">
            <p>{msg.text}</p>
          </div>
        )
      )}

      <div className="wizard-actions builder-actions">
        {tab !== 'schedule' && (
          <>
            <button className="btn-secondary" onClick={() => void loadJson()}>
              {t('config.action.load')}
            </button>
            <button className="btn-secondary" onClick={() => void saveJson()}>
              {t('config.action.saveAs')}
            </button>
          </>
        )}
        <button className="btn-primary" onClick={() => void copyOutput()}>
          {tab === 'schedule' ? t('config.action.copyCommand') : t('config.action.copyJson')}
        </button>
      </div>
    </div>
  );
}

export default ConfigBuilder;
