# Architecture Decision Records

All library versions, licenses, APIs, and security advisories below were verified on **2026-12-05** against the npm registry, official package repositories, and public CVE disclosures.

## Summary

| ID     | Topic                                 | Decision                                                                                                            |
| :----- | :------------------------------------ | :------------------------------------------------------------------------------------------------------------------ |
| ADR-01 | Deterministic Parsing vs. LLM / Agent | Deterministic local PDF parsing; no LLMs, vision APIs, or agentic orchestration                                     |
| ADR-02 | Architecture & Stack                  | Single-package TS full-stack: Hono API + React/Vite UI, plain CSS, native `fetch` (6 runtime deps)                  |
| ADR-03 | PDF Extraction Engine                 | `unpdf@2.2.3` (MIT, bundles `pdfjs-dist@6.5.438`)                                                                   |
| ADR-04 | Worker Isolation & Limits             | Node `worker_threads` with hard timeout, V8 `resourceLimits`, and `AbortSignal`                                     |
| ADR-05 | Scan & Blank Page Detection           | Page-level `text` / `empty` / `scanned` + lazy `inspectPages()` + `partial_scan`                                    |
| ADR-06 | Layout, Annotations & Normalization   | Geometry line/paragraph assembly, visible `FreeText`/`Widget` annotations (no `Hidden`/`NoView`), NFC + PUA mapping |
| ADR-07 | Privacy, HTTP & Validation            | In-memory only, `%PDF-` magic bytes, allowlisted logs, `secureHeaders`, `no-store`                                  |
| ADR-08 | Synthetic Test Fixtures               | `pdfkit@0.21.0` deterministic fixture generator                                                                     |
| ADR-09 | CI, Docker & Deterministic Guardrails | Minimal GitHub Actions CI, single `Dockerfile` (`--read-only`), ESLint import guards, `.agents/hooks.json`          |

---

## ADR-01: Deterministic Local Parsing over LLMs & Agentic Workflows

- **Decision:** Implement PDF text extraction as a single, deterministic, local parsing pipeline (`Uint8Array -> ExtractResponse`) with zero LLM calls, zero external vision APIs, and zero agentic orchestration.
- **Rejected Alternatives:**
  - _Multimodal LLM or cloud vision API transcription:_ Probabilistic generation risks silent paraphrasing, omitted clauses, or altered numbers/dates in verbatim document text; transmits potentially confidential files to third-party infrastructure (privacy, DPA, and API-key overhead); adds high latency, per-token cost, and context-window limits for text that born-digital PDFs already encode deterministically.
  - _Agentic workflow (planner / tool-calling / self-critique loop):_ Multi-step agent orchestration fits open-ended reasoning tasks with ambiguous branching — not a single-step, well-specified data transformation (`bytes -> page text`). Introducing an agent loop adds non-determinism, failure modes, latency, and complexity without improving extraction accuracy.
- **Rationale:** Verbatim text extraction from a PDF text layer is fundamentally a deterministic parsing problem: local parsing runs in milliseconds at zero marginal cost, produces reproducible and auditable output, and preserves strict in-memory privacy with zero outbound network traffic. This also draws a clean architectural boundary for future product stages: LLMs or agentic workflows belong _downstream_ on top of this deterministic text layer (e.g., structured contract-field extraction with source citations) or as a targeted OCR/vision fallback invoked solely for pages explicitly classified as `scanned` (ADR-05).
- **Sources:**
  - Project scope & privacy requirements (`docs/scope.md`)
  - PDF 1.7 Specification (ISO 32000-1 §9, Text — deterministic content-stream text operators)

---

## ADR-02: Single-Package Full-Stack (Hono + React/Vite, Zero UI/Query Libraries)

