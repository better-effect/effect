import { TimeoutLimitError, causeOf, err, ok, scope, settle } from '@better-effect/kernel';
import {
  checkMs,
  endWith,
  invoke,
  reportEnding,
  resolveContext,
  startAbandonable,
} from '@better-effect/kernel/internal';
import type { Abandonable } from '@better-effect/kernel/internal';
import { idempotent } from './idempotent.ts';
import type { Idempotent } from './idempotent.ts';
import { okValue } from './ok-value.ts';
import type {
  AnyOp,
  Ok,
  Op,
  OpResult,
  Result,
  ReturnedDeps,
  ReturnedError,
  ReturnedValue,
  RunContext,
  RunnableOp,
  Scope,
  TimeoutOptions,
} from '@better-effect/kernel';

export const INVALID_TIMEOUT_MESSAGE = 'timeout needs a limit of 0 or more milliseconds (not NaN)';

type Outcome = Result<unknown, unknown>;
type Ending = Exclude<Outcome, Ok<unknown>>;
interface Racing {
  expired: boolean;
  work: Abandonable<unknown, unknown> | undefined;
}

function lostWith(outcome: Ending, expiry: TimeoutLimitError): readonly unknown[] {
  const lost = outcome.errors ?? [];
  return lost.includes(expiry) ? lost : [...lost, expiry];
}

function surfaced(outcome: Ending, expiry: TimeoutLimitError): boolean {
  return outcome.kind !== 'failure' && !Object.is(causeOf(outcome), expiry);
}

function passThrough(ctx: RunContext | undefined, outcome: Ending): OpResult<never, unknown> {
  const value = causeOf(outcome);
  reportEnding(ctx, { kind: outcome.kind, value, errors: outcome.errors ?? [] });
  return endWith(ctx, [{ kind: outcome.kind, value }]);
}

function endsWithDefect(
  ctx: RunContext | undefined,
  outcome: Ending,
  expiry: TimeoutLimitError,
): OpResult<never, unknown> {
  const value = causeOf(outcome);
  reportEnding(ctx, { kind: 'defect', value, errors: lostWith(outcome, expiry) });
  return endWith(ctx, [{ kind: 'defect', value }]);
}

interface Expired {
  readonly expiry: TimeoutLimitError;
  readonly caller: AbortSignal;
  readonly fallback: TimeoutOptions<RunnableOp> | undefined;
  readonly deps: unknown;
  readonly ctx: RunContext | undefined;
}

async function afterDeadline(
  outcome: Outcome | undefined,
  expired: Expired,
): Promise<OpResult<unknown, unknown>> {
  const { expiry, caller, fallback, deps, ctx } = expired;
  if (outcome !== undefined && outcome.kind !== 'ok' && surfaced(outcome, expiry)) {
    return endsWithDefect(ctx, outcome, expiry);
  }
  if (caller.aborted) {
    reportEnding(ctx, { kind: 'aborted', value: caller.reason, errors: [expiry] });
    caller.throwIfAborted();
  }
  if (fallback === undefined) {
    return err(expiry);
  }
  const { orElse } = fallback;
  return invoke(orElse(), deps, ctx);
}

async function runTimeout(
  target: RunnableOp,
  ms: number,
  fallback: TimeoutOptions<RunnableOp> | undefined,
  deps: unknown,
  ctx: RunContext | undefined,
): Promise<OpResult<unknown, unknown>> {
  checkMs(ms, INVALID_TIMEOUT_MESSAGE);
  const caller = resolveContext(ctx);
  caller.signal.throwIfAborted();
  const expiry = new TimeoutLimitError({ ms });
  const racing: Racing = { expired: false, work: undefined };
  const unlinked = { ...ctx };
  Reflect.deleteProperty(unlinked, 'signal');
  const deadline = async (
    _deps: unknown,
    own?: RunContext,
  ): Promise<OpResult<undefined, never>> => {
    await resolveContext(own).clock.sleep(ms, { signal: own?.signal });
    racing.expired = true;
    racing.work?.abandon(expiry);
    return ok(undefined);
  };
  const body = async (racers: Scope<never, unknown>): Promise<Outcome | undefined> => {
    if (ms !== Infinity) {
      racers.spawn(settle(deadline));
    }
    racing.work = startAbandonable(target, deps, ctx);
    return racing.work.answer;
  };
  const outcome = okValue(await invoke(scope(body), deps, unlinked));
  if (!racing.expired && outcome !== undefined) {
    return outcome.kind === 'ok' ? outcome : passThrough(ctx, outcome);
  }
  return afterDeadline(outcome, { expiry, caller: caller.signal, fallback, deps, ctx });
}

/**
 * Ends with `TimeoutLimitError`, or with the fallback, when the op has not finished within the limit.
 *
 * @see https://better-effect.dev/api/core/timeout
 */
export function timeout<A, E, R>(
  op: Op<A, E, R> & Idempotent,
  ms: number,
): NoInfer<Op<A, E | TimeoutLimitError, R> & Idempotent>;
/**
 * Ends with `TimeoutLimitError`, or with the fallback, when the op has not finished within the limit.
 *
 * @see https://better-effect.dev/api/core/timeout
 */
export function timeout<A, E, R>(
  op: Op<A, E, R>,
  ms: number,
): NoInfer<Op<A, E | TimeoutLimitError, R>>;
/**
 * Ends with `TimeoutLimitError`, or with the fallback, when the op has not finished within the limit.
 *
 * @see https://better-effect.dev/api/core/timeout
 */
export function timeout<A, E, R, X extends AnyOp>(
  op: Op<A, E, R>,
  ms: number,
  options: TimeoutOptions<X>,
): NoInfer<Op<A | ReturnedValue<X>, E | ReturnedError<X>, R & ReturnedDeps<X>>>;
export function timeout(
  op: RunnableOp,
  ms: number,
  options?: TimeoutOptions<RunnableOp>,
): RunnableOp {
  const fallback = options === undefined ? undefined : { orElse: options.orElse };
  const timed = async (deps: unknown, ctx?: RunContext): Promise<OpResult<unknown, unknown>> =>
    runTimeout(op, ms, fallback, deps, ctx);
  return options === undefined && 'idempotent' in op ? idempotent(timed) : timed;
}
