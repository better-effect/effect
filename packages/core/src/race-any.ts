import { causeOf, ok, op, panic, scope, settle } from '@better-effect/kernel';
import { endWith, invoke, isAborted, reportEnding } from '@better-effect/kernel/internal';
import type { EndingKind, ObservedEnding } from '@better-effect/kernel/internal';
import type {
  AnyOp,
  DepsOfAll,
  ErrorOf,
  Op,
  OpResult,
  Result,
  RunContext,
  RunnableOp,
  Scope,
  SpawnOptions,
  Task,
  ValueOf,
} from '@better-effect/kernel';

export const EMPTY_RACE_MESSAGE = 'race and any need at least one op';

export const LOSER_ABORT_MESSAGE = 'a competing op has already decided the race';
export const START_SETTLE_TURNS = 8;
export const DEFAULT_START_LAZILY = false;

type Mode = 'race' | 'any';
type Racers = Scope<never, unknown>;
type Racer = Task<Result<unknown, unknown>, never>;
type Verdict = OpResult<unknown, unknown>;

async function settleTurns(): Promise<void> {
  for (let turn = 0; turn < START_SETTLE_TURNS; turn += 1) {
    await Promise.resolve();
  }
}

function isList(input: Iterable<RunnableOp>): input is readonly RunnableOp[] {
  return Array.isArray(input);
}

function lostOf(settled: Result<unknown, unknown>): readonly unknown[] {
  return settled.kind === 'ok' ? [] : (settled.errors ?? []);
}

function failureFirst(endings: readonly ObservedEnding[]): readonly ObservedEnding[] {
  const lastFailure = endings.findLast((ending) => ending.kind === 'failure');
  return lastFailure === undefined
    ? endings
    : [lastFailure, ...endings.filter((ending) => ending !== lastFailure)];
}

function newRace(
  mode: Mode,
  lazy: boolean,
  input: Iterable<RunnableOp>,
  ctx: RunContext | undefined,
  caller: AbortSignal | undefined,
): (racers: Racers) => Promise<Verdict> {
  const endings: ObservedEnding[] = [];
  const live = new Set<Racer>();
  const watchers: Promise<void>[] = [];
  const options: SpawnOptions = caller === undefined ? {} : { signal: caller };
  let winner: { readonly value: unknown } | undefined;
  let ownReason: { readonly value: unknown } | undefined;
  let decided = false;
  let started = 0;

  const stopped = (): boolean => decided || isAborted(caller);
  const decide = (): void => {
    decided = true;
    const reason: unknown = new DOMException(LOSER_ABORT_MESSAGE, 'AbortError');
    ownReason = { value: reason };
    for (const racer of live) {
      racer.abort(reason);
    }
  };
  const record = (kind: EndingKind, value: unknown, errors: readonly unknown[]): void => {
    if (errors.length > 0) {
      reportEnding(ctx, { kind, value, errors });
    }
    endings.push({ kind, value });
  };
  const onThrown = (thrown: unknown, errors: readonly unknown[]): void => {
    if (isAborted(caller) && Object.is(caller?.reason, thrown)) {
      if (!decided) {
        record('aborted', thrown, errors);
        decide();
      }
      return;
    }
    if (ownReason !== undefined && Object.is(ownReason.value, thrown)) {
      return;
    }
    record('defect', thrown, errors);
    decide();
  };
  const onEnded = (settled: Result<unknown, unknown>): void => {
    if (settled.kind === 'defect' || settled.kind === 'aborted') {
      onThrown(causeOf(settled), lostOf(settled));
      return;
    }
    if (decided) {
      return;
    }
    if (settled.kind === 'ok') {
      winner = { value: settled.value };
      decide();
      return;
    }
    record('failure', settled.error, lostOf(settled));
    if (mode === 'race') {
      decide();
    }
  };
  const watch = async (racer: Racer): Promise<void> => {
    const outcome = await racer.done;
    live.delete(racer);
    onEnded(outcome.kind === 'ok' ? outcome.value : outcome);
  };
  const launch = (racers: Racers, target: RunnableOp): boolean => {
    if (stopped()) {
      return false;
    }
    started += 1;
    const racer = racers.spawn(settle(target), options);
    live.add(racer);
    watchers.push(watch(racer));
    return true;
  };
  const pull = async (
    iterator: Iterator<RunnableOp>,
  ): Promise<IteratorYieldResult<RunnableOp> | undefined> => {
    const pulled = await invoke(
      settle(op('race-input')(async () => Promise.resolve(iterator.next()))),
      {},
      {},
    );
    const settled = pulled.kind === 'ok' ? pulled.value : pulled;
    if (settled.kind !== 'ok') {
      record('defect', causeOf(settled), lostOf(settled));
      decide();
      return undefined;
    }
    return settled.value.done === true ? undefined : settled.value;
  };
  const driveList = async (racers: Racers, targets: readonly RunnableOp[]): Promise<void> => {
    for (const target of targets) {
      if (started > 0 && lazy) {
        await settleTurns();
      }
      if (!launch(racers, target)) {
        return;
      }
    }
  };
  const driveIterator = async (racers: Racers, iterator: Iterator<RunnableOp>): Promise<void> => {
    for (let step = await pull(iterator); step !== undefined; step = await pull(iterator)) {
      if (started > 0 && lazy) {
        await settleTurns();
      }
      if (!launch(racers, step.value)) {
        return;
      }
    }
  };
  const drive = async (racers: Racers): Promise<void> => {
    if (isList(input)) {
      await driveList(racers, input);
      return;
    }
    await driveIterator(racers, input[Symbol.iterator]());
  };
  const conclude = (): Verdict => {
    if (!decided && isAborted(caller)) {
      endings.push({ kind: 'aborted', value: caller?.reason });
    }
    if (endings.some((ending) => ending.kind === 'defect')) {
      return endWith(ctx, endings);
    }
    return winner === undefined ? endWith(ctx, failureFirst(endings)) : ok(winner.value);
  };

  return async (racers) => {
    await drive(racers);
    if (started === 0 && endings.length === 0 && !isAborted(caller)) {
      panic(new RangeError(EMPTY_RACE_MESSAGE));
    }
    await Promise.all(watchers);
    return conclude();
  };
}

