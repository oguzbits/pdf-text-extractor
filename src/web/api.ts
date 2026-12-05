import {
  ApiErrorSchema,
  ERROR_CODE,
  type ErrorCode,
  type ExtractResponse,
  ExtractResponseSchema,
} from '../shared/contract.js';

export interface ExtractionApiFailure {
  readonly code: ErrorCode;
  readonly message: string;
  readonly requestId?: string;
}

export type ExtractionApiResult =
  | { readonly ok: true; readonly data: ExtractResponse }
  | { readonly ok: false; readonly error: ExtractionApiFailure };

async function parseErrorResponse(response: Response): Promise<ExtractionApiFailure> {
  const fallbackRequestId = response.headers.get('x-request-id') ?? undefined;
  try {
    const json: unknown = await response.json();
    const parsed = ApiErrorSchema.safeParse(json);
    if (parsed.success) {
      return parsed.data;
    }
  } catch {
    // Response was not JSON (e.g., proxy or network gateway error).
  }

  return {
    code: ERROR_CODE.INTERNAL_ERROR,
    message: `Extraction request failed with status ${response.status}.`,
    ...(fallbackRequestId !== undefined ? { requestId: fallbackRequestId } : {}),
  };
}

export async function extractPdfViaApi(
  file: File,
  signal: AbortSignal
): Promise<ExtractionApiResult> {
  const formData = new FormData();
  formData.append('file', file);

  let response: Response;
  try {
    response = await fetch('/api/extract', {
      method: 'POST',
      body: formData,
      signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw error;
    }
    return {
      ok: false,
      error: {
        code: ERROR_CODE.INTERNAL_ERROR,
        message: 'Could not reach the extraction server. Please check that it is running.',
      },
    };
  }

  if (!response.ok) {
    return { ok: false, error: await parseErrorResponse(response) };
  }

  const json: unknown = await response.json();
  const parsed = ExtractResponseSchema.safeParse(json);
  if (!parsed.success) {
    return {
      ok: false,
      error: {
        code: ERROR_CODE.INTERNAL_ERROR,
        message: 'The server returned an unexpected response format.',
      },
    };
  }

  return { ok: true, data: parsed.data };
}
