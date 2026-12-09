import { panic } from '../panic.ts';
import type { RunContext } from '../types.ts';
import { isAborted } from './context.ts';

export const ENDING_SINK: unique symbol = Symbol.for('@better-effect/core/ending');

const ENDING_LISTENERS: unique symbol = Symbol.for('@better-effect/kernel/ending-listeners');

export type EndingKind = 'failure' | 'defect' | 'aborted';

export interface EndingRecord {
  readonly kind: EndingKind;
  readonly value: unknown;
  readonly errors: readonly unknown[];
}

type SinkFn = (record: EndingRecord) => void;

export type EndingContext = RunContext & {
  readonly [ENDING_SINK]?: SinkFn;
};

export function reportEnding(ctx: RunContext | undefined, record: EndingRecord): void {
  const ending: EndingContext | undefined = ctx;
  const sink: SinkFn | undefined = ending?.[ENDING_SINK];
  sink?.(record);
}

export function rethrowDefect(ctx: RunContext | undefined, thrown: unknown): never {
  const caller = ctx?.signal;
  if (isAborted(caller)) {
    reportEnding(ctx, { kind: 'defect', value: thrown, errors: [caller?.reason] });
  }
  return panic(thrown);
}

export interface EndingSink {
  readonly ctx: RunContext;
  readonly find: (value: unknown) => EndingRecord | undefined;
  readonly release: () => void;
}

function isListeners(value: unknown): value is Set<SinkFn> {
  return value instanceof Set;
}

function listenersOf(ctx: RunContext): Set<SinkFn> {
  const held: unknown = Object.hasOwn(ctx, ENDING_LISTENERS)
    ? Reflect.get(ctx, ENDING_LISTENERS)
    : undefined;
  if (isListeners(held)) {
    return held;
  }
  const fresh = new Set<SinkFn>();
  Object.defineProperty(ctx, ENDING_LISTENERS, {
    value: fresh,
    writable: false,
    configurable: false,
    enumerable: false,
  });
  Object.defineProperty(ctx, ENDING_SINK, {
    value: (record: EndingRecord): void => {
      for (const each of fresh) {
        each(record);
      }
    },
    writable: true,
    configurable: true,
    enumerable: true,
  });
  return fresh;
}

function attach(
  ctx: RunContext | undefined,
  listener: SinkFn,
): { ctx: EndingContext; detach: () => void } {
  if (ctx !== undefined && Object.isExtensible(ctx)) {
    const active = listenersOf(ctx);
    active.add(listener);
    return {
      ctx,
      detach: () => {
        active.delete(listener);
      },
    };
  }
  return { ctx: { ...ctx, [ENDING_SINK]: listener }, detach: () => undefined };
}

export function withSink(ctx: RunContext | undefined): EndingSink {
  const records: EndingRecord[] = [];
  const attached = attach(ctx, (record) => {
    records.push(record);
  });
  return {
    ctx: attached.ctx,
    release: attached.detach,
    find: (value) => {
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
