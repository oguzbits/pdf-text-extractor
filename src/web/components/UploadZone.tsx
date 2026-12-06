import { type ChangeEvent, type DragEvent, useId, useRef, useState } from 'react';

import { LIMITS } from '../../shared/limits.js';
import { formatBytes } from '../format.js';

interface UploadZoneProps {
  readonly disabled: boolean;
  readonly onSelectFile: (file: File) => void;
}

function UploadIcon() {
  return (
    <svg
      className="upload-zone__icon"
      width="36"
      height="36"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
      <line x1="12" y1="18" x2="12" y2="12" />
      <polyline points="9 15 12 12 15 15" />
    </svg>
  );
}

function isLeavingDropZone(event: DragEvent<HTMLDivElement>): boolean {
  const nextTarget = event.relatedTarget instanceof Node ? event.relatedTarget : null;
  return !event.currentTarget.contains(nextTarget);
}

export function UploadZone({ disabled, onSelectFile }: UploadZoneProps) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);

  const selectFirst = (files: FileList | null) => {
    const file = files?.[0];
    if (file && !disabled) {
      onSelectFile(file);
    }
  };

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    selectFirst(event.target.files);
    event.target.value = '';
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragOver(false);
    selectFirst(event.dataTransfer.files);
  };

  const zoneClass = `upload-zone${isDragOver ? ' upload-zone--active' : ''}${disabled ? ' upload-zone--disabled' : ''}`;

  return (
    <div
      className={zoneClass}
      onDragOver={(e) => {
        e.preventDefault();
        if (!disabled) setIsDragOver(true);
      }}
      onDragLeave={(e) => {
        e.preventDefault();
        if (isLeavingDropZone(e)) setIsDragOver(false);
      }}
      onDrop={handleDrop}
    >
      <input
        ref={inputRef}
        id={inputId}
        className="sr-only"
        type="file"
        accept=".pdf,application/pdf"
        disabled={disabled}
        onChange={handleChange}
      />
      <UploadIcon />
      <p className="upload-zone__title">Drop a PDF file here, or choose one from your device</p>
      <p className="upload-zone__meta">
        PDF only &middot; Up to {formatBytes(LIMITS.MAX_FILE_BYTES)} &middot; Max {LIMITS.MAX_PAGES}{' '}
        pages &middot; Processed in memory only
      </p>
      <button
        type="button"
        className="btn btn--primary"
        disabled={disabled}
        onClick={() => inputRef.current?.click()}
      >
        Select PDF file
      </button>
    </div>
  );
}
