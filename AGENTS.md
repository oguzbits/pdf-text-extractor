# Agent Rules

Canonical engineering rules for this repository. `CLAUDE.md` only imports this file.
Project scope, decisions, and build plan live in [docs/scope.md](docs/scope.md), [docs/decisions.md](docs/decisions.md), and [docs/plan.md](docs/plan.md).
Use `pnpm` (never `npm` or `yarn`). Target Node.js `>=24`.

## 1. Architecture & Layer Boundaries

Single-package repository with strict separation between pure logic and I/O:

- **`src/shared`**: Zod contracts, inferred types, error/status dictionaries (`as const`), and central `LIMITS`. Single source of truth (SSOT) shared by server and web. No functions, no classes, no I/O, no Node-only APIs.
- **`src/core`**: Pure, deterministic PDF validation, extraction, page classification, and text normalization. Takes `Uint8Array` / plain data and returns typed results or typed domain errors. May import from `src/shared` only — never `src/server`, `src/web`, HTTP, filesystem, `process.env`, `console`, or `worker_threads`.
- **`src/server`**: Node.js I/O layer — HTTP routing (Hono), multipart upload parsing, `worker_threads` hard-timeout & memory-capped runner, concurrency guard, centralized error-to-HTTP mapping, static asset serving, and allowlisted JSON logging (`process.stdout.write` only in `src/server/logger.ts`; `no-console` enforced). May import from `src/shared` and `src/core` — never `src/web`. Only `src/server/index.ts` reads `process.env`.
- **`src/web`**: Thin React UI calling `POST /api/extract` and validating responses against `src/shared`. May import from `src/shared` only — never `src/core` or `src/server`. No direct PDF parsing logic in UI components.
- **`tests/`**: Deterministic tests using synthetically generated PDF fixtures (`tests/fixtures/generate.ts`). Never commit real, personal, or confidential documents.

## 2. Engineering Standards

- **Strict TypeScript:** Enable `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noUnusedLocals`, `noUnusedParameters`, `noImplicitOverride`, `noImplicitReturns`, `noFallthroughCasesInSwitch`, `erasableSyntaxOnly`, and `verbatimModuleSyntax`. No `any`, no `@ts-ignore`, no `@ts-nocheck`, no `as unknown as`, no `export *`. Derive contract types with `z.infer`; never maintain parallel hand-written interfaces. Any type assertion other than `as const` requires a `// SAFETY: <reason>` comment.
- **Clean-code ESLint limits & layer enforcement (application code under `src/`):** `complexity <= 10`, `max-lines-per-function <= 60`, `max-lines <= 300`, `max-depth <= 3`, `max-params <= 4`, `no-nested-ternary`, `no-empty` (`allowEmptyCatch: false`), sorted imports, no unused imports, and `no-restricted-imports` enforcing layer boundaries (`shared`, `core`, `server`, `web`).
- **Dependency injection over module mocking:** Inject runtime dependencies (`createApp(deps)`) instead of using `vi.mock`. Use explicit discriminated-union state machines in the React UI and correlate every request with `X-Request-Id`. Handle `SIGTERM`/`SIGINT` for graceful shutdown.
- **No magic values:** Error codes, document/page statuses, HTTP/extraction limits, and classification thresholds live in `as const` dictionaries or `src/shared/limits.ts` and are imported everywhere (including tests).
- **Fail fast:** Domain and parser errors throw typed errors mapped in one place (`src/server/error-mapping.ts`). Unknown errors return `{ code: 'INTERNAL_ERROR', requestId }` only — never raw messages or stack traces. No silent `catch` blocks, no fabricated fallback text.
- **SoC over DRY / YAGNI:** Keep modules small and single-purpose. Do not introduce speculative abstractions, frameworks, or infrastructure outside [docs/scope.md](docs/scope.md).
- **Verify before deciding:** Check installed package docs and signatures rather than guessing APIs from memory.

## 3. Privacy & Security Invariants

