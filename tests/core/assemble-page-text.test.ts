import { describe, expect, it } from 'vitest';

import { assemblePageText, type PositionedTextItem } from '../../src/core/assemble-page-text.js';

function item(
  str: string,
  x: number,
  y: number,
  width = str.length * 6,
  fontSize = 12
): PositionedTextItem {
  return { str, x, y, width, fontSize };
}

describe('assemblePageText', () => {
  it('groups fragments on the same baseline and inserts spaces for X-coordinate word gaps', () => {
    const items = [
      item('Contract', 50, 700, 48, 12),
      item('Summary', 104, 700, 52, 12), // gap = 6pt > 12 * 0.18 (2.16pt)
      item(':', 156, 700, 4, 12), // gap = 0pt -> no space before colon
    ];

    expect(assemblePageText(items)).toBe('Contract Summary:');
  });

  it('keeps superscripts and inline style runs on the same line', () => {
    const items = [
      item('Area: 45 m', 50, 700, 60, 12),
      item('2', 110, 704, 6, 8), // +4pt superscript <= 12 * 0.5
      item('net', 120, 700, 18, 12),
    ];

    expect(assemblePageText(items)).toBe('Area: 45 m2 net');
  });

  it('distinguishes single line breaks from paragraph breaks with adaptive line spacing', () => {
    // 1.5x line spacing = 18pt on 12pt font; paragraph gap = 32pt.
    const items = [
      item('Heading', 50, 760, 60, 14),
      item('First paragraph line one.', 50, 728, 140, 12), // dy = 32 -> paragraph break
      item('First paragraph line two.', 50, 710, 140, 12), // dy = 18 -> normal line break
      item('First paragraph line three.', 50, 692, 150, 12), // dy = 18 -> normal line break
      item('Second paragraph starts here.', 50, 660, 160, 12), // dy = 32 -> paragraph break
      item('Second paragraph continues.', 50, 642, 150, 12), // dy = 18 -> normal line break
    ];

    expect(assemblePageText(items)).toBe(
      [
        'Heading',
        '',
        'First paragraph line one.',
        'First paragraph line two.',
        'First paragraph line three.',
        '',
        'Second paragraph starts here.',
        'Second paragraph continues.',
      ].join('\n')
    );
  });

  it('separates column jumps (upward Y reset) with a paragraph break', () => {
    const items = [
      item('Left column line 1', 50, 700, 100, 12),
      item('Left column line 2', 50, 686, 100, 12),
      item('Right column line 1', 320, 700, 110, 12),
    ];

    expect(assemblePageText(items)).toBe(
      'Left column line 1\nLeft column line 2\n\nRight column line 1'
    );
  });

  it('ignores empty or isolated whitespace-only items without creating ghost lines', () => {
    const items = [
      item('Paragraph A', 50, 700, 70, 12),
      item('', 120, 700, 0, 12),
      item('   ', 50, 680, 10, 12),
      item('Paragraph B', 50, 660, 70, 12),
    ];

    expect(assemblePageText(items)).toBe('Paragraph A\n\nParagraph B');
  });
});