- **Decision:** Build a single-package TypeScript project with only 6 runtime dependencies (`unpdf`, `hono`, `@hono/node-server`, `zod`, `react`, `react-dom`): Hono Node.js API (`src/server` with dependency-injected `createApp(deps)`, `X-Request-Id` correlation, `Retry-After` on `429`, and graceful `SIGTERM`/`SIGINT` connection draining), pure extraction core (`src/core`), shared Zod contracts (`src/shared`), and a React 19 + Vite 8 frontend (`src/web`) compiled with the React Compiler (`babel-plugin-react-compiler` via `@rolldown/plugin-babel` — zero extra runtime dependencies), using plain CSS design tokens, native `fetch` + `AbortController`, client-side file pre-validation, and an explicit discriminated-union state machine (`idle | loading | success | error`).
- **Rejected Alternatives:**
  - _Pure client-side SPA with `pdf.js`:_ Strong privacy story (bytes stay in browser), but omits backend architecture, server-side boundary validation, resource/concurrency limits, and structured logging — weak signal for a Full Stack role, plus browser worker/CMap bundling complexity.
  - _Multi-package pnpm monorepo (`apps/*`, `packages/*`):_ Unnecessary tooling overhead for a ~15-file single-purpose project.
  - _UI component libraries & Tailwind (ShadCN, Radix UI, Base UI, `lucide-react`):_ The UI uses native semantic elements only (file input, dropzone, buttons, status banners, plain-text page cards) — no modals, comboboxes, popovers, or menus that justify a primitive library or Tailwind toolchain.
  - _TanStack Query / `axios` / `react-router`:_ There is exactly one uncached mutation (`POST /api/extract`) on a single screen; a small `fetch` + `AbortController` + Zod-validated hook is simpler, smaller, and easier to reason about.
- **Rationale:** Demonstrates end-to-end full-stack engineering and strict scope discipline while keeping setup minimal (`pnpm install`, then `pnpm dev:api` + `pnpm dev:web`, or `pnpm build && pnpm start`). Keeping `src/core` completely runtime-agnostic (`Uint8Array -> Result`) preserves the option to run extraction client-side later without rewriting core logic.
- **Sources:**
  - Hono (`hono@4.13.23`, `@hono/node-server@2.1.11`, MIT) — npm registry
  - React (`react@19.3.1`, `react-dom@19.3.1`, MIT) & Vite (`vite@8.4.1`, MIT) — npm registry
  - Zod (`zod@4.6.7`, MIT) — npm registry

---

## ADR-03: PDF Extraction Library — `unpdf@2.2.3`

- **Decision:** Pin `unpdf@2.2.3` (MIT) using its bundled serverless PDF.js build (`pdfjs-dist@6.5.438`). Use `getDocumentProxy(data, { maxImageSize: 16_777_216, useWorkerFetch: false, enableXfa: false, disableFontFace: true, verbosity: 0 })` (PDF.js v6 removed `eval()` / `isEvalSupported` altogether), check `pdf.numPages` before extraction, extract and normalize page-by-page while enforcing `MAX_EXTRACTED_CHARS`, lazily call `inspectPages(pdf)` only when low-text pages exist, and always release resources via `pdf.loadingTask.destroy()`.
- **Rejected Alternatives:**
  - _Direct `pdfjs-dist@6.5.438` (Apache-2.0):_ Good alternative (and supports Node `>=22.13`), but requires manual worker configuration and custom operator-list walking to measure image coverage for scan detection.
  - _`pdf-parse@2.4.5` (Apache-2.0):_ Last modified 2025-10-29; hard-depends on outdated `pdfjs-dist@5.4.296` and native binary `@napi-rs/canvas@0.1.80`.
  - _`pdf2json@4.1.1` (Apache-2.0):_ Node-only PDF.js fork with historical CVE baggage (CVE-2020-19463..19475, CVE-2024-28699) and awkward URL-encoded JSON output.
  - _`mupdf@1.28.6` (AGPL-3.0-or-later):_ Copyleft license incompatible with typical commercial SaaS usage without a paid commercial license.