1. **In-memory only:** Never write uploaded PDF bytes or extracted text to disk (no temp files, no database, no caches). Verified at runtime with `docker run --read-only`.
2. **Zero document content in logs:** Structured JSON logs may include only allowlisted operational metadata (`timestamp`, `requestId`, `event`, `status`, `durationMs`, `byteLength`, `pageCount`, `errorCode`). Never log extracted text, uploaded filenames, or raw parser error messages.
3. **Untrusted PDF hardening:**
   - Enforce streaming request/file byte limits (never trust `Content-Length` alone).
   - Validate non-empty payload, offset-0 `%PDF-` magic bytes, and `.pdf` extension before parsing.
   - Disable outbound fetch (`useWorkerFetch: false`), XFA (`enableXfa: false`), font faces (`disableFontFace: true`), and warning logs (`verbosity: 0`), bound `maxImageSize`, check `pdf.numPages` before iterating pages, and enforce `MAX_EXTRACTED_CHARS` across pages (PDF.js v6 removed `eval()` support completely).
   - Run `inspectPages()` only when at least one page falls below the text threshold (avoid unnecessary image decoding on born-digital PDFs).
   - Execute parsing in `node:worker_threads` with hard timeout termination (`worker.terminate()`), V8 `resourceLimits` (against decompression bombs), bounded concurrency, and `AbortSignal` cancellation on client disconnect.
4. **HTTP & frontend hardening:**
   - Apply Hono `secureHeaders` (strict CSP without `unsafe-eval`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`), `Cache-Control: no-store` on `POST /api/extract`, `Sec-Fetch-Site: cross-site` upload rejection (`403 FORBIDDEN_ORIGIN`), and explicit HTTP `headersTimeout`/`requestTimeout`.
   - Serve API and UI same-origin in production (no wildcard CORS); use Hono `serveStatic` against path traversal.
   - Render extracted text as plain text nodes only (never `dangerouslySetInnerHTML`, never auto-link URLs from PDF text). Sanitize `.txt` download filenames to `[a-zA-Z0-9._-]` and call `URL.revokeObjectURL()`.
5. **No secrets or real documents:** Never commit `.env` files, keys, tokens, or real user PDFs.

## 4. Workflow & Git

- **Work directly on `main`:** Do not create feature branches or PRs unless explicitly requested.
- **Small, revertible commits:** Commit logical steps cleanly. Never bypass Git hooks (`--no-verify`) and never force-push.
- **Git hooks, CI & agent guardrails:** Husky runs `lint-staged` + `pnpm check` on `pre-commit` and `pnpm test` on `pre-push`. GitHub Actions CI runs `pnpm check` (`typecheck`, `lint`, `format:check`), `pnpm test`, `pnpm build`, and `pnpm audit --prod --audit-level=high` on every push to `main`. Workspace Antigravity hooks (`.agents/hooks.json`) deterministically block unsafe shell actions (`--no-verify`, force-push, `.env`/key reads) and run `pnpm check` before stopping on code changes.
- **Portable docs:** Use relative Markdown links only; never embed absolute machine paths.

## 5. Definition of Done

A task or milestone is complete only when all of the following hold:

1. **Green verification:** `pnpm check` (`typecheck`, `lint`, `format:check`), `pnpm test`, and `pnpm build` pass locally with inspected output (and CI is green on `main` after push).
2. **Behavioral & guard-test coverage:** All affected acceptance criteria in [docs/scope.md](docs/scope.md) are covered by automated tests. Security and guard tests (magic bytes, size/page/char/time/concurrency limits, privacy logging, scan classification) are counter-checked by temporarily disabling the guard and confirming the test fails.
3. **Clean repository:** Zero secrets, `.env*` files, temporary outputs, or real/confidential documents in the working tree or Git history.
4. **Docs in sync:** [docs/scope.md](docs/scope.md), [docs/decisions.md](docs/decisions.md), [docs/plan.md](docs/plan.md), and `README.md` accurately reflect implemented behavior, limits, and commands.
5. **Honest reporting:** Every handoff states explicitly what was verified and what was not.
