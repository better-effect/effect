// timeout: a deadline for an op; at the deadline the op is aborted and waited for, then the run ends with a typed Timeout failure or the fallback.
import { linkAbort, resolveContext } from './internal/context.ts';
import { idempotent } from './idempotent.ts';
import type { Idempotent } from './idempotent.ts';
import { reportEnding, withSink } from './internal/ending.ts';
import { invoke } from './internal/invoke.ts';
import { runReturned } from './internal/returned.ts';
import { err } from './result.ts';
import type { OpResult } from './result.ts';
import { Timeout } from './tagged.ts';
import type {
  Op,
  ReturnedDeps,
  ReturnedError,
  ReturnedValue,
  RunContext,
  TimeoutOptions,
} from './types.ts';

export const INVALID_TIMEOUT_MESSAGE = 'timeout needs a limit of 0 or more milliseconds (not NaN)';

// Read through a function so the flag is re-read after the awaits (it may have changed meanwhile).
function isAborted(signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true;
}

type Ended = { readonly result: OpResult<unknown, unknown> } | { readonly thrown: unknown };

async function runTimeout(
  target: Op<unknown, unknown, unknown>,
  ms: number,
  options: TimeoutOptions<unknown> | undefined,
  deps: unknown,
  ctx: RunContext | undefined,
): Promise<OpResult<unknown, unknown>> {
  if (Number.isNaN(ms) || ms < 0) {
    throw new RangeError(INVALID_TIMEOUT_MESSAGE);
  }
  const caller = resolveContext(ctx);
  if (caller.signal.aborted) {
    throw caller.signal.reason;
  }
  const sink = withSink(ctx);
  const child = new AbortController();
  const timer = new AbortController();
  const unlink = linkAbort(caller.signal, child);
  const expiry = new Timeout({ ms });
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
  if (!state.expired) {
    if ('thrown' in ended) {
      throw ended.thrown;
    }
    return ended.result;
  }
  if ('thrown' in ended && !Object.is(ended.thrown, expiry)) {
    // A defect that surfaces after the deadline wins; the deadline is kept as errors.
    const inner = sink.find(ended.thrown)?.errors ?? [];
    reportEnding(ctx, {
      kind: 'defect',
      value: ended.thrown,
      errors: inner.includes(expiry) ? inner : [...inner, expiry],
    });
    throw ended.thrown;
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
): NoInfer<Op<A, E | Timeout, R> & Idempotent>;
export function timeout<A, E, R>(op: Op<A, E, R>, ms: number): NoInfer<Op<A, E | Timeout, R>>;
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
