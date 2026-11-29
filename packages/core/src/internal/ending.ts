// Internal ending side channel: lets an op report endings that a thrown value cannot carry (suppressed ones, abort kinds).
import type { RunContext } from '../types.ts';

export const ENDING_SINK: unique symbol = Symbol.for('@better-effect/core/ending');

export type EndingKind = 'failure' | 'defect' | 'aborted';

export interface EndingRecord {
  readonly kind: EndingKind;
  readonly value: unknown;
  readonly suppressed: readonly unknown[];
}

type SinkFn = (record: EndingRecord) => void;

export type EndingContext = RunContext & {
  readonly [ENDING_SINK]?: SinkFn;
};

export function reportEnding(ctx: RunContext | undefined, record: EndingRecord): void {
  const sink: SinkFn | undefined = (ctx as EndingContext | undefined)?.[ENDING_SINK];
  sink?.(record);
}

export interface EndingSink {
  readonly ctx: RunContext;
  find(value: unknown): EndingRecord | undefined;
}

// The record is only trusted for the very value it was written for, so a stale record of a recovered ending is never used.
export function withSink(ctx: RunContext | undefined): EndingSink {
  const records: EndingRecord[] = [];
  const sinkCtx: EndingContext = {
    ...ctx,
    [ENDING_SINK]: (record) => {
      records.push(record);
    },
  };
  return {
    ctx: sinkCtx,
    find(value) {
      for (let i = records.length - 1; i >= 0; i -= 1) {
        const record = records[i];
        if (record !== undefined && Object.is(record.value, value)) {
          return record;
        }
      }
      return undefined;
    },
  };
}
