// op: builder for typed ops. The body is a native async function; typed failures travel as Result values.
/* eslint-disable @typescript-eslint/no-empty-object-type, @typescript-eslint/only-throw-error, @typescript-eslint/prefer-promise-reject-errors -- {} is the empty deps default; abort reasons and failure sentinels are thrown as-is by design */
import { resolveContext } from './internal/context.ts';
import type { ResolvedContext } from './internal/context.ts';
import { reportEnding } from './internal/ending.ts';
import { FailSignal, isFailSignal } from './internal/fail-signal.ts';
import { invoke } from './internal/invoke.ts';
import { detachedSignalOf, sinkOf } from './internal/join.ts';
import { settle } from './outcome.ts';
import { err, ok } from './result.ts';
import type { OpResult, Result } from './result.ts';

import type {
  Op,
  OpContext,
  UseArg,
  OpSpec,
  RunContext,
  SleepOptions,
  SpecDeps,
  SpecErrors,
} from './types.ts';

type Settled = Result<unknown, unknown>;

// A defect that ends an aborted run keeps the abort reason: among the lost endings, and as its cause when it has none.
function noteAbort(defect: unknown, reason: unknown, lost: unknown[]): void {
  if (!lost.includes(reason)) {
    lost.push(reason);
  }
  if (defect instanceof Error && !Object.hasOwn(defect, 'cause')) {
    Object.defineProperty(defect, 'cause', {
      value: reason,
      writable: true,
      configurable: true,
      enumerable: false,
    });
  }
}

// Cleanup throws replace the ending they ran after. The thrown value stays the defect; what it replaced is reported as errors.
function boundaryDefect(
  thrown: unknown,
  failed: FailSignal | undefined,
  ctx: ResolvedContext,
): unknown {
  const { signal } = ctx;
  const reason: unknown = signal.reason;
  let defect = thrown;
  const lost: unknown[] = [];
  const cleanups: unknown[] = [];
  let base: unknown = thrown;
  while (base instanceof SuppressedError) {
    cleanups.unshift(base.error);
    base = base.suppressed;
  }
  if (cleanups.length > 0) {
    defect = cleanups[0];
    lost.push(isFailSignal(base) ? base.error : base, ...cleanups.slice(1));
  } else if (failed !== undefined) {
    lost.push(failed.error);
  }
  if (signal.aborted && defect !== reason) {
    noteAbort(defect, reason, lost);
  }
  if (lost.length > 0) {
    reportEnding(ctx, { kind: 'defect', value: defect, errors: lost });
  }
  return defect;
}

export function op<Spec extends OpSpec = {}>(
  name: string,
): <A>(
  body: (ctx: OpContext<SpecErrors<Spec>, SpecDeps<Spec>>) => Promise<A>,
) => Op<A, SpecErrors<Spec>, SpecDeps<Spec>> {
  if (name === '') {
    throw new RangeError('op name must not be empty');
  }
  type E = SpecErrors<Spec>;
  type R = SpecDeps<Spec>;
  return <A>(body: (ctx: OpContext<E, R>) => Promise<A>): Op<A, E, R> => {
    const run = async (deps: R, ctx?: RunContext): Promise<OpResult<A, E>> => {
      const resolved = resolveContext(ctx);
      if (resolved.signal.aborted) {
        throw resolved.signal.reason;
      }
      const { attempt } = resolved;
      let failed: FailSignal | undefined;
      let settled = false;
      const bodyCtx: OpContext<E, R> = {
        deps,
        signal: resolved.signal,
        attempt,
        waitUntil(detached: Op<unknown, unknown, R>): void {
          if (settled) {
            throw new TypeError('waitUntil was called after the op had settled');
          }
          if (resolved.signal.aborted) {
            throw resolved.signal.reason;
          }
          // The signal is read first (an invalid grace period throws here), so nothing is registered for work that cannot start.
          const detachedSignal = detachedSignalOf(resolved);
          // The sink gets the promise before the op starts, so a refusing sink leaves the op unstarted.
          let start: (work: Settled | PromiseLike<Settled>) => void = () => undefined;
          sinkOf(resolved)(
            new Promise<Settled>((resolve) => {
              start = resolve;
            }),
          );
          start(
            invoke(settle(detached), deps, {
              ...resolved,
              signal: detachedSignal,
              attempt: 1,
            }).then((r) => (r as { readonly value: Settled }).value),
          );
        },
        async use<B, E2, R2>(sub: UseArg<B, E2, R2, E, R>): Promise<B> {
          if (resolved.signal.aborted) {
            throw resolved.signal.reason;
          }
          const result = await invoke(sub as unknown as Op<B, E, R>, deps, {
            ...resolved,
            attempt: 1,
          });
          if (result.kind === 'ok') {
            return result.value;
          }
          failed = new FailSignal(result.error);
          throw failed;
        },
        fail(error: E): never {
          failed = new FailSignal(error);
          throw failed;
        },
        now: () => resolved.clock.now(),
        sleep(ms: number, options?: SleepOptions): Promise<void> {
          const signal =
            options?.signal === null ? undefined : (options?.signal ?? resolved.signal);
          return resolved.clock.sleep(ms, { signal });
        },
        random: () => resolved.random(),
      };
      // A body that is not async may throw (for example through fail) before it returns a promise.
      let pending: Promise<A>;
      try {
        pending = body(bodyCtx);
      } catch (thrown) {
        pending = Promise.reject(thrown);
      }
      const failure = (error: E): OpResult<A, E> => {
        // A typed failure that ends an aborted run wins over the abort; the reason is kept as errors.
        if (resolved.signal.aborted) {
          reportEnding(resolved, {
            kind: 'failure',
            value: error,
            errors: [resolved.signal.reason],
          });
        }
        return err(error);
      };
      let value: A;
      try {
        value = await pending;
        settled = true;
      } catch (thrown) {
        settled = true;
        if (isFailSignal(thrown)) {
          return failure(thrown.error as E);
        }
        throw boundaryDefect(thrown, failed, resolved);
      }
      if (failed !== undefined) {
        return failure(failed.error as E);
      }
      return ok(value);
    };
    // The name is the function's own name: it shows in stack frames.
    return Object.defineProperty(run, 'name', { value: name });
  };
}
