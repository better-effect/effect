// Internal ending side channel: lets an op report endings that a thrown value cannot carry (errors ones, abort kinds).
import type { RunContext } from '../types.ts';
import { isAborted } from './context.ts';

export const ENDING_SINK: unique symbol = Symbol.for('@better-effect/core/ending');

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

function isSinkFn(value: unknown): value is SinkFn {
  return typeof value === 'function';
}

export function reportEnding(ctx: RunContext | undefined, record: EndingRecord): void {
  if (ctx === undefined) return;
  const sink: unknown = Reflect.get(ctx, ENDING_SINK);
  if (isSinkFn(sink)) sink(record);
}

// A defect thrown while the caller is aborted wins over the abort, which is kept as errors; the defect is rethrown.
export function rethrowDefect(ctx: RunContext | undefined, thrown: unknown): never {
  const caller = ctx?.signal;
  if (isAborted(caller)) {
    reportEnding(ctx, { kind: 'defect', value: thrown, errors: [caller?.reason] });
  }
  throw thrown;
}

export interface EndingSink {
  readonly ctx: RunContext;
  readonly find: (value: unknown) => EndingRecord | undefined;
  readonly release: () => void;
}

// One dispatcher per context object: concurrent runs that share a context object each get their own record list.
const DISPATCHERS = new WeakMap<object, Set<SinkFn>>();

// Installs the dispatcher on the caller's own context object so the op sees that very object; a frozen object gets a copy.
function attach(
  ctx: RunContext | undefined,
  listener: SinkFn,
): { ctx: EndingContext; detach: () => void } {
  if (ctx !== undefined && Object.isExtensible(ctx)) {
    let listeners = DISPATCHERS.get(ctx);
    if (listeners === undefined) {
      const fresh = new Set<SinkFn>();
      listeners = fresh;
      DISPATCHERS.set(ctx, fresh);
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
    }
    const active = listeners;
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

// The record is only trusted for the very value it was written for, so a stale record of a recovered ending is never used.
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