- **Rationale:** `unpdf@2.2.3` (updated 2026-11-26) ships zero native dependencies, bundles `pdfjs-dist@6.5.438` with the viewer/scripting layer stripped (free of CVE-2024-4367 `<4.2.67` and CVE-2026-16633 `>=5.6.83 <6.2.108`), and provides `inspectPages()` out of the box for exact union image-coverage and invisible-OCR-text measurement. Trade-off: requires Node.js `>=24` (ESM-only), mitigated by `.nvmrc`, `package.json#engines`, and the optional `Dockerfile` (ADR-09).
- **Sources:**
  - `unpdf@2.2.3` (`github.com/unjs/unpdf`: `package.json`, `README.md`, `src/utils.ts`, `src/text.ts`, `src/inspect.ts`)
  - `pdfjs-dist@6.5.438` (`mozilla.github.io/pdf.js`, npm registry)
  - Security advisories: CVE-2024-4367 (NVD / Snyk), CVE-2026-16633 (Snyk / Kodem Security)
  - npm registry metadata for `pdf-parse@2.4.5`, `pdf2json@4.1.1`, `mupdf@1.28.6`

---

## ADR-04: Worker Isolation, Hard Timeouts, Memory Caps & Cancellation

- **Decision:** Run PDF parsing in a dedicated Node.js `node:worker_threads` worker per request (bounded by `MAX_CONCURRENT_EXTRACTIONS = 3`, with zero-copy `transferList` handoff of the isolated buffer copy) with:
  1. Hard timeout termination (`worker.terminate()` after `10 s` → `EXTRACTION_TIMEOUT`),
  2. V8 memory cap (`resourceLimits: { maxOldGenerationSizeMb: 256, maxYoungGenerationSizeMb: 64 }`) to contain PDF decompression bombs without crashing the main server,
  3. Immediate worker termination on client disconnect (`AbortSignal` from `req.raw.signal` → distinct `REQUEST_CANCELLED` code for clean timeout vs. cancellation observability),
  4. Explicit worker entry resolution that works cleanly in both TypeScript dev/test (`tsx`/Vitest) and compiled production JS (`dist/`).
- **Rejected Alternatives:**
  - _`Promise.race([extract(), sleep(timeout)])` on the main event loop:_ Cannot interrupt CPU-bound synchronous parsing or isolate V8 OOMs; a pathological PDF stalls or crashes the HTTP server.
  - _External job queue / separate microservice:_ Out of scope and disproportionate for a lightweight synchronous upload tool.
- **Rationale:** `unpdf`'s serverless build runs in-process without a PDF.js worker thread, as explicitly noted in its "Process Untrusted PDFs" documentation. Wrapping `src/core/extract-pdf.ts` in a small `node:worker_threads` runner guarantees true preemption, memory containment, and event-loop responsiveness using Node stdlib only.
- **Sources:**
  - `unpdf` README ("Process Untrusted PDFs" section, `github.com/unjs/unpdf`)
  - Node.js `node:worker_threads` documentation (`WorkerOptions.resourceLimits`, `worker.terminate`)

---

## ADR-05: Page-Level Scan, Empty, and Hybrid Classification (with Lazy `inspectPages`)

- **Decision:** First extract normalized text per page (`extractText`). Only when at least one page has fewer than `MIN_TEXT_CHARS` (`20` non-whitespace characters) call `inspectPages(pdf)` to measure `imageCount` and `imageCoverage` (`0..1`), classifying each page as `'text'`, `'empty'`, or `'scanned'` and the document as `'text'`, `'partial_scan'`, `'scanned'`, or `'empty'`.
- **Rejected Alternatives:**
  - _Whole-document binary check (`totalText < threshold -> scanned`):_ Misclassifies blank PDFs as scans and silently drops scanned signature/annex pages inside mostly digital contracts.
  - _Calling `inspectPages()` unconditionally on every PDF:_ Forces PDF.js operator-list evaluation and image decoding (JBIG2/OpenJPEG) even on purely digital text PDFs, increasing latency, memory usage, and parser attack surface.
  - _Raw byte regex scan for `/Subtype /Image`:_ Unreliable on compressed object streams and cannot measure page coverage or per-page attribution.
- **Rationale:** Real business documents (especially contracts) frequently combine digital text pages with scanned signature pages or annexes. Lazy `inspectPages()` gives fast, low-surface extraction for born-digital PDFs while still accurately identifying scans, blank pages, and hybrid documents. Pages with an invisible OCR layer still yield extracted text (`>= MIN_TEXT_CHARS` or non-empty) and are returned rather than rejected.
- **Sources:**
  - `unpdf` `src/inspect.ts` (`PageInspection`: `textLength`, `invisibleTextLength`, `imageCount`, `imageCoverage`)

