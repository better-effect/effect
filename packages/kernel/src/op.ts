import { resolveContext } from './internal/context.ts';
import type { ResolvedContext } from './internal/context.ts';
import { CLEANUPS, isOutlived, openCleanups, tracked } from './internal/cleanups.ts';
import type { CleanupList, TrackedList } from './internal/cleanups.ts';
import { reportEnding } from './internal/ending.ts';
import { FailSignal, isFailSignal } from './internal/fail-signal.ts';
import { invoke } from './internal/invoke.ts';
import { detachedSignalOf, sinkOf } from './internal/join.ts';
import { DIRECT, throughHook } from './internal/run-hook.ts';
import type { HookEntry } from './internal/run-hook.ts';
import { settle } from './outcome.ts';
import { panic } from './panic.ts';
import { ResourceOutsideOp } from './resource-outside-op.ts';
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

function releasesOf(cleanups: CleanupList): readonly unknown[] | Promise<readonly unknown[]> {
  return cleanups.drain() ?? [];
}

function firstOf(native: readonly unknown[], causes: readonly unknown[], thrown: unknown): unknown {
  return native[0] ?? causes[0] ?? thrown;
}

function chainLost(
  base: unknown,
  native: readonly unknown[],
  failed: FailSignal | undefined,
  causes: readonly unknown[],
): unknown[] {
  const head: unknown = isFailSignal(base) ? base.error : base;
  if (native.length > 0) {
    return [head, ...native.slice(1), ...causes];
  }
  if (causes.length > 0) {
    return [head, ...causes.slice(1)];
  }
  return failed === undefined ? [] : [failed.error];
}

function boundaryDefect(
  thrown: unknown,
  failed: FailSignal | undefined,
  causes: readonly unknown[],
  ctx: ResolvedContext,
): unknown {
  const { signal } = ctx;
  const reason: unknown = signal.reason;
  let base: unknown = thrown;
  const native: unknown[] = [];
  while (base instanceof SuppressedError) {
    native.unshift(base.error);
    base = base.suppressed;
  }
  const defect: unknown = firstOf(native, causes, thrown);
  const lost: unknown[] = chainLost(base, native, failed, causes);
  if (signal.aborted && defect !== reason) {
    noteAbort(defect, reason, lost);
  }
  if (lost.length > 0) {
    reportEnding(ctx, { kind: 'defect', value: defect, errors: lost });
  }
  return defect;
}

function releaseDefect(causes: readonly unknown[], own: unknown, ctx: ResolvedContext): never {
  const defect: unknown = causes[0];
  const lost: unknown[] = own === undefined ? [] : [own];
  lost.push(...causes.slice(1));
  if (ctx.signal.aborted && defect !== ctx.signal.reason) {
    noteAbort(defect, ctx.signal.reason, lost);
  }
  if (lost.length > 0) {
    reportEnding(ctx, { kind: 'defect', value: defect, errors: lost });
  }
  return panic(defect);
}

async function outlivedDelivery(view: TrackedList, ctx: ResolvedContext): Promise<never> {
  const drained = view.drain();
  if (drained !== undefined) {
    await drained;
  }
  if (ctx.signal.aborted) {
    return panic(ctx.signal.reason);
  }
  return panic(new ResourceOutsideOp());
}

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
      const { attempt } = resolved;
      const cleanups = openCleanups();
      const raised: FailSignal<E>[] = [];
      const raise = (error: E): never => {
        const signal = new FailSignal(error, name);
        raised.push(signal);
        return panic(signal);
      };
      let settled = false;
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
          start(
            invoke(settle(detached), deps, {
              ...resolved,
              signal: detachedSignal,
              [CLEANUPS]: undefined,
              // eslint-disable-next-line promise/prefer-await-to-then -- the detached run settles on its own, nothing awaits it
            }).then((r): Settled => (r.kind === 'ok' ? r.value : r.error)),
          );
        },
        async use<B>(sub: Op<B, E, R>): Promise<B> {
          if (resolved.signal.aborted) {
            return panic(resolved.signal.reason);
          }
          if (!isOp<B, E, R>(sub)) {
            return panic(new TypeError('use needs an op'));
          }
          const view = tracked(cleanups);
          const result = await invoke(sub, deps, { ...resolved, [CLEANUPS]: view });
          if (result.kind === 'ok' && isOutlived(view)) {
            return outlivedDelivery(view, resolved);
          }
          if (result.kind === 'ok') {
            return result.value;
          }
          return raise(result.error);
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
      const thrownEnding = async (error: unknown): Promise<OpResult<A, E>> => {
        const own = raised.find((signal) => signal === error);
        const causes = await releasesOf(cleanups);
        if (own !== undefined) {
          return causes.length > 0
            ? releaseDefect(causes, own.error, resolved)
            : failure(own.error);
        }
        const escaped = isFailSignal(error) ? foreignFailure(error, name) : error;
        return panic(boundaryDefect(escaped, raised.at(-1), causes, resolved));
      };
      const settledEnding = async (value: A, abortedAtSettle: boolean): Promise<OpResult<A, E>> => {
        const last = raised.at(-1);
        const causes = await releasesOf(cleanups);
        if (last !== undefined) {
          return causes.length > 0
            ? releaseDefect(causes, last.error, resolved)
            : failure(last.error);
        }
        if (causes.length > 0) {
          return releaseDefect(causes, undefined, resolved);
        }
        if (!abortedAtSettle && resolved.signal.aborted) {
          return panic(resolved.signal.reason);
        }
        return ok(value);
      };
      let value: A;
      try {
        value = await pending;
        settled = true;
      } catch (error) {
        settled = true;
        return await thrownEnding(error);
      }
      return await settledEnding(value, resolved.signal.aborted);
    };
    return Object.defineProperty(run, 'name', { value: name });
  };
}
