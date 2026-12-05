const CODE_TAB = 0x09;
const CODE_LF = 0x0a;
const CODE_CONTROL_MAX = 0x1f;
const CODE_DEL = 0x7f;
const CODE_SOFT_HYPHEN = 0x00ad;
const CODE_BOM = 0xfeff;

function stripDisallowedChars(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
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
 * - strips control characters, BOM, and soft hyphens (\u00AD)
 * - preserves hard hyphens at line breaks verbatim
 * - strips trailing spaces/tabs per line and collapses 3+ blank lines
 */
export function normalizePageText(raw: string): string {
  const normalized = stripDisallowedChars(raw.replace(/\r\n?/g, '\n').normalize('NFC'));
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
