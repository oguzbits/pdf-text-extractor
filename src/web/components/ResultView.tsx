import { useState } from 'react';

import type { ExtractResponse } from '../../shared/contract.js';
import {
  COPY_FEEDBACK_MS,
  formatBytes,
  formatCombinedText,
  triggerTextDownload,
} from '../format.js';
import { PageCard } from './PageCard.js';
import { DocumentStatusBanner } from './StatusBanner.js';

interface ResultViewProps {
  readonly filename: string;
  readonly fileSize: number;
  readonly data: ExtractResponse;
  readonly onReset: () => void;
}

const COPY_ALL_LABEL = {
  idle: 'Copy all',
  copied: 'Copied all',
  failed: 'Copy failed',
} as const;

type CopyStatus = keyof typeof COPY_ALL_LABEL;

interface SummaryActionsProps {
  readonly hasAnyText: boolean;
  readonly copyStatus: CopyStatus;
  readonly onCopyAll: () => void;
  readonly onDownload: () => void;
  readonly onReset: () => void;
}

function SummaryActions(props: SummaryActionsProps) {
  return (
    <div className="summary-bar__actions">
      <button
        type="button"
        className="btn btn--secondary"
        disabled={!props.hasAnyText}
        onClick={props.onCopyAll}
      >
        {COPY_ALL_LABEL[props.copyStatus]}
      </button>
      <button
        type="button"
        className="btn btn--primary"
        disabled={!props.hasAnyText}
        onClick={props.onDownload}
      >
        Download .txt
      </button>
      <button type="button" className="btn btn--ghost" onClick={props.onReset}>
        Clear
      </button>
    </div>
  );
}

export function ResultView({ filename, fileSize, data, onReset }: ResultViewProps) {
  const [copyStatus, setCopyStatus] = useState<CopyStatus>('idle');
  const combinedText = formatCombinedText(data.pages);
  const hasAnyText = data.totalChars > 0;

  const handleCopyAll = async () => {
    try {
      await navigator.clipboard.writeText(combinedText);
      setCopyStatus('copied');
      window.setTimeout(() => setCopyStatus('idle'), COPY_FEEDBACK_MS.SUCCESS);
    } catch {
      setCopyStatus('failed');
      window.setTimeout(() => setCopyStatus('idle'), COPY_FEEDBACK_MS.FAILED);
    }
  };

  return (
    <div className="result-view">
      <section className="summary-bar" aria-label="Extraction summary">
        <div className="summary-bar__info">
          <div className="summary-bar__filename">{filename}</div>
          <div className="summary-bar__stats">
            {formatBytes(fileSize)} &middot; {data.totalPages}{' '}
            {data.totalPages === 1 ? 'page' : 'pages'} &middot;{' '}
            {data.totalChars.toLocaleString('en-US')} characters
          </div>
        </div>
        <SummaryActions
          hasAnyText={hasAnyText}
          copyStatus={copyStatus}
          onCopyAll={() => void handleCopyAll()}
          onDownload={() => triggerTextDownload(filename, combinedText)}
          onReset={onReset}
        />
      </section>

      <div className="sr-only" aria-live="polite">
        {copyStatus === 'copied' ? 'Extracted text copied to clipboard.' : ''}
        {copyStatus === 'failed' ? 'Clipboard access failed. Try downloading the .txt file.' : ''}
      </div>

      <DocumentStatusBanner documentStatus={data.documentStatus} scannedPages={data.scannedPages} />

      <div className="pages-list">
        {data.pages.map((page) => (
          <PageCard key={page.pageNumber} page={page} />
        ))}
      </div>
    </div>
  );
}
