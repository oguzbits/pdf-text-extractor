import { z } from 'zod';

export const PAGE_STATUS = {
  TEXT: 'text',
  EMPTY: 'empty',
  SCANNED: 'scanned',
} as const;

export const DOCUMENT_STATUS = {
  TEXT: 'text',
  PARTIAL_SCAN: 'partial_scan',
  SCANNED: 'scanned',
  EMPTY: 'empty',
} as const;

export const ERROR_CODE = {
  INVALID_REQUEST: 'INVALID_REQUEST',
  FORBIDDEN_ORIGIN: 'FORBIDDEN_ORIGIN',
  EMPTY_FILE: 'EMPTY_FILE',
  UNSUPPORTED_FILE: 'UNSUPPORTED_FILE',
  FILE_TOO_LARGE: 'FILE_TOO_LARGE',
  PASSWORD_PROTECTED: 'PASSWORD_PROTECTED',
  CORRUPTED_PDF: 'CORRUPTED_PDF',
  TOO_MANY_PAGES: 'TOO_MANY_PAGES',
  CONTENT_TOO_LARGE: 'CONTENT_TOO_LARGE',
  PDF_RESOURCE_LIMIT: 'PDF_RESOURCE_LIMIT',
  EXTRACTION_TIMEOUT: 'EXTRACTION_TIMEOUT',
  REQUEST_CANCELLED: 'REQUEST_CANCELLED',
  TOO_MANY_REQUESTS: 'TOO_MANY_REQUESTS',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
} as const;

export const PageStatusSchema = z.enum([PAGE_STATUS.TEXT, PAGE_STATUS.EMPTY, PAGE_STATUS.SCANNED]);

export const DocumentStatusSchema = z.enum([
  DOCUMENT_STATUS.TEXT,
  DOCUMENT_STATUS.PARTIAL_SCAN,
  DOCUMENT_STATUS.SCANNED,
  DOCUMENT_STATUS.EMPTY,
]);

export const ErrorCodeSchema = z.enum([
  ERROR_CODE.INVALID_REQUEST,
  ERROR_CODE.FORBIDDEN_ORIGIN,
  ERROR_CODE.EMPTY_FILE,
  ERROR_CODE.UNSUPPORTED_FILE,
  ERROR_CODE.FILE_TOO_LARGE,
  ERROR_CODE.PASSWORD_PROTECTED,
  ERROR_CODE.CORRUPTED_PDF,
  ERROR_CODE.TOO_MANY_PAGES,
  ERROR_CODE.CONTENT_TOO_LARGE,
  ERROR_CODE.PDF_RESOURCE_LIMIT,
  ERROR_CODE.EXTRACTION_TIMEOUT,
  ERROR_CODE.REQUEST_CANCELLED,
  ERROR_CODE.TOO_MANY_REQUESTS,
  ERROR_CODE.INTERNAL_ERROR,
]);

export const ExtractedPageSchema = z.object({
  pageNumber: z.number().int().positive(),
  text: z.string(),
  status: PageStatusSchema,
  charCount: z.number().int().nonnegative(),
});

export const ExtractResponseSchema = z.object({
  totalPages: z.number().int().nonnegative(),
  totalChars: z.number().int().nonnegative(),
  documentStatus: DocumentStatusSchema,
  scannedPages: z.array(z.number().int().positive()),
  pages: z.array(ExtractedPageSchema),
});

export const ApiErrorSchema = z.object({
  code: ErrorCodeSchema,
  message: z.string().min(1),
  requestId: z.string().min(1),
});

export const HealthResponseSchema = z.object({
  status: z.literal('ok'),
});

export type PageStatus = z.infer<typeof PageStatusSchema>;
export type DocumentStatus = z.infer<typeof DocumentStatusSchema>;
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;
export type ExtractedPage = z.infer<typeof ExtractedPageSchema>;
export type ExtractResponse = z.infer<typeof ExtractResponseSchema>;
export type ApiError = z.infer<typeof ApiErrorSchema>;
export type HealthResponse = z.infer<typeof HealthResponseSchema>;
