// race / any: first to settle, first to succeed; losers are aborted and awaited.
import { combineEndings } from './internal/combine.ts';
import type { ObservedEnding } from './internal/combine.ts';
import { linkAbort } from './internal/context.ts';
import { reportEnding } from './internal/ending.ts';
import { invoke } from './internal/invoke.ts';
import { err, ok } from './result.ts';
import type { OpResult } from './result.ts';
import type { AnyOp, DepsOfAll, ErrorOf, Op, RunContext, ValueOf } from './types.ts';

export const LOSER_ABORT_MESSAGE = 'a competing op has already decided the race';
export const EMPTY_RACE_MESSAGE = 'race and any need at least one op';
// Race only: microtask turns granted before each further racer starts, so an ending that is already on its way can still prevent that start.
// any starts its racers back to back: a defect must still find every started sibling to abort and await.
export const START_SETTLE_TURNS = 8;

type AnyRun = Op<unknown, unknown, unknown>;
type Mode = 'race' | 'any';

// Read through a function so the state is re-read after the awaits (it may have changed meanwhile).
function isAborted(signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true;
}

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
  if (isAborted(caller)) {
    throw caller?.reason;
  }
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
    } else if (mode === 'race') {
      endings.push({ kind: 'failure', value: result.error });
      decide();
    } else {
      endings.push({ kind: 'failure', value: result.error });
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

  let started = 0;
  try {
    const iterator = (input as Iterable<AnyRun>)[Symbol.iterator]();
    for (;;) {
      let step: IteratorResult<AnyRun>;
      try {
        step = iterator.next();
      } catch (thrown) {
        endings.push({ kind: 'defect', value: thrown });
        decide();
        break;
      }
      if (step.done === true) {
        break;
      }
      if (started > 0 && mode === 'race') {
        await settleTurns();
      }
      if (state.decided || isAborted(caller)) {
        break;
      }
      started += 1;
      const racer = new AbortController();
      live.add(racer);
      unlinks.push(caller === undefined ? () => undefined : linkAbort(caller, racer));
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
    if (started === 0 && endings.length === 0 && !isAborted(caller)) {
      throw new RangeError(EMPTY_RACE_MESSAGE);
    }
    await Promise.all(tracked);
  } finally {
    for (const unlink of unlinks) {
      unlink();
    }
  }

  if (!state.decided && isAborted(caller)) {
    endings.push({ kind: 'aborted', value: caller?.reason });
  }
  if (endings.some((ending) => ending.kind === 'defect')) {
    return finish(ctx, endings);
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
  return finish(ctx, ordered);
}

function finish(
  ctx: RunContext | undefined,
  endings: readonly ObservedEnding[],
): OpResult<never, unknown> {
  const combined = combineEndings(endings);
  if (combined.errors.length > 0) {
    reportEnding(ctx, combined);
  }
  if (combined.kind === 'failure') {
    return err(combined.value);
  }
  throw combined.value;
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
