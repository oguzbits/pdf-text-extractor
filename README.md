# PDF Text Extractor

A small, privacy-first full-stack web application that extracts plain text from uploaded PDF documents page by page — locally, in memory, with zero external APIs or persistence.

> **User Story:** As a customer, I want to be able to get the text content of a PDF so that I don't have to copy it by myself.

## Features

- **Web interface:** Accessible drag-and-drop and file-picker upload, loading state with `Cancel` abort, dismissible error banners, per-page plain-text view with `Clear`, copy-page, copy-all, and UTF-8 `.txt` download with explicit page markers (`--- Page N ---`).
- **Local deterministic parsing:** Built on `unpdf@2.2.3` (bundling Mozilla PDF.js `6.5.438`, zero native dependencies, no LLMs, no outbound calls).
- **Readable layout & German text fidelity:** Geometry-based line/paragraph reconstruction (baseline grouping, horizontal word-gap recovery, adaptive `\n\n` paragraph breaks), Unicode NFC normalization (`ä, ö, ü, Ä, Ö, Ü, ß, §, €`), Wingdings/Symbol PUA checkbox/bullet mapping (`☐`, `☑`, `☒`, `•`), control-character/BOM/soft-hyphen cleanup, and verbatim preservation of hard line-break hyphens to avoid corrupting German compound words.
- **Filled forms & annotations:** Extracts visible `FreeText` and AcroForm text/choice `Widget` values alongside page body text while excluding `Hidden` and `NoView` annotations.
- **Page-level scan & blank detection:** Distinguishes `text`, `empty` (blank), and `scanned` (image-only) pages, reporting `partial_scan` warnings with affected page numbers for hybrid contracts while still extracting digital and OCR-layered pages.
- **In-memory only & hardened:** Never writes uploaded bytes or text to disk, validates `%PDF-` magic bytes + `.pdf` extension, isolates parsing inside `node:worker_threads` with hard timeouts and V8 heap limits, and logs only allowlisted operational metadata.

## Quickstart

### Local (Node.js `>=24` & `pnpm`)

```bash
pnpm install
pnpm dev
```

- Frontend (Vite dev server): `http://localhost:5173` (proxies `/api/*` to the local API)
- Backend API (Hono): `http://127.0.0.1:3000`

To run the single-process production build locally:

```bash
pnpm build
pnpm start
# Serves both UI and API same-origin on http://127.0.0.1:3000
```

### Optional: Single-Container Docker (Zero Local Node/pnpm Setup)

No `docker-compose` is needed — there are no backing services (no database, cache, or queue). Running with `--read-only` verifies the in-memory-only guarantee at the OS level:

```bash
docker build -t pdf-text-extractor .
docker run --rm --read-only -p 3000:3000 pdf-text-extractor
# Open http://localhost:3000
```

## Architecture

Single-package TypeScript repository with ESLint-enforced layer boundaries (`no-restricted-imports`):

```text
src/
├── shared/   # Zod contracts, inferred types, error/status enums, LIMITS (SSOT)
├── core/     # Pure deterministic validation, normalization, classification, PDF extraction
├── server/   # Hono HTTP API, isolated worker_threads runner, allowlisted JSON logger
└── web/      # Thin React + Vite SPA, plain CSS design tokens, Zod-validated fetch
tests/
├── fixtures/ # Deterministic synthetic PDF factory (pdfkit) — zero real/personal PDFs
├── core/     # Unit tests for validation, normalization, classification, extraction
├── server/   # HTTP integration & worker isolation/timeout/concurrency/privacy tests
├── web/      # Download filename sanitization & formatting tests
└── hooks/    # Deterministic agent-hook guardrail tests
```

Full scope, architecture decision records (ADRs), and step-by-step plan live in:

- [docs/scope.md](docs/scope.md) — In/Out of scope, assumptions, and 18 acceptance test cases
- [docs/decisions.md](docs/decisions.md) — 8 ADRs covering stack, library comparison, worker isolation, scan classification, German normalization, security, fixtures, and CI/Docker
- [docs/plan.md](docs/plan.md) — Build plan and verification commands
- [AGENTS.md](AGENTS.md) — Engineering standards, security invariants, and Definition of Done

## Limits, Privacy & Security

| Guard                 | Default                                          | HTTP Response                             |
| :-------------------- | :----------------------------------------------- | :---------------------------------------- |
| Max upload file size  | `10 MB` (streaming `bodyLimit` + buffer check)   | `413 FILE_TOO_LARGE`                      |
| Max page count        | `50` pages (checked before iterating pages)      | `422 TOO_MANY_PAGES`                      |
| Max extracted text    | `2,000,000` characters                           | `422 CONTENT_TOO_LARGE`                   |
| Max extraction time   | `10 s` (hard `worker.terminate()`)               | `408 EXTRACTION_TIMEOUT`                  |
| Worker V8 heap cap    | `256 MB` old gen / `64 MB` young gen             | `422 PDF_RESOURCE_LIMIT`                  |
| Max concurrent parses | `3` in-flight workers (+ `AbortSignal` cancel)   | `429 TOO_MANY_REQUESTS`                   |
| File type validation  | Non-empty, offset-0 `%PDF-` magic bytes + `.pdf` | `400 EMPTY_FILE` / `415 UNSUPPORTED_FILE` |

- **No persistence:** Uploaded bytes and extracted text exist in RAM only.
- **No content in logs:** JSON logs emit allowlisted operational metadata only (`timestamp`, `requestId`, `event`, `status`, `durationMs`, `byteLength`, `pageCount`, `errorCode`) — never filenames, extracted text, or raw parser errors.
- **HTTP & UI hardening:** Hono `secureHeaders` (strict CSP without `unsafe-eval`, `nosniff`, `DENY`, `no-referrer`), `Cache-Control: no-store` on `POST /api/extract`, same-origin production serving, plain-text React rendering only, sanitized `.txt` download filenames, and `URL.revokeObjectURL()`.
- **Synthetic test data only:** No real, personal, or confidential PDFs are stored in this repository (`*.pdf` is gitignored). All automated tests use deterministic fixtures generated in memory by `tests/fixtures/generate.ts`. In addition, the compiled worker runner was locally stress-tested (ephemerally in `/tmp`, not committed) against 1,180+ public edge-case PDFs from `pdf-association/safedocs`, `py-pdf/sample-files`, and `mozilla/pdf.js` with zero unhandled crashes and verified live V8 heap containment on pathological PDFs.
- **Known scope boundaries:** OCR for image-only scans and 2D table/column layout reconstruction (e.g., Markdown tables for nested pricing schedules) are intentionally out of scope — table cells are extracted as plain text in reading order, preserving text fidelity without brittle layout heuristics.

## Scripts

| Command                                | Purpose                                                                    |
| :------------------------------------- | :------------------------------------------------------------------------- |
| `pnpm dev`                             | Run API (`tsx watch`) and Vite frontend together                           |
| `pnpm build`                           | Build production frontend (`dist/web`) and server (`dist/server`)          |
| `pnpm start`                           | Start compiled production server (`dist/server/index.js`)                  |
| `pnpm check`                           | Run `typecheck` (`tsc --noEmit`), `lint` (`eslint .`), and `format:check`  |
| `pnpm test`                            | Run full Vitest suite (core, server, worker, web helpers, fixtures, hooks) |
| `pnpm audit --prod --audit-level=high` | Audit production dependencies                                              |
