import { describe, expect, it } from 'vitest';

import { PdfDomainError } from '../../src/core/errors.js';
import { extractPdfText } from '../../src/core/extract-pdf.js';
import { createApp } from '../../src/server/app.js';
import { createJsonLogger } from '../../src/server/logger.js';
import {
  ApiErrorSchema,
  DOCUMENT_STATUS,
  ERROR_CODE,
  ExtractResponseSchema,
  HealthResponseSchema,
} from '../../src/shared/contract.js';
import { LIMITS } from '../../src/shared/limits.js';
import {
  createCorruptedPdf,
  createEmptyBlankPdf,
  createFakePdfBytes,
  createGermanContractPdf,
  createHybridTextAndScanPdf,
  createMultiPagePdf,
  createNormalSinglePagePdf,
  createOcrInvisibleLayerPdf,
  createOversizedPdfBytes,
  createPasswordProtectedPdf,
  createScannedImageOnlyPdf,
} from '../fixtures/generate.js';

function createUploadRequest(
  bytes: Uint8Array,
  filename: string,
  mimeType = 'application/pdf'
): Request {
  const form = new FormData();
  const safeCopy = Uint8Array.from(bytes);
  form.append('file', new File([safeCopy], filename, { type: mimeType }));
  return new Request('http://localhost/api/extract', { method: 'POST', body: form });
}

function createTestHarness(overrides: Parameters<typeof createApp>[0] = {}) {
  const logLines: string[] = [];
  const logger = createJsonLogger((line) => {
    logLines.push(line);
  });
  const app = createApp({
    extractPdf: (bytes, opts) =>
      extractPdfText(bytes, {
        ...(opts?.maxPages !== undefined ? { maxPages: opts.maxPages } : {}),
        ...(opts?.maxExtractedChars !== undefined
          ? { maxExtractedChars: opts.maxExtractedChars }
          : {}),
      }),
    logger,
    ...overrides,
  });
  return { app, logLines };
}

