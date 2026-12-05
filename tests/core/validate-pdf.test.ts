import { describe, expect, it } from 'vitest';

import { PdfValidationError } from '../../src/core/errors.js';
import { validatePdfUpload } from '../../src/core/validate-pdf.js';
import { ERROR_CODE } from '../../src/shared/contract.js';
import {
  createFakePdfBytes,
  createNormalSinglePagePdf,
  createOversizedPdfBytes,
} from '../fixtures/generate.js';

function expectValidationCode(fn: () => void, expectedCode: string): void {
  try {
    fn();
    expect.unreachable(`Expected PdfValidationError(${expectedCode})`);
  } catch (error) {
    expect(error).toBeInstanceOf(PdfValidationError);
    if (error instanceof PdfValidationError) {
      expect(error.code).toBe(expectedCode);
    }
  }
}

describe('validatePdfUpload', () => {
  it('accepts valid PDF bytes with .pdf extension (case-insensitive)', async () => {
    const bytes = await createNormalSinglePagePdf();
    expect(() => validatePdfUpload({ bytes, filename: 'contract.pdf' })).not.toThrow();
    expect(() => validatePdfUpload({ bytes, filename: 'CONTRACT.PDF' })).not.toThrow();
  });

  it('rejects empty 0-byte uploads', () => {
    expectValidationCode(
      () => validatePdfUpload({ bytes: new Uint8Array(0), filename: 'empty.pdf' }),
      ERROR_CODE.EMPTY_FILE
    );
  });

  it('rejects files exceeding maxBytes', () => {
    const oversized = createOversizedPdfBytes(512);
    expectValidationCode(
      () => validatePdfUpload({ bytes: oversized, filename: 'big.pdf', maxBytes: 256 }),
      ERROR_CODE.FILE_TOO_LARGE
    );
  });

  it('rejects spoofed .pdf extension with non-PDF magic bytes', () => {
    const fakeBytes = createFakePdfBytes();
    expectValidationCode(
      () => validatePdfUpload({ bytes: fakeBytes, filename: 'fake.pdf' }),
      ERROR_CODE.UNSUPPORTED_FILE
    );
  });

  it('rejects non-.pdf extension even when bytes start with %PDF-', async () => {
    const validBytes = await createNormalSinglePagePdf();
    expectValidationCode(
      () => validatePdfUpload({ bytes: validBytes, filename: 'notes.txt' }),
      ERROR_CODE.UNSUPPORTED_FILE
    );
  });

  it('rejects prepended polyglot bytes not starting with %PDF- at offset 0', async () => {
    const validBytes = await createNormalSinglePagePdf();
    const polyglot = new Uint8Array(validBytes.byteLength + 4);
    polyglot.set([0x89, 0x50, 0x4e, 0x47], 0);
    polyglot.set(validBytes, 4);
    expectValidationCode(
      () => validatePdfUpload({ bytes: polyglot, filename: 'polyglot.pdf' }),
      ERROR_CODE.UNSUPPORTED_FILE
    );
  });
});
