import { describe, expect, it } from 'vitest';

import { PdfExtractionError } from '../../src/core/errors.js';
import { extractPdfText } from '../../src/core/extract-pdf.js';
import {
  DOCUMENT_STATUS,
  ERROR_CODE,
  ExtractResponseSchema,
  PAGE_STATUS,
} from '../../src/shared/contract.js';
import {
  createAnnotatedFormPdf,
  createCorruptedPdf,
  createEmptyBlankPdf,
  createGermanContractPdf,
  createHybridTextAndScanPdf,
  createMultiPagePdf,
  createNoPageContentsPdf,
  createNormalSinglePagePdf,
  createOcrInvisibleLayerPdf,
  createPasswordProtectedPdf,
  createScannedImageOnlyPdf,
  createVisibleAndHiddenAnnotationsPdf,
} from '../fixtures/generate.js';

async function expectExtractionCode(
  fn: () => Promise<unknown>,
  expectedCode: string
): Promise<void> {
  try {
    await fn();
    expect.unreachable(`Expected PdfExtractionError(${expectedCode})`);
  } catch (error) {
    expect(error).toBeInstanceOf(PdfExtractionError);
    if (error instanceof PdfExtractionError) {
      expect(error.code).toBe(expectedCode);
    }
  }
}

describe('extractPdfText', () => {
  it('extracts text from a normal single-page PDF and leaves caller buffer intact', async () => {
    const bytes = await createNormalSinglePagePdf();
    const originalLen = bytes.byteLength;

    const result = ExtractResponseSchema.parse(await extractPdfText(bytes));

    expect(bytes.byteLength).toBe(originalLen);
    expect(result.documentStatus).toBe(DOCUMENT_STATUS.TEXT);
    expect(result.totalPages).toBe(1);
    expect(result.scannedPages).toEqual([]);
    expect(result.pages[0]?.status).toBe(PAGE_STATUS.TEXT);
    expect(result.pages[0]?.text).toContain('Synthetic Service Agreement');
    expect(result.pages[0]?.text).toContain('Section 1:');
  });

  it('extracts ordered per-page text from a multi-page PDF', async () => {
    const bytes = await createMultiPagePdf(3);
    const result = ExtractResponseSchema.parse(await extractPdfText(bytes));

    expect(result.totalPages).toBe(3);
    expect(result.documentStatus).toBe(DOCUMENT_STATUS.TEXT);
    expect(result.pages.map((p) => p.pageNumber)).toEqual([1, 2, 3]);
    expect(result.pages[0]?.text).toContain('Page 1 Header');
    expect(result.pages[1]?.text).toContain('Page 2 Header');
    expect(result.pages[2]?.text).toContain('Page 3 Header');
  });

  it('preserves German umlauts, eszett, section/euro symbols, paragraph breaks, and compound hyphens', async () => {
    const bytes = await createGermanContractPdf();
    const result = ExtractResponseSchema.parse(await extractPdfText(bytes));
    const text = result.pages[0]?.text ?? '';

    expect(text).toContain('Muster-Rahmenvertrag (§ 1 Geltungsbereich)\n\nÜbersicht für größere');
    expect(text).toContain('Übersicht für größere Prüfungen: Änderungen an BGB-Verträgen');
    expect(text).toContain('1.250,00 €');
    expect(text).toContain('gemäß § 14 UStG');
    expect(text).toContain('Vertragslaufzeit: zwölf Monate');
    expect(text).not.toContain('\u00AD');
    expect(text).toContain('E-Mail-Benachrichtigungen');
    expect(text).toContain('Vertrags-\nund Nutzungsbedingungen');
  });

  it('classifies a blank PDF as empty rather than scanned', async () => {
    const bytes = await createEmptyBlankPdf();
    const result = ExtractResponseSchema.parse(await extractPdfText(bytes));

    expect(result.documentStatus).toBe(DOCUMENT_STATUS.EMPTY);
    expect(result.scannedPages).toEqual([]);
    expect(result.pages[0]?.status).toBe(PAGE_STATUS.EMPTY);
    expect(result.pages[0]?.text).toBe('');
  });

  it('detects a scanned image-only PDF without a text layer', async () => {
    const bytes = await createScannedImageOnlyPdf();
    const result = ExtractResponseSchema.parse(await extractPdfText(bytes));

    expect(result.documentStatus).toBe(DOCUMENT_STATUS.SCANNED);
    expect(result.scannedPages).toEqual([1]);
    expect(result.pages[0]?.status).toBe(PAGE_STATUS.SCANNED);
  });

  it('detects a hybrid PDF (digital text page + scanned image page)', async () => {
    const bytes = await createHybridTextAndScanPdf();
    const result = ExtractResponseSchema.parse(await extractPdfText(bytes));

    expect(result.documentStatus).toBe(DOCUMENT_STATUS.PARTIAL_SCAN);
    expect(result.scannedPages).toEqual([2]);
    expect(result.pages[0]?.status).toBe(PAGE_STATUS.TEXT);
    expect(result.pages[0]?.text).toContain('Digital Page 1');
    expect(result.pages[1]?.status).toBe(PAGE_STATUS.SCANNED);
  });

  it('extracts text from an OCR-processed PDF with an invisible text layer', async () => {
    const bytes = await createOcrInvisibleLayerPdf();
    const result = ExtractResponseSchema.parse(await extractPdfText(bytes));

    expect(result.documentStatus).toBe(DOCUMENT_STATUS.TEXT);
    expect(result.scannedPages).toEqual([]);
    expect(result.pages[0]?.text).toContain('Invisible OCR layer text');
  });

  it('extracts filled AcroForm widget values alongside page body text', async () => {
    const bytes = await createAnnotatedFormPdf();
    const result = ExtractResponseSchema.parse(await extractPdfText(bytes));
    const text = result.pages[0]?.text ?? '';

    expect(text).toContain('Contract Intake Form');
    expect(text).toContain('Example GmbH');
    expect(text).toContain('REF-2026-042');
  });

  it('extracts visible FreeText annotations while excluding Hidden and NoView annotations', async () => {
    const bytes = createVisibleAndHiddenAnnotationsPdf();
    const result = ExtractResponseSchema.parse(await extractPdfText(bytes));
    const text = result.pages[0]?.text ?? '';

    expect(text).toContain('Visible FreeText Entry');
    expect(text).not.toContain('Hidden Annotation Secret');
    expect(text).not.toContain('NoView Annotation Secret');
  });

  it('handles pages with no /Contents stream cleanly as empty', async () => {
    const bytes = createNoPageContentsPdf();
    const result = ExtractResponseSchema.parse(await extractPdfText(bytes));

    expect(result.documentStatus).toBe(DOCUMENT_STATUS.EMPTY);
    expect(result.pages[0]?.status).toBe(PAGE_STATUS.EMPTY);
    expect(result.pages[0]?.text).toBe('');
  });

  it('rejects password-protected PDFs with PASSWORD_PROTECTED', async () => {
    const bytes = await createPasswordProtectedPdf();
    await expectExtractionCode(() => extractPdfText(bytes), ERROR_CODE.PASSWORD_PROTECTED);
  });

  it('rejects corrupted PDFs with CORRUPTED_PDF', async () => {
    const bytes = createCorruptedPdf();
    await expectExtractionCode(() => extractPdfText(bytes), ERROR_CODE.CORRUPTED_PDF);
  });

  it('enforces maxPages before extracting pages', async () => {
    const bytes = await createMultiPagePdf(5);
    await expectExtractionCode(
      () => extractPdfText(bytes, { maxPages: 3 }),
      ERROR_CODE.TOO_MANY_PAGES
    );
  });

  it('enforces maxExtractedChars across pages', async () => {
    const bytes = await createMultiPagePdf(3);
    await expectExtractionCode(
      () => extractPdfText(bytes, { maxExtractedChars: 40 }),
      ERROR_CODE.CONTENT_TOO_LARGE
    );
  });
});
