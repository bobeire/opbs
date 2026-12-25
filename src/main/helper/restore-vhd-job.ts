import * as fs from 'fs';
import { logger } from '../utils/logger';
import { readAndConsumeJob } from './job-file';
import type { PipeClient } from '../utils/pipe-ipc';
import {
  createVirtualDiskFile,
  replaceVirtualDiskFile,
  temporaryVirtualDiskPath,
  virtualDiskFormatFromPath,
  virtualDiskHostProblem
} from '../utils/virtual-disk';
import type { RestoreJobConfig, RestoreVhdJob } from '../imaging/restore-engine';
import type { NativeImagingApi, RestoreJobResult } from '../imaging/imaging-job';
import {
  appendResultWarning,
  attachAndDiscoverDisk,
  detachWithRetries,
  errorMessage
} from './vhd-attach';

/**
 * Elevated restore into a .vhd/.vhdx file. Runs in the helper process:
 *
 *   create file (when missing) -> attach (no drive letter) -> discover the disk
 *   index the virtual disk maps to -> inject it into the config -> build the
 *   ordinary restore job -> run it -> detach (only when we attached).
 *
 * The attach/discover plumbing lives in ./vhd-attach (shared with backup-from-
 * VHD sources).
 */

function writeResult(resultPath: string, pipeClient: PipeClient | undefined, result: RestoreJobResult): void {
  fs.writeFileSync(resultPath, JSON.stringify(result));
  pipeClient?.send({ type: 'result', ...result });
}

function failureResult(
  config: RestoreJobConfig,
  start: number,
  error: string,
  warnings: string[]
): RestoreJobResult {
  return {
    ok: false,
    error,
    imagePath: config.imagePath,
    totalBytes: 0,
    bytesWritten: 0,
    durationMs: Date.now() - start,
    blocksWritten: 0,
    targetsRestored: 0,
    verifiedBeforeWrite: false,
    warnings
  };
}

/** Early phase feedback so the parent sees activity before the restore job
 *  takes over progress reporting. */
function reportPhase(progressPath: string, pipeClient: PipeClient | undefined, currentPartition: string): void {
  const progress = {
    phase: 'preparing',
    percent: 0,
    bytesDone: 0,
    totalBytes: 0,
    speed: 0,
    currentPartition,
    createdAt: Date.now()
  };
  try {
    fs.writeFileSync(progressPath, JSON.stringify(progress));
  } catch {
    /* best-effort */
  }
  pipeClient?.send({ type: 'progress', ...progress });
}

/**
 * One-click VM disk conversion: build the disk under a temporary sibling name,
 * run the ordinary restore into it, detach, and only then move it into the
 * requested output path. Existing output files survive a failed or cancelled
 * conversion; a failed conversion removes its temporary file.
 */
