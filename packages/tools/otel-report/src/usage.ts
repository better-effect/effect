import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import type { UnknownRecord } from '@better-effect/kernel/guards';
import { parseLine } from './airlocks/otel-files.ts';
import { amount, harnessOf, text } from './events.ts';
import type { Harness } from './model.ts';
import { attributesOf, logRecordsOf, millisOfNanos } from './otlp.ts';
import type { LogRecord } from './otlp.ts';
import { traceFilesSince } from './airlocks/otel-files.ts';
import { scanMarkedLines, scanWindow } from './scan.ts';
import { listOf } from './server.ts';
import { OPENCODE_SERVICE, serviceOf } from './slow.ts';

export const CLAUDE_REQUEST = 'api_request';
export const CODEX_COMPLETED = 'codex.sse_event';
export const CODEX_COMPLETED_KIND = 'response.completed';
export const USAGE_MARKS: readonly string[] = Object.freeze([
  CLAUDE_REQUEST,
  CODEX_COMPLETED,
  'gen_ai.usage',
  'opencode.usage',
]);

export interface UsageEvent {
  readonly harness: Harness;
  readonly sessionID: string;
  readonly time: number;
  readonly model: string;
  readonly tokensIn: number;
  readonly tokensCached: number;
  readonly tokensOut: number;
  readonly cost: number;
}

function claudeUsage(record: LogRecord): UsageEvent | undefined {
  const { attributes } = record;
  const sessionID = text(attributes, 'session.id');
  if (sessionID === '') return undefined;
  return {
    harness: 'claude',
    sessionID,
    time: record.time,
    model: text(attributes, 'model'),
    tokensIn: amount(attributes, 'input_tokens') + amount(attributes, 'cache_creation_tokens'),
    tokensCached: amount(attributes, 'cache_read_tokens'),
    tokensOut: amount(attributes, 'output_tokens'),
    cost: amount(attributes, 'cost_usd'),
  };
}

function codexUsage(record: LogRecord): UsageEvent | undefined {
  const { attributes } = record;
  const sessionID = text(attributes, 'conversation.id');
  if (sessionID === '') return undefined;
  const cached = amount(attributes, 'cached_token_count');
  return {
    harness: 'codex',
    sessionID,
    time: record.time,
    model: text(attributes, 'model'),
    tokensIn: Math.max(0, amount(attributes, 'input_token_count') - cached),
    tokensCached: cached,
    tokensOut: amount(attributes, 'output_token_count'),
    cost: 0,
  };
}

export function usageOfRecord(record: LogRecord): UsageEvent | undefined {
  const harness = harnessOf(record.service);
  const name = text(record.attributes, 'event.name');
  if (harness === 'claude' && name === CLAUDE_REQUEST) return claudeUsage(record);
  const completed = text(record.attributes, 'event.kind') === CODEX_COMPLETED_KIND;
  if (harness === 'codex' && name === CODEX_COMPLETED && completed) return codexUsage(record);
  return undefined;
}

function spanUsage(span: UnknownRecord): readonly UsageEvent[] {
  const attributes = attributesOf(span['attributes']);
  const sessionID = text(attributes, 'session.id');
  const input = amount(attributes, 'gen_ai.usage.input_tokens');
  const cached = amount(attributes, 'gen_ai.usage.cache_read.input_tokens');
  const output = amount(attributes, 'gen_ai.usage.output_tokens');
  const cost = amount(attributes, 'opencode.usage.cost_usd');
  if (sessionID === '' || input + cached + output + cost === 0) return [];
  return [
    {
      harness: 'opencode',
      sessionID,
      time: millisOfNanos(span['endTimeUnixNano']),
      model: text(attributes, 'gen_ai.request.model'),
      tokensIn: Math.max(0, input - cached),
      tokensCached: cached,
      tokensOut: output,
      cost,
    },
  ];
}

export function usageOfLine(line: unknown): readonly UsageEvent[] {
  if (!isRecord(line)) return [];
  return listOf(line, 'resourceSpans')
    .filter((resourceSpans) => serviceOf(resourceSpans) === OPENCODE_SERVICE)
    .flatMap((resourceSpans) => listOf(resourceSpans, 'scopeSpans'))
    .flatMap((scopeSpans) => listOf(scopeSpans, 'spans'))
    .flatMap((span) => spanUsage(span));
}

export const TRACE_USAGE_MARKS: readonly string[] = Object.freeze([
  'gen_ai.usage',
  'opencode.usage',
]);

const byTime = (first: UsageEvent, second: UsageEvent): number => first.time - second.time;

export const traceUsageEvents = (directory: string, since: number): Op<readonly UsageEvent[]> =>
  op('trace-usage-events')(async (ctx) => {
    const found: UsageEvent[] = [];
    const traces = traceFilesSince(directory, since);
    await ctx.use(
      scanMarkedLines(traces.kind === 'ok' ? traces.value : [], TRACE_USAGE_MARKS, (line) => {
        for (const event of usageOfLine(parseLine(line))) {
          if (event.time >= since) found.push(event);
        }
      }),
    );
    return found.toSorted(byTime);
  });

export function mergedUsage(
  logs: readonly UsageEvent[],
  traces: readonly UsageEvent[],
): readonly UsageEvent[] {
  return [...logs, ...traces].toSorted(byTime);
}

function isUsageLine(line: string): boolean {
  return USAGE_MARKS.some((mark) => line.includes(mark));
}

export function usageEvents(directory: string, since: number): Op<readonly UsageEvent[]> {
  return op('usage-events')(async (ctx) => {
    const found: UsageEvent[] = [];
    const add = (event: UsageEvent | undefined): void => {
      if (event !== undefined && event.time >= since) found.push(event);
    };
    await ctx.use(
      scanWindow(
        directory,
        since,
        (line) => {
          if (!isUsageLine(line)) return;
          for (const record of logRecordsOf(parseLine(line))) add(usageOfRecord(record));
        },
        (line) => {
          if (!isUsageLine(line)) return;
          for (const event of usageOfLine(parseLine(line))) add(event);
        },
      ),
    );
    return found.toSorted((first, second) => first.time - second.time);
  });
}
