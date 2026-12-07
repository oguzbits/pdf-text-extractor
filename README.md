# PDF Text Extractor

[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-6%20strict-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Hono](https://img.shields.io/badge/Hono-4-E36002?logo=hono&logoColor=white)](https://hono.dev/)
[![PDF.js](https://img.shields.io/badge/unpdf-PDF.js%206.5-1F2937)](https://github.com/unjs/unpdf)
[![Node](https://img.shields.io/badge/Node-%E2%89%A524-339933?logo=nodedotjs&logoColor=white)](https://nodejs.org/)

A small, privacy-first full-stack web application that extracts plain text from uploaded PDF documents page by page — locally, in memory, with zero external APIs or persistence.

> **User Story:** As a customer, I want to be able to get the text content of a PDF so that I don't have to copy it by myself.

## What it does

- **Web interface:** Accessible drag-and-drop and file-picker upload, loading state with `Cancel` abort, dismissible error banners, per-page plain-text view with `Clear`, copy-page, copy-all, and UTF-8 `.txt` download with explicit page markers (`--- Page N ---`).
- **Local deterministic parsing:** Built on `unpdf@2.2.3` (bundling Mozilla PDF.js `6.5.438`, zero native dependencies, no LLMs, no outbound calls).
- **Readable layout & German text fidelity:** Geometry-based line/paragraph reconstruction (baseline grouping, horizontal word-gap recovery, adaptive `\n\n` paragraph breaks), Unicode NFC normalization (`ä, ö, ü, Ä, Ö, Ü, ß, §, €`), Wingdings/Symbol PUA checkbox/bullet mapping (`☐`, `☑`, `☒`, `•`), control-character/BOM/soft-hyphen cleanup, and verbatim preservation of hard line-break hyphens to avoid corrupting German compound words.
- **Filled forms & annotations:** Extracts visible `FreeText` and AcroForm text/choice `Widget` values alongside page body text while excluding `Hidden` and `NoView` annotations.
- **Page-level scan & blank detection:** Distinguishes `text`, `empty` (blank), and `scanned` (image-only) pages, reporting `partial_scan` warnings with affected page numbers for hybrid contracts while still extracting digital and OCR-layered pages.
- **In-memory only & hardened:** Never writes uploaded bytes or text to disk, validates `%PDF-` magic bytes + `.pdf` extension, isolates parsing inside `node:worker_threads` with hard timeouts and V8 heap limits, and logs only allowlisted operational metadata.

_Intentionally out of scope:_ OCR for image-only scans, password unlocking, 2D table/column layout reconstruction, persistence, and cloud deployment. Full scope: [docs/scope.md](docs/scope.md).

## Tech stack

Only **6 pinned runtime dependencies** (`unpdf`, `hono`, `@hono/node-server`, `zod`, `react`, `react-dom`) — no UI component framework or query library overhead for a single-screen upload workflow.

| Layer                | Technology                                                                                                                                                                                       |
| :------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Frontend             | [React 19](https://react.dev/) (with React Compiler), [Vite 8](https://vite.dev/), plain CSS design tokens, native `fetch` + `AbortController`                                                   |
| Backend              | [Hono 4](https://hono.dev/) (`@hono/node-server`), `node:worker_threads` isolation, allowlisted JSON stdout logger                                                                               |
| PDF Engine           | [unpdf 2.2.3](https://github.com/unjs/unpdf) (MIT, bundles Mozilla PDF.js `6.5.438`, zero native deps)                                                                                           |
| Contracts & Quality  | [Zod 4](https://zod.dev/) SSOT in `src/shared`, strict TypeScript 6, ESLint 10 (`no-restricted-imports` layer guards), Prettier, Vitest 5, `pdfkit` synthetic fixtures, Husky, GitHub Actions CI |
| Container (optional) | Multi-stage `node:24-alpine` non-root `Dockerfile`, verified with `docker run --read-only`                                                                                                       |

## Architecture

```mermaid
flowchart LR
  subgraph Browser["Browser (React 19 SPA)"]
    UI["UploadZone / ResultView (plain text only)"]
  end

  subgraph Server["Node.js Process (In-Memory Only)"]
    API["Hono API (secureHeaders, bodyLimit, X-Request-Id)"]
    Val["validatePdfUpload (%PDF- offset 0, .pdf, size)"]
    Worker["worker_threads (10s timeout, 256MB V8 heap cap, max 3)"]
    Core["src/core (unpdf 2.2.3, geometry assembly, visible annotations, lazy inspectPages)"]
    Log["JSON Logger (allowlisted metadata only)"]
  end

  Shared["src/shared (Zod schemas, error codes, LIMITS)"]

  UI -- "POST /api/extract (multipart)" --> API
  API --> Val
  Val --> Worker
  Worker --> Core
  API --> Log
  Shared -. "contract" .- UI
  Shared -. "contract" .- API
  Shared -. "limits" .- Core
```

### Request lifecycle (`POST /api/extract`)

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as Hono API
  participant W as Worker Thread
  participant C as Pure Core (unpdf)

  B->>A: POST /api/extract (multipart file)
  A->>A: Enforce streaming bodyLimit + %PDF- magic bytes + .pdf
  alt Invalid / empty / oversized
    A-->>B: 400 / 413 / 415 ApiError + X-Request-Id (no-store)
  else Valid PDF upload
    A->>W: Spawn isolated worker (V8 heap cap, 10s deadline, AbortSignal)
    W->>C: Open PDF (no fetch/XFA/warnings), check numPages <= 50
    C->>C: Assemble lines/paragraphs, visible annotations, NFC & PUA cleanup
    opt Any page below 20 non-whitespace chars
      C->>C: Lazy inspectPages() for scan vs. blank classification
    end
    C-->>W: Typed ExtractResponse (pdf.loadingTask.destroy() in finally)
    W-->>A: Result or typed domain error (terminate worker)
    A->>A: Log metadata only (no filename, no text)
    A-->>B: 200 JSON (Cache-Control: no-store) or mapped 408/422/429
  end
```

### Project structure

Layer boundaries are enforced deterministically via ESLint `no-restricted-imports`:

```text
src/
├── shared/   # Zod contracts, inferred types, error/status enums, LIMITS (SSOT)
├── core/     # Pure deterministic validation, geometry assembly, annotations, normalization, PDF extraction
├── server/   # Hono HTTP API, isolated worker_threads runner, allowlisted JSON logger
└── web/      # Thin React + Vite SPA, plain CSS design tokens, Zod-validated fetch
tests/
├── fixtures/ # Deterministic synthetic PDF factory (pdfkit + minimal ASCII PDFs) — zero real PDFs
├── core/     # Unit tests for validation, assembly, annotations, normalization, classification, extraction
├── server/   # HTTP integration & worker timeout/concurrency/cancellation/privacy tests
├── web/      # Download filename sanitization, formatting & client pre-validation tests
└── hooks/    # Deterministic workspace agent-hook guardrail tests
```

## Key decisions

- **Deterministic local parsing over LLMs or agentic workflows:** Verbatim PDF text extraction is a deterministic parsing problem; reading PDF streams locally avoids hallucination/paraphrasing risk, third-party data transfer, token cost, and agent orchestration overhead, while leaving a clean foundation for downstream AI or scan-only OCR.
- **Full-stack Node API + pure core over pure client SPA:** Shows server-side validation, resource isolation, and privacy-safe logging while keeping `src/core` runtime-agnostic (`Uint8Array -> Result`).
- **`unpdf@2.2.3` over `pdf-parse`, `pdf2json`, or `mupdf`:** Ships patched PDF.js `6.5.438` with zero native dependencies, MIT license, and built-in `inspectPages()` for exact image-coverage scan detection.
- **`worker_threads` hard timeouts + V8 `resourceLimits`:** `Promise.race` cannot interrupt CPU-bound parsing or contain decompression bombs; terminating an isolated worker keeps the HTTP server healthy.
- **Plain-text fidelity over speculative reflow / 2D table heuristics:** Preserves hard line breaks and German compound hyphens (`BGB-Vertrag`, `Vertrags-\nund Nutzungsbedingungen`) verbatim while reconstructing clear `\n\n` paragraph breaks from geometry.
- **Zero UI or query libraries:** Native semantic HTML + plain CSS tokens + a lightweight `fetch`/`AbortController` state machine (compiled with the React 19 Compiler) keep the bundle minimal and readable.

Full rationale and verified sources: [docs/decisions.md](docs/decisions.md) · Build plan: [docs/plan.md](docs/plan.md) · Engineering rules & DoD: [AGENTS.md](AGENTS.md).

## API reference

- `GET /api/health` → `200 { "status": "ok" }`
- `POST /api/extract` (`multipart/form-data`, field `file`, response header `Cache-Control: no-store`)

```bash
curl -sS -F "file=@sample.pdf" http://127.0.0.1:3000/api/extract
```

```json
{
  "totalPages": 2,
  "totalChars": 412,
  "documentStatus": "partial_scan",
  "scannedPages": [2],
  "pages": [
    { "pageNumber": 1, "text": "...", "status": "text", "charCount": 412 },
    { "pageNumber": 2, "text": "", "status": "scanned", "charCount": 0 }
  ]
}
```

Errors return `{ "code", "message", "requestId" }` with matching `X-Request-Id` header and never expose stack traces or raw parser internals.

## Quickstart

### Local (Node.js `>=24` & `pnpm`)

```bash
pnpm install
pnpm dev
```

- Frontend (Vite HMR): `http://localhost:5173` (proxies `/api/*` to the local API)
- Backend API (Hono via `tsx watch`): `http://127.0.0.1:3000`
- Or run them individually with `pnpm dev:api` and `pnpm dev:web`.

Production single-process build:

```bash
pnpm build
pnpm start
# Serves both UI and API same-origin on http://127.0.0.1:3000
```

### Optional: Single-container Docker (`--read-only`)

No `docker-compose` is needed — there are no backing services (no database, cache, or queue). Running with `--read-only` proves the in-memory-only invariant at the OS level:

```bash
docker build -t pdf-text-extractor .
docker run --rm --read-only -p 3000:3000 pdf-text-extractor
# Open http://localhost:3000
```

## Limits, privacy & security

| Guard                 | Default                                                         | HTTP Response                                                     |
| :-------------------- | :-------------------------------------------------------------- | :---------------------------------------------------------------- |
| Max upload file size  | `10 MB` (streaming `bodyLimit` + buffer check)                  | `413 FILE_TOO_LARGE`                                              |
| Max page count        | `50` pages (checked before iterating pages)                     | `422 TOO_MANY_PAGES`                                              |
| Max extracted text    | `2,000,000` characters                                          | `422 CONTENT_TOO_LARGE`                                           |
| Max extraction time   | `10 s` (hard `worker.terminate()`)                              | `408 EXTRACTION_TIMEOUT`                                          |
| Worker V8 heap cap    | `256 MB` old gen / `64 MB` young gen                            | `422 PDF_RESOURCE_LIMIT`                                          |
| Max concurrent parses | `3` in-flight workers (+ `AbortSignal` cancel)                  | `429 TOO_MANY_REQUESTS` (`Retry-After`) / `408 REQUEST_CANCELLED` |
| File type validation  | Non-empty, offset-0 `%PDF-` magic bytes + `.pdf`                | `400 EMPTY_FILE` / `415 UNSUPPORTED_FILE`                         |
| Cross-site uploads    | Reject `Sec-Fetch-Site: cross-site` before reading body         | `403 FORBIDDEN_ORIGIN`                                            |
| HTTP socket timeouts  | `10 s` headers / `30 s` request timeout (Slowloris / Slow-POST) | Connection closed cleanly before stalling workers                 |

- **No persistence:** Uploaded bytes and extracted text exist in RAM only.
- **No content in logs:** JSON logs emit allowlisted operational metadata only (`timestamp`, `requestId`, `event`, `status`, `durationMs`, `byteLength`, `pageCount`, `errorCode`) — never filenames, extracted text, or raw parser errors.
- **HTTP & UI hardening:** Hono `secureHeaders` (strict CSP without `unsafe-eval`, `nosniff`, `DENY`, `no-referrer`), `Cache-Control: no-store` on `POST /api/extract`, `Sec-Fetch-Site: cross-site` Fetch-Metadata upload guard, explicit HTTP `headersTimeout`/`requestTimeout`, same-origin production serving, Unicode Bidi-override & C0/C1 control stripping (prevents visual spoofing), plain-text React rendering only, sanitized `.txt` download filenames, and `URL.revokeObjectURL()`.
- **Synthetic test data & stress verification:** No real, personal, or confidential PDFs are stored in this repository (`*.pdf` is gitignored). All automated tests use deterministic fixtures generated in memory by `tests/fixtures/generate.ts`. In addition, the compiled worker runner was locally stress-tested (ephemerally in `/tmp`, not committed) against 1,180+ public edge-case PDFs from `pdf-association/safedocs`, `py-pdf/sample-files`, and `mozilla/pdf.js` with zero unhandled crashes and verified live V8 heap containment on pathological PDFs.

## Scripts

| Command                                | Purpose                                                                    |
| :------------------------------------- | :------------------------------------------------------------------------- |
| `pnpm dev`                             | Run API (`tsx watch`) and Vite HMR frontend together via `concurrently`    |
| `pnpm dev:api`                         | Run Hono API (`tsx watch`) on `http://127.0.0.1:3000`                      |
| `pnpm dev:web`                         | Run Vite HMR frontend on `http://localhost:5173` (proxies `/api/*`)        |
| `pnpm build`                           | Build production frontend (`dist/web`) and server (`dist/server`)          |
| `pnpm start`                           | Start compiled production server (`dist/server/index.js`)                  |
| `pnpm check`                           | Run `typecheck` (`tsc --noEmit`), `lint` (`eslint .`), and `format:check`  |
| `pnpm test`                            | Run full Vitest suite (core, server, worker, web helpers, fixtures, hooks) |
| `pnpm audit --prod --audit-level=high` | Audit production dependencies                                              |
