import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripVTControlCharacters } from 'node:util';

const CODE_FILE_PATTERN =
  /(?:^|\/)(?:src|tests)\/|^(?:package\.json|tsconfig(?:\.[^.]+)?\.json|eslint\.config\.mjs|vite\.config\.ts|vitest\.config\.ts)$/;
const PASSED_MARK = 'agent-stop-check-passed';
const MAX_REASON_CHARS = 2000;

function getCheckTimeoutMs() {
  const raw = Number(process.env.GUARD_STOP_TIMEOUT_MS);
  return Number.isFinite(raw) && raw > 0 ? raw : 90_000;
}

function extractPathFromPorcelain(line) {
  const trimmed = line.slice(3).trim();
  const arrowIndex = trimmed.lastIndexOf(' -> ');
  return arrowIndex === -1 ? trimmed : trimmed.slice(arrowIndex + 4);
}

function fingerprint(cwd, codeEntries) {
  const hash = crypto.createHash('sha256');
  for (const { line, relPath } of codeEntries) {
    const fullPath = path.resolve(cwd, relPath);
    hash.update(`${line}\0${relPath}\0`);
    if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
      hash.update(fs.readFileSync(fullPath));
    }
  }
  return hash.digest('hex');
}

function runStopGuard(payload) {
  if (payload?.continuationActive === true) {
    return {};
  }
  if (payload?.terminationReason && payload.terminationReason !== 'NO_TOOL_CALL') {
    return {};
  }

  const cwd = payload?.cwd ?? process.cwd();
  const status = execFileSync('git', ['status', '--porcelain', '-uall'], {
    cwd,
    encoding: 'utf8',
  });
  const codeEntries = status
    .split('\n')
    .filter((line) => line.length >= 4)
    .map((line) => ({ line, relPath: extractPathFromPorcelain(line) }))
    .filter(({ relPath }) => CODE_FILE_PATTERN.test(relPath));

  if (codeEntries.length === 0) {
    return {};
  }

  const markRel = execFileSync('git', ['rev-parse', '--git-path', PASSED_MARK], {
    cwd,
    encoding: 'utf8',
  }).trim();
  const markPath = path.resolve(cwd, markRel);
  const current = fingerprint(cwd, codeEntries);

  if (fs.existsSync(markPath) && fs.readFileSync(markPath, 'utf8') === current) {
    return {};
  }

  const timeoutMs = getCheckTimeoutMs();
  const result = spawnSync('pnpm', ['check'], { cwd, encoding: 'utf8', timeout: timeoutMs });
  if (result.error && result.error.code === 'ETIMEDOUT') {
    process.stderr.write(`guard-stop: pnpm check timed out after ${timeoutMs} ms, not gating\n`);
    return {};
  }
  if (result.status === 0) {
    fs.writeFileSync(markPath, current, 'utf8');
    return {};
  }

  const output = stripVTControlCharacters(`${result.stdout ?? ''}${result.stderr ?? ''}`).trim();
  return {
    decision: 'continue',
    reason: `pnpm check failed. Fix these errors before finishing:\n\n${output.slice(-MAX_REASON_CHARS)}`,
  };
}

const isEntryPoint =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntryPoint) {
  try {
    const raw = fs.readFileSync(0, 'utf8').trim();
    const payload = raw ? JSON.parse(raw) : {};
    process.stdout.write(`${JSON.stringify(runStopGuard(payload))}\n`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`guard-stop failed open: ${message}\n`);
    process.stdout.write('{}\n');
  }
}
