import { describe, expect, it } from 'vitest';

import { classifyDocument, classifyPage } from '../../src/core/classify-page.js';
import { DOCUMENT_STATUS, PAGE_STATUS } from '../../src/shared/contract.js';

describe('classifyPage', () => {
  it('classifies pages with sufficient text as text', () => {
    expect(classifyPage('This page has more than twenty non-whitespace characters.')).toBe(
      PAGE_STATUS.TEXT
    );
  });

  it('classifies low-text pages with high image coverage as scanned', () => {
    expect(classifyPage('', { imageCount: 1, imageCoverage: 0.95 })).toBe(PAGE_STATUS.SCANNED);
    expect(classifyPage('Page 1', { imageCount: 1, imageCoverage: 0.8 })).toBe(PAGE_STATUS.SCANNED);
  });

  it('classifies blank pages with zero text and zero images as empty', () => {
    expect(classifyPage('', { imageCount: 0, imageCoverage: 0 })).toBe(PAGE_STATUS.EMPTY);
  });

  it('classifies short digital-only pages without scan images as text', () => {
    expect(classifyPage('Cover Title', { imageCount: 0, imageCoverage: 0 })).toBe(PAGE_STATUS.TEXT);
  });
});

describe('classifyDocument', () => {
  it('aggregates text, empty, scanned, and partial_scan documents accurately', () => {
    expect(
      classifyDocument([
        {
          pageNumber: 1,
          text: 'Hello world text content here',
          status: PAGE_STATUS.TEXT,
          charCount: 29,
        },
      ])
    ).toEqual({ documentStatus: DOCUMENT_STATUS.TEXT, scannedPages: [] });

    expect(
      classifyDocument([{ pageNumber: 1, text: '', status: PAGE_STATUS.EMPTY, charCount: 0 }])
    ).toEqual({ documentStatus: DOCUMENT_STATUS.EMPTY, scannedPages: [] });

    expect(
      classifyDocument([{ pageNumber: 1, text: '', status: PAGE_STATUS.SCANNED, charCount: 0 }])
    ).toEqual({ documentStatus: DOCUMENT_STATUS.SCANNED, scannedPages: [1] });

    expect(
      classifyDocument([
        { pageNumber: 1, text: 'Digital contract page', status: PAGE_STATUS.TEXT, charCount: 21 },
        { pageNumber: 2, text: '', status: PAGE_STATUS.SCANNED, charCount: 0 },
      ])
    ).toEqual({ documentStatus: DOCUMENT_STATUS.PARTIAL_SCAN, scannedPages: [2] });
  });
});
