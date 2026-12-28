// eslint-disable-next-line node/no-unpublished-import -- a package-private `imports` entry of this package, which the rule cannot resolve
import { bodyEnded, enter, leave, waitEnd, waitStart } from '#live-registry';
import { resolveContext } from './internal/context.ts';
import type { ResolvedContext } from './internal/context.ts';
import { reportEnding } from './internal/ending.ts';
import { FailSignal, isFailSignal } from './internal/fail-signal.ts';
import { invoke } from './internal/invoke.ts';
import { detachedSignalOf, sinkOf } from './internal/join.ts';
import { LIVE_PARENT } from './internal/live-registry-types.ts';
import type { LiveHandle } from './internal/live-registry-types.ts';
import { DIRECT, throughHook } from './internal/run-hook.ts';
import type { HookEntry } from './internal/run-hook.ts';
import { settle } from './outcome.ts';
import { panic } from './panic.ts';
import { err, ok } from './result.ts';
import type { OpResult, Result } from './result.ts';

import type {
  Op,
  OpContext,
  OpSpec,
  RunContext,
  SleepOptions,
  SpecDeps,
  SpecErrors,
} from './types.ts';

type Settled = Result<unknown, unknown>;

function isOp<A, E, R>(value: unknown): value is Op<A, E, R> {
  return typeof value === 'function';
}

function isHandle(value: unknown): value is LiveHandle {
  return typeof value === 'object' && value !== null && 'id' in value && 'name' in value;
}

function parentOf(resolved: ResolvedContext): LiveHandle | undefined {
  const parent: unknown = Reflect.get(resolved, LIVE_PARENT);
  return isHandle(parent) ? parent : undefined;
}

function childOf(resolved: ResolvedContext, live: LiveHandle | undefined): ResolvedContext {
  const child = { ...resolved, [LIVE_PARENT]: live };
  return child;
}

function foreignFailure(signal: FailSignal, thrownIn: string): TypeError {
  return new TypeError(
    `a fail() from op '${signal.opName}' was thrown inside op '${thrownIn}'. Fix: use this op's own fail, and declare the error in this op's spec`,
    { cause: signal.error },
  );
}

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

function rejectEscaped(
  error: unknown,
  name: string,
  raised: readonly FailSignal[],
  ctx: ResolvedContext,
): never {
  const escaped = isFailSignal(error) ? foreignFailure(error, name) : error;
  return panic(boundaryDefect(escaped, raised.at(-1), ctx));
}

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

/**
 * Makes a named op from an async body that gets its deps and its context.
 *
 * @see https://better-effect.dev/api/core/op
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- `{}` is the empty deps default: the neutral element of an intersection, and `{} extends R` detects optional deps
export function op<Spec extends OpSpec = {}>(
  name: string,
): <A>(
  body: (ctx: OpContext<SpecErrors<Spec>, SpecDeps<Spec>>) => Promise<A>,
) => Op<A, SpecErrors<Spec>, SpecDeps<Spec>> {
  if (name === '') {
    return panic(new RangeError('op name must not be empty'));
  }
  type E = SpecErrors<Spec>;
  type R = SpecDeps<Spec>;
  return <A>(body: (ctx: OpContext<E, R>) => Promise<A>): Op<A, E, R> => {
    const run = async (
      deps: R,
      ctx?: RunContext,
      entry: HookEntry = DIRECT,
    ): Promise<OpResult<A, E>> => {
      const resolved = resolveContext(ctx);
      const hooked = throughHook(run, deps, ctx, resolved, entry);
      if (hooked !== undefined) return hooked;
      if (resolved.signal.aborted) {
        return panic(resolved.signal.reason);
      }
      const live = enter(name, parentOf(resolved), resolved.signal);
      // one async function: a second one would settle every op call a microtask turn later
      try {
        const { attempt } = resolved;
        const raised: FailSignal<E>[] = [];
        const raise = (error: E): never => {
          const signal = new FailSignal(error, name);
          raised.push(signal);
          return panic(signal);
        };
        let settled = false;
        const bodyCtx: OpContext<E, R> = {
          deps,
          signal: resolved.signal,
          attempt,
          waitUntil(detached: Op<unknown, unknown, R>): void {
            if (settled) {
              return panic(new TypeError('waitUntil was called after the op had settled'));
            }
            if (resolved.signal.aborted) {
              return panic(resolved.signal.reason);
            }
            const detachedSignal = detachedSignalOf(resolved);
            let start: (work: Settled | PromiseLike<Settled>) => void = () => undefined;
            sinkOf(resolved)(
              new Promise<Settled>((resolve) => {
                start = resolve;
              }),
            );
            const detachedCtx = { ...childOf(resolved, live), signal: detachedSignal };
            start(
              // eslint-disable-next-line promise/prefer-await-to-then -- the detached run settles on its own, nothing awaits it
              invoke(settle(detached), deps, detachedCtx).then((r): Settled =>
                r.kind === 'ok' ? r.value : r.error,
              ),
            );
          },
          async use<B>(sub: Op<B, E, R>): Promise<B> {
            if (resolved.signal.aborted) {
              return panic(resolved.signal.reason);
            }
            if (!isOp<B, E, R>(sub)) {
              return panic(new TypeError('use needs an op'));
            }
            waitStart(live);
            try {
              const result = await invoke(sub, deps, childOf(resolved, live));
              if (result.kind === 'ok') {
                return result.value;
              }
              return raise(result.error);
            } finally {
              waitEnd(live);
            }
          },
          fail(error: E): never {
            return raise(error);
          },
          now: () => resolved.clock.now(),
          async sleep(ms: number, options?: SleepOptions): Promise<void> {
            const signal =
              options?.signal === null ? undefined : (options?.signal ?? resolved.signal);
            await resolved.clock.sleep(ms, { signal });
          },
          random: () => resolved.random(),
        };
        let pending: Promise<A>;
        try {
          pending = body(bodyCtx);
        } catch (error) {
          // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- abort reasons and defects are arbitrary values by design
          pending = Promise.reject(error);
        }
        const failure = (error: E): OpResult<A, E> => {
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
          try {
            value = await pending;
          } finally {
            bodyEnded(live);
          }
          settled = true;
        } catch (error) {
          settled = true;
          const own = raised.find((signal) => signal === error);
          if (own !== undefined) {
            return failure(own.error);
          }
          return rejectEscaped(error, name, raised, resolved);
        }
        const last = raised.at(-1);
        if (last !== undefined) {
          return failure(last.error);
        }
        return ok(value);
      } finally {
        leave(live);
      }
    };
    return Object.defineProperty(run, 'name', { value: name });
  };
}
