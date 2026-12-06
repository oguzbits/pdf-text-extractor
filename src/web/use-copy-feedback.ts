import { useEffect, useRef, useState } from 'react';

import { COPY_FEEDBACK_MS } from './format.js';

export type CopyFeedbackState = 'idle' | 'copied' | 'failed';

export function useCopyFeedback() {
  const [status, setStatus] = useState<CopyFeedbackState>('idle');
  const timerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    },
    []
  );

  const scheduleReset = (delayMs: number) => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setStatus('idle');
    }, delayMs);
  };

  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setStatus('copied');
      scheduleReset(COPY_FEEDBACK_MS.SUCCESS);
    } catch {
      setStatus('failed');
      scheduleReset(COPY_FEEDBACK_MS.FAILED);
    }
  };

  return { status, copyText };
}
