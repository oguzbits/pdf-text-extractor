import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { serve } from '@hono/node-server';

import { LIMITS } from '../shared/limits.js';
import { createApp } from './app.js';
import { createWorkerExtractRunner } from './extract-runner.js';
import { createJsonLogger } from './logger.js';

const DEFAULT_PORT = 3000;
const MIN_PORT = 1;
const MAX_PORT = 65_535;
const DEFAULT_HOST = '127.0.0.1';

function parsePort(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === '') {
    return DEFAULT_PORT;
  }
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < MIN_PORT || parsed > MAX_PORT) {
    throw new Error(
      `Invalid PORT value: "${raw}". Expected an integer between ${MIN_PORT} and ${MAX_PORT}.`
    );
  }
  return parsed;
}

function resolveStaticWebRoot(): string | undefined {
  const webDir = fileURLToPath(new URL('../web', import.meta.url));
  if (!fs.existsSync(path.join(webDir, 'index.html'))) {
    return undefined;
  }
  return path.relative(process.cwd(), webDir) || '.';
}

function startServer(): void {
  const port = parsePort(process.env.PORT);
  const hostname = process.env.HOST?.trim() || DEFAULT_HOST;
  const logger = createJsonLogger();
  const runner = createWorkerExtractRunner();
  const staticRoot = resolveStaticWebRoot();

  const app = createApp({
    extractPdf: runner.extractPdf,
    logger,
    ...(staticRoot !== undefined ? { staticRoot } : {}),
  });

  const server = serve({ fetch: app.fetch, hostname, port }, (info) => {
    logger.log({
      requestId: 'system',
      event: `server_started:${info.port}`,
      status: 200,
      durationMs: 0,
    });
  });

  if ('headersTimeout' in server) {
    server.headersTimeout = LIMITS.SERVER_HEADERS_TIMEOUT_MS;
  }
  if ('requestTimeout' in server) {
    server.requestTimeout = LIMITS.SERVER_REQUEST_TIMEOUT_MS;
  }

  let shuttingDown = false;
  const shutdown = (signal: string): void => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    logger.log({
      requestId: 'system',
      event: `server_shutdown:${signal}`,
      status: 200,
      durationMs: 0,
    });
    const forceCloseTimer = setTimeout(() => {
      if ('closeAllConnections' in server && typeof server.closeAllConnections === 'function') {
        server.closeAllConnections();
      }
    }, LIMITS.SHUTDOWN_DRAIN_MS);
    forceCloseTimer.unref();

    server.close(() => {
      clearTimeout(forceCloseTimer);
      void runner.shutdown().finally(() => {
        process.exit(0);
      });
    });

    if ('closeIdleConnections' in server && typeof server.closeIdleConnections === 'function') {
      server.closeIdleConnections();
    }
  };

  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('SIGINT', () => shutdown('SIGINT'));
}

startServer();
