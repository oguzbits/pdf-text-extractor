import type { ErrorCode } from '../shared/contract.js';

export class PdfDomainError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'PdfDomainError';
    this.code = code;
  }
}

export class PdfValidationError extends PdfDomainError {
  constructor(code: ErrorCode, message: string) {
    super(code, message);
    this.name = 'PdfValidationError';
  }
}

export class PdfExtractionError extends PdfDomainError {
  constructor(code: ErrorCode, message: string, options?: ErrorOptions) {
    super(code, message, options);
    this.name = 'PdfExtractionError';
  }
}
