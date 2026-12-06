import crypto from 'node:crypto';

import { serveStatic } from '@hono/node-server/serve-static';
import { type Context, Hono, type Next } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { secureHeaders } from 'hono/secure-headers';

import { PdfValidationError } from '../core/errors.js';
import { validatePdfUpload } from '../core/validate-pdf.js';
import { ERROR_CODE } from '../shared/contract.js';
import { LIMITS } from '../shared/limits.js';
import { mapErrorToHttp } from './error-mapping.js';
import { createWorkerExtractRunner, type ExtractPdfFn } from './extract-runner.js';
import { createJsonLogger, type Logger } from './logger.js';

export interface ServerLimits {
  readonly maxFileBytes: number;
  readonly maxRequestBytes: number;
  readonly maxPages: number;
  readonly maxExtractedChars: number;
  readonly timeoutMs: number;
}

export interface AppDependencies {
  readonly extractPdf?: ExtractPdfFn;
  readonly logger?: Logger;
  readonly limits?: Partial<ServerLimits>;
  readonly staticRoot?: string;
}

type AppVariables = {
  requestId: string;
  startedAt: number;
};

type AppEnv = { Variables: AppVariables };

const REQUEST_ID_HEADER = 'X-Request-Id';
const UPLOAD_FIELD_NAME = 'file';
const FETCH_SITE_HEADER = 'sec-fetch-site';
const CROSS_SITE_VALUE = 'cross-site';

function rejectCrossSiteUpload(c: Context<AppEnv>, next: Next) {
  if (c.req.header(FETCH_SITE_HEADER)?.toLowerCase() === CROSS_SITE_VALUE) {
    throw new PdfValidationError(
      ERROR_CODE.FORBIDDEN_ORIGIN,
      'Cross-site PDF uploads are not allowed.'
    );
  }
  return next();
}

function resolveLimits(overrides: Partial<ServerLimits> = {}): ServerLimits {
  return {
    maxFileBytes: overrides.maxFileBytes ?? LIMITS.MAX_FILE_BYTES,
    maxRequestBytes: overrides.maxRequestBytes ?? LIMITS.MAX_REQUEST_BYTES,
    maxPages: overrides.maxPages ?? LIMITS.MAX_PAGES,
    maxExtractedChars: overrides.maxExtractedChars ?? LIMITS.MAX_EXTRACTED_CHARS,
    timeoutMs: overrides.timeoutMs ?? LIMITS.EXTRACTION_TIMEOUT_MS,
  };
}

async function readUploadedFile(request: Request): Promise<File> {
  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    throw new PdfValidationError(
      ERROR_CODE.INVALID_REQUEST,
      'Expected a multipart/form-data upload containing a PDF file.'
    );
  }

  const entry = formData.get(UPLOAD_FIELD_NAME);
  if (!(entry instanceof File)) {
    throw new PdfValidationError(
      ERROR_CODE.INVALID_REQUEST,
      `Missing "${UPLOAD_FIELD_NAME}" field in upload request.`
    );
  }

  return entry;
}

function createSecurityMiddleware() {
  return secureHeaders({
    contentSecurityPolicy: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'"],
      imgSrc: ["'self'", 'data:'],
      connectSrc: ["'self'"],
      fontSrc: ["'self'"],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"],
      baseUri: ["'self'"],
      formAction: ["'self'"],
    },
    xContentTypeOptions: 'nosniff',
    xFrameOptions: 'DENY',
    referrerPolicy: 'no-referrer',
  });
}

function createBodyLimitHandler(logger: Logger) {
  return (c: Context<AppEnv>) => {
    const requestId = c.get('requestId');
    logger.log({
      requestId,
      event: 'extract',
      status: 413,
      durationMs: performance.now() - c.get('startedAt'),
      errorCode: ERROR_CODE.FILE_TOO_LARGE,
    });
    c.header('Cache-Control', 'no-store');
    return c.json(
      {
        code: ERROR_CODE.FILE_TOO_LARGE,
        message: 'The uploaded file exceeds the maximum allowed size.',
        requestId,
      },
      413
    );
  };
}

function createExtractHandler(extractPdf: ExtractPdfFn, logger: Logger, limits: ServerLimits) {
  return async (c: Context<AppEnv>) => {
    c.header('Cache-Control', 'no-store');
    const file = await readUploadedFile(c.req.raw);

    if (file.size > limits.maxFileBytes) {
      throw new PdfValidationError(
        ERROR_CODE.FILE_TOO_LARGE,
        'The uploaded file exceeds the maximum allowed size.'
      );
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    validatePdfUpload({ bytes, filename: file.name, maxBytes: limits.maxFileBytes });

    const result = await extractPdf(bytes, {
      maxPages: limits.maxPages,
      maxExtractedChars: limits.maxExtractedChars,
      timeoutMs: limits.timeoutMs,
      signal: c.req.raw.signal,
    });

    logger.log({
      requestId: c.get('requestId'),
      event: 'extract',
      status: 200,
      durationMs: performance.now() - c.get('startedAt'),
      byteLength: bytes.byteLength,
      pageCount: result.totalPages,
    });

    return c.json(result, 200);
  };
}

export function createApp(deps: AppDependencies = {}): Hono<AppEnv> {
  const limits = resolveLimits(deps.limits);
  const logger = deps.logger ?? createJsonLogger();
  const extractPdf = deps.extractPdf ?? createWorkerExtractRunner().extractPdf;

  const app = new Hono<AppEnv>();

  app.use('*', createSecurityMiddleware());
  app.use('*', async (c, next) => {
    const requestId = crypto.randomUUID();
    c.set('requestId', requestId);
    c.set('startedAt', performance.now());
    c.header(REQUEST_ID_HEADER, requestId);
    await next();
  });

  app.get('/api/health', (c) => c.json({ status: 'ok' as const }));

  app.post(
    '/api/extract',
    rejectCrossSiteUpload,
    bodyLimit({ maxSize: limits.maxRequestBytes, onError: createBodyLimitHandler(logger) }),
    createExtractHandler(extractPdf, logger, limits)
  );

  if (deps.staticRoot !== undefined) {
    app.use('/*', serveStatic({ root: deps.staticRoot }));
    app.get('*', serveStatic({ root: deps.staticRoot, path: 'index.html' }));
  }

  app.onError((error, c) => {
    const requestId = c.get('requestId') ?? crypto.randomUUID();
    const startedAt = c.get('startedAt') ?? performance.now();
    const mapped = mapErrorToHttp(error, requestId);

    c.header(REQUEST_ID_HEADER, requestId);
    c.header('Cache-Control', 'no-store');
    if (mapped.headers !== undefined) {
      for (const [name, value] of Object.entries(mapped.headers)) {
        c.header(name, value);
      }
    }
    logger.log({
      requestId,
      event: 'extract',
      status: mapped.status,
      durationMs: performance.now() - startedAt,
      errorCode: mapped.body.code,
    });

    return c.json(mapped.body, mapped.status);
  });

  return app;
}
