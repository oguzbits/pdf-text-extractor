import type { ExtractResponse } from '../../shared/contract.js';
import { formatBytes, formatCombinedText, triggerTextDownload } from '../format.js';
import { type CopyFeedbackState, useCopyFeedback } from '../use-copy-feedback.js';
import { PageCard } from './PageCard.js';
import { DocumentStatusBanner } from './StatusBanner.js';

interface ResultViewProps {
  readonly filename: string;
  readonly fileSize: number;
  readonly data: ExtractResponse;
  readonly onReset: () => void;
}

const COPY_ALL_LABEL: Record<CopyFeedbackState, string> = {
  idle: 'Copy all',
  copied: 'Copied all',
  failed: 'Copy failed',
};

interface SummaryActionsProps {
  readonly hasAnyText: boolean;
  readonly copyStatus: CopyFeedbackState;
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
  const { status: copyStatus, copyText } = useCopyFeedback();
  const hasAnyText = data.totalChars > 0;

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
          onCopyAll={() => void copyText(formatCombinedText(data.pages))}
          onDownload={() => triggerTextDownload(filename, formatCombinedText(data.pages))}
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
