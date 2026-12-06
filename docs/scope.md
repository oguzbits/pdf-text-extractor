# Project Scope

## Original User Story

> **AS** a customer
> **I WANT** to be able to get the text content of a PDF
> **SO THAT** I don't have to copy it by myself
>
> **Acceptance criteria:**
>
> - a small web interface allowing to upload a PDF file
> - an output containing the text content of the PDF
>
> _"Please don't upload any personal or confidential data as part of the project."_

## In Scope

1. **Web Interface (`src/web`)**
   - Single-PDF upload via drag-and-drop and accessible file picker (`.pdf`) with fast client-side pre-validation (empty, oversized, non-`.pdf`) backed by authoritative server checks.
   - Clear loading state with `Cancel` abort, dismissible error banners (`Clear`), and document-level status banners (extracted, blank, scanned, or partially scanned).
   - Page-by-page plain-text output showing page number, page status (`text`, `empty`, `scanned`), and character count (no `dangerouslySetInnerHTML`, no auto-linking of extracted URLs).
   - Actions: `Clear` result, copy individual page text, copy full document text, and download UTF-8 `.txt` with explicit page markers (`--- Page N ---`), sanitized filename, and `URL.revokeObjectURL()` cleanup.
2. **Backend API (`src/server`)**
   - `POST /api/extract` (`multipart/form-data`, field `file`) and `GET /api/health`.
   - Content-based validation: non-empty payload, offset-0 `%PDF-` magic-byte signature, and `.pdf` extension agreement (tolerating generic `application/octet-stream` browser MIME types when `.pdf` + `%PDF-` match).
   - Resource & abuse limits (centralized in `src/shared/limits.ts`):
     - Max file size: `10 MB` via streaming `bodyLimit` + buffer check (`413 FILE_TOO_LARGE`)
     - Max page count: `50` pages (`422 TOO_MANY_PAGES`)
     - Max extracted text: `2,000,000` characters (`422 CONTENT_TOO_LARGE`)
     - Max extraction time: `10 s` via `worker_threads` hard termination (`408 EXTRACTION_TIMEOUT`)
     - Worker V8 heap cap: `256 MB` old generation / `64 MB` young generation against decompression bombs (`422 PDF_RESOURCE_LIMIT`)
     - Max concurrent extractions: `3` (`429 TOO_MANY_REQUESTS` with `Retry-After` header), plus immediate worker termination on client disconnect (`AbortSignal` → `408 REQUEST_CANCELLED`)
   - HTTP hardening: Hono `secureHeaders` (strict CSP without `unsafe-eval`, `nosniff`, `DENY`, `no-referrer`), `Cache-Control: no-store` on `POST /api/extract`, `Sec-Fetch-Site: cross-site` rejection (`403 FORBIDDEN_ORIGIN`) before reading multipart bodies, explicit HTTP `headersTimeout` (`10 s`) / `requestTimeout` (`30 s`) against Slowloris/Slow-POST, same-origin serving in production (no wildcard CORS), and safe `INTERNAL_ERROR` fallback without message/stack leakage.
   - In-memory processing only — no disk temp files, no persistence.
   - Structured JSON logging with allowlisted operational metadata only (no text content, no filenames, no raw parser errors).
3. **Pure Extraction Core (`src/core`)**
   - Local, deterministic PDF.js-based text extraction (`unpdf`), zero external APIs or LLMs.
   - Geometry-based line/paragraph reconstruction (`assemblePageText`: baseline grouping, horizontal word-gap recovery, adaptive `\n\n` paragraph breaks) and visible `FreeText`/AcroForm `Widget` annotation extraction (excluding `Hidden` and `NoView` annotations).
   - Accurate German text handling: Unicode NFC normalization (`ä, ö, ü, Ä, Ö, Ü, ß, §, €`), Wingdings/Symbol PUA checkbox/bullet mapping (`☐`, `☑`, `☒`, `•`), C0/C1 control-character, Unicode bidirectional override (`U+202A–U+202E`, `U+2066–U+2069`), and BOM cleanup, soft-hyphen (`\u00AD`) removal, and verbatim preservation of hard line-break hyphens to avoid corrupting compound words.
   - Per-page classification distinguishing `text`, `empty` (no text and no images), and `scanned` (negligible text with image coverage), plus document-level `partial_scan` detection for hybrid PDFs. `inspectPages()` runs lazily only when at least one page falls below the text threshold.
4. **Synthetic Test Suite (`tests/`)**
   - Deterministic, script-generated synthetic PDF fixtures (`pdfkit`) — zero real, personal, or confidential documents.
5. **Reproducibility & Lightweight CI**
   - Husky local hooks (`pre-commit`, `pre-push`).
   - Minimal GitHub Actions CI workflow (`.github/workflows/ci.yml`): SHA-pinned actions, read-only permissions, `pnpm check` (`typecheck`, `lint`, `format:check`), `pnpm test`, `pnpm build`, `pnpm audit --prod --audit-level=high`.
   - Minimal single-container multi-stage `Dockerfile` (`node:24-alpine`, non-root `USER node`, verified with `docker run --read-only`) as an optional zero-toolchain-setup runner for reviewers.

## Out of Scope

- OCR (Tesseract, cloud vision APIs, LLM transcription).
- Password unlocking / interactive decryption of encrypted PDFs (detected and cleanly rejected).
- Multi-file / batch uploads.
- Persistence, databases, user accounts, or authentication.
- Alternative export formats (DOCX, Markdown, JSON) or visual table/column layout reconstruction.
- `docker-compose`, Kubernetes, cloud deployment, or heavy CI security-scanner pipelines (Trivy/Semgrep/Zizmor/k6).

