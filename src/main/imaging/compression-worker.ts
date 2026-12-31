import { parentPort, workerData } from 'worker_threads';
import * as zlib from 'zlib';
import { crc32 } from './crc32';

// Load native zstd from the addon (passed by the main process).
// Falls back to zstdify (JS) if the native addon is unavailable.
let nativeCompress: ((data: Uint8Array, level?: number) => Buffer) | null = null;
let nativeDecompress: ((data: Uint8Array) => Buffer) | null = null;
let fzstdDecompress: ((data: Uint8Array) => Uint8Array) | null = null;

const addonPath = (workerData as { addonPath?: string } | null)?.addonPath;
let addonError: string | undefined;
if (addonPath) {
  try {
    // Lazy require: the native addon path is only known at runtime (workerData),
    // so it cannot be a static import.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const addon = require(addonPath);
    if (addon.zstdCompress) nativeCompress = addon.zstdCompress;
    if (addon.zstdDecompress) nativeDecompress = addon.zstdDecompress;
  } catch (err) {
    // Report why the native codec was not loaded. This used to be silent,
    // which made a JS zstdify fallback indistinguishable from native zstd in
    // field logs even though it is far slower.
    addonError = err instanceof Error ? err.message : String(err);
  }
}

// Always load fzstd for decompression fallback.
try {
  // Lazy require: optional fallback codec; the worker must start even when it
  // is unavailable (the error surfaces only if a decompress needs it).
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  fzstdDecompress = require('fzstd').decompress;
} catch {
  /* will error at runtime if needed */
}

// One-time startup report so the parent can log which codec is actually in
// use. It carries no `seq` and is never treated as a compression result.
parentPort?.postMessage({
  type: 'codec-status',
  addonPath: addonPath ?? null,
  nativeAddonLoaded: Boolean(nativeCompress || nativeDecompress),
  zstdCompress: Boolean(nativeCompress),
  zstdDecompress: Boolean(nativeDecompress),
  fzstdDecompress: Boolean(fzstdDecompress),
  ...(addonError ? { error: addonError } : {})
});

/** Zero-copy Buffer view over a transferred Uint8Array. */
function view(data: Uint8Array): Buffer {
  return Buffer.isBuffer(data) ? data : Buffer.from(data.buffer, data.byteOffset, data.byteLength);
}

function compress(data: Buffer, level: number, codec: string): Buffer {
  if (codec === 'zstd') {
    if (nativeCompress) {
      // The native binding returns a Buffer already; copying it here only
      // created an extra full-block copy before the transfer copy below.
      const out = nativeCompress(data, level);
      return Buffer.isBuffer(out) ? out : view(out);
    }
    // JS fallback: zstdify with level fallback for known FSE bugs.
    // Lazy require: zstdify is the JS fallback, loaded only when the native
    // addon is missing, so the worker keeps running without it.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const zstdify = require('zstdify');
    try {
      return Buffer.from(zstdify.compress(data, { level }));
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      for (const fb of [1, 4, 6]) {
        if (fb === level) continue;
        try { return Buffer.from(zstdify.compress(data, { level: fb })); } catch { /* try next */ }
      }
      throw new Error('zstdify compress failed at all levels: ' + msg, { cause: e });
    }
  }
  // deflate
  return zlib.deflateRawSync(data, { level });
}

function decompress(data: Buffer, codec: string): Buffer {
  if (codec === 'zstd') {
    if (nativeDecompress) {
      const out = nativeDecompress(data);
      return Buffer.isBuffer(out) ? out : view(out);
    }
    if (fzstdDecompress) {
      return Buffer.from(fzstdDecompress(data));
    }
    throw new Error('No zstd decompressor available');
  }
  return zlib.inflateRawSync(data);
}

interface WorkerRequest {
  seq: number;
  data: Uint8Array;
  op: 'compress' | 'decompress';
  codec: string;
  level: number;
  /** Compute CRC32 of the input (and output for compress) in the worker. */
  withCrc?: boolean;
  /** Raw CRC already computed on the main thread (incremental skip path). */
  rawCrc?: number;
}

parentPort?.on('message', (msg: WorkerRequest | 'term') => {
  if (msg === 'term') { parentPort?.postMessage('bye'); return; }
  try {
    const input = view(msg.data);
    const out = msg.op === 'decompress'
      ? decompress(input, msg.codec)
      : compress(input, msg.level, msg.codec);
    let rawCrc: number | undefined;
    let compCrc: number | undefined;
    if (msg.withCrc && msg.op === 'compress') {
      rawCrc = msg.rawCrc ?? crc32(input);
      compCrc = crc32(out);
    }
    // Transfer the buffer to the parent (zero-copy). Allocating an unpooled
    // Buffer guarantees a detachable ArrayBuffer (pooled small Buffers share
    // one, and native codec results are external/non-detachable).
    const transferable = Buffer.allocUnsafeSlow(out.length);
    out.copy(transferable, 0);
    parentPort?.postMessage(
      { seq: msg.seq, ok: true, data: transferable, rawCrc, compCrc },
      [transferable.buffer]
    );
  } catch (err) {
    parentPort?.postMessage({
      seq: msg.seq,
      ok: false,
      error: err instanceof Error ? err.message : String(err)
    });
  }
});
