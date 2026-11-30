// op: builder for typed ops. The body is a native async function; typed failures travel as Result values.
/* eslint-disable @typescript-eslint/no-empty-object-type, @typescript-eslint/only-throw-error, @typescript-eslint/prefer-promise-reject-errors -- {} is the empty deps default; abort reasons and failure sentinels are thrown as-is by design */
import { NEVER_ABORTED_SIGNAL, resolveContext } from './internal/context.ts';
import type { ResolvedContext } from './internal/context.ts';
import { reportEnding } from './internal/ending.ts';
import { FailSignal, isFailSignal } from './internal/fail-signal.ts';
import { invoke } from './internal/invoke.ts';
import { err, ok } from './result.ts';
import type { Result } from './result.ts';
import type {
  Op,
  OpContext,
  OpSpec,
  RunContext,
  SleepOptions,
  SpecDeps,
  SpecErrors,
} from './types.ts';

// Settles with the body. When the signal fires and the body has not noticed it (no abort-aware call rejected)
// by the next macrotask, rejects with the abort reason so an oblivious body cannot hang the run.
function raceAbort<A>(
  pending: Promise<A>,
  signal: AbortSignal,
  noticed: () => boolean,
): Promise<A> {
  if (signal === NEVER_ABORTED_SIGNAL) {
    return pending;
  }
  return new Promise<A>((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onAbort = (): void => {
      timer = setTimeout(() => {
        if (!noticed()) {
          reject(signal.reason);
        }
      }, 0);
    };
    const cleanup = (): void => {
      signal.removeEventListener('abort', onAbort);
      clearTimeout(timer);
    };
    signal.addEventListener('abort', onAbort, { once: true });
    pending.then(
      (value) => {
        cleanup();
        resolve(value);
      },
      (thrown: unknown) => {
        cleanup();
        reject(thrown);
      },
    );
  });
}

// Cleanup throws replace the ending they ran after. The thrown value stays the defect; what it replaced is reported as suppressed.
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
  if (cleanups.length > 0 && (isFailSignal(base) || (signal.aborted && base === reason))) {
    defect = cleanups[0];
    lost.push(isFailSignal(base) ? base.error : base, ...cleanups.slice(1));
  } else if (failed !== undefined) {
    lost.push(failed.error);
  }
  if (signal.aborted && defect !== reason) {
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
  if (lost.length > 0) {
    reportEnding(ctx, { kind: 'defect', value: defect, suppressed: lost });
  }
  return defect;
}

export function op<Spec extends OpSpec = {}>(): <A>(
  body: (ctx: OpContext<SpecErrors<Spec>, SpecDeps<Spec>>) => Promise<A>,
) => Op<A, SpecErrors<Spec>, SpecDeps<Spec>> {
  type E = SpecErrors<Spec>;
  type R = SpecDeps<Spec>;
  return <A>(body: (ctx: OpContext<E, R>) => Promise<A>): Op<A, E, R> =>
    async (deps: R, ctx?: RunContext): Promise<Result<A, E>> => {
      const resolved = resolveContext(ctx);
      if (resolved.signal.aborted) {
        throw resolved.signal.reason;
      }
      let failed: FailSignal | undefined;
      let observed = false;
      let usesInFlight = 0;
      const bodyCtx: OpContext<E, R> = {
        deps,
        signal: resolved.signal,
        async use<B>(sub: Op<B, E, R>): Promise<B> {
          if (resolved.signal.aborted) {
            throw resolved.signal.reason;
          }
          usesInFlight += 1;
          const result = await invoke(sub, deps, resolved)
            .catch((thrown: unknown) => {
              observed ||= resolved.signal.aborted;
              throw thrown;
            })
            .finally(() => {
              usesInFlight -= 1;
            });
          if (result.ok) {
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
          return resolved.clock.sleep(ms, { signal }).catch((thrown: unknown) => {
            observed ||= resolved.signal.aborted;
            throw thrown;
          });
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
      const failure = (error: E): Result<A, E> => {
        // A typed failure that ends an aborted run wins over the abort; the reason is kept as suppressed.
        if (resolved.signal.aborted) {
          reportEnding(resolved, {
            kind: 'failure',
            value: error,
            suppressed: [resolved.signal.reason],
          });
        }
        return err(error);
      };
      let value: A;
      try {
        value = await raceAbort(pending, resolved.signal, () => observed || usesInFlight > 0);
      } catch (thrown) {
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
}
