import type { ContentfulStatusCode } from 'hono/utils/http-status';

import { PdfDomainError } from '../core/errors.js';
import { type ApiError, ERROR_CODE, type ErrorCode } from '../shared/contract.js';
import { LIMITS } from '../shared/limits.js';

export interface MappedHttpError {
  readonly status: ContentfulStatusCode;
  readonly body: ApiError;
  readonly headers?: Readonly<Record<string, string>>;
}

const ERROR_STATUS_MAP: Record<ErrorCode, ContentfulStatusCode> = {
  [ERROR_CODE.INVALID_REQUEST]: 400,
  [ERROR_CODE.EMPTY_FILE]: 400,
  [ERROR_CODE.FORBIDDEN_ORIGIN]: 403,
  [ERROR_CODE.EXTRACTION_TIMEOUT]: 408,
  [ERROR_CODE.REQUEST_CANCELLED]: 408,
  [ERROR_CODE.FILE_TOO_LARGE]: 413,
  [ERROR_CODE.UNSUPPORTED_FILE]: 415,
  [ERROR_CODE.PASSWORD_PROTECTED]: 422,
  [ERROR_CODE.CORRUPTED_PDF]: 422,
  [ERROR_CODE.TOO_MANY_PAGES]: 422,
  [ERROR_CODE.CONTENT_TOO_LARGE]: 422,
  [ERROR_CODE.PDF_RESOURCE_LIMIT]: 422,
  [ERROR_CODE.TOO_MANY_REQUESTS]: 429,
  [ERROR_CODE.INTERNAL_ERROR]: 500,
};

export function mapErrorToHttp(error: unknown, requestId: string): MappedHttpError {
  if (error instanceof PdfDomainError) {
    const status = ERROR_STATUS_MAP[error.code];
    const message =
      error.code === ERROR_CODE.INTERNAL_ERROR
        ? 'An unexpected internal error occurred.'
        : error.message;
    const headers =
      error.code === ERROR_CODE.TOO_MANY_REQUESTS
        ? { 'Retry-After': String(LIMITS.RETRY_AFTER_SECONDS) }
        : undefined;
    return {
      status,
      body: { code: error.code, message, requestId },
      ...(headers !== undefined ? { headers } : {}),
    };
  }

  return {
    status: 500,
    body: {
      code: ERROR_CODE.INTERNAL_ERROR,
      message: 'An unexpected internal error occurred.',
      requestId,
    },
  };
}
