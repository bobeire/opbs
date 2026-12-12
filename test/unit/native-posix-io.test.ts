import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { loadNative } from '../../src/main/utils/native-loader';

interface RawIo {
  readBlocks(devicePath: string, offset: bigint, length: bigint, lane?: number): Buffer;
  writeBlocks(devicePath: string, offset: bigint, data: Buffer): number;
  closeAllHandles(): void;
}

// The raw device layer is native; without a built addon there is nothing to test.
let native: RawIo | null = null;
try {
  native = loadNative<RawIo>();
} catch {
  native = null;
}

/**
 * The Linux backend opens devices as plain POSIX files, and the Windows one
 * reads any path too - so a regular file exercises the same code path a
 * /dev/sdX would, without touching a real disk.
 */
describe.skipIf(!native)('raw block I/O over a file', () => {
  let dir: string;
  let file: string;

  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-rawio-'));
    file = path.join(dir, 'disk.img');
    fs.writeFileSync(file, Buffer.alloc(64 * 1024));
  });

  afterAll(() => {
    native?.closeAllHandles();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('round-trips blocks through writeBlocks and readBlocks', () => {
    const data = Buffer.alloc(4096);
    for (let i = 0; i < data.length; i++) data[i] = (i * 7) & 0xff;

    expect(native!.writeBlocks(file, 8192n, data)).toBe(data.length);
    const back = native!.readBlocks(file, 8192n, 4096n, 0);
    expect(back.equals(data)).toBe(true);
  });

  it('reads only what exists at the end of a short file', () => {
    const short = path.join(dir, 'short.img');
    fs.writeFileSync(short, Buffer.from('abc'));
    const read = native!.readBlocks(short, 0n, 4096n, 0);
    expect(read.length).toBe(3);
  });
});
