import { describe, expect, it } from 'vitest';

import { countNonWhitespaceChars, normalizePageText } from '../../src/core/normalize-text.js';

describe('normalizePageText', () => {
  it('normalizes NFD German umlauts to composed NFC form', () => {
    const nfd = 'U\u0308bersicht fu\u0308r gro\u0308ßere A\u0308nderungen';
    const result = normalizePageText(nfd);
    expect(result).toBe('Übersicht für größere Änderungen');
    expect(result).toBe(result.normalize('NFC'));
  });

  it('removes BOM, control characters, and soft hyphens while keeping tabs and newlines', () => {
    const raw =
      '\uFEFFVertrags\u00ADlaufzeit:\t12 Monate\u0000\u0007\r\n§ 1\rGeltungsbereich\u007F';
    expect(normalizePageText(raw)).toBe('Vertragslaufzeit:\t12 Monate\n§ 1\nGeltungsbereich');
  });

  it('strips Unicode bidirectional override and C1 control characters to prevent visual spoofing', () => {
    const raw = 'Betrag: \u202E0001\u202C EUR \u2066(netto)\u2069\u0085\u009B';
    expect(normalizePageText(raw)).toBe('Betrag: 0001 EUR (netto)');
  });

  it('preserves hard hyphens in German compounds and suspended hyphens verbatim', () => {
    const raw = 'BGB-Vertrag und E-Mail-Adresse\nVertrags-\nund Nutzungsbedingungen';
    expect(normalizePageText(raw)).toBe(raw);
  });

  it('trims trailing line whitespace and collapses 3+ newlines to a single blank line', () => {
    const raw = '  Line 1   \t\n\n\n\nLine 2  \n\n';
    expect(normalizePageText(raw)).toBe('Line 1\n\nLine 2');
  });

  it('maps Wingdings/Symbol PUA checkboxes and bullets to standard Unicode idempotently', () => {
    const raw = '\uF06F Unchecked \uF0FE Checked \uF0FD Crossed \uF0B7 Bullet \uF0FC Ok \uF0FB No';
    const expected = '☐ Unchecked ☑ Checked ☒ Crossed • Bullet ✓ Ok ✗ No';
    const once = normalizePageText(raw);
    expect(once).toBe(expected);
    expect(normalizePageText(once)).toBe(expected);
  });

  it('is strictly idempotent', () => {
    const sample = '\uFEFF  A\u0308nderungs\u00ADvertrag  \r\n\r\n\r\n§ 2 BGB-Vertrag \t \n';
    const once = normalizePageText(sample);
    expect(normalizePageText(once)).toBe(once);
  });

  it('counts non-whitespace characters accurately', () => {
    expect(countNonWhitespaceChars('  a \t b \n ü ')).toBe(3);
  });
});
