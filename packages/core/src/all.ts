import { causeOf, err, ok, op, panic, scope, settle } from '@better-effect/kernel';
import { isPositiveSafeInteger } from '@better-effect/kernel/guards';
import { endWith, invoke, isAborted, reportEnding } from '@better-effect/kernel/internal';
import type { EndingKind, ObservedEnding } from '@better-effect/kernel/internal';
import type {
  AllOptions,
  AnyOp,
  DepsOfAll,
  ErrorOf,
  MemberOf,
  Op,
  OpCollection,
  OpResult,
  ResultsOf,
  Result,
  RunContext,
  RunnableOp,
  Scope,
  SpawnOptions,
  Task,
  ValuesOf,
} from '@better-effect/kernel';

export const INVALID_CONCURRENCY_MESSAGE =
  "concurrency must be 'unbounded' or a positive safe integer";

/**
 * The default `concurrency` of `all` and `allSettled`: every op starts at once.
 * @see https://better-effect.dev/api/core/DEFAULT_CONCURRENCY
 */
export const DEFAULT_CONCURRENCY = 'unbounded';

type OpInput = Iterable<RunnableOp> | Readonly<Record<PropertyKey, RunnableOp>>;
type Mode = 'all' | 'settled';
type Racers = Scope<never, unknown>;
type Racer = Task<Result<unknown, unknown>, never>;
type Verdict = OpResult<unknown, unknown>;
type Slot = OpResult<unknown, unknown> | undefined;

interface Entry {
  readonly index: number;
  readonly key: PropertyKey | undefined;
  readonly op: RunnableOp;
}

interface Source {
  next: () => Entry | undefined;
  readonly keys: PropertyKey[] | undefined;
}

interface Plan {
  readonly settled: boolean;
  readonly source: Source;
  readonly limit: number;
  readonly ctx: RunContext | undefined;
  readonly caller: AbortSignal | undefined;
}

function limitOf(wanted: unknown): number {
  if (wanted === undefined || wanted === DEFAULT_CONCURRENCY) {
    return Number.POSITIVE_INFINITY;
  }
  if (isPositiveSafeInteger(wanted)) {
    return wanted;
  }
  return panic(new RangeError(INVALID_CONCURRENCY_MESSAGE));
}

function isIterable(input: OpInput): input is Iterable<RunnableOp> {
  return typeof Reflect.get(input, Symbol.iterator) === 'function';
}

function listSource(
  ops: readonly (RunnableOp | undefined)[],
  keys: PropertyKey[] | undefined,
): Source {
  let position = 0;
  return {
    keys,
    next() {
      const index = position;
      const target = ops[index];
      if (target === undefined) {
        return undefined;
      }
      position += 1;
      return { index, key: keys?.[index], op: target };
    },
  };
}

function sourceOf(input: OpInput): Source {
  if (Array.isArray(input)) {
    return listSource(input, undefined);
  }
  if (isIterable(input)) {
    const iterator = input[Symbol.iterator]();
    let index = 0;
    return {
      keys: undefined,
      next() {
        const step = iterator.next();
        if (step.done === true) {
          return undefined;
        }
        const entry: Entry = { index, key: undefined, op: step.value };
        index += 1;
        return entry;
      },
    };
  }
  const keys = Reflect.ownKeys(input).filter((key) =>
    Object.prototype.propertyIsEnumerable.call(input, key),
  );
  return listSource(
    keys.map((key) => input[key]),
    keys,
  );
}

function shapeOf(
  slots: readonly Slot[],
  keys: PropertyKey[] | undefined,
  settled: boolean,
): unknown {
  const values = slots.map((slot) => {
    if (settled) {
      return slot;
    }
    return slot?.kind === 'ok' ? slot.value : undefined;
  });
  if (keys === undefined) {
    return values;
  }
  const shaped: Record<PropertyKey, unknown> = {};
  for (const [i, key] of keys.entries()) {
    shaped[key] = values[i];
  }
  return shaped;
}

function lostOf(ended: Result<unknown, unknown>): readonly unknown[] {
  return ended.kind === 'ok' ? [] : (ended.errors ?? []);
}

function endingsOf(
  observed: ObservedEnding[],
  producerErrors: readonly unknown[],
  caller: AbortSignal | undefined,
  isComplete: () => boolean,
): ObservedEnding[] {
  const hasDefect = observed.some((ending) => ending.kind === 'defect');
  for (const producerError of producerErrors) {
    observed.push({ kind: hasDefect ? 'failure' : 'defect', value: producerError });
  }
  const firstAborted = observed.find((ending) => ending.kind === 'aborted');
  const endings = observed.filter((ending) => ending.kind !== 'aborted' || ending === firstAborted);
  if (isAborted(caller) && firstAborted === undefined && !isComplete()) {
    endings.push({ kind: 'aborted', value: caller?.reason });
  }
  return endings;
}