async function runRace(
  mode: Mode,
  lazy: boolean,
  input: Iterable<RunnableOp>,
  deps: unknown,
  ctx: RunContext | undefined,
): Promise<Verdict> {
  const { signal: caller, ...inner } = ctx ?? {};
  caller?.throwIfAborted();
  const outcome = await invoke(
    scope<Verdict, never, unknown>(newRace(mode, lazy, input, ctx, caller), { onExit: 'join' }),
    deps,
    inner,
  );
  return outcome.kind === 'ok' ? outcome.value : outcome;
}

/**
 * Options of `race`.
 * @see https://better-effect.dev/api/core/RaceOptions
 */
export interface RaceOptions {
  readonly startLazily?: boolean;
}

/**
 * Runs a list of ops, ends with the first one that succeeds or fails, and aborts the others.
 * @see https://better-effect.dev/api/core/race
 */
export function race<const T extends readonly AnyOp[]>(
  ops: T,
  options?: RaceOptions,
): NoInfer<Op<ValueOf<T[number]>, ErrorOf<T[number]>, DepsOfAll<T>>>;
/**
 * Runs the ops of an iterable and ends with the first one that succeeds or fails.
 * @see https://better-effect.dev/api/core/race
 */
export function race<A, E, R>(
  ops: Iterable<Op<A, E, R>>,
  options?: RaceOptions,
): NoInfer<Op<A, E, R>>;
export function race(ops: Iterable<RunnableOp>, options?: RaceOptions): AnyOp {
  const lazy = options?.startLazily === true;
  return async (deps: unknown, ctx?: RunContext) => runRace('race', lazy, ops, deps, ctx);
}

/**
 * Runs a list of ops and returns the first success, or the last failure if all fail.
 * @see https://better-effect.dev/api/core/any
 */
export function any<const T extends readonly AnyOp[]>(
  ops: T,
): NoInfer<Op<ValueOf<T[number]>, ErrorOf<T[number]>, DepsOfAll<T>>>;
/**
 * Runs the ops of an iterable and returns the first success, or the last failure if all fail.
 * @see https://better-effect.dev/api/core/any
 */
export function any<A, E, R>(ops: Iterable<Op<A, E, R>>): NoInfer<Op<A, E, R>>;
export function any(ops: Iterable<RunnableOp>): AnyOp {
  return async (deps: unknown, ctx?: RunContext) =>
    runRace('any', DEFAULT_START_LAZILY, ops, deps, ctx);
}
