import { describe, it, expect, vi, afterEach } from 'vitest';
import * as os from 'os';
import { applyProcessPriority, isJobPriority, normalizeJobPriority } from '../../src/main/utils/process-priority';

const mocks = vi.hoisted(() => ({ setPriority: vi.fn() }));

// `os.setPriority` is a non-configurable property, so it cannot be spied on
// directly. Replace it for this module graph and keep everything else real.
vi.mock('os', async (importOriginal) => {
  const actual = await importOriginal<typeof import('os')>();
  return { ...actual, default: actual, setPriority: mocks.setPriority };
});

describe('job priority', () => {
  afterEach(() => {
    mocks.setPriority.mockReset();
  });

  it('accepts only the documented values', () => {
    expect(isJobPriority('normal')).toBe(true);
    expect(isJobPriority('below-normal')).toBe(true);
    expect(isJobPriority('idle')).toBe(true);
    expect(isJobPriority('high')).toBe(false);
    expect(isJobPriority(undefined)).toBe(false);
  });

  it('normalizes unknown or missing values to normal', () => {
    expect(normalizeJobPriority('below-normal')).toBe('below-normal');
    expect(normalizeJobPriority('idle')).toBe('idle');
    expect(normalizeJobPriority('turbo')).toBe('normal');
    expect(normalizeJobPriority(undefined)).toBe('normal');
  });

  it('maps each priority to the platform constant', () => {
    expect(applyProcessPriority('below-normal')).toBe('below-normal');
    expect(mocks.setPriority).toHaveBeenLastCalledWith(0, os.constants.priority.PRIORITY_BELOW_NORMAL);

    expect(applyProcessPriority('idle')).toBe('idle');
    expect(mocks.setPriority).toHaveBeenLastCalledWith(0, os.constants.priority.PRIORITY_LOW);

    expect(applyProcessPriority('normal')).toBe('normal');
    expect(mocks.setPriority).toHaveBeenLastCalledWith(0, os.constants.priority.PRIORITY_NORMAL);
  });

  it('leaves the job running when the OS refuses the change', () => {
    mocks.setPriority.mockImplementation(() => {
      throw new Error('access denied');
    });
    expect(() => applyProcessPriority('idle')).not.toThrow();
    expect(applyProcessPriority('idle')).toBe('idle');
  });
});