## Assumptions & Guardrails

- Runs locally on Node.js `>=24` with `pnpm` (single package, no monorepo) or optionally via the single-container `Dockerfile`.
- Only PDFs with an embedded text layer (including OCR'd PDFs with an invisible text layer) yield extractable text; pure image scans are reported clearly instead of returning empty output silently.
- Because the target audience is English-speaking, all code, UI labels, comments, and documentation are in English while German document content is explicitly supported and tested.

## Acceptance Criteria & Test Matrix

| #   | Case                              | Synthetic Fixture / Input                                                         | Expected Behavior                                                                                                     |
| :-- | :-------------------------------- | :-------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------- |
| 1   | Normal single-page PDF            | `normal-single-page.pdf`                                                          | HTTP `200`, `documentStatus: 'text'`, `totalPages: 1`, exact text returned; copy & `.txt` download work               |
| 2   | Multi-page PDF                    | `multi-page.pdf` (3 pages)                                                        | HTTP `200`, 3 ordered page entries; UI renders per-page sections and downloads combined `.txt` with page markers      |
| 3   | German text PDF                   | `german-contract.pdf` (`äöüÄÖÜß`, `§`, `€`, NFD accents, `\u00AD`, `BGB-Vertrag`) | HTTP `200`, NFC-normalized umlauts/symbols intact, soft hyphens removed, compound hyphens preserved                   |
| 4   | Empty / blank PDF                 | `empty-blank.pdf` (1 blank page, no text, no images)                              | HTTP `200`, `documentStatus: 'empty'`, `pages[0].status: 'empty'`; UI reports blank PDF (not misclassified as a scan) |
| 5   | Scanned PDF (image-only)          | `scanned-image-only.pdf` (full-page raster image, 0 text)                         | HTTP `200`, `documentStatus: 'scanned'`, `scannedPages: [1]`; UI explains no text layer & OCR out of scope            |
| 6   | Hybrid PDF (text + scan page)     | `hybrid-text-and-scan.pdf` (page 1 text, page 2 image-only)                       | HTTP `200`, `documentStatus: 'partial_scan'`, `scannedPages: [2]`; page 1 text returned + warning banner for page 2   |
| 7   | OCR'd scan (invisible text layer) | `ocr-invisible-layer.pdf` (image + invisible text rendering mode 3)               | HTTP `200`, `documentStatus: 'text'`, text extracted rather than rejected as unextractable scan                       |
| 8   | Password-protected PDF            | `password-protected.pdf` (`userPassword`, AES-256)                                | HTTP `422`, `code: 'PASSWORD_PROTECTED'`; clear UI error, no stack trace                                              |
| 9   | Corrupted / malformed PDF         | `corrupted.pdf` (`%PDF-1.7\n` + invalid bytes)                                    | HTTP `422`, `code: 'CORRUPTED_PDF'`; server remains healthy                                                           |
| 10  | Non-PDF / spoofed extension       | `fake.pdf` (PNG or plain text bytes) and `notes.txt`                              | HTTP `415`, `code: 'UNSUPPORTED_FILE'`; rejected before parser runs                                                   |
| 11  | Generic MIME with valid PDF       | `normal-single-page.pdf` uploaded as `application/octet-stream`                   | HTTP `200`; accepted because `.pdf` extension and `%PDF-` signature agree                                             |
| 12  | 0-byte upload & missing field     | Empty `0`-byte `.pdf` upload; request missing `file` field                        | HTTP `400`, `code: 'EMPTY_FILE'` / `code: 'INVALID_REQUEST'`                                                          |
| 13  | Oversized file                    | In-memory buffer exceeding configured byte limit                                  | HTTP `413`, `code: 'FILE_TOO_LARGE'`; rejected before parser runs                                                     |
| 14  | Too many pages                    | Multi-page PDF exceeding configured page limit                                    | HTTP `422`, `code: 'TOO_MANY_PAGES'`; aborted right after `pdf.numPages` check                                        |
| 15  | Output character limit            | Text exceeding configured `MAX_EXTRACTED_CHARS` override                          | HTTP `422`, `code: 'CONTENT_TOO_LARGE'`; stopped early without unbounded allocation                                   |
| 16  | Extraction timeout                | Slow/stalled worker probe with short test timeout                                 | HTTP `408`, `code: 'EXTRACTION_TIMEOUT'`; worker terminated cleanly                                                   |
| 17  | Concurrency limit                 | Concurrent in-flight requests exceeding `MAX_CONCURRENT_EXTRACTIONS`              | Excess request gets HTTP `429`, `code: 'TOO_MANY_REQUESTS'` + `Retry-After`; slot released after completion           |
| 18  | Privacy & security headers        | Logger spy + response header check across success/error cases                     | Zero log entries contain filenames or document text; `Cache-Control: no-store` and CSP headers present                |
| 19  | Filled forms & hidden annotations | `createAnnotatedFormPdf()` & `createVisibleAndHiddenAnnotationsPdf()`             | Visible `FreeText` and AcroForm `Widget` text/choice values extracted; `Hidden`/`NoView` annotations excluded         |
| 20  | Wingdings PUA symbols             | Synthetic text containing `U+F06F`, `U+F0FE`, `U+F0FD`, `U+F0B7`                  | Idempotently mapped to standard Unicode (`☐`, `☑`, `☒`, `•`)                                                          |
| 21  | Page without `/Contents` stream   | `createNoPageContentsPdf()` (minimal ASCII PDF)                                   | HTTP `200`, `documentStatus: 'empty'`, `pages[0].status: 'empty'`, zero crashes                                       |
