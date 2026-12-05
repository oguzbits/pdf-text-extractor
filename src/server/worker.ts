import { parentPort, workerData } from 'node:worker_threads';

import { z } from 'zod';

import { PdfDomainError } from '../core/errors.js';
import { extractPdfText } from '../core/extract-pdf.js';
import { ERROR_CODE, type ErrorCode, type ExtractResponse } from '../shared/contract.js';

const WorkerInputSchema = z.object({
  bytes: z.instanceof(Uint8Array),
  maxPages: z.number().int().positive(),
  maxExtractedChars: z.number().int().positive(),
  maxImagePixels: z.number().int().positive(),
  delayMs: z.number().int().nonnegative().optional(),
});

export type WorkerMessage =
  | { readonly ok: true; readonly result: ExtractResponse }
  | { readonly ok: false; readonly code: ErrorCode; readonly message: string };

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function runWorker(): Promise<void> {
  const port = parentPort;
  if (!port) {
    return;
  }

  try {
    const input = WorkerInputSchema.parse(workerData);
    if (input.delayMs !== undefined && input.delayMs > 0) {
      await delay(input.delayMs);
    }

    const result = await extractPdfText(input.bytes, {
      maxPages: input.maxPages,
      maxExtractedChars: input.maxExtractedChars,
      maxImagePixels: input.maxImagePixels,
    });

    const response: WorkerMessage = { ok: true, result };
    port.postMessage(response);
  } catch (error) {
    const response: WorkerMessage =
      error instanceof PdfDomainError
        ? { ok: false, code: error.code, message: error.message }
        : {
            ok: false,
            code: ERROR_CODE.INTERNAL_ERROR,
            message: 'An unexpected extraction failure occurred.',
          };
    port.postMessage(response);
  }
}

void runWorker();
