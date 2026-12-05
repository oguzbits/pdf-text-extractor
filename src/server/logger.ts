import type { ErrorCode } from '../shared/contract.js';

export interface LogEntry {
  readonly timestamp: string;
  readonly requestId: string;
  readonly event: string;
  readonly status: number;
  readonly durationMs: number;
  readonly byteLength?: number;
  readonly pageCount?: number;
  readonly errorCode?: ErrorCode;
}

export type LogInput = Omit<LogEntry, 'timestamp'>;

export interface Logger {
  log(entry: LogInput): void;
}

function buildAllowlistedEntry(entry: LogInput): LogEntry {
  return {
    timestamp: new Date().toISOString(),
    requestId: entry.requestId,
    event: entry.event,
    status: entry.status,
    durationMs: Math.max(0, Math.round(entry.durationMs)),
    ...(entry.byteLength !== undefined ? { byteLength: entry.byteLength } : {}),
    ...(entry.pageCount !== undefined ? { pageCount: entry.pageCount } : {}),
    ...(entry.errorCode !== undefined ? { errorCode: entry.errorCode } : {}),
  };
}

export function createJsonLogger(
  write: (line: string) => void = (line) => {
    process.stdout.write(line);
  }
): Logger {
  return {
    log(entry: LogInput): void {
      const safe = buildAllowlistedEntry(entry);
      write(`${JSON.stringify(safe)}\n`);
    },
  };
}
