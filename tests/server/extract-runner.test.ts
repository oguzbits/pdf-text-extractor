import { afterEach, describe, expect, it } from 'vitest';

import { PdfDomainError } from '../../src/core/errors.js';
import {
  createWorkerExtractRunner,
  type WorkerExtractRunner,
} from '../../src/server/extract-runner.js';
import { DOCUMENT_STATUS, ERROR_CODE, ExtractResponseSchema } from '../../src/shared/contract.js';
import { createNormalSinglePagePdf, createPasswordProtectedPdf } from '../fixtures/generate.js';

const runners: WorkerExtractRunner[] = [];

function trackRunner(runner: WorkerExtractRunner): WorkerExtractRunner {
  runners.push(runner);
  return runner;
}

afterEach(async () => {
  await Promise.all(runners.splice(0).map((r) => r.shutdown()));
});

describe('worker extract runner', () => {
  it('extracts PDF text inside an isolated worker thread without detaching caller bytes', async () => {
    const runner = trackRunner(createWorkerExtractRunner());
    const bytes = await createNormalSinglePagePdf();
    const originalLength = bytes.byteLength;

    const result = ExtractResponseSchema.parse(await runner.extractPdf(bytes));
    expect(result.documentStatus).toBe(DOCUMENT_STATUS.TEXT);
    expect(result.pages[0]?.text).toContain('Synthetic Service Agreement');
    expect(bytes.byteLength).toBe(originalLength);
  });

  it('propagates domain error codes from the worker without leaking raw parser internals', async () => {
    const runner = trackRunner(createWorkerExtractRunner());
    const bytes = await createPasswordProtectedPdf();

    await expect(runner.extractPdf(bytes)).rejects.toMatchObject({
      code: ERROR_CODE.PASSWORD_PROTECTED,
    });
  });

  it('terminates the worker on hard timeout and releases the concurrency slot', async () => {
    const runner = trackRunner(createWorkerExtractRunner({ maxConcurrent: 1, timeoutMs: 200 }));
    const bytes = await createNormalSinglePagePdf();

    await expect(runner.extractPdf(bytes, { delayMs: 4_000, timeoutMs: 250 })).rejects.toSatisfy(
      (err: unknown) => err instanceof PdfDomainError && err.code === ERROR_CODE.EXTRACTION_TIMEOUT
    );

    // Slot must be released after timeout termination.
    const recovered = ExtractResponseSchema.parse(
      await runner.extractPdf(bytes, { timeoutMs: 5_000 })
    );
    expect(recovered.totalPages).toBe(1);
  });

  it('rejects excess concurrent extractions with TOO_MANY_REQUESTS', async () => {
    const runner = trackRunner(createWorkerExtractRunner({ maxConcurrent: 1, timeoutMs: 5_000 }));
    const bytes = await createNormalSinglePagePdf();

    const first = runner.extractPdf(bytes, { delayMs: 600 });
    await expect(runner.extractPdf(bytes)).rejects.toSatisfy(
      (err: unknown) => err instanceof PdfDomainError && err.code === ERROR_CODE.TOO_MANY_REQUESTS
    );

    const firstResult = ExtractResponseSchema.parse(await first);
    expect(firstResult.totalPages).toBe(1);
  });

  it('terminates the worker immediately with REQUEST_CANCELLED when AbortSignal fires', async () => {
    const runner = trackRunner(createWorkerExtractRunner({ timeoutMs: 5_000 }));
    const bytes = await createNormalSinglePagePdf();
    const controller = new AbortController();

    const pending = runner.extractPdf(bytes, { delayMs: 4_000, signal: controller.signal });
    setTimeout(() => controller.abort(), 150);

    await expect(pending).rejects.toSatisfy(
      (err: unknown) => err instanceof PdfDomainError && err.code === ERROR_CODE.REQUEST_CANCELLED
    );
  });
});
