import { Worker } from 'node:worker_threads';

import { z } from 'zod';

import { PdfDomainError } from '../core/errors.js';
import {
  ERROR_CODE,
  ErrorCodeSchema,
  type ExtractResponse,
  ExtractResponseSchema,
} from '../shared/contract.js';
import { LIMITS } from '../shared/limits.js';

export interface ExtractRunOptions {
  readonly maxPages?: number;
  readonly maxExtractedChars?: number;
  readonly maxImagePixels?: number;
  readonly timeoutMs?: number;
  readonly signal?: AbortSignal;
  readonly delayMs?: number;
}

export type ExtractPdfFn = (
  bytes: Uint8Array,
  options?: ExtractRunOptions
) => Promise<ExtractResponse>;

export interface WorkerRunnerConfig {
  readonly maxConcurrent?: number;
  readonly timeoutMs?: number;
  readonly maxOldGenMb?: number;
  readonly maxYoungGenMb?: number;
}

export interface WorkerExtractRunner {
  readonly extractPdf: ExtractPdfFn;
  shutdown(): Promise<void>;
}

const WorkerMessageSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), result: ExtractResponseSchema }),
  z.object({ ok: z.literal(false), code: ErrorCodeSchema, message: z.string() }),
]);

function resolveWorkerSpec(): { url: URL; execArgv: string[] } {
  const isTypeScriptRuntime = import.meta.url.endsWith('.ts');
  if (isTypeScriptRuntime) {
    return {
      url: new URL('./worker.ts', import.meta.url),
      execArgv: ['--import', 'tsx'],
    };
  }
  return {
    url: new URL('./worker.js', import.meta.url),
    execArgv: [],
  };
}

const WORKER_OOM_ERROR_CODE = 'ERR_WORKER_OUT_OF_MEMORY';

function isOutOfMemoryError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  const code = 'code' in error ? error.code : undefined;
  return code === WORKER_OOM_ERROR_CODE;
}

function mapWorkerExitError(error: unknown): PdfDomainError {
  if (isOutOfMemoryError(error)) {
    return new PdfDomainError(
      ERROR_CODE.PDF_RESOURCE_LIMIT,
      'The PDF exceeded processing memory limits.'
    );
  }
  return new PdfDomainError(
    ERROR_CODE.INTERNAL_ERROR,
    'An unexpected extraction worker error occurred.'
  );
}

interface WorkerExecutionContext {
  readonly worker: Worker;
  readonly timeoutMs: number;
  readonly signal?: AbortSignal;
}

function awaitWorkerResult(ctx: WorkerExecutionContext): Promise<ExtractResponse> {
  return new Promise((resolve, reject) => {
    let settled = false;

    const finish = (cb: () => void): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      ctx.signal?.removeEventListener('abort', onAbort);
      cb();
    };

    const onAbort = (): void => {
      finish(() => {
        void ctx.worker.terminate();
        reject(new PdfDomainError(ERROR_CODE.REQUEST_CANCELLED, 'Extraction was cancelled.'));
      });
    };

    const timer = setTimeout(() => {
      finish(() => {
        void ctx.worker.terminate();
        reject(
          new PdfDomainError(
            ERROR_CODE.EXTRACTION_TIMEOUT,
            'PDF text extraction timed out before completing.'
          )
        );
      });
    }, ctx.timeoutMs);

    ctx.signal?.addEventListener('abort', onAbort, { once: true });

    ctx.worker.once('message', (raw: unknown) => {
      finish(() => {
        const parsed = WorkerMessageSchema.safeParse(raw);
        if (!parsed.success) {
          reject(new PdfDomainError(ERROR_CODE.INTERNAL_ERROR, 'Invalid worker response.'));
          return;
        }
        if (parsed.data.ok) {
          resolve(parsed.data.result);
        } else {
          reject(new PdfDomainError(parsed.data.code, parsed.data.message));
        }
      });
    });

    ctx.worker.once('error', (error) => {
      finish(() => reject(mapWorkerExitError(error)));
    });

    ctx.worker.once('exit', (code) => {
      finish(() => {
        const message =
          code === 0
            ? 'Worker exited without producing a result.'
            : 'PDF extraction worker terminated unexpectedly.';
        reject(new PdfDomainError(ERROR_CODE.INTERNAL_ERROR, message));
      });
    });
  });
}

interface ResolvedWorkerConfig {
  readonly maxConcurrent: number;
  readonly defaultTimeoutMs: number;
  readonly maxOldGenMb: number;
  readonly maxYoungGenMb: number;
}

function spawnExtractionWorker(
  bytes: Uint8Array,
  options: ExtractRunOptions,
  config: ResolvedWorkerConfig
): Worker {
  const { url, execArgv } = resolveWorkerSpec();
  // Copy once so the caller's buffer stays intact, then transfer zero-copy into the worker thread.
  const transferableBytes = new Uint8Array(bytes);
  return new Worker(url, {
    execArgv,
    workerData: {
      bytes: transferableBytes,
      maxPages: options.maxPages ?? LIMITS.MAX_PAGES,
      maxExtractedChars: options.maxExtractedChars ?? LIMITS.MAX_EXTRACTED_CHARS,
      maxImagePixels: options.maxImagePixels ?? LIMITS.MAX_IMAGE_PIXELS,
      ...(options.delayMs !== undefined ? { delayMs: options.delayMs } : {}),
    },
    transferList: [transferableBytes.buffer],
    resourceLimits: {
      maxOldGenerationSizeMb: config.maxOldGenMb,
      maxYoungGenerationSizeMb: config.maxYoungGenMb,
    },
  });
}

export function createWorkerExtractRunner(config: WorkerRunnerConfig = {}): WorkerExtractRunner {
  const resolved: ResolvedWorkerConfig = {
    maxConcurrent: config.maxConcurrent ?? LIMITS.MAX_CONCURRENT_EXTRACTIONS,
    defaultTimeoutMs: config.timeoutMs ?? LIMITS.EXTRACTION_TIMEOUT_MS,
    maxOldGenMb: config.maxOldGenMb ?? LIMITS.WORKER_MAX_OLD_GEN_MB,
    maxYoungGenMb: config.maxYoungGenMb ?? LIMITS.WORKER_MAX_YOUNG_GEN_MB,
  };

  const activeWorkers = new Set<Worker>();

  const extractPdf: ExtractPdfFn = async (bytes, options = {}) => {
    if (options.signal?.aborted) {
      throw new PdfDomainError(ERROR_CODE.REQUEST_CANCELLED, 'Extraction was cancelled.');
    }

    if (activeWorkers.size >= resolved.maxConcurrent) {
      throw new PdfDomainError(
        ERROR_CODE.TOO_MANY_REQUESTS,
        'Too many PDF extractions are currently running. Please retry shortly.'
      );
    }

    const worker = spawnExtractionWorker(bytes, options, resolved);
    activeWorkers.add(worker);
    try {
      const execCtx: WorkerExecutionContext = {
        worker,
        timeoutMs: options.timeoutMs ?? resolved.defaultTimeoutMs,
        ...(options.signal !== undefined ? { signal: options.signal } : {}),
      };
      return await awaitWorkerResult(execCtx);
    } finally {
      activeWorkers.delete(worker);
      await worker.terminate();
    }
  };

  return {
    extractPdf,
    async shutdown(): Promise<void> {
      const workers = [...activeWorkers];
      activeWorkers.clear();
      await Promise.allSettled(workers.map((worker) => worker.terminate()));
    },
  };
}
