import { Worker } from 'worker_threads';
import * as fs from 'fs';
import * as path from 'path';
import type { CompressionType } from './image-format';
import { logger } from '../utils/logger';

interface PoolResult {
  data: Buffer;
  rawCrc?: number;
  compCrc?: number;
}

/** Compressed block plus the CRCs the frame header needs. */
export interface CompressedBlock {
  data: Buffer;
  rawCrc: number;
  compCrc: number;
}

interface PendingOp {
  seq: number;
  resolve: (r: PoolResult) => void;
  reject: (e: Error) => void;
  done: boolean;
  withCrc: boolean;
  result?: Buffer;
  rawCrc?: number;
  compCrc?: number;
  error?: Error;
}

type PoolOp = 'compress' | 'decompress';

interface WorkerResultMessage {
  seq: number;
  ok: boolean;
  data?: Uint8Array | Buffer;
  error?: string;
  rawCrc?: number;
  compCrc?: number;
}

interface CodecStatusMessage {
  type: 'codec-status';
  addonPath: string | null;
  nativeAddonLoaded: boolean;
  zstdCompress: boolean;
  zstdDecompress: boolean;
  fzstdDecompress: boolean;
  error?: string;
}

type PoolWorkerMessage = WorkerResultMessage | CodecStatusMessage;

/**
 * Resolve the path to the native addon (opbs_native.node).
 * In packaged builds the addon is unpacked from ASAR; in dev it lives in
 * src/native/build/Release.
 */
function resolveAddonPath(): string | undefined {
  // Packaged: resources/app.asar.unpack/src/native/build/Release/opbs_native.node
  const unpacked = path.resolve(__dirname, '../../src/native/build/Release/opbs_native.node');
  if (fs.existsSync(unpacked)) return unpacked;
  // Dev: src/native/build/Release/opbs_native.node
  const dev = path.resolve(__dirname, '../../../src/native/build/Release/opbs_native.node');
  if (fs.existsSync(dev)) return dev;
  return undefined;
}

/**
 * Resolve the path to the compiled worker file.
 */
function resolveWorkerPath(): string {
  // In production, the compiled worker lives next to this file in dist/.
  // In dev/test, fall back to the dist output so vitest can find it.
  const candidate = path.resolve(__dirname, 'compression-worker.js');
  if (fs.existsSync(candidate)) return candidate;
  // Fallback: look in the dist directory (for test environments where __dirname
  // points to the source tree).
  const distCandidate = path.resolve(__dirname, '../../../dist/imaging/compression-worker.js');
  if (fs.existsSync(distCandidate)) return distCandidate;
  return candidate; // let it fail with a clear error
}

/**
 * Multithreaded block (de)compressor using `worker_threads`.
 *
 * Workers load the native C++ zstd codec (opbs_native.node) for 10-100x faster
 * compression/decompression than the pure-JS zstdify/fzstd fallbacks.
 *
 * Data is transferred (not copied) to workers via postMessage transfer lists,
 * eliminating the structured-clone buffer copy overhead.
 *
 * The pool resolves results in submission order regardless of which worker
 * finishes first, so the caller can append frames / write blocks sequentially
 * without reordering.
 */
export class CompressionPool {
  readonly threads: number;
  private workers: Worker[] = [];
  private cursor = 0;
  private nextSeq = 0;
  private nextResolve = 0;
  private inFlight = 0;
  private readonly pending = new Map<number, PendingOp>();
  private readonly queue: {
    data: Uint8Array;
    seq: number;
    op: PoolOp;
    withCrc: boolean;
    rawCrc?: number;
  }[] = [];
  private stopped = false;
  private readonly addonPath: string | undefined;
  private readonly workerPath: string;
  private codecStatusLogged = false;

  constructor(
    threads: number,
    private readonly level: number,
    private readonly codec: CompressionType
  ) {
    this.threads = Math.max(1, Math.floor(threads));
    this.addonPath = resolveAddonPath();
    this.workerPath = resolveWorkerPath();
  }

  compress(raw: Uint8Array): Promise<Buffer> {
    return this.submit(raw, 'compress', false).then((r) => r.data);
  }

  /**
   * Compress and compute CRC32 of both the raw block and the compressed result
   * in the worker thread, so the capture loop no longer hashes on its own
   * thread. `rawCrc` can be supplied when the caller already computed it (the
   * incremental skip path).
   */
  compressWithCrc(raw: Uint8Array, rawCrc?: number): Promise<CompressedBlock> {
    return this.submit(raw, 'compress', true, rawCrc).then((r) => ({
      data: r.data,
      rawCrc: r.rawCrc ?? rawCrc ?? 0,
      compCrc: r.compCrc ?? 0
    }));
  }

  decompress(compressed: Uint8Array): Promise<Buffer> {
    return this.submit(compressed, 'decompress', false).then((r) => r.data);
  }

  private submit(
    data: Uint8Array,
    op: PoolOp,
    withCrc: boolean,
    rawCrc?: number
  ): Promise<PoolResult> {
    if (this.stopped) {
      throw new Error('CompressionPool already stopped');
    }
    return new Promise<PoolResult>((resolve, reject) => {
      const seq = this.nextSeq++;
      const pending: PendingOp = { seq, resolve, reject, done: false, withCrc };
      this.pending.set(seq, pending);
      // The caller must not modify `data` until the promise settles. The single
      // copy into a detachable transferable buffer happens in pump() when the
      // job is actually dispatched, instead of copying here and again there.
      this.queue.push({ data, seq, op, withCrc, rawCrc });
      this.pump();
    });
  }