async function runConvertVhdJob(
  jobPath: string,
  resultPath: string,
  progressPath: string,
  cancelPath: string,
  config: RestoreJobConfig,
  nativeApi?: NativeImagingApi,
  pipeClient?: PipeClient
): Promise<void> {
  const start = Date.now();
  const warnings: string[] = [];
  const vhd = config.targetVirtualDisk;
  const finalPath = vhd?.path ?? '';
  let actualPath = '';
  let tempCreated = false;
  let attachedByUs = false;
  let innerResultPath: string | undefined;
  let restoreResult: RestoreJobResult | undefined;
  let earlyFailure: RestoreJobResult | undefined;

  const emit = (result: RestoreJobResult): void => {
    writeResult(resultPath, pipeClient, result);
  };
  const checkCancelled = (): void => {
    if (fs.existsSync(cancelPath)) {
      const error = new Error('Restore cancelled by user') as Error & { cancelled?: boolean };
      error.cancelled = true;
      throw error;
    }
  };

  try {
    if (!vhd || !vhd.path) {
      throw new Error('restore-vhd job is missing targetVirtualDisk.path');
    }
    const overwrite = config.vmDiskConvert?.overwrite === true;
    if (fs.existsSync(finalPath) && !overwrite) {
      throw new Error(`Output virtual disk already exists: ${finalPath}. Pass overwrite to replace it.`);
    }
    checkCancelled();

    actualPath = temporaryVirtualDiskPath(finalPath);
    const hostProblem = virtualDiskHostProblem(vhd, vhd.virtualSize);
    if (hostProblem) throw new Error(hostProblem);

    reportPhase(
      progressPath,
      pipeClient,
      vhd.type === 'fixed'
        ? 'Creating fixed VM disk (pre-allocating the full size - this can take a while).'
        : 'Creating VM disk.'
    );
    createVirtualDiskFile({ ...vhd, path: actualPath });
    tempCreated = true;

    const discovery = await attachAndDiscoverDisk(actualPath, {
      report: (message) => reportPhase(progressPath, pipeClient, message)
    });
    attachedByUs = discovery.attachedByUs;
    checkCancelled();

    const restoreConfig: RestoreJobConfig = {
      ...config,
      targetDiskIndex: discovery.diskIndex,
      targetVirtualDisk: { ...vhd, path: actualPath }
    };
    reportPhase(progressPath, pipeClient, `Building restore plan for VM disk (disk ${discovery.diskIndex}).`);

    const { RestoreEngine } = await import('../imaging/restore-engine');
    const { DiskEnumerator } = await import('../utils/disk-enumerator');
    const engine = new RestoreEngine(new DiskEnumerator());
    const job = await engine.buildJob(restoreConfig);
    fs.writeFileSync(jobPath, JSON.stringify(job));

    // Suppress the ordinary restore job's own result message: the final result
    // must be emitted after detach/finalize so a move failure is reported.
    const innerPipe: PipeClient | undefined = pipeClient
      ? ({
          send: (message: unknown): boolean => {
            if (
              message &&
              typeof message === 'object' &&
              (message as { type?: string }).type === 'result'
            ) {
              return true;
            }
            return pipeClient.send(message);
          }
        } as unknown as PipeClient)
      : undefined;

    innerResultPath = `${resultPath}.inner`;
    const { runRestoreJob } = await import('./job-runner');
    await runRestoreJob(jobPath, innerResultPath, progressPath, cancelPath, nativeApi, innerPipe);
    if (fs.existsSync(innerResultPath)) {
      try {
        restoreResult = JSON.parse(fs.readFileSync(innerResultPath, 'utf-8')) as RestoreJobResult;
      } catch {
        restoreResult = undefined;
      }
    }
    if (!restoreResult) throw new Error('The restore finished without writing a result.');
  } catch (error) {
    const cancelled = (error as { cancelled?: boolean } | null)?.cancelled === true;
    const message = cancelled ? 'Restore cancelled by user' : errorMessage(error);
    if (!cancelled) logger.error(`VM disk conversion failed: ${message}`);
    if (restoreResult) {
      restoreResult = {
        ...restoreResult,
        ok: false,
        error: message,
        warnings: [...(restoreResult.warnings ?? []), message]
      };
    } else {
      earlyFailure = {
        ...failureResult(config, start, message, warnings),
        ...(cancelled ? { cancelled: true } : {})
      };
    }
  } finally {
    if (attachedByUs && actualPath) {
      try {
        await detachWithRetries(actualPath);
        logger.info(`Detached virtual disk ${actualPath}`);
      } catch (detachError) {
        const finished = restoreResult?.ok === true || earlyFailure === undefined;
        const warning =
          `The restore ${finished ? 'finished' : 'did not finish'}, and ${actualPath} could not be detached: ` +
          errorMessage(detachError);
        logger.warn(warning);
        if (restoreResult) {
          restoreResult.warnings = [...(restoreResult.warnings ?? []), warning];
        } else if (earlyFailure) {
          earlyFailure.warnings = [...earlyFailure.warnings, warning];
        } else {
          warnings.push(warning);
        }
      }
    }
    if (innerResultPath && fs.existsSync(innerResultPath)) {
      try {
        fs.rmSync(innerResultPath, { force: true });
      } catch {
        /* best-effort */
      }
    }
  }

  const result =
    restoreResult ?? earlyFailure ?? failureResult(config, start, 'VM disk conversion failed', warnings);

  if (!result.ok) {
    if (tempCreated && actualPath) {
      try {
        fs.rmSync(actualPath, { force: true });
      } catch (cleanupError) {
        result.warnings = [
          ...(result.warnings ?? []),
          `Could not remove the incomplete temporary VM disk ${actualPath}: ${errorMessage(cleanupError)}`
        ];
      }
    }
    emit(result);
    return;
  }

  try {
    replaceVirtualDiskFile(actualPath, finalPath);
    logger.info(`VM disk conversion finished: ${finalPath}`);
    emit({
      ...result,
      vmDisk: {
        outputPath: finalPath,
        format: virtualDiskFormatFromPath(finalPath),
        virtualSize: vhd?.virtualSize ?? 0,
        type: vhd?.type === 'fixed' ? 'fixed' : 'dynamic'
      }
    });
  } catch (error) {
    const message =
      `The restore finished, but the VM disk could not be moved to ${finalPath}: ` +
      `${errorMessage(error)}. The restored disk remains at ${actualPath}.`;
    logger.error(message);
    emit({ ...result, ok: false, error: message, warnings: [...(result.warnings ?? []), message] });
  }
}

