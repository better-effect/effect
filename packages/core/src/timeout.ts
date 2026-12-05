// timeout: a deadline for an op; at the deadline the op is aborted and waited for, then the run ends with a typed TimeoutLimitError failure or the fallback.
import { checkMs, isAborted, linkAbort, resolveContext } from '@better-effect/kernel';
import { idempotent } from './idempotent.ts';
import type { Idempotent } from './idempotent.ts';
import { reportEnding, withSink } from '@better-effect/kernel';
import { invoke } from '@better-effect/kernel';
import { runReturned } from '@better-effect/kernel';
import { err } from '@better-effect/kernel';
import type { OpResult } from '@better-effect/kernel';
import { TimeoutLimitError } from '@better-effect/kernel';
import type {
  Op,
  ReturnedDeps,
  ReturnedError,
  ReturnedValue,
  RunContext,
  TimeoutOptions,
} from '@better-effect/kernel';

export const INVALID_TIMEOUT_MESSAGE = 'timeout needs a limit of 0 or more milliseconds (not NaN)';

type Ended = { readonly result: OpResult<unknown, unknown> } | { readonly thrown: unknown };

async function runTimeout(
  target: Op<unknown, unknown, unknown>,
  ms: number,
  options: TimeoutOptions<unknown> | undefined,
  deps: unknown,
  ctx: RunContext | undefined,
): Promise<OpResult<unknown, unknown>> {
  checkMs(ms, INVALID_TIMEOUT_MESSAGE);
  const caller = resolveContext(ctx);
  caller.signal.throwIfAborted();
  const sink = withSink(ctx);
  const child = new AbortController();
  const timer = new AbortController();
  const unlink = linkAbort(caller.signal, child);
  const expiry = new TimeoutLimitError({ ms });
  const state = { expired: false };
  if (ms !== Infinity) {
    caller.clock.sleep(ms, { signal: timer.signal }).then(
      () => {
        state.expired = true;
        child.abort(expiry);
      },
      () => undefined,
    );
  }
  // An ending that does not come from the deadline passes through; a defect that surfaces after the deadline wins, with the deadline kept as errors.
  const passThrough = (outcome: Ended): OpResult<unknown, unknown> => {
    if (!('thrown' in outcome)) {
      return outcome.result;
    }
    if (state.expired) {
      const inner = sink.find(outcome.thrown)?.errors ?? [];
      reportEnding(ctx, {
        kind: 'defect',
        value: outcome.thrown,
        errors: inner.includes(expiry) ? inner : [...inner, expiry],
      });
    }
    throw outcome.thrown;
  };
  let ended: Ended;
  try {
    ended = await invoke(target, deps, { ...sink.ctx, signal: child.signal }).then(
      (result) => ({ result }),
      (thrown: unknown) => ({ thrown }),
    );
  } finally {
    timer.abort();
    unlink();
    sink.release();
  }
  if (!state.expired || ('thrown' in ended && !Object.is(ended.thrown, expiry))) {
    return passThrough(ended);
  }
  if (isAborted(caller.signal)) {
    reportEnding(ctx, { kind: 'aborted', value: caller.signal.reason, errors: [expiry] });
    throw caller.signal.reason;
  }
  if (options === undefined) {
    return err(expiry);
  }
  const { orElse } = options;
  return runReturned(orElse(), deps, ctx);
}

export function timeout<A, E, R>(
  op: Op<A, E, R> & Idempotent,
  ms: number,
): NoInfer<Op<A, E | TimeoutLimitError, R> & Idempotent>;
export function timeout<A, E, R>(
  op: Op<A, E, R>,
  ms: number,
): NoInfer<Op<A, E | TimeoutLimitError, R>>;
export function timeout<A, E, R, X>(
  op: Op<A, E, R>,
  ms: number,
  options: TimeoutOptions<X>,
): NoInfer<Op<A | ReturnedValue<X>, E | ReturnedError<X>, R & ReturnedDeps<X>>>;
export function timeout(
  op: Op<unknown, unknown, unknown>,
  ms: number,
  options?: TimeoutOptions<unknown>,
): Op<unknown, unknown, unknown> {
  const timed = (deps: unknown, ctx?: RunContext): Promise<OpResult<unknown, unknown>> =>
    runTimeout(op, ms, options, deps, ctx);
  // The mark survives only a plain deadline: a fallback is another op nobody vouched for.
  return options === undefined && 'idempotent' in op ? idempotent(timed) : timed;
}
