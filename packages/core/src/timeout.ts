import {
  TimeoutLimitError,
  checkMs,
  endWith,
  err,
  ok,
  reportEnding,
  resolveContext,
  runReturned,
  scope,
  settle,
} from '@better-effect/kernel';
import { invoke } from '@better-effect/kernel/internal';
import { idempotent } from './idempotent.ts';
import type { Idempotent } from './idempotent.ts';
import type {
  Ok,
  Op,
  OpResult,
  Result,
  ReturnedDeps,
  ReturnedError,
  ReturnedValue,
  RunContext,
  Scope,
  Task,
  TimeoutOptions,
} from '@better-effect/kernel';

export const INVALID_TIMEOUT_MESSAGE = 'timeout needs a limit of 0 or more milliseconds (not NaN)';

type Outcome = Result<unknown, unknown>;
type Ending = Exclude<Outcome, Ok<unknown>>;
type Racing = { expired: boolean; work: Task<Outcome, unknown> | undefined };

function valueOf(outcome: Ending): unknown {
  switch (outcome.kind) {
    case 'failure':
      return outcome.error;
    case 'defect':
      return outcome.defect;
    case 'aborted':
      return outcome.reason;
    default:
      return outcome satisfies never;
  }
}

function lostWith(outcome: Ending, expiry: TimeoutLimitError): readonly unknown[] {
  const lost = outcome.errors ?? [];
  return lost.includes(expiry) ? lost : [...lost, expiry];
}

function surfaced(outcome: Ending, expiry: TimeoutLimitError): boolean {
  return outcome.kind !== 'failure' && !Object.is(valueOf(outcome), expiry);
}

function passThrough(ctx: RunContext | undefined, outcome: Ending): OpResult<never, unknown> {
  const value = valueOf(outcome);
  reportEnding(ctx, { kind: outcome.kind, value, errors: outcome.errors ?? [] });
  return endWith(ctx, [{ kind: outcome.kind, value }]);
}

function endsWithDefect(
  ctx: RunContext | undefined,
  outcome: Ending,
  expiry: TimeoutLimitError,
): OpResult<never, unknown> {
  const value = valueOf(outcome);
  reportEnding(ctx, { kind: 'defect', value, errors: lostWith(outcome, expiry) });
  return endWith(ctx, [{ kind: 'defect', value }]);
}

type Expired = {
  readonly expiry: TimeoutLimitError;
  readonly caller: AbortSignal;
  readonly options: TimeoutOptions<unknown> | undefined;
  readonly deps: unknown;
  readonly ctx: RunContext | undefined;
};

async function afterDeadline(
  outcome: Outcome,
  expired: Expired,
): Promise<OpResult<unknown, unknown>> {
  const { expiry, caller, options, deps, ctx } = expired;
  if (outcome.kind !== 'ok' && surfaced(outcome, expiry)) {
    return endsWithDefect(ctx, outcome, expiry);
  }
  if (caller.aborted) {
    reportEnding(ctx, { kind: 'aborted', value: caller.reason, errors: [expiry] });
    caller.throwIfAborted();
  }
  if (options === undefined) {
    return err(expiry);
  }
  const { orElse } = options;
  return runReturned(orElse(), deps, ctx);
}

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
    racing.work?.abort(expiry);
    return ok(undefined);
  };
  const body = async (racers: Scope<unknown, unknown>): Promise<Outcome> => {
    if (ms !== Infinity) {
      racers.spawn(settle(deadline));
    }
    racing.work = racers.spawn(settle(target), { signal: caller.signal });
    const settled = await racing.work.done;
    return settled.kind === 'ok' ? settled.value : settled;
  };
  const joined = (await invoke(scope(body), deps, unlinked)) as Ok<Outcome>;
  const outcome = joined.value;
  if (!racing.expired) {
    return outcome.kind === 'ok' ? outcome : passThrough(ctx, outcome);
  }
  return afterDeadline(outcome, { expiry, caller: caller.signal, options, deps, ctx });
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
  return options === undefined && 'idempotent' in op ? idempotent(timed) : timed;
}
