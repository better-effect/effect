import { isArray, isRecord } from '@better-effect/kernel/guards';
import type { UnknownRecord } from '@better-effect/kernel/guards';
import { attributesOf, millisOfNanos } from './otlp.ts';
import type { LogRecord } from './otlp.ts';

export const SERVER_SERVICE = 't3code-server';
export const TOOL_SPAN_PREFIX = 'mcp.tool.';
export const STATUS_ERROR = 2;
export const STATUS_ERROR_NAME = 'STATUS_CODE_ERROR';
export const MILLIS_IN_SECOND = 1000;
export const STALL = Object.freeze(/^event loop stalled for (?<millis>\d+) ms/u);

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

export function stallOf(record: LogRecord): number | undefined {
  if (record.service !== SERVER_SERVICE) return undefined;
  const millis = STALL.exec(record.body)?.groups?.['millis'];
  return millis === undefined ? undefined : Number(millis);
}

export function listOf(value: UnknownRecord, key: string): readonly UnknownRecord[] {
  const list = value[key];
  return isArray(list) ? list.filter((entry) => isRecord(entry)) : [];
}

function isFailed(span: UnknownRecord): boolean {
  const status = span['status'];
  if (!isRecord(status)) return false;
  return status['code'] === STATUS_ERROR || status['code'] === STATUS_ERROR_NAME;
}

function spanOf(span: UnknownRecord): readonly ServerSpan[] {
  const name = span['name'];
  if (typeof name !== 'string' || !name.startsWith(TOOL_SPAN_PREFIX)) return [];
  return [
    {
      time: millisOfNanos(span['startTimeUnixNano']),
      tool: name.slice(TOOL_SPAN_PREFIX.length),
      failed: isFailed(span),
    },
  ];
}

function isOfServer(resourceSpans: UnknownRecord): boolean {
  const resource = resourceSpans['resource'];
  const attributes = attributesOf(isRecord(resource) ? resource['attributes'] : undefined);
  return attributes['service.name'] === SERVER_SERVICE;
}

export function serverSpansOf(line: unknown): readonly ServerSpan[] {
  if (!isRecord(line)) return [];
  return listOf(line, 'resourceSpans')
    .filter((resourceSpans) => isOfServer(resourceSpans))
    .flatMap((resourceSpans) => listOf(resourceSpans, 'scopeSpans'))
    .flatMap((scopeSpans) => listOf(scopeSpans, 'spans'))
    .flatMap((span) => spanOf(span));
}

export interface ServerFolder {
  readonly addStall: (millis: number) => void;
  readonly addSpan: (span: ServerSpan) => void;
  readonly result: () => ServerTelemetry | undefined;
}

function failedToolsOf(spans: readonly ServerSpan[]): readonly string[] {
  const failed = new Map<string, number>();
  for (const span of spans) {
    if (span.failed) failed.set(span.tool, (failed.get(span.tool) ?? 0) + 1);
  }
  return [...failed]
    .toSorted(([, first], [, second]) => second - first)
    .map(([tool, count]) => `${tool} x${String(count)}`);
}

export function serverFolder(): ServerFolder {
  const stalls: number[] = [];
  const spans: ServerSpan[] = [];
  return {
    addStall: (millis) => {
      stalls.push(millis);
    },
    addSpan: (span) => {
      spans.push(span);
    },
    result: () => {
      if (stalls.length === 0 && spans.length === 0) return undefined;
      return {
        stalls: stalls.length,
        longestStall: Math.max(0, ...stalls),
        toolCalls: spans.length,
        toolErrors: spans.filter((span) => span.failed).length,
        failedTools: failedToolsOf(spans),
      };
    },
  };
}

function plural(count: number, word: string): string {
  return `${String(count)} ${word}${count === 1 ? '' : 's'}`;
}

function stallText(server: ServerTelemetry): string {
  if (server.stalls === 0) return 'no event-loop stall';
  const seconds = String(server.longestStall / MILLIS_IN_SECOND);
  return `${plural(server.stalls, 'event-loop stall')} (longest ${seconds} s)`;
}

function failedText(server: ServerTelemetry): string {
  if (server.toolErrors === 0) return 'none failed';
  return `${String(server.toolErrors)} failed (${server.failedTools.join(', ')})`;
}

export function serverLine(server: ServerTelemetry): string {
  return `T3 server: ${stallText(server)}, ${plural(server.toolCalls, 'tool call')}, ${failedText(server)}`;
}
