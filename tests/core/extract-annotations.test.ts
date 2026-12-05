import { describe, expect, it } from 'vitest';

import { assembleAnnotationsText } from '../../src/core/extract-annotations.js';

describe('assembleAnnotationsText', () => {
  it('extracts visible FreeText and Widget text/choice values sorted top-to-bottom', () => {
    const annotations = [
      { subtype: 'FreeText', contentsObj: { str: 'Bottom note' }, rect: [50, 100, 200, 120] },
      { subtype: 'Widget', fieldType: 'Tx', fieldValue: 'Top field', rect: [50, 700, 200, 720] },
      {
        subtype: 'Widget',
        fieldType: 'Ch',
        fieldValue: ['Option A', 'Option B'],
        rect: [50, 400, 200, 420],
      },
    ];

    expect(assembleAnnotationsText(annotations)).toBe('Top field\nOption A, Option B\nBottom note');
  });

  it('skips Hidden and NoView annotations (both flag bits and pdf.js hidden boolean)', () => {
    const annotations = [
      {
        subtype: 'FreeText',
        hidden: true,
        contentsObj: { str: 'Secret 1' },
        rect: [50, 700, 200, 720],
      },
      {
        subtype: 'Widget',
        fieldType: 'Tx',
        annotationFlags: 0x02,
        fieldValue: 'Secret 2',
        rect: [50, 650, 200, 670],
      },
      {
        subtype: 'Widget',
        fieldType: 'Tx',
        annotationFlags: 0x20,
        fieldValue: 'Secret 3',
        rect: [50, 600, 200, 620],
      },
      {
        subtype: 'Widget',
        fieldType: 'Tx',
        annotationFlags: 0x04,
        fieldValue: 'Visible',
        rect: [50, 550, 200, 570],
      },
    ];

    expect(assembleAnnotationsText(annotations)).toBe('Visible');
  });

  it('ignores non-text button widgets, link annotations, and empty entries', () => {
    const annotations = [
      { subtype: 'Widget', fieldType: 'Btn', fieldValue: 'Yes', rect: [50, 700, 70, 720] },
      { subtype: 'Link', url: 'https://example.com', rect: [50, 650, 200, 670] },
      { subtype: 'FreeText', contentsObj: { str: '   ' }, rect: [50, 600, 200, 620] },
    ];

    expect(assembleAnnotationsText(annotations)).toBe('');
  });
});
