import {
  DOCUMENT_STATUS,
  type DocumentStatus,
  type ExtractedPage,
  PAGE_STATUS,
  type PageStatus,
} from '../shared/contract.js';
import { LIMITS } from '../shared/limits.js';
import { countNonWhitespaceChars } from './normalize-text.js';

export interface PageInspectionMetrics {
  readonly imageCount: number;
  readonly imageCoverage: number;
}

export interface DocumentClassification {
  readonly documentStatus: DocumentStatus;
  readonly scannedPages: number[];
}

export function classifyPage(
  normalizedText: string,
  inspection?: PageInspectionMetrics
): PageStatus {
  const nonWsChars = countNonWhitespaceChars(normalizedText);

  if (nonWsChars >= LIMITS.MIN_TEXT_CHARS) {
    return PAGE_STATUS.TEXT;
  }

  const looksScanned =
    inspection !== undefined &&
    inspection.imageCount > 0 &&
    inspection.imageCoverage >= LIMITS.SCAN_MIN_IMAGE_COVERAGE;

  if (looksScanned) {
    return PAGE_STATUS.SCANNED;
  }

  return nonWsChars > 0 ? PAGE_STATUS.TEXT : PAGE_STATUS.EMPTY;
}

export function classifyDocument(pages: readonly ExtractedPage[]): DocumentClassification {
  const scannedPages: number[] = [];
  let textPageCount = 0;

  for (const page of pages) {
    if (page.status === PAGE_STATUS.SCANNED) {
      scannedPages.push(page.pageNumber);
    } else if (page.status === PAGE_STATUS.TEXT) {
      textPageCount += 1;
    }
  }

  if (pages.length === 0 || (textPageCount === 0 && scannedPages.length === 0)) {
    return { documentStatus: DOCUMENT_STATUS.EMPTY, scannedPages };
  }

  if (scannedPages.length > 0 && textPageCount === 0) {
    return { documentStatus: DOCUMENT_STATUS.SCANNED, scannedPages };
  }

  if (scannedPages.length > 0) {
    return { documentStatus: DOCUMENT_STATUS.PARTIAL_SCAN, scannedPages };
  }

  return { documentStatus: DOCUMENT_STATUS.TEXT, scannedPages };
}
