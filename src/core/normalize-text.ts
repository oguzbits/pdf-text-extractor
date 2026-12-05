const CODE_TAB = 0x09;
const CODE_LF = 0x0a;
const CODE_CONTROL_MAX = 0x1f;
const CODE_DEL = 0x7f;
const CODE_SOFT_HYPHEN = 0x00ad;
const CODE_BOM = 0xfeff;

/**
 * Common Windows Symbol/Wingdings Private Use Area (U+F000..U+F0FF) glyphs
 * emitted by Word/government PDF forms, mapped to standard Unicode equivalents.
 */
const PUA_SYMBOL_MAP: Readonly<Record<number, string>> = {
  0xf06f: '☐',
  0xf0a8: '☐',
  0xf0fe: '☑',
  0xf0fd: '☒',
  0xf0fc: '✓',
  0xf0fb: '✗',
  0xf0b7: '•',
  0xf0a7: '•',
};

function cleanAndMapChars(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    const mapped = PUA_SYMBOL_MAP[code];
    if (mapped !== undefined) {
      out += mapped;
      continue;
    }
    const isKeepableWhitespace = code === CODE_TAB || code === CODE_LF;
    const isControl = code <= CODE_CONTROL_MAX && !isKeepableWhitespace;
    const isDisallowed =
      isControl || code === CODE_DEL || code === CODE_SOFT_HYPHEN || code === CODE_BOM;
    if (!isDisallowed) {
      out += text[i] ?? '';
    }
  }
  return out;
}

/**
 * Pure, idempotent text normalization for extracted PDF page text:
 * - normalizes CRLF/CR line endings to LF
 * - normalizes Unicode to NFC (keeps German umlauts composed)
 * - maps common Wingdings/Symbol PUA checkboxes and bullets to standard Unicode
 * - strips control characters, BOM, and soft hyphens (\u00AD)
 * - preserves hard hyphens at line breaks verbatim
 * - strips trailing spaces/tabs per line and collapses 3+ blank lines
 */
export function normalizePageText(raw: string): string {
  const normalized = cleanAndMapChars(raw.replace(/\r\n?/g, '\n').normalize('NFC'));
  return normalized
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function countNonWhitespaceChars(text: string): number {
  let count = 0;
  for (const char of text) {
    if (!/\s/.test(char)) {
      count += 1;
    }
  }
  return count;
}
