import type { ExtractedPage } from '../shared/contract.js';
import { LIMITS } from '../shared/limits.js';

const DEFAULT_DOWNLOAD_FILENAME = 'extracted-text.txt';

export function sanitizeDownloadFilename(originalName: string): string {
  const base = originalName.replace(/^.*[\\/]/, '').trim();
  const withoutPdf = base.replace(/\.pdf$/i, '');
  const cleaned = withoutPdf
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^[-_.]+|[-_.]+$/g, '')
    .slice(0, LIMITS.MAX_DOWNLOAD_FILENAME_LENGTH - 4);

  return cleaned.length > 0 ? `${cleaned}.txt` : DEFAULT_DOWNLOAD_FILENAME;
}

export function formatCombinedText(pages: readonly ExtractedPage[]): string {
  return pages
    .map((page) => {
      const header = `--- Page ${page.pageNumber} ---`;
      return page.text.length > 0 ? `${header}\n${page.text}` : header;
    })
    .join('\n\n');
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function triggerTextDownload(filename: string, text: string): void {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = sanitizeDownloadFilename(filename);
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
