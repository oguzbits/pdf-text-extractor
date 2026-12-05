import { ResultView } from './components/ResultView.js';
import { ErrorBanner } from './components/StatusBanner.js';
import { UploadZone } from './components/UploadZone.js';
import { formatBytes } from './format.js';
import { usePdfExtraction } from './use-pdf-extraction.js';

export function App() {
  const { state, extractFile, reset } = usePdfExtraction();
  const isLoading = state.phase === 'loading';

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="app-header__eyebrow">Local &middot; In-Memory &middot; No Data Stored</div>
        <h1 className="app-header__title">PDF Text Extractor</h1>
        <p className="app-header__subtitle">
          Upload a PDF document to extract page-by-page plain text you can copy or download as{' '}
          <code>.txt</code>.
        </p>
      </header>

      <main className="app-main">
        <UploadZone disabled={isLoading} onSelectFile={(file) => void extractFile(file)} />

        {state.phase === 'loading' ? (
          <div className="status-card" role="status" aria-live="polite">
            <div className="status-card__info">
              <span className="spinner" aria-hidden="true" />
              <span>
                Extracting text from <strong>{state.filename}</strong> (
                {formatBytes(state.fileSize)}
                )&hellip;
              </span>
            </div>
            <button type="button" className="btn btn--ghost" onClick={reset}>
              Cancel
            </button>
          </div>
        ) : null}

        {state.phase === 'error' ? (
          <ErrorBanner
            filename={state.filename}
            code={state.code}
            message={state.message}
            onReset={reset}
            {...(state.requestId !== undefined ? { requestId: state.requestId } : {})}
          />
        ) : null}

        {state.phase === 'success' ? (
          <ResultView
            filename={state.filename}
            fileSize={state.fileSize}
            data={state.data}
            onReset={reset}
          />
        ) : null}
      </main>
    </div>
  );
}
