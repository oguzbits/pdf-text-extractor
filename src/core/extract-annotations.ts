import { normalizePageText } from './normalize-text.js';

// ISO 32000-1 Table 165 (Annotation Flags): Bit 2 = Hidden (0x02), Bit 6 = NoView (0x20).
const ANNOTATION_FLAG_HIDDEN = 0x02;
const ANNOTATION_FLAG_NOVIEW = 0x20;
const SAME_ROW_Y_TOLERANCE = 2;

interface AnnotationTextItem {
  readonly text: string;
  readonly x: number;
  readonly y: number;
}

function isHiddenAnnotation(raw: object): boolean {
  if ('hidden' in raw && raw.hidden === true) {
    return true;
  }
  const flags = 'annotationFlags' in raw ? raw.annotationFlags : undefined;
  if (typeof flags !== 'number') {
    return false;
  }
  return (flags & ANNOTATION_FLAG_HIDDEN) !== 0 || (flags & ANNOTATION_FLAG_NOVIEW) !== 0;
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
  if (typeof raw !== 'object' || raw === null || isHiddenAnnotation(raw)) {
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

function orderAnnotationsTopToBottom(items: readonly AnnotationTextItem[]): AnnotationTextItem[] {
  const byY = [...items].sort((a, b) => b.y - a.y);
  const rows: AnnotationTextItem[][] = [];

  for (const item of byY) {
    const lastRow = rows[rows.length - 1];
    const rowAnchor = lastRow?.[0];
    if (lastRow !== undefined && rowAnchor !== undefined) {
      if (Math.abs(rowAnchor.y - item.y) <= SAME_ROW_Y_TOLERANCE) {
        lastRow.push(item);
        continue;
      }
    }
    rows.push([item]);
  }

  const ordered: AnnotationTextItem[] = [];
  for (const row of rows) {
    row.sort((a, b) => a.x - b.x);
    ordered.push(...row);
  }
  return ordered;
}

/**
 * Extracts visible FreeText and filled AcroForm Widget (text/choice) values
 * ordered top-to-bottom, left-to-right. Hidden and NoView annotations are skipped.
 */
export function assembleAnnotationsText(annotations: readonly unknown[]): string {
  const extracted: AnnotationTextItem[] = [];
  for (const annotation of annotations) {
    const item = readAnnotationText(annotation);
    if (item !== null) {
      extracted.push(item);
    }
  }
  return orderAnnotationsTopToBottom(extracted)
    .map((item) => item.text)
    .join('\n');
}
