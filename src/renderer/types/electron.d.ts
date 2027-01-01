export {};

/**
 * Structural shapes of the main-process responses the renderer consumes.
 * They are deliberately the fields the UI reads — widening them is cheap,
 * `Promise<any>` everywhere is not (a typo in a handler call is silent).
 */
interface ApiBrowseNode {
  id: number;
  name: string;
  parentId: number;
  isDirectory: boolean;
  size: number;
  modified?: number;
  isEncrypted?: boolean;
}

interface ImageProtectionCheckResult {
  ok: boolean;
  problems: Array<{ kind: string; detail: string }>;
  journalSeq: number;
  filesChecked: number;
  checkedAt: string;
  baselineUpdated: boolean;
}

interface ApiImageSummary {
  totalSize: number;
  partitions: Array<{
    index: number;
    size: number;
    fsType: string;
    offsetOnDisk: number;
    blockCount?: number;
  }>;
  backupDate: string;
  compressionId: number;
  flags: number;
  blockSize: number;
  blocks: number;
  encrypted: boolean;
  encryptionAlgorithm?: string;
  passphraseRequired?: boolean;
  incremental: boolean;
  baseImagePath?: string;
  sourceDisk?: { model: string; serial: string };
}

interface ApiMediaCheckReport {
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

interface ApiMediaCreateOptions {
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
  /** Linux: existing rescue ISO to write to the USB disk device. */
  sourceIso?: string;
  /** Linux: add an exFAT data partition in the remaining USB space. */
  dataPartition?: boolean;
}

interface ApiMediaCreateResult {
  ok: boolean;
  format: 'iso' | 'usb';
  output: string;
  arch: string;
  sizeBytes?: number;
  scriptPath?: string;
  /** Dual-partition USB: letters of the FAT32 boot and NTFS data partitions. */
  bootLetter?: string;
  dataLetter?: string;
  /** Linux ISO-to-USB: source ISO that was written and whether it verified. */
  isoPath?: string;
  verified?: boolean;
  /** Linux ISO-to-USB: optional exFAT data partition (OPBS-DATA) details. */
  dataPartition?: boolean;
  dataPartitionDevice?: string;
  dataPartitionSizeBytes?: number;
  error?: string;
}

interface ApiMediaDrive {
  letter: string;
  volumeLabel: string;
  fs: string;
  sizeBytes: number;
  driveType: string;
  busType: string;
  model: string;
  removable: boolean;
  usb: boolean;
  isSystem: boolean;
  /** Pre-formatted picker text, e.g. `E: — Cruzer Blade (7.7 GB, USB)`. */
  text: string;
}

declare global {
  interface Window {
    electronAPI: {
      getDisks: () => Promise<any[]>;
      getPartitions: (diskIndex: number) => Promise<any[]>;
      startBackup: (config: any) => Promise<{
        ok: boolean;
        error?: string;
        imagePath?: string;
        warnings?: string[];
        consistency?: {
          mode: string;
          adapter?: string;
          snapshottedPartitions?: number;
          livePartitions?: number;
        };
        databaseFootprints?: Array<{ kind: string; source: string; evidence: string }>;
        snapshotHooks?: { pre: string; post: string };
        snapshotAdapter?: { type: string; pre: string; post: string };
        repoRecord?: { image: string; lockUntil: string };
        repoAnchor?: { target: string; seq: number; anchoredAt: string };
      } | undefined>;
      cancelBackup: () => Promise<void>;
      isBackupRunning: () => Promise<boolean>;
      isHelperTaskRegistered: () => Promise<boolean>;
      registerHelperTask: () => Promise<boolean>;
      registerUnattendedBackupTask: (scheduleId: string, schedule: any) => Promise<boolean>;
      unregisterUnattendedBackupTask: (scheduleId: string) => Promise<boolean>;
      listUnattendedBackupTasks: () => Promise<string[]>;
      getTaskStatus: (taskName: string) => Promise<{ name: string; status: string; lastRun: string; lastResult: string; nextRun: string; taskToRun: string } | null>;
      startRestore: (config: any) => Promise<any>;
      cancelRestore: () => Promise<void>;
      convertVmDisk: (payload: {
        imagePath: string;
        passphrase?: string;
        type?: 'dynamic' | 'fixed';
        sizeGb?: number;
      }) => Promise<{
        ok: boolean;
        cancelled?: boolean;
        error?: string;
        bytesWritten?: number;
        warnings?: string[];
        vmDisk?: {
          outputPath: string;
          format: 'vhd' | 'vhdx';
          virtualSize: number;
          type: 'dynamic' | 'fixed';
        };
      }>;
      restorePreflight: (config: any) => Promise<{
        ok: boolean;
        error?: string;
        requiredBytes?: number;
        targetDiskBytes?: number;
        targetDiskModel?: string;
        targetDiskPartitionCount?: number;
        targets?: Array<{ partitionIndex: number; offset: number; size: number }>;
        shrinkInfo?: Array<{
          partitionIndex: number;
          currentBytes: number;
          targetBytes: number;
          minTargetBytes: number;
          minTargetClusters: number;
          usedClusters: number;
          clusterSize: number;
        }>;
        writeTableScheme?: string | null;
        warnings?: string[];
        sameDisk?: boolean;
        encrypted?: boolean;
        passphraseRequired?: boolean;
        unlockRequired?: boolean;
        lockedLetter?: string;
        targetIsSystemDisk?: boolean;
        targetsIncludeSystemVolume?: boolean;
      }>;
      getImageInfo: (imagePath: string, passphrase?: string) => Promise<ApiImageSummary>;
      fetchCloudImage: (uri: string) => Promise<{ ok: boolean; imagePath?: string; error?: string }>;
      releaseStagedImage: (imagePath: string) => Promise<{ ok: boolean }>;
      startClone: (config: any) => Promise<void>;
      cancelClone: () => Promise<void>;
      clonePreflight: (config: any) => Promise<{
        ok: boolean;
        error?: string;
        requiredBytes?: number;
        targetDiskBytes?: number;
        targetDiskModel?: string;
        targetDiskPartitionCount?: number;
        targets?: Array<{ partitionIndex: number; offset: number; size: number }>;
        writeTableScheme?: string;
        warnings?: string[];
        sameDisk?: boolean;
      }>;

      // User-state migration (wizard)
      migratePlan: (payload: MigrateRequest) => Promise<MigratePlanResult>;
      migrateRun: (payload: MigrateRequest) => Promise<MigrateRunResult>;
      migrateCancel: () => Promise<{ cancelled: boolean }>;
      migrateProfiles: (source: MigrateSourceSpec) => Promise<{ ok: boolean; profiles: string[]; error?: string }>;
      migrateDrillStatus: (dir: string) => Promise<{ ok: boolean; last: MigrateDrillRecord | null; error?: string }>;
      onMigrateProgress: (callback: (event: MigrateProgressEvent) => void) => () => void;
      getSettings: () => Promise<any>;
      updateSettings: (updates: any) => Promise<any>;
      addScheduledBackup: (config: any) => Promise<any>;
      updateScheduledBackup: (id: string, updates: any) => Promise<any>;
      deleteScheduledBackup: (id: string) => Promise<boolean>;
      validateCron: (expression: string) => Promise<boolean>;
      checkImageProtection: () => Promise<ImageProtectionCheckResult>;
      addBackupProfile: (config: any) => Promise<any>;
      updateBackupProfile: (id: string, updates: any) => Promise<any>;
      deleteBackupProfile: (id: string) => Promise<boolean>;
      selectDirectory: (options?: { title?: string; defaultPath?: string }) => Promise<string | undefined>;
      pathIsDirectory: (targetPath: string) => Promise<boolean>;
      selectFile: (options?: any) => Promise<string | undefined>;
      selectSaveFile: (options?: any) => Promise<string | undefined>;
      saveTextFile: (filePath: string, content: string) => Promise<{ ok: boolean; path: string }>;
      loadTextFile: (filePath: string) => Promise<string>;
      planRetention: (directory: string, options?: any) => Promise<any>;
      applyRetention: (directory: string, options?: any) => Promise<any>;
      listImages: (directory: string) => Promise<any>;
      listRecentBackups: () => Promise<{ entries: any[]; destinations: string[] }>;
      addRecentDestination: (directory: string) => Promise<{ destinations: string[] }>;
      getBackupAnalytics: () => Promise<{
        destinations: Array<{
          directory: string;
          imageCount: number;
          chainCount: number;
          totalDiskBytes: number;
          totalImageBytes: number;
          avgCompressionRatio: number;
          chains: any[];
        }>;
        totals: { totalDiskBytes: number; totalImageBytes: number; avgCompressionRatio: number };
      }>;
      startScrub: (directory: string, scope?: string) => Promise<{ started: boolean; error?: string }>;
      getScrubStatus: () => Promise<
        Array<{
          directory: string;
          latest: any;
          lastOk: boolean | null;
          lastScrubAt: number;
          totalRepaired: number;
          corruptImages: number;
        }>
      >;
      destinationHealth: (destinations: string[]) => Promise<{
        path: string;
        reachable: boolean;
        error?: string;
        freeBytes?: number;
        totalBytes?: number;
        imageCount: number;
        chainCount: number;
        newestDate?: number;
        oldestDate?: number;
        plannedPrune: number;
      }[]>;
      getBackupIntegrity: () => Promise<
        Array<{
          directory: string;
          chain: {
            chainCount: number;
            completeChains: number;
            brokenChains: number;
            chains: Array<{
              rootName: string;
              rootPath: string;
              orphaned: boolean;
              complete: boolean;
              itemCount: number;
              oldestTimestamp: number;
              newestTimestamp: number;
              missingBaseName?: string;
              fullImageName?: string;
            }>;
            missingBases: Array<{ imageName: string; basePath: string }>;
            unparseableImages: string[];
          };
          tamper: {
            manifestPresent: boolean;
            manifestUpdatedAt?: string;
            ok: boolean;
            diff: {
              missing: Array<{ name: string; manifestSize: number }>;
              sizeChanged: Array<{ name: string; manifestSize: number; diskSize: number }>;
              unexpected: Array<{ name: string; size: number }>;
            };
          };
        }>
      >;
      getBackupAnomalies: () => Promise<
        Array<{
          directory: string;
          historyCount: number;
          baseline: {
            medianIntervalMs?: number;
            medianRatio?: number;
            medianSpeedMBs?: number;
            medianBytesFull?: number;
            medianBytesDelta?: number;
          };
          anomalies: Array<{
            kind: 'size' | 'ratio' | 'speed' | 'gap' | 'info';
            severity: 'critical' | 'warning' | 'info';
            message: string;
            metric?: number;
            baseline?: number;
          }>;
          ok: boolean;
        }>
      >;
      runDiskPerf: (directory: string) => Promise<{
        directory: string;
        at: number;
        bytes: number;
        seqWriteMBs: number;
        seqReadMBs: number;
        writeDurationMs: number;
        readDurationMs: number;
        ok: boolean;
        error?: string;
      }>;
      getVssStatus: () => Promise<{
        service: string;
        displayName: string;
        state: string;
        stateCode: number;
        startType: string;
        running: boolean;
        queryError?: string;
      }>;
      getVssVolumes: () => Promise<string[]>;
      inspectVss: () => Promise<{
        operation: 'writers';
        ok: boolean;
        writers: Array<{ name: string; id?: string; instanceId?: string; state: string; stateCode: number; lastError: string }>;
        providers: Array<{ name: string; type?: string; id?: string; version?: string }>;
        errors: string[];
      }>;
      vssSmokeTest: (volume: string) => Promise<{
        operation: 'smoke-test';
        ok: boolean;
        volume?: string;
        id?: string;
        devicePath?: string;
        durationMs?: number;
        deleted?: boolean;
        deleteError?: string;
        error?: string;
      }>;
      vssRepair: () => Promise<{
        operation: 'repair';
        ok: boolean;
        results: Array<{ dll: string; ok: boolean; skipped?: boolean; error?: string }>;
        service?: { running: boolean; state?: string; startError?: string };
        error?: string;
      }>;
      vssServiceControl: (action: 'start' | 'stop') => Promise<{
        operation: 'start' | 'stop';
        ok: boolean;
        already?: string;
        message?: string;
        service?: { running: boolean; state?: string; startError?: string };
        error?: string;
      }>;
      getStorageHealth: () => Promise<
        Array<{
          path: string;
          reachable: boolean;
          error?: string;
          freeBytes?: number;
          totalBytes?: number;
          imageCount: number;
          chainCount: number;
          completeChains: number;
          brokenChains: number;
          verifiedImages: number;
          parityProtectedImages: number;
          newestDate?: number;
          oldestDate?: number;
          tamperDrift: boolean;
          tamperManifestPresent: boolean;
          imagesScrubbed: number;
          lastScrubAt?: number;
          lastScrubOk: boolean | null;
          lastDrillAt?: number;
          hasDrill: boolean;
          smart: {
            diskIndex?: number;
            driveLetter?: string;
            available: boolean;
            warnings: string[];
          };
          perf?: {
            at?: number;
            seqWriteMBs?: number;
            seqReadMBs?: number;
            ok?: boolean;
            error?: string;
          } | null;
          score: number;
          status: 'good' | 'degraded' | 'at-risk';
          warnings: string[];
        }>
      >;
      openPath: (filePath: string) => Promise<{ ok: boolean; error?: string }>;
      copyImage: (imagePath: string, destDir: string) => Promise<{ ok: boolean; copied?: string[]; bytes?: number; destPath?: string; error?: string }>;
      uploadToCloud: (imagePath: string) => Promise<{ ok: boolean; uploaded?: string[]; error?: string }>;
      checkDiskHealth: (diskIndex: number) => Promise<any>;
      getMediaHealth: () => Promise<
        Array<{
          diskIndex: number;
          model: string;
          serial: string;
          size: number;
          driveLetters: string[];
          health: {
            data?: {
              model?: string;
              healthStatus?: string;
              mediaType?: string;
              powerOnHours?: number;
              temperatureCelsius?: number;
              wear?: number;
              readErrors?: number;
              writeErrors?: number;
              unreliableSectors?: number;
            } | null;
            reliable: boolean;
            warnings: string[];
          };
          unhealthy: boolean;
        }>
      >;
      browsePartitions: (imagePath: string, passphrase?: string, luksPassphrase?: string) => Promise<{ encrypted: boolean; imageFormat?: string; partitions: Array<{ partitionIndex: number; size: number; offsetOnDisk: number; blockCount: number; fsType?: string; browsable?: boolean; reason?: string; label?: string; luks?: 1 | 2 }> }>;
      browseList: (imagePath: string, partitionIndex: number, relPath: string, passphrase?: string, luksPassphrase?: string) => Promise<ApiBrowseNode[]>;
      browseExtract: (imagePath: string, partitionIndex: number, relPath: string, outPath: string, passphrase?: string, luksPassphrase?: string) => Promise<{
        ok?: boolean;
        /** True when the user cancelled; `files` is how many were written first. */
        cancelled?: boolean;
        /** True when the worker had to be stopped outright, so a partly written file may remain. */
        partial?: boolean;
        files: number;
        bytes?: number;
        outPath: string;
        problems?: Array<{ path: string; kind: 'skipped' | 'renamed'; reason: string }>;
      }>;
      browseExtractCancel: () => Promise<{ ok: boolean; running: boolean }>;
      onBrowseExtractProgress: (callback: (progress: { files: number; bytes: number; current: string }) => void) => () => void;
      browseClose: () => Promise<void>;
      mediaCheck: () => Promise<ApiMediaCheckReport>;
      mediaCreate: (options: ApiMediaCreateOptions) => Promise<ApiMediaCreateResult>;
      mediaDrives: () => Promise<{ primary: ApiMediaDrive[]; others: ApiMediaDrive[]; error?: string }>;
      recoveryStage: (config: {
        imagePath: string;
        targetDiskIndex?: number;
        targetVirtualDisk?: { path: string; virtualSize: number; type: 'dynamic' | 'fixed' };
        targetPartitions: number[];
        passphrase?: string;
        targetLayout?: Array<{ partitionIndex: number; offset: number; size?: number }>;
        acknowledgeLayout?: boolean;
        verifyBeforeWrite?: boolean;
        clearFreeSpace?: boolean;
        restoreMode?: 'full' | 'delta-exact' | 'delta-ntfs';
        acknowledgeSameDisk?: boolean;
        hardwareAdapt?: {
          driverPaths: string[];
          allowUnsignedDrivers?: boolean;
          repairBootCriticalServices?: boolean;
          resetPnpDevices?: boolean;
          refreshBootFiles?: boolean;
          bootFirmware?: 'uefi' | 'bios';
          bootPartitionRoot?: string;
          windowsRoot?: string;
          timeoutMs?: number;
        };
      }) => Promise<{
        ok: boolean;
        stagedPath?: string;
        entryGuid?: string;
        ramdiskGuid?: string;
        bitLockerSuspended?: boolean;
        winreSource?: string;
        error?: string;
      }>;
      recoveryCleanup: () => Promise<{ ok: boolean; cleaned?: boolean; error?: string }>;
      recoveryStatus: () => Promise<{
        staged: boolean;
        stagedPath?: string;
        pendingResult?: { ok: boolean; exitCode?: number; finishedAt?: string; warnings?: string[]; error?: string; bytesWritten?: number; logPath?: string } | null;
        interruptedRestore?: { imagePath: string; targetDiskIndex?: number; targetPartitions: number[]; startedAt: string } | null;
      }>;
      recoveryReboot: () => Promise<{ ok: boolean; error?: string }>;
      adkInstall: (options: any) => Promise<{ ok: boolean; adkRoot: string | null; steps: Array<{ name: string; exitCode: number }>; error?: string }>;
      nodeInstall: () => Promise<{ ok: boolean; nodeExe: string | null; version?: string; error?: string }>;
      bitlockerStatus: (options?: { elevate?: boolean; refresh?: boolean }) => Promise<{
        ok: boolean;
        source: string;
        volumes: Array<{
          letter: string;
          volumeType: string;
          locked: boolean;
          protectionOn: boolean;
          conversion: string;
          protectors: Array<{ type: string }>;
        }>;
        error?: string;
        needsElevation?: boolean;
      }>;
      bitlockerUnlock: (letter: string, recoveryPassword: string) => Promise<
        | {
            ok: true;
            letter: string;
            source: 'windows' | 'winpe';
            volumes: Array<{
              letter: string;
              volumeType: string;
              locked: boolean;
              protectionOn: boolean;
              conversion: string;
              protectors: Array<{ type: string }>;
            }> | null;
          }
        | { ok: false; letter: string; source: string; error: string }
      >;
      bitlockerKeysRead: (
        imagePath: string,
        passphrase: string
      ) => Promise<
        | { ok: true; keys: Array<{ letter: string; label: string; recoveryPassword: string }> }
        | { ok: false; error: string }
      >;
      verifyS3: () => Promise<any>;
      verifySftp: () => Promise<any>;
      verifyFtp: () => Promise<any>;
      verifyWebdav: () => Promise<any>;
      signinOneDrive: (opts: { clientId?: string; tenant?: string; remotePath?: string }) => Promise<any>;
      signoutOneDrive: () => Promise<any>;
      verifyOneDrive: () => Promise<any>;
      signinGDrive: (opts: { clientId?: string; clientSecret?: string; remotePath?: string }) => Promise<any>;
      signoutGDrive: () => Promise<any>;
      verifyGDrive: () => Promise<any>;
      runDoctor: () => Promise<any>;
      saveDoctorReport: (report: unknown) => Promise<{ ok: boolean; path?: string; canceled?: boolean; error?: string }>;
      onBackupProgress: (callback: (progress: any) => void) => () => void;
      onRestoreProgress: (callback: (progress: any) => void) => () => void;
      onCloudDownloadProgress: (callback: (progress: { file: string; fileIndex: number; fileCount: number; fileBytesDone: number; fileBytesTotal: number; bytesDone: number; bytesTotal: number }) => void) => () => void;
      onCloneProgress: (callback: (progress: any) => void) => () => void;
      onMediaProgress: (callback: (progress: { message: string }) => void) => () => void;
      onRecoveryProgress: (callback: (progress: { message: string }) => void) => () => void;

      // Disk tools
      getMbrInfo: (diskIndex: number) => Promise<any>;
      getMbrRaw: (diskIndex: number) => Promise<any>;
      bootRecFixMbr: () => Promise<any>;
      bootRecRebuildBcd: () => Promise<any>;
      chkdskScan: (volume: string) => Promise<any>;
      chkdskFix: (volume: string) => Promise<any>;
      chkdskBadSectors: (volume: string) => Promise<any>;
      getTrimStatus: () => Promise<any>;
      retrimVolume: (volume: string) => Promise<any>;
      getSmartAllDisks: () => Promise<any[]>;
      winfspStatus: () => Promise<{ available: boolean; note?: string }>;
      winfspInstall: () => Promise<{ ok: boolean; code?: number; available?: boolean; error?: string }>;
      mountImage: (config: {
        imagePath: string;
        partitionIndex: number;
        label?: string;
        /** Drive letter like `E:` (optional; WinFsp auto-assigns when omitted). */
        driveLetter?: string;
        passphrase?: string;
        luksPassphrase?: string;
      }) => Promise<{ ok: boolean; id?: string; mountPoint?: string; error?: string }>;
      unmountImage: (id: string) => Promise<{ ok: boolean; error?: string }>;
      onMountStatus: (callback: (status: any) => void) => () => void;
      showAbout: () => Promise<void>;
      getLogs: () => Promise<{ name: string; path: string; size: number; modified: number; ageDays: number }[]>;
      readLogFile: (filePath: string) => Promise<{ ok: boolean; content?: string; error?: string }>;
      getLogDir: () => Promise<string>;
      openLogFolder: () => Promise<{ ok: boolean; error?: string }>;
      saveLogFile: (filePath: string) => Promise<{ ok: boolean; canceled?: boolean; path?: string; error?: string }>;
      exportSettings: () => Promise<{ ok: boolean; canceled?: boolean; path?: string; error?: string }>;
      importSettings: () => Promise<{ ok: boolean; canceled?: boolean; settings?: any; error?: string }>;
      testEmail: (email: {
        enabled: boolean;
        smtpHost: string;
        smtpPort: number;
        secure: boolean;
        username: string;
        password: string;
        from: string;
        to: string;
      }) => Promise<{ ok: boolean; error?: string }>;
      checkForUpdates: () => Promise<{ ok: boolean }>;
      installUpdate: () => Promise<{ ok: boolean }>;
      openUpdatePage: (version?: string) => Promise<{ ok: boolean }>;
      getVersion: () => Promise<string>;
      platform: string;
      takeStartupNav: () => Promise<'browse' | 'backup' | 'restore' | 'schedules' | 'vss' | 'copy' | 'disks' | 'repositories' | null>;
      networkDiscover: () => Promise<{ machines: { name: string; addresses: string[]; services: string[] }[] }>;
      networkShares: (host: string) => Promise<{ shares: { unc: string; name: string; kind: 'share' | 'admin'; reachable: boolean; writable: boolean; remark?: string }[] }>;
      networkTest: (uncPath: string, create?: boolean) => Promise<{ path: string; ok: boolean; writable?: boolean; reachable?: boolean; created?: boolean; error?: string }>;
      onUpdateStatus: (callback: (status: any) => void) => () => void;
      onNav: (callback: (page: string) => void) => () => void;
      onOpenImage: (callback: (payload: { verb: string; imagePath: string }) => void) => () => void;
      onActivity: (callback: (event: any) => void) => () => void;

      // Immutable repositories
      repoOpen: (dir: string) => Promise<RepoOpenResult>;
      repoInit: (options: {
        dir: string;
        lockDays?: number;
        passphrase?: string;
        remote?: { uri: string; lockMode?: 'GOVERNANCE' | 'COMPLIANCE' };
      }) => Promise<RepoInitResult>;
      repoVerify: (options: {
        dir: string;
        fast?: boolean;
        passphrase?: string;
        anchorTarget?: string;
      }) => Promise<RepoVerifyResult>;
      repoAudit: (options: {
        dir: string;
        passphrase?: string;
        anchorTarget?: string;
      }) => Promise<{ ok: boolean; text?: string; report?: unknown; error?: string }>;
      repoAnchor: (options: { dir: string; target: string }) => Promise<RepoAnchorResult>;
      repoPrune: (options: { dir: string; dryRun?: boolean; passphrase?: string }) => Promise<RepoPruneResult>;
      repoUnlock: (options: { dir: string; target: string; passphrase?: string }) => Promise<RepoActionResult>;
      onRepoProgress: (callback: (progress: { message: string }) => void) => () => void;

      // Versioned file/folder backups
      filesBackup: (options: {
        config: unknown;
        passphrase?: string;
        keyfile?: string;
        dryRun?: boolean;
        mirrorTarget?: string;
        applyMirror?: boolean;
        allowDeletes?: boolean;
        confirmDeletes?: boolean;
        deletions?: 'off' | 'quarantine';
        stagingPath?: string;
        quarantinePath?: string;
      }) => Promise<FileBackupResultInfo>;
      filesList: (options: { repo: string }) => Promise<FileListResultInfo>;
      filesVerify: (options: {
        repo: string;
        id?: string;
        fast?: boolean;
        passphrase?: string;
        keyfile?: string;
      }) => Promise<FileVerifyResultInfo>;
      filesRestore: (options: {
        repo: string;
        id: string;
        target: string;
        include?: string[];
        overwrite?: 'skip' | 'replace' | 'rename';
        passphrase?: string;
        keyfile?: string;
      }) => Promise<FileRestoreResultInfo>;
      filesPrune: (options: {
        repo: string;
        keep?: number;
        apply?: boolean;
        passphrase?: string;
        keyfile?: string;
      }) => Promise<FilePruneResultInfo>;
      filesMirror: (options: {
        repo: string;
        id: string;
        target: string;
        apply?: boolean;
        allowDeletes?: boolean;
        confirmDeletes?: boolean;
        deletions?: 'off' | 'quarantine';
        stagingPath?: string;
        quarantinePath?: string;
        passphrase?: string;
        keyfile?: string;
      }) => Promise<FileMirrorResultInfo>;
      onFileBackupProgress: (callback: (progress: FileBackupProgressInfo) => void) => () => void;
      compactChain: (
        imagePath: string,
        options?: {
          removeSource?: boolean;
          dryRun?: boolean;
          passphrase?: string;
          repoKey?: { passphrase?: string; keyfile?: string };
        }
      ) => Promise<CompactResult>;
      cancelCompact: () => Promise<{ ok: boolean }>;
      onCompactProgress: (callback: (progress: CompactProgress) => void) => () => void;
    };
  }

  interface CompactProgress {
    phase: 'staging' | 'composing' | 'copying' | 'verifying' | 'finalizing';
    percent: number;
    blocksDone: number;
    blocksTotal: number;
    bytesDone: number;
    totalBytes: number;
    createdAt: number;
  }

  interface CompactMemberInfo {
    path: string;
    timestamp: number;
    blocks: number;
    bytes: number;
  }

  interface CompactPlan {
    members: CompactMemberInfo[];
    uniqueBlocks: number;
    uniqueRawBytes: number;
    estimatedOutputBytes: number;
    encrypted: boolean;
    refusal?: string;
  }

  interface CompactResult {
    ok: boolean;
    error?: string;
    cancelled?: boolean;
    dryRun: boolean;
    plan: CompactPlan;
    outputPath?: string;
    blocksWritten?: number;
    bytesWritten?: number;
    durationMs: number;
    warnings: string[];
    sourcesRemoved?: string[];
  }

  interface RepoHeaderInfo {
    schema: number;
    id: string;
    createdAt: string;
    algo: string;
    defaultLockDays: number;
    kdf: { alg: string; iterations: number; saltHex: string } | null;
    keyId: string;
    /** Optional S3 mirror for image volumes (set at repo init). */
    remote?: { uri: string; lockMode?: 'GOVERNANCE' | 'COMPLIANCE' };
  }

  interface RepoImageStateInfo {
    name: string;
    active: boolean;
    created: string;
    lockUntil: string | null;
    expired: boolean;
    unlocked: boolean;
    bytes: number;
    base?: string;
    filesPresent: boolean;
  }

  interface RepoOpenResult {
    ok: boolean;
    notRepo?: boolean;
    error?: string;
    /** The target as requested (the hydrated cache is internal). */
    target?: string;
    /** The repository lives in S3 (header + journal + images in the bucket). */
    s3Repo?: boolean;
    header?: RepoHeaderInfo;
    recordCount?: number;
    chainOk?: boolean;
    keyAvailable?: boolean;
    states?: RepoImageStateInfo[];
    orphanCount?: number;
  }

  interface RepoInitResult {
    ok: boolean;
    error?: string;
    header?: RepoHeaderInfo;
    keyfile?: string | null;
  }

  interface RepoVerifyResult {
    ok: boolean;
    error?: string;
    problems: { kind: string; detail: string }[];
    states: RepoImageStateInfo[];
    signaturesVerified: boolean;
    /** Present when the verify ran against an off-box anchor target. */
    anchor?: { ok: boolean; seq: number; records: number; anchoredAt: string };
  }

  interface RepoAnchorResult {
    ok: boolean;
    error?: string;
    target?: string;
    repoId?: string;
    seq?: number;
    records?: number;
    journalBytes?: number;
    anchoredAt?: string;
  }

  interface RepoPruneEntry {
    name: string;
    reason: string;
    bytes: number;
  }

  interface RepoPruneResult {
    ok: boolean;
    error?: string;
    dryRun?: boolean;
    eligible?: RepoPruneEntry[];
    skipped?: RepoPruneEntry[];
    removed?: RepoPruneEntry[];
  }

  interface RepoActionResult {
    ok: boolean;
    error?: string;
    unlocked?: string[];
  }

  // Versioned file/folder backups
  interface FileBackupProgressInfo {
    phase: 'preparing' | 'scanning' | 'reading' | 'writing' | 'catalog' | 'mirroring' | 'completed';
    percent: number;
    bytesDone: number;
    totalBytes: number;
    currentPath: string;
  }

  interface FileSnapshotStatsInfo {
    files: number;
    directories: number;
    symlinks: number;
    logicalBytes: number;
    storedBytes: number;
    uniqueChunks: number;
  }

  interface FileMirrorChangeInfo {
    path: string;
    action: 'add' | 'change' | 'delete' | 'replace';
    size: number;
  }

  interface FileMirrorReportInfo {
    ok: boolean;
    error?: string;
    dryRun: boolean;
    applied: boolean;
    snapshotId: string;
    target: string;
    policy: string;
    deletionsAllowed: boolean;
    confirmationRequired: boolean;
    added: FileMirrorChangeInfo[];
    changed: FileMirrorChangeInfo[];
    deleted: FileMirrorChangeInfo[];
    replaced: FileMirrorChangeInfo[];
    quarantined: number;
    problems: string[];
    reportPath?: string;
  }

  interface FileBackupResultInfo {
    ok: boolean;
    error?: string;
    dryRun?: boolean;
    snapshotId?: string;
    filesRead?: number;
    warnings?: string[];
    manifest?: { stats: FileSnapshotStatsInfo };
    mirror?: FileMirrorReportInfo;
  }

  interface FileListRecordInfo {
    id: string;
    at: string;
    files?: number;
    bytes?: number;
    lockUntil?: string;
  }

  interface FileListResultInfo {
    ok: boolean;
    error?: string;
    snapshots: FileListRecordInfo[];
  }

  interface FileVerifyResultInfo {
    ok: boolean;
    error?: string;
    problems: Array<{ kind: string; detail: string }>;
    snapshots: Array<{ id: string; createdAt: string; files: number; bytes: number; lockUntil?: string }>;
    signaturesVerified: boolean;
  }

  interface FileRestoreResultInfo {
    ok: boolean;
    error?: string;
    snapshotId?: string;
    target?: string;
    restored?: string[];
    skipped?: Array<{ path: string; reason: string }>;
    warnings?: string[];
    reportPath?: string;
  }

  interface FilePruneEntryInfo {
    id: string;
    reason: string;
    bytes: number;
  }

  interface FilePruneResultInfo {
    ok: boolean;
    error?: string;
    dryRun?: boolean;
    eligible?: FilePruneEntryInfo[];
    skipped?: FilePruneEntryInfo[];
    removed?: FilePruneEntryInfo[];
    chunksRemoved?: number;
    bytesRemoved?: number;
  }

  interface FileMirrorResultInfo {
    ok: boolean;
    error?: string;
    dryRun?: boolean;
    applied?: boolean;
    snapshotId?: string;
    target?: string;
    policy?: string;
    deletionsAllowed?: boolean;
    confirmationRequired?: boolean;
    added?: FileMirrorChangeInfo[];
    changed?: FileMirrorChangeInfo[];
    deleted?: FileMirrorChangeInfo[];
    replaced?: FileMirrorChangeInfo[];
    quarantined?: number;
    problems?: string[];
    reportPath?: string;
  }

  // User-state migration (wizard)
  interface MigrateSourceSpec {
    live?: boolean;
    liveRoot?: string;
    imagePath?: string;
    partitionIndex?: number;
    passphrase?: string;
  }

  interface MigrateRequest {
    source: MigrateSourceSpec;
    profile: string;
    target?: string;
    folders?: string[];
    appsDbPath?: string;
    planHash?: string;
    execute?: boolean;
    registry?: boolean;
    noOwner?: boolean;
    merge?: boolean;
    resume?: boolean;
    noVerify?: boolean;
  }

  interface MigratePlanResult {
    ok: boolean;
    plan?: MigratePlanInfo;
    /** Number of refusals in the plan (execute is blocked while > 0). */
    refusals?: number;
    /** True when OPBS is running as administrator (registry transplants available). */
    elevated: boolean;
    cancelled?: boolean;
    exitCode?: number | null;
    error?: string;
  }

  interface MigratePlanEntryInfo {
    profile: string;
    sourceRelPath: string;
    category: 'standard-folder' | 'app-store';
    appId?: string;
    appName?: string;
    bytes: number;
    itemCount: number;
    capped?: boolean;
    registry?: string[];
    registryExecuted: boolean;
  }

  interface MigrateStoreMatchInfo {
    appId: string;
    appName: string;
    class: string;
    relPath: string;
    bytes: number;
    itemCount: number;
    registry?: string[];
    winget?: string;
  }

  interface MigrateRefusalInfo {
    reason: string;
    detail: string;
  }

  interface MigrateReinstallHintInfo {
    appId: string;
    name: string;
    winget?: string;
    class: string;
  }

  interface MigratePlanInfo {
    sourceKind: 'live' | 'image';
    sourceLabel: string;
    generatedAt: string;
    profile: string;
    profileRelPath: string;
    entries: MigratePlanEntryInfo[];
    totalBytes: number;
    totalItems: number;
    stores: MigrateStoreMatchInfo[];
    reinstallHints: MigrateReinstallHintInfo[];
    refusals: MigrateRefusalInfo[];
    phaseNotes: string[];
    planHash?: string;
  }

  interface MigrateRunResult {
    ok: boolean;
    /** 'report' after --execute; 'plan' for a dry run; 'none' when nothing was produced. */
    kind: 'report' | 'plan' | 'none';
    result?: MigrateReportInfo | MigratePlanInfo;
    exitCode?: number | null;
    cancelled?: boolean;
    stderr?: string;
    error?: string;
  }

  interface MigrateReportInfo {
    profile: string;
    sourceLabel: string;
    targetProfileDir: string;
    planHash: string;
    executed: boolean;
    startedAt: string;
    finishedAt: string;
    summary: {
      plannedFiles: number;
      plannedBytes: number;
      copied: number;
      skippedResume: number;
      skippedReparse: number;
      skippedDepth: number;
      failed: number;
      bytesCopied: number;
      verifyChecked: number;
      verifyMismatches: number;
      registryCopied: number;
      registryFailed: number;
    };
    outcomes: Array<{ sourceRelPath: string; destPath: string; action: string; bytes?: number; error?: string; verify?: string }>;
    stores: MigrateStoreMatchInfo[];
    registry?: Array<{
      appId?: string;
      appName?: string;
      key: string;
      status: 'copied' | 'skipped-source-missing' | 'failed' | 'not-run';
      detail?: string;
      sourceSubkeys?: number;
      sourceValues?: number;
      targetSubkeys?: number;
      targetValues?: number;
    }>;
    owner?: { status: 'ok' | 'partial' | 'failed' | 'skipped' | 'not-needed'; sid?: string; roots: number; detail?: string };
    refusals: MigrateRefusalInfo[];
    reinstallHints: MigrateReinstallHintInfo[];
    artifacts: { reportPath?: string; wingetPath?: string; journalPath?: string };
    notes: string[];
  }

  type MigrateProgressEvent =
    | { kind: 'log'; line: string }
    | { kind: 'journal'; copied: number; bytes: number };

  interface MigrateDrillRecord {
    imagePath: string;
    at: number;
    ok: boolean;
    profile: string;
    planHash?: string;
    plannedFiles?: number;
    plannedBytes?: number;
    storesMatched?: number;
    refusals?: number;
    durationMs?: number;
    error?: string;
  }
}