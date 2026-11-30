// Shared op fixtures and small helpers for the concurrency specs (shield, all, race-any).
// Test code only; frozen once committed. Only `import type` from src/ types plus the real op/run/settle edge.
import { op } from '../../src/op.ts';
import { settle } from '../../src/outcome.ts';
import { run } from '../../src/run.ts';
import type { Result } from '../../src/result.ts';
import type { Op, RunContext } from '../../src/types.ts';
import { deferred } from './deferred.ts';

/** Lets promise continuations and queued macrotasks run. */
export function flush(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}

/** Flushes several times: chains of awaits inside combinators need more than one turn. */
export async function flushAll(times = 5): Promise<void> {
  for (let i = 0; i < times; i += 1) {
    await flush();
  }
}

/** Throws from a call so a finally block can end with a throw without a throw statement. */
export function throwNow(thrown: unknown): never {
  throw thrown;
}

/** Marks a promise as handled so an early rejection (a stub) fails the test at its own await instead. */
export function early<T>(pending: Promise<T>): Promise<T> {
  void pending.catch(() => undefined);
  return pending;
}

/** Settles an op that needs no deps. */
export async function settledPlain<A, E>(
  target: Op<A, E>,
  ctx?: RunContext,
): Promise<Result<A, E>> {
  const outcome = await run(settle(target), {}, ctx);
  if (outcome.kind !== 'ok') {
    throw new Error(`settle itself ended ${outcome.kind}`);
  }
  return outcome.value;
}

export function returning<A>(value: A): Op<A> {
  return op('ops-48')(() => Promise.resolve(value));
}

export function failing<E>(error: E): Op<never, E> {
  return op<{ errors: E }>('ops-52')((ctx) => ctx.fail(error));
}

export function throwing(thrown: unknown): Op<never> {
  return op('ops-56')<never>(() => {
    throw thrown;
  });
}

/** Rejects with the signal's reason as soon as it fires (an abort-aware wait). */
export function untilAborted(signal: AbortSignal): Promise<never> {
  const waiting = deferred<never>();
  if (signal.aborted) {
    waiting.reject(signal.reason);
  } else {
    signal.addEventListener(
      'abort',
      () => {
        waiting.reject(signal.reason);
      },
      { once: true },
    );
  }
  return waiting.promise;
}

/** An op that waits until its signal aborts and then rejects with the reason. */
export function abortAware(): Op<never> {
  return op('ops-80')<never>((ctx) => untilAborted(ctx.signal));
}

/** Counts calls and remembers the arguments of each call. */
export function spy<Args extends unknown[], Out>(impl: (...args: Args) => Out) {
  const calls: Args[] = [];
  const fn = (...args: Args): Out => {
    calls.push(args);
    return impl(...args);
  };
  return { fn, calls };
}

export function keysOf(value: unknown): string[] {
  return typeof value === 'object' && value !== null ? Object.keys(value) : [];
}

export function suppressedOf(outcome: Result<unknown, unknown>): readonly unknown[] | undefined {
  return 'errors' in outcome ? outcome.errors : undefined;
}

export function failureOf(outcome: Result<unknown, unknown>): unknown {
  if (outcome.kind !== 'failure') {
    throw new Error(`expected a failure outcome, got ${outcome.kind}`);
  }
  return outcome.error;
}

export function defectOf(outcome: Result<unknown, unknown>): unknown {
  if (outcome.kind !== 'defect') {
    throw new Error(`expected a defect outcome, got ${outcome.kind}`);
  }
  return outcome.defect;
}

export function reasonOf(outcome: Result<unknown, unknown>): unknown {
  if (outcome.kind !== 'aborted') {
    throw new Error(`expected an aborted outcome, got ${outcome.kind}`);
  }
  return outcome.reason;
}

/** Waits on the run clock; the op ends with `value` afterwards. */
export function delayed<A>(ms: number, value: A): Op<A> {
  return op('ops-124')(async (ctx) => {
    await ctx.sleep(ms);
    return value;
  });
}

export function failAfter<E>(ms: number, error: E): Op<never, E> {
  return op<{ errors: E }>('ops-131')(async (ctx) => {
    await ctx.sleep(ms);
    return ctx.fail(error);
  });
}

export function throwAfter(ms: number, thrown: unknown): Op<never> {
  return op('ops-138')<never>(async (ctx) => {
    await ctx.sleep(ms);
    return throwNow(thrown);
  });
}

/** Records `label` into `log` when the op's own signal aborts. */
export function onAbort(signal: AbortSignal, fn: () => void): void {
  signal.addEventListener('abort', fn, { once: true });
}
