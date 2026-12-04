// race / any: first to settle, first to succeed; losers are aborted and awaited.
import { endWith } from '@better-effect/kernel';
import type { ObservedEnding } from '@better-effect/kernel';
import { isAborted, linkAbort } from '@better-effect/kernel';
import { invoke } from '@better-effect/kernel';
import { ok } from '@better-effect/kernel';
import type { OpResult } from '@better-effect/kernel';
import type { AnyOp, DepsOfAll, ErrorOf, Op, RunContext, ValueOf } from '@better-effect/kernel';

export const LOSER_ABORT_MESSAGE = 'a competing op has already decided the race';
export const EMPTY_RACE_MESSAGE = 'race and any need at least one op';
// Race only: microtask turns granted before each further racer starts, so an ending that is already on its way can still prevent that start.
// any starts its racers back to back: a defect must still find every started sibling to abort and await.
export const START_SETTLE_TURNS = 8;

type AnyRun = Op<unknown, unknown, unknown>;
type Mode = 'race' | 'any';

async function settleTurns(): Promise<void> {
  for (let turn = 0; turn < START_SETTLE_TURNS; turn += 1) {
    await Promise.resolve();
  }
}

async function runRace(
  mode: Mode,
  input: unknown,
  deps: unknown,
  ctx: RunContext | undefined,
): Promise<OpResult<unknown, unknown>> {
  const caller = ctx?.signal;
  caller?.throwIfAborted();
  const live = new Set<AbortController>();
  const unlinks: (() => void)[] = [];

  const endings: ObservedEnding[] = [];
  const state: { decided: boolean; winner: { readonly value: unknown } | undefined } = {
    decided: false,
    winner: undefined,
  };
  let ownReason: { readonly value: unknown } | undefined;
  const tracked: Promise<void>[] = [];

  // The decision aborts every other racer; they see a reason that names the race, not the winner.
  const decide = (): void => {
    state.decided = true;
    const reason: unknown = new DOMException(LOSER_ABORT_MESSAGE, 'AbortError');
    ownReason = { value: reason };
    for (const racer of live) {
      racer.abort(reason);
    }
  };
  const onResult = (racer: AbortController, result: OpResult<unknown, unknown>): void => {
    live.delete(racer);
    if (state.decided) {
      return;
    }
    if (result.kind === 'ok') {
      state.winner = { value: result.value };
      decide();
      return;
    }
    endings.push({ kind: 'failure', value: result.error });
    if (mode === 'race') {
      decide();
    }
  };
  const onThrown = (racer: AbortController, thrown: unknown): void => {
    live.delete(racer);
    if (isAborted(caller) && Object.is(caller?.reason, thrown)) {
      if (!state.decided) {
        endings.push({ kind: 'aborted', value: thrown });
        decide();
      }
      return;
    }
    if (ownReason !== undefined && Object.is(ownReason.value, thrown)) {
      return;
    }
    endings.push({ kind: 'defect', value: thrown });
    decide();
  };

  // The next op to start, or undefined when the input is exhausted or its producer threw (that throw is a defect).
  const pull = (iterator: Iterator<AnyRun>): IteratorYieldResult<AnyRun> | undefined => {
    try {
      const step = iterator.next();
      return step.done === true ? undefined : step;
    } catch (thrown) {
      endings.push({ kind: 'defect', value: thrown });
      decide();
      return undefined;
    }
  };
  let started = 0;
  const stopped = (): boolean => state.decided || isAborted(caller);
  const empty = (): boolean => started === 0 && endings.length === 0 && !isAborted(caller);
  // After every racer settled: a defect wins, then the winner, then the last typed failure (earlier ones are errors).
  const conclude = (): OpResult<unknown, unknown> => {
    if (!state.decided && isAborted(caller)) {
      endings.push({ kind: 'aborted', value: caller?.reason });
    }
    if (endings.some((ending) => ending.kind === 'defect')) {
      return endWith(ctx, endings);
    }
    if (state.winner !== undefined) {
      return ok(state.winner.value);
    }
    // First success found nothing: the last typed failure ends the run, earlier ones are errors.
    const lastFailure = endings.findLast((ending) => ending.kind === 'failure');
    const ordered =
      lastFailure === undefined
        ? endings
        : [lastFailure, ...endings.filter((ending) => ending !== lastFailure)];
    return endWith(ctx, ordered);
  };
  try {
    const iterator = (input as Iterable<AnyRun>)[Symbol.iterator]();
    for (let step = pull(iterator); step !== undefined; step = pull(iterator)) {
      if (started > 0 && mode === 'race') {
        await settleTurns();
      }
      if (stopped()) {
        break;
      }
      started += 1;
      const racer = new AbortController();
      live.add(racer);
      unlinks.push(linkAbort(caller, racer));
      tracked.push(
        invoke(step.value, deps, { ...ctx, signal: racer.signal }).then(
          (result) => {
            onResult(racer, result);
          },
          (thrown: unknown) => {
            onThrown(racer, thrown);
          },
        ),
      );
    }
    if (empty()) {
      throw new RangeError(EMPTY_RACE_MESSAGE);
    }
    await Promise.all(tracked);
  } finally {
    unlinks.forEach((unlink) => {
      unlink();
    });
  }
  return conclude();
}

export function race<const T extends readonly AnyOp[]>(
  ops: T,
): NoInfer<Op<ValueOf<T[number]>, ErrorOf<T[number]>, DepsOfAll<T>>>;
export function race<A, E, R>(ops: Iterable<Op<A, E, R>>): NoInfer<Op<A, E, R>>;
export function race(ops: unknown): Op<unknown, unknown, never> {
  return (deps: unknown, ctx?: RunContext) => runRace('race', ops, deps, ctx);
}

export function any<const T extends readonly AnyOp[]>(
  ops: T,
): NoInfer<Op<ValueOf<T[number]>, ErrorOf<T[number]>, DepsOfAll<T>>>;
export function any<A, E, R>(ops: Iterable<Op<A, E, R>>): NoInfer<Op<A, E, R>>;
export function any(ops: unknown): Op<unknown, unknown, never> {
  return (deps: unknown, ctx?: RunContext) => runRace('any', ops, deps, ctx);
}
