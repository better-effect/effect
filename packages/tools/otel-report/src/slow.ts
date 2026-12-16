import { notImplemented } from '@better-effect/kernel';

export const SLOWEST_SPANS = 10;
export const OPENCODE_SERVICE = 'opencode';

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

export const sessionSpansOf: (line: unknown, sessionID: string) => readonly SlowSpan[] =
  notImplemented;

export const toolSpansIn: (line: unknown, from: number, to: number) => readonly SlowSpan[] =
  notImplemented;

export const slowestSpans: (spans: readonly SlowSpan[], count?: number) => readonly SlowSpan[] =
  notImplemented;

export const t3Text: (stalls: readonly StallMark[], from: number, to: number) => string =
  notImplemented;

export const spanLines: (spans: readonly SlowSpan[]) => readonly string[] = notImplemented;
