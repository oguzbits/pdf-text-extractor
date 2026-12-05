import { useState } from 'react';

import { type ExtractedPage, PAGE_STATUS, type PageStatus } from '../../shared/contract.js';
import { COPY_FEEDBACK_MS } from '../format.js';

interface PageCardProps {
  readonly page: ExtractedPage;
}

const BADGE_LABEL: Record<PageStatus, string> = {
  [PAGE_STATUS.TEXT]: 'Text',
  [PAGE_STATUS.EMPTY]: 'Blank',
  [PAGE_STATUS.SCANNED]: 'Scanned',
};

const EMPTY_PLACEHOLDER: Record<PageStatus, string> = {
  [PAGE_STATUS.TEXT]: '',
  [PAGE_STATUS.EMPTY]: 'No text on this blank page.',
  [PAGE_STATUS.SCANNED]: 'Image-only scanned page without an embedded text layer.',
};

const COPY_LABEL = {
  idle: 'Copy page',
  copied: 'Copied',
  failed: 'Copy failed',
} as const;

export function PageCard({ page }: PageCardProps) {
  const [copyState, setCopyState] = useState<keyof typeof COPY_LABEL>('idle');

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(page.text);
      setCopyState('copied');
      window.setTimeout(() => setCopyState('idle'), COPY_FEEDBACK_MS.SUCCESS);
    } catch {
      setCopyState('failed');
      window.setTimeout(() => setCopyState('idle'), COPY_FEEDBACK_MS.FAILED);
    }
  };

  return (
    <section className="page-card" aria-label={`Page ${page.pageNumber}`}>
      <header className="page-card__header">
        <div className="page-card__title-group">
          <h2 className="page-card__title">Page {page.pageNumber}</h2>
          <span className={`badge badge--${page.status}`}>{BADGE_LABEL[page.status]}</span>
          <span className="page-card__count">{page.charCount.toLocaleString('en-US')} chars</span>
        </div>

        <button
          type="button"
          className="btn btn--ghost"
          disabled={page.text.length === 0}
          onClick={() => void handleCopy()}
        >
          {COPY_LABEL[copyState]}
        </button>
      </header>

      {page.text.length > 0 ? (
        <pre className="page-card__content">{page.text}</pre>
      ) : (
        <p className="page-card__empty">{EMPTY_PLACEHOLDER[page.status]}</p>
      )}
    </section>
  );
}
