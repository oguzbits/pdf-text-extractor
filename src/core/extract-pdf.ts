import { getDocumentProxy, inspectPages } from 'unpdf';

import { ERROR_CODE, type ExtractedPage, type ExtractResponse } from '../shared/contract.js';
import { LIMITS } from '../shared/limits.js';
import { assemblePageText, type PositionedTextItem } from './assemble-page-text.js';
import { classifyDocument, classifyPage, type PageInspectionMetrics } from './classify-page.js';
import { PdfExtractionError } from './errors.js';
import { assembleAnnotationsText } from './extract-annotations.js';
import { countNonWhitespaceChars, normalizePageText } from './normalize-text.js';

export interface ExtractPdfOptions {
  readonly maxPages?: number;
  readonly maxExtractedChars?: number;
  readonly maxImagePixels?: number;
}

type PdfProxy = Awaited<ReturnType<typeof getDocumentProxy>>;

const PDFJS_VERBOSITY_ERRORS = 0;

function isPasswordError(error: unknown): boolean {
  return error instanceof Error && error.name === 'PasswordException';
}

async function openPdfDocument(bytes: Uint8Array, maxImagePixels: number): Promise<PdfProxy> {
  try {
    // Copy input bytes because PDF.js transfers/detaches the underlying buffer.
    // PDF.js v6 removed eval() support entirely; disable outbound fetch, XFA, font faces, and warning logs.
    return await getDocumentProxy(new Uint8Array(bytes), {
      maxImageSize: maxImagePixels,
      useWorkerFetch: false,
      enableXfa: false,
      disableFontFace: true,
      verbosity: PDFJS_VERBOSITY_ERRORS,
    });
  } catch (error) {
    if (isPasswordError(error)) {
      throw new PdfExtractionError(
        ERROR_CODE.PASSWORD_PROTECTED,
        'Password-protected PDF files are not supported.',
        { cause: error }
      );
    }
    throw new PdfExtractionError(
      ERROR_CODE.CORRUPTED_PDF,
      'The PDF file could not be read. It may be corrupted or malformed.',
      { cause: error }
    );
  }
}

type PdfTextContent = Awaited<
  ReturnType<Awaited<ReturnType<PdfProxy['getPage']>>['getTextContent']>
>;

function extractPositionedItems(items: PdfTextContent['items']): PositionedTextItem[] {
  const positioned: PositionedTextItem[] = [];
  for (const item of items) {
    if (!('str' in item)) {
      continue;
    }
    const transform = item.transform as number[]; // SAFETY: PDF.js TextItem.transform is a 6-element numeric matrix [a, b, c, d, x, y].
    const c = transform[2] ?? 0;
    const d = transform[3] ?? 0;
    const x = transform[4] ?? 0;
    const y = transform[5] ?? 0;
    const fontSize = Math.hypot(c, d) || item.height || LIMITS.DEFAULT_FONT_SIZE_PT;
    positioned.push({
      str: item.str,
      x,
      y,
      width: item.width,
      fontSize,
    });
  }
  return positioned;
}

async function readPdfPageData(pdf: PdfProxy, pageNumber: number) {
  try {
    const page = await pdf.getPage(pageNumber);
    try {
      const [content, annotations] = await Promise.all([
        page.getTextContent(),
        page.getAnnotations(),
      ]);
      return { content, annotations };
    } finally {
      page.cleanup();
    }
  } catch (error) {
    throw new PdfExtractionError(
      ERROR_CODE.CORRUPTED_PDF,
      'Failed to read page content from the PDF document.',
      { cause: error }
    );
  }
}

async function readSinglePageText(pdf: PdfProxy, pageNumber: number): Promise<string> {
  const { content, annotations } = await readPdfPageData(pdf, pageNumber);
  const positioned = extractPositionedItems(content.items);
  const bodyText = normalizePageText(assemblePageText(positioned));
  const annotationText = assembleAnnotationsText(annotations);
  if (annotationText.length === 0) {
    return bodyText;
  }
  return bodyText.length > 0 ? `${bodyText}\n\n${annotationText}` : annotationText;
}

async function inspectPdfPages(pdf: PdfProxy): Promise<readonly PageInspectionMetrics[]> {
  try {
    return (await inspectPages(pdf)).pages;
  } catch (error) {
    throw new PdfExtractionError(
      ERROR_CODE.CORRUPTED_PDF,
      'Failed to inspect PDF pages for scan detection.',
      { cause: error }
    );
  }
}

async function readAllPagesText(
  pdf: PdfProxy,
  maxExtractedChars: number
): Promise<{ texts: string[]; totalChars: number; needsInspection: boolean }> {
  const texts: string[] = [];
  let totalChars = 0;
  let needsInspection = false;

  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    const text = await readSinglePageText(pdf, pageNumber);
    totalChars += text.length;
    if (totalChars > maxExtractedChars) {
      throw new PdfExtractionError(
        ERROR_CODE.CONTENT_TOO_LARGE,
        'The extracted text exceeds the maximum allowed character limit.'
      );
    }
    if (countNonWhitespaceChars(text) < LIMITS.MIN_TEXT_CHARS) {
      needsInspection = true;
    }
    texts.push(text);
  }

  return { texts, totalChars, needsInspection };
}

export async function extractPdfText(
  bytes: Uint8Array,
  options: ExtractPdfOptions = {}
): Promise<ExtractResponse> {
  const maxPages = options.maxPages ?? LIMITS.MAX_PAGES;
  const maxExtractedChars = options.maxExtractedChars ?? LIMITS.MAX_EXTRACTED_CHARS;
  const maxImagePixels = options.maxImagePixels ?? LIMITS.MAX_IMAGE_PIXELS;

  const pdf = await openPdfDocument(bytes, maxImagePixels);

  try {
    if (pdf.numPages > maxPages) {
      throw new PdfExtractionError(
        ERROR_CODE.TOO_MANY_PAGES,
        `The PDF exceeds the maximum allowed limit of ${maxPages} pages.`
      );
    }

    const { texts, totalChars, needsInspection } = await readAllPagesText(pdf, maxExtractedChars);
    const inspections = needsInspection ? await inspectPdfPages(pdf) : undefined;

    const pages: ExtractedPage[] = texts.map((text, index) => ({
      pageNumber: index + 1,
      text,
      status: classifyPage(text, inspections?.[index]),
      charCount: text.length,
    }));

    const { documentStatus, scannedPages } = classifyDocument(pages);
    return { totalPages: pdf.numPages, totalChars, documentStatus, scannedPages, pages };
  } finally {
    await pdf.loadingTask.destroy();
  }
}
