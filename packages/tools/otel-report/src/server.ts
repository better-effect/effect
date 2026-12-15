import { notImplemented } from '@better-effect/kernel';
import type { LogRecord } from './otlp.ts';

export interface ServerSpan {
  readonly time: number;
  readonly tool: string;
  readonly failed: boolean;
}

export interface ServerTelemetry {
  readonly stalls: number;
  readonly longestStall: number;
  readonly toolCalls: number;
  readonly toolErrors: number;
  readonly failedTools: readonly string[];
}

export const stallOf: (record: LogRecord) => number | undefined = notImplemented;

export const serverSpansOf: (line: unknown) => readonly ServerSpan[] = notImplemented;

export const serverLine: (server: ServerTelemetry) => string = notImplemented;