async function runGroup(racers: Racers, plan: Plan): Promise<Verdict> {
  const { settled, source, limit, ctx, caller } = plan;
  const slots: Slot[] = [];
  const observed: ObservedEnding[] = [];
  const producerErrors: unknown[] = [];
  const live = new Set<Racer>();
  const watchers: Promise<void>[] = [];
  const options: SpawnOptions = caller === undefined ? {} : { signal: caller };
  let ownReason: { readonly value: unknown } | undefined;
  let started = 0;
  let finished = 0;
  let exhausted = false;
  let stopping = false;

  const isComplete = (): boolean => exhausted && finished === started && observed.length === 0;
  const halted = (): boolean => stopping || isAborted(caller);
  const abortReason = (): { readonly value: unknown } | undefined =>
    ownReason ?? (isAborted(caller) ? { value: caller?.reason } : undefined);
  const stop = (value: unknown): void => {
    if (stopping) {
      return;
    }
    stopping = true;
    if (!isAborted(caller)) {
      ownReason = { value };
      for (const racer of live) {
        racer.abort(value);
      }
    }
  };
  const record = (kind: EndingKind, value: unknown, errors: readonly unknown[]): void => {
    if (errors.length > 0) {
      reportEnding(ctx, { kind, value, errors });
    }
    observed.push({ kind, value });
  };
  const onThrown = (thrown: unknown, errors: readonly unknown[]): void => {
    const reason = abortReason();
    if (reason !== undefined && Object.is(reason.value, thrown)) {
      if (ownReason === undefined) {
        record('aborted', thrown, errors);
        stop(thrown);
      }
      return;
    }
    record('defect', thrown, errors);
    stop(thrown);
  };
  const onEnded = (entry: Entry, ended: Result<unknown, unknown>): void => {
    if (ended.kind === 'defect' || ended.kind === 'aborted') {
      onThrown(causeOf(ended), lostOf(ended));
      return;
    }
    finished += 1;
    if (ended.kind === 'ok') {
      slots[entry.index] = ok(ended.value);
      return;
    }
    slots[entry.index] = err(ended.error);
    if (!settled) {
      record('failure', ended.error, lostOf(ended));
      stop(ended.error);
    }
  };
  const begin = (entry: Entry): void => {
    started += 1;
    const racer = racers.spawn(settle(entry.op), options);
    live.add(racer);
    watchers.push(watch(racer, entry));
  };
  const fill = (): void => {
    while (!halted() && live.size < limit) {
      const entry = source.next();
      if (entry === undefined) {
        exhausted = true;
        return;
      }
      begin(entry);
    }
  };
  const launch = async (): Promise<void> => {
    const input = op('all-input')(async () => {
      fill();
      return Promise.resolve();
    });
    const filled = await invoke(settle(input), {}, {});
    const ended = filled.kind === 'ok' ? filled.value : filled;
    if (ended.kind !== 'ok') {
      producerErrors.push(causeOf(ended));
      stop(causeOf(ended));
    }
  };
  async function watch(racer: Racer, entry: Entry): Promise<void> {
    const outcome = await racer.done;
    live.delete(racer);
    onEnded(entry, outcome.kind === 'ok' ? outcome.value : outcome);
    await launch();
  }
  const drain = async (): Promise<void> => {
    for (let pending = watchers.splice(0); pending.length > 0; pending = watchers.splice(0)) {
      await Promise.all(pending);
    }
  };

  await launch();
  await drain();
  const endings = endingsOf(observed, producerErrors, caller, isComplete);
  if (endings.length === 0) {
    return ok(shapeOf(slots, source.keys, settled));
  }
  return endWith(ctx, endings);
}

async function runCollection(
  mode: Mode,
  input: OpInput,
  concurrency: unknown,
  deps: unknown,
  ctx: RunContext | undefined,
): Promise<Verdict> {
  const limit = limitOf(concurrency);
  const source = sourceOf(input);
  const settled = mode === 'settled';
  const { signal: caller, ...inner } = ctx ?? {};
  if (source.keys?.length === 0) {
    return ok(shapeOf([], source.keys, settled));
  }
  caller?.throwIfAborted();
  const plan: Plan = { settled, source, limit, ctx, caller };
  const outcome = await invoke(
    scope<Verdict, never, unknown>(async (racers) => runGroup(racers, plan), { onExit: 'join' }),
    deps,
    inner,
  );
  return outcome.kind === 'ok' ? outcome.value : outcome;
}

/**
 * Runs a list or record of ops and returns the values in the same shape, or the first failure.
 * @see https://better-effect.dev/api/core/all
 */
export function all<const T extends OpCollection>(
  ops: T,
  options?: AllOptions,
): NoInfer<Op<ValuesOf<T>, ErrorOf<MemberOf<T>>, DepsOfAll<T>>>;
/**
 * Runs the ops of an iterable and returns the values in input order, or the first failure.
 * @see https://better-effect.dev/api/core/all
 */
export function all<A, E, R>(
  ops: Iterable<Op<A, E, R>>,
  options?: AllOptions,
): NoInfer<Op<A[], E, R>>;
export function all(ops: OpInput, options?: AllOptions): AnyOp {
  const concurrency: unknown = options?.concurrency;
  return async (deps: unknown, ctx?: RunContext) =>
    runCollection('all', ops, concurrency, deps, ctx);
}

/**
 * Runs every op of a list or record and returns each success or failure in the same shape.
 * @see https://better-effect.dev/api/core/allSettled
 */
export function allSettled<const T extends OpCollection>(
  ops: T,
  options?: AllOptions,
): NoInfer<Op<ResultsOf<T>, never, DepsOfAll<T>>>;
/**
 * Runs every op of an iterable and returns each success or failure in input order.
 * @see https://better-effect.dev/api/core/allSettled
 */
export function allSettled<A, E, R>(
  ops: Iterable<Op<A, E, R>>,
  options?: AllOptions,
): NoInfer<Op<Result<A, E>[], never, R>>;
export function allSettled(ops: OpInput, options?: AllOptions): AnyOp {
  const concurrency: unknown = options?.concurrency;
  return async (deps: unknown, ctx?: RunContext) =>
    runCollection('settled', ops, concurrency, deps, ctx);
}