---

## ADR-06: Line/Paragraph Reconstruction & German Text Normalization

- **Decision:** Reconstruct lines and paragraphs deterministically from PDF.js `TextItem` geometry (`assemblePageText`: baseline Y grouping tolerant of superscripts, horizontal X-gap word-space recovery, and adaptive `\n\n` paragraph breaks using the page's median line spacing with a `1.6x` font-size floor), and append visible filled PDF `FreeText` and AcroForm `Widget` text/choice annotation values (`extract-annotations.ts`, excluding `Hidden` `0x02` and `NoView` `0x20` annotations) ordered top-to-bottom. Then apply a pure, idempotent `normalizePageText()` pipeline: normalize line endings (`\r\n`/`\r` → `\n`), strip C0/C1 control characters, Unicode bidirectional override characters (`U+202A–U+202E`, `U+2066–U+2069`, preventing visual spoofing), and BOM (preserving `\t` and `\n`), map common Windows Wingdings/Symbol Private Use Area checkboxes/bullets (`U+F06F`, `U+F0FE`, `U+F0FD`, `U+F0B7`, etc.) to standard Unicode (`☐`, `☑`, `☒`, `•`), normalize Unicode to **NFC** (`.normalize('NFC')`), remove soft hyphens (`\u00AD`), and collapse 3+ consecutive newlines to `\n\n`. Preserve hard line breaks and hard hyphens (`-`) verbatim.
- **Rejected Alternatives:**
  - _Global regex de-hyphenation (`-\n` → `""`):_ Silently corrupts valid German compound words and suspended hyphens (`BGB-Vertrag`, `E-Mail`, `Vertrags-\nund Nutzungsbedingungen`).
  - _No normalization at all:_ Leaves decomposed NFD umlauts (`a` + `\u0308`) and soft hyphens in copied/downloaded text, breaking search and copy-paste reliability.
- **Rationale:** In contract and document-verification workflows, text fidelity matters more than speculative word joining. NFC normalization + soft-hyphen removal guarantees clean German umlauts (`äöüÄÖÜß`) without risking semantic corruption of legal compound terms.
- **Sources:**
  - Unicode Standard Annex #15 (Normalization Forms — NFC)

---

## ADR-07: Privacy, Content-Based Validation, HTTP & UI Hardening

- **Decision:**
  - Buffer uploads strictly in memory via Hono streaming `bodyLimit` + Web `FormData` + explicit byte-length checks (never trust `Content-Length` alone; never write to OS temp dirs or disk).
  - Validate files with a pure zero-dependency check requiring `bytes.length > 0`, exact `%PDF-` magic bytes (`0x25 0x50 0x44 0x46 0x2D`) at offset 0, and `.pdf` extension agreement (accepting generic `application/octet-stream` MIME types when extension + signature match).
  - Cap total extracted text at `MAX_EXTRACTED_CHARS = 2_000_000` to prevent JSON/browser DoS from small PDFs with repeated streams.
  - Apply Hono `secureHeaders` (strict CSP without `unsafe-eval`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`), `Cache-Control: no-store` on `POST /api/extract`, a Fetch-Metadata guard rejecting `Sec-Fetch-Site: cross-site` uploads (`403 FORBIDDEN_ORIGIN`) before reading multipart bodies, explicit Node HTTP `headersTimeout` (`10 s`) and `requestTimeout` (`30 s`) against Slowloris/Slow-POST, same-origin static serving via `serveStatic` (no wildcard CORS), and a fallback error handler returning only `{ code: 'INTERNAL_ERROR', requestId }`.
  - Emit structured single-line JSON logs containing only allowlisted metadata (`timestamp`, `requestId`, `event`, `status`, `durationMs`, `byteLength`, `pageCount`, `errorCode`).
  - Render extracted text in React strictly as plain text nodes (never `dangerouslySetInnerHTML`, never auto-link extracted URLs), sanitize `.txt` download filenames to `[a-zA-Z0-9._-]`, and call `URL.revokeObjectURL()`.
- **Rejected Alternatives:**
  - _`file-type` npm package:_ Unnecessary dependency when only PDF is accepted.
  - _Disk-based multipart middleware (`multer` diskStorage):_ Violates the in-memory-only privacy constraint.
  - _Logging filenames or `error.message`:_ Filenames often contain PII (e.g., person or counterparty names) and parser messages can echo document fragments.
- **Rationale:** Defense-in-depth across upload, parser, response headers, logging, and browser rendering with minimal code and zero extra third-party runtime dependencies.
- **Sources:**
  - PDF 1.7 Specification (ISO 32000-1 §7.5.2, File Header)
  - Hono built-in `bodyLimit`, `secureHeaders`, and `serveStatic` middleware docs

---

## ADR-08: Synthetic Test Fixture Generation with `pdfkit@0.21.0`

- **Decision:** Generate all test PDFs programmatically via `tests/fixtures/generate.ts` using `pdfkit@0.21.0` (MIT) and `@types/pdfkit@0.17.7` as dev dependencies, complemented by minimal readable ASCII PDFs directly in code (`createNoPageContentsPdf`, `createVisibleAndHiddenAnnotationsPdf`) for low-level spec edge cases that `pdfkit` does not emit.
- **Rejected Alternatives:**
  - _`pdf-lib@1.17.1`:_ Unmaintained since 2022-05-12 and lacks native PDF password encryption (`userPassword`) without third-party forks.
  - _Committed static binary PDFs:_ Harder to audit, bloat Git history, and risk accidental inclusion of metadata or real document fragments.
- **Rationale:** `pdfkit@0.21.0` (updated 2026-11-20) natively generates text PDFs, multi-page PDFs, German characters, blank pages, embedded-PNG scan-only/hybrid PDFs, invisible-OCR-layer PDFs, and AES-256 password-protected PDFs deterministically in memory — guaranteeing 100% synthetic, PII-free test coverage.
- **Sources:**
  - `pdfkit@0.21.0` (npm registry, `pdfkit.org` encryption & image docs)

---

## ADR-09: Lightweight CI, Single-Container `Dockerfile` & Deterministic Guardrails

- **Decision:**
  - Add a minimal `.github/workflows/ci.yml` running `pnpm check` (`typecheck`, `lint`, `format:check`), `pnpm test`, `pnpm build`, and `pnpm audit --prod --audit-level=high` on `main` using SHA-pinned GitHub Actions, `permissions: { contents: read }`, `persist-credentials: false`, and `require-lockfile: true`.
  - Add a minimal multi-stage `Dockerfile` (`node:24-alpine`, non-root `USER node`) + `.dockerignore`, verified with `docker build` and `docker run --rm --read-only -p 3000:3000`.
  - Enforce layer boundaries via built-in ESLint `no-restricted-imports` (zero extra tooling) and add lightweight Antigravity lifecycle hooks (`.agents/hooks.json`) blocking unsafe shell bypasses (`--no-verify`, force-push, `.env`/key access) and running `pnpm check` before ending a code-changing turn.
- **Rejected Alternatives:**
  - _No CI:_ Leaves verification purely local ("works on my machine").
  - _Heavy CI / governance suites (`dependency-cruiser`, `jscpd`, Trivy/SBOM/Semgrep/Zizmor/k6):_ Disproportionate maintenance overhead for a small single-purpose coding assignment.
  - _`docker-compose.yml`:_ There is only one stateless Node process and zero backing services (no DB, cache, or queue); Compose adds ceremony without value.
- **Rationale:** Clean GitHub CI proves reproducibility on a fresh Linux runner, a single non-root `Dockerfile` removes the Node `>=24` / `pnpm` onboarding barrier for reviewers while proving the in-memory invariant via `--read-only`, and ESLint import guards + `.agents/hooks.json` enforce architectural and safety rules deterministically rather than relying on prose alone.
- **Sources:**
  - GitHub Actions security hardening guidelines (SHA pinning, minimal `GITHUB_TOKEN` permissions)
  - Docker official Node.js Alpine image & `--read-only` root filesystem runtime flag
  - Antigravity Lifecycle Hooks specification (`.agents/hooks.json`)
