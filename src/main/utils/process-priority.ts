import * as os from 'os';
import { logger } from './logger';

/**
 * Opt-in process-wide CPU priority for disk jobs (backup, restore, clone,
 * drill). The default keeps the behaviour every earlier release had.
 *
 * Worker threads inherit the process priority, so one call covers compression,
 * CRC/hashing, encryption and every other helper-side CPU task — no per-thread
 * plumbing or native addon change is needed.
 */
export type JobPriority = 'normal' | 'below-normal' | 'idle';

const OS_PRIORITY: Record<JobPriority, number> = {
  normal: os.constants.priority.PRIORITY_NORMAL,
  'below-normal': os.constants.priority.PRIORITY_BELOW_NORMAL,
  idle: os.constants.priority.PRIORITY_LOW
};

/** Accept only the three known values; anything else means "normal". */
export function normalizeJobPriority(value: unknown): JobPriority {
  return value === 'below-normal' || value === 'idle' ? value : 'normal';
}

export function isJobPriority(value: unknown): value is JobPriority {
  return value === 'normal' || value === 'below-normal' || value === 'idle';
}

/**
 * Apply a job's CPU priority to the current process.
 *
 * Best-effort by design: if the OS refuses the change (a policy, a restricted
 * token, an unsupported platform) the job still runs at the priority it
 * inherited and only a warning is logged. Priority changes are also not
 * reverted afterwards — the helper/job process exits when the job finishes.
 */
export function applyProcessPriority(priority: unknown): JobPriority {
  const normalized = normalizeJobPriority(priority);
  try {
    os.setPriority(0, OS_PRIORITY[normalized]);
  } catch (error) {
    logger.warn(
      `Could not set job priority to ${normalized}: ${error instanceof Error ? error.message : String(error)}`
    );
  }
  return normalized;
}
