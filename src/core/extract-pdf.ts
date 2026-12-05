import { getDocumentProxy, inspectPages } from 'unpdf';

import { ERROR_CODE, type ExtractedPage, type ExtractResponse } from '../shared/contract.js';
import { LIMITS } from '../shared/limits.js';
import { assemblePageText, type PositionedTextItem } from './assemble-page-text.js';
import { classifyDocument, classifyPage, type PageInspectionMetrics } from './classify-page.js';
import { PdfExtractionError } from './errors.js';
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

interface AnnotationTextItem {
  readonly text: string;
  readonly x: number;
  readonly y: number;
}

function extractWidgetText(raw: object): string {
  const fieldType = 'fieldType' in raw ? raw.fieldType : undefined;
  if (fieldType !== 'Tx' && fieldType !== 'Ch') {
    return '';
  }
  const value = 'fieldValue' in raw ? raw.fieldValue : undefined;
  if (typeof value === 'string') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.filter((v): v is string => typeof v === 'string').join(', ');
  }
  return '';
}

function extractFreeText(raw: object): string {
  const contentsObj = 'contentsObj' in raw ? raw.contentsObj : undefined;
  if (typeof contentsObj !== 'object' || contentsObj === null) {
    return '';
  }
  const str = 'str' in contentsObj ? contentsObj.str : undefined;
  return typeof str === 'string' ? str : '';
}

function readAnnotationCoords(raw: object): { x: number; y: number } {
  const rect = 'rect' in raw && Array.isArray(raw.rect) ? raw.rect : [];
  return {
    x: typeof rect[0] === 'number' ? rect[0] : 0,
    y: typeof rect[3] === 'number' ? rect[3] : 0,
  };
}

function readAnnotationText(raw: unknown): AnnotationTextItem | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const subtype = 'subtype' in raw ? raw.subtype : undefined;
  let text = '';
  if (subtype === 'FreeText') {
    text = extractFreeText(raw);
  } else if (subtype === 'Widget') {
    text = extractWidgetText(raw);
  }

  const normalized = normalizePageText(text);
  if (normalized.length === 0) {
    return null;
  }

  const { x, y } = readAnnotationCoords(raw);
  return { text: normalized, x, y };
}

function assembleAnnotationsText(annotations: readonly unknown[]): string {
  const extracted: AnnotationTextItem[] = [];
  for (const annotation of annotations) {
    const item = readAnnotationText(annotation);
    if (item !== null) {
      extracted.push(item);
    }
  }
  extracted.sort((a, b) => (Math.abs(b.y - a.y) > 2 ? b.y - a.y : a.x - b.x));
  return extracted.map((item) => item.text).join('\n');
}

async function readSinglePageText(pdf: PdfProxy, pageNumber: number): Promise<string> {
  const page = await pdf.getPage(pageNumber);
  try {
    const [content, annotations] = await Promise.all([
      page.getTextContent(),
      page.getAnnotations(),
    ]);
    const positioned = extractPositionedItems(content.items);
    const bodyText = normalizePageText(assemblePageText(positioned));
    const annotationText = assembleAnnotationsText(annotations);
    if (annotationText.length === 0) {
      return bodyText;
    }
    return bodyText.length > 0 ? `${bodyText}\n\n${annotationText}` : annotationText;
  } finally {
    page.cleanup();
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
    const inspections: readonly PageInspectionMetrics[] | undefined = needsInspection
      ? (await inspectPages(pdf)).pages
      : undefined;

    const pages: ExtractedPage[] = texts.map((text, index) => ({
      pageNumber: index + 1,
      text,
      status: classifyPage(text, inspections?.[index]),
      charCount: text.length,
    }));

    const { documentStatus, scannedPages } = classifyDocument(pages);
    return { totalPages: pdf.numPages, totalChars, documentStatus, scannedPages, pages };
  } catch (error) {
    if (error instanceof PdfExtractionError) {
      throw error;
    }
    throw new PdfExtractionError(
      ERROR_CODE.CORRUPTED_PDF,
      'Failed to extract text from the PDF document.',
      { cause: error }
    );
  } finally {
    await pdf.loadingTask.destroy();
  }
}