  private getWorker(): Worker {
    if (this.workers.length < this.threads && this.cursor >= this.workers.length) {
      const worker = new Worker(this.workerPath, {
        workerData: { addonPath: this.addonPath }
      });
      worker.on('message', (msg: PoolWorkerMessage | string) => {
        // Workers also send a 'bye' after a termination request. Neither that
        // nor the one-time codec report is a pending compression result.
        if (typeof msg === 'string') return;
        if ('type' in msg) {
          if (msg.type === 'codec-status') this.onCodecStatus(msg);
          return;
        }
        this.onResult(msg.seq, msg.ok, msg.data, msg.error, msg.rawCrc, msg.compCrc);
      });
      worker.on('error', (err) => this.onWorkerError(err));
      worker.on('exit', (code) => {
        if (code !== 0) {
          this.onWorkerError(new Error(`Compression worker exited with code ${code}`));
        }
      });
      worker.unref();
      this.workers.push(worker);
    }
    const worker = this.workers[this.cursor % this.workers.length];
    this.cursor++;
    return worker;
  }

  private pump(): void {
    while (this.queue.length > 0 && this.inFlight < this.threads) {
      const job = this.queue.shift()!;
      const worker = this.getWorker();
      this.inFlight++;
      // Transfer the buffer to the worker (zero-copy). The raw block data may
      // have a shared/pooled ArrayBuffer (e.g. from fs.readSync or native reads)
      // or be a transferred view itself, so copy once into an unpooled
      // detachable buffer. The worker does the same once on the way back, and
      // the parent wraps the received ArrayBuffer in a Buffer view.
      const source = Buffer.isBuffer(job.data)
        ? job.data
        : Buffer.from(job.data.buffer, job.data.byteOffset, job.data.byteLength);
      const transferable = Buffer.allocUnsafeSlow(source.length);
      source.copy(transferable, 0);
      worker.postMessage(
        {
          seq: job.seq,
          data: transferable,
          op: job.op,
          codec: this.codec,
          level: this.level,
          withCrc: job.withCrc,
          ...(job.rawCrc !== undefined ? { rawCrc: job.rawCrc } : {})
        },
        [transferable.buffer]
      );
    }
    this.refreshKeepalive();
  }

  /**
   * Keep the event loop alive while operations are pending. Workers are
   * created unref()'d so an idle pool never holds a process open — but while
   * a job is in flight the process must stay alive until the result is
   * delivered. Without this, a plain-node CLI (WinPE / elevated helper)
   * awaiting a pool result has an empty event loop and Node exits with code 0
   * mid-job: no exception, no result file, image truncated at the drain
   * window, and the caller still sees exit=0. Electron runs never hit this
   * because the app itself keeps the loop alive.
   */
  private refreshKeepalive(): void {
    const active = this.pending.size > 0;
    for (const worker of this.workers) {
      if (active) {
        worker.ref();
      } else {
        worker.unref();
      }
    }
  }

  private onCodecStatus(status: CodecStatusMessage): void {
    // Every worker reports once at startup. One line per pool is enough to
    // identify a silent JS fallback without flooding a multi-worker log.
    if (this.codecStatusLogged) return;
    this.codecStatusLogged = true;
    const parts = [
      `requested=${this.codec}`,
      `nativeAddon=${status.nativeAddonLoaded ? 'loaded' : 'unavailable'}`,
      `zstdCompress=${status.zstdCompress ? 'yes' : 'no'}`,
      `zstdDecompress=${status.zstdDecompress ? 'yes' : 'no'}`,
      `fzstdDecompress=${status.fzstdDecompress ? 'yes' : 'no'}`,
      `addonPath=${status.addonPath ?? 'none'}`
    ];
    if (status.error) parts.push(`error=${status.error}`);
    logger.info(`Codec status: ${parts.join(', ')}`);
  }

  private onResult(
    seq: number,
    ok: boolean,
    data?: Uint8Array | Buffer,
    error?: string,
    rawCrc?: number,
    compCrc?: number
  ): void {
    const op = this.pending.get(seq);
    if (!op) return;
    this.inFlight = Math.max(0, this.inFlight - 1);
    op.done = true;
    if (ok && data) {
      // Wrap the transferred ArrayBuffer as a Buffer without copying: Node
      // delivers a transferred Buffer as a Uint8Array view.
      op.result = Buffer.isBuffer(data)
        ? data
        : Buffer.from(data.buffer, data.byteOffset, data.byteLength);
      op.rawCrc = rawCrc;
      op.compCrc = compCrc;
      if (op.withCrc && (typeof rawCrc !== 'number' || typeof compCrc !== 'number')) {
        op.error = new Error('Compression worker returned no CRC values');
      }
    } else {
      op.error = new Error(error ?? 'Compression worker failed');
    }
    this.settle();
    this.pump();
  }

  private onWorkerError(err: Error): void {
    this.inFlight = 0;
    for (const op of this.pending.values()) {
      if (!op.done) {
        op.error = err;
        op.done = true;
      }
    }
    this.settle();
  }

  private settle(): void {
    try {
      while (true) {
        const op = this.pending.get(this.nextResolve);
        if (!op) return;
        if (!op.done) return;
        if (op.error) {
          op.reject(op.error);
        } else {
          op.resolve({ data: op.result!, rawCrc: op.rawCrc, compCrc: op.compCrc });
        }
        this.pending.delete(this.nextResolve);
        this.nextResolve++;
      }
    } finally {
      this.refreshKeepalive();
    }
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    this.queue.length = 0;
    for (const worker of this.workers) {
      try { worker.postMessage('term'); } catch { /* already terminating */ }
      try { worker.terminate(); } catch { /* already terminated */ }
    }
    this.workers = [];
    for (const op of this.pending.values()) {
      op.reject(new Error('CompressionPool stopped'));
    }
    this.pending.clear();
  }
}
