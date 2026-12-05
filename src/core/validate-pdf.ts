import { ERROR_CODE } from '../shared/contract.js';
import { LIMITS, PDF_FILE_EXTENSION, PDF_MAGIC_BYTES } from '../shared/limits.js';
import { PdfValidationError } from './errors.js';

export interface PdfUploadValidationInput {
  readonly bytes: Uint8Array;
  readonly filename: string;
  readonly maxBytes?: number;
}

export function hasPdfSignature(bytes: Uint8Array): boolean {
  if (bytes.byteLength < PDF_MAGIC_BYTES.length) {
    return false;
  }
  return PDF_MAGIC_BYTES.every((expected, index) => bytes[index] === expected);
}

export function hasPdfExtension(filename: string): boolean {
  return filename.trim().toLowerCase().endsWith(PDF_FILE_EXTENSION);
}

export function validatePdfUpload(input: PdfUploadValidationInput): void {
  const maxBytes = input.maxBytes ?? LIMITS.MAX_FILE_BYTES;

  if (input.bytes.byteLength === 0) {
    throw new PdfValidationError(ERROR_CODE.EMPTY_FILE, 'The uploaded file is empty.');
  }

  if (input.bytes.byteLength > maxBytes) {
    throw new PdfValidationError(
      ERROR_CODE.FILE_TOO_LARGE,
      'The uploaded file exceeds the maximum allowed size.'
    );
  }

  if (!hasPdfExtension(input.filename) || !hasPdfSignature(input.bytes)) {
    throw new PdfValidationError(
      ERROR_CODE.UNSUPPORTED_FILE,
      'Only valid PDF documents (.pdf with a valid PDF header) are supported.'
    );
  }
}
