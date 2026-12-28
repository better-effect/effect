import { panic } from '../panic.ts';
import type { RunContext } from '../types.ts';
import { settleSync } from '../settle-sync.ts';
import { isAborted } from './context.ts';

/**
 * Identifies the channel that records lost errors for a run.
 *
 * @internal
 * @see https://better-effect.dev/api/core/RunContext
 */
export const ENDING_SINK: unique symbol = Symbol.for('@better-effect/core/ending');

const ENDING_STATE: unique symbol = Symbol.for('@better-effect/kernel/ending-state');

/**
 * Names a non-successful ending of an operation.
 *
 * @internal
 * @see https://better-effect.dev/api/core/RunContext
 */
export type EndingKind = 'failure' | 'defect' | 'aborted';

/**
 * Carries an ending and the errors lost while reaching it.
 *
 * @internal
 * @see https://better-effect.dev/api/core/RunContext
 */
export interface EndingRecord {
  readonly kind: EndingKind;
  readonly value: unknown;
  readonly errors: readonly unknown[];
}

type SinkFn = (record: EndingRecord) => void;

/**
 * Adds the optional ending sink to the run context.
 *
 * @internal
 * @see https://better-effect.dev/api/core/RunContext
 */
export type EndingContext = RunContext & {
  readonly [ENDING_SINK]?: SinkFn;
};

function isSink(value: unknown): value is SinkFn {
  return typeof value === 'function';
}

/**
 * Sends an ending to the active sink when one is present.
 *
 * @internal
 * @see https://better-effect.dev/api/core/RunContext
 */
export function reportEnding(ctx: RunContext | undefined, record: EndingRecord): void {
  const sink: unknown = ctx === undefined ? undefined : Reflect.get(ctx, ENDING_SINK);
  if (isSink(sink)) {
    sink(record);
  }
}

/**
 * Records a concurrent abort before rethrowing the defect.
 *
 * @internal
 * @see https://better-effect.dev/api/core/RunContext
 */
export function rethrowDefect(ctx: RunContext | undefined, thrown: unknown): never {
  const caller = ctx?.signal;
  if (isAborted(caller)) {
    reportEnding(ctx, { kind: 'defect', value: thrown, errors: [caller?.reason] });
  }
  return panic(thrown);
}

/**
 * Provides a context and a scoped record of its endings.
 *
 * @internal
 * @see https://better-effect.dev/api/core/RunContext
 */
export interface EndingSink {
  readonly ctx: RunContext;
  readonly find: (value: unknown) => EndingRecord | undefined;
  readonly release: () => void;
}

const HOOK_STACK: unique symbol = Symbol.for('@better-effect/kernel/hook-stack');

interface DispatcherState {
  readonly owner: object;
  readonly listeners: Set<SinkFn>;
}

function isDispatcherState(value: unknown): value is DispatcherState {
  return (
    typeof value === 'object' &&
    value !== null &&
    'owner' in value &&
    'listeners' in value &&
    value.listeners instanceof Set
  );
}

function dispatcherOf(ctx: RunContext): unknown {
  const looked = settleSync(
    (): unknown => Reflect.getOwnPropertyDescriptor(ctx, ENDING_SINK)?.value,
  );
  if (looked.kind === 'ok') {
    return looked.value;
  }
  const read = settleSync((): unknown => Reflect.get(ctx, ENDING_SINK));
  return read.kind === 'ok' ? read.value : undefined;
}

function isStack(value: unknown): value is object[] {
  return Array.isArray(value);
}

export function hookStack(ctx: RunContext): object[] | undefined | null {
  const found = settleSync(() => {
    const dispatcher: unknown = Reflect.getOwnPropertyDescriptor(ctx, ENDING_SINK)?.value;
    if (typeof dispatcher !== 'function') return undefined;
    const state: unknown = Reflect.getOwnPropertyDescriptor(dispatcher, ENDING_STATE)?.value;
    if (!isDispatcherState(state)) return undefined;
    const held: unknown = Reflect.getOwnPropertyDescriptor(dispatcher, HOOK_STACK)?.value;
    if (held !== undefined) return isStack(held) ? held : null;
    const hooks: object[] = [];
    Object.defineProperty(dispatcher, HOOK_STACK, { value: hooks });
    return hooks;
  });
  return found.kind === 'ok' ? found.value : null;
}

function ownedListeners(ctx: RunContext): Set<SinkFn> | undefined {
  const dispatcher = dispatcherOf(ctx);
  if (typeof dispatcher !== 'function') {
    return undefined;
  }
  const held = settleSync(
    (): unknown => Reflect.getOwnPropertyDescriptor(dispatcher, ENDING_STATE)?.value,
  );
  return held.kind === 'ok' && isDispatcherState(held.value) && held.value.owner === ctx
    ? held.value.listeners
    : undefined;
}

function installDispatcher(ctx: RunContext): Set<SinkFn> {
  const listeners = new Set<SinkFn>();
  const dispatcher = (record: EndingRecord): void => {
    for (const each of listeners) {
      each(record);
    }
  };
  Object.defineProperty(dispatcher, ENDING_STATE, {
    value: Object.freeze({ owner: ctx, listeners }),
    writable: false,
    configurable: false,
    enumerable: false,
  });
  Object.defineProperty(ctx, ENDING_SINK, {
    value: dispatcher,
    writable: true,
    configurable: true,
    enumerable: true,
  });
  return listeners;
}

function attach(
  ctx: RunContext | undefined,
  listener: SinkFn,
): { ctx: EndingContext; detach: () => void } {
  if (ctx !== undefined && Object.isExtensible(ctx)) {
    const active = ownedListeners(ctx) ?? installDispatcher(ctx);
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

/**
 * Attaches an ending listener until its owner releases it.
 *
 * @internal
 * @see https://better-effect.dev/api/core/RunContext
 */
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
