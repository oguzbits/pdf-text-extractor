import fs from 'node:fs';
import path from 'node:path';

import { serve } from '@hono/node-server';

import { createApp } from './app.js';
import { createWorkerExtractRunner } from './extract-runner.js';
import { createJsonLogger } from './logger.js';

const DEFAULT_PORT = 3000;
const DEFAULT_HOST = '127.0.0.1';
const STATIC_WEB_ROOT = './dist/web';

function parsePort(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === '') {
    return DEFAULT_PORT;
  }
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
    throw new Error(`Invalid PORT value: "${raw}". Expected an integer between 1 and 65535.`);
  }
  return parsed;
}

function startServer(): void {
  const port = parsePort(process.env.PORT);
  const hostname = process.env.HOST?.trim() || DEFAULT_HOST;
  const logger = createJsonLogger();
  const runner = createWorkerExtractRunner();
  const hasStaticBuild = fs.existsSync(path.resolve(STATIC_WEB_ROOT, 'index.html'));

  const app = createApp({
    extractPdf: runner.extractPdf,
    logger,
    ...(hasStaticBuild ? { staticRoot: STATIC_WEB_ROOT } : {}),
  });

  const server = serve({ fetch: app.fetch, hostname, port }, (info) => {
    logger.log({
      requestId: 'system',
      event: `server_started:${info.port}`,
      status: 200,
      durationMs: 0,
    });
  });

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
    server.close(() => {
      void runner.shutdown().finally(() => {
        process.exit(0);
      });
    });
    if ('closeAllConnections' in server && typeof server.closeAllConnections === 'function') {
      server.closeAllConnections();
    }
  };

  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('SIGINT', () => shutdown('SIGINT'));
}

startServer();
