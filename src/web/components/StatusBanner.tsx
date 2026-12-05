import { DOCUMENT_STATUS, type DocumentStatus } from '../../shared/contract.js';

interface DocumentStatusBannerProps {
  readonly documentStatus: DocumentStatus;
  readonly scannedPages: readonly number[];
}

export function DocumentStatusBanner({ documentStatus, scannedPages }: DocumentStatusBannerProps) {
  if (documentStatus === DOCUMENT_STATUS.TEXT) {
    return null;
  }

  if (documentStatus === DOCUMENT_STATUS.SCANNED) {
    return (
      <div className="banner banner--warning" role="status">
        <strong>Scanned PDF detected (no embedded text layer).</strong> This document contains page
        images without extractable text. OCR is intentionally out of scope.
      </div>
    );
  }

  if (documentStatus === DOCUMENT_STATUS.PARTIAL_SCAN) {
    const pageList = scannedPages.join(', ');
    return (
      <div className="banner banner--warning" role="status">
        <strong>Partially scanned document.</strong> Text was extracted from digital pages, but{' '}
        {scannedPages.length === 1 ? `page ${pageList} appears` : `pages ${pageList} appear`} to be
        image-only scans without a text layer (OCR is not enabled).
      </div>
    );
  }

  return (
    <div className="banner banner--neutral" role="status">
      <strong>No text found.</strong> The PDF contains blank pages with neither text nor scanned
      page images.
    </div>
  );
}

interface ErrorBannerProps {
  readonly filename: string;
  readonly message: string;
  readonly code: string;
  readonly requestId?: string;
  readonly onReset: () => void;
}

export function ErrorBanner({ filename, message, code, requestId, onReset }: ErrorBannerProps) {
  return (
    <div className="banner banner--error banner--with-action" role="alert">
      <div className="banner__content">
        <div className="banner__heading">Could not extract text from &ldquo;{filename}&rdquo;</div>
        <p className="banner__body">{message}</p>
        <p className="banner__meta">
          Code: <code>{code}</code>
          {requestId !== undefined ? (
            <>
              {' '}
              &middot; Request ID: <code>{requestId}</code>
            </>
          ) : null}
        </p>
      </div>
      <button type="button" className="btn btn--ghost" onClick={onReset}>
        Clear
      </button>
    </div>
  );
}