describe('HTTP API integration', () => {
  it('returns ok on GET /api/health with security headers and X-Request-Id', async () => {
    const { app } = createTestHarness();
    const res = await app.request('http://localhost/api/health');

    expect(res.status).toBe(200);
    expect(HealthResponseSchema.parse(await res.json())).toEqual({ status: 'ok' });
    expect(res.headers.get('x-request-id')).toBeTruthy();
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('x-frame-options')).toBe('DENY');
    expect(res.headers.get('content-security-policy')).toContain("default-src 'self'");
    expect(res.headers.get('content-security-policy')).not.toContain('unsafe-eval');
  });

  it('extracts normal, multi-page, German, blank, scanned, hybrid, and OCR-layer PDFs', async () => {
    const { app } = createTestHarness();

    const cases = [
      {
        name: 'normal.pdf',
        bytes: await createNormalSinglePagePdf(),
        status: DOCUMENT_STATUS.TEXT,
        scanned: [] as number[],
      },
      {
        name: 'multi.pdf',
        bytes: await createMultiPagePdf(3),
        status: DOCUMENT_STATUS.TEXT,
        scanned: [] as number[],
      },
      {
        name: 'german.pdf',
        bytes: await createGermanContractPdf(),
        status: DOCUMENT_STATUS.TEXT,
        scanned: [] as number[],
      },
      {
        name: 'empty.pdf',
        bytes: await createEmptyBlankPdf(),
        status: DOCUMENT_STATUS.EMPTY,
        scanned: [] as number[],
      },
      {
        name: 'scan.pdf',
        bytes: await createScannedImageOnlyPdf(),
        status: DOCUMENT_STATUS.SCANNED,
        scanned: [1],
      },
      {
        name: 'hybrid.pdf',
        bytes: await createHybridTextAndScanPdf(),
        status: DOCUMENT_STATUS.PARTIAL_SCAN,
        scanned: [2],
      },
      {
        name: 'ocr.pdf',
        bytes: await createOcrInvisibleLayerPdf(),
        status: DOCUMENT_STATUS.TEXT,
        scanned: [] as number[],
      },
    ];

    for (const testCase of cases) {
      const res = await app.request(createUploadRequest(testCase.bytes, testCase.name));
      expect(res.status).toBe(200);
      expect(res.headers.get('cache-control')).toBe('no-store');
      const body = ExtractResponseSchema.parse(await res.json());
      expect(body.documentStatus).toBe(testCase.status);
      expect(body.scannedPages).toEqual(testCase.scanned);
    }
  });

  it('accepts a valid PDF uploaded with generic application/octet-stream MIME type', async () => {
    const { app } = createTestHarness();
    const bytes = await createNormalSinglePagePdf();

    const res = await app.request(
      createUploadRequest(bytes, 'valid.pdf', 'application/octet-stream')
    );
    expect(res.status).toBe(200);
    const body = ExtractResponseSchema.parse(await res.json());
    expect(body.pages[0]?.text).toContain('Synthetic Service Agreement');
  });

  it('rejects password-protected and corrupted PDFs with 422', async () => {
    const { app } = createTestHarness();

    const pwdRes = await app.request(
      createUploadRequest(await createPasswordProtectedPdf(), 'locked.pdf')
    );
    expect(pwdRes.status).toBe(422);
    expect(ApiErrorSchema.parse(await pwdRes.json()).code).toBe(ERROR_CODE.PASSWORD_PROTECTED);

    const corruptRes = await app.request(createUploadRequest(createCorruptedPdf(), 'broken.pdf'));
    expect(corruptRes.status).toBe(422);
    expect(ApiErrorSchema.parse(await corruptRes.json()).code).toBe(ERROR_CODE.CORRUPTED_PDF);
  });

  it('rejects spoofed .pdf and non-.pdf files with 415 UNSUPPORTED_FILE', async () => {
    const { app } = createTestHarness();

    const fakeRes = await app.request(createUploadRequest(createFakePdfBytes(), 'fake.pdf'));
    expect(fakeRes.status).toBe(415);
    expect(ApiErrorSchema.parse(await fakeRes.json()).code).toBe(ERROR_CODE.UNSUPPORTED_FILE);

    const txtRes = await app.request(
      createUploadRequest(await createNormalSinglePagePdf(), 'notes.txt', 'text/plain')
    );
    expect(txtRes.status).toBe(415);
    expect(ApiErrorSchema.parse(await txtRes.json()).code).toBe(ERROR_CODE.UNSUPPORTED_FILE);
  });

  it('rejects 0-byte uploads (400 EMPTY_FILE) and missing file fields (400 INVALID_REQUEST)', async () => {
    const { app } = createTestHarness();

    const emptyRes = await app.request(createUploadRequest(new Uint8Array(0), 'empty.pdf'));
    expect(emptyRes.status).toBe(400);
    expect(ApiErrorSchema.parse(await emptyRes.json()).code).toBe(ERROR_CODE.EMPTY_FILE);

    const missingFieldForm = new FormData();
    missingFieldForm.append('other', 'value');
    const missingRes = await app.request(
      new Request('http://localhost/api/extract', { method: 'POST', body: missingFieldForm })
    );
    expect(missingRes.status).toBe(400);
    expect(ApiErrorSchema.parse(await missingRes.json()).code).toBe(ERROR_CODE.INVALID_REQUEST);
  });

  it('rejects oversized uploads via streaming bodyLimit and file size guard with 413', async () => {
    const { app } = createTestHarness({
      limits: { maxFileBytes: 1_024, maxRequestBytes: 2_048 },
    });

    const overFileRes = await app.request(
      createUploadRequest(createOversizedPdfBytes(1_500), 'large.pdf')
    );
    expect(overFileRes.status).toBe(413);
    expect(ApiErrorSchema.parse(await overFileRes.json()).code).toBe(ERROR_CODE.FILE_TOO_LARGE);

    const overRequestRes = await app.request(
      createUploadRequest(createOversizedPdfBytes(4_096), 'huge.pdf')
    );
    expect(overRequestRes.status).toBe(413);
    expect(ApiErrorSchema.parse(await overRequestRes.json()).code).toBe(ERROR_CODE.FILE_TOO_LARGE);
  });

  it('enforces page limit (422), extracted char limit (422), timeout (408), and concurrency (429)', async () => {
    const { app: limitApp } = createTestHarness({
      limits: { maxPages: 2, maxExtractedChars: 40 },
    });

    const tooManyPagesRes = await limitApp.request(
      createUploadRequest(await createMultiPagePdf(3), 'three.pdf')
    );
    expect(tooManyPagesRes.status).toBe(422);
    expect(ApiErrorSchema.parse(await tooManyPagesRes.json()).code).toBe(ERROR_CODE.TOO_MANY_PAGES);

    const tooManyCharsRes = await limitApp.request(
      createUploadRequest(await createNormalSinglePagePdf(), 'single.pdf')
    );
    expect(tooManyCharsRes.status).toBe(422);
    expect(ApiErrorSchema.parse(await tooManyCharsRes.json()).code).toBe(
      ERROR_CODE.CONTENT_TOO_LARGE
    );

    const { app: timeoutApp } = createTestHarness({
      extractPdf: async () => {
        throw new PdfDomainError(ERROR_CODE.EXTRACTION_TIMEOUT, 'Timed out.');
      },
    });
    const timeoutRes = await timeoutApp.request(
      createUploadRequest(await createNormalSinglePagePdf(), 'slow.pdf')
    );
    expect(timeoutRes.status).toBe(408);
    expect(ApiErrorSchema.parse(await timeoutRes.json()).code).toBe(ERROR_CODE.EXTRACTION_TIMEOUT);

    const { app: cancelApp, logLines: cancelLogs } = createTestHarness({
      extractPdf: async () => {
        throw new PdfDomainError(ERROR_CODE.REQUEST_CANCELLED, 'Extraction was cancelled.');
      },
    });
    const cancelRes = await cancelApp.request(
      createUploadRequest(await createNormalSinglePagePdf(), 'cancelled.pdf')
    );
    expect(cancelRes.status).toBe(408);
    expect(ApiErrorSchema.parse(await cancelRes.json()).code).toBe(ERROR_CODE.REQUEST_CANCELLED);
    expect(cancelLogs.join('\n')).toContain(ERROR_CODE.REQUEST_CANCELLED);

    const { app: busyApp } = createTestHarness({
      extractPdf: async () => {
        throw new PdfDomainError(ERROR_CODE.TOO_MANY_REQUESTS, 'Busy.');
      },
    });
    const busyRes = await busyApp.request(
      createUploadRequest(await createNormalSinglePagePdf(), 'busy.pdf')
    );
    expect(busyRes.status).toBe(429);
    expect(busyRes.headers.get('retry-after')).toBe(String(LIMITS.RETRY_AFTER_SECONDS));
    expect(ApiErrorSchema.parse(await busyRes.json()).code).toBe(ERROR_CODE.TOO_MANY_REQUESTS);
  });

  it('rejects cross-site browser uploads (403 FORBIDDEN_ORIGIN) while allowing same-origin and API clients', async () => {
    const { app } = createTestHarness();
    const bytes = await createNormalSinglePagePdf();

    const makeWithFetchSite = (site?: string) => {
      const form = new FormData();
      form.append(
        'file',
        new File([Uint8Array.from(bytes)], 'doc.pdf', { type: 'application/pdf' })
      );
      return new Request('http://localhost/api/extract', {
        method: 'POST',
        body: form,
        ...(site !== undefined ? { headers: { 'Sec-Fetch-Site': site } } : {}),
      });
    };

    const crossSiteRes = await app.request(makeWithFetchSite('cross-site'));
    expect(crossSiteRes.status).toBe(403);
    expect(ApiErrorSchema.parse(await crossSiteRes.json()).code).toBe(ERROR_CODE.FORBIDDEN_ORIGIN);

    const sameOriginRes = await app.request(makeWithFetchSite('same-origin'));
    expect(sameOriginRes.status).toBe(200);

    const directApiRes = await app.request(makeWithFetchSite());
    expect(directApiRes.status).toBe(200);
  });

  it('never leaks filenames, extracted text, or raw error messages in logs or 500 responses', async () => {
    const secretFilename = 'Arbeitsvertrag_Max_Mustermann_CONFIDENTIAL.pdf';
    const rawSecretError = 'SECRET_INTERNAL_PARSER_SNIPPET_9911';

    const { app: okApp, logLines: okLogs } = createTestHarness();
    const okRes = await okApp.request(
      createUploadRequest(await createNormalSinglePagePdf(), secretFilename)
    );
    expect(okRes.status).toBe(200);

    const { app: failApp, logLines: failLogs } = createTestHarness({
      extractPdf: async () => {
        throw new Error(rawSecretError);
      },
    });
    const failRes = await failApp.request(
      createUploadRequest(await createNormalSinglePagePdf(), secretFilename)
    );
    expect(failRes.status).toBe(500);
    const failBody = ApiErrorSchema.parse(await failRes.json());
    expect(failBody.code).toBe(ERROR_CODE.INTERNAL_ERROR);
    expect(failBody.message).not.toContain(rawSecretError);

    const allLogs = [...okLogs, ...failLogs].join('\n');
    expect(allLogs.length).toBeGreaterThan(0);
    expect(allLogs).not.toContain(secretFilename);
    expect(allLogs).not.toContain('Mustermann');
    expect(allLogs).not.toContain('Synthetic Service Agreement');
    expect(allLogs).not.toContain(rawSecretError);
  });
});
