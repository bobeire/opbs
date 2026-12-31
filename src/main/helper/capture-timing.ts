/**
 * Capture-phase timing for backup field reports.
 *
 * The capture loop (main thread) and the frame writer run concurrently, so
 * adding every phase together used to overstate the total ("write 73%" while
 * the main loop was also busy) and clamping `other` to zero hid every stall
 * that was not inside a timed section. Keep the two scopes separate:
 *
 *  - main loop: read, crc, compress, encode, queue wait, other. These are
 *    sequential on the main thread, so they sum to the capture clock.
 *  - writer: write, parity. These run on the same event loop concurrently with
 *    the main loop, so they are reported as wall time without percentages.
 */

export type CaptureMainPhase = 'read' | 'crc' | 'compress' | 'encode' | 'queueWait';
export type CaptureWriterPhase = 'write' | 'parity';

export interface CaptureTimingSnapshot {
  clockMs: number;
  readMs: number;
  crcMs: number;
  compressMs: number;
  encodeMs: number;
  queueWaitMs: number;
  otherMs: number;
  writeMs: number;
  parityMs: number;
}

export interface CaptureSettings {
  compression: string;
  level: number;
  threads: number;
  readLanes: number;
  blockSize: number;
  parity: boolean;
}

export class CaptureTiming {
  private readonly startedAt: number;
  private readonly main: Record<CaptureMainPhase, number> = {
    read: 0,
    crc: 0,
    compress: 0,
    encode: 0,
    queueWait: 0
  };
  private readonly writer: Record<CaptureWriterPhase, number> = {
    write: 0,
    parity: 0
  };

  constructor(startedAt: number = performance.now()) {
    this.startedAt = startedAt;
  }

  /** Add time spent in a main-loop phase that was timed externally. */
  addMain(phase: CaptureMainPhase, ms: number): void {
    if (ms > 0) this.main[phase] += ms;
  }

  /** Add time spent in a concurrent writer phase. */
  addWriter(phase: CaptureWriterPhase, ms: number): void {
    if (ms > 0) this.writer[phase] += ms;
  }

  /** Time a synchronous or asynchronous main-loop section. */
  async timeMain<T>(phase: CaptureMainPhase, fn: () => Promise<T> | T): Promise<T> {
    const startedAt = performance.now();
    try {
      return await fn();
    } finally {
      this.addMain(phase, performance.now() - startedAt);
    }
  }

  /** Time a synchronous main-loop section. */
  timeMainSync<T>(phase: CaptureMainPhase, fn: () => T): T {
    const startedAt = performance.now();
    try {
      return fn();
    } finally {
      this.addMain(phase, performance.now() - startedAt);
    }
  }

  snapshot(now: number = performance.now()): CaptureTimingSnapshot {
    const clockMs = Math.max(0, now - this.startedAt);
    const marked =
      this.main.read + this.main.crc + this.main.compress + this.main.encode + this.main.queueWait;
    // Main-loop phases are sequential; anything left on the clock is loop
    // overhead, progress writes, drain/flush waits, or synchronous writer work
    // (parity XOR) blocking the event loop.
    const otherMs = Math.max(0, clockMs - marked);
    return {
      clockMs,
      readMs: this.main.read,
      crcMs: this.main.crc,
      compressMs: this.main.compress,
      encodeMs: this.main.encode,
      queueWaitMs: this.main.queueWait,
      otherMs,
      writeMs: this.writer.write,
      parityMs: this.writer.parity
    };
  }
}

const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)}s`;

function share(ms: number, clockMs: number): string {
  return `${((ms / Math.max(clockMs, 0.001)) * 100).toFixed(1)}%`;
}

export function formatCaptureSettings(settings: CaptureSettings): string {
  const level = settings.compression === 'none' ? 0 : settings.level;
  return (
    `Capture settings: compression=${settings.compression} level=${level} ` +
    `threads=${settings.threads} readLanes=${settings.readLanes} ` +
    `blockSize=${settings.blockSize} parity=${settings.parity ? 'on' : 'off'}`
  );
}

export function formatCaptureMainLoop(snapshot: CaptureTimingSnapshot): string {
  const clock = snapshot.clockMs;
  return (
    `Timing: capture main loop (${seconds(clock)}): ` +
    `read ${seconds(snapshot.readMs)} (${share(snapshot.readMs, clock)}), ` +
    `crc ${seconds(snapshot.crcMs)} (${share(snapshot.crcMs, clock)}), ` +
    `compress ${seconds(snapshot.compressMs)} (${share(snapshot.compressMs, clock)}), ` +
    `encode ${seconds(snapshot.encodeMs)} (${share(snapshot.encodeMs, clock)}), ` +
    `queue wait ${seconds(snapshot.queueWaitMs)} (${share(snapshot.queueWaitMs, clock)}), ` +
    `other ${seconds(snapshot.otherMs)} (${share(snapshot.otherMs, clock)})`
  );
}

export function formatCaptureWriter(snapshot: CaptureTimingSnapshot): string {
  return (
    `Timing: capture writer (concurrent with main loop): ` +
    `write ${seconds(snapshot.writeMs)}, parity ${seconds(snapshot.parityMs)}`
  );
}