export async function runRestoreVhdJob(
  jobPath: string,
  resultPath: string,
  progressPath: string,
  cancelPath: string,
  nativeApi?: NativeImagingApi,
  pipeClient?: PipeClient
): Promise<void> {
  const start = Date.now();
  const raw = readAndConsumeJob<RestoreVhdJob>(jobPath);
  if (raw.config.vmDiskConvert) {
    await runConvertVhdJob(
      jobPath,
      resultPath,
      progressPath,
      cancelPath,
      raw.config,
      nativeApi,
      pipeClient
    );
    return;
  }
  const config = raw.config;
  const warnings: string[] = [];
  let attachedByUs = false;
  let vhdPath = config.targetVirtualDisk?.path ?? '';

  const fail = (error: string): void => {
    if (fs.existsSync(resultPath)) {
      return;
    }
    writeResult(resultPath, pipeClient, failureResult(config, start, error, warnings));
  };

  try {
    const vhd = config.targetVirtualDisk;
    if (!vhd || !vhd.path) {
      throw new Error('restore-vhd job is missing targetVirtualDisk.path');
    }
    vhdPath = vhd.path;
    const cancelled = fs.existsSync(cancelPath);
    if (cancelled) {
      writeResult(
        resultPath,
        pipeClient,
        { ...failureResult(config, start, 'Restore cancelled by user', warnings), cancelled: true }
      );
      return;
    }

    const hostProblem = virtualDiskHostProblem(vhd);
    if (hostProblem) {
      throw new Error(hostProblem);
    }

    if (!fs.existsSync(vhd.path)) {
      reportPhase(
        progressPath,
        pipeClient,
        vhd.type === 'fixed'
          ? 'Creating fixed virtual disk (pre-allocating the full size - this can take a while).'
          : 'Creating virtual disk.'
      );
      createVirtualDiskFile(vhd);
    }

    const discovery = await attachAndDiscoverDisk(vhd.path, {
      report: (message) => reportPhase(progressPath, pipeClient, message)
    });
    attachedByUs = discovery.attachedByUs;
    const diskIndex = discovery.diskIndex;

    if (fs.existsSync(cancelPath)) {
      writeResult(
        resultPath,
        pipeClient,
        { ...failureResult(config, start, 'Restore cancelled by user', warnings), cancelled: true }
      );
      return;
    }

    // Inject the discovered index and run the ordinary restore path.
    config.targetDiskIndex = diskIndex;
    reportPhase(progressPath, pipeClient, `Building restore plan for virtual disk (disk ${diskIndex}).`);

    const { RestoreEngine } = await import('../imaging/restore-engine');
    const { DiskEnumerator } = await import('../utils/disk-enumerator');
    const engine = new RestoreEngine(new DiskEnumerator());
    const job = await engine.buildJob(config);
    fs.writeFileSync(jobPath, JSON.stringify(job));

    const { runRestoreJob } = await import('./job-runner');
    await runRestoreJob(jobPath, resultPath, progressPath, cancelPath, nativeApi, pipeClient);
  } catch (error) {
    const message = errorMessage(error);
    logger.error(`VHD restore failed: ${message}`);
    fail(message);
  } finally {
    if (attachedByUs && vhdPath) {
      try {
        await detachWithRetries(vhdPath);
        logger.info(`Detached virtual disk ${vhdPath}`);
      } catch (detachError) {
        let finished = false;
        try {
          finished = (JSON.parse(fs.readFileSync(resultPath, 'utf-8')) as { ok?: boolean }).ok === true;
        } catch {
          /* no result written: treat as not finished */
        }
        const warning =
          `The restore ${finished ? 'finished' : 'did not finish'}, and ${vhdPath} could not be detached: ` +
          errorMessage(detachError);
        logger.warn(warning);
        appendResultWarning(resultPath, warning);
      }
    }
  }
}
