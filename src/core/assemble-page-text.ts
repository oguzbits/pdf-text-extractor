import { LIMITS } from '../shared/limits.js';

export interface PositionedTextItem {
  readonly str: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly fontSize: number;
}

interface TextLine {
  readonly y: number;
  fontSize: number;
  endX: number;
  text: string;
}

function needsWordSpace(
  lineText: string,
  nextStr: string,
  gap: number,
  refFontSize: number
): boolean {
  if (gap <= refFontSize * LIMITS.WORD_GAP_X_RATIO) {
    return false;
  }
  const endsWithSpace = lineText.endsWith(' ') || lineText.endsWith('\t');
  const startsWithSpace = nextStr.startsWith(' ') || nextStr.startsWith('\t');
  return !endsWithSpace && !startsWithSpace;
}

function appendToLine(line: TextLine, item: PositionedTextItem): void {
  const refFontSize = Math.max(line.fontSize, item.fontSize);
  const gap = item.x - line.endX;
  if (needsWordSpace(line.text, item.str, gap, refFontSize)) {
    line.text += ' ';
  }
  line.text += item.str;
  line.endX = Math.max(line.endX, item.x + item.width);
  line.fontSize = refFontSize;
}

function groupIntoLines(items: readonly PositionedTextItem[]): TextLine[] {
  const lines: TextLine[] = [];

  for (const item of items) {
    if (item.str.length === 0) {
      continue;
    }

    const current = lines[lines.length - 1];
    const refFontSize =
      current !== undefined ? Math.max(current.fontSize, item.fontSize) : item.fontSize;
    const isSameLine =
      current !== undefined &&
      Math.abs(item.y - current.y) <= refFontSize * LIMITS.SAME_LINE_Y_RATIO;

    if (isSameLine && current !== undefined) {
      appendToLine(current, item);
      continue;
    }

    if (item.str.trim().length === 0) {
      continue;
    }

    lines.push({
      y: item.y,
      fontSize: item.fontSize,
      endX: item.x + item.width,
      text: item.str,
    });
  }

  return lines;
}

function computeMedianLineStep(lines: readonly TextLine[]): number | undefined {
  const steps: number[] = [];

  for (let i = 1; i < lines.length; i += 1) {
    const prev = lines[i - 1];
    const curr = lines[i];
    if (prev === undefined || curr === undefined) {
      continue;
    }
    const step = prev.y - curr.y;
    const maxNormalStep =
      Math.max(prev.fontSize, curr.fontSize) * LIMITS.MAX_TYPICAL_LINE_STEP_RATIO;
    if (step > 0 && step <= maxNormalStep) {
      steps.push(step);
    }
  }

  if (steps.length < 2) {
    return undefined;
  }

  steps.sort((a, b) => a - b);
  return steps[Math.floor(steps.length / 2)];
}

function isParagraphBreak(
  prev: TextLine,
  curr: TextLine,
  medianLineStep: number | undefined
): boolean {
  const step = prev.y - curr.y;
  // Jumping upwards on the page indicates a new column or floating section.
  if (step < 0) {
    return true;
  }
  const fontThreshold = Math.max(prev.fontSize, curr.fontSize) * LIMITS.PARAGRAPH_FONT_RATIO;
  const medianThreshold =
    medianLineStep !== undefined ? medianLineStep * LIMITS.PARAGRAPH_MEDIAN_RATIO : 0;
  return step >= Math.max(fontThreshold, medianThreshold);
}

/**
 * Pure, deterministic line and paragraph reconstruction from PDF.js positioned text items:
 * - groups fragments sharing a baseline (tolerant of superscripts/subscripts)
 * - restores missing inter-word spaces from horizontal X gaps
 * - inserts paragraph breaks (\n\n) when vertical spacing exceeds the adaptive line-step threshold
 */
export function assemblePageText(items: readonly PositionedTextItem[]): string {
  const lines = groupIntoLines(items);
  if (lines.length === 0) {
    return '';
  }

  const medianLineStep = computeMedianLineStep(lines);
  const firstLine = lines[0];
  if (firstLine === undefined) {
    return '';
  }

  let output = firstLine.text;
  for (let i = 1; i < lines.length; i += 1) {
    const prev = lines[i - 1];
    const curr = lines[i];
    if (prev === undefined || curr === undefined) {
      continue;
    }
    const separator = isParagraphBreak(prev, curr, medianLineStep) ? '\n\n' : '\n';
    output += separator + curr.text;
  }

  return output;
}
