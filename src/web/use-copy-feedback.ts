import { useEffect, useRef, useState } from 'react';

import { COPY_FEEDBACK_MS } from './format.js';

export type CopyFeedbackState = 'idle' | 'copied' | 'failed';

export function useCopyFeedback() {
  const [status, setStatus] = useState<CopyFeedbackState>('idle');
  const timerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  const scheduleReset = (delayMs: number) => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      if (mountedRef.current) {
        setStatus('idle');
      }
    }, delayMs);
  };

  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      if (!mountedRef.current) {
        return;
      }
      setStatus('copied');
      scheduleReset(COPY_FEEDBACK_MS.SUCCESS);
    } catch {
      if (!mountedRef.current) {
        return;
      }
      setStatus('failed');
      scheduleReset(COPY_FEEDBACK_MS.FAILED);
    }
  };

  return { status, copyText };
}
