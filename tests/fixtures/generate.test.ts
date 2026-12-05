import { describe, expect, it } from 'vitest';

import { PDF_MAGIC_BYTES } from '../../src/shared/limits.js';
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
} from './generate.js';

function startsWithPdfHeader(bytes: Uint8Array): boolean {
  return PDF_MAGIC_BYTES.every((expected, index) => bytes[index] === expected);
}

describe('synthetic PDF fixture generator', () => {
  it('generates valid %PDF- headers for all PDF fixtures', async () => {
    const fixtures = await Promise.all([
      createNormalSinglePagePdf(),
      createMultiPagePdf(3),
      createGermanContractPdf(),
      createEmptyBlankPdf(),
      createScannedImageOnlyPdf(),
      createHybridTextAndScanPdf(),
      createOcrInvisibleLayerPdf(),
      createPasswordProtectedPdf(),
    ]);

    for (const pdf of fixtures) {
      expect(pdf.byteLength).toBeGreaterThan(100);
      expect(startsWithPdfHeader(pdf)).toBe(true);
    }
  });

  it('generates corrupted, fake, and oversized negative fixtures', () => {
    const corrupted = createCorruptedPdf();
    expect(startsWithPdfHeader(corrupted)).toBe(true);

    const fake = createFakePdfBytes();
    expect(startsWithPdfHeader(fake)).toBe(false);
    expect(fake[0]).toBe(137); // PNG signature

    const oversized = createOversizedPdfBytes(1024);
    expect(oversized.byteLength).toBe(1024);
    expect(startsWithPdfHeader(oversized)).toBe(true);
  });
});
