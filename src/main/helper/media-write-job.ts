import * as fs from 'fs';
import { readAndConsumeJob } from './job-file';
import type { PipeClient } from '../utils/pipe-ipc';
import {
  writeIsoToDevice,
  type LinuxMediaWriteProgress,
  type MediaWriteJob,
  type MediaWriteJobResult
} from '../utils/linux-media-write';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Elevated helper job: write an existing ISO to a USB disk device and verify
 * the written range. Runs as root under pkexec (Linux GUI) and reports
 * progress through the shared pipe / progress.json protocol.
 */
export async function runMediaWriteJob(
  jobPath: string,
  resultPath: string,
  progressPath: string,
  cancelPath: string,
  pipeClient?: PipeClient
): Promise<void> {
  const writeResult = (result: MediaWriteJobResult): void => {
    fs.writeFileSync(resultPath, JSON.stringify(result));
    pipeClient?.send({ type: 'result', ...result });
  };

  let job: MediaWriteJob;
  try {
    job = readAndConsumeJob<MediaWriteJob>(jobPath);
  } catch (error) {
    writeResult({ ok: false, error: `Could not read the media write job: ${errorMessage(error)}` });
    return;
  }

  const report = (progress: LinuxMediaWriteProgress): void => {
    try {
      fs.writeFileSync(progressPath, JSON.stringify(progress));
    } catch {
      /* progress reporting is best-effort */
    }
    pipeClient?.send({ type: 'progress', ...progress });
  };

  try {
    const result = await writeIsoToDevice({
      isoPath: job.isoPath,
      device: job.output,
      yesForUsb: job.yesForUsb === true,
      dataPartition: job.dataPartition === true,
      onProgress: report,
      isCancelled: () => fs.existsSync(cancelPath)
    });
    const out: MediaWriteJobResult = {
      ok: result.ok,
      output: result.output ?? job.output,
      isoPath: result.isoPath ?? job.isoPath,
      ...(result.sizeBytes !== undefined ? { sizeBytes: result.sizeBytes } : {}),
      ...(result.verified !== undefined ? { verified: result.verified } : {}),
      ...(result.dataPartition
        ? {
            dataPartition: true,
            dataPartitionDevice: result.dataPartitionDevice,
            dataPartitionSizeBytes: result.dataPartitionSizeBytes
          }
        : {}),
      ...(result.cancelled ? { cancelled: true } : {}),
      ...(result.error ? { error: result.error } : {})
    };
    writeResult(out);
  } catch (error) {
    writeResult({
      ok: false,
      output: job.output,
      isoPath: job.isoPath,
      error: errorMessage(error)
    });
  }
}
