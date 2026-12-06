import { useEffect, useRef, useState } from 'react';

import { ERROR_CODE, type ErrorCode, type ExtractResponse } from '../shared/contract.js';
import { LIMITS, PDF_FILE_EXTENSION } from '../shared/limits.js';
import { type ExtractionApiResult, extractPdfViaApi } from './api.js';
import { formatBytes } from './format.js';

export type ExtractionState =
  | { readonly phase: 'idle' }
  | { readonly phase: 'loading'; readonly filename: string; readonly fileSize: number }
  | {
      readonly phase: 'success';
      readonly filename: string;
      readonly fileSize: number;
      readonly data: ExtractResponse;
    }
  | {
      readonly phase: 'error';
      readonly filename: string;
      readonly code: ErrorCode;
      readonly message: string;
      readonly requestId?: string;
    };

export interface ClientFileValidationError {
  readonly code: ErrorCode;
  readonly message: string;
}

/**
 * Fast client-side pre-check to avoid uploading obviously empty, oversized, or non-PDF files.
 * The server remains the authoritative security boundary (including %PDF- magic-byte inspection).
 */
export function validateClientFile(
  file: Pick<File, 'name' | 'size'>
): ClientFileValidationError | undefined {
  if (file.size === 0) {
    return {
      code: ERROR_CODE.EMPTY_FILE,
      message: 'The selected file is empty.',
    };
  }
  if (file.size > LIMITS.MAX_FILE_BYTES) {
    return {
      code: ERROR_CODE.FILE_TOO_LARGE,
      message: `The selected file exceeds the maximum allowed size of ${formatBytes(LIMITS.MAX_FILE_BYTES)}.`,
    };
  }
  if (!file.name.trim().toLowerCase().endsWith(PDF_FILE_EXTENSION)) {
    return {
      code: ERROR_CODE.UNSUPPORTED_FILE,
      message: 'Only PDF files (.pdf) are supported.',
    };
  }
  return undefined;
}

function mapApiResultToState(file: File, result: ExtractionApiResult): ExtractionState {
  if (result.ok) {
    return { phase: 'success', filename: file.name, fileSize: file.size, data: result.data };
  }
  return {
    phase: 'error',
    filename: file.name,
    code: result.error.code,
    message: result.error.message,
    ...(result.error.requestId !== undefined ? { requestId: result.error.requestId } : {}),
  };
}

export function usePdfExtraction() {
  const [state, setState] = useState<ExtractionState>({ phase: 'idle' });
  const abortRef = useRef<AbortController | null>(null);

  const cancelInFlight = () => {
    abortRef.current?.abort();
    abortRef.current = null;
  };

  useEffect(() => cancelInFlight, []);

  const extractFile = async (file: File) => {
    cancelInFlight();

    const preCheckError = validateClientFile(file);
    if (preCheckError !== undefined) {
      setState({ phase: 'error', filename: file.name, ...preCheckError });
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setState({ phase: 'loading', filename: file.name, fileSize: file.size });

    try {
      const result = await extractPdfViaApi(file, controller.signal);
      if (!controller.signal.aborted) {
        setState(mapApiResultToState(file, result));
      }
    } catch (error) {
      if (controller.signal.aborted) {
        return;
      }
      if (error instanceof DOMException && error.name === 'AbortError') {
        return;
      }
      setState({
        phase: 'error',
        filename: file.name,
        code: ERROR_CODE.INTERNAL_ERROR,
        message: 'An unexpected client error occurred during upload.',
      });
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
    }
  };

  const reset = () => {
    cancelInFlight();
    setState({ phase: 'idle' });
  };

  return { state, extractFile, reset };
}
