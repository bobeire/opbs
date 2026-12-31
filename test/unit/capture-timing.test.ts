import { describe, it, expect } from 'vitest';
import {
  CaptureTiming,
  formatCaptureMainLoop,
  formatCaptureSettings,
  formatCaptureWriter
} from '../../src/main/helper/capture-timing';

describe('CaptureTiming', () => {
  it('separates sequential main-loop phases from the concurrent writer', () => {
    const timing = new CaptureTiming(0);
    timing.addMain('read', 400);
    timing.addMain('crc', 100);
    timing.addMain('compress', 200);
    timing.addMain('encode', 150);
    timing.addMain('queueWait', 50);
    timing.addWriter('write', 900);
    timing.addWriter('parity', 120);

    const snap = timing.snapshot(1000);
    expect(snap.clockMs).toBe(1000);
    expect(snap.readMs).toBe(400);
    expect(snap.crcMs).toBe(100);
    expect(snap.compressMs).toBe(200);
    expect(snap.encodeMs).toBe(150);
    expect(snap.queueWaitMs).toBe(50);
    expect(snap.otherMs).toBe(100);
    // Writer time is reported as-is; it overlaps the main loop and never
    // inflates the main-loop total.
    expect(snap.writeMs).toBe(900);
    expect(snap.parityMs).toBe(120);
  });

  it('never reports negative other time if the clock moved backwards', () => {
    const timing = new CaptureTiming(1000);
    timing.addMain('read', 100);
    const snap = timing.snapshot(900);
    expect(snap.clockMs).toBe(0);
    expect(snap.otherMs).toBe(0);
  });

  it('times async and sync sections and records time even when they throw', async () => {
    const timing = new CaptureTiming(0);
    await expect(
      timing.timeMain('read', async () => {
        await new Promise((resolve) => setTimeout(resolve, 10));
        throw new Error('read failed');
      })
    ).rejects.toThrow('read failed');
    expect(timing.snapshot().readMs).toBeGreaterThanOrEqual(5);

    expect(() =>
      timing.timeMainSync('crc', () => {
        throw new Error('crc failed');
      })
    ).toThrow('crc failed');
    expect(timing.snapshot().crcMs).toBeGreaterThanOrEqual(0);
  });
});

describe('capture timing formatting', () => {
  it('logs the settings that actually shaped the capture', () => {
    expect(
      formatCaptureSettings({
        compression: 'zstd',
        level: 3,
        threads: 4,
        readLanes: 1,
        blockSize: 1024 * 1024,
        parity: true
      })
    ).toBe(
      'Capture settings: compression=zstd level=3 threads=4 readLanes=1 blockSize=1048576 parity=on'
    );
    expect(
      formatCaptureSettings({
        compression: 'none',
        level: 9,
        threads: 1,
        readLanes: 2,
        blockSize: 65536,
        parity: false
      })
    ).toBe(
      'Capture settings: compression=none level=0 threads=1 readLanes=2 blockSize=65536 parity=off'
    );
  });

  it('formats main-loop phases with shares of the capture clock', () => {
    const snap: ReturnType<CaptureTiming['snapshot']> = {
      clockMs: 1000,
      readMs: 400,
      crcMs: 100,
      compressMs: 200,
      encodeMs: 150,
      queueWaitMs: 50,
      otherMs: 100,
      writeMs: 900,
      parityMs: 120
    };
    expect(formatCaptureMainLoop(snap)).toBe(
      'Timing: capture main loop (1.0s): read 0.4s (40.0%), crc 0.1s (10.0%), ' +
        'compress 0.2s (20.0%), encode 0.1s (15.0%), queue wait 0.1s (5.0%), other 0.1s (10.0%)'
    );
    expect(formatCaptureWriter(snap)).toBe(
      'Timing: capture writer (concurrent with main loop): write 0.9s, parity 0.1s'
    );
  });
});
