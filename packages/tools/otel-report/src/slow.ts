import { isRecord } from '@better-effect/kernel/guards';
import type { UnknownRecord } from '@better-effect/kernel/guards';
import { attributesOf, millisOfNanos } from './otlp.ts';
import { listOf, MILLIS_IN_SECOND, SERVER_SERVICE, TOOL_SPAN_PREFIX } from './server.ts';

export const SLOWEST_SPANS = 10;
export const OPENCODE_SERVICE = 'opencode';
export const SESSION_ATTRIBUTE = 'session.id';
export const PERCENT = 100;

export interface SlowSpan {
  readonly service: string;
  readonly name: string;
  readonly start: number;
  readonly duration: number;
}

export interface StallMark {
  readonly time: number;
  readonly millis: number;
}

export interface SlowExtras {
  readonly stalls: readonly StallMark[];
  readonly spans: readonly SlowSpan[];
}

interface RawSpan {
  readonly service: string;
  readonly span: UnknownRecord;
}

export function serviceOf(resourceSpans: UnknownRecord): string {
  const resource = resourceSpans['resource'];
  const name = attributesOf(isRecord(resource) ? resource['attributes'] : undefined)[
    'service.name'
  ];
  return typeof name === 'string' ? name : '';
}

function rawSpansOf(line: unknown): readonly RawSpan[] {
  if (!isRecord(line)) return [];
  return listOf(line, 'resourceSpans').flatMap((resourceSpans) => {
    const service = serviceOf(resourceSpans);
    return listOf(resourceSpans, 'scopeSpans')
      .flatMap((scopeSpans) => listOf(scopeSpans, 'spans'))
      .map((span) => ({ service, span }));
  });
}

function slowSpanOf(raw: RawSpan): readonly SlowSpan[] {
  const name = raw.span['name'];
  if (typeof name !== 'string') return [];
  const start = millisOfNanos(raw.span['startTimeUnixNano']);
  const end = millisOfNanos(raw.span['endTimeUnixNano']);
  return [{ service: raw.service, name, start, duration: Math.max(0, end - start) }];
}

export function sessionSpansOf(line: unknown, sessionID: string): readonly SlowSpan[] {
  return rawSpansOf(line)
    .filter((raw) => raw.service === OPENCODE_SERVICE)
    .filter((raw) => attributesOf(raw.span['attributes'])[SESSION_ATTRIBUTE] === sessionID)
    .flatMap((raw) => slowSpanOf(raw));
}

export function toolSpansIn(line: unknown, from: number, to: number): readonly SlowSpan[] {
  return rawSpansOf(line)
    .filter((raw) => raw.service === SERVER_SERVICE)
    .flatMap((raw) => slowSpanOf(raw))
    .filter((span) => span.name.startsWith(TOOL_SPAN_PREFIX))
    .filter((span) => span.start >= from && span.start + span.duration <= to);
}

export function slowestSpans(
  spans: readonly SlowSpan[],
  count: number = SLOWEST_SPANS,
): readonly SlowSpan[] {
  return spans.toSorted((first, second) => second.duration - first.duration).slice(0, count);
}

function secondsOf(millis: number): string {
  return `${(millis / MILLIS_IN_SECOND).toFixed(1)} s`;
}

export function t3Text(stalls: readonly StallMark[], from: number, to: number): string {
  const inside = stalls.filter((stall) => stall.time >= from && stall.time <= to);
  if (inside.length === 0) return '';
  const total = inside.reduce((sum, stall) => sum + stall.millis, 0);
  const share = Math.round((total / Math.max(1, to - from)) * PERCENT);
  const longest = Math.max(...inside.map((stall) => stall.millis));
  const count = `${String(inside.length)} stall${inside.length === 1 ? '' : 's'}`;
  return `, t3 ${String(share)}% (${count}, longest ${secondsOf(longest)})`;
}

export function spanLines(spans: readonly SlowSpan[]): readonly string[] {
  return spans.map((span) => `    ${secondsOf(span.duration)}  ${span.service}  ${span.name}`);
}
