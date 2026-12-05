import { useCallback, useEffect, useRef, useState } from 'react';

import { ERROR_CODE, type ErrorCode, type ExtractResponse } from '../shared/contract.js';
import { extractPdfViaApi } from './api.js';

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

export function usePdfExtraction() {
  const [state, setState] = useState<ExtractionState>({ phase: 'idle' });
  const abortRef = useRef<AbortController | null>(null);

  const cancelInFlight = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
  }, []);

  useEffect(() => cancelInFlight, [cancelInFlight]);

  const extractFile = useCallback(
    async (file: File) => {
      cancelInFlight();
      const controller = new AbortController();
      abortRef.current = controller;

      setState({ phase: 'loading', filename: file.name, fileSize: file.size });

      try {
        const result = await extractPdfViaApi(file, controller.signal);
        if (controller.signal.aborted) {
          return;
        }
        if (result.ok) {
          setState({
            phase: 'success',
            filename: file.name,
            fileSize: file.size,
            data: result.data,
          });
        } else {
          setState({
            phase: 'error',
            filename: file.name,
            code: result.error.code,
            message: result.error.message,
            ...(result.error.requestId !== undefined ? { requestId: result.error.requestId } : {}),
          });
        }
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') {
          return;
        }
        setState({
          phase: 'error',
          filename: file.name,
          code: ERROR_CODE.INTERNAL_ERROR,
          message: 'An unexpected client error occurred during upload.',
        });
      }
    },
    [cancelInFlight]
  );

  const reset = useCallback(() => {
    cancelInFlight();
    setState({ phase: 'idle' });
  }, [cancelInFlight]);

  return { state, extractFile, reset };
}
