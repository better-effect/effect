import { op } from '../../src/op.ts';
import { settle } from '../../src/outcome.ts';
import { panic } from '../../src/panic.ts';
import { run } from '../../src/run.ts';
import type { Result } from '../../src/result.ts';
import type { Op, RunContext } from '../../src/types.ts';
import { deferred } from './deferred.ts';
import { settledProbe } from './unhandled.ts';

export async function flush(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}

export async function flushAll(times = 5): Promise<void> {
  for (let i = 0; i < times; i += 1) {
    await flush();
  }
}

export function throwNow(thrown: unknown): never {
  return panic(thrown);
}

export function early<P extends Promise<unknown>>(pending: P): P {
  settledProbe(pending);
  return pending;
}

export async function settledPlain<A, E>(
  target: Op<A, E>,
  ctx?: RunContext,
): Promise<Result<A, E>> {
  const outcome = await run(settle(target), {}, ctx);
  if (outcome.kind !== 'ok') {
    return panic(new Error(`settle itself ended ${outcome.kind}`));
  }
  return outcome.value;
}

export function returning<A>(value: A): Op<A> {
  return op('ops-48')(async () => Promise.resolve(value));
}

export function failing<E>(error: E): Op<never, E> {
  return op<{ errors: E }>('ops-52')((ctx) => ctx.fail(error));
}

export function throwing(thrown: unknown): Op<never> {
  return op('ops-56')<never>(() => panic(thrown));
}

export async function untilAborted(signal: AbortSignal): Promise<never> {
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

export function abortAware(): Op<never> {
  return op('ops-80')<never>(async (ctx) => untilAborted(ctx.signal));
}

export interface Spy<Args extends unknown[], Out> {
  readonly fn: (...args: Args) => Out;
  readonly calls: Args[];
}

export function spy<Args extends unknown[], Out>(impl: (...args: Args) => Out): Spy<Args, Out> {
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

export function valueOf<A, E>(outcome: Result<A, E>): A {
  if (outcome.kind !== 'ok') {
    return panic(new Error(`expected an ok outcome, got ${outcome.kind}`));
  }
  return outcome.value;
}

export function failureOf<A, E>(outcome: Result<A, E>): E {
  if (outcome.kind !== 'failure') {
    return panic(new Error(`expected a failure outcome, got ${outcome.kind}`));
  }
  return outcome.error;
}

export function defectOf(outcome: Result<unknown, unknown>): unknown {
  if (outcome.kind !== 'defect') {
    return panic(new Error(`expected a defect outcome, got ${outcome.kind}`));
  }
  return outcome.defect;
}

export function reasonOf(outcome: Result<unknown, unknown>): unknown {
  if (outcome.kind !== 'aborted') {
    return panic(new Error(`expected an aborted outcome, got ${outcome.kind}`));
  }
  return outcome.reason;
}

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

export function onAbort(signal: AbortSignal, fn: () => void): void {
  signal.addEventListener('abort', fn, { once: true });
}
