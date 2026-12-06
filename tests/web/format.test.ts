import { describe, expect, it } from 'vitest';

import { ERROR_CODE, PAGE_STATUS } from '../../src/shared/contract.js';
import { LIMITS } from '../../src/shared/limits.js';
import { formatBytes, formatCombinedText, sanitizeDownloadFilename } from '../../src/web/format.js';
import { validateClientFile } from '../../src/web/use-pdf-extraction.js';

describe('web format helpers', () => {
  it('sanitizes download filenames against path traversal and special characters', () => {
    expect(sanitizeDownloadFilename('Service Agreement 2026.pdf')).toBe(
      'Service-Agreement-2026.txt'
    );
    expect(sanitizeDownloadFilename('../../etc/passwd.PDF')).toBe('passwd.txt');
    expect(sanitizeDownloadFilename('C:\\fakepath\\Muster Vertrag (Entwurf).pdf')).toBe(
      'Muster-Vertrag-Entwurf.txt'
    );
    expect(sanitizeDownloadFilename('...')).toBe('extracted-text.txt');
    expect(sanitizeDownloadFilename('')).toBe('extracted-text.txt');
  });

  it('formats combined multi-page text with explicit page markers without fabricating text', () => {
    const combined = formatCombinedText([
      { pageNumber: 1, text: 'Clause 1 text', status: PAGE_STATUS.TEXT, charCount: 13 },
      { pageNumber: 2, text: '', status: PAGE_STATUS.SCANNED, charCount: 0 },
      { pageNumber: 3, text: 'Clause 3 text', status: PAGE_STATUS.TEXT, charCount: 13 },
    ]);

    expect(combined).toBe(
      '--- Page 1 ---\nClause 1 text\n\n--- Page 2 ---\n\n--- Page 3 ---\nClause 3 text'
    );
  });

  it('formats byte sizes cleanly', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2.0 KB');
    expect(formatBytes(10 * 1024 * 1024)).toBe('10.00 MB');
  });

  it('pre-validates empty, oversized, and non-.pdf files on the client before upload', () => {
    expect(validateClientFile({ name: 'empty.pdf', size: 0 })?.code).toBe(ERROR_CODE.EMPTY_FILE);
    expect(validateClientFile({ name: 'huge.pdf', size: LIMITS.MAX_FILE_BYTES + 1 })?.code).toBe(
      ERROR_CODE.FILE_TOO_LARGE
    );
    expect(validateClientFile({ name: 'image.png', size: 1024 })?.code).toBe(
      ERROR_CODE.UNSUPPORTED_FILE
    );
    expect(validateClientFile({ name: 'Contract.PDF', size: 1024 })).toBeUndefined();
  });
});
